/* Glimpsed and masked speech: ideal binary masks for a target talker and a masker. Everything runs in this page. */
import { FS, HOP, biquad, filtfilt, erbRate, erbInv, highpass, trimSilence, encodeWav } from './speech-core.js';

const NB = 32, WINL = 2 * HOP;                 // 32 ERB-spaced bands; 20 ms windows every 10 ms
const MAX_TARGET = 15, MAX_MASKER = 30, MAX_REC = 10;
const SPEECH_RANGE = 40;                       // a cell "has target energy" within this many dB of the target's loudest cell
const PRESETS = {
  amb: { file: 'audio/gettysburg-amb.wav', name: 'Ann Boulais' },
  dj: { file: 'audio/gettysburg-dj.wav', name: 'Drew Johnson' },
};
const MASKER_NAMES = { babble: 'four-talker babble', ssn: 'speech-shaped noise', white: 'white noise' };
const VERSION_NAMES = { mix: 'Mixture', target: 'Target alone', masker: 'Masker alone', glimpses: 'Glimpses only', masked: 'Masked parts only' };

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const nextFrame = () => new Promise(r => setTimeout(r, 0));
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

const S = {
  target: { src: 'amb' }, masker: { src: 'dj' }, user: { target: null, masker: null }, userVer: 0,
  snr: 0, lc: 0, N: 0, T: 0,
  tx: null, mx: null, tB: null, mB: null, Et: null, Em: null, loc: null, speech: null, nSpeech: 0, sorted: null,
  mask: null, pct: 0, ready: false, audio: {}, lastPlay: 'mix',
};
const presetAudio = {};
const bandCache = new Map();                   // key → { bands, rms }

/* ——— Colors and canvases ——— */
let COL = {};
function readColors() {
  const cs = getComputedStyle(document.documentElement), g = v => cs.getPropertyValue(v).trim();
  COL = { bg: g('--bg'), soft: g('--bg-soft'), ink: g('--ink'), muted: g('--ink-soft'), rule: g('--rule'), accent: g('--accent') };
}
const hex = c => { c = c.replace('#', ''); if (c.length === 3) c = [...c].map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16)); };
const alpha = (c, a) => { const [r, g, b] = hex(c); return `rgba(${r},${g},${b},${a})`; };
const FONT = '11px system-ui, -apple-system, sans-serif';
function setup(cv, h) {
  const dpr = window.devicePixelRatio || 1, w = Math.max(200, cv.clientWidth || cv.parentElement.clientWidth || 600);
  cv.style.height = h + 'px';
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

/* ——— Audio input ——— */
let actx;
const ac = () => (actx ||= new (window.AudioContext || window.webkitAudioContext)());
async function decode(arrayBuffer, maxSec) {
  const tmp = new OfflineAudioContext(1, 1, FS);
  const buf = await tmp.decodeAudioData(arrayBuffer.slice(0));
  const dur = Math.min(buf.duration, maxSec), len = Math.max(1, Math.ceil(dur * FS));
  const off = new OfflineAudioContext(1, len, FS), src = off.createBufferSource();
  src.buffer = buf; src.connect(off.destination); src.start(0, 0, dur);
  const r = await off.startRendering();
  return { x: r.getChannelData(0).slice(), truncated: buf.duration > maxSec + 0.05 };
}
async function preset(id) {
  if (!presetAudio[id]) {
    const res = await fetch(PRESETS[id].file);
    if (!res.ok) throw new Error('fetch');
    presetAudio[id] = highpass((await decode(await res.arrayBuffer(), MAX_MASKER)).x);
  }
  return presetAudio[id];
}
function rms(x) { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, x.length)); }
function unitRms(x) { const r = rms(x) || 1; const y = new Float32Array(x.length); for (let i = 0; i < x.length; i++) y[i] = x[i] / r; return y; }
/* Loop (or trim) x to length n, starting at offset. */
function fit(x, n, offset = 0) { const y = new Float32Array(n), L = x.length; for (let i = 0; i < n; i++) y[i] = x[(i + offset) % L]; return y; }
function noise(n, seed) { let s = seed >>> 0; const y = new Float32Array(n); for (let i = 0; i < n; i++) { s = (s * 1664525 + 1013904223) >>> 0; y[i] = s / 4294967296 - 0.5; } return y; }

/* ——— Filterbank: the same ERB-spaced band-pass filters as speech-core's filterbank(), without the envelopes, yielding between bands ——— */
const r0 = erbRate(80), r1 = erbRate(7000);
const EDGES = Array.from({ length: NB + 1 }, (_, i) => erbInv(r0 + ((r1 - r0) * i) / NB));
const FC = Array.from({ length: NB }, (_, i) => Math.sqrt(EDGES[i] * EDGES[i + 1]));
const BP = FC.map((fc, i) => biquad('bp', fc, (0.644 * fc) / (EDGES[i + 1] - EDGES[i])));
async function bandsOf(x, key) {
  if (key && bandCache.has(key)) return bandCache.get(key);
  const bands = [], r = new Float64Array(NB);
  for (let b = 0; b < NB; b++) {
    const y = filtfilt(filtfilt(x, BP[b]), BP[b]); bands.push(y); r[b] = rms(y);
    if (b % 4 === 3) await nextFrame();
  }
  const out = { bands, rms: r };
  if (key) bandCache.set(key, out);
  return out;
}
/* Cell energies (dB): 20-ms Hann windows every 10 ms, frame t centered at t·HOP + HOP/2. Layout [band · T + frame]. */
const HANN = Float64Array.from({ length: WINL }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / WINL));
function cellEnergy(bands, T) {
  const E = new Float32Array(NB * T), wsum = WINL / 2;
  for (let b = 0; b < NB; b++) {
    const y = bands[b], n = y.length;
    for (let t = 0; t < T; t++) {
      const s0 = t * HOP + HOP / 2 - WINL / 2; let acc = 0;
      for (let i = 0; i < WINL; i++) { const k = s0 + i; if (k >= 0 && k < n) acc += HANN[i] * y[k] * y[k]; }
      E[b * T + t] = 10 * Math.log10(acc / wsum + 1e-12);
    }
  }
  return E;
}

/* ——— Building a target–masker pair ——— */
function targetKey() { const s = S.target.src; return PRESETS[s] ? s : `user-t-${S.user.target?.ver}`; }
async function targetSignal() {
  const s = S.target.src;
  let x = PRESETS[s] ? await preset(s) : S.user.target.x;
  if (x.length > MAX_TARGET * FS) x = x.slice(0, MAX_TARGET * FS);
  return { x: unitRms(x), name: PRESETS[s] ? PRESETS[s].name : S.user.target.name };
}
async function maskerSignal(N, tKey) {
  const s = S.masker.src;
  if (PRESETS[s] || s === 'user') {
    const raw = PRESETS[s] ? await preset(s) : S.user.masker.x;
    const same = PRESETS[s] && s === S.target.src;
    const x = unitRms(fit(raw, N, same ? Math.floor(raw.length / 2) : 0));
    const name = PRESETS[s] ? PRESETS[s].name + (same ? ', starting halfway' : '') : S.user.masker.name;
    return { x, key: `${PRESETS[s] ? s : 'user-m-' + S.user.masker.ver}-${same ? 'half' : '0'}-${N}`, name };
  }
  if (s === 'white') return { x: unitRms(noise(N, 7)), key: `white-${N}`, name: MASKER_NAMES.white };
  if (s === 'babble') {
    const other = S.target.src === 'dj' ? 'amb' : 'dj', raw = await preset(other), L = raw.length, y = new Float32Array(N);
    const rev = Float32Array.from(raw).reverse();
    [[raw, 0], [rev, 0.27], [raw, 0.5], [rev, 0.77]].forEach(([src, f]) => { const c = unitRms(fit(src, N, Math.floor(f * L))); for (let i = 0; i < N; i++) y[i] += c[i]; });
    return { x: unitRms(y), key: `babble-${other}-${N}`, name: MASKER_NAMES.babble };
  }
  // Speech-shaped noise: white-noise bands rescaled to the target's band levels, i.e. its long-term spectrum at ERB resolution
  const nb = await bandsOf(unitRms(noise(N, 7)), `white-${N}`), tb = bandCache.get(tKey);
  const g = Array.from({ length: NB }, (_, b) => tb.rms[b] / (nb.rms[b] || 1));
  const y = new Float32Array(N);
  for (let b = 0; b < NB; b++) { const v = nb.bands[b], gb = g[b]; for (let i = 0; i < N; i++) y[i] += gb * v[i]; }
  const r = rms(y) || 1; for (let i = 0; i < N; i++) y[i] /= r;
  const bands = nb.bands.map((v, b) => { const gb = g[b] / r, o = new Float32Array(N); for (let i = 0; i < N; i++) o[i] = gb * v[i]; return o; });
  const key = `ssn-${tKey}`; bandCache.set(key, { bands, rms: Float64Array.from(nb.rms, (v, b) => (v * g[b]) / r) });
  return { x: y, key, name: MASKER_NAMES.ssn };
}

let buildId = 0;
async function rebuild() {
  const id = ++buildId;
  stopAudio();
  S.ready = false; setBusy(true);
  status('#gl-src-status', 'Splitting the sounds into frequency bands…');
  try {
    await nextFrame();
    const tKey = targetKey(), t = await targetSignal();
    if (id !== buildId) return;
    const tb = await bandsOf(t.x, tKey);
    if (id !== buildId) return;
    const N = t.x.length, m = await maskerSignal(N, tKey);
    if (id !== buildId) return;
    const mb = await bandsOf(m.x, m.key);
    if (id !== buildId) return;
    // Keep only what the current pair needs (and the noise used for speech-shaped noise)
    for (const k of [...bandCache.keys()]) if (k !== tKey && k !== m.key && k !== `white-${N}`) bandCache.delete(k);
    const T = Math.floor(N / HOP);
    // Adjacent bands overlap a little, so their sum is slightly louder than the original; find the least-squares correction.
    const sum = new Float32Array(N); for (const y of tb.bands) for (let i = 0; i < N; i++) sum[i] += y[i];
    let num = 0, den = 0; for (let i = 0; i < N; i++) { num += sum[i] * t.x[i]; den += sum[i] * sum[i]; }
    S.bandGain = den > 0 ? num / den : 1;
    Object.assign(S, { N, T, tx: t.x, mx: m.x, tB: tb.bands, mB: mb.bands, Et: cellEnergy(tb.bands, T), Em: cellEnergy(mb.bands, T) });
    // Local SNR at 0 dB overall SNR, and which cells carry target energy
    let tmax = -Infinity; for (const v of S.Et) if (v > tmax) tmax = v;
    S.loc = new Float32Array(NB * T); S.speech = new Uint8Array(NB * T); const sp = [];
    for (let i = 0; i < NB * T; i++) { S.loc[i] = S.Et[i] - S.Em[i]; if (S.Et[i] > tmax - SPEECH_RANGE) { S.speech[i] = 1; sp.push(S.loc[i]); } }
    S.sorted = Float32Array.from(sp).sort(); S.nSpeech = sp.length;
    S.mask = new Uint8Array(NB * T);
    $('#gl-t-name').textContent = '· ' + t.name; $('#gl-m-name').textContent = '· ' + m.name;
    S.ready = true; setBusy(false);
    status('#gl-src-status', `Ready: ${t.name} against ${m.name}, ${(N / FS).toFixed(1)} s.`);
    update(); drawAll();
  } catch (e) {
    console.warn(e);
    if (id === buildId) { setBusy(false); status('#gl-src-status', 'Could not load those sounds. Check your connection and try again, or choose another option.', 'bad'); }
  }
}
function setBusy(on) { $$('#gl-listen button').forEach(b => { b.disabled = on; }); $('#gl-app').setAttribute('aria-busy', String(on)); }

/* ——— Mask, statistics, and drawing ——— */
// Fraction of target-energy cells glimpsed at overall SNR s: local SNR (at 0 dB) + s > criterion.
function glimpseFrac(s, lc = S.lc) {
  const th = lc - s, a = S.sorted; let lo = 0, hi = a.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid] <= th) lo = mid + 1; else hi = mid; }
  return a.length ? (a.length - lo) / a.length : 0;
}
function update() {
  if (!S.ready) return;
  const th = S.lc - S.snr; let g = 0;
  for (let i = 0; i < S.mask.length; i++) { const on = S.speech[i] && S.loc[i] > th ? 1 : 0; S.mask[i] = on; g += on; }
  S.pct = S.nSpeech ? (100 * g) / S.nSpeech : 0; S.audio = {};
  $('#gl-pct').textContent = `${Math.round(S.pct)}%`;
  $('#gl-pct-d').textContent = `of the ${S.nSpeech.toLocaleString()} time-frequency cells where the target has energy, at ${fmtDb(S.snr)} SNR and a ${fmtDb(S.lc)} criterion.`;
  $('#gl-cv-mix').setAttribute('aria-label', `Cochleagram of the mixture at ${fmtDb(S.snr)} SNR: ${Math.round(S.pct)}% of the target's cells are glimpsed (highlighted); the rest are masked (dimmed).`);
}
const fmtDb = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} dB`;

const ML = 44, MR = 10;   // plot margins (px), shared by the three cochleagrams and the cursor
function drawAll() { drawPlots(); drawCurve(); }
function drawPlots() {
  if (!S.ready) return;
  const T = S.T, gM2 = 20 * Math.log10(Math.pow(10, -S.snr / 20));
  const mixE = new Float32Array(NB * T); let top = -Infinity;
  for (let i = 0; i < NB * T; i++) { const v = 10 * Math.log10(Math.pow(10, S.Et[i] / 10) + Math.pow(10, (S.Em[i] + gM2) / 10)); mixE[i] = v; if (v > top) top = v; }
  const range = 55, lv = v => clamp((v - (top - range)) / range, 0, 1);
  const bg = hex(COL.bg), ink = hex(COL.ink), acc = hex(COL.accent), mut = hex(COL.muted);
  const small = window.innerWidth < 640, H = small ? 84 : 110;
  const panel = (id, val, color, withAxis) => {
    const cv = $(id), { ctx, w } = setup(cv, H + (withAxis ? 18 : 0)), pw = w - ML - MR;
    const img = new ImageData(T, NB), d = img.data;
    for (let b = 0; b < NB; b++) for (let t = 0; t < T; t++) {
      const i = b * T + t, [c, a] = color(i, val(i)), p = ((NB - 1 - b) * T + t) * 4;
      d[p] = bg[0] + (c[0] - bg[0]) * a; d[p + 1] = bg[1] + (c[1] - bg[1]) * a; d[p + 2] = bg[2] + (c[2] - bg[2]) * a; d[p + 3] = 255;
    }
    const off = document.createElement('canvas'); off.width = T; off.height = NB; off.getContext('2d').putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(off, ML, 0, pw, H);
    // Frequency axis
    ctx.font = FONT; ctx.fillStyle = COL.muted; ctx.strokeStyle = COL.rule; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (const f of small ? [200, 1000, 4000] : [200, 500, 1000, 2000, 4000]) {
      const y = H * (1 - (erbRate(f) - r0) / (r1 - r0));
      ctx.beginPath(); ctx.moveTo(ML - 4, y); ctx.lineTo(ML, y); ctx.stroke();
      ctx.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), ML - 6, clamp(y, 6, H - 6));
    }
    if (withAxis) {
      const dur = S.N / FS, st = dur > 8 ? 2 : 1; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let s = 0; s <= dur + 1e-9; s += st) { const x = ML + (s / dur) * pw; ctx.beginPath(); ctx.moveTo(x, H); ctx.lineTo(x, H + 4); ctx.stroke(); ctx.fillText(s + ' s', clamp(x, ML + 8, w - 12), H + 5); }
      ctx.textAlign = 'left'; ctx.fillText('Hz', 4, H + 5);
    }
  };
  panel('#gl-cv-target', i => lv(S.Et[i]), (i, v) => [ink, 0.9 * v], false);
  panel('#gl-cv-masker', i => lv(S.Em[i] + gM2), (i, v) => [ink, 0.9 * v], false);
  panel('#gl-cv-mix', i => lv(mixE[i]), (i, v) => (S.mask[i] ? [acc, 0.3 + 0.7 * v] : [mut, 0.45 * v]), true);
  moveCursor();
}
function drawCurve() {
  const cv = $('#gl-curve'), { ctx, w, h } = setup(cv, 170);
  if (!S.ready) return;
  const L = 40, R = 14, Tp = 12, B = 34, pw = w - L - R, ph = h - Tp - B;
  const X = s => L + ((s + 15) / 30) * pw, Y = p => Tp + (1 - p / 100) * ph;
  ctx.font = FONT; ctx.strokeStyle = COL.rule; ctx.fillStyle = COL.muted; ctx.lineWidth = 1;
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (const p of [0, 25, 50, 75, 100]) { ctx.beginPath(); ctx.moveTo(L, Y(p)); ctx.lineTo(L + pw, Y(p)); ctx.stroke(); ctx.fillText(p + '%', L - 5, Y(p)); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (let s = -15; s <= 15; s += 5) ctx.fillText((s > 0 ? '+' : s < 0 ? '−' : '') + Math.abs(s), X(s), Tp + ph + 4);
  ctx.fillText('overall SNR (dB)', L + pw / 2, Tp + ph + 19);
  ctx.strokeStyle = COL.accent; ctx.lineWidth = 2; ctx.beginPath();
  for (let s = -15; s <= 15.001; s += 0.5) { const x = X(s), y = Y(100 * glimpseFrac(s)); s === -15 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
  ctx.stroke();
  const x = X(S.snr), y = Y(S.pct);
  ctx.strokeStyle = alpha(COL.ink, 0.35); ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, Tp); ctx.lineTo(x, Tp + ph); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = COL.accent; ctx.strokeStyle = COL.bg; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 5, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
  ctx.fillStyle = COL.ink; ctx.textAlign = x > L + pw - 70 ? 'right' : 'left'; ctx.textBaseline = 'bottom';
  ctx.fillText(`${Math.round(S.pct)}%`, x + (ctx.textAlign === 'left' ? 8 : -8), Math.max(Tp + 12, y - 4));
  cv.setAttribute('aria-label', `Glimpse percentage against overall SNR, from ${Math.round(100 * glimpseFrac(-15))}% at −15 dB to ${Math.round(100 * glimpseFrac(15))}% at +15 dB. At the current ${fmtDb(S.snr)}, ${Math.round(S.pct)}%.`);
}

/* ——— Versions for listening ——— */
function mixGain() { return Math.pow(10, -S.snr / 20); }
function version(kind) {
  if (S.audio[kind]) return S.audio[kind];
  const N = S.N, gM = mixGain();
  if (!S.audio.scale) { let pk = 0; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(S.tx[i] + gM * S.mx[i])); S.audio.scale = 0.9 / (pk || 1); }
  const k = S.audio.scale, y = new Float32Array(N);
  if (kind === 'mix') for (let i = 0; i < N; i++) y[i] = k * (S.tx[i] + gM * S.mx[i]);
  else if (kind === 'target') for (let i = 0; i < N; i++) y[i] = k * S.tx[i];
  else if (kind === 'masker') for (let i = 0; i < N; i++) y[i] = k * gM * S.mx[i];
  else {
    // Each band of the mixture times its mask row; between frame centers the gain follows a raised-cosine ramp (10-ms cross-fade).
    const keep = kind === 'glimpses' ? 1 : 0, T = S.T, g = new Float32Array(N), kb = k * S.bandGain;
    for (let b = 0; b < NB; b++) {
      const row = b * T, m = t => (S.mask[row + clamp(t, 0, T - 1)] === keep ? 1 : 0);
      for (let i = 0; i < N; i++) {
        const p = (i - HOP / 2) / HOP, t = Math.floor(p), f = p - t, a = m(t), c = m(t + 1);
        g[i] = a === c ? a : a + (c - a) * (0.5 - 0.5 * Math.cos(Math.PI * f));
      }
      const tb = S.tB[b], mb = S.mB[b];
      for (let i = 0; i < N; i++) if (g[i]) y[i] += kb * g[i] * (tb[i] + gM * mb[i]);
    }
  }
  return (S.audio[kind] = y);
}
const P = { src: null, t0: 0, a: 0, kind: null };
function play(kind, from = 0) {
  if (!S.ready) return;
  stopAudio();
  const ctx = ac(); ctx.resume();
  const x = version(kind), buf = ctx.createBuffer(1, x.length, FS); buf.copyToChannel(x, 0);
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination);
  from = clamp(from, 0, x.length / FS - 0.05); src.start(0, from);
  Object.assign(P, { src, t0: ctx.currentTime, a: from, kind }); S.lastPlay = kind;
  src.onended = () => { if (P.src === src) { P.src = null; onEnd(); } };
  status('#gl-play-status', `Playing: ${VERSION_NAMES[kind]}${kind === 'glimpses' || kind === 'masked' ? ` (${Math.round(kind === 'glimpses' ? S.pct : 100 - S.pct)}% of the target’s cells)` : ''}.`);
  updateButtons(); $('#gl-cursor').hidden = false; requestAnimationFrame(tick);
}
function stopAudio() { if (P.src) { const s = P.src; P.src = null; try { s.stop(); } catch { /* already stopped */ } onEnd(); } }
function onEnd() { updateButtons(); $('#gl-cursor').hidden = true; status('#gl-play-status', ''); }
function updateButtons() { $$('[data-play]').forEach(b => { const on = P.src && P.kind === b.dataset.play; b.textContent = (on ? '■ Stop' : '▶ ') + (on ? '' : VERSION_NAMES[b.dataset.play]); b.setAttribute('aria-label', on ? `Stop ${VERSION_NAMES[b.dataset.play].toLowerCase()}` : `Play ${VERSION_NAMES[b.dataset.play].toLowerCase()}`); }); }
let lastCursor = 0;
function tick(now) {
  if (!P.src) return;
  // With reduced motion, step the cursor four times a second instead of gliding.
  if (!reduceMotion.matches || now - lastCursor > 250) { lastCursor = now; moveCursor(); }
  requestAnimationFrame(tick);
}
function moveCursor() {
  if (!P.src || !S.ready) return;
  const t = P.a + (ac().currentTime - P.t0), wrap = $('#gl-plots'), pw = wrap.clientWidth - ML - MR;
  $('#gl-cursor').style.transform = `translateX(${ML + clamp(t / (S.N / FS), 0, 1) * pw}px)`;
}
function download(kind) {
  if (!S.ready) return;
  const blob = new Blob([encodeWav(version(kind))], { type: 'audio/wav' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `glimpse-${kind}-snr${S.snr}dB${kind === 'glimpses' || kind === 'masked' ? `-lc${S.lc}dB` : ''}.wav`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ——— Choosing sources ——— */
function status(sel, msg, kind) { const el = $(sel); el.textContent = msg; el.dataset.kind = kind || ''; }
function markPressed() {
  for (const role of ['target', 'masker']) {
    const src = S[role].src;
    $$(`.gl-opts button[data-src][data-role="${role}"]`).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.src === src)));
    const u = S.user[role];
    $(`.gl-rec[data-role="${role}"]`).setAttribute('aria-pressed', String(src === 'user' && u?.kind === 'rec'));
    $(`input[type="file"][data-role="${role}"]`).closest('.gl-file').dataset.on = String(src === 'user' && u?.kind === 'file');
  }
}
function choose(role, src) { S[role].src = src; markPressed(); rebuild(); }
function setUser(role, x, name, kind) {
  S.user[role] = { x, name, kind, ver: ++S.userVer };
  choose(role, 'user');
}

let rec = null;
async function toggleRecord(btn) {
  if (rec) { rec.mr.stop(); return; }
  const role = btn.dataset.role;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { status('#gl-src-status', 'This browser can’t record audio. Try uploading a file instead.', 'bad'); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 } }); }
  catch { status('#gl-src-status', 'Microphone access was blocked. Allow it in your browser’s site settings, then try again.', 'bad'); return; }
  stopAudio();
  const mr = new MediaRecorder(stream), chunks = [], t0 = performance.now(), label = $('.label', btn);
  btn.dataset.recording = 'true'; label.textContent = 'Stop recording';
  status('#gl-src-status', `Recording the ${role}… speak now (up to ${MAX_REC} seconds).`);
  const timer = setInterval(() => { const el = (performance.now() - t0) / 1000; label.textContent = `Stop · ${el.toFixed(0)} s`; if (el >= MAX_REC) mr.stop(); }, 250);
  mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  mr.onstop = async () => {
    clearInterval(timer); rec = null; stream.getTracks().forEach(t => t.stop());
    btn.dataset.recording = 'false'; label.textContent = 'Record again';
    try {
      const { x } = await decode(await new Blob(chunks, { type: mr.mimeType }).arrayBuffer(), MAX_REC + 1);
      const y = trimSilence(highpass(x));
      if (y.length < FS * 0.5 || rms(y) < 1e-4) throw new Error('short');
      setUser(role, y, 'your recording', 'rec');
    } catch { status('#gl-src-status', 'Could not use that recording. Please try again, speaking for at least a second.', 'bad'); }
  };
  rec = { mr }; mr.start(200);
}
async function loadFile(input) {
  const file = input.files?.[0], role = input.dataset.role; if (!file) return;
  status('#gl-src-status', 'Reading the file…');
  try {
    const { x, truncated } = await decode(await file.arrayBuffer(), role === 'target' ? MAX_TARGET : MAX_MASKER);
    const y = highpass(x);
    if (y.length < FS * 0.5 || rms(y) < 1e-5) throw new Error('silent');
    setUser(role, y, file.name.replace(/\.[^.]+$/, ''), 'file');
    if (truncated && role === 'target') status('#gl-src-status', `Using the first ${MAX_TARGET} seconds of the file.`);
  } catch { status('#gl-src-status', 'Your browser couldn’t read that file, or it was silent. Try a WAV or MP3.', 'bad'); }
  input.value = '';
}

/* ——— Wiring ——— */
let pending = 0;
function schedule(fn) { if (pending) return; pending = requestAnimationFrame(() => { pending = 0; fn(); }); }
function init() {
  readColors();
  $$('.gl-opts button[data-src]').forEach(b => b.addEventListener('click', () => choose(b.dataset.role, b.dataset.src)));
  $$('.gl-rec').forEach(b => b.addEventListener('click', () => toggleRecord(b)));
  $$('input[type="file"][data-role]').forEach(i => i.addEventListener('change', () => loadFile(i)));
  const sliders = () => {
    S.snr = +$('#gl-snr').value; S.lc = +$('#gl-lc').value;
    $('#gl-snr-out').textContent = fmtDb(S.snr); $('#gl-lc-out').textContent = fmtDb(S.lc);
    $('#gl-snr').setAttribute('aria-valuetext', fmtDb(S.snr)); $('#gl-lc').setAttribute('aria-valuetext', fmtDb(S.lc));
    schedule(() => { update(); drawAll(); });
  };
  $('#gl-snr').addEventListener('input', sliders); $('#gl-lc').addEventListener('input', sliders);
  // After a slider is released, keep playing the same version from the same point, now with the new mask.
  const replay = () => { if (P.src) { const k = P.kind, t = P.a + (ac().currentTime - P.t0); update(); play(k, t); } };
  $('#gl-snr').addEventListener('change', replay); $('#gl-lc').addEventListener('change', replay);
  $$('[data-play]').forEach(b => b.addEventListener('click', () => { if (P.src && P.kind === b.dataset.play) stopAudio(); else play(b.dataset.play); }));
  $$('[data-dl]').forEach(b => b.addEventListener('click', () => download(b.dataset.dl)));
  $('#gl-plots').addEventListener('click', e => {
    if (!S.ready) return;
    const r = $('#gl-plots').getBoundingClientRect(), f = (e.clientX - r.left - ML) / (r.width - ML - MR);
    if (f >= 0 && f <= 1) play(P.src ? P.kind : S.lastPlay, f * S.N / FS);
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { readColors(); drawAll(); });
  let lastW = 0;
  new ResizeObserver(() => { const w = $('#gl-plots').clientWidth; if (w !== lastW) { lastW = w; schedule(drawAll); } }).observe($('#gl-plots'));
  updateButtons(); markPressed(); sliders();
  rebuild();
}
init();
