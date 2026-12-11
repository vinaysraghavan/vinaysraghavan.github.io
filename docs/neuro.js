/* Interactive Computational Neuroscience syllabus: one demo per class. Requires course.js. */
(() => {
  'use strict';
  const { TAU, C, clamp, range, linspace, round, mulberry32, prep, seg, plot, magSpec, windowFn, TOOLS } = window.Course;

  /* ——— Helpers ——— */
  const randn = r => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(TAU * r());
  function poisson(r, lam) {
    if (lam <= 0) return 0;
    if (lam > 40) return Math.max(0, Math.round(lam + Math.sqrt(lam) * randn(r)));
    const L = Math.exp(-lam); let k = 0, p = 1;
    do { k++; p *= r(); } while (p > L);
    return k - 1;
  }
  const mean = a => { let s = 0; for (const v of a) s += v; return s / a.length; };
  const variance = (a, m = mean(a)) => { let s = 0; for (const v of a) s += (v - m) ** 2; return s / a.length; };
  function corr(a, b) {
    const ma = mean(a), mb = mean(b); let sab = 0, saa = 0, sbb = 0;
    for (let i = 0; i < a.length; i++) { const x = a[i] - ma, y = b[i] - mb; sab += x * y; saa += x * x; sbb += y * y; }
    return sab / Math.sqrt(saa * sbb || 1);
  }
  /* Solve A x = b by Gaussian elimination with partial pivoting (A: array of rows; copied). */
  function solve(A, b) {
    const n = b.length, M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      const d = M[c][c] || 1e-12;
      for (let r = c + 1; r < n; r++) { const f = M[r][c] / d; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / (M[r][r] || 1e-12); }
    return x;
  }
  /* Ridge regression: columns of X (array of Float64Arrays, one per feature) → weights. */
  function ridge(X, y, lam = 0, idx = null) {
    const P = X.length, A = range(P, () => new Array(P).fill(0)), b = new Array(P).fill(0);
    const rows = idx || range(y.length, i => i);
    for (const t of rows) for (let i = 0; i < P; i++) { const xi = X[i][t]; if (!xi) continue; b[i] += xi * y[t]; for (let j = i; j < P; j++) A[i][j] += xi * X[j][t]; }
    let tr = 0; for (let i = 0; i < P; i++) tr += A[i][i];
    for (let i = 0; i < P; i++) { for (let j = 0; j < i; j++) A[i][j] = A[j][i]; A[i][i] += lam * tr / P; }
    return solve(A, b);
  }
  /* Top-k principal components of rows (samples × features) by power iteration with deflation. */
  function pca(rows, k) {
    const n = rows.length, p = rows[0].length, mu = new Array(p).fill(0);
    rows.forEach(r => r.forEach((v, j) => { mu[j] += v / n; }));
    const Z = rows.map(r => r.map((v, j) => v - mu[j]));
    const Cv = range(p, () => new Float64Array(p));
    for (const z of Z) for (let i = 0; i < p; i++) { const zi = z[i]; for (let j = i; j < p; j++) Cv[i][j] += zi * z[j] / n; }
    for (let i = 0; i < p; i++) for (let j = 0; j < i; j++) Cv[i][j] = Cv[j][i];
    let total = 0; for (let i = 0; i < p; i++) total += Cv[i][i];
    const vecs = [], vals = [];
    for (let c = 0; c < Math.min(k, p); c++) {
      let v = range(p, i => Math.sin(1.7 * i + c + 1)), lam = 0;
      for (let it = 0; it < 200; it++) {
        const w = new Float64Array(p);
        for (let i = 0; i < p; i++) { let s = 0; for (let j = 0; j < p; j++) s += Cv[i][j] * v[j]; w[i] = s; }
        const nrm = Math.hypot(...w) || 1; lam = nrm; v = Array.from(w, x => x / nrm);
      }
      vecs.push(v); vals.push(lam);
      for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) Cv[i][j] -= lam * v[i] * v[j];
    }
    const proj = Z.map(z => vecs.map(v => z.reduce((s, x, j) => s + x * v[j], 0)));
    return { vecs, vals, total, proj };
  }
  function welch(x, fs, L = 512) {
    L = Math.min(L, 2 ** Math.floor(Math.log2(x.length)));
    const w = windowFn('hann', L), U = w.reduce((a, v) => a + v * v, 0), P = new Float64Array(L / 2 + 1);
    let K = 0;
    for (let s = 0; s + L <= x.length; s += L / 2, K++) magSpec(range(L, i => x[s + i] * w[i]), L).forEach((v, k) => { P[k] += v * v; });
    return { f: range(L / 2 + 1, k => k * fs / L), p: Array.from(P, v => 2 * v / (K * U * fs)) };
  }
  const reseed = { type: 'button', label: '↻ Run again', click: T => { T.seed = (T.seed || 1) + 1; T.draw(); } };
  const rng = (T, k = 1) => mulberry32((T.seed || 1) * 7919 + k);
  const pal = () => [C.accent, C.c2, C.c3, C.ink, C.muted];
  const vline = (c, X, Y, x, y0, y1, color, dash = [4, 3], w = 1.25) => { c.strokeStyle = color; c.lineWidth = w; c.setLineDash(dash); seg(c, X(x), Y(y0), X(x), Y(y1)); c.setLineDash([]); };
  const hline = (c, X, Y, y, x0, x1, color, dash = [4, 3], w = 1.25) => { c.strokeStyle = color; c.lineWidth = w; c.setLineDash(dash); seg(c, X(x0), Y(y), X(x1), Y(y)); c.setLineDash([]); };
  const label = (c, text, x, y, color, align = 'left', base = 'bottom') => { c.fillStyle = color; c.font = '11px system-ui, -apple-system, sans-serif'; c.textAlign = align; c.textBaseline = base; c.fillText(text, x, y); };
  const span = (arrs, pad = 0.08) => { let lo = Infinity, hi = -Infinity; arrs.forEach(a => { for (const v of a) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }); if (!(hi > lo)) { hi = lo + 1; lo -= 1; } const d = (hi - lo) * pad; return [lo - d, hi + d]; };
  /* Spike raster: trials = array of arrays of spike times. */
  function raster(cv, trials, tmax, o = {}) {
    const n = trials.length;
    plot(cv, {
      xlim: [0, tmax], ylim: [0, n], yticks: [], xlabel: o.xlabel || 'time (s)', xfmt: o.xfmt,
      after: (c, X, Y) => {
        if (o.shade) { c.fillStyle = C.rule; c.globalAlpha = 0.5; c.fillRect(X(o.shade[0]), Y(n), X(o.shade[1]) - X(o.shade[0]), Y(0) - Y(n)); c.globalAlpha = 1; }
        c.lineWidth = o.lw || 1.3;
        trials.forEach((tr, k) => {
          c.strokeStyle = o.colorOf ? o.colorOf(k) : (o.color || C.ink);
          for (const t of tr) seg(c, X(t), Y(n - k - 0.12), X(t), Y(n - k - 0.88));
        });
        if (o.divider != null) hline(c, X, Y, n - o.divider, 0, tmax, C.muted, [], 1);
      },
    });
  }
  /* Hodgkin–Huxley rate functions (mV, ms; rest near −65 mV). */
  const vtrap = (x, y) => (Math.abs(x / y) < 1e-6 ? y * (1 - x / y / 2) : x / (Math.exp(x / y) - 1));
  const HH = {
    am: V => 0.1 * vtrap(-(V + 40), 10), bm: V => 4 * Math.exp(-(V + 65) / 18),
    ah: V => 0.07 * Math.exp(-(V + 65) / 20), bh: V => 1 / (1 + Math.exp(-(V + 35) / 10)),
    an: V => 0.01 * vtrap(-(V + 55), 10), bn: V => 0.125 * Math.exp(-(V + 65) / 80),
  };
  const inf = (a, b) => V => a(V) / (a(V) + b(V)), tau = (a, b) => V => 1 / (a(V) + b(V));
  const mInf = inf(HH.am, HH.bm), hInf = inf(HH.ah, HH.bh), nInf = inf(HH.an, HH.bn);
  const mTau = tau(HH.am, HH.bm), hTau = tau(HH.ah, HH.bh), nTau = tau(HH.an, HH.bn);

  /* ═══ Week 1: the membrane as a circuit ═══ */
  TOOLS.rc = {
    controls: [
      { k: 'R', type: 'range', label: 'Membrane resistance R', min: 10, max: 500, step: 10, v: 100, f: v => v + ' MΩ' },
      { k: 'Cm', type: 'range', label: 'Membrane capacitance C', min: 20, max: 500, step: 10, v: 200, f: v => v + ' pF' },
      { k: 'I', type: 'range', label: 'Injected current', min: -100, max: 200, step: 5, v: 50, f: v => v + ' pA' },
      { k: 'w', type: 'range', label: 'Pulse duration', min: 2, max: 200, step: 1, v: 100, f: v => v + ' ms' },
    ],
    canvases: [
      { id: 'v', label: 'Membrane potential (mV) during and after a current pulse (dashed: the steady-state level IR and one time constant τ after onset)', h: 220 },
      { id: 'i', label: 'Injected current (pA)', h: 80 },
    ],
    draw: (s, cv, T) => {
      const tauM = s.R * s.Cm / 1000, dV = s.I * s.R / 1000, t0 = 20, t1 = t0 + s.w, tmax = 320, EL = -70;
      const t = linspace(0, tmax, 1281), vEnd = dV * (1 - Math.exp(-s.w / tauM));
      const v = t.map(x => EL + (x < t0 ? 0 : x < t1 ? dV * (1 - Math.exp(-(x - t0) / tauM)) : vEnd * Math.exp(-(x - t1) / tauM)));
      const yl = span([v, [EL + dV, EL - 1, EL + 1]]);
      plot(cv.v, {
        xlim: [0, tmax], ylim: yl, xlabel: 'time (ms)', ylabel: 'mV',
        series: [{ x: t, y: v }],
        after: (c, X, Y) => { hline(c, X, Y, EL + dV, t0, tmax, C.muted); if (t0 + tauM < t1) vline(c, X, Y, t0 + tauM, EL, EL + dV * (1 - 1 / Math.E), C.c2); },
      });
      plot(cv.i, { xlim: [0, tmax], ylim: [Math.min(0, s.I) - 20, Math.max(0, s.I) + 20], ny: 2, series: [{ x: t, y: t.map(x => (x >= t0 && x < t1 ? s.I : 0)), color: C.c2, step: true }] });
      T.out.textContent = `τ = RC = ${round(tauM, 1)} ms. Steady change IR = ${round(dV, 1)} mV; by the end of the pulse the membrane reaches ${round(100 * (1 - Math.exp(-s.w / tauM)), 0)}% of it.`;
    },
  };

  TOOLS.nernst = {
    controls: [
      { k: 'Ko', type: 'range', label: 'Extracellular K⁺', min: 1, max: 140, step: 1, v: 5, f: v => v + ' mM' },
      { k: 'pNa', type: 'range', label: 'Permeability P_Na / P_K', min: 0, max: 1, step: 0.01, v: 0.04 },
      { k: 'pCl', type: 'range', label: 'Permeability P_Cl / P_K', min: 0, max: 1, step: 0.05, v: 0.45 },
      { k: 'temp', type: 'range', label: 'Temperature', min: 0, max: 40, step: 1, v: 37, f: v => v + ' °C' },
    ],
    canvases: [
      { id: 'line', label: 'Equilibrium potentials of each ion (Nernst) and the resting potential (Goldman–Hodgkin–Katz), in mV', h: 120 },
      { id: 'k', label: 'Resting potential and E_K as extracellular potassium changes (log scale, 1–140 mM)', h: 210 },
    ],
    draw: (s, cv, T) => {
      const RTF = 8.314 * (273.15 + s.temp) / 96485 * 1000, Ki = 140, Nao = 145, Nai = 15, Clo = 110, Cli = 10;
      const EK = Ko => RTF * Math.log(Ko / Ki), ENa = RTF * Math.log(Nao / Nai), ECl = -RTF * Math.log(Clo / Cli);
      const ghk = Ko => RTF * Math.log((Ko + s.pNa * Nao + s.pCl * Cli) / (Ki + s.pNa * Nai + s.pCl * Clo));
      const V = ghk(s.Ko), marks = [['E_K', EK(s.Ko), C.c2], ['E_Cl', ECl, C.c3], ['E_Na', ENa, C.muted], ['V_rest', V, C.accent]];
      plot(cv.line, {
        xlim: [-130, 90], ylim: [0, 1], yticks: [], xlabel: 'mV',
        after: (c, X, Y) => marks.forEach(([n, v, col], i) => { vline(c, X, Y, v, 0.05, 0.75, col, n === 'V_rest' ? [] : [4, 3], n === 'V_rest' ? 2.5 : 1.5); label(c, `${n} ${round(v, 0)}`, X(v), Y(0.78 + 0.0 * i) - (i % 2) * 12, col, 'center'); }),
      });
      const lx = linspace(0, Math.log10(140), 120);
      plot(cv.k, {
        xlim: [0, Math.log10(140)], ylim: [-130, 20], xlabel: '[K⁺]out (mM)', ylabel: 'mV', xticks: [0, Math.log10(2), Math.log10(5), 1, Math.log10(20), Math.log10(50), 2], xfmt: v => round(10 ** v, 0),
        series: [{ x: lx, y: lx.map(l => EK(10 ** l)), color: C.c2, dash: [5, 4] }, { x: lx, y: lx.map(l => ghk(10 ** l)) }],
        legend: [['E_K (Nernst)', C.c2, [5, 4]], ['V_rest (GHK)', C.accent]],
        after: (c, X, Y) => { c.fillStyle = C.accent; c.beginPath(); c.arc(X(Math.log10(s.Ko)), Y(V), 4, 0, TAU); c.fill(); },
      });
      T.out.textContent = `At ${s.temp} °C, RT/F = ${round(RTF, 1)} mV. E_K = ${round(EK(s.Ko), 1)} mV, E_Na = ${round(ENa, 1)} mV, E_Cl = ${round(ECl, 1)} mV. ` +
        `Resting potential = ${round(V, 1)} mV, ${round(V - EK(s.Ko), 1)} mV above E_K.`;
    },
  };

  /* ═══ Week 2: the action potential ═══ */
  TOOLS.hhgates = {
    controls: [{ k: 'V', type: 'range', label: 'Clamp step to', min: -90, max: 60, step: 5, v: 0, f: v => v + ' mV' }],
    canvases: [
      { id: 'inf', label: 'Steady-state gate opening vs. voltage: m (Na⁺ activation), h (Na⁺ inactivation), n (K⁺ activation)', half: true, h: 210 },
      { id: 'tau', label: 'Gate time constants (ms) vs. voltage: m is several times faster than h and n', half: true, h: 210 },
      { id: 'g', label: 'Voltage clamp: conductances (mS/cm²) after stepping from −65 mV at t = 1 ms. Na⁺ = 120 m³h, K⁺ = 36 n⁴', h: 210 },
    ],
    draw: (s, cv, T) => {
      const Vs = linspace(-100, 60, 161), cols = [C.accent, C.c3, C.c2];
      plot(cv.inf, { xlim: [-100, 60], ylim: [0, 1], xlabel: 'mV', series: [mInf, hInf, nInf].map((f, i) => ({ x: Vs, y: Vs.map(f), color: cols[i] })),
        legend: [['m', cols[0]], ['h', cols[1]], ['n', cols[2]]], after: (c, X, Y) => vline(c, X, Y, s.V, 0, 1, C.muted) });
      plot(cv.tau, { xlim: [-100, 60], ylim: [0, 10], xlabel: 'mV', ylabel: 'ms', series: [mTau, hTau, nTau].map((f, i) => ({ x: Vs, y: Vs.map(f), color: cols[i] })),
        after: (c, X, Y) => vline(c, X, Y, s.V, 0, 10, C.muted) });
      const t = linspace(0, 12, 481), V0 = -65;
      const gate = (f, ft, x) => (x < 1 ? f(V0) : f(s.V) - (f(s.V) - f(V0)) * Math.exp(-(x - 1) / ft(s.V)));
      const gNa = t.map(x => 120 * gate(mInf, mTau, x) ** 3 * gate(hInf, hTau, x)), gK = t.map(x => 36 * gate(nInf, nTau, x) ** 4);
      const top = Math.max(5, ...gNa, ...gK) * 1.1, pk = gNa.indexOf(Math.max(...gNa));
      plot(cv.g, { xlim: [0, 12], ylim: [0, top], xlabel: 'time (ms)', series: [{ x: t, y: gNa }, { x: t, y: gK, color: C.c2 }], legend: [['g_Na', C.accent], ['g_K', C.c2]] });
      T.out.textContent = `At ${s.V} mV: m∞ = ${round(mInf(s.V), 2)}, h∞ = ${round(hInf(s.V), 2)}, n∞ = ${round(nInf(s.V), 2)}; τm = ${round(mTau(s.V), 2)} ms, τh = ${round(hTau(s.V), 1)} ms, τn = ${round(nTau(s.V), 1)} ms. ` +
        `g_Na peaks at ${round(gNa[pk], 1)} mS/cm² ${round(t[pk] - 1, 2)} ms after the step, then inactivates; g_K climbs to ${round(gK[gK.length - 1], 1)}.`;
    },
  };

  function hhSim(s) {
    const dt = 0.01, tmax = 60, n = Math.round(tmax / dt), every = 5;
    let V = -65, m = mInf(V), h = hInf(V), nn = nInf(V);
    const gNa = s.block === 'na' ? 0 : 120, gK = s.block === 'k' ? 0 : 36;
    const stim = t => {
      if (s.proto === 'step') return t >= 5 && t < 45 ? s.amp : 0;
      if (t >= 5 && t < 6) return s.amp;
      return s.proto === 'two' && t >= 5 + s.gap && t < 6 + s.gap ? s.amp : 0;
    };
    const out = { t: [], V: [], m: [], h: [], n: [], I: [] }, spikes = [];
    let above = false;
    for (let i = 0; i <= n; i++) {
      const t = i * dt, I = stim(t);
      if (i % every === 0) { out.t.push(t); out.V.push(V); out.m.push(m); out.h.push(h); out.n.push(nn); out.I.push(I); }
      const iion = gNa * m ** 3 * h * (V - 50) + gK * nn ** 4 * (V + 77) + 0.3 * (V + 54.387);
      const dV = (I - iion) * dt;
      m += dt * (HH.am(V) * (1 - m) - HH.bm(V) * m); h += dt * (HH.ah(V) * (1 - h) - HH.bh(V) * h); nn += dt * (HH.an(V) * (1 - nn) - HH.bn(V) * nn);
      V += dV;
      if (!above && V > 0) { above = true; spikes.push(t); } else if (above && V < -20) above = false;
    }
    return { out, spikes };
  }
  TOOLS.hh = {
    controls: [
      { k: 'proto', type: 'select', label: 'Stimulus', v: 'one', opts: [['one', 'One 1-ms pulse'], ['two', 'Two 1-ms pulses'], ['step', 'Sustained step (40 ms)']] },
      { k: 'amp', type: 'range', label: 'Current', min: 0, max: 60, step: 0.5, v: 10, f: v => v + ' µA/cm²' },
      { k: 'gap', type: 'range', label: 'Gap between pulses', min: 2, max: 30, step: 0.5, v: 12, f: v => v + ' ms' },
      { k: 'block', type: 'select', label: 'Drug', v: 'none', opts: [['none', 'None'], ['na', 'Block Na⁺ channels (TTX)'], ['k', 'Block K⁺ channels (TEA)']] },
    ],
    canvases: [
      { id: 'v', label: 'Membrane potential (mV) of the Hodgkin–Huxley model', h: 220 },
      { id: 'g', label: 'Gates: m (Na⁺ activation), h (Na⁺ inactivation), n (K⁺ activation)', h: 140 },
      { id: 'i', label: 'Injected current (µA/cm²)', h: 70 },
    ],
    draw: (s, cv, T) => {
      const { out, spikes } = hhSim(s);
      plot(cv.v, { xlim: [0, 60], ylim: [-90, 55], xlabel: 'time (ms)', ylabel: 'mV', series: [{ x: out.t, y: out.V }] });
      plot(cv.g, { xlim: [0, 60], ylim: [0, 1], ny: 2, series: [{ x: out.t, y: out.m }, { x: out.t, y: out.h, color: C.c3 }, { x: out.t, y: out.n, color: C.c2 }], legend: [['m', C.accent], ['h', C.c3], ['n', C.c2]] });
      plot(cv.i, { xlim: [0, 60], ylim: [0, Math.max(5, s.amp) * 1.2], ny: 2, series: [{ x: out.t, y: out.I, color: C.c2 }] });
      const peak = Math.max(...out.V);
      T.out.textContent = spikes.length
        ? `${spikes.length} action potential${spikes.length > 1 ? 's' : ''}, first at ${round(spikes[0], 2)} ms, peaking at ${round(peak, 1)} mV.` + (s.proto === 'step' && spikes.length > 1 ? ` Firing rate ≈ ${round(1000 * (spikes.length - 1) / (spikes[spikes.length - 1] - spikes[0]), 0)} Hz.` : '')
        : `No action potential: the membrane peaks at ${round(peak, 1)} mV and returns to rest.`;
    },
  };

  /* ═══ Week 3: simplified neurons ═══ */
  const LIF = { EL: -70, Vth: -50, Vr: -65, R: 10 };
  function lifSim(I, s, r, tmax = 1000) {
    const dt = 0.1, n = Math.round(tmax / dt), V = new Float64Array(n), spikes = [];
    let v = LIF.EL, ref = 0;
    for (let i = 0; i < n; i++) {
      if (ref > 0) { ref -= dt; v = LIF.Vr; }
      else {
        v += dt * (-(v - LIF.EL) + LIF.R * I) / s.tau + s.noise * Math.sqrt(2 * dt / s.tau) * randn(r);
        if (v >= LIF.Vth) { spikes.push(i * dt); v = LIF.Vr; ref = s.tref; V[i] = 20; continue; }
      }
      V[i] = v;
    }
    return { V, spikes, dt };
  }
  const lifRate = (I, s) => { const x = LIF.R * I; if (x <= LIF.Vth - LIF.EL) return 0; return 1000 / (s.tref + s.tau * Math.log((x + LIF.EL - LIF.Vr) / (x + LIF.EL - LIF.Vth))); };
  TOOLS.lif = {
    controls: [
      { k: 'I', type: 'range', label: 'Input current', min: 0, max: 5, step: 0.05, v: 2.5, f: v => v + ' nA' },
      { k: 'noise', type: 'range', label: 'Input noise', min: 0, max: 8, step: 0.5, v: 0, f: v => v + ' mV' },
      { k: 'tau', type: 'range', label: 'Membrane time constant τ', min: 5, max: 50, step: 1, v: 20, f: v => v + ' ms' },
      { k: 'tref', type: 'range', label: 'Refractory period', min: 0, max: 10, step: 0.5, v: 2, f: v => v + ' ms' },
      reseed,
    ],
    canvases: [
      { id: 'v', label: 'Leaky integrate-and-fire neuron: membrane potential (mV); dashed = threshold. Spikes are drawn as vertical lines', h: 200 },
      { id: 'fi', label: 'Firing rate vs. input current (f–I curve): line = noise-free formula, dots = simulation at the current noise level', h: 200 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), sim = lifSim(s.I, s, r), show = 300, ns = Math.round(show / sim.dt);
      const t = range(ns, i => i * sim.dt);
      plot(cv.v, { xlim: [0, show], ylim: [-75, 25], xlabel: 'time (ms)', ylabel: 'mV', series: [{ x: t, y: Array.from(sim.V.subarray(0, ns)) }], after: (c, X, Y) => hline(c, X, Y, LIF.Vth, 0, show, C.muted) });
      const Is = linspace(0, 5, 101), pts = linspace(0, 5, 11), r2 = rng(T, 2);
      const simR = pts.map(I => lifSim(I, s, r2, 2000).spikes.length / 2);
      const top = Math.max(20, ...Is.map(I => lifRate(I, s)), ...simR) * 1.1;
      plot(cv.fi, { xlim: [0, 5], ylim: [0, top], xlabel: 'input current (nA)', ylabel: 'Hz',
        series: [{ x: Is, y: Is.map(I => lifRate(I, s)), color: C.c2 }, { x: pts, y: simR, type: 'dots', r: 3.5 }],
        after: (c, X, Y) => vline(c, X, Y, s.I, 0, top, C.muted) });
      const isi = sim.spikes.slice(1).map((v, i) => v - sim.spikes[i]), cvisi = isi.length > 2 ? Math.sqrt(variance(isi)) / mean(isi) : NaN;
      T.out.textContent = `Rheobase (Vth − EL)/R = 2 nA. Rate = ${sim.spikes.length} Hz (formula without noise: ${round(lifRate(s.I, s), 1)} Hz)` +
        (isi.length > 2 ? `, ISI CV = ${round(cvisi, 2)}.` : '.') + ` Maximum rate = 1/refractory period = ${s.tref ? round(1000 / s.tref, 0) + ' Hz' : 'unlimited'}.`;
    },
  };

  const FHN = { a: 0.7, b: 0.8, eps: 1 / 12.5 };
  function fhnFixed(I) { let v = -1.2; for (let k = 0; k < 60; k++) { const f = v - v ** 3 / 3 - (v + FHN.a) / FHN.b + I, df = 1 - v * v - 1 / FHN.b; v -= f / df; } return [v, (v + FHN.a) / FHN.b]; }
  TOOLS.fhn = {
    controls: [
      { k: 'I', type: 'range', label: 'Input current I', min: 0, max: 1.5, step: 0.01, v: 0 },
      { k: 'kick', type: 'range', label: 'Initial kick to v', min: 0, max: 2, step: 0.05, v: 0.5 },
    ],
    canvases: [
      { id: 'pp', label: 'Phase plane: v-nullcline (cubic), w-nullcline (straight line), fixed point (ring) and the trajectory from the kicked state', half: true, square: true, h: 280 },
      { id: 'v', label: 'Voltage-like variable v over time', half: true, h: 280 },
    ],
    draw: (s, cv, T) => {
      const [v0, w0] = fhnFixed(s.I), dt = 0.05, n = 4000;
      let v = v0 + s.kick + 0.01, w = w0; const tv = [], vv = [], ww = [];
      for (let i = 0; i < n; i++) { tv.push(i * dt); vv.push(v); ww.push(w); const dv = v - v ** 3 / 3 - w + s.I, dw = FHN.eps * (v + FHN.a - FHN.b * w); v += dt * dv; w += dt * dw; }
      const V = linspace(-2.5, 2.5, 200), trace = 1 - v0 * v0 - FHN.eps * FHN.b, stable = trace < 0;
      plot(cv.pp, { xlim: [-2.5, 2.5], ylim: [-1, 2.5], xlabel: 'v', ylabel: 'w',
        series: [{ x: V, y: V.map(x => x - x ** 3 / 3 + s.I), color: C.c2 }, { x: V, y: V.map(x => (x + FHN.a) / FHN.b), color: C.c3 }, { x: vv, y: ww, width: 1.5 }],
        after: (c, X, Y) => { c.strokeStyle = C.ink; c.lineWidth = 2; c.beginPath(); c.arc(X(v0), Y(w0), 5, 0, TAU); if (stable) { c.fillStyle = C.ink; c.fill(); } c.stroke(); } });
      plot(cv.v, { xlim: [0, n * dt], ylim: [-2.5, 2.5], xlabel: 'time', series: [{ x: tv, y: vv }] });
      const late = vv.slice(n / 2), osc = Math.max(...late) - Math.min(...late) > 1, spiked = Math.max(...vv) - v0 > 1.5;
      T.out.textContent = `Fixed point at v = ${round(v0, 2)}, w = ${round(w0, 2)}: ${stable ? 'stable (filled)' : 'unstable (open)'}. ` +
        (osc ? 'The neuron fires repetitively: the trajectory settles onto a closed loop (a limit cycle).' : spiked ? 'One spike, then back to rest: the kick crossed the threshold region of the cubic.' : 'No spike: the kick decays back to rest.');
    },
  };

  /* ═══ Week 4: synapses and dendrites ═══ */
  const SYN = { ampa: { tr: 0.3, td: 3, E: 0 }, nmda: { tr: 2, td: 80, E: 0 }, gaba: { tr: 0.5, td: 10, E: -75 } };
  function synSim(s, count) {
    const p = SYN[s.type], dt = 0.05, tmax = 250, n = Math.round(tmax / dt), tauM = 20;
    const tp = p.tr * p.td / (p.td - p.tr) * Math.log(p.td / p.tr), norm = 1 / (Math.exp(-tp / p.td) - Math.exp(-tp / p.tr));
    const times = range(count, k => 20 + k * s.gap), V = [], G = [], t = [];
    let v = s.EL;
    for (let i = 0; i < n; i++) {
      const x = i * dt; let g = 0;
      for (const ts of times) if (x >= ts) g += norm * (Math.exp(-(x - ts) / p.td) - Math.exp(-(x - ts) / p.tr));
      g *= s.w;
      const B = s.type === 'nmda' ? 1 / (1 + Math.exp(-0.062 * v) * 1 / 3.57) : 1;
      if (i % 4 === 0) { t.push(x); V.push(v); G.push(g * B); }
      v += dt / tauM * (-(v - s.EL) - g * B * (v - p.E));
    }
    return { t, V, G };
  }
  TOOLS.synapse = {
    controls: [
      { k: 'type', type: 'select', label: 'Synapse', v: 'ampa', opts: [['ampa', 'Excitatory, fast (AMPA)'], ['nmda', 'Excitatory, slow (NMDA, Mg²⁺ block)'], ['gaba', 'Inhibitory (GABA-A, reversal −75 mV)']] },
      { k: 'count', type: 'range', label: 'Input spikes', min: 1, max: 8, step: 1, v: 1 },
      { k: 'gap', type: 'range', label: 'Interval between them', min: 2, max: 60, step: 1, v: 10, f: v => v + ' ms' },
      { k: 'w', type: 'range', label: 'Synaptic strength (× leak)', min: 0.05, max: 2, step: 0.05, v: 0.3 },
      { k: 'EL', type: 'range', label: 'Resting potential', min: -90, max: -30, step: 1, v: -70, f: v => v + ' mV' },
    ],
    canvases: [
      { id: 'v', label: 'Postsynaptic potential (mV): solid = this input; dashed = the single-spike response added up linearly', h: 220 },
      { id: 'g', label: 'Effective synaptic conductance (relative to the leak; includes the Mg²⁺ block for NMDA)', h: 120 },
    ],
    draw: (s, cv, T) => {
      const a = synSim(s, s.count), one = synSim(s, 1), step = a.t[1] - a.t[0];
      const lin = a.t.map((x, i) => { let d = 0; for (let k = 0; k < s.count; k++) { const j = i - Math.round(k * s.gap / step); if (j >= 0) d += one.V[j] - s.EL; } return s.EL + d; });
      const yl = span([a.V, lin, [s.EL - 1, s.EL + 1]]);
      plot(cv.v, { xlim: [0, 250], ylim: yl, xlabel: 'time (ms)', ylabel: 'mV', series: [{ x: a.t, y: lin, color: C.muted, dash: [5, 4] }, { x: a.t, y: a.V }] });
      plot(cv.g, { xlim: [0, 250], ylim: [0, Math.max(0.05, ...a.G) * 1.15], ny: 2, series: [{ x: a.t, y: a.G, color: C.c2 }] });
      const pk = a.V.reduce((b, v) => (Math.abs(v - s.EL) > Math.abs(b - s.EL) ? v : b), s.EL) - s.EL;
      const pkL = lin.reduce((b, v) => (Math.abs(v - s.EL) > Math.abs(b - s.EL) ? v : b), s.EL) - s.EL;
      const drive = SYN[s.type].E - s.EL;
      T.out.textContent = `Peak change ${pk >= 0 ? '+' : ''}${round(pk, 2)} mV` + (s.count > 1 ? ` (linear sum would give ${pkL >= 0 ? '+' : ''}${round(pkL, 2)} mV)` : '') +
        `. Driving force at rest: E_syn − V = ${round(drive, 0)} mV.`;
    },
  };

  function cableSim(s) {
    const L = 1000, N = 100, dx = L / N, d = s.d * 1e-4, Ri = 150, Cm = 1;
    const area = Math.PI * d * dx * 1e-4, cmp = Cm * area * 1e3, gm = area / s.Rm * 1e6, ga = (Math.PI * d * d / 4) / (Ri * dx * 1e-4) * 1e6; /* nF, µS */
    const somaA = 4 * Math.PI * (10e-4) ** 2, cS = Cm * somaA * 1e3, gS = somaA / s.Rm * 1e6;
    const M = N + 1, dt = 0.025, steps = 2400, V = new Float64Array(M), peak = new Float64Array(M);
    const syn = 1 + Math.min(N - 1, Math.round(s.x / dx)), cap = range(M, i => (i === 0 ? cS : cmp)), gl = range(M, i => (i === 0 ? gS : gm));
    const ts = [], vSyn = [], vSoma = [];
    const a = new Float64Array(M), b = new Float64Array(M), c = new Float64Array(M), r = new Float64Array(M);
    for (let k = 0; k < steps; k++) {
      const t = k * dt, I = t >= 1 ? 0.05 * ((t - 1) / 0.5) * Math.exp(1 - (t - 1) / 0.5) : 0; /* nA */
      for (let i = 0; i < M; i++) {
        const left = i > 0 ? ga : 0, right = i < M - 1 ? ga : 0;
        a[i] = -left; c[i] = -right; b[i] = cap[i] / dt + gl[i] + left + right; r[i] = cap[i] / dt * V[i] + (i === syn ? I : 0);
      }
      for (let i = 1; i < M; i++) { const m = a[i] / b[i - 1]; b[i] -= m * c[i - 1]; r[i] -= m * r[i - 1]; }
      V[M - 1] = r[M - 1] / b[M - 1];
      for (let i = M - 2; i >= 0; i--) V[i] = (r[i] - c[i] * V[i + 1]) / b[i];
      for (let i = 0; i < M; i++) if (V[i] > peak[i]) peak[i] = V[i];
      if (k % 4 === 0) { ts.push(t); vSyn.push(V[syn]); vSoma.push(V[0]); }
    }
    const lam = Math.sqrt(s.Rm * d / (4 * Ri)) * 1e4;
    return { ts, vSyn, vSoma, peak: Array.from(peak.subarray(1)), xs: range(N, i => (i + 0.5) * dx), lam, tau: s.Rm * Cm / 1000, syn };
  }
  TOOLS.cable = {
    controls: [
      { k: 'x', type: 'range', label: 'Synapse distance from soma', min: 0, max: 990, step: 10, v: 400, f: v => v + ' µm' },
      { k: 'd', type: 'range', label: 'Dendrite diameter', min: 0.5, max: 6, step: 0.1, v: 2, f: v => v + ' µm' },
      { k: 'Rm', type: 'range', label: 'Membrane resistivity', min: 2000, max: 50000, step: 1000, v: 20000, f: v => round(v / 1000, 0) + ' kΩ·cm²' },
    ],
    canvases: [
      { id: 't', label: 'Voltage at the synapse and at the soma after a brief synaptic current (mV)', h: 210 },
      { id: 'x', label: 'Peak depolarization along the 1-mm dendrite (soma at 0 µm; dashed = synapse)', h: 180 },
    ],
    draw: (s, cv, T) => {
      const o = cableSim(s), top = Math.max(...o.vSyn, 0.01) * 1.1;
      plot(cv.t, { xlim: [0, 60], ylim: [0, top], xlabel: 'time (ms)', ylabel: 'mV', series: [{ x: o.ts, y: o.vSyn, color: C.c2 }, { x: o.ts, y: o.vSoma }], legend: [['at synapse', C.c2], ['at soma', C.accent]] });
      plot(cv.x, { xlim: [0, 1000], ylim: [0, Math.max(...o.peak) * 1.1], xlabel: 'distance from soma (µm)', ylabel: 'mV', series: [{ x: o.xs, y: o.peak }], after: (c, X, Y) => vline(c, X, Y, s.x, 0, Math.max(...o.peak) * 1.1, C.muted) });
      const pS = Math.max(...o.vSyn), p0 = Math.max(...o.vSoma), tS = o.ts[o.vSyn.indexOf(pS)], t0 = o.ts[o.vSoma.indexOf(p0)];
      T.out.textContent = `Length constant λ = ${round(o.lam, 0)} µm, τ = ${round(o.tau, 0)} ms. Peak ${round(pS, 2)} mV at the synapse but ${round(p0, 3)} mV at the soma (${round(100 * p0 / pS, 0)}%), arriving ${round(t0 - tS, 1)} ms later.`;
    },
  };

  /* ═══ Week 5: spike trains ═══ */
  function poissonTrain(r, rate, tmax, tref = 0) {
    const out = []; if (rate <= 0) return out;
    const lam = tref > 0 ? 1 / Math.max(1e-6, 1 / rate - tref) : rate; let t = 0;
    for (;;) { t += tref - Math.log(1 - r()) / lam; if (t >= tmax) return out; out.push(t); }
  }
  TOOLS.poisson = {
    controls: [
      { k: 'rate', type: 'range', label: 'Firing rate', min: 1, max: 100, step: 1, v: 20, f: v => v + ' Hz' },
      { k: 'tref', type: 'range', label: 'Refractory period', min: 0, max: 20, step: 0.5, v: 0, f: v => v + ' ms' },
      { k: 'T', type: 'range', label: 'Counting window', min: 0.05, max: 2, step: 0.05, v: 1, f: v => v + ' s' },
      reseed,
    ],
    canvases: [
      { id: 'r', label: 'Spike trains on 30 trials (first 1 s)', h: 200 },
      { id: 'isi', label: 'Interspike intervals (ms): histogram; dashed = exponential with the same rate', half: true, h: 200 },
      { id: 'cnt', label: 'Spike counts in the window over 500 trials; dashed = Poisson distribution', half: true, h: 200 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), tr = s.tref / 1000, trains = range(30, () => poissonTrain(r, s.rate, 1, tr));
      raster(cv.r, trains, 1);
      const long = poissonTrain(r, s.rate, 200, tr), isi = long.slice(1).map((v, i) => 1000 * (v - long[i]));
      const hmax = Math.min(1000, 5000 / s.rate), nb = 40, w = hmax / nb, hc = new Array(nb).fill(0);
      isi.forEach(v => { const k = Math.floor(v / w); if (k < nb) hc[k]++; });
      const dens = hc.map(c => c / (isi.length * w)), ex = linspace(0, hmax, 100).map(x => s.rate / 1000 * Math.exp(-s.rate * x / 1000));
      plot(cv.isi, { xlim: [0, hmax], ylim: [0, Math.max(...dens, ...ex) * 1.15], xlabel: 'ISI (ms)', series: [{ x: range(nb, k => (k + 0.5) * w), y: dens, type: 'bars', w, alpha: 0.5 }, { x: linspace(0, hmax, 100), y: ex, color: C.ink, dash: [4, 3] }] });
      const counts = range(500, () => poissonTrain(r, s.rate, s.T, tr).length), m = mean(counts), vr = variance(counts);
      const maxc = Math.max(...counts) + 2, cx = range(maxc + 1, k => k), ch = cx.map(k => counts.filter(c => c === k).length / 500);
      let lp = Math.exp(-s.rate * s.T); const pp = cx.map(k => { const v = lp; lp *= s.rate * s.T / (k + 1); return v; });
      plot(cv.cnt, { xlim: [-0.5, maxc + 0.5], ylim: [0, Math.max(...ch, ...pp) * 1.15], xlabel: 'spike count', series: [{ x: cx, y: ch, type: 'bars', w: 1, alpha: 0.5, color: C.c2 }, { x: cx, y: pp, color: C.ink, dash: [4, 3] }] });
      const cvi = Math.sqrt(variance(isi)) / mean(isi);
      T.out.textContent = `Mean count ${round(m, 1)}, variance ${round(vr, 1)}: Fano factor = ${round(vr / m, 2)}. ISI coefficient of variation = ${round(cvi, 2)} (exactly Poisson: both 1).`;
    },
  };

  const psthRate = t => 5 + (t >= 0.27 ? 25 + 80 * Math.exp(-(t - 0.27) / 0.04) : 0) * (t < 0.77 ? 1 : 0);
  TOOLS.psth = {
    controls: [
      { k: 'n', type: 'range', label: 'Trials', min: 1, max: 300, step: 1, v: 20 },
      { k: 'method', type: 'select', label: 'Estimate', v: 'bins', opts: [['bins', 'Histogram (bins)'], ['gauss', 'Gaussian kernel']] },
      { k: 'w', type: 'range', label: 'Bin width / kernel width', min: 1, max: 150, step: 1, v: 20, f: v => v + ' ms' },
      reseed,
    ],
    canvases: [
      { id: 'r', label: 'Spike rasters (up to 40 trials shown); shaded = stimulus on', h: 180 },
      { id: 'p', label: 'Estimated firing rate (Hz); dashed = true rate', h: 220 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), dt = 0.001, n = 1000, rate = range(n, i => psthRate(i * dt));
      const trains = range(s.n, () => { const sp = []; for (let i = 0; i < n; i++) if (r() < rate[i] * dt) sp.push((i + r()) * dt); return sp; });
      raster(cv.r, trains.slice(0, 40), 1, { shade: [0.27, 0.77] });
      const cnt = new Float64Array(n); trains.forEach(tr => tr.forEach(t => { cnt[Math.min(n - 1, Math.floor(t / dt))]++; }));
      let est;
      if (s.method === 'bins') {
        const b = s.w; est = range(n, i => { const k0 = Math.floor(i / b) * b; let c = 0; for (let k = k0; k < Math.min(n, k0 + b); k++) c += cnt[k]; return c / (s.n * Math.min(b, n - k0) * dt); });
      } else {
        const sg = s.w, K = range(8 * sg + 1, j => Math.exp(-(((j - 4 * sg) / sg) ** 2) / 2));
        est = range(n, i => { let c = 0, z = 0; for (let j = 0; j < K.length; j++) { const k = i + j - 4 * sg; if (k >= 0 && k < n) { c += K[j] * cnt[k]; z += K[j]; } } return c / (s.n * dt * z); });
      }
      const t = range(n, i => (i + 0.5) * dt), rms = Math.sqrt(mean(est.map((v, i) => (v - rate[i]) ** 2)));
      plot(cv.p, { xlim: [0, 1], ylim: [0, Math.max(130, Math.min(400, Math.max(...est) * 1.05))], xlabel: 'time (s)', ylabel: 'Hz',
        series: [{ x: t, y: rate, color: C.ink, dash: [4, 3] }, { x: t, y: est, step: s.method === 'bins' }] });
      T.out.textContent = `${trains.reduce((a, tr) => a + tr.length, 0)} spikes in ${s.n} trial${s.n > 1 ? 's' : ''}. Root-mean-square error vs. the true rate: ${round(rms, 1)} Hz.`;
    },
  };

  /* ═══ Week 6: tuning and information ═══ */
  TOOLS.tuning = {
    controls: [
      { k: 'pd', type: 'range', label: 'True preferred direction', min: 0, max: 355, step: 5, v: 90, f: v => v + '°' },
      { k: 'kappa', type: 'range', label: 'Tuning sharpness κ', min: 0.2, max: 10, step: 0.1, v: 1.5 },
      { k: 'rmax', type: 'range', label: 'Peak rate', min: 10, max: 100, step: 5, v: 40, f: v => v + ' Hz' },
      { k: 'n', type: 'range', label: 'Trials per direction', min: 1, max: 40, step: 1, v: 5 },
      { k: 'T', type: 'range', label: 'Counting window', min: 0.1, max: 2, step: 0.1, v: 0.5, f: v => v + ' s' },
      reseed,
    ],
    canvases: [{ id: 't', label: 'Firing rate vs. movement direction: dots = trial means ± standard error, dashed = true tuning curve, solid = fitted cosine', h: 250 }],
    draw: (s, cv, T) => {
      const r = rng(T), base = 5, f = th => base + (s.rmax - base) * Math.exp(s.kappa * (Math.cos((th - s.pd) * TAU / 360) - 1));
      const dirs = range(8, k => k * 45), means = [], sems = [], X = [[], [], []], y = [];
      dirs.forEach(d => { const rates = range(s.n, () => poisson(r, f(d) * s.T) / s.T); means.push(mean(rates)); sems.push(Math.sqrt(variance(rates) / Math.max(1, s.n - 1))); rates.forEach(v => { X[0].push(1); X[1].push(Math.cos(d * TAU / 360)); X[2].push(Math.sin(d * TAU / 360)); y.push(v); }); });
      const [b0, b1, b2] = ridge(X.map(a => Float64Array.from(a)), y, 1e-9), pdHat = ((Math.atan2(b2, b1) * 360 / TAU) + 360) % 360;
      const th = linspace(0, 360, 181), top = Math.max(s.rmax, ...means.map((m, i) => m + sems[i])) * 1.15;
      const fitted = dirs.map(d => b0 + b1 * Math.cos(d * TAU / 360) + b2 * Math.sin(d * TAU / 360)), mm = mean(means);
      const r2 = 1 - means.reduce((a, m, i) => a + (m - fitted[i]) ** 2, 0) / means.reduce((a, m) => a + (m - mm) ** 2, 0);
      plot(cv.t, { xlim: [0, 360], ylim: [0, top], xticks: range(9, k => k * 45), xlabel: 'direction (°)', ylabel: 'Hz',
        series: [{ x: th, y: th.map(f), color: C.ink, dash: [4, 3] }, { x: th, y: th.map(d => b0 + b1 * Math.cos(d * TAU / 360) + b2 * Math.sin(d * TAU / 360)), color: C.c2 }, { x: dirs, y: means, type: 'dots', r: 4 }],
        after: (c, X, Y) => { c.strokeStyle = C.accent; c.lineWidth = 1.5; dirs.forEach((d, i) => seg(c, X(d), Y(means[i] - sems[i]), X(d), Y(means[i] + sems[i]))); } });
      let err = Math.abs(pdHat - s.pd) % 360; if (err > 180) err = 360 - err;
      T.out.textContent = `Cosine fit: preferred direction ${round(pdHat, 0)}° (error ${round(err, 0)}°), baseline ${round(b0, 1)} Hz, modulation depth ${round(Math.hypot(b1, b2), 1)} Hz. The cosine explains ${round(100 * r2, 0)}% of the variance of the means.`;
    },
  };

  TOOLS.info = {
    controls: [
      { k: 'ra', type: 'range', label: 'Rate for stimulus A', min: 0, max: 100, step: 1, v: 10, f: v => v + ' Hz' },
      { k: 'rb', type: 'range', label: 'Rate for stimulus B', min: 0, max: 100, step: 1, v: 30, f: v => v + ' Hz' },
      { k: 'T', type: 'range', label: 'Counting window', min: 10, max: 500, step: 10, v: 100, f: v => v + ' ms' },
      { k: 'n', type: 'range', label: 'Trials per stimulus (for the estimate)', min: 5, max: 1000, step: 5, v: 20 },
      reseed,
    ],
    canvases: [{ id: 'p', label: 'Spike-count distributions for the two stimuli: bars = exact (Poisson), dots = observed in the trials', h: 230 }],
    draw: (s, cv, T) => {
      const T_ = s.T / 1000, la = s.ra * T_, lb = s.rb * T_, maxn = Math.ceil(Math.max(la, lb) + 5 * Math.sqrt(Math.max(la, lb, 1)) + 3);
      const pois = l => { let p = Math.exp(-l); return range(maxn + 1, k => { const v = p; p *= l / (k + 1); return v; }); };
      const pa = pois(la), pb = pois(lb);
      const mi = (A, B) => { let I = 0; A.forEach((a, k) => { const b = B[k], m = (a + b) / 2; if (a > 0) I += 0.5 * a * Math.log2(a / m); if (b > 0) I += 0.5 * b * Math.log2(b / m); }); return I; };
      const r = rng(T), hist = l => { const c = new Array(maxn + 1).fill(0); for (let i = 0; i < s.n; i++) c[Math.min(maxn, poisson(r, l))]++; return c.map(v => v / s.n); };
      const ha = hist(la), hb = hist(lb), acc = 0.5 * pa.reduce((a, v, k) => a + Math.max(v, pb[k]), 0);
      const ks = range(maxn + 1, k => k);
      plot(cv.p, { xlim: [-0.6, maxn + 0.6], ylim: [0, Math.max(...pa, ...pb, ...ha, ...hb) * 1.15], xlabel: 'spike count',
        series: [{ x: ks.map(k => k - 0.2), y: pa, type: 'bars', w: 0.4, alpha: 0.45 }, { x: ks.map(k => k + 0.2), y: pb, type: 'bars', w: 0.4, alpha: 0.45, color: C.c2 },
          { x: ks.map(k => k - 0.2), y: ha, type: 'dots', r: 3 }, { x: ks.map(k => k + 0.2), y: hb, type: 'dots', r: 3, color: C.c2 }],
        legend: [['stimulus A', C.accent], ['stimulus B', C.c2]] });
      T.out.textContent = `Mutual information: exact ${round(mi(pa, pb), 3)} bits; estimated from ${s.n} trials per stimulus ${round(mi(ha, hb), 3)} bits. ` +
        `An ideal observer picks the right stimulus ${round(100 * acc, 1)}% of the time.`;
    },
  };

  /* ═══ Week 7: encoding models ═══ */
  const STA_L = 40, STA_DT = 5;
  const trueFilter = type => { const k = range(STA_L, j => { const t = j * STA_DT; return type === 'fast' ? (t / 15) * Math.exp(-t / 15) - 0.55 * (t / 35) * Math.exp(-t / 35) : (t / 40) * Math.exp(-t / 40); }); const nrm = Math.hypot(...k); return k.map(v => v / nrm); };
  TOOLS.sta = {
    controls: [
      { k: 'dur', type: 'range', label: 'Recording length', min: 10, max: 600, step: 10, v: 120, f: v => v + ' s' },
      { k: 'filt', type: 'select', label: 'Neuron’s true filter', v: 'fast', opts: [['fast', 'Biphasic (fast, transient)'], ['slow', 'Monophasic (slow, sustained)']] },
      { k: 'stim', type: 'select', label: 'Stimulus', v: 'white', opts: [['white', 'White noise'], ['pink', 'Correlated (smooth) noise']] },
      { k: 'white', type: 'check', label: 'Correct for stimulus correlations', v: false },
      reseed,
    ],
    canvases: [
      { id: 'k', label: 'Filter vs. time before the spike: dashed = true filter, solid = spike-triggered average (both scaled to unit length)', half: true, h: 230 },
      { id: 'nl', label: 'Nonlinearity: spike rate vs. the stimulus filtered by the estimate (dots), and the true curve', half: true, h: 230 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), n = Math.round(s.dur * 1000 / STA_DT), x = new Float64Array(n), k = trueFilter(s.filt);
      let prev = 0; for (let i = 0; i < n; i++) { const e = randn(r); prev = s.stim === 'pink' ? 0.85 * prev + Math.sqrt(1 - 0.85 ** 2) * e : e; x[i] = prev; }
      const gen = new Float64Array(n), spk = new Uint8Array(n);
      for (let i = STA_L; i < n; i++) { let g = 0; for (let j = 0; j < STA_L; j++) g += k[j] * x[i - j]; gen[i] = g; }
      const sdg = Math.sqrt(variance(Array.from(gen.subarray(STA_L)))) || 1;
      for (let i = STA_L; i < n; i++) spk[i] = poisson(r, 0.05 * Math.exp(1.5 * gen[i] / sdg));
      const sta = new Array(STA_L).fill(0); let ns = 0;
      for (let i = STA_L; i < n; i++) if (spk[i]) { ns += spk[i]; for (let j = 0; j < STA_L; j++) sta[j] += spk[i] * x[i - j]; }
      let est = sta.map(v => v / Math.max(1, ns));
      if (s.white) { const ac = range(STA_L, l => { let a = 0; for (let i = l; i < n; i++) a += x[i] * x[i - l]; return a / n; }); est = solve(range(STA_L, i => range(STA_L, j => ac[Math.abs(i - j)] + (i === j ? 0.05 : 0))), est); }
      const nrm = Math.hypot(...est) || 1; est = est.map(v => v / nrm);
      const lags = range(STA_L, j => -j * STA_DT);
      plot(cv.k, { xlim: [-(STA_L - 1) * STA_DT, 0], ylim: [-0.6, 0.6], xlabel: 'time before spike (ms)', series: [{ x: lags, y: k, color: C.ink, dash: [4, 3] }, { x: lags, y: est }] });
      const proj = new Float64Array(n); for (let i = STA_L; i < n; i++) { let g = 0; for (let j = 0; j < STA_L; j++) g += est[j] * x[i - j]; proj[i] = g; }
      const sd = Math.sqrt(variance(Array.from(proj.subarray(STA_L)))) || 1, nb = 15, lo = -3 * sd, w = 6 * sd / nb, cs = new Array(nb).fill(0), cc = new Array(nb).fill(0);
      for (let i = STA_L; i < n; i++) { const b = Math.floor((proj[i] - lo) / w); if (b >= 0 && b < nb) { cc[b]++; cs[b] += spk[i]; } }
      const bx = range(nb, b => lo + (b + 0.5) * w), rate = cs.map((v, b) => (cc[b] > 20 ? v / cc[b] * 1000 / STA_DT : NaN));
      const gx = linspace(lo, -lo, 100);
      plot(cv.nl, { xlim: [lo, -lo], ylim: [0, Math.max(10, ...rate.filter(Number.isFinite)) * 1.15], xlabel: 'filtered stimulus', ylabel: 'Hz',
        series: [{ x: gx, y: gx.map(g => 0.05 * Math.exp(1.5 * g / sd) * 1000 / STA_DT), color: C.ink, dash: [4, 3] }, { x: bx, y: rate, type: 'dots', r: 3.5 }] });
      T.out.textContent = `${ns} spikes. Similarity of the estimate to the true filter (cosine): ${round(est.reduce((a, v, j) => a + v * k[j], 0), 3)} (1 = identical shape).`;
    },
  };

  /* GLM with spike history: 2-ms bins, raised-cosine bases, Newton's method on the Poisson likelihood. */
  const G_DT = 2, G_KL = 30, G_HL = 50;
  const glmTrue = {
    k: range(G_KL, j => { const t = j * G_DT; return 0.5 * ((t / 8) * Math.exp(1 - t / 8) - 0.5 * (t / 20) * Math.exp(1 - t / 20)); }),
    h: { none: () => 0, refr: t => -8 * Math.exp(-t / 2), burst: t => -8 * Math.exp(-t / 1.5) + 1.6 * Math.exp(-(((t - 7) / 3) ** 2)), adapt: t => -8 * Math.exp(-t / 2) - 0.7 * Math.exp(-t / 50) },
  };
  function cosBasis(L, nb, logT) {
    const f = logT ? (j => Math.log(j * G_DT + 2)) : (j => j), a = f(0), b = f(L - 1), sp = (b - a) / (nb - 1);
    return range(nb, i => range(L, j => { const u = (f(j) - (a + i * sp)) * Math.PI / (2 * sp); return Math.abs(u) < Math.PI ? 0.5 * (1 + Math.cos(u)) : 0; }));
  }
  const KB = cosBasis(G_KL, 7, false), HB = cosBasis(G_HL, 7, true);
  function glmSimulate(x, hfun, r, b0 = Math.log(0.02 * G_DT)) {
    const n = x.length, y = new Uint8Array(n), hk = range(G_HL, j => hfun((j + 1) * G_DT));
    for (let i = 0; i < n; i++) {
      let g = b0; for (let j = 0; j < G_KL && j <= i; j++) g += glmTrue.k[j] * x[i - j];
      for (let j = 0; j < G_HL && j < i; j++) if (y[i - 1 - j]) g += hk[j];
      y[i] = r() < 1 - Math.exp(-Math.exp(g)) ? 1 : 0;
    }
    return y;
  }
  function glmDesign(x, y, useH) {
    const n = x.length, cols = [Float64Array.from({ length: n }, () => 1)];
    KB.forEach(bk => { const c = new Float64Array(n); for (let i = 0; i < n; i++) { let v = 0; for (let j = 0; j < G_KL && j <= i; j++) v += bk[j] * x[i - j]; c[i] = v; } cols.push(c); });
    if (useH) HB.forEach(bh => { const c = new Float64Array(n); for (let i = 0; i < n; i++) { let v = 0; for (let j = 0; j < G_HL && j < i; j++) if (y[i - 1 - j]) v += bh[j]; c[i] = v; } cols.push(c); });
    return cols;
  }
  function glmFit(cols, y, n) {
    const P = cols.length; let w = new Array(P).fill(0); w[0] = Math.log(Math.max(1e-3, mean(Array.from(y.subarray(0, n)))));
    for (let it = 0; it < 25; it++) {
      const g = new Array(P).fill(0), H = range(P, () => new Array(P).fill(0));
      for (let i = 0; i < n; i++) {
        let eta = 0; for (let p = 0; p < P; p++) eta += w[p] * cols[p][i];
        const mu = Math.exp(Math.min(eta, 20)), d = y[i] - mu;
        for (let p = 0; p < P; p++) { const xp = cols[p][i]; if (!xp) continue; g[p] += d * xp; const mx = mu * xp; for (let q = p; q < P; q++) H[p][q] += mx * cols[q][i]; }
      }
      for (let p = 0; p < P; p++) { for (let q = 0; q < p; q++) H[p][q] = H[q][p]; H[p][p] += 1e-3; }
      const step = solve(H, g); let mx = 0; step.forEach(v => { mx = Math.max(mx, Math.abs(v)); });
      const sc = mx > 2 ? 2 / mx : 1; w = w.map((v, p) => v + sc * step[p]);
      if (mx < 1e-4) break;
    }
    return w;
  }
  const glmLL = (cols, y, w, i0, i1) => { let ll = 0; for (let i = i0; i < i1; i++) { let eta = 0; for (let p = 0; p < w.length; p++) eta += w[p] * cols[p][i]; ll += y[i] * eta - Math.exp(Math.min(eta, 20)); } return ll; };
  TOOLS.glm = {
    controls: [
      { k: 'hist', type: 'select', label: 'Neuron’s spike-history effect', v: 'refr', opts: [['refr', 'Refractory'], ['burst', 'Bursting'], ['adapt', 'Refractory + slow adaptation'], ['none', 'None (Poisson)']] },
      { k: 'dur', type: 'select', label: 'Training data', v: 60, opts: [[20, '20 s'], [60, '60 s'], [180, '3 minutes']] },
      { k: 'useH', type: 'check', label: 'Include a spike-history term in the model', v: true },
      reseed,
    ],
    canvases: [
      { id: 'k', label: 'Stimulus filter: dashed = true, solid = fitted', half: true, h: 200 },
      { id: 'h', label: 'Spike-history effect as a gain on the firing rate (1 = no effect): dashed = true, solid = fitted', half: true, h: 200 },
      { id: 'r', label: 'Responses to the same 1-s stimulus: 10 trials of the real neuron (top) and 10 from the fitted model (bottom)', h: 230 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), hfun = glmTrue.h[s.hist], ntr = Math.round(s.dur * 1000 / G_DT), nte = Math.round(20000 / G_DT), n = ntr + nte;
      const x = Float64Array.from({ length: n }, () => randn(r)), y = glmSimulate(x, hfun, r), cols = glmDesign(x, y, s.useH), w = glmFit(cols, y, ntr);
      const homog = Math.log(Math.max(1e-6, mean(Array.from(y.subarray(0, ntr))))), nsp = y.subarray(ntr).reduce((a, v) => a + v, 0);
      const ll0 = range(nte, i => y[ntr + i] * homog - Math.exp(homog)).reduce((a, v) => a + v, 0), bits = (glmLL(cols, y, w, ntr, n) - ll0) / (Math.max(1, nsp) * Math.LN2);
      const kfit = range(G_KL, j => KB.reduce((a, b, i) => a + w[1 + i] * b[j], 0)), lags = range(G_KL, j => -j * G_DT);
      plot(cv.k, { xlim: [-(G_KL - 1) * G_DT, 0], ylim: span([glmTrue.k, kfit]), xlabel: 'time before (ms)', series: [{ x: lags, y: glmTrue.k, color: C.ink, dash: [4, 3] }, { x: lags, y: kfit }] });
      const ht = range(G_HL, j => (j + 1) * G_DT), hfit = range(G_HL, j => (s.useH ? HB.reduce((a, b, i) => a + w[1 + KB.length + i] * b[j], 0) : 0));
      const gt = ht.map(t => Math.exp(hfun(t))), gf = hfit.map(Math.exp);
      plot(cv.h, { xlim: [0, G_HL * G_DT], ylim: [0, Math.max(2, ...gt, ...gf) * 1.1], xlabel: 'time after a spike (ms)', series: [{ x: ht, y: gt, color: C.ink, dash: [4, 3] }, { x: ht, y: gf }] });
      const frozen = Float64Array.from({ length: 500 }, () => randn(r)), real = range(10, () => glmSimulate(frozen, hfun, r));
      const modelH = t => { const j = Math.round(t / G_DT) - 1; return j >= 0 && j < G_HL ? hfit[j] : 0; };
      const kSave = glmTrue.k; glmTrue.k = kfit; const model = range(10, () => glmSimulate(frozen, modelH, r, w[0])); glmTrue.k = kSave;
      const toTimes = yy => { const o = []; yy.forEach((v, i) => { if (v) o.push(i * G_DT / 1000); }); return o; };
      raster(cv.r, [...real.map(toTimes), ...model.map(toTimes)], 1, { divider: 10, colorOf: k => (k < 10 ? C.ink : C.accent) });
      const viol = model.reduce((a, yy) => { let c = 0, last = -99; yy.forEach((v, i) => { if (v) { if (i - last <= 1) c++; last = i; } }); return a + c; }, 0);
      T.out.textContent = `Held-out data: the model gains ${round(bits, 2)} bits per spike over a constant rate. Model spikes within 2 ms of the previous one (10 trials): ${viol}.`;
    },
  };

  /* ═══ Week 8: networks and plasticity ═══ */
  const WC = { aE: 1.3, thE: 4, aI: 2, thI: 3.7, wEI: 12, wIE: 15, wII: 3 };
  const sig = (x, a, th) => 1 / (1 + Math.exp(-a * (x - th))) - 1 / (1 + Math.exp(a * th));
  TOOLS.ei = {
    controls: [
      { k: 'P', type: 'range', label: 'External drive to E', min: 0, max: 4, step: 0.05, v: 1.5 },
      { k: 'wEE', type: 'range', label: 'E → E strength', min: 8, max: 20, step: 0.5, v: 16 },
      { k: 'tI', type: 'range', label: 'Inhibitory time constant', min: 2, max: 40, step: 1, v: 10, f: v => v + ' ms' },
    ],
    canvases: [
      { id: 't', label: 'Activity of the excitatory (E) and inhibitory (I) populations (Wilson–Cowan model)', half: true, h: 260 },
      { id: 'pp', label: 'The same activity in the E–I plane: a loop means a rhythm', half: true, square: true, h: 260 },
    ],
    draw: (s, cv, T) => {
      const dt = 0.05, tmax = 400, n = tmax / dt, tE = 10; let E = 0.1, I = 0.05; const t = [], es = [], is = [];
      for (let i = 0; i < n; i++) {
        if (i % 10 === 0) { t.push(i * dt); es.push(E); is.push(I); }
        const dE = (-E + (1 - E) * sig(s.wEE * E - WC.wEI * I + s.P, WC.aE, WC.thE)) / tE, dI = (-I + (1 - I) * sig(WC.wIE * E - WC.wII * I, WC.aI, WC.thI)) / s.tI;
        E += dt * dE; I += dt * dI;
      }
      plot(cv.t, { xlim: [0, tmax], ylim: [0, 0.55], xlabel: 'time (ms)', series: [{ x: t, y: es }, { x: t, y: is, color: C.c2 }], legend: [['E', C.accent], ['I', C.c2]] });
      plot(cv.pp, { xlim: [0, 0.55], ylim: [0, 0.55], xlabel: 'E', ylabel: 'I', series: [{ x: es, y: is }] });
      const half = es.slice(es.length / 2), amp = Math.max(...half) - Math.min(...half);
      let peaks = []; for (let i = es.length / 2 + 1; i < es.length - 1; i++) if (es[i] > es[i - 1] && es[i] >= es[i + 1] && es[i] > Math.min(...half) + amp / 2) peaks.push(t[i]);
      const f = peaks.length > 1 ? 1000 * (peaks.length - 1) / (peaks[peaks.length - 1] - peaks[0]) : 0;
      T.out.textContent = amp > 0.02 && f ? `The network oscillates at about ${round(f, 0)} Hz: excitation builds, recruits inhibition, which shuts it down, and the cycle repeats.` : `The network settles to steady activity (E = ${round(es[es.length - 1], 3)}, I = ${round(is[is.length - 1], 3)}).`;
    },
  };

  function stdpSim(s, r) {
    const N = 100, half = 50, rate = 10, dt = 1, steps = Math.round(s.dur * 1000), gmax = 0.1, tauEx = 5, tauM = 20;
    const w = new Float64Array(N).fill(gmax * 0.5), Pre = new Float64Array(N), Aplus = 0.005 * gmax, Aminus = Aplus * s.ratio, tp = 20, tm = 20;
    let v = -70, gEx = 0, Post = 0, nPost = 0; const hist = [], c = s.c, dp = Math.exp(-dt / tp), dm = Math.exp(-dt / tm), de = Math.exp(-dt / tauEx);
    for (let k = 0; k < steps; k++) {
      const common = r() < rate * dt / 1000;
      let spikeInput = 0;
      for (let i = 0; i < N; i++) {
        const fire = i < half ? (c > 0 && common ? r() < Math.sqrt(c) : r() < rate * dt / 1000 * (1 - Math.sqrt(c))) || false : r() < rate * dt / 1000;
        Pre[i] *= dp;
        if (fire) { spikeInput += w[i]; Pre[i] += Aplus; w[i] = Math.max(0, w[i] - Post * 1); }
      }
      gEx = gEx * de + spikeInput;
      v += dt / tauM * (-(v + 70) - gEx * v);
      Post *= dm;
      if (v >= -54) { v = -60; nPost++; Post += Aminus; for (let i = 0; i < N; i++) w[i] = Math.min(gmax, w[i] + Pre[i]); }
      if (k % 1000 === 0) hist.push(Array.from(w, x => x / gmax));
    }
    return { hist, rate: nPost / s.dur, w: Array.from(w, x => x / gmax) };
  }
  TOOLS.stdp = {
    controls: [
      { k: 'c', type: 'range', label: 'Correlation within group 1', min: 0, max: 0.5, step: 0.01, v: 0.2 },
      { k: 'ratio', type: 'range', label: 'Depression / potentiation (A₋/A₊)', min: 0.8, max: 1.6, step: 0.05, v: 1.3 },
      { k: 'dur', type: 'range', label: 'Simulated time', min: 10, max: 300, step: 10, v: 200, f: v => v + ' s' },
      reseed,
    ],
    canvases: [
      { id: 'win', label: 'STDP rule: weight change vs. timing (post − pre): pre-before-post strengthens, post-before-pre weakens', half: true, h: 220 },
      { id: 'w', label: 'Weights of 100 inputs over time (fraction of maximum): orange = correlated group 1, teal = independent group 2', half: true, h: 220 },
      { id: 'f', label: 'Final weights by input', h: 140 },
    ],
    draw: (s, cv, T) => {
      const dts = linspace(-80, 80, 161);
      plot(cv.win, { xlim: [-80, 80], ylim: [-1.6, 1.2], xlabel: 'post − pre (ms)', series: [{ x: dts, y: dts.map(d => (d > 0 ? Math.exp(-d / 20) : d < 0 ? -s.ratio * Math.exp(d / 20) : 0)) }] });
      const o = stdpSim(s, rng(T)), tt = range(o.hist.length, k => k);
      plot(cv.w, { xlim: [0, Math.max(1, o.hist.length - 1)], ylim: [0, 1], xlabel: 'time (s)',
        series: range(100, i => ({ x: tt, y: o.hist.map(h => h[i]), color: i < 50 ? C.accent : C.c2, width: 0.8, alpha: 0.45 })) });
      plot(cv.f, { xlim: [-0.5, 99.5], ylim: [0, 1], xlabel: 'input', ny: 2, series: [{ x: range(50, i => i), y: o.w.slice(0, 50), type: 'bars', w: 1, alpha: 0.6 }, { x: range(50, i => i + 50), y: o.w.slice(50), type: 'bars', w: 1, alpha: 0.6, color: C.c2 }] });
      T.out.textContent = `Mean final weight: group 1 ${round(mean(o.w.slice(0, 50)), 2)}, group 2 ${round(mean(o.w.slice(50)), 2)}. The output neuron fires at ${round(o.rate, 1)} Hz.`;
    },
  };

  /* ═══ Week 9: population codes ═══ */
  const prefs = (N, mode, r) => range(N, i => (mode === 'uniform' ? i * 360 / N : mode === 'random' ? 360 * r() : (i % 2 ? 60 : 0) + 40 * (r() - 0.5) + 360) % 360);
  TOOLS.popvec = {
    controls: [
      { k: 'N', type: 'range', label: 'Neurons', min: 4, max: 200, step: 1, v: 16 },
      { k: 'dir', type: 'range', label: 'True direction', min: 0, max: 355, step: 5, v: 120, f: v => v + '°' },
      { k: 'T', type: 'range', label: 'Counting window', min: 0.02, max: 1, step: 0.02, v: 0.2, f: v => round(v * 1000, 0) + ' ms' },
      { k: 'mode', type: 'select', label: 'Preferred directions', v: 'uniform', opts: [['uniform', 'Evenly spaced'], ['random', 'Random'], ['clustered', 'Clustered near 0° and 60°']] },
      reseed,
    ],
    canvases: [
      { id: 'v', label: 'One trial: each neuron votes along its preferred direction, weighted by its response (thin lines); the sum is the population vector (thick). Dashed = true direction', half: true, square: true, h: 280 },
      { id: 'e', label: 'Decoded vs. true direction, 10 trials at each of 36 directions (diagonal = perfect)', half: true, h: 280 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), pd = prefs(s.N, s.mode, rng(T, 8)), b = 20, m = 15, rad = d => d * TAU / 360;
      const decode = dir => { let x = 0, y = 0; const v = pd.map(p => { const c = poisson(r, (b + m * Math.cos(rad(dir - p))) * s.T) / s.T, wt = (c - b) / m; x += wt * Math.cos(rad(p)); y += wt * Math.sin(rad(p)); return wt; }); return { ang: ((Math.atan2(y, x) * 360 / TAU) + 360) % 360, x, y, v }; };
      const one = decode(s.dir), sc = 1 / Math.max(1, Math.hypot(one.x, one.y));
      plot(cv.v, { xlim: [-1.2, 1.2], ylim: [-1.2, 1.2], xticks: [], yticks: [],
        after: (c, X, Y) => {
          c.strokeStyle = C.rule; c.beginPath(); c.arc(X(0), Y(0), X(1) - X(0), 0, TAU); c.stroke();
          c.lineWidth = 1; c.globalAlpha = 0.6; pd.forEach((p, i) => { c.strokeStyle = one.v[i] >= 0 ? C.c2 : C.c3; seg(c, X(0), Y(0), X(sc * one.v[i] * Math.cos(rad(p))), Y(sc * one.v[i] * Math.sin(rad(p)))); }); c.globalAlpha = 1;
          c.setLineDash([5, 4]); c.strokeStyle = C.ink; c.lineWidth = 1.5; seg(c, X(0), Y(0), X(Math.cos(rad(s.dir))), Y(Math.sin(rad(s.dir)))); c.setLineDash([]);
          c.strokeStyle = C.accent; c.lineWidth = 3; seg(c, X(0), Y(0), X(sc * one.x), Y(sc * one.y));
        } });
      const xs = [], ys = []; let errs = [];
      for (let d = 0; d < 360; d += 10) for (let k = 0; k < 10; k++) { const a = decode(d).ang; let e = a - d; e = ((e + 540) % 360) - 180; xs.push(d); ys.push(d + e); errs.push(e); }
      plot(cv.e, { xlim: [0, 360], ylim: [-60, 420], xticks: range(5, k => k * 90), yticks: range(5, k => k * 90), xlabel: 'true (°)', ylabel: 'decoded (°)',
        series: [{ x: [0, 360], y: [0, 360], color: C.muted, dash: [4, 3] }, { x: xs, y: ys, type: 'dots', r: 2, alpha: 0.5 }] });
      const clean = dir => { let x = 0, y = 0; pd.forEach(p => { const wt = Math.cos(rad(dir - p)); x += wt * Math.cos(rad(p)); y += wt * Math.sin(rad(p)); }); const e = Math.atan2(y, x) * 360 / TAU - dir; return ((e + 540) % 360) - 180; };
      const bias = Math.sqrt(mean(range(72, d => clean(d * 5) ** 2)));
      T.out.textContent = `This trial decodes ${round(one.ang, 0)}° (true ${s.dir}°). Over all trials: mean absolute error ${round(mean(errs.map(Math.abs)), 1)}°, systematic bias ${round(bias, 1)}° (root-mean-square over directions, without noise).`;
    },
  };

  TOOLS.bayesdec = {
    controls: [
      { k: 'N', type: 'range', label: 'Neurons', min: 4, max: 128, step: 1, v: 32 },
      { k: 'kappa', type: 'range', label: 'Tuning sharpness κ', min: 0.5, max: 10, step: 0.1, v: 2 },
      { k: 'T', type: 'range', label: 'Counting window', min: 0.01, max: 0.5, step: 0.01, v: 0.1, f: v => round(v * 1000, 0) + ' ms' },
      { k: 'dir', type: 'range', label: 'True stimulus', min: 0, max: 355, step: 5, v: 180, f: v => v + '°' },
      reseed,
    ],
    canvases: [
      { id: 'c', label: 'One trial: spike counts of each neuron, arranged by its preferred stimulus (dashed = expected counts)', half: true, h: 230 },
      { id: 'p', label: 'Posterior probability of the stimulus given those counts (flat prior); dashed = truth', half: true, h: 230 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), pd = range(s.N, i => i * 360 / s.N), rad = d => d * TAU / 360, base = 2, rmax = 40;
      const f = (th, p) => base + (rmax - base) * Math.exp(s.kappa * (Math.cos(rad(th - p)) - 1)), grid = range(360, d => d);
      const logF = grid.map(th => pd.map(p => Math.log(f(th, p)))), sumF = grid.map(th => pd.reduce((a, p) => a + f(th, p), 0) * s.T);
      const decodeML = counts => { let best = 0, bl = -Infinity; const lp = grid.map((th, g) => { let l = -sumF[g]; counts.forEach((c, i) => { l += c * logF[g][i]; }); if (l > bl) { bl = l; best = th; } return l; }); return { best, lp, bl }; };
      const counts = pd.map(p => poisson(r, f(s.dir, p) * s.T)), one = decodeML(counts);
      const post = one.lp.map(l => Math.exp(l - one.bl)), Z = post.reduce((a, v) => a + v, 0);
      plot(cv.c, { xlim: [-5, 365], ylim: [0, Math.max(3, ...counts) * 1.15], xticks: range(5, k => k * 90), xlabel: 'preferred stimulus (°)',
        series: [{ x: pd, y: counts, type: 'stem', color: C.c2 }, { x: grid, y: grid.map(p => f(s.dir, p) * s.T), color: C.ink, dash: [4, 3] }] });
      plot(cv.p, { xlim: [0, 360], ylim: [0, Math.max(...post) / Z * 1.15], xticks: range(5, k => k * 90), xlabel: 'stimulus (°)',
        series: [{ x: grid, y: post.map(v => v / Z) }], after: (c, X, Y) => vline(c, X, Y, s.dir, 0, Math.max(...post) / Z * 1.15, C.ink) });
      const fp = (th, p) => -(rmax - base) * Math.exp(s.kappa * (Math.cos(rad(th - p)) - 1)) * s.kappa * Math.sin(rad(th - p)) * TAU / 360;
      const FI = s.T * pd.reduce((a, p) => a + fp(s.dir, p) ** 2 / f(s.dir, p), 0), crb = 1 / Math.sqrt(FI);
      const errML = [], errPV = [];
      for (let k = 0; k < 200; k++) {
        const cts = pd.map(p => poisson(r, f(s.dir, p) * s.T)); let e = decodeML(cts).best - s.dir; errML.push(((e + 540) % 360) - 180);
        let x = 0, y = 0; cts.forEach((c, i) => { x += c * Math.cos(rad(pd[i])); y += c * Math.sin(rad(pd[i])); }); e = Math.atan2(y, x) * 360 / TAU - s.dir; errPV.push(((e + 540) % 360) - 180);
      }
      const sd = a => Math.sqrt(mean(a.map(v => v * v)));
      T.out.textContent = `Over 200 trials, error SD: maximum likelihood ${round(sd(errML), 1)}°, population vector ${round(sd(errPV), 1)}°. Cramér–Rao bound from the Fisher information: ${round(crb, 1)}°.`;
    },
  };

  /* ═══ Week 10: decoding behavior ═══ */
  TOOLS.lindec = {
    controls: [
      { k: 'N', type: 'range', label: 'Neurons recorded', min: 2, max: 100, step: 1, v: 40 },
      { k: 'train', type: 'range', label: 'Training data', min: 5, max: 120, step: 5, v: 60, f: v => v + ' s' },
      { k: 'bin', type: 'range', label: 'Bin width', min: 20, max: 300, step: 10, v: 50, f: v => v + ' ms' },
      { k: 'lags', type: 'range', label: 'Past bins used', min: 1, max: 3, step: 1, v: 1 },
      reseed,
    ],
    canvases: [
      { id: 'v', label: 'Horizontal hand velocity on held-out data: dashed = true, solid = decoded from spikes', h: 200 },
      { id: 'p', label: 'Hand path over 10 s, integrated from the velocity: dashed = true, solid = decoded', half: true, square: true, h: 260 },
      { id: 'n', label: 'Held-out accuracy (R²) vs. number of neurons, at the current settings', half: true, h: 260 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), fine = 0.01, per = Math.round(s.bin / 10), dt = per * fine, ntr = Math.round(s.train / dt), nte = Math.round(30 / dt), n = ntr + nte, nf = n * per;
      const a = Math.exp(-fine / 0.3), vx = new Float64Array(nf), vy = new Float64Array(nf);
      for (let i = 1; i < nf; i++) { vx[i] = a * vx[i - 1] + Math.sqrt(1 - a * a) * randn(r); vy[i] = a * vy[i - 1] + Math.sqrt(1 - a * a) * randn(r); }
      const binMean = v => range(n, i => { let m = 0; for (let q = 0; q < per; q++) m += v[i * per + q]; return m / per; }), bx = binMean(vx), by = binMean(vy);
      const Nmax = 100, pd = range(Nmax, () => TAU * r()), gains = range(Nmax, () => 5 + 10 * r());
      const cnt = range(Nmax, j => { const c = Math.cos(pd[j]), sn = Math.sin(pd[j]); return Float64Array.from({ length: n }, (_, i) => { let lam = 0; for (let q = 0; q < per; q++) { const f = i * per + q; lam += Math.max(0, 15 + gains[j] * (c * vx[f] + sn * vy[f])); } return poisson(r, lam * fine); }); });
      const tx = Array.from(vx.subarray(ntr * per)), ty = Array.from(vy.subarray(ntr * per));
      const fit = N => {
        const X = [Float64Array.from({ length: n }, () => 1)];
        for (let j = 0; j < N; j++) for (let l = 0; l < s.lags; l++) X.push(Float64Array.from({ length: n }, (_, i) => (i - l >= 0 ? cnt[j][i - l] : 0)));
        const idx = range(ntr, i => i), wx = ridge(X, bx, 1e-4, idx), wy = ridge(X, by, 1e-4, idx);
        const pr = w => range(nte, i => X.reduce((acc, col, q) => acc + w[q] * col[ntr + i], 0)), hold = p => range(nte * per, f => p[Math.floor(f / per)]);
        const hx = hold(pr(wx)), hy = hold(pr(wy)), r2 = (p, t) => 1 - p.reduce((acc, v, i) => acc + (v - t[i]) ** 2, 0) / (variance(t) * t.length);
        return { hx, hy, r2: (r2(hx, tx) + r2(hy, ty)) / 2 };
      };
      const o = fit(s.N), show = Math.min(tx.length, 1000), t = range(show, i => i * fine);
      plot(cv.v, { xlim: [0, 10], ylim: [-3.5, 3.5], xlabel: 'time (s)', series: [{ x: t, y: tx.slice(0, show), color: C.ink, dash: [4, 3] }, { x: t, y: o.hx.slice(0, show) }] });
      const integ = v => { let c = 0; return v.slice(0, show).map(x => (c += x * fine)); };
      const P = [integ(tx), integ(ty), integ(o.hx), integ(o.hy)], lim = Math.max(1, ...P.flat().map(Math.abs)) * 1.1;
      plot(cv.p, { xlim: [-lim, lim], ylim: [-lim, lim], xticks: [], yticks: [], series: [{ x: P[0], y: P[1], color: C.ink, dash: [4, 3] }, { x: P[2], y: P[3] }] });
      const Ns = [2, 5, 10, 20, 50, 100].filter(k => k * s.lags < ntr / 3), r2s = Ns.map(k => fit(k).r2);
      plot(cv.n, { xlim: [Math.log10(2), Math.log10(100)], ylim: [Math.min(0, ...r2s), 1], xticks: [2, 5, 10, 20, 50, 100].map(Math.log10), xfmt: v => round(10 ** v, 0), xlabel: 'neurons',
        series: [{ x: Ns.map(Math.log10), y: r2s, color: C.c2 }, { x: Ns.map(Math.log10), y: r2s, type: 'dots', r: 3, color: C.c2 }], after: (c, X, Y) => { c.fillStyle = C.accent; c.beginPath(); c.arc(X(Math.log10(s.N)), Y(o.r2), 4.5, 0, TAU); c.fill(); } });
      T.out.textContent = `Held-out R² = ${round(o.r2, 2)}, scored every 10 ms with the decoder's output updated once per ${s.bin}-ms bin. ${s.lags * s.N + 1} weights per velocity component, ${ntr} training bins.`;
    },
  };

  TOOLS.pca = {
    controls: [
      { k: 'N', type: 'range', label: 'Neurons', min: 10, max: 100, step: 5, v: 50 },
      { k: 'dims', type: 'select', label: 'Hidden dynamics', v: 3, opts: [[1, '1-D: a shared ramp'], [2, '2-D: a rotation'], [3, '3-D: rotation + ramp']] },
      { k: 'trials', type: 'range', label: 'Trials averaged per condition', min: 1, max: 50, step: 1, v: 10 },
      reseed,
    ],
    canvases: [
      { id: 's', label: 'Variance explained by each principal component (%)', half: true, h: 250 },
      { id: 't', label: 'Population trajectories of 8 conditions in the plane of PC1 and PC2 (ring = start)', half: true, square: true, h: 250 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), nt = 50, dt = 0.02, nc = 8, load = range(s.N, () => range(3, () => randn(r)));
      const latent = (c, k) => { const ph = c * TAU / nc, t = k * dt; const rot = [Math.cos(ph + 6 * t) * Math.min(1, t * 4), Math.sin(ph + 6 * t) * Math.min(1, t * 4)], ramp = 2 * t - 0.5;
        return s.dims === 1 ? [0, 0, ramp * 2] : s.dims === 2 ? [rot[0], rot[1], 0] : [rot[0], rot[1], ramp]; };
      const rows = [];
      for (let c = 0; c < nc; c++) for (let k = 0; k < nt; k++) { const z = latent(c, k); rows.push(load.map(l => { const lam = Math.max(0, 10 + 6 * (l[0] * z[0] + l[1] * z[1] + l[2] * z[2])) * 0.1; let sum = 0; for (let q = 0; q < s.trials; q++) sum += poisson(r, lam); return sum / (s.trials * 0.1); })); }
      const P = pca(rows, 10), ve = P.vals.map(v => 100 * v / P.total);
      plot(cv.s, { xlim: [0.4, 10.6], ylim: [0, Math.max(...ve) * 1.15], xticks: range(10, k => k + 1), xlabel: 'component', series: [{ x: range(10, k => k + 1), y: ve, type: 'bars', w: 0.7, alpha: 0.6 }] });
      const xs = P.proj.map(p => p[0]), ys = P.proj.map(p => p[1]), lim = Math.max(...xs.map(Math.abs), ...ys.map(Math.abs)) * 1.1 || 1, cols = [C.accent, C.c2, C.c3, C.ink];
      plot(cv.t, { xlim: [-lim, lim], ylim: [-lim, lim], xticks: [], yticks: [], xlabel: 'PC1', ylabel: 'PC2',
        series: range(nc, c => ({ x: xs.slice(c * nt, c * nt + nt), y: ys.slice(c * nt, c * nt + nt), color: cols[c % 4], width: 1.4 })),
        after: (c, X, Y) => range(nc, k => { c.strokeStyle = cols[k % 4]; c.beginPath(); c.arc(X(xs[k * nt]), Y(ys[k * nt]), 3.5, 0, TAU); c.stroke(); }) });
      const top = n => round(ve.slice(0, n).reduce((a, v) => a + v, 0), 0);
      T.out.textContent = `${s.N} neurons, but the first 3 components hold ${top(3)}% of the variance (first 2: ${top(2)}%; first 1: ${top(1)}%).`;
    },
  };

  /* ═══ Week 11: from recordings to spikes ═══ */
  const UNITS = [{ A: 90, B: 25, s1: 0.18, s2: 0.45, d: 0.45, rate: 8 }, { A: 60, B: 35, s1: 0.28, s2: 0.6, d: 0.7, rate: 15 }, { A: 45, B: 8, s1: 0.12, s2: 0.3, d: 0.3, rate: 25 }];
  const wave = (u, t) => -u.A * Math.exp(-((t / u.s1) ** 2)) + u.B * Math.exp(-(((t - u.d) / u.s2) ** 2));
  function kmeans(pts, k, r) {
    const cents = [pts[Math.floor(r() * pts.length)]];
    while (cents.length < k) { const d = pts.map(p => Math.min(...cents.map(c => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2))), tot = d.reduce((a, v) => a + v, 0); let u = r() * tot, i = 0; while (i < d.length - 1 && (u -= d[i]) > 0) i++; cents.push(pts[i]); }
    let lab = pts.map(() => 0);
    for (let it = 0; it < 30; it++) {
      lab = pts.map(p => { let b = 0, bd = Infinity; cents.forEach((c, j) => { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2; if (d < bd) { bd = d; b = j; } }); return b; });
      for (let j = 0; j < k; j++) { const m = pts.filter((_, i) => lab[i] === j); if (m.length) cents[j] = [mean(m.map(p => p[0])), mean(m.map(p => p[1]))]; }
    }
    return lab;
  }
  TOOLS.sorting = {
    controls: [
      { k: 'noise', type: 'range', label: 'Noise level', min: 2, max: 40, step: 1, v: 10, f: v => v + ' µV' },
      { k: 'th', type: 'range', label: 'Threshold (× noise estimate)', min: 2, max: 8, step: 0.25, v: 4 },
      { k: 'k', type: 'range', label: 'Clusters', min: 1, max: 5, step: 1, v: 3 },
      reseed,
    ],
    canvases: [
      { id: 'tr', label: 'First 100 ms of the recording (µV), the threshold (dashed) and the detected spikes, colored by cluster', h: 170 },
      { id: 'w', label: 'Detected waveforms by cluster (1.6 ms each)', half: true, h: 250 },
      { id: 'f', label: 'Waveforms projected on their first two principal components, colored by cluster', half: true, square: true, h: 250 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), fs = 20, dur = 4000, n = dur * fs, x = new Float64Array(n), truth = [];
      for (let i = 1; i < n; i++) x[i] = 0.6 * x[i - 1] + 0.8 * s.noise * randn(r);
      UNITS.forEach((u, ui) => { let t = 5; for (;;) { t += 2 - Math.log(1 - r()) * 1000 / u.rate; if (t > dur - 5) break; truth.push([t, ui]); const i0 = Math.round(t * fs); for (let j = -20; j < 40; j++) x[i0 + j] += wave(u, j / fs); } });
      const med = a => { const b = Float64Array.from(a).sort(); return b[b.length >> 1]; }, sigma = med(x.map(Math.abs)) / 0.6745, thr = -s.th * sigma;
      const det = []; for (let i = 20; i < n - 40; i++) if (x[i] < thr && x[i - 1] >= thr) { let m = i; for (let j = i; j < i + 20; j++) if (x[j] < x[m]) m = j; det.push(m); i = m + 20; }
      const W = det.map(i => range(32, j => x[i - 10 + j]));
      const pc = det.length > 3 ? pca(W, 2) : { proj: W.map(() => [0, 0]) }, k = Math.min(s.k, Math.max(1, det.length)), lab = det.length ? kmeans(pc.proj, k, rng(T, 5)) : [];
      const cols = [C.accent, C.c2, C.c3, C.ink, C.muted], show = 100 * fs;
      plot(cv.tr, { xlim: [0, 100], ylim: [-140, 70], xlabel: 'time (ms)', series: [{ x: range(show, i => i / fs), y: Array.from(x.subarray(0, show)), color: C.muted, width: 1 }],
        after: (c, X, Y) => { hline(c, X, Y, thr, 0, 100, C.ink); det.forEach((i, q) => { if (i < show) { c.fillStyle = cols[lab[q]]; c.beginPath(); c.arc(X(i / fs), Y(x[i]) + 8, 3.5, 0, TAU); c.fill(); } }); } });
      const wt = range(32, j => (j - 10) / fs);
      plot(cv.w, { xlim: [wt[0], wt[31]], ylim: [-170, 80], xlabel: 'ms', series: W.slice(0, 300).map((w, q) => ({ x: wt, y: w, color: cols[lab[q]], width: 0.8, alpha: 0.35 })) });
      const pxs = pc.proj.map(p => p[0]), pys = pc.proj.map(p => p[1]), lim = Math.max(1, ...pxs.map(Math.abs), ...pys.map(Math.abs)) * 1.1;
      plot(cv.f, { xlim: [-lim, lim], ylim: [-lim, lim], xticks: [], yticks: [], xlabel: 'PC1', ylabel: 'PC2', after: (c, X, Y) => pc.proj.forEach((p, q) => { c.fillStyle = cols[lab[q]]; c.globalAlpha = 0.6; c.beginPath(); c.arc(X(p[0]), Y(p[1]), 2.2, 0, TAU); c.fill(); c.globalAlpha = 1; }) });
      /* Score: match detections to true spikes within 0.5 ms, then give each cluster its most common unit. */
      const tTimes = truth.map(([t]) => t * fs), matched = det.map(i => { let best = -1, bd = 10; truth.forEach(([t, u], q) => { const d = Math.abs(t * fs - i); if (d < bd) { bd = d; best = u; } }); return best; });
      const hits = matched.filter(u => u >= 0).length, fa = det.length - hits, perm = range(k, c => { const cnt = [0, 0, 0]; matched.forEach((u, q) => { if (lab[q] === c && u >= 0) cnt[u]++; }); return cnt.indexOf(Math.max(...cnt)); });
      const correct = matched.filter((u, q) => u >= 0 && perm[lab[q]] === u).length, units = new Set(perm).size;
      const note = (units < 3 ? ` Only ${units} of the 3 units ${units === 1 ? 'gets a cluster' : 'get clusters'} of their own; the others are merged into them.` : '') + (k > units ? ` ${k - units} cluster${k - units > 1 ? 's split' : ' splits'} a unit that another cluster already holds.` : '');
      T.out.textContent = `Detected ${hits} of ${tTimes.length} true spikes, with ${fa} false detections. ${hits ? round(100 * correct / hits, 0) : 0}% of detected spikes went to the right unit (3 units are present).${note}`;
    },
  };

  TOOLS.calcium = {
    controls: [
      { k: 'rate', type: 'range', label: 'Firing rate', min: 0.2, max: 10, step: 0.1, v: 1, f: v => v + ' Hz' },
      { k: 'tau', type: 'range', label: 'Indicator decay time', min: 50, max: 2000, step: 50, v: 600, f: v => v + ' ms' },
      { k: 'fps', type: 'range', label: 'Frame rate', min: 2, max: 60, step: 1, v: 30, f: v => v + ' Hz' },
      { k: 'noise', type: 'range', label: 'Noise (relative to one spike)', min: 0, max: 1, step: 0.02, v: 0.2 },
      reseed,
    ],
    canvases: [
      { id: 'f', label: 'Fluorescence (ΔF/F, one spike = 1) over 20 s; ticks = true spike times', h: 200 },
      { id: 's', label: 'Spikes inferred by deconvolution (stems) and true spikes per frame (rings)', h: 170 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), dur = 60, spikes = poissonTrain(r, s.rate, dur, 0.005), nf = Math.round(dur * s.fps), dtf = 1 / s.fps, g = Math.exp(-dtf / (s.tau / 1000));
      const truth = new Float64Array(nf); spikes.forEach(t => { truth[Math.min(nf - 1, Math.floor(t / dtf))]++; });
      const F = new Float64Array(nf); let c = 0;
      for (let i = 0; i < nf; i++) { c = c * g + truth[i]; F[i] = c + s.noise * randn(r); }
      const est = Float64Array.from({ length: nf }, (_, i) => Math.max(0, Math.round(F[i] - (i ? g * F[i - 1] : 0))));
      const show = Math.round(20 * s.fps), t = range(show, i => i * dtf);
      plot(cv.f, { xlim: [0, 20], ylim: span([Array.from(F.subarray(0, show)), [0, 3]]), xlabel: 'time (s)', series: [{ x: t, y: Array.from(F.subarray(0, show)), color: C.c2 }],
        after: (cx, X, Y) => { cx.strokeStyle = C.ink; cx.lineWidth = 1.3; spikes.filter(x => x < 20).forEach(x => seg(cx, X(x), Y(0) + 2, X(x), Y(0) - 10)); } });
      plot(cv.s, { xlim: [0, 20], ylim: [0, Math.max(3, ...est.subarray(0, show)) + 0.5], ny: 3, xlabel: 'time (s)',
        series: [{ x: t, y: Array.from(est.subarray(0, show)), type: 'stem' }, { x: t.filter((_, i) => truth[i]), y: Array.from(truth.subarray(0, show)).filter(v => v), type: 'rings', color: C.ink }] });
      const bin = Math.max(1, Math.round(0.5 * s.fps)), nb = Math.floor(nf / bin), bt = range(nb, b => truth.subarray(b * bin, b * bin + bin).reduce((a, v) => a + v, 0)), bi = range(nb, b => est.subarray(b * bin, b * bin + bin).reduce((a, v) => a + v, 0));
      const ti = Array.from(truth).reduce((a, v) => a + v, 0), ii = Array.from(est).reduce((a, v) => a + v, 0);
      T.out.textContent = `${ti} true spikes, ${ii} inferred. Correlation with the truth in 0.5-s bins: ${round(corr(bt, bi), 2)}. Per frame: ${round(corr(Array.from(truth), Array.from(est)), 2)}. Each frame lasts ${round(1000 / s.fps, 0)} ms, which limits how precisely spike times can be known.`;
    },
  };

  /* ═══ Week 12: from neurons to EEG ═══ */
  TOOLS.lfp = {
    controls: [
      { k: 'N', type: 'range', label: 'Neurons', min: 10, max: 10000, step: 10, v: 1000 },
      { k: 'sync', type: 'range', label: 'Shared rhythm (synchrony)', min: 0, max: 1, step: 0.01, v: 0.1 },
      { k: 'f', type: 'range', label: 'Rhythm frequency', min: 4, max: 60, step: 1, v: 10, f: v => v + ' Hz' },
      reseed,
    ],
    canvases: [
      { id: 'r', label: 'Spikes of 20 of the neurons (1 s)', h: 150 },
      { id: 'l', label: 'Field potential: the sum of every neuron’s synaptic currents (arbitrary units)', h: 170 },
      { id: 'p', label: 'Power spectrum of the field potential (dB)', h: 190 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), fs = 1000, dur = 8, n = fs * dur, rate0 = 5, rate = range(n, i => rate0 * (1 + s.sync * Math.sin(TAU * s.f * i / fs)));
      const pop = Float64Array.from({ length: n }, (_, i) => poisson(r, s.N * rate[i] / fs));
      const k = Math.exp(-1 / 10), lfp = new Float64Array(n); let acc = 0; for (let i = 0; i < n; i++) { acc = acc * k + pop[i]; lfp[i] = acc; }
      const m = mean(lfp), x = Array.from(lfp, v => v - m), trains = range(20, () => { const sp = []; for (let i = 0; i < fs; i++) if (r() < rate[i] / fs) sp.push(i / fs); return sp; });
      raster(cv.r, trains, 1);
      plot(cv.l, { xlim: [0, 1], ylim: span([x.slice(0, fs)]), xlabel: 'time (s)', series: [{ x: range(fs, i => i / fs), y: x.slice(0, fs), color: C.c2 }] });
      const W = welch(x, fs, 1024), keep = W.f.map((f, i) => i).filter(i => W.f[i] >= 1 && W.f[i] <= 100), pd = keep.map(i => 10 * Math.log10(W.p[i] + 1e-12));
      plot(cv.p, { xlim: [1, 100], ylim: span([pd]), xlabel: 'Hz', ylabel: 'dB', series: [{ x: keep.map(i => W.f[i]), y: pd }] });
      const at = f0 => { let b = 0; W.f.forEach((f, i) => { if (Math.abs(f - f0) < Math.abs(W.f[b] - f0)) b = i; }); return b; }, ip = at(s.f);
      const bg = [-6, -5, -4, 4, 5, 6].map(d => W.p[at(s.f + d)]), snr = 10 * Math.log10(Math.max(...W.p.slice(ip - 1, ip + 2)) / mean(bg));
      T.out.textContent = `The rhythm stands ${round(snr, 1)} dB above the background at ${s.f} Hz. The shared rhythm adds up in proportion to the number of neurons; their independent fluctuations only in proportion to its square root.`;
    },
  };

  TOOLS.trf = {
    controls: [
      { k: 'min', type: 'range', label: 'Recording length', min: 0.5, max: 30, step: 0.5, v: 5, f: v => v + ' min' },
      { k: 'snr', type: 'range', label: 'Signal-to-noise ratio', min: -30, max: 10, step: 1, v: -15, f: v => v + ' dB' },
      { k: 'lam', type: 'range', label: 'Ridge penalty (log₁₀)', min: -4, max: 3, step: 0.25, v: -2 },
      reseed,
    ],
    canvases: [
      { id: 'k', label: 'Temporal response function: dashed = true brain response to the speech envelope, solid = estimate (scaled)', half: true, h: 240 },
      { id: 'y', label: 'Held-out EEG (grey) and the model’s prediction (orange), 8 s', half: true, h: 240 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), fs = 64, n = Math.round(s.min * 60 * fs), L = 33, lag = range(L, j => j * 1000 / fs);
      const trf = lag.map(t => Math.exp(-(((t - 60) / 20) ** 2)) - 1.4 * Math.exp(-(((t - 110) / 30) ** 2)) + 0.8 * Math.exp(-(((t - 200) / 50) ** 2)));
      const env = new Float64Array(n); let a1 = 0, a2 = 0; for (let i = 0; i < n; i++) { a1 = 0.75 * a1 + randn(r); a2 = 0.75 * a2 + a1; env[i] = Math.abs(a2); }
      const em = mean(env); for (let i = 0; i < n; i++) env[i] -= em;
      const sig = new Float64Array(n); for (let i = 0; i < n; i++) { let v = 0; for (let j = 0; j < L && j <= i; j++) v += trf[j] * env[i - j]; sig[i] = v; }
      const ns = Math.sqrt(variance(Array.from(sig)) / 10 ** (s.snr / 10)), eeg = Float64Array.from(sig, v => v + ns * randn(r));
      const X = range(L, j => Float64Array.from({ length: n }, (_, i) => (i - j >= 0 ? env[i - j] : 0))), ntr = Math.floor(0.8 * n);
      const w = ridge(X, eeg, 10 ** s.lam, range(ntr, i => i));
      const pred = range(n - ntr, i => X.reduce((acc, col, j) => acc + w[j] * col[ntr + i], 0)), test = Array.from(eeg.subarray(ntr));
      const rr = corr(pred, test), ceil = corr(Array.from(sig.subarray(ntr)), test);
      const sc = Math.hypot(...trf) / (Math.hypot(...w) || 1);
      plot(cv.k, { xlim: [0, lag[L - 1]], ylim: [-1.6, 1.4], xlabel: 'lag (ms)', series: [{ x: lag, y: trf, color: C.ink, dash: [4, 3] }, { x: lag, y: w.map(v => v * sc) }] });
      const show = 8 * fs, ty = range(show, i => i / fs), tz = Math.sqrt(variance(test)) || 1, pz = Math.sqrt(variance(pred)) || 1;
      plot(cv.y, { xlim: [0, 8], ylim: [-3.5, 3.5], xlabel: 'time (s)', yticks: [], series: [{ x: ty, y: test.slice(0, show).map(v => v / tz), color: C.muted, width: 1 }, { x: ty, y: pred.slice(0, show).map(v => v / pz * rr), width: 1.6 }] });
      T.out.textContent = `Prediction correlation on held-out data: r = ${round(rr, 3)}. Even the true response function would only reach r = ${round(ceil, 3)} at this noise level.`;
    },
  };
})();
