/* Fixation-related potentials: the math, with no DOM.
   EEG is { fs, chans: [names], data: [Float64Array per channel] } in microvolts.
   Events are [{ t (seconds from EEG start), type, cov: { name: value } }].
   The model is a temporal response function (TRF) estimated by regression with time-expanded predictors
   ("deconvolution"), as in the unfold toolbox (Ehinger & Dimigen, 2019) and the mTRF toolbox (Crosse et al., 2016). */
import { butter, sosfiltfilt, coloredNoise, mulberry32, gaussian } from './playground-dsp.js';

const nextFrame = () => new Promise(r => setTimeout(r, 0));

/* ——— Electrode positions (10-10 system) for scalp maps ———
   Spherical head, angles in degrees from Cz, as in the BESA convention: midline rows sit at Fz/Pz = 46°,
   AFz/POz = 69°, Fpz/Oz = 92°; the outer ring (Fp1, F7, T7, P7, O1…) is at 92°, 18° apart. Electrodes between the
   midline and the ring are spaced evenly along the great circle joining them. Returns [x, y] in a disk where the
   head outline is radius 0.5 (nose up, left on the left), or null for names it doesn't know. */
const ROWS = { FP: [92, 72, 1], AF: [69, 54, 4], F: [46, 36, 4], FC: [23, 18, 4], FT: [23, 18, 4], C: [0, 0, 4], T: [0, 0, 4],
  CP: [-23, -18, 4], TP: [-23, -18, 4], P: [-46, -36, 4], PO: [-69, -54, 4], O: [-92, -72, 1], I: [-115, -72, 1] }; // [midline polar (+ front), ring azimuth, steps to ring]
const ALIAS = { T3: 'T7', T4: 'T8', T5: 'P7', T6: 'P8' };
const rad = d => (d * Math.PI) / 180;
const sph = (polar, az) => [Math.sin(rad(polar)) * Math.cos(rad(az)), Math.sin(rad(polar)) * Math.sin(rad(az)), Math.cos(rad(polar))];
export function electrodePos(name) {
  let n = String(name).trim().toUpperCase().replace(/^EEG[\s_-]*/, '').replace(/[-_\s]?(REF|LE|AVG|A1|A2|M1|M2)$/, '');
  n = ALIAS[n] || n;
  const m = n.match(/^(FP|AF|FC|FT|CP|TP|PO|F|C|T|P|O|I)(Z|\d+)$/);
  if (!m) return null;
  const [mid, ringAz, steps] = ROWS[m[1]], col = m[2] === 'Z' ? 0 : +m[2];
  if (col > 10) return null;
  const u = sph(Math.abs(mid), mid >= 0 ? 90 : -90);   // the row's midline electrode
  let v = u;
  if (col) {
    const side = col % 2 ? -1 : 1, f = Math.ceil(col / 2) / steps, ring = sph(92, side > 0 ? ringAz : 180 - ringAz);
    const om = Math.acos(Math.max(-1, Math.min(1, u[0] * ring[0] + u[1] * ring[1] + u[2] * ring[2])));
    if (om < 1e-9) v = ring;
    else { const A = Math.sin((1 - f) * om) / Math.sin(om), B = Math.sin(f * om) / Math.sin(om); v = u.map((x, i) => A * x + B * ring[i]); }
  }
  const polar = Math.acos(Math.max(-1, Math.min(1, v[2]))) * 180 / Math.PI, az = Math.atan2(v[1], v[0]), r = (polar / 100) * 0.5;
  return [r * Math.cos(az), r * Math.sin(az)];
}

/* ——— Simulated free-viewing EEG with known responses ——— */
export const SIM_CHANS = ['Fp1', 'Fp2', 'F7', 'F3', 'Fz', 'F4', 'F8', 'T7', 'C3', 'Cz', 'C4', 'T8', 'P7', 'P3', 'Pz', 'P4', 'P8', 'O1', 'Oz', 'O2'];
const g = (t, mu, sd) => Math.exp(-0.5 * ((t - mu) / sd) ** 2);
function topo(chans, cx, cy, spread) {
  return chans.map(c => { const p = electrodePos(c) || [0, 0]; return Math.exp(-((p[0] - cx) ** 2 + (p[1] - cy) ** 2) / (2 * spread * spread)); });
}
// The true responses, as functions of (channel index, time in ms after fixation onset), per SD of each covariate.
function simKernels(chans, novelty) {
  const occ = topo(chans, 0, -0.42, 0.15), occPar = topo(chans, 0, -0.32, 0.17), par = topo(chans, 0, -0.2, 0.18);
  const front = chans.map(c => { const p = electrodePos(c) || [0, 0]; return Math.max(0, p[1] / 0.4) ** 2 * (0.4 + Math.abs(p[0]) * 1.6); });
  return {
    fixation: (c, t) => 6.5 * occ[c] * g(t, 95, 18) - 4.5 * occPar[c] * g(t, 175, 26) + 1.8 * par[c] * g(t, 330, 70),
    'fixation:novelty': (c, t) => novelty * (par[c] * g(t, 400, 85) - 0.5 * occ[c] * g(t, 220, 35)),
    'fixation:saccade_amp': (c, t) => 1.6 * occ[c] * g(t, 90, 16) + 2.5 * front[c] * g(t, -6, 7),
  };
}
export function simulate({ minutes = 5, fs = 200, meanFix = 250, noise = 12, novelty = 1.5, durationLink = true, seed = 1 } = {}) {
  const rand = mulberry32(seed), gauss = gaussian(rand), chans = SIM_CHANS, C = chans.length;
  const n = Math.round(minutes * 60 * fs), K = simKernels(chans, novelty);
  // Fixation sequence: gamma-distributed durations (shape 4), log-normal saccade amplitudes.
  const gamma4 = mean => { let s = 0; for (let i = 0; i < 4; i++) s -= Math.log(1 - rand()); return (s / 4) * mean; };
  const events = []; let t = 0.5;
  while (t < minutes * 60 - 1.2) {
    const nov = gauss(), amp = Math.exp(Math.log(4) + 0.6 * gauss());
    const dur = Math.max(80, gamma4(meanFix) * (durationLink ? Math.exp(0.18 * nov) : 1));
    events.push({ t, type: 'fixation', cov: { novelty: nov, saccade_amp: amp, duration_ms: dur } });
    t += dur / 1000 + (20 + 2.2 * amp) / 1000;
  }
  // z-score saccade amplitude, so the model's "per SD" estimate matches the truth exactly
  const amps = events.map(e => e.cov.saccade_amp), am = amps.reduce((a, b) => a + b, 0) / amps.length;
  const asd = Math.sqrt(amps.reduce((a, b) => a + (b - am) ** 2, 0) / (amps.length - 1)) || 1;
  // Kernels sampled from -50 to 800 ms
  const k0 = Math.round(-0.05 * fs), k1 = Math.round(0.8 * fs), KL = k1 - k0 + 1;
  const kern = name => chans.map((_, c) => Float64Array.from({ length: KL }, (_, i) => K[name](c, ((k0 + i) / fs) * 1000)));
  const kF = kern('fixation'), kN = kern('fixation:novelty'), kA = kern('fixation:saccade_amp');
  const data = chans.map(() => new Float64Array(n));
  for (const e of events) {
    const s0 = Math.round(e.t * fs) + k0, zA = (e.cov.saccade_amp - am) / asd, zN = e.cov.novelty;
    for (let c = 0; c < C; c++) {
      const y = data[c], f = kF[c], nv = kN[c], a = kA[c];
      for (let i = 0; i < KL; i++) { const s = s0 + i; if (s >= 0 && s < n) y[s] += f[i] + zN * nv[i] + zA * a[i]; }
    }
  }
  // Noise: spatially smooth pink-noise sources, posterior alpha bursts, slow drifts, and sensor noise.
  const srcs = 10, mix = [];
  for (let k = 0; k < srcs; k++) { const ang = rand() * 2 * Math.PI, rr = Math.sqrt(rand()) * 0.42; mix.push(topo(chans, rr * Math.cos(ang), rr * Math.sin(ang), 0.2)); }
  const scale = noise / Math.sqrt(srcs * 0.35);
  for (let k = 0; k < srcs; k++) {
    const s = coloredNoise(n, 1, rand);
    for (let c = 0; c < C; c++) { const w = mix[k][c] * scale, y = data[c]; for (let i = 0; i < n; i++) y[i] += w * s[i]; }
  }
  const post = topo(chans, 0, -0.36, 0.2), envl = coloredNoise(n, 2, rand), ph0 = rand() * 6.28;
  for (let i = 0; i < n; i++) {
    const a = noise * 0.55 * Math.max(0, 0.6 + 0.5 * envl[i]) * Math.sin(ph0 + (2 * Math.PI * 10.2 * i) / fs);
    for (let c = 0; c < C; c++) data[c][i] += post[c] * a;
  }
  for (let c = 0; c < C; c++) {
    const d = coloredNoise(n, 2, rand), w = coloredNoise(n, 0, rand), y = data[c];
    for (let i = 0; i < n; i++) y[i] += noise * 1.5 * d[i] + noise * 0.25 * w[i];
  }
  // Truth in the model's terms: intercept and per-SD effects.
  const truth = (name, c, ms) => (K[name] ? K[name](c, ms) : 0);
  return { eeg: { fs, chans, data, label: 'Simulated free viewing' }, events, truth };
}

/* ——— Reading files ——— */
const unitScale = u => { u = String(u || '').trim().toLowerCase().replace('µ', 'u').replace('μ', 'u'); return u === 'v' ? 1e6 : u === 'mv' ? 1e3 : u === 'nv' ? 1e-3 : 1; };
export function readEDF(buf) {
  const b = new Uint8Array(buf), txt = (o, l) => String.fromCharCode(...b.subarray(o, o + l)).trim();
  const bdf = b[0] === 255, bytes = bdf ? 3 : 2;
  const hdr = +txt(184, 8), nrec = +txt(236, 8), recDur = +txt(244, 8), ns = +txt(252, 4);
  if (!(ns > 0) || !(recDur > 0)) throw new Error('this does not look like an EDF or BDF file');
  const field = (off, w) => Array.from({ length: ns }, (_, i) => txt(256 + off * ns + i * w, w));
  let o = 0; const F = {};
  for (const [k, w] of [['label', 16], ['trans', 80], ['dim', 8], ['pmin', 8], ['pmax', 8], ['dmin', 8], ['dmax', 8], ['pre', 80], ['ns', 8], ['res', 32]]) { F[k] = field(o, w); o += w; }
  const per = F.ns.map(Number), recBytes = per.reduce((a, v) => a + v, 0) * bytes;
  const nr = nrec > 0 ? nrec : Math.floor((b.length - hdr) / recBytes);
  const keep = F.label.map((l, i) => i).filter(i => !/annotation|status|trigger|event/i.test(F.label[i]));
  const maxN = Math.max(...keep.map(i => per[i]));
  const use = keep.filter(i => per[i] === maxN);
  const fs = maxN / recDur, n = nr * maxN, data = use.map(() => new Float64Array(n));
  const offs = []; let acc = 0; for (let i = 0; i < ns; i++) { offs.push(acc); acc += per[i] * bytes; }
  use.forEach((si, ci) => {
    const pmin = +F.pmin[si], pmax = +F.pmax[si], dmin = +F.dmin[si], dmax = +F.dmax[si];
    const gain = ((pmax - pmin) / (dmax - dmin || 1)) * unitScale(F.dim[si]), off = pmin * unitScale(F.dim[si]) - dmin * gain, y = data[ci];
    for (let r = 0; r < nr; r++) {
      let p = hdr + r * recBytes + offs[si];
      for (let k = 0; k < maxN; k++, p += bytes) {
        let v = bdf ? b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) : b[p] | (b[p + 1] << 8);
        if (bdf) { if (v & 0x800000) v -= 0x1000000; } else if (v & 0x8000) v -= 0x10000;
        y[r * maxN + k] = v * gain + off;
      }
    }
  });
  return { fs, chans: use.map(i => F.label[i]), data };
}

export function parseTable(text) {
  const lines = text.replace(/\r/g, '').split('\n').filter(l => l.trim() && !l.startsWith('#'));
  if (lines.length < 2) throw new Error('the file has no data rows');
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(',') ? ',' : lines[0].includes(';') ? ';' : /\s+/;
  const split = l => l.split(sep).map(v => v.trim().replace(/^"|"$/g, ''));
  let head = split(lines[0]), rows = lines.slice(1).map(split);
  if (head.every(h => h !== '' && Number.isFinite(+h))) { rows = [head, ...rows]; head = head.map((_, i) => `ch${i + 1}`); }
  return { head, rows };
}
const TIME_NAMES = ['time', 't', 'time_s', 'times', 'seconds', 'time_ms', 'timestamp', 'latency'];
export function eegFromTable({ head, rows }, fsGiven) {
  const ti = head.findIndex(h => TIME_NAMES.includes(h.toLowerCase()));
  let fs = fsGiven;
  if (ti >= 0 && !fs) {
    const t = rows.slice(0, 200).map(r => +r[ti]), d = [];
    for (let i = 1; i < t.length; i++) d.push(t[i] - t[i - 1]);
    d.sort((a, b) => a - b); let step = d[d.length >> 1];
    if (/ms/i.test(head[ti]) || step > 0.5) step /= 1000;
    fs = Math.round(1 / step);
  }
  if (!(fs > 0)) throw new Error('enter the sampling rate (this file has no time column to work it out from)');
  const idx = head.map((h, i) => i).filter(i => i !== ti && rows.slice(0, 20).some(r => Number.isFinite(parseFloat(r[i]))));
  const data = idx.map(i => Float64Array.from(rows, r => { const v = parseFloat(r[i]); return Number.isFinite(v) ? v : NaN; }));
  return { fs, chans: idx.map(i => head[i]), data };
}
const ONSET_NAMES = ['onset', 'latency', 'onset_s', 'onset_ms', 'time', 'time_s', 'time_ms', 't', 'start', 'start_s', 'start_ms', 'start_time', 'sample', 'fixation_onset', 'fix_onset'];
const TYPE_NAMES = ['type', 'trial_type', 'event', 'event_type', 'condition', 'name', 'label', 'value'];
export function eventsFromTable({ head, rows }) {
  const low = head.map(h => h.toLowerCase());
  const oi = ONSET_NAMES.map(n => low.indexOf(n)).find(i => i >= 0) ?? -1;
  if (oi < 0) throw new Error(`couldn't find an onset column (looked for names like onset, latency, time, start_ms). The columns are: ${head.join(', ')}`);
  const yi = TYPE_NAMES.map(n => low.indexOf(n)).find(i => i >= 0 && rows.some(r => !Number.isFinite(+r[i]))) ?? -1;
  const skip = new Set([oi, yi, ...low.map((h, i) => (/^(end|offset|stop|end_ms|end_s|sample|fixation|index|trial|id)$/.test(h) ? i : -1))]);
  const covIdx = head.map((h, i) => i).filter(i => !skip.has(i) && rows.filter(r => r[i] !== '' && r[i] != null).every(r => r[i] === 'n/a' || Number.isFinite(+r[i])) && rows.some(r => Number.isFinite(+r[i])));
  const unitGuess = /ms/.test(low[oi]) ? 'ms' : low[oi] === 'sample' || low[oi] === 'latency' ? 'samples' : 's';
  const events = rows.map(r => ({ raw: +r[oi], type: yi >= 0 ? r[yi] || 'event' : 'fixation', cov: Object.fromEntries(covIdx.map(i => [head[i], r[i] === '' || r[i] === 'n/a' ? NaN : +r[i]])) }))
    .filter(e => Number.isFinite(e.raw));
  return { events, onsetName: head[oi], unitGuess, covNames: covIdx.map(i => head[i]) };
}

/* ——— Preprocessing ——— */
export function preprocess(eeg, { hp = 0.5, lp = 30, fsOut = 100, reref = false, chans = null } = {}) {
  const keep = chans ? eeg.chans.map((c, i) => i).filter(i => chans.includes(eeg.chans[i])) : eeg.chans.map((c, i) => i);
  let fs = eeg.fs, data = keep.map(i => Float64Array.from(eeg.data[i]));
  const n = data[0].length, missing = new Uint8Array(n);
  for (const y of data) for (let i = 0; i < n; i++) if (!Number.isFinite(y[i])) { missing[i] = 1; y[i] = 0; }
  if (reref) for (let i = 0; i < n; i++) { let s = 0; for (const y of data) s += y[i]; s /= data.length; for (const y of data) y[i] -= s; }
  if (hp > 0 && hp < fs / 2) { const { sos } = butter(2, 'hp', hp, 0, fs); data = data.map(y => sosfiltfilt(sos, y)); }
  const q = Math.max(1, Math.floor(fs / fsOut + 1e-9)), cut = Math.min(lp > 0 ? lp : Infinity, (0.45 * fs) / q);
  if (cut < fs / 2 * 0.98) { const { sos } = butter(4, 'lp', cut, 0, fs); data = data.map(y => sosfiltfilt(sos, y)); }
  let miss = missing;
  if (q > 1) {
    const m = Math.floor(n / q);
    data = data.map(y => { const o = new Float64Array(m); for (let i = 0; i < m; i++) o[i] = y[i * q]; return o; });
    miss = new Uint8Array(m); for (let i = 0; i < m * q; i++) if (missing[i]) miss[Math.floor(i / q)] = 1;
    fs /= q;
  }
  return { fs, chans: keep.map(i => eeg.chans[i]), data, missing: miss };
}
// Samples to leave out: missing data, or any channel beyond ±threshold µV, widened by `pad` seconds each side.
export function badSamples(pp, threshold, pad = 0.1) {
  const n = pp.data[0].length, bad = Uint8Array.from(pp.missing), out = new Uint8Array(n), w = Math.round(pad * pp.fs);
  if (threshold > 0) for (const y of pp.data) for (let i = 0; i < n; i++) if (Math.abs(y[i]) > threshold) bad[i] = 1;
  for (let i = 0; i < n; i++) if (bad[i]) for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) out[j] = 1;
  return out;
}

/* ——— Predictors ———
   For each event type in use: an intercept (1 at each onset) and, for each chosen covariate, the covariate's
   z-score at each onset. Missing covariate values count as the mean (z = 0). */
export function makePredictors(events, fs, n, spec) {
  const preds = [];
  for (const [type, s] of Object.entries(spec)) {
    if (!s.use) continue;
    const ev = events.filter(e => e.type === type).map(e => ({ ...e, s: Math.round(e.t * fs) })).filter(e => e.s >= 0 && e.s < n);
    if (!ev.length) continue;
    preds.push({ name: type, type, cov: null, idx: Int32Array.from(ev, e => e.s), val: new Float64Array(ev.length).fill(1) });
    for (const cv of s.covs || []) {
      const v = ev.map(e => e.cov?.[cv]), ok = v.filter(Number.isFinite);
      const m = ok.reduce((a, b) => a + b, 0) / (ok.length || 1), sd = Math.sqrt(ok.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, ok.length - 1)) || 1;
      preds.push({ name: `${type}:${cv}`, type, cov: cv, sd, mean: m, idx: Int32Array.from(ev, e => e.s), val: Float64Array.from(v, x => (Number.isFinite(x) ? (x - m) / sd : 0)) });
    }
  }
  return preds;
}

/* ——— Plain averaging, for comparison ——— */
export function epochAverage(Y, bad, idx, lmin, lmax) {
  const L = lmax - lmin + 1, n = Y[0].length;
  return Y.map(y => {
    const s = new Float64Array(L), k = new Float64Array(L);
    for (const e of idx) for (let l = 0; l < L; l++) { const t = e + lmin + l; if (t >= 0 && t < n && !bad[t]) { s[l] += y[t]; k[l]++; } }
    for (let l = 0; l < L; l++) s[l] = k[l] ? s[l] / k[l] : NaN;
    return s;
  });
}

/* ——— Ridge regression with time-expanded predictors ——— */
function cholSolve(A, P, B, C) { // A (P×P, SPD) is overwritten; B (P×C) is overwritten with the solution
  for (let j = 0; j < P; j++) {
    let d = A[j * P + j];
    for (let k = 0; k < j; k++) d -= A[j * P + k] * A[j * P + k];
    if (!(d > 0)) d = 1e-12;
    const ljj = Math.sqrt(d); A[j * P + j] = ljj;
    for (let i = j + 1; i < P; i++) {
      let s = A[i * P + j];
      const ri = i * P, rj = j * P;
      for (let k = 0; k < j; k++) s -= A[ri + k] * A[rj + k];
      A[ri + j] = s / ljj;
    }
  }
  for (let c = 0; c < C; c++) {
    for (let i = 0; i < P; i++) { let s = B[i * C + c]; for (let k = 0; k < i; k++) s -= A[i * P + k] * B[k * C + c]; B[i * C + c] = s / A[i * P + i]; }
    for (let i = P - 1; i >= 0; i--) { let s = B[i * C + c]; for (let k = i + 1; k < P; k++) s -= A[k * P + i] * B[k * C + c]; B[i * C + c] = s / A[i * P + i]; }
  }
  return B;
}

/* Y: [channel][sample] (mean-removed inside), bad: Uint8Array (1 = leave out), preds from makePredictors,
   lags in samples [lmin, lmax]. Lambdas are relative to the mean diagonal of XᵀX, so they mean the same thing
   for any amount of data. Cross-validation uses contiguous folds; held-out correlation is computed exactly from
   per-fold sums (XᵀX, XᵀY, Σx, Σy, Σy²), so nothing has to be predicted sample by sample. */
export async function fitTRF(Y, bad, preds, { lmin, lmax, folds = 5, lambdas = [1e-4, 1e-3, 1e-2, 0.1, 1, 10], fixed = null, onProgress = () => {} }) {
  const n = Y[0].length, C = Y.length, L = lmax - lmin + 1, Q = preds.length, P = Q * L, K = folds;
  const foldOf = t => Math.min(K - 1, Math.floor((t * K) / n));
  // Mean-remove each channel over the samples in use
  Y = Y.map(y => { let s = 0, k = 0; for (let i = 0; i < n; i++) if (!bad[i]) { s += y[i]; k++; } const m = k ? s / k : 0; return Float64Array.from(y, v => v - m); });
  const XtX = Array.from({ length: K }, () => new Float64Array(P * P)), XtY = Array.from({ length: K }, () => new Float64Array(P * C));
  const X1 = Array.from({ length: K }, () => new Float64Array(P)), Sy = Array.from({ length: K }, () => new Float64Array(C)), Syy = Array.from({ length: K }, () => new Float64Array(C)), N = new Float64Array(K);
  for (let t = 0; t < n; t++) { if (bad[t]) continue; const k = foldOf(t); N[k]++; for (let c = 0; c < C; c++) { const v = Y[c][t]; Sy[k][c] += v; Syy[k][c] += v * v; } }
  const ev = [];
  preds.forEach((p, q) => { for (let i = 0; i < p.idx.length; i++) if (p.val[i] !== 0) ev.push([p.idx[i], q, p.val[i]]); });
  ev.sort((a, b) => a[0] - b[0]);
  onProgress('Building the model', 0);
  for (let i = 0; i < ev.length; i++) {
    const [si, qi, vi] = ev[i];
    for (let l = 0; l < L; l++) {
      const t = si + lmin + l; if (t < 0 || t >= n || bad[t]) continue;
      const k = foldOf(t), col = qi * L + l, xy = XtY[k];
      X1[k][col] += vi;
      for (let c = 0; c < C; c++) xy[col * C + c] += vi * Y[c][t];
    }
    for (let j = i; j < ev.length && ev[j][0] - si < L; j++) {
      const [sj, qj, vj] = ev[j], d = sj - si, vv = vi * vj;
      for (let l = d; l < L; l++) {
        const t = si + lmin + l; if (t < 0 || t >= n || bad[t]) continue;
        const A = XtX[foldOf(t)], a = qi * L + l, b = qj * L + (l - d);
        A[a * P + b] += vv; if (j !== i) A[b * P + a] += vv;
      }
    }
    if (i % 400 === 399) { onProgress('Building the model', i / ev.length); await nextFrame(); }
  }
  const sum = arrs => { const o = new Float64Array(arrs[0].length); for (const a of arrs) for (let i = 0; i < o.length; i++) o[i] += a[i]; return o; };
  const A = sum(XtX), B = sum(XtY);
  let tr = 0; for (let i = 0; i < P; i++) tr += A[i * P + i];
  const scale = tr / P || 1;
  const solve = (Am, Bm, lam) => { const M = Float64Array.from(Am); for (let i = 0; i < P; i++) M[i * P + i] += lam * scale; return cholSolve(M, P, Float64Array.from(Bm), C); };
  // Cross-validation over lambdas
  const lamList = [...new Set(fixed != null ? [...lambdas, fixed] : lambdas)].sort((a, b) => a - b), cv = [];
  let step = 0; const steps = lamList.length * K;
  for (const lam of lamList) {
    const rs = new Float64Array(C); let sse = 0, sst = 0;
    for (let k = 0; k < K; k++) {
      onProgress('Cross-validating', step++ / steps); await nextFrame();
      const Atr = Float64Array.from(A), Btr = Float64Array.from(B);
      for (let i = 0; i < Atr.length; i++) Atr[i] -= XtX[k][i];
      for (let i = 0; i < Btr.length; i++) Btr[i] -= XtY[k][i];
      const W = solve(Atr, Btr, lam), Ak = XtX[k], Bk = XtY[k], Nk = N[k];
      for (let c = 0; c < C; c++) {
        let sxy = 0, sx = 0, sxx = 0;
        for (let a = 0; a < P; a++) {
          const wa = W[a * C + c]; if (wa === 0) continue;
          sxy += wa * Bk[a * C + c]; sx += wa * X1[k][a];
          let row = 0; const ra = a * P; for (let b = 0; b < P; b++) row += Ak[ra + b] * W[b * C + c];
          sxx += wa * row;
        }
        const num = Nk * sxy - sx * Sy[k][c], den = Math.sqrt(Math.max(0, Nk * sxx - sx * sx) * Math.max(0, Nk * Syy[k][c] - Sy[k][c] ** 2));
        rs[c] += (den > 0 ? num / den : 0) / K;
        sse += Syy[k][c] - 2 * sxy + sxx; sst += Syy[k][c] - (Nk ? Sy[k][c] ** 2 / Nk : 0);
      }
    }
    cv.push({ lambda: lam, r: rs, mean: rs.reduce((a, b) => a + b, 0) / C, ev: sst > 0 ? 1 - sse / sst : 0 });
  }
  // Choose by held-out variance explained, not correlation: correlation ignores scale, so it can't see
  // that a strong penalty shrinks the responses toward zero.
  const best = fixed != null ? cv.find(c => c.lambda === fixed) : cv.reduce((a, b) => (b.ev > a.ev ? b : a));
  onProgress('Fitting all the data', 1); await nextFrame();
  const W = solve(A, B, best.lambda);
  // Unpack: trf[q][c] = Float64Array(L)
  const trf = preds.map((_, q) => Array.from({ length: C }, (_, c) => Float64Array.from({ length: L }, (_, l) => W[(q * L + l) * C + c])));
  return { trf, cv, best, P, L, used: N.reduce((a, b) => a + b, 0) };
}
