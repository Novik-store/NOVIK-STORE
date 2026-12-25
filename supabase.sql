-- =========================================
-- NØVIK STORE DATABASE
-- =========================================

create extension if not exists pgcrypto;

-- PROFILES

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'customer'
    check (role in ('customer', 'admin')),
  created_at timestamptz not null default now()
);

-- PRODUCTS

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text default '',
  price numeric(12,2) not null check (price >= 0),
  category text not null
    check (category in ('men', 'women', 'unisex')),
  image_url text default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ORDERS

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null
    check (char_length(customer_name) between 1 and 100),
  phone text not null
    check (char_length(phone) between 1 and 25),
  city text not null
    check (char_length(city) between 1 and 100),
  warehouse text not null
    check (char_length(warehouse) between 1 and 150),
  comment text default ''
    check (char_length(comment) <= 500),
  items jsonb not null
    check (jsonb_typeof(items) = 'array'),
  total numeric(12,2) not null check (total >= 0),
  status text not null default 'pending'
    check (status in (
      'pending',
      'confirmed',
      'shipped',
      'completed',
      'cancelled'
    )),
  created_at timestamptz not null default now()
);

-- ADMIN CHECK

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- AUTOMATIC PROFILE CREATION

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, role)
  values (new.id, 'customer')
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- ENABLE RLS

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;

-- REMOVE OLD POLICIES

drop policy if exists "Read own profile" on public.profiles;
drop policy if exists "Public read active products" on public.products;
drop policy if exists "Admins manage products" on public.products;
drop policy if exists "Customers create pending orders" on public.orders;
drop policy if exists "Admins read orders" on public.orders;
drop policy if exists "Admins update orders" on public.orders;

-- PROFILES

create policy "Read own profile"
on public.profiles
for select
to authenticated
using (id = (select auth.uid()) or public.is_admin());

-- PRODUCTS

create policy "Public read active products"
on public.products
for select
to anon, authenticated
using (is_active = true or public.is_admin());

create policy "Admins manage products"
on public.products
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- ORDERS

create policy "Customers create pending orders"
on public.orders
for insert
to anon, authenticated
with check (
  status = 'pending'
  and total >= 0
  and jsonb_typeof(items) = 'array'
  and jsonb_array_length(items) between 1 and 20
);

create policy "Admins read orders"
on public.orders
for select
to authenticated
using (public.is_admin());

create policy "Admins update orders"
on public.orders
for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- PERMISSIONS

grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;

grant insert on public.orders to anon, authenticated;
grant select, update on public.orders to authenticated;

grant select on public.profiles to authenticated;

-- =========================================
-- DEMO PRODUCTS
-- Replace these with real product data.
-- =========================================

insert into public.products
(name, description, price, category, image_url)
values
(
  'NØVIK Signature',
  'Аромат із виразним характером.',
  1499,
  'unisex',
  'https://images.unsplash.com/photo-1594035910387-fea47794261f?w=800'
),
(
  'NØVIK Noir',
  'Глибокий та елегантний аромат.',
  1699,
  'men',
  'https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?w=800'
),
(
  'NØVIK Rose',
  'Витончена композиція для особливих моментів.',
  1399,
  'women',
  'https://images.unsplash.com/photo-1541643600914-78b084683601?w=800'
),
(
  'NØVIK Essence',
  'Сучасний аромат на кожен день.',
  1599,
  'unisex',
  'https://images.unsplash.com/photo-1595425970377-c9703cf48b6d?w=800'
);
