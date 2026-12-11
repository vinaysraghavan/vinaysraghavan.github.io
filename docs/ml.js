/* Interactive Machine Learning for Signals, Information and Data syllabus: one demo per class. Requires course.js. */
(() => {
  'use strict';
  const { TAU, C, clamp, range, linspace, round, mulberry32, prep, seg, plot, magSpec, animate, TOOLS } = window.Course;

  /* ——— Shared helpers ——— */
  const randn = r => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(TAU * r());
  const rng = (T, k = 1) => mulberry32((T.seed || 1) * 7919 + k);
  const reseed = { type: 'button', label: '↻ New data', click: T => { T.seed = (T.seed || 1) + 1; T.draw(); } };
  const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
  const variance = (a, m = mean(a)) => a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length || 1);
  const pct = v => round(100 * v, 1) + '%';
  const sigmoid = z => 1 / (1 + Math.exp(-clamp(z, -40, 40)));
  const pow10 = v => Math.pow(10, v);
  const fmtPow = v => { const x = pow10(v); return x >= 100 ? round(x, 0) : x >= 1 ? round(x, 2) : x >= 0.01 ? round(x, 3) : x.toExponential(0); };
  const PAL = ['#2f7a87', '#b5562f', '#7a62a8', '#5b8c3a', '#c49a2c', '#8a4f7d', '#3b6fb6', '#7a7a7a'];

  function solve(A, B) { // Gauss–Jordan with partial pivoting; A n×n, B n×k
    const n = A.length, k = B[0].length, M = A.map((row, i) => [...row, ...B[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      const d = Math.abs(M[c][c]) < 1e-14 ? 1e-14 : M[c][c];
      for (let j = c; j < n + k; j++) M[c][j] /= d;
      for (let r = 0; r < n; r++) if (r !== c && M[r][c]) { const f = M[r][c]; for (let j = c; j < n + k; j++) M[r][j] -= f * M[c][j]; }
    }
    return M.map(row => row.slice(n));
  }
  /* Least squares with an optional ridge penalty (not applied to column 0 if noPenalty0). */
  function lstsq(X, y, lam = 0, noPenalty0 = false) {
    const p = X[0].length, n = X.length;
    const A = range(p, i => range(p, j => { let s = 0; for (let r = 0; r < n; r++) s += X[r][i] * X[r][j]; return s + (i === j && !(noPenalty0 && i === 0) ? lam : 0); }));
    const b = range(p, i => { let s = 0; for (let r = 0; r < n; r++) s += X[r][i] * y[r]; return [s]; });
    return solve(A, b).map(r => r[0]);
  }
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  function cholesky(A) {
    const n = A.length, L = range(n, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      let s = A[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
    }
    return L;
  }
  function jacobiEig(S) { // eigenvalues of a symmetric matrix, descending
    const n = S.length, A = S.map(r => [...r]);
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] ** 2;
      if (off < 1e-12) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-14) continue;
        const th = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]), c = Math.cos(th), s = Math.sin(th);
        for (let k = 0; k < n; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq; }
        for (let k = 0; k < n; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = c * apk - s * aqk; A[q][k] = s * apk + c * aqk; }
      }
    }
    return range(n, i => A[i][i]).sort((a, b) => b - a);
  }
  /* Legendre polynomial features on x ∈ [0, 1] (well conditioned up to high degree). */
  function legendre(x, d) {
    const t = 2 * x - 1, P = [1];
    if (d >= 1) P.push(t);
    for (let k = 2; k <= d; k++) P.push(((2 * k - 1) * t * P[k - 1] - (k - 1) * P[k - 2]) / k);
    return P;
  }
  function polyFit(xs, ys, d, lam = 1e-9) { const w = lstsq(xs.map(x => legendre(x, d)), ys, lam * xs.length); return x => dot(legendre(x, d), w); }
  const truth = x => Math.sin(TAU * x);
  function sineData(n, noise, r) { const xs = range(n, () => r()).sort((a, b) => a - b); return { xs, ys: xs.map(x => truth(x) + noise * randn(r)) }; }

  /* Two-class 2-D datasets in roughly [−3, 3]². */
  const DATA_OPTS = [['blobs', 'Two blobs'], ['moons', 'Two moons'], ['circles', 'Circles'], ['xor', 'XOR'], ['spiral', 'Spirals']];
  function dataset(name, n, noise, r) {
    const X = [], y = [];
    for (let i = 0; i < n; i++) {
      const c = i % 2; let a, b;
      if (name === 'blobs') { a = (c ? 1.1 : -1.1) + (0.5 + noise) * randn(r); b = (c ? 0.5 : -0.5) + (0.5 + noise) * randn(r); }
      else if (name === 'moons') { const t = Math.PI * r(); const px = c ? 1 - Math.cos(t) : Math.cos(t), py = c ? 0.5 - Math.sin(t) : Math.sin(t); a = 1.7 * (px - 0.5) + noise * 0.7 * randn(r); b = 1.7 * (py - 0.25) + noise * 0.7 * randn(r); }
      else if (name === 'circles') { const t = TAU * r(), R = c ? 0.9 : 2.1; a = R * Math.cos(t) + noise * 0.6 * randn(r); b = R * Math.sin(t) + noise * 0.6 * randn(r); }
      else if (name === 'xor') { const q = Math.floor(r() * 2), sx = q ? 1 : -1, sy = c ? -sx : sx; a = 1.25 * sx + (0.45 + noise * 0.5) * randn(r); b = 1.25 * sy + (0.45 + noise * 0.5) * randn(r); }
      else { const t = 0.25 + 0.75 * r(), ang = 3 * Math.PI * t + (c ? Math.PI : 0); a = 2.6 * t * Math.cos(ang) + noise * 0.35 * randn(r); b = 2.6 * t * Math.sin(ang) + noise * 0.35 * randn(r); }
      X.push([a, b]); y.push(c);
    }
    return { X, y };
  }
  const acc = (f, X, y) => mean(X.map((x, i) => ((f(x[0], x[1]) > 0.5 ? 1 : 0) === y[i] ? 1 : 0)));

  /* Decision-region plot: shading by P(class 1), the 0.5 boundary (marching squares), training points filled, test points as rings. */
  function region(cv, o) {
    const L = o.lim || 3, N = o.res || 64, d = (2 * L) / N, lev = o.level ?? 0.5;
    const G = grid(o.f, L, N);
    return plot(cv, {
      xlim: [-L, L], ylim: [-L, L], xticks: [], yticks: [], xlabel: o.xlabel, ylabel: o.ylabel,
      after: (c, X, Y) => {
        for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
          const p = (G[i][j] + G[i + 1][j] + G[i][j + 1] + G[i + 1][j + 1]) / 4;
          c.fillStyle = p > lev ? C.accent : C.c2; c.globalAlpha = 0.06 + 0.3 * Math.min(1, Math.abs(p - lev) * 2);
          cell(c, X(-L + i * d), Y(-L + (j + 1) * d), X(-L + (i + 1) * d), Y(-L + j * d));
        }
        c.globalAlpha = 1; c.strokeStyle = C.ink; c.lineWidth = 1.6;
        contour(c, X, Y, G, L, N, lev);
        dots(c, X, Y, o.test, false); dots(c, X, Y, o.train, true);
        if (o.after) o.after(c, X, Y);
      },
    });
  }
  /* Fill a grid cell with pixel-aligned edges, so translucent neighbors don't overlap into visible seams. */
  function cell(c, x0, y0, x1, y1) { const a = Math.round(x0), b = Math.round(y0); c.fillRect(a, b, Math.round(x1) - a, Math.round(y1) - b); }
  /* Marching-squares contour of grid G (values on an (N+1)² lattice over [−L, L]²) at level lev. */
  function contour(c, X, Y, G, L, N, lev) {
    const d = (2 * L) / N, at = (i, j) => G[i][j] - lev, P = (i, j) => [X(-L + i * d), Y(-L + j * d)];
    c.beginPath();
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const v = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], pts = [];
      for (let e = 0; e < 4; e++) { const a = v[e], b = v[(e + 1) % 4]; if ((a > 0) !== (b > 0)) { const t = a / (a - b), A = q[e], B = q[(e + 1) % 4]; pts.push([A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1])]); } }
      for (let k = 0; k + 1 < pts.length; k += 2) { c.moveTo(...pts[k]); c.lineTo(...pts[k + 1]); }
    }
    c.stroke();
  }
  const grid = (f, L, N) => range(N + 1, i => range(N + 1, j => f(-L + (i * 2 * L) / N, -L + (j * 2 * L) / N)));
  function dots(c, X, Y, D, filled) {
    if (!D) return;
    D.X.forEach((p, i) => {
      c.beginPath(); c.arc(X(p[0]), Y(p[1]), filled ? 3.3 : 2.6, 0, TAU);
      if (filled) { c.fillStyle = D.y[i] ? C.accent : C.c2; c.fill(); c.strokeStyle = C.bg; c.lineWidth = 0.8; c.stroke(); }
      else { c.strokeStyle = D.y[i] ? C.accent : C.c2; c.globalAlpha = 0.55; c.lineWidth = 1; c.stroke(); c.globalAlpha = 1; }
    });
  }
  const vline = (c, X, Y, x, y0, y1, col = C.ink, dash = [4, 3]) => { c.strokeStyle = col; c.lineWidth = 1.3; c.setLineDash(dash); seg(c, X(x), Y(y0), X(x), Y(y1)); c.setLineDash([]); };

  /* Logistic regression by Newton's method on a feature map. */
  function fitLogistic(Phi, y, lam = 1e-3) {
    const p = Phi[0].length, n = Phi.length; let w = new Array(p).fill(0);
    for (let it = 0; it < 30; it++) {
      const pr = Phi.map(f => sigmoid(dot(f, w)));
      const g = range(p, j => Phi.reduce((s, f, i) => s + f[j] * (pr[i] - y[i]), 0) / n + (j ? lam * w[j] : 0));
      const H = range(p, a => range(p, b => Phi.reduce((s, f, i) => s + f[a] * f[b] * pr[i] * (1 - pr[i]), 0) / n + (a === b && a ? lam : 0) + (a === b ? 1e-9 : 0)));
      const step = solve(H, g.map(v => [v])).map(r => r[0]);
      w = w.map((v, j) => v - step[j]);
      if (Math.max(...step.map(Math.abs)) < 1e-7) break;
    }
    return w;
  }
  const FEATS = {
    linear: (a, b) => [1, a, b],
    quadratic: (a, b) => [1, a, b, a * a, b * b, a * b],
    cubic: (a, b) => [1, a, b, a * a, b * b, a * b, a * a * a, b * b * b, a * a * b, a * b * b],
  };

  /* ═══ Week 1: learning from data ═══ */
  TOOLS.loss = {
    controls: [
      { k: 'w', type: 'range', label: 'Slope w', min: -1, max: 3, step: 0.01, v: 0.2 },
      { k: 'b', type: 'range', label: 'Intercept b', min: -2, max: 4, step: 0.01, v: 0.3 },
      { k: 'loss', type: 'select', label: 'Loss', v: 'mse', opts: [['mse', 'Squared error'], ['mae', 'Absolute error'], ['huber', 'Huber']] },
      { k: 'out', type: 'range', label: 'Outliers (points pushed upward)', min: 0, max: 6, step: 1, v: 0 },
      { type: 'button', label: 'Fit: minimize the loss', click: T => { T.set('w', +round(T.best.w, 2)); T.set('b', +round(T.best.b, 2)); T.draw(); } },
      reseed,
    ],
    canvases: [
      { id: 'd', label: 'Data (dots), your line (orange) with its residuals (thin lines), and the best fit for the chosen loss (dashed)', h: 240 },
      { id: 'l', label: 'Average loss of your line as its slope w changes (intercept b held at its current value); the dot is your line', h: 160 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), n = 30, xs = range(n, i => (i / (n - 1)) * 4 - 2), ys = xs.map(x => 1 + 0.8 * x + 0.4 * randn(r));
      for (let k = 0; k < s.out; k++) ys[(k * 7 + 3) % n] += 3.5 + 2 * r();
      const Lf = { mse: e => e * e, mae: e => Math.abs(e), huber: e => (Math.abs(e) < 1 ? 0.5 * e * e : Math.abs(e) - 0.5) }[s.loss];
      const loss = (w, b) => mean(xs.map((x, i) => Lf(ys[i] - w * x - b)));
      let best = { w: 0, b: 0, L: Infinity };
      for (let w = -1; w <= 3; w += 0.05) for (let b = -2; b <= 4; b += 0.05) { const L = loss(w, b); if (L < best.L) best = { w, b, L }; }
      for (let st = 0.025; st > 1e-4; st /= 2) { let imp = true; while (imp) { imp = false; for (const [dw, db] of [[st, 0], [-st, 0], [0, st], [0, -st]]) { const L = loss(best.w + dw, best.b + db); if (L < best.L - 1e-12) { best = { w: best.w + dw, b: best.b + db, L }; imp = true; } } } }
      T.best = best;
      const ex = [-2.3, 2.3];
      plot(cv.d, {
        xlim: ex, ylim: [-2.5, 8], xlabel: 'x', ylabel: 'y',
        series: [{ x: ex, y: ex.map(x => best.w * x + best.b), color: C.ink, dash: [5, 4], width: 1.5 }, { x: ex, y: ex.map(x => s.w * x + s.b), width: 2.2 }, { x: xs, y: ys, type: 'dots', r: 3.2, color: C.c2 }],
        after: (c, X, Y) => { c.strokeStyle = C.muted; c.globalAlpha = 0.5; c.lineWidth = 1; xs.forEach((x, i) => seg(c, X(x), Y(ys[i]), X(x), Y(s.w * x + s.b))); c.globalAlpha = 1; },
      });
      const ws = linspace(-1, 3, 200), Ls = ws.map(w => loss(w, s.b));
      plot(cv.l, { xlim: [-1, 3], ylim: [0, Math.max(...Ls) * 1.05], xlabel: 'slope w', ylabel: 'average loss', series: [{ x: ws, y: Ls, width: 2, color: C.c3 }, { x: [s.w], y: [loss(s.w, s.b)], type: 'dots', r: 5 }] });
      const name = { mse: 'squared-error', mae: 'absolute-error', huber: 'Huber' }[s.loss];
      T.out.textContent = `Your line: average loss ${round(loss(s.w, s.b), 3)} · best ${name} fit: w = ${round(best.w, 2)}, b = ${round(best.b, 2)}, loss ${round(best.L, 3)} (the data came from w = 0.8, b = 1).` +
        (s.out && s.loss === 'mse' ? ' Squaring lets a few outliers drag the best fit toward them; try absolute or Huber loss.' : s.out ? ' Absolute and Huber losses grow only linearly for large residuals, so the outliers pull the best fit much less.' : '');
    },
  };

  TOOLS.gd = {
    controls: [
      { k: 'lr', type: 'range', label: 'Learning rate η', min: -2.5, max: 0.5, step: 0.05, v: -1, f: fmtPow },
      { k: 'mom', type: 'range', label: 'Momentum β', min: 0, max: 0.95, step: 0.05, v: 0 },
      { k: 'steps', type: 'range', label: 'Number of steps', min: 1, max: 200, step: 1, v: 40 },
      { k: 'rho', type: 'range', label: 'Correlation between features', min: 0, max: 0.95, step: 0.05, v: 0.7 },
      { k: 'std', type: 'check', label: 'Standardize features (zero mean, unit variance)', v: false },
    ],
    canvases: [
      { id: 'c', label: 'Mean squared-error loss over the two weights w₁, w₂ (darker = lower), and the path of gradient descent (orange) from the start (ring) toward the minimum (×)', half: true, square: true, h: 280 },
      { id: 'l', label: 'Loss minus its minimum value, by step (log scale): a straight downward line means steady convergence', half: true, h: 280 },
    ],
    draw: (s, cv, T) => {
      const r = mulberry32(11), n = 200, X = [], y = [];
      for (let i = 0; i < n; i++) { const a = randn(r), b = s.rho * a + Math.sqrt(1 - s.rho ** 2) * randn(r); X.push([a, s.std ? b : 3 * b]); }
      X.forEach(x => y.push(2 * x[0] - (s.std ? 1 : 1 / 3) * x[1] + 0.5 * randn(r)));
      if (s.std) for (let j = 0; j < 2; j++) { const m = mean(X.map(x => x[j])), sd = Math.sqrt(variance(X.map(x => x[j]))); X.forEach(x => { x[j] = (x[j] - m) / sd; }); }
      const A = [[mean(X.map(x => x[0] * x[0])), mean(X.map(x => x[0] * x[1]))], [0, mean(X.map(x => x[1] * x[1]))]]; A[1][0] = A[0][1];
      const bv = [mean(X.map((x, i) => x[0] * y[i])), mean(X.map((x, i) => x[1] * y[i]))], c0 = 0.5 * mean(y.map(v => v * v));
      const Lw = w => 0.5 * (A[0][0] * w[0] * w[0] + 2 * A[0][1] * w[0] * w[1] + A[1][1] * w[1] * w[1]) - bv[0] * w[0] - bv[1] * w[1] + c0;
      const ws = solve(A, bv.map(v => [v])).map(q => q[0]), Lmin = Lw(ws);
      const tr = A[0][0] + A[1][1], det = A[0][0] * A[1][1] - A[0][1] ** 2, l1 = tr / 2 + Math.sqrt(tr * tr / 4 - det), l2 = tr / 2 - Math.sqrt(tr * tr / 4 - det);
      const lr = pow10(s.lr); let w = [ws[0] - 3, ws[1] + 2.5], v = [0, 0]; const path = [[...w]], Ls = [Lw(w) - Lmin];
      let diverged = false;
      for (let t = 0; t < s.steps; t++) {
        const g = [A[0][0] * w[0] + A[0][1] * w[1] - bv[0], A[1][0] * w[0] + A[1][1] * w[1] - bv[1]];
        v = [s.mom * v[0] + g[0], s.mom * v[1] + g[1]]; w = [w[0] - lr * v[0], w[1] - lr * v[1]];
        path.push([...w]); Ls.push(Lw(w) - Lmin);
        if (!Number.isFinite(Ls[Ls.length - 1]) || Math.abs(w[0]) > 1e6) { diverged = true; break; }
      }
      const R = 4.5, xl = [ws[0] - R, ws[0] + R], yl = [ws[1] - R, ws[1] + R], N = 60;
      plot(cv.c, {
        xlim: xl, ylim: yl, xlabel: 'w₁', ylabel: 'w₂',
        after: (c, X, Y) => {
          const dx = (2 * R) / N, Lmax = Math.log(Lw([ws[0] + R, ws[1] + R]) - Lmin + 1);
          for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
            const wx = xl[0] + (i + 0.5) * dx, wy = yl[0] + (j + 0.5) * dx, q = Math.log(Lw([wx, wy]) - Lmin + 1) / Lmax;
            c.fillStyle = C.c3; c.globalAlpha = 0.55 * (1 - clamp(q, 0, 1)) ** 1.5; cell(c, X(wx - dx / 2), Y(wy + dx / 2), X(wx + dx / 2), Y(wy - dx / 2));
          }
          c.globalAlpha = 1; c.strokeStyle = C.accent; c.lineWidth = 1.8; c.beginPath();
          path.forEach((p, i) => (i ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1])))); c.stroke();
          c.fillStyle = C.accent; path.forEach(p => { c.beginPath(); c.arc(X(p[0]), Y(p[1]), 2, 0, TAU); c.fill(); });
          c.strokeStyle = C.ink; c.lineWidth = 2; c.beginPath(); c.arc(X(path[0][0]), Y(path[0][1]), 5, 0, TAU); c.stroke();
          const mx = X(ws[0]), my = Y(ws[1]); seg(c, mx - 5, my - 5, mx + 5, my + 5); seg(c, mx - 5, my + 5, mx + 5, my - 5);
        },
      });
      const ly = Ls.map(q => Math.log10(Math.max(q, 1e-12)));
      plot(cv.l, { xlim: [0, Math.max(1, Ls.length - 1)], ylim: [-12, Math.max(2, ...ly.filter(Number.isFinite)) + 0.5], xlabel: 'step', yfmt: v => '10^' + v, series: [{ y: ly, width: 2, color: C.accent }] });
      const lim = (2 * (1 + s.mom)) / l1, limTxt = s.mom ? `2(1 + β)/λmax = ${round(lim, 3)} (momentum raises the limit)` : `2/λmax = ${round(lim, 3)}`;
      T.out.textContent = diverged || Ls[Ls.length - 1] > Ls[0]
        ? `Diverged: the learning rate ${fmtPow(s.lr)} is above the stability limit ${limTxt}, where λmax is the curvature along the steepest direction. Each step overshoots more than the last.`
        : `After ${path.length - 1} steps the loss is ${Ls[Ls.length - 1].toExponential(1)} above its minimum (stability limit ${limTxt}). Condition number λmax/λmin = ${round(l1 / l2, 1)}: ` +
          (l1 / l2 > 10 ? 'a long, narrow valley, so a learning rate small enough for the steep direction crawls along the flat one. ' + (s.std ? 'Standardizing removed the difference in scale; what remains comes from the correlation between the features. Try momentum.' : 'Try momentum, or standardize the features.') : 'a fairly round bowl, so gradient descent heads almost straight to the minimum.');
    },
  };

  /* ═══ Week 2: generalization ═══ */
  TOOLS.polyfit = {
    controls: [
      { k: 'd', type: 'range', label: 'Polynomial degree', min: 0, max: 15, step: 1, v: 3 },
      { k: 'n', type: 'range', label: 'Training points', min: 5, max: 80, step: 1, v: 15 },
      { k: 'noise', type: 'range', label: 'Noise σ (standard deviation)', min: 0, max: 0.6, step: 0.05, v: 0.25 },
      reseed,
    ],
    canvases: [
      { id: 'f', label: 'Training data (dots), the true function sin(2πx) (dashed), and the fitted polynomial (orange)', h: 230 },
      { id: 'e', label: 'Root-mean-square error on the training data (blue-green) and on 300 new test points (orange), by degree; dots = current degree. No model can beat the noise level σ (dotted) on new data', h: 190 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), { xs, ys } = sineData(s.n, s.noise, r), test = sineData(300, s.noise, rng(T, 2));
      const rmse = (f, D) => Math.sqrt(mean(D.xs.map((x, i) => (f(x) - D.ys[i]) ** 2)));
      const degs = range(16, d => d), fits = degs.map(d => polyFit(xs, ys, d));
      const tr = fits.map(f => rmse(f, { xs, ys })), te = fits.map(f => rmse(f, test)), f = fits[s.d], g = linspace(0, 1, 300);
      plot(cv.f, { xlim: [0, 1], ylim: [-2, 2], xlabel: 'x', ylabel: 'y', series: [{ x: g, y: g.map(truth), color: C.ink, dash: [5, 4], width: 1.4 }, { x: g, y: g.map(f), width: 2.2 }, { x: xs, y: ys, type: 'dots', r: 3.2, color: C.c2 }] });
      plot(cv.e, {
        xlim: [0, 15], ylim: [0, 1.5], xlabel: 'degree', ylabel: 'RMS error',
        series: [{ x: degs, y: tr, color: C.c2, width: 2 }, { x: degs, y: te, width: 2 }, { x: [s.d, s.d], y: [tr[s.d], te[s.d]], type: 'dots', r: 4.5, color: C.ink }],
        after: (c, X, Y) => { c.strokeStyle = C.muted; c.setLineDash([3, 3]); seg(c, X(0), Y(s.noise), X(15), Y(s.noise)); c.setLineDash([]); },
        legend: [['training', C.c2], ['test', C.accent], ['noise level', C.muted, [3, 3]]],
      });
      const bestD = te.indexOf(Math.min(...te));
      T.out.textContent = `Degree ${s.d}: training error ${round(tr[s.d], 3)}, test error ${round(te[s.d], 3)} · lowest test error at degree ${bestD}. ` +
        (s.d >= s.n - 1 ? `With ${s.d + 1} coefficients for ${s.n} points, the curve bends to pass (almost) through every point and memorizes the noise.` : tr[s.d] < 0.6 * te[s.d] && te[s.d] - tr[s.d] > 0.05 ? 'Training error far below test error is the signature of overfitting.' : s.d < 3 ? 'Too simple to capture the curve: training and test error are both high. This is underfitting.' : 'Training and test error are close: this degree generalizes well.');
    },
  };

  TOOLS.cv = {
    controls: [
      { k: 'k', type: 'select', label: 'Folds', v: 5, opts: [[2, '2-fold'], [5, '5-fold'], [10, '10-fold'], [0, 'Leave-one-out']] },
      { k: 'n', type: 'range', label: 'Data points', min: 12, max: 80, step: 1, v: 30 },
      { k: 'noise', type: 'range', label: 'Noise σ (standard deviation)', min: 0.05, max: 0.6, step: 0.05, v: 0.3 },
      reseed,
    ],
    canvases: [
      { id: 'm', label: 'Fold assignment: each row is one fold, each column one data point (sorted by x). Dark orange = held out for validation in that fold; pale blue-green = used for training', h: 110 },
      { id: 'e', label: 'Mean squared error (log scale) by polynomial degree: cross-validation estimate ±1 standard error (blue-green line and band; dot = its choice) and true test error on 400 new points (dashed; ring = true best)', h: 210 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), { xs, ys } = sineData(s.n, s.noise, r), test = sineData(400, s.noise, rng(T, 2));
      const K = s.k || s.n, perm = range(s.n, i => i).map(i => [r(), i]).sort((a, b) => a[0] - b[0]).map(q => q[1]);
      const fold = new Array(s.n); perm.forEach((idx, pos) => { fold[idx] = pos % K; });
      const D = 12, cvm = [], cvse = [], te = [];
      for (let d = 0; d <= D; d++) {
        const errs = range(K, k => {
          const tr = range(s.n, i => i).filter(i => fold[i] !== k), va = range(s.n, i => i).filter(i => fold[i] === k);
          if (!va.length || tr.length < 2) return NaN;
          const f = polyFit(tr.map(i => xs[i]), tr.map(i => ys[i]), d);
          return mean(va.map(i => (f(xs[i]) - ys[i]) ** 2));
        }).filter(Number.isFinite);
        const m = mean(errs); cvm.push(m); cvse.push(errs.length > 1 ? Math.sqrt((variance(errs, m) * errs.length) / (errs.length - 1) / errs.length) : 0);
        const f = polyFit(xs, ys, d); te.push(mean(test.xs.map((x, i) => (f(x) - test.ys[i]) ** 2)));
      }
      const L = v => Math.log10(Math.max(v, 1e-4)), dCV = cvm.indexOf(Math.min(...cvm)), dTe = te.indexOf(Math.min(...te));
      const d1se = cvm.findIndex(v => v <= cvm[dCV] + cvse[dCV]);
      const { ctx, w, h } = prep(cv.m), rows = Math.min(K, 10), cw = (w - 60) / s.n, rh = (h - 10) / rows;
      ctx.font = '11px system-ui, sans-serif'; ctx.fillStyle = C.muted; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let k = 0; k < rows; k++) {
        ctx.fillStyle = C.muted; ctx.fillText(K > 10 && k === rows - 1 ? '…' : `fold ${k + 1}`, 52, 5 + (k + 0.5) * rh);
        for (let i = 0; i < s.n; i++) { ctx.fillStyle = fold[i] === k ? C.accent : C.c2; ctx.globalAlpha = fold[i] === k ? 0.9 : 0.3; ctx.fillRect(58 + i * cw, 5 + k * rh + 1, Math.max(cw - 1, 1), rh - 2); }
        ctx.globalAlpha = 1;
      }
      const ds = range(D + 1, d => d), lo = ds.map(d => Math.max(L(cvm[d] - cvse[d]), L(cvm[d]) - 1)), hi = ds.map(d => L(cvm[d] + cvse[d]));
      plot(cv.e, {
        xlim: [0, D], ylim: [Math.min(...te.map(L), ...lo) - 0.2, Math.min(2, Math.max(...hi.filter(Number.isFinite), ...te.map(L)) + 0.2)], xlabel: 'degree', ylabel: 'log₁₀ MSE',
        series: [{ y: cvm.map(L), width: 2.2, color: C.c2 }, { y: te.map(L), dash: [5, 4], width: 1.6, color: C.ink }, { x: [dCV], y: [L(cvm[dCV])], type: 'dots', r: 5, color: C.c2 }, { x: [dTe], y: [L(te[dTe])], type: 'rings', r: 6, color: C.ink }],
        legend: [['cross-validation', C.c2], ['true test error', C.ink, [5, 4]]],
        after: (c, X, Y) => { c.fillStyle = C.c2; c.globalAlpha = 0.18; c.beginPath(); ds.forEach(d => c.lineTo(X(d), Y(hi[d]))); [...ds].reverse().forEach(d => c.lineTo(X(d), Y(lo[d]))); c.fill(); c.globalAlpha = 1; },
      });
      T.out.textContent = `${s.k ? s.k + '-fold' : 'Leave-one-out'} cross-validation picks degree ${dCV}${d1se < dCV ? ` (the one-standard-error rule picks the simpler degree ${d1se})` : ''}; the true test error is lowest at degree ${dTe}. ` +
        `Test error of the chosen model: ${round(te[dCV], 3)} vs. best possible ${round(te[dTe], 3)}.`;
    },
  };

  /* ═══ Week 3: regularization ═══ */
  function lassoCD(X, y, lam, w0) {
    const n = X.length, p = X[0].length, w = w0 ? [...w0] : new Array(p).fill(0), res = y.map((v, i) => v - dot(X[i], w));
    const nrm = range(p, j => X.reduce((s, x) => s + x[j] * x[j], 0) / n);
    for (let it = 0; it < 200; it++) {
      let mx = 0;
      for (let j = 0; j < p; j++) {
        let rho = 0; for (let i = 0; i < n; i++) rho += X[i][j] * (res[i] + X[i][j] * w[j]); rho /= n;
        const nw = Math.sign(rho) * Math.max(Math.abs(rho) - lam, 0) / nrm[j], dlt = nw - w[j];
        if (dlt) { for (let i = 0; i < n; i++) res[i] -= X[i][j] * dlt; w[j] = nw; mx = Math.max(mx, Math.abs(dlt)); }
      }
      if (mx < 1e-6) break;
    }
    return w;
  }
  TOOLS.ridge = {
    controls: [
      { k: 'pen', type: 'select', label: 'Penalty', v: 'lasso', opts: [['ridge', 'Ridge (L2)'], ['lasso', 'Lasso (L1)']] },
      { k: 'lam', type: 'range', label: 'Penalty strength λ', min: -3, max: 1.5, step: 0.05, v: -1, f: fmtPow },
      { k: 'rho', type: 'range', label: 'Correlation among features', min: 0, max: 0.95, step: 0.05, v: 0.5 },
      reseed,
    ],
    canvases: [
      { id: 'p', label: 'Coefficient paths: each line is one of the 8 fitted coefficients as λ changes (strong penalty on the right). Bold colored lines = the three features that truly matter (true values 3, −2, 1.5); thin gray = the five with true value 0; dashed line = current λ', h: 230 },
      { id: 'e', label: 'Mean squared error on the 40 training points (blue-green) and on 500 new test points (orange), by λ', h: 170 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), p = 8, beta = [3, -2, 0, 0, 1.5, 0, 0, 0];
      const gen = (n, rr) => { const X = [], y = []; for (let i = 0; i < n; i++) { const z = randn(rr), x = range(p, () => Math.sqrt(s.rho) * z + Math.sqrt(1 - s.rho) * randn(rr)); X.push(x); y.push(dot(x, beta) + 2.5 * randn(rr)); } return { X, y }; };
      const tr = gen(40, r), te = gen(500, rng(T, 3)), my = mean(tr.y), yc = tr.y.map(v => v - my);
      const lams = linspace(1.5, -3, 70), paths = [];
      let w = null;
      for (const lg of lams) {
        const lam = pow10(lg);
        if (s.pen === 'lasso') w = lassoCD(tr.X, yc, lam, w);
        else w = lstsq(tr.X, yc, lam * tr.X.length);
        paths.push(w);
      }
      const cur = s.pen === 'lasso' ? lassoCD(tr.X, yc, pow10(s.lam)) : lstsq(tr.X, yc, pow10(s.lam) * tr.X.length);
      const mse = (wt, D) => mean(D.X.map((x, i) => (dot(x, wt) + my - D.y[i]) ** 2));
      const allc = paths.flat(), ymax = Math.max(4, ...allc) * 1.1, ymin = Math.min(-3, ...allc) * 1.1;
      plot(cv.p, {
        xlim: [-3, 1.5], ylim: [ymin, ymax], xlabel: 'log₁₀ λ', ylabel: 'coefficient',
        legend: [['true 3', PAL[1]], ['true −2', PAL[0]], ['true 1.5', PAL[2]], ['true 0', C.muted]],
        series: range(p, j => ({ x: lams, y: paths.map(q => q[j]), color: beta[j] ? PAL[[1, 0, 2][[0, 1, 4].indexOf(j)]] : C.muted, width: beta[j] ? 2.2 : 1, alpha: beta[j] ? 1 : 0.7 })),
        after: (c, X, Y) => vline(c, X, Y, s.lam, ymin, ymax),
      });
      const tre = paths.map(q => mse(q, tr)), tee = paths.map(q => mse(q, te));
      plot(cv.e, { xlim: [-3, 1.5], ylim: [0, Math.max(...tee) * 1.1], xlabel: 'log₁₀ λ', ylabel: 'MSE', series: [{ x: lams, y: tre, color: C.c2, width: 2 }, { x: lams, y: tee, width: 2 }], legend: [['training', C.c2], ['test', C.accent]], after: (c, X, Y) => vline(c, X, Y, s.lam, 0, Math.max(...tee) * 1.1) });
      const nz = cur.filter(v => Math.abs(v) > 1e-6).length, best = lams[tee.indexOf(Math.min(...tee))];
      T.out.textContent = `λ = ${fmtPow(s.lam)}: ${s.pen === 'lasso' ? `${nz} of 8 coefficients are nonzero` : 'all coefficients shrink, but none reach exactly zero'} · test MSE ${round(mse(cur, te), 2)} (lowest at λ ≈ ${fmtPow(best)}; the noise variance alone is 6.25) · ` +
        `estimates for the three true effects (3, −2, 1.5): ${[0, 1, 4].map(j => round(cur[j], 2)).join(', ')}.`;
    },
  };

  TOOLS.biasvar = {
    controls: [
      { k: 'd', type: 'range', label: 'Polynomial degree', min: 0, max: 12, step: 1, v: 3 },
      { k: 'n', type: 'range', label: 'Points per training set', min: 10, max: 80, step: 1, v: 20 },
      { k: 'noise', type: 'range', label: 'Noise σ', min: 0.05, max: 0.6, step: 0.05, v: 0.3 },
    ],
    canvases: [
      { id: 'f', label: '20 of 60 fits, each from a different training set (thin), the average of all 60 fits (orange), and the truth sin(2πx) (dashed)', h: 230 },
      { id: 'e', label: 'Bias² (purple), variance (blue-green), and their sum plus the noise variance σ² = expected test error (orange), by degree; dot = current degree', h: 190 },
    ],
    draw: (s, cv, T) => {
      const g = linspace(0.02, 0.98, 80), R = 60, D = 12, ft = g.map(truth), stats = [];
      let shown = null;
      for (let d = 0; d <= D; d++) {
        const preds = range(R, k => { const r = mulberry32(1000 + k), { xs, ys } = sineData(s.n, s.noise, r), f = polyFit(xs, ys, d); return g.map(x => clamp(f(x), -5, 5)); });
        const m = g.map((_, i) => mean(preds.map(p => p[i])));
        const b2 = mean(g.map((_, i) => (m[i] - ft[i]) ** 2)), vr = mean(g.map((_, i) => variance(preds.map(p => p[i]), m[i])));
        stats.push({ b2, vr });
        if (d === s.d) shown = { preds, m };
      }
      plot(cv.f, { xlim: [0, 1], ylim: [-2, 2], xlabel: 'x', ylabel: 'y', series: [...shown.preds.slice(0, 20).map(p => ({ x: g, y: p, color: C.c2, width: 0.9, alpha: 0.45 })), { x: g, y: ft, color: C.ink, dash: [5, 4], width: 1.5 }, { x: g, y: shown.m, width: 2.4 }] });
      const ds = range(D + 1, d => d), tot = stats.map(q => q.b2 + q.vr + s.noise ** 2), top = Math.min(Math.max(...tot) * 1.05, 1.2);
      plot(cv.e, {
        xlim: [0, D], ylim: [0, top], xlabel: 'degree', ylabel: 'squared error',
        series: [{ y: stats.map(q => q.b2), color: C.c3, width: 2 }, { y: stats.map(q => q.vr), color: C.c2, width: 2 }, { y: tot, width: 2.4 }, { x: [s.d], y: [tot[s.d]], type: 'dots', r: 5, color: C.ink }],
        legend: [['bias²', C.c3], ['variance', C.c2], ['expected error', C.accent]],
      });
      const q = stats[s.d], best = tot.indexOf(Math.min(...tot));
      T.out.textContent = `Degree ${s.d}: bias² ${round(q.b2, 3)} + variance ${round(q.vr, 3)} + noise σ² ${round(s.noise ** 2, 3)} = expected test error ${round(tot[s.d], 3)}. Best trade-off at degree ${best}. ` +
        (q.b2 > 2 * q.vr ? 'Bias dominates: the model is too simple, and every training set gives the same wrong shape.' : q.vr > 2 * q.b2 ? 'Variance dominates: the model is flexible enough to chase each training set’s noise, so the fits disagree.' : 'Bias and variance are balanced.') +
        ' More training data lowers the variance, so more complex models become affordable.';
    },
  };

  /* ═══ Week 4: classification ═══ */
  TOOLS.logistic = {
    controls: [
      { k: 'data', type: 'select', label: 'Data', v: 'blobs', opts: DATA_OPTS.slice(0, 4) },
      { k: 'noise', type: 'range', label: 'Noise (class overlap)', min: 0, max: 1, step: 0.05, v: 0.3 },
      { k: 'feat', type: 'select', label: 'Features', v: 'linear', opts: [['linear', 'Linear: x₁, x₂'], ['quadratic', 'Quadratic: + x₁², x₂², x₁x₂'], ['cubic', 'Cubic: + all third-order terms']] },
      { k: 'lam', type: 'range', label: 'L2 penalty λ', min: -5, max: 0, step: 0.1, v: -3, f: fmtPow },
      reseed,
    ],
    canvases: [
      { id: 'r', label: 'Predicted probability of the orange class (shading: stronger = more confident) and the 50% decision boundary (black line), over the features x₁, x₂. Filled dots = 120 training points, rings = test points', half: true, square: true, h: 280 },
      { id: 'h', label: 'Histogram of the predicted probability P(orange) for the test points, split by their true class: a good classifier pushes blue toward 0 and orange toward 1', half: true, h: 280 },
    ],
    draw: (s, cv, T) => {
      const tr = dataset(s.data, 120, s.noise, rng(T)), te = dataset(s.data, 400, s.noise, rng(T, 2)), F = FEATS[s.feat];
      const w = fitLogistic(tr.X.map(x => F(...x)), tr.y, pow10(s.lam)), f = (a, b) => sigmoid(dot(F(a, b), w));
      region(cv.r, { f, train: tr, test: te });
      const p0 = te.X.filter((_, i) => !te.y[i]).map(x => f(...x)), p1 = te.X.filter((_, i) => te.y[i]).map(x => f(...x));
      const bins = 20, hb = arr => range(bins, b => arr.filter(v => Math.min(bins - 1, Math.floor(v * bins)) === b).length / arr.length);
      const bx = range(bins, b => (b + 0.5) / bins), h0 = hb(p0), h1 = hb(p1);
      plot(cv.h, { xlim: [0, 1], ylim: [0, Math.max(...h0, ...h1, 0.01) * 1.15], xlabel: 'predicted P(orange)', ylabel: 'fraction of class', legend: [['truly blue', C.c2], ['truly orange', C.accent]], series: [{ x: bx, y: h0, type: 'bars', w: 1 / bins, color: C.c2, alpha: 0.5 }, { x: bx, y: h1, type: 'bars', w: 1 / bins, color: C.accent, alpha: 0.5 }] });
      const ll = -mean(te.X.map((x, i) => Math.log(Math.max(1e-9, te.y[i] ? f(...x) : 1 - f(...x)))));
      T.out.textContent = `Accuracy: training ${pct(acc(f, tr.X, tr.y))}, test ${pct(acc(f, te.X, te.y))} · test log-loss ${round(ll, 3)} (guessing 50/50 gives 0.693). ` +
        (s.feat === 'linear' && s.data !== 'blobs' ? 'A straight boundary cannot separate these classes; add nonlinear features.' : acc(f, tr.X, tr.y) - acc(f, te.X, te.y) > 0.05 ? 'Training accuracy well above test accuracy: the boundary is fitting noise. Raise λ.' : '');
    },
  };

  TOOLS.metrics = {
    controls: [
      { k: 'd', type: 'range', label: 'Class separation d′ (distance between class means, in standard deviations)', min: 0, max: 4, step: 0.1, v: 1.5 },
      { k: 'prev', type: 'range', label: 'Positives (prevalence)', min: 1, max: 50, step: 1, v: 10, f: v => v + '%' },
      { k: 'th', type: 'range', label: 'Decision threshold on the score', min: -2, max: 5, step: 0.05, v: 1.5 },
    ],
    canvases: [
      { id: 's', label: 'Classifier scores for 2,000 cases: negatives (blue-green) score around 0, positives (orange) around d′. Cases right of the threshold (line) are predicted positive', half: true, h: 240 },
      { id: 'm', label: 'Confusion matrix at the current threshold: rows = actual class, columns = predicted class', half: true, square: true, h: 240 },
      { id: 'roc', label: 'ROC curve: true-positive rate (recall) vs. false-positive rate as the threshold sweeps; diagonal = chance; dot = current threshold', half: true, square: true, h: 240 },
      { id: 'pr', label: 'Precision–recall curve (orange) and the chance level, which equals the prevalence (dashed); dot = current threshold', half: true, h: 240 },
    ],
    draw: (s, cv, T) => {
      const r = mulberry32(5), N = 2000, np = Math.round((N * s.prev) / 100), nn = N - np, sc = [];
      for (let i = 0; i < N; i++) { const pos = i < np; sc.push([pos ? s.d + randn(r) : randn(r), pos ? 1 : 0]); }
      const TP = sc.filter(([v, y]) => y && v >= s.th).length, FN = np - TP, FP = sc.filter(([v, y]) => !y && v >= s.th).length, TN = nn - FP;
      /* Score histograms */
      const bw = 0.25, edges = range(Math.round(12 / bw), i => -4 + i * bw), hc = lab => edges.map(e => sc.filter(([v, y]) => y === lab && v >= e && v < e + bw).length);
      const h0 = hc(0), h1 = hc(1), bx = edges.map(e => e + bw / 2), hmax = Math.max(...h0, ...h1, 1);
      plot(cv.s, {
        xlim: [-4, 8], ylim: [0, hmax * 1.15], xlabel: 'score', ylabel: 'cases',
        series: [{ x: bx, y: h0, type: 'bars', w: bw, color: C.c2, alpha: 0.5 }, { x: bx, y: h1, type: 'bars', w: bw, color: C.accent, alpha: 0.6 }],
        legend: [['actual −', C.c2], ['actual +', C.accent], ['threshold', C.ink]],
        after: (c, X, Y) => vline(c, X, Y, s.th, 0, hmax * 2, C.ink, []),
      });
      /* Confusion matrix */
      const { ctx, w, h } = prep(cv.m), m = 46, cs = Math.min(w - m - 10, h - m - 10) / 2, ox = m + (w - m - 10 - 2 * cs) / 2, oy = m - 10;
      ctx.font = '12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const cells = [[TP, 'true positive', C.accent], [FN, 'missed (false negative)', C.c3], [FP, 'false alarm (false positive)', C.c3], [TN, 'true negative', C.c2]];
      cells.forEach(([v, lab, col], i) => {
        const x = ox + (i % 2) * cs, y = oy + Math.floor(i / 2) * cs, row = Math.floor(i / 2) ? nn : np;
        ctx.fillStyle = col; ctx.globalAlpha = 0.12 + 0.6 * (row ? v / row : 0); ctx.fillRect(x + 2, y + 2, cs - 4, cs - 4); ctx.globalAlpha = 1;
        ctx.fillStyle = C.ink; ctx.font = '600 18px system-ui, sans-serif'; ctx.fillText(String(v), x + cs / 2, y + cs / 2 - 8);
        ctx.font = '11px system-ui, sans-serif'; ctx.fillStyle = C.muted; lab.split(' (').forEach((part, k) => ctx.fillText(k ? '(' + part : part, x + cs / 2, y + cs / 2 + 12 + 13 * k));
      });
      ctx.fillStyle = C.muted; ctx.fillText('predicted +', ox + cs / 2, oy - 12); ctx.fillText('predicted −', ox + 1.5 * cs, oy - 12);
      ctx.save(); ctx.translate(ox - 14, oy + cs / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('actual +', 0, 0); ctx.restore();
      ctx.save(); ctx.translate(ox - 14, oy + 1.5 * cs); ctx.rotate(-Math.PI / 2); ctx.fillText('actual −', 0, 0); ctx.restore();
      /* Curves: sweep the threshold from high to low */
      const sorted = [...sc].sort((a, b) => b[0] - a[0]); let tp = 0, fp = 0, ap = 0; const rec = [0], prc = [1], fpr = [0];
      sorted.forEach(([, y]) => { if (y) { tp++; ap += tp / (tp + fp); } else fp++; rec.push(tp / np); prc.push(tp / (tp + fp)); fpr.push(fp / nn); });
      ap /= np;
      let auc = 0, negSeen = 0; [...sc].sort((a, b) => a[0] - b[0]).forEach(([, y]) => { if (y) auc += negSeen; else negSeen++; }); auc /= np * nn;
      const P = TP + FP ? TP / (TP + FP) : NaN, Rc = TP / np, Fr = FP / nn, F1 = TP ? (2 * P * Rc) / (P + Rc) : 0, A = (TP + TN) / N;
      plot(cv.roc, { xlim: [0, 1], ylim: [0, 1.02], xlabel: 'false-positive rate', ylabel: 'true-positive rate', series: [{ x: [0, 1], y: [0, 1], color: C.muted, dash: [4, 3], width: 1 }, { x: fpr, y: rec, width: 2, color: C.c3 }, { x: [Fr], y: [Rc], type: 'dots', r: 5, color: C.ink }] });
      plot(cv.pr, { xlim: [0, 1], ylim: [0, 1.02], xlabel: 'recall', ylabel: 'precision', series: [{ x: [0, 1], y: [s.prev / 100, s.prev / 100], color: C.muted, dash: [4, 3], width: 1 }, { x: rec.slice(1), y: prc.slice(1), width: 2 }, ...(TP + FP ? [{ x: [Rc], y: [P], type: 'dots', r: 5, color: C.ink }] : [])] });
      T.out.textContent = `Accuracy ${pct(A)} · precision ${TP + FP ? pct(P) : '— (no alarms)'} · recall ${pct(Rc)} · false-positive rate ${pct(Fr)} · F1 ${round(F1, 3)} · ROC AUC ${round(auc, 3)} (0.5 = chance) · average precision ${round(ap, 3)} (chance = ${round(s.prev / 100, 2)}). ` +
        `A classifier that always says "negative" would score ${pct(1 - s.prev / 100)} accuracy and catch nothing.` +
        (TP + FP && P < 0.5 && Rc > 0.5 ? ' Most alarms here are false: with rare positives, even a small false-positive rate swamps the true detections.' : '');
    },
  };

  /* ═══ Week 5: probabilistic models ═══ */
  const rot = (deg, sx, sy) => { const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t); return [[c * c * sx * sx + s * s * sy * sy, c * s * (sx * sx - sy * sy)], [c * s * (sx * sx - sy * sy), s * s * sx * sx + c * c * sy * sy]]; };
  const inv2 = S => { const d = S[0][0] * S[1][1] - S[0][1] ** 2; return { inv: [[S[1][1] / d, -S[0][1] / d], [-S[0][1] / d, S[0][0] / d]], det: d }; };
  const gauss2 = (x, m, S) => { const { inv, det } = inv2(S), a = x[0] - m[0], b = x[1] - m[1]; return Math.exp(-0.5 * (a * a * inv[0][0] + 2 * a * b * inv[0][1] + b * b * inv[1][1])) / (TAU * Math.sqrt(Math.max(det, 1e-12))); };
  function sample2(m, S, r) { const L = cholesky(S), z = [randn(r), randn(r)]; return [m[0] + L[0][0] * z[0], m[1] + L[1][0] * z[0] + L[1][1] * z[1]]; }
  function covOf(P, m) { const n = P.length; let a = 0, b = 0, c = 0; P.forEach(p => { a += (p[0] - m[0]) ** 2; b += (p[0] - m[0]) * (p[1] - m[1]); c += (p[1] - m[1]) ** 2; }); return [[a / n + 1e-6, b / n], [b / n, c / n + 1e-6]]; }
  TOOLS.gda = {
    controls: [
      { k: 'model', type: 'select', label: 'Model', v: 'lda', opts: [['lda', 'LDA (shared covariance)'], ['qda', 'QDA (own covariance per class)'], ['nb', 'Gaussian naive Bayes']] },
      { k: 'cov', type: 'select', label: 'True classes', v: 'diff', opts: [['same', 'Same shape'], ['diff', 'Different shapes']] },
      { k: 'ang', type: 'range', label: 'Orange class orientation (different shapes only)', min: 0, max: 180, step: 5, v: 120, f: v => v + '°' },
      { k: 'n', type: 'range', label: 'Training points per class', min: 10, max: 300, step: 10, v: 60 },
      reseed,
    ],
    canvases: [{ id: 'r', label: 'Fitted posterior probability P(orange | x) (shading) and the fitted decision boundary (black line); purple line = the best possible (Bayes) boundary, computed from the true distributions. Dots = training points', half: true, square: true, h: 300 }],
    draw: (s, cv, T) => {
      const m0 = [-0.9, -0.3], m1 = [0.9, 0.5], S0 = rot(30, 1.0, 0.45), S1 = s.cov === 'same' ? S0 : rot(s.ang, 1.4, 0.35);
      const gen = (n, r) => { const X = [], y = []; for (let i = 0; i < n; i++) { X.push(sample2(m0, S0, r)); y.push(0); X.push(sample2(m1, S1, r)); y.push(1); } return { X, y }; };
      const tr = gen(s.n, rng(T)), te = gen(1000, rng(T, 2));
      const P0 = tr.X.filter((_, i) => !tr.y[i]), P1 = tr.X.filter((_, i) => tr.y[i]);
      const e0 = [mean(P0.map(p => p[0])), mean(P0.map(p => p[1]))], e1 = [mean(P1.map(p => p[0])), mean(P1.map(p => p[1]))];
      let C0 = covOf(P0, e0), C1 = covOf(P1, e1);
      if (s.model === 'lda') { const Sp = [[(C0[0][0] + C1[0][0]) / 2, (C0[0][1] + C1[0][1]) / 2], [(C0[1][0] + C1[1][0]) / 2, (C0[1][1] + C1[1][1]) / 2]]; C0 = Sp; C1 = Sp; }
      if (s.model === 'nb') { C0 = [[C0[0][0], 0], [0, C0[1][1]]]; C1 = [[C1[0][0], 0], [0, C1[1][1]]]; }
      const f = (a, b) => { const p0 = gauss2([a, b], e0, C0), p1 = gauss2([a, b], e1, C1); return p1 / (p0 + p1 + 1e-300); };
      const fb = (a, b) => { const p0 = gauss2([a, b], m0, S0), p1 = gauss2([a, b], m1, S1); return p1 / (p0 + p1 + 1e-300); };
      region(cv.r, {
        f, train: tr,
        after: (c, X, Y) => { c.strokeStyle = C.c3; c.lineWidth = 2; contour(c, X, Y, grid(fb, 3, 64), 3, 64, 0.5); },
      });
      const af = acc(f, te.X, te.y), ab = acc(fb, te.X, te.y);
      T.out.textContent = `Test accuracy ${pct(af)} vs. ${pct(ab)} for the best possible (Bayes) classifier. ` +
        (s.model === 'lda' && s.cov === 'diff' ? 'LDA assumes both classes share one shape, so its boundary is a straight line even when the truth is curved.' : s.model === 'qda' && s.n < 30 ? 'QDA estimates two covariance matrices (6 numbers in 2-D) instead of one (3). In 2-D that is still affordable with few points, but in high dimensions the count grows as d², and QDA overfits.' : s.model === 'nb' ? 'Naive Bayes ignores correlations between features: it models each class as an ellipse aligned with the axes, so it misses tilted shapes.' : 'The model’s assumptions match the data, so it approaches the Bayes boundary.');
    },
  };

  TOOLS.bayesreg = {
    controls: [
      { k: 'n', type: 'range', label: 'Data points seen N', min: 0, max: 40, step: 1, v: 4 },
      { k: 'alpha', type: 'range', label: 'Prior strength α (precision = 1/prior variance)', min: -3, max: 2, step: 0.1, v: 0, f: fmtPow },
      { k: 'noise', type: 'range', label: 'Noise σ (standard deviation)', min: 0.05, max: 0.6, step: 0.05, v: 0.2 },
      { k: 'ml', type: 'check', label: 'Show the least-squares (no prior) fit', v: true },
      reseed,
    ],
    canvases: [{ id: 'f', label: 'A model with 12 weights (a constant plus 11 Gaussian bumps). Posterior mean (orange) with a ±2 standard-deviation (≈95%) predictive band (shaded), five functions sampled from the posterior (thin blue-green), the truth (dashed), the data (black dots), and the least-squares fit with no prior (dotted purple)', h: 280 }],
    draw: (s, cv, T) => {
      const r = rng(T), pool = sineData(40, s.noise, r), idx = range(40, i => i).map(i => [r(), i]).sort((a, b) => a[0] - b[0]).map(q => q[1]).slice(0, s.n);
      const xs = idx.map(i => pool.xs[i]), ys = idx.map(i => pool.ys[i]);
      const cen = linspace(0, 1, 11), phi = x => [1, ...cen.map(c => Math.exp(-((x - c) ** 2) / (2 * 0.08 ** 2)))], p = 12, al = pow10(s.alpha), b = 1 / s.noise ** 2;
      const Pm = range(p, i => range(p, j => (i === j ? al : 0) + b * xs.reduce((acc, x) => { const f = phi(x); return acc + f[i] * f[j]; }, 0)));
      const S = solve(Pm, range(p, i => range(p, j => (i === j ? 1 : 0))));
      const mw = range(p, i => b * xs.reduce((acc, x, k) => acc + dot(S[i], phi(x)) * ys[k], 0));
      const g = linspace(0, 1, 200), mu = g.map(x => dot(phi(x), mw)), sd = g.map(x => { const f = phi(x); return Math.sqrt(s.noise ** 2 + dot(f, range(p, i => dot(S[i], f)))); });
      const L = cholesky(S.map((row, i) => row.map((v, j) => (v + S[j][i]) / 2))), samp = range(5, k => { const rr = mulberry32(77 + k), z = range(p, () => randn(rr)), w = range(p, i => mw[i] + range(i + 1, j => L[i][j] * z[j]).reduce((a, v) => a + v, 0)); return g.map(x => dot(phi(x), w)); });
      const series = [...samp.map(y => ({ x: g, y, color: C.c2, width: 0.9, alpha: 0.55 })), { x: g, y: g.map(truth), color: C.ink, dash: [5, 4], width: 1.3 }];
      if (s.ml && s.n) { const w = lstsq(xs.map(phi), ys, 1e-8); series.push({ x: g, y: g.map(x => clamp(dot(phi(x), w), -3, 3)), color: C.c3, width: 1.6, dash: [2, 3] }); }
      series.push({ x: g, y: mu, width: 2.4 });
      series.push({ x: xs, y: ys, type: 'dots', r: 4, color: C.ink });
      plot(cv.f, {
        xlim: [0, 1], ylim: [-2.5, 2.5], xlabel: 'x', ylabel: 'y', series,
        after: (c, X, Y) => { c.fillStyle = C.accent; c.globalAlpha = 0.14; c.beginPath(); g.forEach((x, i) => c.lineTo(X(x), Y(mu[i] + 2 * sd[i]))); for (let i = g.length - 1; i >= 0; i--) c.lineTo(X(g[i]), Y(mu[i] - 2 * sd[i])); c.fill(); c.globalAlpha = 1; },
      });
      const near = Math.min(...sd), far = Math.max(...sd);
      T.out.textContent = `${s.n} points · predictive uncertainty ranges from ±${round(2 * near, 2)} near the data to ±${round(2 * far, 2)} where there is none. ` +
        (s.n && s.n < 12 && s.alpha <= -2 ? 'With a very weak prior, the posterior mean threads through the points much like least squares, and the band balloons between and beyond them.' : s.n && s.n < 12 ? 'With fewer points than its 12 coefficients, least squares simply threads through every point and says nothing about its uncertainty; the Bayesian fit shows where it is guessing.' : s.n ? 'With plenty of data, the prior matters less and both fits agree.' : 'No data yet: the band shows the prior alone.');
    },
  };

  /* ═══ Week 6: information and trees ═══ */
  TOOLS.info = {
    controls: [
      { k: 'peak', type: 'range', label: 'Concentration of the 8-symbol source (0 = all equally likely)', min: 0, max: 3, step: 0.05, v: 0.6 },
      { k: 'snr', type: 'range', label: 'Channel signal-to-noise ratio (SNR)', min: -10, max: 20, step: 1, v: 5, f: v => v + ' dB' },
      { k: 'N', type: 'range', label: 'Samples (X, Y pairs) for the estimate', min: 50, max: 10000, step: 50, v: 500 },
      { k: 'bins', type: 'range', label: 'Histogram bins per axis', min: 3, max: 60, step: 1, v: 20 },
      reseed,
    ],
    canvases: [
      { id: 'p', label: 'Probability of each of 8 symbols from the source; flatter = more uncertainty = higher entropy', half: true, h: 230 },
      { id: 'x', label: 'Gaussian channel: samples of the input X (standard normal) and the output Y = X + noise (up to 1,500 shown), with the histogram grid used to estimate mutual information', half: true, square: true, h: 230 },
    ],
    draw: (s, cv, T) => {
      const wts = range(8, i => Math.exp(-s.peak * i)), Z = wts.reduce((a, v) => a + v, 0), P = wts.map(v => v / Z), H = -P.reduce((a, v) => a + (v > 0 ? v * Math.log2(v) : 0), 0);
      plot(cv.p, { xlim: [0.3, 8.7], ylim: [0, 1], xticks: range(8, i => i + 1), xlabel: 'symbol', ylabel: 'probability', series: [{ x: range(8, i => i + 1), y: P, type: 'bars', w: 0.7, alpha: 0.6 }] });
      const r = rng(T), snr = pow10(s.snr / 10), ns = 1 / Math.sqrt(snr), X = range(s.N, () => randn(r)), Y = X.map(x => x + ns * randn(r));
      const lx = 4, ly = 4 * Math.sqrt(1 + 1 / snr), B = s.bins, cnt = range(B, () => new Array(B).fill(0)), cx = new Array(B).fill(0), cy = new Array(B).fill(0);
      let tot = 0;
      X.forEach((x, i) => { const a = Math.floor(((x + lx) / (2 * lx)) * B), b = Math.floor(((Y[i] + ly) / (2 * ly)) * B); if (a >= 0 && a < B && b >= 0 && b < B) { cnt[a][b]++; cx[a]++; cy[b]++; tot++; } });
      let mi = 0; for (let a = 0; a < B; a++) for (let b = 0; b < B; b++) if (cnt[a][b]) mi += (cnt[a][b] / tot) * Math.log2((cnt[a][b] * tot) / (cx[a] * cy[b]));
      const miT = 0.5 * Math.log2(1 + snr);
      plot(cv.x, {
        xlim: [-lx, lx], ylim: [-ly, ly], xlabel: 'X', ylabel: 'Y', xticks: [], yticks: [],
        series: [{ x: X.slice(0, 1500), y: Y.slice(0, 1500), type: 'dots', r: 1.4, color: C.c2, alpha: 0.45 }],
        after: (c, Xp, Yp) => { c.strokeStyle = C.rule; c.lineWidth = 0.6; for (let k = 0; k <= B; k++) { seg(c, Xp(-lx + (2 * lx * k) / B), Yp(-ly), Xp(-lx + (2 * lx * k) / B), Yp(ly)); seg(c, Xp(-lx), Yp(-ly + (2 * ly * k) / B), Xp(lx), Yp(-ly + (2 * ly * k) / B)); } },
      });
      T.out.textContent = `Source entropy H = ${round(H, 2)} bits (maximum 3 bits for 8 equally likely symbols). Channel: true mutual information I(X;Y) = ½·log₂(1 + SNR) = ${round(miT, 3)} bits; histogram estimate from ${s.N} samples in ${B}×${B} bins: ${round(mi, 3)} bits` +
        (mi > miT * 1.15 + 0.05 ? `, biased upward: with about ${round(s.N / (B * B), 1)} samples per bin, chance fluctuations look like dependence.` : mi < miT * 0.85 - 0.02 ? ', biased downward: bins too coarse to resolve the dependence.' : ', close to the true value.');
    },
  };

  function buildTree(X, y, idx, depth, maxDepth, r, randFeat) {
    const n = idx.length, n1 = idx.reduce((a, i) => a + y[i], 0), p = n1 / n;
    if (depth >= maxDepth || n < 4 || n1 === 0 || n1 === n) return { p };
    const H = q => (q <= 0 || q >= 1 ? 0 : -(q * Math.log2(q) + (1 - q) * Math.log2(1 - q))), H0 = H(p);
    let best = null;
    for (const f of randFeat ? [r() < 0.5 ? 0 : 1] : [0, 1]) {
      const srt = [...idx].sort((a, b) => X[a][f] - X[b][f]); let l1 = 0;
      for (let k = 1; k < n; k++) {
        l1 += y[srt[k - 1]];
        if (X[srt[k]][f] === X[srt[k - 1]][f] || k < 2 || n - k < 2) continue;
        const gain = H0 - (k / n) * H(l1 / k) - ((n - k) / n) * H((n1 - l1) / (n - k));
        if (!best || gain > best.gain) best = { gain, f, t: (X[srt[k]][f] + X[srt[k - 1]][f]) / 2 };
      }
    }
    if (!best || best.gain < 1e-9) return { p };
    const L = idx.filter(i => X[i][best.f] <= best.t), R = idx.filter(i => X[i][best.f] > best.t);
    return { f: best.f, t: best.t, l: buildTree(X, y, L, depth + 1, maxDepth, r, randFeat), r: buildTree(X, y, R, depth + 1, maxDepth, r, randFeat) };
  }
  const treeP = (nd, x) => { while (nd.l) nd = x[nd.f] <= nd.t ? nd.l : nd.r; return nd.p; };
  TOOLS.forest = {
    controls: [
      { k: 'data', type: 'select', label: 'Data', v: 'moons', opts: DATA_OPTS.slice(1) },
      { k: 'noise', type: 'range', label: 'Noise (class overlap)', min: 0, max: 1, step: 0.05, v: 0.45 },
      { k: 'depth', type: 'range', label: 'Maximum depth (questions per path)', min: 1, max: 12, step: 1, v: 3 },
      { k: 'trees', type: 'range', label: 'Trees (1 = a single tree)', min: 1, max: 60, step: 1, v: 1 },
      reseed,
    ],
    canvases: [
      { id: 'r', label: 'Predicted probability of orange (shading) and the decision boundary. Each split cuts along one feature, chosen to gain the most information (largest drop in entropy). Filled = 200 training points, rings = test points', half: true, square: true, h: 280 },
      { id: 'e', label: 'Test accuracy by maximum depth: one tree (blue-green) vs. a random forest of 30 trees (orange); dot = your current model', half: true, h: 280 },
    ],
    draw: (s, cv, T) => {
      const tr = dataset(s.data, 200, s.noise, rng(T)), te = dataset(s.data, 500, s.noise, rng(T, 2)), all = range(tr.X.length, i => i);
      const grow = (depth, nT) => { const r = mulberry32(31 * depth + nT + (T.seed || 1)); return range(nT, () => (nT === 1 ? buildTree(tr.X, tr.y, all, 0, depth, r, false) : buildTree(tr.X, tr.y, range(all.length, () => Math.floor(r() * all.length)), 0, depth, r, true))); };
      const predictor = ts => (a, b) => mean(ts.map(t => treeP(t, [a, b])));
      const f = predictor(grow(s.depth, s.trees));
      region(cv.r, { f, train: tr, test: te });
      /* The depth curves don't depend on the depth or tree sliders, so compute them once per dataset. */
      const depths = range(12, d => d + 1), ckey = [T.seed, s.data, s.noise].join('|');
      if (!T.fc || T.fc.key !== ckey) T.fc = { key: ckey, single: depths.map(d => acc(predictor(grow(d, 1)), te.X, te.y)), forest: depths.map(d => acc(predictor(grow(d, 30)), te.X, te.y)) };
      const teAcc = acc(f, te.X, te.y);
      plot(cv.e, { xlim: [1, 12], ylim: [0.5, 1.08], yticks: [0.5, 0.6, 0.7, 0.8, 0.9, 1], xlabel: 'maximum depth', ylabel: 'test accuracy', series: [{ x: depths, y: T.fc.single, color: C.c2, width: 2 }, { x: depths, y: T.fc.forest, width: 2 }, { x: [s.depth], y: [teAcc], type: 'dots', r: 5, color: C.ink }], legend: [['one tree', C.c2], ['forest of 30', C.accent]] });
      T.out.textContent = `${s.trees === 1 ? 'Single tree' : `Random forest of ${s.trees} trees`}, depth ${s.depth}: training accuracy ${pct(acc(f, tr.X, tr.y))}, test ${pct(teAcc)}. ` +
        (s.trees === 1 && s.depth > 7 ? 'A deep tree carves out boxes around individual noisy points: low bias, high variance.' : s.trees > 5 ? 'Averaging many trees, each grown on a bootstrap sample, smooths the boundary and cuts the variance.' : '');
    },
  };

  /* ═══ Week 7: nonparametric and kernel methods ═══ */
  TOOLS.knn = {
    controls: [
      { k: 'data', type: 'select', label: 'Data', v: 'moons', opts: DATA_OPTS },
      { k: 'noise', type: 'range', label: 'Noise (class overlap)', min: 0, max: 1, step: 0.05, v: 0.45 },
      { k: 'k', type: 'range', label: 'Neighbors k (odd, so votes never tie)', min: 1, max: 61, step: 2, v: 1 },
      reseed,
    ],
    canvases: [
      { id: 'r', label: 'Each location takes the majority class of its k nearest training points (shading = fraction of orange neighbors). Filled = 150 training points, rings = test points', half: true, square: true, h: 280 },
      { id: 'e', label: 'Error rate on the training points (blue-green) and on 300 test points (orange), by k; dashed line = current k. Larger k = smoother, simpler model', half: true, h: 280 },
    ],
    draw: (s, cv, T) => {
      const tr = dataset(s.data, 150, s.noise, rng(T)), te = dataset(s.data, 300, s.noise, rng(T, 2));
      const nearest = q => tr.X.map((p, i) => [(p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2, tr.y[i]]).sort((a, b) => a[0] - b[0]);
      const vote = (srt, k) => mean(srt.slice(0, k).map(q => q[1]));
      region(cv.r, { f: (a, b) => vote(nearest([a, b]), s.k), train: tr, test: te, res: 56 });
      const ks = range(31, i => 2 * i + 1), trS = tr.X.map(nearest), teS = te.X.map(nearest);
      const err = (S, D, k) => mean(S.map((srt, i) => ((vote(srt, k) > 0.5 ? 1 : 0) !== D.y[i] ? 1 : 0)));
      const tre = ks.map(k => err(trS, tr, k)), tee = ks.map(k => err(teS, te, k)), best = ks[tee.indexOf(Math.min(...tee))];
      const etop = Math.max(0.5, ...tee) + 0.08;
      plot(cv.e, { xlim: [1, 61], ylim: [0, etop], xlabel: 'k', ylabel: 'error rate', series: [{ x: ks, y: tre, color: C.c2, width: 2 }, { x: ks, y: tee, width: 2 }], legend: [['training', C.c2], ['test', C.accent]], after: (c, X, Y) => vline(c, X, Y, s.k, 0, etop) });
      T.out.textContent = `k = ${s.k}: training error ${pct(err(trS, tr, s.k))}, test error ${pct(err(teS, te, s.k))} · lowest test error at k = ${best}. ` + (s.k === 1 ? 'With k = 1 every training point is its own nearest neighbor, so training error is 0, but the boundary chases noise.' : s.k > 3 * best && s.k > 15 ? 'Large k averages over so many points that the boundary blurs away real structure: underfitting.' : '');
    },
  };

  TOOLS.kernel = {
    controls: [
      { k: 'data', type: 'select', label: 'Data', v: 'circles', opts: DATA_OPTS },
      { k: 'noise', type: 'range', label: 'Noise (class overlap)', min: 0, max: 1, step: 0.05, v: 0.4 },
      { k: 'g', type: 'range', label: 'Kernel γ (larger = narrower bumps)', min: -2, max: 2, step: 0.05, v: 0, f: fmtPow },
      { k: 'lam', type: 'range', label: 'Regularization λ', min: -5, max: 1, step: 0.1, v: -2, f: fmtPow },
      reseed,
    ],
    canvases: [
      { id: 'r', label: 'Kernel ridge classifier with a Gaussian (RBF) kernel exp(−γ‖x − x′‖²): its score is a weighted sum of bumps centered on the training points (shading; line = boundary). Filled = 120 training points, rings = test points', half: true, square: true, h: 280 },
      { id: 'e', label: 'Test accuracy as γ changes, at the current λ (dot = current γ)', half: true, h: 280 },
    ],
    draw: (s, cv, T) => {
      const tr = dataset(s.data, 120, s.noise, rng(T)), te = dataset(s.data, 300, s.noise, rng(T, 2)), n = tr.X.length, yv = tr.y.map(v => (v ? 1 : -1));
      const fit = (gm, lam) => {
        const K = tr.X.map(a => tr.X.map(b => Math.exp(-gm * ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2))));
        K.forEach((row, i) => { row[i] += lam * n; });
        const al = solve(K, yv.map(v => [v])).map(q => q[0]);
        return (a, b) => clamp((1 + tr.X.reduce((acc2, p, i) => acc2 + al[i] * Math.exp(-gm * ((a - p[0]) ** 2 + (b - p[1]) ** 2)), 0)) / 2, 0, 1);
      };
      const f = fit(pow10(s.g), pow10(s.lam));
      region(cv.r, { f, train: tr, test: te, res: 56 });
      /* The γ sweep doesn't depend on the γ slider, so recompute it only when the data or λ change. */
      const gs = linspace(-2, 2, 21), gkey = [T.seed, s.data, s.noise, s.lam].join('|');
      if (!T.gsweep || T.gsweep.key !== gkey) T.gsweep = { key: gkey, accs: gs.map(g => acc(fit(pow10(g), pow10(s.lam)), te.X, te.y)) };
      plot(cv.e, { xlim: [-2, 2], ylim: [0.4, 1], xlabel: 'log₁₀ γ', ylabel: 'test accuracy', series: [{ x: gs, y: T.gsweep.accs, width: 2, color: C.c3 }, { x: [s.g], y: [acc(f, te.X, te.y)], type: 'dots', r: 5 }] });
      T.out.textContent = `γ = ${fmtPow(s.g)}, λ = ${fmtPow(s.lam)}: training accuracy ${pct(acc(f, tr.X, tr.y))}, test ${pct(acc(f, te.X, te.y))}. ` +
        (s.g > 1.2 ? 'Very narrow bumps: each training point gets its own island, and the model memorizes.' : s.g < -1.2 ? 'Very wide bumps: the model is almost linear and too smooth to follow the classes.' : 'The kernel lets a linear method draw curved boundaries, without ever computing the features explicitly.');
    },
  };

  /* ═══ Week 8: dimensionality reduction ═══ */
  TOOLS.pca = {
    controls: [
      { k: 'ang', type: 'range', label: 'Direction of your line', min: 0, max: 180, step: 1, v: 100, f: v => v + '°' },
      { type: 'button', label: 'Find the first principal component', click: T => { T.set('ang', Math.round(T.pc1)); T.draw(); } },
      { k: 'noise', type: 'range', label: 'Sensor noise σ (16-channel example only)', min: 0.05, max: 2, step: 0.05, v: 0.4 },
      reseed,
    ],
    canvases: [
      { id: 's', label: '150 two-dimensional points (blue-green), your line through their mean (orange), each point’s projection onto the line (orange dots), and what the projection loses (thin gray residuals)', half: true, square: true, h: 280 },
      { id: 'e', label: 'Scree plot: fraction of the total variance explained by each principal component of a 16-channel recording made from 3 sources plus independent noise on each channel', half: true, h: 280 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), S = rot(35, 1.6, 0.5), P = range(150, () => sample2([0, 0], S, r)), m = [mean(P.map(p => p[0])), mean(P.map(p => p[1]))], Cv = covOf(P, m);
      const tr = Cv[0][0] + Cv[1][1], det = Cv[0][0] * Cv[1][1] - Cv[0][1] ** 2, l1 = tr / 2 + Math.sqrt(tr * tr / 4 - det);
      let pc = (Math.atan2(l1 - Cv[0][0], Cv[0][1]) * 180) / Math.PI; pc = (pc + 180) % 180; T.pc1 = pc;
      const t = (s.ang * Math.PI) / 180, u = [Math.cos(t), Math.sin(t)], proj = P.map(p => (p[0] - m[0]) * u[0] + (p[1] - m[1]) * u[1]), vv = variance(proj, 0);
      plot(cv.s, {
        xlim: [-4, 4], ylim: [-4, 4], xticks: [], yticks: [], xlabel: 'x₁', ylabel: 'x₂',
        series: [{ x: P.map(p => p[0]), y: P.map(p => p[1]), type: 'dots', r: 2.3, color: C.c2, alpha: 0.7 }],
        after: (c, X, Y) => {
          c.strokeStyle = C.muted; c.lineWidth = 0.7; c.globalAlpha = 0.6;
          P.forEach((p, i) => seg(c, X(p[0]), Y(p[1]), X(m[0] + proj[i] * u[0]), Y(m[1] + proj[i] * u[1])));
          c.globalAlpha = 1; c.strokeStyle = C.accent; c.lineWidth = 2; seg(c, X(m[0] - 5 * u[0]), Y(m[1] - 5 * u[1]), X(m[0] + 5 * u[0]), Y(m[1] + 5 * u[1]));
          c.fillStyle = C.accent; proj.forEach(q => { c.beginPath(); c.arc(X(m[0] + q * u[0]), Y(m[1] + q * u[1]), 1.8, 0, TAU); c.fill(); });
        },
      });
      const ch = 16, n = 500, rr = rng(T, 5), Amix = range(ch, () => range(3, () => randn(rr))), freqs = [3, 10, 22];
      const Xc = range(ch, () => new Array(n).fill(0));
      for (let k = 0; k < n; k++) { const src = freqs.map((f, j) => Math.sin(TAU * f * k / 250 + j)); for (let c = 0; c < ch; c++) Xc[c][k] = dot(Amix[c], src) + s.noise * randn(rr); }
      Xc.forEach(row => { const mu = mean(row); row.forEach((v, k) => { row[k] = v - mu; }); });
      const Cm = range(ch, i => range(ch, j => dot(Xc[i], Xc[j]) / n)), ev = jacobiEig(Cm), totv = ev.reduce((a, v) => a + v, 0), frac = ev.map(v => v / totv);
      plot(cv.e, { xlim: [0.3, 16.7], ylim: [0, Math.max(...frac) * 1.15], xticks: [1, 4, 8, 12, 16], xlabel: 'component', ylabel: 'fraction of variance', series: [{ x: range(ch, i => i + 1), y: frac, type: 'bars', w: 0.7, alpha: 0.55, color: C.c3 }] });
      T.out.textContent = `Your line keeps ${pct(vv / (Cv[0][0] + Cv[1][1]))} of the variance and loses the rest as residuals; the first principal component (${round(pc, 0)}°) keeps the most possible, ${pct(l1 / tr)}. ` +
        `In the 16-channel example, the first 3 components explain ${pct(frac[0] + frac[1] + frac[2])}: PCA reveals that the data really live in about 3 dimensions.`;
    },
  };

  const SRC = { sine: t => Math.sin(TAU * 7 * t), square: t => Math.sign(Math.sin(TAU * 3 * t)) || 1, saw: t => 2 * ((t * 5) % 1) - 1, noise: null, gauss: null };
  const SRC_OPTS = [['sine', 'Sine wave'], ['square', 'Square wave'], ['saw', 'Sawtooth'], ['noise', 'Spiky noise'], ['gauss', 'Gaussian noise']];
  TOOLS.ica = {
    controls: [
      { k: 's1', type: 'select', label: 'Source 1', v: 'sine', opts: SRC_OPTS },
      { k: 's2', type: 'select', label: 'Source 2', v: 'saw', opts: SRC_OPTS },
      { k: 'a1', type: 'range', label: 'Mixing direction 1', min: 0, max: 180, step: 1, v: 20, f: v => v + '°' },
      { k: 'a2', type: 'range', label: 'Mixing direction 2', min: 0, max: 180, step: 1, v: 75, f: v => v + '°' },
      reseed,
    ],
    canvases: [
      { id: 's', label: 'Sensor 2 vs. sensor 1, one dot per time sample, with the true mixing directions (dashed black) and the directions ICA found (orange)', half: true, square: true, h: 300 },
      { id: 't', label: 'First 400 samples. Top two (black): hidden sources. Middle two (blue-green): what the sensors record. Bottom two (orange): the sources recovered by ICA (up to order, sign, and scale)', half: true, h: 300 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), n = 1000, ts = range(n, i => i / n);
      const mk = k => (SRC[k] ? ts.map(SRC[k]) : k === 'gauss' ? ts.map(() => randn(r)) : ts.map(() => { const v = randn(r); return v * v * v; }));
      const z = a => { const m = mean(a), sd = Math.sqrt(variance(a, m)) || 1; return a.map(v => (v - m) / sd); };
      const S1 = z(mk(s.s1)), S2 = z(s.s1 === s.s2 && SRC[s.s2] ? ts.map(t => SRC[s.s2](t * 1.37 + 0.11)) : mk(s.s2)).map(v => v);
      const S2z = z(S2), th1 = (s.a1 * Math.PI) / 180, th2 = (s.a2 * Math.PI) / 180, A = [[Math.cos(th1), Math.cos(th2)], [Math.sin(th1), Math.sin(th2)]];
      const X1 = range(n, i => A[0][0] * S1[i] + A[0][1] * S2z[i] + 0.02 * randn(r)), X2 = range(n, i => A[1][0] * S1[i] + A[1][1] * S2z[i] + 0.02 * randn(r));
      const m1 = mean(X1), m2 = mean(X2), Cx = covOf(range(n, i => [X1[i], X2[i]]), [m1, m2]);
      const tr = Cx[0][0] + Cx[1][1], det = Cx[0][0] * Cx[1][1] - Cx[0][1] ** 2, l1 = tr / 2 + Math.sqrt(Math.max(tr * tr / 4 - det, 0)), l2 = Math.max(tr / 2 - Math.sqrt(Math.max(tr * tr / 4 - det, 0)), 1e-9);
      const phi = Math.atan2(l1 - Cx[0][0], Cx[0][1]), e1 = [Math.cos(phi), Math.sin(phi)], e2 = [-e1[1], e1[0]];
      const Z = range(n, i => { const a = X1[i] - m1, b = X2[i] - m2; return [(a * e1[0] + b * e1[1]) / Math.sqrt(l1), (a * e2[0] + b * e2[1]) / Math.sqrt(l2)]; });
      let w = [Math.cos(0.3), Math.sin(0.3)];
      for (let it = 0; it < 200; it++) {
        let g0 = 0, g1 = 0, gp = 0;
        Z.forEach(q => { const u = w[0] * q[0] + w[1] * q[1], t = Math.tanh(u); g0 += q[0] * t; g1 += q[1] * t; gp += 1 - t * t; });
        let nw = [g0 / n - (gp / n) * w[0], g1 / n - (gp / n) * w[1]]; const nn = Math.hypot(...nw) || 1; nw = [nw[0] / nn, nw[1] / nn];
        const conv = Math.abs(Math.abs(nw[0] * w[0] + nw[1] * w[1]) - 1); w = nw; if (conv < 1e-9) break;
      }
      const w2 = [-w[1], w[0]], Y1 = Z.map(q => q[0] * w[0] + q[1] * w[1]), Y2 = Z.map(q => q[0] * w2[0] + q[1] * w2[1]);
      const P1 = Z.map(q => q[0]), P2 = Z.map(q => q[1]);
      const corr = (a, b) => Math.abs(dot(z(a), z(b)) / n), match = (U, V) => Math.max((corr(U, S1) + corr(V, S2z)) / 2, (corr(U, S2z) + corr(V, S1)) / 2);
      const dir = q => { const a = (q[0] * e1[0] * Math.sqrt(l1)) + (q[1] * e2[0] * Math.sqrt(l2)), b = (q[0] * e1[1] * Math.sqrt(l1)) + (q[1] * e2[1] * Math.sqrt(l2)), nn = Math.hypot(a, b) || 1; return [a / nn, b / nn]; };
      const ia = [w, w2].map(v => { const inv = [v[0], v[1]]; return dir([inv[0], inv[1]]); });
      const L = 3.5;
      plot(cv.s, {
        xlim: [-L, L], ylim: [-L, L], xticks: [], yticks: [], xlabel: 'sensor 1', ylabel: 'sensor 2',
        series: [{ x: X1, y: X2, type: 'dots', r: 1.3, color: C.c2, alpha: 0.4 }],
        after: (c, Xp, Yp) => {
          c.setLineDash([5, 4]); c.strokeStyle = C.ink; c.lineWidth = 1.3;
          [[A[0][0], A[1][0]], [A[0][1], A[1][1]]].forEach(v => seg(c, Xp(-3 * v[0]), Yp(-3 * v[1]), Xp(3 * v[0]), Yp(3 * v[1])));
          c.setLineDash([]); c.strokeStyle = C.accent; c.lineWidth = 2.2;
          ia.forEach(v => { const q = v; seg(c, Xp(-3 * q[0]), Yp(-3 * q[1]), Xp(3 * q[0]), Yp(3 * q[1])); });
        },
      });
      const show = 400, off = (arr, o) => arr.slice(0, show).map(v => clamp(v, -2.5, 2.5) * 0.32 + o), xs2 = range(show, i => i);
      plot(cv.t, {
        xlim: [0, show], ylim: [-1, 6.6], xticks: [], yticks: [],
        series: [
          { x: xs2, y: off(S1, 6), color: C.ink, width: 1 }, { x: xs2, y: off(S2z, 5), color: C.ink, width: 1 },
          { x: xs2, y: off(X1, 3.5), color: C.c2, width: 1 }, { x: xs2, y: off(X2, 2.5), color: C.c2, width: 1 },
          { x: xs2, y: off(Y1, 1), width: 1.2 }, { x: xs2, y: off(Y2, 0), width: 1.2 },
        ],
      });
      T.out.textContent = `Recovered sources match the true ones with |correlation| ${round(match(Y1, Y2), 3)} (1 = perfect). PCA alone gives only ${round(match(P1, P2), 3)}: uncorrelated is not the same as independent. ` +
        (s.s1 === 'gauss' && s.s2 === 'gauss' ? 'Two Gaussian sources: whitened Gaussian data look the same in every direction, so no rotation is more non-Gaussian than another. ICA’s answer here is arbitrary (press New data: the orange lines move and miss the dashed ones), and any match above 0.71 is luck. ' : '') +
        (Math.min(Math.abs(s.a1 - s.a2), 180 - Math.abs(s.a1 - s.a2)) < 8 ? 'The mixing directions are nearly parallel, so the sensors see almost the same mixture and separation is fragile.' : '');
    },
  };

  /* ═══ Week 9: clustering and mixtures ═══ */
  function blobData(T, spread, n = 240) {
    const r = rng(T, 9), cents = range(4, () => [-2.2 + 4.4 * r(), -2.2 + 4.4 * r()]), X = [], lab = [];
    for (let i = 0; i < n; i++) { const k = i % 4; X.push([cents[k][0] + spread * randn(r), cents[k][1] + spread * randn(r)]); lab.push(k); }
    return { X, lab };
  }
  function kppInit(X, k, r) {
    const C0 = [X[Math.floor(r() * X.length)]];
    while (C0.length < k) {
      const d = X.map(p => Math.min(...C0.map(c => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2))), tot = d.reduce((a, v) => a + v, 0);
      let u = r() * tot, i = 0; while (u > d[i] && i < d.length - 1) { u -= d[i]; i++; } C0.push(X[i]);
    }
    return C0.map(c => [...c]);
  }
  const assignK = (X, cents) => X.map(p => { let b = 0, bd = Infinity; cents.forEach((c, j) => { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2; if (d < bd) { bd = d; b = j; } }); return b; });
  const inertia = (X, cents, a) => X.reduce((s2, p, i) => s2 + (p[0] - cents[a[i]][0]) ** 2 + (p[1] - cents[a[i]][1]) ** 2, 0);
  function lloyd(X, cents) { const a = assignK(X, cents); return cents.map((c, j) => { const m = X.filter((_, i) => a[i] === j); return m.length ? [mean(m.map(p => p[0])), mean(m.map(p => p[1]))] : c; }); }
  function kmeansRun(X, k, r, iters = 50) { let c = kppInit(X, k, r); for (let i = 0; i < iters; i++) c = lloyd(X, c); return c; }
  TOOLS.kmeans = {
    controls: [
      { k: 'k', type: 'range', label: 'Clusters k', min: 1, max: 8, step: 1, v: 4 },
      { k: 'init', type: 'select', label: 'Starting centers', v: 'random', opts: [['random', 'Random data points'], ['kpp', 'k-means++ (spread out)']] },
      { k: 'spread', type: 'range', label: 'Spread of the 4 true clusters (standard deviation)', min: 0.2, max: 1.2, step: 0.05, v: 0.5 },
      { type: 'button', label: 'Step', click: T => { T.km.hist.push(T.km.cents); T.km.cents = lloyd(T.data.X, T.km.cents); T.km.iter++; T.draw(); } },
      { type: 'button', label: 'Run to convergence', click: T => { for (let i = 0; i < 100; i++) { const nc = lloyd(T.data.X, T.km.cents); T.km.hist.push(T.km.cents); const moved = nc.some((c, j) => Math.hypot(c[0] - T.km.cents[j][0], c[1] - T.km.cents[j][1]) > 1e-9); T.km.cents = nc; T.km.iter++; if (!moved) break; } T.draw(); } },
      { type: 'button', label: 'Restart', click: T => { T.restart = (T.restart || 0) + 1; T.draw(); } },
      reseed,
    ],
    canvases: [
      { id: 'c', label: '240 points (drawn from 4 true clusters), each colored by its nearest center (× of the same color); thin black lines trace how the centers moved', half: true, square: true, h: 280 },
      { id: 'e', label: 'Elbow plot: within-cluster sum of squares after convergence (best of 3 k-means++ runs), for each k; dot = current k', half: true, h: 280 },
    ],
    draw: (s, cv, T) => {
      const data = blobData(T, s.spread); T.data = data;
      const key = [T.seed, s.k, s.init, s.spread, T.restart].join('|');
      if (!T.km || T.km.key !== key) { const r = mulberry32(13 + (T.restart || 0) * 101 + s.k); const cents = s.init === 'kpp' ? kppInit(data.X, s.k, r) : range(s.k, () => [...data.X[Math.floor(r() * data.X.length)]]); T.km = { key, cents, iter: 0, hist: [] }; }
      const a = assignK(data.X, T.km.cents), J = inertia(data.X, T.km.cents, a), nxt = lloyd(data.X, T.km.cents), conv = !nxt.some((c, j) => Math.hypot(c[0] - T.km.cents[j][0], c[1] - T.km.cents[j][1]) > 1e-9);
      plot(cv.c, {
        xlim: [-4, 4], ylim: [-4, 4], xticks: [], yticks: [],
        after: (c, X, Y) => {
          data.X.forEach((p, i) => { c.fillStyle = PAL[a[i] % 8]; c.globalAlpha = 0.75; c.beginPath(); c.arc(X(p[0]), Y(p[1]), 2.6, 0, TAU); c.fill(); });
          c.globalAlpha = 1; c.lineWidth = 1;
          T.km.cents.forEach((ct, j) => {
            c.strokeStyle = C.ink; c.beginPath(); [...T.km.hist.map(h => h[j]), ct].forEach((p, i) => (i ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1])))); c.stroke();
            const x = X(ct[0]), y = Y(ct[1]); c.lineWidth = 4; c.strokeStyle = C.bg; seg(c, x - 7, y - 7, x + 7, y + 7); seg(c, x - 7, y + 7, x + 7, y - 7);
            c.lineWidth = 2.2; c.strokeStyle = PAL[j % 8]; seg(c, x - 7, y - 7, x + 7, y + 7); seg(c, x - 7, y + 7, x + 7, y - 7); c.lineWidth = 1;
          });
        },
      });
      const ks = range(8, i => i + 1), ekey = [T.seed, s.spread].join('|');
      if (!T.elbow || T.elbow.key !== ekey) T.elbow = { key: ekey, Js: ks.map(k => Math.min(...range(3, t => { const ct = kmeansRun(data.X, k, mulberry32(500 + 7 * k + t)); return inertia(data.X, ct, assignK(data.X, ct)); }))) };
      const Js = T.elbow.Js;
      plot(cv.e, { xlim: [0.5, 8.5], ylim: [0, Js[0] * 1.05], xticks: ks, xlabel: 'k', ylabel: 'within-cluster SS', series: [{ x: ks, y: Js, width: 2, color: C.c3 }, { x: [s.k], y: [Js[s.k - 1]], type: 'dots', r: 5 }] });
      T.out.textContent = `${T.km.iter ? '' : 'Press Step to run one iteration. '}Iteration ${T.km.iter} · within-cluster sum of squares ${round(J, 1)}${conv ? ' · converged' : ''}${conv && J > Js[s.k - 1] * 1.05 ? ` (the best of three k-means++ runs reaches ${round(Js[s.k - 1], 1)}: this start got stuck in a local minimum; press Restart)` : ''}. ` +
        'Each step assigns points to the nearest center, then moves each center to the mean of its points; the sum of squares can only go down.';
    },
  };

  function emGMM(X, K, steps, r) {
    const n = X.length; let mu = kppInit(X, K, r), Sg = range(K, () => [[0.5, 0], [0, 0.5]]), pi = new Array(K).fill(1 / K), R = [], ll = 0;
    const estep = () => { ll = 0; R = X.map(p => { const w = range(K, k => pi[k] * gauss2(p, mu[k], Sg[k])), s2 = w.reduce((a, v) => a + v, 0) + 1e-300; ll += Math.log(s2); return w.map(v => v / s2); }); };
    estep();
    for (let t = 0; t < steps; t++) {
      for (let k = 0; k < K; k++) {
        const Nk = R.reduce((a, q) => a + q[k], 0) + 1e-9; pi[k] = Nk / n;
        mu[k] = [R.reduce((a, q, i) => a + q[k] * X[i][0], 0) / Nk, R.reduce((a, q, i) => a + q[k] * X[i][1], 0) / Nk];
        let a = 0, b = 0, c = 0; R.forEach((q, i) => { const dx = X[i][0] - mu[k][0], dy = X[i][1] - mu[k][1]; a += q[k] * dx * dx; b += q[k] * dx * dy; c += q[k] * dy * dy; });
        Sg[k] = [[a / Nk + 1e-3, b / Nk], [b / Nk, c / Nk + 1e-3]];
      }
      estep();
    }
    return { mu, Sg, pi, R, ll, bic: -2 * ll + (6 * K - 1) * Math.log(n) };
  }
  function permAcc(pred, lab, K, L) {
    const perms = a => (a.length <= 1 ? [a] : a.flatMap((v, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [v, ...p])));
    let best = 0; const ids = range(Math.max(K, L), i => i);
    for (const p of perms(ids)) { const m = mean(pred.map((q, i) => (p[q] === lab[i] ? 1 : 0))); if (m > best) best = m; }
    return best;
  }
  TOOLS.gmm = {
    controls: [
      { k: 'K', type: 'range', label: 'Mixture components K', min: 1, max: 5, step: 1, v: 3 },
      { k: 'steps', type: 'range', label: 'EM iterations', min: 0, max: 60, step: 1, v: 20 },
      { k: 'shape', type: 'select', label: 'True clusters', v: 'long', opts: [['round', 'Round'], ['long', 'Elongated, close together']] },
      reseed,
    ],
    canvases: [
      { id: 'c', label: '300 points from 3 true groups. Ellipses = the fitted Gaussian components (2 standard deviations); each point takes the color of its most responsible component, faded when the soft assignment is unsure', half: true, square: true, h: 280 },
      { id: 'e', label: 'Bayesian information criterion (BIC) after 60 EM iterations, by number of components K (lower is better; dot = current K)', half: true, h: 280 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), X = [], lab = [], specs = s.shape === 'long' ? [[[-1.2, 0.4], rot(70, 1.3, 0.25)], [[0, -0.2], rot(70, 1.3, 0.25)], [[1.3, 0.3], rot(-20, 1.0, 0.3)]] : [[[-1.5, 1], rot(0, 0.5, 0.5)], [[1.4, 1.2], rot(0, 0.5, 0.5)], [[0, -1.4], rot(0, 0.5, 0.5)]];
      for (let i = 0; i < 300; i++) { const k = i % 3; X.push(sample2(specs[k][0], specs[k][1], r)); lab.push(k); }
      const g = emGMM(X, s.K, s.steps, mulberry32(21 + s.K + (T.seed || 1)));
      plot(cv.c, {
        xlim: [-3.5, 3.5], ylim: [-3.5, 3.5], xticks: [], yticks: [],
        after: (c, Xp, Yp) => {
          X.forEach((p, i) => { const q = g.R[i], k = q.indexOf(Math.max(...q)); c.fillStyle = PAL[k]; c.globalAlpha = 0.15 + 0.75 * Math.max(...q) ** 3; c.beginPath(); c.arc(Xp(p[0]), Yp(p[1]), 2.6, 0, TAU); c.fill(); });
          c.globalAlpha = 1;
          g.mu.forEach((m, k) => {
            const S = g.Sg[k], tr = S[0][0] + S[1][1], det = S[0][0] * S[1][1] - S[0][1] ** 2, l1 = tr / 2 + Math.sqrt(Math.max(tr * tr / 4 - det, 0)), l2 = Math.max(tr / 2 - Math.sqrt(Math.max(tr * tr / 4 - det, 0)), 1e-9);
            const th = Math.abs(S[0][1]) < 1e-12 ? (S[0][0] >= S[1][1] ? 0 : Math.PI / 2) : Math.atan2(l1 - S[0][0], S[0][1]);
            c.strokeStyle = PAL[k]; c.lineWidth = 2; c.beginPath();
            for (let i = 0; i <= 80; i++) { const t = (TAU * i) / 80, u = 2 * Math.sqrt(l1) * Math.cos(t), v = 2 * Math.sqrt(l2) * Math.sin(t), px = Xp(m[0] + u * Math.cos(th) - v * Math.sin(th)), py = Yp(m[1] + u * Math.sin(th) + v * Math.cos(th)); i ? c.lineTo(px, py) : c.moveTo(px, py); }
            c.stroke();
          });
        },
      });
      const Ks = range(5, i => i + 1), bkey = [T.seed, s.shape].join('|');
      if (!T.bic || T.bic.key !== bkey) T.bic = { key: bkey, v: Ks.map(k => emGMM(X, k, 60, mulberry32(21 + k + (T.seed || 1))).bic) };
      const bics = T.bic.v;
      plot(cv.e, { xlim: [0.5, 5.5], ylim: [Math.min(...bics) - 20, Math.max(...bics) + 20], xticks: Ks, xlabel: 'K', ylabel: 'BIC', series: [{ x: Ks, y: bics, width: 2, color: C.c3 }, { x: [s.K], y: [bics[s.K - 1]], type: 'dots', r: 5 }] });
      const gm = g.R.map(q => q.indexOf(Math.max(...q))), km = assignK(X, kmeansRun(X, s.K, mulberry32(3)));
      T.out.textContent = `After ${s.steps} EM steps: log-likelihood ${round(g.ll, 1)}, BIC ${round(g.bic, 1)} (lowest at K = ${bics.indexOf(Math.min(...bics)) + 1}). ` +
        `Agreement with the true groups: Gaussian mixture ${pct(permAcc(gm, lab, s.K, 3))}, k-means ${pct(permAcc(km, lab, s.K, 3))}. ` + (s.shape === 'long' ? 'k-means assumes round clusters of equal size; a mixture model can learn elongated ones.' : '');
    },
  };

  /* ═══ Week 10: neural networks ═══ */
  function makeNet(H, r, nin = 2) { return { H, W1: range(H, () => range(nin, () => randn(r) * 0.9)), b1: range(H, () => randn(r) * 0.3), W2: range(H, () => randn(r) * 0.5), b2: 0, m: null, v: null, t: 0, epoch: 0, losses: [] }; }
  const netFwd = (N, x) => { const h = N.W1.map((w, j) => Math.tanh(dot(w, x) + N.b1[j])); return { h, z: dot(N.W2, h) + N.b2 }; };
  const flat = N => [...N.W1.flat(), ...N.b1, ...N.W2, N.b2];
  function unflat(N, p) { let k = 0; N.W1 = N.W1.map(w => w.map(() => p[k++])); N.b1 = N.b1.map(() => p[k++]); N.W2 = N.W2.map(() => p[k++]); N.b2 = p[k++]; }
  /* One full-batch Adam step. task: 'clf' (cross-entropy) or 'reg' (MSE). Returns the loss. */
  function netStep(N, X, y, lr, task, wd = 0) {
    const nin = X[0].length, gW1 = range(N.H, () => new Array(nin).fill(0)), gb1 = new Array(N.H).fill(0), gW2 = new Array(N.H).fill(0); let gb2 = 0, L = 0;
    X.forEach((x, i) => {
      const { h, z } = netFwd(N, x); let dz;
      if (task === 'clf') { const p = sigmoid(z); L -= y[i] ? Math.log(p + 1e-12) : Math.log(1 - p + 1e-12); dz = p - y[i]; } else { L += (z - y[i]) ** 2; dz = 2 * (z - y[i]); }
      gb2 += dz;
      for (let j = 0; j < N.H; j++) { gW2[j] += dz * h[j]; const dh = dz * N.W2[j] * (1 - h[j] * h[j]); gb1[j] += dh; for (let q = 0; q < nin; q++) gW1[j][q] += dh * x[q]; }
    });
    const n = X.length, g = [...gW1.flat(), ...gb1, ...gW2, gb2].map(v => v / n), p = flat(N);
    if (wd) { let k = 0; for (let j = 0; j < N.H * nin; j++) g[k + j] += wd * p[k + j]; k = N.H * nin + N.H; for (let j = 0; j < N.H; j++) g[k + j] += wd * p[k + j]; }
    if (!N.m) { N.m = g.map(() => 0); N.v = g.map(() => 0); }
    N.t++; const b1 = 0.9, b2 = 0.999;
    const np = p.map((v, k) => { N.m[k] = b1 * N.m[k] + (1 - b1) * g[k]; N.v[k] = b2 * N.v[k] + (1 - b2) * g[k] * g[k]; const mh = N.m[k] / (1 - b1 ** N.t), vh = N.v[k] / (1 - b2 ** N.t); return v - (lr * mh) / (Math.sqrt(vh) + 1e-8); });
    unflat(N, np);
    return L / n;
  }
  TOOLS.mlp = {
    controls: [
      { k: 'data', type: 'select', label: 'Data', v: 'circles', opts: DATA_OPTS.slice(1) },
      { k: 'H', type: 'range', label: 'Hidden units (tanh)', min: 1, max: 16, step: 1, v: 4 },
      { k: 'lr', type: 'range', label: 'Learning rate (Adam)', min: -3, max: -0.5, step: 0.05, v: -1.5, f: fmtPow },
      { k: 'run', type: 'check', label: 'Train', v: false, change: T => animate(T, 'run', () => { const N = T.net; if (!N || N.epoch >= 4000) return; for (let i = 0; i < 10; i++) { N.losses.push(netStep(N, T.tr.X, T.tr.y, pow10(T.state.lr), 'clf')); N.epoch++; } }) },
      { type: 'button', label: 'Reset weights', click: T => { T.netSeed = (T.netSeed || 0) + 1; T.net = null; T.draw(); } },
      reseed,
    ],
    canvases: [
      { id: 'r', label: 'Network output: probability of the orange class (shading), with the 50% boundary (line). Filled = 160 training points, rings = test points', half: true, square: true, h: 280 },
      { id: 'l', label: 'Training loss (average cross-entropy, in nats) by epoch; 0.693 = guessing 50/50', half: true, h: 280 },
    ],
    draw: (s, cv, T) => {
      const tr = dataset(s.data, 160, 0.3, rng(T)), te = dataset(s.data, 300, 0.3, rng(T, 2)); T.tr = tr;
      const key = [T.seed, s.data, s.H, T.netSeed].join('|');
      if (!T.net || T.netKey !== key) { T.net = makeNet(s.H, mulberry32(41 + (T.netSeed || 0))); T.netKey = key; }
      const N = T.net, f = (a, b) => sigmoid(netFwd(N, [a / 2, b / 2]).z);
      if (!T.tr.scaled) { T.tr = { X: tr.X.map(p => [p[0] / 2, p[1] / 2]), y: tr.y, scaled: true }; }
      region(cv.r, { f, train: tr, test: te, res: 50 });
      const Ls = N.losses.length ? N.losses : [NaN];
      const ltop = Math.max(0.8, ...Ls.slice(0, 50).filter(Number.isFinite)) * 1.05;
      plot(cv.l, { xlim: [0, Math.max(100, N.epoch)], ylim: [0, ltop], xlabel: 'epoch', ylabel: 'loss', series: [{ y: Ls, width: 2, color: C.c3 }], after: (c, X, Y) => { c.strokeStyle = C.muted; c.setLineDash([3, 3]); seg(c, X(0), Y(Math.LN2), X(Math.max(100, N.epoch)), Y(Math.LN2)); c.setLineDash([]); } });
      T.out.textContent = `Epoch ${N.epoch} · loss ${N.losses.length ? round(N.losses[N.losses.length - 1], 3) : '—'} · accuracy: training ${pct(acc(f, tr.X, tr.y))}, test ${pct(acc(f, te.X, te.y))}. ` +
        (N.epoch === 0 ? 'Tick "Train" to watch the network learn.' : s.H <= 2 && s.data !== 'moons' ? 'Each hidden unit contributes one bend; too few units cannot wrap around these classes.' : '');
    },
  };

  /* Fast full-batch Adam for a 1-input tanh network with a linear output and squared-error loss: the same maths as netStep(…, 'reg', wd),
     on flat typed arrays [W1 (H), b1 (H), W2 (H), b2], so a 2,000-epoch run is quick enough to redo on every slider move.
     Returns parameter snapshots and training/validation MSE every `every` epochs. */
  const fwd1 = (p, H, x) => { let z = p[3 * H]; for (let j = 0; j < H; j++) z += p[2 * H + j] * Math.tanh(p[j] * x + p[H + j]); return z; };
  function trainReg1(N, X, y, Xv, yv, epochs, every, lr, wd) {
    const H = N.H, P = 3 * H + 1, p = Float64Array.from(flat(N)), g = new Float64Array(P), m = new Float64Array(P), v = new Float64Array(P), h = new Float64Array(H), n = X.length;
    const mse = (A, B) => { let s2 = 0; for (let i = 0; i < A.length; i++) s2 += (fwd1(p, H, A[i]) - B[i]) ** 2; return s2 / A.length; };
    const snaps = [], trL = [], vaL = [], b1 = 0.9, b2 = 0.999;
    for (let e = 0; e <= epochs; e++) {
      if (e % every === 0) { snaps.push(p.slice()); trL.push(mse(X, y)); vaL.push(mse(Xv, yv)); }
      if (e === epochs) break;
      g.fill(0);
      for (let i = 0; i < n; i++) {
        const x = X[i]; let z = p[3 * H];
        for (let j = 0; j < H; j++) { h[j] = Math.tanh(p[j] * x + p[H + j]); z += p[2 * H + j] * h[j]; }
        const dz = 2 * (z - y[i]); g[3 * H] += dz;
        for (let j = 0; j < H; j++) { g[2 * H + j] += dz * h[j]; const dh = dz * p[2 * H + j] * (1 - h[j] * h[j]); g[H + j] += dh; g[j] += dh * x; }
      }
      for (let k = 0; k < P; k++) g[k] /= n;
      if (wd) for (let j = 0; j < H; j++) { g[j] += wd * p[j]; g[2 * H + j] += wd * p[2 * H + j]; }
      const t = e + 1, c1 = 1 - b1 ** t, c2 = 1 - b2 ** t;
      for (let k = 0; k < P; k++) { m[k] = b1 * m[k] + (1 - b1) * g[k]; v[k] = b2 * v[k] + (1 - b2) * g[k] * g[k]; p[k] -= (lr * (m[k] / c1)) / (Math.sqrt(v[k] / c2) + 1e-8); }
    }
    return { snaps, trL, vaL };
  }
  TOOLS.training = {
    controls: [
      { k: 'n', type: 'range', label: 'Training points', min: 8, max: 80, step: 1, v: 10 },
      { k: 'wd', type: 'range', label: 'Weight decay (L2 penalty on the weights)', min: -6, max: -1, step: 0.1, v: -6, f: fmtPow },
      { k: 'ep', type: 'range', label: 'Show epoch', min: 0, max: 2000, step: 20, v: 2000 },
      reseed,
    ],
    canvases: [
      { id: 'f', label: 'A network with one hidden layer of 40 tanh units: its fit at the chosen epoch (orange), training points (blue-green dots), 60 validation points (purple rings), and the truth sin(2πx) (dashed)', h: 230 },
      { id: 'l', label: 'Mean squared error on the training points (blue-green) and validation points (orange) by epoch (log scale); dashed gray line = lowest validation error (where early stopping would stop); solid line = chosen epoch', h: 190 },
    ],
    draw: (s, cv, T) => {
      const key = [T.seed, s.n, s.wd].join('|');
      if (!T.run || T.run.key !== key) {
        const r = rng(T), tr = sineData(s.n, 0.25, r), va = sineData(60, 0.25, rng(T, 2)), N = makeNet(40, mulberry32(9), 1);
        const run = trainReg1(N, tr.xs.map(x => 2 * x - 1), tr.ys, va.xs.map(x => 2 * x - 1), va.ys, 2000, 20, 0.01, pow10(s.wd));
        T.run = { key, tr, va, H: 40, ...run };
      }
      const R = T.run, si = clamp(Math.round(s.ep / 20), 0, R.snaps.length - 1), ps = R.snaps[si];
      const g = linspace(0, 1, 200);
      plot(cv.f, { xlim: [0, 1], ylim: [-2, 2], xlabel: 'x', ylabel: 'y', series: [{ x: g, y: g.map(truth), color: C.ink, dash: [5, 4], width: 1.3 }, { x: g, y: g.map(x => fwd1(ps, R.H, 2 * x - 1)), width: 2.2 }, { x: R.va.xs, y: R.va.ys, type: 'rings', r: 3, color: C.c3 }, { x: R.tr.xs, y: R.tr.ys, type: 'dots', r: 3.4, color: C.c2 }] });
      const eps = range(R.trL.length, i => i * 20), L = v => Math.log10(Math.max(v, 1e-5)), bi = R.vaL.indexOf(Math.min(...R.vaL));
      plot(cv.l, { xlim: [0, 2000], ylim: [Math.min(...R.trL.map(L)) - 0.2, Math.max(...R.vaL.map(L), ...R.trL.map(L)) + 0.2], xlabel: 'epoch', ylabel: 'log₁₀ MSE', series: [{ x: eps, y: R.trL.map(L), color: C.c2, width: 2 }, { x: eps, y: R.vaL.map(L), width: 2 }], legend: [['training', C.c2], ['validation', C.accent]], after: (c, X, Y) => { vline(c, X, Y, bi * 20, -9, 9, C.muted); vline(c, X, Y, s.ep, -9, 9, C.ink, []); } });
      T.out.textContent = `Epoch ${s.ep}: training MSE ${round(R.trL[si], 3)}, validation MSE ${round(R.vaL[si], 3)} · validation is lowest at epoch ${bi * 20} (${round(R.vaL[bi], 3)}). ` +
        (R.vaL[R.vaL.length - 1] > 1.3 * R.vaL[bi] ? 'Training longer keeps lowering training error but raises validation error: stop early, or add weight decay.' : 'Validation error stays low: this amount of data and regularization keeps the network from overfitting.');
    },
  };

  /* ═══ Week 11: learning from signals ═══ */
  TOOLS.features = {
    controls: [
      { k: 'feat', type: 'select', label: 'Features', v: 'raw', opts: [['raw', 'Two raw samples (x at 0.25 s and 0.75 s)'], ['stats', 'Mean and standard deviation'], ['band', 'Band power: 8–12 Hz and 18–26 Hz']] },
      { k: 'amp', type: 'range', label: 'Alpha amplitude in the "eyes closed" class (background noise SD ≈ 1)', min: 0, max: 1.5, step: 0.05, v: 0.8 },
      reseed,
    ],
    canvases: [
      { id: 'x', label: 'One 1-second trial from each class: eyes closed (orange, top, with a weak 9–11 Hz alpha rhythm) and eyes open (blue-green, bottom), both in slowly drifting background noise (an AR(1) process, a simple stand-in for EEG’s 1/f spectrum)', h: 150 },
      { id: 'r', label: 'The current two features (standardized) for every trial, and a logistic-regression boundary. Filled = 120 training trials, rings = 80 test trials; orange = eyes closed', half: true, square: true, h: 280 },
      { id: 'b', label: 'Test accuracy with each feature set (dashed = chance, 50%)', half: true, h: 280 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), fs = 250, n = 256, trials = [], y = [];
      for (let k = 0; k < 200; k++) {
        const c = k % 2, f0 = 9 + 2 * r(), ph = TAU * r(); let v = 0; const x = [];
        for (let i = 0; i < n; i++) { v = 0.92 * v + 0.4 * randn(r); x.push(v + 0.3 * randn(r) + (c ? s.amp * Math.sin((TAU * f0 * i) / fs + ph) : 0)); }
        trials.push(x); y.push(c);
      }
      const bandP = (x, lo, hi) => { const m = magSpec(x, n); let p = 0; for (let k = Math.ceil((lo * n) / fs); k <= Math.floor((hi * n) / fs); k++) p += m[k] * m[k]; return Math.log10(p + 1e-9); };
      const featFns = { raw: x => [x[64], x[192]], stats: x => { const m = mean(x); return [m, Math.sqrt(variance(x, m))]; }, band: x => [bandP(x, 8, 12), bandP(x, 18, 26)] };
      const evalSet = name => {
        const F = trials.map(featFns[name]), mu = [0, 1].map(j => mean(F.map(q => q[j]))), sd = [0, 1].map(j => Math.sqrt(variance(F.map(q => q[j]))) || 1);
        const Z = F.map(q => [(q[0] - mu[0]) / sd[0], (q[1] - mu[1]) / sd[1]]), trI = range(120, i => i), teI = range(80, i => i + 120);
        const w = fitLogistic(trI.map(i => [1, ...Z[i]]), trI.map(i => y[i]), 1e-3), f = (a, b) => sigmoid(w[0] + w[1] * a + w[2] * b);
        return { f, Z, trI, teI, acc: mean(teI.map(i => ((f(...Z[i]) > 0.5 ? 1 : 0) === y[i] ? 1 : 0))) };
      };
      const res = Object.fromEntries(Object.keys(featFns).map(k => [k, evalSet(k)])), cur = res[s.feat];
      const t = range(n, i => i / fs);
      plot(cv.x, { xlim: [0, n / fs], ylim: [-7, 5], xlabel: 'time (s)', yticks: [], series: [{ x: t, y: trials[1].map(v => v + 2), width: 1.2 }, { x: t, y: trials[0].map(v => v - 3), color: C.c2, width: 1.2 }] });
      const sc = (ix) => ({ X: ix.map(i => cur.Z[i].map(v => clamp(v * 1.1, -2.9, 2.9))), y: ix.map(i => y[i]) });
      const axn = { raw: ['x at 0.25 s', 'x at 0.75 s'], stats: ['mean', 'standard deviation'], band: ['log power 8–12 Hz', 'log power 18–26 Hz'] }[s.feat];
      region(cv.r, { f: (a, b) => cur.f(a / 1.1, b / 1.1), train: sc(cur.trI), test: sc(cur.teI), res: 40, xlabel: axn[0], ylabel: axn[1] });
      const names = ['raw', 'stats', 'band'];
      plot(cv.b, { xlim: [-0.6, 2.6], ylim: [0, 1], xticks: [0, 1, 2], ylabel: 'test accuracy', xfmt: v => ['raw samples', 'mean & std', 'band power'][v], series: [{ x: [0, 1, 2], y: names.map(k => res[k].acc), type: 'bars', w: 0.6, alpha: 0.6 }], after: (c, X, Y) => { c.strokeStyle = C.muted; c.setLineDash([4, 3]); seg(c, X(-0.6), Y(0.5), X(2.6), Y(0.5)); c.setLineDash([]); } });
      T.out.textContent = `Test accuracy with ${({ raw: 'raw samples', stats: 'mean and standard deviation', band: 'band power' })[s.feat]}: ${pct(cur.acc)}. ` +
        (s.feat === 'raw' ? 'The alpha rhythm has a random phase, so any single sample is as likely to be up as down: raw samples carry almost no information about the class.' : s.feat === 'band' ? 'Band power ignores phase and measures exactly what differs between the classes: knowing the signal beats a bigger model.' : 'Overall variance helps a little, but mixes the alpha rhythm with all the background noise.');
    },
  };

  TOOLS.conv1d = {
    controls: [
      { k: 'ep', type: 'range', label: 'Training epochs', min: 0, max: 400, step: 10, v: 0 },
      { k: 'lr', type: 'range', label: 'Learning rate (relative to signal power)', min: -2.5, max: 0.2, step: 0.05, v: -2, f: fmtPow },
      { k: 'noise', type: 'range', label: 'Noise σ (spike peak ≈ 0.8)', min: 0.2, max: 2, step: 0.1, v: 1 },
      reseed,
    ],
    canvases: [
      { id: 'x', label: 'Samples 300–900 of a noisy recording (blue-green) with hidden spikes (black ticks at the top mark the true times), and the trained filter’s output (orange), trained to peak at each spike', h: 200 },
      { id: 'k', label: 'The 31-tap filter learned by gradient descent (orange stems) vs. the spike shape itself (dashed), which is the matched filter; both scaled to unit length', h: 170 },
    ],
    draw: (s, cv, T) => {
      const key = [T.seed, s.lr, s.noise].join('|'), Lk = 31, hk = 15;
      if (!T.cnn || T.cnn.key !== key) {
        const r = rng(T), N = 2000, tmpl = range(21, i => { const t = (i - 10) / 6; return -t * Math.exp(-t * t * 1.5) * 2.2; }), x = new Float64Array(N), target = new Float64Array(N), ev = [];
        for (let t0 = 40 + Math.floor(r() * 60); t0 < N - 40; t0 += 90 + Math.floor(r() * 120)) { ev.push(t0); tmpl.forEach((v, i) => { x[t0 + i - 10] += v; }); for (let d = -3; d <= 3; d++) target[t0 + d] = Math.exp(-(d * d) / 2); }
        for (let i = 0; i < N; i++) x[i] += s.noise * randn(r);
        const vx = mean(Array.from(x, v => v * v)), w = Float64Array.from({ length: Lk }, () => 0.3 * randn(r)), snaps = [Array.from(w)];
        let diverged = false;
        const g = new Float64Array(Lk), stepSize = ((pow10(s.lr) / vx) * 2) / N;
        for (let e = 1; e <= 400; e++) {
          g.fill(0);
          for (let n2 = hk; n2 < N - hk; n2++) {
            const b0 = n2 - hk; let a = 0;
            for (let k = 0; k < Lk; k++) a += w[k] * x[b0 + k];
            const err = a - target[n2];
            for (let k = 0; k < Lk; k++) g[k] += err * x[b0 + k];
          }
          for (let k = 0; k < Lk; k++) w[k] -= stepSize * g[k];
          if (!Number.isFinite(w[0]) || Math.abs(w[0]) > 1e6) { diverged = true; }
          if (e % 10 === 0) snaps.push(Array.from(w, v => (Number.isFinite(v) ? v : NaN)));
        }
        T.cnn = { key, x, target, ev, tmpl, snaps, diverged, N };
      }
      const R = T.cnn, w = R.snaps[s.ep / 10], show = [300, 900];
      const o = range(show[1] - show[0], i => { const n2 = show[0] + i; let a = 0; for (let k = 0; k < Lk; k++) a += w[k] * R.x[n2 + k - hk]; return Number.isFinite(a) ? a : 0; });
      const xs2 = range(show[1] - show[0], i => show[0] + i);
      plot(cv.x, {
        xlim: show, ylim: [-4.5, 4.5], xlabel: 'sample', yticks: [],
        series: [{ x: xs2, y: xs2.map(i => R.x[i]), color: C.c2, width: 0.8, alpha: 0.7 }, { x: xs2, y: o.map(v => clamp(v * 2.5, -4.4, 4.4)), width: 1.8 }],
        after: (c, X, Y) => { c.strokeStyle = C.ink; c.lineWidth = 1.5; R.ev.filter(t => t >= show[0] && t < show[1]).forEach(t => seg(c, X(t), Y(4.4), X(t), Y(3.8))); },
      });
      const tp = new Array(Lk).fill(0); R.tmpl.forEach((v, i) => { tp[i + hk - 10] = v; });
      const nw = Math.hypot(...w) || 1, nt = Math.hypot(...tp), cos = Number.isFinite(nw) ? dot(w, tp) / (nw * nt) : NaN;
      plot(cv.k, { xlim: [-hk - 1, hk + 1], ylim: [-1.1, 1.1], xlabel: 'tap', yticks: [], series: [{ x: range(Lk, k => k - hk), y: tp.map(v => v / nt), color: C.ink, dash: [5, 4], width: 1.5 }, { x: range(Lk, k => k - hk), y: w.map(v => (Number.isFinite(v / nw) ? v / nw : 0)), type: 'stem', r: 2.4 }] });
      T.out.textContent = R.diverged ? 'Training diverged: the learning rate is too high, so each update overshoots.' :
        `After ${s.ep} epochs the learned filter’s similarity to the spike shape is ${Number.isFinite(cos) ? round(cos, 3) : '—'} (1 = identical). ` +
        (s.ep === 0 ? 'The filter starts as random noise; move the epoch slider to train it. ' : '') + 'Trained only to mark where spikes occur, a one-layer convolutional network learns a filter close to the matched filter from signal processing.';
    },
  };

  /* ═══ Week 12: forecasting and honest evaluation ═══ */
  TOOLS.forecast = {
    controls: [
      { k: 'sig', type: 'select', label: 'Signal', v: 'ar2', opts: [['ar2', 'Noisy rhythm (AR(2))'], ['tones', 'Two tones + noise'], ['chaos', 'Chaotic (logistic map)']] },
      { k: 'p', type: 'range', label: 'Model order p (past samples used)', min: 1, max: 30, step: 1, v: 4 },
      { k: 'h', type: 'range', label: 'Multi-step forecast horizon', min: 1, max: 100, step: 1, v: 30, f: v => v + ' steps' },
      reseed,
    ],
    canvases: [
      { id: 'x', label: 'Samples 250–600 of the signal (blue-green; shaded = training part, samples 0–399), one-step-ahead predictions on the test part (orange dots), and a multi-step forecast from sample 400 that feeds on its own predictions (purple)', h: 230 },
      { id: 'e', label: 'One-step-ahead mean squared error on the training part (blue-green) and the test part (orange), by model order p; dashed line = current p', h: 180 },
    ],
    draw: (s, cv, T) => {
      const r = rng(T), N = 600, x = new Array(N);
      if (s.sig === 'ar2') { const th = TAU / 25, a1 = 2 * 0.95 * Math.cos(th), a2 = -0.9025; let p1 = 0, p2 = 0; for (let i = 0; i < N + 100; i++) { const v = a1 * p1 + a2 * p2 + randn(r); p2 = p1; p1 = v; if (i >= 100) x[i - 100] = v / 4; } }
      else if (s.sig === 'tones') for (let i = 0; i < N; i++) x[i] = Math.sin((TAU * i) / 37) + 0.6 * Math.sin((TAU * i) / 11 + 1) + 0.15 * randn(r);
      else { let v = 0.3 + 0.4 * r(); for (let i = 0; i < N; i++) { v = 3.9 * v * (1 - v); x[i] = 4 * (v - 0.5); } }
      const ntr = 400, fitAR = p => { const rows = [], ys = []; for (let t = p; t < ntr; t++) { rows.push([1, ...range(p, k => x[t - 1 - k])]); ys.push(x[t]); } return lstsq(rows, ys, 1e-6); };
      const pred1 = (w, p, t) => w[0] + range(p, k => w[k + 1] * x[t - 1 - k]).reduce((a, v) => a + v, 0);
      const err = (w, p, a, b) => mean(range(b - a, i => (pred1(w, p, a + i) - x[a + i]) ** 2));
      const ps = range(30, i => i + 1), ws = ps.map(fitAR), tre = ps.map((p, i) => err(ws[i], p, Math.max(p, 30), ntr)), tee = ps.map((p, i) => err(ws[i], p, ntr, N));
      const w = ws[s.p - 1], t0 = ntr, hist = x.slice(0, t0), fc = [];
      for (let k = 0; k < s.h; k++) { const t = hist.length; const v = w[0] + range(s.p, j => w[j + 1] * hist[t - 1 - j]).reduce((a, q) => a + q, 0); hist.push(v); fc.push(v); }
      const lim = Math.max(...x.map(Math.abs)) * 1.15, from = 250, ts = range(N - from, i => from + i);
      plot(cv.x, {
        xlim: [from, N], ylim: [-lim, lim], xlabel: 'sample',
        series: [{ x: ts, y: ts.map(t => x[t]), color: C.c2, width: 1.1 }, { x: range(N - ntr, i => ntr + i), y: range(N - ntr, i => pred1(w, s.p, ntr + i)), type: 'dots', r: 1.8 }, { x: range(s.h, k => t0 + k), y: fc.map(v => clamp(v, -lim, lim)), color: C.c3, width: 2.2 }],
        after: (c, X, Y) => { c.fillStyle = C.c2; c.globalAlpha = 0.07; c.fillRect(X(from), Y(lim), X(ntr) - X(from), Y(-lim) - Y(lim)); c.globalAlpha = 1; },
      });
      const top = Math.max(...tee.slice(0, 30), ...tre) * 1.1;
      plot(cv.e, { xlim: [1, 30], ylim: [0, top], xlabel: 'order p', ylabel: 'MSE', series: [{ x: ps, y: tre, color: C.c2, width: 2 }, { x: ps, y: tee, width: 2 }], legend: [['training', C.c2], ['test', C.accent]], after: (c, X, Y) => vline(c, X, Y, s.p, 0, top) });
      const fcErr = Math.sqrt(mean(fc.map((v, k) => (v - x[t0 + k]) ** 2))), best = ps[tee.findIndex(v => v <= Math.min(...tee) * 1.02)];
      T.out.textContent = `Order ${s.p}: one-step test error ${round(tee[s.p - 1], 4)} (the smallest order within 2% of the best is ${best}) · RMS error over the ${s.h}-step forecast ${round(fcErr, 3)} (signal RMS ${round(Math.sqrt(mean(x.map(v => v * v))), 3)}). ` +
        ({ ar2: 'A noisy rhythm is predictable a few steps ahead; further out, the forecast decays to the mean.', tones: s.p < 15 ? 'Two noise-free sinusoids obey an exact order-4 recursion, but the added measurement noise biases low-order fits, so the forecast fades. Raise the order to about 20: the extra past samples average out the noise, and the forecast holds far ahead.' : 'With enough past samples to average out the measurement noise, a sum of sinusoids stays predictable far ahead.', chaos: 'A chaotic system is deterministic, but no linear model can follow it, and tiny errors grow exponentially.' })[s.sig];
    },
  };

  /* One simulated study on pure noise: n samples × p Gaussian features, alternating labels, 5 random folds.
     Selecting features by t-statistic only needs each feature's per-fold, per-class sums, so one pass over the data
     gives the top features for all the data and for every training set at once. Everything the "features selected"
     slider needs is kept, so moving that slider does no new simulation. */
  const LEAK_KMAX = 50;
  /* Millions of Gaussian draws per redraw are the bottleneck, so draw them from a fixed table of 65,536 standard-normal values:
     one 32-bit random number picks two entries. A scratch buffer is reused across studies to avoid allocating megabytes per draw. */
  let NTAB = null, leakBuf = new Float64Array(0);
  const normTable = () => { if (!NTAB) { const r = mulberry32(2024); NTAB = Float64Array.from({ length: 65536 }, () => randn(r)); } return NTAB; };
  function leakStudy(seed, n, p) {
    const r = mulberry32(seed), rf = mulberry32(seed + 99991), y = Int32Array.from({ length: n }, (_, i) => i % 2), fold = new Int32Array(n);
    range(n, i => [rf(), i]).sort((a, b) => a[0] - b[0]).forEach((q, pos) => { fold[q[1]] = pos % 5; });
    const cnt = new Float64Array(10); for (let i = 0; i < n; i++) cnt[fold[i] * 2 + y[i]]++;
    if (leakBuf.length < n * p) leakBuf = new Float64Array(n * p);
    const X = leakBuf, NT = normTable(); // column-major: feature j occupies X[j*n … j*n + n − 1]
    for (let k = 0; k < n * p; k += 2) { const u = (r() * 4294967296) >>> 0; X[k] = NT[u & 0xffff]; X[k + 1] = NT[u >>> 16]; }
    const S = new Float64Array(p * 10), Q = new Float64Array(p * 10);
    for (let j = 0; j < p; j++) for (let i = 0, o = j * n; i < n; i++) { const v = X[o + i], c = j * 10 + fold[i] * 2 + y[i]; S[c] += v; Q[c] += v * v; }
    /* Welch t-statistic of feature j, using every fold except `skip` (−1 = use all the data). */
    const tstat = (j, skip) => {
      let n0 = 0, n1 = 0, s0 = 0, s1 = 0, q0 = 0, q1 = 0;
      for (let f = 0; f < 5; f++) if (f !== skip) { const o = j * 10 + f * 2; n0 += cnt[f * 2]; n1 += cnt[f * 2 + 1]; s0 += S[o]; s1 += S[o + 1]; q0 += Q[o]; q1 += Q[o + 1]; }
      const m0 = s0 / n0, m1 = s1 / n1, v0 = Math.max(q0 - s0 * m0, 0) / Math.max(n0 - 1, 1), v1 = Math.max(q1 - s1 * m1, 0) / Math.max(n1 - 1, 1);
      return Math.abs(m1 - m0) / Math.sqrt(v0 / n0 + v1 / n1 + 1e-12);
    };
    /* Top features (descending t) for all the data (list 0) and for each training set (lists 1–5). */
    const Kc = Math.min(LEAK_KMAX, p), tops = range(6, k => {
      const vals = [], idx = [];
      for (let j = 0; j < p; j++) {
        const t = tstat(j, k - 1);
        if (vals.length === Kc && t <= vals[Kc - 1]) continue;
        let pos = vals.length; while (pos > 0 && vals[pos - 1] < t) pos--;
        vals.splice(pos, 0, t); idx.splice(pos, 0, j); if (vals.length > Kc) { vals.pop(); idx.pop(); }
      }
      return idx;
    });
    const cols = new Map(); tops.flat().forEach(j => { if (!cols.has(j)) cols.set(j, X.slice(j * n, j * n + n)); });
    return { n, y, fold, cnt, S, tops, cols };
  }
  /* Cross-validated accuracy of a nearest-class-mean classifier on the top K features, chosen on all the data (leaky) or on each training set (honest). */
  function leakCV(st, K, leaky) {
    let right = 0;
    for (let f = 0; f < 5; f++) {
      const feats = st.tops[leaky ? 0 : f + 1].slice(0, K), nc = [0, 1].map(c => range(5, g => (g === f ? 0 : st.cnt[g * 2 + c])).reduce((a, v) => a + v, 0));
      const cen = [0, 1].map(c => feats.map(j => { let sum = 0; for (let g = 0; g < 5; g++) if (g !== f) sum += st.S[j * 10 + g * 2 + c]; return sum / nc[c]; }));
      for (let i = 0; i < st.n; i++) {
        if (st.fold[i] !== f) continue;
        let d0 = 0, d1 = 0; feats.forEach((j, q) => { const v = st.cols.get(j)[i]; d0 += (v - cen[0][q]) ** 2; d1 += (v - cen[1][q]) ** 2; });
        if ((d1 < d0 ? 1 : 0) === st.y[i]) right++;
      }
    }
    return right / st.n;
  }
  TOOLS.leakage = {
    controls: [
      { k: 'n', type: 'range', label: 'Samples (subjects or trials)', min: 20, max: 200, step: 2, v: 40 },
      { k: 'p', type: 'range', label: 'Features measured', min: 1, max: 3.3, step: 0.05, v: 3, f: v => round(pow10(v), 0) },
      { k: 'ksel', type: 'range', label: 'Features selected (the K with the largest class difference)', min: 1, max: 50, step: 1, v: 10 },
      reseed,
    ],
    canvases: [{ id: 'h', label: 'Histogram of the 5-fold cross-validated accuracy in 15 repeated studies on pure noise (random labels): features selected using all the data, before splitting (orange), vs. inside each training fold (blue-green). Line = chance (50%)', h: 260 }],
    draw: (s, cv, T) => {
      const p = Math.round(pow10(s.p)), K = Math.min(s.ksel, p), runs = 15, key = [T.seed || 1, s.n, p].join('|');
      if (!T.leak || T.leak.key !== key) T.leak = { key, studies: range(runs, run => leakStudy((T.seed || 1) * 131 + run, s.n, p)) };
      const leaky = T.leak.studies.map(st => leakCV(st, K, true)), honest = T.leak.studies.map(st => leakCV(st, K, false));
      const bins = range(20, b => b * 0.05 + 0.025), hist = a => bins.map((_, b) => a.filter(v => Math.min(19, Math.floor(v * 20 + 1e-9)) === b).length);
      const hl = hist(leaky), hh = hist(honest);
      plot(cv.h, { xlim: [0, 1], ylim: [0, Math.max(...hl, ...hh) + 1], xlabel: 'cross-validated accuracy', ylabel: 'studies', series: [{ x: bins, y: hh, type: 'bars', w: 0.05, color: C.c2, alpha: 0.55 }, { x: bins, y: hl, type: 'bars', w: 0.05, alpha: 0.55 }], legend: [['selected inside folds (honest)', C.c2], ['selected on all data (leaky)', C.accent]], after: (c, X, Y) => vline(c, X, Y, 0.5, 0, 99, C.ink) });
      const gap = mean(leaky) - mean(honest);
      T.out.textContent = `The labels are random, so true accuracy is 50%. Selecting the ${K} best of ${p} features on all the data, then cross-validating: average ${pct(mean(leaky))}. Selecting inside each training fold: ${pct(mean(honest))}. ` +
        (K >= p ? 'Every feature is selected, so the selection step learns nothing from the test folds and both pipelines agree. ' : gap > 0.15 ? 'The leaky pipeline chose features that happen to separate the classes in these very samples, test folds included, so it is rewarded for fitting noise. ' : gap > 0.05 ? 'The leak is smaller here: with more samples or fewer features, chance correlations are weaker. ' : '') +
        'Any step that looks at the test data, including feature selection, normalization, or tuning, must happen inside the cross-validation loop.';
    },
  };
})();
