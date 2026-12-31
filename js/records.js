/* Records: every practice try, kept in this browser. Nothing is sent anywhere.
 *
 * Two lists. `tries` has a line for each try: game, level, scores, what it lost points for. `ink`
 * has, under the same number, the target and every sample of the pen, as the grader got them, so
 * that old tries can be graded again after the grader changes.
 */
(function (root) {
'use strict';

/* ---- packing ---------------------------------------------------------------------------------
 * A pen sends some 200 samples a second. Each column of numbers is rounded and stored as the steps
 * from one to the next, five bits to a letter, which takes a tenth of the room of plain JSON. */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', VALUE = {}; [...LETTERS].forEach((c, i) => { VALUE[c] = i; });
const FINE = { x: 10, y: 10, t: 100, pressure: 1000, tilt: 1000, az: 1000 }; // steps to a pixel, a millisecond, full pressure, a radian
function squeeze(list, fine) {
  let was = 0, out = '';
  for (const v of list) { const n = Math.round((v || 0) * fine), d = n - was; was = n; let z = d < 0 ? -2 * d - 1 : 2 * d; do { const low = z % 32; z = Math.floor(z / 32); out += LETTERS[low + (z ? 32 : 0)]; } while (z); }
  return out;
}
function expand(text, fine) {
  const out = []; let n = 0, z = 0, by = 1;
  for (const c of text) { const v = VALUE[c]; z += (v & 31) * by; if (v & 32) by *= 32; else { n += z % 2 ? -(z + 1) / 2 : z / 2; out.push(n / fine); z = 0; by = 1; } }
  return out;
}
const pack = pts => Object.fromEntries(Object.keys(FINE).map(k => [k, squeeze(pts.map(p => p[k]), FINE[k])]));
function unpack(o) { const c = Object.keys(FINE).map(k => [k, expand(o[k], FINE[k])]); return c[0][1].map((_, i) => Object.fromEntries(c.map(([k, v]) => [k, v[i]]))); }

/* Targets are kept whole, with long paths and long rows of numbers squeezed the same way. */
const point = p => p && typeof p === 'object' && typeof p.x === 'number' && typeof p.y === 'number' && Object.keys(p).length === 2;
function shrink(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? v : Math.round(v * 1e4) / 1e4;
  if (ArrayBuffer.isView(v)) v = Array.from(v);
  if (Array.isArray(v)) {
    if (v.length > 12 && v.every(point)) return { xs: squeeze(v.map(p => p.x), 100), ys: squeeze(v.map(p => p.y), 100) };
    if (v.length > 12 && v.every(n => typeof n === 'number')) return { ns: squeeze(v, 1000) };
    return v.map(shrink);
  }
  return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k, q]) => typeof q !== 'function' && q !== undefined).map(([k, q]) => [k, shrink(q)])) : v;
}
function restore(v) {
  if (Array.isArray(v)) return v.map(restore); if (!v || typeof v !== 'object') return v;
  if (typeof v.xs === 'string') { const y = expand(v.ys, 100); return expand(v.xs, 100).map((x, i) => ({ x, y: y[i] })); }
  if (typeof v.ns === 'string') return expand(v.ns, 1000);
  return Object.fromEntries(Object.entries(v).map(([k, q]) => [k, restore(q)]));
}

/* What the grader gets for each sample: where the stylus was, and the mark it made. */
function sample(p, type) {
  const k = Pencil.contact(p.tilt, p.pressure), off = Math.max(0, k.a - k.b), lx = Math.cos(p.az), ly = Math.sin(p.az);
  return { x: p.x, y: p.y, t: p.t, ink: type === 'pen' ? Pencil.ink(p.pressure, p.tilt) : 1, a: k.a, b: k.b, lx, ly, mx: p.x + off * lx, my: p.y + off * ly };
}

/* ---- keeping ----------------------------------------------------------------------------------- */
let opening = null;
const open = () => opening || (opening = new Promise((yes, no) => {
  const r = indexedDB.open('perfect-pencil-records', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('tries', { keyPath: 'id', autoIncrement: true }); r.result.createObjectStore('ink', { keyPath: 'id' }); };
  r.onsuccess = () => yes(r.result); r.onerror = () => { opening = null; no(r.error); };
}));
const run = async (how, act) => { const db = await open(); return new Promise((yes, no) => { const t = db.transaction(['tries', 'ink'], how); let out; t.oncomplete = () => yes(out && 'result' in out ? out.result : out); t.onerror = t.onabort = () => no(t.error); out = act(t.objectStore('tries'), t.objectStore('ink')); }); };
const add = (line, target, strokes) => run('readwrite', (tries, ink) => { // both or neither
  const r = tries.add(line), rest = { target: target && shrink(target), strokes: strokes.map(s => ({ type: s.type, rub: s.rub ? 1 : undefined, ...pack(s.points) })) };
  r.onsuccess = () => ink.add({ id: r.result, ...rest }); return r;
});
const tries = () => run('readonly', t => t.getAll());
const count = () => run('readonly', t => t.count());
const clear = () => run('readwrite', (t, ink) => { t.clear(); ink.clear(); });
async function file(about) { // everything, one try to a line; read a few hundred at a time to spare memory
  const parts = [JSON.stringify({ app: 'perfect-pencil', format: 1, ...about }).slice(0, -1) + ',"tries":[\n']; let from = 0, first = true;
  for (;;) {
    const range = IDBKeyRange.lowerBound(from, true), [lines, inks] = await run('readonly', (t, ink) => { const out = []; t.getAll(range, 300).onsuccess = e => { out[0] = e.target.result; }; ink.getAll(range, 300).onsuccess = e => { out[1] = e.target.result; }; return out; });
    if (!lines.length) break; const by = new Map(inks.map(q => [q.id, q]));
    parts.push(lines.map(l => (first ? (first = false, '') : ',\n') + JSON.stringify({ ...l, ...by.get(l.id) })).join('')); from = lines[lines.length - 1].id;
  }
  return new Blob([...parts, '\n]}\n'], { type: 'application/json' });
}

/* ---- comparing the games -------------------------------------------------------------------------- */
const middle = v => { if (!v.length) return null; const s = v.slice().sort((a, b) => a - b), n = s.length; return (s[(n - 1) >> 1] + s[n >> 1]) / 2; };
function sum(all, kinds) {
  return kinds.map(kind => {
    const mine = all.filter(q => q.kind === kind), t = mine.filter(q => !q.reject), scores = t.map(q => q.score), bins = Array(10).fill(0); for (const v of scores) bins[Math.min(9, Math.floor(v / 10))]++;
    // tries it took to clear a level: only levels played from the start, without skipping or resetting
    const climbs = []; let n = null, at = null; for (const q of t) { if (at !== null && q.level !== at) n = null; if (q.fresh) n = 0; if (n !== null) n++; at = q.level; if (q.up) { if (n !== null) climbs.push(n); n = 0; at = q.level + 1; } }
    return { kind, tries: t.length, rejected: mine.length - t.length, first: middle(t.filter(q => q.go === 1).map(q => q.score)), typical: middle(scores), pass: t.length ? scores.filter(v => v >= 90).length / t.length : null, bins, climb: climbs.length ? climbs.reduce((a, b) => a + b) / climbs.length : null, climbs: climbs.length };
  });
}

root.Records = { add, tries, count, clear, file, sum, sample, pack, unpack, shrink, restore };
})(typeof window === 'undefined' ? globalThis : window);
