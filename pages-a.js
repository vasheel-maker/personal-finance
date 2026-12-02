/* Pages: Overview, December recovery, Transactions, Weekly budget, Salary cycle, Payments calendar, Bank accounts. */
(function (A) {
  'use strict';
  const h = A.h, M = A.M, D = A.D, Mc = A.Mc;
  // memoised per revision/day computations
  let memo = { key: null };
  A.ctx = function () {
    const today = A.today(); const key = A.S.meta.revision + '|' + today + '|' + A.S.settings.lookAheadIncludeBonus + A.S.settings.lookAheadIncludeBoardFees;
    if (memo.key === key) return memo;
    FE.ensureObligations(A.S, FE.addDays(today, 100));
    const safe = FE.safeToSpend(A.S, today); const weekly = FE.weeklyStatus(A.S, today);
    memo = { key, today, safe, weekly, alerts: FE.alerts(A.S, today, { safe, weekly }) };
    return memo;
  };
  A.readiness = function () { const c = A.ctx(); if (!c.readiness) c.readiness = FE.maReadiness(A.S, c.today, {}); return c.readiness; };

  function pageHead(title, sub, actions) { return h`<div class="topbar"><div><h1>${title}</h1>${sub ? h`<div class="muted small">${sub}</div>` : ''}</div><div class="actions row">${actions || ''}</div></div>`; }
  A.pageHead = pageHead;

  // ================================================================ OVERVIEW
  A.page('overview', 'Overview', 'Daily', function () {
    const c = A.ctx(); const s = c.safe; const cyc = s.cycle; const t = c.today;
    const per = A.ui.ovPeriod || 'cycle';
    const periods = { cycle: [cyc.start, FE.minDate(t, cyc.end), 'This salary cycle'], prevcycle: (() => { const p = FE.cycleFor(A.S, FE.addDays(cyc.start, -1)); return [p.start, p.end, 'Previous salary cycle']; })(), month: [FE.ymOf(t) + '-01', t, 'This calendar month'], prevmonth: [FE.ymAdd(FE.ymOf(t), -1) + '-01', FE.lastDayOf(FE.ymAdd(FE.ymOf(t), -1)), 'Last calendar month'] };
    const [pf, pt, pl] = periods[per];
    const spend = FE.sumSpend(A.S, pf, pt); const inc = FE.sumIncome(A.S, pf, pt);
    const la = s.lookAhead; const laBad = la.lowPoint < 0;
    const fc = FE.forecast(A.S, { from: t, to: la.to, includeBonus: A.S.settings.lookAheadIncludeBonus, includeBoard: A.S.settings.lookAheadIncludeBoardFees });
    const iEnd = FE.diffDays(t, cyc.end); const beforeSalary = iEnd >= 0 && iEnd < fc.n ? fc.cash[iEnd] : null;
    const ma = FE.loanById(A.S, 'ma'); const po = ma && !ma.settlement ? FE.payoffAt(ma, t) : null;
    const pa = ma ? FE.principalAt(ma, t) : null;
    const cards = FE.totalCardDebt(A.S, t);
    const nw = FE.netWorth(A.S, t);
    const r = A.readiness(); const myReserve = A.S.settings.emergencyReserve || 7500000;
    const rr = r && r.results ? (r.results.find(x => x.reserve.amount === myReserve) || r.results.find(x => x.reserve.amount === 7500000)) : null;
    const target = FE.savingsTargetFor(A.S, cyc.label);
    const savedCycle = A.S.funds.filter(f => f.kind === 'savings' || f.kind === 'emergency').reduce((a, f) => a + FE.fundStatus(A.S, f.id, t, cyc.start).allocated, 0);
    const invYtd = A.S.transactions.filter(x => x.type === 'investment' && x.date.slice(0, 4) === t.slice(0, 4)).reduce((a, x) => a + x.amount, 0);
    const ess = FE.essentialMonthly(A.S);
    const nextAuto = FE.openObligations(A.S, t, FE.addDays(t, 45)).find(o => o.kind === 'auto' && o.status !== 'overdue');
    const manualOut = FE.openObligations(A.S, t, FE.addDays(t, 31)).filter(o => o.kind === 'manual');
    const funds = A.S.funds.reduce((a, f) => a + Math.max(0, FE.fundStatus(A.S, f.id, t).available), 0);
    const annualFunds = ['car_annual', 'car_regular'].reduce((a, id) => a + Math.max(0, FE.fundStatus(A.S, id, t).available), 0);
    const emergency = Math.max(0, FE.fundStatus(A.S, 'emergency', t).available);
    const wk = c.weekly.currentWeek;
    const heroClass = s.withinPlan < 0 ? 'bad' : (laBad ? 'warn' : 'good');
    const runwayMonths = ess ? (s.cash - s.oblTotal) / ess : 0;
    const ev = FE.loanById(A.S, 'ev'); const gross = (FE.salaryEntryFor(A.S, FE.ymOf(t)) || {}).earnings;
    const grossAmt = gross ? Object.values(gross).reduce((a, b) => a + b, 0) : null;
    const payrollDebt = (ma && !ma.settlement ? ma.instalment : 0) + (ev ? ev.principalInstalment + ev.interestInstalment : 0);
    return h`${pageHead('Overview', D(t, { weekday: true }) + ' · Salary cycle ' + D(cyc.start) + ' – ' + D(cyc.end) + (s.partialCycle ? ' (records start ' + D(A.S.meta.openingDate) + ')' : ''), h`<button data-act="checkin-now">Daily check-in</button><button class="primary" data-act="quick-add">+ Add expense</button>`)}
    <div class="grid g3">
      <div class="card figure hero"><div class="label">1 · Cash in your bank accounts ${A.badge('actual')}</div><div class="value big">${M(s.cash)}</div><div class="sub">Recorded balances today; excludes income not yet received.</div>
        ${A.explain(h`${A.kv(A.S.accounts.filter(a => !a.archived).map(a => [a.name, M(s.byAccount[a.id] || 0)]).concat([['Total', M(s.cash), true]]))}`, 'By account')}</div>
      <div class="card figure hero ${s.afterCommitments < 0 ? 'bad' : ''}"><div class="label">2 · Available after protecting commitments</div><div class="value big">${M(s.afterCommitments)}</div><div class="sub">${M(s.committed)} is committed before ${D(cyc.nextSalary)}.</div>
        ${A.explain(breakdown(s))}</div>
      <div class="card figure hero ${heroClass}"><div class="label">3 · Safe to spend until payday</div><div class="value big ${s.withinPlan < 0 ? 'neg' : ''}">${M(s.withinPlan)}</div>
        <div class="sub"><b class="num">${M(s.dailyPlan)}</b> a day for ${cyc.remaining} day${cyc.remaining === 1 ? '' : 's'} (food, transport, leisure, medical).</div>
        ${A.explain(h`<p>Safe to spend = available after commitments (${M(s.afterCommitments)}) − savings target not yet set aside (${M(s.savingsProtect)}) = <b>${M(s.safe)}</b>.</p>
          <p>It is then capped at your remaining everyday budget for this cycle (${M(s.varRemaining)} of ${M(s.varBudget)}), so the figure never encourages spending beyond your plan. Daily allowance = ${M(s.withinPlan)} ÷ ${cyc.remaining} days.</p>
          ${s.safe > s.varRemaining ? h`<p class="muted">Your cash could cover ${M(s.safe)}, but money above the budget is earmarked for later commitments and savings — see the look-ahead check.</p>` : ''}
          ${s.unknownObls.length ? h`<p class="neg">Not protected because the amount is unknown: ${s.unknownObls.map(o => o.name).join('; ')}. Enter the amounts in Payments Calendar.</p>` : ''}`)}</div>
    </div>
    <div class="card" style="margin-top:14px">
      <div class="row between"><h2 style="margin:0">Look-ahead check to ${D(la.to)}</h2><div class="row small"><label class="check" style="margin:0"><input type="checkbox" data-act="toggle-la-bonus" ${la.includeBonus ? A.raw('checked') : ''}> Count expected bonus</label><label class="check" style="margin:0"><input type="checkbox" data-act="toggle-la-board" ${la.includeBoard ? A.raw('checked') : ''}> Count expected board fees</label></div></div>
      ${laBad ? A.alertBox('warning', 'Projected shortfall of ' + M(-la.lowPoint) + ' on ' + D(la.lowDate), 'After expected salary' + (la.includeBoard ? ' and board fees' : '') + (la.includeBonus ? ' and bonus' : '') + ', your known commitments and budgets push the balance below your reserve. Biggest payments before then: ' + la.causes.slice(0, 4).map(x => x.label + ' ' + M(-x.amount)).join('; ') + '. A cautious allowance would be ' + M(s.cautiousDaily) + ' a day.')
        : A.alertBox('good', 'No projected shortfall', 'Lowest projected position after reserves: ' + M(la.lowPoint) + ' on ' + D(la.lowDate) + '.')}
      ${la.unknown.length ? h`<p class="small neg">Amounts not yet entered (treated as zero): ${la.unknown.join('; ')}.</p>` : ''}
      <div style="margin-top:8px">${A.lineChart({ title: 'Projected balance', series: [{ name: 'Projected available balance (estimate)', points: fc.available.map((v, i) => [FE.addDays(t, i), v]), dashed: true }], refs: s.reserve.amount ? [{ value: s.reserve.amount, label: 'Reserve' }] : [], xLabel: d => d.slice(8) + ' ' + FE.MONTHS[Number(d.slice(5, 7)) - 1], tipLabel: d => D(d, { weekday: true }) })}</div>
      ${A.explain(h`<p>A day-by-day projection from today's actual cash. It adds income on its expected date (salary${la.includeBoard ? ', board fees' : ''}${la.includeBonus ? ', bonus' : ''}) and subtracts every scheduled payment, bill, provision and next cycle's everyday budget on the day it falls. Your spending for the rest of this cycle is left out, because that is what the check is protecting. The low point, less savings funds and your reserve, is the most you could spend now without running short later.</p>`)}
    </div>
    <div class="grid g3" style="margin-top:14px">
      <div class="card"><h2>Salary cycle</h2>${A.kv([['Cycle began', D(cyc.start)], ['Cycle closes', D(cyc.end)], ['Next salary', h`${D(cyc.nextSalary, { weekday: true })} ${A.badge(FE.salaryDate(A.S, cyc.nextLabel).source === 'confirmed' ? 'confirmed' : 'estimated', FE.salaryDate(A.S, cyc.nextLabel).source === 'confirmed' ? 'Confirmed' : 'Expected')}`], ['Days until salary', String(FE.diffDays(t, cyc.nextSalary))], ['Days elapsed', cyc.elapsed + ' of ' + cyc.days], ['Projected cash before salary', beforeSalary == null ? '—' : h`<span class="estimated-val">${M(beforeSalary)}</span>`]])}
        <div style="margin-top:8px">${A.bar(cyc.elapsed / cyc.days * 100)}</div></div>
      <div class="card"><div class="row between"><h2 style="margin:0">Spending</h2><select data-change="ov-period" aria-label="Reporting period" style="width:auto">${Object.entries(periods).map(([k, v]) => h`<option value="${k}" ${k === per ? A.raw('selected') : ''}>${v[2]}</option>`)}</select></div>
        ${A.kv([['Period', D(pf) + ' – ' + D(pt)], ['Income received', M(inc.total)], ['Expenditure', M(spend.total)], ['Everyday budget used (cycle)', M(s.varSpent) + ' of ' + M(s.varBudget)], wk ? ['This week (' + D(wk.start) + ' – ' + D(wk.end) + ')', M(wk.spent) + ' of ' + M(wk.allowance)] : null, ['Spending pace (cycle)', c.weekly.pace + '% of expected']])}
        <div style="margin-top:8px">${A.bar(s.varBudget ? s.varSpent / s.varBudget * 100 : 0, s.varSpent > s.varBudget ? 'bad' : '', cyc.elapsed / cyc.days * 100)}</div><div class="tiny">Marker shows how far through the cycle you are.</div></div>
      <div class="card"><h2>Money set aside</h2>${A.kv([['Reserved for payments before salary', M(s.oblTotal + s.fixedRemaining)], ['Reserved for annual / car expenditure', M(annualFunds)], ['Emergency savings fund', M(emergency)], ['All funds (virtual allocations)', M(funds)], ['Available discretionary cash', M(Math.max(0, s.withinPlan))]])}
        <p class="tiny">Funds are allocations of money already in your accounts. They are never added to bank balances.</p></div>
    </div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><div class="row between"><h2 style="margin:0">Alerts</h2><span class="tiny">${c.alerts.length} active</span></div><div class="stack" style="margin-top:8px">${c.alerts.length ? c.alerts.slice(0, 7).map(a => h`<a href="#/${a.page}" style="text-decoration:none;color:inherit;display:block">${A.alertBox(a.level, a.title, a.detail)}</a>`) : A.alertBox('good', 'Nothing needs attention')}</div>${c.alerts.length > 7 ? h`<p class="small"><a href="#/settings">Configure alerts</a> · ${c.alerts.length - 7} more on the relevant pages</p>` : ''}</div>
      <div class="card"><h2>Upcoming payments</h2>${upcomingTable(FE.openObligations(A.S, t, FE.addDays(t, 14)), true)}
        ${A.kv([['Next automatic payment', nextAuto ? nextAuto.name + ' · ' + D(nextAuto.dueDate) : '—'], ['Outstanding manual payments (31 days)', manualOut.length + ' · ' + M(manualOut.reduce((a, o) => a + (o.outstanding || 0), 0))]])}<p class="small"><a href="#/calendar">Full calendar</a></p></div>
    </div>
    <div class="grid g3" style="margin-top:14px">
      <div class="card"><h2>Debts</h2>${A.kv([['Credit card debt', h`<span class="${cards > 0 ? 'neg' : 'pos'}">${M(cards)}</span>`], ['Mutual Aid principal', h`${M(pa ? pa.principal : null)} ${pa && pa.source === 'estimated' ? A.badge('estimated') : ''}`], ['Mutual Aid settlement (est.)', po ? h`${M(po.amount)} ${A.badge(po.source === 'confirmed' ? 'confirmed' : 'estimated')}` : 'Settled'], ['Government EV loan', h`${M(ev ? ev.approxOutstanding : null)} ${A.badge('unconfirmed', 'Approx.')}`], ['Total outstanding liabilities', M(nw.allLiabilities), true]])}</div>
      <div class="card"><h2>Mutual Aid settlement readiness</h2>${r && r.settled ? A.alertBox('good', 'Settled on ' + D(r.settled.date)) : rr && rr.earliest ? h`${A.kv([['Reserve kept', M(rr.reserve.amount) + (A.S.settings.emergencyReserveConfirmed ? '' : ' (provisional)')], ['Earliest timing-safe date', h`<b>${D(rr.earliest.date)}</b> ${A.badge('projected')}`], ['Estimated settlement then', M(rr.earliest.payoff)], ['Could be released today (projection)', M(r.now.cashAvailable)], ['Shortfall today', M(r.now.shortfall)]])}${A.bar(Math.max(0, r.now.cashAvailable) / r.now.payoff.amount * 100, 'good')}<p class="small"><a href="#/mutualaid">Details and alternatives</a></p>` : h`<p class="muted">Not reachable within 30 months on current assumptions.</p>`}</div>
      <div class="card"><h2>Savings and investments</h2>${A.kv([['Monthly savings target (this cycle)', M(target)], ['Set aside this cycle', M(savedCycle)], ['Investment contributions this year', M(invYtd)], ['MCB + SICOM monthly', M(A.S.schedules.filter(x => x.type === 'investment' && x.active).reduce((a, x) => a + x.amount, 0))]])}${target ? A.bar(savedCycle / target * 100, savedCycle >= target ? 'good' : '') : h`<p class="tiny">No savings target for this cycle — December's priority is clearing the credit cards.</p>`}</div>
    </div>
    <div class="card" style="margin-top:14px"><h2>Financial health indicators</h2><div class="grid g4">
      ${indicator('Revolving card debt', M(cards), cards === 0 ? 'good' : 'bad', cards === 0 ? 'None — keep it that way' : 'Target: zero by 31 December')}
      ${indicator('Cash cover for essentials', runwayMonths.toFixed(1) + ' months', runwayMonths >= 3 ? 'good' : runwayMonths >= 1 ? 'warn' : 'bad', 'Cash after due payments ÷ ' + M(ess, { noDecimals: true }) + ' essential monthly spend')}
      ${indicator('Payroll debt service', grossAmt ? Math.round(payrollDebt / grossAmt * 100) + '% of gross' : '—', grossAmt && payrollDebt / grossAmt < 0.3 ? 'good' : 'warn', 'Mutual Aid + EV loan deductions ' + M(payrollDebt))}
      ${indicator('Planned savings rate', (() => { const m = FE.monthlyBudgetSummary(A.S, FE.ymAdd(FE.ymOf(t), 1)); return Math.round(m.savings / m.income * 100) + '% of income'; })(), 'good', 'From next month\'s budget (estimate)')}
    </div></div>`;
  });
  function indicator(label, value, level, sub) { return h`<div><div class="tiny">${label}</div><div style="font-size:1.15rem;font-weight:650" class="num">${value} ${A.badge(level === 'good' ? 'good' : level === 'warn' ? 'warn' : 'bad', level === 'good' ? 'OK' : level === 'warn' ? 'Watch' : 'Act')}</div><div class="tiny">${sub}</div></div>`; }
  function breakdown(s) {
    const groups = {}; s.items.forEach(i => { (groups[i.group] = groups[i.group] || []).push(i); });
    return h`${A.kv([['Cash in accounts', M(s.cash)]])}<hr>${Object.entries(groups).map(([g, items]) => h`<h3>${g}</h3>${A.kv(items.map(i => [i.label, '−' + M(i.amount)]))}`)}<hr>${A.kv([['Total committed', '−' + M(s.committed)], ['Available after commitments', M(s.afterCommitments), true]])}
      <p class="tiny">Bills linked to a recurring payment (school fees, utilities) are protected once, as payments; their budget categories are not counted again. Everyday categories are not deducted here — they are what the safe-to-spend figure covers.</p>`;
  }
  function upcomingTable(list, compact) {
    if (!list.length) return h`<p class="muted">Nothing due.</p>`;
    return h`<div class="table-wrap"><table><thead><tr><th>Due</th><th>Payment</th><th class="num">Amount</th><th>Status</th><th></th></tr></thead><tbody>${list.slice(0, compact ? 8 : 200).map(o => h`<tr><td class="num">${D(o.dueDate)}</td><td>${o.name}${o.estimatedAmount ? h` ${A.badge('estimated')}` : ''}</td><td class="num">${o.outstanding == null ? h`<span class="neg">Enter amount</span>` : M(o.outstanding)}</td><td>${A.statusBadge(o.status)}</td><td class="right"><button class="small" data-act="pay-obl" data-id="${o.id}">Record payment</button></td></tr>`)}</tbody></table></div>`;
  }
  A.upcomingTable = upcomingTable;
  A.on('ov-period', v => { A.ui.ovPeriod = v; A.render(); });
  A.on('toggle-la-bonus', () => A.commit('Look-ahead setting updated', S => { S.settings.lookAheadIncludeBonus = !S.settings.lookAheadIncludeBonus; }));
  A.on('toggle-la-board', () => A.commit('Look-ahead setting updated', S => { S.settings.lookAheadIncludeBoardFees = !S.settings.lookAheadIncludeBoardFees; }));

  // ================================================================ DECEMBER RECOVERY
  A.page('recovery', 'December 2026 recovery', 'Daily', function () {
    const t = A.ctx().today; const r = FE.decemberRecovery(A.S, t);
    const pct = Math.round(r.done / r.total * 100);
    const cleared = r.cardsOpening - r.cardsNow;
    const exc = r.exceptional;
    return h`${pageHead('December 2026 recovery plan', 'Clear both credit cards, pay December commitments, keep the investment plans, protect cash.')}
    <div class="grid g3">
      <div class="card figure"><div class="label">Checklist progress</div><div class="value">${r.done} / ${r.total}</div>${A.bar(pct, pct === 100 ? 'good' : '')}</div>
      <div class="card figure"><div class="label">Credit card debt cleared</div><div class="value">${M(cleared)}</div><div class="sub">of ${M(r.cardsOpening)} · remaining ${M(r.cardsNow)}</div>${A.bar(r.cardsOpening ? cleared / r.cardsOpening * 100 : 100, 'good')}</div>
      <div class="card figure"><div class="label">Projected cash on 31 December ${A.badge('projected')}</div><div class="value">${r.projectedClose == null ? '—' : M(r.projectedClose)}</div><div class="sub">${r.plannedClose == null ? '' : 'Plan in your brief: ' + M(r.plannedClose)}</div></div>
    </div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>Checklist</h2><ul class="checklist">${r.items.map(i => h`<li><span class="tick ${i.done ? 'on' : ''}" aria-hidden="true">${i.done ? '✓' : ''}</span><span>${i.label}</span>${i.done ? h`<span class="sr-only"> (done)</span>` : ''}</li>`)}</ul>
        <p class="tiny">Items tick automatically from your recorded transactions and payments — they cannot be ticked by hand, so the list always matches your records.</p></div>
      <div class="card"><h2>What the 31 December figure depends on</h2>${r.projectedClose == null ? h`<p class="muted">December has ended.</p>` : A.kv([['All expected income received', M(r.projectedClose)], ['If the bonus does not arrive in December', h`<span class="${r.projectedCloseNoBonus < 0 ? 'neg' : ''}">${M(r.projectedCloseNoBonus)}</span>`], ['If neither bonus nor board fees arrive', h`<span class="${r.projectedCloseNoBonusNoBoard < 0 ? 'neg' : ''}">${M(r.projectedCloseNoBonusNoBoard)}</span>`]])}
        <p class="small">The plan assumes the remaining December budget is spent, MCB and SICOM are deducted once, no new card purchases are made, and card automatic repayments only reduce what is later settled. ${r.projectedCloseNoBonus < 0 ? 'Without the bonus, both cards cannot be cleared in December: pay what you can, starting with the card that charges more interest (rates not yet entered).' : ''}</p>
        <h3>Exceptional December expenditure</h3>${exc ? A.kv([['Planned', M(exc.amount)], ['Recorded against it', M(exc.paid)], ['Remaining allowance', M(exc.outstanding)]]) : ''}
        <p class="tiny">Record exceptional purchases with "Record payment" on the Payments Calendar entry so they count against the planned amount.</p></div>
    </div>
    <div class="card" style="margin-top:14px"><h2>December payments and income</h2>${A.upcomingTable(FE.openObligations(A.S, t, '2026-12-31'))}
      <h3>Expected income</h3>${incomeTable(FE.incomeExpectations(A.S, '2026-12', '2026-12'), t)}</div>`;
  });
  function incomeTable(list, t) {
    return h`<div class="table-wrap"><table><thead><tr><th>Expected</th><th>Income</th><th class="num">Amount</th><th>Status</th><th></th></tr></thead><tbody>${list.map(e => { const st = FE.incomeEventState(e, t); return h`<tr><td class="num">${D(e.date)}${e.dateSource && e.dateSource !== 'confirmed' && e.kind === 'salary' ? h` ${A.badge('estimated', 'Expected')}` : ''}</td><td>${e.label}${e.assumed ? h` ${A.badge('unconfirmed', 'Assumed')}` : ''}</td><td class="num">${st === 'received' ? M(e.ev.amountReceived) : h`<span class="estimated-val">${M(e.amount)}</span>`}</td><td>${A.statusBadge(st)}${st === 'received' ? h` <span class="tiny">${D(e.ev.receivedDate)}</span>` : ''}</td><td class="right">${st === 'received' || st === 'in-opening' ? '' : h`<button class="small" data-act="receive" data-key="${e.key}" data-amt="${e.amount}" data-date="${e.date}">Record receipt</button> <button class="small" data-act="edit-income" data-key="${e.key}">Edit</button>`}</td></tr>`; })}</tbody></table></div>`;
  }
  A.incomeTable = incomeTable;

  // ================================================================ TRANSACTIONS
  const TYPE_GROUPS = [['expense', 'insurance', 'cc_purchase', 'refund'], ['income'], ['transfer', 'reserve_alloc', 'reserve_release'], ['cc_repayment', 'loan_repayment', 'debt_settlement', 'investment', 'interest', 'bank_charge', 'adjustment']];
  A.txForm = function (existing, preset) {
    const tx = Object.assign({ date: A.today(), type: 'expense', accountId: A.S.accounts[0].id, categoryId: 'food' }, preset || {}, existing || {});
    const show = (types) => A.raw(`data-show="${types}"`);
    const openObls = FE.openObligations(A.S, A.today(), FE.addDays(A.today(), 62));
    const body = h`<div class="form-grid">
      ${A.f.select('type', 'Transaction type', TYPE_GROUPS.flat().map(k => [k, FE.TX_TYPES[k]]), tx.type)}
      ${A.f.money('amount', 'Amount (Rs)', tx.amount)}
      ${A.f.date('date', 'Date', tx.date)}
      ${A.f.text('time', 'Time (optional)', tx.time, { placeholder: 'HH:MM', max: 5 })}
      <div ${show('income expense insurance cc_repayment loan_repayment debt_settlement investment transfer adjustment refund interest bank_charge')}>${A.f.select('accountId', 'Bank account', A.accOptions(), tx.accountId)}</div>
      <div ${show('transfer')}>${A.f.select('toAccountId', 'To account', A.accOptions(), tx.toAccountId || (A.S.accounts[1] || {}).id)}</div>
      <div ${show('cc_purchase cc_repayment refund interest bank_charge debt_settlement')}>${A.f.select('cardId', 'Credit card', [['', '— none —']].concat(A.S.cards.map(c => [c.id, c.name])), tx.cardId || (['cc_purchase', 'cc_repayment'].includes(tx.type) ? A.S.cards[0].id : ''), { hint: 'For refunds, interest and fees, choose a card only if it was charged to the card.' })}</div>
      <div ${show('debt_settlement loan_repayment')}>${A.f.select('loanId', 'Loan', [['', '— none —']].concat(A.S.loans.map(l => [l.id, l.name])), tx.loanId || '')}</div>
      <div ${show('expense insurance cc_purchase refund interest bank_charge')}>${A.f.select('categoryId', 'Category', A.catOptions(), tx.categoryId)}</div>
      <div ${show('expense insurance cc_purchase refund reserve_alloc reserve_release')}>${A.f.select('fundId', 'Fund', [['', '— not from a fund —']].concat(A.S.funds.map(f => [f.id, f.name])), tx.fundId || '', { hint: 'Paying from a fund reduces that fund; it is still counted once as expenditure.' })}</div>
      <div ${show('income')}>${A.f.select('incomeKind', 'Income type', [['salary', 'Salary'], ['board_fees', 'Board fees'], ['bonus', 'Bonus'], ['other', 'Other / exceptional income']], tx.incomeKind || 'other', { hint: 'To mark an expected salary, board fee or bonus as received, use "Record receipt" on the Salary page instead.' })}</div>
      <div ${show('adjustment')}>${A.f.select('direction', 'Adjustment', [['increase', 'Increase balance'], ['decrease', 'Decrease balance']], tx.direction || 'decrease')}</div>
      ${A.f.text('merchant', 'Merchant or recipient', tx.merchant)}
      ${A.f.text('description', 'Description', tx.description)}
      ${A.f.select('method', 'Payment method', [['', '—'], ['Debit card', 'Debit card'], ['Bank transfer', 'Bank transfer'], ['Cash withdrawal', 'Cash'], ['Juice / mobile', 'Juice / mobile'], ['Standing order', 'Standing order'], ['Automatic deduction', 'Automatic deduction'], ['Cheque', 'Cheque'], ['Credit card', 'Credit card']], tx.method || '')}
      ${A.f.select('recurrence', 'Classification', [['', '—'], ['recurring', 'Recurring'], ['regular', 'Regular, not fixed'], ['exceptional', 'Exceptional']], tx.recurrence || '')}
      ${A.f.select('obligationId', 'Pays this scheduled item (optional)', [['', '— none —']].concat(openObls.map(o => [o.id, o.name + ' · due ' + FE.fmtDate(o.dueDate)])).concat(tx.obligationId && !openObls.some(o => o.id === tx.obligationId) ? [[tx.obligationId, tx.obligationId]] : []), tx.obligationId || '', { full: true, hint: 'Linking prevents the same bill being counted as unpaid, or paid twice.' })}
      ${A.f.area('notes', 'Notes', tx.notes)}
      ${A.f.check('inOpeningBalance', 'Already reflected in the 1 December opening balance (do not deduct cash again)', tx.inOpeningBalance, { full: true })}
    </div>`;
    const m = A.modal({
      title: existing ? 'Edit transaction' : 'Add transaction', body, submitLabel: existing ? 'Save changes' : 'Add',
      extraActions: existing ? h`<button type="button" class="danger" data-act="del-tx" data-id="${existing.id}">Delete</button><button type="button" data-act="dup-tx" data-id="${existing.id}">Duplicate</button>` : '',
      onMount: form => {
        const sync = () => { const ty = form.type.value; form.querySelectorAll('[data-show]').forEach(el => { const on = el.dataset.show.split(' ').includes(ty); el.hidden = !on; el.querySelectorAll('select,input').forEach(i => { i.disabled = !on; }); }); };
        form.type.addEventListener('change', sync); sync();
      },
      onSubmit: async (d) => {
        const data = { type: d.type, amount: A.money(d.amount), date: A.reqDate(d.date), time: d.time && /^\d{2}:\d{2}$/.test(d.time) ? d.time : undefined, accountId: d.accountId, toAccountId: d.toAccountId, cardId: d.cardId || undefined, loanId: d.loanId || undefined, categoryId: d.categoryId, fundId: d.fundId || undefined, incomeKind: d.incomeKind, direction: d.direction, merchant: d.merchant.trim(), description: d.description.trim(), method: d.method, recurrence: d.recurrence, obligationId: d.obligationId || undefined, notes: d.notes.trim(), inOpeningBalance: d.inOpeningBalance || undefined };
        for (const k of Object.keys(data)) if (data[k] === undefined || data[k] === '') delete data[k];
        if (existing) { for (const k of ['toAccountId', 'cardId', 'loanId', 'fundId', 'incomeKind', 'direction', 'obligationId', 'inOpeningBalance', 'categoryId', 'time', 'merchant', 'description', 'notes', 'method', 'recurrence']) if (!(k in data)) data[k] = undefined; }
        const go = allowDuplicate => A.commit(existing ? 'Transaction updated' : 'Transaction added', S => existing ? FE.updateTransaction(S, existing.id, data) : FE.addTransaction(S, data, { allowDuplicate }), { throwErrors: true });
        try { await go(false); }
        catch (e) {
          if (e.duplicate) { const ok = await A.confirm('Possible duplicate', e.message + ' Add it anyway?', 'Add anyway'); if (ok) await go(true); return; }
          throw e;
        }
      }
    });
    return m;
  };
  A.on('quick-add', () => A.txForm(null, A.ui.lastTx ? { accountId: A.ui.lastTx.accountId } : null));
  A.on('edit-tx', ds => { const tx = A.S.transactions.find(x => x.id === ds.id); if (tx) A.txForm(tx); });
  A.on('dup-tx', ds => { const tx = A.S.transactions.find(x => x.id === ds.id); if (!tx) return; const copy = Object.assign({}, tx); delete copy.id; delete copy.obligationId; delete copy.incomeKey; delete copy.importHash; copy.date = A.today(); A.closeModal(); A.txForm(null, copy); });
  A.on('del-tx', async ds => {
    const tx = A.S.transactions.find(x => x.id === ds.id); if (!tx) return;
    A.closeModal();
    const ok = await A.confirm('Delete transaction?', FE.TX_TYPES[tx.type] + ' of ' + M(tx.amount) + ' on ' + D(tx.date) + (tx.description ? ' (' + tx.description + ')' : '') + '. Every balance, report and forecast will be recalculated.', 'Delete', true);
    if (!ok) return;
    let removed;
    await A.commit('Transaction deleted', S => { removed = FE.deleteTransaction(S, tx.id); }, { undo: () => A.commit('Deletion undone', S => FE.restoreTransaction(S, removed)) });
  });

  A.page('transactions', 'Transactions', 'Daily', function () {
    const f = A.ui.txf || (A.ui.txf = { q: '', type: '', cat: '', acc: '', from: '', to: '', limit: 200 });
    const q = f.q.trim().toLowerCase();
    let list = A.S.transactions.filter(t => (!f.type || t.type === f.type) && (!f.cat || FE.topCategoryId(A.S, t.categoryId) === f.cat || t.categoryId === f.cat) && (!f.acc || t.accountId === f.acc || t.toAccountId === f.acc) && (!f.from || t.date >= f.from) && (!f.to || t.date <= f.to) && (!q || [t.description, t.merchant, t.notes, A.catName(t.categoryId), FE.centsToPlain(t.amount)].join(' ').toLowerCase().includes(q)));
    list = list.slice().sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || '').localeCompare(a.createdAt || ''));
    const totalSpend = list.reduce((a, t) => a + FE.txEffects(t).spend, 0); const totalIn = list.filter(t => t.type === 'income').reduce((a, t) => a + t.amount, 0);
    return h`${pageHead('Transactions', A.S.transactions.length + ' recorded', h`<button data-act="import-csv">Import bank CSV</button><button data-act="export-tx">Export CSV</button><button class="primary" data-act="quick-add">+ Add transaction</button>`)}
    <div class="card"><div class="form-grid filters">
      <label class="f"><span>Search</span><input data-change="txf" data-k="q" value="${f.q}" placeholder="Description, merchant, amount…" aria-label="Search transactions"></label>
      ${A.raw(String(A.f.select('t_type', 'Type', [['', 'All']].concat(Object.entries(FE.TX_TYPES)), f.type)).replace('<select', '<select data-change="txf" data-k="type"'))}
      ${A.raw(String(A.f.select('t_cat', 'Category', [['', 'All']].concat(A.catOptions()), f.cat)).replace('<select', '<select data-change="txf" data-k="cat"'))}
      ${A.raw(String(A.f.select('t_acc', 'Account', [['', 'All']].concat(A.accOptions(true)), f.acc)).replace('<select', '<select data-change="txf" data-k="acc"'))}
      <label class="f"><span>From</span><input type="date" data-change="txf" data-k="from" value="${f.from}"></label>
      <label class="f"><span>To</span><input type="date" data-change="txf" data-k="to" value="${f.to}"></label></div>
      <div class="row small muted">${list.length} shown · expenditure ${M(totalSpend)} · income ${M(totalIn)} <button class="link" data-act="txf-clear">Clear filters</button></div></div>
    <div class="card" style="margin-top:12px"><div class="table-wrap"><table><thead><tr><th>Date</th><th>Description</th><th>Type</th><th>Category</th><th>Account</th><th class="num">Amount</th><th></th></tr></thead><tbody>
      ${list.length ? list.slice(0, f.limit).map(t => { const e = FE.txEffects(t); const cashD = e.cash.reduce((a, c) => a + c.delta, 0); return h`<tr><td class="num">${D(t.date)}</td><td>${t.description || t.merchant || '—'}${t.merchant && t.description ? h`<div class="tiny">${t.merchant}</div>` : ''}${t.inOpeningBalance ? h` ${A.badge('muted', 'In opening balance')}` : ''}${t.obligationId ? h` ${A.badge('info', 'Scheduled')}` : ''}</td><td class="small">${FE.TX_TYPES[t.type]}${t.cardId ? ' · ' + (A.S.cards.find(c => c.id === t.cardId) || {}).name : ''}${t.fundId ? ' · ' + (A.S.funds.find(x => x.id === t.fundId) || {}).name : ''}</td><td class="small">${e.spend || t.type === 'income' ? A.catName(t.categoryId) : '—'}</td><td class="small">${t.type === 'transfer' ? A.accName(t.accountId) + ' → ' + A.accName(t.toAccountId) : (t.accountId ? A.accName(t.accountId) : '—')}</td><td class="num ${cashD > 0 ? 'pos' : ''}">${t.type === 'transfer' || t.type.startsWith('reserve') ? M(t.amount) : (cashD > 0 ? '+' : cashD < 0 ? '−' : '') + M(t.amount)}</td><td class="right"><button class="small" data-act="edit-tx" data-id="${t.id}" aria-label="Edit">Edit</button></td></tr>`; }) : h`<tr><td colspan="7" class="muted center">No transactions${A.S.transactions.length ? ' match the filters' : ' yet — add your first one'}.</td></tr>`}
      </tbody></table></div>${list.length > f.limit ? h`<button data-act="tx-more">Show more</button>` : ''}</div>`;
  });
  A.on('txf', (v, el) => { A.ui.txf[el.dataset.k] = v; A.render(); const n = document.querySelector('[data-k="' + el.dataset.k + '"]'); if (n && el.dataset.k === 'q') { n.focus(); n.setSelectionRange(v.length, v.length); } });
  A.on('txf-clear', () => { A.ui.txf = null; A.render(); });
  A.on('tx-more', () => { A.ui.txf.limit += 500; A.render(); });
  A.on('export-tx', () => { A.download('transactions-' + A.today() + '.csv', '﻿' + FE.transactionsCSV(A.S), 'text/csv;charset=utf-8'); });
  document.addEventListener('input', e => { if (e.target.matches('[data-k="q"]')) { clearTimeout(A._qT); A._qT = setTimeout(() => A.actions.txf(e.target.value, e.target), 250); } });

  // CSV import with column mapping
  A.on('import-csv', () => {
    const m = A.modal({ title: 'Import bank transactions (CSV)', wide: true, submitLabel: 'Import selected', body: h`<p class="small muted">The file is read only inside this browser. Nothing is uploaded. Your online banking credentials are never needed.</p>
      <label class="f"><span>CSV file</span><input type="file" name="file" accept=".csv,text/csv"></label><div id="imp-map"></div><div id="imp-prev"></div>`,
      onMount: form => {
        form.file.addEventListener('change', () => {
          const file = form.file.files[0]; if (!file) return;
          if (file.size > 5 * 1024 * 1024) { m.setError('File larger than 5 MB — split it first.'); return; }
          const rd = new FileReader(); rd.onload = () => {
            try { A.ui.imp = { rows: FE.parseCSV(rd.result) }; } catch (e) { m.setError(e.message); return; }
            const cols = (A.ui.imp.rows[0] || []).map((c, i) => [i, 'Column ' + (i + 1) + ': ' + String(c).slice(0, 30)]); const none = [['', '— not used —']];
            document.getElementById('imp-map').innerHTML = String(h`<div class="form-grid">${A.f.select('m_date', 'Date column', cols, 0)}${A.f.select('m_fmt', 'Date format', [['DMY', 'Day/Month/Year'], ['YMD', 'Year-Month-Day'], ['MDY', 'Month/Day/Year']], 'DMY')}${A.f.select('m_desc', 'Description column', cols, 1)}${A.f.select('m_amount', 'Signed amount column (negative = money out)', none.concat(cols), 2)}${A.f.select('m_debit', 'or Debit column', none.concat(cols), '')}${A.f.select('m_credit', 'and Credit column', none.concat(cols), '')}${A.f.select('m_acc', 'Import into account', A.accOptions(), A.S.accounts[0].id)}${A.f.select('m_cat', 'Category for money out', A.catOptions(), 'uncategorised')}${A.f.check('m_header', 'First row is a header', true)}</div><button type="button" data-act="imp-preview">Preview</button>`);
          }; rd.readAsText(file);
        });
      },
      onSubmit: async d => {
        const p = A.ui.impPreview; if (!p) throw new Error('Preview the import first.');
        const sel = p.rows.filter(r => !r.duplicate);
        if (!sel.length) throw new Error('Nothing new to import — every row is already recorded.');
        await A.commit(sel.length + ' transactions imported', S => { for (const r of sel) FE.addTransaction(S, { date: r.date, amount: r.amount, type: r.direction === 'out' ? 'expense' : 'income', accountId: p.map.accountId, categoryId: r.direction === 'out' ? d.m_cat : undefined, incomeKind: r.direction === 'in' ? 'other' : undefined, description: r.description, importHash: r.hash, method: 'Imported' }, { allowDuplicate: true }); }, { throwErrors: true });
        A.ui.impPreview = null;
      }
    });
  });
  A.on('imp-preview', () => {
    const form = document.querySelector('.modal form'); const d = A.formData(form);
    const map = { date: Number(d.m_date), desc: Number(d.m_desc), amount: d.m_amount === '' ? null : Number(d.m_amount), debit: d.m_debit === '' ? null : Number(d.m_debit), credit: d.m_credit === '' ? null : Number(d.m_credit), dateFmt: d.m_fmt, hasHeader: d.m_header, accountId: d.m_acc };
    const res = FE.buildImport(A.S, A.ui.imp.rows, map); A.ui.impPreview = { rows: res.rows, map };
    document.getElementById('imp-prev').innerHTML = String(h`<h3>Preview: ${res.rows.filter(r => !r.duplicate).length} new, ${res.rows.filter(r => r.duplicate).length} duplicates skipped, ${res.errors.length} unreadable</h3>
      <div class="table-wrap" style="max-height:300px"><table><thead><tr><th>Line</th><th>Date</th><th>Description</th><th class="num">Amount</th><th>Status</th></tr></thead><tbody>${res.rows.slice(0, 300).map(r => h`<tr class="${r.duplicate ? 'muted-row' : ''}"><td>${r.line}</td><td>${D(r.date)}</td><td>${r.description}</td><td class="num ${r.direction === 'in' ? 'pos' : ''}">${r.direction === 'in' ? '+' : '−'}${M(r.amount)}</td><td>${r.duplicate ? 'Duplicate — skipped' : 'New'}</td></tr>`)}${res.errors.slice(0, 50).map(e => h`<tr class="muted-row"><td>${e.line}</td><td colspan="3">${e.raw}</td><td class="neg">${e.reason}</td></tr>`)}</tbody></table></div>
      <p class="tiny">Imported rows are recorded as ordinary expenditure or other income. Review and recategorise them afterwards; link card repayments or transfers by editing them.</p>`);
  });

  // ================================================================ WEEKLY BUDGET
  A.page('weekly', 'Weekly budget', 'Daily', function () {
    const t = A.ctx().today; const mode = A.ui.weekMode || A.S.settings.weekMode;
    const which = A.ui.weekCycle || 'current';
    let cyc = FE.cycleFor(A.S, t); if (which === 'previous') cyc = FE.cycleFor(A.S, FE.addDays(cyc.start, -1));
    const w = FE.weeklyStatus(A.S, t, mode, cyc); const ec = w.cycle;
    const cur = w.currentWeek; const cw = cur || w.weeks[w.weeks.length - 1];
    const maxDay = Math.max.apply(null, Object.values(w.daily).concat([1])); const dailyBudget = w.budget / ec.days;
    const lvl = v => v <= 0 ? '' : v < dailyBudget * 0.5 ? 'h1' : v < dailyBudget ? 'h2' : v < dailyBudget * 2 ? 'h3' : 'h4';
    const cells = []; const firstDow = (FE.dow(ec.start) + 6) % 7;
    for (let i = 0; i < firstDow; i++) cells.push(h`<div class="out"></div>`);
    for (let d = ec.start; d <= ec.end; d = FE.addDays(d, 1)) cells.push(h`<div class="${lvl(w.daily[d] || 0)} ${d === t ? 'today' : ''}" title="${D(d, { weekday: true })}: ${M(w.daily[d] || 0)}"><b>${Number(d.slice(8))}</b><br><span class="num">${w.daily[d] ? FE.fmtMoney(w.daily[d], { plain: true, noDecimals: true }) : ''}</span></div>`);
    return h`${pageHead('Weekly budget', 'Everyday spending: food, leisure, transport and medical. Fixed bills are not spread across weeks.', h`<div class="seg" role="group" aria-label="Week type"><button class="${mode === 'cycle' ? 'on' : ''}" data-act="wk-mode" data-v="cycle">Salary-cycle weeks</button><button class="${mode === 'calendar' ? 'on' : ''}" data-act="wk-mode" data-v="calendar">Monday–Sunday</button></div><div class="seg"><button class="${which === 'current' ? 'on' : ''}" data-act="wk-cyc" data-v="current">Current cycle</button><button class="${which === 'previous' ? 'on' : ''}" data-act="wk-cyc" data-v="previous">Previous</button></div>`)}
    <div class="grid g4">
      <div class="card figure"><div class="label">This week's budget</div><div class="value">${M(cw.allowance)}</div><div class="sub">${D(cw.start)} – ${D(cw.end)} (${cw.days} days)</div></div>
      <div class="card figure"><div class="label">Spent this week</div><div class="value">${M(cw.spent)}</div><div class="sub ${cw.remaining < 0 ? 'neg' : ''}">${cw.remaining >= 0 ? M(cw.remaining) + ' left' : M(-cw.remaining) + ' over'}</div></div>
      <div class="card figure"><div class="label">Since payday</div><div class="value">${M(w.spentToDate)}</div><div class="sub">Expected by now: ${M(w.expected)} · <span class="${w.variance > 0 ? 'neg' : 'pos'}">${w.variance > 0 ? M(w.variance) + ' over pace' : M(-w.variance) + ' under pace'}</span></div></div>
      <div class="card figure"><div class="label">Forecast by next salary ${A.badge('projected')}</div><div class="value ${w.forecastByEnd > w.budget ? 'neg' : ''}">${M(w.forecastByEnd)}</div><div class="sub">Budget ${M(w.budget)} · pace ${w.pace}%</div></div>
    </div>
    ${ec.partial ? A.alertBox('info', 'First cycle is partial', 'Your records start on ' + D(ec.start) + ', so this cycle\'s budget is prorated to ' + ec.days + ' of ' + ec.fullDays + ' days.') : ''}
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>Weeks in this cycle</h2>${A.barPairs(w.weeks.map(x => ({ label: 'Week ' + x.index + ' · ' + D(x.start) + ' – ' + D(x.end) + (x === cur ? ' (current)' : ''), a: x.allowance, b: x.spent })))}
        ${A.explain(h`<p>Weekly allowance = cycle budget (${M(w.budget)}) × days in the week ÷ ${ec.days} days in the cycle. Allowances are allocated cumulatively so they add up exactly to the cycle budget; the final partial week receives a prorated share.</p>`)}</div>
      <div class="card"><h2>Daily spending</h2><div class="heat">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => h`<div class="hd">${d}</div>`)}${cells}</div>
        <div class="legend"><span><i style="background:var(--heat-1);height:10px"></i>under half a day's budget</span><span><i style="background:var(--heat-2);height:10px"></i>under a day's budget (${M(dailyBudget, { noDecimals: true })})</span><span><i style="background:var(--heat-3);height:10px"></i>up to double</span><span><i style="background:var(--heat-4);height:10px"></i>more</span></div></div>
    </div>
    <div class="card" style="margin-top:14px"><h2>By category</h2><div class="table-wrap"><table><thead><tr><th>Category</th><th class="num">Cycle budget</th><th class="num">Spent</th><th class="num">Expected by now</th><th class="num">Remaining</th><th class="num">Per day left</th><th>Status</th></tr></thead><tbody>
      ${w.perCat.map(c => h`<tr><td>${c.name}</td><td class="num">${M(c.budget)}</td><td class="num">${M(c.spent)}</td><td class="num">${M(c.expected)}</td><td class="num ${c.remaining < 0 ? 'neg' : ''}">${M(c.remaining)}</td><td class="num">${M(c.perDay)}</td><td>${({ ok: A.badge('good', 'On track'), ahead: A.badge('warn', 'Ahead of pace'), high: A.badge('warn', c.pctUsed + '% used'), over: A.badge('bad', 'Over budget') })[c.level]}</td></tr>`)}
      <tr class="total"><td>Total</td><td class="num">${M(w.budget)}</td><td class="num">${M(w.spentToDate)}</td><td class="num">${M(w.expected)}</td><td class="num">${M(w.budget - w.spentToDate)}</td><td></td><td></td></tr></tbody></table></div>
      <p class="tiny">Warnings are contextual: 75% used late in a cycle is normal; 75% used in the first week is flagged.</p></div>
    <div class="card" style="margin-top:14px"><h2>Comparison with previous weeks</h2>${prevWeeks(t, mode)}</div>`;
  });
  function prevWeeks(t, mode) {
    const rows = []; let d = t;
    for (let i = 0; i < 3; i++) { const c = FE.cycleFor(A.S, d); const w = FE.weeklyStatus(A.S, t, mode, c); w.weeks.forEach(x => { if (x.start <= t) rows.push(x); }); d = FE.addDays(c.start, -1); if (d < A.S.meta.openingDate) break; }
    rows.sort((a, b) => a.start < b.start ? 1 : -1);
    return h`<div class="table-wrap"><table><thead><tr><th>Week</th><th class="num">Allowance</th><th class="num">Spent</th><th class="num">Difference</th></tr></thead><tbody>${rows.slice(0, 10).map(x => h`<tr><td>${D(x.start)} – ${D(x.end)}</td><td class="num">${M(x.allowance)}</td><td class="num">${M(x.spent)}</td><td class="num ${x.remaining < 0 ? 'neg' : 'pos'}">${M(x.remaining)}</td></tr>`)}</tbody></table></div>`;
  }
  A.on('wk-mode', ds => { A.ui.weekMode = ds.v; A.render(); });
  A.on('wk-cyc', ds => { A.ui.weekCycle = ds.v; A.render(); });

  // ================================================================ SALARY CYCLE
  A.page('salary', 'Salary and income', 'Daily', function () {
    const t = A.ctx().today; const cyc = A.ctx().safe.cycle; const year = A.ui.salYear || Number(t.slice(0, 4));
    const months = []; for (let m = 1; m <= 12; m++) months.push(year + '-' + String(m).padStart(2, '0'));
    const hist = A.S.salaryHistory.slice().sort((a, b) => a.effectiveMonth < b.effectiveMonth ? 1 : -1);
    const est = A.S.salaryHistory.filter(e => e.status === 'estimated' && e.basicNew).sort((a, b) => a.effectiveMonth < b.effectiveMonth ? 1 : -1)[0] || null;
    const nov = est ? A.S.salaryHistory.filter(e => e.status === 'confirmed' && e.earnings && e.effectiveMonth < est.effectiveMonth).sort((a, b) => a.effectiveMonth < b.effectiveMonth ? 1 : -1)[0] : null;
    const pension = nov ? (nov.deductions['Pension contribution'] || 0) : 0, fps = nov ? (nov.deductions['Civil Service FPS'] || 0) : 0, basic = nov ? (nov.earnings['Basic salary'] || 1) : 1;
    const incBasic = nov ? est.basicNew - basic : 0; const incPension = FE.divRound(incBasic * pension, basic), incFps = FE.divRound(incBasic * fps, basic);
    const preTax = nov ? nov.net + incBasic - incPension - incFps : null;
    return h`${pageHead('Salary and income', 'Budgeting runs from one salary date to the day before the next.', h`<button data-act="add-salary">Enter a new payslip</button>`)}
    <div class="grid g3">
      <div class="card"><h2>Current cycle</h2>${A.kv([['Commenced', D(cyc.start, { weekday: true })], ['Closes', D(cyc.end, { weekday: true })], ['Next salary', D(cyc.nextSalary, { weekday: true })], ['Length', cyc.days + ' days'], ['Elapsed / remaining', cyc.elapsed + ' / ' + cyc.remaining + ' days']])}</div>
      <div class="card"><h2>Net salary in use</h2>${A.kv(hist.slice(0, 3).map(e => [FE.fmtYm(e.effectiveMonth) + ' onwards', h`${M(e.net)} ${A.badge(e.status === 'confirmed' ? 'confirmed' : 'estimated')}`]))}<p class="tiny">Payroll deductions (Mutual Aid, car loan, LIC, pension) are already removed from net salary and are never deducted again.</p></div>
      <div class="card"><h2>${est ? FE.fmtYm(est.effectiveMonth) : 'Salary'} estimate check</h2>${nov ? A.kv([['Basic increase', M(incBasic)], ['Less pension (6.0%) and FPS (2.0%) on the increase*', '−' + M(incPension + incFps)], ['Net before any extra PAYE', M(preTax)], ['Your estimate', M(est ? est.net : null)], ['Implied extra PAYE / other changes', M(preTax - (est ? est.net : 0)), true]]) : ''}${nov ? '' : h`<p class="muted small">Add an estimated salary record with the new basic salary to see this check.</p>`}<p class="tiny">*Assumes pension and FPS stay at their previous ratios to basic, and the social contribution allowance and deduction rise equally. No PAYE rate is assumed — enter the actual payslip when received.</p></div>
    </div>
    <div class="card" style="margin-top:14px"><div class="row between"><h2 style="margin:0">Salary calendar ${year}</h2><div class="row"><button class="small" data-act="sal-year" data-v="${year - 1}">◀ ${year - 1}</button><button class="small" data-act="sal-year" data-v="${year + 1}">${year + 1} ▶</button></div></div>
      <div class="table-wrap"><table><thead><tr><th>Payroll month</th><th>Salary date</th><th>Basis</th><th class="num">Expected net</th><th>Status</th><th></th></tr></thead><tbody>
      ${months.map(ym => { const sd = FE.salaryDate(A.S, ym); const inc = FE.incomeExpectations(A.S, ym, ym).find(e => e.kind === 'salary'); const st = FE.incomeEventState(inc, t); return h`<tr><td>${FE.fmtYm(ym)}</td><td class="num">${D(sd.date, { weekday: true })}</td><td class="small">${({ confirmed: A.badge('confirmed'), override: A.badge('unconfirmed', 'Manual'), rule: A.badge('projected', 'Rule'), 'december-estimate': A.badge('estimated', 'December estimate') })[sd.source]} ${sd.note}</td><td class="num">${st === 'received' ? M(inc.ev.amountReceived) : h`<span class="estimated-val">${M(inc.amount)}</span>`}</td><td>${A.statusBadge(st)}</td><td class="right">${st !== 'received' && st !== 'in-opening' ? h`<button class="small" data-act="sal-date" data-ym="${ym}">Set date</button> <button class="small" data-act="receive" data-key="salary:${ym}" data-amt="${inc.amount}" data-date="${inc.date}">Record receipt</button>` : ''}</td></tr>`; })}
      </tbody></table></div><p class="tiny">Dates are generated from the rules (26th; Saturday → preceding working day; Sunday → following working day; holiday → ${A.S.settings.holidayRule} working day; December → ${A.S.settings.decemberRule === 'early' ? 'estimated ' + A.S.settings.decemberDay + ' December or earlier' : 'normal rule'}). Change the rules in Settings; confirm actual dates here.</p></div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>Board fees and bonus</h2>${A.incomeTable(FE.incomeExpectations(A.S, FE.maxDate(FE.ymAdd(FE.ymOf(t), -3), FE.ymOf(A.S.meta.openingDate)), FE.ymAdd(FE.ymOf(t), 2)).filter(e => e.kind !== 'salary'), t)}
        <p class="tiny">Board fees are expected around the ${A.S.settings.boardFeeDay === 'month-end' ? 'end of each month' : A.S.settings.boardFeeDay + 'th'} for forecasting only. They are cash only once recorded. Tax treatment of board fees is not modelled — confirm it separately.</p>
        <button class="small" data-act="add-other-income">Record exceptional income</button></div>
      <div class="card"><h2>Salary history</h2><div class="table-wrap"><table><thead><tr><th>From</th><th class="num">Net</th><th>Status</th><th>Source</th><th></th></tr></thead><tbody>${hist.map(e => { const pt = FE.payslipTotals(e); return h`<tr><td>${FE.fmtYm(e.effectiveMonth)}</td><td class="num">${M(e.net)}</td><td>${A.badge(e.status === 'confirmed' ? 'confirmed' : 'estimated')}</td><td class="small">${e.source}${pt ? h`<div class="tiny">Gross ${M(pt.gross)} − deductions ${M(pt.deductions)} ${pt.consistent ? '✓' : '⚠ mismatch'}</div>` : ''}</td><td><button class="small" data-act="view-salary" data-id="${e.id}">View</button></td></tr>`; })}</tbody></table></div>
        <p class="tiny">Entering a new payslip adds a record from its month onwards; earlier months and recorded receipts are unchanged.</p></div>
    </div>
    <div class="card" style="margin-top:14px"><h2>Salary simulator</h2>${salarySim()}</div>`;
  });
  function salarySim() {
    const v = A.ui.salSim != null ? A.ui.salSim : FE.expectedNetSalary(A.S, FE.ymAdd(FE.ymOf(A.today()), 1)).amount;
    const base = FE.monthlyBudgetSummary(A.S, '2027-02'); const alt = FE.monthlyBudgetSummary(A.S, '2027-02', { netSalary: v, netSalaryFrom: '2027-01' });
    return h`<div class="row"><label class="f" style="width:220px"><span>Net salary per month (Rs)</span><input data-change="sal-sim" value="${FE.centsToPlain(v)}" inputmode="decimal"></label><span class="small muted">Compared with the current assumption of ${M(base.salary)}.</span></div>
      ${A.kv([['Monthly savings', h`${M(alt.savings)} <span class="tiny">(${alt.savings - base.savings >= 0 ? '+' : ''}${M(alt.savings - base.savings)})</span>`], ['Savings over 12 months', M(alt.savings * 12)], ['Months to accumulate the current settlement estimate', alt.savings > 0 ? Math.ceil(FE.payoffAt(FE.loanById(A.S, 'ma'), A.today()).amount / alt.savings) + ' months (before reserves and timing)' : 'Not reachable']])}<p class="tiny">For full timing-aware settlement dates, use the Financial Simulator.</p>`;
  }
  A.on('sal-sim', v => { const c = FE.parseMoney(v); if (c != null && c > 0) { A.ui.salSim = c; A.render(); } });
  A.on('sal-year', ds => { A.ui.salYear = Number(ds.v); A.render(); });
  A.on('sal-date', ds => {
    const sd = FE.salaryDate(A.S, ds.ym);
    A.modal({ title: 'Salary date — ' + FE.fmtYm(ds.ym), body: h`${A.f.date('date', 'Salary date', sd.date)}${A.f.check('confirmed', 'This date is confirmed (e.g. official payroll notice)', sd.source === 'confirmed')}${A.f.text('note', 'Note', '')}${sd.source !== 'rule' ? A.f.check('clear', 'Remove override and use the rule again', false) : ''}`,
      onSubmit: d => A.commit('Salary date saved', S => { if (d.clear) delete S.salaryDates[ds.ym]; else S.salaryDates[ds.ym] = { date: A.reqDate(d.date), confirmed: d.confirmed, note: d.note }; FE.audit(S, 'update', 'salary-date', ds.ym, 'Salary date ' + ds.ym + ' → ' + (d.clear ? 'rule' : d.date)); }, { throwErrors: true }) });
  });
  A.on('receive', ds => {
    const kind = ds.key.split(':')[0];
    A.modal({ title: 'Record receipt — ' + ds.key.replace('salary:', 'Salary ').replace('board:', 'Board fees ').replace('bonus:', 'Bonus '), body: h`<div class="form-grid">${A.f.money('amount', 'Amount actually received (Rs)', Number(ds.amt), { hint: 'Enter the actual net amount credited.' })}${A.f.date('date', 'Date received', ds.date > A.today() ? A.today() : ds.date)}${A.f.select('accountId', 'Account credited', A.accOptions(), A.S.accounts[0].id)}${A.f.text('notes', 'Notes', '')}</div>${kind === 'salary' ? h`<p class="tiny">The salary date for this month will be marked confirmed.</p>` : ''}`,
      onSubmit: d => A.commit('Income recorded', S => FE.receiveIncome(S, ds.key, { amount: A.money(d.amount), date: A.reqDate(d.date), accountId: d.accountId, notes: d.notes }), { throwErrors: true }) });
  });
  A.on('edit-income', ds => {
    const ev = A.S.incomeEvents[ds.key] || {};
    A.modal({ title: 'Expected income — ' + ds.key, body: h`<div class="form-grid">${A.f.money('amount', 'Expected amount (blank = model)', ev.expectedAmount)}${A.f.date('date', 'Expected date (blank = rule)', ev.expectedDate)}${A.f.select('status', 'Status', [['', 'Expected'], ['cancelled', 'Will not be received']], ev.status === 'cancelled' ? 'cancelled' : '')}</div>`,
      onSubmit: d => A.commit('Expected income updated', S => FE.setIncomeEvent(S, ds.key, { expectedAmount: A.money(d.amount, 'Amount', { optional: true }), expectedDate: d.date || null, status: d.status || undefined }), { throwErrors: true }) });
  });
  A.on('add-other-income', () => A.txForm(null, { type: 'income', incomeKind: 'other', recurrence: 'exceptional' }));
  A.on('view-salary', ds => {
    const e = A.S.salaryHistory.find(x => x.id === ds.id); const pt = FE.payslipTotals(e);
    A.modal({ title: 'Salary record — from ' + FE.fmtYm(e.effectiveMonth), cancelLabel: 'Close', body: h`${A.badge(e.status === 'confirmed' ? 'confirmed' : 'estimated')} <span class="small">${e.source}</span>${e.earnings ? h`<h3>Earnings</h3>${A.kv(Object.entries(e.earnings).map(([k, v]) => [k, M(v)]).concat([['Gross salary', M(pt.gross), true]]))}<h3>Deductions</h3>${A.kv(Object.entries(e.deductions).map(([k, v]) => [k, M(v)]).concat([['Total deductions', M(pt.deductions), true]]))}` : ''}<h3>Net</h3>${A.kv([['Net salary', M(e.net), true]])}${e.note ? h`<p class="small">${e.note}</p>` : ''}` });
  });
  A.on('add-salary', () => {
    const lines = ['Basic salary', 'PRB travelling allowance', 'Mobile telephone allowance', 'Internet allowance', 'Duty remitted car allowance', 'Social contribution allowance', 'Other earnings'];
    const ded = ['Civil Service FPS', 'Pension contribution', 'LIC of India', 'Government commission', 'APS Union', 'Mutual Aid loan repayment', 'Social contribution', 'PAYE', 'Electric vehicle loan interest', 'Motor car advance repayment', 'Other deductions'];
    A.modal({ title: 'Enter a payslip', wide: true, body: h`<div class="form-grid">${A.f.month('effectiveMonth', 'Applies from payroll month', FE.ymOf(A.today()))}${A.f.select('status', 'Status', [['confirmed', 'Confirmed (actual payslip)'], ['estimated', 'Estimate']], 'confirmed')}${A.f.text('source', 'Source', 'Payslip')}${A.f.check('includesMutualAid', 'Net salary is after the Mutual Aid deduction', true)}</div>
      <p class="small muted">Either fill the lines (net is computed and checked) or enter only the net salary.</p><div class="grid g2"><div><h3>Earnings</h3>${lines.map((l, i) => A.f.money('e' + i, l, null))}</div><div><h3>Deductions</h3>${ded.map((l, i) => A.f.money('d' + i, l, null))}</div></div>${A.f.money('net', 'Net salary (Rs)', null, { hint: 'Leave blank to compute from the lines above.' })}`,
      onSubmit: d => A.commit('Salary record added — projections updated', S => {
        const earnings = {}, deductions = {}; let any = false;
        lines.forEach((l, i) => { const v = A.money(d['e' + i], l, { optional: true }); if (v) { earnings[l] = v; any = true; } });
        ded.forEach((l, i) => { const v = A.money(d['d' + i], l, { optional: true }); if (v) deductions[l] = v; });
        FE.addSalaryEntry(S, { effectiveMonth: d.effectiveMonth, status: d.status, source: d.source, includesMutualAid: d.includesMutualAid, earnings: any ? earnings : null, deductions: any ? deductions : null, net: A.money(d.net, 'Net salary', { optional: true }) });
      }, { throwErrors: true })
    });
  });

  // ================================================================ PAYMENTS CALENDAR
  A.page('calendar', 'Payments calendar', 'Daily', function () {
    const t = A.ctx().today; const ym = A.ui.calYm || FE.ymOf(t); const range = A.ui.calRange || 30;
    const H = FE.holidayMap(A.S);
    const events = {};
    const add = (d, e) => { (events[d] = events[d] || []).push(e); };
    for (const o of A.S.obligations.concat(FE.virtualObligations(A.S, ym, ym))) { if (FE.ymOf(o.dueDate) !== ym) continue; const st = FE.obligationStatus(A.S, o, t); add(o.dueDate, { label: o.name, cls: st.status === 'paid' || st.status === 'nil' ? 'paid' : st.status === 'overdue' ? 'overdue' : st.status === 'failed' ? 'failed' : st.status === 'due-today' ? 'due' : '', amt: st.outstanding, id: o.id }); }
    for (const e of FE.incomeExpectations(A.S, ym, ym)) { const st = FE.incomeEventState(e, t); if (st === 'in-opening') continue; add(st === 'received' ? e.ev.receivedDate : e.date, { label: e.label.split(' — ')[0], cls: 'income ' + (st === 'received' ? '' : 'est'), amt: st === 'received' ? e.ev.amountReceived : e.amount }); }
    const ma = FE.loanById(A.S, 'ma'); if (ma && !ma.settlement) for (const r of FE.schedule(ma, FE.addDays(ym + '-01', -1), 2)) if (FE.ymOf(r.date) === ym) add(r.date, { label: 'Mutual Aid instalment (payroll)', cls: 'est', amt: r.payment });
    const first = ym + '-01'; const lead = (FE.dow(first) + 6) % 7; const dim = FE.daysInMonth(ym);
    const cells = []; for (let i = 0; i < lead; i++) cells.push(h`<div class="other"></div>`);
    for (let d = 1; d <= dim; d++) { const ds = FE.dayOf(ym, d); cells.push(h`<div class="${H[ds] ? 'hol' : ''} ${ds === t ? 'isToday' : ''}"><div class="dn"><span>${d}</span>${H[ds] ? h`<span title="${H[ds]}">●</span>` : ''}</div>${(events[ds] || []).map(e => h`<span class="ev ${e.cls}" title="${e.label} ${e.amt == null ? '(amount not entered)' : FE.fmtMoney(e.amt)}">${e.label}</span>`)}</div>`); }
    const upcoming = FE.openObligations(A.S, t, FE.addDays(t, range));
    const incUp = FE.incomeExpectations(A.S, FE.ymOf(t), FE.ymOf(FE.addDays(t, range))).filter(e => { const st = FE.incomeEventState(e, t); return (st === 'expected' || st === 'delayed') && e.date <= FE.addDays(t, range); });
    return h`${pageHead('Payments calendar', 'Salary, deductions, bills, investment contributions, loan instalments and bonus dates.', h`<button data-act="add-oneoff">Add one-off payment</button><button data-act="add-schedule">Add recurring payment</button>`)}
    <div class="card"><div class="row between"><button class="small" data-act="cal-ym" data-v="${FE.ymAdd(ym, -1)}">◀ ${FE.fmtYm(FE.ymAdd(ym, -1))}</button><h2 style="margin:0">${FE.fmtYm(ym)}</h2><button class="small" data-act="cal-ym" data-v="${FE.ymAdd(ym, 1)}">${FE.fmtYm(FE.ymAdd(ym, 1))} ▶</button></div>
      <div class="cal" style="margin-top:10px">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => h`<div class="dh">${d}</div>`)}${cells}</div>
      <div class="legend"><span><i style="background:var(--good)"></i>Income</span><span><i style="background:var(--warn)"></i>Due today</span><span><i style="background:var(--bad)"></i>Overdue / failed</span><span><i style="background:var(--border-strong)"></i>Upcoming</span><span>Struck through = paid · italic = expected · red date = public holiday</span></div></div>
    <div class="card" style="margin-top:14px"><div class="row between"><h2 style="margin:0">Outstanding in the next ${range} days</h2><div class="seg">${[7, 14, 30, 90].map(n => h`<button class="${n === range ? 'on' : ''}" data-act="cal-range" data-v="${n}">${n} days</button>`)}</div></div>
      ${upcoming.length ? h`<div class="table-wrap"><table><thead><tr><th>Due</th><th>Payment</th><th>Method</th><th>Account</th><th class="num">Outstanding</th><th>Status</th><th></th></tr></thead><tbody>${upcoming.map(o => h`<tr><td class="num">${D(o.dueDate)}</td><td>${o.name}${o.important ? h` ${A.badge('warn', 'Important')}` : ''}</td><td class="small">${o.kind === 'auto' ? 'Automatic' : 'Manual'}</td><td class="small">${A.accName(o.accountId)}</td><td class="num">${o.outstanding == null ? h`<span class="neg">Not entered</span>` : M(o.outstanding)}</td><td>${A.statusBadge(o.status)}</td><td class="right"><button class="small" data-act="pay-obl" data-id="${o.id}">Record payment</button> <button class="small" data-act="obl-menu" data-id="${o.id}">More</button></td></tr>`)}</tbody></table></div>` : h`<p class="muted">Nothing outstanding.</p>`}
      <h3>Expected income in this period</h3>${incUp.length ? A.kv(incUp.map(e => [D(e.date) + ' · ' + e.label, h`<span class="estimated-val">${M(e.amount)}</span>`])) : h`<p class="muted small">None.</p>`}</div>
    <div class="card" style="margin-top:14px"><h2>Recurring payment rules</h2><div class="table-wrap"><table><thead><tr><th>Payment</th><th>Timing</th><th class="num">Amount</th><th>Account</th><th>Active</th><th></th></tr></thead><tbody>${A.S.schedules.map(s => h`<tr><td>${s.name}</td><td class="small">${({ 'first-working': '1st (next working day)', 'month-end': 'By month-end', day: 'Day ' + s.day })[s.rule]} · ${s.kind === 'auto' ? 'automatic' : 'manual'}</td><td class="num">${s.amount == null ? h`<span class="neg">Variable — enter monthly</span>` : M(s.amount)}</td><td class="small">${A.accName(s.accountId)}</td><td>${s.active ? 'Yes' : 'No'}${s.endMonth ? ' (to ' + s.endMonth + ')' : ''}</td><td class="right"><button class="small" data-act="edit-schedule" data-id="${s.id}">Edit</button></td></tr>`)}</tbody></table></div>
      <p class="tiny">Each rule creates one payment per month, keyed by rule and month, so reminders and month-end transitions never duplicate it. Editing a rule changes future unpaid months only.</p></div>`;
  });
  A.on('cal-ym', ds => { A.ui.calYm = ds.v; A.render(); });
  A.on('cal-range', ds => { A.ui.calRange = Number(ds.v); A.render(); });
  A.on('pay-obl', ds => {
    const o = A.S.obligations.find(x => x.id === ds.id); if (!o) return; const st = FE.obligationStatus(A.S, o, A.today());
    A.modal({ title: 'Record payment — ' + o.name, body: h`<p class="small">Due ${D(o.dueDate)} · ${st.outstanding == null ? 'amount not yet entered' : 'outstanding ' + M(st.outstanding)}${st.paid ? ' · already paid ' + M(st.paid) : ''}</p><div class="form-grid">${A.f.money('amount', 'Amount paid (Rs)', st.outstanding)}${A.f.date('date', 'Date paid', A.today() < o.dueDate && o.kind === 'auto' ? o.dueDate : A.today())}${A.f.select('accountId', 'From account', A.accOptions(), o.accountId)}${A.f.text('notes', 'Notes', '')}
      ${A.f.check('inOpeningBalance', 'Already taken before the opening balance was recorded (do not deduct again)', false, { full: true })}</div><p class="tiny">${o.amountMode === 'card-balance' ? 'Settling the card reduces its outstanding balance; it is not counted as expenditure because the purchases were already recorded or pre-date these records.' : o.type === 'investment' ? 'Recorded as an investment contribution, not as consumption.' : ''}</p>`,
      onSubmit: d => A.commit('Payment recorded', S => FE.recordObligationPayment(S, o.id, { amount: A.money(d.amount), date: A.reqDate(d.date), accountId: d.accountId, notes: d.notes, inOpeningBalance: d.inOpeningBalance }), { throwErrors: true }) });
  });
  A.on('obl-menu', ds => {
    const o = A.S.obligations.find(x => x.id === ds.id); if (!o) return;
    A.modal({ title: o.name, body: h`<div class="form-grid">${A.f.money('amount', 'Amount for this month (Rs)', o.amount, { hint: o.amountMode === 'card-balance' ? 'Follows the card balance automatically.' : 'Changes this month only.' })}${A.f.date('dueDate', 'Due date', o.dueDate)}${A.f.select('accountId', 'Account', A.accOptions(), o.accountId)}${A.f.select('status', 'Status', [['open', 'Open'], ['failed', 'Failed (e.g. insufficient funds)'], ['cancelled', 'Cancelled — not payable']], o.status)}${A.f.text('note', 'Note', o.note || '')}</div>`,
      onSubmit: d => A.commit('Payment updated', S => { if (o.amountMode !== 'card-balance') FE.updateObligation(S, o.id, { amount: A.money(d.amount, 'Amount', { optional: true }), dueDate: d.dueDate, accountId: d.accountId }); else FE.updateObligation(S, o.id, { dueDate: d.dueDate, accountId: d.accountId }); if (d.status !== o.status) FE.setObligationStatus(S, o.id, d.status, d.note); }, { throwErrors: true }) });
  });
  A.on('add-oneoff', () => {
    A.modal({ title: 'Add one-off payment', body: h`<div class="form-grid">${A.f.text('name', 'Description', '', { required: true })}${A.f.money('amount', 'Amount (Rs)', null)}${A.f.date('dueDate', 'Due date', A.today())}${A.f.select('categoryId', 'Category', A.catOptions(), 'exceptional')}${A.f.select('accountId', 'Account', A.accOptions(), A.S.accounts[0].id)}${A.f.select('fundId', 'Paid from fund', [['', '— none —']].concat(A.S.funds.map(f => [f.id, f.name])), '')}${A.f.check('important', 'Important — warn if unpaid', false)}</div>`,
      onSubmit: d => A.commit('One-off payment added', S => FE.addOneOffObligation(S, { name: d.name.trim(), amount: A.money(d.amount), dueDate: A.reqDate(d.dueDate, 'Due date'), categoryId: d.categoryId, accountId: d.accountId, fundId: d.fundId || null, important: d.important }), { throwErrors: true }) });
  });
  function scheduleForm(s) {
    const isNew = !s; s = s || { name: '', kind: 'manual', rule: 'month-end', day: 1, amount: null, type: 'expense', accountId: A.S.accounts[0].id, categoryId: 'subscriptions', startMonth: FE.ymOf(A.today()), active: true };
    A.modal({ title: isNew ? 'Add recurring payment' : 'Edit recurring payment', body: h`<div class="form-grid">${A.f.text('name', 'Name', s.name)}${A.f.money('amount', 'Amount (Rs) — blank if it varies', s.amount)}${A.f.select('kind', 'Method', [['manual', 'Manual payment'], ['auto', 'Automatic deduction']], s.kind)}${A.f.select('rule', 'Timing', [['first-working', '1st of month (next working day)'], ['month-end', 'By month-end'], ['day', 'Specific day of month']], s.rule)}${A.f.number('day', 'Day (if specific)', s.day, { min: 1, max: 31 })}${A.f.select('type', 'Type', [['expense', 'Ordinary expenditure'], ['insurance', 'Insurance premium'], ['investment', 'Investment contribution'], ['loan_repayment', 'Loan repayment'], ['cc_repayment', 'Credit card repayment']], s.type)}${A.f.select('accountId', 'Account', A.accOptions(), s.accountId)}${A.f.select('categoryId', 'Category', [['', '—']].concat(A.catOptions()), s.categoryId || '')}${A.f.month('startMonth', 'First month', s.startMonth)}${A.f.month('endMonth', 'Last month (optional)', s.endMonth || '')}${A.f.check('active', 'Active', s.active)}${A.f.check('important', 'Important — warn if unpaid', s.important)}</div>
      <p class="tiny">Linking a category means that category's budget is protected through these payments, not counted a second time.</p>`,
      onSubmit: d => A.commit(isNew ? 'Recurring payment added' : 'Recurring payment updated', S => {
        const ch = { name: d.name.trim() || 'Payment', amount: A.money(d.amount, 'Amount', { optional: true }), kind: d.kind, rule: d.rule, day: Number(d.day) || 1, type: d.type, accountId: d.accountId, categoryId: d.categoryId || null, startMonth: d.startMonth || FE.ymOf(A.today()), endMonth: d.endMonth || null, active: d.active, important: d.important };
        if (ch.type === 'cc_repayment' && !s.cardId) throw new Error('Credit card repayment rules are managed on the Debts page.');
        if (isNew) FE.addSchedule(S, ch); else FE.updateSchedule(S, s.id, ch, A.today());
        FE.ensureObligations(S, FE.addDays(A.today(), 100));
      }, { throwErrors: true }) });
  }
  A.on('add-schedule', () => scheduleForm(null));
  A.on('edit-schedule', ds => scheduleForm(A.S.schedules.find(s => s.id === ds.id)));

  // ================================================================ BANK ACCOUNTS
  A.page('accounts', 'Bank accounts', 'Money', function () {
    const t = A.ctx().today; const b = FE.balances(A.S, t);
    return h`${pageHead('Bank accounts', 'Individual and consolidated balances. Transfers between your accounts are neither income nor expenditure.', h`<button data-act="transfer">Transfer between accounts</button><button data-act="add-account">Add account</button>`)}
    <div class="grid g4">${A.S.accounts.filter(a => !a.archived).map(a => h`<div class="card figure"><div class="label">${a.name}</div><div class="value">${M(b.byAccount[a.id] || 0)}</div><div class="sub">${a.purpose || 'No purpose set'}</div><div class="row" style="margin-top:8px"><button class="small" data-act="edit-account" data-id="${a.id}">Rename / purpose</button><button class="small" data-act="reconcile" data-id="${a.id}">Reconcile</button></div></div>`)}
      <div class="card figure hero"><div class="label">Consolidated ${A.badge('actual')}</div><div class="value">${M(b.total)}</div><div class="sub">Opening total ${M(A.S.accounts.reduce((s, a) => s + a.openingBalance, 0))} on ${D(A.S.meta.openingDate)}</div></div></div>
    <div class="card" style="margin-top:14px"><h2>Reconciliation history</h2>${A.S.reconciliations.length ? h`<div class="table-wrap"><table><thead><tr><th>Date</th><th>Account</th><th class="num">Opening</th><th class="num">Income</th><th class="num">Payments</th><th class="num">Transfers in/out</th><th class="num">Expected</th><th class="num">Actual</th><th class="num">Difference</th><th></th></tr></thead><tbody>${A.S.reconciliations.slice().reverse().map(r => h`<tr><td>${D(r.date)}</td><td>${A.accName(r.accountId)}</td><td class="num">${M(r.opening)}</td><td class="num">${M(r.income)}</td><td class="num">${M(r.payments)}</td><td class="num">${M(r.transfersIn)} / ${M(r.transfersOut)}</td><td class="num">${M(r.expected)}</td><td class="num">${M(r.actual)}</td><td class="num ${r.difference ? 'neg' : 'pos'}">${M(r.difference)}</td><td>${r.difference && !r.resolved ? h`<button class="small" data-act="rec-adjust" data-id="${r.id}">Adjust with explanation</button>` : r.difference ? 'Adjusted' : 'Matched'}</td></tr>`)}</tbody></table></div>` : h`<p class="muted">No reconciliations yet. Use "Reconcile" on an account and enter the balance shown by your bank.</p>`}
      <p class="tiny">Reconciliation never edits past transactions. A difference stays visible until you find the missing entry or record a deliberate, explained adjustment.</p></div>`;
  });
  A.on('transfer', () => A.txForm(null, { type: 'transfer', accountId: A.S.accounts[0].id, toAccountId: (A.S.accounts[1] || A.S.accounts[0]).id }));
  A.on('add-account', () => A.modal({ title: 'Add account', body: h`<div class="form-grid">${A.f.text('name', 'Name', '')}${A.f.text('purpose', 'Purpose', '')}${A.f.money('opening', 'Opening balance (Rs)', 0)}${A.f.date('date', 'Balance date', A.today())}</div>`,
    onSubmit: d => A.commit('Account added', S => { const a = { id: FE.uid('acc'), name: d.name.trim() || 'New account', purpose: d.purpose.trim(), openingBalance: A.money(d.opening, 'Opening balance', { allowNegative: true }), openingDate: A.reqDate(d.date), archived: false }; S.accounts.push(a); FE.audit(S, 'create', 'account', a.id, 'Added account ' + a.name, null, a); }, { throwErrors: true }) }));
  A.on('edit-account', ds => { const a = A.S.accounts.find(x => x.id === ds.id); A.modal({ title: 'Account — ' + a.name, body: h`<div class="form-grid">${A.f.text('name', 'Name', a.name)}${A.f.text('purpose', 'Purpose', a.purpose)}${A.f.check('archived', 'Archive (hide; history kept)', a.archived)}</div><p class="tiny">The opening balance (${M(a.openingBalance)} on ${D(a.openingDate)}) is changed only through an explained balance adjustment, so history stays auditable.</p>`,
    onSubmit: d => A.commit('Account updated', S => { const x = S.accounts.find(y => y.id === a.id); const before = Object.assign({}, x); x.name = d.name.trim() || x.name; x.purpose = d.purpose.trim(); x.archived = d.archived; FE.audit(S, 'update', 'account', x.id, 'Edited account ' + x.name, before, x); }, { throwErrors: true }) }); });
  A.on('reconcile', ds => { const a = A.S.accounts.find(x => x.id === ds.id); const t = A.today(); A.modal({ title: 'Reconcile ' + a.name, body: h`<p class="small">Recorded balance today: <b>${M(FE.balances(A.S, t).byAccount[a.id] || 0)}</b></p><div class="form-grid">${A.f.date('date', 'Statement date', t)}${A.f.money('actual', 'Actual balance shown by the bank (Rs)', null)}${A.f.text('note', 'Note', '')}</div>`,
    onSubmit: d => A.commit('Reconciliation recorded', S => { const r = FE.reconcile(S, { accountId: a.id, date: A.reqDate(d.date), actual: A.money(d.actual, 'Actual balance', { allowNegative: true }), note: d.note }); A.toast(r.difference ? 'Difference of ' + M(r.difference) + ' — check for missing transactions.' : 'Balances match.'); }, { throwErrors: true, silent: true }) }); });
  A.on('rec-adjust', ds => A.modal({ title: 'Record explained adjustment', body: h`${A.f.area('note', 'Explanation (required)', '')}<p class="tiny">Creates a balance adjustment transaction dated on the reconciliation date. It is not counted as income or expenditure.</p>`, onSubmit: d => A.commit('Adjustment recorded', S => FE.resolveWithAdjustment(S, ds.id, d.note), { throwErrors: true }) }));
})(window.APP);
