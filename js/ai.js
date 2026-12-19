// Optional AI help through Claude (Anthropic API), using YOUR API key, stored only on this device.
// Requests go straight from this device to Anthropic: no MoneyBook server. Off until a key is added.
// Every answer with numbers is worked out by the app's own functions (tools), not guessed by the AI.
import * as M from './model.js';
import * as X from './insights.js';
import * as PB from './prices.js';

export const MODEL = 'claude-haiku-5-5';
const PRICE = { in: 0.10 / 1e6, out: 0.50 / 1e6 };   // USD per token (Haiku 5.5, prompts up to 100K)

let L = null, saveLocal = () => {};
export function init(local, save) { L = local; saveLocal = save; }
export const enabled = () => !!L?.aiKey;

function track(usage) {
  if (!usage || !L) return;
  const m = new Date().toISOString().slice(0, 7);
  if (!L.aiUsage || L.aiUsage.month !== m) L.aiUsage = { month: m, calls: 0, in: 0, out: 0, cost: 0 };
  const i = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0), o = usage.output_tokens || 0;
  L.aiUsage.calls++; L.aiUsage.in += i; L.aiUsage.out += o; L.aiUsage.cost += i * PRICE.in + o * PRICE.out;
  saveLocal();
}

async function call(body, key = L?.aiKey) {
  if (!key) throw new Error('Add your Claude API key in More › AI assistant first.');
  let r;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: MODEL, max_tokens: 2048, ...body }),
    });
  } catch { throw new Error('No connection to Claude — check your internet.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j?.error?.message || r.statusText;
    if (r.status === 401) throw new Error('Claude rejected the API key — check it in More › AI assistant.');
    if (r.status === 429) throw new Error('Claude is busy or your spending limit was reached — try again shortly.');
    if (/credit balance/i.test(msg)) throw new Error('Your Claude account is out of credit — add credit at console.anthropic.com.');
    throw new Error('Claude: ' + msg);
  }
  track(j.usage);
  return j;
}
export async function testKey(key) { await call({ max_tokens: 16, messages: [{ role: 'user', content: 'Reply with OK.' }] }, key); return true; }

// ---------- helpers: what the AI may know about your setup (names only) ----------
const catList = S => M.live(S, 'categories').filter(c => !c.hidden).map(c => {
  const p = c.parentId ? M.get(S, 'categories', c.parentId) : null;
  return { id: c.id, type: c.type, name: p ? `${p.name} › ${c.name}` : c.name };
});
const accList = S => M.live(S, 'accounts').filter(a => !a.hidden).map(a => ({ id: a.id, name: a.name, kind: M.get(S, 'groups', a.groupId)?.kind || '', last4: [...new Set([a.numbers, a.cardLast4].filter(Boolean).join(',').split(/[,;\s]+/).map(n => n.replace(/\D/g, '').slice(-4)).filter(n => n.length === 4))] }));

const jpeg = c => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.88).split(',')[1] } });
// A photo as one image — or, for a long receipt, top and bottom halves (overlapping) so the print stays legible.
async function imageParts(file) {
  const img = await createImageBitmap(file), tall = img.height / img.width > 1.9;
  const pieces = tall ? [[0, 0.55], [0.45, 1]] : [[0, 1]];
  return pieces.map(([a, b]) => {
    const sy = Math.round(img.height * a), sh = Math.round(img.height * (b - a));
    const scale = Math.min(1, 1568 / Math.max(img.width, sh));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(sh * scale);
    c.getContext('2d').drawImage(img, 0, sy, img.width, sh, 0, 0, c.width, c.height);
    return jpeg(c);
  });
}
// A PDF goes to Claude as the document itself, so it sees the real layout (not OCR'd text).
async function pdfPart(file) {
  const buf = new Uint8Array(await file.arrayBuffer()); let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: btoa(bin) } };
}

// ---------- receipts ----------
const RECEIPT_TOOL = {
  name: 'record_receipt',
  description: 'Record everything read from the receipt.',
  input_schema: {
    type: 'object',
    properties: {
      store: { type: 'string', description: 'Store name, short and clean, e.g. "Costco", "Food Basics"' },
      date: { type: 'string', description: 'Purchase date YYYY-MM-DD, empty if not printed' },
      subtotal: { type: 'number' }, tax: { type: 'number', description: 'Total sales tax (HST/GST/PST), 0 if none' },
      total: { type: 'number', description: 'Amount actually paid' },
      card_last4: { type: 'string', description: 'Last 4 digits of the payment card if printed, else empty' },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            desc: { type: 'string', description: 'Item name, readable (expand obvious abbreviations, e.g. "KS PAPER TWL" → "Kirkland paper towels")' },
            price: { type: 'number', description: 'The price printed on the item\'s own line, before any discount line that goes with it' },
            amount: { type: 'number', description: 'What was actually paid for this item AFTER any discount on it (price minus discount)' },
            discount: { type: 'number', description: 'Discount taken off this item, 0 if none. Costco prints coupons as their own minus line after the item: "0000406041 /8372900 5.00-" (coupon / item number) or "0000406385 /MULTIPLE 4.00-" (the item above it, or the item number it names). Every such line is a discount on its item. If the receipt prints the already-discounted price with a "saving/you saved" note, the amount is that printed price and discount is 0.' },
            categoryId: { type: 'string', description: 'Best matching expense category id from the list' },
            food: { type: 'boolean', description: 'true for food and grocery items (produce, meat, dairy, bakery, pantry, drinks, frozen); false for everything else (household, toiletries, clothes, deposits, bags, gift cards)' },
            name: { type: 'string', description: 'Food only: generic product name without brand, store codes or sizes, so the same product matches across stores and visits — e.g. "Bananas", "Milk 2%", "Eggs, large", "Chicken thighs, boneless", "Bread, whole wheat", "Basmati rice"' },
            qty: { type: 'number', description: 'Food only: total quantity bought, in "unit". Weighed: the weight (0.455). Package with printed size: size × count (2 × 4 L milk → 8). Eggs: number of eggs (1 dozen → 12). Unknown size: the count of packages.' },
            unit: { type: 'string', enum: ['kg', 'g', 'lb', 'L', 'ml', 'each'], description: 'Food only: unit of qty. Use "each" only for counted items (eggs, avocados, a head of lettuce) or when the size is not printed.' },
            group: { type: 'string', enum: ['fruit', 'veg', 'meat', 'fish', 'dairy', 'bakery', 'pantry', 'drinks', 'frozen'], description: 'Food only: fruit/veg = fresh produce; dairy includes eggs; bakery includes cereal, pasta, rice, flour; pantry = everything else shelf-stable' },
            statcan: { type: 'string', description: 'Food only: the exact name from the Statistics Canada product list when it is the same kind of product (size may differ), else empty' },
          },
          required: ['desc', 'price', 'amount', 'categoryId', 'food'],
        },
      },
    },
    required: ['store', 'total', 'tax', 'items'],
  },
};
export async function readReceipt(S, { file, pdf, text }) {
  const cats = catList(S).filter(c => c.type === 'expense');
  PB.useStatCan(S); const sc = PB.productNames();
  const learned = (S.rules || []).filter(r => r.kind === 'item' && r.categoryId).slice(-60).map(r => `${r.merchant || r.key} → ${r.categoryId}`);
  const content = [];
  if (file) content.push(...await imageParts(file));
  if (pdf) content.push(await pdfPart(pdf));
  content.push({ type: 'text', text:
    `Read this ${pdf ? 'receipt (PDF)' : file ? (content.length > 1 ? 'receipt photo (top and bottom halves, overlapping — count each item once)' : 'receipt photo') : 'receipt text'} and call record_receipt.\n` +
    `Some receipts print each price slightly above or below its item name (curled paper, angled photo): pair prices with items by the receipt's order, and check the items add up to the subtotal.\n` +
    `Rules: every purchased item once; skip totals, payment, points, coupons-as-lines, addresses. Items (after discounts) must add up to the subtotal; tax + subtotal = total. ` +
    `Weighed items: the price on the weight line belongs to the item above. Pick each item's category from this list (id: name):\n` +
    cats.map(c => `${c.id}: ${c.name}`).join('\n') +
    (learned.length ? `\nThe owner's own past choices (item → category id), follow these:\n${learned.join('\n')}` : '') +
    `\nFor food items also give name, qty, unit and group (for the owner's price book), reading weights and sizes from the receipt line or the line under it.` +
    (sc.length ? `\nStatistics Canada product list (for "statcan"):\n${sc.join('\n')}` : '') +
    (text ? `\n\nReceipt text:\n${text.slice(0, 12000)}` : '') });
  const j = await call({ tools: [RECEIPT_TOOL], tool_choice: { type: 'tool', name: 'record_receipt' }, messages: [{ role: 'user', content }] });
  const r = j.content.find(b => b.type === 'tool_use')?.input;
  if (!r?.items) throw new Error('Claude could not read this receipt.');
  const ids = new Set(cats.map(c => c.id));
  const scSet = new Set(sc);
  r.items = r.items.filter(i => +i.amount || +i.price).map(i => ({ desc: i.desc, amount: M.round2(+i.amount || +i.price), ...(+i.price ? { price: M.round2(+i.price) } : {}), ...(+i.discount ? { discount: M.round2(+i.discount) } : {}), categoryId: ids.has(i.categoryId) ? i.categoryId : '', how: 'ai',
    ...(i.food && i.name ? { pb: { name: String(i.name).trim(), qty: +i.qty || 1, unit: i.unit || 'each', group: PB.GROUPS[i.group] ? i.group : 'pantry', ...(scSet.has(i.statcan) ? { statcan: i.statcan } : {}) } } : {}) }));
  return r;
}

// ---------- Price book: tidy item lists saved before it existed (text only, no photo) ----------
const TIDY_TOOL = {
  name: 'price_book_items',
  description: 'For each receipt line, say whether it is food and give its price-book fields.',
  input_schema: { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: {
    i: { type: 'integer', description: 'Index of the line as given' }, food: { type: 'boolean' },
    name: RECEIPT_TOOL.input_schema.properties.items.items.properties.name, qty: RECEIPT_TOOL.input_schema.properties.items.items.properties.qty,
    unit: RECEIPT_TOOL.input_schema.properties.items.items.properties.unit, group: RECEIPT_TOOL.input_schema.properties.items.items.properties.group,
    statcan: RECEIPT_TOOL.input_schema.properties.items.items.properties.statcan,
  }, required: ['i', 'food'] } } }, required: ['items'] },
};
export async function tidyItems(lines) {   // lines: [{ desc, amount, store }]
  const sc = PB.productNames(), scSet = new Set(sc);
  const j = await call({ max_tokens: 4000, tools: [TIDY_TOOL], tool_choice: { type: 'tool', name: 'price_book_items' }, messages: [{ role: 'user', content:
    `These are lines from the owner's grocery receipts (index | store | line | paid). Sizes are often missing; when no size is in the text, use qty = 1 and unit "each" ` +
    `unless the product is normally sold by weight and the paid amount makes the weight obvious (then still use "each" — never guess a weight).\n` +
    lines.map((l, i) => `${i} | ${l.store || ''} | ${l.desc} | ${(+l.amount).toFixed(2)}`).join('\n') +
    (sc.length ? `\n\nStatistics Canada product list (for "statcan"):\n${sc.join('\n')}` : '') + `\n\nCall price_book_items with one entry per line.` }] });
  const out = j.content.find(b => b.type === 'tool_use')?.input?.items || [];
  return out.map(x => ({ i: x.i, pb: x.food && x.name ? { name: String(x.name).trim(), qty: +x.qty || 1, unit: x.unit || 'each', group: PB.GROUPS[x.group] ? x.group : 'pantry', ...(scSet.has(x.statcan) ? { statcan: x.statcan } : {}) } : null }));
}

// ---------- "type it": a sentence becomes a transaction ----------
const ENTRY_TOOL = {
  name: 'fill_transaction',
  description: 'Fill in the transaction form from what the user wrote.',
  input_schema: {
    type: 'object',
    properties: {
      type: { type: 'string', enum: ['expense', 'income', 'transfer'] },
      amount: { type: 'number' }, date: { type: 'string', description: 'YYYY-MM-DD' },
      accountId: { type: 'string', description: 'Account paid from (or received into) — id from the list' },
      toAccountId: { type: 'string', description: 'For transfers: destination account id' },
      categoryId: { type: 'string' }, note: { type: 'string', description: 'Payee / short note, e.g. "Costco"' },
      splits: { type: 'array', description: 'Only if the user split it across categories', items: { type: 'object', properties: { categoryId: { type: 'string' }, amount: { type: 'number' } }, required: ['categoryId', 'amount'] } },
    },
    required: ['type', 'amount'],
  },
};
export async function parseEntry(S, sentence) {
  const today = M.todayStr();
  const j = await call({
    tools: [ENTRY_TOOL], tool_choice: { type: 'tool', name: 'fill_transaction' },
    messages: [{ role: 'user', content: `Today is ${today} (${new Date().toLocaleDateString('en-CA', { weekday: 'long' })}). Accounts (id: name [kind, card endings]):\n` +
      accList(S).map(a => `${a.id}: ${a.name} [${a.kind}${a.last4.length ? ', ' + a.last4.join('/') : ''}]`).join('\n') +
      `\nCategories (id: type · name):\n` + catList(S).map(c => `${c.id}: ${c.type} · ${c.name}`).join('\n') +
      `\n\nThe user wrote: "${sentence}"\nCall fill_transaction. Use ids from the lists; leave a field out if unsure.` }],
  });
  return j.content.find(b => b.type === 'tool_use')?.input || null;
}

// ---------- Ask MoneyBook: questions answered from your own data ----------
const QA_TOOLS = [
  { name: 'spending_by_category', description: 'Totals per category for a date range. Top-level categories, or the subcategories of one category.',
    input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, type: { type: 'string', enum: ['expense', 'income'] }, parent: { type: 'string', description: 'Optional category name to break down into subcategories' } }, required: ['from', 'to'] } },
  { name: 'monthly_totals', description: 'Income, expenses and net for each of the last N months (including this month so far).',
    input_schema: { type: 'object', properties: { months: { type: 'integer' } }, required: ['months'] } },
  { name: 'search_transactions', description: 'Find transactions by text (payee/note/item), category, account and date range. Returns count, total and up to 40 rows.',
    input_schema: { type: 'object', properties: { text: { type: 'string' }, category: { type: 'string' }, account: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, type: { type: 'string', enum: ['expense', 'income', 'transfer'] } } } },
  { name: 'accounts', description: 'Current balances of all accounts, credit-card payable amounts and due dates.', input_schema: { type: 'object', properties: {} } },
  { name: 'budgets', description: 'Budget status for the current month.', input_schema: { type: 'object', properties: {} } },
  { name: 'upcoming', description: 'Scheduled (future) payments and income in the next N days.', input_schema: { type: 'object', properties: { days: { type: 'integer' } }, required: ['days'] } },
  { name: 'card_check', description: 'Check one credit card or bank account against its bank statements: for each recent statement, the balance the bank printed vs the balance MoneyBook has at that date (by posting date), payments since, what the app thinks is still payable, and possible duplicate entries (same amount within days). Use this for "why is my card overdue / why does the balance not match" questions.',
    input_schema: { type: 'object', properties: { account: { type: 'string', description: 'Account name, e.g. "CIBC"' } }, required: ['account'] } },
  { name: 'price_book', description: 'Grocery prices the owner paid (from receipts), per kg / L / each. With "item": that item by year and by month, cheapest store, and the Statistics Canada Ontario average where matched. Without "item": the owner\'s grocery price change for a year (items bought in both years, weighted by spend) vs official food inflation (CPI, food purchased from stores, Ontario), by group, and the items driving it.',
    input_schema: { type: 'object', properties: { item: { type: 'string', description: 'Item name, e.g. "milk", "bananas"' }, year: { type: 'integer' } } } },
  { name: 'mortgage', description: 'Mortgage details: balance owing, rate, payment and frequency, interest and principal paid per year (or one year), payoff date and interest remaining at the current pace, next payment, and the paying account.',
    input_schema: { type: 'object', properties: { year: { type: 'integer', description: 'Optional: just this year' } } } },
  { name: 'owed_and_refunds', description: 'Money people owe the owner (purchases marked "someone owes me": who, what, how much is left, reminder) and recent money back (refunds/reimbursements linked to purchases, and which purchase each paid back).',
    input_schema: { type: 'object', properties: { months: { type: 'integer', description: 'How far back for refunds (default 6)' } } } },
];
const catPath = (S, id) => { const c = M.get(S, 'categories', id); if (!c) return 'Uncategorized'; const p = c.parentId ? M.get(S, 'categories', c.parentId) : null; return p ? `${p.name} › ${c.name}` : c.name; };
export function runTool(S, name, a) {   // exported for tests
  const t0 = M.todayStr();
  if (name === 'spending_by_category') {
    const type = a.type || 'expense', { top, leaf: sub } = M.categoryTotals(S, a.from, a.to, type);
    if (a.parent) {
      const p = M.live(S, 'categories').find(c => !c.parentId && c.name.toLowerCase() === a.parent.toLowerCase());
      if (!p) return { error: 'No such category' };
      const kids = M.live(S, 'categories').filter(c => c.parentId === p.id);
      return { category: p.name, total: M.round2(top[p.id] || 0), subcategories: kids.map(k => ({ name: k.name, amount: M.round2(sub[k.id] || 0) })).filter(x => x.amount) };
    }
    return { from: a.from, to: a.to, type, categories: Object.entries(top).map(([id, v]) => ({ name: catPath(S, id), amount: M.round2(v) })).sort((x, y) => y.amount - x.amount) };
  }
  if (name === 'monthly_totals') {
    const n = Math.min(36, Math.max(1, a.months || 6)), out = [], d = new Date();
    for (let i = n - 1; i >= 0; i--) {
      const m = new Date(d.getFullYear(), d.getMonth() - i, 1), from = M.ymd(m), to = M.ymd(new Date(m.getFullYear(), m.getMonth() + 1, 0));
      const { inc, exp } = M.sumIE(M.live(S, 'transactions').filter(t => t.date >= from && t.date <= to && t.date <= t0), S);
      out.push({ month: from.slice(0, 7), income: M.round2(inc), expenses: M.round2(exp), net: M.round2(inc - exp) });
    }
    return out;
  }
  if (name === 'search_transactions') {
    const q = (a.text || '').toLowerCase(), cq = (a.category || '').toLowerCase(), aq = (a.account || '').toLowerCase();
    const rows = M.live(S, 'transactions').filter(t => t.date <= t0 && (!a.from || t.date >= a.from) && (!a.to || t.date <= a.to) && (!a.type || t.type === a.type)
      && (!q || [t.note, t.memo, ...(t.items || []).map(i => i.desc)].join(' ').toLowerCase().includes(q))
      && (!cq || [t.categoryId, ...(t.splits || []).map(s => s.categoryId)].some(id => catPath(S, id).toLowerCase().includes(cq)))
      && (!aq || [t.accountId, t.toAccountId].some(id => (M.accName(S, id) || '').toLowerCase().includes(aq))))
      .sort((x, y) => y.date.localeCompare(x.date));
    return { count: rows.length, total: M.round2(rows.reduce((s, t) => s + (+t.amount || 0), 0)),
      rows: rows.slice(0, 40).map(t => ({ date: t.date, type: t.type, amount: +t.amount, payee: t.note || '', category: t.type === 'transfer' ? 'Transfer' : catPath(S, t.categoryId), account: M.accName(S, t.accountId) })) };
  }
  if (name === 'accounts') {
    const bal = M.balances(S, t0), cards = Object.fromEntries(X.cardStatuses(S).map(c => [c.account.id, c]));
    return M.live(S, 'accounts').filter(x => !x.hidden).map(x => ({ name: x.name, group: M.get(S, 'groups', x.groupId)?.name, balance: M.round2(bal[x.id] || 0),
      ...(cards[x.id] ? { payable: cards[x.id].remaining, due: cards[x.id].dueDate, status: cards[x.id].status } : {}) }));
  }
  if (name === 'budgets') {
    const d = new Date(), from = M.ymd(new Date(d.getFullYear(), d.getMonth(), 1)), to = M.ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    return X.budgetStatus(S, from, to).map(b => ({ category: b.category.name, budget: b.budget, spent: b.spent, left: b.left, status: b.status }));
  }
  if (name === 'upcoming') {
    return M.projected(S, t0, M.addDays(t0, Math.min(120, a.days || 30))).map(t => ({ date: t.date, type: t.type, amount: +t.amount, payee: t.note || '', account: M.accName(S, t.accountId) }));
  }
  if (name === 'card_check') {
    const q = (a.account || '').toLowerCase();
    const acc = M.live(S, 'accounts').find(x => x.name.toLowerCase() === q) || M.live(S, 'accounts').find(x => x.name.toLowerCase().includes(q));
    if (!acc) return { error: 'No such account', accounts: M.live(S, 'accounts').map(x => x.name) };
    const card = X.accountKind(S, acc.id) === 'card', sign = v => M.round2(card ? -v : v);
    const touches = t => t.accountId === acc.id || t.toAccountId === acc.id;
    const tx = M.live(S, 'transactions').filter(t => touches(t) && t.date <= t0 && t.date >= M.addDays(t0, -120));
    const cycles = (acc.cycles || []).filter(c => c.statementDate && c.statementDate >= M.addDays(t0, -100)).sort((x, y) => x.statementDate.localeCompare(y.statementDate));
    const statements = cycles.map(c => {
      const appBal = sign(M.balances(S, c.statementDate)[acc.id] || 0), bank = c.newBalance ?? c.balanceDue;
      return { statementDate: c.statementDate, due: c.dueDate, bankStatementBalance: bank ?? null, appBalanceAtStatementDate: appBal,
        difference: bank == null ? null : M.round2(appBal - bank), estimatedOnly: !!c.auto };
    });
    const dups = []; const seen = new Set();
    for (const t of tx) { if (seen.has(t.id) || t.type === 'transfer') continue;
      const tw = M.lookAlikes(S, t).filter(x => touches(x)); if (!tw.length) continue;
      [t, ...tw].forEach(x => seen.add(x.id));
      dups.push([t, ...tw].map(x => ({ date: x.date, postedOnStatement: x.posted?.[acc.id] || null, amount: +x.amount, payee: x.note || '', category: catPath(S, x.categoryId), source: x.imported ? 'statement import' : 'entered by hand', split: !!x.splits?.length }))); }
    const st = X.cardStatuses(S).find(c => c.account.id === acc.id);
    return { account: acc.name, kind: card ? 'credit card' : 'account', balanceNow: sign(M.balances(S, t0)[acc.id] || 0), statements,
      appPayable: st ? { remaining: st.remaining, due: st.dueDate, status: st.status } : null,
      paymentsLast60Days: tx.filter(t => t.date >= M.addDays(t0, -60) && ((t.type === 'transfer' && t.toAccountId === acc.id) || (t.type === 'income' && t.accountId === acc.id))).map(t => ({ date: t.date, amount: +t.amount, from: M.accName(S, t.accountId) })),
      possibleDuplicates: dups,
      note: 'difference > 0 means MoneyBook has more owing than the bank printed (often a duplicate or a purchase that posted after the statement date).' };
  }
  if (name === 'price_book') {
    PB.useStatCan(S);
    const its = PB.items(S), y = +a.year || +t0.slice(0, 4);
    if (!its.length) return { error: 'The price book is empty — it fills from grocery receipts read by the AI.' };
    if (a.item) {
      const q = a.item.toLowerCase(), hits = its.filter(i => i.name.toLowerCase().includes(q) || i.key.includes(q));
      if (!hits.length) return { error: 'No such item', items: its.map(i => i.name).slice(0, 80) };
      return hits.slice(0, 5).map(i => {
        const unit = i.unit === 'each' ? 'each' : 'per ' + i.unit, gov = i.statcan ? PB.govPrices(i.statcan, i.unit) : null;
        const cheapest = i.rows.reduce((m, r) => (r.unitPrice < m.unitPrice ? r : m));
        return { item: i.name, unit, purchases: i.rows.length,
          byYear: PB.byPeriod(i.rows, 4).map(r => ({ year: r.k, average: M.round2(r.avg), low: M.round2(r.min), high: M.round2(r.max), purchases: r.n })),
          byMonth: PB.byPeriod(i.rows, 7).slice(-12).map(r => ({ month: r.k, average: M.round2(r.avg), purchases: r.n, stores: r.stores, ontarioAverage: gov?.by[r.k] != null ? M.round2(gov.by[r.k]) : null })),
          last: { date: i.last.date, store: i.last.store, price: i.last.unitPrice }, cheapest: { date: cheapest.date, store: cheapest.store, price: cheapest.unitPrice },
          statCanProduct: gov ? `${gov.name} (${gov.geo})` : null };
      });
    }
    const lm = PB.latestMonth(), lastM = Math.min(y === +t0.slice(0, 4) ? +t0.slice(5, 7) : 12, lm && +lm.slice(0, 4) === y ? +lm.slice(5, 7) : 12);
    const months = Array.from({ length: lastM }, (_, i) => i + 1), mine = PB.basketChange(S, y, { months }), gov = PB.cpiChange(PB.ALL_FOOD_CPI, y, months);
    const pct = v => (v == null ? null : Math.round(v * 10) / 10);
    return { year: y, comparing: lastM === 12 ? `${y} vs ${y - 1}` : `Jan–month ${lastM} of ${y} vs the same months of ${y - 1}`,
      yourChangePercent: pct(mine.change), itemsInBothYears: mine.items.length, officialFoodInflationPercent: pct(gov?.change), officialSource: gov ? `Statistics Canada CPI, food purchased from stores, ${gov.geo}` : 'government data not downloaded yet',
      byGroup: Object.entries(PB.GROUPS).map(([k, g]) => ({ group: g.label, you: pct(PB.basketChange(S, y, { group: k, months }).change), official: pct(PB.cpiChange(g.cpi, y, months)?.change) })).filter(x => x.you != null || x.official != null),
      biggestItems: mine.items.slice(0, 10).map(x => ({ item: x.it.name, changePercent: pct(x.ch), spentThisYear: M.round2(x.w) })), itemsTracked: its.length };
  }
  if (name === 'mortgage') {
    const ms = M.live(S, 'mortgages'); if (!ms.length) return { error: 'No mortgage set up' };
    return ms.map(m => {
      const Lg = M.mortgageLedger(S, m, t0), pays = Lg.rows.filter(r => !r.checkpoint), last = Lg.rows.length ? Lg.rows[Lg.rows.length - 1].date : m.startDate;
      const rec = M.live(S, 'recurring').find(r => r.template?.type === 'mortgage' && r.template.mortgageId === m.id && !r.paused);
      const first = (rec && M.nextDue(rec, t0, 1)[0]) || null, pr = M.project(m, Lg.balance, last, 0, t0, first);
      const years = {}; pays.forEach(r => { const k = r.date.slice(0, 4); const o = (years[k] = years[k] || { year: k, paid: 0, interest: 0, principal: 0, payments: 0 }); o.paid += r.payment; o.interest += r.interest; o.principal += r.principal; o.payments++; });
      const list = Object.values(years).map(o => ({ ...o, paid: M.round2(o.paid), interest: M.round2(o.interest), principal: M.round2(o.principal) })).filter(o => !a.year || +o.year === +a.year);
      return { name: m.name, lender: m.lender || null, balanceOwing: Lg.balance, ratePercent: M.rateOn(m, t0), compounding: m.compounding, frequency: m.frequency, payment: +m.payment,
        payingAccount: rec ? M.accName(S, rec.template.accountId) : null, nextPayment: pr.rows[0] ? { date: pr.rows[0].date, amount: pr.rows[0].payment } : null,
        payoffDate: pr.never ? 'never at this payment' : pr.payoffDate, interestRemaining: pr.never ? null : M.round2(pr.totalInterest), termEnds: m.termEnd || null,
        byYear: list, note: 'Interest/principal split is calculated from the recorded payments and rate; lender annual statements may differ slightly.' };
    });
  }
  if (name === 'owed_and_refunds') {
    const from = M.addDays(t0, -30 * Math.min(24, a.months || 6));
    const owed = M.owedList(S).map(t => ({ who: t.owed.who || '', purchase: t.note || catPath(S, t.categoryId), date: t.date, paid: +t.amount, owedTotal: +t.owed.amount, stillOwed: M.owedLeft(S, t), reminder: t.owed.remind || null }));
    const back = M.live(S, 'transactions').filter(t => t.type === 'income' && t.date >= from && (t.reimburses?.length || t.offsetCategoryId)).sort((x, y) => y.date.localeCompare(x.date)).map(t => ({
      date: t.date, amount: +t.amount, note: t.note || '', account: M.accName(S, t.accountId), countedAsIncome: M.netAmount(S, t),
      paysBack: (t.reimburses || []).map(l => { const e = M.get(S, 'transactions', l.id); return e ? { purchase: e.note || catPath(S, e.categoryId), date: e.date, purchaseAmount: +e.amount, amount: +l.amount, purchaseNowCounts: M.netAmount(S, e) } : null; }).filter(Boolean),
      ...(t.offsetCategoryId ? { lowersCategory: catPath(S, t.offsetCategoryId) } : {}) }));
    return { owedToYou: owed, totalStillOwed: M.round2(owed.reduce((x, o) => x + o.stillOwed, 0)), moneyBack: back, note: 'Money back linked to a purchase is not income; the purchase counts at its net cost in its own month.' };
  }
  return { error: 'unknown tool' };
}
export async function ask(S, question, history = []) {
  const system = `You are MoneyBook's assistant for the owner's personal finances (Ontario, Canada; amounts in CAD). Today is ${M.todayStr()}.
Always use the tools for numbers — never estimate or invent figures. Keep answers short and plain: lead with the answer, then a few supporting numbers. Use $ with two decimals.
If something can't be answered from the data, say what's missing. You give information, not financial, tax or legal advice.
Tools cover spending, transactions, balances and cards (including statement checks), budgets, upcoming payments, the grocery price book vs official inflation, the mortgage, and money owed / refunds.
Categories: ${catList(S).map(c => c.name).join('; ')}
Accounts: ${accList(S).map(a => a.name).join('; ')}`;
  const messages = [...history, { role: 'user', content: question }];
  for (let turn = 0; turn < 6; turn++) {
    const j = await call({ system, tools: QA_TOOLS, messages, max_tokens: 1200 });
    messages.push({ role: 'assistant', content: j.content });
    const uses = j.content.filter(b => b.type === 'tool_use');
    if (!uses.length || j.stop_reason !== 'tool_use') return { answer: j.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim(), messages };
    messages.push({ role: 'user', content: uses.map(u => { let out; try { out = runTool(S, u.name, u.input || {}); } catch (e) { out = { error: e.message }; } return { type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out).slice(0, 20000) }; }) });
  }
  return { answer: 'That took too many steps — try a more specific question.', messages };
}
