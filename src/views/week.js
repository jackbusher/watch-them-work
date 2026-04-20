import { db, qListByConstituency } from '../db.js';
import {
  esc, breadcrumb, simplifyBillTitle, translateDivision,
  stripQuestionPrefix, shortDescription, addDaysISO,
} from '../helpers.js';
import { billInfoForTitle } from '../bills.js';
import { layout } from './layout.js';

// ── Weekly constituency digest ─────────────────────────────────────────────
// "What did your TDs do this week?" — group votes/PQs/lobbying by TD,
// bounded to a Mon–Sun window. Push not pull: designed to read like a
// newsletter, not a dashboard.

const qWeekVotes = db.prepare(`
  SELECT m.memberCode, m.fullName, m.party, v.date, v.debateTitle, v.subject,
         vr.position, v.outcome, v.taCount, v.nilCount, v.uri
  FROM vote_records vr
  JOIN votes v ON v.uri = vr.voteUri
  JOIN members m USING(memberCode)
  WHERE m.constituency = ? AND v.date >= ? AND v.date < ?
  ORDER BY m.fullName, v.date, v.voteId
`);
const qWeekPQs = db.prepare(`
  SELECT m.memberCode, m.fullName, m.party, q.date, q.department, q.showAs, q.uri
  FROM questions q
  JOIN members m ON m.memberCode = q.askedByMemberCode
  WHERE m.constituency = ? AND q.date >= ? AND q.date < ?
  ORDER BY m.fullName, q.date
`);
const qWeekLobby = db.prepare(`
  SELECT m.memberCode, m.fullName, m.party,
         r.lobbyistName, r.subjectMatterText, r.publicPolicyArea,
         substr(r.submittedDate, 1, 10) AS date
  FROM members m
  JOIN lobbying_dpos d ON lower(d.name) = lower(m.fullName)
  JOIN lobbying_return_dpos rd ON rd.dpoId = d.dpoId
  JOIN lobbying_returns r ON r.returnId = rd.returnId
  WHERE m.constituency = ? AND r.nilReturn = 0
    AND substr(r.submittedDate, 1, 10) >= ? AND substr(r.submittedDate, 1, 10) < ?
  ORDER BY m.fullName, r.submittedDate
`);

export function weeklyConstituencyData(name, mondayStr) {
  const members = qListByConstituency.all(name);
  if (!members.length) return null;
  const nextMonday = addDaysISO(mondayStr, 7);

  const votes = qWeekVotes.all(name, mondayStr, nextMonday);
  const pqs   = qWeekPQs.all(name, mondayStr, nextMonday);
  const lobby = qWeekLobby.all(name, mondayStr, nextMonday);

  const byTD = new Map();
  for (const m of members) byTD.set(m.memberCode, { ...m, votes: [], pqs: [], lobby: [] });
  for (const v of votes) byTD.get(v.memberCode)?.votes.push(v);
  for (const p of pqs)   byTD.get(p.memberCode)?.pqs.push(p);
  for (const l of lobby) byTD.get(l.memberCode)?.lobby.push(l);

  // Vote-centric grouping: bill → divisions → {constituency TD: position}.
  // Lets us show one card per vote with everyone's position side-by-side.
  const byBill = new Map();
  for (const v of votes) {
    const bill = simplifyBillTitle(v.debateTitle);
    const billKey = bill || v.uri;
    if (!byBill.has(billKey)) {
      byBill.set(billKey, { bill, fullTitle: v.debateTitle, divisions: new Map() });
    }
    const bg = byBill.get(billKey);
    if (!bg.divisions.has(v.uri)) {
      bg.divisions.set(v.uri, {
        uri: v.uri, date: v.date, subject: v.subject,
        outcome: v.outcome, taCount: v.taCount, nilCount: v.nilCount,
        positions: [],  // [{ memberCode, fullName, party, position }]
      });
    }
    bg.divisions.get(v.uri).positions.push({
      memberCode: v.memberCode, fullName: v.fullName, party: v.party, position: v.position,
    });
  }
  const voteGroups = [...byBill.values()].map(b => ({
    bill: b.bill,
    fullTitle: b.fullTitle,
    divisions: [...b.divisions.values()].sort((a, b) => a.uri.localeCompare(b.uri)),
  })).sort((a, b) => (b.divisions[0]?.date ?? '').localeCompare(a.divisions[0]?.date ?? ''));

  return {
    constituency: name,
    mondayStr,
    sundayStr: addDaysISO(mondayStr, 6),
    tds: [...byTD.values()],
    voteGroups,
    totals: { votes: votes.length, pqs: pqs.length, lobby: lobby.length },
  };
}

export function renderWeek(d) {
  const fmt = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IE', { weekday: 'short', day: 'numeric', month: 'short' });
  const fmtYear = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric' });
  const prev = addDaysISO(d.mondayStr, -7);
  const next = addDaysISO(d.mondayStr, 7);

  // Group PQs by department, lobbying by lobbyist, for compact per-TD sections.
  const renderTD = (t) => {
    // PQs grouped by dept
    const pqByDept = new Map();
    for (const q of t.pqs) {
      const k = q.department ?? '—';
      pqByDept.set(k, (pqByDept.get(k) ?? 0) + 1);
    }
    // Lobby grouped by lobbyist
    const lobByLobbyist = new Map();
    for (const l of t.lobby) {
      const k = l.lobbyistName ?? '(unknown)';
      if (!lobByLobbyist.has(k)) lobByLobbyist.set(k, { subjects: [], areas: new Set() });
      lobByLobbyist.get(k).subjects.push(l.subjectMatterText);
      if (l.publicPolicyArea) lobByLobbyist.get(k).areas.add(l.publicPolicyArea);
    }

    const quiet = !t.votes.length && !t.pqs.length && !t.lobby.length;

    return `
      <section class="wk-td">
        <header class="wk-td-head">
          <a href="/td/${encodeURIComponent(t.memberCode)}"><strong>${esc(t.fullName)}</strong></a>
          <span class="muted"> — ${esc(t.party ?? '')}</span>
          <span class="wk-td-stats">
            ${t.votes.length} ${t.votes.length === 1 ? 'vote' : 'votes'} ·
            ${t.pqs.length} ${t.pqs.length === 1 ? 'question' : 'questions'} ·
            ${t.lobby.length} new lobbying ${t.lobby.length === 1 ? 'return' : 'returns'}
          </span>
        </header>

        ${quiet ? `<p class="muted wk-quiet">Quiet week — no questions filed or new lobbying returns.</p>` : ''}

        ${t.pqs.length ? (() => {
          // Group all questions by department. Default view shows just the
          // department row; clicking expands to the full question text.
          const deptQs = new Map();
          for (const q of t.pqs) {
            const d = q.department ?? '—';
            if (!deptQs.has(d)) deptQs.set(d, []);
            deptQs.get(d).push(q);
          }
          const sorted = [...deptQs.entries()].sort((a, b) => b[1].length - a[1].length);
          return `
            <div class="wk-block wk-questions">
              <h4><span class="wk-kind-badge wk-kind-pq">Questions asked</span> <span class="muted" style="font-weight:400">${t.pqs.length} total</span></h4>
              <ul class="pq-depts">
                ${sorted.map(([dept, qs]) => `
                  <li>
                    <details>
                      <summary>
                        <span class="pq-dept-name">${esc(dept)}</span>
                        <span class="muted pq-dept-count">${qs.length} question${qs.length === 1 ? '' : 's'}</span>
                      </summary>
                      <ul class="pq-questions">
                        ${qs.map(q => `
                          <li class="pq-question">
                            <span class="pq-q-date">${esc(q.date)}</span>
                            <span class="pq-q-text">${esc(stripQuestionPrefix(q.showAs ?? ''))}</span>
                          </li>`).join('')}
                      </ul>
                    </details>
                  </li>`).join('')}
              </ul>
            </div>`;
        })() : ''}

        ${t.lobby.length ? `
          <div class="wk-block wk-lobbying">
            <h4><span class="wk-kind-badge wk-kind-lobby">New lobbying</span> <span class="muted" style="font-weight:400">${t.lobby.length} return${t.lobby.length === 1 ? '' : 's'}</span></h4>
            <ul class="wk-lob-list">
              ${[...lobByLobbyist.entries()].map(([lobbyist, info]) => `
                <li>
                  <div class="wk-lob-head">
                    <strong>${esc(lobbyist)}</strong>
                    ${info.subjects.length > 1 ? `<span class="muted"> · ${info.subjects.length} returns</span>` : ''}
                    ${info.areas.size ? ` <span class="wk-chip">${esc([...info.areas].join(' · '))}</span>` : ''}
                  </div>
                  <ul class="wk-sublist">
                    ${info.subjects.map(s => `<li>${esc(s ?? '')}</li>`).join('')}
                  </ul>
                </li>`).join('')}
            </ul>
          </div>` : ''}
      </section>
    `;
  };

  const body = `
    ${breadcrumb([
      { label: 'Home', href: '/' },
      { label: d.constituency, href: `/constituency/${encodeURIComponent(d.constituency)}` },
      { label: `Week of ${fmt(d.mondayStr)}` },
    ])}
    <div class="wk-header">
      <h2>What your ${esc(d.constituency)} TDs did this week</h2>
      <p class="muted">${fmt(d.mondayStr)} – ${fmtYear(d.sundayStr)} · ${d.tds.length} TDs · ${d.voteGroups.length} bill${d.voteGroups.length === 1 ? '' : 's'} voted on · ${d.totals.pqs} questions · ${d.totals.lobby} new lobbying filings</p>
      <nav class="wk-nav">
        <a href="/week/${encodeURIComponent(prev)}/constituency/${encodeURIComponent(d.constituency)}">← previous week</a>
        <a href="/constituency/${encodeURIComponent(d.constituency)}">constituency page</a>
        <a href="/week/${encodeURIComponent(next)}/constituency/${encodeURIComponent(d.constituency)}">next week →</a>
      </nav>
    </div>

    ${d.voteGroups.length ? `
      <section class="wk-votes">
        <h3 class="wk-section-h">Votes this week</h3>
        ${d.voteGroups.map(bg => {
          const info = billInfoForTitle(bg.bill);
          const desc = info ? shortDescription(info.longTitle) : null;
          const descBlock = desc ? `
            <div class="bill-summary">
              ${esc(desc.summary)}${desc.hasMore
                ? ` <details class="bill-more"><summary>full description</summary><div class="bill-more-body">${esc(desc.full)}</div></details>`
                : ''}
            </div>` : '';
          return `
            <article class="vote-card">
              <header class="vote-card-head">
                <div class="vote-bill-title">${esc(bg.bill || bg.fullTitle || 'Division')}</div>
                <div class="muted vote-bill-meta">
                  ${esc(bg.divisions[0]?.date ?? '')} · ${bg.divisions.length} vote${bg.divisions.length === 1 ? '' : 's'}
                  ${info?.label ? ` · ${esc(info.label)}` : ''}
                </div>
                ${descBlock}
              </header>
              ${bg.divisions.map(div => {
                const tr = translateDivision(div.subject, null, div.outcome);
                // Group positions by kind and compute absences from the
                // constituency's full roster.
                const voted = new Set(div.positions.map(p => p.memberCode));
                const absent = d.tds.filter(m => !voted.has(m.memberCode));
                const forList     = div.positions.filter(p => p.position === 'ta');
                const againstList = div.positions.filter(p => p.position === 'nil');
                const abstainList = div.positions.filter(p => p.position === 'staon');
                const group = (label, list, cls) => list.length
                  ? `<div class="vote-group vote-group-${cls}">
                       <span class="vote-group-label">${label}</span>
                       <span class="vote-group-count">${list.length}</span>
                       <span class="vote-group-names">${list.map(m =>
                         `<a href="/td/${encodeURIComponent(m.memberCode)}">${esc(m.fullName)}</a>`
                       ).join(' · ')}</span>
                     </div>` : '';
                return `
                  <div class="vote-division">
                    <div class="vote-division-head">
                      ${esc(tr.action.charAt(0).toUpperCase() + tr.action.slice(1))}
                      <span class="muted"> · motion ${esc(tr.outcomeLine)} ${div.taCount ?? 0}–${div.nilCount ?? 0}</span>
                    </div>
                    <div class="vote-groups">
                      ${group('Voted for',     forList,     'for')}
                      ${group('Voted against', againstList, 'against')}
                      ${group('Abstained',     abstainList, 'abstain')}
                      ${absent.length ? `<div class="vote-group vote-group-absent">
                        <span class="vote-group-label">Did not vote</span>
                        <span class="vote-group-count">${absent.length}</span>
                        <span class="vote-group-names">${absent.map(m =>
                          `<a href="/td/${encodeURIComponent(m.memberCode)}">${esc(m.fullName)}</a>`
                        ).join(' · ')}</span>
                      </div>` : ''}
                    </div>
                  </div>`;
              }).join('')}
            </article>`;
        }).join('')}
      </section>
    ` : ''}

    ${d.tds.map(renderTD).join('')}
  `;
  return layout(`${d.constituency} — week of ${fmt(d.mondayStr)} — Watch Them Work`, body);
}
