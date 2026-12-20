// ===========================================================
// Comunidad PEW1 — Edge Function: comunidad  (proyecto anima-company)
//
// La usa SOLO sarkpew1.com. La persona entra con un código de 6 dígitos que le
// manda Supabase Auth (signInWithOtp), y con esa sesión el sitio habla aquí.
// Esta función nunca confía en el navegador: pregunta a Auth de quién es la
// sesión y pasa ese id a las funciones de la base (solo service_role).
//
// ACCIONES (POST JSON, Authorization: Bearer <sesión del miembro>):
//   { accion: "entrar", nombre?, dispositivo? }  → crea la ficha la primera vez; devuelve el resumen
//   { accion: "reglas", nombre? }                → acepta las reglas de Esencia
//   { accion: "visto", tipo: "pagina"|"obra" }   → cuenta la interacción del día (el servidor la mide)
//   { accion: "reclamar" }                       → Esencia del día
//   { accion: "resumen" }                        → saldo, pendiente, historial, canjes
//   { accion: "canjear", variante, envio:{…} }   → pide un canje (queda «por aprobar»)
//   { accion: "catalogo" }                       → qué se puede canjear (sin sesión)
//
// Secretos (opcionales):
//   COMUNIDAD_SAL       texto largo al azar para la huella de red (sin él, no hay tope por red)
//   COMUNIDAD_ORIGENES  orígenes extra permitidos, separados por coma (vista previa)
//
// Deploy: supabase functions deploy comunidad --no-verify-jwt
// ===========================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } });
const SAL = Deno.env.get("COMUNIDAD_SAL") || "";
const ORIGENES = new Set([
  "https://www.sarkpew1.com", "https://sarkpew1.com", "https://pew1sark.github.io",
  "http://localhost:8780", "http://127.0.0.1:8780",
  ...(Deno.env.get("COMUNIDAD_ORIGENES") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
]);

// Lo que ve la persona cuando la base dice que no.
const MENSAJES: Record<string, [number, string]> = {
  CORREO_SIN_VERIFICAR: [403, "Confirma tu correo con el código que te enviamos."],
  CORREO_NO_PERMITIDO: [422, "Usa un correo personal; los correos temporales no pueden juntar Esencia."],
  REGISTRO_LIMITE: [429, "Se crearon demasiadas cuentas desde esta conexión hoy. Inténtalo mañana."],
  NO_ES_MIEMBRO: [403, "Entra con tu cuenta para juntar Esencia."],
  CUENTA_SUSPENDIDA: [403, "Tu cuenta está en revisión. Escríbenos si crees que es un error."],
  FALTAN_REGLAS: [409, "Acepta las reglas de Esencia para empezar."],
  YA_RECLAMADA: [409, "Ya recibiste tu Esencia de hoy. Vuelve mañana."],
  FALTA_INTERACCION: [409, "Recorre la web un poco más: mira una obra o un par de páginas."],
  TOPE_MES: [409, "Llegaste al máximo de Esencia diaria de este mes."],
  ESENCIA_PAUSADA: [503, "La Esencia está en pausa por un momento."],
  CUENTA_MUY_NUEVA: [409, "Tu cuenta necesita unos días más antes de su primer canje."],
  NO_CANJEABLE: [404, "Esa obra no está disponible para canje."],
  SIN_STOCK: [409, "Esa obra se agotó."],
  SALDO_INSUFICIENTE: [409, "Todavía no te alcanza la Esencia para este canje."],
  DATOS_INVALIDOS: [422, "Revisa los datos de envío."],
  CANJE_RECIENTE: [409, "Ya hiciste un canje este mes. Puedes canjear de nuevo en 30 días."],
  DIRECCION_RECIENTE: [409, "Esa dirección ya recibió un canje este mes."],
  RUT_RECIENTE: [409, "Ese RUT ya recibió un canje este mes."],
  CUPO_MES: [409, "Se acabaron los canjes de este mes. Vuelve el próximo mes."],
  CUPO_OBRA: [409, "Esa obra ya no tiene canjes este mes. Elige otra."],
};

async function huella(texto: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

Deno.serve(async (req) => {
  const origen = req.headers.get("Origin") || "";
  const h: Record<string, string> = {
    "Access-Control-Allow-Origin": ORIGENES.has(origen) ? origen : "https://www.sarkpew1.com",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin", "Content-Type": "application/json", "Cache-Control": "private, no-store",
  };
  const salir = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return salir({ ok: false, error: "Método no permitido" }, 405);
  if (origen && !ORIGENES.has(origen)) return salir({ ok: false, error: "Origen no autorizado" }, 403);

  let b: any = {};
  try { b = JSON.parse((await req.text()) || "{}"); } catch { b = {}; }
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await admin.rpc(fn, args);
    if (error) throw error;
    return data;
  };

  try {
    if (b.accion === "catalogo") return salir(await rpc("esencia_catalogo_publico", {}));

    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!jwt || jwt.split(".").length !== 3) return salir({ ok: false, error: "Entra con tu cuenta." }, 401);
    const { data: quien, error: errAuth } = await admin.auth.getUser(jwt);
    const u = quien?.user;
    if (errAuth || !u) return salir({ ok: false, error: "Tu sesión venció. Vuelve a entrar." }, 401);
    const uid = u.id;

    if (b.accion === "entrar") {
      const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
      const red = SAL && ip ? await huella(SAL + "|" + ip) : "";
      const disp = typeof b.dispositivo === "string" && /^[A-Za-z0-9-]{16,64}$/.test(b.dispositivo)
        ? await huella("d|" + b.dispositivo) : "";
      await rpc("esencia_registrar", {
        p_uid: uid, p_email: u.email || "", p_verificado: u.email_confirmed_at || null,
        p_nombre: String(b.nombre || "").slice(0, 60), p_red: red, p_disp: disp });
      return salir(await rpc("esencia_mi_resumen", { p_uid: uid }));
    }
    if (b.accion === "reglas") {
      await rpc("esencia_aceptar_reglas", { p_uid: uid, p_nombre: String(b.nombre || "").slice(0, 60) });
      return salir(await rpc("esencia_mi_resumen", { p_uid: uid }));
    }
    if (b.accion === "visto") {
      await rpc("esencia_actividad_marcar", { p_uid: uid, p_tipo: b.tipo === "obra" ? "obra" : "pagina" });
      return salir({ ok: true });
    }
    if (b.accion === "reclamar") {
      const r = await rpc("esencia_reclamar", { p_uid: uid });
      return salir({ ...(await rpc("esencia_mi_resumen", { p_uid: uid })), recibido: r?.puntos ?? 0 });
    }
    if (b.accion === "resumen") return salir(await rpc("esencia_mi_resumen", { p_uid: uid }));
    if (b.accion === "canjear") {
      const variante = String(b.variante || "");
      if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(variante)) return salir({ ok: false, error: "Obra inválida." }, 422);
      const e = b.envio && typeof b.envio === "object" ? b.envio : {};
      const envio = Object.fromEntries(["nombre", "rut", "telefono", "direccion", "comuna", "region", "notas"]
        .map((k) => [k, String(e[k] ?? "").slice(0, 300)]));
      const r = await rpc("esencia_canjear", { p_uid: uid, p_variante: variante, p_envio: envio });
      return salir({ ...(await rpc("esencia_mi_resumen", { p_uid: uid })), canje: r });
    }
    return salir({ ok: false, error: "Acción no válida." }, 400);
  } catch (e) {
    const codigo = String((e as any)?.message || "").split(":")[0].trim();
    const m = MENSAJES[codigo];
    if (m) return salir({ ok: false, codigo, error: m[1] }, m[0]);
    console.error("comunidad", b?.accion, (e as any)?.message);
    return salir({ ok: false, error: "No se pudo completar. Inténtalo de nuevo." }, 500);
  }
});
