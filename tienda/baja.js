(() => {
  "use strict";
  const endpoint = "https://sraphjbllkxhuuzydfkb.supabase.co/functions/v1/tienda-pagos";
  const params = new URLSearchParams(location.hash.slice(1));
  const token = params.get("t");
  const button = document.getElementById("confirmar");
  const status = document.getElementById("estado");
  if (params.getAll("t").length !== 1 || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token || "")) {
    status.textContent = "Abre el enlace original que recibiste por correo.";
    return;
  }
  button.hidden = false;
  button.addEventListener("click", async () => {
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = "Procesando…";
    try {
      const response = await fetch(endpoint, { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({accion:"baja_correo", token}), credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" });
      if (!response.ok || (await response.json()).ok !== true) throw new Error();
      status.textContent = "Listo. Ya no recibirás correos promocionales de PEW1.";
      button.hidden = true;
      try { history.replaceState(null, "", location.pathname); } catch { /* The response was already confirmed. */ }
    } catch {
      status.textContent = "No se pudo confirmar la baja. Intenta de nuevo en un momento.";
      button.disabled = false;
    }
  });
})();
