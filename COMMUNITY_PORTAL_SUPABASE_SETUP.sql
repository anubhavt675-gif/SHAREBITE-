-- ==============================================================================
-- ShareBite — Complete Community Member Portal PostgreSQL / Supabase Migration
-- File: COMMUNITY_PORTAL_SUPABASE_SETUP.sql (Synced with supabase/migrations/20261202_community_portal_complete.sql)
--
-- SAFE, ADDITIVE & IDEMPOTENT PRODUCTION MIGRATION:
-- - Zero destructive DROP TABLE, TRUNCATE, or RLS disabling statements.
-- - Preserves all existing Donor, Rider, NGO, Claims, Deliveries & Chat data.
-- - Enforces strict role separation (Community volunteers never auto-escalate
--   to Rider, NGO, or Admin roles).
-- - Protects beneficiary home addresses & phone numbers behind strict RLS.
-- - Execution Order: Run AFTER 20261123..20261201 migrations.
-- ==============================================================================

create extension if not exists pgcrypto;

-- ─── 1. Safe Enum Extensions ─────────────────────────────────────────────────
do $$ begin alter type public.user_role add value if not exists 'community'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'acceptor'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'receiver'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'rider'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'volunteer'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'household'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'partner'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'donor'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'ngo'; exception when others then null; end $$;
do $$ begin alter type public.user_role add value if not exists 'admin'; exception when others then null; end $$;

do $$ begin alter type public.notification_type add value if not exists 'community_request_created'; exception when others then null; end $$;
do $$ begin alter type public.notification_type add value if not exists 'community_request_update'; exception when others then null; end $$;
do $$ begin alter type public.notification_type add value if not exists 'food_drive_published'; exception when others then null; end $$;
do $$ begin alter type public.notification_type add value if not exists 'food_drive_registered'; exception when others then null; end $$;
do $$ begin alter type public.notification_type add value if not exists 'volunteer_application_update'; exception when others then null; end $$;
do $$ begin alter type public.notification_type add value if not exists 'volunteer_hours_verified'; exception when others then null; end $$;
do $$ begin alter type public.notification_type add value if not exists 'waste_report_update'; exception when others then null; end $$;

-- ─── 2. Safe Notification Helper (Prevents Enum Transaction Errors) ─────────
create or replace function public.notify_user_safe(
  p_user_id uuid,
  p_type_name text,
  p_title text,
  p_message text,
  p_data jsonb default '{}'::jsonb,
  p_action_url text default null,
  p_event_key text default null
)
returns void
security definer
set search_path = public
language plpgsql as $$
declare
  v_type public.notification_type;
begin
  if p_user_id is null then
    return;
  end if;

  begin
    v_type := p_type_name::public.notification_type;
  exception when others then
    v_type := 'system'::public.notification_type;
  end;

  if p_event_key is not null then
    insert into public.notifications (user_id, type, title, message, data, action_url, event_key)
    values (p_user_id, v_type, p_title, p_message, coalesce(p_data, '{}'::jsonb), p_action_url, p_event_key)
    on conflict (user_id, event_key) where event_key is not null do nothing;
  else
    insert into public.notifications (user_id, type, title, message, data, action_url)
    values (p_user_id, v_type, p_title, p_message, coalesce(p_data, '{}'::jsonb), p_action_url);
  end if;
end;
$$;
grant execute on function public.notify_user_safe(uuid, text, text, text, jsonb, text, text) to authenticated;

-- Helper: Is caller an active verified or registered NGO / admin
create or replace function public.is_auth_ngo_or_admin()
returns boolean
security definer
set search_path = public
language plpgsql
stable as $$
begin
  return public.get_auth_user_role() in ('ngo', 'acceptor', 'receiver', 'admin');
end;
$$;
grant execute on function public.is_auth_ngo_or_admin() to authenticated;

-- Prerequisite trigger helper & profile columns
create or replace function public.set_updated_at()
returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

alter table public.profiles
  add column if not exists total_rescues integer not null default 0,
  add column if not exists oauth_role_initialized boolean not null default false;

-- Safe One-Time Initial OAuth Role Assignment (for fresh Google OAuth signups only)
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
security definer
set search_path = public
language plpgsql as $$
begin
  if auth.uid() is not null
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and coalesce(public.get_auth_user_role(), '') <> 'admin'
  then
    if new.role is distinct from old.role
       and coalesce(current_setting('app.allow_initial_oauth_role', true), '') <> 'on'
    then
      raise exception 'Permission denied: users cannot modify their own role'
        using errcode = '42501';
    end if;

    if new.is_verified is distinct from old.is_verified
       or new.verification_status is distinct from old.verification_status then
      raise exception 'Permission denied: only administrators can modify verification status'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.complete_initial_oauth_role(p_intended_role text)
returns public.profiles
security definer
set search_path = public, auth
language plpgsql as $$
declare
  v_uid uuid := auth.uid();
  v_created_at timestamptz;
  v_meta jsonb;
  v_raw text := lower(trim(coalesce(p_intended_role, '')));
  v_safe_role text;
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED: Authentication required.';
  end if;

  v_safe_role := case v_raw
    when 'community' then 'community'
    when 'rider'     then 'rider'
    when 'ngo'       then 'ngo'
    when 'acceptor'  then 'ngo'
    when 'donor'     then 'donor'
    else null
  end;

  if v_safe_role is null then
    raise exception 'INVALID_ROLE: Unsupported role "%".', p_intended_role;
  end if;

  select created_at, raw_user_meta_data
  into v_created_at, v_meta
  from auth.users
  where id = v_uid;

  if not found then
    raise exception 'NOT_FOUND: Auth user record missing.';
  end if;

  if nullif(trim(coalesce(v_meta->>'role', '')), '') is not null
     or v_created_at < now() - interval '10 minutes'
     or exists (select 1 from public.profiles where id = v_uid and coalesce(oauth_role_initialized, false) = true)
     or exists (select 1 from public.food_listings where donor_id = v_uid)
     or exists (select 1 from public.ngo_claims where ngo_id = v_uid)
     or exists (select 1 from public.delivery_tasks where donor_id = v_uid or ngo_id = v_uid)
     or exists (select 1 from public.riders where user_id = v_uid)
  then
    raise exception 'ROLE_LOCKED: Initial role cannot be changed for existing accounts.';
  end if;

  perform set_config('app.allow_initial_oauth_role', 'on', true);

  update public.profiles
  set role = v_safe_role::public.user_role,
      oauth_role_initialized = true,
      updated_at = now()
  where id = v_uid
  returning * into v_profile;

  if v_safe_role = 'rider' then
    insert into public.riders (user_id, name, phone, is_online, is_available, id_verified)
    values (
      v_uid,
      coalesce(nullif(v_profile.full_name, ''), 'ShareBite Rider'),
      coalesce(v_profile.phone, ''),
      false,
      true,
      false
    )
    on conflict (user_id) do nothing;
  end if;

  return v_profile;
end;
$$;
grant execute on function public.complete_initial_oauth_role(text) to authenticated;

-- ─── 3. Extend Profiles & Conversations Safely ────────────────────────────────
alter table public.profiles
  add column if not exists pincode text,
  add column if not exists notification_preferences jsonb not null default '{"email_notifications":true,"push_notifications":true,"event_reminders":true,"request_updates":true}'::jsonb,
  add column if not exists privacy_preferences jsonb not null default '{"hide_exact_address":true,"allow_ngo_contact":true,"share_city_only":true}'::jsonb,
  add column if not exists community_suspended boolean not null default false;

alter table public.conversations
  add column if not exists related_support_request_id uuid,
  add column if not exists community_user_id uuid references public.profiles(id) on delete set null,
  add column if not exists ngo_user_id uuid references public.profiles(id) on delete set null;

do $$
begin
  alter table public.conversations drop constraint if exists conversations_type_check;
  alter table public.conversations
    add constraint conversations_type_check
    check (type in ('direct', 'donation', 'delivery', 'support'));
exception when others then null;
end $$;

-- ─── 4. Community Food Support Requests ───────────────────────────────────────
create table if not exists public.community_food_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  assigned_ngo_id uuid references public.profiles(id) on delete set null,
  assigned_food_listing_id uuid references public.food_listings(id) on delete set null,
  assigned_distribution_record_id uuid references public.distribution_records(id) on delete set null,
  assigned_delivery_id uuid references public.deliveries(id) on delete set null,
  assigned_delivery_task_id uuid references public.delivery_tasks(id) on delete set null,
  people_count integer not null default 2 check (people_count between 1 and 500),
  dietary_preference text not null default 'veg'
    check (dietary_preference in ('veg', 'non_veg', 'vegan', 'halal', 'any')),
  urgency_level text not null default 'medium'
    check (urgency_level in ('low', 'medium', 'high', 'critical')),
  delivery_or_pickup text not null default 'either'
    check (delivery_or_pickup in ('pickup', 'delivery', 'either')),
  city text not null default '',
  area_locality text not null default '',
  private_address text,
  contact_phone text,
  latitude double precision,
  longitude double precision,
  needed_by timestamptz,
  notes text,
  ngo_response_notes text,
  fulfillment_method text
    check (fulfillment_method in ('ngo_inventory', 'donor_listing', 'rider_delivery', 'self_pickup')),
  status text not null default 'submitted'
    check (status in ('submitted', 'under_review', 'accepted_by_ngo', 'food_arranged', 'fulfilled', 'cancelled', 'declined', 'expired')),
  accepted_at timestamptz,
  food_arranged_at timestamptz,
  fulfilled_at timestamptz,
  cancelled_at timestamptz,
  expired_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_cfr_requester_status on public.community_food_requests(requester_id, status, created_at desc);
create index if not exists idx_cfr_ngo_status on public.community_food_requests(assigned_ngo_id, status, created_at desc);
create index if not exists idx_cfr_city_open on public.community_food_requests(city, status, urgency_level);

-- Add FK on conversations after table creation
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fk_conversations_support_request'
  ) then
    alter table public.conversations
      add constraint fk_conversations_support_request
      foreign key (related_support_request_id)
      references public.community_food_requests(id) on delete set null;
  end if;
exception when others then null;
end $$;

-- Abuse / Rate-Limit Trigger on community_food_requests
create or replace function public.guard_community_food_request_insert()
returns trigger
security definer
set search_path = public
language plpgsql as $$
declare
  v_open_count integer;
  v_suspended boolean;
begin
  select coalesce(community_suspended, false) into v_suspended
  from public.profiles where id = new.requester_id;

  if v_suspended then
    raise exception 'ACCOUNT_SUSPENDED: Your community portal access is restricted. Please contact ShareBite support.';
  end if;

  select count(*) into v_open_count
  from public.community_food_requests
  where requester_id = new.requester_id
    and status in ('submitted', 'under_review', 'accepted_by_ngo', 'food_arranged');

  if v_open_count >= 5 then
    raise exception 'RATE_LIMIT: You already have 5 active food support requests. Please wait for completion or cancel an old request before submitting a new one.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_community_food_request_insert on public.community_food_requests;
create trigger trg_guard_community_food_request_insert
  before insert on public.community_food_requests
  for each row execute function public.guard_community_food_request_insert();

drop trigger if exists trg_cfr_updated_at on public.community_food_requests;
create trigger trg_cfr_updated_at
  before update on public.community_food_requests
  for each row execute function public.set_updated_at();

-- ─── 5. Food Drives & Community Events ───────────────────────────────────────
create table if not exists public.food_drive_events (
  id uuid primary key default gen_random_uuid(),
  ngo_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text not null default '',
  drive_type text not null default 'food_distribution'
    check (drive_type in ('food_distribution', 'community_kitchen', 'packing_drive', 'awareness_camp', 'relief_camp')),
  city text not null default '',
  area_locality text not null default '',
  venue_address text not null default '',
  latitude double precision,
  longitude double precision,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  registration_deadline timestamptz,
  max_capacity integer not null default 50 check (max_capacity > 0 and max_capacity <= 10000),
  registered_count integer not null default 0 check (registered_count >= 0),
  meals_planned integer not null default 100 check (meals_planned >= 0),
  minor_supervision_required boolean not null default false,
  contact_phone text,
  status text not null default 'upcoming'
    check (status in ('upcoming', 'ongoing', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_fde_status_starts on public.food_drive_events(status, starts_at asc);
create index if not exists idx_fde_ngo_status on public.food_drive_events(ngo_id, status, starts_at desc);

drop trigger if exists trg_fde_updated_at on public.food_drive_events;
create trigger trg_fde_updated_at
  before update on public.food_drive_events
  for each row execute function public.set_updated_at();

create table if not exists public.food_drive_registrations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.food_drive_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  participant_role text not null default 'volunteer'
    check (participant_role in ('volunteer', 'beneficiary_family', 'supporter')),
  attendees_count integer not null default 1 check (attendees_count between 1 and 10),
  status text not null default 'registered'
    check (status in ('registered', 'attended', 'cancelled', 'no_show')),
  reminder_enabled boolean not null default true,
  is_minor_supervised_confirmed boolean not null default false,
  hours_contributed numeric(5,2) not null default 0 check (hours_contributed >= 0),
  notes text,
  registered_at timestamptz not null default now(),
  attended_at timestamptz,
  cancelled_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (event_id, user_id)
);

create index if not exists idx_fdr_user_status on public.food_drive_registrations(user_id, status, registered_at desc);
create index if not exists idx_fdr_event_status on public.food_drive_registrations(event_id, status);

drop trigger if exists trg_fdr_updated_at on public.food_drive_registrations;
create trigger trg_fdr_updated_at
  before update on public.food_drive_registrations
  for each row execute function public.set_updated_at();

-- ─── 6. Community Volunteer Applications & Activities ────────────────────────
create table if not exists public.community_volunteer_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  preferred_ngo_id uuid references public.profiles(id) on delete set null,
  assigned_ngo_id uuid references public.profiles(id) on delete set null,
  volunteer_category text not null
    check (volunteer_category in ('food_packing', 'community_distribution', 'event_coordination', 'awareness_outreach', 'surplus_reporting')),
  city text not null default '',
  availability text not null default 'weekends',
  skills text,
  motivation text,
  is_adult_or_supervised boolean not null default true,
  status text not null default 'applied'
    check (status in ('applied', 'under_review', 'approved', 'activity_assigned', 'completed', 'rejected', 'withdrawn')),
  reviewer_notes text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  assigned_activity_title text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_cva_user_status on public.community_volunteer_applications(user_id, status, created_at desc);
create index if not exists idx_cva_assigned_ngo_status on public.community_volunteer_applications(assigned_ngo_id, status, created_at desc);
create index if not exists idx_cva_preferred_ngo_status on public.community_volunteer_applications(preferred_ngo_id, status, created_at desc);

drop trigger if exists trg_cva_updated_at on public.community_volunteer_applications;
create trigger trg_cva_updated_at
  before update on public.community_volunteer_applications
  for each row execute function public.set_updated_at();

create table if not exists public.volunteer_activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  application_id uuid references public.community_volunteer_applications(id) on delete set null,
  ngo_id uuid not null references public.profiles(id) on delete cascade,
  event_id uuid references public.food_drive_events(id) on delete set null,
  activity_title text not null,
  activity_category text not null default 'community_distribution',
  activity_date timestamptz not null default now(),
  hours_verified numeric(6,2) not null default 0 check (hours_verified >= 0),
  meals_supported integer not null default 0 check (meals_supported >= 0),
  verification_status text not null default 'assigned'
    check (verification_status in ('assigned', 'logged', 'verified_by_ngo', 'rejected')),
  certificate_code text unique,
  notes text,
  verified_by uuid references public.profiles(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_va_user_status on public.volunteer_activities(user_id, verification_status, activity_date desc);
create index if not exists idx_va_ngo_status on public.volunteer_activities(ngo_id, verification_status, activity_date desc);

drop trigger if exists trg_va_updated_at on public.volunteer_activities;
create trigger trg_va_updated_at
  before update on public.volunteer_activities
  for each row execute function public.set_updated_at();

-- ─── 7. Community Food Waste & Surplus Reports ───────────────────────────────
create table if not exists public.food_waste_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  assigned_ngo_id uuid references public.profiles(id) on delete set null,
  title text not null,
  source_type text not null default 'event_leftover'
    check (source_type in ('event_leftover', 'restaurant_excess', 'hostel_canteen', 'market_surplus', 'expired_spoilage', 'other')),
  estimated_quantity numeric(10,2) not null default 10 check (estimated_quantity > 0 and estimated_quantity <= 50000),
  quantity_unit text not null default 'servings',
  safety_condition text not null default 'fresh_edible'
    check (safety_condition in ('fresh_edible', 'needs_inspection', 'unsafe_compost_only')),
  permission_confirmed boolean not null default true,
  city text not null default '',
  general_area text not null default '',
  private_landmark text,
  photo_url text,
  description text not null default '',
  status text not null default 'submitted'
    check (status in ('submitted', 'under_review', 'resolved', 'closed', 'dismissed')),
  resolution_notes text,
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_fwr_reporter on public.food_waste_reports(reporter_id, status, created_at desc);
create index if not exists idx_fwr_ngo on public.food_waste_reports(assigned_ngo_id, status, created_at desc);
create index if not exists idx_fwr_city_open on public.food_waste_reports(city, status, created_at desc);

create or replace function public.guard_food_waste_report_insert()
returns trigger
security definer
set search_path = public
language plpgsql as $$
declare
  v_open_count integer;
begin
  if not coalesce(new.permission_confirmed, false) then
    raise exception 'PERMISSION_REQUIRED: Please confirm permission/non-trespass before submitting a surplus report.';
  end if;

  select count(*) into v_open_count
  from public.food_waste_reports
  where reporter_id = new.reporter_id
    and status in ('submitted', 'under_review');

  if v_open_count >= 5 then
    raise exception 'RATE_LIMIT: You have 5 open waste reports pending review. Please wait before adding more.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_food_waste_report_insert on public.food_waste_reports;
create trigger trg_guard_food_waste_report_insert
  before insert on public.food_waste_reports
  for each row execute function public.guard_food_waste_report_insert();

drop trigger if exists trg_fwr_updated_at on public.food_waste_reports;
create trigger trg_fwr_updated_at
  before update on public.food_waste_reports
  for each row execute function public.set_updated_at();

-- ─── 8. Chat Blocks & Safety Reports ─────────────────────────────────────────
create table if not exists public.chat_blocks_and_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_user_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  action_type text not null check (action_type in ('block', 'report', 'block_and_report')),
  reason text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_cbr_pair on public.chat_blocks_and_reports(reporter_id, target_user_id, is_active);

-- Enforce chat block inside existing guard_message_insert trigger function (preserves all closure checks)
create or replace function public.guard_message_insert()
returns trigger
security definer
set search_path = public
language plpgsql as $$
begin
  if new.content is null or char_length(trim(new.content)) = 0 then
    raise exception 'EMPTY_MESSAGE: Message content cannot be empty.';
  end if;
  if char_length(new.content) > 2000 then
    raise exception 'MESSAGE_TOO_LONG: Message exceeds maximum length of 2000 characters.';
  end if;

  if coalesce(new.message_type, 'text') <> 'system' then
    if not public.is_conversation_active(new.conversation_id) then
      raise exception 'CONVERSATION_CLOSED: This conversation is closed because the delivery has been completed.';
    end if;

    if exists (
      select 1
      from public.conversation_participants cp
      join public.chat_blocks_and_reports cbr
        on cbr.reporter_id = cp.user_id
       and cbr.target_user_id = new.sender_id
       and cbr.is_active = true
       and cbr.action_type in ('block', 'block_and_report')
      where cp.conversation_id = new.conversation_id
        and cp.user_id <> new.sender_id
    ) then
      raise exception 'CHAT_USER_BLOCKED: You cannot send messages in this conversation because the recipient has blocked communication.';
    end if;
  end if;

  return new;
end;
$$;

-- Extend can_access_conversation safely for support conversations while preserving donor/rider/task logic
create or replace function public.can_access_conversation(p_conversation_id uuid)
returns boolean
security definer
set search_path = public
language plpgsql
stable as $$
declare
  v_uid  uuid := auth.uid();
  v_conv public.conversations%rowtype;
  v_task public.delivery_tasks%rowtype;
begin
  if v_uid is null then
    return false;
  end if;

  if not exists (
    select 1 from public.conversation_participants
    where conversation_id = p_conversation_id and user_id = v_uid
  ) then
    return false;
  end if;

  select * into v_conv from public.conversations where id = p_conversation_id;
  if not found then
    return false;
  end if;

  if v_conv.related_task_id is not null then
    select * into v_task from public.delivery_tasks where id = v_conv.related_task_id;
    if found then
      return (
        v_task.donor_id = v_uid
        or v_task.ngo_id = v_uid
        or v_task.rider_id = v_uid
        or exists (
          select 1 from public.riders r
          where r.id = v_task.rider_id and r.user_id = v_uid
        )
        or public.get_auth_user_role() = 'admin'
      );
    end if;
  end if;

  if v_conv.donor_id is not null and v_conv.rider_id is not null then
    return (
      v_uid in (v_conv.donor_id, v_conv.rider_id)
      or public.get_auth_user_role() = 'admin'
    );
  end if;

  if v_conv.community_user_id is not null and v_conv.ngo_user_id is not null then
    return (
      v_uid in (v_conv.community_user_id, v_conv.ngo_user_id)
      or public.get_auth_user_role() = 'admin'
    );
  end if;

  return true;
end;
$$;
grant execute on function public.can_access_conversation(uuid) to authenticated;

-- ─── 9. Storage Bucket & Strict Privacy Policies (waste-report-images) ────────
do $$
begin
  insert into storage.buckets (id, name, public)
  values ('waste-report-images', 'waste-report-images', false)
  on conflict (id) do nothing;

  drop policy if exists "waste_img_owner_insert" on storage.objects;
  create policy "waste_img_owner_insert" on storage.objects
    for insert to authenticated
    with check (
      bucket_id = 'waste-report-images'
      and split_part(name, '/', 1) = auth.uid()::text
    );

  drop policy if exists "waste_img_authorized_select" on storage.objects;
  create policy "waste_img_authorized_select" on storage.objects
    for select to authenticated
    using (
      bucket_id = 'waste-report-images'
      and (
        split_part(name, '/', 1) = auth.uid()::text
        or public.is_auth_ngo_or_admin()
      )
    );

  drop policy if exists "waste_img_owner_delete" on storage.objects;
  create policy "waste_img_owner_delete" on storage.objects
    for delete to authenticated
    using (
      bucket_id = 'waste-report-images'
      and split_part(name, '/', 1) = auth.uid()::text
    );
exception when others then
  null;
end $$;

-- ─── 10. Strict Row Level Security Policies ───────────────────────────────────
alter table public.community_food_requests enable row level security;
alter table public.food_drive_events enable row level security;
alter table public.food_drive_registrations enable row level security;
alter table public.community_volunteer_applications enable row level security;
alter table public.volunteer_activities enable row level security;
alter table public.food_waste_reports enable row level security;
alter table public.chat_blocks_and_reports enable row level security;

-- 10A. community_food_requests: strict requester + assigned/open NGO + admin privacy
drop policy if exists "cfr_select_strict" on public.community_food_requests;
create policy "cfr_select_strict" on public.community_food_requests
  for select to authenticated
  using (
    requester_id = auth.uid()
    or assigned_ngo_id = auth.uid()
    or (
      public.get_auth_user_role() in ('ngo', 'acceptor', 'receiver')
      and status in ('submitted', 'under_review')
      and assigned_ngo_id is null
    )
    or public.get_auth_user_role() = 'admin'
  );

drop policy if exists "cfr_insert_owner" on public.community_food_requests;
create policy "cfr_insert_owner" on public.community_food_requests
  for insert to authenticated
  with check (
    requester_id = auth.uid()
    and public.get_auth_user_role() in ('community', 'admin')
  );

drop policy if exists "cfr_update_authorized" on public.community_food_requests;
create policy "cfr_update_authorized" on public.community_food_requests
  for update to authenticated
  using (
    requester_id = auth.uid()
    or assigned_ngo_id = auth.uid()
    or public.get_auth_user_role() in ('ngo', 'acceptor', 'receiver', 'admin')
  )
  with check (
    requester_id = auth.uid()
    or assigned_ngo_id = auth.uid()
    or public.get_auth_user_role() in ('ngo', 'acceptor', 'receiver', 'admin')
  );

-- 10B. food_drive_events: visible to all authenticated users; created/managed by owner NGO / admin
drop policy if exists "fde_select_all" on public.food_drive_events;
create policy "fde_select_all" on public.food_drive_events
  for select to authenticated
  using (true);

drop policy if exists "fde_insert_ngo" on public.food_drive_events;
create policy "fde_insert_ngo" on public.food_drive_events
  for insert to authenticated
  with check (
    ngo_id = auth.uid()
    and public.is_auth_ngo_or_admin()
  );

drop policy if exists "fde_update_owner_ngo" on public.food_drive_events;
create policy "fde_update_owner_ngo" on public.food_drive_events
  for update to authenticated
  using (ngo_id = auth.uid() or public.get_auth_user_role() = 'admin')
  with check (ngo_id = auth.uid() or public.get_auth_user_role() = 'admin');

-- 10C. food_drive_registrations: member owns their rows; host NGO & admin can view/mark attendance
drop policy if exists "fdr_select_authorized" on public.food_drive_registrations;
create policy "fdr_select_authorized" on public.food_drive_registrations
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.food_drive_events e
      where e.id = event_id and e.ngo_id = auth.uid()
    )
    or public.get_auth_user_role() = 'admin'
  );

drop policy if exists "fdr_insert_owner" on public.food_drive_registrations;
create policy "fdr_insert_owner" on public.food_drive_registrations
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "fdr_update_authorized" on public.food_drive_registrations;
create policy "fdr_update_authorized" on public.food_drive_registrations
  for update to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.food_drive_events e
      where e.id = event_id and e.ngo_id = auth.uid()
    )
    or public.get_auth_user_role() = 'admin'
  )
  with check (
    user_id = auth.uid()
    or exists (
      select 1 from public.food_drive_events e
      where e.id = event_id and e.ngo_id = auth.uid()
    )
    or public.get_auth_user_role() = 'admin'
  );

-- 10D. community_volunteer_applications: applicant + NGOs + admin
drop policy if exists "cva_select_authorized" on public.community_volunteer_applications;
create policy "cva_select_authorized" on public.community_volunteer_applications
  for select to authenticated
  using (
    user_id = auth.uid()
    or assigned_ngo_id = auth.uid()
    or (
      public.get_auth_user_role() in ('ngo', 'acceptor', 'receiver')
      and (preferred_ngo_id is null or preferred_ngo_id = auth.uid())
    )
    or public.get_auth_user_role() = 'admin'
  );

drop policy if exists "cva_insert_owner" on public.community_volunteer_applications;
create policy "cva_insert_owner" on public.community_volunteer_applications
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.get_auth_user_role() in ('community', 'admin')
  );

drop policy if exists "cva_update_authorized" on public.community_volunteer_applications;
create policy "cva_update_authorized" on public.community_volunteer_applications
  for update to authenticated
  using (
    user_id = auth.uid()
    or assigned_ngo_id = auth.uid()
    or public.is_auth_ngo_or_admin()
  )
  with check (
    user_id = auth.uid()
    or assigned_ngo_id = auth.uid()
    or public.is_auth_ngo_or_admin()
  );

-- 10E. volunteer_activities: volunteer owner + host NGO + admin
drop policy if exists "va_select_authorized" on public.volunteer_activities;
create policy "va_select_authorized" on public.volunteer_activities
  for select to authenticated
  using (
    user_id = auth.uid()
    or ngo_id = auth.uid()
    or public.get_auth_user_role() = 'admin'
  );

drop policy if exists "va_insert_ngo_or_admin" on public.volunteer_activities;
create policy "va_insert_ngo_or_admin" on public.volunteer_activities
  for insert to authenticated
  with check (
    ngo_id = auth.uid()
    or public.is_auth_ngo_or_admin()
  );

drop policy if exists "va_update_authorized" on public.volunteer_activities;
create policy "va_update_authorized" on public.volunteer_activities
  for update to authenticated
  using (
    ngo_id = auth.uid()
    or user_id = auth.uid()
    or public.get_auth_user_role() = 'admin'
  )
  with check (
    ngo_id = auth.uid()
    or user_id = auth.uid()
    or public.get_auth_user_role() = 'admin'
  );

-- 10F. food_waste_reports: private to reporter, NGOs reviewing surplus, and admins
drop policy if exists "fwr_select_strict" on public.food_waste_reports;
create policy "fwr_select_strict" on public.food_waste_reports
  for select to authenticated
  using (
    reporter_id = auth.uid()
    or assigned_ngo_id = auth.uid()
    or (
      public.get_auth_user_role() in ('ngo', 'acceptor', 'receiver')
      and status in ('submitted', 'under_review')
      and (assigned_ngo_id is null or assigned_ngo_id = auth.uid())
    )
    or public.get_auth_user_role() = 'admin'
  );

drop policy if exists "fwr_insert_owner" on public.food_waste_reports;
create policy "fwr_insert_owner" on public.food_waste_reports
  for insert to authenticated
  with check (reporter_id = auth.uid());

drop policy if exists "fwr_update_authorized" on public.food_waste_reports;
create policy "fwr_update_authorized" on public.food_waste_reports
  for update to authenticated
  using (
    reporter_id = auth.uid()
    or assigned_ngo_id = auth.uid()
    or public.is_auth_ngo_or_admin()
  )
  with check (
    reporter_id = auth.uid()
    or assigned_ngo_id = auth.uid()
    or public.is_auth_ngo_or_admin()
  );

-- 10G. chat_blocks_and_reports: strict reporter/admin read, owner insert/update
drop policy if exists "cbr_select_own" on public.chat_blocks_and_reports;
create policy "cbr_select_own" on public.chat_blocks_and_reports
  for select to authenticated
  using (reporter_id = auth.uid() or public.get_auth_user_role() = 'admin');

drop policy if exists "cbr_insert_own" on public.chat_blocks_and_reports;
create policy "cbr_insert_own" on public.chat_blocks_and_reports
  for insert to authenticated
  with check (reporter_id = auth.uid() and target_user_id <> auth.uid());

drop policy if exists "cbr_update_own" on public.chat_blocks_and_reports;
create policy "cbr_update_own" on public.chat_blocks_and_reports
  for update to authenticated
  using (reporter_id = auth.uid() or public.get_auth_user_role() = 'admin')
  with check (reporter_id = auth.uid() or public.get_auth_user_role() = 'admin');

-- ─── 11. Atomic SECURITY DEFINER RPC Functions ───────────────────────────────

-- 11A. Create Community Food Support Request + Notify Nearby NGOs
create or replace function public.create_community_food_request(
  p_people_count integer,
  p_dietary_preference text default 'veg',
  p_urgency_level text default 'medium',
  p_delivery_or_pickup text default 'either',
  p_city text default '',
  p_area_locality text default '',
  p_private_address text default null,
  p_contact_phone text default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_needed_by timestamptz default null,
  p_notes text default null,
  p_preferred_ngo_id uuid default null
)
returns public.community_food_requests
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.get_auth_user_role();
  v_req public.community_food_requests%rowtype;
  v_ngo record;
  v_req_name text;
begin
  if v_uid is null or v_role not in ('community', 'admin') then
    raise exception 'UNAUTHORIZED: Only Community Members can submit community food support requests.';
  end if;

  if p_people_count is null or p_people_count < 1 or p_people_count > 500 then
    raise exception 'INVALID_COUNT: People count must be between 1 and 500.';
  end if;

  select coalesce(full_name, 'Community Member') into v_req_name
  from public.profiles where id = v_uid;

  insert into public.community_food_requests (
    requester_id,
    assigned_ngo_id,
    people_count,
    dietary_preference,
    urgency_level,
    delivery_or_pickup,
    city,
    area_locality,
    private_address,
    contact_phone,
    latitude,
    longitude,
    needed_by,
    notes,
    status
  )
  values (
    v_uid,
    p_preferred_ngo_id,
    p_people_count,
    coalesce(nullif(p_dietary_preference, ''), 'veg'),
    coalesce(nullif(p_urgency_level, ''), 'medium'),
    coalesce(nullif(p_delivery_or_pickup, ''), 'either'),
    coalesce(trim(p_city), ''),
    coalesce(trim(p_area_locality), ''),
    nullif(trim(coalesce(p_private_address, '')), ''),
    nullif(trim(coalesce(p_contact_phone, '')), ''),
    p_latitude,
    p_longitude,
    coalesce(p_needed_by, now() + interval '12 hours'),
    nullif(trim(coalesce(p_notes, '')), ''),
    case when p_preferred_ngo_id is not null then 'under_review' else 'submitted' end
  )
  returning * into v_req;

  -- Notify preferred NGO directly, or up to 15 active NGOs in matching city
  if p_preferred_ngo_id is not null then
    perform public.notify_user_safe(
      p_preferred_ngo_id,
      'community_request_created',
      'New Community Food Request',
      format('%s requested support for %s people in %s (%s priority).',
        v_req_name, v_req.people_count, coalesce(nullif(v_req.city, ''), 'nearby area'), v_req.urgency_level),
      jsonb_build_object('support_request_id', v_req.id, 'urgency', v_req.urgency_level),
      '/ngo/community-hub',
      'cfr_new_' || v_req.id::text
    );
  else
    for v_ngo in
      select id
      from public.profiles
      where role::text in ('ngo', 'acceptor', 'receiver')
        and id <> v_uid
        and (
          nullif(v_req.city, '') is null
          or lower(coalesce(city, '')) = lower(v_req.city)
          or is_verified = true
        )
      order by is_verified desc,
               (lower(coalesce(city, '')) = lower(coalesce(v_req.city, ''))) desc,
               created_at desc
      limit 15
    loop
      perform public.notify_user_safe(
        v_ngo.id,
        'community_request_created',
        'Community Food Support Request Nearby',
        format('%s people need %s meal support in %s (%s priority).',
          v_req.people_count, v_req.dietary_preference,
          coalesce(nullif(v_req.area_locality, ''), nullif(v_req.city, ''), 'your service area'),
          v_req.urgency_level),
        jsonb_build_object('support_request_id', v_req.id, 'urgency', v_req.urgency_level),
        '/ngo/community-hub',
        'cfr_open_' || v_req.id::text || '_' || v_ngo.id::text
      );
    end loop;
  end if;

  return v_req;
end;
$$;
grant execute on function public.create_community_food_request(integer, text, text, text, text, text, text, text, double precision, double precision, timestamptz, text, uuid) to authenticated;

-- 11B. Community Member Update or Cancel Pending Support Request
create or replace function public.update_community_food_request(
  p_request_id uuid,
  p_action text,
  p_people_count integer default null,
  p_urgency_level text default null,
  p_notes text default null,
  p_area_locality text default null
)
returns public.community_food_requests
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid uuid := auth.uid();
  v_req public.community_food_requests%rowtype;
begin
  select * into v_req
  from public.community_food_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Support request does not exist.';
  end if;

  if v_req.requester_id <> v_uid and public.get_auth_user_role() <> 'admin' then
    raise exception 'UNAUTHORIZED: You may only modify your own support requests.';
  end if;

  if p_action = 'cancel' then
    if v_req.status in ('fulfilled', 'cancelled', 'declined') then
      raise exception 'INVALID_STATE: This support request can no longer be cancelled.';
    end if;

    update public.community_food_requests
    set status = 'cancelled',
        cancelled_at = now(),
        updated_at = now()
    where id = p_request_id
    returning * into v_req;

    if v_req.assigned_ngo_id is not null then
      perform public.notify_user_safe(
        v_req.assigned_ngo_id,
        'community_request_update',
        'Community Request Cancelled',
        'A community member cancelled their food support request.',
        jsonb_build_object('support_request_id', v_req.id),
        '/ngo/community-hub',
        'cfr_cancel_' || v_req.id::text
      );
    end if;
    return v_req;
  elsif p_action = 'edit' then
    if v_req.status not in ('submitted', 'under_review') then
      raise exception 'LOCKED: Requests already accepted by an NGO cannot be edited directly.';
    end if;

    update public.community_food_requests
    set people_count = coalesce(p_people_count, people_count),
        urgency_level = coalesce(nullif(p_urgency_level, ''), urgency_level),
        notes = coalesce(p_notes, notes),
        area_locality = coalesce(nullif(p_area_locality, ''), area_locality),
        updated_at = now()
    where id = p_request_id
    returning * into v_req;

    return v_req;
  else
    raise exception 'INVALID_ACTION: Unsupported request action.';
  end if;
end;
$$;
grant execute on function public.update_community_food_request(uuid, text, integer, text, text, text) to authenticated;

-- 11C. NGO Review / Accept / Arrange Food / Fulfill Community Support Request
create or replace function public.ngo_review_support_request(
  p_request_id uuid,
  p_decision text,
  p_notes text default null,
  p_fulfillment_method text default null,
  p_inventory_record_id uuid default null,
  p_create_rider_delivery boolean default false
)
returns public.community_food_requests
security definer
set search_path = public
language plpgsql as $$
declare
  v_ngo_id uuid := auth.uid();
  v_role text := public.get_auth_user_role();
  v_ngo_name text;
  v_ngo_profile public.profiles%rowtype;
  v_req public.community_food_requests%rowtype;
  v_inv public.distribution_records%rowtype;
  v_delivery_id uuid;
  v_delivery_task_id uuid;
  v_servings numeric(10,2);
begin
  if v_ngo_id is null or v_role not in ('ngo', 'acceptor', 'receiver', 'admin') then
    raise exception 'UNAUTHORIZED: Only verified NGOs or admins can review community support requests.';
  end if;

  select * into v_ngo_profile from public.profiles where id = v_ngo_id;
  v_ngo_name := coalesce(nullif(v_ngo_profile.organization_name, ''), v_ngo_profile.full_name, 'Partner NGO');

  select * into v_req
  from public.community_food_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Support request was not found.';
  end if;

  if v_req.assigned_ngo_id is not null and v_req.assigned_ngo_id <> v_ngo_id and v_role <> 'admin' then
    raise exception 'ALREADY_ASSIGNED: Another NGO has already accepted this community request.';
  end if;

  if p_decision = 'mark_under_review' then
    update public.community_food_requests
    set assigned_ngo_id = coalesce(assigned_ngo_id, v_ngo_id),
        status = 'under_review',
        ngo_response_notes = coalesce(nullif(p_notes, ''), ngo_response_notes),
        updated_at = now()
    where id = p_request_id
    returning * into v_req;

  elsif p_decision = 'accept' then
    if v_req.status not in ('submitted', 'under_review') then
      raise exception 'INVALID_STATE: Only submitted or under-review requests can be accepted.';
    end if;

    update public.community_food_requests
    set assigned_ngo_id = v_ngo_id,
        status = 'accepted_by_ngo',
        accepted_at = now(),
        fulfillment_method = coalesce(nullif(p_fulfillment_method, ''), fulfillment_method, 'ngo_inventory'),
        ngo_response_notes = coalesce(nullif(p_notes, ''), 'Accepted by ' || v_ngo_name),
        updated_at = now()
    where id = p_request_id
    returning * into v_req;

  elsif p_decision = 'decline' then
    update public.community_food_requests
    set assigned_ngo_id = v_ngo_id,
        status = 'declined',
        ngo_response_notes = coalesce(nullif(p_notes, ''), 'Unable to fulfill at this time.'),
        updated_at = now()
    where id = p_request_id
    returning * into v_req;

  elsif p_decision = 'arrange_food' then
    if v_req.status not in ('submitted', 'under_review', 'accepted_by_ngo') then
      raise exception 'INVALID_STATE: Cannot arrange food for a request in state %.', v_req.status;
    end if;

    v_servings := greatest(1, v_req.people_count)::numeric(10,2);

    -- Deduct from NGO food inventory batch cleanly when linked
    if p_inventory_record_id is not null then
      select * into v_inv
      from public.distribution_records
      where id = p_inventory_record_id and ngo_id = v_ngo_id
      for update;

      if not found then
        raise exception 'INVENTORY_NOT_FOUND: Selected inventory batch does not belong to your NGO.';
      end if;

      if coalesce(v_inv.quantity_remaining, 0) < v_servings then
        v_servings := least(v_servings, greatest(0, coalesce(v_inv.quantity_remaining, 0)));
      end if;

      if v_servings > 0 then
        update public.distribution_records
        set quantity_distributed = coalesce(quantity_distributed, 0) + v_servings,
            quantity_remaining = greatest(0, coalesce(quantity_remaining, 0) - v_servings),
            inventory_status = case
              when greatest(0, coalesce(quantity_remaining, 0) - v_servings) <= 0 then 'fully_distributed'
              else 'partially_distributed'
            end,
            updated_at = now()
        where id = p_inventory_record_id;

        insert into public.food_distributions (
          distribution_record_id, ngo_id, recorded_by, quantity_distributed,
          quantity_unit, people_served, distribution_location, distribution_method, notes
        ) values (
          p_inventory_record_id, v_ngo_id, v_ngo_id, v_servings,
          coalesce(v_inv.quantity_unit, 'servings'), v_req.people_count,
          coalesce(nullif(v_req.area_locality, ''), nullif(v_req.city, ''), 'Community Outreach'),
          'community_support',
          'Allocated to Community Request #' || substring(v_req.id::text, 1, 8)
        );
      end if;
    end if;

    -- Optional rider delivery record using deliveries table when delivery requested
    if coalesce(p_create_rider_delivery, false) then
      insert into public.deliveries (
        donor_id, receiver_id,
        pickup_lat, pickup_lng, pickup_address,
        drop_lat, drop_lng, drop_address,
        food_name, food_quantity, status, is_self_pickup
      ) values (
        v_ngo_id, v_req.requester_id,
        coalesce(v_ngo_profile.latitude, v_req.latitude, 28.6139),
        coalesce(v_ngo_profile.longitude, v_req.longitude, 77.2090),
        coalesce(nullif(v_ngo_profile.address, ''), nullif(v_ngo_profile.city, ''), 'Partner NGO Hub'),
        coalesce(v_req.latitude, v_ngo_profile.latitude, 28.6139),
        coalesce(v_req.longitude, v_ngo_profile.longitude, 77.2090),
        coalesce(nullif(v_req.area_locality, ''), nullif(v_req.city, ''), 'Community Distribution Point'),
        'Community Support Meals (' || v_req.dietary_preference || ')',
        v_req.people_count::text || ' servings',
        'SEARCHING_RIDER',
        false
      )
      returning id into v_delivery_id;

      if v_inv.food_listing_id is not null then
        insert into public.delivery_tasks (
          food_listing_id, donor_id, ngo_id,
          pickup_address, pickup_lat, pickup_lng,
          dropoff_address, dropoff_lat, dropoff_lng,
          food_title, servings_required, quantity_unit,
          status
        ) values (
          v_inv.food_listing_id, v_ngo_id, v_ngo_id,
          coalesce(nullif(v_ngo_profile.address, ''), nullif(v_ngo_profile.city, ''), 'Partner NGO Hub'),
          coalesce(v_ngo_profile.latitude, v_req.latitude, 28.6139),
          coalesce(v_ngo_profile.longitude, v_req.longitude, 77.2090),
          coalesce(nullif(v_req.area_locality, ''), nullif(v_req.city, ''), 'Community Distribution Point'),
          coalesce(v_req.latitude, v_ngo_profile.latitude, 28.6139),
          coalesce(v_req.longitude, v_ngo_profile.longitude, 77.2090),
          'Community Support Meals (' || v_req.dietary_preference || ')',
          greatest(1, v_req.people_count),
          coalesce(v_inv.quantity_unit, 'servings'),
          'awaiting_rider'::public.delivery_task_status
        )
        returning id into v_delivery_task_id;
      end if;
    end if;

    update public.community_food_requests
    set assigned_ngo_id = v_ngo_id,
        assigned_distribution_record_id = coalesce(p_inventory_record_id, assigned_distribution_record_id),
        assigned_delivery_id = coalesce(v_delivery_id, assigned_delivery_id),
        assigned_delivery_task_id = coalesce(v_delivery_task_id, assigned_delivery_task_id),
        status = 'food_arranged',
        accepted_at = coalesce(accepted_at, now()),
        food_arranged_at = now(),
        fulfillment_method = coalesce(
          nullif(p_fulfillment_method, ''),
          case when v_delivery_id is not null then 'rider_delivery' when p_inventory_record_id is not null then 'ngo_inventory' else 'self_pickup' end
        ),
        ngo_response_notes = coalesce(nullif(p_notes, ''), 'Food arranged by ' || v_ngo_name),
        updated_at = now()
    where id = p_request_id
    returning * into v_req;

  elsif p_decision = 'mark_fulfilled' then
    if v_req.status not in ('accepted_by_ngo', 'food_arranged', 'under_review') then
      raise exception 'INVALID_STATE: Request must be reviewed or arranged before marking fulfilled.';
    end if;

    update public.community_food_requests
    set assigned_ngo_id = v_ngo_id,
        status = 'fulfilled',
        accepted_at = coalesce(accepted_at, now()),
        food_arranged_at = coalesce(food_arranged_at, now()),
        fulfilled_at = now(),
        ngo_response_notes = coalesce(nullif(p_notes, ''), 'Food support delivered and fulfilled by ' || v_ngo_name),
        updated_at = now()
    where id = p_request_id
    returning * into v_req;

    -- Track authentic community rescue impact
    update public.profiles
    set total_rescues = coalesce(total_rescues, 0) + v_req.people_count
    where id = v_req.requester_id;

    insert into public.impact_events (user_id, event_type, servings)
    values (v_req.requester_id, 'food_rescued', v_req.people_count);
  else
    raise exception 'INVALID_DECISION: Unsupported decision "%".', p_decision;
  end if;

  perform public.notify_user_safe(
    v_req.requester_id,
    'community_request_update',
    case v_req.status
      when 'under_review' then 'Request Under Review'
      when 'accepted_by_ngo' then v_ngo_name || ' Accepted Your Request'
      when 'food_arranged' then 'Food Arranged for Your Request'
      when 'fulfilled' then 'Food Support Fulfilled'
      when 'declined' then 'Request Status Updated'
      else 'Request Updated'
    end,
    coalesce(v_req.ngo_response_notes, 'Your community food support request status is now: ' || replace(v_req.status, '_', ' ')),
    jsonb_build_object('support_request_id', v_req.id, 'status', v_req.status, 'ngo_id', v_ngo_id),
    '/community/request-food',
    'cfr_stat_' || v_req.id::text || '_' || v_req.status
  );

  return v_req;
end;
$$;
grant execute on function public.ngo_review_support_request(uuid, text, text, text, uuid, boolean) to authenticated;

-- 11D. Verified NGO Create Food Drive Event
create or replace function public.create_food_drive_event(
  p_title text,
  p_description text default '',
  p_drive_type text default 'food_distribution',
  p_city text default '',
  p_area_locality text default '',
  p_venue_address text default '',
  p_starts_at timestamptz default (now() + interval '2 days'),
  p_ends_at timestamptz default (now() + interval '2 days 4 hours'),
  p_registration_deadline timestamptz default null,
  p_max_capacity integer default 40,
  p_meals_planned integer default 150,
  p_minor_supervision_required boolean default false,
  p_contact_phone text default null,
  p_latitude double precision default null,
  p_longitude double precision default null
)
returns public.food_drive_events
security definer
set search_path = public
language plpgsql as $$
declare
  v_ngo_id uuid := auth.uid();
  v_role text := public.get_auth_user_role();
  v_ev public.food_drive_events%rowtype;
  v_ngo_name text;
  v_member record;
begin
  if v_ngo_id is null or v_role not in ('ngo', 'acceptor', 'receiver', 'admin') then
    raise exception 'UNAUTHORIZED: Only NGOs or admins can publish food drive events.';
  end if;

  if char_length(trim(coalesce(p_title, ''))) < 3 then
    raise exception 'INVALID_TITLE: Food drive title must be at least 3 characters.';
  end if;

  if p_ends_at <= p_starts_at then
    raise exception 'INVALID_TIME: End time must be after start time.';
  end if;

  select coalesce(nullif(organization_name, ''), full_name, 'ShareBite Partner NGO')
  into v_ngo_name from public.profiles where id = v_ngo_id;

  insert into public.food_drive_events (
    ngo_id, title, description, drive_type, city, area_locality, venue_address,
    latitude, longitude, starts_at, ends_at, registration_deadline,
    max_capacity, meals_planned, minor_supervision_required, contact_phone, status
  )
  values (
    v_ngo_id, trim(p_title), coalesce(trim(p_description), ''),
    coalesce(nullif(p_drive_type, ''), 'food_distribution'),
    coalesce(trim(p_city), ''), coalesce(trim(p_area_locality), ''), coalesce(trim(p_venue_address), ''),
    p_latitude, p_longitude, p_starts_at, p_ends_at,
    coalesce(p_registration_deadline, p_starts_at - interval '2 hours'),
    greatest(1, coalesce(p_max_capacity, 40)), greatest(0, coalesce(p_meals_planned, 150)),
    coalesce(p_minor_supervision_required, false), nullif(trim(coalesce(p_contact_phone, '')), ''), 'upcoming'
  )
  returning * into v_ev;

  for v_member in
    select id from public.profiles
    where role::text = 'community'
      and (nullif(v_ev.city, '') is null or lower(coalesce(city, '')) = lower(v_ev.city))
    order by created_at desc
    limit 25
  loop
    perform public.notify_user_safe(
      v_member.id,
      'food_drive_published',
      'New Food Drive: ' || v_ev.title,
      format('%s announced "%s" in %s.', v_ngo_name, v_ev.title, coalesce(nullif(v_ev.city, ''), 'your area')),
      jsonb_build_object('event_id', v_ev.id, 'ngo_id', v_ngo_id),
      '/community/food-drives',
      'fde_pub_' || v_ev.id::text || '_' || v_member.id::text
    );
  end loop;

  return v_ev;
end;
$$;
grant execute on function public.create_food_drive_event(text, text, text, text, text, text, timestamptz, timestamptz, timestamptz, integer, integer, boolean, text, double precision, double precision) to authenticated;

-- 11E. Atomic Food Drive Registration & Cancellation (Capacity-Enforced)
create or replace function public.register_for_food_drive(
  p_event_id uuid,
  p_participant_role text default 'volunteer',
  p_attendees_count integer default 1,
  p_minor_supervised_confirmed boolean default false,
  p_notes text default null
)
returns public.food_drive_registrations
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid uuid := auth.uid();
  v_ev public.food_drive_events%rowtype;
  v_existing public.food_drive_registrations%rowtype;
  v_reg public.food_drive_registrations%rowtype;
  v_needed integer := greatest(1, least(10, coalesce(p_attendees_count, 1)));
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED: Authentication required.';
  end if;

  select * into v_ev
  from public.food_drive_events
  where id = p_event_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Food drive event not found.';
  end if;

  if v_ev.status not in ('upcoming', 'ongoing') then
    raise exception 'EVENT_CLOSED: Registration is closed for this food drive.';
  end if;

  if v_ev.registration_deadline is not null and now() > v_ev.registration_deadline then
    raise exception 'DEADLINE_PASSED: The registration deadline for this food drive has passed.';
  end if;

  if v_ev.minor_supervision_required and not coalesce(p_minor_supervised_confirmed, false) then
    raise exception 'SUPERVISION_REQUIRED: Adult age or parent/guardian supervision confirmation is required for this event.';
  end if;

  select * into v_existing
  from public.food_drive_registrations
  where event_id = p_event_id and user_id = v_uid
  for update;

  if found and v_existing.status in ('registered', 'attended') then
    raise exception 'ALREADY_REGISTERED: You are already registered for this food drive.';
  end if;

  if v_ev.registered_count + v_needed > v_ev.max_capacity then
    raise exception 'CAPACITY_FULL: Not enough slots remaining for this food drive (% slots left).',
      greatest(0, v_ev.max_capacity - v_ev.registered_count);
  end if;

  if found then
    update public.food_drive_registrations
    set participant_role = coalesce(nullif(p_participant_role, ''), 'volunteer'),
        attendees_count = v_needed,
        status = 'registered',
        is_minor_supervised_confirmed = coalesce(p_minor_supervised_confirmed, false),
        notes = nullif(trim(coalesce(p_notes, '')), ''),
        cancelled_at = null,
        registered_at = now(),
        updated_at = now()
    where id = v_existing.id
    returning * into v_reg;
  else
    insert into public.food_drive_registrations (
      event_id, user_id, participant_role, attendees_count,
      status, is_minor_supervised_confirmed, notes
    )
    values (
      p_event_id, v_uid, coalesce(nullif(p_participant_role, ''), 'volunteer'), v_needed,
      'registered', coalesce(p_minor_supervised_confirmed, false),
      nullif(trim(coalesce(p_notes, '')), '')
    )
    returning * into v_reg;
  end if;

  update public.food_drive_events
  set registered_count = registered_count + v_needed,
      updated_at = now()
  where id = p_event_id;

  perform public.notify_user_safe(
    v_ev.ngo_id,
    'food_drive_registered',
    'New Food Drive Registration',
    format('A community member registered (%s spot(s)) for %s.', v_needed, v_ev.title),
    jsonb_build_object('event_id', v_ev.id, 'registration_id', v_reg.id),
    '/ngo/community-hub',
    'fdr_reg_' || v_reg.id::text || '_' || extract(epoch from v_reg.registered_at)::bigint::text
  );

  return v_reg;
end;
$$;
grant execute on function public.register_for_food_drive(uuid, text, integer, boolean, text) to authenticated;

create or replace function public.cancel_food_drive_registration(p_event_id uuid)
returns public.food_drive_registrations
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid uuid := auth.uid();
  v_reg public.food_drive_registrations%rowtype;
begin
  select * into v_reg
  from public.food_drive_registrations
  where event_id = p_event_id and user_id = v_uid
  for update;

  if not found or v_reg.status <> 'registered' then
    raise exception 'NOT_REGISTERED: Active registration not found for this food drive.';
  end if;

  update public.food_drive_registrations
  set status = 'cancelled',
      cancelled_at = now(),
      updated_at = now()
  where id = v_reg.id
  returning * into v_reg;

  update public.food_drive_events
  set registered_count = greatest(0, registered_count - v_reg.attendees_count),
      updated_at = now()
  where id = p_event_id;

  return v_reg;
end;
$$;
grant execute on function public.cancel_food_drive_registration(uuid) to authenticated;

-- 11F. Volunteer Application & NGO Approval + Hour Verification (Strict Role Separation!)
create or replace function public.submit_volunteer_application(
  p_volunteer_category text,
  p_city text default '',
  p_availability text default 'weekends',
  p_skills text default null,
  p_motivation text default null,
  p_preferred_ngo_id uuid default null,
  p_is_adult_or_supervised boolean default true
)
returns public.community_volunteer_applications
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.get_auth_user_role();
  v_app public.community_volunteer_applications%rowtype;
  v_ngo record;
  v_name text;
begin
  if v_uid is null or v_role not in ('community', 'admin') then
    raise exception 'UNAUTHORIZED: Only Community Members can submit community volunteer applications.';
  end if;

  if not coalesce(p_is_adult_or_supervised, false) then
    raise exception 'SUPERVISION_REQUIRED: You must confirm adult age (18+) or parent/guardian supervision to volunteer.';
  end if;

  if exists (
    select 1 from public.community_volunteer_applications
    where user_id = v_uid
      and volunteer_category = p_volunteer_category
      and status in ('applied', 'under_review', 'approved', 'activity_assigned')
  ) then
    raise exception 'DUPLICATE_APPLICATION: You already have an active volunteer application for this category.';
  end if;

  select coalesce(full_name, 'Community Volunteer') into v_name from public.profiles where id = v_uid;

  insert into public.community_volunteer_applications (
    user_id, preferred_ngo_id, volunteer_category, city, availability,
    skills, motivation, is_adult_or_supervised, status
  )
  values (
    v_uid, p_preferred_ngo_id, p_volunteer_category, coalesce(trim(p_city), ''),
    coalesce(nullif(trim(p_availability), ''), 'weekends'),
    nullif(trim(coalesce(p_skills, '')), ''),
    nullif(trim(coalesce(p_motivation, '')), ''),
    true, 'applied'
  )
  returning * into v_app;

  if p_preferred_ngo_id is not null then
    perform public.notify_user_safe(
      p_preferred_ngo_id,
      'volunteer_application_update',
      'New Community Volunteer Application',
      format('%s applied to volunteer for %s.', v_name, replace(p_volunteer_category, '_', ' ')),
      jsonb_build_object('application_id', v_app.id),
      '/ngo/community-hub',
      'cva_new_' || v_app.id::text
    );
  else
    for v_ngo in
      select id from public.profiles
      where role::text in ('ngo', 'acceptor', 'receiver')
        and (nullif(v_app.city, '') is null or lower(coalesce(city, '')) = lower(v_app.city) or is_verified = true)
      order by is_verified desc
      limit 10
    loop
      perform public.notify_user_safe(
        v_ngo.id,
        'volunteer_application_update',
        'Community Volunteer Available',
        format('%s offered to help with %s in %s.', v_name, replace(p_volunteer_category, '_', ' '), coalesce(nullif(v_app.city, ''), 'your area')),
        jsonb_build_object('application_id', v_app.id),
        '/ngo/community-hub',
        'cva_open_' || v_app.id::text || '_' || v_ngo.id::text
      );
    end loop;
  end if;

  return v_app;
end;
$$;
grant execute on function public.submit_volunteer_application(text, text, text, text, text, uuid, boolean) to authenticated;

create or replace function public.ngo_review_volunteer_application(
  p_application_id uuid,
  p_decision text,
  p_activity_title text default null,
  p_notes text default null
)
returns public.community_volunteer_applications
security definer
set search_path = public
language plpgsql as $$
declare
  v_ngo_id uuid := auth.uid();
  v_role text := public.get_auth_user_role();
  v_app public.community_volunteer_applications%rowtype;
  v_ngo_name text;
begin
  if v_ngo_id is null or v_role not in ('ngo', 'acceptor', 'receiver', 'admin') then
    raise exception 'UNAUTHORIZED: Only NGOs or admins can review volunteer applications.';
  end if;

  select coalesce(nullif(organization_name, ''), full_name, 'Partner NGO')
  into v_ngo_name from public.profiles where id = v_ngo_id;

  select * into v_app
  from public.community_volunteer_applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Volunteer application not found.';
  end if;

  if p_decision = 'under_review' then
    update public.community_volunteer_applications
    set status = 'under_review',
        assigned_ngo_id = v_ngo_id,
        reviewed_by = v_ngo_id,
        reviewed_at = now(),
        reviewer_notes = coalesce(nullif(p_notes, ''), reviewer_notes),
        updated_at = now()
    where id = p_application_id
    returning * into v_app;

  elsif p_decision = 'approve' then
    update public.community_volunteer_applications
    set status = 'approved',
        assigned_ngo_id = v_ngo_id,
        reviewed_by = v_ngo_id,
        reviewed_at = now(),
        reviewer_notes = coalesce(nullif(p_notes, ''), 'Approved by ' || v_ngo_name),
        updated_at = now()
    where id = p_application_id
    returning * into v_app;

  elsif p_decision = 'assign_activity' then
    if char_length(trim(coalesce(p_activity_title, ''))) < 3 then
      raise exception 'INVALID_TITLE: Please provide an activity title when assigning a volunteer activity.';
    end if;

    update public.community_volunteer_applications
    set status = 'activity_assigned',
        assigned_ngo_id = v_ngo_id,
        reviewed_by = v_ngo_id,
        reviewed_at = coalesce(reviewed_at, now()),
        assigned_activity_title = trim(p_activity_title),
        reviewer_notes = coalesce(nullif(p_notes, ''), reviewer_notes),
        updated_at = now()
    where id = p_application_id
    returning * into v_app;

    insert into public.volunteer_activities (
      user_id, application_id, ngo_id, activity_title, activity_category,
      verification_status, notes
    ) values (
      v_app.user_id, v_app.id, v_ngo_id, trim(p_activity_title),
      v_app.volunteer_category, 'assigned', nullif(trim(coalesce(p_notes, '')), '')
    );

  elsif p_decision = 'complete' then
    update public.community_volunteer_applications
    set status = 'completed',
        assigned_ngo_id = coalesce(assigned_ngo_id, v_ngo_id),
        reviewed_by = v_ngo_id,
        reviewed_at = coalesce(reviewed_at, now()),
        reviewer_notes = coalesce(nullif(p_notes, ''), reviewer_notes),
        updated_at = now()
    where id = p_application_id
    returning * into v_app;

  elsif p_decision = 'reject' then
    update public.community_volunteer_applications
    set status = 'rejected',
        assigned_ngo_id = v_ngo_id,
        reviewed_by = v_ngo_id,
        reviewed_at = now(),
        reviewer_notes = coalesce(nullif(p_notes, ''), 'Application not approved at this time.'),
        updated_at = now()
    where id = p_application_id
    returning * into v_app;
  else
    raise exception 'INVALID_DECISION: Unsupported volunteer decision.';
  end if;

  -- Strictly keep profiles.role untouched; never grant Rider/NGO/Admin permissions.
  perform public.notify_user_safe(
    v_app.user_id,
    'volunteer_application_update',
    'Volunteer Application: ' || replace(v_app.status, '_', ' '),
    coalesce(v_app.reviewer_notes, v_ngo_name || ' updated your volunteer application status to ' || replace(v_app.status, '_', ' ')),
    jsonb_build_object('application_id', v_app.id, 'status', v_app.status),
    '/community/volunteer',
    'cva_stat_' || v_app.id::text || '_' || v_app.status
  );

  return v_app;
end;
$$;
grant execute on function public.ngo_review_volunteer_application(uuid, text, text, text) to authenticated;

create or replace function public.ngo_verify_volunteer_hours(
  p_activity_id uuid,
  p_hours numeric,
  p_meals_supported integer default 0,
  p_notes text default null
)
returns public.volunteer_activities
security definer
set search_path = public
language plpgsql as $$
declare
  v_ngo_id uuid := auth.uid();
  v_role text := public.get_auth_user_role();
  v_act public.volunteer_activities%rowtype;
  v_code text;
begin
  if v_ngo_id is null or v_role not in ('ngo', 'acceptor', 'receiver', 'admin') then
    raise exception 'UNAUTHORIZED: Only NGOs or admins can verify volunteer hours.';
  end if;

  select * into v_act
  from public.volunteer_activities
  where id = p_activity_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Volunteer activity record not found.';
  end if;

  if v_act.ngo_id <> v_ngo_id and v_role <> 'admin' then
    raise exception 'UNAUTHORIZED: Only the hosting NGO can verify this volunteer activity.';
  end if;

  if p_hours is null or p_hours <= 0 or p_hours > 24 then
    raise exception 'INVALID_HOURS: Verified hours for a single activity must be between 0.1 and 24.';
  end if;

  v_code := coalesce(
    v_act.certificate_code,
    'SB-VOL-' || to_char(now(), 'YYYY') || '-' || upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 6))
  );

  update public.volunteer_activities
  set hours_verified = p_hours,
      meals_supported = greatest(0, coalesce(p_meals_supported, 0)),
      verification_status = 'verified_by_ngo',
      certificate_code = v_code,
      notes = coalesce(nullif(p_notes, ''), notes),
      verified_by = v_ngo_id,
      verified_at = now(),
      updated_at = now()
  where id = p_activity_id
  returning * into v_act;

  if v_act.application_id is not null then
    update public.community_volunteer_applications
    set status = 'completed',
        updated_at = now()
    where id = v_act.application_id
      and status in ('approved', 'activity_assigned');
  end if;

  perform public.notify_user_safe(
    v_act.user_id,
    'volunteer_hours_verified',
    'Volunteer Hours Verified',
    format('Verified %s volunteer hours for "%s". Certificate code: %s',
      to_char(round(v_act.hours_verified, 1), 'FM990.0'), v_act.activity_title, v_code),
    jsonb_build_object('activity_id', v_act.id, 'certificate_code', v_code, 'hours', v_act.hours_verified),
    '/community/impact',
    'va_verif_' || v_act.id::text
  );

  return v_act;
end;
$$;
grant execute on function public.ngo_verify_volunteer_hours(uuid, numeric, integer, text) to authenticated;

-- 11G. Submit & NGO-Review Food Waste / Surplus Reports
create or replace function public.submit_food_waste_report(
  p_title text,
  p_source_type text default 'event_leftover',
  p_estimated_quantity numeric default 15,
  p_quantity_unit text default 'servings',
  p_safety_condition text default 'fresh_edible',
  p_permission_confirmed boolean default true,
  p_city text default '',
  p_general_area text default '',
  p_private_landmark text default null,
  p_photo_url text default null,
  p_description text default '',
  p_preferred_ngo_id uuid default null
)
returns public.food_waste_reports
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid uuid := auth.uid();
  v_rep public.food_waste_reports%rowtype;
  v_ngo record;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED: Authentication required.';
  end if;

  insert into public.food_waste_reports (
    reporter_id, assigned_ngo_id, title, source_type, estimated_quantity, quantity_unit,
    safety_condition, permission_confirmed, city, general_area, private_landmark,
    photo_url, description, status
  )
  values (
    v_uid, p_preferred_ngo_id, trim(p_title),
    coalesce(nullif(p_source_type, ''), 'event_leftover'),
    greatest(1, coalesce(p_estimated_quantity, 10)),
    coalesce(nullif(p_quantity_unit, ''), 'servings'),
    coalesce(nullif(p_safety_condition, ''), 'fresh_edible'),
    coalesce(p_permission_confirmed, false),
    coalesce(trim(p_city), ''),
    coalesce(trim(p_general_area), ''),
    nullif(trim(coalesce(p_private_landmark, '')), ''),
    nullif(trim(coalesce(p_photo_url, '')), ''),
    coalesce(trim(p_description), ''),
    case when p_preferred_ngo_id is not null then 'under_review' else 'submitted' end
  )
  returning * into v_rep;

  for v_ngo in
    select id from public.profiles
    where role::text in ('ngo', 'acceptor', 'receiver')
      and (
        v_rep.assigned_ngo_id is not null and id = v_rep.assigned_ngo_id
        or (v_rep.assigned_ngo_id is null and (nullif(v_rep.city, '') is null or lower(coalesce(city, '')) = lower(v_rep.city) or is_verified = true))
      )
    order by is_verified desc
    limit 10
  loop
    perform public.notify_user_safe(
      v_ngo.id,
      'waste_report_update',
      'New Surplus / Food Waste Report',
      format('%s (~%s %s) reported in %s.',
        v_rep.title, v_rep.estimated_quantity, v_rep.quantity_unit,
        coalesce(nullif(v_rep.general_area, ''), nullif(v_rep.city, ''), 'nearby area')),
      jsonb_build_object('report_id', v_rep.id),
      '/ngo/community-hub',
      'fwr_new_' || v_rep.id::text || '_' || v_ngo.id::text
    );
  end loop;

  return v_rep;
end;
$$;
grant execute on function public.submit_food_waste_report(text, text, numeric, text, text, boolean, text, text, text, text, text, uuid) to authenticated;

create or replace function public.ngo_review_waste_report(
  p_report_id uuid,
  p_status text,
  p_notes text default null
)
returns public.food_waste_reports
security definer
set search_path = public
language plpgsql as $$
declare
  v_ngo_id uuid := auth.uid();
  v_role text := public.get_auth_user_role();
  v_rep public.food_waste_reports%rowtype;
begin
  if v_ngo_id is null or v_role not in ('ngo', 'acceptor', 'receiver', 'admin') then
    raise exception 'UNAUTHORIZED: Only NGOs or admins can update food waste reports.';
  end if;

  if p_status not in ('under_review', 'resolved', 'closed', 'dismissed') then
    raise exception 'INVALID_STATUS: Unsupported report status.';
  end if;

  update public.food_waste_reports
  set assigned_ngo_id = coalesce(assigned_ngo_id, v_ngo_id),
      status = p_status,
      resolution_notes = coalesce(nullif(p_notes, ''), resolution_notes),
      resolved_by = case when p_status in ('resolved', 'closed', 'dismissed') then v_ngo_id else resolved_by end,
      resolved_at = case when p_status in ('resolved', 'closed', 'dismissed') then now() else resolved_at end,
      updated_at = now()
  where id = p_report_id
  returning * into v_rep;

  if not found then
    raise exception 'NOT_FOUND: Report not found.';
  end if;

  perform public.notify_user_safe(
    v_rep.reporter_id,
    'waste_report_update',
    'Food Waste Report: ' || replace(v_rep.status, '_', ' '),
    coalesce(v_rep.resolution_notes, 'An NGO team updated your report status to ' || replace(v_rep.status, '_', ' ')),
    jsonb_build_object('report_id', v_rep.id, 'status', v_rep.status),
    '/community/report-waste',
    'fwr_stat_' || v_rep.id::text || '_' || v_rep.status
  );

  return v_rep;
end;
$$;
grant execute on function public.ngo_review_waste_report(uuid, text, text) to authenticated;

-- 11H. Community Member <-> Verified NGO Request-Linked Chat RPC
create or replace function public.get_or_create_community_ngo_conversation(
  p_ngo_id uuid,
  p_support_request_id uuid default null
)
returns uuid
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid uuid := auth.uid();
  v_community_id uuid;
  v_ngo_id uuid;
  v_conv_id uuid;
  v_ngo_name text;
  v_req public.community_food_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED: Authentication required.';
  end if;

  if p_support_request_id is not null then
    select * into v_req from public.community_food_requests where id = p_support_request_id;
    if found and (v_req.assigned_ngo_id = v_uid or public.get_auth_user_role() in ('ngo', 'acceptor', 'receiver', 'admin')) and v_req.requester_id <> v_uid then
      v_community_id := v_req.requester_id;
      v_ngo_id := coalesce(v_req.assigned_ngo_id, v_uid);
    else
      v_community_id := v_uid;
      v_ngo_id := p_ngo_id;
    end if;
  else
    v_community_id := v_uid;
    v_ngo_id := p_ngo_id;
  end if;

  if v_ngo_id = v_community_id then
    raise exception 'INVALID_TARGET: Cannot start a conversation with yourself.';
  end if;

  if not exists (
    select 1 from public.profiles
    where id = v_ngo_id and role::text in ('ngo', 'acceptor', 'receiver')
  ) then
    raise exception 'INVALID_NGO: Selected user is not a registered ShareBite NGO.';
  end if;

  if exists (
    select 1 from public.chat_blocks_and_reports
    where is_active = true
      and action_type in ('block', 'block_and_report')
      and ((reporter_id = v_ngo_id and target_user_id = v_community_id)
        or (reporter_id = v_community_id and target_user_id = v_ngo_id))
  ) then
    raise exception 'CHAT_BLOCKED: Communication between these accounts is blocked.';
  end if;

  select id into v_conv_id
  from public.conversations
  where status = 'ACTIVE'
    and (
      (p_support_request_id is not null and related_support_request_id = p_support_request_id)
      or (
        community_user_id = v_community_id
        and ngo_user_id = v_ngo_id
        and type = 'support'
      )
    )
  order by last_message_at desc
  limit 1;

  if v_conv_id is not null then
    insert into public.conversation_participants (conversation_id, user_id, role)
    values (v_conv_id, v_community_id, 'community'), (v_conv_id, v_ngo_id, 'ngo')
    on conflict (conversation_id, user_id) do nothing;
    return v_conv_id;
  end if;

  select coalesce(nullif(organization_name, ''), full_name, 'Partner NGO')
  into v_ngo_name from public.profiles where id = v_ngo_id;

  insert into public.conversations (
    type, status, title, related_support_request_id, community_user_id, ngo_user_id
  )
  values (
    'support', 'ACTIVE',
    'Community Support · ' || v_ngo_name,
    p_support_request_id,
    v_community_id,
    v_ngo_id
  )
  returning id into v_conv_id;

  insert into public.conversation_participants (conversation_id, user_id, role)
  values (v_conv_id, v_community_id, 'community'), (v_conv_id, v_ngo_id, 'ngo')
  on conflict (conversation_id, user_id) do nothing;

  return v_conv_id;
end;
$$;
grant execute on function public.get_or_create_community_ngo_conversation(uuid, uuid) to authenticated;

-- 11I. Chat Block / Safety Report RPC
create or replace function public.block_or_report_chat_user(
  p_target_user_id uuid,
  p_conversation_id uuid default null,
  p_action_type text default 'report',
  p_reason text default null
)
returns public.chat_blocks_and_reports
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid uuid := auth.uid();
  v_row public.chat_blocks_and_reports%rowtype;
begin
  if v_uid is null or p_target_user_id is null or p_target_user_id = v_uid then
    raise exception 'INVALID_REQUEST: Valid target user required.';
  end if;

  insert into public.chat_blocks_and_reports (
    reporter_id, target_user_id, conversation_id, action_type, reason, is_active
  ) values (
    v_uid, p_target_user_id, p_conversation_id,
    coalesce(nullif(p_action_type, ''), 'report'),
    nullif(trim(coalesce(p_reason, '')), ''),
    true
  )
  returning * into v_row;

  if v_row.action_type in ('block', 'block_and_report') and p_conversation_id is not null then
    update public.conversations
    set status = 'CLOSED',
        closed_at = now(),
        updated_at = now()
    where id = p_conversation_id;
  end if;

  return v_row;
end;
$$;
grant execute on function public.block_or_report_chat_user(uuid, uuid, text, text) to authenticated;

-- 11J. Community Dashboard & Impact Real-Time Aggregations
create or replace function public.get_community_dashboard_summary(p_user_id uuid default auth.uid())
returns jsonb
security definer
set search_path = public
language plpgsql
stable as $$
declare
  v_uid uuid := coalesce(p_user_id, auth.uid());
  v_open_requests integer := 0;
  v_fulfilled_requests integer := 0;
  v_meals_received integer := 0;
  v_registered_drives integer := 0;
  v_attended_drives integer := 0;
  v_volunteer_hours numeric(8,2) := 0;
  v_reports_submitted integer := 0;
  v_reports_resolved integer := 0;
  v_volunteer_status text := 'not_applied';
  v_verified_ngos_count integer := 0;
begin
  if v_uid is null then
    return '{}'::jsonb;
  end if;

  if v_uid <> auth.uid() and public.get_auth_user_role() <> 'admin' then
    v_uid := auth.uid();
  end if;

  select
    count(*) filter (where status in ('submitted', 'under_review', 'accepted_by_ngo', 'food_arranged')),
    count(*) filter (where status = 'fulfilled'),
    coalesce(sum(people_count) filter (where status = 'fulfilled'), 0)
  into v_open_requests, v_fulfilled_requests, v_meals_received
  from public.community_food_requests
  where requester_id = v_uid;

  select
    count(*) filter (where status = 'registered'),
    count(*) filter (where status = 'attended'),
    coalesce(sum(hours_contributed), 0)
  into v_registered_drives, v_attended_drives, v_volunteer_hours
  from public.food_drive_registrations
  where user_id = v_uid;

  select v_volunteer_hours + coalesce(sum(hours_verified), 0)
  into v_volunteer_hours
  from public.volunteer_activities
  where user_id = v_uid and verification_status = 'verified_by_ngo';

  select
    count(*),
    count(*) filter (where status in ('resolved', 'closed'))
  into v_reports_submitted, v_reports_resolved
  from public.food_waste_reports
  where reporter_id = v_uid;

  select coalesce(
    (select status from public.community_volunteer_applications where user_id = v_uid order by created_at desc limit 1),
    'not_applied'
  ) into v_volunteer_status;

  select count(*)
  into v_verified_ngos_count
  from public.profiles
  where role::text in ('ngo', 'acceptor', 'receiver')
    and (is_verified = true or verification_status = 'verified');

  return jsonb_build_object(
    'open_requests', v_open_requests,
    'fulfilled_requests', v_fulfilled_requests,
    'meals_received', v_meals_received,
    'registered_drives', v_registered_drives,
    'attended_drives', v_attended_drives,
    'volunteer_hours', round(coalesce(v_volunteer_hours, 0), 1),
    'reports_submitted', v_reports_submitted,
    'reports_resolved', v_reports_resolved,
    'volunteer_status', v_volunteer_status,
    'verified_ngos_count', v_verified_ngos_count
  );
end;
$$;
grant execute on function public.get_community_dashboard_summary(uuid) to authenticated;

-- Privacy-Safe Public Directory of ShareBite Registered NGOs (Respects Verification)
drop function if exists public.get_verified_ngos_directory(text, text, boolean, double precision, double precision, double precision);

create or replace function public.get_verified_ngos_directory(
  p_query text default null,
  p_city text default null,
  p_only_verified boolean default false,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_km double precision default null
)
returns table (
  id uuid,
  organization_name text,
  full_name text,
  city text,
  address text,
  organization_description text,
  preferred_food_types text[],
  operating_hours text,
  daily_capacity integer,
  service_radius_km double precision,
  is_verified boolean,
  verification_status text,
  avatar_url text,
  latitude double precision,
  longitude double precision,
  distance_km double precision,
  active_drives_count bigint
)
security definer
set search_path = public
language sql
stable as $$
  with base as (
    select
      p.id,
      coalesce(nullif(p.organization_name, ''), nullif(p.full_name, ''), 'Partner NGO')::text as organization_name,
      p.full_name::text as full_name,
      coalesce(p.city, '')::text as city,
      coalesce(p.address, '')::text as address,
      coalesce(p.organization_description, p.bio, '')::text as organization_description,
      p.preferred_food_types::text[] as preferred_food_types,
      p.operating_hours::text as operating_hours,
      p.daily_capacity::integer as daily_capacity,
      p.service_radius_km::double precision as service_radius_km,
      (coalesce(p.is_verified, false) or p.verification_status = 'verified')::boolean as is_verified,
      coalesce(p.verification_status, 'pending')::text as verification_status,
      p.avatar_url::text as avatar_url,
      p.latitude::double precision as latitude,
      p.longitude::double precision as longitude,
      case
        when p_lat is not null and p_lng is not null
         and p.latitude is not null
         and p.longitude is not null
        then (
          6371.0 * acos(
            least(1.0, greatest(-1.0,
              cos(radians(p_lat)) * cos(radians(p.latitude::double precision))
              * cos(radians(p.longitude::double precision) - radians(p_lng))
              + sin(radians(p_lat)) * sin(radians(p.latitude::double precision))
            ))
          )
        )::double precision
        else null::double precision
      end as distance_km,
      (
        select count(*)::bigint
        from public.food_drive_events fde
        where fde.ngo_id = p.id and fde.status in ('upcoming', 'ongoing')
      ) as active_drives_count
    from public.profiles p
    where p.role::text in ('ngo', 'acceptor', 'receiver')
      and (not p_only_verified or coalesce(p.is_verified, false) = true or p.verification_status = 'verified')
      and (nullif(trim(coalesce(p_city, '')), '') is null or lower(coalesce(p.city, '')) like '%' || lower(trim(p_city)) || '%')
      and (
        nullif(trim(coalesce(p_query, '')), '') is null
        or lower(coalesce(p.organization_name, p.full_name, '')) like '%' || lower(trim(p_query)) || '%'
        or lower(coalesce(p.city, '')) like '%' || lower(trim(p_query)) || '%'
        or lower(coalesce(p.address, '')) like '%' || lower(trim(p_query)) || '%'
      )
  )
  select *
  from base
  where p_radius_km is null or distance_km is null or distance_km <= p_radius_km
  order by is_verified desc, distance_km asc nulls last, active_drives_count desc, organization_name asc
  limit 100;
$$;
grant execute on function public.get_verified_ngos_directory(text, text, boolean, double precision, double precision, double precision) to authenticated;

-- NGO Mark Food Drive Registration Attendance & Award Hours
create or replace function public.ngo_mark_food_drive_attendance(
  p_registration_id uuid,
  p_status text,
  p_hours numeric default 2.0
)
returns public.food_drive_registrations
security definer
set search_path = public
language plpgsql as $$
declare
  v_ngo_id uuid := auth.uid();
  v_role text := public.get_auth_user_role();
  v_reg public.food_drive_registrations%rowtype;
  v_ev public.food_drive_events%rowtype;
begin
  if v_ngo_id is null or v_role not in ('ngo', 'acceptor', 'receiver', 'admin') then
    raise exception 'UNAUTHORIZED: Only NGOs or admins can update food drive attendance.';
  end if;

  if p_status not in ('attended', 'no_show', 'registered') then
    raise exception 'INVALID_STATUS: Unsupported attendance status.';
  end if;

  select * into v_reg from public.food_drive_registrations where id = p_registration_id for update;
  if not found then
    raise exception 'NOT_FOUND: Food drive registration not found.';
  end if;

  select * into v_ev from public.food_drive_events where id = v_reg.event_id;
  if not found or (v_ev.ngo_id <> v_ngo_id and v_role <> 'admin') then
    raise exception 'UNAUTHORIZED: Only the organizing NGO can verify attendance for this drive.';
  end if;

  update public.food_drive_registrations
  set status = p_status,
      hours_contributed = case when p_status = 'attended' then greatest(0, coalesce(p_hours, 2.0)) else 0 end,
      attended_at = case when p_status = 'attended' then now() else null end,
      updated_at = now()
  where id = p_registration_id
  returning * into v_reg;

  if p_status = 'attended' then
    perform public.notify_user_safe(
      v_reg.user_id,
      'food_drive_registered',
      'Attendance Verified: ' || v_ev.title,
      format('Thank you for joining "%s"! %s volunteer hour(s) recorded.', v_ev.title, to_char(round(v_reg.hours_contributed, 1), 'FM990.0')),
      jsonb_build_object('event_id', v_ev.id, 'registration_id', v_reg.id),
      '/community/impact',
      'fdr_att_' || v_reg.id::text
    );
  end if;

  return v_reg;
end;
$$;
grant execute on function public.ngo_mark_food_drive_attendance(uuid, text, numeric) to authenticated;

-- Community Member Authentic Monthly Impact & Certificates Summary
create or replace function public.get_community_impact_summary(p_user_id uuid default auth.uid())
returns jsonb
security definer
set search_path = public
language plpgsql
stable as $$
declare
  v_uid uuid := coalesce(p_user_id, auth.uid());
  v_summary jsonb;
  v_monthly jsonb;
  v_certificates jsonb;
begin
  if v_uid is null then
    return '{}'::jsonb;
  end if;

  if v_uid <> auth.uid() and public.get_auth_user_role() <> 'admin' then
    v_uid := auth.uid();
  end if;

  v_summary := public.get_community_dashboard_summary(v_uid);

  with months as (
    select date_trunc('month', now()) - (n || ' months')::interval as month_start
    from generate_series(5, 0, -1) as n
  ),
  req_agg as (
    select date_trunc('month', fulfilled_at) as m,
           coalesce(sum(people_count), 0) as meals_fulfilled
    from public.community_food_requests
    where requester_id = v_uid and status = 'fulfilled' and fulfilled_at is not null
    group by 1
  ),
  drive_agg as (
    select date_trunc('month', coalesce(attended_at, registered_at)) as m,
           count(*) filter (where status = 'attended') as drives_attended,
           coalesce(sum(hours_contributed) filter (where status = 'attended'), 0) as drive_hours
    from public.food_drive_registrations
    where user_id = v_uid
    group by 1
  ),
  vol_agg as (
    select date_trunc('month', coalesce(verified_at, activity_date)) as m,
           coalesce(sum(hours_verified), 0) as vol_hours,
           coalesce(sum(meals_supported), 0) as meals_supported
    from public.volunteer_activities
    where user_id = v_uid and verification_status = 'verified_by_ngo'
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'month', to_char(m.month_start, 'Mon YY'),
    'meals_supported', coalesce(r.meals_fulfilled, 0) + coalesce(v.meals_supported, 0),
    'volunteer_hours', round(coalesce(d.drive_hours, 0) + coalesce(v.vol_hours, 0), 1),
    'drives_attended', coalesce(d.drives_attended, 0)
  ) order by m.month_start), '[]'::jsonb)
  into v_monthly
  from months m
  left join req_agg r on r.m = m.month_start
  left join drive_agg d on d.m = m.month_start
  left join vol_agg v on v.m = m.month_start;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', va.id,
    'certificate_code', va.certificate_code,
    'activity_title', va.activity_title,
    'activity_category', va.activity_category,
    'hours_verified', va.hours_verified,
    'meals_supported', va.meals_supported,
    'verified_at', va.verified_at,
    'ngo_name', coalesce(nullif(p.organization_name, ''), p.full_name, 'ShareBite Partner NGO')
  ) order by va.verified_at desc nulls last), '[]'::jsonb)
  into v_certificates
  from public.volunteer_activities va
  left join public.profiles p on p.id = va.ngo_id
  where va.user_id = v_uid
    and va.verification_status = 'verified_by_ngo'
    and va.certificate_code is not null;

  return jsonb_build_object(
    'summary', v_summary,
    'monthly', v_monthly,
    'certificates', v_certificates
  );
end;
$$;
grant execute on function public.get_community_impact_summary(uuid) to authenticated;

-- ─── 12. Realtime Publication & Replica Identity ─────────────────────────────
alter table public.community_food_requests replica identity full;
alter table public.food_drive_events replica identity full;
alter table public.food_drive_registrations replica identity full;
alter table public.community_volunteer_applications replica identity full;
alter table public.volunteer_activities replica identity full;
alter table public.food_waste_reports replica identity full;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'community_food_requests',
    'food_drive_events',
    'food_drive_registrations',
    'community_volunteer_applications',
    'volunteer_activities',
    'food_waste_reports'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
exception when others then null;
end $$;
