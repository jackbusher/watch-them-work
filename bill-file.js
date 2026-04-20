import Database from 'better-sqlite3';

const DB_PATH = 'civic.db';
const query = process.argv.slice(2).join(' ');
if (!query) {
  console.error('Usage: node bill-file.js "search terms"');
  console.error('Example: node bill-file.js "Nicotine Inhaling Products"');
  process.exit(1);
}

const terms = query.split(/\s+/).filter(Boolean);
const like = `%${query}%`;
const db = new Database(DB_PATH, { readonly: true });

const rule = '═'.repeat(78);
const h = (s) => `\n${s}\n${'─'.repeat(Math.min(s.length, 78))}`;

console.log(rule);
console.log(`BILL FILE: "${query}"`);
console.log(rule);

// 1. Bills matching
const bills = db.prepare(`
  SELECT uri, billNo, billYear, shortTitle, status, lastStage
  FROM bills WHERE shortTitle LIKE ? ORDER BY billYear DESC, billNo DESC
`).all(like);
console.log(h('Bills matching'));
if (!bills.length) console.log('  (none in bills table)');
for (const b of bills) {
  console.log(`  ${b.billNo}/${b.billYear}  ${b.shortTitle}`);
  console.log(`              ${b.status}${b.lastStage ? ' · ' + b.lastStage : ''}`);
  const sponsors = db.prepare(`
    SELECT role, byName, isPrimary FROM bill_sponsors WHERE billUri = ?
  `).all(b.uri);
  for (const s of sponsors.slice(0, 6)) {
    console.log(`              ${s.isPrimary ? '★' : '·'} ${s.role ?? 'sponsor'}: ${s.byName}`);
  }
}

// 2. Related divisions
const votes = db.prepare(`
  SELECT uri, date, debateTitle, outcome, taCount, nilCount
  FROM votes WHERE debateTitle LIKE ? ORDER BY date
`).all(like);
console.log(h('Related divisions'));
if (!votes.length) console.log('  (no divisions with this topic in debate title)');
for (const v of votes) {
  console.log(`  ${v.date}  ${v.outcome.padEnd(8)} ${v.taCount}–${v.nilCount}  ${v.debateTitle}`);
}

// 3. Vote breakdown by party (across all matching divisions)
if (votes.length) {
  const breakdown = db.prepare(`
    SELECT m.party, vr.position, COUNT(*) AS n
    FROM vote_records vr
    JOIN votes v ON v.uri = vr.voteUri
    JOIN members m USING(memberCode)
    WHERE v.debateTitle LIKE ?
    GROUP BY m.party, vr.position ORDER BY m.party, vr.position
  `).all(like);
  console.log('\n  Party × position (summed across matching divisions):');
  const byParty = {};
  for (const r of breakdown) (byParty[r.party] ??= {})[r.position] = r.n;
  for (const [party, pos] of Object.entries(byParty)) {
    console.log(`    ${party.padEnd(32)}  Tá ${String(pos.ta ?? 0).padStart(3)}   Níl ${String(pos.nil ?? 0).padStart(3)}   Staon ${String(pos.staon ?? 0).padStart(2)}`);
  }
}

// 4. Parliamentary questions mentioning the topic
const qs = db.prepare(`
  SELECT q.date, q.department, m.fullName, m.party, substr(q.showAs, 1, 100) AS snippet
  FROM questions q
  LEFT JOIN members m ON m.memberCode = q.askedByMemberCode
  WHERE q.showAs LIKE ?
  ORDER BY q.date DESC LIMIT 30
`).all(like);
console.log(h(`Parliamentary questions (latest ${qs.length})`));
if (!qs.length) console.log('  (none matching)');
for (const q of qs) {
  console.log(`  ${q.date}  ${(q.fullName ?? '?').padEnd(22)} ${(q.party ?? '').padEnd(18)} [${q.department ?? '—'}]`);
}

const qAskers = db.prepare(`
  SELECT m.fullName, m.party, COUNT(*) AS n
  FROM questions q
  JOIN members m ON m.memberCode = q.askedByMemberCode
  WHERE q.showAs LIKE ?
  GROUP BY m.memberCode ORDER BY n DESC LIMIT 10
`).all(like);
if (qAskers.length) {
  console.log('\n  Most active askers:');
  for (const r of qAskers) console.log(`    ${String(r.n).padStart(3)}  ${r.fullName.padEnd(26)} ${r.party}`);
}

// 5. Lobbying — on this topic
const lobbyWhere = `(r.subjectMatterText LIKE ? OR r.intendedResultsText LIKE ?)`;
const lobbyArgs = [like, like];

const topLobbyists = db.prepare(`
  SELECT r.lobbyistName, COUNT(*) AS n, COUNT(DISTINCT r.periodId) AS periods
  FROM lobbying_returns r
  WHERE ${lobbyWhere} AND r.nilReturn = 0
  GROUP BY r.lobbyistId ORDER BY n DESC LIMIT 20
`).all(...lobbyArgs);
console.log(h('Lobbying returns on this topic'));
if (!topLobbyists.length) console.log('  (none)');
for (const r of topLobbyists) {
  console.log(`  ${String(r.n).padStart(4)}  (${String(r.periods).padStart(2)}p)  ${r.lobbyistName}`);
}

// 6. TDs most lobbied on this topic
const tdTargets = db.prepare(`
  SELECT m.fullName, m.party, COUNT(DISTINCT r.returnId) AS returns, COUNT(DISTINCT r.lobbyistId) AS lobbyists
  FROM lobbying_returns r
  JOIN lobbying_return_dpos l USING(returnId)
  JOIN lobbying_dpos d ON d.dpoId = l.dpoId
  JOIN members m ON m.fullName = d.name
  WHERE ${lobbyWhere} AND d.jobTitle = 'TD' AND r.nilReturn = 0
  GROUP BY m.memberCode ORDER BY returns DESC LIMIT 15
`).all(...lobbyArgs);
console.log(h('Current TDs most lobbied on this topic'));
if (!tdTargets.length) console.log('  (none matching)');
for (const r of tdTargets) {
  console.log(`  ${String(r.returns).padStart(3)} (${r.lobbyists}L)  ${r.fullName.padEnd(28)} ${r.party}`);
}

// 7. Combined chronological timeline
const timeline = db.prepare(`
  SELECT substr(r.periodStart, 1, 10) AS d,
         'LOBBY' AS kind,
         r.lobbyistName AS who,
         substr(r.subjectMatterText, 1, 90) AS what
  FROM lobbying_returns r
  WHERE ${lobbyWhere} AND r.nilReturn = 0
  UNION ALL
  SELECT q.date AS d,
         'PQ   ' AS kind,
         COALESCE(m.fullName, q.askedByName) AS who,
         substr(q.showAs, instr(q.showAs, 'asked the Minister'), 90) AS what
  FROM questions q
  LEFT JOIN members m ON m.memberCode = q.askedByMemberCode
  WHERE q.showAs LIKE ?
  UNION ALL
  SELECT v.date AS d,
         'VOTE ' AS kind,
         v.outcome || ' ' || v.taCount || '-' || v.nilCount AS who,
         v.debateTitle AS what
  FROM votes v WHERE v.debateTitle LIKE ?
  ORDER BY d
`).all(...lobbyArgs, like, like);
console.log(h(`Timeline (${timeline.length} events)`));
for (const e of timeline) {
  console.log(`  ${e.d}  ${e.kind}  ${(e.who ?? '?').slice(0, 36).padEnd(36)}  ${e.what ?? ''}`);
}

console.log('\n' + rule);
db.close();
