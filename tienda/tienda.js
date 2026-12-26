/* Tienda SARK · PEW1 — catálogo estático + carrito local + pago con Mercado Pago (Checkout Pro).
   Los precios que se muestran aquí son informativos: el servidor recalcula todo con su propia
   copia del catálogo antes de crear el cobro, así que nadie puede cambiarlos desde el navegador. */
(function () {
  "use strict";
  const CFG = window.TIENDA_CONFIG || {};
  const INT = window.TIENDA_INTERNACIONAL;
  const ENVIO = CFG.envio || { chile: 4990, gratisDesde: 50000 };
  const app = document.getElementById("app");
  const CART_KEY = "pew1_carrito_v1";
  const PRINTS = "fine-art-print";
  const STREET = new Set(["pew1-street-wear","siz-street-wear","personalizadas"]);
  const tieneEnvioIntlGratis = (p) => p.collection === "originals" || p.collection === "acuarelas";
  const textoEnvioIntl = (p) => tieneEnvioIntlGratis(p) ? "Envío internacional gratis. Coordinamos la entrega según tu destino." : "Envío internacional por coordinar.";
  let CAT = null, stockFase = "verificando";
  let focoPrints = false, refrescarFicha = null;

  // Lunes 21, 23:59:59 en Chile continental; el martes queda fuera.
  // Cierra el despacho exprés navideño, no la promoción de primera compra.
  const NAVIDAD_CIERRE = Date.parse("2026-12-22T00:00:00-03:00");
  const navidadActiva = () => Date.now() < NAVIDAD_CIERRE;
  const avisoNavidad = document.getElementById("navidad-express");
  const avisoEnvio = document.querySelector("[data-envio-aviso]");
  const relojNavidad = document.getElementById("navidad-reloj");
  function actualizarNavidad() {
    const segundos = Math.ceil((NAVIDAD_CIERRE - Date.now()) / 1000);
    if (segundos <= 0) {
      avisoNavidad.hidden = true;
      const promo = document.querySelector("[data-print-promo]");
      if (promo) promo.hidden = true;
      clearInterval(intervaloNavidad);
      return;
    }
    const partes = [Math.floor(segundos / 86400), Math.floor(segundos / 3600) % 24,
      Math.floor(segundos / 60) % 60, segundos % 60].map(v => String(v).padStart(2, "0"));
    relojNavidad.textContent = partes[0] + "d " + partes.slice(1).join(":");
    avisoNavidad.hidden = false;
  }
  let intervaloNavidad;
  if (avisoNavidad && relojNavidad) {
    actualizarNavidad();
    if (navidadActiva()) intervaloNavidad = setInterval(actualizarNavidad, 1000);
  }


  const REGIONES = ["Arica y Parinacota", "Tarapacá", "Antofagasta", "Atacama", "Coquimbo", "Valparaíso",
    "Metropolitana de Santiago", "Libertador General Bernardo O'Higgins", "Maule", "Ñuble", "Biobío",
    "La Araucanía", "Los Ríos", "Los Lagos", "Aysén del General Carlos Ibáñez del Campo",
    "Magallanes y de la Antártica Chilena"];

  // ---------- utilidades ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clp = (n) => "$" + Math.round(n).toLocaleString("es-CL");
  // Solo vitrina. Los cálculos, cupones y órdenes siguen usando CLP originales.
  const precioVitrina = (n, desde = false) => {
    const base = (desde ? "Desde " : "") + clp(n);
    if (!Number.isSafeInteger(n) || n < 0) return base;
    return `<span class="fx-precio" data-fx-clp="${n}" data-fx-desde="${desde ? 1 : 0}"><span data-fx-valor hidden></span><span data-fx-base>${base}<small data-fx-sufijo hidden> CLP</small></span></span>`;
  };
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));
  const prettyTitle = (t) => {
    // Títulos de Shopify en MAYÚSCULAS -> "Hoodie Siz «Mano Graffiti»"
    if (t !== t.toUpperCase()) return t;
    return t.toLowerCase().replace(/(^|[\s"«(—-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
      .replace(/\bPew1\b/g, "PEW1").replace(/\bSiz\b/g, "SIZ").replace(/"\s*([^"]+?)\s*"/g, "«$1»");
  };

  function toast(html) {
    const t = $("[data-toast]");
    t.innerHTML = html;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (t.hidden = true), 3200);
  }

  // ---------- medición (assets/tracking.js; no hace nada si no hay IDs) ----------
  const track = (ev, d) => { try { if (window.pew1Track) window.pew1Track(ev, d); } catch (e) {} };
  const itemDe = (p, v, q) => ({ id: v.id, name: prettyTitle(p.title), category: p.collection, variant: v.title || undefined, price: v.price, quantity: q || 1 });

  // ---------- carrito ----------
  const cart = {
    read() { try { return JSON.parse(localStorage.getItem(CART_KEY)) || []; } catch (e) { return []; } },
    write(items) { localStorage.setItem(CART_KEY, JSON.stringify(items)); cart.badge(); },
    add(variantId, qty) {
      const items = cart.read();
      const it = items.find((i) => i.v === variantId);
      const max = maxQty(variantId);
      if (it) it.q = Math.min(it.q + qty, max); else items.push({ v: variantId, q: Math.min(qty, max) });
      cart.write(items);
    },
    set(variantId, qty) {
      let items = cart.read();
      if (qty <= 0) items = items.filter((i) => i.v !== variantId);
      else items.forEach((i) => { if (i.v === variantId) i.q = Math.min(qty, maxQty(variantId)); });
      cart.write(items);
    },
    clear() { cart.write([]); },
    lines() {
      return cart.read().map((i) => {
        const f = findVariant(i.v);
        return f ? { ...f, q: i.q } : null;
      }).filter(Boolean);
    },
    badge() {
      const n = cart.read().reduce((a, i) => a + i.q, 0);
      $$("[data-count]").forEach((el) => (el.textContent = n));
    },
  };

  function findVariant(vid) {
    for (const p of CAT.products) {
      const v = p.variants.find((x) => x.id === vid);
      if (v) return { p, v };
    }
    return null;
  }
  function maxQty(vid) {
    const f = findVariant(vid);
    if (!f) return 0;
    if (f.p.requiresLiveStock) return !soloConsulta(f.p) && !estadoOriginal(f.p) && stockFase === "listo" && PAGO_ACTIVO === true && f.v.stock === 1 ? 1 : 0;
    return f.v.stock == null ? 20 : f.v.stock;
  }
  // modo de cada colección: "venta" (carrito + Mercado Pago), "cotizar" (obra única, precio a consultar)
  // o "proximamente" (se muestra, pero aún no se vende).
  const modo = (p) => { const c = CAT.collections.find((x) => x.handle === p.collection); return (c && c.modo) || "venta"; };
  const soloConsulta = (p) => p.requiresLiveStock === true && CAT.collections.find(c => c.handle === p.collection)?.checkoutVerified !== true;
  const vendible = (p) => !STREET.has(p.collection) && modo(p) === "venta" && !soloConsulta(p);
  const animalOriginal = (p) => p.collection === "originals";
  const estadoOriginal = (p) => p.tags?.includes("estado:vendida") ? "Vendida" : p.tags?.includes("estado:reservada") ? "Reservada" : "";
  const piezaUnica = (p) => p.unique === true || p.collection === "originals";
  const rutaColeccion = (c) => c.parent ? `#/c/${esc(c.parent)}/${esc(c.handle)}` : `#/c/${esc(c.handle)}`;
  const WA = (txt) => `https://wa.me/${esc(CFG.whatsapp || "56935733021")}?text=${encodeURIComponent(txt)}`;

  // Navegadores dentro de Instagram, Facebook, Messenger o Threads: a veces no dejan conectar
  // con el servicio de pago ("Failed to fetch"). Se ofrece abrir el mismo carrito en el navegador.
  const UA = navigator.userAgent || "";
  const enAppSocial = /iab=1/.test(location.search) || /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Messenger|Barcelona|Threads/i.test(UA);
  const esAndroid = /Android/i.test(UA);
  const errorDeRed = (e) => e instanceof TypeError || /failed to fetch|load failed|networkerror|network request failed/i.test(String(e && e.message));
  // Enlace a este mismo carrito (sirve en otro navegador, que no comparte el carrito guardado).
  function urlCarrito() {
    const c = cart.read().filter((i) => /^[A-Za-z0-9_-]{1,30}$/.test(i.v) && i.q > 0).slice(0, 30)
      .map((i) => i.v + ":" + i.q).join(",");
    return `https://${location.host}/tienda/?abrir=carrito${c ? "&c=" + encodeURIComponent(c) : ""}`;
  }
  function urlNavegador() {
    const u = new URL(urlCarrito());
    if (!esAndroid) return u.href;
    return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;S.browser_fallback_url=${encodeURIComponent(u.href)};end`;
  }
  function textoPedidoWA() {
    const lines = cart.lines(), t = totals(lines);
    return "Hola PEW1, quiero comprar en la tienda y no pude pagar con Mercado Pago:\n" + lines.map((l) =>
      `• ${prettyTitle(l.p.title)}${l.v.title ? " (" + l.v.title + ")" : ""} x${l.q} — ${clp(l.v.price * l.q)}`).join("\n") +
      `\nTotal: ${clp(t.total)}`;
  }
  // Opciones cuando el pago no puede salir desde este navegador.
  function opcionesOtroNavegador() {
    const abrir = esAndroid
      ? `<a class="btn ghost" href="${esc(urlNavegador())}" data-abrir-navegador>Abrir en el navegador</a>`
      : `<button class="btn ghost" type="button" data-copiar-carrito>Copiar enlace del carrito</button>`;
    const paso = esAndroid ? "" : `<span class="iab-paso">Toca <b>···</b> arriba a la derecha y elige <b>Abrir en el navegador externo</b>, o copia el enlace y pégalo en Safari.</span>`;
    return `<span class="iab-opciones">${abrir} <a class="btn ghost" href="${WA(textoPedidoWA())}" target="_blank" rel="noopener">Enviar pedido por WhatsApp</a>${paso}</span>`;
  }
  function activarOpcionesOtroNavegador(root) {
    const b = root && root.querySelector("[data-copiar-carrito]");
    if (b) b.onclick = async () => {
      try { await navigator.clipboard.writeText(urlCarrito()); b.textContent = "Enlace copiado"; }
      catch (_) { prompt("Copia este enlace y ábrelo en tu navegador:", urlCarrito()); }
    };
  }
  const inStock = (v) => v.stock == null || v.stock > 0;
  const productAvailable = (p) => p.variants.some(inStock);
  const minPrice = (p) => Math.min(...p.variants.map((v) => v.price));
  const cover = (p) => p.images[0] || (p.variants.find((v) => v.image) || {}).image || "";

  // Cupón de bienvenida (30% en la primera compra). La base lo valida y calcula el valor final.
  const CUPONES = { BIENVENIDA30: 30 };
  const codigoSeguro = c => /^[A-Z0-9_-]{3,30}$/.test(c);
  const CLAVE_PRIVADA = "pew1_cupon_sesion";
  const recobrarPrivado = () => {
    try {
      const c = sessionStorage.getItem(CLAVE_PRIVADA) || "";
      return codigoSeguro(c) && !CUPONES[c] ? c : "";
    } catch (_) { return ""; }
  };
  const promo = { codigo: recobrarPrivado(), revision: null, cotizacion: null, mensaje: "" };
  const erroresCupon = new Set(["CUPON_INVALIDO", "CUPON_USADO", "CUPON_VENCIDO", "CUPON_EXPIRADO", "CUPON_INACTIVO"]);
  const cuponPublico = () => { try { const c = (localStorage.getItem("pew1_cupon") || "").toUpperCase(); return CUPONES[c] ? c : ""; } catch (_) { return ""; } };
  const aceptaBienvenida = (lines=cart.lines()) => lines.some(l => !l.p.requiresLiveStock);
  const cuponActual = () => promo.codigo || (aceptaBienvenida() ? cuponPublico() : "");
  const itemsPago = () => cart.read().map(i => ({ variantId: i.v, cantidad: i.q }));
  const claveItems = src => JSON.stringify(src.map(i => [String(i.variantId), i.cantidad]).sort((a,b) => a[0].localeCompare(b[0])));
  const cotizacionActual = () => promo.codigo && promo.cotizacion?.key === claveItems(itemsPago()) ? promo.cotizacion.resumen : null;
  const guardarPrivado = c => {
    promo.codigo = c;
    try { if (c) sessionStorage.setItem(CLAVE_PRIVADA, c); else sessionStorage.removeItem(CLAVE_PRIVADA); } catch (_) {}
  };
  function quitarCupon() {
    guardarPrivado("");
    promo.revision = promo.cotizacion = null;
    promo.mensaje = "";
    try { localStorage.removeItem("pew1_cupon"); } catch (_) {}
  }
  function prepararCotizacion(j) {
    const { subtotal, descuento, envio, total } = j;
    if (![subtotal, descuento, envio, total].every(v => Number.isSafeInteger(v) && v >= 0) || descuento <= 0 ||
      descuento > subtotal || subtotal - descuento + envio !== total) return null;
    return { subtotal, descuento, envio, total, cotizar: j.envio_cotizar === true, soloCoordinar: j.solo_coordinar === true };
  }
  function actualizarCarritoVisible() { if ($("[data-checkout]", app)) viewCart(); }
  async function validarPrivado(c, redibujar = true) {
    const items = itemsPago(), key = claveItems(items);
    if (!items.length || !codigoSeguro(c)) return;
    guardarPrivado(c);
    const revision = { key, pendiente: true };
    promo.revision = revision;
    promo.cotizacion = null;
    promo.mensaje = "";
    if (redibujar) actualizarCarritoVisible();
    try {
      if (!CFG.apiUrl) throw new Error("No se pudo conectar con la tienda.");
      const r = await fetch(CFG.apiUrl, { method: "POST", headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ accion: "validar_cupon", cupon: c, items }) });
      const j = await r.json().catch(() => ({}));
      if (promo.revision !== revision) return;
      if (key !== claveItems(itemsPago())) { promo.revision = null; actualizarCarritoVisible(); return; }
      if (!r.ok || j.ok !== true || j.descuento === 0) {
        if (erroresCupon.has(j.codigo || j.error) || (r.ok && j.descuento === 0)) {
          quitarCupon();
          promo.mensaje = "Ese código no está disponible para este pedido.";
          actualizarCarritoVisible();
          return;
        }
        throw new Error("No se pudo validar el código.");
      }
      const resumen = prepararCotizacion(j);
      if (!resumen) throw new Error("La tienda no confirmó el descuento.");
      promo.cotizacion = { key, resumen };
      if (resumen.soloCoordinar) metodoCompra = "internacional";
      try { localStorage.removeItem("pew1_cupon"); } catch (_) {}
    } catch (_) {
      if (promo.revision !== revision) return;
      promo.mensaje = "No pudimos verificar el descuento. Reintenta o quita el código para continuar.";
    } finally {
      if (promo.revision === revision) {
        revision.pendiente = false;
        actualizarCarritoVisible();
      }
    }
  }
  function totals(lines) {
    const cup = cuponActual(), quote = cotizacionActual();
    if (quote) return { ...quote, cupon: cup };
    const pct = CUPONES[cup] || 0;
    const fin = (l) => l.p.requiresLiveStock ? l.v.price : l.v.price - Math.round(l.v.price * pct / 100);
    const subtotal = lines.reduce((a, l) => a + l.v.price * l.q, 0);
    const descuento = lines.reduce((a, l) => a + (l.v.price - fin(l)) * l.q, 0);
    const normal = lines.filter((l) => l.p.shipping !== "cotizar");
    const normalSub = normal.reduce((a, l) => a + fin(l) * l.q, 0);
    const envio = normal.length === 0 ? 0 : (normalSub >= ENVIO.gratisDesde ? 0 : ENVIO.chile);
    const cotizar = lines.some((l) => l.p.shipping === "cotizar");
    return { subtotal, descuento, cupon: cup, envio, total: subtotal - descuento + envio, cotizar };
  }

  // ---------- vistas ----------
  function card(p) {
    const m = modo(p);
    if (m !== "venta") {
      return `<a class="card ${m}" href="#/p/${esc(p.handle)}">
        <div class="ph"><img loading="lazy" src="${esc(cover(p))}" alt="${esc(p.title)}">
          <span class="badge ${m === "proximamente" ? "soon" : ""}">${m === "cotizar" ? "Pieza única" : "Próximamente"}</span></div>
        <h3>${esc(prettyTitle(p.title))}</h3>
        <span class="price muted">${m === "cotizar" ? (p.collection === "originals" ? precioVitrina(minPrice(p)) : "Precio a consultar") : "Muy pronto"}</span>
      </a>`;
    }
    const consultar = soloConsulta(p);
    const acuarela = p.collection === "acuarelas";
    const estado = animalOriginal(p) ? estadoOriginal(p) : "";
    const sold = !!estado || (!consultar && !productAvailable(p));
    const multi = new Set(p.variants.map((v) => v.price)).size > 1;
    // Precio anterior del más barato, para mostrar «Desde $X <s>$Y</s>» también con varias variantes.
    const vMin = p.variants.find((v) => v.price === minPrice(p)) || p.variants[0];
    const cmp = vMin.compareAt;
    const badge = sold ? `<span class="badge sold">${estado || (p.requiresLiveStock ? (stockFase === "listo" ? "No disponible ahora" : "Stock por confirmar") : piezaUnica(p) ? "Vendida" : "Agotado")}</span>`
      : piezaUnica(p) ? `<span class="badge">Pieza única</span>` : "";
    return `<a class="card${acuarela ? " acuarela-card" : ""}" href="#/p/${esc(p.handle)}">
      <div class="ph"><img loading="lazy" src="${esc(cover(p))}" alt="${esc(p.title)}">
        ${acuarela ? "" : badge}</div>
      ${acuarela ? badge : ""}
      <h3>${esc(prettyTitle(p.title))}</h3>
      ${p.imageCaptions?.[0] ? `<small>${esc(p.imageCaptions[0])}</small>` : ""}
      <span class="price">${precioVitrina(minPrice(p), multi)}${cmp && cmp > minPrice(p) ? `<s class="fx-comparado">${precioVitrina(cmp)}</s>` : ""}</span>
    </a>`;
  }

  const nombrePrint = p => prettyTitle(p.title.replace(/^Fine Art Print\s*[-–—:]\s*/i, ""));
  function datosPrint(p) {
    const confirmado = stockFase === "listo";
    const disponibles = confirmado ? p.variants.filter(inStock) : p.variants;
    const agotado = confirmado && !disponibles.length;
    const candidatas = [...(agotado ? p.variants : disponibles)].sort((a,b) => a.price - b.price);
    const v = candidatas[0];
    const formato = v.title || (Array.isArray(v.options) ? v.options.filter(Boolean).join(" · ") : "");
    return { agotado, formato, rapida: confirmado && !agotado && formato ? v : null,
      precio: v.price, desde: candidatas.some(x => x.price !== v.price) };
  }
  function accionObra(p) {
    return '<a class="print-elegir" href="#/p/' + esc(p.handle) + '" aria-label="' + esc("Ver obra " + nombrePrint(p)) +
      '">Ver obra <span class="print-arrow" aria-hidden="true">→</span></a>';
  }
  function accionCompra(p, d) {
    if(d.agotado) return '<p class="print-agotado-nota">Agotado</p>';
    if(!d.rapida) return "";
    const detalle = d.formato + " · " + clp(d.rapida.price);
    return '<button type="button" class="print-agregar" data-print-add="' + esc(d.rapida.id) + '" aria-label="' +
      esc("Agregar " + nombrePrint(p) + " al carrito: " + detalle) + '">Agregar al carrito</button>';
  }
  function actualizarPrints() {
    $$("[data-print-card]", app).forEach(a => {
      const p = CAT.products.find(x => x.handle === a.dataset.printCard);
      if (!p) return;
      const d = datosPrint(p), im = $("[data-print-img]", a), src = d.rapida?.image || cover(p);
      if (im && im.getAttribute("src") !== src) im.setAttribute("src", src);
      $("[data-print-price]", a).innerHTML = precioVitrina(d.rapida ? d.rapida.price : d.precio, !d.rapida && d.desde);
      $("[data-print-formato]", a).textContent = d.rapida ? d.formato : "";
      $("[data-print-extra]", a).innerHTML = accionCompra(p, d);
      a.classList.toggle("print-agotado", d.agotado);
    });
  }
  app.addEventListener("click", e => {
    const b = e.target.closest("[data-print-add]");
    if(!b || b.disabled || stockFase !== "listo" || !CAT) return;
    const f = findVariant(b.dataset.printAdd);
    if(!f || f.p.collection !== PRINTS || !vendible(f.p) || !inStock(f.v)) return;
    const elegido = datosPrint(f.p).rapida;
    if(!elegido || String(elegido.id) !== String(f.v.id)) return;
    b.disabled = true;
    try {
      const cantidad = () => cart.read().find(x => x.v === f.v.id)?.q || 0;
      const previa = cantidad();
      cart.add(f.v.id, 1);
      if(cantidad() > previa) track("add_to_cart", { items: [itemDe(f.p, f.v, 1)], value: f.v.price });
      location.hash = "#/carrito";
    } catch (_) { b.disabled = false; toast("No pudimos guardar el carrito. Inténtalo de nuevo."); }
  });
  function verPrints() {
    const ps = CAT.products.filter(p => p.collection === PRINTS && vendible(p) && p.variants.length)
      .sort((a,b) => (stockFase === "listo" ? productAvailable(b) - productAvailable(a) : 0)
        || (b.handle === "fine-art-print-persistencia") - (a.handle === "fine-art-print-persistencia"));
    const items = ps.map((p,i) => {
      const titulo = nombrePrint(p), v = datosPrint(p), href = "#/p/" + esc(p.handle);
      return `<article class="print-card${v.agotado ? " print-agotado" : ""}" data-print-card="${esc(p.handle)}">
        <a href="${href}" class="print-media" aria-label="${esc("Abrir imagen de " + titulo)}"><img data-print-img src="${esc(v.rapida?.image || cover(p))}" alt="" width="400" height="480" loading="${i < 2 ? "eager" : "lazy"}" ${i === 0 ? 'fetchpriority="high"' : ""} decoding="async"></a>
        <div class="print-copy"><h2><a href="${href}">${esc(titulo)}</a></h2>
          <p class="print-precio"><span data-print-price>${precioVitrina(v.rapida ? v.rapida.price : v.precio, !v.rapida && v.desde)}</span> <small data-print-formato>${v.rapida ? esc(v.formato) : ""}</small></p>
          <div class="print-acciones">${accionObra(p)}<div data-print-extra>${accionCompra(p, v)}</div></div></div>
      </article>`;
    }).join("");

    app.innerHTML = `<div class="print-landing">
      <header class="print-head"><p class="eyebrow">Animal Interior · PEW1</p><h1>Fine Art Prints</h1>
        <p class="print-intro">Firmados por Nicolás Sark · con o sin marco</p>
        ${navidadActiva() ? `<p class="print-promo" data-print-promo><strong>−30% primera compra</strong> · <code>BIENVENIDA30</code></p>` : ""}
      </header>
      ${items ? `<div class="grid print-grid" aria-label="Obras Fine Art Print">${items}</div>` : '<p class="empty">No hay prints en el catálogo por ahora.</p>'}
      <p class="print-mas"><a href="#/">Ver todas las colecciones</a></p>
    </div>`;
    document.title = "Fine Art Prints | SARK · PEW1";
  }
  function posicionarAvisos(foco) {
    if (foco === focoPrints) return;
    focoPrints = foco;
    document.body.classList.toggle("fine-art-focus", foco);
    const avisos = [avisoEnvio, avisoNavidad].filter(Boolean);
    if (foco) app.after(...avisos); else app.before(...avisos);
  }

  function streetwearTeaser(direct = false) {
    const nivel = direct ? "h1" : "h2";
    return `<section class="streetwear-teaser${direct ? " streetwear-teaser--direct" : ""}" aria-labelledby="streetwear-title">
      <div class="streetwear-teaser__copy"><p class="streetwear-teaser__label">Próximamente 2027</p>
        <${nivel} id="streetwear-title">PEW1 Streetwear</${nivel}>
        <p class="streetwear-teaser__note">Gráfica original llevada a la calle. La nueva colección está en desarrollo.</p>
      </div>
      <figure class="streetwear-teaser__art"><img src="./pew1-streetwear-2027.webp" width="1600" height="775" ${direct ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" alt="Diseños PEW1 estampados en poleras, polerones y shorts de distintos colores"></figure>
    </section>`;
  }
  function viewStreetwear() {
    app.innerHTML = `<a class="back" href="#/">← Volver a la tienda</a>${streetwearTeaser(true)}`;
    document.title = "PEW1 Streetwear · Próximamente 2027";
    window.scrollTo({ top:0, left:0, behavior:"instant" });
  }

  function viewHome(colHandle) {
    if (STREET.has(colHandle)) return viewStreetwear();
    const cols = CAT.collections.filter((c) => !STREET.has(c.handle) && CAT.products.some((p) => p.collection === c.handle));
    const actual = cols.find((c) => c.handle === colHandle);
    const shown = colHandle ? cols.filter((c) => c.handle === colHandle || c.parent === colHandle) : cols;
    const hijos = actual && cols.filter((c) => c.parent === actual.handle);
    const subnav = actual?.parent
      ? `<nav class="tabs" aria-label="Obras originales"><a class="tab" href="#/c/${esc(actual.parent)}">← Obras originales</a><a class="tab" href="${rutaColeccion(actual)}" aria-current="true">${esc(actual.title)}</a></nav>`
      : hijos?.length ? `<nav class="tabs" aria-label="Tipos de obras originales">${hijos.map((c) => `<a class="tab" href="${rutaColeccion(c)}">${esc(c.title)} ↗</a>`).join("")}</nav>` : "";
    const tabs = `<nav class="tabs" aria-label="Colecciones">
      <a class="tab" href="#/" aria-current="${!colHandle}">Todo</a>
      ${cols.filter(c=>!c.parent).map((c) => `<a class="tab" href="${rutaColeccion(c)}" aria-current="${c.handle === colHandle || c.handle === actual?.parent}">${esc(c.title)}</a>`).join("")}
    </nav>`;
    const sections = shown.map((c) => {
      const ps = CAT.products.filter((p) => p.collection === c.handle)
        .sort((a, b) => productAvailable(b) - productAvailable(a));
      return `<section class="col-${esc(c.modo || "venta")}">
        <div class="colhead"><div>${c.modo === "proximamente" ? `<span class="pill">Próximamente</span>` : c.modo === "cotizar" ? `<span class="pill">${c.handle === "originals" ? "Envío gratis · Por coordinar" : "Precio a consultar"}</span>` : ""}<h2>${esc(c.title)}</h2><p>${esc(c.description)}</p></div>
          ${colHandle === c.handle ? "" : `<a class="tab" href="${rutaColeccion(c)}">Ver todo</a>`}</div>
        <div class="grid">${ps.map(card).join("")}</div></section>`;
    }).join("");
    app.innerHTML = `<div class="hero"><p class="eyebrow">Tienda oficial</p><h1>${colHandle ? esc(shown[0] ? shown[0].title : "Tienda") : "Arte para llevar"}</h1>
      <p>Obras de Nicolás Sark «PEW1», prints, coleccionables y accesorios. Compra online en Chile. <a href="#/info/despacho">Envío internacional gratis en obras originales; otros productos por coordinar.</a></p></div>
      ${tabs}${subnav}${sections || `<p class="empty">No encontramos esa colección.</p>`}${colHandle ? "" : streetwearTeaser()}`;
    document.title = (colHandle && shown[0] ? shown[0].title + " | " : "") + "Tienda | SARK · PEW1";
  }

  function relacionados(p) {
    // No recomendar stock estático o no verificado; la ficha actual mantiene sus propias reglas.
    if (stockFase !== "listo") return "";
    const grupoOriginal = (c) => c === "originals" || c === "acuarelas";
    const prioridad = (c) => c === p.collection ? 0
      : grupoOriginal(p.collection) && grupoOriginal(c) ? 1
      : (c === PRINTS || (p.collection === PRINTS && c === "poster")) ? 2 : 3;
    const candidatas = [];
    for (const otra of CAT.products) {
      if (otra.handle === p.handle || !vendible(otra) || estadoOriginal(otra)) continue;
      const disponibles = otra.variants.filter(v => inStock(v) && (!otra.requiresLiveStock || maxQty(v.id) === 1));
      if (!disponibles.length) continue;
      const v = disponibles.reduce((a,b) => b.price < a.price ? b : a);
      candidatas.push({ otra, v, precioVariable: new Set(disponibles.map(x => x.price)).size > 1, orden: prioridad(otra.collection) });
    }
    const lista = candidatas.sort((a,b) => a.orden - b.orden).slice(0,4);
    if (!lista.length) return "";
    const col = CAT.collections.find(c => c.handle === p.collection);
    const enlace = col && !STREET.has(col.handle) && col.modo === "venta"
      ? `<a class="related-more" href="${rutaColeccion(col)}">Ver colección <span aria-hidden="true">→</span></a>`
      : '<a class="related-more" href="#/">Explorar tienda <span aria-hidden="true">→</span></a>';
    return `<section class="related-products" aria-labelledby="related-title">
      <div class="related-heading"><h2 id="related-title">Productos relacionados</h2>${enlace}</div>
      <ul class="related-grid">${lista.map(({otra,v,precioVariable}) => {
        const grupo = CAT.collections.find(c => c.handle === otra.collection);
        const nombre = otra.collection === PRINTS ? nombrePrint(otra) : prettyTitle(otra.title);
        const miniatura = cover(otra);
        const href = `#/p/${encodeURIComponent(otra.handle)}/${encodeURIComponent(v.id)}`;
        return `<li><a class="related-card" href="${href}">
          ${miniatura ? `<div class="related-cover"><img src="${esc(miniatura)}" alt="" loading="lazy" decoding="async" width="400" height="320"></div>` : ""}
          <div class="related-card-text"><span class="related-category">${esc(grupo?.title || "")}</span><h3>${esc(nombre)}</h3>
          <div class="related-price">${precioVitrina(v.price, precioVariable)}</div><span class="related-cta" aria-hidden="true">Ver producto <span>↗</span></span></div>
        </a></li>`;
      }).join("")}</ul>
    </section>`;
  }

  function viewProduct(handle, pedida) {
    const p = CAT.products.find((x) => x.handle === handle);
    if (!p) { app.innerHTML = `<div class="empty"><p>Este producto ya no está disponible.</p><a class="btn" href="#/">Volver a la tienda</a></div>`; return; }
    if (STREET.has(p.collection)) return viewStreetwear();
    const col = CAT.collections.find((c) => c.handle === p.collection);
    const sel = {};
    // Preselecciona la primera variante con stock
    const first = (pedida && p.variants.find((v) => String(v.id) === pedida && inStock(v))) || p.variants.find(inStock) || p.variants[0];
    p.options.forEach((o, i) => (sel[i] = first.options[i]));
    let qty = 1;
    const images = p.images.length ? p.images : [cover(p)];
    let imgIdx = Math.max(0, first.image ? images.indexOf(first.image) : 0);

    const current = () => p.variants.find((v) => p.options.every((o, i) => v.options[i] === sel[i])) || null;
    const m = modo(p), consultar = soloConsulta(p);

    function render() {
      const v = current();
      const requiereStock = p.requiresLiveStock === true;
      const animal = animalOriginal(p), estado = animal ? estadoOriginal(p) : "";
      const pendiente = (focoPrints || requiereStock) && stockFase === "verificando";
      const sinVerificar = (focoPrints || requiereStock) && stockFase === "sin-verificar";
      const pagoNoDisponible = requiereStock && stockFase === "listo" && PAGO_ACTIVO !== true;
      const ok = v && inStock(v) && !pendiente && (!requiereStock || maxQty(v.id) === 1);
      const paypal = ok && !estado && INT?.eligible(v.id);
      const vImg = v && v.image ? images.indexOf(v.image) : -1;
      const mainImg = images[imgIdx] || (v && v.image) || images[0];
      const stockTxt = estado || (pendiente ? "Comprobando disponibilidad…" : sinVerificar ? (requiereStock ? "Stock sin confirmar. Recarga la página para intentar de nuevo." : "Disponibilidad sujeta a confirmación en el carrito")
        : pagoNoDisponible ? "Pago en línea temporalmente no disponible"
        : !v ? "Combinación no disponible" : v.stock == null ? "Hecho a pedido"
        : v.stock === 0 ? (animal ? "No disponible ahora. Puede estar reservada o vendida." : requiereStock ? "No disponible" : "Agotado") : v.stock <= 3 ? (piezaUnica(p) ? "Pieza única disponible" : `Quedan ${v.stock}`) : "Disponible");
      app.innerHTML = `<a class="back" href="${col ? rutaColeccion(col) : "#/"}">← ${esc(col ? col.title : "Tienda")}</a>
      <div class="pdp${focoPrints ? " print-ficha" : p.collection === "acuarelas" ? " acuarela-ficha" : ""}">
        <div class="gallery">
          <div class="main"><img src="${esc(mainImg)}" alt="${esc((p.imageAlts && p.imageAlts[images.indexOf(mainImg)]) || p.title)}" ${focoPrints ? 'fetchpriority="high"' : ""}></div>
          ${p.imageCaptions?.[imgIdx] ? `<p class="note">${esc(p.imageCaptions[imgIdx])}</p>` : ""}
          ${images.length > 1 ? `<div class="thumbs">${images.map((src, i) =>
            `<button type="button" data-img="${i}" aria-current="${i === imgIdx}" aria-label="${esc((p.imageAlts && p.imageAlts[i]) || `Foto ${i + 1}`)}"><img src="${esc(src)}" alt=""></button>`).join("")}</div>` : ""}
        </div>
        <div class="info">
          <p class="eyebrow">${esc(col ? col.title : "")}</p>
          <h1>${esc(prettyTitle(focoPrints ? p.title.replace(/^Fine Art Print\s*[-–—:]\s*/i, "") : p.title))}</h1>
          ${m === "cotizar" ? `<span class="price">${p.collection === "originals" ? precioVitrina(minPrice(p)) : "Precio a consultar"}</span>
          <span class="stock">Pieza única · firmada · certificado de autenticidad</span>
          <div class="buy">
            <a class="btn" href="${WA(`Hola PEW1, me interesa la obra original «${prettyTitle(p.title)}». Quiero confirmar disponibilidad y coordinar la compra y el envío. ¿Qué datos necesitas para coordinar la entrega?`)}" target="_blank" rel="noopener">Coordinar compra por WhatsApp</a>
            <a class="btn ghost" href="mailto:contactosark@icloud.com?subject=${encodeURIComponent("Obra original: " + prettyTitle(p.title))}">Escribir por correo</a>
          </div>
          <p class="note">Envío gratis en Chile y al extranjero. Coordinamos el embalaje y la entrega según destino. También puedes coordinar el retiro en el taller. ¿Buscas algo más accesible? Mira los <a href="#/c/fine-art-print">fine art prints</a> de esta serie.</p>`
          : m === "proximamente" ? `<span class="price">Próximamente</span>
          <span class="stock">Estamos preparando la nueva colección de ropa PEW1.</span>
          <div class="buy"><a class="btn" href="${WA(`Hola PEW1, avísame cuando esté disponible «${prettyTitle(p.title)}».`)}" target="_blank" rel="noopener">Avísame cuando llegue</a></div>`
          : consultar ? `<span class="price">${precioVitrina(minPrice(p))}</span>
          <span class="stock">Pieza única · Confirma disponibilidad</span>
          <div class="buy"><a class="btn" href="${WA(`Hola PEW1, me interesa la acuarela original «${prettyTitle(p.title)}». ¿Está disponible? Si es fuera de Chile, coordinemos pago y entrega con envío internacional gratis. Mi país y ciudad son:`)}" target="_blank" rel="noopener">Consultar compra por WhatsApp</a></div><p class="note"><b>Envío internacional gratis.</b> Coordinamos la entrega según destino.</p>`
          : `<span class="price">${precioVitrina(v ? v.price : minPrice(p))}${v && v.compareAt ? `<s class="fx-comparado">${precioVitrina(v.compareAt)}</s>` : ""}</span>
          <span class="stock ${v && v.stock != null && v.stock > 0 && v.stock <= 3 ? "low" : ""}">${esc(stockTxt)}</span>
          ${p.options.map((o, i) => `<div class="opt"><fieldset><legend>${esc(o.name)}</legend><div class="chips">
            ${o.values.map((val) => {
              const possible = p.variants.some((x) => x.options[i] === val && inStock(x) &&
                p.options.every((oo, j) => j === i || x.options[j] === sel[j]));
              return `<button type="button" class="chip ${possible ? "" : "out"}" data-opt="${i}" data-val="${esc(val)}" aria-pressed="${sel[i] === val}">${esc(val)}</button>`;
            }).join("")}</div></fieldset></div>`).join("")}
          ${ok && maxQty(v.id) > 1 ? `<div class="qty" role="group" aria-label="Cantidad"><button type="button" data-q="-1" aria-label="Menos">−</button><span>${qty}</span><button type="button" data-q="1" aria-label="Más">+</button></div>` : ""}
          <div class="buy">
            <button class="btn" type="button" data-buynow ${ok ? "" : "disabled"}>${ok ? "Comprar" : pendiente ? "Consultando stock…" : requiereStock ? "No disponible" : "Agotado"}</button>
          </div>
          ${animal ? `<p class="note"><b>Envío gratis</b> en Chile y al extranjero. Coordinamos la entrega contigo. ${paypal ? "PayPal disponible para destinos internacionales habilitados." : "Para una compra internacional, coordina con nosotros."}</p>`
            : `<p class="note">Envío a todo Chile ${clp(ENVIO.chile)} · <b>gratis desde ${clp(ENVIO.gratisDesde)}</b>. <b>${textoEnvioIntl(p)}</b></p>`}`}
          ${p.collection === PRINTS ? `<p class="note print-plazo">${navidadActiva() ? "Despacho exprés para compras hasta el lunes 21 · " : ""}<a href="#/info/despacho">Ver plazos</a></p>` : ""}
          ${p.description ? `<div class="desc">${esc(p.collection === PRINTS ? p.description.replace(/^[\t ]*Entrega:[\t ]*10[\t ]+días hábiles\.?[\t ]*$/gmi, "").trim() : p.description)}</div>` : ""}
        </div>
      </div><div data-related-host>${relacionados(p)}</div>`;
      $$("[data-img]").forEach((b) => b.onclick = () => { imgIdx = +b.dataset.img; render(); });
      $$("[data-opt]").forEach((b) => b.onclick = () => {
        sel[b.dataset.opt] = b.dataset.val;
        // Si la combinación no existe o está agotada, busca una que sí con este valor
        if (!current() || !inStock(current())) {
          const alt = p.variants.find((x) => x.options[b.dataset.opt] === b.dataset.val && inStock(x));
          if (alt) p.options.forEach((o, i) => (sel[i] = alt.options[i]));
        }
        qty = 1;
        const nv = current();
        if (nv && nv.image && images.indexOf(nv.image) >= 0) imgIdx = images.indexOf(nv.image);
        render();
      });
      $$("[data-q]").forEach((b) => b.onclick = () => { qty = Math.max(1, Math.min(qty + +b.dataset.q, maxQty(v.id))); render(); });
      const now = $("[data-buynow]");
      if (now && ok) now.onclick = () => {
        const anterior = cart.read().find(i => i.v === v.id)?.q || 0;
        cart.add(v.id, qty);
        const agregado = (cart.read().find(i => i.v === v.id)?.q || 0) - anterior;
        if (agregado > 0) track("add_to_cart", { items: [itemDe(p, v, agregado)], value: v.price * agregado });
        enfocarResumen = true;
        location.hash = "#/carrito";
      };
      void vImg;
    }
    if (focoPrints || p.requiresLiveStock) refrescarFicha = () => {
      if (!current() || !inStock(current())) {
        const alternativa = p.variants.find(inStock);
        if (alternativa) {
          p.options.forEach((o,i) => (sel[i] = alternativa.options[i]));
          imgIdx = Math.max(0, images.indexOf(alternativa.image));
        }
      }
      if (current()) qty = Math.min(qty, Math.max(1, maxQty(current().id)));
      render();
    };
    else refrescarFicha = () => {
      const bloque = $("[data-related-host]", app);
      if (bloque) bloque.innerHTML = relacionados(p);
    };
    render();
    document.title = prettyTitle(p.title) + " | Tienda SARK · PEW1";
    track("view_item", { items: [itemDe(p, first, 1)], value: first.price });
  }

  let metodoCompra = "local", paisCompra = "", enfocarResumen = false;
  function aplicarMetodoCompra() {
    if (!app.querySelector("[data-metodos]")) return;
    const activo = $(`[name="medio_pago"][value="${metodoCompra}"]`, app);
    activo.checked = true;
    $$("[data-panel-pago]", app).forEach(panel => { panel.hidden = panel.dataset.panelPago !== metodoCompra; });
    $$("[data-resumen-pago]", app).forEach(panel => { panel.hidden = panel.dataset.resumenPago !== metodoCompra; });
  }
  function montarInternacional() {
    const lines = cart.lines(), destino = $("[data-destino]", app);
    if (!destino || !INT) return;
    const valido = INT.paisRegistrado(paisCompra);
    const cot = cotizacionActual(), soloCoordinar = !!cot?.soloCoordinar;
    const pendienteCupon = !!promo.codigo && !cot;
    const paypal = valido && !soloCoordinar && INT.admitePayPal(lines, paisCompra);
    const consultaPayPal = valido && !paypal && INT.puedeConsultarPayPal(paisCompra);
    const wa = $("[data-int-coordinar]", app), pago = $("[data-int-mount]", app);
    $("[data-marca-paypal]", app).hidden = valido && !paypal && !consultaPayPal;
    $("[data-int-gratis]", app).hidden = !paypal;
    wa.hidden = !valido || paypal || pendienteCupon;
    pago.hidden = !paypal;
    const texto = $("[data-int-total]", app);
    if (pendienteCupon) texto.textContent = "Verifica o quita el código para continuar.";
    else if (soloCoordinar) texto.textContent = `Productos: ${clp(cot.subtotal - cot.descuento)} con descuento. ${!valido ? "Selecciona el país de entrega." : consultaPayPal ? "Puedes pedir un enlace de PayPal al coordinar el despacho." : "Confirma la entrega y el medio de pago por WhatsApp."}`;
    else if (!valido) texto.textContent = "Selecciona el país para ver las opciones.";
    else if (!paypal) texto.textContent = consultaPayPal ? "Confirma la entrega y solicita un enlace de PayPal. No se realiza ningún cobro aquí." : "Confirma la entrega y las opciones de pago. No se realiza ningún cobro aquí.";
    if (!paypal) {
      pago.replaceChildren();
      if (valido) {
        const enlace = $("[data-int-wa]", app);
        const nota = $("[data-int-pago-nota]", app);
        enlace.textContent = consultaPayPal ? "Pedir enlace de PayPal por WhatsApp" : "Consultar envío y pago por WhatsApp";
        nota.textContent = consultaPayPal
          ? "Una vez confirmado el despacho y el total, te podemos compartir un enlace de pago de PayPal. Sujeto a disponibilidad en tu país y cuenta."
          : "La disponibilidad de PayPal no está confirmada para este destino. Coordinemos la entrega y la forma de pago.";
        enlace.href = WA(
          "Hola PEW1, quiero coordinar una compra con envío a " + INT.nombrePais(paisCompra) +
          ". Mi ciudad es: . Me interesan: " + lines.slice(0,12).map(({p,q}) => `${q} × ${prettyTitle(p.title)}`).join("; ") +
          (soloCoordinar ? "\nCódigo privado: " + promo.codigo + " · Productos con descuento: " + clp(cot.subtotal - cot.descuento) + " (entrega por confirmar)." : "") +
          (consultaPayPal ? "\nSi el despacho está disponible, ¿me compartes un enlace de pago por PayPal con el total?" : "\n¿Me confirmas el despacho y los medios de pago disponibles?"));
      }
      return;
    }
    INT.mount(app, { lines, totals:totals(lines), items:itemsPago(), coupon:cuponActual(), pais:paisCompra,
      blocked: lines.some(({p,v,q}) => p.requiresLiveStock && (maxQty(v.id) !== 1 || q !== 1)),
      quitarCodigo: () => { quitarCupon(); viewCart(); },
      bloquearCambio: (bloquear) => { const control = $("[data-metodos]", app); if (control) control.disabled = bloquear; if (destino.isConnected) destino.disabled = bloquear; } });
  }
  function viewCart() {
    const lines = cart.lines();
    document.title = "Carrito | Tienda SARK · PEW1";
    if (!lines.length) {
      app.innerHTML = `<div class="empty"><h1 style="font-size:36px">Tu carrito está vacío</h1><a class="btn" href="#/">Ver la tienda</a></div>`;
      return;
    }
    const previo = $("[data-checkout]", app);
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem("pew1_comprador") || "{}"); } catch (_) {}
    if (previo) saved = { ...saved, ...Object.fromEntries(new FormData(previo)), acepto: previo.elements.acepto.checked };
    if (promo.codigo && promo.revision?.key !== claveItems(itemsPago())) void validarPrivado(promo.codigo, false);
    const t = totals(lines), privado = !!promo.codigo, quote = cotizacionActual();
    const hayUnicaNoVerificada = lines.some(({p,v,q}) => p.requiresLiveStock && (maxQty(v.id) !== 1 || q !== 1));
    const esperando = privado && !quote, soloCoordinar = !!quote?.soloCoordinar;
    const mensajeCodigo = promo.revision?.pendiente ? "Comprobando el código…" : promo.mensaje;
    app.innerHTML = `<div class="cart">
      <section class="checkout-main" aria-labelledby="checkout-titulo"><p class="eyebrow">PEW1 · Tienda</p><h1 id="checkout-titulo">Finalizar compra</h1>
        <div data-panel-pago="local">

        <form class="form" data-checkout novalidate>
          <h2 class="checkout-step">Contacto</h2>
          <div class="two">
            <label>Correo<input name="email" type="email" required autocomplete="email" value="${esc(saved.email)}" placeholder=" "></label>
            <label>Teléfono<input name="telefono" type="tel" required autocomplete="tel" value="${esc(saved.telefono)}" placeholder="+56 9 …"></label>
          </div>
          <h2 class="checkout-step">Entrega en Chile</h2>
          <label>Nombre y apellido<input name="nombre" required autocomplete="name" value="${esc(saved.nombre)}" placeholder=" "></label>
          <label>Dirección<input name="direccion" required autocomplete="street-address" value="${esc(saved.direccion)}" placeholder="Calle, número, depto."></label>
          <div class="two">
            <label>Comuna<input name="comuna" required autocomplete="address-level2" value="${esc(saved.comuna)}" placeholder=" "></label>
            <label>Región<select name="region" required>
              <option value="">Elige…</option>
              ${REGIONES.map((r) => `<option ${saved.region === r ? "selected" : ""}>${esc(r)}</option>`).join("")}
            </select></label>
          </div>
          <label>Notas para el pedido (opcional)<textarea name="notas" rows="2" placeholder=" ">${esc(saved.notas)}</textarea></label>
          <label class="check"><input type="checkbox" name="acepto" required ${saved.acepto ? "checked" : ""}> Acepto las condiciones de <a href="#/info/despacho">despacho</a> y <a href="#/info/cambios">cambios y devoluciones</a>.</label>
          ${enAppSocial ? `<p class="note iab-aviso" data-iab-aviso>Estás comprando desde la app de ${/Instagram/i.test(UA) ? "Instagram" : "Facebook"}. Si el pago no abre, termina la compra en tu navegador con el mismo carrito. ${opcionesOtroNavegador()}</p>` : ""}
          <p class="err" data-err>${hayUnicaNoVerificada ? "Una pieza única ya no tiene disponibilidad confirmada. Quítala y vuelve a comprobar su ficha." : ""}</p>
          <button class="btn" type="submit" ${esperando || hayUnicaNoVerificada || soloCoordinar ? "disabled" : ""}>${hayUnicaNoVerificada ? "Disponibilidad por confirmar" : esperando ? "Confirma el código para continuar" : soloCoordinar ? "Código para compra coordinada" : "Pagar " + clp(t.total) + " con Mercado Pago"}</button>
          <p class="mp">Pago seguro en Mercado Pago · tarjetas de crédito, débito y transferencia</p>
        </form>
        </div>
        <div data-panel-pago="internacional" hidden>
          <div class="form checkout-destino"><h2 class="checkout-step">Entrega internacional</h2>
            <label>País o territorio de entrega<select data-destino autocomplete="country"><option value="">Selecciona el destino</option>${INT?.opcionesPaises() || ""}</select></label>
          </div>
          <div data-int-mount hidden></div>
          <div class="checkout-coordinar" data-int-coordinar hidden>
            <p class="note">${lines.every(({p}) => tieneEnvioIntlGratis(p)) ? "El envío de obras originales es gratis cuando podemos cubrir el destino. Confirmemos la entrega y el pago contigo." : "El envío de prints y otros productos se cotiza según el destino."}</p>
            <p class="note" data-int-pago-nota></p>
            <a class="btn" data-int-wa target="_blank" rel="noopener">Coordinar por WhatsApp</a>
          </div>
        </div>
      </section>
      <aside class="summary checkout-summary" aria-labelledby="resumen-titulo">
        <h2 id="resumen-titulo" tabindex="-1">Resumen de tu pedido</h2>
        <div class="checkout-items">        ${lines.map((l) => `<div class="line">
          <img src="${esc(l.v.image || cover(l.p))}" alt="">
          <div><div class="t">${esc(prettyTitle(l.p.title))}</div>
            ${l.v.title ? `<div class="v">${esc(l.v.title)}</div>` : ""}
            <div class="qty" role="group" aria-label="Cantidad"><button type="button" data-set="${esc(l.v.id)}" data-d="-1" aria-label="Menos">−</button><span>${l.q}</span><button type="button" data-set="${esc(l.v.id)}" data-d="1" aria-label="Más">+</button></div>
            <button class="rm" type="button" data-rm="${esc(l.v.id)}">Quitar</button>
          </div>
          <div class="price">${clp(l.v.price * l.q)}</div></div>`).join("")}
</div>
        <fieldset class="checkout-methods" data-metodos>
          <legend>Método de pago</legend>
          <label class="checkout-choice"><input type="radio" name="medio_pago" value="local" checked><span><b>Mercado Pago</b><small>Entrega en Chile · CLP</small></span></label>
          <label class="checkout-choice"><input type="radio" name="medio_pago" value="internacional"><span><b>Envío internacional</b><small>PayPal directo o al coordinar, según destino</small></span><img data-marca-paypal hidden src="./paypal-marca.jpg" alt="PayPal" width="57" height="36"></label>
        </fieldset>
        ${t.cupon ? `<div class="row desc"><span>${esperando ? "Código por verificar" : privado ? "Descuento aplicado" : "Descuento " + esc(t.cupon)}
          <button type="button" class="rm" data-cupon-off>Quitar</button>${esperando && !promo.revision?.pendiente ? ' <button type="button" class="rm" data-cupon-reintentar>Reintentar</button>' : ""}</span>
          <span>${esperando ? "—" : "−" + clp(t.descuento)}</span></div>` : ""}
        <form class="cupon" data-cupon ${t.cupon ? "hidden" : ""}><input name="c" placeholder="Código de descuento" autocomplete="off" aria-label="Código de descuento" maxlength="30" autocapitalize="characters" spellcheck="false"><button type="submit">Aplicar</button></form>
        <p class="err" data-cupon-err aria-live="polite">${esc(mensajeCodigo)}</p>
        <div data-resumen-pago="local">
        <div class="row"><span>Subtotal</span><span>${clp(t.subtotal)}</span></div>
        <div class="row"><span>Envío a Chile</span><span>${esperando ? "—" : lines.every((l) => l.p.shipping === "cotizar") ? "Por cotizar" : t.envio === 0 ? "Gratis" : clp(t.envio)}</span></div>
        ${t.cotizar && lines.some((l) => l.p.shipping !== "cotizar") ? `<p class="note">El envío de la obra original se cotiza aparte.</p>` : ""}
        <div class="row total"><span>Total</span><span>${esperando ? "Por confirmar" : clp(t.total)}</span></div>
</div>
        <div data-resumen-pago="internacional" hidden><div class="row" data-int-gratis hidden><span>Envío de originales</span><strong>Gratis</strong></div><p class="checkout-fx" data-int-total aria-live="polite"></p></div>
        <a class="back" href="#/">← Seguir comprando</a>
      </aside></div>`;
    const metodos = $("[data-metodos]", app);
    metodos.addEventListener("change", e => {
      if (e.target.name !== "medio_pago") return;
      metodoCompra = e.target.value;
      aplicarMetodoCompra();
    });

    const destino = $("[data-destino]", app);
    destino.value = INT?.paisRegistrado(paisCompra) ? paisCompra : "";
    destino.addEventListener("change", () => { paisCompra = destino.value; montarInternacional(); });
    montarInternacional();
    aplicarMetodoCompra();
    $$("[data-set]").forEach((b) => b.onclick = () => {
      const it = cart.read().find((i) => i.v === b.dataset.set);
      cart.set(b.dataset.set, (it ? it.q : 0) + +b.dataset.d); viewCart();
    });
    $$("[data-rm]").forEach((b) => b.onclick = () => { cart.set(b.dataset.rm, 0); viewCart(); });
    $("[data-checkout]").onsubmit = checkout;
    activarOpcionesOtroNavegador($("[data-iab-aviso]", app));
    const cf = $("[data-cupon]");
    if (cf) cf.onsubmit = (e) => {
      e.preventDefault();
      const c = cf.elements.c.value.trim().toUpperCase();
      if (!codigoSeguro(c)) { $("[data-cupon-err]").textContent = "Revisa el código que ingresaste."; return; }
      if (!CUPONES[c]) { void validarPrivado(c); return; }
      if (!aceptaBienvenida(lines)) {
        $("[data-cupon-err]").textContent = "El descuento de bienvenida no aplica a las obras originales ni a las acuarelas originales.";
        return;
      }
      quitarCupon();
      localStorage.setItem("pew1_cupon", c); viewCart();
    };
    const off = $("[data-cupon-off]");
    if (off) off.onclick = () => { quitarCupon(); viewCart(); };
    const retry = $("[data-cupon-reintentar]", app);
    if (retry) retry.onclick = () => { if (promo.codigo) void validarPrivado(promo.codigo); };
  }

  async function checkout(ev) {
    ev.preventDefault();
    const form = ev.target;
    const err = $("[data-err]");
    const btn = $("button[type=submit]", form);
    err.textContent = "";
    if (cotizacionActual()?.soloCoordinar) { err.textContent = "Este código se aplica en compras coordinadas. Selecciona el envío internacional."; return; }
    if (cart.lines().some(({p,v,q})=>p.requiresLiveStock && (maxQty(v.id)!==1 || q!==1))) { err.textContent = "No hay disponibilidad confirmada para esa pieza única."; return; }
    if (promo.codigo && !cotizacionActual()) {
      if (promo.revision?.key !== claveItems(itemsPago())) viewCart();
      const actual = $("[data-err]", app);
      if (actual) actual.textContent = "Confirma o quita el código de descuento antes de continuar.";
      return;
    }
    if (!form.checkValidity()) {
      const bad = $$("input,select", form).find((i) => !i.checkValidity());
      err.textContent = bad && bad.name === "acepto" ? "Debes aceptar las condiciones para continuar." : "Revisa los datos marcados: faltan o no son válidos.";
      if (bad) bad.focus();
      return;
    }
    const data = Object.fromEntries(new FormData(form).entries());
    delete data.acepto;
    localStorage.setItem("pew1_comprador", JSON.stringify(data));
    const items = itemsPago();
    const cup = cuponActual(), lineas = cart.lines(), previa = totals(lineas);

    if (!CFG.apiUrl || PAGO_ACTIVO === false) {
      if (promo.codigo) { err.textContent = "El pago en línea no está disponible. No se aplicó ni cobró el pedido."; return; }
      // Mercado Pago aún no conectado: deriva a WhatsApp con el pedido armado.
      const lines = cart.lines();
      const t = totals(lines);
      const txt = `Hola, quiero comprar en la tienda PEW1:\n` + lines.map((l) =>
        `• ${prettyTitle(l.p.title)}${l.v.title ? " (" + l.v.title + ")" : ""} x${l.q} — ${clp(l.v.price * l.q)}`).join("\n") +
        `\nTotal: ${clp(t.total)}\nNombre: ${data.nombre}\nComuna: ${data.comuna}, ${data.region}`;
      err.innerHTML = `El pago en línea se activa en los próximos días. Mientras tanto puedes <a href="https://wa.me/${esc(CFG.whatsapp)}?text=${encodeURIComponent(txt)}" target="_blank" rel="noopener">enviar tu pedido por WhatsApp</a>.`;
      return;
    }

    btn.disabled = true;
    const metodos = $("[data-metodos]", app);
    if (metodos) metodos.disabled = true;
    btn.textContent = "Conectando con Mercado Pago…";
    try {
      const res = await fetch(CFG.apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "pagar", items, comprador: data, cupon: cup || undefined }),
      });
      const out = await res.json().catch(() => ({}));
      if (out.error === "PAGO_NO_CONFIGURADO") {
        PAGO_ACTIVO = false; if (metodos) metodos.disabled = false; btn.disabled = false; btn.textContent = "Pagar con Mercado Pago"; return checkout(ev);
      }
      if (out.codigo === "SIN_STOCK" || out.codigo === "PRODUCTO_NO_DISPONIBLE") await cargarStock();
      if (erroresCupon.has(out.codigo)) {
        quitarCupon(); viewCart();
        const el = $("[data-err]", app);
        if (el) el.textContent = out.error || "El descuento ya no está disponible. Revisa el importe antes de volver a pagar.";
        return;
      }
      if (!res.ok || !out.init_point) throw new Error(out.error || "No pudimos iniciar el pago.");
      localStorage.setItem("pew1_ultimo_pedido", out.numero);
      // Para medir la compra en gracias.html (solo se envía si la base confirma el pago)
      const validMoney = n => Number.isSafeInteger(n) && n >= 0;
      const value = validMoney(out.total) ? out.total : previa.total;
      const shipping = validMoney(out.envio) ? out.envio : previa.envio;
      const its = lineas.map((l) => itemDe(l.p, l.v, l.q));
      try { localStorage.setItem("pew1_medir_pedido", JSON.stringify({ numero: out.numero, value, shipping, items: its })); } catch (e) {}
      track("begin_checkout", { items: its, value });
      setTimeout(() => { location.href = out.init_point; }, window.fbq || window.gtag ? 400 : 0);
    } catch (e) {
      if (errorDeRed(e)) {
        err.innerHTML = `No pudimos conectar con Mercado Pago desde este navegador. No se hizo ningún cobro. ${opcionesOtroNavegador()}`;
        activarOpcionesOtroNavegador(err);
      } else err.textContent = e.message + " Intenta de nuevo o escríbenos por WhatsApp.";
      if (metodos) metodos.disabled = false;
      btn.disabled = false;
      btn.textContent = "Pagar con Mercado Pago";
    }
  }

  const PAGES = {
    despacho: ["Despacho", `<p>Despachamos a todo Chile mediante courier. El envío cuesta ${clp(ENVIO.chile)} y es <b>gratis en compras desde ${clp(ENVIO.gratisDesde)}</b>.</p>
      <!--NAVIDAD_DESPACHO-->
      <h2>Envíos internacionales</h2>
      <p><b>Envío internacional gratis en obras originales</b>, incluidas las acuarelas y la serie Animal Interior. No hay mínimo de compra. Coordinamos la entrega según el destino.</p>
      <p>Para <b>fine art prints y otros productos</b>, el envío internacional se coordina aparte. Los gastos de importación o aduana que aplique el país de destino no forman parte del envío.</p>
      <p>Elige tu país o territorio en el carrito. En obras elegibles con entrega en destinos habilitados podrás usar PayPal. Para los demás destinos y productos puedes pedir un enlace de PayPal cuando confirmemos el despacho, si el servicio está disponible en tu país. La lista no garantiza cobertura: <a href="${WA("Hola PEW1, quiero coordinar una compra internacional. Mi país y ciudad son:")}" target="_blank" rel="noopener">coordina el pago y el despacho por WhatsApp</a>. Mercado Pago es para entregas en Chile.</p>`],
    cambios: ["Cambios y devoluciones", `<p>Tienes derecho a retracto dentro de los <b>10 días</b> siguientes a la recepción del producto, conforme a la Ley 19.496, siempre que esté sin uso y en su empaque original.</p>
      <p>Las prendas pueden cambiarse por otra talla dentro de 10 días (el envío del cambio es por cuenta del cliente). Las prendas personalizadas, por ser hechas a pedido, no tienen cambio salvo falla.</p>
      <p>Si tu producto llega dañado, escríbenos dentro de 48 horas con fotos y lo resolvemos.</p>
      <p>Contacto: WhatsApp +56 9 3573 3021.</p>`],
  };
  function viewPage(key) {
    const pg = PAGES[key];
    if (!pg) return viewHome();
    const plazos = navidadActiva()
      ? '<p><b>Especial de Navidad:</b> para compras online hasta el lunes 21 de diciembre a las 23:59 (hora de Chile), entrega inmediata en Concepción y en 1–2 días hábiles en otras regiones.</p>'
      : '<p>Los fine art prints, posters y coleccionables se preparan en hasta <b>10 días hábiles</b>.</p>';
    const contenido = key === "despacho"
      ? pg[1].replace("<!--NAVIDAD_DESPACHO-->", plazos + "<p>Te enviamos el número de seguimiento por correo.</p>")
      : pg[1];
    app.innerHTML = `<article class="page"><a class="back" href="#/">← Tienda</a><h1>${pg[0]}</h1>${contenido}</article>`;
    document.title = pg[0] + " | Tienda SARK · PEW1";
  }

  function route() {
    const h = location.hash.replace(/^#\/?/, "");
    const [kind, arg, extra] = h.split("/");
    const esPrints = kind === "c" && arg === PRINTS;
    const esFichaPrint = kind === "p" && CAT.products.some(p => p.handle === arg && p.collection === PRINTS);
    refrescarFicha = null;
    posicionarAvisos(esPrints || esFichaPrint || kind === "carrito");
    if (esPrints) verPrints();
    else if (kind === "p" && arg) viewProduct(decodeURIComponent(arg), extra);
    else if (kind === "c" && arg) {
      const handle = decodeURIComponent(arg), child = extra && decodeURIComponent(extra);
      viewHome(child && CAT.collections.some(c=>c.parent===handle && c.handle===child) ? child : handle);
    }
    else if (kind === "carrito") viewCart();
    else if (kind === "info") viewPage(arg);
    else viewHome();
    if (kind === "carrito" && enfocarResumen) {
      enfocarResumen = false;
      const titulo = $("#resumen-titulo", app);
      window.scrollTo({top: 0, left: 0, behavior: "instant"});
      titulo?.focus({preventScroll: true});
      if (window.matchMedia("(max-width: 760px)").matches) titulo?.scrollIntoView({block: "start", behavior: "instant"});
      return;
    }
    if (kind !== "c" || !arg || esPrints) window.scrollTo({ top: 0, left: 0, behavior: focoPrints ? "instant" : "auto" });
  }

  // Stock en vivo desde la base (descuenta lo apartado por pagos en curso). Si falla, queda el del catálogo.
  let PAGO_ACTIVO = null;
  async function cargarStock() {
    if (!CFG.apiUrl) return;
    try {
      const r = await fetch(CFG.apiUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "stock" }) });
      const j = await r.json();
      if (!j.ok || !j.disponible || typeof j.disponible !== "object") return;
      PAGO_ACTIVO = j.pago_activo === true;
      for (const p of CAT.products) if (vendible(p)) for (const v of p.variants) {
        if (p.requiresLiveStock) v.stock = j.disponible[v.id] === 1 ? 1 : 0;
        else if (v.id in j.disponible) v.stock = j.disponible[v.id];
        else v.stock = 0;                     // ya no se vende
      }
      stockFase = "listo";
      actualizarPrints();
      if (refrescarFicha) refrescarFicha();
    } catch (e) { /* sin conexión al servidor: se muestra el catálogo tal cual */ }
  }

  void INT?.init(() => {
    if (!CAT) return;
    if (app.querySelector("[data-int-mount]")) montarInternacional();
    else if (refrescarFicha) refrescarFicha();
  });
  fetch("catalogo.json?v=locs-v1", { cache: "no-cache" })
    .then((r) => r.json())
    .then(async (c) => {
      CAT = c;
      const esperaStock = Promise.race([cargarStock(), new Promise((r) => setTimeout(r, 2500))]).then(() => {
        if (stockFase === "listo") return;
        stockFase = "sin-verificar";
        if (refrescarFicha) refrescarFicha();
      });
      // Las fichas de los anuncios se muestran sin esperar un servicio de stock lento.
      // La disponibilidad se completa en la misma tarjeta cuando llega la respuesta.
      if (!/^#\/?c\/fine-art-print\/?$/.test(location.hash)) await esperaStock;
      // Carrito traído desde la app de Instagram o Facebook (?abrir=carrito&c=variante:cantidad,…).
      try {
        const q = new URLSearchParams(location.search);
        if (q.get("abrir") === "carrito") {
          const traidos = String(q.get("c") || "").split(",").slice(0, 30).map((x) => x.split(":"))
            .filter(([v, n]) => /^[A-Za-z0-9_-]{1,30}$/.test(v || "") && /^\d{1,2}$/.test(n || "") && +n > 0 && findVariant(v));
          if (traidos.length) cart.write(traidos.map(([v, n]) => ({ v, q: Math.min(+n, 20) })));
          history.replaceState(null, "", location.pathname + "#/carrito");
        }
      } catch (_) { /* enlace dañado: se abre la tienda normal */ }
      // Limpia del carrito variantes que ya no existen en el catálogo.
      cart.write(cart.read().filter((i) => { const f = findVariant(i.v); return f && vendible(f.p); }));
      window.addEventListener("hashchange", route);
      route();
    })
    .catch(() => { app.innerHTML = `<p class="empty">No pudimos cargar la tienda. Recarga la página.</p>`; });
})();

