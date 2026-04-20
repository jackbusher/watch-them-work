// One-off runner to ingest only bills (the full ingest re-fetches 90k PQs).
import Database from 'better-sqlite3';

const API = 'https://api.oireachtas.ie/v1';
const INGEST_SINCE = '2015-09-01';  // match divisions/PQs coverage
const DB_PATH = 'civic.db';
const PAGE_SIZE = 1000;

async function fetchJson(path) {
  const res = await fetch(`${API}${path}`, { headers: { 'User-Agent': 'watchthemwork/0.1' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

function unwrap(entry, key) {
  return entry && typeof entry === 'object' && entry[key] ? entry[key] : entry;
}

function memberCodeFromUri(uri) {
  if (!uri) return null;
  const m = uri.match(/\/member\/id\/([^/]+)/);
  return m ? m[1] : null;
}

async function* paginate(path) {
  const sep = path.includes('?') ? '&' : '?';
  let skip = 0, total = null;
  while (true) {
    const d = await fetchJson(`${path}${sep}limit=${PAGE_SIZE}&skip=${skip}`);
    const rs = d.results ?? [];
    if (total === null) total = d.head?.counts?.resultCount ?? null;
    for (const r of rs) yield r;
    skip += rs.length;
    if (rs.length < PAGE_SIZE) break;
    if (total !== null && skip >= total) break;
  }
}

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
  CREATE TABLE IF NOT EXISTS bills (
    uri        TEXT PRIMARY KEY,
    billNo     TEXT,
    billYear   TEXT,
    shortTitle TEXT,
    longTitle  TEXT,
    source     TEXT,
    status     TEXT,
    lastStage  TEXT,
    sourceHref TEXT
  );
  CREATE TABLE IF NOT EXISTS bill_sponsors (
    billUri      TEXT NOT NULL,
    role         TEXT,
    byName       TEXT,
    byMemberCode TEXT,
    isPrimary    INTEGER,
    FOREIGN KEY (billUri) REFERENCES bills(uri)
  );
  DELETE FROM bill_sponsors;
  CREATE INDEX IF NOT EXISTS idx_bills_shorttitle ON bills(shortTitle);
  CREATE INDEX IF NOT EXISTS idx_bill_sponsors_bill ON bill_sponsors(billUri);
`);
// Migrate existing DBs that predate longTitle.
const billCols = new Set(db.prepare('PRAGMA table_info(bills)').all().map(r => r.name));
if (!billCols.has('longTitle')) db.exec('ALTER TABLE bills ADD COLUMN longTitle TEXT');

const billStmt = db.prepare(`
  INSERT OR REPLACE INTO bills
    (uri, billNo, billYear, shortTitle, longTitle, source, status, lastStage, sourceHref)
  VALUES (@uri, @billNo, @billYear, @shortTitle, @longTitle, @source, @status, @lastStage, @sourceHref)
`);
const sponsorStmt = db.prepare(`
  INSERT INTO bill_sponsors
    (billUri, role, byName, byMemberCode, isPrimary)
  VALUES (@billUri, @role, @byName, @byMemberCode, @isPrimary)
`);

let bills = 0, sponsors = 0;
const tx = db.transaction(async function* () {});  // unused, just for shape
const bs = [], ss = [];
for await (const entry of paginate(`/legislation?chamber=dail&date_start=${INGEST_SINCE}`)) {
  const b = unwrap(entry, 'bill');
  if (!b?.uri) continue;
  const y = b.uri.match(/\/bill\/(\d{4})\/(\d+)/);
  const billYear = y ? y[1] : null;
  const billNo = b.billNo ?? (y ? y[2] : null);
  const sourceHref = billYear && billNo ? `https://www.oireachtas.ie/en/bills/bill/${billYear}/${billNo}/` : null;
  bs.push({
    uri: b.uri, billNo, billYear,
    shortTitle: b.shortTitleEn ?? null,
    longTitle:  b.longTitleEn ?? null,
    source: b.source ?? null,
    status: b.status ?? null,
    lastStage: b.mostRecentStage?.event?.showAs ?? null,
    sourceHref,
  });
  for (const s of b.sponsors ?? []) {
    const sp = unwrap(s, 'sponsor');
    ss.push({
      billUri: b.uri,
      role: sp?.as?.showAs ?? null,
      byName: sp?.by?.showAs ?? null,
      byMemberCode: memberCodeFromUri(sp?.by?.uri),
      isPrimary: sp?.isPrimary ? 1 : 0,
    });
  }
}
db.transaction(() => {
  for (const b of bs) { billStmt.run(b); bills++; }
  for (const s of ss) { sponsorStmt.run(s); sponsors++; }
})();
console.log(`${bills} bills, ${sponsors} sponsor rows`);
db.close();
