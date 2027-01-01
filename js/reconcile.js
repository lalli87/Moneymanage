// Statement check: after a statement import, compare everything the app has on that account for the statement
// period with what the statement lists, and with the statement's closing balance.
//   t.posted  = { [accountId]: 'YYYY-MM-DD' }  day it posted to that account (from the statement); t.date stays the purchase day
//   t.checked = { [accountId]: statementDate } ticked off on that statement
//   t.seen    = { [accountId]: date } matched in a file with no statement date (e.g. a CSV) — not a statement tick
//   t.carry   = { [accountId]: statementDate } wasn't on that statement; expected on a later one
import * as M from './model.js';

// A posting day before the purchase day can't be right (left over from an earlier date): use the purchase day then.
export const effDate = (t, acc) => (t.posted?.[acc] && t.posted[acc] > t.date ? t.posted[acc] : t.date);
export const touchesAcc = (t, acc) => t.accountId === acc || (t.type === 'transfer' && t.toAccountId === acc);
export const signedFor = (t, acc) => ((t.type === 'income' && t.accountId === acc) || (t.type === 'transfer' && t.toAccountId === acc) ? +t.amount : -t.amount);
const mapSet = (t, k, acc, v) => { const m = { ...(t[k] || {}) }; if (v == null) delete m[acc]; else m[acc] = v; t[k] = Object.keys(m).length ? m : undefined; };
export const setPosted = (t, acc, d) => mapSet(t, 'posted', acc, d && d !== t.date ? d : null);
export const setChecked = (t, acc, stmt) => mapSet(t, 'checked', acc, stmt);
export const setSeen = (t, acc, d) => mapSet(t, 'seen', acc, d);
export const setCarry = (t, acc, stmt) => mapSet(t, 'carry', acc, stmt);

// ctx: { accountId, from, to, stmt, onStatement: Set of txn ids the statement lists, stmtBalance (app sign) | null, stmtPrev | null }
export function check(S, ctx) {
  const { accountId: acc, from, to, onStatement } = ctx, t0 = M.todayStr();
  const matched = [], appOnly = [];
  for (const t of M.live(S, 'transactions')) {
    if (!touchesAcc(t, acc) || t.date > t0) continue;
    if (onStatement.has(t.id)) { matched.push(t); continue; }
    if (t.checked?.[acc] && t.checked[acc] !== ctx.stmt) continue;   // belongs to another statement
    const d = effDate(t, acc);
    const carried = t.carry?.[acc] && t.carry[acc] < ctx.stmt && d < from && d >= M.addDays(from, -45);
    if (!carried && (d < from || d > to)) continue;
    if (t.checked?.[acc] === ctx.stmt) continue;
    appOnly.push({ t, carried, late: !carried && d >= M.addDays(to, -4) });
  }
  matched.sort((a, b) => a.date.localeCompare(b.date)); appOnly.sort((a, b) => a.t.date.localeCompare(b.t.date));
  const b = M.balances(S, to)[acc], bPrev = from ? M.balances(S, M.addDays(from, -1))[acc] : null;
  return {
    matched, appOnly, appBalance: b, appPrev: bPrev,
    diff: ctx.stmtBalance == null ? null : M.round2(b - ctx.stmtBalance),
    prevDiff: ctx.stmtPrev == null || bPrev == null ? null : M.round2(bPrev - ctx.stmtPrev),
  };
}
// "Posts on the next statement": count it on this account from the day after closing, and expect it next time.
export function keepForNext(t, acc, ctx) { setPosted(t, acc, M.addDays(ctx.to, 1)); setCarry(t, acc, ctx.stmt); }
// Statement balance in the app's sign: cards and loans owe (negative), bank accounts hold (positive).
export function appSign(kind, v) { return v == null ? null : (kind === 'card' || kind === 'liability' ? -v : v); }
