/* Speech analyzer: interface. All analysis happens in this page; see speech-core.js. */
import * as core from './speech-core.js';
const { FS, HOP, WIN, PH, CLASSES, CLASS_NAME } = core;
const MAX_SEC = 30;
const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
const ASR_MODEL = 'Xenova/whisper-tiny.en';
const PRESETS = {
  amb: { file: 'audio/gettysburg-amb.wav', name: 'Ann Boulais · LibriVox' },
  dj: { file: 'audio/gettysburg-dj.wav', name: 'Drew Johnson · LibriVox' },
};
const GETTYSBURG = 'Four score and seven years ago our fathers brought forth upon this continent, a new nation, conceived in liberty, and dedicated to the proposition that all men are created equal.';
const PROMPTS = [
  ['The birch canoe slid on the smooth planks.', 'A classic test sentence for speech research'],
  ['She sells seashells by the seashore.', 'Full of hissing fricatives'],
  ['Peter Piper picked a peck of pickled peppers.', 'Full of stops'],
  ['Where were you while we were away?', 'Almost all voiced, so the pitch never breaks'],
  ['Are you coming to the party tonight?', 'A question: watch the pitch rise at the end'],
];
/* Average formants (Hz) for American English vowels, Hillenbrand et al. (1995): [F1, F2] for adult male and female talkers. */
const REF = {
  m: { i: [342, 2322], ɪ: [427, 2034], e: [476, 2089], ɛ: [580, 1799], æ: [588, 1952], ɑ: [768, 1333], ɔ: [652, 997], o: [497, 910], ʊ: [469, 1122], u: [378, 997], ʌ: [623, 1200], ɝ: [474, 1379] },
  f: { i: [437, 2761], ɪ: [483, 2365], e: [536, 2530], ɛ: [731, 2058], æ: [669, 2349], ɑ: [936, 1551], ɔ: [781, 1136], o: [555, 1035], ʊ: [519, 1225], u: [459, 1105], ʌ: [753, 1426], ɝ: [523, 1588] },
};
const VREF = { IY: 'i', IH: 'ɪ', EY: 'e', EH: 'ɛ', AE: 'æ', AA: 'ɑ', AO: 'ɔ', OW: 'o', UH: 'ʊ', UW: 'u', AH: 'ʌ', ER: 'ɝ' };
const VCOL = { i: '#c0392b', ɪ: '#d9822b', e: '#b8891f', ɛ: '#7f9a2e', æ: '#3f8f4f', ɑ: '#2f7a87', ɔ: '#3d6fb6', o: '#5b5fb0', ʊ: '#7a62a8', u: '#a0508f', ʌ: '#8a6a50', ɝ: '#c25b7a' };

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const app = $('#sp-app'), results = $('#sp-results');
const S = { x: null, name: '', dur: 0, feat: null, words: [], phones: [], pauses: [], priors: null, priorsKey: '', spec: {}, img: {}, bands: {}, nBands: 8, chosen: null,
  ex: { view: [0, 1], cursor: 0, sel: null, kind: 'wide', scale: 'lin', hover: null }, ref: null, detail: null, dict: null, asr: null, analyzed: false };
window.__sp = S;

/* ——— Colors and canvases ——— */
let COL = {};
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
function readColors() {
  const cs = getComputedStyle(document.documentElement), g = v => cs.getPropertyValue(v).trim();
  COL = { bg: g('--bg'), soft: g('--bg-soft'), ink: g('--ink'), muted: g('--ink-soft'), rule: g('--rule'), accent: g('--accent'), c2: g('--c2'), c3: g('--c3'), f0: g('--f0'), fmt: g('--fmt'), ipa: g('--ipa'),
    cls: Object.fromEntries([...CLASSES, 'sil'].map(c => [c, g('--ph-' + c)])) };
}
readColors();
const FONT = '11px system-ui, -apple-system, sans-serif';
function setup(cv, h) {
  const dpr = window.devicePixelRatio || 1, w = Math.max(200, cv.clientWidth || cv.parentElement.clientWidth || 600);
  if (h != null) cv.style.height = h + 'px';
  const H = h ?? (cv.clientHeight || 200);
  cv.width = Math.round(w * dpr); cv.height = Math.round(H * dpr);
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, H);
  return { ctx, w, h: H };
}
const hex = c => { c = c.replace('#', ''); if (c.length === 3) c = [...c].map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16)); };
const mix = (a, b, t) => { const A = hex(a), B = hex(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const alpha = (c, a) => { const [r, g, b] = hex(c); return `rgba(${r},${g},${b},${a})`; };
function niceStep(span, n) { const raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
function timeAxis(ctx, X, a, b, y, left, right, w) {
  ctx.font = FONT; ctx.fillStyle = COL.muted; ctx.strokeStyle = COL.rule; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const st = niceStep(b - a, Math.max(3, Math.floor((w - left - right) / 80)));
  for (let t = Math.ceil(a / st) * st; t <= b + 1e-9; t += st) { const x = X(t); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 4); ctx.stroke(); ctx.fillText((st < 0.1 ? t.toFixed(2) : st < 1 ? t.toFixed(1) : t.toFixed(0)) + ' s', x, y + 5); }
}
/* Spectrogram colormap: paper to ink in light mode, dark to glowing in dark mode. */
function lut() {
  const stops = darkMQ.matches ? ['#1f1b18', '#3a2a22', '#7c3b24', '#c9663b', '#f0b07a', '#fff4e0'] : ['#f7f1e8', '#ecd5b8', '#d79a68', '#a9502e', '#5a2419', '#1c110e'];
  const out = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = (i / 255) * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(t)), f = t - k, A = hex(stops[k]), B = hex(stops[k + 1]);
    for (let j = 0; j < 3; j++) out[i * 3 + j] = A[j] + (B[j] - A[j]) * f;
  }
  return out;
}

/* ——— Audio ——— */
let actx;
const ac = () => (actx ||= new (window.AudioContext || window.webkitAudioContext)());
async function decode(arrayBuffer) {
  const buf = await ac().decodeAudioData(arrayBuffer.slice(0));
  const dur = Math.min(buf.duration, MAX_SEC), len = Math.max(1, Math.ceil(dur * FS));
  const off = new OfflineAudioContext(1, len, FS), src = off.createBufferSource();
  src.buffer = buf; src.connect(off.destination); src.start(0, 0, dur);
  const r = await off.startRendering();
  return { x: r.getChannelData(0).slice(), truncated: buf.duration > MAX_SEC + 0.05 };
}
const P = { src: null, t0: 0, a: 0, b: 0, which: null };
function play(x, a = 0, b = x.length / FS, which = 'main') {
  stopAudio(true);
  const ctx = ac(); ctx.resume();
  const buf = ctx.createBuffer(1, x.length, FS); buf.copyToChannel(x instanceof Float32Array ? x : Float32Array.from(x), 0);
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination);
  a = clamp(a, 0, x.length / FS); b = clamp(b, a + 0.01, x.length / FS);
  src.start(0, a, b - a);
  Object.assign(P, { src, t0: ctx.currentTime, a, b, which });
  src.onended = () => { if (P.src === src) { P.src = null; onPlayEnd(); } };
  updatePlayButtons(); requestAnimationFrame(tick);
}
function stopAudio(quiet) { if (P.src) { const s = P.src; P.src = null; try { s.stop(); } catch { /* already stopped */ } } if (!quiet) onPlayEnd(); }
const playhead = () => (P.src ? P.a + (ac().currentTime - P.t0) : null);
function onPlayEnd() { updatePlayButtons(); if (S.analyzed) { drawOverlay(); drawPitchOverlay(); drawBands(); } }
function updatePlayButtons() {
  const on = w => P.src && P.which === w;
  $('#ex-play').textContent = on('main') ? '■ Stop' : S.ex.sel ? '▶ Play selection' : '▶ Play';
  $('#sp-play-src').textContent = on('src') ? '■ Stop' : '▶ Play';
  $('#bd-play').textContent = on('bands') ? '■ Stop' : '▶ Play chosen bands';
  $('#bd-voc').textContent = on('voc') ? '■ Stop' : '▶ Noise-vocoded';
  $('#bd-orig').textContent = on('orig') ? '■ Stop' : '▶ Original';
}
function tick() {
  if (!P.src) return;
  const t = playhead();
  if (S.analyzed) {
    drawOverlay();
    if (P.which === 'main' || P.which === 'src') { renderSlice(t, true); drawPitchOverlay(); }
    if (['bands', 'voc', 'orig'].includes(P.which)) drawBands();
  }
  drawMini();
  requestAnimationFrame(tick);
}

/* ——— Choosing a source ——— */
function status(sel, msg, kind) { const el = $(sel); el.textContent = msg; el.dataset.kind = kind || ''; }
async function loadPreset(id) {
  const p = PRESETS[id];
  status('#sp-src-status', 'Loading the example…');
  try {
    const { x } = await decode(await (await fetch(p.file)).arrayBuffer());
    $('#sp-text').value = GETTYSBURG; S.priors = null;
    setSource(x, p.name, false);
    $$('[data-preset]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.preset === id)));
    await analyze(true);
  } catch (e) { console.error(e); status('#sp-src-status', 'Could not load the example. Check your connection and try again.', 'bad'); }
}
function setSource(x, name, recorded) {
  stopAudio(true);
  let y = core.highpass(x);
  if (recorded) y = core.trimSilence(y);
  S.x = core.peakNormalize(y, 0.9); S.name = name; S.dur = S.x.length / FS; S.analyzed = false; S.priors = null;
  app.dataset.state = 'loaded'; $('#sp-loaded').hidden = false; $('#sp-src-name').textContent = `${name} · ${S.dur.toFixed(1)} s`;
  status('#sp-src-status', recorded ? 'Got it. Now type what you said (or transcribe it automatically), and press Analyze.' : '');
  drawMini();
}
function drawMini() {
  if (!S.x) return;
  const cv = $('#sp-mini'), { ctx, w, h } = setup(cv, 36), n = S.x.length, t = P.which === 'src' || P.which === 'main' ? playhead() : null;
  for (let px = 0; px < w; px++) {
    let m = 0; const a = Math.floor((px / w) * n), b = Math.floor(((px + 1) / w) * n);
    for (let i = a; i < b; i += 4) m = Math.max(m, Math.abs(S.x[i]));
    ctx.fillStyle = t != null && px / w < t / S.dur ? COL.accent : alpha(COL.muted, 0.55);
    const hh = Math.max(1, m * (h - 2)); ctx.fillRect(px, (h - hh) / 2, 1, hh);
  }
}

/* Recording from the microphone, with a level meter */
let rec = null;
async function toggleRecord() {
  if (rec) { rec.stop(); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { status('#sp-src-status', 'This browser can’t record audio. Try uploading a file instead.', 'bad'); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 } }); }
  catch { status('#sp-src-status', 'Microphone access was blocked. Allow it in your browser’s site settings, then try again.', 'bad'); return; }
  stopAudio(true);
  const ctx = ac(); await ctx.resume();
  const node = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser(); an.fftSize = 1024; node.connect(an);
  const mr = new MediaRecorder(stream), chunks = [], t0 = performance.now(), levels = [], buf = new Float32Array(an.fftSize);
  const btn = $('#sp-rec'); btn.dataset.recording = 'true'; $('.label', btn).textContent = 'Stop';
  status('#sp-src-status', 'Recording… speak now.');
  mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const meter = () => {
    if (!rec) return;
    an.getFloatTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v));
    levels.push(m); const el = (performance.now() - t0) / 1000;
    $('#sp-timer').textContent = `${el.toFixed(1)} s / ${MAX_SEC} s`;
    const cv = $('#sp-meter'), { ctx: g, w, h } = setup(cv, 26), n = Math.floor(w / 3);
    levels.slice(-n).forEach((v, i) => { const hh = Math.max(1.5, Math.min(1, Math.sqrt(v)) * (h - 4)); g.fillStyle = v > 0.98 ? '#c0392b' : COL.accent; g.fillRect(i * 3, (h - hh) / 2, 2, hh); });
    if (el >= MAX_SEC) mr.stop(); else requestAnimationFrame(meter);
  };
  mr.onstop = async () => {
    rec = null; stream.getTracks().forEach(t => t.stop()); node.disconnect();
    btn.dataset.recording = 'false'; $('.label', btn).textContent = 'Record again';
    const peak = Math.max(0, ...levels);
    try {
      const { x } = await decode(await new Blob(chunks, { type: mr.mimeType }).arrayBuffer());
      if (x.length < FS * 0.4) throw new Error('short');
      setSource(x, 'Your recording', true);
      if (peak < 0.02) status('#sp-src-status', 'That was very quiet. Check that the right microphone is selected, or move closer.', 'bad');
    } catch { status('#sp-src-status', 'Could not use that recording. Please try again, speaking for at least a second.', 'bad'); }
  };
  rec = mr; mr.start(200); requestAnimationFrame(meter);
}
async function loadFile(file) {
  if (!file) return;
  status('#sp-src-status', 'Reading the file…');
  try {
    const { x, truncated } = await decode(await file.arrayBuffer());
    setSource(x, file.name.replace(/\.[^.]+$/, ''), true);
    $('#sp-text').value = ''; $$('[data-preset]').forEach(b => b.setAttribute('aria-pressed', 'false'));
    status('#sp-src-status', truncated ? `Loaded the first ${MAX_SEC} seconds. Now add a transcript, or press Analyze.` : 'Loaded. Now add a transcript, or press Analyze.');
  } catch { status('#sp-src-status', 'Your browser couldn’t read that file. Try a WAV or MP3.', 'bad'); }
}

/* ——— Transcription ——— */
async function transcribe() {
  if (!S.x) return;
  const btn = $('#sp-asr'); btn.disabled = true;
  const bar = Object.assign(document.createElement('div'), { className: 'sp-progress', innerHTML: '<i></i>' }), files = {};
  $('#sp-text-status').after(bar);
  try {
    status('#sp-text-status', S.asr ? 'Transcribing…' : 'Downloading the speech recognizer (once; about 40 MB)…');
    const { pipeline } = await import(TRANSFORMERS);
    S.asr ||= await pipeline('automatic-speech-recognition', ASR_MODEL, {
      dtype: 'q8',
      progress_callback: p => {
        if (p.status !== 'progress' || !p.total) return;
        files[p.file] = [p.loaded, p.total];
        const [l, t] = Object.values(files).reduce((a, v) => [a[0] + v[0], a[1] + v[1]], [0, 0]);
        $('i', bar).style.width = (100 * l) / t + '%';
      },
    });
    status('#sp-text-status', 'Transcribing…'); $('i', bar).style.width = '100%';
    const out = await S.asr(S.x, { return_timestamps: 'word' });
    const text = out.text.trim();
    if (!text) { status('#sp-text-status', 'No words were recognized. Try typing the transcript instead.', 'bad'); return; }
    $('#sp-text').value = text;
    const pri = [];
    for (const ch of out.chunks || []) {
      const toks = core.tokenize(ch.text), s = ch.timestamp?.[0] ?? 0, e = ch.timestamp?.[1] ?? S.dur;
      toks.forEach((t, k) => pri.push({ key: t.key, start: s + ((e - s) * k) / toks.length, end: s + ((e - s) * (k + 1)) / toks.length }));
    }
    const key = core.tokenize(text).map(t => t.key).join(' ');
    if (pri.map(p => p.key).join(' ') === key) { S.priors = pri; S.priorsKey = key; }
    await analyze(true);
    status('#sp-text-status', 'Transcribed and analyzed. If a word is wrong, fix it and press Analyze again.');
  } catch (e) {
    console.error(e);
    status('#sp-text-status', 'Automatic transcription isn’t available right now (it needs a connection the first time). You can type the transcript instead.', 'bad');
  } finally { btn.disabled = false; bar.remove(); }
}

/* ——— Analysis ——— */
async function loadDict() {
  if (S.dict) return S.dict;
  status('#sp-text-status', 'Loading the pronouncing dictionary…');
  let res;
  try { res = await fetch('data/cmudict.txt'); } catch { res = null; }
  if (!res || !res.ok) throw new Error('the pronouncing dictionary couldn’t be loaded. Check your connection and press Analyze again, or clear the transcript to analyze the sound alone.');
  S.dict = core.parseDict(await res.text());
  return S.dict;
}
const frameOf = t => clamp(Math.round((t * FS - WIN / 2) / HOP), 0, S.feat.T - 1);
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; };
async function analyze(scroll) {
  if (!S.x) { status('#sp-text-status', 'First choose an example, record yourself, or upload a file.', 'bad'); return; }
  stopAudio(true);
  const btn = $('#sp-analyze'); btn.disabled = true;
  status('#sp-text-status', 'Analyzing the sound…');
  await new Promise(r => setTimeout(r, 30));
  try {
    S.feat = core.analyzeAcoustics(S.x);
    const speech = S.feat.e.filter(v => v > 0.3).length;
    if (speech < 15 || S.feat.top - S.feat.floor < 12) { status('#sp-text-status', 'I couldn’t find any speech in this sample. Try recording again, a little louder.', 'bad'); return; }
    const text = $('#sp-text').value.trim();
    S.words = []; S.pauses = [];
    if (text) {
      const dict = await loadDict();
      status('#sp-text-status', 'Lining up the words and phonemes…');
      await new Promise(r => setTimeout(r, 20));
      const toks = core.tokenize(text), words = toks.map(t => ({ ...t, ...core.pronounce(t.key, dict) })).filter(w => w.phones.length);
      const priors = S.priors && S.priorsKey === words.map(t => t.key).join(' ') ? S.priors : null;
      const res = core.align(S.feat, words, priors);
      S.words = words.map((w, i) => {
        const r = res.words[i];
        return { display: w.display, key: w.key, source: w.source, arpa: w.phones, sylls: core.syllabify(w.phones), start: r.start ?? 0, end: r.end ?? 0,
          phones: r.phones.map((p, j) => ({ ...p, wi: i, pi: j, ipa: core.ipaOf(p.arpa, p.stress), cls: PH[p.arpa].cls })) };
      });
      S.pauses = res.pauses;
    } else S.pauses = energyPauses();
    S.phones = S.words.flatMap(w => w.phones);
    measurePhones();
    S.spec = {}; S.img = {}; S.bands = {}; S.chosen = null; S.detail = null;
    S.ex.view = [0, S.dur]; S.ex.cursor = 0; S.ex.sel = null;
    S.ref = median([...S.feat.f0].filter(v => v > 0)) > 165 ? 'f' : 'm';
    S.analyzed = true; results.hidden = false; app.dataset.state = 'analyzed';
    renderAll();
    const nw = S.words.length;
    status('#sp-text-status', nw ? `Analyzed ${S.dur.toFixed(1)} seconds: ${nw} words and ${S.phones.length} phonemes.` + (S.words.some(w => w.source === 'guess') ? ' Words with a dashed outline weren’t in the dictionary, so their pronunciation is a guess.' : '')
      : `Analyzed ${S.dur.toFixed(1)} seconds of sound. Add a transcript to see words and phonemes.`);
    if (scroll) $('#overview').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  } catch (e) { console.error(e); status('#sp-text-status', 'Something went wrong during the analysis: ' + e.message, 'bad'); }
  finally { btn.disabled = false; }
}
function energyPauses() {
  const out = [], e = S.feat.e, T = S.feat.T;
  for (let t = 0; t < T;) {
    if (e[t] >= 0.1) { t++; continue; }
    let u = t; while (u < T && e[u] < 0.1) u++;
    const a = core.boundaryTime(t), b = core.boundaryTime(u);
    if (b - a >= 0.2) out.push({ start: a, end: b, edge: t === 0 || u === T });
    t = u;
  }
  return out;
}
function measurePhones() {
  const { f0, formants } = S.feat;
  for (const p of S.phones) {
    const a = frameOf(p.start), b = Math.max(a, frameOf(p.end) - 1), fs = [];
    for (let t = a; t <= b; t++) if (f0[t] > 0) fs.push(f0[t]);
    p.f0 = fs.length >= 2 ? median(fs) : 0;
    if (p.cls === 'vowel') {
      const m0 = a + Math.floor((b - a + 1) * (PH[p.arpa].diph ? 0.2 : 0.3)), m1 = a + Math.ceil((b - a + 1) * (PH[p.arpa].diph ? 0.45 : 0.7));
      p.F = [0, 1, 2].map(k => { const v = []; for (let t = m0; t <= m1; t++) if (formants[k][t] > 0) v.push(formants[k][t]); return v.length ? median(v) : 0; });
    }
  }
}

/* ——— Summary ——— */
function speechSpan() {
  if (S.words.length) return [S.words[0].start, S.words[S.words.length - 1].end];
  const e = S.feat.e; let a = 0, b = S.feat.T - 1; while (a < b && e[a] < 0.1) a++; while (b > a && e[b] < 0.1) b--;
  return [core.boundaryTime(a), core.boundaryTime(b + 1)];
}
function stats() {
  const [a, b] = speechSpan(), inner = S.pauses.filter(p => p.start > a + 0.01 && p.end < b - 0.01), pauseT = inner.reduce((s, p) => s + p.end - p.start, 0);
  const span = Math.max(0.1, b - a), speak = Math.max(0.1, span - pauseT), syl = S.phones.filter(p => p.cls === 'vowel').length;
  const f0 = [...S.feat.f0].filter(v => v > 0), speechFrames = S.feat.e.filter(v => v > 0.15).length;
  const mod = core.modulationSpectrum(S.feat.E.slice(frameOf(a), frameOf(b) + 1), S.feat.top), band = mod.filter(([f]) => f >= 2 && f <= 9), peak = band.reduce((m, q) => (q[1] > m[1] ? q : m), [0, 0]);
  return { span, speak, pauseT, nPause: inner.length, syl, words: S.words.length, phones: S.phones.length, rate: syl / span, artic: syl / speak, wpm: (S.words.length / span) * 60,
    f0med: median(f0), f0lo: quantile(f0, 0.05), f0hi: quantile(f0, 0.95), voiced: f0.length / Math.max(1, speechFrames), mod, modPeak: peak[0] };
}
function renderSummary(st) {
  const card = (k, v, unit, d) => `<div class="sp-stat"><div class="k">${k}</div><div class="v">${v}${unit ? `<small>${unit}</small>` : ''}</div><div class="d">${d}</div></div>`;
  const has = S.words.length > 0, semis = 12 * Math.log2(st.f0hi / st.f0lo || 1);
  $('#sp-summary').innerHTML = [
    card('Length', st.span.toFixed(1), 's', `of speech, with ${st.nPause} pause${st.nPause === 1 ? '' : 's'} (${st.pauseT.toFixed(1)} s)`),
    card('Words', has ? st.words : '—', '', has ? `${st.syl} syllables, ${st.phones} phonemes` : 'add a transcript to count them'),
    card('Speaking rate', has ? st.rate.toFixed(1) : '—', has ? 'syllables/s' : '', has ? `${Math.round(st.wpm)} words a minute; ${st.artic.toFixed(1)} syllables/s not counting pauses` : 'needs a transcript'),
    card('Voice pitch', st.f0med ? Math.round(st.f0med) : '—', st.f0med ? 'Hz' : '', st.f0med ? `median; it ranges over ${semis.toFixed(0)} semitones` : 'no voicing found'),
    card('Voiced', Math.round(100 * Math.min(1, st.voiced)), '%', 'of the speech has the vocal folds vibrating'),
    card('Syllable beat', st.modPeak ? st.modPeak.toFixed(1) : '—', 'Hz', 'the main rhythm of the loudness contour'),
  ].join('');
}

/* ——— Explorer: waveform, spectrogram, tiers ——— */
function exLayout() {
  const tiers = S.words.length > 0, L = { left: 46, right: 46, wave: [2, 62], spec: [68, 318] };
  if (tiers) { L.words = [324, 350]; L.phones = [352, 380]; L.axis = 384; } else L.axis = 322;
  L.H = L.axis + 22; return L;
}
function specImage(kind, scale) {
  const key = kind + scale; if (S.img[key]) return S.img[key];
  const sp = (S.spec[kind] ||= core.spectrogram(S.x, kind)), H = 256, cv = document.createElement('canvas'); cv.width = sp.cols; cv.height = H;
  const g = cv.getContext('2d'), im = g.createImageData(sp.cols, H), L = lut(), lo = sp.max - 72, hz = FS / sp.nfft, r0 = core.erbRate(50), r1 = core.erbRate(8000);
  const rowBin = Float64Array.from({ length: H }, (_, r) => { const fr = 1 - (r + 0.5) / H, f = scale === 'lin' ? fr * 8000 : core.erbInv(r0 + fr * (r1 - r0)); return f / hz; });
  for (let c = 0; c < sp.cols; c++) for (let r = 0; r < H; r++) {
    const bf = rowBin[r], k = Math.min(sp.bins - 2, Math.floor(bf)), f = bf - k, v = sp.data[c * sp.bins + k] * (1 - f) + sp.data[c * sp.bins + k + 1] * f;
    const idx = Math.round(Math.pow(clamp((v - lo) / 72, 0, 1), 1.1) * 255) * 3, o = (r * sp.cols + c) * 4;
    im.data[o] = L[idx]; im.data[o + 1] = L[idx + 1]; im.data[o + 2] = L[idx + 2]; im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0); S.img[key] = cv; return cv;
}
function freqFrac(f) { if (S.ex.scale === 'lin') return f / 8000; const r0 = core.erbRate(50), r1 = core.erbRate(8000); return (core.erbRate(Math.max(50, f)) - r0) / (r1 - r0); }
function exX(t) { const L = exLayout(), [a, b] = S.ex.view; return L.left + ((t - a) / (b - a)) * (S.ex.w - L.left - L.right); }
function exT(x) { const L = exLayout(), [a, b] = S.ex.view; return a + ((x - L.left) / (S.ex.w - L.left - L.right)) * (b - a); }
function f0Range() { const f = [...S.feat.f0].filter(v => v > 0); const hi = Math.max(250, Math.ceil((quantile(f, 0.98) * 1.25) / 50) * 50); return [50, hi]; }
function drawExplorer() {
  const L = exLayout(), cv = $('#ex-base'), { ctx, w } = setup(cv, L.H); S.ex.w = w;
  const over = $('#ex-over'); setup(over, L.H);
  const [a, b] = S.ex.view, X = exX, pw = w - L.left - L.right, x = S.x;
  // Waveform
  const mid = (L.wave[0] + L.wave[1]) / 2, amp = (L.wave[1] - L.wave[0]) / 2;
  ctx.fillStyle = alpha(COL.c2, 0.85);
  for (let px = 0; px < pw; px++) {
    const s0 = Math.floor((a + ((b - a) * px) / pw) * FS), s1 = Math.max(s0 + 1, Math.floor((a + ((b - a) * (px + 1)) / pw) * FS));
    let mn = 0, mx = 0; for (let i = s0; i < s1; i++) { const v = x[i] || 0; if (v < mn) mn = v; if (v > mx) mx = v; }
    ctx.fillRect(L.left + px, mid - mx * amp, 1, Math.max(1, (mx - mn) * amp));
  }
  ctx.font = FONT; ctx.fillStyle = COL.muted; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText('wave', L.left - 6, mid);
  // Spectrogram
  const img = specImage(S.ex.kind, S.ex.scale), sp = S.spec[S.ex.kind], c0 = a / sp.dt, c1 = b / sp.dt, sh = L.spec[1] - L.spec[0];
  ctx.imageSmoothingEnabled = true; ctx.drawImage(img, c0, 0, Math.max(0.5, c1 - c0), img.height, L.left, L.spec[0], pw, sh);
  ctx.strokeStyle = COL.rule; ctx.strokeRect(L.left + 0.5, L.spec[0] + 0.5, pw - 1, sh - 1);
  const yF = f => L.spec[1] - freqFrac(f) * sh;
  const ticks = S.ex.scale === 'lin' ? [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000] : [100, 250, 500, 1000, 2000, 4000, 8000];
  ctx.fillStyle = COL.muted; ctx.textAlign = 'right';
  ticks.forEach(f => { const y = yF(f); ctx.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), L.left - 6, clamp(y, L.spec[0] + 6, L.spec[1] - 4)); });
  ctx.save(); ctx.translate(11, (L.spec[0] + L.spec[1]) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('frequency (Hz)', 0, 0); ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.rect(L.left, L.spec[0], pw, sh); ctx.clip();
  const T = S.feat.T, t0 = Math.max(0, frameOf(a) - 1), t1 = Math.min(T - 1, frameOf(b) + 1), stride = Math.max(1, Math.floor((t1 - t0) / pw));
  if ($('#ex-fmt').checked) {
    ctx.fillStyle = COL.fmt;
    for (let t = t0; t <= t1; t += stride) {
      if (S.feat.v[t] < 0.5) continue;
      for (let k = 0; k < 3; k++) { const f = S.feat.formants[k][t]; if (f > 0) { ctx.beginPath(); ctx.arc(X(core.frameTime(t)), yF(f), 1.5, 0, 6.283); ctx.fill(); } }
    }
  }
  if ($('#ex-f0').checked) {
    const [lo, hi] = f0Range(), yP = f => L.spec[1] - ((f - lo) / (hi - lo)) * sh;
    for (const [col, lw] of [[COL.bg, 4.5], [COL.f0, 2.2]]) {
      ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.beginPath(); let pen = false;
      for (let t = t0; t <= t1; t++) { const f = S.feat.f0[t]; if (f > 0) { const px = X(core.frameTime(t)), py = yP(f); pen ? ctx.lineTo(px, py) : ctx.moveTo(px, py); pen = true; } else pen = false; }
      ctx.stroke();
    }
    ctx.restore(); ctx.save();
    ctx.fillStyle = COL.f0; ctx.textAlign = 'left'; ctx.font = FONT;
    const st = hi > 400 ? 100 : 50;
    for (let f = Math.ceil(lo / st) * st; f <= hi; f += st) ctx.fillText(String(f), w - L.right + 6, clamp(yP(f), L.spec[0] + 6, L.spec[1] - 4));
    ctx.save(); ctx.translate(w - 8, (L.spec[0] + L.spec[1]) / 2); ctx.rotate(Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('pitch (Hz)', 0, 0); ctx.restore();
  }
  ctx.restore();
  // Tiers
  if (L.words) {
    const lane = (y0, y1, items, label, fill, text, fontCss) => {
      ctx.fillStyle = COL.muted; ctx.font = FONT; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(label, L.left - 6, (y0 + y1) / 2);
      ctx.save(); ctx.beginPath(); ctx.rect(L.left, y0, pw, y1 - y0); ctx.clip();
      for (const it of items) {
        const xa = X(it.start), xb = X(it.end); if (xb < L.left || xa > L.left + pw) continue;
        ctx.fillStyle = fill(it); ctx.fillRect(xa + 0.5, y0, Math.max(1, xb - xa - 1), y1 - y0);
        ctx.font = fontCss; ctx.fillStyle = COL.ink; ctx.textAlign = 'center';
        const s = text(it), tw = ctx.measureText(s).width; if (tw < xb - xa - 3) ctx.fillText(s, (xa + xb) / 2, (y0 + y1) / 2 + 1);
      }
      ctx.restore();
    };
    lane(L.words[0], L.words[1], S.words, 'words', it => alpha(it.source === 'guess' ? COL.muted : COL.accent, 0.13), it => it.display, '13px Newsreader, Georgia, serif');
    lane(L.phones[0], L.phones[1], S.phones, 'sounds', it => alpha(COL.cls[it.cls], 0.3), it => it.ipa, `15px ${COL.ipa}`);
    ctx.fillStyle = COL.cls.sil; ctx.globalAlpha = 0.25;
    for (const p of S.pauses) ctx.fillRect(X(p.start), L.phones[0], X(p.end) - X(p.start), L.phones[1] - L.phones[0]);
    ctx.globalAlpha = 1;
  }
  timeAxis(ctx, X, a, b, L.axis, L.left, L.right, w);
  cv.setAttribute('aria-label', `Waveform and spectrogram from ${a.toFixed(2)} to ${b.toFixed(2)} seconds` + (S.words.length ? `, with words: ${S.words.filter(wd => wd.end > a && wd.start < b).map(wd => wd.display).join(' ')}` : ''));
  drawOverlay();
}
function drawOverlay() {
  const cv = $('#ex-over'); if (!S.ex.w) return;
  const L = exLayout(), dpr = window.devicePixelRatio || 1, ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, S.ex.w, L.H);
  const pw = S.ex.w - L.left - L.right, top = L.wave[0], bot = (L.phones || L.spec)[1];
  ctx.save(); ctx.beginPath(); ctx.rect(L.left, 0, pw, L.H); ctx.clip();
  if (S.ex.sel) { const xa = exX(S.ex.sel[0]), xb = exX(S.ex.sel[1]); ctx.fillStyle = alpha(COL.accent, 0.16); ctx.fillRect(xa, top, xb - xa, bot - top); ctx.strokeStyle = alpha(COL.accent, 0.8); ctx.lineWidth = 1; ctx.strokeRect(xa + 0.5, top + 0.5, xb - xa - 1, bot - top - 1); }
  const line = (t, col, w, dash) => { const x = exX(t); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash(dash || []); ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bot); ctx.stroke(); ctx.setLineDash([]); };
  line(S.ex.cursor, COL.ink, 1.2);
  const ph = P.which === 'main' || P.which === 'src' ? playhead() : null; if (ph != null) line(ph, COL.accent, 2);
  if (S.ex.hover && S.ex.hover.inPlot) line(S.ex.hover.t, alpha(COL.ink, 0.5), 1, [3, 3]);
  ctx.restore();
}
function laneAt(y) { const L = exLayout(); if (L.words && y >= L.words[0] && y <= L.words[1]) return 'words'; if (L.phones && y >= L.phones[0] && y <= L.phones[1]) return 'phones'; if (y >= L.spec[0] && y <= L.spec[1]) return 'spec'; if (y >= L.wave[0] && y <= L.wave[1]) return 'wave'; return null; }
const itemAt = (list, t) => list.find(it => t >= it.start && t < it.end);
function phoneAt(t) { return itemAt(S.phones, t); }
function updateTip(e) {
  const tip = $('#ex-tip'), h = S.ex.hover; if (!h || !h.inPlot) { tip.hidden = true; return; }
  const L = exLayout(), lane = laneAt(h.y), ph = phoneAt(h.t), wd = itemAt(S.words, h.t);
  let s = `${h.t.toFixed(2)} s`;
  if (lane === 'spec') { const fr = 1 - (h.y - L.spec[0]) / (L.spec[1] - L.spec[0]), f = S.ex.scale === 'lin' ? fr * 8000 : core.erbInv(core.erbRate(50) + fr * (core.erbRate(8000) - core.erbRate(50))); s += ` · ${Math.round(f)} Hz`; }
  if (wd) s += ` · ${esc(wd.display)}`;
  if (ph) s += ` · <span class="ipa">/${ph.ipa}/</span>`;
  tip.innerHTML = s; tip.hidden = false; tip.style.left = clamp(h.x, 60, S.ex.w - 60) + 'px'; tip.style.top = (h.y + 6) + 'px';
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function bindExplorer() {
  const over = $('#ex-over'); let drag = null;
  const pos = e => { const r = over.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, L = exLayout(); return { x, y, t: clamp(exT(x), 0, S.dur), inPlot: x >= L.left && x <= S.ex.w - L.right }; };
  over.addEventListener('pointerdown', e => { if (!S.analyzed) return; const p = pos(e); if (!p.inPlot) return; drag = { ...p, moved: false }; over.setPointerCapture(e.pointerId); });
  over.addEventListener('pointermove', e => {
    if (!S.analyzed) return;
    const p = pos(e); S.ex.hover = p;
    if (drag && Math.abs(p.x - drag.x) > 4) { drag.moved = true; S.ex.sel = [Math.min(drag.t, p.t), Math.max(drag.t, p.t)]; updatePlayButtons(); }
    if (p.inPlot && !P.src) renderSlice(p.t);
    drawOverlay(); updateTip();
  });
  over.addEventListener('pointerleave', () => { S.ex.hover = null; $('#ex-tip').hidden = true; drawOverlay(); if (!P.src) renderSlice(S.ex.cursor); });
  over.addEventListener('pointerup', e => {
    if (!drag) return;
    const p = pos(e), d = drag; drag = null;
    if (d.moved) { S.ex.cursor = S.ex.sel[0]; drawOverlay(); return; }
    const lane = laneAt(p.y);
    if (lane === 'words' || lane === 'phones') {
      const it = itemAt(lane === 'words' ? S.words : S.phones, p.t);
      if (it) { selectRange(it.start, it.end); play(S.x, it.start, it.end); if (lane === 'phones') showDetail(it); return; }
    }
    S.ex.sel = null; S.ex.cursor = p.t; updatePlayButtons(); drawOverlay(); renderSlice(p.t); play(S.x, p.t, S.dur);
  });
  const ex = $('#sp-explorer');
  ex.addEventListener('keydown', e => {
    if (!S.analyzed) return;
    if (e.key === ' ') { e.preventDefault(); $('#ex-play').click(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault(); const d = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.5 : 0.05);
      S.ex.cursor = clamp(S.ex.cursor + d, 0, S.dur); drawOverlay(); renderSlice(S.ex.cursor);
    }
  });
  $('#ex-play').addEventListener('click', () => {
    if (P.src && P.which === 'main') { stopAudio(); return; }
    const [a, b] = S.ex.sel || [S.ex.cursor >= S.dur - 0.05 ? 0 : S.ex.cursor, S.dur]; play(S.x, a, b);
  });
  $('#ex-zoom').addEventListener('click', () => {
    if (S.ex.sel && S.ex.sel[1] - S.ex.sel[0] > 0.04) S.ex.view = [...S.ex.sel];
    else { const [a, b] = S.ex.view, c = S.ex.cursor, h = Math.max(0.1, (b - a) / 4); S.ex.view = [Math.max(0, c - h), Math.min(S.dur, c + h)]; }
    drawExplorer();
  });
  $('#ex-all').addEventListener('click', () => { S.ex.view = [0, S.dur]; drawExplorer(); });
  $$('[data-kind]').forEach(b => b.addEventListener('click', () => { S.ex.kind = b.dataset.kind; $$('[data-kind]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); drawExplorer(); }));
  $$('[data-scale]').forEach(b => b.addEventListener('click', () => { S.ex.scale = b.dataset.scale; $$('[data-scale]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); drawExplorer(); }));
  $('#ex-f0').addEventListener('change', drawExplorer); $('#ex-fmt').addEventListener('change', drawExplorer);
}
function selectRange(a, b) { S.ex.sel = [a, b]; S.ex.cursor = a; if (a < S.ex.view[0] || b > S.ex.view[1]) S.ex.view = [0, S.dur]; updatePlayButtons(); drawOverlay(); renderSlice((a + b) / 2); }

/* ——— Spectrum at one moment ——— */
function drawSpectrum(cv, t, h, compact) {
  const { ctx, w } = setup(cv, h), x = S.x, spec = core.spectrumAt(x, t), env = core.lpcEnvelope(x, t), F = core.formantsAtTime(S.feat, t), fr = S.feat.f0[frameOf(t)];
  const L = { l: compact ? 6 : 40, r: 8, t: compact ? 6 : 14, b: compact ? 6 : 26 }, fmax = 8000, X = f => L.l + (f / fmax) * (w - L.l - L.r);
  const top = Math.max(...spec) + 4, lo = top - 70, Y = v => L.t + (1 - clamp((v - lo) / (top - lo), 0, 1)) * (h - L.t - L.b);
  const hz = FS / 1024;
  if (!compact) {
    ctx.font = FONT; ctx.fillStyle = COL.muted; ctx.strokeStyle = COL.rule; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (let f = 0; f <= fmax; f += 1000) { ctx.beginPath(); ctx.moveTo(X(f), L.t); ctx.lineTo(X(f), h - L.b); ctx.globalAlpha = 0.5; ctx.stroke(); ctx.globalAlpha = 1; ctx.fillText(f ? f / 1000 + 'k' : '0', X(f), h - L.b + 5); }
    ctx.fillText('frequency (Hz)', (L.l + w - L.r) / 2, h - 12);
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (let v = 0; v <= 60; v += 20) ctx.fillText(`−${v}`, L.l - 6, Y(top - 4 - v));
    ctx.save(); ctx.translate(10, (L.t + h - L.b) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('level (dB)', 0, 0); ctx.restore();
  }
  // Fill under the spectrum
  ctx.beginPath(); ctx.moveTo(X(0), Y(lo));
  for (let k = 0; k < spec.length; k++) ctx.lineTo(X(k * hz), Y(spec[k]));
  ctx.lineTo(X(fmax), Y(lo)); ctx.closePath(); ctx.fillStyle = alpha(COL.c2, 0.16); ctx.fill();
  ctx.beginPath(); for (let k = 0; k < spec.length; k++) { const px = X(k * hz), py = Y(spec[k]); k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
  ctx.strokeStyle = alpha(COL.c2, 0.9); ctx.lineWidth = 1; ctx.stroke();
  if (env) {
    const shift = Math.max(...spec) - Math.max(...env) + 3;
    ctx.beginPath(); for (let k = 0; k < env.length; k++) { const px = X(k * (FS / 1024)), py = Y(env[k] + shift); k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.strokeStyle = COL.accent; ctx.lineWidth = 2.2; ctx.stroke();
    if (!compact && S.feat.v[frameOf(t)] > 0.4) F.forEach((f, i) => {
      if (!f) return; ctx.setLineDash([3, 3]); ctx.strokeStyle = COL.accent; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X(f), L.t); ctx.lineTo(X(f), h - L.b); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = COL.accent; ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText('F' + (i + 1), X(f), L.t - 12 < 0 ? 0 : L.t - 12);
    });
  }
  if (!compact && fr > 0) { ctx.fillStyle = COL.f0; for (let k = 1; k * fr < fmax; k++) { ctx.beginPath(); ctx.moveTo(X(k * fr), h - L.b); ctx.lineTo(X(k * fr) - 3, h - L.b + 5); ctx.lineTo(X(k * fr) + 3, h - L.b + 5); ctx.fill(); } }
  return { F, f0: fr, voiced: S.feat.v[frameOf(t)] > 0.4 };
}
function renderSlice(t, playing) {
  if (!S.analyzed || t == null) return;
  const r = drawSpectrum($('#sp-slice'), clamp(t, 0, S.dur), 230, false), ph = phoneAt(t), wd = itemAt(S.words, t);
  let s = `<b>${t.toFixed(2)} s</b>`;
  if (wd) s += ` · in “${esc(wd.display)}”`;
  if (ph) s += `, <span class="ipa">/${ph.ipa}/</span> (${core.describe(ph.arpa, ph.stress)})`;
  s += r.f0 > 0 ? ` · pitch <b>${Math.round(r.f0)} Hz</b> (the triangles mark its harmonics)` : ' · no pitch (unvoiced or silent)';
  if (r.voiced && r.F[0]) s += ` · F1 <b>${Math.round(r.F[0])}</b>, F2 <b>${Math.round(r.F[1])}</b>${r.F[2] ? `, F3 <b>${Math.round(r.F[2])}</b>` : ''} Hz`;
  if (!playing || !renderSlice.last || performance.now() - renderSlice.last > 120) { $('#slice-read').innerHTML = s; renderSlice.last = performance.now(); }
}

/* ——— Frequency bands ——— */
function getBands() {
  if (!S.bands[S.nBands]) S.bands[S.nBands] = core.filterbank(S.x, S.nBands);
  return S.bands[S.nBands];
}
const bandColor = (i, n) => { const t = n > 1 ? i / (n - 1) : 0; return t < 0.5 ? mix(COL.c2, COL.c3, t * 2) : mix(COL.c3, COL.accent, (t - 0.5) * 2); };
const fmtHz = f => (f >= 1000 ? (f / 1000).toFixed(f >= 10000 ? 0 : 1) + 'k' : Math.round(f));
function renderBandChips() {
  const bands = getBands(); if (!S.chosen || S.chosen.n !== S.nBands) S.chosen = { n: S.nBands, set: new Set(bands.map((_, i) => i)) };
  $('#bd-chips').innerHTML = bands.map((b, i) => `<button type="button" data-band="${i}" aria-pressed="${S.chosen.set.has(i)}" style="--chip:${bandColor(i, bands.length)}">${fmtHz(b.lo)}–${fmtHz(b.hi)} Hz</button>`).join('')
    + '<button type="button" class="quiet" id="bd-allnone">all / none</button>';
  $$('[data-band]').forEach(b => b.addEventListener('click', () => { const i = +b.dataset.band; S.chosen.set.has(i) ? S.chosen.set.delete(i) : S.chosen.set.add(i); b.setAttribute('aria-pressed', String(S.chosen.set.has(i))); drawBands(); }));
  $('#bd-allnone').addEventListener('click', () => { const all = S.chosen.set.size < bands.length; S.chosen.set = new Set(all ? bands.map((_, i) => i) : []); renderBandChips(); drawBands(); });
}
function drawBands() {
  if (!S.analyzed) return;
  const bands = getBands(), n = bands.length, rowH = n > 8 ? 20 : n > 4 ? 30 : 44, L = { left: 64, right: 54, top: 4 }, H = L.top + n * rowH + (S.words.length ? 22 : 0) + 22;
  const cv = $('#sp-bands'), { ctx, w } = setup(cv, H), pw = w - L.left - L.right, X = t => L.left + (t / S.dur) * pw;
  const maxRms = Math.max(...bands.map(b => b.rms));
  bands.forEach((b, i) => {
    const row = n - 1 - i, y0 = L.top + row * rowH, mid = y0 + rowH / 2, col = bandColor(i, n), on = S.chosen?.set.has(i);
    let m = 0; for (let k = 0; k < b.env.length; k += 16) m = Math.max(m, b.env[k]);
    ctx.fillStyle = alpha(col, on ? 0.75 : 0.18); ctx.beginPath(); ctx.moveTo(L.left, mid);
    const env = []; for (let px = 0; px <= pw; px++) { const s0 = Math.floor((px / pw) * b.env.length), s1 = Math.floor(((px + 1) / pw) * b.env.length); let v = 0; for (let k = s0; k < s1; k += 4) v = Math.max(v, b.env[k] || 0); env.push(v / (m || 1)); }
    env.forEach((v, px) => ctx.lineTo(L.left + px, mid - v * (rowH / 2 - 1)));
    for (let px = env.length - 1; px >= 0; px--) ctx.lineTo(L.left + px, mid + env[px] * (rowH / 2 - 1));
    ctx.closePath(); ctx.fill();
    ctx.font = FONT; ctx.textBaseline = 'middle'; ctx.fillStyle = on ? COL.ink : COL.muted; ctx.textAlign = 'right';
    ctx.fillText(`${fmtHz(b.fc)} Hz`, L.left - 6, mid);
    ctx.textAlign = 'left'; ctx.fillStyle = COL.muted; ctx.fillText(`${Math.round(20 * Math.log10(b.rms / maxRms))} dB`, w - L.right + 6, mid);
  });
  let y = L.top + n * rowH;
  if (S.words.length) {
    ctx.font = '12px Newsreader, Georgia, serif'; ctx.fillStyle = COL.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let lastX = -1e9;
    for (const wd of S.words) { const xa = X(wd.start), xb = X(wd.end), tw = ctx.measureText(wd.display).width; if ((xa + xb) / 2 - tw / 2 > lastX + 4 && tw < (xb - xa) + 30) { ctx.fillText(wd.display, (xa + xb) / 2, y + 11); lastX = (xa + xb) / 2 + tw / 2; } }
    y += 22;
  }
  timeAxis(ctx, X, 0, S.dur, y, L.left, L.right, w);
  const ph = ['bands', 'voc', 'orig'].includes(P.which) ? playhead() : null;
  if (ph != null) { ctx.strokeStyle = COL.ink; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(X(ph), L.top); ctx.lineTo(X(ph), L.top + n * rowH); ctx.stroke(); }
  // Filter shapes
  const fb = $('#sp-fbank'), { ctx: g, w: fw, h: fh } = setup(fb, Math.min(H, 220)), FL = { l: 30, r: 8, t: 10, b: 26 };
  const fx = f => FL.l + ((Math.log(f) - Math.log(60)) / (Math.log(8000) - Math.log(60))) * (fw - FL.l - FL.r), fy = d => FL.t + (clamp(-d, 0, 30) / 30) * (fh - FL.t - FL.b);
  g.font = FONT; g.fillStyle = COL.muted; g.textAlign = 'center'; g.textBaseline = 'top'; g.strokeStyle = COL.rule;
  [100, 300, 1000, 3000].forEach(f => { g.globalAlpha = 0.5; g.beginPath(); g.moveTo(fx(f), FL.t); g.lineTo(fx(f), fh - FL.b); g.stroke(); g.globalAlpha = 1; g.fillText(fmtHz(f), fx(f), fh - FL.b + 4); });
  g.fillText('filter shapes (Hz)', (FL.l + fw - FL.r) / 2, fh - 12);
  g.textAlign = 'right'; g.textBaseline = 'middle'; [0, -10, -20, -30].forEach(d => g.fillText(String(d), FL.l - 4, fy(d)));
  bands.forEach((b, i) => {
    g.beginPath(); for (let k = 0; k <= 160; k++) { const f = 60 * Math.pow(8000 / 60, k / 160), d = core.bandResponse(b, f); k ? g.lineTo(fx(f), fy(d)) : g.moveTo(fx(f), fy(d)); }
    g.strokeStyle = bandColor(i, n); g.globalAlpha = S.chosen?.set.has(i) ? 1 : 0.3; g.lineWidth = 1.6; g.stroke(); g.globalAlpha = 1;
  });
}
function bindBands() {
  $$('[data-bands]').forEach(b => b.addEventListener('click', () => {
    S.nBands = +b.dataset.bands; $$('[data-bands]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    if (['bands', 'voc'].includes(P.which)) stopAudio();
    renderBandChips(); drawBands();
  }));
  const chosenSum = () => { const bands = getBands(), out = new Float32Array(S.x.length); for (const i of S.chosen.set) { const s = bands[i].sig; for (let k = 0; k < out.length; k++) out[k] += s[k]; } return out; };
  $('#bd-play').addEventListener('click', () => { if (P.which === 'bands' && P.src) return stopAudio(); if (!S.chosen.set.size) return; play(chosenSum(), 0, S.dur, 'bands'); });
  $('#bd-voc').addEventListener('click', () => { if (P.which === 'voc' && P.src) return stopAudio(); if (!S.chosen.set.size) return; play(core.peakNormalize(core.vocode(getBands(), [...S.chosen.set], S.x.length), 0.8), 0, S.dur, 'voc'); });
  $('#bd-orig').addEventListener('click', () => { if (P.which === 'orig' && P.src) return stopAudio(); play(S.x, 0, S.dur, 'orig'); });
}

/* ——— Words and phonemes ——— */
function syllIPA(w) {
  return w.sylls.map(s => {
    const mark = w.sylls.length > 1 ? (s.stress === 1 ? 'ˈ' : s.stress === 2 ? 'ˌ' : '') : '';
    return `<span class="syl">${mark}${s.phones.map(i => { const m = w.arpa[i].match(/^([A-Z]+)(\d)?$/); return core.ipaOf(m[1], m[2] == null ? null : +m[2]); }).join('')}</span>`;
  }).join('');
}
function renderPhonemes() {
  const has = S.words.length > 0; $('#ph-empty').hidden = has; $('#ph-body').hidden = !has; if (!has) return;
  const present = new Set(S.phones.map(p => p.cls));
  $('#ph-legend').innerHTML = CLASSES.filter(c => present.has(c)).map(c => `<span style="--c:var(--ph-${c})">${CLASS_NAME[c]}</span>`).join('') + '<span style="--c:var(--ph-sil)">pauses</span>';
  $('#ph-words').innerHTML = S.words.map((w, i) => `<div class="sp-word${w.source === 'guess' ? ' guess' : ''}" role="button" tabindex="0" data-w="${i}" aria-label="${esc(w.display)}, play"${w.source === 'guess' ? ' title="Not in the dictionary: pronunciation guessed from the spelling"' : ''}>
      <div class="orth">${esc(w.display)}</div><div class="tr">${syllIPA(w)}</div>
      <div class="chips">${w.phones.map((p, j) => `<button type="button" class="sp-chip" data-w="${i}" data-p="${j}" style="--c:var(--ph-${p.cls})" aria-label="/${p.ipa}/, ${core.describe(p.arpa, p.stress)}">${p.ipa}</button>`).join('')}</div></div>`).join('');
  $$('.sp-word').forEach(el => {
    const go = () => { const w = S.words[+el.dataset.w]; selectRange(w.start, w.end); play(S.x, w.start, w.end); markCurrent(+el.dataset.w, null); };
    el.addEventListener('click', go); el.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === el) { e.preventDefault(); go(); } });
  });
  $$('.sp-chip').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); const p = S.words[+b.dataset.w].phones[+b.dataset.p]; showDetail(p, true); }));
  const first = S.phones.find(p => p.cls === 'vowel' && p.stress === 1) || S.phones[0];
  if (first) showDetail(first, false);
  renderCharts(); renderTimeBar();
}
function markCurrent(wi, pi) {
  $$('.sp-word').forEach(el => el.setAttribute('aria-current', String(+el.dataset.w === wi)));
  $$('.sp-chip').forEach(el => el.setAttribute('aria-current', String(+el.dataset.w === wi && +el.dataset.p === pi)));
}
function showDetail(p, playIt) {
  S.detail = p; const w = S.words[p.wi], info = PH[p.arpa], dur = Math.round((p.end - p.start) * 1000);
  const el = $('#ph-detail'); el.style.setProperty('--c', `var(--ph-${p.cls})`);
  const facts = [];
  if (p.f0) facts.push(`pitch ${Math.round(p.f0)} Hz`);
  if (p.cls === 'vowel' && p.F && p.F[0]) facts.push(`F1 ${Math.round(p.F[0])} Hz, F2 ${Math.round(p.F[1])} Hz`);
  if (p.cls !== 'vowel') facts.push(info.voice || ['nasal', 'approximant'].includes(p.cls) ? 'voiced: the vocal folds vibrate' : 'voiceless: no vocal-fold vibration');
  const count = S.phones.filter(q => q.ipa === p.ipa).length;
  el.innerHTML = `<div class="big">${p.ipa}</div>
    <div><h4>/${p.ipa}/ as in “${info.ex}”</h4><p>${core.describe(p.arpa, p.stress)} · ARPAbet <code>${p.arpa}${p.stress ?? ''}</code></p>
    <p>In “${esc(w.display)}”, ${p.start.toFixed(2)}–${p.end.toFixed(2)} s (${dur} ms)${facts.length ? ' · ' + facts.join(' · ') : ''}</p>
    <p>${count > 1 ? `This sound occurs ${count} times in the sample.` : 'This sound occurs once in the sample.'} <button type="button" class="quiet" id="ph-play">▶ Hear it</button></p></div>
    <canvas id="ph-spec" role="img" aria-label="Spectrum in the middle of this sound"></canvas>`;
  drawSpectrum($('#ph-spec'), (p.start + p.end) / 2, 90, true);
  $('#ph-play').addEventListener('click', () => play(S.x, p.start, p.end));
  markCurrent(p.wi, p.pi);
  if (playIt) { selectRange(p.start, p.end); play(S.x, p.start, p.end); }
}
const PLACES = ['bilabial', 'labiodental', 'dental', 'alveolar', 'postalveolar', 'palatal', 'velar', 'labial-velar', 'glottal'];
const MANNERS = ['stop', 'affricate', 'fricative', 'nasal', 'approximant', 'lateral approximant'];
function renderCharts() {
  const counts = {}; S.phones.forEach(p => { const k = p.ipa === 'ɚ' ? 'ɝ' : p.ipa; counts[k] = (counts[k] || 0) + 1; });
  const max = Math.max(1, ...Object.values(counts)), cons = Object.entries(PH).filter(([, v]) => v.cls !== 'vowel');
  const cell = (place, manner) => cons.filter(([, v]) => v.place === place && v.manner === manner).sort((a, b) => a[1].voice - b[1].voice).map(([k, v]) => {
    const n = counts[v.ipa] || 0;
    return n ? `<button type="button" class="p on" data-ipa="${v.ipa}" style="--c:var(--ph-${v.cls});--w:${Math.round(15 + (50 * n) / max)}" title="/${v.ipa}/ (${core.describe(k)}): ${n}×">${v.ipa}</button>`
      : `<span class="p" title="/${v.ipa}/ (${core.describe(k)}): not in this sample">${v.ipa}</span>`;
  }).join('');
  $('#ph-cons').innerHTML = `<table><thead><tr><th></th>${PLACES.map(p => `<th scope="col">${p.replace('-', '-<br>').replace('labiodental', 'labio-<br>dental').replace('postalveolar', 'post-<br>alveolar')}</th>`).join('')}</tr></thead><tbody>
    ${MANNERS.map(m => `<tr><th scope="row">${m.replace('lateral approximant', 'lateral')}</th>${PLACES.map(p => `<td><div class="cell">${cell(p, m)}</div></td>`).join('')}</tr>`).join('')}</tbody></table>`;
  // Vowel chart
  const Y = h => 24 + (h / 3) * 200, XF = y => 40 + ((y - 24) / 200) * 90, Xp = (h, b) => { const y = Y(h), xf = XF(y); return xf + (b / 2) * (300 - xf); };
  const POS = { i: [0, 0], ɪ: [0.7, 0.4], ɛ: [2, 0.15], æ: [2.75, 0.2], ʌ: [2.1, 1.55], ə: [1.45, 0.95], ɝ: [1.2, 1.25], ɑ: [3, 2], ɔ: [2.05, 2], ʊ: [0.7, 1.6], u: [0, 2] };
  const DIPH = { eɪ: [[1, 0.1], [0.7, 0.4]], oʊ: [[1, 2], [0.7, 1.6]], aɪ: [[3, 0.75], [0.75, 0.45]], aʊ: [[3, 0.75], [0.75, 1.55]], ɔɪ: [[2.05, 2], [0.75, 0.45]] };
  let svg = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="var(--ph-vowel)"/></marker></defs>
    <path class="grid" d="M${Xp(0, 0)} ${Y(0)} L${Xp(0, 2)} ${Y(0)} L${Xp(3, 2)} ${Y(3)} L${Xp(3, 0)} ${Y(3)} Z M${Xp(1, 0)} ${Y(1)} L${Xp(1, 2)} ${Y(1)} M${Xp(2, 0)} ${Y(2)} L${Xp(2, 2)} ${Y(2)} M${Xp(0, 1)} ${Y(0)} L${Xp(3, 1)} ${Y(3)}"/>
    <text class="lab" x="${Xp(0, 0)}" y="10" text-anchor="middle">front</text><text class="lab" x="${Xp(0, 1)}" y="10" text-anchor="middle">central</text><text class="lab" x="${Xp(0, 2)}" y="10" text-anchor="middle">back</text>
    <text class="lab" x="334" y="${Y(0)}" text-anchor="end" dominant-baseline="central">high</text><text class="lab" x="334" y="${Y(3)}" text-anchor="end" dominant-baseline="central">low</text>`;
  svg = svg.replace('x="334"', 'x="338"');
  for (const [k, [a, b]] of Object.entries(DIPH)) {
    const n = counts[k] || 0; if (!n) continue;
    svg += `<path class="diph" d="M${Xp(...a)} ${Y(a[0])} L${Xp(...b) + (Xp(...a) - Xp(...b)) * 0.15} ${Y(b[0]) + (Y(a[0]) - Y(b[0])) * 0.15}" style="opacity:${0.35 + (0.6 * n) / max}"><title>/${k}/: ${n}×</title></path>
      <text class="v on" data-ipa="${k}" x="${(Xp(...a) + Xp(...b)) / 2 + 12}" y="${(Y(a[0]) + Y(b[0])) / 2}" style="font-size:13px">${k}<title>/${k}/: ${n}×</title></text>`;
  }
  for (const [k, [h, b]] of Object.entries(POS)) {
    const n = counts[k] || 0, x = Xp(h, b), y = Y(h);
    if (n) svg += `<circle class="blob" cx="${x}" cy="${y}" r="${(7 + 11 * Math.sqrt(n / max)).toFixed(1)}" style="opacity:${0.18 + (0.45 * n) / max}"/>`;
    svg += `<text class="v ${n ? 'on' : 'off'}" ${n ? `data-ipa="${k}"` : ''} x="${x}" y="${y}">${k}<title>/${k}/${k === 'ɝ' ? ' and /ɚ/' : ''}: ${n ? n + '×' : 'not in this sample'}</title></text>`;
  }
  $('#ph-vowels').innerHTML = svg;
  const cyc = {};
  $$('#ph-cons [data-ipa], #ph-vowels [data-ipa]').forEach(el => el.addEventListener('click', () => {
    const k = el.dataset.ipa, list = S.phones.filter(p => p.ipa === k || (k === 'ɝ' && p.ipa === 'ɚ')); if (!list.length) return;
    cyc[k] = ((cyc[k] ?? -1) + 1) % list.length; showDetail(list[cyc[k]], true);
  }));
}
function renderTimeBar() {
  const tot = {}; S.phones.forEach(p => { tot[p.cls] = (tot[p.cls] || 0) + (p.end - p.start); });
  const [a, b] = speechSpan(); tot.sil = S.pauses.filter(p => p.start > a + 0.01 && p.end < b - 0.01).reduce((s, p) => s + p.end - p.start, 0);
  const all = Object.values(tot).reduce((s, v) => s + v, 0) || 1, order = [...CLASSES, 'sil'].filter(c => tot[c] > 0);
  const el = $('#ph-time');
  el.innerHTML = order.map(c => { const f = tot[c] / all; return `<div style="--c:var(--ph-${c});flex:${f}" title="${CLASS_NAME[c]}: ${Math.round(f * 100)}%">${f > 0.07 ? `${CLASS_NAME[c]} ${Math.round(f * 100)}%` : ''}</div>`; }).join('');
  el.setAttribute('aria-label', 'Share of time: ' + order.map(c => `${CLASS_NAME[c]} ${Math.round((tot[c] / all) * 100)}%`).join(', '));
  let note = el.nextElementSibling; if (!note || !note.classList.contains('sp-timebar-legend')) { note = Object.assign(document.createElement('p'), { className: 'sp-timebar-legend' }); el.after(note); }
  note.textContent = `Vowels carry most of the sound’s energy and pitch; consonants are brief but carry much of the information that tells words apart.`;
}

/* ——— Vowel space ——— */
function vowelTokens() { return S.phones.filter(p => p.cls === 'vowel' && VREF[p.arpa] && p.stress > 0 && p.F && p.F[0] > 150 && p.F[1] > 400); }
function renderVowelSpace() {
  const toks = vowelTokens(), has = S.words.length > 0;
  $('#vs-empty').hidden = has; $('#vs-body').hidden = !has; if (!has) return;
  $$('[data-ref]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ref === S.ref)));
  const ref = REF[S.ref], cv = $('#sp-vspace'), h = cv.clientWidth < 500 ? 320 : 400, { ctx, w } = setup(cv, h);
  const L = { l: 46, r: 14, t: 26, b: 34 }, F2 = [3100, 600], F1 = [200, 1150];
  const X = f2 => L.l + ((F2[0] - f2) / (F2[0] - F2[1])) * (w - L.l - L.r), Y = f1 => L.t + ((f1 - F1[0]) / (F1[1] - F1[0])) * (h - L.t - L.b);
  ctx.font = FONT; ctx.fillStyle = COL.muted; ctx.strokeStyle = COL.rule; ctx.lineWidth = 1;
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  for (let f = 1000; f <= 3000; f += 500) { ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(X(f), L.t); ctx.lineTo(X(f), h - L.b); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillText(String(f), X(f), L.t - 4); }
  ctx.fillText('F2 (Hz) — tongue front ←   → back', (L.l + w - L.r) / 2, 12);
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let f = 300; f <= 1100; f += 200) { ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(L.l, Y(f)); ctx.lineTo(w - L.r, Y(f)); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillText(String(f), L.l - 6, Y(f)); }
  ctx.save(); ctx.translate(12, (L.t + h - L.b) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('F1 (Hz) — jaw closed ←   → open', 0, 0); ctx.restore();
  ctx.font = `20px ${COL.ipa}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const [k, [f1, f2]] of Object.entries(ref)) { ctx.fillStyle = alpha(COL.muted, 0.55); ctx.fillText(k, X(f2), Y(f1)); }
  const groups = {}; toks.forEach(p => { const k = VREF[p.arpa]; (groups[k] ||= []).push(p); });
  S.vsDots = [];
  for (const [k, list] of Object.entries(groups)) {
    const col = VCOL[k];
    list.forEach(p => { const x = X(clamp(p.F[1], 600, 3100)), y = Y(clamp(p.F[0], 200, 1150)); ctx.fillStyle = alpha(col, 0.75); ctx.beginPath(); ctx.arc(x, y, 4, 0, 6.283); ctx.fill(); S.vsDots.push({ x, y, p }); });
    const m1 = median(list.map(p => p.F[0])), m2 = median(list.map(p => p.F[1])), r = ref[k];
    ctx.strokeStyle = alpha(col, 0.6); ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(X(m2), Y(m1)); ctx.lineTo(X(r[1]), Y(r[0])); ctx.stroke(); ctx.setLineDash([]);
    ctx.font = `600 22px ${COL.ipa}`; ctx.lineWidth = 4; ctx.strokeStyle = COL.bg; ctx.strokeText(k, X(m2), Y(m1) - 14); ctx.fillStyle = col; ctx.fillText(k, X(m2), Y(m1) - 14);
  }
  const f0 = median([...S.feat.f0].filter(v => v > 0));
  $('#vs-note').innerHTML = `<p>${toks.length} stressed vowels measured (unstressed vowels and the diphthongs /aɪ aʊ ɔɪ/ are left out). Each colored letter sits at the median of its dots; the dashed line points to the reference value.</p>
    <p>The reference set was chosen from the voice’s median pitch (${Math.round(f0)} Hz). Higher voices usually come from shorter vocal tracts, which raise every formant, so the whole vowel space shifts up and to the left.</p>
    <p>Click a dot to hear that vowel.</p>`;
}

/* ——— Pitch and rhythm ——— */
function pitchGeom() {
  const cv = $('#sp-pitch'), w = cv.clientWidth || 600, h = 230, L = { l: 46, r: 14, t: 10, b: S.words.length ? 46 : 26 };
  const f = [...S.feat.f0].filter(v => v > 0), lo = Math.max(50, quantile(f, 0.02) / 1.2), hi = Math.min(800, quantile(f, 0.98) * 1.2);
  return { cv, w, h, L, lo, hi, X: t => L.l + (t / S.dur) * (w - L.l - L.r), Y: v => L.t + (1 - Math.log(v / lo) / Math.log(hi / lo)) * (h - L.t - L.b) };
}
function renderPitch() {
  const G = pitchGeom(), { ctx, w, h } = setup(G.cv, G.h), { L, X, Y, lo, hi } = G, f0 = S.feat.f0, T = S.feat.T, med = median([...f0].filter(v => v > 0));
  ctx.font = FONT; ctx.fillStyle = COL.muted; ctx.strokeStyle = COL.rule; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  [60, 80, 100, 125, 150, 200, 250, 300, 400, 500, 600].filter(v => v >= lo && v <= hi).forEach(v => { ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.moveTo(L.l, Y(v)); ctx.lineTo(w - L.r, Y(v)); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillText(String(v), L.l - 6, Y(v)); });
  ctx.save(); ctx.translate(12, (L.t + h - L.b) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('pitch (Hz)', 0, 0); ctx.restore();
  ctx.fillStyle = alpha(COL.cls.sil, 0.18); S.pauses.forEach(p => ctx.fillRect(X(p.start), L.t, X(p.end) - X(p.start), h - L.t - L.b));
  if (med) { ctx.setLineDash([4, 4]); ctx.strokeStyle = alpha(COL.f0, 0.6); ctx.beginPath(); ctx.moveTo(L.l, Y(med)); ctx.lineTo(w - L.r, Y(med)); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = COL.f0; ctx.textAlign = 'right'; ctx.fillText(`median ${Math.round(med)} Hz`, w - L.r - 4, Y(med) + 9); }
  ctx.strokeStyle = COL.f0; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath(); let pen = false;
  for (let t = 0; t < T; t++) { const v = f0[t]; if (v > 0) { const x = X(core.frameTime(t)), y = Y(clamp(v, lo, hi)); pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; } else pen = false; }
  ctx.stroke();
  if (S.words.length) {
    ctx.font = '12px Newsreader, Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let lastX = -1e9; const y0 = h - L.b + 8;
    S.words.forEach((wd, i) => {
      const xa = X(wd.start), xb = X(wd.end); ctx.fillStyle = alpha(COL.accent, 0.1); ctx.fillRect(xa + 0.5, y0, Math.max(1, xb - xa - 1), 16);
      const tw = ctx.measureText(wd.display).width, cx = (xa + xb) / 2, row = cx - tw / 2 > lastX + 3 ? 0 : 1;
      if (row === 0) lastX = cx + tw / 2;
      if (row === 0 || tw < xb - xa) { ctx.fillStyle = COL.ink; ctx.fillText(wd.display, cx, y0 + 8 + (row ? 15 : 0)); }
      if (i === 0) return;
    });
  } else timeAxis(ctx, X, 0, S.dur, h - L.b + 2, L.l, L.r, w);
  const base = ctx.getImageData(0, 0, G.cv.width, G.cv.height); renderPitch.base = base;
  // Words with highest pitch, overall range, and the final contour
  const voicedWords = S.words.filter(w => w.phones.some(p => p.f0)), top = voicedWords.reduce((m, w) => { const f = Math.max(...w.phones.map(p => p.f0 || 0)); return f > m[1] ? [w, f] : m; }, [null, 0]);
  const fv = [...f0].filter(v => v > 0), semis = 12 * Math.log2(quantile(fv, 0.95) / quantile(fv, 0.05) || 1);
  let lastT = T - 1; while (lastT > 0 && !f0[lastT]) lastT--; let firstT = lastT; while (firstT > 0 && f0[firstT - 1] > 0 && lastT - firstT < 25) firstT--;
  const slope = lastT - firstT > 5 ? 12 * Math.log2(f0[lastT] / f0[firstT]) : 0;
  $('#pitch-read').innerHTML = med ? `Median pitch <b>${Math.round(med)} Hz</b>, spanning <b>${semis.toFixed(1)} semitones</b> (${semis >= 12 ? 'more than an octave' : semis >= 7 ? 'more than half an octave' : 'a fairly narrow range'}).`
    + (top[0] ? ` The highest pitch falls on “${esc(top[0].display)}” (${Math.round(top[1])} Hz): speakers raise their pitch to emphasize words.` : '')
    + (slope < -1.5 ? ' The last stretch falls, as statements usually do.' : slope > 1.5 ? ' The last stretch rises, as many questions do.' : '') : 'No voiced speech was found, so there is no pitch to show.';
  G.cv.setAttribute('aria-label', 'Pitch contour. ' + $('#pitch-read').textContent);
}
function drawPitchOverlay() {
  if (!S.analyzed || !renderPitch.base) return;
  const G = pitchGeom(), ctx = G.cv.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.putImageData(renderPitch.base, 0, 0);
  const t = P.which === 'main' || P.which === 'src' ? playhead() : null; if (t == null) return;
  const dpr = window.devicePixelRatio || 1; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.strokeStyle = COL.accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(G.X(t), G.L.t); ctx.lineTo(G.X(t), G.h - G.L.b); ctx.stroke();
}
function renderRhythm(st) {
  const cv = $('#sp-mod'), { ctx, w, h } = setup(cv, 200), L = { l: 40, r: 12, t: 12, b: 30 }, X = f => L.l + ((Math.log(f) - Math.log(0.5)) / (Math.log(16) - Math.log(0.5))) * (w - L.l - L.r), Y = v => L.t + (1 - v) * (h - L.t - L.b);
  ctx.fillStyle = alpha(COL.accent, 0.08); ctx.fillRect(X(3), L.t, X(6) - X(3), h - L.t - L.b);
  ctx.font = FONT; ctx.fillStyle = COL.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.strokeStyle = COL.rule;
  [0.5, 1, 2, 4, 8, 16].forEach(f => { ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.moveTo(X(f), L.t); ctx.lineTo(X(f), h - L.b); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillText(String(f), X(f), h - L.b + 4); });
  ctx.fillText('modulation frequency (Hz, per second)', (L.l + w - L.r) / 2, h - 13);
  ctx.fillStyle = COL.accent; ctx.textBaseline = 'bottom'; ctx.fillText('typical syllable rates', (X(3) + X(6)) / 2, h - L.b - 3); ctx.textBaseline = 'top';
  ctx.beginPath(); st.mod.forEach(([f, v], i) => (i ? ctx.lineTo(X(f), Y(v)) : ctx.moveTo(X(f), Y(v)))); ctx.strokeStyle = COL.c3; ctx.lineWidth = 2.2; ctx.stroke();
  ctx.lineTo(X(16), Y(0)); ctx.lineTo(X(0.5), Y(0)); ctx.closePath(); ctx.fillStyle = alpha(COL.c3, 0.15); ctx.fill();
  if (st.modPeak) { const v = st.mod.find(q => q[0] >= st.modPeak)?.[1] ?? 1; ctx.fillStyle = COL.ink; ctx.beginPath(); ctx.arc(X(st.modPeak), Y(v), 4, 0, 6.283); ctx.fill(); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(`${st.modPeak.toFixed(1)} Hz`, X(st.modPeak) + 7, Y(v)); }
  $('#rhythm-read').innerHTML = `The loudness contour peaks at <b>${st.modPeak.toFixed(1)} Hz</b>` + (S.words.length ? `; the transcript gives <b>${st.rate.toFixed(1)}</b> syllables per second overall, and <b>${st.artic.toFixed(1)}</b> when pauses are left out.` : '.')
    + ' The peak is broad because syllables are not evenly spaced, as they would be in music.';
  cv.setAttribute('aria-label', 'Modulation spectrum. ' + $('#rhythm-read').textContent);
}

/* ——— Downloads ——— */
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type })), a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function bindDownloads() {
  const base = () => (S.name || 'speech').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const r = (v, d = 3) => (Number.isFinite(v) && v ? (+v.toFixed(d)).toString() : '');
  $$('[data-dl]').forEach(b => b.addEventListener('click', () => {
    if (!S.analyzed) return;
    const k = b.dataset.dl;
    if (k === 'wav') download(base() + '.wav', core.encodeWav(S.x), 'audio/wav');
    if (k === 'textgrid') download(base() + '.TextGrid', core.textGrid(S.dur, [
      { name: 'words', intervals: S.words.map(w => ({ start: w.start, end: w.end, text: w.display })) },
      { name: 'phones', intervals: S.phones.map(p => ({ start: p.start, end: p.end, text: p.ipa })) },
      { name: 'arpabet', intervals: S.phones.map(p => ({ start: p.start, end: p.end, text: p.arpa + (p.stress ?? '') })) }]), 'text/plain');
    if (k === 'phones') download(base() + '-phonemes.csv', 'word,word_index,phoneme_ipa,phoneme_arpabet,class,start_s,end_s,duration_ms,median_f0_hz,f1_hz,f2_hz,f3_hz\n'
      + S.phones.map(p => [`"${S.words[p.wi].display.replace(/"/g, '""')}"`, p.wi + 1, p.ipa, p.arpa + (p.stress ?? ''), p.cls, r(p.start), r(p.end), Math.round((p.end - p.start) * 1000), r(p.f0, 1), r(p.F?.[0], 0), r(p.F?.[1], 0), r(p.F?.[2], 0)].join(',')).join('\n') + '\n', 'text/csv');
    if (k === 'frames') {
      const f = S.feat, rows = []; for (let t = 0; t < f.T; t++) rows.push([r(core.frameTime(t)), (f.E[t] - f.top).toFixed(1), r(f.f0[t], 1), f.v[t].toFixed(2), r(f.formants[0][t], 0), r(f.formants[1][t], 0), r(f.formants[2][t], 0)].join(','));
      download(base() + '-tracks.csv', 'time_s,level_db_re_peak,f0_hz,voicing,f1_hz,f2_hz,f3_hz\n' + rows.join('\n') + '\n', 'text/csv');
    }
  }));
}

/* ——— Render everything ——— */
function renderAll() {
  if (!S.analyzed) return;
  const st = stats(); S.stats = st;
  renderSummary(st); drawExplorer(); renderSlice(S.ex.cursor || 0.5);
  renderBandChips(); drawBands(); renderPhonemes(); renderVowelSpace(); renderPitch(); renderRhythm(st);
  updatePlayButtons();
}
function init() {
  $$('[data-preset]').forEach(b => b.addEventListener('click', () => loadPreset(b.dataset.preset)));
  $('#sp-rec').addEventListener('click', toggleRecord);
  $('#sp-file').addEventListener('change', e => loadFile(e.target.files[0]));
  $('#sp-play-src').addEventListener('click', () => { if (P.src && P.which === 'src') stopAudio(); else if (S.x) play(S.x, 0, S.dur, 'src'); });
  $('#sp-analyze').addEventListener('click', () => analyze(true));
  $('#sp-asr').addEventListener('click', transcribe);
  $('#sp-text').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) analyze(true); });
  $('#sp-prompts').innerHTML = PROMPTS.map(([t, why]) => `<li><button type="button" data-prompt="${esc(t)}">${esc(t)}<small>${why}</small></button></li>`).join('');
  $$('[data-prompt]').forEach(b => b.addEventListener('click', () => { $('#sp-text').value = b.dataset.prompt; S.priors = null; status('#sp-src-status', 'The sentence is in the transcript box. Press Record and read it aloud.'); }));
  $$('[data-ref]').forEach(b => b.addEventListener('click', () => { S.ref = b.dataset.ref; renderVowelSpace(); }));
  $('#sp-vspace').addEventListener('click', e => {
    if (!S.vsDots) return; const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 12; for (const d of S.vsDots) { const dd = Math.hypot(d.x - x, d.y - y); if (dd < bd) { bd = dd; best = d; } }
    if (best) { play(S.x, best.p.start, best.p.end); showDetail(best.p, false); }
  });
  $('#sp-pitch').addEventListener('click', e => { if (!S.analyzed) return; const G = pitchGeom(), r = e.currentTarget.getBoundingClientRect(), t = clamp(((e.clientX - r.left - G.L.l) / (G.w - G.L.l - G.L.r)) * S.dur, 0, S.dur), wd = itemAt(S.words, t); if (wd) play(S.x, wd.start, wd.end); else play(S.x, t, S.dur); });
  bindExplorer(); bindBands(); bindDownloads();
  darkMQ.addEventListener('change', () => { readColors(); S.img = {}; renderAll(); });
  let lastW = 0, timer = 0;
  new ResizeObserver(() => { const wNow = results.clientWidth; if (Math.abs(wNow - lastW) < 2) return; lastW = wNow; clearTimeout(timer); timer = setTimeout(renderAll, 120); }).observe(results);
  app.dataset.js = 'ready';
}
init();
