// Configuración pública de la tienda. Aquí NO va ninguna clave secreta:
// el Access Token de Mercado Pago vive solo en los secretos de Supabase.
window.TIENDA_CONFIG = {
  // Función que da el stock en vivo y crea el cobro en Mercado Pago (Supabase anima-company).
  // Si Mercado Pago aún no está conectado, el checkout deriva el pedido a WhatsApp.
  apiUrl: "https://sraphjbllkxhuuzydfkb.supabase.co/functions/v1/tienda-pagos",
  whatsapp: "56935733021",
  envio: { chile: 4990, gratisDesde: 50000 }
};
