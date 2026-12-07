-- Carol Van Tracker - Live GPS Table, RLS Policies, and Realtime Setup
-- Run in Supabase Dashboard -> SQL Editor.
-- Safe to re-run: checks for existing tables/publication membership and replaces policies idempotently.

-- 1. Authorized driver/device mapping (restricts GPS writes to the assigned driver account)
create table if not exists public.authorized_trackers (
    user_id uuid primary key references auth.users (id) on delete cascade,
    van_id text not null unique,
    created_at timestamptz not null default now()
);

alter table public.authorized_trackers enable row level security;

drop policy if exists "Tracker can view own authorization" on public.authorized_trackers;
create policy "Tracker can view own authorization"
    on public.authorized_trackers
    for select
    to authenticated
    using (auth.uid() = user_id);

-- 2. Latest live van location (single row per van_id via UPSERT)
create table if not exists public.van_locations (
    van_id text primary key,
    latitude double precision not null check (latitude between -90 and 90),
    longitude double precision not null check (longitude between -180 and 180),
    accuracy double precision not null check (accuracy > 0),
    speed double precision check (speed is null or speed >= 0),
    updated_at timestamptz not null default now()
);

alter table public.van_locations enable row level security;

drop policy if exists "Public can read van locations" on public.van_locations;
create policy "Public can read van locations"
    on public.van_locations
    for select
    to anon, authenticated
    using (true);

drop policy if exists "Assigned driver can insert van location" on public.van_locations;
create policy "Assigned driver can insert van location"
    on public.van_locations
    for insert
    to authenticated
    with check (
        exists (
            select 1
            from public.authorized_trackers t
            where t.user_id = auth.uid()
              and t.van_id = van_locations.van_id
        )
    );

drop policy if exists "Assigned driver can update van location" on public.van_locations;
create policy "Assigned driver can update van location"
    on public.van_locations
    for update
    to authenticated
    using (
        exists (
            select 1
            from public.authorized_trackers t
            where t.user_id = auth.uid()
              and t.van_id = van_locations.van_id
        )
    )
    with check (
        exists (
            select 1
            from public.authorized_trackers t
            where t.user_id = auth.uid()
              and t.van_id = van_locations.van_id
        )
    );

-- 3. Enable Supabase Realtime on public.van_locations (idempotent)
do $$
begin
    if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'van_locations'
    ) then
        alter publication supabase_realtime add table public.van_locations;
    end if;
end
$$;

-- 4. Assign the driver Supabase Auth user to 'christmas-carol-van' (run once after creating the user):
-- insert into public.authorized_trackers (user_id, van_id)
-- values ('YOUR-DRIVER-AUTH-USER-UUID', 'christmas-carol-van')
-- on conflict (van_id) do update set user_id = excluded.user_id;
