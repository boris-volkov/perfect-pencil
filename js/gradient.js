/* Gradients. A rectangle with a tone at each end; you shade the change between them.
 *
 * TONE is how dark the page looks, 0 for bare paper to 1 for black, averaged over small squares so
 * that paper grain does not count.
 * SMOOTHNESS  follows the average tone from one end to the other. It should change by the same
 *             amount all the way: no plateau, no jump, no bands, and it should meet both ends.
 * EVENNESS    looks across, where the tone should not change at all: streaks, blotches, bare spots.
 */
(function (root) {
'use strict';

const TONES = {
  TREND: 0.22,  // how far off the even change, as a share of the whole range, that scores 37
  BANDS: 0.1,   // the same for bands and jumps, which the eye picks out more easily
  EVEN: 0.085,  // difference in tone across that scores 37
  SHARE: 0.6,   // smoothness' share of the total
};
const CELL = 8, STRIP = 48; // px: the squares tone is averaged over, and the width of the given tones
const RANGES = [[0.1, 0.42], [0.34, 0.7], [0.08, 0.7]]; // light, dark, full
const LONG = [0, 240, 280, 320, 360, 400, 440, 480, 530, 580, 640], WIDE = [0, 120, 130, 145, 160, 175, 190, 205, 220, 240, 260]; // by level
const rand = (a, b) => a + Math.random() * (b - a);

/* want: [range 0..2, 3 + the side that is dark: right, top, left, bottom] */
function make(level, want, box) {
  const side = want[1] - 3, upright = side % 2 === 1, [lo, hi] = RANGES[want[0]], slip = () => rand(-0.03, 0.03);
  let long = LONG[level], wide = WIDE[level];
  const k = Math.min(1, (box.w - 20) / (upright ? wide : long + 2 * STRIP), (box.h - 20) / (upright ? long + 2 * STRIP : wide));
  long = Math.round(long * k / CELL) * CELL; wide = Math.round(wide * k / CELL) * CELL;
  const w = upright ? wide : long + 2 * STRIP, h = upright ? long + 2 * STRIP : wide;
  const x = Math.round(box.x + (box.w - w) * rand(0.25, 0.75)), y = Math.round(box.y + (box.h - h) * rand(0.25, 0.75));
  const light = Math.max(0.05, lo + slip()), dark = hi + slip(), first = side === 0 || side === 3 ? light : dark, last = side === 0 || side === 3 ? dark : light; // first is at the left or top
  const strips = upright ? [{ x, y, w, h: STRIP }, { x, y: y + h - STRIP, w, h: STRIP }] : [{ x, y, w: STRIP, h }, { x: x + w - STRIP, y, w: STRIP, h }];
  return { upright, long, wide, x, y, w, h, first, last, strips, inner: upright ? { x, y: y + STRIP, w, h: long } : { x: x + STRIP, y, w: long, h } };
}

/* The two given tones, as pencil marks. */
const lead = t => { const a = [Pencil.patch(t.strips[0], t.first), Pencil.patch(t.strips[1], t.last)], d = new Float32Array(a[0].length + a[1].length); d.set(a[0]); d.set(a[1], a[0].length); return d; };
/* What they really came out as, which is what counts. */
function measure(t, dark) {
  const mean = r => { let s = 0, n = 0; for (let y = r.y + 8; y < r.y + r.h - 8; y += 2) for (let x = r.x + 8; x < r.x + r.w - 8; x += 2) { s += dark(x + 0.5, y + 0.5); n++; } return s / n; };
  t.A = mean(t.strips[0]); t.B = mean(t.strips[1]);
}

const rms = a => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
function soften(v, width) { // running average with a soft edge; past the ends, the end value
  const r = Math.ceil(3 * width); return v.map((_, i) => { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const w = Math.exp(-0.5 * (k / width) ** 2); s += w * v[Math.max(0, Math.min(v.length - 1, i + k))]; n += w; } return s / n; });
}

function grade(t, dark) {
  // The outermost few px along both sides are left out: every hand-shaded edge is a little soft.
  const { inner: q, upright, A, B } = t, r = upright ? { ...q, x: q.x + CELL } : { ...q, y: q.y + CELL }, n = Math.round(t.long / CELL), m = Math.round(t.wide / CELL) - 2, range = Math.abs(B - A) || 0.1, C = TONES;
  // cell[i][j]: i along the change, j across it
  const cell = Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => {
    let s = 0; const x0 = r.x + (upright ? j : i) * CELL, y0 = r.y + (upright ? i : j) * CELL;
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) s += dark(x0 + x + 0.5, y0 + y + 0.5);
    return s / (CELL * CELL);
  }));
  const want = i => A + (B - A) * (i + 0.5) / n, got = cell.map(c => c.reduce((s, v) => s + v, 0) / m);
  const off = got.map((v, i) => v - want(i)), slow = soften(off, 3.5), bands = off.map((v, i) => v - slow[i]), trend = rms(slow) / range, band = rms(bands) / range;
  // across: a little averaging with the neighbours, so that what is left is what the eye sees as uneven
  const near = (i, j) => { let s = 0, k = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const c = cell[i + a] && cell[i + a][j + b]; if (c === undefined) continue; const w = (2 - Math.abs(a)) * (2 - Math.abs(b)); s += w * (c - got[i + a]); k += w; } return s / k; };
  const across = cell.map((c, i) => c.map((_, j) => near(i, j))), uneven = rms(across.flat());
  const smooth = 100 * Math.exp(-(Math.hypot(trend / C.TREND, band / C.BANDS) ** 1.25)), even = 100 * Math.exp(-((uneven / C.EVEN) ** 1.25));
  const score = Math.round(smooth ** C.SHARE * even ** (1 - C.SHARE));
  const a = -C.SHARE * Math.log(Math.max(0.5, smooth) / 100), b = -(1 - C.SHARE) * Math.log(Math.max(0.5, even) / 100), all = a + b || 1;
  return { sheet: true, score, accuracy: smooth, flow: even, labels: ['Smooth', 'Even'], trend, band, uneven, cost: { lost: { accuracy: (100 - score) * a / all, flow: (100 - score) * b / all, thickness: 0 } },
    note: explain(t, smooth, even, slow, bands, trend / C.TREND > band / C.BANDS, across, n, m), flowNote: '',
    profile: { want: got.map((_, i) => want(i)), got, upright }, map: cell.map((c, i) => c.map((_, j) => slow[i] + across[i][j])) };
}

function explain(t, smooth, even, slow, bands, drift, across, n, m) {
  if (smooth > 88 && even > 90) return 'Smooth and even.';
  const top = a => a.reduce((b, v, i) => Math.abs(v) > Math.abs(a[b]) ? i : b, 0);
  const place = i => { const u = (i + 0.5) / n, d = t.B > t.A ? u : 1 - u; return d < 0.2 ? 'next to the light end' : d < 0.4 ? 'in the lighter half' : d < 0.6 ? 'in the middle' : d < 0.8 ? 'in the darker half' : 'next to the dark end'; };
  if (smooth <= even) {
    const i = top(drift ? slow : bands);
    return drift ? `Too ${slow[i] > 0 ? 'dark' : 'light'} ${place(i)}.` : `A ${bands[i] > 0 ? 'dark' : 'light'} band ${place(i)}.`;
  }
  let bi = 0, bj = 0; across.forEach((c, i) => c.forEach((v, j) => { if (Math.abs(v) > Math.abs(across[bi][bj])) { bi = i; bj = j; } }));
  const v = (bj + 0.5) / m, edge = v < 0.3 ? (t.upright ? 'left' : 'top') : v > 0.7 ? (t.upright ? 'right' : 'bottom') : '';
  return `Uneven across: a ${across[bi][bj] > 0 ? 'dark' : 'light'} patch ${place(bi)}${edge ? `, toward the ${edge} edge` : ''}.`;
}

function draw(g, t, color) {
  g.save(); g.strokeStyle = color; g.lineWidth = 1.5; g.strokeRect(t.x, t.y, t.w, t.h); g.restore();
}
function drawMap(g, t, r) { // red where it is too dark, blue where it is too light
  g.save(); r.map.forEach((c, i) => c.forEach((v, j) => {
    const k = Math.min(1, Math.max(0, Math.abs(v) - 0.03) / 0.15); if (!k) return;
    g.globalAlpha = 0.4 * k; g.fillStyle = v > 0 ? '#b8141e' : '#2f6fb0'; g.fillRect(t.inner.x + (t.upright ? j + 1 : i) * CELL, t.inner.y + (t.upright ? i : j + 1) * CELL, CELL, CELL);
  })); g.restore();
}
/* Two strips, the goal and yours, and under them the same thing as heights: the dashed line is the
 * goal, the solid one is yours, and the space between is colored as it is on the drawing. */
function graph(g, w, h, r) {
  const { want, got, upright } = r.profile, n = got.length, L = 42, W = w - L - 1, x = i => L + (i + 0.5) / n * W, paper = Pencil.PAPER, black = Pencil.PENCILS[0].color, most = 1 - black.reduce((a, b) => a + b) / paper.reduce((a, b) => a + b);
  const shade = v => `rgb(${paper.map((p, c) => Math.round(p + (black[c] - p) * Math.max(0, Math.min(1, v / most))))})`, ink = '#1c1d20';
  g.font = '500 13px Barlow, system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillStyle = ink;
  [['Goal', want, 0], ['Yours', got, 20]].forEach(([name, v, y]) => { g.fillStyle = ink; g.textAlign = 'left'; g.fillText(name, 0, y + 9); v.forEach((t, i) => { g.fillStyle = shade(t); g.fillRect(L + i / n * W, y, W / n + 0.7, 18); }); });
  const top = 46, foot = h - 21, high = Math.max(...want, ...got) + 0.04, low = Math.max(0, Math.min(...want, ...got) - 0.04), y = v => foot - (v - low) / (high - low) * (foot - top);
  g.strokeStyle = '#b9b1a4'; g.lineWidth = 1; g.beginPath(); g.moveTo(L + 0.5, top); g.lineTo(L + 0.5, foot + 0.5); g.lineTo(w, foot + 0.5); g.stroke();
  g.fillStyle = ink; g.textAlign = 'left'; g.fillText('dark', 0, top + 6); g.fillText('light', 0, foot - 6);
  for (let i = 0; i < n; i++) { const a = y(want[i]), b = y(got[i]); g.fillStyle = got[i] > want[i] ? '#b8141e' : '#2f6fb0'; g.globalAlpha = 0.45; const x0 = Math.round(L + i / n * W); g.fillRect(x0, Math.min(a, b), Math.round(L + (i + 1) / n * W) - x0, Math.abs(a - b)); }
  g.globalAlpha = 1; g.strokeStyle = ink; g.lineJoin = 'round';
  g.setLineDash([4, 4]); g.lineWidth = 1.5; g.beginPath(); want.forEach((v, i) => g[i ? 'lineTo' : 'moveTo'](x(i), y(v))); g.stroke(); g.setLineDash([]);
  g.lineWidth = 2; g.beginPath(); got.forEach((v, i) => g[i ? 'lineTo' : 'moveTo'](x(i), y(v))); g.stroke();
  g.textAlign = 'left'; g.fillStyle = ink; g.fillText(upright ? 'top' : 'left', L, h - 9); g.textAlign = 'right'; g.fillText(upright ? 'bottom' : 'right', w, h - 9);
}

root.Gradient = { TONES, make, lead, measure, grade, draw, drawMap, graph };
})(typeof window === 'undefined' ? globalThis : window);
