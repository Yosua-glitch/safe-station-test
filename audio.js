/* Lofi Station - audio engine.
   Loaded once. Because pages are swapped without a reload (see app.js), nothing in here
   is destroyed when you move between pages, so music and ambience keep playing.

   Sources:
   - Ambience: real recordings in audio/ambience/ (native <audio> loops, they keep playing in the background
               on phones); built-in synthesis only while a recording is missing.
   - Music:    local files in audio/music/ + files the visitor uploads (both native <audio>, background-safe)
               + links the visitor adds (YouTube, YouTube Music, Spotify) in the official embedded players.
   - Link players follow the platforms' rules: one at a time, always visible (YouTube: 200px or more),
     and "Collapse" pauses instead of hiding a playing player. */
(() => {
'use strict';
const { LS, $, $$, esc, fmt } = Lofi;
const AUDIO = 'audio/';

/* ---------- YouTube catalog (official IFrame embeds) ---------- */
const YT_TRACKS = [
  { id: 'yt:fslL-sjPr5g', ytId: 'fslL-sjPr5g', title: 'Chill Background Music', artist: 'Settle', url: 'https://youtu.be/fslL-sjPr5g', kind: 'yt', source: 'yt' },
  { id: 'yt:3C_KO2Fmqes', ytId: '3C_KO2Fmqes', title: 'Lofi Cat · Ambient Beats', artist: 'HITO', url: 'https://youtu.be/3C_KO2Fmqes', kind: 'yt', source: 'yt' },
  { id: 'yt:gc7SIKLHhuY', ytId: 'gc7SIKLHhuY', title: 'Chill Lofi Hip Hop: 3-Minute Bliss', artist: 'ChillHop Oasis', url: 'https://youtu.be/gc7SIKLHhuY', kind: 'yt', source: 'yt' },
  { id: 'yt:K5ldLDf_G6Q', ytId: 'K5ldLDf_G6Q', title: '3 Minute Timer Lofi', artist: 'Lofi Timer', url: 'https://youtu.be/K5ldLDf_G6Q', kind: 'yt', source: 'yt' },
  { id: 'yt:aVP4fbI0UzY', ytId: 'aVP4fbI0UzY', title: 'Tranquility - Chill Lofi Music', artist: 'chill music', url: 'https://youtu.be/aVP4fbI0UzY', kind: 'yt', source: 'yt' },
  { id: 'yt:JCz1iyabp9g', ytId: 'JCz1iyabp9g', title: 'The 1975 - About You', artist: 'Koala Kontrol', url: 'https://youtu.be/JCz1iyabp9g', kind: 'yt', source: 'yt' }
];
/* not in the playlist by default: offered as suggestions, the visitor adds them on purpose */
const YT_EXTRA = [
  { id: 'yt:Qm846KdZN_c', ytId: 'Qm846KdZN_c', title: 'Birdsong', artist: 'YouTube', url: 'https://youtu.be/Qm846KdZN_c', kind: 'yt', source: 'yt' }
];

/* These two sliders play a YouTube video in the official player (YouTube allows ONE player at a time,
   so only one of them, or one YouTube/Spotify song, can sound at once). */
const YT_AMB = {
  rain:     { id: 'D8aEHMItxqY', title: 'Rain & nature sounds', url: 'https://youtu.be/D8aEHMItxqY' },
  crickets: { id: '5-UWXylsgag', title: 'Night crickets',       url: 'https://youtu.be/5-UWXylsgag' }
};

/* ---------- link parser (YouTube, YouTube Music, Spotify) ---------- */
const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const SP_ID_RE = /^[A-Za-z0-9]{15,28}$/;

function parseMediaLink(raw) {
  const input = String(raw || '').trim();
  if (!input) return null;

  /* spotify:track:ID / spotify:playlist:ID / spotify:album:ID / spotify:episode:ID */
  const spUri = input.match(/^spotify:(track|playlist|album|episode):([A-Za-z0-9]{15,28})$/i);
  if (spUri) {
    const type = spUri[1].toLowerCase(), sid = spUri[2];
    return {
      id: 'sp:' + type + ':' + sid,
      kind: 'spotify',
      source: 'spotify',
      spotifyType: type,
      spotifyId: sid,
      title: 'Spotify ' + type,
      artist: 'Spotify',
      url: 'https://open.spotify.com/' + type + '/' + sid,
      embedUrl: 'https://open.spotify.com/embed/' + type + '/' + sid + '?utm_source=generator&theme=0'
    };
  }

  let u;
  try {
    u = new URL(/^https?:\/\//i.test(input) ? input : 'https://' + input);
  } catch (e) {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const parts = u.pathname.split('/').filter(Boolean);

  /* YouTube & YouTube Music */
  if (host === 'youtu.be') {
    const vid = parts[0] || '';
    if (YT_ID_RE.test(vid)) {
      return {
        id: 'yt:' + vid, ytId: vid, kind: 'yt', source: 'yt',
        title: 'YouTube track (' + vid + ')', artist: 'YouTube',
        url: 'https://youtu.be/' + vid
      };
    }
    return null;
  }
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    let vid = u.searchParams.get('v') || '';
    if (!vid && (parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'embed' || parts[0] === 'v')) {
      vid = parts[1] || '';
    }
    if (YT_ID_RE.test(vid)) {
      const isMusic = host === 'music.youtube.com';
      return {
        id: 'yt:' + vid, ytId: vid, kind: 'yt', source: isMusic ? 'ytm' : 'yt',
        title: (isMusic ? 'YouTube Music' : 'YouTube') + ' (' + vid + ')',
        artist: isMusic ? 'YouTube Music' : 'YouTube',
        url: (isMusic ? 'https://music.youtube.com/watch?v=' : 'https://www.youtube.com/watch?v=') + vid
      };
    }
    return null;
  }

  /* Spotify web URLs (with optional /intl-xx/ prefix) */
  if (host === 'open.spotify.com') {
    let idx = 0;
    if (parts[0] && /^intl-[a-z-]+$/i.test(parts[0])) idx = 1;
    const type = (parts[idx] || '').toLowerCase();
    const sid = parts[idx + 1] || '';
    if (['track', 'playlist', 'album', 'episode'].includes(type) && SP_ID_RE.test(sid)) {
      return {
        id: 'sp:' + type + ':' + sid,
        kind: 'spotify',
        source: 'spotify',
        spotifyType: type,
        spotifyId: sid,
        title: 'Spotify ' + type,
        artist: 'Spotify',
        url: 'https://open.spotify.com/' + type + '/' + sid,
        embedUrl: 'https://open.spotify.com/embed/' + type + '/' + sid + '?utm_source=generator&theme=0'
      };
    }
    return null;
  }

  return null;
}

async function fetchOEmbed(parsed) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 5000) : 0;
  try {
    const endpoint = parsed.kind === 'spotify'
      ? 'https://open.spotify.com/oembed?url=' + encodeURIComponent(parsed.url)
      : 'https://www.youtube.com/oembed?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + parsed.ytId) + '&format=json';
    const r = await fetch(endpoint, controller ? { signal: controller.signal } : undefined);
    if (!r.ok) return parsed;
    const d = await r.json();
    if (d && d.title) parsed.title = String(d.title).trim();
    if (d && d.author_name) parsed.artist = String(d.author_name).trim();
  } catch (e) {}
  finally { clearTimeout(timer); }
  return parsed;
}

/* ---------- switches ---------- */
const YT_ENABLED = true;           /* kill switch: set to false to turn every YouTube feature off in one edit */
/* Double-clicking index.html opens it as a file. YouTube refuses to embed on such a page (error 153), so we say so
   instead of failing song after song. The website address (GitHub Pages) or start-local.bat works. */
const FILE_MODE = location.protocol === 'file:';
const FILE_MSG = 'YouTube cannot play on a page opened as a file (C:/...). Open the website address, or run start-local.bat and use http://localhost:8000.';

/* ---------- ambience channels ---------- */
const AMBS = {
  rain:      { label: 'Rain',           file: 'ambience/rain.mp3',      trim: 1 },
  cafe:      { label: 'Café chatter',   file: 'ambience/cafe.mp3',      trim: 1 },
  train:     { label: 'Train track',    file: 'ambience/train.mp3',     trim: 1 },
  vinyl:     { label: 'Vinyl crackle',  file: 'ambience/vinyl.mp3',     trim: .9 },
  fireplace: { label: 'Fireplace',      file: 'ambience/fireplace.mp3', trim: .9 },
  crickets:  { label: 'Night crickets', file: 'ambience/crickets.mp3',  trim: .85 },
  bird:      { label: 'Birdsong',       file: 'ambience/bird.mp3',      trim: .9, optional: true }   /* hidden until the file exists */
};
const BOOST = 2.2;
const XF = 3;
const clampVol = v => Math.max(0, Math.min(100, Math.round(+v || 0)));
const calcAmbGain = (k, v, real) => { const c = AMBS[k]; return c ? Math.pow(clampVol(v) / 100, 1.6) * c.trim * (real ? BOOST : 1) : 0; };

/* ---------- Web Audio context (for ambience, SFX & chime; local music stays direct <audio> for mobile background playback) ---------- */
let ctx, out, ambBus, sfxBus;
let vol = clampVol(LS.getRaw('vol', 70));

/* ---------- sleep timer: fades everything out over 15 s, then stops it ---------- */
const sleep = {
  f: 1, end: 0, timer: 0, done: false, FADE: 15000,
  start(min) {
    min = Math.max(1, Math.min(240, Math.floor(+min) || 0)); if (!min) return;
    this.cancel(true); this.done = false; this.end = Date.now() + min * 60000;
    LS.set('sleep', { end: this.end }); this.run();
  },
  run() { clearInterval(this.timer); this.timer = setInterval(() => this.tick(), 500); this.tick(); },
  left() { return this.end ? Math.max(0, this.end - Date.now()) : 0; },
  tick() {
    const left = this.left();
    if (left <= 0) { this.finish(); return; }
    const f = left < this.FADE ? left / this.FADE : 1;
    if (f !== this.f) { this.f = f; this.apply(); }
  },
  apply() {
    music.a.volume = musVol(); ytMusic.applyVol();
    Object.keys(nodes).forEach(async k => { const p = await nodes[k]; if (p && levels[k] > 0) p.setVolume(levels[k] * this.f); });
  },
  cancel(silent) {
    clearInterval(this.timer); this.end = 0; this.f = 1; this.done = false; LS.set('sleep', null);
    if (!silent) this.apply();
  },
  finish() {
    clearInterval(this.timer); this.end = 0; this.done = true; LS.set('sleep', null);
    try { music.a.pause(); } catch (e) {}
    if (music.cur && music.cur.kind === 'yt') ytMusic.pause();
    if (music.cur && music.cur.kind === 'spotify') spMusic.stop();
    ambHold(true);
    setTimeout(() => { this.f = 1; this.apply(); music.draw(); music.syncMediaSession(); }, 1800);
    music.draw(); music.syncMediaSession();
  }
};
const musVol = () => Math.max(0, Math.min(1, vol / 100 * sleep.f));
let ambHeld = false;               /* ambience paused as a whole (sleep timer or lock-screen pause) */
function ambHold(on) {
  ambHeld = !!on;
  Object.keys(nodes).forEach(async k => { const p = await nodes[k]; if (!p) return; if (on) p.stopSoon(); else if (levels[k] > 0) p.start(); });
}
const ambActive = () => !ambHeld && Object.keys(levels).some(k => AMBS[k] && levels[k] > 0);
function A() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -8; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = .003; lim.release.value = .25;
    out = ctx.createGain(); out.connect(lim); lim.connect(ctx.destination);
    ambBus = ctx.createGain(); ambBus.connect(out);
    sfxBus = ctx.createGain(); sfxBus.connect(out);
  }
  if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
    const p = ctx.resume(); if (p && p.catch) p.catch(() => {});
  }
  return ctx;
}
function wakeAudio() {
  if (ctx && (ctx.state === 'suspended' || ctx.state === 'interrupted')) {
    ctx.resume().catch(() => {});
  }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) wakeAudio();
  music.syncMediaSession();
});
addEventListener('pageshow', wakeAudio);
addEventListener('focus', wakeAudio);

const _ex = {};
const exists = url => _ex[url] ||= fetch(url, { method: 'HEAD' }).then(r => r.ok && !(r.headers.get('content-type') || '').toLowerCase().includes('text/html')).catch(() => false);

/* ---------- ambience: looping recording with equal-power crossfade ---------- */
const curve = up => { const c = new Float32Array(64); for (let i = 0; i < 64; i++) { const x = i / 63 * Math.PI / 2; c[i] = up ? Math.sin(x) : Math.cos(x); } return c; };
const CIN = curve(true), COUT = curve(false);
function ramp(p, c, t) {
  try { p.cancelScheduledValues(t); p.setValueCurveAtTime(c, t, XF); }
  catch (e) { p.cancelScheduledValues(t); p.linearRampToValueAtTime(c === CIN ? 1 : 0, t + XF); }
}
function loopPlayer(url, onFail) {
  const els = [0, 1].map(() => {
    const a = new Audio(); a.src = url; a.preload = 'auto'; a.volume = 0;
    a.setAttribute('playsinline', '');
    a.setAttribute('webkit-playsinline', '');
    a.setAttribute('x-webkit-airplay', 'allow');
    return { a, env: 0 };
  });
  let cur = 0, running = false, timer = 0, fadeTimer = 0, stopT = 0, failed = false, swapping = false;
  let masterVol = 0;
  const applyVol = () => {
    els.forEach(e => {
      try { e.a.volume = Math.max(0, Math.min(1, masterVol * e.env)); } catch (err) {}
    });
  };
  function swap() {
    if (!running || swapping) return;
    swapping = true;
    const o = els[cur], n = els[1 - cur];
    try { n.a.currentTime = 0; } catch (e) {}
    n.env = 0; applyVol();
    const p = n.a.play(); if (p && p.catch) p.catch(() => {});
    const t0 = performance.now();
    clearInterval(fadeTimer);
    fadeTimer = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / (XF * 1000));
      const ang = k * Math.PI / 2;
      n.env = Math.sin(ang);
      o.env = Math.cos(ang);
      applyVol();
      if (k >= 1) {
        clearInterval(fadeTimer); fadeTimer = 0;
        swapping = false;
        try { o.a.pause(); } catch (err) {}
      }
    }, 50);
    cur = 1 - cur;
  }
  const check = () => { const e = els[cur], d = e.a.duration; if (d > XF * 2 + 1 && e.a.currentTime >= d - XF) swap(); };
  els.forEach(e => {
    e.a.onended = () => { if (running && e === els[cur]) swap(); };
    e.a.onerror = () => {
      if (failed) return;
      failed = true; running = false; clearInterval(timer); clearInterval(fadeTimer);
      els.forEach(x => { try { x.a.pause(); } catch (err) {} });
      if (typeof onFail === 'function') onFail();
    };
  });
  return {
    real: true, kind: 'local',
    setVolume(v) {
      const c = AMBS[this.key];
      masterVol = c ? Math.max(0, Math.min(1, Math.pow(clampVol(v) / 100, 1.6) * c.trim)) : 0;
      applyVol();
    },
    start() {
      clearTimeout(stopT);
      if (running || failed) return;
      running = true;
      const e = els[cur];
      e.env = 1; els[1 - cur].env = 0; applyVol();
      const p = e.a.play(); if (p && p.catch) p.catch(() => { running = false; });
      clearInterval(timer); timer = setInterval(check, 250);
    },
    stopSoon() {
      clearTimeout(stopT);
      stopT = setTimeout(() => { running = false; clearInterval(timer); clearInterval(fadeTimer); els.forEach(e => e.a.pause()); }, 1500);
    },
    destroy() {
      running = false; clearTimeout(stopT); clearInterval(timer); clearInterval(fadeTimer);
      els.forEach(e => { try { e.a.pause(); e.a.removeAttribute('src'); e.a.load(); } catch (err) {} });
    }
  };
}

/* ---------- built-in Web Audio synth fallback ---------- */
function noiseBuffer(seconds, mode) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
  if (mode === 'pink') {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.05;
      b6 = w * 0.115926;
    }
  } else if (mode === 'vinyl') {
    for (let i = 0; i < len; i++) {
      let s = (Math.random() * 2 - 1) * 0.015;
      if (Math.random() < 0.0012) s += (Math.random() * 2 - 1) * (0.25 + Math.random() * 0.45);
      d[i] = s;
    }
  } else {
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  return b;
}

function synthPlayer(k) {
  const g = ctx.createGain(); g.gain.value = 0; g.connect(ambBus);
  const srcs = [], timers = [];
  let running = false, baseMult = 0.45;
  const mkLoop = (buf, type, freq, gainVal, q) => {
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    if (q) f.Q.value = q;
    const sg = ctx.createGain(); sg.gain.value = gainVal;
    s.connect(f); f.connect(sg); sg.connect(g);
    srcs.push(s);
    return { s, f, sg };
  };
  if (k === 'rain') {
    baseMult = 0.55;
    mkLoop(noiseBuffer(4, 'pink'), 'bandpass', 1400, 0.85, 0.5);
    mkLoop(noiseBuffer(4, 'white'), 'highpass', 3200, 0.12);
  } else if (k === 'cafe') {
    baseMult = 0.5;
    mkLoop(noiseBuffer(5, 'pink'), 'bandpass', 580, 0.9, 0.9);
    mkLoop(noiseBuffer(4, 'pink'), 'lowpass', 260, 0.35);
  } else if (k === 'train') {
    baseMult = 0.7;
    mkLoop(noiseBuffer(4, 'pink'), 'lowpass', 190, 1.0);
    timers.push(setInterval(() => {
      if (!running) return;
      const t = ctx.currentTime;
      [0, 0.18, 0.62, 0.80].forEach(dt => {
        const o = ctx.createOscillator(), og = ctx.createGain();
        o.type = 'triangle'; o.frequency.setValueAtTime(72, t + dt); o.frequency.exponentialRampToValueAtTime(42, t + dt + 0.08);
        og.gain.setValueAtTime(0.001, t + dt); og.gain.linearRampToValueAtTime(0.14, t + dt + 0.01); og.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.11);
        o.connect(og); og.connect(g); o.start(t + dt); o.stop(t + dt + 0.12);
      });
    }, 1450));
  } else if (k === 'vinyl') {
    baseMult = 0.65;
    mkLoop(noiseBuffer(6, 'vinyl'), 'highpass', 900, 1.0);
    mkLoop(noiseBuffer(4, 'pink'), 'bandpass', 2200, 0.12, 0.8);
  } else if (k === 'fireplace') {
    baseMult = 0.6;
    mkLoop(noiseBuffer(5, 'pink'), 'lowpass', 280, 0.85);
    timers.push(setInterval(() => {
      if (!running || Math.random() > 0.65) return;
      const t = ctx.currentTime;
      const s = ctx.createBufferSource(); s.buffer = noiseBuffer(0.05, 'white');
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1200 + Math.random() * 2400; f.Q.value = 2;
      const sg = ctx.createGain(); sg.gain.setValueAtTime(0.18 + Math.random() * 0.25, t); sg.gain.exponentialRampToValueAtTime(0.001, t + 0.03 + Math.random() * 0.03);
      s.connect(f); f.connect(sg); sg.connect(g); s.start(t); s.stop(t + 0.06);
    }, 180));
  } else if (k === 'crickets') {
    baseMult = 0.4;
    const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = 4150;
    const cg = ctx.createGain(); cg.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 14;
    const lg = ctx.createGain(); lg.gain.value = 0.08;
    osc.connect(cg); cg.connect(g); lfo.connect(lg); lg.connect(cg.gain);
    srcs.push(osc, lfo);
    timers.push(setInterval(() => {
      if (!running) return;
      const t = ctx.currentTime;
      cg.gain.setTargetAtTime(0.18, t, 0.06);
      cg.gain.setTargetAtTime(0.0, t + 0.45, 0.08);
    }, 1350));
  } else if (k === 'bird') {
    baseMult = 0.4;
    timers.push(setInterval(() => {
      if (!running || Math.random() > 0.55) return;
      const base = 2100 + Math.random() * 1400;
      const t = ctx.currentTime;
      [0, 0.16, 0.34].slice(0, 1 + (Math.random() * 3 | 0)).forEach(dt => {
        const o = ctx.createOscillator(), og = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(base, t + dt);
        o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.25), t + dt + 0.07);
        o.frequency.exponentialRampToValueAtTime(base * 0.92, t + dt + 0.13);
        og.gain.setValueAtTime(0.001, t + dt);
        og.gain.linearRampToValueAtTime(0.14, t + dt + 0.02);
        og.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.14);
        o.connect(og); og.connect(g); o.start(t + dt); o.stop(t + dt + 0.15);
      });
    }, 1800));
  } else {
    mkLoop(noiseBuffer(4, 'pink'), 'lowpass', 800, 0.5);
  }

  let started = false;
  return {
    g, real: false, kind: 'synth',
    setVolume(v) {
      const target = calcAmbGain(k, v, false) * baseMult;
      g.gain.cancelScheduledValues(ctx.currentTime);
      g.gain.setTargetAtTime(target, ctx.currentTime, 0.12);
    },
    start() {
      running = true;
      if (!started) {
        started = true;
        srcs.forEach(s => { try { s.start(); } catch (e) {} });
      }
    },
    stopSoon() { running = false; },
    destroy() {
      running = false;
      timers.forEach(clearInterval);
      srcs.forEach(s => { try { s.stop(); } catch (e) {} });
      try { g.disconnect(); } catch (e) {}
    }
  };
}

/* ---------- external players for links (YouTube / YouTube Music / Spotify) ---------- */
/* Rules followed: one player at a time, always visible while playing (YouTube needs 200x200 px or more),
   and Collapse pauses first, so nothing ever plays out of sight. */
let ytApiPromise = null;
function loadYtApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    const timer = setTimeout(() => reject(new Error('YouTube API timed out')), 20000);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      if (typeof prev === 'function') try { prev(); } catch (e) {}
      resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => { clearTimeout(timer); reject(new Error('YouTube API blocked')); };
    document.head.appendChild(s);
  });
  ytApiPromise.catch(() => { ytApiPromise = null; });
  return ytApiPromise;
}

const bubbleSaved = () => { const b = LS.get('bubble', null); return b && (b.side === 'l' || b.side === 'r') && isFinite(b.y) ? b : { side: 'r', y: 0.7 }; };
const dock = {
  el: null, collapsed: false, min: LS.getRaw('dockMin', '0') === '1',
  ensure(kind) {
    if (this.el && document.body.contains(this.el) && this.el.dataset.kind === kind) return this.el;
    if (this.el) { this.el.remove(); this.el = null; }
    const e = document.createElement('aside');
    e.id = 'ext-dock'; e.dataset.kind = kind; e.setAttribute('data-keep', '');
    e.setAttribute('aria-label', kind === 'spotify' ? 'Spotify player' : 'YouTube player');
    e.innerHTML = '<div class="ext-head"><span class="ext-title"><b id="ext-kind"></b><small id="ext-name"></small></span><span class="ext-btns"><a id="ext-open" target="_blank" rel="noopener noreferrer" title="Open in the app" aria-label="Open in the YouTube or Spotify app">↗</a><button type="button" id="ext-min"></button><button type="button" id="ext-collapse" aria-label="Collapse to a bubble (pauses)" title="Collapse (pauses)">▾</button><button type="button" id="ext-close" aria-label="Close player" title="Close">×</button></span></div><div class="ext-frame"><div id="ext-slot"></div></div>';
    document.body.appendChild(e); this.el = e;
    $('#ext-min', e).onclick = () => this.toggleMin();
    $('#ext-collapse', e).onclick = () => this.collapse();
    $('#ext-close', e).onclick = () => music.closeEmbed();
    this.applySize();
    return e;
  },
  show() { this.collapsed = false; if (this.el) this.el.hidden = false; this.bubble(false); },
  setHeader(kind, title, url) {
    if (!this.el) return;
    $('#ext-kind', this.el).textContent = kind; $('#ext-name', this.el).textContent = title || '';
    const o = $('#ext-open', this.el); if (url) o.href = url;
  },
  applySize() {
    if (!this.el) return;
    this.el.classList.toggle('min', this.min);
    const b = $('#ext-min', this.el); b.textContent = this.min ? '⤢' : '—';
    b.setAttribute('aria-label', this.min ? 'Expand player' : 'Minimize player'); b.title = this.min ? 'Expand' : 'Minimize';
  },
  toggleMin(force) { this.min = typeof force === 'boolean' ? force : !this.min; LS.setRaw('dockMin', this.min ? '1' : '0'); this.applySize(); },
  remove() { if (this.el) { this.el.remove(); this.el = null; } this.collapsed = false; this.bubble(false); },
  collapse() {
    if (!this.el || this.collapsed) return;
    this.collapsed = true;                                         /* pause first: nothing may play while hidden */
    music.setLoading(false);
    if (this.el.dataset.kind === 'yt') ytMusic.pause(); else spMusic.unload();
    this.el.hidden = true; this.bubble(true); music.draw(); music.syncMediaSession();
  },
  expand() {
    if (!this.collapsed) { if (this.el) this.el.hidden = false; return; }
    const kind = this.el ? this.el.dataset.kind : '';
    this.show();
    if (kind === 'yt') ytMusic.resume();
    if (kind === 'spotify' && music.cur) spMusic.open(music.cur);
    music.draw(); music.syncMediaSession();
  },
  bubble(on) {
    let b = $('#ext-bubble');
    if (!on) { if (b) b.remove(); return; }
    if (b) return;
    b = document.createElement('button');
    b.type = 'button'; b.id = 'ext-bubble'; b.setAttribute('data-keep', '');
    b.setAttribute('aria-label', 'Show the player and resume');
    b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M9 17V5l11-2v12" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="6.5" cy="17" r="3"/><circle cx="17.5" cy="15" r="3"/></svg>';
    document.body.appendChild(b);
    const place = () => {
      const s = bubbleSaved(), vh = innerHeight, y = Math.max(70, Math.min(vh - 48 - 70, s.y * vh));
      b.style.top = y + 'px'; b.style.left = s.side === 'l' ? '10px' : 'auto'; b.style.right = s.side === 'r' ? '10px' : 'auto';
    };
    place();
    let sx = 0, sy = 0, ox = 0, oy = 0, moved = false;
    b.onpointerdown = e => { sx = e.clientX; sy = e.clientY; const r = b.getBoundingClientRect(); ox = r.left; oy = r.top; moved = false; try { b.setPointerCapture(e.pointerId); } catch (err) {} };
    b.onpointermove = e => {
      if (!b.hasPointerCapture || !b.hasPointerCapture(e.pointerId)) return;
      if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 6) moved = true;
      if (moved) { b.classList.add('drag'); b.style.right = 'auto'; b.style.left = (ox + e.clientX - sx) + 'px'; b.style.top = (oy + e.clientY - sy) + 'px'; }
    };
    b.onpointerup = e => {
      try { b.releasePointerCapture(e.pointerId); } catch (err) {}
      b.classList.remove('drag');
      if (moved) { const r = b.getBoundingClientRect(); LS.set('bubble', { side: r.left + 24 < innerWidth / 2 ? 'l' : 'r', y: r.top / innerHeight }); place(); }
      else dock.expand();
    };
  }
};

const ytMusic = {
  player: null, ready: false, loading: false, state: -1, curId: '', pollTimer: 0, gen: 0, role: 'music',
  async ensure(ytId, title, url, role = 'music') {
    if (!YT_ENABLED) { music.msg = 'YouTube playback is switched off on this site.'; music.setLoading(false); return; }
    if (FILE_MODE) { if (role === 'music') { music.msg = FILE_MSG; music.setLoading(false); music.draw(); } else ambFail(role, 'file'); return; }
    if (role === 'music') { if (ytAmbOn()) { blockMusic(); return; } }
    else {
      if (extMusicActive()) { blockAmb(role, 'music'); return; }
      const a = ytAmbOn(); if (a && a !== role) { blockAmb(role, a); return; }
    }
    if (this.player && this.role !== role) this.stop();
    const same = role !== 'music' && !!(this.player && this.ready && this.role === role && this.curId === ytId);   /* moving a slider must not restart the video */
    this.role = role; this.curId = ytId;
    dock.ensure('yt'); dock.show(); dock.setHeader(role === 'music' ? 'YouTube' : ambLabel(role), title, url);
    if (this.player && this.ready) {
      if (same) { this.applyVol(); return; }
      try { this.player.loadVideoById(ytId); this.applyVol(); } catch (e) {}
      this.startPoll(); return;
    }
    if (this.loading) return;
    this.loading = true;
    const gen = ++this.gen;
    try {
      const YT = await loadYtApi();
      if (gen !== this.gen) return;
      const pv = { autoplay: 1, controls: 1, rel: 0, playsinline: 1 };
      if (location.protocol === 'https:') pv.origin = location.origin;
      await new Promise(res => {
        this.player = new YT.Player('ext-slot', {
          width: '100%', height: '100%', videoId: this.curId, playerVars: pv,
          events: {
            onReady: () => {
              if (gen !== this.gen) { res(); return; }
              this.ready = true; this.loading = false;
              try { this.applyVol(); this.player.playVideo(); } catch (e) {}
              this.startPoll(); music.draw(); music.syncMediaSession(); res();
            },
            onStateChange: e => {
              if (gen !== this.gen) return;
              this.state = e.data;
              if (e.data === 0) { if (this.role !== 'music') { try { this.player.seekTo(0, true); this.player.playVideo(); } catch (err) {} } else music.next(); }
              if (e.data === 1 && this.role === 'music') music.setLoading(false);
              music.draw(); music.syncMediaSession();
            },
            onError: ev => {
              if (gen !== this.gen) { res(); return; }
              this.loading = false;
              const code = ev && ev.data;
              if (this.role !== 'music') { const k = this.role; this.stop(); ambFail(k, code); res(); return; }
              music.setLoading(false);
              if (code === 153) {                       /* same for every video: skipping would only fail again and again */
                music.failed = 0; music.msg = 'YouTube refused to play here (' + ytErrText(153) + '). Open the website address instead of the file.'; music.draw(); res(); return;
              }
              music.msg = 'Could not play "' + (music.cur ? music.cur.title : 'this YouTube track') + '" (' + ytErrText(code) + '). Skipping.';
              music.failed++;
              if (music.failed < music.list.length) music.next();
              else { music.failed = 0; music.msg = 'No YouTube song could play here (' + ytErrText(code) + '). Local and uploaded songs still work.'; music.draw(); }
              res();
            }
          }
        });
      });
    } catch (e) {
      if (gen !== this.gen) return;
      this.loading = false; const k = this.role; this.stop();
      const why = e && e.message ? e.message : 'load';
      if (k !== 'music') { ambFail(k, why); return; }
      music.setLoading(false);
      music.msg = 'YouTube could not load (' + ytErrText(why) + '). Local and uploaded songs still work.';
      music.draw();
    }
  },
  applyVol() {
    if (!(this.player && this.ready)) return;
    const v = this.role === 'music' ? Math.round(vol * sleep.f) : Math.round((levels[this.role] || 0) * sleep.f);
    try { this.player.setVolume(v); if (v > 0) this.player.unMute(); } catch (e) {}
  },
  pause() { if (this.player && this.ready) try { this.player.pauseVideo(); } catch (e) {} },
  resume() { if (this.player && this.ready) try { this.applyVol(); this.player.playVideo(); } catch (e) {} },
  stop() {
    this.gen++; clearInterval(this.pollTimer);
    if (this.player) try { this.player.destroy(); } catch (e) {}
    this.player = null; this.ready = false; this.loading = false; this.state = -1; this.role = 'music';
    if (dock.el && dock.el.dataset.kind === 'yt') dock.remove();
  },
  setVolume() { this.applyVol(); },
  seek(s) { if (this.player && this.ready) try { this.player.seekTo(s, true); } catch (e) {} },
  currentTime() { if (this.player && this.ready) try { return this.player.getCurrentTime() || 0; } catch (e) {} return 0; },
  duration() { if (this.player && this.ready) try { return this.player.getDuration() || 0; } catch (e) {} return 0; },
  isPlaying() { return this.role === 'music' && (this.state === 1 || this.state === 3); },
  startPoll() { clearInterval(this.pollTimer); this.pollTimer = setInterval(() => { if (music.cur && music.cur.kind === 'yt') music.time(); }, 500); }
};

const spMusic = {
  curId: '', active: false,
  open(track) {
    if (FILE_MODE) { music.msg = FILE_MSG; music.setLoading(false); music.draw(); return; }
    if (ytAmbOn()) { blockMusic(); return; }
    this.curId = track.id; this.active = true;
    dock.ensure('spotify'); dock.show();
    dock.el.classList.toggle('tall', ['playlist', 'album', 'show'].includes(track.spotifyType));
    dock.setHeader('Spotify', track.title, track.url);
    const holder = $('#ext-slot');
    if (holder) holder.innerHTML = '<iframe src="' + esc(track.embedUrl) + '" width="100%" height="100%" frameborder="0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy" title="Spotify player"></iframe>';
    const fr = holder && holder.querySelector('iframe'); if (fr) fr.addEventListener('load', () => music.setLoading(false));
  },
  unload() { this.active = false; const h = $('#ext-slot'); if (h) h.innerHTML = ''; },
  stop() { this.active = false; this.curId = ''; if (dock.el && dock.el.dataset.kind === 'spotify') dock.remove(); }
};

/* ---------- ambience orchestration ---------- */
const levels = (() => { const s = LS.get('amb', {}); return s && typeof s === 'object' && !Array.isArray(s) ? s : {}; })();
const nodes = {};

/* One YouTube player at a time (YouTube's rule): a YouTube/Spotify song and the YouTube rain cannot both play. */
let ambNotes = {};
const extMusicActive = () => (ytMusic.role === 'music' && !!(ytMusic.player || ytMusic.loading)) || spMusic.active;
const ytAmbOn = () => (ytMusic.role !== 'music' && !!(ytMusic.player || ytMusic.loading)) ? ytMusic.role : '';
const ambLabel = k => (AMBS[k] && AMBS[k].label) || k;
const ytErrText = c => {
  const m = { 2: 'error 2: invalid video', 5: 'error 5: player problem', 100: 'error 100: video removed or private', 101: 'error 101: embedding disabled by the owner', 150: 'error 150: embedding disabled by the owner', 153: 'error 153: YouTube refuses to embed on this page. It happens when the page is opened as a file or sends no referrer' }[c];
  if (m) return m;
  if (typeof c === 'string') return /timed out/i.test(c) ? 'the YouTube script timed out' : /blocked/i.test(c) ? 'the YouTube script was blocked: ad blocker, firewall or offline' : c;
  return 'error ' + c;
};
const ytAmbNodes = {};
function ytAmbNode(k) {
  return ytAmbNodes[k] ||= {
    kind: 'ytamb',
    setVolume() { if (ytMusic.role === k) ytMusic.applyVol(); },
    start() { ytMusic.ensure(YT_AMB[k].id, YT_AMB[k].title, YT_AMB[k].url, k); },
    stopSoon() { if (ytMusic.role === k) ytMusic.stop(); },
    destroy() { this.stopSoon(); }
  };
}
function ambNote(k, text) { if (text) ambNotes[k] = text; else delete ambNotes[k]; paintAmbNotes(); }
function paintAmbNotes() {
  Object.keys(AMBS).forEach(k => {
    const el = $('[data-amb=' + k + ']'); if (!el) return;
    const row = el.closest('label') || el.parentElement; if (!row || !row.parentElement) return;
    let n = row.parentElement.querySelector('.amb-note[data-for=' + k + ']');
    if (!ambNotes[k]) { if (n) n.remove(); return; }
    if (!n) { n = document.createElement('small'); n.className = 'amb-note'; n.dataset.for = k; row.insertAdjacentElement('afterend', n); }
    n.textContent = ambNotes[k];
  });
}
/* the one YouTube player is busy: the sound stays off and says why (nothing is ever taken over silently) */
function blockAmb(k, by) {
  levels[k] = 0; LS.set('amb', levels);
  ambNote(k, by === 'music' ? 'Stop the YouTube or Spotify song first: YouTube allows one player at a time.' : 'Turn off ' + ambLabel(by) + ' first: YouTube allows one YouTube sound at a time.');
  bindAmbience(); music.syncMediaSession();
}
function blockMusic() {
  const a = ytAmbOn();
  music.msg = (a ? ambLabel(a) : 'A YouTube sound') + ' is on. Turn it off to play this song: YouTube allows one player at a time.';
  music.setLoading(false); music.draw();
}
function ambFail(k, code) {                  /* the YouTube sound could not play: it stays off and says why (no substitute sound) */
  ambNote(k, code === 'file' ? ambLabel(k) + ' (YouTube) cannot play on a page opened as a file. Open the website address, or run start-local.bat.' : 'YouTube ' + ambLabel(k).toLowerCase() + ' could not play (' + ytErrText(code) + ').');
  levels[k] = 0; LS.set('amb', levels); bindAmbience();
}
function build(k) {
  const cfg = AMBS[k];
  if (YT_AMB[k] && YT_ENABLED) return Promise.resolve(ytAmbNode(k));
  return exists(AUDIO + cfg.file).then(ok => {
    if (ok) { const p = loopPlayer(AUDIO + cfg.file, () => fallback(k)); p.key = k; return p; }
    return cfg.optional ? null : synthPlayer(k);
  });
}

function fallback(k) {                       /* the file exists but cannot be decoded */
  if (AMBS[k].optional) return;
  if (!A()) return;
  const sp = synthPlayer(k);
  nodes[k] = Promise.resolve(sp);
  if (levels[k] > 0) { sp.setVolume(levels[k] * sleep.f); sp.start(); }
}

async function setAmb(k, v, save = true) {
  if (!AMBS[k]) return;
  v = clampVol(v);
  if (save) ambNote(k, '');
  if (v > 0 && YT_AMB[k] && YT_ENABLED) {      /* wants the one YouTube player */
    if (extMusicActive()) { blockAmb(k, 'music'); return; }
    const a = ytAmbOn(); if (a && a !== k) { blockAmb(k, a); return; }
  }
  levels[k] = v; if (save) LS.set('amb', levels);
  if (v > 0 && ambHeld) ambHeld = false;     /* moving a slider means "play" */
  if (!A()) return;
  if (!nodes[k]) { if (v <= 0) return; nodes[k] = build(k); }
  const p = await nodes[k]; if (!p) return;
  p.setVolume(levels[k] * sleep.f);
  if (levels[k] > 0) p.start(); else p.stopSoon();
  music.syncMediaSession();
}
const ambOff = () => Object.keys(AMBS).forEach(k => setAmb(k, 0));

let restored = false;
function restore() {
  if (restored) return; restored = true;
  removeEventListener('pointerdown', restore); removeEventListener('keydown', restore);
  Object.keys(levels).forEach(k => levels[k] > 0 && setAmb(k, levels[k], false));
}
addEventListener('pointerdown', restore); addEventListener('keydown', restore);

/* ---------- sound effects (store) ---------- */
const sfxBuf = {};
function sfx(name, o = {}) {
  if (!A()) return 0;
  const t0 = performance.now();
  const p = sfxBuf[name] ||= fetch(AUDIO + 'sfx/' + name + '.mp3').then(r => {
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    return r.ok && !ct.includes('text/html') ? r.arrayBuffer() : Promise.reject();
  }).then(b => new Promise((res, rej) => ctx.decodeAudioData(b, res, rej))).catch(() => null);
  p.then(buf => {
    if (!buf) return;
    const lat = (performance.now() - t0) / 1000;
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buf; s.playbackRate.value = (o.rate || 1) * (1 + (Math.random() - .5) * .06);
    g.gain.value = o.vol == null ? 1 : o.vol; s.connect(g); g.connect(sfxBus);
    s.start(ctx.currentTime + Math.max(0, (o.delay || 0) - lat));
  });
  return 1;
}

/* soft three-note chime for Pomodoro */
function chime() {
  if (!A()) return;
  [72, 76, 79].forEach((m, i) => {
    const t = ctx.currentTime + i * .3, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 440 * 2 ** ((m - 69) / 12);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.15, t + .05); g.gain.exponentialRampToValueAtTime(.001, t + 1.5);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 1.6);
  });
}

/* ---------- IndexedDB for uploaded audio/video files ---------- */
const idb = {
  mem: [], n: 0,
  open() { return this.p ||= new Promise(res => { try { const r = indexedDB.open('lofi-station', 1); r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id', autoIncrement: true }); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); } }); },
  async tx(mode, fn) { const db = await this.open(); if (!db) return undefined; return new Promise((res, rej) => { const t = db.transaction('songs', mode), q = fn(t.objectStore('songs')); t.oncomplete = () => res(q && q.result); t.onerror = t.onabort = () => rej(t.error); }); },
  async all() { const r = await this.tx('readonly', s => s.getAll()).catch(() => []); return r === undefined ? this.mem.slice() : r; },
  async add(rec) { const r = await this.tx('readwrite', s => s.add(rec)); if (r === undefined) { rec.id = ++this.n; this.mem.push(rec); return rec.id; } return r; },
  async del(id) { const r = await this.tx('readwrite', s => s.delete(id)).catch(() => {}); if (r === undefined) this.mem = this.mem.filter(x => x.id !== id); },
  async clear() { const r = await this.tx('readwrite', s => s.clear()).catch(() => {}); if (r === undefined) this.mem = []; }
};

/* ---------- music player: direct HTMLAudioElement for reliable mobile background playback ---------- */
const MAX_BYTES = 150 * 1024 * 1024, MAX_SONGS = 30;
const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm|mp4|m4v|mov|ogv|3gp)$/i, VIDEO_EXT = /\.(mp4|m4v|mov|webm|ogv|3gp)$/i;
const cleanTitle = t => t.replace(/\s*\([^)]*\)\s*$/, '').trim() || t;
const fmtSize = b => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : b >= 1048576 ? (b / 1048576).toFixed(b >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';

function getLinks() {
  const arr = LS.get('links', []);
  return Array.isArray(arr) ? arr : [];
}

const nativeAudio = new Audio();
nativeAudio.preload = 'metadata';
nativeAudio.volume = vol / 100;
nativeAudio.setAttribute('playsinline', '');
nativeAudio.setAttribute('webkit-playsinline', '');
nativeAudio.setAttribute('x-webkit-airplay', 'allow');

const music = {
  a: nativeAudio, list: [], i: -1, loaded: null, loadedUrl: '', msg: '', dragging: false, failed: 0,
  get cur() { return this.list[this.i]; },
  async load(force) {
    if (this.loaded && !force) return this.loaded;
    return this.loaded = (async () => {
      const hidden = LS.get('hidden', []);
      const rows = await Lofi.credits(), localDefs = [];
      for (const r of rows) {
        if (!r.file.startsWith(AUDIO + 'music/') || hidden.includes(r.file)) continue;
        if (await exists(r.file)) localDefs.push({ id: r.file, title: cleanTitle(r.title), artist: r.author, url: r.file, kind: 'local', user: false });
      }
      const userLinks = getLinks().map(l => ({ ...l, userLink: true }));
      const users = (await idb.all()).sort((x, y) => x.id - y.id).map(s => ({ id: 'u' + s.id, key: s.id, title: s.name, artist: 'Your song', blob: s.blob, size: s.blob ? s.blob.size : 0, kind: 'local', user: true }));
      const keep = this.cur && this.cur.id;
      const hid = LS.get('hidden', []);
      const ytDefs = YT_ENABLED ? YT_TRACKS.filter(t => !hid.includes(t.id)).map(t => ({ ...t })) : [];
      this.list = localDefs.concat(ytDefs, userLinks, users);
      this.i = keep ? this.list.findIndex(t => t.id === keep) : -1;
      if (this.i < 0) {
        const id = (() => { try { return sessionStorage.getItem('lofi.track'); } catch (e) { return null; } })();
        this.i = id ? this.list.findIndex(t => t.id === id) : -1;
      }
    })();
  },
  play(i) {
    if (!this.list.length) return;
    const tgt = this.list[(i + this.list.length) % this.list.length];
    if (tgt && (tgt.kind === 'yt' || tgt.kind === 'spotify') && ytAmbOn()) { blockMusic(); return; }
    this.i = (i + this.list.length) % this.list.length;
    const t = this.cur;
    try { sessionStorage.setItem('lofi.track', t.id); } catch (e) {}
    this.msg = '';
    if (this.loadedUrl.startsWith('blob:')) { URL.revokeObjectURL(this.loadedUrl); this.loadedUrl = ''; }
    this.setLoading(true);
    if (t.kind === 'yt') {
      spMusic.stop();
      this.a.pause(); this.a.removeAttribute('src'); this.a.load();
      ytMusic.ensure(t.ytId, t.title, t.url, 'music');
    } else if (t.kind === 'spotify') {
      if (ytMusic.role === 'music') ytMusic.stop();
      this.a.pause(); this.a.removeAttribute('src'); this.a.load();
      spMusic.open(t);
      this.msg = 'Spotify embed loaded. Sign in to Spotify in this browser for full tracks (otherwise 30s previews play).';
    } else {
      if (ytMusic.role === 'music') ytMusic.stop();
      spMusic.stop();
      this.loadedUrl = t.user ? URL.createObjectURL(t.blob) : t.url;
      this.a.volume = musVol();
      this.a.src = this.loadedUrl;
      this.a.play().catch(() => {});
    }
    this.meta(); this.syncMediaSession(); this.draw();
  },
  toggle() {
    if (!this.list.length) return;
    const t = this.cur;
    if (!t) return this.play(0);
    if (t.kind === 'yt') {
      if (!ytMusic.player || ytMusic.role !== 'music') return this.play(this.i);
      if (dock.collapsed) { dock.expand(); return; }
      if (ytMusic.isPlaying()) ytMusic.pause(); else ytMusic.resume();
      this.draw(); this.syncMediaSession();
    } else if (t.kind === 'spotify') {
      if (!spMusic.active || dock.collapsed) spMusic.open(t); else dock.expand();
    } else {
      if (!this.a.src) return this.play(this.i);
      if (this.a.paused) {
        this.a.volume = musVol();
        this.a.play().catch(() => {});
      } else {
        this.a.pause();
      }
    }
  },
  next() { this.play(this.i + 1); },
  prev() {
    const pos = this.cur && this.cur.kind === 'yt' ? ytMusic.currentTime() : (this.a.currentTime || 0);
    this.play(pos > 3 ? this.i : this.i - 1);
  },
  playing() {
    const t = this.cur;
    if (!t) return false;
    if (t.kind === 'yt') return ytMusic.isPlaying();
    if (t.kind === 'spotify') return spMusic.active;
    return !!this.a.src && !this.a.paused;
  },
  /* shows a spinner on the play button from the tap until sound is really coming */
  loading: false,
  setLoading(v) {
    v = !!v; clearTimeout(this._lt);
    if (v) this._lt = setTimeout(() => { if (music.loading) { music.loading = false; music.draw(); } }, 20000);
    if (this.loading === v) return;
    this.loading = v; this.draw();
  },
  closeEmbed() {
    if (ytMusic.role !== 'music' && ytMusic.player) { setAmb(ytMusic.role, 0); bindAmbience(); return; }   /* closing a sound's player turns that sound off */
    this.setLoading(false);
    ytMusic.stop();
    spMusic.stop();
    this.msg = 'Player closed.';
    this.draw(); this.syncMediaSession();
  },
  meta() {
    const t = this.cur;
    if (!t || !('mediaSession' in navigator) || !window.MediaMetadata) return;
    let artwork = [];
    try {
      const iconUrl = new URL('icons/pwa-512x512.png', location.href).href;
      artwork = [{ src: iconUrl, sizes: '512x512', type: 'image/png' }];
    } catch (e) {}
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title,
        artist: t.artist || 'Lofi Station',
        album: 'Lofi Station',
        artwork
      });
    } catch (e) {}
  },
  syncMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      if (!this.playing() && ambActive()) {        /* only ambience is sounding: give the lock screen something to show */
        if (!this._amb && window.MediaMetadata) {
          this._amb = true;
          navigator.mediaSession.metadata = new MediaMetadata({ title: 'Ambience', artist: 'Lofi Station', album: 'Lofi Station' });
        }
        navigator.mediaSession.playbackState = 'playing';
        return;
      }
      if (this._amb) { this._amb = false; this.meta(); }
    } catch (e) {}
    try {
      navigator.mediaSession.playbackState = this.playing() ? 'playing' : 'paused';
      if (this.cur && this.cur.kind === 'local' && navigator.mediaSession.setPositionState) {
        const d = this.a.duration;
        if (d > 0 && isFinite(d)) {
          navigator.mediaSession.setPositionState({
            duration: d,
            playbackRate: this.a.playbackRate || 1,
            position: Math.min(d, Math.max(0, this.a.currentTime || 0))
          });
        }
      }
    } catch (e) {}
  },
  async addLink(raw) {
    const parsed = parseMediaLink(raw);
    if (!parsed) {
      this.msg = 'Paste a valid YouTube, YouTube Music, or Spotify link.';
      this.draw();
      return false;
    }
    const existing = getLinks();
    if (existing.some(x => x.id === parsed.id) || this.list.some(x => x.id === parsed.id)) {
      this.msg = 'That link is already in your playlist.';
      this.draw();
      return false;
    }
    this.msg = 'Looking up link details…';
    this.draw();
    await fetchOEmbed(parsed);
    const nextLinks = getLinks().concat(parsed);
    LS.set('links', nextLinks);
    this.msg = 'Added "' + parsed.title + '" (' + (parsed.source === 'ytm' ? 'YouTube Music' : parsed.kind === 'spotify' ? 'Spotify' : 'YouTube') + ').';
    await this.load(true);
    this.draw();
    return true;
  },
  async addSuggested(id) {
    const t = YT_EXTRA.find(x => x.id === id); if (!t) return;
    const links = getLinks(); if (links.some(x => x.id === id)) return;
    LS.set('links', links.concat({ ...t }));
    this.msg = 'Added "' + t.title + '". Press play when you are ready.';
    await this.load(true); this.draw();
  },
  async addFiles(files) {
    const ok = [], bad = [];
    let n = (await idb.all()).length;
    for (const f of files) {
      if (!(f.type.startsWith('audio/') || f.type.startsWith('video/') || AUDIO_EXT.test(f.name))) { bad.push(f.name + ' (not an audio or video file)'); continue; }
      if (f.size > MAX_BYTES) { bad.push(f.name + ' (over ' + fmtSize(MAX_BYTES) + ')'); continue; }
      if (n >= MAX_SONGS) { bad.push(f.name + ' (limit of ' + MAX_SONGS + ' songs)'); continue; }
      const pl = await canPlay(f);
      if (pl === 'noaudio') { bad.push(f.name + ' (no audio track)'); continue; }
      if (!pl) { bad.push(f.name + " (this browser can't play it)"); continue; }
      try { await idb.add({ name: f.name.replace(/\.[^.]+$/, ''), type: f.type, blob: f, added: Date.now() }); ok.push(f.name); n++; }
      catch (e) { bad.push(f.name + ' (browser storage is full)'); }
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    this.msg = (ok.length ? 'Added ' + ok.length + (ok.length > 1 ? ' songs. ' : ' song. ') : '') + (bad.length ? 'Skipped: ' + bad.join('; ') + '.' : '');
    await this.load(true); this.draw();
  },
  async remove(i) {
    const t = this.list[i]; if (!t) return;
    const wasCur = i === this.i, wasPlaying = this.playing();
    if (t.user) await idb.del(t.key);
    else if (t.userLink) LS.set('links', getLinks().filter(x => x.id !== t.id));
    else LS.set('hidden', LS.get('hidden', []).concat(t.id));
    if (wasCur) {
      ytMusic.stop(); spMusic.stop();
      this.a.pause(); this.a.removeAttribute('src'); this.a.load();
      if (this.loadedUrl.startsWith('blob:')) URL.revokeObjectURL(this.loadedUrl);
      this.loadedUrl = ''; this.i = -1;
    }
    const keep = wasCur ? null : this.cur && this.cur.id;
    await this.load(true);
    if (keep) this.i = this.list.findIndex(x => x.id === keep);
    this.msg = 'Removed "' + t.title + '".';
    if (wasCur && wasPlaying && this.list.length) this.play(Math.min(i, this.list.length - 1));
    this.draw();
  },
  async reset() {
    ytMusic.stop(); spMusic.stop(); dock.remove(); sleep.cancel(); ambHold(false); ambNotes = {}; paintAmbNotes();
    this.a.pause(); this.a.removeAttribute('src'); this.a.load(); this.loadedUrl = ''; this.i = -1;
    try { sessionStorage.removeItem('lofi.track'); } catch (e) {}
    await idb.clear(); LS.set('hidden', []); LS.set('links', []);
    vol = 70; LS.setRaw('vol', 70); this.a.volume = .7;
    Object.keys(AMBS).forEach(k => levels[k] = 0); LS.set('amb', levels); ambOff();
    await this.load(true);
    this.msg = 'Everything is back to default: uploaded songs and added links are removed, defaults restored, volume and ambience reset.';
    bindAmbience(); const vs = $('#vol'); if (vs) vs.value = vol; this.draw();
  },
  draw() {
    const t = this.cur, pl = $('#pl');
    if ($('#np')) {
      $('#np').textContent = t ? t.title : (this.list.length ? 'Pick a song' : 'No songs yet');
      const pp = $('#pp');
      pp.innerHTML = this.loading ? '<span class="spin" aria-hidden="true"></span>' : (this.playing() ? '⏸' : '▶');
      pp.setAttribute('aria-label', this.loading ? 'Loading' : (this.playing() ? 'Pause' : 'Play')); pp.setAttribute('aria-busy', this.loading ? 'true' : 'false');
      this.time();
    }
    if (pl) {
      const html = this.list.length ? this.list.map((s, i) => {
        const btnLabel = i === this.i && this.loading ? 'LOADING…' : i === this.i && this.playing()
          ? (s.kind === 'spotify' ? 'OPEN' : 'NOW PLAYING')
          : '▶ PLAY';
        return `<li class="${i === this.i ? 'on' : ''}${s.kind === 'yt' ? ' yt' : ''}${s.kind === 'spotify' ? ' sp' : ''}"><span class="n">${String(i + 1).padStart(2, '0')}.</span><span class="t"><b>${esc(s.title)}</b> · <small>${esc(s.artist)}</small></span><button class="pill" data-i="${i}">${btnLabel}</button><button class="pill" data-x="${i}" aria-label="Remove ${esc(s.title)}" title="Remove">×</button></li>`;
      }).join('') : '<li class="empty"><span class="t">No songs yet. Add a file, paste a link, or pick a suggestion below.</span></li>';
      if (pl._sig !== html) { pl._sig = html; pl.innerHTML = html; }
    }
    const m = $('#songmsg'); if (m) m.textContent = this.msg;
    this.usage(); drawSugg(); mini.draw();
  },
  async usage() {
    const u = $('#songusage'); if (!u) return;
    const mine = this.list.filter(s => s.user), used = mine.reduce((a, s) => a + s.size, 0);
    const linksCount = this.list.filter(s => s.userLink).length;
    let quota = 0; try { quota = ((await navigator.storage.estimate()) || {}).quota || 0; } catch (e) {}
    if (!$('#songusage')) return;
    const parts = [];
    if (mine.length) parts.push('Your uploads: ' + mine.length + (mine.length > 1 ? ' songs' : ' song') + ', ' + fmtSize(used) + ' used' + (quota ? ' of ' + fmtSize(quota) : ''));
    if (linksCount) parts.push(linksCount + (linksCount > 1 ? ' saved links' : ' saved link'));
    parts.push('Supports audio/video files (up to ' + fmtSize(MAX_BYTES) + ', max ' + MAX_SONGS + ') plus YouTube, YouTube Music, and Spotify links.');
    u.textContent = parts.join(' · ');
  },
  time() {
    if (!$('#tm')) return;
    const isYt = this.cur && this.cur.kind === 'yt';
    const isSp = this.cur && this.cur.kind === 'spotify';
    if (isSp) {
      $('#tm').textContent = 'Spotify Embed';
      return;
    }
    const d = isYt ? ytMusic.duration() : (isFinite(this.a.duration) ? this.a.duration : 0);
    const c = isYt ? ytMusic.currentTime() : (this.a.currentTime || 0);
    $('#tm').textContent = fmt(c) + ' / ' + fmt(d);
    const sk = $('#seek'); if (sk && !this.dragging) { sk.max = Math.max(1, Math.floor(d)); sk.value = Math.floor(c); }
  }
};

function canPlay(file) {
  return new Promise(res => {
    const vid = file.type.startsWith('video/') || VIDEO_EXT.test(file.name);
    const a = document.createElement(vid ? 'video' : 'audio'), u = URL.createObjectURL(file); let done = false;
    const end = v => { if (done) return; done = true; try { a.removeAttribute('src'); a.load(); } catch (e) {} URL.revokeObjectURL(u); res(v); };
    a.preload = 'metadata'; a.muted = true;
    a.onloadedmetadata = () => {
      if (!(a.duration > 0) || !isFinite(a.duration)) return end(false);
      const none = a.mozHasAudio === false || (a.audioTracks && a.audioTracks.length === 0);
      end(none ? 'noaudio' : true);
    };
    a.onerror = () => end(false); setTimeout(() => end(false), 10000); a.src = u;
  });
}

{
  const a = music.a;
  a.addEventListener('ended', () => music.next());
  a.addEventListener('timeupdate', () => { music.time(); music.syncMediaSession(); });
  a.addEventListener('loadedmetadata', () => { music.time(); music.syncMediaSession(); });
  ['play', 'pause'].forEach(ev => a.addEventListener(ev, () => { music.draw(); music.syncMediaSession(); }));
  a.addEventListener('error', () => {
    if (!a.src) return;
    music.setLoading(false);
    music.failed++; music.msg = 'Could not play "' + (music.cur ? music.cur.title : 'this song') + '". Skipping.';
    if (music.failed < music.list.length) music.next(); else { music.failed = 0; music.draw(); }
  });
  a.addEventListener('playing', () => { music.failed = 0; music.setLoading(false); music.syncMediaSession(); });
  a.addEventListener('waiting', () => { if (!a.paused && a.src) music.setLoading(true); });
  a.addEventListener('canplay', () => { if (!a.paused) music.setLoading(false); });
  if ('mediaSession' in navigator) {
    const handlers = [
      ['play', () => { if (ambHeld) ambHold(false); else if (!music.playing() && music.cur) music.toggle(); music.syncMediaSession(); }],
      ['pause', () => { if (music.playing()) music.toggle(); else if (ambActive()) ambHold(true); music.syncMediaSession(); }],
      ['stop', () => { if (music.cur && music.cur.kind === 'local') { a.pause(); a.currentTime = 0; } else music.closeEmbed(); }],
      ['previoustrack', () => music.prev()],
      ['nexttrack', () => music.next()],
      ['seekbackward', d => {
        const off = (d && d.seekOffset) || 10;
        if (music.cur && music.cur.kind === 'yt') ytMusic.seek(Math.max(0, ytMusic.currentTime() - off));
        else if (a.src) a.currentTime = Math.max(0, a.currentTime - off);
      }],
      ['seekforward', d => {
        const off = (d && d.seekOffset) || 10;
        if (music.cur && music.cur.kind === 'yt') ytMusic.seek(ytMusic.currentTime() + off);
        else if (a.src) a.currentTime = Math.min(a.duration || Infinity, a.currentTime + off);
      }],
      ['seekto', d => {
        if (!d || d.seekTime == null) return;
        if (music.cur && music.cur.kind === 'yt') ytMusic.seek(d.seekTime);
        else if (a.src) a.currentTime = d.seekTime;
        music.syncMediaSession();
      }]
    ];
    handlers.forEach(([n, f]) => { try { navigator.mediaSession.setActionHandler(n, f); } catch (e) {} });
  }
}

/* ---------- mini player (for local audio across pages) ---------- */
const mini = {
  el() {
    let e = $('#mini');
    if (!e) {
      e = document.createElement('div');
      e.id = 'mini'; e.setAttribute('data-keep', ''); e.hidden = true;
      e.innerHTML = '<button id="mini-pp" aria-label="Play or pause"></button><span id="mini-t"></span>';
      document.body.appendChild(e);
      $('#mini-pp').onclick = () => music.toggle();
    }
    return e;
  },
  draw() {
    const e = this.el(), t = music.cur;
    e.hidden = !!$('#np') || !t || t.kind !== 'local' || !music.a.src;
    if (!e.hidden) { $('#mini-pp').innerHTML = music.loading ? '<span class="spin" aria-hidden="true"></span>' : (music.playing() ? '⏸' : '▶'); $('#mini-t').textContent = t.title; }
  }
};

/* ---------- suggestions (shown, never played by default) ---------- */
function drawSugg() {
  const box = $('#sugg'); if (!box) return;
  const have = new Set(getLinks().map(x => x.id));
  const items = YT_ENABLED ? YT_EXTRA.filter(t => !have.has(t.id)) : [];
  const sig = items.map(t => t.id).join();
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.innerHTML = items.length ? '<p class="sugg-label">Suggestions. They open in the official YouTube player, only when you tap one:</p><div class="sugg-list">' + items.map(t => `<button type="button" class="pill" data-sg="${esc(t.id)}">+ ${esc(t.title)}</button>`).join('') + '</div>' : '';
  box.onclick = e => { const b = e.target.closest('[data-sg]'); if (b) music.addSuggested(b.dataset.sg); };
}

/* ---------- sleep timer UI ---------- */
function bindSleep() {
  const box = $('#sleepbox'); if (!box) return;
  const left = $('#sleepleft', box), off = $('#sleepoff', box), inp = $('#sleepcustom', box);
  const draw = () => {
    const l = sleep.left();
    if (l > 0) { left.textContent = 'Stops in ' + fmt(Math.ceil(l / 1000)); off.hidden = false; }
    else { if (!left.dataset.err) left.textContent = sleep.done ? 'Timer finished. Good night.' : ''; off.hidden = true; }
  };
  $$('[data-sleep]', box).forEach(b => b.onclick = () => { left.dataset.err = ''; sleep.start(+b.dataset.sleep); draw(); });
  $('#sleepgo', box).onclick = () => {
    const m = parseInt(inp.value, 10);
    if (!(m >= 1 && m <= 240)) { left.dataset.err = '1'; left.textContent = 'Enter 1 to 240 minutes'; return; }
    left.dataset.err = ''; sleep.start(m); inp.value = ''; draw();
  };
  inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#sleepgo', box).click(); } };
  off.onclick = () => { left.dataset.err = ''; sleep.cancel(); draw(); };
  draw(); Lofi.every(draw, 1000);
}

/* ---------- per-page wiring ---------- */
function bindAmbience() {
  paintAmbNotes();
  $$('[data-amb]').forEach(el => {
    const k = el.dataset.amb, cfg = AMBS[k];
    el.value = levels[k] || 0;
    el.oninput = () => setAmb(k, el.value);
    if (cfg && cfg.optional) {
      const row = el.closest('label') || el;
      row.hidden = true;
      exists(AUDIO + cfg.file).then(ok => { row.hidden = !ok; });
    }
  });
}

async function bindPage() {
  bindAmbience(); bindSleep();
  const vs = $('#vol');
  if (vs) {
    vs.value = vol;
    vs.oninput = () => {
      vol = clampVol(vs.value);
      LS.setRaw('vol', vol);
      music.a.volume = musVol();
      ytMusic.applyVol();
    };
  }
  if ($('#np')) {
    $('#pp').onclick = () => music.toggle();
    $('#prev').onclick = () => music.prev();
    $('#next').onclick = () => music.next();
    const sk = $('#seek');
    sk.oninput = () => { music.dragging = true; $('#tm').textContent = fmt(+sk.value) + ' / ' + fmt(+sk.max); };
    sk.onchange = () => {
      const target = +sk.value;
      if (music.cur && music.cur.kind === 'yt') ytMusic.seek(target);
      else if (music.a.src) music.a.currentTime = target;
      music.dragging = false;
      music.syncMediaSession();
    };
    $('#pl').onclick = e => {
      const p = e.target.closest('[data-i]'), x = e.target.closest('[data-x]');
      if (p) {
        const i = +p.dataset.i;
        const active = music.cur && (music.cur.kind === 'yt' ? (!!ytMusic.player && ytMusic.role === 'music') : music.cur.kind === 'spotify' ? spMusic.active : !!music.a.src);
        if (i === music.i && active) music.toggle(); else music.play(i);
      }
      if (x) music.remove(+x.dataset.x);
    };
    const f = $('#songfile');
    $('#addsong').onclick = () => f.click();
    f.onchange = async () => {
      const files = [...f.files]; f.value = '';
      if (files.length) { music.msg = 'Adding…'; music.draw(); await music.addFiles(files); }
    };
    const li = $('#songlink'), lb = $('#addlink');
    if (li && lb) {
      const submitLink = async () => {
        const val = li.value.trim();
        if (!val) { music.msg = 'Paste a YouTube, YouTube Music, or Spotify link first.'; music.draw(); li.focus(); return; }
        const ok = await music.addLink(val);
        if (ok) li.value = '';
      };
      lb.onclick = submitLink;
      li.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); submitLink(); } };
    }
    $('#resetall').onclick = () => {
      if (confirm('Reset to default?\n\n- uploaded songs and added links are deleted\n- songs you removed come back\n- volume and ambience go back to default')) music.reset();
    };
  }
  await music.load();
  music.draw();
}

try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
{ const s = LS.get('sleep', null); if (s && s.end > Date.now()) { sleep.end = s.end; sleep.run(); } else if (s) LS.set('sleep', null); }

Lofi.audio = {
  A, setAmb, sfx, chime, music, dock, sleep, bindPage,
  isPlaying: () => music.playing(),
  ytTracks: YT_TRACKS, ytExtra: YT_EXTRA, ambYt: YT_AMB,
  data: { AMBS, YT_TRACKS, clampVol, calcAmbGain, parseMediaLink, YT_ENABLED }
};
})();
