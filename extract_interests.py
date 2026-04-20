#!/usr/bin/env python3
"""Extract Register of Members' Interests PDF into civic.db.

The 2025 Dáil register is a ~105-page text PDF with a stable layout:
each TD is headed `SURNAME, First (Constituency)` followed by 9 numbered
categories. We parse it into per-declaration rows in an `interests` table,
matched back to a memberCode via (fullName, constituency).
"""
from __future__ import annotations

import re
import sqlite3
import sys
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parent
PDF_PATH = ROOT / "pdfs" / "dail-2025.pdf"
DB_PATH = ROOT / "civic.db"
SOURCE_TAG = "dail-2025"

# Section numbers map to short keys and human labels.
CATEGORIES: dict[int, tuple[str, str]] = {
    1: ("occupations",    "Occupations"),
    2: ("shares",         "Shares"),
    3: ("directorships",  "Directorships"),
    4: ("land",           "Land / property"),
    5: ("gifts",          "Gifts"),
    6: ("property_lent",  "Property or service supplied"),
    7: ("travel",         "Travel facilities"),
    8: ("remunerated",    "Remunerated position"),
    9: ("contracts",      "Contracts"),
}

# "AHERN, Ciarán (Dublin South-West)"   /   "Ó BROIN, Eoin (Dublin Mid-West)"
# The surname portion is uppercase (possibly accented, with spaces, hyphens, apostrophes).
HEADER_RE = re.compile(
    r"^([A-ZÁÉÍÓÚÀÈÌÒÙÄËÏÖÜŸÑ' \-]+),\s+([A-ZÁÉÍÓÚ][^,()]*?)\s+\(([^)]+)\)\s*$"
)

# Known category labels — matched by prefix so we don't rely on the variable
# dot-padding between label and value (category 6 has none).
CATEGORY_LABEL_PREFIXES: dict[int, tuple[str, ...]] = {
    1: ("Occupations Etc",),
    2: ("Shares Etc",),
    3: ("Directorships",),
    4: ("Land (including property)", "Land"),
    5: ("Gifts",),
    6: ("Property supplied or lent",),
    7: ("Travel Facilities",),
    8: ("Remunerated Position",),
    9: ("Contracts",),
}


def match_category(line: str) -> tuple[int, str] | None:
    """Return (category_num, value) if the line starts a known category."""
    m = re.match(r"^(\d)\.\s+(.+)$", line)
    if not m:
        return None
    num = int(m.group(1))
    if num not in CATEGORIES:
        return None
    rest = m.group(2)
    for label in CATEGORY_LABEL_PREFIXES[num]:
        if rest.startswith(label):
            value = rest[len(label):].lstrip("…. ").rstrip()
            return num, value
    return None


# Inline marker used to split merged lines (e.g. "value. 6. Label…")
CATEGORY_INLINE_RE = re.compile(
    r"(?<!\d)(\d)\.\s+(?:Occupations Etc|Shares Etc|Directorships|Land|Gifts|Property supplied or lent|Travel Facilities|Remunerated Position|Contracts)"
)

# Lines that belong to the multi-line category-6 label, not to the value.
LABEL_CONTINUATION = {"or a service supplied"}


_NIL_PATTERNS = [
    # English polite negatives
    r"^nil\b",
    r"^none\b",
    r"^n/a\b",
    r"^not applicable\b",
    r"^i do not\b",
    r"^i have not\b",
    r"^i hold no\b",
    r"^i have no\b",
    # Irish: "Neamh-infheidhme" (not applicable), "Níl aon" (I have no),
    # "Ceann ar bith" (none at all), "Ní bhaineann" (does not apply), "Faic"
    r"^neamh[\- ]?infheidhme\b",
    r"^níl\b",
    r"^nil aon\b",
    r"^ceann ar bith\b",
    r"^ní bhaineann\b",
    r"^faic\b",
]
_NIL_RE = re.compile("|".join(_NIL_PATTERNS))


def is_nil(value: str) -> bool:
    """Treat Nil and the various polite negatives (EN + GA) as 'nothing declared'."""
    v = value.strip().lower().lstrip("()0-9. ").rstrip(".: ")
    if not v:
        return True
    return bool(_NIL_RE.match(v))


def clean_declaration(text: str, category: int) -> str:
    """Strip label-wrap artifacts that pdfplumber sometimes inlines into values."""
    text = text.strip()
    if category == 6:
        # "Abbey or a Service supplied Road" → "Abbey Road"
        text = re.sub(r"\s+or a Service supplied\b", "", text, flags=re.IGNORECASE)
    # Collapse whitespace
    return re.sub(r"\s+", " ", text).strip()


def parse_pdf(path: Path) -> list[dict]:
    """Return a list of TD dicts: {surname, first, constituency, fields: {1..9: str}}."""
    tds: list[dict] = []
    current: dict | None = None
    current_cat: int | None = None

    with pdfplumber.open(path) as pdf:
        lines: list[str] = []
        for page in pdf.pages:
            text = page.extract_text() or ""
            lines.extend(text.splitlines())

    def process(line: str, current, current_cat):
        """Process a single logical line, returning updated current_cat."""
        if not line:
            return current_cat
        header = HEADER_RE.match(line)
        if header:
            surname, first, constituency = header.groups()
            new_td = {
                "surname": surname.strip(),
                "first": first.strip(),
                "constituency": constituency.strip(),
                "fields": {},
            }
            tds.append(new_td)
            # Swap identity of current to the new TD via the outer closure.
            current.clear()
            current.update(new_td)
            return None
        if not current:
            return current_cat
        cat = match_category(line)
        if cat:
            num, value = cat
            current["fields"][num] = value
            return num
        if current_cat is None:
            return current_cat
        if line.lower() in LABEL_CONTINUATION:
            return current_cat
        prev = current["fields"].get(current_cat, "")
        current["fields"][current_cat] = (prev + " " + line).strip() if prev else line
        return current_cat

    # Mutable holder for current TD — kept outside the inner function.
    current_holder: dict = {}

    for raw in lines:
        line = raw.strip()
        if not line:
            continue

        # If an inline category marker (e.g. "6. Property supplied or lent…")
        # appears mid-line, split so the prefix goes to the current category
        # and the rest starts a fresh one.
        pos = 0
        while pos < len(line):
            m = CATEGORY_INLINE_RE.search(line, pos)
            # Header lines look like a valid inline match too — skip them here.
            if m and not HEADER_RE.match(line) and m.start() > 0:
                prefix = line[pos:m.start()].strip()
                if prefix:
                    current_cat = process(prefix, current_holder, current_cat)
                pos = m.start()
                # Advance past this segment by finding the next marker.
                next_m = CATEGORY_INLINE_RE.search(line, m.end())
                end = next_m.start() if next_m else len(line)
                segment = line[pos:end].strip()
                current_cat = process(segment, current_holder, current_cat)
                pos = end
            else:
                segment = line[pos:].strip()
                current_cat = process(segment, current_holder, current_cat)
                break

    return tds


def norm_name(s: str) -> str:
    """Lowercase + collapse spaces, for name matching."""
    return re.sub(r"\s+", " ", s.strip().lower())


def build_member_index(conn: sqlite3.Connection) -> dict:
    """Map (fullName_lower, constituency_lower) -> memberCode."""
    rows = conn.execute(
        "SELECT memberCode, fullName, constituency FROM members"
    ).fetchall()
    idx = {}
    by_name = {}  # fallback: just by fullName
    for code, name, const in rows:
        if name and const:
            idx[(norm_name(name), norm_name(const))] = code
        if name:
            by_name.setdefault(norm_name(name), []).append((code, const))
    return {"full": idx, "byname": by_name}


def title_case_surname(surname: str) -> str:
    """`O'CALLAGHAN` -> `O'Callaghan`, `Ó BROIN` -> `Ó Broin`."""
    parts = re.split(r"([ \-'])", surname.lower())
    out = []
    for p in parts:
        if p in {" ", "-", "'"}:
            out.append(p)
        elif not p:
            continue
        else:
            out.append(p[0].upper() + p[1:])
    return "".join(out)


def compact(s: str) -> str:
    """Strip whitespace, hyphens, apostrophes — e.g. `Mac Lochlainn` and
    `MACLOCHLAINN` both collapse to `maclochlainn`."""
    return re.sub(r"[\s\-']+", "", s.lower())


def strip_accents(s: str) -> str:
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def match_member(td: dict, index: dict) -> str | None:
    first = td["first"]
    surname = title_case_surname(td["surname"])
    full = f"{first} {surname}"
    const_l = norm_name(td["constituency"])

    # 1. Exact: fullName + constituency
    key = (norm_name(full), const_l)
    if key in index["full"]:
        return index["full"][key]

    # 2. fullName-only (if unique)
    cands = index["byname"].get(norm_name(full), [])
    if len(cands) == 1:
        return cands[0][0]

    # 3. Accent-insensitive fullName + constituency
    target = strip_accents(norm_name(full))
    for (name_l, c_l), code in index["full"].items():
        if c_l == const_l and strip_accents(name_l) == target:
            return code

    # 4. Compact surname + compact first + constituency
    #    — handles "HEALY- RAE" vs "Healy-Rae" and "MACLOCHLAINN" vs "Mac Lochlainn"
    surname_compact = compact(surname)
    first_compact = compact(first)
    for (name_l, c_l), code in index["full"].items():
        if c_l != const_l:
            continue
        parts = name_l.split()
        for take in (1, 2, 3):
            if take > len(parts) - 1:
                break
            if (compact("".join(parts[-take:])) == surname_compact
                and compact("".join(parts[:-take])) == first_compact):
                return code

    # 5. Compact surname + constituency, unique match only.
    #    — handles first-name spelling differences (Sorcha/Sorca, Frank/Frankie,
    #    accents Seán/Sean, honorifics "Dr. Martin").
    candidates = []
    for (name_l, c_l), code in index["full"].items():
        if c_l != const_l:
            continue
        parts = name_l.split()
        for take in (1, 2, 3):
            if take > len(parts):
                break
            if compact("".join(parts[-take:])) == surname_compact:
                candidates.append(code)
                break
    if len(set(candidates)) == 1:
        return candidates[0]

    return None


def open_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS interests (
          id            INTEGER PRIMARY KEY AUTOINCREMENT,
          memberCode    TEXT,
          memberName    TEXT NOT NULL,
          constituency  TEXT,
          category      TEXT NOT NULL,
          categoryLabel TEXT NOT NULL,
          declaration   TEXT NOT NULL,
          sourcePdf     TEXT NOT NULL,
          FOREIGN KEY (memberCode) REFERENCES members(memberCode)
        );
        CREATE INDEX IF NOT EXISTS idx_interests_member   ON interests(memberCode);
        CREATE INDEX IF NOT EXISTS idx_interests_category ON interests(category);
        """
    )
    return conn


def main() -> int:
    if not PDF_PATH.exists():
        print(f"PDF not found at {PDF_PATH}", file=sys.stderr)
        return 1

    print(f"Parsing {PDF_PATH.name}...")
    tds = parse_pdf(PDF_PATH)
    print(f"  {len(tds)} TD sections found")

    conn = open_db()
    index = build_member_index(conn)

    # Clear previous rows from this source to keep re-runs idempotent.
    conn.execute("DELETE FROM interests WHERE sourcePdf = ?", (SOURCE_TAG,))

    matched = 0
    unmatched: list[str] = []
    declarations = 0

    for td in tds:
        code = match_member(td, index)
        if code:
            matched += 1
        else:
            unmatched.append(f"{td['first']} {td['surname']} ({td['constituency']})")

        name_raw = f"{td['surname']}, {td['first']}"
        for num, (cat_key, cat_label) in CATEGORIES.items():
            text = clean_declaration(td["fields"].get(num, ""), num)
            if not text or is_nil(text):
                continue
            conn.execute(
                """INSERT INTO interests
                     (memberCode, memberName, constituency, category, categoryLabel, declaration, sourcePdf)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (code, name_raw, td["constituency"], cat_key, cat_label, text, SOURCE_TAG),
            )
            declarations += 1

    conn.commit()
    conn.close()

    print(f"  matched {matched}/{len(tds)} to a memberCode")
    print(f"  inserted {declarations} non-Nil declarations")
    if unmatched:
        print(f"  unmatched ({len(unmatched)}):")
        for name in unmatched[:10]:
            print(f"    - {name}")
        if len(unmatched) > 10:
            print(f"    ... and {len(unmatched) - 10} more")
    return 0


if __name__ == "__main__":
    sys.exit(main())
