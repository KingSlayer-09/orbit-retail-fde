-- ============================================================================
-- Orbit Retail Support — Supabase PostgreSQL Schema & Row Level Security
-- Run this entire script once in your Supabase SQL Editor:
--   Dashboard -> SQL Editor -> New Query -> Paste -> Run
-- ============================================================================

-- 1. Helper extension for UUID generation (enabled by default in Supabase)
create extension if not exists pgcrypto;

-- 2. Custom enums (using CHECK constraints keeps migrations simple & readable)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  full_name text not null default '',
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.tickets (
  id text primary key check (id ~ '^ORB-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$'),
  user_id uuid not null references public.profiles (id) on delete cascade,
  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 80),
  customer_email text not null check (char_length(btrim(customer_email)) >= 3),
  order_id text check (order_id is null or char_length(order_id) <= 40),
  category text not null check (
    category in ('ORDER', 'DELIVERY', 'PAYMENT', 'RETURN_REFUND', 'PRODUCT', 'OTHER')
  ),
  subject text not null check (char_length(btrim(subject)) between 1 and 120),
  status text not null default 'OPEN' check (status in ('OPEN', 'IN_PROGRESS', 'RESOLVED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  first_response_at timestamptz,
  resolved_at timestamptz,
  ai_category text check (
    ai_category is null or ai_category in (
      'Account Security',
      'Product Safety',
      'Payment',
      'Refund',
      'Delivery',
      'Product Support',
      'Warranty',
      'Positive Feedback',
      'General Enquiry'
    )
  ),
  ai_priority text check (
    ai_priority is null or ai_priority in ('P0', 'P1', 'P2', 'P3')
  )
);

-- Migration helper for existing databases created before AI classification
alter table public.tickets
  add column if not exists ai_category text check (
    ai_category is null or ai_category in (
      'Account Security',
      'Product Safety',
      'Payment',
      'Refund',
      'Delivery',
      'Product Support',
      'Warranty',
      'Positive Feedback',
      'General Enquiry'
    )
  ),
  add column if not exists ai_priority text check (
    ai_priority is null or ai_priority in ('P0', 'P1', 'P2', 'P3')
  );

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id text not null references public.tickets (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  author text not null check (author in ('CUSTOMER', 'AGENT')),
  agent_name text check (agent_name is null or char_length(btrim(agent_name)) between 1 and 40),
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now()
);

-- Indexes for fast queue sorting, filtering, and user isolation
create index if not exists idx_tickets_user_updated on public.tickets (user_id, updated_at desc);
create index if not exists idx_tickets_status_created on public.tickets (status, created_at asc);
create index if not exists idx_tickets_first_response on public.tickets (first_response_at) where first_response_at is null;
create index if not exists idx_messages_ticket_created on public.messages (ticket_id, created_at asc);

-- 3. Role helper function (SECURITY DEFINER avoids recursive RLS reads)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- 4. Automatically create a profile row on signup; strictly lock admin role to admin@gmail.com
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  assigned_role text;
  initial_name text;
begin
  assigned_role := case
    when lower(coalesce(new.email, '')) = 'admin@gmail.com' then 'admin'
    else 'user'
  end;

  initial_name := left(
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(new.email, 'User'), '@', 1)),
    80
  );

  insert into public.profiles (id, email, full_name, role)
  values (new.id, lower(new.email), initial_name, assigned_role)
  on conflict (id) do update
    set email = excluded.email,
        role = case
          when lower(excluded.email) = 'admin@gmail.com' then 'admin'
          else public.profiles.role
        end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profiles in case users (including admin@gmail.com) signed up before running this script
insert into public.profiles (id, email, full_name, role)
select
  u.id,
  lower(u.email),
  left(
    coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(u.email, 'User'), '@', 1)),
    80
  ),
  case when lower(u.email) = 'admin@gmail.com' then 'admin' else 'user' end
from auth.users u
on conflict (id) do update
  set role = case
    when lower(excluded.email) = 'admin@gmail.com' then 'admin'
    else public.profiles.role
  end;

-- 5. Prevent users from escalating their own role or changing email directly
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_user = 'authenticated' then
    if new.role is distinct from old.role then
      raise exception 'Role cannot be modified by clients.';
    end if;
    if new.email is distinct from old.email then
      raise exception 'Email cannot be modified directly.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_role on public.profiles;
create trigger trg_protect_profile_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();

-- 6. Server-enforced ticket timestamps & status lifecycle on message insert
create or replace function public.handle_message_inserted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.author = 'AGENT' then
    update public.tickets
    set
      first_response_at = coalesce(first_response_at, new.created_at),
      status = case when status in ('OPEN', 'RESOLVED') then 'IN_PROGRESS' else status end,
      resolved_at = case when status = 'RESOLVED' then null else resolved_at end,
      updated_at = greatest(updated_at, new.created_at)
    where id = new.ticket_id;
  else
    update public.tickets
    set
      status = case when status = 'RESOLVED' then 'OPEN' else status end,
      resolved_at = case when status = 'RESOLVED' then null else resolved_at end,
      updated_at = greatest(updated_at, new.created_at)
    where id = new.ticket_id;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_message_inserted on public.messages;
create trigger trg_message_inserted
  after insert on public.messages
  for each row execute function public.handle_message_inserted();

-- 7. Keep updated_at & resolved_at consistent on direct ticket status changes
create or replace function public.handle_ticket_updated()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  if new.status = 'RESOLVED' and old.status is distinct from 'RESOLVED' then
    new.resolved_at := coalesce(new.resolved_at, now());
  elsif new.status <> 'RESOLVED' and old.status = 'RESOLVED' then
    new.resolved_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_ticket_updated on public.tickets;
create trigger trg_ticket_updated
  before update on public.tickets
  for each row execute function public.handle_ticket_updated();

-- 8. Protect immutable ticket columns from client tampering
create or replace function public.protect_ticket_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Immutable ticket fields cannot be changed.';
  end if;

  -- Non-admins may only reopen a RESOLVED ticket to OPEN (plus trigger-driven updated_at changes)
  if not public.is_admin() and current_user = 'authenticated' then
    if new.subject is distinct from old.subject
       or new.customer_name is distinct from old.customer_name
       or new.customer_email is distinct from old.customer_email
       or new.order_id is distinct from old.order_id
       or new.category is distinct from old.category
       or new.first_response_at is distinct from old.first_response_at then
      raise exception 'Only admins can edit ticket details.';
    end if;

    if new.status is distinct from old.status then
      if not (old.status = 'RESOLVED' and new.status = 'OPEN') then
        raise exception 'Customers can only reopen resolved tickets.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_ticket_columns on public.tickets;
create trigger trg_protect_ticket_columns
  before update on public.tickets
  for each row execute function public.protect_ticket_columns();

-- 9. Atomic ticket + initial message creation RPC (prevents orphan tickets without messages)
create or replace function public.create_ticket_with_message(
  p_customer_name text,
  p_order_id text,
  p_category text,
  p_subject text,
  p_description text
)
returns text
language plpgsql
security definer
  set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_id text;
  v_suffix text;
  v_bytes bytea;
  v_attempt int := 0;
  v_order text;
  v_i int;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select email into v_email from public.profiles where id = v_uid;
  if v_email is null then
    raise exception 'Profile not found for current user.';
  end if;

  v_order := nullif(btrim(coalesce(p_order_id, '')), '');

  loop
    v_attempt := v_attempt + 1;
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_suffix := '';
    for v_i in 0..5 loop
      v_suffix := v_suffix || substr(v_alphabet, (get_byte(v_bytes, v_i) % length(v_alphabet)) + 1, 1);
    end loop;
    v_id := 'ORB-' || v_suffix;
    exit when not exists (select 1 from public.tickets where id = v_id);
    if v_attempt >= 20 then
      raise exception 'Unable to generate a unique ticket ID. Please retry.';
    end if;
  end loop;

  insert into public.tickets (
    id, user_id, customer_name, customer_email, order_id, category, subject, status
  ) values (
    v_id,
    v_uid,
    btrim(p_customer_name),
    lower(btrim(v_email)),
    v_order,
    p_category,
    btrim(p_subject),
    'OPEN'
  );

  insert into public.messages (
    ticket_id, sender_id, author, body
  ) values (
    v_id,
    v_uid,
    'CUSTOMER',
    btrim(p_description)
  );

  return v_id;
end;
$$;

revoke all on function public.create_ticket_with_message(text, text, text, text, text) from public;
grant execute on function public.create_ticket_with_message(text, text, text, text, text) to authenticated;

-- 10. Enable Row Level Security (RLS) on every table
alter table public.profiles enable row level security;
alter table public.tickets enable row level security;
alter table public.messages enable row level security;

-- PROFILES policies
drop policy if exists "Users read own profile or admin reads all" on public.profiles;
create policy "Users read own profile or admin reads all"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists "Users update own profile name" on public.profiles;
create policy "Users update own profile name"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- TICKETS policies
drop policy if exists "Users read own tickets or admin reads all" on public.tickets;
create policy "Users read own tickets or admin reads all"
  on public.tickets for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "Users create own tickets" on public.tickets;
create policy "Users create own tickets"
  on public.tickets for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users reopen own resolved tickets or admin updates any" on public.tickets;
create policy "Users reopen own resolved tickets or admin updates any"
  on public.tickets for update
  to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (
    public.is_admin()
    or (user_id = auth.uid() and status = 'OPEN')
  );

-- MESSAGES policies
drop policy if exists "Users read own ticket messages or admin reads all" on public.messages;
create policy "Users read own ticket messages or admin reads all"
  on public.messages for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.tickets t
      where t.id = ticket_id
        and t.user_id = auth.uid()
    )
  );

drop policy if exists "Customers reply to own tickets as CUSTOMER" on public.messages;
create policy "Customers reply to own tickets as CUSTOMER"
  on public.messages for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and author = 'CUSTOMER'
    and agent_name is null
    and exists (
      select 1 from public.tickets t
      where t.id = ticket_id
        and t.user_id = auth.uid()
    )
  );

drop policy if exists "Admin replies to any ticket as AGENT" on public.messages;
create policy "Admin replies to any ticket as AGENT"
  on public.messages for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and author = 'AGENT'
    and public.is_admin()
  );

-- 11. Enable Realtime updates (safe if tables are already added)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tickets'
  ) then
    alter publication supabase_realtime add table public.tickets;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
exception
  when undefined_object then
    null;
end $$;

-- 12. Save AI classification results (owner on initial ticket triage, or admin anytime)
create or replace function public.save_ticket_classification(
  p_ticket_id text,
  p_category text,
  p_priority text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_existing_priority text;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  if p_category not in (
    'Account Security',
    'Product Safety',
    'Payment',
    'Refund',
    'Delivery',
    'Product Support',
    'Warranty',
    'Positive Feedback',
    'General Enquiry'
  ) then
    raise exception 'Invalid AI category.';
  end if;

  if p_priority not in ('P0', 'P1', 'P2', 'P3') then
    raise exception 'Invalid AI priority.';
  end if;

  select user_id, ai_priority
    into v_owner, v_existing_priority
  from public.tickets
  where id = upper(btrim(p_ticket_id));

  if v_owner is null then
    raise exception 'Ticket not found.';
  end if;

  if not public.is_admin() then
    if v_owner <> v_uid or v_existing_priority is not null then
      raise exception 'Only admins can update existing ticket classifications.';
    end if;
  end if;

  update public.tickets
  set ai_category = p_category,
      ai_priority = p_priority
  where id = upper(btrim(p_ticket_id));
end;
$$;

revoke all on function public.save_ticket_classification(text, text, text) from public;
grant execute on function public.save_ticket_classification(text, text, text) to authenticated;

