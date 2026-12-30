/* The grader. Pure functions, no DOM.
 *
 * ACCURACY  RMS distance between stroke and target, measured both ways so that
 *           skipping part of the target costs as much as wandering off it.
 *
 * FLOW      Jerk is the third derivative of position. To compare a slow long
 *           stroke with a quick short one it is made dimensionless:
 *               D = T^5 / L^2 * integral(|jerk|^2 dt)
 *           The smoothest possible rest-to-rest straight move scores exactly 720.
 *           Curved targets need some jerk just to follow the path, so that is
 *           computed for each target and allowed for. D also explodes with time (the
 *           same wobble costs 64 times more in a stroke twice as long), so careful
 *           strokes get part of that back, and every hand gets some slack.
 */
(function (root) {
'use strict';

/* ---- how harsh? ---------------------------------------------------------- */
const HARSH = {
  TOL: 0.012,     // error, as a fraction of target size, that scores 37
  TOL_MIN: 3,     // ...but never less than this many pixels
  FLOW: 3.5,      // e-folds of excess jerk that score 50; higher = kinder
  HAND: 1.5,      // jerk any good hand is allowed, times the theoretical minimum
  SLOW: 1,        // extra allowance for long strokes: 0 = none, 6 = speed ignored
  BRISK: 0.8,     // seconds; strokes shorter than this get no extra allowance
  WEIGHT: 0.6,    // accuracy's share of the total (geometric mean)
};
const GRADES = [[95, 'S'], [88, 'A'], [75, 'B'], [62, 'C'], [50, 'D'], [0, 'F']];
const letter = s => GRADES.find(g => s >= g[0])[1];

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lengthOf = p => { let L = 0; for (let i = 1; i < p.length; i++) L += dist(p[i], p[i - 1]); return L; };

function evenly(p, n) { // resample by arc length
  const L = lengthOf(p), out = [p[0]]; let run = 0, i = 1;
  for (let k = 1; k < n; k++) {
    const want = L * k / (n - 1);
    while (i < p.length - 1 && run + dist(p[i], p[i - 1]) < want) { run += dist(p[i], p[i - 1]); i++; }
    const seg = dist(p[i], p[i - 1]) || 1, u = Math.min(1, (want - run) / seg);
    out.push({ x: p[i - 1].x + (p[i].x - p[i - 1].x) * u, y: p[i - 1].y + (p[i].y - p[i - 1].y) * u });
  }
  return out;
}

function nearest(q, line) { // closest point on a polyline
  let best = Infinity, bx = 0, by = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], dx = b.x - a.x, dy = b.y - a.y;
    const u = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const x = a.x + u * dx, y = a.y + u * dy, d = (x - q.x) ** 2 + (y - q.y) ** 2;
    if (d < best) { best = d; bx = x; by = y; }
  }
  return { x: bx, y: by, d: Math.sqrt(best) };
}

/* ---- motion ---------------------------------------------------------------- */
function motion(raw) { // raw: [{x, y, t in ms}]
  let i0 = 0, i1 = raw.length - 1; // resting on the paper before or after is not part of the stroke
  while (i0 < i1 && dist(raw[i0 + 1], raw[0]) < 1) i0++;
  while (i1 > i0 && dist(raw[i1 - 1], raw[raw.length - 1]) < 1) i1--;
  const p = [];
  for (let i = i0; i <= i1; i++) if (!p.length || raw[i].t > p[p.length - 1].t) p.push(raw[i]);
  if (p.length < 6) return null;
  const T = (p[p.length - 1].t - p[0].t) / 1000, n = Math.max(40, Math.round(T * 250)), dt = T / n;
  const xs = new Float64Array(n + 1), ys = new Float64Array(n + 1);
  for (let k = 0, j = 1; k <= n; k++) {
    const t = p[0].t + k * dt * 1000;
    while (j < p.length - 1 && p[j].t < t) j++;
    const u = Math.min(1, Math.max(0, (t - p[j - 1].t) / (p[j].t - p[j - 1].t)));
    xs[k] = p[j - 1].x + (p[j].x - p[j - 1].x) * u; ys[k] = p[j - 1].y + (p[j].y - p[j - 1].y) * u;
  }
  // Smoothing. Three derivatives multiply each frequency by its cube, so a Gaussian of
  // width s turns noise into a ringing wave at sqrt(3)/(2 pi s). At 14 ms that was 20 Hz,
  // which no hand does. At 30 ms it is 9 Hz: corrections (2-5 Hz) stay, sensor noise goes.
  const gaps = p.slice(1).map((q, i) => (q.t - p[i].t) / 1000).sort((a, b) => a - b);
  const sigma = Math.min(T / 8, Math.max(0.03, gaps[gaps.length >> 1])), half = Math.ceil(3 * sigma / dt);
  const ker = Array.from({ length: 2 * half + 1 }, (_, i) => Math.exp(-0.5 * (((i - half) * dt) / sigma) ** 2));
  const sum = ker.reduce((a, b) => a + b);
  const smooth = v => {
    const get = i => i < 0 ? 2 * v[0] - v[Math.min(n, -i)] : i > n ? 2 * v[n] - v[Math.max(0, 2 * n - i)] : v[i];
    return v.map((_, i) => { let s = 0; for (let k = -half; k <= half; k++) s += ker[k + half] * get(i + k); return s / sum; });
  };
  const X = smooth(xs), Y = smooth(ys), trim = Math.max(2, Math.round(Math.min(0.015, T * 0.04) / dt));
  let L = 0; for (let i = 1; i <= n; i++) L += Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
  const d3 = (v, i) => (v[i + 2] - 2 * v[i + 1] + 2 * v[i - 1] - v[i - 2]) / (2 * dt ** 3);
  const jerk = [], pos = [], speed = []; let D = 0;
  for (let i = trim; i <= n - trim; i++) {
    const j = Math.hypot(d3(X, i), d3(Y, i)) * T ** 3 / L; // dimensionless
    jerk.push(j); D += j * j; pos.push({ x: X[i], y: Y[i] });
    speed.push(Math.hypot(X[i + 1] - X[i - 1], Y[i + 1] - Y[i - 1]) / (2 * dt));
  }
  return { T, L, jerk: envelope(jerk, Math.max(0.04, T * 0.03) / dt), pos, speed, D: D / jerk.length };
}

/* Jerk swings through zero many times in any movement. What matters is how rough the hand
 * is around each moment, so graph the local RMS instead of every swing. */
function envelope(j, width) {
  const half = Math.ceil(2.5 * width);
  return j.map((_, i) => {
    let s = 0, w = 0;
    for (let k = Math.max(0, i - half); k <= Math.min(j.length - 1, i + half); k++) {
      const g = Math.exp(-0.5 * ((k - i) / width) ** 2); s += g * j[k] * j[k]; w += g;
    }
    return Math.sqrt(s / w);
  });
}

/* Jerk the path itself demands, at the speed hands naturally take curves
 * (two-thirds power law: slower where it bends more). */
function pathJerk(path) {
  const p = evenly(path, 300), L = lengthOf(p), timed = [{ ...p[0], t: 0 }]; let t = 0;
  for (let i = 1; i < p.length; i++) {
    const a = p[Math.max(0, i - 4)], b = p[i], c = p[Math.min(p.length - 1, i + 4)];
    const turn = Math.abs(Math.atan2((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x),
      (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)));
    const bend = turn / (4 * L / 299) * L;
    t += Math.cbrt(bend + 1); timed.push({ ...p[i], t });
  }
  for (const q of timed) q.t *= 1000 / t;
  return motion(timed).D;
}

/* ---- marks ------------------------------------------------------------------- */
function grade(raw, target) {
  const total = lengthOf(raw);
  if (raw.length < 8 || total < target.length * 0.35) return { reject: 'Too short to grade. Draw the whole thing in one stroke.' };
  const m = motion(raw);
  if (!m) return { reject: 'Too short to grade. Draw the whole thing in one stroke.' };

  const mine = evenly(raw, 240), goal = evenly(target.path, 240);
  const hits = mine.map(q => nearest(q, goal));
  const rms = a => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
  const error = Math.max(rms(hits.map(h => h.d)), rms(goal.map(q => nearest(q, mine).d)));
  const tol = Math.max(HARSH.TOL_MIN, HARSH.TOL * target.size);
  const accuracy = 100 * Math.exp(-((error / tol) ** 1.25));

  const laps = target.closed ? Math.max(1, m.L / target.length) : 1;
  const allowed = (720 + pathJerk(target.path) * laps ** 4)
    * HARSH.HAND * Math.max(1, m.T / laps / HARSH.BRISK) ** HARSH.SLOW;
  const excess = Math.max(0, Math.log(m.D / allowed));
  const flow = 100 / (1 + (excess / HARSH.FLOW) ** 1.6);

  // corrections: separate bursts of jerk well above a clean stroke
  const clean = Math.sqrt(allowed), spikes = [];
  const gap = Math.max(4, Math.round(0.1 * m.jerk.length / m.T));
  m.jerk.forEach((j, i) => {
    if (j < clean * 2 || j < (m.jerk[i - 1] || 0) || j < (m.jerk[i + 1] || 0)) return;
    const last = spikes[spikes.length - 1];
    if (last !== undefined && i - last < gap) { if (j > m.jerk[last]) spikes[spikes.length - 1] = i; }
    else spikes.push(i);
  });

  const score = Math.round(accuracy ** HARSH.WEIGHT * flow ** (1 - HARSH.WEIGHT));
  return { score, letter: letter(score), accuracy, flow, error, mine, hits, motion: m, clean, spikes,
    ratio: m.D / allowed, note: diagnose(target, mine, error), flowNote: flowNote(spikes.length, m, flow) };
}

function diagnose(target, mine, error) {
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
    faults.push([Math.abs(over) * 0.6, over > 0 ? `You overshot the end by ${px(over)}.` : `You stopped ${px(over)} short.`]);
    faults.push([dist(s, a) * 0.6, `You started ${px(dist(s, a))} off the mark.`]);
  } else if (target.kind === 'ellipse') {
    const { cx, cy, a, b, rot } = target, c = Math.cos(rot), s = Math.sin(rot);
    const ends = [], sides = [], quad = [0, 0];
    for (const q of mine) {
      const u = ((q.x - cx) * c + (q.y - cy) * s) / a, v = (-(q.x - cx) * s + (q.y - cy) * c) / b;
      const r = Math.hypot(u, v), off = r - 1;
      if (Math.abs(u) > 0.92 * r) ends.push(off * a); else if (Math.abs(v) > 0.92 * r) sides.push(off * b);
      quad[u * v > 0 ? 0 : 1] += off * b / mine.length;
    }
    const avg = z => z.length ? z.reduce((x, y) => x + y, 0) / z.length : 0, E = 2 * avg(ends), S = 2 * avg(sides);
    const gap = Math.min(...mine.slice(-60).map(q => dist(q, mine[0])));
    faults.push([Math.abs(E) / 2, `It is ${px(E)} too ${E > 0 ? 'long' : 'short'}.`]);
    faults.push([Math.abs(S) / 2, `It is ${px(S)} too ${S > 0 ? 'fat' : 'thin'}.`]);
    faults.push([Math.abs(quad[0] - quad[1]) * 1.5, 'The axis is tilted the wrong way.']);
    faults.push([gap * 0.5, `The ends miss each other by ${px(gap)}.`]);
  } else {
    const goal = evenly(target.path, 240), third = [0, 0, 0];
    goal.forEach((q, i) => { third[Math.min(2, i / 80 | 0)] += nearest(q, mine).d / 80; });
    const w = third.indexOf(Math.max(...third));
    faults.push([1e9, `Worst in the ${['first', 'middle', 'last'][w]} third, ${px(third[w])} off on average.`]);
  }
  if (error < 1) return `Off by ${px(error)}. Nothing to correct.`;
  return faults.sort((p, q) => q[0] - p[0])[0][1];
}

function flowNote(n, m, flow) {
  if (flow >= 88) return 'One clean movement.';
  if (n) return `${n} ${n === 1 ? 'correction' : 'corrections'} mid-stroke in ${m.T.toFixed(1)} s.`;
  return m.T > 1.5 ? 'Hesitant. Commit and move faster.' : 'Slightly uneven speed.';
}

root.Grade = { HARSH, grade, letter, motion, pathJerk, evenly, nearest, lengthOf };
if (typeof module !== 'undefined') module.exports = root.Grade;
})(typeof window === 'undefined' ? globalThis : window);
