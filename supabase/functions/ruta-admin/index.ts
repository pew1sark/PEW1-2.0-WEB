// ===========================================================
// PEW1 — Edge Function: ruta-admin  (proyecto anima-company)
//
// Deja editar la sección Ruta de sarkpew1.com (paradas, encuentros,
// enlaces y fotos) desde la pestaña «Ruta» de la Tienda web en ANIMA
// STUDIO. Misma puerta que tienda-admin: la sesión de STUDIO tiene que
// estar en public.tienda_admins.
//
// DÓNDE QUEDA
//   Bucket público «ruta» (migración 20261225_ruta_storage.sql):
//     ruta.json               lo que lee el mapa del sitio (assets/ruta-mapa.js)
//     historial/<fecha>.json  copia de cada versión publicada
//     fotos/<id>.jpg (+ -sm)  fotos subidas desde STUDIO
//   Si ruta.json no existe, el sitio usa /data/ruta.json del repo.
//
// ACCIONES (POST JSON, Authorization: Bearer <sesión de STUDIO>):
//   { accion: "leer" }          → { ruta, origen: "consola" | "sitio", actualizado }
//   { accion: "guardar", ruta } → valida, publica ruta.json y guarda copia
//   { accion: "foto" }          → dos URL firmadas de un solo uso para subir
//                                 la foto (grande y miniatura) y su dirección pública
//
// Deploy: supabase functions deploy ruta-admin --no-verify-jwt
// ===========================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const STUDIO_URL = "https://jwxeowowuxmijuexdrua.supabase.co";
const STUDIO_PUBLICA = "sb_publishable_vrVyAVt19nSsedXoCzYr-g_QFQc9w_R";
const ORIGENES = ["https://www.animatsc.com", "https://animatsc.com", "http://localhost:5180", "http://127.0.0.1:5500"];
const BUCKET = "ruta";
const PUBLICO = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/`;
const SITIO_JSON = "https://www.sarkpew1.com/data/ruta.json";

class Negocio extends Error {}
const ahora = () => new Date().toISOString();

// ---------------------------------------------------------------- validación
const FOTO_PORTAFOLIO = /^[a-z0-9-]{1,80}$/;
const FOTO_SUBIDA = new RegExp("^" + PUBLICO.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "fotos/[0-9a-f-]{36}\\.jpg$");
const ID = /^[a-z0-9-]{1,60}$/;

function texto(v: unknown, max: number, campo: string, obligatorio = false): string {
  const s = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim() : "";
  if (obligatorio && !s) throw new Negocio(`Falta ${campo}`);
  if (s.length > max) throw new Negocio(`${campo} es demasiado largo (máximo ${max} letras)`);
  return s;
}
function numero(v: unknown, min: number, max: number, campo: string): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new Negocio(`${campo} no es válido`);
  return Math.round(n * 10000) / 10000;
}
function enlace(v: unknown, campo: string): string {
  const s = texto(v, 400, campo);
  if (!s) return "";
  let u: URL;
  try { u = new URL(s); } catch { throw new Negocio(`${campo}: no es una dirección web`); }
  if (u.protocol !== "https:") throw new Negocio(`${campo}: tiene que empezar con https://`);
  return u.toString();
}
function foto(v: any, campo: string) {
  if (!v || typeof v !== "object") throw new Negocio(`${campo} no es válida`);
  const img = texto(v.img, 300, campo, true);
  if (!FOTO_PORTAFOLIO.test(img) && !FOTO_SUBIDA.test(img)) throw new Negocio(`${campo}: foto desconocida`);
  return { img, titulo: texto(v.titulo, 120, `${campo} · título`) };
}
function validar(r: any) {
  if (!r || typeof r !== "object" || !Array.isArray(r.paradas)) throw new Negocio("Ruta inválida");
  if (r.paradas.length > 120) throw new Negocio("Demasiadas paradas");
  const casa = r.casa && typeof r.casa === "object" ? r.casa : { ciudad: "Concepción", lat: -36.827, lon: -73.05 };
  const ids = new Set<string>();
  const paradas = r.paradas.map((p: any, i: number) => {
    const donde = `Parada ${i + 1}`;
    const id = texto(p?.id, 60, `${donde} · id`, true);
    if (!ID.test(id) || ids.has(id)) throw new Negocio(`${donde}: id repetido o inválido`);
    ids.add(id);
    if (!Array.isArray(p.eventos) || !p.eventos.length) throw new Negocio(`${texto(p.ciudad, 80, donde) || donde}: necesita al menos un encuentro o mural`);
    if (p.eventos.length > 40 || (p.fotos || []).length > 30) throw new Negocio(`${donde}: demasiados elementos`);
    const out: Record<string, unknown> = {
      id,
      ciudad: texto(p.ciudad, 80, `${donde} · ciudad`, true),
      pais: texto(p.pais, 40, `${donde} · país`, true),
      lat: numero(p.lat, -90, 90, `${donde} · latitud`),
      lon: numero(p.lon, -180, 180, `${donde} · longitud`),
    };
    const region = texto(p.region, 80, `${donde} · región`);
    if (region) out.region = region;
    if (p.zona === true) out.zona = true;
    if (p.casa === true) out.casa = true;
    const fotos = (Array.isArray(p.fotos) ? p.fotos : []).map((f: any, j: number) => foto(f, `${donde} · foto ${j + 1}`));
    if (fotos.length) out.fotos = fotos;
    out.eventos = p.eventos.map((e: any, j: number) => {
      const dd = `${out.ciudad} · encuentro ${j + 1}`;
      const ev: Record<string, unknown> = {
        anio: numero(e?.anio, 1990, 2100, `${dd} · año`),
        nombre: texto(e?.nombre, 160, `${dd} · nombre`, true),
        tipo: texto(e?.tipo, 60, `${dd} · tipo`) || "Mural",
        enlace: enlace(e?.enlace, `${dd} · enlace`),
      };
      if (e?.foto) ev.foto = foto(e.foto, `${dd} · foto`);
      return ev;
    });
    return out;
  });
  const enLinea = (Array.isArray(r.enLinea) ? r.enLinea : []).slice(0, 40).map((e: any, j: number) => {
    const ev: Record<string, unknown> = {
      anio: numero(e?.anio, 1990, 2100, `En línea ${j + 1} · año`),
      nombre: texto(e?.nombre, 160, `En línea ${j + 1} · nombre`, true),
      pais: texto(e?.pais, 80, `En línea ${j + 1} · países`),
    };
    const l = enlace(e?.enlace, `En línea ${j + 1} · enlace`);
    if (l) ev.enlace = l;
    return ev;
  });
  return {
    _nota: "Publicado desde ANIMA STUDIO (Tienda web · Ruta). Si este archivo existe, el mapa de sarkpew1.com lo usa en lugar de /data/ruta.json.",
    actualizado: ahora(),
    casa: { ciudad: texto(casa.ciudad, 80, "Casa · ciudad") || "Concepción", lat: numero(casa.lat, -90, 90, "Casa · latitud"), lon: numero(casa.lon, -180, 180, "Casa · longitud") },
    paradas,
    enLinea,
  };
}

// ---------------------------------------------------------------- acciones
async function leer() {
  const { data, error } = await admin.storage.from(BUCKET).download("ruta.json");
  if (!error && data) {
    const ruta = JSON.parse(await data.text());
    return { ok: true, origen: "consola", ruta, actualizado: ruta.actualizado || null };
  }
  const r = await fetch(SITIO_JSON, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error("No se pudo leer la ruta del sitio");
  return { ok: true, origen: "sitio", ruta: await r.json(), actualizado: null };
}

async function guardar(b: any) {
  const ruta = validar(b.ruta);
  const cuerpo = JSON.stringify(ruta, null, 1);
  if (cuerpo.length > 400000) throw new Negocio("La ruta quedó demasiado grande");
  const blob = new Blob([cuerpo], { type: "application/json" });
  const { error } = await admin.storage.from(BUCKET).upload("ruta.json", blob, { upsert: true, contentType: "application/json", cacheControl: "30" });
  if (error) throw error;
  const copia = await admin.storage.from(BUCKET).upload(`historial/${ruta.actualizado.replace(/[:.]/g, "-")}.json`, blob, { contentType: "application/json" });
  if (copia.error) console.warn("ruta-admin historial", copia.error.message);
  return { ok: true, actualizado: ruta.actualizado, paradas: ruta.paradas.length };
}

async function foto_() {
  const id = crypto.randomUUID();
  const subidas = [];
  for (const nombre of [`fotos/${id}.jpg`, `fotos/${id}-sm.jpg`]) {
    const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(nombre);
    if (error || !data) throw error || new Error("Sin URL de subida");
    subidas.push({ path: nombre, url: data.signedUrl });
  }
  return { ok: true, img: PUBLICO + `fotos/${id}.jpg`, subidas };
}

// ---------------------------------------------------------------- puerta
async function usuarioStudio(req: Request): Promise<string | null> {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt || jwt.split(".").length !== 3) return null;
  try {
    const r = await fetch(STUDIO_URL + "/auth/v1/user", { headers: { apikey: STUDIO_PUBLICA, Authorization: "Bearer " + jwt }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const u = await r.json().catch(() => null);
    return u && typeof u.id === "string" ? u.id : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  const origen = req.headers.get("Origin") || "";
  const CORS: Record<string, string> = ORIGENES.includes(origen)
    ? { "Access-Control-Allow-Origin": origen, "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" }
    : {};
  const salir = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return salir({ ok: false, msg: "Método no permitido" }, 405);

  const uid = await usuarioStudio(req);
  if (!uid) return salir({ ok: false, msg: "Tu sesión de STUDIO no es válida. Vuelve a entrar." }, 401);
  const { data: permiso, error: ep } = await admin.from("tienda_admins").select("studio_user_id").eq("studio_user_id", uid).maybeSingle();
  if (ep) { console.error("ruta-admin permisos", ep.message); return salir({ ok: false, msg: "Error interno" }, 500); }
  if (!permiso) return salir({ ok: false, msg: "Esta cuenta de STUDIO no puede editar la ruta del sitio" }, 403);

  let b: any = {};
  try { b = JSON.parse((await req.text()) || "{}"); } catch { b = {}; }
  try {
    if (b.accion === "leer") return salir(await leer());
    if (b.accion === "guardar") return salir(await guardar(b));
    if (b.accion === "foto") return salir(await foto_());
    return salir({ ok: false, msg: "Acción desconocida" }, 400);
  } catch (e) {
    if (e instanceof Negocio) return salir({ ok: false, msg: e.message }, 400);
    console.error("ruta-admin", b?.accion, (e as Error).message);
    return salir({ ok: false, msg: "Error interno" }, 500);
  }
});
