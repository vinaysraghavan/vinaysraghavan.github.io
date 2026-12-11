/* Movement analysis from a phone's accelerometer (and gyroscope, if present). Pure functions, no DOM.
   Input: { t: seconds, ax, ay, az: acceleration including gravity, gx, gy, gz: rotation rate in deg/s (optional) }.
   Everything runs in the browser; nothing is sent anywhere. */

export const G = 9.80665;
const TAU = 2 * Math.PI;
const mean = a => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; };
const sd = a => { const m = mean(a); let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - m) ** 2; return a.length > 1 ? Math.sqrt(s / (a.length - 1)) : 0; };
const median = a => { if (!a.length) return NaN; const s = Float64Array.from(a).sort(); const k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
const quantile = (a, q) => { if (!a.length) return NaN; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]; };
export { mean, sd, median };

/* ——— Filters: 2nd-order Butterworth sections, run forward and backward (zero phase) ——— */
function biquad(type, fc, fs) {
  const w = TAU * Math.min(fc, 0.45 * fs) / fs, c = Math.cos(w), al = Math.sin(w) / Math.SQRT2, a0 = 1 + al;
  const b = type === 'low' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : [(1 + c) / 2, -(1 + c), (1 + c) / 2];
  return { b: b.map(v => v / a0), a: [-2 * c / a0, (1 - al) / a0] };
}
function run(f, x) {
  const { b, a } = f, y = new Float64Array(x.length), c = x[0], gain = (b[0] + b[1] + b[2]) / (1 + a[0] + a[1]), yss = c * gain;
  let z1 = yss - b[0] * c, z2 = b[2] * c - a[1] * yss;
  for (let i = 0; i < x.length; i++) { const v = x[i], o = b[0] * v + z1; z1 = b[1] * v - a[0] * o + z2; z2 = b[2] * v - a[1] * o; y[i] = o; }
  return y;
}
export function filtfilt(x, type, fc, fs) {
  const n = x.length; if (n < 3) return Float64Array.from(x);
  const f = biquad(type, fc, fs), p = Math.min(n - 1, Math.round(3 * fs / fc));
  const ext = new Float64Array(n + 2 * p);
  for (let i = 0; i < p; i++) { ext[i] = 2 * x[0] - x[p - i]; ext[n + p + i] = 2 * x[n - 1] - x[n - 2 - i]; }
  ext.set(x, p);
  const y = run(f, run(f, ext).reverse()).reverse();
  return y.slice(p, p + n);
}
export const bandpass = (x, lo, hi, fs) => filtfilt(filtfilt(x, 'high', lo, fs), 'low', hi, fs);

/* ——— FFT and spectra ——— */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -TAU / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
const hann = n => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(TAU * i / n));
/* Welch power spectral density (one-sided, units²/Hz), summed over the given signals. */
export function welch(signals, fs, segSec = 5) {
  const n = signals[0].length;
  let L = 32; while (L * 2 <= Math.min(n, Math.round(segSec * fs) * 1.3)) L *= 2;
  if (n < 32) return { f: [], p: [], df: 0 };
  const w = hann(L), U = w.reduce((s, v) => s + v * v, 0), hop = L >> 1, p = new Float64Array(L / 2 + 1);
  let segs = 0;
  for (let s0 = 0; s0 + L <= n; s0 += hop) {
    for (const x of signals) {
      let m = 0; for (let i = 0; i < L; i++) m += x[s0 + i]; m /= L;
      const re = new Float64Array(L), im = new Float64Array(L);
      for (let i = 0; i < L; i++) re[i] = (x[s0 + i] - m) * w[i];
      fft(re, im);
      for (let k = 0; k <= L / 2; k++) p[k] += (re[k] ** 2 + im[k] ** 2) / (fs * U) * (k && k < L / 2 ? 2 : 1);
    }
    segs++;
  }
  for (let k = 0; k < p.length; k++) p[k] /= segs;
  return { f: Array.from({ length: p.length }, (_, k) => k * fs / L), p, df: fs / L };
}
/* Spectrogram (power in dB) of the summed body-acceleration axes. */
export function spectrogram(signals, fs, fmax = 20) {
  const n = signals[0].length, L = fs >= 40 ? 128 : 64, hop = Math.max(1, Math.round(fs / 4)), w = hann(L), U = w.reduce((s, v) => s + v * v, 0);
  const kmax = Math.min(L / 2, Math.floor(fmax * L / fs)), cols = [];
  for (let s0 = -L / 2; s0 + L / 2 <= n; s0 += hop) {
    const col = new Float64Array(kmax + 1);
    for (const x of signals) {
      const re = new Float64Array(L), im = new Float64Array(L);
      for (let i = 0; i < L; i++) { const j = s0 + i; re[i] = (j >= 0 && j < n ? x[j] : 0) * w[i]; }
      fft(re, im);
      for (let k = 0; k <= kmax; k++) col[k] += (re[k] ** 2 + im[k] ** 2) / (fs * U) * 2;
    }
    cols.push({ t: (s0 + L / 2) / fs, db: Array.from(col, v => 10 * Math.log10(v + 1e-12)) });
  }
  return { cols, fmax: kmax * fs / L, df: fs / L };
}
/* Normalized autocorrelation (unbiased) of x at lags 0..maxLag. */
export function autocorr(x, maxLag) {
  const n = x.length, m = mean(x), v = x.reduce((s, a) => s + (a - m) ** 2, 0) / n || 1, r = new Float64Array(maxLag + 1);
  for (let L = 0; L <= Math.min(maxLag, n - 2); L++) { let s = 0; for (let i = 0; i + L < n; i++) s += (x[i] - m) * (x[i + L] - m); r[L] = s / (n - L) / v; }
  return r;
}
function peakIn(r, lo, hi) {
  let best = -1, bv = -Infinity;
  for (let L = Math.max(1, Math.floor(lo)); L <= Math.min(r.length - 2, Math.ceil(hi)); L++) if (r[L] >= r[L - 1] && r[L] >= r[L + 1] && r[L] > bv) { bv = r[L]; best = L; }
  return best < 0 ? null : { lag: best, r: bv };
}

/* ——— Import: units, resampling, gaps ——— */
export function prepare(rec, opts = {}) {
  const t0 = rec.t[0], raw = rec.t.length;
  if (raw < 20) throw new Error('The recording is too short: it needs at least 20 samples.');
  const dts = []; for (let i = 1; i < raw; i++) dts.push(rec.t[i] - rec.t[i - 1]);
  const pos = dts.filter(d => d > 0), dtMed = median(pos), native = 1 / dtMed;
  const jitter = sd(pos.filter(d => d < 3 * dtMed)) * 1000;
  /* Units: phones report m/s²; some exported files use g. */
  const mags = []; for (let i = 0; i < raw; i += Math.max(1, raw >> 10)) mags.push(Math.hypot(rec.ax[i], rec.ay[i], rec.az[i]));
  const mm = median(mags), unit = mm > 4 ? G : 1, unitName = unit === G ? 'm/s²' : 'g';
  const fs = native >= 45 ? 50 : Math.max(10, Math.floor(native));
  const dur = rec.t[raw - 1] - t0, n = Math.floor(dur * fs) + 1;
  const out = { ax: new Float64Array(n), ay: new Float64Array(n), az: new Float64Array(n) }, gyro = !!(rec.gx && rec.gx.some(v => v !== 0 && v != null));
  if (gyro) Object.assign(out, { gx: new Float64Array(n), gy: new Float64Array(n), gz: new Float64Array(n) });
  const gap = new Uint8Array(n), gaps = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const t = t0 + k / fs;
    while (j < raw - 2 && rec.t[j + 1] < t) j++;
    const ta = rec.t[j], tb = rec.t[j + 1], f = tb > ta ? Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : 0;
    if (tb - ta > 0.25) gap[k] = 1;
    for (const c of ['ax', 'ay', 'az']) out[c][k] = (rec[c][j] + f * (rec[c][j + 1] - rec[c][j])) / unit;
    if (gyro) for (const c of ['gx', 'gy', 'gz']) out[c][k] = (rec[c][j] || 0) + f * ((rec[c][j + 1] || 0) - (rec[c][j] || 0));
  }
  for (let i = 1; i < raw; i++) if (dts[i - 1] > 0.25) gaps.push([rec.t[i - 1] - t0, rec.t[i] - t0]);
  return { fs, n, dur, native, jitter, raw, unitName, gyro, gap, gaps, ...out, placement: opts.placement || 'pocket' };
}

/* ——— Main analysis ——— */
export const THRESH = { pocket: { mvpa: 69.1, vig: 258.7, src: 'hip' }, hand: { mvpa: 100.6, vig: 428.8, src: 'wrist' }, other: { mvpa: 69.1, vig: 258.7, src: 'hip' } };
export const CLASSES = {
  nodata: 'No data', still: 'Very still', sitting: 'Sitting or lying', small: 'Small movements',
  transfer: 'Standing up or sitting down', walking: 'Walking', running: 'Running', jump: 'Jump or drop', other: 'Other movement',
};

export function analyze(d) {
  const { fs, n } = d;
  /* 1. Calibration: when the phone is still, |a| should be exactly 1 g. */
  const magRaw = new Float64Array(n); for (let i = 0; i < n; i++) magRaw[i] = Math.hypot(d.ax[i], d.ay[i], d.az[i]);
  const W = fs, stillMags = [];
  for (let s = 0; s + W <= n; s += W) { const seg = magRaw.subarray(s, s + W); if (sd(seg) < 0.01) stillMags.push(mean(seg)); }
  const stillMed = median(stillMags), calib = stillMags.length >= 3 && stillMed > 0.9 && stillMed < 1.1 ? 1 / stillMed : 1;
  const ax = d.ax.map(v => v * calib), ay = d.ay.map(v => v * calib), az = d.az.map(v => v * calib);
  const mag = magRaw.map(v => v * calib);
  /* 2. Gravity = slow part of the signal; body acceleration = the rest. */
  const gxs = filtfilt(ax, 'low', 0.3, fs), gys = filtfilt(ay, 'low', 0.3, fs), gzs = filtfilt(az, 'low', 0.3, fs);
  const px = filtfilt(ax, 'low', 1.5, fs), py = filtfilt(ay, 'low', 1.5, fs), pz = filtfilt(az, 'low', 1.5, fs);
  const bx = new Float64Array(n), by = new Float64Array(n), bz = new Float64Array(n), vert = new Float64Array(n), horiz = new Float64Array(n);
  const tiltY = new Float64Array(n), tiltZ = new Float64Array(n), ux = new Float64Array(n), uy = new Float64Array(n), uz = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const gn = Math.hypot(gxs[i], gys[i], gzs[i]) || 1, x = gxs[i] / gn, y = gys[i] / gn, z = gzs[i] / gn;
    ux[i] = x; uy[i] = y; uz[i] = z;
    bx[i] = ax[i] - gxs[i]; by[i] = ay[i] - gys[i]; bz[i] = az[i] - gzs[i];
    vert[i] = bx[i] * x + by[i] * y + bz[i] * z;
    horiz[i] = Math.hypot(bx[i] - vert[i] * x, by[i] - vert[i] * y, bz[i] - vert[i] * z);
    /* Posture angles follow faster changes (sitting down takes about a second). */
    const pn = Math.hypot(px[i], py[i], pz[i]) || 1;
    tiltY[i] = Math.acos(Math.min(1, Math.abs(py[i] / pn))) * 180 / Math.PI;
    tiltZ[i] = Math.acos(Math.min(1, Math.abs(pz[i] / pn))) * 180 / Math.PI;
  }
  const enmo = mag.map(v => Math.max(0, v - 1));
  /* Yaw rate: rotation about the vertical (gravity) axis. */
  let yaw = null;
  if (d.gyro) { yaw = new Float64Array(n); for (let i = 0; i < n; i++) yaw[i] = d.gx[i] * ux[i] + d.gy[i] * uy[i] + d.gz[i] * uz[i]; yaw = filtfilt(yaw, 'low', 1.5, fs); }

  /* 3. Events: jumps (push, flight, landing), drops or falls (flight without a push), hard impacts. */
  const magLP = filtfilt(mag, 'low', 8, fs), events = [];
  for (let i = 0; i < n;) {
    if (magLP[i] >= 0.4 || d.gap[i]) { i++; continue; }
    let k = i; while (k < n && magLP[k] < 0.4) k++;
    /* Refine take-off and landing where the raw signal crosses 0.5 g. */
    let a0 = i, a1 = k;
    while (a0 > 0 && mag[a0 - 1] < 0.5 && i - a0 < 0.1 * fs) a0--;
    while (a1 < n - 1 && mag[a1] < 0.5 && a1 - k < 0.1 * fs) a1++;
    const cross = (p, q) => (mag[q] === mag[p] ? 0 : (0.5 - mag[p]) / (mag[q] - mag[p]));
    const tOff = a0 > 0 ? a0 - 1 + cross(a0 - 1, a0) : a0, tOn = a1 > 0 ? a1 - 1 + cross(a1 - 1, a1) : a1;
    const flight = (tOn - tOff) / fs;
    if (flight >= 0.2 && flight <= 1.2) {
      let land = 0, landAt = k; for (let q = k; q < Math.min(n, k + Math.round(0.25 * fs)); q++) if (mag[q] > land) { land = mag[q]; landAt = q; }
      let push = 0; for (let q = Math.max(0, i - Math.round(0.6 * fs)); q < i; q++) push = Math.max(push, magLP[q]);
      if (land > 1.4) {
        const before = [mean(ux.subarray(Math.max(0, i - fs), i)), mean(uy.subarray(Math.max(0, i - fs), i)), mean(uz.subarray(Math.max(0, i - fs), i))];
        const after = [mean(ux.subarray(Math.min(n - 1, k + 2 * fs), Math.min(n, k + 3 * fs))), mean(uy.subarray(Math.min(n - 1, k + 2 * fs), Math.min(n, k + 3 * fs))), mean(uz.subarray(Math.min(n - 1, k + 2 * fs), Math.min(n, k + 3 * fs)))];
        const turn = Math.acos(Math.max(-1, Math.min(1, (before[0] * after[0] + before[1] * after[1] + before[2] * after[2]) / ((Math.hypot(...before) * Math.hypot(...after)) || 1)))) * 180 / Math.PI;
        const isJump = push > 1.25;
        events.push({ type: isJump ? 'jump' : 'drop', t: i / fs, t1: landAt / fs, flight, height: G * flight * flight / 8, peak: land, push, turn });
      }
    }
    i = k;
  }

  /* 3b. Sitting down and standing up (phone in a trouser pocket: the thigh is level when sitting, upright when standing). */
  const stands = [], sits = [];
  if (d.placement === 'pocket') {
    const ty = filtfilt(tiltY, 'low', 1, fs);
    let state = ty[0] > 60 ? 'sit' : ty[0] < 30 ? 'stand' : null;
    for (let i = 0; i < n; i++) {
      if (state !== 'stand' && ty[i] < 30) {
        let s = i; while (s > 0 && ty[s - 1] > ty[s] + 0.02 && i - s < 3 * fs) s--;
        if (state === 'sit') stands.push({ t: s / fs, t1: i / fs });
        state = 'stand';
      } else if (state !== 'sit' && ty[i] > 60) {
        let s = i; while (s > 0 && ty[s - 1] < ty[s] - 0.02 && i - s < 3 * fs) s--;
        if (state === 'stand') sits.push({ t: s / fs, t1: i / fs });
        state = 'sit';
      }
    }
  }
  let sts = null;
  for (let k = 0; k + 4 < stands.length; k++) if (stands[k + 4].t1 - stands[k].t < 60) { sts = { t: stands[k].t, t1: stands[k + 4].t1, time: stands[k + 4].t1 - stands[k].t }; break; }

  /* 4. Activity, one label per second, from a 3-second window around it. */
  const E = Math.floor(n / fs), epochs = [];
  for (let e = 0; e < E; e++) {
    const c = Math.round((e + 0.5) * fs), a = Math.max(0, c - Math.round(1.5 * fs)), b = Math.min(n, c + Math.round(1.5 * fs));
    const m = mag.subarray(a, b), sdm = sd(m), gapShare = mean(Array.from(d.gap.subarray(e * fs, (e + 1) * fs)));
    const r = autocorr(vert.subarray(a, b), Math.round(1.3 * fs)), pk = peakIn(r, 0.25 * fs, 1.25 * fs);
    let period = null, per = 0;
    if (pk && pk.r > 0.35) {
      period = pk.lag / fs; per = pk.r;
      const half = peakIn(r, pk.lag * 0.4, pk.lag * 0.6);
      if (half && half.lag >= 0.25 * fs && half.r > Math.max(0.1, 0.5 * pk.r)) period = half.lag / fs;
    }
    const tilt = mean(Array.from(tiltY.subarray(e * fs, (e + 1) * fs)));
    let cls;
    if (gapShare > 0.5) cls = 'nodata';
    else if (events.some(v => v.t < e + 1 && v.t1 + 0.3 > e)) cls = 'jump';
    else if (stands.concat(sits).some(v => v.t < e + 1 && v.t1 > e)) cls = 'transfer';
    else if (sdm < 0.012) cls = d.placement === 'pocket' && tilt > 55 ? 'sitting' : 'still';
    else if (period && period <= 0.8 && sdm > 0.05) cls = sdm > 0.45 || (1 / period > 2.4 && sdm > 0.3) ? 'running' : 'walking';
    else if (sdm < 0.08) cls = d.placement === 'pocket' && tilt > 55 ? 'sitting' : 'small';
    else cls = 'other';
    epochs.push({ t: e, cls, sd: sdm, period, per, tilt, enmo: 1000 * mean(Array.from(enmo.subarray(e * fs, (e + 1) * fs))) });
  }
  /* Smooth isolated one-second labels (except events and gaps). */
  for (let e = 1; e < E - 1; e++) {
    const p = epochs[e - 1].cls, q = epochs[e + 1].cls, c = epochs[e].cls;
    const keep = x => x === 'jump' || x === 'nodata' || x === 'transfer';
    if (p === q && c !== p && !keep(c) && !keep(p)) epochs[e].cls = p;
  }

  /* 5. Steps: peaks of band-passed vertical acceleration inside walking or running. */
  const vbp = bandpass(vert, 0.6, 3.5, fs), loco = e => epochs[e] && (epochs[e].cls === 'walking' || epochs[e].cls === 'running');
  const bouts = [];
  for (let e = 0; e < E;) {
    if (!loco(e)) { e++; continue; }
    /* One bout per stretch of the same gait; a single odd second inside it does not end the bout. */
    const kind = epochs[e].cls, same = q => epochs[q] && epochs[q].cls === kind;
    let f = e; while (f < E && (same(f) || (same(f + 1) && !loco(f) && epochs[f].cls !== 'nodata'))) f++;
    if (f - e >= 3) bouts.push({ e0: e, e1: f });
    e = f;
  }
  const steps = [];
  for (const B of bouts) {
    const a = B.e0 * fs, b = Math.min(n, B.e1 * fs), seg = vert.subarray(a, b);
    const r = autocorr(seg, Math.round(1.4 * fs)), p1 = peakIn(r, 0.25 * fs, 1.3 * fs);
    let stepLag = p1 ? p1.lag : Math.round(0.55 * fs), fromStrides = false;
    if (p1) { const h = peakIn(r, p1.lag * 0.4, p1.lag * 0.6); if (h && h.lag >= 0.25 * fs && h.r > Math.max(0.1, 0.5 * p1.r)) stepLag = h.lag; }
    /* Re-filter this bout with an upper cutoff well above its own step rate (running steps reach 3 Hz). */
    const hiCut = Math.max(3.5, 2 * fs / stepLag), pa = Math.max(0, a - 2 * fs), pb = Math.min(n, b + 2 * fs);
    if (hiCut > 3.5) vbp.set(bandpass(vert.subarray(pa, pb), 0.6, Math.min(hiCut, 0.4 * fs), fs).subarray(a - pa, b - pa), a);
    const amp = quantile(Array.from(vbp.subarray(a, b), Math.abs), 0.9), thr = Math.max(0.03, 0.35 * amp), minD = Math.round(0.6 * stepLag);
    let pk = [];
    for (let i = a + 1; i < b - 1; i++) {
      if (vbp[i] < thr || vbp[i] < vbp[i - 1] || vbp[i] < vbp[i + 1]) continue;
      if (pk.length && i - pk[pk.length - 1] < minD) { if (vbp[i] > vbp[pk[pk.length - 1]]) pk[pk.length - 1] = i; continue; }
      pk.push(i);
    }
    /* If the phone sways once per stride (one leg, e.g. a trouser pocket), there is one peak per two steps. */
    const expected = (b - a) / stepLag;
    if (pk.length < 0.65 * expected && pk.length > 0.3 * expected) {
      fromStrides = true;
      const out = []; for (let k = 0; k < pk.length; k++) { out.push(pk[k]); if (k + 1 < pk.length) out.push(Math.round((pk[k] + pk[k + 1]) / 2)); }
      pk = out;
    }
    /* Sub-sample peak times (parabola through the peak and its neighbors). */
    const times = pk.map(i => { const y0 = vbp[i - 1], y1 = vbp[i], y2 = vbp[i + 1], den = y0 - 2 * y1 + y2; return (i + (den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (y0 - y2) / den)) : 0)) / fs; }), iv = [];
    for (let k = 1; k < times.length; k++) iv.push(times[k] - times[k - 1]);
    const ivMed = median(iv), ivOk = iv.filter(v => v < 1.6 * ivMed && v > 0.5 * ivMed);
    const core = ivOk.slice(2, Math.max(2, ivOk.length - 2)), ivUse = core.length >= 6 ? core : ivOk;
    const cls = epochs[B.e0].cls;
    const reg = regularity(seg, fs, stepLag);
    Object.assign(B, { t0: B.e0, t1: B.e1, cls, steps: times, fromStrides, stepTime: mean(ivUse), stepSD: sd(ivUse), cv: 100 * sd(ivUse) / mean(ivUse), cadence: 60 / mean(ivUse), ...reg, jerk: jerkRMS(bx, by, bz, fs, a, b), intervals: iv.map((v, k) => [times[k + 1], v]) });
    steps.push(...times);
  }

  /* 6. Turns: rotation about the vertical axis, from the gyroscope. */
  const turns = [];
  if (yaw) {
    for (let i = 0; i < n;) {
      if (Math.abs(yaw[i]) < 20) { i++; continue; }
      const sign = Math.sign(yaw[i]); let k = i, ang = 0, peak = 0;
      while (k < n && (Math.sign(yaw[k]) === sign && Math.abs(yaw[k]) >= 8)) { ang += yaw[k] / fs; peak = Math.max(peak, Math.abs(yaw[k])); k++; }
      if (Math.abs(ang) >= 45) turns.push({ t: i / fs, t1: k / fs, angle: Math.abs(ang), dur: (k - i) / fs, peak, sign });
      i = k;
    }
  }

  /* 8. Hard impacts outside running and the events above. */
  const impacts = [];
  for (let i = 1; i < n - 1; i++) {
    if (mag[i] < 3 || mag[i] < mag[i - 1] || mag[i] < mag[i + 1]) continue;
    const e = Math.floor(i / fs);
    if (epochs[e] && (epochs[e].cls === 'running' || epochs[e].cls === 'jump')) continue;
    if (impacts.length && i / fs - impacts[impacts.length - 1].t < 0.5) continue;
    impacts.push({ t: i / fs, peak: mag[i] });
  }

  const time = {}; for (const k of Object.keys(CLASSES)) time[k] = 0;
  for (const e of epochs) time[e.cls]++;
  return { ...d, calib, stillMed, stillN: stillMags.length, ax, ay, az, mag, enmo, bx, by, bz, vert, horiz, vbp, tiltY, tiltZ, yaw, epochs, bouts, steps, events, turns, stands, sits, sts, impacts, time };
}

/* Step and stride regularity (Moe-Nilssen & Helbostad 2004): autocorrelation of vertical acceleration at one and two step lags. */
export function regularity(seg, fs, stepLag) {
  const r = autocorr(seg, Math.round(2.6 * stepLag) + 2);
  const a1 = peakIn(r, 0.7 * stepLag, 1.3 * stepLag), a2 = peakIn(r, 1.7 * stepLag, 2.3 * stepLag);
  return { ac: r, stepLag: stepLag / fs, ad1: a1 ? a1.r : NaN, ad2: a2 ? a2.r : NaN, sym: a1 && a2 ? a1.r / a2.r : NaN };
}
function jerkRMS(bx, by, bz, fs, a, b) {
  let s = 0, k = 0;
  for (let i = a + 1; i < b; i++) { s += ((bx[i] - bx[i - 1]) ** 2 + (by[i] - by[i - 1]) ** 2 + (bz[i] - bz[i - 1]) ** 2) * fs * fs; k++; }
  return k ? Math.sqrt(s / k) : 0;
}

/* Summary of any stretch of the recording [t0, t1) in seconds. */
export function segment(A, t0, t1) {
  const { fs } = A, a = Math.max(0, Math.floor(t0 * fs)), b = Math.min(A.n, Math.ceil(t1 * fs));
  const sl = x => x.subarray(a, b), body = [sl(A.bx), sl(A.by), sl(A.bz)];
  const psd = welch(body, fs);
  const band = (lo, hi) => { let s = 0; psd.f.forEach((f, k) => { if (f >= lo && f < hi) s += psd.p[k] * psd.df; }); return s; };
  let tPk = null; psd.f.forEach((f, k) => { if (f >= 3.5 && f <= 12 && (!tPk || psd.p[k] > psd.p[tPk])) tPk = k; });
  let dom = null; psd.f.forEach((f, k) => { if (f >= 0.4 && f <= Math.min(20, fs / 2) && (dom === null || psd.p[k] > psd.p[dom])) dom = k; });
  const total = band(0.4, Math.min(20, fs / 2)), tremor = band(3.5, 12), loco = band(0.4, 3.5);
  const tremorRMS = Math.sqrt(tremor), tf = tPk !== null ? psd.f[tPk] : NaN;
  return {
    t0: a / fs, t1: b / fs, dur: (b - a) / fs, psd, total, tremor, loco,
    tremorShare: total ? tremor / total : 0, tremorRMS, tremorFreq: tf, tremorDisp: tf ? tremorRMS * G / (TAU * tf) ** 2 * 1000 : NaN,
    domFreq: dom !== null ? psd.f[dom] : NaN, sdMag: sd(sl(A.mag)), enmo: 1000 * mean(sl(A.enmo)), peak: Math.max(...sl(A.mag)),
    jerk: jerkRMS(A.bx, A.by, A.bz, fs, a, b), steps: A.steps.filter(t => t >= a / fs && t < b / fs).length,
  };
}

/* Minutes of moderate-to-vigorous activity from 5-second ENMO epochs. */
export function intensity(A) {
  const th = THRESH[A.placement] || THRESH.pocket, ep = [], L = 5 * A.fs;
  for (let s = 0; s + L <= A.n; s += L) ep.push(1000 * mean(Array.from(A.enmo.subarray(s, s + L))));
  return { th, epochs: ep, mvpa: ep.filter(v => v >= th.mvpa).length * 5, vig: ep.filter(v => v >= th.vig).length * 5, mean: 1000 * mean(Array.from(A.enmo)) };
}

/* ——— CSV import and export ——— */
export function toCSV(rec) {
  const g = !!rec.gx, rows = ['time_s,ax_ms2,ay_ms2,az_ms2' + (g ? ',gx_dps,gy_dps,gz_dps' : '')];
  for (let i = 0; i < rec.t.length; i++) rows.push([rec.t[i].toFixed(4), rec.ax[i].toFixed(4), rec.ay[i].toFixed(4), rec.az[i].toFixed(4), ...(g ? [rec.gx[i].toFixed(3), rec.gy[i].toFixed(3), rec.gz[i].toFixed(3)] : [])].join(','));
  return rows.join('\n');
}
export function fromCSV(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const head = lines[0].split(sep).map(h => h.trim().toLowerCase().replace(/["']/g, ''));
  const hasHead = head.some(h => /[a-z]/.test(h));
  const find = (...pats) => head.findIndex(h => pats.some(p => p.test(h)));
  let ti = hasHead ? find(/^t(ime)?\b/, /time/, /^ts/, /stamp/) : 0;
  let xi = hasHead ? find(/^a(cc(el(eration)?)?)?_?x/, /^x\b/, /\bx\b/, /accx/) : 1, yi = hasHead ? find(/^a(cc(el(eration)?)?)?_?y/, /^y\b/, /\by\b/, /accy/) : 2, zi = hasHead ? find(/^a(cc(el(eration)?)?)?_?z/, /^z\b/, /\bz\b/, /accz/) : 3;
  const gxi = hasHead ? find(/^g(yro)?_?x/, /rot.*x/, /beta/) : -1, gyi = hasHead ? find(/^g(yro)?_?y/, /rot.*y/, /gamma/) : -1, gzi = hasHead ? find(/^g(yro)?_?z/, /rot.*z/, /alpha/) : -1;
  if (ti < 0) ti = 0; if (xi < 0 || yi < 0 || zi < 0) [xi, yi, zi] = [1, 2, 3];
  const rec = { t: [], ax: [], ay: [], az: [] }, g = gxi >= 0 && gyi >= 0 && gzi >= 0;
  if (g) Object.assign(rec, { gx: [], gy: [], gz: [] });
  for (const l of lines.slice(hasHead ? 1 : 0)) {
    const c = l.split(sep).map(v => parseFloat(v));
    if ([c[ti], c[xi], c[yi], c[zi]].some(v => !isFinite(v))) continue;
    rec.t.push(c[ti]); rec.ax.push(c[xi]); rec.ay.push(c[yi]); rec.az.push(c[zi]);
    if (g) { rec.gx.push(c[gxi] || 0); rec.gy.push(c[gyi] || 0); rec.gz.push(c[gzi] || 0); }
  }
  if (rec.t.length < 20) throw new Error('Could not find at least 20 rows of time, x, y, z numbers in this file.');
  /* Time in milliseconds or nanoseconds? Convert to seconds from the start. */
  const dtm = median(rec.t.slice(1, 200).map((v, i) => v - rec.t[i]).filter(v => v > 0));
  const scale = dtm > 1e5 ? 1e-9 : dtm > 0.5 ? 1e-3 : 1, t0 = rec.t[0];
  rec.t = rec.t.map(v => (v - t0) * scale);
  return rec;
}
