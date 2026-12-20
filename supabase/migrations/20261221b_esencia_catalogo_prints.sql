-- Comunidad PEW1 · catálogo inicial de canje: los prints sin marco.
-- Costo = el general de esencia_config (100). Se edita desde la consola.
insert into public.esencia_catalogo (variante_id, titulo, imagen, orden) values
  ('49462258565217', 'Selva',            '/tienda/img/fine-art-print-selva-sin-marco.jpg', 1),
  ('print-jaguar-sm', 'Jaguar',           '/tienda/img/fine-art-print-jaguar-sin-marco.jpg', 2),
  ('print-buho-sm',   'Búho',             '/tienda/img/fine-art-print-buho-sin-marco.jpg', 3),
  ('49462258270305', 'Persistencia',     '/tienda/img/fine-art-print-persistencia-sin-marco.jpg', 4),
  ('49462258368609', 'Sombras y Vuelo',  '/tienda/img/fine-art-print-sombras-y-vuelo-sin-marco.jpg', 5),
  ('49462258434145', 'Sagrado Prohibido','/tienda/img/fine-art-print-sagrado-prohibido-sin-marco.jpg', 6),
  ('49462258008161', 'Rugido',           '/tienda/img/fine-art-print-rugido-sin-marco.jpg', 7),
  ('49462258630753', 'Calma',            '/tienda/img/fine-art-print-calma-sin-marco.jpg', 8),
  ('49462258499681', 'Resguardo',        '/tienda/img/fine-art-print-resguardo-sin-marco.jpg', 9),
  ('print-confianza-sm', 'Confianza',    '/tienda/img/fine-art-print-confianza-sin-marco.jpg', 10),
  ('print-cuervos-sm', 'Cuervos',        '/tienda/img/fine-art-print-cuervos-sin-marco.jpg', 11),
  ('print-grulla-sm', 'Grulla',          '/tienda/img/fine-art-print-grulla-sin-marco.jpg', 12)
on conflict (variante_id) do nothing;
