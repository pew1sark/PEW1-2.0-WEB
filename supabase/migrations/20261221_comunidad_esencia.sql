-- ===========================================================
-- Comunidad PEW1 · Esencia  (proyecto anima-company)
--
-- Cuentas de sarkpew1.com que juntan Esencia y la canjean por prints.
--   · Esencia diaria por entrar e interactuar (una vez por día de Chile).
--   · Cashback: % de cada compra pagada, pendiente unos días y luego disponible.
--   · Canje: Esencia por un print, con topes por cuenta, dirección, RUT y mes.
--
-- Reglas que impone la base y no el código:
--   · el saldo es la suma de un libro (esencia_movimientos) que no se borra;
--   · un solo reclamo diario por miembro y día (índice único);
--   · un solo cashback por pedido (índice único);
--   · todas las funciones son SECURITY DEFINER y solo las ejecuta service_role:
--     el navegador habla con la Edge Function `comunidad`, la consola con
--     `esencia-admin`, y ninguna tabla tiene políticas para anon/authenticated
--     salvo leer lo propio.
--
-- El cashback se liga por CORREO VERIFICADO: si el correo del comprador es el de
-- un miembro, el pedido le suma. Así no hay que tocar tienda-pagos (que cobra).
-- ===========================================================

-- ---------------------------------------------------------------- reglas
create table if not exists public.esencia_config (
  id                    boolean primary key default true check (id),
  activo                boolean not null default true,
  diaria_puntos         integer not null default 10  check (diaria_puntos between 0 and 1000),
  diaria_tope_mes       integer not null default 200 check (diaria_tope_mes >= 0),
  diaria_vence_dias     integer not null default 90  check (diaria_vence_dias > 0),
  diaria_min_paginas    integer not null default 2   check (diaria_min_paginas >= 0),
  diaria_min_segundos   integer not null default 30  check (diaria_min_segundos >= 0),
  cashback_pct          numeric(5,2) not null default 10 check (cashback_pct between 0 and 100),
  esencia_valor_clp     integer not null default 150 check (esencia_valor_clp > 0),
  cashback_espera_dias  integer not null default 14  check (cashback_espera_dias >= 0),
  cashback_vence_dias   integer not null default 365 check (cashback_vence_dias > 0),
  cashback_retro_dias   integer not null default 30  check (cashback_retro_dias >= 0),
  canje_costo           integer not null default 100 check (canje_costo > 0),
  canje_cada_dias       integer not null default 30  check (canje_cada_dias >= 0),
  canje_edad_min_dias   integer not null default 15  check (canje_edad_min_dias >= 0),
  canje_cupo_mes        integer not null default 20  check (canje_cupo_mes >= 0),
  registro_por_red_dia  integer not null default 3   check (registro_por_red_dia > 0),
  updated_at            timestamptz not null default now(),
  updated_by            text
);
comment on table public.esencia_config is 'Comunidad PEW1 · reglas y topes de la Esencia (una sola fila). Se editan desde la consola de ANIMA STUDIO.';
insert into public.esencia_config (id) values (true) on conflict (id) do nothing;

-- ---------------------------------------------------------------- miembros
create table if not exists public.comunidad_miembros (
  id               uuid primary key references auth.users(id) on delete cascade,
  email            text not null,
  nombre           text not null default '',
  estado           text not null default 'activo' check (estado in ('activo','suspendido')),
  verificado_at    timestamptz not null,
  acepto_reglas_at timestamptz,
  red_hash         text,
  dispositivo_hash text,
  ultima_visita_at timestamptz,
  notas            text,
  created_at       timestamptz not null default now()
);
create unique index if not exists comunidad_miembros_email on public.comunidad_miembros (lower(email));
create index if not exists comunidad_miembros_red on public.comunidad_miembros (red_hash, created_at);
create index if not exists comunidad_miembros_disp on public.comunidad_miembros (dispositivo_hash);
comment on table public.comunidad_miembros is 'Comunidad PEW1 · personas registradas en sarkpew1.com. red_hash y dispositivo_hash son huellas, nunca la IP.';

-- ---------------------------------------------------------------- el libro
create table if not exists public.esencia_movimientos (
  id               bigint generated always as identity primary key,
  miembro_id       uuid not null references public.comunidad_miembros(id) on delete cascade,
  tipo             text not null check (tipo in ('diaria','cashback','canje','reverso','ajuste','vencimiento')),
  puntos           integer not null check (puntos <> 0),
  estado           text not null default 'disponible' check (estado in ('pendiente','disponible','anulado')),
  dia              date,
  disponible_desde timestamptz not null default now(),
  vence_at         timestamptz,
  pedido_id        uuid,
  canje_id         uuid,
  motivo           text,
  autor            text not null default 'sistema',
  created_at       timestamptz not null default now(),
  anulado_at       timestamptz
);
create unique index if not exists esencia_una_diaria  on public.esencia_movimientos (miembro_id, dia) where tipo = 'diaria';
create unique index if not exists esencia_un_cashback on public.esencia_movimientos (pedido_id) where tipo = 'cashback';
create index if not exists esencia_mov_miembro on public.esencia_movimientos (miembro_id, created_at desc);
create index if not exists esencia_mov_pendiente on public.esencia_movimientos (disponible_desde) where estado = 'pendiente';
comment on table public.esencia_movimientos is 'Comunidad PEW1 · libro de Esencia. Nunca se borra: un error se corrige con otro movimiento (ajuste o reverso).';

-- ---------------------------------------------------------------- interacción del día
create table if not exists public.esencia_actividad (
  miembro_id  uuid not null references public.comunidad_miembros(id) on delete cascade,
  dia         date not null,
  paginas     integer not null default 0,
  obras       integer not null default 0,
  primera_at  timestamptz not null default now(),
  ultima_at   timestamptz not null default now(),
  primary key (miembro_id, dia)
);
comment on table public.esencia_actividad is 'Comunidad PEW1 · páginas y obras vistas por día, contadas por el servidor. Prueba de que hubo interacción real antes del reclamo diario.';

-- ---------------------------------------------------------------- catálogo de canje
create table if not exists public.esencia_catalogo (
  variante_id text primary key,
  titulo      text not null,
  imagen      text,
  costo       integer,           -- null = el costo general de esencia_config
  cupo_mes    integer check (cupo_mes is null or cupo_mes >= 0),
  activo      boolean not null default true,
  orden       integer not null default 0,
  updated_at  timestamptz not null default now()
);
comment on table public.esencia_catalogo is 'Comunidad PEW1 · qué variantes de la tienda se pueden canjear con Esencia.';

-- ---------------------------------------------------------------- canjes
create table if not exists public.esencia_canjes (
  id              uuid primary key default gen_random_uuid(),
  miembro_id      uuid not null references public.comunidad_miembros(id) on delete cascade,
  variante_id     text not null,
  titulo          text not null,
  costo           integer not null check (costo > 0),
  estado          text not null default 'por_aprobar'
                  check (estado in ('pagando_envio','por_aprobar','aprobado','despachado','entregado','rechazado','cancelado')),
  envio           jsonb not null,
  direccion_clave text not null,
  rut_clave       text,
  riesgo          jsonb not null default '[]'::jsonb,
  pedido_numero   text,
  revisado_por    text,
  revisado_at     timestamptz,
  motivo          text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists esencia_canjes_miembro on public.esencia_canjes (miembro_id, created_at desc);
create index if not exists esencia_canjes_dir on public.esencia_canjes (direccion_clave, created_at desc);
create index if not exists esencia_canjes_rut on public.esencia_canjes (rut_clave, created_at desc);
create index if not exists esencia_canjes_estado on public.esencia_canjes (estado, created_at);
comment on table public.esencia_canjes is 'Comunidad PEW1 · canjes de Esencia por obra. «por_aprobar» espera la revisión de SARK en la consola.';

-- ---------------------------------------------------------------- alertas
create table if not exists public.esencia_alertas (
  id          bigint generated always as identity primary key,
  miembro_id  uuid references public.comunidad_miembros(id) on delete cascade,
  tipo        text not null,
  detalle     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  resuelta_at timestamptz,
  resuelta_por text
);
create index if not exists esencia_alertas_abiertas on public.esencia_alertas (created_at desc) where resuelta_at is null;
comment on table public.esencia_alertas is 'Comunidad PEW1 · señales de abuso para revisar en la consola.';

-- ---------------------------------------------------------------- seguridad por filas
alter table public.esencia_config      enable row level security;
alter table public.comunidad_miembros  enable row level security;
alter table public.esencia_movimientos enable row level security;
alter table public.esencia_actividad   enable row level security;
alter table public.esencia_catalogo    enable row level security;
alter table public.esencia_canjes      enable row level security;
alter table public.esencia_alertas     enable row level security;

drop policy if exists "miembro lee su ficha" on public.comunidad_miembros;
create policy "miembro lee su ficha" on public.comunidad_miembros for select to authenticated using (id = auth.uid());
drop policy if exists "miembro lee su esencia" on public.esencia_movimientos;
create policy "miembro lee su esencia" on public.esencia_movimientos for select to authenticated using (miembro_id = auth.uid());
drop policy if exists "miembro lee sus canjes" on public.esencia_canjes;
create policy "miembro lee sus canjes" on public.esencia_canjes for select to authenticated using (miembro_id = auth.uid());
-- esencia_config, esencia_actividad, esencia_catalogo y esencia_alertas: sin políticas, solo service_role.

-- ---------------------------------------------------------------- utilidades
create or replace function public.esencia_hoy() returns date
language sql stable set search_path = public as
$$ select (now() at time zone 'America/Santiago')::date $$;

create or replace function public.esencia_cfg() returns public.esencia_config
language sql stable security definer set search_path = public as
$$ select * from public.esencia_config where id $$;

-- Saldo: disponible (vigente) y pendiente. Lo vencido ya restó con su movimiento «vencimiento».
create or replace function public.esencia_saldo(p_miembro uuid)
returns table (disponible integer, pendiente integer)
language sql stable security definer set search_path = public as $$
  select coalesce(sum(puntos) filter (where estado = 'disponible'), 0)::int,
         coalesce(sum(puntos) filter (where estado = 'pendiente'), 0)::int
  from public.esencia_movimientos where miembro_id = p_miembro;
$$;

-- Normaliza una dirección o un RUT para comparar entre cuentas.
create or replace function public.esencia_clave(p text) returns text
language sql immutable set search_path = public as $$
  select nullif(regexp_replace(lower(translate(coalesce(p,''),'áéíóúüñÁÉÍÓÚÜÑ','aeiouunaeiouun')), '[^a-z0-9]', '', 'g'), '')
$$;

-- Cashback de un pedido, en Esencia (entero hacia abajo).
create or replace function public.esencia_cashback_de(p_subtotal integer, p_descuento integer)
returns integer language sql stable security definer set search_path = public as $$
  select floor(greatest(coalesce(p_subtotal,0) - coalesce(p_descuento,0), 0) * c.cashback_pct / 100.0 / c.esencia_valor_clp)::int
  from public.esencia_config c where c.id
$$;

-- ---------------------------------------------------------------- cashback ligado a los pedidos
-- Pagado/despachado/entregado: anota el cashback pendiente (una sola vez por pedido).
-- Cancelado o rechazado después de pagar: anula el cashback; si ya se gastó, queda
-- el saldo negativo y se levanta una alerta.
create or replace function public.esencia_por_pedido() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c public.esencia_config := public.esencia_cfg();
  m uuid; pts int; mov record;
begin
  if not c.activo then return new; end if;
  if new.estado in ('pagado','despachado','entregado') then
    select id into m from public.comunidad_miembros
     where lower(email) = lower(new.comprador->>'email') and estado = 'activo';
    if m is null then return new; end if;
    pts := public.esencia_cashback_de(new.subtotal, new.descuento);
    if pts > 0 then
      insert into public.esencia_movimientos (miembro_id, tipo, puntos, estado, disponible_desde, vence_at, pedido_id, motivo)
      values (m, 'cashback', pts, 'pendiente',
              coalesce(new.pagado_at, now()) + make_interval(days => c.cashback_espera_dias),
              coalesce(new.pagado_at, now()) + make_interval(days => c.cashback_espera_dias + c.cashback_vence_dias),
              new.id, 'Compra ' || new.numero)
      on conflict do nothing;
    end if;
  elsif new.estado in ('cancelado','rechazado') and (tg_op = 'INSERT' or old.estado is distinct from new.estado) then
    for mov in select * from public.esencia_movimientos
                where pedido_id = new.id and tipo = 'cashback' and estado <> 'anulado' for update loop
      if mov.estado = 'pendiente' then
        update public.esencia_movimientos set estado = 'anulado', anulado_at = now(),
               motivo = coalesce(motivo,'') || ' · anulado: pedido ' || new.estado where id = mov.id;
      else
        insert into public.esencia_movimientos (miembro_id, tipo, puntos, pedido_id, motivo)
        values (mov.miembro_id, 'reverso', -mov.puntos, null, 'Pedido ' || new.numero || ' ' || new.estado || ': se descuenta su cashback');
        update public.esencia_movimientos set anulado_at = now() where id = mov.id;
        if (select disponible from public.esencia_saldo(mov.miembro_id)) < 0 then
          insert into public.esencia_alertas (miembro_id, tipo, detalle)
          values (mov.miembro_id, 'saldo_negativo', jsonb_build_object('pedido', new.numero));
        end if;
      end if;
    end loop;
  end if;
  return new;
end $$;

drop trigger if exists esencia_por_pedido on public.tienda_pedidos;
create trigger esencia_por_pedido after insert or update of estado on public.tienda_pedidos
  for each row execute function public.esencia_por_pedido();

-- ---------------------------------------------------------------- registro
create or replace function public.esencia_registrar(p_uid uuid, p_email text, p_verificado timestamptz,
                                                    p_nombre text, p_red text, p_disp text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c public.esencia_config := public.esencia_cfg();
  existe public.comunidad_miembros; n int; dominio text; p record; pts int;
  desechables text[] := array['mailinator.com','yopmail.com','guerrillamail.com','guerrillamail.info','sharklasers.com',
    '10minutemail.com','tempmail.com','temp-mail.org','trashmail.com','getnada.com','dispostable.com','maildrop.cc',
    'emailondeck.com','moakt.com','throwawaymail.com','mintemail.com','fakeinbox.com','tempmailo.com','mohmal.com'];
begin
  select * into existe from public.comunidad_miembros where id = p_uid;
  if found then
    update public.comunidad_miembros set ultima_visita_at = now(),
           dispositivo_hash = coalesce(dispositivo_hash, nullif(p_disp,'')) where id = p_uid;
    return jsonb_build_object('ok', true, 'nuevo', false);
  end if;
  if p_verificado is null then raise exception 'CORREO_SIN_VERIFICAR'; end if;
  dominio := lower(split_part(coalesce(p_email,''), '@', 2));
  if dominio = '' or dominio = any (desechables) then raise exception 'CORREO_NO_PERMITIDO'; end if;
  if coalesce(p_red,'') <> '' then
    select count(*) into n from public.comunidad_miembros
     where red_hash = p_red and created_at > now() - interval '24 hours';
    if n >= c.registro_por_red_dia then
      insert into public.esencia_alertas (tipo, detalle) values ('registro_limite_red', jsonb_build_object('email_dominio', dominio));
      raise exception 'REGISTRO_LIMITE';
    end if;
  end if;
  insert into public.comunidad_miembros (id, email, nombre, verificado_at, red_hash, dispositivo_hash, ultima_visita_at)
  values (p_uid, lower(p_email), left(coalesce(trim(p_nombre),''), 60), p_verificado, nullif(p_red,''), nullif(p_disp,''), now());
  if coalesce(p_disp,'') <> '' then
    select count(*) into n from public.comunidad_miembros where dispositivo_hash = p_disp;
    if n >= 3 then
      insert into public.esencia_alertas (miembro_id, tipo, detalle)
      values (p_uid, 'mismo_dispositivo', jsonb_build_object('cuentas', n));
    end if;
  end if;
  -- Compras recientes con el mismo correo (antes de tener cuenta) suman su cashback.
  if c.cashback_retro_dias > 0 then
    for p in select * from public.tienda_pedidos
              where lower(comprador->>'email') = lower(p_email)
                and estado in ('pagado','despachado','entregado')
                and coalesce(pagado_at, created_at) > now() - make_interval(days => c.cashback_retro_dias) loop
      pts := public.esencia_cashback_de(p.subtotal, p.descuento);
      if pts > 0 then
        insert into public.esencia_movimientos (miembro_id, tipo, puntos, estado, disponible_desde, vence_at, pedido_id, motivo)
        values (p_uid, 'cashback', pts, 'pendiente',
                coalesce(p.pagado_at, p.created_at) + make_interval(days => c.cashback_espera_dias),
                coalesce(p.pagado_at, p.created_at) + make_interval(days => c.cashback_espera_dias + c.cashback_vence_dias),
                p.id, 'Compra ' || p.numero)
        on conflict do nothing;
      end if;
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'nuevo', true);
end $$;

create or replace function public.esencia_aceptar_reglas(p_uid uuid, p_nombre text)
returns void language sql security definer set search_path = public as $$
  update public.comunidad_miembros
     set acepto_reglas_at = coalesce(acepto_reglas_at, now()),
         nombre = case when coalesce(trim(p_nombre),'') = '' then nombre else left(trim(p_nombre), 60) end
   where id = p_uid;
$$;

-- ---------------------------------------------------------------- interacción y reclamo diario
create or replace function public.esencia_actividad_marcar(p_uid uuid, p_tipo text)
returns void language plpgsql security definer set search_path = public as $$
declare a public.esencia_actividad;
begin
  if p_tipo not in ('pagina','obra') then return; end if;
  if not exists (select 1 from public.comunidad_miembros where id = p_uid) then return; end if;
  insert into public.esencia_actividad as x (miembro_id, dia, paginas, obras)
  values (p_uid, public.esencia_hoy(), 1, case when p_tipo = 'obra' then 1 else 0 end)
  on conflict (miembro_id, dia) do update
     set paginas = x.paginas + case when x.ultima_at < now() - interval '3 seconds' then 1 else 0 end,
         obras   = x.obras + case when p_tipo = 'obra' and x.ultima_at < now() - interval '3 seconds' then 1 else 0 end,
         ultima_at = now();
  update public.comunidad_miembros set ultima_visita_at = now() where id = p_uid;
end $$;

create or replace function public.esencia_reclamar(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c public.esencia_config := public.esencia_cfg();
  m public.comunidad_miembros; a public.esencia_actividad; mes int; pts int; hoy date := public.esencia_hoy();
begin
  if not c.activo then raise exception 'ESENCIA_PAUSADA'; end if;
  select * into m from public.comunidad_miembros where id = p_uid for update;
  if not found then raise exception 'NO_ES_MIEMBRO'; end if;
  if m.estado <> 'activo' then raise exception 'CUENTA_SUSPENDIDA'; end if;
  if m.acepto_reglas_at is null then raise exception 'FALTAN_REGLAS'; end if;
  if exists (select 1 from public.esencia_movimientos where miembro_id = p_uid and tipo = 'diaria' and dia = hoy) then
    raise exception 'YA_RECLAMADA';
  end if;
  select * into a from public.esencia_actividad where miembro_id = p_uid and dia = hoy;
  if not found or (a.paginas < c.diaria_min_paginas and a.obras < 1)
     or now() - a.primera_at < make_interval(secs => c.diaria_min_segundos) then
    raise exception 'FALTA_INTERACCION';
  end if;
  select coalesce(sum(puntos),0) into mes from public.esencia_movimientos
   where miembro_id = p_uid and tipo = 'diaria' and date_trunc('month', dia) = date_trunc('month', hoy);
  pts := least(c.diaria_puntos, greatest(c.diaria_tope_mes - mes, 0));
  if pts <= 0 then raise exception 'TOPE_MES'; end if;
  insert into public.esencia_movimientos (miembro_id, tipo, puntos, dia, vence_at, motivo)
  values (p_uid, 'diaria', pts, hoy, now() + make_interval(days => c.diaria_vence_dias), 'Esencia del día');
  return jsonb_build_object('ok', true, 'puntos', pts);
end $$;

-- ---------------------------------------------------------------- lo que ve el miembro
create or replace function public.esencia_mi_resumen(p_uid uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.esencia_config := public.esencia_cfg();
  m public.comunidad_miembros; s record; a public.esencia_actividad; hoy date := public.esencia_hoy();
  mes int; ultimo timestamptz; ya boolean;
begin
  select * into m from public.comunidad_miembros where id = p_uid;
  if not found then return jsonb_build_object('ok', true, 'miembro', false); end if;
  select * into s from public.esencia_saldo(p_uid);
  select * into a from public.esencia_actividad where miembro_id = p_uid and dia = hoy;
  select coalesce(sum(puntos),0) into mes from public.esencia_movimientos
   where miembro_id = p_uid and tipo = 'diaria' and date_trunc('month', dia) = date_trunc('month', hoy);
  ya := exists (select 1 from public.esencia_movimientos where miembro_id = p_uid and tipo = 'diaria' and dia = hoy);
  select max(created_at) into ultimo from public.esencia_canjes
   where miembro_id = p_uid and estado not in ('rechazado','cancelado');
  return jsonb_build_object(
    'ok', true, 'miembro', true,
    'perfil', jsonb_build_object('nombre', m.nombre, 'email', m.email, 'estado', m.estado,
                                 'desde', m.created_at, 'reglas', m.acepto_reglas_at is not null),
    'saldo', s.disponible, 'pendiente', s.pendiente, 'costo_canje', c.canje_costo,
    'diaria', jsonb_build_object('puntos', c.diaria_puntos, 'reclamada_hoy', ya,
              'lista', not ya and a.miembro_id is not null
                       and (a.paginas >= c.diaria_min_paginas or a.obras >= 1)
                       and now() - a.primera_at >= make_interval(secs => c.diaria_min_segundos),
              'mes', mes, 'tope_mes', c.diaria_tope_mes),
    'canje', jsonb_build_object(
              'proximo_desde', case when ultimo is null then null else ultimo + make_interval(days => c.canje_cada_dias) end,
              'cuenta_lista_desde', m.verificado_at + make_interval(days => c.canje_edad_min_dias)),
    'movimientos', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select tipo, puntos, estado, motivo, disponible_desde, vence_at, created_at
        from public.esencia_movimientos where miembro_id = p_uid order by created_at desc limit 30) x), '[]'::jsonb),
    'canjes', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select id, titulo, costo, estado, created_at from public.esencia_canjes
        where miembro_id = p_uid order by created_at desc limit 10) x), '[]'::jsonb));
end $$;

create or replace function public.esencia_catalogo_publico()
returns jsonb language sql stable security definer set search_path = public as $$
  with c as (select * from public.esencia_config where id),
  usados as (select count(*)::int n from public.esencia_canjes
             where estado not in ('rechazado','cancelado')
               and created_at >= date_trunc('month', now() at time zone 'America/Santiago') at time zone 'America/Santiago')
  select jsonb_build_object('ok', true,
    'cupo_mes', (select canje_cupo_mes from c), 'usados_mes', (select n from usados),
    'items', coalesce(jsonb_agg(jsonb_build_object(
       'variante_id', k.variante_id, 'titulo', k.titulo, 'imagen', k.imagen,
       'costo', coalesce(k.costo, (select canje_costo from c)),
       'agotado', v.id is null or (v.stock is not null and v.stock <= 0)
                  or (k.cupo_mes is not null and (select count(*) from public.esencia_canjes e
                        where e.variante_id = k.variante_id and e.estado not in ('rechazado','cancelado')
                          and e.created_at >= date_trunc('month', now() at time zone 'America/Santiago') at time zone 'America/Santiago') >= k.cupo_mes))
       order by k.orden, k.titulo), '[]'::jsonb))
  from public.esencia_catalogo k left join public.tienda_variantes v on v.id = k.variante_id
  where k.activo;
$$;

-- ---------------------------------------------------------------- canje
create or replace function public.esencia_canjear(p_uid uuid, p_variante text, p_envio jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c public.esencia_config := public.esencia_cfg();
  m public.comunidad_miembros; k public.esencia_catalogo; v record; s record;
  costo int; dir text; rut text; riesgo jsonb := '[]'::jsonb; usados int; nuevo uuid; n int;
  inicio_mes timestamptz := date_trunc('month', now() at time zone 'America/Santiago') at time zone 'America/Santiago';
begin
  if not c.activo then raise exception 'ESENCIA_PAUSADA'; end if;
  select * into m from public.comunidad_miembros where id = p_uid for update;      -- un canje a la vez por persona
  if not found then raise exception 'NO_ES_MIEMBRO'; end if;
  if m.estado <> 'activo' then raise exception 'CUENTA_SUSPENDIDA'; end if;
  if m.acepto_reglas_at is null then raise exception 'FALTAN_REGLAS'; end if;
  if now() < m.verificado_at + make_interval(days => c.canje_edad_min_dias) then raise exception 'CUENTA_MUY_NUEVA'; end if;
  select * into k from public.esencia_catalogo where variante_id = p_variante and activo;
  if not found then raise exception 'NO_CANJEABLE'; end if;
  select id, stock into v from public.tienda_variantes where id = p_variante;
  if not found or (v.stock is not null and v.stock <= 0) then raise exception 'SIN_STOCK'; end if;
  costo := coalesce(k.costo, c.canje_costo);
  select * into s from public.esencia_saldo(p_uid);
  if s.disponible < costo then raise exception 'SALDO_INSUFICIENTE'; end if;

  -- Datos de envío mínimos.
  if length(coalesce(trim(p_envio->>'nombre'),'')) < 3 or length(coalesce(trim(p_envio->>'direccion'),'')) < 5
     or length(coalesce(trim(p_envio->>'comuna'),'')) < 2
     or length(regexp_replace(coalesce(p_envio->>'telefono',''), '\D', '', 'g')) < 8 then
    raise exception 'DATOS_INVALIDOS';
  end if;
  dir := public.esencia_clave(concat(p_envio->>'direccion', ' ', p_envio->>'comuna'));
  rut := public.esencia_clave(p_envio->>'rut');

  -- Topes: por cuenta, por dirección, por RUT y cupo del mes.
  if exists (select 1 from public.esencia_canjes where miembro_id = p_uid and estado not in ('rechazado','cancelado')
             and created_at > now() - make_interval(days => c.canje_cada_dias)) then raise exception 'CANJE_RECIENTE'; end if;
  if exists (select 1 from public.esencia_canjes where direccion_clave = dir and estado not in ('rechazado','cancelado')
             and created_at > now() - make_interval(days => c.canje_cada_dias)) then raise exception 'DIRECCION_RECIENTE'; end if;
  if rut is not null and exists (select 1 from public.esencia_canjes where rut_clave = rut and estado not in ('rechazado','cancelado')
             and created_at > now() - make_interval(days => c.canje_cada_dias)) then raise exception 'RUT_RECIENTE'; end if;
  perform pg_advisory_xact_lock(hashtext('esencia_cupo_mes'));                     -- el cupo se cuenta de a uno
  select count(*) into usados from public.esencia_canjes where estado not in ('rechazado','cancelado') and created_at >= inicio_mes;
  if usados >= c.canje_cupo_mes then raise exception 'CUPO_MES'; end if;
  if k.cupo_mes is not null and (select count(*) from public.esencia_canjes where variante_id = p_variante
       and estado not in ('rechazado','cancelado') and created_at >= inicio_mes) >= k.cupo_mes then raise exception 'CUPO_OBRA'; end if;

  -- Señales para la revisión (no bloquean, se ven en rojo en la consola).
  select count(distinct miembro_id) into n from public.esencia_canjes where direccion_clave = dir and miembro_id <> p_uid;
  if n > 0 then riesgo := riesgo || jsonb_build_array(jsonb_build_object('tipo','direccion_en_otras_cuentas','cuentas',n)); end if;
  if rut is not null then
    select count(distinct miembro_id) into n from public.esencia_canjes where rut_clave = rut and miembro_id <> p_uid;
    if n > 0 then riesgo := riesgo || jsonb_build_array(jsonb_build_object('tipo','rut_en_otras_cuentas','cuentas',n)); end if;
  end if;
  if m.red_hash is not null then
    select count(*) into n from public.comunidad_miembros where red_hash = m.red_hash and id <> p_uid;
    if n > 0 then riesgo := riesgo || jsonb_build_array(jsonb_build_object('tipo','misma_red','cuentas',n)); end if;
  end if;
  if m.dispositivo_hash is not null then
    select count(*) into n from public.comunidad_miembros where dispositivo_hash = m.dispositivo_hash and id <> p_uid;
    if n > 0 then riesgo := riesgo || jsonb_build_array(jsonb_build_object('tipo','mismo_dispositivo','cuentas',n)); end if;
  end if;
  if not exists (select 1 from public.esencia_actividad where miembro_id = p_uid and obras > 0) then
    riesgo := riesgo || jsonb_build_array(jsonb_build_object('tipo','nunca_vio_una_obra'));
  end if;

  insert into public.esencia_canjes (miembro_id, variante_id, titulo, costo, envio, direccion_clave, rut_clave, riesgo)
  values (p_uid, p_variante, k.titulo, costo,
          jsonb_build_object('nombre', left(trim(p_envio->>'nombre'),120), 'rut', left(coalesce(p_envio->>'rut',''),20),
                             'telefono', left(coalesce(p_envio->>'telefono',''),32), 'direccion', left(trim(p_envio->>'direccion'),160),
                             'comuna', left(trim(p_envio->>'comuna'),100), 'region', left(coalesce(p_envio->>'region',''),100),
                             'notas', left(coalesce(p_envio->>'notas',''),300)),
          dir, rut, riesgo)
  returning id into nuevo;
  insert into public.esencia_movimientos (miembro_id, tipo, puntos, canje_id, motivo)
  values (p_uid, 'canje', -costo, nuevo, 'Canje: ' || k.titulo);
  return jsonb_build_object('ok', true, 'canje', nuevo, 'estado', 'por_aprobar');
end $$;

-- ---------------------------------------------------------------- tarea diaria
create or replace function public.esencia_tarea_diaria()
returns jsonb language plpgsql security definer set search_path = public as $$
declare liberados int := 0; vencidos int := 0; r record; vencer int;
begin
  -- 1. Cashback que cumplió su espera y cuyo pedido sigue vigente.
  with ok as (
    update public.esencia_movimientos mv set estado = 'disponible'
      from public.tienda_pedidos p
     where mv.estado = 'pendiente' and mv.tipo = 'cashback' and mv.pedido_id = p.id
       and mv.disponible_desde <= now() and p.estado in ('pagado','despachado','entregado')
    returning mv.id)
  select count(*) into liberados from ok;
  -- 2. Vencimiento (lo más antiguo se gasta primero).
  for r in
    select miembro_id,
           coalesce(sum(puntos) filter (where puntos > 0 and estado = 'disponible' and vence_at <= now()), 0) vencible,
           coalesce(-sum(puntos) filter (where puntos < 0 and tipo <> 'vencimiento' and estado = 'disponible'), 0) gastado,
           coalesce(-sum(puntos) filter (where tipo = 'vencimiento'), 0) ya_vencido
      from public.esencia_movimientos group by miembro_id
  loop
    vencer := greatest(r.vencible - r.gastado, 0) - r.ya_vencido;
    if vencer > 0 then
      insert into public.esencia_movimientos (miembro_id, tipo, puntos, motivo)
      values (r.miembro_id, 'vencimiento', -vencer, 'Esencia vencida');
      vencidos := vencidos + vencer;
    end if;
  end loop;
  -- 3. Reclamos diarios siempre a la misma hora exacta (posible bot): alerta una vez.
  insert into public.esencia_alertas (miembro_id, tipo, detalle)
  select miembro_id, 'reclamo_robotico', jsonb_build_object('dias', count(*))
    from public.esencia_movimientos
   where tipo = 'diaria' and created_at > now() - interval '7 days'
   group by miembro_id
  having count(*) >= 5 and max(extract(epoch from created_at::time)) - min(extract(epoch from created_at::time)) < 60
     and not exists (select 1 from public.esencia_alertas a where a.miembro_id = esencia_movimientos.miembro_id
                     and a.tipo = 'reclamo_robotico' and a.created_at > now() - interval '7 days');
  return jsonb_build_object('liberados', liberados, 'vencidos', vencidos);
end $$;

-- ---------------------------------------------------------------- consola (ANIMA STUDIO)
create or replace function public.esencia_admin_resumen()
returns jsonb language sql stable security definer set search_path = public as $$
  with hoy as (select public.esencia_hoy() d),
       ini as (select date_trunc('month', now() at time zone 'America/Santiago') at time zone 'America/Santiago' t)
  select jsonb_build_object('ok', true,
    'config', (select to_jsonb(c) - 'id' from public.esencia_config c where c.id),
    'miembros', (select count(*) from public.comunidad_miembros),
    'miembros_nuevos_7d', (select count(*) from public.comunidad_miembros where created_at > now() - interval '7 days'),
    'activos_hoy', (select count(*) from public.esencia_actividad where dia = (select d from hoy)),
    'entregada_hoy', (select coalesce(sum(puntos),0) from public.esencia_movimientos
                      where puntos > 0 and tipo in ('diaria','cashback','ajuste') and estado <> 'anulado'
                        and (created_at at time zone 'America/Santiago')::date = (select d from hoy)),
    'entregada_mes', (select coalesce(sum(puntos),0) from public.esencia_movimientos
                      where puntos > 0 and tipo in ('diaria','cashback','ajuste') and estado <> 'anulado' and created_at >= (select t from ini)),
    'en_circulacion', (select coalesce(sum(puntos),0) from public.esencia_movimientos where estado = 'disponible'),
    'pendiente', (select coalesce(sum(puntos),0) from public.esencia_movimientos where estado = 'pendiente'),
    'canjeada_mes', (select coalesce(-sum(puntos),0) from public.esencia_movimientos where tipo = 'canje' and created_at >= (select t from ini)),
    'vencida_mes', (select coalesce(-sum(puntos),0) from public.esencia_movimientos where tipo = 'vencimiento' and created_at >= (select t from ini)),
    'canjes_por_aprobar', (select count(*) from public.esencia_canjes where estado = 'por_aprobar'),
    'canjes_mes', (select count(*) from public.esencia_canjes where estado not in ('rechazado','cancelado') and created_at >= (select t from ini)),
    'alertas_abiertas', (select count(*) from public.esencia_alertas where resuelta_at is null),
    'por_dia', coalesce((select jsonb_agg(x order by x.dia) from (
        select (created_at at time zone 'America/Santiago')::date dia,
               sum(puntos) filter (where tipo = 'diaria') diaria,
               sum(puntos) filter (where tipo = 'cashback') cashback,
               -sum(puntos) filter (where tipo = 'canje') canje
          from public.esencia_movimientos where created_at > now() - interval '30 days' and estado <> 'anulado'
         group by 1) x), '[]'::jsonb));
$$;

create or replace function public.esencia_admin_miembros(p_buscar text, p_filtro text, p_pagina int, p_limite int)
returns jsonb language sql stable security definer set search_path = public as $$
  with base as (
    select m.*, s.disponible, s.pendiente,
           (select count(*) from public.esencia_alertas a where a.miembro_id = m.id and a.resuelta_at is null) alertas,
           (select count(*) from public.tienda_pedidos p where lower(p.comprador->>'email') = lower(m.email)
              and p.estado in ('pagado','despachado','entregado')) compras
      from public.comunidad_miembros m cross join lateral public.esencia_saldo(m.id) s
     where (coalesce(p_buscar,'') = '' or m.email ilike '%' || p_buscar || '%' or m.nombre ilike '%' || p_buscar || '%')
  ), f as (
    select * from base where case coalesce(p_filtro,'todos')
      when 'nuevos' then created_at > now() - interval '7 days'
      when 'suspendidos' then estado = 'suspendido'
      when 'alertas' then alertas > 0
      else true end)
  select jsonb_build_object('ok', true, 'total', (select count(*) from f),
    'miembros', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'email', email, 'nombre', nombre, 'estado', estado,
        'desde', created_at, 'ultima_visita', ultima_visita_at, 'saldo', disponible, 'pendiente', pendiente,
        'alertas', alertas, 'compras', compras) order by created_at desc)
      from (select * from f order by created_at desc
            limit greatest(1, least(coalesce(p_limite,25), 100)) offset greatest(coalesce(p_pagina,1)-1,0) * greatest(1, least(coalesce(p_limite,25),100))) x), '[]'::jsonb));
$$;

create or replace function public.esencia_admin_miembro(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('ok', true,
    'miembro', (select to_jsonb(m) - 'red_hash' - 'dispositivo_hash' from public.comunidad_miembros m where m.id = p_id),
    'saldo', (select to_jsonb(s) from public.esencia_saldo(p_id) s),
    'misma_red', (select count(*) from public.comunidad_miembros a, public.comunidad_miembros b
                  where a.id = p_id and b.red_hash = a.red_hash and b.id <> a.id),
    'mismo_dispositivo', (select count(*) from public.comunidad_miembros a, public.comunidad_miembros b
                  where a.id = p_id and b.dispositivo_hash = a.dispositivo_hash and b.id <> a.id),
    'movimientos', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from
        (select id, tipo, puntos, estado, motivo, autor, disponible_desde, vence_at, created_at
           from public.esencia_movimientos where miembro_id = p_id order by created_at desc limit 200) x), '[]'::jsonb),
    'canjes', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from public.esencia_canjes c where c.miembro_id = p_id), '[]'::jsonb),
    'alertas', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc) from public.esencia_alertas a where a.miembro_id = p_id), '[]'::jsonb),
    'pedidos', coalesce((select jsonb_agg(jsonb_build_object('numero', p.numero, 'estado', p.estado, 'total', p.total, 'pagado_at', p.pagado_at)
        order by p.created_at desc) from public.tienda_pedidos p, public.comunidad_miembros m
        where m.id = p_id and lower(p.comprador->>'email') = lower(m.email)), '[]'::jsonb));
$$;

create or replace function public.esencia_admin_ajustar(p_id uuid, p_puntos int, p_motivo text, p_autor text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if p_puntos is null or p_puntos = 0 or abs(p_puntos) > 10000 then raise exception 'PUNTOS_INVALIDOS'; end if;
  if length(coalesce(trim(p_motivo),'')) < 3 then raise exception 'FALTA_MOTIVO'; end if;
  if not exists (select 1 from public.comunidad_miembros where id = p_id) then raise exception 'NO_ES_MIEMBRO'; end if;
  insert into public.esencia_movimientos (miembro_id, tipo, puntos, motivo, autor, vence_at)
  values (p_id, 'ajuste', p_puntos, left(trim(p_motivo), 300), left(coalesce(p_autor,'consola'), 80),
          case when p_puntos > 0 then now() + make_interval(days => (select diaria_vence_dias from public.esencia_config where id)) end);
  return jsonb_build_object('ok', true, 'saldo', (select to_jsonb(s) from public.esencia_saldo(p_id) s));
end $$;

create or replace function public.esencia_admin_estado_miembro(p_id uuid, p_estado text, p_autor text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if p_estado not in ('activo','suspendido') then raise exception 'ESTADO_INVALIDO'; end if;
  update public.comunidad_miembros
     set estado = p_estado,
         notas = concat_ws(E'\n', notas, to_char(now() at time zone 'America/Santiago','DD-MM-YYYY HH24:MI') || ' · ' || left(coalesce(p_autor,'consola'),80) || ' · ' || p_estado)
   where id = p_id;
  if not found then raise exception 'NO_ES_MIEMBRO'; end if;
  return jsonb_build_object('ok', true, 'estado', p_estado);
end $$;

-- Pasos que la consola puede dar con un canje. Rechazar o cancelar devuelve la Esencia.
create or replace function public.esencia_admin_canje(p_id uuid, p_estado text, p_motivo text, p_autor text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.esencia_canjes; pasos jsonb := '{
  "pagando_envio":["por_aprobar","cancelado"],
  "por_aprobar":["aprobado","rechazado"],
  "aprobado":["despachado","cancelado"],
  "despachado":["entregado","aprobado"],
  "entregado":["despachado"]}';
begin
  select * into k from public.esencia_canjes where id = p_id for update;
  if not found then raise exception 'NO_EXISTE'; end if;
  if not (coalesce(pasos->k.estado, '[]'::jsonb) ? p_estado) then raise exception 'PASO_INVALIDO'; end if;
  if p_estado in ('rechazado','cancelado') and length(coalesce(trim(p_motivo),'')) < 3 then raise exception 'FALTA_MOTIVO'; end if;
  update public.esencia_canjes set estado = p_estado, updated_at = now(),
         revisado_por = case when k.estado = 'por_aprobar' then left(coalesce(p_autor,'consola'),80) else revisado_por end,
         revisado_at  = case when k.estado = 'por_aprobar' then now() else revisado_at end,
         motivo = coalesce(nullif(left(trim(coalesce(p_motivo,'')),300),''), motivo)
   where id = p_id;
  if p_estado in ('rechazado','cancelado') then
    insert into public.esencia_movimientos (miembro_id, tipo, puntos, canje_id, motivo, autor)
    values (k.miembro_id, 'reverso', k.costo, k.id, 'Canje ' || p_estado || ': vuelve la Esencia', left(coalesce(p_autor,'consola'),80));
  end if;
  return jsonb_build_object('ok', true, 'estado', p_estado);
end $$;

create or replace function public.esencia_admin_canjes(p_estado text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('ok', true, 'canjes', coalesce(jsonb_agg(x order by x.created_at), '[]'::jsonb))
  from (select k.id, k.titulo, k.variante_id, k.costo, k.estado, k.envio, k.riesgo, k.motivo, k.revisado_por, k.created_at,
               m.email, m.nombre, m.created_at miembro_desde,
               (select count(*) from public.esencia_canjes o where o.miembro_id = k.miembro_id) canjes_cuenta
          from public.esencia_canjes k join public.comunidad_miembros m on m.id = k.miembro_id
         where coalesce(p_estado,'') = '' or k.estado = p_estado
         order by k.created_at limit 300) x;
$$;

create or replace function public.esencia_admin_config(p_cambios jsonb, p_autor text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k text; permitidos text[] := array['activo','diaria_puntos','diaria_tope_mes','diaria_vence_dias','diaria_min_paginas',
  'diaria_min_segundos','cashback_pct','esencia_valor_clp','cashback_espera_dias','cashback_vence_dias','cashback_retro_dias',
  'canje_costo','canje_cada_dias','canje_edad_min_dias','canje_cupo_mes','registro_por_red_dia'];
  fila public.esencia_config;
begin
  for k in select jsonb_object_keys(coalesce(p_cambios,'{}'::jsonb)) loop
    if not (k = any (permitidos)) then raise exception 'CAMPO_INVALIDO:%', k; end if;
  end loop;
  select * into fila from jsonb_populate_record((select c from public.esencia_config c where c.id), p_cambios);
  update public.esencia_config set
    activo = fila.activo, diaria_puntos = fila.diaria_puntos, diaria_tope_mes = fila.diaria_tope_mes,
    diaria_vence_dias = fila.diaria_vence_dias, diaria_min_paginas = fila.diaria_min_paginas,
    diaria_min_segundos = fila.diaria_min_segundos, cashback_pct = fila.cashback_pct,
    esencia_valor_clp = fila.esencia_valor_clp, cashback_espera_dias = fila.cashback_espera_dias,
    cashback_vence_dias = fila.cashback_vence_dias, cashback_retro_dias = fila.cashback_retro_dias,
    canje_costo = fila.canje_costo, canje_cada_dias = fila.canje_cada_dias, canje_edad_min_dias = fila.canje_edad_min_dias,
    canje_cupo_mes = fila.canje_cupo_mes, registro_por_red_dia = fila.registro_por_red_dia,
    updated_at = now(), updated_by = left(coalesce(p_autor,'consola'),80)
  where id;
  return jsonb_build_object('ok', true, 'config', (select to_jsonb(c) - 'id' from public.esencia_config c where c.id));
end $$;

create or replace function public.esencia_admin_catalogo(p_variante text, p_titulo text, p_imagen text,
                                                         p_costo int, p_cupo int, p_activo boolean, p_orden int)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if p_variante is null or p_variante !~ '^[A-Za-z0-9_.:-]{1,80}$' then raise exception 'VARIANTE_INVALIDA'; end if;
  if not exists (select 1 from public.tienda_variantes where id = p_variante) then raise exception 'NO_EXISTE'; end if;
  insert into public.esencia_catalogo as k (variante_id, titulo, imagen, costo, cupo_mes, activo, orden)
  values (p_variante, coalesce(nullif(trim(p_titulo),''), p_variante), p_imagen, p_costo, p_cupo, coalesce(p_activo,true), coalesce(p_orden,0))
  on conflict (variante_id) do update set
    titulo = coalesce(nullif(trim(p_titulo),''), k.titulo), imagen = coalesce(p_imagen, k.imagen),
    costo = p_costo, cupo_mes = p_cupo, activo = coalesce(p_activo, k.activo), orden = coalesce(p_orden, k.orden), updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.esencia_admin_alerta(p_id bigint, p_autor text)
returns jsonb language sql security definer set search_path = public as $$
  update public.esencia_alertas set resuelta_at = now(), resuelta_por = left(coalesce(p_autor,'consola'),80)
   where id = p_id and resuelta_at is null;
  select jsonb_build_object('ok', true);
$$;

create or replace function public.esencia_admin_alertas()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('ok', true, 'alertas', coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb))
  from (select a.id, a.tipo, a.detalle, a.created_at, m.email, m.nombre, a.miembro_id
          from public.esencia_alertas a left join public.comunidad_miembros m on m.id = a.miembro_id
         where a.resuelta_at is null order by a.created_at desc limit 200) x;
$$;

-- ---------------------------------------------------------------- permisos: solo service_role
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'esencia\_%' escape '\') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
revoke all on public.esencia_config, public.esencia_actividad, public.esencia_catalogo, public.esencia_alertas from anon, authenticated;
revoke insert, update, delete on public.comunidad_miembros, public.esencia_movimientos, public.esencia_canjes from anon, authenticated;
grant select on public.comunidad_miembros, public.esencia_movimientos, public.esencia_canjes to authenticated;

-- ---------------------------------------------------------------- tarea diaria programada (si hay pg_cron)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'esencia-tarea-diaria';
    -- 04:10 UTC ≈ 01:10 en Chile.
    perform cron.schedule('esencia-tarea-diaria', '10 4 * * *', 'select public.esencia_tarea_diaria()');
  end if;
end $$;

-- ---------------------------------------------------------------- perfiles de plataforma
-- En anima-company cada usuario nuevo de auth recibe un perfil de plataforma.
-- Los miembros de la web (metadata origen = sarkpew1) no lo necesitan.
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'handle_new_platform_user') then
    execute $f$
      create or replace function public.handle_new_platform_user() returns trigger
      language plpgsql security definer set search_path to 'public', 'pg_temp' as $b$
      begin
        if coalesce(new.raw_user_meta_data->>'origen','') = 'sarkpew1' then return new; end if;
        insert into public.profiles (id, email, full_name)
        values (new.id, coalesce(new.email,''), coalesce(new.raw_user_meta_data->>'name',''))
        on conflict (id) do nothing;
        return new;
      end $b$;
    $f$;
  end if;
end $$;
