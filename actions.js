/* Actions: the only functions that change state. Each validates, mutates and writes an audit entry. Extends FE. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./reports.js'));
  else factory(root.FE);
})(typeof self !== 'undefined' ? self : this, function (FE) {
  'use strict';
  const TX_FIELDS = ['id', 'date', 'time', 'amount', 'type', 'accountId', 'toAccountId', 'cardId', 'loanId', 'fundId', 'investmentId', 'categoryId', 'obligationId', 'incomeKind', 'incomeKey', 'description', 'merchant', 'method', 'recurrence', 'notes', 'direction', 'principalPart', 'inOpeningBalance', 'importHash', 'createdAt', 'updatedAt'];
  function clean(tx) { const o = {}; for (const k of TX_FIELDS) if (tx[k] !== undefined && tx[k] !== '' && tx[k] !== null) o[k] = tx[k]; return o; }
  function fail(errors) { const e = new Error(errors.join(' ')); e.errors = errors; throw e; }

  function addTransaction(state, input, opts) {
    opts = opts || {};
    const tx = clean(Object.assign({}, input)); tx.id = tx.id || FE.uid('tx');
    if (!FE.EXPENDITURE_TYPES.includes(tx.type) && tx.type !== 'income') delete tx.categoryId;
    if (FE.EXPENDITURE_TYPES.includes(tx.type) && !tx.categoryId) tx.categoryId = tx.type === 'interest' || tx.type === 'bank_charge' ? 'interest_fees' : 'uncategorised';
    const v = FE.validateTx(state, tx, opts); if (v.errors.length) fail(v.errors);
    if (v.warnings.length && !opts.allowDuplicate) { const e = new Error(v.warnings.join(' ')); e.warnings = v.warnings; e.duplicate = true; throw e; }
    tx.createdAt = new Date().toISOString(); tx.updatedAt = tx.createdAt;
    state.transactions.push(tx);
    FE.audit(state, 'create', 'transaction', tx.id, FE.TX_TYPES[tx.type] + ' ' + FE.fmtMoney(tx.amount) + ' on ' + tx.date, null, tx);
    return tx;
  }
  function updateTransaction(state, id, changes, opts) {
    const i = state.transactions.findIndex(t => t.id === id); if (i < 0) fail(['Transaction not found.']);
    const before = state.transactions[i];
    const tx = clean(Object.assign({}, before, changes)); tx.id = id; tx.createdAt = before.createdAt;
    if (!FE.EXPENDITURE_TYPES.includes(tx.type) && tx.type !== 'income') delete tx.categoryId;
    const v = FE.validateTx(state, tx, Object.assign({ skipDuplicateCheck: true }, opts)); if (v.errors.length) fail(v.errors);
    tx.updatedAt = new Date().toISOString(); state.transactions[i] = tx;
    if (before.incomeKey && before.incomeKey !== tx.incomeKey) syncIncome(state, before.incomeKey);
    if (tx.incomeKey) syncIncome(state, tx.incomeKey);
    FE.audit(state, 'update', 'transaction', id, 'Edited ' + FE.TX_TYPES[tx.type] + ' ' + FE.fmtMoney(tx.amount), before, tx);
    return tx;
  }
  function deleteTransaction(state, id) {
    const i = state.transactions.findIndex(t => t.id === id); if (i < 0) fail(['Transaction not found.']);
    const [tx] = state.transactions.splice(i, 1);
    if (tx.incomeKey) syncIncome(state, tx.incomeKey);
    if (tx.loanId && tx.type === 'debt_settlement') { const l = FE.loanById(state, tx.loanId); if (l && l.settlement && l.settlement.txId === tx.id) l.settlement = null; }
    FE.audit(state, 'delete', 'transaction', id, 'Deleted ' + FE.TX_TYPES[tx.type] + ' ' + FE.fmtMoney(tx.amount) + ' on ' + tx.date, tx, null);
    return { tx, index: i };
  }
  function restoreTransaction(state, removed) {
    state.transactions.splice(Math.min(removed.index, state.transactions.length), 0, removed.tx);
    if (removed.tx.incomeKey) syncIncome(state, removed.tx.incomeKey);
    FE.audit(state, 'undo-delete', 'transaction', removed.tx.id, 'Restored deleted transaction', null, removed.tx);
  }
  function syncIncome(state, key) {
    const txs = state.transactions.filter(t => t.incomeKey === key);
    const ev = state.incomeEvents[key] || {};
    if (txs.length) { ev.status = 'received'; ev.receivedDate = txs.map(t => t.date).sort()[0]; ev.amountReceived = txs.reduce((s, t) => s + t.amount, 0); }
    else if (ev.status === 'received') { delete ev.status; delete ev.receivedDate; delete ev.amountReceived; }
    state.incomeEvents[key] = ev;
  }

  // Obligations
  function obligationTx(state, o, p) {
    const tx = { date: p.date, amount: p.amount, type: o.type, accountId: p.accountId || o.accountId, cardId: o.cardId, categoryId: o.categoryId, investmentId: o.investmentId, fundId: o.fundId, obligationId: o.id, description: o.name, recurrence: o.scheduleId ? 'recurring' : 'exceptional', inOpeningBalance: !!p.inOpeningBalance, notes: p.notes, method: p.method || (o.kind === 'auto' ? 'Automatic deduction' : 'Bank transfer') };
    if (o.type === 'cc_repayment' && !o.cardId) tx.type = 'expense';
    return tx;
  }
  function recordObligationPayment(state, oblId, p) {
    const o = state.obligations.find(x => x.id === oblId); if (!o) fail(['Obligation not found.']);
    if (o.status === 'cancelled') fail(['This obligation is cancelled. Reopen it first.']);
    const st = FE.obligationStatus(state, o, p.date);
    if (st.status === 'paid' || st.status === 'nil') fail(['This obligation is already satisfied — a second payment would count it twice.']);
    if (p.amount == null) p.amount = st.outstanding;
    if (!p.amount) fail(['Enter the amount paid.']);
    const tx = addTransaction(state, obligationTx(state, o, p), { allowDuplicate: true });
    if (o.status === 'failed') o.status = 'open';
    return tx;
  }
  function setObligationStatus(state, oblId, status, note) {
    const o = state.obligations.find(x => x.id === oblId); if (!o) fail(['Obligation not found.']);
    if (!['open', 'failed', 'cancelled'].includes(status)) fail(['Invalid status.']);
    if (status !== 'open' && FE.obligationPaid(state, oblId).paid > 0 && status === 'failed') fail(['A payment is already recorded; delete it first if the deduction was reversed.']);
    const before = Object.assign({}, o); o.status = status; if (note) o.note = note;
    FE.audit(state, 'status', 'obligation', o.id, o.name + ' marked ' + status, before, o);
  }
  function updateObligation(state, oblId, changes) {
    const o = state.obligations.find(x => x.id === oblId); if (!o) fail(['Obligation not found.']);
    const before = Object.assign({}, o);
    if (changes.amount !== undefined) { if (changes.amount !== null && (!Number.isInteger(changes.amount) || changes.amount < 0)) fail(['Invalid amount.']); o.amount = changes.amount; o.custom = true; }
    if (changes.dueDate) { if (!FE.isValidDate(changes.dueDate)) fail(['Invalid date.']); o.dueDate = changes.dueDate; o.custom = true; }
    if (changes.accountId) o.accountId = changes.accountId;
    if (changes.name) o.name = changes.name;
    FE.audit(state, 'update', 'obligation', o.id, 'Edited ' + o.name, before, o);
  }
  function addOneOffObligation(state, p) {
    if (!p.name || !FE.isValidDate(p.dueDate)) fail(['A name and valid due date are required.']);
    const o = { id: 'oneoff:' + FE.uid('o').slice(2), scheduleId: null, period: FE.ymOf(p.dueDate), name: p.name, dueDate: p.dueDate, amount: p.amount, amountMode: 'fixed', type: p.type || 'expense', categoryId: p.categoryId || 'exceptional', accountId: p.accountId || state.accounts[0].id, fundId: p.fundId || null, status: 'open', kind: 'manual', allowPartial: true, important: !!p.important };
    state.obligations.push(o); FE.audit(state, 'create', 'obligation', o.id, 'Added one-off payment ' + o.name, null, o); return o;
  }
  // Schedule edits apply to the rule and to future, unpaid, non-customised instances only — history is untouched.
  function updateSchedule(state, id, changes, today) {
    const s = state.schedules.find(x => x.id === id); if (!s) fail(['Schedule not found.']);
    const before = Object.assign({}, s); Object.assign(s, changes);
    for (const o of state.obligations) {
      if (o.scheduleId !== id || o.custom || o.dueDate < today) continue;
      const st = FE.obligationStatus(state, o, today); if (st.paid > 0 || o.status === 'cancelled') continue;
      o.amount = s.amount; o.accountId = s.accountId; o.name = s.name; o.dueDate = FE.dueDateFor(state, s, o.period);
    }
    FE.audit(state, 'update', 'schedule', id, 'Edited recurring rule ' + s.name, before, s);
  }
  function addSchedule(state, s) {
    s.id = s.id || FE.uid('sch'); s.active = s.active !== false; state.schedules.push(s);
    FE.audit(state, 'create', 'schedule', s.id, 'Added recurring payment ' + s.name, null, s); return s;
  }

  // Income
  function receiveIncome(state, key, p) {
    const ev = state.incomeEvents[key] || {};
    if (ev.status === 'received' || ev.status === 'in-opening') fail(['This income is already recorded.']);
    const kind = key.split(':')[0];
    const tx = addTransaction(state, { date: p.date, amount: p.amount, type: 'income', accountId: p.accountId, incomeKind: kind === 'board' ? 'board_fees' : kind, incomeKey: key, description: p.description || ({ salary: 'Net salary', board: 'Board fees', bonus: 'End-of-year bonus' }[kind] || 'Income') + ' ' + key.split(':')[1], recurrence: kind === 'bonus' ? 'exceptional' : 'recurring', notes: p.notes }, { allowDuplicate: true });
    syncIncome(state, key);
    if (kind === 'salary') { const ym = key.split(':')[1]; state.salaryDates[ym] = { date: p.date, confirmed: true, note: 'Confirmed on receipt' }; }
    return tx;
  }
  function setIncomeEvent(state, key, changes) {
    const ev = state.incomeEvents[key] || {}; const before = Object.assign({}, ev);
    Object.assign(ev, changes); state.incomeEvents[key] = ev;
    FE.audit(state, 'update', 'income', key, 'Updated expected income ' + key, before, ev);
  }

  // Funds
  function allocate(state, p) {
    return addTransaction(state, { date: p.date, amount: p.amount, type: p.release ? 'reserve_release' : 'reserve_alloc', fundId: p.fundId, description: (p.release ? 'Release from ' : 'Set aside for ') + (state.funds.find(f => f.id === p.fundId) || {}).name, notes: p.notes }, { allowDuplicate: true });
  }
  // Idempotent per cycle: creates the planned allocation for each provision fund once.
  function allocateCycleProvisions(state, cycleLabel, date) {
    const done = state.cycleProvisions[cycleLabel] || {}; const made = [];
    for (const f of state.funds) {
      if (done[f.id]) continue; const amt = FE.fundContribution(f, cycleLabel); if (!amt) continue;
      const tx = allocate(state, { fundId: f.id, amount: amt, date, notes: 'Provision for salary cycle ' + cycleLabel }); done[f.id] = tx.id; made.push(tx);
    }
    state.cycleProvisions[cycleLabel] = done; return made;
  }

  // Loans
  function addLoanUpdate(state, loanId, u) {
    const l = FE.loanById(state, loanId); if (!l) fail(['Loan not found.']);
    if (!FE.isValidDate(u.date) || !Number.isInteger(u.principal) || u.principal < 0) fail(['A valid date and principal are required.']);
    if (u.netpayoff != null && u.netpayoff < u.principal) fail(['Netpayoff cannot be below principal — check the figures.']);
    const rec = Object.assign({ id: FE.uid('lu'), confirmed: true }, u); l.updates.push(rec);
    FE.audit(state, 'create', 'loan-update', rec.id, l.name + ' balance update ' + FE.fmtMoney(u.principal) + ' on ' + u.date, null, rec); return rec;
  }
  function recordSettlement(state, loanId, p) {
    const l = FE.loanById(state, loanId); if (!l) fail(['Loan not found.']); if (l.settlement) fail(['This loan is already recorded as settled.']);
    if (!FE.isValidDate(p.date) || !Number.isInteger(p.amount) || p.amount <= 0) fail(['Settlement date and amount are required.']);
    if (p.deductionStopsMonth && !/^\d{4}-\d{2}$/.test(p.deductionStopsMonth)) fail(['Payroll month must be YYYY-MM.']);
    const tx = addTransaction(state, { date: p.date, amount: p.amount, type: 'debt_settlement', loanId, accountId: p.accountId, description: 'Full settlement — ' + l.name, recurrence: 'exceptional', notes: p.notes }, { allowDuplicate: true });
    l.settlement = { date: p.date, amount: p.amount, txId: tx.id, deductionStopsMonth: p.deductionStopsMonth || null, refundExpected: p.refundExpected || 0, confirmedStop: !!p.confirmedStop };
    FE.audit(state, 'settle', 'loan', loanId, l.name + ' settled for ' + FE.fmtMoney(p.amount), null, l.settlement);
    return tx;
  }

  // Salary
  function addSalaryEntry(state, e) {
    if (!/^\d{4}-\d{2}$/.test(e.effectiveMonth || '')) fail(['Effective month must be YYYY-MM.']);
    let net = e.net;
    if (e.earnings && e.deductions) {
      const g = Object.values(e.earnings).reduce((s, x) => s + x, 0), d = Object.values(e.deductions).reduce((s, x) => s + x, 0);
      if (net == null) net = g - d; else if (net !== g - d) fail(['Net salary does not equal gross minus deductions (' + FE.fmtMoney(g - d) + ').']);
    }
    if (!Number.isInteger(net) || net <= 0) fail(['A valid net salary is required.']);
    const rec = Object.assign({ id: FE.uid('sal'), status: 'confirmed', includesMutualAid: true }, e, { net });
    state.salaryHistory.push(rec); FE.audit(state, 'create', 'salary', rec.id, 'Salary record from ' + rec.effectiveMonth + ' (' + rec.status + ') ' + FE.fmtMoney(net), null, rec); return rec;
  }
  function payslipTotals(e) {
    if (!e.earnings || !e.deductions) return null;
    const g = Object.values(e.earnings).reduce((s, x) => s + x, 0), d = Object.values(e.deductions).reduce((s, x) => s + x, 0);
    return { gross: g, deductions: d, net: g - d, consistent: g - d === e.net };
  }

  // Reconciliation
  function reconcile(state, p) {
    const acc = state.accounts.find(a => a.id === p.accountId); if (!acc) fail(['Account not found.']);
    if (!FE.isValidDate(p.date) || !Number.isInteger(p.actual)) fail(['Date and actual balance are required.']);
    const recorded = FE.balances(state, p.date).byAccount[p.accountId] || 0;
    const prev = state.reconciliations.filter(r => r.accountId === p.accountId && r.date < p.date).sort((a, b) => a.date < b.date ? 1 : -1)[0];
    const from = prev ? FE.addDays(prev.date, 1) : acc.openingDate;
    let inc = 0, out = 0, tin = 0, tout = 0;
    for (const t of state.transactions) {
      if (t.date < from || t.date > p.date) continue;
      for (const c of FE.txEffects(t).cash) { if (c.accountId !== p.accountId) continue; if (t.type === 'transfer') { if (c.delta > 0) tin += c.delta; else tout -= c.delta; } else if (c.delta > 0) inc += c.delta; else out -= c.delta; }
    }
    const opening = prev ? prev.actual : acc.openingBalance;
    const rec = { id: FE.uid('rec'), accountId: p.accountId, date: p.date, opening, income: inc, payments: out, transfersIn: tin, transfersOut: tout, expected: recorded, actual: p.actual, difference: p.actual - recorded, resolved: p.actual === recorded, note: p.note || '' };
    state.reconciliations.push(rec);
    FE.audit(state, 'reconcile', 'account', p.accountId, acc.name + ' reconciled: difference ' + FE.fmtMoney(rec.difference), null, rec);
    return rec;
  }
  function resolveWithAdjustment(state, recId, note) {
    const r = state.reconciliations.find(x => x.id === recId); if (!r) fail(['Reconciliation not found.']);
    if (!r.difference) fail(['Nothing to adjust.']);
    if (!note || note.trim().length < 3) fail(['Explain the adjustment.']);
    const tx = addTransaction(state, { date: r.date, amount: Math.abs(r.difference), type: 'adjustment', direction: r.difference > 0 ? 'increase' : 'decrease', accountId: r.accountId, description: 'Reconciliation adjustment', notes: note }, { allowDuplicate: true });
    r.resolved = true; r.adjustmentTxId = tx.id; return tx;
  }

  Object.assign(FE, { addTransaction, updateTransaction, deleteTransaction, restoreTransaction, syncIncome, recordObligationPayment, setObligationStatus, updateObligation, addOneOffObligation, updateSchedule, addSchedule, receiveIncome, setIncomeEvent, allocate, allocateCycleProvisions, addLoanUpdate, recordSettlement, addSalaryEntry, payslipTotals, reconcile, resolveWithAdjustment });
  return FE;
});
