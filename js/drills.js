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
 * (1 is north-east, and so on). Ellipses are sorted differently, see SORTS. */
const { sector } = Grade;
const heading = dir => -(dir * Math.PI / 4 + rand(-0.32, 0.32));

/* Every ellipse goes in all directions, so they are sorted by what does set them apart: size,
 * how round they are, and the way the short axis lies. `span` is the half length of the long
 * axis as a share of the page; higher levels reach further out at both ends. */
const SORTS = {
  ellipse: { rows: ['Size', 'Shape', 'Short axis'], groups: [[0, 1, 2], [3, 4, 5], [6, 7, 8, 9]], tries: 2, each: 'size, shape and short axis',
    names: ['small', 'medium size', 'large', 'narrow', 'medium shape', 'round', 'short axis —', 'short axis ╱', 'short axis │', 'short axis ╲'] },
  circle: { rows: ['Size', 'Way round'], groups: [[0, 1, 2], [3, 4]], tries: 3, each: 'size and both ways round',
    names: ['small', 'medium size', 'large', 'clockwise', 'counterclockwise'] },
};
SORTS.cube = SORTS.ellipse;
SORTS.tone = { rows: ['Tones', 'Dark side'], groups: [[0, 1, 2], [3, 4, 5, 6]], tries: 1, each: 'kind',
  names: ['light tones', 'dark tones', 'the full range', 'dark on the right', 'dark at the top', 'dark on the left', 'dark at the bottom'] };
SORTS.copy = { rows: ['Shape', 'Frame'], groups: [[0, 1, 2], [3, 4, 5]], tries: 2, each: 'kind of shape and frame',
  names: ['straight sides', 'curved', 'divided shape', 'tall frame', 'square frame', 'wide frame'] };
SORTS.mirror = { rows: ['Shapes', 'Axis'], groups: [[0, 1, 2], [3, 4, 5]], tries: 2, each: 'kind of picture and every lean',
  names: ['half an outline', 'separate shapes', 'outline with shapes', 'upright', 'leaning left', 'leaning right'] };
SORTS.vanish = { rows: ['The dot', 'Toward'], groups: [[0, 1], [2, 3, 4, 5]], tries: 2, each: 'kind',
  names: ['dot between the lines', 'dot outside the lines', 'toward the right', 'toward the top', 'toward the left', 'toward the bottom'] };
SORTS.box = { rows: ['Seen from', 'Wider side'], groups: [[0, 1], [2, 3, 4]], tries: 2, each: 'view',
  names: ['seen from above', 'seen from below', 'left side wider', 'even sides', 'right side wider'] };
SORTS.letter = { rows: ['Strokes'], groups: [[0, 1, 2]], tries: 3, each: 'kind of letter', names: ['straight letters', 'round letters', 'slanted letters'] };
const SPLIT = { span: [0.14, 0.245], round: [0.545, 0.75] };
const span = (size, l) => rand(...[[0.115 - 0.005 * l, 0.13], [0.15, 0.235], [0.26, 0.28 + 0.01 * l]][size]);
const round = (shape, l) => rand(...[[0.44 - 0.028 * l, 0.53 - 0.026 * l], [0.565, 0.73], [0.77, 0.9 + 0.004 * l]][shape]);
const class3 = (v, [a, b]) => v < a ? 0 : v < b ? 1 : 2;
/* Which three groups an ellipse belongs to, as places in the names above. */
function bins(path, box) {
  const e = Grade.ellipseOf(path);
  return [class3(e.a / Math.min(box.w, box.h), SPLIT.span), 3 + class3(e.b / e.a, SPLIT.round), 6 + (sector(e.rot, 4) + 2) % 4];
}
const lying = want => heading((want[2] - 6 + 2) % 4); // the long axis is square to the short one

/* A cube of half-width 1 seen by a real camera, and the circle inscribed in one face.
 * Higher levels: stronger perspective, more foreshortened faces, and from 4 up it tumbles. */
function cube(level, want) {
  const D = 9 - 0.5 * level; // how square on a face is seen is how round its circle looks
  const [lo, hi] = [[0.42 - 0.028 * level, 0.52], [0.57, 0.73], [0.77, 0.95]][want[1] - 3];
  const see = p => ({ x: p[0] / p[2], y: p[1] / p[2] });
  let best, close = 0;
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
    const found = { faces: [f, ...faces.filter(g => g !== f)].map(square), // the shaded face comes first
      touch: [[1, 0], [0, 1], [-1, 0], [0, -1]].map(p => see(f.at(...p))),
      circle: Array.from({ length: 181 }, (_, i) => see(f.at(Math.cos(i * Math.PI / 90), Math.sin(i * Math.PI / 90)))) };
    const e = Grade.ellipseOf(found.circle.map(p => ({ x: p.x * 1000, y: p.y * 1000 })));
    const good = (class3(e.b / e.a, SPLIT.round) + 3 === want[1] ? 2 : 0) + ((sector(e.rot, 4) + 2) % 4 + 6 === want[2] ? 1 : 0);
    if (!best || good > close) { best = found; close = good; }
    if (good === 3) break;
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

/* Two lines that would meet somewhere, on the page or off it, and a dot. The lines always stop well
 * short of the point. Everything is laid out along the way to it: u runs toward the point, and y1,
 * y2 and y3 are where the two lines and the one through the dot cross the middle of the space used. */
function vanish(level, want, box) {
  const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 }, inside = p => p.x > box.x + 6 && p.x < box.x + box.w - 6 && p.y > box.y + 6 && p.y < box.y + box.h - 6;
  let spare;
  for (let tries = 0; tries < 4000; tries++) {
    const turn = -(want[1] - 2) * Math.PI / 2 + rand(-1, 1) * (0.06 + 0.04 * level), ux = Math.cos(turn), uy = Math.sin(turn);
    const reach = Math.min(innerSpan(box.w, ux), innerSpan(box.h, uy)), side = Math.min(innerSpan(box.w, uy), innerSpan(box.h, ux)); // from the middle to the edge, along and across
    const far = reach * rand(0.5, 2.6), shift = rand(-0.4, 0.4) * side; // how far off the point is, and how far to one side
    const lo = -0.95 * reach, hi = Math.min(0.95 * reach, far - 0.3 * reach), mid = (lo + hi) / 2;
    const at = (y, u) => { const k = (far - u) / (far - mid), across = shift + y * k; return { x: c.x + ux * u - uy * across, y: c.y + uy * u + ux * across }; };
    const v = at(0, far), H = side * 0.86, gap = H * rand(0.45, want[0] ? 0.8 : 1.5), flip = pick([-1, 1]);
    let y1, y2, y3;
    if (want[0]) { const past = gap * rand(0.35 + 0.05 * level, 0.6 + 0.12 * level); y1 = rand(-H, H - gap - past); y2 = y1 + gap; y3 = y2 + past; } // carried on beyond the second line
    else { y1 = rand(-H, H - gap); y2 = y1 + gap; y3 = y1 + gap * rand(0.22, 0.78); }
    const long = Math.min(reach * (1.15 - 0.045 * level), 0.85 * (hi - lo)), seg = y => { const a = rand(lo, hi - long); return [at(y * flip, a), at(y * flip, a + long)]; };
    const lines = [seg(y1), seg(y2)], u = rand(lo + 0.3 * reach, Math.min(hi - 0.1 * reach, 0.35 * reach)), p = at(y3 * flip, u), room = reach * 0.4, path = [at(y3 * flip, u - room), at(y3 * flip, u + room)];
    const t = { lines, aim: { p, v }, path };
    if (![...lines.flat(), ...path].every(inside)) continue;
    spare = spare || t;
    if (Math.atan2(y2 - y1, far - mid) < 0.07) continue; // too close to parallel to tell
    return t;
  }
  return spare || { lines: [[{ x: box.x, y: c.y - 60 }, { x: c.x, y: c.y - 50 }], [{ x: box.x, y: c.y + 60 }, { x: c.x, y: c.y + 50 }]], aim: { p: c, v: { x: c.x + box.w, y: c.y } }, path: [{ x: c.x - 80, y: c.y }, { x: c.x + 80, y: c.y }] };
}
const innerSpan = (size, part) => Math.abs(part) < 1e-3 ? 1e9 : size / 2 / Math.abs(part);

const inset = (b, d) => ({ x: b.x + d, y: b.y + d, w: b.w - 2 * d, h: b.h - 2 * d });

/* Gives a path a thickness that swells and narrows, more often at higher levels. With an
 * even width given, it stays at that all the way: one tilt, held. */
function ribbon(level, path, even) {
  const knots = level < 3 ? 2 : level < 6 ? 3 : level < 8 ? 4 : 5, first = pick([0, 1]);
  const w = Array.from({ length: knots }, (_, i) => even ? even : (i + first) % 2 ? rand(0.75, 1) * (17 + 0.7 * level) * Math.min(1, 0.6 + 0.08 * level) : rand(4.7, 6.2) - 0.22 * level); // thin starts where a normal grip can reach it; the first swells are smaller, as their lines are short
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
  return { path, width, hints: [] };
}

/* How long the weighted strokes are at each level, as a share of the page. Level 4 starts short
 * again, since that is where the thickness begins to change along the way. */
const REACH = { line: [0, 0.3, 0.4, 0.5, 0.28, 0.38, 0.56, 0.65, 0.74, 0.83, 0.92], curve: [0, 0.185, 0.22, 0.255, 0.17, 0.21, 0.3, 0.35, 0.4, 0.45, 0.5] };

/* Levels 1 to 3 hold a single width, from a wider choice each time; then the swells begin. */
const weighted = (level, path) => level < 4 ? ribbon(level, path, rand(5, 8 + 4 * level)) : ribbon(level - 3, path);

const DRILLS = {
  line: {
    name: 'Lines', how: 'Join the dots in one stroke, the way the arrow points.',
    make(level, box, dir) {
      const L = Math.min(box.w, box.h * 1.6) * [0, 0.2, 0.25, 0.31, 0.37, 0.44, 0.52, 0.61, 0.71, 0.82, 0.95][level] * rand(0.85, 1), t = heading(dir);
      const { path } = place([{ x: 0, y: 0 }, { x: L * Math.cos(t), y: L * Math.sin(t) }], box);
      return { path, slack: [0, 1.7, 1.6, 1.5, 1.4, 1.3, 1.2, 1.1][level] || 1, hints: path }; // short lines get a little extra room, as short curves do
    },
  },
  ellipse: {
    name: 'Ellipses', how: 'Follow the ellipse. More than one lap is fine.',
    make(level, box, want) {
      const a0 = Math.min(box.w, box.h) * span(want[0], level), b0 = a0 * round(want[1] - 3, level), rot = lying(want);
      const at = (a, b, t) => ({ x: a * Math.cos(t) * Math.cos(rot) - b * Math.sin(t) * Math.sin(rot),
        y: a * Math.cos(t) * Math.sin(rot) + b * Math.sin(t) * Math.cos(rot) });
      const r = place(Array.from({ length: 181 }, (_, i) => at(a0, b0, i * Math.PI / 90)), box);
      return { path: r.path, closed: true, hints: [0, 45, 90, 135].map(i => r.path[i]) };
    },
  },
  circle: {
    name: 'Circles', how: 'Draw a perfect circle around the dot. The arrow lies on it and shows which way to go.',
    make(level, box, want) {
      const r = Math.min(box.w, box.h) * span(want[0], level), all = Grade.ellipsePath({ x: 0, y: 0, a: r, b: r, rot: 0 });
      const { path } = place(all, box), c = { x: path[0].x - r, y: path[0].y, r, clockwise: want[1] === 3 };
      return { path, closed: true, hidden: true, circle: c, bins: want.slice(), slack: 1.25 - 0.03 * level, hints: [] };
    },
  },
  curve: {
    name: 'Curves', how: 'Follow the curve in one stroke, the way the arrow points.',
    make(level, box, dir) {
      const pts = wave(level, (box.w + box.h) * [0, 0.16, 0.21, 0.265, 0.32, 0.375, 0.43, 0.49, 0.56, 0.64, 0.75][level], dir);
      const { path } = place(pts, box), n = 4 + Math.ceil(level / 2);
      // the first ones are short, and room for error goes by size, so allow a little extra there
      return { path, slack: [0, 2.4, 2, 1.65, 1.4, 1.2, 1.1][level] || 1, hints: Array.from({ length: n + 1 }, (_, i) => path[Math.round(i * 240 / n)]) };
    },
  },
  weight: {
    name: 'Weighted lines', how: 'Fill the ribbon in one stroke. Tilt for thick, upright for thin.',
    make(level, box, dir) {
      const b = inset(box, 16), L = Math.min(b.w, b.h * 1.4) * REACH.line[level];
      const t = heading(dir);
      const path = place(Array.from({ length: 241 }, (_, i) => ({ x: L * i / 240 * Math.cos(t), y: L * i / 240 * Math.sin(t) })), b).path;
      return weighted(level, path);
    },
  },
  weightcurve: {
    name: 'Weighted curves', how: 'Fill the ribbon in one stroke. Your mark is widest when you draw across the way the pencil leans.',
    make(level, box, dir) {
      const b = inset(box, 16);
      const path = place(wave(level, (b.w + b.h) * REACH.curve[level], dir), b).path;
      return weighted(level, path);
    },
  },
  cube: {
    name: 'Cube circles', how: 'Draw the circle that lies on the shaded face, touching all four edges.',
    make(level, box, want) {
      const c = cube(level, want), page = Math.min(box.w, box.h);
      const all = [...c.faces.flat(), ...c.touch, ...c.circle];
      const xs = all.map(p => p.x), ys = all.map(p => p.y);
      const e = Grade.ellipseOf(c.circle.map(p => ({ x: p.x * 1000, y: p.y * 1000 }))); // as big as asked, if the cube still fits
      const s = Math.min(page * span(want[0], level) / e.a * 1000, page * 0.94 / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)));
      const { path } = place(all.map(p => ({ x: p.x * s, y: p.y * s })), box), nf = c.faces.length * 4;
      return { path: path.slice(nf + 4), closed: true, hidden: true, slack: 1.7, hints: [],
        faces: c.faces.map((_, i) => path.slice(i * 4, i * 4 + 4)), touch: path.slice(nf, nf + 4) };
    },
  },
  vanish: {
    name: 'Vanishing points', how: 'Draw a line through the dot that would meet the other two at the same point.',
    make(level, box, want) { return { ...vanish(level, want, box), hidden: true, bins: want.slice(), sharp: 1.03 - 0.03 * level, hints: [] }; },
  },
  copy: { // see copy.js
    name: 'Copy a shape', how: '',
    make(level, box, want) {
      const t = Copy.make(level, want, box), f = t.to, corners = [{ x: f.x, y: f.y }, { x: f.x + f.w, y: f.y }, { x: f.x + f.w, y: f.y + f.h }, { x: f.x, y: f.y + f.h }];
      const how = 'Copy the shape into the empty frame, ' + (t.scale === 1 ? 'the same size and in the same place.' : `which is ${t.scale < 1 ? 'smaller' : 'larger'}: scale the shape and the space around it to match.`);
      return { copy: t, sheet: true, hidden: true, corners, path: corners, bins: want.slice(), how: how + ' Light construction lines are fine.', hints: [] };
    },
  },
  mirror: { // see mirror.js
    name: 'Mirror', how: '',
    make(level, box, want) {
      const t = Mirror.make(level, want, box);
      return { mirror: t, sheet: true, hidden: true, corners: t.corners, path: t.corners, bins: want.slice(), how: `Draw the mirror image on the ${t.side < 0 ? 'right' : 'left'} of the dashed line. Light construction lines are fine.`, hints: [] };
    },
  },
  tone: { // shading, see gradient.js
    name: 'Gradients', how: 'Shade a smooth change from one tone to the other, and keep it even across. Build it up in light layers.',
    make(level, box, want) {
      const t = Gradient.make(level, want, box), corners = [{ x: t.x, y: t.y }, { x: t.x + t.w, y: t.y }, { x: t.x + t.w, y: t.y + t.h }, { x: t.x, y: t.y + t.h }];
      return { tone: t, sheet: true, hidden: true, corners, path: corners, bins: want.slice(), hints: [] };
    },
  },
  letter: { // broad-pen lettering, see letters.js
    name: 'Letters', how: '',
    make(level, box, want) {
      const t = Letters.make(level, want, box), corners = [{ x: t.left, y: t.top }, { x: t.left + t.w, y: t.top }, { x: t.left + t.w, y: t.top + t.h }, { x: t.left, y: t.top + t.h }];
      return { letters: t, sheet: true, hidden: true, corners, path: corners, bins: want.slice(), hints: [],
        how: 'Write over the pale letter. Hold one steady tilt and let the direction of the stroke make it thick or thin. These letters were made by a pen leaning ↗ or ↙.' };
    },
  },
  box: { // graded when you press Done, see sketch.js
    name: 'Cubes', how: '',
    make(level, box, want) {
      const c = Sketch.cube(level, want, box);
      const how = level < 4 ? `Draw the ${c.missing.length} missing edges of this cube.` : level === 4 || level === 5 ? 'A corner of this cube is missing. Find it and draw its edges.'
        : level === 6 ? 'Two corners of this cube are missing. Find them and draw their edges.' : level < 9 ? 'One face and one edge going back. Draw the rest of the cube.' : 'The three edges at the nearest corner. Draw the rest of the cube.';
      return { ...c, sheet: true, hidden: true, path: c.corners, bins: want.slice(), how: how + ' Light construction lines are fine.', hints: [] };
    },
  },
};

/* dir: 0..7 for strokes. For ellipses, the three groups wanted, see bins. */
function make(kind, level, box, dir = SORTS[kind] ? SORTS[kind].groups.map(g => g[1]) : 0) {
  const t = DRILLS[kind].make(level, box, dir), xs = t.path.map(p => p.x), ys = t.path.map(p => p.y);
  // a curve goes several ways: how much of it goes each way
  if (kind === 'curve' || kind === 'weightcurve') t.mix = Grade.shares(Grade.headings(Grade.evenly(t.path, 240)));
  return { kind, ...t, dir, bins: t.bins || (t.closed ? bins(t.path, box) : null), length: Grade.lengthOf(t.path),
    size: Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) };
}
const ways = kind => SORTS[kind] ? SORTS[kind].names.length : 8;
root.Drills = { DRILLS, make, ways, SORTS, sector, lean: Math.PI / 4 }; // lean: which way the pencil was last tilted
})(typeof window === 'undefined' ? globalThis : window);
