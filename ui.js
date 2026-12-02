/* UI core: escaping/templating, storage (IndexedDB), modals, forms, charts, routing. */
window.APP = (function () {
  'use strict';
  const A = {};
  // ------------------------------------------------------------ templating with automatic escaping
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  A.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ESC[c]);
  class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
  A.raw = s => new Raw(s);
  const rend = v => v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(rend).join('') : A.esc(v);
  A.h = (strings, ...vals) => { let o = ''; strings.forEach((s, i) => { o += s; if (i < vals.length) o += rend(vals[i]); }); return new Raw(o); };
  const h = A.h;
  A.M = (c, o) => FE.fmtMoney(c, o); A.D = (d, o) => FE.fmtDate(d, o);
  A.Mc = (c, o) => h`<span class="num ${c < 0 ? 'neg' : ''}">${FE.fmtMoney(c, o)}</span>`;

  // ------------------------------------------------------------ environment
  A.params = new URLSearchParams(location.search);
  const dbSuffix = (A.params.get('db') || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 30);
  A.dbName = 'mauritius-finance' + (dbSuffix ? '-' + dbSuffix : '');
  A.testMode = !!dbSuffix;
  A.today = () => { const t = A.params.get('today'); return t && FE.isValidDate(t) ? t : FE.todayMU(); };

  // ------------------------------------------------------------ storage
  let dbp = null; A.storageKind = 'indexeddb';
  function idb() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('IndexedDB unavailable'));
      const r = indexedDB.open(A.dbName, 1);
      r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv'); if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'id' }); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('Database blocked by another window'));
    });
    return dbp;
  }
  function run(store, mode, fn) {
    return idb().then(db => new Promise((res, rej) => {
      const t = db.transaction(store, mode); const os = t.objectStore(store); let out;
      Promise.resolve(fn(os, v => { out = v; }, () => t.abort())).catch(e => { try { t.abort(); } catch (x) { /* ignore */ } rej(e); });
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error || new Error('Storage error')); t.onabort = () => rej(t.error || new Error('CONFLICT'));
    }));
  }
  const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  A.store = {
    async load() {
      try { return await run('kv', 'readonly', (os, set) => reqP(os.get('state')).then(set)); }
      catch (e) { A.storageKind = 'localStorage'; const s = localStorage.getItem(A.dbName + ':state'); return s ? JSON.parse(s) : null; }
    },
    // Optimistic concurrency: refuses to overwrite a newer revision written by another window.
    async save(state) {
      if (A.storageKind === 'localStorage') { localStorage.setItem(A.dbName + ':state', JSON.stringify(state)); return; }
      let conflict = false;
      await run('kv', 'readwrite', (os, set, abort) => reqP(os.get('state')).then(cur => {
        if (cur && cur.meta && state.meta.revision - 1 !== cur.meta.revision && !state.meta._force) { conflict = true; abort(); return; }
        delete state.meta._force; os.put(JSON.parse(JSON.stringify(state)), 'state');
      })).catch(e => { if (!conflict) throw e; });
      if (conflict) { const e = new Error('Your data was changed in another window or tab. Reload this page before making further changes.'); e.conflict = true; throw e; }
    },
    async snapshot(state, label) {
      if (A.storageKind !== 'indexeddb') return;
      const id = new Date().toISOString();
      await run('snapshots', 'readwrite', os => { os.put({ id, label, revision: state.meta.revision, state: JSON.parse(JSON.stringify(state)) }); });
      const all = await A.store.snapshots();
      if (all.length > 15) await run('snapshots', 'readwrite', os => { all.slice(0, all.length - 15).forEach(s => os.delete(s.id)); });
    },
    async snapshots() { if (A.storageKind !== 'indexeddb') return []; return run('snapshots', 'readonly', (os, set) => reqP(os.getAll()).then(v => set(v.map(s => ({ id: s.id, label: s.label, revision: s.revision }))))); },
    async getSnapshot(id) { return run('snapshots', 'readonly', (os, set) => reqP(os.get(id)).then(set)); },
    async wipe() { if (A.storageKind === 'localStorage') { localStorage.removeItem(A.dbName + ':state'); return; } await run('kv', 'readwrite', os => { os.delete('state'); }); }
  };

  // ------------------------------------------------------------ state commit with rollback
  A.S = null;
  A.commit = async function (label, fn, opts) {
    opts = opts || {};
    const before = JSON.stringify(A.S);
    try {
      const r = fn(A.S);
      A.S.meta.revision += 1;
      const day = A.today();
      if (A.S.meta.lastSnapshotDay !== day) { A.S.meta.lastSnapshotDay = day; await A.store.snapshot(JSON.parse(before), 'Automatic daily snapshot'); }
      await A.store.save(A.S);
      if (label && !opts.silent) A.toast(label, opts.undo);
      A.render();
      return r;
    } catch (e) {
      A.S = JSON.parse(before);
      if (e.duplicate && opts.onDuplicate) return opts.onDuplicate(e);
      if (opts.throwErrors) throw e;
      A.toast((e.errors || [e.message]).join(' '), null, true);
      return undefined;
    }
  };

  // ------------------------------------------------------------ toast & modal
  A.toast = function (msg, undo, isErr) {
    let w = document.querySelector('.toast-wrap'); if (!w) { w = document.createElement('div'); w.className = 'toast-wrap'; w.setAttribute('role', 'status'); w.setAttribute('aria-live', 'polite'); document.body.appendChild(w); }
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; if (isErr) t.style.background = '#8f1d14';
    if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { t.remove(); undo(); }; t.appendChild(b); }
    w.appendChild(t); setTimeout(() => t.remove(), undo ? 9000 : (isErr ? 7000 : 3500));
  };
  A.modal = function (opts) {
    A.closeModal();
    const bg = document.createElement('div'); bg.className = 'modal-bg' + (opts.sheet ? ' sheet-bg' : '');
    bg.innerHTML = String(h`<div class="modal ${opts.wide ? 'wide' : ''} ${opts.sheet ? 'sheet' : ''}" role="dialog" aria-modal="true" aria-label="${opts.title}">
      <div class="row between"><h2 style="margin:0">${opts.title}</h2><button class="small" data-close aria-label="Close">✕</button></div>
      <form novalidate><div class="errors" hidden></div>${opts.body}
      <div class="modal-actions">${opts.extraActions || ''}<button type="button" data-close>${opts.cancelLabel || 'Cancel'}</button>${opts.onSubmit ? h`<button type="submit" class="primary">${opts.submitLabel || 'Save'}</button>` : ''}</div></form></div>`);
    document.body.appendChild(bg);
    const form = bg.querySelector('form'); const errBox = bg.querySelector('.errors');
    bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-close]')) A.closeModal(); });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      try { const ok = await opts.onSubmit(A.formData(form), form); if (ok !== false) A.closeModal(); }
      catch (err) { errBox.hidden = false; errBox.textContent = (err.errors || [err.message]).join(' '); }
    });
    if (opts.onMount) opts.onMount(form, bg);
    const first = form.querySelector('input:not([type=hidden]),select,textarea'); if (first) first.focus();
    document.addEventListener('keydown', A._esc = e => { if (e.key === 'Escape') A.closeModal(); });
    return { form, el: bg, setError: m => { errBox.hidden = !m; errBox.textContent = m || ''; } };
  };
  A.closeModal = () => { document.querySelectorAll('.modal-bg').forEach(m => m.remove()); if (A._esc) document.removeEventListener('keydown', A._esc); };
  A.confirm = (title, text, label, danger) => new Promise(res => {
    A.modal({ title, body: h`<p>${text}</p>`, submitLabel: label || 'Confirm', onSubmit: () => { res(true); } });
    const b = document.querySelector('.modal button[type=submit]'); if (danger && b) { b.classList.remove('primary'); b.classList.add('danger'); }
    document.querySelectorAll('.modal [data-close]').forEach(x => x.addEventListener('click', () => res(false)));
  });
  A.formData = form => { const o = {}; for (const el of form.elements) { if (!el.name) continue; if (el.type === 'checkbox') o[el.name] = el.checked; else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; } else o[el.name] = el.value; } return o; };

  // ------------------------------------------------------------ form fields
  const fld = (label, inner, hint, full) => h`<label class="f ${full ? 'full' : ''}"><span>${label}</span>${inner}${hint ? h`<div class="hint">${hint}</div>` : ''}</label>`;
  A.f = {
    text: (name, label, value, o) => { o = o || {}; return fld(label, h`<input name="${name}" value="${value == null ? '' : value}" ${o.required ? A.raw('required') : ''} maxlength="${o.max || 200}" placeholder="${o.placeholder || ''}">`, o.hint, o.full); },
    money: (name, label, cents, o) => { o = o || {}; return fld(label, h`<input name="${name}" inputmode="decimal" autocomplete="off" value="${cents == null ? '' : FE.centsToPlain(cents)}" placeholder="${o.placeholder || '0.00'}" data-money>`, o.hint, o.full); },
    date: (name, label, value, o) => { o = o || {}; return fld(label, h`<input type="date" name="${name}" value="${value || ''}" min="2000-01-01" max="2099-12-31">`, o.hint, o.full); },
    month: (name, label, value, o) => { o = o || {}; return fld(label, h`<input type="month" name="${name}" value="${value || ''}">`, o.hint, o.full); },
    number: (name, label, value, o) => { o = o || {}; return fld(label, h`<input type="number" name="${name}" value="${value == null ? '' : value}" step="${o.step || 1}" min="${o.min == null ? '' : o.min}" max="${o.max == null ? '' : o.max}">`, o.hint, o.full); },
    select: (name, label, options, value, o) => { o = o || {}; return fld(label, h`<select name="${name}">${options.map(op => { const [v, t] = Array.isArray(op) ? op : [op, op]; return h`<option value="${v}" ${String(v) === String(value) ? A.raw('selected') : ''}>${t}</option>`; })}</select>`, o.hint, o.full); },
    check: (name, label, checked, o) => h`<label class="check ${o && o.full ? 'full' : ''}"><input type="checkbox" name="${name}" ${checked ? A.raw('checked') : ''}> ${label}</label>`,
    area: (name, label, value, o) => { o = o || {}; return fld(label, h`<textarea name="${name}" rows="${o.rows || 2}" maxlength="2000">${value || ''}</textarea>`, o.hint, o.full !== false); }
  };
  A.money = (v, label, opts) => { // parse a money field, throwing a friendly error
    opts = opts || {};
    if ((v == null || String(v).trim() === '') && opts.optional) return null;
    const c = FE.parseMoney(v);
    if (c == null) throw new Error((label || 'Amount') + ': enter a number with up to two decimals.');
    if (!opts.allowNegative && c < 0) throw new Error((label || 'Amount') + ' cannot be negative.');
    if (Math.abs(c) > FE.MAX_AMOUNT) throw new Error((label || 'Amount') + ' exceeds the Rs 100,000,000 safety limit.');
    return c;
  };
  A.reqDate = (v, label) => { if (!FE.isValidDate(v)) throw new Error((label || 'Date') + ' is required.'); return v; };
  A.accOptions = (incArchived) => A.S.accounts.filter(a => incArchived || !a.archived).map(a => [a.id, a.name + (a.purpose ? ' — ' + a.purpose : '')]);
  A.catOptions = () => { const out = []; const cats = FE.activeCategories(A.S); cats.filter(c => !c.parentId).forEach(c => { out.push([c.id, c.name]); cats.filter(s => s.parentId === c.id).forEach(s => out.push([s.id, '— ' + s.name])); }); return out; };
  A.catName = id => (A.S.categories.find(c => c.id === id) || {}).name || '—';
  A.accName = id => (A.S.accounts.find(a => a.id === id) || {}).name || '—';

  // ------------------------------------------------------------ small components
  A.badge = (kind, text) => h`<span class="badge b-${kind}">${text || ({ actual: 'Actual', confirmed: 'Confirmed', estimated: 'Estimated', projected: 'Projected', unconfirmed: 'Unconfirmed' }[kind] || kind)}</span>`;
  A.explain = (body, summary) => h`<details class="explain"><summary>${summary || 'How is this calculated?'}</summary><div class="body">${body}</div></details>`;
  A.alertBox = (level, title, detail) => h`<div class="alert ${level}" role="${level === 'critical' ? 'alert' : 'note'}"><span class="icon" aria-hidden="true">${{ critical: '!', warning: '▲', info: 'i', good: '✓' }[level]}</span><div><b>${title}</b>${detail ? h`<span class="small">${detail}</span>` : ''}</div></div>`;
  A.bar = (pct, cls, tickPct) => h`<div class="bar" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><i class="${cls || ''}" style="width:${Math.max(0, Math.min(100, pct))}%"></i>${tickPct != null ? h`<span class="tick" style="left:${Math.max(0, Math.min(100, tickPct))}%"></span>` : ''}</div>`;
  A.statusBadge = st => { const m = { paid: ['good', 'Paid'], nil: ['muted', 'Nothing due'], partial: ['warn', 'Partially paid'], overdue: ['bad', 'Overdue'], failed: ['bad', 'Failed'], 'due-today': ['warn', 'Due today'], upcoming: ['info', 'Upcoming'], cancelled: ['muted', 'Cancelled'], expected: ['info', 'Expected'], received: ['good', 'Received'], 'in-opening': ['muted', 'In opening balance'], delayed: ['bad', 'Delayed'] }[st] || ['muted', st]; return A.badge(m[0], m[1]); };
  A.kv = rows => h`<div class="kv">${rows.map(r => r ? h`<div class="${r[2] ? 'total' : ''}">${r[0]}</div><div class="${r[2] ? 'total' : ''}">${r[1]}</div>` : '')}</div>`;
  A.inApp = () => !!(window.AndroidBridge && window.AndroidBridge.saveFile);
  A.download = (name, content, type) => {
    if (A.inApp() && typeof content === 'string') { // Android app: write straight to the phone's Download folder
      const r = String(window.AndroidBridge.saveFile(name, (type || 'text/plain').split(';')[0], content));
      if (r.indexOf('ERROR') === 0) A.toast('Could not save the file: ' + r.slice(6), null, true); else A.toast('Saved to ' + r);
      return;
    }
    const blob = content instanceof Blob ? content : new Blob([content], { type: type || 'text/plain;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };

  // ------------------------------------------------------------ charts (SVG, no libraries)
  const charts = {}; let chartSeq = 0;
  const kfmt = c => { const r = c / 100; const a = Math.abs(r); return (r < 0 ? '-' : '') + (a >= 1e6 ? (a / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'm' : a >= 1e3 ? Math.round(a / 1e3) + 'k' : Math.round(a)); };
  A.lineChart = function (cfg) {
    const id = 'ch' + (++chartSeq); const W = 760, H = cfg.height || 230, L = 52, R = 12, T = 10, B = 26;
    const all = cfg.series.flatMap(s => s.points.map(p => p[1])).concat(cfg.refs ? cfg.refs.map(r => r.value) : []).concat([0]);
    let ymin = Math.min.apply(null, all), ymax = Math.max.apply(null, all); if (ymin === ymax) ymax = ymin + 100000;
    const pad = (ymax - ymin) * 0.06; ymin -= pad; ymax += pad;
    const xs = cfg.series[0].points.map(p => p[0]); const n = xs.length; if (!n) return h`<p class="muted">No data.</p>`;
    const X = i => L + (n === 1 ? 0 : i * (W - L - R) / (n - 1)); const Y = v => T + (ymax - v) * (H - T - B) / (ymax - ymin);
    const step = Math.pow(10, Math.floor(Math.log10((ymax - ymin) / 4))); const nice = [1, 2, 2.5, 5, 10].map(m => m * step).find(s => (ymax - ymin) / s <= 5) || step * 10;
    let grid = ''; for (let v = Math.ceil(ymin / nice) * nice; v <= ymax; v += nice) grid += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${A.esc(kfmt(v))}</text>`;
    const tickEvery = Math.max(1, Math.ceil(n / 7)); let xt = '';
    for (let i = 0; i < n; i += tickEvery) xt += `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${A.esc(cfg.xLabel ? cfg.xLabel(xs[i]) : xs[i])}</text>`;
    const paths = cfg.series.map((s, si) => `<path d="${s.points.map((p, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('')}" fill="none" stroke="var(--series-${si + 1})" stroke-width="2" ${s.dashed ? 'stroke-dasharray="5 4"' : ''} stroke-linejoin="round"/>`).join('');
    const refs = (cfg.refs || []).map(r => `<line x1="${L}" x2="${W - R}" y1="${Y(r.value)}" y2="${Y(r.value)}" stroke="var(--bad)" stroke-dasharray="3 3" stroke-width="1.5"/><text x="${W - R}" y="${Y(r.value) - 4}" text-anchor="end" fill="var(--bad)" font-size="11">${A.esc(r.label)}</text>`).join('');
    const zero = ymin < 0 ? `<line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--text-3)" stroke-width="1"/>` : '';
    charts[id] = { cfg, X, Y, n, xs, W, H };
    return h`<div class="chart" data-chart="${id}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${cfg.title || 'Chart'}"><g class="axis">${A.raw(grid + xt)}</g>${A.raw(zero + refs + paths)}<line class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--text-3)" stroke-width="1" visibility="hidden"/><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" class="hit"/></svg><div class="tooltip"></div>
      <div class="legend">${cfg.series.map((s, si) => h`<span><i class="${s.dashed ? 'dash' : ''}" style="background:var(--series-${si + 1});color:var(--series-${si + 1})"></i>${s.name}</span>`)}${(cfg.refs || []).map(r => h`<span><i class="dash" style="color:var(--bad)"></i>${r.label}</span>`)}</div></div>`;
  };
  A.bindCharts = function (root) {
    (root || document).querySelectorAll('.chart[data-chart]').forEach(el => {
      const c = charts[el.dataset.chart]; if (!c || el._bound) return; el._bound = true;
      const svg = el.querySelector('svg'), tip = el.querySelector('.tooltip'), cross = el.querySelector('.cross');
      const move = e => {
        const r = svg.getBoundingClientRect(); const x = (e.clientX - r.left) * c.W / r.width;
        let i = Math.round((x - c.X(0)) / ((c.X(c.n - 1) - c.X(0)) || 1) * (c.n - 1)); i = Math.max(0, Math.min(c.n - 1, i));
        cross.setAttribute('x1', c.X(i)); cross.setAttribute('x2', c.X(i)); cross.setAttribute('visibility', 'visible');
        tip.style.display = 'block';
        tip.innerHTML = String(h`<b>${c.cfg.tipLabel ? c.cfg.tipLabel(c.xs[i]) : c.xs[i]}</b>${c.cfg.series.map(s => h`<div>${s.name}: ${FE.fmtMoney(s.points[i][1])}</div>`)}`);
        const px = c.X(i) * r.width / c.W; tip.style.left = Math.min(px + 12, r.width - tip.offsetWidth - 4) + 'px'; tip.style.top = '8px';
      };
      svg.addEventListener('mousemove', move); svg.addEventListener('mouseleave', () => { tip.style.display = 'none'; cross.setAttribute('visibility', 'hidden'); });
    });
  };
  A.barPairs = function (rows, opts) { // rows: [{label, a, b}] a=allowance b=spent
    const max = Math.max.apply(null, rows.flatMap(r => [r.a, r.b]).concat([1]));
    return h`<div class="stack">${rows.map(r => h`<div><div class="row between small"><span>${r.label}</span><span class="num">${FE.fmtMoney(r.b)} of ${FE.fmtMoney(r.a)}</span></div>
      <div class="bar" title="${r.label}: spent ${FE.fmtMoney(r.b)} of ${FE.fmtMoney(r.a)}"><i class="${r.b > r.a ? 'bad' : ''}" style="width:${Math.min(100, r.b / max * 100)}%"></i><span class="tick" style="left:${Math.min(100, r.a / max * 100)}%"></span></div></div>`)}
      ${opts && opts.legend !== false ? h`<div class="legend"><span><i style="background:var(--series-1)"></i>Spent</span><span><i style="background:var(--text-2);width:2px;height:10px"></i>Allowance</span></div>` : ''}</div>`;
  };

  // ------------------------------------------------------------ routing & shell
  A.pages = {}; A.navGroups = [];
  A.page = (id, label, group, renderFn) => { A.pages[id] = { id, label, group, render: renderFn }; let g = A.navGroups.find(x => x.name === group); if (!g) A.navGroups.push(g = { name: group, ids: [] }); g.ids.push(id); };
  A.current = () => (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'overview';
  A.go = id => { location.hash = '#/' + id; };
  A.ui = {}; // per-page transient UI state
  A.render = function () {
    const root = document.getElementById('root');
    if (!A.S) return;
    if (A.locked) { root.innerHTML = String(A.lockScreen()); return; }
    if (A.S.meta.needsProfile) { root.innerHTML = String(A.renderProfileGate()); A.afterRender(); return; }
    if (!A.S.meta.setupComplete) { root.innerHTML = String(A.renderSetup()); A.afterRender(); return; }
    const id = A.pages[A.current()] ? A.current() : 'overview'; const p = A.pages[id];
    let body;
    try { body = p.render(); } catch (e) { console.error(e); body = h`<div class="card">${A.alertBox('critical', 'This page could not be displayed', e.message)}</div>`; }
    const scrollY = window.scrollY; const keepScroll = A._lastPage === id;
    root.innerHTML = String(h`${A.testMode || A.params.get('today') ? h`<div class="banner">Test mode${A.testMode ? ' — separate database "' + A.dbName + '"' : ''}${A.params.get('today') ? ' — date fixed at ' + A.D(A.today()) : ''}. Not your live data.</div>` : ''}
      ${A.storageKind !== 'indexeddb' ? h`<div class="banner">IndexedDB is unavailable in this browser; data is kept in less robust local storage. Back up frequently.</div>` : ''}
      <div class="app"><nav class="sidebar" aria-label="Main"><div class="brand"><span aria-hidden="true">₨</span><div>Personal Finance<small>Mauritius · v${FE.APP_VERSION}</small></div></div>
      ${A.navGroups.map(g => h`<div class="nav-group">${g.name}</div><div class="nav">${g.ids.map(i => h`<a href="#/${i}" class="${i === id ? 'active' : ''}" ${i === id ? A.raw('aria-current="page"') : ''}>${A.pages[i].label}</a>`)}</div>`)}
      </nav><main class="main" id="main">${body}</main></div>
      <nav class="bnav no-print" aria-label="Quick navigation"><a href="#/overview" class="${id === 'overview' ? 'on' : ''}"><span aria-hidden="true">⌂</span>Home</a><a href="#/weekly" class="${id === 'weekly' ? 'on' : ''}"><span aria-hidden="true">▦</span>Week</a><button class="bnav-add" data-act="quick-add" aria-label="Add an expense">+</button><a href="#/calendar" class="${id === 'calendar' ? 'on' : ''}"><span aria-hidden="true">◷</span>Bills</a><button data-act="menu" aria-label="Open menu"><span aria-hidden="true">☰</span>Menu</button></nav>
      ${!['transactions', 'overview'].includes(id) ? h`<button class="primary fab no-print" data-act="quick-add">+ Add transaction</button>` : ''}`);
    A._lastPage = id; if (keepScroll) window.scrollTo(0, scrollY); else window.scrollTo(0, 0);
    A.afterRender();
  };
  A.afterRender = () => { A.bindCharts(); document.documentElement.dataset.theme = A.themeFor(); };
  A.themeFor = () => { const t = A.S && A.S.settings.theme; if (t === 'light' || t === 'dark') return t; return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; };
  A.actions = {}; // data-act handlers
  A.on = (name, fn) => { A.actions[name] = fn; };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const fn = A.actions[el.dataset.act]; if (!fn) return; e.preventDefault(); fn(el.dataset, el, e);
  });
  document.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (!el) return; const fn = A.actions[el.dataset.change]; if (fn) fn(el.value, el, e); });
  A.on('menu', () => document.querySelector('.sidebar').classList.toggle('open'));
  window.addEventListener('hashchange', () => A.render());
  return A;
})();
