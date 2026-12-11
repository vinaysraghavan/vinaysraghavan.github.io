/* Low-, mid-, and high-level saliency for example and uploaded images. Images never leave the browser. */
import { fit, channels, resize, normalize01, lowLevel, midLevel, highLevel, centerBias, peaks, HIGH_WEIGHTS } from './saliency-core.js';

const MP_VERSION = '1.3.0';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
const OBJ_MODEL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite';
const ANIMALS = new Set(['bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe']);
const MAP_W = 160;                                   /* width of the maps that are combined and shown */
const LEVELS = { combined: 'Combined', low: 'Low level', mid: 'Mid level', high: 'High level' };

const $ = s => document.querySelector(s);
const S = { img: null, name: '', maps: null, view: 'combined', det: null, detectors: null, token: 0 };

/* ——— Colors ——— */
const STOPS = [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]];
function cmap(v) {
  const t = Math.min(1, Math.max(0, v)) * (STOPS.length - 1), i = Math.min(STOPS.length - 2, Math.floor(t)), f = t - i, a = STOPS[i], b = STOPS[i + 1];
  return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])];
}
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

/* ——— Example images, drawn here so they need no download ——— */
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function bars(ctx, W, H, r, odd, draw) {
  const cols = 8, rows = 5, cw = W / cols, ch = H / rows, oi = odd;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = (i + 0.5 + 0.35 * (r() - 0.5)) * cw, y = (j + 0.5 + 0.35 * (r() - 0.5)) * ch;
    draw(ctx, x, y, j * cols + i === oi);
  }
}
const EXAMPLES = {
  color: { label: 'Color pop-out', make: () => {
    const c = canvas(800, 520), x = c.getContext('2d'), r = rng(3); x.fillStyle = '#d9d4c8'; x.fillRect(0, 0, 800, 520);
    bars(x, 800, 520, r, 21, (x, px, py, odd) => { x.save(); x.translate(px, py); x.rotate((r() - 0.5) * 0.25); x.fillStyle = odd ? '#d23a2a' : '#3f8a4a'; x.fillRect(-9, -34, 18, 68); x.restore(); });
    return c; } },
  orient: { label: 'Orientation pop-out', make: () => {
    const c = canvas(800, 520), x = c.getContext('2d'), r = rng(5); x.fillStyle = '#3a3a3a'; x.fillRect(0, 0, 800, 520);
    bars(x, 800, 520, r, 26, (x, px, py, odd) => { x.save(); x.translate(px, py); x.rotate(odd ? Math.PI / 4 : (r() - 0.5) * 0.12); x.fillStyle = '#f2f2f2'; x.fillRect(-6, -32, 12, 64); x.restore(); });
    return c; } },
  shape: { label: 'An object in clutter', make: () => {
    const c = canvas(800, 520), x = c.getContext('2d'), r = rng(9); x.fillStyle = '#cfc6b4'; x.fillRect(0, 0, 800, 520);
    x.fillStyle = '#7f9bb3'; x.beginPath(); x.ellipse(520, 270, 150, 105, -0.2, 0, 2 * Math.PI); x.fill();
    x.strokeStyle = '#2d2a26'; x.lineWidth = 2.2; x.lineCap = 'round';
    for (let k = 0; k < 420; k++) {
      const px = r() * 800, py = r() * 520; if (((px - 520) / 165) ** 2 + ((py - 270) / 120) ** 2 < 1) continue;
      const a = r() * Math.PI, L = 10 + 16 * r(); x.beginPath(); x.moveTo(px - L * Math.cos(a), py - L * Math.sin(a)); x.lineTo(px + L * Math.cos(a), py + L * Math.sin(a)); x.stroke();
    }
    return c; } },
  portrait: { label: 'A face', make: () => loadURL('img/portrait.jpg') },
  conflict: { label: 'A face vs. a bright patch', make: async () => {
    const face = await loadURL('img/portrait.jpg'), c = canvas(900, 520), x = c.getContext('2d'), r = rng(11);
    x.fillStyle = '#9c9488'; x.fillRect(0, 0, 900, 520);
    for (let k = 0; k < 2500; k++) { const g = 120 + 50 * r(); x.fillStyle = `rgb(${g},${g - 6},${g - 14})`; x.fillRect(r() * 900, r() * 520, 6, 6); }
    x.fillStyle = '#f0c419'; x.fillRect(80, 170, 120, 120); x.fillStyle = '#e0432b'; x.fillRect(110, 200, 60, 60);
    const h = 480, w = face.width * h / face.height; x.drawImage(face, 880 - w, 20, w, h);
    return c; } },
  ladybird: { label: 'Ladybird on a leaf', photo: true, credit: { author: 'Alvesgaspar', license: 'CC BY 2.5', licenseUrl: 'https://creativecommons.org/licenses/by/2.5', page: 'https://commons.wikimedia.org/wiki/File:LadyBug-1.jpg' }, make: () => loadURL('img/scenes/ladybird.webp') },
  poppies: { label: 'Poppy field', photo: true, credit: { author: 'George Chernilevsky', license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0', page: 'https://commons.wikimedia.org/wiki/File:Papaver_rhoeas_field_2026_G4.jpg' }, make: () => loadURL('img/scenes/poppies.webp') },
  tree: { label: 'Lone tree', photo: true, credit: { author: 'Dietmar Rabich', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0', page: 'https://commons.wikimedia.org/wiki/File:D%C3%BClmen,_Wildpark,_Solit%C3%A4rbaum_--_2022_--_0303.jpg' }, make: () => loadURL('img/scenes/tree.webp') },
  beach: { label: 'Walking on a beach', photo: true, credit: { author: 'Joaquim Alves Gaspar', license: 'CC BY-SA 2.5', licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.5', page: 'https://commons.wikimedia.org/wiki/File:Girl-on-beach.jpg' }, make: () => loadURL('img/scenes/beach.webp') },
  dog: { label: 'Dog in the grass', photo: true, credit: { author: 'Filip B', license: 'CC BY-SA 3.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0', page: 'https://commons.wikimedia.org/wiki/File:Dog_In_The_Grass.jpg' }, make: () => loadURL('img/scenes/dog.webp') },
  market: { label: 'Flea market', photo: true, credit: { author: 'Wilfredo Rodríguez', license: 'CC0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', page: 'https://commons.wikimedia.org/wiki/File:Wayuu_woman_walking_through_the_flea_market.jpg' }, make: () => loadURL('img/scenes/market.webp') },
  street: { label: 'Rainy street', photo: true, credit: { author: 'David Kernan', license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0', page: 'https://commons.wikimedia.org/wiki/File:Rainy_day_at_Merchant%27s_Arch,_Temple_Bar,_Dublin.jpg' }, make: () => loadURL('img/scenes/street.webp') },
};
function loadURL(url) { return new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => bad(new Error('Could not load ' + url)); im.src = url; }); }

/* ——— Pipeline ——— */
function pixels(img, maxDim) {
  const [w, h] = fit(img.width, img.height, maxDim), c = canvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, w, h);
  return { ch: channels(x.getImageData(0, 0, w, h).data, w, h), w, h };
}
function status(msg, kind = '') { const el = $('#sa-status'); el.textContent = msg; el.dataset.kind = kind; }

async function analyze(img, name) {
  const token = ++S.token;
  S.img = img; S.name = name; S.det = null;
  const W = MAP_W, H = Math.max(1, Math.round(MAP_W * img.height / img.width));
  status('Computing low- and mid-level saliency…');
  await new Promise(r => setTimeout(r, 20));
  const t0 = performance.now();
  const p1 = pixels(img, 256), low = lowLevel(p1.ch, p1.w, p1.h);
  const p2 = pixels(img, 200), mid = midLevel(p2.ch, p2.w, p2.h);
  if (token !== S.token) return;
  S.maps = { W, H, low: normalize01(resize(low.map, low.w, low.h, W, H)), mid: normalize01(resize(mid.map, mid.w, mid.h, W, H)), high: new Float32Array(W * H),
    parts: low.parts, partW: low.w, partH: low.h, midRaw: mid };
  draw();
  const ms = Math.round(performance.now() - t0);
  if (!$('#sa-detect').checked) { status(`Low and mid level took ${ms} ms. Tick “Detect faces and objects” for the high level.`); return; }
  await detect(img, token, ms);
}

async function loadDetectors() {
  if (S.detectors) return S.detectors;
  status('Loading the face and object detectors (about 5 MB from Google, once)…');
  const vision = await import(`${MP_BASE}/vision_bundle.mjs`);
  const files = await vision.FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
  const make = async (Task, path, extra, delegate) => Task.createFromOptions(files, { baseOptions: { modelAssetPath: path, delegate }, runningMode: 'IMAGE', ...extra });
  const both = async delegate => [await make(vision.FaceDetector, FACE_MODEL, { minDetectionConfidence: 0.5 }, delegate), await make(vision.ObjectDetector, OBJ_MODEL, { scoreThreshold: 0.35, maxResults: 12 }, delegate)];
  let pair; try { pair = await both('GPU'); } catch (e) { pair = await both('CPU'); }
  S.detectors = { face: pair[0], obj: pair[1] };
  return S.detectors;
}
async function detect(img, token, ms) {
  try {
    const d = await loadDetectors();
    if (token !== S.token) return;
    status('Finding faces and objects…');
    const [w, h] = fit(img.width, img.height, 1024), c = canvas(w, h); c.getContext('2d').drawImage(img, 0, 0, w, h);
    const dets = [];
    d.face.detect(c).detections.forEach(f => { const b = f.boundingBox; dets.push({ kind: 'face', name: 'face', score: f.categories[0]?.score ?? 1, x: b.originX / w, y: b.originY / h, w: b.width / w, h: b.height / h }); });
    d.obj.detect(c).detections.forEach(o => {
      const b = o.boundingBox, name = o.categories[0]?.categoryName || 'object', kind = name === 'person' ? 'person' : ANIMALS.has(name) ? 'animal' : 'object';
      dets.push({ kind, name, score: o.categories[0]?.score ?? 0.5, x: b.originX / w, y: b.originY / h, w: b.width / w, h: b.height / h });
    });
    if (token !== S.token) return;
    S.det = dets; S.maps.high = highLevel(dets, S.maps.W, S.maps.H);
    draw();
    const count = k => dets.filter(x => x.kind === k).length;
    status(dets.length ? `Found ${[['face', 'face'], ['person', 'person'], ['animal', 'animal'], ['object', 'other object']].filter(([k]) => count(k)).map(([k, n]) => `${count(k)} ${n}${count(k) > 1 ? 's' : ''}`).join(', ')}. Low and mid level took ${ms} ms.`
      : `No faces, people, or objects found, so the high-level map is empty. Low and mid level took ${ms} ms.`);
  } catch (e) {
    status(`The face and object detectors could not load (${e.message}). Low- and mid-level maps still work.`, 'bad');
  }
}

/* ——— Drawing ——— */
function weights() { return { low: +$('#sa-w-low').value, mid: +$('#sa-w-mid').value, high: +$('#sa-w-high').value, center: +$('#sa-w-center').value }; }
function combined() {
  const M = S.maps, w = weights(), n = M.W * M.H, out = new Float32Array(n), cb = centerBias(M.W, M.H), hasHigh = M.high.some(v => v > 0);
  for (let i = 0; i < n; i++) out[i] = w.low * M.low[i] + w.mid * M.mid[i] + (hasHigh ? w.high * M.high[i] : 0) + w.center * cb[i];
  return normalize01(out);
}
function mapOf(view) { return view === 'combined' ? combined() : view === 'high' ? (S.maps.high.some(v => v > 0) ? normalize01(S.maps.high) : S.maps.high) : S.maps[view]; }
function heatCanvas(map, W, H, img = null, alpha = 1) {
  const c = canvas(W, H), x = c.getContext('2d'), id = x.createImageData(W, H);
  for (let i = 0; i < W * H; i++) { const [r, g, b] = cmap(map[i]); id.data[4 * i] = r; id.data[4 * i + 1] = g; id.data[4 * i + 2] = b; id.data[4 * i + 3] = img ? 255 * alpha * Math.min(1, map[i] ** 0.8 * 1.15) : 255; }
  x.putImageData(id, 0, 0);
  return c;
}
function sizeCanvas(cv, aspect) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 600, h = Math.round(w * aspect);
  cv.style.height = h + 'px'; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.imageSmoothingQuality = 'high';
  return { x, w, h };
}
function draw() {
  if (!S.maps) return;
  const M = S.maps, aspect = M.H / M.W, map = mapOf(S.view);
  /* Main view */
  const cv = $('#sa-main'), { x, w, h } = sizeCanvas(cv, aspect);
  x.drawImage(S.img, 0, 0, w, h);
  x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(0, 0, w, h);
  x.drawImage(heatCanvas(map, M.W, M.H, S.img, +$('#sa-opacity').value), 0, 0, w, h);
  if (S.view === 'high' && S.det) drawBoxes(x, w, h);
  if ($('#sa-peaks').checked) {
    peaks(map, M.W, M.H, 5).forEach((p, i, all) => {
      if (i) { const q = all[i - 1]; x.strokeStyle = 'rgba(255,255,255,0.85)'; x.lineWidth = 1.5; x.setLineDash([5, 4]); x.beginPath(); x.moveTo(q.x * w, q.y * h); x.lineTo(p.x * w, p.y * h); x.stroke(); x.setLineDash([]); }
    });
    peaks(map, M.W, M.H, 5).forEach((p, i) => {
      x.fillStyle = 'rgba(0,0,0,0.65)'; x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.arc(p.x * w, p.y * h, 12, 0, 2 * Math.PI); x.fill(); x.stroke();
      x.fillStyle = '#fff'; x.font = '600 13px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(i + 1), p.x * w, p.y * h + 0.5);
    });
  }
  cv.setAttribute('aria-label', `${LEVELS[S.view]} saliency of ${S.name}, drawn as a heat map over the image` + ($('#sa-peaks').checked ? ', with the five predicted first fixations numbered' : ''));
  /* Thumbnails of each level */
  for (const v of Object.keys(LEVELS)) {
    const t = $(`#sa-th-${v}`), s = sizeCanvas(t, aspect), m = mapOf(v);
    s.x.drawImage(heatCanvas(m, M.W, M.H), 0, 0, s.w, s.h);
    t.closest('button').setAttribute('aria-pressed', String(v === S.view));
  }
  /* Inside each level */
  ['intensity', 'color', 'orientation'].forEach(k => { const t = $(`#sa-p-${k}`), s = sizeCanvas(t, aspect); s.x.drawImage(heatCanvas(M.parts[k], M.partW, M.partH), 0, 0, s.w, s.h); });
  drawRegions();
  const hb = $('#sa-p-boxes'), s = sizeCanvas(hb, aspect); s.x.drawImage(S.img, 0, 0, s.w, s.h); if (S.det) drawBoxes(s.x, s.w, s.h);
  $('#sa-det-list').textContent = !$('#sa-detect').checked ? 'Detection is off.' : !S.det ? 'Looking for faces and objects…' : S.det.length
    ? S.det.map(d => `${d.name} (${Math.round(100 * d.score)}%, weight ${HIGH_WEIGHTS[d.kind]})`).join(' · ') : 'Nothing detected.';
  $('#sa-view-name').textContent = LEVELS[S.view];
}
function drawBoxes(x, w, h) {
  const col = { face: '#ffd23f', person: '#ff8c42', animal: '#7bd389', object: '#9ad1f5' };
  S.det.forEach(d => {
    x.strokeStyle = col[d.kind]; x.lineWidth = 2; x.strokeRect(d.x * w, d.y * h, d.w * w, d.h * h);
    x.font = '600 12px system-ui, sans-serif'; const label = `${d.name} ${Math.round(100 * d.score)}%`, tw = x.measureText(label).width;
    x.fillStyle = col[d.kind]; x.fillRect(d.x * w, Math.max(0, d.y * h - 17), tw + 8, 17); x.fillStyle = '#111'; x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillText(label, d.x * w + 4, Math.max(0, d.y * h - 17) + 9);
  });
}
function drawRegions() {
  const { midRaw: m } = S.maps, cv = $('#sa-p-regions'), { x, w, h } = sizeCanvas(cv, m.h / m.w);
  const c = canvas(m.w, m.h), cx = c.getContext('2d'), id = cx.createImageData(m.w, m.h);
  for (let y = 0; y < m.h; y++) for (let xx = 0; xx < m.w; xx++) {
    const i = y * m.w + xx, l = m.label[i], edge = (xx + 1 < m.w && m.label[i + 1] !== l) || (y + 1 < m.h && m.label[i + m.w] !== l), [r, g, b] = cmap(m.score[l]);
    id.data[4 * i] = edge ? 255 : r; id.data[4 * i + 1] = edge ? 255 : g; id.data[4 * i + 2] = edge ? 255 : b; id.data[4 * i + 3] = 255;
  }
  cx.putImageData(id, 0, 0); x.imageSmoothingEnabled = false; x.drawImage(c, 0, 0, w, h);
}

/* ——— Setup ——— */
function credit(c) {
  const el = $('#sa-credit'); el.replaceChildren();
  if (!c) return;
  const a = (href, text) => { const l = document.createElement('a'); l.href = href; l.textContent = text; return l; };
  el.append('Photo: ', a(c.page, c.author), ', ', a(c.licenseUrl, c.license), ', via Wikimedia Commons.');
}
async function useExample(key) {
  document.querySelectorAll('[data-example]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.example === key)));
  credit(EXAMPLES[key].credit);
  try { analyze(await EXAMPLES[key].make(), EXAMPLES[key].label.toLowerCase()); } catch (e) { status(e.message, 'bad'); }
}
async function useFile(file) {
  if (!file || !file.type.startsWith('image/')) { status('That file is not an image.', 'bad'); return; }
  document.querySelectorAll('[data-example]').forEach(b => b.setAttribute('aria-pressed', 'false'));
  credit(null);
  try { const bmp = await createImageBitmap(file); analyze(bmp, file.name); } catch (e) { status(`Could not open ${file.name}: ${e.message}`, 'bad'); }
}
function init() {
  for (const [k, v] of Object.entries(EXAMPLES)) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.example = k; b.textContent = v.label; b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => useExample(k)); $(v.photo ? '#sa-photos' : '#sa-examples').append(b);
  }
  $('#sa-file').addEventListener('change', e => useFile(e.target.files[0]));
  const drop = $('#sa-drop');
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => useFile(e.dataTransfer.files[0]));
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { S.view = b.dataset.view; draw(); }));
  ['#sa-w-low', '#sa-w-mid', '#sa-w-high', '#sa-w-center', '#sa-opacity'].forEach(id => $(id).addEventListener('input', e => { const o = e.target.parentElement.querySelector('output') || $(id + '-out'); if (o) o.textContent = e.target.value; draw(); }));
  $('#sa-peaks').addEventListener('change', draw);
  $('#sa-detect').addEventListener('change', () => { if ($('#sa-detect').checked && S.img && !S.det) detect(S.img, S.token, 0); else draw(); });
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(draw, 120); });
  useExample('conflict');
}
init();
export { S as _state };
