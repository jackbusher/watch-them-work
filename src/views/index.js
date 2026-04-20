import { db, qListMembers } from '../db.js';
import { esc, ftsMatch, addDaysISO, latestCompletedMonday } from '../helpers.js';
import { HOT_TOPICS } from '../topics.js';
import { layout } from './layout.js';

// ── "This week" headlines for the index page ───────────────────────────────
const qWeekTopBills = db.prepare(`
  WITH week_votes AS (
    SELECT
      TRIM(SUBSTR(v.debateTitle, 1, INSTR(v.debateTitle||':', ':')-1)) AS bill,
      v.date, v.voteId, v.outcome, v.taCount, v.nilCount
    FROM votes v
    WHERE v.date >= ? AND v.date < ?
  ),
  latest AS (
    SELECT bill, outcome, taCount, nilCount, date,
           ROW_NUMBER() OVER (PARTITION BY bill ORDER BY date DESC, voteId DESC) AS rn
    FROM week_votes
  )
  SELECT w.bill,
         COUNT(*) AS divisions,
         MAX(w.date) AS last_date,
         l.outcome AS last_outcome,
         l.taCount || '-' || l.nilCount AS last_tally
    FROM week_votes w
    JOIN latest l ON l.bill = w.bill AND l.rn = 1
   GROUP BY w.bill
   ORDER BY divisions DESC, last_date DESC
   LIMIT 4
`);
const qWeekTopLobbied = db.prepare(`
  SELECT m.memberCode, m.fullName, m.party, m.constituency,
         COUNT(DISTINCT r.returnId) AS n
  FROM lobbying_returns r
  JOIN lobbying_return_dpos rd ON rd.returnId = r.returnId
  JOIN lobbying_dpos d ON d.dpoId = rd.dpoId
  JOIN members m ON lower(m.fullName) = lower(d.name)
  WHERE r.nilReturn = 0
    AND substr(r.submittedDate, 1, 10) >= ? AND substr(r.submittedDate, 1, 10) < ?
  GROUP BY m.memberCode
  ORDER BY n DESC
  LIMIT 3
`);
const qWeekTopicPQ = db.prepare(`
  SELECT COUNT(*) AS n
  FROM questions_fts
  JOIN questions q ON q.rowid = questions_fts.rowid
  WHERE questions_fts MATCH ? AND q.date >= ? AND q.date < ?
`);

export function weekIndexData(monday) {
  const nextMonday = addDaysISO(monday, 7);
  const topBills = qWeekTopBills.all(monday, nextMonday);
  const topLobbied = qWeekTopLobbied.all(monday, nextMonday);
  const topicSpikes = HOT_TOPICS
    .map(t => ({ topic: t, n: qWeekTopicPQ.get(ftsMatch(t.keywords), monday, nextMonday).n }))
    .filter(x => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3);
  return { monday, nextMonday, topBills, topLobbied, topicSpikes };
}

export function renderIndex() {
  const members = qListMembers.all();
  const monday = latestCompletedMonday();
  const wk = weekIndexData(monday);

  const fmtDay = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IE', { weekday: 'short', day: 'numeric', month: 'short' });
  const sunday = addDaysISO(monday, 6);

  const constituencies = [...new Set(members.map(m => m.constituency).filter(Boolean))].sort();

  const outcomeText = (o, tally) => {
    if (!o) return '';
    const word = o === 'Carried' ? 'passed' : o === 'Lost' ? 'failed' : o.toLowerCase();
    const tallyText = tally ? ` ${tally}` : '';
    return ` — ${word}${tallyText}`;
  };

  // "This week" headlines — assembled from the data, not canned.
  const headlines = [];
  for (const b of wk.topBills) {
    headlines.push({
      kind: 'vote',
      html: `<strong>${esc(b.bill)}</strong> — ${b.divisions} division${b.divisions === 1 ? '' : 's'}${esc(outcomeText(b.last_outcome, b.last_tally))}`,
    });
  }
  if (wk.topLobbied[0]) {
    const t = wk.topLobbied[0];
    headlines.push({
      kind: 'lobby',
      html: `Most lobbied: <a href="/td/${encodeURIComponent(t.memberCode)}"><strong>${esc(t.fullName)}</strong></a> <span class="muted">${esc(t.party ?? '')} · ${esc(t.constituency ?? '')}</span> — ${t.n} lobbying return${t.n === 1 ? '' : 's'} filed`,
    });
  }
  if (wk.topicSpikes[0]) {
    const s = wk.topicSpikes[0];
    headlines.push({
      kind: 'pq',
      html: `Most active topic: <a href="/topic/${esc(s.topic.slug)}"><strong>${esc(s.topic.label)}</strong></a> — ${s.n} parliamentary question${s.n === 1 ? '' : 's'} asked`,
    });
  }

  const body = `
    <section class="hero">
      <h1>Watch Them Work</h1>
      <p class="tagline">See what your TDs have been doing.</p>
      <form class="picker" onsubmit="if(!this.c.value)return false;window.location='/week/constituency/'+encodeURIComponent(this.c.value);return false;">
        <select name="c" class="picker-select">
          <option value="" disabled selected>Pick your constituency…</option>
          ${constituencies.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
        </select>
        <button class="picker-btn">See this week →</button>
      </form>
    </section>

    <section class="headlines-section">
      <h2>This week in the Dáil <span class="subtle">${fmtDay(monday)}–${fmtDay(sunday)}</span></h2>
      ${headlines.length === 0 ? `
        <p class="muted">Quiet week — the Dáil may have been on recess or between sittings.</p>
      ` : `
        <ul class="headlines">
          ${headlines.map(h => `<li class="headline hl-${h.kind}">${h.html}</li>`).join('')}
        </ul>
      `}
    </section>

    <section>
      <h2>Browse by topic</h2>
      <div class="topic-chips">
        ${HOT_TOPICS.map(t => `
          <a href="/topic/${esc(t.slug)}" class="topic-pill">${esc(t.label)}</a>
        `).join('')}
        <a href="/topics" class="topic-pill topic-pill-all">all topics →</a>
      </div>
    </section>

    <p class="muted" style="margin-top:1.5rem;font-size:.9rem">
      Know a TD by name instead? <a href="/find" style="color:inherit;border-bottom:1px dotted var(--border);text-decoration:none">Search by name →</a>
    </p>
  `;
  return layout('Watch Them Work — see what your TDs have been doing', body);
}
