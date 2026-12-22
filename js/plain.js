// The throw without WebGL: same lake, same camera, drawn with a few elements over the poster.
// Also used when the live water is taking too long to start.
const G = 4.4, rnd = (a, b) => a + Math.random() * (b - a);
const add = (host, cls) => {
  const rock = cls === 'skipper' || cls === 'fallen', e = document.createElement(rock ? 'img' : 'i');
  e.className = cls; if (rock) { e.alt = ''; e.src = 'img/stone.webp'; } host.append(e); return e;
};
export const skips = (power) => Math.max(1, Math.min(8, Math.round(1.5 + power * 6 + rnd(-1, 1))));

export function throwOnLake({ hero, spot, still, power = .6, angle = 0 }) {
  const h = hero.getBoundingClientRect(), b = spot.getBoundingClientRect(), W = h.width, H = h.height, tall = W / H < .8;
  const t = tall ? .5 : .42, a = Math.atan((tall ? .7 : .69) * t), s = Math.sin(a), c = Math.cos(a), far = tall ? 5 : 5.8;
  const px = (x, y, z) => { const d = -s * (y - 1) + c * z, k = H / 2 / (t * d); return [W / 2 + x * k, H / 2 - (c * (y - 1) + s * z) * k, k]; };
  const nx = ((b.left + b.width / 2 - h.left) - W / 2) / (H / 2) * t, ny = (1 - (b.top + b.height / 2 - h.top) / H * 2) * t, q = -.9 / (-s + ny * c);
  const p = [nx * q, .1, (c + ny * s) * q], n = skips(power), hop = (k) => Math.max(.24, (.6 + .48 * power) * .865 ** k);
  let sum = .24; for (let k = 0; k < n - 1; k++) sum += 2 * hop(k) / G * .88 ** (k + 1);
  const v = (far - p[2]) * (.6 + .36 * power) / sum, vel = [Math.sin(angle) * v, .16 + power * .22, Math.cos(angle) * v];
  const ring = (x, z, size, ms) => {
    const [X, Y, k] = px(x, 0, z), e = add(hero, 'ripple'), w = size * k * 2;
    Object.assign(e.style, { left: X + 'px', top: Y + 'px', width: w + 'px', height: w * Math.max(.14, 1 / Math.hypot(1, z)) + 'px' });
    e.animate(still ? [{ opacity: 1 }, { opacity: 1, offset: .8 }, { opacity: 0 }] : [{ scale: '.05', opacity: .9 }, { scale: '1', opacity: 0 }], { duration: still ? 4000 : ms, easing: 'cubic-bezier(.2,.6,.4,1)' }).onfinish = () => e.remove();
  };
  if (still) { let [x, , z] = p; let u = v; for (let k = 0; k < n; k++) { const T = k ? 2 * hop(k - 1) / G : .24; x += Math.sin(angle) * u * T; z += Math.cos(angle) * u * T; u *= .88; ring(x, z, .16, 0); } return Promise.resolve(n); }
  return new Promise((done) => {
    const e = add(hero, 'skipper'), sh = add(hero, 'skip-shadow'), r0 = b.width * .4 / px(...p)[2];
    let r = r0, k = 0, last = 0, spin = 0, sub = 0;
    (function f(now) {
      const dt = last ? Math.min(.034, (now - last) / 1000) : 0; last = now;
      if (!sub) vel[1] -= G * dt;
      for (let i = 0; i < 3; i++) p[i] += vel[i] * dt;
      r += (.074 - r) * Math.min(1, dt * 5); spin += dt * (9 + power * 13) * 20;
      if (!sub && p[1] < .02 && vel[1] < 0) {
        k++; p[1] = .02; ring(p[0], p[2], k === n ? .42 : .3, 1500);
        if (k < n) { vel[0] *= .88; vel[2] *= .88; vel[1] = hop(k - 1); } else { sub = .001; vel[0] *= .3; vel[2] *= .3; vel[1] = -.12; }
      }
      if (sub) sub += dt * 1.8;
      const [X, Y, u] = px(...p), [SX, SY] = px(p[0], 0, p[2]), d = r * u * 2.5;
      e.style.cssText = `width:${d}px;translate:${X - d / 2}px ${Y - d / 2}px;rotate:${Math.sin(spin / 60) * 14}deg;opacity:${1 - sub}`;
      sh.style.cssText = `width:${d}px;height:${d * .3}px;translate:${SX - d / 2}px ${SY - d * .15}px;opacity:${sub ? 0 : .55 * Math.exp(-p[1] * 3)}`;
      if (sub >= 1) { e.remove(); sh.remove(); done(n); } else requestAnimationFrame(f);
    })(performance.now());
  });
}

// One more stone settles beside the boulder.
export function dropOnBed({ boulder, index, still }) {
  const AT = [[-.36, .62], [1.18, .52], [-.12, 1.0], [1.24, .92], [-.48, .30], [1.10, 1.12]], [x, y] = AT[index % AT.length], e = add(boulder, 'fallen');
  Object.assign(e.style, { left: x * 100 + '%', top: y * 100 + '%', filter: `brightness(${.72 + index % 3 * .1})` });
  if (still) return Promise.resolve();
  return e.animate([{ translate: '18% -520%', rotate: '-24deg', opacity: 0 }, { translate: '-22% -300%', rotate: '16deg', opacity: 1, offset: .35 }, { translate: '16% -110%', rotate: '-10deg', offset: .72 }, { translate: '0 0', rotate: '0deg' }], { duration: 1500, easing: 'cubic-bezier(.3,.2,.5,1)' }).finished;
}
