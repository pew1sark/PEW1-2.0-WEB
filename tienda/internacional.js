/* Checkout internacional PEW1; la tienda no decide montos ni aprueba pagos. */
(function () {
  "use strict";
  const CFG = window.TIENDA_CONFIG || {};
  const RETORNO = "pew1_paypal_retorno_v1";
  const CART_KEY = "pew1_carrito_v1";
  const CARRITO_AL_PAGAR = "pew1_paypal_carrito_v1";
  const names = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["es"], { type: "region" }) : null;
  // ISO 3166-1. Seleccionar un destino no confirma cobertura, tarifa ni forma de pago.
  const destinos = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
  // PayPal REST country codes ∩ PayPal Offerings Worldwide, revisado 2026-12-19.
  // Solo informa si se puede solicitar un enlace; no habilita ni garantiza el cobro.
  const destinosConsultaPayPal = new Set("AD AE AG AI AL AM AO AR AT AU AW AZ BA BB BE BF BG BH BI BJ BM BN BO BR BS BT BW BY BZ CA CD CG CH CI CK CM CO CR CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GI GL GM GN GP GR GT GW GY HK HN HR HU ID IE IL IN IS IT JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LC LI LK LS LT LU LV MA MC MD ME MG MH MK ML MN MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PL PM PN PT PW PY QA RE RO RS RW SA SB SC SE SG SH SI SJ SK SL SM SN SO SR ST SV SZ TC TD TG TH TJ TM TN TO TT TV TW TZ UA UG US UY VA VC VE VG VN VU WF WS YE YT ZA ZM ZW".split(" "));
  const puedeConsultarPayPal = code => destinosConsultaPayPal.has(code);
  const nombrePais = code => names?.of(code) || code;
  const paisRegistrado = code => destinos.includes(code) || !!settings?.paises.includes(code) || !!settings?.paises_acuarelas.includes(code);
  function opcionesPaises() {
    return Array.from(new Set([...destinos, ...(settings?.paises || []), ...(settings?.paises_acuarelas || [])]))
      .map(code => [code, nombrePais(code)]).sort((a,b) => a[1].localeCompare(b[1], "es"))
      .map(([code,nombre]) => `<option value="${code}">${esc(nombre)}</option>`).join("");
  }
  const usd = new Intl.NumberFormat("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function saved(store, key) { try { return window[store].getItem(key); } catch (_) { return null; } }
  function write(store,key,v) { try { window[store][v == null ? "removeItem" : "setItem"](key, v); } catch (_) {} }
  const ids = new Set(["42729430351969","45817346719841","42729430483041","42729383788641","46191644049505","49462214164577","49462214262881","acuarela-entre-verdes-30x40","acuarela-rio-dorado-30x40","acuarela-orilla-rio-30x40"]);
  let settings = null;
  const isSandbox = () => settings?.modo === "sandbox";
  const eligible = id => !!settings && ids.has(String(id));
  const aplica = lines => lines.length > 0 && lines.every(({v,q}) => q === 1 && eligible(v.id));
  const acuarelas = new Set(["acuarela-entre-verdes-30x40","acuarela-rio-dorado-30x40","acuarela-orilla-rio-30x40"]);
  const admitePayPal = (lines, pais) => aplica(lines) && (
    settings.paises.includes(pais) || (settings.paises_acuarelas.includes(pais) && lines.every(({v}) => acuarelas.has(String(v.id)))));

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
      const listar = value => [...new Set((Array.isArray(value) ? value : []).filter(p => /^[A-Z]{2}$/.test(p) && p !== "CL"))];
      const allowed = listar(j.paises), watercolors = listar(j.paises_acuarelas);
      if (!allowed.length && !watercolors.length) return;
      settings = { ...j, paises: allowed, paises_acuarelas: watercolors };
      listener();
    } catch (_) { /* La caída de PayPal no altera Mercado Pago ni WhatsApp. */ }
  }

  // Valores del catálogo de estados/provincias de PayPal REST (no confundir con ISO 3166-2).
  // https://developer.paypal.com/reference/state-codes
  const provinciasCA = {
    AB:["Alberta"], BC:["British Columbia","Colombie-Britannique"], MB:["Manitoba"],
    NB:["New Brunswick","Nouveau-Brunswick"], NL:["Newfoundland and Labrador","Terre-Neuve-et-Labrador"],
    NT:["Northwest Territories","Territoires du Nord-Ouest"], NS:["Nova Scotia","Nouvelle-Écosse"], NU:["Nunavut"],
    ON:["Ontario"], PE:["Prince Edward Island","Île-du-Prince-Édouard"], QC:["Quebec","Québec"],
    SK:["Saskatchewan"], YT:["Yukon"]
  };
  const estadosMX = {
    AGS:"Aguascalientes", BC:"Baja California", BCS:"Baja California Sur", CAMP:"Campeche",
    CHIS:"Chiapas", CHIH:"Chihuahua", CDMX:"Ciudad de México", COAH:"Coahuila", COL:"Colima",
    DGO:"Durango", MEX:"Estado de México", GTO:"Guanajuato", GRO:"Guerrero", HGO:"Hidalgo",
    JAL:"Jalisco", MICH:"Michoacán", MOR:"Morelos", NAY:"Nayarit", NL:"Nuevo León", OAX:"Oaxaca",
    PUE:"Puebla", QRO:"Querétaro", "Q ROO":"Quintana Roo", SLP:"San Luis Potosí", SIN:"Sinaloa",
    SON:"Sonora", TAB:"Tabasco", TAMPS:"Tamaulipas", TLAX:"Tlaxcala", VER:"Veracruz", YUC:"Yucatán", ZAC:"Zacatecas"
  };
  function opcionesRegion(pais) {
    const frances = /^fr(?:-|$)/i.test(navigator.language || "");
    const entradas = pais === "CA"
      ? Object.entries(provinciasCA).map(([code,[en,fr]]) => [code, frances ? fr || en : en])
      : Object.entries(estadosMX);
    return entradas.sort(([,a],[,b]) => a.localeCompare(b, pais === "MX" ? "es-MX" : frances ? "fr-CA" : "en-CA"))
      .map(([code,nombre]) => `<option value="${esc(code)}">${esc(nombre)}</option>`).join("");
  }
  const salidaChile = "El despacho se prepara una vez completados los trámites de salida de Chile que correspondan.";
  function postalCanonico(pais, raw) {
    if (pais === "MX") return /^\d{5}$/.test(raw.trim()) ? raw.trim() : null;
    const limpio = raw.toUpperCase().replace(/\s+/g, "");
    return /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(limpio) ? limpio.slice(0,3) + " " + limpio.slice(3) : null;
  }

  function mount(root, {lines, totals, items, coupon, blocked, pais, quitarCodigo, bloquearCambio}) {
    const anchor = root.querySelector("[data-int-mount]");
    if (!anchor || !admitePayPal(lines, pais)) return;
    const FX = window.PEW1_MONEDA;
    const direccionValidada = pais === "CA" || pais === "MX";
    const divisas = (FX?.opciones || ["USD"]).map(m => `<option value="${m}">${m}</option>`).join("");
    anchor.innerHTML = `<section class="paypal-int">
      ${isSandbox() ? '<p class="note">Prueba de PayPal: no ingreses datos de clientes ni medios de pago reales.</p>' : ""}
      ${blocked ? '<p class="note" role="status">Confirma la disponibilidad en el carrito antes de continuar.</p>' : coupon ?
        '<p class="note" role="status">Este código solo aplica al pago en Chile. Quita el código para continuar con PayPal.</p><button class="intl-link" type="button" data-int-quitar>Quitar código</button>' : `
      <form class="form" data-international>
        <h2 class="checkout-step">Contacto</h2>
        <div class="two"><label>Correo<input name="email" type="email" required autocomplete="email" maxlength="160" placeholder=" "></label>
          <label>Teléfono<input name="telefono" type="tel" required autocomplete="tel" maxlength="50" placeholder=" "></label></div>
        <h2 class="checkout-step">Entrega internacional</h2>
        <p class="note">Envío gratis para estas obras. Pueden aplicar gastos de importación. ${salidaChile}</p>
        <label>Nombre y apellido<input name="nombre" required autocomplete="name" maxlength="120" placeholder=" "></label>
        <label>Dirección<input name="direccion" required autocomplete="street-address" maxlength="240" placeholder=" "></label>
        <div class="two"><label>Ciudad<input name="comuna" required autocomplete="address-level2" maxlength="100" placeholder=" "></label>
          ${direccionValidada ? `<label>${pais === "CA" ? "Provincia o territorio" : "Estado"}<select name="region" autocomplete="address-level1" required><option value="">Selecciona…</option>${opcionesRegion(pais)}</select></label>`
            : '<label>Región o estado<input name="region" autocomplete="address-level1" maxlength="100"></label>'}</div>
        ${direccionValidada ? `<label>Código postal<input name="codigo_postal" autocomplete="postal-code" ${pais === "CA" ? 'placeholder="K1A 0B1" autocapitalize="characters" spellcheck="false" maxlength="12"' : 'placeholder="02860" inputmode="numeric" maxlength="7"'} required></label>`
          : '<label>Código postal (si aplica)<input name="codigo_postal" autocomplete="postal-code" maxlength="24"></label>'}
        <label>Moneda de referencia para el resumen<select data-int-divisa>${divisas}</select></label>
        <label class="check"><input type="checkbox" name="acepto" required> Acepto las condiciones de <a href="./#/info/despacho" target="_blank" rel="noopener">despacho</a> y <a href="./#/info/cambios" target="_blank" rel="noopener">cambios y devoluciones</a>.</label>
        <p class="note">Al preparar el pago, reservamos temporalmente la obra. No se realiza ningún cobro hasta que lo autorices en PayPal.</p>
        <p class="err" data-int-error role="alert"></p><button class="btn" type="submit">Preparar pago y revisar total</button>
      </form><div data-int-review hidden></div>`}</section>`;
    const quitar = anchor.querySelector("[data-int-quitar]");
    if (quitar) quitar.onclick = quitarCodigo;
    const cartSnapshot = saved("localStorage", CART_KEY);
    const form = anchor.querySelector("form");
    if (!form) { root.querySelector("[data-int-total]").textContent = "Total por confirmar"; return; }
    const submit = form.querySelector('button[type="submit"]'), err = form.querySelector("[data-int-error]");
    const divisa = anchor.querySelector("[data-int-divisa]");
    const previa = root.querySelector("[data-int-total]");
    const revision = anchor.querySelector("[data-int-review]");
    let pendienteResumen = 0;
    const estimado = Math.round((totals.subtotal - totals.descuento) * 100 / settings.clp_por_usd) / 100;
    function display(div, usdFinal, exacto, secondary) {
      const render = texto => { div.textContent = texto; if (secondary) secondary.textContent = texto; };
      const request = ++pendienteResumen;
      const codigo = divisa.value;
      render(`${exacto ? "Total que cobra PayPal" : "Total estimado en PayPal"}: ${formatUSD(usdFinal)}.`);
      if (codigo === "USD") return;
      void FX?.mostrarUSD(usdFinal, codigo).then(texto => {
        if (request !== pendienteResumen || !div.isConnected || !form.isConnected) return;
        if (texto) render(`≈ ${texto} (referencia). ${exacto ? "PayPal cobra" : "Total estimado en PayPal:"} ${formatUSD(usdFinal)}. El importe final en tu moneda puede variar.`);
        else render(div.textContent + ` Sin una tasa confiable para ${codigo}; se muestra en USD.`);
      });
    }
    divisa.value = FX?.monedaParaDestino(pais) || "USD";
    divisa.addEventListener("change", () => display(previa, estimado, false));
    display(previa, estimado, false);

    const postal = form.elements.codigo_postal;
    function verificarPostal(normalizar = false) {
      if (!direccionValidada) return;
      const canonico = postalCanonico(pais, postal.value);
      if (canonico && normalizar) postal.value = canonico;
      postal.setCustomValidity(postal.value && !canonico
        ? (pais === "CA" ? "Ingresa un código postal como K1A 0B1." : "Ingresa un código postal de cinco dígitos.") : "");
    }
    if (direccionValidada) {
      postal.addEventListener("input", () => verificarPostal());
      postal.addEventListener("blur", () => verificarPostal(true));
    }
    let pending = false, lastData, solicitud;
    form.addEventListener("submit", async e => {
      e.preventDefault();
      verificarPostal(true);
      if (pending || !form.reportValidity()) return;
      const comprador = { ...Object.fromEntries(new FormData(form)), pais }; delete comprador.acepto;
      if (!admitePayPal(lines, comprador.pais)) return;
      if (cartSnapshot !== saved("localStorage", CART_KEY)) { err.textContent = "El carrito cambió. Revisa tus productos antes de pagar."; return; }
      const next = JSON.stringify({comprador,items,cupon:coupon || null});
      if (next !== lastData) { solicitud = crypto.randomUUID(); lastData = next; }
      pending = true; submit.disabled = true; bloquearCambio?.(true); err.textContent = "";
      try {
        const j = await api("internacional_crear", {...JSON.parse(next),solicitud},timeout(18000));
        // This can happen if eligibility changes on the server between selection and submission.
        if (j.estado === "cotizar") { err.textContent = "No se creó un cobro. Coordina por WhatsApp con la referencia " + j.numero + "."; return; }
        if (j.estado !== "creado" || !/^PEW-[A-F0-9]{6}$/i.test(j.numero || "")) throw Error("No se pudo iniciar el pago.");
        if (!anchor.isConnected || cartSnapshot !== saved("localStorage", CART_KEY)) { err.textContent = "El carrito cambió. No se inició ningún cobro."; return; }
        if (!Number.isFinite(j.total_usd) || j.total_usd <= 0) throw Error("No se pudo verificar el total en USD.");
        const href = approvalUrl(j.init_point);
        form.hidden = true;
        revision.hidden = false;
        revision.innerHTML = `<h3 tabindex="-1">Resumen final</h3><p aria-live="polite"></p><p class="note">El envío de estas obras es gratis. ${salidaChile} El cobro se autoriza en PayPal; no se ha realizado ningún cargo.</p><a class="btn" rel="noreferrer">Continuar a PayPal</a> <button class="intl-link" type="button">Editar los datos</button>`;
        display(previa, j.total_usd, true, revision.querySelector("[aria-live]"));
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
          revision.hidden = true; form.hidden = false;
          display(previa, estimado, false);
          form.elements.email.focus();
        });
        revision.querySelector("h3").focus();
      } catch (e) { err.textContent = e.message + " Puedes reintentar o coordinar por WhatsApp."; }
      finally { pending = false; submit.disabled = false; if (anchor.isConnected) bloquearCambio?.(false); }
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

  window.TIENDA_INTERNACIONAL = { init, eligible, aplica, admitePayPal, puedeConsultarPayPal, opcionesPaises, paisRegistrado, nombrePais, mount, renderReturn };
})();
