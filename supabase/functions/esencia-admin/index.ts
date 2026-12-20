// ===========================================================
// Comunidad PEW1 — Edge Function: esencia-admin  (proyecto anima-company)
//
// La consola de la Esencia. La usa SOLO la página «Tienda web» de ANIMA STUDIO
// (pestañas Comunidad, Esencia y Canjes). Misma puerta que tienda-admin:
//   Authorization: Bearer <sesión de STUDIO> ──▶ se pregunta a Auth de STUDIO
//   quién es, y solo pasan los ids de public.tienda_admins.
// Cada cambio queda en la base con el id de STUDIO de quien lo hizo.
//
// ACCIONES (POST JSON):
//   { accion: "resumen" }                                   → cifras, reglas y Esencia por día (30 días)
//   { accion: "miembros", buscar?, filtro?, pagina? }        → lista (filtro: todos|nuevos|suspendidos|alertas)
//   { accion: "miembro", id }                               → ficha: historial, canjes, pedidos, alertas
//   { accion: "ajustar", id, puntos, motivo }               → suma o resta Esencia (motivo obligatorio)
//   { accion: "estado_miembro", id, estado }                → activo | suspendido
//   { accion: "canjes", estado? }                           → cola de canjes
//   { accion: "canje", id, estado, motivo? }                → aprobar, rechazar (devuelve Esencia), despachar…
//   { accion: "reglas", cambios:{…} }                       → cambia reglas y topes
//   { accion: "catalogo" }                                  → qué se puede canjear
//   { accion: "catalogo_item", variante, titulo?, imagen?, costo?, cupo?, activo?, orden? }
//   { accion: "alertas" } · { accion: "alerta", id }        → señales de abuso y marcarlas revisadas
//
// Deploy: supabase functions deploy esencia-admin --no-verify-jwt
// ===========================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } });
const STUDIO_URL = "https://jwxeowowuxmijuexdrua.supabase.co";
const STUDIO_PUBLICA = "sb_publishable_vrVyAVt19nSsedXoCzYr-g_QFQc9w_R";
const ORIGENES = ["https://www.animatsc.com", "https://animatsc.com", "http://localhost:5180", "http://127.0.0.1:5500"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9_.:-]{1,80}$/;

const MENSAJES: Record<string, string> = {
  PUNTOS_INVALIDOS: "La cantidad tiene que ser un número distinto de 0 (máximo 10.000).",
  FALTA_MOTIVO: "Escribe un motivo.",
  NO_ES_MIEMBRO: "No existe ese miembro.",
  ESTADO_INVALIDO: "Estado no válido.",
  NO_EXISTE: "No existe.",
  PASO_INVALIDO: "Ese paso no se puede dar desde el estado actual.",
  CAMPO_INVALIDO: "Hay una regla que no existe.",
  VARIANTE_INVALIDA: "Variante no válida.",
};

async function usuarioStudio(req: Request): Promise<string | null> {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt || jwt.split(".").length !== 3) return null;
  try {
    const r = await fetch(STUDIO_URL + "/auth/v1/user", {
      headers: { apikey: STUDIO_PUBLICA, Authorization: "Bearer " + jwt }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const u = await r.json().catch(() => null);
    return u && typeof u.id === "string" ? u.id : null;
  } catch { return null; }
}

Deno.serve(async (req) => {
  const origen = req.headers.get("Origin") || "";
  const CORS: Record<string, string> = ORIGENES.includes(origen)
    ? { "Access-Control-Allow-Origin": origen, "Vary": "Origin",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS" } : {};
  const salir = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo),
    { status, headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store", ...CORS } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return salir({ ok: false, msg: "Método no permitido" }, 405);

  const uid = await usuarioStudio(req);
  if (!uid) return salir({ ok: false, conectada: false, msg: "Tu sesión de STUDIO no es válida. Vuelve a entrar." }, 401);
  const { data: permiso, error: ep } = await admin.from("tienda_admins").select("studio_user_id").eq("studio_user_id", uid).maybeSingle();
  if (ep) { console.error("esencia-admin permisos", ep.message); return salir({ ok: false, msg: "Error interno" }, 500); }
  if (!permiso) return salir({ ok: false, sin_permiso: true, usuario: uid, msg: "Esta cuenta de STUDIO todavía no administra la tienda" }, 403);
  const autor = "studio:" + uid;

  let b: any = {};
  try { b = JSON.parse((await req.text()) || "{}"); } catch { b = {}; }
  const rpc = async (fn: string, args: Record<string, unknown> = {}) => {
    const { data, error } = await admin.rpc(fn, args);
    if (error) throw error;
    return data;
  };
  const id = String(b.id || "");

  try {
    switch (b.accion) {
      case "resumen": return salir(await rpc("esencia_admin_resumen"));
      case "miembros":
        return salir(await rpc("esencia_admin_miembros", {
          p_buscar: typeof b.buscar === "string" ? b.buscar.trim().slice(0, 120) : "",
          p_filtro: ["todos", "nuevos", "suspendidos", "alertas"].includes(b.filtro) ? b.filtro : "todos",
          p_pagina: Number.isInteger(b.pagina) && b.pagina > 0 ? b.pagina : 1, p_limite: 25 }));
      case "miembro":
        if (!UUID.test(id)) return salir({ ok: false, msg: "Miembro inválido" }, 400);
        return salir(await rpc("esencia_admin_miembro", { p_id: id }));
      case "ajustar":
        if (!UUID.test(id)) return salir({ ok: false, msg: "Miembro inválido" }, 400);
        return salir(await rpc("esencia_admin_ajustar", { p_id: id, p_puntos: Math.trunc(Number(b.puntos)) || 0,
          p_motivo: String(b.motivo || "").slice(0, 300), p_autor: autor }));
      case "estado_miembro":
        if (!UUID.test(id)) return salir({ ok: false, msg: "Miembro inválido" }, 400);
        return salir(await rpc("esencia_admin_estado_miembro", { p_id: id, p_estado: String(b.estado || ""), p_autor: autor }));
      case "canjes":
        return salir(await rpc("esencia_admin_canjes", { p_estado: typeof b.estado === "string" ? b.estado.slice(0, 20) : "" }));
      case "canje":
        if (!UUID.test(id)) return salir({ ok: false, msg: "Canje inválido" }, 400);
        return salir(await rpc("esencia_admin_canje", { p_id: id, p_estado: String(b.estado || ""),
          p_motivo: String(b.motivo || "").slice(0, 300), p_autor: autor }));
      case "reglas":
        return salir(await rpc("esencia_admin_config", { p_cambios: b.cambios && typeof b.cambios === "object" ? b.cambios : {}, p_autor: autor }));
      case "catalogo": {
        const { data, error } = await admin.from("esencia_catalogo").select("*").order("orden").order("titulo");
        if (error) throw error;
        return salir({ ok: true, items: data || [] });
      }
      case "catalogo_item": {
        const v = String(b.variante || "");
        if (!ID.test(v)) return salir({ ok: false, msg: "Variante inválida" }, 400);
        const entero = (x: unknown) => x === null || x === undefined || x === "" ? null : Math.max(0, Math.trunc(Number(x)) || 0);
        return salir(await rpc("esencia_admin_catalogo", { p_variante: v, p_titulo: typeof b.titulo === "string" ? b.titulo.slice(0, 120) : null,
          p_imagen: typeof b.imagen === "string" && /^\/[A-Za-z0-9_./-]{1,200}$/.test(b.imagen) ? b.imagen : null,
          p_costo: entero(b.costo), p_cupo: entero(b.cupo), p_activo: typeof b.activo === "boolean" ? b.activo : null,
          p_orden: Number.isInteger(b.orden) ? b.orden : null }));
      }
      case "alertas": return salir(await rpc("esencia_admin_alertas"));
      case "alerta":
        if (!/^\d{1,18}$/.test(id)) return salir({ ok: false, msg: "Alerta inválida" }, 400);
        return salir(await rpc("esencia_admin_alerta", { p_id: Number(id), p_autor: autor }));
    }
    return salir({ ok: false, msg: "Acción desconocida" }, 400);
  } catch (e) {
    const codigo = String((e as any)?.message || "").split(":")[0].trim();
    if (MENSAJES[codigo]) return salir({ ok: false, codigo, msg: MENSAJES[codigo] }, 400);
    console.error("esencia-admin", b?.accion, (e as any)?.message);
    return salir({ ok: false, msg: "Error interno" }, 500);
  }
});
