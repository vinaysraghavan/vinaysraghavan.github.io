/* Interactive DSP syllabus: plotting helpers, DSP helpers, and one tool per week.
   Plain JavaScript + <canvas>; no dependencies. */
(() => {
  'use strict';
  const TAU = 2 * Math.PI;

  /* ——— Theme colors (follow light/dark CSS variables) ——— */
  let C = {};
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const g = (v, d) => cs.getPropertyValue(v).trim() || d;
    C = {
      bg: g('--bg', '#f7f1e8'), soft: g('--bg-soft', '#efe6d8'), ink: g('--ink', '#2f2925'),
      muted: g('--ink-soft', '#6b5f55'), rule: g('--rule', '#ddd0bd'),
      accent: g('--accent', '#b5562f'), c2: g('--c2', '#2f7a87'), c3: g('--c3', '#7a62a8'),
    };
  }
  readColors();

  /* ——— Small utilities ——— */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const db = v => 20 * Math.log10(Math.max(v, 1e-10));
  const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const linspace = (a, b, n) => range(n, i => a + (b - a) * i / (n - 1));
  const round = (v, d = 2) => (+v.toFixed(d)).toString();
  function mulberry32(seed) {
    return () => {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* ——— Plotting ——— */
  function niceStep(span, count) {
    const raw = span / count, p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
  }
  function ticks(a, b, count) {
    const s = niceStep(b - a, count), out = [];
    for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + s * 1e-9; v += s) out.push(+v.toFixed(10));
    return out;
  }
  function fmt(v) {
    const a = Math.abs(v);
    if (a === 0) return '0';
    if (a >= 1e5 || a < 1e-3) return v.toExponential(0);
    return (+v.toFixed(a < 1 ? 3 : a < 10 ? 2 : 1)).toString();
  }
  function prep(cv) {
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth || 600, h = cv.clientHeight || 200;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }
  function seg(ctx, x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }

  function plot(cv, o) {
    const { ctx, w, h } = prep(cv);
    const m = { l: 46, r: 12, t: 12, b: o.xlabel ? 34 : 22 };
    const [x0, x1] = o.xlim, [y0, y1] = o.ylim;
    const X = x => m.l + (x - x0) / (x1 - x0) * (w - m.l - m.r);
    const Y = y => h - m.b - (y - y0) / (y1 - y0) * (h - m.t - m.b);
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.lineWidth = 1;
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const t of o.xticks || ticks(x0, x1, o.nx || 6)) {
      const px = X(t);
      ctx.strokeStyle = C.rule; seg(ctx, px, m.t, px, h - m.b);
      ctx.fillText(o.xfmt ? o.xfmt(t) : fmt(t), px, h - m.b + 5);
    }
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (const t of o.yticks || ticks(y0, y1, o.ny || 4)) {
      const py = Y(t);
      ctx.strokeStyle = C.rule; seg(ctx, m.l, py, w - m.r, py);
      ctx.fillText(fmt(t), m.l - 6, py);
    }
    if (y0 < 0 && y1 > 0) { ctx.strokeStyle = C.muted; ctx.globalAlpha = 0.6; seg(ctx, m.l, Y(0), w - m.r, Y(0)); ctx.globalAlpha = 1; }
    if (o.xlabel) { ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText(o.xlabel, w - m.r, h - 1); }
    if (o.ylabel) { ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(o.ylabel, m.l + 6, m.t + 2); }
    ctx.save();
    ctx.beginPath(); ctx.rect(m.l, m.t - 3, w - m.l - m.r, h - m.t - m.b + 6); ctx.clip();
    for (const s of o.series || []) drawSeries(ctx, s, X, Y, y0, y1);
    if (o.after) o.after(ctx, X, Y);
    ctx.restore();
    if (o.legend) legend(ctx, o.legend, w - m.r, m.t);
    return { ctx, X, Y, w, h, m };
  }
  function drawSeries(ctx, s, X, Y, y0, y1) {
    const col = s.color || C.accent, n = s.y.length;
    const xa = i => (s.x ? s.x[i] : i);
    const ya = i => { const v = s.y[i]; return Number.isFinite(v) ? clamp(v, y0 - (y1 - y0), y1 + (y1 - y0)) : y0 - (y1 - y0); };
    ctx.strokeStyle = col; ctx.fillStyle = col;
    ctx.lineWidth = s.width || 1.75; ctx.globalAlpha = s.alpha ?? 1;
    ctx.setLineDash(s.dash || []);
    if (s.type === 'stem' || s.type === 'dots') {
      const base = Y(s.base ?? 0);
      for (let i = 0; i < n; i++) {
        const px = X(xa(i)), py = Y(ya(i));
        if (s.type === 'stem') seg(ctx, px, base, px, py);
        ctx.beginPath(); ctx.arc(px, py, s.r || 2.6, 0, TAU); ctx.fill();
      }
    } else {
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const px = X(xa(i)), py = Y(ya(i));
        if (i === 0) ctx.moveTo(px, py);
        else { if (s.step) ctx.lineTo(px, Y(ya(i - 1))); ctx.lineTo(px, py); }
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.setLineDash([]);
  }
  function legend(ctx, items, right, top) {
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    items.forEach(([label, color, dash], i) => {
      const y = top + 8 + i * 15;
      ctx.fillStyle = C.muted; ctx.fillText(label, right - 26, y);
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash(dash || []);
      seg(ctx, right - 20, y, right - 4, y); ctx.setLineDash([]);
    });
  }

  /* Pole-zero diagram. Returns mapping helpers for dragging. */
  function pzPlot(cv, zeros, poles, R = 1.5) {
    const { ctx, w, h } = prep(cv);
    const s = Math.min(w, h) / 2 - 16, cx = w / 2, cy = h / 2;
    const P = (re, im) => [cx + re / R * s, cy - im / R * s];
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.strokeStyle = C.rule; ctx.lineWidth = 1;
    seg(ctx, cx - s, cy, cx + s, cy); seg(ctx, cx, cy - s, cx, cy + s);
    ctx.strokeStyle = C.muted; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.arc(cx, cy, s / R, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = C.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText('Re', cx + s - 14, cy - 3); ctx.fillText('Im', cx + 4, cy - s + 12);
    ctx.lineWidth = 2;
    for (const [re, im] of zeros) {
      const [x, y] = P(re, im); ctx.strokeStyle = C.c2;
      ctx.beginPath(); ctx.arc(x, y, 6, 0, TAU); ctx.stroke();
    }
    for (const [re, im] of poles) {
      const [x, y] = P(re, im); ctx.strokeStyle = C.accent;
      seg(ctx, x - 6, y - 6, x + 6, y + 6); seg(ctx, x - 6, y + 6, x + 6, y - 6);
    }
    return { P, inv: (px, py) => [(px - cx) / s * R, -(py - cy) / s * R] };
  }

  /* Warm colormap for spectrograms: near-black → terracotta → cream. */
  const CMAP = [[24, 20, 18], [92, 38, 24], [181, 86, 47], [232, 160, 100], [250, 240, 222]];
  function cmap(v) {
    v = clamp(v, 0, 1) * (CMAP.length - 1);
    const i = Math.min(Math.floor(v), CMAP.length - 2), f = v - i;
    return CMAP[i].map((c, k) => Math.round(c + (CMAP[i + 1][k] - c) * f));
  }

  /* ——— DSP helpers ——— */
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -TAU / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let j = 0; j < half; j++) {
          const a = i + j, b = a + half;
          const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }
  /* Magnitude spectrum of x (zero-padded to nfft, a power of 2); bins 0..nfft/2. */
  function magSpec(x, nfft) {
    const re = new Float64Array(nfft), im = new Float64Array(nfft);
    for (let i = 0; i < Math.min(x.length, nfft); i++) re[i] = x[i];
    fft(re, im);
    return range(nfft / 2 + 1, k => Math.hypot(re[k], im[k]));
  }
  function windowFn(type, N) {
    return range(N, n => {
      const r = N > 1 ? n / (N - 1) : 0;
      switch (type) {
        case 'hann': return 0.5 - 0.5 * Math.cos(TAU * r);
        case 'hamming': return 0.54 - 0.46 * Math.cos(TAU * r);
        case 'blackman': return 0.42 - 0.5 * Math.cos(TAU * r) + 0.08 * Math.cos(2 * TAU * r);
        default: return 1;
      }
    });
  }
  /* Frequency response of b/a at K points on [0, π]. */
  function freqz(b, a, K = 512) {
    const w = [], mag = [], ph = [];
    for (let k = 0; k < K; k++) {
      const om = Math.PI * k / (K - 1);
      let nr = 0, ni = 0, dr = 0, di = 0;
      b.forEach((c, i) => { nr += c * Math.cos(om * i); ni -= c * Math.sin(om * i); });
      a.forEach((c, i) => { dr += c * Math.cos(om * i); di -= c * Math.sin(om * i); });
      const den = dr * dr + di * di;
      const hr = (nr * dr + ni * di) / den, hi = (ni * dr - nr * di) / den;
      w.push(om); mag.push(Math.hypot(hr, hi)); ph.push(Math.atan2(hi, hr));
    }
    return { w, mag, ph };
  }
  function lfilter(b, a, x) {
    const y = new Float64Array(x.length);
    for (let n = 0; n < x.length; n++) {
      let acc = 0;
      for (let i = 0; i < b.length && i <= n; i++) acc += b[i] * x[n - i];
      for (let i = 1; i < a.length && i <= n; i++) acc -= a[i] * y[n - i];
      y[n] = acc / a[0];
    }
    return y;
  }
  /* Zero-phase filtering with reflection padding (like scipy.signal.filtfilt). */
  function filtfilt(b, a, x, pad) {
    const n = x.length; pad = Math.min(pad, n - 1);
    const ext = new Float64Array(n + 2 * pad);
    for (let i = 0; i < pad; i++) { ext[i] = 2 * x[0] - x[pad - i]; ext[n + pad + i] = 2 * x[n - 1] - x[n - 2 - i]; }
    ext.set(x, pad);
    let y = lfilter(b, a, ext).reverse();
    y = lfilter(b, a, y).reverse();
    return y.slice(pad, pad + n);
  }
  /* Second-order section from the Audio EQ Cookbook (R. Bristow-Johnson). */
  function biquad(type, f0, fs, Q, gainDb = 0) {
    const A = Math.pow(10, gainDb / 40), w0 = TAU * f0 / fs, c = Math.cos(w0), s = Math.sin(w0), al = s / (2 * Q);
    let b, a;
    switch (type) {
      case 'lowpass': b = [(1 - c) / 2, 1 - c, (1 - c) / 2]; a = [1 + al, -2 * c, 1 - al]; break;
      case 'highpass': b = [(1 + c) / 2, -(1 + c), (1 + c) / 2]; a = [1 + al, -2 * c, 1 - al]; break;
      case 'bandpass': b = [al, 0, -al]; a = [1 + al, -2 * c, 1 - al]; break;
      case 'notch': b = [1, -2 * c, 1]; a = [1 + al, -2 * c, 1 - al]; break;
      default: b = [1 + al * A, -2 * c, 1 - al * A]; a = [1 + al / A, -2 * c, 1 - al / A];
    }
    return { b: b.map(v => v / a[0]), a: a.map(v => v / a[0]) };
  }
  /* Roots of c0 z^2 + c1 z + c2. */
  function quadRoots([c0, c1, c2]) {
    const d = c1 * c1 - 4 * c0 * c2;
    if (d >= 0) return [[(-c1 + Math.sqrt(d)) / (2 * c0), 0], [(-c1 - Math.sqrt(d)) / (2 * c0), 0]];
    const re = -c1 / (2 * c0), im = Math.sqrt(-d) / (2 * c0);
    return [[re, im], [re, -im]];
  }

  /* ——— Audio ——— */
  let actx;
  function playSamples(samples, fs) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      const buf = actx.createBuffer(1, samples.length, fs), d = buf.getChannelData(0);
      const fade = Math.floor(fs * 0.01);
      for (let i = 0; i < samples.length; i++) {
        const g = Math.min(1, i / fade, (samples.length - 1 - i) / fade);
        d[i] = clamp(samples[i], -1, 1) * g;
      }
      const src = actx.createBufferSource(), gain = actx.createGain();
      gain.gain.value = 0.3; src.buffer = buf;
      src.connect(gain).connect(actx.destination); src.start();
    } catch (e) { /* audio unavailable */ }
  }

  /* ——— Tool framework ——— */
  const registry = new Map(); // week element → [tools]

  function makeTool(el, spec) {
    const state = {}, T = { el, state, cv: {}, spec };
    const controls = document.createElement('div');
    controls.className = 'controls';
    for (const c of spec.controls) {
      const wrap = document.createElement('label');
      wrap.className = 'ctl ctl-' + c.type;
      if (c.type === 'range') {
        state[c.k] = c.v;
        const out = document.createElement('output');
        const inp = Object.assign(document.createElement('input'), { type: 'range', min: c.min, max: c.max, step: c.step, value: c.v });
        const show = () => { out.textContent = c.f ? c.f(state[c.k], state) : state[c.k]; };
        inp.addEventListener('input', () => { state[c.k] = +inp.value; show(); T.draw(); });
        wrap.append(Object.assign(document.createElement('span'), { textContent: c.label }), inp, out);
        T['show_' + c.k] = show; T['inp_' + c.k] = inp; show();
      } else if (c.type === 'select') {
        state[c.k] = c.v;
        const sel = document.createElement('select');
        for (const [val, text] of c.opts) sel.append(new Option(text, val, false, String(val) === String(c.v)));
        sel.addEventListener('change', () => { state[c.k] = isNaN(+sel.value) ? sel.value : +sel.value; T.draw(); });
        wrap.append(Object.assign(document.createElement('span'), { textContent: c.label }), sel);
        T['inp_' + c.k] = sel;
      } else if (c.type === 'check') {
        state[c.k] = c.v;
        const inp = Object.assign(document.createElement('input'), { type: 'checkbox', checked: c.v });
        inp.addEventListener('change', () => { state[c.k] = inp.checked; if (c.change) c.change(T); T.draw(); });
        wrap.append(inp, Object.assign(document.createElement('span'), { textContent: c.label }));
        T['inp_' + c.k] = inp;
      } else if (c.type === 'button') {
        const btn = Object.assign(document.createElement('button'), { type: 'button', textContent: c.label });
        btn.addEventListener('click', () => c.click(T));
        wrap.className = 'ctl ctl-button';
        wrap.append(btn);
      }
      controls.append(wrap);
    }
    const plots = document.createElement('div');
    plots.className = 'plots';
    for (const p of spec.canvases) {
      const fig = document.createElement('figure');
      fig.className = 'plot' + (p.half ? ' half' : '') + (p.square ? ' square' : '');
      const cv = document.createElement('canvas');
      cv.style.height = (p.h || 200) + 'px';
      cv.setAttribute('role', 'img');
      cv.setAttribute('aria-label', p.label);
      const cap = Object.assign(document.createElement('figcaption'), { textContent: p.label });
      fig.append(cv, cap);
      plots.append(fig);
      T.cv[p.id] = cv;
    }
    const out = document.createElement('p');
    out.className = 'readout';
    out.setAttribute('aria-live', 'polite');
    T.out = out;
    el.append(controls, plots, out);
    T.set = (k, v) => { state[k] = v; const i = T['inp_' + k]; if (i) { if (i.type === 'checkbox') i.checked = v; else i.value = v; } if (T['show_' + k]) T['show_' + k](); };
    T.visible = () => el.offsetParent !== null;
    T.draw = () => { if (T.visible()) spec.draw(state, T.cv, T); };
    if (spec.init) spec.init(T);
    /* Redraw whenever a canvas changes size (fonts loading, layout shifts, rotation). */
    if (window.ResizeObserver) {
      let pending = false;
      const ro = new ResizeObserver(() => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => { pending = false; T.draw(); });
      });
      Object.values(T.cv).forEach(cv => ro.observe(cv));
    }
    const week = el.closest('.week');
    if (!registry.has(week)) registry.set(week, []);
    registry.get(week).push(T);
    return T;
  }

  /* Simple animation loop shared by tools. */
  function animate(T, key, step) {
    let last = performance.now();
    const loop = now => {
      if (!T.state[key] || !T.visible()) { T.raf = null; return; }
      step((now - last) / 1000); last = now;
      T.draw();
      T.raf = requestAnimationFrame(loop);
    };
    if (!T.raf) T.raf = requestAnimationFrame(loop);
  }

  /* ——— The tools ——— */
  const TOOLS = {};

  /* Week 1: sinusoids and phasors */
  TOOLS.sinusoid = {
    controls: [
      { k: 'A', type: 'range', label: 'Amplitude A', min: 0.1, max: 2, step: 0.05, v: 1 },
      { k: 'f', type: 'range', label: 'Frequency f', min: 0.25, max: 4, step: 0.25, v: 1, f: v => v + ' Hz' },
      { k: 'phi', type: 'range', label: 'Phase φ', min: -180, max: 180, step: 15, v: 0, f: v => v + '°' },
      { k: 'anim', type: 'check', label: 'Animate', v: false, change: T => animate(T, 'anim', dt => { T.t = (T.t + dt * 0.4) % 2; }) },
      { type: 'button', label: '▶ Hear it (f × 110 Hz)', click: T => {
        const fs = 44100, f = T.state.f * 110, A = T.state.A / 2;
        playSamples(range(fs, i => A * Math.cos(TAU * f * i / fs + T.state.phi * Math.PI / 180)), fs);
      } },
    ],
    canvases: [
      { id: 'ph', label: 'Phasor: A·e^{j(2πft+φ)} in the complex plane', half: true, square: true, h: 220 },
      { id: 'wave', label: 'x(t) = A cos(2πft + φ): the real part of the phasor', half: true, h: 220 },
    ],
    init: T => { T.t = 0; },
    draw: (s, cv, T) => {
      const phi = s.phi * Math.PI / 180, t0 = T.t, ang = TAU * s.f * t0 + phi;
      const pz = pzPlot(cv.ph, [], [], 2.2);
      const ctx = cv.ph.getContext('2d');
      const [ox, oy] = pz.P(0, 0), [px, py] = pz.P(s.A * Math.cos(ang), s.A * Math.sin(ang)), [rx] = pz.P(s.A * Math.cos(ang), 0);
      ctx.strokeStyle = C.rule; ctx.lineWidth = 1;
      const [, ry] = pz.P(0, s.A); ctx.beginPath(); ctx.arc(ox, oy, ry > oy ? ry - oy : oy - ry, 0, TAU); ctx.stroke();
      ctx.strokeStyle = C.accent; ctx.lineWidth = 2.5; seg(ctx, ox, oy, px, py);
      ctx.fillStyle = C.accent; ctx.beginPath(); ctx.arc(px, py, 4, 0, TAU); ctx.fill();
      ctx.strokeStyle = C.c2; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.5; seg(ctx, px, py, rx, oy); ctx.setLineDash([]);
      ctx.fillStyle = C.c2; ctx.beginPath(); ctx.arc(rx, oy, 4, 0, TAU); ctx.fill();
      const tt = linspace(0, 2, 400);
      plot(cv.wave, {
        xlim: [0, 2], ylim: [-2.2, 2.2], xlabel: 'time (s)',
        series: [{ x: tt, y: tt.map(t => s.A * Math.cos(TAU * s.f * t + phi)) }],
        after: (c, X, Y) => {
          c.strokeStyle = C.c2; c.setLineDash([3, 3]); c.lineWidth = 1; seg(c, X(t0), Y(-2.2), X(t0), Y(2.2)); c.setLineDash([]);
          c.fillStyle = C.c2; c.beginPath(); c.arc(X(t0), Y(s.A * Math.cos(ang)), 4, 0, TAU); c.fill();
        },
      });
      const sign = s.phi < 0 ? '−' : '+';
      T.out.textContent = `x(t) = ${s.A} cos(2π·${s.f}·t ${sign} ${Math.abs(s.phi)}°) · period T = 1/f = ${round(1 / s.f, 3)} s · angular frequency ω = 2πf = ${round(TAU * s.f)} rad/s`;
    },
  };

  /* Week 2: sampling and aliasing */
  function aliasOf(f0, fs) { return Math.abs(f0 - fs * Math.round(f0 / fs)); }
  TOOLS.aliasing = {
    controls: [
      { k: 'f0', type: 'range', label: 'Signal frequency f₀', min: 0.5, max: 30, step: 0.5, v: 3, f: v => v + ' Hz' },
      { k: 'fs', type: 'range', label: 'Sample rate fₛ', min: 2, max: 40, step: 1, v: 10, f: v => v + ' Hz' },
    ],
    canvases: [
      { id: 'time', label: 'Continuous signal (thin), its samples (dots), and what the samples reconstruct to (dashed)', h: 210 },
      { id: 'freq', label: 'Spectrum: the true frequency, its images every fₛ, and the band below Nyquist (shaded)', h: 150 },
    ],
    draw: (s, cv, T) => {
      const fa = aliasOf(s.f0, s.fs), tt = linspace(0, 1, 800);
      const n = Math.floor(s.fs) + 1, ts = range(n, i => i / s.fs);
      plot(cv.time, {
        xlim: [0, 1], ylim: [-1.3, 1.75], xlabel: 'time (s)',
        series: [
          { x: tt, y: tt.map(t => Math.cos(TAU * s.f0 * t)), color: C.muted, width: 1 },
          { x: tt, y: tt.map(t => Math.cos(TAU * fa * t)), color: C.c2, dash: [5, 4], width: 2 },
          { x: ts, y: ts.map(t => Math.cos(TAU * s.f0 * t)), type: 'stem', r: 3.5 },
        ],
        legend: [['true signal', C.muted], ['reconstruction', C.c2, [5, 4]]],
      });
      const fmax = 50, img = [];
      for (let k = -4; k <= 4; k++) for (const sgn of [1, -1]) {
        const v = sgn * s.f0 + k * s.fs;
        if (v >= 0 && v <= fmax && Math.abs(v - s.f0) > 1e-9) img.push(v);
      }
      plot(cv.freq, {
        xlim: [0, fmax], ylim: [0, 1.25], xlabel: 'frequency (Hz)', yticks: [],
        after: (c, X, Y) => {
          c.fillStyle = C.soft; c.fillRect(X(0), Y(1.25), X(s.fs / 2) - X(0), Y(0) - Y(1.25));
          c.strokeStyle = C.muted; c.setLineDash([4, 3]); c.lineWidth = 1; seg(c, X(s.fs / 2), Y(0), X(s.fs / 2), Y(1.25)); c.setLineDash([]);
          c.fillStyle = C.muted; c.font = '11px system-ui, sans-serif'; c.textAlign = 'left'; c.fillText('Nyquist fₛ/2', X(s.fs / 2) + 4, Y(1.15));
          drawSeries(c, { x: img, y: img.map(() => 0.55), type: 'stem', color: C.muted, width: 1.5 }, X, Y, 0, 1.25);
          drawSeries(c, { x: [fa], y: [0.85], type: 'stem', color: C.c2, width: 2.5, r: 4 }, X, Y, 0, 1.25);
          drawSeries(c, { x: [s.f0], y: [1], type: 'stem', width: 2.5, r: 4 }, X, Y, 0, 1.25);
        },
      });
      T.out.textContent = s.f0 < s.fs / 2
        ? `Nyquist frequency = fₛ/2 = ${s.fs / 2} Hz. ${s.f0} Hz is below it, so the samples capture the signal faithfully.`
        : s.f0 === s.fs / 2
          ? `${s.f0} Hz sits exactly at Nyquist (${s.fs / 2} Hz): the samples can't pin down its phase, so it's ambiguous.`
          : `Aliasing! ${s.f0} Hz is above Nyquist (${s.fs / 2} Hz), so its samples are identical to those of a ${round(fa)} Hz signal.`;
    },
  };

  /* Week 3: quantization */
  function quantize(x, bits, dither, rnd) {
    const L = Math.pow(2, bits), D = 2 / L;
    return x.map(v => {
      const u = dither ? v + (rnd() - rnd()) * D : v;
      return clamp(D * (Math.floor(u / D) + 0.5), -1 + D / 2, 1 - D / 2);
    });
  }
  TOOLS.quantization = {
    controls: [
      { k: 'bits', type: 'range', label: 'Bit depth N', min: 1, max: 12, step: 1, v: 3, f: v => `${v} bit${v > 1 ? 's' : ''} (${Math.pow(2, v)} levels)` },
      { k: 'amp', type: 'range', label: 'Signal amplitude', min: 0.05, max: 1, step: 0.05, v: 0.9, f: v => `${v} of full scale` },
      { k: 'dither', type: 'check', label: 'Add dither', v: false },
      { type: 'button', label: '▶ Hear quantized tone', click: T => {
        const fs = 44100, r = mulberry32(7);
        playSamples(quantize(range(fs, i => T.state.amp * Math.sin(TAU * 440 * i / fs)), T.state.bits, T.state.dither, r), fs);
      } },
      { type: 'button', label: '▶ Hear original', click: T => {
        const fs = 44100; playSamples(range(fs, i => T.state.amp * Math.sin(TAU * 440 * i / fs)), fs);
      } },
    ],
    canvases: [
      { id: 'sig', label: 'Original (thin) and quantized (stepped) signal', h: 200 },
      { id: 'err', label: 'Quantization error = quantized − original (dashed lines at ±Δ/2)', h: 130 },
    ],
    draw: (s, cv, T) => {
      const r = mulberry32(3), tt = linspace(0, 1, 600), x = tt.map(t => s.amp * Math.sin(TAU * 2 * t));
      const q = quantize(x, s.bits, s.dither, r), D = 2 / Math.pow(2, s.bits);
      plot(cv.sig, {
        xlim: [0, 1], ylim: [-1.1, 1.1],
        series: [{ x: tt, y: x, color: C.muted, width: 1 }, { x: tt, y: q, step: true }],
      });
      const e = q.map((v, i) => v - x[i]), lim = D * (s.dither ? 1.6 : 0.8);
      plot(cv.err, {
        xlim: [0, 1], ylim: [-lim, lim], xlabel: 'time',
        series: [{ x: tt, y: e, color: C.c2, width: 1.25 }],
        after: (c, X, Y) => { c.strokeStyle = C.muted; c.setLineDash([4, 3]); c.lineWidth = 1; seg(c, X(0), Y(D / 2), X(1), Y(D / 2)); seg(c, X(0), Y(-D / 2), X(1), Y(-D / 2)); c.setLineDash([]); },
      });
      const r2 = mulberry32(11), xx = range(8192, i => s.amp * Math.sin(TAU * 0.01237 * i));
      const qq = quantize(xx, s.bits, s.dither, r2);
      let ps = 0, pe = 0; xx.forEach((v, i) => { ps += v * v; pe += (qq[i] - v) ** 2; });
      const snr = 10 * Math.log10(ps / pe), theory = 6.02 * s.bits + 1.76 + 20 * Math.log10(s.amp);
      T.out.textContent = `Step size Δ = 2/2^N = ${round(D, 4)} · measured SNR = ${round(snr, 1)} dB · rule of thumb 6.02N + 1.76 dB (adjusted for amplitude) = ${round(theory, 1)} dB`;
    },
  };

  /* Week 4: convolution */
  const SIGS = {
    pulse: range(5, () => 1),
    ramp: range(6, i => (i + 1) / 6),
    impulses: [1, 0, 0, 0, 0, 0, 0.6],
    long: range(14, () => 1),
    delta: [1],
  };
  const IRS = {
    avg: [0.25, 0.25, 0.25, 0.25],
    decay: range(10, i => Math.pow(0.7, i)),
    diff: [1, -1],
    echo: [1, 0, 0, 0, 0.5],
  };
  function convolve(x, h) {
    const y = new Array(x.length + h.length - 1).fill(0);
    x.forEach((xv, i) => h.forEach((hv, j) => { y[i + j] += xv * hv; }));
    return y;
  }
  TOOLS.convolution = {
    controls: [
      { k: 'x', type: 'select', label: 'Input x[n]', v: 'pulse', opts: [['pulse', 'Rectangular pulse'], ['ramp', 'Ramp'], ['impulses', 'Two impulses'], ['long', 'Long pulse'], ['delta', 'Single impulse δ[n]']] },
      { k: 'h', type: 'select', label: 'Impulse response h[n]', v: 'avg', opts: [['avg', '4-point moving average'], ['decay', 'Decaying exponential'], ['diff', 'Difference [1, −1]'], ['echo', 'Echo']] },
      { k: 'n', type: 'range', label: 'Output index n', min: -3, max: 24, step: 1, v: 2 },
      { k: 'anim', type: 'check', label: 'Step automatically', v: false, change: T => {
        let acc = 0;
        animate(T, 'anim', dt => { acc += dt; if (acc > 0.6) { acc = 0; T.set('n', T.state.n >= 24 ? -3 : T.state.n + 1); } });
      } },
    ],
    canvases: [
      { id: 'over', label: 'x[k] (teal) and the flipped, shifted impulse response h[n − k] (terracotta)', h: 180 },
      { id: 'out', label: 'Output y[n] = Σₖ x[k]·h[n − k]; the current sample is enlarged', h: 170 },
    ],
    draw: (s, cv, T) => {
      const x = SIGS[s.x], h = IRS[s.h], y = convolve(x, h), ks = range(32, i => i - 5);
      const xv = k => (k >= 0 && k < x.length ? x[k] : 0), hv = k => (k >= 0 && k < h.length ? h[k] : 0);
      const lim = Math.max(1.2, ...y.map(Math.abs)) * 1.1;
      plot(cv.over, {
        xlim: [-5.5, 26.5], ylim: [-1.2, 1.2], xlabel: 'k',
        series: [
          { x: ks, y: ks.map(xv), type: 'stem', color: C.c2 },
          { x: ks, y: ks.map(k => hv(s.n - k)), type: 'stem', alpha: 0.9, r: 2 },
        ],
      });
      const ns = range(32, i => i - 5), yv = n => (n >= 0 && n < y.length ? y[n] : 0);
      plot(cv.out, {
        xlim: [-5.5, 26.5], ylim: [-lim / 1.6, lim], xlabel: 'n',
        series: [
          { x: ns.filter(n => n > s.n), y: ns.filter(n => n > s.n).map(yv), type: 'stem', color: C.muted, alpha: 0.3 },
          { x: ns.filter(n => n < s.n), y: ns.filter(n => n < s.n).map(yv), type: 'stem', color: C.ink },
          { x: [s.n], y: [yv(s.n)], type: 'stem', r: 5, width: 2.5 },
        ],
      });
      const terms = ks.filter(k => xv(k) * hv(s.n - k) !== 0).map(k => `${round(xv(k))}·${round(hv(s.n - k))}`);
      T.out.textContent = `y[${s.n}] = ${terms.length ? terms.slice(0, 8).join(' + ') + (terms.length > 8 ? ' + …' : '') : '0 (no overlap)'} = ${round(yv(s.n), 3)} · output length = ${x.length} + ${h.length} − 1 = ${y.length}`;
    },
  };

  /* Week 5: poles and zeros */
  TOOLS.polezero = {
    controls: [
      { k: 'usePole', type: 'check', label: 'Pole pair', v: true },
      { k: 'useZero', type: 'check', label: 'Zero pair', v: true },
      { type: 'button', label: 'Resonator', click: T => { Object.assign(T.pz, { pr: 0.95, pt: Math.PI / 4 }); T.set('usePole', true); T.set('useZero', false); T.draw(); } },
      { type: 'button', label: 'Notch', click: T => { Object.assign(T.pz, { pr: 0.9, pt: Math.PI / 3, zr: 1, zt: Math.PI / 3 }); T.set('usePole', true); T.set('useZero', true); T.draw(); } },
      { type: 'button', label: 'Lowpass', click: T => { Object.assign(T.pz, { pr: 0.8, pt: 0.15, zr: 1, zt: Math.PI }); T.set('usePole', true); T.set('useZero', true); T.draw(); } },
      { type: 'button', label: 'Unstable', click: T => { Object.assign(T.pz, { pr: 1.04, pt: Math.PI / 6 }); T.set('usePole', true); T.draw(); } },
    ],
    canvases: [
      { id: 'pz', label: 'z-plane: drag the poles (×) and zeros (○). Dashed circle = unit circle', half: true, square: true, h: 260 },
      { id: 'mag', label: 'Magnitude response |H(e^{jω})| (dB, normalized)', half: true, h: 260 },
      { id: 'imp', label: 'Impulse response h[n]', h: 150 },
    ],
    init: T => {
      T.pz = { pr: 0.9, pt: Math.PI / 4, zr: 1, zt: (3 * Math.PI) / 4 };
      const cv = T.cv.pz;
      cv.style.touchAction = 'none'; cv.style.cursor = 'grab';
      const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      cv.addEventListener('pointerdown', e => {
        if (!T.map) return;
        const [mx, my] = pos(e), z = T.pz, cand = [];
        if (T.state.usePole) cand.push(['p', z.pr, z.pt], ['p', z.pr, -z.pt]);
        if (T.state.useZero) cand.push(['z', z.zr, z.zt], ['z', z.zr, -z.zt]);
        let best = null, bd = 18;
        for (const [kind, r, t] of cand) {
          const [px, py] = T.map.P(r * Math.cos(t), r * Math.sin(t)), d = Math.hypot(px - mx, py - my);
          if (d < bd) { bd = d; best = kind; }
        }
        if (best) { T.drag = best; cv.setPointerCapture(e.pointerId); cv.style.cursor = 'grabbing'; }
      });
      cv.addEventListener('pointermove', e => {
        if (!T.drag) return;
        const [re, im] = T.map.inv(...pos(e)), r = Math.min(Math.hypot(re, im), 1.4), t = Math.abs(Math.atan2(im, re));
        if (T.drag === 'p') { T.pz.pr = r; T.pz.pt = t; } else { T.pz.zr = r; T.pz.zt = t; }
        T.draw();
      });
      const end = () => { T.drag = null; cv.style.cursor = 'grab'; };
      cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    },
    draw: (s, cv, T) => {
      const z = T.pz;
      const b = s.useZero ? [1, -2 * z.zr * Math.cos(z.zt), z.zr * z.zr] : [1];
      const a = s.usePole ? [1, -2 * z.pr * Math.cos(z.pt), z.pr * z.pr] : [1];
      const zeros = s.useZero ? [[z.zr * Math.cos(z.zt), z.zr * Math.sin(z.zt)], [z.zr * Math.cos(z.zt), -z.zr * Math.sin(z.zt)]] : [];
      const poles = s.usePole ? [[z.pr * Math.cos(z.pt), z.pr * Math.sin(z.pt)], [z.pr * Math.cos(z.pt), -z.pr * Math.sin(z.pt)]] : [];
      T.map = pzPlot(cv.pz, zeros, poles, 1.5);
      const H = freqz(b, a, 400), mx = Math.max(...H.mag), mdb = H.mag.map(v => db(v / mx));
      plot(cv.mag, {
        xlim: [0, 1], ylim: [-50, 5], xlabel: 'ω / π', ylabel: 'dB',
        series: [{ x: H.w.map(w => w / Math.PI), y: mdb }],
      });
      let x = new Float64Array(50); x[0] = 1;
      const hn = Array.from(lfilter(b, a, x)), lim = Math.max(1, ...hn.map(Math.abs)) * 1.1;
      plot(cv.imp, { xlim: [-1, 50], ylim: [-lim, lim], xlabel: 'n', series: [{ y: hn, type: 'stem', color: C.c2, r: 2 }] });
      const parts = [];
      if (s.usePole) parts.push(`poles at r = ${round(z.pr)}, θ = ±${round(z.pt / Math.PI)}π → ${z.pr < 1 ? 'stable (inside the unit circle)' : z.pr === 1 ? 'marginally stable' : 'UNSTABLE: h[n] grows without bound'}`);
      if (s.useZero) parts.push(`zeros at r = ${round(z.zr)}, θ = ±${round(z.zt / Math.PI)}π`);
      T.out.textContent = parts.join(' · ') || 'No poles or zeros: H(z) = 1 passes everything unchanged.';
    },
  };

  /* Week 6: Fourier series */
  const FS = {
    square: { target: t => (Math.sin(TAU * t) >= 0 ? 1 : -1), b: k => (k % 2 ? 4 / (Math.PI * k) : 0) },
    sawtooth: { target: t => 2 * (((t + 0.5) % 1 + 1) % 1 - 0.5), b: k => (2 / Math.PI) * (k % 2 ? 1 : -1) / k },
    triangle: { target: t => (2 / Math.PI) * Math.asin(Math.sin(TAU * t)), b: k => (k % 2 ? (8 / (Math.PI * Math.PI)) * ((k - 1) / 2 % 2 ? -1 : 1) / (k * k) : 0) },
  };
  function partialSum(w, N, t) { let v = 0; for (let k = 1; k <= N; k++) v += FS[w].b(k) * Math.sin(TAU * k * t); return v; }
  TOOLS.fourier = {
    controls: [
      { k: 'w', type: 'select', label: 'Target waveform', v: 'square', opts: [['square', 'Square'], ['sawtooth', 'Sawtooth'], ['triangle', 'Triangle']] },
      { k: 'N', type: 'range', label: 'Harmonics used', min: 1, max: 60, step: 1, v: 5 },
      { type: 'button', label: '▶ Hear it (220 Hz)', click: T => {
        const fs = 44100, f = 220, N = Math.min(T.state.N, Math.floor(fs / 2 / f));
        const y = range(fs, i => partialSum(T.state.w, N, f * i / fs)), m = Math.max(...y.map(Math.abs));
        playSamples(y.map(v => 0.6 * v / m), fs);
      } },
    ],
    canvases: [
      { id: 'sum', label: 'Target waveform (thin) and the sum of the first N harmonics', h: 210 },
      { id: 'coef', label: 'Harmonic amplitudes |bₖ|', h: 140 },
    ],
    draw: (s, cv, T) => {
      const tt = linspace(0, 2, 1200), y = tt.map(t => partialSum(s.w, s.N, t)), tgt = tt.map(FS[s.w].target);
      plot(cv.sum, {
        xlim: [0, 2], ylim: [-1.5, 1.5], xlabel: 'time (periods)',
        series: [{ x: tt, y: tgt, color: C.muted, width: 1 }, { x: tt, y }],
      });
      const ks = range(s.N, i => i + 1);
      plot(cv.coef, {
        xlim: [0, Math.max(10, s.N + 1)], ylim: [0, 1.4], xlabel: 'harmonic k',
        series: [{ x: ks, y: ks.map(k => Math.abs(FS[s.w].b(k))), type: 'stem', color: C.c2, r: 2.2 }],
      });
      const peak = Math.max(...y), rms = Math.sqrt(y.reduce((a, v, i) => a + (v - tgt[i]) ** 2, 0) / y.length);
      T.out.textContent = `Peak of the partial sum = ${round(peak, 3)} (target peak = 1) · RMS error = ${round(rms, 3)}` +
        (s.w === 'triangle' ? '' : ' · Notice the overshoot near each jump stays ≈ 9% of the jump size no matter how large N gets.');
    },
  };

  /* Week 7: DFT */
  TOOLS.dft = {
    controls: [
      { k: 'N', type: 'select', label: 'DFT length N', v: 32, opts: [[16, '16'], [32, '32'], [64, '64']] },
      { k: 'f1', type: 'range', label: 'Tone 1 frequency', min: 0, max: 16, step: 0.1, v: 4, f: v => `${round(v, 1)} cycles / window` },
      { k: 'a2', type: 'range', label: 'Tone 2 amplitude', min: 0, max: 1, step: 0.05, v: 0 },
      { k: 'f2', type: 'range', label: 'Tone 2 frequency', min: 0, max: 16, step: 0.1, v: 9, f: v => `${round(v, 1)} cycles / window` },
      { k: 'pad', type: 'check', label: 'Show zero-padded spectrum (DTFT)', v: true },
    ],
    canvases: [
      { id: 'x', label: 'x[n], N samples', h: 170 },
      { id: 'X', label: '|X[k]|: DFT bins (dots) and the underlying DTFT (line)', h: 190 },
    ],
    draw: (s, cv, T) => {
      const N = s.N, sig = t => Math.cos(TAU * s.f1 * t / N) + s.a2 * Math.cos(TAU * s.f2 * t / N);
      const x = range(N, sig), tt = linspace(0, N - 1, 400);
      plot(cv.x, {
        xlim: [-0.5, N - 0.5], ylim: [-2.2, 2.2], xlabel: 'n',
        series: [{ x: tt, y: tt.map(sig), color: C.muted, width: 1 }, { y: x, type: 'stem', color: C.c2, r: 2.4 }],
      });
      const X = magSpec(x, N), Z = magSpec(x, 2048), mx = Math.max(...Z, ...X) * 1.15 || 1;
      const series = [];
      if (s.pad) series.push({ x: Z.map((_, j) => j * N / 2048), y: Z, color: C.muted, width: 1.25 });
      series.push({ y: X, type: 'stem', r: 3 });
      plot(cv.X, { xlim: [-0.5, N / 2 + 0.5], ylim: [0, mx], xlabel: 'bin k (cycles per window)', series });
      const onBin = Math.abs(s.f1 - Math.round(s.f1)) < 1e-6;
      T.out.textContent = (onBin
        ? `Tone 1 completes exactly ${round(s.f1, 1)} cycles in the window, so it lands on bin ${Math.round(s.f1)} and its energy stays in one bin.`
        : `Tone 1 completes ${round(s.f1, 1)} cycles, between bins ${Math.floor(s.f1)} and ${Math.ceil(s.f1)}, so its energy leaks into neighboring bins.`) +
        ` Bin spacing = fₛ/N.` + (s.f1 > N / 2 ? ` Above N/2 = ${N / 2}: this tone is aliased!` : '');
    },
  };

  /* Week 8: windows */
  const WIN_OPTS = [['rect', 'Rectangular'], ['hann', 'Hann'], ['hamming', 'Hamming'], ['blackman', 'Blackman']];
  TOOLS.windows = {
    controls: [
      { k: 'win', type: 'select', label: 'Window', v: 'rect', opts: WIN_OPTS },
      { k: 'N', type: 'range', label: 'Window length N', min: 32, max: 256, step: 32, v: 64 },
    ],
    canvases: [
      { id: 'w', label: 'Window w[n]', half: true, h: 170 },
      { id: 'W', label: 'Window spectrum (dB): mainlobe vs. sidelobes', half: true, h: 170 },
      { id: 'two', label: 'A strong tone (10.3 bins) and a weak tone 40 dB quieter (16 bins, dashed) seen through this window', h: 190 },
    ],
    draw: (s, cv, T) => {
      const w = windowFn(s.win, s.N), sum = w.reduce((a, v) => a + v, 0);
      plot(cv.w, { xlim: [0, s.N - 1], ylim: [0, 1.1], xlabel: 'n', series: [{ y: w, color: C.c2 }] });
      const nfft = 8192, Wm = magSpec(w, nfft), Wdb = Wm.map(v => db(v / sum)), bins = Wm.map((_, j) => j * s.N / nfft);
      plot(cv.W, { xlim: [0, 12], ylim: [-100, 5], xlabel: 'bins', series: [{ x: bins, y: Wdb }] });
      let j = 1; while (j < Wdb.length - 1 && !(Wdb[j] < Wdb[j - 1] && Wdb[j] <= Wdb[j + 1])) j++;
      const nullBin = bins[j], psl = Math.max(...Wdb.slice(j));
      const x = range(s.N, n => (Math.cos(TAU * 10.3 * n / s.N) + 0.01 * Math.cos(TAU * 16 * n / s.N)) * w[n]);
      const Xm = magSpec(x, nfft), Xdb = Xm.map(v => db(2 * v / sum));
      plot(cv.two, {
        xlim: [0, s.N / 2], ylim: [-110, 5], xlabel: 'bins', ylabel: 'dB',
        series: [{ x: bins, y: Xdb }],
        after: (c, X, Y) => { c.strokeStyle = C.c2; c.setLineDash([4, 3]); c.lineWidth = 1.5; seg(c, X(16), Y(-110), X(16), Y(5)); c.setLineDash([]); },
      });
      T.out.textContent = `Mainlobe half-width ≈ ${round(nullBin, 2)} bins · highest sidelobe ≈ ${round(psl, 1)} dB. ` +
        (psl > -40 ? 'The sidelobes are above −40 dB, so the weak tone is buried in leakage.' : 'The sidelobes are below −40 dB, so the weak tone stands out.');
    },
  };

  /* Week 9: FIR design */
  function firLowpass(fc, fs, taps, win) {
    const M = (taps - 1) / 2, w = windowFn(win, taps), f = fc / fs;
    const h = range(taps, n => { const k = n - M; return (k === 0 ? 2 * f : Math.sin(TAU * f * k) / (Math.PI * k)) * w[n]; });
    const s = h.reduce((a, v) => a + v, 0);
    return h.map(v => v / s);
  }
  TOOLS.fir = {
    controls: [
      { k: 'fc', type: 'range', label: 'Cutoff frequency', min: 20, max: 450, step: 5, v: 100, f: v => v + ' Hz' },
      { k: 'taps', type: 'range', label: 'Number of taps', min: 5, max: 151, step: 2, v: 31 },
      { k: 'win', type: 'select', label: 'Window', v: 'hamming', opts: WIN_OPTS },
    ],
    canvases: [
      { id: 'h', label: 'Impulse response h[n]: a windowed sinc', h: 170 },
      { id: 'H', label: 'Magnitude response (dB), sampling rate 1000 Hz; dashed = ideal brick wall', h: 200 },
    ],
    draw: (s, cv, T) => {
      const fs = 1000, h = firLowpass(s.fc, fs, s.taps, s.win), lim = Math.max(...h) * 1.2;
      plot(cv.h, { xlim: [-1, s.taps], ylim: [-lim * 0.4, lim], xlabel: 'n', series: [{ y: h, type: 'stem', color: C.c2, r: s.taps > 80 ? 1.6 : 2.4 }] });
      const H = freqz(h, [1], 1024), f = H.w.map(w => (w / Math.PI) * fs / 2), Hdb = H.mag.map(db);
      plot(cv.H, {
        xlim: [0, fs / 2], ylim: [-100, 5], xlabel: 'frequency (Hz)', ylabel: 'dB',
        series: [
          { x: [0, s.fc, s.fc, fs / 2], y: [0, 0, -200, -200], color: C.muted, dash: [4, 3], width: 1.25 },
          { x: f, y: Hdb },
        ],
      });
      const i3 = Hdb.findIndex(v => v < -3), i40 = Hdb.findIndex(v => v < -40);
      const att = Math.max(...Hdb.filter((_, i) => f[i] > s.fc * 1.5 + 25));
      T.out.textContent = `−3 dB at ${i3 >= 0 ? round(f[i3], 0) : '—'} Hz · ` +
        (i40 >= 0 ? `reaches −40 dB at ${round(f[i40], 0)} Hz (transition ≈ ${round(f[i40] - f[Math.max(i3, 0)], 0)} Hz)` : 'never reaches −40 dB') +
        ` · worst stopband level ≈ ${Number.isFinite(att) ? round(att, 0) + ' dB' : '—'} · delay = (taps − 1)/2 = ${(s.taps - 1) / 2} samples = ${(s.taps - 1) / 2} ms`;
    },
  };

  /* Week 10: IIR biquads */
  TOOLS.iir = {
    controls: [
      { k: 'type', type: 'select', label: 'Filter type', v: 'lowpass', opts: [['lowpass', 'Lowpass'], ['highpass', 'Highpass'], ['bandpass', 'Bandpass'], ['notch', 'Notch'], ['peaking', 'Peaking EQ']] },
      { k: 'f0', type: 'range', label: 'Center / cutoff f₀', min: 10, max: 490, step: 5, v: 100, f: v => v + ' Hz' },
      { k: 'Q', type: 'range', label: 'Quality factor Q', min: 0.3, max: 20, step: 0.1, v: 0.7 },
      { k: 'g', type: 'range', label: 'Gain (peaking only)', min: -18, max: 18, step: 1, v: 9, f: v => v + ' dB' },
    ],
    canvases: [
      { id: 'H', label: 'Magnitude response (dB), sampling rate 1000 Hz', h: 200 },
      { id: 'pz', label: 'Poles (×) and zeros (○)', half: true, square: true, h: 220 },
      { id: 'ph', label: 'Phase response (degrees): not linear, unlike a symmetric FIR', half: true, h: 220 },
    ],
    draw: (s, cv, T) => {
      const fs = 1000, { b, a } = biquad(s.type, s.f0, fs, s.Q, s.g), H = freqz(b, a, 800);
      const f = H.w.map(w => (w / Math.PI) * fs / 2);
      plot(cv.H, { xlim: [0, fs / 2], ylim: [-60, 24], xlabel: 'frequency (Hz)', ylabel: 'dB', series: [{ x: f, y: H.mag.map(db) }] });
      pzPlot(cv.pz, quadRoots(b), quadRoots(a), 1.5);
      plot(cv.ph, { xlim: [0, fs / 2], ylim: [-180, 180], yticks: [-180, -90, 0, 90, 180], xlabel: 'Hz', series: [{ x: f, y: H.ph.map(p => p * 180 / Math.PI), color: C.c3 }] });
      const pr = Math.hypot(...quadRoots(a)[0]);
      T.out.textContent = `b = [${b.map(v => round(v, 4)).join(', ')}] · a = [${a.map(v => round(v, 4)).join(', ')}] · pole radius = ${round(pr, 3)} · just 5 multiplies per sample`;
    },
  };

  /* Week 11: spectrogram */
  TOOLS.stft = {
    controls: [
      { k: 'sig', type: 'select', label: 'Signal', v: 'tones', opts: [['tones', 'Two close tones + a click'], ['chirp', 'Chirp (50 → 450 Hz)'], ['switch', 'Tone that switches pitch']] },
      { k: 'L', type: 'select', label: 'Window length', v: 128, opts: [16, 32, 64, 128, 256, 512].map(v => [v, `${v} samples (${v} ms)`]) },
      { k: 'win', type: 'select', label: 'Window', v: 'hann', opts: [['hann', 'Hann'], ['rect', 'Rectangular']] },
    ],
    canvases: [
      { id: 'x', label: 'Waveform (2 s at 1000 Hz)', h: 110 },
      { id: 'S', label: 'Spectrogram: brighter = more energy (60 dB range)', h: 240 },
    ],
    draw: (s, cv, T) => {
      const fs = 1000, n = 2000, r = mulberry32(5);
      const x = range(n, i => {
        const t = i / fs;
        let v = 0;
        if (s.sig === 'tones') v = 0.5 * Math.sin(TAU * 120 * t) + 0.5 * Math.sin(TAU * 135 * t) + (Math.abs(i - 1000) < 2 ? 3 : 0);
        else if (s.sig === 'chirp') v = Math.sin(TAU * (50 * t + 100 * t * t));
        else v = Math.sin(TAU * (t < 1 ? 100 : 300) * t);
        return v + 0.02 * (r() - 0.5);
      });
      plot(cv.x, { xlim: [0, 2], ylim: [-3.2, 3.2], series: [{ x: range(n, i => i / fs), y: x, color: C.c2, width: 1 }] });
      const L = s.L, hop = Math.max(1, L / 4), nfft = Math.max(512, L), w = windowFn(s.win, L);
      const frames = Math.floor((n - L) / hop) + 1, nb = nfft / 2 + 1, S = [];
      let mx = -Infinity;
      for (let f = 0; f < frames; f++) {
        const seg_ = range(L, i => x[f * hop + i] * w[i]), m = magSpec(seg_, nfft).map(db);
        S.push(m); mx = Math.max(mx, ...m);
      }
      const off = document.createElement('canvas'); off.width = frames; off.height = nb;
      const octx = off.getContext('2d'), img = octx.createImageData(frames, nb);
      for (let f = 0; f < frames; f++) for (let k = 0; k < nb; k++) {
        const [rr, gg, bb] = cmap((S[f][k] - mx + 60) / 60), p = ((nb - 1 - k) * frames + f) * 4;
        img.data[p] = rr; img.data[p + 1] = gg; img.data[p + 2] = bb; img.data[p + 3] = 255;
      }
      octx.putImageData(img, 0, 0);
      const t0 = L / 2 / fs, t1 = ((frames - 1) * hop + L / 2) / fs;
      plot(cv.S, {
        xlim: [0, 2], ylim: [0, 500], xlabel: 'time (s)', ylabel: 'Hz',
        after: (c, X, Y) => { c.imageSmoothingEnabled = true; c.drawImage(off, X(t0), Y(500), X(t1) - X(t0), Y(0) - Y(500)); },
      });
      T.out.textContent = `Window = ${L} ms long → time resolution ≈ ${L} ms, frequency resolution ≈ fₛ/L = ${round(fs / L, 1)} Hz. ` +
        (s.sig === 'tones' ? `The tones are 15 Hz apart: they separate only when fₛ/L is well under 15 Hz, but then the click smears in time.` : '');
    },
  };

  /* Week 12: EEG cleaning */
  function makeEEG(seed, line, fs, n) {
    const r = mulberry32(seed);
    let pink = 0;
    return range(n, i => {
      const t = i / fs;
      pink = 0.97 * pink + (r() - 0.5) * 6;
      const alpha = 18 * (0.55 + 0.45 * Math.sin(TAU * 0.35 * t + 1)) * Math.sin(TAU * 10 * t + 0.3 * Math.sin(TAU * 0.5 * t));
      const drift = 45 * Math.sin(TAU * 0.12 * t + 0.6) + 15 * Math.sin(TAU * 0.4 * t);
      const blink = 90 * (Math.exp(-(((t - 1.3) / 0.09) ** 2)) + Math.exp(-(((t - 3.2) / 0.09) ** 2)));
      return alpha + drift + blink + 14 * Math.sin(TAU * line * t) + pink + (r() - 0.5) * 6;
    });
  }
  function welch(x, fs, L = 256) {
    const w = windowFn('hann', L), hop = L / 2, P = new Float64Array(L / 2 + 1);
    let k = 0;
    for (let s = 0; s + L <= x.length; s += hop, k++) magSpec(range(L, i => x[s + i] * w[i]), L).forEach((v, j) => { P[j] += v * v; });
    return { f: range(L / 2 + 1, j => j * fs / L), p: Array.from(P, v => 10 * Math.log10(v / k + 1e-12)) };
  }
  TOOLS.eeg = {
    controls: [
      { k: 'line', type: 'select', label: 'Line noise', v: 60, opts: [[60, '60 Hz (Americas)'], [50, '50 Hz (Europe, Asia)']] },
      { k: 'hp', type: 'check', label: 'Highpass 1 Hz (remove drift)', v: false },
      { k: 'notch', type: 'check', label: 'Notch at line frequency', v: false },
      { k: 'bp', type: 'check', label: 'Bandpass 8–12 Hz (alpha)', v: false },
      { k: 'zp', type: 'check', label: 'Zero-phase (forward–backward)', v: false },
      { type: 'button', label: '↻ New noise', click: T => { T.seed = (T.seed || 1) + 1; T.draw(); } },
    ],
    canvases: [
      { id: 't', label: 'Simulated EEG: raw (thin) and filtered (bold), µV', h: 220 },
      { id: 'p', label: 'Power spectrum (Welch): raw (thin) and filtered (bold), dB', h: 200 },
    ],
    draw: (s, cv, T) => {
      const fs = 250, n = 1000, raw = makeEEG(T.seed || 1, s.line, fs, n);
      const stages = [];
      if (s.hp) stages.push(biquad('highpass', 1, fs, 0.707));
      if (s.notch) stages.push(biquad('notch', s.line, fs, 20));
      if (s.bp) stages.push(biquad('bandpass', 10, fs, 2.5));
      let y = Float64Array.from(raw);
      for (const { b, a } of stages) y = s.zp ? filtfilt(b, a, y, 250) : lfilter(b, a, y);
      const tt = range(n, i => i / fs), lim = Math.max(...raw.map(Math.abs)) * 1.1;
      plot(cv.t, {
        xlim: [0, 4], ylim: [-lim, lim], xlabel: 'time (s)',
        series: [{ x: tt, y: raw, color: C.muted, width: 1, alpha: 0.7 }, { x: tt, y: Array.from(y), width: 1.6 }],
      });
      const P0 = welch(raw, fs), P1 = welch(Array.from(y), fs), top = Math.max(...P0.p);
      plot(cv.p, {
        xlim: [0, 125], ylim: [top - 90, top + 5], xlabel: 'frequency (Hz)',
        series: [{ x: P0.f, y: P0.p, color: C.muted, width: 1 }, { x: P1.f, y: P1.p, width: 1.75 }],
      });
      const at = (P, f) => P.p[Math.round(f / (fs / 256))];
      T.out.textContent = stages.length
        ? `Line-noise power changed by ${round(at(P1, s.line) - at(P0, s.line), 1)} dB · power at 10 Hz (alpha) changed by ${round(at(P1, 10) - at(P0, 10), 1)} dB · ` +
          (s.zp ? 'zero-phase: no time shift, but needs the whole recording (not causal).' : 'causal: works in real time, but shifts and distorts waveforms (watch the blinks).')
        : 'No filters yet. Find the drift, the blinks, the alpha rhythm, and the line noise in both plots.';
    },
  };

  /* ——— Week navigation, progress, and setup ——— */
  function init() {
    document.documentElement.classList.add('js');
    document.querySelectorAll('[data-tool]').forEach(el => {
      const spec = TOOLS[el.dataset.tool];
      if (spec) makeTool(el, spec);
    });

    const weeks = [...document.querySelectorAll('.week')];
    const showAll = document.getElementById('show-all');
    const KEY = 'dsp-syllabus-done';
    let done = {};
    try { done = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { /* storage unavailable */ }

    const refreshProgress = () => {
      const n = weeks.filter(w => done[w.id]).length;
      const bar = document.getElementById('progress-bar'), txt = document.getElementById('progress-text');
      if (bar) bar.style.width = (100 * n / weeks.length) + '%';
      if (txt) txt.textContent = `${n} of ${weeks.length} weeks complete`;
      document.querySelectorAll('.schedule tr[data-week]').forEach(tr => tr.classList.toggle('done', !!done[tr.dataset.week]));
    };
    weeks.forEach(w => {
      const box = w.querySelector('.done-box input');
      if (!box) return;
      box.checked = !!done[w.id];
      box.addEventListener('change', () => {
        done[w.id] = box.checked;
        try { localStorage.setItem(KEY, JSON.stringify(done)); } catch (e) { /* ignore */ }
        refreshProgress();
      });
    });
    refreshProgress();

    const drawWeek = w => (registry.get(w) || []).forEach(T => T.draw());
    const show = id => {
      const all = showAll && showAll.getAttribute('aria-pressed') === 'true';
      const target = weeks.find(w => w.id === id) || weeks[0];
      weeks.forEach(w => { w.hidden = !all && w !== target; });
      document.querySelectorAll('.schedule tr[data-week]').forEach(tr => tr.classList.toggle('current', tr.dataset.week === target.id));
      (all ? weeks : [target]).forEach(drawWeek);
      return target;
    };
    const fromHash = () => (location.hash.startsWith('#week-') ? location.hash.slice(1) : null);
    window.addEventListener('hashchange', () => {
      const id = fromHash();
      if (!id) return;
      const t = show(id);
      t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    document.querySelectorAll('.schedule tr[data-week]').forEach(tr => {
      tr.addEventListener('click', e => { if (e.target.tagName !== 'A') location.hash = tr.dataset.week; });
    });
    if (showAll) showAll.addEventListener('click', () => {
      const on = showAll.getAttribute('aria-pressed') !== 'true';
      showAll.setAttribute('aria-pressed', on);
      showAll.textContent = on ? 'Show one week at a time' : 'Show all weeks';
      show(fromHash() || 'week-1');
    });
    show(fromHash() || 'week-1');

    let rt;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => weeks.filter(w => !w.hidden).forEach(drawWeek), 120); });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { readColors(); weeks.filter(w => !w.hidden).forEach(drawWeek); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
