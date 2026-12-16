// ===========================================================
// Tienda PEW1 — Edge Function: tienda-admin  (proyecto anima-company)
//
// La puerta de administración de la tienda. La usa SOLO el panel
// «Mi tienda» de ANIMA STUDIO, de servidor a servidor:
//
//   STUDIO (navegador del dueño) ──JWT──▶ tienda-propia (Supabase de STUDIO)
//        └── verifica que es el Alma dueña de la tienda
//            └──llave compartida──▶ esta función ──service_role──▶ tablas tienda_*
//
// No reemplaza ni toca a `tienda-pagos`: el cobro sigue igual.
// Nada de aquí se abre a un navegador: sin CORS y sin la llave responde 401.
//
// ACCIONES (POST JSON, cabecera x-tienda-llave):
//   { accion: "resumen", desde?: ISO }             → pedidos (con ítems), productos (con variantes,
//                                                    reservado y disponible), suscriptores
//   { accion: "pedido", numero, estado?, nota?, reponer? }
//                                                  → cambia el estado de despacho o agrega una nota
//   { accion: "variante", id, stock?, activo? }    → stock (null = ilimitado) o activar/pausar
//   { accion: "producto", id, activo }             → mostrar u ocultar en la tienda
//
// El PRECIO no se cambia aquí: la vitrina lo lee de tienda/catalogo.json y
// un precio distinto en la base cobraría otra cosa de la que se ve.
//
// Secretos (Supabase → Edge Functions → Secrets):
//   TIENDA_ADMIN_LLAVE   llave larga al azar; la misma en la función tienda-propia de STUDIO
//
// Deploy: supabase functions deploy tienda-admin --no-verify-jwt
// ===========================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
const JSONH = { "Content-Type": "application/json" };
const salir = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: JSONH });

const NUMERO = /^PEW-[A-F0-9]{6}$/;
const ID = /^[A-Za-z0-9_.:-]{1,80}$/;

// Qué puede cambiar una persona a mano. Lo demás lo decide Mercado Pago
// (creado, pendiente, rechazado, expirado) vía tienda-pagos.
const PASOS: Record<string, string[]> = {
  pagado:     ["despachado", "cancelado"],
  revisar:    ["pagado", "cancelado"],          // el monto no calzó: se revisa en Mercado Pago y se decide
  despachado: ["entregado", "pagado"],          // «pagado» = deshacer el despacho
  entregado:  ["despachado"],
};

function iguales(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
class Negocio extends Error {}
const ahora = () => new Date().toISOString();

// ---------------------------------------------------------------- lectura
async function resumen(desde: string) {
  const [ped, prod, sus, disp] = await Promise.all([
    admin.from("tienda_pedidos")
      .select("id, numero, estado, comprador, subtotal, descuento, cupon, envio, total, envio_cotizar, sin_stock, mp_status, mp_detail, mp_payment_id, pagado_at, notas_internas, created_at, updated_at, tienda_pedido_items(variante_id, titulo, variante_titulo, precio, precio_final, cantidad)")
      .gte("created_at", desde).order("created_at", { ascending: false }).limit(2000),
    admin.from("tienda_productos")
      .select("id, handle, titulo, coleccion, envio, activo, updated_at, tienda_variantes(id, titulo, sku, precio, stock, activo, updated_at)")
      .order("titulo"),
    admin.from("tienda_suscriptores").select("email, origen, created_at").order("created_at", { ascending: false }).limit(500),
    admin.rpc("tienda_disponible"),
  ]);
  for (const r of [ped, prod, sus, disp]) if (r.error) throw r.error;
  const disponible: Record<string, number | null> = {};
  for (const d of (disp.data || []) as any[]) disponible[d.variante_id] = d.disponible;
  // Lo apartado por quien está pagando: misma regla que tienda_reservado()
  // («pendiente», o «creado» hace menos de 35 minutos).
  const reservado: Record<string, number> = {};
  const corte = Date.now() - 35 * 60000;
  for (const p of (ped.data || []) as any[]) {
    if (!(p.estado === "pendiente" || (p.estado === "creado" && new Date(p.created_at).getTime() > corte))) continue;
    for (const i of p.tienda_pedido_items || []) reservado[i.variante_id] = (reservado[i.variante_id] || 0) + i.cantidad;
  }
  return {
    ok: true, generado: ahora(),
    pedidos: ped.data || [],
    productos: (prod.data || []).map((p: any) => ({
      ...p,
      tienda_variantes: (p.tienda_variantes || []).map((v: any) => ({ ...v, reservado: reservado[v.id] || 0, disponible: v.id in disponible ? disponible[v.id] : null, en_venta: v.id in disponible })),
    })),
    suscriptores: sus.data || [],
  };
}

// ---------------------------------------------------------------- cambios
async function cambiarPedido(b: any) {
  const numero = String(b.numero || "");
  if (!NUMERO.test(numero)) throw new Negocio("Número de pedido inválido");
  const { data: p, error } = await admin.from("tienda_pedidos")
    .select("id, estado, notas_internas, tienda_pedido_items(variante_id, cantidad)").eq("numero", numero).maybeSingle();
  if (error) throw error;
  if (!p) throw new Negocio("No existe ese pedido");
  const x = p as any;
  const nota = String(b.nota || "").trim().slice(0, 500);
  const cambios: Record<string, unknown> = { updated_at: ahora() };
  const bitacora: string[] = [];
  if (b.estado) {
    const destino = String(b.estado);
    if (!(PASOS[x.estado] || []).includes(destino)) throw new Negocio(`No se puede pasar de «${x.estado}» a «${destino}»`);
    cambios.estado = destino;
    bitacora.push(`${x.estado} → ${destino}`);
    // Cancelar un pedido ya pagado no devuelve el dinero: eso se hace en Mercado Pago.
    // Si se pide, se repone el stock que el pago había descontado.
    if (destino === "cancelado" && b.reponer === true && ["pagado", "revisar"].includes(x.estado)) {
      for (const i of x.tienda_pedido_items || []) {
        const { data: v } = await admin.from("tienda_variantes").select("stock").eq("id", i.variante_id).maybeSingle();
        if (v && (v as any).stock !== null) {
          await admin.from("tienda_variantes").update({ stock: (v as any).stock + i.cantidad, updated_at: ahora() }).eq("id", i.variante_id);
        }
      }
      bitacora.push("stock repuesto");
    }
  }
  if (nota) bitacora.push(nota);
  if (!bitacora.length) throw new Negocio("Nada que cambiar");
  const linea = `[${new Date().toLocaleString("es-CL", { timeZone: "America/Santiago" })} · STUDIO] ${bitacora.join(" · ")}`;
  cambios.notas_internas = [x.notas_internas, linea].filter(Boolean).join("\n");
  const { error: e2 } = await admin.from("tienda_pedidos").update(cambios).eq("id", x.id);
  if (e2) throw e2;
  return { ok: true, estado: cambios.estado || x.estado, notas_internas: cambios.notas_internas };
}

async function cambiarVariante(b: any) {
  const id = String(b.id || "");
  if (!ID.test(id)) throw new Negocio("Variante inválida");
  const cambios: Record<string, unknown> = { updated_at: ahora() };
  if ("stock" in b) {
    if (b.stock === null) cambios.stock = null;
    else {
      const n = Number(b.stock);
      if (!Number.isInteger(n) || n < 0 || n > 100000) throw new Negocio("El stock tiene que ser un número entero desde 0");
      cambios.stock = n;
    }
  }
  if ("activo" in b) cambios.activo = b.activo === true;
  if (Object.keys(cambios).length === 1) throw new Negocio("Nada que cambiar");
  const { data, error } = await admin.from("tienda_variantes").update(cambios).eq("id", id).select("id, stock, activo").maybeSingle();
  if (error) throw error;
  if (!data) throw new Negocio("No existe esa variante");
  return { ok: true, variante: data };
}

async function cambiarProducto(b: any) {
  const id = String(b.id || "");
  if (!ID.test(id)) throw new Negocio("Producto inválido");
  if (typeof b.activo !== "boolean") throw new Negocio("Falta activo");
  const { data, error } = await admin.from("tienda_productos").update({ activo: b.activo, updated_at: ahora() }).eq("id", id).select("id, activo").maybeSingle();
  if (error) throw error;
  if (!data) throw new Negocio("No existe ese producto");
  return { ok: true, producto: data };
}

// ---------------------------------------------------------------- puerta
Deno.serve(async (req) => {
  if (req.method !== "POST") return salir({ ok: false, msg: "Método no permitido" }, 405);
  const llave = Deno.env.get("TIENDA_ADMIN_LLAVE") || "";
  if (llave.length < 32 || !iguales(req.headers.get("x-tienda-llave") || "", llave)) return salir({ ok: false, msg: "No autorizado" }, 401);
  let b: any = {};
  try { b = JSON.parse((await req.text()) || "{}"); } catch { b = {}; }
  try {
    if (b.accion === "resumen") {
      const d = new Date(b.desde || Date.now() - 400 * 86400000);
      return salir(await resumen(isNaN(d.getTime()) ? new Date(Date.now() - 400 * 86400000).toISOString() : d.toISOString()));
    }
    if (b.accion === "pedido") return salir(await cambiarPedido(b));
    if (b.accion === "variante") return salir(await cambiarVariante(b));
    if (b.accion === "producto") return salir(await cambiarProducto(b));
    return salir({ ok: false, msg: "Acción desconocida" }, 400);
  } catch (e) {
    if (e instanceof Negocio) return salir({ ok: false, msg: e.message }, 400);
    console.error("tienda-admin", b?.accion, (e as Error).message);
    return salir({ ok: false, msg: "Error interno" }, 500);
  }
});
