/* The grader. Pure functions, no DOM.
 *
 * ACCURACY  RMS distance between the middle of the stroke and the target, measured both ways so that
 *           skipping part of the target costs as much as wandering off it.
 *
 * FLOW      One committed movement, judged mostly on the speed of the pen.
 *           A flowing stroke has a single hump of speed. A hesitation is a valley
 *           between two humps. Pour water over the speed curve: whatever pools is
 *           hesitation, and depth is the share of speed that was lost.
 *           Hands naturally slow down in bends (speed ~ curvature^-1/3), so a dip
 *           that the shape of the target explains is not counted.
 *           Half of it is steadiness: how far the line wobbles, in pixels.
 *
 * WIDTH     Only in the weight drill: how thick the mark was across the direction of
 *           travel, against how thick it should have been at that point.
 *
 * FOLLOW-THROUGH  Swinging on past the end keeps a line lively, so it is not an overshoot. Beyond
 *           the last point only drifting off the way the target was heading counts, and lightly.
 *
 * SOFTNESS  Every mistake is weighed by how dark the mark was next to the darkest part
 *           of the same stroke. Faint loops that search for the shape cost little; a
 *           firm line in the wrong place costs in full. Drawing everything faintly
 *           gains nothing, because only the difference counts.
 */
(function (root) {
'use strict';

/* ---- how harsh? ---------------------------------------------------------- */
const HARSH = {
  TOL: 0.014,     // error, as a fraction of target size (of 0.9 laps for an ellipse), that scores 37
  TOL_MIN: 3.5,    // ...but never less than this many pixels
  DIP: 0.2,       // speed loss that is forgiven
  ENDS: 0.2,      // how much more is forgiven at the sharp ends of an ellipse, where the hand may ease off
  STOP: 0.8,      // what one dead stop costs: 0.8 leaves 20 out of 100
  ROUND: [0.8, 0.9], // the same for ellipses and circles, in px at MEDIUM: what any hand does, free; and how much on top of it scores 37
  MEDIUM: 900,    // px round an ellipse or circle: larger ones get less room for their size, smaller ones more
  WOBBLE: 0.0035, // wobble, as a fraction of target size, that scores 37
  SOFT: 2.5,      // forgiveness for soft marks: 0 = none, higher = more
  STEADY: 0.5,    // steadiness' share of flow; the rest is continuity
  WIDTH: 0.42,    // thickness error that scores 37, as a log ratio: about 60% too thick or 38% too thin; higher = kinder
  GIVE: 0.05,     // ratio of thickness error that is free
  FINE: 4,        // px added to both sides of that ratio: a slip on a thin line is hard to see
  SEEN: 0.92,     // how much of the mark's full width the eye takes in, since its edges fade out
  WIDTH_SHARE: 0.4, // thickness' share of the total in the weight drill
  // In the weight drill the ribbon is the target, so room for error goes by how wide it is there:
  // this share of its width, plus px, plus a little for the length of the stroke, scores 37.
  RIBBON: [0.34, 0.5, 0.002],
  FOLLOW: 0.35,   // how far past the end you may swing, as a share of the target's length
  LOOSE: 0.25,    // how much what happens out there counts
  AIM: 6,         // degrees off the vanishing point that score 37 at level 1, 4.4 at level 10
  THROUGH: 12,    // px past the dot that score 37
  WEIGHT: 0.65,   // accuracy's share of the total (geometric mean)
};

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lengthOf = p => { let L = 0; for (let i = 1; i < p.length; i++) L += dist(p[i], p[i - 1]); return L; };

function evenly(p, n) { // resample by arc length
  const L = lengthOf(p), out = [p[0]]; let run = 0, i = 1;
  for (let k = 1; k < n; k++) {
    const want = L * k / (n - 1);
    while (i < p.length - 1 && run + dist(p[i], p[i - 1]) < want) { run += dist(p[i], p[i - 1]); i++; }
    const seg = dist(p[i], p[i - 1]) || 1, u = Math.min(1, (want - run) / seg);
    const q = { x: p[i - 1].x + (p[i].x - p[i - 1].x) * u, y: p[i - 1].y + (p[i].y - p[i - 1].y) * u };
    for (const f of ['w', 'a', 'b', 'lx', 'ly']) if (p[i][f] !== undefined) q[f] = p[i - 1][f] + (p[i][f] - p[i - 1][f]) * u;
    out.push(q);
  }
  return out;
}

function nearest(q, line) { // closest point on a polyline
  let best = Infinity, bx = 0, by = 0, at = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], dx = b.x - a.x, dy = b.y - a.y;
    const u = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const x = a.x + u * dx, y = a.y + u * dy, d = (x - q.x) ** 2 + (y - q.y) ** 2;
    if (d < best) { best = d; bx = x; by = y; at = i; }
  }
  return { x: bx, y: by, d: Math.sqrt(best), i: at };
}

/* Compass direction of a movement, 0..n-1 from east, counterclockwise. Screen angles run clockwise. */
const sector = (angle, n) => ((Math.round(-angle / (Math.PI / 4)) % n) + n) % n;
/* The direction a path is going at each of its points, and the share of it that goes each way. */
const headings = p => p.map((_, i) => { const a = p[Math.max(0, i - 4)], b = p[Math.min(p.length - 1, i + 4)]; return sector(Math.atan2(b.y - a.y, b.x - a.x), 8); });
const shares = dirs => { const out = new Array(8).fill(0); for (const d of dirs) out[d] += 1 / dirs.length; return out; };

/* ---- motion ---------------------------------------------------------------- */
function blur(v, width) { // Gaussian; odd reflection keeps the ends where they are
  const n = v.length - 1, half = Math.min(n, Math.ceil(3 * width));
  const ker = Array.from({ length: 2 * half + 1 }, (_, i) => Math.exp(-0.5 * ((i - half) / width) ** 2));
  const sum = ker.reduce((a, b) => a + b);
  const get = i => i < 0 ? 2 * v[0] - v[-i] : i > n ? 2 * v[n] - v[2 * n - i] : v[i];
  return Array.from(v, (_, i) => { let s = 0; for (let k = -half; k <= half; k++) s += ker[k + half] * get(i + k); return s / sum; });
}

function motion(raw) { // raw: [{x, y, t in ms}]
  let i0 = 0, i1 = raw.length - 1; // resting on the paper before or after is not part of the stroke
  while (i0 < i1 && dist(raw[i0 + 1], raw[0]) < 1) i0++;
  while (i1 > i0 && dist(raw[i1 - 1], raw[raw.length - 1]) < 1) i1--;
  const p = [];
  for (let i = i0; i <= i1; i++) if (!p.length || raw[i].t > p[p.length - 1].t) p.push(raw[i]);
  if (p.length < 6) return null;
  const T = (p[p.length - 1].t - p[0].t) / 1000, n = Math.max(40, Math.round(T * 250)), dt = T / n;
  const xs = new Float64Array(n + 1), ys = new Float64Array(n + 1), ws = [];
  for (let k = 0, j = 1; k <= n; k++) {
    const t = p[0].t + k * dt * 1000;
    while (j < p.length - 1 && p[j].t < t) j++;
    const u = Math.min(1, Math.max(0, (t - p[j - 1].t) / (p[j].t - p[j - 1].t)));
    xs[k] = p[j - 1].x + (p[j].x - p[j - 1].x) * u; ys[k] = p[j - 1].y + (p[j].y - p[j - 1].y) * u;
    ws[k] = p[j - 1].w + (p[j].w - p[j - 1].w) * u;
  }
  const gaps = p.slice(1).map((q, i) => (q.t - p[i].t) / 1000).sort((a, b) => a - b);
  const width = Math.min(T / 8, Math.max(0.03, gaps[gaps.length >> 1])) / dt;
  const X = blur(xs, width), Y = blur(ys, width), pos = [], speed = [];
  for (let i = 1; i < n; i++) {
    pos.push({ x: X[i], y: Y[i], w: ws[i] });
    speed.push(Math.hypot(X[i + 1] - X[i - 1], Y[i + 1] - Y[i - 1]) / (2 * dt));
  }
  return { T, pos, speed, top: Math.max(...speed) };
}

/* Water level over a curve: the lower of the highest points to either side. */
function level(v) {
  const out = v.slice(); let m = 0;
  for (let i = 0; i < v.length; i++) out[i] = m = Math.max(m, v[i]);
  m = 0;
  for (let i = v.length - 1; i >= 0; i--) { m = Math.max(m, v[i]); out[i] = Math.min(out[i], m); }
  return out;
}

/* Relative speed the target invites at each point: slower where it bends. The constant
 * stops open curves, which can be dead straight in places, from inviting infinite speed. */
function pace(goal, closed) {
  const L = lengthOf(goal), n = goal.length - 1;
  return goal.map((b, i) => {
    const a = goal[closed ? (i - 4 + n) % n : Math.max(0, i - 4)], c = goal[closed ? (i + 4) % n : Math.min(n, i + 4)];
    const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
    const turn = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
    return 1 / Math.cbrt((closed ? 0.05 : 1) + turn / (4 * L / n) * L);
  });
}

function hesitations(m, goal, closed) {
  const v = m.speed, ease = pace(goal, closed), w = v.map((s, i) => s / ease[nearest(m.pos[i], goal).i]);
  const lv = level(v), lw = level(w);
  // Lost share of speed. It must show both as is and after allowing for bends, and
  // fidgets next to a standstill (pen settling, tiny hooks) count for little.
  const loss = v.map((s, i) => Math.min(1 - s / (lv[i] || 1), 1 - w[i] / (lw[i] || 1)) * Math.min(1, lv[i] / (0.35 * m.top)));
  const found = []; let cur = null, low = 0;
  loss.forEach((d, i) => {
    if (cur) {
      if (d > cur.loss) { cur.loss = d; cur.at = i; }
      if (d <= HARSH.DIP || d < cur.loss - 0.3) { cur.to = i; cur = null; low = d; }
    } else {
      low = Math.min(low, d);
      if (d > HARSH.DIP && d > low + 0.05) found.push(cur = { from: i, to: i, at: i, loss: d });
    }
  });
  if (cur) cur.to = loss.length - 1;
  // Around a sharp end a hand may slow a lot one time and sail through the next. Both are fine, so more
  // is forgiven there, by where the slowdown is deepest, but none of it is expected. A stop costs the same anywhere.
  const most = Math.max(...ease), least = Math.min(...ease), narrow = closed ? Math.min(1, (1 - least / most) / 0.2) : 0; // 0 for a circle, which has no ends
  for (const d of found) {
    const free = HARSH.DIP + HARSH.ENDS * narrow * (most - ease[nearest(m.pos[d.at], goal).i]) / (most - least || 1);
    d.w = m.pos[d.at].w; d.real = d.loss; d.loss = d.loss <= free ? 0 : 1 - (1 - d.loss) * (1 - HARSH.DIP) / (1 - free);
  }
  return { found: found.filter(d => d.loss), level: lv };
}

/* ---- marks ------------------------------------------------------------------- */
function grade(raw, target) {
  // Judge the middle of the mark, not the stylus: a tilted lead marks to one side of it.
  // The offset is smoothed a little, since tilt sensors jitter more than the hand does.
  if (raw.length && raw[0].mx !== undefined) {
    const ox = blur(raw.map(q => q.mx - q.x), 3), oy = blur(raw.map(q => q.my - q.y), 3);
    raw = raw.map((q, i) => ({ ...q, x: q.x + ox[i], y: q.y + oy[i] }));
  }
  const total = lengthOf(raw);
  const inks = raw.map(q => (q.ink || 0) + 1e-4), darkest = [...inks].sort((a, b) => a - b)[Math.floor(inks.length * 0.95)];
  raw = raw.map((q, i) => ({ ...q, w: Math.min(1, inks[i] / darkest) ** HARSH.SOFT }));
  if (raw.length < 8 || total < target.length * 0.35) return { reject: 'Too short to grade. Draw the whole thing in one stroke.' };
  if (!target.closed && !target.aim) { // there is an arrow, and it counts: no swapping a weak direction for the easy one
    const from = target.path[0], to = target.path[target.path.length - 1], a = raw[0], b = raw[raw.length - 1];
    if (dist(a, to) + dist(b, from) < dist(a, from) + dist(b, to)) return { reject: 'Start at the circle and follow the arrow.' };
  }
  const m = motion(raw);
  if (!m) return { reject: 'Too short to grade. Draw the whole thing in one stroke.' };

  let spin = 0;
  if (target.circle) { // which way round it was drawn
    const { turns, swept } = lapsOf(evenly(raw, 240));
    if (turns < 0.9) return { reject: 'Go all the way around the dot.' };
    spin = Math.sign(swept[239]);
    if (target.bins && target.bins[1] !== (spin > 0 ? 3 : 4)) return { reject: 'Go round the way the arrow points.' };
  }

  // 240 samples a lap, so loops are measured as finely as a single pass
  const samples = Math.round(240 * (target.closed ? Math.max(1, Math.min(6, total / target.length)) : 1));
  const mine = evenly(raw, samples);
  const aim = target.aim && aimed(target, mine);
  if (aim) target = aim.target;
  const goal = evenly(target.path, 240);
  const hits = mine.map(q => nearest(q, goal));
  if (!target.closed && !aim) followThrough(mine, hits, goal, target.length);
  const rms = a => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
  const weighed = a => Math.sqrt(a.reduce((s, v, i) => s + (v * mine[i].w) ** 2, 0) / mine.reduce((s, q) => s + q.w ** 2, 0));
  const strays = hits.map(h => h.d), gaps = goal.map(q => nearest(q, mine)), missed = rms(gaps.map(q => q.d));
  // An ellipse packs a lot of drawing into a small space, so go by the length of a lap instead of its size.
  // A hand's error and its wobble grow with the size, but not as fast: to the power 0.63 and 0.82 in 265 real
  // ellipses. With 0.72 for the room, small, medium and large ones come out equally hard.
  const lap = 0.9 * target.length, scale = target.closed ? HARSH.MEDIUM * (lap / HARSH.MEDIUM) ** 0.72 : target.size;
  const tol = Math.max(HARSH.TOL_MIN, HARSH.TOL * scale) * (target.slack || 1); // slack: the target was not shown
  // Everywhere below, errors are measured in units of the room allowed at that point of the target.
  const [byWidth, plus, byLength] = HARSH.RIBBON, wideAt = i => target.width[Math.round(i / 239 * (target.width.length - 1))];
  const room = i => target.width ? byWidth * wideAt(i) + plus + byLength * target.size : tol;
  const strayed = hits.map(h => h.d / room(h.i)), short = gaps.map((q, i) => q.d / room(i));
  // Beside a ribbon the score falls off slowly while you are mostly in it and fast once you are out.
  const exact = e => 100 * Math.exp(-(e ** (target.width ? 2 : 1.25))), accuracy = aim ? 100 * Math.exp(-(Math.hypot(aim.angle / HARSH.AIM / target.sharp, aim.miss / HARSH.THROUGH, aim.bow / tol) ** 1.25)) : exact(Math.max(weighed(strayed), rms(short)));
  const error = Math.max(weighed(strays), missed);

  // Judge flow against the ellipse you did draw, so a misplaced one is not marked down twice.
  const own = target.closed && ellipseOf(mine), ref = own ? evenly(ellipsePath(own), 240) : goal;
  const near = own ? mine.map(q => nearest(q, ref)) : hits;
  const { found: dips, level: water } = hesitations(m, ref, target.closed);
  const cost0 = d => HARSH.STOP * (Math.max(0, d - HARSH.DIP) / (1 - HARSH.DIP)) ** 1.2;
  const cost1 = d => cost0(d.loss) * d.w;
  const continuity = 100 * dips.reduce((k, d) => k * (1 - cost1(d)), 1);

  // wobble: the fast-changing part of the sideways error
  const side = mine.map((q, i) => {
    const h = near[i], a = ref[h.i - 1], b = ref[h.i], l = dist(a, b) || 1;
    return ((b.x - a.x) * (q.y - h.y) - (b.y - a.y) * (q.x - h.x)) / l;
  });
  // A lopsided ellipse, egg-shaped or a bit square or off to one side, can still be drawn smoothly, and
  // accuracy has charged for it already. So its broad swing is taken out first. Waves are not.
  const plain = target.closed ? swing(side, hits.map(h => h.i / goal.length), m.pos.map(p => p.w ?? 1)) : side.map(() => 0);
  const rest = side.map((e, i) => e - plain[i]), slow = blur(rest, samples * 0.05 * Math.min(1, target.length / total));
  const wobble = weighed(rest.map((e, i) => e - slow[i]));
  // Tracing slowly round an ellipse stays close to it, so accuracy hardly sees the shake; this has to.
  const [free, fall] = target.closed ? HARSH.ROUND.map(v => v * scale / HARSH.MEDIUM) : [0.25, Math.max(1.5, HARSH.WOBBLE * scale)];
  const shaky = Math.max(0, wobble - free) / fall, steady = 100 * (target.closed ? 1 / (1 + 1.7 * shaky ** 1.5) : Math.exp(-(shaky ** 1.2))); // round: 37 at the same place, but no cliff beyond it
  const flow = continuity ** (1 - HARSH.STEADY) * steady ** HARSH.STEADY;

  const width = target.width && thickness(target, mine, goal);
  const total100 = (acc, wide) => { const s = acc ** HARSH.WEIGHT * flow ** (1 - HARSH.WEIGHT); return width ? s ** (1 - HARSH.WIDTH_SHARE) * wide ** HARSH.WIDTH_SHARE : s; };
  const score = Math.round(total100(accuracy, width && width.score));

  // A curve goes several ways: mark each stretch for the direction it really went. Flow is
  // one movement from end to end, so all of them share it.
  let parts = null;
  if (target.mix) {
    const back = dist(mine[0], goal[0]) > dist(mine[0], goal[239]), dirs = headings(goal).map(d => back ? (d + 4) % 8 : d);
    parts = shares(dirs).map((share, dir) => ({ dir, share })).filter(p => p.share >= 0.08);
    for (const p of parts) {
      let s = 0, n = 0; hits.forEach((h, i) => { if (dirs[h.i] === p.dir) { s += (strayed[i] * mine[i].w) ** 2; n += mine[i].w ** 2; } });
      const e = Math.max(n ? Math.sqrt(s / n) : 0, rms(short.filter((_, i) => dirs[i] === p.dir)));
      p.score = total100(exact(e), width && widthScore(width.off.filter((_, i) => dirs[back ? 239 - i : i] === p.dir)));
    }
  }
  const cost = costs({ score, mine, m, dips, accuracy, continuity, steady, width,
    off: rms(short) > weighed(strayed) ? spread(mine.length, gaps.map((q, i) => [q.i, short[i] ** 2])) : strayed.map((d, i) => (d * mine[i].w) ** 2),
    shake: side.map((e, i) => ((e - slow[i]) * mine[i].w) ** 2), dip: d => -Math.log(1 - cost1(d)) });
  return { target, spin, cost, parts, score, accuracy, flow, width, continuity, steady, wobble, error, mine, hits, motion: m, dips, water,
    note: aim ? aim.note : width && width.score < accuracy ? width.note : diagnose(target, mine, error, width && outside(width, hits, wideAt)), flowNote: flowNote(dips, m, wobble, steady) };
}

const ellipsePath = ({ x, y, a, b, rot }) => Array.from({ length: 181 }, (_, i) => {
  const u = a * Math.cos(i * Math.PI / 90), v = b * Math.sin(i * Math.PI / 90);
  return { x: x + u * Math.cos(rot) - v * Math.sin(rot), y: y + u * Math.sin(rot) + v * Math.cos(rot) };
});

/* A line through a dot toward a vanishing point. It may start and end anywhere, so the target is the
 * true line for as far as yours went. Judged apart: where it aims, whether it passes through the
 * dot, and how straight it is. */
function aimed(target, mine) {
  const { p, v } = target.aim, d = dist(p, v), ux = (v.x - p.x) / d, uy = (v.y - p.y) / d;
  const W = mine.reduce((s, q) => s + q.w, 0), x = mine.reduce((s, q) => s + q.x * q.w, 0) / W, y = mine.reduce((s, q) => s + q.y * q.w, 0) / W;
  let xx = 0, yy = 0, xy = 0; for (const q of mine) { xx += q.w * (q.x - x) ** 2; yy += q.w * (q.y - y) ** 2; xy += q.w * (q.x - x) * (q.y - y); }
  const own = Math.atan2(2 * xy, xx - yy) / 2, nx = -Math.sin(own), ny = Math.cos(own); // the straight line that fits yours
  let off = own - Math.atan2(uy, ux); off = Math.atan(Math.tan(off)); // which way along it does not matter
  const along = q => (q.x - p.x) * ux + (q.y - p.y) * uy, path = [mine[0], mine[mine.length - 1]].map(q => ({ x: p.x + ux * along(q), y: p.y + uy * along(q) }));
  const angle = Math.abs(off) * 180 / Math.PI, miss = Math.abs((p.x - x) * nx + (p.y - y) * ny), bow = Math.sqrt(mine.reduce((s, q) => s + q.w * ((q.x - x) * nx + (q.y - y) * ny) ** 2, 0) / W);
  const sx = -uy * Math.sign(off), sy = ux * Math.sign(off), way = Math.abs(sy) > Math.abs(sx) ? (sy > 0 ? 'low' : 'high') : (sx > 0 ? 'far right' : 'far left'), px = v => v < 10 ? v.toFixed(1) : Math.round(v);
  const faults = [[angle / HARSH.AIM / target.sharp, `It aims ${angle.toFixed(1)}\u00b0 too ${way}.`], [miss / HARSH.THROUGH, `It passes ${px(miss)} px from the dot.`], [bow / 6, `It is not straight: it strays ${px(bow)} px from a true line.`]].sort((a, b) => b[0] - a[0]);
  return { target: { ...target, path, length: dist(...path), size: dist(...path) }, angle, miss, bow, note: faults[0][0] < 0.1 ? `Aimed true, within ${Math.max(0.1, angle).toFixed(1)}\u00b0.` : faults[0][1] };
}

/* How many times a stroke goes around, and the part of it that is whole laps. */
function lapsOf(p) {
  const xs = p.map(q => q.x), ys = p.map(q => q.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const swept = [0];
  for (let i = 1; i < p.length; i++) {
    const ax = p[i - 1].x - cx, ay = p[i - 1].y - cy, bx = p[i].x - cx, by = p[i].y - cy;
    swept.push(swept[i - 1] + Math.atan2(ax * by - ay * bx, ax * bx + ay * by) / (2 * Math.PI));
  }
  const turns = Math.abs(swept[p.length - 1]), whole = Math.floor(turns + 0.02);
  const end = whole ? swept.findIndex(v => Math.abs(v) >= whole) : -1;
  return { turns, swept, whole: end > 0 ? p.slice(0, end + 1) : p };
}

/* The loops that were meant: the darkest full lap and any equally dark ones beside it. */
function meant(p) {
  const { turns, swept } = lapsOf(p);
  if (turns < 1.02 || p[0].w === undefined) return p;
  const sum = [0]; p.forEach((q, i) => sum.push(sum[i] + q.w));
  const ends = [], dark = [];
  for (let i = 0, j = 0; i < p.length; i++) {
    while (j < p.length && Math.abs(swept[j] - swept[i]) < 1) j++;
    if (j === p.length) break;
    ends.push(j); dark.push((sum[j + 1] - sum[i]) / (j + 1 - i));
  }
  if (!dark.length) return p;
  const top = Math.max(...dark); let lo = dark.indexOf(top), hi = lo;
  while (lo > 0 && dark[lo - 1] > top * 0.9) lo--;
  while (hi < dark.length - 1 && dark[hi + 1] > top * 0.9) hi++;
  return p.slice(lo, hi === dark.length - 1 ? p.length : ends[hi] + 1);
}

/* The ellipse with the same area moments as a stroke. The firm loops are averaged, and
 * a last unfinished loop is left out, so it does not matter where the pencil comes up. */
function ellipseOf(stroke) {
  const p = lapsOf(meant(stroke)).whole;
  let A = 0, x = 0, y = 0, xx = 0, yy = 0, xy = 0;
  const o = p[0];
  p.forEach((q, i) => {
    const n = p[(i + 1) % p.length], ax = q.x - o.x, ay = q.y - o.y, bx = n.x - o.x, by = n.y - o.y, c = ax * by - bx * ay;
    A += c / 2; x += (ax + bx) * c / 6; y += (ay + by) * c / 6;
    xx += (ax * ax + ax * bx + bx * bx) * c / 12; yy += (ay * ay + ay * by + by * by) * c / 12;
    xy += (ax * by + 2 * ax * ay + 2 * bx * by + bx * ay) * c / 24;
  });
  if (Math.abs(A) < 50) return null;
  x /= A; y /= A; xx = xx / A - x * x; yy = yy / A - y * y; xy = xy / A - x * y;
  const mid = (xx + yy) / 2, off = Math.hypot((xx - yy) / 2, xy);
  return { x: x + o.x, y: y + o.y, a: 2 * Math.sqrt(Math.max(0, mid + off)), b: 2 * Math.sqrt(Math.max(0, mid - off)), rot: Math.atan2(2 * xy, xx - yy) / 2 };
}

/* Everything after the stroke last passed the end of the target is follow-through: compare it with
 * the target carried on straight, instead of with its last point. */
function followThrough(mine, hits, goal, length) {
  const n = goal.length - 1, back = dist(mine[0], goal[0]) > dist(mine[0], goal[n]), end = goal[back ? 0 : n], near = goal[back ? 5 : n - 5];
  const d = dist(end, near) || 1, ux = (end.x - near.x) / d, uy = (end.y - near.y) / d, most = HARSH.FOLLOW * length;
  for (let i = mine.length - 1; i >= 0; i--) {
    const on = (mine[i].x - end.x) * ux + (mine[i].y - end.y) * uy; if (on <= 0 || hits[i].d > 0.8 * length) break;
    const x = end.x + ux * Math.min(on, most), y = end.y + uy * Math.min(on, most);
    hits[i] = { ...hits[i], x, y, d: Math.hypot(mine[i].x - x, mine[i].y - y), past: true }; mine[i].w *= HARSH.LOOSE;
  }
}

/* How much of the mark lies outside the ribbon. */
function outside(width, hits, wideAt) {
  let out = 0, all = 0; const n = width.got.length;
  hits.forEach(h => {
    if (h.past) return;
    const g = width.got[Math.min(n - 1, width.flipped ? n - 1 - h.i : h.i)], w = wideAt(h.i), inside = Math.max(0, Math.min(g / 2, h.d + w / 2) - Math.max(-g / 2, h.d - w / 2));
    all += g; out += g - inside;
  });
  return out / all;
}

function diagnose(target, mine, error, out) {
  const px = v => `${Math.abs(v) < 10 ? Math.abs(v).toFixed(1) : Math.round(Math.abs(v))} px`, faults = [];
  if (target.kind === 'line') {
    let [a, b] = [target.path[0], target.path[target.path.length - 1]], s = mine[0], e = mine[mine.length - 1];
    if (dist(s, a) > dist(s, b)) [a, b] = [b, a];
    const L = dist(a, b), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
    const chord = dist(s, e), cx = (e.x - s.x) / chord, cy = (e.y - s.y) / chord;
    const bow = mine.map(q => (q.x - s.x) * -cy + (q.y - s.y) * cx).reduce((m, v) => Math.abs(v) > Math.abs(m) ? v : m, 0);
    const angle = Math.asin(Math.max(-1, Math.min(1, ux * cy - uy * cx))) * 180 / Math.PI;
    const over = (e.x - b.x) * ux + (e.y - b.y) * uy;
    faults.push([Math.abs(bow), `The line bows by ${px(bow)}.`]);
    faults.push([Math.abs(angle) * Math.PI / 180 * L / 2, `The angle is off by ${Math.abs(angle).toFixed(1)}°.`]);
    faults.push([(over > 0 ? Math.max(0, over - HARSH.FOLLOW * L) : -over) * 0.6, over > 0 ? `You overshot the end by ${px(over)}.` : `You stopped ${px(over)} short.`]);
    faults.push([dist(s, a) * 0.6, `You started ${px(dist(s, a))} off the mark.`]);
  } else if (target.closed) {
    const T = ellipseOf(target.path), M = ellipseOf(mine), way = (v, a, b) => `${px(v)} ${v < 0 ? a : b}`;
    if (!M) return 'That does not close into an ellipse.';
    const E = 2 * (M.a - T.a), S = 2 * (M.b - T.b), dx = T.x - M.x, dy = T.y - M.y;
    let turn = (T.rot - M.rot) * 180 / Math.PI; turn -= 180 * Math.round(turn / 180);
    const { turns } = lapsOf(mine);
    if (turns < 0.93) return `You only went ${Math.round(turns * 100)}% of the way around.`;
    const own = ellipsePath(M), uneven = Math.sqrt(mine.reduce((s, q) => s + (nearest(q, own).d * q.w) ** 2, 0) / mine.reduce((s, q) => s + q.w ** 2, 0));
    faults.push([uneven, `Not a true ${target.circle ? 'circle' : 'ellipse'}: it is lopsided by about ${px(uneven)}.`]);
    if (target.circle) {
      const lie = ['wider than tall', 'longer along ╱ than ╲', 'taller than wide', 'longer along ╲ than ╱'][sector(M.rot, 4)];
      faults.push([(M.a - M.b) / 1.4, `It is oval: ${px(2 * (M.a - M.b))} ${lie}.`]);
      faults.push([Math.abs(E + S) / 4, `It is ${px((E + S) / 2)} too ${E + S > 0 ? 'big' : 'small'} across.`]);
    } else faults.push([Math.abs(E) / 2, `It is ${px(E)} too ${E > 0 ? 'long' : 'short'}.`]);
    if (!target.circle) faults.push([Math.abs(S) / 2, `It is ${px(S)} too ${S > 0 ? 'fat' : 'thin'}.`]);
    faults.push([Math.hypot(dx, dy), `It should sit ${Math.abs(dx) > Math.abs(dy) ? way(dx, 'further left', 'further right') : way(dy, 'higher', 'lower')}.`]);
    if (!target.circle) faults.push([Math.abs(turn) * Math.PI / 180 * (T.a - T.b) * 0.7, `Turn it ${Math.abs(turn).toFixed(0)}° ${turn > 0 ? 'clockwise' : 'counterclockwise'}.`
      + (target.kind === 'cube' ? ' The short axis follows the edges that leave that face.' : '')]);
  } else {
    const goal = evenly(target.path, 240), third = [0, 0, 0];
    goal.forEach((q, i) => { third[Math.min(2, i / 80 | 0)] += nearest(q, mine).d / 80; });
    const w = third.indexOf(Math.max(...third));
    faults.push([1e9, `Worst in the ${['first', 'middle', 'last'][w]} third, ${px(third[w])} off on average.`]);
  }
  if (out > 0.15) return `${Math.round(out * 100)}% of the mark is outside the ribbon.`;
  if (error < 1) return `Off by ${px(error)}. Nothing to correct.`;
  return faults.sort((p, q) => q[0] - p[0])[0][1];
}

const spread = (n, pairs) => { const out = new Array(n).fill(0); for (const [i, v] of pairs) out[Math.min(n - 1, i)] += v; return out; };

/* The broad swing of an error once, twice or three times round: the least squares fit of a level and
 * three pairs of sine and cosine to e at places u, 0 to 1 round. */
function swing(e, u, w) {
  const B = u.map(t => { const a = 2 * Math.PI * t; return [1, Math.cos(a), Math.sin(a), Math.cos(2 * a), Math.sin(2 * a), Math.cos(3 * a), Math.sin(3 * a)]; }), K = 7;
  const M = Array.from({ length: K }, (_, r) => [...Array.from({ length: K }, (_, c) => B.reduce((z, b, i) => z + w[i] * b[r] * b[c], r === c ? 1e-6 : 0)), B.reduce((z, b, i) => z + w[i] * b[r] * e[i], 0)]);
  for (let c = 0; c < K; c++) {
    let p = c; for (let r = c + 1; r < K; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < K; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= K; k++) M[r][k] -= f * M[c][k]; }
  }
  return B.map(b => b.reduce((z, v, k) => z + v * M[k][K] / M[k][k], 0));
}

/* Where the points went. The total is a product of powers, so its logarithm is a sum: each
 * part's share of the lost points is its share of that sum, and inside a part each spot's
 * share is its share of the squared error (or of the hesitation it belongs to). */
function costs({ score, mine, m, dips, accuracy, continuity, steady, width, off, shake, dip }) {
  const n = mine.length, W = width ? HARSH.WIDTH_SHARE : 0, F = (1 - HARSH.WEIGHT) * (1 - W);
  const along = [0]; m.pos.forEach((q, i) => i && along.push(along[i - 1] + dist(q, m.pos[i - 1])));
  const stalls = [];
  for (const d of dips) for (let i = d.from; i <= d.to; i++) stalls.push([Math.round(along[i] / along[along.length - 1] * (n - 1)), dip(d) / (d.to - d.from + 1)]);
  const parts = [ // [which bar, exponent, score, error at each spot]
    ['accuracy', HARSH.WEIGHT * (1 - W), accuracy, off],
    ['flow', F * (1 - HARSH.STEADY), continuity, spread(n, stalls)],
    ['flow', F * HARSH.STEADY, steady, shake],
    ['thickness', W, width ? width.score : 100, width ? spread(n, width.near.map((i, k) => [i, width.off[k]])) : []],
  ].map(([name, power, s, at]) => ({ name, log: -power * Math.log(Math.max(0.5, s) / 100), at }));
  const all = parts.reduce((s, p) => s + p.log, 0) || 1, lost = { accuracy: 0, flow: 0, thickness: 0 }, spots = {};
  for (const name in lost) spots[name] = new Array(n).fill(0);
  for (const p of parts) {
    const points = (100 - score) * p.log / all, sum = p.at.reduce((s, v) => s + v, 0);
    lost[p.name] += points;
    if (sum > 0) p.at.forEach((v, i) => { spots[p.name][i] += points * v / sum; });
  }
  const run = Math.min(n, 36); let best = { points: 0, from: 0, to: 0, why: '' }; // 15% of the way along, or of one lap
  for (let i = 0; i + run <= n; i += 2) {
    const by = Object.entries(spots).map(([name, v]) => [name, v.slice(i, i + run).reduce((s, x) => s + x, 0)]);
    const points = by.reduce((s, b) => s + b[1], 0);
    if (points > best.points) best = { points, from: i, to: i + run - 1, why: by.sort((a, b) => b[1] - a[1])[0][0] };
  }
  const at = i => spots.accuracy[i] + spots.flow[i] + spots.thickness[i], little = best.points * 0.01;
  while (best.to - best.from > 8 && at(best.from) < little) best.from++; // close in on the mistake itself
  while (best.to - best.from > 8 && at(best.to) < little) best.to--;
  return { lost, worst: best };
}

const widthScore = squares => 100 * Math.exp(-((Math.sqrt(squares.reduce((s, v) => s + v, 0) / squares.length) / HARSH.WIDTH) ** 1.25));

/* Thickness of the mark across the direction of travel, compared along the target. */
function thickness(target, mine, goal) {
  const n = mine.length - 1, drawn = mine.map((q, i) => {
    const p = mine[Math.max(0, i - 6)], r = mine[Math.min(n, i + 6)], d = dist(p, r) || 1, l = Math.hypot(q.lx, q.ly) || 1;
    const across = (q.lx * (r.y - p.y) - q.ly * (r.x - p.x)) / d / l, along = (q.lx * (r.x - p.x) + q.ly * (r.y - p.y)) / d / l;
    return 2 * HARSH.SEEN * Math.hypot(q.a * across, q.b * along);
  }), smooth = blur(drawn, 3); // the pencil evens out sensor jitter as it draws, so allow for it here too
  const want = [], got = [], near = [], at = goal.slice(), m = goal.length - 1;
  goal.forEach((g, i) => {
    const u = i / m * (target.width.length - 1), k = Math.min(target.width.length - 2, u | 0);
    want.push(target.width[k] + (target.width[k + 1] - target.width[k]) * (u - k));
    let best = 0; for (let j = 1; j <= n; j++) if (dist(mine[j], g) < dist(mine[best], g)) best = j;
    got.push(smooth[best]); near.push(best);
  });
  const flipped = dist(mine[0], goal[0]) > dist(mine[0], goal[m]);
  if (flipped) for (const a of [want, got, at, near]) a.reverse(); // in the order it was drawn
  // As a ratio, because that is how tilt works: each degree changes the thickness by about an eighth,
  // whether the line is medium or thick. So the same slip of the hand costs the same anywhere.
  // The very ends count for less, since the pencil turns a little as it lands and lifts.
  const off = want.map((v, i) => { const d = Math.log((got[i] + HARSH.FINE) / (v + HARSH.FINE));
    return Math.sign(d) * Math.max(0, Math.abs(d) - HARSH.GIVE) * Math.min(1, (Math.min(i, m - i) + 2) / 12); });
  const score = widthScore(off.map(v => v * v));
  let worst = 0; const run = 40; // the stretch that was furthest out
  const mean = (a, i) => a.slice(i, i + run).reduce((s, v) => s + v, 0) / run;
  for (let i = 0; i + run <= off.length; i += 5) if (Math.abs(mean(off, i)) > Math.abs(mean(off, worst))) worst = i;
  const where = worst < 60 ? 'near the start' : worst > 140 ? 'near the end' : 'in the middle', px = v => v < 10 ? v.toFixed(1) : Math.round(v);
  const thin = mean(off, worst) < 0;
  return { score, want, got, at, near, flipped, off: off.map(v => v * v),
    note: score > 92 ? 'Thickness is spot on.' : `Too ${thin ? 'thin' : 'thick'} ${where}: ${px(mean(got, worst))} px, not ${px(mean(want, worst))}. ${thin ? 'Tilt more' : 'More upright'} there.` };
}

function flowNote(all, m, wobble, steady) {
  const dips = all.filter(d => d.w > 0.3); // soft ones are hardly worth mentioning
  if (!dips.length) return steady < 75 ? `Unbroken, but it shakes by ${wobble.toFixed(1)} px.` : 'One continuous movement.';
  const worst = dips.reduce((a, b) => b.loss * b.w > a.loss * a.w ? b : a);
  const shakes = steady < 70 ? ` It also shakes by ${wobble.toFixed(1)} px.` : '';
  const where = Math.round(worst.at / m.speed.length * 100), lost = Math.round(worst.real * 100);
  if (worst.real > 0.8) return `You stopped ${where}% of the way through.` + (dips.length > 1 ? ` ${dips.length} hesitations in all.` : '') + shakes;
  return (dips.length > 1 ? `${dips.length} hesitations. The worst lost ${lost}% of your speed.` : `One hesitation, losing ${lost}% of your speed.`) + shakes;
}

root.Grade = { HARSH, sector, headings, shares, ellipsePath, ellipseOf, grade, motion, evenly, nearest, lengthOf };
if (typeof module !== 'undefined') module.exports = root.Grade;
})(typeof window === 'undefined' ? globalThis : window);
