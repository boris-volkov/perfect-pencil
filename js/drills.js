/* Targets. Each drill turns a level (1..10) and a free rectangle into a path. */
(function (root) {
'use strict';
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.random() * a.length | 0];

function place(path, box) { // move a path to a random spot that keeps it inside the box
  const xs = path.map(p => p.x), ys = path.map(p => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.min(1, box.w / (x1 - x0 || 1), box.h / (y1 - y0 || 1));
  const dx = box.x + rand(0, box.w - (x1 - x0) * k), dy = box.y + rand(0, box.h - (y1 - y0) * k);
  return { path: path.map(p => ({ x: (p.x - x0) * k + dx, y: (p.y - y0) * k + dy })), k, dx: dx - x0 * k, dy: dy - y0 * k };
}

/* Directions. Strokes have eight, by the way they are drawn: 0 is east, then counterclockwise
 * (1 is north-east, and so on). Ellipses have four, by the way the long axis lies. */
const { sector } = Grade;
const heading = dir => -(dir * Math.PI / 4 + rand(-0.32, 0.32));
const across = path => sector(Grade.ellipseOf(path).rot, 4);

/* A cube of half-width 1 seen by a real camera, and the circle inscribed in one face.
 * Higher levels: stronger perspective, more foreshortened faces, and from 4 up it tumbles. */
function cube(level, dir) {
  const D = 9 - 0.5 * level, lo = 0.6 - 0.045 * level, hi = 0.95 - 0.04 * level;
  const see = p => ({ x: p[0] / p[2], y: p[1] / p[2] });
  let best;
  for (let tries = 0; tries < 600; tries++) {
    const yaw = rand(0.3, 1.27), pitch = pick([-1, 1, 1]) * rand(0.2, 0.75);
    const roll = level < 4 && tries < 150 ? 0 : rand(-1, 1) * Math.PI * Math.min(1, Math.max(1, level - 3) / 4); // upright if that direction allows
    const turn = ([x, y, z]) => {
      [x, z] = [x * Math.cos(yaw) + z * Math.sin(yaw), -x * Math.sin(yaw) + z * Math.cos(yaw)];
      [y, z] = [y * Math.cos(pitch) - z * Math.sin(pitch), y * Math.sin(pitch) + z * Math.cos(pitch)];
      return [x * Math.cos(roll) - y * Math.sin(roll), x * Math.sin(roll) + y * Math.cos(roll), z];
    };
    const faces = [];
    for (let axis = 0; axis < 3; axis++) for (const side of [-1, 1]) {
      const at = (u, v) => { const p = [0, 0, 0]; p[axis] = side; p[(axis + 1) % 3] = u; p[(axis + 2) % 3] = v;
        const q = turn(p); return [q[0], q[1], q[2] + D]; };
      const m = at(0, 0), n = [m[0], m[1], m[2] - D];
      const facing = -(n[0] * m[0] + n[1] * m[1] + n[2] * m[2]) / Math.hypot(...m); // cosine to the viewer
      if (facing > 0.02) faces.push({ at, facing });
    }
    const fits = faces.filter(f => f.facing > lo && f.facing < hi), f = pick(fits.length ? fits : faces);
    const square = g => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(p => see(g.at(...p)));
    best = { faces: [f, ...faces.filter(g => g !== f)].map(square), // the shaded face comes first
      touch: [[1, 0], [0, 1], [-1, 0], [0, -1]].map(p => see(f.at(...p))),
      circle: Array.from({ length: 181 }, (_, i) => see(f.at(Math.cos(i * Math.PI / 90), Math.sin(i * Math.PI / 90)))) };
    if (fits.length && across(best.circle.map(p => ({ x: p.x * 1000, y: p.y * 1000 }))) === dir) break;
  }
  return best;
}

/* A random smooth curve of length L, ending in the given direction from its start, that
 * bends more at higher levels. */
function wave(level, L, dir) {
  const waves = 0.5 + level * 0.17;
  const w1 = rand(0.8, 1.2) * waves, a1 = pick([-1, 1]) * rand(0.6, 0.75 + 0.06 * level), p1 = rand(0, 6.28);
  const a2 = level > 3 ? rand(0, 0.05 * level) : 0, p2 = rand(0, 6.28);
  let x = 0, y = 0; const pts = [{ x, y }];
  for (let i = 1; i <= 240; i++) {
    const s = i / 240, th = a1 * Math.sin(6.28 * w1 * s + p1) + a2 * Math.sin(6.28 * w1 * 1.9 * s + p2);
    x += Math.cos(th) * L / 240; y += Math.sin(th) * L / 240; pts.push({ x, y });
  }
  const end = pts[240], turn = heading(dir) - Math.atan2(end.y, end.x), c = Math.cos(turn), s = Math.sin(turn);
  return pts.map(p => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
}

const inset = (b, d) => ({ x: b.x + d, y: b.y + d, w: b.w - 2 * d, h: b.h - 2 * d });

/* Gives a path a thickness that swells and narrows, more often at higher levels. With an
 * even width given, it stays at that all the way: one tilt, held. */
function ribbon(level, path, even) {
  const knots = level < 3 ? 2 : level < 6 ? 3 : level < 8 ? 4 : 5, first = pick([0, 1]);
  const w = Array.from({ length: knots }, (_, i) => even ? even : (i + first) % 2 ? rand(0.75, 1) * (17 + 0.7 * level) : rand(4.7, 6.2) - 0.22 * level); // thin starts where a normal grip can reach it
  const width = path.map((_, i) => {
    const u = i / 240 * (knots - 1), k = Math.min(knots - 2, u | 0), e = (1 - Math.cos((u - k) * Math.PI)) / 2;
    return w[k] + (w[k + 1] - w[k]) * e;
  });
  // Along the way the pencil leans even a steep tilt makes a narrow mark: ask only for what fits.
  const k = Pencil.contact(58 * Math.PI / 180, 0.5);
  path.forEach((_, i) => {
    const a = path[Math.max(0, i - 3)], b = path[Math.min(240, i + 3)], t = Math.atan2(b.y - a.y, b.x - a.x) - Drills.lean;
    width[i] = Math.min(width[i], 2 * Grade.HARSH.SEEN * Math.hypot(k.a * Math.sin(t), k.b * Math.cos(t)));
  });
  // Ease into and out of such narrow spots instead of pinching.
  for (let i = 1; i < 241; i++) width[i] = Math.min(width[i], width[i - 1] + 0.12);
  for (let i = 239; i >= 0; i--) width[i] = Math.min(width[i], width[i + 1] + 0.12);
  const hard = width.slice();
  width.forEach((_, i) => { let t = 0, n = 0; for (let j = Math.max(0, i - 8); j <= Math.min(240, i + 8); j++) { t += hard[j]; n++; } width[i] = t / n; });
  if (even) width.fill(Math.min(...width)); // where a curve runs along the lean, all of it has to fit
  return { path, width, slack: 1.3, hints: [] };
}

/* Levels 1 to 3 hold a single width, from a wider choice each time; then the swells begin. */
const weighted = (level, path) => level < 4 ? ribbon(level, path, rand(5, 8 + 4 * level)) : ribbon(level - 3, path);

const DRILLS = {
  line: {
    name: 'Lines', how: 'Join the dots in one stroke, the way the arrow points.',
    make(level, box, dir) {
      const L = Math.min(box.w, box.h * 1.6) * (0.35 + 0.06 * level) * rand(0.85, 1), t = heading(dir);
      const { path } = place([{ x: 0, y: 0 }, { x: L * Math.cos(t), y: L * Math.sin(t) }], box);
      return { path, hints: path };
    },
  },
  ellipse: {
    name: 'Ellipses', how: 'Follow the ellipse. More than one lap is fine.',
    make(level, box, dir) {
      const a0 = Math.min(box.w, box.h) * (0.18 + 0.026 * level) * rand(0.85, 1);
      const b0 = a0 * rand(Math.max(0.2, 0.75 - 0.06 * level), 0.92 - 0.04 * level);
      const rot = heading(dir);
      const at = (a, b, t) => ({ x: a * Math.cos(t) * Math.cos(rot) - b * Math.sin(t) * Math.sin(rot),
        y: a * Math.cos(t) * Math.sin(rot) + b * Math.sin(t) * Math.cos(rot) });
      const r = place(Array.from({ length: 181 }, (_, i) => at(a0, b0, i * Math.PI / 90)), box);
      return { path: r.path, closed: true, hints: [0, 45, 90, 135].map(i => r.path[i]) };
    },
  },
  axis: {
    name: 'Axes', how: 'The line is the short axis. Draw an ellipse across it, as long as you like.',
    make(level, box, dir) {
      const b = Math.min(box.w, box.h) * (0.09 + 0.012 * level) * rand(0.85, 1);
      const rot = heading(dir);
      // a stand-in length, to keep clear of the edges; the grader swaps in the length you drew
      const { path } = place(Grade.ellipsePath({ x: 0, y: 0, a: b * 1.9, b, rot }), box);
      return { path, closed: true, hidden: true, slack: 2.2 - 0.12 * level, hints: [], axis: [path[45], path[135]] };
    },
  },
  curve: {
    name: 'Curves', how: 'Follow the curve in one stroke, the way the arrow points.',
    make(level, box, dir) {
      const pts = wave(level, (box.w + box.h) * (0.3 + 0.045 * level), dir);
      const { path } = place(pts, box), n = 4 + Math.ceil(level / 2);
      return { path, hints: Array.from({ length: n + 1 }, (_, i) => path[Math.round(i * 240 / n)]) };
    },
  },
  weight: {
    name: 'Weighted lines', how: 'Fill the ribbon in one stroke. Tilt for thick, upright for thin.',
    make(level, box, dir) {
      const b = inset(box, 16), L = Math.min(b.w, b.h * 1.4) * Math.min(0.95, 0.2 + 0.1 * level);
      const t = heading(dir);
      const path = place(Array.from({ length: 241 }, (_, i) => ({ x: L * i / 240 * Math.cos(t), y: L * i / 240 * Math.sin(t) })), b).path;
      return weighted(level, path);
    },
  },
  weightcurve: {
    name: 'Weighted curves', how: 'Fill the ribbon in one stroke. Your mark is widest when you draw across the way the pencil leans.',
    make(level, box, dir) {
      const b = inset(box, 16);
      const path = place(wave(level, (b.w + b.h) * (0.15 + 0.035 * level), dir), b).path;
      return weighted(level, path);
    },
  },
  cube: {
    name: 'Cubes', how: 'Draw the circle that lies on the shaded face, touching all four edges.',
    make(level, box, dir) {
      const c = cube(level, dir), size = Math.min(box.w, box.h) * rand(0.72, 0.92);
      const all = [...c.faces.flat(), ...c.touch, ...c.circle];
      const xs = all.map(p => p.x), ys = all.map(p => p.y);
      const s = size / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      const { path } = place(all.map(p => ({ x: p.x * s, y: p.y * s })), box), nf = c.faces.length * 4;
      return { path: path.slice(nf + 4), closed: true, hidden: true, slack: 3, hints: [],
        faces: c.faces.map((_, i) => path.slice(i * 4, i * 4 + 4)), touch: path.slice(nf, nf + 4) };
    },
  },
};

function make(kind, level, box, dir = 0) {
  const t = DRILLS[kind].make(level, box, dir), xs = t.path.map(p => p.x), ys = t.path.map(p => p.y);
  // a curve goes several ways: how much of it goes each way
  if (kind === 'curve' || kind === 'weightcurve') t.mix = Grade.shares(Grade.headings(Grade.evenly(t.path, 240)));
  return { kind, ...t, dir: t.closed ? across(t.path) : dir, length: Grade.lengthOf(t.path),
    size: Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) };
}
const ways = kind => ['ellipse', 'axis', 'cube'].includes(kind) ? 4 : 8;
root.Drills = { DRILLS, make, ways, sector, lean: Math.PI / 4 }; // lean: which way the pencil was last tilted
})(typeof window === 'undefined' ? globalThis : window);
