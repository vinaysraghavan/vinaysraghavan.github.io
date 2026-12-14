/* Headless stress test for the biosignal course demos, run with Safari's JavaScript engine from the repository root:
     /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc course-builder/bio_src/headless.js -- [tool ...]
   It stubs just enough of the DOM and canvas to run docs/course.js and docs/bio.js, then draws every demo at its defaults, at every value of every control
   (one at a time), and at 15 random combinations, reporting exceptions, NaN/undefined/empty readouts, and slow draws. Assemble docs/bio.js first. */
const only = (typeof arguments !== 'undefined' ? Array.from(arguments) : []);
const stubCtx = () => {
  const o = {};
  return new Proxy(o, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return s => ({ width: String(s).length * 6.5 });
      if (k === 'createImageData' || k === 'getImageData') return (a, b, w, h) => { const W = typeof a === 'number' && b !== undefined && w === undefined ? a : (w || 10), H = typeof a === 'number' && w === undefined ? b : (h || 10); return { width: W, height: H, data: new Uint8ClampedArray(Math.max(1, W * H * 4)) }; };
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'getLineDash') return () => [];
      if (k === 'canvas') return { width: 640, height: 220 };
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
};
function el(tag) {
  return {
    tagName: String(tag).toUpperCase(), style: {}, dataset: {}, children: [], value: '', checked: false,
    classList: { add() {}, toggle() {}, remove() {}, contains() { return false; } },
    append(...c) { this.children.push(...c); }, setAttribute() {}, getAttribute() { return null; }, addEventListener() {}, removeEventListener() {},
    querySelectorAll() { return []; }, querySelector() { return null; }, closest() { return null; }, offsetParent: {},
    textContent: '', clientWidth: 640, clientHeight: 220, width: 640, height: 220,
    getContext() { return this._ctx || (this._ctx = stubCtx()); }, getBoundingClientRect() { return { left: 0, top: 0, width: 640, height: 220 }; },
  };
}
globalThis.window = globalThis; globalThis.devicePixelRatio = 1;
globalThis.document = { documentElement: el('html'), body: el('body'), createElement: el, querySelectorAll: () => [], querySelector: () => null, getElementById: () => null, readyState: 'loading', addEventListener() {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.requestAnimationFrame = () => 0; globalThis.cancelAnimationFrame = () => {};
globalThis.localStorage = { getItem() { return null; }, setItem() {} };
globalThis.location = { hash: '' }; globalThis.Option = function (t, v) { this.text = t; this.value = v; };
globalThis.performance = globalThis.performance || { now: () => Date.now() };
globalThis.setTimeout = globalThis.setTimeout || ((f) => 0); globalThis.clearTimeout = globalThis.clearTimeout || (() => {});
load('docs/course.js'); load('docs/bio.js');
const { TOOLS, makeTool } = window.Course;
let rs = 12345; const rand = () => ((rs = (rs * 1103515245 + 12345) % 2147483648) / 2147483648);
const TEXTS = ['', ' ', 'abc', '1, 2, 3', '-5', '1e9', 'x'.repeat(30)];
let bad = 0;
for (const id of Object.keys(TOOLS)) {
  if (only.length && !only.includes(id)) continue;
  const spec = TOOLS[id], issues = [], T = makeTool(el('div'), spec), def = {};
  for (const c of spec.controls) if ('k' in c) def[c.k] = c.v;
  let maxMs = 0, label = '';
  const tryDraw = lab => {
    const t0 = Date.now();
    try { T.draw(); } catch (e) { issues.push(`THROW at ${lab}: ${e.message} ${String(e.stack || '').split('\n')[0]}`); return; }
    const ms = Date.now() - t0; if (ms > maxMs) { maxMs = ms; label = lab; }
    const txt = T.out.textContent || '';
    if (/NaN|Infinity|undefined|null|\[object/.test(txt)) issues.push(`BAD READOUT at ${lab}: ${txt.slice(0, 200)}`);
    if (!txt.trim()) issues.push(`EMPTY READOUT at ${lab}`);
  };
  const vals = c => {
    if (c.type === 'range') { const n = Math.round((c.max - c.min) / c.step); return [...new Set([c.min, c.max, c.min + c.step * Math.round(n / 2), c.min + c.step, c.max - c.step].map(x => +x.toFixed(10)))]; }
    if (c.type === 'select') return c.opts.map(o => (isNaN(+o[0]) ? o[0] : +o[0]));
    if (c.type === 'check') return [!c.v, c.v];
    if (c.type === 'text') return TEXTS;
    return [];
  };
  const reset = () => { for (const [k, v] of Object.entries(def)) T.set(k, v); };
  tryDraw('defaults');
  for (const c of spec.controls) {
    if (c.type === 'button') { try { c.click(T); } catch (e) { issues.push(`THROW in button “${c.label}”: ${e.message}`); } tryDraw(`after button ${c.label}`); continue; }
    for (const v of vals(c)) { reset(); T.set(c.k, v); tryDraw(`${c.k}=${JSON.stringify(v)}`); }
  }
  for (let r = 0; r < 15; r++) {
    reset(); const desc = [];
    for (const c of spec.controls) { const vs = vals(c); if (!vs.length) continue; const v = vs[Math.floor(rand() * vs.length)]; T.set(c.k, v); desc.push(`${c.k}=${JSON.stringify(v)}`); }
    tryDraw('combo ' + desc.join(' '));
  }
  reset(); tryDraw('defaults again');
  const uniq = [...new Set(issues)];
  if (maxMs > 150) uniq.push(`SLOW: ${maxMs} ms at ${label}`);
  if (uniq.length) bad++;
  print(`${uniq.length ? '✗' : '✓'} ${id}: slowest ${maxMs} ms` + (uniq.length ? '\n    ' + uniq.slice(0, 8).join('\n    ') : '') + `\n    default readout: ${(() => { reset(); try { T.draw(); } catch (e) {} return (T.out.textContent || '').slice(0, 300); })()}`);
}
print(bad ? `${bad} demo(s) with problems` : 'all demos passed');
