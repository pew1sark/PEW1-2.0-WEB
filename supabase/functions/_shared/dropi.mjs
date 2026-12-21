// Solo servidor. El catálogo y el destino deben resolverse y validarse en el servidor.
// Una cotización por bodega. No se usa el precio enviado por el navegador.
function check(ok, code) { if (!ok) throw new Error(code); }
const money = n => Number.isSafeInteger(n) && n >= 0;
export async function cotizar(items, destino, catalogo, proveedor, now = Date.now()) {
  check(Array.isArray(items) && items.length && items.length <= 50 && destino?.comuna, 'DATOS');
  const cantidades = new Map(), grupos = new Map();
  for (const {sku, cantidad} of items) {
    check(typeof sku === 'string' && catalogo.has(sku) && Number.isInteger(cantidad) && cantidad > 0, 'PRODUCTO');
    const n = (cantidades.get(sku) || 0) + cantidad;
    check(n <= 99, 'CANTIDAD');
    cantidades.set(sku,n);
  }
  let subtotal = 0, envio = 0, vence = now + 600000;
  for (const [sku,cantidad] of cantidades) {
    const {precio, costoMaximo} = catalogo.get(sku);
    const ficha = await proveedor.inventario(sku);
    check(ficha?.sku === sku && ficha.bodega && Number.isSafeInteger(ficha.stock) && ficha.stock >= cantidad, 'SIN_STOCK');
    check(money(precio) && money(costoMaximo) && money(ficha.costo) && ficha.costo > 0 &&
      ficha.costo <= costoMaximo && costoMaximo < precio, 'REVISAR_PRECIO');
    subtotal += precio * cantidad;
    if (!grupos.has(ficha.bodega)) grupos.set(ficha.bodega, []);
    grupos.get(ficha.bodega).push({sku,cantidad,precio,costo:ficha.costo});
  }
  const paquetes = [];
  for (const [bodega,lineas] of grupos) {
    const tarifa = await proveedor.flete({bodega,lineas,destino});
    check(tarifa?.referencia && money(tarifa.valor) && Number.isSafeInteger(tarifa.vence) && tarifa.vence > now, 'SIN_FLETE');
    vence = Math.min(vence,tarifa.vence);
    envio += tarifa.valor;
    paquetes.push({bodega,lineas,tarifa});
  }
  check(money(subtotal + envio), 'TOTAL');
  return {subtotal,envio,total:subtotal+envio,vence,paquetes};
}

// Usar solo con el pago consultado a Mercado Pago y el pedido persistido.
// La cola debe insertar todo en una transacción con restricción única por
// pedido y bodega. No permitir reenvíos ciegos si el proveedor no responde.
export async function programar(pedido, pago, cola, now = Date.now()) {
  check(pedido?.estado === 'pagado' && pedido.numero && pedido.reservaConfirmada === true, 'REVISAR_PEDIDO');
  check(pago?.status === 'approved' && pago.id && String(pago.id) === String(pedido.pagoId) &&
    pago.external_reference === pedido.numero && pago.currency_id === 'CLP' &&
    pago.transaction_amount === pedido.total && money(pedido.total) && pedido.total > 0 &&
    pago.transaction_amount_refunded === 0, 'REVISAR_PAGO');
  check(pedido.vence > now && pedido.paquetes.length > 0, 'REVALIDAR_RESERVA');
  return await cola.insertarUnaVez(pedido.paquetes.map(({bodega})=>({
    pedido:pedido.numero,bodega,contraEntrega:false,clave:JSON.stringify([pedido.numero,bodega])
  })));
}
