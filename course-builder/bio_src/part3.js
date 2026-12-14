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
