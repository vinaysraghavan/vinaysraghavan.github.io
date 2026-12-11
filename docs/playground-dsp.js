/* Signal playground: pure signal-processing helpers (no DOM). Signals are Float64Arrays. */
export const TAU = 2 * Math.PI;
export const MAX_SAMPLES = 1 << 20;

/* ——— Random numbers ——— */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export function gaussian(rand) {
  let spare = null;
  return () => {
    if (spare !== null) { const s = spare; spare = null; return s; }
    let u, v, s;
    do { u = 2 * rand() - 1; v = 2 * rand() - 1; s = u * u + v * v; } while (s >= 1 || s === 0);
    const m = Math.sqrt(-2 * Math.log(s) / s);
    spare = v * m; return u * m;
  };
}
export const nextPow2 = n => { let p = 1; while (p < n) p *= 2; return p; };
export const prevPow2 = n => { let p = 1; while (p * 2 <= n) p *= 2; return p; };

/* ——— FFT (in place, radix 2) ——— */
const twiddles = new Map();
function tw(n) {
  let t = twiddles.get(n);
  if (!t) {
    const c = new Float64Array(n / 2), s = new Float64Array(n / 2);
    for (let k = 0; k < n / 2; k++) { c[k] = Math.cos(TAU * k / n); s[k] = Math.sin(TAU * k / n); }
    t = { c, s }; twiddles.set(n, t);
    if (twiddles.size > 10) twiddles.delete(twiddles.keys().next().value);
  }
  return t;
}
export function fft(re, im, inverse = false) {
  const n = re.length; if (n <= 1) return;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  const { c, s } = tw(n), sg = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0, t = 0; k < half; k++, t += step) {
        const wr = c[t], wi = sg * s[t], a = i + k, b = a + half;
        const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

/* ——— Windows ——— */
export const WINDOWS = { rect: 'Rectangular (none)', hann: 'Hann', hamming: 'Hamming', blackman: 'Blackman', flattop: 'Flat top', tukey: 'Tukey' };
export function windowFn(type, n, alpha = 0.5) {
  const w = new Float64Array(n);
  if (n === 1) { w[0] = 1; return w; }
  const M = n - 1;
  for (let i = 0; i < n; i++) {
    const x = i / M, c1 = Math.cos(TAU * x);
    let v = 1;
    switch (type) {
      case 'hann': v = 0.5 - 0.5 * c1; break;
      case 'hamming': v = 0.54 - 0.46 * c1; break;
      case 'blackman': v = 0.42 - 0.5 * c1 + 0.08 * Math.cos(2 * TAU * x); break;
      case 'flattop': v = 0.21557895 - 0.41663158 * c1 + 0.277263158 * Math.cos(2 * TAU * x) - 0.083578947 * Math.cos(3 * TAU * x) + 0.006947368 * Math.cos(4 * TAU * x); break;
      case 'tukey': {
        const a = Math.min(1, Math.max(1e-6, alpha));
        if (x < a / 2) v = 0.5 * (1 - Math.cos(TAU * x / a));
        else if (x > 1 - a / 2) v = 0.5 * (1 - Math.cos(TAU * (1 - x) / a));
        break;
      }
    }
    w[i] = v;
  }
  return w;
}

/* ——— Basic statistics ——— */
export function power(x) { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return x.length ? s / x.length : 0; }
export function stats(x) {
  const n = x.length; let s = 0, s2 = 0, pk = 0;
  for (let i = 0; i < n; i++) { const v = x[i]; s += v; s2 += v * v; const a = Math.abs(v); if (a > pk) pk = a; }
  const mean = n ? s / n : 0, rms = n ? Math.sqrt(s2 / n) : 0;
  return { n, mean, rms, peak: pk, std: Math.sqrt(Math.max(0, (n ? s2 / n : 0) - mean * mean)) };
}
export function snrDb(x, clean) {
  if (!clean) return null;
  let ps = 0, pn = 0;
  for (let i = 0; i < x.length; i++) { ps += clean[i] * clean[i]; const d = x[i] - clean[i]; pn += d * d; }
  if (ps === 0) return null;
  if (pn <= ps * 1e-16) return Infinity;
  return 10 * Math.log10(ps / pn);
}

/* ——— Spectra ——— */
// One-sided amplitude spectrum, scaled so a sinusoid of amplitude A reads A (0 dB = amplitude 1).
export function amplitudeSpectrum(x, fs, win = 'hann', pad = 1, removeMean = false) {
  const n = x.length;
  let N = nextPow2(Math.max(2, n)) * pad;
  while (N > (1 << 21)) N /= 2;
  const L = Math.min(n, N), w = windowFn(win, L), re = new Float64Array(N), im = new Float64Array(N);
  let mean = 0; if (removeMean) { for (let i = 0; i < L; i++) mean += x[i]; mean /= L || 1; }
  let sw = 0;
  for (let i = 0; i < L; i++) { re[i] = (x[i] - mean) * w[i]; sw += w[i]; }
  fft(re, im);
  const m = N / 2 + 1, mag = new Float64Array(m);
  for (let k = 0; k < m; k++) mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]) * (k === 0 || k === N / 2 ? 1 : 2) / (sw || 1);
  return { mag, df: fs / N, fs, N, truncated: L < n };
}
export function peakFreq(spec, fmin = 0) {
  const { mag, df } = spec; let k0 = Math.max(1, Math.ceil(fmin / df)), best = -1, bk = -1;
  for (let k = k0; k < mag.length; k++) if (mag[k] > best) { best = mag[k]; bk = k; }
  if (bk < 0 || best <= 0) return null;
  let f = bk * df;
  if (bk > 0 && bk < mag.length - 1) {
    const a = Math.log(mag[bk - 1] + 1e-300), b = Math.log(mag[bk] + 1e-300), c = Math.log(mag[bk + 1] + 1e-300), d = a - 2 * b + c;
    if (d < 0) f = (bk + 0.5 * (a - c) / d) * df;
  }
  return { f, mag: best };
}
export function spectrogram(x, fs, L, overlap, maxFrames = 1400) {
  const n = x.length;
  L = Math.max(16, Math.min(L, prevPow2(Math.max(16, n))));
  let hop = Math.max(1, Math.round(L * (1 - overlap)));
  if (n < L) return null;
  let frames = Math.floor((n - L) / hop) + 1;
  if (frames > maxFrames) { hop = Math.ceil((n - L) / (maxFrames - 1)); frames = Math.floor((n - L) / hop) + 1; }
  const w = windowFn('hann', L), bins = L / 2 + 1, S = new Float32Array(frames * bins), re = new Float64Array(L), im = new Float64Array(L);
  let sw = 0; for (let i = 0; i < L; i++) sw += w[i];
  const sc = 2 / sw;
  let max = -Infinity;
  for (let f = 0; f < frames; f++) {
    const o = f * hop;
    for (let i = 0; i < L; i++) { re[i] = x[o + i] * w[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < bins; k++) {
      const v = 10 * Math.log10((re[k] * re[k] + im[k] * im[k]) * sc * sc + 1e-30);
      S[f * bins + k] = v; if (v > max) max = v;
    }
  }
  return { S, frames, bins, hop, L, fs, max, t0: L / 2 / fs, dt: hop / fs };
}
// Welch power spectral density (one-sided, units²/Hz), Hann windows with 50% overlap.
export function welch(x, fs, L) {
  const n = x.length;
  L = Math.max(16, Math.min(L, prevPow2(Math.max(16, n))));
  if (n < L) return null;
  const hop = L / 2, w = windowFn('hann', L), bins = L / 2 + 1, acc = new Float64Array(bins), re = new Float64Array(L), im = new Float64Array(L);
  let U = 0; for (let i = 0; i < L; i++) U += w[i] * w[i];
  let K = 0;
  for (let o = 0; o + L <= n; o += hop, K++) {
    for (let i = 0; i < L; i++) { re[i] = x[o + i] * w[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < bins; k++) acc[k] += re[k] * re[k] + im[k] * im[k];
  }
  const psd = new Float64Array(bins);
  for (let k = 0; k < bins; k++) psd[k] = acc[k] / (K * fs * U) * (k === 0 || k === bins - 1 ? 1 : 2);
  return { psd, df: fs / L, K, L };
}
export function autocorr(x, maxLag) {
  const n = x.length, N = nextPow2(2 * n), re = new Float64Array(N), im = new Float64Array(N);
  let m = 0; for (let i = 0; i < n; i++) m += x[i]; m /= n || 1;
  for (let i = 0; i < n; i++) re[i] = x[i] - m;
  fft(re, im);
  for (let k = 0; k < N; k++) { re[k] = re[k] * re[k] + im[k] * im[k]; im[k] = 0; }
  fft(re, im, true);
  const L = Math.min(maxLag, n - 1), r = new Float64Array(L + 1), r0 = re[0] || 1;
  for (let k = 0; k <= L; k++) r[k] = re[k] / r0;
  return r;
}
// Magnitude of the analytic signal (Hilbert transform via the FFT).
export function envelope(x) {
  const n = x.length, N = nextPow2(n), re = new Float64Array(N), im = new Float64Array(N);
  re.set(x); fft(re, im);
  for (let k = 1; k < N / 2; k++) { re[k] *= 2; im[k] *= 2; }
  for (let k = N / 2 + 1; k < N; k++) { re[k] = 0; im[k] = 0; }
  fft(re, im, true);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) y[i] = Math.sqrt(re[i] * re[i] + im[i] * im[i]);
  return y;
}
// Band-limited change of rate by a power-of-two factor (used for playback). factor > 1 upsamples.
export function resamplePow2(x, factor) {
  const n = x.length, N = nextPow2(n), M = Math.round(N * factor);
  const re = new Float64Array(N), im = new Float64Array(N); re.set(x); fft(re, im);
  const R = new Float64Array(M), I = new Float64Array(M), h = Math.min(N, M) / 2;
  for (let k = 0; k < h; k++) { R[k] = re[k]; I[k] = im[k]; if (k > 0) { R[M - k] = re[N - k]; I[M - k] = im[N - k]; } }
  R[h] = re[h] / 2 * (M > N ? 1 : 2); I[h] = 0; if (M > N) R[M - h] = re[h] / 2;
  fft(R, I, true);
  const out = new Float64Array(Math.round(n * factor));
  for (let i = 0; i < out.length; i++) out[i] = R[i] * M / N;
  return out;
}

/* ——— Colored noise: power spectrum ∝ 1/f^beta (0 white, 1 pink, 2 brown), unit standard deviation ——— */
export function coloredNoise(n, beta, rand) {
  const g = gaussian(rand);
  if (beta === 0) { const y = new Float64Array(n); for (let i = 0; i < n; i++) y[i] = g(); return y; }
  const N = nextPow2(n), re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = g();
  fft(re, im);
  for (let k = 0; k < N; k++) {
    const f = Math.min(k, N - k), s = f === 0 ? 0 : Math.pow(f, -beta / 2);
    re[k] *= s; im[k] *= s;
  }
  fft(re, im, true);
  const y = re.slice(0, n), st = stats(y), sd = st.std || 1;
  for (let i = 0; i < n; i++) y[i] = (y[i] - st.mean) / sd;
  return y;
}

/* ——— Complex helpers for filter design ——— */
const Cx = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1]],
  mul: (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]],
  div: (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; },
  scale: (a, k) => [a[0] * k, a[1] * k],
  sqrt: a => { const r = Math.hypot(a[0], a[1]); return [Math.sqrt(Math.max(0, (r + a[0]) / 2)), (a[1] < 0 ? -1 : 1) * Math.sqrt(Math.max(0, (r - a[0]) / 2))]; },
  abs: a => Math.hypot(a[0], a[1]),
};
// Evaluate one second-order section at a point z on the unit circle.
function evalSection(s, z) {
  const zi = [z[0], -z[1]], zi2 = Cx.mul(zi, zi);
  const num = Cx.add(Cx.add([s[0], 0], Cx.scale(zi, s[1])), Cx.scale(zi2, s[2]));
  const den = Cx.add(Cx.add([s[3], 0], Cx.scale(zi, s[4])), Cx.scale(zi2, s[5]));
  return Cx.div(num, den);
}
function pairRoots(roots) {
  const eps = 1e-10;
  const cpx = roots.filter(r => r[1] > eps), real = roots.filter(r => Math.abs(r[1]) <= eps).map(r => r[0]).sort((a, b) => a - b);
  const out = cpx.map(r => [1, -2 * r[0], r[0] * r[0] + r[1] * r[1]]);
  let i = 0, j = real.length - 1;
  while (i < j) { out.push([1, -(real[i] + real[j]), real[i] * real[j]]); i++; j--; }
  if (i === j) out.push([1, -real[i], 0]);
  return out;
}

/* Butterworth IIR by the bilinear transform with prewarping, as cascaded biquads.
   type: lp | hp | bp | bs. Band filters have 2N poles. Returns { sos, poles, zeros } (digital). */
export function butter(N, type, f1, f2, fs) {
  const fs2 = 2 * fs, warp = f => fs2 * Math.tan(Math.PI * f / fs);
  const proto = [];
  for (let k = 0; k < N; k++) { const th = Math.PI * (2 * k + N + 1) / (2 * N); proto.push([Math.cos(th), Math.sin(th)]); }
  let poles = [], zeros = [], W0 = 0;
  if (type === 'lp') { const W = warp(f1); poles = proto.map(p => Cx.scale(p, W)); }
  else if (type === 'hp') { const W = warp(f1); poles = proto.map(p => Cx.div([W, 0], p)); zeros = proto.map(() => [0, 0]); }
  else {
    const W1 = warp(f1), W2 = warp(f2), bw = W2 - W1; W0 = Math.sqrt(W1 * W2);
    for (const p of proto) {
      const pb = type === 'bp' ? Cx.scale(p, bw / 2) : Cx.div([bw / 2, 0], p);
      const d = Cx.sqrt(Cx.sub(Cx.mul(pb, pb), [W0 * W0, 0]));
      poles.push(Cx.add(pb, d), Cx.sub(pb, d));
    }
    zeros = type === 'bp' ? proto.map(() => [0, 0]) : [...proto.map(() => [0, W0]), ...proto.map(() => [0, -W0])];
  }
  const bil = s => Cx.div(Cx.add([fs2, 0], s), Cx.sub([fs2, 0], s));
  const zp = poles.map(bil), zz = zeros.map(bil);
  while (zz.length < zp.length) zz.push([-1, 0]);
  const A = pairRoots(zp), B = pairRoots(zz);
  let ref = [1, 0];
  if (type === 'hp') ref = [-1, 0];
  if (type === 'bp') { const w = 2 * Math.atan(W0 / fs2); ref = [Math.cos(w), Math.sin(w)]; }
  const sos = A.map((a, i) => {
    const s = [...B[i], ...a], H = evalSection(s, ref);
    const g = type === 'bp' ? 1 / Cx.abs(H) : 1 / H[0];
    s[0] *= g; s[1] *= g; s[2] *= g;
    return s;
  });
  return { sos, poles: zp, zeros: zz };
}
// Second-order notch (RBJ cookbook) at f0 with quality factor Q.
export function notchSection(f0, Q, fs) {
  const w0 = TAU * f0 / fs, al = Math.sin(w0) / (2 * Q), c = Math.cos(w0), a0 = 1 + al;
  return [1 / a0, -2 * c / a0, 1 / a0, 1, -2 * c / a0, (1 - al) / a0];
}
export function sosRoots(sos) {
  const roots = (c0, c1, c2) => {
    if (Math.abs(c2) < 1e-300 && Math.abs(c0) > 0) return Math.abs(c1) < 1e-300 ? [] : [[-c1 / c0, 0]];
    const d = c1 * c1 - 4 * c0 * c2;
    if (d >= 0) { const s = Math.sqrt(d); return [[(-c1 + s) / (2 * c0), 0], [(-c1 - s) / (2 * c0), 0]]; }
    const s = Math.sqrt(-d); return [[-c1 / (2 * c0), s / (2 * c0)], [-c1 / (2 * c0), -s / (2 * c0)]];
  };
  const poles = [], zeros = [];
  for (const s of sos) {
    poles.push(...roots(s[3], s[4], s[5]));
    const z = s[0] !== 0 ? roots(s[0], s[1], s[2]) : (s[1] !== 0 ? [[-s[2] / s[1], 0]] : []);
    zeros.push(...z);
    // order bookkeeping: a section with fewer zeros than poles has zeros at the origin
    const pc = s[5] !== 0 ? 2 : s[4] !== 0 ? 1 : 0;
    for (let k = z.length; k < pc; k++) zeros.push([0, 0]);
  }
  return { poles, zeros };
}

/* ——— Filtering ——— */
// Cascade of biquads, transposed direct form II. init: start in the steady state for the first sample.
export function sosfilt(sos, x, init = false) {
  const y = Float64Array.from(x), n = y.length;
  for (const [b0, b1, b2, , a1, a2] of sos) {
    let z1 = 0, z2 = 0;
    if (init && n) {
      const u = y[0], den = 1 + a1 + a2;
      const g = Math.abs(den) > 1e-12 ? (b0 + b1 + b2) / den : 0;
      z1 = (g - b0) * u; z2 = (b2 - a2 * g) * u;
    }
    for (let i = 0; i < n; i++) {
      const xi = y[i], yi = b0 * xi + z1;
      z1 = b1 * xi - a1 * yi + z2;
      z2 = b2 * xi - a2 * yi;
      y[i] = yi;
    }
  }
  return y;
}
// Forward then backward: zero phase, squared magnitude. Edges padded by odd reflection.
export function sosfiltfilt(sos, x) {
  const n = x.length; if (n < 3) return Float64Array.from(x);
  const pad = Math.min(n - 1, 3 * (2 * sos.length + 1) * 4);
  const ext = new Float64Array(n + 2 * pad);
  for (let i = 0; i < pad; i++) ext[i] = 2 * x[0] - x[pad - i];
  ext.set(x, pad);
  for (let j = 0; j < pad; j++) ext[pad + n + j] = 2 * x[n - 1] - x[n - 2 - j];
  let y = sosfilt(sos, ext, true); y.reverse();
  y = sosfilt(sos, y, true); y.reverse();
  return y.slice(pad, pad + n);
}
// Causal FIR filtering, y[n] = Σ h[k] x[n−k]; direct for short filters, FFT for long ones.
export function firFilter(x, h) {
  const n = x.length, m = h.length;
  if (n * m < 4e6) {
    const y = new Float64Array(n);
    for (let i = 0; i < n; i++) { let s = 0; const kmax = Math.min(m - 1, i); for (let k = 0; k <= kmax; k++) s += h[k] * x[i - k]; y[i] = s; }
    return y;
  }
  const N = nextPow2(n + m - 1), ar = new Float64Array(N), ai = new Float64Array(N), br = new Float64Array(N), bi = new Float64Array(N);
  ar.set(x); br.set(h); fft(ar, ai); fft(br, bi);
  for (let k = 0; k < N; k++) { const r = ar[k] * br[k] - ai[k] * bi[k]; ai[k] = ar[k] * bi[k] + ai[k] * br[k]; ar[k] = r; }
  fft(ar, ai, true);
  return ar.slice(0, n);
}
// Windowed-sinc FIR design (odd length, linear phase).
export function firDesign(taps, type, f1, f2, fs, win = 'hamming', alpha = 0.5) {
  if (taps % 2 === 0) taps++;
  const M = taps - 1, w = windowFn(win, taps, alpha);
  const lp = fc => { const wc = 2 * fc / fs; return Float64Array.from({ length: taps }, (_, i) => { const t = i - M / 2; return t === 0 ? wc : Math.sin(Math.PI * wc * t) / (Math.PI * t); }); };
  let h;
  if (type === 'lp') h = lp(f1);
  else if (type === 'hp') { h = lp(f1).map(v => -v); h[M / 2] += 1; }
  else { const a = lp(f1), b = lp(f2); h = b.map((v, i) => v - a[i]); if (type === 'bs') { h = h.map(v => -v); h[M / 2] += 1; } }
  for (let i = 0; i < taps; i++) h[i] *= w[i];
  const fref = type === 'lp' || type === 'bs' ? 0 : type === 'hp' ? fs / 2 : (f1 + f2) / 2;
  const g = Math.hypot(...firResponseAt(h, fref, fs));
  if (g > 0) for (let i = 0; i < taps; i++) h[i] /= g;
  return h;
}
function firResponseAt(h, f, fs) {
  const w = TAU * f / fs; let re = 0, im = 0;
  for (let k = 0; k < h.length; k++) { re += h[k] * Math.cos(w * k); im -= h[k] * Math.sin(w * k); }
  return [re, im];
}
/* Frequency response at the given frequencies.
   resp: { sos } or { fir } with optional zeroPhase (squared magnitude, zero phase) and shift (samples of delay removed). */
export function freqResponse(resp, freqs, fs) {
  const n = freqs.length, mag = new Float64Array(n), ph = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const w = TAU * freqs[i] / fs, z = [Math.cos(w), Math.sin(w)];
    let H = [1, 0];
    if (resp.sos) for (const s of resp.sos) H = Cx.mul(H, evalSection(s, z));
    if (resp.fir) H = Cx.mul(H, firResponseAt(resp.fir, freqs[i], fs));
    if (resp.gain) H = Cx.scale(H, resp.gain);
    let m = Cx.abs(H), p = Math.atan2(H[1], H[0]);
    if (resp.shift) p += w * resp.shift;
    if (resp.zeroPhase) { m = m * m; p = 0; }
    mag[i] = m; ph[i] = p;
  }
  for (let i = 1; i < n; i++) { let d = ph[i] - ph[i - 1]; while (d > Math.PI) { ph[i] -= TAU; d -= TAU; } while (d < -Math.PI) { ph[i] += TAU; d += TAU; } }
  return { mag, ph };
}

/* ——— Other operations ——— */
export function medianFilter(x, w) {
  const n = x.length, h = w >> 1, y = new Float64Array(n), win = [];
  const ins = v => { let lo = 0, hi = win.length; while (lo < hi) { const m = (lo + hi) >> 1; if (win[m] < v) lo = m + 1; else hi = m; } win.splice(lo, 0, v); };
  const del = v => { let lo = 0, hi = win.length; while (lo < hi) { const m = (lo + hi) >> 1; if (win[m] < v) lo = m + 1; else hi = m; } win.splice(lo, 1); };
  for (let i = 0; i <= Math.min(h, n - 1); i++) ins(x[i]);
  for (let i = 0; i < n; i++) {
    const L = win.length; y[i] = L % 2 ? win[L >> 1] : 0.5 * (win[L / 2 - 1] + win[L / 2]);
    if (i + h + 1 < n) ins(x[i + h + 1]);
    if (i - h >= 0) del(x[i - h]);
  }
  return y;
}
export function movingAverage(x, L, centered) {
  const n = x.length, y = new Float64Array(n); let s = 0;
  if (!centered) { for (let i = 0; i < n; i++) { s += x[i]; if (i >= L) s -= x[i - L]; y[i] = s / L; } return y; }
  // centered: window [i − h, i − h + L − 1]; near the edges, average only the samples that exist
  const h = Math.floor((L - 1) / 2), P = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) P[i + 1] = P[i] + x[i];
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - h), b = Math.min(n - 1, i - h + L - 1); y[i] = (P[b + 1] - P[a]) / (b - a + 1); }
  return y;
}
export function detrend(x, linear) {
  const n = x.length, y = new Float64Array(n); if (!n) return y;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sx += i; sy += x[i]; sxx += i * i; sxy += i * x[i]; }
  const my = sy / n;
  if (!linear || n < 2) { for (let i = 0; i < n; i++) y[i] = x[i] - my; return y; }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx), icpt = (sy - slope * sx) / n;
  for (let i = 0; i < n; i++) y[i] = x[i] - (icpt + slope * i);
  return y;
}
