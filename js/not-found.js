/* rekosk.dev: 404.html — the "page not found" page. Two magnetic pills ("Take me home", "Go back") with the site's
   hover tick and click "bloop" (same recipes as js/ui-sounds.js, like js/performance.js). Reads the shared reko-sound
   setting; saves nothing. */
'use strict';

(() => {
  const docEl = document.documentElement;
  const rmQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let reduceMotion = !!(rmQuery && rmQuery.matches);
  const hwLow = (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4) ||
    (navigator.deviceMemory > 0 && navigator.deviceMemory <= 4);
  const syncPerf = () => {
    docEl.classList.toggle('perf-reduced', reduceMotion);
    docEl.classList.toggle('perf-low', hwLow || reduceMotion);
  };
  syncPerf();
  if (rmQuery && rmQuery.addEventListener) {
    rmQuery.addEventListener('change', (e) => { reduceMotion = e.matches; syncPerf(); });
  }
  if (document.hidden) docEl.classList.add('tab-hidden');
  document.addEventListener('visibilitychange', () => docEl.classList.toggle('tab-hidden', document.hidden));

  let soundOn = true;
  try { soundOn = localStorage.getItem('reko-sound') !== 'off'; } catch (err) { /* storage blocked */ }

  // the two site sounds this page needs, same recipes as js/ui-sounds.js
  let ctx = null, out = null, noiseBuf = null;
  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.ratio.value = 4;
      out = ctx.createGain(); out.gain.value = 0.9;
      out.connect(comp).connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  ['pointerdown', 'touchend', 'keydown'].forEach((t) => window.addEventListener(t, ensure, { passive: true }));
  function tone(f0, f1, dur, vol) {
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.03);
  }
  function noise(dur, vol, hp) {
    const t = ctx.currentTime, s = ctx.createBufferSource(), h = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; h.type = 'highpass'; h.frequency.value = hp;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(h).connect(g).connect(out); s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.03);
  }
  const vary = () => 0.94 + Math.random() * 0.12;
  const recipes = {
    tick: () => { const f = 2600 * vary(); tone(f, f, 0.028, 0.04); noise(0.012, 0.024, 5000); },
    pop: () => { tone(1500, 520, 0.075, 0.16); noise(0.01, 0.07, 3000); },
  };
  let lastTick = 0;
  function play(name) {
    if (!soundOn || document.hidden || !ensure()) return;
    if (name === 'tick') { const now = performance.now(); if (now - lastTick < 35) return; lastTick = now; }
    try { recipes[name](); } catch (err) { /* audio not ready */ }
  }

  const page = document.getElementById('app'), row = document.querySelector('.nf-btns');
  const home = document.getElementById('nfHome'), back = document.getElementById('nfBack');
  row.addEventListener('animationend', () => row.classList.add('in'), { once: true });

  // magnetic pills, like every .btn on the site (js/page.js)
  [home, back].forEach((btn) => {
    let rect = null, raf = 0, mx = 0, my = 0;
    const clearRect = () => { rect = null; };
    window.addEventListener('resize', clearRect, { passive: true });
    window.addEventListener('scroll', clearRect, { passive: true });
    const apply = () => {
      raf = 0;
      const r = rect || (rect = btn.getBoundingClientRect());
      if (!r.width || !r.height) return;
      const x = mx - r.left, y = my - r.top;
      btn.style.setProperty('--mx', ((x - r.width / 2) * 0.22).toFixed(1) + 'px');
      btn.style.setProperty('--my', ((y - r.height / 2) * 0.3).toFixed(1) + 'px');
      btn.style.setProperty('--hx', x.toFixed(0) + 'px');
      btn.style.setProperty('--hy', y.toFixed(0) + 'px');
    };
    btn.addEventListener('mousemove', (e) => {
      mx = e.clientX; my = e.clientY;
      if (!raf) raf = requestAnimationFrame(apply);
    });
    btn.addEventListener('mouseleave', () => {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      rect = null;
      btn.style.setProperty('--mx', '0px'); btn.style.setProperty('--my', '0px');
    });
    btn.addEventListener('pointerenter', (e) => { rect = btn.getBoundingClientRect(); if (e.pointerType === 'mouse') play('tick'); });
    // touch: the black circle grows from where the finger landed
    btn.addEventListener('pointerdown', (e) => {
      const r = rect || (rect = btn.getBoundingClientRect());
      btn.style.setProperty('--hx', (e.clientX - r.left).toFixed(0) + 'px');
      btn.style.setProperty('--hy', (e.clientY - r.top).toFixed(0) + 'px');
    });
  });

  // pressing a button: it pops, the page shrinks away, then goes
  let going = false;
  function leave(btn, go) {
    if (going) return;
    going = true;
    play('pop');
    btn.classList.remove('go'); void btn.offsetWidth; btn.classList.add('go');
    page.classList.add('leave');
    setTimeout(go, reduceMotion ? 60 : 420);
  }
  home.addEventListener('click', (e) => { e.preventDefault(); leave(home, () => { location.href = home.href; }); });
  // "Go back" only when there is somewhere to go back to
  if (history.length < 2) back.hidden = true;
  back.addEventListener('click', () => leave(back, () => history.back()));
  // coming back with the back button: show the page again
  window.addEventListener('pageshow', (e) => { if (e.persisted) { going = false; page.classList.remove('leave'); } });
})();
