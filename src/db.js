import Database from 'better-sqlite3';

const DB_PATH = 'civic.db';

// ── FTS5 setup: build fast text indexes on the big tables so topic LIKE
// queries stop doing full scans. Idempotent — only rebuilds when out of date.
{
  const dbw = new Database(DB_PATH);
  dbw.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS questions_fts USING fts5(
      showAs, content='questions', content_rowid='rowid', tokenize='unicode61'
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS lobbying_fts USING fts5(
      subjectMatterText, intendedResultsText,
      content='lobbying_returns', content_rowid='rowid', tokenize='unicode61'
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS votes_fts USING fts5(
      debateTitle, content='votes', content_rowid='rowid', tokenize='unicode61'
    );
  `);
  // Rebuild if the FTS can't match a common sentinel token. Self-consistent
  // with how we query (MATCH) — avoids the LIKE-vs-MATCH tokenisation mismatch
  // that triggered spurious rebuilds. Sentinels are plain lowercase single
  // tokens that appear in virtually every row of their source column.
  const checkRebuild = (tbl, fts, sentinelToken) => {
    const src = dbw.prepare(`SELECT COUNT(*) AS n FROM ${tbl}`).get().n;
    if (src === 0) return;  // nothing to index
    const ftsHits = dbw.prepare(
      `SELECT COUNT(*) AS n FROM ${fts} WHERE ${fts} MATCH ?`
    ).get(sentinelToken).n;
    if (ftsHits === 0) {
      process.stdout.write(`  rebuilding ${fts} (${src} rows)... `);
      const t = Date.now();
      dbw.exec(`INSERT INTO ${fts}(${fts}) VALUES('rebuild');`);
      console.log(`${((Date.now() - t) / 1000).toFixed(1)}s`);
    }
  };
  checkRebuild('questions', 'questions_fts', 'deputy');      // appears in every PQ ("Deputy X asked…")
  checkRebuild('lobbying_returns', 'lobbying_fts', 'the');   // common stop-ish word indexed by unicode61
  checkRebuild('votes', 'votes_fts', 'bill');                // lowercase, matches "Bill" in debateTitle

  // Mark current members (those who voted or asked a PQ in the current
  // 34th Dáil). Members table spans 32nd/33rd/34th since we backfilled.
  const memberCols = new Set(dbw.prepare('PRAGMA table_info(members)').all().map(r => r.name));
  if (!memberCols.has('isCurrent')) {
    dbw.exec(`ALTER TABLE members ADD COLUMN isCurrent INTEGER DEFAULT 0`);
  }
  const DAIL_34_CUTOFF = '2024-11-29';
  dbw.exec(`
    UPDATE members SET isCurrent = 0;
    UPDATE members SET isCurrent = 1 WHERE memberCode IN (
      SELECT DISTINCT vr.memberCode FROM vote_records vr
      JOIN votes v ON v.uri = vr.voteUri
      WHERE v.date >= '${DAIL_34_CUTOFF}'
      UNION
      SELECT DISTINCT askedByMemberCode FROM questions
      WHERE date >= '${DAIL_34_CUTOFF}' AND askedByMemberCode IS NOT NULL
    );
  `);
  const currentCount = dbw.prepare('SELECT COUNT(*) AS n FROM members WHERE isCurrent = 1').get().n;
  console.log(`  ${currentCount} current TDs flagged (of ${dbw.prepare('SELECT COUNT(*) AS n FROM members').get().n} total)`);
  // Keep FTS in sync with future ingests.
  dbw.exec(`
    CREATE TRIGGER IF NOT EXISTS questions_fts_ai AFTER INSERT ON questions BEGIN
      INSERT INTO questions_fts(rowid, showAs) VALUES (new.rowid, new.showAs);
    END;
    CREATE TRIGGER IF NOT EXISTS questions_fts_ad AFTER DELETE ON questions BEGIN
      INSERT INTO questions_fts(questions_fts, rowid, showAs) VALUES ('delete', old.rowid, old.showAs);
    END;
    CREATE TRIGGER IF NOT EXISTS questions_fts_au AFTER UPDATE ON questions BEGIN
      INSERT INTO questions_fts(questions_fts, rowid, showAs) VALUES ('delete', old.rowid, old.showAs);
      INSERT INTO questions_fts(rowid, showAs) VALUES (new.rowid, new.showAs);
    END;
    CREATE TRIGGER IF NOT EXISTS lobbying_fts_ai AFTER INSERT ON lobbying_returns BEGIN
      INSERT INTO lobbying_fts(rowid, subjectMatterText, intendedResultsText)
        VALUES (new.rowid, new.subjectMatterText, new.intendedResultsText);
    END;
    CREATE TRIGGER IF NOT EXISTS lobbying_fts_ad AFTER DELETE ON lobbying_returns BEGIN
      INSERT INTO lobbying_fts(lobbying_fts, rowid, subjectMatterText, intendedResultsText)
        VALUES ('delete', old.rowid, old.subjectMatterText, old.intendedResultsText);
    END;
    CREATE TRIGGER IF NOT EXISTS lobbying_fts_au AFTER UPDATE ON lobbying_returns BEGIN
      INSERT INTO lobbying_fts(lobbying_fts, rowid, subjectMatterText, intendedResultsText)
        VALUES ('delete', old.rowid, old.subjectMatterText, old.intendedResultsText);
      INSERT INTO lobbying_fts(rowid, subjectMatterText, intendedResultsText)
        VALUES (new.rowid, new.subjectMatterText, new.intendedResultsText);
    END;
    CREATE TRIGGER IF NOT EXISTS votes_fts_ai AFTER INSERT ON votes BEGIN
      INSERT INTO votes_fts(rowid, debateTitle) VALUES (new.rowid, new.debateTitle);
    END;
    CREATE TRIGGER IF NOT EXISTS votes_fts_ad AFTER DELETE ON votes BEGIN
      INSERT INTO votes_fts(votes_fts, rowid, debateTitle) VALUES ('delete', old.rowid, old.debateTitle);
    END;
    CREATE TRIGGER IF NOT EXISTS votes_fts_au AFTER UPDATE ON votes BEGIN
      INSERT INTO votes_fts(votes_fts, rowid, debateTitle) VALUES ('delete', old.rowid, old.debateTitle);
      INSERT INTO votes_fts(rowid, debateTitle) VALUES (new.rowid, new.debateTitle);
    END;
  `);
  dbw.close();
}

export const db = new Database(DB_PATH, { readonly: true });

// ───────────────────────────────────────────── queries

export const qListMembers = db.prepare(
  `SELECT memberCode, fullName, party, constituency
     FROM members
    WHERE isCurrent = 1
    ORDER BY constituency, fullName`
);

export const qFindMember = db.prepare(
  `SELECT * FROM members WHERE memberCode = ?`
);

export const qVotingTotals = db.prepare(
  `SELECT
     COUNT(*)                                          AS total,
     SUM(CASE WHEN position='ta'    THEN 1 ELSE 0 END) AS ta,
     SUM(CASE WHEN position='nil'   THEN 1 ELSE 0 END) AS nil,
     SUM(CASE WHEN position='staon' THEN 1 ELSE 0 END) AS staon
   FROM vote_records WHERE memberCode = ?`
);

export const qVoteCount = db.prepare(`SELECT COUNT(*) AS n FROM votes`);

export const qPartyAnalysis = db.prepare(
  `WITH my_votes AS (
     SELECT voteUri, position AS mine FROM vote_records WHERE memberCode = ?
   ),
   party_counts AS (
     SELECT vr.voteUri, vr.position, COUNT(*) AS n
       FROM vote_records vr
       JOIN members m ON m.memberCode = vr.memberCode
      WHERE m.party = ? AND m.memberCode != ?
      GROUP BY vr.voteUri, vr.position
   ),
   party_ranked AS (
     SELECT voteUri, position,
            ROW_NUMBER() OVER (PARTITION BY voteUri ORDER BY n DESC) AS rk
       FROM party_counts
   ),
   party_majority AS (
     SELECT voteUri, position AS party_pos FROM party_ranked WHERE rk = 1
   )
   SELECT
     SUM(CASE WHEN my_votes.mine = pm.party_pos THEN 1 ELSE 0 END) AS agreed,
     SUM(CASE WHEN my_votes.mine != pm.party_pos THEN 1 ELSE 0 END) AS dissented,
     COUNT(*) AS comparable
   FROM my_votes JOIN party_majority pm ON pm.voteUri = my_votes.voteUri`
);

export const qDissents = db.prepare(
  `WITH my_votes AS (
     SELECT voteUri, position FROM vote_records WHERE memberCode = ?
   ),
   party_counts AS (
     SELECT vr.voteUri, vr.position, COUNT(*) AS n
       FROM vote_records vr
       JOIN members m ON m.memberCode = vr.memberCode
      WHERE m.party = ? AND m.memberCode != ?
      GROUP BY vr.voteUri, vr.position
   ),
   party_ranked AS (
     SELECT voteUri, position,
            ROW_NUMBER() OVER (PARTITION BY voteUri ORDER BY n DESC) AS rk
       FROM party_counts
   )
   SELECT v.date, v.voteId, v.debateTitle, v.subject, v.outcome, v.debateUri,
          my_votes.position AS mine, pr.position AS party_pos
     FROM my_votes
     JOIN party_ranked pr ON pr.voteUri = my_votes.voteUri AND pr.rk = 1
     JOIN votes v ON v.uri = my_votes.voteUri
    WHERE my_votes.position != pr.position
    ORDER BY v.date DESC`
);

export const qRecentVotes = db.prepare(
  `SELECT v.date, v.voteId, vr.position, v.outcome,
          v.debateTitle, v.subject, v.debateUri
     FROM vote_records vr
     JOIN votes v ON v.uri = vr.voteUri
    WHERE vr.memberCode = ?
    ORDER BY v.date DESC, v.voteId DESC
    LIMIT 15`
);

export const qPqCount = db.prepare(
  `SELECT COUNT(*) AS n FROM questions WHERE askedByMemberCode = ?`
);

export const qTopDepts = db.prepare(
  `SELECT department, COUNT(*) AS n FROM questions
    WHERE askedByMemberCode = ? AND department IS NOT NULL
    GROUP BY department ORDER BY n DESC LIMIT 8`
);

export const qRecentPqs = db.prepare(
  `SELECT date, department, showAs FROM questions
    WHERE askedByMemberCode = ? ORDER BY date DESC LIMIT 10`
);
export const qAllPqsByMember = db.prepare(
  `SELECT date, department, showAs FROM questions
    WHERE askedByMemberCode = ? ORDER BY date DESC`
);
export const qRecentVotesFull = db.prepare(
  `SELECT v.uri, v.date, v.voteId, v.debateTitle, v.subject,
          v.outcome, v.taCount, v.nilCount, vr.position
     FROM vote_records vr JOIN votes v ON v.uri = vr.voteUri
    WHERE vr.memberCode = ?
    ORDER BY v.date DESC, v.voteId DESC LIMIT 60`
);

// Lobbying: targets are "Designated Public Officials" (DPOs) keyed by
// name + role + public body. A current TD who has also served as Minister,
// Senator, etc. appears under multiple DPO rows — we match by lower(name)
// and aggregate. Zero name collisions exist between `members` and `lobbying_dpos`
// so this match is clean. Filter to the 34th Dáil window.
export const DAIL_34_START = '2024-11-29';

export const qLobbyingCount = db.prepare(
  `SELECT COUNT(DISTINCT r.returnId) AS n
     FROM members m
     JOIN lobbying_dpos d ON lower(d.name) = lower(m.fullName)
     JOIN lobbying_return_dpos rd ON rd.dpoId = d.dpoId
     JOIN lobbying_returns r ON r.returnId = rd.returnId
    WHERE m.memberCode = ? AND r.nilReturn = 0 AND r.periodEnd >= '${DAIL_34_START}'`
);

export const qLobbyingTopLobbyists = db.prepare(
  `SELECT r.lobbyistName, COUNT(DISTINCT r.returnId) AS n
     FROM members m
     JOIN lobbying_dpos d ON lower(d.name) = lower(m.fullName)
     JOIN lobbying_return_dpos rd ON rd.dpoId = d.dpoId
     JOIN lobbying_returns r ON r.returnId = rd.returnId
    WHERE m.memberCode = ? AND r.nilReturn = 0 AND r.periodEnd >= '${DAIL_34_START}'
    GROUP BY r.lobbyistId
    ORDER BY n DESC LIMIT 8`
);

export const qLobbyingTopAreas = db.prepare(
  `SELECT r.publicPolicyArea, COUNT(DISTINCT r.returnId) AS n
     FROM members m
     JOIN lobbying_dpos d ON lower(d.name) = lower(m.fullName)
     JOIN lobbying_return_dpos rd ON rd.dpoId = d.dpoId
     JOIN lobbying_returns r ON r.returnId = rd.returnId
    WHERE m.memberCode = ? AND r.nilReturn = 0 AND r.periodEnd >= '${DAIL_34_START}'
      AND r.publicPolicyArea IS NOT NULL AND r.publicPolicyArea != ''
    GROUP BY r.publicPolicyArea
    ORDER BY n DESC LIMIT 6`
);

export const qLobbyingRecent = db.prepare(
  `SELECT r.returnId, r.lobbyistId, r.lobbyistName, r.subjectMatterText, r.publicPolicyArea,
          r.periodName, r.submittedDate
     FROM members m
     JOIN lobbying_dpos d ON lower(d.name) = lower(m.fullName)
     JOIN lobbying_return_dpos rd ON rd.dpoId = d.dpoId
     JOIN lobbying_returns r ON r.returnId = rd.returnId
    WHERE m.memberCode = ? AND r.nilReturn = 0 AND r.periodEnd >= '${DAIL_34_START}'
    GROUP BY r.returnId
    ORDER BY r.submittedDate DESC LIMIT 80`
);

// ── Timeline queries (for the topic-centric TD view) ───────────────────────
// Three lightweight pulls that share a q (LIKE) filter, merged and sorted in JS.
export const qLobbyTimelineAll = db.prepare(
  `SELECT r.returnId, r.lobbyistName, r.subjectMatterText, r.publicPolicyArea,
          r.submittedDate, r.periodName, r.periodStart
     FROM members m
     JOIN lobbying_dpos d ON lower(d.name) = lower(m.fullName)
     JOIN lobbying_return_dpos rd ON rd.dpoId = d.dpoId
     JOIN lobbying_returns r ON r.returnId = rd.returnId
    WHERE m.memberCode = ? AND r.nilReturn = 0 AND r.periodEnd >= '${DAIL_34_START}'
    GROUP BY r.returnId
    ORDER BY COALESCE(r.submittedDate, r.periodStart) DESC LIMIT 40`
);
export const qLobbyTimelineFiltered = db.prepare(
  `SELECT r.returnId, r.lobbyistName, r.subjectMatterText, r.publicPolicyArea,
          r.submittedDate, r.periodName, r.periodStart
     FROM members m
     JOIN lobbying_dpos d ON lower(d.name) = lower(m.fullName)
     JOIN lobbying_return_dpos rd ON rd.dpoId = d.dpoId
     JOIN lobbying_returns r ON r.returnId = rd.returnId
    WHERE m.memberCode = ? AND r.nilReturn = 0 AND r.periodEnd >= '${DAIL_34_START}'
      AND (r.subjectMatterText LIKE ? OR r.intendedResultsText LIKE ? OR r.publicPolicyArea LIKE ?)
    GROUP BY r.returnId
    ORDER BY COALESCE(r.submittedDate, r.periodStart) DESC`
);
export const qPqTimelineAll = db.prepare(
  `SELECT date, department, showAs, uri FROM questions
    WHERE askedByMemberCode = ? ORDER BY date DESC LIMIT 40`
);
export const qPqTimelineFiltered = db.prepare(
  `SELECT date, department, showAs, uri FROM questions
    WHERE askedByMemberCode = ? AND (showAs LIKE ? OR department LIKE ?)
    ORDER BY date DESC`
);
export const qVoteTimelineAll = db.prepare(
  `SELECT v.date, v.debateTitle, v.subject, v.outcome, v.taCount, v.nilCount, vr.position, v.uri, v.debateUri
     FROM vote_records vr JOIN votes v ON v.uri = vr.voteUri
    WHERE vr.memberCode = ? ORDER BY v.date DESC, v.voteId DESC LIMIT 25`
);
export const qVoteTimelineFiltered = db.prepare(
  `SELECT v.date, v.debateTitle, v.subject, v.outcome, v.taCount, v.nilCount, vr.position, v.uri, v.debateUri
     FROM vote_records vr JOIN votes v ON v.uri = vr.voteUri
    WHERE vr.memberCode = ? AND v.debateTitle LIKE ? ORDER BY v.date DESC, v.voteId DESC`
);

export const qMemberCommittees = db.prepare(
  `SELECT c.name, c.uri, mc.role
     FROM member_committees mc
     JOIN committees c ON c.committeeCode = mc.committeeCode
    WHERE mc.memberCode = ? AND mc.endDate IS NULL
    ORDER BY c.name`
);

export const qMemberInterests = db.prepare(
  `SELECT category, categoryLabel, declaration, sourcePdf
     FROM interests
    WHERE memberCode = ?
    ORDER BY
      CASE category
        WHEN 'occupations'   THEN 1
        WHEN 'directorships' THEN 2
        WHEN 'remunerated'   THEN 3
        WHEN 'shares'        THEN 4
        WHEN 'land'          THEN 5
        WHEN 'contracts'     THEN 6
        WHEN 'property_lent' THEN 7
        WHEN 'travel'        THEN 8
        WHEN 'gifts'         THEN 9
        ELSE 10 END`
);

export const qListByConstituency = db.prepare(
  `SELECT memberCode, fullName, party
     FROM members
    WHERE constituency = ? AND isCurrent = 1
    ORDER BY fullName`
);

export const qVotesForTheme = db.prepare(
  `SELECT v.date, v.uri, v.debateTitle, v.subject, v.outcome, vr.position
     FROM vote_records vr
     JOIN votes v ON v.uri = vr.voteUri
    WHERE vr.memberCode = ?
    ORDER BY v.date DESC`
);
