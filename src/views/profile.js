import {
  qFindMember,
  qVotingTotals,
  qVoteCount,
  qPartyAnalysis,
  qDissents,
  qRecentVotes,
  qPqCount,
  qTopDepts,
  qRecentPqs,
  qAllPqsByMember,
  qRecentVotesFull,
  qLobbyingCount,
  qLobbyingTopLobbyists,
  qLobbyingTopAreas,
  qLobbyingRecent,
  qLobbyTimelineAll,
  qLobbyTimelineFiltered,
  qPqTimelineAll,
  qPqTimelineFiltered,
  qVoteTimelineAll,
  qVoteTimelineFiltered,
  qMemberCommittees,
  qMemberInterests,
  qVotesForTheme,
} from '../db.js';
import {
  esc, breadcrumb, cleanSubject, simplifyBillTitle, translateDivision,
  stripQuestionPrefix, posSpan, dedupeLobbyingRows, shortDescription,
} from '../helpers.js';
import { billInfoForTitle, billChip } from '../bills.js';
import { layout } from './layout.js';
import { THEMES } from './constituency.js';

export function timelineEvents(memberCode, q) {
  const like = q ? `%${q}%` : null;
  const lob = like
    ? qLobbyTimelineFiltered.all(memberCode, like, like, like)
    : qLobbyTimelineAll.all(memberCode);
  const pqs = like
    ? qPqTimelineFiltered.all(memberCode, like, like)
    : qPqTimelineAll.all(memberCode);
  const votes = like
    ? qVoteTimelineFiltered.all(memberCode, like)
    : qVoteTimelineAll.all(memberCode);

  // A lobbyist often files one engagement (e.g. a budget submission) as many
  // rows — one per sub-topic. Collapse same-(lobbyist, day) rows into one
  // event carrying the full list of subjects and areas.
  const lobGroups = new Map();
  for (const r of lob) {
    const day = (r.submittedDate ?? r.periodStart ?? '').slice(0, 10);
    const key = `${r.lobbyistName ?? ''}|${day}`;
    if (!lobGroups.has(key)) {
      lobGroups.set(key, {
        date: day,
        lobbyistName: r.lobbyistName,
        subjects: [],
        areas: new Set(),
      });
    }
    const g = lobGroups.get(key);
    if (r.subjectMatterText) g.subjects.push(r.subjectMatterText);
    if (r.publicPolicyArea) g.areas.add(r.publicPolicyArea);
  }

  const events = [];
  for (const g of lobGroups.values()) {
    events.push({
      date: g.date,
      kind: 'lobby',
      row: {
        lobbyistName: g.lobbyistName,
        subjects: g.subjects,
        areas: [...g.areas],
        count: g.subjects.length || 1,
      },
    });
  }
  for (const p of pqs) events.push({ date: p.date ?? '', kind: 'pq', row: p });

  // Group votes by (date, simplified bill title). Same bill, same day, many
  // procedural votes → one story card. Procedural-only divisions (Order of
  // Business etc., no bill) stay individual.
  const voteGroups = new Map();
  for (const v of votes) {
    const bill = simplifyBillTitle(v.debateTitle);
    const key = `${v.date}|${bill || v.voteUri || v.uri}`;
    if (!voteGroups.has(key)) {
      voteGroups.set(key, {
        date: v.date,
        billTitle: bill,
        fullDebateTitle: v.debateTitle,
        votes: [],
      });
    }
    voteGroups.get(key).votes.push(v);
  }
  for (const g of voteGroups.values()) {
    events.push({ date: g.date, kind: 'vote', row: g });
  }

  events.sort((a, b) => b.date.localeCompare(a.date));
  return {
    events,
    counts: { lobby: lobGroups.size, pq: pqs.length, vote: votes.length, lobbyRaw: lob.length },
  };
}

export function profileData(memberCode) {
  const member = qFindMember.get(memberCode);
  if (!member) return null;
  const totals = qVotingTotals.get(memberCode);
  const housesSat = qVoteCount.get().n;
  const party = member.party
    ? qPartyAnalysis.get(memberCode, member.party, memberCode)
    : null;
  const dissents = member.party
    ? qDissents.all(memberCode, member.party, memberCode)
    : [];
  const recent = qRecentVotes.all(memberCode);
  const pqCount = qPqCount.get(memberCode).n;
  const topDepts = qTopDepts.all(memberCode);
  const recentPqs = qRecentPqs.all(memberCode);
  const committees = qMemberCommittees.all(memberCode);
  const interests = qMemberInterests.all(memberCode);
  const alignments = computeAlignments(memberCode, interests);
  const lobbyingRaw = qLobbyingRecent.all(memberCode);
  const lobbying = {
    count:        qLobbyingCount.get(memberCode).n,
    topLobbyists: qLobbyingTopLobbyists.all(memberCode),
    topAreas:     qLobbyingTopAreas.all(memberCode),
    recent:       dedupeLobbyingRows(lobbyingRaw, 8),
    raw:          lobbyingRaw,   // full 80 for grouping on the TD page
  };
  return { member, totals, housesSat, party, dissents, recent, pqCount, topDepts, recentPqs, committees, interests, alignments, lobbying };
}

export function computeAlignments(memberCode, interests) {
  if (!interests.length) return [];
  const tdVotes = qVotesForTheme.all(memberCode);
  const results = [];
  for (const theme of THEMES) {
    const matchedInterests = interests.filter(
      i => theme.categories.includes(i.category) && theme.interestRe.test(i.declaration),
    );
    if (!matchedInterests.length) continue;
    let matchedVotes = [];
    if (theme.voteRe) {
      matchedVotes = tdVotes.filter(v => v.debateTitle && theme.voteRe.test(v.debateTitle));
    }
    if (theme.voteRe && !matchedVotes.length) continue;
    // Collapse stages of the same bill. `debateTitle` is
    // "Mental Health Bill 2024: Committee Stage" — we key by the part
    // before the colon so all stages of one bill fold into one row.
    const byBill = new Map();
    for (const v of matchedVotes) {
      const billName = v.debateTitle.split(':')[0].trim();
      if (!byBill.has(billName)) {
        byBill.set(billName, { title: billName, positions: {}, count: 0, latest: v.date });
      }
      const b = byBill.get(billName);
      b.positions[v.position] = (b.positions[v.position] || 0) + 1;
      b.count++;
      if (v.date > b.latest) b.latest = v.date;
    }
    const bills = [...byBill.values()].sort((a, b) => b.latest.localeCompare(a.latest));
    results.push({
      theme,
      interests: matchedInterests,
      bills: bills.slice(0, 8),
      billCount: bills.length,
    });
  }
  return results;
}

export function renderProfileRaw(d) {
  const { member, totals, housesSat, party, dissents, recent, pqCount, topDepts, recentPqs, committees, interests, alignments, lobbying } = d;
  const attendance = housesSat ? ((totals.total / housesSat) * 100).toFixed(1) : '?';
  const partyPct = party?.comparable
    ? ((party.agreed / party.comparable) * 100).toFixed(1) : null;

  const stats = [
    { label: 'Attendance', value: `${attendance}%`, sub: `${totals.total} / ${housesSat} divisions` },
    { label: 'Party line', value: partyPct ? `${partyPct}%` : '—', sub: party ? `with ${member.party}` : 'no party' },
    { label: 'Dissents', value: party?.dissented ?? '—', sub: party ? 'broke with party' : '' },
    { label: 'PQs asked', value: pqCount.toLocaleString(), sub: '34th Dáil' },
    { label: 'Lobbying returns', value: lobbying.count.toLocaleString(), sub: 'filed targeting them' },
  ];

  const body = `
    <h2>${esc(member.fullName)}
      <span class="subtle">${esc(member.party ?? '')} · ${member.constituency
        ? `<a href="/constituency/${encodeURIComponent(member.constituency)}" style="color:inherit">${esc(member.constituency)}</a>`
        : ''}</span>
    </h2>

    <p class="view-switch"><a href="/td/${encodeURIComponent(member.memberCode)}">← timeline view</a></p>

    <div class="stats">
      ${stats.map(s => `
        <div class="stat">
          <div class="label">${esc(s.label)}</div>
          <div class="value">${esc(String(s.value))}</div>
          <div class="muted" style="font-size:.8rem">${esc(s.sub)}</div>
        </div>`).join('')}
    </div>

    <div class="stat" style="display:flex;gap:2rem;flex-wrap:wrap">
      <div><span class="muted">Tá</span> <strong>${totals.ta ?? 0}</strong></div>
      <div><span class="muted">Níl</span> <strong>${totals.nil ?? 0}</strong></div>
      <div><span class="muted">Staon</span> <strong>${totals.staon ?? 0}</strong></div>
    </div>

    ${alignments.length ? `
      <h2>Declarations &amp; votes of note</h2>
      <div class="alignments">
        ${alignments.map(a => `
          <div class="alignment">
            <div class="alignment-label">${esc(a.theme.label)}</div>
            <ul class="alignment-interests">
              ${a.interests.map(i => {
                const text = i.declaration;
                const short = text.length > 220 ? text.slice(0, 220).trimEnd() + '…' : text;
                // Count "(1) ... (2) ..." enumeration to show a quick tally.
                const nums = [...text.matchAll(/\((\d+)\)/g)].map(m => +m[1]);
                const count = nums.length ? Math.max(...nums) : 0;
                const tag = count > 3 ? ` <span class="muted">(${count} items)</span>` : '';
                return `<li>${esc(short)}${tag}</li>`;
              }).join('')}
            </ul>
            ${a.bills && a.bills.length ? `
              <div class="alignment-votes-head">${esc(a.billCount)} related bill${a.billCount === 1 ? '' : 's'}:</div>
              <ul class="alignment-bills">
                ${a.bills.map(b => {
                  const tally = Object.entries(b.positions)
                    .map(([p, n]) => `${posSpan(p)}${n > 1 ? ` ×${n}` : ''}`).join(' ');
                  const extra = b.count > 1 ? ` <span class="muted">(${b.count} stages, latest ${esc(b.latest)})</span>` : ` <span class="muted">(${esc(b.latest)})</span>`;
                  return `<li><span class="bill-title">${esc(b.title)}</span>${billChip(b.title)} — ${tally}${extra}</li>`;
                }).join('')}
              </ul>
              ${a.billCount > a.bills.length ? `<div class="muted" style="font-size:.8rem;margin-top:.25rem">${a.billCount - a.bills.length} more</div>` : ''}
            ` : ''}
          </div>`).join('')}
      </div>` : ''}

    ${lobbying.count ? `
      <h2>Who's been in their ear
        <span class="subtle">${lobbying.count.toLocaleString()} lobbying returns filed · 34th Dáil</span>
      </h2>
      <div class="lobbying">
        <div class="lob-col">
          <div class="lob-label">Top lobbyists targeting them</div>
          <ul class="lob-list">
            ${lobbying.topLobbyists.map(l => `
              <li><span>${esc(l.lobbyistName ?? '(unknown)')}</span><span class="muted">${l.n}</span></li>
            `).join('')}
          </ul>
        </div>
        <div class="lob-col">
          <div class="lob-label">Top policy areas</div>
          <ul class="lob-list">
            ${lobbying.topAreas.map(a => `
              <li><span>${esc(a.publicPolicyArea)}</span><span class="muted">${a.n}</span></li>
            `).join('')}
          </ul>
        </div>
      </div>
      ${lobbying.recent.length ? `
        <div class="card" style="margin-top:.75rem">
          <div class="label muted" style="font-size:.75rem;text-transform:uppercase;letter-spacing:.05em">Most recent lobbying returns</div>
          <ul class="pq-list" style="margin-top:.5rem">
            ${lobbying.recent.map(r => `
              <li>
                <span class="date">${esc(r.submittedDate?.slice(0,10) ?? r.periodName ?? '?')}</span>
                <span class="dept">${esc((r.policyAreas ?? []).join(' · ') || '—')}</span>
                <span class="text">
                  <strong>${esc(r.lobbyistName ?? '(unknown)')}</strong>
                  ${r.subjectMatterText ? ` — ${esc(r.subjectMatterText)}` : ''}
                </span>
              </li>`).join('')}
          </ul>
        </div>` : ''}
    ` : ''}

    ${(() => {
      // Drop interests already shown in an alignment so we don't double-print.
      const covered = new Set(alignments.flatMap(a => a.interests.map(i => i.declaration)));
      const remaining = interests.filter(i => !covered.has(i.declaration));
      if (!interests.length) {
        return `<h2>Declared interests</h2>
          <p class="muted" style="font-size:.9rem">No non-Nil entries in the 2025 register.</p>`;
      }
      if (!remaining.length) return '';   // all interests covered by alignments
      const grouped = new Map();
      for (const row of remaining) {
        if (!grouped.has(row.category)) grouped.set(row.category, { label: row.categoryLabel, items: [] });
        grouped.get(row.category).items.push(row.declaration);
      }
      const label = alignments.length ? 'Other declared interests' : 'Declared interests';
      const source = interests[0]?.sourcePdf ?? '';
      return `
        <h2>${label}
          <span class="subtle">${remaining.length} · ${esc(source)}</span>
        </h2>
        <div class="interests">
          ${[...grouped.entries()].map(([cat, { label, items }]) => `
            <div class="interest-group">
              <div class="interest-label">${esc(label)}</div>
              <ul>${items.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
            </div>`).join('')}
        </div>`;
    })()}

    ${committees.length ? `
      <h2>Committees <span class="subtle">${committees.length}</span></h2>
      <ul class="committee-list">
        ${committees.map(c => `
          <li>
            ${esc(c.name ?? '(unnamed)')}${c.role ? ` <span class="role">— ${esc(c.role)}</span>` : ''}
          </li>`).join('')}
      </ul>` : ''}

    ${dissents.length ? `
      <h2>Broke with ${esc(member.party)}
        <span class="subtle">${dissents.length} ${dissents.length === 1 ? 'time' : 'times'}</span>
      </h2>
      <table class="votes">
        <thead><tr><th>Date</th><th>Them</th><th>Party</th><th>Action</th><th>Bill / motion</th><th>Outcome</th></tr></thead>
        <tbody>
          ${dissents.map(x => `
            <tr class="vote-row">
              <td class="date">${esc(x.date)}</td>
              <td class="pos">${posSpan(x.mine)}</td>
              <td class="pos muted">${posSpan(x.party_pos)}</td>
              <td class="action">${esc(cleanSubject(x.subject))}</td>
              <td class="text"><span class="bill-title">${esc(x.debateTitle ?? '')}</span>${billChip(x.debateTitle)}</td>
              <td class="outcome">${esc(x.outcome ?? '')}</td>
            </tr>`).join('')}
        </tbody>
      </table>` : ''}

    <h2>Recent divisions</h2>
    <table class="votes">
      <thead><tr><th>Date</th><th>Pos</th><th>Action</th><th>Bill / motion</th><th>Outcome</th></tr></thead>
      <tbody>
        ${recent.map(r => `
          <tr class="vote-row">
            <td class="date">${esc(r.date)}</td>
            <td class="pos">${posSpan(r.position)}</td>
            <td class="action">${esc(cleanSubject(r.subject))}</td>
            <td class="text"><span class="bill-title">${esc(r.debateTitle ?? '')}</span>${billChip(r.debateTitle)}</td>
            <td class="outcome">${esc(r.outcome ?? '')}</td>
          </tr>`).join('')}
      </tbody>
    </table>

    <h2>Parliamentary questions <span class="subtle">${pqCount.toLocaleString()} in loaded window</span></h2>

    ${topDepts.length ? `
      <div class="card">
        <div class="label muted" style="font-size:.75rem;text-transform:uppercase;letter-spacing:.05em">Top departments</div>
        <table style="margin-top:.5rem">
          <tbody>
            ${topDepts.map(d => `
              <tr>
                <td style="width:4rem" class="date">${d.n.toLocaleString()}</td>
                <td>${esc(d.department)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>` : ''}

    ${recentPqs.length ? `
      <div class="card">
        <div class="label muted" style="font-size:.75rem;text-transform:uppercase;letter-spacing:.05em">Most recent</div>
        <ul class="pq-list" style="margin-top:.5rem">
          ${recentPqs.map(q => `
            <li>
              <span class="date">${esc(q.date)}</span>
              <span class="dept">${esc(q.department ?? '?')}</span>
              <span class="text">${esc(stripQuestionPrefix(q.showAs))}</span>
            </li>`).join('')}
        </ul>
      </div>` : ''}
  `;
  return layout(`${member.fullName} — Watch Them Work`, body);
}

export function renderProfile(d, q) {
  const { member, totals, housesSat, party, pqCount, lobbying, committees, dissents } = d;
  const attendance = housesSat ? Math.round((totals.total / housesSat) * 100) : null;
  const partyPct = party?.comparable
    ? Math.round((party.agreed / party.comparable) * 100) : null;

  const { events, counts } = timelineEvents(member.memberCode, q);

  const qSafe = esc(q ?? '');
  const code = encodeURIComponent(member.memberCode);
  const chipHref = term => `/td/${code}${term ? '?q=' + encodeURIComponent(term) : ''}`;
  const chipCls  = term => `chip${((!q && !term) || (q && term && q === term)) ? ' active' : ''}`;

  const topAreas = lobbying.topAreas ?? [];

  const renderEvent = (ev) => {
    const r = ev.row;
    if (ev.kind === 'lobby') {
      const areaTags = (r.areas ?? [])
        .map(a => `<span class="tl-tag">${esc(a)}</span>`).join('');
      const subjects = r.subjects ?? [];
      const countBadge = r.count > 1
        ? ` <span class="muted" style="font-size:.8rem">${r.count} returns</span>` : '';
      return `
        <li class="tl tl-lobby">
          <div class="tl-date">${esc(ev.date || '')}</div>
          <div class="tl-kind">LOBBY</div>
          <div class="tl-body">
            <div class="tl-headline"><strong>${esc(r.lobbyistName ?? '(unknown)')}</strong>${countBadge} ${areaTags}</div>
            ${subjects.length ? `<ul class="tl-subjects">${subjects.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
          </div>
        </li>`;
    }
    if (ev.kind === 'pq') {
      return `
        <li class="tl tl-pq">
          <div class="tl-date">${esc(ev.date)}</div>
          <div class="tl-kind">PQ</div>
          <div class="tl-body">
            <div class="tl-headline"><strong>Asked ${esc(r.department ?? 'a Minister')}</strong></div>
            <div class="tl-detail">${esc(stripQuestionPrefix(r.showAs ?? ''))}</div>
          </div>
        </li>`;
    }
    if (ev.kind === 'vote') {
      // r is a grouped vote: { date, billTitle, fullDebateTitle, votes: [...] }
      const billName = r.billTitle || r.fullDebateTitle || 'Division';
      const info = billInfoForTitle(billName);
      const longLine = info?.longTitle
        ? `<div class="bill-longtitle">${esc(info.longTitle)}</div>` : '';
      const lines = r.votes.map(v => {
        const tr = translateDivision(v.subject, v.position, v.outcome);
        const tally = `${v.taCount ?? 0}–${v.nilCount ?? 0}`;
        return `<li class="div-line">
          <span class="div-icon pos-${esc(v.position)}">${tr.icon}</span>
          <span class="div-verb">${esc(tr.verb)}</span>
          <span class="div-action">${esc(tr.action)}</span>
          <span class="muted div-outcome">motion ${esc(tr.outcomeLine)} · ${tally}</span>
        </li>`;
      }).join('');
      return `
        <li class="tl tl-vote">
          <div class="tl-date">${esc(ev.date)}</div>
          <div class="tl-kind">VOTE</div>
          <div class="tl-body">
            <div class="tl-headline"><strong>${esc(billName)}</strong>${r.votes.length > 1 ? ` <span class="muted">· ${r.votes.length} divisions</span>` : ''}</div>
            ${longLine}
            <ul class="div-list">${lines}</ul>
          </div>
        </li>`;
    }
    return '';
  };

  const header = `
    ${breadcrumb([
      { label: 'Home', href: '/' },
      member.constituency ? { label: member.constituency, href: `/constituency/${encodeURIComponent(member.constituency)}` } : null,
      { label: member.fullName },
    ].filter(Boolean))}
    <h2 class="td-name">${esc(member.fullName)}</h2>
    <p class="td-headline">
      <strong>${esc(member.party ?? '')}</strong>
      ${member.constituency ? ` · <a href="/constituency/${encodeURIComponent(member.constituency)}">${esc(member.constituency)}</a>` : ''}
    </p>
    ${committees.length ? `
      <div class="td-committees">
        ${committees.map(c => `<span class="committee-chip">${esc(c.name ?? '')}${c.role ? ` <span class="muted">· ${esc(c.role)}</span>` : ''}</span>`).join('')}
      </div>
    ` : ''}

    <div class="td-keystats">
      <div><span class="keystat-n">${lobbying.count.toLocaleString()}</span><span class="keystat-l">Lobbying returns</span></div>
      <div><span class="keystat-n">${pqCount.toLocaleString()}</span><span class="keystat-l">Questions asked</span></div>
      <div><span class="keystat-n">${(totals.total ?? 0).toLocaleString()}</span><span class="keystat-l">Votes cast</span></div>
      ${partyPct != null ? `<div><span class="keystat-n">${partyPct}%</span><span class="keystat-l">With ${esc(member.party ?? 'party')}</span></div>` : ''}
    </div>

    <div class="topic-bar">
      <a href="${chipHref('')}" class="${chipCls('')}">All</a>
      ${topAreas.map(a => `
        <a href="${chipHref(a.publicPolicyArea)}" class="${chipCls(a.publicPolicyArea)}">
          ${esc(a.publicPolicyArea)} <span class="chip-n">${a.n}</span>
        </a>`).join('')}
      <form method="get" action="/td/${code}" class="chip-form">
        <input name="q" value="${qSafe}" placeholder="search a topic…" class="chip-input">
      </form>
    </div>
  `;

  // ── Filtered (timeline) branch ───────────────────────────────────────────
  if (q) {
    const headline = `Activity on <strong>${esc(q)}</strong> — ${events.length} events (${counts.lobby} lobbying · ${counts.pq} questions · ${counts.vote} votes)`;
    const body = header + `
      <p class="tl-headline-meta">${headline}
        <a href="/td/${code}/raw" class="view-switch-inline">full profile →</a>
      </p>
      ${events.length === 0 ? `
        <p class="muted">No events match this filter. Try a different topic, or view <a href="/td/${code}">all activity</a>.</p>
      ` : `
        <ul class="timeline">
          ${events.map(renderEvent).join('')}
        </ul>
      `}
    `;
    return layout(`${member.fullName} — Watch Them Work`, body);
  }

  // ── Structured (default) branch — one section per kind ──────────────────
  const PAID_AGENCIES = ['Hanover Media','Vulcan Consulting','Hume Brophy','Rockwood Consulting','Instinctif Partners','MKC Communications','Montague Communications','Fennell Public Affairs','Paul Allen','Q4PR','FTI Consulting','Gibney Communications','Teneo Strategy','Red Flag Consulting','Pinnacle Public Affairs',"Kathleen O'Meara Public Affairs",'Lir Communications','Alice Public Relations','JKS Communications','Heneghan PR','Drury','Edelman Ireland','FleishmanHillard','Fuzion Communications','Carr Communications'];
  const isPaidAgency = (name) => PAID_AGENCIES.some(a => name?.includes(a));

  // Lobbying section: group recent filings by lobbyist, show top 10 expandable.
  const lobbyistGroups = new Map();
  for (const r of (lobbying.raw ?? [])) {
    const key = r.lobbyistName ?? '(unknown)';
    if (!lobbyistGroups.has(key)) lobbyistGroups.set(key, { name: key, subjects: [], areas: new Set(), dates: [] });
    const g = lobbyistGroups.get(key);
    if (r.subjectMatterText) g.subjects.push({ date: (r.submittedDate ?? '').slice(0, 10), subject: r.subjectMatterText });
    if (r.publicPolicyArea) g.areas.add(r.publicPolicyArea);
  }
  const agencyCount = lobbying.topLobbyists.filter(l => isPaidAgency(l.lobbyistName)).length;

  // Questions section: group all PQs by department.
  const allPqs = qAllPqsByMember.all(member.memberCode);
  const pqByDept = new Map();
  for (const p of allPqs) {
    const d = p.department ?? '—';
    if (!pqByDept.has(d)) pqByDept.set(d, []);
    pqByDept.get(d).push(p);
  }
  const pqDeptsSorted = [...pqByDept.entries()].sort((a, b) => b[1].length - a[1].length);

  // Votes section: group recent 60 votes by (date, simplified bill title).
  const recentFull = qRecentVotesFull.all(member.memberCode);
  const voteBillGroups = new Map();
  for (const v of recentFull) {
    const bill = simplifyBillTitle(v.debateTitle);
    const key = `${v.date}|${bill || v.uri}`;
    if (!voteBillGroups.has(key)) voteBillGroups.set(key, { date: v.date, bill, fullTitle: v.debateTitle, votes: [] });
    voteBillGroups.get(key).votes.push(v);
  }
  const voteBills = [...voteBillGroups.values()];

  const body = header + `
    <section class="td-section td-section-lobby">
      <h3 class="td-section-h"><span class="wk-kind-badge wk-kind-lobby">Who's in their ear</span>
        <span class="muted" style="font-weight:400">${lobbying.count.toLocaleString()} lobbying returns${agencyCount > 0 ? ` · ${agencyCount} paid agencies in top 10` : ''}</span>
      </h3>
      ${lobbying.topAreas.length ? `
        <div class="td-area-rail">
          ${lobbying.topAreas.slice(0, 6).map(a => `
            <a href="${chipHref(a.publicPolicyArea)}" class="td-area-pill">${esc(a.publicPolicyArea)} <span class="chip-n">${a.n}</span></a>`).join('')}
        </div>
      ` : ''}
      <ul class="td-lobbyist-list">
        ${lobbying.topLobbyists.map(l => {
          const g = lobbyistGroups.get(l.lobbyistName) ?? { subjects: [], areas: new Set() };
          const agency = isPaidAgency(l.lobbyistName);
          return `
            <li>
              <details>
                <summary>
                  <span class="lobbyist-name">${esc(l.lobbyistName)}</span>
                  ${agency ? `<span class="agency-pill">PAID AGENCY</span>` : ''}
                  <span class="muted lobbyist-count">${l.n} return${l.n === 1 ? '' : 's'}</span>
                </summary>
                ${g.subjects.length ? `
                  <ul class="lobbyist-subjects">
                    ${g.subjects.slice(0, 12).map(s => `<li><span class="wk-date">${esc(s.date)}</span><span>${esc(s.subject)}</span></li>`).join('')}
                    ${g.subjects.length > 12 ? `<li class="muted" style="font-size:.82rem">…and ${g.subjects.length - 12} more in recent filings</li>` : ''}
                  </ul>
                ` : `<p class="muted" style="margin:.5rem 0 0;font-size:.85rem">No recent subject text in the most recent 80 filings targeting this TD.</p>`}
              </details>
            </li>`;
        }).join('')}
      </ul>
    </section>

    <section class="td-section td-section-pq">
      <h3 class="td-section-h"><span class="wk-kind-badge wk-kind-pq">What they're asking about</span>
        <span class="muted" style="font-weight:400">${pqCount.toLocaleString()} questions asked · ${pqDeptsSorted.length} departments</span>
      </h3>
      ${pqDeptsSorted.length === 0 ? `<p class="muted">No questions tabled yet.</p>` : `
        <ul class="pq-depts">
          ${pqDeptsSorted.map(([dept, qs]) => `
            <li>
              <details>
                <summary>
                  <span class="pq-dept-name">${esc(dept)}</span>
                  <span class="muted pq-dept-count">${qs.length.toLocaleString()} question${qs.length === 1 ? '' : 's'}</span>
                </summary>
                <ul class="pq-questions">
                  ${qs.slice(0, 50).map(q => `
                    <li class="pq-question">
                      <span class="pq-q-date">${esc(q.date)}</span>
                      <span class="pq-q-text">${esc(stripQuestionPrefix(q.showAs ?? ''))}</span>
                    </li>`).join('')}
                  ${qs.length > 50 ? `<li class="muted pq-question"><span class="pq-q-date"></span><span class="pq-q-text">…and ${qs.length - 50} more questions on ${esc(dept)}</span></li>` : ''}
                </ul>
              </details>
            </li>`).join('')}
        </ul>
      `}
    </section>

    <section class="td-section td-section-vote">
      <h3 class="td-section-h"><span class="wk-kind-badge wk-kind-vote">How they're voting</span>
        <span class="muted" style="font-weight:400">${(totals.total ?? 0).toLocaleString()} votes cast${partyPct != null ? ` · ${partyPct}% with ${esc(member.party ?? 'party')}` : ''}${dissents.length ? ` · broke with party ${dissents.length}×` : ''}</span>
      </h3>
      ${dissents.length ? `
        <details class="td-dissents">
          <summary><strong>Broke with ${esc(member.party)}</strong> on ${dissents.length} vote${dissents.length === 1 ? '' : 's'}</summary>
          <ul class="td-dissent-list">
            ${dissents.slice(0, 20).map(x => `
              <li>
                <span class="wk-date">${esc(x.date)}</span>
                <strong>${esc(simplifyBillTitle(x.debateTitle) || 'Division')}</strong>
                <span class="muted">— voted ${esc(x.mine.toUpperCase())} while party voted ${esc(x.party_pos.toUpperCase())}</span>
              </li>`).join('')}
          </ul>
        </details>
      ` : ''}
      ${voteBills.length === 0 ? `<p class="muted">No votes on record.</p>` : `
        <div class="td-votes">
          ${voteBills.slice(0, 15).map(bg => {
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
                  <div class="muted vote-bill-meta">${esc(bg.date)} · ${bg.votes.length} vote${bg.votes.length === 1 ? '' : 's'}${info?.label ? ` · ${esc(info.label)}` : ''}</div>
                  ${descBlock}
                </header>
                <ul class="div-list">
                  ${bg.votes.map(v => {
                    const tr = translateDivision(v.subject, v.position, v.outcome);
                    return `<li class="div-line">
                      <span class="div-icon pos-${esc(v.position)}">${tr.icon}</span>
                      <span class="div-verb">${esc(tr.verb)}</span>
                      <span class="div-action">${esc(tr.action)}</span>
                      <span class="muted div-outcome">motion ${esc(tr.outcomeLine)} · ${v.taCount ?? 0}–${v.nilCount ?? 0}</span>
                    </li>`;
                  }).join('')}
                </ul>
              </article>`;
          }).join('')}
        </div>
      `}
    </section>

    <p class="muted" style="font-size:.85rem;margin-top:2rem">
      Want the raw data tables? <a href="/td/${code}/raw">Full profile →</a>
    </p>
  `;
  return layout(`${member.fullName} — Watch Them Work`, body);
}
