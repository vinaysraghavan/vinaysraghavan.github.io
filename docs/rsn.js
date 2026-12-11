/* Interactive Random Signals and Noise syllabus: one demo per class. Requires course.js. */
(() => {
  'use strict';
  const { TAU, C, clamp, db, range, linspace, round, mulberry32, prep, seg, plot, drawSeries, pzPlot, fft, magSpec, windowFn, freqz, lfilter, biquad, quadRoots, playSamples, TOOLS } = window.Course;

  /* ——— Probability helpers ——— */
  const randn = r => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(TAU * r());
  function erf(x) {
    const s = Math.sign(x), a = Math.abs(x), t = 1 / (1 + 0.3275911 * a);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
    return s * y;
  }
  const normPdf = (x, m = 0, s = 1) => Math.exp(-(((x - m) / s) ** 2) / 2) / (s * Math.sqrt(TAU));
  const normCdf = x => 0.5 * (1 + erf(x / Math.SQRT2));
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const variance = (a, m = mean(a)) => a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length;
  function quantile(a, q) { const b = [...a].sort((x, y) => x - y); return b[clamp(Math.floor(q * (b.length - 1)), 0, b.length - 1)]; }
  function hist(data, lo, hi, nb) {
    const c = new Array(nb).fill(0), w = (hi - lo) / nb;
    data.forEach(v => { const i = Math.floor((v - lo) / w); if (i >= 0 && i < nb) c[i]++; });
    return { x: range(nb, i => lo + (i + 0.5) * w), d: c.map(v => v / (data.length * w)), c, w };
  }
  function ifft(re, im) {
    const n = re.length;
    for (let i = 0; i < n; i++) im[i] = -im[i];
    fft(re, im);
    for (let i = 0; i < n; i++) { re[i] /= n; im[i] = -im[i] / n; }
  }
  function welchPsd(x, L = 256) {
    const w = windowFn('hann', L), U = w.reduce((a, v) => a + v * v, 0), P = new Float64Array(L / 2 + 1);
    let K = 0;
    for (let s = 0; s + L <= x.length; s += L / 2, K++) magSpec(range(L, i => x[s + i] * w[i]), L).forEach((v, k) => { P[k] += v * v; });
    return { f: range(L / 2 + 1, k => k / L), p: Array.from(P, v => v / (K * U)) }; /* two-sided PSD, per cycle/sample */
  }
  function acorr(x, maxLag) {
    const m = mean(x), r = [];
    for (let k = 0; k <= maxLag; k++) { let s = 0; for (let n = 0; n + k < x.length; n++) s += (x[n] - m) * (x[n + k] - m); r.push(s / x.length); }
    return r.map(v => v / r[0]);
  }
  const pct = v => round(100 * v, 1) + '%';
  const pctS = v => (v > 0 && v < 0.001 ? (100 * v).toPrecision(2) + '%' : pct(v)); /* keeps tiny tail probabilities visible */
  const vline = (c, X, Y, x, y0, y1, color, dash = [4, 3], w = 1.5) => { c.strokeStyle = color; c.lineWidth = w; c.setLineDash(dash); seg(c, X(x), Y(y0), X(x), Y(y1)); c.setLineDash([]); };
  const reseed = { type: 'button', label: '↻ Run again', click: T => { T.seed = (T.seed || 1) + 1; T.draw(); } };
  const rng = (T, k = 1) => mulberry32((T.seed || 1) * 7919 + k);

  /* Common distributions with mean m and standard deviation s. */
  function makeDist(type, m, s) {
    switch (type) {
      case 'uniform': { const a = m - s * Math.sqrt(3), b = m + s * Math.sqrt(3);
        return { sample: r => a + (b - a) * r(), pdf: x => (x >= a && x <= b ? 1 / (b - a) : 0), cdf: x => clamp((x - a) / (b - a), 0, 1), lo: a - 0.5 * s, hi: b + 0.5 * s, skew: 0 }; }
      case 'exponential': { const z = m - s;
        return { sample: r => z - s * Math.log(1 - r()), pdf: x => (x >= z ? Math.exp(-(x - z) / s) / s : 0), cdf: x => (x >= z ? 1 - Math.exp(-(x - z) / s) : 0), lo: z - 0.5 * s, hi: m + 5 * s, skew: 2 }; }
      case 'laplace': { const b = s / Math.SQRT2;
        return { sample: r => { const u = r() - 0.5; return m - b * Math.sign(u) * Math.log(1 - 2 * Math.abs(u)); }, pdf: x => Math.exp(-Math.abs(x - m) / b) / (2 * b), cdf: x => (x < m ? 0.5 * Math.exp((x - m) / b) : 1 - 0.5 * Math.exp(-(x - m) / b)), lo: m - 5 * s, hi: m + 5 * s, skew: 0 }; }
      case 'rayleigh': { const sg = s / Math.sqrt(2 - Math.PI / 2), z = m - sg * Math.sqrt(Math.PI / 2);
        return { sample: r => z + sg * Math.sqrt(-2 * Math.log(1 - r())), pdf: x => (x >= z ? ((x - z) / (sg * sg)) * Math.exp(-((x - z) ** 2) / (2 * sg * sg)) : 0), cdf: x => (x >= z ? 1 - Math.exp(-((x - z) ** 2) / (2 * sg * sg)) : 0), lo: z - 0.5 * s, hi: m + 4.5 * s, skew: 0.631 }; }
      default:
        return { sample: r => m + s * randn(r), pdf: x => normPdf(x, m, s), cdf: x => normCdf((x - m) / s), lo: m - 4.5 * s, hi: m + 4.5 * s, skew: 0 };
    }
  }
  const DISTS = [['gaussian', 'Gaussian'], ['uniform', 'Uniform'], ['exponential', 'Exponential (shifted)'], ['laplace', 'Laplace'], ['rayleigh', 'Rayleigh (shifted)']];

  /* ═══ Week 1 ═══ */
  TOOLS.lln = {
    controls: [
      { k: 'exp', type: 'select', label: 'Experiment', v: 'coin', opts: [['coin', 'Flip a biased coin (count heads)'], ['die', 'Roll a die (count sixes)']] },
      { k: 'p', type: 'range', label: 'P(heads), coin only', min: 0.05, max: 0.95, step: 0.05, v: 0.5 },
      { k: 'N', type: 'range', label: 'Trials per run', min: 10, max: 5000, step: 10, v: 500 },
      reseed,
    ],
    canvases: [
      { id: 'run', label: 'Relative frequency of heads (coin) or sixes (die) after each trial, for five independent runs. Bold = first run; dashed = true probability', h: 230 },
      { id: 'h', label: 'Outcome counts in the first run (bars) and the expected counts N·p (dashed)', h: 150 },
    ],
    draw: (s, cv, T) => {
      const p = s.exp === 'coin' ? s.p : 1 / 6, runs = [], r = rng(T);
      let first;
      for (let k = 0; k < 5; k++) {
        let hits = 0; const path = [], outs = [];
        for (let i = 1; i <= s.N; i++) {
          const o = s.exp === 'coin' ? (r() < p ? 1 : 0) : 1 + Math.floor(r() * 6);
          outs.push(o); hits += s.exp === 'coin' ? o : o === 6 ? 1 : 0; path.push(hits / i);
        }
        runs.push(path); if (!k) first = outs;
      }
      const xs = range(s.N, i => i + 1), cols = [C.accent, C.c2, C.c3, C.muted, C.ink];
      plot(cv.run, {
        xlim: [1, s.N], ylim: [0, 1], xlabel: 'trial number', ylabel: 'relative frequency',
        series: runs.map((y, k) => ({ x: xs, y, color: cols[k], width: k ? 1 : 1.8, alpha: k ? 0.8 : 1 })),
        after: (c, X, Y) => { c.strokeStyle = C.ink; c.setLineDash([5, 4]); c.lineWidth = 1.25; seg(c, X(1), Y(p), X(s.N), Y(p)); c.setLineDash([]); },
      });
      const cats = s.exp === 'coin' ? [0, 1] : [1, 2, 3, 4, 5, 6], counts = cats.map(v => first.filter(o => o === v).length);
      const expct = s.exp === 'coin' ? [s.N * (1 - p), s.N * p] : cats.map(() => s.N / 6);
      plot(cv.h, {
        xlim: [cats[0] - 0.7, cats[cats.length - 1] + 0.7], ylim: [0, Math.max(...counts, ...expct) * 1.2], xticks: cats, xfmt: v => (s.exp === 'coin' ? (v ? 'heads' : 'tails') : String(v)),
        series: [{ x: cats, y: counts, type: 'bars', w: 0.6, alpha: 0.6 }],
        after: (c, X, Y) => { c.strokeStyle = C.ink; c.setLineDash([4, 3]); c.lineWidth = 1.5; cats.forEach((v, i) => seg(c, X(v - 0.35), Y(expct[i]), X(v + 0.35), Y(expct[i]))); c.setLineDash([]); },
      });
      const errs = runs.map(path => Math.abs(path[s.N - 1] - p));
      const se = Math.sqrt(p * (1 - p) / s.N);
      T.out.textContent = `After ${s.N} trials the five runs end within ${round(Math.max(...errs), 3)} of p = ${round(p, 3)}. ` +
        `Typical error ≈ √(p(1−p)/N) = ${round(se, 3)}, which is ${pct(se / p)} of p itself. 100× more trials buy only 10× more accuracy.`;
    },
  };

  TOOLS.bayes = {
    controls: [
      { k: 'prev', type: 'range', label: 'Prevalence', min: 0.1, max: 50, step: 0.1, v: 1, f: v => v + '%' },
      { k: 'sens', type: 'range', label: 'Sensitivity P(+ | sick)', min: 50, max: 99.9, step: 0.1, v: 95, f: v => v + '%' },
      { k: 'spec', type: 'range', label: 'Specificity P(− | healthy)', min: 50, max: 99.9, step: 0.1, v: 95, f: v => v + '%' },
    ],
    canvases: [{ id: 'g', label: '1,000 people tested, one square each. Filled orange square = sick, test positive · outlined square = sick, missed · teal circle = healthy, false alarm · grey = healthy, negative', h: 300 }],
    draw: (s, cv, T) => {
      const N = 1000, sick = Math.round(N * s.prev / 100), tp = Math.round(sick * s.sens / 100), fn = sick - tp;
      const fp = Math.round((N - sick) * (1 - s.spec / 100)), tn = N - sick - fp;
      const { ctx, w, h } = prep(cv.g), cols = 50, rows = 20, cell = Math.min((w - 8) / cols, (h - 8) / rows), ox = (w - cell * cols) / 2, oy = (h - cell * rows) / 2;
      const kinds = [...Array(tp).fill('tp'), ...Array(fn).fill('fn'), ...Array(fp).fill('fp'), ...Array(tn).fill('tn')];
      kinds.forEach((k, i) => {
        const x = ox + (i % cols) * cell + 1.5, y = oy + Math.floor(i / cols) * cell + 1.5, sz = cell - 3;
        ctx.beginPath();
        if (k === 'fp') ctx.arc(x + sz / 2, y + sz / 2, sz / 2, 0, TAU);
        else if (ctx.roundRect) ctx.roundRect(x, y, sz, sz, 2); else ctx.rect(x, y, sz, sz);
        if (k === 'fn') { ctx.strokeStyle = C.accent; ctx.lineWidth = 1.5; ctx.stroke(); }
        else { ctx.fillStyle = k === 'tp' ? C.accent : k === 'fp' ? C.c2 : C.rule; ctx.fill(); }
      });
      const ppv = tp + fp ? tp / (tp + fp) : 0, exact = (s.sens / 100 * s.prev / 100) / (s.sens / 100 * s.prev / 100 + (1 - s.spec / 100) * (1 - s.prev / 100));
      T.out.textContent = `${tp + fp} of 1,000 people test positive, but only ${tp} of them are sick (${fn} sick people are missed). ` +
        `Exactly, P(sick | +) = P(+ | sick)·P(sick) / P(+) = ${pct(exact)}` +
        (exact < 0.5 ? ': most positives are false alarms, because the healthy group is so much larger.' : ': a positive result is now more likely right than wrong.');
    },
  };

  /* ═══ Week 2 ═══ */
  TOOLS.pdf = {
    controls: [
      { k: 'd', type: 'select', label: 'Distribution', v: 'gaussian', opts: DISTS },
      { k: 'm', type: 'range', label: 'Mean μ', min: -2, max: 2, step: 0.1, v: 0 },
      { k: 's', type: 'range', label: 'Standard deviation σ', min: 0.3, max: 2, step: 0.1, v: 1 },
      { k: 'N', type: 'range', label: 'Number of samples N', min: 50, max: 20000, step: 50, v: 1000 },
      reseed,
    ],
    canvases: [
      { id: 'p', label: 'Histogram of the samples, scaled to unit area (bars), and the true PDF (line)', half: true, h: 230 },
      { id: 'c', label: 'Empirical CDF: fraction of samples ≤ x (teal steps), and the true CDF F(x) (dashed)', half: true, h: 230 },
    ],
    draw: (s, cv, T) => {
      const D = makeDist(s.d, s.m, s.s), r = rng(T), x = range(s.N, () => D.sample(r)), lo = -6, hi = 8;
      const H = hist(x, lo, hi, Math.round(clamp(Math.sqrt(s.N) * 1.5, 20, 120))), xs = linspace(lo, hi, 600);
      const top = Math.max(...xs.map(D.pdf), ...H.d) * 1.15;
      plot(cv.p, { xlim: [-5, 7], ylim: [0, top], xlabel: 'x', ylabel: 'density', series: [{ x: H.x, y: H.d, type: 'bars', w: H.w, color: C.c2 }, { x: xs, y: xs.map(D.pdf), width: 2 }] });
      const sorted = [...x].sort((a, b) => a - b);
      plot(cv.c, { xlim: [-5, 7], ylim: [0, 1.05], yticks: [0, 0.25, 0.5, 0.75, 1], xlabel: 'x', ylabel: 'P(X ≤ x)', series: [{ x: sorted, y: sorted.map((_, i) => (i + 1) / s.N), color: C.c2, step: true, width: 1.5 }, { x: xs, y: xs.map(D.cdf), width: 2, dash: [5, 3] }] });
      const ks = Math.max(...sorted.map((v, i) => Math.abs((i + 1) / s.N - D.cdf(v))));
      T.out.textContent = `Sample mean = ${round(mean(x), 3)} (true ${s.m}) · sample std = ${round(Math.sqrt(variance(x)), 3)} (true ${s.s}) · median = ${round(quantile(x, 0.5), 3)} · ` +
        `largest gap between the empirical and true CDF = ${round(ks, 3)}. That gap shrinks like 1/√N, so the samples pin down the whole distribution as N grows.`;
    },
  };

  const G_OPTS = [['square', 'Y = X²'], ['linear', 'Y = 2X + 1'], ['exp', 'Y = eˣ'], ['relu', 'Y = max(0, X)'], ['sin', 'Y = sin(2πX)'], ['invcdf', 'Y = −ln(1 − X)']];
  const G = { square: x => x * x, linear: x => 2 * x + 1, exp: x => Math.exp(x), relu: x => Math.max(0, x), sin: x => Math.sin(TAU * x), invcdf: x => (x < 1 ? -Math.log(Math.max(1 - x, 1e-12)) : NaN) }; /* undefined for x ≥ 1 */
  TOOLS.transform = {
    controls: [
      { k: 'in', type: 'select', label: 'Input X', v: 'uniform', opts: [['uniform', 'Uniform on (0, 1)'], ['gaussian', 'Gaussian N(0, 1)']] },
      { k: 'g', type: 'select', label: 'Function g', v: 'invcdf', opts: G_OPTS },
      reseed,
    ],
    canvases: [
      { id: 'm', label: 'The function y = g(x) (line), with the input density p_X(x) shaded along the x-axis (not to scale)', half: true, h: 240 },
      { id: 'h', label: 'Histogram of Y = g(X) from 20,000 samples (bars) and the exact density p_Y(y) by change of variables (line)', half: true, h: 240 },
    ],
    draw: (s, cv, T) => {
      const uni = s.in === 'uniform', g = G[s.g], lo = uni ? 0 : -3.5, hi = uni ? 1 : 3.5, px = x => (uni ? 1 : normPdf(x));
      const r = rng(T), xs = range(20000, () => (uni ? r() : randn(r))), ys = xs.map(g).filter(Number.isFinite), kept = ys.length / xs.length;
      const ylo = Math.min(quantile(ys, 0.002), 0), yhi = Math.max(quantile(ys, 0.995), 0.5);
      const grid = linspace(lo, hi, 600).filter(x => Number.isFinite(g(x))), gy = grid.map(g);
      plot(cv.m, {
        xlim: [lo, hi], ylim: [ylo, yhi], xlabel: 'x', ylabel: 'y',
        series: [{ x: grid, y: gy, width: 2.2 }],
        after: (c, X, Y) => {
          c.fillStyle = C.c2; c.globalAlpha = 0.25; c.beginPath(); c.moveTo(X(lo), Y(ylo));
          const sc = (yhi - ylo) * 0.25 / (uni ? 1 : normPdf(0));
          linspace(lo, hi, 300).forEach(x => c.lineTo(X(x), Y(ylo + px(x) * sc))); c.lineTo(X(hi), Y(ylo)); c.fill(); c.globalAlpha = 1;
        },
      });
      const nb = 60, H = hist(ys, ylo, yhi, nb), mass = new Array(nb).fill(0), fine = 200000, dx = (hi - lo) / fine;
      for (let i = 0; i < fine; i++) { const x = lo + (i + 0.5) * dx, b = Math.floor((g(x) - ylo) / H.w); if (b >= 0 && b < nb) mass[b] += px(x) * dx; }
      H.d = H.d.map(v => v * kept); /* density relative to all inputs, so it matches the exact curve when some inputs have no output */
      const dens = mass.map(v => v / H.w), top = Math.min(Math.max(...H.d, ...dens) * 1.1, 6);
      plot(cv.h, { xlim: [ylo, yhi], ylim: [0, top], xlabel: 'y', ylabel: 'density', series: [{ x: H.x, y: H.d, type: 'bars', w: H.w, color: C.c2 }, { x: H.x, y: dens, width: 2 }] });
      const note = { invcdf: uni ? 'Uniform in, exponential out: −ln(1 − x) is the inverse of the exponential CDF, so this is the inverse-CDF trick for generating any distribution.' : `−ln(1 − x) is undefined for x ≥ 1, so ${pct(1 - kept)} of the Gaussian inputs have no output. The inverse-CDF trick needs inputs in (0, 1).`, relu: uni ? 'On (0, 1), max(0, x) = x, so nothing changes. Switch to a Gaussian input.' : 'Half the probability piles up at exactly 0: Y has a point mass (the tall bar at 0), so it has no ordinary density there.', square: uni ? 'Squaring squeezes values near 0 together, so the density 1/(2√y) blows up there.' : 'Squaring folds −x and +x onto the same y, and g′ = 2x → 0 near 0, so the density blows up there.', sin: uni ? 'The density peaks at ±1, where the sine is flattest (the arcsine law).' : 'Each y comes from many x values, one per cycle of the sine; their contributions add.', exp: uni ? 'eˣ gets steeper as x grows, so the density of Y falls as 1/y on (1, e).' : 'A Gaussian through eˣ gives the skewed log-normal.', linear: 'A linear map shifts and stretches the density, but keeps its shape.' }[s.g];
      T.out.textContent = `Where g is steep, probability spreads out; where g is flat, it piles up: p_Y(y) = Σ p_X(xᵢ)/|g′(xᵢ)|, summed over every xᵢ with g(xᵢ) = y. ${note}`;
    },
  };

  /* ═══ Week 3 ═══ */
  TOOLS.moments = {
    controls: [
      { k: 'd', type: 'select', label: 'Distribution (mean 0, std 1)', v: 'gaussian', opts: DISTS },
      { k: 'k', type: 'range', label: 'Tail distance k (in std)', min: 1, max: 4, step: 0.1, v: 1.5 },
    ],
    canvases: [{ id: 'p', label: 'PDF (mean μ = 0, std σ = 1) with the tails |X − μ| ≥ kσ shaded (dashed lines at ±kσ). Chebyshev guarantees the shaded area is at most 1/k² for every distribution', h: 240 }],
    draw: (s, cv, T) => {
      const D = makeDist(s.d, 0, 1), xs = linspace(-6, 7, 1300), top = Math.max(...xs.map(D.pdf)) * 1.15;
      plot(cv.p, {
        xlim: [-5, 7], ylim: [0, top], xlabel: 'x (in units of σ)', ylabel: 'density', series: [{ x: xs, y: xs.map(D.pdf), width: 2 }],
        after: (c, X, Y) => {
          c.fillStyle = C.accent; c.globalAlpha = 0.3;
          for (const side of [-1, 1]) {
            c.beginPath(); const a = side < 0 ? -6 : s.k, b = side < 0 ? -s.k : 7; c.moveTo(X(a), Y(0));
            xs.filter(x => x >= a && x <= b).forEach(x => c.lineTo(X(x), Y(D.pdf(x)))); c.lineTo(X(b), Y(0)); c.fill();
          }
          c.globalAlpha = 1; vline(c, X, Y, 0, 0, top, C.ink); vline(c, X, Y, -s.k, 0, top, C.muted); vline(c, X, Y, s.k, 0, top, C.muted);
        },
      });
      const tail = D.cdf(-s.k) + 1 - D.cdf(s.k), r = mulberry32(3), x = range(20000, () => D.sample(r)), m = mean(x), sd = Math.sqrt(variance(x, m));
      const sk = mean(x.map(v => ((v - m) / sd) ** 3)), ku = mean(x.map(v => ((v - m) / sd) ** 4));
      const bound = Math.min(1, 1 / (s.k * s.k));
      T.out.textContent = `Shaded tail area P(|X − μ| ≥ ${round(s.k, 1)}σ) = ${pctS(tail)}, below the Chebyshev bound 1/k² = ${pct(bound)}` +
        (tail > 0 ? ` (the bound is ${round(bound / tail, bound / tail > 10 ? 0 : 1)}× larger).` : ' (this distribution has no values that far out).') +
        ` From 20,000 samples: skewness ${round(sk, 2)} (asymmetry; 0 if symmetric) and kurtosis ${round(ku, 2)} (tail weight; Gaussian = 3).`;
    },
  };

  TOOLS.estimators = {
    controls: [
      { k: 'n', type: 'range', label: 'Samples per experiment n', min: 2, max: 50, step: 1, v: 5 },
      { k: 'd', type: 'select', label: 'Distribution (mean 0, variance 1)', v: 'gaussian', opts: DISTS },
      reseed,
    ],
    canvases: [
      { id: 'm', label: 'Histogram of the sample mean over 3,000 repeated experiments (bars), and a Gaussian with the predicted std σ/√n (line)', half: true, h: 220 },
      { id: 'v', label: 'Histograms of the two variance estimates over the same experiments: divide by n (orange) vs. by n − 1 (teal). Solid lines = their averages; dashed = true variance 1', half: true, h: 220 },
    ],
    draw: (s, cv, T) => {
      const D = makeDist(s.d, 0, 1), r = rng(T), M = 3000, means = [], vb = [], vu = [];
      for (let k = 0; k < M; k++) {
        const x = range(s.n, () => D.sample(r)), m = mean(x), ss = x.reduce((a, v) => a + (v - m) ** 2, 0);
        means.push(m); vb.push(ss / s.n); vu.push(ss / (s.n - 1));
      }
      const Hm = hist(means, -2, 2, 60), xs = linspace(-2, 2, 300), sdm = 1 / Math.sqrt(s.n);
      plot(cv.m, { xlim: [-2, 2], ylim: [0, Math.max(...Hm.d, normPdf(0, 0, sdm)) * 1.15], xlabel: 'sample mean (true mean 0)', series: [{ x: Hm.x, y: Hm.d, type: 'bars', w: Hm.w, color: C.c2 }, { x: xs, y: xs.map(v => normPdf(v, 0, sdm)), width: 2 }] });
      const vmax = Math.max(3, quantile(vu, 0.99)), Hb = hist(vb, 0, vmax, 50), Hu = hist(vu, 0, vmax, 50);
      plot(cv.v, {
        xlim: [0, vmax], ylim: [0, Math.max(...Hb.d, ...Hu.d) * 1.15], xlabel: 'estimate of σ²',
        legend: [['÷ n', C.accent], ['÷ (n − 1)', C.c2], ['true σ²', C.ink, [4, 3]]],
        series: [{ x: Hb.x, y: Hb.d, type: 'bars', w: Hb.w, color: C.accent, alpha: 0.3 }, { x: Hu.x, y: Hu.d, type: 'bars', w: Hu.w, color: C.c2, alpha: 0.3 }],
        after: (c, X, Y) => { const t = Math.max(...Hb.d, ...Hu.d) * 1.15; vline(c, X, Y, 1, 0, t, C.ink); vline(c, X, Y, mean(vb), 0, t, C.accent, [], 2); vline(c, X, Y, mean(vu), 0, t, C.c2, [], 2); },
      });
      T.out.textContent = `Std of the sample mean = ${round(Math.sqrt(variance(means)), 3)} (theory σ/√n = ${round(sdm, 3)}) · average of the ÷n estimate = ${round(mean(vb), 3)} (biased low: theory (n−1)/n = ${round((s.n - 1) / s.n, 3)}) · ` +
        `average of the ÷(n−1) estimate = ${round(mean(vu), 3)} (unbiased: theory 1). Both estimates still scatter widely when n is small.`;
    },
  };

  /* ═══ Week 4 ═══ */
  TOOLS.bivariate = {
    controls: [
      { k: 'rho', type: 'range', label: 'Correlation ρ', min: -0.99, max: 0.99, step: 0.01, v: 0.6 },
      { k: 'sx', type: 'range', label: 'Std of X, σₓ', min: 0.3, max: 2, step: 0.1, v: 1 },
      { k: 'sy', type: 'range', label: 'Std of Y, σᵧ', min: 0.3, max: 2, step: 0.1, v: 1 },
      reseed,
    ],
    canvases: [
      { id: 'sc', label: '2,000 samples (dots) of a zero-mean bivariate Gaussian, with its 1σ and 2σ probability contours (orange ellipses)', half: true, square: true, h: 280 },
      { id: 's', label: 'Histogram of the sum X + Y (line = Gaussian with the predicted variance)', half: true, h: 280 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), N = 2000, X = [], Y = [];
      for (let i = 0; i < N; i++) { const a = randn(r), b = randn(r); X.push(s.sx * a); Y.push(s.sy * (s.rho * a + Math.sqrt(1 - s.rho * s.rho) * b)); }
      const L = 5;
      plot(cv.sc, {
        xlim: [-L, L], ylim: [-L, L], xlabel: 'x', ylabel: 'y',
        series: [{ x: X, y: Y, type: 'dots', r: 1.4, color: C.c2, alpha: 0.5 }],
        after: (c, Xp, Yp) => {
          const cov = [[s.sx * s.sx, s.rho * s.sx * s.sy], [s.rho * s.sx * s.sy, s.sy * s.sy]];
          const tr = cov[0][0] + cov[1][1], det = cov[0][0] * cov[1][1] - cov[0][1] ** 2, l1 = tr / 2 + Math.sqrt(tr * tr / 4 - det), l2 = tr / 2 - Math.sqrt(tr * tr / 4 - det);
          const th = Math.abs(cov[0][1]) < 1e-12 ? (cov[0][0] >= cov[1][1] ? 0 : Math.PI / 2) : Math.atan2(l1 - cov[0][0], cov[0][1]);
          c.strokeStyle = C.accent; c.lineWidth = 2;
          for (const k of [1, 2]) {
            c.beginPath();
            for (let i = 0; i <= 100; i++) { const t = TAU * i / 100, u = k * Math.sqrt(l1) * Math.cos(t), v = k * Math.sqrt(l2) * Math.sin(t), px = Xp(u * Math.cos(th) - v * Math.sin(th)), py = Yp(u * Math.sin(th) + v * Math.cos(th)); i ? c.lineTo(px, py) : c.moveTo(px, py); }
            c.stroke();
          }
        },
      });
      /* Fixed axis so widths can be compared, but bins fine enough to resolve a narrow sum (ρ near −1). */
      const S = X.map((v, i) => v + Y[i]), vs = s.sx ** 2 + s.sy ** 2 + 2 * s.rho * s.sx * s.sy, nb = Math.min(480, Math.ceil(16 / Math.min(16 / 60, Math.sqrt(vs) / 4)));
      const H = hist(S, -8, 8, nb), xs = linspace(-8, 8, 800);
      plot(cv.s, { xlim: [-8, 8], ylim: [0, Math.max(...H.d, normPdf(0, 0, Math.sqrt(vs))) * 1.15], xlabel: 'x + y', series: [{ x: H.x, y: H.d, type: 'bars', w: H.w, color: C.c2 }, { x: xs, y: xs.map(v => normPdf(v, 0, Math.sqrt(vs))), width: 2 }] });
      const mx = mean(X), my = mean(Y), rhat = X.reduce((a, v, i) => a + (v - mx) * (Y[i] - my), 0) / (N * Math.sqrt(variance(X) * variance(Y)));
      T.out.textContent = `Sample correlation = ${round(rhat, 3)} · Var(X + Y) = σₓ² + σᵧ² + 2ρσₓσᵧ = ${round(vs, 3)} (measured ${round(variance(S), 3)}). ${s.rho < 0 ? 'Negative correlation makes the sum less variable than for independent terms.' : s.rho > 0 ? 'Positive correlation makes the sum more variable than for independent terms.' : 'Independent terms: variances simply add.'}`;
    },
  };

  TOOLS.predict = {
    controls: [
      { k: 'rel', type: 'select', label: 'How Y depends on X', v: 'square', opts: [['linear', 'Y = 0.8X + noise'], ['square', 'Y = X² − 1 + noise'], ['sine', 'Y = sin(2X) + noise'], ['hetero', 'Y = 0.5X + |X|·noise']] },
      { k: 'sn', type: 'range', label: 'Noise std (X has std 1)', min: 0.05, max: 1.5, step: 0.05, v: 0.4 },
      reseed,
    ],
    canvases: [{ id: 'sc', label: '1,500 samples of (X, Y) (grey), the best straight line (teal), the true conditional mean E[Y | X] (dashed), and the average of Y within narrow bins of X (orange dots)', h: 280 }],
    draw: (s, cv, T) => {
      const r = rng(T), N = 1500, f = { linear: x => 0.8 * x, square: x => x * x - 1, sine: x => Math.sin(2 * x), hetero: x => 0.5 * x }[s.rel];
      const X = range(N, () => randn(r)), Y = X.map(x => f(x) + (s.rel === 'hetero' ? Math.abs(x) : 1) * s.sn * randn(r));
      const mx = mean(X), my = mean(Y), cxy = X.reduce((a, v, i) => a + (v - mx) * (Y[i] - my), 0) / N, b = cxy / variance(X), a0 = my - b * mx;
      const bins = range(16, i => -3 + (i + 0.5) * 6 / 16), bm = bins.map(c => { const v = Y.filter((_, i) => Math.abs(X[i] - c) < 6 / 32); return v.length > 5 ? mean(v) : NaN; });
      const xs = linspace(-3.2, 3.2, 300);
      plot(cv.sc, {
        xlim: [-3.2, 3.2], ylim: [-4, 6], xlabel: 'x', ylabel: 'y',
        legend: [['best line', C.c2], ['E[Y | X]', C.ink, [5, 4]]],
        series: [{ x: X, y: Y, type: 'dots', r: 1.4, color: C.muted, alpha: 0.4 }, { x: xs, y: xs.map(x => a0 + b * x), color: C.c2, width: 2.2 }, { x: xs, y: xs.map(f), color: C.ink, dash: [5, 4], width: 1.75 }, { x: bins, y: bm, type: 'dots', r: 4 }],
      });
      const mseL = mean(Y.map((y, i) => (y - a0 - b * X[i]) ** 2)), mseC = mean(Y.map((y, i) => (y - f(X[i])) ** 2)), rho = cxy / Math.sqrt(variance(X) * variance(Y));
      T.out.textContent = `Sample correlation ρ = ${round(rho, 3)} · mean squared error: best line ${round(mseL, 3)}, conditional mean ${round(mseC, 3)} ` +
        `(the line's extra error = ${round(mseL - mseC, 3)}; the noise variance ${round(s.sn * s.sn, 3)} is an error floor no predictor can beat).` +
        (Math.abs(rho) < 0.15 && s.rel === 'square' ? ' Uncorrelated is not independent: Y depends strongly on X, but no straight line can capture it.' : '');
    },
  };

  /* ═══ Week 5 ═══ */
  TOOLS.ci = {
    controls: [
      { k: 'd', type: 'select', label: 'Population', v: 'gaussian', opts: [['gaussian', 'Gaussian'], ['exponential', 'Exponential (skewed)'], ['bern', 'Bernoulli, p = 0.1']] },
      { k: 'n', type: 'range', label: 'Sample size n', min: 3, max: 200, step: 1, v: 20 },
      { k: 'conf', type: 'select', label: 'Confidence level', v: 95, opts: [[80, '80%'], [90, '90%'], [95, '95%'], [99, '99%']] },
      reseed,
    ],
    canvases: [{ id: 'c', label: '50 repeated experiments, one per row, each giving an interval x̄ ± z·s/√n (s = sample std). Thin teal = covers the true mean (dashed line); thick orange = misses', h: 330 }],
    draw: (s, cv, T) => {
      const z = { 80: 1.2816, 90: 1.6449, 95: 1.96, 99: 2.5758 }[s.conf], r = rng(T), mu = s.d === 'bern' ? 0.1 : 0;
      const draw1 = s.d === 'bern' ? () => (r() < 0.1 ? 1 : 0) : s.d === 'exponential' ? () => -Math.log(1 - r()) - 1 : () => randn(r);
      const ints = range(200, () => { const x = range(s.n, draw1), m = mean(x), sd = Math.sqrt(x.reduce((a, v) => a + (v - m) ** 2, 0) / (s.n - 1)); return [m - z * sd / Math.sqrt(s.n), m + z * sd / Math.sqrt(s.n)]; });
      const shown = ints.slice(0, 50), half = Math.max(...shown.map(([a, b]) => Math.max(Math.abs(a - mu), Math.abs(b - mu)))) * 1.1 || 1;
      plot(cv.c, {
        xlim: [mu - half, mu + half], ylim: [-1, 50], yticks: [], xlabel: 'value of the mean',
        after: (c, X, Y) => {
          shown.forEach(([a, b], i) => { const hit = a <= mu && mu <= b; c.strokeStyle = hit ? C.c2 : C.accent; c.lineWidth = hit ? 2 : 3; seg(c, X(a), Y(i), X(b), Y(i)); });
          vline(c, X, Y, mu, -1, 50, C.ink, [5, 4], 1.5);
        },
      });
      const cov = ints.filter(([a, b]) => a <= mu && mu <= b).length / ints.length;
      T.out.textContent = `Coverage over 200 experiments: ${pct(cov)} of intervals contain the true mean (nominal ${s.conf}%; expect about ±${round(100 * Math.sqrt(s.conf / 100 * (1 - s.conf / 100) / 200), 1)}% from chance) · average width ${round(mean(ints.map(([a, b]) => b - a)), 3)}, shrinking like 1/√n.` +
        (s.n >= 30 ? '' : s.d !== 'gaussian' ? ' With small samples from a skewed population, coverage falls short: the Gaussian approximation is not yet accurate.' :
          ' Even for Gaussian data, small n gives low coverage, because s is itself noisy; replacing z with the larger Student-t multiplier fixes this.');
    },
  };

  const CLT_D = {
    uniform: { s: r => r(), m: 0.5, v: 1 / 12 },
    exponential: { s: r => -Math.log(1 - r()), m: 1, v: 1 },
    bern: { s: r => (r() < 0.2 ? 1 : 0), m: 0.2, v: 0.16 },
    die: { s: r => 1 + Math.floor(6 * r()), m: 3.5, v: 35 / 12 },
    arcsine: { s: r => Math.sin(Math.PI * (r() - 0.5)), m: 0, v: 0.5 },
  };
  TOOLS.clt = {
    controls: [
      { k: 'd', type: 'select', label: 'Distribution of each term', v: 'exponential', opts: [['uniform', 'Uniform'], ['exponential', 'Exponential (skewed)'], ['bern', 'Bernoulli, p = 0.2'], ['die', 'Die roll'], ['arcsine', 'U-shaped (arcsine)']] },
      { k: 'N', type: 'range', label: 'Number of terms summed, n', min: 1, max: 60, step: 1, v: 1 },
      reseed,
    ],
    canvases: [{ id: 'h', label: 'Histogram of the standardized sum (Sₙ − nμ)/(σ√n) over 20,000 trials (bars; one bar per possible value for the discrete terms), with the standard Gaussian N(0, 1) (line)', h: 260 }],
    draw: (s, cv, T) => {
      const D = CLT_D[s.d], r = rng(T), M = 20000, sd = Math.sqrt(s.N * D.v), sums = range(M, () => { let a = 0; for (let i = 0; i < s.N; i++) a += D.s(r); return a; });
      const z = sums.map(a => (a - s.N * D.m) / sd), xs = linspace(-4, 4, 400);
      let H;
      if (s.d === 'bern' || s.d === 'die') {
        /* Integer-valued sums: one bar per possible value, aligned with the lattice, so binning adds no artificial ripple. */
        const lo = s.d === 'die' ? s.N : 0, cnt = new Array((s.d === 'die' ? 5 * s.N : s.N) + 1).fill(0);
        sums.forEach(a => { cnt[Math.round(a) - lo]++; });
        const w = 1 / sd;
        H = { x: cnt.map((_, i) => (lo + i - s.N * D.m) / sd), d: cnt.map(c => c / (M * w)), w };
      } else H = hist(z, -4, 4, 80);
      plot(cv.h, { xlim: [-4, 4], ylim: [0, Math.min(Math.max(...H.d, 0.4) * 1.15, 2)], xlabel: 'standardized sum', ylabel: 'density', series: [{ x: H.x, y: H.d, type: 'bars', w: H.w, color: C.c2 }, { x: xs, y: xs.map(v => normPdf(v)), width: 2 }] });
      const sk = mean(z.map(v => v ** 3)), skew0 = { uniform: 0, exponential: 2, bern: (1 - 0.4) / 0.4, die: 0, arcsine: 0 }[s.d];
      T.out.textContent = `Skewness of the sum (0 = symmetric) = ${round(sk, 3)} (theory ${round(skew0, 2)}/√n = ${round(skew0 / Math.sqrt(s.N), 3)}). Whatever the starting shape, the standardized sum approaches a Gaussian; skewed terms just need more of them.`;
    },
  };

  /* ═══ Week 6 ═══ */
  const PROCS = [['phase', 'Random-phase sinusoid'], ['white', 'White Gaussian noise'], ['ar', 'AR(1): x[n] = 0.9·x[n−1] + noise'], ['walk', 'Random walk (running sum of noise)'], ['dc', 'Random constant level']];
  function realize(type, n, r) {
    const out = new Array(n);
    if (type === 'phase') { const ph = TAU * r(); for (let i = 0; i < n; i++) out[i] = Math.SQRT2 * Math.cos(TAU * i / 40 + ph); }
    else if (type === 'white') for (let i = 0; i < n; i++) out[i] = randn(r);
    else if (type === 'ar') { let x = randn(r); for (let i = 0; i < n; i++) { x = 0.9 * x + Math.sqrt(0.19) * randn(r); out[i] = x; } }
    else if (type === 'walk') { let x = 0; for (let i = 0; i < n; i++) { x += randn(r) * 0.3; out[i] = x; } }
    else { const a = randn(r); for (let i = 0; i < n; i++) out[i] = a; }
    return out;
  }
  TOOLS.ensemble = {
    controls: [
      { k: 'p', type: 'select', label: 'Process', v: 'walk', opts: PROCS },
      { k: 't0', type: 'range', label: 'Time slice n₀ (dotted line)', min: 0, max: 199, step: 1, v: 120 },
      reseed,
    ],
    canvases: [
      { id: 'e', label: '8 of 500 sample paths (thin), the ensemble mean across all 500 at each n (bold), and mean ± 1 std (dashed)', h: 230 },
      { id: 'h', label: 'Histogram of the 500 values x[n₀] across the ensemble, at the time slice n₀', h: 140 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), n = 200, K = 500, ens = range(K, () => realize(s.p, n, r));
      const m = range(n, i => mean(ens.map(e => e[i]))), sd = range(n, i => Math.sqrt(variance(ens.map(e => e[i]))));
      const lim = s.p === 'walk' ? 14 : 4, cols = [C.c2, C.c3, C.muted];
      plot(cv.e, {
        xlim: [0, n - 1], ylim: [-lim, lim], xlabel: 'n',
        series: [...ens.slice(0, 8).map((e, k) => ({ y: e, color: cols[k % 3], width: 0.9, alpha: 0.7 })), { y: m, width: 2.4 }, { y: m.map((v, i) => v + sd[i]), width: 1.5, dash: [5, 3] }, { y: m.map((v, i) => v - sd[i]), width: 1.5, dash: [5, 3] }],
        after: (c, X, Y) => vline(c, X, Y, s.t0, -lim, lim, C.ink, [2, 3], 1.25),
      });
      const slice = ens.map(e => e[s.t0]), H = hist(slice, -lim, lim, 50);
      plot(cv.h, { xlim: [-lim, lim], ylim: [0, Math.max(...H.d) * 1.15 || 1], xlabel: `x[${s.t0}]`, series: [{ x: H.x, y: H.d, type: 'bars', w: H.w, color: C.c2, alpha: 0.6 }] });
      T.out.textContent = `At n₀ = ${s.t0}: ensemble mean = ${round(m[s.t0], 3)}, variance = ${round(sd[s.t0] ** 2, 3)}. ` +
        (s.p === 'walk' ? `Theory: 0.09·(n₀ + 1) = ${round(0.09 * (s.t0 + 1), 3)}, since each step adds variance 0.3² = 0.09. The variance grows with time, so the random walk is not stationary.` :
          'Theory: mean 0 and variance 1 at every n. The statistics look the same at every time slice, as stationarity requires.');
    },
  };

  TOOLS.ergodic = {
    controls: [
      { k: 'p', type: 'select', label: 'Process', v: 'dc', opts: PROCS.filter(([k]) => k !== 'white') },
      reseed,
    ],
    canvases: [
      { id: 'x', label: 'Three realizations (first 600 samples)', h: 150 },
      { id: 'a', label: 'Running time average of each of 8 realizations, (x[0] + … + x[n−1])/n, on a log time axis. Dashed = ensemble mean (0)', h: 220 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), n = 5000, R = range(8, () => realize(s.p, n, r)), cols = [C.accent, C.c2, C.c3];
      const lim = s.p === 'walk' ? 25 : 3;
      plot(cv.x, { xlim: [0, 600], ylim: [-lim, lim], xlabel: 'n (samples)', series: R.slice(0, 3).map((x, k) => ({ y: x.slice(0, 601), color: cols[k], width: 1 })) });
      const avgs = R.map(x => { let a = 0; return x.map((v, i) => (a += v) / (i + 1)); }), idx = range(200, i => Math.round(Math.pow(10, 4 * i / 199 + 0.0)) - 1).filter(i => i < n);
      plot(cv.a, {
        xlim: [0, Math.log10(n)], ylim: [-lim, lim], xticks: [0, 1, 2, 3], xfmt: v => String(Math.pow(10, v)), xlabel: 'number of samples averaged, n',
        series: avgs.map((a, k) => ({ x: idx.map(i => Math.log10(i + 1)), y: idx.map(i => a[i]), color: [C.accent, C.c2, C.c3, C.muted][k % 4], width: 1.4 })),
        after: (c, X, Y) => { c.strokeStyle = C.ink; c.setLineDash([5, 4]); c.lineWidth = 1.5; seg(c, X(0), Y(0), X(Math.log10(n)), Y(0)); c.setLineDash([]); },
      });
      const finals = avgs.map(a => a[n - 1]);
      T.out.textContent = `After n = ${n} samples, the 8 time averages range from ${round(Math.min(...finals), 2)} to ${round(Math.max(...finals), 2)}. ` +
        ({ dc: 'Each realization keeps its own level forever: stationary but not ergodic. One recording can never reveal the ensemble mean.', walk: 'Not even stationary: time averages wander instead of settling.', phase: 'Every time average converges to 0: ergodic in the mean.', ar: 'Every time average converges to 0, slowly because neighboring samples are correlated: ergodic in the mean.' }[s.p]);
    },
  };

  /* ═══ Week 7 ═══ */
  TOOLS.autocorr = {
    controls: [
      { k: 'p', type: 'select', label: 'Process', v: 'ar', opts: [['white', 'White noise'], ['ar', 'AR(1): x[n] = a·x[n−1] + noise'], ['tele', 'Random telegraph signal (±1)'], ['sine', 'Sinusoid (period 16) + noise']] },
      { k: 'a', type: 'range', label: 'Lag-1 correlation a (AR(1) and telegraph only)', min: -0.95, max: 0.95, step: 0.05, v: 0.8 },
      { k: 'N', type: 'select', label: 'Record length', v: 2048, opts: [[256, '256 samples'], [2048, '2048 samples'], [16384, '16384 samples']] },
      reseed,
    ],
    canvases: [
      { id: 'x', label: 'One realization (first 300 samples)', h: 130 },
      { id: 'r', label: 'Normalized autocorrelation ρ[k] = R[k]/R[0]: estimate from the whole record (teal stems) vs. theory (orange line)', h: 210 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), N = s.N, x = new Array(N), q = (1 - s.a) / 2; /* telegraph switch probability, chosen so that ρ[1] = 1 − 2q = a */
      if (s.p === 'white') for (let i = 0; i < N; i++) x[i] = randn(r);
      else if (s.p === 'ar') { let v = randn(r) / Math.sqrt(1 - s.a * s.a); for (let i = 0; i < N; i++) { v = s.a * v + randn(r); x[i] = v; } }
      else if (s.p === 'tele') { let v = 1; for (let i = 0; i < N; i++) { if (r() < q) v = -v; x[i] = v; } }
      else { const ph = TAU * r(); for (let i = 0; i < N; i++) x[i] = Math.SQRT2 * Math.cos(TAU * i / 16 + ph) + randn(r); }
      const lim = Math.max(...x.slice(0, 300).map(Math.abs)) * 1.1;
      plot(cv.x, { xlim: [0, 300], ylim: [-lim, lim], xlabel: 'n', series: [{ y: x.slice(0, 301), color: C.c2, width: 1, step: s.p === 'tele' }] });
      const K = 50, est = acorr(x, K), ks = range(K + 1, k => k);
      const th = ks.map(k => (s.p === 'white' ? (k ? 0 : 1) : s.p === 'ar' ? Math.pow(s.a, k) : s.p === 'tele' ? Math.pow(1 - 2 * q, k) : (k ? 0.5 * Math.cos(TAU * k / 16) : 1)));
      plot(cv.r, { xlim: [-1, K + 1], ylim: [-1.1, 1.1], xlabel: 'lag k', ylabel: 'ρ[k]', series: [{ x: ks, y: th, width: 1.75 }, { x: ks, y: est, type: 'stem', color: C.c2, r: 2.2 }] });
      T.out.textContent = ({ white: 'White noise is uncorrelated with itself at every nonzero lag (the slider has no effect here).',
        ar: `AR(1): ρ[k] = a^|k| = ${round(s.a, 2)}^|k|, so the memory fades geometrically.${s.a < 0 ? ' Negative a makes neighbors anti-correlated, so ρ[k] alternates in sign.' : ''}`,
        tele: `Telegraph signal switching sign with probability p = (1 − a)/2 = ${round(q, 3)} per sample: ρ[k] = (1 − 2p)^|k| = a^|k|, the same as AR(1), although the waveforms look nothing alike.`,
        sine: 'A sinusoid stays correlated with itself forever: ρ[k] oscillates with the same 16-sample period, even though the noise hides it in the waveform (the slider has no effect here).' }[s.p]) +
        ` Estimates from shorter records scatter more: about ±1/√N = ±${round(1 / Math.sqrt(N), 3)} for white noise, and more for correlated signals.`;
    },
  };

  TOOLS.xcorr = {
    controls: [
      { k: 'D', type: 'range', label: 'True delay of sensor B', min: -60, max: 60, step: 1, v: 23, f: v => v + ' samples' },
      { k: 'snr', type: 'range', label: 'SNR at each sensor', min: -20, max: 10, step: 1, v: -6, f: v => v + ' dB' },
      { k: 'sig', type: 'select', label: 'Source', v: 'broad', opts: [['broad', 'Broadband (white) noise'], ['narrow', 'Narrowband noise, resonant at 0.05 cycles/sample']] },
      reseed,
    ],
    canvases: [
      { id: 'x', label: 'First 300 samples at sensor A (teal) and sensor B (orange): the same source, delayed, each with its own independent noise', h: 150 },
      { id: 'c', label: 'Cross-correlation of A and B vs. lag, from 2,048 samples: the tallest peak (dot) estimates the delay (dashed = true delay)', h: 210 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), N = 2048, pad = 80, src = new Array(N + 2 * pad);
      if (s.sig === 'broad') for (let i = 0; i < src.length; i++) src[i] = randn(r);
      else { let a = 0, b = 0; const rr = 0.98, th = TAU * 0.05; for (let i = 0; i < src.length; i++) { const v = 2 * rr * Math.cos(th) * a - rr * rr * b + randn(r) * 0.2; b = a; a = v; src[i] = v; } }
      const sp = Math.sqrt(variance(src)), g = Math.pow(10, -s.snr / 20) * sp;
      const A = range(N, i => src[i + pad] + g * randn(r)), B = range(N, i => src[i + pad - s.D] + g * randn(r));
      plot(cv.x, { xlim: [0, 300], ylim: [-4 * Math.max(sp, g), 4 * Math.max(sp, g)], xlabel: 'n (samples)', legend: [['sensor A', C.c2], ['sensor B', C.accent]], series: [{ y: A.slice(0, 301), color: C.c2, width: 1 }, { y: B.slice(0, 301), width: 1, alpha: 0.85 }] });
      const lags = range(201, i => i - 100), cc = lags.map(L => { let acc = 0; for (let n = Math.max(0, L); n < Math.min(N, N + L); n++) acc += A[n - L] * B[n]; return acc / N; });
      const peak = lags[cc.indexOf(Math.max(...cc))], mx = Math.max(...cc.map(Math.abs)) * 1.15;
      plot(cv.c, { xlim: [-100, 100], ylim: [-mx, mx], xlabel: 'lag (samples)', series: [{ x: lags, y: cc, color: C.c2, width: 1.5 }, { x: [peak], y: [Math.max(...cc)], type: 'dots', r: 5 }], after: (c, X, Y) => vline(c, X, Y, s.D, -mx, mx, C.ink) });
      T.out.textContent = `Estimated delay = ${peak} samples (true ${s.D}) → ${peak === s.D ? 'correct ✓' : 'wrong ✗'}. At ${s.snr} dB, each sensor's noise has ${round(Math.pow(10, -s.snr / 10), 1)}× the source's power.` +
        (s.sig === 'narrow' ? ' Narrowband sources give a ringing cross-correlation with many similar peaks, so the delay is ambiguous.' : ' Broadband sources give a single sharp peak, even when each sensor is dominated by noise.');
    },
  };

  /* ═══ Week 8 ═══ */
  TOOLS.wk = {
    controls: [
      { k: 'a', type: 'range', label: 'AR(1) coefficient a', min: -0.95, max: 0.95, step: 0.05, v: 0.8 },
      reseed,
    ],
    canvases: [
      { id: 'x', label: 'One realization of x[n] = a·x[n−1] + w[n], where w is white noise of variance 1 (first 400 samples)', h: 120 },
      { id: 'r', label: 'Autocorrelation R[k]: theory a^k/(1 − a²) (orange line) and estimate from 8,192 samples (teal stems)', half: true, h: 210 },
      { id: 's', label: 'Power spectral density S(f) in dB: theory (orange) and Welch estimate from the same data, averaging the spectra of many short windowed segments (thin teal)', half: true, h: 210 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), N = 8192, x = new Array(N); let v = 0;
      for (let i = 0; i < N + 100; i++) { v = s.a * v + randn(r); if (i >= 100) x[i - 100] = v; }
      const lim = 4 / Math.sqrt(1 - s.a * s.a);
      plot(cv.x, { xlim: [0, 400], ylim: [-lim, lim], xlabel: 'n', series: [{ y: x.slice(0, 401), color: C.c2, width: 1 }] });
      const K = 30, ks = range(K + 1, k => k), R0 = 1 / (1 - s.a * s.a), est = acorr(x, K).map(q => q * variance(x));
      plot(cv.r, { xlim: [-1, K + 1], ylim: [-R0 * 1.1, R0 * 1.15], xlabel: 'lag k', ylabel: 'R[k]', series: [{ x: ks, y: ks.map(k => R0 * Math.pow(s.a, k)), width: 1.75 }, { x: ks, y: est, type: 'stem', color: C.c2, r: 2 }] });
      const P = welchPsd(x, 256), th = P.f.map(f => 1 / (1 + s.a * s.a - 2 * s.a * Math.cos(TAU * f)));
      plot(cv.s, { xlim: [0, 0.5], ylim: [-15, 30], xlabel: 'frequency (cycles/sample)', ylabel: 'dB', series: [{ x: P.f, y: P.p.map(q => 10 * Math.log10(q)), color: C.c2, width: 1 }, { x: P.f, y: th.map(q => 10 * Math.log10(q)), width: 2 }] });
      T.out.textContent = `Wiener–Khinchin: S(f) = Σ R[k]·e^(−j2πfk) = 1 / |1 − a·e^(−j2πf)|². ${s.a > 0 ? 'Positive a: slowly varying, so power concentrates at low frequencies. The wider R[k], the narrower S(f).' : s.a < 0 ? 'Negative a: rapidly alternating, so power concentrates at high frequencies.' : 'a = 0: white noise, so R[k] is a single spike and S(f) is flat.'} ` +
        `Total power: the area under S(f) from f = −½ to ½ equals R[0] = 1/(1 − a²) = ${round(R0, 2)} (measured variance ${round(variance(x), 2)}).`;
    },
  };

  function coloredNoise(beta, N, r) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let k = 1; k < N / 2; k++) { const a = Math.pow(k, -beta / 2), g1 = randn(r), g2 = randn(r); re[k] = a * g1; im[k] = a * g2; re[N - k] = a * g1; im[N - k] = -a * g2; }
    ifft(re, im);
    const sd = Math.sqrt(variance(Array.from(re)));
    return Array.from(re, v => v / sd);
  }
  TOOLS.colored = {
    controls: [
      { k: 'b', type: 'range', label: 'Spectral exponent β (S(f) ∝ 1/f^β)', min: 0, max: 2.5, step: 0.1, v: 1, f: v => `${round(v, 1)}${v === 0 ? ' (white)' : Math.abs(v - 1) < 1e-9 ? ' (pink)' : Math.abs(v - 2) < 1e-9 ? ' (brown)' : ''}` },
      { type: 'button', label: '▶ Hear it', click: T => playSamples(coloredNoise(T.state.b, 32768, mulberry32(5)).map(v => v * 0.25), 22050) },
      reseed,
    ],
    canvases: [
      { id: 'x', label: 'Noise waveform, first 2,000 samples (scaled to unit variance)', h: 150 },
      { id: 's', label: 'Power spectrum on log–log axes: Welch estimate (thin teal) and the least-squares straight-line fit (dashed)', h: 220 },
    ],
    draw: (s, cv, T) => {
      const x = coloredNoise(s.b, 8192, rng(T));
      plot(cv.x, { xlim: [0, 2000], ylim: [-4, 4], xlabel: 'n', series: [{ y: x.slice(0, 2001), color: C.c2, width: 0.9 }] });
      const P = welchPsd(x, 1024), pts = P.f.map((f, k) => [f, P.p[k]]).filter(([f]) => f > 0.002);
      const lx = pts.map(([f]) => Math.log10(f)), ly = pts.map(([, p]) => 10 * Math.log10(p)), mxv = mean(lx), myv = mean(ly);
      const slope = lx.reduce((a, v, i) => a + (v - mxv) * (ly[i] - myv), 0) / lx.reduce((a, v) => a + (v - mxv) ** 2, 0);
      plot(cv.s, {
        xlim: [Math.log10(0.001), Math.log10(0.5)], ylim: [Math.min(...ly) - 5, Math.max(...ly) + 5], xticks: [-3, -2, -1], xfmt: v => String(Math.pow(10, v)), xlabel: 'frequency (cycles/sample)', ylabel: 'dB',
        series: [{ x: lx, y: ly, color: C.c2, width: 1 }, { x: lx, y: lx.map(v => myv + slope * (v - mxv)), dash: [6, 4], width: 2 }],
      });
      T.out.textContent = `Fitted slope = ${round(slope / 10, 2)} decades of power per decade of frequency, i.e. ${round(slope, 1)} dB/decade (target −β = ${round(-s.b, 1)}). ` +
        (s.b < 0.5 ? 'A flat spectrum: every frequency carries equal power, so the waveform is jagged.' : s.b < 1.5 ? 'Near 1/f (pink): equal power in every octave, so slow and fast wiggles are mixed.' : 'Steep: slow components dominate, so the waveform wanders smoothly like a random walk.');
    },
  };

  /* ═══ Week 9 ═══ */
  TOOLS.ltipsd = {
    controls: [
      { k: 'type', type: 'select', label: 'Filter', v: 'bandpass', opts: [['lowpass', 'Lowpass'], ['bandpass', 'Bandpass'], ['highpass', 'Highpass']] },
      { k: 'f0', type: 'range', label: 'Cutoff or center frequency f₀', min: 0.02, max: 0.45, step: 0.01, v: 0.1, f: v => round(v, 2) + ' cycles/sample' },
      { k: 'Q', type: 'range', label: 'Quality factor Q (sharpness)', min: 0.5, max: 15, step: 0.5, v: 4 },
      reseed,
    ],
    canvases: [
      { id: 's', label: 'PSD in dB of the white input (grey, flat at σ² = 1) and the filtered output (orange), both estimated from data, and the theory σ²·|H(f)|² (dashed)', h: 230 },
      { id: 'x', label: 'First 400 samples: white noise in (thin grey) and filtered noise out (bold orange)', h: 150 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), N = 16384, x = range(N, () => randn(r)), { b, a } = biquad(s.type, s.f0, 1, s.Q), y = Array.from(lfilter(b, a, x));
      const Px = welchPsd(x, 512), Py = welchPsd(y, 512), H = freqz(b, a, 257);
      plot(cv.s, {
        xlim: [0, 0.5], ylim: [-50, 30], xlabel: 'frequency (cycles/sample)', ylabel: 'dB',
        legend: [['input', C.muted], ['output', C.accent], ['σ²·|H(f)|²', C.ink, [5, 4]]],
        series: [{ x: Px.f, y: Px.p.map(v => 10 * Math.log10(v)), color: C.muted, width: 1 }, { x: Py.f, y: Py.p.map(v => 10 * Math.log10(v)), width: 1.75 }, { x: H.w.map(w => w / TAU), y: H.mag.map(m => 10 * Math.log10(m * m)), color: C.ink, dash: [5, 4], width: 1.5 }],
      });
      const wl = Math.max(4, 4 * Math.sqrt(variance(y)));
      plot(cv.x, { xlim: [0, 400], ylim: [-wl, wl], xlabel: 'n', series: [{ y: x.slice(0, 401), color: C.muted, width: 0.8 }, { y: y.slice(0, 401), width: 1.6 }] });
      const imp = new Float64Array(4000); imp[0] = 1; const h = lfilter(b, a, imp), theory = h.reduce((acc, v) => acc + v * v, 0);
      T.out.textContent = `Output variance: theory σ²·Σ h[n]² = ${round(theory, 3)}, measured ${round(variance(y), 3)} (input variance 1). ` +
        `The filter shapes the spectrum, S_y(f) = |H(f)|²·S_x(f), and the output variance is the area under S_y(f).` +
        (s.type === 'bandpass' && s.Q >= 8 ? ' A narrow passband leaves one frequency, so the output looks like a sinusoid whose amplitude and phase drift slowly.' : '');
    },
  };

  TOOLS.ar2 = {
    controls: [
      { k: 'f0', type: 'range', label: 'Resonant frequency (pole angle)', min: 2, max: 40, step: 0.5, v: 10, f: v => v + ' Hz' },
      { k: 'rad', type: 'range', label: 'Pole radius r (closer to 1 = sharper)', min: 0.5, max: 0.995, step: 0.005, v: 0.97 },
      { k: 'N', type: 'select', label: 'Data for estimation', v: 1000, opts: [[100, '100 samples (0.4 s)'], [1000, '1000 samples (4 s)'], [10000, '10000 samples (40 s)']] },
      reseed,
    ],
    canvases: [
      { id: 'x', label: 'AR(2) process sampled at 250 Hz: white noise through a two-pole resonant filter (at 10 Hz it resembles the EEG alpha rhythm). Up to the first 2 s shown', h: 140 },
      { id: 's', label: 'PSD in dB: true model (orange line) vs. the AR(2) model fitted by Yule–Walker (teal dashed)', half: true, h: 220 },
      { id: 'pz', label: 'z-plane: true poles (×) and Yule–Walker estimated poles (○); dashed circle = unit circle', half: true, square: true, h: 220 },
    ],
    draw: (s, cv, T) => {
      const fs = 250, th = TAU * s.f0 / fs, a1 = -2 * s.rad * Math.cos(th), a2 = s.rad * s.rad, r = rng(T), N = s.N, x = [];
      let p1 = 0, p2 = 0;
      for (let i = 0; i < N + 500; i++) { const v = -a1 * p1 - a2 * p2 + randn(r); p2 = p1; p1 = v; if (i >= 500) x.push(v); }
      const show = Math.min(N, 500), lim = Math.max(...x.slice(0, show).map(Math.abs)) * 1.1;
      plot(cv.x, { xlim: [0, show / fs], ylim: [-lim, lim], xlabel: 'time (s)', series: [{ x: range(show, i => i / fs), y: x.slice(0, show), color: C.c2, width: 1 }] });
      const ac = acorr(x, 2), e1 = (ac[1] * (1 - ac[2])) / (1 - ac[1] * ac[1]), e2 = (ac[2] - ac[1] * ac[1]) / (1 - ac[1] * ac[1]);
      const ea1 = -e1, ea2 = -e2, fr = linspace(0, fs / 2, 300);
      const S = (c1, c2) => fr.map(f => { const w = TAU * f / fs, re = 1 + c1 * Math.cos(w) + c2 * Math.cos(2 * w), im = -c1 * Math.sin(w) - c2 * Math.sin(2 * w); return -10 * Math.log10(re * re + im * im); });
      const St = S(a1, a2), Se = S(ea1, ea2), top = Math.max(...St, ...Se);
      plot(cv.s, { xlim: [0, 60], ylim: [top - 50, top + 5], xlabel: 'frequency (Hz)', ylabel: 'dB', series: [{ x: fr, y: St, width: 2 }, { x: fr, y: Se, color: C.c2, dash: [5, 4], width: 2 }] });
      pzPlot(cv.pz, quadRoots([1, ea1, ea2]), quadRoots([1, a1, a2]), 1.3);
      const er = quadRoots([1, ea1, ea2]), cplx = Math.abs(er[0][1]) > 1e-9, ef = Math.abs(Math.atan2(er[0][1], er[0][0])) * fs / TAU, erad = Math.max(...er.map(([re, im]) => Math.hypot(re, im)));
      T.out.textContent = `True a₁ = ${round(a1, 3)}, a₂ = ${round(a2, 3)} (poles at ${s.f0} Hz, radius ${s.rad}) · Yule–Walker estimate from ${N} samples: a₁ = ${round(ea1, 3)}, a₂ = ${round(ea2, 3)} → ` +
        (cplx ? `poles at ${round(ef, 1)} Hz, radius ${round(erad, 3)}.` : 'two real poles, so the fitted model has no rhythm at all.') +
        ' Short records give noisy correlation estimates and scattered poles; run again to see how much they vary.';
    },
  };

  /* ═══ Week 10 ═══ */
  TOOLS.poisson = {
    controls: [
      { k: 'lam', type: 'range', label: 'Rate λ', min: 1, max: 50, step: 1, v: 8, f: v => v + ' events/s' },
      { k: 'Tw', type: 'range', label: 'Counting window T', min: 0.05, max: 2, step: 0.05, v: 0.5, f: v => round(v, 2) + ' s' },
      reseed,
    ],
    canvases: [
      { id: 't', label: 'Five seconds of random arrivals, one tick per event (photons, electrons, or neural spikes)', h: 90 },
      { id: 'i', label: 'Histogram of the time between arrivals (bars) vs. the exponential density λe^(−λt) (line)', half: true, h: 200 },
      { id: 'c', label: 'Fraction of 4,000 windows with each count (bars) vs. the Poisson probabilities e^(−λT)(λT)^k/k! (dots)', half: true, h: 200 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), arrivals = []; let t = 0;
      while (t < 5) { t += -Math.log(1 - r()) / s.lam; if (t < 5) arrivals.push(t); }
      plot(cv.t, { xlim: [0, 5], ylim: [0, 1], yticks: [], xlabel: 'time (s)', after: (c, X, Y) => { c.strokeStyle = C.accent; c.lineWidth = 1.5; arrivals.forEach(a => seg(c, X(a), Y(0.15), X(a), Y(0.85))); } });
      const gaps = range(20000, () => -Math.log(1 - r()) / s.lam), gmax = 5 / s.lam, H = hist(gaps, 0, gmax, 50), ts = linspace(0, gmax, 200);
      plot(cv.i, { xlim: [0, gmax], ylim: [0, s.lam * 1.15], xlabel: 'time between arrivals (s)', ylabel: 'density (1/s)', series: [{ x: H.x, y: H.d, type: 'bars', w: H.w, color: C.c2 }, { x: ts, y: ts.map(v => s.lam * Math.exp(-s.lam * v)), width: 2 }] });
      const mu = s.lam * s.Tw, counts = range(4000, () => { let n = 0, tt = -Math.log(1 - r()) / s.lam; while (tt < s.Tw) { n++; tt += -Math.log(1 - r()) / s.lam; } return n; });
      const kmax = Math.ceil(mu + 5 * Math.sqrt(mu) + 3), ks = range(kmax + 1, k => k), freq = ks.map(k => counts.filter(c => c === k).length / counts.length);
      let lp = -mu; const pmf = ks.map(k => { if (k) lp += Math.log(mu) - Math.log(k); return Math.exp(lp); });
      plot(cv.c, { xlim: [-0.5, kmax + 0.5], ylim: [0, Math.max(...freq, ...pmf) * 1.2], xlabel: 'events in one window, k', ylabel: 'probability', series: [{ x: ks, y: freq, type: 'bars', w: 0.8, color: C.c2 }, { x: ks, y: pmf, type: 'dots', r: 3 }] });
      const m = mean(counts), v = variance(counts);
      T.out.textContent = `Mean count = ${round(m, 2)}, variance = ${round(v, 2)} (Poisson: both equal λT = ${round(mu, 2)}) · windows with zero events: ${pct(freq[0])} (theory e^(−λT) = ${pct(Math.exp(-mu))}) · ` +
        `relative fluctuation σ/mean = 1/√(λT) = ${round(1 / Math.sqrt(mu), 3)}. This is shot noise: count more events, and the relative noise shrinks.`;
    },
  };

  TOOLS.noisechain = {
    controls: [
      { k: 'R', type: 'range', label: 'Source resistance', min: 1, max: 6, step: 0.1, v: 3, f: v => { const R = Math.pow(10, v); return R >= 1e6 ? round(R / 1e6, 1) + ' MΩ' : R >= 1e3 ? round(R / 1e3, 1) + ' kΩ' : round(R, 0) + ' Ω'; } },
      { k: 'T', type: 'range', label: 'Source temperature', min: 4, max: 400, step: 1, v: 290, f: v => v + ' K' },
      { k: 'B', type: 'range', label: 'Bandwidth', min: 2, max: 7, step: 0.1, v: 4, f: v => { const B = Math.pow(10, v); return B >= 1e6 ? round(B / 1e6, 1) + ' MHz' : B >= 1e3 ? round(B / 1e3, 1) + ' kHz' : round(B, 0) + ' Hz'; } },
      { k: 'sig', type: 'range', label: 'Signal (rms)', min: 0.01, max: 10, step: 0.01, v: 0.5, f: v => v + ' µV' },
      { k: 'G1', type: 'range', label: 'Stage 1 power gain', min: 0, max: 40, step: 1, v: 20, f: v => v + ' dB' },
      { k: 'F1', type: 'range', label: 'Stage 1 noise figure', min: 0.5, max: 10, step: 0.1, v: 2, f: v => v + ' dB' },
      { k: 'F2', type: 'range', label: 'Stage 2 noise figure', min: 1, max: 20, step: 0.5, v: 10, f: v => v + ' dB' },
    ],
    canvases: [
      { id: 'b', label: 'Share of the total noise power, referred to the input, from the source resistor and each amplifier stage (Friis formula)', half: true, h: 220 },
      { id: 'x', label: 'A 1 kHz tone at the signal level (orange) and the same tone with the total noise added (teal), referred to the input', half: true, h: 220 },
    ],
    draw: (s, cv, T) => {
      const k = 1.380649e-23, T0 = 290, R = Math.pow(10, s.R), B = Math.pow(10, s.B), vn2 = 4 * k * s.T * R * B;
      const F1 = Math.pow(10, s.F1 / 10), F2 = Math.pow(10, s.F2 / 10), G1 = Math.pow(10, s.G1 / 10);
      const n1 = (F1 - 1) * 4 * k * T0 * R * B, n2 = ((F2 - 1) / G1) * 4 * k * T0 * R * B, tot = vn2 + n1 + n2;
      const parts = [vn2, n1, n2].map(v => v / tot * 100);
      plot(cv.b, {
        xlim: [-0.6, 2.6], ylim: [0, 105], xticks: [0, 1, 2], xfmt: v => ['source (thermal)', 'stage 1', 'stage 2'][v], ylabel: '% of noise',
        after: (c, X, Y) => drawSeries(c, { x: [0, 1, 2], y: parts, type: 'bars', w: 0.6, alpha: 0.7 }, X, Y, 0, 105),
      });
      const sigV = s.sig * 1e-6, snr = sigV * sigV / tot, r = mulberry32(2), fs = 50000, n = 500, nsd = Math.sqrt(tot);
      const tt = range(n, i => i / fs * 1000), y = range(n, i => (sigV * Math.SQRT2 * Math.sin(TAU * 1000 * i / fs) + nsd * randn(r)) * 1e6), lim = Math.max(...y.map(Math.abs)) * 1.1;
      plot(cv.x, { xlim: [0, tt[n - 1]], ylim: [-lim, lim], xlabel: 'ms', ylabel: 'µV', series: [{ x: tt, y, color: C.c2, width: 1 }, { x: tt, y: tt.map(t => s.sig * Math.SQRT2 * Math.sin(TAU * t)), width: 2 }] });
      const Ftot = (tot / vn2), vrms = Math.sqrt(vn2) * 1e6, big = ['the source resistor’s thermal noise', 'stage 1', 'stage 2'][parts.indexOf(Math.max(...parts))];
      T.out.textContent = `Source thermal noise √(4kTRB) = ${round(vrms, 3)} µV rms · system noise figure F₁ + (F₂ − 1)/G₁ = ${round(10 * Math.log10(1 + (n1 + n2) / (4 * k * T0 * R * B)), 2)} dB · ` +
        `SNR = ${round(10 * Math.log10(snr), 1)} dB (total noise ${round(10 * Math.log10(Ftot), 1)} dB above the source alone). Largest noise contributor: ${big}. A high-gain, low-noise first stage hides everything after it.`;
    },
  };

  /* ═══ Week 11 ═══ */
  TOOLS.roc = {
    controls: [
      { k: 'd', type: 'range', label: "Separation d′ (distance between means, in noise std)", min: 0, max: 4, step: 0.1, v: 1.5 },
      { k: 'th', type: 'range', label: 'Decision threshold (say “signal” above it)', min: -3, max: 6, step: 0.05, v: 1 },
    ],
    canvases: [
      { id: 'p', label: 'Distribution of the observation under noise only (H₀, teal) and signal + noise (H₁, orange). Shaded right of the threshold: false alarms (teal) and detections (orange)', half: true, h: 240 },
      { id: 'r', label: 'ROC curve: detection rate vs. false-alarm rate as the threshold sweeps (dot = current threshold; dashed diagonal = guessing)', half: true, square: true, h: 240 },
    ],
    draw: (s, cv, T) => {
      const xs = linspace(-4, 8, 600);
      plot(cv.p, {
        xlim: [-4, 8], ylim: [0, 0.56], xlabel: 'observation (in noise std)', ylabel: 'density',
        legend: [['H₀: noise', C.c2], ['H₁: signal + noise', C.accent]],
        series: [{ x: xs, y: xs.map(v => normPdf(v)), color: C.c2, width: 2 }, { x: xs, y: xs.map(v => normPdf(v, s.d)), width: 2 }],
        after: (c, X, Y) => {
          for (const [m, col, al] of [[s.d, C.accent, 0.3], [0, C.c2, 0.45]]) {
            c.fillStyle = col; c.globalAlpha = al; c.beginPath(); c.moveTo(X(s.th), Y(0));
            xs.filter(v => v >= s.th).forEach(v => c.lineTo(X(v), Y(normPdf(v, m)))); c.lineTo(X(8), Y(0)); c.fill();
          }
          c.globalAlpha = 1; vline(c, X, Y, s.th, 0, 0.56, C.ink, [], 1.75);
        },
      });
      const pfa = 1 - normCdf(s.th), pd = 1 - normCdf(s.th - s.d), ts = linspace(-6, 10, 300);
      plot(cv.r, {
        xlim: [0, 1], ylim: [0, 1], xlabel: 'false-alarm rate', ylabel: 'detection rate',
        series: [{ x: [0, 1], y: [0, 1], color: C.muted, dash: [4, 3], width: 1 }, { x: ts.map(t => 1 - normCdf(t)), y: ts.map(t => 1 - normCdf(t - s.d)), width: 2 }, { x: [pfa], y: [pd], type: 'dots', r: 5, color: C.ink }],
      });
      T.out.textContent = `Detection rate = ${pct(pd)} · false-alarm rate = ${pct(pfa)} · miss rate = ${pct(1 - pd)} · area under the ROC curve (AUC) = Φ(d′/√2) = ${round(normCdf(s.d / Math.SQRT2), 3)} (0.5 = guessing, 1 = perfect). ` +
        'Moving the threshold trades one error for the other; only a larger d′ improves both.';
    },
  };

  TOOLS.matched = {
    controls: [
      { k: 'pulse', type: 'select', label: 'Pulse', v: 'chirp', opts: [['rect', 'Rectangular'], ['chirp', 'Chirp (radar / sonar)'], ['burst', 'Tone burst']] },
      { k: 'snr', type: 'range', label: 'SNR per sample (pulse power / noise variance)', min: -20, max: 5, step: 1, v: -4, f: v => v + ' dB' },
      { k: 'det', type: 'select', label: 'Receiver', v: 'mf', opts: [['mf', 'Matched filter'], ['avg', 'Moving average (same length)'], ['none', 'No filtering']] },
      reseed,
    ],
    canvases: [
      { id: 'x', label: 'Received signal: one 64-sample pulse hidden in white noise (shaded = where the pulse really is)', h: 160 },
      { id: 'y', label: 'Receiver output in units of its own noise std σ (dashed = ±4σ detection threshold; shaded = where a correct peak can appear)', h: 190 },
    ],
    draw: (s, cv, T) => {
      const L = 64, p = range(L, n => (s.pulse === 'rect' ? 1 : s.pulse === 'chirp' ? Math.sin(TAU * (0.02 * n + 0.003 * n * n)) : Math.sin(TAU * 0.15 * n) * Math.sin(Math.PI * n / L)));
      const Ep = p.reduce((a, v) => a + v * v, 0), pn = p.map(v => v / Math.sqrt(Ep / L));
      const r = rng(T), N = 1024, at = 300 + Math.floor(r() * 400), sd = Math.pow(10, -s.snr / 20);
      const x = range(N, n => (n >= at && n < at + L ? pn[n - at] : 0) + sd * randn(r));
      plot(cv.x, { xlim: [0, N], ylim: [-4 * sd - 2, 4 * sd + 2], xlabel: 'n', series: [{ y: x, color: C.c2, width: 0.8 }], after: (c, X, Y) => { c.fillStyle = C.accent; c.globalAlpha = 0.15; c.fillRect(X(at), Y(4 * sd + 2), X(at + L) - X(at), Y(-4 * sd - 2) - Y(4 * sd + 2)); c.globalAlpha = 1; } });
      const h = s.det === 'mf' ? [...pn].reverse() : s.det === 'avg' ? new Array(L).fill(1) : [1];
      const y = Array.from(lfilter(h, [1], x)), hn = Math.sqrt(h.reduce((a, v) => a + v * v, 0)) * sd, z = y.map(v => v / hn);
      const az = z.map(Math.abs), mag = Math.max(...az), pk = az.indexOf(mag), lim = Math.max(6, mag) * 1.1;
      plot(cv.y, {
        xlim: [0, N], ylim: [-lim, lim], xlabel: 'n', ylabel: 'output / σ', series: [{ y: z, width: 1.2 }],
        after: (c, X, Y) => { c.strokeStyle = C.ink; c.setLineDash([5, 4]); c.lineWidth = 1.25; seg(c, X(0), Y(4), X(N), Y(4)); seg(c, X(0), Y(-4), X(N), Y(-4)); c.setLineDash([]); c.fillStyle = C.accent; c.globalAlpha = 0.15; c.fillRect(X(at), Y(lim), X(at + 2 * L) - X(at), Y(-lim) - Y(lim)); c.globalAlpha = 1; },
      });
      const found = pk >= at - 2 && pk <= at + 2 * L && mag > 4;
      T.out.textContent = `Largest output = ${round(mag, 1)}σ at n = ${pk} (pulse starts at ${at}) → ${found ? 'detected ✓' : 'missed ✗'}. ` +
        `Matched-filter theory: peak SNR = E/σ² = ${round(10 * Math.log10(L) + s.snr, 1)} dB, so its expected peak is ${round(Math.sqrt(L) * Math.pow(10, s.snr / 20), 1)}σ. No other linear filter does better.` +
        (s.det === 'avg' && s.pulse === 'rect' ? ' For a rectangular pulse the moving average is the matched filter, so the two give the same result.' : '');
    },
  };

  /* ═══ Week 12 ═══ */
  TOOLS.wiener = {
    controls: [
      { k: 'fc', type: 'range', label: 'Signal bandwidth (−3 dB point)', min: 0.005, max: 0.1, step: 0.005, v: 0.02, f: v => round(v, 3) + ' cycles/sample' },
      { k: 'sn', type: 'range', label: 'Noise std (signal std = 1)', min: 0.1, max: 3, step: 0.1, v: 1 },
      { k: 'lp', type: 'range', label: 'Compare: ideal lowpass cutoff', min: 0.005, max: 0.25, step: 0.005, v: 0.05, f: v => round(v, 3) + ' cycles/sample' },
      reseed,
    ],
    canvases: [
      { id: 't', label: '600 samples: clean signal (dashed), noisy measurement (thin grey), Wiener estimate (orange), ideal-lowpass estimate (purple)', h: 220 },
      { id: 'f', label: 'Signal PSD S (orange) and noise PSD N (teal) in dB, the Wiener gain S/(S + N) (dashed, on a linear 0 to 1 scale labeled at right), and the lowpass cutoff (dotted purple)', h: 200 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), N = 4096, Gm = k => { const f = Math.min(k, N - k) / N; return 1 / Math.sqrt(1 + (f / s.fc) ** 4); };
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let i = 0; i < N; i++) re[i] = randn(r);
      fft(re, im);
      let norm = 0; for (let k = 0; k < N; k++) norm += Gm(k) ** 2; norm = Math.sqrt(norm / N);
      for (let k = 0; k < N; k++) { const g = Gm(k) / norm; re[k] *= g; im[k] *= g; }
      const sr = Float64Array.from(re), si = Float64Array.from(im); ifft(sr, si); const clean = Array.from(sr);
      const noisy = clean.map(v => v + s.sn * randn(r));
      const nr = Float64Array.from(noisy), ni = new Float64Array(N); fft(nr, ni);
      const filt = H => { const a = Float64Array.from(nr), b = Float64Array.from(ni); for (let k = 0; k < N; k++) { a[k] *= H(k); b[k] *= H(k); } ifft(a, b); return Array.from(a); };
      const Hw = k => { const S = (Gm(k) / norm) ** 2; return S / (S + s.sn * s.sn); }, wien = filt(Hw), lpf = filt(k => (Math.min(k, N - k) / N <= s.lp ? 1 : 0));
      const t0 = 1000, L = 600, lim = Math.max(3, 3 * s.sn);
      plot(cv.t, {
        xlim: [0, L], ylim: [-lim, lim], xlabel: 'n',
        legend: [['clean', C.ink, [5, 3]], ['Wiener', C.accent], ['lowpass', C.c3]],
        series: [{ y: noisy.slice(t0, t0 + L), color: C.muted, width: 0.7, alpha: 0.6 }, { y: lpf.slice(t0, t0 + L), color: C.c3, width: 1.5 }, { y: wien.slice(t0, t0 + L), width: 2 }, { y: clean.slice(t0, t0 + L), color: C.ink, dash: [5, 3], width: 1.5 }],
      });
      const ks = range(N / 2, k => k), fx = ks.map(k => k / N);
      plot(cv.f, {
        xlim: [0, 0.25], ylim: [-45, 25], xlabel: 'frequency (cycles/sample)', ylabel: 'dB',
        series: [{ x: fx, y: ks.map(k => 10 * Math.log10((Gm(k) / norm) ** 2)), width: 2 }, { x: [0, 0.25], y: [10 * Math.log10(s.sn * s.sn), 10 * Math.log10(s.sn * s.sn)], color: C.c2, width: 2 }, { x: fx, y: ks.map(k => -40 + 40 * Hw(k)), color: C.ink, dash: [5, 4], width: 1.5 }],
        after: (c, X, Y) => {
          /* Right-hand labels for the gain curve: gain g is drawn at −40 + 40·g dB. */
          c.fillStyle = C.ink; c.font = '11px system-ui, -apple-system, sans-serif'; c.textAlign = 'right'; c.textBaseline = 'middle';
          [[1, 0], [0.5, -20], [0, -40]].forEach(([g, d]) => c.fillText('gain ' + g, X(0.25) - 3, Y(d)));
          vline(c, X, Y, s.lp, -45, 25, C.c3, [2, 3], 1.25);
        },
      });
      const mse = a => mean(a.map((v, i) => (v - clean[i]) ** 2));
      const ratio = 1 / (norm * norm * s.sn * s.sn) - 1, fh = ratio > 0 ? s.fc * Math.pow(ratio, 0.25) : 0;
      T.out.textContent = `Mean squared error: noisy ${round(mse(noisy), 3)} · lowpass ${round(mse(lpf), 3)} · Wiener ${round(mse(wien), 3)}. ` +
        (fh > 0 ? `The Wiener gain falls to ½ at f ≈ ${round(fh, 3)} cycles/sample, where S = N. ` : 'Noise exceeds the signal at every frequency, so the Wiener gain stays below ½ everywhere. ') +
        'The Wiener filter weighs each frequency by how much of it is signal, and no linear filter has lower expected error.';
    },
  };

  TOOLS.kalman = {
    controls: [
      { k: 'q', type: 'range', label: 'True random acceleration q (std per step)', min: 0.01, max: 1, step: 0.01, v: 0.1 },
      { k: 'rr', type: 'range', label: 'Measurement noise std (position units)', min: 0.5, max: 20, step: 0.5, v: 5 },
      { k: 'qm', type: 'range', label: "Filter's assumed acceleration std (× the true q)", min: -2, max: 2, step: 0.1, v: 0, f: v => '×' + round(Math.pow(10, v), v < 0 ? 2 : 1) },
      reseed,
    ],
    canvases: [
      { id: 't', label: 'True position (dashed), noisy measurements (teal dots), and the Kalman estimate (bold orange) with the filter’s own ±2σ uncertainty band (shaded)', h: 250 },
      { id: 'g', label: 'Kalman gain for position (0 = ignore the new measurement, 1 = trust it completely)', h: 130 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), N = 150, dt = 1, qf = s.q * Math.pow(10, s.qm), R = s.rr * s.rr;
      let px = 0, pv = 1; const truth = [], meas = [];
      /* Constant-velocity motion with random acceleration, exactly the model the filter assumes (when qm = 0). */
      for (let k = 0; k < N; k++) { if (k) { const acc = s.q * randn(r); px += pv * dt + 0.5 * acc * dt * dt; pv += acc * dt; } truth.push(px); meas.push(px + s.rr * randn(r)); }
      let x = [meas[0], 0], P = [[R, 0], [0, 10]]; const est = [], band = [], gain = [];
      const Qm = [[qf * qf * dt ** 4 / 4, qf * qf * dt ** 3 / 2], [qf * qf * dt ** 3 / 2, qf * qf * dt * dt]];
      for (let k = 0; k < N; k++) {
        if (k) {
          x = [x[0] + dt * x[1], x[1]];
          P = [[P[0][0] + dt * (P[1][0] + P[0][1]) + dt * dt * P[1][1] + Qm[0][0], P[0][1] + dt * P[1][1] + Qm[0][1]], [P[1][0] + dt * P[1][1] + Qm[1][0], P[1][1] + Qm[1][1]]];
        }
        const S = P[0][0] + R, K = [P[0][0] / S, P[1][0] / S], innov = meas[k] - x[0];
        x = [x[0] + K[0] * innov, x[1] + K[1] * innov];
        P = [[(1 - K[0]) * P[0][0], (1 - K[0]) * P[0][1]], [P[1][0] - K[1] * P[0][0], P[1][1] - K[1] * P[0][1]]];
        est.push(x[0]); band.push(2 * Math.sqrt(Math.max(P[0][0], 0))); gain.push(K[0]);
      }
      const lo = Math.min(...meas, ...truth) - 5, hi = Math.max(...meas, ...truth) + 5;
      plot(cv.t, {
        xlim: [0, N - 1], ylim: [lo, hi], xlabel: 'time step', ylabel: 'position',
        series: [{ y: meas, type: 'dots', r: 1.8, color: C.c2, alpha: 0.6 }, { y: truth, color: C.ink, dash: [5, 3], width: 1.5 }, { y: est, width: 2.2 }],
        after: (c, X, Y) => {
          c.fillStyle = C.accent; c.globalAlpha = 0.15; c.beginPath();
          est.forEach((v, i) => (i ? c.lineTo(X(i), Y(v + band[i])) : c.moveTo(X(i), Y(v + band[i]))));
          for (let i = N - 1; i >= 0; i--) c.lineTo(X(i), Y(est[i] - band[i]));
          c.fill(); c.globalAlpha = 1;
        },
      });
      plot(cv.g, { xlim: [0, N - 1], ylim: [0, 1.05], xlabel: 'time step', ylabel: 'gain', series: [{ y: gain, color: C.c3, width: 2 }] });
      const rm = a => Math.sqrt(mean(a.map((v, i) => (v - truth[i]) ** 2)));
      const inside = est.filter((v, i) => Math.abs(v - truth[i]) <= band[i]).length / N;
      T.out.textContent = `RMS error: raw measurements ${round(rm(meas), 2)} · Kalman estimate ${round(rm(est), 2)} · final gain ${round(gain[N - 1], 2)} · truth inside the ±2σ band ${pct(inside)} of the time (ideal ≈ 95%). ` +
        (s.qm < -0.5 ? 'Assuming too little process noise makes the filter overconfident and sluggish: its band is too narrow, and it lags behind real changes.' :
          s.qm > 0.5 ? 'Assuming too much process noise makes the filter jumpy: it trusts every measurement, and its band is wider than it needs to be.' :
          'With the right noise model, the filter is both smooth and honest about its uncertainty.');
    },
  };
})();
