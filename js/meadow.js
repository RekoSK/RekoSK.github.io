/* ---------- meadow grass on the offline map: hold the left button and move over it → the blades bend away ---------- */
'use strict';

rekoSite.part((site) => {
  const { rafCoalesce, onLayoutChange, watchVis, onPerf } = site;
  const art = document.querySelector('#offMap .map-art');
  const grass = art && art.querySelector('.map-grass');
  if (!grass) return;
  const stage = art.closest('.map-stage');
  const offMap = art.closest('#offMap');
  const NS = 'http://www.w3.org/2000/svg';
  const DEG = Math.PI / 180;
  const GX0 = 330, GY0 = 240, GW = 150, GH = 100; // meadow box in 500x400 map units (left:66%, top:60%, w:30%, h:25%)

  const tufts = Array.from(grass.querySelectorAll('.gt')).map((g) => {
    const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(g.parentNode.getAttribute('transform'));
    const swayEl = g.querySelector('.gt-sway');
    const d = swayEl.getAttribute('d');
    let bb = null;
    try { bb = swayEl.getBBox(); } catch (err) {}
    return {
      x: +m[1],
      y: +m[2],
      delay: parseFloat(swayEl.style.getPropertyValue('--d')) || 0,
      ox: bb && bb.width ? bb.x + bb.width / 2 : 0,
      oy: bb ? bb.y + bb.height : 0,
      path: new Path2D(d),
      bend: 0,
      targetBend: 0,
      squash: 1,
      targetSquash: 1,
      velB: 0,
      velS: 0,
      pushed: false,
      wasPushed: false,
      pushUntil: 0,
    };
  });

  const cv = document.createElement('canvas');
  cv.className = 'map-grass-cv';
  cv.setAttribute('aria-hidden', 'true');
  const mapAnts = document.createElementNS(NS, 'svg');
  mapAnts.setAttribute('class', 'map-ants');
  mapAnts.setAttribute('viewBox', '0 0 500 400');
  mapAnts.setAttribute('aria-hidden', 'true');
  const antGroup = art.querySelector('.map-meadow > g[stroke="#0b0b0b"]');
  if (antGroup) mapAnts.appendChild(antGroup);
  // small orange specks that flick up out of the grass (pooled)
  const fx = document.createElementNS(NS, 'g');
  fx.setAttribute('class', 'grass-fx');
  mapAnts.appendChild(fx);

  art.after(cv, mapAnts);
  grass.remove();

  const ctx = cv.getContext('2d');
  let mapVis = false, raf = 0, lastTs = 0, tSec = 0, anyMoving = false, lastDraw = 0, scrollPauseUntil = 0;
  let cw = 0, ch = 0;

  const drawGrass = () => {
    if (!ctx || !cv.width || !cv.height) return;
    lastDraw = performance.now();
    const stillSway = site.perfLow || site.perfReduced;
    const scaleX = cw / GW, scaleY = ch / GH;
    ctx.resetTransform();
    ctx.clearRect(0, 0, cw, ch);
    for (let i = 0; i < tufts.length; i++) {
      const tf = tufts[i];
      // Retain the canvas's original pixel alignment for stationary tufts.
      if (stillSway && tf.bend === 0 && tf.squash === 1) {
        ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
        ctx.translate(tf.x - GX0, tf.y - GY0);
        ctx.stroke(tf.path);
        continue;
      }
      const sway = stillSway ? 0 : -7 * Math.cos(Math.PI * (tSec - tf.delay) / 2.6) * DEG;
      const bend = tf.bend * DEG;
      let a, b, c, d;
      if (tf.squash === 1) {
        a = d = Math.cos(bend + sway);
        b = Math.sin(bend + sway);
        c = -b;
      } else {
        // Bend after squashing the swaying path, all around the tuft's base.
        const cb = Math.cos(bend), sb = Math.sin(bend);
        const cs = Math.cos(sway), ss = Math.sin(sway);
        a = cb * cs - sb * tf.squash * ss;
        b = sb * cs + cb * tf.squash * ss;
        c = -cb * ss - sb * tf.squash * cs;
        d = -sb * ss + cb * tf.squash * cs;
      }
      const x = tf.x - GX0 + (1 - a) * tf.ox - c * tf.oy;
      const y = tf.y - GY0 - b * tf.ox + (1 - d) * tf.oy;
      ctx.setTransform(a * scaleX, b * scaleY, c * scaleX, d * scaleY, x * scaleX, y * scaleY);
      ctx.stroke(tf.path);
    }
  };

  const shouldRun = () => mapVis && !document.hidden && ((!site.perfLow && !site.perfReduced) || anyMoving);

  const stepGrass = (now) => {
    raf = 0;
    if (!cv.isConnected || !mapVis || document.hidden) { lastTs = 0; return; }
    const dt = lastTs ? Math.min(0.05, (now - lastTs) / 1000) : 0.016;
    lastTs = now;
    if (!site.perfLow && !site.perfReduced) tSec = (tSec + dt) % 5.2;

    const wasMoving = anyMoving;
    let moving = false;
    const follow = wasMoving ? 1 - Math.exp(-dt / 0.045) : 0;
    for (let i = 0, count = wasMoving ? tufts.length : 0; i < count; i++) {
      const tf = tufts[i];
      if (tf.pushed && now >= tf.pushUntil) {
        tf.pushed = false;
        tf.wasPushed = false;
        tf.targetBend = 0;
        tf.targetSquash = 1;
      }
      if (tf.pushed) {
        tf.bend += (tf.targetBend - tf.bend) * follow;
        tf.squash += (tf.targetSquash - tf.squash) * follow;
        tf.velB = 0;
        tf.velS = 0;
        moving = true;
      } else if (
        Math.abs(tf.bend) > 0.05 ||
        Math.abs(tf.squash - 1) > 0.002 ||
        Math.abs(tf.velB) > 0.1 ||
        Math.abs(tf.velS) > 0.005
      ) {
        const kSp = 90, damp = 11.5;
        tf.velB += (-kSp * tf.bend - damp * tf.velB) * dt;
        tf.bend += tf.velB * dt;
        tf.velS += (-kSp * (tf.squash - 1) - damp * tf.velS) * dt;
        tf.squash += tf.velS * dt;
        if (
          Math.abs(tf.bend) <= 0.05 &&
          Math.abs(tf.velB) <= 0.1 &&
          Math.abs(tf.squash - 1) <= 0.002 &&
          Math.abs(tf.velS) <= 0.005
        ) {
          tf.bend = 0;
          tf.squash = 1;
          tf.velB = 0;
          tf.velS = 0;
        } else {
          moving = true;
        }
      }
    }
    anyMoving = moving;
    if (moving || wasMoving || (now >= scrollPauseUntil && now - lastDraw >= 33)) drawGrass();
    if (shouldRun()) raf = requestAnimationFrame(stepGrass);
    else lastTs = 0;
  };

  const syncLoop = () => {
    if (shouldRun()) {
      if (!raf) { lastTs = 0; raf = requestAnimationFrame(stepGrass); }
    } else {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      lastTs = 0;
      drawGrass();
    }
  };

  const syncSize = () => {
    const sw = stage.clientWidth, sh = stage.clientHeight;
    if (!sw || !sh) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nw = Math.max(1, Math.round(sw * 0.3 * dpr));
    const nh = Math.max(1, Math.round(sh * 0.25 * dpr));
    if (nw !== cw || nh !== ch) {
      cw = cv.width = nw;
      ch = cv.height = nh;
      if (ctx) {
        ctx.strokeStyle = '#56653a';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        drawGrass();
      }
    }
  };

  if ('ResizeObserver' in window) new ResizeObserver(syncSize).observe(stage);
  else window.addEventListener('resize', rafCoalesce(syncSize));
  syncSize();
  watchVis(offMap, (vis) => { mapVis = vis; syncLoop(); });
  onPerf(syncLoop);

  const R = 34; // reach of the "hand", in map units (the map is 500 × 400)
  let down = false, lastX = null, lastSnd = 0, live = 0, invCtm = null;
  onLayoutChange((isResize) => { invCtm = null; if (!isResize) scrollPauseUntil = performance.now() + 140; });
  const pool = [];
  const spark = (tf, dir) => {
    if (site.perfLow || site.perfReduced || live > 24) return;
    const n = 1 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      let c = pool.pop();
      if (!c) {
        c = document.createElementNS(NS, 'circle');
        fx.appendChild(c);
      } else {
        c.style.display = '';
      }
      const r = 1 + Math.random() * 1.2;
      c.setAttribute('cx', (tf.x + (Math.random() - 0.5) * 8).toFixed(1));
      c.setAttribute('cy', (tf.y - 6 - Math.random() * 5).toFixed(1));
      c.setAttribute('r', r.toFixed(1));
      live++;
      const tx = dir * (6 + Math.random() * 14), ty = -(10 + Math.random() * 16);
      const an = c.animate([
        { transform: 'translate(0,0) scale(1)', opacity: 1 },
        { transform: `translate(${tx * 0.6}px,${ty}px) scale(1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${tx}px,${ty * 0.55}px) scale(.3)`, opacity: 0 }
      ], { duration: 520 + Math.random() * 380, easing: 'cubic-bezier(.2,.7,.4,1)' });
      an.onfinish = () => { c.style.display = 'none'; live--; if (pool.length < 24) pool.push(c); else c.remove(); };
    }
  };
  const sweep = (cx, cy) => {
    if (!invCtm) {
      const ctm = art.getScreenCTM();
      if (!ctm) return;
      invCtm = ctm.inverse();
    }
    const pt = new DOMPoint(cx, cy).matrixTransform(invCtm);
    const vx = lastX == null ? 0 : pt.x - lastX;
    lastX = pt.x;
    let hit = 0, touched = false;
    const now = performance.now();
    for (let i = 0; i < tufts.length; i++) {
      const tf = tufts[i];
      const dx = tf.x - pt.x, dy = tf.y - 5 - pt.y, dist = Math.hypot(dx, dy);
      if (dist > R) continue;
      touched = true;
      const k = 1 - dist / R;
      const dir = Math.sign(dx || vx || 1);
      const ang = Math.max(-62, Math.min(62, dir * k * 55 + Math.max(-14, Math.min(14, vx * 2.2)) * k));
      if (!tf.wasPushed) { hit = Math.max(hit, k); spark(tf, dir); }
      tf.wasPushed = true;
      tf.pushed = true;
      tf.targetBend = ang;
      tf.targetSquash = 1 - k * 0.35;
      tf.pushUntil = now + 160;
      anyMoving = true;
    }
    if (touched && !offMap.classList.contains('fish-holding') && site.ach) site.ach.unlock('off-grass');
    if (anyMoving) syncLoop();
    // a soft rustle for freshly brushed grass (not more often than every 70 ms)
    if (hit > 0 && now - lastSnd > 70 && site.playSfx) { lastSnd = now; site.playSfx('rustle', Math.min(1, hit + Math.abs(vx) / 12)); }
  };
  const onSweepMove = rafCoalesce((cx, cy) => { if (down) sweep(cx, cy); });
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('button, .spot-card')) return; // pressing the flag (or any point / card) leaves the grass alone
    down = true; lastX = null; invCtm = null;
    stage.classList.add('sweeping'); // the points (flag, labels) ignore the cursor while the grass is being brushed
    e.preventDefault(); // no text selection while sweeping
    sweep(e.clientX, e.clientY);
  });
  stage.addEventListener('pointermove', (e) => { if (down && (e.buttons & 1)) onSweepMove(e.clientX, e.clientY); });
  const lift = () => { if (!down) return; onSweepMove.flush(); down = false; lastX = null; stage.classList.remove('sweeping'); };
  window.addEventListener('pointerup', lift);
  window.addEventListener('pointercancel', lift);
});
