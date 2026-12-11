/* 3D brain viewer: FreeSurfer's fsaverage cortical surface (pial and inflated) with the Desikan–Killiany regions, lobes, and Yeo 7 networks.
   Plain WebGL 1, no libraries. Data are packed by course-builder/make_brain.py into docs/brain/. */
import { LOBES, REGIONS, NETWORKS, DEEP, DEEP_GROUPS } from './brain-atlas.js';

const $ = s => document.querySelector(s);
const css = v => getComputedStyle(document.body).getPropertyValue(v).trim();
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HEMI = ['left', 'right'];
const SIDE = ['left', 'right', 'midline'];

/* ---------------- small math library (column-major 4x4, row-major 3x3 rotations) ---------------- */
const m4 = {
  id() { const o = new Float32Array(16); o[0] = o[5] = o[10] = o[15] = 1; return o; },
  mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; },
  persp(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2), o = new Float32Array(16); o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; },
  trans(x, y, z) { const o = m4.id(); o[12] = x; o[13] = y; o[14] = z; return o; },
  fromR(R) { const o = m4.id(); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[c * 4 + r] = R[r * 3 + c]; return o; },
  apply(m, x, y, z) { return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14], m[3] * x + m[7] * y + m[11] * z + m[15]]; },
  inv(m) {
    const o = new Float32Array(16), [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det; o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det; o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det; o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det; o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return o;
  },
};
const m3mul = (a, b) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; return o; };
const axisAngle = ([x, y, z], a) => { const c = Math.cos(a), s = Math.sin(a), t = 1 - c; return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
/* A camera orientation from its "back" axis (pointing from the brain toward the camera) and a preferred up direction. Rows: right, up, back. */
function lookFrom(back, up0 = [0, 0, 1]) {
  back = norm(back); if (Math.abs(back[0] * up0[0] + back[1] * up0[1] + back[2] * up0[2]) > 0.97) up0 = [0, 1, 0];
  const right = norm(cross(up0, back)), up = cross(back, right);
  return [...right, ...up, ...back];
}
function qFromM([a, b, c, d, e, f, g, h, i]) {
  const tr = a + e + i; let s;
  if (tr > 0) { s = Math.sqrt(tr + 1) * 2; return [0.25 * s, (h - f) / s, (c - g) / s, (d - b) / s]; }
  if (a > e && a > i) { s = Math.sqrt(1 + a - e - i) * 2; return [(h - f) / s, 0.25 * s, (b + d) / s, (c + g) / s]; }
  if (e > i) { s = Math.sqrt(1 + e - a - i) * 2; return [(c - g) / s, (b + d) / s, 0.25 * s, (f + h) / s]; }
  s = Math.sqrt(1 + i - a - e) * 2; return [(d - b) / s, (c + g) / s, (f + h) / s, 0.25 * s];
}
const mFromQ = ([w, x, y, z]) => [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map(x => -x); d = -d; }
  if (d > 0.9995) return norm(a.map((x, k) => x + t * (b[k] - x)));
  const th = Math.acos(d), s = Math.sin(th);
  return a.map((x, k) => (Math.sin((1 - t) * th) * x + Math.sin(t * th) * b[k]) / s);
}
const ease = t => t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;

const VIEWS = {
  left: { name: 'Left side', R: lookFrom([-1, 0, 0]) },
  right: { name: 'Right side', R: lookFrom([1, 0, 0]) },
  front: { name: 'Front', R: lookFrom([0, 1, 0]) },
  back: { name: 'Back', R: lookFrom([0, -1, 0]) },
  top: { name: 'Top', R: lookFrom([0, 0, 1], [0, 1, 0]) },
  bottom: { name: 'Bottom', R: lookFrom([0, 0, -1], [0, 1, 0]) },
};

/* ---------------- data ---------------- */
const SHORT = {
  bankssts: 'Banks of STS', transversetemporal: 'Heschl’s gyrus', rostralanteriorcingulate: 'Rostral ant. cingulate', caudalanteriorcingulate: 'Caudal ant. cingulate',
  isthmuscingulate: 'Isthmus cingulate', posteriorcingulate: 'Posterior cingulate', lateralorbitofrontal: 'Lateral orbitofrontal', medialorbitofrontal: 'Medial orbitofrontal',
  rostralmiddlefrontal: 'Rostral middle frontal', caudalmiddlefrontal: 'Caudal middle frontal', superiorparietal: 'Superior parietal', inferiorparietal: 'Inferior parietal', lateraloccipital: 'Lateral occipital',
};
const shortName = (key, name) => SHORT[key] || name.replace(/ (gyrus|cortex|lobule)$/, '');
const LOBE_OF = Object.fromEntries(REGIONS.map(r => [r[0], r[2]]));

async function loadMesh(level) {
  const buf = await (await fetch(`brain/fsaverage${level}.bin`)).arrayBuffer();
  const dv = new DataView(buf);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'BRN1') throw new Error('Unexpected file format');
  let off = 8; const hemis = [];
  for (let h = 0; h < 2; h++) {
    const nv = dv.getUint32(off, true), nf = dv.getUint32(off + 4, true); off += 16;
    const Pi = new Int16Array(buf, off, nv * 3); off += nv * 6;
    const Ii = new Int16Array(buf, off, nv * 3); off += nv * 6;
    const F = new Uint16Array(buf.slice(off, off + nf * 6)); off += nf * 6;
    const sulc = Float32Array.from(new Int8Array(buf, off, nv), v => v / 10); off += nv;
    const dk = new Uint8Array(buf.slice(off, off + nv)); off += nv;
    const yeo = new Uint8Array(buf.slice(off, off + nv)); off += nv;
    off += (-off) & 3;
    const P = Float32Array.from(Pi, v => v / 100), I = Float32Array.from(Ii, v => v / 100);
    hemis.push({ h, nv, nf, P, I, F, sulc, dk, yeo });
  }
  for (const H of hemis) prepHemi(H);
  return hemis;
}

function normals(X, F, nv) {
  const N = new Float32Array(nv * 3);
  for (let f = 0; f < F.length; f += 3) {
    const a = F[f] * 3, b = F[f + 1] * 3, c = F[f + 2] * 3;
    const ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], uz = X[b + 2] - X[a + 2], vx = X[c] - X[a], vy = X[c + 1] - X[a + 1], vz = X[c + 2] - X[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { N[i] += nx; N[i + 1] += ny; N[i + 2] += nz; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}

function prepHemi(H) {
  const { P, I, F, nv } = H;
  H.NP = normals(P, F, nv); H.NI = normals(I, F, nv);
  // Make the normals point outward (FreeSurfer's winding is consistent, but check rather than assume).
  const c = centerOf(I, nv); let s = 0;
  for (let v = 0; v < nv; v += 7) s += H.NI[3 * v] * (I[3 * v] - c[0]) + H.NI[3 * v + 1] * (I[3 * v + 1] - c[1]) + H.NI[3 * v + 2] * (I[3 * v + 2] - c[2]);
  H.flip = s < 0; // faces wound clockwise seen from outside
  if (s < 0) { for (const N of [H.NP, H.NI]) for (let i = 0; i < N.length; i++) N[i] = -N[i]; }
  // Area per vertex on the pial surface (a third of each triangle), in mm².
  H.area = new Float32Array(nv);
  for (let f = 0; f < F.length; f += 3) {
    const a = F[f] * 3, b = F[f + 1] * 3, cc = F[f + 2] * 3;
    const n = cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[cc] - P[a], P[cc + 1] - P[a + 1], P[cc + 2] - P[a + 2]]);
    const A = Math.hypot(...n) / 6;
    H.area[F[f]] += A; H.area[F[f + 1]] += A; H.area[F[f + 2]] += A;
  }
  H.lobe = new Uint8Array(nv);
  const lobeIdx = Object.fromEntries(LOBES.map((l, i) => [l.key, i + 1]));
  for (let v = 0; v < nv; v++) H.lobe[v] = H.dk[v] ? lobeIdx[LOBE_OF[REGIONS[H.dk[v] - 1][0]]] : 0;
  H.none = new Uint8Array(nv);
  // Neighbors (compressed rows), for finding the largest connected piece of each label.
  const deg = new Uint32Array(nv + 1);
  for (let f = 0; f < F.length; f++) deg[F[f] + 1] += 2;
  for (let v = 0; v < nv; v++) deg[v + 1] += deg[v];
  const nb = new Uint32Array(deg[nv]), fill = deg.slice(0, nv);
  for (let f = 0; f < F.length; f += 3) for (let k = 0; k < 3; k++) { const a = F[f + k], b = F[f + (k + 1) % 3], cc = F[f + (k + 2) % 3]; nb[fill[a]++] = b; nb[fill[a]++] = cc; }
  H.adj = { start: deg, nb };
  H.cP = centerOf(P, nv); H.cI = centerOf(I, nv);
  H.anchors = {}; H.stats = {};
}
function centerOf(X, nv) { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let v = 0; v < nv; v++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], X[3 * v + k]); hi[k] = Math.max(hi[k], X[3 * v + k]); } return { c: lo.map((l, k) => (l + hi[k]) / 2), lo, hi }; }

/* The point to label for each region: inside the region's largest connected piece, closest to that piece's middle (measured on the inflated surface, where regions are compact). */
function anchors(H, arr) {
  if (H.anchors[arr]) return H.anchors[arr];
  const lab = H[arr], { start, nb } = H.adj, seen = new Uint8Array(H.nv), out = {};
  for (let v0 = 0; v0 < H.nv; v0++) {
    const id = lab[v0]; if (!id || seen[v0]) continue;
    const comp = [v0]; seen[v0] = 1;
    for (let q = 0; q < comp.length; q++) { const v = comp[q]; for (let k = start[v]; k < start[v + 1]; k++) { const u = nb[k]; if (!seen[u] && lab[u] === id) { seen[u] = 1; comp.push(u); } } }
    let a = 0; for (const v of comp) a += H.area[v];
    if (out[id] && out[id].area >= a) continue;
    const m = [0, 0, 0]; for (const v of comp) for (let k = 0; k < 3; k++) m[k] += H.I[3 * v + k] / comp.length;
    let best = comp[0], bd = Infinity;
    for (const v of comp) { const d = (H.I[3 * v] - m[0]) ** 2 + (H.I[3 * v + 1] - m[1]) ** 2 + (H.I[3 * v + 2] - m[2]) ** 2; if (d < bd) { bd = d; best = v; } }
    out[id] = { v: best, area: a };
  }
  return (H.anchors[arr] = out);
}
/* Area, share in sulci, and overlap with the other atlases, per label. */
function stats(H, arr) {
  if (H.stats[arr]) return H.stats[arr];
  const lab = H[arr], out = {}, total = { area: 0 };
  for (let v = 0; v < H.nv; v++) {
    total.area += H.area[v];
    const id = lab[v]; if (!id) continue;
    const s = out[id] || (out[id] = { area: 0, deep: 0, dk: {}, yeo: {} });
    s.area += H.area[v]; if (H.sulc[v] > 0) s.deep += H.area[v];
    if (H.dk[v]) s.dk[H.dk[v]] = (s.dk[H.dk[v]] || 0) + H.area[v];
    if (H.yeo[v]) s.yeo[H.yeo[v]] = (s.yeo[H.yeo[v]] || 0) + H.area[v];
  }
  out.total = total;
  return (H.stats[arr] = out);
}

/* Deep structures: one mesh per structure and side. */
async function loadDeep() {
  const buf = await (await fetch('brain/subcortical.bin')).arrayBuffer(), dv = new DataView(buf);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'SUB1') throw new Error('Unexpected file format');
  const n = dv.getUint32(4, true), out = []; let off = 8;
  for (let i = 0; i < n; i++) {
    const idx = dv.getUint8(off), side = dv.getUint8(off + 1), nv = dv.getUint32(off + 4, true), nf = dv.getUint32(off + 8, true); off += 12;
    const P = Float32Array.from(new Int16Array(buf, off, nv * 3), v => v / 100); off += nv * 6;
    const F = new Uint16Array(buf.slice(off, off + nf * 6)); off += nf * 6; off += (-off) & 3;
    const N = normals(P, F, nv), b = centerOf(P, nv);
    let vol = 0; // signed volume from the divergence theorem
    for (let f = 0; f < F.length; f += 3) { const a = 3 * F[f], c = 3 * F[f + 1], d = 3 * F[f + 2]; vol += (P[a] * (P[c + 1] * P[d + 2] - P[c + 2] * P[d + 1]) - P[a + 1] * (P[c] * P[d + 2] - P[c + 2] * P[d]) + P[a + 2] * (P[c] * P[d + 1] - P[c + 1] * P[d])) / 6; }
    if (vol < 0) for (let k = 0; k < N.length; k++) N[k] = -N[k];
    const m = [0, 1, 2].map(k => { let t = 0; for (let v = 0; v < nv; v++) t += P[3 * v + k]; return t / nv; });
    let anchor = 0, bd = Infinity; for (let v = 0; v < nv; v++) { const d = (P[3 * v] - m[0]) ** 2 + (P[3 * v + 1] - m[1]) ** 2 + (P[3 * v + 2] - m[2]) ** 2; if (d < bd) { bd = d; anchor = v; } }
    const mk = (data, target = gl.ARRAY_BUFFER) => { const g = gl.createBuffer(); gl.bindBuffer(target, g); gl.bufferData(target, data, gl.STATIC_DRAW); return g; };
    out.push({ idx, side, nv, P, F, N, box: b, vol: Math.abs(vol), anchor, gl: { P: mk(P), N: mk(N), F: mk(F, gl.ELEMENT_ARRAY_BUFFER) } });
  }
  return out;
}
const deepVisible = M => M.side === 2 || S.show[M.side];

/* ---------------- atlases ---------------- */
let COLORS;
function atlases() {
  const dkIdx = Object.fromEntries(COLORS.dkNames.map((k, i) => [k, i]));
  return {
    regions: { name: 'Regions', arr: 'dk', source: 'Desikan–Killiany atlas', labels: REGIONS.map(([key, name, lobe, text], i) => ({ id: i + 1, key, name, short: shortName(key, name), group: lobe, text, color: COLORS.dk[dkIdx[key]] })) },
    lobes: { name: 'Lobes', arr: 'lobe', source: 'Desikan–Killiany regions grouped into lobes', labels: LOBES.map((l, i) => ({ id: i + 1, key: l.key, name: l.name, short: l.name.replace(' lobe', '').replace(' cortex', ''), text: l.text, color: l.color })) },
    networks: { name: 'Networks', arr: 'yeo', source: 'Yeo et al. (2011), 7 resting-state networks', labels: NETWORKS.map(([name, text], i) => ({ id: i + 1, key: 'net' + (i + 1), name, short: name.replace(' (salience)', ''), text, color: COLORS.yeo[i] })) },
    none: { name: 'None', arr: 'none', source: '', labels: [] },
  };
}

/* ---------------- WebGL ---------------- */
const VS = `
attribute vec3 aP; attribute vec3 aI; attribute vec3 aNP; attribute vec3 aNI; attribute float aS; attribute vec4 aC;
uniform mat4 uMV; uniform mat4 uPr; uniform mat3 uNM; uniform float uT;
varying vec3 vN; varying vec4 vC; varying float vS; varying vec3 vV;
void main() {
  vec4 p = uMV * vec4(mix(aP, aI, uT), 1.0);
  vV = p.xyz; vN = uNM * normalize(mix(aNP, aNI, uT)); vC = aC; vS = aS;
  gl_Position = uPr * p;
}`;
const FS = `
precision mediump float;
varying vec3 vN; varying vec4 vC; varying float vS; varying vec3 vV;
uniform float uDark; uniform float uAlpha;
void main() {
  vec3 n = normalize(vN); vec3 v = normalize(-vV);
  float g = mix(0.80, 0.50, smoothstep(-0.25, 0.25, vS));
  vec3 base = mix(vec3(g), vC.rgb * mix(1.08, 0.72, smoothstep(-0.25, 0.25, vS)), vC.a);
  vec3 L = normalize(vec3(0.35, 0.45, 1.0));
  float d = abs(dot(n, L)); float rim = pow(1.0 - abs(dot(n, v)), 2.0);
  float sp = pow(max(dot(reflect(-L, n), v), 0.0), 24.0);
  vec3 col = base * (0.32 + 0.72 * d) + 0.10 * sp - 0.10 * rim * (1.0 - uDark);
  gl_FragColor = vec4(col, uAlpha);
}`;
const FS_PICK = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vN; varying vec4 vC; varying float vS; varying vec3 vV;
void main() {
  vec3 e = fract(gl_FragCoord.z * vec3(1.0, 255.0, 65025.0));
  e -= e.yzz * vec3(1.0 / 255.0, 1.0 / 255.0, 0.0);
  gl_FragColor = vec4(e, 1.0);
}`;

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  ['aP', 'aI', 'aNP', 'aNI', 'aS', 'aC'].forEach((a, i) => gl.bindAttribLocation(p, i, a));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; for (const n of ['uMV', 'uPr', 'uNM', 'uT', 'uDark', 'uAlpha']) u[n] = gl.getUniformLocation(p, n);
  return { p, u };
}

/* ---------------- state ---------------- */
const S = {
  level: 6, hemis: null, atlas: 'regions', sel: 0, selHemi: 0, hover: null, show: [true, true], names: true,
  t: 0, R: VIEWS.left.R, zoom: 1, pan: [0, 0],
  deep: null, deepOn: false, deepSel: 0, deepSide: 0, cortex: 'solid',
  anim: null, // {from, to, t0, dur} for camera; morph is separate
  morph: null,
};
let gl, prog, pick, canvas, A, fbo, pickBufs = {}, pickW = 0, pickH = 0, mats = null, dirty = true, settleTimer = 0;

function setupGL() {
  canvas = $('#br-canvas');
  gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: false });
  if (gl) { gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.cullFace(gl.BACK); }
  if (!gl) throw new Error('WebGL is not available in this browser.');
  prog = program(gl, VS, FS); pick = program(gl, VS, FS_PICK);
  gl.enable(gl.DEPTH_TEST);
}
function upload(H) {
  const mk = (data, target = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
  H.gl = { P: mk(H.P), I: mk(H.I), NP: mk(H.NP), NI: mk(H.NI), S: mk(H.sulc), C: gl.createBuffer(), F: mk(H.F, gl.ELEMENT_ARRAY_BUFFER) };
  H.colors = new Uint8Array(H.nv * 4);
}
function freeGL(H) { if (H?.gl) for (const b of Object.values(H.gl)) gl.deleteBuffer(b); }

/* Per-vertex colors: the atlas color, faded when another label is selected; the selected label's outline is darkened. */
function recolor() {
  if (!S.hemis) return;
  const atl = A[S.atlas], byId = Object.fromEntries(atl.labels.map(l => [l.id, l]));
  for (const H of S.hemis) {
    const lab = H[atl.arr], C = H.colors, edge = new Uint8Array(H.nv);
    if (S.sel) for (let f = 0; f < H.F.length; f += 3) {
      const a = H.F[f], b = H.F[f + 1], c = H.F[f + 2], n = (lab[a] === S.sel) + (lab[b] === S.sel) + (lab[c] === S.sel);
      if (n === 1 || n === 2) { if (lab[a] === S.sel) edge[a] = 1; if (lab[b] === S.sel) edge[b] = 1; if (lab[c] === S.sel) edge[c] = 1; }
    }
    for (let v = 0; v < H.nv; v++) {
      const L = byId[lab[v]];
      if (!L) { C[4 * v + 3] = 0; continue; }
      let [r, g, b] = L.color, a = S.sel ? (lab[v] === S.sel ? 255 : 38) : 190;
      if (edge[v]) { r *= 0.35; g *= 0.35; b *= 0.35; a = 255; }
      C[4 * v] = r; C[4 * v + 1] = g; C[4 * v + 2] = b; C[4 * v + 3] = a;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, H.gl.C); gl.bufferData(gl.ARRAY_BUFFER, C, gl.DYNAMIC_DRAW);
  }
  requestDraw();
}

function target() {
  const boxes = [];
  if (S.cortex !== 'hidden' || !S.deepOn || !S.deep) S.hemis.forEach((H, i) => { if (S.show[i]) boxes.push({ lo: H.cP.lo.map((l, k) => l + S.t * (H.cI.lo[k] - l)), hi: H.cP.hi.map((h, k) => h + S.t * (H.cI.hi[k] - h)) }); });
  if (S.deepOn && S.deep) for (const M of S.deep) if (deepVisible(M)) boxes.push(M.box);
  const lo = [0, 1, 2].map(k => Math.min(...boxes.map(b => b.lo[k]))), hi = [0, 1, 2].map(k => Math.max(...boxes.map(b => b.hi[k])));
  return { c: lo.map((l, k) => (l + hi[k]) / 2), r: Math.max(40, Math.hypot(...hi.map((h, k) => h - lo[k])) / 2) };
}

function matrices() {
  const W = canvas.width, H = canvas.height, { c, r } = target();
  // Fit the visible surface: its bounding sphere fills most of the shorter side of the canvas.
  const R = 150, dist = r / Math.sin(14 * Math.PI / 180) * Math.max(1, H / W * 1.05) * 0.7 / S.zoom;
  const MV = m4.mul(m4.trans(S.pan[0] * R, S.pan[1] * R, -dist), m4.mul(m4.fromR(S.R), m4.trans(-c[0], -c[1], -c[2])));
  const near = Math.max(1, dist - 1.3 * r - 20), far = dist + 1.3 * r + 20;
  const Pr = m4.persp(28 * Math.PI / 180, W / H, near, far);
  const PV = m4.mul(Pr, MV);
  return { MV, Pr, PV, inv: m4.inv(PV), W, H, near, far };
}

/* Draw the scene with a program. what: { cortex: true | false | 'clear', deep: bool }. Deep structures are drawn first, then the cortex, see-through if asked. */
function drawWith(p, m, what) {
  gl.useProgram(p.p);
  gl.uniformMatrix4fv(p.u.uMV, false, m.MV); gl.uniformMatrix4fv(p.u.uPr, false, m.Pr);
  const R = S.R; gl.uniformMatrix3fv(p.u.uNM, false, new Float32Array([R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]]));
  if (p.u.uDark) gl.uniform1f(p.u.uDark, matchMedia('(prefers-color-scheme: dark)').matches ? 1 : 0);
  if (p.u.uAlpha) gl.uniform1f(p.u.uAlpha, 1);
  const attr = (loc, buf, n, type = gl.FLOAT, normed = false) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, type, normed, 0, 0); };
  if (what.deep && S.deep) {
    gl.uniform1f(p.u.uT, 0);
    gl.disableVertexAttribArray(4); gl.vertexAttrib1f(4, -0.3); gl.disableVertexAttribArray(5);
    // The selected structure (or all, if none is selected) is drawn solid; with a selection, the rest are drawn faint and see-through afterwards.
    const faint = !!S.deepSel && p === prog;
    for (const pass of faint ? [true, false] : [true]) {
      if (!pass) { gl.enable(gl.BLEND); gl.depthMask(false); gl.uniform1f(p.u.uAlpha, 0.3); }
      for (const M of S.deep) {
        if (!deepVisible(M)) continue;
        const on = !S.deepSel || S.deepSel === M.idx + 1;
        if (faint && on !== pass) continue;
        const [r, g, b] = DEEP[M.idx][3];
        gl.vertexAttrib4f(5, r / 255, g / 255, b / 255, on ? 0.95 : 0.35);
        attr(0, M.gl.P, 3); attr(1, M.gl.P, 3); attr(2, M.gl.N, 3); attr(3, M.gl.N, 3);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, M.gl.F);
        gl.drawElements(gl.TRIANGLES, M.F.length, gl.UNSIGNED_SHORT, 0);
      }
      if (!pass) { gl.disable(gl.BLEND); gl.depthMask(true); gl.uniform1f(p.u.uAlpha, 1); }
    }
  }
  if (!what.cortex) return;
  gl.uniform1f(p.u.uT, S.t);
  const clear = what.cortex === 'clear';
  if (clear) { gl.enable(gl.BLEND); gl.depthMask(false); gl.enable(gl.CULL_FACE); gl.uniform1f(p.u.uAlpha, S.deepSel ? 0.09 : 0.2); }
  S.hemis.forEach((H, i) => {
    if (!S.show[i]) return;
    gl.frontFace(H.flip ? gl.CW : gl.CCW);
    attr(0, H.gl.P, 3); attr(1, H.gl.I, 3); attr(2, H.gl.NP, 3); attr(3, H.gl.NI, 3); attr(4, H.gl.S, 1); attr(5, H.gl.C, 4, gl.UNSIGNED_BYTE, true);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, H.gl.F);
    gl.drawElements(gl.TRIANGLES, H.F.length, gl.UNSIGNED_SHORT, 0);
  });
  if (clear) { gl.disable(gl.BLEND); gl.depthMask(true); gl.disable(gl.CULL_FACE); }
}

function bgColor() { const c = css('--bg') || '#f7f1e8'; const m = c.match(/^#(..)(..)(..)$/); return m ? m.slice(1).map(h => parseInt(h, 16) / 255) : [0.97, 0.94, 0.91]; }

function render() {
  if (!S.hemis) return;
  resize();
  mats = matrices(); pickBufs = {};
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
  const [r, g, b] = bgColor(); gl.clearColor(r, g, b, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  drawWith(prog, mats, { cortex: S.cortex === 'hidden' ? false : S.cortex === 'clear' && S.deepOn ? 'clear' : true, deep: S.deepOn });
  clearTimeout(settleTimer);
  const busy = S.anim || S.morph || drag;
  if (busy) hideNames(); else settleTimer = setTimeout(placeNames, 90);
}

/* Depth of every pixel, from an offscreen pass, for picking and for hiding names that are behind the brain. */
/* kind 'all': everything drawn (the cortex as if solid); 'deep': the deep structures alone. */
function depthBuffer(kind = 'all') {
  if (pickBufs[kind]) return pickBufs[kind];
  const W = canvas.width, H = canvas.height;
  if (!fbo || pickW !== W || pickH !== H) {
    if (fbo) { gl.deleteFramebuffer(fbo.f); gl.deleteTexture(fbo.t); gl.deleteRenderbuffer(fbo.d); }
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const d = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, W, H);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
    fbo = { f, t, d }; pickW = W; pickH = H;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.f); gl.viewport(0, 0, W, H);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  drawWith(pick, mats, kind === 'deep' ? { cortex: false, deep: true } : { cortex: S.cortex !== 'hidden', deep: S.deepOn });
  const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return (pickBufs[kind] = px);
}
/* Depth (0–1) at a canvas pixel (top-left origin), or null over the background. */
function depthAt(x, y, kind = 'all') {
  const px = depthBuffer(kind), W = canvas.width, H = canvas.height;
  x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return null;
  const i = ((H - 1 - y) * W + x) * 4; if (px[i + 3] < 128) return null;
  return px[i] / 255 + px[i + 1] / 65025 + px[i + 2] / 16581375;
}
const linear = (d, m) => 2 * m.far * m.near / (m.far + m.near - (2 * d - 1) * (m.far - m.near));

const pos = (H, v) => [0, 1, 2].map(k => H.P[3 * v + k] + S.t * (H.I[3 * v + k] - H.P[3 * v + k]));
const nrm = (H, v) => norm([0, 1, 2].map(k => H.NP[3 * v + k] + S.t * (H.NI[3 * v + k] - H.NP[3 * v + k])));

/* What is under a canvas point (CSS pixels), via the depth buffer: unproject, then find the nearest vertex.
   Returns { h, v } for the cortex or { deep: mesh index, v } for a deep structure. With a see-through cortex, deep structures are tried first. */
function pickAt(cx, cy) {
  if (!mats) return null;
  const k = canvas.width / canvas.clientWidth, x = cx * k, y = cy * k;
  const kinds = S.deepOn && S.deep && S.cortex !== 'solid' ? ['deep', 'all'] : ['all'];
  for (const kind of kinds) {
    const d = depthAt(x, y, kind); if (d === null) continue;
    const ndc = [2 * (x + 0.5) / canvas.width - 1, 1 - 2 * (y + 0.5) / canvas.height, 2 * d - 1];
    const w = m4.apply(mats.inv, ...ndc); const p = [w[0] / w[3], w[1] / w[3], w[2] / w[3]];
    let best = null, bd = Infinity;
    if (kind === 'all' && S.cortex !== 'hidden') S.hemis.forEach((H, h) => {
      if (!S.show[h]) return;
      for (let v = 0; v < H.nv; v++) {
        const dx = H.P[3 * v] + S.t * (H.I[3 * v] - H.P[3 * v]) - p[0]; if (dx > 6 || dx < -6) continue;
        const dy = H.P[3 * v + 1] + S.t * (H.I[3 * v + 1] - H.P[3 * v + 1]) - p[1], dz = H.P[3 * v + 2] + S.t * (H.I[3 * v + 2] - H.P[3 * v + 2]) - p[2];
        const dd = dx * dx + dy * dy + dz * dz; if (dd < bd) { bd = dd; best = { h, v }; }
      }
    });
    if (S.deepOn && S.deep) S.deep.forEach((M, i) => {
      if (!deepVisible(M)) return;
      for (let v = 0; v < M.nv; v++) {
        const dx = M.P[3 * v] - p[0]; if (dx > 6 || dx < -6) continue;
        const dd = dx * dx + (M.P[3 * v + 1] - p[1]) ** 2 + (M.P[3 * v + 2] - p[2]) ** 2; if (dd < bd) { bd = dd; best = { deep: i, v }; }
      }
    });
    if (best) return best;
  }
  return null;
}

/* ---------------- names on the brain ---------------- */
function hideNames() { $('#br-names').replaceChildren(); }
function placeNames() {
  const box = $('#br-names'); box.replaceChildren();
  if (!S.names || !mats) return;
  const atl = A[S.atlas], byId = Object.fromEntries(atl.labels.map(l => [l.id, l])), k = canvas.clientWidth / canvas.width;
  const cand = [];
  if (S.cortex === 'solid' && S.atlas !== 'none') S.hemis.forEach((H, h) => {
    if (!S.show[h]) return;
    for (const [id, an] of Object.entries(anchors(H, atl.arr))) {
      const L = byId[id]; if (!L) continue;
      const p = pos(H, an.v), n = nrm(H, an.v), R = S.R;
      if (R[6] * n[0] + R[7] * n[1] + R[8] * n[2] < 0.2) continue; // facing away
      const c = m4.apply(mats.PV, ...p); if (c[3] <= 0) continue;
      const x = (c[0] / c[3] + 1) / 2 * canvas.width, y = (1 - c[1] / c[3]) / 2 * canvas.height, d = depthAt(x, y);
      if (d === null || Math.abs(linear(d, mats) - linear((c[2] / c[3] + 1) / 2, mats)) > 4) continue; // hidden behind something
      cand.push({ L, x: x * k, y: y * k, area: an.area, sel: +id === S.sel, h });
    }
  });
  if (S.deepOn && S.deep) {
    const kind = S.cortex === 'solid' ? 'all' : 'deep', seen = new Set();
    for (const M of S.deep) {
      if (!deepVisible(M)) continue;
      // Label the structure where its middle appears on screen, if the first surface there is this structure.
      const D = DEEP[M.idx], p = [0, 1, 2].map(j => (M.box.lo[j] + M.box.hi[j]) / 2);
      const c = m4.apply(mats.PV, ...p); if (c[3] <= 0) continue;
      const x = (c[0] / c[3] + 1) / 2 * canvas.width, y = (1 - c[1] / c[3]) / 2 * canvas.height, d = depthAt(x, y, kind);
      if (d === null) continue;
      const w = m4.apply(mats.inv, 2 * (x + 0.5) / canvas.width - 1, 1 - 2 * (y + 0.5) / canvas.height, 2 * d - 1), q = [w[0] / w[3], w[1] / w[3], w[2] / w[3]];
      if (q.some((v, j) => v < M.box.lo[j] - 1.5 || v > M.box.hi[j] + 1.5)) continue;
      let near = Infinity; for (let v = 0; v < M.nv; v += 3) near = Math.min(near, (M.P[3 * v] - q[0]) ** 2 + (M.P[3 * v + 1] - q[1]) ** 2 + (M.P[3 * v + 2] - q[2]) ** 2);
      if (near > 9) continue;
      if (D[0] === 'ventricles' && seen.has('v')) continue; if (D[0] === 'ventricles') seen.add('v');
      cand.push({ L: { short: D[1], name: D[1] }, x: x * k, y: y * k, area: M.vol, sel: S.deepSel === M.idx + 1, h: M.side, deep: true });
    }
  }
  cand.sort((a, b) => b.sel - a.sel || b.area - a.area);
  const placed = [], W = canvas.clientWidth;
  for (const c of cand) {
    const el = document.createElement('span'); el.className = 'br-name' + (c.sel ? ' sel' : ''); el.textContent = c.L.short;
    box.append(el);
    const w = el.offsetWidth, hgt = el.offsetHeight;
    let left = Math.min(Math.max(c.x - w / 2, 2), W - w - 2), top = c.y - hgt - 5;
    const r = { l: left - 3, r: left + w + 3, t: top - 2, b: top + hgt + 2 };
    if (placed.some(q => r.l < q.r && r.r > q.l && r.t < q.b && r.b > q.t) && !c.sel) { el.remove(); continue; }
    placed.push(r);
    el.style.left = left + 'px'; el.style.top = top + 'px';
    const dot = document.createElement('i'); dot.className = 'br-dot' + (c.sel ? ' sel' : ''); dot.style.left = c.x + 'px'; dot.style.top = c.y + 'px'; box.append(dot);
    el.title = `${c.L.name} (${SIDE[c.h]})`;
  }
}

/* ---------------- animation ---------------- */
let raf = 0;
function requestDraw() { if (!raf) raf = requestAnimationFrame(frame); }
function frame(now) {
  raf = 0;
  if (S.anim) {
    const u = Math.min(1, (now - S.anim.t0) / S.anim.dur), e = ease(u);
    S.R = mFromQ(slerp(S.anim.q0, S.anim.q1, e)); S.zoom = S.anim.z0 + e * (S.anim.z1 - S.anim.z0); S.pan = S.anim.p0.map((p, i) => p + e * (S.anim.p1[i] - p));
    if (u >= 1) S.anim = null;
  }
  if (S.morph) {
    const u = Math.min(1, (now - S.morph.t0) / S.morph.dur);
    S.t = S.morph.a + ease(u) * (S.morph.b - S.morph.a);
    if (u >= 1) S.morph = null;
    syncMorphUI();
  }
  render();
  if (S.anim || S.morph) requestDraw();
}
function flyTo(R, { zoom = S.zoom, pan = [0, 0], dur = 700 } = {}) {
  S.anim = { q0: qFromM(S.R), q1: qFromM(R), z0: S.zoom, z1: zoom, p0: S.pan.slice(), p1: pan, t0: performance.now(), dur: matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : dur };
  requestDraw();
}
function morphTo(b) {
  S.morph = { a: S.t, b, t0: performance.now(), dur: matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 900 * Math.abs(b - S.t) + 100 };
  requestDraw();
}

/* ---------------- interaction ---------------- */
let drag = null; const ptrs = new Map();
function rotateBy(dx, dy) {
  const R = S.R;
  const yaw = axisAngle(norm([R[2], R[5], R[8]]), dx * 0.008); // about the brain's vertical axis
  const pitch = axisAngle([1, 0, 0], dy * 0.008); // about the screen's horizontal axis
  S.R = m3mul(pitch, m3mul(yaw, R));
  // Keep it a clean rotation (no drift).
  const q = norm(qFromM(S.R)); S.R = mFromQ(q);
}
function setupInput() {
  canvas.addEventListener('pointerdown', e => {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    S.anim = null;
    drag = { x: e.offsetX, y: e.offsetY, x0: e.offsetX, y0: e.offsetY, t0: performance.now(), pan: e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey, moved: false, pinch: null };
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; drag.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: S.zoom, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; drag.moved = true; }
    setTip(null);
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) { hoverAt(e.offsetX, e.offsetY); return; }
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    const sc = 1 / Math.min(canvas.clientWidth, canvas.clientHeight);
    if (ptrs.size === 2 && drag.pinch) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      S.zoom = Math.min(6, Math.max(0.5, drag.pinch.z * d / Math.max(10, drag.pinch.d)));
      S.pan[0] += (mx - drag.pinch.mx) * sc * 1.9 / S.zoom; S.pan[1] -= (my - drag.pinch.my) * sc * 1.9 / S.zoom;
      drag.pinch.mx = mx; drag.pinch.my = my;
    } else {
      const dx = e.offsetX - drag.x, dy = e.offsetY - drag.y;
      if (Math.hypot(e.offsetX - drag.x0, e.offsetY - drag.y0) > 4) drag.moved = true;
      if (!drag.moved) return;
      if (drag.pan) { S.pan[0] += dx * sc * 1.9 / S.zoom; S.pan[1] -= dy * sc * 1.9 / S.zoom; }
      else rotateBy(dx, dy);
    }
    drag.x = e.offsetX; drag.y = e.offsetY; requestDraw();
  });
  const end = e => {
    ptrs.delete(e.pointerId);
    if (!drag) return;
    if (ptrs.size > 0) { const [a] = [...ptrs.values()]; drag.x = a.x; drag.y = a.y; drag.pinch = null; return; }
    const click = !drag.moved && performance.now() - drag.t0 < 500 && e.type === 'pointerup';
    drag = null; requestDraw();
    if (click) { const hit = pickAt(e.offsetX, e.offsetY); clickPick(hit); }
  };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { if (!drag) setTip(null); });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => {
    e.preventDefault(); S.anim = null;
    S.zoom = Math.min(6, Math.max(0.5, S.zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015))));
    requestDraw();
  }, { passive: false });
  canvas.addEventListener('keydown', e => {
    const k = e.key; let used = true;
    if (k === 'ArrowLeft') rotateBy(-20, 0); else if (k === 'ArrowRight') rotateBy(20, 0); else if (k === 'ArrowUp') rotateBy(0, -20); else if (k === 'ArrowDown') rotateBy(0, 20);
    else if (k === '+' || k === '=') S.zoom = Math.min(6, S.zoom * 1.15); else if (k === '-' || k === '_') S.zoom = Math.max(0.5, S.zoom / 1.15);
    else if (k === '0') { flyTo(VIEWS.left.R, { zoom: 1 }); } else if (k === 'Escape') select(0); else used = false;
    if (used) { e.preventDefault(); S.anim = k === '0' ? S.anim : null; requestDraw(); }
  });
}

let hoverRaf = 0;
function hoverAt(x, y) {
  if (hoverRaf || S.anim || S.morph) return;
  hoverRaf = requestAnimationFrame(() => {
    hoverRaf = 0;
    if (matchMedia('(pointer: coarse)').matches) return;
    const hit = pickAt(x, y);
    if (!hit) { setTip(null); canvas.style.cursor = 'grab'; return; }
    if (hit.deep !== undefined) { const M = S.deep[hit.deep]; canvas.style.cursor = 'pointer'; setTip(`${DEEP[M.idx][1]} · ${SIDE[M.side]}`, x, y); return; }
    const L = labelAt(hit);
    canvas.style.cursor = L ? 'pointer' : 'grab';
    setTip(L ? `${L.name} · ${HEMI[hit.h]}` : null, x, y);
  });
}
function setTip(text, x, y) {
  const tip = $('#br-tip');
  if (!text) { tip.hidden = true; return; }
  tip.textContent = text; tip.hidden = false;
  const W = canvas.clientWidth; tip.style.left = Math.min(x + 14, W - tip.offsetWidth - 4) + 'px'; tip.style.top = (y + 16) + 'px';
}
function labelAt({ h, v }) { const atl = A[S.atlas], id = S.hemis[h][atl.arr][v]; return atl.labels.find(l => l.id === id) || null; }
function clickPick(hit) {
  if (!hit) { if (S.sel || S.deepSel) select(0); return; }
  if (hit.deep !== undefined) { const M = S.deep[hit.deep]; selectDeep(S.deepSel === M.idx + 1 ? 0 : M.idx + 1, M.side); return; }
  const L = labelAt(hit);
  if (!L) { status(S.atlas === 'none' ? 'Choose an atlas to label the surface.' : 'That part of the surface, on the inner wall between the hemispheres, has no label: there the cortex meets deeper structures that were cut away.'); select(0); return; }
  select(L.id === S.sel && hit.h === S.selHemi ? 0 : L.id, hit.h, false);
}

/* ---------------- selection and info ---------------- */
function select(id, hemi = S.selHemi, fly = false) {
  S.sel = id; S.selHemi = hemi; S.deepSel = 0;
  recolor(); renderList(); renderDeepList(); renderInfo();
  if (id && fly) flyToLabel(id, hemi);
}
function flyToLabel(id, hemi) {
  const atl = A[S.atlas];
  if (!S.show[hemi]) hemi = S.show[0] ? 0 : 1;
  const H = S.hemis[hemi], an = anchors(H, atl.arr)[id]; if (!an) return;
  const n = nrm(H, an.v);
  const medial = hemi === 0 ? n[0] > 0.45 : n[0] < -0.45;
  let note = '';
  if (medial && S.show[0] && S.show[1]) { setShow(hemi === 0 ? [true, false] : [false, true]); note = `It is on the inner (medial) surface, so the ${HEMI[1 - hemi]} hemisphere is hidden to show it. Use Both above to bring it back.`; }
  const st = stats(H, atl.arr)[id];
  if (st && st.deep / st.area > 0.7 && S.t < 0.5) note += (note ? ' ' : '') + 'Most of it is folded away inside sulci on the pial surface: inflate the brain to see all of it.';
  // Face the region, keeping the top of the brain up where possible.
  flyTo(lookFrom(n), { zoom: Math.max(S.zoom, 1) });
  status(note || ' ');
}
function selectDeep(i, side = S.deepSide, fly = false) {
  S.deepSel = i; S.deepSide = side;
  if (S.sel) { S.sel = 0; recolor(); renderList(); }
  renderDeepList(); renderInfo(); requestDraw();
  if (i && fly) {
    const ms = S.deep.filter(M => M.idx === i - 1 && deepVisible(M));
    if (ms.length) {
      // Turn toward the structure from the side it is on, slightly from above.
      const M = ms.find(m => m.side === side) || ms[0], c = M.box.lo.map((l, k) => (l + M.box.hi[k]) / 2);
      const back = Math.abs(c[0]) > 6 ? [Math.sign(c[0]), -0.25, 0.35] : DEEP[i - 1][0] === 'callosum' ? [1, 0, 0.2] : [0.8, -0.6, 0.2];
      flyTo(lookFrom(back), { zoom: Math.max(S.zoom, 1) });
    }
    if (S.cortex === 'solid') setCortex('clear');
  }
}
function areaText(a) { return a >= 100 ? `${(a / 100).toFixed(1)} cm²` : `${Math.round(a)} mm²`; }
function renderInfo() {
  if (!S.hemis) return;
  const box = $('#br-info'), atl = A[S.atlas];
  if (S.deepSel && S.deep) {
    const D = DEEP[S.deepSel - 1], ms = S.deep.filter(M => M.idx === S.deepSel - 1), [r, g, b] = D[3];
    const vol = side => ms.filter(M => M.side === side).reduce((a, M) => a + M.vol, 0) / 1000;
    const v = [0, 1, 2].map(vol), parts = [];
    if (v[0]) parts.push(`${v[0].toFixed(1)} cm³ on the left`); if (v[1]) parts.push(`${v[1].toFixed(1)} cm³ on the right`); if (v[2]) parts.push(`${v[2].toFixed(1)} cm³ ${parts.length ? 'on the midline' : 'in all'}`);
    box.innerHTML = `<h3><i class="br-sw" style="background:rgb(${r},${g},${b})"></i>${esc(D[1])}</h3>
      <p class="fr-note">${esc(DEEP_GROUPS.find(gr => gr[0] === D[2])[1])} · deep structure</p><p>${esc(D[4])}</p>
      <table class="fr-table"><tbody><tr><th>Volume</th><td>${esc(parts.join(', '))} (this average brain, so only roughly typical)</td></tr></tbody></table>
      <div class="fr-actions"><button type="button" id="br-go">Turn to it</button><button type="button" class="quiet" id="br-clear">Clear selection</button></div>`;
    $('#br-go').onclick = () => selectDeep(S.deepSel, S.deepSide, true);
    $('#br-clear').onclick = () => select(0);
    return;
  }
  if (!S.sel) {
    box.innerHTML = S.atlas === 'none'
      ? `<p class="fr-note">No labels: the shading alone shows the folding. Light gray is a gyrus (a ridge), dark gray a sulcus (a groove).</p>`
      : `<p class="fr-note">Click or tap a ${S.atlas === 'networks' ? 'network' : S.atlas === 'lobes' ? 'lobe' : 'region'} on the brain, or choose one from the list, to highlight it and read what it does.</p>`;
    return;
  }
  const L = atl.labels.find(l => l.id === S.sel), [s0, s1] = S.hemis.map(H => stats(H, atl.arr)[S.sel] || { area: 0, deep: 0, dk: {}, yeo: {} });
  const both = { area: s0.area + s1.area, deep: s0.deep + s1.deep, dk: {}, yeo: {} };
  for (const s of [s0, s1]) for (const k of ['dk', 'yeo']) for (const [i, a] of Object.entries(s[k])) both[k][i] = (both[k][i] || 0) + a;
  const tot = S.hemis.reduce((a, H) => a + stats(H, atl.arr).total.area, 0);
  const pct = x => `${Math.round(100 * x)}%`;
  const rows = [];
  const sub = S.atlas === 'regions' ? `${LOBES.find(l => l.key === L.group).name} · seen on the ${HEMI[S.selHemi]} hemisphere` : `Seen on the ${HEMI[S.selHemi]} hemisphere`;
  rows.push(['Surface area', `${areaText(s0.area)} on the left, ${areaText(s1.area)} on the right: ${pct(both.area / tot)} of the cortex in this atlas`]);
  rows.push(['In sulci', `${pct(both.deep / Math.max(1, both.area))} of it lies deeper than average, inside folds`]);
  const top = (obj, names, n) => Object.entries(obj).map(([i, a]) => [names[i - 1], a / both.area]).filter(([, f]) => f >= 0.05).sort((a, b) => b[1] - a[1]).slice(0, n);
  if (S.atlas !== 'networks') {
    const nets = top(both.yeo, NETWORKS.map(n => n[0]), 3);
    if (nets.length) rows.push(['Networks', nets.map(([n, f]) => `${n} ${pct(f)}`).join(', ')]);
  }
  if (S.atlas !== 'regions') {
    const regs = top(both.dk, REGIONS.map(r => shortName(r[0], r[1])), S.atlas === 'lobes' ? 12 : 6);
    if (regs.length) rows.push([S.atlas === 'lobes' ? 'Regions in it' : 'Largest regions', regs.map(([n, f]) => `${n} ${pct(f)}`).join(', ')]);
  }
  const [r, g, b] = L.color;
  box.innerHTML = `<h3><i class="br-sw" style="background:rgb(${r},${g},${b})"></i>${esc(L.name)}</h3>
    <p class="fr-note">${esc(sub)}</p><p>${esc(L.text)}</p>
    <table class="fr-table"><tbody>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
    <div class="fr-actions"><button type="button" id="br-go">Turn to face it</button><button type="button" class="quiet" id="br-clear">Clear selection</button></div>`;
  $('#br-go').onclick = () => flyToLabel(S.sel, S.selHemi);
  $('#br-clear').onclick = () => select(0);
}
function renderDeepList() {
  const box = $('#br-deep-list');
  if (!S.deepOn) { box.innerHTML = ''; return; }
  const btn = (D, i) => `<button type="button" data-i="${i + 1}" aria-pressed="${S.deepSel === i + 1}"><i class="br-sw" style="background:rgb(${D[3].join(',')})"></i>${esc(D[1])}</button>`;
  box.innerHTML = `<h4 class="br-deep-h">Deep structures</h4>` + DEEP_GROUPS.map(([g, name]) => `<h4>${esc(name)}</h4><div class="br-btns">${DEEP.map((D, i) => D[2] === g ? btn(D, i) : '').join('')}</div>`).join('');
  box.querySelectorAll('button').forEach(b => b.onclick = () => { const i = +b.dataset.i; selectDeep(i === S.deepSel ? 0 : i, S.show[0] ? 0 : 1, i !== S.deepSel); });
}
function renderList() {
  const atl = A[S.atlas], box = $('#br-list');
  if (!atl.labels.length) { box.innerHTML = ''; return; }
  const btn = L => { const [r, g, b] = L.color; return `<button type="button" data-id="${L.id}" aria-pressed="${L.id === S.sel}"><i class="br-sw" style="background:rgb(${r},${g},${b})"></i>${esc(L.short)}</button>`; };
  if (S.atlas === 'regions') {
    box.innerHTML = LOBES.map(lb => `<h4>${esc(lb.name)}</h4><div class="br-btns">${atl.labels.filter(L => L.group === lb.key).map(btn).join('')}</div>`).join('');
  } else box.innerHTML = `<div class="br-btns">${atl.labels.map(btn).join('')}</div>`;
  box.querySelectorAll('button').forEach(b => b.onclick = () => {
    const id = +b.dataset.id;
    if (id === S.sel) { select(0); return; }
    select(id, S.show[S.selHemi] ? S.selHemi : (S.show[0] ? 0 : 1), true);
  });
}

/* ---------------- controls ---------------- */
function status(msg, kind) { const el = $('#br-status'); el.textContent = msg; if (kind) el.dataset.kind = kind; else delete el.dataset.kind; }
function pressed(group, val) { document.querySelectorAll(`${group} button`).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === String(val)))); }
function syncMorphUI() {
  $('#br-morph').value = Math.round(S.t * 100); $('#br-morph-out').textContent = `${Math.round(S.t * 100)}%`;
  pressed('#br-surface', S.t === 0 ? 'pial' : S.t === 1 ? 'inflated' : '');
  if (S.t > 0.5 && /inflate the brain/.test($('#br-status').textContent)) status(' ');
}
function setCortex(c) { S.cortex = c; pressed('#br-cortex', c); requestDraw(); }
async function setDeep(on) {
  $('#br-deep-on').checked = on;
  if (on && !S.deep) {
    status('Loading the deep structures…');
    try { S.deep = await loadDeep(); status(' '); } catch (e) { status(`Could not load the deep structures (${e.message}).`, 'bad'); $('#br-deep-on').checked = false; return; }
  }
  S.deepOn = on; $('#br-cortex-box').hidden = !on;
  if (on && S.cortex === 'solid') setCortex('clear');
  if (!on) { S.deepSel = 0; renderInfo(); }
  if (on && S.t > 0.3) status('The deep structures stay where they are; the inflated cortex no longer fits around them. Switch to Pial to see them in place.');
  renderDeepList(); requestDraw();
}
function setShow(show) { S.show = show; pressed('#br-hemis', show[0] && show[1] ? 'both' : show[0] ? 'left' : 'right'); requestDraw(); }
function setAtlas(a) {
  S.atlas = a; S.sel = 0; pressed('#br-atlas', a);
  $('#br-atlas-src').textContent = A[a].source ? `Labels: ${A[a].source}.` : '';
  recolor(); renderList(); renderInfo();
}

function resize() {
  const wrap = $('#br-wrap'), w = wrap.clientWidth;
  const h = Math.round(Math.max(280, Math.min(w * (w < 520 ? 0.95 : 0.75), innerHeight * 0.68, 620)));
  const dpr = Math.min(2, devicePixelRatio || 1);
  if (canvas.style.height !== h + 'px') canvas.style.height = h + 'px';
  const W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
}

async function setLevel(level) {
  status(`Loading the ${level === 6 ? 'detailed' : 'standard'} surface…`);
  $('#br-detail').disabled = true;
  try {
    const hemis = await loadMesh(level);
    S.hemis?.forEach(freeGL);
    S.hemis = hemis; S.level = level; hemis.forEach(upload);
    recolor(); renderInfo();
    const nv = hemis[0].nv + hemis[1].nv, nf = hemis[0].nf + hemis[1].nf;
    status(`Showing fsaverage${level}: ${nv.toLocaleString()} points and ${nf.toLocaleString()} triangles.`);
  } catch (e) {
    status(`Could not load the brain surface (${e.message}). Check your connection and reload the page.`, 'bad');
  } finally { $('#br-detail').disabled = false; }
}

async function init() {
  try { setupGL(); } catch (e) { status(`${e.message} The viewer needs WebGL; try a recent version of Chrome, Firefox, Safari, or Edge.`, 'bad'); return; }
  COLORS = await (await fetch('brain/colors.json')).json();
  A = atlases();
  setupInput();
  $('#br-surface').addEventListener('click', e => { const v = e.target.closest('button')?.dataset.v; if (!v) return; morphTo(v === 'pial' ? 0 : 1); if (S.deepOn) status(v === 'pial' ? ' ' : 'The deep structures stay where they are; the inflated cortex no longer fits around them.'); });
  $('#br-morph').addEventListener('input', e => { S.morph = null; S.t = e.target.value / 100; syncMorphUI(); requestDraw(); });
  $('#br-hemis').addEventListener('click', e => { const v = e.target.closest('button')?.dataset.v; if (!v) return; setShow(v === 'both' ? [true, true] : v === 'left' ? [true, false] : [false, true]); if (v !== 'both') S.selHemi = v === 'left' ? 0 : 1; });
  $('#br-views').addEventListener('click', e => {
    const v = e.target.closest('button')?.dataset.v; if (!v) return;
    if (v === 'medial') {
      const h = S.show[0] && S.show[1] ? S.selHemi : S.show[0] ? 0 : 1;
      setShow(h === 0 ? [true, false] : [false, true]);
      flyTo(h === 0 ? VIEWS.right.R : VIEWS.left.R, { zoom: 1 });
      status(`The inner (medial) surface of the ${HEMI[h]} hemisphere, seen from the midline with the other hemisphere hidden.`);
    } else { flyTo(VIEWS[v].R, { zoom: 1 }); status(' '); }
  });
  $('#br-atlas').addEventListener('click', e => { const v = e.target.closest('button')?.dataset.v; if (v) setAtlas(v); });
  $('#br-deep-on').addEventListener('change', e => setDeep(e.target.checked));
  $('#br-cortex').addEventListener('click', e => { const v = e.target.closest('button')?.dataset.v; if (v) setCortex(v); });
  $('#br-names-on').addEventListener('change', e => { S.names = e.target.checked; S.names ? placeNames() : hideNames(); });
  $('#br-detail').addEventListener('change', e => setLevel(+e.target.value));
  $('#br-reset').addEventListener('click', () => { setShow([true, true]); setCortex('solid'); setDeep(false); morphTo(0); flyTo(VIEWS.left.R, { zoom: 1 }); select(0); status(' '); });
  new ResizeObserver(() => requestDraw()).observe($('#br-wrap'));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', requestDraw);
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); status('The graphics context was lost (the device may be low on memory). Reload the page to continue.', 'bad'); });

  const coarse = matchMedia('(pointer: coarse)').matches || innerWidth < 700;
  const level = coarse ? 5 : 6; $('#br-detail').value = String(level);
  pressed('#br-hemis', 'both'); pressed('#br-cortex', 'solid'); syncMorphUI(); setAtlas('regions');
  await setLevel(level);
  renderList(); renderInfo();
}
init();
