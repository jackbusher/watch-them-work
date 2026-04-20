import Database from 'better-sqlite3';

const DB_PATH = 'civic.db';
const name = process.argv[2];
if (!name) {
  console.error('Usage: node dossier.js "TD Full Name"');
  process.exit(1);
}

const db = new Database(DB_PATH, { readonly: true });

const member = db.prepare('SELECT * FROM members WHERE fullName = ?').get(name);
if (!member) {
  const like = db.prepare('SELECT fullName FROM members WHERE fullName LIKE ? LIMIT 5').all(`%${name}%`);
  console.error(`No TD called "${name}". Did you mean: ${like.map(r => r.fullName).join(', ') || '(none)'}`);
  process.exit(1);
}

const rule = '─'.repeat(78);
const h = (s) => `\n${s}\n${'─'.repeat(s.length)}`;

console.log(rule);
console.log(`${member.fullName} — ${member.party} — ${member.constituency}`);
console.log(rule);

// Committees
const committees = db.prepare(`
  SELECT c.name, mc.role
  FROM member_committees mc JOIN committees c USING(committeeCode)
  WHERE mc.memberCode = ?
`).all(member.memberCode);
console.log(h('Committees'));
if (!committees.length) console.log('  (none on record)');
for (const c of committees) console.log(`  • ${c.name}${c.role ? ` — ${c.role}` : ''}`);

// Declared interests
const interests = db.prepare(`
  SELECT category, declaration FROM interests
  WHERE memberCode = ? OR memberName LIKE ?
  ORDER BY category
`).all(member.memberCode, `%${member.lastName || ''}%`);
console.log(h('Declared interests'));
if (!interests.length) console.log('  (none on file)');
const byCat = {};
for (const i of interests) (byCat[i.category] ??= []).push(i.declaration);
for (const [cat, decls] of Object.entries(byCat)) {
  console.log(`  ${cat}: ${decls.length}`);
  for (const d of decls.slice(0, 3)) console.log(`    • ${d.slice(0, 120)}`);
  if (decls.length > 3) console.log(`    … and ${decls.length - 3} more`);
}

// Lobbying — totals
const lobStats = db.prepare(`
  SELECT COUNT(*) AS returns, COUNT(DISTINCT r.lobbyistId) AS distinct_lobbyists
  FROM lobbying_returns r
  JOIN lobbying_return_dpos l USING(returnId)
  JOIN lobbying_dpos d ON d.dpoId = l.dpoId
  WHERE d.name = ? AND d.jobTitle = 'TD'
`).get(member.fullName);
console.log(h('Lobbying'));
console.log(`  ${lobStats.returns} returns from ${lobStats.distinct_lobbyists} distinct lobbyists`);

const topLobbyists = db.prepare(`
  SELECT r.lobbyistName, COUNT(*) AS n
  FROM lobbying_returns r
  JOIN lobbying_return_dpos l USING(returnId)
  JOIN lobbying_dpos d ON d.dpoId = l.dpoId
  WHERE d.name = ? AND d.jobTitle = 'TD'
  GROUP BY r.lobbyistId ORDER BY n DESC LIMIT 10
`).all(member.fullName);
console.log('\n  Top lobbyists:');
for (const r of topLobbyists) console.log(`    ${String(r.n).padStart(4)}  ${r.lobbyistName}`);

const topAreas = db.prepare(`
  SELECT r.publicPolicyArea, COUNT(*) AS n
  FROM lobbying_returns r
  JOIN lobbying_return_dpos l USING(returnId)
  JOIN lobbying_dpos d ON d.dpoId = l.dpoId
  WHERE d.name = ? AND d.jobTitle = 'TD' AND r.publicPolicyArea != ''
  GROUP BY r.publicPolicyArea ORDER BY n DESC LIMIT 8
`).all(member.fullName);
console.log('\n  Top policy areas:');
for (const r of topAreas) console.log(`    ${String(r.n).padStart(4)}  ${r.publicPolicyArea}`);

// Agency exposure
const AGENCIES = [
  'Hanover Media','Vulcan Consulting','Hume Brophy','Rockwood Consulting',
  'Instinctif Partners','MKC Communications','Montague Communications',
  'Fennell Public Affairs','Paul Allen','Q4PR','FTI Consulting','Gibney Communications',
  'Teneo Strategy','Red Flag Consulting','Pinnacle Public Affairs',
  "Kathleen O'Meara Public Affairs",'Lir Communications','Insight Consultants',
  'Alice Public Relations','JKS Communications','Heneghan PR','Drury',
  'Edelman Ireland','FleishmanHillard','Murray Consultants','Gordon MRM',
  'Fuzion Communications','Carr Communications','BCW','Kite Consulting',
];
const agencyPattern = AGENCIES.map(() => 'r.lobbyistName LIKE ?').join(' OR ');
const agencyArgs = AGENCIES.map(a => `%${a}%`);
const agencyHits = db.prepare(`
  SELECT r.lobbyistName, COUNT(*) AS n
  FROM lobbying_returns r
  JOIN lobbying_return_dpos l USING(returnId)
  JOIN lobbying_dpos d ON d.dpoId = l.dpoId
  WHERE d.name = ? AND d.jobTitle = 'TD' AND (${agencyPattern})
  GROUP BY r.lobbyistId ORDER BY n DESC
`).all(member.fullName, ...agencyArgs);
console.log('\n  Paid-agency lobbying:');
if (!agencyHits.length) console.log('    (none)');
for (const r of agencyHits) console.log(`    ${String(r.n).padStart(4)}  ${r.lobbyistName}`);

// Parliamentary activity
const qStats = db.prepare(`
  SELECT COUNT(*) AS n, MIN(date) AS first, MAX(date) AS last
  FROM questions WHERE askedByMemberCode = ?
`).get(member.memberCode);
console.log(h('Parliamentary questions'));
console.log(`  ${qStats.n} questions (${qStats.first ?? '—'} → ${qStats.last ?? '—'})`);
const topDepts = db.prepare(`
  SELECT department, COUNT(*) AS n FROM questions
  WHERE askedByMemberCode = ? AND department IS NOT NULL
  GROUP BY department ORDER BY n DESC LIMIT 6
`).all(member.memberCode);
console.log('\n  Top departments addressed:');
for (const r of topDepts) console.log(`    ${String(r.n).padStart(5)}  ${r.department}`);

// Votes
const vStats = db.prepare(`
  SELECT position, COUNT(*) AS n FROM vote_records
  WHERE memberCode = ? GROUP BY position
`).all(member.memberCode);
console.log(h('Voting record'));
const totalVotes = vStats.reduce((a, r) => a + r.n, 0);
console.log(`  ${totalVotes} divisions participated in`);
for (const r of vStats) console.log(`    ${r.position.padEnd(6)} ${r.n}`);

const recentVotes = db.prepare(`
  SELECT v.date, vr.position, substr(v.debateTitle, 1, 60) AS title, v.outcome
  FROM vote_records vr JOIN votes v ON v.uri = vr.voteUri
  WHERE vr.memberCode = ? ORDER BY v.date DESC LIMIT 5
`).all(member.memberCode);
console.log('\n  Most recent votes:');
for (const r of recentVotes) console.log(`    ${r.date}  ${r.position.padEnd(6)} ${r.title} (${r.outcome})`);

console.log(rule);
db.close();
