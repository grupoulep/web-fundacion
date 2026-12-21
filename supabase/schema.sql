-- ============================================================================
-- Fundación ULEP · Esquema completo para Supabase (PostgreSQL + RLS + RPC)
-- Ejecuta este script una vez en: Supabase Dashboard -> SQL Editor -> New query
-- ============================================================================

create extension if not exists pgcrypto;

-- Función auxiliar para validar si el usuario autenticado es el administrador
create or replace function public.is_ulep_admin()
returns boolean
language sql
stable
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) = 'grupoulep@gmail.com';
$$;

-- Trigger reutilizable para actualizar updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. PAGOS / FACTURAS (soporta múltiples facturas por cédula)
-- ----------------------------------------------------------------------------
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  cedula text not null check (cedula ~ '^[0-9]{5,15}$'),
  reference text not null check (char_length(reference) between 1 and 60),
  amount text not null default '' check (char_length(amount) <= 40),
  concept text not null default '' check (char_length(concept) <= 160),
  is_paid boolean not null default false,
  has_due_date boolean not null default false,
  due_date text not null default '' check (due_date = '' or due_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  updated_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payments_cedula on public.payments (cedula);
create index if not exists idx_payments_updated_at on public.payments (updated_at desc);

drop trigger if exists trg_payments_updated_at on public.payments;
create trigger trg_payments_updated_at
  before update on public.payments
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. PAZ Y SALVOS (soporta uno o varios certificados por cédula)
-- ----------------------------------------------------------------------------
create table if not exists public.paz_y_salvos (
  id uuid primary key default gen_random_uuid(),
  cedula text not null check (cedula ~ '^[0-9]{5,15}$'),
  registration_number text not null check (char_length(registration_number) between 1 and 60),
  name text not null check (char_length(name) between 1 and 140),
  description text not null default '' check (char_length(description) <= 500),
  download_url text not null check (download_url ~ '^https://.+'),
  is_published boolean not null default true,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_paz_y_salvos_cedula on public.paz_y_salvos (cedula);
create index if not exists idx_paz_y_salvos_created_at on public.paz_y_salvos (created_at desc);

drop trigger if exists trg_paz_y_salvos_updated_at on public.paz_y_salvos;
create trigger trg_paz_y_salvos_updated_at
  before update on public.paz_y_salvos
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. CONFIGURACIÓN GLOBAL DE FACTURACIÓN Y LLAVE PÚBLICA BOLD
-- ----------------------------------------------------------------------------
create table if not exists public.billing_settings (
  id text primary key default 'global' check (id = 'global'),
  tax_label text not null default 'IVA',
  tax_percent numeric not null default 0 check (tax_percent >= 0 and tax_percent <= 100),
  tax_fixed_cop integer not null default 0 check (tax_fixed_cop >= 0),
  bold_percent numeric not null default 0 check (bold_percent >= 0 and bold_percent <= 100),
  bold_fixed_cop integer not null default 0 check (bold_fixed_cop >= 0),
  apply_to_unpaid_only boolean not null default true,
  bold_public_api_key text not null default '',
  updated_by text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.billing_settings (id)
values ('global')
on conflict (id) do nothing;

drop trigger if exists trg_billing_settings_updated_at on public.billing_settings;
create trigger trg_billing_settings_updated_at
  before update on public.billing_settings
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. SOLICITUDES PQRS
-- ----------------------------------------------------------------------------
create table if not exists public.pqrs_submissions (
  id uuid primary key default gen_random_uuid(),
  radicado text not null check (char_length(radicado) between 1 and 40),
  pqrs_type text not null check (char_length(pqrs_type) between 1 and 80),
  area text not null check (char_length(area) between 1 and 100),
  full_name text not null check (char_length(full_name) between 1 and 140),
  document_number text not null default '' check (char_length(document_number) <= 40),
  email text not null check (char_length(email) between 3 and 160),
  phone text not null check (char_length(phone) between 5 and 40),
  subject text not null check (char_length(subject) between 1 and 200),
  message text not null check (char_length(message) between 1 and 2000),
  status text not null default 'PENDIENTE' check (status in ('PENDIENTE', 'HECHO')),
  completed_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_pqrs_created_at on public.pqrs_submissions (created_at desc);

drop trigger if exists trg_pqrs_updated_at on public.pqrs_submissions;
create trigger trg_pqrs_updated_at
  before update on public.pqrs_submissions
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. SOLICITUDES DE CONVENIOS / EMPRESAS
-- ----------------------------------------------------------------------------
create table if not exists public.empresa_submissions (
  id uuid primary key default gen_random_uuid(),
  company_name text not null check (char_length(company_name) between 1 and 160),
  nit text not null default '' check (char_length(nit) <= 40),
  contact_name text not null check (char_length(contact_name) between 1 and 140),
  role text not null default '' check (char_length(role) <= 120),
  email text not null check (char_length(email) between 3 and 160),
  phone text not null check (char_length(phone) between 5 and 40),
  request_type text not null check (char_length(request_type) between 1 and 140),
  details text not null default '' check (char_length(details) <= 2000),
  created_at timestamptz not null default now()
);

create index if not exists idx_empresa_created_at on public.empresa_submissions (created_at desc);

-- ----------------------------------------------------------------------------
-- 6. INSCRIPCIONES A CURSOS (Estudiantes)
-- ----------------------------------------------------------------------------
create table if not exists public.course_enrollments (
  id uuid primary key default gen_random_uuid(),
  course_id text not null check (char_length(course_id) between 1 and 120),
  course_name text not null check (char_length(course_name) between 1 and 160),
  course_category text not null default '' check (char_length(course_category) <= 80),
  student_name text not null check (char_length(student_name) between 1 and 140),
  student_email text not null check (char_length(student_email) between 3 and 160),
  student_phone text not null check (char_length(student_phone) between 5 and 40),
  created_at timestamptz not null default now()
);

create index if not exists idx_course_enrollments_created_at on public.course_enrollments (created_at desc);

-- ----------------------------------------------------------------------------
-- 7. BITÁCORA INMUTABLE DE AUDITORÍA ADMINISTRATIVA
-- ----------------------------------------------------------------------------
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in ('CREAR','EDITAR','CAMBIAR_ESTADO','ELIMINAR','CARGA_MASIVA','EXPORTAR','INICIO_SESION','CIERRE_SESION')),
  module text not null check (module in ('PAGOS','PAZ_Y_SALVO','PQRS','FORM_EMPRESA','AUDITORIA','ACCESO')),
  target_key text not null default '' check (char_length(target_key) <= 120),
  actor text not null default 'Administrador' check (char_length(actor) <= 160),
  actor_uid text not null default '' check (char_length(actor_uid) <= 128),
  summary text not null check (char_length(summary) between 1 and 240),
  details text not null default '' check (char_length(details) <= 600),
  ip_address text not null default 'No disponible' check (char_length(ip_address) <= 80),
  location text not null default 'No determinada' check (char_length(location) <= 180),
  device_info text not null default '' check (char_length(device_info) <= 160),
  timezone text not null default '' check (char_length(timezone) <= 64),
  locale text not null default '' check (char_length(locale) <= 20),
  screen_info text not null default '' check (char_length(screen_info) <= 30),
  request_method text not null default 'PANEL_ADMIN' check (char_length(request_method) <= 120),
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created_at on public.audit_logs (created_at desc);

-- ============================================================================
-- FUNCIONES RPC PÚBLICAS POR CÉDULA EXACTA (protege privacidad: sin listado global)
-- ============================================================================
create or replace function public.lookup_payments_by_cedula(p_cedula text)
returns setof public.payments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text := regexp_replace(coalesce(p_cedula, ''), '[^0-9]', '', 'g');
begin
  if v_clean !~ '^[0-9]{5,15}$' then
    return;
  end if;

  return query
    select
      p.id,
      p.cedula,
      p.reference,
      p.amount,
      p.concept,
      (
        p.is_paid
        or exists (
          select 1
          from public.bold_payments bp
          where bp.status = 'APPROVED'
            and (
              (bp.invoice_id <> '' and bp.invoice_id = p.id::text)
              or (
                bp.cedula = p.cedula
                and (
                  lower(trim(bp.reference)) = lower(trim(p.reference))
                  or (
                    regexp_replace(lower(bp.reference), '[^a-z0-9]', '', 'g') <> ''
                    and regexp_replace(lower(bp.reference), '[^a-z0-9]', '', 'g')
                      = regexp_replace(lower(p.reference), '[^a-z0-9]', '', 'g')
                  )
                )
              )
            )
        )
      ) as is_paid,
      p.has_due_date,
      p.due_date,
      p.updated_by,
      p.created_at,
      p.updated_at
    from public.payments p
    where p.cedula = v_clean
    order by is_paid asc, p.updated_at desc;
end;
$$;

create or replace function public.lookup_paz_y_salvos_by_cedula(p_cedula text)
returns setof public.paz_y_salvos
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text := regexp_replace(coalesce(p_cedula, ''), '[^0-9]', '', 'g');
begin
  if v_clean !~ '^[0-9]{5,15}$' then
    return;
  end if;

  return query
    select *
    from public.paz_y_salvos
    where cedula = v_clean
      and is_published = true
    order by created_at desc;
end;
$$;

grant execute on function public.lookup_payments_by_cedula(text) to anon, authenticated;
grant execute on function public.lookup_paz_y_salvos_by_cedula(text) to anon, authenticated;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
alter table public.payments enable row level security;
alter table public.paz_y_salvos enable row level security;
alter table public.billing_settings enable row level security;
alter table public.pqrs_submissions enable row level security;
alter table public.empresa_submissions enable row level security;
alter table public.course_enrollments enable row level security;
alter table public.audit_logs enable row level security;

-- payments: solo admin accede a la tabla completa (ciudadanos consultan vía RPC por cédula)
drop policy if exists "admin_all_payments" on public.payments;
create policy "admin_all_payments"
  on public.payments for all
  using (public.is_ulep_admin())
  with check (public.is_ulep_admin());

-- paz_y_salvos: solo admin accede a la tabla completa (ciudadanos consultan vía RPC por cédula)
drop policy if exists "admin_all_paz_y_salvos" on public.paz_y_salvos;
create policy "admin_all_paz_y_salvos"
  on public.paz_y_salvos for all
  using (public.is_ulep_admin())
  with check (public.is_ulep_admin());

-- billing_settings: lectura pública de configuración global; escritura solo admin
drop policy if exists "public_read_billing_settings" on public.billing_settings;
create policy "public_read_billing_settings"
  on public.billing_settings for select
  using (id = 'global');

drop policy if exists "admin_write_billing_settings" on public.billing_settings;
create policy "admin_write_billing_settings"
  on public.billing_settings for all
  using (public.is_ulep_admin())
  with check (public.is_ulep_admin());

-- pqrs_submissions: radicación pública (INSERT); consulta, gestión y borrado solo admin
drop policy if exists "public_insert_pqrs" on public.pqrs_submissions;
create policy "public_insert_pqrs"
  on public.pqrs_submissions for insert
  to anon, authenticated
  with check (status = 'PENDIENTE' and completed_by = '');

drop policy if exists "admin_all_pqrs" on public.pqrs_submissions;
create policy "admin_all_pqrs"
  on public.pqrs_submissions for all
  using (public.is_ulep_admin())
  with check (public.is_ulep_admin());

-- empresa_submissions: envío público (INSERT); consulta y borrado solo admin
drop policy if exists "public_insert_empresa" on public.empresa_submissions;
create policy "public_insert_empresa"
  on public.empresa_submissions for insert
  to anon, authenticated
  with check (char_length(company_name) > 0 and char_length(email) >= 3);

drop policy if exists "admin_all_empresa" on public.empresa_submissions;
create policy "admin_all_empresa"
  on public.empresa_submissions for all
  using (public.is_ulep_admin())
  with check (public.is_ulep_admin());

-- course_enrollments: inscripción pública (INSERT); consulta y gestión solo admin
drop policy if exists "public_insert_enrollments" on public.course_enrollments;
create policy "public_insert_enrollments"
  on public.course_enrollments for insert
  to anon, authenticated
  with check (char_length(course_name) > 0 and char_length(student_email) >= 3);

drop policy if exists "admin_all_enrollments" on public.course_enrollments;
create policy "admin_all_enrollments"
  on public.course_enrollments for all
  using (public.is_ulep_admin())
  with check (public.is_ulep_admin());

-- audit_logs: solo admin puede leer e insertar (inmutable: sin UPDATE ni DELETE)
drop policy if exists "admin_select_audit_logs" on public.audit_logs;
create policy "admin_select_audit_logs"
  on public.audit_logs for select
  using (public.is_ulep_admin());

drop policy if exists "admin_insert_audit_logs" on public.audit_logs;
create policy "admin_insert_audit_logs"
  on public.audit_logs for insert
  with check (public.is_ulep_admin());

-- ----------------------------------------------------------------------------
-- 8. PAGOS CONFIRMADOS VÍA WEBHOOK DE BOLD
-- ----------------------------------------------------------------------------
create table if not exists public.bold_payments (
  id bigint generated always as identity primary key,
  payment_link_id text not null default '',
  checkout_url text not null default '',
  invoice_id text not null default '',
  storage_mode text not null default 'multi',
  cedula text not null default '',
  reference text not null default '',
  concept text not null default '',
  amount_display text not null default '',
  amount_cop text not null default '0',
  currency text not null default 'COP',
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED','VOIDED','EXPIRED')),
  event_type text not null default '',
  bold_payment_id text not null default '',
  bold_subject text not null default '',
  payment_method text not null default '',
  card_brand text not null default '',
  webhook_event_id text not null default '',
  transaction_date text not null default '',
  firestore_synced boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_bold_payments_cedula on public.bold_payments (cedula);
create index if not exists idx_bold_payments_reference on public.bold_payments (reference);
create unique index if not exists idx_bold_payments_webhook_event_id
  on public.bold_payments (webhook_event_id)
  where webhook_event_id <> '';

drop trigger if exists trg_bold_payments_updated_at on public.bold_payments;
create trigger trg_bold_payments_updated_at
  before update on public.bold_payments
  for each row execute function public.set_updated_at();

-- Trigger automático: apenas entra un webhook APPROVED en bold_payments,
-- marca la factura correspondiente en public.payments como pagada (is_paid = true).
create or replace function public.auto_mark_payment_paid_from_bold()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_matched_id uuid;
  v_cedula text := regexp_replace(coalesce(new.cedula, ''), '[^0-9]', '', 'g');
  v_ref text := trim(coalesce(new.reference, ''));
  v_ref_slug text := '';
  v_order_parts text[];
begin
  if new.status <> 'APPROVED' then
    return new;
  end if;

  -- Extraer cédula y slug si vienen embebidos en ULEP-<cedula>-<refSlug>-<suffix>
  v_order_parts := regexp_match(
    coalesce(nullif(new.payment_link_id, ''), v_ref),
    '^ULEP-([0-9]{5,15})-([A-Za-z0-9_]+?)-[A-Za-z0-9]{4,}$',
    'i'
  );
  if v_order_parts is not null then
    if v_cedula = '' then
      v_cedula := v_order_parts[1];
    end if;
    if v_ref = '' or v_ref ~* '^ULEP-' then
      v_ref := v_order_parts[2];
    end if;
  end if;
  v_ref_slug := regexp_replace(lower(v_ref), '[^a-z0-9]', '', 'g');

  -- 1. Coincidencia directa por UUID de factura
  if coalesce(new.invoice_id, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    update public.payments
    set is_paid = true,
        updated_by = 'bold-webhook'
    where id = new.invoice_id::uuid
      and is_paid = false
    returning id into v_matched_id;

    if v_matched_id is not null then
      return new;
    end if;
  end if;

  -- 2. Coincidencia por cédula + referencia (exacta o normalizada)
  if v_cedula ~ '^[0-9]{5,15}$' and v_ref <> '' then
    select p.id into v_matched_id
    from public.payments p
    where p.cedula = v_cedula
      and (
        lower(trim(p.reference)) = lower(v_ref)
        or (
          v_ref_slug <> ''
          and (
            regexp_replace(lower(p.reference), '[^a-z0-9]', '', 'g') = v_ref_slug
            or regexp_replace(lower(p.reference), '[^a-z0-9]', '', 'g') like v_ref_slug || '%'
          )
        )
      )
    order by p.is_paid asc, p.updated_at desc
    limit 1;
  end if;

  -- 3. Coincidencia única por referencia exacta cuando el webhook no trajo cédula
  if v_matched_id is null and v_ref <> '' then
    select p.id into v_matched_id
    from public.payments p
    where lower(trim(p.reference)) = lower(v_ref)
       or (
         v_ref_slug <> ''
         and char_length(v_ref_slug) >= 4
         and regexp_replace(lower(p.reference), '[^a-z0-9]', '', 'g') = v_ref_slug
       )
    order by p.is_paid asc, p.updated_at desc
    limit 1;
  end if;

  -- 4. Si la cédula tiene exactamente una factura pendiente, marcarla como pagada
  if v_matched_id is null and v_cedula ~ '^[0-9]{5,15}$' then
    if (select count(*) from public.payments p where p.cedula = v_cedula and p.is_paid = false) = 1 then
      select p.id into v_matched_id
      from public.payments p
      where p.cedula = v_cedula and p.is_paid = false
      limit 1;
    end if;
  end if;

  if v_matched_id is not null then
    update public.payments
    set is_paid = true,
        updated_by = 'bold-webhook'
    where id = v_matched_id
      and is_paid = false;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_bold_payments_auto_mark_paid on public.bold_payments;
create trigger trg_bold_payments_auto_mark_paid
  after insert or update of status, invoice_id, cedula, reference on public.bold_payments
  for each row
  when (new.status = 'APPROVED')
  execute function public.auto_mark_payment_paid_from_bold();

create or replace function public.lookup_approved_bold_payments_by_cedula(p_cedula text)
returns table (
  invoice_id text,
  reference text,
  payment_link_id text,
  payment_method text,
  amount_display text,
  transaction_date text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text := regexp_replace(coalesce(p_cedula, ''), '[^0-9]', '', 'g');
begin
  if v_clean !~ '^[0-9]{5,15}$' then
    return;
  end if;

  return query
    select
      bp.invoice_id,
      bp.reference,
      bp.payment_link_id,
      bp.payment_method,
      bp.amount_display,
      coalesce(nullif(bp.transaction_date, ''), bp.updated_at::text) as transaction_date
    from public.bold_payments bp
    where bp.cedula = v_clean
      and bp.status = 'APPROVED'
    order by bp.updated_at desc;
end;
$$;

grant execute on function public.lookup_approved_bold_payments_by_cedula(text) to anon, authenticated;

alter table public.bold_payments enable row level security;

drop policy if exists "admin_all_bold_payments" on public.bold_payments;
create policy "admin_all_bold_payments"
  on public.bold_payments for all
  using (public.is_ulep_admin())
  with check (public.is_ulep_admin());

-- ============================================================================
-- REALTIME (actualizaciones en vivo para el Panel Administrativo)
-- ============================================================================
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'payments',
    'paz_y_salvos',
    'billing_settings',
    'pqrs_submissions',
    'empresa_submissions',
    'course_enrollments',
    'audit_logs',
    'bold_payments'
  ] loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;

