/* Fixation-related potentials: the page. Math lives in frp-core.js. */
import { simulate, readEDF, parseTable, eegFromTable, eventsFromTable, preprocess, badSamples, makePredictors, epochAverage, fitTRF, electrodePos } from './frp-core.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const css = n => getComputedStyle(document.body).getPropertyValue(n).trim();
const fmt = (v, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '–');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const S = {
  src: 'sim', seed: 1,
  data: null,            // { eeg, events, truth|null, label }
  own: { eeg: null, ev: null, evName: '', eegName: '' },
  res: null,             // fit results
  view: { q: 0, c: 0, t: 100, base: true },
  stale: false,
};

/* ——— Data ——— */
function status(sel, msg, kind = '') { const el = $(sel); el.textContent = msg; el.dataset.kind = kind; }

async function runSim() {
  const opts = { minutes: +$('#fr-s-min').value, meanFix: +$('#fr-s-fix').value, noise: +$('#fr-s-noise').value, seed: S.seed };
  status('#fr-data-status', 'Simulating…'); await new Promise(r => setTimeout(r, 20));
  const sim = simulate(opts);
  setData({ eeg: sim.eeg, events: sim.events, truth: sim.truth, label: `Simulated free viewing (${opts.minutes} min, ${opts.meanFix} ms fixations, seed ${S.seed})` });
  status('#fr-data-status', `Simulated ${sim.events.length} fixations over ${opts.minutes} minute${opts.minutes > 1 ? 's' : ''} of 20-channel EEG.`);
  await estimate();
}

/* The bundled real recording (EEGEyeNet dots task, OpenNeuro ds007338) */
const REAL_LABEL = 'EEGEyeNet dots task, one participant (OpenNeuro ds007338)';
let realP = null;
function getReal() {
  realP ??= (async () => {
    const [eb, et] = await Promise.all(['data/eegeyenet-dots.edf', 'data/eegeyenet-dots_events.tsv'].map(async u => {
      const r = await fetch(u); if (!r.ok) throw new Error(`couldn’t download ${u} (${r.status})`); return u.endsWith('.edf') ? r.arrayBuffer() : r.text();
    }));
    const eeg = readEDF(eb), ev = eventsFromTable(parseTable(et));
    return { eeg, events: ev.events.map(e => ({ t: e.raw, type: e.type, cov: e.cov })) };
  })();
  realP.catch(() => { realP = null; });
  return realP;
}
async function runReal() {
  status('#fr-data-status', 'Downloading the recording (2 MB)…');
  try {
    const { eeg, events } = await getReal();
    if (S.src !== 'real') return;
    setData({ eeg, events, truth: null, label: REAL_LABEL });
    const k = t => events.filter(e => e.type === t).length;
    status('#fr-data-status', `Loaded ${eeg.chans.length} channels at ${fmt(eeg.fs)} Hz, ${k('dot')} dot onsets, ${k('saccade')} saccades, ${k('fixation')} fixations and ${k('blink')} blinks. All four are in the model below; saccade amplitude is an optional covariate.`);
    await estimate();
  } catch (e) { status('#fr-data-status', `Couldn’t load the recording: ${e.message}.`, 'bad'); }
}

function ownEvents() {
  const { eeg, ev } = S.own; if (!eeg || !ev) return null;
  const dur = eeg.data[0].length / eeg.fs, off = +$('#fr-offset').value || 0;
  let unit = $('#fr-unit').value;
  if (unit === 'auto') {
    unit = ev.unitGuess;
    const mx = Math.max(...ev.events.map(e => e.raw));
    if (unit === 's' && mx > dur * 1.5 && mx / 1000 <= dur * 1.1) unit = 'ms';
    if (unit === 'samples' && mx / eeg.fs > dur * 1.1) unit = mx / 1000 <= dur * 1.1 ? 'ms' : 's';
  }
  const k = unit === 'ms' ? 0.001 : unit === 'samples' ? 1 / eeg.fs : 1;
  return { events: ev.events.map(e => ({ t: e.raw * k + off, type: e.type, cov: e.cov })), unit };
}
function tryOwn() {
  const { eeg, ev } = S.own;
  if (!eeg || !ev) { status('#fr-data-status', eeg ? 'Now open the fixation events.' : ev ? 'Now open the EEG recording.' : ''); return; }
  const r = ownEvents(), dur = eeg.data[0].length / eeg.fs, inside = r.events.filter(e => e.t >= 0 && e.t < dur).length;
  if (!inside) { status('#fr-data-status', `None of the ${r.events.length} events fall inside the recording (0–${fmt(dur, 1)} s), reading onsets as ${r.unit === 's' ? 'seconds' : r.unit}. Check the units and offset.`, 'bad'); return; }
  setData({ eeg, events: r.events, truth: null, label: `${S.own.eegName} with ${S.own.evName}` });
  status('#fr-data-status', `Read ${eeg.chans.length} channels at ${fmt(eeg.fs)} Hz and ${r.events.length} events (onsets read as ${r.unit === 's' ? 'seconds' : r.unit}${inside < r.events.length ? `; ${r.events.length - inside} fall outside the recording and are ignored` : ''}). Set up the model, then estimate.`);
}

function setData(d) {
  S.data = d; S.res = null;
  $('#step-results').hidden = true;
  $('#fr-fit').disabled = false;
  buildPredUI();
  overview();
}

/* ——— Overview ——— */
function overview() {
  const { eeg, events, label } = S.data, fs = eeg.fs, n = eeg.data[0].length, dur = n / fs;
  const types = {}; events.forEach(e => { types[e.type] = (types[e.type] || 0) + 1; });
  const on = events.map(e => e.t).filter(t => t >= 0 && t < dur).sort((a, b) => a - b), gaps = [];
  for (let i = 1; i < on.length; i++) gaps.push((on[i] - on[i - 1]) * 1000);
  const sorted = [...gaps].sort((a, b) => a - b), med = sorted[sorted.length >> 1], to = +$('#fr-to').value || 800;
  const overlap = gaps.length ? (100 * gaps.filter(g => g < to).length) / gaps.length : 0;
  const pos = eeg.chans.filter(c => electrodePos(c)).length;
  const rows = [
    ['Recording', esc(label)],
    ['Channels', `${eeg.chans.length}${pos < eeg.chans.length ? ` (${pos} with known scalp positions)` : ''}: ${esc(eeg.chans.slice(0, 24).join(', '))}${eeg.chans.length > 24 ? '…' : ''}`],
    ['Sampling rate', `${fmt(fs)} Hz, ${fmt(dur / 60, 1)} minutes`],
    ['Events', Object.entries(types).map(([t, k]) => `${k} × ${esc(t)}`).join(', ')],
    ['Time between onsets', gaps.length ? `median ${fmt(med)} ms` : '–'],
    ['Overlap', gaps.length ? `${fmt(overlap)}% of events are followed by another within ${to} ms, the length of the response you’re estimating. Their responses overlap.` : '–'],
  ];
  $('#fr-summary').innerHTML = rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('');
  $('#fr-overview').hidden = false;
  S.gaps = gaps; S.on = on;
  drawStrip(); drawGaps();
}

function setup(cv, h) {
  const w = cv.clientWidth || 600, dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px';
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.font = '12px system-ui, sans-serif';
  ctx.fillStyle = css('--bg'); ctx.fillRect(0, 0, w, h);
  return { ctx, w, h };
}
const pickChans = chans => {
  const pref = ['Fz', 'Cz', 'Pz', 'Oz', 'O1', 'O2', 'Fp1', 'P3', 'P4'], low = chans.map(c => c.toLowerCase()), out = [];
  for (const p of pref) { const i = low.indexOf(p.toLowerCase()); if (i >= 0 && out.length < 6) out.push(i); }
  for (let i = 0; out.length < Math.min(6, chans.length); i++) if (!out.includes(i)) out.push(i);
  return out;
};
function drawStrip() {
  const { eeg } = S.data, fs = eeg.fs, n = eeg.data[0].length, small = innerWidth < 600;
  const win = small ? 3 : 6, t0 = Math.min(20, Math.max(0, n / fs - win)), s0 = Math.round(t0 * fs), s1 = Math.min(n, s0 + Math.round(win * fs));
  const ch = pickChans(eeg.chans), rowH = 34, { ctx, w, h } = setup($('#fr-strip'), ch.length * rowH + 30), L = 40, R = 8;
  const X = s => L + ((w - L - R) * (s - s0)) / (s1 - s0);
  ctx.strokeStyle = css('--accent'); ctx.globalAlpha = 0.55; ctx.lineWidth = 1;
  for (const t of S.on || []) { const s = t * fs; if (s < s0 || s > s1) continue; ctx.beginPath(); ctx.moveTo(X(s), 4); ctx.lineTo(X(s), h - 24); ctx.stroke(); }
  ctx.globalAlpha = 1;
  ch.forEach((c, k) => {
    const y = eeg.data[c], seg = []; for (let s = s0; s < s1; s++) seg.push(Number.isFinite(y[s]) ? y[s] : 0);
    // remove the straight-line trend so drifts don't push traces off their rows
    const m = seg.length, xm = (m - 1) / 2; let sy = 0, sxy = 0, sxx = 0; seg.forEach((v, i) => { sy += v; sxy += (i - xm) * v; sxx += (i - xm) ** 2; });
    const a = sy / m, b = sxy / (sxx || 1), d = seg.map((v, i) => v - a - b * (i - xm));
    const sc = [...d].map(Math.abs).sort((p, q) => p - q)[Math.floor(m * 0.95)] || 1, cy = 4 + rowH * (k + 0.5);
    ctx.strokeStyle = css('--ink'); ctx.lineWidth = 1; ctx.beginPath();
    d.forEach((v, i) => { const xx = X(s0 + i), yy = cy - (v / sc) * (rowH * 0.42); i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }); ctx.stroke();
    ctx.fillStyle = css('--ink-soft'); ctx.textAlign = 'right'; ctx.fillText(eeg.chans[c], L - 6, cy + 4);
  });
  ctx.textAlign = 'center'; ctx.fillStyle = css('--ink-soft');
  for (let s = 0; s <= win; s++) ctx.fillText(`${fmt(t0 + s)} s`, X(s0 + s * fs), h - 8);
}
function drawGaps() {
  const { ctx, w, h } = setup($('#fr-gaps'), 150), L = 34, R = 10, T = 12, B = 30, max = 1000, bins = 50, cnt = new Array(bins).fill(0);
  (S.gaps || []).forEach(g => { if (g < max) cnt[Math.floor((g / max) * bins)]++; });
  const cm = Math.max(1, ...cnt), X = v => L + ((w - L - R) * v) / max, to = +$('#fr-to').value || 800;
  ctx.fillStyle = css('--bg-soft'); ctx.fillRect(X(0), T, X(Math.min(to, max)) - X(0), h - T - B);
  ctx.fillStyle = css('--accent');
  cnt.forEach((c, i) => { const bh = ((h - T - B) * c) / cm; ctx.fillRect(X((i * max) / bins) + 0.5, h - B - bh, (w - L - R) / bins - 1, bh); });
  ctx.fillStyle = css('--ink-soft'); ctx.textAlign = 'center';
  for (let v = 0; v <= max; v += 200) ctx.fillText(`${v}`, X(v), h - B + 14);
  ctx.fillText('time to the next onset (ms)', L + (w - L) / 2, h - 3);
  $('#fr-gaps-cap').textContent = `Time from each onset to the next. The shaded part is the response window (up to ${to} ms): every onset that lands there adds its own response on top of the previous one’s.`;
}

/* ——— Predictor choices ——— */
function buildPredUI() {
  const { events, truth } = S.data, types = [...new Set(events.map(e => e.type))];
  const box = $('#fr-preds');
  box.innerHTML = types.map((t, i) => {
    const ev = events.filter(e => e.type === t), covs = [...new Set(ev.flatMap(e => Object.keys(e.cov || {})))].filter(c => {
      const v = ev.map(e => e.cov[c]).filter(Number.isFinite); return v.length > 2 && Math.max(...v) > Math.min(...v);
    });
    const use = types.length <= 4 || /fix/i.test(t) || i === 0;
    return `<div class="fr-pred" data-type="${esc(t)}"><label class="t"><input type="checkbox" data-use ${use ? 'checked' : ''}> ${esc(t)} <span class="fr-note">(${ev.length} events)</span></label>
      ${covs.length ? `<div class="covs"><span>Covariates:</span>${covs.map(c => `<label><input type="checkbox" data-cov="${esc(c)}" ${truth && c !== 'duration_ms' ? 'checked' : ''}> ${esc(c)}</label>`).join('')}</div>` : ''}</div>`;
  }).join('');
  box.querySelectorAll('input').forEach(el => el.addEventListener('change', markStale));
}
function spec() {
  const out = {};
  $$('#fr-preds .fr-pred').forEach(d => { out[d.dataset.type] = { use: $('[data-use]', d).checked, covs: $$('[data-cov]', d).filter(x => x.checked).map(x => x.dataset.cov) }; });
  return out;
}
function markStale() { if (S.res) { S.stale = true; status('#fr-fit-status', 'Settings changed. Estimate again to update the results.'); } }

/* ——— Fitting ——— */
async function estimate() {
  if (!S.data) return;
  const btn = $('#fr-fit'); btn.disabled = true;
  try {
    const D = S.data, { eeg, events, truth } = D;
    const from = +$('#fr-from').value, to = +$('#fr-to').value;
    if (!(to > from)) throw new Error('the window must end after it starts');
    status('#fr-fit-status', 'Cleaning the EEG…'); await new Promise(r => setTimeout(r, 20));
    const pp = preprocess(eeg, { hp: +$('#fr-hp').value, lp: +$('#fr-lp').value, fsOut: +$('#fr-rs').value || 100, reref: $('#fr-reref').checked });
    const bad = badSamples(pp, +$('#fr-rej').value), n = pp.data[0].length, fs = pp.fs;
    const lmin = Math.round((from / 1000) * fs), lmax = Math.round((to / 1000) * fs);
    const preds = makePredictors(events, fs, n, spec());
    if (!preds.length) throw new Error('choose at least one event type to model');
    const P = preds.length * (lmax - lmin + 1);
    if (P > 2500) throw new Error(`that is ${P} unknowns per channel, too many to fit here. Shorten the window, resample lower, or use fewer covariates`);
    const lam = $('#fr-lambda').value;
    const fit = await fitTRF(pp.data, bad, preds, {
      lmin, lmax, folds: Math.max(2, Math.min(10, +$('#fr-folds').value || 5)), fixed: lam === 'cv' ? null : +lam,
      onProgress: (what, f) => status('#fr-fit-status', `${what}… ${Math.round(100 * f)}%`),
    });
    const avgs = preds.map(p => (p.cov ? null : epochAverage(pp.data, bad, p.idx, lmin, lmax)));
    const times = Array.from({ length: lmax - lmin + 1 }, (_, l) => ((lmin + l) / fs) * 1000);
    // Truth, in the same reference as the cleaned data
    let tru = null;
    if (truth) {
      tru = preds.map(p => { const m = pp.chans.map((_, c) => Float64Array.from(times, t => truth(p.name, c, t))); if ($('#fr-reref').checked) for (let l = 0; l < times.length; l++) { const mu = m.reduce((a, y) => a + y[l], 0) / m.length; m.forEach(y => { y[l] -= mu; }); } return m; });
    }
    if (S.data !== D) return; // the data changed while this was fitting
    const badPct = (100 * bad.reduce((a, b) => a + b, 0)) / n;
    S.res = { pp, preds, fit, avgs, times, truth: tru, lmin, lmax, badPct };
    S.stale = false;
    status('#fr-fit-status', `Done: ${preds.length} response${preds.length > 1 ? 's' : ''} × ${times.length} time points × ${pp.chans.length} channels, from ${fmt(fit.used / fs / 60, 1)} minutes of data${badPct > 0.5 ? ` (${fmt(badPct)}% left out as artifacts)` : ''}.`);
    showResults();
  } catch (e) {
    console.warn(e); status('#fr-fit-status', `Couldn’t estimate: ${e.message}.`, 'bad');
  } finally { btn.disabled = false; }
}

/* ——— Results ——— */
const predLabel = p => (p.cov ? `${p.type} × ${p.cov} (per SD)` : `${p.type}: overall response`);
function showResults() {
  const { pp, preds, fit } = S.res;
  $('#fr-r-pred').innerHTML = preds.map((p, i) => `<option value="${i}">${esc(predLabel(p))}</option>`).join('');
  $('#fr-r-chan').innerHTML = pp.chans.map((c, i) => `<option value="${i}">${esc(c)}</option>`).join('');
  // Start at the channel and moment where the first response is biggest.
  let bc = 0, bl = 0, bv = -1;
  fit.trf[0].forEach((y, c) => y.forEach((v, l) => { if (S.res.times[l] >= 50 && Math.abs(v) > bv) { bv = Math.abs(v); bc = c; bl = l; } }));
  Object.assign(S.view, { q: 0, c: bc, t: S.res.times[bl] });
  $('#fr-r-pred').value = 0; $('#fr-r-chan').value = bc;
  const tr = $('#fr-t'); tr.min = Math.round(S.res.times[0]); tr.max = Math.round(S.res.times.at(-1)); tr.step = Math.max(1, Math.round(1000 / pp.fs)); tr.value = Math.round(S.view.t);
  $('#fr-r-base').disabled = S.res.times[0] >= 0;
  $('#step-results').hidden = false;
  drawResults();
}
function baselined(y) {
  if (!S.view.base || !y) return y;
  const t = S.res.times, b0 = Math.max(t[0], -100); let s = 0, k = 0;
  for (let l = 0; l < t.length; l++) if (t[l] < 0 && t[l] >= b0 && Number.isFinite(y[l])) { s += y[l]; k++; }
  if (!k) return y; const m = s / k; return Float64Array.from(y, v => v - m);
}
function drawResults() {
  if (!S.res) return;
  const { q, c } = S.view, { preds, fit } = S.res, p = preds[q];
  $('#fr-pred-desc').textContent = p.cov
    ? `How the response changes when ${p.cov} is one standard deviation higher than average (1 SD = ${fmt(p.sd, p.sd < 10 ? 2 : 0)}). Positive means the response is more positive for higher values.`
    : `The response to an average ${p.type} event${preds.some(x => x.cov && x.type === p.type) ? ', with every covariate at its mean' : ''}.`;
  drawWave(); drawButterfly(); drawTopo($('#fr-topo'), fit.trf[q].map(y => baselined(y)[tIndex()]), maxAbs(q), 'diverging');
  $('#fr-topo-cap').textContent = `Scalp map at ${fmt(S.view.t)} ms, seen from above with the nose at the top. Orange is positive, blue-green negative; full color is ±${fmt(maxAbs(q), 1)} µV.`;
  drawCV();
  drawTopo($('#fr-rtopo'), fit.best.r, Math.max(0.05, ...fit.best.r), 'positive');
  $('#fr-t-o').textContent = `${fmt(S.view.t)} ms`;
}
const tIndex = () => { const t = S.res.times; let best = 0; t.forEach((v, i) => { if (Math.abs(v - S.view.t) < Math.abs(t[best] - S.view.t)) best = i; }); return best; };
function maxAbs(q) { let m = 0; for (const y of S.res.fit.trf[q]) for (const v of baselined(y)) if (Math.abs(v) > m) m = Math.abs(v); return m || 1; }

function axes(ctx, w, h, L, R, T, B, tmin, tmax, ymin, ymax, unit, xlab = 'time from fixation onset (ms)') {
  const X = t => L + ((w - L - R) * (t - tmin)) / (tmax - tmin), Y = v => T + ((h - T - B) * (ymax - v)) / (ymax - ymin);
  ctx.strokeStyle = css('--rule'); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(L, Y(0)); ctx.lineTo(w - R, Y(0)); ctx.moveTo(X(0), T); ctx.lineTo(X(0), h - B); ctx.stroke();
  ctx.fillStyle = css('--ink-soft'); ctx.textAlign = 'center';
  const step = (tmax - tmin) > 1200 ? 400 : 200;
  for (let t = Math.ceil(tmin / step) * step; t <= tmax; t += step) ctx.fillText(`${t}`, X(t), h - B + 15);
  ctx.fillText(xlab, L + (w - L - R) / 2, h - 4);
  ctx.textAlign = 'right';
  const ys = niceTicks(ymin, ymax); ys.forEach(v => { ctx.fillText(`${fmt(v, Math.abs(ys[1] - ys[0]) < 1 ? 1 : 0)}`, L - 6, Y(v) + 4); });
  ctx.save(); ctx.translate(11, T + (h - T - B) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText(unit, 0, 0); ctx.restore();
  return { X, Y };
}
function niceTicks(a, b) { const span = b - a, raw = span / 4, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p, st = (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p, out = []; for (let v = Math.ceil(a / st) * st; v <= b + 1e-9; v += st) out.push(+v.toFixed(6)); return out; }
function line(ctx, X, Y, t, y, color, width, dash) {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []); ctx.beginPath(); let on = false;
  y.forEach((v, i) => { if (!Number.isFinite(v)) { on = false; return; } on ? ctx.lineTo(X(t[i]), Y(v)) : ctx.moveTo(X(t[i]), Y(v)); on = true; }); ctx.stroke(); ctx.setLineDash([]);
}
function drawWave() {
  const { q, c } = S.view, { preds, fit, avgs, truth, times, pp } = S.res, small = innerWidth < 600;
  const est = baselined(fit.trf[q][c]), avg = avgs[q] ? baselined(avgs[q][c]) : null, tru = truth ? baselined(truth[q][c]) : null;
  const all = [...est, ...(avg || []), ...(tru || [])].filter(Number.isFinite), lo = Math.min(0, ...all), hi = Math.max(0, ...all), pad = (hi - lo) * 0.1 || 1;
  const { ctx, w, h } = setup($('#fr-wave'), small ? 230 : 290), L = 48, R = 12, T = 12, B = 38;
  const { X, Y } = axes(ctx, w, h, L, R, T, B, times[0], times.at(-1), lo - pad, hi + pad, 'µV', `time from ${preds[q].type} onset (ms)`);
  ctx.strokeStyle = css('--ink-soft'); ctx.globalAlpha = 0.4; ctx.beginPath(); ctx.moveTo(X(S.view.t), T); ctx.lineTo(X(S.view.t), h - B); ctx.stroke(); ctx.globalAlpha = 1;
  if (tru) line(ctx, X, Y, times, tru, css('--c2') || '#2f7a87', 3, [2, 4]);
  if (avg) line(ctx, X, Y, times, avg, css('--ink-soft'), 1.6, [6, 4]);
  line(ctx, X, Y, times, est, css('--accent'), 2.2);
  const leg = [`<span style="--sw:${css('--accent')}">Regression (TRF)</span>`];
  if (avg) leg.push(`<span class="dash" style="--sw:${css('--ink-soft')}">Plain average</span>`);
  if (tru) leg.push(`<span class="dot" style="--sw:${css('--c2') || '#2f7a87'}">True response (simulation)</span>`);
  $('#fr-legend').innerHTML = leg.join('');
  let cap = `${predLabel(preds[q])} at ${pp.chans[c]}.`;
  if (tru) {
    const err = y => y ? Math.sqrt(y.reduce((s, v, i) => s + (v - tru[i]) ** 2, 0) / y.length) : NaN;
    cap += ` Distance from the true response (root-mean-square): regression ${fmt(err(est), 2)} µV${avg ? `, plain average ${fmt(err(avg), 2)} µV` : ''}.`;
  } else if (avg) cap += ' Where the two lines differ, overlap with neighboring events is distorting the average.';
  $('#fr-wave-cap').textContent = cap;
}
function drawButterfly() {
  const { q, c } = S.view, { fit, times, preds } = S.res, m = maxAbs(q);
  const { ctx, w, h } = setup($('#fr-butterfly'), 230), L = 48, R = 12, T = 12, B = 38;
  const { X, Y } = axes(ctx, w, h, L, R, T, B, times[0], times.at(-1), -m * 1.1, m * 1.1, 'µV', `time from ${preds[q].type} onset (ms)`);
  ctx.globalAlpha = 0.35; fit.trf[q].forEach((y, k) => { if (k !== c) line(ctx, X, Y, times, baselined(y), css('--ink-soft'), 1); });
  ctx.globalAlpha = 1; line(ctx, X, Y, times, baselined(fit.trf[q][c]), css('--accent'), 2);
  ctx.strokeStyle = css('--ink'); ctx.beginPath(); ctx.moveTo(X(S.view.t), T); ctx.lineTo(X(S.view.t), h - B); ctx.stroke();
  S.bfly = { X, L, R, w, t0: times[0], t1: times.at(-1) };
}
const rgbCache = {};
function rgb(c) { if (rgbCache[c]) return rgbCache[c]; const x = document.createElement('canvas').getContext('2d'); x.fillStyle = c; const h = x.fillStyle; const v = h.startsWith('#') ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) : h.match(/\d+/g).slice(0, 3).map(Number); return (rgbCache[c] = v); }
function drawTopo(cv, values, vmax, mode) {
  const size = Math.min(cv.clientWidth || 300, 320), { ctx, w, h } = setup(cv, size), chans = S.res.pp.chans;
  const pts = chans.map((ch, i) => ({ p: electrodePos(ch), v: values[i], name: ch })).filter(o => o.p && Number.isFinite(o.v));
  const cx = w / 2, cy = h / 2 + 4, R = Math.min(w, h) * 0.4, sc = R / 0.5;
  if (pts.length < 4) {
    ctx.fillStyle = css('--ink-soft'); ctx.textAlign = 'center';
    ctx.fillText('Scalp maps need at least four', cx, cy - 8); ctx.fillText('channels named in the 10-10 system.', cx, cy + 10); return;
  }
  // Interpolate (Gaussian-weighted average of nearby electrodes, smoother than inverse distance with few channels)
  // on a small grid, then let the browser smooth it up to size, clipped to the head.
  const [bg, pos, neg] = [css('--bg'), css('--accent'), css('--c2') || '#2f7a87'].map(rgb), G = 72, sig2 = 2 * Math.max(0.06, 0.55 / Math.sqrt(pts.length)) ** 2;
  const off = Object.assign(document.createElement('canvas'), { width: G, height: G }), oc = off.getContext('2d'), im = oc.createImageData(G, G);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const x = -0.5 + (i + 0.5) / G, y = 0.5 - (j + 0.5) / G;
    let sw = 0, sv = 0;
    for (const o of pts) { const wgt = Math.exp(-((o.p[0] - x) ** 2 + (o.p[1] - y) ** 2) / sig2) + 1e-12; sw += wgt; sv += wgt * o.v; }
    const v = sv / sw, f = mode === 'positive' ? Math.max(0, Math.min(1, v / vmax)) : Math.min(1, Math.abs(v) / vmax), to = mode === 'positive' || v >= 0 ? pos : neg;
    const k = (j * G + i) * 4; for (let ch = 0; ch < 3; ch++) im.data[k + ch] = Math.round(bg[ch] + (to[ch] - bg[ch]) * f); im.data[k + 3] = 255;
  }
  oc.putImageData(im, 0, 0);
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(off, cx - R, cy - R, 2 * R, 2 * R); ctx.restore();
  ctx.strokeStyle = css('--ink'); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - R * 0.12, cy - R * 0.99); ctx.lineTo(cx, cy - R * 1.13); ctx.lineTo(cx + R * 0.12, cy - R * 0.99); ctx.stroke();
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + s * R * 1.03, cy, R * 0.05, R * 0.14, 0, 0, Math.PI * 2); ctx.stroke(); }
  ctx.fillStyle = css('--ink'); ctx.textAlign = 'center';
  const label = pts.length <= 32 && size > 220;
  for (const o of pts) {
    const x = cx + o.p[0] * sc, y = cy - o.p[1] * sc;
    ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill();
    if (label) { ctx.font = '10px system-ui, sans-serif'; ctx.fillText(o.name, x, y - 5); }
  }
}
function drawCV() {
  const { cv, best } = S.res.fit, { ctx, w, h } = setup($('#fr-cv'), 200), L = 48, R = 14, T = 14, B = 38;
  const xs = cv.map(c => Math.log10(c.lambda)), ys = cv.map(c => 100 * c.ev);
  const x0 = Math.min(...xs) - 0.5, x1 = Math.max(...xs) + 0.5, lo = Math.min(0, ...ys), hi = Math.max(0.1, ...ys) * 1.15;
  const X = v => L + ((w - L - R) * (v - x0)) / (x1 - x0), Y = v => T + ((h - T - B) * (hi - v)) / (hi - lo);
  ctx.strokeStyle = css('--rule'); ctx.strokeRect(L, T, w - L - R, h - T - B);
  ctx.strokeStyle = css('--accent'); ctx.lineWidth = 1.5; ctx.beginPath(); xs.forEach((x, i) => (i ? ctx.lineTo(X(x), Y(ys[i])) : ctx.moveTo(X(x), Y(ys[i])))); ctx.stroke();
  cv.forEach((c, i) => { ctx.fillStyle = c === best ? css('--accent') : css('--bg'); ctx.strokeStyle = css('--accent'); ctx.beginPath(); ctx.arc(X(xs[i]), Y(ys[i]), c === best ? 5 : 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
  ctx.fillStyle = css('--ink-soft'); ctx.textAlign = 'center';
  cv.forEach((c, i) => ctx.fillText(c.lambda >= 1 ? `${c.lambda}` : c.lambda.toExponential(0).replace('e-', 'e−'), X(xs[i]), h - B + 15));
  ctx.fillText('ridge penalty', L + (w - L - R) / 2, h - 4);
  ctx.textAlign = 'right'; ctx.fillText(`${fmt(hi, hi < 10 ? 1 : 0)}%`, L - 6, T + 9); ctx.fillText(`${fmt(lo, lo > -10 && lo < 0 ? 1 : 0)}%`, L - 6, h - B);
  ctx.save(); ctx.translate(11, T + (h - T - B) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('variance explained', 0, 0); ctx.restore();
  const bestCh = S.res.pp.chans[best.r.indexOf(Math.max(...best.r))];
  const chosen = $('#fr-lambda').value === 'cv' ? 'chosen by cross-validation' : 'the one you set';
  $('#fr-cv-cap').textContent = `Share of the held-out EEG’s variance that the model predicts, for each ridge penalty. The filled point (${best.lambda}) is ${chosen}. Fixations explain only a few percent of EEG, so small numbers are normal. Mean correlation over channels: r = ${fmt(best.mean, 3)}; best channel ${bestCh}, r = ${fmt(Math.max(...best.r), 2)}.`;
}

/* ——— Real data: averaging vs regression ——— */
const C = { fits: {}, c: null, amp: false };
const C_TYPES = ['dot', 'saccade', 'fixation', 'blink'];
// Latencies (ms) from each `from` event to the next `to` event, as [10th, 50th, 90th] percentiles.
function latency(events, from, to, max = 600) {
  const a = events.filter(e => e.type === from).map(e => e.t), b = events.filter(e => e.type === to).map(e => e.t).sort((x, y) => x - y);
  const d = a.map(t => { const n = b.find(u => u > t); return n == null ? NaN : (n - t) * 1000; }).filter(v => v > 0 && v < max).sort((x, y) => x - y);
  return [0.1, 0.5, 0.9].map(f => d[Math.min(d.length - 1, Math.floor(f * d.length))]);
}
async function runCompare() {
  const key = C.amp ? 'amp' : 'plain';
  if (C.fits[key]) { drawCompare(); return; }
  if (C.busy) return; C.busy = true;
  try {
    status('#fr-c-status', 'Downloading the recording (2 MB)…');
    const { eeg, events } = await getReal();
    status('#fr-c-status', 'Fitting…'); await new Promise(r => setTimeout(r, 20));
    // Fixed settings, the same as the estimator's defaults.
    C.pp ??= preprocess(eeg, { hp: 0.5, lp: 40, fsOut: 100 });
    const pp = C.pp, bad = (C.bad ??= badSamples(pp, 150)), fs = pp.fs, lmin = Math.round(-0.2 * fs), lmax = Math.round(0.8 * fs);
    const spec = Object.fromEntries(C_TYPES.map(t => [t, { use: true, covs: t === 'saccade' && C.amp ? ['saccade_amp_deg'] : [] }]));
    const preds = makePredictors(events, fs, pp.data[0].length, spec);
    const fit = await fitTRF(pp.data, bad, preds, { lmin, lmax, fixed: 0.01, folds: 5 });
    const avgs = preds.map(p => (p.cov ? null : epochAverage(pp.data, bad, p.idx, lmin, lmax)));
    const times = Array.from({ length: lmax - lmin + 1 }, (_, l) => ((lmin + l) / fs) * 1000);
    C.lat ??= { dotFix: latency(events, 'dot', 'fixation'), sacFix: latency(events, 'saccade', 'fixation', 150) };
    const msg = `${preds.filter(p => !p.cov).map(p => `${p.idx.length} ${p.type}s`).join(', ')}; plain averages and one regression for all of them, from the same cleaned data (high-pass 0.5 Hz, low-pass 40 Hz, ridge 0.01, window −200 to 800 ms, baseline −100 to 0 ms). The model explains ${fmt(100 * fit.best.ev, 1)}% of held-out EEG.`;
    C.fits[key] = { preds, fit, avgs, times, msg };
    const sel = $('#fr-c-chan');
    if (sel.disabled) { sel.innerHTML = pp.chans.map((ch, i) => `<option value="${i}">${esc(ch)}</option>`).join(''); sel.disabled = false; C.c = Math.max(0, pp.chans.indexOf('Oz')); sel.value = C.c; }
    $('#fr-c-amp').disabled = false;
    drawCompare();
  } catch (e) { console.warn(e); status('#fr-c-status', `Couldn’t run the comparison: ${e.message}.`, 'bad'); }
  finally { C.busy = false; }
  // The checkbox may have changed while fitting; catch up if it did.
  if (C.fits[key] && !C.fits[C.amp ? 'amp' : 'plain']) runCompare();
}
function baseline(y, times) { let s = 0, k = 0; times.forEach((t, l) => { if (t < 0 && t >= -100 && Number.isFinite(y[l])) { s += y[l]; k++; } }); const m = k ? s / k : 0; return Float64Array.from(y, v => v - m); }
function drawCompare() {
  const F = C.fits[C.amp ? 'amp' : 'plain']; if (!F) return;
  status('#fr-c-status', F.msg);
  const { preds, fit, avgs, times } = F, pp = C.pp, c = C.c, small = innerWidth < 600, { dotFix, sacFix } = C.lat;
  const curves = preds.map((p, q) => ({ p, est: baseline(fit.trf[q][c], times), avg: avgs[q] ? baseline(avgs[q][c], times) : null }));
  const rms = (a, b) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / a.length);
  const bands = { dot: [dotFix[0], dotFix[2]], saccade: [sacFix[0], sacFix[2]], fixation: [-sacFix[2], -sacFix[0]] };
  $('#fr-c-amp-fig').hidden = !C.amp;
  const sum = [];
  for (const o of curves) {
    const id = o.p.cov ? '#fr-c-ampc' : `#fr-c-${o.p.type}`, { ctx, w, h } = setup($(id), small ? 210 : 240), L = 44, R = 16, T = 10, B = 38;
    // Each panel gets its own scale: blinks are many times bigger than the rest.
    const all = [...o.est, ...(o.avg || [])].filter(Number.isFinite), lo = Math.min(0, ...all), hi = Math.max(0, ...all), pad = (hi - lo) * 0.1 || 1;
    const { X, Y } = axes(ctx, w, h, L, R, T, B, times[0], times.at(-1), lo - pad, hi + pad, 'µV', `time from ${o.p.type} onset (ms)`);
    const bd = !o.p.cov && bands[o.p.type];
    if (bd) { ctx.fillStyle = css('--bg-soft'); ctx.fillRect(X(bd[0]), T, X(bd[1]) - X(bd[0]), h - T - B); }
    if (o.avg) line(ctx, X, Y, times, o.avg, css('--ink-soft'), 1.6, [6, 4]);
    line(ctx, X, Y, times, o.est, css('--accent'), 2.2);
    if (!o.avg) continue;
    let li = 0; o.est.forEach((v, l) => { if (Math.abs(v - o.avg[l]) > Math.abs(o.est[li] - o.avg[li])) li = l; });
    sum.push(`locked to the ${o.p.type}, they differ by ${fmt(rms(o.est, o.avg), 1)} µV on average (root-mean-square), most at ${fmt(times[li])} ms (average ${fmt(o.avg[li], 1)}, regression ${fmt(o.est[li], 1)} µV)`);
  }
  const ap = preds.find(p => p.cov);
  if (ap) $('#fr-c-amp-cap').innerHTML = `<b>Saccade amplitude.</b> How the saccade response changes for a saccade one standard deviation (${fmt(ap.sd, 1)}°) bigger than average (${fmt(ap.mean, 1)}°). There is no plain average for this.`;
  $('#fr-c-legend').innerHTML = `<span style="--sw:${css('--accent')}">Regression (TRF), all events together</span><span class="dash" style="--sw:${css('--ink-soft')}">Plain average</span>`;
  $('#fr-c-sum').textContent = `At ${pp.chans[c]}: ${sum.join('; ')}. The eyes start moving a median ${fmt(dotFix[1] - sacFix[1])} ms after the dot appears and land ${fmt(sacFix[1])} ms later.`;
}

/* ——— Downloads ——— */
function download(name, text, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type })), a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 3000);
}
const r4 = v => (Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : '');
function exportTRF() {
  const { preds, fit, times, pp } = S.res, rows = ['response,event_type,covariate,channel,time_ms,uV'];
  preds.forEach((p, q) => pp.chans.forEach((ch, c) => { const y = baselined(fit.trf[q][c]); times.forEach((t, l) => rows.push(`"${p.name}","${p.type}","${p.cov || ''}","${ch}",${r4(t)},${r4(y[l])}`)); }));
  download('frp-responses.csv', rows.join('\n') + '\n');
}
function exportAvg() {
  const { preds, avgs, times, pp } = S.res, rows = ['event_type,channel,time_ms,uV'];
  preds.forEach((p, q) => { if (!avgs[q]) return; pp.chans.forEach((ch, c) => { const y = baselined(avgs[q][c]); times.forEach((t, l) => rows.push(`"${p.type}","${ch}",${r4(t)},${r4(y[l])}`)); }); });
  download('frp-averages.csv', rows.join('\n') + '\n');
}

/* ——— Wiring ——— */
function init() {
  const outs = { 'fr-s-min': v => v, 'fr-s-fix': v => `${v} ms`, 'fr-s-noise': v => `${v} µV` };
  for (const [id, f] of Object.entries(outs)) { const el = $('#' + id), o = $(`#${id}-o`); const set = () => { o.textContent = f(el.value); el.setAttribute('aria-valuetext', o.textContent); }; el.addEventListener('input', set); set(); }
  $$('[data-src]').forEach(b => b.addEventListener('click', () => {
    S.src = b.dataset.src; $$('[data-src]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    $('#fr-sim').hidden = S.src !== 'sim'; $('#fr-own').hidden = S.src !== 'own'; $('#fr-real').hidden = S.src !== 'real';
    if (S.src === 'own') { status('#fr-data-status', 'Open an EEG recording and its fixation events.'); if (S.own.eeg && S.own.ev) tryOwn(); }
    if (S.src === 'real' && S.data?.label !== REAL_LABEL) runReal();
    if (S.src === 'sim' && S.data?.truth == null) runSim();
  }));
  $('#fr-c-chan').addEventListener('change', e => { C.c = +e.target.value; drawCompare(); });
  $('#fr-c-amp').addEventListener('change', e => { C.amp = e.target.checked; runCompare(); });
  $('#fr-c-open').addEventListener('click', () => { $('[data-src="real"]').click(); $('#step-data').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
  const sec = $('#real');
  if ('IntersectionObserver' in window) { const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); runCompare(); } }, { rootMargin: '400px' }); io.observe(sec); } else runCompare();
  $('#fr-simulate').addEventListener('click', runSim);
  $('#fr-reseed').addEventListener('click', () => { S.seed = 1 + Math.floor(Math.random() * 9999); runSim(); });
  $('#fr-eeg').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    status('#fr-data-status', `Reading ${f.name}…`);
    try {
      S.own.eeg = /\.(edf|bdf)$/i.test(f.name) ? readEDF(await f.arrayBuffer()) : eegFromTable(parseTable(await f.text()), +$('#fr-fs').value || null);
      S.own.eegName = f.name; tryOwn();
    } catch (err) { S.own.eeg = null; status('#fr-data-status', `Couldn’t read ${f.name}: ${err.message}.`, 'bad'); }
  });
  $('#fr-fs').addEventListener('change', () => { const f = $('#fr-eeg').files[0]; if (f && !/\.(edf|bdf)$/i.test(f.name)) $('#fr-eeg').dispatchEvent(new Event('change')); });
  $('#fr-ev').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try { S.own.ev = eventsFromTable(parseTable(await f.text())); S.own.evName = f.name; tryOwn(); }
    catch (err) { S.own.ev = null; status('#fr-data-status', `Couldn’t read ${f.name}: ${err.message}.`, 'bad'); }
  });
  $('#fr-unit').addEventListener('change', tryOwn); $('#fr-offset').addEventListener('change', tryOwn);
  $$('#step-model input, #step-model select').forEach(el => el.addEventListener('change', markStale));
  $('#fr-to').addEventListener('change', () => { if (S.data) overview(); });
  $('#fr-fit').addEventListener('click', estimate);
  $('#fr-r-pred').addEventListener('change', e => { S.view.q = +e.target.value; drawResults(); });
  $('#fr-r-chan').addEventListener('change', e => { S.view.c = +e.target.value; drawResults(); });
  $('#fr-r-base').addEventListener('change', e => { S.view.base = e.target.checked; drawResults(); });
  $('#fr-t').addEventListener('input', e => { S.view.t = +e.target.value; drawResults(); });
  const bf = $('#fr-butterfly');
  const pick = e => { if (!S.bfly) return; const r = bf.getBoundingClientRect(), b = S.bfly, f = (e.clientX - r.left - b.L) / (r.width - b.L - b.R); S.view.t = Math.max(b.t0, Math.min(b.t1, b.t0 + f * (b.t1 - b.t0))); S.view.t = S.res.times[tIndex()]; $('#fr-t').value = Math.round(S.view.t); drawResults(); };
  bf.addEventListener('pointerdown', e => { pick(e); bf.setPointerCapture(e.pointerId); bf.onpointermove = pick; });
  bf.addEventListener('pointerup', () => { bf.onpointermove = null; });
  $('#fr-x-trf').addEventListener('click', exportTRF); $('#fr-x-avg').addEventListener('click', exportAvg);
  $('#fr-x-png').addEventListener('click', () => $('#fr-wave').toBlob(b => { const url = URL.createObjectURL(b); const a = Object.assign(document.createElement('a'), { href: url, download: 'frp-response.png' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 3000); }));
  let rt = 0; const redraw = () => { clearTimeout(rt); rt = setTimeout(() => { if (S.data) { drawStrip(); drawGaps(); } if (S.res && !$('#step-results').hidden) drawResults(); drawCompare(); }, 120); };
  addEventListener('resize', redraw); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
  runSim();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
