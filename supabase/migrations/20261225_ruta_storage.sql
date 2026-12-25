-- Ruta del sitio (sarkpew1.com/#ruta) editable desde ANIMA STUDIO.
-- Un bucket público con:
--   ruta.json             lo que muestra el mapa de Ruta (lo escribe la Edge Function ruta-admin)
--   historial/<fecha>.json copia de cada versión publicada
--   fotos/<id>.jpg y fotos/<id>-sm.jpg  fotos de murales subidas desde STUDIO
-- Lectura pública por URL; nadie escribe salvo ruta-admin (llave de servicio
-- o URL firmada de un solo uso). Sin políticas para anon/authenticated.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ruta', 'ruta', true, 5242880, array['image/jpeg', 'application/json'])
on conflict (id) do nothing;
