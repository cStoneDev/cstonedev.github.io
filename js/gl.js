// Small WebGL2 helpers shared by the two scenes.
export function open(canvas) {
  return canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false });
}
export const wants8bit = new URLSearchParams(location.search).get('sim') === '8bit';
export function floatTargets(gl) {
  return !wants8bit && !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
}
// Compile everything first, then wait for the driver without blocking the page.
export async function programs(gl, sources) {
  const par = gl.getExtension('KHR_parallel_shader_compile'), out = {};
  for (const [name, [vs, fs]] of Object.entries(sources)) {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); gl.attachShader(p, sh);
    }
    gl.linkProgram(p); out[name] = { p, u: {} };
    await rest();
  }
  for (const o of Object.values(out)) {
    while (par && !gl.isContextLost() && !gl.getProgramParameter(o.p, par.COMPLETION_STATUS_KHR)) await rest(16);
    if (gl.isContextLost()) return null;
    if (!gl.getProgramParameter(o.p, gl.LINK_STATUS)) throw new Error('water shader: ' + gl.getAttachedShaders(o.p).map((s) => gl.getShaderInfoLog(s)).join('\n') + gl.getProgramInfoLog(o.p));
    for (let i = gl.getProgramParameter(o.p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
      const k = gl.getActiveUniform(o.p, i).name.replace('[0]', ''); o.u[k] = gl.getUniformLocation(o.p, k);
    }
    await rest();
  }
  return out;
}
export const rest = (ms = 0) => new Promise((k) => setTimeout(k, ms));

export function target(gl, w, h, fmt, { packed = false, wrap = false, nearest = false } = {}) {
  const tex = gl.createTexture(), fb = gl.createFramebuffer(), f = nearest ? gl.NEAREST : gl.LINEAR;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, f], [gl.TEXTURE_MAG_FILTER, f], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.clearColor(...(packed ? [128 / 255, 0, 128 / 255, 0] : [0, 0, 0, 0])); // zero height in the packed codec
  gl.clear(gl.COLOR_BUFFER_BIT);
  return { tex, fb, ok };
}
export function drop(gl, ...targets) { for (const t of targets) if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); } }

// Stone space from view space: spin around the short axis, then tilt with the camera.
export function rotation(spin, tilt, sinPitch) {
  const cs = Math.cos(spin), ss = Math.sin(spin), a = Math.asin(sinPitch) + tilt, ca = Math.cos(a), sa = Math.sin(a);
  const sp = ([x, y, z]) => [cs * x + ss * z, y, -ss * x + cs * z];
  return new Float32Array([...sp([1, 0, 0]), ...sp([0, ca, sa]), ...sp([0, -sa, ca])]);
}
export const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Watches frame times and lowers the internal resolution when they run long.
export function governor(apply) {
  let slow = 1 / 60, n = 0;
  return {
    scale: 1,
    reset() { slow = 1 / 60; n = 0; },
    feed(dt) {
      if (dt > .2) return;
      slow = slow * .93 + dt * .07;
      if (++n > 40 && slow > 1 / 44 && this.scale > .5) { this.scale = Math.max(.5, this.scale * .8); this.reset(); apply(this.scale); }
    },
  };
}

// Random values the rock shaders read instead of hashing: far quicker to compile and to run.
export function noise(gl) {
  const n = 32, d = new Uint8Array(n * n * n); let s = 1234567;
  for (let i = 0; i < d.length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; d[i] = s >>> 24; }
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, n, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, d);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
  gl.activeTexture(gl.TEXTURE0);
  return t; // stays bound to unit 2
}
const planes = new Map();
// Seven worn fracture planes per stone, from its seed.
export function cuts(seed) {
  if (!planes.has(seed)) {
    const o = [];
    for (let i = 0; i < 7; i++) { const f = i + seed * 3.7, v = norm([Math.sin(f * 2.4), Math.cos(f * 1.7 + 1), Math.sin(f * 3.1 + 2) + .001]), k = f * .618; o.push(...v, .70 + .17 * (k - Math.floor(k))); }
    planes.set(seed, new Float32Array(o));
  }
  return planes.get(seed);
}
