/* PEW1 — rediseño "galería": hero de fotos que rota solo y barra superior que se vuelve blanca al bajar. */
(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- barra superior: transparente sobre el hero, blanca al bajar ---------- */
  const nav = $("[data-nav]"), hero = $("[data-hero2]");
  const paintNav = () => {
    if (!nav) return;
    const bar = hero && hero.querySelector(".h2-bar");
    const limit = hero ? Math.max(40, hero.offsetHeight - nav.offsetHeight - (bar ? bar.offsetHeight + 24 : 0) - 10) : 0;
    nav.classList.toggle("solid", !hero || scrollY > limit);
  };
  addEventListener("scroll", paintNav, { passive: true });
  addEventListener("resize", paintNav);
  paintNav();

  /* ---------- hero: fotos a pantalla completa ---------- */
  if (!hero) return;
  const slides = $$(".h2-slide", hero), dotsBox = $("[data-h2-dots]", hero);
  const N = slides.length, T = 6500;
  if (!N) return;
  hero.style.setProperty("--t", T + "ms");
  dotsBox.innerHTML = slides.map((s, i) => `<button type="button" aria-label="Ver foto ${i + 1} de ${N}"></button>`).join("");
  const dots = $$("button", dotsBox);
  let cur = 0, timer = 0, paused = false, visible = true;

  // las fotos que no se ven aún se cargan cuando toca
  const load = (s) => { const im = $("img", s); if (im && im.dataset.src) { im.src = im.dataset.src; im.removeAttribute("data-src"); } };

  function schedule() {
    clearTimeout(timer);
    if (!reduce && !paused && visible && !document.hidden) timer = setTimeout(() => show(cur + 1), T);
  }
  function show(i) {
    cur = (i + N) % N;
    load(slides[cur]); load(slides[(cur + 1) % N]);
    slides.forEach((s, k) => {
      const on = k === cur;
      s.classList.toggle("on", on);
      s.setAttribute("aria-hidden", on ? "false" : "true");
      $$("a,button", s).forEach((a) => (on ? a.removeAttribute("tabindex") : a.setAttribute("tabindex", "-1")));
    });
    dots.forEach((d, k) => {
      d.removeAttribute("aria-current");
      if (k === cur) { void d.offsetWidth; d.setAttribute("aria-current", "true"); }
    });
    schedule();
  }
  dotsBox.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) show(dots.indexOf(b)); });
  $("[data-h2-prev]", hero).addEventListener("click", () => show(cur - 1));
  $("[data-h2-next]", hero).addEventListener("click", () => show(cur + 1));
  const pause = (v) => { paused = v; hero.classList.toggle("paused", v); v ? clearTimeout(timer) : schedule(); };
  if (matchMedia("(hover: hover) and (pointer: fine)").matches) {
    hero.addEventListener("mouseenter", () => pause(true));
    hero.addEventListener("mouseleave", () => pause(false));
  }
  hero.addEventListener("focusin", () => pause(true));
  hero.addEventListener("focusout", () => pause(false));
  // deslizar con el dedo
  let start = null;
  hero.addEventListener("touchstart", (e) => { start = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
  hero.addEventListener("touchend", (e) => {
    if (!start || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - start[0], dy = e.changedTouches[0].clientY - start[1];
    start = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) show(cur + (dx < 0 ? 1 : -1));
  }, { passive: true });
  if ("IntersectionObserver" in window) new IntersectionObserver((en) => { visible = en[0].isIntersecting; visible ? schedule() : clearTimeout(timer); }, { threshold: 0.2 }).observe(hero);
  document.addEventListener("visibilitychange", schedule);
  show(0);
})();
