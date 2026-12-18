// Transaction coordinator: deal types, checklists, deadlines and the update messages that go out at milestones.
//
// Each task is due relative to one of the deal's key dates (anchor) and an offset in days ("bd" = business days).
// Tennessee wholesaling law (TCA 66-4-401 to 403, SB 909, effective March 25, 2025):
//   - before signing, tell the seller in writing that we intend to market our equitable interest
//   - tell the seller in writing the effective date of any assignment at least 3 business days before it
//   - tell the end buyer in writing the nature of our equitable interest
//   - disclosures in bold, large type
// This is a checklist, not legal advice; have a Tennessee real estate attorney review the templates.

export const KINDS = {
  assignment: 'Assignment of contract',
  double_close: 'Double close',
  novation: 'Novation',
};
export const STAGES = ['under contract', 'marketing', 'buyer secured', 'clear to close', 'closed', 'canceled'];

// Key dates on a transaction. Labels change by deal type.
export const DATES = {
  contract_date: { anchor: 'contract', label: 'Contract signed' },
  emd_due: { anchor: 'emd', label: 'Our earnest money due' },
  inspection_end: { anchor: 'insp', label: 'Inspection / due-diligence period ends' },
  assign_date: { anchor: 'assign', label: { assignment: 'Assignment effective', double_close: 'Resale contract signed', novation: 'Buyer offer accepted' } },
  closing_date: { anchor: 'close', label: 'Closing' },
};
export const dateLabel = (field, kind) => { const l = DATES[field].label; return typeof l === 'string' ? l : l[kind]; };

const T = (key, title, anchor, offset, extra = {}) => ({ key, title, anchor, offset, role: 'us', ...extra });

const OPEN_TITLE_MSG = {
  seller: d => `Hi ${first(d.seller_name)}, ${d.title_company || 'the title company'} has opened the file for ${d.address}. They may reach out for a few details like your payoff info. Questions? Call or text ${CONTACT}.`,
};
const SCHEDULED_MSG = {
  seller: d => `Hi ${first(d.seller_name)}, closing for ${d.address} is set for ${fmtDate(d.closing_date)}${d.closing_time ? ` at ${d.closing_time}` : ''} with ${d.title_company || 'the title company'}. Bring a photo ID. Questions? Call or text ${CONTACT}.`,
  buyer: d => `Closing for ${d.address} is set for ${fmtDate(d.closing_date)}${d.closing_time ? ` at ${d.closing_time}` : ''} with ${d.title_company || 'the title company'}${d.title_email ? ` (${d.title_email})` : ''}. Please have funds wired per title's instructions, and confirm wire instructions by phone with title before sending.`,
  title: d => `Please confirm closing for ${d.address}: ${fmtDate(d.closing_date)}${d.closing_time ? ` at ${d.closing_time}` : ''}. Seller: ${d.seller_name || '-'}. Buyer: ${d.buyer_name || d.buyer_company || '-'}. Let us know if anything is still needed to clear to close.`,
};
const CLOSED_MSG = {
  seller: d => `Hi ${first(d.seller_name)}, congratulations, ${d.address} is officially closed. Thank you for trusting us. If you know anyone else who needs to sell, we'd be grateful for the referral. - ${CONTACT_NAME}, Four Neighbors Home Buyers`,
};

const COMMON_START = kind => [
  T('contract_signed', kind === 'novation' ? 'Novation agreement signed by seller and us' : 'Purchase contract signed by seller and us', 'contract', 0, { stage: 'under contract' }),
  T('seller_disclosure', kind === 'novation'
    ? 'Seller got our written explanation of the novation: we market the house, seller keeps title until closing, our fee is shown at closing'
    : 'Seller got our written disclosure, before signing, that we intend to market our equitable interest (TN law, TCA 66-4-403)', 'contract', 0,
  { help: 'Required for wholesaling in Tennessee. Bold, large type. Keep a signed copy in Documents.' }),
  T('open_title', `Send the contract to title and open the file${kind === 'double_close' ? ' (tell title it is a double close: two same-day closings)' : ''}`, 'contract', 1, { notify: OPEN_TITLE_MSG }),
  T('emd', 'Our earnest money delivered to title', 'emd', 0, { fallback: ['contract', 3] }),
  T('seller_info', 'Seller info sheet: mortgage lender for payoff, HOA, utilities, tenants, move-out date', 'contract', 3),
  T('access', 'Photos and access set up (lockbox code or showing times)', 'contract', 2),
  T('title_commitment', 'Title commitment received and reviewed (liens, judgments, probate, back taxes)', 'contract', 10, { role: 'title' }),
];
const COMMON_END = [
  T('closing_scheduled', 'Closing date and time set with seller, buyer and title', 'close', -5, { notify: SCHEDULED_MSG }),
  T('settlement_review', 'Settlement statement reviewed: price, payoffs, our fee, nothing unexpected', 'close', -2, { stage: 'clear to close', role: 'title' }),
  T('closed', 'Closed and funded, our fee received', 'close', 0, { stage: 'closed', notify: CLOSED_MSG }),
];

export const CHECKLISTS = {
  assignment: [
    ...COMMON_START('assignment'),
    T('market', 'Deal sent to the buyers list', 'contract', 2, { stage: 'marketing', help: 'Use Deals → New deal to send it to matching investors.' }),
    T('buyer_found', 'End buyer chosen, proof of funds on file', 'insp', -2, { fallback: ['contract', 7], role: 'buyer' }),
    T('assign_notice', 'Written notice to seller of the assignment effective date sent (at least 3 business days before it, TN law)', 'assign', '-3bd',
      { help: 'Generate "Seller notice of assignment" under Documents, send it, keep a copy.' }),
    T('end_buyer_disclosure', 'End buyer got our written disclosure of the nature of our equitable interest (in the assignment agreement)', 'assign', 0, { role: 'buyer' }),
    T('assignment_signed', 'Assignment agreement signed by end buyer', 'assign', 0, { stage: 'buyer secured', role: 'buyer' }),
    T('buyer_emd', "End buyer's deposit delivered to title", 'assign', 1, { role: 'buyer' }),
    T('assignment_to_title', 'Assignment agreement and buyer info sent to title', 'assign', 1),
    ...COMMON_END,
  ],
  double_close: [
    ...COMMON_START('double_close'),
    T('market', 'Deal sent to the buyers list', 'contract', 2, { stage: 'marketing' }),
    T('buyer_found', 'End buyer chosen, proof of funds on file', 'insp', -2, { fallback: ['contract', 7], role: 'buyer' }),
    T('end_buyer_disclosure', 'End buyer got our written disclosure that we hold an equitable interest, not title yet', 'assign', 0, { role: 'buyer' }),
    T('resale_signed', 'Resale (B–C) purchase contract signed by end buyer', 'assign', 0, { stage: 'buyer secured', role: 'buyer' }),
    T('buyer_emd', "End buyer's earnest money delivered to title", 'assign', 2, { role: 'buyer' }),
    T('funding', 'Funds for our purchase lined up (transactional funding or our cash), lender docs to title', 'close', -7),
    T('title_both', 'Title confirmed both closings same day, with two settlement statements', 'close', -5, { role: 'title' }),
    ...COMMON_END,
  ],
  novation: [
    ...COMMON_START('novation'),
    T('agent', 'Licensed listing agent engaged (MLS listing must be done by a licensed agent)', 'contract', 3),
    T('prep', 'Repairs, clean-out and listing photos done', 'contract', 14),
    T('listed', 'Listed on the MLS', 'contract', 21, { stage: 'marketing', notify: { seller: d => `Hi ${first(d.seller_name)}, ${d.address} is now listed for sale. We'll keep you posted on showings and offers. Questions? Call or text ${CONTACT}.` } }),
    T('offer_accepted', 'Buyer offer accepted and purchase contract signed', 'assign', 0, { stage: 'buyer secured', role: 'buyer',
      notify: { seller: d => `Hi ${first(d.seller_name)}, we have an accepted offer on ${d.address}. Closing is targeted for ${fmtDate(d.closing_date) || 'a date we will confirm soon'}. We'll handle the details and keep you posted.` } }),
    T('buyer_emd', "Buyer's earnest money delivered to title", 'assign', 3, { role: 'buyer' }),
    T('inspection_appraisal', "Buyer's inspection and appraisal cleared", 'close', -10, { role: 'buyer' }),
    T('loan_ctc', "Buyer's loan clear to close", 'close', -4, { role: 'title' }),
    ...COMMON_END,
  ],
};

// ---------- helpers ----------
let CONTACT = '(615) 314-2897', CONTACT_NAME = 'Ryan';
export function setContact(name, phone) { CONTACT_NAME = name; CONTACT = `${name} at ${phone}`; }
const first = n => (String(n || '').trim().split(/\s+/)[0]) || 'there';

const parse = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const iso = d => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export function addBusinessDays(s, n) {
  const d = parse(s), step = n < 0 ? -1 : 1; let left = Math.abs(n);
  while (left > 0) { d.setUTCDate(d.getUTCDate() + step); const w = d.getUTCDay(); if (w !== 0 && w !== 6) left--; }
  return iso(d);
}
export function businessDaysBetween(a, b) { // whole business days from a to b (a < b)
  let n = 0, d = parse(a); const end = parse(b);
  while (d < end) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6 && d <= end) n++; }
  return n;
}
export const fmtDate = s => s ? parse(s).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '';
export const todayCT = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const ANCHOR_FIELD = Object.fromEntries(Object.entries(DATES).map(([f, v]) => [v.anchor, f]));
export function dueDate(task, deal) {
  const tryAnchor = (anchor, offset) => {
    const base = deal[ANCHOR_FIELD[anchor]]; if (!base) return null;
    if (typeof offset === 'string' && offset.endsWith('bd')) return addBusinessDays(base, parseInt(offset, 10));
    return addDays(base, offset);
  };
  return tryAnchor(task.anchor, task.offset) || (task.fallback ? tryAnchor(...task.fallback) : null);
}
export const taskDef = (kind, key) => (CHECKLISTS[kind] || []).find(t => t.key === key);
