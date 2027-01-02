/* Copying a shape from one frame into another.
 *
 * SHAPE      Your drawing is first moved and scaled, without turning it, to where it fits the
 *            original best. What still does not match then is the shape: angles, proportions, corners.
 * PLACEMENT  is that move and that scaling: how far off it sat in the frame, and how much too big
 *            or too small it was.
 */
(function (root) {
'use strict';

const COPY = {
  SHAPE: 0.05,   // distance off, as a share of the shape's own size, that scores 37
  SHIFT: 0.05,   // distance out of place, as a share of the frame's diagonal, that scores 37
  SIZE: 0.16,    // 0.16 is 17% too big or 15% too small, which scores 37
  SHARE: 0.6,    // the shape's share of the total
  SLACK: [0, 1.6, 1.4, 1.2, 1.1], // by level: how much more is forgiven, 1 from level 5
};
const SCALES = [[1], [1], [1], [1], [1, 0.8], [0.75, 1.25], [0.75, 1.3], [0.7, 1.4], [0.65, 1.45], [0.6, 1.5], [0.5, 1.6]]; // by level
// How much of the frame the shape fills, by level: tight frames give edges to measure from, loose ones leave it to the eye.
const FILL = [[], [0.82, 0.88], [0.77, 0.85], [0.71, 0.81], [0.64, 0.78], [0.55, 0.75], [0.45, 0.72]];
const SUIT = [0, 60, 60, 40, 12, 4, 1]; // ...and out of how many the shape is picked that suits the frame best
const rand = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.random() * a.length | 0];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/* ---- the shape ------------------------------------------------------------------ */
function outline(n) { // corners around a middle, none too sharp and no side too short
  for (let tries = 0; tries < 500; tries++) {
    const start = rand(0, 6.28), pts = Array.from({ length: n }, (_, i) => { const a = start + (i + rand(-0.32, 0.32)) / n * 2 * Math.PI, r = rand(0.5, 1); return { x: r * Math.cos(a), y: r * Math.sin(a) }; });
    const k = rand(0.62, 1), t = rand(0, 3.14), c = Math.cos(t), s = Math.sin(t); // drawn out one way
    const q = pts.map(p => { const u = p.x * c + p.y * s, v = (p.y * c - p.x * s) * k; return { x: u * c - v * s, y: u * s + v * c }; });
    if (q.every((p, i) => { const a = q[(i + n - 1) % n], b = q[(i + 1) % n], A = Math.atan2(a.y - p.y, a.x - p.x) - Math.atan2(b.y - p.y, b.x - p.x), w = Math.acos(Math.cos(A)); return dist(p, b) > 0.42 && w > 0.6 && w < 2.85; })) return q;
  }
  return Array.from({ length: n }, (_, i) => ({ x: Math.cos(i / n * 6.283), y: 0.8 * Math.sin(i / n * 6.283) }));
}
const round = q => q.flatMap((p, i) => { // a smooth closed curve through the same points
  const n = q.length, a = q[(i + n - 1) % n], b = q[(i + 1) % n], c = q[(i + 2) % n], f = (k, t) => 0.5 * (2 * p[k] + (b[k] - a[k]) * t + (2 * a[k] - 5 * p[k] + 4 * b[k] - c[k]) * t * t + (3 * p[k] - a[k] - 3 * b[k] + c[k]) * t * t * t);
  return Array.from({ length: 16 }, (_, j) => ({ x: f('x', j / 16), y: f('y', j / 16) }));
});

// How far from any oval: spread to a circle by its own width and height, how much does its radius still vary?
function character(l) {
  const n = l.length, mx = l.reduce((z, p) => z + p.x, 0) / n, my = l.reduce((z, p) => z + p.y, 0) / n; let xx = 0, xy = 0, yy = 0; for (const p of l) { xx += (p.x - mx) ** 2 / n; yy += (p.y - my) ** 2 / n; xy += (p.x - mx) * (p.y - my) / n; }
  const D = xx * yy - xy * xy, R = l.map(p => { const x = p.x - mx, y = p.y - my; return Math.sqrt((yy * x * x - 2 * xy * x * y + xx * y * y) / D); }), m = R.reduce((a, b) => a + b, 0) / n;
  return Math.sqrt(R.reduce((z, v) => z + (v - m) ** 2, 0) / n) / m;
}

function figure(level, want) {
  const n = Math.min(9, (want[0] === 1 ? 4 : 3) + Math.ceil(level / 2) + (want[0] === 2 ? 0 : Math.random() < 0.5 ? 1 : 0)); let q = outline(n); for (let i = 0; want[0] === 1 && i < 60 && character(round(q)) < 0.12; i++) q = outline(n);
  const lines = [[...(want[0] === 1 ? round(q) : q)]]; lines[0].push(lines[0][0]);
  if (want[0] === 2) { // from one corner to another by way of the inside
    const i = Math.random() * n | 0, j = (i + (n < 4 ? 1 : 2 + (Math.random() * (n - 3) | 0))) % n, m = { x: rand(-0.16, 0.16), y: rand(-0.16, 0.16) };
    lines.push([q[i], m, n < 4 ? { x: (q[j].x + q[(j + 1) % n].x) / 2, y: (q[j].y + q[(j + 1) % n].y) / 2 } : q[j]]);
  }
  return lines;
}

/* want: [0 straight sides, 1 curved, 2 divided in two; 3 tall frame, 4 square, 5 wide] */
function make(level, want, box) {
  const scale = pick(SCALES[level]), short = want[1] === 4 ? 1 : rand(0.64, 0.76), uw = want[1] === 3 ? short : 1, uh = want[1] === 5 ? short : 1, gap = 60;
  const long = Math.min((345 + 21 * level) * (want[1] === 4 ? 0.86 : 1), (box.w - gap - 10) / (1 + scale) / uw, box.h / Math.max(1, scale) / uh), w = uw * long, h = uh * long, step = Math.min(6, level); // both frames fit the page
  const ends = l => { const all = l.flat(), x = all.map(p => p.x), y = all.map(p => p.y); return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)]; };
  let lines, misfit = 1e9; for (let i = 0; i < SUIT[step]; i++) { const l = figure(level, want), [a, b, c, d] = ends(l), off = Math.abs(Math.log((b - a) / (d - c) * h / w)); if (off < misfit) { misfit = off; lines = l; } }
  const [lx, hx, ly, hy] = ends(lines);
  const k = Math.min(w * rand(...FILL[step]) / (hx - lx), h * rand(...FILL[step]) / (hy - ly)), sw = (hx - lx) * k, sh = (hy - ly) * k;
  // anywhere but dead center, as far as there is room, and never touching the frame
  const edge = [0, 0.045, 0.05, 0.06][level] || 0.07, rx = 1 - 2 * edge - sw / w, ry = 1 - 2 * edge - sh / h, least = Math.min(0.05, 0.3 * Math.hypot(rx, ry));
  let ox, oy, tries = 0; do { ox = (edge + rx * Math.random()) * w; oy = (edge + ry * Math.random()) * h; } while (tries++ < 50 && Math.hypot((ox + sw / 2) / w - 0.5, (oy + sh / 2) / h - 0.5) < least);
  const W = w * (1 + scale) + gap, x = box.x + (box.w - W) / 2, y = f => box.y + (box.h - h * f) / 2;
  const from = { x, y: y(1), w, h }, to = { x: x + w + gap, y: y(scale), w: w * scale, h: h * scale }, put = (r, f) => lines.map(l => l.map(p => ({ x: r.x + (ox + (p.x - lx) * k) * f, y: r.y + (oy + (p.y - ly) * k) * f })));
  return { from, to, scale, slack: COPY.SLACK[level] || 1, lines: put(from, 1), goal: put(to, scale) };
}

/* ---- grading ------------------------------------------------------------------------ */
const linked = l => { l.forEach((q, i) => { q.last = l[i - 1]; q.next = l[i + 1]; }); return l; };
function nearest(p, set) { // the closest place on the lines through these points
  let b = 1e18, m = null; for (const q of set) { const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2; if (d < b) { b = d; m = q; } }
  let at = { x: m.x, y: m.y, o: m }; for (const n of [m.last, m.next]) if (n) {
    const u = n.x - m.x, v = n.y - m.y, f = Math.max(0, Math.min(1, ((p.x - m.x) * u + (p.y - m.y) * v) / (u * u + v * v || 1))), q = { x: m.x + f * u, y: m.y + f * v, o: m }, d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2; if (d < b) { b = d; at = q; }
  }
  return { q: at, d: Math.sqrt(b) };
}
const middle = a => { const W = a.reduce((s, q) => s + q.w, 0) || 1; return { x: a.reduce((s, q) => s + q.x * q.w, 0) / W, y: a.reduce((s, q) => s + q.y * q.w, 0) / W, W }; };
const span = a => { const f = (k, u) => { const v = a.map(q => q[k]).sort((p, q) => p - q); return v[Math.round(u * (v.length - 1))]; }; return { x0: f('x', 0.01), x1: f('x', 0.99), y0: f('y', 0.01), y1: f('y', 0.99) }; };

/* Bring the ink as close to the goal as it goes, matching each to the other, by moving and scaling it and,
   if asked, also by a turn or by scaling its width and height apart. */
function fit(ink, goal, from, how) {
  let m = from, pairs; const by = (q, m) => ({ x: m.a * q.x + m.b * q.y + m.x, y: m.c * q.x + m.d * q.y + m.y });
  const match = () => { const f = carried(ink, m, by), W = ink.reduce((z, q) => z + q.w, 0) || 1;
    return { a: f.map(q => { const h = nearest(q, goal); return { p: q.o, q: h.q, d: h.d, w: q.o.w / W }; }), b: goal.map(q => { const h = nearest(q, f); return { p: back(h.q, m), q, d: h.d, w: 1 / goal.length }; }) }; };
  for (let i = 0; i < 40; i++) {
    pairs = match(); const all = [...pairs.a, ...pairs.b], P = middle(all.map(h => ({ ...h.p, w: h.w }))), Q = middle(all.map(h => ({ ...h.q, w: h.w }))), S = { xx: 0, xu: 0, yy: 0, yv: 0, xv: 0, yu: 0 };
    for (const h of all) { const x = h.p.x - P.x, y = h.p.y - P.y, u = h.q.x - Q.x, v = h.q.y - Q.y; S.xx += h.w * x * x; S.xu += h.w * x * u; S.yy += h.w * y * y; S.yv += h.w * y * v; S.xv += h.w * x * v; S.yu += h.w * y * u; }
    const lim = v => Math.max(0.3, Math.min(3, v)), one = lim((S.xu + S.yv) / (S.xx + S.yy || 1)), sin = (S.xv - S.yu) / (S.xx + S.yy || 1);
    const n = how === 'turn' ? { a: one, b: -sin, c: sin, d: one } : how === 'stretch' ? { a: lim(S.xu / S.xx), b: 0, c: 0, d: lim(S.yv / S.yy) } : { a: one, b: 0, c: 0, d: one };
    n.x = Q.x - n.a * P.x - n.b * P.y; n.y = Q.y - n.c * P.x - n.d * P.y; const still = Math.abs(n.a - m.a) + Math.abs(n.c - m.c) + Math.abs(n.d - m.d) < 2e-4; m = n; if (still && i > 4) break;
  }
  pairs = match(); const rms = a => Math.sqrt(a.reduce((z, h) => z + h.w * h.d * h.d, 0) / (a.reduce((z, h) => z + h.w, 0) || 1));
  return { m, pairs, off: Math.max(rms(pairs.a), rms(pairs.b)) };
}
const carried = (ink, m, by) => { const f = ink.map(q => ({ ...by(q, m), o: q })); f.forEach((q, i) => { if (i && ink[i - 1].piece === ink[i].piece) { q.last = f[i - 1]; f[i - 1].next = q; } }); return f; };
const back = (q, m) => { const D = m.a * m.d - m.b * m.c, x = q.x - m.x, y = q.y - m.y; return { x: (m.d * x - m.b * y) / D, y: (m.a * y - m.c * x) / D }; };

function measure(ink, goal, size) {
  const g = span(goal), u = span(ink), k = size / Math.max(1, Math.hypot(u.x1 - u.x0, u.y1 - u.y0)), first = { a: k, b: 0, c: 0, d: k, x: (g.x0 + g.x1) / 2 - k * (u.x0 + u.x1) / 2, y: (g.y0 + g.y1) / 2 - k * (u.y0 + u.y1) / 2 };
  const best = fit(ink, goal, first), s = best.m.a, c = middle(goal);
  return { best, off: best.off, shift: { x: (c.x - best.m.x) / s - c.x, y: (c.y - best.m.y) / s - c.y }, big: 1 / s }; // shift: how far from its place its middle was drawn; big: how much too big
}

function grade(strokes, t, dark) {
  const C = COPY, F = Sketch.CUBES.FIRM, none = { reject: 'Copy the shape into the empty frame, then press Done.' }, seen = Sketch.seen(strokes, dark); if (!seen) return none;
  const goal = t.goal.flatMap(l => linked(Grade.evenly(l, Math.max(8, Math.round(Grade.lengthOf(l) / 5))).map(q => ({ x: q.x, y: q.y, w: 1 })))), g = span(goal), size = Math.hypot(g.x1 - g.x0, g.y1 - g.y0), frame = Math.hypot(t.to.w, t.to.h);
  const near = q => q.x > t.to.x - 0.3 * t.to.w && q.x < t.to.x + 1.3 * t.to.w && q.y > t.to.y - 0.3 * t.to.h && q.y < t.to.y + 1.3 * t.to.h;
  // light construction is left out altogether: only firm strokes are the copy, and the light parts of them count less
  const ink = seen.flatMap((p, i) => p.tone < F ? [] : p.pts.filter(q => q.own > F && near(q)).map(q => ({ x: q.x, y: q.y, w: q.w, piece: i })));
  if (ink.length * 4 < 0.25 * goal.length * 5) return none;
  const { best, off: raw, shift, big } = measure(ink, goal, size), off = raw / size;
  const shape = 100 * Math.exp(-((off / C.SHAPE / t.slack) ** 1.25)), place = 100 * Math.exp(-((Math.hypot(Math.hypot(shift.x, shift.y) / frame / C.SHIFT, Math.log(big) / C.SIZE) / t.slack) ** 1.25));
  const score = Math.round(shape ** C.SHARE * place ** (1 - C.SHARE)), a = -C.SHARE * Math.log(Math.max(0.5, shape) / 100), b = -(1 - C.SHARE) * Math.log(Math.max(0.5, place) / 100), all = a + b || 1;
  return { sheet: true, score, accuracy: shape, flow: place, labels: ['Shape', 'Placement'], off, shift, big, cost: { lost: { accuracy: (100 - score) * a / all, flow: (100 - score) * b / all, thickness: 0 } },
    note: aboutShape(best, ink, size, off, goal), flowNote: aboutPlace(shift, big, frame), hairs: ink.map(q => ({ x: q.x, y: q.y, w: q.w, to: nearest(q, goal).q })) };
}

const px = v => `${v < 10 ? v.toFixed(1) : Math.round(v)} px`;
function aboutPlace(m, big, frame) {
  const parts = [], e = Math.max(2, 0.007 * frame); if (Math.abs(big - 1) > 0.025) parts.push(`${Math.round(Math.abs(big - 1) * 100)}% too ${big > 1 ? 'big' : 'small'}`);
  if (Math.abs(m.x) > e) parts.push(`${px(Math.abs(m.x))} too far ${m.x > 0 ? 'right' : 'left'}`); if (Math.abs(m.y) > e) parts.push(`${px(Math.abs(m.y))} too ${m.y > 0 ? 'low' : 'high'}`);
  return parts.length ? `Placed ${parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0]}.` : 'Well placed.';
}
function aboutShape(best, ink, size, off, goal, straight) { // straight: a single line, which has no width and height to compare
  const { a, b } = best.pairs;
  const g = span(goal), cx = (g.x0 + g.x1) / 2, cy = (g.y0 + g.y1) / 2, side = q => { const v = (q.y - cy) / (g.y1 - g.y0), h = (q.x - cx) / (g.x1 - g.x0); return [Math.abs(v) > 0.17 ? (v < 0 ? 'top' : 'bottom') : '', Math.abs(h) > 0.17 ? (h < 0 ? 'left' : 'right') : ''].filter(Boolean).join(' ') || 'middle'; };
  if (off < 0.006) return 'The shape is right.';
  const gap = b.filter(h => h.d > 0.12 * size); if (gap.length > 0.08 * b.length) return `Part of it is missing or far off, at the ${side(middle(gap.map(h => ({ ...h.q, w: 1 }))))}.`;
  // would turning it, or making it wider, explain most of what is left?
  const turned = fit(ink, goal, best.m, 'turn'), fitted = straight ? { off: 1e9, m: best.m } : fit(ink, goal, best.m, 'stretch'), turn = -Math.atan2(turned.m.c, turned.m.a) * 180 / Math.PI, wide = fitted.m.d / fitted.m.a;
  if (Math.min(turned.off, fitted.off) < 0.6 * best.off) return turned.off < fitted.off ? `Turned about ${Math.round(Math.abs(turn)) || 1}\u00b0 ${turn > 0 ? 'clockwise' : 'counterclockwise'}.` : `Too ${wide > 1 ? 'wide for its height' : 'tall for its width'}, by about ${Math.round((Math.max(wide, 1 / wide) - 1) * 100)}%.`;
  const worst = [...b, ...a.filter(h => h.w * a.length > 0.3)].reduce((m, h) => h.d > m.d ? h : m);
  return `Furthest off at the ${side(worst.q)}, by ${px(worst.d)}.`;
}

/* ---- on the page ------------------------------------------------------------------------ */
const trace = (g, lines) => { for (const l of lines) { g.beginPath(); l.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p.x, p.y)); g.stroke(); } };
function draw(g, t, r, color, red) {
  g.save(); g.strokeStyle = color; g.lineJoin = 'round'; g.lineWidth = 2;
  for (const f of [t.from, t.to]) g.strokeRect(f.x, f.y, f.w, f.h);
  g.lineWidth = 2.5; trace(g, t.lines);
  if (r) { g.lineWidth = 1.5; g.globalAlpha = 0.85; trace(g, t.goal); g.strokeStyle = red; g.lineWidth = 1; r.hairs.forEach((q, i) => { if (i % 2) return; g.globalAlpha = 0.55 * q.w; g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(q.to.x, q.to.y); g.stroke(); }); }
  g.restore();
}

root.Copy = { COPY, make, grade, draw, linked, nearest, span, measure, aboutShape, px };
})(typeof window === 'undefined' ? globalThis : window);
