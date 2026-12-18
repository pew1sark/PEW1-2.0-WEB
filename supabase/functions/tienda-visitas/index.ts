// ===========================================================
// Tienda PEW1 — Edge Function: tienda-visitas  (proyecto anima-company)
//
// Registro propio de visitas de sarkpew1.com y lectura para la pestaña
// «En vivo» de la Tienda web en ANIMA STUDIO.
//
//   1) Desde el sitio (público, sin sesión):
//      POST { accion: "registrar", sesion, eventos:[…], geo?: true }
//      Lo manda assets/visitas.js. Responde { ok, geo } para que el sitio
//      sepa si ya quedó ubicada la sesión.
//   2) Desde STUDIO (Authorization: Bearer <sesión de STUDIO>):
//      POST { accion: "panel", dias? }
//      Misma puerta que tienda-admin: la sesión de STUDIO tiene que estar
//      en public.tienda_admins.
//
// PRIVACIDAD
//   - No se guarda la IP. Solo se usa en la primera señal de cada sesión
//     para pedir la ciudad aproximada a GeoJS, y se descarta.
//   - No se guarda el navegador completo: el sitio manda solo el tipo de
//     aparato, el navegador y el sistema, ya resumidos.
//   - La sesión es un id al azar que vive lo que dura la pestaña.
//   - Los robots conocidos (buscadores, vistas previas de enlaces) no cuentan.
//
// Deploy: supabase functions deploy tienda-visitas --no-verify-jwt
// Requiere la migración supabase/migrations/20261218_tienda_visitas.sql
// ===========================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const STUDIO_URL = "https://jwxeowowuxmijuexdrua.supabase.co";
const STUDIO_PUBLICA = "sb_publishable_vrVyAVt19nSsedXoCzYr-g_QFQc9w_R";
const ORIGENES_SITIO = ["https://www.sarkpew1.com", "https://sarkpew1.com", "https://pew1sark.github.io"];
const ORIGENES_STUDIO = ["https://www.animatsc.com", "https://animatsc.com", "http://localhost:5180", "http://127.0.0.1:5500"];

const EVENTOS = new Set(["vista", "ver_producto", "carrito", "pago", "compra", "lead", "contacto"]);
const SESION = /^[A-Za-z0-9]{12,40}$/;
const ROBOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|meta-externalagent|whatsapp\/|headless|lighthouse|pingdom|uptime|curl|wget|python|axios|go-http/i;

const corto = (v: unknown, n = 160) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
const numero = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n < 1e10 ? Math.round(n) : null; };

// ---------------------------------------------------------------- canal
// De dónde llegó la sesión. Se decide con lo que trae la primera página:
// UTM, ids de clic de los anuncios, el referente y si se abrió dentro de
// la app de Instagram o Facebook (que casi nunca mandan referente).
function canal(o: Record<string, string | null>) {
  const src = (o.utm_source || "").toLowerCase(), med = (o.utm_medium || "").toLowerCase();
  const ref = (o.referente || "").toLowerCase();
  const pagado = /^(paid|cpc|ppc|ads?|paid_social|paidsocial|cpm)$/.test(med) || !!o.fbclid_pagado || !!o.gclid || !!o.ttclid;
  const de = (x: string) => src.includes(x) || ref.includes(x);
  let c = "otros";
  if (/^(ig|instagram)/.test(src) || ref.includes("instagram") || o.app === "instagram") c = "instagram";
  else if (/^(fb|facebook|meta)/.test(src) || /(^|\.)facebook\.com|fb\.me|fb\.com/.test(ref) || o.app === "facebook") c = "facebook";
  else if (de("whatsapp") || ref === "wa.me") c = "whatsapp";
  else if (de("tiktok") || o.ttclid) c = "tiktok";
  else if (de("google") || o.gclid) c = "google";
  else if (/bing|duckduckgo|yahoo|ecosia|brave/.test(src + ref)) c = "buscadores";
  else if (de("youtube") || ref === "youtu.be") c = "youtube";
  else if (de("pinterest")) c = "pinterest";
  else if (/(^|\.)(t\.co|twitter\.com|x\.com)$/.test(ref) || src === "x" || src === "twitter") c = "x";
  else if (de("linktr")) c = "linktree";
  else if (/mail|newsletter|correo/.test(src + med)) c = "correo";
  else if (o.fbclid) c = "facebook";
  else if (!src && !ref) c = "directo";
  return { canal: c, pagado };
}

// ---------------------------------------------------------------- ubicación
async function ubicar(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "";
  if (!/^[0-9a-f.:]{3,45}$/i.test(ip)) return null;
  try {
    const r = await fetch(`https://get.geojs.io/v1/ip/geo/${encodeURIComponent(ip)}.json`, { signal: AbortSignal.timeout(2000) });
    if (!r.ok) return null;
    const g = await r.json();
    const lat = Number(g.latitude), lon = Number(g.longitude);
    if (!g.country_code) return null;
    return {
      pais: corto(g.country_code, 2)?.toUpperCase() || null, pais_nombre: corto(g.country, 60),
      region: corto(g.region, 80), ciudad: corto(g.city, 80),
      // Dos decimales: la ciudad, no la calle.
      lat: Number.isFinite(lat) ? Math.round(lat * 100) / 100 : null,
      lon: Number.isFinite(lon) ? Math.round(lon * 100) / 100 : null,
    };
  } catch { return null; }
}

// ---------------------------------------------------------------- registrar
async function registrar(req: Request, b: any) {
  const ua = req.headers.get("user-agent") || "";
  if (ROBOT.test(ua)) return { ok: true, ignorado: true };
  const sesion = String(b.sesion || "");
  if (!SESION.test(sesion)) return { ok: false, msg: "sesión inválida" };
  const lista = Array.isArray(b.eventos) ? b.eventos.slice(0, 12) : [];
  const llegada = b.llegada && typeof b.llegada === "object" ? b.llegada : {};
  const attr = {
    referente: corto(llegada.referente, 120), utm_source: corto(llegada.utm_source, 80), utm_medium: corto(llegada.utm_medium, 80),
    utm_campaign: corto(llegada.utm_campaign, 120), utm_content: corto(llegada.utm_content, 120), utm_term: corto(llegada.utm_term, 120),
    entrada: corto(llegada.entrada, 200),
  };
  const c = canal({ ...attr, fbclid: llegada.fbclid ? "1" : null, fbclid_pagado: llegada.fbclid && attr.utm_medium ? "1" : null,
    gclid: llegada.gclid ? "1" : null, ttclid: llegada.ttclid ? "1" : null, app: corto(llegada.app, 20) });
  const aparato = b.aparato && typeof b.aparato === "object" ? b.aparato : {};
  const base = { ...attr, ...c,
    dispositivo: ["movil", "tablet", "escritorio"].includes(aparato.dispositivo) ? aparato.dispositivo : null,
    navegador: corto(aparato.navegador, 30), so: corto(aparato.so, 30), idioma: corto(aparato.idioma, 12), zona_horaria: corto(aparato.zona, 50) };

  const geo = b.geo === true && lista.length ? await ubicar(req) : null;
  const eventos = lista.filter((e: any) => e && EVENTOS.has(e.evento)).map((e: any, i: number) => ({
    ...base, ...(i === 0 && geo ? geo : {}),
    evento: e.evento, ruta: corto(e.ruta, 200), titulo: corto(e.titulo, 120),
    producto: corto(e.producto, 100), producto_titulo: corto(e.producto_titulo, 120),
    valor: numero(e.valor), pedido: corto(e.pedido, 20),
  }));
  const { error } = await admin.rpc("tienda_visitas_registrar", { p: { sesion, eventos, ruta: corto(b.ruta, 200), titulo: corto(b.titulo, 120) } });
  if (error) { console.error("tienda-visitas registrar", error.message); return { ok: false }; }
  return { ok: true, geo: !!geo };
}

// ---------------------------------------------------------------- puerta de STUDIO
async function usuarioStudio(req: Request): Promise<string | null> {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt || jwt.split(".").length !== 3) return null;
  try {
    const r = await fetch(STUDIO_URL + "/auth/v1/user", { headers: { apikey: STUDIO_PUBLICA, Authorization: "Bearer " + jwt }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const u = await r.json().catch(() => null);
    return u && typeof u.id === "string" ? u.id : null;
  } catch { return null; }
}

Deno.serve(async (req) => {
  const origen = req.headers.get("Origin") || "";
  const permitido = ORIGENES_SITIO.includes(origen) || ORIGENES_STUDIO.includes(origen);
  const CORS: Record<string, string> = permitido
    ? { "Access-Control-Allow-Origin": origen, "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" }
    : {};
  const salir = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json", ...CORS } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return salir({ ok: false }, 405);

  const texto = await req.text();
  if (texto.length > 16000) return salir({ ok: false }, 413);
  let b: any = {};
  try { b = JSON.parse(texto || "{}"); } catch { b = {}; }

  try {
    if (b.accion === "registrar") {
      // Solo el sitio de la tienda (sendBeacon manda Origin igual que fetch).
      if (!ORIGENES_SITIO.includes(origen)) return salir({ ok: false }, 403);
      return salir(await registrar(req, b));
    }
    if (b.accion === "panel") {
      const uid = await usuarioStudio(req);
      if (!uid) return salir({ ok: false, conectada: false, msg: "Tu sesión de STUDIO no es válida. Vuelve a entrar." }, 401);
      const { data: ok, error } = await admin.from("tienda_admins").select("studio_user_id").eq("studio_user_id", uid).maybeSingle();
      if (error) { console.error("tienda-visitas permisos", error.message); return salir({ ok: false, msg: "Error interno" }, 500); }
      if (!ok) return salir({ ok: false, conectada: false, sin_permiso: true, usuario: uid, msg: "Esta cuenta de STUDIO todavía no administra la tienda" }, 403);
      const dias = Math.min(400, Math.max(1, Number(b.dias) || 30));
      const { data, error: e2 } = await admin.rpc("tienda_visitas_panel", { p_desde: new Date(Date.now() - dias * 86400000).toISOString(), p_vivo_min: 3 });
      if (e2) { console.error("tienda-visitas panel", e2.message); return salir({ ok: false, msg: "Error interno" }, 500); }
      return salir({ ok: true, dias, ...(data as Record<string, unknown>) });
    }
    return salir({ ok: false, msg: "Acción desconocida" }, 400);
  } catch (e) {
    console.error("tienda-visitas", b?.accion, (e as Error).message);
    return salir({ ok: false, msg: "Error interno" }, 500);
  }
});
