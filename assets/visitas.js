/* PEW1 — registro propio de visitas (para el panel «En vivo» de ANIMA STUDIO).
 *
 * Qué manda a la Edge Function `tienda-visitas` (Supabase de la tienda):
 *   - cada página vista (también al cambiar de sección en la tienda, #/…)
 *   - ver una obra, agregar al carrito, ir a pagar, compra pagada,
 *     correo del pop-up y clic en WhatsApp (los mismos eventos de tracking.js)
 *   - un latido cada 45 s mientras la pestaña está a la vista, para saber
 *     quién está en el sitio ahora
 *
 * Qué NO hace: no usa cookies, no guarda nada que identifique a la persona
 * y no carga código de terceros. La sesión es un id al azar en
 * sessionStorage: se borra al cerrar la pestaña. La ciudad aproximada la
 * calcula el servidor con la IP de la primera señal y la IP no se guarda.
 * Si el navegador pide no ser rastreado (Do Not Track / GPC), no manda nada.
 */
(function () {
  "use strict";
  var URL_FN = "https://sraphjbllkxhuuzydfkb.supabase.co/functions/v1/tienda-visitas";
  var LATIDO_MS = 45000, LATIDO_MAX_MS = 30 * 60000;   // tras 30 min sin moverse deja de latir

  var nav = window.navigator || {};
  if (nav.doNotTrack === "1" || window.doNotTrack === "1" || nav.globalPrivacyControl === true) { window.pew1Visita = function () {}; return; }
  if (/bot|crawl|spider|preview|headless|lighthouse/i.test(nav.userAgent || "") || nav.webdriver) { window.pew1Visita = function () {}; return; }

  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } }
  function nuevoId() {
    var a = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789", s = "", r = new Uint8Array(20);
    (window.crypto || window.msCrypto).getRandomValues(r);
    for (var i = 0; i < r.length; i++) s += a[r[i] % a.length];
    return s;
  }
  var sesion = ss("pew1_v_s");
  if (!sesion || !/^[A-Za-z0-9]{12,40}$/.test(sesion)) { sesion = nuevoId(); ss("pew1_v_s", sesion); }

  /* De dónde llegó: se guarda con la primera página de la sesión y viaja con cada señal. */
  var llegada = null;
  try { llegada = JSON.parse(ss("pew1_v_l") || "null"); } catch (e) {}
  if (!llegada) {
    var q = new URLSearchParams(location.search), ref = "";
    try { var h = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, "") : ""; ref = /sarkpew1\.com$/.test(h) ? "" : h; } catch (e) {}
    var ua = nav.userAgent || "";
    llegada = {
      referente: ref,
      utm_source: q.get("utm_source"), utm_medium: q.get("utm_medium"), utm_campaign: q.get("utm_campaign"),
      utm_content: q.get("utm_content"), utm_term: q.get("utm_term"),
      fbclid: q.has("fbclid"), gclid: q.has("gclid") || q.has("gbraid") || q.has("wbraid"), ttclid: q.has("ttclid"),
      app: /Instagram/i.test(ua) ? "instagram" : /FBAN|FBAV|FB_IAB/i.test(ua) ? "facebook" : "",
      entrada: location.pathname + (location.hash || "")
    };
    ss("pew1_v_l", JSON.stringify(llegada));
  }

  function aparato() {
    var ua = nav.userAgent || "", w = Math.min(screen.width || 0, screen.height || 0);
    var d = /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) ? "tablet" : /Mobi|iPhone|Android/i.test(ua) || (w && w < 600) ? "movil" : "escritorio";
    var b = /Instagram/i.test(ua) ? "Instagram" : /FBAN|FBAV/i.test(ua) ? "Facebook" : /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera"
      : /SamsungBrowser/.test(ua) ? "Samsung" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Otro";
    var o = /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Otro";
    var z = ""; try { z = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    return { dispositivo: d, navegador: b, so: o, idioma: (nav.language || "").slice(0, 12), zona: z };
  }

  function ruta() { return location.pathname + (location.hash && location.hash !== "#" ? location.hash : ""); }
  function obra() { var m = /^#\/p\/([^/?#]+)/.exec(location.hash || ""); return m ? decodeURIComponent(m[1]) : null; }

  var cola = [], timer = null, ubicada = ss("pew1_v_g") === "1", ultimoMov = Date.now();
  function enviar(latido) {
    timer = null;
    if (!cola.length && !latido) return;
    var eventos = cola.splice(0, 12);
    var cuerpo = { accion: "registrar", sesion: sesion, eventos: eventos, llegada: llegada, aparato: aparato(),
                   geo: !ubicada && eventos.length > 0, ruta: ruta(), titulo: document.title.slice(0, 120) };
    var json = JSON.stringify(cuerpo);
    // La primera vez se espera la respuesta para saber si quedó ubicada;
    // después basta un envío que sobreviva al cambio de página.
    if (cuerpo.geo && window.fetch) {
      fetch(URL_FN, { method: "POST", body: json, keepalive: true, headers: { "Content-Type": "text/plain" } })
        .then(function (r) { return r.json(); }).then(function (j) { if (j && j.geo) { ubicada = true; ss("pew1_v_g", "1"); } }).catch(function () {});
    } else if (nav.sendBeacon) {
      try { nav.sendBeacon(URL_FN, new Blob([json], { type: "text/plain" })); } catch (e) {}
    } else if (window.fetch) {
      fetch(URL_FN, { method: "POST", body: json, keepalive: true, headers: { "Content-Type": "text/plain" } }).catch(function () {});
    }
    if (cola.length) programar();
  }
  function programar() { if (!timer) timer = setTimeout(function () { enviar(false); }, 400); }

  function poner(evento, extra) {
    ultimoMov = Date.now();
    var e = { evento: evento, ruta: ruta(), titulo: document.title.slice(0, 120) };
    for (var k in extra) if (extra[k] != null) e[k] = extra[k];
    cola.push(e);
    programar();
  }

  /* Lo llama tracking.js en cada pew1Track (con o sin consentimiento de cookies:
     este registro no usa cookies ni identifica a nadie). */
  var MAPA = { view_item: "ver_producto", add_to_cart: "carrito", begin_checkout: "pago", purchase: "compra", generate_lead: "lead", contact: "contacto" };
  window.pew1Visita = function (evento, datos) {
    var ev = MAPA[evento]; if (!ev) return;
    datos = datos || {};
    var it = (datos.items || [])[0] || {}, x = { valor: datos.value != null ? Math.round(datos.value) : null };
    if (ev === "ver_producto" || ev === "carrito") { x.producto = obra(); x.producto_titulo = it.name || null; }
    if (ev === "pago" || ev === "compra") {
      var nombres = (datos.items || []).map(function (i) { return i.name; }).filter(Boolean);
      x.producto_titulo = nombres.join(", ").slice(0, 120) || null;
    }
    if (ev === "compra") x.pedido = datos.transaction_id || null;
    poner(ev, x);
  };

  /* Páginas vistas: la carga y cada cambio de sección de la tienda. */
  var ultima = "";
  function vista() {
    var r = ruta(); if (r === ultima) return; ultima = r;
    // Una ficha de obra se cuenta con «ver_producto» (lo manda la tienda); aquí solo la página.
    setTimeout(function () { poner("vista", { producto: obra() }); }, 60);   // deja que la página ponga su título
  }
  vista();
  window.addEventListener("hashchange", vista);

  /* Latido: solo con la pestaña a la vista. */
  setInterval(function () {
    if (document.visibilityState !== "visible" || Date.now() - ultimoMov > LATIDO_MAX_MS) return;
    enviar(true);
  }, LATIDO_MS);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden" && cola.length) enviar(false); });
  window.addEventListener("pagehide", function () { if (cola.length) enviar(false); });
})();
