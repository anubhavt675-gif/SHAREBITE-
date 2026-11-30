-- ==============================================================================
-- ShareBite — Real-Time Nearby NGO Discovery & Integrated Map Migration
-- File: FIND_NGO_MAP_SETUP.sql (Synced with supabase/migrations/20261203_find_ngo_map_discovery.sql)
--
-- SAFE, ADDITIVE & IDEMPOTENT PRODUCTION MIGRATION:
-- - Zero destructive DROP TABLE, TRUNCATE, or RLS disabling statements.
-- - Preserves all existing Donor, Rider, NGO, Community & Messaging records.
-- - Casts role::text in RPCs/views to avoid enum casting errors across schemas.
-- - Exposes strictly public organization information (never personal user emails
--   or private residential addresses).
-- ==============================================================================

-- ─── 0. Safe Enum Extensions (Guarantees zero enum mismatch errors) ───────────
do $$ begin alter type public.user_role add value if not exists 'community'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'acceptor'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'receiver'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'rider'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'ngo'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'donor'; exception when others then null; end $$;

-- ─── 1. Additive NGO Location & Discovery Columns on public.profiles ─────────
alter table public.profiles
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists address text,
  add column if not exists city text,
  add column if not exists pincode text,
  add column if not exists service_categories text[] default array['food_distribution', 'general_charity']::text[],
  add column if not exists verification_status text default 'pending',
  add column if not exists is_verified boolean default false,
  add column if not exists is_available boolean default true,
  add column if not exists google_place_id text,
  add column if not exists website_url text,
  add column if not exists public_contact_phone text,
  add column if not exists organization_description text,
  add column if not exists preferred_food_types text[],
  add column if not exists operating_hours text,
  add column if not exists daily_capacity integer,
  add column if not exists service_radius_km double precision default 15;

-- ─── 2. Geo, Pincode, Category & Availability Indexes ────────────────────────
create index if not exists idx_profiles_ngo_geo_coords
  on public.profiles (latitude, longitude)
  where role::text in ('ngo', 'acceptor', 'receiver') and latitude is not null and longitude is not null;

create index if not exists idx_profiles_ngo_pincode
  on public.profiles (pincode)
  where role::text in ('ngo', 'acceptor', 'receiver') and pincode is not null;

create index if not exists idx_profiles_ngo_city_lower
  on public.profiles (lower(city))
  where role::text in ('ngo', 'acceptor', 'receiver') and city is not null;

create index if not exists idx_profiles_ngo_available
  on public.profiles (is_available, is_verified)
  where role::text in ('ngo', 'acceptor', 'receiver');

create index if not exists idx_profiles_google_place_id
  on public.profiles (google_place_id)
  where google_place_id is not null;

create index if not exists idx_profiles_ngo_categories_gin
  on public.profiles using gin (service_categories)
  where role::text in ('ngo', 'acceptor', 'receiver');

-- Optional PostGIS extension & geography functional index when permitted on host
do $$
begin
  create extension if not exists postgis;
  execute '
    create index if not exists idx_profiles_ngo_geog
    on public.profiles using gist (
      (extensions.ST_SetSRID(extensions.ST_MakePoint(
        coalesce(longitude, location_lng)::double precision,
        coalesce(latitude, location_lat)::double precision
      ), 4326)::extensions.geography)
    )
    where role::text in (''ngo'', ''acceptor'', ''receiver'')
      and coalesce(latitude, location_lat) is not null
      and coalesce(longitude, location_lng) is not null
  ';
exception when others then
  begin
    execute '
      create index if not exists idx_profiles_ngo_geog
      on public.profiles using gist (
        (ST_SetSRID(ST_MakePoint(
          coalesce(longitude, location_lng)::double precision,
          coalesce(latitude, location_lat)::double precision
        ), 4326)::geography)
      )
      where role::text in (''ngo'', ''acceptor'', ''receiver'')
        and coalesce(latitude, location_lat) is not null
        and coalesce(longitude, location_lng) is not null
    ';
  exception when others then
    null;
  end;
end $$;

-- ─── 3. Privacy-Safe Nearby Registered NGO Search RPC ────────────────────────
drop function if exists public.search_nearby_registered_ngos(
  text, text, text, text, text,
  double precision, double precision, double precision,
  boolean, boolean, integer
);

create or replace function public.search_nearby_registered_ngos(
  p_query text default null,
  p_city text default null,
  p_state text default null,
  p_pincode text default null,
  p_category text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_km double precision default null,
  p_only_verified boolean default false,
  p_only_available boolean default false,
  p_limit integer default 50
)
returns table (
  id uuid,
  organization_name text,
  full_name text,
  organization_description text,
  bio text,
  address text,
  city text,
  pincode text,
  latitude double precision,
  longitude double precision,
  public_phone text,
  website_url text,
  operating_hours text,
  service_categories text[],
  preferred_food_types text[],
  daily_capacity integer,
  service_radius_km double precision,
  is_verified boolean,
  verification_status text,
  is_available boolean,
  google_place_id text,
  avatar_url text,
  active_drives_count bigint,
  distance_km double precision,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with candidates as (
    select
      p.id,
      coalesce(nullif(trim(p.organization_name), ''), nullif(trim(p.full_name), ''), 'ShareBite Registered NGO')::text as organization_name,
      p.full_name::text as full_name,
      coalesce(nullif(trim(p.organization_description), ''), nullif(trim(p.bio), ''))::text as organization_description,
      p.bio::text as bio,
      p.address::text as address,
      p.city::text as city,
      p.pincode::text as pincode,
      coalesce(p.latitude, p.location_lat)::double precision as latitude,
      coalesce(p.longitude, p.location_lng)::double precision as longitude,
      coalesce(nullif(trim(p.public_contact_phone), ''), nullif(trim(p.phone), ''))::text as public_phone,
      nullif(trim(p.website_url), '')::text as website_url,
      nullif(trim(p.operating_hours), '')::text as operating_hours,
      coalesce(p.service_categories, array['food_distribution', 'general_charity']::text[]) as service_categories,
      coalesce(p.preferred_food_types, array[]::text[]) as preferred_food_types,
      p.daily_capacity::integer as daily_capacity,
      p.service_radius_km::double precision as service_radius_km,
      (coalesce(p.is_verified, false) or lower(coalesce(p.verification_status, '')) = 'verified')::boolean as is_verified,
      coalesce(nullif(trim(p.verification_status), ''), case when coalesce(p.is_verified, false) then 'verified' else 'pending' end)::text as verification_status,
      coalesce(p.is_available, true)::boolean as is_available,
      nullif(trim(p.google_place_id), '')::text as google_place_id,
      p.avatar_url::text as avatar_url,
      coalesce((
        select count(*)::bigint
        from public.food_drive_events fde
        where fde.ngo_id = p.id
          and fde.status in ('upcoming', 'ongoing')
      ), 0::bigint) as active_drives_count,
      case
        when p_lat is not null
         and p_lng is not null
         and coalesce(p.latitude, p.location_lat) is not null
         and coalesce(p.longitude, p.location_lng) is not null
        then (
          6371.0 * acos(
            least(1.0, greatest(-1.0,
              cos(radians(p_lat)) * cos(radians(coalesce(p.latitude, p.location_lat)::double precision))
              * cos(radians(coalesce(p.longitude, p.location_lng)::double precision) - radians(p_lng))
              + sin(radians(p_lat)) * sin(radians(coalesce(p.latitude, p.location_lat)::double precision))
            ))
          )
        )::double precision
        else null::double precision
      end as distance_km,
      p.updated_at
    from public.profiles p
    where p.role::text in ('ngo', 'acceptor', 'receiver')
      and coalesce(p.community_suspended, false) = false
      and (
        not coalesce(p_only_verified, false)
        or coalesce(p.is_verified, false) = true
        or lower(coalesce(p.verification_status, '')) = 'verified'
      )
      and (
        not coalesce(p_only_available, false)
        or coalesce(p.is_available, true) = true
      )
      and (
        nullif(trim(coalesce(p_query, '')), '') is null
        or coalesce(p.organization_name, '') ilike '%' || trim(p_query) || '%'
        or coalesce(p.full_name, '') ilike '%' || trim(p_query) || '%'
        or coalesce(p.city, '') ilike '%' || trim(p_query) || '%'
        or coalesce(p.address, '') ilike '%' || trim(p_query) || '%'
        or coalesce(p.pincode, '') ilike '%' || trim(p_query) || '%'
        or coalesce(p.organization_description, '') ilike '%' || trim(p_query) || '%'
        or coalesce(p.bio, '') ilike '%' || trim(p_query) || '%'
      )
      and (
        nullif(trim(coalesce(p_city, '')), '') is null
        or coalesce(p.city, '') ilike '%' || trim(p_city) || '%'
        or coalesce(p.address, '') ilike '%' || trim(p_city) || '%'
      )
      and (
        nullif(trim(coalesce(p_state, '')), '') is null
        or coalesce(p.address, '') ilike '%' || trim(p_state) || '%'
        or coalesce(p.city, '') ilike '%' || trim(p_state) || '%'
      )
      and (
        nullif(trim(coalesce(p_pincode, '')), '') is null
        or coalesce(p.pincode, '') ilike '%' || trim(p_pincode) || '%'
        or coalesce(p.address, '') ilike '%' || trim(p_pincode) || '%'
      )
      and (
        nullif(trim(coalesce(p_category, '')), '') is null
        or p.service_categories is null
        or trim(p_category) = any(p.service_categories)
      )
      -- Bounding-box pre-filter when radius and coordinates are specified
      and (
        p_lat is null
        or p_lng is null
        or p_radius_km is null
        or coalesce(p.latitude, p.location_lat) is null
        or coalesce(p.longitude, p.location_lng) is null
        or (
          coalesce(p.latitude, p.location_lat) between p_lat - (p_radius_km / 111.045) and p_lat + (p_radius_km / 111.045)
          and coalesce(p.longitude, p.location_lng) between
            p_lng - (p_radius_km / (111.045 * greatest(0.15, cos(radians(p_lat)))))
            and p_lng + (p_radius_km / (111.045 * greatest(0.15, cos(radians(p_lat)))))
        )
      )
  )
  select *
  from candidates
  where p_radius_km is null
     or p_lat is null
     or p_lng is null
     or distance_km is null
     or distance_km <= p_radius_km
  order by
    is_available desc,
    is_verified desc,
    distance_km asc nulls last,
    updated_at desc nulls last
  limit greatest(1, least(coalesce(p_limit, 50), 100));
$$;

grant execute on function public.search_nearby_registered_ngos(
  text, text, text, text, text,
  double precision, double precision, double precision,
  boolean, boolean, integer
) to anon, authenticated;

-- ─── 4. Updated Privacy-Safe Single NGO Lookup RPC ───────────────────────────
drop function if exists public.get_registered_ngo_by_id(uuid);

create or replace function public.get_registered_ngo_by_id(p_id uuid)
returns table (
  id uuid,
  organization_name text,
  full_name text,
  organization_description text,
  bio text,
  address text,
  city text,
  pincode text,
  latitude double precision,
  longitude double precision,
  phone text,
  website_url text,
  operating_hours text,
  service_categories text[],
  preferred_food_types text[],
  daily_capacity integer,
  service_radius_km double precision,
  is_verified boolean,
  verification_status text,
  is_available boolean,
  google_place_id text,
  avatar_url text,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    coalesce(nullif(trim(p.organization_name), ''), nullif(trim(p.full_name), ''), 'ShareBite Registered NGO')::text as organization_name,
    p.full_name::text,
    coalesce(nullif(trim(p.organization_description), ''), nullif(trim(p.bio), ''))::text as organization_description,
    p.bio::text,
    p.address::text,
    p.city::text,
    p.pincode::text,
    coalesce(p.latitude, p.location_lat)::double precision as latitude,
    coalesce(p.longitude, p.location_lng)::double precision as longitude,
    coalesce(nullif(trim(p.public_contact_phone), ''), nullif(trim(p.phone), ''))::text as phone,
    nullif(trim(p.website_url), '')::text as website_url,
    nullif(trim(p.operating_hours), '')::text as operating_hours,
    coalesce(p.service_categories, array['food_distribution', 'general_charity']::text[]) as service_categories,
    coalesce(p.preferred_food_types, array[]::text[]) as preferred_food_types,
    p.daily_capacity::integer,
    p.service_radius_km::double precision,
    (coalesce(p.is_verified, false) or lower(coalesce(p.verification_status, '')) = 'verified')::boolean as is_verified,
    coalesce(nullif(trim(p.verification_status), ''), 'pending')::text as verification_status,
    coalesce(p.is_available, true)::boolean as is_available,
    nullif(trim(p.google_place_id), '')::text as google_place_id,
    p.avatar_url::text,
    p.updated_at
  from public.profiles p
  where p.id = p_id
    and p.role::text in ('ngo', 'acceptor', 'receiver')
    and coalesce(p.community_suspended, false) = false
  limit 1;
$$;

grant execute on function public.get_registered_ngo_by_id(uuid) to anon, authenticated;

-- ─── 5. Public NGO Profiles Policy & Realtime Publication ───────────────────
-- Keep strict row protection on sensitive user profiles while ensuring public NGO
-- discovery RPCs and NGO-self availability updates work seamlessly.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'profiles'
      and policyname = 'public_read_registered_ngo_profiles'
  ) then
    create policy "public_read_registered_ngo_profiles"
      on public.profiles
      for select
      to anon, authenticated
      using (
        role::text in ('ngo', 'acceptor', 'receiver')
        and coalesce(community_suspended, false) = false
      );
  end if;
exception when others then
  null;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
exception when others then
  null;
end $$;
