/* PEW1 — medición de visitas y ventas: Meta Pixel + Google Analytics 4.
 *
 * Cómo activarlo: pega tus IDs abajo (metaPixelId y ga4Id) y publica.
 * Mientras los dos estén vacíos, este archivo no hace nada: no carga código externo ni muestra aviso.
 *
 * Eventos que se envían (a Meta / a Google):
 *   Ver página ............. PageView / page_view (también al cambiar de sección en la tienda)
 *   Ver un producto ........ ViewContent / view_item
 *   Agregar al carrito ..... AddToCart / add_to_cart
 *   Ir a pagar ............. InitiateCheckout / begin_checkout
 *   Compra pagada .......... Purchase / purchase (solo cuando la base confirma el pago)
 *   Correo en el pop-up .... Lead / generate_lead
 *   Clic en WhatsApp ....... Contact / contact
 */
(function () {
  "use strict";
  var CFG = {
    metaPixelId: "2334208310736281",       // ej. "123456789012345" (Administrador de eventos de Meta)
    ga4Id: "G-FNG2KHDS4B",          // ej. "G-XXXXXXXXXX" (Google Analytics → Flujos de datos)
    pedirConsentimiento: true // muestra un aviso y solo mide si la persona acepta
  };
  var CURRENCY = "CLP";
  var KEY = "pew1_medicion";   // "si" | "no"

  var activo = !!(CFG.metaPixelId || CFG.ga4Id);
  var cargado = false;

  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function pagina() { return location.pathname + location.search + location.hash; }

  function cargar() {
    if (cargado || !activo) return;
    cargado = true;
    if (CFG.metaPixelId) {
      /* Código base oficial de Meta Pixel */
      !function (f, b, e, v, n, t, s) {
        if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
        if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = "2.0"; n.queue = [];
        t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s);
      }(window, document, "script", "https://connect.facebook.net/en_US/fbevents.js");
      window.fbq("init", CFG.metaPixelId);
    }
    if (CFG.ga4Id) {
      var s = document.createElement("script");
      s.async = true;
      s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(CFG.ga4Id);
      document.head.appendChild(s);
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag("js", new Date());
      // La tienda cambia de sección con #/..., así que las vistas se envían a mano.
      window.gtag("config", CFG.ga4Id, { send_page_view: false });
    }
    vista();
    window.addEventListener("hashchange", vista);
  }

  var ultima = "";
  function vista() {
    var p = pagina();
    if (p === ultima) return;
    ultima = p;
    if (window.fbq) window.fbq("track", "PageView");
    if (window.gtag && CFG.ga4Id) window.gtag("event", "page_view", { page_location: location.href, page_path: p, page_title: document.title });
  }

  function puedeMedir() { return activo && (!CFG.pedirConsentimiento || get(KEY) === "si"); }

  /* API para el resto del sitio:
   *   pew1Track("view_item",  { items:[{id,name,category,price,quantity}], value })
   *   pew1Track("add_to_cart",{ items:[…], value })
   *   pew1Track("begin_checkout", { items:[…], value })
   *   pew1Track("purchase",   { transaction_id, items:[…], value, shipping })
   *   pew1Track("generate_lead") · pew1Track("contact")
   */
  var META = { view_item: "ViewContent", add_to_cart: "AddToCart", begin_checkout: "InitiateCheckout",
               purchase: "Purchase", generate_lead: "Lead", contact: "Contact" };
  window.pew1Track = function (evento, datos) {
    // Registro propio de visitas (assets/visitas.js): anónimo y sin cookies, por eso va antes del consentimiento.
    try { if (window.pew1Visita) window.pew1Visita(evento, datos); } catch (e) {}
    if (!puedeMedir()) return;
    if (!cargado) cargar();
    datos = datos || {};
    var items = datos.items || [];
    if (window.fbq && META[evento]) {
      var m = { currency: CURRENCY };
      if (datos.value != null) m.value = datos.value;
      if (items.length) {
        m.content_ids = items.map(function (i) { return String(i.id); });
        m.contents = items.map(function (i) { return { id: String(i.id), quantity: i.quantity || 1 }; });
        m.content_type = "product";
        m.num_items = items.reduce(function (a, i) { return a + (i.quantity || 1); }, 0);
        if (items.length === 1 && items[0].name) m.content_name = items[0].name;
      }
      // eventID = n° de pedido: permite no contar doble cuando se sume la API de conversiones.
      window.fbq("track", META[evento], m, datos.transaction_id ? { eventID: datos.transaction_id } : undefined);
    }
    if (window.gtag && CFG.ga4Id) {
      var g = { currency: CURRENCY };
      if (datos.value != null) g.value = datos.value;
      if (datos.transaction_id) g.transaction_id = datos.transaction_id;
      if (datos.shipping != null) g.shipping = datos.shipping;
      if (items.length) g.items = items.map(function (i) {
        return { item_id: String(i.id), item_name: i.name, item_category: i.category, item_variant: i.variant, price: i.price, quantity: i.quantity || 1 };
      });
      window.gtag("event", evento, g);
    }
  };

  // Clics en cualquier link de WhatsApp
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href*="wa.me/"]') : null;
    if (a) window.pew1Track("contact");
  }, true);

  function aviso() {
    var st = document.createElement("style");
    st.textContent =
      ".pw-consent{position:fixed;left:16px;bottom:16px;z-index:9998;max-width:420px;background:#0d0f15;color:#e8e8ea;" +
      "border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:14px 16px;font:13px/1.45 Montserrat,system-ui,sans-serif;" +
      "box-shadow:0 10px 30px rgba(0,0,0,.45)}" +
      ".pw-consent p{margin:0 0 10px}.pw-consent div{display:flex;gap:8px}" +
      ".pw-consent button{flex:1;border-radius:999px;padding:8px 12px;font:600 13px Montserrat,system-ui,sans-serif;cursor:pointer;" +
      "border:1px solid rgba(255,255,255,.25);background:transparent;color:#e8e8ea}" +
      ".pw-consent button.si{background:#ff7a00;border-color:#ff7a00;color:#0d0f15}" +
      "@media (max-width:560px){.pw-consent{left:10px;right:76px;bottom:10px;max-width:none;padding:9px 11px;font-size:12px;line-height:1.35}" +
      ".pw-consent p{margin:0 0 7px}.pw-consent button{padding:6px 10px;font-size:12px}}";
    document.head.appendChild(st);
    var box = document.createElement("div");
    box.className = "pw-consent";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Aviso de medición");
    box.innerHTML = "<p>Uso cookies para medir visitas y mostrar mis obras a quien le pueden interesar.</p>" +
      '<div><button type="button" class="no">No, gracias</button><button type="button" class="si">Aceptar</button></div>';
    box.querySelector(".si").onclick = function () { set(KEY, "si"); box.remove(); cargar(); };
    box.querySelector(".no").onclick = function () { set(KEY, "no"); box.remove(); };
    document.body.appendChild(box);
  }

  if (!activo) return;
  function iniciar() {
    if (!CFG.pedirConsentimiento || get(KEY) === "si") cargar();
    else if (get(KEY) !== "no") aviso();
  }
  if (document.body) iniciar(); else document.addEventListener("DOMContentLoaded", iniciar);
})();
