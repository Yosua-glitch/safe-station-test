/* Lofi Station - core: page navigation without reloads, storage, nav, Pomodoro, notes, tasks.
   Pages are swapped in place (like a single-page app) so the audio engine in audio.js is never
   destroyed. Every page is still its own real .html file with its own URL. */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const fmt = s => { s = Math.max(0, Math.floor(+s || 0)); return String(s / 60 | 0).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- storage: namespaced, never throws ---------- */
/* Keys start with "lofi." because every repo on username.github.io shares one localStorage. */
const KEY = 'lofi.';
const LS = {
  get(k, d) { try { const v = localStorage.getItem(KEY + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) {} },
  getRaw(k, d) { try { const v = localStorage.getItem(KEY + k); return v === null ? d : v; } catch (e) { return d; } },
  setRaw(k, v) { try { localStorage.setItem(KEY + k, v); } catch (e) {} }
};

const Lofi = window.Lofi = { $, $$, fmt, esc, LS, pages: {}, timers: [] };
Lofi.page = (name, fn) => { Lofi.pages[name] = fn; };
Lofi.every = (fn, ms) => { const id = setInterval(fn, ms); Lofi.timers.push(id); return id; };   /* cleared on page change */

/* ---------- credits.csv (shared by the credits page and the music list) ---------- */
function parseCSV(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
    else f += c;
  }
  row.push(f); if (row.some(x => x.trim())) rows.push(row);
  const h = (rows.shift() || []).map(x => x.trim().toLowerCase());
  return rows.map(r => Object.fromEntries(h.map((k, i) => [k, (r[i] || '').trim()])));
}
let _credits;
Lofi.credits = () => _credits ||= fetch('audio/credits.csv').then(r => r.ok ? r.text() : '').then(parseCSV).catch(() => []);

/* ---------- nav ---------- */
const NAV = [['Live Radio', 'index.html'], ['Chill Beats', 'index.html#playlists'], ['Timer', 'timer.html'], ['Cozy Room', 'room.html'], ['Community', 'community.html'], ['Store', 'store.html']];
const KNOWN = ['index', 'timer', 'room', 'community', 'store', 'credits'];
/* GitHub Pages also serves /timer (no .html) and /repo/ (no file name), so compare without extension. */
const pageName = () => (location.pathname.split('/').pop() || 'index').replace(/\.html$/, '');
function closeNav() {
  const el = $('#nav');
  if (!el) return;
  el.classList.remove('nav-open');
  const btn = $('#nav-toggle', el);
  if (btn) btn.setAttribute('aria-expanded', 'false');
}
function bindNav() {
  const el = $('#nav'); if (!el) return;
  const here = pageName();
  el.classList.remove('nav-open');
  el.innerHTML =
    '<a class="brand" href="index.html">Lofi Station</a>' +
    '<div class="nav-end">' +
      '<button type="button" class="install-btn" id="install-app" hidden>Install App</button>' +
      '<button type="button" class="nav-toggle" id="nav-toggle" aria-expanded="false" aria-controls="nav-menu" aria-label="Menu">' +
        '<span>Menu</span>' +
        '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7.5l5 5 5-5"/></svg>' +
      '</button>' +
    '</div>' +
    '<nav id="nav-menu">' + NAV.map(([n, h]) => {
      const on = !h.includes('#') && h.replace(/\.html$/, '') === here;
      return `<a href="${h}"${on ? ' class="on" aria-current="page"' : ''}>${n}</a>`;
    }).join('') + '</nav>';
  updateInstallBtn();
  const ib = $('#install-app', el);
  if (ib) ib.onclick = triggerInstall;
  const tg = $('#nav-toggle', el);
  if (tg) tg.onclick = () => {
    const open = el.classList.toggle('nav-open');
    tg.setAttribute('aria-expanded', String(open));
  };
  $$('#nav-menu a', el).forEach(a => a.addEventListener('click', closeNav));
}
document.addEventListener('click', e => {
  const el = $('#nav');
  if (el && el.classList.contains('nav-open') && !el.contains(e.target)) closeNav();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeNav();
});

/* ---------- PWA install prompt, standalone detection, service worker & offline notice ---------- */
let deferredPrompt = null;
const isStandalone = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function updateInstallBtn() {
  const ib = $('#install-app');
  if (!ib) return;
  ib.hidden = isStandalone();
  if (deferredPrompt) ib.textContent = 'Install App';
  else if (isIos()) ib.textContent = 'Add to Home';
  else ib.textContent = 'Install App';
}

function showInstallModal(title, bodyHtml) {
  let dlg = $('#pwa-modal');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'pwa-modal';
    dlg.setAttribute('data-keep', '');
    dlg.innerHTML = '<div class="pwa-modal-card"><h3 id="pwa-modal-t"></h3><div id="pwa-modal-b"></div><div class="row" style="margin:14px 0 0;justify-content:flex-end"><button type="button" class="btn" id="pwa-modal-ok">Got it</button></div></div>';
    document.body.appendChild(dlg);
    $('#pwa-modal-ok', dlg).onclick = () => dlg.close();
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  }
  $('#pwa-modal-t', dlg).textContent = title;
  $('#pwa-modal-b', dlg).innerHTML = bodyHtml;
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
}

async function triggerInstall() {
  if (isStandalone()) { updateInstallBtn(); return; }
  if (deferredPrompt) {
    try {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') deferredPrompt = null;
    } catch (e) {}
    updateInstallBtn();
    return;
  }
  if (isIos()) {
    showInstallModal(
      'Install Lofi Station',
      '<p>On iPhone or iPad Safari:</p><ol class="pwa-steps"><li>Tap the <b>Share</b> icon (square with arrow up).</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b> to open Lofi Station like an app.</li></ol>'
    );
    return;
  }
  showInstallModal(
    'Install Lofi Station',
    '<p>Install from your browser menu to run Lofi Station in its own window:</p><ul class="pwa-steps"><li><b>Chrome / Edge (Android or Desktop):</b> open the browser menu (⋮) and choose <b>Install app</b> or <b>Add to Home screen</b>.</li><li><b>Firefox / Safari:</b> add a bookmark or use <b>Add to Dock / Home Screen</b>.</li></ul>'
  );
}

addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPrompt = e;
  updateInstallBtn();
});
addEventListener('appinstalled', () => {
  deferredPrompt = null;
  updateInstallBtn();
});
if (window.matchMedia) {
  const mq = window.matchMedia('(display-mode: standalone)');
  if (mq.addEventListener) mq.addEventListener('change', updateInstallBtn);
}

function bindOfflineBanner() {
  let bar = $('#offline-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'offline-bar';
    bar.setAttribute('data-keep', '');
    bar.setAttribute('role', 'status');
    bar.textContent = 'Offline mode — local songs, saved notes & built-in ambience still work.';
    document.body.appendChild(bar);
  }
  bar.hidden = navigator.onLine !== false;
}
addEventListener('online', bindOfflineBanner);
addEventListener('offline', bindOfflineBanner);

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

/* ---------- pomodoro: timestamp based, global (keeps ticking and chimes on any page) ---------- */
const M = { f: 25, s: 5, l: 15 };
const POMO_LIM = { f: [1, 120], s: [1, 60], l: [1, 60] };     /* minutes: focus 1-120, breaks 1-60 */
{ const c = LS.get('pomoCfg', null); if (c && typeof c === 'object') for (const k of ['f', 's', 'l']) { const v = Math.floor(+c[k]); if (v >= POMO_LIM[k][0] && v <= POMO_LIM[k][1]) M[k] = v; } }
const today = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
const sessGet = () => { const s = LS.get('sess', null); return s && s.d === today() ? s.n | 0 : 0; };
let baseTitle = document.title;
let pm = (() => { const s = LS.get('pomo', null); return s && M[s.mode] ? { mode: s.mode, left: s.left | 0 || M[s.mode] * 60, end: +s.end || 0, running: !!s.running } : { mode: 'f', left: 1500, end: 0, running: false }; })();
const remain = () => pm.running ? Math.max(0, Math.ceil((pm.end - Date.now()) / 1000)) : pm.left;
const pSave = () => LS.set('pomo', pm);
function pd() {
  document.title = pm.running ? fmt(remain()) + ' · ' + baseTitle : baseTitle;
  const ck = $('#clock'); if (!ck) return;
  ck.textContent = fmt(remain());
  $('#start').textContent = pm.running ? 'Pause' : 'Start';
  $$('.mode').forEach(b => b.classList.toggle('on', b.dataset.m === pm.mode));
  const s = $('#sess'); if (s) s.textContent = sessGet();
}
function finish(silent) {
  const was = pm.mode;
  pm.running = false;
  if (pm.mode === 'f') { const n = sessGet() + 1; LS.set('sess', { d: today(), n }); pm.mode = n % 4 === 0 ? 'l' : 's'; }   /* focus -> break (long after every 4th) */
  else pm.mode = 'f';
  pm.left = M[pm.mode] * 60; pSave();
  if (!silent && Lofi.audio) Lofi.audio.chime();
  if (!silent) notifyDone(was);
  pd();
}
if (pm.running && remain() <= 0) finish(true);   /* it ran out while the tab was closed */
setInterval(() => { if (pm.running) { if (remain() <= 0) finish(false); else pd(); } }, 500);
document.addEventListener('visibilitychange', pd);
/* Android Chrome only allows notifications through the service worker, so try that first */
function notifyDone(was) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const title = was === 'f' ? 'Focus session complete' : 'Break is over';
  const opts = { body: was === 'f' ? 'Time for a ' + (pm.mode === 'l' ? 'long' : 'short') + ' break.' : 'Ready for the next focus session?', icon: 'icons/pwa-192x192.png', tag: 'lofi-pomodoro' };
  const fallback = () => { try { new Notification(title, opts); } catch (e) {} };
  try {
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) navigator.serviceWorker.getRegistration().then(r => r ? r.showNotification(title, opts) : fallback()).catch(fallback);
    else fallback();
  } catch (e) { fallback(); }
}
function bindPomoSettings() {
  const save = $('#cfg-save'); if (!save) return;
  const msg = $('#cfg-msg'), keys = ['f', 's', 'l'];
  keys.forEach(k => { $('#cfg-' + k).value = M[k]; });
  save.onclick = () => {
    const next = {};
    for (const k of keys) {
      const v = parseInt($('#cfg-' + k).value, 10);
      if (!(v >= POMO_LIM[k][0] && v <= POMO_LIM[k][1])) { msg.textContent = 'Focus: 1 to 120 minutes. Breaks: 1 to 60 minutes.'; return; }
      next[k] = v;
    }
    Object.assign(M, next); LS.set('pomoCfg', next);
    if (!pm.running) { pm.left = M[pm.mode] * 60; pSave(); }
    msg.textContent = pm.running ? 'Saved. It applies from the next round.' : 'Saved.'; pd();
  };
  const nb = $('#notif-btn');
  if (nb) {
    const sync = () => {
      if (!('Notification' in window)) { nb.hidden = true; return; }
      const p = Notification.permission;
      nb.textContent = p === 'granted' ? 'Notifications on' : p === 'denied' ? 'Notifications blocked in browser settings' : 'Enable notifications';
      nb.disabled = p !== 'default';
    };
    sync();
    nb.onclick = async () => { try { await Notification.requestPermission(); } catch (e) {} sync(); };
  }
}
function bindTimer() {
  if (!$('#clock')) { pd(); return; }
  bindPomoSettings();
  $$('.mode').forEach(b => b.onclick = () => { pm = { mode: b.dataset.m, left: M[b.dataset.m] * 60, end: 0, running: false }; pSave(); pd(); });
  $('#start').onclick = () => {
    if (Lofi.audio) Lofi.audio.A();   /* a click is the gesture that lets the end-of-timer chime be heard */
    if (pm.running) { pm.left = remain(); pm.running = false; }
    else { pm.end = Date.now() + pm.left * 1000; pm.running = true; }
    pSave(); pd();
  };
  $('#reset').onclick = () => { pm.running = false; pm.left = M[pm.mode] * 60; pSave(); pd(); };
  pd();
}

/* ---------- community notes ---------- */
function bindNotes() {
  const nb = $('#board'); if (!nb) return;
  let N = LS.get('notes', ['Rain on the window, tea on the desk.']); if (!Array.isArray(N)) N = [];
  const r = () => { nb.innerHTML = N.map((t, i) => `<div class="note"><button data-d="${i}" aria-label="Delete note">×</button>${esc(t)}</div>`).join('') || '<p>No notes yet. Write the first one.</p>'; };
  const save = () => LS.set('notes', N);
  const add = () => { const v = $('#txt').value.trim(); if (!v) return; N.unshift(v.slice(0, 280)); save(); $('#txt').value = ''; r(); };
  r();
  $('#add').onclick = add;
  $('#txt').onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) add(); };
  nb.onclick = e => { const b = e.target.closest('[data-d]'); if (b) { N.splice(+b.dataset.d, 1); save(); r(); } };
}

/* ---------- quick note ---------- */
function bindQuick() {
  const qn = $('#quick'); if (!qn) return;
  qn.value = LS.getRaw('quick', ''); qn.oninput = () => LS.setRaw('quick', qn.value);
}

/* ---------- session tasks ---------- */
function bindTasks() {
  const tl = $('#tasks'); if (!tl) return;
  let T = LS.get('tasks', []); if (!Array.isArray(T)) T = [];
  const r = () => { tl.innerHTML = T.map((t, i) => `<li><input type="checkbox" data-t="${i}" ${t[1] ? 'checked' : ''} aria-label="Done"> <span style="flex:1;${t[1] ? 'text-decoration:line-through;opacity:.6' : ''}">${esc(t[0])}</span><button class="pill" data-x="${i}" aria-label="Delete task">×</button></li>`).join(''); LS.set('tasks', T); };
  const add = () => { const v = $('#task').value.trim(); if (v) { T.push([v.slice(0, 140), 0]); $('#task').value = ''; r(); } };
  r();
  $('#addt').onclick = add;
  $('#task').onkeydown = e => { if (e.key === 'Enter') add(); };
  tl.onchange = e => { const i = e.target.dataset.t; if (i != null && T[i]) { T[i][1] = +e.target.checked; r(); } };
  tl.onclick = e => { const b = e.target.closest('[data-x]'); if (b) { T.splice(+b.dataset.x, 1); r(); } };
}

/* ---------- lamp ---------- */
function bindLamp() {
  const lp = $('#lamp'); if (!lp) return;
  lp.onclick = () => { document.body.classList.toggle('dim'); lp.textContent = document.body.classList.contains('dim') ? 'Turn lamp on' : 'Turn lamp off'; };
}

/* ---------- credits page ---------- */
Lofi.page('credits', async () => {
  const box = $('#credits'); if (!box) return;
  const rows = await Lofi.credits(), shown = [];
  for (const r of rows) {
    const ok = await fetch(r.file, { method: 'HEAD' }).then(x => x.ok && !(x.headers.get('content-type') || '').toLowerCase().includes('text/html')).catch(() => false);
    if (ok) shown.push(r);
  }
  const groups = [['music/', 'Music'], ['ambience/', 'Ambience'], ['sfx/', 'Sound effects']];
  /* CC BY requires the credit line to be shown, so it is printed in full for those rows */
  let html = groups.map(([p, name]) => {
    const g = shown.filter(r => r.file.includes('/' + p));
    return g.length ? `<h2>${name}</h2><ul class="credits">${g.map(r => `<li><b>${esc(r.title)}</b> by ${esc(r.author)}<br><small>${esc(r.license)} · <a href="${esc(r.url)}" target="_blank" rel="noopener">source</a></small>${/\bBY\b/.test(r.license) ? `<br><small>${esc(r.attribution)}</small>` : ''}</li>`).join('')}</ul>` : '';
  }).join('');
  const A = Lofi.audio || {}, yt = A.ytTracks || [], extra = A.ytExtra || [], amb = A.ambYt || {};
  const ytList = list => `<ul class="credits">${list.map(t => `<li><b>${esc(t.title)}</b> by ${esc(t.artist)}<br><small><a href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">watch on YouTube</a></small></li>`).join('')}</ul>`;
  if (yt.length) html += `<h2>Chill Beats (YouTube)</h2><p style="color:var(--mute);font-size:13px">Played in the official YouTube player. They belong to their owners and are not stored on this site.</p>${ytList(yt)}`;
  if (Object.keys(amb).length) html += `<h2>Ambience (YouTube)</h2><p style="color:var(--mute);font-size:13px">Rain and night crickets play in the official YouTube player.</p>${ytList(Object.values(amb).map(v => ({ title: v.title, artist: 'YouTube', url: v.url })))}`;
  if (extra.length) html += `<h2>Suggested links (YouTube)</h2><p style="color:var(--mute);font-size:13px">Only played if you add them yourself.</p>${ytList(extra)}`;
  box.innerHTML = html || '<p>No audio credits yet.</p>';
});

/* ---------- boot: runs on first load and after every page swap ---------- */
function bindFileBanner() {
  if (location.protocol !== 'file:') return;
  const main = $('main'); if (!main || $('#file-note')) return;
  const d = document.createElement('div'); d.id = 'file-note'; d.setAttribute('role', 'alert');
  d.innerHTML = '<b>This page was opened as a file.</b> YouTube songs and sounds, link songs, offline mode and Install App only work from a web address. Open your GitHub Pages address, or run <code>start-local.bat</code> and go to <code>http://localhost:8000</code>.';
  main.prepend(d);
}
async function boot() {
  noteScripts(); bindFileBanner();
  bindNav(); bindOfflineBanner(); bindTimer(); bindNotes(); bindQuick(); bindTasks(); bindLamp();
  const fn = Lofi.pages[pageName()]; if (fn) fn();
  if (Lofi.audio) await Lofi.audio.bindPage();
}

/* ---------- navigation without reload ---------- */
let navToken = 0;
/* Remember scripts by address, not by whether their tag is still in the page: swapping pages removes the old tags,
   but the code they loaded is still running and must never be loaded a second time. */
const LOADED = new Set();
const noteScripts = () => $$('script[src]').forEach(s => LOADED.add(s.src));
function addScript(src) { LOADED.add(src); return new Promise(res => { const s = document.createElement('script'); s.src = src; s.onload = s.onerror = res; document.body.appendChild(s); }); }
async function go(url, push) {
  const tok = ++navToken, u = new URL(url, location.href);
  let doc;
  try {
    const r = await fetch(u.pathname + u.search); if (!r.ok) throw 0;
    doc = new DOMParser().parseFromString(await r.text(), 'text/html'); if (!doc.body) throw 0;
  } catch (e) { location.href = u.href; return; }
  if (tok !== navToken) return;
  Lofi.timers.splice(0).forEach(clearInterval);
  if (push) history.pushState({}, '', u.href);
  /* stylesheets the new page needs */
  const have = new Set($$('link[rel=stylesheet]').map(l => l.href));
  await Promise.all($$('link[rel=stylesheet]', doc).filter(l => !have.has(l.href)).map(l => new Promise(res => { const n = l.cloneNode(); n.onload = n.onerror = res; document.head.appendChild(n); })));
  if (tok !== navToken) return;
  document.title = baseTitle = doc.title;
  const b = document.body;
  [...b.attributes].forEach(a => b.removeAttribute(a.name));
  [...doc.body.attributes].forEach(a => b.setAttribute(a.name, a.value));
  [...b.children].forEach(n => { if (!n.hasAttribute('data-keep')) n.remove(); });
  const keep = $('[data-keep]'), scripts = [];
  [...doc.body.childNodes].forEach(n => {
    if (n.nodeName === 'SCRIPT') scripts.push(n);
    else b.insertBefore(document.importNode(n, true), keep);
  });
  for (const s of scripts) {
    if (s.src) { if (!LOADED.has(new URL(s.getAttribute('src'), u).href)) await addScript(new URL(s.getAttribute('src'), u).href); }
    else { const n = document.createElement('script'); n.textContent = s.textContent; b.appendChild(n); n.remove(); }
  }
  if (u.hash && document.getElementById(u.hash.slice(1))) document.getElementById(u.hash.slice(1)).scrollIntoView(); else scrollTo(0, 0);
  await boot();
  const m = $('main'); if (m) { m.setAttribute('tabindex', '-1'); m.style.outline = 'none'; m.focus({ preventScroll: true }); }
}
document.addEventListener('click', e => {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest('a[href]');
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin) return;
  const name = (u.pathname.split('/').pop() || 'index').replace(/\.html$/, '');
  if (!KNOWN.includes(name)) return;
  if (u.pathname === location.pathname && u.search === location.search) {      /* same page */
    if (u.hash) return;                                                          /* let the browser scroll to the anchor */
    e.preventDefault(); scrollTo({ top: 0, behavior: 'smooth' }); return;
  }
  e.preventDefault(); go(u.href, true);
});
addEventListener('popstate', () => go(location.href, false));

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
