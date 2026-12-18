-- ===========================================================
-- Tienda PEW1 · registro propio de visitas (proyecto anima-company)
--
-- Qué guarda: una fila por cosa que pasa en sarkpew1.com (ver una página,
-- ver una obra, agregar al carrito, ir a pagar, comprar…), con una sesión
-- anónima al azar que vive lo que dura la pestaña. No guarda la IP ni el
-- navegador completo: la ubicación es la ciudad aproximada que entrega el
-- servicio de ubicación al recibir la primera visita de cada sesión.
--
-- Quién escribe: solo la Edge Function `tienda-visitas` (service_role).
-- Quién lee: la misma función, para el panel «En vivo» de ANIMA STUDIO,
-- después de comprobar que la sesión de STUDIO está en tienda_admins.
-- Por eso RLS va activo y SIN políticas: anon y authenticated no ven nada.
--
-- Es aditiva: no toca ninguna tabla de la tienda ni de ANIMA.
-- ===========================================================

create table if not exists public.tienda_visitas (
  id            bigint generated always as identity primary key,
  creado        timestamptz not null default now(),
  sesion        text not null check (sesion ~ '^[A-Za-z0-9]{12,40}$'),
  evento        text not null check (evento in ('vista','ver_producto','carrito','pago','compra','lead','contacto')),
  ruta          text,
  titulo        text,
  producto      text,
  producto_titulo text,
  valor         numeric(12,0),
  pedido        text,
  canal         text,
  pagado        boolean not null default false,
  referente     text,
  utm_source    text, utm_medium text, utm_campaign text, utm_content text, utm_term text,
  entrada       text,
  dispositivo   text,
  navegador     text,
  so            text,
  idioma        text,
  zona_horaria  text,
  pais          text,
  pais_nombre   text,
  region        text,
  ciudad        text,
  lat           numeric(6,2),
  lon           numeric(6,2)
);
comment on table public.tienda_visitas is 'Tienda PEW1 · visitas anónimas de sarkpew1.com (sin IP). Escribe y lee solo la Edge Function tienda-visitas.';
create index if not exists tienda_visitas_creado_idx on public.tienda_visitas (creado desc);
create index if not exists tienda_visitas_sesion_idx on public.tienda_visitas (sesion, creado);

-- Quién está ahora: una fila por sesión, que se pisa con cada movimiento y
-- con el latido (cada ~45 s mientras la pestaña está a la vista).
create table if not exists public.tienda_visitas_vivo (
  sesion        text primary key check (sesion ~ '^[A-Za-z0-9]{12,40}$'),
  inicio        timestamptz not null default now(),
  ultimo        timestamptz not null default now(),
  ruta          text,
  titulo        text,
  producto      text,
  producto_titulo text,
  estado        text not null default 'navegando' check (estado in ('navegando','carrito','pago','compro')),
  paginas       integer not null default 0
);
comment on table public.tienda_visitas_vivo is 'Tienda PEW1 · última señal de cada sesión, para «En el sitio ahora». Escribe y lee solo tienda-visitas.';
create index if not exists tienda_visitas_vivo_ultimo_idx on public.tienda_visitas_vivo (ultimo desc);

alter table public.tienda_visitas enable row level security;
alter table public.tienda_visitas_vivo enable row level security;
revoke all on public.tienda_visitas, public.tienda_visitas_vivo from anon, authenticated;

-- ---------------------------------------------------------------- escribir
-- Recibe lo que ya limpió la Edge Function: { sesion, eventos:[…], latido:bool }.
create or replace function public.tienda_visitas_registrar(p jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s text := p->>'sesion';
  e jsonb;
  nivel int;
  ult jsonb;
  tit text;   -- título de la obra que mira, aunque la última señal no lo traiga
begin
  if s is null or s !~ '^[A-Za-z0-9]{12,40}$' then return; end if;

  for e in select * from jsonb_array_elements(coalesce(p->'eventos', '[]'::jsonb)) loop
    insert into tienda_visitas (sesion, evento, ruta, titulo, producto, producto_titulo, valor, pedido,
      canal, pagado, referente, utm_source, utm_medium, utm_campaign, utm_content, utm_term, entrada,
      dispositivo, navegador, so, idioma, zona_horaria, pais, pais_nombre, region, ciudad, lat, lon)
    values (s, e->>'evento', e->>'ruta', e->>'titulo', e->>'producto', e->>'producto_titulo',
      nullif(e->>'valor','')::numeric, e->>'pedido',
      e->>'canal', coalesce((e->>'pagado')::boolean, false), e->>'referente',
      e->>'utm_source', e->>'utm_medium', e->>'utm_campaign', e->>'utm_content', e->>'utm_term', e->>'entrada',
      e->>'dispositivo', e->>'navegador', e->>'so', e->>'idioma', e->>'zona_horaria',
      e->>'pais', e->>'pais_nombre', e->>'region', e->>'ciudad',
      nullif(e->>'lat','')::numeric, nullif(e->>'lon','')::numeric);
    tit := case when ult is not null and (e->>'producto') is not distinct from (ult->>'producto')
                then coalesce(e->>'producto_titulo', tit) else e->>'producto_titulo' end;
    ult := e;
  end loop;

  -- El estado solo sube: navegando < carrito < pago < compró.
  nivel := case coalesce(ult->>'evento', '') when 'carrito' then 1 when 'pago' then 2 when 'compra' then 3 else 0 end;
  insert into tienda_visitas_vivo as v (sesion, ruta, titulo, producto, producto_titulo, estado, paginas)
  values (s, coalesce(ult->>'ruta', p->>'ruta'), coalesce(ult->>'titulo', p->>'titulo'),
          ult->>'producto', tit,
          (array['navegando','carrito','pago','compro'])[nivel + 1],
          (select count(*) from jsonb_array_elements(coalesce(p->'eventos','[]'::jsonb)) x where x->>'evento' = 'vista'))
  on conflict (sesion) do update set
    ultimo = now(),
    ruta = coalesce(excluded.ruta, v.ruta),
    titulo = coalesce(excluded.titulo, v.titulo),
    -- Un latido no cambia lo que mira; una página sin obra la borra.
    producto = case when ult is null then v.producto else excluded.producto end,
    producto_titulo = case when ult is null then v.producto_titulo
                           when excluded.producto is not distinct from v.producto then coalesce(excluded.producto_titulo, v.producto_titulo)
                           else excluded.producto_titulo end,
    estado = (array['navegando','carrito','pago','compro'])[greatest(nivel, array_position(array['navegando','carrito','pago','compro'], v.estado) - 1) + 1],
    paginas = v.paginas + excluded.paginas;

  -- Limpieza barata: las señales de más de un día ya no sirven.
  if random() < 0.02 then delete from tienda_visitas_vivo where ultimo < now() - interval '1 day'; end if;
end $$;

-- ---------------------------------------------------------------- leer
-- Todo lo que pinta la pestaña «En vivo», en una sola consulta.
--   p_desde: inicio del periodo (embudo, canales, obras, países…)
--   p_vivo_min: cuántos minutos sin señal cuentan como «se fue»
create or replace function public.tienda_visitas_panel(p_desde timestamptz, p_vivo_min int default 3)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
with
zona as (select 'America/Santiago'::text tz),
hoy0 as (select (date_trunc('day', now() at time zone (select tz from zona)) at time zone (select tz from zona)) t),
ses as (
  -- Una fila por sesión del periodo (o de ayer, para comparar).
  select sesion,
    min(creado) inicio, max(creado) fin,
    (array_agg(canal order by creado) filter (where canal is not null))[1] canal,
    bool_or(pagado) pagado,
    (array_agg(utm_campaign order by creado) filter (where utm_campaign is not null))[1] campana,
    (array_agg(entrada order by creado) filter (where entrada is not null))[1] entrada,
    (array_agg(dispositivo order by creado) filter (where dispositivo is not null))[1] dispositivo,
    (array_agg(pais order by creado) filter (where pais is not null))[1] pais,
    (array_agg(pais_nombre order by creado) filter (where pais is not null))[1] pais_nombre,
    (array_agg(ciudad order by creado) filter (where pais is not null))[1] ciudad,
    (array_agg(region order by creado) filter (where pais is not null))[1] region,
    (array_agg(lat order by creado) filter (where lat is not null))[1] lat,
    (array_agg(lon order by creado) filter (where lat is not null))[1] lon,
    count(*) filter (where evento = 'vista') vistas,
    bool_or(evento = 'ver_producto') vio, bool_or(evento = 'carrito') carro,
    bool_or(evento = 'pago') pago, bool_or(evento = 'compra') compro
  from tienda_visitas
  where creado >= least(p_desde, (select t from hoy0) - interval '1 day')
  group by sesion
),
per as (select * from ses where inicio >= p_desde),
vivos as (
  select v.sesion, v.inicio, v.ultimo, v.ruta, v.titulo, v.producto, v.producto_titulo, v.estado, v.paginas,
    s.canal, s.pagado, s.campana, s.dispositivo, s.pais, s.pais_nombre, s.ciudad, s.region, s.lat, s.lon
  from tienda_visitas_vivo v left join ses s using (sesion)
  where v.ultimo >= now() - make_interval(mins => p_vivo_min)
  order by array_position(array['compro','pago','carrito','navegando'], v.estado), v.ultimo desc
  limit 200
)
select jsonb_build_object(
  'generado', now(),
  'vivos', coalesce((select jsonb_agg(to_jsonb(vivos)) from vivos), '[]'::jsonb),
  'hoy', (select jsonb_build_object('sesiones', count(*), 'vistas', coalesce(sum(vistas),0), 'compras', count(*) filter (where compro),
            'pago', count(*) filter (where pago), 'carro', count(*) filter (where carro))
          from ses where inicio >= (select t from hoy0)),
  -- Ayer hasta la misma hora de hoy, para que la comparación sea justa.
  'ayer', (select jsonb_build_object('sesiones', count(*), 'vistas', coalesce(sum(vistas),0), 'compras', count(*) filter (where compro))
          from ses where inicio >= (select t from hoy0) - interval '1 day' and inicio < now() - interval '1 day'),
  'periodo', (select jsonb_build_object('sesiones', count(*), 'vistas', coalesce(sum(vistas),0),
            'vio', count(*) filter (where vio), 'carro', count(*) filter (where carro),
            'pago', count(*) filter (where pago), 'compro', count(*) filter (where compro),
            'movil', count(*) filter (where dispositivo = 'movil'), 'paginas_media', round(avg(vistas)::numeric, 1)) from per),
  'canales', coalesce((select jsonb_agg(x order by x.sesiones desc) from (
      select coalesce(canal,'directo') canal, count(*) sesiones, count(*) filter (where pagado) pagadas,
             count(*) filter (where carro) carro, count(*) filter (where compro) compras
      from per group by 1) x), '[]'::jsonb),
  'campanas', coalesce((select jsonb_agg(x order by x.sesiones desc) from (
      select campana, max(canal) canal, count(*) sesiones, count(*) filter (where carro) carro, count(*) filter (where compro) compras
      from per where campana is not null group by 1 order by 3 desc limit 15) x), '[]'::jsonb),
  'paises', coalesce((select jsonb_agg(x order by x.sesiones desc) from (
      select pais, max(pais_nombre) nombre, count(*) sesiones, count(*) filter (where compro) compras
      from per where pais is not null group by 1 order by 3 desc limit 20) x), '[]'::jsonb),
  'ciudades', coalesce((select jsonb_agg(x order by x.sesiones desc) from (
      select ciudad, max(region) region, pais, round(avg(lat),2) lat, round(avg(lon),2) lon, count(*) sesiones, count(*) filter (where compro) compras
      from per where ciudad is not null and lat is not null group by ciudad, pais order by 6 desc limit 60) x), '[]'::jsonb),
  'dispositivos', coalesce((select jsonb_agg(x order by x.sesiones desc) from (
      select coalesce(dispositivo,'otro') dispositivo, count(*) sesiones from per group by 1) x), '[]'::jsonb),
  -- El pago y la compra no traen la obra (pasan por el carrito y Mercado Pago):
  -- se cuentan para cada obra que esa misma sesión puso en el carrito.
  'obras', coalesce((select jsonb_agg(x order by x.vistas desc) from (
      select t.producto, max(t.producto_titulo) titulo,
        count(*) filter (where t.evento = 'ver_producto') vistas,
        count(distinct t.sesion) filter (where t.evento = 'ver_producto') personas,
        count(distinct t.sesion) filter (where t.evento = 'carrito') carro,
        count(distinct t.sesion) filter (where t.evento = 'carrito' and s.pago) pago,
        count(distinct t.sesion) filter (where t.evento = 'carrito' and s.compro) compras
      from tienda_visitas t join ses s using (sesion)
      where t.creado >= p_desde and t.producto is not null
      group by t.producto order by 3 desc limit 30) x), '[]'::jsonb),
  'paginas', coalesce((select jsonb_agg(x order by x.vistas desc) from (
      select ruta, max(titulo) titulo, count(*) vistas, count(distinct sesion) personas
      from tienda_visitas where creado >= p_desde and evento = 'vista' and ruta is not null
      group by ruta order by 3 desc limit 15) x), '[]'::jsonb),
  'entradas', coalesce((select jsonb_agg(x order by x.sesiones desc) from (
      select entrada, count(*) sesiones from per where entrada is not null group by 1 order by 2 desc limit 10) x), '[]'::jsonb),
  -- Visitas por hora de las últimas 24 h y por día del periodo (hora de Chile).
  'horas', coalesce((select jsonb_agg(jsonb_build_object('h', h, 'sesiones', n) order by h) from (
      select to_char(date_trunc('hour', inicio at time zone (select tz from zona)), 'YYYY-MM-DD"T"HH24') h, count(*) n
      from ses where inicio >= now() - interval '24 hours' group by 1) x), '[]'::jsonb),
  'dias', coalesce((select jsonb_agg(jsonb_build_object('d', d, 'sesiones', n, 'compras', c) order by d) from (
      select to_char(inicio at time zone (select tz from zona), 'YYYY-MM-DD') d, count(*) n, count(*) filter (where compro) c
      from per group by 1) x), '[]'::jsonb),
  -- Se fueron en el pago o con carrito en las últimas 24 h, sin comprar.
  'abandonos', coalesce((select jsonb_agg(x order by x.fin desc) from (
      select s.sesion, s.fin, s.canal, s.ciudad, s.pais, s.pais_nombre, s.dispositivo, case when s.pago then 'pago' else 'carrito' end etapa,
        (select string_agg(distinct t.producto_titulo, ', ') from tienda_visitas t where t.sesion = s.sesion and t.evento in ('carrito','pago') and t.producto_titulo is not null) obras,
        (select max(t.valor) from tienda_visitas t where t.sesion = s.sesion and t.evento in ('carrito','pago')) valor
      from ses s
      where s.fin >= now() - interval '24 hours' and (s.carro or s.pago) and not s.compro
        and not exists (select 1 from tienda_visitas_vivo v where v.sesion = s.sesion and v.ultimo >= now() - make_interval(mins => p_vivo_min))
      order by s.fin desc limit 20) x), '[]'::jsonb),
  'ultima_visita', (select max(creado) from tienda_visitas)
);
$$;

revoke all on function public.tienda_visitas_registrar(jsonb) from public, anon, authenticated;
revoke all on function public.tienda_visitas_panel(timestamptz, int) from public, anon, authenticated;
grant execute on function public.tienda_visitas_registrar(jsonb) to service_role;
grant execute on function public.tienda_visitas_panel(timestamptz, int) to service_role;
