/* Signal playground: generate or load a signal, run it through a chain of processing steps, and compare before and after.
   Everything runs in the browser. DSP lives in playground-dsp.js. */
import * as D from './playground-dsp.js';
const { TAU } = D;

/* ——— Small helpers ——— */
const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c);
  return e;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const arr = (n, f) => { const y = new Float64Array(n); for (let i = 0; i < n; i++) y[i] = f(i); return y; };
const sig3 = v => {
  if (v == null || Number.isNaN(v)) return '—';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞';
  const a = Math.abs(v); if (a === 0) return '0';
  const s = a >= 1e5 || a < 1e-3 ? v.toExponential(2) : (+v.toPrecision(4)).toString();
  return s.replace(/-/g, '−');
};
const fHz = f => f == null ? '—' : Math.abs(f) >= 1000 ? `${sig3(f / 1000)} kHz` : `${sig3(f)} Hz`;
const fSec = t => t < 1 ? `${sig3(t * 1000)} ms` : `${sig3(t)} s`;
const fDb = v => v == null ? '—' : v === Infinity ? 'no noise' : `${(Math.abs(v) < 0.05 ? 0 : v).toFixed(1).replace('-', '−')} dB`;
const lk = (course, w, c, title) => ({ href: `${course}.html#week-${w}-class-${c}`, text: title });
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let uidCounter = 0;
const newUid = () => 's' + (++uidCounter);

/* ——— Parameter specs ——— */
const num = (k, label, v, min, max, o = {}) => ({ k, label, type: 'num', v, min, max, ...o });
const sel = (k, label, v, opts, o = {}) => ({ k, label, type: 'select', v, opts, ...o });
const chk = (k, label, v, o = {}) => ({ k, label, type: 'check', v, ...o });
const txt = (k, label, v, o = {}) => ({ k, label, type: 'text', v, ...o });
const freq = (k, label, v, o = {}) => num(k, label, v, 0.01, 50000, { unit: 'Hz', log: true, ...o });
const amp = (v = 1) => num('a', 'Amplitude', v, 0, 10, { step: 0.01 });
const seedP = () => num('seed', 'Random seed', 1, 1, 9999, { step: 1 });
const defaults = specs => Object.fromEntries(specs.map(s => [s.k, s.v]));
const WINDOW_OPTS = Object.entries(D.WINDOWS);
const FILTER_TYPES = [['lp', 'Low-pass'], ['hp', 'High-pass'], ['bp', 'Band-pass'], ['bs', 'Band-stop']];
const isBand = p => p.type === 'bp' || p.type === 'bs';

/* ——— Harmonic synthesis for band-limited waveforms ——— */
function additive(n, fs, f, a, coef, note) {
  const y = new Float64Array(n);
  if (f <= 0) return y;
  let K = Math.floor((fs / 2 - 1e-9) / f);
  if (K * n > 6e7) { K = Math.max(1, Math.floor(6e7 / n)); note(`Only the first ${K} harmonics were summed, to keep things fast.`); }
  for (let k = 1; k <= K; k++) {
    const [c, ph] = coef(k); if (!c) continue;
    const w = TAU * k * f / fs;
    for (let i = 0; i < n; i++) y[i] += a * c * Math.cos(w * i + ph);
  }
  return y;
}
const frac = v => v - Math.floor(v);

/* ——— Sources ——— */
const SOURCES = {
  sine: {
    name: 'Sine', group: 'Basic waves', fs: 8000, dur: 1,
    params: [freq('f', 'Frequency', 440), amp(), num('ph', 'Phase', 0, -180, 180, { step: 1, unit: '°' })],
    explain: 'One pure tone: a single line in the spectrum. Move the frequency past half the sampling rate and watch the line fold back down (aliasing).',
    links: [lk('dsp', 1, 1, 'Sinusoids and phasors'), lk('dsp', 2, 1, 'Sampling and aliasing')],
    gen: (p, fs, n) => arr(n, i => p.a * Math.sin(TAU * p.f * i / fs + p.ph * Math.PI / 180)),
  },
  sines: {
    name: 'Sum of sines', group: 'Basic waves', fs: 8000, dur: 1,
    params: [txt('list', 'Frequency:amplitude pairs', '220:1, 440:0.5, 660:0.25', { hint: 'Separate pairs with commas, e.g. 100:1, 250:0.3. A bare number means amplitude 1.' })],
    explain: 'Several tones added together. Each shows up as its own line in the spectrum. Two tones a few hertz apart beat: the waveform swells and fades at their difference frequency.',
    links: [lk('dsp', 1, 2, 'Adding sinusoids: phasors and beats')],
    gen: (p, fs, n, rand, note) => {
      const parts = String(p.list).split(/[,;\n]+/).map(s => s.trim()).filter(Boolean), y = new Float64Array(n); let bad = 0;
      for (const part of parts) {
        const [fv, av] = part.split(/[:@\s]+/).map(Number), A = av === undefined || Number.isNaN(av) ? 1 : av;
        if (!Number.isFinite(fv) || fv < 0) { bad++; continue; }
        const w = TAU * fv / fs; for (let i = 0; i < n; i++) y[i] += A * Math.sin(w * i);
      }
      if (bad) note(`${bad} entr${bad > 1 ? 'ies' : 'y'} could not be read and ${bad > 1 ? 'were' : 'was'} skipped. Use frequency:amplitude, for example 440:0.5.`);
      return y;
    },
  },
  chirp: {
    name: 'Chirp (sweep)', group: 'Basic waves', fs: 8000, dur: 2,
    params: [freq('f0', 'Start frequency', 100), freq('f1', 'End frequency', 3000), sel('mode', 'Sweep', 'lin', [['lin', 'Linear'], ['log', 'Logarithmic']]), amp()],
    explain: 'A tone whose frequency glides from start to end. The spectrogram shows it as a line (straight for linear, curved for logarithmic); a single spectrum smears it across the whole range, because it cannot say when each frequency happened.',
    links: [lk('dsp', 11, 1, 'The short-time Fourier transform')],
    gen: (p, fs, n) => {
      const T = n / fs, f0 = Math.max(0.01, p.f0), f1 = Math.max(0.01, p.f1), k = f1 / f0;
      return arr(n, i => {
        const t = i / fs;
        const ph = p.mode === 'log' && Math.abs(k - 1) > 1e-9 ? TAU * f0 * T * (Math.pow(k, t / T) - 1) / Math.log(k) : TAU * (f0 * t + (f1 - f0) * t * t / (2 * T));
        return p.a * Math.sin(ph);
      });
    },
  },
  square: {
    name: 'Square / pulse', group: 'Basic waves', fs: 8000, dur: 1,
    params: [freq('f', 'Frequency', 110), num('duty', 'Duty cycle', 50, 1, 99, { step: 1, unit: '%' }), amp(), chk('bl', 'Band-limited (no aliasing)', false)],
    explain: 'Jumps between +A and −A. At 50% duty its spectrum has only odd harmonics, falling as 1/k. The plain version has sharp edges that contain frequencies above Nyquist, so some harmonics alias; tick “band-limited” to build it from harmonics below Nyquist instead.',
    links: [lk('dsp', 6, 1, 'Fourier series')],
    gen: (p, fs, n, rand, note) => {
      const d = p.duty / 100;
      if (p.bl) { const y = additive(n, fs, p.f, p.a, k => [4 * Math.sin(Math.PI * k * d) / (Math.PI * k), -Math.PI * k * d], note); for (let i = 0; i < n; i++) y[i] += p.a * (2 * d - 1); return y; }
      return arr(n, i => frac(p.f * i / fs) < d ? p.a : -p.a);
    },
  },
  saw: {
    name: 'Sawtooth', group: 'Basic waves', fs: 8000, dur: 1,
    params: [freq('f', 'Frequency', 110), amp(), chk('bl', 'Band-limited (no aliasing)', false)],
    explain: 'Ramps up and drops. It contains every harmonic, falling as 1/k, which makes it bright and buzzy. The plain version aliases; the band-limited one stops at Nyquist.',
    links: [lk('dsp', 6, 1, 'Fourier series')],
    gen: (p, fs, n, rand, note) => p.bl ? additive(n, fs, p.f, p.a, k => [2 / (Math.PI * k), Math.PI / 2], note) : arr(n, i => p.a * (2 * frac(p.f * i / fs) - 1)),
  },
  triangle: {
    name: 'Triangle', group: 'Basic waves', fs: 8000, dur: 1,
    params: [freq('f', 'Frequency', 110), amp(), chk('bl', 'Band-limited (no aliasing)', false)],
    explain: 'Odd harmonics only, falling as 1/k², so it sounds much softer than a square wave. Smooth corners mean very little aliasing even without band-limiting.',
    links: [lk('dsp', 6, 1, 'Fourier series')],
    gen: (p, fs, n, rand, note) => p.bl ? additive(n, fs, p.f, p.a, k => k % 2 ? [8 / (Math.PI * Math.PI * k * k), 0] : [0, 0], note) : arr(n, i => p.a * (2 * Math.abs(2 * frac(p.f * i / fs) - 1) - 1)),
  },
  impulse: {
    name: 'Impulse / impulse train', group: 'Basic waves', fs: 8000, dur: 0.5,
    params: [num('t0', 'First impulse at', 0.01, 0, 60, { step: 0.001, unit: 's' }), num('period', 'Repeat every (0 = once)', 0, 0, 10, { step: 0.001, unit: 's' }), amp()],
    explain: 'A single sample of height A. One impulse contains every frequency equally, so its spectrum is flat, and whatever a filter does to it is the filter’s impulse response. A train repeating every T seconds has lines every 1/T Hz.',
    links: [lk('dsp', 4, 2, 'Convolution')],
    gen: (p, fs, n) => {
      const y = new Float64Array(n), i0 = Math.round(p.t0 * fs), P = Math.round(p.period * fs);
      if (P > 0) for (let i = i0; i < n; i += P) y[i] = p.a; else if (i0 < n) y[i0] = p.a;
      return y;
    },
  },
  step: {
    name: 'Step', group: 'Basic waves', fs: 1000, dur: 1,
    params: [num('t0', 'Step at', 0.2, 0, 60, { step: 0.001, unit: 's' }), amp()],
    explain: 'Zero, then A from a given moment on. Running a step through a filter shows its step response: how fast it settles, and whether it overshoots or rings.',
    links: [lk('dsp', 5, 1, 'Difference equations and feedback')],
    gen: (p, fs, n) => { const i0 = Math.round(p.t0 * fs); return arr(n, i => i >= i0 ? p.a : 0); },
  },
  white: {
    name: 'White noise', group: 'Noise', fs: 8000, dur: 1, noise: true,
    params: [num('sd', 'Standard deviation', 0.3, 0, 10, { step: 0.01 }), seedP()],
    explain: 'Independent Gaussian samples. The power is spread evenly over all frequencies, so the Welch PSD is flat and the autocorrelation is a single spike at lag zero.',
    links: [lk('rsn', 8, 2, 'Colored noise: white, pink, and brown'), lk('rsn', 7, 1, 'Autocorrelation')],
    gen: (p, fs, n, rand) => D.coloredNoise(n, 0, rand).map(v => v * p.sd),
  },
  pink: {
    name: 'Pink (1/f) noise', group: 'Noise', fs: 8000, dur: 1, noise: true,
    params: [num('sd', 'Standard deviation', 0.3, 0, 10, { step: 0.01 }), seedP()],
    explain: 'Power falls as 1/f: equal power in every octave. On a log-frequency PSD it is a straight line sloping down at 10 dB per decade. Common in biology, including the background of EEG.',
    links: [lk('rsn', 8, 2, 'Colored noise: white, pink, and brown')],
    gen: (p, fs, n, rand) => D.coloredNoise(n, 1, rand).map(v => v * p.sd),
  },
  brown: {
    name: 'Brown (1/f²) noise', group: 'Noise', fs: 8000, dur: 1, noise: true,
    params: [num('sd', 'Standard deviation', 0.3, 0, 10, { step: 0.01 }), seedP()],
    explain: 'Power falls as 1/f², like integrated white noise: a random walk that wanders slowly. Its autocorrelation decays slowly because neighbouring samples are similar.',
    links: [lk('rsn', 8, 2, 'Colored noise: white, pink, and brown')],
    gen: (p, fs, n, rand) => D.coloredNoise(n, 2, rand).map(v => v * p.sd),
  },
  am: {
    name: 'AM (amplitude modulation)', group: 'Modulated', fs: 8000, dur: 1,
    params: [freq('fc', 'Carrier frequency', 1000), freq('fm', 'Modulation frequency', 8), num('m', 'Modulation depth', 0.8, 0, 1, { step: 0.01 }), amp()],
    explain: 'A carrier whose loudness rises and falls. The spectrum shows the carrier plus two sidebands at carrier ± modulation frequency. The Envelope step recovers the slow modulation.',
    links: [],
    gen: (p, fs, n) => arr(n, i => p.a * (1 + p.m * Math.sin(TAU * p.fm * i / fs)) * Math.sin(TAU * p.fc * i / fs) / (1 + p.m)),
  },
  fm: {
    name: 'FM (frequency modulation)', group: 'Modulated', fs: 8000, dur: 1,
    params: [freq('fc', 'Carrier frequency', 1000), freq('fm', 'Modulation frequency', 100), num('beta', 'Modulation index β', 2, 0, 50, { step: 0.1 }), amp()],
    explain: 'A carrier whose frequency wobbles. The spectrum has many sidebands spaced by the modulation frequency; their heights follow Bessel functions of β. Larger β spreads them wider.',
    links: [],
    gen: (p, fs, n) => arr(n, i => p.a * Math.sin(TAU * p.fc * i / fs + p.beta * Math.sin(TAU * p.fm * i / fs))),
  },
  damped: {
    name: 'Damped sinusoid', group: 'Modulated', fs: 8000, dur: 1,
    params: [freq('f', 'Frequency', 200), num('tau', 'Decay time constant τ', 0.05, 0.0005, 10, { step: 0.0005, unit: 's', log: true }), num('period', 'Repeat every (0 = once)', 0.25, 0, 10, { step: 0.001, unit: 's' }), amp()],
    explain: 'A tone that dies away, like a struck bell or a resonant filter’s impulse response. The faster it decays, the wider its spectral peak (bandwidth ≈ 1/(πτ)).',
    links: [lk('dsp', 5, 2, 'Poles, zeros, and frequency response')],
    gen: (p, fs, n) => arr(n, i => { let t = i / fs; if (p.period > 0) t %= p.period; return p.a * Math.exp(-t / Math.max(1e-6, p.tau)) * Math.sin(TAU * p.f * t); }),
  },
  alpha: {
    name: 'Alpha rhythm in noise (EEG-like)', group: 'Teaching examples', fs: 250, dur: 10, hasNoise: true,
    params: [num('amp', 'Burst amplitude', 2, 0, 10, { step: 0.05 }), freq('f', 'Rhythm frequency', 10), seedP()],
    explain: 'Ten seconds of 1/f background noise at 250 samples a second, with occasional bursts of a 10 Hz rhythm, like alpha waves in EEG. The bursts are the “clean” signal; the background is the noise. Try a band-pass around 10 Hz, then the envelope.',
    links: [lk('rsn', 8, 2, 'Colored noise: white, pink, and brown'), lk('dsp', 8, 2, 'Noisy spectra: periodogram vs. Welch')],
    gen: (p, fs, n, rand) => {
      const noise = D.coloredNoise(n, 1, rand), clean = new Float64Array(n), T = n / fs;
      let t = 0.3 + 0.7 * rand();
      while (t < T) {
        const len = 0.5 + rand(), f = p.f * (0.97 + 0.06 * rand()), ph = TAU * rand(), i0 = Math.round(t * fs), L = len * fs;
        for (let i = i0; i < Math.min(n, i0 + L); i++) { const u = (i - i0) / L; clean[i] += p.amp * (0.5 - 0.5 * Math.cos(TAU * u)) * Math.sin(TAU * f * i / fs + ph); }
        t += len + 0.6 + 1.6 * rand();
      }
      return { x: clean.map((v, i) => v + noise[i]), clean };
    },
  },
  ecg: {
    name: 'ECG-like trace with mains hum', group: 'Teaching examples', fs: 500, dur: 10, hasNoise: true,
    params: [num('bpm', 'Heart rate', 70, 30, 200, { step: 1, unit: 'bpm' }), sel('mains', 'Mains frequency', '60', [['60', '60 Hz (Americas)'], ['50', '50 Hz (most elsewhere)']]),
      num('hum', 'Hum amplitude', 0.3, 0, 5, { step: 0.01 }), num('wander', 'Baseline wander', 0.4, 0, 5, { step: 0.01 }), num('wn', 'Broadband noise', 0.02, 0, 1, { step: 0.005 }), seedP()],
    explain: 'A synthetic heartbeat (P wave, QRS complex, T wave) in millivolts, plus the usual contaminants: hum from the power line, slow baseline wander from breathing and movement, and a little broadband noise. The heartbeat is the clean signal; everything else is noise.',
    links: [lk('dsp', 12, 1, 'Cleaning EEG')],
    gen: (p, fs, n, rand) => {
      const g = D.gaussian(rand), clean = new Float64Array(n), T = n / fs, RR = 60 / p.bpm;
      const waves = [[-0.2, 0.12, 0.025], [-0.035, -0.12, 0.01], [0, 1.0, 0.012], [0.035, -0.25, 0.012], [0.28, 0.3, 0.045]];
      for (let t = 0.35; t < T + 0.5; t += RR * (1 + 0.06 * (rand() - 0.5))) {
        for (const [off, A, s] of waves) {
          const c = t + off * Math.sqrt(RR), a = Math.max(0, Math.floor((c - 5 * s) * fs)), b = Math.min(n - 1, Math.ceil((c + 5 * s) * fs));
          for (let i = a; i <= b; i++) { const u = (i / fs - c) / s; clean[i] += A * Math.exp(-0.5 * u * u); }
        }
      }
      const fm = +p.mains, ph = TAU * rand();
      const x = arr(n, i => { const t = i / fs; return clean[i] + p.hum * Math.sin(TAU * fm * t + ph) + p.wander * (Math.sin(TAU * 0.25 * t) + 0.6 * Math.sin(TAU * 0.07 * t + 1)) + p.wn * g(); });
      return { x, clean };
    },
  },
  close: {
    name: 'Two close tones (resolution)', group: 'Teaching examples', fs: 8000, dur: 0.25,
    params: [freq('f', 'First tone', 1000), num('df', 'Spacing', 6, 0.1, 500, { step: 0.1, unit: 'Hz', log: true }), num('a2', 'Second tone amplitude', 0.7, 0, 2, { step: 0.01 })],
    explain: 'Two tones a few hertz apart. A spectrum can only separate them if the signal lasts longer than about 1 / spacing seconds: with 0.25 s, the limit is near 4 Hz. Lengthen the duration, or watch how the analysis window widens the peaks.',
    links: [lk('dsp', 7, 1, 'The DFT: bins and leakage')],
    gen: (p, fs, n, rand, note) => {
      note(`Spacing ${fHz(p.df)}; resolving it needs at least about ${fSec(1 / p.df)} of signal (you have ${fSec(n / fs)}).`);
      return arr(n, i => Math.sin(TAU * p.f * i / fs) + p.a2 * Math.sin(TAU * (p.f + p.df) * i / fs));
    },
  },
  nyq: {
    name: 'Tone above Nyquist (aliasing)', group: 'Teaching examples', fs: 1000, dur: 0.05,
    params: [freq('f', 'True tone frequency', 700)],
    explain: 'A tone sampled too slowly. Its samples are exactly the samples of a lower tone, so nothing after sampling can tell them apart. Zoom into the waveform to see the dots trace out the slower wave.',
    links: [lk('dsp', 2, 1, 'Sampling and aliasing')],
    gen: (p, fs, n, rand, note) => {
      const fa = Math.abs(p.f - fs * Math.round(p.f / fs));
      note(p.f > fs / 2 ? `Sampled at ${fHz(fs)}, a ${fHz(p.f)} tone gives the same samples as a ${fHz(fa)} tone (Nyquist is ${fHz(fs / 2)}).` : `${fHz(p.f)} is below Nyquist (${fHz(fs / 2)}), so it is sampled faithfully. Raise it above ${fHz(fs / 2)}.`);
      return arr(n, i => Math.sin(TAU * p.f * i / fs));
    },
  },
};

/* ——— Processing steps (one registry entry per step) ———
   apply(sig, params, env) returns a new { x, clean, fs }. clean (if known) is the noise-free part, processed alongside.
   env.note / env.warn add text under the step; env.resp = { sos | fir, zeroPhase, shift, iir } enables the filter-response view. */
function both(s, fn) {
  const x = fn(s.x);
  let clean = null;
  if (s.clean) clean = s.clean === s.x ? x : fn(s.clean);
  return { ...s, x, clean };
}
function fClamp(f, fs, env, label) {
  const ny = fs / 2;
  if (!(f > 0)) { env.warn(`${label} must be above 0 Hz; using ${fHz(ny * 0.01)}.`); return ny * 0.01; }
  if (f >= ny * 0.995) { env.warn(`${label} must be below the Nyquist frequency of the signal at this point (${fHz(ny)}); using ${fHz(ny * 0.98)}.`); return ny * 0.98; }
  return f;
}
function bandEdges(p, fs, env) {
  let f1 = fClamp(p.f1, fs, env, isBand(p) ? 'The lower edge' : 'The cutoff'), f2 = 0;
  if (isBand(p)) {
    f2 = fClamp(p.f2, fs, env, 'The upper edge');
    if (f2 < f1) { env.warn('The upper edge was below the lower edge, so they were swapped.'); [f1, f2] = [f2, f1]; }
    if (f2 - f1 < f1 * 1e-3) { f2 = Math.min(fs / 2 * 0.98, f1 * 1.05); env.warn('The band edges were too close together; widened slightly.'); }
  }
  return [f1, f2];
}
const describeBand = (p, f1, f2) => isBand(p) ? `${fHz(f1)} to ${fHz(f2)}` : fHz(f1);
const addsNoiseClean = s => s.clean ?? s.x;

const STEPS = {
  gain: {
    name: 'Gain', group: 'Level',
    params: [num('db', 'Gain', 6, -60, 60, { step: 0.5, unit: 'dB' }), chk('inv', 'Invert polarity', false)],
    explain: 'Multiplies every sample by the same number. +6 dB roughly doubles the amplitude and −6 dB halves it. The shape and the spectrum’s pattern stay the same; only the scale moves.',
    apply: (s, p, env) => { const g = Math.pow(10, p.db / 20) * (p.inv ? -1 : 1); env.note(`Multiplying by ${sig3(g)}.`); return both(s, x => x.map(v => v * g)); },
  },
  detrend: {
    name: 'Remove DC / detrend', group: 'Level',
    params: [sel('mode', 'Remove', 'mean', [['mean', 'The mean (DC offset)'], ['linear', 'A straight-line trend']])],
    explain: 'Subtracts the average value, or the best-fitting straight line. A large offset puts a huge spike at 0 Hz in the spectrum and can hide everything else; removing it lets the rest show.',
    links: [],
    apply: (s, p) => both(s, x => D.detrend(x, p.mode === 'linear')),
  },
  normalize: {
    name: 'Normalize', group: 'Level',
    params: [sel('mode', 'Scale so that', 'peak', [['peak', 'The peak is 1'], ['rms', 'The RMS is 1'], ['z', 'Mean 0, standard deviation 1 (z-score)']])],
    explain: 'Rescales the signal to a standard size, which makes signals with different units comparable. It changes the level, not the shape.',
    apply: (s, p, env) => {
      const st = D.stats(s.x);
      if (p.mode === 'z') { const sd = st.std || 1; return both(s, x => x.map(v => (v - st.mean) / sd)); }
      const ref = p.mode === 'peak' ? st.peak : st.rms;
      if (!ref) { env.warn('The signal is all zeros, so there is nothing to scale.'); return s; }
      return both(s, x => x.map(v => v / ref));
    },
  },
  noise: {
    name: 'Add noise', group: 'Level', addsNoise: true,
    params: [sel('color', 'Noise color', 'white', [['white', 'White (flat spectrum)'], ['pink', 'Pink (1/f)'], ['brown', 'Brown (1/f²)']]), num('snr', 'Signal-to-noise ratio', 10, -30, 60, { step: 0.5, unit: 'dB' }), seedP()],
    explain: 'Adds random noise whose power is set relative to the signal’s power at this point: 0 dB means equal power, 20 dB means the noise has 1/100 of the power. Steps after this one are scored by how much of the noise they remove.',
    links: [lk('rsn', 8, 2, 'Colored noise: white, pink, and brown')],
    apply: (s, p, env) => {
      const P = D.power(s.x);
      if (!P) { env.warn('The signal is silent, so the noise level cannot be set relative to it.'); return s; }
      const beta = { white: 0, pink: 1, brown: 2 }[p.color] ?? 0, nz = D.coloredNoise(s.x.length, beta, D.mulberry32(p.seed * 7919 + 13)), sc = Math.sqrt(P / Math.pow(10, p.snr / 10));
      env.note(`Noise standard deviation ${sig3(sc)} (signal RMS ${sig3(Math.sqrt(P))}).`);
      return { ...s, x: s.x.map((v, i) => v + sc * nz[i]), clean: addsNoiseClean(s) };
    },
  },
  butter: {
    name: 'Butterworth filter (IIR)', group: 'Filters', filter: true,
    params: [sel('type', 'Type', 'lp', FILTER_TYPES), freq('f1', 'Cutoff / lower edge', 500, { maxNyq: true }), freq('f2', 'Upper edge', 1500, { maxNyq: true, show: isBand }),
      num('order', 'Order N', 4, 1, 10, { step: 1 }), sel('mode', 'Direction', 'fwd', [['fwd', 'Forward only (causal)'], ['zp', 'Forward and backward (zero-phase)']])],
    explain: 'The flattest possible passband, with a roll-off of 6·N dB per octave beyond the cutoff, where the gain is −3 dB. Designed by the bilinear transform and run as a cascade of biquads. Forward-only filtering delays and distorts edges; zero-phase filtering runs it twice, once backwards, so nothing shifts.',
    links: [lk('dsp', 10, 2, 'Butterworth filters and cascades'), lk('dsp', 10, 1, 'Biquads')],
    apply: (s, p, env) => {
      const [f1, f2] = bandEdges(p, s.fs, env), N = clamp(Math.round(p.order), 1, 10);
      const d = D.butter(N, p.type, f1, f2, s.fs);
      if (d.poles.some(z => Math.hypot(z[0], z[1]) >= 1 - 1e-13)) throw new Error('unstable');
      env.resp = { sos: d.sos, poles: d.poles, zeros: d.zeros, iir: true, zeroPhase: p.mode === 'zp' };
      env.note(`${isBand(p) ? 2 * N : N} poles in ${d.sos.length} biquad section${d.sos.length > 1 ? 's' : ''}, edge${isBand(p) ? 's' : ''} at ${describeBand(p, f1, f2)}. ` +
        (p.mode === 'zp' ? 'Zero-phase: attenuation doubles in dB (−6 dB at the edge), and nothing is delayed.' : 'Forward only: like a real-time filter, it delays the signal by an amount that depends on frequency.'));
      return both(s, x => p.mode === 'zp' ? D.sosfiltfilt(d.sos, x) : D.sosfilt(d.sos, x));
    },
  },
  fir: {
    name: 'Windowed-sinc filter (FIR)', group: 'Filters', filter: true,
    params: [sel('type', 'Type', 'lp', FILTER_TYPES), freq('f1', 'Cutoff / lower edge', 500, { maxNyq: true }), freq('f2', 'Upper edge', 1500, { maxNyq: true, show: isBand }),
      num('taps', 'Number of taps (odd)', 101, 3, 2001, { step: 1, log: true }), sel('win', 'Window', 'hamming', WINDOW_OPTS), num('alpha', 'Tukey taper fraction', 0.5, 0, 1, { step: 0.05, show: p => p.win === 'tukey' }),
      chk('comp', 'Remove the delay (shift back by half the length)', false)],
    explain: 'An ideal filter’s impulse response (a sinc), cut to a finite length and tapered by a window. More taps give a sharper transition; the window trades transition width for how far the stopband drops. It always has linear phase: every frequency is delayed by the same (taps − 1)/2 samples.',
    links: [lk('dsp', 9, 1, 'Window-method lowpass design'), lk('dsp', 9, 2, 'From lowpass to any shape')],
    apply: (s, p, env) => {
      const [f1, f2] = bandEdges(p, s.fs, env);
      let taps = clamp(Math.round(p.taps), 3, 2001); if (taps % 2 === 0) taps++;
      if (taps > s.x.length) { taps = Math.max(3, s.x.length - (s.x.length % 2 ? 0 : 1)); env.warn(`The filter was longer than the signal; shortened to ${taps} taps.`); }
      const hh = D.firDesign(taps, p.type, f1, f2, s.fs, p.win, p.alpha), Dl = (taps - 1) / 2;
      env.resp = { fir: hh, shift: p.comp ? Dl : 0 };
      env.note(`${taps} taps, ${D.WINDOWS[p.win]} window, edge${isBand(p) ? 's' : ''} at ${describeBand(p, f1, f2)}. ` + (p.comp ? 'Delay removed.' : `Delay: ${Dl} samples (${fSec(Dl / s.fs)}).`));
      const run = x => {
        if (!p.comp) return D.firFilter(x, hh);
        const ext = new Float64Array(x.length + Dl); ext.set(x);
        return D.firFilter(ext, hh).slice(Dl);
      };
      return both(s, run);
    },
  },
  notch: {
    name: 'Notch (mains hum)', group: 'Filters', filter: true,
    params: [freq('f0', 'Notch frequency', 60, { maxNyq: true }), num('q', 'Quality factor Q', 30, 0.5, 200, { step: 0.5, log: true }), num('harm', 'Also notch harmonics up to', 1, 1, 10, { step: 1, unit: '×' }),
      sel('mode', 'Direction', 'fwd', [['fwd', 'Forward only (causal)'], ['zp', 'Forward and backward (zero-phase)']])],
    explain: 'A second-order filter that removes a narrow band around one frequency, such as 50 or 60 Hz power-line hum, and leaves the rest almost untouched. Q sets how narrow: the notch is about f₀/Q wide. Higher Q is narrower but rings for longer.',
    links: [lk('dsp', 12, 1, 'Cleaning EEG'), lk('dsp', 5, 2, 'Poles, zeros, and frequency response')],
    apply: (s, p, env) => {
      const f0 = fClamp(p.f0, s.fs, env, 'The notch frequency'), sos = [];
      for (let k = 1; k <= Math.round(p.harm); k++) if (k * f0 < s.fs / 2 * 0.98) sos.push(D.notchSection(k * f0, p.q, s.fs));
      if (sos.length < Math.round(p.harm)) env.note(`Only ${sos.length} harmonic${sos.length > 1 ? 's' : ''} fit below Nyquist.`);
      const r = D.sosRoots(sos);
      env.resp = { sos, poles: r.poles, zeros: r.zeros, iir: true, zeroPhase: p.mode === 'zp' };
      env.note(`Notch${sos.length > 1 ? 'es' : ''} at ${sos.map((_, k) => fHz((k + 1) * f0)).join(', ')}, each about ${fHz(f0 / p.q)} wide.`);
      return both(s, x => p.mode === 'zp' ? D.sosfiltfilt(sos, x) : D.sosfilt(sos, x));
    },
  },
  movavg: {
    name: 'Moving average', group: 'Smoothing', filter: true,
    params: [num('L', 'Length', 11, 2, 5001, { step: 1, log: true, unit: 'samples' }), sel('align', 'Alignment', 'causal', [['causal', 'Causal (past samples only)'], ['centered', 'Centered']])],
    explain: 'Replaces each sample with the average of the last L samples. Simple and effective against noise, but it is a mediocre low-pass filter (its spectrum has ripples, with nulls at multiples of fs/L), and the causal version delays everything by (L − 1)/2 samples.',
    links: [lk('dsp', 4, 2, 'Convolution')],
    apply: (s, p, env) => {
      const L = clamp(Math.round(p.L), 2, Math.max(2, s.x.length));
      env.resp = { fir: new Float64Array(L).fill(1 / L), shift: p.align === 'centered' ? (L - 1) / 2 : 0 };
      env.note(`${L} samples = ${fSec(L / s.fs)}. First null at ${fHz(s.fs / L)}.` + (p.align === 'causal' ? ` Delay ${fSec((L - 1) / 2 / s.fs)}.` : ''));
      return both(s, x => D.movingAverage(x, L, p.align === 'centered'));
    },
  },
  median: {
    name: 'Median filter', group: 'Smoothing',
    params: [num('L', 'Window length (odd)', 5, 3, 101, { step: 1, unit: 'samples' })],
    explain: 'Replaces each sample with the middle value of its neighbourhood. Unlike averaging it is nonlinear: it removes isolated spikes completely while keeping sharp edges sharp. It has no frequency response in the usual sense.',
    apply: (s, p, env) => { let L = clamp(Math.round(p.L), 3, 101); if (L % 2 === 0) L++; env.note(`Window of ${L} samples (${fSec(L / s.fs)}).`); return both(s, x => D.medianFilter(x, L)); },
  },
  resample: {
    name: 'Resample (decimate / upsample)', group: 'Sampling',
    params: [sel('mode', 'Direction', 'down', [['down', 'Down: keep every M-th sample'], ['up', 'Up: insert samples between']]), num('factor', 'Factor', 4, 2, 16, { step: 1, unit: '×' }),
      chk('aa', 'Filter (anti-alias when going down, interpolation when going up)', true)],
    explain: 'Changes the sampling rate by a whole-number factor. Going down, frequencies above the new Nyquist fold back unless a low-pass filter removes them first; turn the filter off and watch the spectrum. Going up, zeros are inserted and a low-pass fills them in; without it, mirror images of the spectrum appear.',
    links: [lk('dsp', 2, 1, 'Sampling and aliasing'), lk('dsp', 2, 2, 'Reconstruction: from samples back to signals')],
    apply: (s, p, env) => {
      const M = clamp(Math.round(p.factor), 2, 16);
      if (p.mode === 'down') {
        const fs2 = s.fs / M;
        let pre = x => x;
        if (p.aa) {
          const d = D.butter(8, 'lp', 0.8 * fs2 / 2, 0, s.fs);
          env.resp = { sos: d.sos, poles: d.poles, zeros: d.zeros, iir: true, zeroPhase: true };
          pre = x => D.sosfiltfilt(d.sos, x);
          env.note(`New rate ${fHz(fs2)}, new Nyquist ${fHz(fs2 / 2)}. A zero-phase low-pass at ${fHz(0.8 * fs2 / 2)} removed what would have folded over.`);
        } else {
          let msg = `New rate ${fHz(fs2)}, new Nyquist ${fHz(fs2 / 2)}. No anti-alias filter: anything above ${fHz(fs2 / 2)} folds back below it.`;
          const pk = D.peakFreq(spectrumOf(s.x, s.fs, 'hann', 1, true));
          if (pk && pk.f > fs2 / 2) msg += ` The strongest input component, ${fHz(pk.f)}, should land at ${fHz(Math.abs(pk.f - fs2 * Math.round(pk.f / fs2)))}.`;
          env.note(msg);
        }
        return { ...both(s, x => { const y = pre(x), out = new Float64Array(Math.ceil(y.length / M)); for (let i = 0; i < out.length; i++) out[i] = y[i * M]; return out; }), fs: fs2 };
      }
      const fs2 = s.fs * M, n2 = Math.min(s.x.length * M, D.MAX_SAMPLES);
      if (n2 < s.x.length * M) env.warn(`The result was cut to ${D.MAX_SAMPLES.toLocaleString()} samples.`);
      let post = x => x;
      if (p.aa) {
        const d = D.butter(8, 'lp', 0.8 * s.fs / 2, 0, fs2);
        env.resp = { sos: d.sos, poles: d.poles, zeros: d.zeros, iir: true, zeroPhase: true };
        post = x => D.sosfiltfilt(d.sos, x).map(v => v * M);
        env.note(`New rate ${fHz(fs2)}. Zeros were inserted, then a low-pass at ${fHz(0.8 * s.fs / 2)} interpolated between the original samples.`);
      } else env.note(`New rate ${fHz(fs2)}. Zeros were inserted with no interpolation filter, so copies of the spectrum appear mirrored around multiples of ${fHz(s.fs)}.`);
      return { ...both(s, x => { const y = new Float64Array(n2); for (let i = 0; i * M < n2; i++) y[i * M] = x[i]; return post(y); }), fs: fs2 };
    },
  },
  quantize: {
    name: 'Quantize to N bits', group: 'Sampling', addsNoise: true,
    params: [num('bits', 'Bits', 6, 2, 24, { step: 1 }), sel('range', 'Full scale', 'unit', [['unit', '±1'], ['peak', '± the signal’s peak']]), chk('dither', 'Add dither (±1 step, triangular)', false), seedP()],
    explain: 'Rounds every sample to one of 2^N evenly spaced levels, as an analog-to-digital converter does. The rounding error acts like added noise: each extra bit lowers it by about 6 dB. Dither adds a little noise first, which turns the error’s harmonic spikes into a smooth floor.',
    links: [lk('dsp', 3, 1, 'Bit depth and SNR'), lk('dsp', 3, 2, 'Dither and noise shaping')],
    apply: (s, p, env) => {
      const N = clamp(Math.round(p.bits), 2, 24), FS = p.range === 'unit' ? 1 : (D.stats(s.x).peak || 1), q = 2 * FS / Math.pow(2, N), rand = D.mulberry32(p.seed * 31 + 7);
      let clipped = 0;
      const x = s.x.map(v => {
        const d = p.dither ? (rand() - rand()) * q : 0;
        let y = Math.round((v + d) / q) * q;
        if (y > FS - q) { y = FS - q; if (v > FS - q / 2) clipped++; } else if (y < -FS) { y = -FS; clipped++; }
        return y;
      });
      env.note(`${Math.pow(2, N).toLocaleString()} levels, step ${sig3(q)}. A full-scale sine would get an SNR of about 6.02·N + 1.76 = ${(6.02 * N + 1.76).toFixed(1)} dB.` + (clipped ? ` ${clipped.toLocaleString()} samples were outside the range and clipped.` : ''));
      return { ...s, x, clean: addsNoiseClean(s) };
    },
  },
  clip: {
    name: 'Clip (saturate)', group: 'Nonlinear',
    params: [num('level', 'Clip level (fraction of the peak)', 0.5, 0.01, 1, { step: 0.01 }), sel('mode', 'Shape', 'hard', [['hard', 'Hard (flat top)'], ['soft', 'Soft (tanh)']])],
    explain: 'Limits the signal to a ceiling, as an overdriven amplifier does. Flattened peaks create new harmonics that weren’t in the input: look for extra lines in the spectrum of a clipped sine.',
    apply: (s, p, env) => {
      const T = p.level * (D.stats(s.x).peak || 1);
      if (!T) return s;
      let c = 0; for (const v of s.x) if (Math.abs(v) > T) c++;
      env.note(`Ceiling ${sig3(T)}; ${(100 * c / s.x.length).toFixed(1)}% of samples were above it.`);
      return both(s, x => p.mode === 'soft' ? x.map(v => T * Math.tanh(v / T)) : x.map(v => clamp(v, -T, T)));
    },
  },
  rectify: {
    name: 'Rectify', group: 'Nonlinear',
    params: [sel('mode', 'Type', 'full', [['full', 'Full-wave (absolute value)'], ['half', 'Half-wave (negative parts set to 0)']])],
    explain: 'Folds or cuts off the negative half. A rectified sine has a DC level and harmonics at twice the original frequency. Rectifying, then low-pass filtering, is the oldest way to track an envelope.',
    apply: (s, p) => both(s, x => p.mode === 'full' ? x.map(Math.abs) : x.map(v => Math.max(0, v))),
  },
  envelope: {
    name: 'Envelope (Hilbert)', group: 'Nonlinear',
    params: [],
    explain: 'The smooth outline of an oscillation: the magnitude of the analytic signal, computed with the Hilbert transform via the FFT. It works best on narrow-band signals, so band-pass filter first.',
    apply: (s) => both(s, D.envelope),
  },
  diff: {
    name: 'Differentiate', group: 'Calculus and windows', filter: true,
    params: [],
    explain: 'The slope from one sample to the next, times the sampling rate (so the units are per second). Its gain grows with frequency, so it emphasises fast changes and noise; a sine of frequency f gets scaled by about 2πf.',
    apply: (s) => {
      const fs = s.fs;
      return { ...both(s, x => { const y = new Float64Array(x.length); for (let i = 1; i < x.length; i++) y[i] = (x[i] - x[i - 1]) * fs; if (x.length > 1) y[0] = y[1]; return y; }) };
    },
    resp: fs => ({ fir: Float64Array.from([fs, -fs]) }),
  },
  integrate: {
    name: 'Integrate (cumulative sum)', group: 'Calculus and windows', filter: true,
    params: [chk('demean', 'Remove the mean first', true)],
    explain: 'The running total, divided by the sampling rate. Its gain falls with frequency, so it smooths; but any constant offset grows into a ramp. Integrating white noise gives brown noise, a random walk.',
    links: [lk('rsn', 8, 2, 'Colored noise: white, pink, and brown')],
    apply: (s, p) => {
      const fs = s.fs;
      return both(s, x => { const m = p.demean ? D.stats(x).mean : 0, y = new Float64Array(x.length); let acc = 0; for (let i = 0; i < x.length; i++) { acc += (x[i] - m) / fs; y[i] = acc; } return y; });
    },
    resp: fs => ({ sos: [[1 / fs, 0, 0, 1, -1, 0]], poles: [[1, 0]], zeros: [[0, 0]], iir: true }),
  },
  window: {
    name: 'Window (taper)', group: 'Calculus and windows',
    params: [sel('type', 'Window', 'hann', WINDOW_OPTS.filter(([k]) => k !== 'rect')), num('alpha', 'Tukey taper fraction', 0.25, 0, 1, { step: 0.05, show: p => p.type === 'tukey' })],
    explain: 'Multiplies the whole signal by a smooth bump that falls to zero at the ends. The abrupt start and stop of a recording spread energy across the spectrum (leakage); tapering reduces that, at the cost of slightly wider peaks.',
    links: [lk('dsp', 8, 1, 'Windows and leakage')],
    apply: (s, p) => { const w = D.windowFn(p.type, s.x.length, p.alpha); return both(s, x => x.map((v, i) => v * w[i])); },
  },
};
const STEP_GROUPS = ['Level', 'Filters', 'Smoothing', 'Sampling', 'Nonlinear', 'Calculus and windows'];
const makeStep = (id, p = {}, on = true) => ({ uid: newUid(), id, on, p: { ...defaults(STEPS[id].params), ...p } });

/* ——— Views ——— */
const VIEWS = {
  wave: { name: 'Waveform', explain: 'The signal against time. Drag to pan; click the plot and scroll, or use + and − and the arrow keys, to zoom. Zoom in far enough and each sample appears as a dot.', links: [], opts: [] },
  spec: {
    name: 'Spectrum (FFT)', explain: 'How much of each frequency the whole signal contains, in decibels (0 dB is an amplitude of 1). The window controls leakage: without one, a strong tone’s skirts can hide weak ones. Zero-padding draws a smoother curve but does not add resolution.',
    links: [lk('dsp', 7, 1, 'The DFT: bins and leakage'), lk('dsp', 8, 1, 'Windows and leakage')],
    opts: [sel('win', 'Window', 'hann', WINDOW_OPTS.filter(([k]) => k !== 'tukey')), sel('pad', 'Zero-padding', '1', [['1', 'None'], ['2', '2×'], ['4', '4×'], ['8', '8×']]),
      chk('log', 'Log frequency axis', false), sel('range', 'Range', '100', [['60', '60 dB'], ['80', '80 dB'], ['100', '100 dB'], ['120', '120 dB'], ['160', '160 dB']])],
  },
  sgram: {
    name: 'Spectrogram', explain: 'Spectra of short overlapping slices, side by side: time runs left to right and frequency upwards. Color runs from the page background (weak) through orange to the text color (strongest). Long windows resolve frequency finely but blur timing; short windows do the opposite.',
    links: [lk('dsp', 11, 1, 'The short-time Fourier transform')],
    opts: [sel('L', 'Window length', '256', [16, 32, 64, 128, 256, 512, 1024, 2048, 4096].map(v => [String(v), `${v} samples`])),
      sel('ov', 'Overlap', '0.75', [['0', 'None'], ['0.5', '50%'], ['0.75', '75%'], ['0.9', '90%']]), sel('range', 'Range', '70', [['40', '40 dB'], ['60', '60 dB'], ['70', '70 dB'], ['90', '90 dB'], ['120', '120 dB']])],
  },
  psd: {
    name: 'Power spectral density (Welch)', explain: 'Splits the signal into half-overlapping segments, takes a windowed spectrum of each, and averages their power. Averaging tames the randomness of a single noisy spectrum; shorter segments mean more averaging but coarser frequency detail. Units are power per hertz.',
    links: [lk('dsp', 8, 2, 'Noisy spectra: periodogram vs. Welch'), lk('rsn', 8, 1, 'The Wiener–Khinchin theorem')],
    opts: [sel('L', 'Segment length', '1024', [64, 128, 256, 512, 1024, 2048, 4096, 8192].map(v => [String(v), `${v} samples`])), chk('log', 'Log frequency axis', false)],
  },
  acf: {
    name: 'Autocorrelation', explain: 'How similar the signal is to a delayed copy of itself, for each delay (lag), scaled so lag 0 is 1. A rhythm shows up as peaks at multiples of its period; white noise drops to zero right away.',
    links: [lk('rsn', 7, 1, 'Autocorrelation')],
    opts: [num('lag', 'Longest lag', 0.05, 0.001, 60, { log: true, unit: 's' })],
  },
  hist: {
    name: 'Histogram', explain: 'How often each value occurs, scaled as a probability density. The dashed curve is a Gaussian with the same mean and standard deviation, for comparison: noise usually fits it; a sine piles up at its extremes.',
    links: [lk('rsn', 2, 1, 'Distributions: PMF, PDF, and CDF')],
    opts: [num('bins', 'Bins', 60, 5, 300, { step: 1, log: true })],
  },
  resp: {
    name: 'Filter response', explain: 'What a filter step does to each frequency: the gain in dB (−3 dB marks the usual cutoff) and the phase shift. For recursive (IIR) filters, the pole–zero plot shows where the poles (×) and zeros (○) sit relative to the unit circle; poles near the circle make sharp peaks, zeros on it make nulls.',
    links: [lk('dsp', 5, 2, 'Poles, zeros, and frequency response')],
    opts: [chk('log', 'Log frequency axis', false)],
  },
};
const VIEW_IDS = Object.keys(VIEWS);

/* ——— Guided experiments ——— */
const EXPERIMENTS = [
  { id: 'aliasing', title: 'See aliasing', blurb: 'Throw away samples without filtering first, and a high tone becomes a low one.', link: lk('dsp', 2, 1, 'Sampling and aliasing'),
    look: 'The source has tones at 400 Hz and 2600 Hz, sampled at 8000 Hz. Keeping every 4th sample leaves 2000 samples a second, so nothing above 1000 Hz can be represented. With no anti-alias filter, the 2600 Hz tone reappears at |2600 − 2000| = 600 Hz: a new line in the “after” spectrum that was never in the sound. Tick the filter in the Resample step and it disappears.',
    setup: { src: { id: 'sines', p: { list: '400:1, 2600:0.8' }, fs: 8000, dur: 0.5 }, chain: [['resample', { mode: 'down', factor: 4, aa: false }]], views: ['spec', 'wave'], tview: [0, 0.02] } },
  { id: 'mains', title: 'Filter out line noise', blurb: 'Clean a heartbeat buried under 60 Hz hum and a wandering baseline.', link: lk('dsp', 12, 1, 'Cleaning EEG'),
    look: 'The heartbeat sits on a slowly wandering baseline and is fuzzy with 60 Hz hum. The high-pass at 0.5 Hz flattens the baseline; the notch removes a narrow slice around 60 Hz and leaves the heartbeat’s shape alone. Compare the tall 60 Hz line in the spectrum before and after. Switch the notch to 50 Hz to see it miss.',
    setup: { src: { id: 'ecg' }, chain: [['butter', { type: 'hp', f1: 0.5, order: 2, mode: 'zp' }], ['notch', { f0: 60, q: 30 }]], views: ['wave', 'spec'], tview: [0, 3] } },
  { id: 'windows', title: 'Why windows matter for spectra', blurb: 'A weak tone next to a strong one disappears without a window.', link: lk('dsp', 8, 1, 'Windows and leakage'),
    look: 'Two tones: a strong one at 1003 Hz and one 50 dB weaker at 1240 Hz. This spectrum view uses no analysis window, so “before” shows raw leakage: the strong tone’s skirts bury the weak one. The chain applies a Blackman window, and in “after” the weak tone stands clear. Try Hann, or change the view’s own window setting.',
    setup: { src: { id: 'sines', p: { list: '1003:1, 1240:0.003' }, fs: 8000, dur: 0.1 }, chain: [['window', { type: 'blackman' }]], views: ['spec', 'wave'], vo: { spec: { win: 'rect', pad: '4', range: '120' } } } },
  { id: 'rhythm', title: 'Find a rhythm in noise', blurb: 'Pull 10 Hz bursts out of 1/f background noise, as in EEG.', link: lk('rsn', 8, 2, 'Colored noise: white, pink, and brown'),
    look: 'Ten seconds of 1/f noise with occasional 10 Hz bursts. In the raw trace they are hard to spot; the Welch PSD shows them as a bump at 10 Hz above the straight 1/f slope (pick “Before only” to see it without the filtered curve on top). The band-pass from 8 to 12 Hz pulls them out. Turn on the Envelope step to see when each burst happens, and watch the SNR rise.',
    setup: { src: { id: 'alpha' }, chain: [['butter', { type: 'bp', f1: 8, f2: 12, order: 3, mode: 'zp' }], ['envelope', {}, false]], views: ['wave', 'psd'], vo: { psd: { L: '512', log: true } } } },
  { id: 'smoothing', title: 'Smoothing vs. delay', blurb: 'A moving average cleans up noise but shifts every edge late.', link: lk('dsp', 4, 2, 'Convolution'),
    look: 'A noisy square wave. The 51-sample moving average (about 0.1 s) smooths the noise, but because it only looks backwards every edge arrives about 50 ms late. Turn the moving average off and the zero-phase low-pass on: it filters forwards and then backwards, so the edges stay put (though it needs the whole recording, so it can’t run live). Setting the average to “centered” has the same effect.',
    setup: { src: { id: 'square', p: { f: 1 }, fs: 500, dur: 3, nz: { type: 'white', snr: 6 } }, chain: [['movavg', { L: 51 }], ['butter', { type: 'lp', f1: 8, order: 4, mode: 'zp' }, false]], views: ['wave', 'spec'], tview: [0.3, 0.8] } },
  { id: 'bits', title: 'See and hear bit depth', blurb: 'Fewer bits, more rounding error: about 6 dB of SNR per bit.', link: lk('dsp', 3, 1, 'Bit depth and SNR'),
    look: 'Each sample is rounded to one of 2^N levels. With 4 bits the samples snap to just 16 levels (zoom in on a peak) and the spectrum grows a floor of distortion; the SNR in the measurements comes out near 6.02·N + 1.76 dB. Raise the bits and watch the floor drop. Turn on dither to trade the harmonic spikes for a flat hiss, and listen to both.',
    setup: { src: { id: 'sine', p: { f: 440, a: 0.99 }, fs: 8000, dur: 1 }, chain: [['quantize', { bits: 4 }]], views: ['wave', 'spec'], tview: [0, 0.01] } },
];

/* ——— State ——— */
const VO_DEFAULTS = Object.fromEntries(VIEW_IDS.map(v => [v, defaults(VIEWS[v].opts)]));
const state = {
  src: null, chain: [], views: ['wave', 'spec'], cmp: 'overlay',
  vo: structuredClone(VO_DEFAULTS), respStep: null, tview: null, speed: '1',
};
const genSrc = (id, o = {}) => {
  const g = SOURCES[id];
  return { kind: 'gen', id, p: { ...defaults(g.params), ...(o.p || {}) }, fs: o.fs ?? g.fs, dur: o.dur ?? g.dur, nz: { type: 'none', snr: 10, seed: 1, ...(o.nz || {}) } };
};
let loaded = null;   // { x, fs, name, kind: 'file' | 'mic', table? }
let srcCache = { key: null, val: null };
let R = null;        // latest results

function applySetup(su) {
  state.src = genSrc(su.src.id, su.src);
  state.chain = (su.chain || []).map(([id, p, on]) => makeStep(id, p, on !== false));
  state.views = su.views ? [...su.views] : ['wave', 'spec'];
  state.cmp = su.cmp || 'overlay';
  state.vo = structuredClone(VO_DEFAULTS);
  for (const [k, v] of Object.entries(su.vo || {})) Object.assign(state.vo[k], v);
  state.tview = su.tview ? [...su.tview] : null;
  state.respStep = null;
}

/* ——— Shareable link (URL hash) ——— */
const b64e = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64d = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
function encodeState() {
  const o = { v: 1, src: state.src.kind === 'gen' ? state.src : { kind: state.src.kind }, chain: state.chain.map(s => ({ id: s.id, on: s.on, p: s.p })), views: state.views, cmp: state.cmp, vo: state.vo };
  if (state.tview) o.tview = state.tview.map(v => +v.toPrecision(6));
  return b64e(JSON.stringify(o));
}
function decodeState(str) {
  const o = JSON.parse(b64d(str));
  let note = '';
  if (o.src && o.src.kind === 'gen' && SOURCES[o.src.id]) {
    const g = genSrc(o.src.id, o.src); g.p = { ...defaults(SOURCES[o.src.id].params), ...o.src.p };
    g.fs = clamp(+g.fs || SOURCES[o.src.id].fs, 1, 192000); g.dur = clamp(+g.dur || 1, 0.001, 600); state.src = g;
  } else { state.src = genSrc('sine'); note = 'That link was made with an uploaded or recorded signal, which links can’t carry. Showing a sine instead; load your own file to use the same processing.'; }
  state.chain = (o.chain || []).filter(s => STEPS[s.id]).map(s => makeStep(s.id, s.p, s.on !== false));
  state.views = (o.views || []).filter(v => VIEWS[v]).slice(0, 2); while (state.views.length < 2) state.views.push(['wave', 'spec'][state.views.length]);
  state.cmp = ['overlay', 'side', 'before', 'after'].includes(o.cmp) ? o.cmp : 'overlay';
  state.vo = structuredClone(VO_DEFAULTS); for (const k of VIEW_IDS) if (o.vo && o.vo[k]) Object.assign(state.vo[k], o.vo[k]);
  state.tview = Array.isArray(o.tview) && o.tview.length === 2 ? o.tview.map(Number) : null;
  return note;
}
let hashTimer = 0, lastHash = '';
function saveHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => { lastHash = '#s=' + encodeState(); history.replaceState(null, '', lastHash); }, 400);
}
function shareURL() { return location.href.split('#')[0] + '#s=' + encodeState(); }

/* ——— Source building ——— */
function buildSource() {
  const s = state.src;
  if (s.kind !== 'gen') {
    if (!loaded) return null;
    const key = 'loaded:' + loaded.stamp;
    if (srcCache.key !== key) srcCache = { key, val: { x: loaded.x, clean: null, fs: loaded.fs, name: loaded.name, notes: loaded.notes || [] } };
    return srcCache.val;
  }
  const key = JSON.stringify(s);
  if (srcCache.key === key) return srcCache.val;
  const g = SOURCES[s.id], notes = [], note = t => notes.push(t);
  const fs = clamp(+s.fs || g.fs, 1, 192000), dur = clamp(+s.dur || g.dur, 0.001, 600);
  let n = Math.max(16, Math.round(fs * dur));
  if (n > D.MAX_SAMPLES) { n = D.MAX_SAMPLES; note(`Capped at ${D.MAX_SAMPLES.toLocaleString()} samples (${fSec(n / fs)} at this rate) to keep things responsive.`); }
  const rand = D.mulberry32((s.p.seed ?? 1) * 104729 + 1);
  let out = g.gen(s.p, fs, n, rand, note), x, clean;
  if (out instanceof Float64Array) { x = out; clean = g.noise ? null : out; } else { x = out.x; clean = out.clean; }
  if (!g.noise && s.nz.type !== 'none') {
    const beta = { white: 0, pink: 1, brown: 2 }[s.nz.type], P = D.power(clean);
    if (P > 0) {
      const nz = D.coloredNoise(n, beta, D.mulberry32(s.nz.seed * 7717 + 3)), sc = Math.sqrt(P / Math.pow(10, s.nz.snr / 10));
      x = x.map((v, i) => v + sc * nz[i]);
    } else note('The signal is silent, so the added noise has no level to be relative to.');
  }
  srcCache = { key, val: { x, clean, fs, name: g.name, notes } };
  return srcCache.val;
}

/* ——— Running the chain ——— */
function finite(x) { for (let i = 0; i < x.length; i++) if (!Number.isFinite(x[i])) return false; return true; }
function compute() {
  const src = buildSource();
  if (!src) { R = null; return; }
  let s = { x: src.x, clean: src.clean, fs: src.fs };
  const infos = [], srcSnr = D.snrDb(s.x, s.clean);
  let ref = { snr: srcSnr, where: 'the source' };
  state.chain.forEach((st, i) => {
    const def = STEPS[st.id], info = { uid: st.uid, notes: [], warns: [], fsIn: s.fs, resp: null, on: st.on };
    infos.push(info);
    if (!st.on) return;
    const env = { note: t => info.notes.push(t), warn: t => info.warns.push(t), resp: null };
    try {
      const out = def.apply(s, st.p, env);
      if (!finite(out.x)) throw new Error('unstable');
      if (out.x.length < 2) throw new Error('the result is too short');
      s = out;
      info.resp = env.resp || (def.resp ? def.resp(info.fsIn) : null);
    } catch (e) {
      info.warns.push(e.message === 'unstable' ? 'This step produced invalid numbers (the filter is numerically unstable at these settings), so it was skipped. Try a lower order, or a cutoff further from 0 Hz and from Nyquist.' : `This step could not run (${e.message}) and was skipped.`);
    }
    info.fsOut = s.fs;
    info.snr = D.snrDb(s.x, s.clean);
    if (def.addsNoise && !info.warns.length) ref = { snr: info.snr, where: `step ${i + 1}, ${def.name}`, last: i };
  });
  R = { src, before: { x: src.x, fs: src.fs, clean: src.clean }, after: s, infos, srcSnr, outSnr: D.snrDb(s.x, s.clean), ref };
}

/* ——— Cached spectra ——— */
const specCache = new WeakMap();
function cached(x, key, fn) {
  let m = specCache.get(x); if (!m) { m = new Map(); specCache.set(x, m); }
  if (!m.has(key)) m.set(key, fn());
  return m.get(key);
}
function spectrumOf(x, fs, win, pad, demean = false) { return cached(x, `spec|${fs}|${win}|${pad}|${demean}`, () => D.amplitudeSpectrum(x, fs, win, pad, demean)); }

/* ——— Controls ——— */
let ctlId = 0;
function control(spec, get, set, onMaxRegister) {
  const id = 'pg-c' + (++ctlId);
  const wrap = h('div', { class: `pg-param pg-${spec.type}`, 'data-k': spec.k });
  if (spec.type === 'num') {
    let mx = spec.max;
    const step = spec.step ?? 'any', log = !!spec.log;
    const toS = v => log ? 1000 * Math.log(clamp(v, spec.min, mx) / spec.min) / Math.log(mx / spec.min) : v;
    const fromS = s => log ? spec.min * Math.pow(mx / spec.min, s / 1000) : +s;
    const tidy = v => { if (typeof step === 'number') v = Math.round(v / step) * step; else v = +v.toPrecision(3); return +v.toPrecision(10); };
    const numEl = h('input', { type: 'number', id, min: spec.min, max: mx, step, inputmode: 'decimal' });
    const range = h('input', { type: 'range', min: log ? 0 : spec.min, max: log ? 1000 : mx, step: log ? 1 : step, 'aria-label': spec.label + ' slider', tabindex: -1 });
    const sync = () => { const v = get(); numEl.value = v; range.value = toS(v); };
    range.addEventListener('input', () => { const v = clamp(tidy(fromS(+range.value)), spec.min, mx); numEl.value = v; set(v); });
    numEl.addEventListener('input', () => { const v = parseFloat(numEl.value); if (Number.isFinite(v) && v >= spec.min && v <= mx) { range.value = toS(v); set(v); } });
    numEl.addEventListener('change', () => { let v = parseFloat(numEl.value); if (!Number.isFinite(v)) v = get(); v = clamp(v, spec.min, mx); numEl.value = v; range.value = toS(v); set(v); });
    wrap.append(h('label', { for: id, text: spec.label }), h('span', { class: 'pg-numbox' }, numEl, spec.unit ? h('span', { class: 'pg-unit', text: spec.unit }) : null), range);
    sync();
    if (spec.maxNyq && onMaxRegister) onMaxRegister(m => { if (!(m > spec.min) || Math.abs(m - mx) < 1e-9) return; mx = m; numEl.max = +m.toPrecision(6); if (!log) range.max = m; range.value = toS(get()); });
  } else if (spec.type === 'select') {
    const s = h('select', { id }, spec.opts.map(([v, t]) => h('option', { value: v, text: t })));
    s.value = String(get());
    s.addEventListener('change', () => set(s.value));
    wrap.append(h('label', { for: id, text: spec.label }), s);
  } else if (spec.type === 'check') {
    const c = h('input', { type: 'checkbox', id }); c.checked = !!get();
    c.addEventListener('change', () => set(c.checked));
    wrap.append(h('label', { class: 'pg-check', for: id }, c, ' ', spec.label));
  } else if (spec.type === 'text') {
    const t = h('input', { type: 'text', id, value: get(), spellcheck: 'false', autocomplete: 'off', 'aria-describedby': spec.hint ? id + '-h' : null });
    let tm = 0; t.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => set(t.value), 350); });
    t.addEventListener('change', () => { clearTimeout(tm); set(t.value); });
    wrap.append(h('label', { for: id, text: spec.label }), t, spec.hint ? h('small', { id: id + '-h', class: 'pg-hint', text: spec.hint }) : null);
  }
  return wrap;
}
function paramGrid(specs, obj, onChange, onMaxRegister) {
  const grid = h('div', { class: 'pg-params' });
  const vis = () => { for (const s of specs) if (s.show) { const el = grid.querySelector(`[data-k="${s.k}"]`); if (el) el.hidden = !s.show(obj); } };
  for (const s of specs) grid.append(control(s, () => obj[s.k], v => { obj[s.k] = v; vis(); onChange(s.k); }, onMaxRegister));
  vis();
  return grid;
}
function explainEl(text, links = [], cls = 'pg-explain') {
  const p = h('p', { class: cls }, text);
  if (links && links.length) p.append(' ', h('span', { class: 'pg-also' }, 'See ', links.flatMap((l, i) => [i ? (i === links.length - 1 ? ' and ' : ', ') : '', h('a', { href: l.href, text: l.text })]), '.'));
  return p;
}
function seg(label, options, get, set) {
  const g = h('div', { class: 'pg-seg', role: 'group', 'aria-label': label });
  for (const [v, t] of options) {
    const b = h('button', { type: 'button', 'aria-pressed': String(get() === v), text: t });
    b.addEventListener('click', () => { set(v); for (const c of g.children) c.setAttribute('aria-pressed', String(c === b)); });
    g.append(b);
  }
  return g;
}

/* ——— Status ——— */
const statusEl = () => $('#pg-status');
function status(msg, kind = '') { const s = statusEl(); if (!s) return; s.textContent = msg; s.dataset.kind = kind; }

/* ——— Scheduling ——— */
let need = { compute: false, chain: false, views: false, source: false }, rafId = 0;
function schedule(what) {
  for (const w of [].concat(what)) need[w] = true;
  if (!rafId) { rafId = requestAnimationFrame(flush); fallbackId = setTimeout(flush, 150); }
}
let fallbackId = 0;
function flush() {
  if (!rafId) return;
  cancelAnimationFrame(rafId); clearTimeout(fallbackId); rafId = 0;
  const n = need; need = { compute: false, chain: false, views: false, source: false };
  if (n.source) renderSourcePanel();
  if (n.chain) renderChain();
  if (n.compute) {
    try { compute(); } catch (e) { console.error(e); status('Something went wrong while processing: ' + e.message, 'bad'); }
    updateChainInfo(); renderRespChoices(); renderMeasurements(); updateSourceNotes(); renderListenNotes();
    n.views = true;
  }
  if (n.views) drawAllViews();
}
const changed = (...w) => { schedule(['compute', ...w]); saveHash(); };

/* ——— Source panel ——— */
let srcTab = 'gen';
function renderSourcePanel() {
  const box = $('#pg-src-body'); box.replaceChildren();
  const tabs = seg('Source type', [['gen', 'Generate'], ['file', 'Upload a file'], ['mic', 'Record']], () => srcTab, v => { srcTab = v; renderSourcePanel(); });
  tabs.classList.add('pg-tabs');
  box.append(tabs);
  if (srcTab === 'gen') box.append(genPane());
  else if (srcTab === 'file') box.append(filePane());
  else box.append(micPane());
  box.append(h('p', { class: 'pg-src-now', id: 'pg-src-now' }), h('p', { class: 'pg-src-notes', id: 'pg-src-notes' }));
  updateSourceNotes();
}
function genPane() {
  const pane = h('div', { class: 'pg-pane' });
  if (state.src.kind !== 'gen') { pane.append(h('p', { class: 'pg-explain', text: 'Choose a generator to switch back from your file or recording.' })); }
  const cur = state.src.kind === 'gen' ? state.src : genSrc('sine');
  const g = SOURCES[cur.id];
  const selEl = h('select', { id: 'pg-gen' }, [...new Set(Object.values(SOURCES).map(s => s.group))].map(grp => h('optgroup', { label: grp }, Object.entries(SOURCES).filter(([, s]) => s.group === grp).map(([k, s]) => h('option', { value: k, text: s.name })))));
  selEl.value = cur.id;
  selEl.addEventListener('change', () => { state.src = genSrc(selEl.value); state.tview = null; renderSourcePanel(); changed(); });
  pane.append(h('div', { class: 'pg-param pg-select pg-wide' }, h('label', { for: 'pg-gen', text: 'Signal' }), selEl));
  pane.append(explainEl(g.explain, g.links));
  const activate = () => { if (state.src !== cur) { state.src = cur; } };
  pane.append(paramGrid(g.params, cur.p, () => { activate(); changed(); }));
  const timing = { fs: cur.fs, dur: cur.dur };
  pane.append(h('h3', { class: 'pg-sub', text: 'Sampling' }), paramGrid([
    num('fs', 'Sampling rate', cur.fs, 10, 192000, { step: 1, unit: 'Hz', log: true }),
    num('dur', 'Duration', cur.dur, 0.01, 120, { step: 0.01, unit: 's', log: true }),
  ], timing, () => { cur.fs = timing.fs; cur.dur = timing.dur; activate(); state.tview = null; changed(); }));
  if (!g.noise) {
    pane.append(h('h3', { class: 'pg-sub', text: 'Added noise' }), paramGrid([
      sel('type', 'Noise', 'none', [['none', 'None'], ['white', 'White'], ['pink', 'Pink (1/f)'], ['brown', 'Brown (1/f²)']]),
      num('snr', 'Signal-to-noise ratio', 10, -30, 60, { step: 0.5, unit: 'dB', show: p => p.type !== 'none' }),
      num('seed', 'Random seed', 1, 1, 9999, { step: 1, show: p => p.type !== 'none' }),
    ], cur.nz, () => { activate(); changed(); }));
    pane.append(h('p', { class: 'pg-note', text: g.hasNoise ? 'This example already contains noise; anything added here comes on top. Because the clean part is known, the measurements can report the SNR.' : 'Because the clean signal is known, the measurements can report the signal-to-noise ratio and how much each step improves it.' }));
  }
  if (state.src.kind !== 'gen') { const b = h('button', { type: 'button', class: 'primary', text: 'Use this generator' }); b.addEventListener('click', () => { activate(); state.tview = null; renderSourcePanel(); changed(); }); pane.append(h('div', { class: 'btn-row' }, b)); }
  return pane;
}

/* Files: WAV parsed directly (keeps the true sampling rate); other audio via Web Audio; CSV/TXT as columns. */
function parseWav(ab) {
  const v = new DataView(ab), str = (o, n) => String.fromCharCode(...new Uint8Array(ab, o, n));
  if (ab.byteLength < 44 || str(0, 4) !== 'RIFF' || str(8, 4) !== 'WAVE') return null;
  let p = 12, fmt = null;
  while (p + 8 <= ab.byteLength) {
    const id = str(p, 4), sz = v.getUint32(p + 4, true);
    if (id === 'fmt ') {
      let format = v.getUint16(p + 8, true);
      if (format === 0xFFFE && sz >= 26) format = v.getUint16(p + 32, true);
      fmt = { format, ch: v.getUint16(p + 10, true), fs: v.getUint32(p + 12, true), bits: v.getUint16(p + 22, true) };
    } else if (id === 'data' && fmt) {
      const { format, ch, bits } = fmt, bps = bits / 8, avail = Math.min(sz, ab.byteLength - p - 8), frames = Math.floor(avail / (bps * ch));
      if (!((format === 1 && [8, 16, 24, 32].includes(bits)) || (format === 3 && [32, 64].includes(bits)))) return { error: `This WAV uses an encoding this tool can’t read (format ${format}, ${bits}-bit).` };
      const x = new Float64Array(frames), o = p + 8;
      for (let i = 0; i < frames; i++) {
        let s = 0;
        for (let c = 0; c < ch; c++) {
          const q = o + (i * ch + c) * bps;
          let val;
          if (format === 3) val = bits === 32 ? v.getFloat32(q, true) : v.getFloat64(q, true);
          else if (bits === 8) val = (v.getUint8(q) - 128) / 128;
          else if (bits === 16) val = v.getInt16(q, true) / 32768;
          else if (bits === 24) { let b = v.getUint8(q) | (v.getUint8(q + 1) << 8) | (v.getInt8(q + 2) << 16); val = b / 8388608; }
          else val = v.getInt32(q, true) / 2147483648;
          s += val;
        }
        x[i] = s / ch;
      }
      return { x, fs: fmt.fs, channels: ch };
    }
    p += 8 + sz + (sz & 1);
  }
  return { error: 'This WAV file has no audio data that could be found.' };
}
function parseTable(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#') && !l.startsWith('%'));
  if (!lines.length) throw new Error('The file is empty.');
  const sample = lines.slice(0, 20);
  let delim = null;
  for (const d of [',', '\t', ';']) { const c = sample.map(l => l.split(d).length); if (c[0] > 1 && c.every(v => v === c[0])) { delim = d; break; } }
  const split = l => (delim ? l.split(delim) : l.split(/\s+/)).map(c => c.trim().replace(/^"(.*)"$/, '$1'));
  const rows = lines.map(split), ncol = Math.max(...rows.slice(0, 50).map(r => r.length));
  const header = rows[0].some(c => c !== '' && !Number.isFinite(+c));
  return { rows, ncol, header };
}
function tableColumn(t, col, header) {
  const rows = header ? t.rows.slice(1) : t.rows, x = new Float64Array(Math.min(rows.length, D.MAX_SAMPLES));
  let bad = 0, last = 0, good = 0;
  for (let i = 0; i < x.length; i++) { const v = parseFloat(rows[i][col]); if (Number.isFinite(v)) { x[i] = last = v; good++; } else { x[i] = last; bad++; } }
  return { x, bad, good, truncated: rows.length > D.MAX_SAMPLES };
}
function guessTime(t, header) {
  const names = header ? t.rows[0] : [];
  for (let c = 0; c < t.ncol; c++) {
    const named = /^(t|time|times|sec|secs|seconds|time_s|time \(s\)|timestamp)$/i.test((names[c] || '').trim());
    const { x } = tableColumn({ rows: t.rows.slice(0, 2001) }, c, header);
    if (x.length < 3) continue;
    const d = []; for (let i = 1; i < x.length; i++) d.push(x[i] - x[i - 1]);
    d.sort((a, b) => a - b);
    const med = d[d.length >> 1], ok = med > 0 && d[0] > 0 && d[d.length - 1] < med * 1.5;
    if (ok && (named || c === 0)) return { col: c, fs: +(1 / med).toPrecision(6) };
  }
  return null;
}
function filePane() {
  const pane = h('div', { class: 'pg-pane' });
  pane.append(explainEl('An audio file (WAV keeps its exact sampling rate; MP3, OGG and others are decoded by your browser at its own rate), or a CSV/TXT table of numbers, one sample per row. Long files are cut to about a million samples.'));
  const input = h('input', { type: 'file', id: 'pg-file', accept: 'audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aac,.csv,.txt,.tsv,.dat' });
  input.addEventListener('change', () => { if (input.files[0]) loadFile(input.files[0]); });
  pane.append(h('label', { class: 'pg-file' }, input, h('span', { text: 'Choose a file…' })));
  if (loaded && loaded.kind === 'file' && loaded.table) pane.append(tableControls());
  if (loaded && loaded.kind === 'file' && state.src.kind !== 'file') {
    const b = h('button', { type: 'button', text: `Use ${loaded.name} again` });
    b.addEventListener('click', () => { state.src = { kind: 'file' }; state.tview = null; renderSourcePanel(); changed(); });
    pane.append(h('div', { class: 'btn-row' }, b));
  }
  return pane;
}
function tableControls() {
  const t = loaded.table, box = h('div', { class: 'pg-table-ctl' });
  const names = Array.from({ length: t.ncol }, (_, c) => t.header && t.rows[0][c] ? `${c + 1}: ${t.rows[0][c]}` : `Column ${c + 1}`);
  const o = loaded.tableOpts;
  box.append(paramGrid([
    sel('col', 'Column to use', String(o.col), names.map((n, c) => [String(c), n])),
    chk('header', 'First row is a header', o.header),
    num('fs', 'Sampling rate', o.fs, 0.001, 1e6, { unit: 'Hz', log: true }),
  ], o, () => { applyTable(); }));
  if (o.timeNote) box.append(h('p', { class: 'pg-note', text: o.timeNote }));
  return box;
}
function applyTable() {
  const t = loaded.table, o = loaded.tableOpts, col = clamp(+o.col, 0, t.ncol - 1);
  const r = tableColumn(t, col, !!o.header);
  if (!r.good) { status(`Column ${col + 1} has no numbers in it. Pick another column.`, 'bad'); return; }
  loaded.x = r.x; loaded.fs = +o.fs > 0 ? +o.fs : 1000; loaded.stamp = Date.now();
  loaded.notes = [r.bad ? `${r.bad} cell${r.bad > 1 ? 's' : ''} weren’t numbers and repeated the previous value.` : '', r.truncated ? `Cut to the first ${D.MAX_SAMPLES.toLocaleString()} rows.` : ''].filter(Boolean);
  state.src = { kind: 'file' }; state.tview = null;
  status(`Using column ${col + 1} of ${loaded.name}: ${r.x.length.toLocaleString()} samples at ${fHz(loaded.fs)}.`);
  changed();
}
async function loadFile(file) {
  status(`Reading ${file.name}…`);
  try {
    const isText = /\.(csv|txt|tsv|dat)$/i.test(file.name) || file.type.startsWith('text/');
    if (isText) {
      const table = parseTable(await file.text());
      const tg = guessTime(table, table.header);
      let col = 0; if (tg && table.ncol > 1) col = tg.col === 0 ? 1 : 0;
      loaded = { kind: 'file', name: file.name, table, tableOpts: { col: String(col), header: table.header, fs: tg ? tg.fs : 1000, timeNote: tg ? `Column ${tg.col + 1} looks like time; the sampling rate was estimated from it. Check it.` : 'No time column found: enter the sampling rate.' } };
      applyTable();
      renderSourcePanel();
      return;
    }
    const ab = await file.arrayBuffer();
    let x, fs, notes = [];
    const wav = parseWav(ab);
    if (wav && !wav.error) { ({ x, fs } = wav); if (wav.channels > 1) notes.push(`${wav.channels} channels were averaged to one.`); }
    else {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      try {
        const buf = await ctx.decodeAudioData(ab.slice(0));
        fs = buf.sampleRate; x = new Float64Array(buf.length);
        for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += d[i] / buf.numberOfChannels; }
        notes.push(`Decoded by your browser at ${fHz(fs)}${buf.numberOfChannels > 1 ? `; ${buf.numberOfChannels} channels averaged` : ''}.`);
      } catch (e) { throw new Error(wav && wav.error ? wav.error : 'Your browser couldn’t decode this file as audio. Try WAV, or a CSV of numbers.'); }
      finally { ctx.close(); }
    }
    if (x.length > D.MAX_SAMPLES) { x = x.slice(0, D.MAX_SAMPLES); notes.push(`Cut to the first ${D.MAX_SAMPLES.toLocaleString()} samples (${fSec(D.MAX_SAMPLES / fs)}).`); }
    if (x.length < 16) throw new Error('The file has fewer than 16 samples.');
    loaded = { kind: 'file', name: file.name, x, fs, notes, stamp: Date.now() };
    state.src = { kind: 'file' }; state.tview = null;
    status(`Loaded ${file.name}: ${fSec(x.length / fs)} at ${fHz(fs)}.`);
    renderSourcePanel(); changed();
  } catch (e) { status(e.message || 'That file could not be read.', 'bad'); }
}

/* Microphone */
let rec = null;
function micPane() {
  const pane = h('div', { class: 'pg-pane' });
  pane.append(explainEl('Record up to 10 seconds from your microphone. Browser noise suppression and automatic gain are switched off where possible, so you see the raw sound.'));
  const btn = h('button', { type: 'button', class: 'primary', id: 'pg-rec' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', { class: 'label', text: rec ? 'Stop' : 'Record' }));
  if (rec) btn.dataset.recording = 'true';
  btn.addEventListener('click', () => rec ? stopRec() : startRec());
  pane.append(h('div', { class: 'btn-row' }, btn, h('span', { class: 'pg-timer', id: 'pg-timer', 'aria-live': 'off' })));
  if (loaded && loaded.kind === 'mic' && state.src.kind !== 'mic') {
    const b = h('button', { type: 'button', text: 'Use the last recording again' });
    b.addEventListener('click', () => { state.src = { kind: 'mic' }; state.tview = null; renderSourcePanel(); changed(); });
    pane.append(h('div', { class: 'btn-row' }, b));
  }
  return pane;
}
async function startRec() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { status('This browser can’t record audio here. Try a recent Chrome, Firefox or Safari, over https.', 'bad'); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
  catch (e) { status(e.name === 'NotAllowedError' ? 'Microphone access was blocked. Allow it in your browser’s site settings, then try again.' : e.name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone could not be opened: ' + e.message, 'bad'); return; }
  const chunks = [], mr = new MediaRecorder(stream), t0 = performance.now();
  rec = { mr, stream, timer: 0 };
  mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  mr.onstop = async () => {
    stream.getTracks().forEach(t => t.stop()); clearInterval(rec.timer); rec = null;
    try {
      const ab = await new Blob(chunks, { type: mr.mimeType }).arrayBuffer(), ctx = new (window.AudioContext || window.webkitAudioContext)();
      const buf = await ctx.decodeAudioData(ab); ctx.close();
      const x = Float64Array.from(buf.getChannelData(0));
      if (x.length < 16) throw new Error('short');
      loaded = { kind: 'mic', name: 'Your recording', x, fs: buf.sampleRate, notes: [], stamp: Date.now() };
      state.src = { kind: 'mic' }; state.tview = null;
      status(`Recorded ${fSec(x.length / buf.sampleRate)} at ${fHz(buf.sampleRate)}.`);
      changed();
    } catch (e) { status('The recording could not be decoded. Try again, or upload a file instead.', 'bad'); }
    renderSourcePanel();
  };
  mr.start();
  rec.timer = setInterval(() => { const t = (performance.now() - t0) / 1000, el = $('#pg-timer'); if (el) el.textContent = `${t.toFixed(1)} s / 10 s`; if (t >= 10) stopRec(); }, 100);
  status('Recording… press Stop when done (10 seconds at most).');
  renderSourcePanel();
}
function stopRec() { if (rec && rec.mr.state !== 'inactive') rec.mr.stop(); }

function updateSourceNotes() {
  const now = $('#pg-src-now'), notes = $('#pg-src-notes');
  if (!now || !R) return;
  const s = R.src;
  now.textContent = `Now using: ${state.src.kind === 'gen' ? s.name : state.src.kind === 'mic' ? 'your recording' : loaded ? loaded.name : 'nothing'} · ${s.x.length.toLocaleString()} samples at ${fHz(s.fs)} (${fSec(s.x.length / s.fs)}).`;
  notes.textContent = (s.notes || []).join(' ');
}

/* ——— Chain panel ——— */
const stepMax = new Map();  // uid -> [setMax functions]
function renderChain(focus) {
  const list = $('#pg-chain-list'); list.replaceChildren(); stepMax.clear();
  if (!state.chain.length) list.append(h('li', { class: 'pg-empty', text: 'No steps yet: “after” is the same as “before”. Add a step below.' }));
  state.chain.forEach((st, i) => list.append(stepCard(st, i)));
  if (focus) { const el = list.querySelector(`[data-uid="${focus.uid}"] [data-act="${focus.act}"]`) || list.querySelector(`[data-uid="${focus.uid}"] h3`); if (el && !el.disabled) el.focus(); else if (el) list.querySelector(`[data-uid="${focus.uid}"] [data-act="remove"]`)?.focus(); }
  renderRespChoices();
}
function stepCard(st, i) {
  const def = STEPS[st.id], n = state.chain.length;
  const li = h('li', { class: 'pg-step', 'data-uid': st.uid, 'data-on': String(st.on), 'data-open': String(st.open !== false) });
  const onId = 'pg-on-' + st.uid;
  const on = h('input', { type: 'checkbox', id: onId, 'aria-label': `${def.name} (step ${i + 1}) on` }); on.checked = st.on;
  on.addEventListener('change', () => { st.on = on.checked; li.dataset.on = String(st.on); changed(); });
  const act = (a, label, txt2, fn, dis) => { const b = h('button', { type: 'button', class: 'pg-icon', 'data-act': a, 'aria-label': label, title: label, text: txt2, disabled: dis }); b.addEventListener('click', fn); return b; };
  const name = `${def.name} (step ${i + 1})`;
  const tog = h('button', { type: 'button', class: 'pg-icon pg-fold', 'data-act': 'fold', 'aria-expanded': String(st.open !== false), 'aria-label': `Show or hide settings for ${name}`, title: 'Show or hide settings', text: st.open === false ? '▸' : '▾' });
  tog.addEventListener('click', () => { st.open = st.open === false; li.dataset.open = String(st.open); tog.setAttribute('aria-expanded', String(st.open)); tog.textContent = st.open ? '▾' : '▸'; });
  li.append(h('div', { class: 'pg-step-head' },
    tog,
    h('span', { class: 'pg-step-n', 'aria-hidden': 'true', text: i + 1 }),
    h('h3', { tabindex: -1, text: def.name }),
    h('label', { class: 'pg-switch', for: onId, title: 'Turn this step on or off' }, on, h('span', { text: 'on' })),
    h('span', { class: 'pg-step-acts' },
      act('up', `Move ${name} up`, '↑', () => move(i, -1), i === 0),
      act('down', `Move ${name} down`, '↓', () => move(i, 1), i === n - 1),
      act('remove', `Remove ${name}`, '✕', () => { state.chain.splice(i, 1); renderChain(); changed(); status(`Removed ${def.name}.`); const sel2 = $('#pg-add-sel'); if (sel2) sel2.focus(); }))));
  const body = h('div', { class: 'pg-step-body' });
  body.append(explainEl(def.explain, def.links));
  if (def.params.length) body.append(paramGrid(def.params, st.p, () => changed(), f => { if (!stepMax.has(st.uid)) stepMax.set(st.uid, []); stepMax.get(st.uid).push(f); }));
  body.append(h('p', { class: 'pg-step-info', 'data-info': '' }));
  li.append(body);
  return li;
}
function move(i, d) {
  const j = i + d; if (j < 0 || j >= state.chain.length) return;
  const st = state.chain[i]; state.chain.splice(i, 1); state.chain.splice(j, 0, st);
  renderChain({ uid: st.uid, act: d < 0 ? 'up' : 'down' }); changed();
  status(`Moved ${STEPS[st.id].name} to position ${j + 1}.`);
}
function updateChainInfo() {
  if (!R) return;
  for (const info of R.infos) {
    const li = document.querySelector(`.pg-step[data-uid="${info.uid}"]`); if (!li) continue;
    const el = li.querySelector('[data-info]'); el.replaceChildren();
    if (!info.on) { el.append(h('span', { class: 'pg-off', text: 'Off: the signal passes through unchanged.' })); continue; }
    for (const w of info.warns) el.append(h('span', { class: 'pg-warn', text: w }), ' ');
    if (info.notes.length) el.append(h('span', { text: info.notes.join(' ') }), ' ');
    if (info.snr != null && Number.isFinite(info.snr)) el.append(h('span', { class: 'pg-snr', text: `SNR after this step: ${fDb(info.snr)}.` }));
    for (const f of stepMax.get(info.uid) || []) f(info.fsIn / 2 * 0.999);
  }
}
function renderAddStep() {
  const s = $('#pg-add-sel');
  s.replaceChildren(...STEP_GROUPS.map(g => h('optgroup', { label: g }, Object.entries(STEPS).filter(([, d]) => d.group === g).map(([k, d]) => h('option', { value: k, text: d.name })))));
  s.value = 'butter';
}

/* ——— Measurements ——— */
function measure(sig) {
  const st = D.stats(sig.x), pk = D.peakFreq(spectrumOf(sig.x, sig.fs, 'hann', 1, true));
  return { ...st, dur: sig.x.length / sig.fs, fs: sig.fs, dom: pk ? pk.f : null };
}
function renderMeasurements() {
  const box = $('#pg-measure'); box.replaceChildren();
  if (!R) { box.append(h('p', { class: 'pg-note', text: 'Load or generate a signal to see measurements.' })); return; }
  const a = measure(R.before), b = measure(R.after);
  const crest = m => m.rms ? `${sig3(m.peak / m.rms)} (${(20 * Math.log10(m.peak / m.rms)).toFixed(1)} dB)` : '—';
  const rows = [
    ['Duration', fSec(a.dur), fSec(b.dur)],
    ['Sampling rate', fHz(a.fs), fHz(b.fs)],
    ['Samples', a.n.toLocaleString(), b.n.toLocaleString()],
    ['Mean', sig3(Math.abs(a.mean) < 1e-9 * (a.rms || 1) ? 0 : a.mean), sig3(Math.abs(b.mean) < 1e-9 * (b.rms || 1) ? 0 : b.mean)],
    ['RMS', sig3(a.rms), sig3(b.rms)],
    ['Peak', sig3(a.peak), sig3(b.peak)],
    ['Crest factor (peak / RMS)', crest(a), crest(b)],
    ['Dominant frequency', fHz(a.dom), fHz(b.dom)],
  ];
  const snrKnown = R.srcSnr != null || R.outSnr != null;
  if (snrKnown) rows.push(['Signal-to-noise ratio', fDb(R.srcSnr), fDb(R.outSnr)]);
  const tb = h('table', { class: 'pg-table' },
    h('caption', { class: 'sr-only', text: 'Measurements before and after processing' }),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: '' }), h('th', { scope: 'col' }, h('span', { class: 'pg-sw pg-sw-before', 'aria-hidden': 'true' }), 'Before'), h('th', { scope: 'col' }, h('span', { class: 'pg-sw pg-sw-after', 'aria-hidden': 'true' }), 'After'))),
    h('tbody', {}, rows.map(r => h('tr', {}, h('th', { scope: 'row', text: r[0] }), h('td', { text: r[1] }), h('td', { text: r[2] })))));
  box.append(h('div', { class: 'pg-table-wrap' }, tb));
  let msg;
  if (R.ref.snr != null && Number.isFinite(R.ref.snr) && R.outSnr != null && Number.isFinite(R.outSnr)) {
    const d = R.outSnr - R.ref.snr, later = R.ref.last == null ? R.infos.some(inf => inf.on) : R.infos.slice(R.ref.last + 1).some(inf => inf.on);
    if (!later) msg = `The noise comes in at ${R.ref.where}, with no active steps after it. Add a filter after it to see whether it improves the SNR.`;
    else msg = `SNR change since the noise came in (at ${R.ref.where}): ${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} dB.`;
    if (later && R.infos.some((inf, i) => inf.on && ['clip', 'rectify', 'envelope', 'median', 'normalize'].includes(state.chain[i].id))) msg += ' After nonlinear steps this is an estimate, because the clean part is processed on its own.';
  } else if (!snrKnown) msg = 'SNR needs a known clean signal: use a generator with added noise, a teaching example, or an “Add noise” step.';
  else msg = 'The signal has no noise yet, so there is no SNR to improve. Add noise in the source or with an “Add noise” step.';
  box.append(h('p', { class: 'pg-note', text: msg }));
}

/* ——— Plotting ——— */
let COL = {};
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
function readColors() {
  const cs = getComputedStyle(document.documentElement), g = (v, d) => cs.getPropertyValue(v).trim() || d;
  COL = { bg: g('--bg', '#f7f1e8'), soft: g('--bg-soft', '#efe6d8'), ink: g('--ink', '#2f2925'), muted: g('--ink-soft', '#6b5f55'), rule: g('--rule', '#ddd0bd'), accent: g('--accent', '#a54e2b'), before: g('--pg-before', '#2f7a87'), after: g('--pg-after', '#a54e2b') };
  COL.stamp = Object.values(COL).join();
}
const FONT = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
const hexRgb = c => { c = c.replace('#', ''); if (c.length === 3) c = [...c].map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16)); };
const rgba = (c, a) => { const [r, g, b] = hexRgb(c); return `rgba(${r},${g},${b},${a})`; };
function setupCanvas(cv, hCss) {
  const dpr = window.devicePixelRatio || 1, w = Math.max(120, Math.round(cv.getBoundingClientRect().width || cv.parentElement.clientWidth || 600));
  cv.style.height = hCss + 'px';
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hCss * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hCss * dpr); }
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, hCss);
  return { ctx, w, h: hCss };
}
function niceStep(span, n) { const raw = span / Math.max(1, n), p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
const tickFmt = (v, st) => { const d = Math.max(0, -Math.floor(Math.log10(st) + 1e-9)); return (+v.toFixed(Math.min(8, d))).toString().replace('-', '−'); };
function fmtTickHz(v, st) { return Math.abs(v) >= 1000 && st >= 100 ? tickFmt(v / 1000, st / 1000) + 'k' : tickFmt(v, st); }
function fmtTickT(v, st) { return st < 0.01 ? tickFmt(v * 1000, st * 1000) + ' ms' : tickFmt(v, st) + ' s'; }
/* Axes: draws grid and ticks, returns mappers. The caller draws data inside a clip and calls done(). */
function axes(ctx, w, hh, o) {
  const m = { l: 50, r: 10, t: 12, b: 24 };
  const pw = Math.max(10, w - m.l - m.r), ph = Math.max(10, hh - m.t - m.b);
  const lx = v => o.xlog ? Math.log10(Math.max(v, 1e-12)) : v, a = lx(o.x0), b = lx(o.x1);
  const X = v => m.l + (lx(v) - a) / (b - a || 1) * pw, Y = v => m.t + (1 - (v - o.y0) / (o.y1 - o.y0 || 1)) * ph;
  ctx.font = FONT; ctx.lineWidth = 1;
  ctx.fillStyle = rgba(COL.soft, 0.35); ctx.fillRect(m.l, m.t, pw, ph);
  const xf = o.xfmt || tickFmt, yf = o.yfmt || tickFmt;
  ctx.strokeStyle = rgba(COL.rule, 0.9); ctx.fillStyle = COL.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  let xt = [];
  if (o.xlog) {
    for (let e = Math.floor(a); e <= Math.ceil(b); e++) for (const k of (b - a > 3 ? [1] : [1, 2, 5])) { const v = k * Math.pow(10, e); if (v >= o.x0 * 0.999 && v <= o.x1 * 1.001) xt.push([v, Math.pow(10, e)]); }
  } else { const st = niceStep(o.x1 - o.x0, Math.max(2, Math.floor(pw / 85))); for (let v = Math.ceil(o.x0 / st - 1e-9) * st; v <= o.x1 + st * 1e-9; v += st) xt.push([v, st]); }
  let lastX = -1e9;
  for (const [v, st] of xt) { const x = Math.round(X(v)) + 0.5; ctx.beginPath(); ctx.moveTo(x, m.t); ctx.lineTo(x, m.t + ph); ctx.stroke(); const lbl = xf(v, st); const tw2 = ctx.measureText(lbl).width; if (x - tw2 / 2 > lastX + 4 && x + tw2 / 2 < w) { ctx.fillText(lbl, x, m.t + ph + 5); lastX = x + tw2 / 2; } }
  const ys = niceStep(o.y1 - o.y0, Math.max(2, Math.floor(ph / 32)));
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let v = Math.ceil(o.y0 / ys - 1e-9) * ys; v <= o.y1 + ys * 1e-9; v += ys) { const y = Math.round(Y(v)) + 0.5; ctx.beginPath(); ctx.moveTo(m.l, y); ctx.lineTo(m.l + pw, y); ctx.stroke(); ctx.fillText(yf(v, ys), m.l - 5, y); }
  if (o.ylabel) { ctx.save(); ctx.translate(11, m.t + ph / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(o.ylabel, 0, 0); ctx.restore(); }
  ctx.save(); ctx.beginPath(); ctx.rect(m.l, m.t, pw, ph); ctx.clip();
  return { X, Y, L: m.l, R: m.l + pw, T: m.t, B: m.t + ph, pw, ph, done: () => ctx.restore(), invX: px => { const u = a + (px - m.l) / pw * (b - a); return o.xlog ? Math.pow(10, u) : u; } };
}
// Min/max per pixel column, so a million points draw as fast as a thousand.
function trace(ctx, n, gx, gy) {
  ctx.beginPath();
  let c = NaN, cx = 0, f = 0, mn = 0, mx = 0, l = 0, started = false;
  const out = () => { if (!started) { ctx.moveTo(cx, f); started = true; } else ctx.lineTo(cx, f); if (mn < f) ctx.lineTo(cx, mn); if (mx > mn) ctx.lineTo(cx, mx); ctx.lineTo(cx, l); };
  for (let i = 0; i < n; i++) {
    const px = gx(i), py = gy(i); if (!Number.isFinite(py) || !Number.isFinite(px)) continue;
    const k = Math.floor(px);
    if (k !== c) { if (c === c) out(); c = k; cx = px; f = mn = mx = l = py; }
    else { if (py < mn) mn = py; if (py > mx) mx = py; l = py; }
  }
  if (c === c) out();
  ctx.stroke();
}
function legend(ctx, A, items) {
  ctx.font = FONT; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  let x = A.R - 8; const y = A.T + 10;
  for (const [label, color, dash] of [...items].reverse()) {
    const tw2 = ctx.measureText(label).width; x -= tw2 + 24;
    ctx.fillStyle = rgba(COL.bg, 0.85); ctx.fillRect(x - 4, y - 8, tw2 + 28, 16);
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash(dash || []); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 16, y); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = COL.ink; ctx.fillText(label, x + 20, y);
  }
}
const sigsFor = which => {
  const b = { ...R.before, color: COL.before, label: 'before' }, a = { ...R.after, color: COL.after, label: 'after' };
  return which === 'before' ? [b] : which === 'after' ? [a] : [b, a];
};
const totalDur = () => R ? Math.max(R.before.x.length / R.before.fs, R.after.x.length / R.after.fs) : 1;
function tv() {
  const T = totalDur();
  if (!state.tview) return [0, T];
  let [a, b] = state.tview; if (!(b > a)) return [0, T];
  a = clamp(a, 0, T); b = clamp(b, a + 1e-6, T); if (b - a < 1e-6) return [0, T];
  return [a, b];
}

/* Waveform */
function drawWave(cv, sigs, hh, yr) {
  const { ctx, w } = setupCanvas(cv, hh), [t0, t1] = tv();
  const A = axes(ctx, w, hh, { x0: t0, x1: t1, y0: yr[0], y1: yr[1], xfmt: fmtTickT });
  ctx.strokeStyle = rgba(COL.muted, 0.6); ctx.beginPath(); ctx.moveTo(A.L, Math.round(A.Y(0)) + 0.5); ctx.lineTo(A.R, Math.round(A.Y(0)) + 0.5); ctx.stroke();
  for (const s of sigs) {
    const i0 = Math.max(0, Math.floor(t0 * s.fs) - 1), i1 = Math.min(s.x.length - 1, Math.ceil(t1 * s.fs) + 1), cnt = i1 - i0 + 1;
    if (cnt < 1) continue;
    ctx.strokeStyle = s.color; ctx.lineWidth = sigs.length > 1 && s.label === 'before' ? 1.1 : 1.4; ctx.globalAlpha = sigs.length > 1 && s.label === 'before' ? 0.85 : 1;
    trace(ctx, cnt, k => A.X((i0 + k) / s.fs), k => A.Y(s.x[i0 + k]));
    const pxPer = A.pw / ((t1 - t0) * s.fs);
    if (pxPer > 7) { ctx.fillStyle = s.color; for (let k = 0; k < cnt; k++) { ctx.beginPath(); ctx.arc(A.X((i0 + k) / s.fs), A.Y(s.x[i0 + k]), Math.min(3, pxPer / 4), 0, TAU); ctx.fill(); } }
    ctx.globalAlpha = 1;
  }
  A.done();
  if (sigs.length > 1) legend(ctx, A, sigs.map(s => [s.label, s.color]));
  return A;
}
function waveRange(sigs) {
  const [t0, t1] = tv(); let mn = Infinity, mx = -Infinity;
  for (const s of sigs) { const i0 = Math.max(0, Math.floor(t0 * s.fs)), i1 = Math.min(s.x.length - 1, Math.ceil(t1 * s.fs)); for (let i = i0; i <= i1; i++) { const v = s.x[i]; if (v < mn) mn = v; if (v > mx) mx = v; } }
  if (!Number.isFinite(mn)) return [-1, 1];
  if (mx - mn < 1e-12) { const c = mx || 1; return [mn - Math.abs(c) * 0.5 - 1e-9, mx + Math.abs(c) * 0.5 + 1e-9]; }
  const p = (mx - mn) * 0.08; return [mn - p, mx + p];
}

/* Spectrum */
function specRange(sigs, o) {
  let mx = -Infinity;
  for (const s of sigs) { const sp = spectrumOf(s.x, s.fs, o.win, +o.pad); for (let k = 0; k < sp.mag.length; k++) if (sp.mag[k] > mx) mx = sp.mag[k]; }
  const top = Math.ceil((20 * Math.log10(Math.max(mx, 1e-12)) + 3) / 10) * 10;
  return [top - +o.range, top];
}
function freqRange(sigs, log, mindf) {
  const ny = Math.max(...sigs.map(s => s.fs / 2));
  return [log ? Math.max(mindf, ny / 1e5) : 0, ny];
}
function drawSpec(cv, sigs, hh, yr, o) {
  const { ctx, w } = setupCanvas(cv, hh), log = !!o.log;
  const sps = sigs.map(s => spectrumOf(s.x, s.fs, o.win, +o.pad));
  const [f0, f1] = freqRange(sigs, log, Math.min(...sps.map(sp => sp.df)));
  const A = axes(ctx, w, hh, { x0: f0, x1: f1, y0: yr[0], y1: yr[1], xlog: log, xfmt: fmtTickHz, ylabel: 'dB' });
  sigs.forEach((s, j) => {
    const sp = sps[j], fl = yr[0] - 20;
    ctx.strokeStyle = s.color; ctx.lineWidth = 1.3; ctx.globalAlpha = sigs.length > 1 && j === 0 ? 0.85 : 1;
    const k0 = log ? 1 : 0;
    trace(ctx, sp.mag.length - k0, k => A.X((k + k0) * sp.df), k => A.Y(Math.max(fl, 20 * Math.log10(sp.mag[k + k0] + 1e-300))));
    ctx.globalAlpha = 1;
  });
  A.done();
  if (sigs.length > 1) legend(ctx, A, sigs.map(s => [s.label, s.color]));
  return sigs.map((s, j) => `${s.label}: strongest at ${fHz(D.peakFreq(sps[j])?.f)}`).join('; ');
}

/* Spectrogram */
const sgCache = new WeakMap();
function sgImage(s, o) {
  const key = `${s.fs}|${o.L}|${o.ov}|${o.range}|${COL.stamp}`;
  let m = sgCache.get(s.x); if (!m) { m = new Map(); sgCache.set(s.x, m); }
  if (m.has(key)) return m.get(key);
  const sg = D.spectrogram(s.x, s.fs, +o.L, +o.ov);
  if (!sg) { m.set(key, null); return null; }
  const lut = [], c0 = hexRgb(COL.bg), c1 = hexRgb(COL.accent), c2 = hexRgb(COL.ink);
  for (let i = 0; i < 256; i++) { const t = i / 255, [a, b, u] = t < 0.55 ? [c0, c1, t / 0.55] : [c1, c2, (t - 0.55) / 0.45]; lut.push(a.map((v, k) => Math.round(v + (b[k] - v) * u))); }
  const off = document.createElement('canvas'); off.width = sg.frames; off.height = sg.bins;
  const octx = off.getContext('2d'), img = octx.createImageData(sg.frames, sg.bins), lo = sg.max - +o.range;
  for (let f = 0; f < sg.frames; f++) for (let k = 0; k < sg.bins; k++) {
    const v = sg.S[f * sg.bins + k], t = clamp(Math.round((v - lo) / +o.range * 255), 0, 255), c = lut[t], p = ((sg.bins - 1 - k) * sg.frames + f) * 4;
    img.data[p] = c[0]; img.data[p + 1] = c[1]; img.data[p + 2] = c[2]; img.data[p + 3] = 255;
  }
  octx.putImageData(img, 0, 0);
  const res = { off, sg }; m.set(key, res); return res;
}
function drawSgram(cv, s, hh, o) {
  const { ctx, w } = setupCanvas(cv, hh), [t0, t1] = tv();
  const A = axes(ctx, w, hh, { x0: t0, x1: t1, y0: 0, y1: s.fs / 2, xfmt: fmtTickT, yfmt: fmtTickHz, ylabel: 'Hz' });
  const im = sgImage(s, o);
  if (!im) { A.done(); ctx.fillStyle = COL.muted; ctx.textAlign = 'center'; ctx.fillText('Too short for this window length', (A.L + A.R) / 2, (A.T + A.B) / 2); return; }
  const { sg, off } = im, fx = t => (t - sg.t0) / sg.dt + 0.5;
  ctx.imageSmoothingEnabled = true;
  const sx = fx(t0), ex = fx(t1);
  const cs = clamp(sx, 0, sg.frames), ce = clamp(ex, 0, sg.frames);
  if (ce > cs) ctx.drawImage(off, cs, 0, ce - cs, sg.bins, A.L + (cs - sx) / (ex - sx) * A.pw, A.T, (ce - cs) / (ex - sx) * A.pw, A.ph);
  A.done();
  ctx.strokeStyle = s.color; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(A.L, A.T - 6); ctx.lineTo(A.L + 18, A.T - 6); ctx.stroke();
}

/* Welch PSD */
function psdOf(s, L) { return cached(s.x, `psd|${s.fs}|${L}`, () => D.welch(s.x, s.fs, L)); }
function psdRange(sigs, o) {
  let mx = -Infinity, mn = Infinity;
  for (const s of sigs) { const p = psdOf(s, +o.L); if (!p) continue; for (let k = 1; k < p.psd.length; k++) { const v = 10 * Math.log10(p.psd[k] + 1e-300); if (v > mx) mx = v; if (v < mn) mn = v; } }
  if (!Number.isFinite(mx)) return [-100, 0];
  const top = Math.ceil((mx + 3) / 10) * 10; return [Math.max(Math.floor(mn / 10) * 10, top - 120), top];
}
function drawPsd(cv, sigs, hh, yr, o) {
  const { ctx, w } = setupCanvas(cv, hh), log = !!o.log, ps = sigs.map(s => psdOf(s, +o.L));
  const [f0, f1] = freqRange(sigs, log, Math.min(...ps.filter(Boolean).map(p => p.df), Infinity));
  const A = axes(ctx, w, hh, { x0: f0, x1: f1, y0: yr[0], y1: yr[1], xlog: log, xfmt: fmtTickHz, ylabel: 'dB / Hz' });
  sigs.forEach((s, j) => { const p = ps[j]; if (!p) return; ctx.strokeStyle = s.color; ctx.lineWidth = 1.5; ctx.globalAlpha = sigs.length > 1 && j === 0 ? 0.85 : 1; trace(ctx, p.psd.length - 1, k => A.X((k + 1) * p.df), k => A.Y(10 * Math.log10(p.psd[k + 1] + 1e-300))); ctx.globalAlpha = 1; });
  A.done();
  if (sigs.length > 1) legend(ctx, A, sigs.map(s => [s.label, s.color]));
  return sigs.map((s, j) => ps[j] ? `${s.label}: ${ps[j].K} segment${ps[j].K > 1 ? 's' : ''} of ${ps[j].L} samples, ${fHz(ps[j].df)} apart` : `${s.label}: too short`).join('; ');
}

/* Autocorrelation */
function acfOf(s, lagS) { const L = Math.max(2, Math.min(s.x.length - 1, Math.round(lagS * s.fs))); return cached(s.x, `acf|${s.fs}|${L}`, () => D.autocorr(s.x, L)); }
function firstPeak(r) {
  let k = 1; while (k < r.length && r[k] > 0) k++;
  let best = -1, bk = -1; for (; k < r.length - 1; k++) if (r[k] > r[k - 1] && r[k] >= r[k + 1] && r[k] > best) { best = r[k]; bk = k; }
  return bk > 0 && best > 0.1 ? bk : -1;
}
function drawAcf(cv, sigs, hh, o) {
  const { ctx, w } = setupCanvas(cv, hh), lag = +o.lag;
  const rs = sigs.map(s => acfOf(s, lag));
  const A = axes(ctx, w, hh, { x0: 0, x1: Math.max(...sigs.map((s, j) => (rs[j].length - 1) / s.fs)), y0: -1.05, y1: 1.05, xfmt: fmtTickT });
  ctx.strokeStyle = rgba(COL.muted, 0.6); ctx.beginPath(); ctx.moveTo(A.L, A.Y(0)); ctx.lineTo(A.R, A.Y(0)); ctx.stroke();
  const out = [];
  sigs.forEach((s, j) => {
    const r = rs[j]; ctx.strokeStyle = s.color; ctx.lineWidth = 1.5; ctx.globalAlpha = sigs.length > 1 && j === 0 ? 0.85 : 1;
    trace(ctx, r.length, k => A.X(k / s.fs), k => A.Y(r[k])); ctx.globalAlpha = 1;
    const pk = firstPeak(r);
    if (pk > 0) { ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(A.X(pk / s.fs), A.Y(r[pk]), 3.5, 0, TAU); ctx.fill(); out.push(`${s.label}: strongest repeat at a lag of ${fSec(pk / s.fs)} (≈ ${fHz(s.fs / pk)}), correlation ${r[pk].toFixed(2)}`); }
    else out.push(`${s.label}: no clear repeat within ${fSec(lag)}`);
  });
  A.done();
  if (sigs.length > 1) legend(ctx, A, sigs.map(s => [s.label, s.color]));
  return out.join('; ');
}

/* Histogram */
function drawHist(cv, sigs, hh, o, rangeSigs) {
  const { ctx, w } = setupCanvas(cv, hh), nb = clamp(Math.round(+o.bins), 5, 300);
  let mn = Infinity, mx = -Infinity;
  for (const s of rangeSigs) for (const v of s.x) { if (v < mn) mn = v; if (v > mx) mx = v; }
  if (!(mx > mn)) { mx = mn + 1; mn -= 1; }
  const bw = (mx - mn) / nb, hs = sigs.map(s => { const c = new Float64Array(nb); for (const v of s.x) c[clamp(Math.floor((v - mn) / bw), 0, nb - 1)]++; return c.map(v => v / (s.x.length * bw)); });
  const sts = sigs.map(s => D.stats(s.x));
  let top = 0;
  hs.forEach((c, j) => { let hm = 0; for (const v of c) hm = Math.max(hm, v); const sd = sts[j].std; top = Math.max(top, hm, sd > 0 ? Math.min(1 / (sd * Math.sqrt(TAU)), hm * 1.5) : 0); });
  const A = axes(ctx, w, hh, { x0: mn, x1: mx, y0: 0, y1: top * 1.08 || 1, ylabel: 'density' });
  hs.forEach((c, j) => {
    const s = sigs[j];
    ctx.fillStyle = rgba(s.color, sigs.length > 1 ? 0.18 : 0.3); ctx.strokeStyle = s.color; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(A.X(mn), A.Y(0));
    for (let i = 0; i < nb; i++) { ctx.lineTo(A.X(mn + i * bw), A.Y(c[i])); ctx.lineTo(A.X(mn + (i + 1) * bw), A.Y(c[i])); }
    ctx.lineTo(A.X(mx), A.Y(0)); ctx.closePath(); ctx.fill(); ctx.stroke();
    const { mean, std } = sts[j];
    if (std > 0) { ctx.setLineDash([4, 3]); ctx.beginPath(); for (let i = 0; i <= 200; i++) { const v = mn + (mx - mn) * i / 200, d = Math.exp(-0.5 * ((v - mean) / std) ** 2) / (std * Math.sqrt(TAU)); i ? ctx.lineTo(A.X(v), A.Y(d)) : ctx.moveTo(A.X(v), A.Y(d)); } ctx.stroke(); ctx.setLineDash([]); }
  });
  A.done();
  if (sigs.length > 1) legend(ctx, A, sigs.map(s => [s.label, s.color]));
  return sigs.map((s, j) => `${s.label}: mean ${sig3(sts[j].mean)}, standard deviation ${sig3(sts[j].std)}`).join('; ');
}

/* Filter response */
function respChoices() { if (!R) return []; return R.infos.map((inf, i) => ({ inf, i, st: state.chain[i] })).filter(c => c.inf.on && c.inf.resp); }
function renderRespChoices() {
  const s = document.querySelector('select[data-resp]'); if (!s) return;
  const ch = respChoices();
  s.replaceChildren(...(ch.length ? ch.map(c => h('option', { value: c.st.uid, text: `${c.i + 1}. ${STEPS[c.st.id].name}` })) : [h('option', { value: '', text: 'No filter steps yet' })]));
  if (ch.some(c => c.st.uid === state.respStep)) s.value = state.respStep; else if (ch.length) { state.respStep = ch[0].st.uid; s.value = state.respStep; }
  s.disabled = !ch.length;
}
function drawResp(cvs, o) {
  const ch = respChoices(), c = ch.find(x => x.st.uid === state.respStep) || ch[0];
  const [cm, cp, cz] = cvs;
  if (!c) {
    for (const cv of cvs) { const { ctx, w, h: hh } = setupCanvas(cv, cv === cz ? 200 : 160); ctx.fillStyle = COL.muted; ctx.font = FONT; ctx.textAlign = 'center'; ctx.fillText(cv === cm ? 'Add a filter step (Butterworth, FIR, notch, moving average, resample…) to see its response.' : '', w / 2, hh / 2); }
    cz.parentElement.hidden = true;
    return 'No filter step in the chain.';
  }
  const r = c.inf.resp, fs = c.inf.fsIn, log = !!o.log, N = 800;
  const fmin = log ? fs / 2 / 1e4 : 0, freqs = Float64Array.from({ length: N }, (_, i) => log ? fmin * Math.pow((fs / 2) / fmin, i / (N - 1)) : (fs / 2) * i / (N - 1));
  const { mag, ph } = D.freqResponse(r, freqs, fs);
  const dB = Array.from(mag, v => 20 * Math.log10(Math.max(v, 1e-12)));
  const top = Math.max(5, Math.ceil((Math.max(...dB) + 3) / 10) * 10);
  {
    const { ctx, w } = setupCanvas(cm, 200);
    const A = axes(ctx, w, 200, { x0: Math.max(fmin, log ? freqs[0] : 0), x1: fs / 2, y0: Math.max(-140, Math.min(top - 60, Math.floor(Math.min(...dB) / 10) * 10)), y1: top, xlog: log, xfmt: fmtTickHz, ylabel: 'gain, dB' });
    const y3 = A.Y(r.zeroPhase ? -6 : -3); ctx.strokeStyle = rgba(COL.muted, 0.8); ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(A.L, y3); ctx.lineTo(A.R, y3); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = COL.after; ctx.lineWidth = 1.8; trace(ctx, N, i => A.X(freqs[i]), i => A.Y(dB[i])); A.done();
    ctx.fillStyle = COL.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(r.zeroPhase ? '−6 dB' : '−3 dB', A.L + 4, y3 - 2);
  }
  {
    const deg = Array.from(ph, v => v * 180 / Math.PI); let lo = Math.min(...deg), hi = Math.max(...deg);
    if (hi - lo < 10) { lo -= 10; hi += 10; }
    const { ctx, w } = setupCanvas(cp, 160);
    const A = axes(ctx, w, 160, { x0: Math.max(fmin, log ? freqs[0] : 0), x1: fs / 2, y0: lo, y1: hi, xlog: log, xfmt: fmtTickHz, ylabel: 'phase, °' });
    ctx.strokeStyle = COL.before; ctx.lineWidth = 1.6; trace(ctx, N, i => A.X(freqs[i]), i => A.Y(deg[i])); A.done();
  }
  const iir = !!r.iir && r.poles;
  cz.parentElement.hidden = !iir;
  if (iir) {
    const { ctx, w } = setupCanvas(cz, Math.min(260, Math.max(180, cz.getBoundingClientRect().width)));
    const S = Math.min(w, cz.height / (window.devicePixelRatio || 1)), cx = w / 2, cy = S / 2, rad = S / 2 - 22;
    const all = [...r.poles, ...r.zeros], ext = Math.max(1.15, ...all.map(z => Math.max(Math.abs(z[0]), Math.abs(z[1])) * 1.08));
    const P = (re, im) => [cx + re / ext * rad, cy - im / ext * rad];
    ctx.strokeStyle = COL.rule; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx - rad, cy); ctx.lineTo(cx + rad, cy); ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad); ctx.stroke();
    ctx.strokeStyle = COL.muted; ctx.beginPath(); ctx.arc(cx, cy, rad / ext, 0, TAU); ctx.stroke();
    const groups = (pts) => { const g = []; for (const z of pts) { const m = g.find(o2 => Math.hypot(o2.z[0] - z[0], o2.z[1] - z[1]) < 1e-3 * ext); if (m) m.n++; else g.push({ z, n: 1 }); } return g; };
    ctx.font = FONT; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    for (const { z, n } of groups(r.zeros)) { const [x, y] = P(z[0], z[1]); ctx.strokeStyle = COL.before; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, TAU); ctx.stroke(); if (n > 1) { ctx.fillStyle = COL.before; ctx.fillText(String(n), x + 5, y - 3); } }
    for (const { z, n } of groups(r.poles)) { const [x, y] = P(z[0], z[1]); ctx.strokeStyle = COL.after; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4); ctx.stroke(); if (n > 1) { ctx.fillStyle = COL.after; ctx.fillText(String(n), x + 5, y + 12); } }
    ctx.fillStyle = COL.muted; ctx.textBaseline = 'top'; ctx.fillText('× poles  ○ zeros', 6, 4);
  }
  const maxR = iir ? Math.max(...r.poles.map(z => Math.hypot(z[0], z[1]))) : 0;
  return `Step ${c.i + 1}, ${STEPS[c.st.id].name}, at ${fHz(fs)}.` + (r.zeroPhase ? ' Run forward and backward, so the gain shown is squared (doubled in dB) and the phase is zero.' : '') + (r.shift ? ' Delay removed, so the phase shown excludes the constant delay.' : '') + (iir ? ` Largest pole radius ${maxR.toFixed(4)}${maxR >= 0.9999 ? ' (on the unit circle: marginally stable)' : ''}.` : ' FIR: no feedback, so no poles to show.');
}

/* ——— View panels ——— */
const panels = [];
function viewLayout(type) { if (type === 'resp') return 'resp'; if (state.cmp === 'side' || (type === 'sgram' && state.cmp === 'overlay')) return 'side'; return 'single'; }
function buildPanel(idx) {
  const box = panels[idx].el, type = state.views[idx], V = VIEWS[type];
  box.replaceChildren();
  const id = `pg-view-${idx}`;
  const s = h('select', { id }, VIEW_IDS.map(v => h('option', { value: v, text: VIEWS[v].name }))); s.value = type;
  s.addEventListener('change', () => { state.views[idx] = s.value; buildPanel(idx); drawPanel(idx); saveHash(); });
  const bar = h('div', { class: 'pg-view-bar' }, h('div', { class: 'pg-param pg-select pg-viewsel' }, h('label', { for: id, text: `Plot ${idx + 1}` }), s));
  if (type === 'resp') {
    const rid = id + '-step', rs = h('select', { id: rid, 'data-resp': '' });
    rs.addEventListener('change', () => { state.respStep = rs.value; drawPanel(idx); });
    bar.append(h('div', { class: 'pg-param pg-select' }, h('label', { for: rid, text: 'Filter step' }), rs));
  }
  if (V.opts.length) { const g = paramGrid(V.opts, state.vo[type], () => { drawPanel(idx); saveHash(); }); g.classList.add('pg-view-opts'); bar.append(g); }
  if (type === 'wave' || type === 'sgram') bar.append(zoomButtons());
  box.append(bar);
  const plots = h('div', { class: 'pg-plots', 'data-layout': viewLayout(type) });
  const mk = (cap, extra = {}) => { const cv = h('canvas', { role: 'img', 'aria-label': V.name, ...extra }); return [h('figure', { class: 'pg-plot' }, cap ? h('figcaption', { class: 'pg-cap' }, h('span', { class: `pg-sw pg-sw-${cap}`, 'aria-hidden': 'true' }), cap === 'before' ? 'Before' : 'After') : null, cv), cv]; };
  const cvs = [];
  const lay = viewLayout(type);
  if (lay === 'resp') { const [a, ca] = mk(null), [b, cb] = mk(null), [c, cc] = mk(null); a.classList.add('pg-resp-mag'); b.classList.add('pg-resp-ph'); c.classList.add('pg-resp-pz'); plots.append(a, b, c); cvs.push(ca, cb, cc); }
  else if (lay === 'side') { const which = state.cmp === 'before' ? ['before'] : state.cmp === 'after' ? ['after'] : ['before', 'after']; for (const wch of which) { const [f, c] = mk(wch); plots.append(f); cvs.push(c); } if (which.length === 1) plots.dataset.layout = 'single'; }
  else { const [f, c] = mk(null); plots.append(f); cvs.push(c); }
  if (type === 'wave' || type === 'sgram') for (const cv of cvs) bindTimeNav(cv);
  box.append(plots, explainEl(V.explain, V.links), h('p', { class: 'pg-readout' }));
  panels[idx].cvs = cvs;
  if (type === 'resp') renderRespChoices();
}
function zoomButtons() {
  const z = f => () => { zoomBy(f); };
  const b = (t, l, fn) => { const e = h('button', { type: 'button', 'aria-label': l, title: l, text: t }); e.addEventListener('click', fn); return e; };
  return h('div', { class: 'pg-zoom', role: 'group', 'aria-label': 'Time zoom' },
    b('−', 'Zoom out', z(2)), b('+', 'Zoom in', z(0.5)), b('←', 'Pan left', () => panBy(-0.25)), b('→', 'Pan right', () => panBy(0.25)), b('Reset', 'Show the whole signal', () => { state.tview = null; afterNav(); }));
}
function afterNav() { drawTimePanels(); saveHash(); }
function zoomBy(f, center) {
  const [a, b] = tv(), T = totalDur(), c = center ?? (a + b) / 2;
  const minSpan = Math.max(1e-5, 8 / Math.max(R ? R.before.fs : 1000, R ? R.after.fs : 1000));
  let span = clamp((b - a) * f, minSpan, T);
  let na = c - (c - a) * span / (b - a); na = clamp(na, 0, T - span);
  state.tview = span >= T * 0.9999 ? null : [na, na + span];
  afterNav();
}
function panBy(frac2) { const [a, b] = tv(), T = totalDur(), span = b - a; const na = clamp(a + frac2 * span, 0, T - span); state.tview = span >= T ? null : [na, na + span]; afterNav(); }
function bindTimeNav(cv) {
  cv.tabIndex = 0;
  cv.classList.add('pg-nav');
  let drag = null;
  const geom = () => { const r = cv.getBoundingClientRect(); return { left: r.left + 50, pw: r.width - 60 }; };
  cv.addEventListener('pointerdown', e => { if (e.button !== 0) return; drag = { x: e.clientX, tv: tv(), id: e.pointerId }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    if (!drag) return; const g = geom(), [a, b] = drag.tv, span = b - a, T = totalDur();
    const na = clamp(a - (e.clientX - drag.x) / g.pw * span, 0, T - span);
    if (span < T) { state.tview = [na, na + span]; scheduleTimeDraw(); }
  });
  const end = () => { if (drag) { drag = null; saveHash(); } };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', e => {
    if (document.activeElement !== cv && !e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const g = geom(), [a, b] = tv(), u = clamp((e.clientX - g.left) / g.pw, 0, 1);
    zoomBy(Math.exp(clamp(e.deltaY, -200, 200) * 0.003), a + u * (b - a));
  }, { passive: false });
  cv.addEventListener('dblclick', () => { state.tview = null; afterNav(); });
  cv.addEventListener('keydown', e => {
    const k = e.key;
    if (k === '+' || k === '=') zoomBy(0.5); else if (k === '-' || k === '_') zoomBy(2);
    else if (k === 'ArrowLeft') panBy(-0.1); else if (k === 'ArrowRight') panBy(0.1);
    else if (k === '0' || k === 'Home') { state.tview = null; afterNav(); }
    else return;
    e.preventDefault();
  });
}
let timeRaf = 0;
function scheduleTimeDraw() { if (!timeRaf) timeRaf = requestAnimationFrame(() => { timeRaf = 0; drawTimePanels(); }); }
function drawTimePanels() { panels.forEach((p, i) => { if (['wave', 'sgram'].includes(state.views[i])) drawPanel(i); }); }

function drawAllViews() { panels.forEach((p, i) => drawPanel(i)); }
function drawPanel(idx) {
  const P = panels[idx];
  if (!P.visible) { P.dirty = true; return; }
  P.dirty = false;
  const type = state.views[idx], o = state.vo[type], readout = P.el.querySelector('.pg-readout');
  if (!R) { for (const cv of P.cvs) setupCanvas(cv, 120); readout.textContent = 'No signal yet.'; return; }
  const lay = viewLayout(type), cmp = state.cmp;
  const two = lay === 'side' && P.cvs.length === 2;
  const groups = lay === 'resp' ? [] : two ? [sigsFor('before'), sigsFor('after')] : [sigsFor(cmp === 'before' || cmp === 'after' ? cmp : 'both')];
  const all = groups.flat(), hh = two ? 190 : 240;
  let text = '';
  const [t0, t1] = tv();
  try {
    if (type === 'wave') { const yr = waveRange(all); groups.forEach((g, j) => drawWave(P.cvs[j], g, hh, yr)); text = `Showing ${fSec(t0)} to ${fSec(t1)}${state.tview ? '' : ' (all)'}.`; }
    else if (type === 'spec') { const yr = specRange(all, o); text = groups.map((g, j) => drawSpec(P.cvs[j], g, hh, yr, o)).join('; ') + '.'; }
    else if (type === 'sgram') { groups.forEach((g, j) => drawSgram(P.cvs[j], g[0], hh, o)); text = `Window ${o.L} samples (${groups.map(g => `${g[0].label}: ${fSec(+o.L / g[0].fs)}, ${fHz(g[0].fs / +o.L)} per bin`).join('; ')}). Showing ${fSec(t0)} to ${fSec(t1)}.`; }
    else if (type === 'psd') { const yr = psdRange(all, o); text = groups.map((g, j) => drawPsd(P.cvs[j], g, hh, yr, o)).join('; ') + '.'; }
    else if (type === 'acf') text = groups.map((g, j) => drawAcf(P.cvs[j], g, hh, o)).join('; ') + '.';
    else if (type === 'hist') text = groups.map((g, j) => drawHist(P.cvs[j], g, hh, o, all)).join('; ') + '.';
    else if (type === 'resp') text = drawResp(P.cvs, o);
  } catch (e) { console.error(e); text = 'This view could not be drawn: ' + e.message; }
  readout.textContent = text;
  const who = lay === 'resp' ? '' : (cmp === 'before' ? ' of the signal before processing' : cmp === 'after' ? ' of the signal after processing' : ', before and after processing');
  P.cvs.forEach((cv, j) => {
    let lab = VIEWS[type].name + who;
    if (two) lab = `${VIEWS[type].name}, ${j ? 'after' : 'before'} processing`;
    if (lay === 'resp') lab = ['Filter gain against frequency', 'Filter phase against frequency', 'Pole–zero plot'][j];
    if (type === 'wave' || type === 'sgram') lab += '. Focus and use plus, minus and the arrow keys to zoom and pan; 0 resets.';
    cv.setAttribute('aria-label', `${lab}. ${text}`);
  });
}
function renderCompare() {
  const box = $('#pg-compare'); box.replaceChildren();
  const g = seg('Compare', [['overlay', 'Overlay'], ['side', 'Side by side'], ['before', 'Before only'], ['after', 'After only']], () => state.cmp, v => { state.cmp = v; panels.forEach((p, i) => buildPanel(i)); drawAllViews(); saveHash(); });
  box.append(h('span', { class: 'grp-label', id: 'pg-cmp-l', text: 'Compare' }), g);
}

/* ——— Listen and export ——— */
let actx = null, playing = null;
function subAudio(sig, speed) {
  const sp = spectrumOf(sig.x, sig.fs, 'hann', 1, true); let tot = 0, hi = 0;
  for (let k = 1; k < sp.mag.length; k++) { const p = sp.mag[k] * sp.mag[k]; tot += p; if (k * sp.df * speed >= 20) hi += p; }
  return tot > 0 && hi / tot < 0.2;
}
function renderListenNotes() {
  const el = $('#pg-listen-note'); if (!el || !R) return;
  const sp = +state.speed, msgs = [];
  for (const [nm, s] of [['before', R.before], ['after', R.after]]) if (subAudio(s, sp)) msgs.push(nm);
  if (msgs.length) {
    const dom = measure(R.after).dom || measure(R.before).dom || 1, sugg = Math.min(64, D.nextPow2(Math.ceil(200 / Math.max(0.1, dom))));
    el.textContent = `Most of the signal ${msgs.join(' and ')} processing is below 20 Hz at this speed, too low to hear. ${sp < sugg ? `Try playing it ${sugg}× faster, which moves every frequency up by that factor.` : ''}`;
    el.dataset.kind = 'warn';
  } else { el.textContent = sp > 1 ? `Playing ${sp}× faster: every frequency is ${sp}× higher, and it lasts 1/${sp} as long.` : ''; el.dataset.kind = ''; }
}
function stopAudio() { if (playing) { try { playing.stop(); } catch (e) { /* already stopped */ } playing = null; } }
async function play(which) {
  if (!R) return;
  stopAudio();
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    await actx.resume();
    const sig = which === 'before' ? R.before : R.after, speed = +state.speed;
    let x = sig.x, rate = sig.fs * speed;
    const pk = Math.max(D.stats(R.before.x).peak, D.stats(R.after.x).peak), g = pk > 0 ? 0.8 / pk : 0;
    if (rate < 8000) { const L = D.nextPow2(Math.ceil(8000 / rate)); if (x.length * L > (1 << 23)) throw new Error('This signal is too long to play at its low sampling rate. Try a faster speed.'); x = D.resamplePow2(x, L); rate *= L; }
    let buf;
    try { buf = actx.createBuffer(1, x.length, rate); }
    catch (e) { const f = 1 / D.nextPow2(Math.ceil(rate / 48000)); x = D.resamplePow2(x, f); rate *= f; buf = actx.createBuffer(1, x.length, rate); }
    const d = buf.getChannelData(0); for (let i = 0; i < x.length; i++) d[i] = clamp(x[i] * g, -1, 1);
    const src = actx.createBufferSource(); src.buffer = buf; src.connect(actx.destination);
    src.onended = () => { if (playing === src) { playing = null; status(''); } };
    src.start(); playing = src;
    status(`Playing ${which} processing (${fSec(x.length / rate)}). Both are scaled by the same amount, so their loudness compares fairly.`);
  } catch (e) { status(e.message || 'Audio playback is not available in this browser.', 'bad'); }
}
function download(name, blob) { const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
function wavBlob(x, fs) {
  const n = x.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf), ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  const rate = Math.max(1, Math.round(fs));
  ws(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); ws(8, 'WAVE'); ws(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 3, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 32, true); ws(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) v.setFloat32(44 + i * 4, x[i], true);
  return new Blob([buf], { type: 'audio/wav' });
}
function csvBlob(x, fs) {
  const parts = ['time_s,value\n']; let chunk = '';
  for (let i = 0; i < x.length; i++) { chunk += `${+(i / fs).toPrecision(10)},${+x[i].toPrecision(8)}\n`; if (chunk.length > 1e6) { parts.push(chunk); chunk = ''; } }
  parts.push(chunk); return new Blob(parts, { type: 'text/csv' });
}
const baseName = () => (state.src.kind === 'gen' ? state.src.id : (loaded?.name || 'signal').replace(/\.[^.]+$/, '')) + '-processed';
function renderListen() {
  const box = $('#pg-listen-body'); box.replaceChildren();
  const b = (t, fn, cls) => { const e = h('button', { type: 'button', class: cls, text: t }); e.addEventListener('click', fn); return e; };
  const sp = h('select', { id: 'pg-speed' }, ['1', '2', '4', '8', '16', '32', '64'].map(v => h('option', { value: v, text: v === '1' ? 'Normal' : `${v}× faster` }))); sp.value = state.speed;
  sp.addEventListener('change', () => { state.speed = sp.value; renderListenNotes(); });
  box.append(
    h('div', { class: 'btn-row' }, b('▶ Before', () => play('before')), b('▶ After', () => play('after'), 'primary'), b('■ Stop', () => { stopAudio(); status('Stopped.'); }, 'quiet'),
      h('span', { class: 'pg-param pg-select pg-inline' }, h('label', { for: 'pg-speed', text: 'Speed' }), sp)),
    h('p', { class: 'pg-note', id: 'pg-listen-note', 'aria-live': 'polite' }),
    h('div', { class: 'btn-row' },
      b('Download WAV', () => { if (!R) return; download(baseName() + '.wav', wavBlob(R.after.x, R.after.fs)); status(`Saved ${baseName()}.wav: 32-bit float at ${Math.round(R.after.fs)} Hz${R.after.fs % 1 ? ' (rounded; WAV needs a whole number)' : ''}. Values are kept as they are, even beyond ±1.`); }),
      b('Download CSV', () => { if (!R) return; download(baseName() + '.csv', csvBlob(R.after.x, R.after.fs)); status(`Saved ${baseName()}.csv: time in seconds and value, one row per sample.`); }),
      b('Copy link to this setup', copyLink)),
    h('p', { class: 'pg-note', text: 'The link reproduces the source, every step and its settings, and the views. Uploaded files and recordings stay on your device, so a link to them carries only the processing.' }));
  renderListenNotes();
}
async function copyLink() {
  const url = shareURL();
  history.replaceState(null, '', '#s=' + encodeState());
  try { await navigator.clipboard.writeText(url); status('Link copied. Anyone who opens it gets the same signal, steps and views.'); }
  catch (e) {
    const inp = h('input', { type: 'text', value: url, readonly: true, 'aria-label': 'Link to this setup', class: 'pg-linkbox' });
    $('#pg-listen-body').append(inp); inp.select();
    status('Copying wasn’t allowed here; the link is selected below, ready to copy.');
  }
}

/* ——— Experiments ——— */
function renderExperiments() {
  const box = $('#pg-exps'); box.replaceChildren();
  for (const ex of EXPERIMENTS) {
    const b = h('button', { type: 'button', class: 'pg-exp', 'data-exp': ex.id }, h('b', { text: ex.title }), h('span', { text: ex.blurb }));
    b.addEventListener('click', () => { loadExperiment(ex.id, true); });
    box.append(b);
  }
}
function loadExperiment(id, fromClick) {
  const ex = EXPERIMENTS.find(e => e.id === id); if (!ex) return false;
  applySetup(ex.setup);
  srcTab = 'gen';
  document.querySelectorAll('.pg-exp').forEach(b => b.setAttribute('aria-current', String(b.dataset.exp === id)));
  const note = $('#pg-exp-note'); note.replaceChildren(h('b', { text: ex.title + '. ' }), ex.look, ' ', h('span', { class: 'pg-also' }, 'Background: ', h('a', { href: ex.link.href, text: ex.link.text }), '.'));
  note.hidden = false;
  rebuildAll();
  if (fromClick) { history.replaceState(null, '', '#x=' + id); status(`Loaded “${ex.title}”.`); $('#pg-bench').scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' }); }
  return true;
}
function rebuildAll() {
  renderSourcePanel(); renderChain(); renderCompare();
  panels.forEach((p, i) => buildPanel(i));
  schedule('compute');
}

/* ——— Init ——— */
function init() {
  const app = $('#pg-app'); if (!app) return;
  readColors();
  renderExperiments(); renderAddStep();
  $('#pg-add').addEventListener('click', () => {
    const id = $('#pg-add-sel').value, st = makeStep(id);
    if (STEPS[id].params.some(p => p.maxNyq) && R) { const ny = R.after.fs / 2; for (const p of STEPS[id].params) if (p.maxNyq && st.p[p.k] >= ny) st.p[p.k] = +(ny * (p.k === 'f2' ? 0.6 : 0.3)).toPrecision(3); if (st.p.f2 <= st.p.f1) st.p.f2 = +(st.p.f1 * 2).toPrecision(3); }
    state.chain.push(st); renderChain({ uid: st.uid, act: 'fold' }); changed();
    status(`Added ${STEPS[id].name} as step ${state.chain.length}.`);
  });
  $('#pg-clear').addEventListener('click', () => { if (!state.chain.length) return; state.chain = []; renderChain(); changed(); status('Removed every step.'); });
  for (let i = 0; i < 2; i++) panels.push({ el: $(`#pg-panel-${i}`), cvs: [], visible: true, dirty: false });
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => { for (const e of es) { const p = panels.find(q => q.el === e.target); if (!p) continue; p.visible = e.isIntersecting; if (p.visible && p.dirty) drawPanel(panels.indexOf(p)); } }, { rootMargin: '200px' });
    panels.forEach(p => io.observe(p.el));
  }
  renderListen();
  // initial state: experiment link, shared settings, or a default
  const hs = location.hash; let note = '';
  if (hs.startsWith('#x=') && loadExperiment(decodeURIComponent(hs.slice(3)))) { /* loaded */ }
  else {
    if (hs.startsWith('#s=')) { try { note = decodeState(hs.slice(3)); } catch (e) { note = 'That link could not be read, so the default setup is shown.'; applySetup(DEFAULT_SETUP); } }
    else applySetup(DEFAULT_SETUP);
    rebuildAll();
  }
  if (note) status(note, 'bad');
  let rz = 0;
  new ResizeObserver(() => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => schedule('views')); }).observe($('#pg-views'));
  darkMQ.addEventListener('change', () => { readColors(); schedule('views'); });
  window.addEventListener('hashchange', () => {
    if (location.hash === lastHash || location.hash === '#s=' + encodeState()) return;
    if (location.hash.startsWith('#x=')) loadExperiment(decodeURIComponent(location.hash.slice(3)));
    else if (location.hash.startsWith('#s=')) { try { const n2 = decodeState(location.hash.slice(3)); rebuildAll(); if (n2) status(n2, 'bad'); } catch (e) { status('That link could not be read.', 'bad'); } }
  });
}
const DEFAULT_SETUP = { src: { id: 'sine', p: { f: 440 }, fs: 8000, dur: 1, nz: { type: 'white', snr: 0 } }, chain: [['butter', { type: 'bp', f1: 300, f2: 600, order: 3, mode: 'zp' }]], views: ['wave', 'spec'], tview: [0, 0.03] };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
