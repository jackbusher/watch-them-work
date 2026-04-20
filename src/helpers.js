// Pure helpers. No DB reference.

export function esc(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function breadcrumb(items) {
  const parts = items.map((it, i) => {
    const sep = i > 0 ? '<span class="sep">›</span>' : '';
    const node = it.href
      ? `<a href="${esc(it.href)}">${esc(it.label)}</a>`
      : esc(it.label);
    return sep + node;
  }).join('');
  return `<nav class="breadcrumb">${parts}</nav>`;
}

export function cleanSubject(s) {
  // Subjects often read "Amendment put: " or "Question put: \"That the
  // motion, as amended, be agreed to.\"". The tail after the colon is
  // structural boilerplate — drop it, keep the action label.
  return String(s ?? '')
    .split(':')[0]
    .replace(/[\s]+$/, '')
    .trim();
}

// Trim procedural suffixes from a bill's debateTitle so multiple stages fold
// into one name. "International Protection Bill 2026: From the Seanad" →
// "International Protection Bill 2026".
export function simplifyBillTitle(debateTitle) {
  if (!debateTitle) return '';
  return String(debateTitle)
    .replace(/:\s*(Second|Third|Committee|Report|Final|First)\s+Stages?.*$/i, '')
    .replace(/:\s*From the Seanad.*$/i, '')
    .replace(/:\s*Motion.*$/i, '')
    .trim();
}

// Clean the Oireachtas longTitle: strip the <p> wrapping, collapse whitespace,
// and normalise the "Bill entitled an Act to X" prefix to "A bill to X".
export function plainLongTitle(s) {
  if (!s) return '';
  return String(s)
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^Bill entitled an Act\s+/i, 'A bill ')
    .replace(/^An Act\s+/i, 'A bill ')
    .trim();
}

// Extract a short description from the long title — the first clause is
// almost always the core purpose. Cap at 180 chars so it fits on one line.
export function shortDescription(longTitle) {
  const plain = plainLongTitle(longTitle);
  if (!plain) return null;
  let summary = plain.match(/^([^;]+)/)?.[1] ?? plain;
  summary = summary.replace(/\.\s*$/, '').trim();
  if (summary.length > 180) summary = summary.slice(0, 177) + '…';
  return { summary, full: plain, hasMore: plain.length > summary.length + 5 };
}

// Translate a procedural subject + position into plain English. Returns
// {action, verb, icon} — action is what the vote was about, verb is what
// their position amounted to, icon is a ✓/✗/~ shorthand.
export function translateDivision(subject, position, outcome) {
  const s = String(subject ?? '').trim();
  const pos = position ?? '';

  // Figure out the "shape" of the motion first, then map position → verb.
  let action;
  let verbs = { ta: 'voted for', nil: 'voted against', staon: 'abstained on' };

  if (/^Seanad amendment put/i.test(s)) {
    action = "a change the Seanad made to the bill";
    verbs  = { ta: 'voted to accept', nil: 'voted to reject', staon: 'abstained on' };
  } else if (/^Amendment to amendment put/i.test(s)) {
    action = "a sub-amendment";
    verbs  = { ta: 'voted for', nil: 'voted against', staon: 'abstained on' };
  } else if (/^Amendment put/i.test(s)) {
    action = "an amendment to the bill";
    verbs  = { ta: 'voted to add', nil: 'voted to reject', staon: 'abstained on' };
  } else if (/be now read a Second Time/i.test(s)) {
    action = "whether the bill should proceed (Second Stage)";
    verbs  = { ta: 'voted to progress the bill', nil: 'voted to block the bill', staon: 'abstained' };
  } else if (/be now read a Third Time/i.test(s)) {
    action = "the final text of the bill";
    verbs  = { ta: 'voted to pass the bill', nil: 'voted against passing the bill', staon: 'abstained' };
  } else if (/Financial Resolution/i.test(s)) {
    action = "a budget financial resolution";
    verbs  = { ta: 'voted for', nil: 'voted against', staon: 'abstained on' };
  } else if (/Order of Business|arrangements for (this|next)? ?week's business/i.test(s)) {
    action = "the week's Dáil business schedule";
    verbs  = { ta: 'accepted the schedule', nil: 'opposed the schedule', staon: 'abstained' };
  } else if (/negatived/i.test(s) && /agreed to/i.test(s)) {
    action = "a bundled motion that rejected proposed amendments and approved the original";
    verbs  = { ta: 'backed the original', nil: 'backed the amendments', staon: 'abstained' };
  } else if (/That the motion.*be agreed to/i.test(s)) {
    action = "the motion";
    verbs  = { ta: 'voted for the motion', nil: 'voted against the motion', staon: 'abstained on the motion' };
  } else if (/^Question (again )?put/i.test(s)) {
    action = "the motion";
    verbs  = { ta: 'voted for', nil: 'voted against', staon: 'abstained on' };
  } else {
    action = s || "a division";
  }

  const verb = verbs[pos] ?? (pos ? `voted ${pos.toUpperCase()}` : '');
  const icon = pos === 'ta' ? '✓' : pos === 'nil' ? '✗' : pos === 'staon' ? '~' : '·';
  const outcomeLine = outcome
    ? (outcome === 'Carried' ? 'passed' : outcome === 'Lost' ? 'failed' : outcome.toLowerCase())
    : '';
  return { action, verb, icon, outcomeLine };
}

// Drop the "531. " question-number prefix; keep the rest of the published text.
export function stripQuestionPrefix(s) {
  return String(s ?? '').replace(/^\s*\d+\.\s*/, '');
}

export function posSpan(p) {
  return `<span class="pos-${p}">${esc(p)}</span>`;
}

export function truncate(s, n) {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

export function sourceLink(uri) {
  if (!uri) return '';
  return ` <a class="source" href="${esc(uri)}" target="_blank" rel="noopener">↗</a>`;
}

// SIPO stores one DB row per (lobbyist × subject × policy-area), so a single
// meeting where a lobbyist raised a topic tagged under two areas becomes two
// rows with near-identical subjects (whitespace/punctuation differ). We
// dedupe on a normalised (lobbyist, date, subject) key and merge the policy
// areas into a list so the reader sees one event per actual contact.
export function normalizeSubject(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.,;:!?]+/g, '')
    .trim();
}

// Key by the first 120 normalised chars of the subject. Catches cases where
// a lobbyist re-submitted the same talking point with minor wording
// differences (e.g. "irish Water" vs "Uisce Éireann") by looking at the
// shared prefix.
export function dedupeKey(r) {
  return [
    r.lobbyistId ?? r.lobbyistName ?? '',
    (r.submittedDate ?? '').slice(0, 10),
    normalizeSubject(r.subjectMatterText).slice(0, 120),
  ].join('|');
}

export function dedupeLobbyingRows(rows, limit) {
  const byKey = new Map();
  for (const r of rows) {
    const key = dedupeKey(r);
    if (!byKey.has(key)) {
      byKey.set(key, { ...r, policyAreas: new Set() });
    }
    if (r.publicPolicyArea) byKey.get(key).policyAreas.add(r.publicPolicyArea);
  }
  return [...byKey.values()]
    .map(r => ({ ...r, policyAreas: [...r.policyAreas] }))
    .slice(0, limit);
}

export function mondayOf(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  const day = d.getUTCDay();  // 0=Sun, 1=Mon, ..., 6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}
export function addDaysISO(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function latestCompletedMonday() {
  // The Monday of the most recently completed Mon–Sun week.
  const today = new Date();
  const iso = today.toISOString().slice(0, 10);
  const thisMonday = mondayOf(iso);
  return addDaysISO(thisMonday, -7);
}

// Build an FTS5 MATCH expression from a keyword list. Multi-word terms are
// quoted as phrases; single words are OR'd. Quotes inside terms are stripped
// (FTS5 syntax error otherwise).
export function ftsMatch(keywords) {
  // Always quote terms: hyphens and punctuation are FTS5 operators otherwise
  // (e.g. "e-cigarette" is parsed as "e NOT cigarette").
  return keywords
    .map(k => k.trim())
    .filter(Boolean)
    .map(k => `"${k.replace(/"/g, '')}"`)
    .join(' OR ');
}
