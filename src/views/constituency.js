import {
  qListByConstituency,
  qVoteCount,
  qVotingTotals,
  qPartyAnalysis,
  qPqCount,
} from '../db.js';
import { esc, breadcrumb } from '../helpers.js';
import { layout } from './layout.js';

// Themes that connect a declared interest to a class of votes. Each theme is
// an observational filter — if a TD has a matching interest AND has voted on
// a matching division, surface both so the reader can judge alignment.
// Deliberately neutral language (no "conflict of interest" framing).
export const THEMES = [
  {
    key: 'landlord',
    label: 'Rental / letting',
    categories: ['land'],
    interestRe: /(letting|rental|rented|tenant|\bRAS\b|\bHAP\b)/i,
    voteRe: /residential tenanc|tenancy|rental accommodation|landlord|eviction|\bRPZ\b|rent pressure|vacant (council )?hous/i,
    note: 'Declared rental property. Votes on housing / tenancy bills:',
  },
  {
    key: 'gp',
    label: 'Medical practice',
    categories: ['occupations', 'contracts', 'directorships'],
    interestRe: /\bGP\b|general practitioner|medical profession|doctor|\bHSE\b|medical services/i,
    voteRe: /mental health|health \(|\bHSE\b|hospital|medical|health bill/i,
    note: 'Practising medical professional. Votes on health legislation:',
  },
  {
    key: 'legal',
    label: 'Legal practice',
    categories: ['occupations'],
    interestRe: /barrister|solicitor|law library|notary public/i,
    voteRe: /criminal justice|criminal law|legal aid|civil (law|liability)|judicial|solicitors|barristers|courts|arbitration/i,
    note: 'Practising lawyer. Votes on justice / legal legislation:',
  },
  {
    key: 'farmer',
    label: 'Farming',
    categories: ['occupations', 'land'],
    interestRe: /\bfarm|farming|agricultur/i,
    voteRe: /agricult|farm|rural affairs|nitrates|forestry|\bCAP\b|land use/i,
    note: 'Declared farming interest. Votes on agriculture / rural legislation:',
  },
  {
    key: 'construction',
    label: 'Construction / development',
    categories: ['occupations', 'directorships', 'shares'],
    interestRe: /construction|builder|developer|\bCRH\b|building materials/i,
    voteRe: /planning|construction|defective concrete|housing \(|derelict site|infrastructure/i,
    note: 'Declared construction / development interest. Votes on planning / construction bills:',
  },
  {
    key: 'state_contract',
    label: 'State contract',
    categories: ['contracts'],
    interestRe: /./,                  // any contract row counts
    voteRe: null,                     // no vote join; just surface the declaration
    note: 'Holds a direct contract with the State.',
  },
];

export function memberStats(memberCode, party, housesSat) {
  const totals = qVotingTotals.get(memberCode);
  const partyLine = party
    ? qPartyAnalysis.get(memberCode, party, memberCode)
    : null;
  const pqs = qPqCount.get(memberCode).n;
  return { totals, housesSat, partyLine, pqs };
}

export function constituencyData(name) {
  const members = qListByConstituency.all(name);
  if (!members.length) return null;
  const housesSat = qVoteCount.get().n;
  const rows = members.map(m => ({
    ...m,
    ...memberStats(m.memberCode, m.party, housesSat),
  }));
  return { name, housesSat, rows };
}

export function renderConstituency(d) {
  const rows = d.rows.map(r => {
    const att = r.housesSat ? (r.totals.total / r.housesSat) * 100 : null;
    const partyPct = r.partyLine?.comparable
      ? (r.partyLine.agreed / r.partyLine.comparable) * 100 : null;
    return {
      ...r,
      attendancePct: att,
      partyLinePct: partyPct,
      dissents: r.partyLine?.dissented ?? null,
    };
  });

  const avgAtt = rows.reduce((s, r) => s + (r.attendancePct ?? 0), 0) / rows.length;
  const partyMix = [...new Set(rows.map(r => r.party).filter(Boolean))];

  const body = `
    ${breadcrumb([{ label: 'Home', href: '/' }, { label: d.name }])}
    <h2>${esc(d.name)}
      <span class="subtle">${rows.length} TDs · avg attendance ${avgAtt.toFixed(0)}%</span>
    </h2>
    <p style="margin:.25rem 0 .75rem">
      ${partyMix.map(p => `<span class="chip">${esc(p)}</span>`).join('')}
    </p>
    <p style="margin:0 0 1.25rem;font-size:.9rem">
      <a href="/week/constituency/${encodeURIComponent(d.name)}" style="border-bottom:1px dotted var(--border);text-decoration:none">
        See what these TDs did this week →
      </a>
    </p>
    <table class="compare">
      <colgroup>
        <col style="width:30%">
        <col style="width:20%">
        <col style="width:20%">
        <col style="width:12%">
        <col style="width:9%">
        <col style="width:9%">
      </colgroup>
      <thead>
        <tr>
          <th>TD</th>
          <th>Party</th>
          <th>Attendance</th>
          <th class="num">Party line</th>
          <th class="num">Dissents</th>
          <th class="num">PQs</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map(r => `
          <tr>
            <td class="name"><a href="/td/${encodeURIComponent(r.memberCode)}">${esc(r.fullName)}</a></td>
            <td class="muted">${esc(r.party ?? '')}</td>
            <td>
              <div style="display:flex;justify-content:space-between;font-size:.85rem">
                <span>${r.attendancePct != null ? r.attendancePct.toFixed(0) + '%' : '—'}</span>
                <span class="muted">${r.totals.total}/${r.housesSat}</span>
              </div>
              ${r.attendancePct != null ? `<div class="bar"><div class="bar-fill" style="width:${r.attendancePct.toFixed(1)}%"></div></div>` : ''}
            </td>
            <td class="num">${r.partyLinePct != null ? r.partyLinePct.toFixed(0) + '%' : '—'}</td>
            <td class="num">${r.dissents ?? '—'}</td>
            <td class="num">${r.pqs.toLocaleString()}</td>
          </tr>`).join('')}
      </tbody>
    </table>
  `;
  return layout(`${d.name} — Watch Them Work`, body);
}
