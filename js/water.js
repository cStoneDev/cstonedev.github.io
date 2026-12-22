// The living water: ripple simulation, shading, stones and the throw.
import { quadVS, simFS, gradFS, surfaceFS, bedBakeFS, bedShadeFS, bedFS, stoneVS, stoneFS, dropVS, dropFS } from './shaders.js';
import { open, floatTargets, programs, target, drop, rotation, norm, clamp, governor, noise, cuts } from './gl.js';

const STEP = 1 / 120, G = 4.4, STONE = 0.074;
const rnd = (a, b) => a + Math.random() * (b - a);


export async function createWater({ canvas, still, onSettled, onLost, onRestored }) {
  const gl = open(canvas);
  if (!gl) return null;

  const coarse = matchMedia('(pointer: coarse)').matches;
  const dprCap = coarse ? 1.5 : 2;
  let packed, P, T, vao, dropBuf, nameTex, bed = null, kept = null;
  let scene = null, cam, dom, N, W = 1, H = 1;
  const gov = governor(() => resize());
  let time = 40, amp = 0, raf = 0, last = 0, acc = 0, activeUntil = 0, simUntil = 0, visible = true, lost = false;
  let stones = [], emitters = [], pokes = [], drops = [], held = null, idle = null, resting = [], puff = [0, 0, 99], shade = null;
  let name = null, ready = null, lit = 0, litTo = 0, showStone = still, busy = false;

  // ---------- GL plumbing
  async function init() {
    packed = !floatTargets(gl);
    vao = gl.createVertexArray(); dropBuf = gl.createBuffer();
    T = null; nameTex = null; bed = null; kept = null;
    gl.disable(gl.DEPTH_TEST); noise(gl);
    // The first frame needs one program. The rest follows while the lake is already moving.
    P = await programs(gl, { surface: [quadVS, surfaceFS(packed)] });
    if (!P) return false;
    const own = P;
    ready = programs(gl, { grad: [quadVS, gradFS(packed)], sim: [quadVS, simFS(packed)], drop: [dropVS, dropFS] })
      .then((p) => p && Object.assign(own, p) && programs(gl, { stone: [stoneVS, stoneFS] }))
      .then((p) => !!p && !!Object.assign(own, p));
    if (still) await ready;
    return true;
  }
  // The bed is only needed at the end of the page, so its programs come later.
  let bedReady = null;
  const prepareBed = () => bedReady ||= ready.then(() => programs(gl, { bake: [quadVS, bedBakeFS(packed)], shade: [quadVS, bedShadeFS(packed)], bed: [quadVS, bedFS(packed)] }).then((p) => p && Object.assign(P, p)));
  function buildTargets() {
    if (T) drop(gl, T.a, T.b, T.g);
    const fmt = packed ? gl.RGBA8 : gl.RGBA16F;
    T = { a: target(gl, N[0], N[1], fmt, { packed }), b: target(gl, N[0], N[1], fmt, { packed }), g: target(gl, N[0], N[1], fmt, { packed }) };
  }

  // ---------- camera
  function setCamera() {
    const asp = W / H, bed = scene.kind === 'bed', tall = asp < 0.8;
    const t = bed ? (tall ? 0.52 : 0.44) : (tall ? 0.50 : 0.42);
    const horizon = 1 - 2 * (tall ? 0.15 : 0.155);
    const pitch = bed ? (tall ? 0.70 : 0.62) : Math.atan(horizon * t);
    cam = { t, asp, s: Math.sin(pitch), c: Math.cos(pitch) };
    const near = 1 / Math.tan(pitch + Math.atan(t));
    const far = bed ? 4.6 : (tall ? 6.2 : 7);
    const half = clamp((far * 0.62) * asp * t * 1.08, 1.0, 3.4);
    const next = [half, near - 0.12, far];
    const cols = tall ? 384 : (coarse ? 640 : 1024);
    const rows = Math.min(1100, Math.round(cols * (next[2] - next[1]) / (2 * half)));
    const changed = !N || N[0] !== cols || N[1] !== rows;
    dom = next; N = [cols, rows];
    if (changed || !T) buildTargets();
  }
  const ray = (x, y) => [x * cam.asp * cam.t, -cam.s + y * cam.t * cam.c, cam.c + y * cam.t * cam.s];
  const project = (p) => {
    const y = p[1] - 1, d = -cam.s * y + cam.c * p[2];
    return [p[0] / (cam.asp * cam.t) / d, (cam.c * y + cam.s * p[2]) / cam.t / d, d];
  };
  // point on the plane y = h under a css pixel of the canvas
  function pick(px, py, h = 0) {
    const r = canvas.getBoundingClientRect();
    const d = ray((px - r.left) / r.width * 2 - 1, 1 - (py - r.top) / r.height * 2);
    const s = (h - 1) / Math.min(d[1], -0.03);
    return [d[0] * s, h, d[2] * s];
  }
  const cell = (x, z) => [(x / dom[0] * 0.5 + 0.5) * N[0], (z - dom[1]) / (dom[2] - dom[1]) * N[1]];

  // ---------- the name, rasterised exactly where the DOM draws it
  function rasterName() {
    if (!scene || !scene.name) { name = null; return; }
    const h1 = scene.name, cr = canvas.getBoundingClientRect(), b = h1.getBoundingClientRect();
    const pad = Math.max(24, b.height * 0.12), k = Math.min(devicePixelRatio || 1, dprCap);
    const box = { x: b.left - cr.left - pad, y: b.top - cr.top - pad, w: b.width + pad * 2, h: b.height + pad * 2 };
    const c = document.createElement('canvas');
    c.width = Math.min(4096, Math.ceil(box.w * k)); c.height = Math.min(4096, Math.ceil(box.h * k));
    const x = c.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
    x.scale(c.width / box.w, c.height / box.h); x.fillStyle = '#fff'; x.textBaseline = 'alphabetic';
    const walk = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let n; (n = walk.nextNode());) {
      const cs = getComputedStyle(n.parentElement);
      x.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const asc = x.measureText('M').fontBoundingBoxAscent;
      for (let i = 0; i < n.length; i++) {
        if (!n.data[i].trim()) continue;
        range.setStart(n, i); range.setEnd(n, i + 1);
        const r = range.getBoundingClientRect();
        x.fillText(n.data[i], r.left - cr.left - box.x, r.top - cr.top - box.y + asc);
      }
    }
    if (!nameTex) nameTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, nameTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [a, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, v);
    const X = (v) => v / cr.width * 2 - 1, Y = (v) => 1 - v / cr.height * 2;
    name = [X(box.x), Y(box.y + box.h), X(box.x + box.w), Y(box.y)];
  }

  // ---------- layout
  function resize(force) {
    if (!scene || lost) return;
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const k = Math.min(devicePixelRatio || 1, dprCap) * gov.scale;
    const w = Math.round(r.width * k), h = Math.round(r.height * k);
    if (!force && w === W && h === H) return;
    W = canvas.width = w; H = canvas.height = h;
    setCamera(); rasterName(); placeIdle(); placeResting();
    if (scene.kind === 'bed') bakeBed();
    if (still) composeStill(); else wake(3);
  }
  function placeIdle() {
    if (!scene.anchor) { idle = null; return; }
    const b = scene.anchor.getBoundingClientRect(), y = 0.10;
    const p = pick(b.left + b.width / 2, b.top + b.height / 2, y), d = project(p)[2];
    // keep the waiting stone the size of its button on every screen
    const r = b.width * 0.40 / canvas.getBoundingClientRect().height * 2 * d * cam.t;
    idle = { p, r, spin: idle ? idle.spin : 0.6, lift: idle ? idle.lift : 0, liftTo: 0, show: idle ? idle.show : +showStone, showTo: 1, seed: idle ? idle.seed : 3.1 };
  }
  // The boulder and the closing note are laid out by the page; the stones gather around them.
  const AROUND = [[-1.62, .42], [1.50, .62], [-1.18, -.62], [1.62, -.28], [-1.95, 1.18], [1.95, 1.30], [.98, -.98], [-2.35, .02], [-2.62, .86], [2.12, .30], [-.55, -1.06]];
  function placeResting() {
    if (!scene || scene.kind !== 'bed') return;
    const c = canvas.getBoundingClientRect(), b = scene.spot.getBoundingClientRect(), R = b.width / 2;
    const at = (px, py, rad, seed, spin, sit) => {
      const p = pick(px, py, 0), d = project(p)[2], size = rad / c.height * 2 * d * cam.t; p[1] = size * sit;
      return { p, r: size, seed, spin, tilt: 0.05 + .1 * Math.sin(seed * 5), sit };
    };
    const cx = b.left + R, cy = b.top + b.height * .60;
    const boulder = at(cx, cy, R * .98, 5.2, 2.5, .40); boulder.boulder = true;
    const free = AROUND.filter(([x]) => cx + x * R > c.left + R * .16 && cx + x * R < c.right - R * .16);
    const small = (i) => { const [x, y] = free[i % free.length], k = Math.floor(i / free.length); return at(cx + (x + k * .22) * R, cy + (y + k * .16) * R, R * (.21 + .06 * Math.sin(i * 7.3)), 1.3 + i * 1.7, i * 1.9, .30); };
    resting = [boulder]; for (let i = 0; i < Math.min(scene.count, free.length); i++) resting.push(small(i));
    resting.next = () => small(resting.length - 1);
    const n = scene.note.getBoundingClientRect();
    resting.text = 1 - (scene.text.getBoundingClientRect().bottom - c.top) / c.height * 2;
    resting.note = [(n.left + n.width / 2 - c.left) / c.width * 2 - 1, 1 - (n.top + n.height / 2 - c.top) / c.height * 2, n.width / c.width * 1.0, n.height / c.height * 1.0];
  }

  // Draw the bed once at full detail, then add the stones that lie on it.
  function bakeBed() {
    drop(gl, bed, kept); const o = { nearest: true };
    bed = target(gl, W, H, gl.RGBA8, o); kept = target(gl, W, H, gl.RGBA8, o);
    gl.bindVertexArray(vao); gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, bed.fb); gl.viewport(0, 0, W, H);
    const S = P.bake; gl.useProgram(S.p); view(S); gl.uniform1i(S.u.uTaps, coarse ? 2 : 4); gl.uniform1i(S.u.uNine, 9); gl.uniform1i(S.u.uNoise, 2); gl.drawArrays(gl.TRIANGLES, 0, 3);
    settle();
  }
  function settle() {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, bed.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, kept.fb);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, kept.fb); gl.viewport(0, 0, W, H); gl.bindVertexArray(vao); gl.enable(gl.BLEND);
    const S = P.shade; gl.useProgram(S.p); view(S); gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    const list = resting.slice(0, 14).map((s) => [s.p[0], 0, s.p[2], s.r]);
    gl.uniform1i(S.u.uStones, list.length); gl.uniform4fv(S.u.uStone, new Float32Array(list.flat())); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const s of [...resting].sort((a, b) => b.p[2] - a.p[2])) {
      gl.colorMask(true, true, true, false); drawStone(s.p, s.r, s.spin, s.tilt, 0, 1, s.seed, s);
      gl.colorMask(false, false, false, true); gl.disable(gl.BLEND); drawStone(s.p, s.r, s.spin, s.tilt, 0, 1, s.seed, s, true); gl.enable(gl.BLEND);
    }
    gl.colorMask(true, true, true, true);
  }

  // ---------- disturbance
  function emit(x, z, power, dur = 0.42, freq = 7) { emitters.push({ x, z, power, dur, freq, t: 0 }); simUntil = time + 9; }
  function poke(x, z, power, size = 5) { if (pokes.length < 40) pokes.push([x, z, power, size]); simUntil = time + 6; }
  function splash(x, z, power) {
    const n = Math.round(7 + power * 20);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = rnd(.12, .62) * power;
      drops.push({ p: [x + Math.cos(a) * .03, 0.01, z + Math.sin(a) * .03], v: [Math.cos(a) * s, rnd(.5, 1.6) * Math.sqrt(power), Math.sin(a) * s + .28 * power], s: rnd(.0035, .0105) });
    }
  }

  // ---------- the throw
  // aim: { power 0..1, angle in radians from straight ahead, from: [x,y,z] }
  function launch({ power = 0.6, angle = 0, from, own = true } = {}) {
    if (scene.kind === 'bed') return launchBed(power, own);
    const p = from ? [...from] : (idle ? [...idle.p] : [0, .16, dom[1] + .5]);
    p[1] = clamp(p[1], .10, .3); p[2] = Math.max(p[2], dom[1] + .1);
    const q = clamp(1 - Math.abs(angle) * .55 - Math.max(0, power - .86) * .9 + rnd(-.18, .12), .1, 1);
    // energy decides how many skips; the speed is then fitted so the last one still lands on the lake
    const loss = .655 + .16 * q, total = clamp(1 + Math.floor(Math.log(1.2 + 3.4 * power) / -Math.log(loss)), 1, 14);
    const hop = (k) => Math.max(.24, (.60 + .48 * power) * Math.pow(.865, k)); // upward speed after touch k
    let sum = .24; for (let k = 0; k < total - 1; k++) sum += 2 * hop(k) / G * Math.pow(.88, k + 1);
    const v = Math.min(4.6, (dom[2] * .92 - p[2]) * (.60 + .36 * power) / sum);
    stones.push({
      p, v: [Math.sin(angle) * v, .16 + power * .22, Math.cos(angle) * v], total, hop,
      r: idle ? idle.r : STONE, small: STONE, n: 0, spin: idle ? idle.spin : 0, rate: 9 + power * 13, tilt: .26, seed: idle ? idle.seed : 3.1, sub: 0, age: 0, own,
    });
    if (idle) { idle.show = 0; idle.showTo = 0; idle.wait = .55; idle.lift = 0; idle.seed = rnd(0, 20); }
    wake(15);
  }
  function stepStone(s, dt) {
    s.age += dt; s.spin += s.rate * dt;
    s.r += (s.small - s.r) * Math.min(1, dt * 5);
    if (s.sinking) {
      s.sub = Math.min(1, s.sub + dt * 1.5); s.p[1] -= dt * .20; s.p[0] += s.v[0] * dt; s.p[2] += s.v[2] * dt;
      s.v[0] *= 1 - 3.4 * dt; s.v[2] *= 1 - 3.4 * dt; s.rate *= 1 - 2.2 * dt; s.tilt += dt * .7;
      if (s.sub >= 1) { s.done = true; if (s.own !== undefined) onSettled({ skips: s.n, own: s.own }); }
      return;
    }
    s.v[1] -= G * dt;
    for (let i = 0; i < 3; i++) s.p[i] += s.v[i] * dt;
    if (s.p[1] <= s.small * .28 && s.v[1] < 0) {
      const vh = Math.hypot(s.v[0], s.v[2]), hit = Math.min(1, .42 + -s.v[1] * .5);
      s.n++;
      if (s.n < s.total) { s.p[1] = s.small * .28;
        s.v[0] *= .88; s.v[2] *= .88; s.v[1] = s.hop(s.n - 1);
        s.rate *= .93; s.tilt = .18 + Math.random() * .16;
        emit(s.p[0], s.p[2], .078 * hit * (.6 + .4 * vh / 3.5)); splash(s.p[0], s.p[2], hit * .8);
      } else {
        s.sinking = true; s.v[1] = 0; s.v[0] *= .5; s.v[2] *= .5;
        emit(s.p[0], s.p[2], .095, .6, 5); splash(s.p[0], s.p[2], .95);
      }
    }
  }
  // From below you only see the shadow, the rings of light, and then the stone.
  function launchBed(power, own) {
    const n = clamp(Math.round(2 + power * 5 + rnd(-1, 1)), 2, 7), r = canvas.getBoundingClientRect();
    const spot = resting.next(); spot.seed = rnd(0, 20); spot.spin = rnd(0, 6);
    const from = pick(r.left + r.width * .06, r.top + r.height * .97), hits = [];
    for (let k = 0; k < n; k++) { const u = 1 - Math.pow(.62, k + 1); hits.push([from[0] + (spot.p[0] - from[0]) * u / (1 - Math.pow(.62, n)), from[2] + (spot.p[2] - from[2]) * u / (1 - Math.pow(.62, n)), .12 + .34 * k * Math.pow(.95, k)]); }
    shade = { hits, t: 0, k: 0, spot, own, n };
    wake(14);
  }
  function stepBed(dt) {
    puff[2] += dt;
    if (shade) {
      shade.t += dt;
      while (shade.k < shade.hits.length && shade.t > shade.hits[shade.k][2]) {
        const h = shade.hits[shade.k++]; emit(h[0], h[1], shade.k === shade.hits.length ? .05 : .034);
        if (shade.k === shade.hits.length) {
          stones.push({ falling: true, spot: shade.spot, p: [...shade.spot.p], y0: 1.15, r: shade.spot.r, seed: shade.spot.seed, spin: shade.spot.spin - 4, tilt: .6, age: 0, sub: 0, own: shade.own, n: shade.n });
          shade = null; break;
        }
      }
    }
    for (const s of stones) {
      if (!s.falling) continue;
      s.age += dt; const T0 = 1.5, u = Math.min(1, s.age / T0), e = 1 - u * (.35 + .65 * u), sway = Math.sin(s.age * 5.2) * e;
      s.p[0] = s.spot.p[0] + sway * .13; s.p[1] = s.spot.p[1] + s.y0 * e; s.p[2] = s.spot.p[2] + e * .12;
      s.tilt = .12 + sway * .55; s.spin = s.spot.spin - 3.2 * e;
      if (u >= 1) { s.done = true; resting.push(s.spot); settle(); puff = [s.spot.p[0], s.spot.p[2], 0]; onSettled({ skips: s.n, own: s.own, bed: true }); }
    }
  }

  // ---------- simulation
  function simulate(dt) {
    time += dt;
    const src = [];
    for (const e of emitters) {
      e.t += dt; const k = 1 - e.t / e.dur; if (k <= 0) { e.dead = true; continue; }
      const c = cell(e.x, e.z); src.push([c[0], c[1], (.030 / (2 * dom[0])) * N[0], -e.power * k * k * Math.cos(e.t * e.freq * 6.283) * .42]);
    }
    emitters = emitters.filter((e) => !e.dead);
    while (pokes.length && src.length < 16) { const p = pokes.shift(), c = cell(p[0], p[1]); src.push([c[0], c[1], p[3], p[2]]); }
    if (time < simUntil && P.sim) {
      const S = P.sim; gl.useProgram(S.p); gl.bindFramebuffer(gl.FRAMEBUFFER, T.b.fb); gl.viewport(0, 0, N[0], N[1]); gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.a.tex); gl.uniform1i(S.u.uS, 0); gl.uniform2i(S.u.uN, N[0], N[1]);
      gl.uniform1i(S.u.uCount, Math.min(16, src.length)); if (src.length) gl.uniform4fv(S.u.uDrop, new Float32Array(src.slice(0, 16).flat()));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      [T.a, T.b] = [T.b, T.a];
    }
    for (const s of stones) if (!s.falling) stepStone(s, dt);
    if (scene.kind === 'bed') stepBed(dt);
    stones = stones.filter((s) => !s.done);
    for (const d of drops) {
      d.v[1] -= G * 1.25 * dt; for (let i = 0; i < 3; i++) d.p[i] += d.v[i] * dt;
      if (d.p[1] < 0) { d.dead = true; if (d.s > .006) poke(d.p[0], d.p[2], -.010, 2.6); }
    }
    drops = drops.filter((d) => !d.dead);
  }
  function animate(dt) {
    lit += (litTo - lit) * Math.min(1, dt * 1.7);
    if (!idle || !showStone) return; // until then the page itself shows the stone, in this same pose
    if (idle.wait > 0) { idle.wait -= dt; if (idle.wait <= 0) idle.showTo = 1; }
    idle.show += (idle.showTo - idle.show) * Math.min(1, dt * 8);
    idle.lift += (idle.liftTo - idle.lift) * Math.min(1, dt * 11);
    idle.spin += dt * (.35 + idle.lift * 2.6);
    if (held) for (let i = 0; i < 3; i++) held.p[i] += (held.to[i] - held.p[i]) * Math.min(1, dt * 24);
  }

  // ---------- drawing
  const inView = ([x, y, z]) => [x, y * cam.c + z * cam.s, -y * cam.s + z * cam.c];
  function drawStone(p, r, spin, tilt, sub, alpha, seed, lies = null, mask = false) {
    const c = project(p); if (c[2] < .1 || alpha < .01) return;
    const S = P.stone, h = r * 1.3 / (c[2] * cam.t), bedded = scene.kind === 'bed', R = rotation(spin, tilt, cam.s), up = inView([0, 1, 0]);
    gl.useProgram(S.p); gl.uniform4f(S.u.uBox, c[0], c[1], h / cam.asp, h);
    gl.uniformMatrix3fv(S.u.uRot, false, R); gl.uniform1i(S.u.uNoise, 2); gl.uniform4fv(S.u.uCut, cuts(seed)); gl.uniform4i(S.u.uLoop, lies && lies.boulder ? 64 : 40, 7, 9, 4);
    gl.uniform3f(S.u.uUp, ...[0, 1, 2].map((i) => R[i] * up[0] + R[i + 3] * up[1] + R[i + 6] * up[2]));
    gl.uniform4f(S.u.uLook, sub, alpha, seed, bedded ? 1 : 0);
    gl.uniform4f(S.u.uMat, bedded ? 0 : .8, lies && lies.boulder ? 1 : .34, lies ? -lies.sit : -9, mask ? 1 : 0);
    gl.uniform3fv(S.u.uKey, norm(inView(bedded ? [-.50, .74, .10] : [.62, .62, -.10])));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function view(S) {
    gl.uniform2f(S.u.uRes, W, H); gl.uniform4f(S.u.uCam, cam.t, cam.asp, cam.s, cam.c);
    if (S.u.uDom) gl.uniform3fv(S.u.uDom, dom); if (S.u.uPage) gl.uniform3fv(S.u.uPage, scene.page);
    if (S.u.uNoise) gl.uniform1i(S.u.uNoise, 2); if (S.u.uWeb) gl.uniform1i(S.u.uWeb, 2);
  }
  function draw() {
    const under = scene.kind === 'bed', S = under ? P.bed : P.surface;
    gl.bindVertexArray(vao); gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    if (P.grad) {
      gl.useProgram(P.grad.p); gl.bindFramebuffer(gl.FRAMEBUFFER, T.g.fb); gl.viewport(0, 0, N[0], N[1]); gl.bindTexture(gl.TEXTURE_2D, T.a.tex);
      gl.uniform1i(P.grad.u.uS, 0); gl.uniform2i(P.grad.u.uN, N[0], N[1]); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.useProgram(S.p);
    gl.bindTexture(gl.TEXTURE_2D, T.g.tex); gl.uniform1i(S.u.uG, 0);
    view(S); gl.uniform1f(S.u.uTime, time); gl.uniform1f(S.u.uAmp, amp);
    const sh = [];
    if (idle && !held && showStone && idle.show > .02) sh.push([idle.p[0], idle.p[1] + idle.lift * .05, idle.p[2], idle.r * Math.max(.01, idle.show)]);
    if (held) sh.push([...held.p, idle.r]);
    for (const s of stones) if (!s.sinking) sh.push([...s.p, s.r]);
    if (shade) { const k = shade.k, a = shade.hits[Math.max(0, k - 1)], b = shade.hits[Math.min(k, shade.hits.length - 1)], u = clamp((shade.t - a[2]) / Math.max(.01, b[2] - a[2]), 0, 1); sh.push([a[0] + (b[0] - a[0]) * u, .25, a[1] + (b[1] - a[1]) * u, .07]); }
    gl.uniform1i(S.u.uStones, Math.min(14, sh.length)); if (sh.length) gl.uniform4fv(S.u.uStone, new Float32Array(sh.slice(0, 14).flat()));
    if (under) { gl.uniform3fv(S.u.uPuff, puff); gl.uniform4fv(S.u.uNote, resting.note); gl.uniform1f(S.u.uText, resting.text); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, kept.tex); gl.uniform1i(S.u.uBed, 1); }
    else {
      gl.uniform1f(S.u.uHasName, name ? 1 : 0); gl.uniform1f(S.u.uLit, lit); gl.uniform2i(S.u.uLoop, 8, 8); gl.uniform1f(S.u.uTop, 128 / canvas.clientHeight); gl.uniform4fv(S.u.uRect, name || [0, 0, 1, 1]);
      gl.uniform3fv(S.u.uSun, norm([.40, .275, 1]));
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, nameTex); gl.uniform1i(S.u.uName, 1);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const list = stones.map((s) => [s.p, s.r, s.spin, s.tilt, s.sub, s.sinking ? 1 - s.sub ** 1.4 : 1, s.seed]);
    if (idle && !held && showStone && idle.show > .01) list.push([[idle.p[0], idle.p[1] + idle.lift * .05 + Math.sin(time * 1.5) * .004 * lit, idle.p[2]], idle.r * (.82 + .18 * idle.show), idle.spin, .10 + idle.lift * .22, 0, idle.show, idle.seed]);
    if (held) list.push([held.p, idle.r, idle.spin, .30, 0, 1, idle.seed]);
    list.sort((a, b) => b[0][2] - a[0][2]).forEach((s) => drawStone(...s));
    if (drops.length) {
      const d = [];
      for (const k of drops) { const c = project(k.p); d.push(c[0], c[1], k.s * 2 / (c[2] * cam.t) * H * .5, .95); }
      gl.useProgram(P.drop.p); gl.bindBuffer(gl.ARRAY_BUFFER, dropBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STREAM_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, drops.length); gl.disableVertexAttribArray(0);
    }
  }

  // ---------- loop: runs only while seen and still moving
  function frame(now) {
    raf = 0; if (lost || !visible || !scene) return;
    const raw = last ? (now - last) / 1000 : 1 / 60, left = (activeUntil - now) / 1000; last = now;
    const dt = Math.min(raw, 1 / 20) * clamp(left / 4 + .02, 0, 1); // the water calms down before it stops
    if (P.stone && !busy) gov.feed(raw); // compiling in the background is not a slow device
    acc = Math.min(acc + dt, .06);
    gl.bindVertexArray(vao);
    while (acc >= STEP) { simulate(STEP); acc -= STEP; }
    animate(dt); draw();
    if (now < activeUntil) raf = requestAnimationFrame(frame); else last = 0;
  }
  function wake(sec = 8) {
    if (still) return;
    activeUntil = Math.max(activeUntil, performance.now() + sec * 1000);
    if (!raf && visible && scene && !lost) { last = 0; gov.reset(); raf = requestAnimationFrame(frame); }
  }

  // Reduced motion: one composed frame, with the rings of a finished throw held still.
  function composeStill(aim) {
    if (!scene || lost) return;
    T && buildTargets(); stones = []; emitters = []; drops = []; pokes = []; puff[2] = 99; amp = lit = 1; time = 40; simUntil = 0;
    gl.bindVertexArray(vao); const keep = onSettled; let result = null;
    onSettled = (r) => { result = r; };
    launch(aim || { power: .62, angle: .16, own: false });
    const limit = aim ? 900 : (scene.kind === 'bed' ? 0 : 175);
    if (scene.kind === 'bed' && !aim) { shade = null; }
    for (let i = 0; i < limit && !(aim && result); i++) simulate(STEP);
    onSettled = keep; if (idle) { idle.show = 1; idle.showTo = 1; idle.wait = 0; }
    draw(); if (aim && result) onSettled(result);
  }

  // ---------- life cycle
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; cancelAnimationFrame(raf); raf = 0; onLost(); });
  canvas.addEventListener('webglcontextrestored', async () => {
    bedReady = null; lost = false; if (!await init()) return; N = null;
    await ready; if (lost) return;
    if (scene && scene.kind === 'bed') await prepareBed();
    resize(true); onRestored(); wake(8);
  });
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; if (visible) wake(4); });

  if (!await init()) return null;

  return {
    prepareBed, get scale() { return gov.scale; },
    get scene() { return scene && scene.kind; },
    get running() { return !!raf; },
    setScene(s) {
      scene = s; stones = []; emitters = []; drops = []; pokes = []; shade = null; held = null; idle = null; puff = [0, 0, 99]; simUntil = 0; activeUntil = 0;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      amp = 1; lit = litTo = 0; showStone = still || s.kind === 'bed'; time = 40; N = null; visible = !document.hidden; resize(true);
      if (!still) { gl.bindVertexArray(vao); draw(); wake(s.kind === 'bed' ? 10 : 14); }
    },
    suspend() { if (raf) { cancelAnimationFrame(raf); raf = 0; } activeUntil = 0; scene = null; },
    refresh() { resize(true); },
    resize: () => resize(false),
    // The name may sink under the surface now that the canvas covers the page.
    stir() { litTo = 1; wake(14); },
    // Takes the waiting stone over from the page, in the same pose.
    takeStone() { if (!P.stone || !scene || showStone) return; showStone = true; if (idle) { idle.show = idle.showTo = 1; idle.wait = 0; } gl.bindVertexArray(vao); draw(); wake(14); },
    busy(b) { busy = b; }, get ready() { return ready; },
    wake,
    throw: (aim) => (still ? composeStill({ own: true, ...aim }) : launch(aim)),
    hover(on) { if (idle) { idle.liftTo = on ? 1 : 0; wake(5); } },
    hold(px, py) { if (!idle) return; const to = pick(px, py, .17); held = { p: [...idle.p], to }; idle.liftTo = 1; idle.show = 1; wake(12); },
    drag(px, py) { if (held) { held.to = pick(px, py, .17); held.to[2] = Math.min(held.to[2], 3); wake(8); } },
    release(aim) { if (!held) return; const from = [...held.p]; held = null; if (idle) idle.liftTo = 0; if (aim) launch({ ...aim, from }); else wake(4); },
    wakeAt(px, py, power) {
      if (!scene) return; const p = pick(px, py, 0);
      if (p[2] < dom[2] && Math.abs(p[0]) < dom[0]) { poke(p[0], p[2], -power, .020 / (2 * dom[0]) * N[0]); wake(8); }
    },
    aimAt(px, py) { const p = pick(px, py, 0), o = idle ? idle.p : [0, 0, dom[1]]; return { angle: clamp(Math.atan2(p[0] - o[0], Math.max(.4, p[2] - o[2])), -.75, .75), reach: clamp((p[2] - o[2]) / 5, 0, 1) }; },
  };
}
