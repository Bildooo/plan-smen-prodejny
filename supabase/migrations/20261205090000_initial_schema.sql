-- Independent schema for the four-store shift planner.
create table public.stores (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  color text not null default '#a6c5a9',
  sort_order integer not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.employees (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (length(trim(display_name)) > 0),
  color text not null default '#bfdbfe',
  auth_user_id uuid unique references auth.users(id) on delete set null,
  is_active boolean not null default true,
  is_readonly boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  store_id uuid not null references public.stores(id),
  shift_date date not null,
  start_time time not null default '10:00',
  end_time time not null default '22:00',
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shifts_end_after_start check (end_time > start_time),
  constraint shifts_employee_store_date_unique unique (employee_id, shift_date, store_id)
);

create index shifts_store_date_idx on public.shifts (store_id, shift_date);

create table public.worker_credentials_private (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  pin_salt text not null,
  pin_hash text not null,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create table public.worker_sessions_private (
  token_hash text primary key,
  employee_id uuid not null references public.employees(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.stores enable row level security;
alter table public.employees enable row level security;
alter table public.shifts enable row level security;
alter table public.worker_credentials_private enable row level security;
alter table public.worker_sessions_private enable row level security;

grant select, insert, update, delete on public.stores, public.employees, public.shifts to authenticated;
revoke all on public.worker_credentials_private, public.worker_sessions_private from anon, authenticated;

create policy "Authenticated users can view stores"
  on public.stores for select to authenticated using (true);
create policy "Admins can manage stores"
  on public.stores for all to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

create policy "Authenticated users can view employees"
  on public.employees for select to authenticated using (true);
create policy "Admins can manage employees"
  on public.employees for all to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

create policy "Authenticated users can view shifts"
  on public.shifts for select to authenticated using (true);
create policy "Admins can add shifts"
  on public.shifts for insert to authenticated
  with check ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
create policy "Admins can update shifts"
  on public.shifts for update to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
create policy "Admins can delete shifts"
  on public.shifts for delete to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

insert into public.stores (name, color, sort_order) values
  (U&'Zlatnictv\00ED', '#d9eddd', 10),
  ('Karlova Parfum', '#f5e1d7', 20),
  (U&'Mosteck\00E1', '#e4e0f3', 30),
  ('Melantrichova', '#f1e8c9', 40);

insert into public.employees (display_name, color) values
  ('Nadia', '#60A5FA'),
  ('Tatiana', '#4ADE80'),
  ('Dion', '#FB923C'),
  ('Mary', '#c4b8e9'),
  ('Maheen', '#e4c96f'),
  ('Neha', '#8eb8cf'),
  ('Leon', '#d68caf'),
  ('Halyna', '#9ccea7'),
  ('Khey', '#e8a181'),
  ('Natalie', '#a89de0'),
  ('Julie', '#c7ae70'),
  ('Nino', '#7db6ab'),
  ('Kanika', '#d68e86'),
  ('Sarp', '#9aaed1'),
  ('Robert', '#bfdbfe');
