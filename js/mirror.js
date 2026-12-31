/* Mirroring: shapes on one side of a line of symmetry, to be drawn again on the other.
 *
 * Every shape is judged by itself, looking along the line of symmetry, however it leans:
 * SHAPE      once moved and scaled to where it fits best, how far off it still is: angles, proportions.
 * PLACEMENT  that move and that scaling: too near the line or too far, too high or low, too big or small.
 */
(function (root) {
'use strict';

const MIRROR = {
  SHAPE: 0.05,   // distance off, as a share of the shape's own size, that scores 37
  SHIFT: 0.055,  // distance out of place, as a share of the length of the line of symmetry, that scores 37
  SIZE: 0.16,    // 0.16 is 17% too big or 15% too small, which scores 37
  SHARE: 0.5,    // the shape's share of the total
  SMALL: 0.35,   // shapes smaller than this share of the line are judged as if they were this size
  SLACK: [0, 1.6, 1.4, 1.2, 1.1], // by level: how much more is forgiven, 1 from level 5
};
const rand = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.random() * a.length | 0];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---- the shapes: x is the distance from the line, y runs down along it from 0 to 1 --------- */
function outline(level, wide) { // half of a vase, a leaf, a head
  for (let tries = 0; ; tries++) {
    const n = 2 + (level >> 1), low = wide ? 0.27 : 0.12, p = [{ x: 0, y: 0 }]; for (let i = 0; i < n; i++) p.push({ x: rand(low, 0.45), y: (i + 0.5 + rand(-0.28, 0.28)) / n }); p.push({ x: 0, y: 1 });
    const style = pick(['straight', 'curved', 'curved', 'mixed']), at = i => i < 0 ? { x: -p[1].x, y: p[1].y } : i > n + 1 ? { x: -p[n].x, y: p[n].y } : p[i], out = []; // across the line it goes on as its own mirror image, so a curve crosses it squarely
    for (let i = 0; i <= n; i++) {
      const [a, b, c, d] = [at(i - 1), p[i], p[i + 1], at(i + 2)], f = (k, t) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
      if (style === 'straight' || style === 'mixed' && Math.random() < 0.45) out.push(b); else for (let j = 0; j < 16; j++) out.push({ x: f('x', j / 16), y: f('y', j / 16) });
    }
    out.push(p[n + 1]);
    if (tries > 200 || out.slice(2, -2).every(q => q.x > 0.02 && q.x < 0.5 && q.y > 0 && q.y < 1)) return { name: 'outline', line: out };
  }
}
const arc = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const KINDS = {
  circle: r => arc(48, t => ({ x: r * Math.cos(6.2832 * t), y: r * Math.sin(6.2832 * t) })),
  oval: r => { const k = rand(0.45, 0.7), a = rand(0, 3.14); return arc(48, t => { const x = r * Math.cos(6.2832 * t), y = k * r * Math.sin(6.2832 * t); return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }; }); },
  line: r => { const a = rand(0, 3.14); return [{ x: r * Math.cos(a), y: r * Math.sin(a) }, { x: -r * Math.cos(a), y: -r * Math.sin(a) }]; },
  curve: r => { const a = rand(0, 6.28), h = r * rand(0.55, 1), k = rand(-0.5, 0.5) * r; return arc(24, t => { const x = r * (2 * t - 1) + k * 4 * t * (1 - t), y = h * (4 * t * (1 - t) - 0.5); return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }; }); },
  corner: r => { const a = rand(0, 6.28), w = rand(1, 2.3), s = rand(0.6, 1); return [{ x: r * Math.cos(a), y: r * Math.sin(a) }, { x: -0.35 * r * Math.cos(a + w / 2), y: -0.35 * r * Math.sin(a + w / 2) }, { x: s * r * Math.cos(a + w), y: s * r * Math.sin(a + w) }]; },
};
function scatter(level, count, around) { // shapes clear of the line, of each other and of the outline around them
  const kinds = level < 3 ? ['circle', 'line', 'curve'] : shuffle(['circle', 'line', 'curve', 'oval', 'corner']), names = shuffle(kinds).slice(0, count), done = [];
  const inside = p => { let c = false; const l = around.line; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i].y > p.y) !== (l[j].y > p.y) && p.x < (l[j].x - l[i].x) * (p.y - l[i].y) / (l[j].y - l[i].y) + l[i].x) c = !c; return c; };
  const edge = around && Grade.evenly(around.line, 120);
  for (const name of names) for (let i = 0; i < 400; i++) {
    const r = around ? rand(0.05, 0.095) : rand(0.09, count > 3 ? 0.13 : 0.17), c = { x: rand(r + 0.035, 0.49 - r), y: rand(r, 1 - r) };
    if (done.some(o => dist(o.c, c) < o.r + r + 0.02)) continue;
    const line = KINDS[name](r).map(p => ({ x: p.x + c.x, y: p.y + c.y })); if (around && !line.every(p => inside(p) && edge.every(q => dist(p, q) > 0.03))) continue;
    done.push({ name, line, c, r }); break;
  }
  return done;
}

/* want: [0 half an outline, 1 separate shapes, 2 both; 3 upright, 4 leaning left, 5 leaning right] */
function make(level, want, box) {
  let parts; for (let i = 0; i < 30; i++) {
    const count = want[0] === 2 ? 1 + Math.ceil(level / 3) - (level < 2 ? 1 : 0) : 2 + Math.ceil((level - 1) / 3), half = want[0] !== 1 && outline(level, want[0] === 2), n = Math.min(5, Math.max(1, count));
    parts = [...(half ? [half] : []), ...(want[0] ? scatter(level, n, half) : [])]; if (parts.length === n * (want[0] ? 1 : 0) + (half ? 1 : 0)) break;
  }
  const tilt = want[1] === 3 ? 0 : (want[1] === 4 ? -1 : 1) * rand(0.6, 1) * (6 + 3.4 * level) * Math.PI / 180, side = Math.random() < 0.5 ? -1 : 1, c = Math.cos(tilt), s = Math.sin(tilt);
  const turn = (x, y) => ({ x: x * c - y * s, y: x * s + y * c }), all = [turn(0, -0.04), turn(0, 1.04), ...parts.flatMap(p => p.line.flatMap(q => [turn(q.x, q.y), turn(-q.x, q.y)]))];
  const lx = Math.min(...all.map(p => p.x)), hx = Math.max(...all.map(p => p.x)), ly = Math.min(...all.map(p => p.y)), hy = Math.max(...all.map(p => p.y));
  const long = Math.min(500 + 15 * level, box.w / (hx - lx), box.h / (hy - ly)), O = { x: box.x + box.w / 2 - long * (lx + hx) / 2, y: box.y + box.h / 2 - long * (ly + hy) / 2 };
  const put = (x, y) => { const p = turn(x * long, y * long); return { x: p.x + O.x, y: p.y + O.y }; };
  return { long, side, c, s, O, slack: MIRROR.SLACK[level] || 1, axis: [put(0, -0.04), put(0, 1.04)], corners: [put(-0.5, 0), put(0.5, 0), put(0.5, 1), put(-0.5, 1)],
    parts: parts.map(p => ({ name: p.name, given: p.line.map(q => put(side * q.x, q.y)), goal: p.line.map(q => put(-side * q.x, q.y)) })) };
}

/* ---- grading ---------------------------------------------------------------------------------- */
function grade(strokes, t, dark) {
  const C = MIRROR, F = Sketch.CUBES.FIRM, none = { reject: 'Draw the mirror image across the line, then press Done.' };
  const seen = Sketch.seen(strokes.map((s, stroke) => s.map(q => ({ ...q, stroke }))), dark); if (!seen) return none;
  // seen with the line of symmetry upright, running down from 0, 0
  const upright = p => ({ x: (p.x - t.O.x) * t.c + (p.y - t.O.y) * t.s, y: (p.y - t.O.y) * t.c - (p.x - t.O.x) * t.s }), page = p => ({ x: p.x * t.c - p.y * t.s + t.O.x, y: p.x * t.s + p.y * t.c + t.O.y });
  const goals = t.parts.map(p => { const l = p.goal.map(upright); return Copy.linked(Grade.evenly(l, Math.max(8, Math.round(Grade.lengthOf(l) / 4))).map(q => ({ x: q.x, y: q.y, w: 1 }))); });
  const firm = new Map(); seen.forEach((p, i) => { // by stroke; light construction is left out, and so is going over the given side or the line itself
    if (p.tone < F) return; const pts = p.pts.filter(q => q.own > F).map(q => ({ ...upright(q), w: q.w, piece: i })).filter(q => -t.side * q.x > -0.03 * t.long); if (!pts.length) return;
    const k = p.raw[0].stroke; firm.set(k, [...(firm.get(k) || []), ...pts]);
  });
  const mine = goals.map(() => []); let hairs = [], total = 0;
  for (const pts of firm.values()) {
    if (pts.every(q => Math.abs(q.x) < 7)) continue; total += pts.length;
    const far = goals.map(g => pts.reduce((z, q) => z + Copy.nearest(q, g).d, 0) / pts.length), k = far.indexOf(Math.min(...far)); mine[k].push(...pts);
    hairs.push(...pts.map(q => ({ ...page(q), w: q.w, to: page(Copy.nearest(q, goals[k]).q) })));
  }
  if (total < 6) return none;
  const list = t.parts.map((p, i) => {
    const goal = goals[i], g = Copy.span(goal), size = Math.hypot(g.x1 - g.x0, g.y1 - g.y0), w = Math.sqrt(size), ink = mine[i]; if (ink.length < 4) return { p, w, missing: true, shape: 0, place: 0 };
    const as = Math.max(size, C.SMALL * t.long), m = Copy.measure(ink, goal, size), off = m.off / as;
    return { p, w, m, ink, goal, size, off, as, shape: 100 * Math.exp(-((off / C.SHAPE / t.slack) ** 1.25)),
      place: 100 * Math.exp(-((Math.hypot(Math.hypot(m.shift.x, m.shift.y) / t.long / C.SHIFT, Math.log(m.big) * size / as / C.SIZE) / t.slack) ** 1.25)) };
  });
  const W = list.reduce((z, e) => z + e.w, 0), mean = k => list.reduce((z, e) => z + e.w * e[k], 0) / W, shape = mean('shape'), place = mean('place');
  const score = Math.round(shape ** C.SHARE * place ** (1 - C.SHARE)), a = -C.SHARE * Math.log(Math.max(0.5, shape) / 100), b = -(1 - C.SHARE) * Math.log(Math.max(0.5, place) / 100), all = a + b || 1;
  return { sheet: true, score, accuracy: shape, flow: place, labels: ['Shape', 'Placement'], list, hairs, cost: { lost: { accuracy: (100 - score) * a / all, flow: (100 - score) * b / all, thickness: 0 } }, note: aboutShape(list), flowNote: aboutPlace(list, t) };
}
const worst = (list, k) => list.reduce((m, e) => e.w * (100 - e[k]) > m.w * (100 - m[k]) ? e : m);
function aboutShape(list) {
  const gone = list.filter(e => e.missing).map(e => e.p.name); if (gone.length) return `The ${gone.join(' and the ')} ${gone.length > 1 ? 'are' : 'is'} missing.`;
  const e = worst(list, 'shape'); if (list.every(q => q.off < 0.006)) return list.length > 1 ? 'Every shape is right.' : 'The shape is right.';
  const say = Copy.aboutShape(e.m.best, e.ink, e.size, Math.max(e.off, 0.006), e.goal, e.p.name === 'line'); return list.length > 1 ? `The ${e.p.name}: ${say[0].toLowerCase()}${say.slice(1)}` : say;
}
function aboutPlace(list, t) {
  const there = list.filter(e => !e.missing), e = worst(there.length ? there : list, 'place'); if (e.missing) return '';
  const { shift, big } = e.m, line = e.p.name === 'line', out = -t.side * shift.x, least = Math.max(2, 0.007 * t.long), parts = [];
  if (Math.abs(out) > least) parts.push(`${Copy.px(Math.abs(out))} too ${out > 0 ? 'far from' : 'close to'} the line of symmetry`);
  if (Math.abs(shift.y) > least) parts.push(`${Copy.px(Math.abs(shift.y))} too ${shift.y > 0 ? 'low' : 'high'}`);
  if (Math.abs(big - 1) > 0.025 && Math.abs(big - 1) * e.size > least) parts.push(`${Math.round(Math.abs(big - 1) * 100)}% too ${line ? (big > 1 ? 'long' : 'short') : big > 1 ? 'big' : 'small'}`);
  if (!parts.length) return 'Well placed.';
  return `The ${e.p.name} is ${parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0]}.`;
}

/* ---- on the page ------------------------------------------------------------------------------ */
function draw(g, t, r, color, red) {
  const trace = l => { g.beginPath(); l.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p.x, p.y)); g.stroke(); };
  g.save(); g.strokeStyle = color; g.lineJoin = g.lineCap = 'round'; g.lineWidth = 1.5; g.setLineDash([14, 6, 2, 6]); trace(t.axis); g.setLineDash([]);
  g.lineWidth = 2.5; for (const p of t.parts) trace(p.given);
  if (r) { g.lineWidth = 1.5; g.globalAlpha = 0.85; for (const p of t.parts) trace(p.goal); g.strokeStyle = red; g.lineWidth = 1; r.hairs.forEach((q, i) => { if (i % 2) return; g.globalAlpha = 0.55 * q.w; trace([q, q.to]); }); }
  g.restore();
}

root.Mirror = { MIRROR, make, grade, draw };
})(typeof window === 'undefined' ? globalThis : window);
