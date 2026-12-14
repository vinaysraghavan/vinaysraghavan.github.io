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
