/* PEW1: conversión orientativa de la vitrina. No participa en carrito, pago ni despacho. */
(() => {
  "use strict";
  const selector = document.querySelector("[data-fx-selector]");
  const zona = document.querySelector("[data-fx-control]");
  const nota = document.querySelector("[data-fx-nota]");
  const app = document.getElementById("app");
  if (!selector || !zona || !nota || !app) return;

  const MONEDAS = new Set(Array.from(selector.options).map(o => o.value));
  const LOCALES = Object.freeze({
    CL:"CLP", US:"USD", MX:"MXN", CA:"CAD", BR:"BRL", AR:"ARS", CO:"COP", PE:"PEN",
    EC:"USD", SV:"USD", PA:"USD", GB:"GBP", UY:"UYU", BO:"BOB", PY:"PYG", AU:"AUD",
    NZ:"NZD", CH:"CHF", JP:"JPY", ES:"EUR", FR:"EUR", DE:"EUR", IT:"EUR", PT:"EUR",
    NL:"EUR", BE:"EUR", AT:"EUR", IE:"EUR", FI:"EUR", GR:"EUR", HR:"EUR", SK:"EUR",
    SI:"EUR", EE:"EUR", LV:"EUR", LT:"EUR", LU:"EUR", MT:"EUR", CY:"EUR", BG:"EUR"
  });
  const ZONAS = Object.freeze({
    "America/Santiago":"CL","America/Punta_Arenas":"CL","America/Coyhaique":"CL","Pacific/Easter":"CL",
    "America/Mexico_City":"MX","America/Monterrey":"MX","America/Merida":"MX",
    "America/New_York":"US","America/Chicago":"US","America/Denver":"US","America/Los_Angeles":"US",
    "America/Toronto":"CA","America/Vancouver":"CA","America/Sao_Paulo":"BR",
    "America/Argentina/Buenos_Aires":"AR","America/Buenos_Aires":"AR","America/Bogota":"CO",
    "America/Lima":"PE","America/Guayaquil":"EC","America/Montevideo":"UY","America/La_Paz":"BO",
    "America/Asuncion":"PY","Europe/London":"GB","Europe/Madrid":"ES","Europe/Lisbon":"PT",
    "Europe/Berlin":"DE","Europe/Paris":"FR","Europe/Rome":"IT","Europe/Zurich":"CH",
    "Australia/Sydney":"AU","Pacific/Auckland":"NZ","Asia/Tokyo":"JP"
  });
  const LLAVE = "pew1_moneda_vitrina";
  const CACHE = "pew1_fx_frankfurter_v2";
  const MAX_DIAS = 6;
  const DIA = 86400000;
  const URL = "https://api.frankfurter.dev/v2/rates?base=CLP&quotes=" + [...MONEDAS].filter(m=>m!=="CLP").sort().join(",");
  function ventana() {
    const hoy = Math.floor(Date.now()/DIA)*DIA;
    const fecha = n => new Date(n).toISOString().slice(0,10);
    return URL + "&from=" + fecha(hoy-MAX_DIAS*DIA) + "&to=" + fecha(hoy);
  }
  const get = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const put = (k,v) => { try { localStorage.setItem(k,v); } catch (_) {} };
  const UTC = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", day: "2-digit", month: "short" });

  function sugerida() {
    let paisZona = "";
    try { paisZona = ZONAS[Intl.DateTimeFormat().resolvedOptions().timeZone] || ""; } catch (_) {}
    if (paisZona) return LOCALES[paisZona] || "CLP";
    for (const lang of navigator.languages || [navigator.language]) {
      try {
        const tag = String(lang || "").split("@")[0].replace(/_/g,"-");
        const region = typeof Intl.Locale === "function" ? new Intl.Locale(tag).region : tag.match(/-([A-Z]{2})(?:-|$)/)?.[1];
        if (region && LOCALES[region]) return LOCALES[region];
      } catch (_) {}
    }
    return "CLP";
  }
  function normalizar(filas) {
    if (!Array.isArray(filas)) return {};
    const result = {};
    const hoy = Math.floor(Date.now()/DIA)*DIA;
    for (const fila of filas) {
      if (!fila || fila.base !== "CLP" || fila.quote === "CLP" || !MONEDAS.has(fila.quote) ||
          !Number.isFinite(fila.rate) || fila.rate <= 0 || fila.rate > 100000 ||
          !/^\d{4}-\d{2}-\d{2}$/.test(fila.date || "")) continue;
      const fecha = Date.parse(fila.date + "T00:00:00Z");
      if (!Number.isFinite(fecha) || new Date(fecha).toISOString().slice(0,10) !== fila.date ||
          fecha < hoy - MAX_DIAS*DIA || fecha > hoy) continue;
      if (!result[fila.quote] || fecha > result[fila.quote].fecha) result[fila.quote] = { tasa: fila.rate, fecha };
    }
    return result;
  }
  function cache() { try { return JSON.parse(get(CACHE) || "{}") || {}; } catch (_) { return {}; } }
  let guardada = cache(), tasas = normalizar(guardada.filas);
  let elegida = MONEDAS.has(get(LLAVE)) ? get(LLAVE) : sugerida();
  if (!MONEDAS.has(elegida)) elegida = "CLP";
  let pendiente = null, ultimaFalla = false;
  function tasasFrescas() { tasas=normalizar(guardada.filas); return tasas; }
  function obtener() {
    if (pendiente) return pendiente;
    if (!window.fetch) return Promise.resolve(false);
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = setTimeout(() => ctl?.abort(), 3500);
    const carga = fetch(ventana(), { credentials: "omit", referrerPolicy: "no-referrer", signal: ctl?.signal })
      .then(r => { if (!r.ok) throw new Error("Sin referencia"); return r.json(); })
      .then(filas => {
        const actuales = normalizar(filas);
        if (!Object.keys(actuales).length) return false;
        const registro = normalizar(guardada.filas);
        const resultado = { ...registro };
        for (const [quote, fila] of Object.entries(actuales)) {
          if (!resultado[quote] || fila.fecha >= resultado[quote].fecha) resultado[quote] = fila;
        }
        const soloValidas = Object.entries(resultado).map(([quote,x]) =>
          ({base:"CLP",quote,rate:x.tasa,date:new Date(x.fecha).toISOString().slice(0,10)}));
        guardada = { consultada: Date.now(), filas: soloValidas };
        tasas = resultado;
        put(CACHE, JSON.stringify(guardada));
        return true;
      }).catch(() => false);
    pendiente=Promise.race([carga,new Promise(r=>setTimeout(()=>r(false),3700))])
      .then(ok=>{ultimaFalla=!ok;})
      .finally(()=>{clearTimeout(timer);pendiente=null;pintar();});
    return pendiente;
  }
  function pintar() {
    tasasFrescas();
    const extranjera = elegida !== "CLP";
    const dato = extranjera ? tasas[elegida] : null;
    let formato = null;
    if (dato) try { formato = new Intl.NumberFormat("es-CL", { style:"currency", currency:elegida, currencyDisplay:"code" }); } catch (_) {}
    for (const p of app.querySelectorAll("[data-fx-clp]")) {
      const base = p.querySelector("[data-fx-base]");
      const fx = p.querySelector("[data-fx-valor]");
      if (!base || !fx) continue;
      const clp = Number(p.dataset.fxClp);
      const valor = dato && Number.isSafeInteger(clp) && clp >= 0 ? dato.tasa*clp : NaN;
      const muestra = !!formato && Number.isFinite(valor) && (clp === 0 || valor >= 0.005);
      const txt = muestra ? (p.dataset.fxDesde === "1" ? "Desde ≈ " : "≈ ") + formato.format(valor) : "";
      if (fx.textContent !== txt) fx.textContent = txt;
      fx.hidden = !muestra;
      const sufijo = p.querySelector("[data-fx-sufijo]");
      if (sufijo) sufijo.hidden = !muestra;
      p.classList.toggle("fx-convertido", muestra);
    }
    nota.hidden = !extranjera;
    if (!extranjera) return;
    const n = nota.querySelector("[data-fx-texto]");
    const credit = nota.querySelector("[data-fx-fuente]");
    const msg = dato && formato
      ? `Montos aproximados en ${elegida} (${UTC.format(dato.fecha)}). Mercado Pago cobra en CLP.`
      : pendiente && !ultimaFalla ? "Consultando la referencia. Por ahora, los precios se muestran en CLP."
      : "Tasa no disponible. Se muestran los precios en CLP.";
    if (n.textContent !== msg) n.textContent = msg;
    credit.hidden = !(dato && formato);
  }
  function seleccionar(m, guardar) {
    elegida = MONEDAS.has(m) ? m : "CLP";
    selector.value = elegida;
    if (guardar) put(LLAVE, elegida);
    ultimaFalla=false;
    const reciente = Number.isFinite(guardada.consultada) && Date.now()-guardada.consultada < 3*3600000 && guardada.consultada <= Date.now()+60000;
    if (elegida !== "CLP" && (!reciente || !tasasFrescas()[elegida])) obtener();
    pintar();
  }

  // Conversión del resumen PayPal, independiente del importe que fijó el servidor.
  function monedaParaDestino(pais) {
    const manual = get(LLAVE);
    if (MONEDAS.has(manual)) return manual;
    return MONEDAS.has(LOCALES[pais]) ? LOCALES[pais] : "USD";
  }
  async function mostrarUSD(montoUSD, codigo) {
    if (!Number.isFinite(montoUSD) || montoUSD <= 0 || !MONEDAS.has(codigo) || codigo === "USD") return null;
    const calcular = () => {
      const refs = tasasFrescas(), usd = refs.USD, local = refs[codigo];
      if (!usd || (codigo !== "CLP" && (!local || local.fecha !== usd.fecha))) return null;
      const monto = montoUSD * (codigo === "CLP" ? 1 : local.tasa) / usd.tasa;
      if (!Number.isFinite(monto) || monto <= 0) return null;
      try { return new Intl.NumberFormat("es-CL", {style:"currency",currency:codigo,currencyDisplay:"code"}).format(monto); }
      catch (_) { return null; }
    };
    const anterior = calcular();
    if (anterior) return anterior;
    await obtener();
    return calcular();
  }
  window.PEW1_MONEDA = Object.freeze({ monedaParaDestino, mostrarUSD, opciones: [...MONEDAS] });

  // El catálogo rehace sus tarjetas al cambiar variantes, ruta y stock; no rehacemos el carrito ni disparamos medición.
  new MutationObserver(records => {
    if (records.some(r => r.type === "childList" && !r.target.closest?.("[data-fx-valor]"))) pintar();
  }).observe(app, { childList: true, subtree: true });
  selector.addEventListener("change",()=>seleccionar(selector.value,true));
  zona.hidden=false;
  seleccionar(elegida,false);
})();
