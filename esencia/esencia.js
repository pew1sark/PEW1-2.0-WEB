/* PEW1 — Esencia: cuenta, saldo, reclamo diario, tienda de canje y reglas.
 *
 * Entrar: Supabase Auth manda un código de 6 dígitos al correo (sin contraseña).
 * Todo lo demás pasa por la Edge Function `comunidad`, que valida cada paso en
 * el servidor: el navegador solo muestra lo que la base responde.
 */
(function () {
  "use strict";
  var C = window.ESENCIA_CONFIG, R = C.reglas;
  var sb = window.supabase.createClient(C.supabaseUrl, C.llavePublica, { auth: { persistSession: true, autoRefreshToken: true } });
  var app = document.getElementById("app");
  var estado = { sesion: null, resumen: null, catalogo: null, correo: "" };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function n(x) { return Number(x || 0).toLocaleString("es-CL"); }
  function fecha(s) { return s ? new Date(s).toLocaleDateString("es-CL", { day: "numeric", month: "short", timeZone: "America/Santiago" }) : ""; }
  function idDispositivo() {
    try {
      var k = "pew1_dispositivo", v = localStorage.getItem(k);
      if (!v) { v = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/[^A-Za-z0-9-]/g, ""); localStorage.setItem(k, v); }
      return v;
    } catch (e) { return ""; }
  }
  async function api(accion, extra) {
    var s = (await sb.auth.getSession()).data.session;
    var r = await fetch(C.fn, { method: "POST", headers: Object.assign({ "Content-Type": "application/json", apikey: C.llavePublica },
      s ? { Authorization: "Bearer " + s.access_token } : {}), body: JSON.stringify(Object.assign({ accion: accion }, extra || {})) });
    var j = await r.json().catch(function () { return { ok: false, error: "Sin respuesta del servidor." }; });
    if (j && j.ok && typeof j.saldo === "number") { try { localStorage.setItem("pew1_esencia_saldo", String(j.saldo)); } catch (e) {} }
    return j;
  }
  function marcarNav(v) { document.querySelectorAll("[data-nav]").forEach(function (a) { a.toggleAttribute("aria-current", a.dataset.nav === v); if (a.dataset.nav === v) a.setAttribute("aria-current", "page"); }); }

  // ------------------------------------------------------------ entrar
  function vistaEntrar(msg) {
    marcarNav("cuenta");
    app.innerHTML =
      '<p class="eyebrow">PEW1 · Esencia</p><h1 style="font-size:clamp(40px,7vw,76px)">Junta Esencia,<br>canjéala por arte</h1>' +
      '<p class="lead">Entra con tu correo, recorre la web cada día y compra: tu Esencia se transforma en prints de Nicolás Sark «PEW1».</p>' +
      pasos() +
      '<div class="card"><h2 style="font-size:26px">Entra o crea tu cuenta</h2><p class="muted">Te mandamos un código de 6 dígitos. Sin contraseñas.</p>' +
      '<form class="form" data-correo><label>Correo<input name="email" type="email" required autocomplete="email" value="' + esc(estado.correo) + '"></label>' +
      (C.turnstile ? '<div class="cf-turnstile" data-sitekey="' + esc(C.turnstile) + '" data-theme="dark"></div>' : "") +
      '<button class="btn" type="submit">Enviarme el código</button></form>' +
      (msg ? '<p class="msg bad">' + esc(msg) + "</p>" : "") + "</div>";
    if (C.turnstile && !document.querySelector("script[data-turnstile]")) {
      var t = document.createElement("script"); t.src = "https://challenges.cloudflare.com/turnstile/v0/api.js"; t.async = true; t.dataset.turnstile = "1"; document.head.appendChild(t);
    }
    app.querySelector("[data-correo]").addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var f = ev.target, btn = f.querySelector("button"); btn.disabled = true;
      estado.correo = f.email.value.trim().toLowerCase();
      var token = (f.querySelector("[name=cf-turnstile-response]") || {}).value;
      var r = await sb.auth.signInWithOtp({ email: estado.correo, options: { shouldCreateUser: true, data: { origen: "sarkpew1" }, captchaToken: token || undefined } });
      if (r.error) { btn.disabled = false; return vistaEntrar("No pudimos enviar el código. Revisa el correo e inténtalo de nuevo en un minuto."); }
      vistaCodigo();
    });
  }
  function vistaCodigo(msg) {
    app.innerHTML = '<div class="card" style="max-width:520px;margin:40px auto"><p class="eyebrow">Revisa tu correo</p><h2 style="font-size:28px">Escribe el código</h2>' +
      '<p class="muted">Lo mandamos a <b>' + esc(estado.correo) + '</b>. Si no llega en un minuto, mira en spam.</p>' +
      '<form class="form" data-codigo><input class="codigo" name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required aria-label="Código de 6 dígitos">' +
      '<button class="btn" type="submit">Entrar</button><button class="btn sec" type="button" data-otro>Usar otro correo</button></form>' +
      (msg ? '<p class="msg bad">' + esc(msg) + "</p>" : "") + "</div>";
    app.querySelector("[data-otro]").onclick = function () { vistaEntrar(); };
    app.querySelector("[data-codigo]").addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var btn = ev.target.querySelector("button"); btn.disabled = true;
      var r = await sb.auth.verifyOtp({ email: estado.correo, token: ev.target.codigo.value.trim(), type: "email" });
      if (r.error) return vistaCodigo("Ese código no sirve o ya venció. Pide uno nuevo si hace falta.");
      await entrar();
    });
  }
  async function entrar() {
    var j = await api("entrar", { dispositivo: idDispositivo() });
    if (!j.ok) { await sb.auth.signOut(); return vistaEntrar(j.error); }
    estado.resumen = j;
    route();
  }

  // ------------------------------------------------------------ reglas al entrar por primera vez
  function vistaBienvenida(msg) {
    marcarNav("cuenta");
    app.innerHTML = '<div class="card" style="max-width:620px;margin:20px auto"><p class="eyebrow">Bienvenida</p><h2 style="font-size:30px">Antes de juntar Esencia</h2>' +
      '<ul class="reglas">' + itemsReglas() + "</ul>" +
      '<form class="form" data-bienvenida><label>¿Cómo te llamamos?<input name="nombre" maxlength="60" autocomplete="given-name" value="' + esc((estado.resumen.perfil || {}).nombre) + '"></label>' +
      '<label class="check"><input type="checkbox" name="acepto" required> Acepto las <a href="#/reglas" target="_blank">reglas de la Esencia</a>.</label>' +
      '<button class="btn" type="submit">Empezar</button></form>' + (msg ? '<p class="msg bad">' + esc(msg) + "</p>" : "") + "</div>";
    app.querySelector("[data-bienvenida]").addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var j = await api("reglas", { nombre: ev.target.nombre.value });
      if (!j.ok) return vistaBienvenida(j.error);
      estado.resumen = j; route();
    });
  }

  // ------------------------------------------------------------ mi esencia
  function vistaCuenta(aviso) {
    marcarNav("cuenta");
    var r = estado.resumen, d = r.diaria || {}, costo = r.costo_canje || R.costoCanje;
    var pct = Math.min(100, Math.round(100 * (r.saldo || 0) / costo));
    var falta = Math.max(0, costo - (r.saldo || 0));
    var boton = d.reclamada_hoy ? '<button class="btn sec" disabled>Ya recibiste la de hoy · vuelve mañana</button>'
      : d.lista ? '<button class="btn oro" data-reclamar>Recibir mi Esencia de hoy · +' + n(d.puntos) + "</button>"
      : '<div><button class="btn sec" disabled>Esencia de hoy · +' + n(d.puntos) + '</button><p class="faint">Se activa cuando recorres la web: mira una obra o un par de páginas.</p></div>';
    app.innerHTML =
      (aviso ? '<p class="msg ' + (aviso.ok ? "ok" : "bad") + '">' + esc(aviso.texto) + "</p>" : "") +
      '<p class="eyebrow">Hola' + (r.perfil.nombre ? ", " + esc(r.perfil.nombre) : "") + '</p><h1 style="font-size:clamp(34px,5vw,56px)">Tu Esencia</h1>' +
      '<div class="card" style="margin-top:18px"><div class="saldo"><div><div class="num"><span class="chispa">✦</span>' + n(r.saldo) + "</div>" +
      (r.pendiente ? '<p class="faint">+' + n(r.pendiente) + " pendiente de tus compras (se libera a los " + R.esperaDias + " días)</p>" : "") + "</div>" + boton + "</div>" +
      '<div class="barra" aria-hidden="true"><i style="width:' + pct + '%"></i></div>' +
      '<p class="muted" style="margin:0">' + (falta ? "Te faltan " + n(falta) + " para un print." : "Te alcanza para un print.") +
      ' <a href="#/canje">Ver la tienda de Esencia →</a></p>' +
      '<p class="faint">Este mes: ' + n(d.mes) + " de " + n(d.tope_mes) + " de Esencia diaria.</p></div>" +
      '<div class="seccion"><h2 style="font-size:22px">Historial</h2><ul class="lista">' + historial(r.movimientos) + "</ul></div>" +
      (r.canjes && r.canjes.length ? '<div class="seccion"><h2 style="font-size:22px">Tus canjes</h2><ul class="lista">' +
        r.canjes.map(function (k) { return "<li><span>" + esc(k.titulo) + ' <span class="faint">' + fecha(k.created_at) + '</span></span><span class="muted">' + esc(nombreEstado(k.estado)) + "</span></li>"; }).join("") + "</ul></div>" : "") +
      '<p class="seccion"><button class="btn sec" data-salir>Salir</button></p>';
    var b = app.querySelector("[data-reclamar]");
    if (b) b.onclick = async function () {
      b.disabled = true;
      var j = await api("reclamar");
      if (!j.ok) return vistaCuenta({ ok: false, texto: j.error });
      estado.resumen = j; vistaCuenta({ ok: true, texto: "Sumaste " + n(j.recibido) + " de Esencia. Nos vemos mañana." });
    };
    app.querySelector("[data-salir]").onclick = async function () { await sb.auth.signOut(); try { localStorage.removeItem("pew1_esencia_saldo"); } catch (e) {} estado.resumen = null; route(); };
  }
  function historial(m) {
    if (!m || !m.length) return '<li class="muted">Todavía no hay movimientos.</li>';
    return m.map(function (x) {
      var cls = x.estado === "pendiente" ? "pend" : x.estado === "anulado" ? "faint" : x.puntos > 0 ? "mas" : "menos";
      var extra = x.estado === "pendiente" ? " · se libera el " + fecha(x.disponible_desde) : x.estado === "anulado" ? " · anulado" : "";
      return "<li><span>" + esc(x.motivo || x.tipo) + ' <span class="faint">' + fecha(x.created_at) + esc(extra) + '</span></span><span class="' + cls + '">' + (x.puntos > 0 ? "+" : "") + n(x.puntos) + "</span></li>";
    }).join("");
  }
  function nombreEstado(e) { return { pagando_envio: "Pagando envío", por_aprobar: "En revisión", aprobado: "Aprobado", despachado: "Despachado", entregado: "Entregado", rechazado: "Rechazado", cancelado: "Cancelado" }[e] || e; }

  // ------------------------------------------------------------ tienda de esencia
  async function vistaCanje(aviso) {
    marcarNav("canje");
    if (!estado.catalogo) { app.innerHTML = '<p class="muted">Cargando la tienda de Esencia…</p>'; estado.catalogo = await api("catalogo"); }
    var cat = estado.catalogo, r = estado.resumen, saldo = r ? r.saldo : 0;
    var lleno = cat.ok && cat.usados_mes >= cat.cupo_mes;
    app.innerHTML = (aviso ? '<p class="msg ' + (aviso.ok ? "ok" : "bad") + '">' + esc(aviso.texto) + "</p>" : "") +
      '<p class="eyebrow">Tienda de Esencia</p><h1 style="font-size:clamp(34px,5vw,56px)">Canjea tu Esencia</h1>' +
      '<p class="lead">' + (r ? "Tienes <b>✦ " + n(saldo) + "</b>. " : '<a href="#/">Entra con tu cuenta</a> para canjear. ') +
      "Cada print sin marco cuesta " + n(R.costoCanje) + " de Esencia. El envío ($" + n(R.envio) + " en Chile) se coordina al aprobar el canje.</p>" +
      (lleno ? '<p class="msg bad">Se acabaron los canjes de este mes. Vuelve el próximo mes.</p>' : "") +
      '<div class="obras">' + ((cat.items || []).map(function (o) {
        var puede = r && !lleno && !o.agotado && saldo >= o.costo;
        return '<article class="obra">' + (o.imagen ? '<img src="' + esc(o.imagen) + '" alt="' + esc(o.titulo) + '" loading="lazy">' : "") +
          "<div><b>" + esc(o.titulo) + '</b><span class="faint">Print sin marco</span><div class="pie"><span class="costo">✦ ' + n(o.costo) + "</span>" +
          '<button class="btn" ' + (puede ? "" : "disabled ") + 'data-canjear="' + esc(o.variante_id) + '">' + (o.agotado ? "Agotado" : "Canjear") + "</button></div></div></article>";
      }).join("") || '<p class="muted">Pronto habrá obras para canjear.</p>') + "</div>";
    app.querySelectorAll("[data-canjear]").forEach(function (b) {
      b.onclick = function () { vistaFormCanje((cat.items || []).find(function (o) { return o.variante_id === b.dataset.canjear; })); };
    });
  }
  function vistaFormCanje(o, msg) {
    var g = {}; try { g = JSON.parse(localStorage.getItem("pew1_comprador") || "{}"); } catch (e) {}
    app.innerHTML = '<a href="#/canje" class="muted">← Tienda de Esencia</a><div class="card" style="margin-top:14px;max-width:620px">' +
      '<p class="eyebrow">Canje · ✦ ' + n(o.costo) + '</p><h2 style="font-size:30px">' + esc(o.titulo) + "</h2>" +
      '<p class="muted">Tu canje queda en revisión. Al aprobarlo te escribimos para coordinar el envío ($' + n(R.envio) + " en Chile). Si no se aprueba, la Esencia vuelve a tu cuenta.</p>" +
      '<form class="form" data-envio style="max-width:none">' +
      '<label>Nombre y apellido<input name="nombre" required autocomplete="name" value="' + esc(g.nombre) + '"></label>' +
      '<div class="two"><label>RUT<input name="rut" required placeholder="12.345.678-9"></label><label>Teléfono<input name="telefono" type="tel" required autocomplete="tel" value="' + esc(g.telefono) + '"></label></div>' +
      '<label>Dirección<input name="direccion" required autocomplete="street-address" value="' + esc(g.direccion) + '"></label>' +
      '<div class="two"><label>Comuna<input name="comuna" required value="' + esc(g.comuna) + '"></label><label>Región<input name="region" value="' + esc(g.region) + '"></label></div>' +
      '<label>Notas (opcional)<textarea name="notas" rows="2"></textarea></label>' +
      '<button class="btn" type="submit">Canjear por ✦ ' + n(o.costo) + "</button></form>" + (msg ? '<p class="msg bad">' + esc(msg) + "</p>" : "") + "</div>";
    app.querySelector("[data-envio]").addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var f = ev.target; f.querySelector("button").disabled = true;
      var envio = Object.fromEntries(new FormData(f));
      var j = await api("canjear", { variante: o.variante_id, envio: envio });
      if (!j.ok) return vistaFormCanje(o, j.error);
      estado.resumen = j; estado.catalogo = null;
      location.hash = "#/";
      vistaCuenta({ ok: true, texto: "Listo, tu canje de " + o.titulo + " quedó en revisión. Te escribimos para coordinar el envío." });
    });
  }

  // ------------------------------------------------------------ reglas
  function pasos() {
    return '<div class="grid3"><div class="card paso"><b>+' + R.diaria + '</b><span>Cada día</span><p>Entra con tu cuenta y recorre la web.</p></div>' +
      '<div class="card paso"><b>' + R.cashbackPct + '%</b><span>De vuelta</span><p>En Esencia por cada compra que pagas.</p></div>' +
      '<div class="card paso dest"><b>' + R.costoCanje + '</b><span>= 1 print</span><p>Canjéalo en la tienda de Esencia.</p></div></div>';
  }
  function itemsReglas() {
    return [
      "<b>Esencia diaria:</b> " + R.diaria + " por día, una vez por día, si entras con tu cuenta y recorres la web. Máximo " + R.topeMes + " al mes.",
      "<b>Compras:</b> el " + R.cashbackPct + "% de lo que pagas en productos vuelve como Esencia (1 por cada $" + n(R.porCada) + "), si compras con el correo de tu cuenta. Se libera " + R.esperaDias + " días después del pago y se anula si el pedido se cancela o se devuelve.",
      "<b>Canje:</b> " + R.costoCanje + " de Esencia = 1 print sin marco. Un canje cada " + R.canjeCadaDias + " días por cuenta y por dirección, desde que tu cuenta cumple " + R.edadCuentaDias + " días. Cada canje se revisa antes de enviarlo, y el envío lo pagas tú.",
      "<b>Vencimiento:</b> la Esencia diaria vence a los " + R.venceDiaria + " días y la de compras a los " + R.venceCashback + " meses.",
      "<b>Una cuenta por persona:</b> la Esencia no es dinero, no se transfiere y no se cambia por efectivo. Las cuentas duplicadas o el uso abusivo pueden suspenderse.",
    ].map(function (t) { return "<li>" + t + "</li>"; }).join("");
  }
  function vistaReglas() {
    marcarNav("reglas");
    app.innerHTML = '<p class="eyebrow">Reglas</p><h1 style="font-size:clamp(34px,5vw,56px)">Cómo funciona la Esencia</h1>' + pasos() +
      '<div class="card"><ul class="reglas">' + itemsReglas() + "</ul></div>";
  }

  // ------------------------------------------------------------ rutas
  async function route() {
    var h = location.hash || "#/";
    if (h === "#/reglas") return vistaReglas();
    var s = (await sb.auth.getSession()).data.session;
    if (s && !estado.resumen) {
      var j = await api("entrar", { dispositivo: idDispositivo() });
      if (j.ok) estado.resumen = j; else { await sb.auth.signOut(); return vistaEntrar(j.error); }
    }
    if (h === "#/canje") return vistaCanje();
    if (!s) return vistaEntrar();
    if (estado.resumen && estado.resumen.perfil && !estado.resumen.perfil.reglas) return vistaBienvenida();
    api("visto", { tipo: "pagina" });
    return vistaCuenta();
  }
  window.addEventListener("hashchange", route);
  route();
})();
