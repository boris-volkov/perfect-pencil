/* Broad-pen lettering. A tilted lead is long one way and narrow the other, like the edge of a broad pen,
 * so its strokes go thick and thin by themselves as they change direction.
 *
 * GRADING compares areas. Every spot of the letter that is bare and every spot of lead outside
 * it counts, and counts more the further it is from the outline: a ragged edge costs little, a
 * missing stroke or a wrong one a lot. How dark the page is comes from the page itself, so the
 * number of strokes, their order and any erasing are up to you.
 */
(function (root) {
'use strict';

const LETTERS = {
  AREA: 0.28,   // bare plus spilled, as a share of the letter, that scores 37; higher = kinder
  EDGE: 4,      // px from the outline at which a mistake counts in full
  SOLID: 0.5,   // lead this dark next to your darkest covers the page
  FLOW: 0.2,    // flow's share of the total
};
/* The two hands. scale evens out how large they look at the same size. */
const HANDS = {
  round: { name: 'Fondamento', family: 'Perfect Pencil Round', scale: 1 },
  black: { name: 'Old English', family: 'Perfect Pencil Black', scale: 1.14 },
};
const EM = [0, 200, 180, 160, 180, 160, 160, 145, 145, 130, 115]; // letter size by level, px
const WORDS = [ // by the strokes they are made of: straight, round, slanted
  { one: 'i l m n u r t', two: 'in il un nu ti mu lu im rt', few: 'mint unit turn until null lint', word: 'minimum trillium tumult' },
  { one: 'a b c d e h o p q', two: 'ab ch do ed pe ho be oc ad', few: 'echo abode cheap bead peach deep', word: 'cadence decoded beached poached' },
  { one: 's v w g z f k x y', two: 'sk gy vs zy wy fs xy', few: 'wavy sky fizz swig gypsy foxy', word: 'sylvan wizard foxglove zigzag' },
];
const pick = a => a[Math.random() * a.length | 0];
const font = (em, hand) => `${em}px "${HANDS[hand].family}"`;

const ready = (async () => {
  if (typeof document === 'undefined') return false;
  try {
    for (const hand in HANDS) document.fonts.add(await new FontFace(HANDS[hand].family, Uint8Array.from(atob(window.LETTERFONTS[hand]), c => c.charCodeAt(0)).buffer).load());
    return true;
  } catch (e) { return false; }
})();

const pad = () => { const c = document.createElement('canvas'); return c.getContext('2d', { willReadFrequently: true }); };
let last = '';
function make(level, want, box, hand = Letters.hand) {
  const list = WORDS[want[0]], all = list[level < 4 ? 'one' : level < 6 ? 'two' : level < 8 ? 'few' : 'word'].split(' ');
  let text; do text = pick(all); while (text === last); last = text;
  if (level > 8) text = text[0].toUpperCase() + text.slice(1);
  const g = pad(); let em = EM[level] * HANDS[hand].scale, m;
  const size = () => { g.font = font(em, hand); m = g.measureText(text); return { l: m.actualBoundingBoxLeft, r: m.actualBoundingBoxRight, u: m.actualBoundingBoxAscent, d: m.actualBoundingBoxDescent }; };
  let s = size(); const fits = Math.min(1, (box.w - 40) / (s.l + s.r), (box.h - 40) / (s.u + s.d));
  if (fits < 1) { em *= fits; s = size(); }
  const w = s.l + s.r, h = s.u + s.d, x = box.x + 20 + (box.w - 40 - w) * (0.25 + 0.5 * Math.random()), y = box.y + 20 + (box.h - 40 - h) * (0.25 + 0.5 * Math.random());
  g.font = font(em, hand); const xHeight = g.measureText('n').actualBoundingBoxAscent;
  return { text, hand, em, x: x + s.l, y: y + s.u, xHeight, left: x, top: y, w, h };
}

/* Distance in px to the nearest spot where `on` differs, by two sweeps across the area. */
function away(on, w, h) {
  const d = new Float32Array(w * h).fill(1e6), D = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if ((x && on[i] !== on[i - 1]) || (x < w - 1 && on[i] !== on[i + 1]) || (y && on[i] !== on[i - w]) || (y < h - 1 && on[i] !== on[i + w])) d[i] = 0.5;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; let v = d[i];
    if (x) v = Math.min(v, d[i - 1] + 1); if (y) { v = Math.min(v, d[i - w] + 1); if (x) v = Math.min(v, d[i - w - 1] + D); if (x < w - 1) v = Math.min(v, d[i - w + 1] + D); } d[i] = v; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + 1); if (y < h - 1) { v = Math.min(v, d[i + w] + 1); if (x < w - 1) v = Math.min(v, d[i + w + 1] + D); if (x) v = Math.min(v, d[i + w - 1] + D); } d[i] = v; }
  return d;
}

const place = (x, y, w, h) => { // in words, where in the letter
  const v = y / h < 0.36 ? 'top' : y / h > 0.64 ? 'bottom' : '', u = x / w < 0.36 ? 'left' : x / w > 0.64 ? 'right' : '';
  return v || u ? `at the ${[v, u].filter(Boolean).join(' ')}` : 'in the middle';
};

/* strokes: the samples of every pencil stroke. dark(x, y): how dark exactly that spot of the page is. */
function grade(strokes, t, dark) {
  const L = LETTERS, M = 40, x0 = Math.floor(t.left - M), y0 = Math.floor(t.top - M), w = Math.ceil(t.w + 2 * M), h = Math.ceil(t.h + 2 * M);
  const g = pad(); g.canvas.width = w; g.canvas.height = h; g.font = font(t.em, t.hand); g.fillText(t.text, t.x - x0, t.y - y0);
  const px = g.getImageData(0, 0, w, h).data, on = new Uint8Array(w * h), tone = new Float32Array(w * h), inked = [];
  let area = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, v = dark(x0 + x + 0.5, y0 + y + 0.5);
    area += on[i] = px[i * 4 + 3] > 127 ? 1 : 0; tone[i] = v; if (v > 0.06) inked.push(v);
  }
  if (inked.length < 0.03 * area) return { reject: 'Write the letter first, then press Done.' };
  inked.sort((a, b) => a - b); const full = L.SOLID * inked[Math.floor(inked.length * 0.95)];
  const far = away(on, w, h), wrong = new Float32Array(w * h); let bare = 0, spill = 0, bx = 0, by = 0, sx = 0, sy = 0, plainBare = 0, plainSpill = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, ink = Math.min(1, Math.max(0, tone[i] - 0.05) / Math.max(0.03, full - 0.05)), miss = on[i] ? 1 - ink : ink, c = miss * Math.min(1, far[i] / L.EDGE);
    wrong[i] = on[i] ? -miss : miss;
    if (on[i]) { bare += c; bx += c * x; by += c * y; plainBare += miss; } else { spill += c; sx += c * x; sy += c * y; plainSpill += miss; }
  }
  const accuracy = 100 * Math.exp(-(((bare + spill) / area / L.AREA) ** 1.25));
  // flow: hesitations only. The pen lifts and turns as the letter needs
  let flowed = 0, long = 0, stops = 0, count = 0;
  for (const raw of strokes) for (const p of Sketch.pieces(raw.map(q => ({ ...q, x: q.mx ?? q.x, y: q.my ?? q.y })))) {
    const n = Grade.lengthOf(p); if (n < 25) continue;
    const r = Grade.grade(p.map(({ mx, my, ...q }) => q), { kind: 'curve', path: Grade.evenly(p, 60), length: n, size: n }); if (r.reject) continue;
    flowed += r.continuity * n; long += n; count++; stops += r.dips.length;
  }
  const flow = long ? flowed / long : 100, score = Math.round(accuracy ** (1 - L.FLOW) * flow ** L.FLOW);
  const a = -(1 - L.FLOW) * Math.log(Math.max(0.5, accuracy) / 100), f = -L.FLOW * Math.log(Math.max(0.5, flow) / 100), all = a + f || 1;
  const share = v => `${Math.round(v / area * 100)}%`, at = (x, y, v) => place(x / v - M, y / v - M, t.w, t.h);
  const note = bare + spill < 0.04 * area ? 'Clean, inside and out.' : bare > spill ? `${share(plainBare)} of the letter is bare, mostly ${at(bx, by, bare)}.` : `Lead outside the letter, ${share(plainSpill)} of the letter\u2019s size, mostly ${at(sx, sy, spill)}.`;
  return { sheet: true, score, accuracy, flow, note, wrong: { data: wrong, x: x0, y: y0, w, h }, bare: plainBare / area, spill: plainSpill / area,
    cost: { lost: { accuracy: (100 - score) * a / all, flow: (100 - score) * f / all, thickness: 0 } },
    flowNote: !count ? '' : stops ? `${stops} hesitation${stops > 1 ? 's' : ''} in ${count} stroke${count > 1 ? 's' : ''}.` : 'No hesitations.' };
}

function draw(g, t, color) { // a pale letter to write over, between its writing lines
  g.save(); g.strokeStyle = g.fillStyle = color; g.lineWidth = 1; g.globalAlpha = 0.35;
  for (const y of [t.y, t.y - t.xHeight]) { g.beginPath(); g.moveTo(t.left - 30, y); g.lineTo(t.left + t.w + 30, y); g.stroke(); }
  g.globalAlpha = 0.22; g.font = font(t.em, t.hand); g.fillText(t.text, t.x, t.y); g.restore();
}
function drawWrong(g, r) { // lead outside in red, bare spots in blue
  const { data, x, y, w, h } = r.wrong, c = pad(); c.canvas.width = w; c.canvas.height = h;
  const im = c.createImageData(w, h);
  data.forEach((v, i) => { const [r, g, b] = v > 0 ? [184, 20, 30] : [38, 72, 107]; im.data[i * 4] = r; im.data[i * 4 + 1] = g; im.data[i * 4 + 2] = b; im.data[i * 4 + 3] = Math.abs(v) < 0.25 ? 0 : 150 * Math.abs(v); });
  c.putImageData(im, 0, 0); g.drawImage(c.canvas, x, y, w, h);
}

const Letters = root.Letters = { hand: 'round', LETTERS, WORDS, HANDS, ready, make, grade, draw, drawWrong };
})(typeof window === 'undefined' ? globalThis : window);
