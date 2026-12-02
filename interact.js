/* Interaction layer: daily check-in, weekly routines (e.g. Saturday groceries), due-item confirmations, fast entry sheet. */
(function (A) {
  'use strict';
  const h = A.h, M = A.M, D = A.D;
  const ICONS = { food: '🛒', electricity: '💡', water: '🚰', telecom: '📶', education: '🎓', transport: '🚗', medical: '💊', subscriptions: '📺', leisure: '🍽️', car: '🔧', other_ins: '🛡️', car_annual: '🚙', exceptional: '⭐', interest_fees: '🏦', uncategorised: '❔' };
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  A.catIcon = id => ICONS[id] || ICONS[FE.topCategoryId(A.S, id)] || '•';

  // ------------------------------------------------------------ helpers
  // Amount field accepts simple sums, e.g. "450+320-50" (built-in calculator). No eval.
  A.evalAmount = function (v) {
    const s = String(v == null ? '' : v).replace(/rs\.?/ig, '').replace(/[\s,]/g, '');
    if (!s) return null;
    if (!/^[-+]?\d+(\.\d{1,2})?([+-]\d+(\.\d{1,2})?)*$/.test(s)) return FE.parseMoney(s);
    let total = 0; const terms = s.match(/[-+]?\d+(\.\d{1,2})?/g);
    for (const t of terms) { const c = FE.parseMoney(t.replace(/^\+/, '')); if (c == null) return null; total += c; }
    return total;
  };
  function lastAccount() { const id = A.S.settings.lastAccountId; return A.S.accounts.some(a => a.id === id && !a.archived) ? id : A.S.accounts.find(a => !a.archived).id; }
  function recentCats() {
    const seen = []; const txs = A.S.transactions.filter(t => FE.txEffects(t).spend > 0).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    for (const t of txs) { if (t.categoryId && !seen.includes(t.categoryId)) seen.push(t.categoryId); if (seen.length >= 4) break; }
    return seen;
  }
  function chipCats() {
    const act = FE.activeCategories(A.S).filter(c => c.id !== 'uncategorised' && c.id !== 'interest_fees');
    const rec = recentCats().filter(id => act.some(c => c.id === id));
    const vars = act.filter(c => !c.parentId && c.kind === 'variable').map(c => c.id);
    const order = [...new Set(rec.concat(vars).concat(act.map(c => c.id)))];
    return order.map(id => act.find(c => c.id === id));
  }
  function recentEntries() { // last distinct expenses, for one-tap repeat
    const out = []; const keys = new Set();
    for (const t of A.S.transactions.slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))) {
      if (!['expense', 'cc_purchase'].includes(t.type) || t.obligationId) continue;
      const k = (t.description || '') + '|' + t.amount + '|' + t.categoryId; if (keys.has(k)) continue; keys.add(k); out.push(t); if (out.length >= 3) break;
    }
    return out;
  }
  const shortName = n => n.replace(/ and .*/, '').replace(/,.*/, '').replace(/ paid outside payroll/, '').replace(/^Additional annual /, 'Annual ');
  const dailyNow = () => FE.safeToSpend(A.S, A.today()).dailyPlan;

  // ------------------------------------------------------------ fast entry sheet
  A.quickEntry = function (preset) {
    preset = preset || {}; const t = A.today();
    const st = A.ui.qe = { type: preset.type || 'expense', cat: preset.categoryId || (recentCats()[0] || 'food'), acc: preset.accountId || lastAccount(), card: preset.cardId || (A.S.cards[0] || {}).id, date: preset.date || t, onSaved: preset.onSaved || null };
    const cats = chipCats(); const recents = recentEntries();
    const body = h`<div class="qe">
      <div class="seg qe-type" role="radiogroup" aria-label="Type">${[['expense', 'Expense'], ['cc_purchase', 'Card purchase'], ['income', 'Income']].map(([v, l]) => h`<button type="button" class="${st.type === v ? 'on' : ''}" data-act="qe-type" data-v="${v}" role="radio" aria-checked="${st.type === v}">${l}</button>`)}</div>
      <label class="qe-amount"><span class="sr-only">Amount</span><span class="cur">Rs</span><input name="amount" inputmode="decimal" autocomplete="off" placeholder="0" value="${preset.amount ? FE.centsToPlain(preset.amount) : ''}" aria-describedby="qe-calc"></label>
      <div id="qe-calc" class="tiny center" aria-live="polite">Tip: you can type sums, e.g. 450+320</div>
      ${recents.length ? h`<div class="tiny">Repeat a recent entry</div><div class="chips">${recents.map(r => h`<button type="button" class="chip ghost" data-act="qe-repeat" data-id="${r.id}">${A.catIcon(r.categoryId)} ${r.description || A.catName(r.categoryId)} · ${M(r.amount, { auto: true })}</button>`)}</div>` : ''}
      <div class="qe-cats ${st.type === 'income' ? 'hidden' : ''}"><div class="tiny">Category</div><div class="chips" role="radiogroup" aria-label="Category">${cats.map((c, i) => h`<button type="button" class="chip ${c.id === st.cat ? 'on' : ''} ${i >= 6 && c.id !== st.cat ? 'more-cat hidden' : ''}" data-act="qe-cat" data-cat="${c.id}" role="radio" aria-checked="${c.id === st.cat}">${A.catIcon(c.id)} ${shortName(c.name)}</button>`)}${cats.length > 6 ? h`<button type="button" class="chip ghost" data-act="qe-morecats">More…</button>` : ''}</div></div>
      <div class="qe-accs ${st.type === 'cc_purchase' ? 'hidden' : ''}"><div class="tiny">Account</div><div class="chips">${A.S.accounts.filter(a => !a.archived).map(a => h`<button type="button" class="chip ${a.id === st.acc ? 'on' : ''}" data-act="qe-acc" data-v="${a.id}">${a.name}</button>`)}</div></div>
      <div class="qe-cards ${st.type === 'cc_purchase' ? '' : 'hidden'}"><div class="tiny">Card</div><div class="chips">${A.S.cards.map(c => h`<button type="button" class="chip ${c.id === st.card ? 'on' : ''}" data-act="qe-card" data-v="${c.id}">💳 ${c.name}</button>`)}</div></div>
      <div class="tiny">Date</div><div class="chips">${[[t, 'Today'], [FE.addDays(t, -1), 'Yesterday']].map(([d, l]) => h`<button type="button" class="chip ${st.date === d ? 'on' : ''}" data-act="qe-date" data-v="${d}">${l}</button>`)}<input type="date" name="qdate" value="${st.date}" class="chip-date" aria-label="Other date"></div>
      <label class="f" style="margin-top:8px"><span>Note (optional)</span><input name="description" maxlength="200" value="${preset.description || ''}" placeholder="e.g. Winners, Curepipe"></label>
</div>`;
    const m = A.modal({ title: 'Add', body, submitLabel: 'Save', sheet: true, cancelLabel: 'Close',
      extraActions: h`<button type="button" class="link" data-act="qe-more" style="margin-right:auto">More details…</button><button type="button" data-act="qe-again">Save + another</button>`,
      onMount: form => {
        const inp = form.amount, calc = form.querySelector('#qe-calc');
        inp.addEventListener('input', () => { const v = A.evalAmount(inp.value); calc.textContent = /[+-]/.test(inp.value.slice(1)) && v != null ? '= ' + M(v) : (v == null && inp.value ? 'Not a valid amount' : 'Tip: you can type sums, e.g. 450+320'); });
        form.qdate.addEventListener('change', () => { if (FE.isValidDate(form.qdate.value)) { st.date = form.qdate.value; form.querySelectorAll('[data-act=qe-date]').forEach(b => b.classList.toggle('on', b.dataset.v === st.date)); } });
        setTimeout(() => inp.focus(), 50);
      },
      onSubmit: d => saveQuick(d, false)
    });
    A.ui.qeModal = m;
  };
  async function saveQuick(d, again) {
    const st = A.ui.qe; const amount = A.evalAmount(d.amount);
    if (amount == null) throw new Error('Amount: enter a number with up to two decimals (sums such as 450+320 are allowed).');
    if (amount > FE.MAX_AMOUNT) throw new Error('Amount exceeds the Rs 100,000,000 safety limit.');
    const tx = { type: st.type, amount, date: A.reqDate(st.date), description: (d.description || '').trim() || undefined, recurrence: 'regular' };
    if (st.type === 'income') { tx.accountId = st.acc; tx.incomeKind = 'other'; }
    else if (st.type === 'cc_purchase') { tx.cardId = st.card; tx.categoryId = st.cat; }
    else { tx.accountId = st.acc; tx.categoryId = st.cat; }
    const before = dailyNow();
    const go = allowDuplicate => A.commit(null, S => { const r = FE.addTransaction(S, tx, { allowDuplicate }); if (tx.accountId) S.settings.lastAccountId = tx.accountId; return r; }, { throwErrors: true, silent: true });
    try { await go(false); }
    catch (e) {
      if (!e.duplicate) throw e;
      const ok = await A.confirm('Possible duplicate', e.message + ' Add it anyway?', 'Add anyway'); if (!ok) return false; await go(true);
    }
    const after = dailyNow();
    A.toast('Saved ' + M(amount, { auto: true }) + (tx.categoryId ? ' · ' + A.catName(tx.categoryId) : '') + '. Safe to spend today: ' + M(after, { noDecimals: true }) + (after !== before ? ' (was ' + M(before, { noDecimals: true }) + ')' : ''));
    if (st.onSaved) st.onSaved();
    if (again) { A.closeModal(); A.quickEntry({ type: st.type, categoryId: st.cat, accountId: st.acc, cardId: st.card, date: st.date, onSaved: st.onSaved }); return false; }
    return true;
  }
  A.on('qe-type', ds => { const st = A.ui.qe; st.type = ds.v; const f = document.querySelector('.modal form');
    f.querySelectorAll('[data-act=qe-type]').forEach(b => { b.classList.toggle('on', b.dataset.v === ds.v); b.setAttribute('aria-checked', b.dataset.v === ds.v); });
    f.querySelector('.qe-cats').classList.toggle('hidden', ds.v === 'income'); f.querySelector('.qe-accs').classList.toggle('hidden', ds.v === 'cc_purchase'); f.querySelector('.qe-cards').classList.toggle('hidden', ds.v !== 'cc_purchase'); });
  const pick = (key, attr) => (ds, el) => { A.ui.qe[key] = ds[attr]; el.parentElement.querySelectorAll('.chip').forEach(b => { b.classList.toggle('on', b === el); if (b.hasAttribute('aria-checked')) b.setAttribute('aria-checked', b === el); }); };
  A.on('qe-morecats', (ds, el) => { el.parentElement.querySelectorAll('.more-cat').forEach(b => b.classList.remove('hidden')); el.remove(); });
  A.on('qe-cat', pick('cat', 'cat')); A.on('qe-acc', pick('acc', 'v')); A.on('qe-card', pick('card', 'v'));
  A.on('qe-date', (ds, el) => { pick('date', 'v')(ds, el); document.querySelector('.modal input[name=qdate]').value = ds.v; });
  A.on('qe-repeat', ds => { const t = A.S.transactions.find(x => x.id === ds.id); if (!t) return; const f = document.querySelector('.modal form'); f.amount.value = FE.centsToPlain(t.amount); f.description.value = t.description || ''; A.ui.qe.type = t.type; A.ui.qe.cat = t.categoryId; if (t.accountId) A.ui.qe.acc = t.accountId; if (t.cardId) A.ui.qe.card = t.cardId; const keep = Object.assign({}, A.ui.qe, { amount: t.amount, description: t.description, categoryId: t.categoryId, accountId: A.ui.qe.acc, cardId: A.ui.qe.card }); A.closeModal(); A.quickEntry(keep); });
  A.on('qe-again', async () => { const f = document.querySelector('.modal form'); try { await saveQuick(A.formData(f), true); } catch (e) { const box = f.querySelector('.errors'); box.hidden = false; box.textContent = (e.errors || [e.message]).join(' '); } });
  A.on('qe-more', () => { const st = A.ui.qe; const f = document.querySelector('.modal form'); const amt = A.evalAmount(f.amount.value); const pre = { type: st.type, amount: amt || undefined, date: st.date, categoryId: st.cat, accountId: st.acc, cardId: st.type === 'cc_purchase' ? st.card : undefined, description: f.description.value }; A.closeModal(); A.txForm(null, pre); });
  A.on('quick-add', () => A.quickEntry());
  A.on('full-add', () => A.txForm(null, null));

  // ------------------------------------------------------------ daily check-in
  function checkinDue(today) {
    const S = A.S; const cfg = S.settings.checkin || {};
    const dow = FE.dow(today);
    const rec = S.checkins[today] || {};
    if (rec.status === 'setup') return { routines: [], due: [], income: [], askSpend: false }; // the setup screen has just covered today
    const routines = (cfg.routines || []).filter(r => r.enabled && Number(r.dow) === dow && !(rec.routines && rec.routines[r.id]))
      .filter(r => !S.transactions.some(t => t.date === today && FE.topCategoryId(S, t.categoryId) === r.categoryId && FE.txEffects(t).spend > 0));
    let due = [], income = [];
    if (cfg.confirmDue !== false) {
      due = FE.openObligations(S, today, today).filter(o => o.kind === 'auto' && o.dueDate >= FE.addDays(today, -7) && o.status !== 'failed' && !(rec.due && rec.due[o.id]));
      income = FE.incomeExpectations(S, FE.maxDate(FE.ymAdd(FE.ymOf(today), -1), FE.ymOf(S.meta.openingDate)), FE.ymOf(today))
        .filter(e => (e.kind === 'salary' || e.kind === 'board') && e.date <= today && e.date >= FE.addDays(today, -7) && ['expected', 'delayed'].includes(FE.incomeEventState(e, today)) && !(rec.income && rec.income[e.key]));
    }
    const askSpend = cfg.daily !== false && !rec.status;
    return { routines, due, income, askSpend };
  }
  A.checkinDue = checkinDue;
  function lastCheckinDate(today) { const ks = Object.keys(A.S.checkins).filter(k => k < today).sort(); return ks.length ? ks[ks.length - 1] : null; }
  function mark(today, fn) { return A.commit(null, S => { const r = S.checkins[today] = S.checkins[today] || { at: new Date().toISOString() }; fn(r); const keys = Object.keys(S.checkins).sort(); if (keys.length > 400) keys.slice(0, keys.length - 400).forEach(k => delete S.checkins[k]); }, { silent: true }); }
  A.maybeCheckin = function (force) {
    if (!A.S || A.locked || A.S.meta.needsProfile || !A.S.meta.setupComplete) return;
    if (!force && (A.ui.checkinSnoozed || document.querySelector('.modal-bg'))) return;
    const today = A.today(); const d = checkinDue(today);
    if (!force && !d.askSpend && !d.routines.length && !d.due.length && !d.income.length) return;
    renderCheckin(today, force);
  };
  function greeting() { const hr = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Indian/Mauritius' }).format(new Date())); return hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'; }
  function renderCheckin(today, force) {
    const S = A.S; const d = checkinDue(today); const last = lastCheckinDate(today);
    const todays = S.transactions.filter(t => t.date === today && FE.txEffects(t).spend > 0);
    const todaySpend = todays.reduce((a, t) => a + FE.txEffects(t).spend, 0);
    const ss = FE.safeToSpend(S, today);
    const since = last ? (FE.diffDays(last, today) === 1 ? 'yesterday' : FE.fmtDate(last)) : null;
    const body = h`<div class="checkin">
      <p class="muted" style="margin-top:0">${D(today, { weekday: true })} · safe to spend today <b class="num">${M(ss.dailyPlan, { noDecimals: true })}</b></p>
      ${d.routines.map(r => h`<section class="ci-card" data-routine="${r.id}"><b>${A.catIcon(r.categoryId)} ${r.question}</b>
        <div class="row" style="margin-top:8px"><input name="ra_${r.id}" inputmode="decimal" placeholder="Amount (Rs)" aria-label="Amount for ${r.question}" style="flex:1;min-width:120px">
        <select name="rc_${r.id}" aria-label="Account" style="width:auto">${A.accOptions().map(([v, l]) => h`<option value="${v}" ${v === lastAccount() ? A.raw('selected') : ''}>${l.split(' — ')[0]}</option>`)}</select></div>
        <div class="row" style="margin-top:8px"><button type="button" class="primary" data-act="ci-routine-save" data-id="${r.id}" data-cat="${r.categoryId}">Save</button><button type="button" data-act="ci-routine-skip" data-id="${r.id}">Not today</button></div></section>`)}
      ${d.askSpend || force ? h`<section class="ci-card"><b>🧾 Any spending to record${since ? ' since ' + since : ''}?</b>${todays.length ? h`<div class="small muted">Already recorded today: ${todays.length} item${todays.length > 1 ? 's' : ''}, ${M(todaySpend)}</div>` : ''}
        <div class="row" style="margin-top:8px"><button type="button" class="primary" data-act="ci-spend-yes">Yes — add an expense</button><button type="button" data-act="ci-spend-no">No spending</button></div></section>` : ''}
      ${d.income.map(e => h`<section class="ci-card"><b>💰 Has your ${e.kind === 'salary' ? 'salary' : 'board fee'} arrived?</b><div class="small muted">${e.label} · expected ${D(e.date)} · ${M(e.amount)}</div>
        <div class="row" style="margin-top:8px"><button type="button" class="primary" data-act="ci-income-yes" data-key="${e.key}" data-amt="${e.amount}" data-date="${e.date}">Yes — record it</button><button type="button" data-act="ci-income-no" data-key="${e.key}">Not yet</button></div></section>`)}
      ${d.due.map(o => h`<section class="ci-card"><b>🏦 Did "${o.name}" go out?</b><div class="small muted">Due ${D(o.dueDate)} · ${o.outstanding == null ? 'amount not entered' : M(o.outstanding)} · ${A.accName(o.accountId)}</div>
        <div class="row" style="margin-top:8px"><button type="button" class="primary" data-act="ci-due-yes" data-id="${o.id}">Yes, it was taken</button><button type="button" data-act="ci-due-failed" data-id="${o.id}">No — it failed</button><button type="button" data-act="ci-due-later" data-id="${o.id}">Not sure yet</button></div></section>`)}

    </div>`;
    A.modal({ title: greeting(), body, sheet: true, cancelLabel: 'Later', onMount: (form, bg) => { bg.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => { A.ui.checkinSnoozed = true; })); } });
  }
  function refreshCheckin(today) { A.closeModal(); const d = checkinDue(today); if (d.askSpend || d.routines.length || d.due.length || d.income.length) renderCheckin(today); }
  A.on('ci-routine-save', async ds => {
    const today = A.today(); const f = document.querySelector('.modal form'); const amt = A.evalAmount(f['ra_' + ds.id].value);
    const box = f.querySelector('.errors');
    if (amt == null || amt <= 0) { box.hidden = false; box.textContent = 'Enter the amount spent (sums such as 1200+450 are allowed).'; return; }
    const r = (A.S.settings.checkin.routines || []).find(x => x.id === ds.id) || {};
    const acc = f['rc_' + ds.id].value; const before = dailyNow();
    const ok = await A.commit(null, S => { FE.addTransaction(S, { type: 'expense', amount: amt, date: today, accountId: acc, categoryId: ds.cat, description: r.label || A.catName(ds.cat), recurrence: 'regular' }, { allowDuplicate: true }); S.settings.lastAccountId = acc; const c = S.checkins[today] = S.checkins[today] || { at: new Date().toISOString() }; (c.routines = c.routines || {})[ds.id] = 'recorded'; return true; }, { silent: true });
    if (ok) { A.toast('Saved ' + M(amt, { auto: true }) + ' · ' + A.catName(ds.cat) + '. Safe to spend today: ' + M(dailyNow(), { noDecimals: true }) + ' (was ' + M(before, { noDecimals: true }) + ')'); refreshCheckin(today); }
  });
  A.on('ci-routine-skip', async ds => { const today = A.today(); await mark(today, r => { (r.routines = r.routines || {})[ds.id] = 'skipped'; }); refreshCheckin(today); });
  A.on('ci-spend-no', async () => { const today = A.today(); await mark(today, r => { r.status = 'none'; }); refreshCheckin(today); if (!document.querySelector('.modal-bg')) A.toast('Noted — nothing to record. Have a good day.'); });
  A.on('ci-spend-yes', () => { const today = A.today(); A.closeModal(); A.quickEntry({ onSaved: () => mark(today, r => { r.status = 'recorded'; }) }); });
  A.on('ci-income-yes', ds => { const today = A.today(); A.closeModal(); A.actions.receive({ key: ds.key, amt: ds.amt, date: ds.date > today ? today : ds.date }); });
  A.on('ci-income-no', async ds => { const today = A.today(); await mark(today, r => { (r.income = r.income || {})[ds.key] = 'not-yet'; }); refreshCheckin(today); });
  A.on('ci-due-yes', async ds => {
    const today = A.today(); const o = A.S.obligations.find(x => x.id === ds.id); const st = FE.obligationStatus(A.S, o, today);
    if (st.outstanding == null) { A.closeModal(); A.actions['pay-obl']({ id: o.id }); return; }
    const ok = await A.commit('Recorded: ' + o.name, S => { FE.recordObligationPayment(S, o.id, { date: o.dueDate <= today ? o.dueDate : today }); const c = S.checkins[today] = S.checkins[today] || { at: new Date().toISOString() }; (c.due = c.due || {})[o.id] = 'paid'; return true; });
    if (ok) refreshCheckin(today);
  });
  A.on('ci-due-failed', async ds => { const today = A.today(); const ok = await A.commit('Marked as failed — it stays outstanding and protected', S => { FE.setObligationStatus(S, ds.id, 'failed', 'Reported at daily check-in'); const c = S.checkins[today] = S.checkins[today] || { at: new Date().toISOString() }; (c.due = c.due || {})[ds.id] = 'failed'; return true; }); if (ok) refreshCheckin(today); });
  A.on('ci-due-later', async ds => { const today = A.today(); await mark(today, r => { (r.due = r.due || {})[ds.id] = 'later'; }); refreshCheckin(today); });
  A.on('checkin-now', () => A.maybeCheckin(true));

  // ------------------------------------------------------------ settings section
  A.checkinSettings = function () {
    const c = A.S.settings.checkin || { routines: [] };
    return h`<div class="card" style="margin-top:14px"><div class="row between"><h2 style="margin:0">Daily check-in and routines</h2><button class="small" data-act="checkin-now">Show today's check-in</button></div>
      <p class="small muted">When you open the app (once a day), it asks whether there is spending to record, confirms deductions due and salary expected, and asks your routine questions on their day.</p>
      <form id="ci-set">${A.f.check('daily', 'Ask "Any spending to record?" once a day', c.daily !== false)}${A.f.check('confirmDue', 'Ask me to confirm automatic deductions and expected salary/board fees', c.confirmDue !== false)}</form>
      <button class="small primary" data-act="ci-set-save">Save</button>
      <h3>Routine questions</h3><div class="table-wrap"><table><thead><tr><th>Day</th><th>Question</th><th>Category</th><th>On</th><th></th></tr></thead><tbody>
      ${(c.routines || []).map(r => h`<tr><td>${DAYS[r.dow]}</td><td>${r.question}</td><td>${A.catIcon(r.categoryId)} ${A.catName(r.categoryId)}</td><td>${r.enabled ? 'Yes' : 'No'}</td><td class="right"><button class="small" data-act="ci-routine-edit" data-id="${r.id}">Edit</button></td></tr>`)}
      </tbody></table></div><button class="small" data-act="ci-routine-edit">Add a routine question</button>
      <p class="tiny">Reminders appear when you open the app; nothing runs in the background, and nothing leaves your phone.</p></div>`;
  };
  A.on('ci-set-save', () => { const d = A.formData(document.getElementById('ci-set')); A.commit('Check-in settings saved', S => { S.settings.checkin.daily = d.daily; S.settings.checkin.confirmDue = d.confirmDue; }); });
  A.on('ci-routine-edit', ds => {
    const r = ds.id ? A.S.settings.checkin.routines.find(x => x.id === ds.id) : { dow: 6, categoryId: 'food', question: '', label: '', enabled: true };
    A.modal({ title: ds.id ? 'Edit routine question' : 'Add routine question', body: h`<div class="form-grid">${A.f.select('dow', 'Day of the week', DAYS.map((d, i) => [i, d]), r.dow)}${A.f.select('categoryId', 'Category', A.catOptions(), r.categoryId)}${A.f.text('question', 'Question', r.question, { full: true, placeholder: 'e.g. Did you do the groceries today?' })}${A.f.text('label', 'Description saved with the entry', r.label, { placeholder: 'e.g. Weekly groceries' })}${A.f.check('enabled', 'On', r.enabled)}${ds.id ? A.f.check('remove', 'Delete this routine', false) : ''}</div>`,
      onSubmit: d => A.commit('Routine saved', S => { const list = S.settings.checkin.routines; if (d.remove) { S.settings.checkin.routines = list.filter(x => x.id !== ds.id); return; } const q = d.question.trim(); if (!q) throw new Error('Enter the question to ask.'); const x = ds.id ? list.find(y => y.id === ds.id) : { id: FE.uid('rt') }; Object.assign(x, { dow: Number(d.dow), categoryId: d.categoryId, question: q, label: d.label.trim(), enabled: d.enabled }); if (!ds.id) list.push(x); }, { throwErrors: true }) });
  });
})(window.APP);
