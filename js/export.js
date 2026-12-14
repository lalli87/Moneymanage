// Export transactions to CSV or Excel (.xlsx) so they can be lined up against a bank or card statement.
// One account (with statement-style signs, posting dates and a running balance) or every account.
// Built on the device; nothing leaves the phone except through the share sheet / download the user picks.
import * as M from './model.js';
import * as X from './insights.js';
import * as RC from './reconcile.js';

const owes = kind => kind === 'card' || kind === 'liability';

// Statement periods we know for an account: real (imported or typed) statement dates first, else the statement day.
export function statementPeriods(S, acc, count = 12) {
  const hist = [...new Set((acc.cycles || []).map(c => c.statementDate).filter(Boolean))].sort();
  const t0 = M.todayStr();
  let ends = hist.filter(d => d <= M.addDays(t0, 45));
  if (!ends.length && acc.statementDay) {
    const day = +acc.statementDay; let d = M.lastStatementDate(day, t0);
    for (let i = 0; i < count + 1; i++) { ends.unshift(d); d = M.lastStatementDate(day, M.addDays(d, -1)); }
  }
  const out = [];
  for (let i = ends.length - 1; i >= 1 && out.length < count; i--) {
    const to = ends[i], from = M.addDays(ends[i - 1], 1);
    const cyc = (acc.cycles || []).find(c => c.statementDate === to && !c.auto);
    const prevCyc = (acc.cycles || []).find(c => c.statementDate === ends[i - 1] && !c.auto);
    out.push({ from, to, stmtBalance: cyc ? (cyc.newBalance ?? cyc.balanceDue ?? null) : null, stmtPrev: prevCyc ? (prevCyc.newBalance ?? prevCyc.balanceDue ?? null) : null, real: !!cyc });
  }
  return out;
}

function catParts(S, id) {
  const c = M.get(S, 'categories', id); if (!c) return ['', ''];
  const p = c.parentId && M.get(S, 'categories', c.parentId);
  return p ? [p.name, c.name] : [c.name, ''];
}
const money = v => M.round2(v).toFixed(2);

function linkInfo(S, t) {
  const bits = [];
  if (t.type === 'expense') {
    for (const r of M.reimbursementsFor(S, t.id)) bits.push(`Refunded ${money(r.amount)} on ${r.t.date}${r.t.note ? ' (' + r.t.note + ')' : ''}`);
    if (t.owed) bits.push(`Owed by ${t.owed.who || '?'}: ${money(+t.owed.amount || 0)}`);
  }
  if (t.type === 'income') {
    for (const l of t.reimburses || []) { const e = M.get(S, 'transactions', l.id); if (e) bits.push(`Pays back ${money(+l.amount)} of ${e.date} ${e.note || ''}`.trim()); }
    if (t.offsetCategoryId) bits.push(`Lowers ${M.catLabel(S, t.offsetCategoryId).replace(/^\S+\s/, '')}`);
  }
  return bits.join('; ');
}

// Rows for one account. by: 'posted' (the day it hit the account, like the statement) or 'date' (purchase day).
function accountRows(S, acc, { from, to, by }) {
  const id = acc.id, t0 = M.todayStr(), kind = X.accountKind(S, id), card = owes(kind);
  const day = t => (by === 'posted' ? RC.effDate(t, id) : t.date);
  const list = M.live(S, 'transactions').filter(t => t.date <= t0 && RC.touchesAcc(t, id))
    .sort((a, b) => day(a).localeCompare(day(b)) || a.date.localeCompare(b.date) || (a.updatedAt || 0) - (b.updatedAt || 0));
  let bal = +acc.opening || 0; const rows = [];
  let opening = bal;
  for (const t of list) {
    const v = RC.signedFor(t, id); const d = day(t);
    if (d < from) { bal = M.round2(bal + v); opening = bal; continue; }
    if (d > to) break;
    bal = M.round2(bal + v);
    const stmtAmt = card ? -v : v;               // as the statement prints it: card charges +, payments −; bank deposits +
    const [cat, sub] = t.type === 'transfer' ? ['Transfer', ''] : t.splits?.length > 1 ? ['Split', ''] : catParts(S, t.categoryId);
    const other = t.type === 'transfer' ? (t.accountId === id ? 'To ' + M.accName(S, t.toAccountId) : 'From ' + M.accName(S, t.accountId)) : '';
    rows.push({
      t, account: acc.name, date: t.date, posted: t.posted?.[id] || '', desc: t.note || '', details: t.desc || '',
      type: t.type === 'transfer' ? (v > 0 ? 'Transfer in' : 'Transfer out') : t.type[0].toUpperCase() + t.type.slice(1),
      cat, sub, amount: M.round2(stmtAmt), out: v < 0 ? M.round2(-v) : null, in: v > 0 ? M.round2(v) : null,
      balance: M.round2(card ? -bal : bal), other,
      split: t.splits?.length > 1 ? t.splits.map(x => `${catParts(S, x.categoryId).filter(Boolean).join(' > ')} ${money(+x.amount)}`).join('; ') : '',
      checked: t.checked?.[id] || '', carry: t.carry?.[id] || '', link: linkInfo(S, t), source: t.imported ? 'Statement import' : 'Entered in app', flag: '',
    });
  }
  // Things worth a look when the statement doesn't match.
  for (const r of rows) {
    const f = [];
    const twin = rows.find(o => o !== r && o.t.type === r.t.type && Math.abs(o.amount - r.amount) < 0.005 &&
      Math.abs(M.parseYmd(o.date) - M.parseYmd(r.date)) / 864e5 <= 4 && (o.t.accountId === r.t.accountId));
    if (twin) f.push(`Possible duplicate (same amount ${twin.date})`);
    if (r.date > M.addDays(to, -4) && !r.posted && by === 'date') f.push('Near closing date: may be on next statement');
    if (by === 'posted' && r.date < from) f.push('Bought in an earlier period, posted in this one');
    if (by === 'date' && r.posted && (r.posted < from || r.posted > to)) f.push(`Posted ${r.posted}, outside this period`);
    if (r.carry) f.push('Marked for a later statement');
    r.flag = f.join('; ');
  }
  const closing = M.round2(card ? -bal : bal);
  const o = M.round2(card ? -opening : opening);
  return { acc, kind, card, rows, opening: o, closing };
}

const COLS = [
  ['Account', r => r.account, 'text', 20], ['Transaction date', r => r.date, 'date', 12], ['Posted date', r => r.posted || r.date, 'date', 12],
  ['Description', r => r.desc, 'text', 30], ['Details', r => r.details, 'text', 24], ['Type', r => r.type, 'text', 12],
  ['Category', r => r.cat, 'text', 18], ['Subcategory', r => r.sub, 'text', 18],
  ['Amount (as on statement)', r => r.amount, 'money', 14], ['Money out', r => r.out, 'money', 11], ['Money in', r => r.in, 'money', 11],
  ['Running balance', r => r.balance, 'money', 14], ['Transfer with', r => r.other, 'text', 20], ['Split', r => r.split, 'text', 30],
  ['Ticked on statement', r => r.checked, 'date', 12], ['Expected on later statement', r => r.carry, 'date', 12],
  ['Refund / link', r => r.link, 'text', 30], ['Source', r => r.source, 'text', 15], ['Check this', r => r.flag, 'text', 34],
];

// opts: { accountIds: [...] or null for all, from, to, by, period }
export function build(S, opts) {
  const accs = (opts.accountIds?.length ? opts.accountIds.map(id => M.get(S, 'accounts', id)) : M.live(S, 'accounts')).filter(Boolean);
  const parts = accs.map(a => accountRows(S, a, opts)).filter(p => p.rows.length || accs.length === 1);
  return { parts, opts };
}

export function toCsv(res) {
  const rows = [COLS.map(c => c[0])];
  for (const p of res.parts) for (const r of p.rows) rows.push(COLS.map(([, f, k]) => { const v = f(r); return v == null ? '' : k === 'money' ? money(v) : v; }));
  return '﻿' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
}

function summaryRows(res) {
  const { opts } = res, out = [];
  out.push(['MoneyBook export', '']);
  out.push(['Period', `${opts.from} to ${opts.to}`]);
  out.push(['Dates used', opts.by === 'posted' ? 'Posted date (as on the statement)' : 'Transaction (purchase) date']);
  out.push(['Made', M.todayStr()]);
  out.push(['', '']);
  out.push(['Account', 'Opening balance', 'Charges / money out', 'Payments / money in', 'Closing balance', 'Statement balance', 'Difference', 'Items', 'Statement opening', 'Opening difference']);
  for (const p of res.parts) {
    const per = opts.period && res.parts.length === 1 ? opts.period : null;
    const sb = per?.stmtBalance ?? null, sp = per?.stmtPrev ?? null;
    const out$ = M.round2(p.rows.reduce((a, r) => a + (r.out || 0), 0)), in$ = M.round2(p.rows.reduce((a, r) => a + (r.in || 0), 0));
    out.push([p.acc.name, p.opening, out$, in$, p.closing, sb, sb == null ? null : M.round2(p.closing - sb), p.rows.length, sp, sp == null ? null : M.round2(p.opening - sp)]);
  }
  out.push(['', '']);
  out.push(['Card amounts: purchases are positive and payments/credits negative, as on the statement. Balance = amount owing.', '']);
  if (opts.by === 'posted') out.push(['Opening + charges − payments = closing. If the statement balance differs, look at "Check this" and items with no posted date.', '']);
  return out;
}

export function toXlsx(res) {
  const sheets = [];
  sheets.push({ name: 'Summary', rows: summaryRows(res).map(r => r.map(v => (typeof v === 'number' ? { n: v, s: 3 } : v == null ? '' : v))), widths: [28, 18, 18, 18, 16, 16, 12, 8, 16, 16], header: 5 });
  const single = res.parts.length === 1;
  const cols = single ? COLS.filter(c => c[0] !== 'Account') : COLS;
  const body = [cols.map(c => ({ v: c[0], s: 1 }))];
  for (const p of res.parts) for (const r of p.rows) body.push(cols.map(([, f, k]) => {
    const v = f(r); if (v == null || v === '') return '';
    if (k === 'money') return { n: v, s: 3 };
    if (k === 'date') return { d: v, s: 2 };
    return String(v);
  }));
  sheets.push({ name: 'Transactions', rows: body, widths: cols.map(c => c[3]), freeze: true, filter: true });
  return zip(workbook(sheets));
}

// ---------- minimal .xlsx writer (inline strings, real dates and numbers) ----------
const xe = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const colName = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const serial = ymd => { const [y, m, d] = ymd.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5); };
function sheetXml(sh) {
  const rows = sh.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => {
    const ref = colName(ci) + (ri + 1);
    if (c === '' || c == null) return '';
    if (typeof c === 'object' && 'n' in c) return `<c r="${ref}" s="${c.s || 0}"><v>${c.n}</v></c>`;
    if (typeof c === 'object' && 'd' in c) return /^\d{4}-\d{2}-\d{2}$/.test(c.d) ? `<c r="${ref}" s="${c.s}"><v>${serial(c.d)}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${xe(c.d)}</t></is></c>`;
    const txt = typeof c === 'object' ? c.v : c, s = typeof c === 'object' ? c.s : (sh.header === ri ? 1 : 0);
    return `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t xml:space="preserve">${xe(txt)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const ncol = Math.max(...sh.rows.map(r => r.length), 1);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    (sh.freeze ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '') +
    `<cols>${(sh.widths || []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${rows}</sheetData>` +
    (sh.filter && sh.rows.length > 1 ? `<autoFilter ref="A1:${colName(ncol - 1)}${sh.rows.length}"/>` : '') + '</worksheet>';
}
function workbook(sheets) {
  const f = {};
  f['[Content_Types].xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`;
  f['_rels/.rels'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  f['xl/workbook.xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xe(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
    (sheets.some(s => s.filter) ? `<definedNames>${sheets.map((s, i) => s.filter && s.rows.length > 1 ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xe(s.name)}'!$A$1:$${colName(Math.max(...s.rows.map(r => r.length)) - 1)}$${s.rows.length}</definedName>` : '').join('')}</definedNames>` : '') + '</workbook>';
  f['xl/_rels/workbook.xml.rels'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  f['xl/styles.xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="#,##0.00;-#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`;
  sheets.forEach((s, i) => (f[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s)));
  return f;
}
// Stored (uncompressed) ZIP — valid for Excel, Google Sheets, LibreOffice and Numbers.
let CRC;
function crc32(b) {
  if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0;
}
function zip(files) {
  const enc = new TextEncoder(), chunks = [], central = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const nb = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, nb.length, true); h.setUint16(28, 0, true);
    chunks.push(new Uint8Array(h.buffer), nb, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, nb.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), nb);
    off += 30 + nb.length + data.length;
  }
  const csize = central.reduce((a, b) => a + b.length, 0), n = Object.keys(files).length;
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, n, true); e.setUint16(10, n, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  const all = [...chunks, ...central, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let p = 0; for (const b of all) { out.set(b, p); p += b.length; }
  return out;
}
