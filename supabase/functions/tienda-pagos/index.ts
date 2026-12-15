// ===========================================================
// Tienda PEW1 — Edge Function: tienda-pagos  (proyecto anima-company)
//
//   tienda (navegador) ──pagar──▶ esta función ──tienda_crear_pedido()──▶ pedido con precios de la base
//                                   └──▶ Mercado Pago /checkout/preferences ──▶ init_point
//   Mercado Pago ──aviso (webhook)──▶ esta función ──▶ GET /v1/payments/:id con NUESTRO token
//                                   └──▶ tienda_mp_resultado(): pagado, descuenta stock, avisa a SARK
//   gracias.html ──verificar──▶ lo mismo, por si el aviso tarda
//
// ACCIONES (POST JSON, sin sesión; CORS solo para la web de PEW1):
//   { accion: "stock" }                                → { ok, disponible: { <variante>: n | null } }
//   { accion: "pagar", items:[{variantId,cantidad}], comprador:{…} } → { ok, init_point, numero }
//   { accion: "verificar", numero: "PEW-XXXXXX" }      → { ok, estado }
//   { accion: "suscribir", email }                     → { ok, codigo }  (pop-up de bienvenida)
//   pagar acepta cupon: "BIENVENIDA30" (30% solo en la primera compra de cada correo)
//   Mercado Pago: POST ?aviso=mp  (type=payment, data.id). No se confía en el cuerpo:
//                 el pago se vuelve a pedir a la API de Mercado Pago.
//
// Secretos (Supabase → Edge Functions → Secrets):
//   TIENDA_MP_TOKEN    Access Token de Mercado Pago (TEST-… para pruebas, APP_USR-… en producción)
//   TIENDA_AVISO_EMAIL correo que recibe el aviso de cada venta (opcional; por defecto contactosark@icloud.com)
//   TIENDA_ORIGENES    orígenes extra permitidos, separados por coma (opcional)
//
// Deploy: supabase functions deploy tienda-pagos --no-verify-jwt
// ===========================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MP = "https://api.mercadopago.com";
const YO = `${SUPABASE_URL}/functions/v1/tienda-pagos`;
const SITIO = "https://www.sarkpew1.com";
const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

const ORIGENES = new Set([
  "https://www.sarkpew1.com", "https://sarkpew1.com", "https://home.sarkpew1.com", "https://pew1sark.github.io",
  "http://localhost:8780", "http://127.0.0.1:8780",
  ...(Deno.env.get("TIENDA_ORIGENES") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
]);
const cabeceras = (o: string | null) => ({
  "Access-Control-Allow-Origin": o && ORIGENES.has(o) ? o : SITIO,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json",
});

const NUMERO = /^PEW-[A-F0-9]{6}$/;
const NEGOCIO = ["CARRITO_INVALIDO", "DATOS_INVALIDOS", "PRODUCTO_NO_DISPONIBLE", "SIN_STOCK", "CUPON_INVALIDO", "CUPON_USADO"];
const clp = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");

async function mp(path: string, init: { method?: string; body?: unknown; clave?: string } = {}) {
  const token = Deno.env.get("TIENDA_MP_TOKEN");
  if (!token) throw new Error("PAGO_NO_CONFIGURADO");
  const r = await fetch(MP + path, {
    method: init.method || "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json",
               ...(init.clave ? { "X-Idempotency-Key": init.clave } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Mercado Pago ${r.status}: ${j?.message || j?.error || "sin respuesta"}`);
  return j;
}

// ---------------------------------------------------------------- aviso de venta a SARK
async function avisarVenta(numero: string) {
  const { data: p } = await admin.from("tienda_pedidos")
    .select("id, numero, estado, comprador, subtotal, descuento, cupon, envio, total, envio_cotizar, sin_stock, aviso_enviado, tienda_pedido_items(titulo, variante_titulo, precio, cantidad)")
    .eq("numero", numero).maybeSingle();
  if (!p || (p as any).aviso_enviado) return;
  const x = p as any, c = x.comprador || {};
  const lineas = (x.tienda_pedido_items || []).map((i: any) =>
    `• ${i.titulo}${i.variante_titulo ? " (" + i.variante_titulo + ")" : ""} x${i.cantidad} — ${clp(i.precio * i.cantidad)}`).join("\n");
  const mensaje = [
    x.estado === "revisar" ? "⚠️ REVISAR: el monto pagado no calza con el total." : "",
    x.sin_stock ? "⚠️ SIN STOCK: se vendió algo que ya no había. Reponer o devolver." : "",
    lineas, x.descuento ? `Descuento ${x.cupon || ""}: -${clp(x.descuento)}` : "", `Subtotal ${clp(x.subtotal)} · Envío ${x.envio_cotizar && x.envio === 0 ? "por cotizar" : clp(x.envio)} · Total ${clp(x.total)}`,
    x.envio_cotizar ? "Incluye obra original: cotizar y coordinar el despacho." : "",
    "", `Cliente: ${c.nombre}`, `Correo: ${c.email}`, `Teléfono: ${c.telefono}`,
    `Dirección: ${c.direccion}, ${c.comuna}, ${c.region || ""}`, c.notas ? `Notas: ${c.notas}` : "",
  ].filter((l, i, a) => l !== "" || (i > 0 && a[i - 1] !== "")).join("\n");
  const destino = Deno.env.get("TIENDA_AVISO_EMAIL") || "contactosark@icloud.com";
  try {
    const r = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(destino)}`, {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json", Origin: SITIO, Referer: SITIO + "/tienda/" },
      body: JSON.stringify({ _subject: `Venta tienda PEW1 ${x.numero} · ${clp(x.total)}`, _template: "box", _captcha: "false",
                             pedido: x.numero, detalle: mensaje, _replyto: c.email }),
    });
    if (r.ok) await admin.from("tienda_pedidos").update({ aviso_enviado: true }).eq("id", x.id);
    else console.warn("aviso de venta", r.status, await r.text().catch(() => ""));
  } catch (e) { console.warn("aviso de venta", (e as Error).message); }
}

// ---------------------------------------------------------------- aplicar un pago consultado en Mercado Pago
async function aplicarPago(pago: any) {
  const numero = String(pago?.external_reference || "");
  if (!NUMERO.test(numero)) return null;
  const { data: p } = await admin.from("tienda_pedidos").select("id").eq("numero", numero).maybeSingle();
  if (!p) return null;                                  // pago de otra cosa de la misma cuenta: no se toca
  if (pago.currency_id && pago.currency_id !== "CLP") console.warn("Moneda inesperada", pago.currency_id);
  const { data, error } = await admin.rpc("tienda_mp_resultado", {
    p_pedido: (p as any).id, p_payment_id: String(pago.id), p_status: String(pago.status || ""),
    p_detail: String(pago.status_detail || ""), p_amount: Number(pago.transaction_amount ?? 0) || null,
    p_paid_at: pago.date_approved || null });
  if (error) throw error;
  const r = data as any;
  if (r?.recien_pagado || r?.estado === "pagado" || r?.estado === "revisar") await avisarVenta(numero);
  return r;
}

// ---------------------------------------------------------------- puerta
Deno.serve(async (req) => {
  const origen = req.headers.get("origin");
  const h = cabeceras(origen);
  const salir = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return salir({ ok: false, error: "Método no permitido" }, 405);
  const u = new URL(req.url);
  let b: any = {};
  try { b = JSON.parse((await req.text()) || "{}"); } catch { b = {}; }

  // 1 · Aviso de Mercado Pago.
  if (u.searchParams.get("aviso") === "mp") {
    try {
      const tipo = b?.type || b?.topic || u.searchParams.get("type") || u.searchParams.get("topic");
      const id = String(b?.data?.id || u.searchParams.get("data.id") || u.searchParams.get("id") || "");
      if (tipo !== "payment" || !/^\d{3,30}$/.test(id)) return new Response(null, { status: 200 });
      await aplicarPago(await mp(`/v1/payments/${id}`));
      return new Response(null, { status: 200 });
    } catch (e) {
      console.error("aviso MP", (e as Error).message);
      return new Response(null, { status: 500 });        // Mercado Pago reintenta
    }
  }

  try {
    if (b.accion === "stock") {
      const { data, error } = await admin.rpc("tienda_disponible");
      if (error) throw error;
      const disponible: Record<string, number | null> = {};
      for (const r of (data || []) as any[]) disponible[r.variante_id] = r.disponible;
      return salir({ ok: true, disponible, pago_activo: !!Deno.env.get("TIENDA_MP_TOKEN") });
    }

    if (b.accion === "cuenta") {                      // diagnóstico: ¿la cuenta conectada es de prueba?
      const u = await mp("/users/me");
      const tok = String(Deno.env.get("TIENDA_MP_TOKEN"));
      return salir({ ok: true, id: u.id, nickname: u.nickname, sitio: u.site_id, prueba: (u.tags || []).includes("test_user"),
                     token: tok.startsWith("TEST-") ? "TEST" : tok.startsWith("APP_USR-") ? "APP_USR" : "otro" });
    }

    if (b.accion === "suscribir") {
      const { data, error } = await admin.rpc("tienda_suscribir", { p_email: String(b.email || "").slice(0, 160), p_origen: String(b.origen || "popup").slice(0, 30) });
      if (error) return salir({ ok: false, error: String(error.message || "").startsWith("EMAIL_INVALIDO") ? "Revisa tu correo." : "No se pudo registrar." }, 422);
      return salir(data);
    }

    if (b.accion === "pagar") {
      if (!Deno.env.get("TIENDA_MP_TOKEN")) return salir({ ok: false, error: "PAGO_NO_CONFIGURADO" }, 503);
      const items = Array.isArray(b.items) ? b.items.slice(0, 30).map((i: any) => ({
        variantId: String(i?.variantId || "").slice(0, 30), cantidad: Number(i?.cantidad) | 0 })) : [];
      const comprador = b.comprador && typeof b.comprador === "object" ? b.comprador : {};
      const cupon = b.cupon ? String(b.cupon).slice(0, 30) : null;
      const { data: x, error } = await admin.rpc("tienda_crear_pedido", { p_items: items, p_comprador: comprador, p_cupon: cupon });
      if (error) {
        const m = String(error.message || "");
        const cod = NEGOCIO.find((n) => m.startsWith(n));
        const txt: Record<string, string> = {
          CARRITO_INVALIDO: "El carrito no es válido.", DATOS_INVALIDOS: "Revisa tus datos de contacto y despacho.",
          PRODUCTO_NO_DISPONIBLE: "Uno de los productos ya no está disponible.",
          SIN_STOCK: `No queda stock suficiente de ${m.split(":").slice(1).join(":") || "un producto"}.`,
          CUPON_INVALIDO: "Ese código de descuento no existe.", CUPON_USADO: "El código de bienvenida es solo para la primera compra." };
        return salir({ ok: false, codigo: cod || "ERROR", error: cod ? txt[cod] : "No se pudo crear el pedido." }, cod ? 422 : 500);
      }
      const it = x as any;
      const base = origen && ORIGENES.has(origen) ? origen : SITIO;
      const vuelta = `${base}/tienda/gracias.html`;
      const c = comprador;
      const tel = String(c.telefono || "").replace(/\D/g, "").replace(/^56/, "");
      const lineas = (it.items as any[]).map((l) => ({
        id: l.variante_id, title: `${l.titulo}${l.variante_titulo ? " · " + l.variante_titulo : ""}`.slice(0, 250),
        quantity: l.cantidad, currency_id: "CLP", unit_price: l.precio_final ?? l.precio, category_id: "art" }));
      if (it.envio > 0) lineas.push({ id: "envio", title: "Envío a Chile", quantity: 1, currency_id: "CLP", unit_price: it.envio, category_id: "services" });
      const pref = await mp("/checkout/preferences", { method: "POST", clave: it.pedido_id, body: {
        items: lineas,
        payer: { name: String(c.nombre || "").slice(0, 120), email: String(c.email || "").slice(0, 160),
                 phone: tel.length >= 8 ? { area_code: "56", number: tel.slice(-9) } : undefined },
        external_reference: it.numero,
        notification_url: `${YO}?aviso=mp`,
        back_urls: { success: vuelta, failure: vuelta, pending: vuelta },
        ...(vuelta.startsWith("https://") ? { auto_return: "approved" } : {}),
        binary_mode: true,                                  // aprobado o rechazado: el stock no queda en el aire
        statement_descriptor: "PEW1 ARTE",
        expires: true,
        expiration_date_to: new Date(Date.now() + 30 * 60e3).toISOString(),
        metadata: { numero: it.numero },
      } });
      await admin.from("tienda_pedidos").update({ mp_preference_id: pref.id }).eq("id", it.pedido_id);
      const pruebas = String(Deno.env.get("TIENDA_MP_TOKEN")).startsWith("TEST-");
      return salir({ ok: true, numero: it.numero, total: it.total, descuento: it.descuento || 0,
                     init_point: pruebas && pref.sandbox_init_point ? pref.sandbox_init_point : pref.init_point });
    }

    if (b.accion === "verificar") {
      const numero = String(b.numero || "");
      if (!NUMERO.test(numero)) return salir({ ok: false, error: "NO_DISPONIBLE" }, 404);
      const { data: p } = await admin.from("tienda_pedidos").select("estado").eq("numero", numero).maybeSingle();
      if (!p) return salir({ ok: false, error: "NO_DISPONIBLE" }, 404);
      let estado = (p as any).estado as string;
      if ((estado === "creado" || estado === "pendiente") && Deno.env.get("TIENDA_MP_TOKEN")) {
        const s = await mp(`/v1/payments/search?external_reference=${numero}&sort=date_created&criteria=desc&limit=5`);
        const pago = (s.results || []).find((x: any) => x.status === "approved") || (s.results || [])[0];
        if (pago) { const r = await aplicarPago(pago); if (r?.estado) estado = r.estado; }
      }
      return salir({ ok: true, estado: estado === "revisar" ? "pagado" : estado });
    }

    return salir({ ok: false, error: "Acción no válida." }, 400);
  } catch (e) {
    console.error("tienda-pagos", b?.accion, (e as Error).message);
    return salir({ ok: false, error: "No se pudo completar la operación." }, 500);
  }
});
