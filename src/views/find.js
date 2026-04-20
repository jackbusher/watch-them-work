import { qListMembers } from '../db.js';
import { esc, breadcrumb } from '../helpers.js';
import { layout } from './layout.js';

export function renderFind() {
  const members = qListMembers.all();
  const constituencies = [...new Set(members.map(m => m.constituency).filter(Boolean))].sort();
  // Group by party, with a stable order (big parties first, then smaller, then independents)
  const partyOrder = ['Fianna Fáil', 'Fine Gael', 'Sinn Féin', 'Labour Party', 'Social Democrats', 'Green Party', 'People Before Profit-Solidarity', 'Aontú', 'Independent Ireland', 'Independent'];
  const byParty = new Map();
  for (const m of members) {
    const p = m.party ?? 'Unknown';
    if (!byParty.has(p)) byParty.set(p, []);
    byParty.get(p).push(m);
  }
  const partyGroups = [...byParty.entries()].sort(([a], [b]) => {
    const ai = partyOrder.indexOf(a); const bi = partyOrder.indexOf(b);
    if (ai === -1 && bi === -1) return a.localeCompare(b);
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });

  const body = `
    ${breadcrumb([{ label: 'Home', href: '/' }, { label: 'Find a TD' }])}
    <h2>Find a TD</h2>

    <section style="margin-bottom:2rem">
      <h3 style="font-size:.85rem;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);font-weight:600">Search by name</h3>
      <input id="search" class="search" placeholder="Type a TD's name or constituency…" autocomplete="off" autofocus>
      <ul id="td-results" class="td-results" hidden></ul>
    </section>

    <section style="margin-bottom:2rem">
      <h3 style="font-size:.85rem;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);font-weight:600">Or pick your constituency</h3>
      <form class="picker" onsubmit="if(!this.c.value)return false;window.location='/week/constituency/'+encodeURIComponent(this.c.value);return false;">
        <select name="c" class="picker-select">
          <option value="" disabled selected>Pick your constituency…</option>
          ${constituencies.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
        </select>
        <button class="picker-btn">See this week →</button>
      </form>
    </section>

    <section>
      <h3 style="font-size:.85rem;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);font-weight:600">Browse by party</h3>
      <div class="find-parties">
        ${partyGroups.map(([party, mems]) => `
          <div class="find-party">
            <div class="find-party-head">${esc(party)} <span class="muted">${mems.length}</span></div>
            <ul class="find-party-list">
              ${mems.map(m => `
                <li>
                  <a href="/td/${encodeURIComponent(m.memberCode)}">${esc(m.fullName)}</a>
                  <span class="muted">${esc(m.constituency ?? '')}</span>
                </li>`).join('')}
            </ul>
          </div>`).join('')}
      </div>
    </section>

    <script>
      const MEMBERS = ${JSON.stringify(members.map(m => ({
        code: m.memberCode, name: m.fullName, party: m.party, constit: m.constituency,
      })))};
      const input = document.getElementById('search');
      const results = document.getElementById('td-results');
      input.addEventListener('input', () => {
        const q = input.value.trim().toLowerCase();
        if (!q) { results.hidden = true; results.innerHTML = ''; return; }
        const hits = MEMBERS.filter(m =>
          m.name.toLowerCase().includes(q) ||
          (m.constit && m.constit.toLowerCase().includes(q)) ||
          (m.party && m.party.toLowerCase().includes(q))
        ).slice(0, 15);
        if (!hits.length) { results.hidden = false; results.innerHTML = '<li class="muted">no match</li>'; return; }
        results.hidden = false;
        results.innerHTML = hits.map(m =>
          '<li><a href="/td/' + encodeURIComponent(m.code) + '">' +
          m.name + '</a> <span class="muted">' + (m.party || '') +
          ' · ' + (m.constit || '') + '</span></li>'
        ).join('');
      });
    </script>
  `;
  return layout('Find a TD — Watch Them Work', body);
}
