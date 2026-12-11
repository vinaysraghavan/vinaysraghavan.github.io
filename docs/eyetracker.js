/* Webcam eye tracker: camera → calibration → validation → recording → download.
   Everything runs in the viewer's browser. Video frames are never stored or sent anywhere;
   only the gaze samples the viewer chooses to download leave the page.

   Pipeline per video frame:
     MediaPipe Face Landmarker (478 landmarks incl. irises, head pose matrix, blink blendshapes)
     → features: iris position inside each eye (normalized by eye width, roll-invariant), eyelid opening, head pose
     → personal mapping to screen pixels, fitted during calibration (ridge regression, quadratic in eye position,
       linear in head pose, regularization chosen by leave-one-point-out cross-validation)
     → One Euro filter for a smoothed gaze trace (raw values are kept too). */

const MP_VERSION = '1.3.0';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const $ = s => document.querySelector(s);
const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const range = n => Array.from({ length: n }, (_, i) => i);
const r1 = v => (v == null || !Number.isFinite(v) ? '' : Math.round(v * 10) / 10);
const r4 = v => (v == null || !Number.isFinite(v) ? '' : Math.round(v * 1e4) / 1e4);
function quantile(a, q) { const b = [...a].sort((x, y) => x - y); return b[clamp(Math.floor(q * (b.length - 1)), 0, b.length - 1)]; }
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function shuffle(a, r = Math.random) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const css = name => getComputedStyle(document.body).getPropertyValue(name).trim();

/* ——— State ——— */
const S = {
  landmarker: null, stream: null, running: false, lastTs: 0, lastVT: -1,
  frameTimes: [], latest: null,      // latest processed sample
  consumer: null,                    // function(sample) used by calibration / validation / recording
  model: null, calib: null,          // fitted mapping and its metadata
  recordings: [], nextId: 1, unsaved: false,
  image: null,                       // { img, name, url } for free viewing
  abort: false,
};
const ABORT = new Error('aborted');

/* ——— Small linear-algebra helpers ——— */
function solve(A, B) { // Gauss–Jordan with partial pivoting; A is n×n, B is n×k
  const n = A.length, k = B[0].length, M = A.map((row, i) => [...row, ...B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = Math.abs(M[c][c]) < 1e-12 ? 1e-12 : M[c][c];
    for (let j = c; j < n + k; j++) M[c][j] /= d;
    for (let r = 0; r < n; r++) if (r !== c && M[r][c]) { const f = M[r][c]; for (let j = c; j < n + k; j++) M[r][j] -= f * M[c][j]; }
  }
  return M.map(row => row.slice(n));
}

/* ——— Features from one Face Landmarker result ——— */
// Eye landmarks (MediaPipe face mesh): corners left→right in the image, upper and lower lid.
const EYES = { a: { c0: 33, c1: 133, top: 159, bot: 145 }, b: { c0: 362, c1: 263, top: 386, bot: 374 } };
const IRIS = [468, 473];
// Minimum spread used when standardizing each feature, so tiny jitter is never amplified.
const BASE_NAMES = ['eye_x', 'eye_y', 'eye_open', 'head_x', 'head_y', 'head_z', 'head_yaw', 'head_pitch'];
const SD_FLOOR = [0.004, 0.004, 0.01, 0.3, 0.3, 0.5, 0.01, 0.01];

function extract(res, W, H) {
  const L = res.faceLandmarks && res.faceLandmarks[0];
  if (!L || L.length < 478) return null;
  const P = i => [L[i].x * W, L[i].y * H];
  const irisC = IRIS.map(P);
  const eye = e => {
    const a = P(e.c0), b = P(e.c1), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const w = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / w, (b[1] - a[1]) / w], v = [-u[1], u[0]];
    // use whichever iris center lies nearer this eye (robust to the landmark ordering)
    const c = Math.hypot(irisC[0][0] - m[0], irisC[0][1] - m[1]) < Math.hypot(irisC[1][0] - m[0], irisC[1][1] - m[1]) ? irisC[0] : irisC[1];
    const d = [c[0] - m[0], c[1] - m[1]], t = P(e.top), bt = P(e.bot);
    return { x: (d[0] * u[0] + d[1] * u[1]) / w, y: (d[0] * v[0] + d[1] * v[1]) / w, open: Math.hypot(t[0] - bt[0], t[1] - bt[1]) / w, m, w, iris: c };
  };
  // "a" is the eye on the image's left (the viewer's right eye in an unmirrored camera image).
  const ea = eye(EYES.a), eb = eye(EYES.b);
  let head;
  const mtx = res.facialTransformationMatrixes && res.facialTransformationMatrixes[0] && res.facialTransformationMatrixes[0].data;
  if (mtx && mtx.length === 16) {
    // 4×4 pose matrix; MediaPipe stores it column-major (translation in elements 12–14). Detect the layout to be safe.
    const colMajor = Math.abs(mtx[12]) + Math.abs(mtx[13]) + Math.abs(mtx[14]) >= Math.abs(mtx[3]) + Math.abs(mtx[7]) + Math.abs(mtx[11]);
    const T = colMajor ? [mtx[12], mtx[13], mtx[14]] : [mtx[3], mtx[7], mtx[11]];
    const F = colMajor ? [mtx[8], mtx[9]] : [mtx[2], mtx[6]];   // face's forward axis, x and y components
    head = { x: T[0], y: T[1], z: T[2], yaw: Math.asin(clamp(F[0], -1, 1)), pitch: Math.asin(clamp(F[1], -1, 1)) };
  } else { // fallback: position and size of the eyes in the image
    const iod = Math.hypot(eb.m[0] - ea.m[0], eb.m[1] - ea.m[1]) || 1;
    head = { x: (ea.m[0] + eb.m[0]) / 2 / W * 30, y: (ea.m[1] + eb.m[1]) / 2 / H * 30, z: -6000 / iod, yaw: 0, pitch: 0 };
  }
  let blink = false;
  const bs = res.faceBlendshapes && res.faceBlendshapes[0] && res.faceBlendshapes[0].categories;
  if (bs) {
    const g = n => (bs.find(c => c.categoryName === n) || { score: 0 }).score;
    blink = (g('eyeBlinkLeft') + g('eyeBlinkRight')) / 2 > 0.45;
  }
  return {
    ea, eb, head, blink,
    base: [(ea.x + eb.x) / 2, (ea.y + eb.y) / 2, (ea.open + eb.open) / 2, head.x, head.y, head.z, head.yaw, head.pitch],
    iod: Math.hypot(eb.m[0] - ea.m[0], eb.m[1] - ea.m[1]) / W,
    center: [(ea.m[0] + eb.m[0]) / 2 / W, (ea.m[1] + eb.m[1]) / 2 / H],
  };
}

/* ——— Gaze model: ridge regression ——— */
const design = z => { const [ex, ey, op, ...h] = z; return [ex, ey, ex * ex, ey * ey, ex * ey, op, ...h]; };
function fitModel(samples, lambda) {
  const B = samples.map(s => s.base), m = B[0].length, n = B.length;
  const mu = range(m).map(j => mean(B.map(r => r[j])));
  const sd = range(m).map(j => Math.max(Math.sqrt(mean(B.map(r => (r[j] - mu[j]) ** 2))), SD_FLOOR[j]));
  const Z = B.map(r => design(r.map((v, j) => (v - mu[j]) / sd[j])));
  const p = Z[0].length, cm = range(p).map(j => mean(Z.map(r => r[j])));
  const X = Z.map(r => r.map((v, j) => v - cm[j]));
  const yx = mean(samples.map(s => s.tx)), yy = mean(samples.map(s => s.ty));
  const A = range(p).map(i => range(p).map(j => X.reduce((acc, r) => acc + r[i] * r[j], 0) + (i === j ? lambda * n : 0)));
  const rhs = range(p).map(i => [X.reduce((acc, r, k) => acc + r[i] * (samples[k].tx - yx), 0), X.reduce((acc, r, k) => acc + r[i] * (samples[k].ty - yy), 0)]);
  return { mu, sd, cm, beta: solve(A, rhs), yx, yy, lambda };
}
function predict(M, base) {
  const z = design(base.map((v, j) => (v - M.mu[j]) / M.sd[j]));
  let x = M.yx, y = M.yy;
  z.forEach((v, j) => { const c = v - M.cm[j]; x += c * M.beta[j][0]; y += c * M.beta[j][1]; });
  return [x, y];
}
function trainModel(samples) {
  const pts = [...new Set(samples.map(s => s.pt))];
  let best = null;
  for (const lam of [0.001, 0.01, 0.1, 1, 10, 100]) {   // leave-one-point-out cross-validation
    const errs = pts.map(p => {
      const train = samples.filter(s => s.pt !== p), test = samples.filter(s => s.pt === p);
      const M = fitModel(train, lam), pr = test.map(s => predict(M, s.base));
      return Math.hypot(mean(pr.map(q => q[0])) - test[0].tx, mean(pr.map(q => q[1])) - test[0].ty);
    });
    const e = mean(errs);
    if (!best || e < best.err) best = { lam, err: e };
  }
  let M = fitModel(samples, best.lam);
  const res = samples.map(s => { const q = predict(M, s.base); return Math.hypot(q[0] - s.tx, q[1] - s.ty); });
  const cut = quantile(res, 0.9), kept = samples.filter((_, i) => res[i] <= cut);   // drop the worst 10% of frames
  M = fitModel(kept, best.lam);
  M.cvError = best.err; M.nSamples = kept.length;
  return M;
}

/* ——— One Euro filter (Casiez, Roussel & Vogel 2012) ——— */
class OneEuro {
  constructor(minCutoff = 0.8, beta = 0.005, dCutoff = 1) { Object.assign(this, { minCutoff, beta, dCutoff }); this.reset(); }
  reset() { this.t = null; }
  static a(cutoff, dt) { return 1 / (1 + 1 / (2 * Math.PI * cutoff * dt)); }
  filter(v, t) {
    if (this.t == null) { this.t = t; this.x = v; this.dx = 0; return v; }
    const dt = Math.max((t - this.t) / 1000, 1e-3); this.t = t;
    const ad = OneEuro.a(this.dCutoff, dt);
    this.dx = ad * ((v - this.x) / dt) + (1 - ad) * this.dx;
    const a = OneEuro.a(this.minCutoff + this.beta * Math.abs(this.dx), dt);
    this.x = a * v + (1 - a) * this.x;
    return this.x;
  }
}

/* ——— Camera and tracking loop ——— */
const ui = {};
function status(msg, kind = '') { ui.status.textContent = msg; ui.status.dataset.kind = kind; }

async function loadModel() {
  if (S.landmarker) return S.landmarker;
  status('Loading the face-tracking model (about 4 MB, once)…');
  const vision = await import(`${MP_BASE}/vision_bundle.mjs`);
  const files = await vision.FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
  const opts = delegate => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
  });
  try { S.landmarker = await vision.FaceLandmarker.createFromOptions(files, opts('GPU')); }
  catch (e) { S.landmarker = await vision.FaceLandmarker.createFromOptions(files, opts('CPU')); }
  return S.landmarker;
}

async function startCamera() {
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    status('This browser cannot use the webcam here. Open the page over https in a current browser.', 'bad'); return;
  }
  ui.start.disabled = true;
  try {
    await loadModel();
    status('Asking for permission to use your camera…');
    S.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    ui.video.srcObject = S.stream;
    await ui.video.play();
    S.running = true;
    ui.app.dataset.camera = 'on';
    status('Camera on. Position your face in the frame.');
    updateCalibUI();
    S.stream.getVideoTracks()[0].addEventListener('ended', stopCamera);
    tick();
  } catch (e) {
    ui.start.disabled = false;
    const msg = e && e.name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access for this site in your browser settings, then try again.'
      : e && e.name === 'NotFoundError' ? 'No camera was found.'
      : e && e.name === 'NotReadableError' ? 'The camera is in use by another application.'
      : `Could not start: ${e && e.message ? e.message : e}. Check your connection (the model is downloaded once) and try again.`;
    status(msg, 'bad');
  }
}

function stopCamera() {
  S.running = false;
  if (S.stream) S.stream.getTracks().forEach(t => t.stop());
  S.stream = null; ui.video.srcObject = null; S.latest = null;
  ui.app.dataset.camera = 'off'; ui.start.disabled = false;
  status('Camera off.');
  drawPreview(null);
  updateCalibUI();
}

function schedule() {
  if (!S.running) return;
  if (ui.video.requestVideoFrameCallback) ui.video.requestVideoFrameCallback(tick);
  else requestAnimationFrame(tick);
}

function tick() {
  if (!S.running) return;
  const v = ui.video;
  if (v.readyState >= 2 && v.currentTime !== S.lastVT && S.landmarker) {
    S.lastVT = v.currentTime;
    const ts = Math.max(performance.now(), S.lastTs + 1);
    S.lastTs = ts;
    let res = null;
    try { res = S.landmarker.detectForVideo(v, ts); } catch (e) { res = null; }
    const f = res ? extract(res, v.videoWidth, v.videoHeight) : null;
    const sample = { t: ts, f, face: !!f, blink: !!(f && f.blink) };
    sample.valid = sample.face && !sample.blink;
    S.latest = sample;
    S.frameTimes.push(ts); if (S.frameTimes.length > 60) S.frameTimes.shift();
    if (S.consumer) S.consumer(sample);
    if (!S.staging) drawPreview(sample);
  }
  schedule();
}

function fps() { const t = S.frameTimes; return t.length > 5 ? (1000 * (t.length - 1)) / (t[t.length - 1] - t[0]) : 0; }

/* ——— Camera preview with positioning guidance ——— */
let lumaCanvas = null, lastLuma = 128, lumaCount = 0;
function brightness() {
  if (++lumaCount % 15) return lastLuma;
  lumaCanvas = lumaCanvas || Object.assign(document.createElement('canvas'), { width: 32, height: 18 });
  const c = lumaCanvas.getContext('2d', { willReadFrequently: true });
  c.drawImage(ui.video, 0, 0, 32, 18);
  const d = c.getImageData(0, 0, 32, 18).data;
  let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return (lastLuma = s / (d.length / 4));
}

function drawPreview(sample) {
  const cv = ui.preview, v = ui.video;
  const w = cv.clientWidth, h = Math.round(w * (v.videoHeight && v.videoWidth ? v.videoHeight / v.videoWidth : 9 / 16));
  const dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px'; }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = css('--bg-soft') || '#eee'; ctx.fillRect(0, 0, w, h);
  if (!sample || !v.videoWidth) { setChecks(null); return; }
  ctx.save(); ctx.translate(w, 0); ctx.scale(-1, 1); ctx.drawImage(v, 0, 0, w, h); ctx.restore();   // mirror, like a mirror
  // face guide
  ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.setLineDash([6, 5]); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.ellipse(w / 2, h * 0.47, w * 0.17, h * 0.36, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  const f = sample.f, sx = w / v.videoWidth, sy = h / v.videoHeight, X = x => w - x * sx, Y = y => y * sy;
  if (f) {
    for (const e of [f.ea, f.eb]) {
      ctx.strokeStyle = css('--c2') || '#2f7a87'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(X(e.iris[0]), Y(e.iris[1]), Math.max(3, e.w * sx * 0.22), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = css('--accent') || '#b5562f';
      ctx.beginPath(); ctx.arc(X(e.iris[0]), Y(e.iris[1]), 2, 0, Math.PI * 2); ctx.fill();
    }
  }
  setChecks(sample);
}

function setChecks(sample) {
  const f = sample && sample.f, luma = sample ? brightness() : null;
  const set = (k, ok, text) => { const li = ui.checks[k]; li.dataset.ok = ok == null ? '' : ok ? 'yes' : 'no'; li.querySelector('span').textContent = text; };
  if (!sample) { ['face', 'dist', 'center', 'light'].forEach(k => set(k, null, '—')); ui.calibrate.disabled = true; return; }
  set('face', !!f, f ? 'Face found' : 'No face found: look at the screen, with your whole face in view');
  if (f) {
    set('dist', f.iod >= 0.08 && f.iod <= 0.26, f.iod < 0.08 ? 'Move a little closer' : f.iod > 0.26 ? 'Move a little farther away' : 'Distance looks good');
    const [cx, cy] = f.center, ok = cx > 0.3 && cx < 0.7 && cy > 0.22 && cy < 0.65;
    set('center', ok, ok ? 'Face centered' : 'Center your face in the oval');
  } else { set('dist', null, '—'); set('center', null, '—'); }
  set('light', luma > 55 && luma < 225, luma <= 55 ? 'Too dark: add light in front of you' : luma >= 225 ? 'Too bright or backlit' : 'Lighting looks good');
  ui.calibrate.disabled = !f;
  const rate = fps();
  ui.fps.textContent = `${Math.round(rate)} frames/s`;
  ui.slow.hidden = !(rate > 0 && rate < 12 && S.frameTimes.length > 30);
  ui.slow.textContent = `Tracking is running slowly (${Math.round(rate)} frames a second), which lowers accuracy. Closing other tabs or apps may help.`;
}

/* ——— Full-screen stage for calibration, validation, and recording ——— */
const stage = { el: null, cv: null, msg: null, draw: null, raf: 0, W: 0, H: 0 };
async function enterStage() {
  S.abort = false; S.staging = true;
  stage.el.hidden = false; document.body.classList.add('et-staging');
  try { if (stage.el.requestFullscreen) await stage.el.requestFullscreen({ navigationUI: 'hide' }); } catch (e) { /* fall back to a full-window overlay */ }
  await new Promise(r => setTimeout(r, 350));
  sizeStage();
  const loop = () => { renderStage(); stage.raf = requestAnimationFrame(loop); };
  cancelAnimationFrame(stage.raf); loop();
}
function exitStage() {
  S.staging = false; S.consumer = null; stage.draw = null;
  cancelAnimationFrame(stage.raf);
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  stage.el.hidden = true; document.body.classList.remove('et-staging');
  stageMessage('');
  stage.buttons.replaceChildren();
}
function sizeStage() {
  const dpr = window.devicePixelRatio || 1;
  stage.W = stage.el.clientWidth; stage.H = stage.el.clientHeight;
  stage.cv.width = Math.round(stage.W * dpr); stage.cv.height = Math.round(stage.H * dpr);
}
function renderStage() {
  const ctx = stage.cv.getContext('2d'), dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = css('--bg') || '#f7f1e8'; ctx.fillRect(0, 0, stage.W, stage.H);
  if (stage.draw) stage.draw(ctx, performance.now());
}
function stageMessage(html, layout = '') {
  stage.text.innerHTML = html; stage.msg.hidden = !html; stage.el.dataset.layout = html ? layout : '';
}
function stageButtons(list) {
  stage.buttons.replaceChildren(...list.map(([label, fn, primary]) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
    if (primary) b.className = 'primary';
    b.addEventListener('click', fn); return b;
  }));
  const first = stage.buttons.querySelector('.primary') || stage.buttons.firstChild; if (first) first.focus();
}
const wait = ms => new Promise((res, rej) => { const t0 = performance.now(); const chk = () => { if (S.abort) rej(ABORT); else if (performance.now() - t0 >= ms) res(); else setTimeout(chk, 16); }; chk(); });
const waitStart = () => new Promise((res, rej) => {
  const onKey = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); done(); } };
  const onClick = () => done();
  const chk = setInterval(() => { if (S.abort) { cleanup(); rej(ABORT); } }, 50);
  function cleanup() { clearInterval(chk); window.removeEventListener('keydown', onKey); stage.cv.removeEventListener('click', onClick); }
  function done() { cleanup(); res(); }
  window.addEventListener('keydown', onKey); stage.cv.addEventListener('click', onClick);
});

function drawTarget(ctx, x, y, scale = 1) {
  const R = 14 * scale;
  ctx.fillStyle = css('--accent') || '#b5562f';
  ctx.beginPath(); ctx.arc(x, y, Math.max(R, 4), 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = css('--bg') || '#fff';
  ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
}

/* Show a sequence of targets and collect valid samples at each. Returns [{x, y, samples}]. */
async function runTargets(points, { settle = 600, collect = 900, move = 450, minValid = 6 } = {}) {
  const out = [];
  let px = stage.W / 2, py = stage.H / 2;
  for (const [x, y] of points) {
    let tries = 0, got = [];
    while (true) {
      const fromX = px, fromY = py, t0 = performance.now();
      let collecting = false, cStart = 0;
      stage.draw = (ctx, now) => {
        const t = now - t0;
        if (t < move) { const k = 0.5 - 0.5 * Math.cos(Math.PI * t / move); drawTarget(ctx, fromX + (x - fromX) * k, fromY + (y - fromY) * k, 0.8); }
        else if (!collecting) drawTarget(ctx, x, y, 1 + 0.25 * Math.sin((t - move) / 90));
        else drawTarget(ctx, x, y, 1 - 0.7 * clamp((now - cStart) / collect, 0, 1));   // shrinks while collecting
      };
      await wait(move + settle);
      got = []; collecting = true; cStart = performance.now();
      S.consumer = s => { if (s.valid) got.push(s); };
      await wait(collect);
      // on slow devices, keep collecting (up to 3× longer) until there are enough frames
      for (let extra = 0; got.length < minValid && extra < 2 * collect; extra += 100) await wait(100);
      S.consumer = null;
      px = x; py = y;
      if (got.length >= minValid || ++tries > 1) break;
      stageMessage('<p>I couldn’t see your eyes clearly. Look at the dot again.</p>');
      await wait(900); stageMessage('');
    }
    if (got.length < minValid) throw new Error('lost');
    out.push({ x, y, samples: got });
  }
  return out;
}

const CAL_GRID = [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0.5, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
const VAL_GRID = [[0.5, 0.5], [0.15, 0.35], [0.85, 0.35], [0.35, 0.85], [0.65, 0.15]];
const toScreen = ([u, v]) => { const m = Math.max(40, 0.06 * Math.min(stage.W, stage.H)); return [m + u * (stage.W - 2 * m), m + v * (stage.H - 2 * m)]; };

async function calibrate() {
  if (!S.running) return;
  await enterStage();
  try {
    await calibrationSession();
  } catch (e) {
    if (e !== ABORT) status(e.message === 'lost' ? 'Calibration stopped: your eyes were not visible. Check the camera preview and try again.' : `Calibration failed: ${e.message}`, 'bad');
  } finally {
    exitStage();
    updateCalibUI();
  }
}

/* Runs inside the stage, so recalibrating keeps the same full-screen session (and screen size). */
async function calibrationSession() {
  while (true) {
    stage.draw = (ctx) => drawTarget(ctx, stage.W / 2, stage.H / 2, 1);
    stageMessage(`<h2>Calibration</h2><p>Keep your head still and follow the orange dot with your eyes, until it shrinks away.
      There are ${CAL_GRID.length} dots, then ${VAL_GRID.length} more to check accuracy. It takes about 40 seconds.</p>
      <p><b>Press the space bar or click to begin.</b> Press Esc to cancel.</p>`);
    await waitStart(); stageMessage('');
    const cal = await runTargets(shuffle(CAL_GRID).map(toScreen));
    const samples = cal.flatMap((p, i) => p.samples.map(s => ({ base: s.f.base, tx: p.x, ty: p.y, pt: i })));
    const model = trainModel(samples);
    stageMessage('<p>Now a few more dots, to measure accuracy.</p>'); await wait(1200); stageMessage('');
    const val = await runTargets(shuffle(VAL_GRID).map(toScreen), { settle: 700, collect: 1100 });
    const vres = val.map(p => {
      const pr = p.samples.map(s => predict(model, s.f.base)), mx = mean(pr.map(q => q[0])), my = mean(pr.map(q => q[1]));
      const prec = Math.sqrt(mean(pr.map(q => (q[0] - mx) ** 2 + (q[1] - my) ** 2)));
      return { target_x: r1(p.x), target_y: r1(p.y), mean_x: r1(mx), mean_y: r1(my), error_px: r1(Math.hypot(mx - p.x, my - p.y)), precision_px: r1(prec), n: p.samples.length };
    });
    const acc = mean(vres.map(v => v.error_px)), prec = mean(vres.map(v => v.precision_px)), diag = Math.hypot(stage.W, stage.H);
    const quality = acc < 0.05 * diag ? 'good' : acc < 0.1 * diag ? 'fair' : 'poor';
    S.model = model;
    S.calib = {
      time: new Date().toISOString(), viewport_w: stage.W, viewport_h: stage.H, points: cal.length,
      lambda: model.lambda, cv_error_px: r1(model.cvError), accuracy_px: r1(acc), precision_px: r1(prec),
      accuracy_pct_of_diagonal: r1(100 * acc / diag), quality, validation: vres,
      samples: samples.map(s => ({ point: s.pt, target_x: r1(s.tx), target_y: r1(s.ty), features: s.base.map(r4) })),
      feature_names: BASE_NAMES,
    };
    // show the result on the stage
    stage.draw = ctx => {
      for (const v of vres) {
        ctx.strokeStyle = css('--ink-soft') || '#666'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(v.target_x - 9, v.target_y); ctx.lineTo(v.target_x + 9, v.target_y); ctx.moveTo(v.target_x, v.target_y - 9); ctx.lineTo(v.target_x, v.target_y + 9); ctx.stroke();
        ctx.strokeStyle = css('--accent') || '#b5562f'; ctx.beginPath(); ctx.moveTo(v.target_x, v.target_y); ctx.lineTo(v.mean_x, v.mean_y); ctx.stroke();
        ctx.fillStyle = css('--accent') || '#b5562f'; ctx.beginPath(); ctx.arc(v.mean_x, v.mean_y, 5, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 0.35; ctx.lineWidth = 1; ctx.strokeStyle = css('--accent') || '#b5562f';   // ring = jitter (spread of samples)
        ctx.beginPath(); ctx.arc(v.mean_x, v.mean_y, Math.max(v.precision_px, 6), 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
      }
    };
    const verdict = { good: 'Good: ready to record.', fair: 'Fair: usable for where on the screen you look, not for fine detail. Recalibrating may help.', poor: 'Poor: try better lighting, sit centered, keep your head still, and recalibrate.' }[quality];
    stageMessage(`<h2>Calibration ${quality}</h2>
      <p>Average error <b>${Math.round(acc)} px</b> (${(100 * acc / diag).toFixed(1)}% of the screen diagonal) ·
      jitter ${Math.round(prec)} px. Crosses are targets; dots are where the tracker thought you looked, and rings show how much its estimates wavered.</p><p>${verdict}</p>`, 'corner');
    const again = await new Promise(res => stageButtons([['Recalibrate', () => res(true)], ['Done', () => res(false), true]]));
    stage.buttons.replaceChildren(); stageMessage('');
    if (!again) return;
  }
}

function updateCalibUI() {
  const c = S.calib;
  ui.app.dataset.calibrated = c ? 'yes' : 'no';
  ui.calibInfo.innerHTML = c
    ? `Calibrated ${new Date(c.time).toLocaleTimeString()} · average error <b>${Math.round(c.accuracy_px)} px</b> (${c.quality}) · screen ${c.viewport_w} × ${c.viewport_h} px`
    : 'Not calibrated yet.';
  ui.record.disabled = !c || !S.running;
}

/* ——— Recording ——— */
function dotScript(W, H, seed) {
  const r = mulberry32(seed), m = Math.max(60, 0.1 * Math.min(W, H)), fix = [];
  for (let i = 0; i < 10; i++) fix.push([m + r() * (W - 2 * m), m + r() * (H - 2 * m)]);
  const FIX = 1500, PURSUIT = 12000, total = fix.length * FIX + PURSUIT;
  return {
    total,
    at(t) {
      if (t < fix.length * FIX) { const i = Math.floor(t / FIX); return { x: fix[i][0], y: fix[i][1], phase: 'fixation', since: t - i * FIX }; }
      const u = (t - fix.length * FIX) / 1000;
      return { x: W / 2 + (W / 2 - m) * Math.sin(2 * Math.PI * 0.1 * u), y: H / 2 + (H / 2 - m) * Math.sin(2 * Math.PI * 0.15 * u + Math.PI / 4), phase: 'pursuit', since: 0 };
    },
  };
}

function containRect(iw, ih, W, H) { const s = Math.min(W / iw, H / ih); return { x: (W - iw * s) / 2, y: (H - ih * s) / 2, w: iw * s, h: ih * s }; }

async function record() {
  if (!S.model || !S.running) return;
  const mode = ui.app.querySelector('input[name="et-mode"]:checked').value;
  const showGaze = ui.showGaze.checked, durSel = +ui.duration.value;
  await enterStage();
  const rec = { id: S.nextId, mode, rows: [], created: new Date().toISOString() };
  try {
    if (Math.abs(stage.W - S.calib.viewport_w) > 4 || Math.abs(stage.H - S.calib.viewport_h) > 4) {
      stageMessage(`<h2>Screen size changed</h2><p>You calibrated at ${S.calib.viewport_w} × ${S.calib.viewport_h} px, but the screen is now ${stage.W} × ${stage.H} px.
        Pixel coordinates would be wrong, so please recalibrate.</p>`);
      const recal = await new Promise(res => stageButtons([['Cancel', () => res(false)], ['Recalibrate now', () => res(true), true]]));
      stage.buttons.replaceChildren(); stageMessage('');
      if (recal) await calibrationSession();
      return;
    }
    const W = stage.W, H = stage.H;
    let imgRect = null;
    if (mode === 'free' && S.image) imgRect = containRect(S.image.img.naturalWidth, S.image.img.naturalHeight, W, H);
    const script = mode === 'dot' ? dotScript(W, H, rec.id * 101) : null;
    const duration = script ? script.total : durSel > 0 ? durSel * 1000 : Infinity;
    const fx = new OneEuro(), fy = new OneEuro();
    let gaze = null, lastValid = -1e9, lastFace = performance.now(), t0 = 0, started = false;

    const background = ctx => { if (imgRect) ctx.drawImage(S.image.img, imgRect.x, imgRect.y, imgRect.w, imgRect.h); };
    stage.draw = ctx => { background(ctx); };
    stageMessage(mode === 'dot'
      ? '<h2>Follow the dot</h2><p>Look at the dot wherever it goes: first it jumps between places, then it glides. Keep your head still. It takes about 27 seconds.</p><p><b>Press the space bar or click to start.</b> Esc stops at any time.</p>'
      : `<h2>Free viewing</h2><p>Look wherever you like${imgRect ? ' on the image' : ''}. Keep your head still.
         ${Number.isFinite(duration) ? `Recording lasts ${durSel} seconds.` : 'Press Esc to stop.'}</p><p><b>Press the space bar or click to start.</b></p>`);
    await waitStart(); stageMessage('');

    S.consumer = s => {
      if (!started) return;
      const t = s.t - t0; if (t < 0) return;
      const row = { t, face: s.face ? 1 : 0, blink: s.blink ? 1 : 0, valid: s.valid ? 1 : 0, f: s.f };
      if (s.face) lastFace = s.t;
      if (s.valid) {
        const [xr, yr] = predict(S.model, s.f.base);
        if (s.t - lastValid > 250) { fx.reset(); fy.reset(); }
        lastValid = s.t;
        row.xr = xr; row.yr = yr; row.x = fx.filter(xr, s.t); row.y = fy.filter(yr, s.t);
        gaze = [row.x, row.y];
      }
      if (script) { const g = script.at(t); row.tx = g.x; row.ty = g.y; row.phase = g.phase; row.since = g.since; }
      if (imgRect && row.x != null) {
        const u = (row.x - imgRect.x) / imgRect.w, v = (row.y - imgRect.y) / imgRect.h;
        if (u >= 0 && u <= 1 && v >= 0 && v <= 1) { row.ix = u * S.image.img.naturalWidth; row.iy = v * S.image.img.naturalHeight; }
      }
      rec.rows.push(row);
    };
    t0 = performance.now(); started = true;
    stage.draw = (ctx, now) => {
      background(ctx);
      const t = now - t0;
      if (script) { const g = script.at(Math.min(t, script.total - 1)); drawTarget(ctx, g.x, g.y, 0.75); }
      if (showGaze && gaze) { ctx.strokeStyle = css('--c2') || '#2f7a87'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(gaze[0], gaze[1], 18, 0, Math.PI * 2); ctx.stroke(); }
      ctx.fillStyle = css('--ink-soft') || '#777'; ctx.font = '13px system-ui, sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(`● ${(t / 1000).toFixed(0)} s · Esc to stop`, stage.W - 14, 22);
      if (now - lastFace > 600) { ctx.textAlign = 'center'; ctx.fillStyle = css('--accent') || '#b5562f'; ctx.fillText('Can’t see your face', stage.W / 2, 24); }
    };
    await wait(duration).catch(e => { if (e !== ABORT) throw e; });
    S.consumer = null;
    rec.duration = Math.min(performance.now() - t0, duration);
    rec.screen = { viewport_w: W, viewport_h: H, screen_w: screen.width, screen_h: screen.height, device_pixel_ratio: window.devicePixelRatio || 1, fullscreen: !!document.fullscreenElement };
    rec.image = imgRect ? { name: S.image.name, natural_w: S.image.img.naturalWidth, natural_h: S.image.img.naturalHeight, rect: { x: r1(imgRect.x), y: r1(imgRect.y), w: r1(imgRect.w), h: r1(imgRect.h) }, url: S.image.url } : null;
    rec.calib = S.calib;
    rec.fps = fps();
    if (rec.rows.length > 3) { finalize(rec); S.nextId++; S.recordings.unshift(rec); S.unsaved = true; }
    else status('Nothing was recorded: no camera frames arrived. Check that the camera is still on.', 'bad');
  } catch (e) {
    if (e !== ABORT) status(e.message === 'lost' ? 'Calibration stopped: your eyes were not visible.' : `Recording failed: ${e.message}`, 'bad');
  } finally {
    exitStage();
    updateCalibUI();
    renderRecordings(rec.id);
  }
}

function finalize(rec) {
  const n = rec.rows.length, valid = rec.rows.filter(r => r.valid).length;
  rec.stats = { samples: n, duration_s: Math.round(rec.duration) / 1000, rate_hz: Math.round((10 * n) / (rec.duration / 1000)) / 10, valid_pct: Math.round((1000 * valid) / n) / 10 };
  if (rec.mode === 'dot') {
    const fixErr = rec.rows.filter(r => r.valid && r.phase === 'fixation' && r.since > 400).map(r => Math.hypot(r.x - r.tx, r.y - r.ty));
    const purErr = rec.rows.filter(r => r.valid && r.phase === 'pursuit').map(r => Math.hypot(r.x - r.tx, r.y - r.ty));
    rec.stats.fixation_error_px = fixErr.length ? Math.round(quantile(fixErr, 0.5)) : null;
    rec.stats.pursuit_error_px = purErr.length ? Math.round(quantile(purErr, 0.5)) : null;
  }
}

/* ——— Export ——— */
const COLUMNS = [
  ['t_ms', 'Time since the recording started (ms), at the moment the camera frame was processed'],
  ['x_px', 'Gaze x (CSS pixels from the left edge of the screen), smoothed with a One Euro filter; empty when invalid'],
  ['y_px', 'Gaze y (CSS pixels from the top edge of the screen), smoothed; empty when invalid'],
  ['x_raw_px', 'Gaze x before smoothing'],
  ['y_raw_px', 'Gaze y before smoothing'],
  ['valid', '1 if a face was found and the eyes were open'],
  ['face', '1 if a face was found in the frame'],
  ['blink', '1 if the eyes were closed (blink)'],
  ['target_x_px', 'Follow-the-dot task: where the dot was (x)'],
  ['target_y_px', 'Follow-the-dot task: where the dot was (y)'],
  ['target_phase', 'Follow-the-dot task: fixation (jumping dot) or pursuit (gliding dot)'],
  ['image_x_px', 'Free viewing with an image: gaze in the image’s own pixel coordinates (x)'],
  ['image_y_px', 'Free viewing with an image: gaze in the image’s own pixel coordinates (y)'],
  ['eye_a_x', 'Iris position in the eye on the camera image’s left, along the eye (fraction of eye width)'],
  ['eye_a_y', 'Iris position in that eye, perpendicular to the eye (fraction of eye width; positive = down)'],
  ['eye_b_x', 'Same, for the eye on the camera image’s right'],
  ['eye_b_y', 'Same, for the eye on the camera image’s right'],
  ['eye_a_open', 'Eyelid opening, eye on the image’s left (fraction of eye width)'],
  ['eye_b_open', 'Eyelid opening, eye on the image’s right'],
  ['head_x', 'Head position from the face-pose matrix (x, model units ≈ cm)'],
  ['head_y', 'Head position (y)'],
  ['head_z', 'Head position (z; more negative = farther from the camera)'],
  ['head_yaw', 'Head turn left/right (radians)'],
  ['head_pitch', 'Head tilt up/down (radians)'],
];

function rowValues(r) {
    const f = r.f;
    return [
      r1(r.t), r1(r.x), r1(r.y), r1(r.xr), r1(r.yr), r.valid, r.face, r.blink,
      r1(r.tx), r1(r.ty), r.phase || '', r1(r.ix), r1(r.iy),
      f ? r4(f.ea.x) : '', f ? r4(f.ea.y) : '', f ? r4(f.eb.x) : '', f ? r4(f.eb.y) : '', f ? r4(f.ea.open) : '', f ? r4(f.eb.open) : '',
      f ? r4(f.head.x) : '', f ? r4(f.head.y) : '', f ? r4(f.head.z) : '', f ? r4(f.head.yaw) : '', f ? r4(f.head.pitch) : '',
    ];
}
function toCSV(rec) {
  return [COLUMNS.map(c => c[0]).join(','), ...rec.rows.map(r => rowValues(r).join(','))].join('\n') + '\n';
}

function metadata(rec) {
  const { url, ...image } = rec.image || {};
  return {
    format: 'Webcam eye tracking, version 1',
    source: location.origin + location.pathname,
    recording: rec.id, created: rec.created, mode: rec.mode === 'dot' ? 'follow the dot' : 'free viewing',
    coordinates: 'CSS pixels, origin at the top-left corner of the screen (the full-screen page), x to the right, y down. Multiply by device_pixel_ratio for physical pixels.',
    screen: rec.screen, image: rec.image ? image : null, stats: rec.stats,
    camera_frame_rate_hz: Math.round(rec.fps * 10) / 10,
    tracker: {
      face_model: `MediaPipe Face Landmarker (tasks-vision ${MP_VERSION})`,
      mapping: 'Ridge regression from eye features (quadratic) and head pose (linear) to screen pixels, fitted during calibration; λ chosen by leave-one-point-out cross-validation; worst 10% of calibration frames dropped.',
      smoothing: 'One Euro filter, min cutoff 0.8 Hz, beta 0.005, reset after gaps over 250 ms',
    },
    calibration: rec.calib,
    columns: Object.fromEntries(COLUMNS),
  };
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const stamp = iso => iso.replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const baseName = rec => `eyetracking-${stamp(rec.created)}-${rec.mode === 'dot' ? 'dot' : 'free'}-${rec.id}`;
function downloadCSV(rec) { download(baseName(rec) + '.csv', toCSV(rec), 'text/csv'); rec.saved = true; }
function downloadJSON(rec) {
  const data = { ...metadata(rec), samples: rec.rows.map(r => Object.fromEntries(rowValues(r).map((v, i) => [COLUMNS[i][0], v === '' ? null : v]))) };
  download(baseName(rec) + '.json', JSON.stringify(data), 'application/json'); rec.saved = true;
}
function downloadAll() {
  const all = S.recordings.map(rec => ({ ...metadata(rec), csv: toCSV(rec) }));
  download(`eyetracking-${stamp(new Date().toISOString())}-all.json`, JSON.stringify({ format: 'Webcam eye tracking, version 1 (collection)', recordings: all }), 'application/json');
  S.recordings.forEach(r => { r.saved = true; });
}

/* ——— Results view ——— */
function drawResult(cv, rec, view) {
  const W = rec.screen.viewport_w, H = rec.screen.viewport_h, w = cv.clientWidth, h = Math.round(w * H / W), dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px';
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const s = w / W;
  ctx.fillStyle = css('--bg') || '#fff'; ctx.fillRect(0, 0, w, h);
  if (rec.image && rec.image.url && S.image && S.image.url === rec.image.url) { const r = rec.image.rect; ctx.globalAlpha = 0.85; ctx.drawImage(S.image.img, r.x * s, r.y * s, r.w * s, r.h * s); ctx.globalAlpha = 1; }
  const pts = rec.rows.filter(r => r.x != null);
  if (rec.mode === 'dot') {
    ctx.strokeStyle = css('--ink-soft') || '#888'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1; ctx.beginPath();
    rec.rows.forEach((r, i) => (i ? ctx.lineTo(r.tx * s, r.ty * s) : ctx.moveTo(r.tx * s, r.ty * s))); ctx.stroke(); ctx.setLineDash([]);
  }
  if (view === 'heat') {
    const gw = 160, gh = Math.max(1, Math.round(160 * H / W)), grid = new Float32Array(gw * gh), sig = 0.03 * gw;
    for (const p of pts) {
      const cx = p.x / W * gw, cy = p.y / H * gh;
      for (let y = Math.max(0, Math.floor(cy - 3 * sig)); y < Math.min(gh, Math.ceil(cy + 3 * sig)); y++)
        for (let x = Math.max(0, Math.floor(cx - 3 * sig)); x < Math.min(gw, Math.ceil(cx + 3 * sig)); x++)
          grid[y * gw + x] += Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * sig * sig));
    }
    const mx = Math.max(...grid) || 1, off = Object.assign(document.createElement('canvas'), { width: gw, height: gh }), oc = off.getContext('2d'), im = oc.createImageData(gw, gh);
    for (let i = 0; i < grid.length; i++) { const v = grid[i] / mx; im.data[i * 4] = 181; im.data[i * 4 + 1] = 86; im.data[i * 4 + 2] = 47; im.data[i * 4 + 3] = Math.round(220 * Math.pow(v, 0.7)); }
    oc.putImageData(im, 0, 0); ctx.imageSmoothingEnabled = true; ctx.drawImage(off, 0, 0, w, h);
  } else {
    ctx.strokeStyle = css('--c2') || '#2f7a87'; ctx.globalAlpha = 0.5; ctx.lineWidth = 1; ctx.beginPath();
    let prev = null;
    for (const p of rec.rows) { if (p.x == null) { prev = null; continue; } if (prev) ctx.lineTo(p.x * s, p.y * s); else ctx.moveTo(p.x * s, p.y * s); prev = p; }
    ctx.stroke(); ctx.globalAlpha = 1;
    pts.forEach((p, i) => { ctx.fillStyle = i / pts.length < 0.5 ? css('--c2') || '#2f7a87' : css('--accent') || '#b5562f'; ctx.globalAlpha = 0.25 + 0.6 * (i / pts.length); ctx.beginPath(); ctx.arc(p.x * s, p.y * s, 2, 0, Math.PI * 2); ctx.fill(); });
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = css('--rule') || '#ccc'; ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
}

function renderRecordings(openId) {
  const list = ui.recList;
  list.replaceChildren();
  ui.app.dataset.recordings = S.recordings.length ? 'yes' : 'no';
  for (const rec of S.recordings) {
    const st = rec.stats, li = document.createElement('li');
    li.className = 'rec';
    const errs = rec.mode === 'dot' ? [st.fixation_error_px != null && `${st.fixation_error_px} px (jumping dot)`, st.pursuit_error_px != null && `${st.pursuit_error_px} px (gliding dot)`].filter(Boolean) : [];
    const extra = errs.length ? ` · median distance from the dot ${errs.join(', ')}` : '';
    li.innerHTML = `<div class="rec-head"><b>Recording ${rec.id}</b> · ${rec.mode === 'dot' ? 'follow the dot' : 'free viewing'}${rec.image ? ' (image)' : ''}
      <span class="rec-meta">${st.duration_s.toFixed(1)} s · ${st.samples} samples (${st.rate_hz} per second) · ${st.valid_pct}% valid${extra}</span></div>
      <div class="rec-actions"><button type="button" data-act="csv">Download CSV</button><button type="button" data-act="json">Download JSON</button>
      <button type="button" data-act="view" aria-expanded="false">Show</button><button type="button" data-act="analyze">Analyze</button><button type="button" data-act="del" class="quiet">Delete</button></div>
      <div class="rec-view" hidden><div class="seg" role="group" aria-label="Plot type"><button type="button" data-v="path" aria-pressed="true">Scanpath</button><button type="button" data-v="heat" aria-pressed="false">Heatmap</button></div>
      <canvas role="img" aria-label="Plot of recorded gaze positions on the screen"></canvas>
      <p class="cap"></p></div>`;
    const view = li.querySelector('.rec-view'), cv = li.querySelector('canvas'), vb = li.querySelector('[data-act="view"]');
    let mode = 'path';
    const cap = li.querySelector('.cap');
    const caption = () => { cap.textContent = (rec.mode === 'dot' ? 'Dashed line: where the dot went. ' : '') + (mode === 'heat' ? 'Shading: where you looked most (darker = longer).' : 'Points: estimated gaze, from blue-green (early) to orange (late).') + ' The box is the whole screen.'; };
    const show = on => { view.hidden = !on; vb.textContent = on ? 'Hide' : 'Show'; vb.setAttribute('aria-expanded', on); if (on) { caption(); drawResult(cv, rec, mode); } };
    li.querySelector('[data-act="csv"]').onclick = () => downloadCSV(rec);
    li.querySelector('[data-act="json"]').onclick = () => downloadJSON(rec);
    vb.onclick = () => show(view.hidden);
    li.querySelector('[data-act="analyze"]').onclick = () => announce(rec.id);
    li.querySelector('[data-act="del"]').onclick = () => { if (rec.saved || confirm('Delete this recording? It has not been downloaded.')) { S.recordings = S.recordings.filter(r => r !== rec); renderRecordings(); } };
    li.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { mode = b.dataset.v; li.querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-pressed', x === b)); caption(); drawResult(cv, rec, mode); });
    list.append(li);
    if (rec.id === openId) show(true);
  }
  ui.allBtn.disabled = !S.recordings.length;
  announce();
}

// Tell the analyzer (gaze-analyzer.js, step 5) about the recordings; with an id, open that one there.
function announce(analyze = null) {
  document.dispatchEvent(new CustomEvent('et:recordings', { detail: { recordings: S.recordings, image: S.image, analyze } }));
}

/* ——— Setup ——— */
function init() {
  Object.assign(ui, {
    app: $('#et-app'), status: $('#et-status'), video: $('#et-video'), preview: $('#et-preview'), fps: $('#et-fps'),
    start: $('#et-start'), stop: $('#et-stop'), calibrate: $('#et-calibrate'), record: $('#et-record'), calibInfo: $('#et-calib-info'),
    showGaze: $('#et-showgaze'), duration: $('#et-duration'), imageInput: $('#et-image'), imageName: $('#et-image-name'), imageClear: $('#et-image-clear'),
    recList: $('#et-recordings'), slow: $('#et-slow'), allBtn: $('#et-download-all'),
    checks: { face: $('#chk-face'), dist: $('#chk-dist'), center: $('#chk-center'), light: $('#chk-light') },
  });
  stage.el = $('#et-stage'); stage.cv = $('#et-stage canvas'); stage.msg = $('#et-stage .stage-msg'); stage.text = $('#et-stage .stage-text'); stage.buttons = $('#et-stage .stage-buttons');
  ui.app.dataset.js = 'yes';
  ui.start.onclick = startCamera; ui.stop.onclick = stopCamera; ui.calibrate.onclick = calibrate; ui.record.onclick = record;
  ui.allBtn.onclick = downloadAll;
  const syncMode = () => { const m = ui.app.querySelector('input[name="et-mode"]:checked').value; ui.app.dataset.mode = m; };
  ui.app.querySelectorAll('input[name="et-mode"]').forEach(r => r.addEventListener('change', syncMode)); syncMode();
  ui.imageInput.onchange = () => {
    const file = ui.imageInput.files[0]; if (!file) return;
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { S.image = { img, name: file.name, url }; ui.imageName.textContent = `${file.name} (${img.naturalWidth} × ${img.naturalHeight} px)`; ui.imageClear.hidden = false; };
    img.onerror = () => { ui.imageName.textContent = 'That file could not be opened as an image.'; };
    img.src = url;
  };
  ui.imageClear.onclick = () => { S.image = null; ui.imageInput.value = ''; ui.imageName.textContent = 'No image: a blank screen.'; ui.imageClear.hidden = true; };
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && S.staging) S.abort = true; });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && S.staging) S.abort = true; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && S.staging) S.abort = true; });
  window.addEventListener('resize', () => { if (S.staging) sizeStage(); });
  window.addEventListener('beforeunload', e => { if (S.recordings.some(r => !r.saved)) { e.preventDefault(); e.returnValue = ''; } });
  updateCalibUI(); renderRecordings(); drawPreview(null);
  window.__et = { S, trainModel, predict, fitModel, OneEuro, toCSV, metadata, extract };   // for testing in the console
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
