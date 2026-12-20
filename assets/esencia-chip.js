/* PEW1 — aviso de Esencia en todo el sitio.
 *
 * Si la persona entró con su cuenta (sesión de Supabase guardada por /esencia/):
 *   - muestra «✦ saldo» en el encabezado, y «✦ Entrar» si no hay sesión;
 *   - cuenta cada página u obra vista para la Esencia del día (el servidor mide
 *     y decide; esto solo avisa);
 *   - en el carrito, dice cuánta Esencia da la compra si usa el correo de su cuenta.
 * No carga librerías: lee la sesión que dejó supabase-js en localStorage.
 */
(function () {
  "use strict";
  var REF = "sraphjbllkxhuuzydfkb";
  var FN = "https://" + REF + ".supabase.co/functions/v1/comunidad";
  var LLAVE = "sb_publishable_x6IwGXVffsLQlv4akYmQ6Q_AwbgzZAZ";
  var POR_CADA = 1500;                                   // 10% con 1 Esencia = $150 (el valor real lo pone la base)
  function sesion() {
    try {
      var s = JSON.parse(localStorage.getItem("sb-" + REF + "-auth-token") || "null");
      if (s && s.access_token && (!s.expires_at || s.expires_at * 1000 > Date.now() + 30000)) return s;
    } catch (e) {}
    return null;
  }
  function saldo() { try { return localStorage.getItem("pew1_esencia_saldo"); } catch (e) { return null; } }
  function chip() {
    if (document.querySelector("[data-esencia-chip]")) return;
    var donde = document.querySelector(".nav-shop") || document.querySelector(".cartbtn");
    if (!donde) return;
    var a = document.createElement("a");
    a.href = "/esencia/"; a.setAttribute("data-esencia-chip", "");
    a.className = donde.className.indexOf("nav-shop") >= 0 ? "nav-shop esencia-chip" : "cartbtn esencia-chip";
    var s = sesion(), v = saldo();
    a.textContent = s ? "✦ " + (v != null ? Number(v).toLocaleString("es-CL") : "Mi Esencia") : "✦ Entrar";
    a.setAttribute("aria-label", s ? "Tu Esencia" : "Entrar para juntar Esencia");
    a.style.cssText = "background:transparent;color:#F2C36B;border:1px solid rgba(242,195,107,.6)";
    donde.parentNode.insertBefore(a, donde);
  }
  var ultimo = 0;
  function visto() {
    var s = sesion(); if (!s) return;
    if (Date.now() - ultimo < 4000) return; ultimo = Date.now();
    var obra = /#\/p\//.test(location.hash) || /\/animal-interior\//.test(location.pathname);
    fetch(FN, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", apikey: LLAVE, Authorization: "Bearer " + s.access_token },
      body: JSON.stringify({ accion: "visto", tipo: obra ? "obra" : "pagina" }) }).catch(function () {});
  }
  function avisoCarrito() {
    var s = sesion(); if (!s || location.hash !== "#/carrito") return;
    var form = document.querySelector("[data-checkout]"); if (!form) return;
    var sub = 0, desc = 0;
    document.querySelectorAll(".row").forEach(function (fila) {
      var celdas = fila.querySelectorAll("span"); if (celdas.length < 2) return;
      var k = (celdas[0].textContent || "").trim().toLowerCase(), v = Number((celdas[1].textContent || "").replace(/\D/g, ""));
      if (k === "subtotal") sub = v; else if (k.indexOf("descuento") === 0) desc = v;
    });
    var pts = Math.floor(Math.max(sub - desc, 0) / POR_CADA);
    var correo = (s.user && s.user.email) || "el correo de tu cuenta";
    var texto = "✦ Compra con " + correo + " y esta compra te da " + (sub ? pts + " de Esencia" : "un 10% en Esencia") + ", que se libera 14 días después del pago.";
    var p = form.querySelector("[data-esencia-aviso]");
    if (!p) {
      p = document.createElement("p"); p.setAttribute("data-esencia-aviso", "");
      p.style.cssText = "margin:0;padding:10px 14px;border:1px solid rgba(242,195,107,.5);border-radius:12px;color:#F2C36B;font-size:14px";
      form.insertBefore(p, form.firstChild);
      var email = form.querySelector("input[name=email]");
      if (email && !email.value && s.user && s.user.email) email.value = s.user.email;
    }
    if (p.textContent !== texto) p.textContent = texto;
  }
  function todo() { chip(); avisoCarrito(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { todo(); visto(); }); else { todo(); visto(); }
  window.addEventListener("hashchange", function () { visto(); setTimeout(todo, 300); });
  new MutationObserver(function () { todo(); }).observe(document.documentElement, { childList: true, subtree: true });
})();
