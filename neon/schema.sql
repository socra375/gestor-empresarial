-- ============================================================
-- AINOVA MANAGEMENT (gestor de salones) — Esquema completo para Neon (Postgres)
--
-- Estado FINAL consolidado del antiguo supabase/schema.sql + migraciones 001-012 (la lógica
-- es la misma; aquí no hay historial de redefiniciones). Se aplica sobre una base nueva con
-- Neon Auth (Better Auth) y la API de datos activados.
--
-- Diferencias con Supabase:
--   * Usuarios: auth.users -> neon_auth."user".
--   * Identidad: el rol "authenticated" de la API de datos NO puede usar el esquema "auth", así que
--     TODAS las reglas preguntan quién es el usuario a private.current_user_id() (SECURITY DEFINER, un
--     único punto que lee auth.uid() del token de la petición).
--   * Roles: anon -> anonymous. No existe service_role: las funciones admin_* no las expone la API
--     de datos; solo las ejecuta el rol dueño de la base (bot, CLI o consola SQL).
--   * Sin Storage: el logo y el fondo del negocio van como imagen reducida (data URL) en businesses.
--   * public.whoami(): la app comprueba qué identidad ve la base antes de leer datos.
-- ============================================================

create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, anonymous;

create or replace function private.current_user_id() returns uuid
language sql stable security definer set search_path = ''
as $$ select auth.uid() $$;
revoke all on function private.current_user_id() from public;
grant execute on function private.current_user_id() to authenticated, anonymous;

-- ============================================================
-- 1. TABLAS
-- ============================================================
create table if not exists businesses (
  id uuid primary key,
  name text not null default 'Mi Salón',
  business_type text default 'individual',
  team_size int,
  onboarding_completed boolean default false,
  legal_name text,
  tax_id text,
  phone text,
  address text,
  website text,
  logo_url text,
  currency_symbol text default '$',
  tax_enabled boolean default false,
  tax_percentage numeric default 0,
  tax_included_in_price boolean default true,
  payment_methods jsonb default '{"efectivo":true,"transferencia":true,"tarjeta":true,"credito":true}',
  global_low_stock_alert boolean default true,
  language text default 'es',
  theme text default 'dark',
  background_url text,
  terms_accepted_at timestamptz,
  terms_version text,
  report_period text not null default 'semanal' check (report_period in ('semanal', 'mensual')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists business_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  role text not null default 'employee', -- 'admin' | 'employee'
  employee_name text,
  role_title text,
  created_at timestamptz default now(),
  unique (business_id, user_id)
);

create table if not exists business_settings (
  business_id uuid primary key references businesses(id) on delete cascade,
  pct_inventory int default 40,
  pct_operations int default 30,
  pct_savings int default 15,
  pct_personal int default 15,
  updated_at timestamptz default now()
);

create table if not exists employee_invites (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  code text not null unique,
  used boolean default false,
  used_by uuid,
  used_at timestamptz,
  created_at timestamptz default now(),
  expires_at timestamptz default (now() + interval '72 hours')
);

create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null,
  phone text,
  notes text,
  address text,
  email text,
  created_at timestamptz default now()
);

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null,
  purchase_price numeric default 0,
  sale_price numeric not null,
  stock int not null default 0,
  min_stock int not null default 0,
  created_at timestamptz default now()
);

create table if not exists sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  items jsonb not null default '[]',
  total numeric not null default 0,
  profit numeric not null default 0,
  payment_method text,
  created_at timestamptz default now()
);

create table if not exists services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null,
  category text,
  duration_minutes int not null default 30,
  price numeric not null,
  active boolean default true,
  created_at timestamptz default now()
);

create table if not exists specialist_services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  employee_id uuid not null, -- id del admin o de business_members.user_id
  service_id uuid not null references services(id) on delete cascade,
  commission_pct numeric default 0,
  created_at timestamptz default now()
);

create table if not exists appointments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  customer_id uuid references customers(id) on delete set null,
  employee_id uuid not null,
  service_id uuid not null references services(id),
  service_ids jsonb,
  price numeric,
  start_at timestamptz not null,
  end_at timestamptz not null,
  status text not null default 'pendiente', -- pendiente | confirmada | completada | cancelada | no_show
  notes text,
  created_at timestamptz default now()
);

create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  sale_id uuid references sales(id) on delete set null,
  appointment_id uuid references appointments(id),
  customer_id uuid references customers(id) on delete set null,
  customer_name text,
  invoice_number text not null,
  subtotal numeric not null,
  tax_amount numeric not null default 0,
  total numeric not null,
  payment_method text,
  created_at timestamptz default now()
);

create table if not exists customer_credits (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  customer_id uuid references customers(id) on delete cascade,
  sale_id uuid references sales(id) on delete set null,
  invoice_id uuid references invoices(id),
  amount numeric not null,
  amount_paid numeric not null default 0,
  status text not null default 'pendiente', -- pendiente | parcial | pagado
  created_at timestamptz default now()
);

-- Gastos del negocio (para el reporte semanal / mensual: cuánto se gasta y cuánto se gana).
create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  concept text not null check (length(btrim(concept)) between 1 and 120),
  category text not null default 'otros' check (category in ('productos', 'alquiler', 'servicios', 'sueldos', 'publicidad', 'otros')),
  amount numeric(12, 2) not null check (amount > 0),
  spent_on date not null default current_date,
  created_at timestamptz default now()
);
create index if not exists expenses_business_date_idx on expenses (business_id, spent_on desc);

create table if not exists activity_log (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid,
  action text not null,
  created_at timestamptz default now()
);

-- Plan de cada negocio. Bloquear, pausar o vencer solo corta el acceso: no borra datos.
create table if not exists business_plans (
  business_id uuid primary key references businesses(id) on delete cascade,
  plan text not null default 'prueba' check (plan in ('prueba','mensual','semestral','anual')),
  trial_plan text check (trial_plan in ('mensual','semestral','anual')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  blocked_at timestamptz,
  paused_at timestamptz,
  reason text,
  signup_notified_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists super_admins (
  user_id uuid primary key references neon_auth."user"(id) on delete cascade,
  telegram_chat_id bigint unique,
  link_code_hash text,
  link_code_expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists business_module_overrides (
  business_id uuid not null references businesses(id) on delete cascade,
  module text not null check (module in ('facturas','equipo','estadisticas')),
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key (business_id, module)
);

create table if not exists pending_deletions (
  business_id uuid primary key references businesses(id) on delete cascade,
  code_hash text not null,
  chat_id bigint not null,
  expires_at timestamptz not null
);

-- ============================================================
-- 2. ÍNDICES
-- ============================================================
create index if not exists idx_members_business on business_members(business_id);
create index if not exists idx_members_user on business_members(user_id);
create index if not exists idx_customers_business on customers(business_id);
create index if not exists idx_products_business on products(business_id);
create index if not exists idx_sales_business on sales(business_id);
create index if not exists idx_credits_business on customer_credits(business_id);
create index if not exists idx_credits_customer on customer_credits(customer_id);
create index if not exists idx_credits_invoice on customer_credits(invoice_id);
create index if not exists idx_invoices_business on invoices(business_id);
create index if not exists idx_invoices_appointment on invoices(appointment_id);
create index if not exists idx_invoices_customer on invoices(customer_id);
create index if not exists idx_activity_business on activity_log(business_id);
create index if not exists idx_services_business on services(business_id);
create index if not exists idx_specserv_business on specialist_services(business_id);
create index if not exists idx_specserv_service on specialist_services(service_id);
create index if not exists idx_appt_business_date on appointments(business_id, start_at);
create index if not exists idx_appt_customer on appointments(customer_id);
create index if not exists idx_appt_service on appointments(service_id);
create index if not exists idx_invites_business on employee_invites(business_id);
create index if not exists idx_business_plans_expires on business_plans(expires_at);

-- ============================================================
-- 3. FUNCIONES DE ACCESO (todas SECURITY DEFINER con search_path fijo)
-- ============================================================
-- Negocio del usuario: si es empleado, el de su fila en business_members; si es el dueño, su propio
-- id ES el id del negocio.
create or replace function public.resolve_business_id() returns uuid
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select business_id from business_members where user_id = private.current_user_id() limit 1),
    private.current_user_id()
  );
$$;

-- true si el negocio aún no existe (registro nuevo), es de un súper admin o tiene un plan vigente
-- sin bloqueo ni pausa.
create or replace function public.business_access_active(bid uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select not exists (select 1 from businesses where id = bid)
    or exists (select 1 from super_admins where user_id = bid)
    or exists (
      select 1 from business_plans p
      where p.business_id = bid and p.blocked_at is null and p.paused_at is null and p.expires_at > now()
    );
$$;

-- Lectura: negocio nuevo, de un súper admin o con plan sin bloqueo ni pausa, AUNQUE haya vencido: al terminar la
-- prueba el dueño sigue pudiendo ver y exportar sus datos, pero ya no escribir (ver business_access_active).
-- ¿Puede escribir el negocio del usuario actual? (plan vigente). Sin argumento: no sirve para sondear negocios ajenos.
create or replace function public.current_business_writable() returns boolean
language sql stable security definer set search_path = public
as $$ select business_access_active(resolve_business_id()); $$;

create or replace function public.business_read_active(bid uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select not exists (select 1 from businesses where id = bid)
    or exists (select 1 from super_admins where user_id = bid)
    or exists (
      select 1 from business_plans p
      where p.business_id = bid and p.blocked_at is null and p.paused_at is null
    );
$$;

create or replace function public.plan_default_modules(p_plan text) returns text[]
language sql immutable set search_path = public
as $$ select array['facturas','equipo','estadisticas']; $$;

create or replace function public.plan_trial_days(p_plan text) returns int
language sql immutable set search_path = public
as $$ select case p_plan when 'mensual' then 10 when 'semestral' then 20 when 'anual' then 30 end; $$;

create or replace function public.plan_customer_limit(p_plan text) returns int
language sql immutable set search_path = public
as $$ select case p_plan when 'mensual' then 15 when 'semestral' then 90 else null end; $$;

create or replace function public.business_module_enabled(bid uuid, p_module text) returns boolean
language sql stable security definer set search_path = public
as $$
  select case
    when exists (select 1 from super_admins where user_id = bid) then true
    else coalesce(
      (select enabled from business_module_overrides where business_id = bid and module = p_module),
      p_module = any(plan_default_modules(coalesce((select plan from business_plans where business_id = bid), 'prueba')))
    )
  end;
$$;

create or replace function public.current_business_has_module(p_module text) returns boolean
language sql stable security definer set search_path = public
as $$ select business_module_enabled(resolve_business_id(), p_module); $$;

-- Negocio del usuario SOLO si su acceso está vigente (y, para un empleado, el módulo «equipo» activo).
-- Todas las políticas usan esto: con el negocio bloqueado o pausado, RLS lo oculta todo. Con el plan vencido
-- solo el dueño lo ve (para exportar sus datos) y las escrituras siguen cerradas (is_current_business_admin).
create or replace function public.get_current_business_id() returns uuid
language sql stable security definer set search_path = public
as $$
  select case
    when not business_read_active(s.bid) then null
    when not business_access_active(s.bid) and s.bid <> private.current_user_id() then null
    when s.bid <> private.current_user_id() and not business_module_enabled(s.bid, 'equipo') then null
    else s.bid
  end
  from (select resolve_business_id() as bid) s;
$$;

-- Un empleado es de solo lectura; el admin (el dueño, o un miembro con role = 'admin') escribe.
create or replace function public.is_current_business_admin() returns boolean
language sql stable security definer set search_path = public
as $$
  select get_current_business_id() is not null
    and business_access_active(get_current_business_id())
    and (
      private.current_user_id() = get_current_business_id()
      or exists (
        select 1 from business_members bm
        where bm.business_id = get_current_business_id()
          and bm.user_id = private.current_user_id()
          and bm.role = 'admin'
      )
    );
$$;

-- Estado de acceso del usuario actual (responde aunque el negocio esté bloqueado: es para la pantalla).
create or replace function public.get_my_business_access()
returns table (status text, plan text, expires_at timestamptz, reason text, is_super_admin boolean, modules text[], trial_plan text)
language sql stable security definer set search_path = public
as $$
  select
    case
      when exists (select 1 from super_admins where user_id = s.bid) then 'active'
      when p.business_id is null and not exists (select 1 from businesses where id = s.bid) then 'new'
      when s.bid <> private.current_user_id() and not business_module_enabled(s.bid, 'equipo') then 'blocked'
      when p.business_id is null then 'expired'
      when p.blocked_at is not null then 'blocked'
      when p.paused_at is not null then 'paused'
      when p.expires_at <= now() then 'expired'
      when p.plan = 'prueba' then 'trial'
      else 'active'
    end,
    case when exists (select 1 from super_admins where user_id = s.bid) then null else p.plan end,
    case when exists (select 1 from super_admins where user_id = s.bid) then null else p.expires_at end,
    case
      when s.bid <> private.current_user_id() and not business_module_enabled(s.bid, 'equipo')
        then 'El acceso de empleados no está activo en este negocio'
      else p.reason
    end,
    exists (select 1 from super_admins where user_id = private.current_user_id()),
    array(select m from unnest(array['facturas','equipo','estadisticas']) m where business_module_enabled(s.bid, m)),
    p.trial_plan
  from (select resolve_business_id() as bid) s
  left join business_plans p on p.business_id = s.bid;
$$;

-- Qué identidad ve la base en esta petición (la app lo comprueba antes de leer datos: una petición sin
-- identidad no da error, devuelve «nada»).
create or replace function public.whoami() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('auth_uid', private.current_user_id(), 'sub', auth.jwt()->>'sub',
    'jwt_role', auth.jwt()->>'role', 'jwt_exp', auth.jwt()->>'exp', 'now', extract(epoch from now())::bigint);
$$;

-- ============================================================
-- 4. TRIGGERS
-- ============================================================
-- Negocio nuevo: 7 días de prueba y, si su correo VERIFICADO es de una de las cuentas ilimitadas (las del dueño
-- del SaaS), súper admin: sin vencimiento ni límites.
create or replace function public.create_trial_plan() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into business_plans (business_id, plan, starts_at, expires_at)
  values (new.id, 'prueba', now(), now() + interval '7 days')
  on conflict (business_id) do nothing;
  insert into super_admins (user_id)
  select u.id from neon_auth."user" u
  where u.id = new.id and u."emailVerified" is true
    and lower(u.email) in ('marcosjimenezpolanco323@gmail.com', 'ainovasystem3@gmail.com')
  on conflict (user_id) do nothing;
  return new;
end;
$$;
drop trigger if exists trg_business_trial on businesses;
create trigger trg_business_trial after insert on businesses for each row execute function public.create_trial_plan();

create or replace function public.business_customer_limit(bid uuid) returns int
language sql stable security definer set search_path = public
as $$
  select case
    when exists (select 1 from super_admins where user_id = bid) then null
    else (
      select plan_customer_limit(case when p.plan = 'prueba' then coalesce(p.trial_plan, 'mensual') else p.plan end)
      from business_plans p where p.business_id = bid
    )
  end;
$$;

create or replace function public.enforce_customer_limit() returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_limit int := business_customer_limit(new.business_id);
begin
  if v_limit is not null and (select count(*) from customers where business_id = new.business_id) >= v_limit then
    raise exception 'CUSTOMER_LIMIT:%', v_limit;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_customer_limit on customers;
create trigger trg_customer_limit before insert on customers for each row execute function public.enforce_customer_limit();

-- ============================================================
-- 5. FUNCIONES QUE USA LA APP
-- ============================================================
create or replace function public.redeem_invite_code(input_code text, input_employee_name text) returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_business_id uuid; v_expires_at timestamptz; v_uid uuid := private.current_user_id();
begin
  if v_uid is null then raise exception 'Debes iniciar sesión para usar un código de invitación'; end if;
  if input_employee_name is null or length(btrim(input_employee_name)) = 0 or length(input_employee_name) > 120 then
    raise exception 'El nombre debe tener entre 1 y 120 caracteres';
  end if;
  select business_id, expires_at into v_business_id, v_expires_at
  from employee_invites where code = input_code and used = false limit 1;
  if v_business_id is null then raise exception 'Código de invitación inválido o ya utilizado'; end if;
  if v_expires_at is not null and v_expires_at <= now() then
    raise exception 'El código de invitación venció. Pide al administrador que genere uno nuevo';
  end if;
  if not business_module_enabled(v_business_id, 'equipo') then
    raise exception 'Este negocio no tiene activo el acceso de empleados';
  end if;
  insert into business_members (business_id, user_id, role, employee_name)
  values (v_business_id, v_uid, 'employee', btrim(input_employee_name))
  on conflict (business_id, user_id) do nothing;
  update employee_invites set used = true, used_by = v_uid, used_at = now() where code = input_code;
  return v_business_id;
end;
$$;

-- Prueba por plan: registro + días del plan. Solo mientras la cuenta está en prueba.
create or replace function public.apply_trial_plan(p_business_id uuid, p_plan text) returns timestamptz
language plpgsql security definer set search_path = public
as $$
declare v_days int := plan_trial_days(p_plan); v_created timestamptz; v_cur business_plans%rowtype; v_expires timestamptz;
begin
  if v_days is null then raise exception 'Plan inválido: %', p_plan; end if;
  select created_at into v_created from businesses where id = p_business_id;
  if v_created is null then raise exception 'Negocio no encontrado'; end if;
  select * into v_cur from business_plans where business_id = p_business_id;
  if not found or v_cur.plan <> 'prueba' then
    raise exception 'Solo se puede elegir una prueba mientras la cuenta está en prueba';
  end if;
  if v_cur.blocked_at is not null or v_cur.paused_at is not null then
    raise exception 'La cuenta está bloqueada o pausada';
  end if;
  v_expires := greatest(v_cur.expires_at, v_created + make_interval(days => v_days));
  if v_expires <= now() then
    raise exception 'Ya se consumieron los % días de prueba del plan %', v_days, p_plan;
  end if;
  update business_plans set trial_plan = p_plan, expires_at = v_expires, updated_at = now() where business_id = p_business_id;
  return v_expires;
end;
$$;

-- El dueño elige su prueba (una sola vez). Solo el plan Mensual tiene prueba gratis.
create or replace function public.choose_trial_plan(p_plan text) returns timestamptz
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := private.current_user_id();
begin
  if p_plan <> 'mensual' then raise exception 'Solo el plan Mensual tiene prueba gratis'; end if;
  if not exists (select 1 from businesses where id = v_uid) then
    raise exception 'Solo el dueño del negocio puede elegir la prueba';
  end if;
  if exists (select 1 from business_plans where business_id = v_uid and trial_plan is not null) then
    raise exception 'La prueba de un plan ya fue elegida';
  end if;
  return apply_trial_plan(v_uid, p_plan);
end;
$$;

-- Código de un solo uso (10 min) para vincular Telegram. Solo se guarda su hash.
create or replace function public.create_telegram_link_code() returns table (code text, expires_at timestamptz)
language plpgsql volatile security definer set search_path = public
as $$
declare v_code text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)); v_expires timestamptz := now() + interval '10 minutes';
begin
  update super_admins
    set link_code_hash = encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), link_code_expires_at = v_expires
  where user_id = private.current_user_id();
  if not found then raise exception 'Solo un súper admin puede vincular el bot'; end if;
  return query select v_code, v_expires;
end;
$$;

-- ============================================================
-- 6. FUNCIONES DE ADMINISTRACIÓN (bot / consola). NO las expone la API de datos (ver sección 8).
-- ============================================================
create or replace function public.admin_list_businesses()
returns table (business_id uuid, name text, email text, plan text, expires_at timestamptz, status text, reason text)
language sql stable security definer set search_path = public
as $$
  select b.id, b.name, u.email::text,
    case when p.plan = 'prueba' and p.trial_plan is not null then 'prueba (' || p.trial_plan || ')' else p.plan end,
    p.expires_at,
    case
      when exists (select 1 from super_admins sa where sa.user_id = b.id) then 'super_admin'
      when p.business_id is null then 'sin_plan'
      when p.blocked_at is not null then 'bloqueado'
      when p.paused_at is not null then 'pausado'
      when p.expires_at <= now() then 'vencido'
      when p.plan = 'prueba' then 'prueba'
      else 'activo'
    end,
    p.reason
  from businesses b
  left join neon_auth."user" u on u.id = b.id
  left join business_plans p on p.business_id = b.id
  order by b.created_at;
$$;

-- /plan: renueva el MISMO plan pagado vigente; una prueba o un plan vencido cuentan desde hoy.
create or replace function public.admin_set_plan(p_business_id uuid, p_plan text) returns timestamptz
language plpgsql security definer set search_path = public
as $$
declare v_interval interval; v_base timestamptz := now(); v_cur business_plans%rowtype; v_expires timestamptz;
begin
  v_interval := case p_plan when 'mensual' then interval '1 month' when 'semestral' then interval '6 months' when 'anual' then interval '13 months' end;
  if v_interval is null then raise exception 'Plan inválido: %', p_plan; end if;
  if not exists (select 1 from businesses where id = p_business_id) then raise exception 'Negocio no encontrado'; end if;
  select * into v_cur from business_plans where business_id = p_business_id;
  if found and v_cur.plan <> 'prueba' and v_cur.expires_at > now() then
    if v_cur.plan <> p_plan then
      raise exception 'Tiene el plan % vigente. /plan solo renueva el mismo plan; para cambiarlo usa /cambiar', v_cur.plan;
    end if;
    v_base := v_cur.expires_at;
  end if;
  v_expires := v_base + v_interval;
  insert into business_plans (business_id, plan, starts_at, expires_at, updated_at)
  values (p_business_id, p_plan, now(), v_expires, now())
  on conflict (business_id) do update
    set plan = excluded.plan, starts_at = excluded.starts_at, expires_at = excluded.expires_at, updated_at = now();
  return v_expires;
end;
$$;

-- /cambiar: cambio inmediato de un plan pagado vigente, conservando la fecha de vencimiento.
create or replace function public.admin_change_plan(p_business_id uuid, p_plan text) returns timestamptz
language plpgsql security definer set search_path = public
as $$
declare v_cur business_plans%rowtype; v_limit int := plan_customer_limit(p_plan); v_customers int;
begin
  if p_plan not in ('mensual', 'semestral', 'anual') then raise exception 'Plan inválido: %', p_plan; end if;
  select * into v_cur from business_plans where business_id = p_business_id;
  if not found then raise exception 'Negocio sin plan o inexistente'; end if;
  if v_cur.plan = 'prueba' or v_cur.expires_at <= now() then
    raise exception 'Solo se cambia un plan pagado vigente. Para una cuenta en prueba o vencida usa /plan';
  end if;
  if v_cur.plan = p_plan then raise exception 'El negocio ya tiene el plan %', p_plan; end if;
  select count(*) into v_customers from customers where business_id = p_business_id;
  if v_limit is not null and v_customers > v_limit then
    raise exception 'Tiene % clientes y el plan % permite %: le sobran %', v_customers, p_plan, v_limit, v_customers - v_limit;
  end if;
  update business_plans set plan = p_plan, updated_at = now() where business_id = p_business_id;
  return v_cur.expires_at;
end;
$$;

create or replace function public.admin_set_trial(p_business_id uuid, p_plan text) returns timestamptz
language plpgsql security definer set search_path = public
as $$ begin return apply_trial_plan(p_business_id, p_plan); end; $$;

create or replace function public.admin_block_business(p_business_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public
as $$
begin
  if exists (select 1 from super_admins where user_id = p_business_id) then
    raise exception 'No se puede bloquear el negocio de un súper admin';
  end if;
  update business_plans set blocked_at = now(), reason = p_reason, updated_at = now() where business_id = p_business_id;
  if not found then raise exception 'Negocio sin plan o inexistente'; end if;
end;
$$;

create or replace function public.admin_unblock_business(p_business_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
begin
  update business_plans set blocked_at = null,
    reason = case when paused_at is null then null else reason end, updated_at = now()
  where business_id = p_business_id;
  if not found then raise exception 'Negocio sin plan o inexistente'; end if;
end;
$$;

create or replace function public.admin_pause_business(p_business_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public
as $$
begin
  if exists (select 1 from super_admins where user_id = p_business_id) then
    raise exception 'No se puede pausar el negocio de un súper admin';
  end if;
  update business_plans set paused_at = coalesce(paused_at, now()), reason = p_reason, updated_at = now() where business_id = p_business_id;
  if not found then raise exception 'Negocio sin plan o inexistente'; end if;
end;
$$;

create or replace function public.admin_resume_business(p_business_id uuid) returns timestamptz
language plpgsql security definer set search_path = public
as $$
declare v_expires timestamptz;
begin
  update business_plans
    set expires_at = case when paused_at is null then expires_at else expires_at + (now() - paused_at) end,
        paused_at = null, reason = case when blocked_at is null then null else reason end, updated_at = now()
  where business_id = p_business_id returning expires_at into v_expires;
  if not found then raise exception 'Negocio sin plan o inexistente'; end if;
  return v_expires;
end;
$$;

create or replace function public.admin_link_telegram(p_code text, p_chat_id bigint) returns text
language plpgsql security definer set search_path = public
as $$
declare v_user uuid; v_email text;
begin
  select user_id into v_user from super_admins
  where link_code_hash = encode(sha256(convert_to(upper(trim(p_code)), 'UTF8')), 'hex') and link_code_expires_at > now();
  if v_user is null then raise exception 'Código inválido o vencido'; end if;
  update super_admins set telegram_chat_id = null where telegram_chat_id = p_chat_id and user_id <> v_user;
  update super_admins set telegram_chat_id = p_chat_id, link_code_hash = null, link_code_expires_at = null where user_id = v_user;
  select email::text into v_email from neon_auth."user" where id = v_user;
  return v_email;
end;
$$;

create or replace function public.admin_chat_is_super_admin(p_chat_id bigint) returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from super_admins where telegram_chat_id = p_chat_id); $$;

create or replace function public.admin_list_modules(p_business_id uuid) returns table (module text, enabled boolean, origen text)
language sql stable security definer set search_path = public
as $$
  select m, business_module_enabled(p_business_id, m),
    case
      when exists (select 1 from super_admins where user_id = p_business_id) then 'super_admin'
      when exists (select 1 from business_module_overrides o where o.business_id = p_business_id and o.module = m) then 'manual'
      else 'plan'
    end
  from unnest(array['facturas','equipo','estadisticas']) m;
$$;

create or replace function public.admin_set_module(p_business_id uuid, p_module text, p_enabled boolean) returns void
language plpgsql security definer set search_path = public
as $$
begin
  if p_module not in ('facturas','equipo','estadisticas') then raise exception 'Módulo inválido: %', p_module; end if;
  if not exists (select 1 from businesses where id = p_business_id) then raise exception 'Negocio no encontrado'; end if;
  insert into business_module_overrides (business_id, module, enabled, updated_at)
  values (p_business_id, p_module, p_enabled, now())
  on conflict (business_id, module) do update set enabled = excluded.enabled, updated_at = now();
end;
$$;

create or replace function public.admin_business_stats(p_business_id uuid)
returns table (clientes bigint, citas bigint, facturas bigint, servicios bigint, empleados bigint, ultima_actividad timestamptz)
language sql stable security definer set search_path = public
as $$
  select
    (select count(*) from customers where business_id = p_business_id),
    (select count(*) from appointments where business_id = p_business_id),
    (select count(*) from invoices where business_id = p_business_id),
    (select count(*) from services where business_id = p_business_id),
    (select count(*) from business_members where business_id = p_business_id),
    greatest((select max(created_at) from activity_log where business_id = p_business_id),
             (select max(created_at) from appointments where business_id = p_business_id));
$$;

create or replace function public.admin_prepare_delete(p_business_id uuid, p_chat_id bigint) returns text
language plpgsql security definer set search_path = public
as $$
declare v_code text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)); v_plan business_plans%rowtype;
begin
  if exists (select 1 from super_admins where user_id = p_business_id) then
    raise exception 'No se puede eliminar el negocio de un súper admin';
  end if;
  if not exists (select 1 from businesses where id = p_business_id) then raise exception 'Negocio no encontrado'; end if;
  select * into v_plan from business_plans where business_id = p_business_id;
  if found and v_plan.blocked_at is null and v_plan.expires_at > now() then
    raise exception 'Solo se eliminan cuentas bloqueadas o vencidas. Primero usa /bloquear';
  end if;
  insert into pending_deletions (business_id, code_hash, chat_id, expires_at)
  values (p_business_id, encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), p_chat_id, now() + interval '5 minutes')
  on conflict (business_id) do update set code_hash = excluded.code_hash, chat_id = excluded.chat_id, expires_at = excluded.expires_at;
  return v_code;
end;
$$;

-- Borra el negocio (cascada) y devuelve los usuarios de Auth que quien llama debe borrar: el dueño y los
-- empleados que no pertenecen a otro negocio.
create or replace function public.admin_execute_delete(p_code text, p_chat_id bigint)
returns table (business_id uuid, name text, user_ids uuid[])
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_column
declare v_bid uuid; v_name text; v_users uuid[]; v_plan business_plans%rowtype;
begin
  select pd.business_id into v_bid from pending_deletions pd
  where pd.code_hash = encode(sha256(convert_to(upper(trim(p_code)), 'UTF8')), 'hex') and pd.chat_id = p_chat_id and pd.expires_at > now();
  if v_bid is null then raise exception 'Código inválido o vencido'; end if;
  if exists (select 1 from super_admins where user_id = v_bid) then
    raise exception 'No se puede eliminar el negocio de un súper admin';
  end if;
  select * into v_plan from business_plans bp where bp.business_id = v_bid;
  if found and v_plan.blocked_at is null and v_plan.expires_at > now() then
    raise exception 'La cuenta ya no está bloqueada ni vencida; eliminación cancelada';
  end if;
  select b.name into v_name from businesses b where b.id = v_bid;
  select coalesce(array_agg(u), '{}') into v_users from (
    select v_bid as u where exists (select 1 from neon_auth."user" where id = v_bid)
    union
    select bm.user_id from business_members bm
    where bm.business_id = v_bid
      and not exists (select 1 from business_members o where o.user_id = bm.user_id and o.business_id <> v_bid)
      and not exists (select 1 from businesses b where b.id = bm.user_id)
      and not exists (select 1 from super_admins sa where sa.user_id = bm.user_id)
  ) x;
  delete from businesses where id = v_bid;
  return query select v_bid, v_name, v_users;
end;
$$;

create or replace function public.admin_claim_signup_notification(p_user uuid)
returns table (name text, email text, business_type text, team_size int, trial_plan text, expires_at timestamptz, chat_ids bigint[])
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_column
begin
  update business_plans bp set signup_notified_at = now()
  where bp.business_id = p_user and bp.signup_notified_at is null
    and exists (select 1 from businesses b where b.id = p_user and b.onboarding_completed);
  if not found then return; end if;
  return query
  select b.name, u.email::text, b.business_type, b.team_size, bp.trial_plan, bp.expires_at,
    array(select sa.telegram_chat_id from super_admins sa where sa.telegram_chat_id is not null)
  from businesses b
  join neon_auth."user" u on u.id = b.id
  join business_plans bp on bp.business_id = b.id
  where b.id = p_user;
end;
$$;

create or replace function public.admin_reset_signup_notification(p_user uuid) returns void
language sql security definer set search_path = public
as $$ update business_plans set signup_notified_at = null where business_id = p_user; $$;

-- ============================================================
-- 7. ROW LEVEL SECURITY
-- ============================================================
alter table businesses enable row level security;
alter table business_members enable row level security;
alter table business_settings enable row level security;
alter table employee_invites enable row level security;
alter table customers enable row level security;
alter table products enable row level security;
alter table sales enable row level security;
alter table services enable row level security;
alter table specialist_services enable row level security;
alter table appointments enable row level security;
alter table invoices enable row level security;
alter table customer_credits enable row level security;
alter table expenses enable row level security;
alter table activity_log enable row level security;
alter table business_plans enable row level security;
alter table super_admins enable row level security;
alter table business_module_overrides enable row level security;
alter table pending_deletions enable row level security;

-- Negocio: lo ve quien tiene acceso vigente; cada usuario solo crea y modifica el suyo (id = su id).
create policy select_own_business on businesses for select using (id = get_current_business_id());
create policy insert_own_business on businesses for insert with check (id = (select private.current_user_id()));
create policy update_own_business on businesses for update using (id = (select private.current_user_id()) and current_business_writable());

-- Miembros: solo puedes afiliarte a TI MISMO y a tu propio negocio; a los empleados los afilia
-- redeem_invite_code. Sin la condición sobre user_id cualquiera afiliaría a otro dueño a su negocio.
create policy select_team on business_members for select using (business_id = get_current_business_id());
create policy admin_insert_members on business_members for insert
  with check (business_id = (select private.current_user_id()) and user_id = (select private.current_user_id()) and current_business_writable());
create policy admin_update_members on business_members for update using (business_id = (select private.current_user_id()) and current_business_writable());
create policy admin_delete_members on business_members for delete using (business_id = (select private.current_user_id()) and current_business_writable());

create policy select_settings on business_settings for select using (business_id = get_current_business_id());
create policy admin_upsert_settings_insert on business_settings for insert with check (business_id = (select private.current_user_id()) and current_business_writable());
create policy admin_upsert_settings_update on business_settings for update using (business_id = (select private.current_user_id()) and current_business_writable());

create policy admin_manage_invites on employee_invites for all
  using (business_id = (select private.current_user_id()) and current_business_writable() and current_business_has_module('equipo'))
  with check (business_id = (select private.current_user_id()) and current_business_writable() and current_business_has_module('equipo'));

create policy select_plan on business_plans for select using (business_id = resolve_business_id());

-- Datos de trabajo: cualquier miembro con acceso vigente los lee; solo el admin crea, cambia o borra.
create policy select_customers on customers for select using (business_id = get_current_business_id());
create policy admin_insert_customers on customers for insert with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_update_customers on customers for update using (business_id = get_current_business_id() and is_current_business_admin()) with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_delete_customers on customers for delete using (business_id = get_current_business_id() and is_current_business_admin());

create policy select_products on products for select using (business_id = get_current_business_id());
create policy admin_insert_products on products for insert with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_update_products on products for update using (business_id = get_current_business_id() and is_current_business_admin()) with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_delete_products on products for delete using (business_id = get_current_business_id() and is_current_business_admin());

create policy select_sales on sales for select using (business_id = get_current_business_id());
create policy admin_insert_sales on sales for insert with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_update_sales on sales for update using (business_id = get_current_business_id() and is_current_business_admin()) with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_delete_sales on sales for delete using (business_id = get_current_business_id() and is_current_business_admin());

create policy select_services on services for select using (business_id = get_current_business_id());
create policy admin_insert_services on services for insert with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_update_services on services for update using (business_id = get_current_business_id() and is_current_business_admin()) with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_delete_services on services for delete using (business_id = get_current_business_id() and is_current_business_admin());

create policy select_specserv on specialist_services for select using (business_id = get_current_business_id());
create policy admin_insert_specserv on specialist_services for insert with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_update_specserv on specialist_services for update using (business_id = get_current_business_id() and is_current_business_admin()) with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_delete_specserv on specialist_services for delete using (business_id = get_current_business_id() and is_current_business_admin());

create policy select_appointments on appointments for select using (business_id = get_current_business_id());
create policy admin_insert_appointments on appointments for insert with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_update_appointments on appointments for update using (business_id = get_current_business_id() and is_current_business_admin()) with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_delete_appointments on appointments for delete using (business_id = get_current_business_id() and is_current_business_admin());

-- Facturas y créditos: además exigen el módulo «facturas».
create policy select_invoices on invoices for select using (business_id = get_current_business_id() and current_business_has_module('facturas'));
create policy admin_insert_invoices on invoices for insert with check (business_id = get_current_business_id() and is_current_business_admin() and current_business_has_module('facturas'));
create policy admin_update_invoices on invoices for update using (business_id = get_current_business_id() and is_current_business_admin() and current_business_has_module('facturas')) with check (business_id = get_current_business_id() and is_current_business_admin() and current_business_has_module('facturas'));
create policy admin_delete_invoices on invoices for delete using (business_id = get_current_business_id() and is_current_business_admin() and current_business_has_module('facturas'));

create policy select_credits on customer_credits for select using (business_id = get_current_business_id() and current_business_has_module('facturas'));
create policy admin_insert_credits on customer_credits for insert with check (business_id = get_current_business_id() and is_current_business_admin() and current_business_has_module('facturas'));
create policy admin_update_credits on customer_credits for update using (business_id = get_current_business_id() and is_current_business_admin() and current_business_has_module('facturas')) with check (business_id = get_current_business_id() and is_current_business_admin() and current_business_has_module('facturas'));
create policy admin_delete_credits on customer_credits for delete using (business_id = get_current_business_id() and is_current_business_admin() and current_business_has_module('facturas'));

-- Registro de actividad: los miembros lo leen; solo el admin añade (no se edita ni se borra).
create policy members_select_activity on activity_log for select using (business_id = get_current_business_id());
-- Gastos: solo el administrador los ve y los maneja (son cifras del negocio).
create policy select_expenses on expenses for select using (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_insert_expenses on expenses for insert with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_update_expenses on expenses for update using (business_id = get_current_business_id() and is_current_business_admin()) with check (business_id = get_current_business_id() and is_current_business_admin());
create policy admin_delete_expenses on expenses for delete using (business_id = get_current_business_id() and is_current_business_admin());

create policy admin_insert_activity on activity_log for insert with check (business_id = get_current_business_id() and is_current_business_admin());

-- super_admins, business_module_overrides y pending_deletions: RLS activado y SIN políticas
-- (la API de datos no las ve; las toca solo el rol dueño a través de las funciones admin_*).

-- ============================================================
-- 8. PERMISOS DE FUNCIONES
-- Por defecto Postgres da EXECUTE a PUBLIC: se cierra todo y se abre solo lo que la app necesita.
-- ============================================================
alter default privileges in schema public revoke execute on functions from public;
revoke execute on all functions in schema public from public, anonymous, authenticated;
grant execute on function
  public.get_current_business_id(), public.is_current_business_admin(), public.resolve_business_id(),
  public.current_business_has_module(text), public.get_my_business_access(), public.create_telegram_link_code(),
  public.choose_trial_plan(text), public.redeem_invite_code(text, text), public.current_business_writable()
  to authenticated;
grant execute on function public.whoami() to authenticated, anonymous;
