// MoneyBook data model: pure functions, no DOM.
// Rule of the app: balances only include transactions dated <= today.
// Anything dated in the future (one-off or recurring) is "scheduled" and only shown.

export const COLLECTIONS = ['groups', 'accounts', 'categories', 'transactions', 'recurring', 'mortgages', 'rules', 'prices'];

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const z = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
export const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const todayStr = () => ymd(new Date());
export const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
export const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
export function addMonths(s, n, anchorDay) {
  const d = parseYmd(s);
  const day = anchorDay ?? d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  t.setDate(Math.min(day, daysInMonth(t.getFullYear(), t.getMonth())));
  return ymd(t);
}
const endOfMonth = s => { const d = parseYmd(s); return ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };

// ---------- state ----------
// The starter set every new user gets (and that existing users can add from Categories › Suggested).
// Everyone can rename, remove, hide or add their own afterwards.
export const CATEGORY_PACK = {
  expense: [
    ["🛒", "Groceries", ["Fruits", "Vegetables", "Meat & fish", "Dairy & eggs", "Bakery & bread", "Dry fruits & nuts", "Grains, flour & lentils", "Spices & masalas", "Oils & condiments", "Snacks & sweets", "Drinks & juices", "Frozen food", "Canned & packaged", "Baby food & formula", "Indian & ethnic groceries"]],
    ["🍽️", "Dining out", ["Restaurants", "Fast food", "Coffee & tea", "Food delivery", "Work lunches", "Desserts & treats"]],
    ["🧴", "Household supplies", ["Cleaning supplies", "Laundry", "Paper products", "Kitchen supplies", "Garbage bags & storage", "Light bulbs & batteries", "Dollar store items"]],
    ["🏠", "Home", ["Rent", "Mortgage payment", "Property tax", "Home insurance", "Condo fees", "Repairs & maintenance", "Furniture & décor", "Appliances", "Tools & hardware", "Garden & lawn", "Snow removal", "Cleaning service", "Security & alarm", "Water heater rental"]],
    ["🔌", "Utilities", ["Hydro", "Water & sewer", "Gas & heating", "Internet", "Mobile phone", "TV & cable"]],
    ["🔁", "Subscriptions", ["Netflix", "Disney+", "Amazon Prime", "Crave", "YouTube Premium", "Spotify", "Apple Music / Apple One", "Apple TV+", "Paramount+", "Cloud storage", "Microsoft 365", "AI tools", "News & magazines", "Gaming", "VPN & security", "Costco membership", "Other memberships", "Other apps & software"]],
    ["💊", "Health & medical", ["Prescriptions", "Medicines (over the counter)", "Vitamins & supplements", "First aid", "Doctor & clinic", "Dental", "Vision & glasses", "Physio & massage", "Chiropractor", "Mental health & therapy", "Medical devices"]],
    ["💅", "Personal care", ["Toiletries", "Skincare & cosmetics", "Haircut & salon", "Shaving & grooming", "Feminine care", "Spa & nails"]],
    ["👕", "Clothing & shoes", ["Men's clothing", "Women's clothing", "Kids' clothing", "Baby clothing", "Shoes", "Winter wear", "Accessories & bags", "Alterations & dry cleaning"]],
    ["👶", "Kids & baby", ["Diapers & wipes", "Baby supplies", "Childcare & daycare", "Babysitting", "School fees & trips", "School supplies", "Activities & classes", "Sports & camps", "Toys & games", "Birthday parties", "Kids' allowance"]],
    ["📚", "Education", ["Tuition", "Books & supplies", "Courses & certifications", "Exam fees", "Tutoring", "Student loan payment"]],
    ["🚗", "Car", ["Fuel", "EV charging", "Car payment / lease", "Car insurance", "Oil change & service", "Tires & seasonal changeover", "Repairs", "Car wash & detailing", "Parking", "Tolls", "Licence & registration", "Roadside assistance", "Car accessories"]],
    ["🚌", "Transit & rides", ["Public transit", "Uber & taxi", "Bike & scooter", "Train & intercity bus"]],
    ["🛡️", "Insurance", ["Life insurance", "Disability insurance", "Critical illness", "Health & dental plan", "Other insurance"]],
    ["🎉", "Entertainment", ["Movies & shows", "Concerts & events", "Sports & recreation", "Hobbies & crafts", "Books & audiobooks", "Video games", "Outings & attractions", "Alcohol"]],
    ["✈️", "Travel", ["Flights", "Hotels & stays", "Car rental", "Travel food", "Tours & activities", "Passports & visas", "Travel insurance", "Luggage & travel gear"]],
    ["🎁", "Gifts & donations", ["Gifts", "Charity donations", "Religious donations", "Festivals & celebrations", "Weddings & events", "Money sent to family"]],
    ["💻", "Tech & electronics", ["Phones & accessories", "Computers & tablets", "Electronics", "Device repairs"]],
    ["🧾", "Fees & interest", ["Bank fees", "Credit card interest & fees", "Loan interest", "ATM fees", "Late fees", "Government fees", "Postage & shipping", "Currency exchange fees"]],
    ["🏛️", "Taxes", ["Income tax owing", "Tax prep & accounting"]],
    ["🏦", "Savings & investing", ["RRSP", "TFSA", "RESP", "FHSA", "Emergency fund", "Other investments"]],
    ["🏘️", "Rental property", ["Repairs & maintenance", "Utilities (rental share)", "Insurance (rental share)", "Property tax (rental share)", "Mortgage interest (rental share)", "Supplies", "Advertising", "Legal & professional fees"], "rental"],
    ["💼", "Business", ["Office supplies", "Software & subscriptions", "Phone & internet (business)", "Professional fees", "Advertising & marketing", "Meals & entertainment", "Business travel", "Vehicle (business use)", "Equipment", "Business bank fees"], "business"],
    ["📦", "Other", ["Miscellaneous", "Cash spending", "Unknown"]],
  ],
  income: [
    ["💰", "Salary", ["Paycheque", "Bonus", "Overtime", "Commission"]],
    ["🏘️", "Rental income", ["Rent received"], "rental"],
    ["💼", "Business income", ["Sales & services", "HST collected"], "business"],
    ["🧑‍💻", "Side income", ["Freelance & gigs", "Selling items"]],
    ["🏛️", "Government benefits", ["Canada Child Benefit", "GST/HST credit", "Ontario Trillium Benefit", "EI", "CPP / OAS", "Tax refund"]],
    ["📈", "Investment income", ["Interest", "Dividends", "Capital gains"]],
    ["💸", "Cashback & rewards", ["Card cashback", "Points redeemed"]],
    ["🎁", "Gifts received", ["Cash gifts"]],
    ["↩️", "Refunds & reimbursements", ["Store refunds", "Work expense reimbursements", "Insurance claims"]],
    ["➕", "Other income", ["Miscellaneous"]],
  ],
};
export function emptyState() {
  const now = Date.now();
  const s = { schema: 1, settings: { currency: 'CAD', remindDays: 3, updatedAt: now } };
  COLLECTIONS.forEach(c => (s[c] = []));
  // Fixed ids for starter records: every device creates the same ones, so syncing never duplicates them.
  const slug = x => x.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const g = (name, kind) => { const r = { id: 'def_g_' + slug(name), name, kind, order: s.groups.length, updatedAt: 1 }; s.groups.push(r); return r; };
  const cash = g('Cash', 'asset'); g('Accounts', 'asset'); g('Card', 'card'); g('Loan', 'liability'); g('Investments', 'asset');
  s.accounts.push({ id: 'def_a_cash', groupId: cash.id, name: 'Cash', opening: 0, includeInTotals: true, updatedAt: 1 });
  const cat = (type, name, emoji = '', parentId = null, tag) => {
    const r = { id: `def_c_${type}_${parentId ? parentId.replace(/^def_c_\w+?_/, '') + '_' : ''}${slug(name)}`, type, name, emoji, parentId, order: s.categories.length, seed: true, updatedAt: 1, ...(tag ? { defaultTag: tag } : {}) };
    s.categories.push(r); return r;
  };
  for (const type of ['expense', 'income']) for (const [emoji, name, subs, tag] of CATEGORY_PACK[type]) {
    const top = cat(type, name, emoji, null, tag); subs.forEach(sb => cat(type, sb, '', top.id));
  }
  const mort = cat('expense', 'Home Mortgage', '🏡');
  cat('expense', 'Interest', '', mort.id); cat('expense', 'Principal', '', mort.id);
  return s;
}
// A fresh device starts with the starter categories. When it first syncs into an account that already has
// data, the starters that account never had (and that nobody touched here) are dropped, so they don't get
// added to an existing setup.
export function dropUnusedSeeds(local, remote) {
  if (!remote?.categories?.length) return local;
  const inRemote = new Set(remote.categories.map(c => c.id));
  const used = new Set();
  for (const t of local.transactions || []) { used.add(t.categoryId); (t.splits || []).forEach(x => used.add(x.categoryId)); }
  for (const r of local.recurring || []) used.add(r.template?.categoryId);
  for (const r of local.rules || []) used.add(r.categoryId);
  const keep = c => !(c.seed && c.updatedAt === 1 && !inRemote.has(c.id) && !used.has(c.id));
  const kept = (local.categories || []).filter(keep), keptIds = new Set(kept.map(c => c.id));
  return { ...local, categories: kept.filter(c => !c.parentId || keptIds.has(c.parentId) || inRemote.has(c.parentId)) };
}
export function migrate(s) {
  COLLECTIONS.forEach(c => { if (!Array.isArray(s[c])) s[c] = []; });
  s.settings = s.settings || { currency: 'CAD', remindDays: 3, updatedAt: 0 };
  return s;
}

// An icon for a category that has none, from its name (first match wins).
const ICONS = [
  [/grocer|supermarket|food basics/i, '🛒'], [/eat(ing)? out|restaurant|take ?out|dining|fast food/i, '🍜'], [/coffee|cafe|tim/i, '☕'], [/^food|meal/i, '🍽️'],
  [/cloth|apparel|shoe|fashion/i, '👕'], [/household|home supplies|cleaning/i, '🧺'], [/home|house|furniture|repair|maint/i, '🏠'], [/rent|mortgage/i, '🏘️'],
  [/utilit|hydro|electric|water|gas bill|heat/i, '💡'], [/phone|mobile|cell|internet|wifi/i, '📱'], [/car|auto|vehicle|fuel|gas|petrol|charging|ev\b|parking|transport|transit|uber|taxi/i, '🚗'],
  [/insur/i, '🛡️'], [/health|medical|pharma|doctor|dental|drug/i, '💊'], [/fitness|gym|sport/i, '🏋️'], [/beauty|personal|salon|hair|cosmetic/i, '💄'],
  [/kid|child|baby|school|daycare|educat|tuition|book/i, '🎒'], [/toy/i, '🧸'], [/pet|vet/i, '🐾'], [/gift|donat|charit/i, '🎁'], [/travel|vacation|hotel|flight|trip/i, '✈️'],
  [/entertain|movie|stream|netflix|music|game|hobby/i, '🎬'], [/subscri/i, '🔁'], [/electronic|tech|computer|gadget|software/i, '💻'], [/shop|amazon|online|misc|general/i, '🛍️'],
  [/tax|fee|bank|interest|charge/i, '🗂️'], [/loan|debt|credit/i, '💳'], [/saving|invest|rrsp|tfsa|resp/i, '📈'], [/salary|pay ?roll|wage|income|bonus/i, '💼'],
  [/rental|tenant/i, '🔑'], [/business|office|work/i, '🏢'], [/garden|lawn|plant/i, '🪴'], [/alcohol|beer|wine|liquor|lcbo/i, '🍷'], [/cash|atm/i, '💵'],
  [/refund|cashback|reward/i, '↩️'], [/other|uncategor/i, '📦'],
];
export const guessIcon = name => ICONS.find(([re]) => re.test(name || ''))?.[1] || '';
export function fillIcons(s) {
  let n = 0;
  for (const c of live(s, 'categories')) if (!c.parentId && !/\p{Extended_Pictographic}/u.test(c.emoji || '')) { const e = guessIcon(c.name) || '📦'; c.emoji = e; put(s, 'categories', c); n++; }
  return n;
}
export const live = (s, c) => s[c].filter(r => !r.deleted);
export const get = (s, c, id) => (id ? s[c].find(r => r.id === id && !r.deleted) : undefined);
let ver = 0;   // bumps on every put/remove, so derived indexes (reimbursements) know to rebuild
export function put(s, c, rec) {
  rec.updatedAt = Date.now(); ver++;
  const i = s[c].findIndex(r => r.id === rec.id);
  if (i >= 0) s[c][i] = rec; else s[c].push(rec);
  return rec;
}
export function remove(s, c, id) {
  const r = s[c].find(r => r.id === id);
  if (r) { r.deleted = true; r.updatedAt = Date.now(); ver++; }
}

// ---------- categories / accounts ----------
export const topCatId = (s, id) => { const c = get(s, 'categories', id); return c ? (c.parentId || c.id) : null; };
export function catLabel(s, id) {
  const c = get(s, 'categories', id); if (!c) return 'Uncategorized';
  const p = c.parentId && get(s, 'categories', c.parentId);
  return p ? `${p.emoji || ''} ${p.name} › ${c.name}`.trim() : `${c.emoji || ''} ${c.name}`.trim();
}
export const accName = (s, id) => get(s, 'accounts', id)?.name || '—';

// ---------- recurrence ----------
export const FREQS = {
  monthly: 'Every month', biweekly: 'Every 2 weeks', weekly: 'Every week',
  monthEnd: 'End of every month', yearly: 'Every year', daily: 'Every day'
};
const firstOcc = r => (r.freq === 'monthEnd' ? endOfMonth(r.startDate) : r.startDate);
export function stepDate(r, d) {
  const n = r.interval || 1;
  switch (r.freq) {
    case 'daily': return addDays(d, n);
    case 'weekly': return addDays(d, 7 * n);
    case 'biweekly': return addDays(d, 14 * n);
    case 'monthly': return addMonths(d, n, parseYmd(r.startDate).getDate());
    case 'monthEnd': { const x = parseYmd(d); return ymd(new Date(x.getFullYear(), x.getMonth() + n + 1, 0)); }
    case 'yearly': return addMonths(d, 12 * n, parseYmd(r.startDate).getDate());
    default: return null;
  }
}
export function occurrences(r, from, to) {
  const out = []; let d = firstOcc(r); let guard = 0;
  while (d && d <= to && guard++ < 6000) {
    if (r.endDate && d > r.endDate) break;
    if (d >= from) out.push(d);
    d = stepDate(r, d);
  }
  return out;
}
export const occId = (r, d) => `${r.id}_${d}`; // deterministic → no duplicates across devices

// Turn recurring occurrences that are due (<= today) into real transactions.
export function materialize(s, today = todayStr()) {
  let n = 0;
  const ids = new Set(s.transactions.map(t => t.id));
  for (const r of live(s, 'recurring')) {
    if (r.paused || r.mode === 'remind') continue;   // reminder-only items are added by you, not automatically
    const from = r.materializedThrough ? addDays(r.materializedThrough, 1) : r.startDate;
    if (from > today) continue;
    for (const d of occurrences(r, from, today)) {
      const id = occId(r, d);
      if (ids.has(id)) continue;
      s.transactions.push({ ...r.template, id, date: d, recurringId: r.id, updatedAt: Date.now() });
      ids.add(id); n++;
    }
    r.materializedThrough = today; // intentionally no updatedAt bump (avoids sync churn)
  }
  return n;
}

// Scheduled (future) items in a date range — never counted in balances.
export function projected(s, from, to, today = todayStr()) {
  const start = from > today ? from : addDays(today, 1);
  if (start > to) return [];
  const ids = new Set(s.transactions.map(t => t.id));
  const out = [];
  for (const r of live(s, 'recurring')) {
    if (r.paused) continue;
    for (const d of occurrences(r, start, to)) {
      const id = occId(r, d);
      if (!ids.has(id)) out.push({ ...r.template, id, date: d, recurringId: r.id, projected: true, remind: r.mode === 'remind' });
    }
  }
  for (const t of live(s, 'transactions')) if (t.date >= start && t.date <= to) out.push({ ...t, projected: true });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
export const nextDue = (r, today = todayStr(), count = 3) =>
  occurrences(r, addDays(today, 1), addDays(today, 800)).slice(0, count);

// ---------- mortgage (Canadian rules) ----------
export const PPY = { monthly: 12, semimonthly: 24, biweekly: 26, accelBiweekly: 26, weekly: 52 };
export const MORT_FREQ = {
  monthly: 'Monthly', semimonthly: 'Semi-monthly', biweekly: 'Bi-weekly',
  accelBiweekly: 'Accelerated bi-weekly', weekly: 'Weekly'
};
// Fixed-rate Canadian mortgages compound semi-annually by law; variable usually monthly.
export function periodicRate(pct, compounding, n) {
  const k = compounding === 'monthly' ? 12 : 2;
  return Math.pow(1 + pct / 100 / k, k / n) - 1;
}
// Terms in effect on a date. rateChanges entries can change rate and/or payment frequency (e.g. monthly → bi-weekly).
export function termsOn(m, date) {
  let rate = +m.rate, frequency = m.frequency;
  [...(m.rateChanges || [])].sort((a, b) => a.date.localeCompare(b.date)).forEach(c => {
    if (c.date <= date) { if (c.rate != null && c.rate !== '') rate = +c.rate; if (c.frequency) frequency = c.frequency; }
  });
  return { rate, frequency };
}
export const rateOn = (m, date) => termsOn(m, date).rate;
export function paymentFor(balance, pct, compounding, freq, years) {
  if (freq === 'accelBiweekly') return round2(paymentFor(balance, pct, compounding, 'monthly', years) / 2);
  const n = PPY[freq]; const i = periodicRate(pct, compounding, n); const N = years * n;
  if (i === 0) return round2(balance / N);
  return round2(balance * i / (1 - Math.pow(1 + i, -N)));
}
// Walk actual recorded payments and split each into interest + principal.
// Checkpoints are balances from lender statements (annual statements, balance letters). The ledger is
// reset to them on their date, so small differences in how the lender counts interest never pile up.
export function mortgageLedger(s, m, asOf = todayStr()) {
  let bal = +m.principal, ti = 0, tp = 0; const rows = [];
  const pays = live(s, 'transactions')
    .filter(t => t.type === 'mortgage' && t.mortgageId === m.id && t.date > m.startDate && t.date <= asOf)
    .map(t => ({ kind: 'pay', date: t.date, t }));
  const cps = (m.checkpoints || []).filter(c => c.date > m.startDate && c.date <= asOf).map(c => ({ kind: 'cp', date: c.date, c }));
  const ev = [...pays, ...cps].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'cp') - (b.kind === 'cp') || (a.t?.prepayment ? 1 : 0) - (b.t?.prepayment ? 1 : 0));
  for (const e of ev) {
    if (e.kind === 'cp') {
      const adj = round2(+e.c.balance - bal);
      rows.push({ checkpoint: true, date: e.date, payment: 0, interest: 0, principal: 0, adjust: adj, balance: +e.c.balance, note: e.c.note || 'Lender statement' });
      bal = +e.c.balance; continue;
    }
    const p = e.t, { rate, frequency } = termsOn(m, p.date), amt = +p.amount;
    let interest = 0, principal;
    if (p.prepayment) principal = round2(Math.min(amt, bal));
    else {
      interest = round2(bal * periodicRate(rate, m.compounding, PPY[frequency] || 12));
      principal = round2(Math.min(amt - interest, bal));
    }
    bal = round2(bal - principal); ti += interest; tp += principal;
    rows.push({ txnId: p.id, date: p.date, payment: amt, interest, principal, balance: bal, rate, prepayment: !!p.prepayment });
  }
  return { balance: bal, rows, interestPaid: round2(ti), principalPaid: round2(tp) };
}
// Lender's schedule row for a payment date (±3 days), if the amortization schedule was imported.
export function scheduleRow(m, date) {
  const t = parseYmd(date).getTime();
  return (m.schedule || []).find(r => r.date && Math.abs(parseYmd(r.date).getTime() - t) <= 3 * 86400000) || null;
}
// "🏡 Principal $x · Interest $y · Balance $z" for each recorded payment (kept in the description).
export function mortgageNotes(s) {
  const out = {};
  const f = n => '$' + (+n).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  for (const m of live(s, 'mortgages')) for (const r of mortgageLedger(s, m).rows) {
    if (r.checkpoint) continue;
    out[r.txnId] = r.prepayment ? `🏡 Prepayment · Principal ${f(r.principal)} · Balance ${f(r.balance)}`
      : `🏡 Principal ${f(r.principal)} · Interest ${f(r.interest)} · Balance ${f(r.balance)}`;
  }
  return out;
}
export function refreshMortgageNotes(s) {
  const notes = mortgageNotes(s); let n = 0;
  for (const t of s.transactions) {
    const want = notes[t.id]; if (!want || t.deleted) continue;
    if ((!t.desc || t.desc.startsWith('🏡 ')) && t.desc !== want) { t.desc = want; t.updatedAt = Date.now(); n++; }
  }
  return n;
}
export function stepByFreq(d, freq) {
  if (freq === 'weekly') return addDays(d, 7);
  if (freq === 'biweekly' || freq === 'accelBiweekly') return addDays(d, 14);
  if (freq === 'semimonthly') {
    const x = parseYmd(d);
    return x.getDate() < 15 ? ymd(new Date(x.getFullYear(), x.getMonth(), 15)) : ymd(new Date(x.getFullYear(), x.getMonth() + 1, 1));
  }
  return addMonths(d, 1);
}
// Future amortization from a balance; extra = additional amount per payment.
// firstDate: date of the next payment if known (otherwise one period after fromDate).
// With an imported lender schedule and no extra payment, the lender's own rows are used first.
export function project(m, balance, fromDate, extra = 0, today = todayStr(), firstDate = null) {
  const { rate, frequency } = termsOn(m, today);
  const i = periodicRate(rate, m.compounding, PPY[frequency] || 12);
  const pay = +m.payment + +extra;
  let bal = balance, d = fromDate, ti = 0, n = 0; const rows = [];
  if (bal <= 0) return { payoffDate: fromDate, periods: 0, totalInterest: 0, rows };
  if (pay <= round2(bal * i)) return { never: true, periods: Infinity, totalInterest: Infinity, rows };
  const sched = !extra ? (m.schedule || []).filter(r => r.date > fromDate && r.date) : [];
  if (sched.length && Math.abs(sched[0].balance + sched[0].principal - bal) < Math.max(50, bal * 0.002)) {
    for (const r of sched) { rows.push({ date: r.date, payment: round2(r.interest + r.principal), interest: r.interest, principal: r.principal, balance: r.balance, lender: true }); ti += r.interest; n++; }
    bal = sched[sched.length - 1].balance; d = sched[sched.length - 1].date;
  } else if (firstDate) { d = null; }
  while (bal > 0.004 && n < 3000) {
    d = d === null ? firstDate : stepByFreq(d, frequency);
    const int = round2(bal * i);
    const pr = round2(Math.min(pay - int, bal));
    bal = round2(bal - pr); ti += int; n++;
    rows.push({ date: d, payment: round2(int + pr), interest: int, principal: pr, balance: bal });
  }
  return { payoffDate: d, periods: n, totalInterest: round2(ti), rows };
}
export function mortgageSplits(s, asOf = todayStr()) {
  const map = {}, bal = {};
  for (const m of live(s, 'mortgages')) {
    const L = mortgageLedger(s, m, asOf); bal[m.id] = L.balance;
    L.rows.forEach(r => (map[r.txnId] = r));
  }
  return { map, bal };
}

// ---------- balances ----------
export function balances(s, asOf = todayStr()) {
  const b = {};
  for (const a of live(s, 'accounts')) b[a.id] = +a.opening || 0;
  const add = (id, v) => { if (id in b) b[id] += v; };
  // Each side counts from the day it posted to that account when a statement told us (t.posted), else its date.
  const on = (t, id) => (t.posted?.[id] > t.date ? t.posted[id] : t.date) <= asOf;   // a posting day before the purchase is ignored
  for (const t of live(s, 'transactions')) {
    if (t.date > asOf) continue; // scheduled: not yet real
    const a = +t.amount || 0;
    if (t.type === 'income') { if (on(t, t.accountId)) add(t.accountId, a); }
    else if (t.type === 'expense' || t.type === 'mortgage') { if (on(t, t.accountId)) add(t.accountId, -a); }
    else if (t.type === 'transfer') { if (on(t, t.accountId)) add(t.accountId, -a); if (on(t, t.toAccountId)) add(t.toAccountId, a); }
  }
  const { bal } = mortgageSplits(s, asOf);
  for (const m of live(s, 'mortgages')) if (m.accountId in b) b[m.accountId] = -bal[m.id];
  Object.keys(b).forEach(k => (b[k] = round2(b[k])));
  return b;
}
export function totals(s, b) {
  let assets = 0, liab = 0;
  for (const a of live(s, 'accounts')) {
    if (a.includeInTotals === false) continue;
    const v = b[a.id] || 0; if (v >= 0) assets += v; else liab += -v;
  }
  return { assets: round2(assets), liabilities: round2(liab), net: round2(assets - liab) };
}
export function lastStatementDate(day, today = todayStr()) {
  const t = parseYmd(today);
  let d = new Date(t.getFullYear(), t.getMonth(), Math.min(day, daysInMonth(t.getFullYear(), t.getMonth())));
  if (ymd(d) > today) { const p = new Date(t.getFullYear(), t.getMonth() - 1, 1); d = new Date(p.getFullYear(), p.getMonth(), Math.min(day, daysInMonth(p.getFullYear(), p.getMonth()))); }
  return ymd(d);
}

// ---------- reimbursements & refunds ----------
// Money back for a purchase is an income transaction with  reimburses: [{ id: <expense id>, amount }].
// The cash really arrives (balances unchanged), but in reports the purchase shrinks to its NET amount in the
// purchase's own month, and the linked part of the income is not counted as income. Partial and multiple
// refunds add up. An income with  offsetCategoryId  (no purchase found) lowers that expense category instead.
let rxCache = { arr: null, len: -1, ver: -1, v: null };
export function reimbIndex(s) {
  const T = s.transactions;
  if (rxCache.arr === T && rxCache.len === T.length && rxCache.ver === ver) return rxCache.v;
  const byId = new Map(); for (const t of T) if (!t.deleted) byId.set(t.id, t);
  const got = {}, linked = {}, from = {};
  for (const t of T) {
    if (t.deleted || t.type !== 'income') continue;
    let used = 0;
    for (const l of t.reimburses || []) {
      const e = byId.get(l.id); if (!e || e.type !== 'expense') continue;   // purchase deleted → counts as income again
      const v = round2(+l.amount || 0); if (!(v > 0)) continue;
      got[e.id] = round2((got[e.id] || 0) + v); used += v; (from[e.id] = from[e.id] || []).push({ t, amount: v });
    }
    if (t.offsetCategoryId) used = +t.amount;
    if (used) linked[t.id] = round2(Math.min(used, +t.amount));
  }
  for (const id in got) got[id] = Math.min(got[id], +byId.get(id).amount);   // never below zero
  return (rxCache = { arr: T, len: T.length, ver, v: { got, linked, from } }).v;
}
// What a transaction counts for in income/expense reports.
export function netAmount(s, t) {
  if (!s || t.projected) return +t.amount;
  const { got, linked } = reimbIndex(s);
  if (t.type === 'expense') return round2(+t.amount - (got[t.id] || 0));
  if (t.type === 'income') return round2(+t.amount - (linked[t.id] || 0));
  return +t.amount;
}
export const netFactor = (s, t) => (+t.amount ? netAmount(s, t) / +t.amount : 1);
export const reimbursedOf = (s, id) => reimbIndex(s).got[id] || 0;
export const reimbursementsFor = (s, id) => reimbIndex(s).from[id] || [];
// "Someone owes me": what is still to come back on a purchase.
export function owedLeft(s, t) {
  if (!t.owed || t.type !== 'expense' || t.deleted) return 0;
  return round2(Math.max(0, Math.min(+t.owed.amount || 0, +t.amount) - reimbursedOf(s, t.id)));
}
export const owedList = s => live(s, 'transactions').filter(t => owedLeft(s, t) > 0.004).sort((a, b) => a.date.localeCompare(b.date));
// Purchases an incoming amount could be paying back: last N months, still with something left to pay back.
// Best matches first — same amount (or what's still owed), same person/store in the note, most recent.
const words = x => new Set(String(x || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2));
export function refundCandidates(s, inc, { months = s.settings?.refundMonths || 6, query = '' } = {}) {
  const amt = +inc.amount || 0, d = inc.date || todayStr(), from = addMonths(d, -months);
  const mine = Object.fromEntries((inc.reimburses || []).map(l => [l.id, +l.amount || 0]));
  const iw = words(inc.note), q = query.trim().toLowerCase();
  const out = [];
  for (const t of live(s, 'transactions')) {
    if (t.type !== 'expense' || t.date < from || t.date > d) continue;
    const left = round2(+t.amount - reimbursedOf(s, t.id) + (mine[t.id] || 0));
    if (left <= 0.004 && !mine[t.id]) continue;
    if (q && !`${t.note || ''} ${catLabel(s, t.categoryId)} ${t.amount} ${t.owed?.who || ''}`.toLowerCase().includes(q)) continue;
    const owe = t.owed ? Math.min(+t.owed.amount, +t.amount) - reimbursedOf(s, t.id) + (mine[t.id] || 0) : 0;
    let score = 0;
    if (amt && Math.abs(left - amt) < 0.01) score += 50; else if (amt && Math.abs(+t.amount - amt) < 0.01) score += 40;
    if (owe > 0 && Math.abs(owe - amt) < 0.01) score += 60; else if (owe > 0) score += 25;
    const tw = words(`${t.note} ${t.owed?.who || ''}`); for (const w of iw) if (tw.has(w)) score += 15;
    if (amt && left >= amt) score += 5;
    score -= (Date.parse(d) - Date.parse(t.date)) / 864e5 / 30;   // a little less per month back
    out.push({ t, left, owe: round2(Math.max(0, owe)), score, exact: Math.abs(left - amt) < 0.01 || (owe > 0 && Math.abs(owe - amt) < 0.01) });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------- reporting ----------
// With the state passed in, amounts are net of refunds/reimbursements (see above).
export function sumIE(txns, s) {
  let inc = 0, exp = 0;
  for (const t of txns) {
    const v = s ? netAmount(s, t) : +t.amount;
    if (t.type === 'income') { inc += v; if (s && t.offsetCategoryId && !t.projected) exp -= +t.amount; }
    else if (t.type === 'expense' || t.type === 'mortgage') exp += v;
  }
  return { inc: round2(inc), exp: round2(exp) };
}
export function categoryTotals(s, from, to, type, today = todayStr()) {
  const end = to < today ? to : today;
  const { map } = mortgageSplits(s, today);
  const leaf = {}; const add = (id, a) => { const k = id || 'none'; leaf[k] = round2((leaf[k] || 0) + a); };
  for (const t of live(s, 'transactions')) {
    if (t.date < from || t.date > end) continue;
    const f = t.type === type ? netFactor(s, t) : 1;
    if (t.type === type && t.splits?.length) t.splits.forEach(x => add(x.categoryId, round2(+x.amount * f)));   // one bill, several categories
    else if (t.type === type) { const v = netAmount(s, t); if (v > 0.004 || type === 'expense') add(t.categoryId, v); }
    else if (type === 'expense' && t.type === 'income' && t.offsetCategoryId) add(t.offsetCategoryId, -t.amount);
    else if (type === 'expense' && t.type === 'mortgage') {
      const m = get(s, 'mortgages', t.mortgageId); const sp = map[t.id];
      if (m && sp) { add(m.interestCategoryId || m.categoryId, sp.interest); add(m.principalCategoryId || m.categoryId, sp.principal); }
      else add(m?.categoryId, +t.amount);
    }
  }
  for (const k in leaf) if (Math.abs(leaf[k]) < 0.005) delete leaf[k];
  const top = {};
  for (const id in leaf) { const tid = topCatId(s, id) || id; top[tid] = round2((top[tid] || 0) + leaf[id]); }
  return { leaf, top };
}

// ---------- duplicate clean-up ----------
// Merges categories with the same name/type/parent, groups with the same name/kind, and drops unused copies of
// accounts with the same name in the same group. Everything pointing at a removed copy is moved to the kept one.
const normName = n => String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
function editDist(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
export function dedupe(s) {
  const now = Date.now(), changed = new Set(), out = { categories: 0, groups: 0, accounts: 0 };
  const touch = (c, r) => { r.updatedAt = now; changed.add(c); };
  const used = {};
  for (const t of live(s, 'transactions')) {
    [t.categoryId, ...(t.splits || []).map(x => x.categoryId)].forEach(id => id && (used[id] = (used[id] || 0) + 1));
    [t.accountId, t.toAccountId].forEach(id => id && (used[id] = (used[id] || 0) + 1));
  }
  live(s, 'recurring').forEach(r => [r.template?.categoryId, r.template?.accountId, r.template?.toAccountId].forEach(id => id && (used[id] = (used[id] || 0) + 1)));
  live(s, 'accounts').forEach(a => a.groupId && (used[a.groupId] = (used[a.groupId] || 0) + 1));
  const pick = list => [...list].sort((a, b) => (used[b.id] || 0) - (used[a.id] || 0) || (a.id.startsWith('def_') ? 1 : 0) - (b.id.startsWith('def_') ? 1 : 0) || (a.updatedAt || 0) - (b.updatedAt || 0))[0];
  const remap = {};
  // groups
  const gByKey = new Map();
  live(s, 'groups').forEach(g => { const k = g.kind + '|' + normName(g.name); (gByKey.get(k) || gByKey.set(k, []).get(k)).push(g); });
  for (const list of gByKey.values()) if (list.length > 1) {
    const keep = pick(list);
    for (const g of list) if (g !== keep) { remap[g.id] = keep.id; g.deleted = true; touch('groups', g); out.groups++; }
  }
  live(s, 'accounts').forEach(a => { if (remap[a.groupId]) { a.groupId = remap[a.groupId]; touch('accounts', a); } });
  // accounts: only remove copies nothing uses
  const aByKey = new Map();
  live(s, 'accounts').forEach(a => { const k = a.groupId + '|' + normName(a.name); (aByKey.get(k) || aByKey.set(k, []).get(k)).push(a); });
  for (const list of aByKey.values()) if (list.length > 1) {
    const keep = pick(list);
    for (const a of list) if (a !== keep && !used[a.id] && !(+a.opening) && !live(s, 'mortgages').some(m => m.accountId === a.id)) {
      Object.assign(keep, keepHistory('accounts', keep, a)); touch('accounts', keep);   // never lose statement history with the copy
      a.deleted = true; touch('accounts', a); out.accounts++;
    }
  }
  // categories: top level first, then subcategories under their (kept) parent
  for (const level of ['top', 'sub']) {
    const cByKey = new Map();
    live(s, 'categories').filter(c => (level === 'top') === !c.parentId).forEach(c => {
      const parent = c.parentId ? (remap[c.parentId] || c.parentId) : '';
      const k = c.type + '|' + parent + '|' + normName(c.name); (cByKey.get(k) || cByKey.set(k, []).get(k)).push(c);
    });
    for (const list of cByKey.values()) if (list.length > 1) {
      const keep = pick(list);
      for (const c of list) if (c !== keep) {
        remap[c.id] = keep.id;
        ['emoji', 'budget', 'defaultTag'].forEach(f => { if (!keep[f] && c[f]) { keep[f] = c[f]; touch('categories', keep); } });
        c.deleted = true; touch('categories', c); out.categories++;
      }
    }
    live(s, 'categories').forEach(c => { if (c.parentId && remap[c.parentId]) { c.parentId = remap[c.parentId]; touch('categories', c); } });
    // Near-duplicates ("Child care benefit" vs "Child care benifit"): only an UNUSED copy is folded into the used one.
    const lvl = live(s, 'categories').filter(c => (level === 'top') === !c.parentId);
    for (const c of lvl) {
      if (c.deleted || used[c.id] || live(s, 'categories').some(x => x.parentId === c.id && used[x.id])) continue;
      const a = normName(c.name); if (a.length < 5) continue;
      const twin = lvl.find(x => x !== c && !x.deleted && x.type === c.type && (x.parentId || '') === (c.parentId || '') && used[x.id] && editDist(a, normName(x.name)) <= 2);
      if (twin) { remap[c.id] = twin.id; c.deleted = true; touch('categories', c); out.categories++; }
    }
    live(s, 'categories').forEach(c => { if (c.parentId && remap[c.parentId]) { c.parentId = remap[c.parentId]; touch('categories', c); } });
  }
  if (!Object.keys(remap).length && !out.accounts) return out;
  const fix = id => remap[id] || id;
  for (const t of live(s, 'transactions')) {
    let ch = false;
    if (t.categoryId && remap[t.categoryId]) { t.categoryId = fix(t.categoryId); ch = true; }
    (t.splits || []).forEach(x => { if (remap[x.categoryId]) { x.categoryId = fix(x.categoryId); ch = true; } });
    if (ch) touch('transactions', t);
  }
  live(s, 'recurring').forEach(r => { if (r.template?.categoryId && remap[r.template.categoryId]) { r.template.categoryId = fix(r.template.categoryId); touch('recurring', r); } });
  live(s, 'rules').forEach(r => { if (r.categoryId && remap[r.categoryId]) { r.categoryId = fix(r.categoryId); touch('rules', r); } });
  live(s, 'mortgages').forEach(m => ['categoryId', 'interestCategoryId', 'principalCategoryId'].forEach(f => { if (m[f] && remap[m[f]]) { m[f] = fix(m[f]); touch('mortgages', m); } }));
  return out;
}

// ---------- sync merge (last-writer-wins per record, tombstones for deletes) ----------
// History that only ever grows (card statements, plans, lender checkpoints…) is combined from both copies,
// so a newer edit elsewhere on the record can never wipe it.
const byKey = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); m.set(k, { ...(m.get(k) || {}), ...x }); } return [...m.values()]; };
const unionList = (x, y, key) => (x?.length || y?.length) ? byKey([...(y || []), ...(x || [])], key) : x;
// Card statements: a real statement (imported or typed) replaces the app's own estimated one ("auto")
// for the same cycle — anything within 6 days of it. Keeps the newest 24.
const dayNo = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
export function tidyCycles(list) {
  if (!list?.length) return list;
  const real = list.filter(c => !c.auto);
  const auto = list.filter(c => c.auto && !real.some(r => Math.abs(dayNo(r.statementDate) - dayNo(c.statementDate)) <= 6))
    .sort((p, q) => q.statementDate.localeCompare(p.statementDate))
    .filter((c, i, arr) => !arr.slice(0, i).some(o => Math.abs(dayNo(o.statementDate) - dayNo(c.statementDate)) <= 6));
  return [...real, ...auto].sort((p, q) => p.statementDate.localeCompare(q.statementDate)).slice(-24);
}
function keepHistory(c, win, lose) {
  if (!lose || win.deleted) return win;
  const r = { ...win };
  if (c === 'accounts') {
    r.cycles = unionList(win.cycles, lose.cycles, x => x.statementDate);
    if (r.cycles) r.cycles = tidyCycles(r.cycles);
    r.plans = unionList(win.plans, lose.plans, x => `${x.start}|${x.original}`);
    for (const f of ['importSigs', 'statementLabels']) if (win[f] || lose[f]) r[f] = [...new Set([...(win[f] || []), ...(lose[f] || [])])];
    if (lose.numbers && !win.numbers) r.numbers = lose.numbers;
    for (const f of ['statementDay', 'dueDays']) if (r[f] == null && lose[f] != null) r[f] = lose[f];
  }
  if (c === 'mortgages') {
    r.checkpoints = unionList(win.checkpoints, lose.checkpoints, x => x.date);
    if (r.checkpoints) r.checkpoints.sort((p, q) => p.date.localeCompare(q.date));
    r.rateChanges = unionList(win.rateChanges, lose.rateChanges, x => x.date);
    if (lose.annual) r.annual = { ...lose.annual, ...(win.annual || {}) };
    if (!win.schedule?.length && lose.schedule?.length) r.schedule = lose.schedule;
  }
  for (const k of Object.keys(r)) if (r[k] === undefined) delete r[k];
  return r;
}
export function merge(a, b) {
  const out = { schema: 1 };
  for (const c of COLLECTIONS) {
    const map = new Map();
    for (const r of [...(a[c] || []), ...(b[c] || [])]) {
      const e = map.get(r.id);
      if (!e) { map.set(r.id, r); continue; }
      const [win, lose] = (r.updatedAt || 0) > (e.updatedAt || 0) ? [r, e] : [e, r];
      const m = keepHistory(c, win, lose);
      if (c === 'recurring' && lose.materializedThrough > (m.materializedThrough || '')) m.materializedThrough = lose.materializedThrough;
      map.set(r.id, m);
    }
    out[c] = [...map.values()];
  }
  out.settings = (a.settings?.updatedAt || 0) >= (b.settings?.updatedAt || 0) ? a.settings : b.settings;
  if (a.statcan || b.statcan) out.statcan = (a.statcan?.fetchedAt || 0) >= (b.statcan?.fetchedAt || 0) ? a.statcan : b.statcan;   // government food prices, newest copy
  return out;
}

// ---------- possible duplicates ----------
// Transactions that look like the same purchase as rec: same account, type and amount within 7 days
// (or up to 30 days when the names look alike). Used when you add one by hand and by Ask MoneyBook.
const nameKey = x => String(x || '').toLowerCase().replace(/[^a-z]/g, '');
export const namesAlike = (a, b) => { const x = nameKey(a), y = nameKey(b); return x.length >= 4 && y.length >= 4 && (x.includes(y.slice(0, 5)) || y.includes(x.slice(0, 5))); };
export function lookAlikes(s, rec, { days = 7 } = {}) {
  if (!rec?.date || !(+rec.amount > 0)) return [];
  const d0 = parseYmd(rec.date);
  return live(s, 'transactions').filter(t => {
    if (t.id === rec.id || t.type !== rec.type || t.accountId !== rec.accountId || (t.toAccountId || '') !== (rec.toAccountId || '')) return false;
    if (Math.abs(+t.amount - +rec.amount) > 0.005) return false;
    const dd = Math.abs(parseYmd(t.date) - d0) / 864e5, alike = namesAlike(t.note, rec.note);
    if (rec.recurringId && t.recurringId === rec.recurringId) return false;
    return dd <= days || (alike && dd <= 30);
  }).sort((a, b) => Math.abs(parseYmd(a.date) - d0) - Math.abs(parseYmd(b.date) - d0));
}
