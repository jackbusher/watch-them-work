import Database from 'better-sqlite3';

const API = 'https://api.lobbying.ie/api/ReturnsSearch';
const DB_PATH = 'civic.db';
const MAX_ID = Number(process.env.MAX_ID ?? 140000);
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 12);

function openDb() {
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS lobbying_returns (
      returnId             INTEGER PRIMARY KEY,
      periodId             INTEGER,
      periodName           TEXT,
      periodStart          TEXT,
      periodEnd            TEXT,
      lobbyistId           INTEGER,
      lobbyistName         TEXT,
      subjectMatterText    TEXT,
      publicPolicyArea     TEXT,
      intendedResultsText  TEXT,
      lobbyingActivityText TEXT,
      isOnBehalfOfClient   INTEGER,
      clientsText          TEXT,
      dateCreated          TEXT,
      submittedDate        TEXT,
      nilReturn            INTEGER,
      dpoNameResolved      TEXT,
      allDpos              TEXT
    );
    CREATE TABLE IF NOT EXISTS lobbying_dpos (
      dpoId        INTEGER PRIMARY KEY,
      name         TEXT,
      jobTitle     TEXT,
      publicBody   TEXT,
      jobTitleId   INTEGER,
      publicBodyId INTEGER
    );
    CREATE TABLE IF NOT EXISTS lobbying_return_dpos (
      returnId INTEGER NOT NULL,
      dpoId    INTEGER NOT NULL,
      PRIMARY KEY (returnId, dpoId),
      FOREIGN KEY (returnId) REFERENCES lobbying_returns(returnId),
      FOREIGN KEY (dpoId)    REFERENCES lobbying_dpos(dpoId)
    );
    CREATE TABLE IF NOT EXISTS lobbying_scanned (
      returnId INTEGER PRIMARY KEY,
      status   INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lobbying_dpos_name         ON lobbying_dpos(name);
    CREATE INDEX IF NOT EXISTS idx_lobbying_return_dpos_dpo   ON lobbying_return_dpos(dpoId);
    CREATE INDEX IF NOT EXISTS idx_lobbying_returns_lobbyist  ON lobbying_returns(lobbyistId);
    CREATE INDEX IF NOT EXISTS idx_lobbying_returns_period    ON lobbying_returns(periodId);
  `);
  return db;
}

async function fetchReturn(id) {
  const res = await fetch(`${API}/${id}`, { headers: { 'User-Agent': 'watchthemwork/0.1' } });
  if (res.status === 404) return { status: 404 };
  if (!res.ok) return { status: res.status };
  return { status: 200, data: await res.json() };
}

function extractReturn(d) {
  return {
    returnId:             d.Id,
    periodId:             d.PeriodId ?? null,
    periodName:           d.PeriodName ?? null,
    periodStart:          d.Period?.StartDate ?? null,
    periodEnd:            d.Period?.EndDate ?? null,
    lobbyistId:           d.LobbyistId ?? null,
    lobbyistName:         d.Lobbyist?.Name ?? d.LobbyistNameResolved ?? null,
    subjectMatterText:    d.SubjectMatterText ?? null,
    publicPolicyArea:     d.PublicPolicyAreaName ?? null,
    intendedResultsText:  d.IntendedResultsText ?? null,
    lobbyingActivityText: d.LobbyingActivityText ?? null,
    isOnBehalfOfClient:   d.IsOnBehalfOfClient ? 1 : 0,
    clientsText:          d.ClientsText ?? null,
    dateCreated:          d.DateCreated ?? null,
    submittedDate:        d.SubmittedDate ?? null,
    nilReturn:            d.NilReturn ? 1 : 0,
    dpoNameResolved:      d.DPONameResolved ?? null,
    allDpos:              d.AllDpos ?? null,
  };
}

function extractDpos(d) {
  const out = [];
  for (const link of d.Dpos ?? []) {
    const dpo = link?.Dpo;
    if (!dpo?.Id) continue;
    out.push({
      dpoId:        dpo.Id,
      name:         dpo.Name ?? null,
      jobTitle:     dpo.JobTitle ?? null,
      publicBody:   dpo.PublicBody ?? null,
      jobTitleId:   dpo.JobTitleId ?? null,
      publicBodyId: dpo.PublicBodyId ?? null,
    });
  }
  return out;
}

async function runPool(ids, worker) {
  const queue = ids.slice();
  let done = 0;
  const start = Date.now();
  async function workerLoop() {
    while (queue.length) {
      const id = queue.shift();
      try { await worker(id); } catch (e) { console.error(`  id ${id}: ${e.message}`); }
      done++;
      if (done % 200 === 0) {
        const rate = done / ((Date.now() - start) / 1000);
        const left = queue.length;
        const eta = left / rate;
        process.stdout.write(`  ${done} done, ${left} left, ${rate.toFixed(1)} req/s, ETA ${Math.round(eta)}s      \r`);
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, workerLoop));
  process.stdout.write(' '.repeat(70) + '\r');
}

async function main() {
  const db = openDb();

  const scanned = new Set(db.prepare('SELECT returnId FROM lobbying_scanned').all().map(r => r.returnId));
  const todo = [];
  for (let id = 1; id <= MAX_ID; id++) if (!scanned.has(id)) todo.push(id);
  console.log(`${scanned.size} already scanned; ${todo.length} to fetch (up to id ${MAX_ID})`);

  const insReturn = db.prepare(`
    INSERT OR REPLACE INTO lobbying_returns
      (returnId, periodId, periodName, periodStart, periodEnd, lobbyistId, lobbyistName,
       subjectMatterText, publicPolicyArea, intendedResultsText, lobbyingActivityText,
       isOnBehalfOfClient, clientsText, dateCreated, submittedDate, nilReturn,
       dpoNameResolved, allDpos)
    VALUES (@returnId, @periodId, @periodName, @periodStart, @periodEnd, @lobbyistId, @lobbyistName,
            @subjectMatterText, @publicPolicyArea, @intendedResultsText, @lobbyingActivityText,
            @isOnBehalfOfClient, @clientsText, @dateCreated, @submittedDate, @nilReturn,
            @dpoNameResolved, @allDpos)
  `);
  const insDpo = db.prepare(`
    INSERT OR REPLACE INTO lobbying_dpos
      (dpoId, name, jobTitle, publicBody, jobTitleId, publicBodyId)
    VALUES (@dpoId, @name, @jobTitle, @publicBody, @jobTitleId, @publicBodyId)
  `);
  const insLink = db.prepare(`
    INSERT OR REPLACE INTO lobbying_return_dpos (returnId, dpoId) VALUES (?, ?)
  `);
  const insScanned = db.prepare(`
    INSERT OR REPLACE INTO lobbying_scanned (returnId, status) VALUES (?, ?)
  `);

  const persist = db.transaction((id, status, ret, dpos) => {
    insScanned.run(id, status);
    if (!ret) return;
    insReturn.run(ret);
    for (const dpo of dpos) {
      insDpo.run(dpo);
      insLink.run(ret.returnId, dpo.dpoId);
    }
  });

  let hits = 0, misses = 0;
  await runPool(todo, async (id) => {
    const { status, data } = await fetchReturn(id);
    if (status === 200 && data) {
      persist(id, 200, extractReturn(data), extractDpos(data));
      hits++;
    } else {
      persist(id, status, null, []);
      misses++;
    }
  });

  console.log(`\nDone. New hits: ${hits}, misses: ${misses}`);
  const total = db.prepare('SELECT COUNT(*) AS n FROM lobbying_returns').get().n;
  const totalDpos = db.prepare('SELECT COUNT(*) AS n FROM lobbying_dpos').get().n;
  const totalLinks = db.prepare('SELECT COUNT(*) AS n FROM lobbying_return_dpos').get().n;
  console.log(`Total in DB: ${total} returns, ${totalDpos} DPOs, ${totalLinks} return↔DPO links`);
  db.close();
}

main().catch(err => { console.error(err); process.exit(1); });
