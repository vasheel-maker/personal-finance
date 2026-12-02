/* Planning: loans, daily cash-flow forecast, safe-to-spend, weekly budgets, settlement readiness, projections. Extends FE. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./ledger.js'));
  else factory(root.FE);
})(typeof self !== 'undefined' ? self : this, function (FE) {
  'use strict';
  const { divRound, addDays, diffDays, ymOf, ymAdd, lastDayOf, dayOf, daysInMonth, spread, salaryDate, cycleFor, maxDate, minDate } = FE;

  // ------------------------------------------------------------ Mutual Aid (reducing balance)
  function loanById(state, id) { return state.loans.find(l => l.id === id); }
  function monthlyInterest(p, ppm) { return divRound(p * ppm, 12000000); }
  function sortedUpdates(loan) { return (loan.updates || []).slice().sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0); }
  function latestUpdate(loan, asOf) { let u = null; for (const x of sortedUpdates(loan)) if (!asOf || x.date <= asOf) u = x; return u || sortedUpdates(loan)[0] || null; }
  function paymentDates(loan, after, until) {
    const out = []; let ym = ymOf(after);
    for (let g = 0; g < 700; g++, ym = ymAdd(ym, 1)) { const d = dayOf(ym, loan.paymentDay || 28); if (d > until) break; if (d > after) out.push(d); }
    return out;
  }
  function principalAt(loan, date) {
    if (loan.settlement && loan.settlement.date <= date) return { principal: 0, source: 'settled', update: null, paymentsApplied: 0, interestPaid: 0 };
    const u = latestUpdate(loan, date); if (!u) return null;
    const ppm = FE.parsePercent(loan.ratePct); let p = u.principal; let n = 0; let ip = 0;
    for (const d of paymentDates(loan, u.date, date)) {
      if (p <= 0) break;
      const i = monthlyInterest(p, ppm); const pr = Math.min(loan.instalment - i, p); p -= pr; n++; ip += i;
    }
    return { principal: p, source: n ? 'estimated' : 'confirmed', update: u, paymentsApplied: n, interestPaid: ip };
  }
  function schedule(loan, fromDate, maxRows) {
    const pa = principalAt(loan, fromDate); if (!pa) return [];
    const ppm = FE.parsePercent(loan.ratePct); let p = pa.principal; const rows = []; let ym = ymOf(fromDate);
    for (let g = 0; g < (maxRows || 600) && p > 0; g++, ym = ymAdd(ym, 1)) {
      const d = dayOf(ym, loan.paymentDay || 28); if (d <= fromDate) continue;
      const i = monthlyInterest(p, ppm); const pay = Math.min(loan.instalment, p + i); const pr = pay - i;
      rows.push({ date: d, opening: p, interest: i, principal: pr, payment: pay, closing: p - pr }); p -= pr;
    }
    return rows;
  }
  function premiumFor(loan, principal, u) {
    if (!u || u.netpayoff == null) return { amount: 0, basis: 'No Netpayoff on file' };
    const diff = u.netpayoff - u.principal;
    if (loan.premiumOverride != null) return { amount: loan.premiumOverride, basis: 'Your adjusted assumption' };
    if (loan.premiumMode === 'none') return { amount: 0, basis: 'Assumed no difference' };
    if (loan.premiumMode === 'proportional') return { amount: u.principal ? divRound(principal * diff, u.principal) : 0, basis: 'Difference scaled with principal (' + (diff / u.principal * 100).toFixed(2) + '%)' };
    return { amount: diff, basis: 'Difference on ' + FE.fmtDate(u.date) + ' held constant (unconfirmed reason)' };
  }
  function payoffAt(loan, date, sc) {
    if (loan.settlement && loan.settlement.date <= date) return { amount: 0, source: 'settled', principal: 0, premium: 0 };
    const pa = principalAt(loan, date); if (!pa) return null; const u = pa.update;
    if (u && u.netpayoff != null && (pa.paymentsApplied === 0 || (u.validUntil && date <= u.validUntil)))
      return { amount: u.netpayoff + ((sc && sc.netpayoffDelta) || 0), source: 'confirmed', principal: pa.principal, principalSource: pa.source, premium: u.netpayoff - u.principal, update: u };
    const prem = premiumFor(loan, pa.principal, u);
    return { amount: pa.principal + prem.amount + ((sc && sc.netpayoffDelta) || 0), source: 'estimated', principal: pa.principal, principalSource: pa.source, premium: prem.amount, premiumBasis: prem.basis, update: u };
  }
  function interestAvoided(loan, date) {
    const rows = schedule(loan, date); const gross = rows.reduce((s, r) => s + r.interest, 0);
    const po = payoffAt(loan, date); const prem = po ? po.amount - po.principal : 0;
    return { gross, premium: prem, net: gross - prem, remainingPayments: rows.length, lastPayment: rows.length ? rows[rows.length - 1].date : null };
  }
  function naturalReleaseMonth(state) {
    const ma = loanById(state, 'ma'); if (!ma) return null;
    const rows = schedule(ma, latestUpdate(ma).date); if (!rows.length) return null;
    return ymAdd(ymOf(rows[rows.length - 1].date), 1);
  }

  // ------------------------------------------------------------ EV loan consistency check
  function evAnalysis(state) {
    const ev = loanById(state, 'ev'); if (!ev) return null;
    const ppm = FE.parsePercent(ev.ratePct);
    const implied = ppm ? divRound(ev.interestInstalment * 12000000, ppm) : null;
    const stated = ev.approxOutstanding;
    const monthsStated = ev.principalInstalment ? Math.ceil(stated / ev.principalInstalment) : null;
    const monthsImplied = implied && ev.principalInstalment ? Math.ceil(implied / ev.principalInstalment) : null;
    const expectedInterest = ppm ? monthlyInterest(stated, ppm) : null;
    const gapPct = implied ? Math.round((stated - implied) / stated * 1000) / 10 : null;
    return { implied, stated, expectedInterest, monthsStated, monthsImplied, discrepancy: implied != null && Math.abs(stated - implied) > divRound(stated, 20), gapPct, total: ev.principalInstalment + ev.interestInstalment };
  }

  // ------------------------------------------------------------ daily cash-flow forecast
  // One engine for the look-ahead check, the simulator, settlement readiness and long-term projections,
  // so every view respects the timing of receipts and payments, not merely monthly totals.
  function forecast(state, o) {
    const from = o.from, to = o.to, sc = o.sc || {};
    const n = diffDays(from, to) + 1; if (n <= 0) return null;
    const idx = d => diffDays(from, d);
    const inflow = new Array(n).fill(0), events = [];
    const list = []; // dated items processed in order
    const ma = loanById(state, 'ma');
    const sc2 = Object.assign({}, sc);
    if (sc2.maReleaseMonth === undefined) {
      if (o.maSettleDate) sc2.maReleaseMonth = ymAdd(FE.firstPayrollMonthAfter(state, o.maSettleDate), state.settings.maDeductionLag || 0);
      else sc2.maReleaseMonth = FE.maReleaseMonth(state) || naturalReleaseMonth(state);
    }
    // income
    for (const inc of FE.incomeExpectations(state, ymOf(from), ymOf(to), sc2)) {
      const st = FE.incomeEventState(inc, from);
      if (st === 'received' || st === 'in-opening' || st === 'cancelled') continue;
      if (inc.kind === 'bonus' && !o.includeBonus) continue;
      if (inc.kind === 'board' && o.includeBoard === false) continue;
      if (inc.kind === 'salary' && o.includeSalary === false) continue;
      let d = inc.date; if (sc.salaryDelayDays && inc.kind === 'salary') d = addDays(d, sc.salaryDelayDays);
      if (d < from) d = addDays(from, 1);
      if (d > to || inc.amount <= 0) continue;
      list.push({ date: d, prio: 0, kind: inc.kind, label: inc.label + (st === 'delayed' ? ' (delayed — assumed tomorrow)' : ''), amount: inc.amount, estimated: true });
    }
    // obligations (stored + virtual future instances)
    const obls = [];
    for (const ob of state.obligations) {
      const st = FE.obligationStatus(state, ob, from);
      if (['paid', 'cancelled', 'nil'].includes(st.status)) continue;
      obls.push({ ob, outstanding: st.outstanding });
    }
    for (const ob of FE.virtualObligations(state, ymOf(from), ymOf(to))) obls.push({ ob, outstanding: ob.amount, virtual: true });
    for (const { ob, outstanding, virtual } of obls) {
      let d = maxDate(ob.dueDate, from); if (d > to) continue;
      let amt = outstanding;
      if (ob.type === 'investment' && sc.investmentOverrides && sc.investmentOverrides[ob.scheduleId] != null && ob.period >= (sc.investmentFrom || '0000')) amt = sc.investmentOverrides[ob.scheduleId];
      list.push({ date: d, prio: 1, kind: 'obligation', ob, amount: amt, label: ob.name, unknown: amt == null, virtual: !!virtual });
    }
    // fixed categories without a schedule or fund: one month's budget on the 1st (current month: what remains)
    const sched = FE.scheduledCategoryIds(state);
    const tops = FE.activeCategories(state).filter(c => !c.parentId);
    const fixedCats = tops.filter(c => c.kind === 'fixed' && !sched.has(c.id) && !c.fundId);
    const varCats = tops.filter(c => c.kind === 'variable');
    const ov = sc.budgetOverrides || {};
    const curYm = ymOf(from);
    const spentMonth = FE.sumSpend(state, curYm + '-01', from);
    const spentTop = {}; for (const k in spentMonth.by) { const t = FE.topCategoryId(state, k); spentTop[t] = (spentTop[t] || 0) + spentMonth.by[k]; }
    const varOut = new Array(n).fill(0);
    for (let ym = curYm, g = 0; ym <= ymOf(to) && g < 400; ym = ymAdd(ym, 1), g++) {
      for (const c of fixedCats) {
        const b = FE.budgetOf(state, c.id, ov); const amt = ym === curYm ? Math.max(0, b - (spentTop[c.id] || 0)) : b;
        if (amt > 0) list.push({ date: ym === curYm ? from : ym + '-01', prio: 2, kind: 'budget', amount: amt, label: c.name + ' (budget)' });
      }
      let V = varCats.reduce((s, c) => s + FE.budgetOf(state, c.id, ov), 0);
      const dim = daysInMonth(ym); let startDay = 1, total = V;
      if (ym === curYm) { startDay = Number(from.slice(8)); total = Math.max(0, V - varCats.reduce((s, c) => s + (spentTop[c.id] || 0), 0)); }
      const parts = spread(total, dim - startDay + 1);
      for (let k = 0; k < parts.length; k++) {
        const d = dayOf(ym, startDay + k); if (d > to) break;
        if (o.excludeVariableUntil && d <= o.excludeVariableUntil) continue;
        varOut[idx(d)] += parts[k];
      }
      if (sc.extraMonthly && ym >= (sc.extraFrom || curYm)) list.push({ date: maxDate(ym + '-01', from), prio: 2, kind: 'stress', amount: sc.extraMonthly, label: 'Additional household commitment (scenario)' });
    }
    // provision funds
    const prot = {}; let savingsFunds = 0, emergencyFund = 0;
    for (const f of state.funds) {
      const fs = FE.fundStatus(state, f.id, from);
      if (f.kind === 'savings') { savingsFunds += Math.max(0, fs.available); continue; }
      if (f.kind === 'emergency') { emergencyFund += Math.max(0, fs.available); continue; }
      prot[f.id] = Math.max(0, fs.available);
      const isCont = f.kind === 'contingency';
      if (isCont && sc.contingency === false) continue;
      for (let ym = curYm, g = 0; ym <= ymOf(to) && g < 400; ym = ymAdd(ym, 1), g++) {
        let c = FE.fundContribution(f, ym);
        if (isCont && sc.contingencyAmount != null && f.contribution.fromMonth && ym >= f.contribution.fromMonth) c = sc.contingencyAmount;
        if (f.id === 'car_annual' && sc.carAnnual != null && f.contribution.fromMonth && ym >= f.contribution.fromMonth) c = spread(sc.carAnnual, 12)[Number(ym.slice(5)) - 1];
        if (f.id === 'car_regular' && sc.carRegular != null && f.contribution.fromMonth && ym >= f.contribution.fromMonth) c = sc.carRegular;
        if (!c) continue;
        if (ym === curYm) { const sm = FE.fundStatus(state, f.id, from, curYm + '-01'); c = Math.max(0, c - sm.spent - Math.max(0, sm.allocated - sm.spent)); }
        const mode = (f.spend && f.spend.mode) || 'as-allocated';
        const d = maxDate(ym + '-01', from); if (d > to || c <= 0) continue;
        if (mode === 'as-allocated') list.push({ date: d, prio: 2, kind: 'provision', amount: c, label: f.name + ' (assumed spent as provided)' });
        else list.push({ date: d, prio: 2, kind: 'allocate', fundId: f.id, amount: c, label: f.name + ' (set aside)' });
      }
      if (f.spend && f.spend.mode === 'dated') for (const p of (f.spend.plans || [])) {
        if (p.date < from || p.date > to) continue;
        list.push({ date: p.date, prio: 3, kind: 'fundspend', fundId: f.id, amount: p.amount, label: f.name + ' — planned spending' });
      }
    }
    for (const x of (sc.exceptional || [])) if (x.date >= from && x.date <= to && x.amount > 0) list.push({ date: x.date, prio: 3, kind: 'stress', amount: x.amount, label: x.label || 'Exceptional expense (scenario)' });
    if (o.maSettleDate && o.maSettleDate >= from && o.maSettleDate <= to && ma && !ma.settlement) list.push({ date: o.maSettleDate, prio: 4, kind: 'ma-settlement', label: 'Mutual Aid full settlement' });

    list.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.prio - b.prio);
    const byDay = new Array(n); for (const it of list) { const i = idx(it.date); (byDay[i] = byDay[i] || []).push(it); }
    const cards = {}; for (const c of state.cards) cards[c.id] = Math.max(0, FE.cardBalance(state, c.id, from));
    let cash = FE.balances(state, from).total;
    const startCash = cash;
    const cashArr = new Array(n), availArr = new Array(n), protArr = new Array(n);
    const monthEnds = []; let unknown = []; let settled = null;
    for (let i = 0; i < n; i++) {
      const d = addDays(from, i);
      for (const it of (byDay[i] || [])) {
        let amt = it.amount;
        if (it.kind === 'obligation') {
          const ob = it.ob;
          if (ob.amountMode === 'card-balance') { amt = cards[ob.cardId] || 0; cards[ob.cardId] = 0; }
          else if (ob.amountMode === 'card-capped') { if (amt == null) { if ((cards[ob.cardId] || 0) > 0) unknown.push(it); amt = 0; } amt = Math.min(amt, cards[ob.cardId] || 0); cards[ob.cardId] -= amt; }
          else if (amt == null) { unknown.push(it); amt = 0; }
          if (ob.fundId && prot[ob.fundId] != null) prot[ob.fundId] = Math.max(0, prot[ob.fundId] - amt);
          if (amt) { cash -= amt; events.push({ date: d, amount: -amt, label: it.label, kind: ob.type, virtual: it.virtual }); }
        } else if (it.kind === 'ma-settlement') {
          const po = payoffAt(ma, d, sc); amt = po.amount; cash -= amt; settled = { date: d, amount: amt, source: po.source };
          events.push({ date: d, amount: -amt, label: it.label + ' (' + po.source + ')', kind: 'ma-settlement' });
        } else if (it.kind === 'allocate') { prot[it.fundId] = (prot[it.fundId] || 0) + amt; }
        else if (it.kind === 'fundspend') { cash -= amt; prot[it.fundId] = Math.max(0, (prot[it.fundId] || 0) - amt); events.push({ date: d, amount: -amt, label: it.label, kind: 'fund' }); }
        else if (it.prio === 0) { cash += amt; inflow[i] += amt; events.push({ date: d, amount: amt, label: it.label, kind: it.kind, estimated: true }); }
        else { cash -= amt; events.push({ date: d, amount: -amt, label: it.label, kind: it.kind }); }
      }
      cash -= varOut[i];
      let p = 0; for (const k in prot) p += prot[k];
      cashArr[i] = cash; protArr[i] = p; availArr[i] = cash - p;
      if (d === lastDayOf(ymOf(d)) || i === n - 1) {
        const pa = ma ? principalAt(ma, d) : null; const po = ma ? payoffAt(ma, d, sc) : null;
        const cd = Object.values(cards).reduce((s, x) => s + x, 0);
        monthEnds.push({ ym: ymOf(d), date: d, cash, available: cash - p, protected: p, maPrincipal: settled ? 0 : (pa ? pa.principal : null), maPayoff: settled ? 0 : (po ? po.amount : null), cardDebt: cd });
      }
    }
    let minI = 0; for (let i = 1; i < n; i++) if (availArr[i] < availArr[minI]) minI = i;
    return { from, to, n, startCash, cash: cashArr, available: availArr, protectedFunds: protArr, inflow, varOut, events, monthEnds, min: { date: addDays(from, minI), available: availArr[minI], index: minI }, unknown, settled, savingsFunds, emergencyFund, releaseMonth: sc2.maReleaseMonth };
  }

  // ------------------------------------------------------------ safe to spend
  function reserveFloor(state, asOf) {
    const em = state.funds.find(f => f.kind === 'emergency'); const emBal = em ? Math.max(0, FE.fundStatus(state, em.id, asOf).available) : 0;
    return { amount: Math.max(state.settings.emergencyReserve || 0, emBal), setting: state.settings.emergencyReserve || 0, fund: emBal, confirmed: !!state.settings.emergencyReserveConfirmed };
  }
  function safeToSpend(state, today) {
    const cyc = cycleFor(state, today);
    const bal = FE.balances(state, today); const cash = bal.total;
    const items = [];
    const obls = FE.openObligations(state, today, cyc.end);
    let oblTotal = 0; const unknownObls = [];
    for (const o of obls) { if (o.outstanding == null) { unknownObls.push(o); continue; } oblTotal += o.outstanding; items.push({ group: 'Payments due before next salary', label: o.name + ' (' + FE.fmtDate(o.dueDate) + ')', amount: o.outstanding, status: o.status }); }
    const sched = FE.scheduledCategoryIds(state);
    const spentCycle = FE.sumSpend(state, cyc.start, today); const spentTop = {};
    for (const k in spentCycle.by) { const t = FE.topCategoryId(state, k); spentTop[t] = (spentTop[t] || 0) + spentCycle.by[k]; }
    let fixedRemaining = 0;
    for (const c of FE.activeCategories(state).filter(c => !c.parentId && c.kind === 'fixed' && !sched.has(c.id) && !c.fundId)) {
      const b = FE.budgetOf(state, c.id); const r = Math.max(0, b - (spentTop[c.id] || 0));
      if (r > 0) { fixedRemaining += r; items.push({ group: 'Fixed bills still to come this cycle', label: c.name, amount: r }); }
    }
    let provisionDue = 0, protectedFunds = 0, savingsAllocated = 0;
    for (const f of state.funds) {
      const fs = FE.fundStatus(state, f.id, today);
      const inCycle = FE.fundStatus(state, f.id, today, cyc.start);
      if (f.kind === 'emergency') { savingsAllocated += Math.max(0, inCycle.allocated); continue; }
      if (f.kind === 'savings') savingsAllocated += Math.max(0, inCycle.allocated);
      if (fs.available > 0) { protectedFunds += fs.available; items.push({ group: 'Money already set aside in funds', label: f.name, amount: fs.available }); }
      const planned = FE.fundContribution(f, cyc.label);
      if (planned > 0) {
        const due = Math.max(0, planned - Math.max(0, inCycle.allocated) - Math.max(0, -fs.available));
        if (due > 0) { provisionDue += due; items.push({ group: 'Provisions for this cycle not yet set aside', label: f.name, amount: due }); }
      }
    }
    const reserve = reserveFloor(state, today);
    if (reserve.amount > 0) items.push({ group: 'Emergency reserve', label: 'Minimum emergency reserve' + (reserve.confirmed ? '' : ' (not yet confirmed by you)'), amount: reserve.amount });
    const committed = oblTotal + fixedRemaining + provisionDue + protectedFunds + reserve.amount;
    const afterCommitments = cash - committed;
    const target = FE.savingsTargetFor(state, cyc.label);
    const savingsProtect = Math.max(0, target - savingsAllocated);
    if (savingsProtect > 0) items.push({ group: 'Savings target for this cycle', label: 'Savings target not yet set aside', amount: savingsProtect });
    const safe = afterCommitments - savingsProtect;
    const daily = safe > 0 ? Math.floor(safe / cyc.remaining) : 0;
    // variable budget context
    const wsv = weeklyStatus(state, today, null, cyc);
    const varBudget = wsv.budget, varSpent = wsv.spentToDate;
    const varRemaining = Math.max(0, varBudget - varSpent);
    const withinPlan = Math.min(safe, varRemaining);
    const dailyPlan = withinPlan > 0 ? Math.floor(withinPlan / cyc.remaining) : 0;
    // look-ahead: lowest projected position up to the end of the following cycle
    const nextCyc = cycleFor(state, cyc.nextSalary);
    const fc = forecast(state, { from: today, to: nextCyc.end, excludeVariableUntil: cyc.end, includeBonus: state.settings.lookAheadIncludeBonus, includeBoard: state.settings.lookAheadIncludeBoardFees });
    const lowPoint = fc.min.available - fc.savingsFunds - reserve.amount;
    const before = fc.events.filter(e => e.date <= fc.min.date && e.amount < 0).sort((a, b) => a.amount - b.amount).slice(0, 5);
    const cautious = Math.min(withinPlan, lowPoint);
    const cautiousDaily = cautious > 0 ? Math.floor(cautious / cyc.remaining) : 0;
    const causes = safe < 0 ? items.slice().sort((a, b) => b.amount - a.amount).slice(0, 5) : [];
    return {
      today, cycle: cyc, cash, byAccount: bal.byAccount, committed, afterCommitments, safe, daily, savingsTarget: target, savingsProtect, savingsAllocated,
      oblTotal, fixedRemaining, provisionDue, protectedFunds, reserve, items, unknownObls, causes,
      varBudget, varSpent, varRemaining, affordableVsBudget: safe - varRemaining, withinPlan, dailyPlan, partialCycle: wsv.cycle.partial || false,
      lookAhead: { to: nextCyc.end, lowPoint, lowDate: fc.min.date, rawMin: fc.min.available, causes: before, includeBonus: state.settings.lookAheadIncludeBonus, includeBoard: state.settings.lookAheadIncludeBoardFees, unknown: fc.unknown.map(u => u.label), forecast: fc },
      cautious, cautiousDaily
    };
  }

  // ------------------------------------------------------------ weekly budget
  function cycleWeeks(cyc, mode) {
    const weeks = []; let s = cyc.start;
    for (let g = 0; s <= cyc.end && g < 20; g++) {
      let e = mode === 'calendar' ? addDays(s, (7 - FE.dow(s)) % 7) : addDays(s, 6);
      e = minDate(e, cyc.end); weeks.push({ start: s, end: e, days: diffDays(s, e) + 1 }); s = addDays(e, 1);
    }
    return weeks;
  }
  // The first cycle after the opening date is only partly covered by the records: budget it pro rata.
  function effectiveCycle(state, cyc) {
    const op = state.meta.openingDate;
    if (!op || cyc.start >= op || cyc.end < op) return Object.assign({}, cyc, { factor: null });
    const days = diffDays(op, cyc.nextSalary);
    return Object.assign({}, cyc, { start: op, days, fullDays: cyc.days, factor: [days, cyc.days], partial: true });
  }
  function weeklyStatus(state, today, mode, cycOverride) {
    const cyc = effectiveCycle(state, cycOverride || cycleFor(state, today));
    const weeks = cycleWeeks(cyc, mode || state.settings.weekMode);
    const cats = FE.variableCategories(state);
    const catBudget = {}; cats.forEach(c => { const b = FE.budgetOf(state, c.id); catBudget[c.id] = cyc.factor ? divRound(b * cyc.factor[0], cyc.factor[1]) : b; });
    const V = cats.reduce((s, c) => s + catBudget[c.id], 0);
    const isVar = new Set(cats.map(c => c.id));
    const daily = {}; const catSpent = {};
    const asOf = minDate(today, cyc.end);
    for (const tx of state.transactions) {
      if (tx.date < cyc.start || tx.date > cyc.end) continue; const e = FE.txEffects(tx); if (!e.spend) continue;
      const top = FE.topCategoryId(state, e.categoryId || 'uncategorised'); if (!isVar.has(top)) continue;
      daily[tx.date] = (daily[tx.date] || 0) + e.spend;
      if (tx.date <= asOf) catSpent[top] = (catSpent[top] || 0) + e.spend;
    }
    let cum = 0; let curIdx = -1;
    const out = weeks.map((w, i) => {
      const a0 = diffDays(cyc.start, w.start), a1 = a0 + w.days;
      const allowance = divRound(V * a1, cyc.days) - divRound(V * a0, cyc.days);
      let spent = 0; for (let d = w.start; d <= w.end; d = addDays(d, 1)) spent += daily[d] || 0;
      const byCat = {}; cats.forEach(c => { byCat[c.id] = divRound(catBudget[c.id] * a1, cyc.days) - divRound(catBudget[c.id] * a0, cyc.days); });
      if (today >= w.start && today <= w.end) curIdx = i;
      cum += spent; return { index: i + 1, start: w.start, end: w.end, days: w.days, allowance, spent, remaining: allowance - spent, byCat, past: w.end < today };
    });
    const elapsed = Math.min(cyc.days, Math.max(0, diffDays(cyc.start, today) + 1));
    const spentToDate = Object.values(catSpent).reduce((s, x) => s + x, 0);
    const expected = divRound(V * elapsed, cyc.days);
    const remDays = Math.max(0, cyc.days - elapsed);
    const perCat = cats.map(c => {
      const b = catBudget[c.id], sp = catSpent[c.id] || 0, ex = divRound(b * elapsed, cyc.days);
      const rem = b - sp; const pctUsed = b ? Math.round(sp / b * 100) : (sp ? 999 : 0); const pctElapsed = Math.round(elapsed / cyc.days * 100);
      return { id: c.id, name: c.name, budget: b, spent: sp, expected: ex, variance: sp - ex, remaining: rem, perDay: remDays + (today <= cyc.end ? 1 : 0) > 0 ? Math.floor(Math.max(0, rem) / Math.max(1, cyc.days - elapsed + 1)) : 0, pctUsed, pctElapsed, level: budgetLevel(state, pctUsed, pctElapsed) };
    });
    return {
      cycle: cyc, mode: mode || state.settings.weekMode, budget: V, weeks: out, currentWeek: curIdx >= 0 ? out[curIdx] : null,
      elapsed, spentToDate, expected, variance: spentToDate - expected, pace: expected ? Math.round(spentToDate / expected * 100) : 0,
      forecastByEnd: elapsed ? divRound(spentToDate * cyc.days, elapsed) : 0, perCat, daily
    };
  }
  function budgetLevel(state, pctUsed, pctElapsed) {
    const t = state.settings.thresholds || [75, 90, 100]; const tol = state.settings.paceTolerance || 15;
    if (pctUsed >= t[2]) return 'over';
    if (pctUsed >= t[1] && pctUsed > pctElapsed + tol / 2) return 'high';
    if (pctUsed >= t[0] && pctUsed > pctElapsed + tol) return 'ahead';
    if (pctUsed > pctElapsed + 2 * tol && pctUsed >= 30) return 'ahead';
    return 'ok';
  }

  // ------------------------------------------------------------ Mutual Aid settlement readiness
  function essentialMonthly(state) { return FE.activeCategories(state).filter(c => !c.parentId && c.essential && (c.kind === 'fixed' || c.kind === 'variable')).reduce((s, c) => s + FE.budgetOf(state, c.id), 0); }
  function reserveOptions(state) {
    const opts = [2500000, 5000000, 7500000, 10000000].map(a => ({ label: FE.fmtMoney(a, { noDecimals: true }), amount: a }));
    opts.push({ label: 'Three months of essential expenditure (' + FE.fmtMoney(essentialMonthly(state) * 3, { noDecimals: true }) + ')', amount: essentialMonthly(state) * 3 });
    if (state.settings.emergencyReserve && !opts.some(o => o.amount === state.settings.emergencyReserve)) opts.push({ label: 'Your setting (' + FE.fmtMoney(state.settings.emergencyReserve, { noDecimals: true }) + ')', amount: state.settings.emergencyReserve, custom: true });
    return opts;
  }
  function maReadiness(state, today, opts) {
    opts = opts || {}; const sc = opts.sc || {};
    const ma = loanById(state, 'ma'); if (!ma) return null;
    if (ma.settlement) return { settled: ma.settlement };
    const horizonEnd = lastDayOf(ymAdd(ymOf(today), opts.months || 30));
    const fc = forecast(state, { from: today, to: horizonEnd, sc, includeBonus: opts.includeBonus !== false, includeBoard: true });
    const hold = state.settings.maHoldDays || 92; const lag = state.settings.maDeductionLag || 0;
    const salaryDays = [];
    for (let ym = ymOf(today); ym <= ymOf(horizonEnd); ym = ymAdd(ym, 1)) salaryDays.push({ ym, date: salaryDate(state, ym).date });
    const cands = [today];
    const Hm = FE.holidayMap(state);
    for (const s of salaryDays) { const d = FE.nextWorking(addDays(s.date, state.settings.maSettlementOffsetDays || 0), Hm); if (d > today && d <= horizonEnd && !cands.includes(d)) cands.push(d); }
    const evalCand = (d) => {
      const i0 = diffDays(today, d); const po = payoffAt(ma, d, sc);
      const rel = ymAdd(FE.firstPayrollMonthAfter(state, d), lag);
      let gain = 0, minPost = Infinity; const iEnd = Math.min(fc.n - 1, i0 + hold);
      const gainDays = new Set(salaryDays.filter(s => s.ym >= rel && s.date > d).map(s => s.date));
      for (let i = i0; i <= iEnd; i++) { const dd = addDays(today, i); if (gainDays.has(dd)) gain += ma.instalment; const v = fc.available[i] - po.amount + gain; if (v < minPost) minPost = v; }
      const truncated = i0 + hold > fc.n - 1;
      return { date: d, payoff: po.amount, payoffSource: po.source, availableBefore: fc.available[i0], cashAfter: fc.available[i0] - po.amount, minAfter: minPost, releaseMonth: rel, truncated };
    };
    const evaluated = cands.map(evalCand);
    const res = reserveOptions(state).concat(opts.extraReserves || []).map(r => {
      const hit = evaluated.find(c => c.minAfter >= r.amount && c.cashAfter >= r.amount && !c.truncated);
      const bench = fc.monthEnds.find(m => m.available - (m.maPayoff || 0) >= r.amount);
      const out = { reserve: r, earliest: hit || null, benchmark: bench ? { ym: bench.ym, cashAfter: bench.available - bench.maPayoff } : null };
      if (hit) { const ia = interestAvoided(ma, hit.date); out.interest = ia; }
      return out;
    });
    const nowPo = payoffAt(ma, today);
    const resNow = opts.reserve != null ? opts.reserve : (state.settings.emergencyReserve || 7500000);
    let minNow = Infinity; for (let i = 0; i <= Math.min(fc.n - 1, hold); i++) if (fc.available[i] < minNow) minNow = fc.available[i];
    const releasable = minNow - resNow; // money that could leave today without a later shortfall (projection)
    const ms = FE.monthlyBudgetSummary(state, ymAdd(ymOf(today), 1));
    return {
      settled: null, today, forecast: fc, candidates: evaluated, results: res,
      now: { payoff: nowPo, cashAvailable: releasable, reserve: resNow, shortfall: Math.max(0, nowPo.amount - Math.max(0, releasable)) },
      newSavingsCapacity: ms.savings + ma.instalment, monthlySavings: ms.savings
    };
  }

  // ------------------------------------------------------------ scenarios & long-term projections
  const SCENARIOS = {
    baseline: { name: 'Baseline', description: 'Current income and commitments without the monthly contingency provision.', sc: { contingency: false } },
    prudent: { name: 'Prudent', description: 'Includes the monthly contingency provision, assumed spent.', sc: {} },
    stress: { name: 'Stress', description: 'Prudent, plus the stress assumptions set in the simulator (default: board fees two months late and a Rs 30,000 unexpected expense next month).', sc: null },
    salary: { name: 'Salary increase', description: 'Prudent, plus the salary increments you have entered in Settings. None are assumed by default, and other scenarios ignore them.', sc: { includeIncrements: true } },
    debtfree: { name: 'Debt-free', description: 'Prudent, with Mutual Aid settled at the earliest timing-aware date for your reserve, and the deduction released only from the assumed payroll month.', sc: {} }
  };
  function stressDefaults(today) { return { boardDelayMonths: 2, exceptional: [{ date: lastDayOf(ymAdd(ymOf(today), 1)), amount: 3000000, label: 'Unexpected expense (stress test)' }], incomeReductionPct: 0, extraMonthly: 0 }; }
  function projections(state, today, key, opts) {
    opts = opts || {};
    const def = SCENARIOS[key] || SCENARIOS.prudent;
    let sc = Object.assign({}, def.sc || {}, opts.sc || {});
    if (key === 'stress') sc = Object.assign({}, state.settings.stress || stressDefaults(today), opts.sc || {});
    const to = opts.to || '2035-12-31';
    let settleDate = opts.maSettleDate || null;
    if (key === 'debtfree' && !settleDate) {
      const r = maReadiness(state, today, { sc, includeBonus: true });
      const target = state.settings.emergencyReserve || 7500000;
      if (r && !r.settled) { const hit = r.candidates.find(c => c.minAfter >= target && c.cashAfter >= target && !c.truncated); settleDate = hit ? hit.date : null; }
    }
    const fc = forecast(state, { from: today, to, sc, includeBonus: true, includeBoard: true, maSettleDate: settleDate });
    const years = {};
    let prevAvail = fc.startCash - (fc.protectedFunds[0] || 0); let firstMillion = null;
    for (const m of fc.monthEnds) {
      const y = m.ym.slice(0, 4);
      if (!years[y]) years[y] = { year: y, startAvailable: prevAvail };
      Object.assign(years[y], { endCash: m.cash, endAvailable: m.available, maPrincipal: m.maPrincipal, cardDebt: m.cardDebt });
      prevAvail = m.available;
      if (!firstMillion && m.available >= 100000000) firstMillion = m.ym;
    }
    for (const y in years) years[y].change = years[y].endAvailable - years[y].startAvailable;
    return { key, def, sc, forecast: fc, months: fc.monthEnds, years: Object.values(years), settleDate, firstMillion };
  }

  // ------------------------------------------------------------ net worth
  function netWorth(state, asOf) {
    const bal = FE.balances(state, asOf);
    const assets = [{ name: 'Bank balances', value: bal.total, confirmed: true, liquid: true, source: 'Recorded transactions' }];
    for (const inv of state.investments) assets.push({ name: inv.name, value: inv.currentValue, confirmed: inv.currentValue != null, liquid: !!inv.liquid, source: inv.valueDate ? 'Valued ' + FE.fmtDate(inv.valueDate) : 'No confirmed value' });
    for (const a of state.assets) assets.push({ name: a.name, value: a.value, confirmed: !!a.confirmed, liquid: !!a.liquid, source: a.valueDate ? 'Valued ' + FE.fmtDate(a.valueDate) : (a.confirmed ? 'Confirmed' : 'Estimate') });
    const liabilities = [];
    for (const c of state.cards) liabilities.push({ name: c.name, value: Math.max(0, FE.cardBalance(state, c.id, asOf)), confirmed: true, short: true });
    const ma = loanById(state, 'ma');
    if (ma) { const pa = principalAt(ma, asOf); liabilities.push({ name: 'Mutual Aid loan (principal)', value: pa ? pa.principal : null, confirmed: pa && pa.source !== 'estimated', note: pa && pa.source === 'estimated' ? 'Modelled from ' + FE.fmtDate(pa.update.date) + ' statement' : '' }); }
    const ev = loanById(state, 'ev');
    if (ev) liabilities.push({ name: ev.name, value: ev.approxOutstanding, confirmed: !!ev.outstandingConfirmed, note: ev.outstandingConfirmed ? '' : 'Approximate — awaiting government loan statement' });
    for (const l of state.otherLiabilities) liabilities.push({ name: l.name, value: l.value, confirmed: !!l.confirmed });
    const sum = (arr, f) => arr.filter(f).reduce((s, x) => s + (x.value || 0), 0);
    const ca = sum(assets, a => a.confirmed && a.value != null); const cl = sum(liabilities, l => l.confirmed && l.value != null);
    const allL = sum(liabilities, l => l.value != null);
    const liquidA = sum(assets, a => a.confirmed && a.liquid && a.value != null); const shortL = sum(liabilities, l => l.short);
    return { assets, liabilities, confirmedAssets: ca, confirmedLiabilities: cl, allLiabilities: allL, netKnown: ca - allL, netConfirmedOnly: ca - cl, liquidNet: liquidA - shortL, unknownAssets: assets.filter(a => a.value == null).length };
  }

  Object.assign(FE, {
    loanById, monthlyInterest, latestUpdate, sortedUpdates, paymentDates, principalAt, schedule, premiumFor, payoffAt, interestAvoided, naturalReleaseMonth,
    evAnalysis, forecast, reserveFloor, safeToSpend, cycleWeeks, weeklyStatus, budgetLevel, essentialMonthly, reserveOptions, maReadiness,
    SCENARIOS, stressDefaults, projections, netWorth, effectiveCycle
  });
  return FE;
});
