// Configuración pública de la tienda. Aquí NO va ninguna clave secreta:
// el Access Token de Mercado Pago vive solo en los secretos de Supabase.
window.TIENDA_CONFIG = {
  // URL de la función que crea el cobro en Mercado Pago (Supabase Edge Function).
  // Mientras esté vacía, el botón de pago queda en modo "en preparación".
  apiUrl: "",
  // Clave pública (anon) de Supabase, necesaria para llamar a la función.
  anonKey: "",
  whatsapp: "56935733021",
  envio: { chile: 4990, gratisDesde: 80000 }
};
