#!/usr/bin/env python3
"""Extract SIPO annual donation statements into civic.db.

SIPO publishes TDs' annual donation statements as scanned-image PDFs. Each
TD's submission is 1 cover page (Name/Party/Yes-No) plus one or more detail
pages listing individual donations (donor name/address, amount, nature, date).

We OCR each page with Tesseract, split the stream into per-TD sections, parse
the fields, match each TD to a memberCode, and insert rows into `donations`.
OCR output is cached in pdfs/ so re-parsing is fast after the first run.
"""
from __future__ import annotations

import json
import re
import sqlite3
import sys
from dataclasses import dataclass, field
from pathlib import Path

import pypdfium2 as pdfium
import pytesseract

ROOT = Path(__file__).resolve().parent
DB_PATH = ROOT / "civic.db"

# Each source PDF we want to ingest, with the donation year it covers.
SOURCES: list[tuple[str, int, str]] = [
    ("pdfs/sipo-td-donations-2024-on-time.pdf", 2024, "sipo-td-2024-on-time"),
    ("pdfs/sipo-td-donations-2024-late.pdf",    2024, "sipo-td-2024-late"),
    ("pdfs/sipo-td-donations-2024-madigan.pdf", 2024, "sipo-td-2024-madigan"),
]

# Cover-page marker — "1. General Information" reliably starts a TD section.
COVER_RE = re.compile(r"1\.\s*General Information", re.IGNORECASE)
# Detail page marker — "3. Details of Donations"
DETAIL_RE = re.compile(r"3\.\s*Details of Donations", re.IGNORECASE)

NAME_RE  = re.compile(r"^Name\s+(.+?)\s*$", re.MULTILINE)
PARTY_RE = re.compile(r"Political Party\s+(.+?)\s*$", re.MULTILINE)
YES_CHECKED_RE = re.compile(r"Yes\s*[X✓✔]|\bYes\s+[xX]\b")
NO_CHECKED_RE  = re.compile(r"No\s*[X✓✔]|\bNo\s+[xX]\b")

# Per-donation extractors (run against a single "Donation #N" chunk).
AMOUNT_RE = re.compile(r"Value of Donation\s*€\s*([\d.,]+)", re.IGNORECASE)
NATURE_RE = re.compile(r"Nature of\s*Donation['’]?\s*\n?([^\n]+)", re.IGNORECASE)
DESC_RE   = re.compile(r"Description of Donor['’]?\s*\n?([^\n]+)", re.IGNORECASE)
DATE_RE   = re.compile(r"Date Donation[\s\S]*?received\s*[|I]?\s*([^\n|]+)", re.IGNORECASE)
# Donor name/address: the lines between the "was made" label and the
# "Was donation requested" follow-up question.
DONOR_BLOCK_RE = re.compile(
    r"the donation was made\s*(.+?)\s*Was donation requested",
    re.IGNORECASE | re.DOTALL,
)
# Fallback when the label wraps differently.
DONOR_BLOCK_ALT_RE = re.compile(
    r"on whose behalf\s*(.+?)\s*(?:Was donation requested|Name of person)",
    re.IGNORECASE | re.DOTALL,
)


@dataclass
class Donation:
    donor_name: str | None = None
    donor_address: str | None = None
    amount: float | None = None
    nature: str | None = None
    description: str | None = None
    date: str | None = None
    additional: str | None = None


@dataclass
class Statement:
    page_start: int
    name: str | None = None
    party: str | None = None
    declared_yes: bool | None = None
    donations: list[Donation] = field(default_factory=list)
    raw: list[str] = field(default_factory=list)


# ─────────────────────────────── OCR + caching ──────────────────────────────

def ocr_pdf(pdf_path: Path, cache_path: Path) -> list[str]:
    """OCR every page; cache results as a JSON list of strings keyed by index."""
    if cache_path.exists():
        return json.loads(cache_path.read_text())
    print(f"  OCRing {pdf_path.name}...")
    pdf = pdfium.PdfDocument(str(pdf_path))
    pages: list[str] = []
    for i in range(len(pdf)):
        img = pdf[i].render(scale=2).to_pil()
        pages.append(pytesseract.image_to_string(img))
        if (i + 1) % 20 == 0:
            print(f"    {i + 1}/{len(pdf)} pages")
    cache_path.write_text(json.dumps(pages))
    return pages


# ─────────────────────────────── parsing ────────────────────────────────────

def split_statements(pages: list[str]) -> list[Statement]:
    """Walk through OCR pages, opening a new Statement at each cover page."""
    statements: list[Statement] = []
    current: Statement | None = None
    for i, text in enumerate(pages):
        if COVER_RE.search(text):
            current = Statement(page_start=i + 1)
            statements.append(current)
        if current is None:
            continue
        current.raw.append(text)
    return statements


LABEL_WORDS = {
    "name", "political party", "political group",
    "political group (if any)", "political party :", "name :",
}
LABEL_NORM_RE = re.compile(r"[:\.\-_=~|]+$")
NOISE_LINES = {"ze", "—", "—=", "=", "_", "~|", "'", "\\"}


def clean_lines(block: str) -> list[str]:
    out: list[str] = []
    for raw in block.splitlines():
        line = raw.strip()
        if not line:
            continue
        norm = LABEL_NORM_RE.sub("", line).strip().lower()
        if norm in LABEL_WORDS:
            continue
        if "click here" in norm:
            continue
        if line.strip() in NOISE_LINES:
            continue
        out.append(line)
    return out


def parse_cover(s: Statement) -> None:
    if not s.raw:
        return
    first = s.raw[0]

    # Extract the General Information block.
    m = re.search(
        r"1\.\s*General Information\s*(.+?)(?:2\.\s*Donations|Did you receive any)",
        first, re.DOTALL | re.IGNORECASE,
    )
    block = m.group(1) if m else first
    lines = clean_lines(block)

    # Variant A: "Name <value>" on the same line.
    for line in lines:
        m = re.match(r"^Name\s+(.+?)$", line, re.IGNORECASE)
        if m and "political" not in m.group(1).lower():
            s.name = m.group(1).strip()
            break
    for line in lines:
        m = re.match(r"^Political Party\s+(.+?)$", line, re.IGNORECASE)
        if m:
            s.party = m.group(1).strip()
            break

    # Variant B: values appear before labels; first non-label lines are
    # in the order Name, Party, Group.
    if not s.name and lines:
        candidate = lines[0]
        if "political" not in candidate.lower():
            s.name = candidate
    if not s.party and len(lines) > 1:
        candidate = lines[1] if s.name == lines[0] else lines[0]
        if "political" not in candidate.lower() and candidate.lower() != s.name.lower():
            s.party = candidate
        elif len(lines) > 1 and lines[1].lower() != (s.name or "").lower():
            s.party = lines[1]

    # Post-process: strip trailing "TD" or "T.D.", and leading bullets/nums.
    if s.name:
        s.name = re.sub(r"\s+T\.?D\.?\s*$", "", s.name, flags=re.IGNORECASE)
        s.name = re.sub(r"^\d+\.?\s*", "", s.name).strip(":,.- ")
        # Discard if we still ended up with a label.
        if s.name.lower() in LABEL_WORDS or "click here" in s.name.lower():
            s.name = None

    # Yes/No detection: look at sequence of tokens near the Yes/No block.
    yn = re.search(
        r"Yes\s*([A-Za-z✓✔/\\]*)\s*(?:\n+\s*)?\s*No\s*([A-Za-z✓✔/\\]*)",
        first, re.IGNORECASE,
    )
    if yn:
        y_mark, n_mark = yn.group(1).lower(), yn.group(2).lower()
        ticks = set("x✓✔/")
        y_ticked = any(c in ticks for c in y_mark)
        n_ticked = any(c in ticks for c in n_mark)
        if y_ticked and not n_ticked:
            s.declared_yes = True
        elif n_ticked and not y_ticked:
            s.declared_yes = False


def parse_detail_pages(s: Statement) -> None:
    """Parse donation rows from the detail pages (index 1+) of a statement."""
    # Combine everything after the cover page
    if len(s.raw) < 2:
        return
    detail = "\n".join(s.raw[1:])
    if not DETAIL_RE.search(detail):
        return
    # Split by "Donation #N"
    chunks = re.split(r"Donation\s*#\s*\d+", detail)
    for chunk in chunks[1:]:  # first chunk is pre-first-donation preamble
        d = Donation()

        m = AMOUNT_RE.search(chunk)
        if m:
            val = m.group(1).replace(",", "").rstrip(".")
            try:
                d.amount = float(val)
            except ValueError:
                pass
        if d.amount is None:
            # Skip empty "photocopy this page for more" template chunks.
            continue

        m = NATURE_RE.search(chunk)
        if m:
            d.nature = m.group(1).strip() or None
        m = DESC_RE.search(chunk)
        if m:
            d.description = m.group(1).strip() or None
        m = DATE_RE.search(chunk)
        if m:
            d.date = m.group(1).strip() or None
        block = DONOR_BLOCK_RE.search(chunk) or DONOR_BLOCK_ALT_RE.search(chunk)
        if block:
            text = re.sub(r"\s+", " ", block.group(1).strip())
            # Split name from address at the first comma if possible.
            if "," in text:
                head, _, tail = text.partition(",")
                d.donor_name = head.strip()
                d.donor_address = tail.strip()
            else:
                d.donor_name = text
        s.donations.append(d)


# ─────────────────────────── name → memberCode ──────────────────────────────

def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.strip().lower())


def compact(s: str) -> str:
    return re.sub(r"[\s\-'.]+", "", s.lower())


def strip_accents(s: str) -> str:
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def build_member_index(conn: sqlite3.Connection) -> dict:
    rows = conn.execute(
        "SELECT memberCode, fullName FROM members"
    ).fetchall()
    by_full = {}
    by_compact = {}
    for code, name in rows:
        if name:
            by_full[norm(name)] = code
            by_full[strip_accents(norm(name))] = code
            by_compact[compact(name)] = code
    return {"full": by_full, "compact": by_compact}


def match_member(td_name: str, index: dict) -> str | None:
    if not td_name:
        return None
    candidates = [
        td_name,
        td_name.replace(".", " "),
    ]
    for cand in candidates:
        key = norm(cand)
        if key in index["full"]:
            return index["full"][key]
        if strip_accents(key) in index["full"]:
            return index["full"][strip_accents(key)]
        if compact(cand) in index["compact"]:
            return index["compact"][compact(cand)]
    return None


# ─────────────────────────────── DB ─────────────────────────────────────────

def open_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS donations (
          id             INTEGER PRIMARY KEY AUTOINCREMENT,
          memberCode     TEXT,
          memberName     TEXT,
          party          TEXT,
          year           INTEGER,
          donorName      TEXT,
          donorAddress   TEXT,
          amount         REAL,
          nature         TEXT,
          description    TEXT,
          donationDate   TEXT,
          sourcePdf      TEXT NOT NULL,
          sourcePage     INTEGER,
          FOREIGN KEY (memberCode) REFERENCES members(memberCode)
        );
        CREATE TABLE IF NOT EXISTS donation_returns (
          id             INTEGER PRIMARY KEY AUTOINCREMENT,
          memberCode     TEXT,
          memberName     TEXT,
          party          TEXT,
          year           INTEGER,
          declaredYes    INTEGER,
          sourcePdf      TEXT NOT NULL,
          sourcePage     INTEGER,
          FOREIGN KEY (memberCode) REFERENCES members(memberCode)
        );
        CREATE INDEX IF NOT EXISTS idx_donations_member ON donations(memberCode);
        CREATE INDEX IF NOT EXISTS idx_donation_returns_member ON donation_returns(memberCode);
        """
    )
    return conn


# ─────────────────────────────── main ───────────────────────────────────────

def main() -> int:
    conn = open_db()
    index = build_member_index(conn)

    total_statements = 0
    total_matched = 0
    total_donations = 0
    unmatched: list[str] = []

    for pdf_rel, year, tag in SOURCES:
        pdf_path = ROOT / pdf_rel
        if not pdf_path.exists():
            print(f"  skip (missing): {pdf_rel}", file=sys.stderr)
            continue
        cache = pdf_path.with_suffix(".ocr.json")
        pages = ocr_pdf(pdf_path, cache)
        statements = split_statements(pages)
        print(f"  {tag}: {len(statements)} statements across {len(pages)} pages")

        conn.execute("DELETE FROM donations WHERE sourcePdf = ?", (tag,))
        conn.execute("DELETE FROM donation_returns WHERE sourcePdf = ?", (tag,))

        for s in statements:
            parse_cover(s)
            parse_detail_pages(s)
            code = match_member(s.name, index) if s.name else None
            if code:
                total_matched += 1
            else:
                unmatched.append(f"{s.name or '(no name)'} @ page {s.page_start}")

            conn.execute(
                """INSERT INTO donation_returns
                     (memberCode, memberName, party, year, declaredYes, sourcePdf, sourcePage)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (code, s.name, s.party, year,
                 1 if s.declared_yes else 0 if s.declared_yes is False else None,
                 tag, s.page_start),
            )
            for d in s.donations:
                conn.execute(
                    """INSERT INTO donations
                         (memberCode, memberName, party, year,
                          donorName, donorAddress, amount, nature, description,
                          donationDate, sourcePdf, sourcePage)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (code, s.name, s.party, year,
                     d.donor_name, d.donor_address, d.amount,
                     d.nature, d.description, d.date, tag, s.page_start),
                )
                total_donations += 1
            total_statements += 1

    conn.commit()
    conn.close()

    print(f"\n{total_statements} statements ingested, {total_matched} matched to members")
    print(f"{total_donations} individual donations recorded")
    if unmatched:
        print(f"unmatched ({len(unmatched)}):")
        for u in unmatched[:15]:
            print(f"  - {u}")
        if len(unmatched) > 15:
            print(f"  ... and {len(unmatched) - 15} more")
    return 0


if __name__ == "__main__":
    sys.exit(main())
