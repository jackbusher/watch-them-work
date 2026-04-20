import Database from 'better-sqlite3';
import { writeFileSync } from 'node:fs';

const API = 'https://api.oireachtas.ie/v1';
const INGEST_SINCE = '2015-09-01';  // matches the earliest lobbying register entry — full join window
const DB_PATH = 'civic.db';

async function fetchJson(path) {
  const url = `${API}${path}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'watchthemwork/0.1' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${url}`);
  return res.json();
}

const PAGE_SIZE = 1000;
const API_RESULT_CAP = 10000;

async function* paginate(path) {
  const sep = path.includes('?') ? '&' : '?';
  let skip = 0;
  let total = null;
  while (true) {
    const data = await fetchJson(`${path}${sep}limit=${PAGE_SIZE}&skip=${skip}`);
    const results = data.results ?? [];
    if (total === null) total = data.head?.counts?.resultCount ?? null;
    for (const r of results) yield r;
    skip += results.length;
    if (results.length < PAGE_SIZE) break;
    if (total !== null && skip >= total) break;
    process.stdout.write(`  ...${skip}/${total ?? '?'}\r`);
  }
  process.stdout.write(' '.repeat(40) + '\r');
}

const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => {
  const x = new Date(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const midDate = (a, b) =>
  new Date((new Date(a).getTime() + new Date(b).getTime()) / 2).toISOString().slice(0, 10);

async function* paginateDateWindowed(path, startDate, endDate) {
  const sep = path.includes('?') ? '&' : '?';
  const stack = [[startDate, endDate]];
  while (stack.length) {
    const [s, e] = stack.pop();
    const head = await fetchJson(`${path}${sep}date_start=${s}&date_end=${e}&limit=1&skip=0`);
    const total = head.head?.counts?.resultCount ?? 0;
    if (total === 0) continue;
    if (total >= API_RESULT_CAP && s < e) {
      const mid = midDate(s, e);
      const midPlus = addDays(mid, 1);
      if (midPlus <= e) {
        stack.push([midPlus, e]);
        stack.push([s, mid]);
        continue;
      }
      console.warn(`  window ${s}..${e} exceeds cap (${total}); cannot split further`);
    }
    let skip = 0;
    while (true) {
      const data = await fetchJson(`${path}${sep}date_start=${s}&date_end=${e}&limit=${PAGE_SIZE}&skip=${skip}`);
      const results = data.results ?? [];
      for (const r of results) yield r;
      skip += results.length;
      process.stdout.write(`  ${s}..${e}  ${skip}/${total}     \r`);
      if (results.length < PAGE_SIZE) break;
      if (skip >= total) break;
    }
  }
  process.stdout.write(' '.repeat(60) + '\r');
}

function unwrap(entry, key) {
  return entry && typeof entry === 'object' && entry[key] ? entry[key] : entry;
}

function memberCodeFromUri(uri) {
  if (!uri) return null;
  const m = uri.match(/\/member\/id\/([^/]+)/);
  return m ? m[1] : null;
}

function openDb() {
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS members (
      memberCode   TEXT PRIMARY KEY,
      fullName     TEXT,
      firstName    TEXT,
      lastName     TEXT,
      party        TEXT,
      constituency TEXT,
      uri          TEXT
    );
    CREATE TABLE IF NOT EXISTS votes (
      uri         TEXT PRIMARY KEY,
      voteId      TEXT,
      date        TEXT,
      subject     TEXT,
      debateTitle TEXT,
      debateUri   TEXT,
      isBill      INTEGER,
      outcome     TEXT,
      taCount     INTEGER,
      nilCount    INTEGER,
      staonCount  INTEGER,
      house       TEXT
    );
    CREATE TABLE IF NOT EXISTS vote_records (
      voteUri    TEXT NOT NULL,
      memberCode TEXT NOT NULL,
      memberName TEXT,
      position   TEXT NOT NULL CHECK (position IN ('ta','nil','staon')),
      PRIMARY KEY (voteUri, memberCode),
      FOREIGN KEY (voteUri) REFERENCES votes(uri)
    );
    CREATE TABLE IF NOT EXISTS questions (
      uri               TEXT PRIMARY KEY,
      date              TEXT,
      questionType      TEXT,
      askedByName       TEXT,
      askedByMemberCode TEXT,
      department        TEXT,
      debateSection     TEXT,
      showAs            TEXT
    );
    CREATE TABLE IF NOT EXISTS bills (
      uri          TEXT PRIMARY KEY,
      billNo       TEXT,
      billYear     TEXT,
      shortTitle   TEXT,
      longTitle    TEXT,
      source       TEXT,
      status       TEXT,
      lastStage    TEXT,
      sourceHref   TEXT
    );
    CREATE TABLE IF NOT EXISTS bill_sponsors (
      billUri      TEXT NOT NULL,
      role         TEXT,
      byName       TEXT,
      byMemberCode TEXT,
      isPrimary    INTEGER,
      FOREIGN KEY (billUri) REFERENCES bills(uri)
    );
    CREATE INDEX IF NOT EXISTS idx_bills_shorttitle ON bills(shortTitle);
    CREATE INDEX IF NOT EXISTS idx_bill_sponsors_bill ON bill_sponsors(billUri);
    CREATE TABLE IF NOT EXISTS committees (
      committeeCode TEXT PRIMARY KEY,
      name          TEXT,
      uri           TEXT,
      houseCode     TEXT,
      status        TEXT
    );
    CREATE TABLE IF NOT EXISTS member_committees (
      memberCode    TEXT NOT NULL,
      committeeCode TEXT NOT NULL,
      role          TEXT,
      startDate     TEXT,
      endDate       TEXT,
      PRIMARY KEY (memberCode, committeeCode),
      FOREIGN KEY (memberCode) REFERENCES members(memberCode),
      FOREIGN KEY (committeeCode) REFERENCES committees(committeeCode)
    );
    CREATE INDEX IF NOT EXISTS idx_vote_records_member ON vote_records(memberCode);
    CREATE INDEX IF NOT EXISTS idx_votes_date          ON votes(date);
    CREATE INDEX IF NOT EXISTS idx_questions_asker     ON questions(askedByMemberCode);
    CREATE INDEX IF NOT EXISTS idx_mc_member           ON member_committees(memberCode);
    CREATE INDEX IF NOT EXISTS idx_mc_committee        ON member_committees(committeeCode);
  `);
  return db;
}

async function ingestMembers(db) {
  const data = await fetchJson(
    `/members?chamber=dail&limit=500&date_start=${INGEST_SINCE}`
  );
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO members
      (memberCode, fullName, firstName, lastName, party, constituency, uri)
    VALUES (@memberCode, @fullName, @firstName, @lastName, @party, @constituency, @uri)
  `);
  const committeeStmt = db.prepare(`
    INSERT OR REPLACE INTO committees
      (committeeCode, name, uri, houseCode, status)
    VALUES (@committeeCode, @name, @uri, @houseCode, @status)
  `);
  const memberCommitteeStmt = db.prepare(`
    INSERT OR REPLACE INTO member_committees
      (memberCode, committeeCode, role, startDate, endDate)
    VALUES (@memberCode, @committeeCode, @role, @startDate, @endDate)
  `);

  const memberRows = [];
  const committees = new Map();
  const memberCommittees = [];

  for (const entry of data.results ?? []) {
    const m = unwrap(entry, 'member');
    if (!m?.memberCode) continue;
    const membership = m.memberships?.[0]?.membership ?? {};
    memberRows.push({
      memberCode:   m.memberCode,
      fullName:     m.fullName ?? null,
      firstName:    m.firstName ?? null,
      lastName:     m.lastName ?? null,
      party:        membership.parties?.[0]?.party?.showAs ?? null,
      constituency: membership.represents?.[0]?.represent?.showAs ?? null,
      uri:          m.uri ?? null,
    });

    for (const c of membership.committees ?? []) {
      if (!c?.committeeCode) continue;
      // Skip committees no longer live or members who've left the committee.
      if (c.mainStatus && c.mainStatus !== 'Live') continue;
      if (c.memberDateRange?.end) continue;
      committees.set(c.committeeCode, {
        committeeCode: c.committeeCode,
        name:          c.committeeName?.[0]?.nameEn ?? null,
        uri:           c.uri ?? null,
        houseCode:     c.houseCode ?? null,
        status:        c.mainStatus ?? null,
      });
      memberCommittees.push({
        memberCode:    m.memberCode,
        committeeCode: c.committeeCode,
        role:          Array.isArray(c.role) && c.role.length ? c.role.join(', ') : null,
        startDate:     c.memberDateRange?.start ?? null,
        endDate:       c.memberDateRange?.end ?? null,
      });
    }
  }
  const tx = db.transaction(() => {
    for (const r of memberRows) stmt.run(r);
    for (const c of committees.values()) committeeStmt.run(c);
    for (const mc of memberCommittees) memberCommitteeStmt.run(mc);
  });
  tx();
  console.log(`  ${committees.size} committees, ${memberCommittees.length} committee seats`);
  return memberRows.length;
}

async function ingestDivisions(db) {
  const voteStmt = db.prepare(`
    INSERT OR REPLACE INTO votes
      (uri, voteId, date, subject, debateTitle, debateUri, isBill, outcome, taCount, nilCount, staonCount, house)
    VALUES (@uri, @voteId, @date, @subject, @debateTitle, @debateUri, @isBill, @outcome, @taCount, @nilCount, @staonCount, @house)
  `);
  const recordStmt = db.prepare(`
    INSERT OR REPLACE INTO vote_records
      (voteUri, memberCode, memberName, position)
    VALUES (?, ?, ?, ?)
  `);
  const knownMembers = new Set(
    db.prepare('SELECT memberCode FROM members').all().map(r => r.memberCode)
  );

  let voteCount = 0, recordCount = 0, linkedCount = 0;
  const batch = [];
  for await (const entry of paginate(`/divisions?chamber=dail&date_start=${INGEST_SINCE}`)) {
    batch.push(entry);
  }
  const tx = db.transaction(() => {
    for (const entry of batch) {
      const d = unwrap(entry, 'division');
      if (!d?.uri) continue;
      voteStmt.run({
        uri:         d.uri,
        voteId:      d.voteId ?? null,
        date:        d.date ?? null,
        subject:     d.subject?.showAs ?? null,
        debateTitle: d.debate?.showAs ?? null,
        debateUri:   d.debate?.uri ?? null,
        isBill:      d.isBill == null ? null : (d.isBill ? 1 : 0),
        outcome:     d.outcome ?? null,
        taCount:     d.tallies?.taVotes?.tally    ?? null,
        nilCount:    d.tallies?.nilVotes?.tally   ?? null,
        staonCount:  d.tallies?.staonVotes?.tally ?? null,
        house:       d.house?.showAs ?? null,
      });
      voteCount++;

      const buckets = [
        ['ta',    d.tallies?.taVotes?.members    ?? []],
        ['nil',   d.tallies?.nilVotes?.members   ?? []],
        ['staon', d.tallies?.staonVotes?.members ?? []],
      ];
      for (const [position, members] of buckets) {
        for (const mEntry of members) {
          const m = unwrap(mEntry, 'member');
          const code = m?.memberCode ?? memberCodeFromUri(m?.uri);
          if (!code) continue;
          recordStmt.run(d.uri, code, m?.showAs ?? m?.fullName ?? null, position);
          recordCount++;
          if (knownMembers.has(code)) linkedCount++;
        }
      }
    }
  });
  tx();

  return { voteCount, recordCount, linkedCount };
}

async function ingestQuestions(db) {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO questions
      (uri, date, questionType, askedByName, askedByMemberCode, department, debateSection, showAs)
    VALUES (@uri, @date, @questionType, @askedByName, @askedByMemberCode, @department, @debateSection, @showAs)
  `);
  let count = 0;
  const buffer = [];
  const flush = db.transaction(rs => rs.forEach(r => stmt.run(r)));
  for await (const entry of paginateDateWindowed(`/questions?chamber=dail`, INGEST_SINCE, today())) {
    const q = unwrap(entry, 'question');
    if (!q?.uri) continue;
    const by = q.by ?? {};
    const asker = unwrap(by, 'by') ?? by;
    const askerMember = asker?.member ?? asker;
    buffer.push({
      uri:               q.uri,
      date:              q.date ?? null,
      questionType:      q.questionType ?? null,
      askedByName:       askerMember?.showAs ?? askerMember?.fullName ?? null,
      askedByMemberCode: askerMember?.memberCode ?? memberCodeFromUri(askerMember?.uri),
      department:        q.to?.showAs ?? q.to?.department?.showAs ?? null,
      debateSection:     q.debateSection?.showAs ?? null,
      showAs:            q.showAs ?? null,
    });
    count++;
    if (buffer.length >= 1000) { flush(buffer); buffer.length = 0; }
  }
  if (buffer.length) flush(buffer);
  return count;
}

async function ingestBills(db) {
  const billStmt = db.prepare(`
    INSERT OR REPLACE INTO bills
      (uri, billNo, billYear, shortTitle, source, status, lastStage, sourceHref)
    VALUES (@uri, @billNo, @billYear, @shortTitle, @source, @status, @lastStage, @sourceHref)
  `);
  const sponsorStmt = db.prepare(`
    INSERT INTO bill_sponsors
      (billUri, role, byName, byMemberCode, isPrimary)
    VALUES (@billUri, @role, @byName, @byMemberCode, @isPrimary)
  `);
  db.prepare('DELETE FROM bill_sponsors').run();

  const bills = [];
  const sponsors = [];
  for await (const entry of paginate(`/legislation?chamber=dail&date_start=${INGEST_SINCE}`)) {
    const b = unwrap(entry, 'bill');
    if (!b?.uri) continue;
    // Parse year from URI like .../bill/2026/37
    const yearMatch = b.uri.match(/\/bill\/(\d{4})\/(\d+)/);
    const billYear = yearMatch ? yearMatch[1] : null;
    const billNo = b.billNo ?? (yearMatch ? yearMatch[2] : null);
    const sourceHref = billYear && billNo
      ? `https://www.oireachtas.ie/en/bills/bill/${billYear}/${billNo}/`
      : null;
    bills.push({
      uri:        b.uri,
      billNo,
      billYear,
      shortTitle: b.shortTitleEn ?? null,
      source:     b.source ?? null,
      status:     b.status ?? null,
      lastStage:  b.mostRecentStage?.event?.showAs ?? null,
      sourceHref,
    });
    for (const s of b.sponsors ?? []) {
      const sp = unwrap(s, 'sponsor');
      sponsors.push({
        billUri:      b.uri,
        role:         sp?.as?.showAs ?? null,
        byName:       sp?.by?.showAs ?? null,
        byMemberCode: memberCodeFromUri(sp?.by?.uri),
        isPrimary:    sp?.isPrimary ? 1 : 0,
      });
    }
  }
  const tx = db.transaction(() => {
    for (const b of bills) billStmt.run(b);
    for (const s of sponsors) sponsorStmt.run(s);
  });
  tx();
  return { bills: bills.length, sponsors: sponsors.length };
}

async function main() {
  const db = openDb();
  console.log('Fetching members...');
  const memberCount = await ingestMembers(db);
  console.log(`  ${memberCount} members inserted`);

  console.log('Fetching divisions...');
  const { voteCount, recordCount, linkedCount } = await ingestDivisions(db);
  console.log(`  ${voteCount} votes, ${recordCount} vote records, ${linkedCount} linked to known members`);

  console.log('Fetching bills...');
  const { bills, sponsors } = await ingestBills(db);
  console.log(`  ${bills} bills, ${sponsors} sponsor rows`);

  console.log('Fetching questions...');
  const questionCount = await ingestQuestions(db);
  console.log(`  ${questionCount} questions inserted`);

  const linkedQuestions = db
    .prepare(`SELECT COUNT(*) AS n FROM questions q
              JOIN members m ON m.memberCode = q.askedByMemberCode`)
    .get().n;
  console.log(`  ${linkedQuestions} questions linked to a known member`);

  console.log(`\nDatabase written to ${DB_PATH}`);
  db.close();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
