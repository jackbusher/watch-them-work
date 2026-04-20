import { esc, breadcrumb, simplifyBillTitle, translateDivision, stripQuestionPrefix } from '../helpers.js';
import { HOT_TOPICS, topicCardData } from '../topics.js';
import { layout } from './layout.js';

export function renderTopicsList() {
  const cards = HOT_TOPICS.map(topicCardData);
  const body = `
    ${breadcrumb([{ label: 'Home', href: '/' }, { label: 'Topics' }])}
    <h2>Topics</h2>
    <p class="td-summary">Policy areas with active lobbying, parliamentary questions, and votes. Each page shows the full joined record.</p>
    <div class="topic-grid">
      ${cards.map(t => `
        <a href="/topic/${esc(t.slug)}" class="topic-card">
          <div class="topic-card-title">${esc(t.label)}</div>
          <div class="topic-card-desc">${esc(t.description)}</div>
          <div class="topic-card-stats">
            <div><span class="topic-stat-n">${t.lobby.all.toLocaleString()}</span><span class="topic-stat-l">lobbying returns</span><span class="topic-stat-r">${t.lobby.recent} in last yr</span></div>
            <div><span class="topic-stat-n">${t.pqs.all.toLocaleString()}</span><span class="topic-stat-l">parliamentary Qs</span><span class="topic-stat-r">${t.pqs.recent} in last yr</span></div>
            <div><span class="topic-stat-n">${t.votes.all.toLocaleString()}</span><span class="topic-stat-l">divisions</span><span class="topic-stat-r">${t.votes.recent} in last yr</span></div>
          </div>
          ${t.topLobbyists.length ? `
            <div class="topic-card-lobbyists">
              <span class="topic-stat-l">Top lobbyists:</span>
              ${t.topLobbyists.slice(0, 3).map(l => `<span>${esc(l.lobbyistName)}</span>`).join(' · ')}
            </div>` : ''}
        </a>`).join('')}
    </div>
  `;
  return layout('Topics — Watch Them Work', body);
}

export function renderTopic(data, all = false) {
  const { topic, topLobbyists, topTDs, topAskers, lobbyEvents, pqEvents, voteEvents, totals, isCapped } = data;

  // Merge all events into one timeline, newest first; group lobbying by (lobbyist, day).
  const lobGroups = new Map();
  for (const r of lobbyEvents) {
    const day = (r.d ?? '').slice(0, 10);
    const key = `${r.lobbyistName}|${day}`;
    if (!lobGroups.has(key)) lobGroups.set(key, { date: day, lobbyistName: r.lobbyistName, subjects: [], areas: new Set() });
    const g = lobGroups.get(key);
    if (r.subjectMatterText) g.subjects.push(r.subjectMatterText);
    if (r.publicPolicyArea) g.areas.add(r.publicPolicyArea);
  }

  const events = [];
  for (const g of lobGroups.values()) events.push({ date: g.date, kind: 'lobby', row: { ...g, areas: [...g.areas] } });
  for (const p of pqEvents) events.push({ date: p.date ?? '', kind: 'pq', row: p });
  for (const v of voteEvents) events.push({ date: v.date ?? '', kind: 'vote', row: v });
  events.sort((a, b) => b.date.localeCompare(a.date));

  const partyChip = p => p ? `<span class="muted" style="font-size:.75rem">${esc(p)}</span>` : '';
  const tdLink = t => `<a href="/td/${encodeURIComponent(t.memberCode)}">${esc(t.fullName)}</a>`;

  const renderEvent = (ev) => {
    const r = ev.row;
    if (ev.kind === 'lobby') {
      const areaTags = (r.areas ?? []).map(a => `<span class="tl-tag">${esc(a)}</span>`).join('');
      const subjects = r.subjects ?? [];
      const countBadge = subjects.length > 1 ? ` <span class="muted" style="font-size:.8rem">${subjects.length} returns</span>` : '';
      return `
        <li class="tl tl-lobby">
          <div class="tl-date">${esc(ev.date)}</div>
          <div class="tl-kind">LOBBY</div>
          <div class="tl-body">
            <div class="tl-headline"><strong>${esc(r.lobbyistName ?? '(unknown)')}</strong>${countBadge} ${areaTags}</div>
            ${subjects.length ? `<ul class="tl-subjects">${subjects.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
          </div>
        </li>`;
    }
    if (ev.kind === 'pq') {
      const asker = r.fullName
        ? `<a href="/td/${encodeURIComponent(r.memberCode)}">${esc(r.fullName)}</a> ${partyChip(r.party)}`
        : esc(r.askedByName ?? '(unknown)');
      return `
        <li class="tl tl-pq">
          <div class="tl-date">${esc(ev.date)}</div>
          <div class="tl-kind">PQ</div>
          <div class="tl-body">
            <div class="tl-headline">${asker} <span class="muted">asked ${esc(r.department ?? 'a Minister')}</span></div>
            <div class="tl-detail">${esc(stripQuestionPrefix(r.showAs ?? ''))}</div>
          </div>
        </li>`;
    }
    if (ev.kind === 'vote') {
      const billName = simplifyBillTitle(r.debateTitle) || r.debateTitle || 'Division';
      const tr = translateDivision(r.subject, null, r.outcome);
      return `
        <li class="tl tl-vote">
          <div class="tl-date">${esc(ev.date)}</div>
          <div class="tl-kind">VOTE</div>
          <div class="tl-body">
            <div class="tl-headline"><strong>${esc(billName)}</strong> <span class="muted">· ${esc(tr.action)} · motion ${esc(tr.outcomeLine)} ${r.taCount ?? 0}–${r.nilCount ?? 0}</span></div>
            <div class="tl-detail muted">${esc(r.debateTitle ?? '')}</div>
          </div>
        </li>`;
    }
    return '';
  };

  const body = `
    ${breadcrumb([
      { label: 'Home', href: '/' },
      { label: 'Topics', href: '/#topics' },
      { label: topic.label },
    ])}
    <h2>${esc(topic.label)}</h2>
    <p class="td-summary">${esc(topic.description)}</p>

    <div class="lobbying" style="margin-bottom:1.5rem">
      <div class="lob-col">
        <div class="lob-label">Top lobbyists on this topic <span class="muted">(${topLobbyists.length})</span></div>
        <ul class="lob-list">
          ${topLobbyists.map(l => `<li><span>${esc(l.lobbyistName)}</span><span class="muted">${l.n}</span></li>`).join('')}
        </ul>
      </div>
      <div class="lob-col">
        <div class="lob-label">TDs most lobbied</div>
        <ul class="lob-list">
          ${topTDs.map(t => `<li><span>${tdLink(t)} ${partyChip(t.party)}</span><span class="muted">${t.n}</span></li>`).join('')}
        </ul>
      </div>
      <div class="lob-col">
        <div class="lob-label">Most active askers</div>
        <ul class="lob-list">
          ${topAskers.map(t => `<li><span>${tdLink(t)} ${partyChip(t.party)}</span><span class="muted">${t.n}</span></li>`).join('')}
        </ul>
      </div>
    </div>

    <h2>Timeline
      <span class="subtle">${events.length} events shown · ${totals.lobby.toLocaleString()} lobbying returns · ${totals.pq.toLocaleString()} PQs · ${voteEvents.length} divisions</span>
    </h2>
    ${isCapped && !all ? `<p class="muted">Showing the 500 most recent of each kind. <a href="/topic/${esc(topic.slug)}?all=1">Load everything</a> (slower).</p>` : ''}
    ${events.length === 0
      ? `<p class="muted">No activity matches this topic yet.</p>`
      : `<ul class="timeline">${events.map(renderEvent).join('')}</ul>`}
  `;
  return layout(`${topic.label} — Watch Them Work`, body);
}
