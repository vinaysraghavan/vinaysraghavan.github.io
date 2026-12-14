/* Interactive Introduction to Biosignal Processing syllabus: one demo per class. Requires course.js. */
(() => {
  'use strict';
  const { TAU, C, clamp, range, linspace, round, mulberry32, prep, seg, plot, legend, cmap, fft, magSpec, windowFn, freqz, lfilter, filtfilt, biquad, TOOLS } = window.Course;

  /* ——— Small helpers ——— */
  const sum = a => { let s = 0; for (const v of a) s += v; return s; };
  const mean = a => (a.length ? sum(a) / a.length : 0);
  const sd = a => { if (a.length < 2) return 0; const m = mean(a); let s = 0; for (const v of a) s += (v - m) ** 2; return Math.sqrt(s / (a.length - 1)); };
  const rms = a => Math.sqrt(mean(Array.from(a, v => v * v)));
  const quantile = (a, q) => { if (!a.length) return NaN; const b = Array.from(a).sort((x, y) => x - y), i = clamp(q, 0, 1) * (b.length - 1), lo = Math.floor(i); return b[lo] + (b[Math.min(lo + 1, b.length - 1)] - b[lo]) * (i - lo); };
  const median = a => quantile(a, 0.5);
  const randn = r => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(TAU * r());
  const gauss = (t, mu, s) => Math.exp(-0.5 * ((t - mu) / s) ** 2);
  const fmtv = v => (!Number.isFinite(v) ? '–' : Math.abs(v) >= 100 ? round(v, 0) : Math.abs(v) >= 10 ? round(v, 1) : round(v, 2)).toString();
  const reseed = { type: 'button', label: '↻ New noise', click: T => { T.seed = (T.seed || 1) + 1; T.draw(); } };
  const rng = (T, k = 1) => mulberry32((T.seed || 1) * 7919 + k);
  const cache = new Map();
  /* Memoize expensive simulations by a key string (keep keys small: parameters, not arrays). Oldest entries are dropped. */
  const memo = (key, fn) => { if (!cache.has(key)) { if (cache.size > 60) cache.delete(cache.keys().next().value); cache.set(key, fn()); } return cache.get(key); };
  function text(c, s, x, y, o = {}) {
    c.font = `${o.weight || ''} ${o.size || 12}px system-ui, -apple-system, sans-serif`;
    c.fillStyle = o.color || C.ink; c.textAlign = o.align || 'left'; c.textBaseline = o.base || 'middle';
    c.fillText(s, x, y);
  }
  /* Shade x-intervals [[a, b], ...] on a plot (call inside plot's after(c, X, Y)). */
  function shade(c, X, Y, spans, color, alpha = 0.15, ylim) {
    c.save(); c.globalAlpha = alpha; c.fillStyle = color;
    const y0 = ylim ? Y(ylim[1]) : 0, y1 = ylim ? Y(ylim[0]) : c.canvas.height;
    for (const [a, b] of spans) c.fillRect(X(a), y0, X(b) - X(a), y1 - y0);
    c.restore();
  }
  const vline = (c, X, Y, x, ylim, color = C.muted, dash = [3, 3]) => { c.save(); c.strokeStyle = color; c.setLineDash(dash); c.lineWidth = 1; seg(c, X(x), Y(ylim[0]), X(x), Y(ylim[1])); c.restore(); };
  const minmax = (a, pad = 0.08) => { let lo = Infinity, hi = -Infinity; for (const v of a) { if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } } if (!Number.isFinite(lo)) return [-1, 1]; if (hi - lo < 1e-12) { lo -= 1; hi += 1; } const p = (hi - lo) * pad; return [lo - p, hi + p]; };
  /* Every k-th point, so long signals draw quickly (keeps peaks by taking min and max per block). */
  function thin(t, x, maxPts = 1600) {
    const n = x.length; if (n <= maxPts) return { x: Array.from(t), y: Array.from(x) };
    const blk = Math.ceil(n / (maxPts / 2)), xs = [], ys = [];
    for (let i = 0; i < n; i += blk) {
      let a = i, b = i; for (let j = i; j < Math.min(n, i + blk); j++) { if (x[j] < x[a]) a = j; if (x[j] > x[b]) b = j; }
      const [p, q] = a < b ? [a, b] : [b, a]; xs.push(t[p], t[q]); ys.push(x[p], x[q]);
    }
    return { x: xs, y: ys };
  }
  const tAxis = (n, fs, t0 = 0) => Float64Array.from({ length: n }, (_, i) => t0 + i / fs);

  /* ——— Filters (all zero-phase unless the name says causal) ——— */
  /* Butterworth-like cascade of biquads: order 2·stages. type 'lowpass' | 'highpass'. */
  function butterSos(type, fc, fs, stages = 2) {
    const n = 2 * stages, out = [];
    for (let k = 0; k < stages; k++) { const Q = 1 / (2 * Math.cos(Math.PI * (2 * k + 1) / (2 * n))); out.push(biquad(type, clamp(fc, 1e-3, fs * 0.49), fs, Q)); }
    return out;
  }
  const sosfilt = (sos, x) => sos.reduce((y, s) => lfilter(s.b, s.a, y), Float64Array.from(x));
  const sosfiltfilt = (sos, x, pad = 200) => sos.reduce((y, s) => filtfilt(s.b, s.a, y, pad), Float64Array.from(x));
  const lowpass = (x, fc, fs, stages = 2) => sosfiltfilt(butterSos('lowpass', fc, fs, stages), x, Math.round(3 * fs / fc));
  const highpass = (x, fc, fs, stages = 1) => sosfiltfilt(butterSos('highpass', fc, fs, stages), x, Math.min(x.length - 1, Math.round(3 * fs / fc)));
  const bandpass = (x, lo, hi, fs, stages = 2) => highpass(lowpass(x, hi, fs, stages), lo, fs, stages);
  const notch = (x, f0, fs, Q = 30) => { const q = biquad('notch', f0, fs, Q); return filtfilt(q.b, q.a, x, Math.round(fs)); };
  /* Centered moving average of odd length L. */
  function movavg(x, L) {
    L = Math.max(1, Math.round(L) | 1); const h = L >> 1, n = x.length, y = new Float64Array(n), cs = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) cs[i + 1] = cs[i] + x[i];
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - h), b = Math.min(n, i + h + 1); y[i] = (cs[b] - cs[a]) / (b - a); }
    return y;
  }
  /* Linear interpolation of (tx, x) at times tq. */
  function interp(tx, x, tq) {
    const out = new Float64Array(tq.length); let j = 0;
    for (let i = 0; i < tq.length; i++) {
      const t = tq[i];
      while (j < tx.length - 2 && tx[j + 1] < t) j++;
      const f = tx[j + 1] === tx[j] ? 0 : clamp((t - tx[j]) / (tx[j + 1] - tx[j]), 0, 1);
      out[i] = x[j] + f * (x[j + 1] - x[j]);
    }
    return out;
  }
  /* Welch power spectral density (Hann windows, 50% overlap). Returns { f, p } with p in units²/Hz. */
  function welch(x, fs, segLen = 256) {
    let L = 1; while (L * 2 <= Math.min(segLen, x.length)) L *= 2;
    const w = windowFn('hann', L), U = sum(w.map(v => v * v)), step = L >> 1, P = new Float64Array(L / 2 + 1); let K = 0;
    for (let s = 0; s + L <= x.length; s += step) {
      const seg_ = x.slice(s, s + L), m = mean(seg_), re = new Float64Array(L), im = new Float64Array(L);
      for (let i = 0; i < L; i++) re[i] = (seg_[i] - m) * w[i];
      fft(re, im);
      for (let k = 0; k <= L / 2; k++) P[k] += (re[k] * re[k] + im[k] * im[k]) / (fs * U) * (k > 0 && k < L / 2 ? 2 : 1);
      K++;
    }
    return { f: range(L / 2 + 1, k => k * fs / L), p: Array.from(P, v => v / Math.max(1, K)) };
  }
  const bandPower = ({ f, p }, lo, hi) => { let s = 0; const df = f[1] - f[0]; for (let k = 0; k < f.length; k++) if (f[k] >= lo && f[k] < hi) s += p[k] * df; return s; };
  /* Local maxima above a threshold, at least minDist samples apart (the larger peak wins). */
  function findPeaks(x, thr, minDist) {
    const cand = [];
    for (let i = 1; i < x.length - 1; i++) if (x[i] > thr && x[i] >= x[i - 1] && x[i] > x[i + 1]) cand.push(i);
    cand.sort((a, b) => x[b] - x[a]);
    const taken = new Uint8Array(x.length), out = [];
    for (const i of cand) {
      let ok = true; for (let j = Math.max(0, i - minDist + 1); j < Math.min(x.length, i + minDist); j++) if (taken[j]) { ok = false; break; }
      if (ok) { taken[i] = 1; out.push(i); }
    }
    return out.sort((a, b) => a - b);
  }
  /* Match detections to true events within a tolerance (samples): returns { tp, fp, fn, se, ppv }. */
  function score(det, truth, tol) {
    const used = new Uint8Array(det.length); let tp = 0;
    for (const t of truth) { let best = -1, bd = tol + 1; det.forEach((d, i) => { if (!used[i] && Math.abs(d - t) <= tol && Math.abs(d - t) < bd) { bd = Math.abs(d - t); best = i; } }); if (best >= 0) { used[best] = 1; tp++; } }
    const fp = det.length - tp, fn = truth.length - tp;
    return { tp, fp, fn, se: truth.length ? tp / truth.length : NaN, ppv: det.length ? tp / det.length : NaN };
  }

  /* ——— Synthetic physiology ———
     All generators are deterministic for a given seed, so a demo redraws the same signal until "New noise" is pressed. */

  /* Beat-to-beat (RR) intervals in seconds, at beat times. Heart rate hr (bpm); respiratory sinus arrhythmia rsa (s, peak) at breathing rate br (breaths/min);
     a slower ~0.1 Hz (Mayer wave) component lf (s); random beat-to-beat noise (s); optional ectopic beats (fraction). */
  function rrSeries({ hr = 65, dur = 60, rsa = 0.04, br = 15, lf = 0.03, noise = 0.012, ectopic = 0, af = false, seed = 1 } = {}) {
    const r = mulberry32(seed), rr = [], kind = []; let t = 0, e = 0; const m = 60 / hr, ph = r() * TAU;
    while (t < dur + 2) {
      let v;
      if (af) v = m * (0.65 + 0.7 * r()) + 0.04 * randn(r); // irregularly irregular
      else { e = 0.6 * e + noise * randn(r); v = m + rsa * Math.sin(TAU * br / 60 * t) + lf * Math.sin(TAU * 0.1 * t + ph) + e; }
      let k = 'N';
      if (!af && ectopic > 0 && rr.length > 2 && kind[kind.length - 1] === 'N' && r() < ectopic) { v = m * 0.62; k = 'V'; }
      else if (kind[kind.length - 1] === 'V') v = 2 * m - rr[rr.length - 1]; // compensatory pause
      v = Math.max(0.28, v); rr.push(v); kind.push(k); t += v;
    }
    return { rr, kind };
  }
  /* ECG (mV, lead II-like) from a sum of Gaussian waves per beat. RR intervals set the beat times; the QT interval follows Bazett's rule (QT = qtc·√RR).
     Options: pr, qrs (s), qtc (s), amp (R height, mV), tAmp, stShift (mV), resp modulation of amplitude respAmp at br breaths/min, ventricular beats from kind 'V'.
     Returns { fs, t, x, r (R-peak sample indices), beats: [{ t, rr, qt, kind }] }. */
  function ecg({ fs = 250, dur = 10, rr = null, hr = 70, pr = 0.16, qrs = 0.09, qtc = 0.42, amp = 1.1, tAmp = 0.3, pAmp = 0.12, stShift = 0, respAmp = 0, br = 15, kind = null, t0 = 0.4 } = {}) {
    const n = Math.round(dur * fs), x = new Float64Array(n), beats = [], r = [];
    if (!rr) rr = range(Math.ceil(dur * hr / 60) + 3, () => 60 / hr);
    const qw = qrs / 9; // Q, R, S width parameter (QRS ≈ 9 widths)
    let tb = t0;
    for (let k = 0; k < rr.length && tb < dur + 1; k++) {
      const RR = rr[k], v = kind && kind[k] === 'V', qt = qtc * Math.sqrt(clamp(k ? rr[k - 1] : RR, 0.3, 2));
      const m = 1 + respAmp * Math.sin(TAU * br / 60 * tb);
      const waves = v
        ? [[-0.03, 0.035, -0.25 * amp], [0.02, 0.03, 1.25 * amp], [0.11, 0.045, -0.55 * amp], [qt - 0.02, 0.06, -0.45]] // wide, bizarre beat, no P wave
        : [[-qrs / 2 - pr + 0.05, 0.025, pAmp], [-2.2 * qw, qw, -0.12 * amp], [0, qw, amp], [2.4 * qw, qw, -0.25 * amp],
           [-qrs / 2 + qt - 0.115, 0.05, tAmp], [-qrs / 2 + 0.06, 0.04, stShift]];
      const lo = Math.max(0, Math.floor((tb - 0.5) * fs)), hi = Math.min(n, Math.ceil((tb + qt + 0.2) * fs));
      for (let i = lo; i < hi; i++) { const dt = i / fs - tb; let s = 0; for (const [mu, sg, a] of waves) s += a * gauss(dt, mu, sg); x[i] += m * s; }
      if (tb < dur) { r.push(Math.round(tb * fs)); beats.push({ t: tb, rr: RR, qt, kind: v ? 'V' : 'N' }); }
      tb += RR;
    }
    return { fs, t: tAxis(n, fs), x, r, beats };
  }
  /* Photoplethysmogram pulses following beat times (s): a systolic wave and a smaller reflected (dicrotic) wave, arriving pat seconds after each R peak.
     Returns { fs, t, x, feet (sample index of each pulse foot) }. x is the pulsatile (AC) part, peak about 1. */
  function ppg({ fs = 100, dur = 10, beatTimes, pat = 0.25, dicrotic = 0.35, stiff = 0.5 } = {}) {
    const n = Math.round(dur * fs), x = new Float64Array(n), feet = [];
    for (const tb of beatTimes) {
      const f0 = tb + pat; if (f0 > dur) break;
      if (f0 >= 0) feet.push(Math.round(f0 * fs));
      const w = [[0.12, 0.055, 1], [0.12 + 0.18 + 0.08 * (1 - stiff), 0.07, dicrotic]];
      const lo = Math.max(0, Math.floor((f0 - 0.2) * fs)), hi = Math.min(n, Math.ceil((f0 + 1.2) * fs));
      for (let i = lo; i < hi; i++) { const dt = i / fs - f0; let s = 0; for (const [mu, sg, a] of w) s += a * gauss(dt, mu, sg); x[i] += s; }
    }
    return { fs, t: tAxis(n, fs), x, feet };
  }
  /* Breathing (arbitrary units, inhalation positive) at br breaths/min with slight cycle-to-cycle variation. */
  function breathing({ fs = 25, dur = 60, br = 15, seed = 3, irregular = 0.08 } = {}) {
    const r = mulberry32(seed), n = Math.round(dur * fs), x = new Float64Array(n); let ph = 0, f = br / 60, a = 1;
    for (let i = 0; i < n; i++) { if (ph > TAU) { ph -= TAU; f = br / 60 * (1 + irregular * randn(r)); a = 1 + irregular * randn(r); } x[i] = a * Math.sin(ph); ph += TAU * f / fs; }
    return { fs, t: tAxis(n, fs), x };
  }
  /* White noise shaped by a zero-phase band-pass: a quick model of surface EMG (interference pattern) or of a band-limited EEG rhythm. */
  function bandNoise(n, fs, lo, hi, seed, stages = 2) { const r = mulberry32(seed), w = Float64Array.from({ length: n }, () => randn(r)); const y = bandpass(w, lo, hi, fs, stages); const s = rms(y) || 1; return y.map(v => v / s); }
  /* Pink (1/f) noise, unit RMS, by summing octave-band noises (Voss-like). */
  function pink(n, fs, seed) {
    const r = mulberry32(seed), y = new Float64Array(n);
    for (let o = 0; o < 9; o++) { const hold = Math.max(1, 2 ** o), amp = Math.sqrt(hold); let v = 0; for (let i = 0; i < n; i++) { if (i % hold === 0) v = randn(r); y[i] += v / amp * Math.sqrt(hold); } }
    const m = mean(y); for (let i = 0; i < n; i++) y[i] -= m;
    const s = rms(y) || 1; return y.map(v => v / s);
  }
  /* Surface EMG (mV): band-limited noise times an activation envelope env(t) in 0..1; mdf shifts the spectrum (fatigue lowers it). */
  function emg({ fs = 1000, dur = 5, env = () => 1, mdf = 90, amp = 0.5, noise = 0.01, seed = 5 } = {}) {
    const n = Math.round(dur * fs), s = mdf / 90, base = bandNoise(n, fs, 20 * s, 220 * s, seed), r = mulberry32(seed + 1), x = new Float64Array(n), e = new Float64Array(n);
    for (let i = 0; i < n; i++) { e[i] = env(i / fs); x[i] = amp * e[i] * base[i] + noise * randn(r); }
    return { fs, t: tAxis(n, fs), x, env: e };
  }
  /* Resting EEG (µV): pink background plus an alpha rhythm whose amplitude waxes and wanes, and optional theta/beta. */
  function eeg({ fs = 250, dur = 10, alpha = 20, alphaF = 10, theta = 0, beta = 0, bg = 12, seed = 7 } = {}) {
    const n = Math.round(dur * fs), b = pink(n, fs, seed), a = bandNoise(n, fs, alphaF - 1, alphaF + 1, seed + 1, 2), th = bandNoise(n, fs, 4.5, 7.5, seed + 2), be = bandNoise(n, fs, 15, 25, seed + 3);
    const r = mulberry32(seed + 4), slow = lowpass(Float64Array.from({ length: n }, () => randn(r)), 0.3, fs, 1), ss = rms(slow) || 1;
    return { fs, t: tAxis(n, fs), x: Float64Array.from({ length: n }, (_, i) => bg * b[i] + alpha * Math.max(0, 1 + 0.6 * slow[i] / ss) * a[i] + theta * th[i] + beta * be[i]) };
  }
  /* Additive mains interference (fmains Hz) and baseline wander. */
  const mains = (t, amp, f = 60) => Float64Array.from(t, v => amp * Math.sin(TAU * f * v));
  const wander = (t, amp, seed = 9) => { const r = mulberry32(seed), p1 = r() * TAU, p2 = r() * TAU; return Float64Array.from(t, v => amp * (Math.sin(TAU * 0.25 * v + p1) + 0.6 * Math.sin(TAU * 0.07 * v + p2))); };
  const addNoise = (x, sdv, seed) => { const r = mulberry32(seed); return Float64Array.from(x, v => v + sdv * randn(r)); };
  const add = (...arrs) => Float64Array.from(arrs[0], (_, i) => arrs.reduce((s, a) => s + a[i], 0));

  /* A standard ECG strip plot with optional R-peak markers. */
  function strip(cv, t, x, o = {}) {
    const th = thin(t, x), ylim = o.ylim || minmax(x);
    return plot(cv, {
      xlim: o.xlim || [t[0], t[t.length - 1]], ylim, xlabel: o.xlabel ?? 'time (s)', ylabel: o.ylabel, ny: o.ny || 4,
      series: [{ x: th.x, y: th.y, color: o.color || C.accent, width: o.width || 1.3 }, ...(o.series || [])],
      legend: o.legend, after: o.after,
    });
  }

  /* ======================= Part 1: weeks 1–4 (sources, recording, noise and artifacts, waveform-preserving filters) ======================= */
  {
    /* ——— Local helpers ——— */
    const odd = v => (Math.round(v) | 1);
    const LOG_TICKS = [-2, -1, 0, 1, 2, 3];
    const logFmt = v => { const f = 10 ** v; return f >= 1 ? String(Math.round(f)) : String(+f.toPrecision(1)); };
    /* Complex response of b/a at normalized angular frequency w (rad/sample). */
    function resp(b, a, w) {
      let nr = 0, ni = 0, dr = 0, di = 0;
      for (let i = 0; i < b.length; i++) { nr += b[i] * Math.cos(w * i); ni -= b[i] * Math.sin(w * i); }
      for (let i = 0; i < a.length; i++) { dr += a[i] * Math.cos(w * i); di -= a[i] * Math.sin(w * i); }
      const den = dr * dr + di * di || 1e-300;
      return [(nr * dr + ni * di) / den, (ni * dr - nr * di) / den];
    }
    /* Group delay (samples) of a polynomial ratio b/a at w: Re(Σk·p_k·e^(−jwk) / Σp_k·e^(−jwk)) for b minus the same for a. */
    function gdPoly(p, w) {
      let r = 0, i_ = 0, kr = 0, ki = 0;
      for (let k = 0; k < p.length; k++) { const c = Math.cos(w * k), s = Math.sin(w * k); r += p[k] * c; i_ -= p[k] * s; kr += k * p[k] * c; ki -= k * p[k] * s; }
      const den = r * r + i_ * i_ || 1e-300; return (kr * r + ki * i_) / den;
    }
    const gdSos = (sos, w) => sos.reduce((g, s) => g + gdPoly(s.b, w) - gdPoly(s.a, w), 0);
    const magSos = (sos, w) => sos.reduce((m, s) => m * Math.hypot(...resp(s.b, s.a, w)), 1);
    /* First-order (single-pole RC-like) high-pass by the bilinear transform. */
    const hp1 = (fc, fs) => { const k = Math.tan(Math.PI * fc / fs); return { b: [1 / (1 + k), -1 / (1 + k)], a: [1, (k - 1) / (k + 1)] }; };
    /* Linear convolution by FFT; returns the first x.length samples (a causal FIR's output). */
    function fftconv(x, h) {
      let L = 1; while (L < x.length + h.length - 1) L *= 2;
      const xr = new Float64Array(L), xi = new Float64Array(L), hr = new Float64Array(L), hi = new Float64Array(L);
      xr.set(x); hr.set(h); fft(xr, xi); fft(hr, hi);
      for (let k = 0; k < L; k++) { const a = xr[k] * hr[k] - xi[k] * hi[k], b = xr[k] * hi[k] + xi[k] * hr[k]; xr[k] = a; xi[k] = -b; }
      fft(xr, xi);
      return Float64Array.from({ length: x.length }, (_, i) => xr[i] / L);
    }
    /* Windowed-sinc (Hamming) linear-phase FIR of odd length N; low-pass or high-pass (spectral inversion). */
    function firDesign(type, fc, fs, N) {
      const M = (N - 1) / 2, w = windowFn('hamming', N), h = new Float64Array(N), fn = fc / fs;
      for (let k = 0; k < N; k++) { const t = k - M; h[k] = (t === 0 ? 2 * fn : Math.sin(TAU * fn * t) / (Math.PI * t)) * w[k]; }
      const g = sum(h); for (let k = 0; k < N; k++) h[k] /= g;
      if (type === 'highpass') { for (let k = 0; k < N; k++) h[k] = -h[k]; h[M] += 1; }
      return h;
    }
    const firMag = (h, w) => { let r = 0, i_ = 0; for (let k = 0; k < h.length; k++) { r += h[k] * Math.cos(w * k); i_ -= h[k] * Math.sin(w * k); } return Math.hypot(r, i_); };
    const kurtosis = a => { const m = mean(a); let m2 = 0, m4 = 0; for (const v of a) { const d = (v - m) ** 2; m2 += d; m4 += d * d; } m2 /= a.length; m4 /= a.length; return m2 > 1e-14 ? m4 / (m2 * m2) : 0; };
    const variance = a => { const m = mean(a); let s = 0; for (const v of a) s += (v - m) ** 2; return a.length ? s / a.length : 0; };
    const db10 = v => 10 * Math.log10(Math.max(v, 1e-30));
    const fm = v => fmtv(v).replace(/^-/, '−'), f3 = v => (Math.abs(v) < 0.0005 ? '0.000' : `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(3)}`);
    const fmtAmp = mv => { const a = Math.abs(mv); return a >= 1000 ? `${fmtv(mv / 1000)} V` : a >= 1 ? `${fmtv(mv)} mV` : a >= 1e-3 ? `${fmtv(mv * 1000)} µV` : `${round(mv * 1e6, 1)} nV`; };
    const pct = v => `${Math.round(100 * v)}%`;
    function arrow(c, x0, y0, x1, y1, color, w = 2) {
      c.save(); c.strokeStyle = color; c.fillStyle = color; c.lineWidth = w; seg(c, x0, y0, x1, y1);
      const a = Math.atan2(y1 - y0, x1 - x0), L = Math.hypot(x1 - x0, y1 - y0); if (L > 4) { const hl = Math.min(9, L / 2);
        c.beginPath(); c.moveTo(x1, y1); c.lineTo(x1 - hl * Math.cos(a - 0.4), y1 - hl * Math.sin(a - 0.4)); c.lineTo(x1 - hl * Math.cos(a + 0.4), y1 - hl * Math.sin(a + 0.4)); c.closePath(); c.fill(); }
      c.restore();
    }
    /* Frequency (Hz) below which a fraction q of the power lies. */
    const powerQuantile = ({ f, p }, q) => { const tot = sum(p); let s = 0; for (let k = 0; k < f.length; k++) { s += p[k]; if (s >= q * tot) return f[k]; } return f[f.length - 1]; };

    /* ——— Simulated skin conductance (µS): tonic level, slow drift, and skin conductance responses (Bateman-shaped, rise ~1 s, slow recovery). ——— */
    function eda({ fs = 20, dur = 120, seed = 11 } = {}) {
      const r = mulberry32(seed), n = Math.round(dur * fs), x = new Float64Array(n), ons = [];
      for (let t = 3 + 6 * r(); t < dur; t += 8 + 14 * r()) ons.push([t, 0.08 + 0.7 * r() ** 2]);
      const peak = (() => { let m = 0; for (let t = 0; t < 20; t += 0.01) m = Math.max(m, Math.exp(-t / 4) - Math.exp(-t / 0.75)); return m; })();
      const ph = r() * TAU;
      for (let i = 0; i < n; i++) {
        const t = i / fs; let v = 4 + 0.6 * Math.sin(TAU * t / 150 + ph) + 0.15 * t / dur;
        for (const [t0, a] of ons) if (t > t0) v += a * (Math.exp(-(t - t0) / 4) - Math.exp(-(t - t0) / 0.75)) / peak;
        x[i] = v + 0.004 * randn(r);
      }
      return { fs, t: tAxis(n, fs), x };
    }
    /* Simulated wrist acceleration (g, one axis) while walking: part of gravity, arm swing at half the step rate, heel-strike harmonics, sensor noise. */
    function wristAcc({ fs = 50, dur = 30, seed = 13 } = {}) {
      const r = mulberry32(seed), n = Math.round(dur * fs), nz = bandNoise(n, fs, 0.5, 15, seed + 1), ph = r() * TAU, step = 1.8;
      return { fs, t: tAxis(n, fs), x: Float64Array.from({ length: n }, (_, i) => { const t = i / fs; return -0.6 + 0.3 * Math.sin(TAU * step / 2 * t + ph) + 0.15 * Math.sin(TAU * step * t + 2 * ph) + 0.07 * Math.sin(TAU * 2 * step * t) + 0.04 * Math.sin(TAU * 3 * step * t + ph) + 0.04 * nz[i] + 0.004 * randn(r); }) };
    }

    /* ================= 1.1 A tour of biosignals ================= */
    const SRC = {
      ecg: { short: '1 mV', name: 'ECG', unit: 'mV', show: 4, band: [0.05, 150], amp: '0.5–4 mV', ampV: 1e-3, bandTxt: '0.05–150 Hz recorded (diagnostic standard); most power 1–30 Hz',
        src: 'depolarization and repolarization of the heart muscle, seen at the skin as a moving current dipole',
        noise: 'baseline wander (breathing, movement), 50/60 Hz mains, muscle (EMG) noise, electrode motion' },
      emg: { short: '0.05–5 mV', name: 'Surface EMG', unit: 'mV', show: 2, band: [20, 450], amp: '0.05–5 mV', ampV: 1e-3, bandTxt: '20–450 Hz',
        src: 'action potentials of many motor units, summed under the electrodes', noise: 'movement artifact below 20 Hz, mains, ECG crosstalk on the trunk' },
      eeg: { short: '10–100 µV', name: 'EEG', unit: 'µV', show: 4, band: [0.5, 40], amp: '10–100 µV', ampV: 5e-5, bandTxt: '0.5–40 Hz for most uses (clinical systems record up to 70 Hz or more)',
        src: 'summed postsynaptic currents of millions of aligned cortical pyramidal cells', noise: 'eye blinks and movements, scalp muscle, mains, electrode pops, sweat' },
      ppg: { short: '1–2% of DC', name: 'PPG', unit: '% of DC light', show: 5, band: [0.5, 8], amp: 'pulse 0.5–5% of the steady light level', ampV: null, bandTxt: '0.5–8 Hz (pulse and its harmonics), plus slower breathing and vasomotor waves',
        src: 'each heartbeat swells the arterioles under the sensor, so more light is absorbed', noise: 'motion, ambient light, poor contact, cold hands (low perfusion), and a weaker pulse signal through darker skin, because melanin absorbs light (most at green wavelengths)' },
      eda: { short: '2–20 µS (+0.05–1)', name: 'Skin conductance', unit: 'µS', show: 40, band: [0.01, 1], amp: 'tonic level 2–20 µS; responses 0.05–1 µS', ampV: null, bandTxt: 'DC–1 Hz (responses rise in 1–3 s and recover over 5–10 s or more)',
        src: 'sweat glands, driven by the sympathetic nervous system, change the conductance of the skin', noise: 'movement and pressure on the electrodes, temperature, electrode drying' },
      resp: { short: '0.5 L', name: 'Breathing', unit: 'L (lung volume change)', show: 30, band: [0.1, 1], amp: 'tidal volume about 0.5 L at rest', ampV: null, bandTxt: '0.1–1 Hz (6–60 breaths/min)',
        src: 'chest and belly expand as the lungs fill (belt, impedance, or flow sensor)', noise: 'body movement, talking, posture changes' },
      acc: { short: '0.1–2 g', name: 'Wrist acceleration', unit: 'g', show: 5, band: [0.01, 20], amp: 'gravity (1 g, split among the axes) plus 0.1–2 g of movement', ampV: null, bandTxt: 'DC–20 Hz; walking 0.5–5 Hz',
        src: 'body movement plus the gravity vector, measured by a MEMS accelerometer', noise: 'sensor noise, loose strap, vibration' },
    };
    const srcSig = (k, seed) => memo(`src-${k}-${seed}`, () => {
      const b = seed * 31;
      let o;
      if (k === 'ecg') { const { rr } = rrSeries({ hr: 68, dur: 30, seed: b }); const e = ecg({ fs: 500, dur: 30, rr }); o = { ...e, x: addNoise(add(e.x, wander(e.t, 0.08, b + 1)), 0.01, b + 2) }; }
      else if (k === 'emg') { const burst = (t, a, c) => clamp(Math.min(t - a, c - t) / 0.2, 0, 1); o = emg({ fs: 1000, dur: 4, amp: 0.6, seed: b + 3, env: t => 0.1 + 0.9 * Math.max(burst(t, 0.4, 1.6), burst(t, 2.3, 3.6)) }); }
      else if (k === 'eeg') o = eeg({ fs: 250, dur: 30, alpha: 18, bg: 12, seed: b + 4 });
      else if (k === 'ppg') { const { rr } = rrSeries({ hr: 68, dur: 30, seed: b }); let t = 0.4; const bt = rr.map(v => { const u = t; t += v; return u; }); const p = ppg({ fs: 100, dur: 30, beatTimes: bt });
        const br = breathing({ fs: 100, dur: 30, br: 14, seed: b + 5 }); o = { ...p, x: addNoise(Float64Array.from(p.x, (v, i) => 1.5 * v + 0.25 * br.x[i]), 0.01, b + 6) }; }
      else if (k === 'eda') o = eda({ fs: 20, dur: 120, seed: b + 7 });
      else if (k === 'resp') { const br = breathing({ fs: 25, dur: 120, br: 14, seed: b + 8 }); o = { ...br, x: addNoise(br.x.map(v => 0.25 * v), 0.005, b + 9) }; }
      else o = wristAcc({ fs: 50, dur: 30, seed: b + 10 });
      let L = 64; while (L * 2 <= o.x.length / 3) L *= 2;
      return { ...o, spec: welch(o.x, o.fs, L) };
    });
    const ORDER = ['ecg', 'emg', 'eeg', 'ppg', 'eda', 'resp', 'acc'];
    const srcOpts = ORDER.map(k => [k, SRC[k].name]);
    function specSeries(sg, color, dash) {
      const pm = Math.max(...sg.spec.p.slice(1)), x = [], y = [];
      sg.spec.f.forEach((f, i) => { if (f > 0) { x.push(Math.log10(f)); y.push(db10(sg.spec.p[i] / pm)); } });
      return { x, y, color, width: 1.5, dash };
    }
    TOOLS.sources = {
      controls: [
        { k: 'sig', type: 'select', label: 'Signal', v: 'ecg', opts: srcOpts },
        { k: 'cmp', type: 'select', label: 'Compare spectrum with', v: 'emg', opts: [['none', 'none'], ...srcOpts] },
        reseed,
      ],
      canvases: [
        { id: 'time', label: 'A few seconds of the chosen signal, simulated: time (s) across, amplitude in its usual physical units up', h: 200 },
        { id: 'spec', label: 'Welch power spectrum in dB relative to its peak, on a log frequency axis: chosen signal (orange, its typical band shaded) and the comparison signal (teal dashed)', half: true, h: 240 },
        { id: 'bands', label: 'Typical frequency bands of all seven signals on the same log axis, with typical amplitudes: chosen (orange), comparison (teal), others (grey)', half: true, h: 240 },
      ],
      draw: (s, cv, T) => {
        const seed = T.seed || 1, S = SRC[s.sig], sg = srcSig(s.sig, seed), n = Math.min(sg.x.length, Math.round(S.show * sg.fs));
        const t0 = s.sig === 'eda' || s.sig === 'resp' ? 20 : 0.5, i0 = Math.min(sg.x.length - n, Math.round(t0 * sg.fs));
        const tt = sg.t.slice(i0, i0 + n), xx = sg.x.slice(i0, i0 + n);
        strip(cv.time, tt, xx, { ylabel: S.unit, ny: 5 });
        const cmp = s.cmp !== 'none' && s.cmp !== s.sig ? s.cmp : null, sc = cmp ? srcSig(cmp, seed) : null;
        plot(cv.spec, {
          xlim: [-2, 3], ylim: [-60, 3], xticks: LOG_TICKS, xfmt: logFmt, xlabel: 'frequency (Hz, log scale)', ylabel: 'dB re peak',
          series: [specSeries(sg, C.accent), ...(sc ? [specSeries(sc, C.c2, [5, 3])] : [])],
          after: (c, X, Y) => shade(c, X, Y, [[Math.log10(S.band[0]), Math.log10(S.band[1])]], C.accent, 0.12),
          legend: [[S.name, C.accent], ...(sc ? [[SRC[cmp].name, C.c2, [5, 3]]] : [])],
        });
        plot(cv.bands, {
          xlim: [-2, 3], ylim: [0, ORDER.length], xticks: LOG_TICKS, xfmt: logFmt, yticks: [], xlabel: 'frequency (Hz, log scale)',
          after: (c, X, Y) => ORDER.forEach((k, j) => {
            const B = SRC[k], y = ORDER.length - j - 0.5, col = k === s.sig ? C.accent : k === cmp ? C.c2 : C.muted;
            c.save(); c.globalAlpha = k === s.sig || k === cmp ? 0.55 : 0.25; c.fillStyle = col;
            // Bar in the lower part of the row, its label just above it, starting where the band starts (kept inside the plot).
            c.fillRect(X(Math.log10(B.band[0])), Y(y - 0.05), X(Math.log10(B.band[1])) - X(Math.log10(B.band[0])), Y(y - 0.4) - Y(y - 0.05)); c.restore();
            const lab = `${B.name}: ${B.short}`; c.font = '10.5px system-ui, -apple-system, sans-serif';
            const xl = clamp(X(Math.log10(B.band[0])), X(-2) + 2, X(3) - c.measureText(lab).width - 2);
            text(c, lab, xl, Y(y + 0.2), { size: 10.5, color: k === s.sig || k === cmp ? C.ink : C.muted });
          }),
        });
        const [lo, hi] = minmax(xx, 0), f90 = powerQuantile(sg.spec, 0.9);
        let txt = `Simulated ${S.name}: ${fmtv(hi - lo)} ${S.unit.split(' ')[0]} peak to peak, and 90% of its power (after removing the mean${s.sig === 'acc' ? ', which is gravity' : s.sig === 'eda' ? ', the tonic level' : ''}) lies below ${fmtv(f90)} Hz.`;
        const card = ` Typical ${S.name}: amplitude ${S.amp}; band ${S.bandTxt}. Source: ${S.src}. Main noise: ${S.noise}.`;
        if (sc) {
          const f90c = powerQuantile(sc.spec, 0.9), Sc = SRC[cmp];
          txt += ` ${Sc.name}: 90% of power below ${fmtv(f90c)} Hz, ${f90c > f90 ? fmtv(f90c / f90) + '× higher' : fmtv(f90 / f90c) + '× lower'} than ${S.name}.`;
          if (S.ampV && Sc.ampV) { const rat = Math.max(S.ampV, Sc.ampV) / Math.min(S.ampV, Sc.ampV);
            txt += rat < 3 ? ` Both are about ${fmtAmp(S.ampV * 1e3)} at the skin, so the same amplifier gain suits both; what differs is the band to keep.` : ` Typical voltage: ${S.name} ${fmtAmp(S.ampV * 1e3)} vs ${Sc.name} ${fmtAmp(Sc.ampV * 1e3)}, a ratio of ${fmtv(rat)} (${fmtv(20 * Math.log10(rat))} dB): they need very different amplifier gains.`; }
          else txt += ` These two are measured in different physical units (${S.unit.split(' ')[0]} vs ${Sc.unit.split(' ')[0]}), so only their bands can be compared directly.`;
        }
        T.out.textContent = txt + card;
      },
    };

    /* ================= 1.2 The ECG as a moving dipole ================= */
    /* Heart dipole in the frontal plane, hexaxial convention: 0° = patient's left, +90° = toward the feet. Components: [center s, width s, size mV, angle °]. */
    const LEADV = { I: 0, II: 60, III: 120, aVR: -150, aVL: -30, aVF: 90 };
    const dipoleComps = th => [[0.10, 0.022, 0.16, 55], [0.225, 0.009, 0.16, th + 160], [0.25, 0.012, 1.45, th], [0.275, 0.009, 0.16, th - 160], [0.55, 0.05, 0.35, th]];
    function dipoleAt(comps, t) {
      let dx = 0, dy = 0;
      for (const [mu, sg, a, ang] of comps) { const g = a * gauss(t, mu, sg), r = ang * Math.PI / 180; dx += g * Math.cos(r); dy += g * Math.sin(r); }
      return [dx, dy];
    }
    const limb = ([dx, dy]) => {
      const I = dx, II = 0.5 * dx + Math.sqrt(3) / 2 * dy, III = -0.5 * dx + Math.sqrt(3) / 2 * dy;
      return { I, II, III, aVR: -(I + II) / 2, aVL: (I - III) / 2, aVF: (II + III) / 2 };
    };
    const axisClass = a => a >= -30 && a <= 90 ? 'normal axis (−30° to +90°)' : a < -30 && a >= -90 ? 'left axis deviation (−30° to −90°): seen with left anterior fascicular block or left ventricular hypertrophy' : a > 90 && a <= 180 ? 'right axis deviation (+90° to +180°): seen with right ventricular hypertrophy, lung disease, or in tall thin people and children' : 'extreme axis';
    TOOLS.dipole = {
      controls: [
        { k: 'axis', type: 'range', label: 'Mean QRS axis', min: -90, max: 180, step: 5, v: 60, f: v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}°` },
        { k: 't', type: 'range', label: 'Time in the beat', min: 0, max: 750, step: 5, v: 250, f: v => `${v} ms` },
        { k: 'aug', type: 'check', label: 'Show augmented leads (aVR, aVL, aVF)', v: false },
      ],
      canvases: [
        { id: 'loop', label: 'Frontal plane: Einthoven’s triangle, lead axes (+ marks the positive end), the dipole’s path over one beat (P grey, QRS orange, T teal) and the dipole now (black arrow); dots are its projections on each lead', half: true, h: 280 },
        { id: 'leads', label: 'Limb leads over one beat, each the projection of the dipole on its lead axis (stacked, 2 mV apart); dashed line = chosen time', half: true, h: 280 },
      ],
      draw: (s, cv, T) => {
        const comps = dipoleComps(s.axis), fs = 1000, ts = range(801, i => i / fs), D = ts.map(t => dipoleAt(comps, t)), Ls = D.map(limb);
        const names = s.aug ? ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'] : ['I', 'II', 'III'];
        const cw = cv.loop.clientWidth || 320, ch = cv.loop.clientHeight || 280, asp = Math.max(0.5, (cw - 58) / Math.max(40, ch - 46)), R = 2.1;
        const P = ([dx, dy]) => [dx, -dy]; // display: +90° (feet) points down
        const ix = Math.round(s.t), now = D[ix], ln = Ls[ix];
        plot(cv.loop, {
          xlim: [-R * asp, R * asp], ylim: [-R, R], xticks: [], yticks: [], xlabel: 'patient’s left →',
          after: (c, X, Y) => {
            const tri = [-150, -30, 90].map(a => P([1.9 * Math.cos(a * Math.PI / 180), 1.9 * Math.sin(a * Math.PI / 180)]));
            c.save(); c.strokeStyle = C.rule; c.lineWidth = 1.5; c.beginPath(); tri.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y)))); c.closePath(); c.stroke(); c.restore();
            [['RA', -150], ['LA', -30], ['LL', 90]].forEach(([nm, a]) => { const [x, y] = P([2.02 * Math.cos(a * Math.PI / 180), 2.02 * Math.sin(a * Math.PI / 180)]); text(c, nm, X(x), Y(y), { size: 10, color: C.muted, align: 'center' }); });
            for (const nm of names) {
              const r = LEADV[nm] * Math.PI / 180, u = [Math.cos(r), Math.sin(r)], [ex, ey] = P([1.65 * u[0], 1.65 * u[1]]);
              c.save(); c.strokeStyle = C.muted; c.setLineDash([3, 3]); c.lineWidth = 1; seg(c, X(-ex), Y(-ey), X(ex), Y(ey)); c.restore();
              const [lx, ly] = P([1.8 * u[0], 1.8 * u[1]]); text(c, nm + '+', X(lx), Y(ly), { size: 11, weight: 600, color: C.ink, align: 'center' });
              const v = now[0] * u[0] + now[1] * u[1], [px, py] = P([v * u[0], v * u[1]]);
              c.fillStyle = C.c3; c.beginPath(); c.arc(X(px), Y(py), 3.2, 0, TAU); c.fill();
            }
            const segs = [[0, 180, C.muted], [190, 320, C.accent], [330, 800, C.c2]];
            for (const [a, b, col] of segs) { c.strokeStyle = col; c.lineWidth = 1.8; c.beginPath(); for (let i = a; i <= b; i++) { const [x, y] = P(D[i]); i === a ? c.moveTo(X(x), Y(y)) : c.lineTo(X(x), Y(y)); } c.stroke(); }
            const r0 = s.axis * Math.PI / 180, [ax, ay] = P([1.6 * Math.cos(r0), 1.6 * Math.sin(r0)]);
            c.save(); c.strokeStyle = C.accent; c.globalAlpha = 0.5; c.setLineDash([6, 4]); seg(c, X(0), Y(0), X(ax), Y(ay)); c.restore();
            const [nx, ny] = P(now); arrow(c, X(0), Y(0), X(nx), Y(ny), C.ink, 2.2);
          },
        });
        const off = 2;
        plot(cv.leads, {
          xlim: [0, 0.8], ylim: [-off * (names.length - 0.4), off * 0.7], yticks: [], xlabel: 'time (s)', ylabel: '',
          series: names.map((nm, j) => ({ x: ts, y: Ls.map(l => l[nm] - j * off), color: j < 3 ? C.accent : C.c2, width: 1.4 })),
          after: (c, X, Y) => {
            vline(c, X, Y, s.t / 1000, [-off * (names.length - 0.4), off * 0.7]);
            names.forEach((nm, j) => { text(c, nm, X(0.01), Y(-j * off + 0.55), { size: 11, weight: 600 }); text(c, `${fmtv(ln[nm])} mV`, X(0.79), Y(-j * off + 0.55), { size: 10, color: C.muted, align: 'right' }); });
            c.save(); c.strokeStyle = C.ink; c.lineWidth = 2; seg(c, X(0.7), Y(-off * (names.length - 0.4) + 0.2), X(0.7), Y(-off * (names.length - 0.4) + 1.2)); c.restore();
            text(c, '1 mV', X(0.705), Y(-off * (names.length - 0.4) + 0.7), { size: 10, color: C.muted });
          },
        });
        let aI = 0, aF = 0; for (let i = 190; i <= 320; i++) { aI += Ls[i].I; aF += Ls[i].aVF; }
        const meas = Math.atan2(aF / (Math.sqrt(3) / 2), aI) * 180 / Math.PI;
        const amp = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'].map(nm => [nm, Math.abs(Math.cos((s.axis - LEADV[nm]) * Math.PI / 180))]).sort((a, b) => a[1] - b[1]);
        let maxErr = 0; for (const l of Ls) maxErr = Math.max(maxErr, Math.abs(l.II - l.I - l.III));
        const phase = s.t < 185 ? 'P wave (atrial depolarization)' : s.t < 325 ? 'QRS (ventricular depolarization)' : s.t < 400 ? 'ST segment (little net dipole)' : s.t < 700 ? 'T wave (ventricular repolarization)' : 'interval after the T wave';
        const sg = v => (Math.abs(v) < 0.005 ? '0' : (v < 0 ? '−' : '+') + fmtv(Math.abs(v)));
        T.out.textContent = `Mean QRS axis set to ${fm(Math.round(s.axis))}°; measured from the net QRS areas in leads I (${sg(aI / fs * 1000)} mV·ms) and aVF (${sg(aF / fs * 1000)} mV·ms): ${fm(Math.round(meas))}°, a ${axisClass(Math.round(meas))}. ` +
          `The most nearly flat (equiphasic) limb lead is ${amp[0][0]}, perpendicular to the axis; the largest is ${amp[5][0]}. ` +
          `At ${s.t} ms, in the ${phase}: I = ${sg(ln.I)} mV, III = ${sg(ln.III)} mV, so I + III = ${sg(ln.I + ln.III)} mV = II (${sg(ln.II)} mV). Einthoven’s law holds at every instant (largest error over the beat ${maxErr < 1e-9 ? '< 10⁻⁹' : fmtv(maxErr)} mV), because I = LA − RA and III = LL − LA add up to II = LL − RA. ` +
          `(Simplifications: one fixed-location dipole in a uniform body; the T loop is set parallel to the QRS axis and the P loop fixed at +55°. In real ECGs the T axis is usually within about 45° of the QRS axis but not equal to it, and a wide QRS–T angle is itself abnormal.)`;
      },
    };

    /* ================= 2.1 Differential amplifiers and common-mode rejection ================= */
    const cmEcg = () => memo('cm-ecg', () => ecg({ fs: 2000, dur: 2, hr: 72, amp: 1.1, t0: 0.3 }));
    const ZIN = { 1e7: '10 MΩ', 1e8: '100 MΩ', 1e9: '1 GΩ' };
    TOOLS.cmrr = {
      controls: [
        { k: 'vcm', type: 'range', label: 'Common-mode voltage on the body (60 Hz, peak)', min: -3, max: 0, step: 0.25, v: -0.5, f: v => fmtAmp(1000 * 10 ** v) },
        { k: 'cmrr', type: 'range', label: 'Amplifier CMRR', min: 40, max: 140, step: 10, v: 90, f: v => `${v} dB` },
        { k: 'dz', type: 'range', label: 'Electrode impedance mismatch ΔZ', min: 0, max: 100, step: 5, v: 20, f: v => `${v} kΩ` },
        { k: 'zin', type: 'select', label: 'Amplifier common-mode input impedance', v: 1e7, opts: [[1e7, '10 MΩ'], [1e8, '100 MΩ'], [1e9, '1 GΩ']] },
        { k: 'rld', type: 'check', label: 'Right-leg drive (lowers the common mode by 35 dB, an assumed typical value)', v: false },
      ],
      canvases: [
        { id: 'el', label: 'Voltages of the two electrodes relative to amplifier ground (V): both are dominated by the same 60 Hz common-mode voltage (orange solid, teal dashed)', half: true, h: 220 },
        { id: 'curve', label: 'Residual hum at the output, referred to the input (log scale) vs impedance mismatch: from finite CMRR (purple), from mismatch (teal), total (orange); grey dashed = 10 µV class working target (about 1% of a 1 mV R wave, not a standard); dot = current setting', half: true, h: 220 },
        { id: 'out', label: 'Amplifier output divided by its gain (mV): ECG with residual 60 Hz hum (orange) and the true ECG (black dashed)', h: 210 },
      ],
      draw: (s, cv, T) => {
        const e = cmEcg(), vcm0 = 10 ** s.vcm, vcm = s.rld ? vcm0 / 10 ** (35 / 20) : vcm0, zin = +s.zin, dz = s.dz * 1e3;
        const eC = vcm / 10 ** (s.cmrr / 20), eZ = vcm * dz / zin, eT = eC + eZ; // volts, peak
        const n = e.x.length, hum = Float64Array.from(e.t, t => Math.sin(TAU * 60 * t));
        const va = Float64Array.from(e.x, (v, i) => vcm * hum[i] + 0.5e-3 * v), vb = Float64Array.from(e.x, (v, i) => vcm * hum[i] - 0.5e-3 * v);
        const ta = thin(e.t, va), tb = thin(e.t, vb), lim = minmax([...ta.y, ...tb.y], 0.1);
        plot(cv.el, { xlim: [0, 2], ylim: lim, xlabel: 'time (s)', ylabel: 'V', series: [{ ...ta, color: C.accent, width: 1.2 }, { ...tb, color: C.c2, width: 1.2, dash: [4, 3] }], legend: [['electrode +', C.accent], ['electrode −', C.c2, [4, 3]]] });
        const dzs = range(101, i => i), lg = v => Math.log10(Math.max(v, 1e-8) * 1e6);
        plot(cv.curve, {
          xlim: [0, 100], ylim: [-1, 4], yticks: [-1, 0, 1, 2, 3, 4], yfmt: v => (v < 0 ? '0.1' : String(10 ** v)), xlabel: 'ΔZ (kΩ)', ylabel: 'µV',
          series: [{ x: dzs, y: dzs.map(() => lg(eC)), color: C.c3, width: 1.5 }, { x: dzs, y: dzs.map(d => lg(vcm * d * 1e3 / zin)), color: C.c2, width: 1.5 }, { x: dzs, y: dzs.map(d => lg(eC + vcm * d * 1e3 / zin)), color: C.accent, width: 2 }],
          after: (c, X, Y) => { c.save(); c.strokeStyle = C.muted; c.setLineDash([4, 3]); seg(c, X(0), Y(1), X(100), Y(1)); c.restore(); c.fillStyle = C.accent; c.beginPath(); c.arc(X(s.dz), Y(lg(eT)), 4.5, 0, TAU); c.fill(); },
          legend: [['finite CMRR', C.c3], ['mismatch', C.c2], ['total', C.accent]],
        });
        const r = mulberry32(5), out = Float64Array.from(e.x, (v, i) => v + 1e3 * eT * hum[i] + 0.005 * randn(r));
        strip(cv.out, e.t, out, { ylabel: 'mV (referred to input)', ylim: minmax([...minmax(out, 0.05), ...minmax(e.x, 0.1)], 0), series: [{ x: Array.from(e.t), y: Array.from(e.x), color: C.ink, width: 1, dash: [4, 3] }], legend: [['output ÷ gain', C.accent], ['true ECG', C.ink, [4, 3]]] });
        const uv = v => fmtAmp(v * 1e3), dom = eZ > eC ? 'impedance mismatch' : 'finite CMRR';
        const verdict = eT * 1e6 <= 10 ? 'That meets this class’s 10 µV working target: hardly visible next to a 1 mV ECG.' : eT * 1e6 <= 100 ? 'The hum is visible: harmless for heart rate, but as it nears 100 µV it competes with P waves and ST shifts (50–100 µV).' : 'The hum is as large as the ECG’s small waves or larger: P waves and the ST segment cannot be read without a notch filter.';
        T.out.textContent = `Residual hum ≈ ${uv(eT)} peak (worst case, terms in phase), ${fmtv(eT * 1e3 / 1.1 * 100)}% of the 1.1 mV R wave, mostly from ${dom}. ${verdict} ` +
          `Common mode on the body: ${fmtAmp(vcm0 * 1e3)}${s.rld ? ` → ${fmtAmp(vcm * 1e3)} with right-leg drive` : ''}. ` +
          `Finite CMRR: Vcm / 10^(CMRR/20) = ${fmtAmp(vcm * 1e3)} / 10^(${s.cmrr}/20) = ${uv(eC)}. ` +
          `Impedance mismatch (potential divider): Vcm × ΔZ / Zin = ${fmtAmp(vcm * 1e3)} × ${s.dz} kΩ / ${ZIN[zin]} = ${uv(eZ)}.` +
          (eZ > 3 * eC ? ' A better CMRR would not help much here: lower the mismatch (skin preparation, gel), raise the input impedance, or reduce the common mode.' : eC > 3 * eZ ? ' Here the amplifier’s CMRR is the limit.' : '');
      },
    };

    /* ================= 2.2 Sampling and quantizing biosignals ================= */
    const FSC = 8000; // "continuous" reference rate
    const adcInput = (sig, seed) => memo(`adc-${sig}-${seed}`, () => {
      const dur = 2, t = tAxis(dur * FSC, FSC), b = seed * 17;
      const hum = Float64Array.from(t, v => 0.03 * Math.sin(TAU * 60 * v) + 0.03 * Math.sin(TAU * 180 * v + 1) + 0.02 * Math.sin(TAU * 300 * v + 2));
      let x;
      if (sig === 'ecg') { const e = ecg({ fs: FSC, dur, hr: 75, amp: 1.2, t0: 0.35 }), m = bandNoise(t.length, FSC, 20, 450, b + 1); x = Float64Array.from(e.x, (v, i) => v + 0.3 * Math.sin(TAU * 0.25 * t[i] + 0.7) + hum[i] + 0.015 * m[i]); }
      else { const e = emg({ fs: FSC, dur, amp: 0.45, mdf: 120, seed: b + 2, noise: 0.002, env: v => clamp((v - 0.2) / 0.3, 0, 1) }); x = Float64Array.from(e.x, (v, i) => v + hum[i]); }
      return { t, x };
    });
    const GAINS = [100, 200, 500, 1000, 2000, 5000], FSS = [100, 125, 200, 250, 500, 1000, 2000];
    TOOLS.adc = {
      controls: [
        { k: 'sig', type: 'select', label: 'Signal', v: 'ecg', opts: [['ecg', 'ECG (with 60, 180, 300 Hz hum and a little muscle noise)'], ['emg', 'Surface EMG (with 60, 180, 300 Hz hum)']] },
        { k: 'fs', type: 'select', label: 'Sampling rate', v: 250, opts: FSS.map(f => [f, `${f} Hz`]) },
        { k: 'bits', type: 'range', label: 'ADC resolution', min: 8, max: 24, step: 1, v: 12, f: v => `${v} bits` },
        { k: 'gain', type: 'select', label: 'Amplifier gain (ADC range ±2.5 V)', v: 1000, opts: GAINS.map(g => [g, `${g} (input range ±${fmtAmp(2500 / g)})`]) },
        { k: 'aa', type: 'check', label: 'Anti-aliasing filter (4th-order low-pass at 0.4 × sampling rate)', v: false },
      ],
      canvases: [
        { id: 'time', label: 'Zoom on a short stretch: input after the anti-aliasing filter (grey) and the sampled, quantized values held until the next sample (orange); dashed lines = clipping limits', h: 220 },
        { id: 'spec', label: 'Power spectrum (dB re 1 µV²/Hz) of the input (grey) and of the digitized signal (orange); dashed vertical line = Nyquist frequency fs/2, dashed horizontal line = quantization noise floor', h: 220 },
      ],
      draw: (s, cv, T) => {
        const inp = adcInput(s.sig, T.seed || 1), fs = +s.fs, G = +s.gain, step = FSC / fs, rangeMv = 2500 / G, q = 5 / 2 ** s.bits / G * 1e3; // q in mV
        const xa = s.aa ? memo(`adc-aa-${s.sig}-${T.seed || 1}-${fs}`, () => sosfilt(butterSos('lowpass', 0.4 * fs, FSC, 2), inp.x)) : inp.x;
        const ns = Math.floor(xa.length / step), ts = new Float64Array(ns), xs = new Float64Array(ns), xq = new Float64Array(ns); let nclip = 0;
        for (let i = 0; i < ns; i++) {
          ts[i] = i / fs; xs[i] = xa[i * step];
          let v = q * Math.round(xs[i] / q); const top = rangeMv - q;
          if (v > top || v < -rangeMv) { nclip++; v = clamp(v, -rangeMv, top); }
          xq[i] = v;
        }
        const ecgSig = s.sig === 'ecg', z0 = ecgSig ? 1.05 : 1.0, z1 = ecgSig ? 1.5 : 1.06;
        const i0 = Math.round(z0 * FSC), i1 = Math.round(z1 * FSC), ct = thin(inp.t.slice(i0, i1), xa.slice(i0, i1));
        const k0 = Math.ceil(z0 * fs), k1 = Math.floor(z1 * fs), sx = [], sy = [];
        for (let k = k0; k <= k1; k++) { sx.push(ts[k]); sy.push(xq[k]); }
        const ylim = minmax([...ct.y, ...sy, Math.max(...ct.y) > rangeMv * 0.8 ? rangeMv : 0, Math.min(...ct.y) < -rangeMv * 0.8 ? -rangeMv : 0], 0.08);
        plot(cv.time, {
          xlim: [z0, z1], ylim, xlabel: 'time (s)', ylabel: 'mV (referred to input)',
          series: [{ x: ct.x, y: ct.y, color: C.muted, width: 1.2 }, { x: sx, y: sy, color: C.accent, width: 1.5, step: true }, { x: sx, y: sy, color: C.accent, type: 'dots', r: 2.2 }],
          after: (c, X, Y) => { c.save(); c.strokeStyle = C.c3; c.setLineDash([5, 4]); seg(c, X(z0), Y(rangeMv), X(z1), Y(rangeMv)); seg(c, X(z0), Y(-rangeMv), X(z1), Y(-rangeMv)); c.restore(); },
          legend: [['input', C.muted], ['digitized', C.accent]],
        });
        const sc = memo(`adc-sc-${s.sig}-${T.seed || 1}-${s.aa}-${s.aa ? fs : 0}`, () => welch(xa, FSC, 2048));
        let L = 64; while (L * 2 <= ns / 2) L *= 2;
        const sd = welch(xq, fs, L), toDb = p => db10(p * 1e6);
        const fmax = ecgSig ? 500 : 1000, floorDb = toDb((q * q / 12) / (fs / 2));
        const cy = sc.p.map(toDb), dy = sd.p.map(toDb), top = Math.max(...cy, ...dy) + 5, bot = Math.min(top - 80, floorDb - 10);
        plot(cv.spec, {
          xlim: [0, fmax], ylim: [bot, top], xlabel: 'frequency (Hz)', ylabel: 'dB re 1 µV²/Hz',
          series: [{ x: sc.f, y: cy, color: C.muted, width: 1.2 }, { x: sd.f, y: dy, color: C.accent, width: 1.5 }],
          after: (c, X, Y) => { vline(c, X, Y, fs / 2, [bot, top], C.ink); c.save(); c.strokeStyle = C.c3; c.setLineDash([5, 4]); seg(c, X(0), Y(floorDb), X(Math.min(fs / 2, fmax)), Y(floorDb)); c.restore(); },
          legend: [['input', C.muted], ['digitized', C.accent]],
        });
        /* Numbers: aliased power = power of the input above fs/2; quantization SNR; clipping. */
        let pa = 0, pt = 0; const df = sc.f[1] - sc.f[0];
        sc.f.forEach((f, k) => { pt += sc.p[k] * df; if (f > fs / 2) pa += sc.p[k] * df; });
        const xm = mean(xs), sigRms = rms(xs.map(v => v - xm)), qn = q / Math.sqrt(12), snr = 20 * Math.log10(sigRms / qn), clipPct = 100 * nclip / ns;
        const alias = f => { const r = f % fs; return Math.min(r, fs - r); };
        const humAl = [60, 180, 300].filter(f => f > fs / 2).map(f => `${f} → ${fmtv(alias(f))} Hz`);
        const need = ecgSig ? 'Common practice for ECG: about 250 Hz for rhythm monitoring, and 500 Hz or more for diagnostic ECGs, whose recommended bandwidth reaches 150 Hz (AHA); a step of a few µV or finer (many modern systems reach 1 µV or less).' : 'Common practice for surface EMG: 1000 Hz or more (content to about 450 Hz), after an anti-aliasing filter, with a step of a few µV or finer.';
        const qv = q * 1000;
        T.out.textContent = `Quantization step = 5 V / 2^${s.bits} / ${G} = ${qv >= 1 ? fmtv(qv) + ' µV' : round(qv * 1000, 1) + ' nV'} (referred to input); quantization noise ${qn * 1000 >= 0.1 ? fmtv(qn * 1000) + ' µV' : round(qn * 1e6, 1) + ' nV'} RMS, signal-to-quantization-noise ratio 20·log₁₀(signal RMS / noise RMS) ≈ ${fmtv(snr)} dB. ` +
          `Input range ±${fmtAmp(rangeMv)}: ${clipPct > 0 ? `${fmtv(clipPct)}% of samples clip, flattening the ${ecgSig ? 'R peaks' : 'largest spikes'} — lower the gain.` : 'no clipping.'} ` +
          `${fs / 2 < fmax ? `Content above fs/2 = ${fs / 2} Hz carries ${100 * pa / pt < 0.1 ? 'under 0.1' : fmtv(100 * pa / pt)}% of the input power (${fmtv(Math.sqrt(pa) * 1000)} µV RMS) and ${s.aa ? 'what is left ' : ''}folds back into 0–${fs / 2} Hz${humAl.length ? ` (hum ${humAl.join(', ')})` : ''}` : 'Little content lies above fs/2'}${s.aa ? '; the anti-aliasing filter attenuates it before sampling.' : '; with no anti-aliasing filter, nothing stops it.'} ${need}`;
      },
    };

    /* ================= 3.1 Baseline wander and mains hum ================= */
    const BLFS = 250;
    const blSig = (seed, fm) => memo(`bl-${seed}-${fm}`, () => {
      const { rr } = rrSeries({ hr: 70, dur: 20, seed: seed * 13, rsa: 0.03 }), e = ecg({ fs: BLFS, dur: 20, rr, amp: 2, qrs: 0.1, tAmp: 0.4 });
      const wd = Float64Array.from(wander(e.t, 0.35, seed * 13 + 1), (v, i) => v + 0.12 * Math.sin(TAU * 0.6 * e.t[i] + seed));
      const hm = Float64Array.from(e.t, t => 0.12 * Math.sin(TAU * fm * t) + 0.04 * Math.sin(TAU * 3 * fm * t + 0.5));
      const nz = addNoise(new Float64Array(e.x.length), 0.008, seed * 13 + 2);
      return { ...e, wd, hm, nz };
    });
    function blChain(x, s) {
      let y = Float64Array.from(x);
      if (s.hp !== 'off') { const f = hp1(s.fc, BLFS); y = s.hp === 'causal' ? lfilter(f.b, f.a, y) : filtfilt(f.b, f.a, y, Math.min(y.length - 1, Math.round(3 * BLFS / s.fc))); }
      if (s.q > 0) { const nq = biquad('notch', +s.mains, BLFS, s.q); y = filtfilt(nq.b, nq.a, y, BLFS); }
      return y;
    }
    /* Average beat and ST level (J + 60 ms, J ≈ R + 50 ms) re the PR segment (R − 60 ms), over beats away from the edges. */
    function stLevel(x, rIdx, fs) {
      const use = rIdx.filter(r => r > 3 * fs && r < x.length - fs), st = [], beat = new Float64Array(Math.round(0.8 * fs));
      for (const r of use) { st.push(x[r + Math.round(0.11 * fs)] - x[r - Math.round(0.06 * fs)]); for (let i = 0; i < beat.length; i++) beat[i] += x[r - Math.round(0.3 * fs) + i] / use.length; }
      return { st: mean(st), beat };
    }
    TOOLS.baseline = {
      controls: [
        { k: 'hp', type: 'select', label: 'High-pass filter (1st order)', v: 'causal', opts: [['off', 'off'], ['causal', 'causal, one pass (real time)'], ['zero', 'zero-phase, forward and backward (offline)']] },
        { k: 'fc', type: 'range', label: 'High-pass cutoff', min: 0.05, max: 2, step: 0.05, v: 0.5, f: v => `${round(v, 2)} Hz` },
        { k: 'q', type: 'range', label: 'Notch Q (0 = no notch)', min: 0, max: 50, step: 5, v: 30, f: (v, st) => (v ? `Q = ${v} (−3 dB width ${round(((st && st.mains) || 60) / v, 1)} Hz)` : 'off') },
        { k: 'mains', type: 'select', label: 'Mains frequency', v: 60, opts: [[60, '60 Hz (most of the Americas, some of Asia)'], [50, '50 Hz (most of Europe, Asia, Africa, Australia)']] },
        reseed,
      ],
      canvases: [
        { id: 'raw', label: 'ECG (mV) over 20 s (time in s): with baseline wander and mains hum (grey) and after the filters (orange)', h: 200 },
        { id: 'beat', label: 'Average beat: true ECG (black dashed) and filtered (orange); dots mark the PR baseline (R − 60 ms) and the ST point (J + 60 ms)', half: true, h: 240 },
        { id: 'resp', label: 'Gain of the filter chain (dB) on a log frequency axis; shaded = diagnostic ECG band from 0.05 Hz up to 125 Hz (the Nyquist frequency at this 250 Hz rate; the recommended band reaches 150 Hz); vertical lines = 0.05 Hz and 0.67 Hz', half: true, h: 240 },
      ],
      draw: (s, cv, T) => {
        const seed = T.seed || 1, g = blSig(seed, +s.mains), raw = add(g.x, g.wd, g.hm, g.nz), y = blChain(raw, s);
        strip(cv.raw, g.t, raw, { ylabel: 'mV', ylim: minmax([...minmax(raw), ...minmax(y)], 0), color: C.muted, width: 1, series: [{ ...thin(g.t, y), color: C.accent, width: 1.3 }], legend: [['raw', C.muted], ['filtered', C.accent]] });
        const fe = blChain(g.x, s), fw = blChain(g.wd, s), fh = blChain(g.hm, s);
        const tr = stLevel(g.x, g.r, BLFS), me = stLevel(fe, g.r, BLFS), bt = range(tr.beat.length, i => i / BLFS - 0.3);
        const yl = minmax([...tr.beat, ...me.beat], 0.08);
        plot(cv.beat, {
          xlim: [-0.3, 0.5], ylim: yl, xlabel: 'time from R peak (s)', ylabel: 'mV',
          series: [{ x: bt, y: Array.from(tr.beat), color: C.ink, width: 1.2, dash: [4, 3] }, { x: bt, y: Array.from(me.beat), color: C.accent, width: 1.8 }],
          after: (c, X, Y) => { const ip = Math.round(0.24 * BLFS), is = Math.round(0.41 * BLFS); for (const [b, col] of [[tr.beat, C.ink], [me.beat, C.accent]]) { c.fillStyle = col; for (const i of [ip, is]) { c.beginPath(); c.arc(X(bt[i]), Y(b[i]), 3.5, 0, TAU); c.fill(); } } },
          legend: [['true', C.ink, [4, 3]], ['filtered', C.accent]],
        });
        const fl = range(600, i => -2 + 4.1 * i / 599), hpF = s.hp === 'off' ? null : hp1(s.fc, BLFS), nq = s.q > 0 ? biquad('notch', +s.mains, BLFS, s.q) : null;
        const gain = fl.map(lf => { const w = TAU * 10 ** lf / BLFS; let m = 1; if (hpF) { const h = Math.hypot(...resp(hpF.b, hpF.a, w)); m *= s.hp === 'zero' ? h * h : h; } if (nq) { const h = Math.hypot(...resp(nq.b, nq.a, w)); m *= h * h; } return Math.max(-60, db10(m * m)); });
        plot(cv.resp, {
          xlim: [-2, 2.1], ylim: [-60, 5], xticks: [-2, -1, 0, 1, 2], xfmt: logFmt, xlabel: 'frequency (Hz, log scale)', ylabel: 'dB',
          series: [{ x: fl, y: gain, color: C.accent, width: 1.8 }],
          after: (c, X, Y) => { shade(c, X, Y, [[Math.log10(0.05), Math.log10(125)]], C.c2, 0.08); vline(c, X, Y, Math.log10(0.05), [-60, 5]); vline(c, X, Y, Math.log10(0.67), [-60, 5]); },
        });
        const sl = a => a.slice(3 * BLFS, a.length - BLFS), rw = rms(sl(fw)), rh = rms(sl(highpass(fh, 30, BLFS))), err = me.st - tr.st, rw0 = rms(sl(g.wd)), rh0 = rms(sl(g.hm));
        const rPk = b => b[Math.round(0.3 * BLFS)] - b[Math.round(0.24 * BLFS)];
        const rLoss = s.q > 0 ? 1 - rPk(me.beat) / rPk(stLevel(blChain(g.x, { ...s, q: 0 }), g.r, BLFS).beat) : 0;
        const stTxt = Math.abs(err) >= 0.1 ? 'as large as the 0.1 mV ST elevation that counts in most leads: enough to mimic or hide ischemia' : Math.abs(err) >= 0.045 ? 'about the size of the smallest ST depression that counts as abnormal (0.05 mV): it matters at the decision threshold' : 'small compared with the 0.05 mV of the smallest ST shift that counts as abnormal';
        let txt = `ST level (J + 60 ms re PR): true ${fm(tr.st)} mV, after filtering ${fm(me.st)} mV, an error of ${f3(err)} mV, ${stTxt}. ` +
          `Residual wander ${fmtv(rw * 1000)} µV RMS (from ${fmtv(rw0 * 1000)} µV); residual hum ${fmtv(rh * 1000)} µV RMS (from ${fmtv(rh0 * 1000)} µV${s.q > 0 && rh > 0.02 ? `; most of what is left is the ${3 * s.mains} Hz harmonic, which the notch does not touch` : ''}). `;
        if (s.hp === 'causal' && s.fc > 0.05) txt += `After each QRS, a causal ${round(s.fc, 2)} Hz high-pass relaxes back over about 1/(2π·fc) = ${fmtv(1000 / (TAU * s.fc))} ms, the time scale of the ST segment, so it leaves an undershoot there; that is why the AHA recommends 0.05 Hz for ordinary diagnostic filters.`;
        else if (s.hp === 'zero') txt += `Zero-phase filtering adds no phase distortion, so the AHA allows a cutoff up to 0.67 Hz (40 bpm, the lowest heart rate it must pass); here the error ${Math.abs(err) < 0.05 ? 'stays small' : 'is no longer small'}${s.fc > 0.67 ? ', though above 0.67 Hz the filter starts to cut the fundamental of slow heart rates and the slow part of the ST–T wave' : ''}. It needs the whole record, so it cannot run in real time.`;
        else if (s.hp === 'off') txt += 'Without a high-pass, the wander stays: the ST segment cannot be read beat by beat.';
        else txt += 'At 0.05 Hz the causal filter barely distorts the ST segment, but it also leaves most of the wander.';
        if (s.q > 0) txt += ` The notch by itself changes the R wave by ${Math.abs(100 * rLoss).toFixed(1)}%${rLoss > 0.01 ? ': a wide (low-Q) notch also removes some QRS content' : ', so here it barely touches the QRS'}.`;
        T.out.textContent = txt;
      },
    };

    /* ================= 3.2 Artifacts and signal quality ================= */
    const QFS = 250, QDUR = 160, QWIN = 4, QTYPES = ['motion', 'pop', 'leadoff', 'emg'];
    const QNAMES = { motion: 'motion', pop: 'electrode pops', leadoff: 'lead-off (flat line)', emg: 'muscle noise' };
    const sqiData = (seed, sev) => memo(`sqi-${seed}-${sev}`, () => {
      const r = mulberry32(seed * 101 + 3), { rr } = rrSeries({ hr: 72, dur: QDUR, seed: seed * 101 }), e = ecg({ fs: QFS, dur: QDUR, rr, amp: 1.2 });
      const n = e.x.length, x = add(e.x, wander(e.t, 0.05, seed * 101 + 1), addNoise(new Float64Array(n), 0.01, seed * 101 + 2));
      const mot = bandNoise(n, QFS, 0.2, 1.5, seed * 101 + 4), mot2 = bandNoise(n, QFS, 1.5, 10, seed * 101 + 6), em = bandNoise(n, QFS, 20, 120, seed * 101 + 5), arts = [];
      const order = [...QTYPES, ...QTYPES].sort(() => r() - 0.5), slot = QDUR / order.length;
      order.forEach((type, j) => {
        const dur = type === 'pop' ? 3 : 3 + 3 * r(), t0 = j * slot + 2 + r() * (slot - dur - 4), i0 = Math.round(t0 * QFS), i1 = Math.min(n, Math.round((t0 + dur) * QFS));
        arts.push({ type, t0, t1: t0 + dur });
        if (type === 'motion') for (let i = i0; i < i1; i++) x[i] += sev * (1.2 * mot[i] + 0.5 * mot2[i]) * Math.sin(Math.PI * (i - i0) / (i1 - i0));
        else if (type === 'emg') for (let i = i0; i < i1; i++) x[i] += sev * 0.35 * em[i];
        else if (type === 'leadoff') { const lvl = x[i0]; for (let i = i0; i < i1; i++) x[i] = lvl + 0.003 * randn(r); }
        else for (const tp of [t0 + 0.2, t0 + 1.1]) { const ip = Math.round(tp * QFS), a = sev * (1.5 + r()) * (r() < 0.5 ? -1 : 1); for (let i = ip; i < Math.min(n, ip + Math.round(1.8 * QFS)); i++) x[i] += a * Math.exp(-(i - ip) / (0.35 * QFS)); }
      });
      /* Two beat detectors: a Pan–Tompkins-style energy detector and an amplitude detector on the band-passed signal. */
      const nw = Math.floor(QDUR / QWIN), wmax = (a) => range(nw, w => { let m = 0; for (let i = w * QWIN * QFS; i < (w + 1) * QWIN * QFS; i++) m = Math.max(m, a[i]); return m; });
      const bp = bandpass(x, 5, 15, QFS), d2 = Float64Array.from(bp, (v, i) => (i > 0 && i < n - 1 ? ((bp[i + 1] - bp[i - 1]) * QFS / 2) ** 2 : 0)), mwi = movavg(d2, 0.15 * QFS);
      const detA = findPeaks(mwi, 0.3 * median(wmax(mwi)), Math.round(0.25 * QFS));
      const lp = bandpass(x, 1, 30, QFS), ab = lp.map(Math.abs), detB = findPeaks(ab, 0.45 * median(wmax(ab)), Math.round(0.3 * QFS));
      const b515 = bandpass(x, 5, 15, QFS), b540 = bandpass(x, 5, 40, QFS), l1 = lowpass(x, 1, QFS, 2), l40 = lowpass(x, 40, QFS);
      const wins = range(nw, w => {
        const a = w * QWIN * QFS, b = a + QWIN * QFS, ta = w * QWIN, tb = ta + QWIN;
        const sA = detA.filter(i => i >= a && i < b), sB = detB.filter(i => i >= a && i < b);
        let m = 0; const used = new Uint8Array(sB.length); for (const i of sA) { const j = sB.findIndex((k, jj) => !used[jj] && Math.abs(k - i) <= 0.15 * QFS); if (j >= 0) { used[j] = 1; m++; } }
        const bsqi = sA.length + sB.length - m > 0 ? m / (sA.length + sB.length - m) : 0;
        const kurt = kurtosis(x.subarray(a, b)), psqi = variance(b515.subarray(a, b)) / (variance(b540.subarray(a, b)) || 1e-12), bas = clamp(1 - variance(l1.subarray(a, b)) / (variance(l40.subarray(a, b)) || 1e-12), 0, 1);
        const ov = arts.map(o => [o.type, Math.max(0, Math.min(tb, o.t1) - Math.max(ta, o.t0))]).filter(([, v]) => v >= 0.5);
        return { ta, tb, kurt, bsqi, psqi, bas, bad: ov.length > 0, types: ov.map(o => o[0]) };
      });
      return { t: e.t, x, arts, wins };
    });
    const QIDX = {
      kurt: { name: 'kurtosis (kSQI)', lo: 2, hi: 22, def: 10, fmt: v => fmtv(v), why: 'Kurtosis measures peakedness: a clean ECG (flat baseline, rare sharp QRS spikes) scores high, often above 5, while Gaussian-like noise pulls it toward 3. A partly flat (lead-off) window makes its remaining beats look even more peaked, so kurtosis rises and the lead-off passes.' },
      bsqi: { name: 'beat-detector agreement (bSQI)', lo: 0, hi: 1, def: 0.9, fmt: v => round(v, 2), why: 'Two different QRS detectors are run; bSQI is the share of beats on which they agree (matched / union, within 150 ms). Clean beats are found by both; strong noise fools them in different ways. Both detectors band-limit the signal, so moderate muscle noise fools neither and passes. A flat line gives no beats at all, which counts as 0 here.' },
      psqi: { name: 'QRS power ratio (pSQI, 5–15 / 5–40 Hz)', lo: 0.2, hi: 0.8, def: 0.44, fmt: v => round(v, 2), why: 'Most QRS energy lies in 5–15 Hz. Muscle noise adds power at 15–40 Hz and lowers the ratio; white noise on a flat line gives about 10/35 ≈ 0.29. Motion artifacts add power in 5–15 Hz and raise the ratio, so a “flag if below” rule misses them.' },
      bas: { name: 'baseline power (basSQI, 1 − P(0–1 Hz)/P(0–40 Hz))', lo: 0.2, hi: 1, def: 0.8, fmt: v => round(v, 2), why: 'A clean ECG has little power below 1 Hz, so basSQI is near 1. Motion and electrode pops put large power below 1 Hz and lower it. A flat line or muscle noise has little low-frequency power, so they pass.' },
    };
    TOOLS.sqi = {
      controls: [
        { k: 'idx', type: 'select', label: 'Quality index', v: 'kurt', opts: Object.entries(QIDX).map(([k, o]) => [k, o.name]) },
        { k: 'thr', type: 'range', label: 'Flag window if index below', min: 0, max: 1, step: 0.025, v: 0.4, f: (v, st) => { const o = QIDX[(st && st.idx) || 'kurt']; return o.fmt(o.lo + v * (o.hi - o.lo)); } },
        { k: 'sev', type: 'range', label: 'Artifact size', min: 0.25, max: 2, step: 0.25, v: 1, f: v => `${v}×` },
        reseed,
      ],
      init: T => { T.lastIdx = 'kurt'; },
      canvases: [
        { id: 'ecg', label: '160 s of simulated ECG (mV against time in s) with eight injected artifacts: true artifact spans shaded purple (full height), windows flagged by the quality index shaded orange (narrow band at the top)', h: 200 },
        { id: 'idx', label: 'Quality index (y) per 4 s window against time (s): truly corrupted windows (purple rings), clean windows (teal filled dots); dashed line = threshold, flag below it', h: 200 },
      ],
      draw: (s, cv, T) => {
        const Q = QIDX[s.idx];
        if (T.lastIdx !== s.idx) { T.lastIdx = s.idx; T.set('thr', (Q.def - Q.lo) / (Q.hi - Q.lo)); }
        if (T.show_thr) T.show_thr();
        const thr = Q.lo + s.thr * (Q.hi - Q.lo), d = sqiData(T.seed || 1, s.sev), val = w => clamp(w[s.idx], Q.lo - 0.1 * (Q.hi - Q.lo), Q.hi + 0.5 * (Q.hi - Q.lo));
        const flag = d.wins.map(w => w[s.idx] < thr), yl = minmax(d.x, 0.05);
        strip(cv.ecg, d.t, d.x, { ylabel: 'mV', ylim: yl, after: (c, X, Y) => {
          shade(c, X, Y, d.arts.map(a => [a.t0, a.t1]), C.c3, 0.18);
          shade(c, X, Y, d.wins.filter((w, i) => flag[i]).map(w => [w.ta + 0.05, w.tb - 0.05]), C.accent, 0.5, [yl[1] - 0.06 * (yl[1] - yl[0]), yl[1]]);
        } });
        const vals = d.wins.map(val), ylim = minmax([...vals, thr], 0.1);
        plot(cv.idx, {
          xlim: [0, QDUR], ylim, xlabel: 'time (s)', ylabel: Q.name.split(' (')[0],
          series: [{ x: d.wins.filter(w => w.bad).map(w => (w.ta + w.tb) / 2), y: d.wins.filter(w => w.bad).map(val), color: C.c3, type: 'rings', r: 4.5 },
            { x: d.wins.filter(w => !w.bad).map(w => (w.ta + w.tb) / 2), y: d.wins.filter(w => !w.bad).map(val), color: C.c2, type: 'dots', r: 3 }],
          after: (c, X, Y) => { c.save(); c.strokeStyle = C.accent; c.setLineDash([5, 4]); seg(c, X(0), Y(thr), X(QDUR), Y(thr)); c.restore(); },
        });
        let tp = 0, fp = 0, fn = 0, tn = 0; d.wins.forEach((w, i) => { if (w.bad && flag[i]) tp++; else if (w.bad) fn++; else if (flag[i]) fp++; else tn++; });
        const byType = QTYPES.map(ty => { const ws = d.wins.map((w, i) => [w, i]).filter(([w]) => w.types.includes(ty)); const k = ws.filter(([, i]) => flag[i]).length; return [ty, k, ws.length]; }).filter(v => v[2] > 0);
        const missed = byType.filter(([, k, m]) => k < m / 2).map(([ty]) => QNAMES[ty]);
        const se = tp + fn ? tp / (tp + fn) : 0, sp = fp + tn ? tn / (fp + tn) : 0;
        const cleanMed = median(d.wins.filter(w => !w.bad).map(w => w[s.idx]));
        T.out.textContent = `${Q.name}, flag below ${Q.fmt(thr)}: ${tp + fp} of ${d.wins.length} windows flagged. Sensitivity (corrupted windows flagged) ${tp}/${tp + fn} = ${pct(se)}; specificity (clean windows passed) ${tn}/${fp + tn} = ${pct(sp)}. ` +
          `By artifact: ${byType.map(([ty, k, m]) => `${QNAMES[ty]} ${k}/${m}`).join(', ')}${missed.length ? `; this index mostly misses ${missed.length > 1 ? missed.slice(0, -1).join(', ') + ' and ' + missed[missed.length - 1] : missed[0]}` : ''}. Clean windows have a median of ${Q.fmt(cleanMed)}. ${Q.why} No single index catches every artifact, which is why practical systems combine several (Li and Clifford, 2008).` +
          (s.sev <= 0.5 ? ' At this small artifact size some “corrupted” windows are still readable, so missing them costs little.' : '') +
          (fp === 0 ? ' Specificity is 100% partly because the simulated clean windows are nearly identical (steady rhythm, little noise); real clean ECG varies more, so expect false alarms.' : '');
      },
    };

    /* ================= 4.1 Phase, delay, and waveform distortion ================= */
    const MFS = 250, MDUR = 20, MBEAT = 12.4;
    const LPF = [5, 8, 10, 15, 20, 25, 30, 40, 50, 70, 100], HPF = [0.05, 0.1, 0.2, 0.3, 0.5, 0.67, 1, 1.5, 2, 3, 5];
    const morphEcg = () => memo('morph-ecg', () => ecg({ fs: MFS, dur: MDUR, hr: 60, amp: 1.3, qrs: 0.09, tAmp: 0.35, t0: 0.4 }));
    TOOLS.morph = {
      controls: [
        { k: 'type', type: 'select', label: 'Filter type', v: 'lowpass', opts: [['lowpass', 'Low-pass (smoothing)'], ['highpass', 'High-pass (baseline removal)']] },
        { k: 'fc', type: 'range', label: 'Cutoff', min: 0, max: 10, step: 1, v: 4, f: (v, st) => `${((st && st.type) === 'highpass' ? HPF : LPF)[v]} Hz` },
        { k: 'order', type: 'range', label: 'Butterworth order', min: 2, max: 8, step: 2, v: 4, f: v => `${v}` },
        { k: 'comp', type: 'check', label: 'Shift the FIR output back by its delay', v: false },
      ],
      canvases: [
        { id: 'beat', label: 'One ECG beat (mV against time from the R peak in s): original (black dashed), causal Butterworth (orange), linear-phase FIR (teal), zero-phase forward–backward Butterworth (purple)', h: 240 },
        { id: 'gd', label: 'Group delay (ms) vs frequency (Hz, log axis): Butterworth (orange), FIR (teal, constant), zero-phase (purple dashed, zero); vertical line = cutoff', half: true, h: 220 },
        { id: 'mag', label: 'Gain (dB) vs frequency (Hz, log axis): Butterworth (orange), FIR (teal), zero-phase (purple dashed, the Butterworth gain squared); vertical line = cutoff', half: true, h: 220 },
      ],
      draw: (s, cv, T) => {
        if (T.show_fc) T.show_fc();
        const hp = s.type === 'highpass', fc = (hp ? HPF : LPF)[s.fc], e = morphEcg(), x = e.x, stages = s.order / 2;
        const sos = butterSos(s.type, fc, MFS, stages);
        const yb = memo(`mo-b-${s.type}-${fc}-${stages}`, () => sosfilt(sos, x));
        const yz = memo(`mo-z-${s.type}-${fc}-${stages}`, () => sosfiltfilt(sos, x, Math.min(x.length - 1, Math.round(3 * MFS / fc))));
        const trans = hp ? fc : Math.max(2, 0.5 * fc), Nwant = odd(3.3 * MFS / trans), N = Math.min(Nwant, 2001), D = (N - 1) / 2;
        const h = memo(`mo-h-${s.type}-${fc}`, () => firDesign(s.type, fc, MFS, N)), yf = memo(`mo-f-${s.type}-${fc}`, () => fftconv(x, h));
        const shift = s.comp ? D : 0, i0 = Math.round((MBEAT - 0.35) * MFS), L = Math.round(0.9 * MFS), tb = range(L, i => i / MFS - 0.35);
        const cut = (a, sh = 0) => range(L, i => { const j = i0 + i + sh; return j < a.length ? a[j] : NaN; });
        const bo = cut(x), bb = cut(yb), bf = cut(yf, shift), bz = cut(yz);
        plot(cv.beat, {
          xlim: [-0.35, 0.55], ylim: minmax([...bo, ...bb, ...bf.filter(Number.isFinite), ...bz], 0.06), xlabel: 'time from R peak (s)', ylabel: 'mV',
          series: [{ x: tb, y: bo, color: C.ink, width: 1.2, dash: [4, 3] }, { x: tb, y: bb, color: C.accent, width: 1.7 }, { x: tb, y: bf, color: C.c2, width: 1.7 }, { x: tb, y: bz, color: C.c3, width: 1.7 }],
          legend: [['original', C.ink, [4, 3]], ['causal Butterworth', C.accent], [s.comp ? 'FIR (shifted back)' : 'FIR', C.c2], ['zero-phase', C.c3]],
        });
        const lf = range(160, i => -2 + 4.09 * i / 159), wv = lf.map(l => TAU * 10 ** l / MFS);
        const gdb = wv.map(w => 1000 * gdSos(sos, w) / MFS), gdF = 1000 * D / MFS, gmax = Math.max(5, ...gdb.filter(Number.isFinite)) * 1.15;
        plot(cv.gd, {
          xlim: [-2, 2.1], ylim: [-0.05 * gmax, gmax], xticks: [-2, -1, 0, 1, 2], xfmt: logFmt, xlabel: 'frequency (Hz, log scale)', ylabel: 'ms',
          series: [{ x: lf, y: gdb, color: C.accent, width: 1.8 }, { x: lf, y: lf.map(() => gdF), color: C.c2, width: 1.8 }, { x: lf, y: lf.map(() => 0), color: C.c3, width: 1.8, dash: [5, 3] }],
          after: (c, X, Y) => { vline(c, X, Y, Math.log10(fc), [-0.05 * gmax, gmax]); if (gdF > gmax) text(c, `FIR: ${fmtv(gdF)} ms, off the scale ↑`, X(1.9), Y(gmax * 0.9), { size: 11, color: C.c2, align: 'right' }); },
        });
        const mb = wv.map(w => Math.max(-60, db10(magSos(sos, w) ** 2))), mz = mb.map(v => Math.max(-60, 2 * v)), mf = wv.map(w => Math.max(-60, db10(firMag(h, w) ** 2)));
        plot(cv.mag, {
          xlim: [-2, 2.1], ylim: [-60, 5], xticks: [-2, -1, 0, 1, 2], xfmt: logFmt, xlabel: 'frequency (Hz, log scale)', ylabel: 'dB',
          series: [{ x: lf, y: mb, color: C.accent, width: 1.8 }, { x: lf, y: mf, color: C.c2, width: 1.5 }, { x: lf, y: mz, color: C.c3, width: 1.5, dash: [5, 3] }],
          after: (c, X, Y) => vline(c, X, Y, Math.log10(fc), [-60, 5]),
        });
        /* Measurements on the analysed beat (R at index i0 + 0.35 s). */
        const r0 = i0 + Math.round(0.35 * MFS), pr = r0 - Math.round(0.06 * MFS), stp = r0 + Math.round(0.105 * MFS);
        const meas = (a, sh) => {
          let bi = r0 + sh, w = Math.round(0.1 * MFS); for (let i = r0 + sh - w; i <= r0 + sh + w; i++) if (i >= 0 && i < a.length && a[i] > a[bi]) bi = i;
          const dly = (bi - r0 - sh) / MFS * 1000, base = a[pr + sh];
          const rAmp = a[bi] - base, st = a[stp + sh] - base;
          let under = 0; for (let i = bi; i < bi + Math.round(0.1 * MFS) && i < a.length; i++) under = Math.min(under, a[i] - base);
          return { dly, rAmp, st, under };
        };
        const o = meas(x, 0), mB = meas(yb, 0), mF = meas(yf, D), mZ = meas(yz, 0);
        const rl = m => { const v = 100 * (m.rAmp / o.rAmp - 1); return Math.abs(v) < 0.05 ? '0%' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`; };
        const ms = v => `${fm(Math.round(v))} ms`, stE = m => `${f3(m.st - o.st)} mV`;
        const lpTxt = `R-peak delay: Butterworth ${ms(mB.dly)}, FIR ${ms(D / MFS * 1000 + mF.dly)} (${N} taps, constant delay (N − 1)/2 = ${ms(D / MFS * 1000)}), zero-phase ${ms(mZ.dly)}${mZ.dly !== 0 ? ' (the smoothed peak moves a little because the QRS is not symmetric; that is not a delay)' : ''}. R amplitude: Butterworth ${rl(mB)}, FIR ${rl(mF)}, zero-phase ${rl(mZ)}. ` +
          `Dip after the R wave (S wave plus ringing), re baseline: original ${fm(o.under)} mV, Butterworth ${fm(mB.under)} mV, FIR ${fm(mF.under)} mV, zero-phase ${fm(mZ.under)} mV.`;
        const hpTxt = `ST level change (J + 60 ms re PR): Butterworth ${stE(mB)}, FIR ${stE(mF)}, zero-phase ${stE(mZ)}; R amplitude: Butterworth ${rl(mB)}, FIR ${rl(mF)}, zero-phase ${rl(mZ)}. FIR delay ${ms(D / MFS * 1000)} (${N} taps${Nwant > N ? `, capped from ${Nwant}: the transition band is about ${fmtv(3.3 * MFS / N)} Hz wide instead of ${fc} Hz` : ''}).`;
        const lesson = ' The causal Butterworth delays different frequencies by different amounts (nonlinear phase), so the wave changes shape; the FIR delays every frequency equally, so its shape is kept once you shift it back; the zero-phase filter has no delay at all but needs the future, so it works only offline (and, running twice, it squares the gain, so it cuts more at the same cutoff).';
        T.out.textContent = `${hp ? 'High' : 'Low'}-pass at ${fc} Hz, Butterworth order ${s.order}. ` + (hp ? hpTxt : lpTxt) + lesson;
      },
    };

    /* ================= 4.2 Smoothing and differentiating noisy signals ================= */
    const SFS = 250;
    /* Savitzky–Golay first-derivative coefficients c[−m..m] for a polynomial of order p (least-squares slope at the center). */
    function sgDeriv(m, p) {
      const P = p + 1, A = range(P, () => new Float64Array(P));
      for (let k = -m; k <= m; k++) for (let i = 0; i < P; i++) for (let j = 0; j < P; j++) A[i][j] += k ** (i + j);
      /* Solve A·u = e1 (row 1 of the inverse) by Gauss–Jordan; then c_k = Σ_j u_j k^j. */
      const M = A.map((row, i) => [...row, i === 1 ? 1 : 0]);
      for (let c = 0; c < P; c++) {
        let pv = c; for (let r = c + 1; r < P; r++) if (Math.abs(M[r][c]) > Math.abs(M[pv][c])) pv = r;
        [M[c], M[pv]] = [M[pv], M[c]];
        const d = M[c][c]; for (let j = c; j <= P; j++) M[c][j] /= d;
        for (let r = 0; r < P; r++) if (r !== c) { const f = M[r][c]; for (let j = c; j <= P; j++) M[r][j] -= f * M[c][j]; }
      }
      const u = M.map(row => row[P]);
      return range(2 * m + 1, i => { const k = i - m; let v = 0; for (let j = 0; j < P; j++) v += u[j] * k ** j; return v; });
    }
    const applyKernel = (x, c) => { const m = (c.length - 1) / 2, y = new Float64Array(x.length).fill(NaN); for (let i = m; i < x.length - m; i++) { let v = 0; for (let k = -m; k <= m; k++) v += c[k + m] * x[i + k]; y[i] = v; } return y; };
    const sgClean = () => memo('sg-clean', () => {
      const { rr } = rrSeries({ hr: 72, dur: 10, seed: 21 }); let t = 0.3; const bt = rr.map(v => { const u = t; t += v; return u; });
      /* Same pulse shape as core ppg() (systolic + dicrotic Gaussians, 0.25 s after each beat), but untruncated, with its exact derivative. */
      const n = Math.round(8 * SFS), x = new Float64Array(n), dx = new Float64Array(n), feet = [], W = [[0.12, 0.055, 1], [0.34, 0.07, 0.4]];
      for (const tb of bt) { const f0 = tb + 0.25; if (f0 > 8) break; feet.push(Math.round(f0 * SFS));
        for (let i = 0; i < n; i++) { const dt = i / SFS - f0; if (dt < -0.5 || dt > 1.5) continue; for (const [mu, sg, a] of W) { const g = a * gauss(dt, mu, sg); x[i] += g; dx[i] -= g * (dt - mu) / (sg * sg); } } }
      return { t: tAxis(n, SFS), x, dx, feet };
    });
    TOOLS.savgol = {
      controls: [
        { k: 'noise', type: 'range', label: 'Noise (RMS, % of pulse height)', min: 0, max: 5, step: 0.5, v: 2, f: v => `${v}%` },
        { k: 'win', type: 'range', label: 'Window length', min: 5, max: 75, step: 2, v: 21, f: v => `${v} samples (${Math.round(v / SFS * 1000)} ms)` },
        { k: 'p', type: 'range', label: 'Savitzky–Golay polynomial order', min: 1, max: 6, step: 1, v: 3, f: v => `${v}` },
        reseed,
      ],
      canvases: [
        { id: 'sig', label: 'Simulated PPG at 250 Hz (arbitrary units against time in s): noisy (grey) and clean (black dashed)', h: 170 },
        { id: 'der', label: 'Its derivative (pulse “velocity”): true (black dashed), central difference (grey), moving average then difference (teal), Savitzky–Golay (orange)', h: 230 },
        { id: 'fr', label: 'Gain (per second) vs frequency (Hz) of each differentiator against the ideal 2πf (black dashed): central difference (grey), moving average + difference (teal), Savitzky–Golay (orange); shaded 0–10 Hz holds nearly all the pulse content', h: 220 },
      ],
      draw: (s, cv, T) => {
        const cl = sgClean(), n = cl.x.length, r = mulberry32((T.seed || 1) * 977), xn = Float64Array.from(cl.x, v => v + s.noise / 100 * randn(r));
        const L = s.win, m = (L - 1) / 2, p = Math.min(s.p, L - 1);
        const cd = applyKernel(xn, [-SFS / 2, 0, SFS / 2]), ma = movavg(xn, L), mad = applyKernel(ma, [-SFS / 2, 0, SFS / 2]);
        const c = sgDeriv(m, p).map(v => v * SFS), sg = applyKernel(xn, c);
        const ta = 2, tb = 5, ia = ta * SFS, ib = tb * SFS, tt = cl.t.slice(ia, ib), sl = a => Array.from(a.slice(ia, ib));
        plot(cv.sig, { xlim: [ta, tb], ylim: minmax([...sl(xn), ...sl(cl.x)], 0.05), xlabel: 'time (s)', ylabel: 'a.u.', series: [{ x: tt, y: sl(xn), color: C.muted, width: 1 }, { x: tt, y: sl(cl.x), color: C.ink, width: 1.2, dash: [4, 3] }] });
        const dl = minmax(sl(cl.dx), 0.25);
        plot(cv.der, {
          xlim: [ta, tb], ylim: dl, xlabel: 'time (s)', ylabel: 'a.u./s',
          series: [{ x: tt, y: sl(cd), color: C.muted, width: 0.8, alpha: 0.6 }, { x: tt, y: sl(mad), color: C.c2, width: 1.4 }, { x: tt, y: sl(sg), color: C.accent, width: 1.8 }, { x: tt, y: sl(cl.dx), color: C.ink, width: 1.2, dash: [4, 3] }],
          legend: [['true', C.ink, [4, 3]], ['central difference', C.muted], ['moving average + difference', C.c2], ['Savitzky–Golay', C.accent]],
        });
        const fr = range(200, i => 0.25 * i), gC = fr.map(f => SFS * Math.abs(Math.sin(TAU * f / SFS)));
        const maG = f => { const w = TAU * f / SFS; return Math.abs(Math.sin(w / 2)) < 1e-9 ? 1 : Math.abs(Math.sin(L * w / 2) / (L * Math.sin(w / 2))); };
        const gM = fr.map((f, i) => gC[i] * maG(f)), gS = fr.map(f => { const w = TAU * f / SFS; let v = 0; for (let k = 1; k <= m; k++) v += c[m + k] * Math.sin(w * k); return 2 * Math.abs(v); });
        plot(cv.fr, {
          xlim: [0, 50], ylim: [0, 320], xlabel: 'frequency (Hz)', ylabel: 'gain (1/s)',
          series: [{ x: fr, y: fr.map(f => TAU * f), color: C.ink, width: 1.2, dash: [4, 3] }, { x: fr, y: gC, color: C.muted, width: 1.4 }, { x: fr, y: gM, color: C.c2, width: 1.6 }, { x: fr, y: gS, color: C.accent, width: 1.8 }],
          after: (c2, X, Y) => shade(c2, X, Y, [[0, 10]], C.c2, 0.07),
          legend: [['ideal 2πf', C.ink, [4, 3]], ['central diff.', C.muted], ['MA + diff.', C.c2], ['Savitzky–Golay', C.accent]],
        });
        const lo = m + 1, hi = n - m - 1, err = a => { let e = 0, k = 0; for (let i = lo; i < hi; i++) { e += (a[i] - cl.dx[i]) ** 2; k++; } return Math.sqrt(e / k); };
        /* Peak upslope: the value at the true instant of steepest rise, averaged over beats (noise averages out, flattening remains). */
        const pk = []; for (const f of cl.feet) { let bi = f; for (let i = f; i < Math.min(n, f + Math.round(0.2 * SFS)); i++) if (cl.dx[i] > cl.dx[bi]) bi = i; if (bi > lo && bi < hi) pk.push(bi); }
        const pAt = a => mean(pk.map(i => a[i])), tru = pAt(cl.dx), fl = a => `${fmtv(pAt(a))} (${pAt(a) < tru ? '−' : '+'}${fmtv(Math.abs(100 * (pAt(a) / tru - 1)))}%)`;
        const eC = err(cd), eM = err(mad), eS = err(sg), best = [['central difference', eC], ['moving average + difference', eM], ['Savitzky–Golay', eS]].sort((a, b) => a[1] - b[1])[0][0];
        const flatS = 1 - pAt(sg) / tru, flatM = 1 - pAt(mad) / tru;
        T.out.textContent = `RMS error of the derivative (true peak upslope ${fmtv(tru)} a.u./s): central difference ${fmtv(eC)}, moving average + difference ${fmtv(eM)}, Savitzky–Golay ${fmtv(eS)} a.u./s — best here: ${best}. ` +
          `Peak upslope at the true instant, averaged over beats: moving average ${fl(mad)}, Savitzky–Golay ${fl(sg)}. ` +
          `The central difference has gain 2πf at low frequency but keeps rising to ${SFS} per second at ${Math.round(SFS / 4)} Hz (fs/4), where there is only noise; smoothing first cuts that gain. ` +
          (flatS > 0.05 || flatM > 0.05 ? `A window of ${Math.round(L / SFS * 1000)} ms is not short next to the ~120 ms upstroke, so smoothing flattens the peak: by ${fmtv(100 * flatM)}% with the moving average and ${fmtv(100 * flatS)}% with Savitzky–Golay, whose polynomial bends to follow it. ` : `A window of ${Math.round(L / SFS * 1000)} ms is short next to the ~120 ms upstroke, so peaks are kept; a longer window would suppress more noise. `) +
          (eS > eC ? 'With so few points, this Savitzky–Golay filter is barely smoothing: it amplifies noise even more than the central difference. ' : '') +
          `${p !== s.p ? `(Order capped at ${p}, one less than the window.) ` : ''}${p % 2 === 0 ? `Order ${p} gives the same derivative filter as order ${p - 1}: the even term does not affect the slope at the center.` : `Higher orders follow the peak better but pass more noise.`}`;
      },
    };
  }

  /* ——— Part 2: weeks 5–8 (ECG analysis, heart rate variability, PPG and pulse oximetry, breathing and skin conductance) ——— */
  {
    const seedOf = T => T.seed || 1;
    const argmax = (x, a, b) => { a = Math.max(0, a); b = Math.min(x.length - 1, b); let k = a; for (let i = a; i <= b; i++) if (x[i] > x[k]) k = i; return k; };
    const argmin = (x, a, b) => { a = Math.max(0, a); b = Math.min(x.length - 1, b); let k = a; for (let i = a; i <= b; i++) if (x[i] < x[k]) k = i; return k; };
    const pct = v => `${round(100 * v, 1)}%`;
    const ms = v => `${Number.isFinite(v) ? Math.round(1000 * v) : '–'} ms`;
    /* Signed number with a typographic minus, and plain 0 when it rounds to zero (no “−0”). */
    const sgn = (v, d = 1) => { const a = round(Math.abs(v), d); return +a === 0 ? '0' : `${v < 0 ? '−' : '+'}${a}`; };
    /* Mark each detection as a hit (true) or false alarm, matching greedily to unused true events within tol samples. */
    function matchDet(det, truth, tol) {
      const used = new Uint8Array(truth.length);
      const hit = det.map(d => { let best = -1, bd = tol + 1; truth.forEach((t, i) => { const e = Math.abs(d - t); if (!used[i] && e <= tol && e < bd) { bd = e; best = i; } }); if (best >= 0) used[best] = 1; return best >= 0; });
      return { hit, missed: truth.filter((_, i) => !used[i]) };
    }
    /* Natural cubic spline through (x, y), evaluated at xq (held constant beyond the ends). */
    function spline(x, y, xq) {
      const n = x.length; if (n < 3) return interp(x, y, xq);
      const h = Float64Array.from({ length: n - 1 }, (_, i) => Math.max(1e-9, x[i + 1] - x[i]));
      const M = new Float64Array(n), cp = new Float64Array(n), dp = new Float64Array(n);
      for (let i = 1; i < n - 1; i++) {
        const a = h[i - 1], b = 2 * (h[i - 1] + h[i]), c = h[i], d = 6 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1]);
        const den = b - a * cp[i - 1]; cp[i] = c / den; dp[i] = (d - a * dp[i - 1]) / den;
      }
      for (let i = n - 2; i >= 1; i--) M[i] = dp[i] - cp[i] * M[i + 1];
      const out = new Float64Array(xq.length); let j = 0;
      for (let q = 0; q < xq.length; q++) {
        const t = clamp(xq[q], x[0], x[n - 1]);
        while (j < n - 2 && x[j + 1] < t) j++;
        const hh = h[j], A = x[j + 1] - t, B = t - x[j];
        out[q] = M[j] * A ** 3 / (6 * hh) + M[j + 1] * B ** 3 / (6 * hh) + (y[j] / hh - M[j] * hh / 6) * A + (y[j + 1] / hh - M[j + 1] * hh / 6) * B;
      }
      return out;
    }
    /* Lomb–Scargle periodogram of unevenly sampled (t, x), scaled to a one-sided PSD (units²/Hz) whose integral is about the variance. */
    function lomb(t, x, freqs) {
      const N = t.length, m = mean(x), y = Array.from(x, v => v - m), T = t[N - 1] - t[0];
      return freqs.map(f => {
        const w = TAU * f; let s2 = 0, c2 = 0;
        for (let i = 0; i < N; i++) { s2 += Math.sin(2 * w * t[i]); c2 += Math.cos(2 * w * t[i]); }
        const tau = Math.atan2(s2, c2) / (2 * w); let yc = 0, ys = 0, cc = 0, ss = 0;
        for (let i = 0; i < N; i++) { const c = Math.cos(w * (t[i] - tau)), s = Math.sin(w * (t[i] - tau)); yc += y[i] * c; ys += y[i] * s; cc += c * c; ss += s * s; }
        return 0.5 * (yc * yc / (cc || 1) + ys * ys / (ss || 1)) * 2 * T / N;
      });
    }
    /* Hann-windowed, zero-padded periodogram; returns { f, p } (p normalized to its maximum within [lo, hi]). */
    function pgram(x, fs, nfft = 2048) {
      const n = Math.min(x.length, nfft), w = windowFn('hann', n), m = mean(x), re = new Float64Array(nfft), im = new Float64Array(nfft);
      for (let i = 0; i < n; i++) re[i] = (x[i] - m) * w[i];
      fft(re, im);
      return { f: range(nfft / 2 + 1, k => k * fs / nfft), p: range(nfft / 2 + 1, k => re[k] * re[k] + im[k] * im[k]) };
    }
    const peakFreq = ({ f, p }, lo, hi) => { let k = -1; for (let i = 0; i < f.length; i++) if (f[i] >= lo && f[i] <= hi && (k < 0 || p[i] > p[k])) k = i; return k < 0 ? NaN : f[k]; };
    const zs = x => { const m = mean(x), s = sd(x) || 1; return Array.from(x, v => (v - m) / s); };

    /* ===== 5.1 Pan–Tompkins QRS detection ===== */
    const PT_FS = 250, PT_DUR = 20;
    function ptSignal(emgN, wan, ect, seed) {
      return memo(`pt|${emgN}|${wan}|${ect}|${seed}`, () => {
        const { rr, kind } = rrSeries({ hr: 72, dur: PT_DUR, ectopic: ect ? 0.3 : 0, seed });
        const e = ecg({ fs: PT_FS, dur: PT_DUR, rr, kind }), n = e.x.length;
        const nz = bandNoise(n, PT_FS, 10, 100, seed + 4), w = wander(e.t, wan / 1.6, seed + 3);
        const x = Float64Array.from(e.x, (v, i) => v + w[i] + emgN * nz[i]);
        return { t: e.t, x, r: e.r, kinds: e.beats.map(b => b.kind) };
      });
    }
    function panTompkins(x, fs, winMs) {
      const n = x.length, bp = bandpass(x, 5, 15, fs, 1), d = new Float64Array(n);
      for (let i = 2; i < n - 2; i++) d[i] = (2 * bp[i + 1] + bp[i + 2] - 2 * bp[i - 1] - bp[i - 2]) * fs / 8; // five-point derivative (mV/s)
      const sq = d.map(v => v * v), L = Math.max(1, Math.round(winMs / 1000 * fs)), mwi = movavg(sq, L);
      const pk = findPeaks(mwi, 0, Math.round(0.2 * fs)); // 200 ms refractory period
      const init = mwi.slice(0, 2 * fs);
      let spki = Math.max(...init) / 3, npki = mean(init) / 2, thr = npki + 0.25 * (spki - npki);
      const det = [], slopes = [], noisePk = [], thrTrace = [[0, thr]];
      const sw = Math.round(0.075 * fs), slopeAt = p => { let s = 0; for (let i = Math.max(0, p - sw); i <= Math.min(n - 1, p + sw); i++) s = Math.max(s, Math.abs(d[i])); return s; };
      let tRejects = 0, searchbacks = 0;
      for (const p of pk) {
        const v = mwi[p];
        if (v > thr) {
          const last = det[det.length - 1], sl = slopeAt(p);
          if (det.length && p - last < 0.36 * fs && sl < 0.5 * slopes[slopes.length - 1]) { npki = 0.125 * v + 0.875 * npki; noisePk.push(p); tRejects++; }
          else {
            if (det.length >= 2) { // search back for a missed beat when the gap exceeds 166% of the recent mean RR
              const rrs = det.slice(-9).map((q, i, a) => (i ? q - a[i - 1] : 0)).slice(1), rrAvg = mean(rrs);
              if (p - last > 1.66 * rrAvg) {
                const cand = noisePk.filter(q => q > last + 0.36 * fs && q < p - 0.36 * fs && mwi[q] > 0.5 * thr);
                if (cand.length) { const q = cand.reduce((a, b) => (mwi[b] > mwi[a] ? b : a)); det.push(q); slopes.push(slopeAt(q)); spki = 0.25 * mwi[q] + 0.75 * spki; searchbacks++; }
              }
            }
            det.push(p); slopes.push(sl); spki = 0.125 * v + 0.875 * spki;
          }
        } else { npki = 0.125 * v + 0.875 * npki; noisePk.push(p); }
        thr = npki + 0.25 * (spki - npki);
        thrTrace.push([p / fs, thr]);
      }
      const sr = Math.max(Math.round(0.1 * fs), L >> 1), R = det.map(p => argmax(bp, p - sr, p + sr));
      return { bp, d, sq, mwi, pk, det, R, thrTrace, tRejects, searchbacks };
    }
    TOOLS.qrs = {
      controls: [
        { k: 'emg', type: 'range', label: 'Muscle (EMG) noise', min: 0, max: 0.6, step: 0.02, v: 0.1, f: v => `${v} mV RMS` },
        { k: 'wan', type: 'range', label: 'Baseline wander', min: 0, max: 1.5, step: 0.1, v: 0.5, f: v => `${v} mV` },
        { k: 'win', type: 'range', label: 'Integration window', min: 40, max: 400, step: 10, v: 150, f: v => `${v} ms` },
        { k: 'ect', type: 'check', label: 'Ectopic (ventricular) beats', v: false },
        { k: 'stage', type: 'select', label: 'Show stage', v: 'mwi', opts: [['raw', '0. Raw ECG'], ['bp', '1. Band-pass 5–15 Hz'], ['der', '2. Derivative'], ['sq', '3. Squared'], ['mwi', '4. Moving-window integral + threshold']] },
        reseed,
      ],
      canvases: [
        { id: 'ecg', label: 'ECG (20 s) with the true R peaks (gray rings), correct detections (teal dots), false detections (purple dots), and missed beats (purple rings)', h: 200 },
        { id: 'st', label: 'The chosen Pan–Tompkins stage (dark line); on the last stage, the adaptive threshold (orange steps) and the accepted peaks (teal dots)', h: 220 },
      ],
      draw: (s, cv, T) => {
        const fs = PT_FS, sig = ptSignal(s.emg, s.wan, s.ect, seedOf(T)), pt = panTompkins(sig.x, fs, s.win);
        const tol = Math.round(0.05 * fs), sc = score(pt.R, sig.r, tol), mk = matchDet(pt.R, sig.r, tol);
        const tt = i => i / fs, hitT = pt.R.filter((_, i) => mk.hit[i]), fpT = pt.R.filter((_, i) => !mk.hit[i]);
        const yl = minmax(sig.x);
        strip(cv.ecg, sig.t, sig.x, {
          ylabel: 'mV', ylim: yl,
          series: [
            { x: sig.r.map(tt), y: sig.r.map(i => sig.x[i]), type: 'rings', color: C.muted, r: 5 },
            { x: hitT.map(tt), y: hitT.map(i => sig.x[i]), type: 'dots', color: C.c2, r: 3 },
            { x: fpT.map(tt), y: fpT.map(i => sig.x[i]), type: 'dots', color: C.c3, r: 4 },
            { x: mk.missed.map(tt), y: mk.missed.map(i => sig.x[i]), type: 'rings', color: C.c3, r: 7 },
          ],
        });
        const st = { raw: [sig.x, 'mV'], bp: [pt.bp, 'mV'], der: [pt.d, 'mV/s'], sq: [pt.sq, '(mV/s)²'], mwi: [pt.mwi, '(mV/s)²'] }[s.stage];
        const y = st[0], extra = [];
        let ylim = minmax(y);
        if (s.stage === 'mwi') {
          const th = pt.thrTrace.concat([[PT_DUR, pt.thrTrace[pt.thrTrace.length - 1][1]]]);
          extra.push({ x: th.map(v => v[0]), y: th.map(v => v[1]), color: C.accent, step: true, width: 1.5 });
          extra.push({ x: pt.det.map(tt), y: pt.det.map(i => pt.mwi[i]), type: 'dots', color: C.c2, r: 3 });
          ylim = [0, Math.max(...pt.mwi) * 1.08 || 1];
        }
        const th = thin(sig.t, y);
        plot(cv.st, { xlim: [0, PT_DUR], ylim, xlabel: 'time (s)', ylabel: st[1], series: [{ x: th.x, y: th.y, color: C.ink, width: 1.1 }, ...extra] });
        const nV = sig.kinds.filter(k => k === 'V').length;
        const stageTxt = {
          raw: 'Raw ECG: wander and muscle noise ride on the beats.',
          bp: 'The 5–15 Hz band-pass removes baseline wander (below 5 Hz) and much of the muscle noise and T wave, keeping the QRS energy.',
          der: 'The derivative emphasizes the steep QRS slopes over the slower P and T waves.',
          sq: 'Squaring makes every value positive and boosts large slopes over small ones.',
          mwi: `The ${s.win} ms moving-window integral turns each QRS into one hump; peaks above the adaptive threshold (a quarter of the way from the noise-peak level to the signal-peak level) count as beats.`,
        }[s.stage];
        let why;
        if (sc.fp === 0 && sc.fn === 0) why = s.emg >= 0.2 ? 'No errors: the 5–15 Hz band-pass removes most muscle noise, which lies mostly above 20 Hz.' : 'No errors at this noise level.';
        else {
          const w = [];
          if (sc.fp) w.push(`${sc.fp} false detection${sc.fp > 1 ? 's' : ''}: ${s.win > 250 && s.emg < 0.3 ? 'the long window merged QRS and T-wave energy into wide plateaus, and ripples on them made extra peaks' : 'muscle noise in the 10–20 Hz overlap with the QRS band built humps in the integral that crossed the threshold'}`);
          if (sc.fn) w.push(`${sc.fn} missed beat${sc.fn > 1 ? 's' : ''}: ${s.win > 250 ? 'the long window merged neighboring humps or raised the noise level, so the threshold climbed above some beats' : s.ect && s.emg < 0.2 ? 'a wide ectopic beat has less energy in the 5–15 Hz band than the narrow beats that set the signal level' : 'noise raised the noise-peak estimate, so the threshold climbed above some beats'}`);
          why = w.join('; ') + '.';
        }
        const winTxt = s.win < 80 ? ` A ${s.win} ms window is shorter than the QRS (about 90 ms), so each QRS can make several humps; the 200 ms refractory period keeps only one.` : s.win > 250 ? ` A ${s.win} ms window is longer than the QRS and starts to smear the QRS into the T wave.` : '';
        T.out.textContent = `${sig.r.length} true beats${nV ? ` (${nV} ectopic)` : ''}, ${pt.R.length} detected. Sensitivity ${pct(sc.se)}, positive predictive value ${pct(sc.ppv)} (tolerance ±50 ms): ` +
          `${sc.fn} missed, ${sc.fp} false. ${why}${winTxt} ${stageTxt}` + (pt.searchbacks ? ` Search-back recovered ${pt.searchbacks} beat${pt.searchbacks > 1 ? 's' : ''}.` : '');
      },
    };

    /* ===== 5.2 Ensemble averaging and ECG intervals ===== */
    const BT_FS = 500, BT_PRE = 0.3, BT_POST = 0.55;
    const qtTrue = RR => 0.40 - 0.154 * (1 - RR); // Framingham linear QT–RR relation (Sagie et al. 1992): rate-corrected QT 400 ms
    function beatSim(hr, noise, seed) {
      return memo(`bt|${hr}|${noise}|${seed}`, () => {
        const fs = BT_FS, RR0 = 60 / hr, dur = Math.ceil(72 * RR0) + 1;
        const { rr } = rrSeries({ hr, dur, rsa: 0.01, lf: 0.005, noise: 0.004, seed });
        const e = ecg({ fs, dur, rr, qtc: qtTrue(RR0) / Math.sqrt(RR0) }), n = e.x.length;
        const nz = bandNoise(n, fs, 0.5, 100, seed + 5), x = Float64Array.from(e.x, (v, i) => v + noise * nz[i]);
        const lp = lowpass(x, 40, fs), pre = Math.round(BT_PRE * fs), post = Math.round(BT_POST * fs), ep = [], cl = [], info = [];
        e.r.forEach((r0, k) => {
          if (k === 0) return;
          const r = argmax(lp, r0 - Math.round(0.03 * fs), r0 + Math.round(0.03 * fs)); // align on the detected R peak
          if (r - pre < 0 || r + post >= n || ep.length >= 64) return;
          ep.push(x.slice(r - pre, r + post)); cl.push(e.x.slice(r - pre, r + post)); info.push(e.beats[k]);
        });
        return { ep, cl, info, fs };
      });
    }
    function measureBeat(avg, fs, method, rrMean) {
      const y = lowpass(avg, 40, fs), n = y.length, I = t => Math.round((t + BT_PRE) * fs), tt = i => i / fs - BT_PRE;
      const base = mean(y.slice(I(-0.09), I(-0.07))); // PR segment as the isoelectric reference
      const e = y.map(v => Math.abs(v - base)), dy = new Float64Array(n);
      for (let i = 1; i < n - 1; i++) dy[i] = (y[i + 1] - y[i - 1]) * fs / 2;
      // the slow P and T waves are analyzed after a 15 Hz low-pass, which keeps their shape and removes most noise
      const ys = lowpass(avg, 15, fs), es = ys.map(v => Math.abs(v - base)), dys = new Float64Array(n);
      for (let i = 1; i < n - 1; i++) dys[i] = (ys[i + 1] - ys[i - 1]) * fs / 2;
      const iR = argmax(y, I(-0.03), I(0.03));
      let smax = 0; for (let i = I(-0.06); i <= I(0.06); i++) smax = Math.max(smax, Math.abs(dy[i]));
      const quiet = i => e[i] < 0.04 && Math.abs(dy[i]) < 0.05 * smax;
      const run = Math.round(0.006 * fs);
      let on = NaN, off = NaN;
      for (let i = iR; i > I(-0.2); i--) { let ok = true; for (let j = 0; j < run; j++) if (!quiet(i - j)) { ok = false; break; } if (ok) { on = i; break; } }
      for (let i = iR; i < I(0.2); i++) { let ok = true; for (let j = 0; j < run; j++) if (!quiet(i + j)) { ok = false; break; } if (ok) { off = i; break; } }
      let pOn = NaN, tEnd = NaN, iP = NaN, iT = NaN;
      if (Number.isFinite(on)) {
        iP = argmax(ys, I(-0.28), on - Math.round(0.02 * fs));
        for (let i = iP; i > 0; i--) if (es[i] < 0.015) { pOn = i; break; }
      }
      if (Number.isFinite(off)) {
        const hiT = Math.min(I(BT_POST) - 1, I(rrMean - 0.22));
        iT = argmax(ys, off + Math.round(0.05 * fs), hiT);
        if (method === 'thr') { for (let i = iT; i <= hiT; i++) if (es[i] < 0.015) { tEnd = i; break; } }
        else {
          const k = argmin(dys, iT, Math.min(hiT, iT + Math.round(0.15 * fs)));
          if (dys[k] < 0) tEnd = k + (base - ys[k]) / dys[k] * fs; // where the tangent at the steepest down-slope meets the baseline
        }
      }
      return { y, base, on: tt(on), off: tt(off), pOn: tt(pOn), tEnd: tt(tEnd), iP, iT };
    }
    TOOLS.beats = {
      controls: [
        { k: 'hr', type: 'range', label: 'Heart rate', min: 40, max: 100, step: 5, v: 70, f: v => `${v} bpm` },
        { k: 'noise', type: 'range', label: 'Noise', min: 0, max: 0.1, step: 0.005, v: 0.04, f: v => `${Math.round(v * 1000)} µV RMS` },
        { k: 'N', type: 'range', label: 'Beats averaged N', min: 1, max: 64, step: 1, v: 16 },
        { k: 'tm', type: 'select', label: 'T-wave end', v: 'tan', opts: [['tan', 'Tangent method'], ['thr', 'Threshold (15 µV from baseline)']] },
        reseed,
      ],
      canvases: [
        { id: 'ov', label: 'Up to 20 aligned single beats (gray) and their ensemble average (orange); solid teal lines: measured P onset, QRS onset and offset, T end; dashed gray: true values', h: 240 },
        { id: 'nz', label: 'Residual noise in the average against the number of beats averaged (dots) and the 1/√N prediction (dashed)', h: 220, half: true },
        { id: 'qtc', label: 'Rate-corrected QT (QTc, ms) against heart rate (bpm) for the simulated heart: true (gray dashed), Bazett (orange), Fridericia (teal); dots: from the QT measured at this heart rate', h: 220, half: true },
      ],
      draw: (s, cv, T) => {
        const B = beatSim(s.hr, s.noise, seedOf(T)), fs = B.fs, N = Math.min(s.N, B.ep.length), L = B.ep[0].length;
        const avg = new Float64Array(L), avc = new Float64Array(L), resid = [];
        for (let k = 0; k < B.ep.length; k++) {
          for (let i = 0; i < L; i++) { avg[i] += B.ep[k][i]; avc[i] += B.cl[k][i]; }
          let r = 0; for (let i = 0; i < L; i++) r += ((avg[i] - avc[i]) / (k + 1)) ** 2;
          resid.push(Math.sqrt(r / L));
        }
        const A = new Float64Array(L), Ac = new Float64Array(L);
        for (let k = 0; k < N; k++) for (let i = 0; i < L; i++) { A[i] += B.ep[k][i] / N; Ac[i] += B.cl[k][i] / N; }
        const info = B.info.slice(0, N), rrM = mean(info.map(b => b.rr)), qtT = mean(info.map(b => b.qt));
        const m = measureBeat(A, fs, s.tm, rrM);
        const tAx = range(L, i => i / fs - BT_PRE);
        const truth = { pOn: -0.045 - 0.16, on: -0.045, off: 0.045, tEnd: -0.045 + qtT };
        const sers = B.ep.slice(0, Math.min(20, N)).map(ep => ({ x: tAx, y: Array.from(ep), color: C.muted, width: 0.7, alpha: 0.35 }));
        const yl = minmax([...A, ...B.ep[0]], 0.06);
        plot(cv.ov, {
          xlim: [-BT_PRE, BT_POST], ylim: [Math.min(yl[0], -0.45), Math.max(yl[1], 1.3)], xlabel: 'time from R peak (s)', ylabel: 'mV',
          series: [...sers, { x: tAx, y: Array.from(A), color: C.accent, width: 2 }],
          after: (c, X, Y) => {
            for (const k of ['pOn', 'on', 'off', 'tEnd']) {
              vline(c, X, Y, truth[k], [-0.45, 1.3], C.muted, [4, 3]);
              if (Number.isFinite(m[k])) vline(c, X, Y, m[k], [-0.45, 1.3], C.c2, []);
            }
          },
        });
        const nx = range(64, i => i + 1).filter(k => k <= B.ep.length), s1 = resid[0];
        plot(cv.nz, {
          xlim: [0, 65], ylim: [0, Math.max(s1, 0.005) * 1000 * 1.25], xlabel: 'beats averaged N', ylabel: 'µV RMS',
          series: [{ x: nx, y: nx.map(k => s1 * 1000 / Math.sqrt(k)), color: C.muted, dash: [4, 3], width: 1.3 },
            { x: nx, y: nx.map(k => resid[k - 1] * 1000), type: 'dots', color: C.c2, r: 2 },
            { x: [N], y: [resid[N - 1] * 1000], type: 'rings', color: C.accent, r: 6 }],
        });
        const hrs = range(61, i => 40 + i), qtc = (f, h) => qtTrue(60 / h) / f(60 / h) * 1000;
        const qtM = m.tEnd - m.on, bz = qtM / Math.sqrt(rrM), fr = qtM / Math.cbrt(rrM);
        plot(cv.qtc, {
          xlim: [40, 100], ylim: [350, 460], xlabel: 'heart rate (bpm)', ylabel: 'QTc (ms)',
          series: [{ x: hrs, y: hrs.map(() => 400), color: C.muted, dash: [4, 3], width: 1.3 },
            { x: hrs, y: hrs.map(h => qtc(Math.sqrt, h)), color: C.accent }, { x: hrs, y: hrs.map(h => qtc(Math.cbrt, h)), color: C.c2 },
            { x: [60 / rrM], y: [bz * 1000], type: 'dots', color: C.accent, r: 4 }, { x: [60 / rrM], y: [fr * 1000], type: 'dots', color: C.c2, r: 4 }],
          legend: [['true', C.muted, [4, 3]], ['Bazett', C.accent], ['Fridericia', C.c2]],
        });
        const pr = m.on - m.pOn, qrsD = m.off - m.on, ok = [pr, qrsD, qtM].every(Number.isFinite);
        const eQT = qtM - qtT, noisy = ok && (Math.abs(pr - 0.16) > 0.015 || Math.abs(qrsD - 0.09) > 0.015 || (s.tm === 'thr' ? Math.abs(eQT) > 0.015 : eQT > 0.005 || eQT < -0.035));
        const verdict = !ok ? ' One onset or offset was not found: the rule never saw a quiet stretch, because noise kept the signal away from baseline. Average more beats.'
          : noisy ? ` Residual noise of ${Math.round(resid[N - 1] * 1000)} µV is enough to trip the onset and offset rules (errors above 15 ms). Average more beats.`
          : s.tm === 'tan' ? ` The tangent method reads QT ${ms(-eQT)} short: it ends T where the steepest down-slope meets the baseline, before the wave has fully returned. It is used because it is robust to noise.`
          : ' The measurements are within about 10 ms of the truth.';
        T.out.textContent = `Average of ${N} beat${N > 1 ? 's' : ''}: residual noise ${Math.round(resid[N - 1] * 1000)} µV RMS (one beat: ${Math.round(s1 * 1000)} µV; 1/√N predicts ${Math.round(s1 * 1000 / Math.sqrt(N))} µV). ` +
          `PR ${ms(pr)} (true 160 ms), QRS ${ms(qrsD)} (true 90 ms), QT ${ms(qtM)} (true ${ms(qtT)}).${verdict} ` +
          `Mean RR ${ms(rrM)} (${Math.round(60 / rrM)} bpm): QTc Bazett ${ms(bz)}, Fridericia ${ms(fr)}; this simulated heart’s rate-independent QTc is 400 ms` +
          (s.hr >= 85 || s.hr <= 55 ? `. With the true QT, Bazett gives ${ms(qtT / Math.sqrt(rrM))} and Fridericia ${ms(qtT / Math.cbrt(rrM))}: Bazett ${s.hr >= 85 ? 'over-corrects at this fast rate' : 'under-corrects at this slow rate, and Fridericia reads high'}.` : '.');
      },
    };

    /* ===== 6.1 Time-domain HRV and the Poincaré plot ===== */
    const HRV_SCEN = {
      rest: { hr: 65, rsa: 0.04, br: 15, lf: 0.03, noise: 0.012, ectopic: 0, name: 'rest, breathing 15/min' },
      paced: { hr: 65, rsa: 0.12, br: 6, lf: 0.02, noise: 0.012, ectopic: 0, name: 'slow paced breathing, 6/min' },
      stress: { hr: 95, rsa: 0.008, br: 18, lf: 0.012, noise: 0.005, ectopic: 0, name: 'mental stress' },
      ectopic: { hr: 65, rsa: 0.04, br: 15, lf: 0.03, noise: 0.012, ectopic: 0.03, name: 'rest with ectopic beats' },
    };
    function flagEctopic(rr) {
      return rr.map((v, i) => { const nb = []; for (let j = Math.max(0, i - 5); j <= Math.min(rr.length - 1, i + 5); j++) if (j !== i) nb.push(rr[j]); const md = median(nb); return Math.abs(v - md) > 0.2 * md; });
    }
    function fillFlagged(rr, flag) {
      return rr.map((v, i) => {
        if (!flag[i]) return v;
        let a = i - 1, b = i + 1; while (a >= 0 && flag[a]) a--; while (b < rr.length && flag[b]) b++;
        if (a < 0 && b >= rr.length) return v; if (a < 0) return rr[b]; if (b >= rr.length) return rr[a];
        return rr[a] + (rr[b] - rr[a]) * (i - a) / (b - a);
      });
    }
    const hrvStats = rr => {
      const d = rr.slice(1).map((v, i) => v - rr[i]), sdnn = sd(rr), sd1 = sd(d) / Math.SQRT2;
      return { hr: 60 / mean(rr), sdnn, rmssd: Math.sqrt(mean(d.map(v => v * v))), pnn50: d.filter(v => Math.abs(v) > 0.05).length / Math.max(1, d.length), sd1, sd2: Math.sqrt(Math.max(0, 2 * sdnn * sdnn - sd1 * sd1)) };
    };
    TOOLS.hrv = {
      controls: [
        { k: 'sc', type: 'select', label: 'Scenario', v: 'rest', opts: Object.entries(HRV_SCEN).map(([k, v]) => [k, v.name[0].toUpperCase() + v.name.slice(1)]) },
        { k: 'len', type: 'range', label: 'Recording length', min: 1, max: 5, step: 1, v: 5, f: v => `${v} min` },
        { k: 'fix', type: 'check', label: 'Correct ectopic beats (interpolate)', v: false },
        reseed,
      ],
      canvases: [
        { id: 'tach', label: 'RR tachogram: each interval against time (dark line; corrected series in orange when correction is on); purple rings: intervals flagged as ectopic', h: 240, half: true },
        { id: 'pc', label: 'Poincaré plot: each RR interval against the next (dark dots), with the ellipse (orange) whose half-widths are SD1 (across the identity line) and SD2 (along it); gray dashed: line of identity', h: 240, half: true },
      ],
      draw: (s, cv, T) => {
        const P = HRV_SCEN[s.sc], { rr: rr0, kind: kd } = memo(`hrv|${s.sc}|${s.len}|${seedOf(T)}`, () => rrSeries({ ...P, dur: 60 * s.len, seed: seedOf(T) + 11 }));
        const tb = []; let t = 0; const rr = [];
        for (const v of rr0) { if (t + v > 60 * s.len) break; t += v; tb.push(t); rr.push(v); }
        const flag = flagEctopic(rr), nFlag = flag.filter(Boolean).length, rrc = fillFlagged(rr, flag), use = s.fix ? rrc : rr;
        const raw = hrvStats(rr), cor = hrvStats(rrc), st = s.fix ? cor : raw;
        const yl = minmax(rr.map(v => v * 1000));
        plot(cv.tach, {
          xlim: [0, 60 * s.len], ylim: yl, xlabel: 'time (s)', ylabel: 'RR (ms)',
          series: [{ x: tb, y: rr.map(v => v * 1000), color: C.ink, width: 1.1, alpha: s.fix ? 0.35 : 1 },
            ...(s.fix ? [{ x: tb, y: rrc.map(v => v * 1000), color: C.accent, width: 1.4 }] : []),
            { x: tb.filter((_, i) => flag[i]), y: rr.filter((_, i) => flag[i]).map(v => v * 1000), type: 'rings', color: C.c3, r: 4 }],
        });
        const u = use.map(v => v * 1000), m = mean(u), sd1 = st.sd1 * 1000, sd2 = st.sd2 * 1000;
        const ell = range(73, k => { const th = TAU * k / 72, a = sd2 * Math.cos(th), b = sd1 * Math.sin(th); return [m + (a - b) / Math.SQRT2, m + (a + b) / Math.SQRT2]; });
        plot(cv.pc, {
          xlim: yl, ylim: yl, xlabel: 'RRₙ (ms)', ylabel: 'RRₙ₊₁ (ms)',
          series: [{ x: yl, y: yl, color: C.muted, dash: [4, 3], width: 1 }, { x: u.slice(0, -1), y: u.slice(1), type: 'dots', color: C.ink, r: 1.8, alpha: 0.6 },
            { x: ell.map(p => p[0]), y: ell.map(p => p[1]), color: C.accent, width: 1.8 }],
        });
        const f = v => Math.round(v * 1000);
        let msg = `${rr.length} beats in ${s.len} min. Mean HR ${round(st.hr, 1)} bpm · SDNN ${f(st.sdnn)} ms · RMSSD ${f(st.rmssd)} ms · pNN50 ${round(100 * st.pnn50, 1)}% · SD1 ${f(st.sd1)} ms, SD2 ${f(st.sd2)} ms. `;
        if (s.sc === 'ectopic' || nFlag) msg += `${kd.slice(0, rr.length).filter(k => k === 'V').length} ectopic beats (${round(100 * kd.slice(0, rr.length).filter(k => k === 'V').length / rr.length, 1)}% of beats); ${nFlag} intervals flagged (more than 20% from the local median: each ectopic beat makes a short interval and a compensatory long one). Uncorrected RMSSD ${f(raw.rmssd)} ms vs corrected ${f(cor.rmssd)} ms: ${s.fix ? 'interpolating them removes the spurious jumps' : 'these few beats dominate the successive differences, so RMSSD is no longer a vagal index until they are corrected'}. `;
        else if (s.sc === 'paced') msg += 'Slow breathing at 6/min makes large, slow RR swings: SDNN and SD2 grow far more than RMSSD, which weights fast beat-to-beat changes. ';
        else if (s.sc === 'stress') msg += 'Higher heart rate and little respiratory sinus arrhythmia: RMSSD falls, consistent with vagal withdrawal. ';
        else msg += 'RMSSD tracks beat-to-beat (mostly vagal) variation from respiratory sinus arrhythmia; SDNN also includes slower swings. ';
        msg += `${s.len < 5 ? 'Short recordings make SDNN smaller and noisier (it grows with length), so compare only equal lengths; ' : 'Five minutes is the standard short-term length; '}norms fall with age, so compare a person with themselves or with age-matched values.`;
        T.out.textContent = msg;
      },
    };

    /* ===== 6.2 Frequency-domain HRV ===== */
    TOOLS.hrvpsd = {
      controls: [
        { k: 'br', type: 'range', label: 'Breathing rate', min: 4, max: 24, step: 1, v: 15, f: v => `${v} /min (${round(v / 60, 3)} Hz)` },
        { k: 'len', type: 'range', label: 'Recording length', min: 1, max: 5, step: 1, v: 5, f: v => `${v} min` },
        { k: 'meth', type: 'select', label: 'Method', v: 'cubic', opts: [['cubic', 'Cubic spline at 4 Hz + Welch'], ['lin', 'Linear interpolation at 4 Hz + Welch'], ['ls', 'Lomb–Scargle (no resampling)']] },
        reseed,
      ],
      canvases: [
        { id: 'rr', label: 'First 60 s of RR intervals (ms) at their uneven beat times (orange dots) and the evenly resampled 4 Hz series (teal line; not shown for Lomb–Scargle)', h: 230, half: true },
        { id: 'psd', label: 'Power spectral density of the RR intervals (dark line) with the VLF (gray), LF (orange) and HF (teal) bands shaded; dashed: breathing frequency', h: 230, half: true },
      ],
      draw: (s, cv, T) => {
        const R = memo(`psd|${s.br}|${s.len}|${s.meth}|${seedOf(T)}`, () => {
          const { rr } = rrSeries({ hr: 65, dur: 60 * s.len, rsa: 0.04, br: s.br, lf: 0.03, noise: 0.012, seed: seedOf(T) + 21 });
          const tb = [], y = []; let t = 0;
          for (const v of rr) { if (t + v > 60 * s.len) break; t += v; tb.push(t); y.push(v * 1000); }
          const tq = range(Math.floor((tb[tb.length - 1] - tb[0]) * 4) + 1, i => tb[0] + i / 4);
          const yq = s.meth === 'lin' ? interp(tb, y, tq) : spline(tb, y, tq);
          let spec;
          if (s.meth === 'ls') { const f = range(250, i => 0.002 * (i + 1)); spec = { f, p: lomb(tb, y, f) }; }
          else spec = welch(yq, 4, 256);
          return { tb, y, tq, yq, spec, segL: s.meth === 'ls' ? 0 : (() => { let L = 1; while (L * 2 <= Math.min(256, yq.length)) L *= 2; return L; })() };
        });
        const { tb, y, tq, yq, spec, segL } = R, n60 = tb.filter(t => t <= 60).length, q60 = tq.filter(t => t <= 60).length;
        plot(cv.rr, {
          xlim: [0, 60], ylim: minmax(y.slice(0, n60 + 1)), xlabel: 'time (s)', ylabel: 'RR (ms)',
          series: [...(s.meth === 'ls' ? [] : [{ x: tq.slice(0, q60), y: Array.from(yq.slice(0, q60)), color: C.c2, width: 1.3 }]), { x: tb.slice(0, n60), y: y.slice(0, n60), type: 'dots', color: C.accent, r: 2.4 }],
        });
        const vlf = bandPower(spec, 0.0033, 0.04), lf = bandPower(spec, 0.04, 0.15), hf = bandPower(spec, 0.15, 0.4);
        const pmax = Math.max(...spec.p.filter((_, i) => spec.f[i] <= 0.5)) || 1, fb = s.br / 60;
        plot(cv.psd, {
          xlim: [0, 0.5], ylim: [0, pmax * 1.12], xlabel: 'frequency (Hz)', ylabel: 'ms²/Hz',
          series: [{ x: spec.f, y: spec.p, color: C.ink, width: 1.5 }],
          after: (c, X, Y) => { shade(c, X, Y, [[0, 0.04]], C.muted, 0.15); shade(c, X, Y, [[0.04, 0.15]], C.accent, 0.13); shade(c, X, Y, [[0.15, 0.4]], C.c2, 0.13); vline(c, X, Y, fb, [0, pmax * 1.12], C.ink, [4, 3]); },
          legend: [['VLF', C.muted], ['LF', C.accent], ['HF', C.c2]],
        });
        const pLF = peakFreq(spec, 0.04, 0.15), pHF = peakFreq(spec, 0.15, 0.4), ratio = lf / (hf || 1e-9);
        const res = s.meth === 'ls' ? `Lomb–Scargle works on the beat times directly; its resolution is about 1/(${s.len * 60} s) = ${round(1 / (s.len * 60), 4)} Hz.` : `Welch segments of ${segL} samples (${segL / 4} s) give a resolution of ${round(4 / segL, 4)} Hz, averaged over ${(k => `${k} segment${k > 1 ? 's' : ''}`)(Math.max(1, Math.floor((yq.length - segL) / (segL / 2)) + 1))}${s.len <= 2 ? ': few segments, so the estimate is noisy and the LF band holds only a few bins' : ''}.`;
        const inLF = fb < 0.15;
        T.out.textContent = `LF (0.04–0.15 Hz) ${Math.round(lf)} ms², HF (0.15–0.40 Hz) ${Math.round(hf)} ms², LF/HF ${round(ratio, 2)}. Largest peaks: ${round(pLF, 3)} Hz in LF, ${round(pHF, 3)} Hz in HF. The simulated heart has a 0.1 Hz (Mayer-wave) rhythm and respiratory sinus arrhythmia (RSA) at the breathing frequency, ${round(fb, 3)} Hz (${s.br}/min). ` +
          (Math.abs(fb - 0.15) < 0.01 ? 'Breathing right at the 0.15 Hz band edge splits the RSA peak between LF and HF, so LF/HF depends on which bins fall on which side. ' : inLF ? `Breathing below 9/min puts the respiratory sinus arrhythmia, a vagal effect, in the LF band: LF/HF rises although nothing sympathetic changed, which is why LF/HF is a poor index of “sympathovagal balance”. `
            : fb > 0.4 ? 'Breathing above 24/min would move RSA above the HF band. ' : 'RSA sits in the HF band, as the band definitions assume. ') + res;
      },
    };

    /* ===== 7.1 PPG and pulse oximetry ===== */
    const spo2Cal = R => 110 - 25 * R, rFromSpo2 = S => (110 - S) / 25;
    TOOLS.ppg = {
      controls: [
        { k: 'sao2', type: 'range', label: 'True SaO₂', min: 70, max: 100, step: 1, v: 97, f: v => `${v}%` },
        { k: 'pi', type: 'range', label: 'Perfusion index (IR AC/DC)', min: 0.2, max: 5, step: 0.1, v: 2, f: v => `${round(v, 1)}%` },
        { k: 'mot', type: 'range', label: 'Motion artifact', min: 0, max: 2, step: 0.1, v: 0, f: v => `${round(v, 1)}% of light (RMS)` },
        { k: 'amb', type: 'range', label: 'Ambient light (not subtracted)', min: 0, max: 50, step: 5, v: 0, f: v => `${v}% of IR level` },
        reseed,
      ],
      canvases: [
        { id: 'w', label: 'Pulsatile part of the detected red (orange) and infrared (teal) light, as AC/DC in % (sign flipped so that more blood is up)', h: 200 },
        { id: 'r', label: 'Ratio of ratios R for each beat (teal dots), their median (orange line), and the true R (dashed)', h: 220, half: true },
        { id: 'cal', label: 'Illustrative calibration line SpO₂ = 110 − 25·R (gray; each real device has its own curve): true SaO₂ at the true R (black ring) and the estimate from the measured R (orange dot)', h: 220, half: true },
      ],
      draw: (s, cv, T) => {
        const fs = 100, dur = 15, seed = seedOf(T);
        const base = memo(`ppgb|${seed}`, () => {
          const { rr } = rrSeries({ hr: 75, dur, seed: seed + 31 }), bt = []; let t = 0.3; for (const v of rr) { bt.push(t); t += v; }
          const p = ppg({ fs, dur, beatTimes: bt, pat: 0.2 }), lo = Math.min(...p.x), hi = Math.max(...p.x);
          const r = mulberry32(seed + 33), n = p.x.length;
          return { t: p.t, p: p.x.map(v => (v - lo) / (hi - lo)), feet: p.feet, mot: bandNoise(n, fs, 0.3, 3, seed + 34), nr: Float64Array.from({ length: n }, () => randn(r)), ni: Float64Array.from({ length: n }, () => randn(r)) };
        });
        const n = base.p.length, Rt = rFromSpo2(s.sao2), pi = s.pi / 100, dcI = 1, dcR = 0.6, amb = s.amb / 100 * dcI, sn = 0.0003;
        const mod = i => s.mot / 100 * base.mot[i];
        const ir = Float64Array.from({ length: n }, (_, i) => dcI * (1 - pi * base.p[i] - mod(i)) + amb + sn * base.ni[i]);
        const red = Float64Array.from({ length: n }, (_, i) => dcR * (1 - Rt * pi * base.p[i] - mod(i)) + amb + sn * base.nr[i]);
        const irf = lowpass(ir, 5, fs), rdf = lowpass(red, 5, fs), Rs = [], tR = [];
        for (let k = 0; k + 1 < base.feet.length; k++) {
          const a = base.feet[k] - 5, b = base.feet[k + 1] - 5; if (a < 0) continue;
          let mi = Infinity, Mi = -Infinity, mr = Infinity, Mr = -Infinity, si = 0, sr = 0;
          for (let i = a; i < b; i++) { mi = Math.min(mi, irf[i]); Mi = Math.max(Mi, irf[i]); mr = Math.min(mr, rdf[i]); Mr = Math.max(Mr, rdf[i]); si += irf[i]; sr += rdf[i]; }
          Rs.push(((Mr - mr) / (sr / (b - a))) / ((Mi - mi) / (si / (b - a)))); tR.push(base.t[a]);
        }
        const Rm = median(Rs), est = spo2Cal(Rm), dI = mean(irf), dR = mean(rdf);
        const acI = irf.map(v => -(v - dI) / dI * 100), acR = rdf.map(v => -(v - dR) / dR * 100);
        const n8 = 8 * fs, tI = thin(base.t.slice(0, n8), acI.slice(0, n8)), tRd = thin(base.t.slice(0, n8), acR.slice(0, n8));
        plot(cv.w, {
          xlim: [0, 8], ylim: minmax([...acI.slice(0, n8), ...acR.slice(0, n8)]), xlabel: 'time (s)', ylabel: 'AC/DC (%)',
          series: [{ x: tI.x, y: tI.y, color: C.c2, width: 1.4 }, { x: tRd.x, y: tRd.y, color: C.accent, width: 1.4 }],
          legend: [['infrared (940 nm)', C.c2], ['red (660 nm)', C.accent]],
        });
        const ry = minmax([...Rs, Rt, Rm]);
        plot(cv.r, {
          xlim: [0, dur], ylim: [Math.max(0, ry[0]), ry[1]], xlabel: 'time (s)', ylabel: 'R',
          series: [{ x: [0, dur], y: [Rt, Rt], color: C.muted, dash: [4, 3], width: 1.3 }, { x: [0, dur], y: [Rm, Rm], color: C.accent, width: 1.6 }, { x: tR, y: Rs, type: 'dots', color: C.c2, r: 3 }],
        });
        const rx = [0.2, 2.2];
        plot(cv.cal, {
          xlim: rx, ylim: [50, 105], xlabel: 'ratio of ratios R', ylabel: 'SpO₂ (%)',
          series: [{ x: rx, y: rx.map(spo2Cal), color: C.muted, width: 1.3 }, { x: [Rt], y: [s.sao2], type: 'rings', color: C.ink, r: 6 }, { x: [clamp(Rm, 0.2, 2.2)], y: [clamp(est, 50, 105)], type: 'dots', color: C.accent, r: 4.5 }],
        });
        const err = Math.min(100, est) - s.sao2, why = [];
        if (s.mot >= 0.2) why.push('motion modulates red and infrared light by the same fraction, so it pulls R toward 1 and the reading toward 85%, whatever the true value');
        if (s.pi < 0.8) why.push(`at a perfusion index of ${round(s.pi, 1)}% the red pulse is only ${round(Rt * s.pi, 2)}% of its light, so sensor noise inflates the peak-to-trough amplitudes (most for red) and pushes R up`);
        if (s.amb >= 10) why.push('unsubtracted ambient light adds to both DC levels; it lowers the red AC/DC more than the infrared, so R falls and SpO₂ reads high (real oximeters measure with the LEDs off and subtract)');
        T.out.textContent = `R true ${round(Rt, 3)}, measured ${round(Rm, 3)} (median of ${Rs.length} beats, spread ${round(quantile(Rs, 0.25), 2)}–${round(quantile(Rs, 0.75), 2)}). ` +
          `Estimated SpO₂ ${est > 100 ? '100% (capped; calibration gives ' + round(est, 1) + ')' : round(est, 1) + '%'} vs true ${s.sao2}%: error ${sgn(err)} points. ` +
          (why.length ? why.join('; ').replace(/^./, c => c.toUpperCase()) + '. ' : Math.abs(err) < 1.5 ? 'Good perfusion and a still finger: the ratio of ratios recovers SaO₂ well. ' : '') +
          'The calibration line is illustrative: each manufacturer fits its own curve to arterial blood samples (SaO₂) from volunteers breathing low-oxygen mixtures, so the same R reads differently on different devices.';
      },
    };

    /* ===== 7.2 Pulse arrival time ===== */
    const PAT_L = 0.8, PAT_PEP = 0.09;
    const pwvOf = bp => 4.5 * Math.exp(0.01 * (bp - 120)); // m/s, stiffer arteries at higher pressure
    function patSim(bpT, dPep, noise, seed) {
      return memo(`pat|${bpT}|${dPep}|${noise}|${seed}`, () => {
        const fs = 500, dur = 60, { rr } = rrSeries({ hr: 70, dur, rsa: 0.03, seed: seed + 41 });
        const e = ecg({ fs: 250, dur, rr }), n = fs * dur, x = new Float64Array(n);
        const bpAt = t => (t < 30 ? 120 + 15 * Math.sin(TAU * t / 20) : bpT + 4 * Math.sin(TAU * t / 15));
        const beats = e.beats.map(b => { const bp = bpAt(b.t), pep = PAT_PEP + (b.t >= 30 ? dPep / 1000 : 0), ptt = PAT_L / pwvOf(bp); return { t: b.t, bp, pep, ptt, foot: b.t + pep + ptt, stiff: clamp((bp - 90) / 80, 0, 1) }; });
        for (const b of beats) {
          const w = [[0.12 + 0.18 + 0.08 * (1 - b.stiff), 0.07, 0.35]]; // reflected (dicrotic) wave; the systolic upstroke below rises faster than it falls
          const lo = Math.max(0, Math.floor((b.foot - 0.2) * fs)), hi = Math.min(n, Math.ceil((b.foot + 2.5) * fs));
          for (let i = lo; i < hi; i++) {
            const dt = i / fs - b.foot; let v = gauss(dt, 0.1, dt < 0.1 ? 0.035 : 0.09); for (const [mu, sg, a] of w) v += a * gauss(dt, mu, sg);
            x[i] += v + 0.35 / (1 + Math.exp(-(dt - 0.1) / 0.03)) * Math.exp(-Math.max(0, dt - 0.1) / 0.6); // diastolic run-off: volume falls until the next upstroke
          }
        }
        const r = mulberry32(seed + 43);
        for (let i = 0; i < n; i++) x[i] += 0.02 * Math.sin(TAU * 0.25 * i / fs) + noise / 100 * randn(r);
        return { fs, x, xf: lowpass(x, 15, fs), e, beats };
      });
    }
    function footOf(xf, d, fs, tR, method) {
      const a = Math.round((tR + 0.08) * fs), b = Math.min(xf.length - 2, Math.round((tR + 0.6) * fs));
      const ip = argmax(xf, a, b), im = argmin(xf, a, ip), is = argmax(d, im, ip);
      if (method === 'min') return im / fs;
      if (method === 'slope') return is / fs;
      return d[is] > 0 ? is / fs - (xf[is] - xf[im]) / d[is] : im / fs; // intersecting tangents
    }
    TOOLS.pat = {
      controls: [
        { k: 'bp', type: 'range', label: 'Systolic BP in the test period', min: 90, max: 170, step: 5, v: 130, f: v => `${v} mmHg` },
        { k: 'dpep', type: 'range', label: 'Change in pre-ejection period after calibration', min: -40, max: 40, step: 5, v: 0, f: v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} ms` },
        { k: 'foot', type: 'select', label: 'PPG foot', v: 'tan', opts: [['min', 'Minimum'], ['slope', 'Maximum slope'], ['tan', 'Intersecting tangents']] },
        { k: 'noise', type: 'range', label: 'PPG noise', min: 0, max: 10, step: 1, v: 2, f: v => `${v}% of pulse` },
        reseed,
      ],
      canvases: [
        { id: 'w', label: 'ECG (gray, top) and finger PPG (teal, bottom) at the start of the test period; orange dots: detected PPG feet; arrows span the pulse arrival time', h: 210 },
        { id: 'sc', label: 'Pulse arrival time (ms) against systolic BP (mmHg): calibration beats (orange dots), test beats (teal dots), and the calibration line fitted to the first 30 s (gray dashed)', h: 230, half: true },
        { id: 'bp', label: 'True systolic BP (gray dashed) and BP estimated from PAT for each beat (teal dots) against time; orange shading: calibration period', h: 230, half: true },
      ],
      draw: (s, cv, T) => {
        const S = patSim(s.bp, s.dpep, s.noise, seedOf(T)), fs = S.fs, n = S.x.length, d = new Float64Array(n);
        for (let i = 1; i < n - 1; i++) d[i] = (S.xf[i + 1] - S.xf[i - 1]) * fs / 2;
        const bs = S.beats.filter(b => b.t + 0.6 < 60).map(b => ({ ...b, pat: footOf(S.xf, d, fs, b.t, s.foot) - b.t }));
        const cal = bs.filter(b => b.t < 30), test = bs.filter(b => b.t >= 30);
        const mx = mean(cal.map(b => b.pat)), my = mean(cal.map(b => b.bp));
        let sxy = 0, sxx = 0; for (const b of cal) { sxy += (b.pat - mx) * (b.bp - my); sxx += (b.pat - mx) ** 2; }
        const slope = sxx > 0 ? sxy / sxx : 0, est = p => my + slope * (p - mx);
        // waveform window
        const t0 = 30, t1 = 33.5, iE = [Math.round(t0 * 250), Math.round(t1 * 250)], iP = [Math.round(t0 * fs), Math.round(t1 * fs)];
        const ex = S.e.x.slice(iE[0], iE[1]), et = S.e.t.slice(iE[0], iE[1]), em = minmax(ex, 0), pxs = S.xf.slice(iP[0], iP[1]), pm = minmax(pxs, 0);
        const eN = Array.from(ex, v => 1.15 + (v - em[0]) / (em[1] - em[0])), pN = Array.from(pxs, v => (v - pm[0]) / (pm[1] - pm[0]));
        const pt = range(pN.length, i => t0 + i / fs), inW = bs.filter(b => b.t >= t0 && b.t + b.pat < t1);
        plot(cv.w, {
          xlim: [t0, t1], ylim: [-0.1, 2.3], xlabel: 'time (s)', ylabel: 'normalized', yticks: [],
          series: [{ x: Array.from(et), y: eN, color: C.muted, width: 1.2 }, { ...thin(pt, pN), color: C.c2, width: 1.5 },
            { x: inW.map(b => b.t + b.pat), y: inW.map(b => pN[clamp(Math.round((b.t + b.pat - t0) * fs), 0, pN.length - 1)]), type: 'dots', color: C.accent, r: 4 }],
          after: (c, X, Y) => {
            for (const b of inW) {
              vline(c, X, Y, b.t, [-0.1, 2.3], C.muted, [2, 3]);
              c.save(); c.strokeStyle = C.accent; c.lineWidth = 1.5; seg(c, X(b.t), Y(1.05), X(b.t + b.pat), Y(1.05)); seg(c, X(b.t + b.pat) - 5, Y(1.05) - 4, X(b.t + b.pat), Y(1.05)); seg(c, X(b.t + b.pat) - 5, Y(1.05) + 4, X(b.t + b.pat), Y(1.05)); c.restore();
              text(c, `${Math.round(b.pat * 1000)} ms`, X(b.t + b.pat / 2), Y(1.05) - 9, { size: 11, color: C.accent, align: 'center' });
            }
          },
        });
        const allP = bs.map(b => b.pat * 1000), px = minmax(allP), by = minmax([...bs.map(b => b.bp), 80, 175], 0.02);
        plot(cv.sc, {
          xlim: by, ylim: px, xlabel: 'systolic BP (mmHg)', ylabel: 'PAT (ms)',
          series: [{ x: cal.map(b => b.bp), y: cal.map(b => b.pat * 1000), type: 'dots', color: C.accent, r: 2.6 },
            { x: test.map(b => b.bp), y: test.map(b => b.pat * 1000), type: 'dots', color: C.c2, r: 2.6 },
            ...(slope ? [{ x: by, y: by.map(v => (mx + (v - my) / slope) * 1000), color: C.muted, dash: [4, 3], width: 1.3 }] : [])],
          legend: [['calibration', C.accent], ['test', C.c2]],
        });
        const eAll = bs.map(b => est(b.pat));
        plot(cv.bp, {
          xlim: [0, 60], ylim: minmax([...bs.map(b => b.bp), ...eAll.map(v => clamp(v, 40, 260))]), xlabel: 'time (s)', ylabel: 'mmHg',
          series: [{ x: bs.map(b => b.t), y: bs.map(b => b.bp), color: C.muted, dash: [4, 3], width: 1.4 }, { x: bs.map(b => b.t), y: eAll, type: 'dots', color: C.c2, r: 2.6 }],
          after: (c, X, Y) => shade(c, X, Y, [[0, 30]], C.accent, 0.08),
        });
        const errs = test.map(b => est(b.pat) - b.bp), bias = mean(errs), sdE = sd(errs);
        const patT = mean(test.map(b => b.pat)), pepT = PAT_PEP + s.dpep / 1000, pttT = mean(test.map(b => b.ptt));
        const byM = Object.fromEntries(['min', 'tan', 'slope'].map(m => [m, mean(test.map(b => footOf(S.xf, d, fs, b.t, m) - b.t))]));
        const mName = { min: 'minimum', tan: 'intersecting-tangents', slope: 'maximum-slope' }[s.foot];
        const sens = slope ? -1000 / slope : NaN;
        const arr = pepT + pttT;
        T.out.textContent = `Estimated systolic BP in the test period ${Math.round(mean(test.map(b => est(b.pat))))} vs true ${Math.round(mean(test.map(b => b.bp)))} mmHg (bias ${sgn(bias)}, SD ${round(sdE, 1)} mmHg). ` +
          (Math.abs(s.dpep) >= 10 ? `The ${Math.abs(s.dpep)} ms ${s.dpep < 0 ? 'shorter' : 'longer'} pre-ejection period (PEP) shifts every PAT by the same amount, which the calibration reads as a ${s.dpep < 0 ? 'rise' : 'fall'} in BP: PAT includes PEP, which changes with sympathetic drive and contractility, not with BP. `
            : s.bp < 105 || s.bp > 135 ? `The test BP lies outside the calibrated range (105–135 mmHg). The PAT–BP relation is curved (arteries stiffen exponentially with pressure), so the straight calibration line ${Math.abs(bias) > 3 ? 'extrapolates poorly' : 'still holds here, but would drift further out'}. `
            : Math.abs(bias) < 3 ? 'With PEP unchanged and BP within the calibrated range, the per-person line tracks BP. ' : `BP is within the calibrated range and PEP is unchanged, yet the estimate is off by ${round(Math.abs(bias), 1)} mmHg: the foot times are too jittery for this calibration. `) +
          (s.foot === 'min' ? 'The minimum lies at the flat end of diastole, so noise and the breathing-related baseline move it from beat to beat; the tangent and maximum-slope feet sit on the steep upstroke and are steadier. ' : '') +
          `Calibration: PAT shortens by ${round(sens, 2)} ms per mmHg. Mean PAT ${ms(patT)} with the ${mName} foot (minimum ${ms(byM.min)}, tangents ${ms(byM.tan)}, maximum slope ${ms(byM.slope)}), against the model’s true PEP + transit time of ${ms(pepT)} + ${ms(pttT)} = ${ms(arr)}: each foot marks a different point on the upstroke, so absolute PAT and PWV depend on the definition, while calibration absorbs a constant offset. ` +
          `True PWV over the ${PAT_L} m heart-to-finger path is ${round(PAT_L / pttT, 1)} m/s; ignoring PEP, L/PAT gives ${round(PAT_L / patT, 1)} m/s. ` +
          'The slope and offset depend on each person’s arteries, so cuffless BP needs per-person calibration and periodic recalibration.';
      },
    };

    /* ===== 8.1 ECG-derived respiration ===== */
    function edrSim(br, hr, irr, noise, seed) {
      return memo(`edr|${br}|${hr}|${irr}|${noise}|${seed}`, () => {
        const fs = 250, dur = 60, B = breathing({ fs: 25, dur: dur + 2, br, seed: seed + 51, irregular: irr }), bAt = t => B.x[clamp(Math.round(t * 25), 0, B.x.length - 1)];
        const r = mulberry32(seed + 52), rsa = 0.05 * clamp(15 / br, 0.3, 1.5), rr = []; let t = 0.4;
        while (t < dur + 1) { const v = 60 / hr - rsa * bAt(t + 30 / hr) + 0.008 * randn(r); rr.push(v); t += v; } // breathing at mid-interval sets each RR
        const e = ecg({ fs, dur, rr }), n = e.x.length, nz = bandNoise(n, fs, 15, 100, seed + 53);
        const x = Float64Array.from(e.x, (v, i) => v * (1 + 0.12 * bAt(i / fs)) + 0.12 * bAt(i / fs) + noise * nz[i]);
        const lp = lowpass(x, 40, fs), R = e.r.map(i => argmax(lp, i - 5, i + 5));
        const tb = R.map(i => i / fs), amp = [], bw = [], rri = [], trr = [];
        for (const i of R) { const b0 = mean(lp.slice(Math.max(0, i - 25), Math.max(1, i - 15))); bw.push(b0); amp.push(lp[i] - b0); }
        for (let k = 1; k < tb.length; k++) { rri.push(tb[k] - tb[k - 1]); trr.push(tb[k]); }
        const tq = range(Math.floor((tb[tb.length - 1] - tb[1]) * 4), i => tb[1] + i / 4);
        const bpf = v => bandpass(v, 0.1, 0.7, 4, 2);
        const sur = { rsa: bpf(spline(trr, rri.map(v => -v), tq)), amp: bpf(spline(tb, amp, tq)), bw: bpf(spline(tb, bw, tq)) };
        const truth = bpf(Float64Array.from(tq, v => bAt(v)));
        // true rate: count the cycles of the clean breathing signal between the first and last beat
        const up = []; for (let i = 1; i < B.x.length; i++) { const t = i / 25; if (t >= tq[0] && t <= tq[tq.length - 1] && B.x[i - 1] < 0 && B.x[i] >= 0) up.push(t); }
        const trueRate = up.length >= 2 ? 60 * (up.length - 1) / (up[up.length - 1] - up[0]) : br;
        return { e: { t: e.t, x }, R, tq, sur, truth, B, hrM: 60 / mean(rri), trueRate };
      });
    }
    function countRate(x, tq) {
      const s = sd(x) || 1, h = 0.3 * s, up = []; let state = x[0] > 0 ? 1 : -1;
      for (let i = 1; i < x.length; i++) { if (state < 0 && x[i] > h) { state = 1; up.push(tq[i]); } else if (state > 0 && x[i] < -h) state = -1; }
      return up.length >= 2 ? 60 * (up.length - 1) / (up[up.length - 1] - up[0]) : NaN;
    }
    TOOLS.edr = {
      controls: [
        { k: 'br', type: 'range', label: 'Breathing rate', min: 6, max: 45, step: 1, v: 15, f: v => `${v} /min` },
        { k: 'hr', type: 'range', label: 'Heart rate', min: 50, max: 100, step: 2, v: 66, f: v => `${v} bpm` },
        { k: 'irr', type: 'range', label: 'Breathing irregularity (depth and timing)', min: 0, max: 0.3, step: 0.02, v: 0.08, f: v => `${Math.round(v * 100)}% SD` },
        { k: 'noise', type: 'range', label: 'ECG muscle noise', min: 0, max: 0.5, step: 0.02, v: 0.04, f: v => `${round(v, 2)} mV RMS` },
        { k: 'meth', type: 'select', label: 'Rate from', v: 'spec', opts: [['spec', 'Spectral peak'], ['count', 'Counting breaths']] },
        reseed,
      ],
      canvases: [
        { id: 'sur', label: 'True breathing (black dashed) and three ECG-derived surrogates after a 0.1–0.7 Hz band-pass, each scaled to unit SD: RR interval (orange, sign flipped), R amplitude (teal), baseline (purple)', h: 230 },
        { id: 'ecg', label: 'First 10 s of the ECG with the R peaks (orange dots): watch the R height and baseline move with breathing', h: 210, half: true },
        { id: 'sp', label: 'Spectra of the three surrogates (same colors) in breaths per minute; dashed black: true rate; dashed gray: half the heart rate (Nyquist limit for beat-sampled series)', h: 210, half: true },
      ],
      draw: (s, cv, T) => {
        const D = edrSim(s.br, s.hr, s.irr, s.noise, seedOf(T)), cols = { rsa: C.accent, amp: C.c2, bw: C.c3 }, names = { rsa: 'RR interval (RSA)', amp: 'R amplitude', bw: 'baseline wander' };
        const tr = zs(D.truth);
        plot(cv.sur, {
          xlim: [D.tq[0], D.tq[0] + 40], ylim: [-3.5, 3.5], xlabel: 'time (s)', ylabel: 'z',
          series: [...Object.keys(D.sur).map(k => ({ x: D.tq, y: zs(D.sur[k]), color: cols[k], width: 1.3 })), { x: D.tq, y: tr, color: C.ink, dash: [5, 3], width: 1.6 }],
        });
        const n10 = 10 * 250, th = thin(D.e.t.slice(0, n10), D.e.x.slice(0, n10)), r10 = D.R.filter(i => i < n10);
        plot(cv.ecg, { xlim: [0, 10], ylim: minmax(D.e.x.slice(0, n10)), xlabel: 'time (s)', ylabel: 'mV', series: [{ ...th, color: C.ink, width: 1.1 }, { x: r10.map(i => i / 250), y: r10.map(i => D.e.x[i]), type: 'dots', color: C.accent, r: 2.6 }] });
        const sp = {}, est = {};
        for (const k of Object.keys(D.sur)) { sp[k] = pgram(D.sur[k], 4); est[k] = s.meth === 'spec' ? 60 * peakFreq(sp[k], 0.1, 0.7) : countRate(D.sur[k], D.tq); }
        const trueRate = D.trueRate, nyq = D.hrM / 2, tz = zs(D.truth);
        const corr = Object.fromEntries(Object.keys(D.sur).map(k => { const z = zs(D.sur[k]); return [k, mean(z.map((v, i) => v * tz[i]))]; }));
        plot(cv.sp, {
          xlim: [0, 45], ylim: [0, 1.1], xlabel: 'breaths per minute', ylabel: 'relative power', yticks: [0, 0.5, 1],
          series: Object.keys(sp).map(k => { const m = Math.max(...sp[k].p.filter((_, i) => sp[k].f[i] >= 0.1 && sp[k].f[i] <= 0.7)) || 1; const idx = sp[k].f.map((f, i) => i).filter(i => sp[k].f[i] <= 0.75); return { x: idx.map(i => 60 * sp[k].f[i]), y: idx.map(i => sp[k].p[i] / m), color: cols[k], width: 1.4 }; }),
          after: (c, X, Y) => { vline(c, X, Y, trueRate, [0, 1.1], C.ink, [5, 3]); vline(c, X, Y, nyq, [0, 1.1], C.muted, [2, 3]); },
        });
        const parts = Object.keys(est).map(k => `${names[k]} ${round(est[k], 1)}/min (${sgn(est[k] - trueRate)}; r = ${round(corr[k], 2)})`);
        const fast = s.br > nyq, bad = Object.keys(est).filter(k => !(Math.abs(est[k] - trueRate) <= 2));
        T.out.textContent = `True breathing ${round(trueRate, 1)} breaths/min; heart rate ${round(D.hrM, 0)} bpm. Estimated by ${s.meth === 'spec' ? 'spectral peak' : 'counting breaths'} (r: zero-lag correlation with true breathing): ${parts.join(', ')}. ` +
          (fast ? `Breathing is faster than half the heart rate (${round(nyq, 1)}/min). Each surrogate is sampled once per beat, so breathing aliases toward heart rate − breathing rate ≈ ${round(D.hrM - trueRate, 1)}/min: no method can recover it, however clean the ECG. `
            : bad.length ? `${bad.map(k => names[k]).join(' and ')} missed by more than 2/min: ${s.br > 0.8 * nyq ? 'breathing is close to half the heart rate, so there are barely two beats per breath to sample it' : bad.every(k => corr[k] < 0.5) ? 'its breathing modulation is weak next to noise' : s.irr >= 0.2 ? 'irregular breathing spreads the spectrum, so one peak or a count no longer sums it up' : 'the estimate locked onto noise or a harmonic'}. `
            : 'All three surrogates give the rate within 2/min; combining them (for example, the median) makes the estimate more robust. ') +
          (!fast && corr.rsa < 0.5 ? 'The RR series lags breathing by about half a beat (each interval is dated at its closing beat), so its zero-lag r is low even when its rate is right. ' : '') +
          (s.noise >= 0.1 ? 'Muscle noise lowers the correlation of the R-amplitude and baseline surrogates first; R-peak timing, and so the RR series, survives noise that distorts heights. ' : '') +
          'Real amplitude and RSA modulations vary between people and leads, so validate against a reference such as a respiration belt or capnography.';
      },
    };

    /* ===== 8.2 Electrodermal activity ===== */
    const EDA_FS = 20, EDA_DUR = 120, EDA_TR = 0.75;
    const batemanPeak = (td, tr) => { const tp = Math.log(td / tr) * td * tr / (td - tr); return { tp, h: Math.exp(-tp / td) - Math.exp(-tp / tr) }; };
    function edaSim(size, td, seed) {
      return memo(`eda|${size}|${td}|${seed}`, () => {
        const fs = EDA_FS, n = EDA_DUR * fs, r = mulberry32(seed + 61), r2 = mulberry32(seed + 62), { h } = batemanPeak(td, EDA_TR);
        const stim = []; for (let t = 5 + 3 * r(); t < EDA_DUR - 10; t += 5 + 6 * r()) stim.push(t);
        const ev = stim.map(t => ({ on: t + 1.2 + 1.8 * r(), A: size * (0.5 + r()), stim: t, ev: true }));
        const sp = []; for (let t = 2 + 30 * r2(); t < EDA_DUR - 3; t += 8 + 40 * r2()) sp.push({ on: t, A: 0.02 + 0.1 * r2(), ev: false });
        const ph1 = TAU * r(), tonic = Float64Array.from({ length: n }, (_, i) => 4 + 0.5 * i / n + 0.25 * Math.sin(TAU * i / fs / 90 + ph1));
        const phasic = new Float64Array(n);
        for (const s of [...ev, ...sp]) for (let i = Math.ceil(s.on * fs); i < n; i++) { const dt = i / fs - s.on; phasic[i] += s.A * (Math.exp(-dt / td) - Math.exp(-dt / EDA_TR)) / h; }
        const rn = mulberry32(seed + 63), x = Float64Array.from({ length: n }, (_, i) => tonic[i] + phasic[i] + 0.002 * randn(rn));
        return { x, tonic, phasic, stim, ev, sp, t: tAxis(n, fs) };
      });
    }
    function ttpSCR(y, fs) {
      const ext = []; // local extrema
      for (let i = 1; i < y.length - 1; i++) { if (y[i] <= y[i - 1] && y[i] < y[i + 1]) ext.push([i, -1]); else if (y[i] >= y[i - 1] && y[i] > y[i + 1]) ext.push([i, 1]); }
      const out = []; let lastMin = 0;
      for (const [i, k] of ext) { if (k < 0) lastMin = i; else out.push({ on: lastMin / fs, peak: i / fs, A: y[i] - y[lastMin], i0: lastMin }); }
      return out;
    }
    function cdaSCR(y, fs, td) {
      const p1 = Math.exp(-1 / (fs * td)), p2 = Math.exp(-1 / (fs * EDA_TR)), { h } = batemanPeak(td, EDA_TR), hd = (p1 - p2) / h, n = y.length;
      const d = new Float64Array(n); // driver in µS per second
      for (let i = 1; i < n - 1; i++) d[i] = (y[i + 1] - (p1 + p2) * y[i] + p1 * p2 * y[i - 1]) / hd * fs;
      d[0] = d[1]; d[n - 1] = d[n - 2];
      const sg = 0.25 * fs, K = Math.ceil(4 * sg), ker = range(2 * K + 1, j => gauss(j - K, 0, sg)), ks = sum(ker), ds = new Float64Array(n); // Gaussian smoothing: no ringing, area kept
      for (let i = 0; i < n; i++) { let a = 0; for (let j = -K; j <= K; j++) a += ker[j + K] * d[clamp(i + j, 0, n - 1)]; ds[i] = a / ks; }
      const step = 5 * fs, gx = [], gy = [];
      for (let c = 0; c <= n; c += step) { const a = Math.max(0, c - step), b = Math.min(n, c + step); gx.push(c / fs); gy.push(quantile(ds.slice(a, b), 0.1)); }
      const tonD = movavg(interp(gx, gy, range(n, i => i / fs)), 5 * fs + 1), phD = ds.map((v, i) => v - tonD[i]);
      // tonic SC: the tonic driver passed through the same Bateman response (started at steady state)
      const ton = new Float64Array(n), g = hd / fs, ss = tonD[0] * g / (1 - p1 - p2 + p1 * p2);
      let y1 = ss, y2 = ss; for (let i = 0; i < n; i++) { const v = (p1 + p2) * y1 - p1 * p2 * y2 + g * (i ? tonD[i - 1] : tonD[0]); ton[i] = v; y2 = y1; y1 = v; }
      const pk = findPeaks(phD, 0, Math.round(0.8 * fs)), out = [];
      for (const i of pk) { let a = i, b = i; while (a > 0 && phD[a - 1] > 0 && phD[a - 1] <= phD[a]) a--; while (b < n - 1 && phD[b + 1] > 0 && phD[b + 1] <= phD[b]) b++; let A = 0; for (let j = a; j <= b; j++) A += Math.max(0, phD[j]) / fs; out.push({ on: i / fs, peak: i / fs, A, i0: i }); }
      return { scr: out, ton, phD };
    }
    TOOLS.eda = {
      controls: [
        { k: 'size', type: 'range', label: 'Event SCR size (mean)', min: 0.05, max: 1, step: 0.05, v: 0.3, f: v => `${round(v, 2)} µS` },
        { k: 'td', type: 'range', label: 'Recovery time constant', min: 2, max: 20, step: 1, v: 8, f: v => `${v} s` },
        { k: 'thr', type: 'range', label: 'Detection threshold', min: 0.01, max: 0.1, step: 0.01, v: 0.05, f: v => `${round(v, 2)} µS` },
        { k: 'meth', type: 'select', label: 'Method', v: 'ttp', opts: [['ttp', 'Trough-to-peak'], ['cda', 'Deconvolution (CDA-style)']] },
        reseed,
      ],
      canvases: [
        { id: 'sc', label: 'Skin conductance (dark line) with stimulus times (gray dotted lines), true tonic level (gray dashed), estimated tonic level (orange), and detected SCRs (purple bars: onset and amplitude)', h: 240 },
        { id: 'ph', label: 'Phasic part: true (black dashed) and estimated (teal: signal minus estimated tonic level)', h: 220, half: true },
        { id: 'am', label: 'Event-related SCR amplitudes: estimated against true, one dot per stimulus (dashed: identity)', h: 220, half: true },
      ],
      draw: (s, cv, T) => {
        const fs = EDA_FS, S = edaSim(s.size, s.td, seedOf(T)), y = lowpass(S.x, 1, fs), n = y.length;
        let scr, ton;
        if (s.meth === 'ttp') {
          scr = ttpSCR(y, fs).filter(r => r.A >= s.thr);
          const tx = [0, ...scr.map(r => r.on), EDA_DUR], ty = [y[0], ...scr.map(r => y[r.i0]), y[n - 1]];
          ton = Float64Array.from(interp(tx, ty, S.t), (v, i) => Math.min(v, y[i]));
        } else { const R = cdaSCR(S.x, fs, s.td); scr = R.scr.filter(r => r.A >= s.thr); ton = R.ton; }
        const win = st => scr.filter(r => r.on >= st + 1 && r.on <= st + 4);
        const pairs = S.ev.map(e => { const c = win(e.stim); return { tru: e.A, est: c.length ? Math.max(...c.map(r => r.A)) : 0, found: c.length > 0 }; });
        const evSet = new Set(S.stim.flatMap(st => win(st))), nsp = scr.filter(r => !evSet.has(r)).length, nspTrue = S.sp.filter(q => q.A >= s.thr).length;
        const yl = minmax([...S.x, ...ton]);
        const th = thin(S.t, S.x);
        plot(cv.sc, {
          xlim: [0, EDA_DUR], ylim: yl, xlabel: 'time (s)', ylabel: 'µS',
          series: [{ ...th, color: C.ink, width: 1.2 }, { x: Array.from(S.t), y: Array.from(S.tonic), color: C.muted, dash: [5, 3], width: 1.4 }, { ...thin(S.t, ton), color: C.accent, width: 1.5 }],
          after: (c, X, Y) => {
            for (const st of S.stim) vline(c, X, Y, st, yl, C.muted, [2, 3]);
            c.save(); c.strokeStyle = C.c3; c.lineWidth = 2.5; for (const r of scr) { const yb = y[clamp(Math.round(r.on * fs), 0, n - 1)]; seg(c, X(r.on), Y(yb), X(r.on), Y(yb + r.A)); } c.restore();
          },
        });
        const phE = Float64Array.from(S.x, (v, i) => v - ton[i]);
        plot(cv.ph, {
          xlim: [0, EDA_DUR], ylim: minmax([...S.phasic, ...phE]), xlabel: 'time (s)', ylabel: 'µS',
          series: [{ ...thin(S.t, phE), color: C.c2, width: 1.3 }, { ...thin(S.t, S.phasic), color: C.ink, dash: [5, 3], width: 1.2 }],
        });
        const amx = Math.max(...pairs.map(p => Math.max(p.tru, p.est)), 0.05) * 1.1;
        plot(cv.am, {
          xlim: [0, amx], ylim: [0, amx], xlabel: 'true amplitude (µS)', ylabel: 'estimated (µS)',
          series: [{ x: [0, amx], y: [0, amx], color: C.muted, dash: [4, 3], width: 1 }, { x: pairs.map(p => p.tru), y: pairs.map(p => p.est), type: 'dots', color: s.meth === 'ttp' ? C.accent : C.c2, r: 3.5 }],
        });
        const found = pairs.filter(p => p.found), nTrue = S.ev.filter(e => e.A >= s.thr).length;
        const ratio = found.length ? mean(found.map(p => p.est / p.tru)) : NaN;
        const bias = (ratio - 1) * 100;
        T.out.textContent = `${S.stim.length} stimuli; ${found.length} event-related SCRs found (scoring window: onset 1–4 s after a stimulus), ${nTrue} truly above ${round(s.thr, 2)} µS. ` +
          (found.length ? `Their amplitudes average ${round(mean(found.map(p => p.est)), 3)} µS vs true ${round(mean(found.map(p => p.tru)), 3)} µS (${sgn(bias, 0)}%). ` : 'None were found: raise the SCR size or lower the threshold. ') +
          `Non-specific SCRs counted: ${nsp} (true spontaneous ones above threshold: ${nspTrue}). ` +
          (bias > 15 ? 'Small responses are hard to tell from spontaneous ones and drift: the largest rise in the 1–4 s window is not always the event’s own response, so the average reads high. '
            : s.meth === 'ttp'
            ? (bias < -8 ? `With a recovery time constant of ${s.td} s, each response starts on the falling tail of the one before; trough-to-peak measures the rise above that falling tail, so it underestimates. Benedek & Kaernbach (2010) deconvolve to separate overlapping responses. ` : 'Responses barely overlap at this recovery time, so trough-to-peak is close to the truth. ')
            : `Deconvolving with the Bateman response (here with the true time constants; real CDA fits them) turns each SCR into a brief driver burst, so overlapping responses separate and are not biased by the previous tail; the small remaining error comes from estimating the tonic driver under noise. `) +
          (s.thr <= 0.02 ? 'A threshold this low lets small fluctuations count as responses.' : 'The 0.01–0.05 µS threshold is a convention; report the one you use.');
      },
    };
  }

  /* ——— Part 3 (weeks 9–12): EMG, EEG, wearable sensing, and validation ——— */
  {
    const db10 = v => 10 * Math.log10(Math.max(v, 1e-30));
    const pct = (v, d = 0) => `${round(100 * v, d)}%`;
    const num = (v, d = 1) => round(v, d).replace(/^-/, '−');
    const signed = (v, d = 0) => `${v < 0 ? '−' : '+'}${round(Math.abs(v), d)}`;
    const linfit = (x, y) => { const mx = mean(x), my = mean(y); let sxy = 0, sxx = 0; for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; } const b = sxx > 0 ? sxy / sxx : 0; return { a: my - b * mx, b }; };
    const corr = (x, y) => { const mx = mean(x), my = mean(y); let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; } return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0; };
    /* Off-screen image (cols × rows) from a value function in 0..1, drawn by plot's after(). Row 0 is the lowest frequency. */
    function heatImage(cols, rows, val) {
      const off = document.createElement('canvas'); off.width = cols; off.height = rows;
      const octx = off.getContext('2d'), img = octx.createImageData(cols, rows);
      for (let i = 0; i < cols; i++) for (let k = 0; k < rows; k++) {
        const [r, g, b] = cmap(val(i, k)), p = ((rows - 1 - k) * cols + i) * 4;
        img.data[p] = r; img.data[p + 1] = g; img.data[p + 2] = b; img.data[p + 3] = 255;
      }
      octx.putImageData(img, 0, 0);
      return off;
    }

    /* ——— Week 9.1: EMG envelopes and onset detection ——— */
    const EMG3 = { fs: 1000, dur: 8, bursts: [[1.0, 2.3, 0.6], [3.6, 4.4, 1.0], [5.8, 7.0, 0.2]], ramp: 0.1, arts: [3.0, 5.0], minOn: 25, minOff: 50 };
    const emgAct = t => { for (const [a, b, l] of EMG3.bursts) if (t > a && t < b) return l * Math.min(1, (t - a) / EMG3.ramp, (b - t) / EMG3.ramp); return 0; };
    const emgSim = seed => memo(`p3emg|${seed}`, () => {
      const g = emg({ fs: EMG3.fs, dur: EMG3.dur, env: emgAct, amp: 0.5, noise: 0.012, seed: 300 + seed });
      /* Two movement artifacts (electrode–skin shifts): slow biphasic swings of about 0.2 mV, at rest. */
      const x = Float64Array.from(g.x, (v, i) => { const t = i / EMG3.fs; let a = 0; for (const c of EMG3.arts) { const u = (t - c) / 0.06; a += 0.35 * u * Math.exp(-0.5 * u * u); } return v + a; });
      return { t: g.t, x, act: g.env };
    });
    function emgEnvelope(y, fs, how, fc) {
      const n = y.length;
      if (how === 'rms') {
        const L = Math.max(1, Math.round(0.443 / fc * fs)), cs = new Float64Array(n + 1);
        for (let i = 0; i < n; i++) cs[i + 1] = cs[i] + y[i] * y[i];
        return Float64Array.from({ length: n }, (_, i) => Math.sqrt((cs[i + 1] - cs[Math.max(0, i + 1 - L)]) / Math.min(L, i + 1)));
      }
      if (how === 'tke') {
        const psi = Float64Array.from(y, (v, i) => (i > 0 && i < n - 1 ? Math.abs(v * v - y[i - 1] * y[i + 1]) : 0));
        return sosfilt(butterSos('lowpass', fc, fs, 1), psi).map(v => Math.sqrt(Math.max(0, v)));
      }
      const r = Float64Array.from(y, Math.abs);
      return how === 'lpz' ? sosfiltfilt(butterSos('lowpass', fc, fs, 1), r, Math.round(3 * fs / fc)) : sosfilt(butterSos('lowpass', fc, fs, 1), r);
    }
    /* Threshold detector with minimum durations (Hodges & Bui 1996 style): on after minOn samples above, off after minOff samples below. */
    function detectBursts(env, thr, i0, minOn, minOff) {
      const out = []; let on = -1, run = 0, start = 0;
      for (let i = i0; i < env.length; i++) {
        if (on < 0) { if (env[i] > thr) { if (run === 0) start = i; run++; if (run >= minOn) { on = start; run = 0; } } else run = 0; }
        else if (env[i] <= thr) { if (run === 0) start = i; run++; if (run >= minOff) { out.push([on, start]); on = -1; run = 0; } }
        else run = 0;
      }
      if (on >= 0) out.push([on, env.length - 1]);
      return out;
    }
    const EMG_METHODS = { lp: 'rectify + low-pass, causal', lpz: 'rectify + low-pass, zero-phase', rms: 'moving RMS, trailing window', tke: 'Teager–Kaiser energy + low-pass' };
    TOOLS.emg = {
      controls: [
        { k: 'how', type: 'select', label: 'Envelope', v: 'lp', opts: [['lp', 'Rectify + low-pass (causal, real time)'], ['lpz', 'Rectify + low-pass (zero-phase, offline)'], ['rms', 'Moving RMS (trailing window)'], ['tke', 'Teager–Kaiser energy + low-pass']] },
        { k: 'fc', type: 'range', label: 'Smoothing cutoff', min: 2, max: 20, step: 1, v: 6, f: v => `${v} Hz (RMS window ${Math.round(443 / v)} ms)` },
        { k: 'kk', type: 'range', label: 'Threshold k (baseline mean + k·SD)', min: 1, max: 15, step: 0.5, v: 3 },
        { k: 'hp', type: 'check', label: '20 Hz high-pass first', v: true },
        reseed,
      ],
      canvases: [
        { id: 'raw', label: 'Surface EMG as recorded (mV): three contractions (60%, 100%, and 20% of the strongest) and two movement artifacts at rest, at 3.0 and 5.0 s', h: 190 },
        { id: 'env', label: 'Envelope (orange, scaled to its maximum), true activation (black dashed), threshold (purple dashed), and detected bursts (shaded teal); gray dotted lines mark the true onsets and offsets', h: 230 },
      ],
      draw: (s, cv, T) => {
        const fs = EMG3.fs, sim = emgSim(T.seed || 1), y = s.hp ? highpass(sim.x, 20, fs, 2) : sim.x;
        const env = emgEnvelope(y, fs, s.how, s.fc), i0 = Math.round(0.3 * fs), base = env.slice(i0, Math.round(0.95 * fs));
        const thr = mean(base) + s.kk * sd(base);
        const det = detectBursts(env, thr, i0, EMG3.minOn, EMG3.minOff);
        let top = 0; for (let i = i0; i < env.length; i++) top = Math.max(top, env[i]); top = top || 1;
        strip(cv.raw, sim.t, sim.x, { ylabel: 'mV', color: C.accent, width: 1, ylim: [-2, 2] });
        const th = thin(sim.t, env.map(v => v / top));
        plot(cv.env, {
          xlim: [0, EMG3.dur], ylim: [-0.05, 1.1], xlabel: 'time (s)', ylabel: 'relative amplitude',
          series: [{ x: th.x, y: th.y, color: C.accent, width: 1.4 }, { x: Array.from(sim.t).filter((_, i) => i % 10 === 0), y: Array.from(sim.act).filter((_, i) => i % 10 === 0), color: C.ink, dash: [5, 4], width: 1.2 },
            { x: [0, EMG3.dur], y: [thr / top, thr / top], color: C.c3, dash: [3, 3], width: 1.2 }],
          after: (c, X, Y) => { shade(c, X, Y, det.map(([p, q]) => [p / fs, q / fs]), C.c2, 0.2); for (const [a, b] of EMG3.bursts) { vline(c, X, Y, a, [-0.05, 1.1], C.muted, [1, 3]); vline(c, X, Y, b, [-0.05, 1.1], C.muted, [1, 3]); } },
        });
        const rows = [], onErr = []; let split = 0;
        EMG3.bursts.forEach(([a, b, l]) => {
          const ov = det.filter(([p, q]) => p / fs < b && q / fs > a);
          if (!ov.length) { rows.push(`${pct(l)} burst missed`); return; }
          split += ov.length - 1;
          const eo = (ov[0][0] / fs - a) * 1000, ef = (ov[ov.length - 1][1] / fs - b) * 1000; onErr.push(eo);
          rows.push(`${pct(l)} burst: onset ${signed(eo)} ms, offset ${signed(ef)} ms`);
        });
        const falseOn = det.filter(([p, q]) => !EMG3.bursts.some(([a, b]) => p / fs < b && q / fs > a)).length + split;
        const lag = { lp: `A causal 2nd-order low-pass at ${s.fc} Hz delays the envelope by about 0.22/fc = ${Math.round(225 / s.fc)} ms, so onsets come late; a lower cutoff is smoother but later.`,
          lpz: 'A zero-phase filter has no delay but smears the envelope both ways, so onsets can come early (negative errors). It only works offline.',
          rms: `A trailing RMS window of ${Math.round(443 / s.fc)} ms delays the envelope by about half its length.`,
          tke: 'The Teager–Kaiser operator weights each sample by amplitude² × frequency², so the sharp onset of a burst stands out from slow artifacts and the baseline.' }[s.how];
        const fp = falseOn ? `${falseOn} false onset${falseOn > 1 ? 's' : ''} or split burst${falseOn > 1 ? 's' : ''}: ${!s.hp ? 'the movement artifacts pass the threshold; turn on the 20 Hz high-pass' : 'baseline noise crosses the threshold; raise k (a heavily smoothed envelope has few independent values in a 0.65 s baseline, so its SD is underestimated)'}.`
          : 'No false onsets.';
        T.out.textContent = `Threshold = baseline mean + ${s.kk}·SD (baseline 0.3–0.95 s), on for ≥ ${EMG3.minOn} ms, off for ≥ ${EMG3.minOff} ms. ${rows.join(' · ')}. ` +
          `${onErr.length ? `Mean onset error ${signed(mean(onErr))} ms. ` : ''}${fp} ${lag}${onErr.length === 3 ? ' The weak 20% burst reaches the threshold later on its ramp.' : ''}`;
      },
    };

    /* ——— Week 9.2: Muscle fatigue in the EMG spectrum ——— */
    const FAT = { fs: 1000, ofs: 2000, dur: 60, band: [20, 450] };
    /* Spectral moments of one window: median frequency (MDF, splits the power in half) and mean frequency (MNF), within 20–450 Hz. */
    function mdfMnf(f, p) {
      let tot = 0, m1 = 0; for (let k = 0; k < f.length; k++) if (f[k] >= FAT.band[0] && f[k] <= FAT.band[1]) { tot += p[k]; m1 += f[k] * p[k]; }
      let c = 0, mdf = NaN;
      for (let k = 0; k < f.length; k++) if (f[k] >= FAT.band[0] && f[k] <= FAT.band[1]) { if (c + p[k] >= tot / 2) { mdf = f[k] - (f[1] - f[0]) * (1 - (tot / 2 - c) / (p[k] || 1)) + (f[1] - f[0]) / 2; break; } c += p[k]; }
      return { mdf, mnf: tot > 0 ? m1 / tot : NaN };
    }
    /* Stationary EMG-like noise at 2 kHz; reading it at a slowing rate compresses its spectrum, as a falling conduction velocity stretches every motor-unit potential. */
    const fatBase = seed => memo(`p3fatb|${seed}`, () => {
      const b = bandNoise(FAT.ofs * 62, FAT.ofs, 30, 150, 400 + seed, 1), w = welch(b, FAT.ofs, 4096);
      return { b, mdf0: mdfMnf(w.f, w.p).mdf };
    });
    const fatSig = (rate, seed) => memo(`p3fat|${rate}|${seed}`, () => {
      const { b, mdf0 } = fatBase(seed), n = FAT.fs * FAT.dur, x = new Float64Array(n);
      for (let i = 0; i < n; i++) { const t = i / FAT.fs, ph = (t - rate / 100 * t * t / 120) * FAT.ofs, j = Math.floor(ph), u = ph - j; x[i] = 0.5 * (b[j] * (1 - u) + b[j + 1] * u); }
      return { x, mdf0 };
    });
    function fatTrack(x, L) {
      const t = [], md = [], mn = [];
      for (let s0 = 0; s0 + L <= x.length; s0 += L) { const w = welch(x.subarray ? x.subarray(s0, s0 + L) : x.slice(s0, s0 + L), FAT.fs, L), m = mdfMnf(w.f, w.p); t.push((s0 + L / 2) / FAT.fs); md.push(m.mdf); mn.push(m.mnf); }
      const fit = linfit(t, md);
      const res = md.map((v, i) => v - fit.a - fit.b * t[i]), mt = mean(t), stt = t.reduce((a, v) => a + (v - mt) ** 2, 0), seB = Math.sqrt(res.reduce((a, v) => a + v * v, 0) / Math.max(1, t.length - 2) / (stt || 1));
      return { t, md, mn, fit, slope: 100 * fit.b * 60 / fit.a, slopeSE: 100 * seB * 60 / fit.a, scatter: sd(res) };
    }
    TOOLS.fatigue = {
      controls: [
        { k: 'rate', type: 'range', label: 'Fatigue (fall in conduction velocity)', min: 0, max: 40, step: 5, v: 25, f: v => `${v}%/min` },
        { k: 'L', type: 'select', label: 'Analysis window', v: 1024, opts: [256, 512, 1024, 2048, 4096].map(v => [v, `${round(v / 1000, 2)} s (${v} samples)`]) },
        { k: 'hum', type: 'range', label: '60 Hz interference', min: 0, max: 0.4, step: 0.05, v: 0, f: v => `${v} mV` },
        { k: 'wn', type: 'range', label: 'Broadband noise', min: 0, max: 0.3, step: 0.05, v: 0, f: v => `${v} mV RMS` },
        reseed,
      ],
      canvases: [
        { id: 'x', label: 'A 60 s sustained contraction: surface EMG (mV) at 1000 Hz. Its amplitude barely changes; its spectrum does', h: 150 },
        { id: 'sp', label: 'Power spectrum of the first 5 s (orange) and the last 5 s (teal), scaled to the first; dashed lines mark each median frequency', h: 230, half: true },
        { id: 'tr', label: 'Median frequency (orange dots) and mean frequency (purple dots) in each window, the regression line for MDF, and the true MDF (black dashed)', h: 230, half: true },
      ],
      draw: (s, cv, T) => {
        const seed = T.seed || 1, { x: clean, mdf0 } = fatSig(s.rate, seed), n = clean.length, r = rng(T, 41);
        const x = Float64Array.from(clean, (v, i) => v + s.hum * Math.sin(TAU * 60 * i / FAT.fs) + s.wn * randn(r));
        const tr = fatTrack(x, s.L), tc = (s.hum || s.wn) ? fatTrack(clean, s.L) : tr;
        const ta = tAxis(n, FAT.fs);
        strip(cv.x, ta, x, { ylabel: 'mV', color: C.accent, width: 1, ylim: [-2.2, 2.2] });
        const w0 = welch(x.slice(0, 5000), FAT.fs, 1024), w1 = welch(x.slice(n - 5000), FAT.fs, 1024), m0 = mdfMnf(w0.f, w0.p).mdf, m1 = mdfMnf(w1.f, w1.p).mdf;
        let pk = 0; for (let k = 0; k < w0.f.length; k++) if (w0.f[k] > 15 && w0.f[k] < 400 && Math.abs(w0.f[k] - 60) > 3) pk = Math.max(pk, w0.p[k]);
        const sc = v => v / (pk || 1);
        plot(cv.sp, {
          xlim: [0, 400], ylim: [0, 1.6], xlabel: 'frequency (Hz)', ylabel: 'relative power',
          series: [{ x: w0.f, y: w0.p.map(sc), color: C.accent, width: 1.5 }, { x: w1.f, y: w1.p.map(sc), color: C.c2, width: 1.5 }],
          after: (c, X, Y) => { vline(c, X, Y, m0, [0, 1.6], C.accent, [5, 4]); vline(c, X, Y, m1, [0, 1.6], C.c2, [5, 4]); },
          legend: [['first 5 s', C.accent], ['last 5 s', C.c2]],
        });
        const allY = tr.md.concat(tr.mn).filter(Number.isFinite), yl = [Math.min(40, ...allY) - 5, Math.max(160, ...allY) + 5];
        plot(cv.tr, {
          xlim: [0, 60], ylim: yl, xlabel: 'time (s)', ylabel: 'Hz',
          series: [{ x: tr.t, y: tr.mn, type: 'dots', color: C.c3, r: 2 }, { x: tr.t, y: tr.md, type: 'dots', color: C.accent, r: 2.2 },
            { x: [0, 60], y: [tr.fit.a, tr.fit.a + 60 * tr.fit.b], color: C.accent, width: 2 },
            { x: [0, 60], y: [mdf0, mdf0 * (1 - s.rate / 100)], color: C.ink, dash: [5, 4], width: 1.2 }],
          legend: [['MDF', C.accent], ['MNF', C.c3], ['true MDF', C.ink, [5, 4]]],
        });
        const L = s.L / FAT.fs;
        let msg = `Initial MDF (regression at t = 0) = ${round(tr.fit.a, 1)} Hz (true ${round(mdf0, 1)} Hz) · slope = ${signed(tr.slope, 1)} ± ${round(tr.slopeSE, 1)}%/min (± 1 standard error; true ${signed(-s.rate, 0)}%/min) · MNF starts at ${round(linfit(tr.t, tr.mn).a, 1)} Hz · scatter of MDF about the line ±${round(tr.scatter, 1)} Hz with ${tr.t.length} windows of ${round(L, 2)} s. `;
        msg += L < 0.5 ? 'Short windows give a noisy estimate in each window (few independent frequency bins); the regression over many windows still finds the slope. '
          : L > 2 ? 'Long windows give smooth estimates but few points, and assume the spectrum is constant within each window. ' : '';
        if (s.hum || s.wn) {
          const dA = tr.fit.a - tc.fit.a, dS = tr.slope - tc.slope;
          msg += `Compared with the clean recording, ${s.hum ? `60 Hz interference ${s.wn ? 'and noise ' : ''}` : 'broadband noise '}shifted the initial MDF by ${signed(dA, 1)} Hz and the slope by ${signed(dS, 1)}%/min. ` +
            (s.hum && dA < 0 ? 'Power at 60 Hz pulls the median toward 60 Hz' + (dS > 2 ? ', and less so as fatigue lowers the MDF toward it, which hides part of the decline' : '') + ': notch the mains (or remove it adaptively) before tracking fatigue.'
              : 'Flat noise up to 450 Hz pulls the median upward' + (Math.abs(dS) > 2 ? ', and changes the apparent slope' : '') + '.');
        } else msg += s.rate ? 'MDF falls in proportion to conduction velocity in this model, as in a sustained isometric contraction; in dynamic movement, changes in force and joint angle also move the spectrum.' : `With no fatigue the true slope is zero; the measured slope is ${Math.abs(tr.slope) < 2 * tr.slopeSE ? 'within two standard errors of zero, so it is estimation noise, not a trend' : 'more than two standard errors from zero: the windows are not independent samples of one fixed spectrum, so even a standard error can be too optimistic'}.`;
        T.out.textContent = msg;
      },
    };

    /* ——— Week 10.1: EEG rhythms and band power ——— */
    const EEGB = { fs: 250, dur: 60, block: 10, open: 0.3, bands: [['δ', 1, 4, 'muted'], ['θ', 4, 8, 'c3'], ['α', 8, 13, 'accent'], ['β', 13, 30, 'c2']] };
    const eegParts = (aF, seed) => memo(`p3eeg|${aF}|${seed}`, () => {
      const { fs, dur, block, open } = EEGB, n = fs * dur, r = mulberry32(530 + seed);
      const slow = lowpass(Float64Array.from({ length: n }, () => randn(r)), 0.3, fs, 1), ss = rms(slow) || 1;
      const gate = movavg(Float64Array.from({ length: n }, (_, i) => (Math.floor(i / fs / block) % 2 ? 1 : open)), fs * 0.5);
      const al = bandNoise(n, fs, aF - 1, aF + 1, 520 + seed, 2);
      const bg = lowpass(pink(n, fs, 500 + seed), 15, fs, 1), sb = rms(bg) || 1;
      return { bg: bg.map(v => v / sb), th: bandNoise(n, fs, 4.5, 7.5, 502 + seed), be: bandNoise(n, fs, 15, 25, 503 + seed), al: Float64Array.from(al, (v, i) => v * gate[i] * Math.max(0, 1 + 0.5 * slow[i] / ss)) };
    });
    /* Welch PSD averaged over spans [a, b] (s). */
    function welchSpans(x, fs, spans, L) {
      let P = null, K = 0, f;
      for (const [a, b] of spans) { const w = welch(x.slice(Math.round(a * fs), Math.round(b * fs)), fs, L); f = w.f; if (!P) P = w.p.map(() => 0); w.p.forEach((v, k) => { P[k] += v; }); K++; }
      return { f, p: P.map(v => v / K) };
    }
    TOOLS.bands = {
      controls: [
        { k: 'alpha', type: 'range', label: 'Alpha amplitude, eyes closed', min: 0, max: 40, step: 1, v: 15, f: v => `${v} µV RMS` },
        { k: 'af', type: 'range', label: 'Alpha frequency', min: 8, max: 12.5, step: 0.5, v: 10, f: v => `${v} Hz` },
        { k: 'theta', type: 'range', label: 'Theta (4–8 Hz)', min: 0, max: 20, step: 1, v: 3, f: v => `${v} µV RMS` },
        { k: 'beta', type: 'range', label: 'Beta (15–25 Hz)', min: 0, max: 15, step: 1, v: 3, f: v => `${v} µV RMS` },
        reseed,
      ],
      canvases: [
        { id: 'x', label: 'Occipital EEG (µV) over 60 s in 10 s blocks: eyes open, then closed (shaded), alternating', h: 160 },
        { id: 'sp', label: 'Welch power spectrum (dB re 1 µV²/Hz, 2 s Hann windows) with eyes closed (orange) and open (teal); shading marks the delta, theta, alpha, and beta bands', h: 250, half: true },
        { id: 'sg', label: 'Spectrogram, 0–30 Hz (2 s windows, 0.5 s steps; brighter = more power, 30 dB range): alpha appears when the eyes close and is blocked when they open', h: 250, half: true },
      ],
      draw: (s, cv, T) => {
        const { fs, dur, block, open } = EEGB, P = eegParts(s.af, T.seed || 1), n = fs * dur;
        const x = Float64Array.from({ length: n }, (_, i) => 10 * P.bg[i] + s.alpha * P.al[i] + s.theta * P.th[i] + s.beta * P.be[i]);
        const closed = [1, 3, 5].map(k => [k * block, (k + 1) * block]), opened = [0, 2, 4].map(k => [k * block, (k + 1) * block]);
        strip(cv.x, tAxis(n, fs), x, { ylabel: 'µV', color: C.ink, width: 1, after: (c, X, Y) => shade(c, X, Y, closed, C.accent, 0.1) });
        const skip = ([a, b]) => [a + 1, b];
        const ec = welchSpans(x, fs, closed.map(skip), 512), eo = welchSpans(x, fs, opened.map(skip), 512);
        const dbs = ec.p.concat(eo.p).filter((_, k) => ec.f[k % ec.f.length] >= 0.5 && ec.f[k % ec.f.length] <= 40).map(db10);
        const yl = [Math.floor(Math.min(...dbs) / 5) * 5 - 2, Math.ceil(Math.max(...dbs) / 5) * 5 + 4];
        plot(cv.sp, {
          xlim: [0, 40], ylim: yl, xlabel: 'frequency (Hz)', ylabel: 'dB re 1 µV²/Hz',
          series: [{ x: eo.f, y: eo.p.map(db10), color: C.c2, width: 1.6 }, { x: ec.f, y: ec.p.map(db10), color: C.accent, width: 1.6 }],
          after: (c, X, Y) => EEGB.bands.forEach(([nm, a, b, col], j) => { shade(c, X, Y, [[a, b]], C[col], 0.1 + 0.04 * (j % 2)); text(c, nm, X((a + b) / 2), Y(yl[1]) + 10, { color: C.muted, align: 'center', size: 12 }); }),
          legend: [['eyes closed', C.accent], ['eyes open', C.c2]],
        });
        /* Spectrogram */
        const L = 512, hop = 125, frames = Math.floor((n - L) / hop) + 1, w = windowFn('hann', L), kmax = Math.round(30 * L / fs), S = [];
        let mx = -Infinity;
        for (let f = 0; f < frames; f++) {
          const re = new Float64Array(L), im = new Float64Array(L);
          for (let i = 0; i < L; i++) re[i] = x[f * hop + i] * w[i];
          fft(re, im);
          const row = range(kmax + 1, k => db10(re[k] * re[k] + im[k] * im[k])); S.push(row); for (let k = 1; k <= kmax; k++) mx = Math.max(mx, row[k]);
        }
        const img = heatImage(frames, kmax + 1, (i, k) => (S[i][k] - mx + 30) / 30), t0 = L / 2 / fs, t1 = ((frames - 1) * hop + L / 2) / fs;
        plot(cv.sg, {
          xlim: [0, dur], ylim: [0, 30], xlabel: 'time (s)', ylabel: 'Hz', yticks: [0, 4, 8, 13, 20, 30],
          after: (c, X, Y) => { c.imageSmoothingEnabled = true; c.drawImage(img, X(t0), Y(30), X(t1) - X(t0), Y(0) - Y(30)); closed.forEach(([a, b]) => text(c, 'closed', X((a + b) / 2), Y(28), { color: '#fff', align: 'center', size: 10 })); },
        });
        const tot = sp => bandPower(sp, 1, 30), bp = sp => EEGB.bands.map(([nm, a, b]) => `${nm} ${fmtv(bandPower(sp, a, b))} µV² (${pct(bandPower(sp, a, b) / tot(sp))})`).join(', ');
        /* Peak alpha frequency: the largest eyes-closed value in 7–14 Hz, refined by a parabola through the peak and its neighbors. */
        let kp = -1; ec.f.forEach((f, k) => { if (f >= 7 && f <= 14 && (kp < 0 || ec.p[k] > ec.p[kp])) kp = k; });
        const edge = ec.f[kp] < 7.3 || ec.f[kp] > 13.7;
        const [a0, a1, a2] = [ec.p[kp - 1], ec.p[kp], ec.p[kp + 1]].map(db10), dd = a0 - 2 * a1 + a2, paf = ec.f[kp] + (dd < 0 ? 0.5 * (a0 - a2) / dd : 0) * (ec.f[1] - ec.f[0]);
        const ratio = bandPower(ec, 8, 13) / bandPower(eo, 8, 13);
        const eoAbs = EEGB.bands.map(([nm, a, b]) => [nm, bandPower(eo, a, b)]).sort((p, q) => q[1] - p[1])[0][0];
        T.out.textContent = `Alpha power closed/open = ${round(ratio, 1)}× (${num(db10(ratio), 1)} dB)${ratio > 2 ? ': the Berger effect' : ': almost no Berger effect, because the alpha rhythm is weak'} (the simulated rhythm drops to ${pct(open)} of its amplitude, ${pct(open * open)} of its power, with the eyes open). ` +
          `Band power, absolute and as a share of 1–30 Hz: eyes closed ${bp(ec)}; eyes open ${bp(eo)}. ` +
          (edge || s.alpha < 3 ? 'No clear alpha peak: the spectrum just falls with frequency, so a “peak alpha frequency” would only find the edge of the search range. '
            : `Peak alpha frequency = ${round(paf, 1)} Hz (set ${s.af} Hz; bins are fₛ/512 = ${round(fs / 512, 2)} Hz apart). `) +
          (eoAbs === 'δ' ? 'The background falls roughly as 1/f, so with the eyes open delta holds the most absolute power although there is no delta rhythm in this model: a band’s power is not evidence of a rhythm unless the spectrum shows a peak above the background.' : `With the eyes open ${eoAbs} holds the most absolute power; the background falls roughly as 1/f, so a band’s power is not evidence of a rhythm unless the spectrum shows a peak above the background.`);
      },
    };

    /* ——— Week 10.2: Steady-state responses and spectral SNR ——— */
    const SSV = { fs: 100, cands: [7.5, 60 / 7, 10, 12], Ts: [1, 2, 3, 4, 6, 8, 10, 15, 20], nb: 5, reps: 40, fcrit: 3.49 };
    /* Occipital EEG with the eyes open (pink background, a modest alpha rhythm, some theta and beta), high-passed at 3 Hz as is usual before an SSVEP analysis. */
    const ssvPool = seed => memo(`p3ssvp|${seed}`, () => {
      const fs = SSV.fs, n = fs * 240, pk = pink(n, fs, 600 + seed), al = bandNoise(n, fs, 9, 11, 601 + seed, 3), th = bandNoise(n, fs, 4.5, 7.5, 602 + seed), be = bandNoise(n, fs, 15, 25, 603 + seed);
      return highpass(Float64Array.from(pk, (v, i) => 10 * v + 3 * al[i] + 2 * th[i] + 2 * be[i]), 3, fs, 2);
    });
    /* Squared amplitude (µV²) of the sinusoid at frequency f in x, by the Goertzel recursion: one DFT bin at any frequency. */
    function amp2(x, fs, f) { const c = 2 * Math.cos(TAU * f / fs); let s1 = 0, s2 = 0; for (let i = 0; i < x.length; i++) { const s0 = x[i] + c * s1 - s2; s2 = s1; s1 = s0; } return 4 * Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2) / (x.length * x.length); }
    /* Spectral SNR: power at f over the mean power of nb bins (spaced 1/T) on each side. */
    function specSNR(x, fs, f, T) { let s = 0; for (let k = 1; k <= SSV.nb; k++) s += amp2(x, fs, f - k / T) + amp2(x, fs, f + k / T); return amp2(x, fs, f) / (s / (2 * SSV.nb) || 1e-12); }
    /* One recording: N averaged trials of T s. Averaging N trials of background that is not phase-locked divides its power by N, modeled here by scaling one segment by 1/√N; the response is phase-locked and survives. */
    function ssvTrial(pool, r, f, A, T, N, ph = r() * TAU) {
      const n = Math.round(T * SSV.fs), o = Math.floor(r() * (pool.length - n)), g = 1 / Math.sqrt(N), ph2 = r() * TAU;
      return Float64Array.from({ length: n }, (_, i) => { const t = i / SSV.fs; return g * pool[o + i] + A * Math.sin(TAU * f * t + ph) + 0.5 * A * Math.sin(TAU * 2 * f * t + ph2); });
    }
    const ssvAcc = (A, N, seed) => memo(`p3ssva|${A}|${N}|${seed}`, () => {
      const pool = ssvPool(seed), r = mulberry32(650 + seed);
      return SSV.Ts.map(T => {
        const ok = [0, 0, 0, 0];
        for (let k = 0; k < SSV.reps; k++) {
          const tg = k % 4, x = ssvTrial(pool, r, SSV.cands[tg], A, T, N), snr = SSV.cands.map(f => specSNR(x, SSV.fs, f, T));
          if (snr.indexOf(Math.max(...snr)) === tg) ok[tg]++;
        }
        return { all: sum(ok) / SSV.reps, per: ok.map(v => v / (SSV.reps / 4)) };
      });
    });
    const itr = (P, M = 4) => (P <= 1 / M ? 0 : Math.log2(M) + P * Math.log2(P) + (P < 1 ? (1 - P) * Math.log2((1 - P) / (M - 1)) : 0));
    TOOLS.ssvep = {
      controls: [
        { k: 'tg', type: 'select', label: 'Attended target', v: 3, opts: SSV.cands.map((f, i) => [i, `${round(f, 2)} Hz`]) },
        { k: 'T', type: 'select', label: 'Trial length', v: 2, opts: SSV.Ts.map(v => [v, `${v} s`]) },
        { k: 'N', type: 'range', label: 'Trials averaged', min: 1, max: 20, step: 1, v: 1 },
        { k: 'A', type: 'range', label: 'Response amplitude', min: 0.2, max: 3, step: 0.1, v: 2, f: v => `${v} µV` },
        reseed,
      ],
      canvases: [
        { id: 'sp', label: 'Amplitude spectrum of one recording (µV, bins 1/T apart): the target bin (orange), its 10 neighbors (teal), and the other candidate frequencies (dashed); the gray line is the rest of the spectrum', h: 240 },
        { id: 'acc', label: 'Accuracy of choosing the attended target by the largest SNR among the four candidates, against trial length (40 simulated selections per point, chance = 25%); the ring marks the current trial length', h: 220, half: true },
        { id: 'snr', label: 'SNR at each candidate frequency for this recording (dB); dashed line: 5.4 dB detection threshold (F-test, p < 0.05)', h: 220, half: true },
      ],
      draw: (s, cv, T) => {
        const seed = T.seed || 1, pool = ssvPool(seed), r = rng(T, 91 + s.tg), f0 = SSV.cands[s.tg];
        const x = ssvTrial(pool, r, f0, s.A, s.T, s.N), df = 1 / s.T;
        const j0 = Math.ceil((3 - f0) / df), j1 = Math.floor((40 - f0) / df), fr = range(j1 - j0 + 1, j => f0 + (j + j0) * df), am = fr.map(f => Math.sqrt(amp2(x, SSV.fs, f)));
        const nbr = fr.map((f, i) => [f, am[i]]).filter(([f]) => Math.abs(f - f0) > df / 2 && Math.abs(f - f0) < (SSV.nb + 0.5) * df);
        const ymax = Math.max(1, ...am) * 1.1;
        plot(cv.sp, {
          xlim: [3, 40], ylim: [0, ymax], xlabel: 'frequency (Hz)', ylabel: 'µV',
          series: [{ x: fr, y: am, color: C.muted, width: 1, step: false },
            { x: nbr.map(v => v[0]), y: nbr.map(v => v[1]), type: 'stem', color: C.c2, r: 2 },
            { x: [f0], y: [Math.sqrt(amp2(x, SSV.fs, f0))], type: 'stem', color: C.accent, r: 3.5 }],
          after: (c, X, Y) => { SSV.cands.forEach(f => { if (f !== f0) vline(c, X, Y, f, [0, ymax], C.muted, [4, 3]); }); vline(c, X, Y, 2 * f0, [0, ymax], C.accent, [2, 4]); text(c, '2f', X(2 * f0) + 4, Y(ymax * 0.92), { color: C.muted, size: 11 }); },
        });
        const AC = ssvAcc(s.A, s.N, seed), acc = AC.map(a => a.all), ti = SSV.Ts.indexOf(s.T);
        plot(cv.acc, {
          xlim: [0, 21], ylim: [0, 1.05], xlabel: 'trial length (s)', ylabel: 'accuracy', yfmt: v => `${Math.round(v * 100)}%`,
          series: [{ x: [0, 21], y: [0.25, 0.25], color: C.muted, dash: [4, 3], width: 1 }, { x: SSV.Ts, y: acc, color: C.accent, width: 1.8 }, { x: SSV.Ts, y: acc, type: 'dots', color: C.accent },
            { x: [s.T], y: [acc[ti]], type: 'rings', color: C.ink, r: 6 }],
        });
        const snrs = SSV.cands.map(f => db10(specSNR(x, SSV.fs, f, s.T))), thrDb = db10(SSV.fcrit), pick = snrs.indexOf(Math.max(...snrs));
        const yl = [Math.min(-5, ...snrs) - 1, Math.max(15, ...snrs) + 2];
        plot(cv.snr, {
          xlim: [-0.6, 3.6], ylim: yl, ylabel: 'SNR (dB)', xticks: [0, 1, 2, 3], xfmt: i => `${round(SSV.cands[Math.round(i)] || 0, 2)} Hz`,
          series: [{ x: [0, 1, 2, 3], y: snrs, type: 'bars', w: 0.6, color: C.c2, alpha: 0.5 }, { x: [s.tg], y: [snrs[s.tg]], type: 'bars', w: 0.6, color: C.accent, alpha: 0.8 },
            { x: [-0.6, 3.6], y: [thrDb, thrDb], color: C.ink, dash: [5, 4], width: 1.2 }],
        });
        const P = acc[ti], bits = itr(P), rate = bits * 60 / (s.T * s.N);
        T.out.textContent = `SNR at ${round(f0, 2)} Hz = ${num(snrs[s.tg], 1)} dB (power ${fmtv(10 ** (snrs[s.tg] / 10))}× the mean of ${2 * SSV.nb} neighboring bins): ` +
          `${snrs[s.tg] > thrDb ? 'clears' : 'does not clear'} the ${round(thrDb, 1)} dB threshold (the ratio follows an F(2, 20) distribution if there is no response). ` +
          `This recording ${pick === s.tg ? 'is classified correctly' : `is misread as ${round(SSV.cands[pick], 2)} Hz`}. ` +
          `Bins are 1/T = ${round(df, 2)} Hz apart, with ${s.T * s.N} s of data in all; doubling T or N halves the background in each bin, so the response-to-background ratio doubles (+3 dB). ` +
          `Over repeated selections: accuracy ${pct(P)} (chance 25%; by target ${SSV.cands.map((f, i) => `${round(f, 2)} Hz ${pct(AC[ti].per[i])}`).join(', ')}), about ${round(bits, 2)} bits per selection, ${round(rate, 1)} bits/min (Wolpaw’s information transfer rate, which assumes equally likely targets and errors spread evenly, and ignores pauses between selections).`;
      },
    };

    /* ——— Week 11.1: Movement from accelerometers ——— */
    const ACC = { fs: 50, dur: 180, epoch: 5, thr: { hip: [69.1, 258.7], wrist: [100.6, 428.8] }, segs: [['rest', 0, 60], ['walking', 60, 120], ['running', 120, 180]] };
    const accSim = (place, seed) => memo(`p3acc|${place}|${seed}`, () => {
      const { fs } = ACC, n = fs * ACC.dur, r = mulberry32(700 + seed + (place === 'wrist' ? 50 : 0)), D = Math.PI / 180;
      const slow = lowpass(Float64Array.from({ length: n }, () => randn(r)), 0.05, fs, 1), ss = sd(slow) || 1;
      /* Posture at rest: hip tilt or wrist pitch/roll targets that change every few seconds, smoothed over 1 s. */
      const tgtA = new Float64Array(n), tgtB = new Float64Array(n);
      let curA = 0, curB = 0;
      for (let i = 0; i < n; i++) {
        const t = i / fs;
        if (place === 'hip') { tgtA[i] = t < 20 ? 70 : t < 40 ? 55 : t < 60 ? 8 : 5; }
        else if (t < 60) { if (i % (fs * 7) === 0) { curA = -40 + 60 * r(); curB = -30 + 60 * r(); } tgtA[i] = curA; tgtB[i] = curB; }
        else { tgtA[i] = -80; tgtB[i] = 0; }
      }
      const pa = movavg(tgtA, fs), pb = movavg(tgtB, fs);
      const G = [new Float64Array(n), new Float64Array(n), new Float64Array(n)], B = [new Float64Array(n), new Float64Array(n), new Float64Array(n)], steps = [];
      let ph = 0, sp = 0;
      const gestures = [12, 33, 49];
      for (let i = 0; i < n; i++) {
        const t = i / fs, a = t < 60 ? 0 : t < 120 ? 1 : 2;
        let bv = 0, bap = 0, bml = 0;
        if (a) {
          const f = (a === 1 ? 1.85 : 2.75) * (1 + 0.02 * slow[i] / ss);
          ph += TAU * f / fs; sp += TAU * f / 2 / fs; if (ph >= TAU) { ph -= TAU; steps.push(i); }
          const A = a === 1 ? 0.32 : 1.0;
          bv = A * (Math.cos(ph) + 0.4 * Math.cos(2 * ph + 0.6)); bap = 0.5 * A * Math.sin(ph + 0.3); bml = 0.3 * A * Math.sin(sp);
        }
        if (place === 'hip') {
          const th = (pa[i] + (a ? 3 * Math.sin(sp) : 0)) * D, c = Math.cos(th), sn = Math.sin(th);
          G[0][i] = c; G[1][i] = 0; G[2][i] = sn;
          B[0][i] = bv * c - bap * sn; B[1][i] = bml; B[2][i] = bv * sn + bap * c;
        } else {
          let al = pa[i] * D, be = pb[i] * D, bz = 0;
          if (a) { const At = a === 1 ? 0.4 : 1.0, sw = (a === 1 ? 15 : 30) * D; al += sw * Math.sin(sp); bz = At * Math.cos(sp); }
          for (const gt of gestures) if (t > gt && t < gt + 2) { const u = Math.sin(Math.PI * (t - gt) / 2); al += 20 * D * u * Math.sin(TAU * 0.8 * (t - gt)); bz += 0.25 * u * Math.sin(TAU * 1.6 * (t - gt)); }
          const g = [Math.sin(al), Math.cos(al) * Math.sin(be), Math.cos(al) * Math.cos(be)];
          for (let k = 0; k < 3; k++) G[k][i] = g[k];
          /* Impacts reach the wrist along the vertical (the gravity direction); arm swing adds tangential acceleration at the stride frequency and centripetal acceleration (toward the shoulder) at the step frequency. */
          B[0][i] = bv * g[0] - (a ? 0.3 * (1 - Math.cos(2 * sp)) * (a === 1 ? 0.4 : 1.0) : 0); B[1][i] = bv * g[1]; B[2][i] = bv * g[2] + bz;
        }
      }
      const X = [0, 1, 2].map(k => Float64Array.from(G[k], (v, i) => v + B[k][i] + 0.008 * randn(r)));
      return { X, G, B, steps };
    });
    TOOLS.accel = {
      controls: [
        { k: 'place', type: 'select', label: 'Placement', v: 'hip', opts: [['hip', 'Hip'], ['wrist', 'Wrist']] },
        { k: 'fc', type: 'range', label: 'Gravity low-pass cutoff', min: 0.1, max: 3, step: 0.1, v: 0.3, f: v => `${round(v, 1)} Hz` },
        { k: 'thr', type: 'range', label: 'Step threshold', min: 10, max: 400, step: 10, v: 100, f: v => `${v} mg` },
        reseed,
      ],
      canvases: [
        { id: 'raw', label: 'Three-axis acceleration (g): 1 min at rest, 1 min walking, 1 min running. Solid: raw axes (orange, teal, purple); black dashed: gravity estimated by the low-pass filter', h: 210 },
        { id: 'enmo', label: 'ENMO (vector magnitude − 1 g, negatives set to 0) averaged over 5 s epochs (mg), with the moderate (teal dashed) and vigorous (purple dashed) thresholds of Hildebrand et al. (2014): ActiGraph values for adults, hip or non-dominant wrist to match the placement', h: 200 },
        { id: 'w', label: 'Band-passed (0.6–4 Hz) vector magnitude (mg), 10 s of walking: detected steps (orange dots), true steps (gray ticks), and threshold (dashed)', h: 200, half: true },
        { id: 'r', label: 'The same for 10 s of running', h: 200, half: true },
      ],
      draw: (s, cv, T) => {
        const { fs, epoch } = ACC, sim = accSim(s.place, T.seed || 1), n = sim.X[0].length, t = tAxis(n, fs);
        const gE = sim.X.map(x => lowpass(x, s.fc, fs, 2));
        const cols = [C.accent, C.c2, C.c3];
        const ser = []; sim.X.forEach((x, k) => { const th = thin(t, x, 1400); ser.push({ x: th.x, y: th.y, color: cols[k], width: 1 }); });
        gE.forEach(g => { const th = thin(t, g, 800); ser.push({ x: th.x, y: th.y, color: C.ink, width: 1.3, dash: [5, 3] }); });
        plot(cv.raw, { xlim: [0, ACC.dur], ylim: [-3, 3.2], xlabel: 'time (s)', ylabel: 'g', series: ser, legend: [['x', C.accent], ['y', C.c2], ['z', C.c3], ['gravity estimate', C.ink, [5, 3]]] });
        const mag = Float64Array.from({ length: n }, (_, i) => Math.hypot(sim.X[0][i], sim.X[1][i], sim.X[2][i]));
        const ne = n / (epoch * fs), enmo = range(ne, e => { let a = 0; for (let i = e * epoch * fs; i < (e + 1) * epoch * fs; i++) a += Math.max(0, mag[i] - 1); return 1000 * a / (epoch * fs); });
        const [tm, tv] = ACC.thr[s.place], emax = Math.max(tv * 1.25, ...enmo) * 1.08;
        plot(cv.enmo, {
          xlim: [0, ACC.dur], ylim: [0, emax], xlabel: 'time (s)', ylabel: 'mg',
          series: [{ x: range(ne, e => (e + 0.5) * epoch), y: enmo, type: 'bars', w: epoch, color: C.accent, alpha: 0.55 },
            { x: [0, ACC.dur], y: [tm, tm], color: C.c2, dash: [5, 4], width: 1.2 }, { x: [0, ACC.dur], y: [tv, tv], color: C.c3, dash: [5, 4], width: 1.2 }],
          after: (c, X, Y) => ACC.segs.forEach(([nm, a, b]) => text(c, nm, X((a + b) / 2), Y(emax) + 10, { color: C.muted, align: 'center' })),
          legend: [[`moderate ≥ ${tm} mg`, C.c2, [5, 4]], [`vigorous ≥ ${tv} mg`, C.c3, [5, 4]]],
        });
        const bp = bandpass(mag, 0.6, 4, fs, 2), thr = s.thr / 1000, pk = findPeaks(bp, thr, Math.round(0.25 * fs));
        const sc = score(pk, sim.steps, Math.round(0.15 * fs));
        const zoom = (c, a, b) => {
          const i0 = a * fs, i1 = b * fs, tt = Array.from(t.slice(i0, i1)), yy = Array.from(bp.slice(i0, i1), v => 1000 * v);
          const pp = pk.filter(i => i >= i0 && i < i1), st = sim.steps.filter(i => i >= i0 && i < i1), yl = minmax(yy.concat([s.thr, -s.thr]), 0.1);
          plot(c, {
            xlim: [a, b], ylim: yl, xlabel: 'time (s)', ylabel: 'mg',
            series: [{ x: tt, y: yy, color: C.ink, width: 1.2 }, { x: [a, b], y: [s.thr, s.thr], color: C.c3, dash: [5, 4], width: 1.2 }, { x: pp.map(i => i / fs), y: pp.map(i => 1000 * bp[i]), type: 'dots', color: C.accent, r: 3.5 }],
            after: (cx, X, Y) => { cx.save(); cx.strokeStyle = C.muted; cx.lineWidth = 1.5; for (const i of st) seg(cx, X(i / fs), Y(yl[0]), X(i / fs), Y(yl[0]) - 10); cx.restore(); },
          });
        };
        zoom(cv.w, 80, 90); zoom(cv.r, 150, 160);
        const inSeg = (arr, a, b) => arr.filter(i => i >= a * fs && i < b * fs).length;
        const cad = ACC.segs.slice(1).map(([nm, a, b]) => `${nm} ${inSeg(pk, a + 2, b - 2) * 60 / (b - a - 4) | 0} steps/min (true ${inSeg(sim.steps, a + 2, b - 2) * 60 / (b - a - 4) | 0})`);
        const mins = ACC.segs.map(([nm, a, b]) => {
          const es = enmo.slice(a / epoch, b / epoch), cnt = [es.filter(v => v < tm).length, es.filter(v => v >= tm && v < tv).length, es.filter(v => v >= tv).length].map(v => v * epoch / 60);
          return `${nm}: ${['sedentary/light', 'moderate', 'vigorous'].map((l, k) => (cnt[k] ? `${round(cnt[k], 2)} min ${l}` : '')).filter(Boolean).join(', ')}`;
        });
        let gerr = 0, cnt = 0; for (let i = 2 * fs; i < n - 2 * fs; i++) { gerr += Math.hypot(gE[0][i] - sim.G[0][i], gE[1][i] - sim.G[1][i], gE[2][i] - sim.G[2][i]); cnt++; }
        const restFP = inSeg(pk, 0, 60);
        T.out.textContent = `Steps: ${pk.length} detected, ${sim.steps.length} true (${sc.tp} matched within 0.15 s, ${sc.fp} false, ${sc.fn} missed; ${restFP} false detection${restFP === 1 ? "" : "s"} at rest). Cadence: ${cad.join(', ')}. ` +
          `Mean ENMO: ${ACC.segs.map(([nm, a, b]) => `${nm} ${Math.round(mean(enmo.slice(a / epoch, b / epoch)))} mg`).join(', ')}; time by intensity (5 s epochs, ${s.place === 'hip' ? 'hip' : 'non-dominant wrist'} thresholds for adults): ${mins.join('; ')}. ` +
          `Gravity estimate error with a ${round(s.fc, 1)} Hz low-pass: ${Math.round(1000 * gerr / cnt)} mg on average${s.fc >= 1.5 ? ' (the cutoff is near the step frequency, so body acceleration leaks into the gravity estimate)' : s.fc < 0.2 ? ' (too slow to follow posture changes and arm swing)' : ''}. ` +
          (s.place === 'hip' ? 'At the hip, the vertical bounce of each step dominates the magnitude, so steps are clear.'
            : 'At the wrist, gestures at rest look like steps, the arm swings once per stride so alternate steps look different, and the swing turns the sensor about once a second, too fast for any low-pass to separate gravity cleanly (that needs a gyroscope); ENMO thresholds for the wrist are higher than for the hip because the arm adds its own acceleration. ENMO ignores orientation: rotating the wrist changes the axes, not the magnitude.');
      },
    };

    /* ——— Week 11.2: Adaptive noise cancellation ——— */
    const ANC = { fs: 50, dur: 30, t0: 6, h: [0, 0.6, 1.0, 0.5, -0.3, -0.7, -0.5, -0.1, 0.2, 0.15], MU: [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 1.5, 2] };
    const ancSim = seed => memo(`p3anc|${seed}`, () => {
      const { fs, dur, t0, h } = ANC, n = fs * dur, r = mulberry32(800 + seed);
      const rr = rrSeries({ hr: 72, dur: dur + 2, seed: 810 + seed }).rr, bt = []; let tb = 0.3; for (const v of rr) { bt.push(tb); tb += v; }
      const p0 = ppg({ fs, dur, beatTimes: bt }).x, pm = mean(p0), p = p0.map(v => v - pm);
      const bn = bandNoise(n, fs, 0.5, 4, 820 + seed), ref = new Float64Array(n), art = new Float64Array(n), hTrue = [];
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / fs, env = clamp((t - t0) / 1, 0, 1); ph += TAU * (1.5 + 0.25 * Math.sin(TAU * t / 25)) / fs;
        ref[i] = env * (0.35 * (Math.sin(ph) + 0.5 * Math.sin(2 * ph + 0.7)) + 0.4 * bn[i]) + 0.02 * randn(r);
      }
      for (let i = 0; i < n; i++) {
        const g = 1 + 0.3 * Math.sin(TAU * i / fs / 15); let a = 0;
        for (let k = 0; k < h.length && k <= i; k++) a += g * h[k] * ref[i - k];
        art[i] = a; if (i === n - 1) for (const v of h) hTrue.push(g * v);
      }
      const d = Float64Array.from(p, (v, i) => v + art[i] + 0.02 * randn(r));
      let pr = 0, cnt = 0; for (let i = (t0 + 2) * fs; i < n; i++) { pr += ref[i] * ref[i]; cnt++; }
      return { p, ref, art, d, hTrue, Pr: pr / cnt };
    });
    function runLMS(d, x, M, mu, norm) {
      const n = d.length, w = new Float64Array(M), e = new Float64Array(n); let div = -1;
      for (let i = 0; i < n; i++) {
        let y = 0, en = 1e-3; for (let k = 0; k < M && k <= i; k++) { y += w[k] * x[i - k]; en += x[i - k] * x[i - k]; }
        e[i] = d[i] - y;
        if (div < 0) {
          const g = norm ? mu / en : mu; let ww = 0;
          for (let k = 0; k < M && k <= i; k++) { w[k] += g * e[i] * x[i - k]; ww += w[k] * w[k]; }
          if (!(ww < 1e6)) { div = i; w.fill(0); }
        }
        if (div >= 0) e[i] = d[i] - y;
      }
      return { e, w, div };
    }
    TOOLS.lms = {
      controls: [
        { k: 'alg', type: 'select', label: 'Algorithm', v: 'lms', opts: [['lms', 'LMS'], ['nlms', 'Normalized LMS']] },
        { k: 'M', type: 'select', label: 'Filter order (taps)', v: 10, opts: [1, 2, 4, 8, 10, 16, 32].map(v => [v, `${v}`]) },
        { k: 'mu', type: 'range', label: 'Step size µ', min: 0, max: 11, step: 1, v: 5, f: v => `${ANC.MU[v]}` },
        reseed,
      ],
      canvases: [
        { id: 'in', label: 'Wrist PPG corrupted by motion (orange) and the true PPG (black dashed); the arm starts swinging at 6 s', h: 180 },
        { id: 'out', label: 'After adaptive cancellation (teal) and the true PPG (black dashed)', h: 180 },
        { id: 'lc', label: 'Learning curve: power of the remaining artifact, 1 s average (dB re PPG power); dashed: the artifact before cancellation', h: 210, half: true },
        { id: 'wt', label: 'Final filter weights (orange stems) and the true motion-to-PPG path at the end (black rings)', h: 210, half: true },
      ],
      draw: (s, cv, T) => {
        const { fs, dur, t0 } = ANC, sim = ancSim(T.seed || 1), mu = ANC.MU[s.mu], n = fs * dur, t = tAxis(n, fs);
        const R = memo(`p3ancr|${T.seed || 1}|${s.alg}|${s.M}|${s.mu}`, () => runLMS(sim.d, sim.ref, s.M, mu, s.alg === 'nlms'));
        const yl = [-3.5, 3.5];
        plot(cv.in, { xlim: [0, dur], ylim: yl, xlabel: 'time (s)', series: [{ x: Array.from(t), y: Array.from(sim.d), color: C.accent, width: 1.2 }, { x: Array.from(t), y: Array.from(sim.p), color: C.ink, width: 1, dash: [4, 3] }] });
        plot(cv.out, { xlim: [0, dur], ylim: yl, xlabel: 'time (s)', series: [{ x: Array.from(t), y: Array.from(R.e), color: C.c2, width: 1.3 }, { x: Array.from(t), y: Array.from(sim.p), color: C.ink, width: 1, dash: [4, 3] }] });
        const pP = mean(Array.from(sim.p, v => v * v)), res = movavg(Float64Array.from(R.e, (v, i) => (v - sim.p[i]) ** 2), fs), artP = movavg(Float64Array.from(sim.d, (v, i) => (v - sim.p[i]) ** 2), fs);
        const resDb = Array.from(res, v => db10(v / pP)), artDb = Array.from(artP, v => db10(v / pP));
        plot(cv.lc, {
          xlim: [0, dur], ylim: [-40, 25], xlabel: 'time (s)', ylabel: 'dB',
          series: [{ x: Array.from(t), y: artDb, color: C.muted, dash: [5, 4], width: 1.2 }, { x: Array.from(t), y: resDb, color: C.c2, width: 1.6 }],
        });
        const K = Math.max(s.M, ANC.h.length), wy = range(K, k => (k < s.M ? R.w[k] : NaN)), wl = minmax(Array.from(R.w).concat(sim.hTrue, [0]), 0.15);
        plot(cv.wt, {
          xlim: [-0.7, K - 0.3], ylim: wl, xlabel: 'tap (samples of 20 ms)', nx: Math.min(K, 8),
          series: [{ x: range(K, k => k).filter(k => k < s.M), y: wy.filter(Number.isFinite), type: 'stem', color: C.accent, r: 3 }, { x: range(ANC.h.length, k => k), y: sim.hTrue, type: 'rings', color: C.ink, r: 5 }],
        });
        const a = (t0 + 4) * fs, segPow = (arr, f) => { let s_ = 0; for (let i = a; i < n; i++) s_ += f(arr, i); return s_ / (n - a); };
        const pIn = segPow(sim.d, (x, i) => (x[i] - sim.p[i]) ** 2), pOut = segPow(R.e, (x, i) => (x[i] - sim.p[i]) ** 2), ppow = segPow(sim.p, (x, i) => x[i] * x[i]);
        const snrIn = db10(ppow / pIn), snrOut = db10(ppow / pOut), bound = 2 / (s.M * sim.Pr);
        const fin = db10(mean(Array.from(res.slice((dur - 5) * fs, n - fs / 2))) / pP);
        let conv = -1; for (let i = (t0 + 1) * fs; i < n; i++) if (resDb[i] <= artDb[i] - 10) { conv = i / fs - t0; break; }
        let msg = `Over 10–30 s: SNR ${num(snrIn, 1)} dB before, ${num(snrOut, 1)} dB after (improvement ${signed(snrOut - snrIn, 1)} dB). `;
        if (R.div >= 0) msg += `The filter diverged at ${round(R.div / fs, 1)} s (weights shown reset to 0). The mean weights converge only if µ < 2/λmax, and since the largest eigenvalue λmax of the input correlation matrix is at most M·Pr (Pr = reference power), the safe version of that rule is µ < 2/(M·Pr) = 2/(${s.M} × ${round(sim.Pr, 2)}) = ${round(bound, 2)}. That bound is for the mean weights only; for the error power to stay bounded µ must be smaller, and a common sufficient condition is µ < 2/(3·M·Pr) = ${round(bound / 3, 2)}. ` +
          (s.alg === 'lms' ? 'Normalized LMS divides µ by the current tap power, so 0 < µ < 2 is stable whatever the reference power. ' : 'Even normalized LMS fails at µ = 2, the edge of its stable range. ');
        else {
          msg += conv >= 0 ? `The artifact was first cut by 10 dB ${round(conv, 1)} s after the motion began; residual over the last 5 s ${num(fin, 1)} dB re PPG power. ` : `The artifact is never cut by 10 dB (residual over the last 5 s ${num(fin, 1)} dB re PPG power). `;
          if (s.alg === 'lms') msg += `LMS stability bound 2/(M·Pr) ≈ ${round(bound, 2)}; µ = ${mu} is ${round(mu / bound * 100, 0)}% of it. `;
          if (s.alg === 'nlms' && mu >= 1.5) msg += 'Near the normalized-LMS limit of 2, each step overshoots and the weights rattle. ';
          else if (mu >= (s.alg === 'lms' ? 0.1 * bound : 0.2)) msg += 'Large steps converge fast but jitter: the PPG left in the error keeps pushing the weights (misadjustment), so some pulse is subtracted too. ';
          else if (conv < 0 || conv > 4) msg += 'Small steps give a quiet steady state but converge slowly and lag behind the slowly changing motion path. ';
        }
        if (s.M < 10) msg += `With ${s.M} tap${s.M > 1 ? 's' : ''} the filter is shorter than the true path (10 taps), so part of the artifact cannot be modeled. `;
        else if (s.M > 10) msg += `The true path is only 10 taps long, so the extra ${s.M - 10} weights model nothing but add jitter (misadjustment grows with µ·M·Pr) and lower the stability bound. `;
        T.out.textContent = msg + 'Cancellation works because the accelerometer sees the motion but not the pulse; a fixed band-pass filter could not separate a 1.5 Hz arm swing from a 1.2 Hz heartbeat. Here the artifact is a linear filter of the acceleration; real wrist artifacts are only partly so, and cancel less well.';
      },
    };

    /* ——— Week 12.1: Detecting atrial fibrillation ——— */
    const AF = { n: 200, feats: { cv: ['CV of RR', 0, 0.3], nrmssd: ['RMSSD / mean RR', 0, 0.5], cosen: ['COSEn', -3, 1] } };
    /* Coefficient of sample entropy, after Lake & Moorman 2011: SampEn with m = 1 and tolerance r (grown from 30 ms until there are 5 matches), plus ln(2r) − ln(mean RR), with r and RR both in ms. Values depend on these choices and the window length, so published thresholds do not carry over. */
    function cosen(rr) {
      const x = rr.map(v => v * 1000), N = x.length, mu = mean(x);
      let r = 30, A = 0, B = 0;
      for (; r <= 300; r += 10) {
        A = 0; B = 0;
        for (let i = 0; i < N - 1; i++) for (let j = i + 1; j < N - 1; j++) if (Math.abs(x[i] - x[j]) <= r) { B++; if (Math.abs(x[i + 1] - x[j + 1]) <= r) A++; }
        if (A >= 5) break;
      }
      r = Math.min(r, 300);
      return -Math.log(Math.max(A, 0.5) / Math.max(B, 1)) + Math.log(2 * r) - Math.log(mu);
    }
    const afFeature = (rr, f) => {
      const m = mean(rr);
      if (f === 'cv') return sd(rr) / m;
      if (f === 'nrmssd') { let s = 0; for (let i = 1; i < rr.length; i++) s += (rr[i] - rr[i - 1]) ** 2; return Math.sqrt(s / (rr.length - 1)) / m; }
      return cosen(rr);
    };
    const afSim = (W, ect, seed) => memo(`p3af|${W}|${ect}|${seed}`, () => {
      const r = mulberry32(900 + seed), sin = [], af = [];
      for (let k = 0; k < AF.n; k++) {
        const hr = 50 + 50 * r(), o = rrSeries({ hr, dur: W * 60 / hr * 1.1 + 6, rsa: 0.02 + 0.05 * r(), ectopic: ect / 100, seed: 1000 + 7 * k + 1e5 * seed });
        sin.push({ rr: o.rr.slice(2, W + 2), ect: o.kind.slice(2, W + 2).includes('V') || o.kind[W + 2] === 'V' });
        const ha = 65 + 60 * r(), oa = rrSeries({ hr: ha, dur: W * 60 / ha * 1.5 + 6, af: true, seed: 5000 + 7 * k + 1e5 * seed });
        af.push({ rr: oa.rr.slice(2, W + 2) });
      }
      return { sin, af };
    });
    const afFeats = (W, ect, f, seed) => memo(`p3aff|${W}|${ect}|${f}|${seed}`, () => { const S = afSim(W, ect, seed); return { s: S.sin.map(o => afFeature(o.rr, f)), a: S.af.map(o => afFeature(o.rr, f)) }; });
    TOOLS.afib = {
      controls: [
        { k: 'f', type: 'select', label: 'Irregularity feature', v: 'nrmssd', opts: [['cv', 'Coefficient of variation of RR'], ['nrmssd', 'RMSSD / mean RR'], ['cosen', 'COSEn (coefficient of sample entropy, after Lake & Moorman 2011)']] },
        { k: 'W', type: 'select', label: 'Window length', v: 32, opts: [8, 16, 32, 64, 128].map(v => [v, `${v} beats`]) },
        { k: 'thr', type: 'range', label: 'Threshold', min: 0, max: 100, step: 1, v: 40, f: (v, s) => { const [, lo, hi] = AF.feats[s.f]; return num(lo + (hi - lo) * v / 100, 3); } },
        { k: 'ect', type: 'range', label: 'Ectopic beats in sinus rhythm', min: 0, max: 20, step: 1, v: 2, f: v => `${v}%` },
        reseed,
      ],
      canvases: [
        { id: 'h', label: 'Feature histograms for 200 sinus-rhythm windows (teal) and 200 atrial fibrillation windows (orange); dashed line: threshold (above = called AF)', h: 230, half: true },
        { id: 'roc', label: 'ROC curve: sensitivity against 1 − specificity as the threshold moves; the ring marks the current threshold, the dashed diagonal is chance', h: 230, half: true },
        { id: 'tach', label: 'Example tachograms (RR interval, s, against beat number): sinus rhythm (teal; with an ectopic beat if there is one) and atrial fibrillation (orange)', h: 190 },
      ],
      draw: (s, cv, T) => {
        if (T.show_thr) T.show_thr();
        const seed = T.seed || 1, F = afFeats(s.W, s.ect, s.f, seed), [name, lo, hi] = AF.feats[s.f], thr = lo + (hi - lo) * s.thr / 100;
        const nb = 40, bw = (hi - lo) / nb, hist = v => { const h = new Array(nb).fill(0); for (const x of v) h[clamp(Math.floor((x - lo) / bw), 0, nb - 1)]++; return h; };
        const hs = hist(F.s), ha = hist(F.a), cx = range(nb, k => lo + (k + 0.5) * bw), hm = Math.max(...hs, ...ha) * 1.1;
        plot(cv.h, {
          xlim: [lo, hi], ylim: [0, hm], xlabel: name, ylabel: 'windows',
          series: [{ x: cx, y: hs, type: 'bars', w: bw, color: C.c2, alpha: 0.5 }, { x: cx, y: ha, type: 'bars', w: bw, color: C.accent, alpha: 0.5 }],
          after: (c, X, Y) => vline(c, X, Y, thr, [0, hm], C.ink, [5, 4]),
          legend: [['sinus', C.c2], ['AF', C.accent]],
        });
        const all = F.s.map(v => [v, 0]).concat(F.a.map(v => [v, 1])).sort((p, q) => q[0] - p[0]);
        const roc = [[0, 0]]; let tp = 0, fp = 0;
        for (const [, y] of all) { if (y) tp++; else fp++; roc.push([fp / F.s.length, tp / F.a.length]); }
        let auc = 0; for (const a of F.a) for (const b of F.s) auc += a > b ? 1 : a === b ? 0.5 : 0; auc /= F.a.length * F.s.length;
        const se = F.a.filter(v => v > thr).length / F.a.length, sp = F.s.filter(v => v <= thr).length / F.s.length;
        plot(cv.roc, {
          xlim: [0, 1], ylim: [0, 1.02], xlabel: '1 − specificity', ylabel: 'sensitivity',
          series: [{ x: [0, 1], y: [0, 1], color: C.muted, dash: [4, 3], width: 1 }, { x: roc.map(p => p[0]), y: roc.map(p => p[1]), color: C.accent, width: 2 }, { x: [1 - sp], y: [se], type: 'rings', color: C.ink, r: 6 }],
        });
        const S = afSim(s.W, s.ect, seed), exS = S.sin.find(o => o.ect) || S.sin[0], exA = S.af[0];
        const ally = exS.rr.concat(exA.rr);
        plot(cv.tach, {
          xlim: [0, s.W - 1], ylim: [Math.min(0.2, ...ally) - 0.05, Math.max(1.4, ...ally) + 0.05], xlabel: 'beat', ylabel: 'RR (s)',
          series: [{ x: range(s.W, i => i), y: exS.rr, color: C.c2, width: 1.5 }, { x: range(s.W, i => i), y: exS.rr, type: 'dots', color: C.c2, r: 2 },
            { x: range(s.W, i => i), y: exA.rr, color: C.accent, width: 1.5 }, { x: range(s.W, i => i), y: exA.rr, type: 'dots', color: C.accent, r: 2 }],
          legend: [['sinus rhythm', C.c2], ['atrial fibrillation', C.accent]],
        });
        const ectWin = S.sin.map((o, i) => o.ect && F.s[i] > thr).filter(Boolean).length, fpN = F.s.filter(v => v > thr).length, nEct = S.sin.filter(o => o.ect).length;
        T.out.textContent = `Calling AF when ${name} > ${num(thr, 3)}: sensitivity ${pct(se, 1)} (${Math.round(se * AF.n)}/${AF.n} AF windows), specificity ${pct(sp, 1)} (${fpN} false alarms of ${AF.n} sinus windows) · AUC = ${round(auc, 3)}. ` +
          (nEct ? `${nEct} sinus windows contain an ectopic beat${fpN ? `; ${ectWin} of the ${fpN} false alarms are among them` : ''}: a premature beat and its compensatory pause look like a burst of irregularity. ` : 'No sinus window contains an ectopic beat. ') +
          (s.f === 'cosen' ? 'COSEn is computed here with r and RR in ms and this demo’s window lengths, so its threshold is this simulation’s, not Lake & Moorman’s; any robustness to ectopic beats seen here is a result of this simulation, not a guarantee for real recordings. ' : '') +
          (s.W <= 16 ? `With only ${s.W} beats the feature is a noisy estimate, so the classes overlap more. ` : s.W >= 64 ? `${s.W}-beat windows average out noise, but a longer window means a slower alarm and misses short AF episodes. ` : '') +
          'The AUC summarizes all thresholds; the operating point you choose sets the balance between missed AF and false alarms. The AF model here is simply random RR intervals, which real AF resembles but not exactly.';
      },
    };

    /* ——— Week 12.2: Agreement with Bland–Altman analysis ——— */
    const BA = { people: 40, conds: [['rest', 68, 9], ['walking', 95, 10], ['running', 150, 14]], cad: [0, 115, 170] };
    TOOLS.bland = {
      controls: [
        { k: 'bias', type: 'range', label: 'Bias', min: -10, max: 10, step: 0.5, v: 1, f: v => `${v} bpm` },
        { k: 'sd', type: 'range', label: 'Random error SD', min: 0, max: 15, step: 0.5, v: 4, f: v => `${v} bpm` },
        { k: 'prop', type: 'range', label: 'Proportional error', min: -15, max: 15, step: 1, v: 0, f: v => `${v}%` },
        { k: 'out', type: 'range', label: 'Motion outliers (walking and running)', min: 0, max: 30, step: 1, v: 5, f: v => `${v}%` },
        reseed,
      ],
      canvases: [
        { id: 'sc', label: 'Wearable PPG heart rate against reference ECG heart rate (bpm) for 40 people at rest, walking, and running (orange, teal, purple); dashed: identity line', h: 280, half: true },
        { id: 'ba', label: 'Bland–Altman plot: difference (wearable − reference) against the mean of the two; solid: bias, dashed: 95% limits of agreement, shaded: their 95% confidence intervals; dotted: trend of the differences', h: 280, half: true },
      ],
      draw: (s, cv, T) => {
        const r = rng(T, 77), ref = [], dev = [], cond = [];
        for (let p = 0; p < BA.people; p++) {
          const own = randn(r);
          BA.conds.forEach(([, m, sdv], c) => {
            const h = m + sdv * (0.7 * own + 0.7 * randn(r)); let w = h * (1 + s.prop / 100) + s.bias + s.sd * randn(r);
            const u = r(); if (c > 0 && u < s.out / 100) w = BA.cad[c] * (1 + 0.04 * randn(r)); // the PPG locks onto the step rate
            ref.push(h); dev.push(w); cond.push(c);
          });
        }
        const n = ref.length, mm = ref.map((v, i) => (v + dev[i]) / 2), df = ref.map((v, i) => dev[i] - v);
        const bias = mean(df), sdd = sd(df), lo = bias - 1.96 * sdd, hi = bias + 1.96 * sdd, tq = 1.98, seB = sdd / Math.sqrt(n), seL = sdd * Math.sqrt(3 / n);
        const rr_ = corr(ref, dev), cols = [C.accent, C.c2, C.c3], lim = [35, 200];
        const byC = c => ({ x: ref.filter((_, i) => cond[i] === c), y: dev.filter((_, i) => cond[i] === c) });
        plot(cv.sc, {
          xlim: lim, ylim: lim, xlabel: 'reference ECG (bpm)', ylabel: 'wearable (bpm)',
          series: [{ x: lim, y: lim, color: C.muted, dash: [5, 4], width: 1.2 }, ...[0, 1, 2].map(c => ({ ...byC(c), type: 'dots', color: cols[c], r: 2.8 }))],
          legend: BA.conds.map(([nm], c) => [nm, cols[c]]),
        });
        const tr = linfit(mm, df), yl = minmax(df.concat([lo - tq * seL, hi + tq * seL, 0]), 0.1);
        plot(cv.ba, {
          xlim: lim, ylim: yl, xlabel: 'mean of the two (bpm)', ylabel: 'difference (bpm)',
          series: [...[0, 1, 2].map(c => ({ x: mm.filter((_, i) => cond[i] === c), y: df.filter((_, i) => cond[i] === c), type: 'dots', color: cols[c], r: 2.8 })),
            { x: lim, y: [bias, bias], color: C.ink, width: 1.6 }, { x: lim, y: [lo, lo], color: C.ink, dash: [5, 4], width: 1.2 }, { x: lim, y: [hi, hi], color: C.ink, dash: [5, 4], width: 1.2 },
            { x: lim, y: lim.map(v => tr.a + tr.b * v), color: C.c3, dash: [1, 3], width: 1.5 }],
          after: (c, X, Y) => { c.save(); c.globalAlpha = 0.12; c.fillStyle = C.ink; for (const [v, se_] of [[bias, seB], [lo, seL], [hi, seL]]) c.fillRect(X(lim[0]), Y(v + tq * se_), X(lim[1]) - X(lim[0]), Y(v - tq * se_) - Y(v + tq * se_)); c.restore(); },
        });
        const ape = df.map((v, i) => Math.abs(v) / ref[i]), mape = mean(ape), mc = [0, 1, 2].map(c => mean(ape.filter((_, i) => cond[i] === c))), worst = Math.max(...mc), far = Math.max(Math.abs(lo), Math.abs(hi));
        T.out.textContent = `Pearson r = ${round(rr_, 3)}: the readings rise and fall together, mostly because heart rate spans 50–180 bpm across activities. ` +
          `Agreement is a different question: bias ${signed(bias, 1)} bpm (95% CI ±${round(tq * seB, 1)}), 95% limits of agreement ${num(lo, 1)} to ${num(hi, 1)} bpm (95% CI of each limit ±${round(tq * seL, 1)} bpm), so about 95% of single wearable readings are within ${round(far, 0)} bpm of the ECG, and about one in twenty is further off. ` +
          `MAPE = ${round(100 * mape, 1)}% overall (rest ${round(100 * mc[0], 1)}%, walking ${round(100 * mc[1], 1)}%, running ${round(100 * mc[2], 1)}%): ${worst <= 0.1 ? 'every activity is' : 'not every activity is'} below 10%, the level validation studies of consumer heart-rate monitors commonly cite from ANSI/CTA-2065 (applied here to each activity separately). ` +
          `${lo >= -5 && hi <= 5 ? 'The limits also fall within ±5 bpm, a stricter target.' : 'A stricter target, limits within ±5 bpm, is not met.'} ` +
          (Math.abs(tr.b) > 0.05 ? `The differences trend by ${signed(tr.b, 2)} bpm per bpm of heart rate: if the error grows with heart rate, one bias and constant limits misdescribe it (use a log transform or regression-based limits). Large random error alone also tilts this line a little, because the mean contains the error. ` : '') +
          (s.out ? 'Outliers from cadence lock (the PPG reports the step rate instead of the pulse) widen the limits and lower r. ' : '') + 'Readings come in threes from each person; a strict analysis would account for that (Bland & Altman 2007).';
      },
    };
  }
})();
