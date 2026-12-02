/* Reports, recommendations, alerts, December recovery, CSV, backup/restore. Extends FE. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./planning.js'));
  else factory(root.FE);
})(typeof self !== 'undefined' ? self : this, function (FE) {
  'use strict';
  const { fmtMoney, fmtDate, addDays, diffDays, ymOf, ymAdd, lastDayOf } = FE;
  const M = c => fmtMoney(c);
  function newCardCharges(state, cardId, today) { // purchases, interest and fees added in the last 7 days
    let c = 0; for (const t of state.transactions) { if (t.date <= addDays(today, -7) || t.date > today) continue; const e = FE.txEffects(t); if (e.card && e.card.cardId === cardId && e.card.delta > 0) c += e.card.delta; }
    return c;
  }

  // ------------------------------------------------------------ recommendations (data-driven, specific)
  function recommendations(state, today, ctx) {
    const recs = [];
    const ws = (ctx && ctx.weekly) || FE.weeklyStatus(state, today);
    const ss = (ctx && ctx.safe) || FE.safeToSpend(state, today);
    for (const c of ws.perCat) {
      if (c.variance > 20000 && c.spent > c.expected * 1.05) {
        const daysLeft = Math.max(1, ws.cycle.days - ws.elapsed + 1);
        recs.push({ level: c.remaining < 0 ? 'critical' : 'warning', text: 'Your ' + c.name.toLowerCase() + ' expenditure is ' + M(c.variance) + ' above the planned spending pace for this salary cycle. ' + (c.remaining > 0 ? 'To remain within your budget, you have ' + M(c.remaining) + ' available for ' + c.name.toLowerCase() + ' until your next salary (about ' + M(Math.floor(c.remaining / daysLeft)) + ' a day).' : 'The category budget is already exceeded by ' + M(-c.remaining) + '; further spending reduces savings.') });
      }
    }
    for (const o of FE.openObligations(state, today, addDays(today, 14))) {
      if (o.status === 'overdue' || o.status === 'failed') recs.push({ level: 'critical', text: o.name + ' (' + (o.outstanding == null ? 'amount not entered' : M(o.outstanding)) + ') was due on ' + fmtDate(o.dueDate) + ' and is ' + (o.status === 'failed' ? 'marked failed' : 'still unpaid') + '. Pay it or record the payment.' });
      else if (o.important && o.outstanding > 0) recs.push({ level: 'warning', text: o.name + ' of ' + M(o.outstanding) + ' is due by ' + fmtDate(o.dueDate) + '. Keep this amount untouched until it is transferred.' });
      else if (o.outstanding == null) recs.push({ level: 'info', text: 'Enter the amount for "' + o.name + '" (due ' + fmtDate(o.dueDate) + '). Until you do, it is not protected in your safe-to-spend figure.' });
    }
    if (ss.safe < 0) recs.push({ level: 'critical', text: 'Committed money exceeds your cash by ' + M(-ss.safe) + '. Largest commitments: ' + ss.causes.slice(0, 3).map(c => c.label + ' ' + M(c.amount)).join('; ') + '. Avoid discretionary spending until the next salary on ' + fmtDate(ss.cycle.nextSalary) + '.' });
    else if (ss.affordableVsBudget < 0) recs.push({ level: 'warning', text: 'Your remaining everyday budget for this cycle is ' + M(ss.varRemaining) + ', but only ' + M(ss.safe) + ' is safe to spend after commitments. Limit everyday spending to about ' + M(ss.daily) + ' a day.' });
    if (ss.lookAhead.lowPoint < 0) recs.push({ level: 'warning', text: 'Looking ahead to ' + fmtDate(ss.lookAhead.to) + ', your projected position falls to ' + M(ss.lookAhead.lowPoint) + ' on ' + fmtDate(ss.lookAhead.lowDate) + ' (after reserves). Main payments before then: ' + ss.lookAhead.causes.slice(0, 3).map(c => c.label + ' ' + M(-c.amount)).join('; ') + '.' + (ss.lookAhead.includeBonus ? '' : ' The expected bonus is excluded from this check until received.') });
    const unalloc = ss.afterCommitments - ss.varRemaining - ss.savingsProtect;
    if (unalloc > 2000000 && ws.elapsed > ws.cycle.days * 0.6) recs.push({ level: 'info', text: 'About ' + M(unalloc) + ' is not needed for this cycle\'s budget or commitments. Allocating it to the Mutual Aid settlement fund will protect it from everyday spending.' });
    for (const c of state.cards) {
      const now = FE.cardBalance(state, c.id, today), nc = newCardCharges(state, c.id, today);
      if (nc > 0 && now > 0) recs.push({ level: 'warning', text: c.name + ': new charges of ' + M(nc) + ' in the past seven days; balance now ' + M(now) + '. Repay new purchases in full to avoid revolving debt.' });
    }
    return recs;
  }

  // ------------------------------------------------------------ alerts
  function alerts(state, today, ctx) {
    const off = state.settings.alertsOff || {}; const out = [];
    const push = (id, level, title, detail, page) => { if (!off[id.split(':')[0]]) out.push({ id, level, title, detail, page }); };
    const ss = (ctx && ctx.safe) || FE.safeToSpend(state, today);
    const cyc = ss.cycle; const rem = state.settings.reminders || {};
    const daysToSalary = diffDays(today, cyc.nextSalary);
    if (daysToSalary <= 3 && daysToSalary >= 0) push('salary_upcoming', 'info', 'Salary expected ' + (daysToSalary === 0 ? 'today' : 'in ' + daysToSalary + ' day' + (daysToSalary > 1 ? 's' : '')), 'Expected ' + fmtDate(cyc.nextSalary) + ' (' + FE.salaryDate(state, cyc.nextLabel).source + ').', 'salary');
    for (const inc of FE.incomeExpectations(state, FE.maxDate(ymAdd(ymOf(today), -2), ymOf(state.meta.openingDate)), ymOf(today))) {
      const st = FE.incomeEventState(inc, today);
      if (st === 'delayed') push((inc.kind === 'salary' ? 'salary_delay' : 'board_delay') + ':' + inc.key, inc.kind === 'salary' ? 'critical' : 'warning', inc.label + ' not yet recorded', 'Expected on ' + fmtDate(inc.date) + ' (' + M(inc.amount) + '). Record it when received — it is not counted as cash until then.', 'salary');
    }
    const salEv = state.incomeEvents['salary:' + cyc.label] || {}; const salaryRecv = salEv.status === 'received' && salEv.receivedDate && diffDays(salEv.receivedDate, today) <= 1; // one-off reminder on salary day
    for (const o of FE.openObligations(state, today, addDays(today, 31))) {
      const d = diffDays(today, o.dueDate);
      if (o.scheduleId === 'school') {
        const offsets = rem.schoolFeeDaysBefore || [3, 0];
        if (o.status === 'overdue') push('school:' + o.id, 'critical', 'School fees overdue', o.name + ' of ' + M(o.outstanding) + ' was due ' + fmtDate(o.dueDate) + '.', 'calendar');
        else if (offsets.includes(d) || d < Math.min.apply(null, offsets) || (rem.onSalary && salaryRecv)) push('school:' + o.id, d <= 0 ? 'critical' : 'warning', 'School fees not yet paid', M(o.outstanding) + ' due by ' + fmtDate(o.dueDate) + (d === 0 ? ' — today is the last day.' : ' (' + d + ' days).'), 'calendar');
        continue;
      }
      if (o.kind === 'auto' && d >= 0 && d <= (rem.autoDeductionDaysBefore || 3)) {
        const acc = state.accounts.find(a => a.id === o.accountId); const b = FE.balances(state, today).byAccount[o.accountId] || 0;
        push('auto_upcoming:' + o.id, 'info', o.name + ' on ' + fmtDate(o.dueDate), (o.outstanding == null ? 'Amount not yet entered.' : M(o.outstanding)) + ' from ' + (acc ? acc.name : 'account'), 'calendar');
        if (o.outstanding != null && b < o.outstanding) push('insufficient:' + o.id, 'critical', 'Insufficient balance for ' + o.name, (acc ? acc.name : 'The account') + ' holds ' + M(b) + ' against ' + M(o.outstanding) + ' due ' + fmtDate(o.dueDate) + '. Transfer funds before the deduction.', 'accounts');
      }
      if (['electricity', 'water'].includes(o.scheduleId) && (o.status === 'overdue' || d <= 3)) push('utilities:' + o.id, o.status === 'overdue' ? 'warning' : 'info', o.name + ' unpaid', M(o.outstanding) + ' due ' + fmtDate(o.dueDate) + '.', 'calendar');
      if (o.type === 'investment' && (o.status === 'overdue' || o.status === 'failed')) push('investment_missed:' + o.id, 'warning', o.name + ' not confirmed', 'Due ' + fmtDate(o.dueDate) + '. Confirm the deduction or mark it failed.', 'calendar');
      if (o.status === 'failed') push('failed:' + o.id, 'critical', o.name + ' failed', 'Recorded as failed — arrange payment.', 'calendar');
    }
    const ws = (ctx && ctx.weekly) || FE.weeklyStatus(state, today);
    for (const c of ws.perCat) if (c.level !== 'ok') push('overspend:' + c.id, c.level === 'over' ? 'critical' : 'warning', c.name + ': ' + c.pctUsed + '% of cycle budget used', c.pctElapsed + '% of the cycle has elapsed. ' + (c.remaining >= 0 ? M(c.remaining) + ' left.' : 'Over by ' + M(-c.remaining) + '.'), 'weekly');
    if (ss.safe < 0) push('shortfall', 'critical', 'Commitments exceed available cash', 'Shortfall ' + M(-ss.safe) + ' before the next salary.', 'overview');
    const rf = ss.reserve; if (rf.setting > 0 && ss.cash - ss.oblTotal < rf.setting) push('low_reserve', 'warning', 'Emergency reserve under pressure', 'Cash after payments due is ' + M(ss.cash - ss.oblTotal) + ', below your reserve of ' + M(rf.setting) + '.', 'savings');
    if (!rf.confirmed) push('reserve_unset', 'info', 'Emergency reserve not yet set', 'Choose a minimum reserve in Savings and Reserves. It changes the safe-to-spend figure and settlement dates.', 'savings');
    for (const c of state.cards) { const now = FE.cardBalance(state, c.id, today), nc = newCardCharges(state, c.id, today); if (nc > 0 && now > 0) push('card_increase:' + c.id, 'warning', c.name + ': new charges', M(nc) + ' charged in the past seven days; balance ' + M(now) + '.', 'debts'); }
    const big = state.transactions.filter(t => t.date > addDays(today, -7) && t.date <= today && FE.txEffects(t).spend >= 1000000 && t.recurrence === 'exceptional');
    for (const t of big) push('exceptional:' + t.id, 'info', 'Exceptional expenditure recorded', (t.description || 'Transaction') + ' — ' + M(t.amount) + ' on ' + fmtDate(t.date), 'transactions');
    const ma = FE.loanById(state, 'ma');
    if (ma && !ma.settlement) {
      const po = FE.payoffAt(ma, today); const avail = ss.cash - ss.oblTotal - ss.fixedRemaining - ss.provisionDue - (ss.protectedFunds - FE.fundStatus(state, 'mutual_aid', today).available) - ss.reserve.amount - ss.varRemaining;
      if (avail >= po.amount) push('ma_feasible', 'info', 'Mutual Aid settlement may now be feasible', 'Estimated settlement ' + M(po.amount) + ' vs ' + M(avail) + ' available after this cycle\'s needs and your reserve. Obtain a current Netpayoff quotation before deciding.', 'mutualaid');
      if (po.source === 'estimated' && po.update && diffDays(po.update.date, today) > 90) push('ma_stale', 'info', 'Mutual Aid figures are over three months old', 'Enter the latest statement or Netpayoff quotation.', 'mutualaid');
    }
    const car = state.funds.find(f => f.id === 'car_annual');
    if (car && car.spend && car.spend.mode === 'dated') {
      for (const p of car.spend.plans || []) {
        if (p.date < today) continue;
        const have = Math.max(0, FE.fundStatus(state, car.id, today).available);
        let future = 0; for (let ym = ymOf(today); ym < ymOf(p.date); ym = ymAdd(ym, 1)) future += FE.fundContribution(car, ym);
        if (have + future < p.amount) push('car_reserve:' + p.date, 'warning', 'Annual car reserve insufficient', 'Planned ' + M(p.amount) + ' on ' + fmtDate(p.date) + '; projected fund ' + M(have + future) + '. Shortfall ' + M(p.amount - have - future) + '.', 'car');
      }
    }
    const lastRec = state.reconciliations.slice().sort((a, b) => a.date < b.date ? 1 : -1)[0];
    if (!lastRec || diffDays(lastRec.date, today) > (rem.reconcileDays || 30)) push('unreconciled', 'info', 'Bank balances not reconciled recently', lastRec ? 'Last reconciliation ' + fmtDate(lastRec.date) + '.' : 'Compare recorded balances with your bank statements.', 'accounts');
    else if (state.reconciliations.some(r => r.difference && !r.resolved)) push('unreconciled_diff', 'warning', 'Unreconciled difference outstanding', 'See Bank Accounts → Reconciliation.', 'accounts');
    const lb = state.meta.lastBackupAt;
    if (!lb || (Date.now() - Date.parse(lb)) / 86400000 > (rem.backupDays || 7)) push('backup', 'warning', 'Backup overdue', lb ? 'Last backup ' + lb.slice(0, 10) + '.' : 'No backup has been made yet. Your data exists only in this browser.', 'backup');
    const order = { critical: 0, warning: 1, info: 2 };
    return out.sort((a, b) => order[a.level] - order[b.level]);
  }

  // ------------------------------------------------------------ December 2026 recovery
  function decemberRecovery(state, today) {
    const st = id => { const o = state.obligations.find(x => x.id === id); return o ? FE.obligationStatus(state, o, today) : null; };
    const inc = k => (state.incomeEvents[k] || {}).status;
    const items = [
      { id: 'salary', label: 'December salary received', done: inc('salary:2026-12') === 'received' },
      { id: 'bonus', label: 'End-of-year bonus received', done: inc('bonus:2026') === 'received' },
      { id: 'board', label: 'December board fees received', done: inc('board:2026-12') === 'received' },
      { id: 'mcb', label: 'MCB December deduction confirmed', done: ['paid', 'nil'].includes((st('mcb:2026-12') || {}).status) },
      { id: 'sicom', label: 'SICOM December deduction confirmed', done: ['paid', 'nil'].includes((st('sicom:2026-12') || {}).status) },
      { id: 'school', label: 'December school fees paid' + ((st('school:2026-12') || {}).amount ? ' (' + M(st('school:2026-12').amount) + ')' : ''), done: (st('school:2026-12') || {}).status === 'paid' },
      { id: 'elec', label: 'Electricity bill paid', done: (st('electricity:2026-12') || {}).status === 'paid' },
      { id: 'water', label: 'Water bill paid', done: (st('water:2026-12') || {}).status === 'paid' },
      { id: 'cc1', label: 'Credit card 1 fully settled', done: FE.cardBalance(state, 'cc1', today) <= 0 },
      { id: 'cc2', label: 'Credit card 2 fully settled', done: FE.cardBalance(state, 'cc2', today) <= 0 }
    ];
    const exc = st('oneoff:dec-exceptional');
    const spentDec = FE.sumSpend(state, '2026-12-01', minD(today, '2026-12-31'));
    const fc = FE.forecast(state, { from: today, to: '2026-12-31', includeBonus: true, includeBoard: true });
    const fcNoBonus = FE.forecast(state, { from: today, to: '2026-12-31', includeBonus: false, includeBoard: true });
    const fcBare = FE.forecast(state, { from: today, to: '2026-12-31', includeBonus: false, includeBoard: false });
    const cardsNow = FE.totalCardDebt(state, today);
    return {
      items, done: items.filter(i => i.done).length, total: items.length,
      exceptional: exc, spentDecember: spentDec.total, cardsOpening: state.cards.reduce((s, c) => s + c.openingBalance, 0), cardsNow,
      projectedClose: today <= '2026-12-31' ? fc.monthEnds[fc.monthEnds.length - 1].cash : null,
      projectedCloseNoBonus: today <= '2026-12-31' ? fcNoBonus.monthEnds[fcNoBonus.monthEnds.length - 1].cash : null,
      projectedCloseNoBonusNoBoard: today <= '2026-12-31' ? fcBare.monthEnds[fcBare.monthEnds.length - 1].cash : null,
      plannedClose: (state.recoveryPlan || {}).plannedClose == null ? null : state.recoveryPlan.plannedClose, forecast: fc
    };
  }
  function minD(a, b) { return a < b ? a : b; }

  // ------------------------------------------------------------ period reports
  function periodReport(state, from, to, label, basis) {
    const today = FE.todayMU(); const asOf = minD(to, today);
    const exp = FE.sumSpend(state, from, to); const inc = FE.sumIncome(state, from, to);
    const byTop = {}; for (const k in exp.by) { const t = FE.topCategoryId(state, k); byTop[t] = (byTop[t] || 0) + exp.by[k]; }
    const days = diffDays(from, to) + 1;
    const rows = FE.activeCategories(state).filter(c => !c.parentId).map(c => {
      const b = FE.budgetOf(state, c.id); const budget = basis === 'week' ? FE.divRound(b * days, 30) : b; // weekly view uses a 30-day month approximation only for non-cycle reports
      return { id: c.id, name: c.name, kind: c.kind, budget, actual: byTop[c.id] || 0, variance: (byTop[c.id] || 0) - budget };
    }).filter(r => r.budget || r.actual);
    let invest = 0, ccPurch = 0, ccRepay = 0, ccInt = 0, alloc = 0, release = 0, transfers = 0, adjustments = 0;
    for (const t of state.transactions) {
      if (t.date < from || t.date > to) continue;
      if (t.type === 'investment') invest += t.amount; if (t.type === 'cc_purchase') ccPurch += t.amount;
      if (t.type === 'cc_repayment' || (t.type === 'debt_settlement' && t.cardId)) ccRepay += t.amount;
      if (t.type === 'interest' && t.cardId) ccInt += t.amount; if (t.type === 'reserve_alloc') alloc += t.amount; if (t.type === 'reserve_release') release += t.amount;
      if (t.type === 'transfer') transfers += t.amount; if (t.type === 'adjustment') adjustments += (t.direction === 'decrease' ? -1 : 1) * t.amount;
    }
    const opening = FE.balances(state, addDays(from, -1)).total, closing = FE.balances(state, asOf).total;
    const ma = FE.loanById(state, 'ma'); let maInt = 0, maPrin = 0;
    if (ma) for (const r of FE.schedule(ma, addDays(from, -1))) { if (r.date > to) break; maInt += r.interest; maPrin += r.principal; }
    const cards = state.cards.map(c => ({ name: c.name, opening: FE.cardBalance(state, c.id, addDays(from, -1)), closing: FE.cardBalance(state, c.id, asOf) }));
    const upcoming = FE.openObligations(state, today, addDays(today, 30));
    const budgetTotal = rows.filter(r => r.kind !== 'other').reduce((s, r) => s + r.budget, 0);
    return { label, from, to, basis, opening, closing, income: inc, expenditure: exp.total, rows, budgetTotal, invest, ccPurch, ccRepay, ccInt, alloc, release, transfers, adjustments, maInt, maPrin, maPrincipalEnd: ma ? FE.principalAt(ma, to).principal : null, cards, upcoming, netCashMovement: closing - opening };
  }
  function weeklyReport(state, date) {
    const ws = FE.weeklyStatus(state, date); const w = ws.weeks.find(x => date >= x.start && date <= x.end) || ws.weeks[0];
    const base = periodReport(state, w.start, w.end, 'Week ' + w.index + ' of salary cycle (' + fmtDate(w.start) + ' – ' + fmtDate(w.end) + ')', 'week');
    const today = FE.todayMU(); const ss = FE.safeToSpend(state, minD(today, ws.cycle.end) < ws.cycle.start ? ws.cycle.start : minD(today, ws.cycle.end));
    return Object.assign(base, { week: w, weekly: ws, safe: ss, recommendations: recommendations(state, today, { weekly: ws, safe: ss }) });
  }

  // ------------------------------------------------------------ CSV
  function csvCell(v, numeric) {
    if (v === null || v === undefined) return '';
    let s = String(v);
    if (!numeric && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // spreadsheet formula-injection guard
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function toCSV(header, rows, numericCols) {
    const num = new Set(numericCols || []);
    return [header.map(h => csvCell(h)).join(',')].concat(rows.map(r => r.map((v, i) => csvCell(v, num.has(i))).join(','))).join('\r\n');
  }
  function transactionsCSV(state) {
    const acc = id => (state.accounts.find(a => a.id === id) || {}).name || '';
    const cat = id => (state.categories.find(c => c.id === id) || {}).name || '';
    const card = id => (state.cards.find(c => c.id === id) || {}).name || '';
    const rows = state.transactions.slice().sort((a, b) => a.date < b.date ? -1 : 1).map(t => [t.date, t.time || '', FE.TX_TYPES[t.type], FE.centsToPlain(t.amount), acc(t.accountId), acc(t.toAccountId), card(t.cardId), cat(t.categoryId), t.merchant || '', t.description || '', t.method || '', t.recurrence || '', t.inOpeningBalance ? 'yes' : '', t.notes || '', t.id]);
    return toCSV(['Date', 'Time', 'Type', 'Amount (Rs)', 'Account', 'To account', 'Card', 'Category', 'Merchant/recipient', 'Description', 'Payment method', 'Recurring/exceptional', 'Already in opening balance', 'Notes', 'ID'], rows, [3]);
  }
  function parseCSV(text) {
    const rows = []; let row = [], cur = '', q = false;
    text = String(text).replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += ch;
      if (rows.length > 20000) throw new Error('File too large (over 20,000 rows).');
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim() !== ''));
  }
  function parseImportDate(s, fmt) {
    s = String(s || '').trim(); let y, m, d, mt;
    if (fmt === 'YMD' && (mt = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) [, y, m, d] = mt;
    else if (fmt === 'DMY' && (mt = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) [, d, m, y] = mt;
    else if (fmt === 'MDY' && (mt = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) [, m, d, y] = mt;
    else return null;
    if (String(y).length === 2) y = '20' + y;
    const iso = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    return FE.isValidDate(iso) ? iso : null;
  }
  function importHash(date, signedCents, desc, accountId) { return [date, signedCents, String(desc || '').trim().toLowerCase().replace(/\s+/g, ' '), accountId].join('|'); }
  // map: {date, desc, amount | debit+credit, dateFmt, hasHeader, accountId, negativeIsDebit}
  function buildImport(state, rows, map) {
    const out = [], errors = []; const existing = new Set(state.transactions.map(t => t.importHash).filter(Boolean)); const seen = new Set();
    rows.forEach((r, i) => {
      if (map.hasHeader && i === 0) return;
      const date = parseImportDate(r[map.date], map.dateFmt);
      let signed = null;
      if (map.amount != null && map.amount !== '') { const v = FE.parseMoney(String(r[map.amount] || '').replace(/[()]/g, m => m === '(' ? '-' : '')); if (v != null) signed = map.negativeIsDebit === false ? -v : v; }
      else { const dr = FE.parseMoney(r[map.debit] || '') || 0, cr = FE.parseMoney(r[map.credit] || '') || 0; if (dr || cr) signed = cr - Math.abs(dr); }
      const desc = String(r[map.desc] || '').slice(0, 200);
      if (!date || signed === null || signed === 0) { errors.push({ line: i + 1, reason: !date ? 'Unreadable date' : 'Unreadable or zero amount', raw: r.join(' | ').slice(0, 120) }); return; }
      const h = importHash(date, signed, desc, map.accountId);
      const dup = existing.has(h) || seen.has(h); seen.add(h);
      out.push({ line: i + 1, date, amount: Math.abs(signed), direction: signed < 0 ? 'out' : 'in', description: desc, hash: h, duplicate: dup });
    });
    return { rows: out, errors };
  }

  // ------------------------------------------------------------ SHA-256 (pure JS; works offline and in Node)
  function sha256(str) {
    const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    const bytes = utf8(str); const l = bytes.length; const withPad = ((l + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(withPad); m.set(bytes); m[l] = 0x80;
    const bits = l * 8; const dv = new DataView(m.buffer);
    dv.setUint32(withPad - 4, bits >>> 0); dv.setUint32(withPad - 8, Math.floor(bits / 0x100000000));
    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a, h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64); const r = (x, n) => (x >>> n) | (x << (32 - n));
    for (let off = 0; off < withPad; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
      for (let i = 16; i < 64; i++) { const s0 = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3); const s1 = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0; }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = r(e, 6) ^ r(e, 11) ^ r(e, 25); const ch = (e & f) ^ (~e & g); const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = r(a, 2) ^ r(a, 13) ^ r(a, 22); const mj = (a & b) ^ (a & c) ^ (b & c); const t2 = (S0 + mj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7].map(x => x.toString(16).padStart(8, '0')).join('');
  }
  function utf8(s) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
    const out = []; for (let i = 0; i < s.length; i++) { let c = s.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | c >> 6, 128 | c & 63); else out.push(224 | c >> 12, 128 | c >> 6 & 63, 128 | c & 63); } return new Uint8Array(out);
  }
  function canonical(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
    return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  }

  // ------------------------------------------------------------ backup & restore
  const BACKUP_FORMAT = 'mauritius-personal-finance-backup';
  function makeBackup(state) {
    const data = JSON.parse(JSON.stringify(state));
    return { format: BACKUP_FORMAT, schemaVersion: FE.SCHEMA_VERSION, appVersion: FE.APP_VERSION, exportedAt: new Date().toISOString(), counts: { transactions: data.transactions.length, accounts: data.accounts.length, obligations: data.obligations.length }, checksum: sha256(canonical(data)), data };
  }
  const MIGRATIONS = { /* 1: state => state  — add future schema upgrades here, keyed by the version they upgrade FROM */ };
  // Additive defaults for features introduced after a state was first saved (no schema change needed).
  function ensureDefaults(s) {
    s.settings = s.settings || {};
    if (!s.settings.checkin) s.settings.checkin = { daily: true, confirmDue: true, routines: [{ id: 'rt_groceries', dow: 6, categoryId: 'food', question: 'Did you do the groceries today?', label: 'Weekly groceries', enabled: true }] };
    if (!s.checkins) s.checkins = {};
    return s;
  }
  function migrate(state) {
    let v = state.schemaVersion || 1; const log = [];
    while (v < FE.SCHEMA_VERSION) { const fn = MIGRATIONS[v]; if (!fn) throw new Error('No migration from schema ' + v); state = fn(state); v++; state.schemaVersion = v; log.push('Upgraded to schema ' + v); }
    return { state, log };
  }
  function validateState(s) {
    const errors = []; const isInt = x => Number.isInteger(x);
    const req = ['meta', 'settings', 'accounts', 'categories', 'transactions', 'schedules', 'obligations', 'cards', 'loans', 'funds', 'investments', 'salaryHistory', 'incomeEvents'];
    for (const k of req) if (s[k] === undefined) errors.push('Missing section: ' + k);
    if (errors.length) return errors;
    const ids = new Set(); const accIds = new Set(s.accounts.map(a => a.id)); const cardIds = new Set(s.cards.map(c => c.id)); const fundIds = new Set(s.funds.map(f => f.id));
    s.accounts.forEach(a => { if (!isInt(a.openingBalance)) errors.push('Account ' + a.name + ': opening balance is not in cents'); });
    s.transactions.forEach((t, i) => {
      if (!t.id || ids.has(t.id)) errors.push('Transaction ' + (i + 1) + ': missing or duplicate id'); ids.add(t.id);
      if (!FE.isValidDate(t.date)) errors.push('Transaction ' + t.id + ': invalid date');
      if (!isInt(t.amount) || t.amount <= 0) errors.push('Transaction ' + t.id + ': invalid amount');
      if (!FE.TX_TYPES[t.type]) errors.push('Transaction ' + t.id + ': unknown type');
      if (t.accountId && !accIds.has(t.accountId)) errors.push('Transaction ' + t.id + ': unknown account');
      if (t.toAccountId && !accIds.has(t.toAccountId)) errors.push('Transaction ' + t.id + ': unknown destination account');
      if (t.cardId && !cardIds.has(t.cardId)) errors.push('Transaction ' + t.id + ': unknown card');
      if (t.fundId && !fundIds.has(t.fundId)) errors.push('Transaction ' + t.id + ': unknown fund');
    });
    const oIds = new Set(); s.obligations.forEach(o => { if (oIds.has(o.id)) errors.push('Duplicate obligation ' + o.id); oIds.add(o.id); });
    return errors.slice(0, 50);
  }
  function validateBackup(obj) {
    const errors = [], warnings = [];
    if (!obj || typeof obj !== 'object') return { ok: false, errors: ['The file is not a valid backup (not JSON).'], warnings };
    if (obj.format !== BACKUP_FORMAT) return { ok: false, errors: ['This file is not a backup from this application.'], warnings };
    if (!obj.data) return { ok: false, errors: ['Backup contains no data.'], warnings };
    if (obj.schemaVersion > FE.SCHEMA_VERSION) return { ok: false, errors: ['Backup was made by a newer version of the application (schema ' + obj.schemaVersion + '). Update the application first.'], warnings };
    const sum = sha256(canonical(obj.data));
    if (sum !== obj.checksum) errors.push('Checksum mismatch — the file has been altered or corrupted.');
    let state = obj.data, log = [];
    try { const m = migrate(state); state = ensureDefaults(m.state); log = m.log; } catch (e) { errors.push(e.message); }
    errors.push(...validateState(state));
    if (obj.counts && state.transactions && obj.counts.transactions !== state.transactions.length) errors.push('Transaction count does not match the backup header.');
    if (state.meta && state.meta.dataset === 'test') warnings.push('This backup is marked as TEST data.');
    return { ok: errors.length === 0, errors, warnings, state, log, summary: obj.counts, exportedAt: obj.exportedAt };
  }

  // ------------------------------------------------------------ audit
  function audit(state, action, entity, id, summary, before, after) {
    state.audit.push({ at: new Date().toISOString(), action, entity, id, summary, before: before ? JSON.parse(JSON.stringify(before)) : undefined, after: after ? JSON.parse(JSON.stringify(after)) : undefined });
    if (state.audit.length > 5000) state.audit.splice(0, state.audit.length - 5000);
  }

  Object.assign(FE, { recommendations, alerts, decemberRecovery, periodReport, weeklyReport, csvCell, toCSV, transactionsCSV, parseCSV, parseImportDate, importHash, buildImport, sha256, canonical, BACKUP_FORMAT, makeBackup, migrate, ensureDefaults, validateState, validateBackup, audit });
  return FE;
});
