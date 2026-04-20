import { db } from './db.js';
import { ftsMatch } from './helpers.js';

// ── Hot topics (replaces the old theme-based "Notable findings") ────────────
// A curated list of policy areas with a real lobbying + PQ + vote footprint.
// Each topic is queried via simple keyword LIKE across all three tables.
// Index page shows cards; /topic/:slug shows the full file.
export const HOT_TOPICS = [
  {
    slug: 'nicotine',
    label: 'Nicotine, Vaping & Tobacco',
    description: 'Public Health (Nicotine Inhaling Products) Bill and related regulation',
    keywords: ['nicotine', 'tobacco', 'vaping', 'vape', 'e-cigarette', 'cigarettes'],
  },
  {
    slug: 'housing',
    label: 'Housing & Tenancy',
    description: 'Renter protections, HAP, planning, defective concrete, homelessness',
    keywords: ['housing', 'tenancy', 'tenant', 'landlord', 'rent pressure', 'HAP', 'eviction', 'homeless', 'derelict', 'defective concrete', 'mica'],
  },
  {
    slug: 'immigration',
    label: 'Immigration & Asylum',
    description: 'International Protection Bill, asylum process, direct provision',
    keywords: ['asylum', 'international protection', 'migrant', 'migration', 'direct provision', 'refugee'],
  },
  {
    slug: 'climate',
    label: 'Climate, Energy & Data Centres',
    description: 'Carbon budgets, renewables, grid capacity, offshore wind',
    keywords: ['climate', 'carbon', 'emissions', 'renewable', 'wind farm', 'offshore wind', 'data centre', 'data center', 'grid capacity'],
  },
  {
    slug: 'agriculture',
    label: 'Agriculture & Farming',
    description: 'Nitrates, CAP, ACRES, dairy and beef supports',
    keywords: ['nitrates', 'CAP ', 'agriculture', 'dairy', 'suckler', 'ACRES', 'TAMS', 'nitrate'],
  },
  {
    slug: 'health',
    label: 'Health & HSE',
    description: 'HSE waiting lists, hospital capacity, Sláintecare',
    keywords: ['HSE', 'hospital', 'waiting list', 'Sláintecare', 'Slaintecare', 'health service'],
  },
  {
    slug: 'palestine',
    label: 'Israel / Palestine',
    description: 'Occupied Territories Bill, Gaza, diplomatic engagement',
    keywords: ['Palestine', 'Gaza', 'Israel', 'Occupied Territories'],
  },
];

// Prepared once at module load; reused for every topic.
const qCardLobby = db.prepare(`
  SELECT COUNT(DISTINCT r.returnId) AS all_time,
         SUM(CASE WHEN date(r.periodEnd) >= date('now','-12 months') THEN 1 ELSE 0 END) AS recent
  FROM lobbying_fts JOIN lobbying_returns r ON r.rowid = lobbying_fts.rowid
  WHERE lobbying_fts MATCH ? AND r.nilReturn = 0
`);
const qCardPqs = db.prepare(`
  SELECT COUNT(*) AS all_time,
         SUM(CASE WHEN date(q.date) >= date('now','-12 months') THEN 1 ELSE 0 END) AS recent
  FROM questions_fts JOIN questions q ON q.rowid = questions_fts.rowid
  WHERE questions_fts MATCH ?
`);
const qCardVotes = db.prepare(`
  SELECT COUNT(DISTINCT v.uri) AS all_time,
         SUM(CASE WHEN date(v.date) >= date('now','-12 months') THEN 1 ELSE 0 END) AS recent
  FROM votes_fts JOIN votes v ON v.rowid = votes_fts.rowid
  WHERE votes_fts MATCH ?
`);
const qCardTopLobbyists = db.prepare(`
  SELECT r.lobbyistName, COUNT(DISTINCT r.returnId) AS n
  FROM lobbying_fts JOIN lobbying_returns r ON r.rowid = lobbying_fts.rowid
  WHERE lobbying_fts MATCH ? AND r.nilReturn = 0
  GROUP BY r.lobbyistId
  ORDER BY n DESC LIMIT 5
`);

const qFullTopLobbyists = db.prepare(`
  SELECT r.lobbyistName, COUNT(DISTINCT r.returnId) AS n
  FROM lobbying_fts JOIN lobbying_returns r ON r.rowid = lobbying_fts.rowid
  WHERE lobbying_fts MATCH ? AND r.nilReturn = 0
  GROUP BY r.lobbyistId
  ORDER BY n DESC LIMIT 20
`);
const qFullTopTDs = db.prepare(`
  SELECT m.memberCode, m.fullName, m.party,
         COUNT(DISTINCT r.returnId) AS n
  FROM lobbying_fts
  JOIN lobbying_returns r ON r.rowid = lobbying_fts.rowid
  JOIN lobbying_return_dpos rd ON rd.returnId = r.returnId
  JOIN lobbying_dpos d ON d.dpoId = rd.dpoId
  JOIN members m ON lower(m.fullName) = lower(d.name)
  WHERE lobbying_fts MATCH ? AND r.nilReturn = 0
  GROUP BY m.memberCode
  ORDER BY n DESC LIMIT 15
`);
const qFullTopAskers = db.prepare(`
  SELECT m.memberCode, m.fullName, m.party, COUNT(*) AS n
  FROM questions_fts
  JOIN questions q ON q.rowid = questions_fts.rowid
  JOIN members m ON m.memberCode = q.askedByMemberCode
  WHERE questions_fts MATCH ?
  GROUP BY m.memberCode
  ORDER BY n DESC LIMIT 15
`);
// Two variants per event query: capped (default page) vs uncapped (?all=1).
const qFullLobbyEventsCapped = db.prepare(`
  SELECT r.returnId, r.lobbyistName, r.subjectMatterText, r.publicPolicyArea,
         COALESCE(r.submittedDate, r.periodStart) AS d, r.periodName
  FROM lobbying_fts JOIN lobbying_returns r ON r.rowid = lobbying_fts.rowid
  WHERE lobbying_fts MATCH ? AND r.nilReturn = 0
  ORDER BY d DESC LIMIT 500
`);
const qFullLobbyEventsAll = db.prepare(`
  SELECT r.returnId, r.lobbyistName, r.subjectMatterText, r.publicPolicyArea,
         COALESCE(r.submittedDate, r.periodStart) AS d, r.periodName
  FROM lobbying_fts JOIN lobbying_returns r ON r.rowid = lobbying_fts.rowid
  WHERE lobbying_fts MATCH ? AND r.nilReturn = 0
  ORDER BY d DESC
`);
const qFullPqEventsCapped = db.prepare(`
  SELECT q.date, q.department, q.showAs, m.fullName, m.party, m.memberCode
  FROM questions_fts
  JOIN questions q ON q.rowid = questions_fts.rowid
  LEFT JOIN members m ON m.memberCode = q.askedByMemberCode
  WHERE questions_fts MATCH ?
  ORDER BY q.date DESC LIMIT 500
`);
const qFullPqEventsAll = db.prepare(`
  SELECT q.date, q.department, q.showAs, m.fullName, m.party, m.memberCode
  FROM questions_fts
  JOIN questions q ON q.rowid = questions_fts.rowid
  LEFT JOIN members m ON m.memberCode = q.askedByMemberCode
  WHERE questions_fts MATCH ?
  ORDER BY q.date DESC
`);
const qFullVoteEvents = db.prepare(`
  SELECT v.uri, v.date, v.debateTitle, v.subject, v.outcome, v.taCount, v.nilCount
  FROM votes_fts JOIN votes v ON v.rowid = votes_fts.rowid
  WHERE votes_fts MATCH ?
  ORDER BY v.date DESC, v.voteId DESC
`);
const qFullTotalLobby = db.prepare(`
  SELECT COUNT(DISTINCT r.returnId) AS n
  FROM lobbying_fts JOIN lobbying_returns r ON r.rowid = lobbying_fts.rowid
  WHERE lobbying_fts MATCH ? AND r.nilReturn = 0
`);
const qFullTotalPq = db.prepare(`
  SELECT COUNT(*) AS n FROM questions_fts WHERE questions_fts MATCH ?
`);

const _topicCardCache = new Map();
export function topicCardData(topic) {
  if (_topicCardCache.has(topic.slug)) return _topicCardCache.get(topic.slug);
  const match = ftsMatch(topic.keywords);
  const lobby = qCardLobby.get(match);
  const pqs   = qCardPqs.get(match);
  const votes = qCardVotes.get(match);
  const topLobbyists = qCardTopLobbyists.all(match);
  const data = {
    ...topic,
    lobby: { all: lobby.all_time ?? 0, recent: lobby.recent ?? 0 },
    pqs:   { all: pqs.all_time ?? 0,   recent: pqs.recent ?? 0 },
    votes: { all: votes.all_time ?? 0, recent: votes.recent ?? 0 },
    topLobbyists,
  };
  _topicCardCache.set(topic.slug, data);
  return data;
}

const _topicFullCache = new Map();
export function topicFullData(topic, all = false) {
  const key = `${topic.slug}|${all ? 'all' : 'recent'}`;
  if (_topicFullCache.has(key)) return _topicFullCache.get(key);

  const match = ftsMatch(topic.keywords);
  const topLobbyists = qFullTopLobbyists.all(match);
  const topTDs       = qFullTopTDs.all(match);
  const topAskers    = qFullTopAskers.all(match);
  const lobbyEvents  = (all ? qFullLobbyEventsAll : qFullLobbyEventsCapped).all(match);
  const pqEvents     = (all ? qFullPqEventsAll    : qFullPqEventsCapped).all(match);
  const voteEvents   = qFullVoteEvents.all(match);
  const totalLobby   = qFullTotalLobby.get(match).n;
  const totalPq      = qFullTotalPq.get(match).n;

  const data = {
    topic, topLobbyists, topTDs, topAskers, lobbyEvents, pqEvents, voteEvents,
    totals: { lobby: totalLobby, pq: totalPq, vote: voteEvents.length },
    isCapped: !all && (lobbyEvents.length >= 500 || pqEvents.length >= 500),
  };
  _topicFullCache.set(key, data);
  return data;
}
