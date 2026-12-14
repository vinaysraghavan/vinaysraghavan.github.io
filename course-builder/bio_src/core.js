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

  /* @@PARTS@@ */
})();
