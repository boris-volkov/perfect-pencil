/* The map: all that is drawn, small, and a frame around the part the window shows. */
(function (root) {
'use strict';
const N = 7, SIZE = 480; // numbers to a stamp, and the longest side of the small picture, in pixels
let picture = null, of = '';

/* Every stroke as a line of about its own width and tone. Made again only when the drawing changes. */
function small(strokes, b) {
  const k = SIZE / Math.max(b.x1 - b.x0, b.y1 - b.y0, 1), c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = Math.max(1, Math.ceil((b.x1 - b.x0) * k)); c.height = Math.max(1, Math.ceil((b.y1 - b.y0) * k)); g.lineCap = g.lineJoin = 'round';
  for (const { data } of strokes) {
    const n = data.length / N; if (!n) continue;
    const mid = (n >> 1) * N, id = data[mid + 5] < 0 ? Pencil.PENCILS.findIndex(p => p.name === 'White') : Math.floor(data[mid + 5] / 2), flow = data[mid + 5] < 0 ? -data[mid + 5] : data[mid + 5] - 2 * id;
    g.globalCompositeOperation = id === Pencil.ERASER ? 'destination-out' : 'source-over'; g.strokeStyle = `rgb(${Pencil.PENCILS[id].color})`;
    g.globalAlpha = Math.min(1, 0.35 + 1 - (1 - flow) ** 5); g.lineWidth = Math.max(0.9, 2 * Math.sqrt(data[mid + 2] * data[mid + 3]) * k);
    g.beginPath(); let x = 1e9, y = 1e9;
    for (let i = 0; i < n; i++) { const u = (data[i * N] - b.x0) * k, v = (data[i * N + 1] - b.y0) * k, first = i === 0; if (!first && i < n - 1 && Math.abs(u - x) + Math.abs(v - y) < 1.5) continue; g[first ? 'moveTo' : 'lineTo'](u, v); x = u; y = v; }
    g.stroke();
  }
  return c;
}

function draw(canvas, engine) {
  const d = devicePixelRatio || 1, W = canvas.clientWidth, H = canvas.clientHeight, { strokes, cam, w, h } = engine; if (!W) return;
  const b = engine.bounds(), any = b && b.x1 > b.x0, name = strokes.length + ':' + (strokes.length ? strokes[strokes.length - 1].id : '') + (any ? [b.x0, b.y0, b.x1, b.y1].map(Math.round) : '');
  if (name !== of) { picture = any ? small(strokes, b) : null; of = name; }
  if (canvas.width !== Math.round(W * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); }
  const x0 = any ? Math.min(b.x0, cam.x) : cam.x, y0 = any ? Math.min(b.y0, cam.y) : cam.y, x1 = any ? Math.max(b.x1, cam.x + w) : cam.x + w, y1 = any ? Math.max(b.y1, cam.y + h) : cam.y + h;
  const k = Math.min((W - 16) / (x1 - x0), (H - 16) / (y1 - y0)), ox = (W - (x1 - x0) * k) / 2 - x0 * k, oy = (H - (y1 - y0) * k) / 2 - y0 * k;
  const g = canvas.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
  g.fillStyle = `rgb(${Pencil.PAPER})`; g.fillRect(0, 0, W, H); g.fillStyle = 'rgb(255 255 255 / .35)'; g.fillRect(ox + cam.x * k, oy + cam.y * k, w * k, h * k); // the part in sight is lighter
  if (picture) { g.imageSmoothingQuality = 'high'; g.drawImage(picture, ox + b.x0 * k, oy + b.y0 * k, (b.x1 - b.x0) * k, (b.y1 - b.y0) * k); }
  g.strokeStyle = '#b8141e'; g.lineWidth = 2; g.strokeRect(ox + cam.x * k, oy + cam.y * k, w * k, h * k);
}

root.Minimap = { draw };
})(typeof window === 'undefined' ? globalThis : window);
