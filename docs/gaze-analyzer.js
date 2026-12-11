/* Gaze data analyzer: step 5 of the webcam eye tracker page.
   Takes recordings from this session (sent by eyetracker.js as an 'et:recordings' event) or files:
   this tool's JSON or CSV downloads, the "download all" collection, or any CSV with time, x and y columns.
   Pipeline: clean (drop invalid samples, bridge short gaps) → convert pixels to degrees of visual angle
   → detect fixations (dispersion I-DT or velocity I-VT) → saccades between fixations → statistics, plots,
   areas of interest (AOIs), and CSV exports. Everything runs locally. */

const $ = (s, el = document) => el.querySelector(s);
const css = name => getComputedStyle(document.body).getPropertyValue(name).trim();
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const median = a => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const fmt = (v, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '–');
const num = v => (v === '' || v == null ? null : Number.isFinite(+v) ? +v : null);

const A = {
  session: [],          // normalized recordings from this page
  files: [],            // normalized recordings from loaded files
  cur: null,            // the recording being analyzed
  res: null,            // analysis result
  aois: [],             // { name, x, y, w, h } in screen pixels
  view: 'fix',          // main plot: fix | heat | raw
  upTo: 1,              // replay position, fraction of the recording
  drawing: false,
  playing: 0,
  sessionImage: null,   // { img, url } from the eye tracker's free-viewing image
  fileImage: null,      // an image the user loaded for a file recording
};
const ui = {};

/* ——— Normalizing input ——— */
// Every source becomes: { key, label, W, H, mode, image: {rect, natural_w, natural_h, url?}|null, samples: [{t, x, y, xr, yr, valid, blink, tx, ty, phase}] }
function fromSession(rec) {
  return {
    key: 's' + rec.id, label: `Recording ${rec.id} from this session · ${rec.mode === 'dot' ? 'follow the dot' : 'free viewing'}`,
    W: rec.screen.viewport_w, H: rec.screen.viewport_h, mode: rec.mode, image: rec.image,
    samples: rec.rows.map(r => ({ t: r.t, x: r.x ?? null, y: r.y ?? null, xr: r.xr ?? null, yr: r.yr ?? null, valid: !!r.valid, blink: !!r.blink, tx: r.tx ?? null, ty: r.ty ?? null, phase: r.phase || '' })),
  };
}

function parseCSV(text) {
  const lines = text.replace(/\r/g, '').split('\n').filter(l => l.trim());
  if (lines.length < 2) throw new Error('the file has no data rows');
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const head = lines[0].split(sep).map(h => h.trim().replace(/^"|"$/g, ''));
  return { head, rows: lines.slice(1).map(l => l.split(sep).map(v => v.trim().replace(/^"|"$/g, ''))) };
}

// Find columns by likely names, case-insensitively.
function pick(head, names) {
  const low = head.map(h => h.toLowerCase());
  for (const n of names) { const i = low.indexOf(n); if (i >= 0) return i; }
  return -1;
}

function fromTable({ head, rows }, meta, name) {
  const ti = pick(head, ['t_ms', 'time_ms', 'timestamp_ms', 'time', 'timestamp', 't', 'ms', 'seconds', 'time_s', 't_s']);
  const xi = pick(head, ['x_px', 'gaze_x', 'x', 'gazex', 'x_screen', 'pos_x']);
  const yi = pick(head, ['y_px', 'gaze_y', 'y', 'gazey', 'y_screen', 'pos_y']);
  if (ti < 0 || xi < 0 || yi < 0) throw new Error(`couldn't find time, x and y columns (looked for names like t_ms, time, x_px, gaze_x, x). The columns are: ${head.join(', ')}`);
  const col = n => pick(head, [n]);
  const [xri, yri, vi, bi, txi, tyi, phi] = ['x_raw_px', 'y_raw_px', 'valid', 'blink', 'target_x_px', 'target_y_px', 'target_phase'].map(col);
  let samples = rows.map(r => {
    const x = num(r[xi]), y = num(r[yi]);
    return { t: num(r[ti]), x, y, xr: xri >= 0 ? num(r[xri]) : x, yr: yri >= 0 ? num(r[yri]) : y,
      valid: vi >= 0 ? r[vi] === '1' || r[vi] === 'true' : x != null && y != null, blink: bi >= 0 && r[bi] === '1',
      tx: txi >= 0 ? num(r[txi]) : null, ty: tyi >= 0 ? num(r[tyi]) : null, phase: phi >= 0 ? r[phi] || '' : '' };
  }).filter(s => s.t != null);
  // Time in seconds rather than milliseconds? (Median step under 1 means seconds.)
  const steps = samples.slice(1, 200).map((s, i) => s.t - samples[i].t).filter(d => d > 0);
  const tname = head[ti].toLowerCase();
  if (tname.endsWith('_s') || tname === 'seconds' || (median(steps) < 1 && !tname.includes('ms'))) samples.forEach(s => { s.t *= 1000; });
  const t0 = samples.length ? samples[0].t : 0; samples.forEach(s => { s.t -= t0; });
  const xs = samples.filter(s => s.x != null);
  // (Loops, not Math.max(...array): files from research trackers can have hundreds of thousands of samples.)
  const W = meta?.screen?.viewport_w || xs.reduce((m, s) => Math.max(m, s.x), window.screen.width);
  const H = meta?.screen?.viewport_h || xs.reduce((m, s) => Math.max(m, s.y), window.screen.height);
  const mode = meta?.mode === 'follow the dot' || samples.some(s => s.tx != null) ? 'dot' : 'free';
  const guessed = !meta?.screen;
  return { key: 'f' + Math.random().toString(36).slice(2), label: `${name}${meta?.recording ? ` · recording ${meta.recording}` : ''}`, W, H, mode, image: meta?.image || null, samples, guessedScreen: guessed };
}

async function loadFile(file) {
  const text = await file.text();
  const out = [];
  if (/\.json$/i.test(file.name) || text.trim().startsWith('{')) {
    const data = JSON.parse(text);
    if (Array.isArray(data.recordings)) data.recordings.forEach(r => out.push(fromTable(parseCSV(r.csv), r, file.name)));
    else if (Array.isArray(data.samples)) {
      const head = Object.keys(data.samples[0] || {});
      out.push(fromTable({ head, rows: data.samples.map(s => head.map(h => (s[h] == null ? '' : String(s[h])))) }, data, file.name));
    } else throw new Error('this JSON file is not an eye tracker recording');
  } else out.push(fromTable(parseCSV(text), null, file.name));
  return out;
}

/* ——— Analysis ——— */
function params() {
  return {
    algo: ui.algo.value, useRaw: ui.raw.checked,
    dist: +ui.dist.value || 60, widthCm: +ui.widthCm.value || 34,
    disp: +ui.disp.value || 1.5, vel: +ui.vel.value || 40, minDur: +ui.minDur.value || 100, maxGap: +ui.maxGap.value || 75,
  };
}

function analyze(rec, p) {
  // Degrees of visual angle per CSS pixel, at the screen center.
  const pxPerCm = rec.W / p.widthCm, degPerPx = (2 * Math.atan(1 / (2 * pxPerCm * p.dist)) * 180) / Math.PI;
  const S = rec.samples, n = S.length;
  const dur = n ? S[n - 1].t - S[0].t : 0;
  const ok = s => s.valid && (p.useRaw ? s.xr != null : s.x != null);
  const X = s => (p.useRaw ? s.xr : s.x), Y = s => (p.useRaw ? s.yr : s.y);

  // 1. Clean: keep valid samples; bridge gaps up to maxGap ms by linear interpolation; longer gaps split segments.
  const segs = []; let seg = [], last = null, lost = 0;
  for (let i = 0; i < n; i++) {
    const s = S[i];
    if (!ok(s)) continue;
    const pt = { t: s.t, x: X(s), y: Y(s), tx: s.tx, ty: s.ty, phase: s.phase, i };
    if (last && pt.t - last.t > p.maxGap) { lost += pt.t - last.t; if (seg.length) segs.push(seg); seg = []; }
    else if (last && pt.t - last.t > 50) { // fill a short gap at ~30 Hz so velocities stay meaningful
      const k = Math.floor((pt.t - last.t) / 33);
      for (let j = 1; j < k; j++) { const f = j / k; seg.push({ t: last.t + f * (pt.t - last.t), x: last.x + f * (pt.x - last.x), y: last.y + f * (pt.y - last.y), tx: pt.tx, ty: pt.ty, phase: pt.phase, filled: true }); }
    }
    seg.push(pt); last = pt;
  }
  if (seg.length) segs.push(seg);
  const firstOk = S.find(ok), lastOk = S.findLast(ok);
  if (firstOk) lost += firstOk.t - S[0].t; if (lastOk) lost += S[n - 1].t - lastOk.t;

  // 2. Velocity (deg/s) by central differences within each segment.
  for (const g of segs) for (let i = 0; i < g.length; i++) {
    const a = g[Math.max(0, i - 1)], b = g[Math.min(g.length - 1, i + 1)], dt = (b.t - a.t) / 1000;
    g[i].v = dt > 0 ? (Math.hypot(b.x - a.x, b.y - a.y) * degPerPx) / dt : 0;
  }

  // 3. Fixations.
  const steps = []; for (const g of segs) for (let i = 1; i < g.length && steps.length < 2000; i++) steps.push(g[i].t - g[i - 1].t);
  const frame = steps.length ? median(steps) : 33;
  const fix = [];
  const makeFix = (g, i0, i1) => {
    const pts = g.slice(i0, i1 + 1), xs = pts.map(q => q.x), ys = pts.map(q => q.y);
    const f = { start: pts[0].t, end: pts[pts.length - 1].t, x: mean(xs), y: mean(ys), n: pts.length,
      disp: (Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys)) * degPerPx, seg: g };
    f.dur = f.end - f.start + frame; // each sample stands for one frame interval, so count the last one too
    const tp = pts.filter(q => q.phase === 'fixation' && q.tx != null);
    if (tp.length) f.err = Math.hypot(f.x - median(tp.map(q => q.tx)), f.y - median(tp.map(q => q.ty))) * degPerPx;
    return f;
  };
  for (const g of segs) {
    if (p.algo === 'idt') { // Salvucci & Goldberg (2000)
      let i = 0;
      const dispOf = (a, b) => { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (let k = a; k <= b; k++) { const q = g[k]; if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y; } return (x1 - x0 + y1 - y0) * degPerPx; };
      while (i < g.length) {
        let j = i; while (j < g.length && g[j].t - g[i].t < p.minDur) j++;
        if (j >= g.length) break;
        if (dispOf(i, j) <= p.disp) { while (j + 1 < g.length && dispOf(i, j + 1) <= p.disp) j++; fix.push(makeFix(g, i, j)); i = j + 1; }
        else i++;
      }
    } else { // I-VT: runs of samples slower than the threshold
      let i = 0;
      while (i < g.length) {
        if (g[i].v >= p.vel) { i++; continue; }
        let j = i; while (j + 1 < g.length && g[j + 1].v < p.vel) j++;
        fix.push(makeFix(g, i, j)); i = j + 1;
      }
      // Merge fixations split by a brief, small blip; then drop short ones.
      for (let k = fix.length - 1; k > 0; k--) {
        const a = fix[k - 1], b = fix[k];
        if (a.seg === b.seg && b.start - a.end < 75 && Math.hypot(b.x - a.x, b.y - a.y) * degPerPx < 0.5) {
          const g2 = a.seg, i0 = g2.findIndex(q => q.t === a.start), i1 = g2.findIndex(q => q.t === b.end);
          fix.splice(k - 1, 2, makeFix(g2, i0, i1));
        }
      }
      for (let k = fix.length - 1; k >= 0; k--) if (fix[k].dur < p.minDur) fix.splice(k, 1);
    }
  }
  fix.forEach((f, i) => { f.i = i + 1; });

  // 4. Saccades: between consecutive fixations in the same segment.
  const sac = [];
  for (let k = 1; k < fix.length; k++) {
    const a = fix[k - 1], b = fix[k];
    if (a.seg !== b.seg) continue;
    const vs = a.seg.filter(q => q.t >= a.end && q.t <= b.start).map(q => q.v);
    sac.push({ start: a.end, end: b.start, dur: b.start - a.end, amp: Math.hypot(b.x - a.x, b.y - a.y) * degPerPx,
      peak: vs.length ? Math.max(...vs) : NaN, dir: (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI, from: a.i, to: b.i });
  }

  // 5. Blinks: runs of blink frames lasting 50–500 ms.
  let blinks = 0;
  for (let i = 0; i < n; i++) if (S[i].blink) { let j = i; while (j + 1 < n && S[j + 1].blink) j++; const d = S[j].t - S[i].t + 33; if (d >= 50 && d <= 500) blinks++; i = j; }

  const fixTime = fix.reduce((s, f) => s + f.dur, 0);
  const errs = fix.filter(f => f.err != null).map(f => f.err);
  return {
    degPerPx, segs, fix, sac, dur,
    stats: {
      duration_s: dur / 1000, samples: n, rate_hz: n / (dur / 1000 || 1), lost_pct: (100 * lost) / (dur || 1),
      fixations: fix.length, fix_rate: fix.length / (dur / 1000 || 1), fix_mean_ms: mean(fix.map(f => f.dur)), fix_median_ms: median(fix.map(f => f.dur)),
      fix_time_pct: (100 * fixTime) / (dur || 1), saccades: sac.length, amp_mean: mean(sac.map(s => s.amp)), amp_median: median(sac.map(s => s.amp)),
      blinks, blink_rate: (60 * blinks) / (dur / 1000 || 1), accuracy_deg: errs.length ? median(errs) : null,
    },
  };
}

function aoiStats(res, aois) {
  const total = res.fix.reduce((s, f) => s + f.dur, 0) || 1;
  return aois.map(a => {
    const inA = f => f.x >= a.x && f.x <= a.x + a.w && f.y >= a.y && f.y <= a.y + a.h;
    const fs = res.fix.filter(inA), dwell = fs.reduce((s, f) => s + f.dur, 0);
    let entries = 0, prevIn = false; for (const f of res.fix) { const i = inA(f); if (i && !prevIn) entries++; prevIn = i; }
    return { name: a.name, fixations: fs.length, dwell_ms: dwell, dwell_pct: (100 * dwell) / total, first_ms: fs.length ? fs[0].start : null, entries };
  });
}

/* ——— Drawing ——— */
function setup(cv, h) {
  const w = cv.clientWidth, dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px';
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = '12px system-ui, sans-serif';
  return { ctx, w, h };
}

function backgroundImage(rec) {
  if (!rec.image?.rect) return null;
  if (A.sessionImage && rec.image.url && A.sessionImage.url === rec.image.url) return A.sessionImage.img;
  return A.fileImage?.forKey === rec.key ? A.fileImage.img : null;
}

function drawMain() {
  const rec = A.cur, res = A.res; if (!rec || !res) return;
  const cv = ui.main, w0 = cv.clientWidth, { ctx, w, h } = setup(cv, Math.round((w0 * rec.H) / rec.W)), s = w / rec.W;
  const tMax = res.dur * A.upTo;
  const ink = css('--ink'), soft = css('--ink-soft'), acc = css('--accent'), c2 = css('--c2') || '#2f7a87', rule = css('--rule');
  ctx.fillStyle = css('--bg'); ctx.fillRect(0, 0, w, h);
  const img = backgroundImage(rec);
  if (img) { const r = rec.image.rect; ctx.globalAlpha = 0.8; ctx.drawImage(img, r.x * s, r.y * s, r.w * s, r.h * s); ctx.globalAlpha = 1; }
  else if (rec.image?.rect) { const r = rec.image.rect; ctx.strokeStyle = rule; ctx.setLineDash([3, 3]); ctx.strokeRect(r.x * s, r.y * s, r.w * s, r.h * s); ctx.setLineDash([]); }

  if (rec.mode === 'dot') {
    ctx.strokeStyle = soft; ctx.globalAlpha = 0.5; ctx.setLineDash([4, 4]); ctx.beginPath(); let first = true;
    for (const q of rec.samples) { if (q.tx == null || q.t > tMax) continue; if (first) ctx.moveTo(q.tx * s, q.ty * s); else ctx.lineTo(q.tx * s, q.ty * s); first = false; }
    ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  const fix = res.fix.filter(f => f.start <= tMax);
  if (A.view === 'heat') {
    const gw = 200, gh = Math.max(1, Math.round((200 * rec.H) / rec.W)), grid = new Float32Array(gw * gh), sig = (1 / res.degPerPx / rec.W) * gw; // σ = 1°
    for (const f of fix) {
      const cx = (f.x / rec.W) * gw, cy = (f.y / rec.H) * gh;
      for (let y = Math.max(0, Math.floor(cy - 3 * sig)); y < Math.min(gh, Math.ceil(cy + 3 * sig)); y++)
        for (let x = Math.max(0, Math.floor(cx - 3 * sig)); x < Math.min(gw, Math.ceil(cx + 3 * sig)); x++)
          grid[y * gw + x] += f.dur * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * sig * sig));
    }
    let mx = 0; for (const v of grid) if (v > mx) mx = v;
    const off = Object.assign(document.createElement('canvas'), { width: gw, height: gh }), oc = off.getContext('2d'), im = oc.createImageData(gw, gh);
    const [r, g, b] = rgb(acc);
    for (let i = 0; i < grid.length; i++) { const v = mx ? grid[i] / mx : 0; im.data[i * 4] = r; im.data[i * 4 + 1] = g; im.data[i * 4 + 2] = b; im.data[i * 4 + 3] = Math.round(230 * Math.pow(v, 0.6)); }
    oc.putImageData(im, 0, 0); ctx.imageSmoothingEnabled = true; ctx.drawImage(off, 0, 0, w, h);
  } else if (A.view === 'raw') {
    for (const g of res.segs) {
      ctx.strokeStyle = c2; ctx.globalAlpha = 0.6; ctx.lineWidth = 1; ctx.beginPath(); let first = true;
      for (const q of g) { if (q.t > tMax) break; if (first) ctx.moveTo(q.x * s, q.y * s); else ctx.lineTo(q.x * s, q.y * s); first = false; }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else {
    ctx.strokeStyle = soft; ctx.lineWidth = 1; ctx.globalAlpha = 0.7;
    for (let k = 1; k < fix.length; k++) { const a = fix[k - 1], b = fix[k]; if (a.seg !== b.seg) continue; ctx.beginPath(); ctx.moveTo(a.x * s, a.y * s); ctx.lineTo(b.x * s, b.y * s); ctx.stroke(); }
    ctx.globalAlpha = 1;
    const maxDur = Math.max(300, ...res.fix.map(f => f.dur));
    fix.forEach((f, k) => {
      const rad = 4 + 18 * Math.sqrt(f.dur / maxDur), late = fix.length > 1 ? k / (fix.length - 1) : 1;
      ctx.fillStyle = late < 0.5 ? c2 : acc; ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(f.x * s, f.y * s, rad, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1; ctx.strokeStyle = late < 0.5 ? c2 : acc; ctx.stroke();
      if (rad > 9 || fix.length < 40) { ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(f.i, f.x * s, f.y * s); }
    });
    ctx.textBaseline = 'alphabetic';
  }
  // Areas of interest
  ctx.lineWidth = 1.5; ctx.textAlign = 'left';
  for (const a of A.aois) {
    ctx.strokeStyle = ink; ctx.setLineDash([6, 3]); ctx.strokeRect(a.x * s, a.y * s, a.w * s, a.h * s); ctx.setLineDash([]);
    ctx.fillStyle = ink; ctx.fillText(a.name, a.x * s + 4, a.y * s + 14);
  }
  if (A.drag) { const d = A.drag; ctx.strokeStyle = acc; ctx.strokeRect(Math.min(d.x0, d.x1) * s, Math.min(d.y0, d.y1) * s, Math.abs(d.x1 - d.x0) * s, Math.abs(d.y1 - d.y0) * s); }
  ctx.strokeStyle = rule; ctx.lineWidth = 1; ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
  ui.mainCap.textContent = {
    fix: 'Each circle is a fixation, numbered in order; bigger circles are longer fixations, from blue-green (early) to orange (late). Lines are the saccades between them.',
    heat: 'Shading shows where you looked longest: each fixation adds a soft spot (1° wide) weighted by its duration.',
    raw: 'The cleaned gaze signal itself, sample by sample, before fixations are detected.',
  }[A.view] + (rec.mode === 'dot' ? ' Dashed line: where the dot went.' : '') + ' The box is the whole screen.';
}

function rgb(color) {
  const c = document.createElement('canvas').getContext('2d'); c.fillStyle = color || '#b5562f';
  const h = c.fillStyle; if (h.startsWith('#')) return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const m = h.match(/\d+/g); return m ? m.slice(0, 3).map(Number) : [181, 86, 47];
}

function drawTime() {
  const rec = A.cur, res = A.res; if (!rec || !res) return;
  const { ctx, w, h } = setup(ui.time, 230), L = 46, R = 10, T = 10, gap = 26, hp = (h - T - 30 - gap) / 2;
  const tx = t => L + ((w - L - R) * t) / (res.dur || 1), ink = css('--ink'), soft = css('--ink-soft'), acc = css('--accent'), c2 = css('--c2') || '#2f7a87', rule = css('--rule');
  ctx.fillStyle = css('--bg'); ctx.fillRect(0, 0, w, h);
  // Fixation periods shaded in both panels.
  ctx.fillStyle = css('--bg-soft');
  for (const f of res.fix) ctx.fillRect(tx(f.start), T, Math.max(1, tx(f.end) - tx(f.start)), h - T - 30);
  // Panel 1: position (degrees from the screen center)
  const cxs = rec.W / 2, cys = rec.H / 2, span = Math.max(rec.W, rec.H) / 2 * res.degPerPx;
  const py = v => T + hp / 2 - (v / span) * (hp / 2);
  ctx.strokeStyle = rule; ctx.beginPath(); ctx.moveTo(L, py(0)); ctx.lineTo(w - R, py(0)); ctx.stroke();
  for (const [key, color] of [['x', c2], ['y', acc]]) {
    ctx.strokeStyle = color; ctx.lineWidth = 1.2;
    for (const g of res.segs) { ctx.beginPath(); g.forEach((q, i) => { const v = ((key === 'x' ? q.x - cxs : q.y - cys) * res.degPerPx); const X = tx(q.t), Y = py(v); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }); ctx.stroke(); }
  }
  // Panel 2: velocity
  let vpeak = 0; for (const g of res.segs) for (const q of g) if (Number.isFinite(q.v) && q.v > vpeak) vpeak = q.v;
  const vtop = T + hp + gap, vmax = clamp(vpeak, 100, 600);
  const vy = v => vtop + hp - (Math.min(v, vmax) / vmax) * hp;
  ctx.strokeStyle = ink; ctx.lineWidth = 1;
  for (const g of res.segs) { ctx.beginPath(); g.forEach((q, i) => { const X = tx(q.t), Y = vy(q.v); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }); ctx.stroke(); }
  if (ui.algo.value === 'ivt') { ctx.strokeStyle = acc; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(L, vy(+ui.vel.value)); ctx.lineTo(w - R, vy(+ui.vel.value)); ctx.stroke(); ctx.setLineDash([]); }
  // Replay cursor
  if (A.upTo < 1) { ctx.strokeStyle = acc; ctx.beginPath(); ctx.moveTo(tx(res.dur * A.upTo), T); ctx.lineTo(tx(res.dur * A.upTo), h - 30); ctx.stroke(); }
  // Axes and labels
  ctx.fillStyle = soft; ctx.textAlign = 'right';
  ctx.fillText(`+${fmt(span)}°`, L - 6, T + 10); ctx.fillText(`−${fmt(span)}°`, L - 6, T + hp); ctx.fillText(`${fmt(vmax)}°/s`, L - 6, vtop + 10); ctx.fillText('0', L - 6, vtop + hp);
  ctx.textAlign = 'left'; ctx.fillStyle = c2; ctx.fillText('x (right +)', L + 4, T + 12); ctx.fillStyle = acc; ctx.fillText('y (down +)', L + 74, T + 12);
  ctx.fillStyle = ink; ctx.fillText('velocity', L + 4, vtop + 12);
  ctx.fillStyle = soft; ctx.textAlign = 'center';
  const step = niceStep(res.dur / 1000 / 6);
  for (let t = 0; t <= res.dur / 1000 + 1e-9; t += step) ctx.fillText(`${fmt(t, step < 1 ? 1 : 0)} s`, tx(t * 1000), h - 12);
}
const niceStep = x => { const p = 10 ** Math.floor(Math.log10(x || 1)), m = x / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; };

function histogram(cv, values, { bins = 20, max, label, unit }) {
  const { ctx, w, h } = setup(cv, 180), L = 34, B = 38, T = 18;
  ctx.fillStyle = css('--bg'); ctx.fillRect(0, 0, w, h);
  const hi = max ?? Math.max(1, ...values), counts = new Array(bins).fill(0);
  values.forEach(v => { counts[clamp(Math.floor((v / hi) * bins), 0, bins - 1)]++; });
  const cmax = Math.max(1, ...counts), bw = (w - L - 8) / bins;
  ctx.fillStyle = css('--accent');
  counts.forEach((c, i) => { const bh = ((h - B - T) * c) / cmax; ctx.fillRect(L + i * bw + 1, h - B - bh, bw - 2, bh); });
  ctx.fillStyle = css('--ink-soft'); ctx.textAlign = 'center';
  for (let k = 0; k <= 4; k++) ctx.fillText(`${fmt((hi * k) / 4, hi < 10 ? 1 : 0)}`, L + ((w - L - 8) * k) / 4, h - B + 14);
  ctx.fillText(`${label} (${unit})`, L + (w - L) / 2, h - 3);
  ctx.textAlign = 'right'; ctx.fillText(cmax, L - 4, T + 4); ctx.fillText('0', L - 4, h - B);
  ctx.textAlign = 'left'; ctx.fillText(`n = ${values.length}`, L + 4, T - 4);
}

function mainSequence() {
  const { ctx, w, h } = setup(ui.mseq, 180), L = 40, B = 38, T = 18, res = A.res;
  ctx.fillStyle = css('--bg'); ctx.fillRect(0, 0, w, h);
  const pts = res.sac.filter(s => Number.isFinite(s.peak));
  const ax = Math.max(5, ...pts.map(s => s.amp)), ay = Math.max(100, ...pts.map(s => s.peak));
  const X = v => L + ((w - L - 8) * v) / ax, Y = v => h - B - ((h - B - T) * v) / ay;
  ctx.strokeStyle = css('--rule'); ctx.strokeRect(L, T, w - L - 8, h - B - T);
  ctx.fillStyle = css('--c2') || '#2f7a87'; ctx.globalAlpha = 0.7;
  pts.forEach(s => { ctx.beginPath(); ctx.arc(X(s.amp), Y(s.peak), 3, 0, Math.PI * 2); ctx.fill(); });
  ctx.globalAlpha = 1; ctx.fillStyle = css('--ink-soft'); ctx.textAlign = 'center';
  ctx.fillText('0', L, h - B + 14); ctx.fillText(`${fmt(ax, 1)}°`, w - 8, h - B + 14); ctx.fillText('amplitude', L + (w - L) / 2, h - 3);
  ctx.textAlign = 'right'; ctx.fillText(`${fmt(ay)}°/s`, L - 4, T + 8); ctx.fillText('0', L - 4, h - B);
  ctx.textAlign = 'left'; ctx.fillText('peak velocity', L + 4, T - 4);
}

/* ——— Rendering the panel ——— */
function statRows(st, rec) {
  const rows = [
    ['Duration', `${fmt(st.duration_s, 1)} s`, 'How long the recording lasted.'],
    ['Samples', `${st.samples} (${fmt(st.rate_hz)} per second)`, 'Camera frames. Webcams give about 30 per second; research trackers give 500–2000.'],
    ['Data lost', `${fmt(st.lost_pct)}%`, 'Time with no usable gaze (blinks, looking away, face not found) longer than the gap you allow below.'],
    ['Fixations', `${st.fixations} (${fmt(st.fix_rate, 1)} per second)`, 'Periods when the eyes held still on one spot. People typically make about 3 per second.'],
    ['Fixation duration', `mean ${fmt(st.fix_mean_ms)} ms · median ${fmt(st.fix_median_ms)} ms`, 'Typical values are 200–300 ms when reading or viewing scenes.'],
    ['Time fixating', `${fmt(st.fix_time_pct)}%`, 'Share of the recording spent in fixations; the rest is saccades, blinks, noise and lost data.'],
    ['Saccades', `${st.saccades} · amplitude mean ${fmt(st.amp_mean, 1)}°, median ${fmt(st.amp_median, 1)}°`, 'The quick jumps between fixations, measured from one fixation center to the next.'],
    ['Blinks', `${st.blinks} (${fmt(st.blink_rate)} per minute)`, 'Runs of closed-eye frames lasting 50–500 ms. People blink about 10–20 times a minute, less when concentrating.'],
  ];
  if (st.accuracy_deg != null) rows.push(['Accuracy', `${fmt(st.accuracy_deg, 1)}° (median)`, 'Follow-the-dot task: distance from each fixation to where the dot was. Research trackers reach about 0.5°.']);
  if (rec.guessedScreen) rows.push(['Screen size', `${rec.W} × ${rec.H} px (guessed)`, 'This file has no screen size, so it was estimated from your screen and the data. Angles and plots may be off.']);
  return rows.map(([k, v, d]) => `<tr><th scope="row">${k}</th><td><b>${v}</b><span>${d}</span></td></tr>`).join('');
}

function renderAll() {
  const rec = A.cur;
  ui.out.hidden = !rec;
  if (!rec) return;
  A.res = analyze(rec, params());
  ui.deg.textContent = `1° of visual angle ≈ ${fmt(1 / A.res.degPerPx)} px on this screen at this distance.`;
  ui.stats.innerHTML = statRows(A.res.stats, rec);
  ui.imgRow.hidden = !(rec.image?.rect && !backgroundImage(rec) && !(A.sessionImage && rec.image.url === A.sessionImage.url));
  drawMain(); drawTime();
  histogram(ui.hFix, A.res.fix.map(f => f.dur), { max: Math.max(600, ...A.res.fix.map(f => Math.min(f.dur, 2000))), label: 'fixation duration', unit: 'ms' });
  histogram(ui.hAmp, A.res.sac.map(s => s.amp), { max: Math.max(5, ...A.res.sac.map(s => s.amp)), label: 'saccade amplitude', unit: '°' });
  mainSequence();
  renderAois();
  const ok = A.res.fix.length > 0;
  ui.status.textContent = ok ? `Found ${A.res.fix.length} fixations and ${A.res.sac.length} saccades.` : 'No fixations found. Try a larger dispersion threshold or a smaller minimum duration, or check that the recording has valid gaze data.';
  ui.status.dataset.kind = ok ? '' : 'bad';
}

function renderAois() {
  if (!A.res) return;
  const st = aoiStats(A.res, A.aois);
  ui.aoiTable.hidden = !A.aois.length;
  ui.aoiBody.innerHTML = st.map((a, i) => `<tr><th scope="row"><input type="text" value="${a.name.replace(/"/g, '&quot;')}" data-i="${i}" aria-label="Name of area ${i + 1}"></th>
    <td>${a.fixations}</td><td>${fmt(a.dwell_ms)} ms (${fmt(a.dwell_pct)}%)</td><td>${a.first_ms == null ? '–' : fmt(a.first_ms / 1000, 2) + ' s'}</td><td>${a.entries}</td>
    <td><button type="button" class="quiet" data-del="${i}" aria-label="Delete area ${a.name}">✕</button></td></tr>`).join('');
  ui.aoiBody.querySelectorAll('input').forEach(inp => { inp.onchange = () => { A.aois[+inp.dataset.i].name = inp.value || `Area ${+inp.dataset.i + 1}`; drawMain(); }; });
  ui.aoiBody.querySelectorAll('[data-del]').forEach(b => { b.onclick = () => { A.aois.splice(+b.dataset.del, 1); renderAois(); drawMain(); }; });
}

function fillSelect() {
  const all = [...A.session, ...A.files], prev = ui.pick.value;
  ui.pick.replaceChildren(...all.map(r => Object.assign(document.createElement('option'), { value: r.key, textContent: r.label })));
  ui.pickRow.hidden = !all.length;
  ui.none.hidden = !!all.length;
  if (all.some(r => r.key === prev)) ui.pick.value = prev;
  const next = all.find(r => r.key === ui.pick.value) || null;
  if (next !== A.cur) { A.cur = next; A.aois = []; A.upTo = 1; ui.replay.value = 1000; }
  renderAll();
}

/* ——— Exports ——— */
function download(name, text, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const csv = (head, rows) => [head.join(','), ...rows.map(r => r.map(v => (typeof v === 'number' ? (Number.isFinite(v) ? Math.round(v * 100) / 100 : '') : v == null ? '' : `"${String(v).replace(/"/g, '""')}"`)).join(','))].join('\n') + '\n';
const base = () => (A.cur?.label || 'gaze').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60);

function exportFix() {
  const d = A.res.degPerPx;
  download(`${base()}-fixations.csv`, csv(['fixation', 'start_ms', 'end_ms', 'duration_ms', 'x_px', 'y_px', 'x_deg_from_center', 'y_deg_from_center', 'dispersion_deg', 'samples', 'error_to_dot_deg'],
    A.res.fix.map(f => [f.i, f.start, f.end, f.dur, f.x, f.y, (f.x - A.cur.W / 2) * d, (f.y - A.cur.H / 2) * d, f.disp, f.n, f.err ?? null])));
}
function exportSac() {
  download(`${base()}-saccades.csv`, csv(['from_fixation', 'to_fixation', 'start_ms', 'end_ms', 'duration_ms', 'amplitude_deg', 'peak_velocity_deg_s', 'direction_deg'],
    A.res.sac.map(s => [s.from, s.to, s.start, s.end, s.dur, s.amp, s.peak, s.dir])));
}
function exportAoi() {
  download(`${base()}-areas.csv`, csv(['area', 'x_px', 'y_px', 'width_px', 'height_px', 'fixations', 'dwell_ms', 'dwell_pct_of_fixation_time', 'first_fixation_ms', 'entries'],
    aoiStats(A.res, A.aois).map((s, i) => { const a = A.aois[i]; return [s.name, a.x, a.y, a.w, a.h, s.fixations, s.dwell_ms, s.dwell_pct, s.first_ms, s.entries]; })));
}
function exportPNG() {
  ui.main.toBlob(b => { const url = URL.createObjectURL(b); const a = Object.assign(document.createElement('a'), { href: url, download: `${base()}-${A.view}.png` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); });
}

/* ——— Interaction ——— */
function canvasPoint(e) {
  const r = ui.main.getBoundingClientRect();
  return [clamp(((e.clientX - r.left) / r.width) * A.cur.W, 0, A.cur.W), clamp(((e.clientY - r.top) / r.height) * A.cur.H, 0, A.cur.H)];
}

let rafPending = false;
const rerender = () => { if (rafPending) return; rafPending = true; requestAnimationFrame(() => { rafPending = false; renderAll(); }); };

function play() {
  if (A.playing) { cancelAnimationFrame(A.playing); A.playing = 0; ui.play.textContent = '▶ Replay'; return; }
  if (A.upTo >= 1) A.upTo = 0;
  ui.play.textContent = '❚❚ Pause';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, speed = reduce ? 4 : 1;
  let t0 = null; const start = A.upTo;
  const step = now => {
    if (t0 == null) t0 = now;
    A.upTo = Math.min(1, start + (speed * (now - t0)) / (A.res.dur || 1));
    ui.replay.value = Math.round(A.upTo * 1000); drawMain(); drawTime();
    if (A.upTo < 1) A.playing = requestAnimationFrame(step); else { A.playing = 0; ui.play.textContent = '▶ Replay'; }
  };
  A.playing = requestAnimationFrame(step);
}

function init() {
  const root = $('#step-analyze'); if (!root) return;
  Object.assign(ui, {
    file: $('#ga-file'), pick: $('#ga-pick'), pickRow: $('#ga-pick-row'), none: $('#ga-none'), out: $('#ga-out'), status: $('#ga-status'),
    algo: $('#ga-algo'), raw: $('#ga-raw'), dist: $('#ga-dist'), widthCm: $('#ga-width'), disp: $('#ga-disp'), vel: $('#ga-vel'), minDur: $('#ga-mindur'), maxGap: $('#ga-maxgap'),
    deg: $('#ga-deg'), stats: $('#ga-stats'), main: $('#ga-main'), mainCap: $('#ga-main-cap'), time: $('#ga-time'), hFix: $('#ga-hfix'), hAmp: $('#ga-hamp'), mseq: $('#ga-mseq'),
    replay: $('#ga-replay'), play: $('#ga-play'), aoiBtn: $('#ga-aoi'), aoiTable: $('#ga-aoi-table'), aoiBody: $('#ga-aoi-table tbody'),
    imgRow: $('#ga-img-row'), img: $('#ga-img'),
  });
  // A sensible screen-width guess: CSS pixels at 96 per inch, which matches most external monitors (laptops are usually smaller).
  ui.widthCm.value = Math.round((window.screen.width / 96) * 2.54);
  const syncAlgo = () => { root.dataset.algo = ui.algo.value; };
  ui.algo.addEventListener('change', syncAlgo); syncAlgo();
  root.querySelectorAll('.ga-params input, .ga-params select').forEach(el => el.addEventListener('input', rerender));
  ui.pick.onchange = () => fillSelect();
  ui.file.onchange = async () => {
    for (const f of ui.file.files) {
      try { const recs = await loadFile(f); A.files.push(...recs); ui.pick.value = recs[0].key; fillSelect(); ui.pick.value = recs[0].key; fillSelect(); }
      catch (e) { ui.status.textContent = `Couldn't read ${f.name}: ${e.message}.`; ui.status.dataset.kind = 'bad'; ui.out.hidden = !A.cur; }
    }
    ui.file.value = '';
  };
  ui.img.onchange = () => {
    const f = ui.img.files[0]; if (!f || !A.cur) return;
    const img = new Image(); img.onload = () => { A.fileImage = { img, forKey: A.cur.key }; renderAll(); }; img.src = URL.createObjectURL(f);
  };
  root.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { A.view = b.dataset.view; root.querySelectorAll('[data-view]').forEach(x => x.setAttribute('aria-pressed', x === b)); drawMain(); });
  ui.replay.oninput = () => { A.upTo = +ui.replay.value / 1000; drawMain(); drawTime(); };
  ui.play.onclick = play;
  ui.aoiBtn.onclick = () => { A.drawing = !A.drawing; ui.aoiBtn.setAttribute('aria-pressed', A.drawing); ui.main.style.cursor = A.drawing ? 'crosshair' : ''; ui.aoiBtn.textContent = A.drawing ? 'Done drawing' : 'Draw areas of interest'; };
  ui.main.addEventListener('pointerdown', e => { if (!A.drawing || !A.cur) return; const [x, y] = canvasPoint(e); A.drag = { x0: x, y0: y, x1: x, y1: y }; ui.main.setPointerCapture(e.pointerId); });
  ui.main.addEventListener('pointermove', e => { if (!A.drag) return; [A.drag.x1, A.drag.y1] = canvasPoint(e); drawMain(); });
  ui.main.addEventListener('pointerup', () => {
    const d = A.drag; A.drag = null; if (!d) return;
    const w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
    if (w > 10 && h > 10) A.aois.push({ name: `Area ${A.aois.length + 1}`, x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w, h });
    renderAois(); drawMain();
  });
  $('#ga-x-fix').onclick = exportFix; $('#ga-x-sac').onclick = exportSac; $('#ga-x-aoi').onclick = exportAoi; $('#ga-x-png').onclick = exportPNG;
  $('#ga-clear-aoi').onclick = () => { A.aois = []; renderAois(); drawMain(); };

  document.addEventListener('et:recordings', e => {
    A.session = e.detail.recordings.map(fromSession);
    A.sessionImage = e.detail.image ? { img: e.detail.image.img, url: e.detail.image.url } : A.sessionImage;
    if (e.detail.analyze != null) { fillSelect(); ui.pick.value = 's' + e.detail.analyze; fillSelect(); root.scrollIntoView({ block: 'start' }); }
    else fillSelect();
  });
  let resizeT = 0;
  const redraw = () => { clearTimeout(resizeT); resizeT = setTimeout(() => A.cur && renderAll(), 120); };
  window.addEventListener('resize', redraw);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
  fillSelect();
  window.__ga = { A, analyze, loadFile, fromTable, parseCSV };   // for testing in the console
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
