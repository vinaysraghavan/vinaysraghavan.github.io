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
