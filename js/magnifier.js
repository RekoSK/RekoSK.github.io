/* rekosk.dev: the magnifying glass sticker (and how big a sticker's button gets near the cursor) */
'use strict';

rekoSite.part((site) => {
  const { $, $$, board, aboutSec, watchVis, rafCoalesce, onLayoutChange } = site;
  let scheduleSync = () => {};
  const armed = new Set();
  const clearArmedRects = () => {
    armed.forEach((el) => { el._hRects = null; });
  };
  site.share({ armed: () => armed, magSync: () => scheduleSync, clearArmedRects: () => clearArmedRects });

  /* ---------- magnifying glass: drag it around the About section and it shows everything under it bigger ----------
     A round window that follows the lens holds a live copy of the whole About grid (text, boxes, terminal, stickers),
     scaled up around the lens centre. The window lives in the section (not in the sticker), so the copy is styled
     exactly like the real thing. Event-gated: syncs only when #about is visible and something inside it changes. */
  const magStk = $('.stk-mag', board);
  const magSrc = $('.about-grid', aboutSec);
  if (magStk && magSrc) {
    const lens = $('.mag-lens', magStk);
    const langBox = $('#favBox', magSrc);
    const linuxBox = $('#linuxBox', magSrc);
    const langStrip = langBox ? $('.lang-strip', langBox) : null;
    const srcTerm = linuxBox ? $('.term', linuxBox) : null;
    const ov = document.createElement('div');
    ov.className = 'mag-ov';
    ov.setAttribute('aria-hidden', 'true');
    aboutSec.appendChild(ov);
    const ZOOM = 1.9, RING = 9;
    let copy = null, dirty = true, lastClone = 0, live = false, wasOver = false;
    let srcToCp = new Map(), cpStickers = [], cpStrips = [], scrollPairs = [], inputPairs = [];
    const pendingStyles = new Set();
    const geometryAnimations = new Set();
    let syncRaf = 0, cloneTimer = 0, magSrcW = 0, lensW = 0, lastR = -1;

    const syncAttr = (src, cp, name) => {
      if (src === magSrc && name === 'style') return false;
      if (name === 'class') {
        let next = src.className;
        if (src === magSrc) next = next ? next + ' mag-copy' : 'mag-copy';
        if (cp.classList.contains('mag-cull')) next = next ? next + ' mag-cull' : 'mag-cull';
        if (cp.classList.contains('mag-strip-off')) next = next ? next + ' mag-strip-off' : 'mag-strip-off';
        if (cp.className === next) return false;
        cp.className = next;
        return true;
      }
      const v = src.getAttribute(name);
      const cur = cp.getAttribute(name);
      if (v === cur) return false;
      if (v == null) cp.removeAttribute(name);
      else cp.setAttribute(name, v);
      return true;
    };

    const makeCopy = () => {
      magSrcW = magSrc.offsetWidth;
      lensW = lens.offsetWidth;
      const c = magSrc.cloneNode(true);
      // walk both trees side by side (Elements + Text nodes) so mutations mirror in O(1) without re-cloning
      const toSrc = new Map();
      srcToCp = new Map();
      cpStickers = []; cpStrips = []; scrollPairs = []; inputPairs = [];
      const walk = (el, cp) => {
        if (magStk.contains(el)) return;
        toSrc.set(cp, el);
        srcToCp.set(el, cp);
        if (el.nodeType === 1) {
          if (el.scrollTop || el.scrollLeft || el.matches('.term, .lang-strip')) scrollPairs.push([el, cp]);
          if (el.matches('input, textarea')) inputPairs.push([el, cp]);
          if (el.classList.contains('stk') && el !== magStk) cpStickers.push({ src: el, cp, show: true });
          if (el.classList.contains('lang-strip')) cpStrips.push({ src: el, cp, show: false });
          const sc = el.childNodes, cc = cp.childNodes;
          for (let i = 0; i < sc.length && i < cc.length; i++) walk(sc[i], cc[i]);
        }
      };
      walk(magSrc, c);
      const cpMag = $('.stk-mag', c);
      if (cpMag) cpMag.remove();
      $$('[id]', c).forEach((n) => n.removeAttribute('id'));
      $$('[tabindex]', c).forEach((n) => n.setAttribute('tabindex', '-1'));
      c.inert = true;
      c.classList.add('mag-copy');
      c.style.width = magSrcW + 'px';
      c._w = magSrcW;
      if (copy) copy.remove();
      ov.prepend(c);
      copy = c; dirty = false; lastClone = performance.now();
      pendingStyles.clear();
      inputPairs.forEach(([el, cp]) => { cp.value = el.value; });
      // line the copy's animations up with the real ones; one-off animations that already ended on the page are skipped
      try {
        const srcAnims = magSrc.getAnimations({ subtree: true });
        const byTarget = new Map();
        srcAnims.forEach((an) => {
          const target = an.effect?.target;
          if (!target) return;
          if (!byTarget.has(target)) byTarget.set(target, []);
          byTarget.get(target).push(an);
        });
        c.getAnimations({ subtree: true }).forEach((an) => {
          const fx = an.effect, el = fx && toSrc.get(fx.target);
          const match = byTarget.get(el)?.find((sa) => sa.effect.pseudoElement === fx.pseudoElement && sa.animationName === an.animationName);
          if (match) { an.currentTime = match.currentTime; if (match.playState === 'paused') an.pause(); }
          else if (fx.getComputedTiming().endTime !== Infinity) an.finish();
        });
      } catch (err) {}
    };

    const containsPoint = (r, x, y) => r && x > r.left && x < r.right && y > r.top && y < r.bottom;

    const sync = () => {
      if (!live) return;
      const lr = lens.getBoundingClientRect();
      const sr = aboutSec.getBoundingClientRect();
      const gone = !magStk.isConnected || magStk.classList.contains('poof') || lr.width < 4;
      const inVp = lr.bottom > -24 && lr.top < window.innerHeight + 24;
      const over = !gone && inVp && lr.right > sr.left && lr.left < sr.right && lr.bottom > sr.top && lr.top < sr.bottom;
      if (!over) {
        wasOver = false;
        pendingStyles.clear();
        magStk.classList.toggle('mag-on', false);
        ov.classList.toggle('on', false);
        return;
      }
      wasOver = true;

      const now = performance.now();
      let freshCopy = false;
      if (!copy || (dirty && now - lastClone > 150)) {
        clearTimeout(cloneTimer); cloneTimer = 0;
        makeCopy();
        freshCopy = true;
      } else if (dirty && !cloneTimer) {
        cloneTimer = setTimeout(() => { cloneTimer = 0; if (dirty && live) scheduleSync(); }, 160);
      }
      if (!magSrcW) magSrcW = magSrc.offsetWidth;
      if (!lensW) lensW = lens.offsetWidth;

      const tr = magSrc.getBoundingClientRect();
      const sc = parseFloat(getComputedStyle(magStk).scale) || 1;
      const cx = lr.left + lr.width / 2, cy = lr.top + lr.height / 2;
      const R = Math.max(4, (lensW / 2 - RING) * sc);
      const pad = R + 180;

      for (let i = 0; i < cpStickers.length; i++) {
        const s = cpStickers[i];
        const r = s.src.isConnected ? s.src.getBoundingClientRect() : null;
        s.show = !!(r && r.width > 0 && r.right >= cx - pad && r.left <= cx + pad && r.bottom >= cy - pad && r.top <= cy + pad);
      }

      let langRect = null;
      for (let i = 0; i < cpStrips.length; i++) {
        const s = cpStrips[i];
        const r = s.src.getBoundingClientRect();
        if (s.src === langStrip) langRect = r;
        s.show = r.width > 0 && r.height > 0 && r.right > cx - R && r.left < cx + R && r.bottom > cy - R && r.top < cy + R;
      }

      let overTerm = false;
      let fetchHit = false;
      if (srcTerm && linuxBox.classList.contains('open')) {
        const r = srcTerm.getBoundingClientRect();
        overTerm = r.width > 0 && r.height > 0 && r.right > cx - R && r.left < cx + R && r.bottom > cy - R && r.top < cy + R;
        if (containsPoint(r, cx, cy)) fetchHit = $$('.ff.ff-done', srcTerm).some((ff) => containsPoint(ff.getBoundingClientRect(), cx, cy));
      }

      const pyHit = containsPoint(langRect, cx, cy) &&
        $$('.lang-item[aria-label="Python"]', langBox).some((item) => containsPoint(item.getBoundingClientRect(), cx, cy));
      const scrollVals = scrollPairs.map(([el, cp]) => [cp, el.scrollTop, el.scrollLeft]);

      // 2. ALL DOM writes together
      magStk.classList.toggle('mag-on', true);
      ov.classList.toggle('on', true);
      ov.classList.toggle('mag-over-term', overTerm);
      if (!freshCopy && pendingStyles.size) {
        pendingStyles.forEach((el) => {
          const cp = srcToCp.get(el);
          if (cp) syncAttr(el, cp, 'style');
        });
      }
      pendingStyles.clear();
      for (let i = 0; i < cpStickers.length; i++) {
        cpStickers[i].cp.classList.toggle('mag-cull', !cpStickers[i].show);
      }
      for (let i = 0; i < cpStrips.length; i++) {
        cpStrips[i].cp.classList.toggle('mag-strip-off', !cpStrips[i].show);
      }
      if (copy._w !== magSrcW) { copy._w = magSrcW; copy.style.width = magSrcW + 'px'; }
      for (let i = 0; i < scrollVals.length; i++) {
        const [cp, st, sl] = scrollVals[i];
        if (cp.scrollTop !== st) cp.scrollTop = st;
        if (cp.scrollLeft !== sl) cp.scrollLeft = sl;
      }
      for (let i = 0; i < inputPairs.length; i++) {
        const [el, cp] = inputPairs[i];
        if (cp.value !== el.value) cp.value = el.value;
      }

      ov.style.transform = `translate3d(${(cx - R - sr.left).toFixed(1)}px, ${(cy - R - sr.top).toFixed(1)}px, 0)`;
      const dR = +(2 * R).toFixed(1);
      if (dR !== lastR) {
        lastR = dR;
        ov.style.width = dR + 'px';
        ov.style.height = dR + 'px';
      }
      // screen point P shows up at C + ZOOM·(P − C)
      copy.style.transform = `translate(${(R + ZOOM * (tr.left - cx)).toFixed(1)}px, ${(R + ZOOM * (tr.top - cy)).toFixed(1)}px) scale(${ZOOM})`;

      if (fetchHit) document.dispatchEvent(new CustomEvent('reko:mag-fetch'));
      if (pyHit) document.dispatchEvent(new CustomEvent('reko:mag-python'));
    };

    const syncFrame = () => {
      syncRaf = 0;
      sync();
      // Hovering, grabbing and releasing can change the lens geometry between pointer events.
      if (geometryAnimations.size) scheduleSync();
    };
    scheduleSync = (immediate = false, movedEl = null) => {
      if (!live) return;
      if (movedEl) pendingStyles.add(movedEl);
      if (immediate) {
        if (syncRaf) cancelAnimationFrame(syncRaf);
        syncFrame();
        return;
      }
      if (!syncRaf) syncRaf = requestAnimationFrame(syncFrame);
    };

    // mirror attribute/text changes directly in O(1); re-clone only on structural childList changes (debounced 150 ms)
    new MutationObserver((recs) => {
      if (!copy) {
        if (live && recs.some((r) => !magStk.contains(r.target))) scheduleSync();
        return;
      }
      let needSync = false;
      for (let i = 0; i < recs.length; i++) {
        const r = recs[i];
        if (magStk.contains(r.target)) continue;
        if (r.type === 'childList') {
          dirty = true;
          needSync = true;
          continue;
        }
        const cp = srcToCp.get(r.target);
        if (!cp) {
          dirty = true;
          needSync = true;
          continue;
        }
        if (r.type === 'characterData') {
          if (cp.nodeValue !== r.target.nodeValue) {
            cp.nodeValue = r.target.nodeValue;
            needSync = true;
          }
        } else if (r.type === 'attributes') {
          if (syncAttr(r.target, cp, r.attributeName)) needSync = true;
        }
      }
      if (needSync && live) scheduleSync();
    }).observe(magSrc, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-expanded', 'hidden', 'src', 'style'], characterData: true });

    magSrc.addEventListener('scroll', () => scheduleSync(), { capture: true, passive: true });
    magSrc.addEventListener('input', () => scheduleSync());
    magStk.addEventListener('pointerenter', () => scheduleSync());
    magStk.addEventListener('pointerleave', () => scheduleSync());
    const trackGeometry = (e) => {
      const name = e.propertyName || e.animationName;
      if (e.target !== magStk || !['scale', 'rotate', 'translate', 'stkPopIn'].includes(name)) return;
      if (e.type === 'transitionrun' || e.type === 'animationstart') geometryAnimations.add(name);
      else geometryAnimations.delete(name);
      scheduleSync();
    };
    ['transitionrun', 'transitionend', 'transitioncancel', 'animationstart', 'animationend', 'animationcancel']
      .forEach((type) => magStk.addEventListener(type, trackGeometry));
    onLayoutChange((isResize) => {
      if (isResize) { magSrcW = 0; lensW = 0; }
      if (!live) return;
      if (!isResize) {
        if (wasOver && board && board.getBoundingClientRect().top <= window.innerHeight * 0.45) return;
        if (!wasOver) {
          const lr = lens.getBoundingClientRect();
          if (lr.bottom <= -24 || lr.top >= window.innerHeight + 24) return;
        }
      }
      scheduleSync();
    });
    watchVis(aboutSec, (vis) => {
      live = vis;
      if (vis) scheduleSync();
      else {
        wasOver = false;
        if (syncRaf) { cancelAnimationFrame(syncRaf); syncRaf = 0; }
        clearTimeout(cloneTimer); cloneTimer = 0;
      }
    });
  }

  const NEAR = 16, FAR = 52; // px from the button's centre once the cursor is off the sticker: full size inside NEAR, gone beyond FAR
  onLayoutChange(() => { if (armed.size) clearArmedRects(); });
  const moveArmed = rafCoalesce((cx, cy) => {
    if (!armed.size || site.stkDragging) return;
    const updates = [];
    armed.forEach((el) => {
      if (el.classList.contains('rotating') || el.classList.contains('scaling') || el.classList.contains('drag')) return; // keep them full while in use
      const hs = el._handles;
      let rects = el._hRects;
      if (!rects) {
        rects = el._hRects = hs.map((h) => {
          const r = h.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });
      }
      let d = Infinity;
      for (let i = 0; i < rects.length; i++) {
        const dist = Math.hypot(cx - rects[i].x, cy - rects[i].y);
        if (dist < d) d = dist;
      }
      let k = Math.max(0, Math.min(1, 1 - (d - NEAR) / (FAR - NEAR)));
      if (el.matches(':hover')) k = 1; // always full size while the cursor is on the sticker (or on the button)
      updates.push([el, hs, k]);
    });
    for (let i = 0; i < updates.length; i++) {
      const [el, hs, k] = updates[i];
      if (k <= 0.04) { el.classList.remove('armed'); el._hRects = null; armed.delete(el); hs.forEach((h) => h.style.setProperty('--hs', '0')); }
      else hs.forEach((h) => h.style.setProperty('--hs', k.toFixed(3)));
    }
  });
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !armed.size || site.stkDragging) return;
    moveArmed(e.clientX, e.clientY);
  }, { passive: true });
});
