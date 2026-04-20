import { db } from './db.js';
import { esc, plainLongTitle } from './helpers.js';

// Lookup bill metadata + primary sponsor by short title (which matches the
// part of a vote's debateTitle before the colon). Used to annotate vote rows
// with "Govt / Private Member" + sponsor party + an outbound source link.
const qBillByTitle = db.prepare(
  `SELECT b.uri, b.source, b.sourceHref, b.status, b.lastStage, b.longTitle
     FROM bills b WHERE b.shortTitle = ? LIMIT 1`
);

const qBillSponsors = db.prepare(
  `SELECT bs.role, bs.byName, bs.byMemberCode, bs.isPrimary, m.party
     FROM bill_sponsors bs
     LEFT JOIN members m ON m.memberCode = bs.byMemberCode
    WHERE bs.billUri = ?
    ORDER BY bs.isPrimary DESC`
);

const _billCache = new Map();
export function billInfoForTitle(shortTitle) {
  if (!shortTitle) return null;
  if (_billCache.has(shortTitle)) return _billCache.get(shortTitle);
  const bill = qBillByTitle.get(shortTitle);
  if (!bill) { _billCache.set(shortTitle, null); return null; }
  const sponsors = qBillSponsors.all(bill.uri);
  const primary = sponsors.find(s => s.isPrimary) ?? sponsors[0];
  // Derive a compact label: "Govt (Health)" or "Sinn Féin PMB" or just "PMB".
  let label = null;
  if (bill.source === 'Government' && primary?.role) {
    const dept = primary.role.replace(/^Minister (of State )?for /, '').split(',')[0].split(' and ')[0].trim();
    label = `Govt (${dept})`;
  } else if (bill.source === 'Government') {
    label = 'Govt';
  } else if (bill.source && primary?.party) {
    label = `${primary.party} PMB`;
  } else if (bill.source) {
    label = bill.source;
  }
  const info = {
    label,
    source: bill.source,
    sourceHref: bill.sourceHref,
    longTitle: plainLongTitle(bill.longTitle),
    primarySponsorName: primary?.byName ?? primary?.role ?? null,
    primarySponsorParty: primary?.party ?? null,
    primarySponsorMemberCode: primary?.byMemberCode ?? null,
    sponsors,
  };
  _billCache.set(shortTitle, info);
  return info;
}

export function billChip(debateTitle) {
  if (!debateTitle) return '';
  const billName = debateTitle.split(':')[0].trim();
  const info = billInfoForTitle(billName);
  if (!info) return '';
  const label = info.label ?? info.source ?? '';
  const href = info.sourceHref;
  if (!label) return '';
  const chip = href
    ? `<a href="${esc(href)}" target="_blank" rel="noopener" class="bill-chip">${esc(label)} ↗</a>`
    : `<span class="bill-chip">${esc(label)}</span>`;
  return ` ${chip}`;
}
