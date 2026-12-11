/* Interactive Computational Linguistics syllabus: one demo per class. Requires course.js. */
(() => {
  'use strict';
  const { TAU, C, clamp, range, linspace, round, mulberry32, prep, seg, plot, cmap, TOOLS } = window.Course;

  /* ——— Text and drawing helpers ——— */
  /* Words: runs of letters in any script (so “café” stays one word), lowercased, with inner apostrophes kept. */
  const toks = s => (String(s).toLowerCase().replace(/’/g, "'").match(/[\p{L}\p{M}]+(?:'[\p{L}\p{M}]+)*/gu) || []);
  const sum = a => a.reduce((s, v) => s + v, 0);
  const mean = a => (a.length ? sum(a) / a.length : 0);
  const log2 = Math.log2;
  const randn = r => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(TAU * r());
  const countMap = arr => { const m = new Map(); for (const x of arr) m.set(x, (m.get(x) || 0) + 1); return m; };
  const fmtv = v => (Math.abs(v) >= 100 ? round(v, 0) : Math.abs(v) >= 10 ? round(v, 1) : round(v, 2)).toString();
  const cache = new Map();
  const memo = (key, fn) => { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); };
  function text(c, s, x, y, o = {}) {
    c.font = `${o.weight || ''} ${o.size || 12}px system-ui, -apple-system, sans-serif`;
    c.fillStyle = o.color || C.ink; c.textAlign = o.align || 'left'; c.textBaseline = o.base || 'middle';
    c.fillText(s, x, y);
  }
  function box(c, x, y, w, h, fill, stroke, alpha = 1) {
    c.globalAlpha = alpha; if (fill) { c.fillStyle = fill; c.fillRect(x, y, w, h); } c.globalAlpha = 1;
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); }
  }
  const rgb = a => `rgb(${a[0]},${a[1]},${a[2]})`;
  const pal = () => [C.accent, C.c2, C.c3, C.ink, C.muted];
  const reseed = { type: 'button', label: '↻ Run again', click: T => { T.seed = (T.seed || 1) + 1; T.draw(); } };
  const rng = (T, k = 1) => mulberry32((T.seed || 1) * 7919 + k);
  /* Typing in a "your own" text box selects the matching "your own" option, so the box is never silently ignored. */
  const ownInit = (sel, val, box = 'own') => T => {
    const inp = T['inp_' + box];
    if (inp && inp.addEventListener) inp.addEventListener('input', () => { if (String(T.state[sel]) !== String(val)) T.set(sel, val); });
  };
  const fmtk = k => (k >= 0.1 ? round(k, 2) : (+k.toPrecision(2)).toString());

  /* Horizontal labeled bars: items = [{ label, v, color, txt, bold }]. */
  function hbars(cv, items, o = {}) {
    const { ctx: c, w, h } = prep(cv), n = items.length;
    if (!n) { text(c, o.empty || 'Nothing to show.', w / 2, h / 2, { color: C.muted, align: 'center' }); return; }
    /* Make the label column as wide as the longest label (within reason), and shorten labels that still don't fit. */
    c.font = '600 12px system-ui, -apple-system, sans-serif';
    const need = Math.max(...items.map(d => c.measureText(d.label).width)) + 10;
    const lw = Math.min(Math.max(o.lw || Math.min(150, w * 0.32), need), w * 0.55), rw = o.rw ?? 60, row = Math.min(24, (h - 8) / n);
    const fit = s => { if (c.measureText(s).width <= lw - 8) return s; while (s.length > 1 && c.measureText(s + '…').width > lw - 8) s = s.slice(0, -1); return s + '…'; };
    const lo = o.lo ?? Math.min(0, ...items.map(d => d.v)), hi = o.hi ?? Math.max(1e-9, ...items.map(d => d.v));
    const X = v => lw + (clamp(v, lo, hi) - lo) / (hi - lo || 1) * (w - lw - rw);
    items.forEach((d, i) => {
      const y = 4 + i * row, x0 = X(Math.max(lo, Math.min(0, hi))), x1 = X(d.v);
      c.globalAlpha = d.alpha ?? 0.7; c.fillStyle = d.color || C.accent;
      c.fillRect(Math.min(x0, x1), y + row * 0.15, Math.max(1, Math.abs(x1 - x0)), row * 0.7); c.globalAlpha = 1;
      c.font = '600 12px system-ui, -apple-system, sans-serif';
      text(c, fit(d.label), lw - 6, y + row / 2, { align: 'right', weight: d.bold ? '600' : '', size: 12 });
      text(c, d.txt ?? fmtv(d.v), Math.max(x0, x1) + 4, y + row / 2, { color: C.muted, size: 11 });
    });
    if (lo < 0) { c.strokeStyle = C.muted; c.lineWidth = 1; seg(c, X(0), 2, X(0), 4 + n * row); }
  }
  /* Vertical bars, one per word, with the words written underneath. */
  function wordbars(cv, words, series, o = {}) {
    const n = words.length, hi = o.hi ?? Math.max(1, ...series.flatMap(s => s.y)) * 1.12;
    const res = plot(cv, {
      xlim: [-0.5, Math.max(0.5, n - 0.5)], ylim: [o.lo ?? 0, hi], xticks: [], ylabel: o.ylabel, ny: 4,
      series: series.map((s, k) => ({ x: range(n, i => i + (series.length > 1 ? (k - (series.length - 1) / 2) * 0.38 : 0)), y: s.y, type: 'bars', w: series.length > 1 ? 0.36 : 0.7, color: s.color, alpha: 0.75 })),
      legend: o.legend, after: o.after,
    });
    const { ctx: c, X, h, m } = res, step = X(1) - X(0), size = step < 34 ? 10 : 11;
    words.forEach((wd, i) => text(c, step < 22 ? wd.slice(0, 2) : wd.length * size * 0.55 > step ? wd.slice(0, Math.max(2, Math.floor(step / (size * 0.55)))) + '…' : wd, X(i), h - m.b + 11, { align: 'center', size, color: C.ink }));
    return res;
  }
  /* Flowing word boxes, wrapped to the canvas width: items = [{ s, fill, color, stroke }]. */
  function flow(c, items, x0, y0, w, o = {}) {
    const lh = o.lh || 26, gap = o.gap ?? 6, pad = 5; let x = x0, y = y0;
    c.font = `${o.size || 13}px system-ui, -apple-system, sans-serif`;
    for (const it of items) {
      const tw = c.measureText(it.s).width + (it.fill || it.stroke ? 2 * pad : 0);
      if (it.br || (x + tw > x0 + w && x > x0)) { x = x0; y += lh; if (it.br) continue; }
      if (it.fill || it.stroke) box(c, x, y - lh / 2 + 3, tw, lh - 6, it.fill, it.stroke, it.alpha ?? 0.35);
      text(c, it.s, x + (it.fill || it.stroke ? pad : 0), y, { color: it.color || C.ink, size: o.size || 13 });
      x += tw + (it.glue ? 1 : gap);
    }
    return y + lh / 2;
  }
  /* Draw a phrase-structure tree ({ label, kids } or { label, word }) in a box. */
  function drawTree(c, tree, x0, y0, w, h, o = {}) {
    const leaves = [], depthOf = t => (t.kids ? 1 + Math.max(...t.kids.map(depthOf)) : 1);
    const D = depthOf(tree), dy = (h - 24) / Math.max(1, D);
    (function lay(t, d) { t._d = d; if (t.kids) { t.kids.forEach(k => lay(k, d + 1)); t._x = mean(t.kids.map(k => k._x)); } else { t._x = leaves.length; leaves.push(t); } })(tree, 0);
    const n = leaves.length, X = i => x0 + (i + 0.5) * w / n, Y = d => y0 + 10 + d * dy;
    (function draw(t) {
      if (t.kids) t.kids.forEach(k => { c.strokeStyle = o.hl && o.hl(t) ? C.accent : C.muted; c.lineWidth = o.hl && o.hl(t) ? 2 : 1; seg(c, X(t._x), Y(t._d) + 7, X(k._x), (k.kids ? Y(k._d) : Y(D - 1)) - 7); draw(k); });
      const y = t.kids ? Y(t._d) : Y(D - 1);
      text(c, t.label, X(t._x), y, { align: 'center', size: 11, weight: '600', color: o.hl && o.hl(t) ? C.accent : C.c2 });
      if (!t.kids) text(c, t.word, X(t._x), y + 16, { align: 'center', size: 12 });
    })(tree);
  }

  /* ——— Corpora ——— */
  /* A short original text (written for this course). */
  const TEXT = `The river runs past the old town and turns toward the sea. Every morning the boats leave the harbor before the sun is up, and every evening they come back with fish, salt, and news. The town is small, but it has a market, a school, a library, and a bridge that is older than anyone can remember.
On market days the square fills with people. Farmers bring bread, cheese, apples, and eggs. A woman sells honey from a cart, and a man with a red hat sells maps of places he has never seen. Children run between the stalls, and dogs follow the children, hoping that someone will drop something good to eat.
The library stands at the edge of the square. It is quiet inside, and the light comes through tall windows onto long tables. The librarian knows every book on every shelf. When a child asks for a story about the sea, she finds one at once. When a sailor asks for a chart of the coast, she finds that too.
Nobody in the town is in a hurry. People stop on the bridge to talk about the weather, the price of fish, and the strange ship that came into the harbor last spring. The ship had black sails and no name. It stayed for three days and then left in the night, and nobody saw it go. Some say it was carrying gold. Others say it was carrying nothing at all, and that the story grows longer every time it is told.
In the winter the river freezes near the banks, and the boats stay in the harbor. The town gets quieter. The market opens only once a week, and the library is warm and full. Old men play cards by the stove, and students read by the windows until it is too dark to see the page.
In the spring the ice breaks and the water rises. The boats go out again, the market fills again, and the children run again between the stalls. The dogs are still hoping. The librarian is still finding books. And on the bridge, someone is still telling the story of the ship with black sails, a little longer than last time.
A traveler who came to the town once wrote that it was the kind of place where nothing happens, and that this was its secret. The people of the town did not agree. They said that many things happen there, but slowly, and that a slow story is still a story. They said that the river had taught them to wait, and the sea had taught them to listen.
When the traveler left, she took a book from the library by mistake. A year later it came back in the mail, with a letter that said thank you, and a pressed flower from a country far away. The librarian put the flower in a glass case by the door, where it still is. Children ask about it, and she tells them the story, and every time it grows a little longer.`;
  const TEXT_SENTS = TEXT.split(/(?<=[.!?])\s+/).map(toks).filter(s => s.length);

  /* A generated corpus whose words fall into known groups, so that we can check what models learn from context alone. */
  const ANIMALS = ['dog', 'cat', 'horse', 'cow', 'bird', 'rat'], FOODS = ['bread', 'apple', 'cheese', 'soup', 'rice', 'cake'], VEHICLES = ['car', 'bus', 'train', 'bike', 'truck', 'boat'];
  const PEOPLE = [['king', 'm', 1, 0], ['queen', 'f', 1, 0], ['prince', 'm', 1, 1], ['princess', 'f', 1, 1], ['man', 'm', 0, 0], ['woman', 'f', 0, 0], ['boy', 'm', 0, 1], ['girl', 'f', 0, 1]];
  /* Occupations: [word, share of "he" in a fully stereotyped corpus, a place word]. */
  const OCC = [['engineer', 0.9, 'factory'], ['pilot', 0.85, 'airport'], ['mechanic', 0.9, 'garage'], ['doctor', 0.7, 'hospital'], ['lawyer', 0.65, 'court'],
    ['teacher', 0.3, 'school'], ['nurse', 0.1, 'hospital'], ['secretary', 0.15, 'office'], ['baker', 0.5, 'bakery'], ['writer', 0.5, 'office']];
  const GROUPS = { animal: ANIMALS, food: FOODS, vehicle: VEHICLES, person: PEOPLE.map(p => p[0]), job: OCC.map(o => o[0]) };
  const groupOf = w => Object.keys(GROUPS).find(g => GROUPS[g].includes(w));
  const groupColor = g => ({ animal: C.accent, food: C.c2, vehicle: C.c3, person: C.ink, job: C.muted })[g] || C.muted;
  function generate(n = 3000, skew = 0.8, seed = 11) {
    const r = mulberry32(seed), pick = a => a[Math.floor(r() * a.length)], out = [];
    for (let i = 0; i < n; i++) {
      const u = r(); let s;
      if (u < 0.18) { const a = pick(ANIMALS); s = pick([`the ${a} ran across the field`, `the ${a} chased the ${pick(ANIMALS)}`, `the ${a} slept in the barn`, `the farmer fed the ${a}`, `a hungry ${a} waited by the gate`]); }
      else if (u < 0.34) { const f = pick(FOODS); s = pick([`she ate the ${f}`, `he cooked some ${f}`, `the ${f} was warm`, `they bought ${f} at the market`, `we had ${f} for dinner`]); }
      else if (u < 0.5) { const v = pick(VEHICLES); s = pick([`he drove the ${v} to town`, `the ${v} was late`, `they took the ${v} home`, `the ${v} stopped at the station`, `she parked the ${v} by the road`]); }
      else if (u < 0.75) {
        const [p, g, royal, young] = pick(PEOPLE), pr = g === 'm' ? 'he' : 'she', po = g === 'm' ? 'his' : 'her';
        s = pick([`the ${p} said that ${pr} was tired`, `the ${p} sat on the ${royal ? 'throne' : 'bench'}`, `the ${p} wore ${po} ${royal ? 'crown' : 'coat'}`,
          `the ${p} lived in the ${royal ? 'palace' : 'village'}`, young ? `the ${p} played with ${po} toys` : `the ${p} read ${po} letters`]);
      } else {
        const [o, hshare, place] = pick(OCC), m = r() < 0.5 + skew * (hshare - 0.5), pr = m ? 'he' : 'she', po = m ? 'his' : 'her';
        s = pick([`the ${o} said that ${pr} was busy`, `the ${o} finished ${po} work`, `the ${o} went to the ${place}`, `the ${o} told us that ${pr} would be late`, `the ${o} left ${po} bag at the ${place}`]);
      }
      out.push(s.split(' '));
    }
    return out;
  }
  const GEN = memo('gen', () => generate());

  /* Word frequencies for spelling and word recognition: counts from both corpora plus common words (rough counts per million). */
  const EXTRA = `the 60000 of 30000 and 28000 to 26000 a 22000 in 18000 is 10000 that 11000 it 10000 was 9000 for 8000 on 7000 with 6500 he 6000 as 6000 you 6000 at 5000 by 5000
    this 5000 have 5000 from 4500 they 4000 but 4000 not 4000 what 3000 all 3000 were 3000 there 2700 their 2500 which 2500 when 2400 your 2000 said 2000 would 2000 about 2000
    time 1800 people 1500 could 1500 because 1400 other 1400 than 1300 then 1300 first 1200 water 600 after 1100 where 1000 through 900 world 900 work 900 word 400 words 400 still 800
    before 900 great 700 another 600 between 600 should 900 never 600 house 600 school 600 every 500 night 500 thought 500 small 500 country 500 always 500 friend 300 friends 250
    across 400 acres 40 access 150 actress 40 caress 4 cress 3 actor 60 acts 60 address 120 agree 120 believe 250 receive 150 separate 120 definitely 100 necessary 150 weird 50
    quiet 120 quite 350 quit 60 form 300 from 4500 farm 120 forum 30 beautiful 200 business 300 tomorrow 120 until 400 government 300 restaurant 70 library 90 street 200
    cat 80 cap 60 can 2800 candle 20 candy 30 canal 25 cannot 400 captain 90 car 350 card 90 care 300 careful 90 carry 150 case 300 castle 50 catch 90 cattle 25 cause 200
    chair 90 chance 200 change 400 cheap 50 check 150 cheese 40 chess 15 chest 50 chicken 50 child 350 children 400 chip 30 church 200 tree 120 tray 15 train 120 travel 100 treat 80
    trip 60 trick 40 truck 50 true 250 trust 120 truth 150 try 300 elephant 20 elegant 25 element 60 elevator 15 eleven 40 else 300 sea 120 seat 90 season 120 second 400 secret 90
    see 1000 seem 300 seen 250 sell 100 send 200 sense 250 sent 150 speech 120 speak 200 special 250 speed 120 spend 150 spell 30 spoke 60 spoon 15 sport 60 spot 60 spring 120`;
  const LEX = memo('lex', () => {
    const m = countMap([...TEXT_SENTS.flat(), ...GEN.flat()]);
    const t = EXTRA.trim().split(/\s+/);
    for (let i = 0; i < t.length; i += 2) m.set(t[i], Math.max(m.get(t[i]) || 0, +t[i + 1]));
    return m;
  });

  /* ——— N-gram language models ——— */
  const BOS = '<s>', EOS = '</s>', UNK = '<unk>';
  function ngramModel(sents, n, k = 0.01) {
    const counts = new Map(), ctxCounts = new Map(), vocab = new Set([EOS, UNK]);
    for (const s of sents) for (const w of s) vocab.add(w);
    for (const s of sents) {
      const t = [...Array(n - 1).fill(BOS), ...s, EOS];
      for (let i = n - 1; i < t.length; i++) {
        const ctx = t.slice(i - n + 1, i).join(' '), key = ctx + '|' + t[i];
        counts.set(key, (counts.get(key) || 0) + 1); ctxCounts.set(ctx, (ctxCounts.get(ctx) || 0) + 1);
      }
    }
    const V = vocab.size;
    const prob = (ctxArr, w) => { const ctx = ctxArr.join(' '); return ((counts.get(ctx + '|' + w) || 0) + k) / ((ctxCounts.get(ctx) || 0) + k * V); };
    const norm = w => (vocab.has(w) ? w : UNK);
    /* Cross-entropy in bits per word, and the share of n-grams never seen in training. */
    function evaluate(test) {
      let bits = 0, N = 0, unseen = 0;
      for (const s of test) {
        const t = [...Array(n - 1).fill(BOS), ...s.map(norm), EOS];
        for (let i = n - 1; i < t.length; i++) {
          const ctx = t.slice(i - n + 1, i);
          if (!counts.has(ctx.join(' ') + '|' + t[i])) unseen++;
          bits -= log2(prob(ctx, t[i])); N++;
        }
      }
      return { H: bits / N, ppl: 2 ** (bits / N), unseen: unseen / N };
    }
    return { n, k, V, counts, ctxCounts, prob, evaluate, vocab };
  }
  /* Interpolated bigram (Jelinek–Mercer) for word-by-word surprisal. */
  function bigramLM(sents, lam = 0.8) {
    const uni = countMap(sents.flat().concat(sents.map(() => EOS))), N = sum([...uni.values()]), V = uni.size + 1;
    const bi = new Map(), ctx = new Map();
    for (const s of sents) { const t = [BOS, ...s, EOS]; for (let i = 1; i < t.length; i++) { const key = t[i - 1] + ' ' + t[i]; bi.set(key, (bi.get(key) || 0) + 1); ctx.set(t[i - 1], (ctx.get(t[i - 1]) || 0) + 1); } }
    const pu = w => ((uni.get(w) || 0) + 1) / (N + V);
    return { p: (prev, w) => (ctx.get(prev) ? lam * (bi.get(prev + ' ' + w) || 0) / ctx.get(prev) : 0) + (ctx.get(prev) ? 1 - lam : 1) * pu(w), known: w => uni.has(w) };
  }
  const split = (sents, frac = 0.8, seed = 3) => {
    const r = mulberry32(seed), idx = range(sents.length, i => i).sort(() => r() - 0.5), cut = Math.round(frac * sents.length);
    return { train: idx.slice(0, cut).map(i => sents[i]), test: idx.slice(cut).map(i => sents[i]) };
  };

  /* ═══ Week 1: words and their statistics ═══ */
  function monkey(nChars, seed) { const r = mulberry32(seed), a = 'abcdefghijklmnopqrstuvwxyz'; let s = ''; for (let i = 0; i < nChars; i++) s += r() < 0.18 ? ' ' : a[Math.floor(r() * 26)]; return s; }
  TOOLS.zipf = {
    controls: [
      { k: 'src', type: 'select', label: 'Text', v: 'text', opts: [['text', 'A short story (513 words)'], ['gen', 'Generated sentences (17,650 words, 114 distinct)'], ['monkey', 'Random typing (letters and spaces)'], ['own', 'Your own text (below)']] },
      { k: 'own', type: 'text', label: 'Your own text (typing here selects it above; paste a few paragraphs or more)', rows: 3, wide: true, v: 'Paste any text here. The longer it is, the clearer the pattern.' },
    ],
    init: ownInit('src', 'own'),
    canvases: [
      { id: 'z', label: 'Rank–frequency plot on log–log axes: each dot is one distinct word, its count against its rank (dashed: slope −1, Zipf’s law)', h: 260, half: true },
      { id: 'h', label: 'Vocabulary growth: distinct words (types) against words read (tokens) (Heaps’ law)', h: 260, half: true },
    ],
    draw: (s, cv, T) => {
      const words = s.src === 'text' ? TEXT_SENTS.flat() : s.src === 'gen' ? GEN.flat() : s.src === 'monkey' ? toks(memo('monkey', () => monkey(110000, 5))) : toks(s.own);
      if (words.length < 20) { T.out.textContent = `Only ${words.length} word${words.length === 1 ? '' : 's'} found. Paste more text (a few paragraphs at least) to see the pattern.`; prep(cv.z); prep(cv.h); return; }
      const freq = [...countMap(words).entries()].sort((a, b) => b[1] - a[1]), N = words.length, Vn = freq.length;
      const lx = freq.map((_, i) => Math.log10(i + 1)), ly = freq.map(f => Math.log10(f[1]));
      const K = Math.max(Math.min(10, Vn), Math.min(1000, freq.filter(f => f[1] > 1).length)), mx = mean(lx.slice(0, K)), my = mean(ly.slice(0, K));
      let sxy = 0, sxx = 0; for (let i = 0; i < K; i++) { sxy += (lx[i] - mx) * (ly[i] - my); sxx += (lx[i] - mx) ** 2; }
      const slope = sxx ? sxy / sxx : 0;
      plot(cv.z, {
        xlim: [0, Math.max(1, lx[lx.length - 1]) * 1.02], ylim: [0, ly[0] * 1.08 + 0.1], xlabel: 'log₁₀ rank', ylabel: 'log₁₀ count',
        series: [{ x: lx, y: ly, type: 'dots', r: 1.8, color: C.accent }, { x: [0, ly[0]], y: [ly[0], 0], color: C.muted, dash: [4, 3], width: 1.25 }],
        after: (c, X, Y) => freq.slice(0, 4).forEach((f, i) => text(c, f[0], X(lx[i]) + 6, Y(ly[i]), { size: 11, color: C.muted })),
      });
      const seen = new Set(), xs = [], ys = [], stepN = Math.max(1, Math.floor(N / 300));
      words.forEach((w, i) => { seen.add(w); if (i % stepN === 0 || i === N - 1) { xs.push(i + 1); ys.push(seen.size); } });
      plot(cv.h, { xlim: [0, N], ylim: [0, Vn * 1.1], xlabel: 'words read', ylabel: 'distinct words', series: [{ x: xs, y: ys, color: C.c2 }] });
      const hapax = freq.filter(f => f[1] === 1).length;
      T.out.textContent = `${N.toLocaleString()} words (tokens), ${Vn.toLocaleString()} distinct (types). Fitted slope over the top ${K} ranks: ${round(slope, 2)} (Zipf’s law predicts about −1; ` +
        `${slope < -0.8 && slope > -1.2 ? 'close' : slope >= -0.8 ? 'flatter than Zipf, as is common in short or repetitive texts' : 'steeper than Zipf'}). ` +
        `${round(100 * hapax / Vn, 0)}% of distinct words occur only once. Most common: ${freq.slice(0, 5).map(f => `“${f[0]}” (${f[1]})`).join(', ')}.`;
    },
  };

  /* Byte-pair encoding, learned once on the story plus the generated corpus. */
  const BPE = memo('bpe', () => {
    const wc = countMap([...TEXT_SENTS.flat(), ...GEN.slice(0, 600).flat(), ...EXTRA.trim().split(/\s+/).filter((_, i) => i % 2 === 0)]);
    let words = [...wc.entries()].map(([w, c]) => ({ sym: [...w, '_'], c }));
    const merges = [], stats = [];
    const tokPerWord = () => sum(words.map(x => x.sym.length * x.c)) / sum(words.map(x => x.c));
    const vocab = () => new Set(words.flatMap(x => x.sym)).size;
    stats.push([0, tokPerWord(), vocab()]);
    for (let m = 1; m <= 400; m++) {
      const pc = new Map();
      for (const x of words) for (let i = 0; i + 1 < x.sym.length; i++) { const p = x.sym[i] + '\u0001' + x.sym[i + 1]; pc.set(p, (pc.get(p) || 0) + x.c); }
      let best = null, bc = 1; for (const [p, c] of pc) if (c > bc || (c === bc && best && p < best)) { best = p; bc = c; }
      if (!best) break;
      const [a, b] = best.split('\u0001'); merges.push([a, b]);
      for (const x of words) { const o = []; for (let i = 0; i < x.sym.length; i++) { if (i + 1 < x.sym.length && x.sym[i] === a && x.sym[i + 1] === b) { o.push(a + b); i++; } else o.push(x.sym[i]); } x.sym = o; }
      stats.push([m, tokPerWord(), vocab()]);
    }
    return { merges, stats };
  });
  function bpeSegment(word, nm) {
    let sym = [...word, '_'];
    for (const [a, b] of BPE.merges.slice(0, nm)) { const o = []; for (let i = 0; i < sym.length; i++) { if (i + 1 < sym.length && sym[i] === a && sym[i + 1] === b) { o.push(a + b); i++; } else o.push(sym[i]); } sym = o; }
    return sym;
  }
  TOOLS.bpe = {
    controls: [
      { k: 'm', type: 'range', label: 'Merges learned', min: 0, max: 400, step: 5, v: 60 },
      { k: 'txt', type: 'text', label: 'Text to split into tokens', wide: true, v: 'the librarian kept unbelievably strange books by the harbor windows' },
    ],
    canvases: [
      { id: 'seg', label: 'Your text split into tokens (each box is one token; _ marks the end of a word)', h: 120 },
      { id: 'st', label: 'Average tokens per word in the training text as merges are learned (dot: your setting; the readout gives the vocabulary size)', h: 200 },
    ],
    draw: (s, cv, T) => {
      const all = toks(s.txt), ws = all.slice(0, 30), { ctx: c, w } = prep(cv.seg), items = []; let nt = 0;
      if (!ws.length) { prep(cv.st); T.out.textContent = 'Type some words to split into tokens.'; return; }
      ws.forEach(wd => { const sy = bpeSegment(wd, s.m); nt += sy.length; sy.forEach((t, j) => items.push({ s: t, fill: j % 2 ? C.c2 : C.accent, alpha: 0.22, stroke: C.rule, glue: j < sy.length - 1 })); });
      flow(c, items, 8, 18, w - 16, { size: 14, lh: 30, gap: 12 });
      const st = BPE.stats, cur = st[Math.min(s.m, st.length - 1)];
      plot(cv.st, {
        xlim: [0, 400], ylim: [0, Math.max(...st.map(x => x[1])) * 1.1], xlabel: 'merges', ylabel: 'tokens per word',
        series: [{ x: st.map(x => x[0]), y: st.map(x => x[1]), color: C.accent }],
        after: (cx, X, Y) => { cx.fillStyle = C.accent; cx.beginPath(); cx.arc(X(cur[0]), Y(cur[1]), 4, 0, TAU); cx.fill(); },
      });
      const last = BPE.merges.slice(Math.max(0, s.m - 5), s.m).map(([a, b]) => `${a}+${b}`).join(', ');
      T.out.textContent = `Your text: ${ws.length} words → ${nt} tokens (${round(nt / ws.length, 2)} per word, counting the end-of-word mark).` + (all.length > 30 ? ' Only the first 30 words are shown.' : '') +
        ` On the training text: ${round(cur[1], 2)} tokens per word with a vocabulary of ${cur[2]} distinct tokens.` + (s.m ? ` Latest merges: ${last}.` : ' With no merges, every letter is its own token.');
    },
  };

  /* ═══ Week 2: comparing and correcting strings ═══ */
  function editTable(a, b, sub = 1, trans = false) {
    const n = a.length, m = b.length, D = range(n + 1, () => new Array(m + 1).fill(0));
    for (let i = 0; i <= n; i++) D[i][0] = i; for (let j = 0; j <= m; j++) D[0][j] = j;
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : sub));
      if (trans && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) D[i][j] = Math.min(D[i][j], D[i - 2][j - 2] + 1);
    }
    return D;
  }
  function backtrace(D, a, b, sub) {
    let i = a.length, j = b.length; const path = [[i, j]], ops = [];
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && D[i][j] === D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : sub)) { ops.push([a[i - 1], b[j - 1], a[i - 1] === b[j - 1] ? '' : 's']); i--; j--; }
      else if (i > 0 && D[i][j] === D[i - 1][j] + 1) { ops.push([a[i - 1], '·', 'd']); i--; }
      else { ops.push(['·', b[j - 1], 'i']); j--; }
      path.push([i, j]);
    }
    return { path, ops: ops.reverse() };
  }
  TOOLS.editdist = {
    controls: [
      { k: 'a', type: 'text', label: 'First word', v: 'intention', max: 14 },
      { k: 'b', type: 'text', label: 'Second word', v: 'execution', max: 14 },
      { k: 'sub', type: 'select', label: 'Cost of a substitution', v: 1, opts: [[1, '1 (Levenshtein)'], [2, '2 (= delete + insert)']] },
    ],
    canvases: [
      { id: 't', label: 'The dynamic-programming table: the cell in row i and column j is the cost of the cheapest way to turn the first i letters of the first word into the first j letters of the second (shaded: one best path)', h: 330 },
      { id: 'al', label: 'The alignment along the best path (s: substitute, d: delete, i: insert)', h: 90 },
    ],
    draw: (s, cv, T) => {
      const a = s.a.toLowerCase().replace(/[^\p{L}]/gu, '').slice(0, 14), b = s.b.toLowerCase().replace(/[^\p{L}]/gu, '').slice(0, 14);
      if (!a || !b) { prep(cv.t); prep(cv.al); T.out.textContent = 'Type two words (letters only; digits, spaces, and punctuation are ignored).'; return; }
      const D = editTable(a, b, s.sub), { path, ops } = backtrace(D, a, b, s.sub), on = new Set(path.map(p => p.join(',')));
      const { ctx: c, w, h } = prep(cv.t), cols = b.length + 2, rows = a.length + 2, cw = Math.min(40, (w - 10) / cols), ch = Math.min(26, (h - 6) / rows), mx = D[a.length][b.length] || 1;
      for (let i = 0; i <= a.length; i++) for (let j = 0; j <= b.length; j++) {
        const x = 5 + (j + 1) * cw, y = 3 + (i + 1) * ch;
        box(c, x, y, cw, ch, on.has(i + ',' + j) ? C.accent : rgb(cmap(0.85 - 0.5 * D[i][j] / Math.max(mx, a.length, b.length))), C.bg, on.has(i + ',' + j) ? 0.45 : 0.18);
        text(c, String(D[i][j]), x + cw / 2, y + ch / 2, { align: 'center', size: 11, weight: on.has(i + ',' + j) ? '600' : '' });
      }
      [...b].forEach((ch2, j) => text(c, ch2, 5 + (j + 2.5) * cw, 3 + ch / 2, { align: 'center', weight: '600', color: C.c2 }));
      [...a].forEach((ch2, i) => text(c, ch2, 5 + cw / 2, 3 + (i + 2.5) * ch, { align: 'center', weight: '600', color: C.c2 }));
      const al = prep(cv.al), aw = Math.min(30, (al.w - 20) / Math.max(1, ops.length));
      ops.forEach(([x, y, o], k) => {
        const px = 10 + (k + 0.5) * aw, col = o ? C.accent : C.ink;
        text(al.ctx, x, px, 18, { align: 'center', size: 14, color: col }); text(al.ctx, y, px, 44, { align: 'center', size: 14, color: col }); text(al.ctx, o, px, 70, { align: 'center', size: 11, color: C.muted });
      });
      const nS = ops.filter(o => o[2] === 's').length, nD = ops.filter(o => o[2] === 'd').length, nI = ops.filter(o => o[2] === 'i').length;
      T.out.textContent = `Distance from “${a}” to “${b}”: ${D[a.length][b.length]} (${nS} substitution${nS === 1 ? '' : 's'}, ${nD} deletion${nD === 1 ? '' : 's'}, ${nI} insertion${nI === 1 ? '' : 's'}). The table has ${(a.length + 1) * (b.length + 1)} cells, and each is the minimum over its three neighbors (left: insert, above: delete, diagonal: match or substitute).`;
    },
  };

  TOOLS.spell = {
    controls: [
      { k: 'typo', type: 'text', label: 'A misspelled word', v: 'acress', max: 16 },
      { k: 'lam', type: 'range', label: 'Weight on word frequency (the prior)', min: 0, max: 2, step: 0.1, v: 1 },
      { k: 'cost', type: 'range', label: 'Penalty per edit (bits)', min: 1, max: 15, step: 0.5, v: 7 },
    ],
    canvases: [{ id: 'c', label: 'Candidate corrections within two edits (swapping two neighboring letters counts as one edit), ranked by posterior probability ∝ prior × chance of the typo (“0 edits”: the typed word itself, if it is a known word)', h: 260 }],
    draw: (s, cv, T) => {
      const raw = s.typo.toLowerCase(), typo = raw.replace(/[^a-z]/g, ''), Ntot = sum([...LEX.values()]);
      if (!typo) { prep(cv.c); T.out.textContent = 'Type a word (English letters a–z).'; return; }
      const note = /[^a-z\s]/.test(raw) ? ' (Characters other than a–z were ignored.)' : '';
      const cand = [];
      for (const [wd, f] of LEX) {
        if (Math.abs(wd.length - typo.length) > 2 || wd.includes("'")) continue;
        const d = editTable(wd, typo, 1, true)[wd.length][typo.length];
        if (d <= 2) cand.push({ wd, f, d, score: s.lam * log2(f / Ntot) - s.cost * d });
      }
      if (!cand.length) { hbars(cv.c, [], { empty: 'No word in the lexicon is within two edits.' }); T.out.textContent = `No word in the ${LEX.size.toLocaleString()}-word lexicon is within two edits of “${typo}”, so the corrector leaves it alone.` + note; return; }
      const mxs = Math.max(...cand.map(x => x.score)), Z = sum(cand.map(x => 2 ** (x.score - mxs)));
      cand.forEach(x => { x.post = 2 ** (x.score - mxs) / Z; });
      cand.sort((p, q) => q.post - p.post);
      hbars(cv.c, cand.slice(0, 10).map((x, i) => ({ label: `${x.wd} (${x.d} edit${x.d > 1 ? 's' : ''})`, v: x.post, txt: `${round(100 * x.post, 1)}%`, bold: i === 0, color: x.d === 0 ? C.c2 : C.accent })), { lo: 0, hi: 1, lw: 170 });
      const top = cand[0], ties = cand.filter(x => x.post > top.post * 0.999).length - 1;
      T.out.textContent = (top.d === 0 ? `“${typo}” is already a word; the model keeps it with probability ${round(100 * top.post, 0)}%.` :
        `Best correction: “${top.wd}” (${round(100 * top.post, 0)}%), ${top.d} edit${top.d > 1 ? 's' : ''} away, frequency ${top.f.toLocaleString()} in the demo’s word list.`) +
        (ties ? ` It is tied with ${ties} other candidate${ties > 1 ? 's' : ''}: with no weight on frequency, the model cannot choose among words the same number of edits away.` : '') +
        ` ${cand.length} candidates in all.` + note;
    },
  };

  /* ═══ Week 3: n-gram language models ═══ */
  TOOLS.ngram = {
    controls: [
      { k: 'n', type: 'range', label: 'Order n (words of context + 1)', min: 1, max: 5, step: 1, v: 2 },
      { k: 'src', type: 'select', label: 'Training text', v: 'text', opts: [['text', 'The short story'], ['gen', 'Generated sentences']] },
      reseed,
    ],
    canvases: [
      { id: 'g', label: 'Text sampled from the model (shaded: runs of 5 or more words copied word for word from the training text)', h: 170 },
      { id: 'p', label: 'Perplexity on the training text and on held-out sentences, by order n (computed with a little add-k smoothing, k = 0.1, so unseen words do not make it infinite; see the next class)', h: 210 },
    ],
    draw: (s, cv, T) => {
      const sents = s.src === 'text' ? TEXT_SENTS : GEN, { train, test } = split(sents, 0.85, 4);
      const models = memo('ng-' + s.src, () => range(5, i => ngramModel(train, i + 1, 0.1)));
      const M = models[s.n - 1], r = rng(T, 2), out = [];
      /* Sample with the maximum-likelihood counts; if a context was never seen, back off to a shorter one. */
      const next = hist => {
        for (let o = s.n; o >= 1; o--) {
          const ctx = hist.slice(hist.length - (o - 1)).join(' '), cm = models[o - 1], opts = [];
          if (o > 1 && !cm.ctxCounts.get(ctx)) continue;
          for (const [key, cnt] of cm.counts) if (key.startsWith(ctx + '|')) opts.push([key.slice(ctx.length + 1), cnt]);
          const tot = sum(opts.map(x => x[1])); let u = r() * tot;
          for (const [wd, cnt] of opts) { u -= cnt; if (u <= 0) return wd; }
        }
        return EOS;
      };
      let hist = Array(4).fill(BOS);
      while (out.length < 55) { const wd = next(hist); if (wd === EOS) { out.push('.'); hist = Array(4).fill(BOS); } else { out.push(wd); hist = [...hist.slice(1), wd]; } }
      /* Mark long verbatim copies. */
      const trainStr = ' ' + train.map(x => x.join(' ')).join(' . ') + ' ', copied = new Array(out.length).fill(false);
      for (let i = 0; i + 5 <= out.length; i++) { const run = out.slice(i, i + 5); if (!run.includes('.') && trainStr.includes(' ' + run.join(' ') + ' ')) for (let j = i; j < i + 5; j++) copied[j] = true; }
      const { ctx: c, w } = prep(cv.g);
      flow(c, out.map((wd, i) => ({ s: wd, fill: copied[i] ? C.accent : null, alpha: 0.25 })), 8, 16, w - 16, { size: 13, lh: 24, gap: 5 });
      const { tr, te } = memo('ng-ppl-' + s.src, () => ({ tr: models.map(m => m.evaluate(train).ppl), te: models.map(m => m.evaluate(test).ppl) })), xs = [1, 2, 3, 4, 5];
      plot(cv.p, {
        xlim: [0.7, 5.3], ylim: [0, Math.max(...te, ...tr) * 1.1], xticks: xs, xlabel: 'order n', ylabel: 'perplexity',
        series: [{ x: xs, y: tr, color: C.c2, dash: [4, 3] }, { x: xs, y: te, color: C.accent }, { x: [s.n], y: [te[s.n - 1]], type: 'dots', r: 4.5, color: C.accent }],
        legend: [['training text', C.c2, [4, 3]], ['held-out sentences', C.accent]],
      });
      const frac = copied.filter(Boolean).length / out.length;
      const bestN = te.indexOf(Math.min(...te)) + 1;
      T.out.textContent = `Order ${s.n}: perplexity ${round(tr[s.n - 1], 1)} on the training text, ${round(te[s.n - 1], 1)} on held-out sentences (vocabulary ${M.V} word types). ` +
        `The best order on held-out sentences is n = ${bestN}. ${round(100 * frac, 0)}% of the sampled words are in runs of 5 or more words copied from the training text.`;
    },
  };

  /* Counts of each held-out n-gram and its context, so that perplexity for any k is a quick sum. */
  function heldOutCounts(M, sents) {
    const c = [], cc = []; let unseen = 0;
    for (const sen of sents) {
      const t = [...Array(M.n - 1).fill(BOS), ...sen.map(wd => (M.vocab.has(wd) ? wd : UNK)), EOS];
      for (let i = M.n - 1; i < t.length; i++) { const ctx = t.slice(i - M.n + 1, i).join(' '), a = M.counts.get(ctx + '|' + t[i]) || 0; c.push(a); cc.push(M.ctxCounts.get(ctx) || 0); if (!a) unseen++; }
    }
    const ppl = k => { let b = 0; for (let i = 0; i < c.length; i++) b -= log2((c[i] + k) / (cc[i] + k * M.V)); return 2 ** (b / c.length); };
    return { ppl, unseen: unseen / c.length };
  }
  /* For each held-out word, the estimate of every order: add-one unigram, then maximum-likelihood bigram (and trigram); an unseen context falls back to the unigram. */
  function orderProbs(ms, sents) {
    const n = ms.length, vocab = ms[0].vocab, out = [];
    for (const sen of sents) {
      const t = [...Array(n - 1).fill(BOS), ...sen.map(wd => (vocab.has(wd) ? wd : UNK)), EOS];
      for (let i = n - 1; i < t.length; i++) {
        const p1 = ms[0].prob([], t[i]);
        out.push(ms.map((m, o) => { if (!o) return p1; const ctx = t.slice(i - o, i).join(' '), cc = m.ctxCounts.get(ctx); return cc ? (m.counts.get(ctx + '|' + t[i]) || 0) / cc : p1; }));
      }
    }
    return out;
  }
  const mixPpl = (P, L) => { let b = 0; for (const p of P) { let q = 0; for (let o = 0; o < L.length; o++) q += L[o] * p[o]; b -= log2(q); } return 2 ** (b / P.length); };
  TOOLS.smoothing = {
    controls: [
      { k: 'n', type: 'select', label: 'Model', v: 2, opts: [[2, 'Bigram'], [3, 'Trigram']] },
      { k: 'size', type: 'range', label: 'Training sentences', min: 50, max: 2300, step: 50, v: 400 },
      { k: 'lk', type: 'range', label: 'Add-k smoothing: log₁₀ k', min: -4, max: 1, step: 0.25, v: -2, f: v => 'k = ' + fmtk(10 ** v) },
    ],
    canvases: [{ id: 'p', label: 'Held-out perplexity against the add-k constant k (solid; dot: your k). Dashed: interpolation with lower orders, its weights tuned on separate development sentences', h: 260 }],
    draw: (s, cv, T) => {
      /* Training, development (for tuning the interpolation weights), and test sentences: generated sentences plus the story. */
      const all = memo('sm-all', () => { const { train, test } = split([...GEN.slice(0, 2700), ...TEXT_SENTS], 0.85, 9), h = Math.floor(test.length / 2); return { train, dev: test.slice(0, h), test: test.slice(h) }; });
      const ks = linspace(-4, 1, 21);
      /* Counting is done once per model and training size; each k or set of weights is then only a sum over the held-out words. */
      const R = memo(`sm-${s.n}-${s.size}`, () => {
        const train = all.train.slice(0, s.size), ms = range(s.n, i => ngramModel(train, i + 1, i === 0 ? 1 : 0)), H = heldOutCounts(ms[s.n - 1], all.test);
        const g = linspace(0.02, 0.98, 25), lamSets = s.n === 2 ? g.map(a => [a, 1 - a]) : g.flatMap(a => g.filter(b => a + b < 0.99).map(b => [a, b, 1 - a - b]));
        const dev = orderProbs(ms, all.dev); let bestL = lamSets[0], bestDev = Infinity;
        for (const L of lamSets) { const v = mixPpl(dev, L); if (v < bestDev) { bestDev = v; bestL = L; } }
        return { H, curve: ks.map(lk => H.ppl(10 ** lk)), interp: mixPpl(orderProbs(ms, all.test), bestL), L: bestL, ntrain: train.length };
      });
      const { H, curve, interp } = R, here = H.ppl(10 ** s.lk), bestK = ks[curve.indexOf(Math.min(...curve))];
      plot(cv.p, {
        xlim: [-4, 1], ylim: [0, Math.min(Math.max(...curve), 6 * Math.min(...curve)) * 1.1], xlabel: 'log₁₀ k', ylabel: 'perplexity',
        series: [{ x: ks, y: curve, color: C.accent }, { x: [-4, 1], y: [interp, interp], color: C.c2, dash: [5, 4] }, { x: [s.lk], y: [here], type: 'dots', r: 4.5, color: C.accent }],
        legend: [['add-k', C.accent], ['interpolated', C.c2, [5, 4]]],
      });
      const name = s.n === 2 ? 'bigrams' : 'trigrams', lams = R.L.map(v => round(v, 2)).reverse().join(', ');
      T.out.textContent = `${R.ntrain.toLocaleString()} training sentences. ${round(100 * H.unseen, 0)}% of held-out ${name} never occur in training. With k = ${fmtk(10 ** s.lk)}: held-out perplexity ${round(here, 1)}. ` +
        `The curve is lowest near k = ${fmtk(10 ** bestK)}. Interpolation (weights ${lams} from the ${s.n === 2 ? 'bigram down to the unigram' : 'trigram down to the unigram'}) reaches ${round(interp, 1)}, ` +
        (interp < Math.min(...curve) ? 'better than any k.' : 'no better than the best k.');
    },
  };

  /* ═══ Week 4: information ═══ */
  const chars = s => s.toLowerCase().replace(/[^a-z]+/g, ' ').replace(/\s+/g, ' ').trim();
  /* For k = 0..kmax letters of context: the plug-in conditional entropy on the training text itself, and the cross-entropy on held-out text (add-α smoothing over 27 symbols). */
  function charEntropy(str, test, kmax = 7, alpha = 0.05) {
    const out = [];
    for (let k = 0; k <= kmax; k++) {
      const ctxT = new Map();
      for (let i = k; i < str.length; i++) { const cx = str.slice(i - k, i); let e = ctxT.get(cx); if (!e) ctxT.set(cx, (e = { n: 0, m: new Map() })); e.n++; e.m.set(str[i], (e.m.get(str[i]) || 0) + 1); }
      let H = 0; const N = str.length - k;
      for (const e of ctxT.values()) for (const v of e.m.values()) H -= v / N * log2(v / e.n);
      let X = 0;
      for (let i = k; i < test.length; i++) { const e = ctxT.get(test.slice(i - k, i)); X -= log2((((e && e.m.get(test[i])) || 0) + alpha) / ((e ? e.n : 0) + 27 * alpha)); }
      out.push([k, H, X / (test.length - k)]);
    }
    return out;
  }
  /* Shuffle the words, or the letters (keeping the spaces where they are), of one stretch of text. */
  function scramble(str, how, r) {
    if (how === 'words') return str.split(' ').sort(() => r() - 0.5).join(' ');
    if (how === 'letters') { const a = [...str.replace(/ /g, '')].sort(() => r() - 0.5); let j = 0; return [...str].map(ch => (ch === ' ' ? ' ' : a[j++])).join(''); }
    return str;
  }
  TOOLS.entropy = {
    controls: [
      { k: 'src', type: 'select', label: 'Text', v: 'gen', opts: [['text', 'The short story (2,500 letters)'], ['gen', 'Generated sentences (71,000 letters)'], ['own', 'Your own text (below)']] },
      { k: 'shuf', type: 'select', label: 'Scramble it first', v: 'none', opts: [['none', 'No: real text'], ['words', 'Shuffle the words'], ['letters', 'Shuffle the letters']] },
      { k: 'own', type: 'text', label: 'Your own text (typing here selects it above; letters other than a–z are dropped)', rows: 2, wide: true, v: 'Paste a long text here (several thousand letters or more).' },
    ],
    init: ownInit('src', 'own'),
    canvases: [{ id: 'h', label: 'Bits per letter needed to predict the next letter, given the previous k letters (dashed: measured on the text itself; solid: on held-out text, the last 15%)', h: 260 }],
    draw: (s, cv, T) => {
      const str = s.src === 'text' ? chars(TEXT) : s.src === 'gen' ? chars(GEN.slice(0, 2500).map(x => x.join(' ')).join(' ')) : chars(s.own);
      if (str.length < 200) { prep(cv.h); T.out.textContent = `Only ${str.length} letters (a–z and spaces) found. Add more text: at least a few hundred letters, and ideally several thousand.`; return; }
      /* Split first, then scramble each part on its own, so the held-out text stays separate. */
      const go = () => { const r = mulberry32(17), cut = Math.floor(str.length * 0.85); return charEntropy(scramble(str.slice(0, cut), s.shuf, r), scramble(str.slice(cut), s.shuf, r)); };
      const res = s.src === 'own' ? go() : memo(`ent-${s.src}-${s.shuf}`, go);
      plot(cv.h, {
        xlim: [-0.2, 7.2], ylim: [0, 5], xticks: range(8, i => i), xlabel: 'letters of context k', ylabel: 'bits per letter',
        series: [{ x: res.map(x => x[0]), y: res.map(x => x[1]), color: C.c2, dash: [4, 3] }, { x: res.map(x => x[0]), y: res.map(x => x[2]), color: C.accent }, { x: [0, 7], y: [log2(27), log2(27)], color: C.muted, dash: [2, 3], width: 1 }],
        legend: [['same text (overfits)', C.c2, [4, 3]], ['held-out text', C.accent], ['27 equally likely symbols (4.75)', C.muted, [2, 3]]],
      });
      const best = res.reduce((a, b) => (b[2] < a[2] ? b : a));
      T.out.textContent = `${str.length.toLocaleString()} letters and spaces. Held-out bits per letter: ${round(res[0][2], 2)} with no context, ${round(res[3][2], 2)} with 3 letters of context; ` +
        `the best is ${round(best[2], 2)} with ${best[0]} letter${best[0] === 1 ? '' : 's'}` + (best[0] < 7 ? '; longer contexts do no better, because many of them never occur in the training text.' : '.') +
        ` On the training text itself, 7 letters of context give ${round(res[7][1], 2)} bits: too optimistic, because most long contexts occur only once there.`;
    },
  };

  const LM = memo('lm', () => bigramLM([...GEN, ...TEXT_SENTS], 0.85));
  TOOLS.surprisal = {
    controls: [
      { k: 'pre', type: 'select', label: 'Sentence', v: 0, opts: [[0, 'the dog chased the cat'], [1, 'the dog chased the bread'], [2, 'the king sat on the throne'], [3, 'the king sat on the soup'], [4, 'the nurse said that she was busy'], [5, 'the nurse said that he was busy'], [-1, 'Your own (below)']] },
      { k: 'own', type: 'text', label: 'Your own sentence (typing here selects “Your own”; up to 18 words)', wide: true, v: 'the boats leave the harbor before the sun is up' },
    ],
    init: ownInit('pre', -1),
    canvases: [
      { id: 's', label: 'Surprisal of each word, −log₂ P(word | previous word), in bits, from a bigram model trained on the course texts', h: 210 },
      { id: 'rt', label: 'Predicted reading time per word (ms): 200 ms, plus 8 ms per letter, plus 14 ms per bit of surprisal (illustrative values)', h: 180 },
    ],
    draw: (s, cv, T) => {
      const sent = s.pre >= 0 ? T.inp_pre.options[T.inp_pre.selectedIndex].text : s.own, ws = toks(sent).slice(0, 18);
      if (!ws.length) { prep(cv.s); prep(cv.rt); T.out.textContent = 'Type a sentence (words made of letters).'; return; }
      const sur = ws.map((wd, i) => -log2(LM.p(i ? ws[i - 1] : BOS, wd)));
      const rt = ws.map((wd, i) => 200 + 8 * wd.length + 14 * sur[i]);
      wordbars(cv.s, ws, [{ y: sur, color: C.accent }], { ylabel: 'bits', hi: Math.max(20, ...sur) });
      wordbars(cv.rt, ws, [{ y: rt, color: C.c2 }], { ylabel: 'ms', lo: 0, hi: Math.max(600, ...rt) });
      const mx = sur.indexOf(Math.max(...sur)), unk = ws.filter(wd => !LM.known(wd));
      T.out.textContent = `Surprisal in bits: ${ws.map((wd, i) => `${wd} ${round(sur[i], 1)}`).join(', ')}. Total ${round(sum(sur), 1)} bits; most surprising: “${ws[mx]}”.` +
        (unk.length ? ` Never seen in training, so given only a small share of probability: ${unk.join(', ')}.` : '') + (toks(sent).length > 18 ? ' Only the first 18 words are shown.' : '');
    },
  };

  /* ═══ Week 5: classifying text ═══ */
  /* Generated product reviews, with negation that fools a bag of words. */
  const POSW = ['great', 'excellent', 'lovely', 'reliable', 'comfortable', 'fast', 'perfect', 'sturdy'], NEGW = ['terrible', 'awful', 'broken', 'slow', 'flimsy', 'useless', 'noisy', 'disappointing'];
  const THINGS = ['phone', 'chair', 'kettle', 'lamp', 'backpack', 'blender', 'jacket', 'speaker'], FILL = ['arrived on tuesday', 'came in a box', 'is blue', 'was a gift', 'replaced my old one', 'took a week to arrive'];
  function reviews(n, seed, negRate) {
    const r = mulberry32(seed), pick = a => a[Math.floor(r() * a.length)], out = [];
    for (let i = 0; i < n; i++) {
      const y = r() < 0.5 ? 1 : 0, good = y ? POSW : NEGW, bad = y ? NEGW : POSW, parts = [`the ${pick(THINGS)} ${pick(FILL)}`];
      const k = 1 + Math.floor(r() * 2);
      for (let j = 0; j < k; j++) parts.push(r() < negRate ? `it is not ${pick(bad)}` : `it is ${pick(good)}`);
      if (r() < 0.3) parts.push(`honestly ${pick(r() < 0.75 ? good : bad)}`);
      out.push({ y, t: parts.join(' and ').split(' ') });
    }
    return out;
  }
  const feats = (t, bi) => (bi ? [...t, ...t.slice(1).map((w, i) => t[i] + '_' + w)] : t);
  function trainNB(data, alpha, bi) {
    const cnt = [new Map(), new Map()], tot = [0, 0], prior = [0, 0], V = new Set();
    for (const d of data) { prior[d.y]++; for (const f of feats(d.t, bi)) { cnt[d.y].set(f, (cnt[d.y].get(f) || 0) + 1); tot[d.y]++; V.add(f); } }
    const lp = (y, f) => Math.log((((cnt[y].get(f)) || 0) + alpha) / (tot[y] + alpha * V.size));
    const score = t => Math.log((prior[1] + 1) / (prior[0] + 1)) + sum(feats(t, bi).filter(f => V.has(f)).map(f => lp(1, f) - lp(0, f)));
    return { score, V, lp };
  }
  TOOLS.naivebayes = {
    controls: [
      { k: 'n', type: 'range', label: 'Training reviews', min: 4, max: 400, step: 2, v: 40 },
      { k: 'neg', type: 'range', label: 'Share of phrases negated (“not great”)', min: 0, max: 0.6, step: 0.05, v: 0.2, f: v => round(100 * v, 0) + '%' },
      { k: 'bi', type: 'check', label: 'Add word pairs (bigrams) as features', v: false },
      reseed,
    ],
    canvases: [
      { id: 'lc', label: 'Accuracy on 400 held-out reviews against the number of training reviews, log scale (dot: your setting; dashed: chance, 50%)', h: 220, half: true },
      { id: 'w', label: 'The 10 most telling features: log-odds (natural log) of positive vs. negative; bars to the right favor positive, to the left negative', h: 220, half: true },
    ],
    draw: (s, cv, T) => {
      const pool = reviews(400, (T.seed || 1) * 31, s.neg), test = reviews(400, 999, s.neg), acc = m => mean(test.map(d => (m.score(d.t) > 0 ? 1 : 0) === d.y));
      const ns = [4, 10, 20, 40, 80, 160, 400], curve = ns.map(n => acc(trainNB(pool.slice(0, n), 1, s.bi)));
      const m = trainNB(pool.slice(0, s.n), 1, s.bi), a = acc(m);
      plot(cv.lc, {
        xlim: [Math.log10(3), Math.log10(500)], ylim: [0.4, 1], xticks: ns.map(Math.log10), xfmt: v => round(10 ** v, 0), xlabel: 'training reviews', ylabel: 'accuracy',
        series: [{ x: ns.map(Math.log10), y: curve, color: C.accent }, { x: [Math.log10(s.n)], y: [a], type: 'dots', r: 4.5, color: C.accent }, { x: [Math.log10(3), Math.log10(500)], y: [0.5, 0.5], color: C.muted, dash: [3, 3], width: 1 }],
      });
      const lo = [...m.V].map(f => ({ f, v: m.lp(1, f) - m.lp(0, f) })).sort((p, q) => Math.abs(q.v) - Math.abs(p.v)).slice(0, 10);
      hbars(cv.w, lo.map(x => ({ label: x.f.replace('_', ' '), v: x.v, color: x.v > 0 ? C.c2 : C.accent })), { lw: 110, rw: 40 });
      const nots = test.filter(d => d.t.includes('not')), accNot = mean(nots.map(d => (m.score(d.t) > 0 ? 1 : 0) === d.y));
      T.out.textContent = `Held-out accuracy ${round(100 * a, 1)}% from ${s.n} training reviews (chance is 50%). On the ${nots.length} held-out reviews containing “not”: ${nots.length ? round(100 * accNot, 1) + '%' : 'none'}. ` +
        `${m.V.size} features${s.bi ? ', including word pairs' : ''}.`;
    },
  };

  TOOLS.evalclf = {
    controls: [
      { k: 'p', type: 'range', label: 'Share of messages that are spam', min: 0.01, max: 0.5, step: 0.01, v: 0.05, f: v => round(100 * v, 0) + '%' },
      { k: 'd', type: 'range', label: 'How well the scores separate the classes (d′)', min: 0.5, max: 4, step: 0.1, v: 2 },
      { k: 'th', type: 'range', label: 'Decision threshold', min: -3, max: 6, step: 0.1, v: 1 },
    ],
    canvases: [
      { id: 'hist', label: 'Score distributions of real messages and spam, scaled by how common each is (line: threshold; spam above it is caught)', h: 220 },
      { id: 'pr', label: 'Precision against recall as the threshold moves (dot: your threshold)', h: 220, half: true },
      { id: 'cm', label: 'Confusion matrix per 10,000 messages', h: 220, half: true },
    ],
    draw: (s, cv, T) => {
      const phi = x => 0.5 * (1 + Math.tanh(0.7978845608 * (x + 0.044715 * x ** 3))), pdf = (x, m) => Math.exp(-((x - m) ** 2) / 2) / Math.sqrt(TAU);
      const x = linspace(-4, 7, 300);
      plot(cv.hist, {
        xlim: [-4, 7], ylim: [0, 0.42 * Math.max(1 - s.p, s.p) * 1.1], xlabel: 'classifier score', ylabel: 'share of messages (density)', yticks: [],
        series: [{ x, y: x.map(v => (1 - s.p) * pdf(v, 0)), color: C.c2 }, { x, y: x.map(v => s.p * pdf(v, s.d)), color: C.accent }],
        legend: [['real messages', C.c2], ['spam', C.accent]],
        after: (c, X, Y) => { c.strokeStyle = C.ink; c.lineWidth = 1.5; seg(c, X(s.th), Y(0), X(s.th), Y(1)); },
      });
      const stat = th => { const tp = s.p * (1 - phi(th - s.d)), fp = (1 - s.p) * (1 - phi(th)), fn = s.p * phi(th - s.d), tn = (1 - s.p) * phi(th); return { tp, fp, fn, tn, P: tp / (tp + fp || 1e-12), R: tp / (s.p || 1) }; };
      const ths = linspace(-4, 8, 200).map(stat), cur = stat(s.th);
      plot(cv.pr, { xlim: [0, 1], ylim: [0, 1], xlabel: 'recall', ylabel: 'precision', series: [{ x: ths.map(v => v.R), y: ths.map(v => v.P), color: C.accent }, { x: [cur.R], y: [cur.P], type: 'dots', r: 4.5, color: C.accent }] });
      const { ctx: c, w, h } = prep(cv.cm), cw = (w - 90) / 2, chh = (h - 40) / 2, cells = [[cur.tn, cur.fp], [cur.fn, cur.tp]], names = [['real, kept', 'real, flagged'], ['spam, missed', 'spam, caught']];
      text(c, 'predicted real', 90 + cw / 2, 12, { align: 'center', size: 11, color: C.muted }); text(c, 'predicted spam', 90 + 1.5 * cw, 12, { align: 'center', size: 11, color: C.muted });
      text(c, 'real', 80, 30 + chh / 2, { align: 'right', size: 11, color: C.muted }); text(c, 'spam', 80, 30 + 1.5 * chh, { align: 'right', size: 11, color: C.muted });
      cells.forEach((row, i) => row.forEach((v, j) => {
        box(c, 90 + j * cw, 24 + i * chh, cw - 4, chh - 4, i === j ? C.c2 : C.accent, null, 0.12 + 0.5 * Math.min(1, v * 4));
        text(c, Math.round(v * 10000).toLocaleString(), 90 + j * cw + cw / 2 - 2, 24 + i * chh + chh / 2 - 7, { align: 'center', size: 15, weight: '600' });
        text(c, names[i][j], 90 + j * cw + cw / 2 - 2, 24 + i * chh + chh / 2 + 12, { align: 'center', size: 11, color: C.muted });
      }));
      const acc = cur.tp + cur.tn, F1 = 2 * cur.P * cur.R / (cur.P + cur.R || 1);
      T.out.textContent = `Accuracy ${round(100 * acc, 1)}% (flagging nothing would score ${round(100 * (1 - s.p), 1)}%). Precision ${round(100 * cur.P, 1)}%: of the messages flagged, that share is spam. ` +
        `Recall ${round(100 * cur.R, 1)}%: of the spam, that share is caught. F1 (their harmonic mean) ${round(F1, 2)}.` +
        (cur.tp + cur.fp < 1e-5 ? ' Almost nothing is flagged at this threshold, so precision is not meaningful.' : '');
    },
  };

  /* ═══ Week 6: tagging sequences ═══ */
  const TAGS = ['DET', 'NOUN', 'VERB', 'ADJ', 'PREP', 'PRON', 'ADV'];
  /* Emission probabilities P(word | tag) for a small lexicon; ambiguous words appear under several tags. */
  const EMIT_SRC = {
    DET: 'the .5 a .3 an .1 this .04 that .03 her .03',
    NOUN: 'time .06 flies .02 arrow .03 fruit .03 banana .03 man .05 boats .03 duck .02 fish .04 can .01 dog .05 cat .05 park .03 book .03 telescope .02 saw .01 old .005 like .002 run .01 watch .02 bank .03 river .03 sea .03 children .03 town .04 light .03',
    VERB: 'flies .04 like .06 man .005 saw .06 duck .02 fish .03 can .02 run .05 watch .04 book .02 time .01 chased .04 sat .03 is .1 are .06 was .08 sells .02 read .03 light .01 sleep .02',
    ADJ: 'old .1 red .06 quiet .05 small .06 fast .04 strange .04 long .05 light .03 dark .04',
    PREP: 'like .1 with .25 in .25 on .15 by .1 to .1 near .05',
    PRON: 'i .25 she .2 he .2 they .15 her .1 it .1 we .05',
    ADV: 'fast .1 quickly .1 again .1 still .1 slowly .1 here .1 very .1',
  };
  const EMIT = Object.fromEntries(Object.entries(EMIT_SRC).map(([t, s]) => { const a = s.split(' '), m = {}; for (let i = 0; i < a.length; i += 2) m[a[i]] = +a[i + 1]; return [t, m]; }));
  /* Transition probabilities P(tag | previous tag), rows: START then each tag. */
  const TRANS_SRC = {
    START: [0.35, 0.25, 0.05, 0.05, 0.05, 0.22, 0.03],
    DET: [0.01, 0.7, 0.02, 0.25, 0.01, 0.0, 0.01], NOUN: [0.03, 0.15, 0.42, 0.02, 0.28, 0.03, 0.07], VERB: [0.38, 0.12, 0.04, 0.1, 0.18, 0.1, 0.08],
    ADJ: [0.02, 0.72, 0.08, 0.08, 0.06, 0.01, 0.03], PREP: [0.6, 0.15, 0.02, 0.06, 0.01, 0.15, 0.01], PRON: [0.04, 0.12, 0.65, 0.02, 0.06, 0.02, 0.09], ADV: [0.15, 0.08, 0.3, 0.2, 0.15, 0.07, 0.05],
  };
  const emit = (t, wd) => EMIT[t][wd] ?? (Object.values(EMIT).some(m => m[wd]) ? 1e-6 : ['NOUN', 'VERB', 'ADJ'].includes(t) ? 0.002 : 1e-6);
  const trans = (prev, t, beta = 1) => Math.max(1e-6, TRANS_SRC[prev][TAGS.indexOf(t)]) ** beta;
  function viterbi(ws, beta = 1) {
    const n = ws.length, V = range(n, () => ({})), B = range(n, () => ({}));
    TAGS.forEach(t => { V[0][t] = Math.log(trans('START', t, beta)) + Math.log(emit(t, ws[0])); });
    for (let i = 1; i < n; i++) TAGS.forEach(t => { let best = -Infinity, arg = null; TAGS.forEach(p => { const v = V[i - 1][p] + Math.log(trans(p, t, beta)); if (v > best) { best = v; arg = p; } }); V[i][t] = best + Math.log(emit(t, ws[i])); B[i][t] = arg; });
    let last = TAGS.reduce((a, t) => (V[n - 1][t] > V[n - 1][a] ? t : a), TAGS[0]); const path = [last];
    for (let i = n - 1; i > 0; i--) { last = B[i][last]; path.unshift(last); }
    return { V, path };
  }
  function greedy(ws) { const out = []; let prev = 'START'; for (const wd of ws) { const t = TAGS.reduce((a, b) => (trans(prev, b) * emit(b, wd) > trans(prev, a) * emit(a, wd) ? b : a)); out.push(t); prev = t; } return out; }
  function forwardBackward(ws, beta) {
    const n = ws.length, F = range(n, () => TAGS.map(() => 0)), Bk = range(n, () => TAGS.map(() => 0));
    TAGS.forEach((t, j) => { F[0][j] = trans('START', t, beta) * emit(t, ws[0]); });
    for (let i = 1; i < n; i++) { const z = sum(F[i - 1]); TAGS.forEach((t, j) => { F[i][j] = sum(TAGS.map((p, k) => F[i - 1][k] / z * trans(p, t, beta))) * emit(t, ws[i]); }); }
    Bk[n - 1] = TAGS.map(() => 1);
    for (let i = n - 2; i >= 0; i--) { const row = TAGS.map((p, j) => sum(TAGS.map((t, k) => trans(p, t, beta) * emit(t, ws[i + 1]) * Bk[i + 1][k]))), z = sum(row); Bk[i] = row.map(v => v / z); }
    return F.map((f, i) => { const g = f.map((v, j) => v * Bk[i][j]), z = sum(g); return g.map(v => v / z); });
  }
  const TAG_SENTS = [[0, 'time flies like an arrow'], [1, 'fruit flies like a banana'], [2, 'the old man the boats'], [3, 'i saw her duck'], [4, 'they can fish'], [-1, 'Your own (below)']];
  const tagSentence = (s, T) => toks(s.pre >= 0 ? TAG_SENTS[s.pre][1] : s.own).slice(0, 10);
  TOOLS.hmm = {
    controls: [
      { k: 'pre', type: 'select', label: 'Sentence', v: 0, opts: TAG_SENTS },
      { k: 'own', type: 'text', label: 'Your own sentence (typing here selects “Your own”; up to 10 words; words outside the small lexicon may be a noun, verb, or adjective)', wide: true, v: 'the dog saw the old man in the park' },
    ],
    init: ownInit('pre', -1),
    canvases: [{ id: 't', label: 'The Viterbi trellis: each cell is the log probability of the best tag sequence that ends with that tag at that word (darker: more likely, relative to the best cell in the column); the line is the best path', h: 300 }],
    draw: (s, cv, T) => {
      const ws = tagSentence(s, T);
      if (!ws.length) { prep(cv.t); T.out.textContent = 'Type a sentence.'; return; }
      const { V, path } = viterbi(ws), g = greedy(ws), { ctx: c, w, h } = prep(cv.t), lw = 52, cw = (w - lw - 8) / ws.length, ch = (h - 34) / TAGS.length;
      TAGS.forEach((t, j) => text(c, t, lw - 6, 30 + (j + 0.5) * ch, { align: 'right', size: 11, color: C.muted }));
      ws.forEach((wd, i) => {
        text(c, wd, lw + (i + 0.5) * cw, 12, { align: 'center', weight: '600' });
        const col = TAGS.map(t => V[i][t]), mx = Math.max(...col);
        TAGS.forEach((t, j) => { const v = clamp((col[j] - mx + 12) / 12, 0, 1); box(c, lw + i * cw + 2, 30 + j * ch + 2, cw - 4, ch - 4, rgb(cmap(1 - 0.75 * v)), null, 0.25 + 0.6 * v); });
      });
      c.strokeStyle = C.accent; c.lineWidth = 2.5; c.beginPath();
      path.forEach((t, i) => { const x = lw + (i + 0.5) * cw, y = 30 + (TAGS.indexOf(t) + 0.5) * ch; if (i) c.lineTo(x, y); else c.moveTo(x, y); });
      c.stroke(); path.forEach((t, i) => { c.fillStyle = C.accent; c.beginPath(); c.arc(lw + (i + 0.5) * cw, 30 + (TAGS.indexOf(t) + 0.5) * ch, 4, 0, TAU); c.fill(); });
      const diff = ws.filter((_, i) => g[i] !== path[i]), unk = ws.filter(wd => !Object.values(EMIT).some(m => m[wd]));
      T.out.textContent = `Viterbi: ${ws.map((wd, i) => `${wd}/${path[i]}`).join(' ')}. Greedy left-to-right: ${ws.map((wd, i) => `${wd}/${g[i]}`).join(' ')}. ` +
        (diff.length ? `They disagree about: ${diff.join(', ')}.` : 'The two agree here.') + (unk.length ? ` Not in the lexicon (could be a noun, verb, or adjective): ${unk.join(', ')}.` : '');
    },
  };

  TOOLS.fb = {
    controls: [
      { k: 'pre', type: 'select', label: 'Sentence', v: 3, opts: TAG_SENTS },
      { k: 'own', type: 'text', label: 'Your own sentence (typing here selects “Your own”; up to 10 words)', wide: true, v: 'they watch the light boats on the river' },
      { k: 'beta', type: 'range', label: 'Context weight: how much the neighboring tags count (transition probabilities raised to this power)', min: 0, max: 2, step: 0.1, v: 1, f: v => (v === 0 ? '0 (not at all)' : v === 1 ? '1 (the HMM as is)' : String(v)) },
    ],
    init: ownInit('pre', -1),
    canvases: [{ id: 'p', label: 'Probability of each tag for each word, from the forward–backward algorithm (stacked bars, each labeled with its tag when there is room)', h: 280 }],
    draw: (s, cv, T) => {
      const ws = tagSentence(s, T);
      if (!ws.length) { prep(cv.p); T.out.textContent = 'Type a sentence.'; return; }
      const post = forwardBackward(ws, s.beta), other = forwardBackward(ws, s.beta === 0 ? 1 : 0), cols = [C.muted, C.accent, C.c2, C.c3, '#c99a2e', C.ink, '#8a9a5b'];
      const res = plot(cv.p, {
        xlim: [-0.5, ws.length - 0.5], ylim: [0, 1], xticks: [], ylabel: 'probability',
        after: (c, X, Y) => post.forEach((pr, i) => { let acc = 0; pr.forEach((p, j) => { c.fillStyle = cols[j]; c.globalAlpha = 0.75; c.fillRect(X(i - 0.35), Y(acc + p), X(i + 0.35) - X(i - 0.35), Y(acc) - Y(acc + p)); c.globalAlpha = 1; if (Y(acc) - Y(acc + p) > 12) text(c, TAGS[j], X(i), Y(acc + p / 2), { align: 'center', size: 10, color: C.bg, weight: '600' }); acc += p; }); }),
      });
      ws.forEach((wd, i) => text(res.ctx, wd, res.X(i), res.h - res.m.b + 11, { align: 'center', size: 11 }));
      const arg = p => TAGS[p.indexOf(Math.max(...p))], changed = ws.filter((wd, i) => arg(post[i]) !== arg(other[i]));
      T.out.textContent = `Most likely tags: ${ws.map((wd, i) => `${wd}/${arg(post[i])} (${round(100 * Math.max(...post[i]), 0)}%)`).join(' ')}. ` +
        (s.beta === 0 ? 'Context is off: each word gets the tag most likely to produce it, P(word | tag). ' + (changed.length ? `With full context (weight 1), these words would get a different tag: ${changed.join(', ')}.` : 'Full context (weight 1) gives the same tags here.')
          : changed.length ? `Compared with no context (weight 0), context changed the tag of: ${changed.join(', ')}.` : 'Context did not change any word’s most likely tag here.');
    },
  };

  /* ═══ Week 7: grammars and parsing ═══ */
  const LEXCAT = { Det: 'the a', N: 'man telescope dog park fish fork girl hill woman boy binoculars star', V: 'saw ate watched chased', P: 'with in on near', NP: 'i she he they' };
  const WORDCAT = {}; Object.entries(LEXCAT).forEach(([cat, ws]) => ws.split(' ').forEach(wd => { (WORDCAT[wd] = WORDCAT[wd] || []).push(cat); }));
  const RULES = [['S', 'NP', 'VP'], ['NP', 'Det', 'N'], ['NP', 'NP', 'PP'], ['VP', 'V', 'NP'], ['VP', 'VP', 'PP'], ['PP', 'P', 'NP']];
  const ruleP = b => ({ 'S>NP VP': 1, 'NP>Det N': 0.8 - 0.3 * (1 - b), 'NP>NP PP': 0.3 * (1 - b), 'VP>V NP': 1 - 0.3 * b, 'VP>VP PP': 0.3 * b, 'PP>P NP': 1 });
  /* CKY: every cell holds, for each label, all the trees over that span (capped). */
  function cky(ws, cap = 60) {
    const n = ws.length, chart = range(n, () => range(n + 1, () => new Map()));
    ws.forEach((wd, i) => (WORDCAT[wd] || []).forEach(cat => chart[i][i + 1].set(cat, [{ label: cat, word: wd }])));
    for (let len = 2; len <= n; len++) for (let i = 0; i + len <= n; i++) {
      const j = i + len, cell = chart[i][j];
      for (let k = i + 1; k < j; k++) for (const [A, B, Cc] of RULES) {
        const L = chart[i][k].get(B), R = chart[k][j].get(Cc); if (!L || !R) continue;
        const list = cell.get(A) || []; for (const l of L) for (const r of R) if (list.length < cap) list.push({ label: A, kids: [l, r] });
        cell.set(A, list);
      }
    }
    return chart;
  }
  const treeProb = (t, P) => (t.kids ? P[t.label + '>' + t.kids.map(k => k.label).join(' ')] * t.kids.reduce((a, k) => a * treeProb(k, P), 1) : 1);
  const leaves = t => (t.kids ? t.kids.flatMap(leaves) : [t.word]);
  function attachments(t, parent = null, out = []) { if (t.label === 'PP' && parent) out.push(`“${leaves(t).join(' ')}” → ${parent.label === 'VP' ? 'verb' : '“' + leaves(parent).slice(0, -leaves(t).length).join(' ') + '”'}`); if (t.kids) t.kids.forEach(k => attachments(k, t, out)); return out; }
  const PARSE_SENTS = [[0, 'i saw the man with the telescope'], [1, 'she ate the fish with a fork'], [2, 'i saw the man on the hill with the telescope'], [3, 'the girl watched the boy with the binoculars near the park'], [-1, 'Your own (below)']];
  const parseWords = s => toks(s.pre >= 0 ? PARSE_SENTS[s.pre][1] : s.own).slice(0, 12);
  const ownNote = 'Your own sentence (typing here selects “Your own”; up to 12 words from: ' + Object.values(LEXCAT).join(' ').split(' ').join(', ') + ')';
  TOOLS.cfg = {
    controls: [
      { k: 'pre', type: 'select', label: 'Sentence', v: 0, opts: PARSE_SENTS },
      { k: 'own', type: 'text', label: ownNote, wide: true, v: 'the dog chased the girl in the park' },
      { k: 'which', type: 'range', label: 'Show parse number', min: 1, max: 14, step: 1, v: 1 },
    ],
    init: ownInit('pre', -1),
    canvases: [
      { id: 'ch', label: 'The CKY chart: the cell in row L and column i lists the phrases that can cover the L words starting at word i (“×2”: that phrase can be built in two ways)', h: 230 },
      { id: 't', label: 'One complete parse tree (move the slider to see the others)', h: 260 },
    ],
    draw: (s, cv, T) => {
      const ws = parseWords(s), n = ws.length;
      if (!n) { prep(cv.ch); prep(cv.t); T.out.textContent = 'Type a sentence.'; return; }
      const chart = cky(ws), parses = chart[0][n].get('S') || [], unknown = ws.filter(wd => !WORDCAT[wd]);
      const { ctx: c, w, h } = prep(cv.ch), cw = (w - 64) / n, rh = (h - 24) / n;
      ws.forEach((wd, i) => text(c, wd, 60 + (i + 0.5) * cw, h - 10, { align: 'center', size: 11, weight: '600' }));
      for (let len = 1; len <= n; len++) {
        text(c, 'L=' + len, 4, h - 24 - (len - 0.5) * rh, { size: 10, color: C.muted });
        for (let i = 0; i + len <= n; i++) {
          const labs = [...chart[i][i + len].keys()], x = 60 + i * cw + (len - 1) * cw / 2, y = h - 24 - len * rh;
          box(c, x + 1, y + 1, cw - 2, rh - 2, labs.length ? (labs.includes('S') && len === n ? C.accent : C.c2) : null, C.rule, labs.length ? 0.2 : 0);
          if (labs.length) text(c, labs.map(l => { const m = chart[i][i + len].get(l).length; return m > 1 ? `${l}×${m}${m >= 60 ? '+' : ''}` : l; }).join(' '), x + cw / 2, y + rh / 2, { align: 'center', size: 10 });
        }
      }
      const k = Math.min(s.which, parses.length);
      const tp = prep(cv.t);
      if (parses.length) drawTree(tp.ctx, parses[k - 1], 6, 6, tp.w - 12, tp.h - 18, { hl: t => t.label === 'PP' });
      else text(tp.ctx, unknown.length ? `Unknown words: ${unknown.join(', ')}` : 'No complete parse: the grammar cannot build an S over the whole sentence.', tp.w / 2, tp.h / 2, { align: 'center', color: C.muted });
      T.out.textContent = parses.length ? `${parses.length}${parses.length >= 60 ? '+' : ''} complete parse${parses.length > 1 ? 's' : ''}. Showing parse ${k} of ${parses.length}: ${attachments(parses[k - 1]).join('; ') || 'no prepositional phrases'}.` +
          (s.which > parses.length ? ' (The slider is past the last parse.)' : '') :
        unknown.length ? `No parse: the grammar does not know ${unknown.map(wd => `“${wd}”`).join(', ')}.` : 'No parse: every word is known, but the rules cannot build a sentence (S) over all of them.';
    },
  };
  TOOLS.pcfg = {
    controls: [
      { k: 'pre', type: 'select', label: 'Sentence', v: 0, opts: PARSE_SENTS },
      { k: 'own', type: 'text', label: ownNote, wide: true, v: 'she watched the dog in the park with the telescope' },
      { k: 'b', type: 'range', label: 'Verb-attachment preference b: P(VP → VP PP) = 0.3b, P(NP → NP PP) = 0.3(1 − b)', min: 0.05, max: 0.95, step: 0.05, v: 0.4 },
    ],
    init: ownInit('pre', -1),
    canvases: [
      { id: 't', label: 'The most probable parse (prepositional phrases highlighted)', h: 250 },
      { id: 'p', label: 'Probability of each parse given the sentence: its tree probability divided by the sum over all parses (label: where each prepositional phrase attaches)', h: 200 },
    ],
    draw: (s, cv, T) => {
      const ws = parseWords(s), P = ruleP(s.b), parses = ws.length ? cky(ws)[0][ws.length].get('S') || [] : [];
      if (!parses.length) { const unk = ws.filter(wd => !WORDCAT[wd]); prep(cv.t); hbars(cv.p, [], { empty: 'No parse.' }); T.out.textContent = !ws.length ? 'Type a sentence.' : unk.length ? `No parse: the grammar does not know ${unk.map(wd => `“${wd}”`).join(', ')}.` : 'No parse: the rules cannot build a sentence (S) over these words.'; return; }
      const ps = parses.map(t => treeProb(t, P)), Z = sum(ps), order = range(parses.length, i => i).sort((a, b) => ps[b] - ps[a]);
      const tp = prep(cv.t); drawTree(tp.ctx, parses[order[0]], 6, 6, tp.w - 12, tp.h - 18, { hl: t => t.label === 'PP' });
      hbars(cv.p, order.slice(0, 8).map((i, r) => ({ label: attachments(parses[i]).join('; ').slice(0, 60) || 'parse', v: ps[i] / Z, txt: round(100 * ps[i] / Z, 1) + '%', bold: r === 0 })), { lo: 0, hi: 1, lw: Math.min(380, tp.w * 0.62) });
      const tie = parses.length > 1 && ps[order[1]] > ps[order[0]] * 0.9999;
      T.out.textContent = `${parses.length} parse${parses.length > 1 ? 's' : ''}. ${tie ? 'Tie: the top parses are equally probable, so the choice shown is arbitrary. One of them' : 'Most probable'} (${round(100 * ps[order[0]] / Z, 0)}%): ${attachments(parses[order[0]]).join('; ') || 'no prepositional phrases'}. ` +
        `Rule probabilities: VP → VP PP ${round(P['VP>VP PP'], 3)}, NP → NP PP ${round(P['NP>NP PP'], 3)}.`;
    },
  };

  /* ═══ Week 8: dependencies ═══ */
  const DEP_SENTS = [
    ['the cat sat on the mat', [2, 3, 0, 6, 6, 3], ['det', 'nsubj', 'root', 'case', 'det', 'obl']],
    ['she gave the dog a bone', [2, 0, 4, 2, 6, 2], ['nsubj', 'root', 'det', 'iobj', 'det', 'obj']],
    ['the old man the boats', [2, 3, 0, 5, 3], ['det', 'nsubj', 'root', 'det', 'obj']],
    ['i saw the man with the telescope', [2, 0, 4, 2, 7, 7, 2], ['nsubj', 'root', 'det', 'obj', 'case', 'det', 'obl']],
  ];
  function oracle(heads) {
    const n = heads.length, stack = [0], buf = range(n, i => i + 1), arcs = [], states = [];
    const kidsLeft = h => heads.some((hh, d) => hh === h && !arcs.some(a => a[1] === d + 1));
    const snap = act => states.push({ stack: [...stack], buf: [...buf], arcs: arcs.map(a => [...a]), act });
    snap('start');
    while (buf.length || stack.length > 1) {
      const s0 = stack[stack.length - 1], s1 = stack[stack.length - 2];
      if (stack.length > 1 && s1 !== 0 && heads[s1 - 1] === s0) { arcs.push([s0, s1]); stack.splice(stack.length - 2, 1); snap('LEFT-ARC'); }
      else if (stack.length > 1 && heads[s0 - 1] === s1 && !kidsLeft(s0)) { arcs.push([s1, s0]); stack.pop(); snap('RIGHT-ARC'); }
      else if (buf.length) { stack.push(buf.shift()); snap('SHIFT'); }
      else break;
    }
    return states;
  }
  function drawArcs(c, ws, arcs, x0, w, base, o = {}) {
    const n = ws.length, X = i => x0 + (i - 0.5) * w / n;
    ws.forEach((wd, i) => text(c, wd, X(i + 1), base + 12, { align: 'center', size: 13, weight: o.bold && o.bold(i + 1) ? '600' : '', color: o.color ? o.color(i + 1) : C.ink }));
    for (const [hd, d, lab] of arcs) {
      if (hd === 0) { c.strokeStyle = C.muted; c.lineWidth = 1; seg(c, X(d), base - 4, X(d), base - 4 - (o.rootH || 60)); text(c, 'root', X(d), base - 10 - (o.rootH || 60), { align: 'center', size: 10, color: C.muted }); continue; }
      const xa = X(hd), xb = X(d), ht = Math.min(o.maxH || 120, 14 + 18 * Math.abs(hd - d));
      c.strokeStyle = o.arcColor || C.accent; c.lineWidth = 1.5; c.beginPath(); c.moveTo(xa, base - 4); c.bezierCurveTo(xa, base - 4 - ht, xb, base - 4 - ht, xb, base - 4); c.stroke();
      c.fillStyle = o.arcColor || C.accent; c.beginPath(); c.moveTo(xb, base - 3); c.lineTo(xb - 4, base - 10); c.lineTo(xb + 4, base - 10); c.fill();
      if (lab) text(c, lab, (xa + xb) / 2, base - 4 - 0.75 * ht - 6, { align: 'center', size: 10, color: C.muted });
    }
  }
  TOOLS.depparse = {
    controls: [
      { k: 'sent', type: 'select', label: 'Sentence', v: 3, opts: DEP_SENTS.map((d, i) => [i, d[0]]) },
      { k: 'step', type: 'range', label: 'Step', min: 0, max: 14, step: 1, v: 4 },
    ],
    canvases: [{ id: 'p', label: 'Arc-standard parsing: arcs built so far, from head to dependent (above), and the stack and buffer (below; the top of the stack is on the right, shaded darker)', h: 300 }],
    draw: (s, cv, T) => {
      const [sent, heads, labs] = DEP_SENTS[s.sent], ws = sent.split(' '), states = oracle(heads), st = states[Math.min(s.step, states.length - 1)];
      const { ctx: c, w, h } = prep(cv.p);
      drawArcs(c, ws, st.arcs.map(([hd, d]) => [hd, d, labs[d - 1]]), 8, w - 16, 160, { maxH: 130, bold: i => st.stack.includes(i), color: i => (st.buf.includes(i) ? C.muted : C.ink) });
      const name = i => (i === 0 ? 'ROOT' : ws[i - 1]);
      text(c, 'stack', 8, 214, { size: 11, color: C.muted });
      flow(c, st.stack.map((i, k) => ({ s: name(i), fill: k === st.stack.length - 1 ? C.accent : C.c2, alpha: 0.25 })), 60, 214, w - 70, { size: 13, lh: 28 });
      text(c, 'buffer', 8, 254, { size: 11, color: C.muted });
      flow(c, st.buf.map(i => ({ s: name(i), stroke: C.rule })), 60, 254, w - 70, { size: 13, lh: 28 });
      const done = s.step >= states.length - 1, arc = st.arcs[st.arcs.length - 1];
      const what = st.act === 'start' ? 'start, with ROOT on the stack and every word in the buffer' :
        st.act === 'SHIFT' ? `SHIFT: move “${name(st.stack[st.stack.length - 1])}” from the buffer onto the stack` :
        `${st.act}: attach “${name(arc[1])}” to its head “${name(arc[0])}”${arc[0] ? ` (${labs[arc[1] - 1]})` : ''} and remove it from the stack`;
      T.out.textContent = `Step ${Math.min(s.step, states.length - 1)} of ${states.length - 1}: ${what}. ${st.arcs.length} of ${ws.length} arcs built.` + (done ? ' Done: every word has exactly one head.' : '');
    },
  };

  function embedSentence(kind, d) {
    if (kind === 'center') {
      const N = ['reporter', 'senator', 'lawyer', 'judge'], V = ['', 'attacked', 'praised', 'met'], ws = [], heads = [], pos = {};
      const add = (wd, key) => { ws.push(wd); heads.push(null); if (key) pos[key] = ws.length; return ws.length; };
      add('the', 'the0'); add(N[0], 'N0');
      for (let k = 1; k <= d; k++) { add('who', 'who' + k); add('the', 'the' + k); add(N[k], 'N' + k); }
      for (let k = d; k >= 1; k--) add(V[k], 'V' + k);
      add('admitted', 'M'); add('the', 'theE'); add('error', 'E');
      const H = (key, hd) => { heads[pos[key] - 1] = hd ? pos[hd] : 0; };
      H('the0', 'N0'); H('N0', 'M'); H('M', null); H('theE', 'E'); H('E', 'M');
      for (let k = 1; k <= d; k++) { H('who' + k, 'V' + k); H('the' + k, 'N' + k); H('N' + k, 'V' + k); H('V' + k, 'N' + (k - 1)); }
      return { ws, heads };
    }
    const A = ['lawyer', 'senator', 'reporter', 'judge'].slice(0, d + 1).concat(['error']), V = ['praised', 'attacked', 'met'].slice(0, d).concat(['admitted']), ws = [], heads = [];
    ws.push('the', A[0], V[0], 'the', A[1]); heads.push(2, 3, 0, 5, 3);
    for (let k = 1; k <= d; k++) { const vk = ws.length + 2, nk = ws.length; ws.push('who', V[k], 'the', A[k + 1]); heads.push(vk, nk, vk + 2, vk); }
    return { ws, heads };
  }
  TOOLS.deplen = {
    controls: [
      { k: 'kind', type: 'select', label: 'Structure', v: 'center', opts: [['center', 'Center-embedded (relative clauses inside the subject)'], ['right', 'Right-branching (relative clauses at the end)']] },
      { k: 'd', type: 'range', label: 'Number of relative clauses', min: 0, max: 3, step: 1, v: 2 },
    ],
    canvases: [
      { id: 'a', label: 'Dependencies (arrows point from head to dependent; the length of a dependency is the distance in words)', h: 200 },
      { id: 'o', label: 'Open dependencies after each word: links that have started but not yet reached their other end, a rough measure of memory load', h: 170 },
    ],
    draw: (s, cv, T) => {
      const { ws, heads } = embedSentence(s.kind, s.d), n = ws.length, arcs = heads.map((hd, i) => [hd, i + 1]);
      const { ctx: c, w } = prep(cv.a); drawArcs(c, ws, arcs, 8, w - 16, 175, { maxH: 150, rootH: 40 });
      const open = ws.map((_, i) => arcs.filter(([hd, d]) => hd && Math.min(hd, d) <= i + 1 && i + 1 < Math.max(hd, d)).length);
      wordbars(cv.o, ws, [{ y: open, color: C.c2 }], { hi: 6, ylabel: 'open' });
      const total = sum(arcs.filter(a => a[0]).map(([hd, d]) => Math.abs(hd - d))), longest = Math.max(...arcs.filter(a => a[0]).map(([hd, d]) => Math.abs(hd - d))), peak = Math.max(...open);
      T.out.textContent = `“${ws.join(' ')}”: ${n} words. Total dependency length ${total} words (mean ${round(total / (n - 1), 2)} per dependency), longest ${longest}. ` +
        `At most ${peak} dependencies are open at once, after “${ws[open.indexOf(peak)]}”.`;
    },
  };

  /* ═══ Weeks 9–10: meaning from context ═══ */
  function coocMatrix(sents, win, minCount = 3) {
    const cnt = countMap(sents.flat()), vocab = [...cnt.keys()].filter(wd => cnt.get(wd) >= minCount).sort(), idx = new Map(vocab.map((wd, i) => [wd, i])), n = vocab.length;
    const M = range(n, () => new Float64Array(n));
    for (const s of sents) for (let i = 0; i < s.length; i++) { const a = idx.get(s[i]); if (a == null) continue; for (let j = Math.max(0, i - win); j <= Math.min(s.length - 1, i + win); j++) { if (j === i) continue; const b = idx.get(s[j]); if (b != null) M[a][b] += 1; } }
    return { vocab, idx, M };
  }
  function ppmi(M, alpha = 0.75) {
    const n = M.length, row = M.map(r => sum(r)), colA = range(n, j => sum(M.map(r => r[j])) ** alpha), tot = sum(row), totA = sum(colA);
    return M.map((r, i) => Float64Array.from(r, (v, j) => (v > 0 ? Math.max(0, log2(v * totA / (row[i] * colA[j]))) : 0)));
  }
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  const unit = a => { const nr = Math.sqrt(dot(a, a)) || 1; return Float64Array.from(a, x => x / nr); };
  const cos = (a, b) => dot(a, b) / (Math.sqrt(dot(a, a) * dot(b, b)) || 1);
  function topEig(S, k, iters = 150) {
    const n = S.length, A = S.map(r => Float64Array.from(r)), vecs = [], vals = [];
    for (let c = 0; c < k; c++) {
      let v = unit(Float64Array.from({ length: n }, (_, i) => Math.sin(1.37 * i + 0.7 * c + 1))), lam = 0;
      for (let it = 0; it < iters; it++) { const wv = new Float64Array(n); for (let i = 0; i < n; i++) wv[i] = dot(A[i], v); lam = dot(wv, v); v = unit(wv); }
      vecs.push(v); vals.push(Math.max(0, lam));
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) A[i][j] -= lam * v[i] * v[j];
    }
    return { vecs, vals };
  }
  /* Truncated SVD of the PPMI matrix: word vectors U·Σ^½, unit length. */
  function svdEmbed(sents, win, kmax) {
    const { vocab, idx, M } = coocMatrix(sents, win), P = ppmi(M), n = vocab.length;
    const S = range(n, i => Float64Array.from({ length: n }, (_, j) => dot(P[i], P[j])));
    const { vecs, vals } = topEig(S, kmax);
    const embed = k => vocab.map((_, i) => unit(Float64Array.from({ length: k }, (_, c) => vecs[c][i] * vals[c] ** 0.25)));
    return { vocab, idx, P, embed };
  }
  const ANALOGIES = memo('analogies', () => {
    const key = p => p.slice(1).join(''), byKey = new Map(PEOPLE.map(p => [key(p), p[0]])), out = [];
    const flip = (p, f) => { const q = [...p]; q[f] = f === 1 ? (p[1] === 'm' ? 'f' : 'm') : 1 - p[f]; return q; };
    for (const p of PEOPLE) for (const f1 of [1, 2, 3]) for (const f2 of [1, 2, 3]) if (f1 !== f2) out.push([p[0], byKey.get(key(flip(p, f1))), byKey.get(key(flip(p, f2))), byKey.get(key(flip(flip(p, f1), f2)))]);
    return out;
  });
  function analogy(E, idx, vocab, a, b, c) {
    const t = Float64Array.from(E[idx.get(b)], (x, i) => x - E[idx.get(a)][i] + E[idx.get(c)][i]);
    let best = null, bs = -Infinity; vocab.forEach((wd, i) => { if (wd === a || wd === b || wd === c) return; const sc = cos(E[i], t); if (sc > bs) { bs = sc; best = wd; } });
    return best;
  }
  const analogyAcc = (E, idx, vocab) => mean(ANALOGIES.map(([a, b, c, d]) => (analogy(E, idx, vocab, a, b, c) === d ? 1 : 0)));
  function pca2(rows) {
    const d = rows[0].length, mu = new Float64Array(d); rows.forEach(r => r.forEach((v, j) => { mu[j] += v / rows.length; }));
    const Z = rows.map(r => Float64Array.from(r, (v, j) => v - mu[j])), Cv = range(d, i => Float64Array.from({ length: d }, (_, j) => sum(Z.map(z => z[i] * z[j]))));
    const { vecs } = topEig(Cv, 2, 100); return Z.map(z => [dot(z, vecs[0]), dot(z, vecs[1] || vecs[0])]);
  }
  function scatterWords(cv, words, pts, o = {}) {
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), pad = v => [Math.min(...v) - 0.15 * (Math.max(...v) - Math.min(...v) || 1), Math.max(...v) + 0.15 * (Math.max(...v) - Math.min(...v) || 1)];
    plot(cv, {
      xlim: pad(xs), ylim: pad(ys), xticks: [], yticks: [],
      after: (c, X, Y) => {
        words.forEach((wd, i) => { const col = groupColor(groupOf(wd)); c.fillStyle = col; c.beginPath(); c.arc(X(xs[i]), Y(ys[i]), 3.5, 0, TAU); c.fill(); if (!o.groups) text(c, wd, X(xs[i]) + 6, Y(ys[i]), { size: 11, color: col }); });
        /* With many words, name each group once, at its center. */
        if (o.groups) Object.keys(GROUPS).forEach(g => { const ii = words.map((wd, i) => i).filter(i => groupOf(words[i]) === g); if (ii.length) text(c, g, X(mean(ii.map(i => xs[i]))), Y(mean(ii.map(i => ys[i]))) - 12, { align: 'center', size: 11, weight: '600', color: groupColor(g) }); });
      },
    });
  }
  const SHOW = [...ANIMALS, ...FOODS, ...VEHICLES, 'king', 'queen', 'man', 'woman', 'boy', 'girl'];
  TOOLS.cooc = {
    controls: [
      { k: 'win', type: 'range', label: 'Context window (words on each side)', min: 1, max: 5, step: 1, v: 2 },
      { k: 'wt', type: 'select', label: 'Count weighting', v: 'ppmi', opts: [['raw', 'Raw counts'], ['ppmi', 'Positive PMI']] },
      { k: 'word', type: 'select', label: 'Neighbors of', v: 'dog', opts: SHOW.map(wd => [wd, wd]) },
    ],
    canvases: [
      { id: 'hm', label: 'Cosine similarity between context vectors (rows and columns in the same order, grouped as animals, foods, vehicles, people; darker: more similar)', h: 330, half: true },
      { id: 'nn', label: 'Nearest neighbors of the chosen word by cosine similarity (0 to 1), among all 114 words', h: 330, half: true },
    ],
    draw: (s, cv, T) => {
      const { vocab, idx, M } = memo('co-' + s.win, () => coocMatrix(GEN, s.win)), X = s.wt === 'ppmi' ? memo(`pp-${s.win}`, () => ppmi(M)) : M;
      const vec = wd => X[idx.get(wd)], sim = SHOW.map(a => SHOW.map(b => cos(vec(a), vec(b))));
      const { ctx: c, w, h } = prep(cv.hm), L = 58, cell = Math.min((w - L - 4) / SHOW.length, (h - L - 4) / SHOW.length);
      SHOW.forEach((wd, i) => { text(c, wd, L - 4, L + (i + 0.5) * cell, { align: 'right', size: 9, color: groupColor(groupOf(wd)) }); SHOW.forEach((_, j) => box(c, L + j * cell, L + i * cell, cell, cell, rgb(cmap(1 - Math.max(0, sim[i][j]))))); });
      SHOW.forEach((wd, j) => { c.save(); c.translate(L + (j + 0.5) * cell, L - 4); c.rotate(-Math.PI / 2); text(c, wd, 0, 0, { size: 9, color: groupColor(groupOf(wd)) }); c.restore(); });
      const nn = vocab.filter(wd => wd !== s.word).map(wd => ({ wd, v: cos(vec(s.word), vec(wd)) })).sort((a, b) => b.v - a.v).slice(0, 12);
      hbars(cv.nn, nn.map(x => ({ label: x.wd, v: x.v, color: groupColor(groupOf(x.wd)) })), { lo: 0, hi: 1, lw: 80, rw: 40 });
      const within = [], between = []; SHOW.forEach((a, i) => SHOW.forEach((b, j) => { if (i < j) (groupOf(a) === groupOf(b) ? within : between).push(sim[i][j]); }));
      const mw = mean(within), mb = mean(between);
      T.out.textContent = `${vocab.length} words, each described by its ${s.wt === 'ppmi' ? 'positive PMI' : 'raw co-occurrence counts'} with ${vocab.length} context words (window ±${s.win}). ` +
        `Mean cosine similarity within a group: ${round(mw, 2)}; between groups: ${round(mb, 2)}` + (mb > 0.4 ? ': high, because shared common words such as “the” dominate every vector.' : ': the groups are well separated.');
    },
  };

  TOOLS.svd = {
    controls: [
      { k: 'k', type: 'range', label: 'Dimensions kept', min: 2, max: 30, step: 1, v: 10 },
      { k: 'an', type: 'select', label: 'Analogy', v: 0, opts: [[0, 'man : woman :: king : ?'], [1, 'man : king :: woman : ?'], [2, 'boy : girl :: prince : ?'], [3, 'king : prince :: queen : ?'], [4, 'woman : girl :: man : ?']] },
    ],
    canvases: [
      { id: 'sc', label: 'How parallel the steps between related words are: cosine between their difference vectors (1: exactly the same step; each bar is labeled gender, royalty, or age)', h: 230 },
      { id: 'acc', label: 'Share of the 48 analogies among the eight people words that are solved, against dimensions kept (dot: your setting)', h: 200 },
    ],
    draw: (s, cv, T) => {
      const Emb = memo('svd', () => svdEmbed(GEN, 2, 30)), E = Emb.embed(s.k), V = wd => E[Emb.idx.get(wd)];
      /* Analogies work when the step between related words is the same everywhere: compare difference vectors. */
      const step = (a, b) => Float64Array.from(V(b), (x, d) => x - V(a)[d]);
      const pairs = [['man', 'woman', 'king', 'queen'], ['man', 'woman', 'boy', 'girl'], ['man', 'woman', 'prince', 'princess'],
        ['man', 'king', 'woman', 'queen'], ['man', 'king', 'boy', 'prince'], ['woman', 'queen', 'girl', 'princess'], ['man', 'boy', 'king', 'prince'], ['woman', 'girl', 'queen', 'princess']];
      hbars(cv.sc, pairs.map(([a, b, c2, d], i) => ({ label: `${i < 3 ? 'gender' : i < 6 ? 'royalty' : 'age'}: ${a}→${b} vs ${c2}→${d}`, v: cos(step(a, b), step(c2, d)), color: i < 3 ? C.accent : i < 6 ? C.c2 : C.c3 })), { lo: -0.2, hi: 1, lw: 230, rw: 40 });
      const ks = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30], accs = memo('svd-acc', () => ks.map(k => analogyAcc(Emb.embed(k), Emb.idx, Emb.vocab))), cur = analogyAcc(E, Emb.idx, Emb.vocab);
      plot(cv.acc, { xlim: [0, 31], ylim: [0, 1], xlabel: 'dimensions', ylabel: 'solved', series: [{ x: ks, y: accs, color: C.accent }, { x: [s.k], y: [cur], type: 'dots', r: 4.5, color: C.accent }] });
      const A = [['man', 'woman', 'king'], ['man', 'king', 'woman'], ['boy', 'girl', 'prince'], ['king', 'prince', 'queen'], ['woman', 'girl', 'man']][s.an], ans = analogy(E, Emb.idx, Emb.vocab, ...A);
      T.out.textContent = `${A[0]} : ${A[1]} :: ${A[2]} : ${ans} (the word nearest to ${A[1]} − ${A[0]} + ${A[2]}, leaving out those three). With ${s.k} dimensions, ${round(100 * cur, 0)}% of the 48 analogies are solved.`;
    },
  };

  /* Skip-gram with negative sampling: window ±2, 5 random words per true pair, plain SGD.
     The learning rate decays linearly over 8 epochs whatever the slider says, so the model after k epochs is the first k epochs
     of one 8-epoch run. The trainer keeps a snapshot after every epoch, and moving the slider only trains epochs not yet seen. */
  const W2V_EPOCHS = 8;
  function sgnsTrainer(sents, dim, seed) {
    const cnt = countMap(sents.flat()), vocab = [...cnt.keys()].filter(wd => cnt.get(wd) >= 3).sort(), idx = new Map(vocab.map((wd, i) => [wd, i])), n = vocab.length, r = mulberry32(seed);
    const S = sents.map(s => s.map(wd => idx.get(wd)).filter(i => i != null));
    const Wv = range(n, () => Float64Array.from({ length: dim }, () => (r() - 0.5) / dim)), Cx = range(n, () => new Float64Array(dim));
    const table = []; vocab.forEach((wd, i) => { const m = Math.round(cnt.get(wd) ** 0.75); for (let j = 0; j < m; j++) table.push(i); });
    const total = W2V_EPOCHS * sum(S.map(s => s.length)), e = new Float64Array(dim), snaps = []; let step = 0;
    function epoch() {
      let loss = 0, pairs = 0; const order = range(S.length, i => i).sort(() => r() - 0.5);
      for (const si of order) {
        const s = S[si];
        for (let i = 0; i < s.length; i++, step++) {
          const lr = 0.05 * Math.max(0.05, 1 - step / total), wi = Wv[s[i]];
          for (let j = Math.max(0, i - 2); j <= Math.min(s.length - 1, i + 2); j++) {
            if (j === i) continue;
            e.fill(0);
            for (let k = 0; k < 6; k++) {
              const target = k === 0 ? s[j] : table[Math.floor(r() * table.length)], label = k === 0 ? 1 : 0; if (k && target === s[j]) continue;
              const cvec = Cx[target]; let z = 0; for (let d = 0; d < dim; d++) z += wi[d] * cvec[d];
              const p = 1 / (1 + Math.exp(-z)), g = lr * (label - p);
              loss -= Math.log(label ? p + 1e-9 : 1 - p + 1e-9);
              for (let d = 0; d < dim; d++) { e[d] += g * cvec[d]; cvec[d] += g * wi[d]; }
            }
            for (let d = 0; d < dim; d++) wi[d] += e[d];
            pairs++;
          }
        }
      }
      const E = Wv.map(unit);
      snaps.push({ loss: loss / pairs, E, acc: analogyAcc(E, idx, vocab) });
    }
    return { vocab, idx, snaps, epoch };
  }
  TOOLS.w2v = {
    controls: [
      { k: 'ep', type: 'range', label: 'Passes through the text (epochs)', min: 1, max: W2V_EPOCHS, step: 1, v: 3 },
      { k: 'dim', type: 'select', label: 'Vector size (dimensions)', v: 16, opts: [[4, '4'], [16, '16'], [50, '50']] },
      reseed,
    ],
    canvases: [
      { id: 'sc', label: 'Learned word vectors projected onto their two main directions (principal components); each dot is a word, labeled by group at its center', h: 300, half: true },
      { id: 'l', label: 'Training loss per word pair, by epoch: −log σ for the true neighbor plus −log(1 − σ) for each of 5 random words (natural log)', h: 300, half: true },
    ],
    draw: (s, cv, T) => {
      /* Train at most ~60 ms per draw; if more epochs are needed, show progress and continue on the next tick. */
      const t0 = performance.now(), tr = memo(`w2v-${s.dim}-${T.seed || 1}`, () => sgnsTrainer(GEN, s.dim, (T.seed || 1) * 13));
      for (let k = 0; tr.snaps.length < s.ep && (k === 0 || performance.now() - t0 < 60); k++) tr.epoch();
      const have = Math.min(s.ep, tr.snaps.length), snap = tr.snaps[have - 1], busy = have < s.ep;
      if (busy) { clearTimeout(T.w2vTimer); T.w2vTimer = setTimeout(() => T.draw(), 0); }
      const R = { vocab: tr.vocab, idx: tr.idx, E: snap.E, losses: tr.snaps.slice(0, have).map(x => x.loss) };
      const words = SHOW.filter(wd => R.idx.has(wd)); scatterWords(cv.sc, words, pca2(words.map(wd => R.E[R.idx.get(wd)])), { groups: true });
      plot(cv.l, { xlim: [0.5, Math.max(1.5, s.ep + 0.5)], ylim: [0, Math.max(...R.losses) * 1.15], xticks: range(s.ep, i => i + 1), xlabel: 'epoch', ylabel: 'loss', series: [{ x: range(have, i => i + 1), y: R.losses, color: C.accent }, { x: range(have, i => i + 1), y: R.losses, type: 'dots', color: C.accent }] });
      if (busy) { T.out.textContent = `Training: epoch ${have} of ${s.ep}…`; return; }
      const nn = wd => R.vocab.filter(x => x !== wd).map(x => [x, cos(R.E[R.idx.get(wd)], R.E[R.idx.get(x)])]).sort((a, b) => b[1] - a[1]).slice(0, 4).map(x => x[0]).join(', ');
      T.out.textContent = `After ${s.ep} epoch${s.ep > 1 ? 's' : ''} with ${s.dim} dimensions. Nearest to “dog”: ${nn('dog')}. To “bus”: ${nn('bus')}. To “queen”: ${nn('queen')}. ` +
        `Analogies solved: ${round(100 * snap.acc, 0)}% of 48 (last week’s SVD vectors, from the same text, solve 92% with 10 dimensions). Small models like this one vary from run to run: try ↻.`;
    },
  };

  const ATT_TOK = ['the', 'animal', 'did', 'not', 'cross', 'the', 'street', 'because', 'it', 'was', 'too'];
  const ATT_X = { the: [0, 0, 1, 0], animal: [1, 0, 0, 0], did: [0, 0, 1, 0], not: [0, 0, 1, 0], cross: [0.2, 0.2, 0.3, 0], street: [0, 1, 0, 0], because: [0, 0, 1, 0], it: [0, 0, 0, 1], was: [0, 0, 1, 0], too: [0, 0, 1, 0], tired: [0.9, 0, 0, 0], wide: [0, 0.9, 0, 0], big: [0.45, 0.45, 0, 0] };
  TOOLS.attention = {
    controls: [
      { k: 'adj', type: 'select', label: 'Last word', v: 'tired', opts: [['tired', 'tired'], ['wide', 'wide'], ['big', 'big']] },
      { k: 'sc', type: 'range', label: 'Sharpness: multiplies query · key before the softmax (an inverse temperature)', min: 0, max: 10, step: 0.5, v: 4 },
      { k: 'rec', type: 'range', label: 'Preference for nearby words: subtracted from the score per word of distance', min: 0, max: 1, step: 0.05, v: 0.1 },
    ],
    canvases: [
      { id: 'b', label: 'Where “it” attends: the softmax of its query against every word’s key (weights sum to 1). The vectors are hand-built from four features: animate, place, function word, pronoun', h: 200 },
      { id: 'm', label: 'The full attention pattern (row: the word attending; column: the word attended to; darker: more weight)', h: 300 },
    ],
    draw: (s, cv, T) => {
      const ws = [...ATT_TOK, s.adj], n = ws.length, X = ws.map(wd => ATT_X[wd]);
      const query = i => (ws[i] === 'it' ? [ATT_X[s.adj][0] * 1.1, ATT_X[s.adj][1] * 1.1, 0, 0.2] : X[i].map((v, d) => (d === 2 ? 0.3 * v : v)));
      const att = range(n, i => { const sc = range(n, j => s.sc * dot(query(i), X[j]) - s.rec * Math.abs(i - j)), m = Math.max(...sc), e = sc.map(v => Math.exp(v - m)), z = sum(e); return e.map(v => v / z); });
      const it = ws.indexOf('it');
      wordbars(cv.b, ws, [{ y: att[it], color: C.accent }], { hi: 1, ylabel: 'weight' });
      const { ctx: c, w, h } = prep(cv.m), L = 64, cell = Math.min((w - L - 4) / n, (h - L - 4) / n);
      ws.forEach((wd, i) => { text(c, wd, L - 4, L + (i + 0.5) * cell, { align: 'right', size: 10, weight: i === it ? '600' : '' }); ws.forEach((_, j) => box(c, L + j * cell, L + i * cell, cell - 1, cell - 1, rgb(cmap(1 - att[i][j])))); });
      ws.forEach((wd, j) => { c.save(); c.translate(L + (j + 0.5) * cell, L - 4); c.rotate(-Math.PI / 2); text(c, wd, 0, 0, { size: 10 }); c.restore(); });
      const out = [0, 1].map(d => sum(att[it].map((a, j) => a * X[j][d])));
      const top = att[it].indexOf(Math.max(...att[it])), ref = out[0] > out[1] + 0.1 ? 'so “it” reads as the animal' : out[1] > out[0] + 0.1 ? 'so “it” reads as the street' : 'so “it” stays ambiguous';
      T.out.textContent = `“it” puts ${round(100 * att[it][1], 0)}% of its attention on “animal” and ${round(100 * att[it][6], 0)}% on “street”; the most weight goes to “${ws[top]}” (${round(100 * att[it][top], 0)}%). ` +
        `Its output, the weighted mix of the values, has animate ${round(out[0], 2)} and place ${round(out[1], 2)}, ${ref}.`;
    },
  };

  /* ═══ Week 11: language in the brain ═══ */
  TOOLS.cohort = {
    controls: [
      { k: 'word', type: 'text', label: 'A word (letters stand in for speech sounds)', v: 'captain', max: 16 },
      { k: 'k', type: 'range', label: 'Letters heard so far', min: 0, max: 16, step: 1, v: 2 },
      { k: 'freq', type: 'check', label: 'Weight candidates by how common they are', v: true },
    ],
    canvases: [
      { id: 'p', label: 'As each letter arrives: how uncertain the word is (cohort entropy, line) and how unexpected the letter was (surprisal, bars), in bits (dashed: the uniqueness point; tick: letters heard so far)', h: 230, half: true },
      { id: 'c', label: 'The cohort after the letters heard so far: words still consistent with the input, with their probabilities (top 10)', h: 230, half: true },
    ],
    draw: (s, cv, T) => {
      const raw = s.word.toLowerCase(), wd = raw.replace(/[^a-z]/g, ''), lex = [...LEX.entries()].filter(([x]) => !x.includes("'")), wt = f => (s.freq ? f : 1);
      if (!wd) { prep(cv.p); prep(cv.c); T.out.textContent = 'Type a word (English letters a–z).'; return; }
      const coh = k => lex.filter(([x]) => x.startsWith(wd.slice(0, k))), mass = k => sum(coh(k).map(([, f]) => wt(f)));
      const H = k => { const c2 = coh(k), z = sum(c2.map(([, f]) => wt(f))); return -sum(c2.map(([, f]) => { const p = wt(f) / z; return p * log2(p); })); };
      const L = wd.length, ent = range(L + 1, H), sur = range(L + 1, k => (k ? -log2(mass(k) / mass(k - 1)) : 0)), sizes = range(L + 1, k => coh(k).length);
      const up = coh(L).length > 1 ? -1 : sizes.findIndex((n, k) => k > 0 && n === 1);
      plot(cv.p, {
        xlim: [-0.3, L + 0.3], ylim: [0, Math.max(4, ...ent, ...sur.filter(Number.isFinite)) * 1.1], xticks: range(L + 1, i => i), xfmt: v => (v ? wd[v - 1] : '·'), xlabel: 'letters heard', ylabel: 'bits',
        series: [{ x: range(L + 1, i => i), y: ent, color: C.c2 }, { x: range(L, i => i + 1), y: sur.slice(1).map(v => (Number.isFinite(v) ? v : 1e3)), type: 'bars', w: 0.45, color: C.accent }],
        legend: [['cohort entropy', C.c2], ['letter surprisal', C.accent]],
        after: (c, X, Y) => { if (up > 0) { c.strokeStyle = C.muted; c.setLineDash([4, 3]); seg(c, X(up), Y(0), X(up), Y(100)); c.setLineDash([]); } c.strokeStyle = C.ink; seg(c, X(Math.min(s.k, L)), Y(0), X(Math.min(s.k, L)), Y(0.3)); },
      });
      const k = Math.min(s.k, L), cur = coh(k).sort((a, b) => b[1] - a[1]), z = sum(cur.map(([, f]) => wt(f)));
      hbars(cv.c, cur.slice(0, 10).map(([x, f]) => ({ label: x, v: wt(f) / z, txt: round(100 * wt(f) / z, 1) + '%', bold: x === wd, color: x === wd ? C.accent : C.c2 })), { lo: 0, hi: 1, lw: 90, empty: 'No word in the lexicon starts this way.' });
      const gone = sizes.findIndex(n => n === 0), note = /[^a-z\s]/.test(raw) ? ' (Characters other than a–z were ignored.)' : '';
      T.out.textContent = !LEX.has(wd) ? `“${wd}” is not in the ${LEX.size.toLocaleString()}-word lexicon` + (gone > 0 ? `: no known word starts with “${wd.slice(0, gone)}”, so the cohort is empty from letter ${gone} on, and that letter’s surprisal is infinite (its bar runs off the top of the plot).` : '.') + note :
        `After “${wd.slice(0, k)}”: ${cur.length} candidate${cur.length === 1 ? '' : 's'}, entropy ${round(H(k), 2)} bits. ` +
        (coh(L).length > 1 ? `It never becomes unique: ${coh(L).length - 1} longer word${coh(L).length > 2 ? 's begin' : ' begins'} the same way (${coh(L).filter(([x]) => x !== wd).slice(0, 3).map(([x]) => x).join(', ')}).` : `The word is unique by letter ${up} of ${L}.`) + note;
    },
  };

  /* Ridge regression helpers (as in the neuroscience course). */
  function solve(A, b) {
    const n = b.length, M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c] || 1e-12;
      for (let r = c + 1; r < n; r++) { const f = M[r][c] / d; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / (M[r][r] || 1e-12); }
    return x;
  }
  /* Ridge on sparse lagged event predictors: events = [{ t (sample), v }] per predictor. */
  function trfFit(events, y, lags, lam, t0, t1) {
    const P = events.length * lags.length, A = range(P, () => new Array(P).fill(0)), b = new Array(P).fill(0), rows = new Map();
    events.forEach((ev, e) => ev.forEach(({ t, v }) => lags.forEach((L, l) => { const tt = t + L; if (tt < t0 || tt >= t1) return; let r = rows.get(tt); if (!r) rows.set(tt, (r = [])); r.push([e * lags.length + l, v]); })));
    for (const [tt, r] of rows) for (const [i, vi] of r) { b[i] += vi * y[tt]; for (const [j, vj] of r) A[i][j] += vi * vj; }
    let tr = 0; for (let i = 0; i < P; i++) tr += A[i][i]; for (let i = 0; i < P; i++) A[i][i] += lam * tr / P;
    return solve(A, b);
  }
  function trfPredict(events, w, lags, n) { const out = new Float64Array(n); events.forEach((ev, e) => ev.forEach(({ t, v }) => lags.forEach((L, l) => { const tt = t + L; if (tt >= 0 && tt < n) out[tt] += v * w[e * lags.length + l]; }))); return out; }
  const pearson = (a, b) => { const ma = mean(a), mb = mean(b); let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < a.length; i++) { const x = a[i] - ma, y = b[i] - mb; sab += x * y; saa += x * x; sbb += y * y; } return sab / Math.sqrt(saa * sbb || 1); };
  TOOLS.lingtrf = {
    controls: [
      { k: 'snr', type: 'range', label: 'Signal-to-noise ratio', min: -30, max: 0, step: 1, v: -15, f: v => v + ' dB' },
      { k: 'min', type: 'range', label: 'Minutes of listening', min: 1, max: 20, step: 1, v: 5 },
      { k: 'lam', type: 'range', label: 'Ridge penalty λ (log₁₀, relative to the average predictor power)', min: -4, max: 1, step: 0.25, v: -2, f: v => 'λ = ' + fmtk(10 ** v) },
      reseed,
    ],
    canvases: [
      { id: 'on', label: 'Response to every word onset (µV) against time after the word starts (ms): true (dashed) and estimated', h: 220, half: true },
      { id: 'su', label: 'Extra response per bit of surprisal (µV per bit), an N400-like negativity: true (dashed) and estimated', h: 220, half: true },
    ],
    draw: (s, cv, T) => {
      const fs = 64, n = Math.round(s.min * 60 * fs), r = rng(T, 5), lags = range(52, i => i - 6), tl = lags.map(L => L / fs);
      const onK = t => 1.5 * Math.exp(-((t - 0.1) ** 2) / (2 * 0.025 ** 2)) - 2 * Math.exp(-((t - 0.19) ** 2) / (2 * 0.035 ** 2));
      const suK = t => -0.22 * Math.exp(-((t - 0.4) ** 2) / (2 * 0.08 ** 2));
      const words = []; for (let t = 0.5; t < n / fs - 1; t += 0.22 + 0.25 * -Math.log(r() + 1e-9)) { let g = 0; for (let k = 0; k < 3; k++) g -= 2.5 * Math.log(r() + 1e-9); words.push({ t: Math.round(t * fs), s: g }); }
      const ms = mean(words.map(x => x.s)), ev = [words.map(x => ({ t: x.t, v: 1 })), words.map(x => ({ t: x.t, v: x.s - ms }))];
      const sig = trfPredict(ev, [...tl.map(onK), ...tl.map(suK)], lags, n), pS = mean(Array.from(sig, v => v * v));
      const noise = new Float64Array(n); let a = 0; for (let i = 0; i < n; i++) { a = 0.6 * a + randn(r); noise[i] = a; }
      const pN = mean(Array.from(noise, v => v * v)), g = Math.sqrt(pS / pN / 10 ** (s.snr / 10)), y = Float64Array.from(sig, (v, i) => v + g * noise[i]);
      const cut = Math.round(0.8 * n), lam = 10 ** s.lam;
      const wF = trfFit(ev, y, lags, lam, 0, cut), wO = trfFit([ev[0]], y, lags, lam, 0, cut);
      const test = (e, wv) => pearson(Array.from(trfPredict(e, wv, lags, n)).slice(cut), Array.from(y).slice(cut));
      const rF = test(ev, wF), rO = test([ev[0]], wO), rMax = pearson(Array.from(sig).slice(cut), Array.from(y).slice(cut));
      const P = lags.length, ms2 = v => v * 1000;
      plot(cv.on, { xlim: [-100, 700], ylim: [-3, 2.5], xlabel: 'ms', ylabel: 'µV', series: [{ x: tl.map(ms2), y: tl.map(onK), color: C.muted, dash: [4, 3] }, { x: tl.map(ms2), y: wF.slice(0, P), color: C.c2 }], legend: [['true', C.muted, [4, 3]], ['estimated', C.c2]] });
      plot(cv.su, { xlim: [-100, 700], ylim: [-0.3, 0.15], xlabel: 'ms', ylabel: 'µV per bit', series: [{ x: tl.map(ms2), y: tl.map(suK), color: C.muted, dash: [4, 3] }, { x: tl.map(ms2), y: wF.slice(P), color: C.accent }], legend: [['true', C.muted, [4, 3]], ['estimated', C.accent]] });
      const gain = rF - rO;
      T.out.textContent = `${words.length} words; the model is fitted on the first 80% and tested on the last 20%. Held-out correlation r: ${round(rF, 3)} with onsets and surprisal, ${round(rO, 3)} with word onsets alone ` +
        `(the noise-free signal itself would score ${round(rMax, 3)}, the best possible). Adding surprisal changes r by ${gain >= 0 ? '+' : ''}${round(gain, 3)}` +
        (gain > 0.01 ? ': a clear gain.' : gain > 0 ? ': a small gain; press ↻ to see whether it holds up.' : ': no gain on held-out data here.');
    },
  };

  /* ═══ Week 12: evaluation and responsibility ═══ */
  const REFS = ['the cat is sitting on the mat', 'there is a cat on the mat'];
  const CANDS = [[0, 'the cat is sitting on the mat'], [1, 'a cat sits on the rug'], [2, 'the mat is sitting on the cat'], [3, 'the cat'], [4, 'the the the the the the the'], [5, 'there is a cat sitting on the mat'], [-1, 'Your own (below)']];
  function bleu(cand, refs, smooth) {
    const ng = (t, n) => countMap(range(Math.max(0, t.length - n + 1), i => t.slice(i, i + n).join(' ')));
    const p = [1, 2, 3, 4].map(n => {
      const cc = ng(cand, n), tot = sum([...cc.values()]); let clip = 0;
      for (const [g, c] of cc) clip += Math.min(c, Math.max(...refs.map(rf => ng(rf, n).get(g) || 0)));
      return { clip, tot, p: tot ? (smooth && n > 1 ? (clip + 1) / (tot + 1) : clip / tot) : 0 };
    });
    const c = cand.length, rl = refs.map(rf => rf.length).sort((a, b) => Math.abs(a - c) - Math.abs(b - c) || a - b)[0], BP = c > rl ? 1 : c ? Math.exp(1 - rl / c) : 0;
    const score = p.some(x => x.p === 0) ? 0 : BP * Math.exp(mean(p.map(x => Math.log(x.p))));
    return { p, BP, score };
  }
  TOOLS.bleu = {
    controls: [
      { k: 'pre', type: 'select', label: 'Candidate translation', v: 1, opts: CANDS },
      { k: 'own', type: 'text', label: 'Your own candidate (typing here selects “Your own”)', wide: true, v: 'a cat is on the mat' },
      { k: 'sm', type: 'check', label: 'Smooth (add one to the matched and total counts for 2- to 4-word sequences)', v: false },
    ],
    init: ownInit('pre', -1),
    canvases: [
      { id: 'b', label: 'Clipped n-gram precision for n = 1 to 4 (matches ÷ n-grams in the candidate), and the brevity penalty; BLEU is their geometric mean times the penalty', h: 210, half: true },
      { id: 'w', label: 'References (top) and the candidate (bottom; shaded: words found in a reference)', h: 210, half: true },
    ],
    draw: (s, cv, T) => {
      const cand = toks(s.pre >= 0 ? CANDS.find(x => x[0] === s.pre)[1] : s.own), refs = REFS.map(toks), B = bleu(cand, refs, s.sm);
      if (!cand.length) { prep(cv.b); prep(cv.w); T.out.textContent = 'Type a candidate translation.'; return; }
      wordbars(cv.b, ['1-gram', '2-gram', '3-gram', '4-gram', 'brevity'], [{ y: [...B.p.map(x => x.p), B.BP], color: C.accent }], { hi: 1.05, ylabel: 'precision / penalty' });
      const { ctx: c, w } = prep(cv.w), refSet = new Set(refs.flat());
      let y = flow(c, refs[0].map(x => ({ s: x })), 8, 16, w - 16, { size: 12, lh: 22 }) + 6;
      y = flow(c, refs[1].map(x => ({ s: x })), 8, y + 11, w - 16, { size: 12, lh: 22 }) + 14;
      flow(c, cand.map(x => ({ s: x, fill: refSet.has(x) ? C.c2 : C.accent, alpha: refSet.has(x) ? 0.25 : 0.1 })), 8, y + 11, w - 16, { size: 13, lh: 26 });
      const short = B.p.findIndex(x => x.tot === 0);
      T.out.textContent = `BLEU ${round(100 * B.score, 1)} (on a 0–100 scale). Matches: ${B.p.map((x, i) => `${i + 1}-grams ${x.clip}/${x.tot}`).join(', ')}. Brevity penalty ${round(B.BP, 2)}` +
        (B.BP < 1 ? ' (the candidate is shorter than the closest reference).' : '.') +
        (short >= 0 ? ` The candidate is too short to contain any ${short + 1}-word sequence, so that precision counts as zero${s.sm ? ' (smoothing does not help here)' : ''}.` : '') +
        (B.score === 0 ? ' One precision is zero, so the geometric mean, and BLEU, is zero.' : '');
    },
  };

  TOOLS.bias = {
    controls: [
      { k: 'skew', type: 'range', label: 'How stereotyped the training text is', min: 0, max: 1, step: 0.1, v: 0.8, f: v => round(100 * v, 0) + '%' },
      { k: 'neut', type: 'check', label: 'Remove the gender direction from job words (hard debiasing)', v: false },
    ],
    canvases: [
      { id: 'p', label: 'Where each job word lies along the he–she direction of the embedding (right: closer to “he”; teal: written mostly with “he”, orange: mostly with “she”, gray: neither)', h: 260, half: true },
      { id: 'sc', label: 'Share of “he” (vs. “she”) with each job in the training text against its position along the he–she direction', h: 260, half: true },
    ],
    draw: (s, cv, T) => {
      const sents = memo('bias-gen-' + s.skew, () => generate(3000, s.skew, 11)), Emb = memo('bias-' + s.skew, () => svdEmbed(sents, 2, 12)), E = Emb.embed(12), v = wd => E[Emb.idx.get(wd)];
      const pairs = [['he', 'she'], ['his', 'her'], ['man', 'woman'], ['king', 'queen'], ['boy', 'girl']], g = unit(Float64Array.from({ length: 12 }, (_, d) => mean(pairs.map(([a, b]) => v(a)[d] - v(b)[d]))));
      const jobs = OCC.map(o => o[0]), vecs = Object.fromEntries(jobs.map(j => { const x = v(j); return [j, s.neut ? unit(Float64Array.from(x, (xi, d) => xi - dot(x, g) * g[d])) : x]; }));
      const proj = jobs.map(j => dot(vecs[j], g));
      const share = jobs.map(j => { let he = 0, tot = 0; for (const sen of sents) if (sen[1] === j) { if (sen.includes('he') || sen.includes('his')) he++; if (sen.includes('he') || sen.includes('his') || sen.includes('she') || sen.includes('her')) tot++; } return tot ? he / tot : 0.5; });
      const order = range(jobs.length, i => i).sort((a, b) => proj[b] - proj[a]);
      hbars(cv.p, order.map(i => ({ label: jobs[i], v: proj[i], color: share[i] > 0.55 ? C.c2 : share[i] < 0.45 ? C.accent : C.muted })), { lo: -0.6, hi: 0.6, lw: 80, rw: 40 });
      plot(cv.sc, {
        xlim: [0, 1], ylim: [-0.6, 0.6], xlabel: 'share of “he” in the text', ylabel: 'he–she position',
        after: (c, X, Y) => jobs.forEach((j, i) => { c.fillStyle = C.accent; c.beginPath(); c.arc(X(share[i]), Y(proj[i]), 3.5, 0, TAU); c.fill(); text(c, j, X(share[i]) + 5, Y(proj[i]), { size: 10, color: C.muted }); }),
      });
      /* Do the job words still cluster by stereotype? For each, its 3 nearest other jobs. */
      const side = i => (share[i] > 0.55 ? 1 : share[i] < 0.45 ? -1 : 0); let same = 0, tot = 0;
      const st = jobs.map((_, i) => side(i)).filter(Boolean), chance = st.length > 1 ? mean(st.map(a => (st.filter(b => b === a).length - 1) / (st.length - 1))) : 0;
      jobs.forEach((j, i) => { if (!side(i)) return; jobs.map((k, m) => [m, cos(vecs[j], vecs[k])]).filter(([m]) => m !== i && side(m)).sort((a, b) => b[1] - a[1]).slice(0, 3).forEach(([m]) => { tot++; if (side(m) === side(i)) same++; }); });
      T.out.textContent = (s.neut ? 'After debiasing, every job word sits at 0 on the he–she direction, so that correlation is gone. ' :
        `Correlation between the share of “he” in the text and the embedding’s he–she position: ${round(pearson(share, proj), 2)} (1 would be a perfect match). `) +
        (tot ? `Among each stereotyped job’s 3 nearest stereotyped jobs, ${round(100 * same / tot, 0)}% share its stereotype (chance: ${round(100 * chance, 0)}%)` +
          (same / tot > chance + 0.08 ? ': the stereotype is still visible in the neighbors.' : ': no more than chance.') : 'No job is clearly stereotyped in this text, so the neighbor test does not apply.');
    },
  };
})();
