/* rekosk.dev: smaller page-wide bits: mobile menu, hero parallax + eyes, magnetic buttons, links to other sites,
   the "projects" link in the About text and the school timeline accordion */
'use strict';

rekoSite.part((site) => {
  const { $, $$, reduceMotion, logoBtn, rafCoalesce, onLayoutChange } = site;
  site.share({ menuBtn: () => menuBtn, menu: () => menu, closeMenu: () => closeMenu });

  /* ---------- mobile menu ---------- */
  const menuBtn = $('#menuBtn');
  const menu = $('#mMenu');
  function closeMenu() {
    menu.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
  }
  menuBtn.addEventListener('click', () => {
    menu.hidden = !menu.hidden;
    menuBtn.setAttribute('aria-expanded', String(!menu.hidden));
  });
  $$('a', menu).forEach((a) => a.addEventListener('click', closeMenu));

  /* ---------- hero parallax + eyes that follow the cursor ---------- */
  const hero = $('.hero');
  const looks = $$('.look', logoBtn);
  let heroRect = null, logoRect = null;
  onLayoutChange(() => { heroRect = null; logoRect = null; });
  const moveHero = rafCoalesce((hx, hy) => {
    if (site.phase !== 'done') return;
    const r = heroRect || (heroRect = hero.getBoundingClientRect());
    const b = logoRect || (logoRect = logoBtn.getBoundingClientRect());
    if (!r.width || !r.height) return;
    const dx = hx - (b.left + b.width / 2);
    const dy = hy - (b.top + b.height / 2);
    const d = Math.hypot(dx, dy) || 1;
    const k = Math.min(1, d / 320) * 2.4;
    const tf = `translate(${(dx / d * k).toFixed(2)}%, ${(dy / d * k).toFixed(2)}%)`;
    looks.forEach((l) => { l.style.transform = tf; });
  });
  hero.addEventListener('mouseenter', () => {
    heroRect = hero.getBoundingClientRect();
    logoRect = logoBtn.getBoundingClientRect();
  });
  hero.addEventListener('mousemove', (e) => moveHero(e.clientX, e.clientY));
  hero.addEventListener('mouseleave', () => {
    moveHero.cancel();
    heroRect = null; logoRect = null;
    looks.forEach((l) => { l.style.transform = ''; });
  });

  /* ---------- magnetic buttons ---------- */
  $$('.btn').forEach((el) => {
    let rect = null;
    onLayoutChange(() => { rect = null; });
    const onMove = rafCoalesce((cx, cy) => {
      const r = rect || (rect = el.getBoundingClientRect());
      if (!r.width || !r.height) return;
      const x = cx - r.left, y = cy - r.top;
      el.style.setProperty('--mx', ((x - r.width / 2) * 0.22).toFixed(1) + 'px');
      el.style.setProperty('--my', ((y - r.height / 2) * 0.3).toFixed(1) + 'px');
      el.style.setProperty('--hx', x.toFixed(0) + 'px');
      el.style.setProperty('--hy', y.toFixed(0) + 'px');
    });
    el.addEventListener('mouseenter', () => { rect = el.getBoundingClientRect(); });
    el.addEventListener('mousemove', (e) => onMove(e.clientX, e.clientY));
    el.addEventListener('mouseleave', () => {
      onMove.cancel();
      rect = null;
      el.style.setProperty('--mx', '0px');
      el.style.setProperty('--my', '0px');
    });
  });


  // every link to another site opens in a new tab
  $$('a[href^="http"]').forEach((a) => { a.target = '_blank'; a.rel = 'noopener'; });


  // "projects" in the About text scrolls to the Projects section
  $$('[data-goto]').forEach((el) => {
    const go = () => { const t = $(el.dataset.goto); if (t) t.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' }); };
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  });


  /* ---------- school timeline accordion ---------- */
  const tlItems = $$('.tl-item');
  tlItems.forEach((item) => {
    $('.tl-head', item).addEventListener('click', () => {
      const open = !item.classList.contains('open');
      tlItems.forEach((other) => {
        other.classList.remove('open');
        $('.tl-head', other).setAttribute('aria-expanded', 'false');
      });
      item.classList.toggle('open', open);
      $('.tl-head', item).setAttribute('aria-expanded', String(open));
    });
  });
});
