-- Haram Journey ERP: Umrah Quotation + Finalized Client Package
-- Supabase > SQL Editor mein poora paste karke RUN karein. Purane tables tabdeel NAHI hote.
-- Dobara run karna bhi mehfooz hai.
begin;

create sequence if not exists public.hj_package_seq start 101;
create sequence if not exists public.hj_quote_seq start 1;

create table if not exists public.hj_quotations (
  id uuid primary key default gen_random_uuid(),
  package_id bigint not null unique default nextval('public.hj_package_seq'),
  status text not null default 'draft' check (status in ('draft','saved')),
  data jsonb not null default '{}',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- customer_id / booking_id ka type aap ke maujooda tables se liya jata hai
do $$
declare c text; b text;
begin
  select format_type(atttypid, atttypmod) into c from pg_attribute where attrelid='public.customers'::regclass and attname='id';
  select format_type(atttypid, atttypmod) into b from pg_attribute where attrelid='public.bookings'::regclass and attname='id';
  execute format($f$
    create table if not exists public.hj_client_packages (
      id uuid primary key default gen_random_uuid(),
      quotation_no text not null unique default ('HJ-' || lpad(nextval('public.hj_quote_seq')::text, 3, '0')),
      customer_id %s not null references public.customers(id),
      booking_id %s references public.bookings(id),
      quotation_id uuid not null references public.hj_quotations(id),
      status text not null default 'inquiry'
        check (status in ('inquiry','quotation_sent','under_discussion','finalized','cancelled')),
      data jsonb not null default '{}',
      final_doc jsonb,
      finalized_at timestamptz,
      created_by uuid default auth.uid(),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      deleted_at timestamptz
    )$f$, c, b);
end $$;

create or replace function public.hj_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- Final document sirf Finalized / Confirmed status par save ho sakta hai
create or replace function public.hj_guard_final() returns trigger language plpgsql as $$
begin
  if new.final_doc is not null and new.status <> 'finalized'
     and (tg_op = 'INSERT' or new.final_doc is distinct from old.final_doc) then
    raise exception 'Final document sirf Finalized / Confirmed booking ke liye save ho sakta hai';
  end if;
  if new.status = 'finalized' then new.finalized_at := coalesce(new.finalized_at, now()); end if;
  return new;
end $$;

drop trigger if exists hj_q_touch on public.hj_quotations;
create trigger hj_q_touch before update on public.hj_quotations for each row execute function public.hj_touch();
drop trigger if exists hj_c_touch on public.hj_client_packages;
create trigger hj_c_touch before update on public.hj_client_packages for each row execute function public.hj_touch();
drop trigger if exists hj_c_guard on public.hj_client_packages;
create trigger hj_c_guard before insert or update on public.hj_client_packages for each row execute function public.hj_guard_final();

-- Permissions: ERP ke "bookings" module wali permissions hi chalengi
create or replace function public.hj_can(act text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles p
    left join role_perms r on r.role::text = p.role::text and r.module::text = 'bookings'
    where p.id = auth.uid() and p.is_active
      and (p.role::text = 'super_admin' or case act
            when 'view' then r.can_view when 'create' then r.can_create
            when 'edit' then r.can_edit else r.can_delete end))
$$;

do $$
declare t text;
begin
  foreach t in array array['hj_quotations','hj_client_packages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists hj_sel on public.%I', t);
    execute format('drop policy if exists hj_ins on public.%I', t);
    execute format('drop policy if exists hj_upd on public.%I', t);
    execute format('create policy hj_sel on public.%I for select to authenticated using (public.hj_can(''view''))', t);
    execute format('create policy hj_ins on public.%I for insert to authenticated with check (public.hj_can(''create''))', t);
    -- delete = archive (deleted_at), is liye delete permission alag check hoti hai
    execute format('create policy hj_upd on public.%I for update to authenticated using (public.hj_can(''edit'') or public.hj_can(''delete'')) with check (public.hj_can(''edit'') or (deleted_at is not null and public.hj_can(''delete'')))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end $$;
grant usage on sequence public.hj_package_seq, public.hj_quote_seq to authenticated;
notify pgrst, 'reload schema';
commit;
