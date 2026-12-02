/*
 * Mauritius Personal Finance — financial engine
 * Pure functions only: no DOM, no storage. Shared by the browser app and the Node test suite.
 * All money is held as INTEGER CENTS. Rates are held as parts-per-million per annum (12.30% = 123000).
 * Dates are ISO strings 'YYYY-MM-DD' interpreted in Indian/Mauritius local time.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FE = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const APP_VERSION = '1.3.0';
  const SCHEMA_VERSION = 1;
  const MAX_AMOUNT = 10000000000; // Rs 100,000,000.00 in cents — sanity ceiling for a single entry

  // ---------------------------------------------------------------- money
  function divRound(a, b) { // integer division, half away from zero, exact for |a| < 2^53
    if (b <= 0) throw new Error('divRound: bad divisor');
    const neg = a < 0; if (neg) a = -a;
    let q = Math.floor(a / b); const r = a - q * b;
    if (r * 2 >= b) q += 1;
    return neg ? -q : q;
  }
  function parseMoney(input) { // returns integer cents or null
    if (input === null || input === undefined) return null;
    if (typeof input === 'number') { if (!isFinite(input)) return null; return Math.round(input * 100); }
    let s = String(input).trim().replace(/^rs\.?/i, '').replace(/mur/i, '').replace(/[\s,]/g, '');
    if (s === '') return null;
    if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return null;
    const neg = s[0] === '-'; if (neg) s = s.slice(1);
    const [i, f = ''] = s.split('.');
    const c = Number(i) * 100 + Number((f + '00').slice(0, 2));
    return neg ? -c : c;
  }
  function parsePercent(input) { // '12.30' -> 123000 ppm
    if (input === null || input === undefined || String(input).trim() === '') return null;
    const s = String(input).trim().replace('%', '');
    if (!/^\d+(\.\d{1,4})?$/.test(s)) return null;
    const [i, f = ''] = s.split('.');
    return Number(i) * 10000 + Number((f + '0000').slice(0, 4));
  }
  function fmtMoney(c, opts) {
    opts = opts || {};
    if (c === null || c === undefined || isNaN(c)) return opts.blank || '—';
    const neg = c < 0; const a = Math.abs(Math.round(c));
    const ip = Math.floor(a / 100); const fp = a % 100;
    const intStr = String(ip).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const dec = opts.noDecimals ? '' : (opts.auto && fp === 0 ? '' : '.' + String(fp).padStart(2, '0'));
    return (neg ? '-' : '') + (opts.plain ? '' : 'Rs ') + intStr + dec;
  }
  function centsToPlain(c) { // for CSV: 1234.56 with no separators
    if (c === null || c === undefined) return '';
    const neg = c < 0; const a = Math.abs(c);
    return (neg ? '-' : '') + Math.floor(a / 100) + '.' + String(a % 100).padStart(2, '0');
  }
  function spread(total, n) { // n integer parts summing exactly to total
    const out = []; let prev = 0;
    for (let k = 1; k <= n; k++) { const cum = divRound(total * k, n); out.push(cum - prev); prev = cum; }
    return out;
  }
  function prorate(total, part, whole) { return whole ? divRound(total * part, whole) : 0; }
  function fmtPct(ppm) { return ppm === null || ppm === undefined ? '—' : (ppm / 10000).toFixed(2).replace(/\.?0+$/, '') + '%'; }

  // ---------------------------------------------------------------- dates
  const DAY = 86400000;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function isValidDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    if (y < 1990 || y > 2100) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }
  function d2n(s) { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY; }
  function n2d(n) { return new Date(n * DAY).toISOString().slice(0, 10); }
  function addDays(s, k) { return n2d(d2n(s) + k); }
  function diffDays(a, b) { return d2n(b) - d2n(a); }
  function dow(s) { return new Date(d2n(s) * DAY).getUTCDay(); }
  function ymOf(s) { return s.slice(0, 7); }
  function ymAdd(ym, k) {
    let [y, m] = ym.split('-').map(Number); m += k;
    y += Math.floor((m - 1) / 12); m = (((m - 1) % 12) + 12) % 12 + 1;
    return y + '-' + String(m).padStart(2, '0');
  }
  function ymDiff(a, b) { const [y1, m1] = a.split('-').map(Number); const [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); }
  function daysInMonth(ym) { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function lastDayOf(ym) { return ym + '-' + String(daysInMonth(ym)).padStart(2, '0'); }
  function dayOf(ym, d) { return ym + '-' + String(Math.min(d, daysInMonth(ym))).padStart(2, '0'); }
  function todayMU() {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Indian/Mauritius', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    } catch (e) { return new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10); }
  }
  function fmtDate(s, opts) {
    if (!s) return '—';
    const [y, m, d] = s.split('-').map(Number);
    const base = d + ' ' + MONTHS[m - 1] + ' ' + y;
    return opts && opts.weekday ? DOW[dow(s)] + ' ' + base : base;
  }
  function fmtYm(ym) { const [y, m] = ym.split('-').map(Number); return MONTHS_LONG[m - 1] + ' ' + y; }
  function fmtYmShort(ym) { const [y, m] = ym.split('-').map(Number); return MONTHS[m - 1] + ' ' + String(y).slice(2); }
  function maxDate(a, b) { return a > b ? a : b; }
  function minDate(a, b) { return a < b ? a : b; }

  // ---------------------------------------------------------------- holidays
  // Provisional list. Fixed-date holidays are reliable; lunar/movable ones must be checked against the
  // Government Notice for each year and added or corrected in Settings → Public holidays.
  const BUILTIN_HOLIDAYS = [
    { date: '2026-12-25', name: 'Christmas Day' },
    { date: '2027-01-01', name: "New Year's Day" },
    { date: '2027-01-02', name: 'New Year (Day 2)' },
    { date: '2027-02-01', name: 'Abolition of Slavery' },
    { date: '2027-02-06', name: 'Chinese Spring Festival (provisional)' },
    { date: '2027-03-10', name: 'Eid ul-Fitr (tentative)' },
    { date: '2027-03-12', name: 'Independence and Republic Day' },
    { date: '2027-05-01', name: 'Labour Day' },
    { date: '2027-11-01', name: "All Saints' Day" },
    { date: '2027-11-02', name: 'Arrival of Indentured Labourers' },
    { date: '2027-12-25', name: 'Christmas Day' }
  ];
  function generatedFixedHolidays(fromYear, toYear) {
    const out = [];
    for (let y = fromYear; y <= toYear; y++) {
      out.push({ date: y + '-01-01', name: "New Year's Day" }, { date: y + '-01-02', name: 'New Year (Day 2)' },
        { date: y + '-02-01', name: 'Abolition of Slavery' }, { date: y + '-03-12', name: 'Independence and Republic Day' },
        { date: y + '-05-01', name: 'Labour Day' }, { date: y + '-11-02', name: 'Arrival of Indentured Labourers' },
        { date: y + '-12-25', name: 'Christmas Day' });
      if (y % 2 === 0) out.push({ date: y + '-08-15', name: 'Assumption of the Blessed Virgin Mary' });
      else out.push({ date: y + '-11-01', name: "All Saints' Day" });
    }
    return out;
  }
  const _holCache = new WeakMap();
  function holidayMap(state) {
    const s = state.settings;
    const cached = _holCache.get(s.holidays);
    if (cached) return cached;
    const map = {};
    for (const h of BUILTIN_HOLIDAYS) map[h.date] = h.name;
    for (const h of generatedFixedHolidays(2028, 2036)) map[h.date] = h.name;
    for (const h of (s.holidays.added || [])) map[h.date] = h.name;
    for (const d of (s.holidays.removed || [])) delete map[d];
    _holCache.set(s.holidays, map);
    return map;
  }
  function isWorkingDay(s, H) { const w = dow(s); return w !== 0 && w !== 6 && !H[s]; }
  function prevWorking(s, H) { let d = s; for (let i = 0; i < 15 && !isWorkingDay(d, H); i++) d = addDays(d, -1); return d; }
  function nextWorking(s, H) { let d = s; for (let i = 0; i < 15 && !isWorkingDay(d, H); i++) d = addDays(d, 1); return d; }
  function firstWorkingDay(ym, H) { return nextWorking(ym + '-01', H); }

  // salary date for a payroll month
  function salaryDate(state, ym) {
    const ov = state.salaryDates && state.salaryDates[ym];
    if (ov && ov.date) return { date: ov.date, source: ov.confirmed ? 'confirmed' : 'override', note: ov.note || '' };
    const H = holidayMap(state); const st = state.settings;
    if (ym.slice(5) === '12' && st.decemberRule === 'early') {
      const d = prevWorking(ym + '-' + String(st.decemberDay || 23).padStart(2, '0'), H);
      return { date: d, source: 'december-estimate', note: 'Exceptional December payroll — date not confirmed' };
    }
    const d = ym + '-26'; const w = dow(d);
    let out;
    if (w === 6) out = prevWorking(addDays(d, -1), H);
    else if (w === 0) out = nextWorking(addDays(d, 1), H);
    else if (H[d]) out = st.holidayRule === 'following' ? nextWorking(addDays(d, 1), H) : prevWorking(addDays(d, -1), H);
    else out = d;
    let note = '';
    if (w === 6) note = '26th is a Saturday — preceding working day';
    else if (w === 0) note = '26th is a Sunday — following working day';
    else if (H[d]) note = '26th is a public holiday (' + H[d] + ') — assumed ' + (st.holidayRule === 'following' ? 'following' : 'preceding') + ' working day';
    return { date: out, source: 'rule', note };
  }
  function cycleFor(state, date) {
    const ym = ymOf(date);
    const sThis = salaryDate(state, ym).date;
    let start, next, label;
    if (date >= sThis) { start = sThis; label = ym; next = salaryDate(state, ymAdd(ym, 1)).date; }
    else { label = ymAdd(ym, -1); start = salaryDate(state, label).date; next = sThis; }
    if (start > date) { label = ymAdd(label, -1); next = start; start = salaryDate(state, label).date; } // early-December edge
    const end = addDays(next, -1);
    const days = diffDays(start, next);
    const elapsed = Math.min(days, Math.max(0, diffDays(start, date) + 1));
    return { label, start, end, nextSalary: next, nextLabel: ymAdd(label, 1), days, elapsed, remaining: Math.max(0, diffDays(date, end) + 1) };
  }
  function firstPayrollMonthAfter(state, date) {
    let ym = ymOf(date);
    for (let i = 0; i < 3; i++) { if (salaryDate(state, ym).date > date) return ym; ym = ymAdd(ym, 1); }
    return ym;
  }

  // ---------------------------------------------------------------- ids
  function uid(prefix) {
    let r;
    try { r = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID().replace(/-/g, '').slice(0, 12) : null; } catch (e) { r = null; }
    if (!r) r = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    return (prefix || 'id') + '_' + r;
  }

  // ---------------------------------------------------------------- default profile
  const TX_TYPES = {
    income: 'Income', expense: 'Ordinary expenditure', cc_purchase: 'Credit card purchase', cc_repayment: 'Credit card repayment',
    loan_repayment: 'Loan repayment', investment: 'Investment contribution', insurance: 'Insurance premium', transfer: 'Internal transfer',
    refund: 'Refund', interest: 'Interest charge', bank_charge: 'Bank charge / fee', debt_settlement: 'Debt settlement',
    reserve_alloc: 'Reserve allocation', reserve_release: 'Reserve release', adjustment: 'Balance adjustment'
  };
  const EXPENDITURE_TYPES = ['expense', 'cc_purchase', 'insurance', 'interest', 'bank_charge', 'refund'];

  /* Generic hosted build: no personal data. Load my-profile.json or a backup on first run. */
  function createDefaultState(opts) {
    opts = opts || {};
    const openingDate = opts.openingDate || '2026-12-01';
    return {
      schemaVersion: SCHEMA_VERSION,
      meta: { createdAt: new Date().toISOString(), appVersion: APP_VERSION, revision: 0, lastBackupAt: null, setupComplete: false, openingDate, dataset: opts.dataset || 'live', needsProfile: true },
      settings: {"theme":"auto","weekMode":"cycle","emergencyReserve":0,"emergencyReserveConfirmed":false,"holidayRule":"preceding","decemberRule":"early","decemberDay":23,"boardFeeDay":"month-end","boardFeesExpected":0,"lookAheadIncludeBonus":false,"lookAheadIncludeBoardFees":true,"maSettlementOffsetDays":2,"maDeductionLag":1,"maHoldDays":92,"thresholds":[75,90,100],"paceTolerance":15,"reminders":{"schoolFeeDaysBefore":[3,0],"onSalary":true,"autoDeductionDaysBefore":3,"backupDays":7,"reconcileDays":30},"alertsOff":{},"pin":null,"holidays":{"added":[],"removed":[]},"savingsTargets":[],"cycleBudgetBasis":"monthly","lastAccountId":"acc1","checkin":{"daily":true,"confirmDue":true,"routines":[{"id":"rt_groceries","dow":6,"categoryId":"food","question":"Did you do the groceries today?","label":"Weekly groceries","enabled":true}]}},
      accounts: [], categories: [], transactions: [], schedules: [], obligations: [], cards: [], loans: [], funds: [], investments: [], assets: [], otherLiabilities: [],
      salaryHistory: [], salaryScenarioIncrements: [], salaryDates: {}, bonuses: [], incomeEvents: {}, cycleProvisions: {}, reconciliations: [], scenarios: [], objectives: [], recoveryChecklist: {}, audit: []
    };
  }
  

  return {
    APP_VERSION, SCHEMA_VERSION, MAX_AMOUNT, TX_TYPES, EXPENDITURE_TYPES, MONTHS, MONTHS_LONG, DOW, BUILTIN_HOLIDAYS,
    divRound, parseMoney, parsePercent, fmtMoney, centsToPlain, spread, prorate, fmtPct,
    isValidDate, d2n, n2d, addDays, diffDays, dow, ymOf, ymAdd, ymDiff, daysInMonth, lastDayOf, dayOf, todayMU, fmtDate, fmtYm, fmtYmShort, maxDate, minDate,
    holidayMap, isWorkingDay, prevWorking, nextWorking, firstWorkingDay, salaryDate, cycleFor, firstPayrollMonthAfter,
    uid, createDefaultState, generatedFixedHolidays
  };
});
