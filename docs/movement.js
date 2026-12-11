/* Movement analysis tool: record a phone's motion sensors, or load an example or a file, and analyze it. Nothing leaves the browser. */
import { G, prepare, analyze, segment, intensity, spectrogram, toCSV, fromCSV, CLASSES, mean, median } from './movement-core.js';
import { EXAMPLES } from './movement-examples.js';

const $ = s => document.querySelector(s);
const css = n => getComputedStyle(document.body).getPropertyValue(n).trim();
const fmt = (v, d = 1) => (v == null || !isFinite(v) ? '—' : (+v).toFixed(d));
const fmtTime = s => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${fmt(s, s < 10 ? 1 : 0)} s`);
const S = { rec: null, name: '', placement: 'pocket', A: null, sel: null, bout: null, height: 170, view: 'mag', truth: null };

const CLASS_COLORS = { nodata: '#cfc6b8', still: '#a39a90', sitting: '#8f83c4', small: '#d6bd7f', transfer: '#e0995a', walking: '#2f8f9d', running: '#b5562f', jump: '#c23b5a', other: '#7f9f5f' };

const PROTOCOLS = {
  free: { label: 'Anything', placement: null, dur: 60, text: 'Record whatever you like: a walk to the kitchen, climbing stairs, a bus ride. Keep the phone in the same place throughout, and say where below.' },
  walk: { label: 'Walk', placement: 'pocket', dur: 40, text: 'Put the phone in a front trouser pocket (or hold it flat against your chest). Stand still for 3 seconds, walk at your usual pace in a straight line for about 15 seconds, turn around, walk back, and stand still again.' },
  sts: { label: 'Five sit-to-stands', placement: 'pocket', dur: 30, text: 'Put the phone in a front trouser pocket and sit on a firm chair, arms folded. After the start, stand up fully and sit down again five times, as quickly as is safe for you. Use a chair that will not slide.' },
  jumps: { label: 'Jumps', placement: 'pocket', dur: 25, text: 'Put the phone in a zipped or tight pocket, or hold it firmly against your chest with both hands. Stand still for 3 seconds, then do three vertical jumps a few seconds apart, landing on both feet. Only jump if it is safe for you.' },
  still: { label: 'Hold still', placement: 'hand', dur: 30, text: 'Hold the phone in your outstretched hand, arm straight in front of you, as still as you can for 15 seconds. Then rest your forearm on a table, still holding the phone, for 15 seconds. Compare the two halves in step 4.' },
};

/* ——— Canvas charts ——— */
function setup(cv, h) {
  const w = cv.clientWidth || 600, dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px';
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = css('--bg'); ctx.fillRect(0, 0, w, h);
  ctx.font = '12px system-ui, -apple-system, sans-serif';
  return { ctx, w, h };
}
function niceTicks(a, b, n = 5) {
  const span = b - a || 1, step0 = span / n, p = 10 ** Math.floor(Math.log10(step0)), m = step0 / p, step = (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p;
  const out = []; for (let v = Math.ceil(a / step) * step; v <= b + 1e-9 * span; v += step) out.push(+v.toFixed(10));
  return out;
}
/* chart(cv, h, { x: [x0, x1], y: [y0, y1], logy, xlabel, ylabel, lines, bands, vlines, hlines, dots, sel, top, draw }) */
function chart(cv, h, o) {
  const { ctx, w } = setup(cv, h), L = o.left ?? 46, R = 10, T = (o.top || 0) + (o.ylabel ? 22 : 8), B = 30;
  const [x0, x1] = o.x, [y0, y1] = o.y, lg = v => Math.log10(Math.max(v, 1e-12));
  const X = v => L + (v - x0) / (x1 - x0 || 1) * (w - L - R);
  const Y = v => (o.logy ? T + (lg(y1) - lg(v)) / (lg(y1) - lg(y0)) * (h - T - B) : T + (y1 - v) / (y1 - y0 || 1) * (h - T - B));
  const ink = css('--ink'), soft = css('--ink-soft'), rule = css('--rule');
  ctx.strokeStyle = rule; ctx.lineWidth = 1; ctx.fillStyle = soft; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  const yt = o.logy ? Array.from({ length: Math.floor(lg(y1)) - Math.ceil(lg(y0)) + 1 }, (_, i) => 10 ** (Math.ceil(lg(y0)) + i)) : niceTicks(y0, y1, o.ny || 4);
  for (const v of yt) { const y = Y(v); ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(w - R, y); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillText(o.yfmt ? o.yfmt(v) : o.logy ? `10${sup(Math.round(lg(v)))}` : +v.toFixed(3), L - 5, y); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (const v of niceTicks(x0, x1, Math.max(3, Math.floor((w - L) / 80)))) ctx.fillText(o.xfmt ? o.xfmt(v) : +v.toFixed(3), X(v), h - B + 5);
  ctx.strokeStyle = soft; ctx.beginPath(); ctx.moveTo(L, T); ctx.lineTo(L, h - B); ctx.lineTo(w - R, h - B); ctx.stroke();
  if (o.xlabel) { ctx.textAlign = 'right'; ctx.fillText(o.xlabel, w - R, h - 13); }
  if (o.ylabel) { ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(o.ylabel, Math.max(4, L - 40), T - 6); }
  ctx.save(); ctx.beginPath(); ctx.rect(L, T - 2, w - L - R, h - T - B + 4); ctx.clip();
  for (const b of o.bands || []) { ctx.globalAlpha = b.alpha ?? 0.15; ctx.fillStyle = b.color; const y = b.y ? Y(b.y[1]) : T, yy = b.y ? Y(b.y[0]) : h - B; ctx.fillRect(X(b.a), y, Math.max(1, X(b.b) - X(b.a)), yy - y); }
  ctx.globalAlpha = 1;
  for (const l of o.hlines || []) { ctx.strokeStyle = l.color || soft; ctx.setLineDash(l.dash || [4, 3]); ctx.beginPath(); ctx.moveTo(L, Y(l.y)); ctx.lineTo(w - R, Y(l.y)); ctx.stroke(); ctx.setLineDash([]); if (l.label) { ctx.fillStyle = l.color || soft; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText(l.label, w - R - 2, Y(l.y) - 2); } }
  for (const l of o.lines || []) line(ctx, l, X, Y, x0, x1);
  for (const v of o.vlines || []) { ctx.strokeStyle = v.color || ink; ctx.globalAlpha = v.alpha ?? 0.8; ctx.setLineDash(v.dash || []); ctx.beginPath(); ctx.moveTo(X(v.x), T); ctx.lineTo(X(v.x), h - B); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
  for (const d of o.dots || []) { ctx.fillStyle = d.color || ink; ctx.beginPath(); ctx.arc(X(d.x), Y(d.y), d.r || 3, 0, 2 * Math.PI); ctx.fill(); }
  if (o.draw) o.draw(ctx, X, Y);
  ctx.restore();
  if (o.sel) { ctx.fillStyle = css('--accent'); ctx.globalAlpha = 0.1; ctx.fillRect(X(o.sel[0]), T, X(o.sel[1]) - X(o.sel[0]), h - T - B); ctx.globalAlpha = 0.7; ctx.fillRect(X(o.sel[0]) - 1, T, 2, h - T - B); ctx.fillRect(X(o.sel[1]) - 1, T, 2, h - T - B); ctx.globalAlpha = 1; }
  return { ctx, X, Y, L, R, T, B, w, h };
}
const sup = n => String(n).replace(/-/g, '⁻').replace(/\d/g, c => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c]);
/* Draw a line; when there are more points than pixels, draw each pixel column's min–max range. */
function line(ctx, l, X, Y, x0, x1) {
  const y = l.y, n = y.length, xs = l.x || (i => l.t0 + i / l.fs);
  ctx.strokeStyle = l.color; ctx.lineWidth = l.w || 1.4; ctx.globalAlpha = l.alpha ?? 1; ctx.setLineDash(l.dash || []);
  ctx.beginPath();
  let started = false, col = null, mn = 0, mx = 0;
  const flush = () => { if (col === null) return; const a = Y(mn), b = Y(mx); if (!started) { ctx.moveTo(col, a); started = true; } else ctx.lineTo(col, a); if (b !== a) ctx.lineTo(col, b); };
  for (let i = 0; i < n; i++) {
    const xv = typeof xs === 'function' ? xs(i) : xs[i];
    if (xv < x0 - 1e-9 || xv > x1 + 1e-9 || !isFinite(y[i])) continue;
    const px = Math.round(X(xv));
    if (px !== col) { flush(); col = px; mn = mx = y[i]; } else { mn = Math.min(mn, y[i]); mx = Math.max(mx, y[i]); }
  }
  flush(); ctx.stroke(); ctx.globalAlpha = 1; ctx.setLineDash([]);
}

/* ——— Loading data ——— */
function load(rec, name, placement, truth = null) {
  S.rec = rec; S.name = name; S.truth = truth; S.sel = null; S.bout = null;
  if (placement) { S.placement = placement; $('#mv-place').value = placement; }
  reanalyze();
}
function reanalyze() {
  try {
    const t0 = performance.now(), d = prepare(S.rec, { placement: S.placement });
    S.A = analyze(d); S.A.ms = performance.now() - t0;
  } catch (e) { status(e.message, 'bad'); return; }
  for (const id of ['#step-overview', '#step-gait', '#step-freq', '#step-posture', '#step-events']) $(id).hidden = false;
  fillBoutSelect(); drawAll();
  status(`Analyzed ${S.name}: ${fmtTime(S.A.dur)} in ${Math.round(S.A.ms)} ms.`);
}
function status(msg, kind) { const el = $('#mv-status'); el.textContent = msg; el.dataset.kind = kind || ''; }

/* ——— Recording from the phone's sensors ——— */
const R = { on: false, rec: null, handler: null, timer: null, raf: null, lock: null, start: 0, hidden: 0, nulls: 0 };
const canRecord = () => typeof window.DeviceMotionEvent !== 'undefined' && window.isSecureContext;
const isPhone = () => matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
async function startRecording() {
  if (!canRecord()) { status('This browser does not give web pages access to motion sensors. Open this page on a phone, or try an example below.', 'bad'); return; }
  try {
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      const p = await DeviceMotionEvent.requestPermission();
      if (p !== 'granted') { status(isPhone() ? 'Motion access was not allowed, so nothing can be recorded. You can allow it the next time you press Start.' : 'This computer has no motion sensors to record. Open this page on a phone, or try an example below.', 'bad'); return; }
    }
  } catch (e) { status('Could not ask for motion access: ' + e.message, 'bad'); return; }
  const proto = PROTOCOLS[$('#mv-proto').value], dur = +$('#mv-dur').value;
  $('#mv-start').disabled = true; $('#mv-stop').disabled = false; $('#mv-live').hidden = false;
  for (let k = 3; k > 0; k--) { $('#mv-count').textContent = `Starting in ${k}…`; await new Promise(r => setTimeout(r, 1000)); if (!$('#mv-start').disabled) return; }
  if (navigator.vibrate) navigator.vibrate(150);
  try { if (navigator.wakeLock) R.lock = await navigator.wakeLock.request('screen'); } catch (e) { R.lock = null; }
  Object.assign(R, { on: true, rec: { t: [], ax: [], ay: [], az: [], gx: [], gy: [], gz: [] }, start: performance.now(), hidden: 0, nulls: 0 });
  R.handler = e => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null) { R.nulls++; return; }
    const rr = e.rotationRate || {}, t = (e.timeStamp || performance.now()) / 1000;
    if (R.rec.t.length && t <= R.rec.t[R.rec.t.length - 1]) return;
    R.rec.t.push(t); R.rec.ax.push(a.x); R.rec.ay.push(a.y); R.rec.az.push(a.z);
    R.rec.gx.push(rr.beta ?? 0); R.rec.gy.push(rr.gamma ?? 0); R.rec.gz.push(rr.alpha ?? 0);
  };
  window.addEventListener('devicemotion', R.handler);
  setTimeout(() => { if (R.on && R.rec.t.length < 5) { stopRecording(true); status('No motion data arrived. A computer has no motion sensors, so open this page on a phone. On a phone, check that this browser may use motion sensors.', 'bad'); } }, 1600);
  R.timer = dur ? setTimeout(() => stopRecording(), dur * 1000) : null;
  const live = () => { if (!R.on) return; drawLive(proto); R.raf = requestAnimationFrame(live); };
  live();
}
function stopRecording(silent) {
  if (!R.on) { $('#mv-start').disabled = false; $('#mv-stop').disabled = true; $('#mv-count').textContent = ''; return; }
  R.on = false; window.removeEventListener('devicemotion', R.handler); clearTimeout(R.timer); cancelAnimationFrame(R.raf);
  if (R.lock) { R.lock.release().catch(() => {}); R.lock = null; }
  if (navigator.vibrate) navigator.vibrate([100, 80, 100]);
  $('#mv-start').disabled = false; $('#mv-stop').disabled = true; $('#mv-count').textContent = '';
  if (silent) return;
  const rec = R.rec, t0 = rec.t[0];
  if (rec.t.length < 50) { status('The recording is too short to analyze. Record for at least a few seconds.', 'bad'); return; }
  rec.t = rec.t.map(v => v - t0);
  if (rec.gx.every(v => v === 0)) { delete rec.gx; delete rec.gy; delete rec.gz; }
  setPressed(null);
  load(rec, 'your recording', null);
  $('#mv-download').disabled = false;
  if (R.hidden) status(`Analyzed your recording. The screen was off or the page hidden ${R.hidden} time${R.hidden > 1 ? 's' : ''}: phones pause the sensors then, so those stretches are marked “No data”.`);
}
function drawLive() {
  const rec = R.rec, n = rec.t.length, el = (performance.now() - R.start) / 1000;
  const k0 = Math.max(0, n - 400), t1 = n ? rec.t[n - 1] : 0, x0 = t1 - 6;
  const mag = []; for (let i = k0; i < n; i++) mag.push(Math.hypot(rec.ax[i], rec.ay[i], rec.az[i]) / G);
  const tt = rec.t.slice(k0);
  const rate = n > 20 ? (n - 1 - Math.max(0, n - 61)) / (rec.t[n - 1] - rec.t[Math.max(0, n - 61)]) : 0;
  chart($('#mv-live-cv'), 150, { x: [x0, t1 || 1], y: [0, Math.max(2, ...mag, 1.2)], lines: [{ x: tt, y: mag, color: css('--accent'), w: 1.6 }], hlines: [{ y: 1, label: '1 g: gravity alone' }], xfmt: v => fmt(v - rec.t[0], 0), xlabel: 's', ylabel: 'total acceleration |a| (g)' });
  $('#mv-count').textContent = `Recording: ${fmt(el, 0)} s · ${Math.round(rate)} samples per second${$('#mv-dur').value !== '0' ? ` · stops at ${$('#mv-dur').value} s` : ''}`;
}
document.addEventListener('visibilitychange', () => { if (R.on && document.hidden) R.hidden++; });

/* ——— Drawing the results ——— */
function selRange() { const A = S.A; return S.sel ? S.sel : [0, A.dur]; }
function drawAll() { drawOverview(); drawSummary(); drawGait(); drawFreq(); drawPosture(); drawEvents(); }

function drawOverview() {
  const A = S.A, [t0, t1] = [0, A.dur], view = $('#mv-view').value, cv = $('#mv-over');
  let lines, y, ylabel;
  if (view === 'axes') {
    lines = [['ax', '#b5562f', 'x'], ['ay', '#2f8f9d', 'y'], ['az', '#8f83c4', 'z']].map(([k, c]) => ({ y: A[k], fs: A.fs, t0: 0, color: c, w: 1.1 }));
    const lo = Math.min(...['ax', 'ay', 'az'].map(k => Math.min(...A[k]))), hi = Math.max(...['ax', 'ay', 'az'].map(k => Math.max(...A[k])));
    y = [Math.min(-1.2, lo), Math.max(1.2, hi)]; ylabel = 'acceleration along the phone’s x, y, z axes (g)';
  } else if (view === 'body') {
    lines = [{ y: A.vert, fs: A.fs, t0: 0, color: css('--accent'), w: 1.1 }, { y: A.horiz, fs: A.fs, t0: 0, color: '#2f8f9d', w: 1, alpha: 0.8 }];
    const hi = Math.max(0.5, ...A.vert.map(Math.abs)); y = [-Math.min(hi, 3), Math.min(hi, 3)]; ylabel = 'body acceleration: vertical and horizontal (g)';
  } else {
    lines = [{ y: A.mag, fs: A.fs, t0: 0, color: css('--ink'), w: 1.1 }];
    y = [0, Math.min(8, Math.max(2, ...A.mag) * 1.05)]; ylabel = 'total acceleration |a| (g)';
  }
  const ev = [...A.events.map(e => ({ t: e.t, c: CLASS_COLORS.jump, s: e.type === 'jump' ? 'J' : 'D' })), ...A.impacts.map(e => ({ t: e.t, c: CLASS_COLORS.jump, s: '!' })), ...A.turns.map(e => ({ t: (e.t + e.t1) / 2, c: '#2f8f9d', s: '↻' }))];
  const P = chart(cv, 260, {
    x: [t0, t1], y, top: 22, lines, sel: S.sel, xlabel: 'time (s)', ylabel,
    hlines: view === 'mag' ? [{ y: 1, label: '1 g' }] : view === 'axes' ? [{ y: 0 }] : [{ y: 0 }],
    bands: A.gaps.map(([a, b]) => ({ a, b, color: CLASS_COLORS.nodata, alpha: 0.5 })),
  });
  const { ctx, X } = P;
  for (const e of A.epochs) { ctx.fillStyle = CLASS_COLORS[e.cls]; ctx.fillRect(X(e.t), 4, Math.max(1, X(e.t + 1) - X(e.t)) + 0.5, 12); }
  ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (const e of ev) { ctx.fillStyle = e.c; ctx.fillText(e.s, X(e.t), 18); }
  const used = Object.keys(CLASSES).filter(k => A.time[k]);
  $('#mv-legend').innerHTML = used.map(k => `<span><i style="background:${CLASS_COLORS[k]}"></i>${CLASSES[k]}</span>`).join('') +
    [['J', 'jump'], ['D', 'drop or fall'], ['!', 'hard impact'], ['↻', 'turn']].filter(([s]) => ev.some(e => e.s === s)).map(([s, t]) => `<span><b>${s}</b> ${t}</span>`).join('');
  const [a, b] = selRange();
  $('#mv-sel-info').textContent = S.sel ? `Selected ${fmt(a, 1)}–${fmt(b, 1)} s (${fmtTime(b - a)}). Steps 3–6 use this selection; tap or click the chart without dragging to clear it.` : 'Steps 3–6 use the whole recording. Drag across the chart to analyze part of it.';
}
function fillBoutSelect() {
  const A = S.A, sel = $('#mv-pick');
  const opts = [['all', 'Whole recording']].concat(A.bouts.map((b, i) => [`b${i}`, `${b.cls === 'running' ? 'Running' : 'Walking'} bout ${i + 1}: ${b.t0}–${b.t1} s, ${b.steps.length} steps`]));
  if (A.sts) opts.push(['sts', `Five sit-to-stands: ${fmt(A.sts.t, 1)}–${fmt(A.sts.t1, 1)} s`]);
  sel.innerHTML = opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
}
function pick(v) {
  const A = S.A;
  if (v === 'all') { S.sel = null; S.bout = null; }
  else if (v === 'sts') { S.sel = [Math.max(0, A.sts.t - 1), Math.min(A.dur, A.sts.t1 + 1)]; S.bout = null; }
  else { const b = A.bouts[+v.slice(1)]; S.sel = [b.t0, b.t1]; S.bout = b; }
  drawAll();
}

function drawSummary() {
  const A = S.A, I = intensity(A), rows = [];
  const act = Object.keys(CLASSES).filter(k => A.time[k]).map(k => `${CLASSES[k]} ${fmtTime(A.time[k])}`).join(' · ');
  rows.push(['Recording', `${fmtTime(A.dur)} at about ${Math.round(A.native)} samples per second (resampled to ${A.fs}); timing jitter ${fmt(A.jitter, 1)} ms; ${A.gyro ? 'accelerometer and gyroscope' : 'accelerometer only (no rotation data)'}; units in file: ${A.unitName}.`]);
  if (A.gaps.length) rows.push(['Gaps', `${A.gaps.length} pause${A.gaps.length > 1 ? 's' : ''} in the data, ${fmtTime(A.gaps.reduce((s, [a, b]) => s + b - a, 0))} in all (shown as No data).`]);
  rows.push(['Calibration', A.stillN >= 3 ? `When still, the sensor read ${fmt(A.stillMed, 3)} g instead of 1 g; all values were scaled by ${fmt(A.calib, 3)} to correct this.` : 'There was too little stillness (under 3 s) to check the sensor’s scale; values are used as recorded.']);
  rows.push(['Activity', act]);
  const walk = A.bouts.filter(b => b.cls === 'walking'), run = A.bouts.filter(b => b.cls === 'running');
  rows.push(['Steps', A.steps.length ? `${A.steps.length} steps in ${A.bouts.length} bout${A.bouts.length > 1 ? 's' : ''}` + (walk.length ? `; walking cadence ${fmt(median(walk.map(b => b.cadence)), 0)} steps/min` : '') + (run.length ? `; running cadence ${fmt(median(run.map(b => b.cadence)), 0)} steps/min` : '') : 'No walking or running found (it needs at least 3 seconds of steady steps).']);
  rows.push(['Intensity', `Mean ENMO ${fmt(I.mean, 1)} mg. Moderate-to-vigorous (≥ ${I.th.mvpa} mg over 5 s): ${fmtTime(I.mvpa)}; vigorous (≥ ${I.th.vig} mg): ${fmtTime(I.vig)}. Thresholds for ${I.th.src}-worn monitors.`]);
  const extra = [];
  if (A.events.length) extra.push(`${A.events.filter(e => e.type === 'jump').length} jump(s), ${A.events.filter(e => e.type === 'drop').length} drop(s) or fall(s)`);
  if (A.impacts.length) extra.push(`${A.impacts.length} hard impact(s) over 3 g`);
  if (A.turns.length) extra.push(`${A.turns.length} turn(s) of 45° or more`);
  if (A.stands.length) extra.push(`${A.stands.length} stand-up(s), ${A.sits.length} sit-down(s)`);
  rows.push(['Events', extra.length ? extra.join('; ') + '.' : 'None found.']);
  rows.push(['Peak', `Largest total acceleration ${fmt(Math.max(...A.mag), 2)} g.`]);
  if (S.truth) rows.push(['Simulated truth', truthText(S.truth)]);
  $('#mv-summary').innerHTML = rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('');
}
function truthText(t) {
  const p = [];
  if (t.steps) p.push(`${t.steps} steps`); if (t.cadence) p.push(`${t.cadence} steps/min`); if (t.turns) p.push(`turn of ${t.turns.join(', ')}°`);
  if (t.stands) p.push(`${t.stands} stand-ups in about ${fmt(t.time, 1)} s`); if (t.flights) p.push(`flight times ${t.flights.map(f => fmt(f, 2)).join(', ')} s (heights ${t.heights.map(h => fmt(100 * h, 0)).join(', ')} cm)`);
  if (t.freqs) p.push(`tremor at ${t.freqs.join(' Hz, then ')} Hz`); if (t.flight) p.push(`free fall for ${t.flight} s`);
  return `This example was simulated with ${p.join('; ')}. Compare with what the analysis found.`;
}

function currentBout() {
  const A = S.A, [a, b] = selRange();
  if (S.bout) return S.bout;
  const over = A.bouts.map(B => ({ B, o: Math.min(b, B.t1) - Math.max(a, B.t0) })).filter(x => x.o > 0).sort((p, q) => q.o - p.o);
  return over.length ? over[0].B : null;
}
function drawGait() {
  const A = S.A, B = currentBout(), box = $('#mv-gait-body');
  if (!B) { box.hidden = true; $('#mv-gait-msg').textContent = A.bouts.length ? 'The selected part has no walking or running. Choose a bout in step 2.' : 'No walking or running was found. Record a walk of at least 10 seconds, or try the “Walk and turn” example.'; return; }
  box.hidden = false;
  $('#mv-gait-msg').textContent = `${B.cls === 'running' ? 'Running' : 'Walking'} bout from ${B.t0} to ${B.t1} s.` + (B.fromStrides ? ' The phone swayed once per stride here, so every other step was filled in halfway between detected strides.' : '');
  const a = B.t0, b = B.t1, i0 = Math.floor(a * A.fs), i1 = Math.ceil(b * A.fs), seg = A.vbp.subarray(i0, i1);
  const hi = Math.max(0.1, ...Array.from(seg, Math.abs)) * 1.1;
  chart($('#mv-steps'), 200, { x: [a, b], y: [-hi, hi], lines: [{ y: seg, fs: A.fs, t0: i0 / A.fs, color: css('--ink'), w: 1.2 }], hlines: [{ y: 0 }],
    draw: (ctx, X, Y) => { ctx.fillStyle = css('--accent'); for (const t of B.steps) { const i = Math.round(t * A.fs); ctx.beginPath(); ctx.arc(X(t), Y(A.vbp[i]), 3.2, 0, 2 * Math.PI); ctx.fill(); } },
    xlabel: 'time (s)', ylabel: 'vertical acceleration, 0.6–3.5 Hz (g); dots: detected steps' });
  const iv = B.intervals.filter(([, v]) => v < 2 * B.stepTime);
  const ivs = iv.map(x => x[1] * 1000), lo = Math.min(...ivs, 1000 * B.stepTime * 0.8), up = Math.max(...ivs, 1000 * B.stepTime * 1.2);
  chart($('#mv-intervals'), 200, { x: [a, b], y: [lo * 0.95, up * 1.05], lines: [{ x: iv.map(x => x[0]), y: ivs, color: css('--accent'), w: 1.2 }], dots: iv.map(([t, v]) => ({ x: t, y: v * 1000, color: css('--accent'), r: 2.5 })),
    hlines: [{ y: 1000 * B.stepTime, label: `mean ${fmt(1000 * B.stepTime, 0)} ms` }], xlabel: 'time (s)', ylabel: 'step time (ms)' });
  const ac = B.ac, lagMax = ac.length - 1;
  chart($('#mv-ac'), 200, { x: [0, lagMax / A.fs], y: [-1, 1.2], lines: [{ y: ac, fs: A.fs, t0: 0, color: css('--ink'), w: 1.4 }], hlines: [{ y: 0 }],
    dots: [[B.stepLag, B.ad1], [2 * B.stepLag, B.ad2]].filter(([, r]) => isFinite(r)).map(([x, y]) => ({ x, y, color: css('--accent'), r: 4 })),
    draw: (ctx, X, Y) => { ctx.fillStyle = css('--accent'); ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'center'; if (isFinite(B.ad1)) ctx.fillText('1 step', X(B.stepLag), Y(B.ad1) - 10); if (isFinite(B.ad2)) ctx.fillText('1 stride', X(2 * B.stepLag), Y(B.ad2) - 10); },
    xlabel: 'lag (s)', ylabel: 'autocorrelation of vertical acceleration' });
  const h = +$('#mv-height').value, stepLen = h > 0 && B.cls === 'walking' ? 0.415 * h / 100 : null;
  const rows = [
    ['Steps', `${B.steps.length} in ${fmtTime(B.t1 - B.t0)}`],
    ['Cadence', `${fmt(B.cadence, 0)} steps per minute (${fmt(B.cadence / 60, 2)} Hz)`],
    ['Step time', `${fmt(1000 * B.stepTime, 0)} ± ${fmt(1000 * B.stepSD, 0)} ms (mean ± SD, leaving out the first and last two steps)`],
    ['Step-time variability', `${fmt(B.cv, 1)}% (coefficient of variation). Healthy adults walking steadily are often around 2–4%; at ${A.fs} samples per second, timing alone adds about 0.5–1%.`],
    ['Step regularity', `${fmt(B.ad1, 2)} (autocorrelation at one step; 1 = every step identical)`],
    ['Stride regularity', `${fmt(B.ad2, 2)} (at one stride, i.e. two steps)`],
    ['Symmetry', isFinite(B.sym) ? `${fmt(B.sym, 2)} (step ÷ stride regularity; near 1 when left and right steps look alike)` : '—'],
    ['Smoothness', `jerk ${fmt(B.jerk, 1)} g/s (RMS rate of change of acceleration; lower is smoother)`],
  ];
  if (stepLen) rows.push(['Estimated speed', `about ${fmt(stepLen * B.cadence / 60, 2)} m/s, assuming a step length of 0.415 × height = ${fmt(stepLen, 2)} m. A rough guide: step length varies a lot from person to person.`]);
  $('#mv-gait-table').innerHTML = rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('');
}

function drawFreq() {
  const A = S.A, [a, b] = selRange(), sg = segment(A, a, b);
  if (sg.psd.f.length < 4) { $('#mv-freq-table').innerHTML = '<tr><td>The selection is too short for a spectrum (it needs about 1 second).</td></tr>'; return; }
  const fmax = Math.min(20, A.fs / 2), f = sg.psd.f, p = sg.psd.p, keep = f.map((v, k) => k).filter(k => f[k] > 0 && f[k] <= fmax);
  const ps = keep.map(k => p[k]), hi = Math.max(...ps) * 3, lo = Math.max(hi * 1e-6, Math.min(...ps) * 0.5);
  chart($('#mv-psd'), 230, { x: [0, fmax], y: [lo, hi], logy: true, lines: [{ x: keep.map(k => f[k]), y: ps, color: css('--ink'), w: 1.5 }],
    bands: [{ a: 0.4, b: 3.5, color: '#2f8f9d', alpha: 0.12 }, { a: 3.5, b: 12, color: css('--accent'), alpha: 0.1 }],
    vlines: isFinite(sg.tremorFreq) ? [{ x: sg.tremorFreq, color: css('--accent'), dash: [3, 3], alpha: 0.7 }] : [],
    draw: (ctx, X, Y) => { ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = '#2f8f9d'; ctx.fillText('movement', X(1.95), Y(hi) + 4); ctx.fillStyle = css('--accent'); ctx.fillText('tremor band', X(7.75), Y(hi) + 4); },
    xlabel: 'frequency (Hz)', ylabel: 'power (g²/Hz), all three axes' });
  /* Spectrogram of the whole recording, with the selection marked. */
  const sp = spectrogram([A.bx, A.by, A.bz], A.fs, 20), cv = $('#mv-spec');
  const allDb = sp.cols.flatMap(c => c.db), top = Math.max(...allDb), floor = top - 50;
  chart(cv, 220, { x: [0, A.dur], y: [0, sp.fmax], sel: S.sel, xlabel: 'time (s)', ylabel: 'frequency (Hz)',
    draw: (ctx, X, Y) => {
      const K = sp.cols[0].db.length;
      for (let c = 0; c < sp.cols.length; c++) {
        const t = sp.cols[c].t, x = X(t - 0.125), wpx = X(t + 0.125) - x + 0.6;
        for (let k = 0; k < K; k++) {
          const v = Math.max(0, Math.min(1, (sp.cols[c].db[k] - floor) / (top - floor)));
          ctx.fillStyle = heat(v); const y = Y((k + 0.5) * sp.df), yh = Y((k - 0.5) * sp.df) - y + 0.6;
          ctx.fillRect(x, y, wpx, yh);
        }
      }
    } });
  const share = 100 * sg.tremorShare, rows = [
    ['Part analyzed', `${fmt(sg.t0, 1)}–${fmt(sg.t1, 1)} s (${fmtTime(sg.dur)})`],
    ['Strongest rhythm', `${fmt(sg.domFreq, 2)} Hz (${fmt(60 * sg.domFreq, 0)} per minute)` + rhythmNote(sg)],
    ['Tremor band, 3.5–12 Hz', `peak at ${fmt(sg.tremorFreq, 1)} Hz; RMS ${fmt(1000 * sg.tremorRMS, 1)} mg, about ${fmt(sg.tremorDisp, 2)} mm of back-and-forth motion at that frequency; ${fmt(share, 0)}% of the movement power from 0.4 to 20 Hz`],
    ['Reading it', tremorNote(sg)],
    ['Overall', `variability of |a| ${fmt(1000 * sg.sdMag, 0)} mg (SD); mean ENMO ${fmt(sg.enmo, 1)} mg; peak ${fmt(sg.peak, 2)} g; jerk ${fmt(sg.jerk, 1)} g/s`],
  ];
  $('#mv-freq-table').innerHTML = rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('');
}
function rhythmNote(sg) {
  const B = currentBout();
  if (B && sg.steps > 5) {
    const r = sg.domFreq / (B.cadence / 60);
    if (Math.abs(r - 0.5) < 0.08) return ': half the step rate, so once per stride. The body sways to one side and back over two steps.';
    if (Math.abs(r - 1) < 0.08) return ': the step rate.';
    if (Math.abs(r - 2) < 0.15) return ': twice the step rate, a harmonic of the steps.';
  }
  if (sg.domFreq >= 3.5 && sg.domFreq <= 12) return ': in the tremor band.';
  if (sg.domFreq < 1) return ': slow sway or changes of posture.';
  return '.';
}
function tremorNote(sg) {
  if (sg.sdMag > 0.1) return 'There is a lot of larger movement here, so the tremor band mostly holds the sharp edges of steps or impacts, not tremor. Select a still stretch to look for tremor.';
  if (sg.tremorRMS * 1000 < 3) return 'Almost no shaking: either the phone was resting on something, or the hand was very steady.';
  if (sg.tremorShare > 0.5 && sg.tremorRMS * 1000 > 20) return `A strong rhythmic shake near ${fmt(sg.tremorFreq, 1)} Hz. Voluntary shaking, a bumpy ride, or a tremor can all look like this; this tool cannot tell them apart and is not a medical test.`;
  return `A small shake near ${fmt(sg.tremorFreq, 1)} Hz. Everyone has a faint physiological tremor, usually around 8–12 Hz when holding a light object out in front; it grows with fatigue, caffeine, and stress.`;
}
const HEAT = [[24, 15, 40], [80, 30, 110], [160, 50, 100], [220, 90, 60], [250, 170, 50], [252, 240, 160]];
function heat(v) { const t = v * (HEAT.length - 1), i = Math.min(HEAT.length - 2, Math.floor(t)), f = t - i, a = HEAT[i], b = HEAT[i + 1]; return `rgb(${a.map((x, k) => Math.round(x + f * (b[k] - x))).join(',')})`; }

function drawPosture() {
  const A = S.A;
  chart($('#mv-tilt'), 200, { x: [0, A.dur], y: [0, 90], sel: S.sel, lines: [{ y: A.tiltY, fs: A.fs, t0: 0, color: css('--accent'), w: 1.4 }, { y: A.tiltZ, fs: A.fs, t0: 0, color: '#2f8f9d', w: 1.2, dash: [5, 3] }],
    hlines: S.placement === 'pocket' ? [{ y: 30, label: 'upright' }, { y: 60, label: 'level' }] : [],
    bands: [...A.stands.map(s => ({ a: s.t, b: s.t1, color: CLASS_COLORS.transfer, alpha: 0.25 })), ...A.sits.map(s => ({ a: s.t, b: s.t1, color: CLASS_COLORS.sitting, alpha: 0.25 }))],
    yfmt: v => v + '°', xlabel: 'time (s)', ylabel: 'angle from vertical (°)' });
  if (A.yaw) {
    const hi = Math.max(60, ...Array.from(A.yaw, Math.abs)) * 1.05;
    chart($('#mv-yaw'), 200, { x: [0, A.dur], y: [-hi, hi], sel: S.sel, lines: [{ y: A.yaw, fs: A.fs, t0: 0, color: css('--ink'), w: 1.2 }], hlines: [{ y: 0 }],
      bands: A.turns.map(t => ({ a: t.t, b: t.t1, color: '#2f8f9d', alpha: 0.2 })),
      draw: (ctx, X, Y) => { ctx.fillStyle = '#2f8f9d'; ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center'; for (const t of A.turns) ctx.fillText(`${Math.round(t.angle)}°`, X((t.t + t.t1) / 2), Y(t.sign * hi * 0.8)); },
      xlabel: 'time (s)', ylabel: 'turning speed about the vertical (°/s)' });
    $('#mv-yaw-fig').hidden = false;
  } else $('#mv-yaw-fig').hidden = true;
  const rows = [];
  if (S.placement === 'pocket') {
    rows.push(['Sitting and standing', A.stands.length || A.sits.length ? `${A.stands.length} stand-up${A.stands.length === 1 ? '' : 's'} (${A.stands.map(s => fmt(s.t1 - s.t, 1) + ' s').join(', ')}) and ${A.sits.length} sit-down${A.sits.length === 1 ? '' : 's'}.` : 'No changes between sitting and standing found.']);
    rows.push(['Five sit-to-stands', A.sts ? `${fmt(A.sts.time, 1)} s from starting to rise to the fifth time upright. Reference values for older adults: about 11 s (aged 60–69), 13 s (70–79), and 15 s (80–89); Bohannon (2006).` : A.stands.length ? `${A.stands.length} stand-up(s); the test needs five within a minute.` : 'Not done in this recording.']);
  } else rows.push(['Sitting and standing', 'Only measured with the phone in a front trouser pocket, where its angle follows the thigh.']);
  rows.push(['Turns', !A.yaw ? 'No gyroscope data, so turns cannot be measured.' : A.turns.length ? A.turns.map(t => `${Math.round(t.angle)}° at ${fmt(t.t, 1)} s, over ${fmt(t.dur, 1)} s (peak ${Math.round(t.peak)}°/s)`).join('; ') : 'No turns of 45° or more.']);
  $('#mv-posture-table').innerHTML = rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('');
}

function drawEvents() {
  const A = S.A, list = [...A.events].sort((p, q) => p.t - q.t);
  const box = $('#mv-events-body');
  if (!list.length && !A.impacts.length) { box.hidden = true; $('#mv-events-table').innerHTML = ''; $('#mv-events-msg').textContent = 'No jumps, drops, or hard impacts in this recording. Try the jumps protocol, or the “Three jumps” example.'; return; }
  box.hidden = false; $('#mv-events-msg').textContent = '';
  const e = list.find(x => x.t >= selRange()[0]) || list[0];
  if (e) {
    const a = Math.max(0, e.t - 1), b = Math.min(A.dur, e.t1 + 1.2), i0 = Math.floor(a * A.fs), i1 = Math.ceil(b * A.fs);
    chart($('#mv-event-cv'), 220, { x: [a, b], y: [0, Math.max(2.5, ...A.mag.subarray(i0, i1)) * 1.05], lines: [{ y: A.mag.subarray(i0, i1), fs: A.fs, t0: i0 / A.fs, color: css('--ink'), w: 1.6 }],
      bands: [{ a: e.t, b: e.t + e.flight, color: css('--accent'), alpha: 0.18 }], hlines: [{ y: 1, label: '1 g: standing still' }, { y: 0.5, dash: [2, 3] }],
      draw: (ctx, X, Y) => { ctx.fillStyle = css('--accent'); ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`${e.type === 'jump' ? 'flight' : 'free fall'} ${fmt(1000 * e.flight, 0)} ms`, X(e.t + e.flight / 2), Y(0.25)); },
      xlabel: 'time (s)', ylabel: 'total acceleration |a| (g)' });
    $('#mv-event-cap').textContent = `The ${e.type === 'jump' ? 'jump' : 'drop'} at ${fmt(e.t, 1)} s. In the air, the phone is in free fall and reads close to 0 g (shaded); the landing is the sharp peak.` + (e.type === 'jump' ? ' Before take-off, the dip and push of the legs show up as a fall below 1 g and a rise above it.' : '');
  }
  const rows = list.map(x => x.type === 'jump'
    ? [`Jump at ${fmt(x.t, 1)} s`, `flight ${fmt(1000 * x.flight, 0)} ms → jump height about ${fmt(100 * x.height, 0)} cm (h = g·t²/8); push-off ${fmt(x.push, 1)} g, landing ${fmt(x.peak, 1)} g`]
    : [`Drop or fall at ${fmt(x.t, 1)} s`, `free fall for ${fmt(1000 * x.flight, 0)} ms (about ${fmt(100 * x.height * 4, 0)} cm of fall), impact ${fmt(x.peak, 1)} g, then the phone lay ${fmt(x.turn, 0)}° differently from before`]);
  for (const x of A.impacts) rows.push([`Impact at ${fmt(x.t, 1)} s`, `${fmt(x.peak, 1)} g, outside running and jumps (a stamp, a knock, or setting the phone down hard)`]);
  $('#mv-events-table').innerHTML = rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('');
}

/* ——— Selection by dragging on the overview chart ——— */
function bindSelection() {
  const cv = $('#mv-over'); let down = null;
  const tAt = ev => { const r = cv.getBoundingClientRect(), L = 46, R = 10; return Math.max(0, Math.min(S.A.dur, (ev.clientX - r.left - L) / (r.width - L - R) * S.A.dur)); };
  cv.addEventListener('pointerdown', ev => { if (!S.A) return; down = { t: tAt(ev), x: ev.clientX }; cv.setPointerCapture(ev.pointerId); });
  cv.addEventListener('pointermove', ev => { if (!down) return; const t = tAt(ev); if (Math.abs(ev.clientX - down.x) > 4) { S.sel = [Math.min(down.t, t), Math.max(down.t, t)]; drawOverview(); } });
  cv.addEventListener('pointerup', ev => {
    if (!down) return;
    if (Math.abs(ev.clientX - down.x) <= 4 || !S.sel || S.sel[1] - S.sel[0] < 0.5) S.sel = null;
    down = null; S.bout = null; $('#mv-pick').value = 'all'; drawAll();
  });
}

/* ——— Setup ——— */
function setPressed(k) { document.querySelectorAll('#mv-examples button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === k))); }
function init() {
  const ex = $('#mv-examples');
  for (const [k, e] of Object.entries(EXAMPLES)) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: e.label });
    b.dataset.k = k; b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => { const m = e.make(); setPressed(k); $('#mv-about').textContent = e.about; load(m.rec, `the “${e.label}” example`, e.placement, m.truth); $('#mv-download').disabled = false; });
    ex.append(b);
  }
  const proto = $('#mv-proto');
  proto.innerHTML = Object.entries(PROTOCOLS).map(([k, p]) => `<option value="${k}">${p.label}</option>`).join('');
  const showProto = () => { const p = PROTOCOLS[proto.value]; $('#mv-proto-text').textContent = p.text; $('#mv-dur').value = String(p.dur); if (p.placement) { $('#mv-place').value = p.placement; S.placement = p.placement; } };
  proto.addEventListener('change', showProto); showProto(); proto.value = 'walk'; showProto();
  $('#mv-start').addEventListener('click', startRecording);
  $('#mv-stop').addEventListener('click', () => stopRecording());
  $('#mv-place').addEventListener('change', () => { S.placement = $('#mv-place').value; if (S.rec) reanalyze(); });
  $('#mv-view').addEventListener('change', drawOverview);
  $('#mv-pick').addEventListener('change', () => pick($('#mv-pick').value));
  $('#mv-height').addEventListener('input', () => { if (S.A) drawGait(); });
  $('#mv-file').addEventListener('change', async ev => {
    const f = ev.target.files[0]; if (!f) return;
    try { const rec = fromCSV(await f.text()); setPressed(null); $('#mv-about').textContent = ''; load(rec, f.name, null); $('#mv-download').disabled = false; }
    catch (e) { status(`Could not read ${f.name}: ${e.message}`, 'bad'); }
  });
  $('#mv-download').addEventListener('click', () => {
    if (!S.rec) return;
    const blob = new Blob([toCSV(S.rec)], { type: 'text/csv' }), a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `movement-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  bindSelection();
  const phone = canRecord() && isPhone();
  $('#mv-rec-note').textContent = phone ? 'Your phone’s motion sensors can be used here. Nothing is recorded until you press Start, and nothing leaves your phone.'
    : 'This device does not seem to be a phone. To record, open this page on a phone (the address is in your browser’s address bar). Meanwhile, try an example.';
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (S.A) drawAll(); }, 150); });
  $('#mv-examples button[data-k="walk"]').click();
  status('Loaded the “Walk and turn” example. Record your own, or try the others.');
}
init();
