# Tienda PEW1 (www.sarkpew1.com/tienda)

Tienda propia que reemplaza a Shopify. Pago con **Mercado Pago Checkout Pro**.

## Cómo funciona
- `catalogo.json` es la **vitrina**: fotos, textos, opciones y precios que se ven.
- Supabase **anima-company** guarda el **precio y el stock que valen**, en las tablas `tienda_productos` y `tienda_variantes`. Cada compra se cobra con el precio de la base, nunca con el del navegador.
- La función `tienda-pagos` (código en `supabase/functions/tienda-pagos`):
  - da el stock en vivo;
  - crea el cobro;
  - recibe el aviso de Mercado Pago, vuelve a consultar el pago y descuenta el stock.
- Mientras alguien está pagando, su compra aparta el stock por 35 minutos. Así dos personas no pueden pagar la misma obra única.
- Cada venta pagada llega por correo a contactosark@icloud.com (FormSubmit).
- Si Mercado Pago no está conectado, el carrito manda el pedido por WhatsApp.

## Secretos (Supabase → Edge Functions → Secrets)
| Nombre | Valor |
|---|---|
| `TIENDA_MP_TOKEN` | Access Token de Mercado Pago. `TEST-…` para probar, `APP_USR-…` para vender |
| `TIENDA_AVISO_EMAIL` | (opcional) otro correo para los avisos de venta |

## Tareas comunes
- **Ver pedidos:** Supabase → Table Editor → `tienda_pedidos`. Para marcar uno como enviado, cambia `estado` a `despachado`.
- **Cambiar el stock o el precio:** edítalo en `tienda_variantes`. Si cambias el precio, cámbialo también en `catalogo.json` para que la vitrina muestre lo mismo.
- **Producto nuevo:**
  1. Sube la foto a `img/`.
  2. Agrega el producto a `catalogo.json`.
  3. Inserta las filas en `tienda_productos` y `tienda_variantes`, con los mismos `id`.
- **Sacar un producto:** pon `activo = false` en `tienda_productos`. La tienda lo mostrará como agotado.
