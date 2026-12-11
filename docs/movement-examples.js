/* Simulated phone recordings with known ground truth, so the analysis can be checked and explored without a phone.
   World frame: X forward, Y left, Z up. Accelerations in g; the phone reports specific force (motion plus 1 g upward), in m/s². */
import { G } from './movement-core.js';

const TAU = 2 * Math.PI, D = Math.PI / 180;
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const randn = r => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(TAU * r());
const smooth = u => (u <= 0 ? 0 : u >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * u));
const bump = (u, w) => Math.exp(-0.5 * (u / w) ** 2);

/* Device axes (columns) in the world frame, for three ways of carrying the phone. */
const BASES = {
  pocket: [[0, 1, 0], [0, 0, 1], [1, 0, 0]],                  /* long axis along the thigh, screen facing forward */
  hand: (() => { const a = 50 * D, c = Math.cos(a), s = Math.sin(a); return [[0, -1, 0], [s, 0, c], [-c, 0, s]]; })(), /* held in front, screen tilted toward the face */
  flat: [[0, -1, 0], [1, 0, 0], [0, 0, 1]],                   /* lying flat, screen up */
};
function rot(base, pitch, heading) {
  /* R = Rz(heading) · Ry(pitch) · base; returns device axes in world coordinates. */
  const cp = Math.cos(pitch), sp = Math.sin(pitch), ch = Math.cos(heading), sh = Math.sin(heading);
  return BASES[base].map(([x, y, z]) => { const x1 = cp * x + sp * z, z1 = -sp * x + cp * z; return [ch * x1 - sh * y, sh * x1 + ch * y, z1]; });
}

/* Each segment returns, at time u (s) from its start: world acceleration aw (g), pitch (rad), heading change (rad), and the phone's base pose. */
function stepTimes(dur, cadence, cv, r) {
  const T = 60 / cadence, out = [0];
  while (out[out.length - 1] < dur) out.push(out[out.length - 1] + Math.max(0.5 * T, T * (1 + cv * randn(r))));
  return out;
}
function phaseAt(times, u) {
  let lo = 0, hi = times.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (times[m] <= u) lo = m; else hi = m; }
  return TAU * (lo + (u - times[lo]) / (times[lo + 1] - times[lo]));
}
const SEG = {
  still: () => ({ f: () => ({ aw: [0, 0, 0], pitch: 0, head: 0 }) }),
  stand: (o, r) => ({ f: u => ({ aw: [0.006 * Math.sin(TAU * 0.3 * u + 1), 0.005 * Math.sin(TAU * 0.21 * u), 0.004 * Math.sin(TAU * 0.4 * u)], pitch: 0.03 * Math.sin(TAU * 0.2 * u), head: 0 }) }),
  sit: () => ({ f: u => ({ aw: [0.003 * Math.sin(TAU * 0.25 * u), 0, 0.002 * Math.sin(TAU * 0.3 * u)], pitch: Math.PI / 2 + 0.03 * Math.sin(TAU * 0.15 * u), head: 0 }) }),
  /* Rising from a chair (up = true) or sitting down: the thigh turns between level and upright. */
  rise: o => ({ f: u => { const s = smooth(u / o.dur), a = Math.sin(TAU * u / o.dur) * 0.25; return { aw: [0.15 * Math.sin(Math.PI * u / o.dur), 0, o.up ? a : -a], pitch: Math.PI / 2 * (o.up ? 1 - s : s), head: 0 }; } }),
  walk: (o, r) => {
    const run = o.run, times = stepTimes(o.dur + 2, o.cadence, o.cv, r), sw = (run ? 35 : 22) * D, A = run ? 0.85 : 0.3;
    o.truthSteps = times.filter(t => t < o.dur).length;
    return { f: u => {
      const p = phaseAt(times, u), q = ((p % TAU) + TAU) % TAU, ramp = smooth(u / 1.2) * smooth((o.dur - u) / 1.2);
      const heel = run ? 1.1 * bump(q - 0.25, 0.22) - 0.22 : 0.4 * bump(q - 0.15, 0.18) - 0.09;
      const av = ramp * (-A * Math.cos(q) + (run ? 0.1 : 0.07) * Math.cos(2 * q) + heel);
      const ap = ramp * (run ? 0.35 : 0.13) * Math.sin(q + 0.6), ml = ramp * (run ? 0.12 : 0.07) * Math.sin(p / 2 + 0.3);
      let head = 0; for (const tr of o.turns || []) head += tr.angle * D * smooth((u - tr.at) / tr.dur);
      return { aw: [ap, ml, av], pitch: ramp * sw * Math.sin(p / 2), head };
    } };
  },
  jump: o => ({ f: u => {
    /* Countermovement (dip), push-off, flight (free fall: specific force 0), landing. */
    const t1 = 0.3, t2 = 0.55, t3 = t2 + o.flight;
    let a = 0;
    if (u < t1) a = -0.45 * Math.sin(Math.PI * u / t1);
    else if (u < t2) a = 1.3 * Math.sin(Math.PI * (u - t1) / (t2 - t1)) + 0.15;
    else if (u < t3) a = -1;
    else { const v = u - t3; a = 2.6 * Math.exp(-v / 0.07) * Math.cos(TAU * 6 * v) - 0.2 * Math.exp(-v / 0.4); }
    return { aw: [0, 0, a], pitch: u > t2 && u < t3 ? 0.12 * Math.sin(Math.PI * (u - t2) / o.flight) : 0, head: 0 };
  } }),
  tremor: o => ({ f: u => {
    const z = o.amp * Math.sin(TAU * o.freq * u) + 0.3 * o.amp * Math.sin(TAU * 2 * o.freq * u + 0.4);
    return { aw: [0.4 * z + 0.004 * Math.sin(TAU * 0.35 * u), 0.3 * z, z + 0.003 * Math.sin(TAU * 0.5 * u)], pitch: 0.02 * Math.sin(TAU * 0.25 * u), head: 0 };
  } }),
  drop: o => ({ f: u => {
    if (u < o.flight) return { aw: [0, 0, -1], pitch: 1.5 * (u / o.flight) ** 2, head: 0, base: 'hand' };
    const v = u - o.flight;
    return { aw: [0, 0, 2.2 * Math.exp(-v / 0.06) * Math.cos(TAU * 4 * v)], pitch: 0, head: 0, base: 'flat' };
  } }),
};

function simulate(plan, seed, { gyroNoise = 0.3, accNoise = 0.004, scale = 1.012 } = {}) {
  const r = rng(seed), segs = [];
  let t = 0;
  for (const s of plan) {
    const o = { ...s }, made = SEG[s.k](o, r);
    segs.push({ ...o, ...made, t0: t, base: s.base });
    t += o.dur;
  }
  const total = t, state = tt => {
    let i = segs.length - 1; while (i > 0 && segs[i].t0 > tt) i--;
    const s = segs[i], st = s.f(Math.min(s.dur, tt - s.t0));
    let head = st.head; for (let j = 0; j < i; j++) head += segs[j].f(segs[j].dur).head;
    return { ...st, head, base: st.base || s.base };
  };
  const rec = { t: [], ax: [], ay: [], az: [], gx: [], gy: [], gz: [] }, dt = 1 / 60, h = 0.002, bias = [0.15, -0.1, 0.2];
  for (let k = 0; k * dt < total; k++) {
    const tt = k * dt + 0.0015 * randn(r), s = state(Math.max(0, tt)), R = rot(s.base, s.pitch, s.head);
    const f = [s.aw[0], s.aw[1], s.aw[2] + 1];
    const s2 = state(Math.min(total, Math.max(0, tt) + h)), dp = (s2.pitch - s.pitch) / h, dh = (s2.head - s.head) / h;
    /* Angular velocity in the world frame: heading about Z, pitch about the heading-rotated Y axis. */
    const w = [-Math.sin(s.head) * dp, Math.cos(s.head) * dp, dh];
    rec.t.push(+(Math.max(0, tt)).toFixed(4));
    ['ax', 'ay', 'az'].forEach((c, a) => rec[c].push(G * (scale * (R[a][0] * f[0] + R[a][1] * f[1] + R[a][2] * f[2]) + accNoise * randn(r))));
    ['gx', 'gy', 'gz'].forEach((c, a) => rec[c].push(s2.base === s.base ? (R[a][0] * w[0] + R[a][1] * w[1] + R[a][2] * w[2]) / D + bias[a] + gyroNoise * randn(r) : bias[a]));
  }
  for (let i = 1; i < rec.t.length; i++) if (rec.t[i] <= rec.t[i - 1]) rec.t[i] = rec.t[i - 1] + 0.001;
  return { rec, segs };
}

export const EXAMPLES = {
  walk: {
    label: 'Walk and turn', placement: 'pocket',
    about: 'A phone in a front trouser pocket: standing, walking at an easy pace with a 180° turn halfway, then standing again.',
    make() { const p = [{ k: 'stand', dur: 4, base: 'pocket' }, { k: 'walk', dur: 30, cadence: 108, cv: 0.025, turns: [{ at: 14, angle: 180, dur: 2.2 }], base: 'pocket' }, { k: 'stand', dur: 4, base: 'pocket' }];
      const s = simulate(p, 7); return { ...s, truth: { steps: s.segs[1].truthSteps, cadence: 108, turns: [180] } }; },
  },
  run: {
    label: 'Run', placement: 'pocket',
    about: 'A phone in a front trouser pocket: standing, then running at about 168 steps per minute, then standing.',
    make() { const p = [{ k: 'stand', dur: 4, base: 'pocket' }, { k: 'walk', run: true, dur: 22, cadence: 168, cv: 0.02, base: 'pocket' }, { k: 'stand', dur: 4, base: 'pocket' }];
      const s = simulate(p, 11); return { ...s, truth: { steps: s.segs[1].truthSteps, cadence: 168 } }; },
  },
  sts: {
    label: 'Five sit-to-stands', placement: 'pocket',
    about: 'A phone in a front trouser pocket: the five-times sit-to-stand test. Sit, then stand up fully and sit down again five times, as fast as is safe.',
    make() {
      const p = [{ k: 'sit', dur: 4, base: 'pocket' }];
      for (let i = 0; i < 5; i++) p.push({ k: 'rise', up: true, dur: 0.9, base: 'pocket' }, { k: 'stand', dur: 0.35, base: 'pocket' }, { k: 'rise', up: false, dur: 0.9, base: 'pocket' }, { k: 'sit', dur: 0.25, base: 'pocket' });
      p.push({ k: 'sit', dur: 3, base: 'pocket' });
      const s = simulate(p, 3);
      return { ...s, truth: { stands: 5, time: 4 * 2.4 + 0.9 } };
    },
  },
  jumps: {
    label: 'Three jumps', placement: 'pocket',
    about: 'A phone held firmly in a zipped pocket: three vertical jumps, each a little higher, a few seconds apart.',
    make() {
      const fl = [0.38, 0.44, 0.5], p = [{ k: 'stand', dur: 3, base: 'pocket' }];
      for (const f of fl) p.push({ k: 'jump', flight: f, dur: 1.6 + f, base: 'pocket' }, { k: 'stand', dur: 2.5, base: 'pocket' });
      const s = simulate(p, 5);
      return { ...s, truth: { flights: fl, heights: fl.map(f => G * f * f / 8) } };
    },
  },
  tremor: {
    label: 'Hold still, then shake', placement: 'hand',
    about: 'A phone held in an outstretched hand: 15 seconds as still as possible (small 9 Hz physiological tremor), then 15 seconds of a 5 Hz tremor-like shake.',
    make() { const p = [{ k: 'tremor', freq: 9, amp: 0.006, dur: 15, base: 'hand' }, { k: 'tremor', freq: 5, amp: 0.06, dur: 15, base: 'hand' }];
      const s = simulate(p, 9); return { ...s, truth: { freqs: [9, 5] } }; },
  },
  drop: {
    label: 'Drop onto a bed', placement: 'hand',
    about: 'A phone held still in the hand, dropped about 60 cm onto a bed, where it lands flat. Free fall reads 0 g, the landing a sharp peak.',
    make() { const p = [{ k: 'tremor', freq: 9, amp: 0.004, dur: 4, base: 'hand' }, { k: 'drop', flight: 0.35, dur: 5, base: 'hand' }];
      const s = simulate(p, 13); return { ...s, truth: { flight: 0.35 } }; },
  },
  mixed: {
    label: 'A bit of everything', placement: 'pocket',
    about: 'A phone in a front trouser pocket: sitting, standing up, walking with a turn, running, two jumps, and sitting down again.',
    make() {
      const P = 'pocket', p = [{ k: 'sit', dur: 8, base: P }, { k: 'rise', up: true, dur: 1, base: P }, { k: 'stand', dur: 3, base: P },
        { k: 'walk', dur: 24, cadence: 112, cv: 0.03, turns: [{ at: 12, angle: 90, dur: 1.5 }], base: P }, { k: 'stand', dur: 2, base: P },
        { k: 'walk', run: true, dur: 15, cadence: 164, cv: 0.02, base: P }, { k: 'stand', dur: 4, base: P },
        { k: 'jump', flight: 0.42, dur: 2, base: P }, { k: 'stand', dur: 2.5, base: P }, { k: 'jump', flight: 0.46, dur: 2, base: P }, { k: 'stand', dur: 3, base: P },
        { k: 'rise', up: false, dur: 1, base: P }, { k: 'sit', dur: 6, base: P }];
      const s = simulate(p, 21);
      return { ...s, truth: { steps: s.segs[3].truthSteps + s.segs[5].truthSteps } };
    },
  },
};
