// The long middle of the page, under the surface. Light comes down and fades with depth,
// and the hero's stone keeps skipping: one hop lane per role, driven by scroll.
import { quadVS, simFS, gradFS, deepFS, moteVS, moteFS, stoneVS, stoneFS, dropVS, dropFS } from './shaders.js';
import { open, floatTargets, programs, target, drop, rotation, norm, clamp, governor, noise, cuts } from './gl.js';

const STEP = 1 / 120, SQUASH = 2.7, TILT = .42;

export async function createDeep({ canvas, host, lanes, sink }) {
  const gl = open(canvas); if (!gl) return null;
  const coarse = matchMedia('(pointer: coarse)').matches;
  let packed, P, T, vao, buf, lost = false, visible = false, raf = 0, last = 0, acc = 0, until = 0, simUntil = 0, time = 12;
  let vw = 1, vh = 1, scale = 1, top = 0, long = 1, N = [0, 0], cell = [1, 1], colors = [];
  let emitters = [], pokes = [], drops = [], runs = [], fall = null, settled = false;
  const gov = governor(() => measure());

  async function init() {
    packed = !floatTargets(gl); vao = gl.createVertexArray(); buf = gl.createBuffer(); T = null; noise(gl);
    P = await programs(gl, {
      deep: [quadVS, deepFS(packed)], sim: [quadVS, simFS(packed, true)], grad: [quadVS, gradFS(packed, true)],
      mote: [moteVS, moteFS], stone: [stoneVS, stoneFS], drop: [dropVS, dropFS],
    });
    return !!P;
  }

  // Everything is measured once per layout, in px from the top of the host.
  function measure() {
    if (lost) return;
    const c = canvas.getBoundingClientRect(), h = host.getBoundingClientRect(); if (!c.width) return;
    vw = c.width; vh = c.height; long = h.height;
    scale = Math.min(devicePixelRatio || 1, coarse ? 1.5 : 1.5) * gov.scale;
    canvas.width = Math.round(vw * scale); canvas.height = Math.round(vh * scale); scale = canvas.width / vw;
    const nx = vw < 700 ? 176 : 448; cell = [vw / nx, vw / nx / SQUASH];
    const n = [nx, Math.min(1500, Math.ceil(vh * 1.4 / cell[1]))];
    if (!T || n[0] !== N[0] || n[1] !== N[1]) {
      if (T) drop(gl, T.a, T.b, T.g); N = n;
      const f = packed ? gl.RGBA8 : gl.RGBA16F, o = { packed, wrap: true };
      T = { a: target(gl, ...N, f, o), b: target(gl, ...N, f, o), g: target(gl, ...N, f, o) };
    }
    const cs = getComputedStyle(host);
    colors = ['--w1', '--w2', '--w3', '--w4'].flatMap((k) => cs.getPropertyValue(k).trim().match(/\w\w/g).map((v) => parseInt(v, 16) / 255));
    const small = vw < 700;
    runs = lanes.map((el, i) => {
      const r = el.getBoundingClientRect(), old = runs[i];
      let hits = (small && el.dataset.small || el.dataset.hits).split(' ').map(Number);
      if (el.dataset.after) { // the first touch lands just past the section heading
        const t = document.querySelector(el.dataset.after), q = document.createRange(); q.selectNodeContents(t);
        hits = [clamp((q.getBoundingClientRect().right + (small ? 46 : 120)) / vw, .3, .84)];
      }
      return { top: r.top - h.top, h: r.height, floor: r.bottom - h.top - r.height * .16, hits, sinks: 'sinks' in el.dataset, r: (small ? 17 : 27) * (1 - i * .07), p: old ? old.p : -1, seed: 3.1, spin: i };
    });
    const s = sink.getBoundingClientRect();
    // It sinks only through open water: beside the degree on a phone, above the grade elsewhere.
    const open = Math.min(...[...document.querySelectorAll(small ? '.degree p' : '.g1 dd')].map((e) => e.getBoundingClientRect().top)) - s.top - (small ? 34 : 62);
    fall = { top: s.top - h.top, h: Math.max(60, open), x: s.left + s.width / 2, w: s.width, p: fall ? fall.p : 0, r: small ? 20 : 34 };
    settled = false;
  }

  // Where the stone is along a lane: x in px, height above the water, or null once it has sunk.
  function along(run, p) {
    const { hits, h } = run, x0 = -.10, x1 = 1.10, end = hits[hits.length - 1], stop = run.sinks ? end + .05 : x1, x = x0 + (stop - x0) * p, up = h * .80;
    if (x <= hits[0]) { const u = (hits[0] - x) / (hits[0] - x0); return [x, up * .9 * (1 - (1 - u) ** 2), 0]; }
    for (let i = 0; i < hits.length; i++) {
      const a = hits[i], last = i === hits.length - 1;
      if (last && run.sinks) return [x, 0, clamp((x - a) / .05, 0, 1)];
      const b = last ? Math.max(x1, a + .62) : hits[i + 1];
      if (x <= b) { const u = (x - a) / (b - a); return [x, up * Math.min(1, (b - a) / .62) * 4 * u * (1 - u), 0]; }
    }
    return [x, 0, 1];
  }
  const emit = (x, y, power, dur = .5, freq = 5) => { emitters.push({ x, y, power, dur, freq, t: 0 }); simUntil = time + 6; };
  function splash(x, y, k) {
    for (let i = 0; i < 6 + k * 9; i++) { const a = Math.random() * 6.283; drops.push({ x, y, z: 1, vx: Math.cos(a) * 95 * k, vz: 120 + Math.random() * 210 * k, y0: Math.sin(a) * 26 * k, s: 1.1 + Math.random() * 2.1 }); }
  }

  function step(dt) {
    time += dt; const src = [];
    for (const e of emitters) {
      e.t += dt; const k = 1 - e.t / e.dur; if (k <= 0) { e.dead = true; continue; }
      src.push([e.x / cell[0], (e.y / cell[1]) % N[1], 3.6, -e.power * k * k * Math.cos(e.t * e.freq * 6.283)]);
    }
    emitters = emitters.filter((e) => !e.dead);
    while (pokes.length && src.length < 16) { const p = pokes.shift(); src.push([p[0] / cell[0], (p[1] / cell[1]) % N[1], 2.8, p[2]]); }
    if (time < simUntil) {
      const S = P.sim; gl.useProgram(S.p); gl.bindFramebuffer(gl.FRAMEBUFFER, T.b.fb); gl.viewport(0, 0, ...N); gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.a.tex); gl.uniform1i(S.u.uS, 0); gl.uniform2i(S.u.uN, ...N);
      gl.uniform1i(S.u.uCount, src.length); if (src.length) gl.uniform4fv(S.u.uDrop, new Float32Array(src.flat()));
      gl.drawArrays(gl.TRIANGLES, 0, 3); [T.a, T.b] = [T.b, T.a];
    }
    for (const d of drops) { d.vz -= 620 * dt; d.x += d.vx * dt; d.z += d.vz * dt; if (d.z < 0) d.dead = true; }
    drops = drops.filter((d) => !d.dead);
  }

  function travel(dt) {
    let busy = false; const k = 1 - Math.exp(-dt * 7.5);
    for (const run of runs) {
      const y = run.floor - top, want = clamp((vh * .93 - y) / (vh * .86), 0, 1), first = run.p < 0;
      const was = first ? want : run.p; run.p = Math.abs(want - was) > .75 ? want : was + (want - was) * k;
      if (Math.abs(want - run.p) > .0008) busy = true;
      run.spin += (run.p - was) * 26 + dt * .25;
      if (first || y < -80 || y > vh + 80) continue;
      const a = along(run, was)[0], b = along(run, run.p)[0];
      run.hits.forEach((h, i) => { if ((a < h) !== (b < h)) { const f = (1 - i * .16) * (run.h > 90 ? 1 : .72); emit(h * vw, run.floor, .075 * f, .55, 4.4); splash(h * vw, run.floor, f * .8); } });
    }
    const want = clamp((vh * .80 - (fall.top - top)) / (fall.h + vh * .22), 0, 1);
    if (Math.abs(want - fall.p) > .0008) busy = true;
    fall.p += (want - fall.p) * (1 - Math.exp(-dt * 3.2));
    return busy;
  }

  function stone(x, y, r, spin, tilt, sub, alpha, seed) {
    if (y < -r * 2 || y > vh + r * 2 || alpha < .01) return;
    const S = P.stone, R = rotation(spin, tilt, Math.sin(TILT)), up = [0, Math.cos(TILT), -Math.sin(TILT)], h = r * 1.3;
    gl.useProgram(S.p); gl.uniform4f(S.u.uBox, x / vw * 2 - 1, 1 - y / vh * 2, h / vw * 2, h / vh * 2);
    gl.uniformMatrix3fv(S.u.uRot, false, R); gl.uniform1i(S.u.uNoise, 2); gl.uniform4fv(S.u.uCut, cuts(seed)); gl.uniform4i(S.u.uLoop, 36, 7, 9, 4);
    gl.uniform3f(S.u.uUp, ...[0, 1, 2].map((i) => R[i] * up[0] + R[i + 3] * up[1] + R[i + 6] * up[2]));
    gl.uniform4f(S.u.uLook, sub, alpha, seed, .5); gl.uniform4f(S.u.uMat, .5, .34, -9, 0);
    gl.uniform3fv(S.u.uKey, norm([.5, .75, -.42])); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function draw() {
    gl.bindVertexArray(vao); gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(P.grad.p); gl.bindFramebuffer(gl.FRAMEBUFFER, T.g.fb); gl.viewport(0, 0, ...N);
    gl.bindTexture(gl.TEXTURE_2D, T.a.tex); gl.uniform1i(P.grad.u.uS, 0); gl.uniform2i(P.grad.u.uN, ...N); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
    const all = (S) => { if (S.u.uNoise) gl.uniform1i(S.u.uNoise, 2); gl.uniform2f(S.u.uView, vw, vh); gl.uniform1f(S.u.uScale, scale); gl.uniform1f(S.u.uTop, top); gl.uniform1f(S.u.uLong, long); gl.uniform1f(S.u.uTime, time); };
    const list = [], shade = [];
    for (const run of runs) {
      const y = run.floor - top; if (y < -200 || y > vh + 200) continue;
      const [x, h, sub] = along(run, run.p); if (sub >= 1) continue;
      list.push([x * vw, y - h - run.r * .25 + sub * run.r * .9, run.r, run.spin, .16 + .12 * Math.sin(run.spin * .5), sub * .8, 1 - sub * sub, run.seed]);
      if (!sub) shade.push([x * vw, y + run.r * .2, run.r * (1.25 + h / 60), .55 * Math.exp(-h / 85)]);
    }
    const S = P.deep; gl.useProgram(S.p); gl.bindTexture(gl.TEXTURE_2D, T.g.tex); gl.uniform1i(S.u.uG, 0); all(S);
    gl.uniform2f(S.u.uCell, ...cell); gl.uniform2f(S.u.uGrid, ...N); gl.uniform3fv(S.u.uC, colors);
    while (shade.length < 3) shade.push([0, 0, 1, 0]); gl.uniform4fv(S.u.uShade, new Float32Array(shade.slice(0, 3).flat()));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(P.mote.p); all(P.mote); gl.drawArrays(gl.POINTS, 0, vw < 700 ? 60 : 150);
    // the thrown stone, sinking past the degree
    const f = fall, a = Math.min(1, f.p * 8) * Math.min(1, (1 - f.p) * 7);
    stone(f.x + Math.sin(f.p * 11) * Math.min(26, f.w * .22), f.top + f.p * f.h - top, f.r, f.p * 9 + 1, .3 + Math.sin(f.p * 17 + 1.3) * .75, .52, a, 3.1);
    list.forEach((s) => stone(...s));
    if (drops.length) {
      const d = new Float32Array(drops.flatMap((k) => [k.x / vw * 2 - 1, 1 - (k.y + k.y0 - k.z - top) / vh * 2, k.s * 2 * scale, .8]));
      gl.useProgram(P.drop.p); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STREAM_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.POINTS, 0, drops.length); gl.disableVertexAttribArray(0);
    }
  }

  function frame(now) {
    raf = 0; if (lost || !visible) return;
    const raw = last ? (now - last) / 1000 : 1 / 60; last = now;
    top = -host.getBoundingClientRect().top; // the sticky canvas starts at the top of the viewport
    const real = Math.min(raw, .05), dt = real * clamp((until - now) / 1500 + .03, 0, 1);
    gov.feed(raw);
    if (travel(real)) until = Math.max(until, now + 1200);
    acc = Math.min(acc + dt, .05); gl.bindVertexArray(vao);
    while (acc >= STEP) { step(STEP); acc -= STEP; }
    draw();
    if (now < until) raf = requestAnimationFrame(frame); else last = 0;
  }
  function wake(sec = 3.5) {
    if (!visible || lost) return; until = Math.max(until, performance.now() + sec * 1000);
    if (!raf) { last = 0; gov.reset(); raf = requestAnimationFrame(frame); }
  }

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; cancelAnimationFrame(raf); raf = 0; canvas.classList.remove('on'); });
  canvas.addEventListener('webglcontextrestored', async () => { if (!await init()) return; lost = false; measure(); canvas.classList.add('on'); wake(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(2); else if (raf) { cancelAnimationFrame(raf); raf = 0; } });
  if (!await init()) return null;
  return {
    measure() { measure(); wake(2); },
    show(on) { visible = on; if (on) wake(); else { until = 0; if (raf) { cancelAnimationFrame(raf); raf = 0; } } },
    wake,
    ring(x, y, power, dur, freq) { emit(x, y - host.getBoundingClientRect().top, power, dur, freq); wake(); },
    trail(x, y, power) { if (pokes.length < 24) pokes.push([x, y + top, -power]); simUntil = time + 4; wake(4); },
    get scale() { return gov.scale; }, get running() { return !!raf; },
  };
}
