/* Checkout internacional PEW1; la tienda no decide montos ni aprueba pagos. */
(function () {
  "use strict";
  const CFG = window.TIENDA_CONFIG || {};
  const RETORNO = "pew1_paypal_retorno_v1";
  const CART_KEY = "pew1_carrito_v1";
  const CARRITO_AL_PAGAR = "pew1_paypal_carrito_v1";
  const names = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["es"], { type: "region" }) : null;
  const usd = new Intl.NumberFormat("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function saved(store, key) { try { return window[store].getItem(key); } catch (_) { return null; } }
  function write(store,key,v) { try { window[store][v == null ? "removeItem" : "setItem"](key, v); } catch (_) {} }
  const ids = new Set(["42729430351969","45817346719841","42729430483041","42729383788641","46191644049505","49462214164577","49462214262881","acuarela-entre-verdes-30x40","acuarela-rio-dorado-30x40","acuarela-orilla-rio-30x40"]);
  let settings = null, preferInternational = false;
  const isSandbox = () => settings?.modo === "sandbox";
  const eligible = id => !!settings && ids.has(String(id));
  const useInternational = () => { preferInternational = true; };
  const formatUSD = n => "USD " + usd.format(n);
  function timeout(ms) {
    if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
    const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal;
  }
  async function api(accion, data = {}, signal) {
    if (!CFG.apiUrl) throw new Error("El servicio de pagos no está disponible.");
    const r = await fetch(CFG.apiUrl, { method: "POST", headers: { "Content-Type": "application/json" }, signal,
      body: JSON.stringify({ accion, ...data }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) {
      const err = new Error(j.error || "No pudimos procesar la solicitud. Inténtalo de nuevo.");
      err.code = j.codigo || j.error || ""; err.status = r.status;
      throw err;
    }
    return j;
  }


  async function init(listener) {
    if (!CFG.apiUrl) return;
    try {
      const j = await api("internacional_config", {}, timeout(3000));
      if (!j.activo || !j.gratis_en_originales || !Number.isFinite(j.clp_por_usd) || j.clp_por_usd <= 0) return;
      if ((j.modo !== "live" && j.modo !== "sandbox") || (j.modo === "sandbox" && CFG.internacionalSandbox !== true)) return;
      const allowed = [...new Set((Array.isArray(j.paises) ? j.paises : []).filter(p => /^[A-Z]{2}$/.test(p) && p !== "CL"))];
      if (!allowed.length) return;
      settings = { ...j, paises: allowed };
      listener();
    } catch (_) { /* La caída de PayPal no altera Mercado Pago ni WhatsApp. */ }
  }

  function mount(root, {lines, totals, items, coupon, blocked}) {
    const anchor = root.querySelector("[data-int-mount]");
    if (!anchor || !lines.length || !lines.every(({v,q}) => q === 1 && eligible(v.id))) return;
    const countryOptions = settings.paises.map(code => [code, names ? names.of(code) : code])
      .sort((a,b) => a[1].localeCompare(b[1], "es"))
      .map(([code,nombre]) => `<option value="${code}">${esc(nombre)}</option>`).join("");
    const FX = window.PEW1_MONEDA;
    const divisas = (FX?.opciones || ["USD"]).map(m => `<option value="${m}">${m}</option>`).join("");
    const open = preferInternational; preferInternational = false;
    anchor.innerHTML = `<details ${open ? "open" : ""} class="paypal-int"><summary><b>Comprar desde el extranjero con PayPal</b></summary>
      <p class="note">Envío internacional gratis en estas obras para destinos habilitados, sin mínimo. Pago en USD. Si tu destino no aparece, coordina por WhatsApp arriba. Pueden aplicar impuestos de importación.</p>
      ${isSandbox() ? '<p class="note">Prueba de PayPal: no ingreses datos de clientes ni medios de pago reales.</p>' : ""}
      ${blocked ? '<p class="note" role="status">Confirma la disponibilidad y cualquier descuento en el carrito antes de continuar.</p>' : `
      <p data-int-previa aria-live="polite"></p>
      <form class="form" data-international>
        <label>País de entrega<select name="pais" required autocomplete="country"><option value="">Elige el país</option>${countryOptions}</select></label>
        <label>Moneda del resumen (referencia)<select data-int-divisa>${divisas}</select></label>
        <label>Nombre y apellido<input name="nombre" required autocomplete="name" maxlength="120"></label>
        <div class="two"><label>Correo<input name="email" type="email" required autocomplete="email" maxlength="160"></label>
          <label>Teléfono<input name="telefono" type="tel" required autocomplete="tel" maxlength="50"></label></div>
        <label>Dirección<input name="direccion" required autocomplete="street-address" maxlength="240"></label>
        <div class="two"><label>Ciudad<input name="comuna" required autocomplete="address-level2" maxlength="100"></label>
          <label>Región o estado<input name="region" autocomplete="address-level1" maxlength="100"></label></div>
        <label>Código postal (si aplica)<input name="codigo_postal" autocomplete="postal-code" maxlength="24"></label>
        <label class="check"><input type="checkbox" name="acepto" required> Acepto las condiciones de <a href="./#/info/despacho" target="_blank" rel="noopener">despacho</a> y <a href="./#/info/cambios" target="_blank" rel="noopener">cambios y devoluciones</a>.</label>
        <p class="note">Al preparar el pago, reservamos temporalmente la obra. No se realiza ningún cobro hasta que lo autorices en PayPal.</p>
        <p class="err" data-int-error role="alert"></p><button class="btn" type="submit">Preparar pago y revisar total</button>
      </form><div data-int-review hidden></div>`}</details>`;
    const cartSnapshot = saved("localStorage", CART_KEY);
    const form = anchor.querySelector("form");
    if (!form) return;
    const submit = form.querySelector('button[type="submit"]'), err = form.querySelector("[data-int-error]");
    const divisa = anchor.querySelector("[data-int-divisa]");
    const previa = anchor.querySelector("[data-int-previa]");
    const revision = anchor.querySelector("[data-int-review]");
    let pendienteResumen = 0, eleccionManual = false;
    const estimado = Math.round((totals.subtotal - totals.descuento) * 100 / settings.clp_por_usd) / 100;
    function display(div, usdFinal, exacto) {
      const request = ++pendienteResumen;
      const codigo = divisa.value;
      div.textContent = `${exacto ? "Total que cobra PayPal" : "Total estimado en PayPal"}: ${formatUSD(usdFinal)}.`;
      if (codigo === "USD") return;
      void FX?.mostrarUSD(usdFinal, codigo).then(texto => {
        if (request !== pendienteResumen || !div.isConnected) return;
        if (texto) div.textContent = `≈ ${texto} (referencia). ${exacto ? "PayPal cobra" : "Total estimado en PayPal:"} ${formatUSD(usdFinal)}. El importe final en tu moneda puede variar.`;
        else div.textContent += ` Sin una tasa confiable para ${codigo}; se muestra en USD.`;
      });
    }
    divisa.value = FX?.monedaParaDestino("") || "USD";
    form.elements.pais.addEventListener("change", () => {
      if (!eleccionManual) divisa.value = FX?.monedaParaDestino(form.elements.pais.value) || "USD";
      display(previa, estimado, false);
    });
    divisa.addEventListener("change", () => { eleccionManual = true; display(previa, estimado, false); });
    display(previa, estimado, false);

    let pending = false, lastData, solicitud;
    form.addEventListener("submit", async e => {
      e.preventDefault();
      if (pending || !form.reportValidity()) return;
      const comprador = Object.fromEntries(new FormData(form)); delete comprador.acepto;
      if (!settings.paises.includes(comprador.pais)) return;
      if (cartSnapshot !== saved("localStorage", CART_KEY)) { err.textContent = "El carrito cambió. Revisa tus productos antes de pagar."; return; }
      const next = JSON.stringify({comprador,items,cupon:coupon || null});
      if (next !== lastData) { solicitud = crypto.randomUUID(); lastData = next; }
      pending = true; submit.disabled = true; err.textContent = "";
      try {
        const j = await api("internacional_crear", {...JSON.parse(next),solicitud},timeout(18000));
        // This can happen if eligibility changes on the server between selection and submission.
        if (j.estado === "cotizar") { err.textContent = "No se creó un cobro. Coordina por WhatsApp con la referencia " + j.numero + "."; return; }
        if (j.estado !== "creado" || !/^PEW-[A-F0-9]{6}$/i.test(j.numero || "")) throw Error("No se pudo iniciar el pago.");
        if (!anchor.isConnected || cartSnapshot !== saved("localStorage", CART_KEY)) { err.textContent = "El carrito cambió. No se inició ningún cobro."; return; }
        if (!Number.isFinite(j.total_usd) || j.total_usd <= 0) throw Error("No se pudo verificar el total en USD.");
        const href = approvalUrl(j.init_point);
        form.hidden = true; previa.hidden = true;
        revision.hidden = false;
        revision.innerHTML = '<h3 tabindex="-1">Resumen final</h3><p aria-live="polite"></p><p class="note">El envío de estas obras es gratis. El cobro se autoriza en PayPal; no se ha realizado ningún cargo.</p><a class="btn" rel="noreferrer">Continuar a PayPal</a> <button class="intl-link" type="button">Editar los datos</button>';
        display(revision.querySelector("[aria-live]"), j.total_usd, true);
        const pagar = revision.querySelector("a");
        pagar.href = href;
        pagar.addEventListener("click", ev => {
          if (!revision.isConnected || cartSnapshot !== saved("localStorage", CART_KEY)) {
            ev.preventDefault(); pagar.removeAttribute("href");
            revision.querySelector(".note").textContent = "El carrito cambió. Vuelve al carrito para revisar los productos.";
            return;
          }
          write("sessionStorage", CARRITO_AL_PAGAR, JSON.stringify({numero:j.numero,snapshot:cartSnapshot}));
        });
        revision.querySelector("button").addEventListener("click", () => {
          revision.hidden = true; form.hidden = false; previa.hidden = false;
          display(previa, estimado, false);
          form.elements.pais.focus();
        });
        revision.querySelector("h3").focus();
      } catch (e) { err.textContent = e.message + " Puedes reintentar o coordinar por WhatsApp."; }
      finally { pending = false; submit.disabled = false; }
    });
  }

  function approvalUrl(value) {
    const u = new URL(value);
    const hostname = isSandbox() ? "www.sandbox.paypal.com" : "www.paypal.com";
    if (u.origin !== "https://" + hostname || u.username || u.password || u.pathname !== "/checkoutnow") {
      throw new Error("No pudimos validar el enlace de PayPal. No se inició el pago.");
    }
    return u.href;
  }

  function renderReturn() {
    const area = document.querySelector("[data-paypal-result]");
    if (!area) return;
    const h1 = area.querySelector("h1"), msg = area.querySelector("[data-paypal-text]");
    const retry = area.querySelector("[data-paypal-retry]");
    const orderText = area.querySelector("[data-paypal-numero]");
    const q = new URLSearchParams(location.search);
    if (q.get("resultado") === "cancelado") {
      write("sessionStorage", RETORNO, null);
      h1.textContent = "Cancelaste el pago en PayPal";
      msg.textContent = "Tu carrito sigue guardado. Si tienes dudas sobre un posible cargo, consulta PayPal antes de volver a pagar.";
      history.replaceState(null, "", location.pathname);
      return;
    }
    let token, numero, llave;
    if (q.has("numero") || q.has("llave") || q.has("token")) {
      numero = q.get("numero"); llave = q.get("llave"); token = q.get("token");
      history.replaceState(null, "", location.pathname);
    } else {
      try { ({ numero, llave, token } = JSON.parse(saved("sessionStorage", RETORNO) || "{}")); } catch (_) {}
    }
    if (!/^PEW-[A-F0-9]{6}$/i.test(numero || "") || !/^[A-Za-z0-9_-]{12,150}$/.test(llave || "") || !/^[A-Za-z0-9-]{8,128}$/.test(token || "")) {
      h1.textContent = "No encontramos un pago para confirmar";
      msg.textContent = "Si ya aprobaste un cargo en PayPal, revisa tu cuenta o escríbenos antes de volver a pagar.";
      return;
    }
    write("sessionStorage", RETORNO, JSON.stringify({ numero, llave, token }));
    orderText.textContent = "Pedido " + numero;
    orderText.hidden = false;
    async function confirmar() {
      retry.hidden = true;
      h1.textContent = "Confirmando tu pago en PayPal…";
      msg.textContent = "La aprobación en PayPal aún debe confirmarse con la tienda.";
      try {
        const j = await api("internacional_capturar", { numero, llave, token }, timeout(20000));
        if (j.estado === "pagado") {
          h1.textContent = "¡Pago confirmado!";
          msg.textContent = "Tu compra fue registrada. Guarda el número de pedido por si necesitas contactarnos.";
          try {
            const checkout = JSON.parse(saved("sessionStorage", CARRITO_AL_PAGAR) || "{}");
            if (checkout.numero === numero && checkout.snapshot === saved("localStorage", CART_KEY)) write("localStorage", CART_KEY, null);
          } catch (_) {}
          write("sessionStorage", CARRITO_AL_PAGAR, null);
          write("sessionStorage", RETORNO, null);
          return;
        }
        if (j.estado === "rechazado" || j.estado === "vencido") {
          h1.textContent = j.estado === "vencido" ? "La sesión de pago venció" : "El pago no se completó";
          msg.textContent = "Tu carrito sigue guardado. Revisa tu cuenta PayPal antes de volver a pagar si tienes dudas sobre un posible cargo.";
          write("sessionStorage", RETORNO, null);
          return;
        }
        if (j.estado !== "pendiente") throw new Error("Aún no pudimos verificar tu pago.");
        h1.textContent = "Pago pendiente de confirmación";
        msg.textContent = "Todavía no tenemos una confirmación definitiva de PayPal. No vuelvas a pagar por el mismo pedido.";
      } catch (_) {
        h1.textContent = "No pudimos confirmar el pago";
        msg.textContent = "Reintenta la comprobación o escríbenos con tu número de pedido. No vuelvas a pagar sin revisar tu cuenta.";
      }
      retry.hidden = false;
    }
    retry.addEventListener("click", confirmar);
    confirmar();
  }

  window.TIENDA_INTERNACIONAL = { init, eligible, useInternational, mount, renderReturn };
})();
