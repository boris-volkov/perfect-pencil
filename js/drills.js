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

const DRILLS = {
  line: {
    name: 'Lines', how: 'Join the two dots in one stroke.',
    make(level, box) {
      const L = Math.min(box.w, box.h * 1.6) * (0.35 + 0.06 * level) * rand(0.85, 1), t = rand(0, Math.PI);
      const { path } = place([{ x: 0, y: 0 }, { x: L * Math.cos(t), y: L * Math.sin(t) }], box);
      return { path, hints: path };
    },
  },
  ellipse: {
    name: 'Ellipses', how: 'Follow the ellipse. More than one lap is fine.',
    make(level, box) {
      const a0 = Math.min(box.w, box.h) * (0.18 + 0.026 * level) * rand(0.85, 1);
      const b0 = a0 * rand(Math.max(0.2, 0.75 - 0.06 * level), 0.92 - 0.04 * level);
      const rot = rand(-1, 1) * Math.PI / 2 * Math.min(1, level / 5);
      const at = (a, b, t) => ({ x: a * Math.cos(t) * Math.cos(rot) - b * Math.sin(t) * Math.sin(rot),
        y: a * Math.cos(t) * Math.sin(rot) + b * Math.sin(t) * Math.cos(rot) });
      const r = place(Array.from({ length: 181 }, (_, i) => at(a0, b0, i * Math.PI / 90)), box);
      return { path: r.path, closed: true, cx: r.dx, cy: r.dy, a: a0 * r.k, b: b0 * r.k, rot,
        hints: [0, 45, 90, 135].map(i => r.path[i]) };
    },
  },
  curve: {
    name: 'Curves', how: 'Follow the curve in one stroke.',
    make(level, box) {
      const L = (box.w + box.h) * (0.3 + 0.045 * level), waves = 0.5 + level * 0.17, dir = rand(0, 6.28);
      const w1 = rand(0.8, 1.2) * waves, a1 = pick([-1, 1]) * rand(0.6, 0.75 + 0.06 * level), p1 = rand(0, 6.28);
      const a2 = level > 3 ? rand(0, 0.05 * level) : 0, p2 = rand(0, 6.28);
      let x = 0, y = 0; const pts = [{ x, y }];
      for (let i = 1; i <= 240; i++) {
        const s = i / 240, th = dir + a1 * Math.sin(6.28 * w1 * s + p1) + a2 * Math.sin(6.28 * w1 * 1.9 * s + p2);
        x += Math.cos(th) * L / 240; y += Math.sin(th) * L / 240; pts.push({ x, y });
      }
      const { path } = place(pts, box), n = 4 + Math.ceil(level / 2);
      return { path, hints: Array.from({ length: n + 1 }, (_, i) => path[Math.round(i * 240 / n)]) };
    },
  },
};

function make(kind, level, box) {
  const t = DRILLS[kind].make(level, box), xs = t.path.map(p => p.x), ys = t.path.map(p => p.y);
  return { kind, ...t, length: Grade.lengthOf(t.path),
    size: Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) };
}
root.Drills = { DRILLS, make };
})(typeof window === 'undefined' ? globalThis : window);
