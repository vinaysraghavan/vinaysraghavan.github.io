/* Speech analyzer core: signal processing, phonetics, and forced alignment. Pure functions, no DOM, so it runs in browsers and Node. */
export const FS = 16000, HOP = 160, WIN = 400;            // 16 kHz audio; 10 ms frames with 25 ms windows
export const frameTime = i => (i * HOP + WIN / 2) / FS;     // center of analysis frame i, in seconds
export const boundaryTime = i => Math.max(0, frameTime(i) - HOP / FS / 2);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ——— FFT ——— */
const plans = new Map();
function plan(n) {
  if (plans.has(n)) return plans.get(n);
  const rev = new Uint32Array(n), bits = Math.log2(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r = (r << 1) | ((i >> b) & 1); rev[i] = r; }
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = -Math.sin((2 * Math.PI * i) / n); }
  const p = { rev, cos, sin, re: new Float64Array(n), im: new Float64Array(n) };
  plans.set(n, p); return p;
}
/* In-place complex FFT of p.re/p.im (length n). */
function fftInPlace(n, p) {
  const { rev, cos, sin, re, im } = p;
  for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2, step = n / size;
    for (let s = 0; s < n; s += size) for (let k = 0; k < half; k++) {
      const a = s + k, b = a + half, wr = cos[k * step], wi = sin[k * step];
      const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
}
/* Power spectrum (n/2 + 1 bins) of a real frame (zero-padded to n). */
export function powerSpectrum(frame, n, out = new Float64Array(n / 2 + 1)) {
  const p = plan(n); p.re.fill(0); p.im.fill(0);
  for (let i = 0; i < Math.min(frame.length, n); i++) p.re[i] = frame[i];
  fftInPlace(n, p);
  for (let k = 0; k <= n / 2; k++) out[k] = p.re[k] * p.re[k] + p.im[k] * p.im[k];
  return out;
}
const windows = new Map();
export function hann(n) { const k = 'h' + n; if (!windows.has(k)) windows.set(k, Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n))); return windows.get(k); }
function hamming(n) { const k = 'm' + n; if (!windows.has(k)) windows.set(k, Float64Array.from({ length: n }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * (i + 0.5)) / n))); return windows.get(k); }

/* ——— Filters ——— */
/* RBJ biquad coefficients. type: 'lp' | 'hp' | 'bp' (0 dB peak). */
export function biquad(type, f0, q, fs = FS) {
  const w = (2 * Math.PI * f0) / fs, c = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b;
  if (type === 'lp') b = [(1 - c) / 2, 1 - c, (1 - c) / 2];
  else if (type === 'hp') b = [(1 + c) / 2, -(1 + c), (1 + c) / 2];
  else b = [al, 0, -al];
  const a0 = 1 + al;
  return { b0: b[0] / a0, b1: b[1] / a0, b2: b[2] / a0, a1: (-2 * c) / a0, a2: (1 - al) / a0 };
}
export function filter(x, f, out = new Float32Array(x.length)) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i], y = f.b0 * v + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; out[i] = y; }
  return out;
}
/* Zero-phase (forward–backward) filtering. */
export function filtfilt(x, f) {
  const y = filter(x, f); y.reverse(); const z = filter(y, f); return z.reverse();
}

/* ——— Audio clean-up ——— */
/* Remove DC and rumble below ~60 Hz. */
export function highpass(x) { return filter(x, biquad('hp', 60, 0.707)); }
export function peakNormalize(x, peak = 0.9) {
  let m = 0; for (const v of x) m = Math.max(m, Math.abs(v));
  if (m < 1e-6) return x;
  const g = peak / m; return x.map(v => v * g);
}
/* Trim leading and trailing silence, keeping a margin (seconds). */
export function trimSilence(x, margin = 0.3) {
  const n = Math.floor(x.length / HOP), rms = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < HOP; j++) s += x[i * HOP + j] ** 2; rms[i] = Math.sqrt(s / HOP); }
  const sorted = [...rms].sort((a, b) => a - b), floor = sorted[Math.floor(n * 0.1)] || 0, top = sorted[Math.floor(n * 0.98)] || 0;
  const th = floor + 0.08 * (top - floor);
  let a = 0, b = n - 1; while (a < n && rms[a] < th) a++; while (b > a && rms[b] < th) b--;
  if (a >= b) return x;
  const m = Math.round((margin * FS) / HOP), s0 = Math.max(0, (a - m) * HOP), s1 = Math.min(x.length, (b + m + 1) * HOP);
  return x.slice(s0, s1);
}

/* ——— Frame-level acoustic features ——— */
/* Returns per-frame features used for display and alignment, plus pitch and formant tracks. */
export function analyzeAcoustics(x) {
  const T = Math.max(1, Math.floor((x.length - WIN) / HOP) + 1), NF = 512, bins = NF / 2 + 1, hz = FS / NF, w = hann(WIN);
  const E = new Float64Array(T), hf = new Float64Array(T), lo = new Float64Array(T), cen = new Float64Array(T), flux = new Float64Array(T);
  const frame = new Float64Array(WIN), P = new Float64Array(bins);
  const kLo = Math.round(80 / hz), kHi = Math.round(7600 / hz), k600 = Math.round(600 / hz), k3500 = Math.round(3500 / hz);
  // 24 log-spaced bands for spectral flux
  const nb = 24, edges = Array.from({ length: nb + 1 }, (_, i) => Math.round((100 * Math.pow(7000 / 100, i / nb)) / hz));
  let prevBands = null;
  for (let t = 0; t < T; t++) {
    const s = t * HOP;
    for (let i = 0; i < WIN; i++) frame[i] = (x[s + i] || 0) * w[i];
    powerSpectrum(frame, NF, P);
    let tot = 0, h = 0, l = 0, c = 0;
    for (let k = kLo; k <= kHi; k++) { tot += P[k]; c += P[k] * k * hz; if (k >= k3500) h += P[k]; if (k <= k600) l += P[k]; }
    E[t] = 10 * Math.log10(tot + 1e-12); hf[t] = h / (tot + 1e-12); lo[t] = l / (tot + 1e-12); cen[t] = c / (tot + 1e-12);
    const bands = new Float64Array(nb);
    for (let b = 0; b < nb; b++) { let v = 0; for (let k = edges[b]; k < Math.max(edges[b] + 1, edges[b + 1]); k++) v += P[k]; bands[b] = Math.log10(v + 1e-9); }
    if (prevBands) { let f = 0; for (let b = 0; b < nb; b++) f += Math.abs(bands[b] - prevBands[b]); flux[t] = f; }
    prevBands = bands;
  }
  const sorted = [...E].sort((a, b) => a - b), floor = sorted[Math.floor(T * 0.05)], top = sorted[Math.min(T - 1, Math.floor(T * 0.97))];
  const e = E.map(v => clamp((v - floor) / Math.max(top - floor, 6), 0, 1));
  const fluxSorted = [...flux].sort((a, b) => a - b), f95 = fluxSorted[Math.floor(T * 0.95)] || 1;
  const fluxN = flux.map(v => clamp(v / f95, 0, 1));
  const { f0, cmnd } = pitchTrack(x, T, e);
  const v = Float64Array.from(cmnd, (c, t) => (e[t] < 0.08 ? 0 : clamp(1 - c, 0, 1)));
  const voiced = [...f0].filter(q => q > 0).sort((a, b) => a - b), f0med = voiced.length ? voiced[voiced.length >> 1] : 0;
  const formants = formantTrack(x, T, e, f0med);
  return { T, f0med, E, e, hf, hl: hf.map(h => clamp((Math.log10(h + 1e-4) + 3) / 3, 0, 1)), lo, cen, flux: fluxN, f0, v, formants, floor, top };
}

/* YIN pitch tracking on an 8 kHz copy of the signal. Each frame offers several period candidates; dynamic programming then picks the
   smoothest plausible path, which avoids most octave jumps. Returns F0 (Hz, 0 = unvoiced) and the best CMND value per frame. */
function pitchTrack(x, T, e) {
  const lp = biquad('lp', 3400, 0.707), y16 = filter(filter(x, lp), lp), n8 = Math.floor(y16.length / 2), y = new Float32Array(n8);
  for (let i = 0; i < n8; i++) y[i] = y16[2 * i];
  const fs = FS / 2, W = 320, tmin = Math.floor(fs / 500), tmax = Math.ceil(fs / 60);
  const cands = new Array(T), cmnd = new Float64Array(T).fill(1), cm = new Float64Array(tmax + 2);
  for (let t = 0; t < T; t++) {
    cands[t] = [];
    if (e[t] < 0.06) continue;
    const s = Math.round((t * HOP + WIN / 2) / 2 - W / 2);
    let sum = 0; cm[0] = 1;
    for (let tau = 1; tau <= tmax + 1; tau++) {
      let acc = 0;
      for (let j = 0; j < W; j++) { const df = (y[s + j] || 0) - (y[s + j + tau] || 0); acc += df * df; }
      sum += acc; cm[tau] = sum > 0 ? (acc * tau) / sum : 1;
    }
    for (let tau = tmin; tau <= tmax; tau++) {
      if (cm[tau] < 0.5 && cm[tau] < cm[tau - 1] && cm[tau] <= cm[tau + 1]) {
        const a = cm[tau - 1], b = cm[tau], c = cm[tau + 1], den = a - 2 * b + c, off = den > 0 ? clamp((0.5 * (a - c)) / den, -0.5, 0.5) : 0;
        cands[t].push({ f: fs / (tau + off), c: b });
      }
    }
    cands[t].sort((p, q) => p.c - q.c); cands[t] = cands[t].slice(0, 5);
    if (cands[t].length) cmnd[t] = cands[t][0].c;
  }
  // Rough median from confident frames, used as a weak prior
  const conf = []; for (let t = 0; t < T; t++) if (cands[t][0] && cands[t][0].c < 0.2) conf.push(cands[t][0].f);
  conf.sort((a, b) => a - b); const med = conf.length ? conf[Math.floor(conf.length / 2)] : 150;
  // Viterbi over candidates plus an "unvoiced" state (index = list length)
  const local = (t, k) => { const L = cands[t]; if (k === L.length) return e[t] < 0.12 ? 0 : 0.32; return L[k].c + 0.12 * Math.abs(Math.log2(L[k].f / med)) + (e[t] < 0.12 ? 0.5 : 0); };
  const trans = (t, k, j) => { const A = cands[t - 1], B = cands[t], av = j < A.length, bv = k < B.length; if (av && bv) return 1.0 * Math.abs(Math.log2(B[k].f / A[j].f)); return av !== bv ? 0.2 : 0; };
  let cost = Array.from({ length: cands[0].length + 1 }, (_, k) => local(0, k)); const back = [null];
  for (let t = 1; t < T; t++) {
    const n = cands[t].length + 1, nc = new Array(n), bp = new Int16Array(n);
    for (let k = 0; k < n; k++) { let best = Infinity, arg = 0; for (let j = 0; j < cost.length; j++) { const v = cost[j] + trans(t, k, j); if (v < best) { best = v; arg = j; } } nc[k] = best + local(t, k); bp[k] = arg; }
    cost = nc; back.push(bp);
  }
  const f0 = new Float64Array(T); let k = cost.indexOf(Math.min(...cost));
  for (let t = T - 1; t >= 0; t--) { if (k < cands[t].length && cands[t][k].c < 0.35) f0[t] = cands[t][k].f; if (t > 0) k = back[t][k]; }
  // Drop voiced runs shorter than 40 ms, then smooth lightly
  for (let t = 0; t < T;) { if (!f0[t]) { t++; continue; } let u = t; while (u < T && f0[u]) u++; if (u - t < 4) for (let q = t; q < u; q++) f0[q] = 0; t = u; }
  const sm = Float64Array.from(f0, (v, t) => { if (!v) return 0; const w = [f0[t - 1], v, f0[t + 1]].filter(q => q > 0).sort((a, b) => a - b); return w[Math.floor(w.length / 2)]; });
  return { f0: sm, cmnd, median: med };
}

/* Linear prediction (Levinson–Durbin) on one windowed frame; returns predictor coefficients a[0..p] with a[0] = 1. */
function lpc(frame, p) {
  const n = frame.length, r = new Float64Array(p + 1);
  for (let k = 0; k <= p; k++) { let s = 0; for (let i = k; i < n; i++) s += frame[i] * frame[i - k]; r[k] = s; }
  r[0] *= 1 + 1e-9; if (r[0] <= 0) return null;
  const a = new Float64Array(p + 1); a[0] = 1; let err = r[0];
  for (let i = 1; i <= p; i++) {
    let acc = r[i]; for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
    const k = -acc / err, prev = a.slice();
    for (let j = 1; j < i; j++) a[j] = prev[j] + k * prev[i - j];
    a[i] = k; err *= 1 - k * k; if (err <= 0) return null;
  }
  return { a, err };
}
const LPC_ORDER = 18, ENV_N = 1024;
/* LPC spectral envelope (dB, ENV_N/2 + 1 bins over 0–8 kHz) around time t (s). */
export function lpcEnvelope(x, t, len = WIN) {
  const s = Math.round(t * FS - len / 2), w = hamming(len), fr = new Float64Array(len);
  for (let i = 0; i < len; i++) { const a = x[s + i] || 0, b = x[s + i - 1] || 0; fr[i] = (a - 0.97 * b) * w[i]; }
  const L = lpc(fr, LPC_ORDER); if (!L) return null;
  const A = powerSpectrum(L.a, ENV_N), out = new Float64Array(A.length);
  for (let k = 0; k < A.length; k++) out[k] = 10 * Math.log10(L.err / (A[k] + 1e-12) + 1e-12);
  return out;
}
/* Pick formant frequencies (Hz) from an LPC envelope. */
export function pickFormants(env) {
  if (!env) return [0, 0, 0];
  const hz = FS / ENV_N, peaks = [];
  for (let k = 2; k < env.length - 1; k++) {
    const f = k * hz; if (f < 150 || f > 5000) continue;
    if (env[k] > env[k - 1] && env[k] >= env[k + 1]) {
      const den = env[k - 1] - 2 * env[k] + env[k + 1], off = den < 0 ? (0.5 * (env[k - 1] - env[k + 1])) / den : 0;
      let l = k, r = k; while (l > 0 && env[l] > env[k] - 3) l--; while (r < env.length - 1 && env[r] > env[k] - 3) r++;
      if ((r - l) * hz < 700) peaks.push((k + off) * hz);
    }
  }
  const F = [0, 0, 0]; let last = 0, i = 0;
  for (const f of peaks) { if (i > 2) break; if (f > last + (i ? 180 : 0)) { F[i++] = f; last = f; } }
  if (F[0] > 1300) return [0, 0, 0];
  return F;
}
/* Roots of the monic polynomial z^p + a1 z^(p−1) + … + ap (Durand–Kerner iteration). Returns [re, im] pairs. */
function polyRoots(a) {
  const p = a.length - 1, zr = new Float64Array(p), zi = new Float64Array(p);
  for (let k = 0; k < p; k++) { const ang = (2 * Math.PI * k) / p + 0.4; zr[k] = 0.9 * Math.cos(ang); zi[k] = 0.9 * Math.sin(ang); }
  for (let it = 0; it < 300; it++) {
    let delta = 0;
    for (let k = 0; k < p; k++) {
      let pr = 1, pi = 0;
      for (let j = 1; j <= p; j++) { const r = pr * zr[k] - pi * zi[k] + a[j], i = pr * zi[k] + pi * zr[k]; pr = r; pi = i; }
      let dr = 1, di = 0;
      for (let j = 0; j < p; j++) if (j !== k) { const ur = zr[k] - zr[j], ui = zi[k] - zi[j], r = dr * ur - di * ui, i = dr * ui + di * ur; dr = r; di = i; }
      const den = dr * dr + di * di || 1e-30, qr = (pr * dr + pi * di) / den, qi = (pi * dr - pr * di) / den;
      zr[k] -= qr; zi[k] -= qi; delta = Math.max(delta, Math.abs(qr) + Math.abs(qi));
    }
    if (delta < 1e-12) break;
  }
  return Array.from(zr, (r, k) => [r, zi[k]]);
}
/* Resample to a lower rate (low-pass, then linear interpolation). */
function downsample(x, fsOut) {
  const lp = biquad('lp', fsOut * 0.45, 0.707), y = filter(filter(filter(filter(x, lp), lp).reverse(), lp), lp).reverse(), r = FS / fsOut, n = Math.floor(x.length / r), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = i * r, k = Math.floor(p), f = p - k; out[i] = (y[k] || 0) * (1 - f) + (y[k + 1] || 0) * f; }
  return out;
}
/* Formants F1–F3 at time t from the downsampled signal y (rate fsr): poles of a 10th-order linear predictor, as in Praat. */
function formantsAt(y, fsr, t) {
  const len = Math.round(0.03 * fsr), s = Math.round(t * fsr - len / 2), w = hamming(len), fr = new Float64Array(len);
  for (let i = 0; i < len; i++) { const a = y[s + i] || 0, b = y[s + i - 1] || 0; fr[i] = (a - 0.94 * b) * w[i]; }
  const L = lpc(fr, 10); if (!L) return [0, 0, 0];
  const poles = polyRoots(L.a).filter(([, im]) => im > 0).map(([re, im]) => ({ f: (Math.atan2(im, re) * fsr) / (2 * Math.PI), bw: (-Math.log(Math.hypot(re, im)) * fsr) / Math.PI }))
    .filter(p => p.f > 120 && p.f < fsr / 2 - 100 && p.bw < 450).sort((a, b) => a.f - b.f);
  const F = [0, 0, 0], lim = [[150, 1200], [500, 3400], [1400, 4600]]; let k = 0;
  for (const p of poles) { if (k > 2) break; if (p.f >= lim[k][0] && p.f <= lim[k][1] && (k === 0 || p.f > F[k - 1] + 150)) F[k++] = p.f; else if (k > 0 && p.f > lim[k][1]) break; }
  return F;
}
function formantTrack(x, T, e, f0med) {
  const ceiling = f0med > 165 ? 5500 : 5000, fsr = 2 * ceiling, y = downsample(x, fsr);
  const F = [new Float64Array(T), new Float64Array(T), new Float64Array(T)];
  for (let t = 0; t < T; t++) {
    if (e[t] < 0.25) continue;
    const f = formantsAt(y, fsr, frameTime(t));
    for (let k = 0; k < 3; k++) F[k][t] = f[k];
  }
  const smooth = F.map(arr => Float64Array.from(arr, (v, t) => {
    if (!v) return 0;
    const w = []; for (let k = -2; k <= 2; k++) if (arr[t + k] > 0) w.push(arr[t + k]);
    w.sort((a, b) => a - b); return w[Math.floor(w.length / 2)];
  }));
  smooth.signal = { y, fsr, ceiling };
  return smooth;
}
/* Formants at time t using the same method as the tracks (for the spectrum view). */
export function formantsAtTime(feat, t) { const s = feat.formants.signal; return formantsAt(s.y, s.fsr, t); }

/* ——— Spectrogram for display ——— */
/* kind 'wide' (5 ms window) or 'narrow' (40 ms window); 5 ms hop. Returns dB values, cols × bins. */
export function spectrogram(x, kind = 'wide') {
  const hop = 80, win = kind === 'wide' ? 96 : 640, nfft = kind === 'wide' ? 512 : 1024, bins = nfft / 2 + 1, w = hann(win);
  const pe = new Float32Array(x.length); for (let i = 0; i < x.length; i++) pe[i] = x[i] - 0.95 * (i ? x[i - 1] : 0);
  const cols = Math.max(1, Math.floor(x.length / hop)), data = new Float32Array(cols * bins), fr = new Float64Array(win), P = new Float64Array(bins);
  let max = -Infinity;
  for (let c = 0; c < cols; c++) {
    const s = c * hop + hop / 2 - win / 2;
    for (let i = 0; i < win; i++) fr[i] = (pe[s + i] || 0) * w[i];
    powerSpectrum(fr, nfft, P);
    for (let k = 0; k < bins; k++) { const v = 10 * Math.log10(P[k] + 1e-12); data[c * bins + k] = v; if (v > max) max = v; }
  }
  return { cols, bins, hop, nfft, data, max, dt: hop / FS };
}
/* Power spectrum (dB) of a 40 ms Hann window centered at t. */
export function spectrumAt(x, t, len = 640, nfft = 1024) {
  const s = Math.round(t * FS - len / 2), w = hann(len), fr = new Float64Array(len);
  for (let i = 0; i < len; i++) { const a = x[s + i] || 0, b = x[s + i - 1] || 0; fr[i] = (a - 0.95 * b) * w[i]; }
  return powerSpectrum(fr, nfft).map(v => 10 * Math.log10(v + 1e-12));
}

/* ——— Auditory filterbank ——— */
export const erbRate = f => 21.4 * Math.log10(1 + 0.00437 * f);
export const erbInv = r => (Math.pow(10, r / 21.4) - 1) / 0.00437;
/* Band-pass biquad whose response, after two forward–backward passes, is −6 dB at the band edges (so neighboring bands sum to about flat). */
const bandFilter = (lo, hi) => { const fc = Math.sqrt(lo * hi); return biquad('bp', fc, (0.644 * fc) / (hi - lo)); };
/* Split x into n bands equally spaced on the ERB (cochlear) scale between 80 Hz and 7 kHz. Each band has its signal and a smooth envelope. */
export function filterbank(x, n) {
  const r0 = erbRate(80), r1 = erbRate(7000), edges = Array.from({ length: n + 1 }, (_, i) => erbInv(r0 + ((r1 - r0) * i) / n));
  const env = biquad('lp', 30, 0.707);
  return Array.from({ length: n }, (_, i) => {
    const lo = edges[i], hi = edges[i + 1], fc = Math.sqrt(lo * hi), bp = bandFilter(lo, hi);
    const sig = filtfilt(filtfilt(x, bp), bp);
    const rect = sig.map(Math.abs), e = filtfilt(rect, env).map(v => Math.max(0, v * (Math.PI / 2)));
    let p = 0; for (const v of sig) p += v * v;
    return { lo, hi, fc, sig, env: e, rms: Math.sqrt(p / sig.length) };
  });
}
/* Magnitude response (dB) of one band filter at frequency f, for drawing the filterbank. */
export function bandResponse(band, f) {
  const bp = bandFilter(band.lo, band.hi), w = (2 * Math.PI * f) / FS;
  const re = (b0, b1, b2) => [b0 + b1 * Math.cos(w) + b2 * Math.cos(2 * w), -(b1 * Math.sin(w) + b2 * Math.sin(2 * w))];
  const [nr, ni] = re(bp.b0, bp.b1, bp.b2), [dr, di] = re(1, bp.a1, bp.a2);
  const m2 = (nr * nr + ni * ni) / (dr * dr + di * di);
  return 40 * Math.log10(m2 + 1e-12);   // |H|^4: two forward–backward passes
}
/* Noise vocoder: replace the fine structure in each chosen band with noise, keeping only its envelope (Shannon et al., 1995). */
export function vocode(bands, chosen, len, seed = 1) {
  let s = seed; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; };
  const out = new Float32Array(len);
  for (const i of chosen) {
    const b = bands[i], bp = bandFilter(b.lo, b.hi), noise = new Float32Array(len).map(rnd);
    const carrier = filtfilt(filtfilt(noise, bp), bp); let p = 0; for (const v of carrier) p += v * v;
    const g = 1 / Math.sqrt(p / len + 1e-12);
    for (let k = 0; k < len; k++) out[k] += b.env[k] * carrier[k] * g * 0.7071;
  }
  return out;
}

/* Envelope modulation spectrum (rhythm): the loudness contour (dB, compressed, slow trends removed) → smoothed spectrum from 0.5 to 16 Hz. */
export function modulationSpectrum(E, top) {
  const n0 = E.length, env = Array.from(E, v => clamp((v - (top - 45)) / 45, 0, 1)), half = 15;
  const hp = env.map((v, i) => { let s = 0, c = 0; for (let k = Math.max(0, i - half); k <= Math.min(n0 - 1, i + half); k++) { s += env[k]; c++; } return v - s / c; });
  const n = 4096, w = hann(n0), P = powerSpectrum(hp.map((v, i) => v * w[i]), n), df = 100 / n, sig = 0.15 / df;
  const sm = (k0) => { let s = 0, ws = 0; for (let k = Math.max(0, Math.round(k0 - 3 * sig)); k <= Math.round(k0 + 3 * sig); k++) { const g = Math.exp(-0.5 * ((k - k0) / sig) ** 2); s += g * P[k]; ws += g; } return s / ws; };
  const out = []; for (let k = Math.ceil(0.5 / df); k <= 16 / df; k += 2) out.push([k * df, sm(k)]);
  const max = Math.max(...out.map(q => q[1])) || 1;
  return out.map(([f, p]) => [f, p / max]);
}

/* ——— Phonetics ——— */
/* ARPAbet → IPA, class, and articulatory description. */
const C = (ipa, voice, place, manner, ex) => ({ ipa, cls: manner === 'affricate' ? 'affricate' : manner.includes('approximant') ? 'approximant' : manner, voice, place, manner, ex });
const V = (ipa, height, back, round, ex, diph) => ({ ipa, cls: 'vowel', height, back, round, ex, diph });
export const PH = {
  AA: V('ɑ', 'open', 'back', false, 'father'), AE: V('æ', 'near-open', 'front', false, 'cat'), AH: V('ʌ', 'open-mid', 'back', false, 'but'),
  AO: V('ɔ', 'open-mid', 'back', true, 'thought'), AW: V('aʊ', 'open', 'central', false, 'now', true), AY: V('aɪ', 'open', 'central', false, 'my', true),
  EH: V('ɛ', 'open-mid', 'front', false, 'bed'), ER: V('ɝ', 'mid', 'central', false, 'bird'), EY: V('eɪ', 'close-mid', 'front', false, 'day', true),
  IH: V('ɪ', 'near-close', 'near-front', false, 'sit'), IY: V('i', 'close', 'front', false, 'see'), OW: V('oʊ', 'close-mid', 'back', true, 'go', true),
  OY: V('ɔɪ', 'open-mid', 'back', true, 'boy', true), UH: V('ʊ', 'near-close', 'near-back', true, 'book'), UW: V('u', 'close', 'back', true, 'blue'),
  B: C('b', true, 'bilabial', 'stop', 'bat'), CH: C('tʃ', false, 'postalveolar', 'affricate', 'chin'), D: C('d', true, 'alveolar', 'stop', 'dog'),
  DH: C('ð', true, 'dental', 'fricative', 'this'), F: C('f', false, 'labiodental', 'fricative', 'fan'), G: C('ɡ', true, 'velar', 'stop', 'go'),
  HH: C('h', false, 'glottal', 'fricative', 'hat'), JH: C('dʒ', true, 'postalveolar', 'affricate', 'jam'), K: C('k', false, 'velar', 'stop', 'cat'),
  L: C('l', true, 'alveolar', 'lateral approximant', 'leg'), M: C('m', true, 'bilabial', 'nasal', 'man'), N: C('n', true, 'alveolar', 'nasal', 'no'),
  NG: C('ŋ', true, 'velar', 'nasal', 'sing'), P: C('p', false, 'bilabial', 'stop', 'pen'), R: C('ɹ', true, 'alveolar', 'approximant', 'red'),
  S: C('s', false, 'alveolar', 'fricative', 'sun'), SH: C('ʃ', false, 'postalveolar', 'fricative', 'ship'), T: C('t', false, 'alveolar', 'stop', 'top'),
  TH: C('θ', false, 'dental', 'fricative', 'thin'), V: C('v', true, 'labiodental', 'fricative', 'van'), W: C('w', true, 'labial-velar', 'approximant', 'wet'),
  Y: C('j', true, 'palatal', 'approximant', 'yes'), Z: C('z', true, 'alveolar', 'fricative', 'zoo'), ZH: C('ʒ', true, 'postalveolar', 'fricative', 'vision'),
};
export const CLASSES = ['vowel', 'stop', 'affricate', 'fricative', 'nasal', 'approximant'];
export const CLASS_NAME = { vowel: 'vowels', stop: 'stops', affricate: 'affricates', fricative: 'fricatives', nasal: 'nasals', approximant: 'approximants', sil: 'pauses' };
/* IPA for an ARPAbet phone with optional stress digit. */
export function ipaOf(arpa, stress) {
  if (arpa === 'AH' && stress === 0) return 'ə';
  if (arpa === 'ER' && stress === 0) return 'ɚ';
  return PH[arpa].ipa;
}
export function describe(arpa, stress) {
  const p = PH[arpa];
  if (p.cls === 'vowel') {
    if (arpa === 'AH' && stress === 0) return 'mid central vowel (schwa)';
    if (arpa === 'ER') return stress === 0 ? 'r-colored schwa' : 'r-colored mid central vowel';
    if (p.diph) return `diphthong: a glide from one vowel to another`;
    return `${p.height} ${p.back} ${p.round ? 'rounded' : 'unrounded'} vowel`;
  }
  const voice = ['nasal', 'approximant', 'lateral approximant'].includes(p.manner) ? 'voiced' : p.voice ? 'voiced' : 'voiceless';
  return `${voice} ${p.place} ${p.manner}`;
}

/* ——— Text ——— */
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'x x twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
export function numberToWords(n) {
  n = Math.floor(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
  if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + numberToWords(n % 100) : '');
  if (n < 1e6) return numberToWords(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + numberToWords(n % 1000) : '');
  return String(n).split('').map(d => ONES[+d]).join(' ');
}
/* Split text into words: [{ display, key }]. Numbers become words; punctuation is dropped. */
export function tokenize(text) {
  const out = [];
  const clean = String(text).replace(/[’‘]/g, "'").replace(/[–—-]+/g, ' ');
  for (const m of clean.matchAll(/[A-Za-z0-9']+/g)) {
    let w = m[0].replace(/^'+|'+$/g, ''); if (!w) continue;
    if (/^\d+$/.test(w)) { const s = w.length === 4 && +w >= 1100 && +w < 2000 ? numberToWords(+w.slice(0, 2)) + ' ' + (+w.slice(2) ? numberToWords(+w.slice(2)) : 'hundred') : numberToWords(+w);
      for (const p of s.split(' ')) out.push({ display: p, key: p }); continue; }
    if (/\d/.test(w)) w = w.replace(/\d/g, '');
    if (w) out.push({ display: w, key: w.toLowerCase() });
  }
  return out;
}
/* Parse the compact CMU dictionary text ("word PH PH PH" per line). */
export function parseDict(txt) {
  const m = new Map();
  for (const line of txt.split('\n')) { const i = line.indexOf(' '); if (i > 0) m.set(line.slice(0, i), line.slice(i + 1)); }
  return m;
}
/* Rough letter-to-sound rules for words that are not in the dictionary. */
const LTS = [
  ['tion', 'SH AH0 N'], ['sion', 'ZH AH0 N'], ['ough', 'AO1'], ['augh', 'AO1'], ['igh', 'AY1'], ['tch', 'CH'], ['dge', 'JH'], ['sch', 'S K'],
  ['ch', 'CH'], ['sh', 'SH'], ['th', 'TH'], ['ph', 'F'], ['wh', 'W'], ['ck', 'K'], ['ng', 'NG'], ['qu', 'K W'], ['kn', 'N'], ['wr', 'R'],
  ['ee', 'IY1'], ['ea', 'IY1'], ['oo', 'UW1'], ['ou', 'AW1'], ['ow', 'OW1'], ['oa', 'OW1'], ['ai', 'EY1'], ['ay', 'EY1'], ['oi', 'OY1'], ['oy', 'OY1'],
  ['au', 'AO1'], ['aw', 'AO1'], ['ie', 'IY1'], ['ei', 'EY1'], ['ue', 'UW1'], ['ew', 'UW1'], ['er', 'ER0'], ['ar', 'AA1 R'], ['or', 'AO1 R'], ['ir', 'ER1'], ['ur', 'ER1'],
  ['a', 'AE1'], ['e', 'EH1'], ['i', 'IH1'], ['o', 'AA1'], ['u', 'AH1'], ['y', 'IY0'], ['b', 'B'], ['c', 'K'], ['d', 'D'], ['f', 'F'], ['g', 'G'], ['h', 'HH'],
  ['j', 'JH'], ['k', 'K'], ['l', 'L'], ['m', 'M'], ['n', 'N'], ['p', 'P'], ['q', 'K'], ['r', 'R'], ['s', 'S'], ['t', 'T'], ['v', 'V'], ['w', 'W'], ['x', 'K S'], ['z', 'Z'],
];
export function letterToSound(word) {
  let w = word.toLowerCase().replace(/[^a-z]/g, ''); if (w.length > 3 && w.endsWith('e') && !/[aeiouy]e$/.test(w)) w = w.slice(0, -1);
  const out = []; let i = 0;
  while (i < w.length) {
    const r = LTS.find(([g]) => w.startsWith(g, i)); if (!r) { i++; continue; }
    if (r[0] === 'y' && i === 0) out.push('Y'); else if (r[0] === 'c' && /[eiy]/.test(w[i + 1] || '')) out.push('S'); else if (r[0] === 'g' && /[eiy]/.test(w[i + 1] || '')) out.push('JH');
    else if (out.length && out[out.length - 1] === r[1]) { /* doubled letter */ } else out.push(r[1]);
    i += r[0].length;
  }
  // Keep only the first stressed vowel as primary; reduce the rest
  let seen = false;
  return out.join(' ').split(' ').map(p => { const m = p.match(/^([A-Z]+)([012])$/); if (!m) return p; if (m[2] === '1') { if (seen) return m[1] + '0'; seen = true; } return p; }).join(' ');
}
/* Pronunciation for one word key: { phones: ['K', 'AA1', ...], source: 'dict' | 'guess' }. */
export function pronounce(key, dict) {
  if (dict.has(key)) return { phones: dict.get(key).split(' '), source: 'dict' };
  const pos = key.match(/^(.+?)('s|s')$/);
  if (pos && dict.has(pos[1])) {
    const ph = dict.get(pos[1]).split(' '), last = ph[ph.length - 1].replace(/\d/, '');
    return { phones: [...ph, ...(['S', 'Z', 'SH', 'ZH', 'CH', 'JH'].includes(last) ? ['IH0', 'Z'] : ['P', 'T', 'K', 'F', 'TH'].includes(last) ? ['S'] : ['Z'])], source: 'dict' };
  }
  return { phones: letterToSound(key).split(' ').filter(Boolean), source: 'guess' };
}
/* Syllabify an ARPAbet phone list by the maximal-onset principle. Returns [{ phones: [indices], stress }]. */
const ONSETS = new Set(['P R', 'P L', 'B R', 'B L', 'T R', 'D R', 'K R', 'K L', 'G R', 'G L', 'F R', 'F L', 'TH R', 'SH R', 'S P', 'S T', 'S K', 'S M', 'S N', 'S L', 'S W', 'S F',
  'K W', 'T W', 'D W', 'G W', 'TH W', 'P Y', 'B Y', 'F Y', 'M Y', 'K Y', 'V Y', 'HH Y', 'S P R', 'S T R', 'S K R', 'S P L', 'S K W', 'S K Y', 'S P Y']);
const legalOnset = c => c.length === 0 || (c.length === 1 && c[0] !== 'NG') || ONSETS.has(c.join(' '));
export function syllabify(phones) {
  const base = phones.map(p => p.replace(/\d/, '')), nuclei = phones.map((p, i) => (/\d/.test(p) ? i : -1)).filter(i => i >= 0);
  if (!nuclei.length) return [{ phones: phones.map((_, i) => i), stress: 0 }];
  const sylls = nuclei.map(n => ({ phones: [n], stress: +phones[n].slice(-1) }));
  for (let k = 0; k <= nuclei.length; k++) {
    const a = k === 0 ? -1 : nuclei[k - 1], b = k === nuclei.length ? phones.length : nuclei[k], cl = [];
    for (let i = a + 1; i < b; i++) cl.push(i);
    if (k === 0) { sylls[0].phones.unshift(...cl); continue; }
    if (k === nuclei.length) { sylls[k - 1].phones.push(...cl); continue; }
    let split = 0; while (split < cl.length && !legalOnset(cl.slice(split).map(i => base[i]))) split++;
    sylls[k - 1].phones.push(...cl.slice(0, split)); sylls[k].phones.unshift(...cl.slice(split));
  }
  sylls.forEach(s => s.phones.sort((x, y) => x - y));
  return sylls;
}

/* ——— Forced alignment ——— */
/* Acoustic class of each phone for the aligner, with typical feature values [energy, voicing, high-frequency noise, low-frequency share] as [mean, sd]. */
const EM = {
  sil: [[0.03, 0.1], [0.05, 0.3], null, null],      // null = this feature doesn't matter for silence
  vowel: [[0.8, 0.18], [0.9, 0.2], [0.15, 0.2], [0.5, 0.3]],
  rvowel: [[0.62, 0.22], [0.85, 0.25], [0.2, 0.22], [0.55, 0.3]],
  approx: [[0.6, 0.2], [0.85, 0.22], [0.15, 0.2], [0.68, 0.25]],
  nasal: [[0.52, 0.2], [0.85, 0.22], [0.12, 0.2], [0.85, 0.15]],
  sib: [[0.42, 0.2], [0.08, 0.25], [0.88, 0.15], [0.08, 0.2]],
  vsib: [[0.45, 0.2], [0.45, 0.35], [0.75, 0.2], [0.3, 0.3]],
  wfric: [[0.2, 0.18], [0.12, 0.3], [0.55, 0.3], [0.3, 0.35]],
  vfric: [[0.4, 0.2], [0.55, 0.35], [0.5, 0.3], [0.5, 0.35]],
  dh: [[0.45, 0.25], [0.65, 0.35], [0.35, 0.3], [0.6, 0.3]],
  stop: [[0.18, 0.2], [0.12, 0.3], [0.55, 0.35], [0.3, 0.4]],
  vstop: [[0.3, 0.22], [0.5, 0.35], [0.35, 0.35], [0.6, 0.35]],
  affr: [[0.35, 0.2], [0.15, 0.3], [0.8, 0.2], [0.12, 0.25]],
  vaffr: [[0.38, 0.2], [0.4, 0.35], [0.72, 0.25], [0.25, 0.3]],
};
/* Score of a feature a class doesn't care about: what a typical good match (|z| ≈ 1, sd ≈ 0.25) scores. */
const DONT_CARE = -0.5 - Math.log(0.25);
/* Typical duration (frames of 10 ms) and minimum duration per aligner class. */
const DUR = { vowel: [12, 3], rvowel: [6, 2], diph: [15, 4], approx: [6, 2], nasal: [7, 3], sib: [11, 4], vsib: [8, 3], wfric: [8, 3], vfric: [6, 2], dh: [4, 2], stop: [8, 3], vstop: [6, 2], affr: [11, 4], vaffr: [9, 3] };
function acClass(arpa, stress) {
  const p = PH[arpa];
  if (p.cls === 'vowel') return { em: stress === 0 ? 'rvowel' : 'vowel', dur: p.diph ? 'diph' : stress === 0 ? 'rvowel' : 'vowel' };
  const map = { S: 'sib', SH: 'sib', Z: 'vsib', ZH: 'vsib', F: 'wfric', TH: 'wfric', HH: 'wfric', V: 'vfric', DH: 'dh', P: 'stop', T: 'stop', K: 'stop', B: 'vstop', D: 'vstop', G: 'vstop', CH: 'affr', JH: 'vaffr', M: 'nasal', N: 'nasal', NG: 'nasal', L: 'approx', R: 'approx', W: 'approx', Y: 'approx' };
  const c = map[arpa]; return { em: c, dur: c };
}
/* Align words (each with ARPAbet phones) to the audio features. priors: optional [{ start, end }] per word (seconds), e.g. from speech recognition.
   Returns { words: [{ start, end, phones: [{ arpa, stress, start, end }] }], pauses: [{ start, end }] }. */
export function align(feat, words, priors = null) {
  const T = feat.T, feats = [feat.e, feat.v, feat.hl, feat.lo], names = Object.keys(EM), cum = {};
  for (const c of names) {
    const m = EM[c], arr = new Float64Array(T + 1);
    for (let t = 0; t < T; t++) {
      let s = 0; for (let k = 0; k < 4; k++) { if (!m[k]) { s += DONT_CARE; continue; } const z = (feats[k][t] - m[k][0]) / m[k][1]; s += -0.5 * z * z - Math.log(m[k][1]); }
      arr[t + 1] = arr[t] + s;
    }
    cum[c] = arr;
  }
  // Token sequence: optional silence, then each word's phones with optional silences between words
  const tokens = [{ sil: true, edge: true }];
  words.forEach((w, wi) => {
    w.phones.forEach((p, pi) => { const m = p.match(/^([A-Z]+)([012])?$/), arpa = m[1], stress = m[2] == null ? null : +m[2]; tokens.push({ arpa, stress, wi, first: pi === 0, last: pi === w.phones.length - 1, ...acClass(arpa, stress) }); });
    tokens.push({ sil: true, edge: wi === words.length - 1 });
  });
  let speech = 0; for (let t = 0; t < T; t++) if (feat.e[t] > 0.22) speech++;
  const sumMean = tokens.reduce((a, k) => a + (k.sil ? 0 : DUR[k.dur][0]), 0) || 1;
  const rate = clamp(speech / sumMean, 0.55, 1.9);
  const WD = 4, BETA = 3, GAMMA = 1.5, SIL_PEN = -3;
  const pf = priors ? priors.map(p => ({ s: Math.round((p.start * FS - WIN / 2) / HOP), e: Math.round((p.end * FS - WIN / 2) / HOP) })) : null;
  const run = relax => {
    const NEG = -1e18, back = [];
    let prev = new Float64Array(T + 1).fill(NEG); prev[0] = 0;
    for (const tk of tokens) {
      const cur = new Float64Array(T + 1).fill(NEG), bp = new Int32Array(T + 1).fill(-1);
      let dmin, dmax, mu, C;
      if (tk.sil) { C = cum.sil; dmin = relax ? 1 : 4; dmax = tk.edge ? T : 250; }
      else { const d = DUR[tk.dur]; mu = d[0] * rate; dmin = relax ? 1 : Math.max(1, Math.round(d[1] * Math.min(1, rate))); dmax = Math.max(dmin + 2, Math.min(70, Math.round(mu * 3.5))); C = cum[tk.em]; }
      const lnmu = Math.log(mu || 1);
      for (let t = 1; t <= T; t++) {
        let best = NEG, arg = -1; const hi = Math.min(dmax, t);
        for (let d = dmin; d <= hi; d++) {
          const s = t - d, p = prev[s]; if (p <= -1e17) continue;
          let sc = p + C[t] - C[s] + BETA * (s > 0 ? feat.flux[s] : 0);
          if (tk.sil) sc += SIL_PEN; else { const z = (Math.log(d) - lnmu) / 0.45; sc -= WD * 0.5 * z * z; }
          if (pf && !tk.sil && tk.first) sc -= GAMMA * Math.min(8, Math.max(0, Math.abs(s - pf[tk.wi].s) - 5) / 5);
          if (pf && !tk.sil && tk.last) sc -= GAMMA * Math.min(8, Math.max(0, Math.abs(t - pf[tk.wi].e) - 5) / 5);
          if (sc > best) { best = sc; arg = s; }
        }
        cur[t] = best; bp[t] = arg;
      }
      if (tk.sil) for (let t = 0; t <= T; t++) if (prev[t] > cur[t]) { cur[t] = prev[t]; bp[t] = -2; }
      back.push(bp); prev = cur;
    }
    if (prev[T] <= -1e17) return null;
    const segs = new Array(tokens.length); let t = T;
    for (let i = tokens.length - 1; i >= 0; i--) { const s = back[i][t]; if (s === -2) { segs[i] = null; continue; } segs[i] = [s, t]; t = s; }
    return segs;
  };
  const segs = run(false) || run(true);
  const out = words.map(() => ({ phones: [] })), pauses = [];
  if (!segs) return { words: out, pauses, rate };
  tokens.forEach((tk, i) => {
    const sg = segs[i]; if (!sg) return;
    const start = boundaryTime(sg[0]), end = boundaryTime(sg[1]);
    if (tk.sil) { if (end - start >= 0.1) pauses.push({ start, end, edge: !!tk.edge && (i === 0 || i === tokens.length - 1) }); return; }
    out[tk.wi].phones.push({ arpa: tk.arpa, stress: tk.stress, start, end });
  });
  out.forEach(w => { if (w.phones.length) { w.start = w.phones[0].start; w.end = w.phones[w.phones.length - 1].end; } });
  return { words: out, pauses, rate };
}

/* ——— Export formats ——— */
export function encodeWav(x, fs = FS) {
  const buf = new ArrayBuffer(44 + x.length * 2), dv = new DataView(buf), str = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); dv.setUint32(4, 36 + x.length * 2, true); str(8, 'WAVE'); str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, fs, true); dv.setUint32(28, fs * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) dv.setInt16(44 + i * 2, clamp(Math.round(x[i] * 32767), -32768, 32767), true);
  return buf;
}
/* Praat TextGrid with interval tiers. tiers: [{ name, intervals: [{ start, end, text }] }] (gaps are filled with empty intervals). */
export function textGrid(dur, tiers) {
  const r = v => (+v.toFixed(4)).toString(), lines = ['File type = "ooTextFile"', 'Object class = "TextGrid"', '', 'xmin = 0', `xmax = ${r(dur)}`, 'tiers? <exists>', `size = ${tiers.length}`, 'item []:'];
  tiers.forEach((tier, ti) => {
    const iv = []; let t = 0;
    for (const x of tier.intervals) { if (x.start > t + 1e-4) iv.push({ start: t, end: x.start, text: '' }); iv.push(x); t = x.end; }
    if (t < dur - 1e-4) iv.push({ start: t, end: dur, text: '' });
    lines.push(`    item [${ti + 1}]:`, '        class = "IntervalTier"', `        name = "${tier.name}"`, '        xmin = 0', `        xmax = ${r(dur)}`, `        intervals: size = ${iv.length}`);
    iv.forEach((x, i) => lines.push(`        intervals [${i + 1}]:`, `            xmin = ${r(x.start)}`, `            xmax = ${r(x.end)}`, `            text = "${String(x.text).replace(/"/g, '""')}"`));
  });
  return lines.join('\n') + '\n';
}
