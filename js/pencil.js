/* The pencil.
 *
 * GEOMETRY. The lead is a solid of revolution. Lean it by `tilt` and it touches the
 * paper where its side has slope t = tan(tilt), so the profile is written directly in
 * terms of that slope: how fast the touching point travels up the side as you lean.
 *     dr/dt = TIP + BODY * t + SIDE * t^FLARE
 * Integrating gives the radius r(t), and dz = t dr gives the height z(t).
 * BODY alone would open the mark evenly; SIDE makes it take off when laid down.
 * Press it in and the part below the paper line is the contact patch. Everything the
 * pencil draws comes from that patch, and the profile window draws the same curve.
 *
 * RENDERING. Patches are stamped as ellipses into a float texture (WebGL2).
 * A fine paper height map varies how much lead each spot takes. It tints the
 * shading but never leaves bare holes; TOOTH sets how much of it shows.
 *
 * LAYERING. The texture stores lead as c = 1 - exp(-m), where m is the amount laid
 * down, so ordinary blending adds up m exactly. The page shader turns m into darkness d
 * by dd/dm = (1 - d)^RESIST: every layer adds less the darker the spot already is.
 *
 * COLORS. The other three channels hold what the lead absorbs, -log(color), averaged by
 * amount with the newest layer counting most. Averaging absorption instead of color is how
 * pigments mix: yellow over blue turns green, and black muddies whatever it touches.
 *
 * ERASING. The eraser is sharpened like the pencil, so it leans and spreads the same way, only
 * larger and softer. Rubbing takes away a share of the lead that is there, so a heavy mark
 * leaves a ghost where a light one is gone.
 *
 * All lengths are CSS pixels. Tilt is radians from vertical.
 */
(function (root) {
'use strict';

/* ---- tune the feel here ------------------------------------------------ */
const LEAD = {
  TIP: 0.02,       // roundness of the very point: smaller = sharper
  BODY: 1.5,       // widening from upright to about 40 degrees
  SIDE: 6.06,      // widening when laid down, 45 degrees and up
  FLARE: 5.02,     // how suddenly that takes off
  RMAX: 84,        // radius of the whole lead
  DEPTH: 1,        // how far the paper gives at medium pressure. Mark size goes with lead
                   // radius times this, so softer paper allows a slimmer pencil
  SWELL: 0.8,      // how much pressure widens the mark: 0 = not at all
  POINT: 0.22,     // share of that depth when upright, so the point stays fine
  MAX_TILT: 62 * Math.PI / 180, // leaning further rests here, on the widest part
  DARK: 2.3,       // how much lead a pass leaves
  TONE: 1.35,      // how dark a given amount of lead looks
  RESIST: 1.9,      // how much dark areas resist getting darker: 1 = not at all, 3 = a lot
  LIGHT: 2.1,      // how faint a light touch is: 1 = in step with pressure, higher = fainter
  FIRM: 1.0,       // the pressure that counts as a firm line; higher = everything lighter
  HARD: 1.2,       // extra lead when you really bear down, above 70% pressure
  FAINT: 0.02,     // the least lead a mark can leave: even a feather touch
  BITE: 1.25,      // how deep pressure reaches into the paper grain
  TOOTH: 0.45,     // paper texture: 0 = perfectly smooth, 1 = rough
};
const RUBBER = {
  SIZE: 2,         // how much larger than the lead
  SOFT: 1.5,       // how much pressure widens it, see SWELL
  LIFT: 4.5,       // how much lead a pass takes away
  LIGHT: 1.5,      // how gentle a light touch is, see LIGHT above
};
const PAPER = [186, 178, 165]; // red, green, blue, 0..255
/* The pencils. A stamp's flow carries the pencil's number: flow + 2 * number, except white,
 * which is minus the flow. Add new colors at the end so saved drawings keep theirs. */
const PENCILS = [
  { name: 'Black', color: [22, 23, 26], strength: 1 },
  { name: 'Red', color: [172, 46, 40], strength: 1.15 },
  { name: 'Yellow', color: [228, 172, 44], strength: 1.4 },
  { name: 'Blue', color: [36, 84, 140], strength: 1.05 },
  { name: 'White', color: [251, 248, 241], strength: 1.5 },
  { name: 'Eraser', color: [205, 126, 116], strength: 0 },
];
const WHITE = 4, ERASER = 5;
const absorb = c => `vec3(${c.map(v => (-Math.log(v / 255) / 3).toFixed(4))})`; // /3 keeps it under 1
const glsl = c => `vec3(${c.map(v => (v / 255).toFixed(4))})`;
const radius = t => { // both take the slope t, negative on the far side
  const u = Math.abs(t), n = LEAD.FLARE;
  return Math.sign(t) * (LEAD.TIP * u + LEAD.BODY * u * u / 2 + LEAD.SIDE * Math.pow(u, n + 1) / (n + 1));
};
const height = t => {
  const u = Math.abs(t), n = LEAD.FLARE;
  return LEAD.TIP * u * u / 2 + LEAD.BODY * u * u * u / 3 + LEAD.SIDE * Math.pow(u, n + 2) / (n + 2);
};
const TMAX = (() => { // slope where the lead reaches full width
  let a = 0, b = 50;
  for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (radius(m) < LEAD.RMAX) a = m; else b = m; }
  return a;
})();

/* Contact patch for a lean and a pressure (0..1).
 * a: half length along the lean, b: half width, c: distance from tip to centre. */
function contact(tilt, pressure, pencil = 0) {
  const rub = pencil === ERASER, size = rub ? RUBBER.SIZE : 1;
  const th = Math.min(Math.max(tilt, 0), LEAD.MAX_TILT);
  const depth = LEAD.DEPTH * (1 + (rub ? RUBBER.SOFT : LEAD.SWELL) * (pressure - 0.5)) * (LEAD.POINT + (1 - LEAD.POINT) * Math.min(1, th / (Math.PI / 6)));
  const s = Math.sin(th), co = Math.cos(th), tc = Math.min(TMAX, Math.tan(th));
  const Y = t => height(t) * co - radius(t) * s;         // height above paper
  const X = t => height(t) * s + radius(t) * co;         // position along paper
  const limit = Y(tc) + depth;
  const edge = (f, inside, outside, max) => {
    if (f(outside) < max) return outside;
    for (let i = 0; i < 24; i++) { const m = (inside + outside) / 2; if (f(m) < max) inside = m; else outside = m; }
    return inside;
  };
  const t1 = edge(Y, tc, -TMAX, limit), t2 = edge(Y, tc, TMAX, limit);
  const x1 = X(t1), x2 = X(t2);
  const point = radius(edge(height, 0, TMAX, depth));    // half width of the point itself
  const b = Math.hypot(s > 0.01 ? Math.sqrt(2 * depth * radius(tc) / s) : 0, point * Math.pow(co, 6));
  return { a: size * Math.max((x2 - x1) / 2, b * 0.9), b: size * b, c: size * (x1 + x2) / 2, t1, t2, sink: size * limit };
}

const push = pressure => LEAD.FAINT + 0.925 * Math.pow(Math.max(pressure, 0.01) / LEAD.FIRM, LEAD.LIGHT)
  + LEAD.HARD * Math.pow(Math.max(0, pressure - 0.7) / 0.3, 2);
/* How dark a line comes out, 0..1. The grader weighs mistakes with this. */
function ink(pressure, tilt) {
  const k = contact(tilt, pressure);
  return 1 - Math.exp(-LEAD.DARK * push(pressure) / Math.pow(k.a * k.b, 0.2));
}

/* ---- turning pointer samples into stamps ------------------------------- */
const N = 7; // floats per stamp: x, y, a, b, angle, flow, bite

const hold = q => 0.5 * Math.min(1, 5 / q.a); // passes left by resting, see rest()

const LEASH = 2.5 * Math.PI / 180;

class Stroke {
  constructor(pencil = 0) { this.pencil = pencil; this.out = []; this.prev = null; this.mid = null; this.carry = 0; this.moved = 0; this.rested = 0; this.peak = null; }

  add(p) { // {x, y, pressure, tilt, az, t in ms}
    const last = this.prev;
    let tx = p.tilt * Math.cos(p.az), ty = p.tilt * Math.sin(p.az), pr = p.pressure;
    if (last) { // tilt and pressure sensors are noisier than position
      const dt = p.t === undefined ? 5 : Math.max(0, p.t - this.t), lag = ms => 1 - Math.exp(-dt / ms);
      tx = last.tx + (tx - last.tx) * lag(12); ty = last.ty + (ty - last.ty) * lag(12);
      pr = last.pr + (pr - last.pr) * lag(5);
    }
    this.t = p.t;
    const tilt = Math.hypot(tx, ty);
    const k = contact(tilt, pr, this.pencil);
    // Where the patch sits. It starts at the stylus tip and reaches out under the barrel, so
    // it moves when the lean does, even with the tip still: that is how twirling the pencil
    // on one spot grinds out a dot. Sensor jitter must not do the same, so the lean used here
    // is dragged along on a short leash and ignores anything smaller.
    const L = this.lean || (this.lean = { x: tx, y: ty }), pull = Math.hypot(tx - L.x, ty - L.y);
    if (pull > LEASH) { L.x += (tx - L.x) * (1 - LEASH / pull); L.y += (ty - L.y) * (1 - LEASH / pull); }
    const lt = Math.hypot(L.x, L.y), h = contact(lt, 0.5, this.pencil), off = Math.max(0, h.a - h.b) / (lt || 1);
    const q = { x: p.x + off * L.x, y: p.y + off * L.y, tx, ty, pr, a: k.a, b: k.b };
    if (!this.peak || q.pr >= this.peak.pr) this.peak = q;
    this.rest(q);
    if (!last) { this.prev = this.mid = q; return; }
    const m = {};
    for (const f in q) m[f] = (last[f] + q[f]) / 2;
    this.curve(this.mid, last, m);
    this.mid = m; this.prev = q;
  }

  end() {
    if (!this.prev) return;
    if (this.moved >= 0.5) this.curve(this.mid, this.prev, this.prev);
    // A tap or a tiny mark never slides a whole patch length: make up the difference.
    const short = 1 - this.moved / (2 * this.peak.a);
    if (short > 0) this.stamp(this.peak, (1 - hold(this.peak)) * short);
  }

  /* Setting the lead down marks the paper before it moves. Half a pass is what the start
   * of a line would otherwise be missing, so long strokes get no blob. Broad patches get
   * less, since theirs would show as a dark wedge where the shading begins. */
  rest(q) {
    if (this.moved > q.a) return;
    const lead = this.force(q.pr);
    if (lead <= this.rested) return;
    this.stamp(q, hold(q) * (1 - this.rested / lead)); this.rested = lead;
  }

  curve(p0, p1, p2) { // quadratic from p0 to p2 with control p1
    const len = Math.hypot(p1.x - p0.x, p1.y - p0.y) + Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (len < 1e-3) return;
    const mix = (t, f) => (1 - t) * (1 - t) * p0[f] + 2 * t * (1 - t) * p1[f] + t * t * p2[f];
    let at = this.carry;
    while (at < len) {
      const t = at / len, q = {};
      for (const f of ['x', 'y', 'tx', 'ty', 'pr', 'a', 'b']) q[f] = mix(t, f);
      const dx = (1 - t) * (p1.x - p0.x) + t * (p2.x - p1.x);
      const dy = (1 - t) * (p1.y - p0.y) + t * (p2.y - p1.y);
      const ang = Math.atan2(q.ty, q.tx), dir = Math.atan2(dy, dx) - ang;
      // half length of the patch in the direction of travel
      const ext = 1 / Math.hypot(Math.cos(dir) / q.a, Math.sin(dir) / q.b);
      const step = Math.min(4, Math.max(0.35, ext * 0.22));
      // equal steps in t are not equal steps on paper: ink follows the distance covered
      this.stamp(q, step * (2 * Math.hypot(dx, dy) / len) / (2 * ext));
      at += step;
    }
    this.carry = at - len; this.moved += len;
  }

  force(pr) { return this.pencil === ERASER ? Math.pow(Math.max(pr, 0.01), RUBBER.LIGHT) : push(pr) * PENCILS[this.pencil].strength; }

  stamp(q, passes) { // passes: share of the lead that one full slide would leave
    const spread = Math.pow(q.a * q.b, 0.2);              // same force, more area: lighter
    const force = this.force(q.pr), rub = this.pencil === ERASER;
    const flow = 1 - Math.exp(-(rub ? RUBBER.LIFT * force : LEAD.DARK * force / spread) * passes);
    const bite = rub ? Math.min(1.35, 0.4 + 1.1 * Math.pow(q.pr, 0.6)) : Math.min(1.35, 0.15 + LEAD.BITE * Math.pow(q.pr, 0.6) / Math.pow(spread, 0.55));
    this.out.push(q.x, q.y, q.a, q.b, Math.atan2(q.ty, q.tx), this.pencil === WHITE ? -flow : flow + 2 * this.pencil, bite);
  }

  take() { const o = new Float32Array(this.out); this.out = []; return o; }
}

/* A patch of even tone, 0..1 as it looks on the page, laid down as many small overlapping stamps.
 * Works the page shader backwards to find how much lead that takes. */
function patch({ x, y, w, h }, tone) {
  const sum = c => c[0] + c[1] + c[2], k = LEAD.RESIST - 1, full = 1 - Math.pow(1 + k * 7.6 * LEAD.TONE, -1 / k);
  const d = Math.min(0.98, tone / (1 - sum(PENCILS[0].color) / sum(PAPER))) * full, m = (Math.pow(1 - d, -k) - 1) / k / LEAD.TONE;
  const R = 3.2, S = 1.3, each = m / (Math.PI * R * R / (S * S) * 0.767 * 0.94), flow = 1 - Math.exp(-each), out = [];
  for (let j = y + 1.6; j <= y + h - 1.6; j += S) for (let i = x + 1.6; i <= x + w - 1.6; i += S) out.push(i, j, R, R, 0, flow, 1);
  return new Float32Array(out);
}

/* ---- paper ------------------------------------------------------------- */
function makeGrain(size) { // tileable value noise, equalised so heights are uniform 0..1
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const h = new Float32Array(size * size);
  for (const [cell, amp] of [[2, 0.8], [4, 0.8], [8, 0.3]]) {
    const n = size / cell, g = new Float32Array(n * n).map(rnd);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = x / cell, v = y / cell, i = u | 0, j = v | 0;
      let fx = u - i, fy = v - j;
      fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const i1 = (i + 1) % n, j1 = (j + 1) % n;
      h[y * size + x] += amp * ((g[j * n + i] * (1 - fx) + g[j * n + i1] * fx) * (1 - fy)
        + (g[j1 * n + i] * (1 - fx) + g[j1 * n + i1] * fx) * fy);
    }
  }
  const bins = new Uint32Array(4096), scale = 4095 / 1.91;
  for (const v of h) bins[v * scale | 0]++;
  for (let i = 1; i < 4096; i++) bins[i] += bins[i - 1];
  return Uint8Array.from(h, v => 255 * bins[v * scale | 0] / h.length);
}

/* ---- WebGL -------------------------------------------------------------- */
const GRAIN = 1024;
const STAMP_VS = `#version 300 es
layout(location=0) in vec2 corner; layout(location=1) in vec4 box; layout(location=2) in vec3 ink;
uniform vec2 page, cam; out vec2 v; out vec2 at; flat out vec2 r; flat out vec2 fb;
void main(){ r=box.zw; fb=ink.yz; v=corner*(r+1.); float c=cos(ink.x),s=sin(ink.x);
  at=box.xy+vec2(c*v.x-s*v.y,s*v.x+c*v.y); gl_Position=vec4((at-cam)/page*2.-1.,0,1); }`;
const STAMP_FS = `#version 300 es
precision highp float; in vec2 v; in vec2 at; flat in vec2 r; flat in vec2 fb;
uniform sampler2D grain; uniform float dpr, tooth; out vec4 o;
const vec3 K[${PENCILS.length}]=vec3[](${PENCILS.map(p => absorb(p.color))});
void main(){ vec2 q=v/r; float p=length(q), g=max(length(q/r),1e-4);
  float cover=clamp(.5-(p-1.)*p/g*dpr,0.,1.);
  float body=mix(.3,1.,sqrt(max(0.,1.-p*p)));
  float h=texture(grain,at*2./${GRAIN}.).r, t=1.-fb.y;
  int id=fb.x<0.?${WHITE}:int(fb.x/2.);
  float d=(fb.x<0.?-fb.x:fb.x-2.*float(id))*cover*body*mix(1.,smoothstep(t-.6,t+.6,h),tooth);
  o=vec4(id==${ERASER}?vec3(0):K[id]*d,d); }`;
/* Takes a share of the lead away: m becomes m * keep. The eraser's stamps are gathered first,
 * and 1 - keep builds up in alpha exactly as lead does. */
const WIPE_FS = `#version 300 es
precision highp float; uniform sampler2D ink, rub; out vec4 o;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec4 lead=texelFetch(ink,p,0); float keep=1.-texelFetch(rub,p,0).a;
  float c=1.-pow(max(1.-lead.a,.0005),keep); o=keep>.9999?lead:vec4(lead.rgb*c/max(lead.a,1e-5),c); }`;
const PAGE_VS = `#version 300 es
layout(location=0) in vec2 corner; out vec2 uv;
void main(){ uv=vec2(corner.x,-corner.y)*.5+.5; gl_Position=vec4(corner,0,1); }`;
const PAGE_FS = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D ink, grain; uniform vec2 page, cam, layer; out vec4 o;
void main(){ vec4 lead=texture(ink,uv); float m=-log(max(1.-lead.a,.0005))*layer.x, k=layer.y-1.;
  float top=7.6*layer.x, d=k<.01?1.-exp(-m):(1.-pow(1.+k*m,-1./k))/(1.-pow(1.+k*top,-1./k)), h= // the most a spot can hold is full black
    texture(grain,(uv*page+cam)*2./${GRAIN}.).r;
  vec3 paper=${glsl(PAPER)}+(h-.5)*.006;
  o=vec4(mix(paper,exp(-3.*lead.rgb/max(lead.a,1e-4)),min(1.,d)),1); }`;

/* The part of the page that a stroke touches. */
const boxes = new WeakMap();
function boxOf(data) {
  let b = boxes.get(data); if (b) return b;
  b = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
  for (let i = 0; i < data.length; i += N) {
    const r = Math.max(data[i + 2], data[i + 3]) + 2;
    b.x0 = Math.min(b.x0, data[i] - r); b.x1 = Math.max(b.x1, data[i] + r); b.y0 = Math.min(b.y0, data[i + 1] - r); b.y1 = Math.max(b.y1, data[i + 1] + r);
  }
  boxes.set(data, b); return b;
}

/* The page has no edges. Stamps are placed on it, and the canvas is a window whose top left corner
 * is at `cam`, always a whole number of screen pixels so that a mark looks the same wherever it is. */
class Engine {
  constructor(canvas) {
    this.canvas = canvas; this.strokes = []; this.dirty = false; this.cam = { x: 0, y: 0 }; this.clip = null;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.init(); this.resize(true); });
    this.init(); this.resize(true);
  }

  init() {
    const gl = this.gl = this.canvas.getContext('webgl2',
      { alpha: false, antialias: false, depth: false }); // not `desynchronized`: after a pause, Edge went on showing the old page
    if (!gl) throw new Error('WebGL2 is not available');
    this.half = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    const build = (vs, fs) => {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      return { p, u: n => gl.getUniformLocation(p, n) };
    };
    this.stampProg = build(STAMP_VS, STAMP_FS); this.pageProg = build(PAGE_VS, PAGE_FS); this.wipeProg = build(PAGE_VS, WIPE_FS);
    const quad = gl.createBuffer();
    this.instances = gl.createBuffer();
    const corners = () => {
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.stampVao = gl.createVertexArray(); gl.bindVertexArray(this.stampVao); corners();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    for (const [loc, n, off] of [[1, 4, 0], [2, 3, 16]]) {
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, N * 4, off);
      gl.vertexAttribDivisor(loc, 1);
    }
    this.pageVao = gl.createVertexArray(); gl.bindVertexArray(this.pageVao); corners();
    const grain = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, grain);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, GRAIN, GRAIN, 0, gl.RED, gl.UNSIGNED_BYTE, this.grain || (this.grain = makeGrain(GRAIN)));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.live = this.base = this.saved = this.rubbed = this.under = null;
  }

  target() {
    const gl = this.gl, tex = gl.createTexture(), fb = gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, this.half ? gl.RGBA16F : gl.RGBA8, this.W, this.H);
    for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.NEAREST);
    for (const f of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, f, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fb };
  }

  resize(force) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, d = Math.min(devicePixelRatio || 1, 3);
    if (!w || !h || (!force && w === this.w && h === this.h && d === this.dpr)) return;
    Object.assign(this, { w, h, dpr: d, W: Math.round(w * d), H: Math.round(h * d) });
    this.canvas.width = this.W; this.canvas.height = this.H; this.cam = this.whole(this.cam);
    for (const t of [this.live, this.base, this.saved, this.rubbed, this.under]) if (t) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fb); }
    this.rubbed = this.under = null; // made when the eraser is first used
    this.live = this.target(); this.base = this.target(); this.saved = this.target();
    this.rebuild();
  }

  stamps(data, to) {
    if (!data.length || this.lost) return;
    if (data[5] >= 2 * ERASER) return this.erase(data, to || this.live);
    const gl = this.gl, c = this.clip; if (c) { gl.enable(gl.SCISSOR_TEST); gl.scissor(c.x, c.y, c.w, c.h); }
    this.lay(data, to || this.live); if (c) gl.disable(gl.SCISSOR_TEST);
  }
  lay(data, to) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb); gl.viewport(0, 0, this.W, this.H);
    gl.useProgram(this.stampProg.p); gl.bindVertexArray(this.stampVao);
    gl.uniform2f(this.stampProg.u('page'), this.w, this.h); gl.uniform2f(this.stampProg.u('cam'), this.cam.x, this.cam.y);
    gl.uniform1f(this.stampProg.u('dpr'), this.dpr); gl.uniform1i(this.stampProg.u('grain'), 1);
    gl.uniform1f(this.stampProg.u('tooth'), LEAD.TOOTH);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // adds up lead, see LAYERING
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, data.length / N);
    gl.disable(gl.BLEND); this.dirty = true;
  }

  erase(data, to) {
    const gl = this.gl;
    if (!this.rubbed) { this.rubbed = this.target(); this.under = this.target(); }
    const b = boxOf(data), { cam, dpr: d } = this, c = this.clip || { x: 0, y: 0, w: this.W, h: this.H }; // only the part being rubbed
    const x0 = Math.max(c.x, Math.floor((b.x0 - cam.x) * d)), y0 = Math.max(c.y, Math.floor((b.y0 - cam.y) * d));
    const x1 = Math.min(c.x + c.w, Math.ceil((b.x1 - cam.x) * d)), y1 = Math.min(c.y + c.h, Math.ceil((b.y1 - cam.y) * d));
    if (x1 <= x0 || y1 <= y0) return;
    gl.enable(gl.SCISSOR_TEST); gl.scissor(x0, y0, x1 - x0, y1 - y0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rubbed.fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    this.lay(data, this.rubbed);
    this.copy(to, this.under); // blits are scissored too
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb); gl.useProgram(this.wipeProg.p); gl.bindVertexArray(this.pageVao);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.rubbed.tex);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.under.tex);
    gl.uniform1i(this.wipeProg.u('ink'), 0); gl.uniform1i(this.wipeProg.u('rub'), 2);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.SCISSOR_TEST); this.dirty = true;
  }

  copy(from, to) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fb);
    gl.blitFramebuffer(0, 0, this.W, this.H, 0, 0, this.W, this.H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  /* Lets the start of a stroke be redrawn while it is still being worked out. */
  save() { if (!this.lost) this.copy(this.live, this.saved); }
  restore() { if (!this.lost) { this.copy(this.saved, this.live); this.dirty = true; } }

  /* `base` holds all but the most recent strokes, so undo replays only a few. */
  rebuild() {
    if (this.lost || !this.base) return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.base.fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    this.baked = Math.max(0, this.strokes.length - 25);
    this.some(0, this.baked, this.base);
    this.replay();
  }
  some(from, to, layer) { // those strokes that show in the window, or in the part of it being filled
    const d = this.dpr, c = this.clip || { x: 0, y: 0, w: this.W, h: this.H }, x = this.cam.x + c.x / d, y = this.cam.y + c.y / d;
    for (let i = from; i < to; i++) { const b = boxOf(this.strokes[i].data); if (b.x1 > x && b.y1 > y && b.x0 < x + c.w / d && b.y0 < y + c.h / d) this.stamps(this.strokes[i].data, layer); }
  }
  replay() {
    this.copy(this.base, this.live);
    this.some(this.baked, this.strokes.length, this.live);
    this.dirty = true;
  }
  load(strokes, cam = { x: 0, y: 0 }) { this.strokes = strokes; this.cam = this.whole(cam); this.rebuild(); }

  /* Moving the window. What stays in sight slides over, and only the strips that come into sight are drawn. */
  whole(p) { return { x: Math.round(p.x * this.dpr) / this.dpr, y: Math.round(p.y * this.dpr) / this.dpr }; }
  look(p) {
    const to = this.whole(p), { W, H, gl } = this, dx = Math.round((to.x - this.cam.x) * this.dpr), dy = Math.round((to.y - this.cam.y) * this.dpr);
    if (!dx && !dy) return;
    this.cam = to; if (this.lost) return;
    if (Math.abs(dx) >= W || Math.abs(dy) >= H) return this.rebuild();
    const keep = { x: Math.max(0, -dx), y: Math.max(0, -dy), w: W - Math.abs(dx), h: H - Math.abs(dy) };
    for (const layer of ['base', 'live']) { // over to the spare page, which then takes its place
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this[layer].fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.saved.fb);
      gl.blitFramebuffer(keep.x + dx, keep.y + dy, keep.x + dx + keep.w, keep.y + dy + keep.h, keep.x, keep.y, keep.x + keep.w, keep.y + keep.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      [this[layer], this.saved] = [this.saved, this[layer]];
    }
    const strips = [{ x: dx > 0 ? W - dx : 0, y: 0, w: Math.abs(dx), h: H }, { x: keep.x, y: dy > 0 ? H - dy : 0, w: keep.w, h: Math.abs(dy) }];
    for (const c of strips) if (c.w && c.h) {
      gl.enable(gl.SCISSOR_TEST); gl.scissor(c.x, c.y, c.w, c.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.base.fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.SCISSOR_TEST);
      this.clip = c; this.some(0, this.baked, this.base);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(c.x, c.y, c.w, c.h); this.copy(this.base, this.live); gl.disable(gl.SCISSOR_TEST);
      this.some(this.baked, this.strokes.length, this.live); this.clip = null;
    }
    this.dirty = true;
  }

  /* Everything drawn, or nothing. */
  bounds() {
    if (!this.strokes.length) return null;
    return this.strokes.reduce((m, s) => { const b = boxOf(s.data); return s.data[5] >= 2 * ERASER ? m : { x0: Math.min(m.x0, b.x0), y0: Math.min(m.y0, b.y0), x1: Math.max(m.x1, b.x1), y1: Math.max(m.y1, b.y1) }; }, { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 });
  }

  /* A picture of the window, or of the whole drawing if it goes beyond it. Put together window by window. */
  picture() {
    const was = this.cam, { w, h, W, H, dpr: d } = this, b = this.bounds(), out = document.createElement('canvas'), one = document.createElement('canvas'); one.width = W; one.height = H;
    let a = { x: was.x, y: was.y, w, h };
    if (b && b.x1 > b.x0 && (b.x0 < a.x || b.y0 < a.y || b.x1 > a.x + w || b.y1 > a.y + h)) { const from = this.whole({ x: b.x0 - 40, y: b.y0 - 40 }); a = { ...from, w: Math.ceil(b.x1 + 40 - from.x), h: Math.ceil(b.y1 + 40 - from.y) }; }
    const fit = Math.min(1, 16000 / (a.w * d), 16000 / (a.h * d), Math.sqrt(1.2e8 / (a.w * a.h * d * d))); // what browsers can hold
    out.width = Math.round(a.w * d * fit); out.height = Math.round(a.h * d * fit);
    const g = out.getContext('2d'), o = one.getContext('2d'), image = o.createImageData(W, H);
    for (let y = 0; y < a.h; y += h) for (let x = 0; x < a.w; x += w) {
      this.look({ x: a.x + x, y: a.y + y }); const px = this.read(); for (let j = 0; j < H; j++) image.data.set(px.subarray((H - 1 - j) * W * 4, (H - j) * W * 4), j * W * 4);
      o.putImageData(image, 0, 0); g.drawImage(one, Math.round(x * d) * fit, Math.round(y * d) * fit, W * fit, H * fit);
    }
    this.look(was); return out;
  }
  push(stroke) { // its stamps are already on the page
    this.strokes.push(stroke);
    while (this.strokes.length - this.baked > 50) this.stamps(this.strokes[this.baked++].data, this.base);
  }
  pop() {
    const s = this.strokes.pop();
    if (this.strokes.length < this.baked) this.rebuild(); else this.replay();
    return s;
  }

  /* The page as it looks, as pixels, bottom row first. Drawn off screen: reading the visible
   * canvas can leave an old picture standing on some machines. */
  read() {
    const gl = this.gl, tex = gl.createTexture(), fb = gl.createFramebuffer(), px = new Uint8Array(this.W * this.H * 4);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, this.W, this.H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const dirty = this.dirty; this.draw(fb); this.dirty = dirty;
    gl.readPixels(0, 0, this.W, this.H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.deleteFramebuffer(fb); gl.deleteTexture(tex);
    return px;
  }

  draw(to = null) {
    if (this.lost) return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.viewport(0, 0, this.W, this.H);
    gl.useProgram(this.pageProg.p); gl.bindVertexArray(this.pageVao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.live.tex);
    gl.uniform1i(this.pageProg.u('ink'), 0); gl.uniform1i(this.pageProg.u('grain'), 1);
    gl.uniform2f(this.pageProg.u('page'), this.w, this.h); gl.uniform2f(this.pageProg.u('cam'), this.cam.x, this.cam.y);
    gl.uniform2f(this.pageProg.u('layer'), LEAD.TONE, LEAD.RESIST);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); this.dirty = false;
  }
}

/* ---- profile window ------------------------------------------------------ */
function drawTip(canvas, tilt, pressure, pencil = 0) { // drawn at actual size when the canvas is 250 px wide
  const w = canvas.clientWidth, h = canvas.clientHeight, d = devicePixelRatio || 1;
  if (!w) return;
  if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
  const g = canvas.getContext('2d'), S = w / 250 * (pencil === ERASER ? RUBBER.SIZE : 1), th = Math.min(tilt, LEAD.MAX_TILT), s = Math.sin(th), c = Math.cos(th);
  const k = contact(th, pressure, pencil), size = pencil === ERASER ? RUBBER.SIZE : 1, floor = h * 0.72, ox = w * 0.24, lead = `rgb(${PENCILS[pencil].color})`;
  g.setTransform(d, 0, 0, d, 0, 0);
  g.fillStyle = '#97a1ac'; g.fillRect(0, 0, w, h);
  g.fillStyle = `rgb(${PAPER})`; g.fillRect(0, floor, w, h);
  const at = (r, z) => [ox + S * (r * c + z * s), floor - S * (z * c - r * s - k.sink / size)];
  const trace = pts => { g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...at(...p))); };
  const side = (a, b) => Array.from({ length: 49 }, (_, i) => { const t = a + (b - a) * i / 48; return [radius(t), height(t)]; });
  const R = LEAD.RMAX, top = height(TMAX);
  trace([[-R, top], [R, top], [R + 90, top + 90 * TMAX], [-R - 90, top + 90 * TMAX]]); g.fillStyle = '#cda777'; g.fill(); // wood
  trace(side(-TMAX, TMAX)); g.fillStyle = lead; g.fill();
  trace([[0, 0], [0, top + 300]]); g.strokeStyle = pencil ? 'rgba(20,22,28,.5)' : '#8b8c91'; g.lineWidth = 1.5; g.stroke(); // its angle
  trace(side(k.t1, k.t2)); g.strokeStyle = '#ff4b3e'; g.lineWidth = 3.5; g.lineCap = 'round'; g.stroke(); // touching
  g.beginPath(); g.ellipse(ox + S * k.c / size, (floor + h) / 2 + 1, Math.max(k.a * S / size, 1), Math.max(k.b * S / size, 1), 0, 0, 7); g.fillStyle = lead; g.fill(); // the mark it makes
  return k;
}

root.Pencil = { LEAD, RUBBER, PAPER, PENCILS, ERASER, contact, ink, patch, boxOf, Stroke, Engine, drawTip };
if (typeof module !== 'undefined') module.exports = root.Pencil;
})(typeof window === 'undefined' ? globalThis : window);
