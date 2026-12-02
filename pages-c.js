/* Pages: Settings, Backup & restore, Audit trail; first-run setup; PIN lock; encrypted backups; bootstrap. */
(function (A) {
  'use strict';
  const h = A.h, M = A.M, D = A.D;
  const head = (...a) => A.pageHead(...a);
  const ALERT_FAMILIES = [['salary_upcoming', 'Upcoming salary'], ['salary_delay', 'Salary delay'], ['board_delay', 'Board fees delayed'], ['school', 'School fees not paid'], ['auto_upcoming', 'Upcoming automatic deductions'], ['insufficient', 'Insufficient balance for a deduction'], ['utilities', 'Unpaid utilities'], ['overspend', 'Overspending'], ['shortfall', 'Commitments exceed cash'], ['low_reserve', 'Low emergency reserve'], ['reserve_unset', 'Reserve not set'], ['card_increase', 'Credit card balance increasing'], ['exceptional', 'Exceptional expenditure'], ['ma_feasible', 'Mutual Aid settlement feasible'], ['ma_stale', 'Mutual Aid figures out of date'], ['car_reserve', 'Annual car reserve insufficient'], ['investment_missed', 'Investment contribution missed'], ['failed', 'Failed payments'], ['unreconciled', 'Bank balance not reconciled'], ['unreconciled_diff', 'Unreconciled difference'], ['backup', 'Backup overdue']];

  // ================================================================ SETTINGS
  A.page('settings', 'Settings', 'System', function () {
    const s = A.S.settings; const H = FE.holidayMap(A.S); const yr = A.today().slice(0, 4);
    const hol = Object.entries(H).filter(([d]) => d >= yr + '-01-01' && d <= (Number(yr) + 1) + '-12-31').sort();
    return h`${head('Settings', 'Every change is recorded in the audit trail.')}
    <div class="grid g2">
      <div class="card"><h2>General and salary rules</h2><form id="set-gen" class="form-grid">
        ${A.f.select('theme', 'Theme', [['auto', 'Follow system'], ['light', 'Light'], ['dark', 'Dark']], s.theme)}
        ${A.f.select('weekMode', 'Default week view', [['cycle', 'Salary-cycle weeks'], ['calendar', 'Monday–Sunday']], s.weekMode)}
        ${A.f.select('holidayRule', 'Salary on a weekday public holiday', [['preceding', 'Preceding working day'], ['following', 'Following working day']], s.holidayRule, { hint: 'Assumption — override actual dates on the Salary page.' })}
        ${A.f.select('decemberRule', 'December salary', [['early', 'Exceptional early payment'], ['standard', 'Normal 26th rule']], s.decemberRule)}
        ${A.f.number('decemberDay', 'Assumed December pay day (or earlier working day)', s.decemberDay, { min: 15, max: 26 })}
        ${A.f.select('boardFeeDay', 'Assumed board fee receipt (forecast only)', [['month-end', 'End of month']].concat([5, 10, 15, 20, 25].map(d => [String(d), 'Around the ' + d + 'th'])), s.boardFeeDay)}
        ${A.f.money('boardFeesExpected', 'Expected board fees per month', s.boardFeesExpected)}
        ${A.f.number('t0', 'Budget warning 1 (%)', s.thresholds[0], { min: 10, max: 100 })}${A.f.number('t1', 'Budget warning 2 (%)', s.thresholds[1], { min: 10, max: 100 })}${A.f.number('t2', 'Budget warning 3 (%)', s.thresholds[2], { min: 10, max: 200 })}
        ${A.f.number('paceTolerance', 'Pace tolerance (percentage points)', s.paceTolerance, { min: 0, max: 50 })}
        <div class="full"><button type="button" class="primary" data-act="save-gen">Save</button></div></form></div>
      <div class="card"><h2>Forecasting and reminders</h2><form id="set-fc" class="form-grid">
        ${A.f.check('lookAheadIncludeBonus', 'Look-ahead counts the expected bonus before it is received', s.lookAheadIncludeBonus, { full: true })}
        ${A.f.check('lookAheadIncludeBoardFees', 'Look-ahead counts expected board fees', s.lookAheadIncludeBoardFees, { full: true })}
        ${A.f.number('maSettlementOffsetDays', 'Settlement candidates: days after salary', s.maSettlementOffsetDays, { min: 0, max: 20 })}
        ${A.f.number('maDeductionLag', 'Payroll deductions still taken after settlement', s.maDeductionLag, { min: 0, max: 3, hint: 'Conservative default: 1' })}
        ${A.f.number('maHoldDays', 'Days the reserve must hold after settlement', s.maHoldDays, { min: 31, max: 180 })}
        ${A.f.text('schoolDays', 'School-fee reminders: days before month-end', s.reminders.schoolFeeDaysBefore.join(', '), { hint: 'Comma-separated, e.g. 3, 0 (0 = final day)' })}
        ${A.f.check('onSalary', 'Remind about school fees when salary is received', s.reminders.onSalary)}
        ${A.f.number('autoDays', 'Automatic deduction reminder (days before)', s.reminders.autoDeductionDaysBefore, { min: 0, max: 14 })}
        ${A.f.number('backupDays', 'Backup reminder after (days)', s.reminders.backupDays, { min: 1, max: 60 })}
        ${A.f.number('reconcileDays', 'Reconciliation reminder after (days)', s.reminders.reconcileDays, { min: 7, max: 120 })}
        <div class="full"><button type="button" class="primary" data-act="save-fc">Save</button></div></form></div>
    </div>
    <div class="card" style="margin-top:14px"><h2>Budget categories</h2><div class="table-wrap"><table><thead><tr><th>Category</th><th>Type</th><th class="num">Monthly budget</th><th>Essential</th><th>Funded by</th><th></th></tr></thead><tbody>
      ${A.S.categories.filter(c => !c.parentId).map(c => [c].concat(A.S.categories.filter(x => x.parentId === c.id))).flat().map(c => h`<tr class="${c.archived ? 'muted-row' : ''}"><td>${c.parentId ? '— ' : ''}${c.name}${c.archived ? ' (archived)' : ''}</td><td class="small">${({ variable: 'Everyday (weekly)', fixed: 'Fixed bill', other: 'Unbudgeted / exceptional' })[c.kind]}</td><td class="num">${M(c.monthlyBudget)}</td><td>${c.essential ? 'Yes' : ''}</td><td class="small">${c.fundId ? (A.S.funds.find(f => f.id === c.fundId) || {}).name : (FE.scheduledCategoryIds(A.S).has(c.id) ? 'Recurring payment' : '')}</td><td class="right"><button class="small" data-act="edit-cat" data-id="${c.id}">Edit</button></td></tr>`)}
      <tr class="total"><td>Household and car budget</td><td></td><td class="num">${M(FE.householdBudgetTotal(A.S))}</td><td colspan="3"></td></tr></tbody></table></div><button class="small" data-act="add-cat">Add category or subcategory</button></div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>Savings targets, bonuses, salary increments</h2>
        <h3>Monthly savings targets</h3>${A.kv(s.savingsTargets.map(x => ['From ' + FE.fmtYm(x.fromMonth), M(x.amount)]))}<button class="small" data-act="add-target">Add / change target</button>
        <h3>Bonuses (net, expected)</h3>${A.kv(A.S.bonuses.map(b => [b.year + (b.expectedDate ? ' · ' + D(b.expectedDate) : ''), M(b.expected)]))}<button class="small" data-act="edit-bonus">Edit bonuses</button>
        <h3>Salary increments (used only in the Salary-increase projection scenario)</h3>${(A.S.salaryScenarioIncrements || []).length ? A.kv(A.S.salaryScenarioIncrements.map(i => ['From ' + FE.fmtYm(i.fromMonth) + ' · ' + (i.note || ''), '+' + M(i.netDelta)])) : h`<p class="small muted">None entered. Promotions, PRB adjustments or increments are never assumed.</p>`}<button class="small" data-act="add-inc">Add increment</button>${(A.S.salaryScenarioIncrements || []).length ? h` <button class="small danger" data-act="clear-inc">Remove all</button>` : ''}</div>
      <div class="card"><h2>Public holidays ${yr}–${Number(yr) + 1}</h2><p class="tiny">Provisional list: fixed-date holidays plus 2027 dates from published calendars. Lunar holidays (Thaipoosam Cavadee, Maha Shivaratree, Ougadi, Ganesh Chaturthi, Divali, Eid) must be checked against the official Government Notice and added here.</p>
        <div class="table-wrap" style="max-height:260px"><table><tbody>${hol.map(([d, n]) => h`<tr><td class="num">${D(d, { weekday: true })}</td><td>${n}</td><td class="right"><button class="small" data-act="rm-hol" data-d="${d}">Remove</button></td></tr>`)}</tbody></table></div>
        <button class="small" data-act="add-hol">Add holiday</button>${s.holidays.removed.length ? h` <button class="small" data-act="reset-hol">Restore removed (${s.holidays.removed.length})</button>` : ''}</div>
    </div>
    ${A.checkinSettings ? A.checkinSettings() : ''}
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>Alerts</h2><form id="set-alerts">${ALERT_FAMILIES.map(([k, l]) => A.f.check('a_' + k, l, !s.alertsOff[k]))}</form><button class="primary small" data-act="save-alerts">Save alert choices</button></div>
      <div class="card"><h2>Security</h2><p class="small"><b>Data location:</b> stored only in this browser's IndexedDB on this computer. Nothing is sent anywhere; there is no analytics, tracking or online service.</p>
        <p class="small"><b>PIN lock:</b> ${s.pin ? 'On.' : 'Off.'} The PIN only hides the interface when the application opens. It does <b>not</b> encrypt the stored data — anyone with access to your Windows account and browser profile could read it with developer tools. Use your computer's login password and disk encryption (BitLocker) for real protection, and the passphrase option for backup files.</p>
        <div class="row">${s.pin ? h`<button data-act="pin-off">Remove PIN</button>` : h`<button data-act="pin-on">Set a PIN</button>`}<button data-act="lock-now" ${s.pin ? '' : A.raw('disabled')}>Lock now</button></div>
        <hr><h3>Start again</h3><p class="small">Replaces all data with your initial profile. A backup file is downloaded first.</p><button class="danger" data-act="reset-all">Reset to initial profile…</button></div>
    </div>`;
  });
  A.on('save-gen', () => { const d = A.formData(document.getElementById('set-gen')); A.commit('Settings saved', S => { const s = S.settings; const t = [Number(d.t0), Number(d.t1), Number(d.t2)]; if (!(t[0] < t[1] && t[1] <= t[2])) throw new Error('Warning thresholds must increase.'); Object.assign(s, { theme: d.theme, weekMode: d.weekMode, holidayRule: d.holidayRule, decemberRule: d.decemberRule, decemberDay: Math.max(15, Math.min(26, Number(d.decemberDay) || 23)), boardFeeDay: d.boardFeeDay, boardFeesExpected: A.money(d.boardFeesExpected), thresholds: t, paceTolerance: Number(d.paceTolerance) || 0 }); s.holidays = Object.assign({}, s.holidays); FE.audit(S, 'update', 'settings', 'general', 'General settings saved'); }); });
  A.on('save-fc', () => { const d = A.formData(document.getElementById('set-fc')); A.commit('Settings saved', S => { const s = S.settings; const days = d.schoolDays.split(',').map(x => Number(x.trim())).filter(x => Number.isInteger(x) && x >= 0 && x <= 28); Object.assign(s, { lookAheadIncludeBonus: d.lookAheadIncludeBonus, lookAheadIncludeBoardFees: d.lookAheadIncludeBoardFees, maSettlementOffsetDays: Number(d.maSettlementOffsetDays) || 0, maDeductionLag: Math.max(0, Math.min(3, Number(d.maDeductionLag) || 0)), maHoldDays: Math.max(31, Math.min(180, Number(d.maHoldDays) || 92)) }); Object.assign(s.reminders, { schoolFeeDaysBefore: days.length ? days : [3, 0], onSalary: d.onSalary, autoDeductionDaysBefore: Number(d.autoDays) || 0, backupDays: Number(d.backupDays) || 7, reconcileDays: Number(d.reconcileDays) || 30 }); FE.audit(S, 'update', 'settings', 'forecast', 'Forecast settings saved'); }); });
  A.on('save-alerts', () => { const d = A.formData(document.getElementById('set-alerts')); A.commit('Alert choices saved', S => { S.settings.alertsOff = {}; ALERT_FAMILIES.forEach(([k]) => { if (!d['a_' + k]) S.settings.alertsOff[k] = true; }); }); });
  function catForm(c) {
    const isNew = !c; c = c || { name: '', kind: 'variable', monthlyBudget: 0, essential: false, parentId: null };
    A.modal({ title: isNew ? 'Add category' : 'Edit ' + c.name, body: h`<div class="form-grid">${A.f.text('name', 'Name', c.name)}${A.f.select('parentId', 'Subcategory of', [['', '— top level —']].concat(A.S.categories.filter(x => !x.parentId && x.id !== c.id && !x.archived).map(x => [x.id, x.name])), c.parentId || '')}${A.f.select('kind', 'Type', [['variable', 'Everyday (weekly budget)'], ['fixed', 'Fixed bill'], ['other', 'Unbudgeted / exceptional']], c.kind)}${A.f.money('monthlyBudget', 'Monthly budget (Rs)', c.monthlyBudget)}${A.f.check('essential', 'Essential expenditure', c.essential)}${isNew ? '' : A.f.check('archived', 'Archive (history kept)', c.archived)}</div><p class="tiny">A subcategory's budget is added to its parent. New categories start with no transactions — nothing is reallocated automatically.</p>`,
      onSubmit: d => A.commit(isNew ? 'Category added' : 'Category updated', S => { const x = isNew ? { id: FE.uid('cat'), fundId: null, car: false } : S.categories.find(y => y.id === c.id); const before = Object.assign({}, x); const parent = d.parentId ? S.categories.find(y => y.id === d.parentId) : null; Object.assign(x, { name: d.name.trim() || 'Category', parentId: d.parentId || null, kind: parent ? parent.kind : d.kind, monthlyBudget: A.money(d.monthlyBudget, 'Budget', { optional: true }) || 0, essential: d.essential, archived: !!d.archived }); if (isNew) S.categories.push(x); FE.audit(S, isNew ? 'create' : 'update', 'category', x.id, (isNew ? 'Added' : 'Edited') + ' category ' + x.name, before, x); }, { throwErrors: true }) });
  }
  A.on('add-cat', () => catForm(null)); A.on('edit-cat', ds => catForm(A.S.categories.find(c => c.id === ds.id)));
  A.on('add-target', () => A.modal({ title: 'Monthly savings target', body: h`<div class="form-grid">${A.f.month('from', 'From payroll month', FE.ymOf(A.today()))}${A.f.money('amount', 'Target per month (Rs)', null)}</div>`, onSubmit: d => A.commit('Savings target saved', S => { if (!/^\d{4}-\d{2}$/.test(d.from)) throw new Error('Choose a month.'); S.settings.savingsTargets = S.settings.savingsTargets.filter(x => x.fromMonth !== d.from).concat([{ fromMonth: d.from, amount: A.money(d.amount) }]).sort((a, b) => a.fromMonth < b.fromMonth ? -1 : 1); }, { throwErrors: true }) }));
  A.on('edit-bonus', () => { const years = [2026, 2027, 2028, 2029, 2030]; A.modal({ title: 'Expected bonuses (net)', body: h`${years.map(y => { const b = A.S.bonuses.find(x => x.year === y) || {}; return h`<div class="form-grid">${A.f.money('b' + y, y + ' expected (blank = same as previous year)', b.expected)}${A.f.date('d' + y, 'Expected date', b.expectedDate)}</div>`; })}<p class="tiny">An expected bonus is never cash until you record its receipt.</p>`, onSubmit: d => A.commit('Bonuses saved', S => { S.bonuses = years.map(y => ({ year: y, expected: A.money(d['b' + y], 'Bonus ' + y, { optional: true }), expectedDate: d['d' + y] || null })).filter(b => b.expected != null); if (!S.bonuses.length) throw new Error('Enter at least one bonus.'); }, { throwErrors: true }) }); });
  A.on('add-inc', () => A.modal({ title: 'Add salary increment', body: h`<div class="form-grid">${A.f.month('from', 'From payroll month', FE.ymAdd(FE.ymOf(A.today()), 12))}${A.f.money('delta', 'Increase in NET monthly salary (Rs)', null)}${A.f.text('note', 'Description (e.g. annual increment, PRB)', '')}</div><p class="tiny">Used only in the Salary-increase scenario. It does not change recorded salary, the safe-to-spend figure or other projections.</p>`, onSubmit: d => A.commit('Increment added', S => { S.salaryScenarioIncrements = (S.salaryScenarioIncrements || []).concat([{ fromMonth: d.from, netDelta: A.money(d.delta, 'Increase', { allowNegative: true }), note: d.note }]); }, { throwErrors: true }) }));
  A.on('clear-inc', () => A.commit('Increments removed', S => { S.salaryScenarioIncrements = []; }));
  A.on('add-hol', () => A.modal({ title: 'Add public holiday', body: h`<div class="form-grid">${A.f.date('date', 'Date', '')}${A.f.text('name', 'Name', '')}</div>`, onSubmit: d => A.commit('Holiday added', S => { const hs = S.settings.holidays; S.settings.holidays = { added: hs.added.filter(x => x.date !== d.date).concat([{ date: A.reqDate(d.date), name: d.name.trim() || 'Public holiday' }]), removed: hs.removed.filter(x => x !== d.date) }; FE.ensureObligations(S, FE.addDays(A.today(), 100)); }, { throwErrors: true }) }));
  A.on('rm-hol', ds => A.commit('Holiday removed', S => { const hs = S.settings.holidays; S.settings.holidays = { added: hs.added.filter(x => x.date !== ds.d), removed: hs.removed.concat([ds.d]) }; }));
  A.on('reset-hol', () => A.commit('Holidays restored', S => { S.settings.holidays = { added: S.settings.holidays.added, removed: [] }; }));
  A.on('pin-on', () => A.modal({ title: 'Set a PIN', body: h`<p class="small">Interface lock only — it does not encrypt your data.</p>${A.f.text('pin', 'PIN (4–8 digits)', '')}${A.f.text('pin2', 'Repeat PIN', '')}`, onSubmit: d => { if (!/^\d{4,8}$/.test(d.pin) || d.pin !== d.pin2) throw new Error('PINs must match and be 4–8 digits.'); const salt = FE.uid('s'); return A.commit('PIN set', S => { S.settings.pin = { salt, hash: FE.sha256(salt + ':' + d.pin) }; }, { throwErrors: true }); } }));
  A.on('pin-off', () => A.commit('PIN removed', S => { S.settings.pin = null; }));
  A.on('lock-now', () => { A.locked = true; A.render(); });
  A.lockScreen = () => h`<div class="center-screen"><form class="card" style="width:320px" id="lockform"><h2>Personal Finance</h2><p class="small muted">Enter your PIN.</p><input type="password" inputmode="numeric" name="pin" autocomplete="off" aria-label="PIN" autofocus><div class="errors" hidden style="margin-top:8px"></div><button class="primary" style="margin-top:10px;width:100%" data-act="unlock">Unlock</button><p class="tiny" style="margin-top:10px">Forgotten PIN? Restore from a backup in a new browser profile. The PIN cannot be recovered.</p></form></div>`;
  A.on('unlock', () => { const f = document.getElementById('lockform'); const p = A.S.settings.pin; if (FE.sha256(p.salt + ':' + f.pin.value) === p.hash) { A.locked = false; A.render(); setTimeout(() => A.maybeCheckin(), 200); } else { const e = f.querySelector('.errors'); e.hidden = false; e.textContent = 'Incorrect PIN.'; f.pin.value = ''; } });
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.closest && e.target.closest('#lockform')) { e.preventDefault(); A.actions.unlock(); } });
  A.on('reset-all', async () => { if (!(await A.confirm('Reset all data?', 'All transactions and changes will be replaced by your initial profile. A backup file will be downloaded first.', 'Download backup and reset', true))) return; await A.downloadBackup(); await A.store.snapshot(A.S, 'Before reset'); const fresh = FE.createDefaultState({ dataset: A.S.meta.dataset }); fresh.meta.revision = A.S.meta.revision + 1; fresh.meta.lastBackupAt = A.S.meta.lastBackupAt; A.S = fresh; await A.store.save(A.S); A.render(); A.toast('Reset to initial profile'); });

  // ================================================================ BACKUP & RESTORE
  const b64 = buf => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  A.cryptoOK = () => !!(window.crypto && crypto.subtle && window.isSecureContext !== false);
  async function deriveKey(pass, salt, iter) { const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
  A.encryptText = async (text, pass) => { const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)); const iter = 310000; const key = await deriveKey(pass, salt, iter); const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text)); return JSON.stringify({ format: FE.BACKUP_FORMAT + '-encrypted', cipher: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iterations: iter, salt: b64(salt), iv: b64(iv), data: b64(ct) }); };
  A.decryptText = async (obj, pass) => { const key = await deriveKey(pass, unb64(obj.salt), obj.iterations); try { const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(obj.iv) }, key, unb64(obj.data)); return new TextDecoder().decode(pt); } catch (e) { throw new Error('Wrong passphrase, or the file is damaged.'); } };
  A.downloadBackup = async function (pass) {
    const bk = FE.makeBackup(A.S); let text = JSON.stringify(bk, null, 1); let name = 'finance-backup-' + A.today() + (A.testMode ? '-TEST' : '') + '.json';
    if (pass) { text = await A.encryptText(text, pass); name = name.replace('.json', '.encrypted.json'); }
    A.download(name, text, 'application/json');
    await A.commit(null, S => { S.meta.lastBackupAt = new Date().toISOString(); }, { silent: true });
    return bk;
  };
  A.page('backup', 'Backup and restore', 'System', function () {
    const m = A.S.meta; const last = m.lastBackupAt;
    const snaps = A.ui.snaps; if (!snaps) A.store.snapshots().then(s => { A.ui.snaps = s.reverse(); if (A.current() === 'backup') A.render(); });
    return h`${head('Backup and restore', 'Your data lives only in this browser on this computer. Keep backup files somewhere else as well — a USB drive or another computer.')}
    <div class="grid g2"><div class="card"><h2>Status</h2>${A.kv([['Last backup', last ? D(last.slice(0, 10)) + ' ' + last.slice(11, 16) + ' UTC' : h`<span class="neg">Never</span>`], ['Storage', A.storageKind === 'indexeddb' ? 'IndexedDB (database "' + A.dbName + '")' : 'localStorage (fallback)'], ['Persistent storage granted', A.ui.persisted == null ? 'Checking…' : A.ui.persisted ? 'Yes' : 'No — the browser may clear data under disk pressure'], ['Data revision', String(m.revision)], ['Transactions', String(A.S.transactions.length)], ['Schema version', String(A.S.schemaVersion)], ['Dataset', m.dataset === 'test' ? 'TEST' : 'Live']])}</div>
      <div class="card"><h2>Create a backup</h2><p class="small">Contains everything: transactions, accounts, payment schedules, commitments, loans, investments, budgets, goals, settings, scenarios and the audit trail.</p>
        <form id="bk-form">${A.cryptoOK() ? A.f.text('pass', 'Optional passphrase to encrypt the file (AES-256)', '', { hint: 'If you forget it, the encrypted backup cannot be opened.' }) : h`<p class="tiny">Encryption needs a secure browser context and is unavailable here.</p>`}</form>
        <div class="row"><button class="primary" data-act="backup">Download full backup</button><button data-act="export-tx">Export transactions CSV</button></div></div></div>
    <div class="card" style="margin-top:14px"><h2>Restore from a backup file</h2><p class="small">The file is checked (format, version, checksum and internal references) before anything changes. You will be offered a backup of your current data first, and an automatic snapshot is taken as well.</p>
      <input type="file" id="restore-file" accept=".json,application/json" aria-label="Backup file"><div id="restore-result" style="margin-top:10px"></div></div>
    <div class="card" style="margin-top:14px"><h2>Automatic snapshots in this browser</h2><p class="small muted">Taken once a day before the first change, and before restores or resets (last 15 kept). They protect against mistakes, not against losing the computer.</p>
      ${snaps ? (snaps.length ? h`<table><tbody>${snaps.map(s => h`<tr><td>${s.id.slice(0, 16).replace('T', ' ')} UTC</td><td>${s.label}</td><td>rev ${s.revision}</td><td class="right"><button class="small" data-act="snap-restore" data-id="${s.id}">Restore</button></td></tr>`)}</tbody></table>` : h`<p class="muted small">None yet.</p>`) : h`<p class="muted small">Loading…</p>`}</div>
    <div class="card" style="margin-top:14px"><h2>Moving to a new computer or browser</h2><ol class="small"><li>Download a full backup here.</li><li>On the new computer, open the application and complete or skip the setup.</li><li>Open Backup and restore, choose the file and restore.</li></ol><p class="tiny">Data is tied to this browser and to the folder the application is opened from. If you move the application folder, restore from a backup.</p></div>`;
  });
  A.on('backup', async () => { const d = A.formData(document.getElementById('bk-form')); try { await A.downloadBackup(d.pass || null); A.toast('Backup downloaded'); } catch (e) { A.toast(e.message, null, true); } });
  document.addEventListener('change', async e => {
    if (e.target.id !== 'restore-file') return; const f = e.target.files[0]; if (!f) return; const out = document.getElementById('restore-result');
    if (f.size > 50 * 1024 * 1024) { out.innerHTML = String(A.alertBox('critical', 'File too large')); return; }
    let text = await f.text(); let obj;
    try { obj = JSON.parse(text); } catch (x) { out.innerHTML = String(A.alertBox('critical', 'Not a valid backup file', 'The file is not readable JSON.')); return; }
    if (obj && obj.format === FE.BACKUP_FORMAT + '-encrypted') {
      const pass = await new Promise(res => A.modal({ title: 'Encrypted backup', body: A.f.text('p', 'Passphrase', ''), submitLabel: 'Decrypt', onSubmit: d => res(d.p) }));
      try { obj = JSON.parse(await A.decryptText(obj, pass)); } catch (x) { out.innerHTML = String(A.alertBox('critical', 'Could not decrypt', x.message)); return; }
    }
    const v = FE.validateBackup(obj); A.ui.pendingRestore = v.ok ? v : null;
    out.innerHTML = String(v.ok ? h`${A.alertBox('good', 'Backup is valid', 'Exported ' + (v.exportedAt || '').slice(0, 16).replace('T', ' ') + ' UTC · ' + v.state.transactions.length + ' transactions · ' + v.state.accounts.length + ' accounts')}${v.warnings.map(w => A.alertBox('warning', w))}${v.log.map(l => A.alertBox('info', l))}<div class="row" style="margin-top:8px"><button data-act="backup">Back up current data first</button><button class="danger" data-act="do-restore">Replace current data with this backup</button></div>` : h`${A.alertBox('critical', 'This backup cannot be restored', 'Nothing has been changed.')}<ul class="small">${v.errors.map(x => h`<li>${x}</li>`)}</ul>`);
  });
  A.on('do-restore', async () => {
    const v = A.ui.pendingRestore; if (!v) return;
    if (!(await A.confirm('Replace all current data?', 'Your current data (' + A.S.transactions.length + ' transactions) will be replaced by the backup (' + v.state.transactions.length + ' transactions). A snapshot of the current data is kept in this browser.', 'Restore', true))) return;
    await A.store.snapshot(A.S, 'Before restore');
    const st = v.state; st.meta.revision = A.S.meta.revision + 1; st.meta.lastBackupAt = st.meta.lastBackupAt || A.S.meta.lastBackupAt;
    FE.audit(st, 'restore', 'backup', '-', 'Restored from backup exported ' + (v.exportedAt || ''));
    FE.ensureDefaults(st); FE.ensureObligations(st, FE.addDays(A.today(), 100)); A.S = st; await A.store.save(A.S); A.ui = {}; A.render(); A.toast('Backup restored');
  });
  A.on('snap-restore', async ds => {
    const snap = await A.store.getSnapshot(ds.id); if (!snap) return;
    const errs = FE.validateState(snap.state); if (errs.length) { A.toast('Snapshot is invalid: ' + errs[0], null, true); return; }
    if (!(await A.confirm('Restore snapshot?', 'Replace current data with the snapshot from ' + ds.id.slice(0, 16).replace('T', ' ') + ' UTC (' + snap.label + ').', 'Restore', true))) return;
    await A.store.snapshot(A.S, 'Before snapshot restore'); const st = snap.state; st.meta.revision = A.S.meta.revision + 1; FE.audit(st, 'restore', 'snapshot', ds.id, 'Restored snapshot'); FE.ensureObligations(st, FE.addDays(A.today(), 100)); A.S = st; await A.store.save(A.S); A.ui = {}; A.render(); A.toast('Snapshot restored');
  });

  // ================================================================ AUDIT
  A.page('audit', 'Audit trail', 'System', function () {
    const q = (A.ui.auditQ || '').toLowerCase(); const list = A.S.audit.slice().reverse().filter(a => !q || (a.summary + a.entity + a.action).toLowerCase().includes(q));
    return h`${head('Audit trail', 'Every change, newest first (last 5,000 kept, included in backups).')}
    <div class="card"><label class="f"><span>Search</span><input data-change="audit-q" value="${A.ui.auditQ || ''}"></label><div class="table-wrap"><table><thead><tr><th>When (UTC)</th><th>Action</th><th>Item</th><th>Summary</th></tr></thead><tbody>${list.slice(0, 500).map(a => h`<tr><td class="num small">${a.at.slice(0, 19).replace('T', ' ')}</td><td>${a.action}</td><td class="small">${a.entity}</td><td class="small">${a.summary}</td></tr>`)}</tbody></table></div></div>`;
  });
  A.on('audit-q', v => { A.ui.auditQ = v; A.render(); });

  // ================================================================ PROFILE GATE (hosted build ships without personal data)
  A.renderProfileGate = function () {
    return h`<div class="setup"><h1>Personal Finance</h1><p class="muted">This copy of the application contains no financial data. Load your private profile file (<b>my-profile.json</b>) or a backup made on another device. The file is read on this device only and is never uploaded.</p>
    <div class="card"><h2>Load your profile or backup</h2><input type="file" id="restore-file" accept=".json,application/json" aria-label="Profile or backup file"><div id="restore-result" style="margin-top:10px"></div>
    <p class="tiny">On a phone, the file can be in Downloads, Google Drive or My Files. After loading, delete any copy you no longer need (for example in Downloads or email).</p></div></div>`;
  };

  // ================================================================ FIRST-RUN SETUP
  A.renderSetup = function () {
    const S = A.S; const op = S.meta.openingDate; FE.ensureObligations(S, FE.addDays(A.today(), 100));
    const q = (name, label, opts, val) => A.f.select(name, label, opts, val);
    const ob = id => S.obligations.find(o => o.id === id) || {}; const amt = id => ob(id).amount; const lab = (n, id) => n + (amt(id) ? ' (' + M(amt(id)) + ')' : '');
    const ma0 = FE.latestUpdate(FE.loanById(S, 'ma') || { updates: [] }) || {}; const b26 = S.bonuses.find(x => x.year === 2026) || {}; const sd = (S.salaryDates || {})['2026-12'] || {};
    const dedOpts = [['pending', 'Not yet taken'], ['opening', 'Taken, and already reflected in the balances above'], ['after', 'Taken after I noted the balances (deduct it now)']];
    return h`<div class="setup"><h1>Welcome — confirm your starting position</h1><p class="muted">Your profile from the brief is pre-loaded. Confirm or correct the items that were uncertain on ${D(op)}. Anything you are unsure of can stay as it is; the app shows where unconfirmed figures affect projections.</p>
    ${A.testMode ? A.alertBox('info', 'Test mode', 'Separate test database — not your live data.') : ''}
    <form id="setup" class="stack" novalidate><div class="errors" hidden></div>
    <section class="card"><h2><span class="step-n">1</span>Bank balances on ${D(op)}</h2><div class="form-grid">${S.accounts.map((a, i) => h`${A.f.text('an' + i, 'Account ' + (i + 1) + ' name', a.name)}${A.f.money('ab' + i, 'Balance (Rs)', a.openingBalance)}`)}</div><p class="tiny">These are a snapshot. Your November salary is already inside them and is not added again.</p></section>
    <section class="card"><h2><span class="step-n">2</span>December automatic deductions (due ${D(FE.firstWorkingDay('2026-12', FE.holidayMap(S)))})</h2><div class="form-grid">${q('mcb', lab('MCB Investment Plan', 'mcb:2026-12'), dedOpts, 'pending')}${q('sicom', lab('SICOM Money Back Plan', 'sicom:2026-12'), dedOpts, 'pending')}${A.f.select('dedAcc', 'Deducted from', A.accOptions(), 'acc1')}</div></section>
    <section class="card"><h2><span class="step-n">3</span>Credit cards</h2><div class="form-grid">${S.cards.map((c, i) => h`${A.f.money('cb' + i, c.name + ' — outstanding before any 1 December automatic repayment', c.openingBalance)}${q('ca' + i, c.name + ' — automatic repayment this month', dedOpts.map(o => [o[0], o[1].replace('Not yet taken', 'Not yet taken / unknown')]), 'pending')}${A.f.money('cx' + i, c.name + ' — automatic repayment amount (if taken or known)', null)}`)}</div><p class="tiny">If an automatic repayment was taken, it reduces the card balance and what remains to be settled — it is never counted twice.</p></section>
    <section class="card"><h2><span class="step-n">4</span>December income</h2><div class="form-grid">${A.f.date('salDate', 'December salary date (expected before 24 December)', sd.date || '2026-12-23')}${A.f.check('salConf', 'This date is confirmed', false)}${A.f.money('bonusAmt', 'Bonus expected (net)', b26.expected)}${A.f.date('bonusDate', 'Bonus expected date', b26.expectedDate)}${q('board', 'December board fees', [['no', 'Not yet received'], ['yes', 'Already received (and in the balances above)'], ['after', 'Received after I noted the balances']], 'no')}${A.f.money('boardAmt', 'Board fees amount', S.settings.boardFeesExpected)}</div></section>
    <section class="card"><h2><span class="step-n">5</span>Bills still to pay in December</h2><div class="form-grid">${A.f.money('elec', 'Electricity bill amount', amt('electricity:2026-12'), { hint: 'Budget figure until you have the bill' })}${A.f.money('water', 'Water bill amount', amt('water:2026-12'))}${q('school', lab('December school fees', 'school:2026-12'), [['unpaid', 'Not yet paid'], ['paid', 'Already paid (reflected in balances)']], 'unpaid')}${A.f.money('exc', 'Exceptional December expenditure planned', amt('oneoff:dec-exceptional'))}</div></section>
    <section class="card"><h2><span class="step-n">6</span>Mutual Aid, reserve and car</h2><div class="form-grid">${A.f.money('np', 'Current Netpayoff (if you have a newer figure)', ma0.netpayoff)}${A.f.date('npDate', 'Netpayoff date', ma0.date)}
      ${A.f.select('reserve', 'Minimum emergency reserve', [['0', 'Not decided yet'], ['2500000', 'Rs 25,000'], ['5000000', 'Rs 50,000'], ['7500000', 'Rs 75,000'], ['10000000', 'Rs 100,000'], [String(FE.essentialMonthly(S) * 3), 'Three months of essentials (' + M(FE.essentialMonthly(S) * 3, { noDecimals: true }) + ')']], '0')}
      ${A.f.date('carDate', 'When is the Rs 50,000 annual car expenditure expected? (blank = unknown)', '')}</div></section>
    <div class="row"><button class="primary" type="button" data-act="setup-save">Save and open the dashboard</button><span class="small muted">You can change all of this later.</span></div></form>
    <section class="card" style="margin-top:18px"><h2>Moving from another device?</h2><p class="small muted">Restore a backup made on your computer or phone instead of completing this screen.</p><input type="file" id="restore-file" accept=".json,application/json" aria-label="Backup file"><div id="restore-result" style="margin-top:10px"></div></section></div>`;
  };
  A.on('setup-save', async () => {
    const form = document.getElementById('setup'); const d = A.formData(form); const err = form.querySelector('.errors');
    try {
      await A.commit('Starting position saved', S => {
        const op = S.meta.openingDate;
        S.accounts.forEach((a, i) => { a.name = (d['an' + i] || a.name).trim(); a.openingBalance = A.money(d['ab' + i], a.name + ' balance', { allowNegative: true }); });
        S.cards.forEach((c, i) => { c.openingBalance = A.money(d['cb' + i], c.name + ' balance'); });
        FE.ensureObligations(S, FE.addDays(A.today(), 100));
        for (const k of ['mcb', 'sicom']) if (d[k] !== 'pending') FE.recordObligationPayment(S, k + ':2026-12', { date: op, accountId: d.dedAcc, inOpeningBalance: d[k] === 'opening' });
        S.cards.forEach((c, i) => { const st = d['ca' + i]; const amt = A.money(d['cx' + i], c.name + ' automatic repayment', { optional: true }); const oid = c.id + '_auto:2026-12'; if (amt != null) FE.updateObligation(S, oid, { amount: amt }); if (st !== 'pending') { if (amt == null) throw new Error('Enter the automatic repayment amount for ' + c.name + '.'); FE.recordObligationPayment(S, oid, { date: op, amount: amt, accountId: d.dedAcc, inOpeningBalance: st === 'opening' }); } });
        S.salaryDates['2026-12'] = { date: A.reqDate(d.salDate, 'Salary date'), confirmed: d.salConf, note: d.salConf ? 'Confirmed at setup' : 'Expected — not confirmed' };
        const b = S.bonuses.find(x => x.year === 2026); b.expected = A.money(d.bonusAmt, 'Bonus'); b.expectedDate = A.reqDate(d.bonusDate, 'Bonus date');
        if (d.board !== 'no') FE.receiveIncome(S, 'board:2026-12', { date: op, amount: A.money(d.boardAmt, 'Board fees'), accountId: S.accounts[0].id, notes: d.board === 'yes' ? 'Already in opening balance' : '' });
        if (d.board === 'yes') { const tx = S.transactions.find(t => t.incomeKey === 'board:2026-12'); tx.inOpeningBalance = true; }
        FE.updateObligation(S, 'electricity:2026-12', { amount: A.money(d.elec, 'Electricity') });
        FE.updateObligation(S, 'water:2026-12', { amount: A.money(d.water, 'Water') });
        FE.updateObligation(S, 'oneoff:dec-exceptional', { amount: A.money(d.exc, 'Exceptional expenditure') });
        if (d.school === 'paid') FE.recordObligationPayment(S, 'school:2026-12', { date: op, inOpeningBalance: true });
        const maU = FE.latestUpdate(FE.loanById(S, 'ma')) || {}; const np = A.money(d.np, 'Netpayoff'); if (np !== maU.netpayoff || d.npDate !== maU.date) { const ma = FE.loanById(S, 'ma'); const pa = FE.principalAt(ma, A.reqDate(d.npDate)); FE.addLoanUpdate(S, 'ma', { date: d.npDate, principal: pa.principal, netpayoff: np, note: 'Netpayoff entered at setup (principal modelled)' }); }
        if (d.reserve !== '0') { S.settings.emergencyReserve = Number(d.reserve); S.settings.emergencyReserveConfirmed = true; }
        if (d.carDate) { const f = S.funds.find(x => x.id === 'car_annual'); f.spend = { mode: 'dated', plans: [{ date: A.reqDate(d.carDate), amount: 5000000, note: 'Annual car expenditure' }] }; }
        S.meta.setupComplete = true; FE.ensureDefaults(S); S.checkins[A.today()] = { status: 'setup', at: new Date().toISOString() }; FE.audit(S, 'setup', 'profile', '-', 'Initial configuration confirmed');
      }, { throwErrors: true });
    } catch (e) { err.hidden = false; err.textContent = (e.errors || [e.message]).join(' '); window.scrollTo(0, 0); }
  });

  // ================================================================ BOOTSTRAP
  A.boot = async function () {
    let s = null;
    try { s = await A.store.load(); } catch (e) { console.error(e); }
    if (s) { try { s = FE.migrate(s).state; } catch (e) { document.getElementById('root').innerHTML = String(A.alertBox('critical', 'Stored data needs a newer version of the application', e.message)); return; } }
    else { s = FE.createDefaultState({ dataset: A.testMode ? 'test' : 'live' }); s.meta._force = true; await A.store.save(s); }
    A.S = FE.ensureDefaults(s); FE.ensureObligations(A.S, FE.addDays(A.today(), 100));
    if (A.S.settings.pin) A.locked = true;
    if (navigator.storage && navigator.storage.persist) { navigator.storage.persisted().then(p => p || navigator.storage.persist()).then(p => { A.ui.persisted = !!p; }).catch(() => { A.ui.persisted = false; }); }
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !window.AndroidBridge) navigator.serviceWorker.register('sw.js').catch(() => { });
    window.addEventListener('focus', async () => { try { const cur = await A.store.load(); if (cur && cur.meta.revision > A.S.meta.revision) { A.S = cur; A.render(); A.toast('Updated with changes made in another window'); } } catch (e) { /* ignore */ } });
    window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').addEventListener && window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => A.afterRender());
    A.render();
    window.__appReady = true;
    setTimeout(() => A.maybeCheckin(), 300);
  };
})(window.APP);
