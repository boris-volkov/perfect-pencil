/* Wiring: pointer input, the two modes, saving. */
{
'use strict';
const $ = id => document.getElementById(id);
const { Engine, Stroke, contact, ink, drawTip } = Pencil;
const paper = $('paper'), marks = $('marks'), tipCanvas = document.querySelector('#tip canvas');
const RED = '#b8141e', GUIDE = '#26486b', LEAD = '#1c1d20';
let engine, mode = 'draw', chosen = 0;
const { ERASER } = Pencil, RACK = [0, 4, 1, 2, 3, ERASER]; // the order the pencils are shown in
try { chosen = Number(localStorage.getItem('perfect-pencil-lead') ?? (localStorage.getItem('perfect-pencil-white') === '1' ? 4 : 0)); } catch (e) {}
if (!Pencil.PENCILS[chosen]) chosen = 0;
const inHand = () => mode === 'draw' ? (pen.flip ? ERASER : chosen) : Practice.sheet && (pen.flip || Practice.rubbing) ? ERASER : 0; // practice is graded in black
document.documentElement.style.setProperty('--paper', `rgb(${Pencil.PAPER})`);

const toast = text => {
  $('toast').textContent = text; $('toast').classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').classList.remove('on'), 2600);
};

/* ---- saving the drawing (this browser only) --------------------------------- */
const store = { db: null, run(fn) { try { if (this.db) fn(this.db.transaction('strokes', 'readwrite').objectStore('strokes')); } catch (e) {} } };
const page = { strokes: [], redo: [], cleared: null, seq: 0, cam: { x: 0, y: 0 } }; // cam: which part of the page the window shows
try { const c = JSON.parse(localStorage.getItem('perfect-pencil-view')); if (c && isFinite(c.x) && isFinite(c.y)) page.cam = { x: +c.x, y: +c.y }; } catch (e) {}

function openStore() {
  try {
    const r = indexedDB.open('perfect-pencil', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('strokes', { keyPath: 'id' });
    r.onsuccess = () => {
      store.db = r.result;
      store.run(s => { s.getAll().onsuccess = e => {
        const saved = e.target.result;
        if (!saved.length || page.strokes.length || pen.active) return;
        page.strokes = saved; page.seq = saved[saved.length - 1].id;
       
        if (mode === 'draw') { engine.load(page.strokes, page.cam); buttons(); }
      }; });
    };
  } catch (e) { /* private browsing: the page just is not kept */ }
}

/* ---- event recorder (press D) ---------------------------------------------------------------
 * What the browser really sent, for working out why a mark went missing. */
const tiltOf = e => typeof e.altitudeAngle === 'number' ? `${Math.round(90 - e.altitudeAngle * 180 / Math.PI)}` : `${e.tiltX},${e.tiltY} (no angle)`;
const log = {
  lines: [], said: [], t: 0,
  add(e) {
    const kind = e.pointerType ? `${e.type.replace('pointer', '')} ${e.pointerType}` : e.type, hover = e.type === 'pointermove' && !pen.active && !(e.pressure > 0), last = this.lines[this.lines.length - 1];
    if (hover && last && last.hover) { last.n++; last.t1 = e.timeStamp; return; }
    const many = e.type === 'pointermove' && e.getCoalescedEvents ? e.getCoalescedEvents().length : 0, dt = Math.round(e.timeStamp - this.t); this.t = e.timeStamp;
    this.lines.push({ hover, n: 1, text: hover ? 'hover' : `+${String(dt).padStart(4)} ms  ${kind.padEnd(12)} ${Math.round(e.clientX ?? -1)},${Math.round(e.clientY ?? -1)}` + (e.pressure === undefined ? '' : `  p ${e.pressure.toFixed(2)}  btn ${e.button}/${e.buttons}` + (e.pointerType === 'pen' ? `  tilt ${tiltOf(e)}` : '')) + (many > 1 ? `  x${many}` : '') });
    if (this.lines.length > 220) this.lines.shift();
  },
  say(text) { this.lines.push({ text: '        -> ' + text }); },
  toggle() { if ($('log').hidden) this.show(); else $('log').hidden = true; },
  show() {
    const held = pen.held ? `First ${Math.round(pen.held.px)} px (${Math.round(pen.held.ms)} ms) of the last long stroke were held back.\n` : '';
    $('events').value = `${navigator.userAgent}\nscreen x${devicePixelRatio}, ${innerWidth} x ${innerHeight}\n${held}\n` + this.lines.map(l => l.hover ? `        hover x${l.n}` : l.text).join('\n');
    $('log').hidden = false; $('events').scrollTop = 1e9;
  },
};
for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'touchstart', 'mousedown', 'click', 'contextmenu'])
  paper.addEventListener(type, e => log.add(e), { capture: true, passive: true });

/* ---- settings ---------------------------------------------------------------------- */
const prefs = { tip: false, shadow: true, crosshair: true, records: true, map: false, dev: false };
try { Object.assign(prefs, JSON.parse(localStorage.getItem('perfect-pencil-settings') || '{}')); } catch (e) {}
function settings(open) {
  if ($('settings').hidden === !open) return;
  $('settings').hidden = !open; $('open-settings').setAttribute('aria-expanded', open);
  if (open) Records.count().then(n => { $('open-records').textContent = n ? `Records (${n})` : 'Records'; }, () => {});
}
$('open-settings').onclick = () => settings($('settings').hidden);
const wear = () => { document.body.classList.toggle('no-crosshair', !prefs.crosshair); document.body.classList.toggle('no-tip', !prefs.tip); document.body.classList.toggle('dev', prefs.dev); };
for (const key in prefs) {
  const box = $('set-' + key); if (!box) continue;
  box.checked = prefs[key];
  box.onchange = () => { prefs[key] = box.checked; wear(); try { localStorage.setItem('perfect-pencil-settings', JSON.stringify(prefs)); } catch (e) {} };
}
wear();

/* ---- pen -------------------------------------------------------------------------- */
const pen = { active: null, seen: false, shift: false, tilt: 35 * Math.PI / 180, pressure: 0.5, stale: true, over: null, firm: 0.5, flip: false };

function read(e) { // one pointer sample -> what the pencil needs
  const p = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  if (e.pointerType === 'pen') {
    p.pressure = e.pressure || 0;
    if (typeof e.altitudeAngle === 'number') { p.tilt = Math.PI / 2 - e.altitudeAngle; p.az = e.azimuthAngle; }
    else {
      const u = Math.tan((e.tiltX || 0) * Math.PI / 180), v = Math.tan((e.tiltY || 0) * Math.PI / 180);
      p.tilt = Math.atan(Math.hypot(u, v)); p.az = Math.atan2(v, u);
    }
    // Some pens stop reporting tilt once they touch, above all their eraser end. Exactly upright,
    // from a pen that was leaning a moment ago, means there is no reading: keep the last lean.
    const L = pen.lean, none = p.tilt < 0.002;
    if (!none) pen.lean = { tilt: p.tilt, az: p.az, t: p.t };
    else if (p.pressure > 0 && L && L.tilt > 0.1 && (pen.active ? pen.active.lent || p.t - L.t < 1500 : p.t - L.t < 1500)) { p.tilt = L.tilt; p.az = L.az; if (pen.active) pen.active.lent = true; }
  } else { // mouse and finger: invent a believable hand
    const a = pen.active;
    let v = 0;
    if (a && a.last) {
      const d = Math.hypot(p.x - a.last.x, p.y - a.last.y); a.run += d;
      a.v += (d / Math.max(1, p.t - a.last.t) - a.v) * 0.15; v = a.v;
    }
    p.pressure = Math.min(1, 0.4 + (a ? a.run : 40) / 60) * (0.58 - 0.16 * Math.min(1, v / 2.5));
    p.tilt = (pen.shift ? 70 : 35) * Math.PI / 180; p.az = Math.PI / 4;
  }
  return p;
}

/* Turning the stylus over puts the eraser in your hand. The browser only says so while it
 * touches, so a hovering pen is taken to be the end that touched last, until it goes away. */
const flip = on => { if (pen.flip !== on) { pen.flip = on; pen.stale = true; } };
const note = p => { pen.tilt = p.tilt; pen.pressure = p.pressure; };

paper.addEventListener('pointerdown', start);
function start(e) {
  settings(false);
  if (pen.active && (pen.active.type === 'pen' || pen.active.id === e.pointerId)) { log.say('last stroke never ended'); finish({ type: 'lost', pointerId: pen.active.id, timeStamp: e.timeStamp }); }
  if (pan.drag) { // a palm, or the last drag never heard of its end: a pen can come back under another number
    if (e.pointerType === 'touch' && pan.drag.type !== 'touch') return;
    pan.drag.x = NaN; pan.drag.id = e.pointerId; pan.end(e);
  }
  if (pan.held && !pen.active && mode === 'draw') { e.preventDefault(); return pan.start(e); }
  if (pen.active || (e.button > 0 && e.button !== 5)) return log.say('ignored: ' + (pen.active ? 'busy' : 'other button'));
  if (e.pointerType === 'pen') pen.seen = true;
  else if (e.pointerType === 'touch' && pen.seen) {
    // a palm, unless the pen was just hovering right here: a hard, fast landing can be mislabelled
    const h = pen.hover, near = h && e.timeStamp - h.t < 400 && Math.hypot(e.clientX - h.x, e.clientY - h.y) < 60;
    if (!near) return log.say('ignored: palm');
    log.say('touch taken as pen');
  }
  flip(e.pointerType === 'pen' && !!(e.buttons & 32));
  if (pen.flip && mode === 'practice' && !Practice.sheet) return toast('That is the eraser end. Turn the pen over.');
  e.preventDefault();
  if (document.activeElement) document.activeElement.blur();
  window.focus(); // beside a chat the keyboard is elsewhere, and the shortcuts would go there
  if (mode === 'practice' && !Practice.begin()) return;
  try { paper.setPointerCapture(e.pointerId); } catch (x) {}
  if (mode === 'draw' && !page.strokes.length) { engine.load(page.strokes, page.cam); }
  pen.active = { id: e.pointerId, type: e.pointerType, stroke: new Stroke(inHand()), raw: [], data: [], run: 0, v: 0, last: null, moves: 0, points: [] };
  if (e.pointerType === 'pen') { pen.active.landing = { all: [], off: 0 }; engine.save(); }
  feed(e);
}

/* Lifting. The same thing backwards: as the pen leaves the surface its pressure collapses, and
 * every line used to fade out. If it fell from firm to nothing this quickly it was only a lift,
 * so redraw the end at the pressure it had before. A slower release is a taper you meant. */
const LIFT = 45; // ms
function level(a) {
  const all = a.points, last = all[all.length - 1];
  if (all.length < 3) return;
  const near = all.filter(p => last.t - p.t < 100), firm = Math.max(...near.map(p => p.pressure));
  let i = all.length - 1; while (i > 0 && all[i].pressure < firm * 0.85) i--;
  if (last.pressure > firm * 0.6 || last.t - all[i].t > LIFT) return;
  for (let k = i + 1; k < all.length; k++) { all[k] = { ...all[k], pressure: all[i].pressure }; a.raw[k] = record(all[k], a.type); }
  engine.restore(); a.data = []; a.stroke = new Stroke(inHand());
  all.forEach(p => a.stroke.add(p));
}

const record = Records.sample; // what the grader gets for each sample

function feed(e) {
  const a = pen.active, list = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  for (const s of list.length ? list : [e]) {
    // Older than what is drawn: already taken from an early channel (see below), or not touching yet.
    if (a.last && s.timeStamp < a.last.t && (a.early || !(s.pressure > 0))) continue;
    if (a.last && s.pointerType === 'pen' && !(s.pressure > 0)) continue; // a leftover from hovering
    const p = read(s);
    if (s !== e && s.pointerType === 'pen' && p.tilt < 0.002) { const q = read(e); p.tilt = q.tilt; p.az = q.az; } // a sample inside the event can lack what the event has
    if (a.last) p.t = Math.max(p.t, a.last.t + 0.01);
    if (a.last && p.x === a.last.x && p.y === a.last.y && s.pointerType !== 'pen') continue;
    if (a.landing) a.landing.all.push(p); else { a.stroke.add(p); a.points.push(p); }
    a.raw.push(record(p, a.type)); a.last = p; note(p);
    if (a.landing && landed(a)) land(a);
  }
  if (a.landing) land(a, true); else flush(a);
}

/* Landing. The first pressure readings are near zero however hard you press, and the pen may
 * already be moving, so every line used to taper in. While the pressure is still shooting up,
 * keep redrawing the start of the line at the highest pressure so far. A slow, deliberate
 * swell rises far less steeply and keeps its taper. */
const LAND = { MIN: 12, MAX: 60, STEEP: 10 }; // ms, ms, full pressures per second
function landed(a) { // true once both the pressure and the path of the start are known
  const l = a.landing, all = l.all, p = all[all.length - 1];
  if (!l.off && strayed(a, { clientX: p.x, clientY: p.y }) > 0.5) l.off = p.t;
  if (!l.off || p.t - all[0].t < LAND.MIN) return false; // not moving yet
  if (!l.settled) {
    let i = all.length - 1; while (i > 0 && p.t - all[i].t < LAND.MIN) i--;
    const rise = (p.pressure - all[i].pressure) / Math.max(1, p.t - all[i].t) * 1000;
    if (rise < LAND.STEEP || p.t - l.off > LAND.MAX) l.settled = all.length;
  }
  return bridge(a) && !!l.settled;
}
function land(a, more) {
  const l = a.landing;
  if (!more && !l.bridged) bridge(a, true);
  const all = l.all, n = l.settled || all.length, top = Math.max(...all.slice(0, n).map(p => p.pressure));
  engine.restore(); a.data = []; a.stroke = new Stroke(inHand());
  a.points = all.map((p, i) => i < n ? { ...p, pressure: top } : p);
  a.points.forEach(p => a.stroke.add(p));
  a.raw = a.points.map(p => record(p, a.type));
  flush(a);
  if (!more) a.landing = null;
}

/* Bridging. When the browser holds back the first few millimetres, all that is known is the
 * landing point and a first point some way off. Joining them straight flattens the start of a
 * small circle. Whatever comes next shows how the path was bending, so take the circle through
 * landing, first point and a later one, and follow its arc across the gap. */
const GAP = { MIN: 5, WAIT: 120 }; // px that count as a gap, ms to wait for the later point
function bridge(a, now) {
  const l = a.landing, all = l.all;
  if (l.bridged) return true;
  const s = all[0], i = all.findIndex(p => Math.hypot(p.x - s.x, p.y - s.y) > 0.5);
  if (i < 0) return false;
  const f = all[i], D = Math.hypot(f.x - s.x, f.y - s.y);
  if (D < GAP.MIN) return l.bridged = true;
  const from = q => Math.hypot(q.x - f.x, q.y - f.y);
  let k = all.findIndex((q, j) => j > i && from(q) >= Math.max(6, D * 0.6));
  if (k < 0) {
    const last = all[all.length - 1];
    if (!now && last.t - f.t < GAP.WAIT) return false;
    if (from(last) < 4) return l.bridged = true;
    k = all.length - 1;
  }
  l.bridged = true;
  pen.held = { px: D, ms: f.t - s.t };
  const e = all[k], ax = f.x - s.x, ay = f.y - s.y, bx = e.x - s.x, by = e.y - s.y, cross = 2 * (ax * by - ay * bx);
  let at = u => ({ x: s.x + ax * u, y: s.y + ay * u }), arc = D;
  if (Math.abs(cross) > 1e-6) {
    const A = ax * ax + ay * ay, B = bx * bx + by * by, ox = (by * A - ay * B) / cross, oy = (ax * B - bx * A) / cross, r = Math.hypot(ox, oy);
    const a0 = Math.atan2(-oy, -ox), turn = Math.sign(cross); // the way the three points go round
    let sweep = (Math.atan2(ay - oy, ax - ox) - a0) * turn; sweep = ((sweep % 6.28319) + 6.28319) % 6.28319;
    if (sweep < 2.8 && r < 40 * D) { arc = r * sweep; at = u => ({ x: s.x + ox + r * Math.cos(a0 + turn * sweep * u), y: s.y + oy + r * Math.sin(a0 + turn * sweep * u) }); }
  }
  // timed at the speed the pen turned out to have, so the grader sees no false pause
  const speed = from(e) / Math.max(1, e.t - f.t), took = Math.min(f.t - s.t, arc / Math.max(speed, 0.02)), n = Math.max(2, Math.ceil(arc / 2));
  const before = all.slice(0, i).filter((p, j) => j === 0 || p.t < f.t - took), was = before[before.length - 1];
  if (before.length === 1) before[0] = { ...s, t: f.t - took };
  const filled = Array.from({ length: n - 1 }, (_, j) => { const u = (j + 1) / n, mix = key => was[key] + (f[key] - was[key]) * u;
    return { ...was, ...at(u), t: f.t - took * (1 - u), pressure: mix('pressure'), tilt: mix('tilt') }; });
  l.all = [...before, ...filled, ...all.slice(i)];
  if (l.settled) l.settled += l.all.length - all.length;
  a.raw = l.all.map(p => record(p, a.type));
  return true;
}

function flush(a) { // the pen works in window positions; here its marks get their place on the page
  const d = a.stroke.take(); if (!d.length) return;
  for (let i = 0; i < d.length; i += 7) { d[i] += engine.cam.x; d[i + 1] += engine.cam.y; }
  a.data.push(d); engine.stamps(d);
}

paper.addEventListener('pointermove', e => {
  if (pan.drag && e.pointerId === pan.drag.id && !e.buttons && !(e.pressure > 0)) { pan.drag.x = pan.drag.y = NaN; pan.end(e); } // it came up out of sight
  if (pan.drag) return pan.move(e);
  if (pen.active && e.pointerType === 'pen' && e.pointerId === pen.active.id && !e.buttons && !(e.pressure > 0)) {
    // Firefox delivers one last hover event just after the pen lands. Only a pen that stays up has lifted.
    if (e.timeStamp - pen.active.last.t < 40) return log.say('stale hover, ignored');
    log.say('lifted without a pointerup'); finish({ type: 'lost', pointerId: e.pointerId, timeStamp: e.timeStamp });
  }
  if (pen.active) { if (e.pointerId === pen.active.id) { if (strayed(pen.active, e) > 0.5) pen.active.moves++; feed(e); } }
  else if (e.pointerType === 'pen' && e.pressure > 0 && e.buttons & 33) { log.say('no pointerdown: started here'); start(e); }
  else if (e.pointerType !== 'touch') { // the pencil window follows a hovering pen
    if (pen.over && e.timeStamp - pen.over.t > 600) flip(false);
    const p = read(e); note(p); pen.over = p; if (e.pointerType === 'pen') pen.hover = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  }
});

paper.addEventListener('pointerleave', () => { pen.over = null; if (!pen.active) flip(false); });

const join = list => {
  const out = new Float32Array(list.reduce((n, d) => n + d.length, 0));
  list.reduce((n, d) => (out.set(d, n), n + d.length), 0);
  return out;
};


/* Some browsers hold back pointermove until the pen has travelled several millimetres,
 * or report it frozen at the landing point, which turned short strokes into dots. Until
 * real movement arrives, take it from the raw channels. If none ever did, draw to where the
 * pen came up. Only then, and only nearby: a late pointerup can already be at the next line. */
const SLOP = 45; // px
const strayed = (a, e) => Math.hypot(e.clientX - a.raw[0].x, e.clientY - a.raw[0].y);
paper.addEventListener('pointerrawupdate', e => {
  const a = pen.active;
  if (a && !a.moves && e.pointerId === a.id) { a.early = true; feed(e); }
});
paper.addEventListener('touchmove', e => {
  const a = pen.active, t = e.changedTouches[0];
  if (!a || a.moves || !t || !a.last) return;
  a.early = true;
  feed({ clientX: t.clientX, clientY: t.clientY, timeStamp: e.timeStamp, pointerType: a.type, pressure: t.force || a.last.pressure,
    altitudeAngle: t.altitudeAngle ?? Math.PI / 2 - a.last.tilt, azimuthAngle: t.azimuthAngle ?? a.last.az });
}, { passive: true });
function reach(a, e) {
  const from = a.last, d = Math.hypot(e.clientX - from.x, e.clientY - from.y);
  if (a.moves || Math.hypot(from.x - a.raw[0].x, from.y - a.raw[0].y) > 1 || d < 0.5 || d > SLOP) return;
  // with nothing but the landing to go by, its pressure is still near zero: assume a light hand
  const seen = a.stroke.peak.pr, pressure = a.raw.length > 2 ? seen : Math.max(seen, 0.35), n = Math.max(2, Math.min(12, Math.ceil(d / 3)));
  for (let i = 1; i <= n; i++) {
    const p = { ...from, x: from.x + (e.clientX - from.x) * i / n, y: from.y + (e.clientY - from.y) * i / n, t: from.t + (e.timeStamp - from.t) * i / n, pressure };
    a.stroke.add(p); a.raw.push(record(p, a.type));
  }
}
function finish(e) {
  if (pan.drag) return pan.end(e);
  const a = pen.active;
  if (!a || e.pointerId !== a.id) return;
  // a quick dab may give only its landing, with next to no pressure in it: assume a light hand, not nothing
  if (a.landing && a.landing.all.length < 3) for (const p of a.landing.all) p.pressure = Math.max(p.pressure, 0.35);
  if (a.landing) land(a);
  if (a.type === 'pen') level(a);
  if (e.type === 'pointerup') reach(a, e);
  a.stroke.end(); flush(a); pen.active = null; pen.over = null;
  if (a.points.length > 5) pen.firm = a.points.map(p => p.pressure).sort((p, q) => p - q)[a.points.length >> 1];
  const tilts = a.points.map(p => p.tilt * 180 / Math.PI), big = a.points.reduce((m, p) => { const k = contact(p.tilt, p.pressure, a.stroke.pencil); return k.a > m.a ? k : m; }, { a: 0, b: 0 });
  log.say(`${mode === 'practice' ? 'practice, ' : ''}${Pencil.PENCILS[a.stroke.pencil].name}${pen.flip ? ' (eraser end)' : ''}: ${a.raw.length} points, ${Math.round(a.stroke.moved)} px, up to ${Math.round(a.stroke.peak.pr * 100)}% pressure, tilt ${Math.round(Math.min(...tilts))} to ${Math.round(Math.max(...tilts))}, ${a.lent ? 'borrowed from hovering, ' : ''}patch up to ${Math.round(big.a * 2)} x ${Math.round(big.b * 2)} px`);
  const data = join(a.data);
  if (mode === 'practice') return Practice.end(a.raw, data, a.stroke.pencil, { type: a.type, points: a.points });
  const s = { id: ++page.seq, data };
  engine.push(s); page.redo = []; page.cleared = null;
  store.run(o => o.put(s)); buttons();
}
paper.addEventListener('pointerup', finish);
paper.addEventListener('pointercancel', finish);
for (const type of ['touchstart', 'touchmove']) paper.addEventListener(type, e => e.preventDefault(), { passive: false });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('gesturestart', e => e.preventDefault());

/* How dark the page is at a point, 0 for bare paper to 1 for black, read from what is on screen. */
function tones(near = 1.5) {
  const { W, H, dpr } = engine, px = engine.read(), bare = Pencil.PAPER.reduce((a, b) => a + b), R = Math.round(near * dpr);
  return (x, y) => { // the darkest pixel close by, since a fine line can fall between them
    let low = bare; const cx = Math.min(W - 1, Math.max(0, Math.floor(x * dpr))), cy = Math.min(H - 1, Math.max(0, H - 1 - Math.floor(y * dpr)));
    for (let j = Math.max(0, cy - R); j <= Math.min(H - 1, cy + R); j++) for (let i = Math.max(0, cx - R); i <= Math.min(W - 1, cx + R); i++) { const k = (j * W + i) * 4; low = Math.min(low, px[k] + px[k + 1] + px[k + 2]); }
    return Math.max(0, 1 - low / bare);
  };
}

/* ---- moving around ------------------------------------------------------------------------
 * The page has no edges: hold Space and drag. Practice keeps to one window. */
const pan = {
  held: false, drag: null, to: null, until: 0,
  hold(on) { if (on !== this.held) { this.held = on; document.body.classList.toggle('panning', on || !!this.drag); if (!on) this.until = performance.now() + 1500; } },
  start(e) { this.drag = { id: e.pointerId, type: e.pointerType, x: e.clientX, y: e.clientY, from: { ...engine.cam } }; try { paper.setPointerCapture(e.pointerId); } catch (x) {} document.body.classList.add('panning', 'dragging'); },
  move(e) { const d = this.drag; if (e.pointerId === d.id && !isNaN(d.x)) this.to = { x: d.from.x - (e.clientX - d.x), y: d.from.y - (e.clientY - d.y) }; },
  end(e) { if (e.pointerId !== this.drag.id) return; this.move(e); this.drag = null; this.until = performance.now() + 1500; document.body.classList.toggle('panning', this.held); document.body.classList.remove('dragging'); this.step(); this.keep(); },
  step() { if (this.to) { engine.look(this.to); page.cam = { ...engine.cam }; this.to = null; } }, // once a frame, however many events came
  keep() { try { localStorage.setItem('perfect-pencil-view', JSON.stringify(page.cam)); } catch (e) {} },
};
function reveal(s) { // undo and redo should be seen to happen
  const b = Pencil.boxOf(s.data), c = engine.cam;
  if (b.x1 > c.x && b.y1 > c.y && b.x0 < c.x + engine.w && b.y0 < c.y + engine.h) return;
  pan.to = { x: (b.x0 + b.x1 - engine.w) / 2, y: (b.y0 + b.y1 - engine.h) / 2 }; pan.step(); pan.keep(); pan.until = performance.now() + 1500;
}
const mapCanvas = $('map');
function map(now) {
  const on = mode === 'draw' && (prefs.map || pan.held || !!pan.drag || now < pan.until);
  if (mapCanvas.hidden === on) mapCanvas.hidden = !on;
  if (!on) { map.was = ''; return; }
  const name = [engine.cam.x, engine.cam.y, engine.w, engine.h, engine.strokes.length, page.seq].join(); if (name !== map.was) { map.was = name; Minimap.draw(mapCanvas, engine); }
}

/* ---- draw mode ------------------------------------------------------------------------- */
function buttons() {
  $('undo').disabled = !page.strokes.length && !page.cleared;
  $('redo').disabled = !page.redo.length;
  $('clear').disabled = $('save').disabled = !page.strokes.length;
}
function undo() {
  if (pen.active) return;
  if (page.strokes.length) { reveal(page.strokes[page.strokes.length - 1]); const s = engine.pop(); page.redo.push(s); store.run(o => o.delete(s.id)); }
  else if (page.cleared) {
    page.strokes = page.cleared; page.cleared = null; engine.load(page.strokes, page.cam = page.was || page.cam); pan.keep();
    store.run(o => page.strokes.forEach(s => o.put(s)));
  }
  buttons();
}
function redo() {
  const s = !pen.active && page.redo.pop();
  if (s) { reveal(s); engine.stamps(s.data); engine.push(s); store.run(o => o.put(s)); buttons(); }
}
$('lead').innerHTML = RACK.map((id, i) => { const { name, color } = Pencil.PENCILS[id], key = id === ERASER ? 'E' : i + 1;
  return `<button data-pencil="${id}" title="${name} (${key})" aria-label="${name}" class="${id === ERASER ? 'eraser' : ''}"><i style="background:rgb(${color})"></i></button>`; }).join('');
function pick(id) {
  if (pen.active) return;
  if (id === ERASER && chosen !== ERASER) pick.back = chosen;
  chosen = id; pen.stale = true;
  for (const b of document.querySelectorAll('#lead button')) b.setAttribute('aria-pressed', Number(b.dataset.pencil) === id);
  if (id !== ERASER) try { localStorage.setItem('perfect-pencil-lead', id); } catch (e) {} // always open with a pencil
}
for (const b of document.querySelectorAll('#lead button')) b.onclick = () => pick(Number(b.dataset.pencil));
$('undo').onclick = undo; $('redo').onclick = redo;
$('clear').onclick = () => {
  page.cleared = page.strokes; page.strokes = []; page.redo = [];
  page.was = page.cam; page.cam = { x: 0, y: 0 }; pan.keep();
  engine.load(page.strokes, page.cam); store.run(o => o.clear()); buttons(); toast('New page. Undo brings the old one back.');
};

let hosted = null; // inside a claude.ai page, files are saved through the host
if (window.claude && claude.use) claude.use('downloads').then(d => { hosted = d; }, () => {});
const stamp = () => { const now = new Date(), two = n => String(n).padStart(2, '0'); return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`; };
async function download(blob, filename) {
  if (hosted) return void await hosted.save({ filename, data: blob });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('save').onclick = () => {
  engine.picture().toBlob(async blob => { try { await download(blob, `pencil-${stamp()}.png`); } catch (e) { toast('The drawing was not saved.'); } });
};

/* ---- records ---------------------------------------------------------------------------------- */
const pressTwice = (id, text, act) => { // what cannot be undone takes a second press
  const b = $(id); let timer; const calm = () => { clearTimeout(timer); b.classList.remove('sure'); b.textContent = text; };
  b.onclick = () => { if (b.classList.contains('sure')) { calm(); act(); return; } b.classList.add('sure'); b.textContent = 'Press again'; timer = setTimeout(calm, 3000); };
};
async function showRecords() {
  settings(false); let all; try { all = await Records.tries(); } catch (e) { return toast('This browser does not keep records.'); }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // ask the browser not to throw them out when space runs low
  const round = v => v === null ? '' : Math.round(v), levels = Practice.levels, rows = Records.sum(all, [...document.querySelectorAll('#kinds button')].map(b => b.dataset.kind)), most = r => Math.max(1, ...r.bins);
  $('records-sum').textContent = all.length ? `${all.length} tries since ${new Date(all[0].at).toLocaleDateString()}, in this browser only.` : 'Nothing yet. Every practice try will be added here.';
  $('records-table').innerHTML = '<thead><tr><th>Game</th><th>Level</th><th>Tries</th><th title="The middle score of first tries at a new target">First try</th><th title="The middle score of all tries">All tries</th><th title="How the scores are spread, from 0 on the left to 100">Spread</th><th title="Share of tries that scored 90 or more">90 or up</th><th title="Tries it took to clear a level, on average">Tries per level</th></tr></thead><tbody>'
    + rows.map(r => `<tr class="${r.tries ? '' : 'none'}"><th>${Drills.DRILLS[r.kind].name}</th><td>${levels(r.kind)}</td><td>${r.tries}</td><td>${round(r.first)}</td><td>${round(r.typical)}</td><td class="spread">${r.bins.map((n, i) => `<i class="${i === 9 ? 'good' : ''}" style="height:${n ? Math.max(8, 100 * n / most(r)) : 0}%"></i>`).join('')}</td><td>${r.pass === null ? '' : Math.round(r.pass * 100) + '%'}</td><td>${r.climb === null ? '' : r.climb.toFixed(r.climb < 10 ? 1 : 0)}</td></tr>`).join('') + '</tbody>';
  $('records-save').disabled = $('records-clear').disabled = !all.length; $('records').hidden = false;
}
$('open-records').onclick = () => showRecords().catch(e => { console.error(e); toast('The records could not be shown.'); }); $('records-close').onclick = () => { $('records').hidden = true; };
$('records-save').onclick = async () => {
  try { await download(await Records.file({ saved: Date.now(), site: location.origin, browser: navigator.userAgent, version: $('version').textContent, progress: Practice.progress() }), `pencil-records-${stamp()}.json`); } catch (e) { toast('The records were not saved.'); }
};
pressTwice('records-clear', 'Delete all', async () => { try { await Records.clear(); toast('Records deleted.'); showRecords(); } catch (e) { toast('The records were not deleted.'); } });

function sample() { // first visit: one stroke that goes from upright to laid down
  const s = new Stroke(), w = Math.min(innerWidth * 0.62, 620), x0 = (innerWidth - w) / 2, y0 = innerHeight * 0.4;
  for (let i = 0; i <= 400; i++) {
    const u = i / 400;
    s.add({ x: x0 + w * u, y: y0 + Math.sin(u * 34) * (18 + 46 * u), pressure: 0.42 + 0.12 * Math.sin(u * 34 + 1.2), tilt: 1.29 * Math.min(1, u * 1.12), az: 0.5 });
  }
  s.end(); return { id: 0, data: s.take() };
}

/* ---- practice mode ------------------------------------------------------------------------ */
const Practice = (() => {
  const KEY = 'perfect-pencil-practice', PASS = 90;
  /* dirs, one per direction: last holds the most recent scores at this level, and the direction
   * is clear while they average a pass, so it can be lost again. skill is a slower running
   * average over all time, never shown: on a new level it says which directions to offer first. */
  const fresh = () => ({ level: 1, best: 0, scores: [], dirs: [] });
  let save = { kind: 'line', hints: false, line: fresh(), ellipse: fresh(), circle: fresh(), curve: fresh(), cube: fresh(), vanish: fresh(), box: fresh(), letter: fresh(), tone: fresh(), copy: fresh(), mirror: fresh(), weight: fresh(), weightcurve: fresh() };
  try { save = { ...save, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) {}
  if (!Drills.DRILLS[save.kind]) save.kind = 'ellipse'; // a drill that has since been taken out
  for (const kind in Drills.DRILLS) {
    const s = save[kind] = { ...fresh(), ...save[kind] };
    // ellipses used to be sorted by the way the long axis lies: keep what was known about that
    if (Drills.ways(kind) === 10 && s.dirs.length === 4) { const old = s.dirs; s.dirs = []; old.forEach((d, i) => { s.dirs[6 + (i + 2) % 4] = { skill: d.skill }; }); }
    s.dirs = Array.from({ length: Drills.ways(kind) }, (_, i) => ({ skill: null, last: [], clear: false, ...(s.dirs || [])[i] }));
  }
  /* A curve passes through several directions and gives each a piece of a score, [score, share of
   * the curve]. Pieces are kept until they add up to two whole curves, and only then can the
   * direction be clear. A straight direction takes three strokes, so that one good one
   * is not enough. An ellipse counts for its size, its shape and its short axis at once. */
  const splits = kind => kind === 'curve' || kind === 'weightcurve';
  for (const kind in Drills.DRILLS) if (splits(kind)) for (const d of save[kind].dirs) d.last = d.last.map(v => typeof v === 'number' ? [v, 0.34] : v);
  const size = q => typeof q === 'number' ? 1 : q[1], amount = d => d.last.reduce((a, q) => a + size(q), 0);
  const mean = d => d.last.reduce((a, q) => a + (typeof q === 'number' ? q : q[0]) * size(q), 0) / amount(d);
  const holds = (d, need) => amount(d) > need - 0.001 && mean(d) >= PASS, needs = kind => Drills.SORTS[kind] ? Drills.SORTS[kind].tries : splits(kind) ? 2 : 3; // in tries, or in whole curves
  function credit(d, score, share) {
    d.skill = d.skill === null ? score : d.skill + (score - d.skill) * (share ? 1 - 0.75 ** (3 * share) : 0.25);
    if (!share) d.last = [...d.last, score].slice(-3);
    else { d.last.push([Math.round(score * 10) / 10, Math.round(share * 1000) / 1000]); while (amount(d) - size(d.last[0]) > needs(save.kind) - 0.001) d.last.shift(); }
    d.clear = holds(d, needs(save.kind));
  }
  const standing = d => d.last.length ? mean(d) : null; // at this level only
  for (const kind in Drills.DRILLS) for (const d of save[kind].dirs) d.clear = holds(d, needs(kind));
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) {} };
  let target, result = null, since = 0, probe = null;

  function box() {
    const wide = innerWidth >= 760, top = document.querySelector('header').offsetHeight + 28;
    const right = 28, bottom = wide ? 28 : 330;
    const left = wide ? 294 : 32; // clear of the pencil window and the panel
    return { x: left, y: top, w: Math.max(120, innerWidth - left - 4 - right), h: Math.max(120, innerHeight - top - bottom) };
  }
  const sorts = () => Drills.SORTS[save.kind]; // how ellipses and circles are sorted; strokes go by direction
  const choose = () => sorts() ? sorts().groups.map((g, i) => choice(g, target && target.kind === save.kind && target.bins[i]))
    : choice(save[save.kind].dirs.map((d, i) => i), target && target.kind === save.kind && target.dir);
  function choice(all, before) { // one still to clear, weakest first, but not the same one twice running
    const dirs = save[save.kind].dirs, open = all.filter(i => !dirs[i].clear), held = all.filter(i => dirs[i].clear);
    let from = open.length && !(held.length && Math.random() < 0.15) ? open : held; // now and then, check one you hold
    if (from.length > 1) from = from.filter(i => i !== before);
    else if (from === held && from[0] === before && open.length) from = open;
    const odds = from.map(i => Math.max(5, 110 - (standing(dirs[i]) ?? dirs[i].skill ?? 60)));
    let r = Math.random() * odds.reduce((a, b) => a + b, 0);
    return from[odds.findIndex(o => (r -= o) <= 0)] ?? from[0];
  }
  let redos = [], rubbing = false; // for the games of many strokes
  function clean() { // an empty page, or one with the marks that belong to the target
    engine.load(target.tone ? [{ data: Gradient.lead(target.tone), given: true }] : []);
    if (target.tone) Gradient.measure(target.tone, tones(0));
  }
  const drawn = () => engine.strokes.length - (target.tone ? 1 : 0); // how many strokes are yours
  function next(same) {
    if (!same || !target) go = 0; go++; shown = performance.now(); undone = 0;
    if (!same || !target) target = Drills.make(save.kind, save[save.kind].level, box(), choose());
    redos = []; rubbing = false; pen.stale = true;
    unflash(); result = null; probe = null; clean(); show(); overlay();
  }

  function show(extra) {
    const s = save[save.kind];
    for (const b of document.querySelectorAll('#kinds button')) b.setAttribute('aria-pressed', b.dataset.kind === save.kind);
    $('level').textContent = `Level ${s.level}`; $('dev-level').value = s.level; $('hints').checked = save.hints; $('hints').parentNode.hidden = !!(target.hidden || target.width);
    const cleared = s.dirs.filter(d => d.clear).length;
    $('pips').textContent = `${cleared} of ${s.dirs.length}`;
    $('ready').hidden = !!result; $('result').hidden = !result;
    $('how').textContent = target.how || Drills.DRILLS[save.kind].how; tools();
    $('best').textContent = `Average ${PASS} in every ${sorts() ? sorts().each : 'direction'}${splits(save.kind) ? ', over two curve lengths of each,' : `, over ${needs(save.kind)} tries each,`} to move up.` + (s.best ? ` Best so far ${s.best}.` : '');
    document.querySelector('.ways').classList.toggle('table', !!sorts());
    sorts() ? table(s) : rose(s);
    if (!result) return;
    $('score').textContent = `${result.score}%`;
    $('score').classList.remove('pop'); void $('score').offsetWidth; $('score').classList.add('pop');
    document.querySelector('.graph').hidden = !!result.sheet && !result.profile; $('lab-acc').textContent = (result.labels || ['Accuracy'])[0]; $('lab-flow').textContent = (result.labels || ['', 'Flow'])[1];
    $('notes').textContent = `${result.note} ${result.flowNote}`;
    for (const e of document.querySelectorAll('.width')) e.hidden = !result.width;
    $('graph-title').textContent = result.profile ? 'Tone, averaged across' : result.width ? 'Thickness along the line' : 'Speed through the stroke';
    for (const [id, v] of [['acc', result.accuracy], ['flow', result.flow], ['width', result.width ? result.width.score : 0]]) {
      const lost = Math.round(result.cost.lost[{ acc: 'accuracy', flow: 'flow', width: 'thickness' }[id]]);
      $('bar-' + id).style.width = v + '%'; $('num-' + id).innerHTML = `${Math.round(v)}<em>${lost ? '−' + lost : '&nbsp;'}</em>`;
    }
    $('speed').style.height = result.profile ? '150px' : ''; $('key').hidden = !result.profile;
    $('probe').textContent = ''; graph();
    if (extra) toast(extra);
  }

  const ARROWS = ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'];
  /* Ellipses: a row each for size, shape and short axis. A bar is your average, the tick a pass,
   * and the framed ones are what this target is. */
  function table(s) {
    const { rows, groups, names } = sorts(), circle = save.kind === 'circle', icon = i => circle ? [[3.5, 3.5], [6, 6], [9, 9]][i] || [8, 8] : i < 3 ? [[4, 3], [7, 5], [10.5, 7.5]][i] : i < 6 ? [[11, 2.6], [11, 5.5], [9.5, 8.7]][i - 3] : [9, 4.6];
    const small = i => { // a little cube, seen the way that group is
      const v = Sketch.look({ yaw: [0.79, 0.79, 0.45, 0.79, 1.12][i], pitch: i === 1 ? -0.55 : 0.55, roll: 0, D: 40, F: 265, at: { x: 0, y: 0 } }), on = e => v.faces.some(f => (e.a >> f.k & 1) === f.side && (e.b >> f.k & 1) === f.side);
      return `<path d="${Sketch.EDGES.filter(on).map(e => 'M' + [e.a, e.b].map(c => `${v.corners[c].x.toFixed(1)} ${v.corners[c].y.toFixed(1)}`).join('L')).join('')}" class="shape"/>`;
    };
    const half = i => `<path d="${['M4 -9V9M4 -7C-9 -8 -2 0 -6 3C-8 6 0 7 4 7', 'M4 -9V9M-1 -4A3 3 0 1 1 -7 -4A3 3 0 1 1 -1 -4M-8 7L-1 3', 'M4 -9V9M4 -8C-13 -9 -13 8 4 8M0 -2A2 2 0 1 1 -4 -2A2 2 0 1 1 0 -2M-3 4L1 4', 'M0 -9V9', 'M-5 -8L5 8', 'M5 -8L-5 8'][i]}" class="shape"/>`;
    const figure = i => `<path d="${['M-9 5L-5 -7L8 -4L6 7Z', 'M-9 1C-9 -9 1 -8 4 -5C9 0 10 7 3 7C-3 7 -9 9 -9 1Z', 'M-9 5L-5 -7L8 -4L6 7ZM-5 -7L0 2L6 7', 'M-6 -9H6V9H-6Z', 'M-8 -8H8V8H-8Z', 'M-10 -6H10V6H-10Z'][i]}" class="shape"/>`;
    const fade = i => { // a little gradient
      const [lo, hi] = i < 3 ? [[0, 0.4], [0.4, 1], [0, 1]][i] : [0.05, 0.9], n = 7;
      return `<g transform="rotate(${i < 3 ? 0 : (3 - i) * 90})">${Array.from({ length: n }, (_, k) => `<rect x="${-10.5 + k * 3}" y="-6" width="3.1" height="12" fill="#1c1d20" opacity="${(lo + (hi - lo) * k / (n - 1)).toFixed(2)}"/>`).join('')}<rect x="-10.5" y="-6" width="21" height="12" class="shape"/></g>`;
    };
    const meet = i => { // two lines that close in, with the dot
      const dot = i < 2 ? `<circle cx="-3" cy="${i ? 6.5 : 0}" r="2.6"/>` : '';
      return `<g transform="rotate(${i < 2 ? 0 : (2 - i) * 90})"><path d="${i === 1 ? 'M-11 -8L10 -3M-11 1L10 0' : 'M-11 -7L10 -1.5M-11 7L10 1.5'}" class="shape"/>${dot}</g>`;
    };
    const cell = (i, row, col) => {
      const d = s.dirs[i], wide = groups[row].length < 4, x = wide ? 88 + col * 48 : 80 + col * 39, y = 13 + row * 34, v = standing(d) ?? 0, [a, b] = icon(i), turn = i < 6 || circle ? 0 : 90 - (i - 6) * 45;
      const name = names[i], now = (result && result.now || target.bins).includes(i), way = circle && i > 2;
      return `<g transform="translate(${x} ${y})"><title>${name}: ${v ? Math.round(v) : 'not tried'}</title>${now ? '<rect x="-18" y="-12.5" width="36" height="32" rx="4" class="now"/>' : ''}`
        + (save.kind === 'box' ? small(i) : save.kind === 'vanish' ? meet(i) : save.kind === 'tone' ? fade(i) : save.kind === 'copy' ? figure(i) : save.kind === 'mirror' ? half(i) : save.kind === 'letter' ? `<text x="0" y="7" text-anchor="middle" style="font: ${25 * Letters.HANDS[target.letters.hand].scale}px '${Letters.HANDS[target.letters.hand].family}'">${'nos'[i]}</text>` : `<g transform="rotate(${turn})">${way ? `<path transform="scale(${i === 3 ? -1 : 1} 1)" d="M-5.7 -5.7A8 8 0 1 1 -8 0M-10.5 -5.5l4.8 -.2l.4 -4.8" class="shape"/>` : `<ellipse rx="${a}" ry="${b}" class="shape"/>`}${i < 6 || circle ? '' : `<path d="M0 ${-b}V${b}" class="axis"/>`}</g>`)
        + `<path d="M-15 14.5h30" class="track"/><path d="M-15 14.5h${(30 * reach(v)).toFixed(1)}" class="bar ${grade(d)}" opacity="${solid(d)}"/><path d="M${(30 * reach(PASS) - 15).toFixed(1)} 11.5v6" class="tick"/></g>`;
    };
    $('rose').setAttribute('viewBox', `0 0 222 ${rows.length * 34}`); $('rose').setAttribute('aria-label', `Skill by ${rows.join(', ').toLowerCase()}`);
    $('rose').innerHTML = rows.map((t, r) => `<text x="0" y="${17 + r * 34}">${t}</text>`).join('') + groups.map((g, r) => g.map((i, c) => cell(i, r, c)).join('')).join('');
    $('strong').textContent = $('weak').textContent = '';
  }
  /* Red, yellow when close, green from a pass up. Gray until there is a score at this level, and pale
   * until there are enough of them to clear it. */
  const CLOSE = 80, grade = d => !d.last.length ? '' : mean(d) >= PASS ? 'good' : mean(d) >= CLOSE ? 'close' : 'bad';
  const solid = d => d.last.length ? (0.45 + 0.55 * Math.min(1, amount(d) / needs(save.kind))).toFixed(2) : 1;
  /* How far a slice or a bar reaches, 0 to 1. Averages live between 60 and 100, so that stretch gets
   * most of the room, and all below it the short rest. */
  const reach = v => v < 60 ? 0.15 * v / 60 : 0.15 + 0.85 * (v - 60) / 40;
  function rose(s) { // one slice per direction: its length is your average, the ring is a pass
    $('rose').setAttribute('viewBox', '-52 -52 104 104'); $('rose').setAttribute('aria-label', 'Skill in each direction');
    const R = v => 4 + 38 * reach(v), P = (r, a) => `${(r * Math.cos(a)).toFixed(1)} ${(-r * Math.sin(a)).toFixed(1)}`;
    const slice = (d, a, i) => { const v = standing(d), r = R(v ?? 0), h = Math.PI / 8 - 0.05; return `<path d="M0 0L${P(r, a - h)}A${r} ${r} 0 0 0 ${P(r, a + h)}Z" class="slice ${grade(d)}" opacity="${solid(d)}"><title>${ARROWS[i]} ${v === null ? 'not tried' : Math.round(v)}${splits(save.kind) ? '' : `, ${d.last.length} of ${needs(save.kind)} tries`}</title></path>`; };
    const spokes = Array.from({ length: 8 }, (_, i) => slice(s.dirs[i], i * Math.PI / 4, i)).join('');
    const ways = target.mix ? target.mix.map((m, i) => [i, m]).filter(w => w[1] >= 0.08) : [[target.dir, 0.4]];
    const now = ways.map(([i, m]) => `<circle cx="${47 * Math.cos(i * Math.PI / 4)}" cy="${-47 * Math.sin(i * Math.PI / 4)}" r="${1.4 + 4 * m}"/>`).join(''); // bigger where more of the curve goes that way
    $('rose').innerHTML = `<circle r="${R(PASS)}" class="ring"/>${spokes}${now}`;
    const known = s.dirs.map((d, i) => [standing(d), ARROWS[i]]).filter(d => d[0] !== null).sort((a, b) => b[0] - a[0]);
    $('strong').textContent = known.length > 1 ? `Best ${known[0][1]} ${Math.round(known[0][0])}` : '';
    $('weak').textContent = known.length > 1 ? `Weakest ${known[known.length - 1][1]} ${Math.round(known[known.length - 1][0])}` : 'The slices grow as you practice each direction.';
  }

  const FLASH = 550, AHEAD = 30, ASIDE = 36; // ms the score stays before it fades, px past the end of the stroke, px away from the leaning pencil
  const CARRY = { REST: 0.7, SPEED: 0.6, MOST: 2.5 }; // those distances are multiplied by REST + SPEED * (px per ms at the end), up to MOST
  function flash(raw, score) { // where the stroke was heading, since the eye is already going there, but off the path the pencil follows through on
    const f = $('flash'), n = raw.length - 1, p = raw[n], area = box();
    let i = n, run = 0; while (i > 0 && run < 60) { run += Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y); i--; }
    const going = Math.atan2(p.y - raw[i].y, p.x - raw[i].x), hand = Math.atan2(p.ly, p.lx), w = f.offsetWidth / 2, h = f.offsetHeight / 2;
    let j = n; while (j > 0 && p.t - raw[j].t < 50) j--; // the last 50 ms
    const speed = Math.hypot(p.x - raw[j].x, p.y - raw[j].y) / Math.max(1, p.t - raw[j].t), far = Math.min(CARRY.MOST, CARRY.REST + CARRY.SPEED * speed);
    const spot = a => { const c = Math.cos(a), s = Math.sin(a), r = (AHEAD + w) * far, off = ASIDE * far; return { x: p.x + r * c - off * Math.cos(hand), y: p.y + r * s - off * Math.sin(hand) }; };
    // turn aside as little as possible if the hand is in the way or the page ends there
    const clear = a => { const q = spot(a), x = q.x - p.x, y = q.y - p.y; return Math.hypot(x, y) > w + 18 && Math.cos(Math.atan2(y, x) - hand) < 0.4 && q.x - w > area.x - 20 && q.x + w < innerWidth - 8 && q.y - h > area.y - 20 && q.y + h < innerHeight - 8; };
    let a = going;
    for (let d = 0; d <= 180; d += 10) { const side = [1, -1].map(k => going + k * d * Math.PI / 180).find(clear); if (side !== undefined) { a = side; break; } }
    flashAt(spot(a), score, FLASH);
  }
  function flashAt(q, score, ms) {
    const f = $('flash'), r = f.offsetWidth / 2; f.textContent = score; f.className = 'on'; result.circle = { ...q, r };
    f.style.transform = `translate(${q.x - r}px, ${q.y - r}px)`; clearTimeout(flash.t); flash.t = setTimeout(unflash, ms);
  }
  const unflash = () => $('flash').classList.remove('on');

  function begin() { // drawing on a graded sheet is another go at the same target
    if (!result) return true;
    if (performance.now() - since < 150) return false; // the pen bouncing as it lifts
    go++; shown = performance.now(); undone = 0;
    unflash(); result = null; probe = null; clean(); redos = []; if (target.sheet) show(); overlay(); // the last marks stay in the panel to compare
    return true;
  }
  /* Games of many strokes. Each is kept with its samples, so it can be undone, and Done grades them all. */
  function tools() {
    $('sheet').hidden = !target.sheet; $('hands').hidden = !target.letters;
    for (const b of document.querySelectorAll('#hands button')) b.setAttribute('aria-pressed', b.dataset.hand === Letters.hand);
    $('sheet-undo').disabled = !drawn(); $('sheet-redo').disabled = !redos.length; $('done').disabled = !drawn();
    $('sheet-rub').setAttribute('aria-pressed', rubbing);
  }
  if (Letters.HANDS[save.hand]) Letters.hand = save.hand;
  $('hands').innerHTML = Object.entries(Letters.HANDS).map(([key, h]) => `<button data-hand="${key}" style="font-family: '${h.family}'">${h.name}</button>`).join('');
  for (const b of document.querySelectorAll('#hands button')) b.onclick = () => { if (Letters.hand === b.dataset.hand) return; save.hand = Letters.hand = b.dataset.hand; keep(); next(); };
  const drawing = () => target && target.sheet && !result && !pen.active;
  function undo() { if (drawing() && drawn()) { redos.push(engine.pop()); undone++; tools(); } }
  function redo() { if (drawing() && redos.length) { const s = redos.pop(); engine.stamps(s.data); engine.push(s); tools(); } }
  function rub() { if (drawing()) { rubbing = !rubbing; pen.stale = true; tools(); } }
  /* Records: each try with its target and pen samples, see records.js. */
  let go = 0, shown = 0, undone = 0; // which try at this target, since when it has been waiting, strokes taken back
  const version = $('version').textContent.replace('Version: ', '');
  function file(r, level, strokes, fresh) { // fresh: the first try at this level
    if (!prefs.records || !strokes.length) return;
    const s = save[save.kind], all = strokes.filter(k => k.points.length), whole = v => Math.round(v * 10) / 10; if (!all.length) return;
    const start = all[0].points[0].t, last = all[all.length - 1].points, line = { at: Date.now(), kind: save.kind, level, go, version, wait: Math.round(start - shown), took: Math.round(last[last.length - 1].t - start), strokes: all.length, undone, pen: all[0].type, hints: save.hints, w: innerWidth, h: innerHeight, dpr: devicePixelRatio };
    if (r.reject) line.reject = r.reject;
    else Object.assign(line, { score: r.score, accuracy: whole(r.accuracy), flow: whole(r.flow), width: r.width ? whole(r.width.score) : undefined, lost: r.cost && r.cost.lost && Object.values(r.cost.lost).map(whole), note: `${r.note} ${r.flowNote}`, parts: r.parts && r.parts.map(p => [p.dir, whole(p.score), whole(p.share * 100)]), bins: r.now || target.bins || undefined, dir: target.dir, fresh: fresh || undefined, up: s.level > level || undefined, clear: s.dirs.filter(d => d.clear).length });
    Records.add(line, target, all).catch(e => { if (!file.failed) toast('This browser would not keep the record.'); file.failed = true; });
  }
  function done() {
    if (!drawing()) return;
    if (engine.lost) return toast('The graphics card is restarting. Try again in a moment.');
    const strokes = engine.strokes.filter(s => !s.rub && !s.given).map(s => s.raw);
    const r = target.mirror ? Mirror.grade(strokes, target.mirror, tones()) : target.copy ? Copy.grade(strokes, target.copy, tones()) : target.tone ? Gradient.grade(target.tone, tones(0)) : target.letters ? Letters.grade(strokes, target.letters, tones(0)) : Sketch.grade(strokes, target, save[save.kind].level, tones());
    if (r.reject) return toast(r.reject);
    const { level } = save[save.kind], before = !save[save.kind].dirs.some(d => d.last.length);
    const extra = tally(r, s => { for (const i of target.bins) credit(s.dirs[i], r.score); }); file(r, level, engine.strokes.filter(s => s.pen).map(s => ({ ...s.pen, rub: s.rub })), before);
    rubbing = false; pen.stale = true; show(extra);
    const xs = target.corners.map(p => p.x), ys = target.corners.map(p => p.y);
    flashAt({ x: (Math.min(...xs) + Math.max(...xs)) / 2, y: target.letters || target.tone || target.copy || target.mirror ? Math.max(box().y + 44, Math.min(...ys) - 50) : (Math.min(...ys) + Math.max(...ys)) / 2 }, r.score, 2 * FLASH); overlay();
  }
  function end(raw, data, tool, from) {
    if (target.sheet) { engine.push({ data, raw, rub: tool === ERASER, pen: from }); redos = []; return tools(); }
    const r = Grade.grade(raw, target);
    const { level } = save[save.kind], before = !save[save.kind].dirs.some(d => d.last.length);
    if (r.reject) { engine.load([]); file(r, level, [from]); return toast(r.reject); }
    engine.push({ data });
    if (raw[0].lx) Drills.lean = Math.atan2(raw[raw.length >> 1].ly, raw[raw.length >> 1].lx);
    // strokes count for the direction of the arrow, which the grader insists on, ellipses for what they are
    const extra = tally(r, s => {
      if (r.parts) for (const p of r.parts) credit(s.dirs[p.dir], p.score, p.share);
      else if (target.bins) for (const i of r.now = target.bins) credit(s.dirs[i], r.score);
      else credit(s.dirs[target.dir], r.score);
    });
    file(r, level, [from], before);
    show(extra); flash(raw, r.score); overlay(); // the note keeps clear of the score
  }
  function tally(r, give) { // keep the score, and say what it won or lost
    const s = save[save.kind]; result = r; since = performance.now(); let extra = '';
    s.scores = [...s.scores, r.score].slice(-60);
    if (r.score > s.best) { if (s.best) extra = `New best: ${r.score}`; s.best = r.score; }
    const was = s.dirs.map(d => d.clear); give(s);
    const left = s.dirs.filter(q => !q.clear).length, lost = s.dirs.filter((d, i) => was[i] && !d.clear), won = s.dirs.filter((d, i) => !was[i] && d.clear).length;
    const names = test => s.dirs.map((d, i) => test(d, i) ? sorts().names[i] : '').filter(Boolean).join(', ');
    if (sorts() && lost.length) extra = `Lost: ${names((d, i) => was[i] && !d.clear)}`;
    else if (sorts() && won && left) extra = `Cleared: ${names((d, i) => !was[i] && d.clear)}. ${left} to go`;
    else if (lost.length) extra = lost.length > 1 ? `${lost.length} directions lost` : `Direction lost, average ${Math.round(mean(lost[0]))}`;
    else if (won && left) extra = `${won > 1 ? won + ' directions' : 'Direction'} cleared, ${left} to go`;
    else if (!left && s.level < 10) { s.level++; s.best = 0; extra = `Level ${s.level}. Press Next to start it.`; for (const q of s.dirs) { q.clear = false; q.last = []; } }
    keep(); return extra;
  }

  function overlay() {
    const d = devicePixelRatio || 1, g = marks.getContext('2d');
    marks.width = innerWidth * d; marks.height = innerHeight * d; g.setTransform(d, 0, 0, d, 0, 0);
    if (mode !== 'practice' || !target) return;
    const dot = (p, r, fill) => { g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fillStyle = fill; g.fill(); };
    g.strokeStyle = GUIDE; g.lineWidth = 1.5; g.lineCap = 'round';
    if (target.mirror) return Mirror.draw(g, target.mirror, result, GUIDE, RED);
    if (target.copy) return Copy.draw(g, target.copy, result, GUIDE, RED);
    if (target.tone) { if (result) Gradient.drawMap(g, target.tone, result); return Gradient.draw(g, target.tone, GUIDE); }
    if (target.letters) { if (result) Letters.drawWrong(g, result); return Letters.draw(g, target.letters, GUIDE); }
    if (target.sheet) return drawEdges(g);
    if (target.faces) drawCube(g);
    if (result) costliest(g);
    if (target.aim) { // the two lines and the dot; once graded, all three carried on toward the point they share
      const { p, v } = target.aim, line = (a, b) => { g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); };
      g.lineWidth = 2; for (const [a, b] of target.lines) line(a, b); g.lineWidth = 1.5;
      if (result) { g.save(); g.lineWidth = 1; g.globalAlpha = 0.5; g.setLineDash([5, 6]); for (const [, b] of target.lines) line(b, v); line(p, v); g.restore(); dot(v, 5, GUIDE); }
      dot(p, 4, GUIDE); g.beginPath(); g.arc(p.x, p.y, 10, 0, 7); g.stroke();
    }
    if (target.circle) { // the dot, and a bit of arc for the size and the way to go
      const { x, y, r, clockwise } = target.circle, k = clockwise ? 1 : -1, half = Math.min(0.45, 45 / r), at = (a, r) => [x + r * Math.cos(a), y + r * Math.sin(a)], end = -Math.PI / 2 + k * half;
      dot(target.circle, 4, GUIDE); g.lineWidth = 2; g.beginPath(); g.arc(x, y, r, -Math.PI / 2 - k * half, end, k < 0); g.stroke();
      const back = end - k * 9 / r; g.beginPath(); g.moveTo(...at(back, r - 7)); g.lineTo(...at(end, r)); g.lineTo(...at(back, r + 7)); g.stroke(); g.lineWidth = 1.5;
    }
    if (target.width) ribbon(g);
    else if (target.hidden ? result : !save.hints || result) {
      g.globalAlpha = 0.75; g.beginPath(); (result ? result.target : target).path.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p.x, p.y)); g.stroke(); g.globalAlpha = 1;
    }
    if (!target.hidden && !target.width && (save.hints || !target.closed)) (save.hints ? target.hints : [target.path[0], target.path[target.path.length - 1]]).forEach(p => dot(p, 4, GUIDE));
    if (!target.closed && !target.aim) { // ring the start, and point the way past the end
      const p = target.path, n = p.length - 1, a = p[Math.max(0, n - 6)], b = p[n], d = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
      const gap = 12 + (target.width ? 4 : 0), at = (f, s) => [b.x + ux * f - uy * s, b.y + uy * f + ux * s];
      g.strokeStyle = GUIDE; g.lineWidth = 1.5; g.beginPath(); g.arc(p[0].x, p[0].y, 9 + (target.width ? target.width[0] / 2 : 0), 0, 7); g.stroke();
      g.lineWidth = 2; g.beginPath(); g.moveTo(...at(gap, 0)); g.lineTo(...at(gap + 24, 0)); g.moveTo(...at(gap + 16, -7)); g.lineTo(...at(gap + 24, 0)); g.lineTo(...at(gap + 16, 7)); g.stroke();
    }
    if (!result) return;
    g.strokeStyle = RED; g.lineWidth = 1; // error hairs, up to four times life size, fainter where the mark was softer
    if (!target.width) result.mine.forEach((q, i) => {
      const h = result.hits[i];
      const k = Math.max(1, Math.min(4, 48 / (h.d || 1))); // small misses are magnified, big ones speak for themselves
      if (i % 2) return;
      g.globalAlpha = 0.6 * q.w; g.beginPath(); g.moveTo(h.x, h.y); g.lineTo(h.x + (q.x - h.x) * k, h.y + (q.y - h.y) * k); g.stroke();
    });
    g.lineWidth = 2;
    const pos = result.motion.pos;
    for (const d of result.dips) { g.globalAlpha = d.w; g.beginPath(); g.arc(pos[d.at].x, pos[d.at].y, 7 + 9 * d.loss, 0, 7); g.stroke(); }
    g.globalAlpha = 1;
    if (probe !== null) dot((result.width ? result.width.at : pos)[probe], 6, RED);
  }

  function drawEdges(g) { // the edges given, and once graded the true ones, how far off yours were, and which cost the most
    const line = i => { const e = Sketch.EDGES[i], a = target.corners[e.a], b = target.corners[e.b]; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); };
    g.lineWidth = 2; g.lineJoin = 'round'; target.given.forEach(line);
    if (!result) return;
    const w = result.worst;
    if (w.points >= 2) { g.save(); g.strokeStyle = RED; g.globalAlpha = 0.22; g.lineWidth = 34; line(w.i); g.restore(); }
    g.save(); g.lineWidth = 1.5; g.globalAlpha = 0.8; target.missing.forEach(line); g.globalAlpha = 0.45; g.lineWidth = 1; g.setLineDash([4, 5]); target.back.forEach(line); g.restore();
    g.strokeStyle = RED; g.lineWidth = 1;
    result.hairs.forEach((q, i) => { if (i % 2) return; g.globalAlpha = 0.6 * q.w; g.beginPath(); g.moveTo(q.hx, q.hy); g.lineTo(q.x, q.y); g.stroke(); });
    g.globalAlpha = 1;
    if (w.points < 2) return;
    const [a, b] = w.P, m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, d = Math.hypot(b.x - a.x, b.y - a.y) || 1, c = result.circle || m, area = box(), text = `\u2212${Math.round(w.points)} accuracy`;
    let nx = -(b.y - a.y) / d, ny = (b.x - a.x) / d; if (nx * (m.x - c.x) + ny * (m.y - c.y) < 0) { nx = -nx; ny = -ny; }
    g.font = '30px "Covered By Your Grace", cursive'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = RED;
    const half = g.measureText(text).width / 2, r = 34 + half * Math.abs(nx);
    g.fillText(text, Math.max(area.x + half, Math.min(area.x + area.w - half, m.x + nx * r)), Math.max(area.y, Math.min(area.y + area.h, m.y + ny * r)));
  }

  function drawCube(g) {
    const poly = f => { g.beginPath(); f.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p.x, p.y)); g.closePath(); };
    const [face] = target.faces;
    poly(face); g.fillStyle = 'rgba(255,250,240,.38)'; g.fill();
    g.lineJoin = 'round'; for (const f of target.faces) { poly(f); g.stroke(); }
    if (!result) return; // the construction: diagonals find the centre, the circle touches each edge's true middle
    g.save(); g.lineWidth = 1; g.globalAlpha = 0.6; g.setLineDash([4, 4]); g.beginPath();
    const t = target.touch;
    for (const [a, b] of [[face[0], face[2]], [face[1], face[3]], [t[0], t[2]], [t[1], t[3]]]) { g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); }
    g.stroke(); g.restore(); g.fillStyle = GUIDE;
    for (const p of t) { g.beginPath(); g.arc(p.x, p.y, 4, 0, 7); g.fill(); }
  }

  function costliest(g) { // highlight the stretch that lost the most points, and say why
    const { points, from, to, why } = result.cost.worst;
    if (points < 2) return;
    const p = result.mine.slice(from, to + 1), mid = p[p.length >> 1], a = p[0], b = p[p.length - 1], d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    g.save(); g.beginPath(); p.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q.x, q.y));
    g.strokeStyle = RED; g.globalAlpha = 0.22; g.lineWidth = 34; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); g.globalAlpha = 1;
    const text = `−${Math.round(points)} ${why}`, all = result.mine, cx = all.reduce((s, q) => s + q.x, 0) / all.length, cy = all.reduce((s, q) => s + q.y, 0) / all.length;
    let nx = -(b.y - a.y) / d, ny = (b.x - a.x) / d; if (nx * (mid.x - cx) + ny * (mid.y - cy) < 0) { nx = -nx; ny = -ny; }
    g.font = '30px "Covered By Your Grace", cursive'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = RED;
    const w = g.measureText(text).width / 2, r = 36 + w * Math.abs(nx), area = box();
    const keep = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    // beside the stretch, slid along it or put on its other side if the score circle is there
    const ux = (b.x - a.x) / d, uy = (b.y - a.y) / d, c = result.circle, spots = [];
    for (const far of [1, 1.6]) for (const side of [1, -1]) for (const slide of [0, -40, 40, -80, 80, -130, 130])
      spots.push({ x: keep(mid.x + side * nx * r * far + ux * slide, area.x + w, area.x + area.w - w), y: keep(mid.y + side * ny * r * far + uy * slide, area.y, area.y + area.h) });
    const free = q => !c || Math.hypot(Math.max(0, Math.abs(q.x - c.x) - w), Math.max(0, Math.abs(q.y - c.y) - 15)) > c.r + 8;
    const at = spots.find(free) || spots[0];
    g.fillText(text, at.x, at.y);
    g.restore();
  }

  function ribbon(g) { // the outline of the mark you are asked to make
    const p = target.path, n = p.length - 1, edge = side => p.map((q, i) => {
      const a = p[Math.max(0, i - 2)], b = p[Math.min(n, i + 2)], d = Math.hypot(b.x - a.x, b.y - a.y) || 1, w = side * target.width[i] / 2;
      return { x: q.x - (b.y - a.y) / d * w, y: q.y + (b.x - a.x) / d * w };
    });
    g.beginPath(); [...edge(1), ...edge(-1).reverse()].forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q.x, q.y)); g.closePath(); g.stroke();
  }

  function widthGraph(g, w, h) { // target as an area, yours as a line, the difference in red
    const { want, got } = result.width, n = want.length - 1, floor = h - 2, top = Math.max(...want, ...got) * 1.05;
    const x = i => i / n * w, y = v => floor - v / top * (h - 6);
    const line = (v, start) => v.forEach((s, i) => g[i || !start ? 'lineTo' : 'moveTo'](x(i), y(s)));
    g.beginPath(); g.moveTo(0, floor); line(want); g.lineTo(w, floor); g.closePath(); g.fillStyle = '#cfc8bb'; g.fill();
    g.beginPath(); line(want, true); for (let i = n; i >= 0; i--) g.lineTo(x(i), y(got[i])); g.closePath(); g.globalAlpha = 0.75; g.fillStyle = RED; g.fill(); g.globalAlpha = 1;
    g.beginPath(); line(got, true); g.strokeStyle = LEAD; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke();
    if (probe !== null) { g.lineWidth = 1.5; g.beginPath(); g.moveTo(x(probe), 0); g.lineTo(x(probe), floor); g.stroke(); }
  }

  function graph() {
    const c = $('speed'), w = c.clientWidth, h = c.clientHeight, d = devicePixelRatio || 1, g = c.getContext('2d');
    if (!w || !result || (result.sheet && !result.profile)) return;
    c.width = w * d; c.height = h * d; g.setTransform(d, 0, 0, d, 0, 0);
    if (result.profile) return Gradient.graph(g, w, h, result);
    if (result.width) return widthGraph(g, w, h);
    const v = result.motion.speed, n = v.length - 1, floor = h - 2;
    const x = i => i / n * w, y = s => floor - s / result.motion.top * (h - 8);
    g.beginPath(); g.moveTo(0, floor); v.forEach((s, i) => g.lineTo(x(i), y(s))); g.lineTo(w, floor); g.closePath();
    g.fillStyle = '#cfc8bb'; g.fill();
    for (const d of result.dips) { // speed lost, pooled between the humps
      g.beginPath();
      for (let i = d.from; i <= d.to; i++) g.lineTo(x(i), y(result.water[i]));
      for (let i = d.to; i >= d.from; i--) g.lineTo(x(i), y(v[i]));
      g.closePath(); g.globalAlpha = Math.max(0.15, d.w); g.fillStyle = RED; g.fill(); g.globalAlpha = 1;
    }
    g.beginPath(); v.forEach((s, i) => g[i ? 'lineTo' : 'moveTo'](x(i), y(s))); g.strokeStyle = LEAD; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke();
    if (probe !== null) { g.strokeStyle = LEAD; g.lineWidth = 1.5; g.beginPath(); g.moveTo(probe / n * w, 0); g.lineTo(probe / n * w, floor); g.stroke(); }
  }
  const scrub = e => {
    if (!result || result.sheet) return;
    const r = $('speed').getBoundingClientRect(), v = result.width ? result.width.got : result.motion.speed;
    probe = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (v.length - 1));
    $('probe').textContent = result.width ? `${v[probe].toFixed(1)} px, target ${result.width.want[probe].toFixed(1)}` : `${Math.round(v[probe] / result.motion.top * 100)}% of top speed`; graph(); overlay();
  };
  $('speed').addEventListener('pointerdown', scrub); $('speed').addEventListener('pointermove', scrub);
  $('speed').addEventListener('pointerleave', () => { probe = null; $('probe').textContent = ''; graph(); overlay(); });

  /* Developer tools, switched on in Settings: go to any level of this game, or start over. */
  const blank = kind => ({ ...fresh(), dirs: Array.from({ length: Drills.ways(kind) }, () => ({ skill: null, last: [], clear: false })) });
  $('dev-level').innerHTML = Array.from({ length: 10 }, (_, i) => `<option>${i + 1}</option>`).join('');
  $('dev-level').onchange = e => {
    const s = save[save.kind]; s.level = Number(e.target.value); for (const d of s.dirs) { d.last = []; d.clear = false; }
    keep(); next(); e.target.blur();
  };
  const over = (kinds, text) => { for (const k of kinds) save[k] = blank(k); keep(); next(); toast(text); };
  pressTwice('dev-reset', 'Reset game', () => over([save.kind], `${Drills.DRILLS[save.kind].name}: progress reset.`));
  pressTwice('dev-all', 'Reset all', () => over(Object.keys(Drills.DRILLS), 'All practice progress reset.'));

  Letters.ready.then(() => { if (mode === 'practice' && target && target.letters && !engine.strokes.length) next(); });

  $('next').onclick = () => next();
  $('sheet-undo').onclick = undo; $('sheet-redo').onclick = redo; $('sheet-rub').onclick = rub; $('done').onclick = done;
  $('open-log').onclick = $('dev-log').onclick = () => log.toggle();
  $('close-log').onclick = () => { $('log').hidden = true; };
  $('copy-log').onclick = async () => { try { await navigator.clipboard.writeText($('events').value); toast('Copied.'); } catch (e) { $('events').select(); toast('Selected. Press Ctrl or Cmd + C.'); } };
  $('hints').onchange = e => { save.hints = e.target.checked; keep(); overlay(); };
  for (const b of document.querySelectorAll('#kinds button')) b.onclick = () => { save.kind = b.dataset.kind; keep(); next(); };
  return { next, begin, end, overlay, levels: kind => save[kind].level, progress: () => Object.fromEntries(Object.keys(Drills.DRILLS).map(k => [k, save[k]])), redraw() { graph(); overlay(); }, get graded() { return !!result; },
    undo, redo, rub, done, get sheet() { return !!(target && target.sheet); }, get rubbing() { return rubbing; }, get busy() { return drawing() && drawn() > 0; } };
})();

/* ---- modes, keys, frame loop ------------------------------------------------------------------ */
const bar = () => document.body.style.setProperty('--bar', document.querySelector('header').offsetHeight + 'px'); // the header can wrap
function setMode(m) {
  if (pen.active || pan.drag) return;
  settings(false); pan.hold(false); pan.until = 0;
  mode = document.body.dataset.mode = m;
  $('mode-draw').setAttribute('aria-pressed', m === 'draw'); $('mode-practice').setAttribute('aria-pressed', m === 'practice');
  bar();
  if (m === 'practice') Practice.next();
  else { Practice.overlay(); engine.load(page.strokes, page.cam); buttons(); }
  pen.stale = true;
}
$('mode-draw').onclick = () => setMode('draw'); $('mode-practice').onclick = () => setMode('practice');

addEventListener('keydown', e => {
  if (e.key.toLowerCase() === 'd' && !e.ctrlKey && !e.metaKey && !e.altKey) log.toggle();
  if (e.key === 'Escape') { settings(false); $('records').hidden = true; }
  if (e.key === 'Shift') { pen.shift = true; pen.tilt = 70 * Math.PI / 180; pen.stale = true; }
  if (mode === 'draw' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  if (mode === 'draw' && engine && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (e.key.toLowerCase() === 'e') pick(chosen === ERASER ? pick.back || 0 : ERASER);
    else if (e.key.toLowerCase() === 'x') pick(chosen === 4 ? 0 : 4);
    else if (RACK[e.key - 1] !== undefined) pick(RACK[e.key - 1]);
  }
  if (mode === 'practice' && Practice.sheet && !Practice.graded) {
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && key === 'z') { e.preventDefault(); e.shiftKey ? Practice.redo() : Practice.undo(); }
    else if (key === 'e' && !e.ctrlKey && !e.metaKey && !e.altKey) Practice.rub();
    else if (key === 'enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); Practice.done(); }
  } else if (mode === 'practice' && Practice.graded && e.target.tagName !== 'BUTTON') {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); Practice.next(); }
    if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) Practice.next(true);
  }
});
/* Space is taken from the buttons in Draw: one that was just clicked would otherwise be pressed again. */
addEventListener('keydown', e => { if (e.key === ' ' && mode === 'draw' && engine && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); if (!pen.active) pan.hold(true); } });
addEventListener('keyup', e => { if (e.key === ' ') { if (pan.held) e.preventDefault(); pan.hold(false); } });
addEventListener('blur', () => pan.hold(false));
const unshift = () => { if (pen.shift) { pen.shift = false; pen.tilt = 35 * Math.PI / 180; pen.stale = true; } };
addEventListener('keyup', e => { if (e.key === 'Shift') unshift(); });
addEventListener('blur', unshift);

addEventListener('resize', () => {
  if (!engine) return;
  bar(); engine.resize(); pen.stale = true;
  if (mode === 'practice') { Practice.graded || Practice.busy ? Practice.redraw() : Practice.next(); }
});

/* The pencil window is a gauge, not a mirror: it ignores sensor jitter and eases between
 * readings, so it stays quiet in the corner of your eye. The drawing itself uses the raw pen. */
const CALM = { TILT: 1.5 * Math.PI / 180, PRESSURE: 0.04, EASE: 140 }; // smallest change that counts, and ms to follow it
const gauge = { tilt: pen.tilt, pressure: pen.pressure, toTilt: pen.tilt, toPressure: pen.pressure, t: 0 };
function calm(now) {
  if (!prefs.tip) { pen.stale = true; return; } // drawn afresh once it is shown again
  const g = gauge, dt = Math.min(100, now - g.t || 16); g.t = now;
  if (Math.abs(pen.tilt - g.toTilt) > CALM.TILT) { g.toTilt = pen.tilt; pen.stale = true; }
  if (Math.abs(pen.pressure - g.toPressure) > CALM.PRESSURE || (!pen.pressure !== !g.toPressure)) { g.toPressure = pen.pressure; pen.stale = true; }
  const far = Math.abs(g.toTilt - g.tilt) > 0.002 || Math.abs(g.toPressure - g.pressure) > 0.004;
  if (!far && !pen.stale) return;
  const e = 1 - Math.exp(-dt / CALM.EASE);
  g.tilt += (g.toTilt - g.tilt) * e; g.pressure += (g.toPressure - g.pressure) * e;
  drawTip(tipCanvas, g.tilt, g.pressure, inHand());
  const k = contact(g.toTilt, g.toPressure, inHand()), f = v => v < 10 ? v.toFixed(1) : Math.round(v), set = (id, v) => { if ($(id).textContent !== v) $(id).textContent = v; };
  set('tilt', Math.round(g.toTilt * 180 / Math.PI) + '°');
  set('press', g.toPressure ? `${Math.max(5, Math.round(g.toPressure * 20) * 5)}% pressure` : 'hovering');
  set('mark', `${f(k.a * 2)} × ${f(k.b * 2)} px`);
  pen.stale = false;
}

/* The shadow under a hovering pen: the patch of lead that would touch down right now, true to
 * size. A hovering pen has no pressure to report, so it borrows the usual one of the last stroke. */
const shade = { x: 0, y: 0, t: 0, on: false };
function shadow(now) {
  const p = pen.active || pan.held || pan.drag || !prefs.shadow ? null : pen.over, s = shade, el = $('shadow');
  if (!p) { if (s.on) { s.on = false; el.hidden = true; } return; }
  const tilt = pen.shift && p.pressure ? pen.tilt : p.tilt, tx = tilt * Math.cos(p.az), ty = tilt * Math.sin(p.az);
  const e = s.on ? 1 - Math.exp(-Math.min(100, now - s.t) / 40) : 1; // settle the tilt sensor, but never lag the position
  s.x += (tx - s.x) * e; s.y += (ty - s.y) * e; s.t = now;
  const lean = Math.hypot(s.x, s.y), tool = inHand(), k = contact(lean, pen.firm, tool), h = contact(lean, 0.5, tool), off = Math.max(0, h.a - h.b) / (lean || 1);
  el.style.transform = `translate(${p.x + off * s.x}px, ${p.y + off * s.y}px) rotate(${Math.atan2(s.y, s.x)}rad) scale(${k.a}, ${k.b})`;
  el.className = tool === ERASER ? 'eraser' : ''; // light, to show over the marks it is about to take
  el.style.opacity = tool === ERASER ? 0.6 : 0.3 + 0.5 * Math.max(0, 1 - k.b / 2.5); // a fine point is drawn darker, or it would be lost
  if (!s.on) { s.on = true; el.hidden = false; }
}

for (const [on, type] of [[document, 'visibilitychange'], [window, 'focus'], [window, 'pageshow'], [paper, 'pointerenter']]) on.addEventListener(type, () => { frame.more = 4; }); // coming back: show the page afresh
function frame(now = performance.now()) {
  requestAnimationFrame(frame);
  pan.step();
  // A few more times than needed, in case the screen misses one.
  if (engine.dirty) frame.more = 4;
  if (frame.more > 0) { engine.draw(); frame.more--; }
  calm(now); shadow(now); map(now);
}

try {
  bar(); engine = new Engine(paper); pick(chosen); buttons(); engine.load([sample()]); openStore(); frame();
} catch (e) {
  $('broken').hidden = false; $('broken').textContent = 'This browser cannot run the pencil. It needs WebGL2: try a current Safari, Chrome, Edge or Firefox.';
  console.error(e);
}
}
