/* Saliency models that run in the browser. No dependencies.
   low:  feature contrast across scales (after Itti, Koch & Niebur 1998): intensity, color opponency, orientation.
   mid:  regions (SLIC superpixels) that differ from the image border and have compact, distinctive colors
         (after Cheng et al. 2015, Perazzi et al. 2012, and background priors such as Zhu et al. 2014).
   high: built from object and face detections in saliency.js; highLevel() turns them into a map.
   Maps are Float32Arrays scaled to [0, 1]. */

/* ——— Image helpers ——— */
export function fit(w, h, maxDim) { const s = Math.min(1, maxDim / Math.max(w, h)); return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))]; }

/* RGBA bytes → three Float32Arrays in [0, 1]. */
export function channels(data, w, h) {
  const n = w * h, r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { r[i] = data[4 * i] / 255; g[i] = data[4 * i + 1] / 255; b[i] = data[4 * i + 2] / 255; }
  return { r, g, b };
}

function gaussKernel(sigma) {
  const rad = Math.max(1, Math.ceil(3 * sigma)), k = new Float32Array(2 * rad + 1); let s = 0;
  for (let i = -rad; i <= rad; i++) { k[i + rad] = Math.exp(-(i * i) / (2 * sigma * sigma)); s += k[i + rad]; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  return k;
}
/* Mirror an index into [0, n), so that filters near the border see a reflected copy of the image, not a smeared edge. */
function refl(i, n) { if (n === 1) return 0; const p = 2 * n; i = ((i % p) + p) % p; return i < n ? i : p - 1 - i; }
/* Separable Gaussian blur with mirrored edges. */
export function blur(src, w, h, sigma) {
  if (sigma <= 0) return Float32Array.from(src);
  const k = gaussKernel(sigma), rad = (k.length - 1) / 2, tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0; for (let j = -rad; j <= rad; j++) s += k[j + rad] * src[y * w + refl(x + j, w)];
    tmp[y * w + x] = s;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0; for (let j = -rad; j <= rad; j++) s += k[j + rad] * tmp[refl(y + j, h) * w + x];
    out[y * w + x] = s;
  }
  return out;
}
/* Bilinear resampling to W × H. */
export function resize(src, w, h, W, H) {
  const out = new Float32Array(W * H);
  for (let Y = 0; Y < H; Y++) {
    const fy = Math.min(h - 1, Math.max(0, (Y + 0.5) * h / H - 0.5)), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
    for (let X = 0; X < W; X++) {
      const fx = Math.min(w - 1, Math.max(0, (X + 0.5) * w / W - 0.5)), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
      out[Y * W + X] = (1 - ty) * ((1 - tx) * src[y0 * w + x0] + tx * src[y0 * w + x1]) + ty * ((1 - tx) * src[y1 * w + x0] + tx * src[y1 * w + x1]);
    }
  }
  return out;
}
export function normalize01(m) {
  let lo = Infinity, hi = -Infinity; for (const v of m) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const out = new Float32Array(m.length), d = hi - lo; if (!(d > 1e-12)) return out;
  for (let i = 0; i < m.length; i++) out[i] = (m[i] - lo) / d;
  return out;
}

/* ——— Low level ——— */
function pyramid(src, w, h, levels) {
  const out = [{ d: src, w, h }];
  for (let l = 1; l < levels; l++) {
    const p = out[l - 1], b = blur(p.d, p.w, p.h, 1), W = Math.max(1, p.w >> 1), H = Math.max(1, p.h >> 1), d = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d[y * W + x] = b[Math.min(p.h - 1, 2 * y) * p.w + Math.min(p.w - 1, 2 * x)];
    out.push({ d, w: W, h: H });
  }
  return out;
}
/* Fade a map to zero at the image border, where filters see only half a neighborhood. */
function taper(m, w, h, frac = 0.1) {
  const e = Math.max(1, frac * Math.min(w, h));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] *= Math.min(1, (Math.min(x, y, w - 1 - x, h - 1 - y) + 0.5) / e);
  return m;
}
/* Itti and Koch's (2001) iterative normalization N(·): each map is scaled to [0, 1], then repeatedly convolved with a
   difference of Gaussians (short-range excitation, long-range inhibition) and rectified. Locations that resemble many others
   suppress each other and fade; a lone peak survives. */
function N(m, w, h, iters = 5) {
  let a = normalize01(m);
  const se = Math.max(0.6, 0.02 * w), si = Math.max(2, 0.25 * w);
  for (let k = 0; k < iters; k++) {
    const ex = blur(a, w, h, se), inh = blur(a, w, h, si), next = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) next[i] = Math.max(0, a[i] + 0.25 * ex[i] - 2.25 * inh[i] - 0.02);
    a = next;
  }
  return a;
}
/* Quadrature Gabor pair: even (cosine) and odd (sine) kernels, so their combined energy does not ripple. */
function gabor(theta, sigma = 1.6, lambda = 5) {
  const rad = Math.ceil(2.5 * sigma), even = [], odd = [], c = Math.cos(theta), s = Math.sin(theta); let mean = 0;
  for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) {
    const xr = x * c + y * s, yr = -x * s + y * c, g = Math.exp(-(xr * xr + 0.25 * yr * yr) / (2 * sigma * sigma));
    even.push(g * Math.cos(2 * Math.PI * xr / lambda)); odd.push(g * Math.sin(2 * Math.PI * xr / lambda)); mean += even[even.length - 1];
  }
  mean /= even.length;
  return { even: even.map(v => v - mean), odd, rad };
}
const GABORS = [0, 45, 90, 135].map(d => gabor(d * Math.PI / 180));
function convEnergy(src, w, h, { even, odd, rad }) {
  const out = new Float32Array(w * h), size = 2 * rad + 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let e = 0, o = 0;
    for (let j = -rad; j <= rad; j++) {
      const yy = Math.min(h - 1, Math.max(0, y + j)) * w, row = (j + rad) * size;
      for (let i = -rad; i <= rad; i++) { const v = src[yy + Math.min(w - 1, Math.max(0, x + i))], q = row + i + rad; e += even[q] * v; o += odd[q] * v; }
    }
    out[y * w + x] = Math.sqrt(e * e + o * o);
  }
  return out;
}

/* Low-level saliency of an image (channels at most ~256 px). Returns the map and its three conspicuity maps, all at pyramid level 3. */
export function lowLevel({ r, g, b }, w, h) {
  const n = w * h, I = new Float32Array(n), RG = new Float32Array(n), BY = new Float32Array(n);
  let imax = 0; for (let i = 0; i < n; i++) { I[i] = (r[i] + g[i] + b[i]) / 3; if (I[i] > imax) imax = I[i]; }
  for (let i = 0; i < n; i++) {
    if (I[i] < 0.1 * imax) continue;            /* hue is meaningless in the dark */
    const rr = r[i] / I[i] / 3, gg = g[i] / I[i] / 3, bb = b[i] / I[i] / 3;
    const R = Math.max(0, rr - (gg + bb) / 2), G = Math.max(0, gg - (rr + bb) / 2), B = Math.max(0, bb - (rr + gg) / 2), Y = Math.max(0, (rr + gg) / 2 - Math.abs(rr - gg) / 2 - bb);
    RG[i] = R - G; BY[i] = B - Y;
  }
  const L = 7, pI = pyramid(I, w, h, L), pRG = pyramid(RG, w, h, L), pBY = pyramid(BY, w, h, L);
  const pO = GABORS.map(gb => pI.map(p => ({ d: convEnergy(p.d, p.w, p.h, gb), w: p.w, h: p.h })));
  const T = pI[3];
  const csMaps = pyr => {
    const acc = new Float32Array(T.w * T.h);
    for (const c of [1, 2, 3]) for (const dl of [2, 3]) {
      const s = c + dl; if (s >= L) continue;
      const C = pyr[c], S = resize(pyr[s].d, pyr[s].w, pyr[s].h, C.w, C.h), m = new Float32Array(C.w * C.h);
      for (let i = 0; i < m.length; i++) m[i] = Math.abs(C.d[i] - S[i]);
      /* Bring every map to the output scale first (as Itti et al. do), so normalization is cheap and comparable across scales. */
      const f = C.w / T.w, small = f > 1 ? resize(blur(m, C.w, C.h, f / 2), C.w, C.h, T.w, T.h) : m;
      const n = N(taper(small, T.w, T.h), T.w, T.h); for (let i = 0; i < acc.length; i++) acc[i] += n[i];
    }
    return acc;
  };
  const intensity = N(csMaps(pI), T.w, T.h);
  const cRG = csMaps(pRG), cBY = csMaps(pBY), col = new Float32Array(T.w * T.h);
  for (let i = 0; i < col.length; i++) col[i] = cRG[i] + cBY[i];
  const color = N(col, T.w, T.h);
  const ori = new Float32Array(T.w * T.h);
  const oriMaps = pO.map(p => { const m = N(csMaps(p), T.w, T.h); for (let i = 0; i < ori.length; i++) ori[i] += m[i]; return m; });
  const orientation = N(ori, T.w, T.h), sal = new Float32Array(T.w * T.h);
  for (let i = 0; i < sal.length; i++) sal[i] = (intensity[i] + color[i] + orientation[i]) / 3;
  const sm = blur(sal, T.w, T.h, 0.8);
  return { map: normalize01(sm), w: T.w, h: T.h, parts: { intensity: normalize01(intensity), color: normalize01(color), orientation: normalize01(orientation) },
    oriMaps, strength: { intensity: Math.max(...intensity), color: Math.max(...color), orientation: Math.max(...orientation) } };
}

/* ——— Mid level ——— */
function toLab(r, g, b) {
  const lin = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), R = lin(r), G = lin(g), B = lin(b);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
/* SLIC superpixels (Achanta et al. 2012). */
export function slic(lab, w, h, nSeg = 220, m = 12, iters = 6) {
  const S = Math.max(4, Math.round(Math.sqrt(w * h / nSeg))), cs = [];
  for (let y = S / 2; y < h; y += S) for (let x = S / 2; x < w; x += S) { const i = Math.floor(y) * w + Math.floor(x); cs.push([lab[0][i], lab[1][i], lab[2][i], x, y]); }
  const label = new Int32Array(w * h).fill(-1), dist = new Float32Array(w * h), k2 = (m / S) ** 2;
  for (let it = 0; it < iters; it++) {
    dist.fill(Infinity);
    cs.forEach((c, k) => {
      const x0 = Math.max(0, Math.floor(c[3] - S)), x1 = Math.min(w - 1, Math.ceil(c[3] + S)), y0 = Math.max(0, Math.floor(c[4] - S)), y1 = Math.min(h - 1, Math.ceil(c[4] + S));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * w + x, dl = lab[0][i] - c[0], da = lab[1][i] - c[1], db = lab[2][i] - c[2], dx = x - c[3], dy = y - c[4];
        const d = dl * dl + da * da + db * db + k2 * (dx * dx + dy * dy);
        if (d < dist[i]) { dist[i] = d; label[i] = k; }
      }
    });
    const acc = cs.map(() => [0, 0, 0, 0, 0, 0]);
    for (let i = 0; i < w * h; i++) { const a = acc[label[i]]; a[0] += lab[0][i]; a[1] += lab[1][i]; a[2] += lab[2][i]; a[3] += i % w; a[4] += Math.floor(i / w); a[5]++; }
    acc.forEach((a, k) => { if (a[5]) cs[k] = a.slice(0, 5).map(v => v / a[5]); });
  }
  /* Renumber the labels that are in use. */
  const map = new Map(); for (let i = 0; i < label.length; i++) { if (!map.has(label[i])) map.set(label[i], map.size); label[i] = map.get(label[i]); }
  return { label, n: map.size };
}

/* Mid-level saliency: whole regions that stand out from the image border and have compact, distinctive colors. */
export function midLevel({ r, g, b }, w, h) {
  const n = w * h, lab = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) { const [L, A, B] = toLab(r[i], g[i], b[i]); lab[0][i] = L; lab[1][i] = A; lab[2][i] = B; }
  const { label, n: R } = slic(lab, w, h);
  const reg = Array.from({ length: R }, () => ({ L: 0, A: 0, B: 0, x: 0, y: 0, n: 0, side: [0, 0, 0, 0] }));
  for (let i = 0; i < n; i++) {
    const q = reg[label[i]], x = i % w, y = Math.floor(i / w);
    q.L += lab[0][i]; q.A += lab[1][i]; q.B += lab[2][i]; q.x += x / w; q.y += y / h; q.n++;
    if (y === 0) q.side[0]++; if (y === h - 1) q.side[1]++; if (x === 0) q.side[2]++; if (x === w - 1) q.side[3]++;
  }
  reg.forEach(q => { q.L /= q.n; q.A /= q.n; q.B /= q.n; q.x /= q.n; q.y /= q.n; });
  const dc = (p, q) => Math.hypot(p.L - q.L, p.A - q.A, p.B - q.B);
  /* Background contrast: color distance from the regions along each side of the image; the least different side is dropped,
     so an object that touches one edge is not mistaken for background. */
  const sides = [0, 1, 2, 3].map(s => reg.filter(q => q.side[s] > 0));
  const bg = reg.map(p => {
    const d = sides.map(list => { let s = 0, t = 0; list.forEach(q => { s += q.side.reduce((a, v) => a + v, 0) * dc(p, q); t += q.side.reduce((a, v) => a + v, 0); }); return t ? s / t : 0; }).sort((a, c) => a - c);
    return (d[1] + d[2] + d[3]) / 3;
  });
  /* Color uniqueness (global contrast weighted by size and nearness) and spatial compactness of each color. */
  const uniq = reg.map(p => { let s = 0, t = 0; reg.forEach(q => { const wt = q.n * Math.exp(-((p.x - q.x) ** 2 + (p.y - q.y) ** 2) / (2 * 0.35 ** 2)); s += wt * dc(p, q); t += wt; }); return s / t; });
  const spread = reg.map(p => {
    let mx = 0, my = 0, t = 0; const ws = reg.map(q => q.n * Math.exp(-(dc(p, q) ** 2) / (2 * 12 ** 2)));
    reg.forEach((q, k) => { mx += ws[k] * q.x; my += ws[k] * q.y; t += ws[k]; }); mx /= t; my /= t;
    let v = 0; reg.forEach((q, k) => { v += ws[k] * ((q.x - mx) ** 2 + (q.y - my) ** 2); }); return v / t;
  });
  const nb = normalize01(Float32Array.from(bg)), nu = normalize01(Float32Array.from(uniq)), ns = normalize01(Float32Array.from(spread));
  const score = normalize01(Float32Array.from(reg.map((_, k) => nb[k] * (0.4 + 0.6 * nu[k]) * Math.exp(-3 * ns[k]))));
  const m = new Float32Array(n); for (let i = 0; i < n; i++) m[i] = score[label[i]];
  return { map: normalize01(blur(m, w, h, 1)), w, h, label, regions: R, score };
}

/* ——— High level ——— */
/* Detections ({x, y, w, h} in 0–1 image units, kind, score) → a map of Gaussian blobs. Faces count most, then the heads of people,
   then animals, then other objects (after Cerf et al. 2008 and Judd et al. 2009). */
export const HIGH_WEIGHTS = { face: 1, person: 0.55, animal: 0.6, text: 0.7, object: 0.3 };
export function highLevel(dets, W, H) {
  const m = new Float32Array(W * H);
  for (const d of dets) {
    let cx = d.x + d.w / 2, cy = d.y + d.h / 2, sx = d.w / 2.5, sy = d.h / 2.5;
    if (d.kind === 'person') { cy = d.y + Math.min(d.h, d.w) * 0.35; sx = d.w / 3; sy = Math.min(d.h, d.w) / 3; }
    const amp = (HIGH_WEIGHTS[d.kind] ?? 0.3) * Math.min(1, d.score + 0.2);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W, v = (y + 0.5) / H, e = Math.exp(-(((u - cx) / Math.max(sx, 0.02)) ** 2 + ((v - cy) / Math.max(sy, 0.02)) ** 2) / 2);
      m[y * W + x] = Math.max(m[y * W + x], amp * e);
    }
  }
  return m;
}
/* People tend to look near the center of an image, whatever is there (Tatler 2007). */
export function centerBias(W, H, sigma = 0.3) {
  const m = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = (x + 0.5) / W - 0.5, v = (y + 0.5) / H - 0.5; m[y * W + x] = Math.exp(-(u * u + v * v) / (2 * sigma * sigma)); }
  return m;
}

/* Predicted first fixations: pick the peak, suppress around it (inhibition of return), repeat. */
export function peaks(map, W, H, k = 5, radius = 0.1) {
  const a = Float32Array.from(map), out = [], R = radius * Math.hypot(W, H);
  for (let j = 0; j < k; j++) {
    let best = -1, bv = 0.05; for (let i = 0; i < a.length; i++) if (a[i] > bv) { bv = a[i]; best = i; }
    if (best < 0) break;
    const bx = best % W, by = Math.floor(best / W); out.push({ x: (bx + 0.5) / W, y: (by + 0.5) / H, v: bv });
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = Math.hypot(x - bx, y - by); if (d < R) a[y * W + x] *= d / R * 0.3; }
  }
  return out;
}
