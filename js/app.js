import * as M from './model.js';
import * as DB from './db.js';
import * as Sync from './sync.js';
import * as R from './receipt.js';
import * as I from './importer.js';
import * as X from './insights.js';
import * as Lk from './lock.js';
import * as Cx from './crypto.js';
import * as N from './native.js';
import * as A from './ai.js';
import * as PB from './prices.js';
import * as RC from './reconcile.js';
import * as EX from './export.js';

// ---------- globals ----------
let S;                                   // synced app state
const L = loadLocal();                   // device-only settings (client id, last sync)
let tab = 'trans', statsType = 'expense';
const cursor = new Date(); cursor.setDate(1);
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => { const v = +n || 0; return (v < 0 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
const sfmt = n => { const v = Math.abs(+n || 0); return v >= 1000 ? '$' + (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'k' : '$' + Math.round(v); };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Chart colours: income in blues (no greens — easy to tell from the warm expense colours with red-green colour blindness).
const COLORS_EXP = ['#f2705e', '#f59e0b', '#8b5cf6', '#ec4899', '#0ea5e9', '#14b8a6', '#eab308', '#6366f1', '#84cc16', '#94a3b8'];
const COLORS_INC = ['#3b82f6', '#0ea5e9', '#6366f1', '#06b6d4', '#1d4ed8', '#38bdf8', '#818cf8', '#0891b2', '#93c5fd', '#94a3b8'];
const today = () => M.todayStr();
const cap = s => s[0].toUpperCase() + s.slice(1);

function loadLocal() { try { return JSON.parse(localStorage.getItem('mb_local')) || {}; } catch { return {}; } }
function saveLocal() { try { localStorage.setItem('mb_local', JSON.stringify(L)); } catch {} }
setTimeout(() => A.init(L, saveLocal));
const buzz = (k = 'light') => { if (!L.noHaptics) N.haptic(k); };
function toast(msg, ms = 2600, action) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show'); t.classList.toggle('act', !!action); t.onclick = action ? () => { t.classList.remove('show', 'act'); t.onclick = null; action(); } : null;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.classList.remove('show', 'act'); t.onclick = null; }, ms);
}

let saveTimer;
function commit() {
  M.refreshMortgageNotes(S);
  render();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await DB.save(S);
    if (L.clientId) { L.pending = true; saveLocal(); showPending(); }
    if (Sync.hasToken() || (N.isNative && Sync.account())) doSync(false).catch(() => {});
    else if (L.clientId && !showPending.told) { showPending.told = true; toast('Saved on this device — tap ⟳ to send it to your other devices', 4000); }
  }, 500);
}
// Red dot on ⟳ while this device has changes that haven't reached Google Drive yet.
function showAsk() { const b = $('#askBtn'); if (b) b.hidden = !A.enabled(); }
function showPending() { $('#syncBtn')?.classList.toggle('pending', !!(L.clientId && L.pending)); }

// ---------- boot ----------
// ---------- theme (per device): 'system' | 'light' | 'dark' ----------
// The Android app passes the phone's dark-mode state as ?night=1, because its built-in browser may report "light".
let nativeNight = null;   // Android app: the phone's own dark-mode switch (more reliable than the web view's report)
function systemDark() {
  if (N.isNative && nativeNight != null) return nativeNight;
  let n = null; try { n = sessionStorage.getItem('mb_night'); } catch {}
  return matchMedia('(prefers-color-scheme: dark)').matches || n === '1';
}
N.watchNight(v => { nativeNight = v; applyTheme(); });
// Look (per device): skin 'auto' | 'aurora' | 'daylight' | 'graphite', accent colour, and "reduce transparency".
// Auto = Aurora Glass when the phone is in dark mode, Daylight Frost when it's light. (Old 'light'/'dark' settings carry over.)
const SKINS = { aurora: ['Aurora Glass', 'dark', '#0b0d1f'], daylight: ['Daylight Frost', 'light', '#eef0fb'], graphite: ['Graphite', 'dark', '#000000'] };
const ACCENTS = { indigo: ['Indigo', '#6d7cff'], violet: ['Violet', '#a78bfa'], teal: ['Teal', '#2dd4bf'], pink: ['Pink', '#f472b6'], gold: ['Gold', '#fbbf24'] };
function skinNow() {
  const k = L.skin || ({ light: 'daylight', dark: 'aurora' }[L.theme]) || 'auto';
  return k === 'auto' ? (systemDark() ? 'aurora' : 'daylight') : (SKINS[k] ? k : 'aurora');
}
function applyTheme() {
  const k = skinNow(), r = document.documentElement;
  r.dataset.skin = k; r.dataset.theme = SKINS[k][1]; r.dataset.accent = L.accent || 'indigo';
  if (L.flat) r.dataset.flat = '1'; else delete r.dataset.flat;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', SKINS[k][2]);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

// Money fields accept only digits and one dot (2 decimals; 3 for rates; a leading minus where a balance can be negative).
function cleanMoney(v, mode) {
  let neg = mode === 'signed' && /^\s*-/.test(v);
  v = String(v).replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const i = v.indexOf('.'); if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, '').slice(0, mode === 'rate' ? 3 : 2);
  return (neg ? '-' : '') + v;
}
document.addEventListener('input', e => {
  const el = e.target; if (!el.matches?.('input[data-money]')) return;
  const c = cleanMoney(el.value, el.dataset.money); if (c !== el.value) el.value = c;
}, true);
async function init() {
  applyTheme();
  showLock();
  try { vault = await DB.getKV('vault'); } catch {}
  S = M.migrate((await DB.load()) || M.emptyState());
  if (M.materialize(S) | autoCycles() | M.fillIcons(S)) await DB.save(S);
  // With sync on, clean up duplicates only after merging the latest from Drive (doSync), never on stale data.
  if (!L.clientId) { const dd = M.dedupe(S); if (dd.categories || dd.groups || dd.accounts) { await DB.save(S); setTimeout(() => toast(`Merged ${dd.categories + dd.groups + dd.accounts} duplicate categories/accounts`), 800); } }
  render(); showPending(); setTimeout(showAsk);
  if ('serviceWorker' in navigator && !N.isNative) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  N.onBack(() => { if (!$('#sheet').classList.contains('hidden')) { closeSheet(); return true; } if (tab !== 'trans') { tab = 'trans'; render(); return true; } return false; });
  if (L.clientId) Sync.loadGis().catch(() => {});
  notifyUpcoming();
  setTimeout(() => refreshStatCanQuietly(), 8000);   // government food prices for the Price book, weekly
  // New day while app stays open → post due items.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && M.materialize(S)) commit();
  });
}

// ---------- sync ----------
// ---------- end-to-end encryption of what goes to Drive ----------
let vault = null;                                   // { salt, key: non-exportable CryptoKey } for this device
const codec = {
  encode: async st => (vault ? Cx.encryptJSON(st, vault.key, vault.salt) : st),
  decode: async r => {
    if (!Cx.isEncrypted(r)) return r;
    if (vault && vault.salt === r.salt) { try { return await Cx.decryptJSON(r, vault.key); } catch {} }
    throw Object.assign(new Error('Enter your encryption passphrase to sync'), { needPass: r });
  }
};
async function setVault(v) { vault = v; if (v) await DB.putKV('vault', v); else await DB.delKV('vault'); }
// Ask for the passphrase of an encrypted file; resolves with { data, key } or null if cancelled.
function askPassphrase(env, why = 'Your MoneyBook data in Google Drive is encrypted.') {
  return new Promise(resolve => {
    const body = openSheet('Encryption passphrase', `<div class="hint">${esc(why)} Enter the passphrase from your password manager. It's checked on this device only.</div>
      <form id="f"><label>Passphrase<input name="p" type="password" autocomplete="current-password" required></label>
      <div class="hint" id="m"></div><div class="row"><button class="primary">Unlock</button><button type="button" class="secondary" id="c">Cancel</button></div></form>`);
    const f = body.querySelector('#f');
    body.querySelector('#c').onclick = () => { closeSheet(); resolve(null); };
    f.onsubmit = async e => {
      e.preventDefault(); body.querySelector('#m').textContent = 'Checking…';
      try {
        const key = await Cx.deriveKey(f.p.value, env.salt, env.iter || Cx.ITER);
        const data = await Cx.decryptJSON(env, key);
        closeSheet(); resolve({ data, key });
      } catch { body.querySelector('#m').textContent = '❌ Wrong passphrase'; }
    };
    setTimeout(() => f.p.focus(), 100);
  });
}

async function doSync(interactive = true) {
  const btn = $('#syncBtn'); btn.classList.add('spin');
  try {
    S = M.migrate(await Sync.sync(S, L.clientId, interactive, codec));
    M.materialize(S);
    const dd = M.dedupe(S); if (dd.categories || dd.groups || dd.accounts | autoCycles() | M.fillIcons(S)) { await Sync.sync(S, L.clientId, false, codec).catch(() => {}); }
    await DB.save(S);
    L.lastSync = new Date().toISOString(); L.pending = false; saveLocal(); showPending();
    render();
    Sync.weeklyBackup(S, L.clientId, { codec }).then(n => n && interactive && toast('Weekly backup saved to Drive')).catch(() => {});
    if (interactive) toast(vault ? 'Synced (end-to-end encrypted) ✓' : 'Synced with Google Drive ✓');
  } catch (e) {
    if (e.needPass && interactive) {
      btn.classList.remove('spin');
      const r = await askPassphrase(e.needPass);
      if (r) { await setVault({ salt: e.needPass.salt, key: r.key }); return doSync(true); }
      return;
    }
    if (interactive) toast(e.message, 4500); throw e;
  }
  finally { btn.classList.remove('spin'); }
}

// ---------- reminders on this device ----------
// Android app: schedule real notifications for the next 30 days (cards, bills to add, scheduled payments).
function scheduleNative() {
  const rd = S.settings.remindDays ?? 3, t0 = today(), list = [];
  for (const c of X.cardStatuses(S)) if (c.remaining > 0.5 && c.status !== 'paid') {
    for (const d of new Set([M.addDays(c.dueDate, -rd), M.addDays(c.dueDate, -1), c.dueDate]))
      if (d >= t0) list.push({ date: d, title: `💳 ${c.account.name} payment due ${c.dueDate.slice(5)}`, body: `${fmt(c.remaining)} to pay${c.minPayment ? ` (minimum ${fmt(c.minPayment)})` : ''}` });
  }
  for (const b of X.billReminders(S, M.addDays(t0, 30), 0)) if (b.date >= t0)
    list.push({ date: b.date, title: `🔌 Add ${b.recurring.template.note || 'bill'}`, body: `About ${fmt(b.recurring.template.amount)} — add it in MoneyBook` });
  for (const x of M.projected(S, t0, M.addDays(t0, 30))) {
    const d = M.addDays(x.date, -Math.min(rd, 1));
    if (d >= t0) list.push({ date: d, title: `⏰ ${x.note || 'Payment'} ${x.date === d ? 'today' : 'tomorrow'}`, body: `${fmt(x.amount)} · ${M.accName(S, x.accountId)}` });
  }
  for (const t of M.owedList(S)) if (t.owed.remind && t.owed.remind >= t0)
    list.push({ date: t.owed.remind, title: `👥 ${t.owed.who || 'Someone'} owes you ${fmt(M.owedLeft(S, t))}`, body: `${t.note || 'Purchase'} on ${t.date} — tap Got paid in MoneyBook when they pay` });
  list.sort((a, b) => a.date.localeCompare(b.date));
  N.scheduleReminders(list);
}
function notifyUpcoming() {
  if (N.isNative) return scheduleNative();
  const days = S.settings.remindDays ?? 3;
  const due = M.projected(S, today(), M.addDays(today(), days));
  const cards = X.cardStatuses(S).filter(c => c.status === 'overdue' || (c.status === 'due' && c.daysLeft <= days));
  const bills = X.billReminders(S, today(), days), owes = owedDue();
  if ((!due.length && !cards.length && !bills.length && !owes.length) || !('Notification' in window) || Notification.permission !== 'granted') return;
  if (L.lastNotified === today()) return;
  L.lastNotified = today(); saveLocal();
  const lines = [
    ...cards.map(c => `💳 ${c.account.name}: ${fmt(c.remaining)} ${c.status === 'overdue' ? 'OVERDUE' : 'due ' + c.dueDate.slice(5)}`),
    ...bills.map(b => `🔌 Add ${b.recurring.template.note || 'bill'} (~${fmt(b.recurring.template.amount)})`),
    ...owes.map(t => `👥 ${t.owed.who || 'Someone'} owes you ${fmt(M.owedLeft(S, t))}`),
    ...due.slice(0, 4).map(t => `${t.date.slice(5)} ${t.note || ''} ${fmt(t.amount)}`)];
  navigator.serviceWorker?.ready.then(reg => reg.showNotification(cards.length ? 'Card payment due' : 'Upcoming payments', {
    body: lines.slice(0, 6).join('\n'), icon: 'icons/icon-192.png', tag: 'upcoming'
  })).catch(() => {});
}

// ---------- helpers ----------
function monthRange() {
  const y = cursor.getFullYear(), m = cursor.getMonth();
  return [M.ymd(new Date(y, m, 1)), M.ymd(new Date(y, m + 1, 0))];
}
const monthNav = () => `<div class="monthnav"><button data-act="prevMonth" aria-label="Previous month">‹</button><b>${cursor.getFullYear()} ${MONTHS[cursor.getMonth()]}</b><button data-act="nextMonth" aria-label="Next month">›</button></div>`;
const sortedGroups = () => M.live(S, 'groups').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
// A payment can only come out of a real, visible bank/card/cash account — not a mortgage's own account or a deleted one.
const payableAccount = id => { const a = id && M.get(S, 'accounts', id); return !!a && !a.mortgageAccount; };
function accountOptions(sel, { allowEmpty = false } = {}) {
  let h = allowEmpty ? '<option value="">—</option>' : '';
  if (sel && !payableAccount(sel)) {   // show the problem instead of silently showing the first account
    const a = M.get(S, 'accounts', sel);
    h += `<option value="${esc(sel)}" selected>⚠ ${a ? esc(a.name) + ' (not a bank account)' : 'Deleted account'} — choose one</option>`;
  }
  for (const g of sortedGroups()) {
    const accs = M.live(S, 'accounts').filter(a => a.groupId === g.id && (!a.hidden || a.id === sel) && !a.mortgageAccount);
    if (!accs.length) continue;
    h += `<optgroup label="${esc(g.name)}">` + accs.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)}</option>`).join('') + '</optgroup>';
  }
  return h;
}
function categoryOptions(type, sel) {
  const cats = M.live(S, 'categories').filter(c => c.type === type).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  let h = '<option value="">— Choose —</option>';
  for (const p of cats.filter(c => !c.parentId)) {
    h += `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc((p.emoji ? p.emoji + ' ' : '') + p.name)}</option>`;
    for (const c of cats.filter(c => c.parentId === p.id))
      h += `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>&nbsp;&nbsp;&nbsp;↳ ${esc(c.name)}</option>`;
  }
  return h;
}
const mortgageOptions = sel => M.live(S, 'mortgages').map(m => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${esc(m.name)}</option>`).join('') || '<option value="">Add a mortgage first (More › Mortgages)</option>';
const freqOptions = sel => Object.entries(M.FREQS).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v}</option>`).join('');
function defaultAccount() {
  if (L.lastAccountId && M.get(S, 'accounts', L.lastAccountId)) return L.lastAccountId;
  return M.live(S, 'accounts').find(a => !a.mortgageAccount)?.id || '';
}
function txLabel(t) {
  if (t.type === 'transfer') return '↔ Transfer';
  if (t.type === 'income' && (t.reimburses?.length || t.offsetCategoryId) && !t.categoryId) return '↩️ Money back';
  if (t.type === 'mortgage') return t.prepayment ? '🏡 Prepayment' : '🏡 Mortgage';
  if (t.splits?.length > 1) { const top = [...new Set(t.splits.map(x => { const c = M.get(S, 'categories', x.categoryId); return c?.parentId || c?.id; }))];
    return top.length === 1 ? `${M.catLabel(S, top[0])} · split ${t.splits.length}` : `${M.catLabel(S, t.splits[0].categoryId)} +${t.splits.length - 1}`; }
  return M.catLabel(S, t.categoryId);
}
function txRow(t, splits = {}) {
  const cls = t.type === 'income' ? 'inc' : t.type === 'transfer' ? 'xfer' : 'exp';
  let acc = M.accName(S, t.accountId);
  if (t.type === 'transfer') acc += ' → ' + M.accName(S, t.toAccountId);
  if (t.type === 'mortgage') {
    const m = M.get(S, 'mortgages', t.mortgageId);
    const sp = splits[t.id] || (t.projected && m && M.scheduleRow(m, t.date));
    acc += sp ? ` · P ${fmt(sp.principal)} / I ${fmt(sp.interest)}` : ` · ${esc(m?.name || '')}`;
  }
  const target = t.projected && t.recurringId && !M.get(S, 'transactions', t.id)
    ? `data-act="editRule" data-id="${t.recurringId}"` : `data-act="editTxn" data-id="${t.id}"`;
  const freq = t.recurringId ? (M.FREQS[M.get(S, 'recurring', t.recurringId)?.freq] || '') : '';
  // Refunds: purchases show what they really cost you; money back says what it paid back.
  let amtHtml = fmt(t.amount), extra = '';
  if (!t.projected && t.type === 'expense') {
    const back = M.reimbursedOf(S, t.id), owe = M.owedLeft(S, t);
    if (back > 0) amtHtml = `${fmt(M.round2(t.amount - back))}<small class="sub2" style="display:block">paid ${fmt(t.amount)}</small>`;
    if (back > 0) extra += ` <span class="badge back">↩ ${fmt(back)} back</span>`;
    if (owe > 0) extra += ` <span class="badge owe">👥 ${esc(t.owed.who || 'Owed')} ${fmt(owe)}</span>`;
  }
  if (!t.projected && t.type === 'income' && (t.reimburses?.length || t.offsetCategoryId)) {
    const counted = M.netAmount(S, t);
    const fors = (t.reimburses || []).map(l => M.get(S, 'transactions', l.id)).filter(Boolean);
    acc += fors.length ? ` · for ${fors.map(e => `${e.note || txLabel(e)} ${e.date.slice(5)}`).join(', ')}` : t.offsetCategoryId ? ` · lowers ${M.catLabel(S, t.offsetCategoryId)}` : '';
    amtHtml = `${fmt(t.amount)}<small class="sub2" style="display:block">${counted > 0.004 ? fmt(counted) + ' as income' : 'not income'}</small>`;
  }
  // Icon tile from the category's emoji; the note (or the category) as the title; category · account underneath.
  const lab = txLabel(t), m = lab.match(/^(\p{Extended_Pictographic}\uFE0F?|↔)\s*(.*)$/u);
  const icon = m ? (m[1] === '↔' ? '🔁' : m[1]) : t.type === 'income' ? '💰' : '🏷️', catTxt = m ? m[2] : lab;
  return `<div class="tx ${t.projected ? 'proj' : ''}" ${target} data-txid="${t.id}">
    <div class="tx-ic ${cls}" aria-hidden="true">${icon}</div>
    <div class="tx-main"><div>${esc(t.note || catTxt)} ${t.remind ? '<span class="badge">Reminder</span>' : t.projected ? '<span class="badge">Scheduled</span>' : ''}</div>
    <small>${t.note ? esc(catTxt) + ' · ' : ''}${esc(acc)}${freq ? ' (' + freq + ')' : ''}</small>${extra ? `<p class="tx-badges">${extra}</p>` : ''}</div>
    <div class="amt ${cls}" style="text-align:right">${amtHtml}</div></div>`;
}

// ---------- views ----------
// The summary card at the top of Transactions: net in large type, income and expenses, and a split bar.
function heroSummary(inc, exp, label = 'Net this month') {
  const net = M.round2(inc - exp), tot = inc + exp || 1;
  return `<div class="hero"><small>${label}</small><div class="net ${net < 0 ? 'exp' : ''}">${net >= 0 ? '+' : '−'}${fmt(Math.abs(net))}</div>
    <div class="two"><div><small>Income</small><b class="inc">${fmt(inc)}</b></div><div><small>Expenses</small><b class="exp">${fmt(exp)}</b></div></div>
    <div class="split" aria-hidden="true"><i style="width:${(inc / tot * 100).toFixed(1)}%;background:var(--inc)"></i><i style="width:${(exp / tot * 100).toFixed(1)}%;background:var(--exp);opacity:.9"></i></div></div>`;
}
const titles = { trans: 'Transactions', calendar: 'Calendar', stats: 'Stats', accounts: 'Accounts', more: 'More' };
function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  $('#title').textContent = titles[tab];
  $('#fab').style.display = tab === 'more' ? 'none' : '';
  $('#view').innerHTML = { trans: viewTrans, calendar: viewCalendar, stats: viewStats, accounts: viewAccounts, more: viewMore }[tab]();
}

// Transactions: Month view (today first; the rest of the month's scheduled payments folded at the top) or Day view.
let dayCursor = null;
const dayGroup = (d, list, splits) => {
  const dt = M.parseYmd(d), real = list.filter(t => !t.projected), sm = M.sumIE(real, S);
  return `<div class="day" id="day-${d}"><div class="dayhead"><span class="d">${dt.getDate()}</span><span class="wd">${WD[dt.getDay()]}</span><small class="sub2">${d.slice(0, 7)}${d === today() ? ' · <b>Today</b>' : ''}</small><span class="sp"></span>
    <span class="amt inc">${sm.inc ? fmt(sm.inc) : ''}</span><span class="amt exp">${sm.exp ? fmt(sm.exp) : ''}</span></div>
    ${list.map(t => txRow(t, splits)).join('')}</div>`;
};
function viewTrans() {
  const mode = L.transView || 'month', t0 = today();
  const seg = `<div class="seg" style="margin-bottom:0"><button data-act="tview" data-v="day" class="${mode === 'day' ? 'on' : ''}">Day</button><button data-act="tview" data-v="month" class="${mode === 'month' ? 'on' : ''}">Month</button></div>`;
  const { map: splits } = M.mortgageSplits(S);
  if (mode === 'day') {
    const d = dayCursor || t0, dt = M.parseYmd(d);
    const posted = d <= t0 ? M.live(S, 'transactions').filter(t => t.date === d) : [];
    const list = [...posted, ...M.projected(S, d, d)];
    const { inc, exp } = M.sumIE(posted, S);
    let h = seg + `<div class="monthnav"><button data-act="dayNav" data-n="-1" aria-label="Previous day">‹</button><b>${WD[dt.getDay()]} ${MONTHS[dt.getMonth()]} ${dt.getDate()}, ${dt.getFullYear()}</b><button data-act="dayNav" data-n="1" aria-label="Next day">›</button></div>`;
    if (d !== t0) h += `<div style="text-align:center;margin:-4px 0 6px"><button class="secondary" data-act="dayNav" data-n="0" style="padding:6px 14px">Today</button></div>`;
    h += heroSummary(inc, exp, 'Net this day');
    if (d === t0) h += attentionHtml();
    h += list.length ? dayGroup(d, list, splits) : '<div class="empty">Nothing on this day.<br>Tap + to add one.</div>';
    return h;
  }
  const [from, to] = monthRange();
  const posted = M.live(S, 'transactions').filter(t => t.date >= from && t.date <= to && t.date <= t0);
  const proj = M.projected(S, from, to);
  const { inc, exp } = M.sumIE(posted, S);
  const days = S.settings.remindDays ?? 3;
  const soon = M.projected(S, t0, M.addDays(t0, days));
  const soonTotal = soon.reduce((a, t) => a + (t.type === 'income' ? 0 : +t.amount), 0);
  const byDay = {};
  [...posted, ...proj].forEach(t => (byDay[t.date] = byDay[t.date] || []).push(t));
  const dates = Object.keys(byDay).sort().reverse();
  const later = dates.filter(d => d > t0), upto = dates.filter(d => d <= t0);
  let h = seg + monthNav() + heroSummary(inc, exp);
  h += welcomeBanner() + catPackBanner() + attentionHtml() + owedBanner();
  if (soon.length) h += `<div class="banner">⏰ <b>${soon.length} upcoming</b> in the next ${days} days — ${fmt(soonTotal)}. Not deducted from balances until the due date.</div>`;
  if (!dates.length) h += '<div class="empty">No transactions this month.<br>Tap + to add one.</div>';
  if (later.length && upto.length) {
    const n = later.reduce((a, d) => a + byDay[d].length, 0), amt = later.reduce((a, d) => a + byDay[d].reduce((x, t) => x + (t.type === 'expense' ? +t.amount : 0), 0), 0);
    h += `<details class="later"><summary>⏰ Later this month — ${n} scheduled${amt ? ', ' + fmt(amt) : ''}</summary>${later.map(d => dayGroup(d, byDay[d], splits)).join('')}</details>`;
  } else h += later.map(d => dayGroup(d, byDay[d], splits)).join('');
  h += upto.map(d => dayGroup(d, byDay[d], splits)).join('');
  return h;
}

function viewCalendar() {
  const [from, to] = monthRange(); const t0 = today();
  const first = M.parseYmd(from); const start = M.addDays(from, -first.getDay());
  const end = M.addDays(to, 6 - M.parseYmd(to).getDay());
  const posted = M.live(S, 'transactions').filter(t => t.date >= start && t.date <= end && t.date <= t0);
  const proj = M.projected(S, start, end);
  const agg = {};
  const bucket = d => (agg[d] = agg[d] || { inc: 0, exp: 0, sch: 0, n: 0 });
  posted.forEach(t => { const b = bucket(t.date), v = M.netAmount(S, t); if (t.type === 'income') { b.inc += v; if (t.offsetCategoryId) b.exp -= +t.amount; } else if (t.type !== 'transfer') b.exp += v; });
  proj.forEach(t => { const b = bucket(t.date); b.sch += t.type === 'income' ? 0 : +t.amount; b.n++; });
  let h = monthNav() + '<div class="cal">' + WD.map(w => `<div class="h">${w}</div>`).join('');
  for (let d = start; d <= end; d = M.addDays(d, 1)) {
    const a = agg[d]; const out = d < from || d > to;
    h += `<div class="c ${out ? 'out' : ''} ${d === t0 ? 'today' : ''}" data-act="day" data-date="${d}"><span class="n">${+d.slice(8)}</span>
      ${a?.inc ? `<span class="inc">${sfmt(a.inc)}</span>` : ''}${a?.exp ? `<span class="exp">${sfmt(a.exp)}</span>` : ''}
      ${a?.n ? `<span class="s">⏰${sfmt(a.sch)}</span>` : ''}</div>`;
  }
  h += '</div>';
  const up = M.projected(S, t0, M.addDays(t0, 45));
  h += `<div class="section-title">Upcoming payments (next 45 days)</div><div class="list">` +
    (up.length ? up.map(t => `<div class="li" ${t.recurringId && !M.get(S, 'transactions', t.id) ? `data-act="editRule" data-id="${t.recurringId}"` : `data-act="editTxn" data-id="${t.id}"`}>
      <div style="min-width:52px"><b>${MONTHS[+t.date.slice(5, 7) - 1]} ${+t.date.slice(8)}</b></div>
      <div class="grow">${esc(t.note || txLabel(t))}<small>${esc(M.accName(S, t.accountId))}</small></div>
      <span class="${t.type === 'income' ? 'inc' : 'exp'}">${fmt(t.amount)}</span></div>`).join('')
      : '<div class="empty">Nothing scheduled. Add repeating payments in More › Repeat.</div>') + '</div>';
  h += `<div class="pad hint">⏰ amounts are scheduled — they count in balances only on their due date. For phone alerts, turn on “Google Calendar reminder” on a repeat payment.</div>`;
  return h;
}

function viewStats() {
  const [from, to] = monthRange();
  const { top } = M.categoryTotals(S, from, to, statsType);
  const rows = Object.entries(top).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((a, [, v]) => a + v, 0);
  let h = monthNav() + `<div class="seg"><button data-act="statsType" data-type="income" class="${statsType === 'income' ? 'on' : ''}">Income</button><button data-act="statsType" data-type="expense" class="${statsType === 'expense' ? 'on' : ''}">Expenses</button></div>`;
  if (!rows.length) return h + '<div class="empty">No data for this month.</div>' + (statsType === 'expense' ? budgetBars(from, to) : '');
  let acc = 0; const COLORS = statsType === 'income' ? COLORS_INC : COLORS_EXP;
  const stops = rows.map(([, v], i) => { const a = acc; acc += v / total * 100; return `${COLORS[i % COLORS.length]} ${a}% ${acc}%`; });
  h += `<div class="pie" style="background:conic-gradient(${stops.join(',')})"><b>${fmt(total)}</b></div><div class="list">`;
  rows.forEach(([id, v], i) => {
    const c = M.get(S, 'categories', id);
    h += `<div class="li" data-act="statsCat" data-id="${id}"><span class="pct" style="background:${COLORS[i % COLORS.length]}">${Math.round(v / total * 100)}%</span>
      <span class="grow">${esc(c ? `${c.emoji || ''} ${c.name}` : 'Uncategorized')}</span><span>${fmt(v)}</span><span class="chev">›</span></div>`;
  });
  return h + '</div>' + (statsType === 'expense' ? budgetBars(from, to) : '');
}

function viewAccounts() {
  const b = M.balances(S); const tot = M.totals(S, b);
  const cardSt = Object.fromEntries(X.cardStatuses(S).map(c => [c.account.id, c]));
  let h = `<div class="summary"><div><small>Assets</small><b class="inc">${fmt(tot.assets)}</b></div><div><small>Liabilities</small><b class="exp">${fmt(tot.liabilities)}</b></div><div><small>Net worth</small><b>${fmt(tot.net)}</b></div></div>`;
  for (const g of sortedGroups()) {
    const accs = M.live(S, 'accounts').filter(a => a.groupId === g.id && !a.hidden);
    if (!accs.length) continue;
    const gsum = accs.reduce((a, x) => a + (b[x.id] || 0), 0);
    h += `<div class="grouphead"><span>${esc(g.name)}</span><span class="${gsum < 0 ? 'exp' : 'inc'}">${fmt(gsum)}</span></div><div class="list">`;
    for (const a of accs) {
      const v = b[a.id] || 0; let extra = '';
      const cs = cardSt[a.id];
      if (cs) {
        // Like Money Manager: what's owing from the last statement, and new charges since it.
        const outstanding = Math.max(0, M.round2(-v - cs.remaining));
        const pay = cs.status === 'paid' ? `✓ Statement paid` : cs.status === 'none' ? 'Nothing due' :
          `<span class="${cs.status === 'overdue' ? 'exp' : ''}">Payable ${fmt(cs.remaining)} · ${cs.status === 'overdue' ? 'overdue since' : 'due'} ${cs.dueDate.slice(5)}</span>`;
        extra = `<small>${pay} · Outstanding ${fmt(outstanding)}${cs.predicted ? ' · est.' : ''}</small>`;
      } else if (a.statementDay) {
        const sd = M.lastStatementDate(+a.statementDay); const atStmt = M.balances(S, sd)[a.id] || 0;
        extra = `<small>Statement (${sd.slice(5)}): ${fmt(-atStmt)} · New since: ${fmt(-(v - atStmt))}</small>`;
      } else if (g.kind === 'card') {
        extra = `<small>Owing ${fmt(Math.max(0, -v))} · <span class="exp">add statement date to see payable & due date</span></small>`;
      }
      const mort = M.live(S, 'mortgages').find(m => m.accountId === a.id);
      if (mort) extra = `<small>${mort.rate}% · ${M.MORT_FREQ[mort.frequency]} ${fmt(mort.payment)}</small>`;
      h += `<div class="li" data-act="${mort ? 'openMortgage' : 'openAccount'}" data-id="${mort ? mort.id : a.id}"><div class="grow">${esc(a.name)}${a.includeInTotals === false ? ' <span class="sub2">(excluded)</span>' : ''}${extra}</div>
        <span class="${v < 0 ? 'exp' : 'inc'}">${fmt(v)}</span><span class="chev">›</span></div>`;
    }
    h += '</div>';
  }
  return h + `<div class="btnrow" style="margin-top:12px"><button class="secondary" data-act="forecast">📈 60-day forecast</button></div><div class="btnrow"><button class="secondary" data-act="manageAccounts">⚙️ Manage accounts & groups</button></div>`;
}

// MoneyBook's Google app ID (identifies the app to Google — not a password or secret). Built in so any
// device can just "Sign in with Google".
const DEFAULT_CLIENT_ID = '722129310507-76tm17i5h6hshidt7siftlrggthrk4ed.apps.googleusercontent.com';
const APP_VERSION = '2027.01.01b';
function viewMore() {
  const item = (act, icon, t, sub = '') => `<div class="li" data-act="${act}"><span style="font-size:20px">${icon}</span><div class="grow">${t}${sub ? `<small>${sub}</small>` : ''}</div><span class="chev">›</span></div>`;
  const nm = M.live(S, 'mortgages').length, nr = M.live(S, 'recurring').length, nl = M.live(S, 'rules').length;
  return `<div class="menu">
    ${item('mortgages', '🏡', 'Mortgages', nm ? `${nm} tracked` : 'Track balance, interest & principal')}
    ${item('recurring', '🔁', 'Repeat payments', nr ? `${nr} scheduled` : 'Bills, RESP, mortgage, phone…')}
    ${item('categories', '🏷️', 'Categories & subcategories')}
    ${item('manageAccounts', '🏦', 'Accounts & groups')}
    ${item('receiptRules', '🧾', 'Receipt learning', `${nl} merchant${nl === 1 ? '' : 's'} learned`)}
  </div><div class="menu">
    ${item('suggestions', '✨', 'Smart suggestions', 'Duplicate schedules, regular bills not yet scheduled')}
    ${item('forecast', '📈', 'Cash-flow forecast', 'Next 60 days for each bank account')}
    ${item('budgets', '🎯', 'Monthly budgets')}
    ${item('priceBook', '🏷️', 'Price book', M.live(S, 'prices').length ? `${PB.items(S).length} grocery items · compare with Statistics Canada` : 'Grocery prices by month and year vs inflation')}
    ${item('owedScreen', '👥', 'Owed to me', (() => { const o = M.owedList(S); return o.length ? `${fmt(o.reduce((a, t) => a + M.owedLeft(S, t), 0))} from ${o.length} purchase${o.length === 1 ? '' : 's'}` : 'Purchases someone will pay you back for'; })())}
    ${A.enabled() ? item('askScreen', '💬', 'Ask MoneyBook', 'Questions about your money, answered from your data') : ''}
    ${item('taxReports', '🧾', 'Rental & business reports', 'Tax-year totals, rental share, HST')}
    ${item('exportTxns', '📤', 'Export transactions (Excel / CSV)', 'One account or all, by statement period — to compare with your bank or card statement')}
    ${item('importStatement', '📥', 'Import statement, CSV or screenshots', 'PDF statements, bank CSV files, banking-app screenshots')}
    ${item('dupScan', '🧹', 'Find duplicate entries', 'Clean up anything recorded twice')}
    ${item('tickScan', '☑️', 'Check old statement ticks', 'Find ticks that came from a mid-month import')}
  </div><div class="menu">
    ${item('syncScreen', '☁️', 'Google Drive sync & backup', L.lastSync ? 'Last sync ' + new Date(L.lastSync).toLocaleString('en-CA') : 'Not set up')}
    ${item('settings', '⚙️', 'Settings & reminders')}
    ${item('aiScreen', '✨', 'AI assistant (Claude)', A.enabled() ? `On · this month ${L.aiUsage?.month === new Date().toISOString().slice(0, 7) ? '$' + L.aiUsage.cost.toFixed(3) : '$0.000'}` : 'Off — add your API key')}
    ${item('lockSettings', '🔒', 'App lock', L.lock?.pinHash ? (L.lock.credId ? 'PIN + fingerprint' : 'PIN') : 'Off')}
    ${item('backupsScreen', '🗂️', 'Drive backups', 'Weekly copies, restore')}
  </div><div class="pad hint" style="text-align:center">MoneyBook version <b>${APP_VERSION}</b><br><button class="secondary" data-act="forceUpdate" style="margin-top:8px;padding:8px 14px">🔄 Check for updates</button></div><div class="pad hint">MoneyBook keeps your data on this device and in a private app folder in your own Google Drive. Nothing is sent anywhere else.</div>`;
}

// ---------- sheet ----------
// When a sheet was opened from another one (e.g. a transaction from an account), closing it goes back there.
let sheetReturn = null;
function openSheet(title, html) {
  sheetReturn = null;
  $('#sheet .sheet-body').innerHTML = `<h2>${esc(title)}<button data-act="closeSheet" aria-label="Close">✕</button></h2>${html}`;
  const sh = $('#sheet');
  if (sh.classList.contains('hidden')) { sh.classList.add('enter'); setTimeout(() => sh.classList.remove('enter'), 400); }
  sh.classList.remove('hidden'); sh.querySelector('.sheet-body').style.transform = '';
  $('#sheet .sheet-body').scrollTop = 0;
  return $('#sheet .sheet-body');
}
const closeSheet = () => { const r = sheetReturn; sheetReturn = null; if (r) return r(); $('#sheet').classList.add('hidden'); };
// Swipe a transaction row: left = delete (with Undo), right = duplicate (opens a copy dated today).
(() => {
  let row = null, x0 = 0, y0 = 0, dx = 0, mode = null, bg = null, justSwiped = 0;
  const reset = () => { if (bg) bg.remove(); if (row) { row.classList.remove('swiping'); row.style.transform = ''; } row = bg = mode = null; dx = 0; };
  document.addEventListener('touchstart', e => {
    const r = e.target.closest('#view .tx[data-txid]'); if (!r || r.classList.contains('proj')) return;
    if (!M.get(S, 'transactions', r.dataset.txid)) return;
    row = r; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; mode = null;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!row) return;
    const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
    if (!mode) { if (Math.abs(mx) < 12 && Math.abs(my) < 12) return; mode = Math.abs(mx) > Math.abs(my) * 1.4 ? 'h' : 'v'; if (mode === 'v') return reset();
      row.classList.add('swiping'); bg = document.createElement('div'); row.parentNode.insertBefore(bg, row);
      Object.assign(bg.style, { top: row.offsetTop + 'px', height: row.offsetHeight + 'px' }); row.parentNode.style.position = 'relative'; }
    if (mode !== 'h') return;
    dx = mx; row.style.transform = `translateX(${dx}px)`;
    const del = dx < 0, ready = Math.abs(dx) > 90;
    bg.className = 'swipe-bg ' + (del ? 'del' : 'dup'); bg.textContent = del ? (ready ? '🗑 Release to delete' : '🗑 Delete') : (ready ? '⧉ Release to duplicate' : '⧉ Duplicate');
    if (ready && !row._ready) { row._ready = true; buzz(); } else if (!ready) row._ready = false;
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (!row || mode !== 'h') return reset();
    const r = row, d = dx, t = M.get(S, 'transactions', r.dataset.txid); justSwiped = Date.now();
    r.style.transition = 'transform .2s ease-out';
    if (Math.abs(d) <= 90 || !t) { r.style.transform = ''; setTimeout(() => { r.style.transition = ''; reset(); }, 210); return; }
    if (d < 0) {
      r.style.transform = 'translateX(-110%)';
      setTimeout(() => { reset(); M.remove(S, 'transactions', t.id); commit(); buzz('medium');
        toast(`Deleted ${t.note || 'transaction'} · tap to undo`, 5000, () => { const x = S.transactions.find(y => y.id === t.id); if (x) { x.deleted = false; M.put(S, 'transactions', x); commit(); toast('Restored'); } }); }, 180);
    } else {
      r.style.transform = ''; setTimeout(() => { r.style.transition = ''; reset(); }, 210);
      const { id, date, updatedAt, deleted, recurringId, reimburses, owed, ...copy } = t;
      buzz(); editTxn(null, { ...copy, amount: (+t.amount).toFixed(2) });
    }
  });
  document.addEventListener('click', e => { if (Date.now() - justSwiped < 400 && e.target.closest('#view .tx')) { e.stopPropagation(); e.preventDefault(); } }, true);
})();
// Pull a sheet down by its top edge to close it.
(() => {
  const body = () => $('#sheet .sheet-body'); let y0 = null, dy = 0;
  document.addEventListener('touchstart', e => {
    const b = body(); if (!b || $('#sheet').classList.contains('hidden') || !b.contains(e.target)) return;
    const top = b.getBoundingClientRect().top;
    if (b.scrollTop <= 0 && e.touches[0].clientY - top < 56 && !e.target.closest('input,select,textarea,button')) { y0 = e.touches[0].clientY; dy = 0; }
  }, { passive: true });
  document.addEventListener('touchmove', e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); body().style.transform = `translateY(${dy}px)`; }, { passive: true });
  document.addEventListener('touchend', () => {
    if (y0 == null) return; y0 = null; const b = body();
    b.style.transition = 'transform .22s ease-out';
    if (dy > 110) { b.style.transform = 'translateY(100%)'; setTimeout(() => { b.style.transition = ''; b.style.transform = ''; sheetReturn = null; $('#sheet').classList.add('hidden'); }, 200); }
    else { b.style.transform = ''; setTimeout(() => (b.style.transition = ''), 230); }
  });
})();
const fv = (f, n) => f.elements[n]?.value?.trim() ?? '';

// ---------- transaction editor ----------
function editTxn(t, preset = {}, { returnTo } = {}) {
  const isNew = !t;
  t = t ? { ...t } : { id: M.uid(), type: 'expense', date: today(), amount: '', accountId: defaultAccount(), categoryId: '', note: '', desc: '', ...preset };
  const body = openSheet(isNew ? 'Add transaction' : 'Edit transaction', `
    <div class="seg" id="ttype">${['expense', 'income', 'transfer', 'mortgage'].map(x => `<button type="button" data-type="${x}" class="${t.type === x ? 'on' : ''}">${cap(x)}</button>`).join('')}</div>
    <form id="f">
      ${isNew && A.enabled() ? `<div class="f-ai" style="display:flex;gap:6px;margin-bottom:8px"><input id="aiText" placeholder="✨ Type it: 45.20 Costco on CIBC card yesterday" style="margin:0;flex:1" autocomplete="off"><button type="button" id="aiGo" class="secondary" style="margin:0;padding:0 14px">Fill</button></div><div id="aiMsg" class="hint"></div>` : ''}
      <div class="f-scan"><div class="btnrow" style="padding:0"><button type="button" id="scanBtn" class="secondary">📷 Scan</button><button type="button" id="picBtn" class="secondary">🖼️ Photo</button><button type="button" id="pdfBtn" class="secondary">📄 PDF</button></div>
        <input type="file" id="scanFile" accept="image/*" capture="environment" hidden><input type="file" id="picFile" accept="image/*" hidden><input type="file" id="pdfFile" accept="application/pdf,.pdf" hidden><div id="scanMsg" class="hint"></div></div>
      <div class="two"><label>Date<input type="date" name="date" value="${t.date}" required></label>
      <label>Amount<input type="text" inputmode="decimal" data-money autocomplete="off" name="amount" value="${t.amount}" required></label></div>
      <label class="f-acc"><span class="lbl-acc">Account</span><select name="accountId">${accountOptions(t.accountId)}</select></label>
      <label class="f-to">To account<select name="toAccountId">${accountOptions(t.toAccountId, { allowEmpty: true })}</select></label>
      <div id="postedBox" hidden><label><span id="postedLbl">Posted on card</span><input type="date" name="posted" value=""></label>
        <div class="hint" style="margin-top:-6px">The day it shows on the statement. It decides the billing cycle. Leave empty to use the purchase date.</div></div>
      <label class="f-cat">Category<select name="categoryId"></select></label>
      <div class="f-split">
        <button type="button" id="splitBtn" class="secondary" style="width:100%;margin-bottom:10px">🧩 Split across categories (mixed bill)</button>
        <div id="splitBox" class="hidden-f card" style="margin-bottom:10px">
          <div id="items"></div>
          <small>Category lines — they must add up to the amount</small>
          <div id="splitRows"></div>
          <div class="btnrow" style="padding:6px 0 0"><button type="button" class="secondary" id="itemize">🧾 Item list</button><button type="button" class="secondary" id="addLine">+ Line</button><button type="button" class="secondary" id="usual">Usual split here</button><button type="button" class="secondary" id="noSplit">No split</button></div>
          <div id="splitMsg" class="hint" style="margin-bottom:0"></div>
        </div>
      </div>
      <div class="f-refund card" style="margin-bottom:10px;padding:10px">
        <div id="rfHint" class="hint" style="margin:0 0 6px"></div>
        <label class="check" style="margin:0"><input type="checkbox" id="rfOn"> <span>↩️ Money back for a purchase<br><small class="sub2">a refund, or someone paying you back</small></span></label>
        <div id="rfBox"></div>
      </div>
      <div class="f-owe card" style="margin-bottom:10px;padding:10px">
        <div id="rbInfo"></div>
        <label class="check" style="margin:0"><input type="checkbox" id="owOn" ${t.owed ? 'checked' : ''}> 👥 Someone owes me for this</label>
        <div id="owBox" class="hidden-f" style="margin-top:6px">
          <div class="two"><label>Who<input name="owWho" value="${esc(t.owed?.who || '')}" placeholder="e.g. Raj" autocomplete="off"></label>
          <label>Amount owed<input type="text" inputmode="decimal" data-money autocomplete="off" name="owAmt" value="${t.owed?.amount ?? ''}" placeholder="all of it"></label></div>
          <label>Remind me<select name="owRem">${[['', 'No reminder'], [3, 'In 3 days'], [7, 'In a week'], [14, 'In 2 weeks'], [30, 'In a month']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}${t.owed?.remind ? `<option value="keep" selected>On ${t.owed.remind}</option>` : ''}</select></label>
        </div>
      </div>
      <label class="f-mort">Mortgage<select name="mortgageId">${mortgageOptions(t.mortgageId)}</select></label>
      <label class="f-mort check"><input type="checkbox" name="prepayment" ${t.prepayment ? 'checked' : ''}> Lump-sum prepayment (100% goes to principal)</label>
      <label>Note<input name="note" value="${esc(t.note)}" placeholder="e.g. Costco" autocomplete="off"></label>
      <label>Description<textarea name="desc">${esc(t.desc)}</textarea></label>
      <div class="two f-tag"><label>Purpose<select name="tag"><option value="">Auto${X.tagOf(S, { ...t, tag: undefined }) ? ' (' + esc(X.TAGS[X.tagOf(S, { ...t, tag: undefined })]) + ')' : ' (personal)'}</option>${Object.entries(X.TAGS).map(([k, v]) => `<option value="${k}" ${t.tag === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label>HST included<span style="display:flex;gap:6px"><input type="text" inputmode="decimal" data-money autocomplete="off" name="hst" value="${t.hst || ''}" placeholder="optional"><button type="button" id="hstBtn" class="secondary" style="padding:0 10px;margin-top:4px">${S.settings.hstRate ?? 13}%</button></span></label></div>
      ${isNew ? `<label>Repeat<select name="repeat"><option value="">Don't repeat</option>${freqOptions('')}</select></label>` : ''}
      <div id="futureHint" class="hint"></div>
      <div class="row"><button class="primary">Save</button>${!isNew ? '<button type="button" id="del" class="danger">Delete</button>' : ''}</div>
      ${t.recurringId ? '<div class="hint">This is one occurrence of a repeat payment — edits apply only to this date.</div>' : ''}
    </form>`);
  const f = body.querySelector('#f');
  let catTouched = !!t.categoryId;
  let splits = (t.splits || []).map(x => ({ ...x })), items = t.items ? t.items.map(x => ({ ...x })) : null, itemTax = +t.itemTax || 0, splitOn = splits.length > 1 || !!t.items?.length;
  function applyType() {
    const ty = t.type;
    body.querySelectorAll('#ttype button').forEach(b => b.classList.toggle('on', b.dataset.type === ty));
    body.querySelectorAll('.f-to').forEach(e => e.classList.toggle('hidden-f', ty !== 'transfer'));
    body.querySelectorAll('.f-cat').forEach(e => e.classList.toggle('hidden-f', ty === 'transfer' || ty === 'mortgage'));
    body.querySelectorAll('.f-mort').forEach(e => e.classList.toggle('hidden-f', ty !== 'mortgage'));
    body.querySelectorAll('.f-scan').forEach(e => e.classList.toggle('hidden-f', ty !== 'expense'));
    body.querySelectorAll('.f-tag').forEach(e => e.classList.toggle('hidden-f', ty === 'transfer'));
    body.querySelectorAll('.f-split').forEach(e => e.classList.toggle('hidden-f', ty !== 'expense'));
    body.querySelectorAll('.f-refund').forEach(e => e.classList.toggle('hidden-f', ty !== 'income'));
    body.querySelectorAll('.f-owe').forEach(e => e.classList.toggle('hidden-f', ty !== 'expense'));
    body.querySelectorAll('.f-cat').forEach(e => e.classList.toggle('hidden-f', ty === 'transfer' || ty === 'mortgage' || (ty === 'expense' && splitOn)));
    body.querySelector('.lbl-acc').textContent = ty === 'transfer' ? 'From account' : ty === 'mortgage' ? 'Paid from' : 'Account';
    f.categoryId.innerHTML = categoryOptions(ty === 'income' ? 'income' : 'expense', t.categoryId);
  }
  const aiGo = body.querySelector('#aiGo');
  if (aiGo) {
    const run = async () => {
      const txt = body.querySelector('#aiText').value.trim(); if (!txt) return;
      const m = body.querySelector('#aiMsg'); m.textContent = '✨ Working it out…'; aiGo.disabled = true;
      try {
        const x = await A.parseEntry(S, txt); if (!x) throw new Error('Claude could not understand that.');
        if (['expense', 'income', 'transfer'].includes(x.type) && x.type !== t.type) { t.type = x.type; applyType(); }
        if (+x.amount > 0) f.amount.value = (+x.amount).toFixed(2);
        if (/^\d{4}-\d{2}-\d{2}$/.test(x.date || '')) { f.date.value = x.date; futureHint(); }
        if (x.accountId && M.get(S, 'accounts', x.accountId)) f.accountId.value = x.accountId;
        if (x.toAccountId && f.toAccountId && M.get(S, 'accounts', x.toAccountId)) f.toAccountId.value = x.toAccountId;
        if (x.categoryId && M.get(S, 'categories', x.categoryId)) { t.categoryId = x.categoryId; f.categoryId.value = x.categoryId; catTouched = true; }
        if (x.note) f.note.value = x.note;
        if (t.type === 'expense' && x.splits?.length > 1) { splits = x.splits.filter(y => M.get(S, 'categories', y.categoryId)).map(y => ({ categoryId: y.categoryId, amount: M.round2(+y.amount) })); splitOn = true; renderSplit(); applyType(); }
        m.textContent = '✨ Filled in — check it and tap Save.';
      } catch (e) { m.textContent = e.message; }
      aiGo.disabled = false;
    };
    aiGo.onclick = run; body.querySelector('#aiText').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); run(); } };
  }
  body.querySelector('#hstBtn').onclick = () => { const r = (S.settings.hstRate ?? 13) / 100, a = parseFloat(f.amount.value); if (a > 0) f.hst.value = (a * r / (1 + r)).toFixed(2); };
  function futureHint() { body.querySelector('#futureHint').textContent = f.date.value > today() ? '⏰ Future date — this will show as scheduled and won’t affect balances until then.' : ''; }
  body.querySelector('#ttype').onclick = e => { const b = e.target.closest('button'); if (b) { t.type = b.dataset.type; applyType(); } };
  f.date.oninput = futureHint;
  f.categoryId.onchange = () => { catTouched = true; t.categoryId = f.categoryId.value; };
  f.note.onchange = () => {
    if (t.type !== 'expense' || catTouched) return;
    const sg = R.suggest(S, f.note.value);
    if (sg.categoryId) { f.categoryId.value = sg.categoryId; t.categoryId = sg.categoryId; }
    if (sg.accountId) f.accountId.value = sg.accountId;
  };
  applyType(); futureHint();
  const amt = () => parseFloat(f.amount.value) || 0;

  // ---- money back: link this income to the purchase(s) it pays back ----
  const links = new Map((t.reimburses || []).map(l => [l.id, +l.amount]));
  let rfOn = links.size > 0 || !!t.offsetCategoryId, rfQuery = '', rfMonths = S.settings.refundMonths || 6, offsetOn = !!t.offsetCategoryId;
  const rfCats = () => M.refundCandidates(S, { id: t.id, amount: amt(), date: f.date.value, note: f.note.value, reimburses: isNew ? [] : (M.get(S, 'transactions', t.id)?.reimburses || []) }, { months: rfMonths, query: rfQuery });
  const linkedSum = () => M.round2([...links.values()].reduce((a, v) => a + (+v || 0), 0));
  function renderRefund() {
    body.querySelector('#rfOn').checked = rfOn;
    const box = body.querySelector('#rfBox'), hint = body.querySelector('#rfHint');
    syncRefundCat();
    if (!rfOn) {
      box.innerHTML = '';
      const best = t.type === 'income' && amt() > 0 && (rfCats().find(c => c.exact) || (f.note.value.trim() && rfCats().find(c => c.left >= amt() - 0.004 && I.similar(c.t.note || '', f.note.value))));
      const h = best ? `💡 Looks like money back for <b>${esc(best.t.note || txLabel(best.t))}</b> (${fmt(best.t.amount)}, ${best.t.date})${best.t.owed ? ` — ${esc(best.t.owed.who || '')} owes ${fmt(best.owe)}` : ''} <button type="button" class="secondary" data-link="${best.t.id}" style="padding:4px 10px;margin:4px 0 0">Link it</button>` : '';
      if (hint._h !== h) { hint._h = h; hint.innerHTML = h; }   // don't swap the button out from under a tap
      return;
    }
    hint.innerHTML = hint._h = '';
    const cands = rfCats(), shown = cands.filter((c, i) => i < 8 || links.has(c.t.id));
    box.innerHTML = `<label class="check" style="margin:8px 0 4px"><input type="checkbox" id="rfOff" ${offsetOn ? 'checked' : ''}> No matching purchase — lower an expense category instead</label>` + (offsetOn
      ? `<label>Category it lowers<select id="rfCat">${categoryOptions('expense', t.offsetCategoryId)}</select></label><div class="hint">The full amount counts against this category in this month, not as income.</div>`
      : `<div style="display:flex;gap:6px;margin-top:6px"><input id="rfQ" type="search" placeholder="Find: store, person or amount" value="${esc(rfQuery)}" style="margin:0;flex:1" autocomplete="off">
          <select id="rfM" style="margin:0;width:auto" aria-label="How far back">${[3, 6, 12, 24].map(n => `<option value="${n}" ${n === rfMonths ? 'selected' : ''}>${n} mo</option>`).join('')}</select></div>
        <div id="rfList">${shown.map(c => `<div class="rf-row" data-rf="${c.t.id}"><input type="checkbox" ${links.has(c.t.id) ? 'checked' : ''} aria-label="Link">
          <div>${esc(c.t.note || txLabel(c.t))} · ${fmt(c.t.amount)}${c.exact ? ' <span class="pill">match</span>' : ''}<small>${c.t.date} · ${esc(M.accName(S, c.t.accountId))}${c.left < +c.t.amount - 0.004 ? ` · ${fmt(c.left)} left` : ''}${c.t.owed ? ` · 👥 ${esc(c.t.owed.who || '')} owes ${fmt(c.owe)}` : ''}</small></div>
          ${links.has(c.t.id) ? `<input type="text" inputmode="decimal" data-money autocomplete="off" value="${links.get(c.t.id)}" aria-label="Amount for this purchase">` : '<span></span>'}</div>`).join('') || `<div class="empty" style="padding:12px">No purchases in the last ${rfMonths} months${rfQuery ? ' match' : ''}.</div>`}</div>
        <div class="hint" id="rfSum" style="margin-bottom:0">${rfSummary()}</div>`);
    const q = box.querySelector('#rfQ');
    if (q) q.oninput = () => { rfQuery = q.value; const pos = q.selectionStart; renderRefund(); const q2 = box.querySelector('#rfQ'); q2.focus(); q2.setSelectionRange(pos, pos); };
    box.querySelector('#rfM')?.addEventListener('change', e => { rfMonths = +e.target.value; renderRefund(); });
    box.querySelector('#rfOff').onchange = e => { offsetOn = e.target.checked; if (offsetOn) links.clear(); renderRefund(); };
    box.querySelector('#rfCat')?.addEventListener('change', e => { t.offsetCategoryId = e.target.value; });
  }
  function rfSummary() {
    const left = M.round2(amt() - linkedSum());
    return links.size ? (left < -0.004 ? `<span class="exp">Linked ${fmt(linkedSum())} — ${fmt(-left)} more than this amount</span>`
      : `Linked ${fmt(linkedSum())}. ${left > 0.004 ? `The other ${fmt(left)} counts as income (pick its category above).` : 'None of it counts as income.'} The purchase${links.size > 1 ? 's' : ''} will show the net cost in ${links.size > 1 ? 'their' : 'its'} own month.`)
      : 'Tick the purchase this pays back. Partial amounts are fine.';
  }
  // Amount typed after linking: keep the list as is (so a tap on it isn't lost), just refresh the totals.
  function amountChanged() {
    if (!rfOn || offsetOn) return renderRefund();
    if (links.size === 1 && amt() > 0) {   // one purchase: it follows the amount, up to what's left on it
      const [id] = links.keys(), c = rfCats().find(x => x.t.id === id);
      const v = M.round2(Math.min(amt(), c ? c.left : amt())); links.set(id, v);
      const inp = body.querySelector(`[data-rf="${id}"] input[data-money]`); if (inp) inp.value = v;
    }
    const sm = body.querySelector('#rfSum'); if (sm) sm.innerHTML = rfSummary();
    syncRefundCat();
  }
  // A fully linked refund needs no income category.
  function syncRefundCat() {
    if (t.type !== 'income') return;
    const full = rfOn && (offsetOn || (links.size && Math.abs(amt() - linkedSum()) < 0.005));
    body.querySelectorAll('.f-cat').forEach(e => e.classList.toggle('hidden-f', !!full));
  }
  body.querySelector('#rfBox').addEventListener('change', e => {
    const row = e.target.closest('[data-rf]'); if (!row) return;
    const id = row.dataset.rf;
    if (e.target.type === 'checkbox') {
      if (e.target.checked) {
        const c = rfCats().find(x => x.t.id === id); const rest = M.round2(amt() - linkedSum());
        if (!(amt() > 0)) f.amount.value = c.left.toFixed(2);
        links.set(id, M.round2(Math.min(c.left, rest > 0 ? rest : c.left)));
        if (!f.note.value && c.t.owed?.who) f.note.value = `${c.t.owed.who} paid back`;
      } else links.delete(id);
      renderRefund();
    } else { links.set(id, M.round2(parseFloat(e.target.value) || 0)); renderRefund(); }
  });
  body.querySelector('#rfOn').onchange = e => { rfOn = e.target.checked; renderRefund(); };
  body.querySelector('#rfHint').addEventListener('click', e => {
    const id = e.target.closest('[data-link]')?.dataset.link; if (!id) return;
    const c = rfCats().find(x => x.t.id === id); if (!c) return;
    rfOn = true; links.set(id, M.round2(Math.min(c.left, amt() || c.left))); renderRefund();
  });
  f.amount.addEventListener('change', amountChanged);
  f.note.addEventListener('change', () => { if (!rfOn) renderRefund(); });
  f.date.addEventListener('change', () => renderRefund());
  body.querySelector('#ttype').addEventListener('click', () => setTimeout(() => { renderRefund(); renderOwe(); }));

  // ---- someone owes me / what has been paid back on this purchase ----
  function renderOwe() {
    body.querySelector('#owBox').classList.toggle('hidden-f', !body.querySelector('#owOn').checked);
    const info = body.querySelector('#rbInfo'); if (isNew || t.type !== 'expense') return (info.innerHTML = '');
    const back = M.reimbursementsFor(S, t.id), tot = M.reimbursedOf(S, t.id);
    info.innerHTML = (tot ? `<div class="hint" style="margin:0 0 6px">↩️ <b>${fmt(tot)} paid back</b> — counts as <b>${fmt(M.round2(t.amount - tot))}</b> in reports.<br>${back.map(b => `${b.t.date} · ${esc(b.t.note || 'Money back')} · ${fmt(b.amount)}`).join('<br>')}</div>` : '') +
      (M.round2(t.amount - tot) > 0.004 ? `<button type="button" class="secondary" id="gotBack" style="width:100%;margin:0 0 8px">↩️ Record money back / refund</button>` : '');
    const gb = info.querySelector('#gotBack');
    if (gb) gb.onclick = () => gotPaid(t.id, () => editTxn(M.get(S, 'transactions', t.id), {}, { returnTo }));
  }
  body.querySelector('#owOn').onchange = () => { if (body.querySelector('#owOn').checked && !f.owAmt.value && amt()) f.owAmt.value = amt().toFixed(2); renderOwe(); };
  renderRefund(); renderOwe();

  // ---- split one bill across categories (from receipt items or by hand) ----
  const box = body.querySelector('#splitBox');
  function renderSplit() {
    box.classList.toggle('hidden-f', !splitOn);
    body.querySelector('#splitBtn').classList.toggle('hidden-f', splitOn);
    body.querySelectorAll('.f-cat').forEach(e => e.classList.toggle('hidden-f', t.type === 'transfer' || t.type === 'mortgage' || (t.type === 'expense' && splitOn)));
    syncRefundCat();
    body.querySelector('#splitRows').innerHTML = splits.map((x, i) => `<div style="display:grid;grid-template-columns:1fr 96px 34px;gap:6px;align-items:center" data-r="${i}">
      <select data-k="cat">${categoryOptions('expense', x.categoryId)}</select><input data-k="amt" type="text" inputmode="decimal" data-money autocomplete="off" value="${x.amount}" style="margin-top:4px">
      <button type="button" class="secondary" data-k="x" style="padding:8px 0;margin-top:4px" aria-label="Remove line">✕</button></div>`).join('');
    const left = M.round2(amt() - splits.reduce((a, x) => a + (+x.amount || 0), 0));
    body.querySelector('#splitMsg').innerHTML = Math.abs(left) < 0.005 ? '✅ Adds up to the total' : `<span class="exp">${left > 0 ? fmt(left) + ' not assigned yet' : fmt(-left) + ' more than the total'}</span>`;
  }
  function renderItems() {
    const el = body.querySelector('#items');
    body.querySelector('#itemize').classList.toggle('hidden-f', !!items);
    if (!items) return (el.innerHTML = '');
    const sum = M.round2(items.reduce((a, x) => a + (+x.amount || 0), 0)), gap = M.round2(amt() - sum - itemTax);
    el.innerHTML = `<small>${items.length} item${items.length === 1 ? '' : 's'} — edit any name, price or category; the split follows (categories are remembered next time)</small>` +
      items.map((it, i) => `<div style="display:grid;grid-template-columns:1fr 84px 34px;gap:4px 6px;align-items:center;padding:6px 0;border-bottom:1px solid var(--line)" data-it="${i}">
        <div><input data-k="idesc" placeholder="Item name" value="${esc(it.desc || '')}" style="margin:0;padding:6px;font-size:13px">${it.discount ? ` <span class="pill" title="The price shown is after the discount">After −${fmt(it.discount)} discount (was ${fmt(M.round2(+it.amount + it.discount))})</span>` : ''}${it.saving ? ` <span class="pill" style="opacity:.7" title="The receipt printed the price after the saving">After ${fmt(it.saving)} saving (was ${fmt(M.round2(+it.amount + it.saving))})</span>` : ''}${it.guessed || it.noPrice ? ' <span class="pill" style="background:var(--sched);color:#fff">check price</span>' : ''}${it.how === 'store' ? ' <span class="pill">store usual</span>' : !it.categoryId ? ' <span class="pill" style="background:var(--sched);color:#fff">pick</span>' : ''}</div>
        <input data-k="iamt" type="text" inputmode="decimal" data-money autocomplete="off" value="${(+it.amount).toFixed(2)}" style="margin:0;padding:6px;font-size:13px;text-align:right">
        <button type="button" class="secondary" data-k="ix" style="padding:6px 0;margin:0" aria-label="Remove item">✕</button>
        <select data-k="icat" style="grid-column:1/4;margin:0;padding:6px;font-size:13px">${categoryOptions('expense', it.categoryId)}</select>
        ${it.pb ? (() => { const n = PB.normalize(it.pb.qty, it.pb.unit); return n ? `<small style="grid-column:1/4;color:var(--mute)">🏷️ Price book: ${esc(it.pb.name)} · ${+n.qty.toFixed(3)} ${n.unit === 'each' ? '' : n.unit} · ${fmt(+it.amount / n.qty)}${PB.UNIT_LABEL[n.unit]}${n.unit === 'kg' ? ` (${fmt(PB.perLb(+it.amount / n.qty))}/lb)` : ''}</small>` : ''; })() : ''}</div>`).join('') +
      `<div style="display:grid;grid-template-columns:1fr 84px 34px;gap:6px;align-items:center;padding:6px 0"><span style="font-size:13px">Tax (HST/GST on the receipt)</span>
        <input data-k="itax" type="text" inputmode="decimal" data-money autocomplete="off" value="${(+itemTax).toFixed(2)}" style="margin:0;padding:6px;font-size:13px;text-align:right"><span></span></div>
      <div class="hint" style="margin-top:2px">Items ${fmt(sum)} + tax ${fmt(itemTax)} = <b>${fmt(M.round2(sum + itemTax))}</b> · amount ${fmt(amt())}
        ${Math.abs(gap) < 0.02 ? ' ✅' : `<br><span class="exp">${gap > 0 ? fmt(gap) + ' not on any item — an item may have been missed' : fmt(-gap) + ' more than the amount — check prices and tax'}</span>`}</div>
      <div class="btnrow" style="padding:4px 0 8px"><button type="button" class="secondary" data-k="iadd">+ Item${gap > 0.02 ? ' (' + fmt(gap) + ')' : ''}</button>${Math.abs(gap) >= 0.02 && sum > 0 ? `<button type="button" class="secondary" data-k="iamtset">Amount = ${fmt(M.round2(sum + itemTax))}</button>` : ''}<button type="button" class="secondary" data-k="iclear">Remove item list</button></div>`;
  }
  const rebuildFromItems = () => { splits = R.buildSplits(items, amt()); renderSplit(); renderItems(); };
  body.querySelector('#splitBtn').onclick = () => {
    splitOn = true;
    if (!splits.length) splits = [{ categoryId: f.categoryId.value || '', amount: amt() }, { categoryId: '', amount: 0 }];
    renderSplit();
  };
  body.querySelector('#itemize').onclick = () => {
    items = splits.filter(x => x.categoryId && +x.amount).map(x => ({ desc: '', amount: +x.amount, categoryId: x.categoryId, manual: true }));
    if (!items.length) items = [{ desc: '', amount: amt(), categoryId: f.categoryId.value || '', manual: true }];
    itemTax = 0; rebuildFromItems();
  };
  body.querySelector('#addLine').onclick = () => { const left = M.round2(amt() - splits.reduce((a, x) => a + (+x.amount || 0), 0)); splits.push({ categoryId: '', amount: Math.max(0, left) }); renderSplit(); };
  body.querySelector('#noSplit').onclick = () => { splitOn = false; if (splits[0]?.categoryId) { f.categoryId.value = splits[0].categoryId; t.categoryId = splits[0].categoryId; } splits = []; items = null; renderItems(); renderSplit(); };
  body.querySelector('#usual').onclick = () => {
    const key = R.merchantKey(f.note.value); const tot = {}; let n = 0;
    M.live(S, 'transactions').filter(x => x.splits?.length > 1 && x.id !== t.id && R.merchantKey(x.note) === key && key).forEach(x => { n++; x.splits.forEach(p => (tot[p.categoryId] = (tot[p.categoryId] || 0) + p.amount / x.amount)); });
    if (!n) return toast('No earlier split bills at this store yet');
    const ids = Object.keys(tot); let acc = 0;
    splits = ids.map((id, i) => { const v = i === ids.length - 1 ? M.round2(amt() - acc) : M.round2(amt() * tot[id] / n); acc += v; return { categoryId: id, amount: v }; });
    renderSplit(); toast(`Average of your last ${n} split bill${n > 1 ? 's' : ''} here`);
  };
  box.addEventListener('change', e => {
    const r = e.target.closest('[data-r]'), it = e.target.closest('[data-it]');
    if (it) {
      const x = items[+it.dataset.it], k = e.target.dataset.k;
      if (k === 'icat') { x.categoryId = e.target.value; x.changed = true; x.how = 'picked'; }
      if (k === 'iamt') {
        x.amount = M.round2(parseFloat(e.target.value) || 0); delete x.guessed; delete x.noPrice;
        // One price still unknown? It must be whatever is left of the total.
        const np = items.filter(i => i.noPrice);
        if (np.length === 1) { const gap = M.round2(amt() - itemTax - items.reduce((a, i) => a + (+i.amount || 0), 0)); if (gap > 0) { np[0].amount = gap; np[0].guessed = true; delete np[0].noPrice; } }
      }
      if (k === 'idesc') { x.desc = e.target.value; if (x.categoryId) x.changed = true; return; }
      return rebuildFromItems();
    }
    if (e.target.dataset.k === 'itax') { itemTax = M.round2(parseFloat(e.target.value) || 0); return rebuildFromItems(); }
    if (!r) return; const x = splits[+r.dataset.r];
    if (e.target.dataset.k === 'cat') x.categoryId = e.target.value;
    if (e.target.dataset.k === 'amt') x.amount = M.round2(+e.target.value || 0);
    renderSplit();
  });
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-k="x"]'); if (b) { splits.splice(+b.closest('[data-r]').dataset.r, 1); renderSplit(); }
    const ix = e.target.closest('[data-k="ix"]'); if (ix) { items.splice(+ix.closest('[data-it]').dataset.it, 1); rebuildFromItems(); }
    if (e.target.closest('[data-k="iamtset"]')) { f.amount.value = M.round2(items.reduce((a, x) => a + (+x.amount || 0), 0) + itemTax).toFixed(2); return rebuildFromItems(); }
    if (e.target.closest('[data-k="iclear"]')) { if (confirm('Remove the item list? The category lines stay.')) { items = null; itemTax = 0; renderItems(); } return; }
    if (e.target.closest('[data-k="iadd"]')) {
      const gap = M.round2(amt() - itemTax - items.reduce((a, x) => a + (+x.amount || 0), 0));
      items.push({ desc: '', amount: Math.max(0, gap), categoryId: '', manual: true }); rebuildFromItems();
    }
  });
  f.amount.addEventListener('change', () => { if (!splitOn) return; if (items) rebuildFromItems(); else renderSplit(); });
  renderSplit(); renderItems();

  // receipt scanning
  const msg = s => (body.querySelector('#scanMsg').textContent = s);
  body.querySelector('#scanBtn').onclick = () => body.querySelector('#scanFile').click();
  body.querySelector('#picBtn').onclick = () => body.querySelector('#picFile').click();
  body.querySelector('#pdfBtn').onclick = () => body.querySelector('#pdfFile').click();
  // Receipt from the camera, a saved photo or a PDF (e-receipt, or a scanned PDF which is read like a photo).
  const receiptText = async file => {
    if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) {
      msg('Reading PDF receipt…');
      const ocrCanvas = async (c, pr) => R.ocr(await new Promise(res => c.toBlob(res, 'image/png')), pr);
      const { lines } = await I.readPdf(file, p => msg(`Reading PDF receipt… ${Math.round(p * 100)}%`), ocrCanvas);
      return lines.map(l => (typeof l === 'string' ? l : l.text)).join('\n');
    }
    msg(N.isNative ? 'Reading receipt…' : 'Reading receipt… (first scan downloads the OCR engine, ~10 MB)');
    return R.ocr(file, p => msg(`Reading receipt… ${Math.round(p * 100)}%`));
  };
  body.querySelector('#picFile').onchange = body.querySelector('#pdfFile').onchange = e => body.querySelector('#scanFile').onchange(e);
  body.querySelector('#scanFile').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    const isPdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(file.name);
    try {
      // With an API key, Claude reads the receipt (much better on any store's layout); the built-in reader is the fallback.
      let text = '', r = null, pi = null, aiNote = '';
      if (A.enabled() && L.aiReceipts !== false) {
        try {
          msg('✨ Reading the receipt with Claude…');
          let ai;
          if (isPdf) { try { ai = await A.readReceipt(S, { pdf: file }); } catch { ai = await A.readReceipt(S, { text: await receiptText(file) }); } }
          else ai = await A.readReceipt(S, { file });
          r = { total: +ai.total || 0, date: /^\d{4}-\d{2}-\d{2}$/.test(ai.date || '') ? ai.date : '', merchant: ai.store || '', last4: ai.card_last4 || '' };
          pi = { items: ai.items, tax: M.round2(+ai.tax || 0), subtotal: ai.subtotal != null ? M.round2(+ai.subtotal) : null, total: r.total };
          R.netAiItems(pi.items, pi.subtotal);
          text = [r.merchant, ...ai.items.map(i => `${i.desc} ${(+i.amount).toFixed(2)}`)].join('\n');
        } catch (e) { aiNote = `Claude couldn’t read it (${e.message}), so the built-in reader was used — check every price.`; msg(aiNote); r = pi = null; }
      } else aiNote = A.enabled() ? 'Read with the built-in reader (Claude is off for receipts in More › AI assistant).'
        : 'Read with the built-in offline reader — it often misreads curled or angled receipts. For much better results, add your Claude key in More › AI assistant on this device (keys aren’t synced between devices).';
      if (!r) { text = await receiptText(file); r = R.parseReceipt(text); }
      if (r.total) f.amount.value = r.total.toFixed(2);
      if (r.date) f.date.value = r.date;
      if (r.merchant) f.note.value = r.merchant;
      const sg = R.suggest(S, r.merchant, r.last4);
      if (sg.accountId) f.accountId.value = sg.accountId;
      if (sg.categoryId) { f.categoryId.value = sg.categoryId; t.categoryId = sg.categoryId; catTouched = true; }
      f.desc.value = text.split('\n').filter(Boolean).slice(0, 12).join('\n');
      futureHint();
      const aiRead = !!pi;
      if (!pi) pi = R.parseItems(text);
      // Some prices unreadable? Read the photo once more at higher resolution and take the prices it finds.
      if (!aiRead && !N.isNative && !isPdf && pi.items.some(i => i.noPrice || i.guessed)) {
        msg('Some prices were hard to read — taking a closer look…');
        try { R.fillMissing(pi, R.parseItems(await R.ocr(file, p => msg(`Taking a closer look… ${Math.round(p * 100)}%`), true))); } catch {}
        const np = pi.items.filter(i => i.noPrice);
        if (np.length === 1 && pi.subtotal != null) { const gap = M.round2(pi.subtotal - pi.items.reduce((a, i) => a + i.amount, 0)); if (gap > 0) np[0].amount = gap; }
      }
      // Subtotal + tax from the item lines beats a guessed total (Costco prints TOTAL white-on-black).
      if (pi.total && (!r.total || pi.subtotal != null)) f.amount.value = pi.total.toFixed(2);
      itemTax = pi.tax || 0;
      if (pi.items.length >= (aiRead ? 1 : 2)) {
        // Anything the app can't place gets the store's usual category, so you only fix the exceptions.
        const cls = pi.items.map(i => (i.categoryId ? { ...i, group: /grocer/i.test(M.get(S, 'categories', M.get(S, 'categories', i.categoryId)?.parentId || i.categoryId)?.name || '') ? 'groceries' : '' } : { ...i, ...R.classifyItem(S, i.desc) }));
        const groc = cls.filter(c => c.group === 'groceries' && c.categoryId), mostlyGroc = groc.length * 2 >= cls.filter(c => c.categoryId).length && groc.length >= 2;
        const grocTop = mostlyGroc && (() => { const c = M.get(S, 'categories', groc[0].categoryId); return c?.parentId || c?.id; })();
        const storeCat = grocTop || sg.categoryId || (catTouched && f.categoryId.value) || '';
        items = cls.map(c => (c.categoryId ? c : storeCat ? { ...c, categoryId: storeCat, how: 'store' } : c));
        const cats = new Set(items.map(i => i.categoryId || '?'));
        // Keep the item list even when everything is one category — it's what the price book is built from.
        if (cats.size === 1 && !cats.has('?')) { const only = [...cats][0]; f.categoryId.value = only; t.categoryId = only; catTouched = true; }
        splitOn = true; renderItems(); rebuildFromItems();
      }
      const found = [r.total ? 'total' : null, r.date ? 'date' : null, r.merchant ? 'store' : null].filter(Boolean).join(', ') || 'nothing clear';
      body.querySelector('#scanMsg').className = 'hint ok';
      const nCats = items ? new Set(items.map(i => i.categoryId).filter(Boolean)).size : 0;
      if (items && splitOn) msg(`${aiRead ? '✨ Claude read' : '🔍 Built-in reader read'} ${found} and ${items.length} item${items.length === 1 ? '' : 's'}${nCats > 1 ? ` in ${nCats} categories — check the split below` : ' — check them below'}.${aiNote ? ' ' + aiNote : ''}`); else
      msg((aiRead ? '✨ ' : '') + (sg.rule ? `Read ${found}. Recognised “${sg.rule.merchant}” (learned from ${sg.rule.hits} receipt${sg.rule.hits > 1 ? 's' : ''}) — check and save.`
        : `Read ${found}. New store — pick the account & category once and I’ll remember them.`) + (aiNote ? ' ' + aiNote : ''));
    } catch (err) { msg('Could not read receipt: ' + err.message); }
  };

  // "Posted on card": the statement's posting day for the card this transaction touches (billing cycle, balance).
  const postedAcc = () => { const a = f.accountId.value, b = t.type === 'transfer' ? f.toAccountId.value : '';
    const isCard = id => id && X.accountKind(S, id) === 'card';
    return isCard(a) || t.posted?.[a] ? a : isCard(b) || t.posted?.[b] ? b : ''; };
  const showPosted = () => {
    const acc = postedAcc(), box = body.querySelector('#postedBox');
    box.hidden = !acc || t.type === 'mortgage';
    if (acc) { body.querySelector('#postedLbl').textContent = `Posted on ${M.accName(S, acc)}`; if (f.posted.dataset.acc !== acc) { f.posted.value = t.posted?.[acc] || ''; f.posted.dataset.acc = acc; } }
  };
  showPosted();
  f.accountId.addEventListener('change', showPosted); f.toAccountId.addEventListener('change', showPosted);
  body.querySelector('#ttype').addEventListener('click', () => setTimeout(showPosted));
  if (!isNew) body.querySelector('#del').onclick = () => { if (confirm(M.reimbursedOf(S, t.id) ? 'Delete this purchase? The money paid back for it will count as income again.' : 'Delete this transaction?')) { M.remove(S, 'transactions', t.id); closeSheet(); commit(); buzz('medium'); toast('Deleted'); } };
  f.onsubmit = e => {
    e.preventDefault();
    const amount = parseFloat(f.amount.value);
    if (!(amount > 0)) return toast('Enter an amount');
    const rec = {
      ...t, type: t.type, date: f.date.value, amount: M.round2(amount), accountId: f.accountId.value,
      note: fv(f, 'note'), desc: fv(f, 'desc')
    };
    rec.toAccountId = t.type === 'transfer' ? f.toAccountId.value : undefined;
    rec.categoryId = t.type === 'expense' || t.type === 'income' ? f.categoryId.value : undefined;
    rec.splits = undefined; rec.items = undefined; rec.itemTax = undefined;
    if (t.type === 'expense' && splitOn) {
      const lines = splits.filter(x => x.categoryId && +x.amount);
      const left = M.round2(M.round2(amount) - lines.reduce((a, x) => a + +x.amount, 0));
      if (lines.some(x => !x.categoryId) || splits.some(x => +x.amount && !x.categoryId)) return toast('Pick a category for every split line');
      if (Math.abs(left) >= 0.01) return toast(`Split lines must add up to the amount (${left > 0 ? fmt(left) + ' left' : fmt(-left) + ' over'})`, 4000);
      if (lines.length > 1) { rec.splits = lines.map(x => ({ categoryId: x.categoryId, amount: M.round2(+x.amount) })).sort((a, b) => b.amount - a.amount); rec.categoryId = rec.splits[0].categoryId; }
      else if (lines.length === 1) rec.categoryId = lines[0].categoryId;
      (items || []).filter(i => i.changed && i.categoryId && i.desc).forEach(i => R.learnItem(S, i.desc, i.categoryId));
      if (items?.length) { rec.items = items.map(i => ({ desc: i.desc || '', amount: M.round2(+i.amount || 0), categoryId: i.categoryId || '', ...(i.discount ? { discount: i.discount } : {}), ...(i.saving ? { saving: i.saving } : {}), ...(i.pb ? { pb: i.pb } : {}) })); rec.itemTax = itemTax || undefined; }
    }
    // Posting days: only for accounts this transaction still touches, never before the purchase date.
    {
      const keep = new Set([rec.accountId, rec.toAccountId].filter(Boolean)), pm = {};
      for (const [k, v] of Object.entries(t.posted || {})) if (keep.has(k) && v > rec.date) pm[k] = v;
      const pa = !body.querySelector('#postedBox').hidden && postedAcc();
      if (pa) {
        const v = f.posted.value;
        if (v && v < rec.date) return toast('The posted date can’t be before the purchase date', 3500);
        if (v && v > rec.date) pm[pa] = v; else delete pm[pa];
      }
      rec.posted = Object.keys(pm).length ? pm : undefined;
    }
    rec.mortgageId = t.type === 'mortgage' ? f.mortgageId.value : undefined;
    rec.prepayment = t.type === 'mortgage' ? f.prepayment.checked : undefined;
    rec.tag = t.type !== 'transfer' && f.tag.value ? f.tag.value : undefined;
    rec.hst = t.type !== 'transfer' && +f.hst.value > 0 ? M.round2(+f.hst.value) : undefined;
    if (t.type === 'transfer' && (!rec.toAccountId || rec.toAccountId === rec.accountId)) return toast('Choose a different “to” account');
    if (t.type === 'mortgage' && !rec.mortgageId) return toast('Add a mortgage first (More › Mortgages)');
    if (t.type === 'mortgage' && !payableAccount(rec.accountId)) return toast('Choose the bank account this payment comes out of', 3500);
    // Looks like one already saved on this account (e.g. a receipt typed in after the statement was imported)?
    if (isNew && (t.type === 'expense' || t.type === 'income') && rec.date <= today()) {
      const twin = M.lookAlikes(S, rec)[0];
      if (twin && !confirm(`This looks like one already on ${M.accName(S, rec.accountId)}:\n\n${twin.date} · ${twin.note || txLabel(twin)} · ${fmt(twin.amount)}${twin.imported ? ' (from a statement)' : ''}\n\nSave it anyway? (Cancel to go back and check.)`)) return;
    }
    // Already recorded? (e.g. the repeat payment added it from another account) — move that one instead of doubling it.
    if (isNew && t.type === 'mortgage') {
      const near = M.live(S, 'transactions').find(x => x.type === 'mortgage' && x.mortgageId === rec.mortgageId && Math.abs(+x.amount - rec.amount) < 0.01
        && Math.abs(M.parseYmd(x.date) - M.parseYmd(rec.date)) <= 5 * 864e5);
      if (near && confirm(`A ${fmt(near.amount)} payment on ${near.date} is already recorded${near.accountId !== rec.accountId ? `, taken from ${payableAccount(near.accountId) ? M.accName(S, near.accountId) : 'no bank account'}` : ''}.\n\nOK = use that payment${near.accountId !== rec.accountId ? ` and take it from ${M.accName(S, rec.accountId)}` : ''} (no second payment)\nCancel = add another payment`)) {
        Object.assign(near, { accountId: rec.accountId }); M.put(S, 'transactions', near); savedTxnId = near.id;
        toast(`Payment on ${near.date} now comes out of ${M.accName(S, rec.accountId)}`, 3500);
        closeSheet(); commit(); return;
      }
    }
    // money back for purchases
    rec.reimburses = undefined; rec.offsetCategoryId = undefined;
    let fullBack = false;
    if (t.type === 'income' && rfOn) {
      if (offsetOn) {
        rec.offsetCategoryId = body.querySelector('#rfCat')?.value || t.offsetCategoryId;
        if (!rec.offsetCategoryId) return toast('Choose the category this money back lowers');
      } else {
        const ls = [...links].filter(([, v]) => +v > 0).map(([id, v]) => ({ id, amount: M.round2(+v) }));
        if (!ls.length) return toast('Tick the purchase this pays back, or untick “Money back”');
        const cands = Object.fromEntries(M.refundCandidates(S, { id: t.id, amount: rec.amount, date: rec.date, reimburses: isNew ? [] : (M.get(S, 'transactions', t.id)?.reimburses || []) }, { months: 120 }).map(c => [c.t.id, c]));
        for (const l of ls) { const left = cands[l.id]?.left ?? 0; if (l.amount > left + 0.004) return toast(left > 0 ? `Only ${fmt(left)} is left to pay back on that purchase` : 'That purchase is dated after this money back', 3500); }
        if (ls.reduce((a, l) => a + l.amount, 0) > rec.amount + 0.004) return toast('Linked amounts are more than this amount');
        rec.reimburses = ls;
      }
      fullBack = !!rec.offsetCategoryId || Math.abs(rec.amount - rec.reimburses.reduce((a, l) => a + l.amount, 0)) < 0.005;
      if (fullBack) rec.categoryId = undefined;   // shows as "↩️ Money back"
    }
    rec.owed = undefined;
    if (t.type === 'expense' && body.querySelector('#owOn').checked) {
      const oa = M.round2(parseFloat(f.owAmt.value) || rec.amount), rem = f.owRem.value;
      if (oa > rec.amount + 0.004) return toast('Owed amount is more than the purchase');
      rec.owed = { who: fv(f, 'owWho'), amount: oa };
      const rd = rem === 'keep' ? t.owed?.remind : rem ? M.addDays(today(), +rem) : '';
      if (rd) rec.owed.remind = rd;
    }
    if (!fullBack && (t.type === 'expense' || t.type === 'income') && !rec.categoryId) return toast('Choose a category');
    if (rfMonths !== (S.settings.refundMonths || 6)) S.settings = { ...S.settings, refundMonths: rfMonths, updatedAt: Date.now() };
    L.lastAccountId = rec.accountId; saveLocal();
    if (t.type === 'expense' && rec.note) R.learn(S, rec.note, rec.accountId, rec.categoryId);
    const repeat = isNew && f.repeat.value;
    if (repeat) {
      const { id, date, posted, checked, seen, carry, ...template } = rec;
      const r = { id: M.uid(), freq: repeat, interval: 1, startDate: date, template };
      M.put(S, 'recurring', r);
      M.materialize(S);
      toast('Repeat payment created');
    } else { M.put(S, 'transactions', rec); savedTxnId = rec.id; if (rec.items || !isNew) { PB.syncFromTxn(S, rec); refreshStatCanQuietly(); } toast(rec.date > today() ? 'Scheduled ⏰' : rec.reimburses ? 'Saved — linked to the purchase ↩️' : 'Saved'); }
    closeSheet(); commit(); buzz('success');
  };
  sheetReturn = returnTo || null;
}
let savedTxnId = null;   // the transaction just saved, so the screen we go back to can show it
// Record money coming back for a purchase: a new income, already linked to it.
function gotPaid(id, back) {
  const e = M.get(S, 'transactions', id); if (!e) return;
  const left = M.owedLeft(S, e) || M.round2(e.amount - M.reimbursedOf(S, id));
  if (left <= 0.004) return toast('This purchase is already fully paid back');
  editTxn(null, { type: 'income', amount: left.toFixed(2), accountId: defaultAccount(), categoryId: '', note: e.owed?.who ? `${e.owed.who} paid back` : `Refund ${e.note || ''}`.trim(), reimburses: [{ id, amount: left }] }, { returnTo: back });
}

// ---------- recurring ----------
function listRecurring() {
  const rows = M.live(S, 'recurring').map(r => ({ r, next: M.nextDue(r, today(), 1)[0] || '' })).sort((a, b) => (a.next || '9').localeCompare(b.next || '9'));
  const total = rows.filter(x => x.r.template.type !== 'income' && !x.r.paused).reduce((a, x) => a + +x.r.template.amount, 0);
  const body = openSheet('Repeat payments', `<div class="list">${rows.map(({ r, next }) => `<div class="li" data-act="editRule" data-id="${r.id}">
      <div style="min-width:80px"><b>${next || '—'}</b><small>${M.FREQS[r.freq]}</small></div>
      <div class="grow">${esc(r.template.note || txLabel(r.template))}${r.paused ? ' <span class="sub2">(paused)</span>' : ''}${r.gcalEventId ? ' 🔔' : ''}<small>${esc(M.accName(S, r.template.accountId))} · ${esc(txLabel(r.template))}</small></div>
      <span class="${r.template.type === 'income' ? 'inc' : 'exp'}">${fmt(r.template.amount)}</span></div>`).join('') || '<div class="empty">No repeat payments yet.</div>'}</div>
    <div class="hint">Total per occurrence (expenses): ${fmt(total)}. 🔔 = Google Calendar reminder on.</div>
    <div class="row"><button class="primary" id="addR">+ Add repeat payment</button></div>`);
  body.querySelector('#addR').onclick = () => editRecurring();
}
function editRecurring(r) {
  const isNew = !r;
  r = r ? JSON.parse(JSON.stringify(r)) : { id: M.uid(), freq: 'monthly', interval: 1, startDate: today(), template: { type: 'expense', amount: '', accountId: defaultAccount(), note: '' } };
  const t = r.template;
  const nexts = isNew ? [] : M.nextDue(r, today(), 4);
  const body = openSheet(isNew ? 'New repeat payment' : 'Edit repeat payment', `
    <div class="seg" id="ttype">${['expense', 'income', 'transfer', 'mortgage'].map(x => `<button type="button" data-type="${x}" class="${t.type === x ? 'on' : ''}">${cap(x)}</button>`).join('')}</div>
    <form id="f">
      <label>Name / note<input name="note" value="${esc(t.note)}" placeholder="e.g. Internet bill" required></label>
      <div class="two"><label>Amount<input type="text" inputmode="decimal" data-money autocomplete="off" name="amount" value="${t.amount}" required></label>
      <label>Repeats<select name="freq">${freqOptions(r.freq)}</select></label></div>
      <div class="two"><label>First / next due date<input type="date" name="startDate" value="${r.startDate}" required></label>
      <label>End date (optional)<input type="date" name="endDate" value="${r.endDate || ''}"></label></div>
      <label><span class="lbl-acc">Account</span><select name="accountId">${accountOptions(t.accountId)}</select></label>
      <label class="f-to">To account<select name="toAccountId">${accountOptions(t.toAccountId, { allowEmpty: true })}</select></label>
      <label class="f-cat">Category<select name="categoryId"></select></label>
      <label class="f-mort">Mortgage<select name="mortgageId">${mortgageOptions(t.mortgageId)}</select></label>
      <label>When it's due<select name="mode"><option value="auto" ${r.mode !== 'remind' ? 'selected' : ''}>Post it automatically (fixed amount / auto-debit)</option><option value="remind" ${r.mode === 'remind' ? 'selected' : ''}>Remind me to add it (amount varies, e.g. utilities)</option></select></label>
      <label class="check"><input type="checkbox" name="gcal" ${r.gcalEventId ? 'checked' : ''}> 🔔 Google Calendar reminder (${S.settings.remindDays ?? 3} days before + on the day)</label>
      ${!isNew ? `<label class="check"><input type="checkbox" name="paused" ${r.paused ? 'checked' : ''}> Paused</label>` : ''}
      ${isNew ? `<label class="check f-back"><input type="checkbox" name="backfill"> Also create past occurrences since the start date</label>` : ''}
      ${nexts.length ? `<div class="hint">Next: ${nexts.join(' · ')}</div>` : ''}
      <div class="hint">Scheduled amounts appear on the calendar but only hit your balances on the due date.</div>
      <div class="row"><button class="primary">Save</button>${!isNew ? '<button type="button" id="del" class="danger">Delete</button>' : ''}</div>
    </form>`);
  const f = body.querySelector('#f');
  function applyType() {
    const ty = t.type;
    body.querySelectorAll('#ttype button').forEach(b => b.classList.toggle('on', b.dataset.type === ty));
    body.querySelectorAll('.f-to').forEach(e => e.classList.toggle('hidden-f', ty !== 'transfer'));
    body.querySelectorAll('.f-cat').forEach(e => e.classList.toggle('hidden-f', ty === 'transfer' || ty === 'mortgage'));
    body.querySelectorAll('.f-mort').forEach(e => e.classList.toggle('hidden-f', ty !== 'mortgage'));
    body.querySelector('.lbl-acc').textContent = ty === 'transfer' ? 'From account' : ty === 'mortgage' ? 'Paid from' : 'Account';
    f.categoryId.innerHTML = categoryOptions(ty === 'income' ? 'income' : 'expense', t.categoryId);
  }
  body.querySelector('#ttype').onclick = e => { const b = e.target.closest('button'); if (b) { t.type = b.dataset.type; applyType(); } };
  f.categoryId.onchange = () => (t.categoryId = f.categoryId.value);
  applyType();
  if (!isNew) body.querySelector('#del').onclick = async () => {
    if (!confirm('Delete this repeat payment? Past transactions it already created are kept.')) return;
    if (r.gcalEventId) { try { await Sync.deleteReminder(r.gcalEventId, L.clientId); } catch (e) { toast('Calendar: ' + e.message); } }
    M.remove(S, 'recurring', r.id); closeSheet(); commit(); toast('Deleted');
  };
  f.onsubmit = async e => {
    e.preventDefault();
    const amount = parseFloat(f.amount.value); if (!(amount > 0)) return toast('Enter an amount');
    Object.assign(t, { amount: M.round2(amount), note: fv(f, 'note'), accountId: f.accountId.value });
    t.toAccountId = t.type === 'transfer' ? f.toAccountId.value : undefined;
    t.categoryId = t.type === 'expense' || t.type === 'income' ? f.categoryId.value : undefined;
    t.mortgageId = t.type === 'mortgage' ? f.mortgageId.value : undefined;
    if ((t.type === 'expense' || t.type === 'income') && !t.categoryId) return toast('Choose a category');
    if (t.type === 'mortgage' && !t.mortgageId) return toast('Add a mortgage first');
    if (t.type === 'transfer' && (!t.toAccountId || t.toAccountId === t.accountId)) return toast('Choose a different “to” account');
    const startChanged = r.startDate !== f.startDate.value || r.freq !== f.freq.value;
    r.freq = f.freq.value; r.startDate = f.startDate.value; r.endDate = f.endDate.value || undefined; r.mode = f.mode.value;
    if (!isNew) r.paused = f.paused.checked;
    if (isNew || startChanged) {
      // Don't flood the past with entries unless asked.
      if (r.startDate < today() && !(isNew && f.backfill.checked)) r.materializedThrough = M.addDays(today(), -1);
      else if (isNew) delete r.materializedThrough;
    }
    const wantCal = f.gcal.checked;
    M.put(S, 'recurring', r); M.materialize(S);
    closeSheet(); commit();
    try {
      if (wantCal) { r.gcalEventId = await Sync.upsertReminder(S, r, L.clientId, S.settings.remindDays ?? 3); M.put(S, 'recurring', r); commit(); toast('Saved + Google Calendar reminder 🔔'); }
      else if (r.gcalEventId) { await Sync.deleteReminder(r.gcalEventId, L.clientId); delete r.gcalEventId; M.put(S, 'recurring', r); commit(); toast('Saved, calendar reminder removed'); }
      else toast('Saved');
    } catch (err) { toast('Saved, but calendar failed: ' + err.message, 5000); }
  };
}

// ---------- mortgages ----------
function listMortgages() {
  const { bal } = M.mortgageSplits(S);
  const ms = M.live(S, 'mortgages');
  const body = openSheet('Mortgages', `<div class="list">${ms.map(m => `<div class="li" data-act="openMortgage" data-id="${m.id}"><div class="grow">${esc(m.name)}<small>${m.rate}% · ${M.MORT_FREQ[m.frequency]} ${fmt(m.payment)}</small></div><span class="exp">${fmt(bal[m.id])}</span><span class="chev">›</span></div>`).join('') || '<div class="empty">No mortgage yet.</div>'}</div>
    <div class="row"><button class="primary" id="addM">+ Add mortgage</button></div>`);
  body.querySelector('#addM').onclick = () => editMortgage();
}
function editMortgage(m) {
  const isNew = !m;
  const expCats = M.live(S, 'categories').filter(c => c.type === 'expense');
  const home = expCats.find(c => !c.parentId && /mortgage/i.test(c.name));
  m = m ? { ...m } : {
    id: M.uid(), name: 'Home mortgage', lender: '', principal: '', startDate: today(), rate: '', compounding: 'semiannual',
    frequency: 'biweekly', payment: '', amortYears: 25, termEnd: '', categoryId: home?.id,
    interestCategoryId: expCats.find(c => c.parentId === home?.id && /interest/i.test(c.name))?.id,
    principalCategoryId: expCats.find(c => c.parentId === home?.id && /principal/i.test(c.name))?.id
  };
  const body = openSheet(isNew ? 'Add mortgage' : 'Edit mortgage', `<form id="f">
    <div class="two"><label>Name<input name="name" value="${esc(m.name)}" required></label><label>Lender<input name="lender" value="${esc(m.lender)}" placeholder="First National"></label></div>
    <div class="two"><label>Balance owing<input type="text" inputmode="decimal" data-money autocomplete="off" name="principal" value="${m.principal}" required></label>
    <label>…as of date<input type="date" name="startDate" value="${m.startDate}" required></label></div>
    <div class="hint">Use the balance from your latest mortgage statement. Payments after this date reduce it automatically.</div>
    <div class="two"><label>Interest rate %<input type="text" inputmode="decimal" data-money="rate" autocomplete="off" name="rate" value="${m.rate}" required></label>
    <label>Rate type<select name="compounding"><option value="semiannual" ${m.compounding === 'semiannual' ? 'selected' : ''}>Fixed (semi-annual compounding)</option><option value="monthly" ${m.compounding === 'monthly' ? 'selected' : ''}>Variable (monthly compounding)</option></select></label></div>
    <div class="two"><label>Payment frequency<select name="frequency">${Object.entries(M.MORT_FREQ).map(([k, v]) => `<option value="${k}" ${k === m.frequency ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label>Remaining amortization (yrs)<input type="number" step="0.5" name="amortYears" value="${m.amortYears || ''}"></label></div>
    <div class="two"><label>Payment amount<input type="text" inputmode="decimal" data-money autocomplete="off" name="payment" value="${m.payment}" required></label>
    <label>&nbsp;<button type="button" id="calc" class="secondary" style="width:100%;margin-top:4px">Calculate</button></label></div>
    <label>Term renewal date (optional)<input type="date" name="termEnd" value="${m.termEnd || ''}"></label>
    <label>Purpose of payments (for the rental report)<select name="tag"><option value="">Personal</option><option value="rental-shared" ${m.defaultTag === 'rental-shared' ? 'selected' : ''}>🏠 Shared home cost — interest counted at rental %</option><option value="rental" ${m.defaultTag === 'rental' ? 'selected' : ''}>🏘️ Rental property (100%)</option></select></label>
    ${isNew ? `<label>Paid from<select name="payFrom">${accountOptions(defaultAccount())}</select></label>
      <label class="check"><input type="checkbox" name="mkRepeat" checked> Create the repeating payment</label>
      <label>First payment after the balance date<input type="date" name="firstPay" value="${M.addDays(today(), 1)}"></label>` : ''}
    <div class="row"><button class="primary">Save</button>${!isNew ? '<button type="button" id="del" class="danger">Delete</button>' : ''}</div></form>`);
  const f = body.querySelector('#f');
  body.querySelector('#calc').onclick = () => {
    const p = M.paymentFor(+f.principal.value, +f.rate.value, f.compounding.value, f.frequency.value, +f.amortYears.value || 25);
    if (isFinite(p)) f.payment.value = p.toFixed(2);
  };
  if (!isNew) body.querySelector('#del').onclick = () => {
    if (!confirm('Delete this mortgage? Its payment transactions stay but will no longer be split.')) return;
    M.remove(S, 'mortgages', m.id); if (m.accountId) M.remove(S, 'accounts', m.accountId); closeSheet(); commit();
  };
  f.onsubmit = e => {
    e.preventDefault();
    Object.assign(m, {
      name: fv(f, 'name'), lender: fv(f, 'lender'), principal: M.round2(+f.principal.value), startDate: f.startDate.value,
      rate: +f.rate.value, compounding: f.compounding.value, frequency: f.frequency.value, payment: M.round2(+f.payment.value),
      amortYears: +f.amortYears.value || undefined, termEnd: f.termEnd.value || undefined, defaultTag: f.tag.value || undefined
    });
    if (!(m.principal > 0 && m.payment > 0)) return toast('Enter balance and payment');
    if (!m.accountId || !M.get(S, 'accounts', m.accountId)) {
      let g = M.live(S, 'groups').find(g => g.kind === 'liability') || M.put(S, 'groups', { id: M.uid(), name: 'Loan', kind: 'liability', order: 99 });
      m.accountId = M.put(S, 'accounts', { id: M.uid(), groupId: g.id, name: m.name, opening: 0, includeInTotals: true, mortgageAccount: true }).id;
    } else { const a = M.get(S, 'accounts', m.accountId); a.name = m.name; M.put(S, 'accounts', a); }
    M.put(S, 'mortgages', m);
    if (isNew && f.mkRepeat.checked) {
      const freq = { monthly: 'monthly', biweekly: 'biweekly', accelBiweekly: 'biweekly', weekly: 'weekly', semimonthly: 'monthly' }[m.frequency];
      M.put(S, 'recurring', { id: M.uid(), freq, interval: 1, startDate: f.firstPay.value, materializedThrough: f.firstPay.value <= today() ? M.addDays(f.firstPay.value, -1) : undefined,
        template: { type: 'mortgage', amount: m.payment, accountId: f.payFrom.value, mortgageId: m.id, note: m.lender || m.name } });
      if (m.frequency === 'semimonthly') toast('Semi-monthly: add a second repeat on the 15th in Repeat payments', 5000);
      M.materialize(S);
    }
    closeSheet(); commit(); mortgageDetail(m);
  };
}
function mortgageDetail(m) {
  m = M.get(S, 'mortgages', m.id) || m;
  const t0 = today();
  const Lg = M.mortgageLedger(S, m, t0);
  const lastDate = Lg.rows.length ? Lg.rows[Lg.rows.length - 1].date : m.startDate;
  const rec = M.live(S, 'recurring').find(r => r.template?.type === 'mortgage' && r.template.mortgageId === m.id && !r.paused);
  const firstDate = (rec && M.nextDue(rec, t0, 1)[0]) || (m.nextDue > t0 ? m.nextDue : null);
  const pr = M.project(m, Lg.balance, lastDate, 0, t0, firstDate);
  const pays = Lg.rows.filter(r => !r.checkpoint);
  const rate = M.rateOn(m, t0);
  const yr = t0.slice(0, 4);
  const ytd = pays.filter(r => r.date.startsWith(yr));
  const ytdI = ytd.reduce((a, r) => a + r.interest, 0), ytdP = ytd.reduce((a, r) => a + r.principal, 0);
  const next = pr.rows[0];
  const payoff = pr.never ? 'Never — payment too low' : `${MONTHS[+pr.payoffDate.slice(5, 7) - 1]} ${pr.payoffDate.slice(0, 4)}`;
  const body = openSheet(m.name, `
    <div class="cards">
      <div class="card wide"><small>Balance owing</small><b class="exp" style="font-size:24px">${fmt(Lg.balance)}</b><small>${m.lender ? esc(m.lender) + ' · ' : ''}${rate}% ${m.compounding === 'monthly' ? 'variable' : 'fixed'} · ${M.MORT_FREQ[m.frequency]} ${fmt(m.payment)}</small></div>
      <div class="card"><small>Next payment split</small><b>${next ? `P ${fmt(next.principal)}` : '—'}</b><small>${next ? `I ${fmt(next.interest)}` : ''}</small></div>
      <div class="card"><small>Payoff at this pace</small><b>${payoff}</b><small>${pr.never ? '' : `${pr.periods} payments`}</small></div>
      <div class="card"><small>Interest paid ${yr}</small><b class="exp">${fmt(ytdI)}</b><small>Principal ${fmt(ytdP)}</small></div>
      <div class="card"><small>Interest remaining</small><b>${pr.never ? '—' : fmt(pr.totalInterest)}</b><small>Tracked paid: ${fmt(Lg.interestPaid)}</small></div>
      ${m.termEnd ? `<div class="card wide"><small>Term renewal</small><b>${m.termEnd}</b><small>${Math.max(0, Math.round((M.parseYmd(m.termEnd) - M.parseYmd(t0)) / 86400000))} days away — projected balance then: ${fmt((pr.rows.filter(r => r.date <= m.termEnd).pop() || { balance: Lg.balance }).balance)}</small></div>` : ''}
    </div>
    <div class="btnrow">
      <button class="secondary" id="pay">Record payment</button><button class="secondary" id="pre">Prepayment</button>
      <button class="secondary" id="rate">Rate change</button><button class="secondary" id="edit">Edit</button>
      <button class="secondary" id="link">Link past payments</button><button class="secondary" id="doc">Import lender PDF</button>
    </div>
    ${(() => {   // where the money comes from: payments with no real bank account don't reduce any balance
      const bad = M.live(S, 'transactions').filter(x => x.type === 'mortgage' && x.mortgageId === m.id && x.date <= t0 && !payableAccount(x.accountId));
      const recBad = rec && !payableAccount(rec.template.accountId);
      const usual = Object.entries(M.live(S, 'transactions').filter(x => x.type === 'mortgage' && x.mortgageId === m.id && payableAccount(x.accountId))
        .reduce((o, x) => (o[x.accountId] = (o[x.accountId] || 0) + 1, o), {})).sort((a, b) => b[1] - a[1])[0]?.[0] || defaultAccount();
      return (bad.length || recBad ? `<div class="banner">⚠ ${bad.length ? `${bad.length} payment${bad.length > 1 ? 's are' : ' is'} not taken from any bank account${bad.length <= 3 ? ` (${bad.map(x => x.date).join(', ')})` : ''}, so no balance went down.` : ''}${recBad ? ' The repeat payment has no bank account either.' : ''}
        <label style="margin:6px 0">Take ${bad.length > 1 || (bad.length && recBad) ? 'them' : 'it'} from<select id="fixAcc">${accountOptions(usual)}</select></label><button class="primary" id="fixPay" style="width:100%">Fix</button></div>` : '') +
        (rec ? `<div class="hint pad" style="padding-top:0">🔁 Repeat payment: ${fmt(rec.template.amount)} ${M.FREQS[rec.freq] || ''} from <b>${payableAccount(rec.template.accountId) ? esc(M.accName(S, rec.template.accountId)) : '⚠ no bank account'}</b> · <a href="#" id="chgPayer">change</a></div>` : '');
    })()}
    ${!rec ? `<div class="banner">No repeat payment is set up for this mortgage yet${firstDate ? ` (next due ${firstDate})` : ''}. <button class="secondary" id="mkrec" style="padding:4px 10px">Create it</button></div>` : ''}
    <div class="section-title">What if I pay extra each payment?</div>
    <div class="pad" style="padding-top:0"><div class="two"><input type="text" inputmode="decimal" data-money autocomplete="off" id="extra" placeholder="Extra $ per payment"><div id="whatif" class="hint" style="margin:10px 0 0"></div></div></div>
    ${m.annual && Object.keys(m.annual).length ? `<div class="section-title">From your lender's annual statements</div>
    <div class="tablewrap"><table><tr><th>Year</th><th>Paid</th><th>Interest</th><th>Principal</th><th>Year-end balance</th></tr>
      ${Object.entries(m.annual).sort().reverse().map(([y, a]) => `<tr><td>${y}</td><td>${fmt(a.paid)}</td><td>${fmt(a.interest)}</td><td>${fmt(a.principal)}</td><td>${fmt(a.closing)}</td></tr>`).join('')}</table></div>` : ''}
    <div class="section-title">Payment history (${pays.length})</div>
    <div class="hint pad" style="padding-top:0">Tap a payment to edit it, e.g. to change the account it came out of.</div>
    <div class="tablewrap"><table><tr><th>Date</th><th>Paid</th><th>From</th><th>Interest</th><th>Principal</th><th>Balance</th></tr>
      ${[...Lg.rows].reverse().slice(0, 80).map(r => { if (r.checkpoint) return `<tr><td>${r.date} 📄</td><td colspan="4" style="text-align:left">${esc(r.note)}${Math.abs(r.adjust) >= 0.01 ? ` (true-up ${r.adjust > 0 ? '+' : ''}${fmt(r.adjust)})` : ' ✓ matches'}</td><td>${fmt(r.balance)}</td></tr>`;
        const tx = M.get(S, 'transactions', r.txnId), ok = tx && payableAccount(tx.accountId);
        return `<tr data-ptx="${r.txnId}" style="cursor:pointer"><td>${r.date}${r.prepayment ? ' ⚡' : ''}</td><td>${fmt(r.payment)}</td><td style="text-align:left;white-space:nowrap">${ok ? esc(M.accName(S, tx.accountId)) : '<span class="exp">⚠ none</span>'}</td><td>${fmt(r.interest)}</td><td>${fmt(r.principal)}</td><td>${fmt(r.balance)}</td></tr>`; }).join('') || '<tr><td colspan="6">No payments recorded after the start date yet — use “Link past payments”.</td></tr>'}</table></div>
    <div class="section-title">Upcoming schedule${pr.rows[0]?.lender ? ' (from your lender)' : ''}</div>
    <div class="hint pad" style="padding-top:0">Future payments are shown as scheduled only — they never reduce today's balances or count in monthly totals until the payment date.</div>
    <div class="tablewrap"><table><tr><th>Date</th><th>Interest</th><th>Principal</th><th>Balance</th></tr>
      ${pr.rows.slice(0, 60).map(r => `<tr><td>${r.date}</td><td>${fmt(r.interest)}</td><td>${fmt(r.principal)}</td><td>${fmt(r.balance)}</td></tr>`).join('')}</table></div>
    ${(m.rateChanges || []).length ? `<div class="hint pad">Terms history: ${[...(m.rateChanges || [])].sort((a, b) => a.date.localeCompare(b.date)).map(c => `${c.date} → ${c.rate ? c.rate + '%' : ''}${c.frequency ? ' ' + M.MORT_FREQ[c.frequency] : ''}${c.payment ? ' ' + fmt(c.payment) : ''}`).join(' · ')}</div>` : ''}
    <div class="hint pad">Interest is calculated per payment using Canadian rules (fixed rates compound semi-annually). Balances from lender statements are used as checkpoints, so the tracked balance always lines up with your statements.</div>`);
  const pay = { type: 'mortgage', mortgageId: m.id, amount: m.payment, note: m.lender || m.name };
  const backM = () => mortgageDetail(M.get(S, 'mortgages', m.id) || m);
  body.querySelector('#pay').onclick = () => editTxn(null, pay, { returnTo: backM });
  body.querySelector('#pre').onclick = () => editTxn(null, { ...pay, amount: '', prepayment: true, note: 'Mortgage prepayment' }, { returnTo: backM });
  body.querySelector('#edit').onclick = () => editMortgage(m);
  body.querySelectorAll('[data-ptx]').forEach(el => (el.onclick = () => { const x = M.get(S, 'transactions', el.dataset.ptx); if (x) editTxn(x, {}, { returnTo: backM }); }));
  body.querySelector('#fixPay')?.addEventListener('click', () => {
    const to = body.querySelector('#fixAcc').value; if (!payableAccount(to)) return toast('Choose a bank account');
    let n = 0;
    for (const x of M.live(S, 'transactions')) if (x.type === 'mortgage' && x.mortgageId === m.id && !payableAccount(x.accountId)) { x.accountId = to; M.put(S, 'transactions', x); n++; }
    if (rec && !payableAccount(rec.template.accountId)) { rec.template = { ...rec.template, accountId: to }; M.put(S, 'recurring', rec); }
    commit(); toast(`${n ? `${n} payment${n > 1 ? 's' : ''}` : 'Repeat payment'} now come${n === 1 ? 's' : ''} out of ${M.accName(S, to)}`, 3500); mortgageDetail(m);
  });
  body.querySelector('#chgPayer')?.addEventListener('click', e => {
    e.preventDefault();
    const b2 = openSheet('Mortgage paid from', `<label>Bank account the payments come out of<select id="np">${accountOptions(payableAccount(rec.template.accountId) ? rec.template.accountId : defaultAccount())}</select></label>
      <label class="check"><input type="checkbox" id="npPast"> Also move payments from <input type="date" id="npFrom" value="${M.addDays(t0, -30)}" style="width:auto;display:inline-block;margin:0 4px"> onward</label>
      <button class="primary" id="npGo" style="width:100%">Save</button>`);
    sheetReturn = backM;
    b2.querySelector('#npGo').onclick = () => {
      const to = b2.querySelector('#np').value; if (!payableAccount(to)) return toast('Choose a bank account');
      rec.template = { ...rec.template, accountId: to }; M.put(S, 'recurring', rec);
      let n = 0;
      if (b2.querySelector('#npPast').checked) { const from = b2.querySelector('#npFrom').value;
        for (const x of M.live(S, 'transactions')) if (x.type === 'mortgage' && x.mortgageId === m.id && x.date >= from && x.date <= t0 && x.accountId !== to) { x.accountId = to; M.put(S, 'transactions', x); n++; } }
      commit(); toast(`Repeat payment now from ${M.accName(S, to)}${n ? ` · ${n} past payment${n > 1 ? 's' : ''} moved` : ''}`, 3500); closeSheet();
    };
  });
  body.querySelector('#link').onclick = () => linkMortgagePayments(m);
  body.querySelector('#mkrec')?.addEventListener('click', () => {
    const payers = {}; M.live(S, 'transactions').filter(t => t.type === 'mortgage' && t.mortgageId === m.id).forEach(t => (payers[t.accountId] = (payers[t.accountId] || 0) + 1));
    const payer = Object.entries(payers).sort((a, b) => b[1] - a[1])[0]?.[0] || defaultAccount();
    const freq = { monthly: 'monthly', biweekly: 'biweekly', accelBiweekly: 'biweekly', weekly: 'weekly', semimonthly: 'monthly' }[m.frequency] || 'monthly';
    const start = firstDate || M.addDays(t0, 1);
    M.put(S, 'recurring', { id: M.uid(), freq, interval: 1, startDate: start, materializedThrough: t0, template: { type: 'mortgage', amount: m.payment, accountId: payer, mortgageId: m.id, note: m.lender || m.name } });
    commit(); toast(`Repeat payment created from ${M.accName(S, payer)}`); mortgageDetail(m);
  });
  body.querySelector('#doc').onclick = () => importStatement();
  body.querySelector('#rate').onclick = () => {
    const d = prompt('Date the new rate starts (YYYY-MM-DD)', t0); if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    const r = parseFloat(prompt('New annual rate %', rate)); if (!(r >= 0)) return;
    const pmt = prompt('New payment amount (leave as is if unchanged)', m.payment);
    m.rateChanges = [...(m.rateChanges || []), { date: d, rate: r }];
    if (pmt && +pmt > 0) m.payment = M.round2(+pmt);
    M.put(S, 'mortgages', m); commit(); mortgageDetail(m);
  };
  body.querySelector('#extra').oninput = e => {
    const x = +e.target.value; const out = body.querySelector('#whatif');
    if (!(x > 0) || pr.never) return (out.textContent = '');
    const p2 = M.project(m, Lg.balance, lastDate, x, t0, firstDate || pr.rows[0]?.date);
    const months = Math.round((M.parseYmd(pr.payoffDate) - M.parseYmd(p2.payoffDate)) / (86400000 * 30.44));
    out.innerHTML = `Paid off <b>${MONTHS[+p2.payoffDate.slice(5, 7) - 1]} ${p2.payoffDate.slice(0, 4)}</b> (${months} months sooner), saving <b class="inc">${fmt(pr.totalInterest - p2.totalInterest)}</b> interest.`;
  };
}

// ---------- categories ----------
function listCategories(type = 'expense') {
  const cats = M.live(S, 'categories').filter(c => c.type === type).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const body = openSheet('Categories', `<div class="seg" id="ct"><button data-t="income" class="${type === 'income' ? 'on' : ''}">Income</button><button data-t="expense" class="${type === 'expense' ? 'on' : ''}">Expenses</button></div>
    <div class="list">${cats.filter(c => !c.parentId).map(p => `<div class="li" data-cat="${p.id}"><div class="grow">${esc((p.emoji || '') + ' ' + p.name)}</div><span class="chev">›</span></div>` +
      cats.filter(c => c.parentId === p.id).map(c => `<div class="li" data-cat="${c.id}" style="padding-left:40px"><div class="grow">↳ ${esc(c.name)}</div><span class="chev">›</span></div>`).join('')).join('')}</div>
    <div class="row"><button class="primary" id="add">+ Add category</button></div>
    <div class="btnrow" style="padding:8px 0 0"><button class="secondary" id="pack">✨ Add suggested categories</button><button class="secondary" id="dd">🧹 Merge duplicates</button></div>`);
  body.querySelector('#pack').onclick = () => suggestedCategories(type);
  body.querySelector('#dd').onclick = () => { const r = M.dedupe(S); commit(); toast(r.categories ? `Merged ${r.categories} duplicate categor${r.categories === 1 ? 'y' : 'ies'}` : 'No duplicates found'); listCategories(type); };
  body.querySelector('#ct').onclick = e => { const b = e.target.closest('button'); if (b) listCategories(b.dataset.t); };
  body.querySelectorAll('[data-cat]').forEach(el => (el.onclick = () => editCategory(M.get(S, 'categories', el.dataset.cat), type)));
  body.querySelector('#add').onclick = () => editCategory(null, type);
}
function editCategory(c, type) {
  const isNew = !c; c = c ? { ...c } : { id: M.uid(), type, name: '', emoji: '', parentId: null, order: S.categories.length };
  const parents = M.live(S, 'categories').filter(x => x.type === c.type && !x.parentId && x.id !== c.id);
  const body = openSheet(isNew ? 'Add category' : 'Edit category', `<form id="f">
    <div class="two"><label>Emoji<input name="emoji" value="${esc(c.emoji)}" maxlength="4"></label><label>Name<input name="name" value="${esc(c.name)}" required></label></div>
    <label>Subcategory of<select name="parentId"><option value="">— Main category —</option>${parents.map(p => `<option value="${p.id}" ${p.id === c.parentId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
    <label>Default purpose<select name="tag"><option value="">Personal / none</option>${Object.entries(X.TAGS).filter(([k]) => k !== 'personal').map(([k, v]) => `<option value="${k}" ${c.defaultTag === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
    ${c.type === 'expense' ? `<label>Monthly budget (main categories)<input name="budget" type="text" inputmode="decimal" data-money autocomplete="off" value="${c.budget || ''}" placeholder="none"></label>` : ''}
    <div class="row"><button class="primary">Save</button>${!isNew ? '<button type="button" id="del" class="danger">Delete</button>' : ''}</div></form>`);
  const f = body.querySelector('#f');
  if (!isNew) body.querySelector('#del').onclick = () => {
    if (!confirm('Delete category? Existing transactions will show as Uncategorized.')) return;
    M.remove(S, 'categories', c.id); M.live(S, 'categories').filter(x => x.parentId === c.id).forEach(x => M.remove(S, 'categories', x.id));
    commit(); listCategories(c.type);
  };
  f.onsubmit = e => { e.preventDefault(); Object.assign(c, { name: fv(f, 'name'), emoji: fv(f, 'emoji'), parentId: f.parentId.value || null, defaultTag: f.tag.value || undefined, budget: f.budget && +f.budget.value > 0 ? +f.budget.value : undefined }); M.put(S, 'categories', c); commit(); listCategories(c.type); };
}

// ---------- accounts & groups ----------
function manageAccounts() {
  const b = M.balances(S);
  const body = openSheet('Accounts & groups', sortedGroups().map(g => `<div class="grouphead"><span data-g="${g.id}" style="cursor:pointer">${esc(g.name)} ✎</span></div><div class="list">` +
    M.live(S, 'accounts').filter(a => a.groupId === g.id && !a.mortgageAccount).map(a => `<div class="li" data-a="${a.id}"><div class="grow">${esc(a.name)}${a.hidden ? ' <span class="sub2">(hidden)</span>' : ''}</div><span>${fmt(b[a.id])}</span><span class="chev">›</span></div>`).join('') + '</div>').join('') +
    `<div class="row"><button class="primary" id="addA">+ Account</button><button class="secondary" id="addG">+ Group</button></div>`);
  body.querySelectorAll('[data-a]').forEach(el => (el.onclick = () => editAccount(M.get(S, 'accounts', el.dataset.a))));
  body.querySelectorAll('[data-g]').forEach(el => (el.onclick = () => editGroup(M.get(S, 'groups', el.dataset.g))));
  body.querySelector('#addA').onclick = () => editAccount();
  body.querySelector('#addG').onclick = () => editGroup();
}
function editAccount(a) {
  const isNew = !a;
  a = a ? { ...a } : { id: M.uid(), groupId: sortedGroups()[1]?.id || sortedGroups()[0]?.id, name: '', opening: 0, includeInTotals: true };
  const cur = M.balances(S)[a.id] ?? 0;
  const body = openSheet(isNew ? 'Add account' : 'Edit account', `<form id="f">
    <label>Group<select name="groupId">${sortedGroups().map(g => `<option value="${g.id}" ${g.id === a.groupId ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
    <label>Name<input name="name" value="${esc(a.name)}" required></label>
    <label>Current balance (negative for money owed, e.g. card or loan)<input type="text" inputmode="decimal" data-money="signed" autocomplete="off" name="balance" value="${M.round2(cur)}"></label>
    <label>Card / account number endings<input name="numbers" inputmode="numeric" placeholder="e.g. 1234, 5678" value="${esc(I.accountEndings(a).join(', '))}"></label>
    <div class="hint" style="margin-top:-4px">Last 4 digits of every card/account number on this account — used to pick the right account for statements, CSVs, receipts and transfers.</div>
    <div class="two"><label>Statement day (cards)<input type="number" min="1" max="31" name="statementDay" value="${a.statementDay || ''}"></label>
    <label>Payment due (days after statement)<input type="number" min="1" max="40" name="dueDays" value="${a.dueDays || ''}" placeholder="learned"></label></div>
    <label>Default purpose of its transactions<select name="tag"><option value="">Personal / none</option>${Object.entries(X.TAGS).filter(([k]) => k !== 'personal').map(([k, v]) => `<option value="${k}" ${a.defaultTag === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
    <label>Name on bank statements (multi-account PDFs)<input name="labels" value="${esc((a.statementLabels || []).join('; '))}" placeholder="e.g. Chequing 0"></label>
    ${accountCycleInfo(a)}
    <label class="check"><input type="checkbox" name="inc" ${a.includeInTotals !== false ? 'checked' : ''}> Include in totals</label>
    <label class="check"><input type="checkbox" name="hidden" ${a.hidden ? 'checked' : ''}> Hide account</label>
    <div class="row"><button class="primary">Save</button>${!isNew ? '<button type="button" id="del" class="danger">Delete</button>' : ''}</div></form>`);
  const f = body.querySelector('#f');
  if (!isNew) body.querySelector('#del').onclick = () => { if (confirm('Delete account? Its transactions stay in history.')) { M.remove(S, 'accounts', a.id); closeSheet(); commit(); } };
  f.onsubmit = e => {
    e.preventDefault();
    const target = parseFloat(f.balance.value) || 0;
    // Setting the "current balance" adjusts the opening balance so history stays intact.
    a.opening = M.round2((+a.opening || 0) + (target - cur));
    Object.assign(a, { groupId: f.groupId.value, name: fv(f, 'name'), statementDay: +f.statementDay.value || undefined, dueDays: +f.dueDays.value || undefined,
      numbers: fv(f, 'numbers') || undefined, cardLast4: undefined, defaultTag: f.tag.value || undefined, statementLabels: fv(f, 'labels').split(';').map(x => x.trim()).filter(Boolean),
      includeInTotals: f.inc.checked, hidden: f.hidden.checked });
    M.put(S, 'accounts', a); closeSheet(); commit(); toast('Account saved');
  };
}
function accountCycleInfo(a) {
  if (I.accountKind(S, a.id) !== 'card' && !(a.cycles || []).length) return '';
  const pc = X.predictCycle(a);
  const cyc = [...(a.cycles || [])].reverse().filter(c => c.dueDate).slice(0, 3);
  const plans = (a.plans || []).filter(p => !p.expiry || p.expiry >= today());
  return `<div class="card" style="margin-bottom:10px"><small>Statement cycle</small>
    ${pc ? `<b style="font-size:14px">Next statement ~${pc.next} · due ~${pc.nextDue}</b><small>Learned from ${(a.cycles || []).length} statement date(s) (${{ dom: 'same day each month', eom: 'same distance from month end', len: 'fixed cycle length' }[pc.method]}); payment due ${pc.dueGap} days after.</small>` : '<small>Import a statement or set the statement day to get due-date reminders.</small>'}
    ${cyc.map(c => `<small>${c.statementDate} → due ${c.dueDate} · ${fmt(c.balanceDue ?? c.newBalance ?? 0)}${c.minPayment ? ` (min ${fmt(c.minPayment)})` : ''}</small>`).join('')}
    ${plans.length ? `<small style="margin-top:6px"><b>Equal payment plans</b> (not due all at once): ${plans.map(p => `${p.start} ${fmt(p.original)} → ${fmt(p.monthly)}/mo until ${p.expiry}`).join('; ')}</small>` : ''}</div>`;
}
function editGroup(g) {
  const isNew = !g; g = g ? { ...g } : { id: M.uid(), name: '', kind: 'asset', order: S.groups.length };
  const body = openSheet(isNew ? 'Add group' : 'Edit group', `<form id="f"><label>Name<input name="name" value="${esc(g.name)}" required></label>
    <label>Type<select name="kind">${[['asset', 'Asset (bank, cash, savings, investments)'], ['card', 'Credit card'], ['liability', 'Loan / liability']].map(([k, v]) => `<option value="${k}" ${k === g.kind ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label>Sort order<input type="number" name="order" value="${g.order ?? 0}"></label>
    <div class="row"><button class="primary">Save</button>${!isNew ? '<button type="button" id="del" class="danger">Delete</button>' : ''}</div></form>`);
  const f = body.querySelector('#f');
  if (!isNew) body.querySelector('#del').onclick = () => {
    if (M.live(S, 'accounts').some(a => a.groupId === g.id)) return toast('Move or delete its accounts first');
    M.remove(S, 'groups', g.id); commit(); manageAccounts();
  };
  f.onsubmit = e => { e.preventDefault(); Object.assign(g, { name: fv(f, 'name'), kind: f.kind.value, order: +f.order.value || 0 }); M.put(S, 'groups', g); commit(); manageAccounts(); };
}

// ---------- receipt rules ----------
function receiptRules() {
  const rules = M.live(S, 'rules').sort((a, b) => (b.hits || 0) - (a.hits || 0));
  const body = openSheet('Receipt learning', `<div class="hint">Every expense you save with a store name teaches MoneyBook which account and category to pick next time. Scanned receipts also match cards by their last 4 digits (set in each card's settings).</div>
    <div class="list">${rules.map(r => `<div class="li"><div class="grow">${esc(r.merchant)}<small>${esc(M.catLabel(S, r.categoryId))} · ${esc(M.accName(S, r.accountId))} · ${r.hits || 1}×</small></div><button class="secondary" data-del="${r.id}" style="padding:6px 10px">Forget</button></div>`).join('') || '<div class="empty">Nothing learned yet.</div>'}</div>`);
  body.querySelectorAll('[data-del]').forEach(b => (b.onclick = () => { M.remove(S, 'rules', b.dataset.del); commit(); receiptRules(); }));
}

// ---------- sync & backup ----------
function syncScreen() {
  const origin = location.origin;
  const body = openSheet('Google Drive sync & backup', `
    <div class="hint">Your data is stored in a hidden app folder in <b>your</b> Google Drive (only MoneyBook can see it). Every device that signs in with the same Google account stays in sync.</div>
    <form id="f">
    ${N.isNative && Sync.account() ? `<div class="row" style="align-items:center;gap:8px;margin:6px 0"><span style="flex:1">Syncs with <b>${esc(Sync.account())}</b></span><button type="button" class="secondary" id="chAcct" style="padding:6px 12px">Change account</button></div>` : ''}
    <div class="row"><button class="primary">${L.clientId ? 'Sync now' : 'Sign in with Google & sync'}</button></div>
    <details style="margin-top:6px"><summary class="hint" style="cursor:pointer">Advanced: MoneyBook's Google app ID</summary>
      <label>Google OAuth Client ID<input name="cid" value="${esc(L.clientId || DEFAULT_CLIENT_ID)}" placeholder="xxxxxxxx.apps.googleusercontent.com"></label>
      <div class="hint">Built in — only change it if you set up your own Google Cloud project.${N.isNative ? '' : ` Its authorized JavaScript origin must include <code>${esc(origin)}</code>.`}</div></details></form>
    <div class="hint">${L.lastSync ? 'Last sync: ' + new Date(L.lastSync).toLocaleString('en-CA') : 'Not synced yet on this device.'}</div>
    <div class="section-title">End-to-end encryption</div>
    <div class="pad hint" style="padding-top:0">${vault ? '🔐 <b>On.</b> Your sync file and new backups are encrypted on this device before upload — Google, or anyone who gets into your Google account, sees only scrambled data.' : '<b>Off.</b> Turn on to encrypt your sync file and backups with a passphrase only you know.'}</div>
    <div class="btnrow" style="padding:0">${vault ? '<button class="secondary" id="encChg">Change passphrase</button><button class="secondary" id="encOff">Turn off</button>' : '<button class="primary" id="encOn">Turn on encryption</button>'}</div>
    <div class="section-title">Backup</div>
    <div class="btnrow" style="padding:0"><button class="secondary" id="exp">Export backup (.json)</button><button class="secondary" id="imp">Import backup</button><button class="secondary" id="csv">Export CSV</button><button class="secondary" id="xlsx">Export Excel / by account…</button></div>
    <input type="file" id="impFile" accept=".json,application/json" hidden>
    <div class="hint">“Import backup” also accepts a MoneyBook setup file (card numbers, statement cycles, mortgage details).</div>
    <div class="row"><button class="danger" id="out">Sign out of Google on this device</button></div>`);
  const f = body.querySelector('#f');
  f.onsubmit = async e => {
    e.preventDefault(); L.clientId = fv(f, 'cid') || DEFAULT_CLIENT_ID; saveLocal();
    try { await doSync(true); syncScreen(); } catch {}
  };
  body.querySelector('#exp').onclick = () => download(`moneybook-backup-${today()}.json`, JSON.stringify(S, null, 1), 'application/json');
  body.querySelector('#csv').onclick = () => {
    const { map } = M.mortgageSplits(S);
    const rows = [['Date', 'Type', 'Amount', 'Account', 'To account', 'Category', 'Note', 'Description', 'Principal', 'Interest']];
    M.live(S, 'transactions').filter(t => t.date <= today()).sort((a, b) => a.date.localeCompare(b.date)).forEach(t => rows.push([
      t.date, t.type, t.amount, M.accName(S, t.accountId), t.toAccountId ? M.accName(S, t.toAccountId) : '', t.categoryId ? M.catLabel(S, t.categoryId) : '',
      t.note || '', t.desc || '', map[t.id]?.principal ?? '', map[t.id]?.interest ?? '']));
    download(`moneybook-${today()}.csv`, rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv');
  };
  body.querySelector('#xlsx').onclick = () => exportScreen();
  body.querySelector('#imp').onclick = () => body.querySelector('#impFile').click();
  body.querySelector('#impFile').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const txt = await file.text();
      if (txt.startsWith('SQLite format')) return toast('That is a Money Manager database, not a MoneyBook backup. Pick a .json file (MoneyBook backup or setup file).');
      let raw = JSON.parse(txt);
      if (Cx.isEncrypted(raw)) { const r = await askPassphrase(raw, 'This backup file is encrypted.'); if (!r) return; raw = r.data; }
      if (raw.type === 'moneybook-setup') return applySetup(raw);
      const data = M.migrate(raw);
      const n = M.live(data, 'transactions').length;
      const b2 = openSheet('Import backup', `<div class="hint">“${esc(file.name)}” has ${n} transactions and ${M.live(data, 'accounts').length} accounts.</div>
        <div class="list">
          <div class="li" id="optR"><div class="grow"><b>Replace all data</b><small>Removes everything currently in MoneyBook (on all synced devices) and uses this file instead. Use this for your first import from Money Manager.</small></div><span class="chev">›</span></div>
          <div class="li" id="optM"><div class="grow"><b>Merge</b><small>Keeps current data and adds this file's records. Same records are combined; newest edit wins.</small></div><span class="chev">›</span></div>
        </div><div class="row"><button class="secondary" data-act="closeSheet">Cancel</button></div>`);
      b2.querySelector('#optM').onclick = () => { S = M.migrate(M.merge(S, data)); M.materialize(S); closeSheet(); commit(); toast('Backup merged'); };
      b2.querySelector('#optR').onclick = () => {
        if (!confirm('Replace ALL current MoneyBook data with this backup? This cannot be undone (export a backup first if unsure).')) return;
        replaceAll(data, n);   // tombstones old records so synced devices drop them too
      };
    } catch (err) { toast('Not a valid backup: ' + err.message); }
  };
  body.querySelector('#out').onclick = () => { Sync.signOut(); try { localStorage.removeItem('mb_gacct'); } catch {} toast('Signed out'); closeSheet(); };
  body.querySelector('#chAcct')?.addEventListener('click', async () => {
    try { const e = await Sync.chooseAccount(L.clientId); toast('Now syncing with ' + e); closeSheet(); await doSync(true); }
    catch (err) { toast('Account not changed: ' + err.message); }
  });
  body.querySelector('#encOn')?.addEventListener('click', () => encryptionSetup(false));
  body.querySelector('#encChg')?.addEventListener('click', () => encryptionSetup(true));
  body.querySelector('#encOff')?.addEventListener('click', async () => {
    if (!confirm('Turn off encryption? Your Drive sync file will be stored unencrypted again. Existing encrypted backups stay encrypted.')) return;
    await setVault(null); try { await doSync(true); } catch {} syncScreen();
  });
}
function encryptionSetup(change) {
  if (!L.clientId) return toast('Set up Google Drive sync first');
  const body = openSheet(change ? 'Change passphrase' : 'Turn on encryption', `
    <div class="hint">Choose a long passphrase (at least 12 characters — a few random words works well) and save it in your password manager <b>before</b> continuing.<br><br>
    ⚠️ If you forget it and lose your devices, the Drive copy and encrypted backups <b>cannot be recovered by anyone</b>. Your data on this device is not affected.</div>
    <form id="f"><label>Passphrase<input name="p1" type="password" autocomplete="new-password" minlength="12" required></label>
    <label>Repeat passphrase<input name="p2" type="password" autocomplete="new-password" required></label>
    <label class="check"><input type="checkbox" name="saved" required> I've saved it in my password manager</label>
    ${!change ? '<label class="check"><input type="checkbox" name="wipe" checked> Delete my older unencrypted backups from Drive</label>' : ''}
    <div class="hint" id="m"></div><div class="row"><button class="primary">${change ? 'Change & re-encrypt' : 'Encrypt my Drive data'}</button></div></form>
    <div class="hint">Other devices will ask for the passphrase once at their next sync.</div>`);
  const f = body.querySelector('#f');
  f.onsubmit = async e => {
    e.preventDefault();
    const p = f.p1.value; if (p.length < 12) return toast('Use at least 12 characters'); if (p !== f.p2.value) return toast("Passphrases don't match");
    const m = body.querySelector('#m'); m.textContent = 'Encrypting… (a few seconds)';
    try {
      const old = (!change && f.wipe?.checked) ? await Sync.listBackups(L.clientId, true) : [];
      const prev = vault, salt = Cx.newSalt(), nv = { salt, key: await Cx.deriveKey(p, salt) };
      // Read Drive with the current key, write it back with the new one.
      const mixed = { decode: async r => (Cx.isEncrypted(r) && prev && prev.salt === r.salt ? Cx.decryptJSON(r, prev.key) : codec.decode(r)),
                      encode: async st => Cx.encryptJSON(st, nv.key, nv.salt) };
      S = M.migrate(await Sync.sync(S, L.clientId, true, mixed)); M.materialize(S); await DB.save(S);
      await setVault(nv); render();
      await Sync.weeklyBackup(S, L.clientId, { force: true, codec });
      for (const b of old) await Sync.deleteBackup(b.id, L.clientId);
      closeSheet(); toast(change ? 'Passphrase changed — Drive data re-encrypted 🔐' : 'Encryption on — Drive data is now encrypted 🔐', 4000);
    } catch (err) { m.textContent = 'Failed: ' + err.message; }
  };
}
function download(name, text, type) {
  if (N.isNative) return N.saveFile(name, text).catch(e => toast('Could not save: ' + e.message));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- settings ----------
function settings() {
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const body = openSheet('Settings & reminders', `<form id="f">
    <div class="hint" style="margin-top:0;color:var(--ink);font-weight:600">Theme</div>
    <div class="skins" id="skins">${[['auto', 'Auto (match phone)', 'linear-gradient(90deg,#1c1f4a 50%,#eef0fb 50%)'], ['aurora', 'Aurora Glass', 'linear-gradient(135deg,#3b2fbf,#0b0d1f 60%,#0e6fa0)'],
      ['daylight', 'Daylight Frost', 'linear-gradient(135deg,#c7d2fe,#f5f6ff 55%,#bae6fd)'], ['graphite', 'Graphite (black)', 'linear-gradient(135deg,#000,#2a2a30)']]
      .map(([k, l, g]) => `<button type="button" data-skin="${k}" class="${(L.skin || ({ light: 'daylight', dark: 'aurora' }[L.theme]) || 'auto') === k ? 'on' : ''}"><i style="background:${g}"></i>${l}</button>`).join('')}</div>
    <div class="hint" style="color:var(--ink);font-weight:600">Accent colour</div>
    <div class="swatches" id="sw">${Object.entries(ACCENTS).map(([k, [l, c]]) => `<button type="button" data-acc="${k}" class="${(L.accent || 'indigo') === k ? 'on' : ''}" style="background:${c}" aria-label="${l}" title="${l}"></button>`).join('')}</div>
    <label class="check"><input type="checkbox" name="flat" ${L.flat ? 'checked' : ''}> Reduce transparency (solid, no glass — smoothest)</label>
    <label class="check"><input type="checkbox" name="haptic" ${L.noHaptics ? '' : 'checked'}> Vibrate lightly on save, delete and swipe</label>
    <label>HST rate % (for the HST button on transactions)<input type="number" min="0" max="20" step="0.5" name="hst" value="${S.settings.hstRate ?? 13}"></label>
    <label>Remind me this many days before a payment<input type="number" min="0" max="28" name="rd" value="${S.settings.remindDays ?? 3}"></label>
    <div class="hint">Used for the upcoming banner, this device's notification when you open the app, and new Google Calendar reminders.</div>
    <label>Money back: look for matching purchases from the last<select name="rfm">${[3, 6, 12, 24].map(n => `<option value="${n}" ${(S.settings.refundMonths || 6) === n ? 'selected' : ''}>${n} months</option>`).join('')}</select></label>
    <div class="row"><button class="primary">Save</button></div></form>
    <div class="section-title">Notifications on this device</div>
    <div class="pad hint">Status: <b>${perm}</b>. Browsers can only notify when the app is opened; for reliable alerts while it's closed, use the 🔔 Google Calendar reminder on repeat payments.</div>
    <div class="btnrow"><button class="secondary" id="np">Allow notifications</button></div>`);
  const f = body.querySelector('#f');
  body.querySelector('#skins').onclick = e => { const b = e.target.closest('[data-skin]'); if (!b) return; L.skin = b.dataset.skin; saveLocal(); applyTheme();
    body.querySelectorAll('#skins button').forEach(x => x.classList.toggle('on', x === b)); buzz(); };
  body.querySelector('#sw').onclick = e => { const b = e.target.closest('[data-acc]'); if (!b) return; L.accent = b.dataset.acc; saveLocal(); applyTheme();
    body.querySelectorAll('#sw button').forEach(x => x.classList.toggle('on', x === b)); buzz(); };
  f.flat.onchange = () => { L.flat = f.flat.checked; saveLocal(); applyTheme(); };
  f.haptic.onchange = () => { L.noHaptics = !f.haptic.checked; saveLocal(); buzz(); };
  f.onsubmit = e => { e.preventDefault(); saveLocal(); applyTheme(); S.settings = { ...S.settings, remindDays: Math.max(0, +f.rd.value || 0), hstRate: +f.hst.value || 13, refundMonths: +f.rfm.value || 6, updatedAt: Date.now() }; commit(); closeSheet(); toast('Saved'); };
  body.querySelector('#np').onclick = async () => {
    if (!('Notification' in window)) return toast('Not supported in this browser');
    const p = await Notification.requestPermission(); toast('Notifications: ' + p); if (p === 'granted') { L.lastNotified = ''; notifyUpcoming(); }
  };
}

// ---------- day / stats drill-down ----------
function showDay(d) {
  const t0 = today();
  const posted = d <= t0 ? M.live(S, 'transactions').filter(t => t.date === d) : [];
  const proj = M.projected(S, d, d);
  const { map } = M.mortgageSplits(S);
  const body = openSheet(`${WD[M.parseYmd(d).getDay()]} ${d}`, `<div class="day" style="margin:0">${[...posted, ...proj].map(t => txRow(t, map)).join('') || '<div class="empty">Nothing on this day.</div>'}</div>
    <div class="row"><button class="primary" id="add">+ Add on this day</button></div>`);
  body.querySelector('#add').onclick = () => editTxn(null, { date: d });
}
function showStatsCat(topId) {
  const [from, to] = monthRange();
  const { leaf } = M.categoryTotals(S, from, to, statsType);
  const rows = Object.entries(leaf).filter(([id]) => (M.topCatId(S, id) || id) === topId).sort((a, b) => b[1] - a[1]);
  const tx = M.live(S, 'transactions').filter(t => t.date >= from && t.date <= to && t.date <= today() &&
    ((t.type === statsType && (t.splits?.length ? t.splits.map(x => x.categoryId) : [t.categoryId]).some(id => (M.topCatId(S, id) || id || 'none') === topId)) ||
     (statsType === 'expense' && t.type === 'mortgage' && M.get(S, 'mortgages', t.mortgageId)?.categoryId === topId) ||
     (statsType === 'expense' && t.type === 'income' && t.offsetCategoryId && (M.topCatId(S, t.offsetCategoryId) || t.offsetCategoryId) === topId)))
    .sort((a, b) => b.date.localeCompare(a.date));
  const { map } = M.mortgageSplits(S);
  const c = M.get(S, 'categories', topId);
  openSheet(c ? `${c.emoji || ''} ${c.name}` : 'Uncategorized', `<div class="list">${rows.map(([id, v]) => `<div class="li"><div class="grow">${esc(id === topId ? '(main category)' : M.get(S, 'categories', id)?.name || '—')}</div><b>${fmt(v)}</b></div>`).join('')}</div>
    <div class="section-title">Transactions</div><div class="day" style="margin:0">${tx.map(t => txRow(t, map)).join('')}</div>`);
}

// ---------- statement / CSV / screenshot import ----------
function importStatement() {
  const body = openSheet('Import transactions', `
    <div class="hint">Pick one or more files — mixing banks and cards is fine. They are read <b>on this device</b>; nothing is uploaded.</div>
    <div class="list">
      <div class="li"><span style="font-size:20px">📄</span><div class="grow">PDF statements<small>Scotia, Triangle, CIBC, Meridian (incl. multi-account statements)… and mortgage statements / amortization schedules</small></div></div>
      <div class="li"><span style="font-size:20px">📊</span><div class="grow">CSV downloads<small>Scotia, EQ Bank & EQ Card, Triangle, Meridian Visa, CIBC…</small></div></div>
      <div class="li"><span style="font-size:20px">📱</span><div class="grow">Screenshots<small>Banking-app transaction lists — overlaps between screenshots are removed</small></div></div>
    </div>
    <div class="row"><button class="primary" id="pick">Choose files</button></div>
    <input type="file" id="files" multiple accept=".pdf,application/pdf,.csv,text/csv,text/plain,image/*" hidden>
    <div id="msg" class="hint"></div>`);
  const msg = t => (body.querySelector('#msg').textContent = t);
  body.querySelector('#pick').onclick = () => body.querySelector('#files').click();
  body.querySelector('#files').onchange = async e => {
    const files = [...e.target.files]; if (!files.length) return;
    const batches = [], notes = [], mortgageDocs = [];
    try {
      for (const [i, f] of files.entries()) {
        const tag = `${i + 1}/${files.length} ${f.name}`;
        if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
          msg(`Reading ${tag}…`);
          const r = await I.readPdf(f, p => msg(`Reading ${tag}… ${Math.round(p * 100)}%`), (c, pr) => R.ocr(c, pr));
          const md = I.parseMortgageDoc(r.lines);
          if (md) { mortgageDocs.push({ name: f.name, doc: md }); continue; }
          const { rows, meta } = I.parseStatement(r.lines, f.name);
          batches.push({ name: f.name, kind: 'pdf', rows, meta, endings: meta.endings || [] });
          if (r.scanned) notes.push(`${f.name} is a scanned PDF — double-check amounts.`);
        } else if (/csv|text/i.test(f.type) || /\.(csv|txt)$/i.test(f.name)) {
          const table = I.parseCsvText(await f.text());
          const probe = I.parseCsvRows(table, 'asset', f.name);
          batches.push({ name: f.name, kind: 'csv', table, endings: probe.endings || [], sig: probe.sig });
        } else if (/^image\//.test(f.type)) {
          msg(`Reading ${tag}… (first time downloads the text reader, ~10 MB)`);
          const t = await R.ocr(f, p => msg(`Reading ${tag}… ${Math.round(p * 100)}%`));
          const { rows, meta } = I.parseStatement(t.split(/\r?\n/), f.name, { negIsOut: true });
          batches.push({ name: f.name, kind: 'image', rows, meta, endings: I.findAllLast4(t) });
        } else notes.push(`Skipped ${f.name} (unsupported type).`);
      }
    } catch (err) { return msg('Could not read the file: ' + err.message); }
    if (mortgageDocs.length) { mortgageDocImport(mortgageDocs, !batches.length); if (!batches.length) return; }
    for (const b of batches) {
      const m = I.matchAccount(S, { endings: b.endings, sig: b.sig, filename: b.name });
      b.accountId = m?.account.id || L.lastImportAccount || defaultAccount(); b.how = m?.how || null;
      const secs = [...new Set((b.rows || []).map(r => r.section).filter(Boolean))];
      if (secs.length > 1) { b.sectionAcc = {}; secs.forEach(s => (b.sectionAcc[s] = I.sectionAccount(S, s)?.id || '')); }
    }
    importReview({ batches, notes });
  };
}

// Duplicate reasons where importing means correcting what's in the app rather than adding a copy.
const FIXES = new Set(['scheduled', 'amount', 'elsewhere']);
function importReview(ctx) {
  const st = { flip: false, rows: [] };
  // A statement has a closing date; anything else is a mid-month import, which never ticks entries off.
  for (const b of ctx.batches) { b.closes = (b.kind !== 'image' && (b.meta?.statementDate || b.meta?.periodEnd)) || ''; b.asStmt = !!b.closes; }
  const closesOn = b => (b.asStmt && b.closes) || undefined;
  const accFor = (b, r) => (b.sectionAcc && r.section && b.sectionAcc[r.section]) || b.accountId;
  // First day of the statement period: from the statement itself, else the day after this card's previous statement.
  function periodFrom(b, acc, to) {
    if (b.kind === 'image' || !to) return null;
    if (b.meta?.periodStart) return b.meta.periodStart;
    const a = M.get(S, 'accounts', acc);
    const prev = (a?.cycles || []).map(c => c.statementDate).filter(d => d && d < to).sort().pop();
    return prev && M.addDays(prev, 1) >= M.addDays(to, -40) ? M.addDays(prev, 1) : null;
  }
  function build() {
    const rows = [];
    ctx.batches.forEach((b, bi) => {
      const parsed = b.kind === 'csv' ? I.parseCsvRows(b.table, I.accountKind(S, b.accountId), b.name).rows : b.rows.map(r => ({ ...r }));
      for (const r of parsed) {
        r.bi = bi; r.accountId = accFor(b, r); r.stmt = closesOn(b);
        r.from = periodFrom(b, r.accountId, r.stmt) || undefined;
        r.dir = I.resolveDir(r, I.accountKind(S, r.accountId), b.meta?.kind);
        if (st.flip) r.dir = r.dir === 'out' ? 'in' : 'out';
      }
      rows.push(...parsed);
    });
    rows.sort((a, b) => a.date.localeCompare(b.date));
    for (const r of rows) {
      const kind = I.accountKind(S, r.accountId);
      const cp = I.counterpartAccount(S, r.raw || r.desc, r.accountId);
      const sg = R.suggest(S, r.desc);
      const tr = sg.rule?.transferAccountId && (sg.rule.accountId === r.accountId || sg.rule.transferAccountId === r.accountId) ? (sg.rule.accountId === r.accountId ? sg.rule.transferAccountId : sg.rule.accountId) : null;
      if (cp) { r.type = 'transfer'; r.other = cp.id; }
      else if (tr && M.get(S, 'accounts', tr)) { r.type = 'transfer'; r.other = tr; }
      else if (r.dir === 'in' && kind === 'card' && I.isPayment(r.desc)) { r.type = 'transfer'; r.other = I.usualPayer(S, r.accountId) || ''; }
      else if (r.dir === 'out' && kind !== 'card' && /credit card|visa|mastercard|card payment|cc pay|loc pay/i.test(r.desc)) { r.type = 'transfer'; r.other = ''; }
      else {
        r.type = r.dir === 'out' ? 'expense' : 'income';
        const c = sg.categoryId && M.get(S, 'categories', sg.categoryId);
        r.categoryId = c && c.type === r.type ? c.id : bankCategory(r.bankCat, r.type);
      }
    }
    I.markDuplicates(S, rows);
    rows.forEach(r => (r.on = (!r.dup || FIXES.has(r.dup.reason)) && !r.pending && !!r.accountId));
    st.rows = rows;
    suggestRefundLinks(rows);
  }
  // ---- money back: a refund on the statement can be linked to its purchase, so the pair nets out in reports ----
  // Purchases it could pay back: rows of this import (key "row:<i>") and expenses already in MoneyBook ("txn:<id>").
  // Same store first; same-store purchases with enough left on them are the ones we pick automatically.
  const linkable = r => r.on && r.type === 'income' && !(r.dup && FIXES.has(r.dup.reason));
  function refundOptions(r, i, rows) {
    const claimed = {};   // what other refunds in this import already take from each purchase
    rows.forEach((o, k) => { if (k !== i && linkable(o) && o.link) claimed[o.link] = M.round2((claimed[o.link] || 0) + o.amount); });
    const out = [];
    rows.forEach((o, k) => {
      if (k === i || !o.on || o.type !== 'expense' || o.dup || o.date > r.date) return;
      const left = M.round2(o.amount - (claimed['row:' + k] || 0)); if (left <= 0.004) return;
      const same = I.similar(o.desc, r.desc);
      if (!same && Math.abs(o.amount - r.amount) > 0.005) return;
      out.push({ key: 'row:' + k, label: o.desc, date: o.date, amount: o.amount, left, same, cat: o.categoryId, isNew: true });
    });
    for (const c of M.refundCandidates(S, { amount: r.amount, date: r.date, note: r.desc }, { months: S.settings.refundMonths || 6 })) {
      const same = I.similar(c.t.note || c.t.desc || '', r.desc);
      if (!same && !c.exact) continue;
      const left = M.round2(c.left - (claimed['txn:' + c.t.id] || 0)); if (left <= 0.004) continue;
      out.push({ key: 'txn:' + c.t.id, label: c.t.note || txLabel(c.t), date: c.t.date, amount: +c.t.amount, left, same, cat: c.t.categoryId });
    }
    // same store, then the exact amount, then enough left to cover it, then the closest date
    const exact = o => Math.abs(o.left - r.amount) < 0.005;
    return out.sort((a, b) => (b.same - a.same) || (exact(b) - exact(a)) || ((b.left >= r.amount - 0.004) - (a.left >= r.amount - 0.004)) || b.date.localeCompare(a.date)).slice(0, 8);
  }
  function suggestRefundLinks(rows) {
    rows.forEach((r, i) => {
      r.link = '';
      if (!linkable(r)) return;
      const best = refundOptions(r, i, rows)[0];
      if (best && best.same && best.left >= r.amount - 0.004) r.link = best.key;
    });
  }
  function bankCategory(label, type) {
    if (!label) return '';
    const l = label.toLowerCase().slice(0, 5);
    return M.live(S, 'categories').find(c => c.type === type && c.name.toLowerCase().startsWith(l))?.id || '';
  }
  function render() {
    const rows = st.rows, sel = rows.filter(r => r.on);
    const dups = rows.filter(r => r.dup && !FIXES.has(r.dup.reason)).length, upd = rows.filter(r => r.dup && FIXES.has(r.dup.reason)).length;
    const multi = new Set(rows.map(r => r.accountId)).size > 1;
    const body = openSheet('Review import', `
      ${ctx.batches.map((b, bi) => `<div class="card" style="margin-bottom:8px">
        <small>${b.kind === 'pdf' ? '📄' : b.kind === 'csv' ? '📊' : '📱'} ${esc(b.name)}${b.asStmt && b.meta?.dueDate ? ` · due ${b.meta.dueDate}` : ''}</small>
        ${b.sectionAcc ? Object.keys(b.sectionAcc).map(s => `<label>“${esc(s)}” goes to<select data-b="${bi}" data-sec="${esc(s)}">${accountOptions(b.sectionAcc[s], { allowEmpty: true })}</select></label>`).join('')
          : `<label style="margin:4px 0 0">Account<select data-b="${bi}">${accountOptions(b.accountId)}</select></label>`}
        ${b.how === 'number' ? `<small>Matched by card/account number.</small>` : b.how === 'signature' ? '<small>Matched from a previous import of this file type.</small>' : b.endings?.length ? `<small>Number ending ${esc(b.endings.join(', '))} — saved to the account you pick, so next time it's automatic.</small>` : ''}
        ${b.kind === 'image' ? '<small>Mid-month import (screenshot) — adds transactions only.</small>' : `<label style="margin:8px 0 4px">This file is<select data-kind="${bi}"><option value="stmt" ${b.asStmt ? 'selected' : ''}>A statement${b.asStmt && b.closes ? `, closes ${b.closes}` : ''}</option><option value="mid" ${b.asStmt ? '' : 'selected'}>A mid-month import</option></select></label>
        ${b.asStmt ? `<label style="margin:4px 0 0">Closing date<input type="date" data-closes="${bi}" value="${b.closes}"></label><small>Checked against MoneyBook after importing, then ticked off.</small>` : '<small>Adds transactions only. They are ticked off when the real statement is imported.</small>'}`}
      </div>`).join('')}
      <div class="hint">${rows.length} found · <b>${dups} duplicate${dups === 1 ? '' : 's'}</b> unticked${upd ? ` · <b>${upd} will correct what's already in MoneyBook</b> (wrong card, amount or a scheduled entry)` : ''}${rows.some(r => r.pending) ? ' · pending items unticked' : ''} · ${sel.length} selected.</div>
      ${ctx.notes.map(n => `<div class="hint">⚠️ ${esc(n)}</div>`).join('')}
      <div class="btnrow" style="padding:0 0 8px"><button class="secondary" id="all">Select all</button><button class="secondary" id="nodup">Untick duplicates</button><button class="secondary" id="flip">Swap in / out</button></div>
      <div class="list" id="rows">${rows.map((r, i) => rowHtml(r, i, multi)).join('') || '<div class="empty">No transactions recognised in these files. Send a sample to have this layout added.</div>'}</div>
      <div class="sticky-bar"><button class="primary" id="go" style="width:100%" ${sel.length ? '' : 'disabled'}>Import ${sel.length} transaction${sel.length === 1 ? '' : 's'}</button></div>`);
    body.querySelectorAll('select[data-b]').forEach(s => (s.onchange = e => {
      const b = ctx.batches[+s.dataset.b];
      if (s.dataset.sec) b.sectionAcc[s.dataset.sec] = e.target.value; else { b.accountId = e.target.value; b.how = null; L.lastImportAccount = b.accountId; saveLocal(); }
      build(); render();
    }));
    body.querySelectorAll('[data-kind]').forEach(s => (s.onchange = () => { ctx.batches[+s.dataset.kind].asStmt = s.value === 'stmt'; build(); render(); }));
    body.querySelectorAll('[data-closes]').forEach(s => (s.onchange = () => { ctx.batches[+s.dataset.closes].closes = s.value; build(); render(); }));
    body.querySelector('#all').onclick = () => { rows.forEach(r => (r.on = !!r.accountId)); render(); };
    body.querySelector('#nodup').onclick = () => { rows.forEach(r => r.dup && !FIXES.has(r.dup.reason) && (r.on = false)); render(); };
    body.querySelector('#flip').onclick = () => { st.flip = !st.flip; build(); render(); };
    body.querySelector('#rows').onchange = e => {
      const i = +e.target.closest('[data-i]')?.dataset.i; const r = rows[i]; if (!r) return;
      const k = e.target.dataset.k;
      if (k === 'on') r.on = e.target.checked;
      if (k === 'type') { r.type = e.target.value; r.categoryId = ''; r.other = ''; }
      if (k === 'cat') r.categoryId = e.target.value;
      if (k === 'other') r.other = e.target.value;
      if (k === 'link') r.link = e.target.value;
      if (k === 'on' || k === 'type') rows.forEach((o, j) => { if (o.link && !refundOptions(o, j, rows).some(x => x.key === o.link)) o.link = ''; });
      const sc = $('#sheet .sheet-body').scrollTop; render(); $('#sheet .sheet-body').scrollTop = sc;
    };
    body.querySelector('#rows').addEventListener('click', e => {   // "add as a new transaction instead" of correcting
      const b = e.target.closest('[data-asnew]'); if (!b) return; const r = rows[+b.dataset.asnew]; delete r.dup; r.on = true; render();
    });
    body.querySelector('#go').onclick = () => doImport(rows);
  }
  function rowHtml(r, i, multi) {
    const cls = r.type === 'income' ? 'inc' : r.type === 'transfer' ? 'xfer' : 'exp';
    const d = r.dup?.txnId && M.get(S, 'transactions', r.dup.txnId);
    let dupText = '';
    if (r.dup?.reason === 'existing') dupText = `⚠️ Duplicate — already in MoneyBook: ${d.date} · ${esc(d.note || txLabel(d))} · ${fmt(d.amount)}${r.dup.days ? ` <b>(${r.dup.days} days apart — tick it if it's a different one)</b>` : ''}`;
    else if (r.dup?.reason === 'batch') dupText = r.type === 'transfer' ? `⚠️ Duplicate — other side of the same transfer (“${esc(r.dup.twin || '')}”) in another file` : `⚠️ Duplicate — same entry is in another file you picked (“${esc(r.dup.twin || '')}”)`;
    else if (r.dup?.reason === 'scheduled') dupText = `🔁 Updates the scheduled “${esc(d.note || '')}” on ${d.date}${Math.abs(d.amount - r.amount) > 0.004 ? ` (${fmt(d.amount)} → ${fmt(r.amount)})` : ''} instead of adding a copy`;
    else if (r.dup?.reason === 'elsewhere') dupText = `🔀 Already saved on <b>${esc(M.accName(S, r.dup.from))}</b>: ${d.date} · ${esc(d.note || txLabel(d))} — will <b>move it to ${esc(M.accName(S, r.accountId))}</b> instead of adding a copy <button type="button" class="secondary" data-asnew="${i}" style="padding:2px 8px;margin:4px 0 0;font-size:12px">It's a different purchase — add it</button>`;
    else if (r.dup?.reason === 'amount') dupText = `✏️ Same purchase as “${esc(d.note || '')}” on ${d.date} — amount will change ${fmt(d.amount)} → ${fmt(r.amount)} (statement) <button type="button" class="secondary" data-asnew="${i}" style="padding:2px 8px;margin:4px 0 0;font-size:12px">It's a different purchase — add it</button>`;
    else if (r.pending) dupText = '⏳ Pending at the bank — import it after it posts';
    const typeSel = `<select data-k="type">${['expense', 'income', 'transfer'].map(t => `<option value="${t}" ${t === r.type ? 'selected' : ''}>${cap(t)}</option>`).join('')}</select>`;
    const opts = linkable(r) ? refundOptions(r, i, st.rows) : [];
    if (r.link && !opts.some(o => o.key === r.link)) r.link = '';
    const link = opts.find(o => o.key === r.link);
    const fullBack = link && link.left >= r.amount - 0.004;
    const linkSel = opts.length ? `<select data-k="link" aria-label="Money back for a purchase"><option value="">Not a refund — count as income</option>${opts.map(o =>
      `<option value="${o.key}" ${o.key === r.link ? 'selected' : ''}>↩️ Refund of ${esc(o.label)} · ${o.date.slice(5)} · ${fmt(o.amount)}${o.left < o.amount - 0.004 ? ` (${fmt(o.left)} left)` : ''}${o.isNew ? ' · in this import' : ''}</option>`).join('')}</select>` : '';
    const linkNote = link ? `<div class="dupnote linknote">↩️ Nets out of <b>${esc(link.label)}</b>${link.cat ? ` (${esc(M.catLabel(S, link.cat))})` : ''}: counts as ${fmt(Math.max(0, link.left - r.amount))} instead of ${fmt(link.left)} in its own month${fullBack ? ', and none of this is income.' : `. The other ${fmt(r.amount - link.left)} counts as income (pick its category).`}</div>` : '';
    const second = r.type === 'transfer'
      ? `<select data-k="other"><option value="">${r.dir === 'in' ? 'Paid from…' : 'Paid to…'}</option>${M.live(S, 'accounts').filter(a => a.id !== r.accountId && !a.mortgageAccount).map(a => `<option value="${a.id}" ${a.id === r.other ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>`
      : `<select data-k="cat">${categoryOptions(r.type, r.categoryId)}</select>`;
    return `<div class="imp-row ${r.dup || r.pending ? 'dup' : ''} ${r.on ? '' : 'off'}" data-i="${i}">
      <input type="checkbox" data-k="on" ${r.on ? 'checked' : ''} aria-label="Import this row">
      <div class="imp-main"><div>${esc(r.desc)}</div><small>${r.date}${r.posted ? ` · posted ${r.posted.slice(5)}` : ''}${r.dir === 'in' ? ' · money in' : ''}${multi ? ' · ' + esc(M.accName(S, r.accountId)) : ''}</small></div>
      <b class="${cls}">${fmt(r.amount)}</b>
      ${r.on && !FIXES.has(r.dup?.reason) ? `<div class="imp-ctl">${typeSel}${fullBack ? '' : second}</div>${linkSel ? `<div class="imp-ctl one">${linkSel}</div>` : ''}` : ''}
      ${linkNote}${dupText ? `<div class="dupnote">${dupText}</div>` : ''}</div>`;
  }
  function doImport(all) {
    const rows = all.filter(r => r.on);
    if (!rows.length && !all.some(r => r.dup?.txnId)) return toast('Nothing selected');
    const undated = ctx.batches.find(b => b.asStmt && !b.closes);
    if (undated) return toast(`Enter the closing date of ${undated.name}, or choose “A mid-month import”`, 4500);
    const noAcc = rows.filter(r => !FIXES.has(r.dup?.reason) && r.type === 'transfer' && !r.other);
    if (noAcc.length) return toast(`Pick the other account for ${noAcc.length} transfer${noAcc.length > 1 ? 's' : ''} (e.g. which bank paid the card)`, 4500);
    const linkOf = r => (linkable(r) && r.link) ? refundOptions(r, all.indexOf(r), all).find(o => o.key === r.link) : null;
    const missing = rows.filter(r => !FIXES.has(r.dup?.reason) && r.type !== 'transfer' && !r.categoryId && !(linkOf(r)?.left >= r.amount - 0.004)).length;
    if (missing && !confirm(`${missing} selected row(s) have no category yet. Import them as Uncategorized anyway?`)) return;
    let n = 0, u = 0, mv = 0, lk = 0;
    const refunds = rows.map(r => [r, linkOf(r)]).filter(([, o]) => o);   // decided before anything is saved
    // Rows already in MoneyBook (unticked duplicates): remember which transaction they are and when they posted.
    for (const r of all) {
      if (r.on || r.dup?.reason !== 'existing') continue;
      const t = M.get(S, 'transactions', r.dup.txnId); if (!t) continue;
      r.txnId = t.id;
      if (!r.stmt && t.checked?.[r.accountId]) continue;   // its posting date came from a real statement: a plain CSV doesn't change it
      const before = JSON.stringify(t.posted || {}); RC.setPosted(t, r.accountId, r.posted || r.date);
      if (JSON.stringify(t.posted || {}) !== before) M.put(S, 'transactions', t);
    }
    for (const r of rows) {
      if (r.dup && FIXES.has(r.dup.reason)) {          // statement is the truth: correct what's in the app
        const t = M.get(S, 'transactions', r.dup.txnId); if (!t) continue;
        if (r.dup.reason === 'scheduled') Object.assign(t, { amount: r.amount, date: r.date });
        if (r.dup.reason === 'amount') t.amount = r.amount;
        if (r.dup.reason === 'elsewhere') { t.accountId = r.accountId; mv++; if (t.categoryId && t.type === 'expense') R.learn(S, r.desc, r.accountId, t.categoryId); }
        t.imported = true; RC.setPosted(t, r.accountId, r.posted || r.date);
        M.put(S, 'transactions', t); r.txnId = t.id; if (r.dup.reason !== 'elsewhere') u++; continue;
      }
      const t = { id: M.uid(), type: r.type, date: r.date, amount: r.amount, note: r.desc, desc: '', imported: true };
      if (r.posted) t.posted = { [r.accountId]: r.posted };
      r.txnId = t.id;
      if (r.type === 'transfer') {
        if (r.dir === 'out') { t.accountId = r.accountId; t.toAccountId = r.other; } else { t.accountId = r.other; t.toAccountId = r.accountId; }
        R.learnTransfer(S, r.desc, r.accountId, r.other);
      } else { t.accountId = r.accountId; t.categoryId = r.categoryId; }
      M.put(S, 'transactions', t); n++;
      if (t.type === 'expense' && t.categoryId) R.learn(S, r.desc, r.accountId, t.categoryId);
    }
    // Refunds → link to the purchase (saved above, or already in MoneyBook). The purchase then counts at its net cost.
    for (const [r, o] of refunds) {
      const t = M.get(S, 'transactions', r.txnId);
      const pid = o.key.startsWith('row:') ? all[+o.key.slice(4)].txnId : o.key.slice(4);
      const p = pid && M.get(S, 'transactions', pid);
      if (!t || !p || p.type !== 'expense') continue;
      const amount = M.round2(Math.min(+t.amount, +p.amount - M.reimbursedOf(S, p.id))); if (amount <= 0.004) continue;
      t.reimburses = [{ id: p.id, amount }];
      if (amount >= +t.amount - 0.004) delete t.categoryId;   // shows as "↩️ Money back"
      M.put(S, 'transactions', t); lk++;
    }
    // Remember how to recognise these files and keep each card's statement history (for due-date reminders).
    for (const b of ctx.batches) {
      const a = M.get(S, 'accounts', b.accountId); if (!a || b.sectionAcc) { if (b.sectionAcc) saveSectionLabels(b); continue; }
      const nums = I.accountEndings(a);
      if (b.endings?.length && b.endings.length <= 3 && b.how !== 'number') a.numbers = [...new Set([...nums, ...b.endings])].join(', ');
      if (b.sig && !(a.importSigs || []).includes(b.sig)) a.importSigs = [...(a.importSigs || []), b.sig];
      const mt = b.meta || {};
      if (closesOn(b) && I.accountKind(S, a.id) === 'card') {
        upsertCycle(a, { statementDate: b.closes, dueDate: mt.dueDate, balanceDue: mt.balanceDue ?? mt.newBalance, newBalance: mt.newBalance, minPayment: mt.minPayment });
        if (mt.periodStart) upsertCycle(a, { statementDate: M.addDays(mt.periodStart, -1) });
      }
      if (mt?.plans?.length) { const by = new Map((a.plans || []).map(p => [p.start + '|' + p.original, p])); mt.plans.forEach(p => by.set(p.start + '|' + p.original, p)); a.plans = [...by.values()]; }
      M.put(S, 'accounts', a);
    }
    // Mid-month files: remember that the bank listed these entries, without ticking them off.
    for (const r of all) {
      const b = ctx.batches[r.bi], t = r.txnId && M.get(S, 'transactions', r.txnId);
      if (!t || closesOn(b) || b.kind === 'image' || t.checked?.[r.accountId] || t.seen?.[r.accountId]) continue;
      RC.setSeen(t, r.accountId, r.posted || r.date); M.put(S, 'transactions', t);
    }
    commit(); toast(`Imported ${n} transaction${n === 1 ? '' : 's'}${mv ? `, moved ${mv} from the wrong account` : ''}${u ? `, corrected ${u}` : ''}${lk ? `, linked ${lk} refund${lk === 1 ? '' : 's'} to the purchase` : ''}`);
    // Then check each statement against the app (not mid-month imports — those are partial lists).
    const checks = [];
    ctx.batches.forEach((b, bi) => {
      if (!closesOn(b)) return;
      const byAcc = {}; all.filter(r => r.bi === bi && r.accountId).forEach(r => (byAcc[r.accountId] = byAcc[r.accountId] || []).push(r));
      for (const [acc, rs] of Object.entries(byAcc)) {
        const mt = b.meta || {}, dates = rs.map(r => r.date).sort(), single = Object.keys(byAcc).length === 1;
        const a = M.get(S, 'accounts', acc), kind = X.accountKind(S, acc);
        const to = b.closes;
        const prevStmt = (a?.cycles || []).map(c => c.statementDate).filter(d => d && d < to).sort().pop();
        const from = mt.periodStart || (prevStmt && M.addDays(prevStmt, 1) >= M.addDays(to, -40) ? M.addDays(prevStmt, 1) : dates[0]);
        const stmtDates = {}; rs.forEach(r => { if (r.txnId) stmtDates[r.txnId] = { date: r.date, posted: r.posted || r.date }; });
        checks.push({ accountId: acc, from, to, stmt: to, file: b.name, onStatement: new Set(rs.map(r => r.txnId).filter(Boolean)), stmtDates, rows: rs.length,
          stmtBalance: single ? RC.appSign(kind, kind === 'card' ? mt.newBalance : (mt.closingBalance ?? mt.newBalance)) : null,
          stmtPrev: single ? RC.appSign(kind, mt.prevBalance) : null, kind });
      }
    });
    if (checks.length) statementCheck(checks, 0); else closeSheet();
  }
  function saveSectionLabels(b) {
    for (const [sec, id] of Object.entries(b.sectionAcc)) {
      const a = M.get(S, 'accounts', id); if (!a) continue;
      const label = sec.split(/\s+-\s+|\s{2,}/)[0].trim();
      if (label && !(a.statementLabels || []).includes(label)) { a.statementLabels = [...(a.statementLabels || []), label]; M.put(S, 'accounts', a); }
    }
  }
  build(); render();
}
// ---------- statement check (after every import) ----------
function statementCheck(checks, idx) {
  const c = checks[idx], acc = c.accountId, res = RC.check(S, c);
  const accName = M.accName(S, acc), moved = c.moved || (c.moved = new Set());
  const bal = c.stmtBalance != null ? `<div class="hero" style="margin:0 0 10px">
      <small>Balance on ${c.to}</small>
      <div class="two"><div><small>Statement</small><b>${fmt(Math.abs(c.stmtBalance))}</b></div><div><small>MoneyBook</small><b>${fmt(Math.abs(res.appBalance))}</b></div></div>
      <div style="margin-top:10px;font-weight:700" class="${Math.abs(res.diff) < 0.01 ? 'inc' : 'exp'}">${Math.abs(res.diff) < 0.01 ? '✅ Balanced' : `Off by ${fmt(Math.abs(res.diff))}`}</div>
      ${res.prevDiff != null && Math.abs(res.prevDiff) >= 0.01 ? `<small style="margin-top:4px">The opening balance was already off by ${fmt(Math.abs(res.prevDiff))} before this statement — that part comes from an earlier period.</small>` : ''}</div>`
    : `<div class="hint" style="margin-top:0">This file has no closing balance, so only the transactions are compared.</div>`;
  const others = M.live(S, 'accounts').filter(a => a.id !== acc && !a.mortgageAccount);
  // Same amount on another account's statement (or already ticked there) → likely charged on that card, or entered twice.
  const twinElsewhere = t => t.type === 'transfer' ? null : M.live(S, 'transactions').find(o => o.id !== t.id && o.type === t.type && o.accountId !== acc &&
    Math.abs(+o.amount - +t.amount) < 0.005 && Math.abs(M.parseYmd(o.date) - M.parseYmd(t.date)) / 864e5 <= 5 && (o.imported || o.checked?.[o.accountId] || o.seen?.[o.accountId]));
  const appOnly = res.appOnly.map(({ t, carried, late }) => { const tw = twinElsewhere(t); return `<div class="li" style="flex-wrap:wrap" data-ao="${t.id}">
      <div class="grow">${esc(t.note || txLabel(t))}<small>${t.date}${t.posted?.[acc] ? ` · posted ${t.posted[acc]}` : ''} · ${txLabel(t)}</small></div><b class="${t.type === 'income' ? 'inc' : 'exp'}">${fmt(t.amount)}</b>
      <div style="flex-basis:100%"><small class="sub2">${carried ? '⏳ Kept from the last statement and still not posted.' : late ? '⏳ Bought near the closing date — probably on the next statement.' : tw ? `💳 The same amount is on <b>${esc(M.accName(S, tw.accountId))}</b> (${tw.date}, ${esc(tw.note || '')}) — charged on that card? If it's already there, delete this one; otherwise move it.` : 'Not on this statement: wrong account, entered twice, or never charged? Until it is sorted out it throws off this balance and every later one.'}</small>
      <div class="btnrow" style="padding:6px 0 2px;flex-wrap:wrap">
        <button class="secondary" data-act2="keep">Next statement</button>
        ${t.type !== 'transfer' ? `<select data-act2="move" style="width:auto;margin:0;padding:6px"><option value="">Move to…</option>${others.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select>` : ''}
        <button class="secondary" data-act2="edit">Edit</button><button class="danger" data-act2="del">Delete</button></div></div></div>`; }).join('');
  const dated = res.matched.filter(t => RC.effDate(t, acc) !== t.date);
  // Matched items whose dates differ from the statement's: offer to use the statement's purchase and posted dates.
  // (Transfers keep their date — it is the other account's date too; only the posting day on this card is set.)
  const sd = c.stmtDates || {}, MON = d => MONTHS[+d.slice(5, 7) - 1];
  const fixable = res.matched.filter(t => { const x = sd[t.id]; return x && (t.type !== 'transfer' && t.date !== x.date || RC.effDate(t, acc) !== x.posted); });
  const pick = c.pick || (c.pick = new Set(fixable.map(t => t.id))), nPick = fixable.filter(t => pick.has(t.id)).length;
  const fixRows = fixable.map(t => { const x = sd[t.id], nd = t.type === 'transfer' ? t.date : x.date, monthMove = nd.slice(0, 7) !== t.date.slice(0, 7);
    return `<label class="li" style="gap:10px"><input type="checkbox" data-fx="${t.id}" ${pick.has(t.id) ? 'checked' : ''} style="width:auto;margin:0">
      <div class="grow">${esc(t.note || txLabel(t))}<small>you: ${t.date}${t.posted?.[acc] && t.posted[acc] !== t.date ? ` (posted ${t.posted[acc]})` : ''} → statement: ${nd}${x.posted !== nd ? ` (posted ${x.posted})` : ''}${monthMove ? ` · <b>moves spending to ${MON(nd)}</b>` : ''}</small></div><b>${fmt(t.amount)}</b></label>`; }).join('');
  const body = openSheet(`Statement check${checks.length > 1 ? ` (${idx + 1}/${checks.length})` : ''}`, `
    <div class="hint" style="margin-top:0">💳 <b>${esc(accName)}</b> · ${c.from} → ${c.to}<br><small>${esc(c.file)}</small></div>
    ${bal}
    <div class="section-title">⚠️ In MoneyBook, not on this statement (${res.appOnly.length})</div>
    ${res.appOnly.length ? `<div class="list">${appOnly}</div>` : `<div class="hint">None — everything in MoneyBook for this period is on the statement.</div>`}
    ${fixable.length ? `<div class="section-title">📅 Dates differ from the statement (${fixable.length})</div>
      <div class="hint" style="margin-top:0">Use the statement's purchase and posting dates so this card is easy to match later. An item can move to the neighbouring month in spending reports.</div>
      <div class="list">${fixRows}</div>
      <div class="btnrow" style="padding:6px 0 0"><button class="primary" id="fixDates">Use statement dates (${nPick})</button><button class="secondary" id="fixNone">${nPick ? 'Untick all' : 'Tick all'}</button></div>` : ''}
    <details class="later" open><summary>✅ Matched with the statement (${res.matched.length})${dated.length ? ` · ${dated.length} posted on a different day` : ''}</summary>
      <div class="list">${res.matched.map(t => `<div class="li"><div class="grow">${esc(t.note || txLabel(t))}<small>you: ${t.date}${RC.effDate(t, acc) !== t.date ? ` · statement: ${t.posted[acc]}` : ''}</small></div><b>${fmt(t.amount)}</b></div>`).join('') || '<div class="empty">None</div>'}</div></details>
    <div class="hint">${fixable.length ? 'Items you leave unticked above keep the purchase date you entered (for monthly spending)' : 'Purchase dates stay as you entered them (for monthly spending)'}; the statement's posting date is saved alongside and used for this card's balance and billing cycle.</div>
    <div class="sticky-bar"><button class="primary" id="done" style="width:100%">${idx + 1 < checks.length ? 'Done — next statement' : 'Done'}</button></div>`);
  const t0 = id => M.get(S, 'transactions', id);
  body.querySelectorAll('[data-ao]').forEach(row => {
    const t = t0(row.dataset.ao);
    row.querySelectorAll('[data-act2]').forEach(el => {
      const kind = el.dataset.act2;
      const go = () => {
        if (kind === 'keep') { RC.keepForNext(t, acc, c); M.put(S, 'transactions', t); toast(`Moved to the next statement — counted on ${accName} from ${M.addDays(c.to, 1)}`); }
        if (kind === 'move') { if (!el.value) return; t.accountId = el.value; RC.setPosted(t, acc, null); M.put(S, 'transactions', t); toast(`Moved to ${M.accName(S, el.value)}`); }
        if (kind === 'del') { M.remove(S, 'transactions', t.id); buzz('medium'); toast('Deleted · tap to undo', 5000, () => { const x = S.transactions.find(y => y.id === t.id); if (x) { x.deleted = false; M.put(S, 'transactions', x); commit(); statementCheck(checks, idx); } }); }
        if (kind === 'edit') return editTxn(t, {}, { returnTo: () => statementCheck(checks, idx) });
        commit(); statementCheck(checks, idx);
      };
      if (el.tagName === 'SELECT') el.onchange = go; else el.onclick = go;
    });
  });
  body.querySelectorAll('[data-fx]').forEach(el => (el.onchange = () => { if (el.checked) pick.add(el.dataset.fx); else pick.delete(el.dataset.fx); statementCheck(checks, idx); }));
  body.querySelector('#fixNone')?.addEventListener('click', () => { if (nPick) pick.clear(); else fixable.forEach(t => pick.add(t.id)); statementCheck(checks, idx); });
  body.querySelector('#fixDates')?.addEventListener('click', () => {
    let n = 0;
    for (const t of fixable) {
      if (!pick.has(t.id)) continue;
      const x = sd[t.id]; if (t.type !== 'transfer') t.date = x.date;
      RC.setPosted(t, acc, x.posted); M.put(S, 'transactions', t); n++;
    }
    if (!n) return toast('Nothing ticked');
    commit(); toast(`${n} date${n === 1 ? '' : 's'} now match the statement`); statementCheck(checks, idx);
  });
  body.querySelector('#done').onclick = () => {
    for (const t of res.matched) {
      if (t.checked?.[acc] === c.stmt) continue;
      RC.setChecked(t, acc, c.stmt); RC.setCarry(t, acc, null); M.put(S, 'transactions', t);
    }
    commit();
    if (idx + 1 < checks.length) return statementCheck(checks, idx + 1);
    closeSheet(); buzz('success');
  };
}
function upsertCycle(a, c) {
  const list = (a.cycles || []).filter(x => x.statementDate !== c.statementDate);
  const old = (a.cycles || []).find(x => x.statementDate === c.statementDate) || {};
  const merged = { ...old }; Object.entries(c).forEach(([k, v]) => { if (v != null) merged[k] = v; });
  if (!c.auto) delete merged.auto;                 // a real statement always wins over the estimate
  a.cycles = M.tidyCycles([...list, merged]);
}
// Once a card's statement date passes, record that cycle (statement + due date) from the learned pattern, so
// the payable stays until it is paid and the history is kept on every device. A real statement replaces it.
function autoCycles() {
  let n = 0; const t = today();
  for (const a of M.live(S, 'accounts')) {
    if (M.get(S, 'groups', a.groupId)?.kind !== 'card' || a.hidden) continue;
    const pc = X.predictCycle(a, t); if (!pc || pc.last > t) continue;
    const near = (a.cycles || []).some(c => Math.abs(Date.parse(pc.last) - Date.parse(c.statementDate)) / 864e5 <= 6);
    if (near) continue;
    upsertCycle(a, { statementDate: pc.last, dueDate: pc.lastDue, auto: true }); M.put(S, 'accounts', a); n++;
  }
  return n;
}

// ---------- mortgage documents (statements, annual statements, amortization schedule) ----------
function mortgageDocImport(docs, standalone = true) {
  const ms = M.live(S, 'mortgages');
  const num = docs.map(d => d.doc.number).find(Boolean);
  let target = ms.find(m => num && m.number === num) || (ms.length === 1 ? ms[0] : null);
  const body = openSheet('Mortgage documents', `
    <div class="hint">Found: ${docs.map(d => `<b>${esc({ info: 'balance statement', annual: `${d.doc.year} annual statement`, schedule: 'amortization schedule' }[d.doc.kind])}</b>`).join(', ')}.</div>
    <label>Apply to<select id="mt">${ms.map(m => `<option value="${m.id}" ${target?.id === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}<option value="">+ New mortgage from these documents</option></select></label>
    <div class="hint">Balances become checkpoints (your tracked balance is corrected to the lender's figure on that date). The schedule gives exact future interest/principal splits. Rate, payment and frequency are updated from the newest document.</div>
    <div class="row"><button class="primary" id="go">Apply</button></div>`);
  body.querySelector('#go').onclick = () => {
    const id = body.querySelector('#mt').value;
    let m = id ? M.get(S, 'mortgages', id) : null;
    if (!m) {
      const ann = docs.map(d => d.doc).filter(d => d.kind === 'annual').sort((a, b) => a.year - b.year)[0];
      m = { id: M.uid(), name: 'Home mortgage', lender: '', compounding: 'semiannual', principal: ann?.advances || ann?.opening || 0, startDate: ann ? `${ann.year}-01-01` : today(), rate: 0, frequency: 'monthly', payment: 0 };
      ensureMortgageAccount(m);
    }
    applyMortgageDocs(m, docs.map(d => d.doc));
    M.put(S, 'mortgages', m); M.materialize(S); commit();
    toast('Mortgage updated from lender documents'); mortgageDetail(m);
  };
}
function ensureMortgageAccount(m) {
  if (m.accountId && M.get(S, 'accounts', m.accountId)) return;
  const g = M.live(S, 'groups').find(g => g.kind === 'liability') || M.put(S, 'groups', { id: M.uid(), name: 'Loan', kind: 'liability', order: 99 });
  m.accountId = M.put(S, 'accounts', { id: 'acct_' + m.id, groupId: g.id, name: m.name, opening: 0, includeInTotals: true, mortgageAccount: true }).id;
}
function addCheckpoint(m, date, balance, note) {
  if (!date || !(balance >= 0)) return;
  m.checkpoints = [...(m.checkpoints || []).filter(c => c.date !== date), { date, balance, note }].sort((a, b) => a.date.localeCompare(b.date));
}
function applyMortgageDocs(m, docs) {
  docs = [...docs].sort((a, b) => (a.asOf || a.periodEnd || '').localeCompare(b.asOf || b.periodEnd || ''));
  for (const d of docs) {
    if (d.number) m.number = d.number;
    if (d.kind === 'annual') {
      addCheckpoint(m, d.periodEnd, d.closing, `${d.year} annual statement`);
      m.annual = { ...(m.annual || {}), [d.year]: { interest: d.interestPaid, principal: d.principalPaid, paid: d.totalPaid, closing: d.closing } };
      if (d.frequency || d.rate) m.rateChanges = [...(m.rateChanges || []).filter(c => c.date !== `${d.year}-01-01`), { date: `${d.year}-01-01`, rate: d.rate, frequency: d.frequency, payment: d.payment }];
      if (d.maturity) m.termEnd = d.maturity;
      if (d.advances > 0 && !(d.opening > 0) && (!m.principal || m.startDate >= `${d.year}-01-01`)) m.principal = d.advances;
    }
    if (d.kind === 'info') {
      addCheckpoint(m, d.asOf, d.balance, 'Lender balance statement');
      Object.assign(m, { payment: d.payment || m.payment, rate: d.rate || m.rate, frequency: d.frequency || m.frequency, compounding: d.rateType === 'variable' ? 'monthly' : 'semiannual' });
      if (d.amortYears) m.amortYears = Math.round(d.amortYears * 10) / 10;
      if (d.finalPayment) m.termEnd = d.finalPayment;
      if (d.nextDue) m.nextDue = d.nextDue;
    }
    if (d.kind === 'schedule') {
      addCheckpoint(m, d.asOf, d.balance, 'Amortization schedule');
      m.schedule = d.schedule; m.payment = d.payment || m.payment; m.frequency = d.frequency || m.frequency;
      if (d.schedule?.[0]?.date) m.nextDue = d.schedule[0].date;
    }
  }
  syncMortgageRepeat(m);
}
// Keep the repeat payment in step with the lender's next due date and amount.
function syncMortgageRepeat(m) {
  const rec = M.live(S, 'recurring').find(r => r.template?.type === 'mortgage' && r.template.mortgageId === m.id);
  if (rec && m.nextDue && m.nextDue > today()) {
    const freq = { monthly: 'monthly', biweekly: 'biweekly', accelBiweekly: 'biweekly', weekly: 'weekly', semimonthly: 'monthly' }[m.frequency] || rec.freq;
    if (!M.occurrences(rec, m.nextDue, m.nextDue).length || +rec.template.amount !== +m.payment || rec.freq !== freq) {
      Object.assign(rec, { startDate: m.nextDue, freq, materializedThrough: today() }); rec.template.amount = m.payment; M.put(S, 'recurring', rec);
    }
  }
}

// Turn past lender-payment expenses (and their repeat) into mortgage payments split into interest + principal.
function linkMortgagePayments(m) {
  const words = (m.lender || m.name || '').toLowerCase().split(/[^a-z]+/).filter(w => w.length > 3 && !/mortgage|home/.test(w));
  const isMortCat = id => /mortgage/i.test(M.catLabel(S, id));
  const matches = t => {
    const txt = `${t.note || ''} ${t.desc || ''}`.toLowerCase();
    return (words.some(w => txt.includes(w)) || isMortCat(t.categoryId) || (t.type === 'transfer' && /mortgage/i.test(M.accName(S, t.toAccountId))));
  };
  const cands = M.live(S, 'transactions').filter(t => t.type !== 'mortgage' && t.type !== 'income' && t.date >= m.startDate && t.date <= today() && +t.amount >= 50 && matches(t))
    .sort((a, b) => a.date.localeCompare(b.date));
  const counts = {}; cands.forEach(t => (counts[t.amount] = (counts[t.amount] || 0) + 1));
  const regular = new Set(Object.entries(counts).filter(([, n]) => n >= 2).map(([a]) => +a));
  (m.rateChanges || []).forEach(c => c.payment && regular.add(+c.payment)); if (m.payment) regular.add(+m.payment);
  const rows = cands.map(t => ({ t, on: true, pre: !regular.has(+t.amount) && ![...regular].some(r => Math.abs(r - t.amount) < 1) }));
  const recs = M.live(S, 'recurring').filter(r => r.template?.type !== 'mortgage' && matches(r.template || {}));
  const body = openSheet('Link past mortgage payments', `
    <div class="hint">These look like payments to ${esc(m.lender || m.name)}. Linked payments are split into interest and principal automatically, reduce the mortgage balance, and get a note like “🏡 Principal $818.75 · Interest $1,181.25 · Balance $543,166.99”. Amounts that aren't a regular payment are marked ⚡ prepayment (100% principal) — untick if wrong.</div>
    ${recs.length ? `<div class="hint">Repeat payment${recs.length > 1 ? 's' : ''} to convert: ${recs.map(r => `<b>${esc(r.template.note || '')}</b> ${fmt(r.template.amount)} ${M.FREQS[r.freq] || ''}`).join(', ')}</div>` : ''}
    <div class="list">${rows.map((r, i) => `<div class="imp-row" data-i="${i}"><input type="checkbox" data-k="on" checked>
      <div class="imp-main"><div>${esc(r.t.note || txLabel(r.t))}</div><small>${r.t.date} · ${esc(M.accName(S, r.t.accountId))}</small></div><b class="exp">${fmt(r.t.amount)}</b>
      <label class="check dupnote" style="color:var(--ink)"><input type="checkbox" data-k="pre" ${r.pre ? 'checked' : ''}> ⚡ Prepayment</label></div>`).join('') || '<div class="empty">No matching payments found. Check the lender name in Edit.</div>'}</div>
    <div class="sticky-bar"><button class="primary" id="go" style="width:100%">Link ${rows.length} payment${rows.length === 1 ? '' : 's'}${recs.length ? ` + ${recs.length} repeat` : ''}</button></div>`);
  body.querySelector('.list').onchange = e => { const r = rows[+e.target.closest('[data-i]').dataset.i]; r[e.target.dataset.k] = e.target.checked; };
  body.querySelector('#go').onclick = () => {
    const cats = {};
    for (const r of rows.filter(r => r.on)) {
      const t = r.t; if (t.categoryId) cats[t.categoryId] = (cats[t.categoryId] || 0) + 1;
      Object.assign(t, { type: 'mortgage', mortgageId: m.id, prepayment: r.pre || undefined }); delete t.toAccountId;
      M.put(S, 'transactions', t);
    }
    for (const r of recs) { r.template = { ...r.template, type: 'mortgage', mortgageId: m.id }; delete r.template.toAccountId; M.put(S, 'recurring', r); }
    const top = Object.entries(cats).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (top && !m.categoryId) m.categoryId = M.topCatId(S, top);
    if (m.categoryId) {
      const sub = name => M.live(S, 'categories').find(c => c.parentId === m.categoryId && c.name.toLowerCase() === name.toLowerCase())
        || M.put(S, 'categories', { id: M.uid(), type: 'expense', name, emoji: '', parentId: m.categoryId, order: S.categories.length });
      m.interestCategoryId = m.interestCategoryId || sub('Interest').id; m.principalCategoryId = m.principalCategoryId || sub('Principal').id;
    }
    M.put(S, 'mortgages', m); syncMortgageRepeat(m); M.refreshMortgageNotes(S); commit();
    toast(`Linked ${rows.filter(r => r.on).length} payments`); mortgageDetail(m);
  };
}

// ---------- private setup file (made from your statements; never stored on GitHub) ----------
function applySetup(data) {
  const accs = M.live(S, 'accounts');
  const find = e => {
    const names = [e.match?.name, ...(e.match?.aliases || [])].filter(Boolean).map(n => n.toLowerCase());
    return accs.find(a => names.includes(a.name.toLowerCase())) || accs.find(a => names.some(n => a.name.toLowerCase().includes(n) || n.includes(a.name.toLowerCase())));
  };
  const entries = (data.accounts || []).map(e => ({ e, acc: find(e) }));
  const body = openSheet('Apply setup file', `
    <div class="hint">${esc(data.title || 'Setup from your statements')}. Pick the matching account for each item — anything set to “skip” is left alone.</div>
    <div class="list">${entries.map((x, i) => `<div class="li" style="display:block"><b>${esc(x.e.label || x.e.match?.name)}</b><small>${esc(x.e.summary || '')}</small>
      <select data-i="${i}" style="margin-top:6px"><option value="">— skip —</option>${accountOptions(x.acc?.id || '').replace(/<option value="">—<\/option>/, '')}</select></div>`).join('')}</div>
    ${(data.mortgages || []).length ? `<div class="hint">Mortgage: <b>${esc(data.mortgages.map(m => m.name).join(', '))}</b> with ${data.mortgages[0].checkpoints?.length || 0} statement balances and ${data.mortgages[0].schedule?.length || 0} scheduled payments. After applying, use “Link past payments” on the mortgage.</div>` : ''}
    <div class="row"><button class="primary" id="go">Apply</button></div>`);
  if (!entries.every(x => x.acc)) entries.forEach((x, i) => { const sel = body.querySelector(`select[data-i="${i}"]`); if (!x.acc) sel.value = ''; else sel.value = x.acc.id; });
  body.querySelector('#go').onclick = () => {
    let n = 0;
    entries.forEach((x, i) => {
      const id = body.querySelector(`select[data-i="${i}"]`).value; const a = id && M.get(S, 'accounts', id); if (!a) return;
      const set = x.e.set || {};
      if (set.numbers) a.numbers = [...new Set([...I.accountEndings(a), ...set.numbers.split(/[,\s]+/).filter(Boolean)])].join(', ');
      ['dueDays', 'statementDay'].forEach(k => set[k] != null && (a[k] = set[k]));
      if (set.importSigs) a.importSigs = [...new Set([...(a.importSigs || []), ...set.importSigs])];
      if (set.statementLabels) a.statementLabels = [...new Set([...(a.statementLabels || []), ...set.statementLabels])];
      (x.e.cycles || []).forEach(c => upsertCycle(a, c));
      if (x.e.plans) { const by = new Map((a.plans || []).map(p => [p.start + '|' + p.original, p])); x.e.plans.forEach(p => by.set(p.start + '|' + p.original, p)); a.plans = [...by.values()]; }
      M.put(S, 'accounts', a); n++;
    });
    for (const dm of data.mortgages || []) {
      let m = M.live(S, 'mortgages').find(x => (dm.number && x.number === dm.number) || x.id === dm.id);
      const { checkpoints = [], rateChanges = [], annual = {}, ...fields } = dm;
      if (!m) { m = { ...fields }; ensureMortgageAccount(m); }
      else Object.assign(m, Object.fromEntries(Object.entries(fields).filter(([k]) => !['id', 'accountId'].includes(k))));
      checkpoints.forEach(c => addCheckpoint(m, c.date, c.balance, c.note));
      m.rateChanges = [...(m.rateChanges || []).filter(c => !rateChanges.some(r => r.date === c.date)), ...rateChanges];
      m.annual = { ...(m.annual || {}), ...annual };
      const acc = M.get(S, 'accounts', m.accountId); if (acc) { acc.name = m.name; M.put(S, 'accounts', acc); }
      M.put(S, 'mortgages', m);
    }
    closeSheet(); commit(); toast(`Setup applied to ${n} account${n === 1 ? '' : 's'}${(data.mortgages || []).length ? ' + mortgage' : ''}`);
    if ((data.mortgages || []).length) { tab = 'more'; render(); listMortgages(); }
  };
}

// ---------- needs attention: card payments, bills to add, suggestions ----------
// Existing users: offer the expanded category set once (nothing is added without their OK).
// New device / new browser: offer to bring the data back with one Google sign-in.
function welcomeBanner() {
  if (L.clientId || L.welcomeDone || M.live(S, 'transactions').length) return '';
  return `<div class="banner" style="display:block;padding:14px 16px"><b>👋 Welcome to MoneyBook</b><br>
    <span class="sub2">Already use MoneyBook on another device? Sign in with the same Google account and your data comes back.</span>
    <div class="btnrow" style="padding:10px 0 0"><button class="primary" data-act="welcomeSignIn">Sign in with Google</button><button class="secondary" data-act="welcomeFresh">Start fresh</button></div></div>`;
}
function catPackBanner() {
  if ((S.settings.catPack || 0) >= 3 || !M.live(S, 'transactions').length) return '';
  return `<div class="banner" style="display:flex;gap:8px;align-items:center"><span style="flex:1">🗂️ <b>New categories available</b> — subscriptions, medicines, dry fruits, kids' clothes, car maintenance and more. Pick the ones you want.</span><button class="secondary" data-act="catPackReview" style="padding:6px 12px">Review</button><button class="secondary" data-act="catPackDismiss" style="padding:6px 10px" aria-label="Dismiss">✕</button></div>`;
}
const catPackDone = () => { S.settings = { ...S.settings, catPack: 3, updatedAt: Date.now() }; commit(); };
// ---------- price book ----------
const pc = v => v == null ? '—' : `${v > 0.05 ? '▲' : v < -0.05 ? '▼' : '■'} ${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
const pcCls = v => v == null ? '' : v > 0.05 ? 'exp' : v < -0.05 ? 'inc' : '';
const unitP = (v, unit) => `${fmt(v)}${PB.UNIT_LABEL[unit]}`;
const monthName = m => `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
let scBusy = false;
// Government data: the Android app downloads it (the phone's own connection); everything else gets it through sync.
async function refreshStatCanQuietly(force = false) {
  if (scBusy) return; scBusy = true;
  try { const before = S.statcan?.fetchedAt; await PB.refreshStatCan(S, N.httpJson, { force }); if (S.statcan?.fetchedAt !== before) { await commit(); return 'ok'; } return 'same'; }
  catch (e) { return e.message || String(e); }
  finally { scBusy = false; }
}
// A small line chart: your monthly price (solid) and the government average (dashed), with month ticks.
function priceChart(rows, gov) {
  const ms = [...new Set([...rows.map(r => r.k), ...Object.keys(gov || {})])].sort();
  const from = rows[0]?.k || ms[0]; const months = ms.filter(m => m >= (from < ms[ms.length - 1] ? (() => { const d = new Date(+from.slice(0, 4), +from.slice(5) - 4, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })() : from));
  if (months.length < 2) return '';
  const mine = Object.fromEntries(rows.map(r => [r.k, r.avg])), vals = months.flatMap(m => [mine[m], gov?.[m]]).filter(v => v != null);
  const lo = Math.min(...vals) * 0.95, hi = Math.max(...vals) * 1.05, W = 340, H = 140, X = i => 34 + i * (W - 44) / (months.length - 1), Y = v => H - 18 - (v - lo) / (hi - lo || 1) * (H - 30);
  const line = (src, dash) => { let d = '', pen = false; months.forEach((m, i) => { const v = src[m]; if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)} `; pen = true; });
    return d ? `<path d="${d}" fill="none" stroke="${dash ? 'var(--mute)' : 'var(--accent)'}" stroke-width="2" ${dash ? 'stroke-dasharray="5 4"' : ''}/>` : ''; };
  const dots = months.map((m, i) => mine[m] != null ? `<circle cx="${X(i).toFixed(1)}" cy="${Y(mine[m]).toFixed(1)}" r="3" fill="var(--accent)"/>` : '').join('');
  const step = Math.ceil(months.length / 6), ticks = months.map((m, i) => i % step === 0 || i === months.length - 1 ? `<text x="${X(i)}" y="${H - 3}" font-size="9" text-anchor="middle" fill="var(--mute)">${MONTHS[+m.slice(5) - 1]}${m.endsWith('-01') || i === 0 ? ' ' + m.slice(2, 4) : ''}</text>` : '').join('');
  const yl = [lo, (lo + hi) / 2, hi].map(v => `<text x="2" y="${Y(v) + 3}" font-size="9" fill="var(--mute)">${v >= 10 ? v.toFixed(0) : v.toFixed(2)}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:520px" role="img" aria-label="Price by month">${yl}${ticks}${line(gov || {}, true)}${line(mine, false)}${dots}</svg>
    <div class="hint" style="margin:2px 0 8px">● solid: what you paid (monthly average)${gov ? ' · - - dashed: Statistics Canada average' : ''}</div>`;
}
function priceBook(tab = L.pbTab || 'items', opts = {}) {
  PB.useStatCan(S); L.pbTab = tab; saveLocal();
  const its = PB.items(S), sc = PB.statcan(), lm = PB.latestMonth(), t0 = today();
  const scLine = sc ? `🇨🇦 Statistics Canada data up to <b>${lm ? monthName(lm) : '—'}</b> · checked ${new Date(sc.fetchedAt).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })}`
    : '🇨🇦 Government data not downloaded yet';
  let h = `<div class="hint" style="display:flex;gap:8px;align-items:center;margin-top:0"><span style="flex:1">${scLine}</span><button class="secondary" id="scr" style="padding:4px 10px;margin:0">${scBusy ? '…' : 'Refresh'}</button></div>
    <div class="seg" id="pbt"><button data-t="items" class="${tab === 'items' ? 'on' : ''}">🏷️ Items</button><button data-t="infl" class="${tab === 'infl' ? 'on' : ''}">📈 vs inflation</button></div>`;
  const old = PB.untidied(S);
  const tidyBtn = old.length && A.enabled() ? `<div class="banner">🧾 ${old.length} older receipt${old.length > 1 ? 's have' : ' has'} an item list but no price-book details. <button class="secondary" id="tidy" style="padding:4px 10px;margin-top:6px">Add them with AI</button><br><small class="sub2">Sizes are usually missing on older ones, so most become “each”. About $0.001 per receipt.</small></div>` : '';
  if (!its.length) {
    h += `<div class="empty" style="text-align:left">No grocery prices yet.<br><br>Scan a grocery receipt with the ✨ AI reader (More › AI assistant) — every food item is saved here with its size and price per kg, litre or each, by month and year.</div>` + tidyBtn;
  } else if (tab === 'items') {
    const q = (opts.q || '').toLowerCase(), g = opts.g || '';
    const groups = [...new Set(its.map(i => i.group))];
    const y = +t0.slice(0, 4);
    const rows = its.filter(i => (!g || i.group === g) && (!q || i.name.toLowerCase().includes(q))).map(i => {
      const yr = PB.byPeriod(i.rows, 4), cur = yr.find(r => r.k === String(y)) || yr[yr.length - 1], prev = yr.find(r => +r.k === +cur.k - 1);
      return { i, ch: prev ? PB.pct(cur.avg, prev.avg) : null, cur };
    }).sort((a, b) => b.i.rows.length - a.i.rows.length || a.i.name.localeCompare(b.i.name));
    h += `<input id="pbq" type="search" placeholder="Search items" value="${esc(opts.q || '')}" autocomplete="off">
      <div class="chips" id="pbg" style="display:flex;gap:6px;flex-wrap:wrap;margin:-4px 0 8px"><button class="secondary ${g ? '' : 'on'}" data-g="" style="padding:4px 10px;margin:0">All</button>${groups.map(k => `<button class="secondary ${g === k ? 'on' : ''}" data-g="${k}" style="padding:4px 10px;margin:0">${PB.GROUPS[k]?.emoji || ''} ${PB.GROUPS[k]?.label || k}</button>`).join('')}</div>
      <div class="list">${rows.map(({ i, ch, cur }) => `<div class="li" data-pi="${esc(i.key)}|${i.unit}"><div class="grow">${PB.GROUPS[i.group]?.emoji || ''} ${esc(i.name)}
        <small>${unitP(i.last.unitPrice, i.unit)}${i.unit === 'kg' ? ` · ${fmt(PB.perLb(i.last.unitPrice))}/lb` : ''} · ${esc(i.last.store)} ${i.last.date.slice(5)} · ${i.rows.length}×</small></div>
        <div style="text-align:right"><b class="${pcCls(ch)}" style="font-size:13px">${ch == null ? '' : pc(ch)}</b><small class="sub2" style="display:block">${ch == null ? `avg ${cur.k}` : `${cur.k} vs ${+cur.k - 1}`}</small></div></div>`).join('') || '<div class="empty">No match.</div>'}</div>` + tidyBtn;
  } else {
    // your basket vs the official food-from-stores inflation, by year and by group
    const years = [...new Set(M.live(S, 'prices').map(p => +p.date.slice(0, 4)))].sort();
    const y = opts.y || years[years.length - 1];
    const lastM = Math.min(y === +t0.slice(0, 4) ? +t0.slice(5, 7) : 12, lm && +lm.slice(0, 4) === y ? +lm.slice(5, 7) : 12);
    const months = Array.from({ length: lastM }, (_, i) => i + 1);
    const mine = PB.basketChange(S, y, { months }), gov = PB.cpiChange(PB.ALL_FOOD_CPI, y, months);
    const span = lastM === 12 ? `${y} vs ${y - 1}` : `Jan–${MONTHS[lastM - 1]} ${y} vs same months ${y - 1}`;
    const diff = mine.change != null && gov ? mine.change - gov.change : null;
    h += `<div class="seg" id="pby" style="margin-top:-4px">${years.slice(-4).map(v => `<button data-y="${v}" class="${v === y ? 'on' : ''}">${v}</button>`).join('')}</div>
      <div class="cards">
        <div class="card"><small>Your grocery prices</small><b class="${pcCls(mine.change)}" style="font-size:22px">${pc(mine.change)}</b><small>${mine.items.length} item${mine.items.length === 1 ? '' : 's'} bought in both years</small></div>
        <div class="card"><small>Food from stores (CPI${gov ? ', ' + gov.geo : ''})</small><b class="${pcCls(gov?.change)}" style="font-size:22px">${pc(gov?.change)}</b><small>${gov ? `official, ${gov.months} month${gov.months > 1 ? 's' : ''}` : sc ? 'not published yet' : 'tap Refresh'}</small></div>
      </div>
      <div class="hint">${span}. ${diff == null ? (mine.change == null ? `Your figure needs the same items bought in ${y - 1} and ${y} — it fills in as receipts build up.` : '') :
        Math.abs(diff) < 1 ? 'Your prices are moving <b>in line</b> with official food inflation.' : `Your prices rose <b>${Math.abs(diff).toFixed(1)} points ${diff > 0 ? 'faster' : 'slower'}</b> than official food inflation.`}
        Expect some gap: the CPI tracks the same products in many stores, while yours reflects where you shop, sales and package sizes.</div>
      <div class="section-title">By group</div>
      <div class="tablewrap"><table><tr><th style="text-align:left">Group</th><th>You</th><th>CPI</th><th>Items</th></tr>${Object.entries(PB.GROUPS).map(([k, gr]) => {
        const a = PB.basketChange(S, y, { group: k, months }), b = PB.cpiChange(gr.cpi, y, months);
        if (a.change == null && !its.some(i => i.group === k)) return '';
        return `<tr><td style="text-align:left">${gr.emoji} ${gr.label}</td><td class="${pcCls(a.change)}">${pc(a.change)}</td><td class="${pcCls(b?.change)}">${pc(b?.change)}</td><td>${a.items.length}</td></tr>`; }).join('')}</table></div>
      <div class="section-title">Month by month (each month vs a year earlier)</div>
      <div class="tablewrap"><table><tr><th style="text-align:left">Month</th><th>You</th><th>CPI</th></tr>${Array.from({ length: 12 }, (_, k) => { const d = new Date(+t0.slice(0, 4), +t0.slice(5, 7) - 1 - k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })
        .map(m => { const a = PB.monthlyYoY(S, m), b = PB.cpiYoYMonth(PB.ALL_FOOD_CPI, m); return a || b != null ? `<tr><td style="text-align:left">${monthName(m)}</td><td class="${pcCls(a?.change)}">${a ? pc(a.change) : '—'}</td><td class="${pcCls(b)}">${pc(b)}</td></tr>` : ''; }).join('') || '<tr><td colspan="3">Not enough data yet.</td></tr>'}</table></div>
      ${mine.items.length ? `<div class="section-title">Biggest items in your figure</div><div class="list">${mine.items.slice(0, 12).map(x => `<div class="li" data-pi="${esc(x.it.key)}|${x.it.unit}"><div class="grow">${esc(x.it.name)}<small>${fmt(x.w)} spent in ${y}</small></div><b class="${pcCls(x.ch)}">${pc(x.ch)}</b></div>`).join('')}</div>` : ''}
      <div class="hint">Your figure: each item's average price per kg/L/each in ${y} vs ${y - 1}, weighted by what you spent on it. Source: Statistics Canada, table 18-10-0004-01 (Consumer Price Index, Ontario).</div>`;
  }
  const body = openSheet('Price book', h);
  body.querySelector('#pbt').onclick = e => { const b = e.target.closest('button'); if (b) priceBook(b.dataset.t); };
  body.querySelector('#pby')?.addEventListener('click', e => { const b = e.target.closest('button'); if (b) priceBook('infl', { y: +b.dataset.y }); });
  const q = body.querySelector('#pbq'); if (q) q.oninput = () => { const pos = q.selectionStart; priceBook('items', { ...opts, q: q.value }); const q2 = $('#sheet #pbq'); q2.focus(); q2.setSelectionRange(pos, pos); };
  body.querySelector('#pbg')?.addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) priceBook('items', { ...opts, g: b.dataset.g }); });
  body.querySelectorAll('[data-pi]').forEach(el => (el.onclick = () => { const [k, u] = el.dataset.pi.split('|'); priceItem(k, u, () => priceBook(tab, opts)); }));
  body.querySelector('#scr')?.addEventListener('click', async e => {
    e.target.textContent = '…'; const r = await refreshStatCanQuietly(true);
    toast(r === 'ok' || r === 'same' ? 'Statistics Canada data is up to date' : `Couldn’t reach Statistics Canada: ${r}`, 4000); priceBook(tab, opts);
  });
  body.querySelector('#tidy')?.addEventListener('click', async e => {
    e.target.disabled = true; let done = 0;
    try {
      for (let i = 0; i < old.length; i += 8) {
        const batch = old.slice(i, i + 8), lines = [];
        batch.forEach(t => t.items.forEach((it, k) => lines.push({ t, k, desc: it.desc, amount: it.amount, store: t.note })));
        e.target.textContent = `Reading ${Math.min(i + 8, old.length)} of ${old.length}…`;
        const res = await A.tidyItems(lines);
        for (const r of res) { const l = lines[r.i]; if (l && r.pb) l.t.items[l.k] = { ...l.t.items[l.k], pb: r.pb }; }
        for (const t of batch) { if (t.items.some(x => x.pb)) { M.put(S, 'transactions', t); PB.syncFromTxn(S, t); done++; } }
      }
      toast(`Added items from ${done} receipt${done === 1 ? '' : 's'}`);
    } catch (err) { toast('AI: ' + err.message, 4000); }
    await commit(); refreshStatCanQuietly(); priceBook(tab, opts);
  });
  if (!sc || Date.now() - sc.fetchedAt > 6 * 864e5) refreshStatCanQuietly().then(r => { if (r === 'ok' && $('#sheet h2')?.textContent.startsWith('Price book')) priceBook(tab, opts); });
}
function priceItem(key, unit, back) {
  PB.useStatCan(S);
  const it = PB.items(S).find(i => i.key === key && i.unit === unit); if (!it) return back?.();
  const mo = PB.byPeriod(it.rows, 7), yr = PB.byPeriod(it.rows, 4);
  const gov = it.statcan ? PB.govPrices(it.statcan, unit) : null;
  const lb = unit === 'kg';
  const body = openSheet(`${PB.GROUPS[it.group]?.emoji || ''} ${it.name}`, `
    <div class="cards">
      <div class="card"><small>Last paid</small><b>${unitP(it.last.unitPrice, unit)}</b><small>${lb ? `${fmt(PB.perLb(it.last.unitPrice))}/lb · ` : ''}${esc(it.last.store)} ${it.last.date}</small></div>
      <div class="card"><small>Lowest</small><b class="inc">${unitP(Math.min(...it.rows.map(p => p.unitPrice)), unit)}</b><small>${(() => { const p = it.rows.reduce((a, b) => (b.unitPrice < a.unitPrice ? b : a)); return `${esc(p.store)} ${p.date}`; })()}</small></div>
    </div>
    ${priceChart(mo, gov?.by)}
    ${gov ? `<div class="hint" style="margin-top:0">Compared with Statistics Canada “${esc(gov.name)}” (${gov.geo} average), shown ${PB.UNIT_LABEL[unit].trim()}.</div>` : `<div class="hint" style="margin-top:0">${PB.productNames().length ? 'Not matched to a Statistics Canada product.' : ''}</div>`}
    <div class="section-title">By year</div>
    <div class="tablewrap"><table><tr><th style="text-align:left">Year</th><th>Average</th>${lb ? '<th>/lb</th>' : ''}<th>Low</th><th>High</th><th>Change</th></tr>${[...yr].reverse().map((r, i, a) => { const p = a[i + 1]; const ch = p ? PB.pct(r.avg, p.avg) : null;
      return `<tr><td style="text-align:left">${r.k}</td><td>${fmt(r.avg)}</td>${lb ? `<td>${fmt(PB.perLb(r.avg))}</td>` : ''}<td>${fmt(r.min)}</td><td>${fmt(r.max)}</td><td class="${pcCls(ch)}">${pc(ch)}</td></tr>`; }).join('')}</table></div>
    <div class="section-title">By month</div>
    <div class="tablewrap"><table><tr><th style="text-align:left">Month</th><th>You paid</th>${gov ? `<th>${gov.geo} avg</th><th>Diff</th>` : ''}<th>Buys</th><th style="text-align:left">Stores</th></tr>${[...mo].reverse().map(r => { const g = gov?.by[r.k];
      return `<tr><td style="text-align:left">${monthName(r.k)}</td><td>${fmt(r.avg)}</td>${gov ? `<td>${g != null ? fmt(g) : '—'}</td><td class="${pcCls(g != null ? PB.pct(r.avg, g) : null)}">${g != null ? pc(PB.pct(r.avg, g)) : ''}</td>` : ''}<td>${r.n}</td><td style="text-align:left;white-space:nowrap">${esc(r.stores.join(', '))}</td></tr>`; }).join('')}</table></div>
    <div class="section-title">Purchases</div>
    <div class="list">${[...it.rows].reverse().map(p => `<div class="li" data-ptx="${p.txnId}"><div class="grow">${p.date} · ${esc(p.store)}<small>${+p.qty.toFixed(3)} ${unit === 'each' ? '×' : unit} for ${fmt(p.paid)}</small></div><b>${unitP(p.unitPrice, unit)}</b></div>`).join('')}</div>
    <label>Name (rename, or type another item's name to merge them)<input id="pin" value="${esc(it.name)}" list="pinl" autocomplete="off"><datalist id="pinl">${PB.items(S).filter(x => x.key !== key && x.unit === unit).map(x => `<option value="${esc(x.name)}">`).join('')}</datalist></label>
    ${PB.productNames().length ? `<label>Statistics Canada product to compare with<select id="pis"><option value="">— none —</option>${PB.productNames().filter(n => PB.productUnit(n).unit === unit).map(n => `<option ${n === it.statcan ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}
    <button class="primary" id="pisave" style="width:100%">Save</button>`);
  sheetReturn = back || null;
  body.querySelectorAll('[data-ptx]').forEach(el => (el.onclick = () => { const t = M.get(S, 'transactions', el.dataset.ptx); if (t) editTxn(t, {}, { returnTo: () => priceItem(key, unit, back) }); else toast('That expense was deleted — its price is kept here'); }));
  body.querySelector('#pisave').onclick = async () => {
    const nn = body.querySelector('#pin').value.trim(), st = body.querySelector('#pis')?.value;
    let k = key;
    if (nn && nn !== it.name) { PB.renameItem(S, key, nn); k = PB.keyOf(nn); }
    if (st !== undefined && st !== (it.statcan || '')) for (const p of M.live(S, 'prices')) if (p.key === k && p.unit === unit) M.put(S, 'prices', { ...p, statcan: st || undefined });
    await commit(); toast('Saved'); if (st) refreshStatCanQuietly().then(() => priceItem(k, unit, back)); else priceItem(k, unit, back);
  };
}

// ---------- owed to me ----------
function owedBanner() {
  const o = M.owedList(S); if (!o.length || o.length === owedDue().length) return '';   // all already under "Needs attention"
  const tot = o.reduce((a, t) => a + M.owedLeft(S, t), 0), who = [...new Set(o.map(t => t.owed.who).filter(Boolean))];
  return `<div class="banner" data-act="owedScreen" style="cursor:pointer">👥 <b>${fmt(tot)} owed to you</b>${who.length ? ' by ' + esc(who.slice(0, 3).join(', ')) + (who.length > 3 ? '…' : '') : ''} — tap to see or mark paid ›</div>`;
}
function owedScreen() {
  const o = M.owedList(S), t0 = today();
  const byWho = {}; o.forEach(t => { const k = t.owed.who || '—'; byWho[k] = (byWho[k] || 0) + M.owedLeft(S, t); });
  const body = openSheet('Owed to me', `
    <div class="hint">Purchases you made for someone else. When they pay you (cash or e-transfer), tap <b>Got paid</b> — the money is linked to the purchase, so it isn't counted as income and the purchase only counts for your share.</div>
    ${Object.keys(byWho).length > 1 ? `<div class="list">${Object.entries(byWho).sort((a, b) => b[1] - a[1]).map(([w, v]) => `<div class="li"><div class="grow">${esc(w)}</div><b>${fmt(v)}</b></div>`).join('')}</div><div class="section-title">Purchases</div>` : ''}
    <div class="list">${o.map(t => `<div class="li" data-ow="${t.id}"><div class="grow">${esc(t.owed.who || 'Someone')} · ${esc(t.note || txLabel(t))}
      <small>${t.date} · paid ${fmt(t.amount)}${M.reimbursedOf(S, t.id) ? ` · ${fmt(M.reimbursedOf(S, t.id))} back so far` : ''}${t.owed.remind ? ` · ${t.owed.remind <= t0 ? '<span class="exp">reminder ' + t.owed.remind + '</span>' : 'reminder ' + t.owed.remind}` : ''}</small></div>
      <b>${fmt(M.owedLeft(S, t))}</b><button class="secondary" data-gp="${t.id}" style="padding:6px 10px;margin-left:6px">Got paid</button></div>`).join('') || '<div class="empty">Nobody owes you anything right now.<br>When you add an expense, tick “👥 Someone owes me for this”.</div>'}</div>`);
  body.querySelectorAll('[data-gp]').forEach(b => (b.onclick = e => { e.stopPropagation(); gotPaid(b.dataset.gp, owedScreen); }));
  body.querySelectorAll('[data-ow]').forEach(el => (el.onclick = () => editTxn(M.get(S, 'transactions', el.dataset.ow), {}, { returnTo: owedScreen })));
}
const owedDue = () => M.owedList(S).filter(t => t.owed.remind && t.owed.remind <= today());
function attentionHtml() {
  const rd = S.settings.remindDays ?? 3;
  const cards = X.cardStatuses(S).filter(c => c.status === 'due' || c.status === 'overdue');
  const bills = X.billReminders(S, today(), rd);
  const nSug = suggestionCount();
  const m0 = M.ymd(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), m1 = M.ymd(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0));
  const buds = X.budgetStatus(S, m0, m1).filter(b => b.status === 'over' || b.status === 'near');
  const lows = forecastLows(), owes = owedDue();
  if (!cards.length && !bills.length && !nSug && !buds.length && !lows.length && !owes.length) return '';
  const line = (icon, main, sub, btns, warn) => `<div class="li"><span style="font-size:20px">${icon}</span><div class="grow"><span class="${warn ? 'exp' : ''}">${main}</span><small>${sub}</small></div>${btns}</div>`;
  return `<div class="section-title">Needs attention</div><div class="list">` +
    cards.map(c => line('💳', `${esc(c.account.name)} — ${fmt(c.remaining)} ${c.status === 'overdue' ? 'was due' : 'due'} ${c.dueDate.slice(5)}`,
      `${c.status === 'overdue' ? 'Overdue — not showing as paid' : `${c.daysLeft} day${c.daysLeft === 1 ? '' : 's'} left · not paid yet`}${c.paid ? ` · ${fmt(c.paid)} paid so far` : ''}${c.minPayment ? ` · min ${fmt(c.minPayment)}` : ''}${c.predicted ? ` · estimated (statement ~${c.statementDate.slice(5)})` : ''}`,
      `<button class="secondary" data-act="payCard" data-id="${c.account.id}" data-amt="${c.remaining}" style="padding:6px 10px">Pay</button>`, c.status === 'overdue' || c.daysLeft <= rd)).join('') +
    bills.map(b => line('🔌', `${esc(b.recurring.template.note || 'Bill')} — about ${fmt(b.recurring.template.amount)}`,
      `${b.overdue ? `Usually around ${b.date.slice(5)} — not added yet` : `Due ${b.date.slice(5)} · reminder`}`,
      `<button class="secondary" data-act="addBill" data-id="${b.recurring.id}" data-date="${b.date}" style="padding:6px 10px">Add</button><button class="secondary" data-act="skipBill" data-id="${b.recurring.id}" data-date="${b.date}" style="padding:6px 8px;margin-left:4px">Skip</button>`, b.overdue)).join('') +
    owes.map(t => line('👥', `${esc(t.owed.who || 'Someone')} owes you ${fmt(M.owedLeft(S, t))}`, `${esc(t.note || txLabel(t))} on ${t.date} · reminder ${t.owed.remind}`,
      `<button class="secondary" data-act="gotPaid" data-id="${t.id}" style="padding:6px 10px">Got paid</button>`)).join('') +
    lows.map(a => line('📉', `${esc(a.name)} may drop to ${fmt(a.min)}`, `around ${a.minDate.slice(5)} with scheduled payments — see forecast`, '<span class="chev">›</span>', true).replace('<div class="li">', '<div class="li" data-act="forecast">')).join('') +
    buds.map(b => line('🎯', `${esc(b.category.name)}: ${fmt(b.spent)} of ${fmt(b.budget)}`, b.status === 'over' ? `${fmt(-b.left)} over budget this month` : `${Math.round(b.pct * 100)}% used`, '<span class="chev">›</span>', b.status === 'over').replace('<div class="li">', '<div class="li" data-act="budgets">')).join('') +
    (nSug ? line('✨', `${nSug} suggestion${nSug === 1 ? '' : 's'} for your scheduled payments`, 'Duplicates to remove and regular bills to schedule', '<span class="chev">›</span>').replace('<div class="li">', '<div class="li" data-act="suggestions">') : '') +
    '</div>';
}
let lowCache = { at: 0, v: [] };
function forecastLows() {
  if (Date.now() - lowCache.at < 4000) return lowCache.v;
  lowCache = { at: Date.now(), v: X.forecast(S, today(), 30).accounts.filter(a => a.min < 0) };
  return lowCache.v;
}
let sugCache = { at: 0, n: 0 };
function suggestionCount() {
  if (Date.now() - sugCache.at < 4000) return sugCache.n;
  sugCache = { at: Date.now(), n: X.redundantSchedules(S).length + X.predictRecurring(S).length };
  return sugCache.n;
}
function suggestions() {
  const red = X.redundantSchedules(S), pred = X.predictRecurring(S);
  const kindTxt = { utility: '🔔 Reminder only — amount varies, you add it', phone: 'Auto-posts (auto-debit)', other: 'Auto-posts on the due date' };
  const body = openSheet('Smart suggestions', `
    <div class="section-title">Duplicate or outdated scheduled payments (${red.length})</div>
    <div class="list">${red.map((r, i) => `<div class="li"><div class="grow">${esc(r.drop?.template?.note || r.dropTxn?.note || '')} ${fmt(r.drop?.template?.amount ?? r.dropTxn?.amount)}<small>${esc(r.why)}</small></div><button class="secondary" data-rm="${i}" style="padding:6px 10px">Remove</button></div>`).join('') || '<div class="empty">Nothing redundant 👍</div>'}</div>
    ${red.length > 1 ? '<div class="row"><button class="secondary" id="rmAll">Remove all</button></div>' : ''}
    <div class="section-title">Regular charges not scheduled yet (${pred.length})</div>
    <div class="list">${pred.map((p, i) => `<div class="li"><div class="grow">${esc(p.note)} — ${p.variable ? 'about ' : ''}${fmt(p.amount)}<small>${M.FREQS[p.freq]} · next ~${p.nextDate} · seen ${p.count}× · ${esc(M.accName(S, p.accountId))}<br>${kindTxt[p.kind]}</small></div><button class="secondary" data-add="${i}" style="padding:6px 10px">Add</button></div>`).join('') || '<div class="empty">All regular charges are scheduled 👍</div>'}</div>
    ${pred.length > 1 ? '<div class="row"><button class="primary" id="addAll">Add all</button></div>' : ''}
    <div class="hint pad">Phone and internet are scheduled to post automatically (they're auto-debit) with no reminder. Utilities become reminders that appear under “Needs attention” until you add the actual bill.</div>`);
  const drop = r => { if (r.drop) M.remove(S, 'recurring', r.drop.id); if (r.dropTxn) M.remove(S, 'transactions', r.dropTxn.id); };
  const add = p => M.put(S, 'recurring', { id: M.uid(), freq: p.freq, interval: 1, startDate: p.nextDate, materializedThrough: today(), mode: p.kind === 'utility' ? 'remind' : 'auto', predicted: true,
    template: { type: 'expense', amount: p.amount, accountId: p.accountId, categoryId: p.categoryId, note: p.note } });
  body.querySelectorAll('[data-rm]').forEach(b => (b.onclick = () => { drop(red[+b.dataset.rm]); sugCache.at = 0; commit(); suggestions(); }));
  body.querySelectorAll('[data-add]').forEach(b => (b.onclick = () => { add(pred[+b.dataset.add]); sugCache.at = 0; commit(); suggestions(); }));
  body.querySelector('#rmAll')?.addEventListener('click', () => { red.forEach(drop); sugCache.at = 0; commit(); suggestions(); });
  body.querySelector('#addAll')?.addEventListener('click', () => { pred.forEach(add); sugCache.at = 0; commit(); suggestions(); toast(`Scheduled ${pred.length} payments`); });
}

// ---------- duplicate clean-up for existing data ----------
function dupScan() {
  const groups = I.findExistingDuplicates(S);
  const extra = groups.reduce((a, g) => a + g.length - 1, 0);
  const body = openSheet('Find duplicate entries', `
    <div class="hint">Entries with the same date, amount, account and note. The first one is kept; the copies are listed for removal. Check each — two identical purchases on the same day can be real.</div>
    ${groups.length ? `<div class="row" style="margin-top:0"><button class="danger" id="all">Remove all ${extra} cop${extra === 1 ? 'y' : 'ies'}</button></div>` : ''}
    <div class="list">${groups.map((g, i) => `<div class="li"><div class="grow">${esc(g[0].note || txLabel(g[0]))}<small>${g[0].date} · ${esc(M.accName(S, g[0].accountId))} · ${g.length}× ${fmt(g[0].amount)}</small></div><button class="secondary" data-g="${i}" style="padding:6px 10px">Remove ${g.length - 1}</button></div>`).join('') || '<div class="empty">No duplicates found 🎉</div>'}</div>`);
  const drop = g => g.slice(1).forEach(t => M.remove(S, 'transactions', t.id));
  body.querySelectorAll('[data-g]').forEach(b => (b.onclick = () => { drop(groups[+b.dataset.g]); commit(); dupScan(); }));
  body.querySelector('#all')?.addEventListener('click', () => { if (confirm(`Remove ${extra} duplicate entries?`)) { groups.forEach(drop); commit(); dupScan(); toast('Duplicates removed'); } });
}

// ---------- clean up ticks that older versions made from files with no closing date ----------
function tickScan(off = new Set(), seenKeys = null) {
  const groups = RC.strayTicks(S);
  if (!seenKeys) groups.forEach(g => g.sure || off.add(g.key));   // nothing to compare with: listed, but not preselected
  const on = groups.filter(g => !off.has(g.key)), n = on.reduce((k, g) => k + g.txns.length, 0);
  const body = openSheet('Check old statement ticks', `
    <div class="hint">These card entries are ticked with a date that isn't one of the card's statement dates, usually from a mid-month CSV. Clearing a tick keeps the entry and only lets the real statement tick it off. <b>Nothing changes until you press Clear.</b></div>
    ${groups.map(g => `<div class="card" style="margin-bottom:8px"><label class="check" style="margin:0"><input type="checkbox" data-tk="${esc(g.key)}" ${off.has(g.key) ? '' : 'checked'}> <b>${esc(M.accName(S, g.accountId))}</b>, ticked ${g.tick} (${g.txns.length})</label>
      ${g.sure ? '' : '<small>⚠️ No earlier statement on record for this card, so this may be a real statement date. Check before clearing.</small>'}
      <div class="list" style="margin-top:6px">${g.txns.map(t => `<div class="li"><div class="grow">${esc(t.note || txLabel(t))}<small>${t.date}</small></div><b>${fmt(t.amount)}</b></div>`).join('')}</div></div>`).join('') || '<div class="empty">No wrong ticks found 🎉</div>'}
    ${groups.length ? `<div class="sticky-bar"><button class="primary" id="clr" style="width:100%" ${n ? '' : 'disabled'}>Clear ${n} tick${n === 1 ? '' : 's'}</button></div>` : ''}`);
  body.querySelectorAll('[data-tk]').forEach(el => (el.onchange = () => {
    if (el.checked) off.delete(el.dataset.tk); else off.add(el.dataset.tk);
    const top = body.scrollTop; tickScan(off, true); body.scrollTop = top;
  }));
  body.querySelector('#clr')?.addEventListener('click', () => {
    if (!confirm(`Clear ${n} tick${n === 1 ? '' : 's'}? The entries stay.`)) return;
    const done = on.flatMap(g => g.txns.map(t => ({ id: t.id, acc: g.accountId, tick: g.tick, seen: t.seen?.[g.accountId] })));
    const apply = undo => { for (const x of done) { const t = M.get(S, 'transactions', x.id); if (!t) continue; RC.setChecked(t, x.acc, undo ? x.tick : null); RC.setSeen(t, x.acc, undo ? x.seen : x.seen || x.tick); M.put(S, 'transactions', t); } commit(); tickScan(); };
    apply(false); toast(`${n} tick${n === 1 ? '' : 's'} cleared · tap to undo`, 6000, () => apply(true));
  });
}

// ---------- 60-day cash-flow forecast ----------
function sparkline(series, w = 320, h = 70) {
  const vals = series.map(p => p.bal), min = Math.min(0, ...vals), max = Math.max(...vals, 1), span = max - min || 1;
  const x = i => (i / (series.length - 1)) * w, y = v => h - 4 - ((v - min) / span) * (h - 8);
  const pts = series.map((p, i) => `${x(i).toFixed(1)},${y(p.bal).toFixed(1)}`).join(' ');
  const zero = min < 0 ? `<line x1="0" x2="${w}" y1="${y(0)}" y2="${y(0)}" stroke="var(--exp)" stroke-dasharray="4 3" stroke-width="1"/>` : '';
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none" aria-hidden="true">${zero}<polyline points="${pts}" fill="none" stroke="var(--inc)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}
function forecastScreen() {
  const f = X.forecast(S);
  const low = f.accounts.filter(a => a.min < 0);
  const body = openSheet('Cash-flow forecast', `
    <div class="hint">Next ${f.horizon} days for your bank accounts: repeat payments, bill reminders (estimated), card statements due (paid from the account that usually pays each card) and the next predicted statements. ${low.length ? `<b class="exp">⚠️ ${low.length} account${low.length > 1 ? 's go' : ' goes'} below $0.</b>` : '✅ No account goes below $0.'}</div>
    ${f.accounts.map(a => `<div class="card" style="margin-bottom:10px">
      <small>${esc(a.name)}</small>
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><b>${fmt(a.start)}</b><small>in ${f.horizon} days: <b class="${a.end < 0 ? 'exp' : ''}" style="font-size:14px">${fmt(a.end)}</b></small></div>
      ${sparkline(a.series)}
      <small class="${a.min < 0 ? 'exp' : ''}">Lowest: ${fmt(a.min)} on ${a.minDate}</small>
      <details style="margin-top:6px"><summary class="sub2" style="cursor:pointer">${a.events.length} upcoming item${a.events.length === 1 ? '' : 's'}</summary>
        <table style="margin-top:6px">${a.events.map(e => `<tr><td>${e.date.slice(5)}</td><td style="text-align:left;white-space:normal">${esc(e.label)}${e.kind === 'estimate' ? ' <span class="pill">est.</span>' : e.kind === 'card' ? ' <span class="pill">card</span>' : ''}</td><td class="${e.amount < 0 ? 'exp' : 'inc'}">${fmt(e.amount)}</td></tr>`).join('')}</table></details>
    </div>`).join('') || '<div class="empty">No bank accounts with upcoming activity.</div>'}
    <div class="hint">A forecast only — it never changes your balances. Make sure each card has a payment history (or set its payer by recording one payment) so card dues land on the right account.</div>`);
}

// ---------- rental & business reports ----------
function taxReports(which = L.reportWhich || 'rental', year = L.reportYear || +today().slice(0, 4)) {
  L.reportWhich = which; L.reportYear = year; saveLocal();
  const { map } = M.mortgageSplits(S);
  const r = X.taxReport(S, year, which, map);
  const years = [0, 1, 2, 3].map(i => +today().slice(0, 4) - i);
  const table = (m, cls) => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="${cls}">${fmt(v)}</td></tr>`).join('') || '<tr><td colspan="2" class="sub2">Nothing tagged yet</td></tr>';
  const body = openSheet(which === 'rental' ? 'Rental report' : 'Business report', `
    <div class="seg" id="w"><button data-w="rental" class="${which === 'rental' ? 'on' : ''}">🏘️ Rental</button><button data-w="business" class="${which === 'business' ? 'on' : ''}">💼 Business</button></div>
    <div class="two"><label>Tax year<select id="yr">${years.map(y => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
    ${which === 'rental' ? `<label>Rental share of home %<input id="share" type="number" min="0" max="100" step="0.1" value="${S.settings.rentalShare ?? ''}" placeholder="e.g. 35"></label>` : '<div></div>'}</div>
    ${which === 'rental' ? '<div class="hint" style="margin-top:-4px">Share of the house used by the basement unit (e.g. by floor area). Applied to items tagged “Shared home cost” and to mortgage interest on payments tagged that way.</div>' : ''}
    <div class="cards" style="padding:0 0 10px">
      <div class="card"><small>Income</small><b class="inc">${fmt(r.totalIncome)}</b></div>
      <div class="card"><small>Expenses</small><b class="exp">${fmt(r.totalExpenses)}</b></div>
      <div class="card wide"><small>Net ${which === 'rental' ? 'rental' : 'business'} income</small><b>${fmt(r.net)}</b></div>
      ${which === 'business' ? `<div class="card wide"><small>HST (from amounts entered on transactions)</small><b>${fmt(r.hstNet)} ${r.hstNet >= 0 ? 'owing' : 'refund'}</b><small>Collected ${fmt(r.hstCollected)} · paid (input tax credits) ${fmt(r.hstPaid)}</small></div>` : ''}
    </div>
    <div class="section-title">Income</div><div class="tablewrap"><table>${table(r.income, 'inc')}</table></div>
    <div class="section-title">Expenses</div><div class="tablewrap"><table>${table(r.expenses, 'exp')}</table></div>
    <div class="btnrow" style="padding:0"><button class="secondary" id="csv">Export CSV (${r.rows.length} items)</button><button class="secondary" id="how">How tagging works</button></div>
    <div class="hint">A summary to take to your tax return or accountant (rental: CRA form T776). It isn't tax advice — check what's deductible with your accountant.</div>`);
  body.querySelector('#w').onclick = e => { const b = e.target.closest('button'); if (b) taxReports(b.dataset.w, year); };
  body.querySelector('#yr').onchange = e => taxReports(which, +e.target.value);
  body.querySelector('#share')?.addEventListener('change', e => { S.settings = { ...S.settings, rentalShare: +e.target.value || 0, updatedAt: Date.now() }; commit(); taxReports(which, year); });
  body.querySelector('#csv').onclick = () => {
    const rows = [['Date', 'Category', 'Note', 'Account', 'Type', 'Amount', 'Share', 'Counted', 'HST']].concat(r.rows.map(x => [x.t.date, x.label, x.t.note || '', M.accName(S, x.t.accountId), x.t.type, x.t.amount, x.f, x.v, x.t.hst || '']));
    download(`moneybook-${which}-${year}.csv`, rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv');
  };
  body.querySelector('#how').onclick = () => openSheet('How tagging works', `<div class="pad hint" style="font-size:14px;line-height:1.6">
    Each transaction has a <b>Purpose</b>: Personal, Rental (100%), Shared home cost (counted at your rental %), or Business.<br><br>
    Set defaults once so you rarely tag by hand:<br>• <b>Accounts</b> — e.g. your business chequing, savings and Visa → Business.<br>• <b>Categories</b> — e.g. Rental Income → Rental; Utilities, Home insurance, Property tax → Shared home cost.<br>• <b>Mortgage</b> — tag the mortgage payments' paying account or individual payments as Shared home cost; only the interest part is counted.<br><br>
    You can always override a single transaction in its editor. Add the HST amount on business sales and purchases to get an HST summary.</div>`);
}

// ---------- AI assistant ----------
function aiScreen() {
  const u = L.aiUsage?.month === new Date().toISOString().slice(0, 7) ? L.aiUsage : null;
  const body = openSheet('AI assistant (Claude)', `
    <div class="hint">Optional. With your own Claude API key, MoneyBook can read any receipt, fill in a transaction from a sentence, and answer questions about your money. Requests go straight from this device to Anthropic — the key is stored only on this device and is never synced.</div>
    <form id="f">
      <label>Claude API key<input name="key" type="password" autocomplete="off" placeholder="sk-ant-…" value="${esc(L.aiKey || '')}"></label>
      <label class="row" style="align-items:center;gap:8px"><input type="checkbox" name="rec" ${L.aiReceipts !== false ? 'checked' : ''} style="width:auto;margin:0"> Use Claude to read receipts (falls back to the built-in reader)</label>
      <div class="row"><button class="primary">${L.aiKey ? 'Save' : 'Test & save key'}</button>${L.aiKey ? '<button type="button" class="secondary" id="rm">Remove key</button>' : ''}</div>
    </form>
    <div class="pad hint">Model: Claude Haiku 5.5 · about $0.0005 per receipt or question.<br>This month: ${u ? `${u.calls} requests · ${(u.in / 1000).toFixed(1)}k in / ${(u.out / 1000).toFixed(1)}k out tokens · <b>≈ $${u.cost.toFixed(3)} USD</b>` : 'no use yet'}.<br>
    Get a key at <b>console.anthropic.com</b> › API keys. Set a monthly spend limit there so costs can never run away.</div>`);
  body.querySelector('#f').onsubmit = async e => {
    e.preventDefault();
    const key = e.target.elements.key.value.trim();
    L.aiReceipts = e.target.elements.rec.checked;
    if (key && key !== L.aiKey) {
      toast('Checking the key…');
      try { await A.testKey(key); } catch (err) { saveLocal(); return toast(err.message, 6000); }
    }
    L.aiKey = key || undefined; saveLocal(); closeSheet(); render(); showAsk(); toast(key ? '✨ AI assistant is on' : 'Saved');
  };
  body.querySelector('#rm')?.addEventListener('click', () => { if (confirm('Remove the Claude API key from this device?')) { delete L.aiKey; saveLocal(); closeSheet(); render(); showAsk(); toast('AI assistant off'); } });
}
let askHistory = [];
function askScreen() {
  if (!A.enabled()) return aiScreen();
  const body = openSheet('Ask MoneyBook', `
    <div id="chat" style="display:flex;flex-direction:column;gap:8px;padding:4px 0 8px">${askHistory.length ? '' : `<div class="hint">Ask anything about your spending, income, cards, budgets or upcoming payments — answers are worked out from your own data. Tap one to try:</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">${['How much did I spend in the past 2 days?', 'What are my biggest expenses this month?', 'Which card payments are due this week?', 'How much did I spend at Costco in the last 3 months?', 'Eating out this year vs last year?', 'Am I on track with my budgets?'].map(q => `<button type="button" class="secondary qchip" style="padding:6px 10px;font-size:13px;margin:0">${q}</button>`).join('')}</div>`}</div>
    <form id="f" class="sticky-bar" style="display:flex;gap:6px"><input name="q" placeholder="Ask a question…" autocomplete="off" style="margin:0;flex:1"><button class="primary" style="margin:0;padding:0 16px">Ask</button></form>`);
  const chat = body.querySelector('#chat');
  const bubble = (text, me) => { const d = document.createElement('div'); d.style.cssText = `align-self:${me ? 'flex-end' : 'flex-start'};max-width:88%;padding:10px 12px;border-radius:14px;white-space:pre-wrap;line-height:1.45;${me ? 'background:var(--accent);color:#fff' : 'background:var(--card);border:1px solid var(--line)'}`; d.textContent = text; chat.appendChild(d); d.scrollIntoView({ block: 'end' }); return d; };
  for (const m of askHistory) if (typeof m.content === 'string') bubble(m.content, m.role === 'user');
  chat.addEventListener('click', e => { const c = e.target.closest('.qchip'); if (c) { body.querySelector('#f').elements.q.value = c.textContent; body.querySelector('#f').requestSubmit(); } });
  body.querySelector('#f').onsubmit = async e => {
    e.preventDefault(); const q = e.target.elements.q.value.trim(); if (!q) return;
    e.target.elements.q.value = ''; bubble(q, true); const wait = bubble('✨ Looking through your data…', false);
    try {
      const { answer } = await A.ask(S, q, askHistory.slice(-8));
      wait.textContent = answer || '(no answer)';
      askHistory.push({ role: 'user', content: q }, { role: 'assistant', content: answer || '' });
    } catch (err) { wait.textContent = err.message; }
  };
}

// ---------- budgets ----------
function budgetsScreen() {
  const [from, to] = monthRange();
  const st = Object.fromEntries(X.budgetStatus(S, from, to).map(b => [b.category.id, b]));
  const { top } = M.categoryTotals(S, from, to, 'expense');
  const cats = M.live(S, 'categories').filter(c => c.type === 'expense' && !c.parentId).sort((a, b) => (top[b.id] || 0) - (top[a.id] || 0));
  const body = openSheet('Monthly budgets', `
    <div class="hint">Set a monthly limit for the categories you want to watch. Progress shows on the Stats tab, and “Needs attention” warns you at 90%. This month so far is shown for each.</div>
    <div class="pad" id="budTot" style="padding:8px 16px"></div>
    <form id="f"><div class="list">${cats.map(c => `<div class="li"><div class="grow">${esc((c.emoji || '') + ' ' + c.name)}<small>${MONTHS[cursor.getMonth()]}: ${fmt(top[c.id] || 0)}${st[c.id] ? ` · ${Math.round(st[c.id].pct * 100)}%` : ''}</small></div>
      <input name="b_${c.id}" type="text" inputmode="decimal" data-money autocomplete="off" value="${c.budget || ''}" placeholder="—" style="width:110px;margin:0"></div>`).join('')}</div>
    <div class="sticky-bar"><button class="primary" style="width:100%">Save budgets</button></div></form>`);
  const showTot = () => {
    let budget = 0, spent = 0;
    for (const c of cats) { const v = +body.querySelector(`[name="b_${c.id}"]`).value || 0; if (v) { budget += v; spent += top[c.id] || 0; } }
    const pct = budget ? spent / budget : 0;
    body.querySelector('#budTot').innerHTML = budget ? `<div style="display:flex;justify-content:space-between"><b>Total monthly budget</b><b>${fmt(budget)}</b></div>
      <div class="bar" style="height:10px"><i style="width:${Math.min(100, pct * 100).toFixed(1)}%;background:${pct >= 1 ? 'var(--exp)' : pct >= 0.9 ? 'var(--sched)' : 'var(--inc)'}"></i></div>
      <small>${MONTHS[cursor.getMonth()]}: ${fmt(spent)} used (${Math.round(pct * 100)}%) · ${budget - spent >= 0 ? fmt(budget - spent) + ' left' : fmt(spent - budget) + ' over'}</small>` : '<small>No budgets set yet.</small>';
  };
  body.querySelector('#f').addEventListener('input', showTot); showTot();
  body.querySelector('#f').onsubmit = e => {
    e.preventDefault();
    for (const c of cats) {
      const v = +e.target.elements['b_' + c.id].value || 0;
      if ((+c.budget || 0) !== v) { const x = { ...c, budget: v || undefined }; M.put(S, 'categories', x); }
    }
    closeSheet(); commit(); toast('Budgets saved');
  };
}
// The whole month: everything you budgeted, how much of it is used, and where the month is.
function budgetTotalHtml(bs, from, to) {
  const budget = M.round2(bs.reduce((a, b) => a + b.budget, 0)), spent = M.round2(bs.reduce((a, b) => a + Math.min(b.spent, Infinity), 0));
  const left = M.round2(budget - spent), pct = budget ? spent / budget : 0, t0 = today();
  const d0 = M.parseYmd(from), dim = new Date(d0.getFullYear(), d0.getMonth() + 1, 0).getDate();
  const elapsed = t0 >= to ? 1 : t0 < from ? 0 : M.parseYmd(t0).getDate() / dim;
  const col = pct >= 1 ? 'var(--exp)' : pct >= 0.9 || pct > elapsed + 0.15 ? 'var(--sched)' : 'var(--inc)';
  const allExp = M.sumIE(M.live(S, 'transactions').filter(t => t.date >= from && t.date <= to && t.date <= t0), S).exp;
  return `<div class="li" style="display:block;border-bottom:2px solid var(--line)">
    <div style="display:flex;justify-content:space-between;align-items:baseline"><b>Total budget</b><b class="${pct >= 1 ? 'exp' : ''}">${fmt(spent)} / ${fmt(budget)}</b></div>
    <div class="bar" style="height:10px;position:relative"><i style="width:${Math.min(100, pct * 100).toFixed(1)}%;background:${col}"></i>${elapsed > 0 && elapsed < 1 ? `<span title="Today" style="position:absolute;left:${(elapsed * 100).toFixed(1)}%;top:-3px;bottom:-3px;width:2px;background:var(--ink);opacity:.6"></span>` : ''}</div>
    <small>${Math.round(pct * 100)}% used · ${left >= 0 ? fmt(left) + ' left' : fmt(-left) + ' over'}${elapsed > 0 && elapsed < 1 ? ` · ${Math.round(elapsed * 100)}% of the month gone` : ''}<br>All spending this month: ${fmt(allExp)}${allExp > spent + 0.5 ? ` (${fmt(allExp - spent)} in categories without a budget)` : ''}</small></div>`;
}
function budgetBars(from, to) {
  const bs = X.budgetStatus(S, from, to); if (!bs.length) return '<div class="btnrow" style="margin-top:12px"><button class="secondary" data-act="budgets">🎯 Set monthly budgets</button></div>';
  const col = { over: 'var(--exp)', near: 'var(--sched)', fast: 'var(--sched)', ok: 'var(--inc)' };
  return `<div class="section-title">Budgets</div><div class="list">${budgetTotalHtml(bs, from, to)}${bs.map(b => `<div class="li" style="display:block">
    <div style="display:flex;justify-content:space-between"><span>${esc((b.category.emoji || '') + ' ' + b.category.name)}</span><span class="${b.status === 'over' ? 'exp' : ''}">${fmt(b.spent)} / ${fmt(b.budget)}</span></div>
    <div class="bar"><i style="width:${Math.min(100, b.pct * 100).toFixed(1)}%;background:${col[b.status]}"></i></div>
    <small>${b.status === 'over' ? `${fmt(-b.left)} over` : `${fmt(b.left)} left`}${b.status === 'fast' ? ' · spending faster than the month' : ''}</small></div>`).join('')}</div>
    <div class="btnrow" style="margin-top:10px"><button class="secondary" data-act="budgets">Edit budgets</button></div>`;
}

// ---------- app lock ----------
let lockedAt = 0, unlocked = !L.lock?.pinHash;
function showLock() {
  if (!L.lock?.pinHash) return;
  unlocked = false;
  const el = $('#lock'); el.classList.remove('hidden');
  const inp = el.querySelector('#pinIn'), msg = el.querySelector('#lockMsg'), bio = el.querySelector('#bioBtn');
  inp.value = ''; msg.textContent = '';
  bio.classList.toggle('hidden-f', !L.lock.credId);
  const done = () => { unlocked = true; el.classList.add('hidden'); render(); };
  const tryPin = async () => { if (await Lk.checkPin(L.lock, inp.value)) done(); else if (inp.value.length >= (L.lock.len || 4)) { msg.textContent = 'Wrong PIN'; inp.value = ''; } };
  inp.oninput = () => { if (inp.value.length >= (L.lock.len || 4)) tryPin(); };
  el.querySelector('#unlockBtn').onclick = tryPin;
  inp.onkeydown = e => { if (e.key === 'Enter') tryPin(); };
  bio.onclick = async () => { try { if (await Lk.verifyBiometric(L.lock.credId)) done(); } catch (e) { msg.textContent = 'Fingerprint not available — use your PIN'; } };
  if (L.lock.credId) setTimeout(() => bio.click(), 300); else setTimeout(() => inp.focus(), 100);
}
document.addEventListener('visibilitychange', () => {
  if (!L.lock?.pinHash) return;
  if (document.visibilityState === 'hidden') lockedAt = Date.now();
  else if (unlocked && lockedAt && Date.now() - lockedAt >= (L.lock.minutes ?? 1) * 60000) showLock();
});
function lockSettings() {
  const on = !!L.lock?.pinHash;
  const body = openSheet('App lock', `
    <div class="hint">Locks MoneyBook on this device with a PIN, and optionally your fingerprint or face. Set separately on each device. The PIN is stored only as a scrambled (hashed) code on this device.</div>
    <form id="f">
      <div class="two"><label>${on ? 'New PIN' : 'PIN'} (4–8 digits)<input name="p1" type="password" inputmode="numeric" pattern="\\d{4,8}" autocomplete="new-password"></label>
      <label>Repeat PIN<input name="p2" type="password" inputmode="numeric" autocomplete="new-password"></label></div>
      <label>Lock again after leaving the app<select name="min">${[[0, 'Immediately'], [1, 'After 1 minute'], [5, 'After 5 minutes'], [15, 'After 15 minutes']].map(([v, t]) => `<option value="${v}" ${(L.lock?.minutes ?? 1) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <div class="row"><button class="primary">${on ? 'Save' : 'Turn on lock'}</button>${on ? '<button type="button" id="off" class="danger">Turn off</button>' : ''}</div>
    </form>
    ${on ? `<div class="section-title">Fingerprint / face unlock</div><div class="pad hint" id="bioStat">${L.lock.credId ? 'On for this device.' : 'Off.'}</div>
      <div class="btnrow"><button class="secondary" id="bio">${L.lock.credId ? 'Turn off fingerprint' : 'Use fingerprint / face'}</button></div>` : ''}`);
  const f = body.querySelector('#f');
  f.onsubmit = async e => {
    e.preventDefault();
    const p1 = f.p1.value, p2 = f.p2.value, minutes = +f.min.value;
    if (!p1 && on) { L.lock.minutes = minutes; saveLocal(); return toast('Saved'); }
    if (!/^\d{4,8}$/.test(p1)) return toast('PIN must be 4–8 digits');
    if (p1 !== p2) return toast("PINs don't match");
    L.lock = { ...(L.lock || {}), ...(await Lk.makePin(p1)), len: p1.length, minutes }; saveLocal(); unlocked = true;
    toast('App lock on 🔒'); lockSettings();
  };
  body.querySelector('#off')?.addEventListener('click', () => { if (confirm('Turn off the app lock on this device?')) { delete L.lock; saveLocal(); toast('App lock off'); lockSettings(); } });
  body.querySelector('#bio')?.addEventListener('click', async () => {
    if (L.lock.credId) { delete L.lock.credId; saveLocal(); return lockSettings(); }
    if (!(await Lk.biometricSupported())) return toast('This device/browser has no fingerprint or face unlock available');
    try { L.lock.credId = await Lk.registerBiometric(); saveLocal(); toast('Fingerprint unlock on'); lockSettings(); }
    catch (err) { toast('Could not set up fingerprint: ' + err.message, 4500); }
  });
}

// ---------- Drive backups ----------
// Adds card statement history, plans, numbers and mortgage checkpoints from a backup onto current records only.
function recoverHistory(data) {
  let n = 0;
  for (const c of ['accounts', 'mortgages']) for (const old of data[c] || []) {
    // Same record id, or — if duplicate clean-up gave it a new id — the live record with the same name.
    const nm = x => (x.name || '').trim().toLowerCase();
    const cur = (M.get(S, c, old.id)?.deleted ? null : M.get(S, c, old.id)) || M.live(S, c).find(x => nm(x) && nm(x) === nm(old)); if (!cur) continue;
    const before = JSON.stringify(cur);
    const merged = M.merge({ [c]: [cur] }, { [c]: [{ ...old, id: cur.id, groupId: cur.groupId, accountId: cur.accountId, updatedAt: 0 }] })[c][0];
    if (JSON.stringify(merged) !== before) { M.put(S, c, merged); n++; }
  }
  return n;
}
function replaceAll(data, n) {
  const now = Date.now();
  for (const c of M.COLLECTIONS) {
    S[c].forEach(r => { r.deleted = true; r.updatedAt = now; });
    (data[c] || []).forEach(r => { r.updatedAt = now + 1; });
  }
  data.settings = { ...(data.settings || S.settings), updatedAt: now + 1 };
  S = M.migrate(M.merge(S, data)); M.materialize(S); closeSheet(); commit();
  toast(`Replaced — ${n ?? M.live(data, 'transactions').length} transactions restored`);
}
async function backupsScreen() {
  const body = openSheet('Drive backups', `<div class="hint">${vault ? '🔐 New backups are end-to-end encrypted. ' : ''}A dated copy of everything is saved in your Google Drive app folder once a week when you sync (the newest 8 are kept). Restore one if something goes wrong.</div>
    <div class="list" id="bl"><div class="empty">Loading…</div></div>
    <div class="row"><button class="primary" id="now">Back up now</button></div>`);
  const load = async () => {
    try {
      const files = await Sync.listBackups(L.clientId, true);
      body.querySelector('#bl').innerHTML = files.map(f => `<div class="li"><div class="grow">${esc(f.name.replace('moneybook-backup-', '').replace('.json', ''))}<small>${new Date(f.modifiedTime).toLocaleString('en-CA')} · ${Math.round((+f.size || 0) / 1024)} KB</small></div><button class="secondary" data-hist="${f.id}" style="padding:6px 8px">History only</button><button class="secondary" data-id="${f.id}" style="padding:6px 8px;margin-left:4px">Restore</button></div>`).join('') || '<div class="empty">No backups yet.</div>';
      body.querySelectorAll('[data-hist]').forEach(b => (b.onclick = async () => {
        try {
          let raw = await Sync.downloadBackup(b.dataset.hist, L.clientId);
          if (Cx.isEncrypted(raw)) { if (vault && vault.salt === raw.salt) raw = await Cx.decryptJSON(raw, vault.key); else { const r = await askPassphrase(raw); if (!r) return; raw = r.data; } }
          const n = recoverHistory(M.migrate(raw)); commit();
          toast(n ? `Recovered statement history for ${n} account${n === 1 ? '' : 's'}/mortgage — nothing else changed` : `That backup has no extra history to add (it holds ${(raw.accounts || []).filter(a => !a.deleted).reduce((k, a) => k + (a.cycles?.length || 0), 0)} card statements)`, 6000);
        } catch (e) { toast(e.message, 4500); }
      }));
      body.querySelectorAll('[data-id]').forEach(b => (b.onclick = async () => {
        if (!confirm('Replace ALL current data with this backup? Your current data is replaced on every synced device.')) return;
        try {
          let raw = await Sync.downloadBackup(b.dataset.id, L.clientId);
          if (Cx.isEncrypted(raw)) {
            if (vault && vault.salt === raw.salt) raw = await Cx.decryptJSON(raw, vault.key);
            else { const r = await askPassphrase(raw, 'This backup is encrypted (maybe with an older passphrase).'); if (!r) return; raw = r.data; }
          }
          replaceAll(M.migrate(raw));
        } catch (e) { toast(e.message, 4500); }
      }));
    } catch (e) { body.querySelector('#bl').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  };
  body.querySelector('#now').onclick = async () => { try { await Sync.weeklyBackup(S, L.clientId, { force: true, codec }); toast(vault ? 'Encrypted backup saved to Drive' : 'Backup saved to Drive'); load(); } catch (e) { toast(e.message, 4500); } };
  if (!L.clientId) return (body.querySelector('#bl').innerHTML = '<div class="empty">Set up Google Drive sync first.</div>');
  load();
}

// ---------- account register: Daily / Monthly / Annually ----------
// Deposit = money into the account, Withdrawal = money out. Balance = balance at the end of the period.
// byPosted: order by the day each entry posted to this account (statement view), else by purchase date.
function accountEntries(id, byPosted = false) {
  const a = M.get(S, 'accounts', id); const t0 = today();
  const day = t => (byPosted ? RC.effDate(t, id) : t.date);
  const list = M.live(S, 'transactions').filter(t => t.date <= t0 && (t.accountId === id || t.toAccountId === id))
    .sort((x, y) => day(x).localeCompare(day(y)) || (x.updatedAt || 0) - (y.updatedAt || 0));
  let bal = +a?.opening || 0;
  return list.map(t => {
    const inn = (t.type === 'income' && t.accountId === id) || (t.type === 'transfer' && t.toAccountId === id);
    const v = inn ? +t.amount : -t.amount;
    bal = M.round2(bal + v);
    return { t, v, bal, d: day(t) };
  });
}
function sumPeriod(es, from, to, openBal) {
  let dep = 0, wd = 0, end = openBal;
  for (const e of es) { if (e.d < from) { end = e.bal; continue; } if (e.d > to) break; if (e.v > 0) dep += e.v; else wd -= e.v; end = e.bal; }
  return { dep: M.round2(dep), wd: M.round2(wd), net: M.round2(dep - wd), end };
}
// Credit cards: the billing cycle whose statement closes in month ym ("2026-11") — the day after the previous
// statement up to and including this one. Uses real statement dates where known, else the statement day.
function cycleBounds(a, ym) {
  const hist = [...new Set((a.cycles || []).map(c => c.statementDate).filter(Boolean))].sort();
  const day = +(hist.length ? hist[hist.length - 1].slice(8, 10) : a.statementDay) || 0;
  const stmtIn = (y, m) => {   // m is 1-12
    const k = `${y}-${String(m).padStart(2, '0')}`, h = hist.filter(d => d.startsWith(k)).pop();
    return h || (day ? M.ymd(new Date(y, m - 1, Math.min(day, M.daysInMonth(y, m - 1)))) : null);
  };
  const [y, m] = ym.split('-').map(Number), p = new Date(y, m - 2, 1);
  const end = stmtIn(y, m), prev = stmtIn(p.getFullYear(), p.getMonth() + 1);
  return end && prev ? { from: M.addDays(prev, 1), to: end } : null;
}
const hasCycle = a => X.accountKind(S, a.id) === 'card' && !!cycleBounds(a, today().slice(0, 7));
// Which cycle (named by its closing month) a date falls in.
function cycleMonthOf(a, d) {
  const ym = d.slice(0, 7), b = cycleBounds(a, ym);
  if (b && d > b.to) { const [y, m] = ym.split('-').map(Number), n = new Date(y, m, 1); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`; }
  return ym;
}
const md = d => `${MONTHS[+d.slice(5, 7) - 1]} ${+d.slice(8)}`;
function accountDetail(id, view = L.accView || 'daily', anchor, flashId) {
  const a = M.get(S, 'accounts', id); if (!a) return;
  const mort = M.live(S, 'mortgages').find(m => m.accountId === id); if (mort) return mortgageDetail(mort);
  L.accView = view; saveLocal();
  const t0 = today();
  // Credit cards can be read by calendar month or by billing cycle (remembered per card).
  const canCycle = hasCycle(a), byCycle = canCycle && !!(L.cycleView || {})[id];
  anchor = anchor || (view === 'daily' ? (byCycle ? cycleMonthOf(a, t0) : t0.slice(0, 7)) : t0.slice(0, 4));
  const es = accountEntries(id, byCycle), open = +a.opening || 0;
  const tabs = `<div class="seg" id="av">${[['daily', 'Daily'], ['monthly', 'Monthly'], ['annual', 'Annually']].map(([k, l]) => `<button data-v="${k}" class="${view === k ? 'on' : ''}">${l}</button>`).join('')}</div>` +
    (canCycle && view !== 'annual' ? `<div class="seg" id="cy" style="margin-top:-4px"><button data-c="0" class="${byCycle ? '' : 'on'}">📅 Calendar month</button><button data-c="1" class="${byCycle ? 'on' : ''}">💳 Billing cycle</button></div>` : '');
  const head = (label, s) => `<div class="card" style="margin-bottom:8px"><small>Statement ${label}</small>
    <div class="summary" style="grid-template-columns:repeat(4,1fr);padding:6px 0 0;border:0;background:none">
      <div><small>Deposit</small><b class="inc">${fmt(s.dep)}</b></div><div><small>Withdrawal</small><b class="exp">${fmt(s.wd)}</b></div>
      <div><small>Total</small><b>${fmt(s.net)}</b></div><div><small>Balance</small><b class="${s.end < 0 ? 'exp' : 'inc'}">${fmt(s.end)}</b></div></div></div>`;
  const nav = txt => `<div class="monthnav" style="background:none;padding:4px 0 8px"><button data-nav="-1" aria-label="Previous">‹</button><b>${txt}</b><button data-nav="1" aria-label="Next">›</button></div>`;
  let html = '';
  if (view === 'daily') {
    const [y, mo] = anchor.split('-').map(Number);
    const cb = byCycle && cycleBounds(a, anchor);
    const from = cb ? cb.from : `${anchor}-01`, to = cb ? cb.to : M.ymd(new Date(y, mo, 0));
    const s = sumPeriod(es, from, to, open);
    const inMonth = es.filter(e => e.d >= from && e.d <= to);
    const byDay = {}; inMonth.forEach(e => (byDay[e.d] = byDay[e.d] || []).push(e));
    const title = cb ? `${md(from)} – ${md(to)}${to >= t0 && from <= t0 ? ' · current' : ''}` : `${y} ${MONTHS[mo - 1]}`;
    html = nav(title) + head(cb ? `closes ${to.replace(/-/g, '.')}${to > t0 ? ' (still open)' : ''}` : `${from.replace(/-/g, '.')} ~ ${to.slice(5).replace('-', '.')}`, s) +
      (Object.keys(byDay).sort().reverse().map(d => {
        const list = byDay[d], dt = M.parseYmd(d);
        const dep = list.filter(e => e.v > 0).reduce((x, e) => x + e.v, 0), wd = -list.filter(e => e.v < 0).reduce((x, e) => x + e.v, 0);
        return `<div class="day" style="margin-top:8px"><div class="dayhead"><span class="d">${dt.getDate()}</span><span class="wd">${WD[dt.getDay()]}</span><small class="sub2">${d.slice(0, 7)}</small><span class="sp"></span>
          <span class="amt inc">${dep ? fmt(dep) : ''}</span><span class="amt exp">${wd ? fmt(wd) : ''}</span></div>
          ${[...list].reverse().map(e => `<div class="tx${e.t.id === flashId ? ' flash' : ''}" data-tx="${e.t.id}"><div class="tx-cat">${esc(txLabel(e.t))}</div>
            <div class="tx-main"><div>${esc(e.t.note || '')}</div><small>${esc(e.t.type === 'transfer' ? (e.v > 0 ? 'From ' + M.accName(S, e.t.accountId) : 'To ' + M.accName(S, e.t.toAccountId)) : a.name)}</small></div>
            <div style="text-align:right"><div class="amt ${e.v > 0 ? 'inc' : 'exp'}">${fmt(Math.abs(e.v))}</div><small class="sub2">(Balance ${fmt(e.bal)})</small></div></div>`).join('')}</div>`;
      }).join('') || `<div class="empty">No transactions in this ${cb ? 'billing cycle' : 'month'}.</div>`);
  } else if (view === 'monthly') {
    const y = +anchor;
    const s = sumPeriod(es, `${y}-01-01`, `${y}-12-31`, open);
    const rows = [];
    for (let mo = 12; mo >= 1; mo--) {
      const ym = `${y}-${String(mo).padStart(2, '0')}`, cb = byCycle && cycleBounds(a, ym);
      const from = cb ? cb.from : `${ym}-01`, to = cb ? cb.to : M.ymd(new Date(y, mo, 0));
      if (from > t0) continue;
      rows.push([mo, from, to, sumPeriod(es, from, to, open), ym]);
    }
    html = nav(String(y)) + head(byCycle ? `${y} billing cycles (by closing month)` : `${y}.01.01 ~ 12.31`, s) + `<div class="list">${rows.map(([mo, from, to, r, ym]) => `<div class="li" data-month="${ym}">
      <div class="grow"><b>${MONTHS[mo - 1]}</b><small>${from.slice(5).replace('-', '.')} ~ ${to.slice(5).replace('-', '.')}${byCycle && to >= t0 ? ' · open' : ''}</small></div>
      <div style="text-align:right"><span class="inc">${fmt(r.dep)}</span><small>${fmt(r.net)}</small></div>
      <div style="text-align:right;min-width:92px"><span class="exp">${fmt(r.wd)}</span><small>(${fmt(r.end)})</small></div></div>`).join('')}</div>`;
  } else {
    const first = es.length ? +es[0].t.date.slice(0, 4) : +t0.slice(0, 4), last = +t0.slice(0, 4);
    const all = sumPeriod(es, `${first}-01-01`, `${last}-12-31`, open);
    const rows = []; for (let y = last; y >= first; y--) rows.push([y, sumPeriod(es, `${y}-01-01`, `${y}-12-31`, open)]);
    html = `<div style="text-align:center;padding:4px 0 8px"><b>${first} ~ ${last}</b></div>` + head(`${first}.01.01 ~ ${last}.12.31`, all) +
      `<div class="list">${rows.map(([y, r]) => `<div class="li" data-year="${y}"><div class="grow"><b>${y}</b><small>${y}.01.01 ~ 12.31</small></div>
        <div style="text-align:right"><span class="inc">${fmt(r.dep)}</span><small>${fmt(r.net)}</small></div>
        <div style="text-align:right;min-width:92px"><span class="exp">${fmt(r.wd)}</span><small>(${fmt(r.end)})</small></div></div>`).join('')}</div>`;
  }
  const body = openSheet(a.name, tabs + html + `<div class="sticky-bar acc-actions"><button class="primary" id="addHere">+ Add transaction</button><button class="secondary" id="editAcc" aria-label="Edit account">✏️ Edit</button><button class="secondary" id="expAcc" aria-label="Export to Excel / CSV">📤 Export</button></div>`);
  body.querySelector('#av').onclick = e => { const b = e.target.closest('button'); if (b) accountDetail(id, b.dataset.v); };
  body.querySelector('#cy')?.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    L.cycleView = { ...(L.cycleView || {}), [id]: b.dataset.c === '1' }; saveLocal();
    accountDetail(id, view, view === 'daily' ? undefined : anchor);
  });
  body.querySelectorAll('[data-nav]').forEach(b => (b.onclick = () => {
    const d = +b.dataset.nav;
    if (view === 'daily') { const [y, mo] = anchor.split('-').map(Number); const n = new Date(y, mo - 1 + d, 1); accountDetail(id, view, `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`); }
    else accountDetail(id, view, String(+anchor + d));
  }));
  body.querySelectorAll('[data-month]').forEach(el => (el.onclick = () => accountDetail(id, 'daily', el.dataset.month)));
  body.querySelectorAll('[data-year]').forEach(el => (el.onclick = () => accountDetail(id, 'monthly', el.dataset.year)));
  // After adding or editing a transaction here, come back to this account (on the period of that transaction) and show it.
  const back = () => {
    const tx = savedTxnId && M.get(S, 'transactions', savedTxnId); savedTxnId = null;
    const mine = tx && tx.date <= today() && (tx.accountId === id || tx.toAccountId === id);
    if (mine && view === 'daily') return accountDetail(id, 'daily', byCycle ? cycleMonthOf(a, tx.date) : tx.date.slice(0, 7), tx.id);
    accountDetail(id, view, anchor);
  };
  body.querySelectorAll('[data-tx]').forEach(el => (el.onclick = () => editTxn(M.get(S, 'transactions', el.dataset.tx), {}, { returnTo: back })));
  body.querySelector('#addHere').onclick = () => editTxn(null, { accountId: id }, { returnTo: back });
  if (flashId) setTimeout(() => body.querySelector('.tx.flash')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  body.querySelector('#editAcc').onclick = () => editAccount(a);
  body.querySelector('#expAcc').onclick = () => {
    let from, to;
    if (view === 'daily') { const [y, mo] = anchor.split('-').map(Number), cb = byCycle && cycleBounds(a, anchor); from = cb ? cb.from : `${anchor}-01`; to = cb ? cb.to : M.ymd(new Date(y, mo, 0)); }
    exportScreen({ accountId: id, from, to, by: byCycle ? 'posted' : undefined, back: () => accountDetail(id, view, anchor) });
  };
}

// ---------- export transactions (CSV / Excel) to line up with a statement ----------
function exportScreen(init = {}) {
  const st = { accountId: init.accountId || L.expAcc || '', by: init.by || L.expBy || 'posted', fmt: L.expFmt || 'xlsx', period: '', from: init.from, to: init.to };
  const accs = M.live(S, 'accounts').filter(a => !a.hidden || a.id === st.accountId);
  const t0 = today(), ym = t0.slice(0, 7), [y, m] = ym.split('-').map(Number);
  const presets = [
    ['m0', 'This month', `${ym}-01`, t0], ['m1', 'Last month', M.ymd(new Date(y, m - 2, 1)), M.ymd(new Date(y, m - 1, 0))],
    ['m3', 'Last 3 months', M.ymd(new Date(y, m - 3, 1)), t0], ['y0', 'This year', `${y}-01-01`, t0], ['y1', 'Last year', `${y - 1}-01-01`, `${y - 1}-12-31`],
  ];
  const draw = () => {
    const a = st.accountId && M.get(S, 'accounts', st.accountId);
    const pers = a ? EX.statementPeriods(S, a) : [];
    if (!st.period) {
      const hit = st.from && pers.findIndex(p => p.from === st.from && p.to === st.to);
      st.period = st.from ? (hit >= 0 ? 's' + hit : 'custom') : pers.length ? 's0' : 'm1';
    }
    if (st.period.startsWith('s') && !pers[+st.period.slice(1)]) st.period = 'm1';
    const per = st.period.startsWith('s') ? pers[+st.period.slice(1)] : null, pre = presets.find(p => p[0] === st.period);
    if (per) { st.from = per.from; st.to = per.to; } else if (pre) { st.from = pre[2]; st.to = pre[3]; }
    const res = EX.build(S, { accountIds: a ? [a.id] : null, from: st.from, to: st.to, by: st.by, period: per });
    const n = res.parts.reduce((x, p) => x + p.rows.length, 0), p0 = a && res.parts[0];
    const flagged = res.parts.reduce((x, p) => x + p.rows.filter(r => r.flag).length, 0);
    const body = openSheet('Export transactions', `<form id="f">
      <label>Account<select name="acc"><option value="">All accounts</option>${accs.map(x => `<option value="${x.id}" ${x.id === st.accountId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label>Period<select name="per">${pers.map((p, i) => `<option value="s${i}" ${st.period === 's' + i ? 'selected' : ''}>Statement ${p.to} (${md(p.from)} – ${md(p.to)})${p.real ? '' : ' · estimated'}</option>`).join('')}
        ${presets.map(p => `<option value="${p[0]}" ${st.period === p[0] ? 'selected' : ''}>${p[1]}</option>`).join('')}<option value="custom" ${st.period === 'custom' ? 'selected' : ''}>Custom dates…</option></select></label>
      ${st.period === 'custom' ? `<div class="two"><label>From<input type="date" name="from" value="${st.from || ''}"></label><label>To<input type="date" name="to" value="${st.to || ''}"></label></div>` : `<div class="hint" style="margin-top:-4px">${st.from} to ${st.to}</div>`}
      <div class="hint" style="color:var(--ink);font-weight:600">Which date decides the period</div>
      <div class="seg" id="by"><button type="button" data-v="posted" class="${st.by === 'posted' ? 'on' : ''}">Posted date (like the statement)</button><button type="button" data-v="date" class="${st.by === 'date' ? 'on' : ''}">Purchase date</button></div>
      <div class="card" style="margin:8px 0">${n} transaction${n === 1 ? '' : 's'}${p0 ? ` · opening ${fmt(p0.opening)} · closing ${fmt(p0.closing)}${per?.stmtBalance != null ? ` · statement ${fmt(per.stmtBalance)} · <b class="${Math.abs(p0.closing - per.stmtBalance) > 0.004 ? 'exp' : 'inc'}">difference ${fmt(M.round2(p0.closing - per.stmtBalance))}</b>` : ''}` : ''}
        ${flagged ? `<br><small>${flagged} flagged in the “Check this” column (possible duplicates, timing).</small>` : ''}${p0?.card ? '<br><small>Card amounts are shown like the statement: purchases +, payments −.</small>' : ''}</div>
      <div class="btnrow" style="padding:0"><button type="button" class="primary" data-fmt="xlsx">📊 Excel (.xlsx)</button><button type="button" class="secondary" data-fmt="csv">📄 CSV</button></div>
      <div class="hint">The file is made on this device. Excel has a Summary sheet (opening, money out, money in, closing, statement balance) and a Transactions sheet with filters.</div>
      ${init.back ? '<div class="row"><button type="button" class="secondary" id="back">‹ Back to account</button></div>' : ''}</form>`);
    if (init.back) sheetReturn = init.back;
    const f = body.querySelector('#f');
    f.acc.onchange = () => { st.accountId = f.acc.value; L.expAcc = st.accountId; saveLocal(); st.period = ''; st.from = st.to = undefined; draw(); };
    f.per.onchange = () => { st.period = f.per.value; draw(); };
    f.from?.addEventListener('change', () => { st.from = f.from.value; draw(); });
    f.to?.addEventListener('change', () => { st.to = f.to.value; draw(); });
    body.querySelector('#by').onclick = e => { const b = e.target.closest('button'); if (b) { st.by = b.dataset.v; L.expBy = st.by; saveLocal(); draw(); } };
    body.querySelector('#back')?.addEventListener('click', init.back);
    body.querySelectorAll('[data-fmt]').forEach(b => (b.onclick = () => {
      if (!st.from || !st.to || st.from > st.to) return toast('Pick a valid date range');
      if (!n) return toast('No transactions in that period');
      L.expFmt = b.dataset.fmt; saveLocal();
      const name = `moneybook-${a ? a.name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() : 'all'}-${st.from}-to-${st.to}`;
      if (b.dataset.fmt === 'csv') download(name + '.csv', EX.toCsv(res), 'text/csv');
      else download(name + '.xlsx', EX.toXlsx(res), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }));
  };
  draw();
}

// ---------- suggested categories (adds only what you don't already have) ----------
const CATEGORY_PACK = M.CATEGORY_PACK;
// Names you may already use for the same thing — subcategories go under yours instead of a near-duplicate.
const CATEGORY_SYNONYMS = { 'dining out': ['food', 'restaurants', 'eating out'], 'household supplies': ['household'], 'clothing & shoes': ['apparel', 'clothes', 'clothing'],
  car: ['transport', 'transportation', 'vehicle', 'auto'], entertainment: ['fun'], 'fees & interest': ['fees & taxes', 'taxes and fees', 'fees', 'bank charges'],
  'gifts & donations': ['gifts', 'culture'], 'investment income': ['interest earned', 'interest & dividends', 'interest'], 'other income': ['other'],
  'health & medical': ['health', 'medical'], 'tech & electronics': ['digital purchase', 'electronics'], 'transit & rides': ['rides & transit'], 'kids & baby': ['kids'],
  'rental property': ['rental unit', 'rental expenses'], business: ['business expenses'], 'refunds & reimbursements': ['refunds'], 'side income': ['freelance'] };
const nn = x => String(x || '').toLowerCase().replace(/[^a-z0-9&]+/g, ' ').trim();
function suggestedCategories(type = 'expense') {
  const mine = M.live(S, 'categories').filter(c => c.type === type);
  const findTop = name => mine.find(c => !c.parentId && (nn(c.name) === nn(name) || (CATEGORY_SYNONYMS[nn(name)] || []).includes(nn(c.name))));
  const plan = [];
  for (const [emoji, name, subs, tag] of CATEGORY_PACK[type]) {
    const top = findTop(name);
    const missingSubs = subs.filter(sb => !mine.some(c => c.parentId === top?.id && nn(c.name) === nn(sb)) && !(top && mine.some(c => nn(c.name) === nn(sb))));
    if (!top || missingSubs.length) plan.push({ emoji, name, top, subs: missingSubs, tag });
  }
  const body = openSheet('Suggested categories', `
    <div class="hint">Only categories you don't have yet. Where you already have a matching one (e.g. your “Apparel” for Clothing), the new subcategories go under it.</div>
    <div class="list">${plan.map((p, i) => `<label class="li check" style="display:flex;align-items:flex-start;gap:10px;margin:0"><input type="checkbox" data-i="${i}" checked style="margin-top:3px">
      <div class="grow">${p.top ? `${esc((p.top.emoji || '') + ' ' + p.top.name)} <span class="pill">yours</span>` : `${p.emoji} ${esc(p.name)}`}${p.tag && !p.top ? ` <span class="pill">${p.tag}</span>` : ''}
      <small>${p.subs.length ? '+ ' + p.subs.map(esc).join(', ') : 'new category'}</small></div></label>`).join('') || '<div class="empty">You already have all of them 👍</div>'}</div>
    ${type === 'expense' ? '<div class="pad"><button type="button" class="secondary" id="toInc" style="width:100%">See income categories ›</button></div>' : ''}
    ${plan.length ? '<div class="sticky-bar"><button class="primary" id="go" style="width:100%">Add selected</button></div>' : ''}`);
  body.querySelector('#toInc')?.addEventListener('click', () => suggestedCategories('income'));
  body.querySelector('#go')?.addEventListener('click', () => {
    let n = 0;
    body.querySelectorAll('input[data-i]:checked').forEach(cb => {
      const p = plan[+cb.dataset.i];
      const top = p.top || M.put(S, 'categories', { id: M.uid(), type, name: p.name, emoji: p.emoji, parentId: null, order: S.categories.length, defaultTag: p.tag });
      if (!p.top) n++;
      p.subs.forEach(sb => { M.put(S, 'categories', { id: M.uid(), type, name: sb, emoji: '', parentId: top.id, order: S.categories.length }); n++; });
    });
    commit(); toast(`Added ${n} categor${n === 1 ? 'y' : 'ies'}`); listCategories(type);
  });
}

// ---------- events ----------
// ---------- searchable category picker (replaces scrolling long dropdowns) ----------
// Every category dropdown gets a button; tapping it opens a list with a search box at the top.
function catLabelOf(sel, i) {
  const o = sel.options[i]; if (!o) return '';
  const txt = o.text.replace(/\u00a0/g, ' ').trim();
  if (!txt.startsWith('↳')) return txt;
  for (let j = i - 1; j >= 0; j--) { const p = sel.options[j].text.replace(/\u00a0/g, ' ').trim(); if (!p.startsWith('↳')) return `${p} › ${txt.replace(/^↳\s*/, '')}`; }
  return txt;
}
function enhanceCatSelects(root) {
  (root.querySelectorAll ? root.querySelectorAll('select') : []).forEach(sel => {
    if (sel.dataset.picker || sel.options[0]?.text !== '— Choose —') return;
    sel.dataset.picker = '1';
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'catpick';
    sel.classList.add('hidden-f'); sel.after(btn);
    sel._sync = () => { const i = sel.selectedIndex; btn.textContent = i > 0 ? catLabelOf(sel, i) : '— Choose —'; btn.classList.toggle('empty', i <= 0); };
    sel._sync(); sel.addEventListener('change', sel._sync);
    // Keep the button in step when code sets the value directly (scan results, learned suggestions).
    const vd = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    Object.defineProperty(sel, 'value', { configurable: true, get() { return vd.get.call(this); }, set(v) { vd.set.call(this, v); this._sync?.(); } });
    btn.onclick = () => openPicker(sel);
  });
}
let useCount = { at: 0, map: {} };
function categoryUse() {
  if (Date.now() - useCount.at < 10000) return useCount.map;
  const map = {}; const since = M.addDays(today(), -180);
  M.live(S, 'transactions').forEach(t => { if (t.date < since) return; (t.splits?.length ? t.splits : [t]).forEach(x => x.categoryId && (map[x.categoryId] = (map[x.categoryId] || 0) + 1)); });
  return (useCount = { at: Date.now(), map }).map;
}
function openPicker(sel) {
  const opts = [...sel.options].map((o, i) => ({ value: o.value, label: catLabelOf(sel, i), i })).filter(o => o.value);
  const use = categoryUse();
  const el = document.createElement('div'); el.id = 'picker';
  el.innerHTML = `<div class="pk-head"><input type="search" placeholder="Type to find a category…" aria-label="Search categories" autocomplete="off"><button type="button" class="iconbtn" aria-label="Close">✕</button></div><div class="pk-list"></div>`;
  document.body.appendChild(el);
  const inp = el.querySelector('input'), list = el.querySelector('.pk-list');
  const close = () => el.remove();
  const nm = x => x.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const row = o => `<button type="button" class="pk-row ${o.value === sel.value ? 'on' : ''}" data-v="${esc(o.value)}">${esc(o.label)}</button>`;
  const draw = () => {
    const q = nm(inp.value);
    if (!q) {
      const freq = opts.filter(o => use[o.value]).sort((a, b) => use[b.value] - use[a.value]).slice(0, 8);
      list.innerHTML = (freq.length ? `<div class="pk-sec">Most used</div>${freq.map(row).join('')}<div class="pk-sec">All categories</div>` : '') + opts.map(row).join('');
      return;
    }
    const words = q.split(' ');
    const hits = opts.map(o => { const l = nm(o.label), last = nm(o.label.split('›').pop());
      if (!words.every(w => l.includes(w))) return null;
      return { o, score: (last.startsWith(q) ? 0 : l.split(' ').some(w => w.startsWith(words[0])) ? 1 : 2) - Math.min(use[o.value] || 0, 50) / 100 }; })
      .filter(Boolean).sort((a, b) => a.score - b.score).map(h => h.o);
    list.innerHTML = hits.map(row).join('') || `<div class="empty">No category matches “${esc(inp.value)}”</div>`;
  };
  list.onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; sel.value = b.dataset.v; sel.dispatchEvent(new Event('change', { bubbles: true })); close(); };
  el.querySelector('.iconbtn').onclick = close;
  inp.oninput = draw;
  inp.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key === 'Enter') { e.preventDefault(); list.querySelector('[data-v]')?.click(); } };
  draw(); setTimeout(() => inp.focus(), 50);
}
new MutationObserver(muts => {
  for (const m of muts) {
    if (m.target.tagName === 'SELECT' && m.target._sync) m.target._sync();        // options replaced on an enhanced select
    m.addedNodes.forEach(n => n.nodeType === 1 && enhanceCatSelects(n.tagName === 'SELECT' ? n.parentNode : n));
  }
}).observe(document.body, { childList: true, subtree: true });

// Fetch the newest app files now: drop the offline copy and the old service worker, then reload.
// Your data is in IndexedDB and is not touched.
async function forceUpdate() {
  if (N.isNative && document.documentElement.dataset.store === 'play') { location.href = 'https://play.google.com/store/apps/details?id=ca.kamal.moneybook.app'; return; }
  if (N.isNative) {
    toast('Checking for a new version…');
    try {
      const [info, rel] = await Promise.all([N.appInfo(), fetch('https://api.github.com/repos/lalli87/Moneymanage/releases?per_page=10').then(r => r.json())]);
      const latest = rel.filter(r => /^capapp-v\d+$/.test(r.tag_name)).sort((a, b) => +b.tag_name.slice(8) - +a.tag_name.slice(8))[0];
      if (!latest) return toast('No app releases found');
      const n = +latest.tag_name.slice(8), mine = +(info?.build || 0);
      if (n <= mine) return toast(`You have the latest app (build ${mine}) ✓`);
      const apk = latest.assets?.find(a => a.name.endsWith('.apk'));
      if (confirm(`App build ${n} is available (you have ${mine}). Download it now?`)) location.href = apk?.browser_download_url || latest.html_url;
    } catch (e) { toast('Could not check: ' + e.message); }
    return;
  }
  toast('Updating…');
  try { const regs = await navigator.serviceWorker?.getRegistrations() || []; await Promise.all(regs.map(r => r.unregister())); } catch {}
  try { const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); } catch {}
  location.replace(location.pathname + '?u=' + Date.now() + (sessionStorage.getItem('mb_night') ? '&night=' + sessionStorage.getItem('mb_night') : ''));
}
const actions = {
  tab: el => { tab = el.dataset.tab; render(); window.scrollTo(0, 0); },
  prevMonth: () => { cursor.setMonth(cursor.getMonth() - 1); render(); },
  tview: el => { L.transView = el.dataset.v; saveLocal(); if (el.dataset.v === 'day') dayCursor = today(); render(); },
  dayNav: el => { const n = +el.dataset.n; dayCursor = n ? M.addDays(dayCursor || today(), n) : today(); const dd = M.parseYmd(dayCursor); cursor.setFullYear(dd.getFullYear(), dd.getMonth(), 1); render(); },
  nextMonth: () => { cursor.setMonth(cursor.getMonth() + 1); render(); },
  addTxn: () => editTxn(),
  editTxn: el => editTxn(M.get(S, 'transactions', el.dataset.id)),
  editRule: el => editRecurring(M.get(S, 'recurring', el.dataset.id)),
  day: el => showDay(el.dataset.date),
  statsType: el => { statsType = el.dataset.type; render(); },
  statsCat: el => showStatsCat(el.dataset.id),
  editAccount: el => editAccount(M.get(S, 'accounts', el.dataset.id)),
  openAccount: el => accountDetail(el.dataset.id),
  editGroup: () => editGroup(),
  openMortgage: el => mortgageDetail(M.get(S, 'mortgages', el.dataset.id)),
  mortgages: listMortgages, recurring: listRecurring, categories: () => listCategories(), manageAccounts,
  welcomeSignIn: async () => { L.clientId = DEFAULT_CLIENT_ID; saveLocal(); await doSync(true).catch(() => {}); if (L.lastSync) L.welcomeDone = true; else delete L.clientId; saveLocal(); render(); },
  welcomeFresh: () => { L.welcomeDone = true; saveLocal(); render(); },
  catPackReview: () => { catPackDone(); suggestedCategories('expense'); }, catPackDismiss: () => { catPackDone(); render(); },
  receiptRules, syncScreen, settings, importStatement, dupScan, tickScan: () => tickScan(), suggestions, forceUpdate, aiScreen, askScreen, forecast: forecastScreen, budgets: budgetsScreen, priceBook: () => priceBook(), owedScreen: () => owedScreen(), exportTxns: () => exportScreen(), gotPaid: el => gotPaid(el.dataset.id), taxReports: () => taxReports(), lockSettings, backupsScreen,
  payCard: el => { const id = el.dataset.id; editTxn(null, { type: 'transfer', amount: +el.dataset.amt || '', accountId: I.usualPayer(S, id) || defaultAccount(), toAccountId: id, note: 'Card payment' }); },
  addBill: el => { const r = M.get(S, 'recurring', el.dataset.id); if (r) editTxn(null, { ...r.template, date: el.dataset.date <= today() ? el.dataset.date : today() }); },
  skipBill: el => { const r = M.get(S, 'recurring', el.dataset.id); if (r) { r.dismissed = [...(r.dismissed || []), el.dataset.date].slice(-12); M.put(S, 'recurring', r); commit(); toast('Skipped this time'); } },
  closeSheet,
  sync: () => (L.clientId ? doSync(true).catch(() => {}) : syncScreen())
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = actions[el.dataset.act]; if (fn) { e.preventDefault(); fn(el); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

init().catch(e => { document.body.insertAdjacentHTML('beforeend', `<div class="banner">Startup error: ${esc(e.message)}</div>`); console.error(e); });
