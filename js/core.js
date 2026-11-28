/* rekosk.dev: where the site's scripts start.
   The site's code is split into one script per feature (js/*.js, in the order index.html loads them). Each one
   registers a part with rekoSite.part(); js/boot.js, the last one, runs every part in that order, all in one go,
   just like one big script. Parts share names through `site`: site.share({ name: () => name }) in one part,
   then const { name } = site (or site.name, for a value that changes) in the parts after it. `site` itself
   is never on window, so nothing in it can be reached from the browser console. */
'use strict';

window.rekoSite = (() => {
  const parts = [];
  const site = {
    // share({ name: () => name }): site.name always reads the part's current value; [get, set] lets other parts set it
    share(names) {
      Object.entries(names).forEach(([name, acc]) => {
        const [get, set] = Array.isArray(acc) ? acc : [acc];
        Object.defineProperty(site, name, { get, set, enumerable: true });
      });
    },
  };
  return {
    part: (fn) => { parts.push(fn); },
    boot: () => { delete window.rekoSite; parts.forEach((fn) => fn(site)); },
  };
})();

rekoSite.part((site) => {
  site.share({
    $: () => $, $$: () => $$, root: () => root, reduceMotion: () => reduceMotion,
    perfReduced: () => perfReduced, perfLow: () => perfLow, onPerf: () => onPerf, perfPulse: () => perfPulse,
    watchVis: () => watchVis, onVisChange: () => onVisChange, rafCoalesce: () => rafCoalesce, onLayoutChange: () => onLayoutChange,
  });

  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

  const root = $('#app');
  const docEl = document.documentElement;
  const rmQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let perfReduced = !!(rmQuery && rmQuery.matches);
  let reduceMotion = perfReduced;
  const hwLow = (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4) ||
    (navigator.deviceMemory > 0 && navigator.deviceMemory <= 4);
  let fpsLow = false;
  let perfLow = hwLow || perfReduced;

  const perfCbs = new Set();
  const onPerf = (cb) => { perfCbs.add(cb); return () => perfCbs.delete(cb); };
  const syncPerfClasses = () => {
    perfLow = hwLow || perfReduced || fpsLow;
    docEl.classList.toggle('perf-reduced', perfReduced);
    docEl.classList.toggle('perf-low', perfLow);
  };
  const notifyPerf = () => {
    syncPerfClasses();
    perfCbs.forEach((cb) => cb({ perfLow, perfReduced }));
  };
  syncPerfClasses();
  if (rmQuery && rmQuery.addEventListener) {
    rmQuery.addEventListener('change', (e) => {
      perfReduced = e.matches;
      reduceMotion = perfReduced;
      notifyPerf();
    });
  }

  const visCbs = new Set();
  const onVisChange = (cb) => { visCbs.add(cb); return () => visCbs.delete(cb); };
  if (document.hidden) docEl.classList.add('tab-hidden');
  document.addEventListener('visibilitychange', () => {
    docEl.classList.toggle('tab-hidden', document.hidden);
    visCbs.forEach((cb) => cb(!document.hidden));
  });

  const defaultVisOpts = { rootMargin: '-2px 0px', threshold: 0 };
  const visTargets = new Map();
  let visObserver;
  function observeVisibility(el, update) {
    visObserver ??= new IntersectionObserver((entries) => {
      const latest = new Map();
      entries.forEach(({ target, isIntersecting }) => latest.set(target, isIntersecting));
      latest.forEach((visible, target) => {
        const state = visTargets.get(target);
        if (!state) return;
        state.visible = visible;
        state.listeners.forEach((cb) => cb(visible));
      });
    }, defaultVisOpts);
    let state = visTargets.get(el);
    if (!state) {
      state = { visible: null, listeners: new Set() };
      visTargets.set(el, state);
      visObserver.observe(el);
    }
    state.listeners.add(update);
    if (state.visible !== null) update(state.visible);
    return () => {
      state.listeners.delete(update);
      if (!state.listeners.size) { visTargets.delete(el); visObserver.unobserve(el); }
    };
  }

  function watchVis(el, cb, opts) {
    if (!el) return () => {};
    let inView = false, last = null;
    const emit = () => {
      const cur = inView && !document.hidden;
      if (cur !== last) { last = cur; cb(cur); }
    };
    const offVis = onVisChange(emit);
    const update = (visible) => { inView = visible; emit(); };
    let unobserve;
    if ('IntersectionObserver' in window) {
      if (opts === undefined) unobserve = observeVisibility(el, update);
      else {
        const io = new IntersectionObserver((entries) => update(entries[entries.length - 1].isIntersecting), opts);
        io.observe(el);
        unobserve = () => io.disconnect();
      }
    } else {
      update(true);
    }
    return () => { offVis(); unobserve?.(); };
  }

  function rafCoalesce(fn) {
    let id = 0, lastArgs = null;
    const run = () => { id = 0; const a = lastArgs; lastArgs = null; fn(...a); };
    const sched = (...args) => { lastArgs = args; if (!id) id = requestAnimationFrame(run); };
    sched.flush = () => { if (id) { cancelAnimationFrame(id); run(); } };
    sched.cancel = () => { if (id) { cancelAnimationFrame(id); id = 0; lastArgs = null; } };
    return sched;
  }

  const layoutCbs = new Set();
  window.addEventListener('resize', () => layoutCbs.forEach((cb) => cb(true)), { passive: true });
  window.addEventListener('scroll', () => layoutCbs.forEach((cb) => cb(false)), { passive: true });
  const onLayoutChange = (cb) => { layoutCbs.add(cb); return () => layoutCbs.delete(cb); };

  // Demand-only FPS sampler: runs only during active scroll/drag bursts (0 idle rAF)
  const FRAME_MS = 35, GAP_MS = 250, BURST_MS = 700, TRIGGER_STREAK = 8;
  let pulseRaf = 0, burstUntil = 0, prevTs = 0, slowStreak = 0;
  const pulseStep = (now) => {
    pulseRaf = 0;
    if (perfLow || document.hidden) { prevTs = 0; slowStreak = 0; return; }
    if (prevTs) {
      const dt = now - prevTs;
      if (dt <= GAP_MS) {
        if (dt > FRAME_MS) slowStreak++;
        else slowStreak = 0;
        if (slowStreak >= TRIGGER_STREAK) {
          fpsLow = true;
          prevTs = 0;
          notifyPerf();
          return;
        }
      }
    }
    prevTs = now;
    if (now < burstUntil) pulseRaf = requestAnimationFrame(pulseStep);
    else { prevTs = 0; slowStreak = 0; }
  };
  function perfPulse() {
    if (perfLow || document.hidden || site.phase !== 'done') return;
    burstUntil = performance.now() + BURST_MS;
    if (!pulseRaf) { prevTs = 0; pulseRaf = requestAnimationFrame(pulseStep); }
  }
  const onBurst = () => { if (!perfLow && site.phase === 'done') perfPulse(); };
  window.addEventListener('scroll', onBurst, { passive: true });
  window.addEventListener('wheel', onBurst, { passive: true });
  window.addEventListener('pointermove', (e) => { if (e.buttons) onBurst(); }, { passive: true });

  const year = $('#year');
  if (year) year.textContent = new Date().getFullYear();
});
