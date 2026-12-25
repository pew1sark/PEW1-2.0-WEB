/* PEW1 — landing: fondo aerosol, motion al hacer scroll, obras desde la tienda y portafolio interactivo. */
(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const clp = (n) => "$" + Math.round(n).toLocaleString("es-CL");
  // Precio con el anterior tachado cuando hay descuento (compareAt en tienda/catalogo.json).
  const precioHTML = (v) => clp(v.price) + (v.compareAt && v.compareAt > v.price ? ` <s class="antes">${clp(v.compareAt)}</s>` : "");
  const FINE = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const MOTION_QUERY = "(max-width: 900px), (pointer: coarse), (prefers-reduced-motion: reduce)";
  const motion = matchMedia(MOTION_QUERY);
  const LIGHT = motion.matches;
  const WSP = "56935733021";
  const wa = (t) => `https://wa.me/${WSP}?text=${encodeURIComponent(t)}`;
  const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

  /* ---------- fondo aerosol (mismo ajuste que la landing anterior) ---------- */
  if (!LIGHT && window.PEW1Aerosol) {
    try { window.PEW1Aerosol.init($("#aerosol"), { intensity: 1.15, fade: 0.012, density: 1.1, maxDPR: 2 }); }
    catch (e) { $("#aerosol").style.display = "none"; }
  }

  /* ---------- pantalla de carga (casita) ---------- */
  const root = document.documentElement;
  const loader = $("[data-loader]"), loaderBar = $("[data-loader-bar]");
  const readyFns = [];
  const onReady = (fn) => (root.classList.contains("ready") ? fn() : readyFns.push(fn));
  (function () {
    if (LIGHT) {
      root.classList.add("ready");
      loader?.remove();
      return;
    }
    let seen = false; try { seen = !!sessionStorage.getItem("pew1-casita"); } catch (e) {}
    const MIN = seen ? 700 : 2300, t0 = performance.now();
    if (loader) root.style.overflow = "hidden";
    const waits = [document.fonts ? document.fonts.ready : Promise.resolve()].concat(
      $$(".hero-stage img").map((im) => im.complete ? Promise.resolve() : new Promise((r) => { im.onload = im.onerror = r; })));
    let done = 0;
    waits.forEach((w) => w.then(() => { done++; if (loaderBar) loaderBar.style.transform = `scaleX(${done / waits.length})`; }));
    const finish = () => {
      if (root.classList.contains("ready")) return;
      root.classList.add("ready"); root.style.overflow = "";
      try { sessionStorage.setItem("pew1-casita", "1"); } catch (e) {}
      if (loader) { loader.classList.add("out"); setTimeout(() => loader.remove(), 1200); }
      readyFns.splice(0).forEach((fn) => fn());
    };
    Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 4500))])
      .then(() => setTimeout(finish, Math.max(0, MIN - (performance.now() - t0))));
    setTimeout(finish, 6500);
  })();

  /* ---------- títulos palabra por palabra (aparecen suaves, difuminados) ---------- */
  if (!LIGHT) $$("[data-split], main h2:not([data-static-heading])").forEach((h) => {
    if (!h.hasAttribute("data-split")) h.classList.add("split");
    let i = 0;
    const walk = (node) => {
      Array.from(node.childNodes).forEach((n) => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach((w) => {
            if (!w) return;
            if (/^\s+$/.test(w)) { frag.appendChild(document.createTextNode(" ")); return; }
            const outer = document.createElement("span"); outer.className = "w";
            const inner = document.createElement("span"); inner.textContent = w;
            inner.style.animationDelay = (h.hasAttribute("data-split") ? 0.15 : 0.05) + i++ * 0.085 + "s";
            outer.appendChild(inner); frag.appendChild(outer);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1) walk(n);
      });
    };
    walk(h);
  });

  /* ---------- aparición al entrar en pantalla ---------- */
  const io = new IntersectionObserver((ents) => ents.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
  }), { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
  const watch = (el = document) => !LIGHT && onReady(() => $$("[data-reveal]:not(.in), .tile:not(.in), h2.split:not(.in)", el).forEach((x) => io.observe(x)));
  watch();

  /* ---------- contadores ---------- */
  const cio = new IntersectionObserver((ents) => ents.forEach((e) => {
    if (!e.isIntersecting) return;
    cio.unobserve(e.target);
    const el = e.target, to = +el.dataset.count, pre = el.dataset.prefix || "";
    if (LIGHT) return;
    const t0 = performance.now();
    const tick = (t) => {
      const p = clamp((t - t0) / 1400, 0, 1), v = Math.round(to * (1 - Math.pow(1 - p, 3)));
      el.textContent = pre + v;
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), { threshold: 0.6 });
  if (!LIGHT) onReady(() => $$("[data-count]").forEach((el) => cio.observe(el)));

  /* ---------- menú móvil ---------- */
  const burger = $("[data-burger]"), menu = $("[data-menu]");
  const closeButton = $("[data-menu-close]",menu);
  const menuViewport = matchMedia("(max-width: 900px)");
  let menuScroll = null;
  const releaseMenu = () => {
    if (!menuScroll) return false;
    const {x,y} = menuScroll;
    menuScroll = null;
    root.classList.remove("menu-lock");
    root.style.removeProperty("--menu-scroll-y");
    burger.setAttribute("aria-expanded","false");
    window.scrollTo({left:x,top:y,behavior:"instant"});
    return true;
  };
  const closeMenu = (returnFocus=true) => {
    if (!menu.open) return;
    // Quitar el lock antes de cerrar para que una navegación hash sea nativa.
    releaseMenu();
    menu.close();
    if (returnFocus && menuViewport.matches) burger.focus({preventScroll:true});
  };
  burger.addEventListener("click", () => {
    if (!menuViewport.matches || menu.open) return;
    menuScroll = {x:scrollX,y:scrollY};
    root.style.setProperty("--menu-scroll-y",`-${menuScroll.y}px`);
    menu.showModal();
    menu.scrollTop = 0;
    root.classList.add("menu-lock");
    burger.setAttribute("aria-expanded","true");
    closeButton.focus({preventScroll:true});
  });
  closeButton.addEventListener("click", () => closeMenu());
  menu.addEventListener("cancel", (event) => {event.preventDefault();closeMenu();});
  menu.addEventListener("close", () => {
    if (releaseMenu() && menuViewport.matches) burger.focus({preventScroll:true});
  });
  menu.addEventListener("keydown",(event)=>{
    if(event.key!=="Tab")return;
    const focusable=$$("a[href],button:not([disabled])",menu);
    const first=focusable[0],last=focusable.at(-1),current=document.activeElement;
    if(event.shiftKey&&current===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&current===last){event.preventDefault();first?.focus();}
  });
  menuViewport.addEventListener("change", (event) => {if (!event.matches) closeMenu(false);});
  $$("a",menu).forEach((link) => link.addEventListener("click",(event)=>{
    if (event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||event.button!==0) return;
    closeMenu(false);
    const href=link.getAttribute("href");
    if (!href.startsWith("#")) return;
    const section=document.getElementById(href.slice(1));
    if(!section)return;
    const focusTarget=section;
    if(!focusTarget.hasAttribute("tabindex")){
      focusTarget.setAttribute("tabindex","-1");
      focusTarget.addEventListener("blur",()=>focusTarget.removeAttribute("tabindex"),{once:true});
    }
    focusTarget.focus({preventScroll:true});
  }));

  /* ---------- cursor ---------- */
  if (FINE && !LIGHT) {
    const cur = $(".cursor");
    let cx = -100, cy = -100, tx = -100, ty = -100;
    addEventListener("mousemove", (e) => { tx = e.clientX; ty = e.clientY; cur.classList.add("on"); }, { passive: true });
    document.addEventListener("mouseleave", () => cur.classList.remove("on"));
    document.addEventListener("mouseover", (e) => cur.classList.toggle("big", !!e.target.closest("a,button,.tile,.obra,input,textarea")));
    const loop = () => { cx += (tx - cx) * 0.22; cy += (ty - cy) * 0.22; cur.style.transform = `translate(${cx}px,${cy}px)`; requestAnimationFrame(loop); };
    loop();
  }

  /* =================================================================
     Datos: obras y prints desde la tienda; portafolio desde data/
     ================================================================= */
  const prettyTitle = (t) => t !== t.toUpperCase() ? t : t.toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  const ficha = (d) => { const m = /(Acr[ií]lico[^\n·]*·\s*[\d,.]+\s*[×x]\s*[\d,.]+\s*cm)/i.exec(d || ""); return m ? m[1] : "Acrílico sobre tela · 2026"; };
  const numOf = (p) => { const t = (p.tags || []).find((x) => x.startsWith("n:")); return t ? +t.slice(2) : 99; };

  fetch("https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/tienda/catalogo.json?v=animal1200-v2", { cache: "no-cache" }).then((r) => r.json()).then((cat) => {
    // --- obras originales (precio fijo y envío coordinado) ---
    const obras = cat.products.filter((p) => p.collection === "originals").sort((a, b) => numOf(a) - numOf(b));
    const track = $("[data-hs-track]");
    const cm = (txt) => { const m = /([\d,.]+)\s*[×x]\s*([\d,.]+)\s*cm/i.exec(txt); return m ? parseFloat(m[1]) : 130; };
    track.innerHTML = obras.map((p) => {
      const n = numOf(p), t = prettyTitle(p.title), f = ficha(p.description), alto = cm(f);
      const tec = f.replace(/\s*·\s*/, " · ");
      return `<article class="obra" style="--s:${(alto / 130).toFixed(3)}">
        <span class="lamp" aria-hidden="true"></span>
        <a class="frame" href="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/tienda/#/p/${esc(p.handle)}" aria-label="Ver ficha de ${esc(t)}">
          <img src="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/assets/obras/${esc(p.handle)}.jpg?v=2" data-alt-src="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/tienda/${esc(p.images[0])}" alt="${esc(t)}, obra ${ROMAN[n] || n} de la serie Animal Interior" loading="lazy" decoding="async">
        </a>
        <div class="cartela">
          <span class="n">N.º ${ROMAN[n] || n} · Animal Interior</span>
          <h3>${esc(t)}</h3>
          <p>Nicolás Sark «PEW1», 2026</p>
          <p>${esc(tec)}</p>
          <p>Envío gratis · Chile e internacional · Por coordinar</p>
          <div class="acts">
            <a class="main" href="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/tienda/#/p/${esc(p.handle)}">Ver compra en Chile</a>
            <a href="${wa(`Hola PEW1, quiero consultar por la compra internacional de «${t}» de Animal Interior. Mi país y ciudad son:`)}" target="_blank" rel="noopener">Compra internacional por WhatsApp</a>
          </div>
        </div>
      </article>`;
    }).join("") + `<div class="obra end"><span class="pill">Texto de sala</span><h3>Animal Interior</h3>
        <p>Ocho obras, ocho almas. Conoce la serie completa, su historia y las piezas por revelar.</p>
        <a class="btn" href="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/animal-interior/">Ver la serie</a></div>`;
    $$(".frame img", track).forEach((im) => {
      const fit = () => { if (im.naturalWidth) im.parentNode.style.setProperty("--ar", (im.naturalWidth / im.naturalHeight).toFixed(4)); layout(); };
      im.addEventListener("load", fit, { once: true });
      im.addEventListener("error", () => { if (im.dataset.altSrc && im.src.indexOf(im.dataset.altSrc) < 0) im.src = im.dataset.altSrc; });
      if (im.complete) fit();
    });
    $("[data-hs-total]").textContent = String(obras.length).padStart(2, "0");
    setupSheen($$(".obra .frame", track));
    layout();

    // --- escenario del hero ---
    buildStage(obras);
    layout();

    // --- prints: papel con margen blanco, sin marco o enmarcado ---
    const ORIG = {}, NUM = {};
    obras.forEach((o) => { ORIG[o.images[0]] = o.handle; NUM[o.images[0]] = numOf(o); });
    const pNum = (p) => { const k = p.images.find((i) => NUM[i] != null); return k ? NUM[k] : 99; };
    const prints = cat.products.filter((p) => p.collection === "fine-art-print").sort((a, b) => pNum(a) - pNum(b));
    const vOf = (p, mode) => p.variants.find((v) => v.options[0] === (mode === "con" ? "Enmarcado" : "Sin marco")) || p.variants[0];
    const artOf = (p) => { const src = p.images.find((i) => !/-(sin-marco|enmarcado)\.jpg(\?|$)/.test(i)) || p.images[0]; return ORIG[src] ? `https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/assets/obras/${ORIG[src]}.jpg?v=2` : `https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/tienda/${src}`; };
    const pBox = $("[data-prints]");
    pBox.innerHTML = prints.map((p, i) => {
      const t = prettyTitle(p.title).replace(/^Fine Art Print\s*[-–·]?\s*/i, "");
      return `<article class="print" data-reveal style="--d:${(i % 4) * 0.08}s" data-h="${esc(p.handle)}">
        <a class="mount" href="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/tienda/#/p/${esc(p.handle)}" aria-label="Fine art print ${esc(t)}">
          <span class="paper"><img src="${esc(artOf(p))}" alt="Fine art print de ${esc(t)} con margen blanco" loading="lazy" decoding="async"><span class="ed">1/20</span><span class="sig">PEW1</span></span>
          <span class="moldura" aria-hidden="true"></span>
        </a>
        <div class="pinfo"><h3>${esc(t)}</h3><span class="pp"></span></div>
        <span class="pt"></span>
        <a class="buy" href="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/tienda/#/p/${esc(p.handle)}">Comprar</a>
      </article>`;
    }).join("");
    if (prints[0]) {
      $("[data-price-sin]").innerHTML = precioHTML(vOf(prints[0], "sin"));
      $("[data-price-con]").innerHTML = precioHTML(vOf(prints[0], "con"));
    }
    const sw = $("[data-frame-switch]");
    const setMode = (mode) => {
      pBox.dataset.mode = mode; sw.dataset.on = mode;
      $$("button", sw).forEach((b) => b.setAttribute("aria-checked", b.dataset.mode === mode));
      $("[data-spec-marco]").hidden = mode !== "con";
      prints.forEach((p) => {
        const card = pBox.querySelector(`[data-h="${p.handle}"]`), v = vOf(p, mode);
        const href = `https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/tienda/#/p/${p.handle}/${v.id}`;
        $(".pp", card).innerHTML = precioHTML(v);
        $(".pt", card).textContent = mode === "con" ? "Enmarcado · A3 · listo para colgar" : "Sin marco · A3 · listo para enmarcar";
        $(".mount", card).href = href; $(".buy", card).href = href;
        $(".buy", card).textContent = mode === "con" ? "Comprar enmarcado" : "Comprar sin marco";
      });
    };
    sw.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setMode(b.dataset.mode); });
    sw.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); const m = sw.dataset.on === "con" ? "sin" : "con"; setMode(m); $(`[data-mode=${m}]`, sw).focus(); }
    });
    setMode("sin");
    watch($("[data-prints]"));
  }).catch(() => { $("[data-hs-track]").innerHTML = `<p class="lead" style="padding:0 var(--pad)">Mira las obras en <a href="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/animal-interior/">la serie Animal Interior</a>.</p>`; });

  let GALLERY = [];
  fetch("https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/data/portafolio.json", { cache: "no-cache" }).then((r) => r.json()).then((pf) => {
    // --- murales destacados (tarjetas apiladas) ---
    $("[data-stack]").innerHTML = pf.destacados.map((m, i) => `
      <article class="stack-card" style="--i:${i}">
        <img src="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/assets/portafolio/${esc(m.img)}.jpg" alt="${esc(m.titulo)}${m.lugar ? ", " + esc(m.lugar) : ""}" loading="${!LIGHT && i < 2 ? "eager" : "lazy"}" decoding="async">
        <div class="stack-info">
          <div>
            <div class="where">${m.lugar ? `<span>${esc(m.lugar)}</span>` : ""}${m.anio ? `<span class="y">${esc(m.anio)}</span>` : ""}</div>
            <h3>${esc(m.titulo)}</h3>
            <p>${esc(m.texto)}</p>
          </div>
          <span class="idx">${String(i + 1).padStart(2, "0")}</span>
        </div>
      </article>`).join("");

    // --- galería filtrable ---
    GALLERY = pf.galeria;
    const g = $("[data-gallery]");
    g.innerHTML = GALLERY.map((it, i) => `
      <figure class="tile" data-cat="${esc(it.cat)}" data-i="${i}" data-ar="${it.w && it.h ? (it.w / it.h).toFixed(4) : 1.33}" tabindex="0" role="button" aria-label="Ampliar ${esc(it.titulo)}">
        <img src="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/assets/portafolio/sm/${esc(it.img)}.jpg" alt="${esc(it.titulo)}" loading="lazy">
        <figcaption><span>${esc(it.titulo)}</span>${it.lugar ? `<span>${esc(it.lugar)}</span>` : ""}</figcaption>
      </figure>`).join("");
    setFilter("todo");
    g.addEventListener("click", (e) => { const t = e.target.closest(".tile"); if (t) openLb(+t.dataset.i); });
    g.addEventListener("keydown", (e) => { const t = e.target.closest(".tile"); if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openLb(+t.dataset.i); } });

    // --- ruta ---
    buildRuta(pf.ruta);
    layout();
  });

  /* ---------- filtros ---------- */
  const LIMIT = 12;
  let curFilter = "todo", expanded = false;
  function setFilter(f, keep) {
    if (!keep) expanded = false;
    curFilter = f;
    $$("[data-filters] button").forEach((b) => b.setAttribute("aria-selected", b.dataset.f === f));
    let n = 0, hiddenMore = 0;
    $$(".tile").forEach((t) => {
      const show = f === "todo" || t.dataset.cat === f;
      const extra = show && !expanded && n >= LIMIT;
      if (show) n++;
      if (extra) hiddenMore++;
      const was = t.classList.contains("in") && !t.classList.contains("out") && !t.classList.contains("more");
      t.classList.toggle("out", !show);
      t.classList.toggle("more", extra);
      if (show && !extra && !(keep && was)) { t.classList.remove("in"); setTimeout(() => t.classList.add("in"), 30 + (n % 12) * 35); }
    });
    const mb = $("[data-more]");
    mb.hidden = hiddenMore === 0;
    mb.textContent = `Ver ${hiddenMore} fotos más`;
    justify();
  }
  /* filas justificadas: misma altura por fila, ancho completo, cada foto con su proporción */
  function justify() {
    const g = $("[data-gallery]"); if (!g || !g.clientWidth) return;
    const W = g.clientWidth - 1, mob = innerWidth < 600, gap = mob ? 8 : 12;
    const H = mob ? 140 : innerWidth < 1000 ? 210 : 270;
    const tiles = $$(".tile", g).filter((t) => !t.classList.contains("out") && !t.classList.contains("more"));
    let row = [], sum = 0;
    const flush = (last) => {
      const free = W - gap * (row.length - 1);
      const h = last ? Math.min(H * 1.15, free / sum) : free / sum;
      row.forEach((t) => { t.style.width = Math.floor(+t.dataset.ar * h * 100) / 100 + "px"; t.style.height = Math.floor(h * 100) / 100 + "px"; });
      row = []; sum = 0;
    };
    tiles.forEach((t) => { row.push(t); sum += +t.dataset.ar; if (sum * H + gap * (row.length - 1) >= W) flush(false); });
    if (row.length) flush(true);
  }
  let jw = 0;
  const reJustify = () => { const g = $("[data-gallery]"); if (!g || g.clientWidth === jw) return; jw = g.clientWidth; clearTimeout(justify._t); justify._t = setTimeout(justify, 60); };
  if ("ResizeObserver" in window) { const g = $("[data-gallery]"); if (g) new ResizeObserver(reJustify).observe(g); } else addEventListener("resize", reJustify);
  $("[data-more]").addEventListener("click", () => { expanded = true; setFilter(curFilter, true); });
  $("[data-filters]").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setFilter(b.dataset.f); });
  $$("[data-goto-filter]").forEach((a) => a.addEventListener("click", () => setTimeout(() => setFilter(a.dataset.gotoFilter), 350)));

  /* ---------- visor ---------- */
  const lb = $("[data-lightbox]"), lbImg = $("[data-lb-img]"), lbCap = $("[data-lb-cap]");
  let lbList = [], lbPos = 0, lastFocus = null;
  function openLb(i) {
    lbList = $$(".tile:not(.out)").map((t) => +t.dataset.i);
    lbPos = Math.max(0, lbList.indexOf(i));
    lastFocus = document.activeElement;
    showLb(); lb.hidden = false; document.body.style.overflow = "hidden"; $("[data-lb-close]").focus();
  }
  function showLb() {
    const it = GALLERY[lbList[lbPos]];
    lb.style.setProperty("--lb-bg", `url("https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/assets/portafolio/sm/${it.img}.jpg")`);
    lbImg.classList.remove("on");
    const src = `https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/assets/portafolio/${it.img}.jpg`;
    const pre = new Image(); pre.onload = pre.onerror = () => { lbImg.src = src; lbImg.alt = it.titulo; requestAnimationFrame(() => lbImg.classList.add("on")); }; pre.src = src;
    const CAT = { murales: "Mural", graffiti: "Graffiti", viajes: "Viaje", proceso: "Proceso", "3d": "Lab 3D" };
    lbCap.innerHTML = `<span class="lb-n">${String(lbPos + 1).padStart(2, "0")} / ${String(lbList.length).padStart(2, "0")}</span><b>${esc(it.titulo)}</b><span>${[CAT[it.cat], it.lugar].filter(Boolean).map(esc).join(" · ")}</span>`;
    [1, -1].forEach((d) => { const n = GALLERY[lbList[(lbPos + d + lbList.length) % lbList.length]]; if (n) new Image().src = `https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/assets/portafolio/${n.img}.jpg`; });
  }
  const step = (d) => { lbPos = (lbPos + d + lbList.length) % lbList.length; showLb(); };
  const closeLb = () => { lb.hidden = true; document.body.style.overflow = ""; if (lastFocus) lastFocus.focus(); };
  $("[data-lb-close]").onclick = closeLb;
  $("[data-lb-prev]").onclick = () => step(-1);
  $("[data-lb-next]").onclick = () => step(1);
  lb.addEventListener("click", (e) => { if (e.target === lb) closeLb(); });
  addEventListener("keydown", (e) => {
    if (lb.hidden) return;
    if (e.key === "Escape") closeLb(); else if (e.key === "ArrowLeft") step(-1); else if (e.key === "ArrowRight") step(1);
  });
  let sx = null;
  lb.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener("touchend", (e) => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); sx = null; });

  /* ---------- mapa de la ruta ---------- */
  const PX = (lon) => (lon + 82) * 10, PY = (lat) => (13 - lat) * 9.565;
  // Contorno simplificado de Sudamérica (lat, lon)
  const COAST = [[12.4,-71.7],[11,-74.8],[9.4,-75.8],[8.6,-77.4],[7,-77.8],[4,-77.4],[1.8,-78.8],[-1,-80.4],[-2.2,-80.9],[-4.6,-81.3],[-6,-81],[-8,-79.4],[-12,-77.1],[-14,-76.3],[-15.5,-75],[-18,-70.4],[-20,-70.2],[-23.6,-70.4],[-27,-70.9],[-30,-71.4],[-33,-71.7],[-36.8,-73.1],[-39.8,-73.4],[-41.8,-73.9],[-44,-74.5],[-47,-75.6],[-50,-75.4],[-52.5,-74.8],[-54,-72],[-55,-68],[-54.8,-65.3],[-52.4,-68.4],[-50,-68.9],[-47.7,-65.9],[-45,-67.5],[-42.5,-63.8],[-40.8,-62.3],[-38.9,-62.1],[-36.3,-56.7],[-34.9,-56.2],[-33.7,-53.4],[-30,-50.2],[-28.5,-48.8],[-25.4,-48.4],[-23,-43.2],[-22,-41],[-20.3,-40.3],[-18,-39.2],[-13,-38.5],[-10.9,-37],[-8,-34.9],[-5.2,-35.5],[-3.7,-38.5],[-2.5,-44.3],[-1.4,-48.5],[0,-50],[1.8,-50.6],[4,-51.6],[5.8,-55],[5.8,-57],[6.8,-58.2],[8.5,-60],[10.6,-61.9],[10.6,-63.5],[10.5,-66],[11.5,-69.9],[12.4,-71.7]];
  let routeLen = 0;
  function buildRuta(ruta) {
    const svg = $("[data-map]"), tip = $("[data-tip]");
    const land = COAST.map(([la, lo], i) => (i ? "L" : "M") + PX(lo).toFixed(1) + " " + PY(la).toFixed(1)).join(" ") + "Z";
    let grid = "";
    for (let lo = -80; lo <= -35; lo += 10) grid += `<line x1="${PX(lo)}" y1="0" x2="${PX(lo)}" y2="660"/>`;
    for (let la = 10; la >= -55; la -= 10) grid += `<line x1="0" y1="${PY(la)}" x2="480" y2="${PY(la)}"/>`;
    // ciudades con coordenadas (en orden cronológico de primera visita)
    const cities = [];
    ruta.forEach((r) => {
      if (r.lat == null) return;
      let c = cities.find((x) => x.ciudad === r.ciudad);
      if (!c) cities.push(c = { ciudad: r.ciudad, pais: r.pais, lat: r.lat, lon: r.lon, ev: [] });
    });
    ruta.forEach((r) => { const c = cities.find((x) => x.ciudad === r.ciudad); if (c) c.ev.push(r); });
    const pts = cities.map((c) => [PX(c.lon), PY(c.lat)]);
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, dx = x1 - x0, dy = y1 - y0;
      d += ` Q${(mx - dy * 0.12).toFixed(1)} ${(my + dx * 0.12).toFixed(1)} ${x1} ${y1}`;
    }
    svg.innerHTML = `<g class="grid">${grid}</g><path class="land" d="${land}"/><path class="route" d="${d}"/>` +
      cities.map((c, i) => {
        const x = PX(c.lon), y = PY(c.lat), right = ["Santiago", "Aguaytía", "Caldera"].includes(c.ciudad) ? false : x < 330;
        return `<g class="city" data-pais="${esc(c.pais)}" data-k="${i}" tabindex="0" role="button" aria-label="${esc(c.ciudad)}, ${esc(c.pais)}">
          <circle class="halo" cx="${x}" cy="${y}" r="6"/><circle class="c" cx="${x}" cy="${y}" r="4.5"/>
          <text x="${right ? x + 10 : x - 10}" y="${y + 4}" text-anchor="${right ? "start" : "end"}">${esc(c.ciudad)}</text></g>`;
      }).join("");
    // los nombres muy juntos en Colombia se superponen: deja solo uno visible
    $$(".city", svg).forEach((g) => { if (["Pamplona", "Chinácota", "Arauca"].includes(g.querySelector("text").textContent)) g.querySelector("text").style.display = "none"; });
    const route = $(".route", svg);
    routeLen = route.getTotalLength();
    route.style.strokeDasharray = routeLen; route.style.strokeDashoffset = LIGHT ? 0 : routeLen;

    const showTip = (g) => {
      const c = cities[+g.dataset.k], box = svg.getBoundingClientRect(), circ = g.querySelector(".c");
      const cb = circ.getBoundingClientRect();
      tip.innerHTML = `<b>${esc(c.ciudad)} · ${esc(c.pais)}</b>` + c.ev.map((e) => `${e.anio} — ${esc(e.evento)}`).join("<br>");
      tip.style.left = (cb.left + cb.width / 2 - box.left) + "px"; tip.style.top = (cb.top - box.top) + "px"; tip.hidden = false;
    };
    $$(".city", svg).forEach((g) => {
      g.addEventListener("mouseenter", () => showTip(g));
      g.addEventListener("focus", () => showTip(g));
      g.addEventListener("mouseleave", () => (tip.hidden = true));
      g.addEventListener("blur", () => (tip.hidden = true));
      g.addEventListener("click", () => { selectCountry(g.dataset.pais); showTip(g); });
    });

    // píldoras por país + línea de tiempo
    const paises = ["Todos", "Chile", "Argentina", "Brasil", "Perú", "Colombia"];
    const box = $("[data-countries]");
    box.innerHTML = paises.map((p) => `<button type="button" data-p="${p}" aria-pressed="${p === "Todos"}">${p}<small>${p === "Todos" ? ruta.length : ruta.filter((r) => r.pais === p).length}</small></button>`).join("");
    box.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) selectCountry(b.dataset.p); });
    function selectCountry(p) {
      $$("button", box).forEach((b) => b.setAttribute("aria-pressed", b.dataset.p === p));
      $$(".city", svg).forEach((g) => { g.classList.toggle("dim", p !== "Todos" && g.dataset.pais !== p); g.classList.toggle("hot", g.dataset.pais === p); });
      const list = ruta.filter((r) => p === "Todos" || r.pais === p).slice().sort((a, b) => b.anio - a.anio);
      $("[data-timeline]").innerHTML = list.map((r, i) => `<li style="animation-delay:${i * 0.04}s"><span class="y">${r.anio}</span> · <span class="c">${esc(r.pais)}</span><span class="e">${esc(r.evento)}</span><span class="c">${esc(r.ciudad)}</span></li>`).join("");
    }
    selectCountry("Todos");
  }

  /* ---------- escenario del hero: obras que rotan solas ---------- */
  function buildStage(obras) {
    const box = $("[data-hero-stage]"), stage = $("[data-stage]"), cap = $("[data-stage-cap]"), dots = $("[data-stage-dots]");
    if (!box || !obras.length) return;
    const T = 6000, N = obras.length;
    box.style.setProperty("--t", T + "ms");
    const items = obras.map((p) => { const n = numOf(p), t = prettyTitle(p.title); return { n, t, r: ROMAN[n] || n, f: ficha(p.description), h: p.handle, alt: p.images[0] }; });
    stage.innerHTML = items.map((it, i) => `<figure class="st" data-i="${i}" data-pos="${i === 0 ? 0 : "x"}"${i === 0 ? ' style="--ar:.849"' : ""}>
      <img src="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/assets/obras/${esc(it.h)}.jpg?v=2" data-alt-src="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/tienda/${esc(it.alt)}" alt="${esc(it.t)}, obra ${it.r} de la serie Animal Interior" ${i < 3 || i === N - 1 ? "" : 'loading="lazy"'} decoding="async"></figure>`).join("");
    dots.innerHTML = items.map(() => "<i></i>").join("");
    const figs = $$(".st", stage), ds = $$("i", dots);
    figs.forEach((f) => {
      const im = f.firstElementChild;
      const fit = () => im.naturalWidth && f.style.setProperty("--ar", (im.naturalWidth / im.naturalHeight).toFixed(4));
      im.addEventListener("load", fit); if (im.complete) fit();
      im.addEventListener("error", () => { if (im.dataset.altSrc && im.src.indexOf(im.dataset.altSrc) < 0) im.src = im.dataset.altSrc; });
    });
    let cur = 0, timer = 0, paused = false, visible = true;
    const schedule = () => { clearTimeout(timer); if (!paused && visible && !LIGHT && root.classList.contains("ready")) timer = setTimeout(() => show(cur + 1), T); };
    function show(i, first) {
      cur = (i + N) % N;
      figs.forEach((f, k) => { let d = k - cur; if (d > N / 2) d -= N; if (d < -N / 2) d += N; f.dataset.pos = Math.abs(d) <= 2 ? d : "x"; });
      const it = items[cur];
      const paint = () => { cap.innerHTML = `<span class="n">N.º ${it.r} · Animal Interior</span><h3>${esc(it.t)}</h3><p>${esc(it.f)}</p>`; cap.classList.remove("swap"); };
      if (first || LIGHT) paint(); else { cap.classList.add("swap"); setTimeout(paint, 380); }
      ds.forEach((d) => d.classList.remove("on")); void dots.offsetWidth; ds[cur].classList.add("on");
      schedule();
    }
    stage.addEventListener("click", (e) => {
      const f = e.target.closest(".st"); if (!f) return;
      const pos = +f.dataset.pos;
      if (pos === 0) location.href = `https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/tienda/#/p/${items[+f.dataset.i].h}`; else if (!isNaN(pos)) show(+f.dataset.i);
    });
    $("[data-stage-prev]").addEventListener("click", () => show(cur - 1));
    $("[data-stage-next]").addEventListener("click", () => show(cur + 1));
    if (FINE) {
      box.addEventListener("mouseenter", () => { paused = true; box.classList.add("paused"); clearTimeout(timer); });
      box.addEventListener("mouseleave", () => { paused = false; box.classList.remove("paused"); show(cur); });
    }
    let start = null;
    stage.addEventListener("touchstart", (e) => {
      start = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null;
    }, { passive: true });
    stage.addEventListener("touchend", (e) => {
      if (!start || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - start[0], dy = e.changedTouches[0].clientY - start[1];
      start = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) show(cur + (dx < 0 ? 1 : -1));
    }, { passive: true });
    stage.addEventListener("touchcancel", () => { start = null; }, { passive: true });
    new IntersectionObserver((en) => { visible = en[0].isIntersecting; visible ? schedule() : clearTimeout(timer); }, { threshold: 0.25 }).observe(box);
    document.addEventListener("visibilitychange", () => { if (document.hidden) clearTimeout(timer); else schedule(); });
    show(0, true);
    onReady(schedule);
  }

  /* ---------- reflejo del vidrio que sigue al mouse ---------- */
  function setupSheen(els) {
    if (!FINE || LIGHT) return;
    els.forEach((el) => el.addEventListener("mousemove", (e) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", ((e.clientX - r.left) / r.width * 100).toFixed(1) + "%");
      el.style.setProperty("--my", ((e.clientY - r.top) / r.height * 100).toFixed(1) + "%");
    }));
  }

  /* ---------- cotizador ---------- */
  const form = $("[data-cotiza]");
  $$("[data-choice] button", form).forEach((b) => b.addEventListener("click", () => {
    $$("button", b.parentNode).forEach((x) => x.setAttribute("aria-pressed", x === b));
  }));
  const m2 = $("[data-m2]"), m2o = $("[data-m2-out]");
  const upd = () => (m2o.textContent = (+m2.value >= 300 ? "300+ " : m2.value + " ") + "m²");
  m2.addEventListener("input", upd); upd();
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const tipo = ($("[data-choice] [aria-pressed=true]", form) || {}).textContent || "";
    const txt = `Hola PEW1, quiero cotizar un proyecto.\n• Tipo: ${tipo}\n• Superficie aprox.: ${m2o.textContent}` +
      (f.get("ciudad") ? `\n• Ciudad: ${f.get("ciudad")}` : "") + (f.get("idea") ? `\n• Idea: ${f.get("idea")}` : "") +
      (f.get("nombre") ? `\nSoy ${f.get("nombre")}.` : "");
    window.open(wa(txt), "_blank", "noopener");
  });

  /* =================================================================
     Motion ligado al scroll (un solo bucle con requestAnimationFrame)
     ================================================================= */
  const nav = $("[data-nav]"), bar = $(".progress span");
  const hs = $("[data-hscroll]"), hsTrack = $("[data-hs-track]"), hsBar = $("[data-hs-bar]"), hsIdx = $("[data-hs-index]");
  const spyLinks = $$("[data-spy]");
  const spyTargets = spyLinks.map((a) => $(a.getAttribute("href")));
  let hsDist = 0, lastY = scrollY, ticking = false, hsTarget = 0, hsCur = -1, hsRaf = 0;
  function hsStep() {
    hsRaf = 0;
    if (hsCur < 0 || Math.abs(hsTarget - hsCur) > 0.3) hsCur = hsTarget;          // saltos grandes (menú, recarga): sin arrastre
    else hsCur += (hsTarget - hsCur) * 0.085;
    if (Math.abs(hsTarget - hsCur) < 0.0004) hsCur = hsTarget;
    const x = hsCur * hsDist;
    hsTrack.style.transform = `translate3d(${-x}px,0,0)`;
    hsBar.style.transform = `scaleX(${hsCur})`;
    lightUp(x, innerWidth * (innerWidth < 700 ? 0.5 : 0.24 + 0.5 * hsCur));
    if (hsCur !== hsTarget) hsRaf = requestAnimationFrame(hsStep);
  }
  // la obra más cercana al punto de foco se ilumina
  function lightUp(x, mid) {
    const obras = $$(".obra:not(.end)", hsTrack);
    let best = 0, bestD = 1e9;
    obras.forEach((o, i) => {
      const c = o.offsetLeft + o.offsetWidth / 2 - x, d = Math.abs(c - mid);
      const lit = clamp(1 - d / (innerWidth * 0.42), 0, 1);
      o.style.setProperty("--lit", (lit * lit * (3 - 2 * lit)).toFixed(3));
      if (d < bestD) { bestD = d; best = i; }
    });
    hsIdx.textContent = String(best + 1).padStart(2, "0");
  }
  // táctil: la sala se recorre con el dedo (scroll horizontal nativo), sin secuestrar el scroll de la página
  let nativeCenters = [];
  function layoutNative() {
    nativeCenters = $$(".obra:not(.end)", hsTrack).map(el => el.offsetLeft + el.offsetWidth / 2);
    paintNative();
  }
  function paintNative() {
    const x = hsTrack.scrollLeft, w = hsTrack.clientWidth, max = hsTrack.scrollWidth - w;
    const center = x + w / 2;
    let best = 0, d = Infinity;
    for (let i = 0; i < nativeCenters.length; i++) {
      const next = Math.abs(nativeCenters[i] - center);
      if (next < d) { d = next; best = i; }
    }
    hsBar.style.transform = `scaleX(${max > 0 ? x / max : 0})`;
    const count = String(best + 1).padStart(2, "0");
    if (count !== hsIdx.textContent) hsIdx.textContent = count;
  }
  if ("ResizeObserver" in window) new ResizeObserver(() => {
    if (hs.classList.contains("native")) layoutNative();
  }).observe(hsTrack);
  let nRaf = 0;
  hsTrack.addEventListener("scroll", () => {
    if (!hs.classList.contains("native") || nRaf) return;
    nRaf = requestAnimationFrame(() => {
      nRaf = 0;
      paintNative();
    });
  }, { passive: true });

  function layout() {
    if (motion.matches) {
      hs.classList.add("native"); hs.style.height = ""; hsDist = 0;
      if (hsRaf) { cancelAnimationFrame(hsRaf); hsRaf = 0; }
      layoutNative(); return;
    }
    hs.classList.remove("native");
    hsDist = Math.max(0, hsTrack.scrollWidth - innerWidth);
    hs.style.height = (innerHeight + hsDist) + "px";
    onScroll(); hsCur = -1; if (!hsRaf) hsRaf = requestAnimationFrame(hsStep);
  }
  addEventListener("resize", () => { clearTimeout(layout._t); layout._t = setTimeout(layout, 120); });
  addEventListener("load", layout);

  function onScroll() {
    ticking = false;
    const y = scrollY, vh = innerHeight;
    bar.style.transform = `scaleX(${clamp(y / Math.max(1, document.documentElement.scrollHeight - vh), 0, 1)})`;
    // En móvil, solo la barra de lectura: nada cambia la geometría ni pinta filtros al arrastrar.
    if (motion.matches) return;
    if (menu.hidden) nav.classList.toggle("hide", y > lastY + 4 && y > 400);
    if (y < lastY - 4) nav.classList.remove("hide");
    lastY = y;

    // obras: scroll vertical -> recorrido por la sala (con inercia suave)
    if (hsDist > 0) { hsTarget = clamp((y - hs.offsetTop) / hsDist, 0, 1); if (!hsRaf) hsRaf = requestAnimationFrame(hsStep); }

    // tarjetas apiladas: la de abajo empuja y achica a la anterior
    const cards = $$(".stack-card");
    cards.forEach((c, i) => {
      const next = cards[i + 1], img = c.firstElementChild;
      const r = c.getBoundingClientRect();
      img.style.transform = `scale(${1.08 - clamp(1 - r.top / vh, 0, 1) * 0.06})`;
      if (!next) return;
      const p = clamp(1 - (next.getBoundingClientRect().top - r.top) / vh, 0, 1);
      c.style.transform = `scale(${1 - p * 0.07})`;
      c.style.filter = `brightness(${1 - p * 0.45})`;
    });

    // parallax suave
    $$("[data-speed]").forEach((el) => {
      const r = el.getBoundingClientRect(), mid = r.top + r.height / 2 - vh / 2;
      el.style.transform = `translate3d(0,${mid * +el.dataset.speed}px,0)`;
    });

    // ruta: el trazo se dibuja al recorrer la sección
    const route = $(".route");
    if (route && routeLen && !LIGHT) {
      const r = $("[data-map]").getBoundingClientRect();
      const p = clamp((vh - r.top) / (vh * 0.9 + r.height * 0.4), 0, 1);
      route.style.strokeDashoffset = routeLen * (1 - p);
    }

    // sección activa en el menú
    let on = -1;
    spyTargets.forEach((t, i) => { if (t && t.getBoundingClientRect().top < vh * 0.4) on = i; });
    spyLinks.forEach((a, i) => a.classList.toggle("on", i === on));
  }
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  layout();
})();
