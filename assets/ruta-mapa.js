/* PEW1 — sección Ruta: mapa interactivo con cada parada, su mural y su encuentro.
   Datos: primero la ruta publicada desde ANIMA STUDIO (bucket público «ruta» del
   Supabase de la tienda); si no existe o falla, /data/ruta.json del repo. Mapa con Leaflet (copia local en /assets/vendor/leaflet/)
   y teselas de OpenStreetMap. Si el mapa no carga, la tarjeta y la cronología
   siguen funcionando. */
(() => {
  "use strict";
  const root = document.querySelector("[data-rt]");
  if (!root) return;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const QUIET = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const WIDE = () => matchMedia("(min-width: 961px)").matches;
  const PAISES_BASE = ["Chile", "Argentina", "Brasil", "Perú", "Colombia"];
  let PAISES = PAISES_BASE.slice();
  const pad2 = (n) => String(n).padStart(2, "0");
  const CONSOLA = "https://sraphjbllkxhuuzydfkb.supabase.co/storage/v1/object/public/ruta/";
  // Foto del portafolio (nombre) o foto subida desde STUDIO (dirección del bucket «ruta»).
  const photo = (img, sm) => (String(img).indexOf(CONSOLA + "fotos/") === 0
    ? (sm ? String(img).replace(/\.jpg$/, "-sm.jpg") : String(img))
    : `/assets/portafolio/${sm ? "sm/" : ""}${img}.jpg`);
  const httpsOnly = (u) => (/^https:\/\//i.test(String(u || "")) ? String(u) : "");

  let D, stops = [], order = [], cur = -1, curEv = 0, pais = "Todos";
  let map = null, L = null, markers = {}, arcs = {}, playing = false, timer = 0, picked = false;

  const valida = (d) => d && Array.isArray(d.paradas) && d.paradas.length && d.casa;
  const local = () => fetch("/data/ruta.json", { cache: "no-cache" }).then((r) => r.json());
  fetch(CONSOLA + "ruta.json?m=" + Math.floor(Date.now() / 60000), { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null)
    .then((d) => (valida(d) ? d : local()))
    .then(init).catch(() => { root.classList.add("rt-off"); });

  function init(data) {
    D = data;
    const extra = [...new Set(data.paradas.map((p) => p.pais))].filter((p) => !PAISES_BASE.includes(p));
    PAISES = PAISES_BASE.filter((p) => data.paradas.some((x) => x.pais === p)).concat(extra);
    stops = data.paradas.map((p) => {
      const ev = p.eventos.slice().sort((a, b) => a.anio - b.anio);
      const fotos = (p.fotos || []).slice();
      ev.forEach((e) => e.foto && fotos.push(e.foto));
      return Object.assign({}, p, { eventos: ev, primero: ev[0].anio, todasFotos: fotos });
    }).sort((a, b) => a.primero - b.primero || a.ciudad.localeCompare(b.ciudad));
    stops.forEach((s, i) => (s.n = i + 1));
    buildStats(); buildPills(); buildLine(); setOrder();
    const start = stops.findIndex((s) => s.id === "aguaytia");
    select(start > -1 ? start : stops.length - 1, { quiet: true, fly: false, scroll: false });
    lazyMap();
    $("[data-rt-prev]").onclick = () => { stop(); step(-1); };
    $("[data-rt-next]").onclick = () => { stop(); step(1); };
    $("[data-rt-play]").onclick = () => (playing ? stop() : play());
    bindViewer();
  }

  /* ---------- números ---------- */
  function buildStats() {
    const keys = new Set();
    stops.forEach((s) => s.eventos.forEach((e) => keys.add(e.anio + "|" + e.nombre)));
    (D.enLinea || []).forEach((e) => keys.add(e.anio + "|" + e.nombre));
    const paises = new Set(stops.map((s) => s.pais));
    const ciudades = stops.filter((s) => !s.zona).length;
    const desde = Math.min(...stops.map((s) => s.primero));
    const items = [[paises.size, "países"], [ciudades, "ciudades"], [keys.size, "encuentros y murales"], [new Date().getFullYear() - desde, "años en ruta"]];
    $("[data-rt-stats]").innerHTML = items.map(([n, t]) => `<li><b data-n="${n}">${n}</b><span>${t}</span></li>`).join("");
    if (QUIET || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return; io.disconnect();
      $$("[data-rt-stats] b").forEach((b) => { const n = +b.dataset.n, t0 = performance.now(); const tick = (t) => { const k = Math.min(1, (t - t0) / 1100); b.textContent = Math.round(n * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    }), { threshold: 0.4 });
    io.observe($("[data-rt-stats]"));
  }

  /* ---------- filtro por país ---------- */
  function buildPills() {
    const count = (p) => { const k = new Set(); stops.forEach((s) => { if (p === "Todos" || s.pais === p) s.eventos.forEach((e) => k.add(e.anio + "|" + e.nombre)); }); return k.size; };
    const box = $("[data-rt-pills]");
    box.innerHTML = ["Todos"].concat(PAISES).map((p) => `<button type="button" data-p="${esc(p)}" aria-pressed="${p === "Todos"}">${esc(p)}<small>${count(p)}</small></button>`).join("");
    box.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; stop(); setPais(b.dataset.p); });
  }
  function setPais(p) {
    pais = p;
    $$("[data-rt-pills] button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.p === p));
    setOrder();
    $$("[data-rt-line] li[data-s]").forEach((li) => li.classList.toggle("dim", p !== "Todos" && stops[+li.dataset.s].pais !== p));
    Object.keys(markers).forEach((id) => { const s = stops.find((x) => x.id === id); const el = markers[id].getElement(); if (el) el.classList.toggle("dim", p !== "Todos" && s.pais !== p); });
    if (p === "Todos") { fitAll(); return; }
    select(order[0], { fly: false });
    if (map) { const b = L.latLngBounds(order.map((i) => [stops[i].lat, stops[i].lon])); map.flyToBounds(b.pad(0.35), boundsOpts(7)); }
  }
  function setOrder() { order = stops.map((s, i) => i).filter((i) => pais === "Todos" || stops[i].pais === pais); }

  /* ---------- cronología ---------- */
  function buildLine() {
    const list = [];
    const seen = new Set();
    stops.forEach((s, si) => s.eventos.forEach((e, ei) => { const k = e.anio + "|" + e.nombre; if (seen.has(k)) return; seen.add(k); list.push({ e, si, ei, s }); }));
    (D.enLinea || []).forEach((e) => list.push({ e, online: true }));
    list.sort((a, b) => a.e.anio - b.e.anio);
    $("[data-rt-line]").innerHTML = list.map((x) => x.online
      ? (httpsOnly(x.e.enlace)
        ? `<li class="online"><a href="${esc(httpsOnly(x.e.enlace))}" target="_blank" rel="noopener"><span class="y">${x.e.anio}</span><span class="e">${esc(x.e.nombre)}</span><span class="c">En línea · ${esc(x.e.pais)}</span></a></li>`
        : `<li class="online"><span class="y">${x.e.anio}</span><span class="e">${esc(x.e.nombre)}</span><span class="c">En línea · ${esc(x.e.pais)}</span></li>`)
      : `<li data-s="${x.si}" data-e="${x.ei}"><button type="button"><span class="y">${x.e.anio}</span><span class="e">${esc(x.e.nombre)}</span><span class="c">${esc(x.s.region || x.s.ciudad)} · ${esc(x.s.pais)}</span></button></li>`).join("");
    $("[data-rt-line]").addEventListener("click", (ev) => {
      const li = ev.target.closest("li[data-s]"); if (!li) return;
      stop(); select(+li.dataset.s, { ev: +li.dataset.e, scroll: true });
    });
  }

  /* ---------- tarjeta ---------- */
  function select(i, o = {}) {
    if (i < 0 || !stops[i]) return;
    const changed = i !== cur;
    cur = i; curEv = o.ev != null ? o.ev : (changed ? stops[i].eventos.length - 1 : curEv);
    renderCard(o.quiet);
    $$("[data-rt-line] li[data-s]").forEach((li) => li.classList.toggle("on", +li.dataset.s === i));
    const on = $(`[data-rt-line] li[data-s="${i}"][data-e="${curEv}"]`) || $(`[data-rt-line] li[data-s="${i}"]`);
    if (on && o.scroll !== false) { const line = $("[data-rt-line]"); line.scrollTo({ left: on.offsetLeft - line.clientWidth / 2 + on.clientWidth / 2, behavior: QUIET ? "auto" : "smooth" }); }
    highlight();
    if (!o.quiet) picked = true;
    if (map && o.fly !== false) flyToStop(stops[i]);
    if (o.scroll && !WIDE()) $("[data-rt-card]").scrollIntoView({ behavior: QUIET ? "auto" : "smooth", block: "nearest" });
  }
  function step(d) {
    if (!order.length) return;
    let k = order.indexOf(cur); k = k < 0 ? 0 : (k + d + order.length) % order.length;
    select(order[k]);
  }
  function fotoActual(s) {
    const e = s.eventos[curEv];
    return (e && e.foto) || s.todasFotos[0] || null;
  }
  function renderCard(quiet) {
    const s = stops[cur], e = s.eventos[curEv] || s.eventos[0], f = fotoActual(s), card = $("[data-rt-card]");
    const gm = `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lon}`;
    const lugar = s.region ? `${s.region}, ${s.pais}` : (s.zona ? `Región de ${s.ciudad}, ${s.pais}` : s.pais);
    card.innerHTML = `
      <div class="rt-photo${f ? "" : " empty"}">
        ${f ? `<button type="button" class="rt-ph" data-rt-open="${esc(f.img)}" aria-label="Ver foto grande: ${esc(f.titulo)}"><img src="${photo(f.img, true)}" data-full="${photo(f.img)}" alt="${esc(f.titulo)}, mural en ${esc(s.ciudad)}" decoding="async"><span class="rt-zoom">Ver mural</span></button>`
          : `<div class="rt-ph-empty"><b>${e.anio}</b><span>${esc(s.ciudad)}</span></div>`}
      </div>
      <div class="rt-body">
        <p class="rt-k">Parada ${pad2(s.n)} / ${pad2(stops.length)} · ${esc(s.pais)}${s.casa ? " · casa" : ""}</p>
        <h3>${esc(s.ciudad)}</h3>
        <p class="rt-where">${esc(lugar)}</p>
        ${s.todasFotos.length > 1 ? `<div class="rt-thumbs">${s.todasFotos.map((t) => `<button type="button" data-rt-thumb="${esc(t.img)}" aria-label="${esc(t.titulo)}" class="${f && t.img === f.img ? "on" : ""}"><img src="${photo(t.img, true)}" alt="" loading="lazy"></button>`).join("")}</div>` : ""}
        <ul class="rt-evs">${s.eventos.map((x, k) => `<li class="${k === curEv ? "on" : ""}"><button type="button" data-rt-ev="${k}"><span class="y">${x.anio}</span><span class="e">${esc(x.nombre)}</span><span class="t">${esc(x.tipo || "")}</span></button></li>`).join("")}</ul>
        ${f ? "" : `<p class="rt-note">Foto del mural en camino.</p>`}
        <div class="rt-actions">
          ${f ? `<button type="button" class="btn" data-rt-open="${esc(f.img)}">Ver mural</button>` : ""}
          ${httpsOnly(e.enlace) ? `<a class="btn ghost" href="${esc(httpsOnly(e.enlace))}" target="_blank" rel="noopener">Ver evento</a>` : ""}
          <a class="btn ghost" href="${gm}" target="_blank" rel="noopener">Cómo llegar</a>
        </div>
      </div>`;
    if (!quiet && !QUIET) { card.classList.remove("in"); void card.offsetWidth; card.classList.add("in"); }
    card.onclick = (ev) => {
      const o = ev.target.closest("[data-rt-open]"); if (o) { stop(); openViewer(o.dataset.rtOpen); return; }
      const t = ev.target.closest("[data-rt-thumb]");
      if (t) { stop(); const k = s.eventos.findIndex((x) => x.foto && x.foto.img === t.dataset.rtThumb); if (k > -1) curEv = k; else swapPhoto(s.todasFotos.find((x) => x.img === t.dataset.rtThumb)); if (k > -1) renderCard(true); return; }
      const b = ev.target.closest("[data-rt-ev]"); if (b) { stop(); curEv = +b.dataset.rtEv; renderCard(true); $$("[data-rt-line] li[data-s]").forEach((li) => li.classList.toggle("on", +li.dataset.s === cur)); }
    };
  }
  function swapPhoto(f) {
    if (!f) return;
    const card = $("[data-rt-card]"), img = $(".rt-ph img", card);
    if (img) { img.src = photo(f.img, true); img.alt = f.titulo; $$("[data-rt-open]", card).forEach((b) => (b.dataset.rtOpen = f.img)); }
    $$("[data-rt-thumb]", card).forEach((b) => b.classList.toggle("on", b.dataset.rtThumb === f.img));
  }

  /* ---------- recorrido automático ---------- */
  function play() {
    playing = true; const b = $("[data-rt-play]"); b.setAttribute("aria-pressed", "true"); b.firstElementChild.textContent = "Pausar recorrido";
    const k = order.indexOf(cur);
    if (!picked || k === order.length - 1 || k < 0) select(order[0]); else step(1);
    timer = setInterval(() => { if (order.indexOf(cur) === order.length - 1) { stop(); return; } step(1); }, QUIET ? 5000 : 4200);
  }
  function stop() {
    if (!playing) return;
    playing = false; clearInterval(timer); const b = $("[data-rt-play]"); b.setAttribute("aria-pressed", "false"); b.firstElementChild.textContent = "Recorrer la ruta";
  }

  /* ---------- visor de fotos ---------- */
  function bindViewer() {
    const v = $("[data-rt-viewer]");
    const close = () => { v.hidden = true; document.body.style.overflow = ""; if (v._back) v._back.focus(); };
    $("[data-rt-close]").onclick = close;
    v.addEventListener("click", (e) => { if (e.target === v) close(); });
    addEventListener("keydown", (e) => { if (!v.hidden && e.key === "Escape") close(); });
  }
  function openViewer(img) {
    const s = stops[cur], f = s.todasFotos.find((x) => x.img === img) || { img, titulo: "" };
    const ev = s.eventos.find((x) => x.foto && x.foto.img === img);
    const v = $("[data-rt-viewer]"), im = $("[data-rt-vimg]");
    v._back = document.activeElement;
    im.src = photo(f.img, true); im.alt = f.titulo;
    const full = new Image(); full.onload = () => { if (im.alt === f.titulo) im.src = full.src; }; full.src = photo(f.img);
    $("[data-rt-vcap]").innerHTML = `<b>${esc(f.titulo)}</b><span>${[s.region || s.ciudad, s.pais, ev ? ev.anio : ""].filter(Boolean).map(esc).join(" · ")}</span>`;
    v.hidden = false; document.body.style.overflow = "hidden"; $("[data-rt-close]").focus();
  }

  /* ---------- mapa ---------- */
  function lazyMap() {
    const el = $("[data-rt-map]");
    const go = () => loadLeaflet().then(buildMap).catch(() => root.classList.add("rt-nomap"));
    if (!("IntersectionObserver" in window)) return go();
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: "700px 0px" });
    io.observe(el);
  }
  function loadLeaflet() {
    if (window.L && window.L.map) return Promise.resolve(window.L);
    return new Promise((ok, ko) => {
      const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "/assets/vendor/leaflet/leaflet.css"; document.head.appendChild(css);
      const js = document.createElement("script"); js.src = "/assets/vendor/leaflet/leaflet.js"; js.onload = () => ok(window.L); js.onerror = ko; document.head.appendChild(js);
    });
  }
  function boundsOpts(maxZoom) {
    const card = $("[data-rt-card]"), w = WIDE() ? card.offsetWidth + 70 : 30;
    return { paddingTopLeft: [50, 14], paddingBottomRight: [w, 14], maxZoom, duration: QUIET ? 0 : 1.1, animate: !QUIET };
  }
  function fitAll() {
    if (!map) return;
    map.flyToBounds(L.latLngBounds(stops.map((s) => [s.lat, s.lon])), boundsOpts(5));
  }
  function flyToStop(s) {
    const zoom = Math.min(Math.max(map.getZoom(), s.zona ? 6 : 7), 8);
    let target = L.latLng(s.lat, s.lon);
    if (WIDE()) { const px = map.project(target, zoom).add([($("[data-rt-card]").offsetWidth + 40) / 2, 0]); target = map.unproject(px, zoom); }
    if (QUIET) map.setView(target, zoom, { animate: false }); else map.flyTo(target, zoom, { duration: 1.25 });
  }
  function curve(a, b) {
    // arco suave entre dos puntos (en grados), hacia el oeste del trazo
    const pts = [], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1];
    const cx = mx - dy * 0.18, cy = my + dx * 0.18;
    for (let t = 0; t <= 1.0001; t += 0.04) pts.push([(1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * cx + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * cy + t * t * b[1]]);
    return pts;
  }
  function buildMap(Leaf) {
    L = Leaf;
    const el = $("[data-rt-map]");
    map = L.map(el, { zoomControl: false, scrollWheelZoom: false, zoomSnap: 1, minZoom: 3, maxZoom: 13, worldCopyJump: false, maxBounds: [[-62, -120], [22, -20]], maxBoundsViscosity: 0.8, tap: true, dragging: true });
    L.control.zoom({ position: "topright", zoomInTitle: "Acercar", zoomOutTitle: "Alejar" }).addTo(map);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    }).addTo(map);
    map.attributionControl.setPrefix(false);
    map.fitBounds(L.latLngBounds(stops.map((s) => [s.lat, s.lon])), Object.assign(boundsOpts(5), { animate: false }));

    // ruedita: solo después de tocar el mapa, para no atrapar el scroll de la página
    const hint = $("[data-rt-hint]");
    map.on("click focus", () => { map.scrollWheelZoom.enable(); hint.classList.add("gone"); });
    el.addEventListener("mouseleave", () => map.scrollWheelZoom.disable());
    map.on("dragstart zoomstart", () => hint.classList.add("gone"));
    map.on("dragstart", stop);

    // arcos desde casa (Concepción) a cada parada
    const home = [D.casa.lat, D.casa.lon];
    stops.forEach((s) => {
      if (s.casa) return;
      arcs[s.id] = L.polyline(curve(home, [s.lat, s.lon]), { className: "rt-arc", interactive: false, smoothFactor: 1 }).addTo(map);
    });
    drawArcs();

    // marcadores
    stops.forEach((s, i) => {
      const cls = "rt-pin" + (s.zona ? " zona" : "") + (s.casa ? " casa" : "");
      const icon = L.divIcon({ className: "rt-pin-wrap", iconSize: [34, 34], iconAnchor: [17, 17], html: `<span class="${cls}"><i></i><b>${s.n}</b></span>` });
      const m = L.marker([s.lat, s.lon], { icon, keyboard: true, title: `${s.ciudad}, ${s.pais}`, alt: `${s.ciudad}, ${s.pais}`, riseOnHover: true, zIndexOffset: s.zona ? -100 : 0 }).addTo(map);
      m.bindTooltip(`<b>${esc(s.ciudad)}</b> ${s.eventos.map((e) => e.anio).join(" · ")}`, { direction: "right", offset: [14, 0], className: "rt-tip", permanent: false });
      m.on("click", () => { stop(); select(i); });
      markers[s.id] = m;
      const el2 = m.getElement(); if (el2) el2.setAttribute("aria-label", `Parada ${s.n}: ${s.region || s.ciudad}, ${s.pais}`);
    });
    const zcls = () => el.classList.toggle("rt-near", map.getZoom() >= 6);
    map.on("zoomend", zcls); zcls();
    highlight();
    root.classList.add("rt-ready");
    // si el visitante ya eligió algo antes de que cargue el mapa, ir ahí
    if (picked) flyToStop(stops[cur]);
  }
  function drawArcs() {
    const list = Object.keys(arcs).map((id) => arcs[id]);
    if (QUIET) return;
    const run = () => list.forEach((a, k) => {
      const p = a.getElement(); if (!p) return;
      const len = p.getTotalLength(); p.style.strokeDasharray = len; p.style.strokeDashoffset = len;
      p.getBoundingClientRect();
      p.style.transition = `stroke-dashoffset 1.4s cubic-bezier(.2,.7,.2,1) ${k * 0.09}s`; p.style.strokeDashoffset = 0;
      setTimeout(() => { p.style.transition = ""; p.style.strokeDasharray = ""; p.style.strokeDashoffset = ""; }, 1500 + k * 90);
    });
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); run(); } }, { threshold: 0.35 });
    io.observe($("[data-rt-map]"));
  }
  function highlight() {
    if (!map) return;
    const s = stops[cur];
    Object.keys(arcs).forEach((id) => { const p = arcs[id].getElement(); if (p) p.classList.toggle("on", id === s.id); });
    Object.keys(markers).forEach((id) => { const e = markers[id].getElement(); if (e) e.classList.toggle("on", id === s.id); });
    if (arcs[s.id]) arcs[s.id].bringToFront();
  }
})();
