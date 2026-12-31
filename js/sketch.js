/* Drawings of many strokes, graded when you say they are done.
 *
 * CUBE     A true cube through a real camera pointed at the middle of the page, with some of
 *          its visible edges left out. Because the camera is known, even three edges that meet
 *          at the nearest corner leave only one cube they can belong to.
 *
 * GRADING  Each stroke is cut where it turns a corner, and each piece goes to the missing edge it
 *          fits best. How dark a piece is comes from the page itself, so what has been erased is
 *          gone, and faint construction lines cost next to nothing. Then every edge is judged
 *          like a line of its own: how far off, how much of it is there, and how it flowed.
 */
(function (root) {
'use strict';

/* ---- how harsh? ------------------------------------------------------------- */
const CUBES = {
  // room for error by level, times that of a single line as long as an edge: joining corners
  // you can see, then finding one, then the depth of the whole cube, then all but one corner
  SLACK: [0, 2, 1.9, 1.8, 2.8, 2.9, 3.1, 4, 3.8, 5, 4.7],
  FIRM: 0.3,      // a line this dark next to your darkest is meant to count; fainter is construction
  FLOW: 0.25,     // flow's share of the total
  FOLLOW: 0.2,    // how far past a corner a line may run on, as a share of the edge
  UNDONE: 0.8,    // what each edge you leave out leaves of the accuracy
  AGAIN: 0.9,     // what each further stroke on the same edge leaves of its flow
};

const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.random() * a.length | 0];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;

/* ---- the cube ------------------------------------------------------------------- */
/* Corners are numbered 0..7 by bits: x, y (down), z (away). Edges join corners one bit apart. */
const EDGES = [];
for (let v = 0; v < 8; v++) for (let k = 0; k < 3; k++) if (!(v >> k & 1)) EDGES.push({ a: v, b: v | 1 << k, k });

function look({ yaw, pitch, roll, D, F, at }) { // a view: the eight corners on the page, and which faces show
  const turn = ([x, y, z]) => {
    [x, z] = [x * Math.cos(yaw) + z * Math.sin(yaw), -x * Math.sin(yaw) + z * Math.cos(yaw)];
    [y, z] = [y * Math.cos(pitch) - z * Math.sin(pitch), y * Math.sin(pitch) + z * Math.cos(pitch)];
    return [x * Math.cos(roll) - y * Math.sin(roll), x * Math.sin(roll) + y * Math.cos(roll), z];
  };
  const mid = [at.x * D / F, at.y * D / F, D];
  const corners = Array.from({ length: 8 }, (_, v) => {
    const q = turn([v & 1 ? 1 : -1, v & 2 ? 1 : -1, v & 4 ? 1 : -1]).map((c, i) => c + mid[i]);
    return { x: F * q[0] / q[2], y: F * q[1] / q[2] };
  });
  const faces = [];
  for (let k = 0; k < 3; k++) for (const side of [0, 1]) {
    const n = turn([0, 1, 2].map(i => i === k ? side * 2 - 1 : 0)), c = n.map((v, i) => v + mid[i]);
    const facing = -(n[0] * c[0] + n[1] * c[1] + n[2] * c[2]) / Math.hypot(...c);
    if (facing > 0) faces.push({ k, side, facing });
  }
  return { corners, faces };
}

/* want: [0 seen from above, 1 from below; 2 left face wider, 3 even, 4 right face wider] */
function cube(level, want, box) {
  const page = Math.min(box.w, box.h), middle = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  let view, spare;
  for (let tries = 0; tries < 4000; tries++) {
    const D = rand(6.5, 10) - 0.2 * level;
    const v = { yaw: rand(0.35, 1.22), pitch: (want[0] ? -1 : 1) * rand(0.3, 0.7), roll: level > 5 ? rand(-0.2, 0.2) : 0, D, F: 1, at: { x: 0, y: 0 } };
    const c0 = look(v).corners, w = Math.max(...c0.map(p => p.x)) - Math.min(...c0.map(p => p.x)), h = Math.max(...c0.map(p => p.y)) - Math.min(...c0.map(p => p.y));
    v.F = page * rand(0.5, 0.64) / Math.max(w, h);
    v.at = { x: rand(-0.3, 0.3) * (box.w - w * v.F), y: rand(-0.3, 0.3) * (box.h - h * v.F) };
    const seen = look(v), { corners, faces } = seen;
    if (faces.length !== 3 || faces.some(f => f.facing < 0.2) || corners.some(p => Math.abs(p.x) > box.w / 2 || Math.abs(p.y) > box.h / 2)) continue;
    const shows = e => faces.some(f => (e.a >> f.k & 1) === f.side && (e.b >> f.k & 1) === f.side);
    if (EDGES.some(e => shows(e) && dist(corners[e.a], corners[e.b]) < 0.13 * page)) continue; // too short to judge
    // which side face is wider on the page
    const wide = faces.filter(f => f.k !== 1).map(f => { const xs = corners.filter((_, i) => (i >> f.k & 1) === f.side).map(p => p.x); return { w: Math.max(...xs) - Math.min(...xs), x: mean(xs) }; }).sort((a, b) => a.x - b.x);
    const left = wide[0].w / (wide[0].w + wide[1].w), lean = left > 0.58 ? 2 : left < 0.42 ? 4 : 3;
    spare = seen;
    if (lean === want[1] && (faces.find(f => f.k === 1).side === 0) === !want[0]) { view = seen; break; }
  }
  view = view || spare;
  const corners = view.corners.map(p => ({ x: p.x + middle.x, y: p.y + middle.y })), { faces } = view;
  const near = faces.reduce((v, f) => v | f.side << f.k, 0), A = k => near ^ 1 << k, B = k => near ^ 7 ^ 1 << k; // B(k) is across the face that A(k) is not on
  const shown = EDGES.map(e => faces.some(f => (e.a >> f.k & 1) === f.side && (e.b >> f.k & 1) === f.side));
  const outer = shown.map((s, i) => s ? i : -1).filter(i => i >= 0), touches = (i, v) => EDGES[i].a === v || EDGES[i].b === v;
  let missing;
  if (level < 4) do { // every corner keeps an edge, so all of them can be seen
    missing = outer.slice().sort(() => Math.random() - 0.5).slice(0, level + 1);
  } while ([near, A(0), A(1), A(2), B(0), B(1), B(2)].some(v => outer.every(i => !touches(i, v) || missing.includes(i))));
  else {
    const k = pick([0, 1, 2]), j = (k + pick([1, 2])) % 3;
    const gone = level === 4 ? [B(k)] : level === 5 ? [A(k)] : level === 6 ? [A(k), B(j)] : level < 9 ? [A(k), B((k + 1) % 3), B((k + 2) % 3)] : [B(0), B(1), B(2)];
    missing = outer.filter(i => gone.some(v => touches(i, v)));
    if (level === 7 || level === 8) missing = missing.filter(i => !touches(i, near)); // the edge going back is given
  }
  const given = outer.filter(i => !missing.includes(i));
  return { corners, near, given, missing, back: EDGES.map((_, i) => i).filter(i => !shown[i]),
    unknown: corners.map((_, v) => v).filter(v => missing.some(i => touches(i, v)) && !given.some(i => touches(i, v))) };
}

/* ---- reading the drawing ------------------------------------------------------------ */
const offLine = (p, a, b) => { // distance to a segment, and where on it
  const dx = b.x - a.x, dy = b.y - a.y, u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  const x = a.x + u * dx, y = a.y + u * dy; return { x, y, d: Math.hypot(p.x - x, p.y - y) };
};
const between = (a, b) => { const d = Math.abs(a - b) % Math.PI; return Math.min(d, Math.PI - d); }; // of two lines, whichever way they run
const lie = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);

/* Cut a stroke where it turns a corner. */
function pieces(raw) {
  const run = [0]; for (let i = 1; i < raw.length; i++) run.push(run[i - 1] + dist(raw[i], raw[i - 1]));
  const R = 16, cuts = [0]; let best = 0, at = -1;
  const bend = i => {
    let j = i, k = i; while (j > 0 && run[i] - run[j] < R) j--; while (k < raw.length - 1 && run[k] - run[i] < R) k++;
    if (run[i] - run[j] < R || run[k] - run[i] < R) return 0;
    const d = Math.abs(lie(raw[j], raw[i]) - lie(raw[i], raw[k])); return Math.min(d, 2 * Math.PI - d);
  };
  for (let i = 0; i < raw.length; i++) {
    const b = bend(i);
    if (b > 0.42 && b > best) { best = b; at = i; }
    else if (at >= 0 && (b < 0.25 || run[i] - run[at] > 2 * R)) { cuts.push(at); best = 0; at = -1; }
  }
  if (at >= 0) cuts.push(at);
  cuts.push(raw.length - 1);
  return cuts.slice(1).map((c, i) => raw.slice(cuts[i], c + 1)).filter((p, i) => run[cuts[i + 1]] - run[cuts[i]] > 14);
}

function fit(p) { // the straight line through a set of points, by how dark they are
  const W = p.reduce((s, q) => s + q.w, 0) || 1, x = p.reduce((s, q) => s + q.x * q.w, 0) / W, y = p.reduce((s, q) => s + q.y * q.w, 0) / W;
  let xx = 0, yy = 0, xy = 0; for (const q of p) { xx += q.w * (q.x - x) ** 2; yy += q.w * (q.y - y) ** 2; xy += q.w * (q.x - x) * (q.y - y); }
  return { x, y, turn: Math.atan2(2 * xy, xx - yy) / 2 };
}

const px = v => `${v < 10 ? v.toFixed(1) : Math.round(v)} px`;
const spot = (p, c) => { // where a corner is, in words
  const v = p.y - c.y, h = p.x - c.x, a = Math.abs(v) > 0.4 * Math.abs(h) ? (v < 0 ? 'top' : 'bottom') : '', b = Math.abs(h) > 0.4 * Math.abs(v) ? (h < 0 ? 'left' : 'right') : '';
  return [a, b].filter(Boolean).join(' ');
};

/* The strokes as they are on the page now, cut at corners: how dark each bit is, and how much it counts. */
function seen(strokes, dark) {
  let all = strokes.map(raw => raw.map(q => ({ ...q, x: q.mx ?? q.x, y: q.my ?? q.y, sx: q.x, sy: q.y }))).flatMap(pieces);
  // A faint line looks dark where another crosses it: drop dark runs too short to be its own.
  const wide = (v, f) => v.map((_, i) => f(...v.slice(Math.max(0, i - 3), i + 4)));
  all = all.map(raw => {
    const n = Math.max(6, Math.round(Grade.lengthOf(raw) / 4)), even = Grade.evenly(raw.map(q => ({ ...q, w: q.ink ?? 1 })), n);
    const page = wide(wide(even.map(q => dark(q.x, q.y)), Math.min), Math.max), pts = even.map((q, i) => ({ x: q.x, y: q.y, dark: page[i], ink: q.w }));
    return { raw, pts, length: Grade.lengthOf(raw) };
  });
  const tones = all.flatMap(p => p.pts.map(q => q.dark)).sort((a, b) => a - b), top = tones[Math.floor(tones.length * 0.95)] || 0;
  if (top < 0.04) return null;
  const inks = all.flatMap(p => p.pts.filter(q => q.dark > 0.2 * top).map(q => q.ink)).sort((a, b) => a - b), hard = inks[Math.floor(inks.length * 0.95)] || 1;
  // tone: how dark the page is there. own: no darker than this stroke made it, so that construction
  // under a finished edge still counts as construction.
  for (const p of all) { for (const q of p.pts) { q.tone = Math.min(1, q.dark / top); q.own = Math.min(q.tone, q.ink / hard); q.w = q.own ** Grade.HARSH.SOFT; } p.tone = mean(p.pts.map(q => q.own)); }
  return all;
}

/* strokes: [raw], each a list of samples as the grader gets them. dark(x, y): how dark the page is there now. */
function grade(strokes, t, level, dark) {
  const H = Grade.HARSH, C = CUBES, P = i => [t.corners[EDGES[i].a], t.corners[EDGES[i].b]], long = i => dist(...P(i));
  const all = seen(strokes, dark); if (!all) return { reject: 'Draw the missing edges, then press Done.' };

  // give each piece to the edge it fits best; going over given or hidden edges is neither here nor there
  const typical = mean(t.missing.map(long)), edges = t.missing.map(i => ({ i, k: EDGES[i].k, P: P(i), length: long(i), pieces: [] }));
  for (const p of all) {
    const a = p.pts[0], b = p.pts[p.pts.length - 1], m = p.pts[p.pts.length >> 1], turn = lie(a, b);
    const cost = ([c, d]) => { const w = between(turn, lie(c, d)); return offLine(m, c, d).d + p.length * Math.sin(w) / 2 * (w > 0.6 ? 4 : 1); };
    const best = edges.reduce((x, e) => cost(e.P) < x.cost ? { e, cost: cost(e.P) } : x, { cost: typical * 0.6 });
    const over = [...t.given, ...t.back].some(i => { const [c, d] = P(i); return offLine(a, c, d).d < 12 && offLine(b, c, d).d < 12 && offLine(m, c, d).d < best.cost; });
    if (best.e && !over) best.e.pieces.push(p);
  }

  const tol = H.TOL * typical * C.SLACK[level], hairs = [];
  let flowed = 0, inked = 0, stops = 0, strokesUsed = 0, over = 0;
  for (const e of edges) {
    const pts = e.pieces.flatMap(p => p.pts).filter(q => q.tone > 0.1), firm = pts.filter(q => q.tone > C.FIRM);
    e.drawn = firm.length * 4 > e.length * 0.25;
    if (!e.drawn) { e.score = 0; continue; }
    let s = 0, n = 0;
    const [A, B] = e.P, ux = (B.x - A.x) / e.length, uy = (B.y - A.y) / e.length;
    for (const q of pts) {
      let h = offLine(q, A, B); const on = (q.x - A.x) * ux + (q.y - A.y) * uy, past = Math.max(-on, on - e.length);
      if (past > 0 && past < C.FOLLOW * e.length) { h = { x: A.x + ux * on, y: A.y + uy * on }; h.d = dist(q, h); q.w *= H.LOOSE; } // swinging on past a corner
      s += (h.d * q.w) ** 2; n += q.w ** 2; hairs.push({ x: q.x, y: q.y, hx: h.x, hy: h.y, d: h.d, w: q.w }); }
    const gaps = Array.from({ length: 31 }, (_, i) => { const u = i / 30, x = e.P[0].x + (e.P[1].x - e.P[0].x) * u, y = e.P[0].y + (e.P[1].y - e.P[0].y) * u; return Math.min(...firm.map(q => Math.hypot(q.x - x, q.y - y))); });
    e.error = Math.max(Math.sqrt(s / n), Math.sqrt(mean(gaps.map(g => g * g))));
    e.score = 100 * Math.exp(-((e.error / tol) ** 1.25));
    // flow: each firm stroke against its own straight line
    const strong = e.pieces.filter(p => p.tone > C.FIRM && p.length > 40);
    for (const p of strong) p.away = mean(p.pts.map(q => offLine(q, ...e.P).d));
    const near = Math.min(...strong.map(p => p.away)), main = strong.filter(p => p.away < 2 * near + 10);
    e.stray = strong.filter(p => !main.includes(p)).reduce((m, p) => Math.max(m, p.away), 0); // a wrong line left standing beside a better one
    e.line = fit(main.length ? main.flatMap(p => p.pts) : firm);
    strong.forEach((p, i) => {
      const a = p.raw[0], b = p.raw[p.raw.length - 1], L = dist(a, b);
      const g = Grade.grade(p.raw.map(q => ({ ...q, x: q.sx, y: q.sy })), { kind: 'line', path: [a, b], length: L, size: L });
      if (g.reject) return;
      flowed += g.flow * (i ? C.AGAIN : 1) * p.length; inked += p.length; stops += g.dips.filter(d => d.w > 0.3).length; strokesUsed++;
    });
    if (strong.length > 1) over++;
  }
  const accuracy = mean(edges.map(e => e.score)) * C.UNDONE ** edges.filter(e => !e.drawn).length, flow = inked ? flowed / inked : 100;
  const score = Math.round(accuracy ** (1 - C.FLOW) * flow ** C.FLOW);
  const lossA = -(1 - C.FLOW) * Math.log(Math.max(0.5, accuracy) / 100), lossF = -C.FLOW * Math.log(Math.max(0.5, flow) / 100), whole = lossA + lossF || 1;
  const lost = { accuracy: (100 - score) * lossA / whole, flow: (100 - score) * lossF / whole, thickness: 0 };
  const miss = edges.reduce((s, e) => s + 100 - e.score, 0) || 1;
  for (const e of edges) e.points = lost.accuracy * (100 - e.score) / miss;
  return { sheet: true, score, accuracy, flow, edges, hairs, cost: { lost }, worst: edges.reduce((a, b) => b.points > a.points ? b : a),
    note: explain(t, edges), flowNote: stops ? `${stops} hesitation${stops > 1 ? 's' : ''} in ${strokesUsed} stroke${strokesUsed > 1 ? 's' : ''}.` : over ? `${over} edge${over > 1 ? 's' : ''} took more than one firm stroke.` : strokesUsed ? 'Every stroke was one movement.' : '' };
}

/* What went wrong, in the terms a cube is built from: edges, corners, and lines that close in. */
function explain(t, edges) {
  const undone = edges.filter(e => !e.drawn).length;
  if (undone) return `${undone} edge${undone > 1 ? 's are' : ' is'} missing.`;
  const seen = [...t.given, ...t.missing].flatMap(i => [EDGES[i].a, EDGES[i].b]), xs = seen.map(v => t.corners[v].x), ys = seen.map(v => t.corners[v].y);
  const middle = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }, faults = [];
  const called = e => { const inner = EDGES[e.i].a === t.near || EDGES[e.i].b === t.near; return `${spot({ x: (e.P[0].x + e.P[1].x) / 2, y: (e.P[0].y + e.P[1].y) / 2 }, middle)} ${inner ? 'inside ' : ''}edge`; };
  for (const e of edges) if (e.stray > 12) faults.push([e.stray, `A dark line is left ${px(e.stray)} from the ${called(e)}.`]);
  for (const v of t.unknown) { // where your edges put a corner that was not given
    const lines = edges.filter(e => EDGES[e.i].a === v || EDGES[e.i].b === v).map(e => e.line); if (lines.length < 2) continue;
    let a = 0, b = 0, c = 0, p = 0, q = 0; // the point nearest to all of them
    for (const l of lines) { const nx = -Math.sin(l.turn), ny = Math.cos(l.turn), r = nx * l.x + ny * l.y; a += nx * nx; b += nx * ny; c += ny * ny; p += nx * r; q += ny * r; }
    const det = a * c - b * b; if (det < 0.02) continue;
    const dx = (c * p - b * q) / det - t.corners[v].x, dy = (a * q - b * p) / det - t.corners[v].y, d = Math.hypot(dx, dy);
    const way = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'far right' : 'far left') : (dy > 0 ? 'low' : 'high');
    faults.push([d * 0.6, `The ${spot(t.corners[v], middle)} corner is ${px(d)} off, mostly too ${way}.`]);
  }
  // edges that are parallel in space close in on one another as they go away
  for (const e of edges) for (const i of [...t.given, ...t.missing]) if (EDGES[i].k === e.k && i !== e.i) {
    const o = edges.find(q => q.i === i), swing = (x, y) => { const d = x - y; return Math.atan2(Math.sin(2 * d), Math.cos(2 * d)) / 2; };
    const [a, b] = [e.P, [t.corners[EDGES[i].a], t.corners[EDGES[i].b]]], want = swing(lie(...a), lie(...b)), got = swing(e.line.turn, o ? o.line.turn : lie(...b));
    if (Math.abs(want) > 0.02 && got * want < 0 && Math.abs(got) > 0.012) {
      const name = e.k === 1 ? 'upright edges' : `edges going back to the ${t.corners[t.near ^ 1 << e.k].x < t.corners[t.near].x ? 'left' : 'right'}`;
      faults.push([Math.abs(got - want) * e.length / 2, `The ${name} spread apart where they should close in.`]);
    }
  }
  const worst = edges.reduce((a, b) => b.error > a.error ? b : a);
  if (worst.error < 1.5) return `Every edge within ${px(worst.error)}. Nothing to correct.`;
  faults.push([worst.error * 0.8, `The ${called(worst)} is off by ${px(worst.error)}.`]);
  return faults.sort((a, b) => b[0] - a[0])[0][1];
}

root.Sketch = { pieces, seen, CUBES, EDGES, look, cube, grade };
if (typeof module !== 'undefined') module.exports = root.Sketch;
})(typeof window === 'undefined' ? globalThis : window);
