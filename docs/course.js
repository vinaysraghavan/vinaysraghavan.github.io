/* Shared engine for the interactive course pages: plotting, signal-processing helpers,
   the demo framework, week navigation, and progress tracking.
   Course-specific demos (dsp.js, rsn.js) register themselves on window.Course.TOOLS.
   Plain JavaScript + <canvas>; no dependencies. */
(() => {
  'use strict';
  const TAU = 2 * Math.PI;

  /* ——— Theme colors (follow light/dark CSS variables) ——— */
  const C = {};
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const g = (v, d) => cs.getPropertyValue(v).trim() || d;
    Object.assign(C, {
      bg: g('--bg', '#f7f1e8'), soft: g('--bg-soft', '#efe6d8'), ink: g('--ink', '#2f2925'),
      muted: g('--ink-soft', '#6b5f55'), rule: g('--rule', '#ddd0bd'),
      accent: g('--accent', '#b5562f'), c2: g('--c2', '#2f7a87'), c3: g('--c3', '#7a62a8'),
    });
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
      ctx.fillText(o.yfmt ? o.yfmt(t) : fmt(t), m.l - 6, py);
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
    if (s.type === 'bars') {
      const bw = s.w || 1;
      ctx.globalAlpha = s.alpha ?? 0.35;
      for (let i = 0; i < n; i++) {
        const x0 = X(xa(i) - bw / 2), x1 = X(xa(i) + bw / 2), y = Y(ya(i)), yb = Y(s.base ?? 0);
        ctx.fillRect(Math.min(x0, x1) + 0.5, Math.min(y, yb), Math.abs(x1 - x0) - 1, Math.abs(yb - y));
      }
    } else if (s.type === 'rings') {
      for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.arc(X(xa(i)), Y(ya(i)), s.r || 4.5, 0, TAU); ctx.stroke(); }
    } else if (s.type === 'stem' || s.type === 'dots') {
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
    /* A translucent panel behind the legend, so it stays readable over data. */
    if (items.length) {
      const tw = Math.max(...items.map(([label]) => ctx.measureText(label).width)) + 34;
      ctx.save(); ctx.globalAlpha = 0.82; ctx.fillStyle = C.bg;
      ctx.fillRect(right - tw, top, tw, items.length * 15 + 2); ctx.restore();
    }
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
      } else if (c.type === 'text') {
        /* A line (or box, with rows) of text; redraws shortly after typing stops. */
        state[c.k] = c.v;
        const inp = document.createElement(c.rows ? 'textarea' : 'input');
        if (c.rows) inp.rows = c.rows; else inp.type = 'text';
        Object.assign(inp, { value: c.v, spellcheck: false, autocapitalize: 'off' });
        if (c.max) inp.maxLength = c.max;
        let tmr;
        inp.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(() => { state[c.k] = inp.value; T.draw(); }, 250); });
        wrap.className = 'ctl ctl-text' + (c.wide ? ' wide' : '');
        wrap.append(Object.assign(document.createElement('span'), { textContent: c.label }), inp);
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

  const TOOLS = {};

  window.Course = { TAU, C, readColors, clamp, db, range, linspace, round, mulberry32, niceStep, ticks, fmt, prep, seg, plot, drawSeries, legend, pzPlot, CMAP, cmap, fft, magSpec, windowFn, freqz, lfilter, filtfilt, biquad, quadRoots, playSamples, registry, makeTool, animate, TOOLS };

  /* ——— Week navigation, progress, and setup ——— */
  function init() {
    document.documentElement.classList.add('js');
    document.querySelectorAll('[data-tool]').forEach(el => {
      const spec = TOOLS[el.dataset.tool];
      if (spec) makeTool(el, spec);
    });

    const weeks = [...document.querySelectorAll('.week')];
    const showAll = document.getElementById('show-all');
    const KEY = document.body.dataset.progress || 'dsp-syllabus-classes';
    const boxes = [...document.querySelectorAll('.done-box input[data-id]')];
    let done = {};
    try { done = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { /* storage unavailable */ }

    const refreshProgress = () => {
      const n = boxes.filter(b => done[b.dataset.id]).length;
      const bar = document.getElementById('progress-bar'), txt = document.getElementById('progress-text');
      if (bar) bar.style.width = (100 * n / boxes.length) + '%';
      if (txt) txt.textContent = `${n} of ${boxes.length} classes complete`;
      document.querySelectorAll('.schedule [data-class]').forEach(el => el.classList.toggle('done', !!done[el.dataset.class]));
      document.querySelectorAll('.schedule tr[data-week]').forEach(tr => {
        const wb = boxes.filter(b => b.closest('.week').id === tr.dataset.week);
        tr.classList.toggle('done', wb.length > 0 && wb.every(b => done[b.dataset.id]));
      });
    };
    boxes.forEach(box => {
      box.checked = !!done[box.dataset.id];
      box.addEventListener('change', () => {
        done[box.dataset.id] = box.checked;
        try { localStorage.setItem(KEY, JSON.stringify(done)); } catch (e) { /* ignore */ }
        refreshProgress();
      });
    });
    refreshProgress();

    const drawWeek = w => (registry.get(w) || []).forEach(T => T.draw());
    const weekOf = id => { const el = id && document.getElementById(id); return el ? el.closest('.week') : null; };
    const show = id => {
      const all = showAll && showAll.getAttribute('aria-pressed') === 'true';
      const target = weekOf(id) || weeks[0];
      weeks.forEach(w => { w.hidden = !all && w !== target; });
      document.querySelectorAll('.schedule tr[data-week]').forEach(tr => tr.classList.toggle('current', tr.dataset.week === target.id));
      (all ? weeks : [target]).forEach(drawWeek);
      return target;
    };
    const fromHash = () => { const id = decodeURIComponent(location.hash.slice(1)); return weekOf(id) ? id : null; };
    window.addEventListener('hashchange', () => {
      const id = fromHash();
      if (!id) return;
      show(id);
      document.getElementById(id).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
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
    const initial = fromHash();
    show(initial || 'week-1');
    if (initial && initial.includes('class')) requestAnimationFrame(() => document.getElementById(initial).scrollIntoView({ block: 'start' }));

    let rt;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => weeks.filter(w => !w.hidden).forEach(drawWeek), 120); });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { readColors(); weeks.filter(w => !w.hidden).forEach(drawWeek); });
  }

  /* Wait for DOMContentLoaded so that deferred demo scripts can register their tools first. */
  if (document.readyState === 'complete') init();
  else document.addEventListener('DOMContentLoaded', init);
})();
