// Configuración pública de la Esencia. Aquí NO va ninguna clave secreta:
// la llave publicable de Supabase está hecha para el navegador.
window.ESENCIA_CONFIG = {
  supabaseUrl: "https://sraphjbllkxhuuzydfkb.supabase.co",
  llavePublica: "sb_publishable_x6IwGXVffsLQlv4akYmQ6Q_AwbgzZAZ",
  fn: "https://sraphjbllkxhuuzydfkb.supabase.co/functions/v1/comunidad",
  // Clave de sitio de Cloudflare Turnstile (anti-robots). Vacía = sin verificación visible.
  turnstile: "",
  // Valores que se muestran en las reglas; los que valen de verdad están en la base.
  reglas: { diaria: 10, topeMes: 200, cashbackPct: 10, porCada: 1500, esperaDias: 14, costoCanje: 100,
            canjeCadaDias: 30, edadCuentaDias: 15, venceDiaria: 90, venceCashback: 12, envio: 4990 }
};
