/* Ledger: transactions, balances, obligations, income expectations, funds, validation. Extends FE. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else factory(root.FE);
})(typeof self !== 'undefined' ? self : this, function (FE) {
  'use strict';
  const { divRound, addDays, ymOf, ymAdd, lastDayOf, dayOf, salaryDate, holidayMap, firstWorkingDay, spread, diffDays } = FE;

  // ------------------------------------------------------------ transaction effects
  // Returns the economic effects of one transaction. This single function is the source of truth
  // for every balance, report and forecast, which is what prevents double counting.
  function txEffects(tx) {
    const e = { cash: [], card: null, loan: null, fund: null, spend: 0, income: 0, investment: 0, categoryId: tx.categoryId || null };
    const a = tx.amount;
    const cash = (acc, d) => { if (acc && !tx.inOpeningBalance) e.cash.push({ accountId: acc, delta: d }); };
    switch (tx.type) {
      case 'income': cash(tx.accountId, a); e.income = a; break;
      case 'expense': case 'insurance': cash(tx.accountId, -a); e.spend = a; break;
      case 'bank_charge': case 'interest':
        if (tx.cardId) e.card = { cardId: tx.cardId, delta: a }; else cash(tx.accountId, -a);
        e.spend = a; if (!e.categoryId) e.categoryId = 'interest_fees'; break;
      case 'cc_purchase': e.card = { cardId: tx.cardId, delta: a }; e.spend = a; break;
      case 'cc_repayment': cash(tx.accountId, -a); e.card = { cardId: tx.cardId, delta: -a }; break;
      case 'refund':
        if (tx.cardId) e.card = { cardId: tx.cardId, delta: -a }; else cash(tx.accountId, a);
        e.spend = -a; break;
      case 'loan_repayment': cash(tx.accountId, -a); e.loan = { loanId: tx.loanId, delta: -(tx.principalPart != null ? tx.principalPart : a) }; break;
      case 'debt_settlement':
        cash(tx.accountId, -a);
        if (tx.cardId) e.card = { cardId: tx.cardId, delta: -a };
        if (tx.loanId) e.loan = { loanId: tx.loanId, delta: -a, settlement: true };
        break;
      case 'investment': cash(tx.accountId, -a); e.investment = a; break;
      case 'transfer': cash(tx.accountId, -a); cash(tx.toAccountId, a); break;
      case 'reserve_alloc': e.fund = { fundId: tx.fundId, alloc: a }; break;
      case 'reserve_release': e.fund = { fundId: tx.fundId, alloc: -a }; break;
      case 'adjustment': cash(tx.accountId, tx.direction === 'decrease' ? -a : a); break;
      default: break;
    }
    if (tx.fundId && e.spend > 0 && tx.type !== 'reserve_alloc' && tx.type !== 'reserve_release') e.fund = { fundId: tx.fundId, spent: e.spend };
    if (tx.fundId && tx.type === 'refund') e.fund = { fundId: tx.fundId, spent: -a };
    return e;
  }

  function balances(state, asOf) {
    const by = {}; let total = 0;
    for (const a of state.accounts) { by[a.id] = (a.openingDate <= asOf) ? a.openingBalance : 0; }
    for (const tx of state.transactions) {
      if (tx.date > asOf) continue;
      for (const c of txEffects(tx).cash) { if (by[c.accountId] === undefined) by[c.accountId] = 0; by[c.accountId] += c.delta; }
    }
    for (const k in by) { const acc = state.accounts.find(a => a.id === k); if (!acc || !acc.archived || by[k] !== 0) total += by[k]; }
    return { byAccount: by, total };
  }
  function cardBalance(state, cardId, asOf) {
    const card = state.cards.find(c => c.id === cardId); if (!card) return 0;
    let b = card.openingBalance || 0;
    for (const tx of state.transactions) {
      if (tx.date > asOf) continue; const e = txEffects(tx);
      if (e.card && e.card.cardId === cardId) b += e.card.delta;
    }
    return b;
  }
  function totalCardDebt(state, asOf) { return state.cards.reduce((s, c) => s + Math.max(0, cardBalance(state, c.id, asOf)), 0); }

  function fundStatus(state, fundId, asOf, from) {
    let allocated = 0, spent = 0;
    for (const tx of state.transactions) {
      if (tx.date > asOf || (from && tx.date < from)) continue; const e = txEffects(tx);
      if (!e.fund || e.fund.fundId !== fundId) continue;
      if (e.fund.alloc) allocated += e.fund.alloc;
      if (e.fund.spent) spent += e.fund.spent;
    }
    return { allocated, spent, available: allocated - spent };
  }
  function fundContribution(fund, ym) { // planned contribution for a payroll month
    const c = fund.contribution || { mode: 'none' };
    if (c.mode === 'none' || !c.fromMonth || ym < c.fromMonth || (c.toMonth && ym > c.toMonth)) return 0;
    if (c.mode === 'monthly') return c.amount || 0;
    if (c.mode === 'annual') { const m = Number(ym.slice(5)); return spread(c.amount || 0, 12)[m - 1]; }
    return 0;
  }

  function sumSpend(state, from, to, filter) { // expenditure by category in [from,to]
    const by = {}; let total = 0;
    for (const tx of state.transactions) {
      if (tx.date < from || tx.date > to) continue; const e = txEffects(tx);
      if (!e.spend) continue; if (filter && !filter(tx, e)) continue;
      const c = e.categoryId || 'uncategorised'; by[c] = (by[c] || 0) + e.spend; total += e.spend;
    }
    return { by, total };
  }
  function sumIncome(state, from, to) {
    const by = {}; let total = 0;
    for (const tx of state.transactions) {
      if (tx.date < from || tx.date > to || tx.type !== 'income' || tx.inOpeningBalance) continue;
      const k = tx.incomeKind || 'other'; by[k] = (by[k] || 0) + tx.amount; total += tx.amount;
    }
    return { by, total };
  }

  // ------------------------------------------------------------ categories & budgets
  function activeCategories(state) { return state.categories.filter(c => !c.archived); }
  function categoryById(state, id) { return state.categories.find(c => c.id === id); }
  function topCategoryId(state, id) { let c = categoryById(state, id); let guard = 0; while (c && c.parentId && guard++ < 10) c = categoryById(state, c.parentId); return c ? c.id : id; }
  function budgetOf(state, catId, overrides) {
    if (overrides && overrides[catId] !== undefined) return overrides[catId];
    const c = categoryById(state, catId); if (!c) return 0;
    const subs = state.categories.filter(x => x.parentId === catId && !x.archived);
    return (c.monthlyBudget || 0) + subs.reduce((s, x) => s + (x.monthlyBudget || 0), 0);
  }
  function scheduledCategoryIds(state) { return new Set(state.schedules.filter(s => s.active && s.categoryId).map(s => s.categoryId)); }
  function variableCategories(state) { return activeCategories(state).filter(c => !c.parentId && c.kind === 'variable'); }
  function householdBudgetTotal(state, overrides) { return activeCategories(state).filter(c => !c.parentId && (c.kind === 'variable' || c.kind === 'fixed')).reduce((s, c) => s + budgetOf(state, c.id, overrides), 0); }

  // ------------------------------------------------------------ obligations (bills & deductions)
  function dueDateFor(state, sch, ym) {
    const H = holidayMap(state);
    if (sch.rule === 'first-working') return firstWorkingDay(ym, H);
    if (sch.rule === 'month-end') return lastDayOf(ym);
    if (sch.rule === 'day') return dayOf(ym, sch.day || 1);
    return lastDayOf(ym);
  }
  function makeObligation(state, sch, ym) {
    return {
      id: sch.id + ':' + ym, scheduleId: sch.id, period: ym, name: sch.name, dueDate: dueDateFor(state, sch, ym),
      amount: sch.amount, amountMode: sch.type === 'cc_repayment' ? 'card-capped' : 'fixed', cardId: sch.cardId || null,
      type: sch.type, categoryId: sch.categoryId || null, accountId: sch.accountId, investmentId: sch.investmentId || null,
      fundId: sch.fundId || null, status: 'open', kind: sch.kind, important: !!sch.important, estimatedAmount: !!sch.estimatedAmount
    };
  }
  // Idempotent: keyed by schedule + month, so re-running never creates duplicates.
  function ensureObligations(state, untilDate) {
    const have = new Set(state.obligations.map(o => o.id)); let added = 0;
    const untilYm = ymOf(untilDate);
    for (const sch of state.schedules) {
      if (!sch.active) continue;
      let ym = sch.startMonth || ymOf(state.meta.openingDate);
      for (let guard = 0; ym <= untilYm && guard < 240; guard++, ym = ymAdd(ym, 1)) {
        if (sch.endMonth && ym > sch.endMonth) break;
        const id = sch.id + ':' + ym;
        if (have.has(id)) continue;
        state.obligations.push(makeObligation(state, sch, ym)); have.add(id); added++;
      }
    }
    return added;
  }
  function virtualObligations(state, fromYm, toYm) { // future instances not yet stored (forecast only)
    const have = new Set(state.obligations.map(o => o.id)); const out = [];
    for (const sch of state.schedules) {
      if (!sch.active) continue;
      let ym = FE.maxDate(sch.startMonth || fromYm, fromYm);
      for (let g = 0; ym <= toYm && g < 240; g++, ym = ymAdd(ym, 1)) {
        if (sch.endMonth && ym > sch.endMonth) break;
        if (!have.has(sch.id + ':' + ym)) out.push(makeObligation(state, sch, ym));
      }
    }
    return out;
  }
  function obligationPaid(state, oblId) {
    let paid = 0; const txs = [];
    for (const tx of state.transactions) if (tx.obligationId === oblId) { paid += tx.amount; txs.push(tx); }
    return { paid, txs };
  }
  function obligationStatus(state, o, today) {
    const { paid, txs } = obligationPaid(state, o.id);
    let amount = o.amount; let outstanding;
    if (o.amountMode === 'card-balance') {
      const bal = Math.max(0, cardBalance(state, o.cardId, today));
      amount = bal + paid; outstanding = bal;
    } else if (o.amountMode === 'card-capped') {
      const bal = Math.max(0, cardBalance(state, o.cardId, today));
      outstanding = bal === 0 ? 0 : (amount == null ? null : Math.max(0, Math.min(amount - paid, bal)));
    } else outstanding = amount == null ? null : Math.max(0, amount - paid);
    let status;
    if (o.status === 'cancelled') status = 'cancelled';
    else if (outstanding === 0 && paid === 0 && o.amountMode !== 'fixed') status = 'nil';
    else if (outstanding === 0 && (paid > 0 || amount === 0)) status = 'paid';
    else if (o.status === 'failed') status = 'failed';
    else if (paid > 0) status = 'partial';
    else if (o.dueDate < today) status = 'overdue';
    else if (o.dueDate === today) status = 'due-today';
    else status = 'upcoming';
    if (status === 'cancelled') outstanding = 0;
    const lastPaid = txs.length ? txs.map(t => t.date).sort().slice(-1)[0] : null;
    return { status, paid, amount, outstanding, txs, lastPaid, unknownAmount: outstanding === null };
  }
  function openObligations(state, today, until) {
    const out = [];
    for (const o of state.obligations) {
      if (until && o.dueDate > until) continue;
      const st = obligationStatus(state, o, today);
      if (st.status === 'paid' || st.status === 'cancelled' || st.status === 'nil') continue;
      out.push(Object.assign({}, o, st));
    }
    return out.sort((a, b) => a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0);
  }

  // ------------------------------------------------------------ salary & income expectations
  function salaryEntryFor(state, ym) {
    let best = null;
    for (const e of state.salaryHistory) if (e.effectiveMonth <= ym && (!best || e.effectiveMonth > best.effectiveMonth || (e.effectiveMonth === best.effectiveMonth && e.status === 'confirmed'))) best = e;
    return best;
  }
  function maReleaseMonth(state, loanOverride) {
    const ma = loanOverride || state.loans.find(l => l.id === 'ma');
    if (!ma || !ma.settlement) return null;
    return ma.settlement.deductionStopsMonth || ymAdd(FE.firstPayrollMonthAfter(state, ma.settlement.date), state.settings.maDeductionLag || 0);
  }
  // Expected net salary for a payroll month. Historical receipts are never recomputed: only events
  // not yet received use this. Scenario fields are optional overrides used by the simulator.
  function expectedNetSalary(state, ym, sc) {
    sc = sc || {};
    const e = salaryEntryFor(state, ym); if (!e) return { amount: 0, status: 'unknown', entry: null };
    let amount = e.net; let status = e.status;
    if (sc.netSalary != null && ym >= (sc.netSalaryFrom || '0000-00')) { amount = sc.netSalary; status = 'scenario'; }
    if (sc.salaryDelta) amount += sc.salaryDelta;
    for (const inc of (sc.includeIncrements ? (state.salaryScenarioIncrements || []) : []).concat(sc.increments || [])) if (inc.active !== false && ym >= inc.fromMonth) amount += inc.netDelta || 0;
    if (sc.incomeReductionPct) amount = amount - divRound(amount * sc.incomeReductionPct, 100);
    const ma = state.loans.find(l => l.id === 'ma');
    const rel = sc.maReleaseMonth !== undefined ? sc.maReleaseMonth : maReleaseMonth(state);
    if (rel && ym >= rel && e.includesMutualAid !== false && ma) amount += ma.instalment;
    const ev = state.loans.find(l => l.id === 'ev');
    if (ev && ev.releaseInProjections && ev.completionDate && ym > ymOf(ev.completionDate)) amount += (ev.principalInstalment || 0) + (ev.interestInstalment || 0);
    return { amount, status, entry: e };
  }
  function bonusFor(state, year) {
    const b = state.bonuses.find(x => x.year === year);
    if (b) return b;
    const known = state.bonuses.slice().sort((a, b2) => a.year - b2.year).pop();
    return known ? { year, expected: known.expected, expectedDate: null, note: 'Assumed equal to ' + known.year + ' (no increase assumed)', assumed: true } : null;
  }
  function boardFeeDate(state, ym) {
    const d = state.settings.boardFeeDay;
    if (d === 'month-end' || !d) return lastDayOf(ym);
    return dayOf(ym, Number(d));
  }
  // Expected income events for months [fromYm, toYm]; received ones are marked.
  function incomeExpectations(state, fromYm, toYm, sc) {
    sc = sc || {}; const out = [];
    for (let ym = fromYm, g = 0; ym <= toYm && g < 240; ym = ymAdd(ym, 1), g++) {
      const sd = salaryDate(state, ym); const sal = expectedNetSalary(state, ym, sc);
      const kS = 'salary:' + ym; const evS = state.incomeEvents[kS] || {};
      out.push({ key: kS, kind: 'salary', ym, date: evS.expectedDate || sd.date, dateSource: sd.source, amount: evS.expectedAmount != null ? evS.expectedAmount : sal.amount, estimated: sal.status !== 'confirmed', status: evS.status || 'expected', ev: evS, label: 'Net salary — ' + FE.fmtYm(ym) });
      const kB = 'board:' + ym; const evB = state.incomeEvents[kB] || {};
      let bAmt = evB.expectedAmount != null ? evB.expectedAmount : (sc.boardFees != null ? sc.boardFees : state.settings.boardFeesExpected);
      let bDate = evB.expectedDate || boardFeeDate(state, ym);
      if (sc.boardDelayMonths) bDate = lastDayOf(ymAdd(ym, sc.boardDelayMonths));
      if (sc.boardStopFrom && ym >= sc.boardStopFrom) bAmt = 0;
      if (bAmt > 0 || evB.status) out.push({ key: kB, kind: 'board', ym, date: bDate, amount: bAmt, estimated: true, status: evB.status || 'expected', ev: evB, label: 'Board fees — ' + FE.fmtYm(ym) });
      if (ym.slice(5) === '12') {
        const y = Number(ym.slice(0, 4)); const b = bonusFor(state, y); const kX = 'bonus:' + y; const evX = state.incomeEvents[kX] || {};
        if (b) {
          let amt = sc.bonusOverride != null ? sc.bonusOverride : b.expected;
          out.push({ key: kX, kind: 'bonus', ym, date: evX.expectedDate || b.expectedDate || sd.date, amount: amt, estimated: true, status: evX.status || 'expected', ev: evX, label: 'End-of-year bonus ' + y, assumed: !!b.assumed });
        }
      }
    }
    return out;
  }
  function incomeEventState(ev, today) {
    if (ev.status === 'received' || ev.status === 'in-opening') return ev.status;
    if (ev.status === 'cancelled') return 'cancelled';
    if (ev.date < today) return 'delayed';
    return 'expected';
  }

  // ------------------------------------------------------------ monthly budget summary (calendar month view)
  function monthlyBudgetSummary(state, ym, sc) {
    sc = sc || {}; const ov = sc.budgetOverrides || {};
    const salary = expectedNetSalary(state, ym, sc);
    const board = sc.boardFees != null ? sc.boardFees : state.settings.boardFeesExpected;
    const household = householdBudgetTotal(state, ov);
    const caF = state.funds.find(f => f.id === 'car_annual') || {};
    const carAnnual = sc.carAnnual != null && caF.contribution && ym >= caF.contribution.fromMonth ? spread(sc.carAnnual, 12)[Number(ym.slice(5)) - 1] : fundContribution(caF, ym);
    const contFund = state.funds.find(f => f.id === 'contingency');
    const contingency = sc.contingency === false ? 0 : (sc.contingencyAmount != null && ym >= ((contFund && contFund.contribution.fromMonth) || ym) ? sc.contingencyAmount : fundContribution(contFund || {}, ym));
    const inv = state.schedules.filter(s => s.active && s.type === 'investment' && (!s.startMonth || s.startMonth <= ym) && (!s.endMonth || s.endMonth >= ym))
      .map(s => ({ name: s.name, amount: (sc.investmentOverrides && sc.investmentOverrides[s.id] != null) ? sc.investmentOverrides[s.id] : s.amount }));
    const invTotal = inv.reduce((a, b) => a + b.amount, 0);
    const income = salary.amount + board;
    const commitments = household + carAnnual + invTotal + contingency;
    return { ym, salary: salary.amount, salaryStatus: salary.status, board, income, household, carAnnual, investments: inv, invTotal, contingency, commitments, savings: income - commitments };
  }
  function savingsTargetFor(state, ym) {
    let best = null; for (const t of state.settings.savingsTargets || []) if (t.fromMonth <= ym && (!best || t.fromMonth > best.fromMonth)) best = t;
    return best ? best.amount : 0;
  }

  // ------------------------------------------------------------ validation
  function validateTx(state, tx, opts) {
    opts = opts || {}; const errors = []; const warnings = [];
    if (!FE.isValidDate(tx.date)) errors.push('A valid date is required.');
    if (!FE.TX_TYPES[tx.type]) errors.push('Choose a transaction type.');
    if (!Number.isInteger(tx.amount) || tx.amount <= 0) errors.push('Amount must be greater than zero (two decimal places at most).');
    else if (tx.amount > FE.MAX_AMOUNT) errors.push('Amount exceeds the Rs 100,000,000 safety limit — check for a typing error.');
    const accOk = id => state.accounts.some(a => a.id === id);
    const needsAcc = ['income', 'expense', 'insurance', 'cc_repayment', 'loan_repayment', 'debt_settlement', 'investment', 'transfer', 'adjustment'].includes(tx.type) || (['refund', 'interest', 'bank_charge'].includes(tx.type) && !tx.cardId);
    if (needsAcc && !accOk(tx.accountId)) errors.push('Choose the bank account.');
    if (tx.type === 'transfer') { if (!accOk(tx.toAccountId)) errors.push('Choose the destination account.'); else if (tx.toAccountId === tx.accountId) errors.push('Source and destination accounts must differ.'); }
    if (['cc_purchase', 'cc_repayment'].includes(tx.type) && !state.cards.some(c => c.id === tx.cardId)) errors.push('Choose the credit card.');
    if (tx.type === 'debt_settlement' && !tx.cardId && !tx.loanId) errors.push('Choose the debt being settled.');
    if (['reserve_alloc', 'reserve_release'].includes(tx.type) && !state.funds.some(f => f.id === tx.fundId)) errors.push('Choose the fund.');
    if (tx.type === 'adjustment' && !(tx.notes && tx.notes.trim().length >= 3)) errors.push('A balance adjustment needs an explanation.');
    if (FE.EXPENDITURE_TYPES.includes(tx.type) && tx.categoryId && !state.categories.some(c => c.id === tx.categoryId)) errors.push('Unknown category.');
    if (tx.type === 'reserve_release' && !errors.length) {
      const fs = fundStatus(state, tx.fundId, '9999-12-31'); const prev = tx.id ? state.transactions.find(t => t.id === tx.id) : null;
      const avail = fs.available + (prev && prev.type === 'reserve_release' && prev.fundId === tx.fundId ? prev.amount : 0);
      if (tx.amount > avail) errors.push('You cannot release more than the fund holds (' + FE.fmtMoney(avail) + ').');
    }
    if (tx.obligationId) {
      const o = state.obligations.find(x => x.id === tx.obligationId);
      if (!o) errors.push('Linked payment obligation not found.');
      else if (o.amountMode === 'fixed' && o.amount != null) {
        const others = state.transactions.filter(t => t.obligationId === o.id && t.id !== tx.id).reduce((s, t) => s + t.amount, 0);
        if (others >= o.amount) errors.push('This obligation is already fully paid — a second payment would satisfy it twice.');
        else if (others + (tx.amount || 0) > o.amount && !opts.allowOverpay) errors.push('Payment exceeds the amount outstanding on this obligation (' + FE.fmtMoney(o.amount - others) + ').');
      } else if ((o.amountMode === 'card-balance' || o.amountMode === 'card-capped') && o.cardId) {
        const prev = tx.id ? state.transactions.find(t => t.id === tx.id) : null;
        const bal = cardBalance(state, o.cardId, '9999-12-31') + (prev && prev.cardId === o.cardId ? prev.amount : 0);
        if (bal <= 0) errors.push('This card has no outstanding balance — the payment would satisfy the obligation twice.');
        else if (tx.amount > bal && !opts.allowOverpay) errors.push('Payment exceeds the card balance (' + FE.fmtMoney(bal) + ').');
      }
    }
    if (!errors.length && !opts.skipDuplicateCheck) {
      const dup = state.transactions.find(t => t.id !== tx.id && t.date === tx.date && t.amount === tx.amount && t.type === tx.type && (t.accountId || '') === (tx.accountId || '') && (t.description || '').trim().toLowerCase() === (tx.description || '').trim().toLowerCase());
      if (dup) warnings.push('A transaction with the same date, amount, type, account and description already exists.');
    }
    return { errors, warnings };
  }

  Object.assign(FE, {
    txEffects, balances, cardBalance, totalCardDebt, fundStatus, fundContribution, sumSpend, sumIncome,
    activeCategories, categoryById, topCategoryId, budgetOf, scheduledCategoryIds, variableCategories, householdBudgetTotal,
    dueDateFor, ensureObligations, virtualObligations, obligationPaid, obligationStatus, openObligations,
    salaryEntryFor, maReleaseMonth, expectedNetSalary, bonusFor, boardFeeDate, incomeExpectations, incomeEventState,
    monthlyBudgetSummary, savingsTargetFor, validateTx
  });
  return FE;
});
