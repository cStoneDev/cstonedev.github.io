// Page behaviour. The page is complete without this file; everything here is an extra.
const $ = (s, r = document) => r.querySelector(s);
const root = document.documentElement;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const hero = $('#home'), contact = $('#contact'), h1 = $('#name');
const throwBtn = $('#throw'), lastBtn = $('#throw-last'), say = $('#result'), bedSay = $('#bed-line');

// ---------- copy email
const copyBtn = $('#copy');
if (navigator.clipboard) {
  copyBtn.hidden = false;
  let back;
  copyBtn.addEventListener('click', async () => {
    const label = $('span', copyBtn), said = $('#copy-said');
    let ok = true;
    try { await navigator.clipboard.writeText(copyBtn.dataset.email); } catch { ok = false; }
    copyBtn.dataset.state = ok ? 'done' : 'failed';
    label.textContent = ok ? 'Copied' : 'Select it instead';
    said.textContent = ok ? 'Email address copied' : 'Copy was blocked. The address is selected.';
    if (!ok) getSelection().selectAllChildren($('#email'));
    clearTimeout(back);
    back = setTimeout(() => { copyBtn.dataset.state = ''; label.textContent = 'Copy address'; said.textContent = ''; }, 2600);
  });
}

// ---------- mobile menu closes after choosing
$('#menu').addEventListener('click', (e) => { if (e.target.closest('a')) $('#menu').hidePopover?.(); });

// ---------- the waterline between the two halves of the zoo app: a plucked 1D string of water
(() => {
  const box = $('.zoo'), svg = $('.waterline'); if (still || !svg) return;
  const fill = $('.wl-fill', svg), line = $('.wl-line', svg), n = 90;
  const h = new Float32Array(n), v = new Float32Array(n);
  let raf = 0;
  const draw = () => {
    let d = `M0 ${(60 + h[0]).toFixed(1)}`;
    for (let i = 1; i < n; i++) { const x0 = (i - 1) / (n - 1) * 1000, x1 = i / (n - 1) * 1000; d += `Q${x0.toFixed(1)} ${(60 + h[i - 1]).toFixed(1)} ${((x0 + x1) / 2).toFixed(1)} ${(60 + (h[i - 1] + h[i]) / 2).toFixed(1)}`; }
    d += `L1000 ${(60 + h[n - 1]).toFixed(1)}`;
    line.setAttribute('d', d); fill.setAttribute('d', d + 'V-1H0Z');
  };
  const tick = () => {
    let e = 0;
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < n; i++) v[i] = (v[i] + .22 * ((h[i - 1] ?? h[i]) + (h[i + 1] ?? h[i]) - 2 * h[i]) - .0012 * h[i]) * .991;
      for (let i = 0; i < n; i++) { h[i] += v[i]; e += Math.abs(v[i]) + Math.abs(h[i]) * .1; }
    }
    draw(); raf = e > .6 ? requestAnimationFrame(tick) : 0;
  };
  const pluck = (at, f) => {
    const c = at * (n - 1);
    for (let i = 0; i < n; i++) { const d = (i - c) / 2.6; v[i] = Math.max(-9, Math.min(9, v[i] + f * (1 - d * d) * Math.exp(-d * d))); }
    if (!raf) raf = requestAnimationFrame(tick);
  };
  let ly = null;
  box.addEventListener('pointermove', (e) => {
    const r = svg.getBoundingClientRect(), y = e.clientY - (r.top + r.height / 2), x = (e.clientX - r.left) / r.width;
    if (ly !== null && (ly > 0) !== (y > 0)) pluck(x, Math.sign(y - ly) * Math.min(9, 3 + Math.abs(y - ly) * .22));
    else if (Math.abs(y) < 34) pluck(x, Math.max(-1.6, Math.min(1.6, (e.movementY || 0) * .25 + (e.movementX || 0) * .05)));
    ly = y;
  }, { passive: true });
  box.addEventListener('pointerleave', () => { ly = null; });
  new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { o.disconnect(); pluck(.68, 9); setTimeout(() => pluck(.80, 6), 260); setTimeout(() => pluck(.87, 4), 440); } }, { rootMargin: '0px 0px -25% 0px' }).observe(svg);
})();

// ---------- a wake through the skill words
(() => {
  const area = $('.skills'); if (still || !area) return;
  const words = [...area.querySelectorAll('li')];
  const pass = (x, y, power) => {
    for (const w of words) {
      const r = w.getBoundingClientRect(), d = Math.hypot(r.left + r.width / 2 - x, (r.top + r.height / 2 - y) * 1.6);
      const a = power * Math.exp(-d / 420); if (a < .6) continue;
      w.animate([{ translate: '0 0' }, { translate: `0 ${-a}px` }, { translate: `0 ${a * .45}px` }, { translate: `0 ${-a * .16}px` }, { translate: '0 0' }],
        { duration: 950, delay: d * .85, easing: 'cubic-bezier(.37,0,.63,1)', composite: 'add' });
    }
  };
  let t = 0;
  area.addEventListener('pointerover', (e) => { const w = e.target.closest('li'); if (w && e.pointerType === 'mouse' && e.timeStamp - t > 260) { t = e.timeStamp; pass(e.clientX, e.clientY, 9); } });
  area.addEventListener('pointerdown', (e) => pass(e.clientX, e.clientY, 15));
  new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { o.disconnect(); const r = area.getBoundingClientRect(); pass(r.left, r.top + r.height * .3, 24); } }, { threshold: .3 }).observe(area);
})();

// ---------- the water
const store = { get: (k) => { try { return +sessionStorage.getItem(k) || 0; } catch { return 0; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* private mode */ } } };
let best = store.get('best'), thrown = store.get('thrown');
const words = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen'];
const lines = {
  1: ['One skip. Technically, that was a drop.', 'One. The fish are fine, thanks for asking.'],
  2: ['Two skips. The lake barely noticed.', 'Two. Warm-up throw, clearly.'],
  3: ['Three skips. Honest work.', 'Three. Respectable wrist.'],
  4: ['Four skips. The lake is listening.', 'Four. Someone has done this before.'],
  5: ['Five skips. That one had intent.', 'Five. Lovely angle.'],
  6: ['Six skips. Now you are showing off.', 'Six. That stone enjoyed it.'],
  7: ['Seven skips. Tell people about it.', 'Seven. I would stop there. You will not.'],
  8: ['Eight skips. Quietly brilliant.', 'Eight. The shore is impressed.'],
};
let turn = 0;
function verdict(n) {
  const set = lines[Math.min(n, 8)];
  let t = n > 8 ? `${words[n]} skips. Physics would like a word.` : set[turn++ % 2];
  if (n > best) { if (best) t += ' Your best yet.'; best = n; store.set('best', n); }
  else if (best > n) t += ` Best so far: ${best}.`;
  return t;
}
function bedLine() {
  const n = thrown;
  return n === 0 ? 'The big one is me. Send it some company.'
    : n === 1 ? 'The big one is me. The other one is yours.'
      : `The big one is me. The other ${n < 15 ? words[n].toLowerCase() : n} are yours.`;
}
function write(el, text) { el.textContent = text; if (!still) el.animate([{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' }); }

// The lake, the stone and the button are on the page from the start. The live water takes over from
// the poster in steps: the lake fades in, then the name sinks into it, then the stone changes hands.
root.classList.add('js');
bedSay.textContent = bedLine();
let water = null, noGL = false, live = false, stoneReady = false, flying = 0, touched = false, host = null, pending = null, patience = 0;
const armed = (on) => throwBtn.classList.toggle('armed', on);
function settled({ skips, own, bed }) {
  if (!own) return;
  thrown++; store.set('thrown', thrown);
  if (bed) write(bedSay, bedLine()); else write(say, verdict(skips));
  if (noGL) pile().then(() => { bedSay.textContent = bedLine(); });
}
async function plainThrow(aim) {
  if (flying) return; flying++; armed(false);
  const { throwOnLake } = await import('./plain.js');
  root.classList.add('thrown');
  const n = await throwOnLake({ hero, spot: $('.spot'), still, ...aim });
  flying--; root.classList.remove('thrown'); settled({ skips: n, own: true }); handOver();
}
// Every throw goes through here, whatever state the water is in.
function toss(aim) {
  touched = true;
  if (live) return water.throw(aim);
  if (noGL) return plainThrow(aim);
  pending = aim; armed(true); write(say, 'Stone in hand. One moment.');
  clearTimeout(patience); patience = setTimeout(() => { if (pending) { const a = pending; pending = null; plainThrow(a); } }, 2500);
}
// Without WebGL the visitor's stones lie on the still bed as pictures.
async function pile() { const { dropOnBed } = await import('./plain.js'), b = $('.boulder'); for (let i = b.querySelectorAll('.fallen').length; i < Math.min(thrown, 6); i++) dropOnBed({ boulder: b, index: i, still: true }); }
function giveUp() { noGL = true; pile(); if (pending) { clearTimeout(patience); const a = pending; pending = null; plainThrow(a); } }
// The stone moves from the page to the canvas once its program is ready and nothing is in the air.
function handOver() {
  if (live || !stoneReady || flying || host !== hero || !root.classList.contains('wet')) return;
  water.takeStone(); root.classList.add('stony'); live = true; armed(false);
  if (pending) { clearTimeout(patience); const a = pending; pending = null; water.throw(a); }
  else if (!still && !touched) setTimeout(() => { if (!touched && live && !document.hidden) water.throw({ power: .74, angle: innerWidth < 640 ? .02 : .10, own: false }); }, 1200);
  setTimeout(() => idle(middle), 7000);
}

async function start() {
  const [{ createWater }] = await Promise.all([import('./water.js'), document.fonts.load('100px "Commissioner Stone"', 'Carlos Piedra')]);
  const canvas = document.createElement('canvas'); canvas.className = 'water'; canvas.setAttribute('aria-hidden', 'true');
  const color = (el) => getComputedStyle(el).getPropertyValue('--meet').trim().match(/\w\w/g)?.map((v) => parseInt(v, 16) / 255) || [.2, .34, .37];
  const dry = () => { root.classList.remove('wet', 'stony'); canvas.classList.remove('on'); contact.classList.remove('live'); live = false; };
  // The poster and the DOM name stay until the canvas is fully opaque in the same place.
  const reveal = () => requestAnimationFrame(() => {
    canvas.classList.add('on'); const el = host;
    setTimeout(() => { if (host !== el || !canvas.classList.contains('on')) return; if (el === hero) { root.classList.add('wet'); water.stir(); handOver(); } else contact.classList.add('live'); }, still ? 0 : 480);
  });
  try {
    water = await createWater({ canvas, still, onSettled: settled, onLost: dry, onRestored: () => host && reveal() });
  } catch (e) { console.warn(e); }
  if (!water) return giveUp();
  const watchReady = () => water.ready.then((ok) => { stoneReady = !!ok; if (ok) handOver(); else if (!live) giveUp(); }, (e) => { console.warn(e); giveUp(); });
  watchReady();

  const scenes = {
    home: () => ({ kind: 'surface', name: h1, anchor: $('.spot'), page: color(hero) }),
    contact: () => ({ kind: 'bed', count: thrown, page: color(contact), spot: $('.boulder'), note: $('.closing'), text: $('.con-text') }),
  };
  const enter = async (el) => {
    if (host === el) return; host = el; dry();
    if (el === contact) { try { await water.prepareBed(); } catch (e) { return console.warn(e); } if (host !== el) return; }
    el.prepend(canvas); water.setScene(scenes[el.id]()); reveal();
  };
  const seen = new Map();
  const io = new IntersectionObserver((es) => {
    es.forEach((e) => seen.set(e.target, e.isIntersecting ? Math.max(e.intersectionRatio, .001) : 0));
    const a = seen.get(hero) || 0, b = seen.get(contact) || 0;
    if (seen.size > 1 && a < .96) idle(middle); // the visitor is on the way down
    if (!a && !b) { water.suspend(); host = null; dry(); return; }
    enter(a >= b ? hero : contact);
  }, { threshold: [0, .02, .3, .6, .97] });
  io.observe(hero); io.observe(contact);
  let rt; new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => host && water.resize(), 80); }).observe(canvas);
}

// ---------- throwing in the hero, from the first moment
{
  let grab = null, handled = 0;
  const power = (px) => Math.min(1, Math.max(.12, px / (Math.min(innerHeight, 1100) * 2.1)));
  const auto = () => ({ power: .42 + Math.random() * .46, angle: (Math.random() - .42) * .5 });
  throwBtn.addEventListener('click', (e) => { if (e.timeStamp - handled < 700) return; toss(auto()); });
  throwBtn.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && live) water.hover(true); });
  throwBtn.addEventListener('pointerleave', () => { if (!grab && live) water.hover(false); });
  throwBtn.addEventListener('focus', () => live && water.hover(true));
  throwBtn.addEventListener('blur', () => live && water.hover(false));

  hero.addEventListener('pointerdown', (e) => {
    if (grab || e.button) return;
    const onBtn = e.target.closest('#throw');
    if (!onBtn && e.target.closest('a,button,header,[popover],.said')) return;
    touched = true;
    grab = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, trail: [[e.clientX, e.clientY, e.timeStamp]], onBtn, up: false };
    // a mouse, or a finger on the stone, picks it up; elsewhere a finger can still scroll the page
    if (e.pointerType === 'mouse' || onBtn) { hero.setPointerCapture(e.pointerId); if (!still && live) { water.hold(e.clientX, e.clientY); grab.up = true; } else if (onBtn) armed(true); }
  });
  let lx = null, ly = 0;
  hero.addEventListener('pointermove', (e) => {
    if (grab && grab.id === e.pointerId) {
      grab.trail.push([e.clientX, e.clientY, e.timeStamp]); if (grab.trail.length > 12) grab.trail.shift();
      if (grab.up && live) water.drag(e.clientX, e.clientY);
    }
    if (still || !live || (grab && grab.up)) return;
    if (lx !== null) {
      const d = Math.hypot(e.clientX - lx, e.clientY - ly), k = Math.min(4, Math.ceil(d / 14));
      if (d > 1) for (let i = 1; i <= k; i++) water.wakeAt(lx + (e.clientX - lx) * i / k, ly + (e.clientY - ly) * i / k, Math.min(.030, .007 + d * .0006));
    }
    lx = e.clientX; ly = e.clientY;
  }, { passive: true });
  hero.addEventListener('pointerleave', () => { lx = null; });
  const drop = (e, cancel) => {
    if (!grab || grab.id !== e.pointerId) return;
    const g = grab; grab = null; lx = null;
    if (cancel) { if (live) water.release(null); if (!pending) armed(false); return; }
    const recent = g.trail.filter((p) => e.timeStamp - p[2] < 110), a = recent[0] || [e.clientX, e.clientY, e.timeStamp];
    const dt = Math.max(16, e.timeStamp - a[2]) / 1000, dx = e.clientX - a[0], dy = e.clientY - a[1], sp = Math.hypot(dx, dy) / dt;
    const far = Math.hypot(e.clientX - g.x, e.clientY - g.y);
    let aim;
    if (sp > 160 && far > 12) { // a flick: forward along the hand, or pulled back like a slingshot
      const s = dy > Math.abs(dx) * .8 ? -1 : 1;
      aim = { power: power(sp), angle: Math.max(-.7, Math.min(.7, Math.atan2(dx * s, Math.max(1, -dy * s)) * .6)) };
    } else if (far > 40 && e.clientY - g.y > 40) { // pulled back and let go
      aim = { power: Math.min(.95, .25 + far / innerHeight * 1.7), angle: Math.max(-.7, Math.min(.7, Math.atan2(g.x - e.clientX, e.clientY - g.y) * .6)) };
    } else if (g.onBtn) aim = auto();
    else if (!live) aim = auto();
    else { const t = water.aimAt(e.clientX, e.clientY); aim = { power: Math.min(.9, .3 + t.reach * .45 + Math.random() * .22), angle: t.angle }; }
    handled = e.timeStamp;
    if (!live || !g.up) toss(aim); else if (!g.onBtn && far < 12) water.release(null), water.throw(aim); else water.release(aim);
  };
  hero.addEventListener('pointerup', (e) => drop(e));
  hero.addEventListener('pointercancel', (e) => drop(e, true));

  // ---------- the last throw, seen from below
  lastBtn.addEventListener('click', async () => {
    if (contact.classList.contains('live')) return water.throw({ power: .4 + Math.random() * .6 });
    const { dropOnBed } = await import('./plain.js');
    if (thrown < 6) await dropOnBed({ boulder: $('.boulder'), index: thrown, still }); settled({ own: true, bed: true });
  });
}

// ---------- the long middle: light, particles, and the same stone skipping through the roles
let begun = false;
async function middle() {
  if (begun || still || !water || !stoneReady) return; begun = true;
  water.busy(true);
  const host = $('.deep'), slot = $('.deep-water'), canvas = document.createElement('canvas');
  let deep;
  try {
    const { createDeep } = await import('./deep.js');
    deep = await createDeep({ canvas, host, lanes: [...host.querySelectorAll('.lane')], sink: $('.sink') });
    if (!deep) return water.busy(false);
    slot.append(canvas); deep.measure();
  } catch (e) { console.warn(e); canvas.remove(); water.busy(false); return; }
  idle(() => water.prepareBed().catch(() => {}).finally(() => water.busy(false)));
  new IntersectionObserver(([e]) => { deep.show(e.isIntersecting); if (e.isIntersecting) { root.classList.add('deep-on'); canvas.classList.add('on'); } }).observe(host);
  let rt; new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => deep.measure(), 80); }).observe(host);
  // Content passing through the viewport is what tells the water that the page is moving.
  const steps = Array.from({ length: 11 }, (_, i) => i / 10);
  const io = new IntersectionObserver(() => deep.wake(), { threshold: steps });
  host.querySelectorAll('h2,h3,h4,p,li,.lane,.arrive,dt,dd,.sink,section').forEach((el) => io.observe(el));
  let x = null, y = 0;
  host.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (x !== null) { const d = Math.hypot(e.clientX - x, e.clientY - y); if (d > 3) deep.trail(e.clientX, e.clientY, Math.min(.020, .004 + d * .0004)); }
    x = e.clientX; y = e.clientY;
  }, { passive: true });
  host.addEventListener('pointerleave', () => { x = null; });
  // the portrait breaks the surface once
  new IntersectionObserver(([e], o) => { if (e.isIntersecting) { o.disconnect(); const r = $('.portrait').getBoundingClientRect(); deep.ring(r.left + r.width * .44, r.top + r.height * .93, .10, .9, 3.4); } }, { threshold: .45 }).observe($('.portrait'));
}

const idle = (f) => (window.requestIdleCallback || ((g) => setTimeout(g, 60)))(f, { timeout: 900 });
// Opening WebGL can block for a moment in a cold browser, so the page must be on screen first.
const painted = () => new Promise((ok) => {
  if (!window.PerformanceObserver || !(PerformanceObserver.supportedEntryTypes || []).includes('paint')) return setTimeout(ok, 60);
  new PerformanceObserver((l, o) => { if (l.getEntriesByName('first-contentful-paint').length) { o.disconnect(); ok(); } }).observe({ type: 'paint', buffered: true });
  setTimeout(ok, 4000);
});
import('./water.js').catch(() => {}); // fetched now, run after the first paint
painted().then(start).catch((e) => { console.warn(e); giveUp(); });
