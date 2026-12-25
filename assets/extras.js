/* PEW1 — botón de WhatsApp y pop-up de bienvenida (30% en la primera compra). Se usa en la landing y en la tienda. */
(function () {
  "use strict";
  const API = "https://sraphjbllkxhuuzydfkb.supabase.co/functions/v1/tienda-pagos";
  const WSP = "56935733021";
  const CODIGO = "BIENVENIDA30";
  const VISTO = "pew1_promo_visto";
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
  };
  const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const WA_ICON = '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M16 3a13 13 0 0 0-11.1 19.7L3 29l6.5-1.8A13 13 0 1 0 16 3zm0 23.7c-2 0-4-.6-5.7-1.6l-.4-.2-3.9 1 1-3.8-.2-.4A10.7 10.7 0 1 1 16 26.7zm5.9-8c-.3-.2-1.9-1-2.2-1-.3-.1-.5-.2-.7.2l-1 1.2c-.2.2-.4.3-.7.1-.3-.2-1.4-.5-2.6-1.6-1-.9-1.6-1.9-1.8-2.2-.2-.3 0-.5.1-.7l.5-.6.3-.5c.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.2 1.2-1.2 2.9s1.2 3.4 1.4 3.6c.2.2 2.4 3.7 5.9 5.1 2.9 1.1 3.5.9 4.1.8.6-.1 1.9-.8 2.2-1.5.3-.8.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4z"/></svg>';

  /* ---------- botón flotante de WhatsApp ---------- */
  const wa = el(`<a class="pw-wa" href="https://wa.me/${WSP}?text=${encodeURIComponent("Hola PEW1, vengo desde sarkpew1.com 👋")}" target="_blank" rel="noopener" aria-label="Escríbeme por WhatsApp">${WA_ICON}<span>¿Hablamos?</span></a>`);
  document.body.appendChild(wa);

  /* La colección a la que apuntan los anuncios explica el cupón de forma discreta,
     sin dejar un formulario encima de los productos. WhatsApp sigue disponible. */
  const entradaPrints = () => /^\/tienda\/?$/.test(location.pathname) && /^#\/c\/fine-art-print\/?$/.test(location.hash);
  /* ---------- pop-up de bienvenida: una sola vez por navegador ---------- */
  if (entradaPrints() || store.get(VISTO) || store.get("pew1_cupon") || /gracias\.html$/.test(location.pathname)) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const pop = el(`<div class="pw-pop" role="dialog" aria-modal="true" aria-labelledby="pw-pop-t" hidden>
    <div class="pw-card">
      <button class="pw-x" type="button" aria-label="Cerrar">×</button>
      <figure class="pw-art"><img src="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/assets/obras/sagrado-prohibido-original-paint.jpg?v=2" alt="" loading="lazy"><span class="pw-badge">−30%</span></figure>
      <div class="pw-body" data-paso="1">
        <p class="pw-eyebrow">Te damos la bienvenida</p>
        <h2 id="pw-pop-t">30% de descuento en tu primera compra</h2>
        <p class="pw-lead">Suscríbete con tu correo y recibe tu código al instante. Además te aviso antes que a nadie de obras nuevas, prints y lanzamientos.</p>
        <form class="pw-form" novalidate>
          <input type="email" name="email" required autocomplete="email" placeholder="tu@correo.com" aria-label="Tu correo">
          <button type="submit">Quiero mi 30%</button>
        </form>
        <p class="pw-err" aria-live="polite"></p>
        <p class="pw-fine">Válido en prints, posters y coleccionables · solo en la primera compra.</p>
        <button class="pw-no" type="button">No, gracias</button>
      </div>
      <div class="pw-body" data-paso="2" hidden>
        <p class="pw-eyebrow">¡Listo!</p>
        <h2>Tu código de bienvenida</h2>
        <button class="pw-code" type="button" aria-label="Copiar código ${CODIGO}"><b>${CODIGO}</b><span>Copiar</span></button>
        <p class="pw-lead">Ya quedó guardado: se aplica solo en tu carrito. 30% de descuento en tu primera compra.</p>
        <a class="pw-go" href="https://raw.githack.com/pew1sark/PEW1-2.0-WEB/vista-previa-rediseno/tienda/#/c/fine-art-print">Ver los prints</a>
      </div>
    </div>
  </div>`);
  document.body.appendChild(pop);

  let lastFocus = null;
  const open = () => {
    if (entradaPrints() || document.body.classList.contains("fine-art-focus") || !pop.hidden || store.get(VISTO)) return;
    store.set(VISTO, String(Date.now()));
    lastFocus = document.activeElement;
    pop.hidden = false;
    requestAnimationFrame(() => pop.classList.add("on"));
    setTimeout(() => { const i = pop.querySelector("input"); if (i && matchMedia("(pointer: fine)").matches) i.focus(); }, 350);
  };
  const close = () => {
    pop.classList.remove("on");
    setTimeout(() => { pop.hidden = true; if (lastFocus && lastFocus.focus) lastFocus.focus(); }, reduced ? 0 : 450);
  };
  pop.addEventListener("click", (e) => { if (e.target === pop) close(); });
  pop.querySelector(".pw-x").onclick = close;
  pop.querySelector(".pw-no").onclick = close;
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !pop.hidden) close(); });

  const form = pop.querySelector(".pw-form"), err = pop.querySelector(".pw-err");
  form.onsubmit = async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    err.textContent = "";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err.textContent = "Revisa tu correo."; form.email.focus(); return; }
    const btn = form.querySelector("button"); btn.disabled = true; btn.textContent = "Enviando…";
    try {
      const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "suscribir", email, origen: "popup" }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || "No se pudo registrar.");
      store.set("pew1_cupon", j.codigo || CODIGO);
      try { if (window.pew1Track) window.pew1Track("generate_lead"); } catch (e) {}
      pop.querySelector('[data-paso="1"]').hidden = true;
      pop.querySelector('[data-paso="2"]').hidden = false;
      if (/^\/tienda\//.test(location.pathname)) { const go = pop.querySelector(".pw-go"); go.textContent = "Seguir comprando"; go.onclick = (ev) => { ev.preventDefault(); close(); }; }
    } catch (x) {
      err.textContent = x.message + " Intenta de nuevo.";
      btn.disabled = false; btn.textContent = "Quiero mi 30%";
    }
  };
  pop.querySelector(".pw-code").onclick = async (e) => {
    const b = e.currentTarget;
    try { await navigator.clipboard.writeText(CODIGO); b.querySelector("span").textContent = "Copiado ✓"; } catch (x) { b.querySelector("span").textContent = "Guardado"; }
  };

  // Aparece tras unos segundos o al recorrer la página; en la landing espera a que termine la pantalla de carga.
  const arm = () => {
    const t = setTimeout(open, 9000);
    const onS = () => {
      const p = scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight);
      if (p > 0.32) { clearTimeout(t); removeEventListener("scroll", onS); setTimeout(open, 400); }
    };
    addEventListener("scroll", onS, { passive: true });
  };
  if (document.querySelector("[data-loader]")) {
    const wait = setInterval(() => { if (document.documentElement.classList.contains("ready")) { clearInterval(wait); arm(); } }, 300);
  } else arm();
})();
