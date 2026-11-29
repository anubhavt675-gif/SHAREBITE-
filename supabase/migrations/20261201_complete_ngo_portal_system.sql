-- ==============================================================================
-- ShareBite — Complete Real-Time NGO Portal PostgreSQL / Supabase Migration
-- File: supabase/migrations/20261201_complete_ngo_portal_system.sql
--
-- SAFE, ADDITIVE & IDEMPOTENT PRODUCTION MIGRATION:
-- - Zero destructive table drops, truncates, or RLS disabling.
-- - Preserves all existing accounts, roles, donations, claims, deliveries & chat.
-- - Adds normalized multi-donor request contributions, food safety inspections,
--   single-use QR/OTP handover verifications, inventory batch metadata,
--   individual beneficiary distribution ledger, NGO verification queue,
--   and private verification storage policies.
-- - Execution Order: Run AFTER all 20261123..20261130 migrations.
-- ==============================================================================

create extension if not exists pgcrypto;

-- ─── 1. Safe Enum Extensions ─────────────────────────────────────────────────
do $$ begin alter type public.notification_type add value if not exists 'food_request_contribution'; exception when others then null; end $$;
do $$ begin alter type public.notification_type add value if not exists 'inventory_expiring'; exception when others then null; end $$;
do $$ begin alter type public.notification_type add value if not exists 'volunteer_assigned'; exception when others then null; end $$;
do $$ begin alter type public.notification_type add value if not exists 'ngo_verification_submitted'; exception when others then null; end $$;
do $$ begin alter type public.notification_type add value if not exists 'quality_verified'; exception when others then null; end $$;
do $$ begin alter type public.notification_type add value if not exists 'verification_update'; exception when others then null; end $$;

do $$ begin alter type public.claim_status add value if not exists 'pickup_scheduled'; exception when others then null; end $$;
do $$ begin alter type public.claim_status add value if not exists 'received'; exception when others then null; end $$;
do $$ begin alter type public.claim_status add value if not exists 'quality_verified'; exception when others then null; end $$;
do $$ begin alter type public.claim_status add value if not exists 'completed'; exception when others then null; end $$;

-- ─── 2. Extend Existing Tables Safely ────────────────────────────────────────
-- 2a. ngo_claims: self-pickup lifecycle & volunteer assignment
alter table public.ngo_claims
  add column if not exists assigned_volunteer_id uuid references public.ngo_volunteers(id) on delete set null,
  add column if not exists assigned_volunteer_name text,
  add column if not exists pickup_scheduled_at timestamptz,
  add column if not exists arrived_at_ngo_at timestamptz,
  add column if not exists quality_verified_at timestamptz;

-- 2b. distribution_records: structured NGO Inventory batch metadata
alter table public.distribution_records
  add column if not exists batch_code text,
  add column if not exists food_name text,
  add column if not exists food_category text,
  add column if not exists expiry_at timestamptz,
  add column if not exists storage_location text,
  add column if not exists inspection_status text not null default 'approved',
  add column if not exists inventory_status text not null default 'available',
  add column if not exists discarded_quantity numeric(10,2) not null default 0,
  add column if not exists last_safety_inspection_id uuid;

update public.distribution_records dr
set
  batch_code = coalesce(dr.batch_code, 'SB-' || to_char(dr.created_at, 'YYYYMMDD') || '-' || upper(substring(dr.id::text, 1, 6))),
  food_name = coalesce(dr.food_name, fl.title, 'Rescued Food Batch'),
  food_category = coalesce(dr.food_category, fl.category::text, 'Other'),
  expiry_at = coalesce(dr.expiry_at, fl.available_until),
  inspection_status = case
    when dr.safety_concern or dr.status::text in ('rejected', 'cancelled') then 'rejected'
    when dr.quantity_rejected > 0 and greatest(0, dr.quantity_received - dr.quantity_rejected) > 0 then 'partially_approved'
    else coalesce(nullif(dr.inspection_status, ''), 'approved')
  end,
  inventory_status = case
    when dr.status::text = 'discarded' or coalesce(dr.discarded_quantity, 0) >= greatest(1, coalesce(dr.quantity_received, 1)) then 'discarded'
    when dr.safety_concern or dr.status::text in ('rejected', 'cancelled') then 'rejected'
    when coalesce(dr.quantity_remaining, 0) <= 0 and coalesce(dr.quantity_distributed, 0) > 0 then 'fully_distributed'
    when coalesce(dr.quantity_distributed, 0) > 0 and coalesce(dr.quantity_remaining, 0) > 0 then 'partially_distributed'
    else 'available'
  end
from public.food_listings fl
where dr.food_listing_id = fl.id
  and (dr.batch_code is null or dr.food_name is null);

create index if not exists idx_dist_records_ngo_inv
  on public.distribution_records (ngo_id, inventory_status, expiry_at asc nulls last);

-- 2c. notifications: idempotent event key to prevent duplicate notifications
alter table public.notifications
  add column if not exists event_key text;

create unique index if not exists uq_notifications_user_event_key
  on public.notifications (user_id, event_key)
  where event_key is not null;

-- 2d. profiles: optional dietary/storage capability metadata
alter table public.profiles
  add column if not exists storage_capacity_notes text;

-- ─── 3. New Normalized Tables ────────────────────────────────────────────────
-- 3a. Multi-donor contributions toward NGO Food Requests
create table if not exists public.food_request_contributions (
  id uuid primary key default gen_random_uuid(),
  food_request_id uuid not null references public.food_requests(id) on delete cascade,
  donor_id uuid not null references public.profiles(id) on delete cascade,
  food_listing_id uuid references public.food_listings(id) on delete set null,
  quantity_contributed numeric(10,2) not null check (quantity_contributed > 0),
  quantity_unit text not null default 'servings',
  status text not null default 'confirmed'
    check (status in ('pledged', 'in_progress', 'confirmed', 'cancelled')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_frc_request_listing
  on public.food_request_contributions (food_request_id, food_listing_id)
  where food_listing_id is not null and status <> 'cancelled';

create index if not exists idx_frc_request on public.food_request_contributions (food_request_id, created_at desc);
create index if not exists idx_frc_donor on public.food_request_contributions (donor_id, created_at desc);

-- 3b. Food Safety Inspections (checklist prior to distributable stock entry)
create table if not exists public.food_safety_inspections (
  id uuid primary key default gen_random_uuid(),
  food_listing_id uuid references public.food_listings(id) on delete set null,
  claim_id uuid references public.ngo_claims(id) on delete set null,
  delivery_task_id uuid references public.delivery_tasks(id) on delete set null,
  distribution_record_id uuid references public.distribution_records(id) on delete set null,
  ngo_id uuid not null references public.profiles(id) on delete cascade,
  inspected_by uuid not null references public.profiles(id) on delete cascade,
  packaging_condition text not null default 'intact'
    check (packaging_condition in ('intact', 'minor_wear', 'damaged')),
  preparation_time_verified boolean not null default true,
  expiry_verified boolean not null default true,
  storage_transport_ok boolean not null default true,
  allergens_checked boolean not null default true,
  visible_contamination boolean not null default false,
  verified_quantity numeric(10,2) not null check (verified_quantity >= 0),
  rejected_quantity numeric(10,2) not null default 0 check (rejected_quantity >= 0),
  decision text not null
    check (decision in ('approved', 'partially_approved', 'quarantined', 'rejected')),
  rejection_reason text,
  inspection_notes text,
  inspected_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_safety_inspections_ngo on public.food_safety_inspections (ngo_id, inspected_at desc);

-- 3c. Single-Use QR / OTP Delivery Handover Verifications
create table if not exists public.delivery_verifications (
  id uuid primary key default gen_random_uuid(),
  delivery_task_id uuid references public.delivery_tasks(id) on delete cascade,
  claim_id uuid references public.ngo_claims(id) on delete cascade,
  ngo_id uuid not null references public.profiles(id) on delete cascade,
  otp_code text not null,
  qr_token text not null unique,
  generated_by uuid references public.profiles(id) on delete set null,
  expires_at timestamptz not null,
  max_attempts integer not null default 5 check (max_attempts > 0),
  attempts_count integer not null default 0 check (attempts_count >= 0),
  is_used boolean not null default false,
  verified_at timestamptz,
  verified_by uuid references public.profiles(id) on delete set null,
  verification_method text check (verification_method in ('otp', 'qr_scan', 'manual_token')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_delivery_verif_target check (delivery_task_id is not null or claim_id is not null)
);

create index if not exists idx_delivery_verif_claim on public.delivery_verifications (claim_id) where claim_id is not null;
create index if not exists idx_delivery_verif_task on public.delivery_verifications (delivery_task_id) where delivery_task_id is not null;

-- 3d. Individual Auditable Food Distribution Log Events (Batch -> Beneficiaries)
create table if not exists public.food_distributions (
  id uuid primary key default gen_random_uuid(),
  distribution_record_id uuid not null references public.distribution_records(id) on delete cascade,
  ngo_id uuid not null references public.profiles(id) on delete cascade,
  volunteer_id uuid references public.ngo_volunteers(id) on delete set null,
  volunteer_name text,
  recorded_by uuid not null references public.profiles(id) on delete cascade,
  quantity_distributed numeric(10,2) not null check (quantity_distributed > 0),
  quantity_unit text not null default 'servings',
  people_served integer not null default 0 check (people_served >= 0),
  distribution_location text,
  distribution_method text not null default 'shelter_meal',
  distributed_at timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_food_distributions_ngo on public.food_distributions (ngo_id, distributed_at desc);
create index if not exists idx_food_distributions_batch on public.food_distributions (distribution_record_id);

-- 3e. Organization Volunteer Assignments Ledger
create table if not exists public.volunteer_assignments (
  id uuid primary key default gen_random_uuid(),
  ngo_id uuid not null references public.profiles(id) on delete cascade,
  volunteer_id uuid not null references public.ngo_volunteers(id) on delete cascade,
  claim_id uuid references public.ngo_claims(id) on delete set null,
  distribution_record_id uuid references public.distribution_records(id) on delete set null,
  task_type text not null default 'self_pickup' check (task_type in ('self_pickup', 'distribution', 'inspection')),
  task_title text not null,
  status text not null default 'assigned' check (status in ('assigned', 'in_progress', 'completed', 'cancelled')),
  assigned_by uuid references public.profiles(id) on delete set null,
  assigned_at timestamptz not null default now(),
  completed_at timestamptz,
  notes text
);

create index if not exists idx_vol_assign_ngo on public.volunteer_assignments (ngo_id, status, assigned_at desc);

-- 3f. Formal NGO Verification Applications
create table if not exists public.ngo_verifications (
  id uuid primary key default gen_random_uuid(),
  ngo_id uuid not null unique references public.profiles(id) on delete cascade,
  organization_name text not null,
  registration_number text not null,
  registration_type text not null default 'NGO Darpan / 12A / 80G',
  contact_person text not null default '',
  contact_phone text,
  address text not null default '',
  city text,
  state text,
  pincode text,
  document_paths text[] not null default '{}',
  status text not null default 'pending'
    check (status in ('pending', 'under_review', 'verified', 'rejected')),
  reviewer_id uuid references public.profiles(id) on delete set null,
  reviewer_notes text,
  rejection_reason text,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.ngo_verifications
  add column if not exists contact_person text not null default '',
  add column if not exists contact_phone text,
  add column if not exists address text not null default '',
  add column if not exists state text,
  add column if not exists pincode text,
  add column if not exists reviewer_id uuid references public.profiles(id) on delete set null,
  add column if not exists rejection_reason text;

create index if not exists idx_ngo_verifications_status on public.ngo_verifications (status, submitted_at desc);

-- ─── 4. Private Storage Bucket for NGO Verification Documents ────────────────
insert into storage.buckets (id, name, public)
values ('ngo-verification-docs', 'ngo-verification-docs', false)
on conflict (id) do update set public = false;

drop policy if exists "ngo_verif_docs_owner_or_admin_select" on storage.objects;
create policy "ngo_verif_docs_owner_or_admin_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'ngo-verification-docs'
    and (
      owner = auth.uid()
      or (storage.foldername(name))[1] = auth.uid()::text
      or public.get_auth_user_role() = 'admin'
    )
  );

drop policy if exists "ngo_verif_docs_owner_insert" on storage.objects;
create policy "ngo_verif_docs_owner_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ngo-verification-docs'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.get_auth_user_role() in ('ngo', 'receiver', 'acceptor', 'admin')
    )
  );

-- ─── 5. Row Level Security on All New Tables ─────────────────────────────────
alter table public.food_request_contributions enable row level security;
alter table public.food_safety_inspections    enable row level security;
alter table public.delivery_verifications     enable row level security;
alter table public.food_distributions         enable row level security;
alter table public.volunteer_assignments      enable row level security;
alter table public.ngo_verifications          enable row level security;

-- food_request_contributions
drop policy if exists "frc_select" on public.food_request_contributions;
create policy "frc_select" on public.food_request_contributions
  for select to authenticated
  using (
    donor_id = auth.uid()
    or public.get_auth_user_role() = 'admin'
    or exists (
      select 1 from public.food_requests fr
      where fr.id = food_request_contributions.food_request_id
        and fr.ngo_id = auth.uid()
    )
  );

drop policy if exists "frc_insert" on public.food_request_contributions;
create policy "frc_insert" on public.food_request_contributions
  for insert to authenticated
  with check (donor_id = auth.uid());

-- food_safety_inspections
drop policy if exists "safety_insp_org_select" on public.food_safety_inspections;
create policy "safety_insp_org_select" on public.food_safety_inspections
  for select to authenticated
  using (
    ngo_id = auth.uid()
    or public.get_auth_user_role() = 'admin'
    or exists (
      select 1 from public.food_listings fl
      where fl.id = food_safety_inspections.food_listing_id
        and fl.donor_id = auth.uid()
    )
  );

drop policy if exists "safety_insp_org_insert" on public.food_safety_inspections;
create policy "safety_insp_org_insert" on public.food_safety_inspections
  for insert to authenticated
  with check (
    ngo_id = auth.uid()
    and inspected_by = auth.uid()
    and public.get_auth_user_role() in ('ngo', 'receiver', 'acceptor', 'admin')
  );

-- delivery_verifications: authorized delivery/claim participants only
drop policy if exists "delivery_verif_select" on public.delivery_verifications;
create policy "delivery_verif_select" on public.delivery_verifications
  for select to authenticated
  using (
    ngo_id = auth.uid()
    or public.get_auth_user_role() = 'admin'
    or exists (
      select 1 from public.delivery_tasks dt
      left join public.riders r on r.id = dt.rider_id
      where dt.id = delivery_verifications.delivery_task_id
        and (dt.donor_id = auth.uid() or r.user_id = auth.uid())
    )
    or exists (
      select 1 from public.ngo_claims nc
      join public.food_listings fl on fl.id = nc.food_listing_id
      where nc.id = delivery_verifications.claim_id
        and (nc.ngo_id = auth.uid() or fl.donor_id = auth.uid())
    )
  );

-- food_distributions
drop policy if exists "food_distributions_org_select" on public.food_distributions;
create policy "food_distributions_org_select" on public.food_distributions
  for select to authenticated
  using (ngo_id = auth.uid() or public.get_auth_user_role() = 'admin');

drop policy if exists "food_distributions_org_insert" on public.food_distributions;
create policy "food_distributions_org_insert" on public.food_distributions
  for insert to authenticated
  with check (
    ngo_id = auth.uid()
    and recorded_by = auth.uid()
    and public.get_auth_user_role() in ('ngo', 'receiver', 'acceptor', 'admin')
  );

-- volunteer_assignments: NGOs manage their org; linked volunteer users can view ONLY their own assignments
drop policy if exists "vol_assign_select" on public.volunteer_assignments;
create policy "vol_assign_select" on public.volunteer_assignments
  for select to authenticated
  using (
    ngo_id = auth.uid()
    or public.get_auth_user_role() = 'admin'
    or exists (
      select 1 from public.ngo_volunteers nv
      where nv.id = volunteer_assignments.volunteer_id
        and nv.profile_id = auth.uid()
        and nv.is_active = true
    )
  );

drop policy if exists "vol_assign_manage" on public.volunteer_assignments;
create policy "vol_assign_manage" on public.volunteer_assignments
  for all to authenticated
  using (ngo_id = auth.uid() or public.get_auth_user_role() = 'admin')
  with check (ngo_id = auth.uid() or public.get_auth_user_role() = 'admin');

-- ngo_verifications
drop policy if exists "ngo_verif_select" on public.ngo_verifications;
create policy "ngo_verif_select" on public.ngo_verifications
  for select to authenticated
  using (ngo_id = auth.uid() or public.get_auth_user_role() = 'admin');

drop policy if exists "ngo_verif_insert_own" on public.ngo_verifications;
create policy "ngo_verif_insert_own" on public.ngo_verifications
  for insert to authenticated
  with check (ngo_id = auth.uid() and status in ('pending', 'under_review'));

drop policy if exists "ngo_verif_update_admin_or_resubmit" on public.ngo_verifications;
create policy "ngo_verif_update_admin_or_resubmit" on public.ngo_verifications
  for update to authenticated
  using (ngo_id = auth.uid() or public.get_auth_user_role() = 'admin')
  with check (
    public.get_auth_user_role() = 'admin'
    or (ngo_id = auth.uid() and status in ('pending', 'under_review'))
  );

-- Restrict direct rider_location_updates SELECT to strictly active assignments & authorized roles
drop policy if exists "loc_select_participants" on public.rider_location_updates;
create policy "loc_select_participants" on public.rider_location_updates
  for select to authenticated
  using (
    public.get_auth_user_role() = 'admin'
    or exists (
      select 1 from public.riders r
      where r.id = rider_location_updates.rider_id
        and r.user_id = auth.uid()
    )
    or (
      rider_location_updates.delivery_task_id is not null
      and exists (
        select 1 from public.delivery_tasks dt
        where dt.id = rider_location_updates.delivery_task_id
          and dt.status::text in ('rider_assigned', 'going_to_pickup', 'arrived_at_pickup', 'food_collected', 'in_transit')
          and (dt.donor_id = auth.uid() or dt.ngo_id = auth.uid())
      )
    )
  );

-- ─── 6. Secure PostgreSQL RPCs ───────────────────────────────────────────────

-- 6a. Auto-notify nearby Donors whenever an NGO creates/activates a Food Request
create or replace function public.notify_nearby_donors_on_food_request()
returns trigger
security definer
set search_path = public
language plpgsql as $$
declare
  v_ngo_name text;
  v_donor record;
begin
  if new.status not in ('OPEN', 'PARTIALLY_FULFILLED') then
    return new;
  end if;

  select coalesce(organization_name, full_name, 'Partner NGO') into v_ngo_name
  from public.profiles where id = new.ngo_id;

  for v_donor in
    select p.id
    from public.profiles p
    where p.id <> new.ngo_id
      and p.role::text in ('donor', 'partner', 'household')
      and (
        new.latitude is null or new.longitude is null
        or p.latitude is null or p.longitude is null
        or ST_DWithin(
          coalesce(p.location, ST_SetSRID(ST_MakePoint(p.longitude, p.latitude), 4326)::geography),
          ST_SetSRID(ST_MakePoint(new.longitude, new.latitude), 4326)::geography,
          30000.0
        )
      )
    limit 40
  loop
    insert into public.notifications (
      user_id, type, title, message, data, action_url, event_key
    ) values (
      v_donor.id,
      'new_donation',
      case when new.urgency = 'urgent' then 'Urgent NGO Food Request Nearby' else 'New NGO Food Request' end,
      v_ngo_name || ' needs ' || new.required_quantity || ' ' || coalesce(new.quantity_unit, 'servings') || ' (' || coalesce(new.title, new.food_type) || ').',
      jsonb_build_object('food_request_id', new.id, 'ngo_id', new.ngo_id, 'urgency', new.urgency),
      '/donations/new?requestId=' || new.id::text,
      'req_open:' || new.id::text || ':' || v_donor.id::text
    )
    on conflict (user_id, event_key) where event_key is not null do nothing;
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_notify_donors_on_food_request on public.food_requests;
create trigger trg_notify_donors_on_food_request
  after insert on public.food_requests
  for each row execute function public.notify_nearby_donors_on_food_request();

-- 6b. Multi-Donor Atomic Contribution Toward NGO Food Request
drop function if exists public.contribute_to_food_request(uuid, uuid, numeric, text);
create or replace function public.contribute_to_food_request(
  p_food_request_id      uuid,
  p_food_listing_id      uuid,
  p_quantity_contributed numeric,
  p_notes                text default null
)
returns jsonb
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid         uuid := auth.uid();
  v_req         public.food_requests%rowtype;
  v_listing     public.food_listings%rowtype;
  v_remaining   numeric;
  v_alloc       numeric;
  v_new_fulfill numeric;
  v_new_status  text;
  v_contrib_id  uuid;
  v_donor_name  text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_req from public.food_requests where id = p_food_request_id for update;
  if not found then
    raise exception 'Food request not found';
  end if;

  if v_req.status not in ('OPEN', 'PARTIALLY_FULFILLED') then
    raise exception 'This food request is no longer accepting contributions (status: %)', v_req.status;
  end if;

  if v_req.needed_by is not null and v_req.needed_by <= now() then
    update public.food_requests set status = 'EXPIRED', updated_at = now() where id = p_food_request_id;
    raise exception 'This food request deadline has passed';
  end if;

  select * into v_listing from public.food_listings where id = p_food_listing_id for update;
  if not found then
    raise exception 'Food listing not found';
  end if;
  if v_listing.donor_id <> v_uid and public.get_auth_user_role() <> 'admin' then
    raise exception 'Only the owner donor can pledge their listing to a request';
  end if;

  v_remaining := greatest(0, coalesce(v_req.required_quantity, 0) - coalesce(v_req.fulfilled_quantity, 0));
  if v_remaining <= 0 then
    update public.food_requests set status = 'FULFILLED', updated_at = now() where id = p_food_request_id;
    raise exception 'OVER_ALLOCATION: This food request is already 100%% fulfilled.';
  end if;

  v_alloc := greatest(0, coalesce(p_quantity_contributed, 0));
  if v_alloc <= 0 then
    raise exception 'Contribution quantity must be positive';
  end if;
  if v_alloc > v_remaining then
    raise exception 'OVER_ALLOCATION: Only % % remaining on this request (requested %)',
      v_remaining, coalesce(v_req.quantity_unit, 'servings'), v_alloc;
  end if;

  insert into public.food_request_contributions (
    food_request_id, donor_id, food_listing_id,
    quantity_contributed, quantity_unit, status, notes
  )
  values (
    p_food_request_id, v_uid, p_food_listing_id,
    v_alloc, coalesce(v_req.quantity_unit, v_listing.quantity_unit, 'servings'),
    'confirmed', p_notes
  )
  returning id into v_contrib_id;

  v_new_fulfill := coalesce(v_req.fulfilled_quantity, 0) + v_alloc;
  v_new_status := case
    when v_new_fulfill >= coalesce(v_req.required_quantity, 0) then 'FULFILLED'
    else 'PARTIALLY_FULFILLED'
  end;

  update public.food_requests
  set
    fulfilled_quantity = v_new_fulfill,
    status = v_new_status,
    updated_at = now()
  where id = p_food_request_id;

  select coalesce(organization_name, full_name, 'A Donor') into v_donor_name
  from public.profiles where id = v_uid;

  insert into public.notifications (
    user_id, type, title, message, data, related_food_id, action_url, event_key
  ) values (
    v_req.ngo_id,
    'food_request_contribution',
    case when v_new_status = 'FULFILLED' then 'Food Request Fully Fulfilled!' else 'New Donor Contribution Received!' end,
    v_donor_name || ' contributed ' || v_alloc || ' ' || coalesce(v_req.quantity_unit, 'servings') || ' toward "' || coalesce(v_req.title, 'your request') || '".',
    jsonb_build_object(
      'food_request_id', p_food_request_id,
      'contribution_id', v_contrib_id,
      'food_listing_id', p_food_listing_id,
      'fulfilled_quantity', v_new_fulfill,
      'required_quantity', v_req.required_quantity,
      'status', v_new_status
    ),
    p_food_listing_id,
    '/ngo/food-requests',
    'frc:' || v_contrib_id::text
  )
  on conflict (user_id, event_key) where event_key is not null do nothing;

  return jsonb_build_object(
    'contribution_id', v_contrib_id,
    'fulfilled_quantity', v_new_fulfill,
    'required_quantity', v_req.required_quantity,
    'remaining_quantity', greatest(0, v_req.required_quantity - v_new_fulfill),
    'status', v_new_status
  );
end;
$$;
revoke all on function public.contribute_to_food_request(uuid, uuid, numeric, text) from public;
grant execute on function public.contribute_to_food_request(uuid, uuid, numeric, text) to authenticated;

-- 6c. NGO Self-Pickup Volunteer Assignment & Stage Advancement
drop function if exists public.ngo_assign_volunteer(uuid, uuid, text);
create or replace function public.ngo_assign_volunteer(
  p_claim_id     uuid,
  p_volunteer_id uuid,
  p_notes        text default null
)
returns boolean
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid   uuid := auth.uid();
  v_claim public.ngo_claims%rowtype;
  v_vol   public.ngo_volunteers%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  select * into v_claim from public.ngo_claims where id = p_claim_id for update;
  if not found then raise exception 'Collection claim not found'; end if;
  if v_claim.ngo_id <> v_uid and public.get_auth_user_role() <> 'admin' then
    raise exception 'Unauthorized: only the owning NGO can assign volunteers';
  end if;

  select * into v_vol from public.ngo_volunteers where id = p_volunteer_id for update;
  if not found or v_vol.ngo_id <> v_claim.ngo_id then
    raise exception 'Volunteer does not belong to your organization';
  end if;
  if not coalesce(v_vol.is_active, true) then
    raise exception 'Disabled volunteers cannot be assigned';
  end if;

  update public.ngo_claims
  set
    assigned_volunteer_id = v_vol.id,
    assigned_volunteer_name = v_vol.full_name,
    status = case
      when status::text = 'confirmed' then 'pickup_scheduled'::public.claim_status
      else status
    end,
    pickup_scheduled_at = coalesce(pickup_scheduled_at, now()),
    updated_at = now()
  where id = p_claim_id;

  update public.ngo_volunteers
  set
    assigned_claim_id = p_claim_id,
    assigned_task_label = 'Pickup · Claim ' || upper(substring(p_claim_id::text, 1, 6)),
    is_available = false,
    updated_at = now()
  where id = v_vol.id;

  insert into public.volunteer_assignments (
    ngo_id, volunteer_id, claim_id, task_type, task_title, status, assigned_by, notes
  ) values (
    v_claim.ngo_id,
    v_vol.id,
    p_claim_id,
    'self_pickup',
    'Self-Pickup Collection Assignment',
    'assigned',
    v_uid,
    p_notes
  );

  if v_vol.profile_id is not null then
    insert into public.notifications (
      user_id, type, title, message, related_claim_id, action_url, event_key
    ) values (
      v_vol.profile_id,
      'volunteer_assigned',
      'New Pickup Assignment',
      'You have been assigned a food collection for ' || coalesce(v_claim.ngo_name, 'your NGO') || '.',
      p_claim_id,
      '/ngo/collections',
      'vol_assign:' || p_claim_id::text || ':' || v_vol.id::text
    )
    on conflict (user_id, event_key) where event_key is not null do nothing;
  end if;

  return true;
end;
$$;
revoke all on function public.ngo_assign_volunteer(uuid, uuid, text) from public;
grant execute on function public.ngo_assign_volunteer(uuid, uuid, text) to authenticated;

-- 6d. Single-Use QR / OTP Delivery Verification Token RPCs
drop function if exists public.generate_handover_verification(uuid, uuid);
create or replace function public.generate_handover_verification(
  p_task_id  uuid default null,
  p_claim_id uuid default null
)
returns jsonb
security definer
set search_path = public, extensions
language plpgsql as $$
declare
  v_uid   uuid := auth.uid();
  v_task  public.delivery_tasks%rowtype;
  v_claim public.ngo_claims%rowtype;
  v_ngo   uuid;
  v_existing public.delivery_verifications%rowtype;
  v_otp   text;
  v_token text;
  v_exp   timestamptz;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if p_task_id is null and p_claim_id is null then
    raise exception 'Task ID or Claim ID is required';
  end if;

  if p_task_id is not null then
    select * into v_task from public.delivery_tasks where id = p_task_id;
    if not found then raise exception 'Delivery task not found'; end if;
    v_ngo := v_task.ngo_id;
    p_claim_id := coalesce(p_claim_id, v_task.claim_id);
  end if;

  if p_claim_id is not null then
    select * into v_claim from public.ngo_claims where id = p_claim_id;
    if not found then raise exception 'Claim not found'; end if;
    v_ngo := coalesce(v_ngo, v_claim.ngo_id);
  end if;

  if v_ngo is null or (
    v_ngo <> v_uid
    and coalesce(v_task.donor_id, '00000000-0000-0000-0000-000000000000'::uuid) <> v_uid
    and public.get_auth_user_role() <> 'admin'
  ) then
    raise exception 'Unauthorized to access handover verification token';
  end if;

  select * into v_existing
  from public.delivery_verifications
  where (p_task_id is not null and delivery_task_id = p_task_id)
     or (p_claim_id is not null and claim_id = p_claim_id)
  order by created_at desc
  limit 1;

  if found and not v_existing.is_used and v_existing.expires_at > now() then
    return jsonb_build_object(
      'id', v_existing.id,
      'otp_code', v_existing.otp_code,
      'qr_token', v_existing.qr_token,
      'expires_at', v_existing.expires_at,
      'attempts_count', v_existing.attempts_count,
      'max_attempts', v_existing.max_attempts,
      'is_used', v_existing.is_used
    );
  end if;

  v_otp := upper(substring(coalesce(v_task.dropoff_code, v_claim.pickup_code, md5(random()::text || clock_timestamp()::text)), 1, 6));
  v_token := 'SBV1-' || upper(encode(gen_random_bytes(10), 'hex'));
  v_exp := now() + interval '24 hours';

  insert into public.delivery_verifications (
    delivery_task_id, claim_id, ngo_id, otp_code, qr_token, generated_by, expires_at
  ) values (
    p_task_id, p_claim_id, v_ngo, v_otp, v_token, v_uid, v_exp
  )
  returning * into v_existing;

  return jsonb_build_object(
    'id', v_existing.id,
    'otp_code', v_existing.otp_code,
    'qr_token', v_existing.qr_token,
    'expires_at', v_existing.expires_at,
    'attempts_count', v_existing.attempts_count,
    'max_attempts', v_existing.max_attempts,
    'is_used', v_existing.is_used
  );
end;
$$;
revoke all on function public.generate_handover_verification(uuid, uuid) from public;
grant execute on function public.generate_handover_verification(uuid, uuid) to authenticated;

drop function if exists public.verify_handover_token(uuid, uuid, text, text);
create or replace function public.verify_handover_token(
  p_claim_id    uuid default null,
  p_task_id     uuid default null,
  p_code_or_qr  text default '',
  p_method      text default 'otp'
)
returns jsonb
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid   uuid := auth.uid();
  v_ver   public.delivery_verifications%rowtype;
  v_input text := upper(trim(coalesce(p_code_or_qr, '')));
  v_task  public.delivery_tasks%rowtype;
  v_claim public.ngo_claims%rowtype;
  v_ok    boolean := false;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if v_input = '' then raise exception 'Verification code or QR token is required'; end if;

  select * into v_ver
  from public.delivery_verifications
  where (p_task_id is not null and delivery_task_id = p_task_id)
     or (p_claim_id is not null and claim_id = p_claim_id)
  order by created_at desc
  limit 1
  for update;

  if not found then
    -- Lazily initialize if not generated yet for an active claim/task
    perform public.generate_handover_verification(p_task_id, p_claim_id);
    select * into v_ver
    from public.delivery_verifications
    where (p_task_id is not null and delivery_task_id = p_task_id)
       or (p_claim_id is not null and claim_id = p_claim_id)
    order by created_at desc
    limit 1
    for update;
  end if;

  if v_ver.ngo_id <> v_uid and public.get_auth_user_role() <> 'admin' then
    raise exception 'Unauthorized: only authorized NGO staff can verify handover';
  end if;

  if v_ver.is_used then
    raise exception 'DUPLICATE_VERIFICATION: This handover code/QR token has already been used.';
  end if;

  if v_ver.expires_at <= now() then
    raise exception 'TOKEN_EXPIRED: Handover verification token has expired.';
  end if;

  if v_ver.attempts_count >= v_ver.max_attempts then
    raise exception 'ATTEMPT_LIMIT_EXCEEDED: Maximum verification attempts reached for this handover.';
  end if;

  if p_task_id is not null then select * into v_task from public.delivery_tasks where id = p_task_id; end if;
  if p_claim_id is not null then select * into v_claim from public.ngo_claims where id = p_claim_id; end if;

  if v_input = upper(v_ver.otp_code)
     or v_input = upper(v_ver.qr_token)
     or (v_task.dropoff_code is not null and v_input = upper(trim(v_task.dropoff_code)))
     or (v_claim.pickup_code is not null and v_input = upper(trim(v_claim.pickup_code)))
  then
    v_ok := true;
  end if;

  if not v_ok then
    update public.delivery_verifications
    set attempts_count = attempts_count + 1, updated_at = now()
    where id = v_ver.id;
    raise exception 'INVALID_TOKEN: Invalid verification code (% of % attempts used)',
      v_ver.attempts_count + 1, v_ver.max_attempts;
  end if;

  update public.delivery_verifications
  set
    is_used = true,
    verified_at = now(),
    verified_by = v_uid,
    verification_method = case
      when p_method in ('otp', 'qr_scan', 'manual_token') then p_method
      else 'otp'
    end,
    updated_at = now()
  where id = v_ver.id;

  if p_claim_id is not null then
    update public.ngo_claims
    set arrived_at_ngo_at = coalesce(arrived_at_ngo_at, now()),
        status = case when status::text in ('confirmed', 'pickup_scheduled', 'food_collected', 'in_transit') then 'received'::public.claim_status else status end,
        updated_at = now()
    where id = p_claim_id;
  end if;

  return jsonb_build_object(
    'verified', true,
    'verification_id', v_ver.id,
    'verified_at', now(),
    'safety_note', 'Handover identity confirmed. Complete Food Safety Checklist before inventory admission.'
  );
end;
$$;
revoke all on function public.verify_handover_token(uuid, uuid, text, text) from public;
grant execute on function public.verify_handover_token(uuid, uuid, text, text) to authenticated;

-- 6e. Food Safety Inspection & Receipt Admission RPC
drop function if exists public.submit_food_safety_inspection(uuid, uuid, text, boolean, boolean, boolean, boolean, boolean, numeric, numeric, text, text, text, text);
create or replace function public.submit_food_safety_inspection(
  p_claim_id                  uuid default null,
  p_task_id                   uuid default null,
  p_packaging_condition       text default 'intact',
  p_preparation_time_verified boolean default true,
  p_expiry_verified           boolean default true,
  p_storage_transport_ok      boolean default true,
  p_allergens_checked         boolean default true,
  p_visible_contamination     boolean default false,
  p_verified_quantity         numeric default 0,
  p_rejected_quantity         numeric default 0,
  p_decision                  text default 'approved',
  p_rejection_reason          text default null,
  p_inspection_notes          text default null,
  p_storage_location          text default null
)
returns jsonb
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid           uuid := auth.uid();
  v_claim         public.ngo_claims%rowtype;
  v_task          public.delivery_tasks%rowtype;
  v_food          public.food_listings%rowtype;
  v_ngo_id        uuid;
  v_listing_id    uuid;
  v_approved_qty  numeric := 0;
  v_rejected_qty  numeric := greatest(0, coalesce(p_rejected_quantity, 0));
  v_total_qty     numeric := greatest(0, coalesce(p_verified_quantity, 0));
  v_safety_flag   boolean := false;
  v_inv_status    text;
  v_dist_id       uuid;
  v_insp_id       uuid;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if public.get_auth_user_role() not in ('ngo', 'receiver', 'acceptor', 'admin') then
    raise exception 'Unauthorized: only NGO staff may record food safety inspections';
  end if;

  if p_task_id is not null then
    select * into v_task from public.delivery_tasks where id = p_task_id for update;
    if found then
      p_claim_id := coalesce(p_claim_id, v_task.claim_id);
      v_ngo_id := v_task.ngo_id;
      v_listing_id := v_task.food_listing_id;
    end if;
  end if;

  if p_claim_id is not null then
    select * into v_claim from public.ngo_claims where id = p_claim_id for update;
    if found then
      v_ngo_id := coalesce(v_ngo_id, v_claim.ngo_id);
      v_listing_id := coalesce(v_listing_id, v_claim.food_listing_id);
    end if;
  end if;

  if v_ngo_id is null or (v_ngo_id <> v_uid and public.get_auth_user_role() <> 'admin') then
    raise exception 'Unauthorized inspection target';
  end if;

  if v_listing_id is not null then
    select * into v_food from public.food_listings where id = v_listing_id;
  end if;

  if p_decision in ('rejected', 'quarantined') or p_visible_contamination then
    v_safety_flag := true;
    v_approved_qty := 0;
    v_rejected_qty := greatest(v_rejected_qty, v_total_qty);
    v_inv_status := case when p_decision = 'quarantined' then 'quarantined' else 'rejected' end;
  elsif p_decision = 'partially_approved' then
    v_approved_qty := greatest(0, v_total_qty - v_rejected_qty);
    v_inv_status := case
      when v_approved_qty <= 0 then 'rejected'
      when v_food.available_until is not null and v_food.available_until <= now() then 'expired'
      when v_food.available_until is not null and v_food.available_until <= now() + interval '4 hours' then 'expiring_soon'
      else 'available'
    end;
  else
    v_approved_qty := v_total_qty;
    v_inv_status := case
      when v_food.available_until is not null and v_food.available_until <= now() then 'expired'
      when v_food.available_until is not null and v_food.available_until <= now() + interval '4 hours' then 'expiring_soon'
      else 'available'
    end;
  end if;

  -- Reuse existing distribution_record if one exists for this claim/task cleanly
  select id into v_dist_id
  from public.distribution_records
  where (p_claim_id is not null and claim_id = p_claim_id)
     or (p_task_id is not null and delivery_task_id = p_task_id)
  limit 1
  for update;

  if v_dist_id is null then
    insert into public.distribution_records (
      food_listing_id, claim_id, delivery_task_id, ngo_id, recorded_by,
      quantity_received, quantity_distributed, quantity_remaining, quantity_rejected,
      quantity_unit, distribution_date, condition_notes, safety_concern, safety_notes,
      status, receipt_confirmed_at,
      batch_code, food_name, food_category, expiry_at, storage_location,
      inspection_status, inventory_status
    ) values (
      v_listing_id,
      p_claim_id,
      p_task_id,
      v_ngo_id,
      v_uid,
      v_total_qty,
      0,
      v_approved_qty,
      v_rejected_qty,
      coalesce(v_food.quantity_unit, 'servings'),
      current_date,
      p_inspection_notes,
      v_safety_flag,
      p_rejection_reason,
      case when v_safety_flag then 'cancelled'::public.distribution_status else 'in_progress'::public.distribution_status end,
      now(),
      'SB-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substring(gen_random_uuid()::text, 1, 6)),
      coalesce(v_food.title, v_task.food_title, 'Rescued Food'),
      coalesce(v_food.category::text, 'Other'),
      v_food.available_until,
      p_storage_location,
      p_decision,
      v_inv_status
    )
    returning id into v_dist_id;
  else
    update public.distribution_records
    set
      quantity_received = greatest(quantity_received, v_total_qty),
      quantity_remaining = greatest(0, v_approved_qty - quantity_distributed - discarded_quantity),
      quantity_rejected = v_rejected_qty,
      condition_notes = coalesce(p_inspection_notes, condition_notes),
      safety_concern = v_safety_flag,
      safety_notes = coalesce(p_rejection_reason, safety_notes),
      status = case when v_safety_flag then 'cancelled'::public.distribution_status else status end,
      storage_location = coalesce(p_storage_location, storage_location),
      inspection_status = p_decision,
      inventory_status = v_inv_status,
      updated_at = now()
    where id = v_dist_id;
  end if;

  insert into public.food_safety_inspections (
    food_listing_id, claim_id, delivery_task_id, distribution_record_id,
    ngo_id, inspected_by, packaging_condition, preparation_time_verified,
    expiry_verified, storage_transport_ok, allergens_checked, visible_contamination,
    verified_quantity, rejected_quantity, decision, rejection_reason, inspection_notes
  ) values (
    v_listing_id, p_claim_id, p_task_id, v_dist_id,
    v_ngo_id, v_uid,
    case when p_packaging_condition in ('intact', 'minor_wear', 'damaged') then p_packaging_condition else 'intact' end,
    p_preparation_time_verified, p_expiry_verified, p_storage_transport_ok,
    p_allergens_checked, p_visible_contamination,
    v_total_qty, v_rejected_qty, p_decision, p_rejection_reason, p_inspection_notes
  )
  returning id into v_insp_id;

  update public.distribution_records
  set last_safety_inspection_id = v_insp_id, updated_at = now()
  where id = v_dist_id;

  if p_claim_id is not null then
    update public.ngo_claims
    set
      quality_verified_at = now(),
      receipt_acknowledged_at = coalesce(receipt_acknowledged_at, now()),
      status = case
        when v_claim.collection_method = 'direct_ngo_pickup' then 'delivered'::public.claim_status
        when status::text not in ('delivered', 'distributed') then 'delivered'::public.claim_status
        else status
      end,
      completed_at = case when v_claim.collection_method = 'direct_ngo_pickup' then coalesce(completed_at, now()) else completed_at end,
      updated_at = now()
    where id = p_claim_id;

    -- Free volunteer assigned to this self-pickup cleanly
    if v_claim.assigned_volunteer_id is not null then
      update public.ngo_volunteers
      set is_available = true,
          assigned_claim_id = null,
          assigned_task_label = null,
          completed_collections = completed_collections + 1,
          updated_at = now()
      where id = v_claim.assigned_volunteer_id;

      update public.volunteer_assignments
      set status = 'completed', completed_at = coalesce(completed_at, now())
      where claim_id = p_claim_id and status in ('assigned', 'in_progress');
    end if;

    -- Mode B direct collection also closes listing & chat on inspection completion
    if v_claim.collection_method = 'direct_ngo_pickup' and v_listing_id is not null then
      update public.food_listings set status = 'completed'::public.food_status, updated_at = now() where id = v_listing_id;
      perform public.close_conversation_for_delivery(null, v_listing_id);
    end if;
  end if;

  if not v_safety_flag and v_approved_qty > 0 and not exists (
    select 1 from public.impact_events
    where user_id = v_ngo_id
      and event_type = 'food_rescued'
      and ((p_task_id is not null and delivery_task_id = p_task_id))
  ) then
    insert into public.impact_events (user_id, delivery_task_id, event_type, servings)
    values (v_ngo_id, p_task_id, 'food_rescued', greatest(1, floor(v_approved_qty)::integer));
  end if;

  return jsonb_build_object(
    'inspection_id', v_insp_id,
    'distribution_record_id', v_dist_id,
    'approved_quantity', v_approved_qty,
    'rejected_quantity', v_rejected_qty,
    'inventory_status', v_inv_status,
    'decision', p_decision
  );
end;
$$;
revoke all on function public.submit_food_safety_inspection(uuid, uuid, text, boolean, boolean, boolean, boolean, boolean, numeric, numeric, text, text, text, text) from public;
grant execute on function public.submit_food_safety_inspection(uuid, uuid, text, boolean, boolean, boolean, boolean, boolean, numeric, numeric, text, text, text, text) to authenticated;

-- 6f. Atomic Batch Distribution Logging + Stock Integrity
drop function if exists public.record_batch_distribution(uuid, numeric, integer, text, text, uuid, text);
create or replace function public.record_batch_distribution(
  p_distribution_record_id uuid,
  p_quantity_to_distribute numeric,
  p_people_served          integer default 0,
  p_distribution_method    text default 'shelter_meal',
  p_distribution_location  text default null,
  p_volunteer_id           uuid default null,
  p_notes                  text default null
)
returns jsonb
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid        uuid := auth.uid();
  v_rec        public.distribution_records%rowtype;
  v_vol        public.ngo_volunteers%rowtype;
  v_qty        numeric := coalesce(p_quantity_to_distribute, 0);
  v_new_dist   numeric;
  v_new_rem    numeric;
  v_new_inv_st text;
  v_event_id   uuid;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  select * into v_rec from public.distribution_records where id = p_distribution_record_id for update;
  if not found then raise exception 'Inventory batch not found'; end if;

  if v_rec.ngo_id <> v_uid and public.get_auth_user_role() <> 'admin' then
    raise exception 'Unauthorized: cannot distribute another NGO''s inventory';
  end if;

  if v_rec.safety_concern or v_rec.status::text in ('rejected', 'cancelled') or v_rec.inspection_status in ('rejected', 'quarantined') or v_rec.inventory_status in ('rejected', 'quarantined', 'discarded', 'expired') then
    raise exception 'BLOCKED: Rejected, quarantined, discarded, or expired food cannot be distributed.';
  end if;

  if v_rec.expiry_at is not null and v_rec.expiry_at <= now() then
    update public.distribution_records
    set inventory_status = 'expired', updated_at = now()
    where id = p_distribution_record_id;
    raise exception 'EXPIRED_BATCH: This food batch has expired and cannot be distributed.';
  end if;

  if v_qty <= 0 then
    raise exception 'Distribution quantity must be positive';
  end if;

  if v_qty > coalesce(v_rec.quantity_remaining, 0) then
    raise exception 'INSUFFICIENT_STOCK: Requested % exceeds available remaining stock (%).', v_qty, v_rec.quantity_remaining;
  end if;

  if p_volunteer_id is not null then
    select * into v_vol from public.ngo_volunteers where id = p_volunteer_id and ngo_id = v_rec.ngo_id;
    if not found then raise exception 'Volunteer not found in your organization'; end if;
  end if;

  v_new_dist := coalesce(v_rec.quantity_distributed, 0) + v_qty;
  v_new_rem  := greatest(0, coalesce(v_rec.quantity_remaining, 0) - v_qty);
  v_new_inv_st := case
    when v_new_rem = 0 then 'fully_distributed'
    else 'partially_distributed'
  end;

  insert into public.food_distributions (
    distribution_record_id, ngo_id, volunteer_id, volunteer_name, recorded_by,
    quantity_distributed, quantity_unit, people_served, distribution_location,
    distribution_method, notes
  ) values (
    p_distribution_record_id,
    v_rec.ngo_id,
    v_vol.id,
    v_vol.full_name,
    v_uid,
    v_qty,
    coalesce(v_rec.quantity_unit, 'servings'),
    greatest(0, coalesce(p_people_served, 0)),
    coalesce(nullif(trim(p_distribution_location), ''), v_rec.distribution_location, 'Main Facility'),
    coalesce(nullif(trim(p_distribution_method), ''), 'shelter_meal'),
    p_notes
  )
  returning id into v_event_id;

  update public.distribution_records
  set
    quantity_distributed = v_new_dist,
    quantity_remaining = v_new_rem,
    people_served = coalesce(people_served, 0) + greatest(0, coalesce(p_people_served, 0)),
    distribution_location = coalesce(nullif(trim(p_distribution_location), ''), distribution_location),
    distribution_method = coalesce(nullif(trim(p_distribution_method), ''), distribution_method),
    status = case when v_new_rem = 0 then 'completed'::public.distribution_status else 'partial'::public.distribution_status end,
    inventory_status = v_new_inv_st,
    updated_at = now()
  where id = p_distribution_record_id;

  if v_new_rem = 0 and v_rec.claim_id is not null then
    update public.ngo_claims
    set status = 'distributed'::public.claim_status, updated_at = now()
    where id = v_rec.claim_id;
  end if;

  if v_vol.id is not null then
    update public.ngo_volunteers
    set completed_collections = completed_collections + 1, updated_at = now()
    where id = v_vol.id;

    insert into public.volunteer_assignments (
      ngo_id, volunteer_id, distribution_record_id, task_type, task_title, status, assigned_by, completed_at, notes
    ) values (
      v_rec.ngo_id, v_vol.id, p_distribution_record_id, 'distribution',
      'Distributed ' || v_qty || ' ' || coalesce(v_rec.quantity_unit, 'servings') || ' of ' || coalesce(v_rec.food_name, 'Food'),
      'completed', v_uid, now(), p_notes
    );
  end if;

  if v_rec.food_listing_id is not null then
    update public.donations
    set status = 'completed', completed_at = coalesce(completed_at, now()), updated_at = now()
    where food_listing_id = v_rec.food_listing_id and status::text <> 'completed';
  end if;

  return jsonb_build_object(
    'distribution_event_id', v_event_id,
    'quantity_distributed', v_new_dist,
    'quantity_remaining', v_new_rem,
    'inventory_status', v_new_inv_st
  );
end;
$$;
revoke all on function public.record_batch_distribution(uuid, numeric, integer, text, text, uuid, text) from public;
grant execute on function public.record_batch_distribution(uuid, numeric, integer, text, text, uuid, text) to authenticated;

-- 6g. Safe Inventory Batch Action (Discard / Quarantine / Update Storage / Expire Sweep)
drop function if exists public.manage_inventory_batch(uuid, text, text, text);
create or replace function public.manage_inventory_batch(
  p_distribution_record_id uuid,
  p_action                 text,
  p_storage_location       text default null,
  p_notes                  text default null
)
returns jsonb
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid uuid := auth.uid();
  v_rec public.distribution_records%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_rec from public.distribution_records where id = p_distribution_record_id for update;
  if not found then raise exception 'Inventory batch not found'; end if;
  if v_rec.ngo_id <> v_uid and public.get_auth_user_role() <> 'admin' then
    raise exception 'Unauthorized';
  end if;

  if p_action = 'discard' then
    update public.distribution_records
    set
      discarded_quantity = coalesce(discarded_quantity, 0) + coalesce(quantity_remaining, 0),
      quantity_remaining = 0,
      status = 'cancelled'::public.distribution_status,
      inventory_status = 'discarded',
      safety_notes = coalesce(p_notes, safety_notes),
      updated_at = now()
    where id = p_distribution_record_id
    returning * into v_rec;
  elsif p_action = 'mark_expired' then
    update public.distribution_records
    set
      inventory_status = 'expired',
      safety_notes = coalesce(p_notes, safety_notes),
      updated_at = now()
    where id = p_distribution_record_id
    returning * into v_rec;
  elsif p_action = 'quarantine' then
    update public.distribution_records
    set
      safety_concern = true,
      inventory_status = 'quarantined',
      inspection_status = 'quarantined',
      safety_notes = coalesce(p_notes, 'Moved to quarantine'),
      updated_at = now()
    where id = p_distribution_record_id
    returning * into v_rec;
  elsif p_action = 'update_storage' then
    update public.distribution_records
    set storage_location = p_storage_location, updated_at = now()
    where id = p_distribution_record_id
    returning * into v_rec;
  else
    raise exception 'Unsupported inventory action: %', p_action;
  end if;

  return to_jsonb(v_rec);
end;
$$;
revoke all on function public.manage_inventory_batch(uuid, text, text, text) from public;
grant execute on function public.manage_inventory_batch(uuid, text, text, text) to authenticated;

-- 6h. Transparent Rule-Based Food Matching RPC (NOT ML — Auditable Weighted Scoring)
drop function if exists public.get_recommended_ngos_for_listing(uuid, double precision);
create or replace function public.get_recommended_ngos_for_listing(
  p_food_listing_id uuid,
  p_max_radius_km   double precision default 35.0
)
returns table (
  ngo_id              uuid,
  organization_name   text,
  city                text,
  distance_km         double precision,
  daily_capacity      integer,
  suitability_score   integer,
  recommendation_reasons text[]
)
security definer
set search_path = public
language plpgsql
stable as $$
declare
  v_food public.food_listings%rowtype;
  v_nearby_riders integer := 0;
begin
  select * into v_food from public.food_listings where id = p_food_listing_id;
  if not found or v_food.available_until <= now() or v_food.status::text not in ('available', 'partially_reserved') then
    return;
  end if;

  if v_food.latitude is not null and v_food.longitude is not null then
    select count(*) into v_nearby_riders
    from public.find_nearby_riders(v_food.latitude, v_food.longitude, coalesce(v_food.notification_radius_km, 15.0));
  end if;

  return query
  with candidate_ngos as (
    select
      p.id as n_id,
      coalesce(p.organization_name, p.full_name, 'Partner NGO') as org_name,
      p.city as n_city,
      coalesce(p.daily_capacity, 100) as n_cap,
      p.preferred_food_types as n_pref,
      case
        when v_food.latitude is not null and v_food.longitude is not null and p.latitude is not null and p.longitude is not null
        then round((ST_Distance(
          coalesce(p.location, ST_SetSRID(ST_MakePoint(p.longitude, p.latitude), 4326)::geography),
          ST_SetSRID(ST_MakePoint(v_food.longitude, v_food.latitude), 4326)::geography
        ) / 1000.0)::numeric, 2)::double precision
        else null
      end as dist_km,
      exists (
        select 1 from public.food_requests fr
        where fr.ngo_id = p.id
          and fr.status in ('OPEN', 'PARTIALLY_FULFILLED')
          and (fr.needed_by is null or fr.needed_by > now())
      ) as has_open_req
    from public.profiles p
    where p.role::text in ('ngo', 'receiver', 'acceptor')
      and p.is_verified = true
      and coalesce(p.is_available, true) = true
      and p.id <> v_food.donor_id
  )
  select
    c.n_id,
    c.org_name,
    c.n_city,
    c.dist_km,
    c.n_cap,
    (
      -- Distance weight (0-35 pts)
      case
        when c.dist_km is null then 15
        when c.dist_km <= 3 then 35
        when c.dist_km <= 8 then 28
        when c.dist_km <= 15 then 20
        else 10
      end
      -- Expiry / transit speed weight (0-25 pts)
      + case
        when v_food.available_until <= now() + interval '2 hours' and coalesce(c.dist_km, 10) <= 6 then 25
        when v_food.available_until > now() + interval '2 hours' then 18
        else 8
      end
      -- Open request & capacity fit (0-25 pts)
      + case when c.has_open_req then 15 else 5 end
      + case when c.n_cap >= coalesce(v_food.available_servings, 10) then 10 else 4 end
      -- Rider availability weight (0-15 pts)
      + case when v_nearby_riders > 0 then 15 else 5 end
    )::integer as suitability_score,
    array_remove(array[
      case when c.dist_km is not null then round(c.dist_km::numeric, 1)::text || ' km from pickup' else 'Same service network' end,
      case when c.has_open_req then 'Has matching active Food Request' else null end,
      case when c.n_cap >= coalesce(v_food.available_servings, 10) then 'Sufficient daily capacity (' || c.n_cap || ' servings)' else null end,
      case when v_nearby_riders > 0 then v_nearby_riders::text || ' riders online nearby' else 'Direct NGO self-pickup ready' end
    ], null)
  from candidate_ngos c
  where c.dist_km is null or c.dist_km <= least(greatest(p_max_radius_km, 5.0), 100.0)
  order by suitability_score desc, c.dist_km asc nulls last
  limit 15;
end;
$$;
revoke all on function public.get_recommended_ngos_for_listing(uuid, double precision) from public;
grant execute on function public.get_recommended_ngos_for_listing(uuid, double precision) to authenticated;

-- 6i. Formal NGO Verification Submission & Admin Review RPCs
drop function if exists public.submit_ngo_verification(text, text, text, text, text, text, text, text, text, text, text[]);
drop function if exists public.submit_ngo_verification(text, text, text, text, text, text, text, text, text, text[]);
create or replace function public.submit_ngo_verification(
  p_organization_name   text,
  p_registration_number text,
  p_registration_type   text,
  p_contact_person      text,
  p_contact_phone       text default null,
  p_address             text default '',
  p_city                text default null,
  p_state               text default null,
  p_pincode             text default null,
  p_document_paths      text[] default '{}'
)
returns uuid
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid uuid := auth.uid();
  v_row public.ngo_verifications%rowtype;
  v_admin record;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  -- Never set profiles.is_verified = true here; only authorized admins may verify.
  insert into public.ngo_verifications (
    ngo_id, organization_name, registration_number, registration_type,
    contact_person, contact_phone, address, city, state, pincode,
    document_paths, status, submitted_at, updated_at
  ) values (
    v_uid,
    trim(p_organization_name),
    trim(p_registration_number),
    coalesce(nullif(trim(p_registration_type), ''), 'NGO Darpan / 12A / 80G'),
    trim(p_contact_person),
    nullif(trim(p_contact_phone), ''),
    trim(p_address),
    nullif(trim(p_city), ''),
    nullif(trim(p_state), ''),
    nullif(trim(p_pincode), ''),
    coalesce(p_document_paths, '{}'),
    case when coalesce(array_length(p_document_paths, 1), 0) > 0 then 'under_review' else 'pending' end,
    now(), now()
  )
  on conflict (ngo_id) do update set
    organization_name = excluded.organization_name,
    registration_number = excluded.registration_number,
    registration_type = excluded.registration_type,
    contact_person = excluded.contact_person,
    contact_phone = excluded.contact_phone,
    address = excluded.address,
    city = excluded.city,
    state = excluded.state,
    pincode = excluded.pincode,
    document_paths = excluded.document_paths,
    status = case when public.ngo_verifications.status = 'verified' then 'verified' else excluded.status end,
    rejection_reason = null,
    updated_at = now()
  returning * into v_row;

  update public.profiles
  set
    organization_name = trim(p_organization_name),
    registration_number = trim(p_registration_number),
    address = trim(p_address),
    city = coalesce(nullif(trim(p_city), ''), city),
    verification_status = v_row.status,
    updated_at = now()
  where id = v_uid;

  for v_admin in select id from public.profiles where role::text = 'admin' loop
    insert into public.notifications (
      user_id, type, title, message, data, action_url, event_key
    ) values (
      v_admin.id,
      'ngo_verification_submitted',
      'NGO Verification Submitted',
      trim(p_organization_name) || ' submitted registration documents (' || trim(p_registration_number) || ') for review.',
      jsonb_build_object('ngo_id', v_uid, 'verification_id', v_row.id),
      '/admin',
      'verif_sub:' || v_row.id::text || ':' || extract(epoch from v_row.updated_at)::bigint::text
    )
    on conflict (user_id, event_key) where event_key is not null do nothing;
  end loop;

  return v_row.id;
end;
$$;
revoke all on function public.submit_ngo_verification(text, text, text, text, text, text, text, text, text, text[]) from public;
grant execute on function public.submit_ngo_verification(text, text, text, text, text, text, text, text, text, text[]) to authenticated;

drop function if exists public.admin_review_ngo_verification(uuid, text, text);
drop function if exists public.admin_review_ngo_verification(uuid, text, text, text);
create or replace function public.admin_review_ngo_verification(
  p_verification_id  uuid,
  p_decision         text,
  p_notes            text default null,
  p_rejection_reason text default null
)
returns boolean
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid uuid := auth.uid();
  v_rec public.ngo_verifications%rowtype;
begin
  if coalesce(public.get_auth_user_role(), '') <> 'admin' then
    raise exception 'Unauthorized: only administrators may review NGO verifications';
  end if;
  if p_decision not in ('pending', 'under_review', 'verified', 'rejected') then
    raise exception 'Invalid verification status: %', p_decision;
  end if;

  select * into v_rec from public.ngo_verifications where id = p_verification_id for update;
  if not found then
    -- Fallback if called with ngo_id directly
    select * into v_rec from public.ngo_verifications where ngo_id = p_verification_id for update;
  end if;
  if not found then raise exception 'NGO verification record not found'; end if;

  update public.ngo_verifications
  set status = p_decision,
      reviewer_notes = coalesce(p_notes, reviewer_notes),
      rejection_reason = case when p_decision = 'rejected' then coalesce(p_rejection_reason, p_notes) else null end,
      reviewer_id = v_uid,
      reviewed_at = now(),
      updated_at = now()
  where id = v_rec.id;

  perform public.admin_verify_profile(v_rec.ngo_id, p_decision, coalesce(p_rejection_reason, p_notes));
  return true;
end;
$$;
revoke all on function public.admin_review_ngo_verification(uuid, text, text, text) from public;
grant execute on function public.admin_review_ngo_verification(uuid, text, text, text) to authenticated;

-- 6j. Persistent Deduplicated Expiring Inventory Alerts
drop function if exists public.check_expiring_inventory_alerts(uuid);
create or replace function public.check_expiring_inventory_alerts(p_ngo_id uuid default null)
returns integer
security definer
set search_path = public
language plpgsql as $$
declare
  v_ngo uuid := coalesce(p_ngo_id, auth.uid());
  v_batch record;
  v_cnt integer := 0;
begin
  if v_ngo is null then return 0; end if;

  update public.distribution_records
  set inventory_status = 'expired', updated_at = now()
  where ngo_id = v_ngo
    and quantity_remaining > 0
    and expiry_at is not null
    and expiry_at <= now()
    and inventory_status not in ('expired', 'discarded', 'rejected', 'quarantined', 'fully_distributed');

  for v_batch in
    select id, coalesce(food_name, 'Food Batch') as fname, quantity_remaining, quantity_unit, expiry_at
    from public.distribution_records
    where ngo_id = v_ngo
      and quantity_remaining > 0
      and not safety_concern
      and inventory_status in ('available', 'partially_distributed', 'expiring_soon')
      and expiry_at is not null
      and expiry_at > now()
      and expiry_at <= now() + interval '4 hours'
  loop
    update public.distribution_records
    set inventory_status = 'expiring_soon', updated_at = now()
    where id = v_batch.id and inventory_status = 'available';

    insert into public.notifications (
      user_id, type, title, message, data, action_url, event_key
    ) values (
      v_ngo,
      'inventory_expiring',
      'Inventory Batch Expiring Soon',
      v_batch.fname || ' (' || v_batch.quantity_remaining || ' ' || coalesce(v_batch.quantity_unit, 'servings') || ') expires soon. Prioritize under FEFO.',
      jsonb_build_object('distribution_record_id', v_batch.id, 'expiry_at', v_batch.expiry_at),
      '/ngo/inventory',
      'inv_expiring:' || v_batch.id::text || ':' || to_char(now(), 'YYYYMMDD')
    )
    on conflict (user_id, event_key) where event_key is not null do nothing;

    v_cnt := v_cnt + 1;
  end loop;

  return v_cnt;
end;
$$;
revoke all on function public.check_expiring_inventory_alerts(uuid) from public;
grant execute on function public.check_expiring_inventory_alerts(uuid) to authenticated;

-- 6k. Self-Pickup Stage Progression (Reserved -> Pickup Scheduled -> Food Collected -> Received -> Quality Verified -> Completed)
drop function if exists public.ngo_advance_self_pickup(uuid, text, text);
create or replace function public.ngo_advance_self_pickup(
  p_claim_id uuid,
  p_stage    text,
  p_notes    text default null
)
returns jsonb
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid        uuid := auth.uid();
  v_claim      public.ngo_claims%rowtype;
  v_food       public.food_listings%rowtype;
  v_stage      text := lower(trim(coalesce(p_stage, '')));
  v_prev_st    text;
  v_title      text;
  v_msg        text;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  if v_stage not in ('pickup_scheduled', 'food_collected', 'received', 'quality_verified', 'completed') then
    raise exception 'Invalid self-pickup stage: %', p_stage;
  end if;

  select * into v_claim from public.ngo_claims where id = p_claim_id for update;
  if not found then raise exception 'Claim not found'; end if;

  if v_claim.ngo_id <> v_uid and public.get_auth_user_role() <> 'admin' then
    raise exception 'Unauthorized: only the owning NGO can update self-pickup status';
  end if;

  if v_claim.collection_method <> 'direct_ngo_pickup' then
    raise exception 'Stage progression via ngo_advance_self_pickup only applies to NGO self-pickup claims';
  end if;

  v_prev_st := v_claim.status::text;

  update public.ngo_claims
  set
    status = v_stage::public.claim_status,
    pickup_scheduled_at = case
      when v_stage in ('pickup_scheduled', 'food_collected', 'received', 'quality_verified', 'completed')
      then coalesce(pickup_scheduled_at, now()) else pickup_scheduled_at end,
    collected_at = case
      when v_stage in ('food_collected', 'received', 'quality_verified', 'completed')
      then coalesce(collected_at, now()) else collected_at end,
    arrived_at_ngo_at = case
      when v_stage in ('received', 'quality_verified', 'completed')
      then coalesce(arrived_at_ngo_at, now()) else arrived_at_ngo_at end,
    delivered_at = case
      when v_stage in ('received', 'quality_verified', 'completed')
      then coalesce(delivered_at, now()) else delivered_at end,
    quality_verified_at = case
      when v_stage in ('quality_verified', 'completed')
      then coalesce(quality_verified_at, now()) else quality_verified_at end,
    completed_at = case
      when v_stage = 'completed'
      then coalesce(completed_at, now()) else completed_at end,
    notes = case when p_notes is not null and trim(p_notes) <> '' then trim(p_notes) else notes end,
    updated_at = now()
  where id = p_claim_id
  returning * into v_claim;

  select * into v_food from public.food_listings where id = v_claim.food_listing_id;

  if v_food.id is not null then
    if v_stage = 'food_collected' then
      update public.food_listings
      set status = 'picked_up'::public.food_status, updated_at = now()
      where id = v_food.id and status::text in ('available', 'reserved', 'partially_reserved', 'claimed');
    elsif v_stage = 'completed' then
      update public.food_listings
      set status = 'completed'::public.food_status, updated_at = now()
      where id = v_food.id;
      perform public.close_conversation_for_delivery(null, v_food.id);
    end if;

    insert into public.donation_status_history (
      food_listing_id, claim_id, previous_status, new_status, changed_by, actor_role, notes
    ) values (
      v_food.id, p_claim_id, v_prev_st, upper(v_stage), v_uid, 'ngo',
      coalesce(nullif(trim(p_notes), ''), 'NGO self-pickup advanced to ' || replace(v_stage, '_', ' '))
    );

    v_title := case v_stage
      when 'pickup_scheduled' then 'NGO Pickup Scheduled'
      when 'food_collected'   then 'Food Collected by NGO'
      when 'received'         then 'Food Arrived at NGO'
      when 'quality_verified' then 'Food Quality Verified'
      else 'NGO Collection Completed'
    end;

    v_msg := coalesce(v_claim.ngo_name, 'Partner NGO') || ' updated self-pickup for "' || coalesce(v_food.title, 'Donation') || '" to ' || replace(v_stage, '_', ' ') || '.';

    if v_food.donor_id is not null then
      insert into public.notifications (
        user_id, type, title, message, related_food_id, related_claim_id, action_url, event_key
      ) values (
        v_food.donor_id,
        case when v_stage = 'quality_verified' then 'quality_verified'::public.notification_type else 'ngo_receipt_confirmed'::public.notification_type end,
        v_title,
        v_msg,
        v_food.id,
        p_claim_id,
        '/donations/' || v_food.id::text,
        'self_pickup:' || p_claim_id::text || ':' || v_stage
      )
      on conflict (user_id, event_key) where event_key is not null do nothing;
    end if;
  end if;

  if v_stage = 'completed' and v_claim.assigned_volunteer_id is not null then
    update public.ngo_volunteers
    set is_available = true,
        assigned_claim_id = null,
        assigned_task_label = null,
        completed_collections = completed_collections + 1,
        updated_at = now()
    where id = v_claim.assigned_volunteer_id;

    update public.volunteer_assignments
    set status = 'completed', completed_at = coalesce(completed_at, now())
    where claim_id = p_claim_id and status in ('assigned', 'in_progress');
  end if;

  return jsonb_build_object(
    'id', v_claim.id,
    'status', v_claim.status::text,
    'pickup_scheduled_at', v_claim.pickup_scheduled_at,
    'collected_at', v_claim.collected_at,
    'arrived_at_ngo_at', v_claim.arrived_at_ngo_at,
    'quality_verified_at', v_claim.quality_verified_at,
    'completed_at', v_claim.completed_at
  );
end;
$$;
revoke all on function public.ngo_advance_self_pickup(uuid, text, text) from public;
grant execute on function public.ngo_advance_self_pickup(uuid, text, text) to authenticated;

-- 6l. Guarded Food Request Edit / Cancel / Expire Integrity Trigger & RPC
create or replace function public.trg_guard_food_requests_update()
returns trigger
language plpgsql as $$
begin
  if new.required_quantity is not null and new.required_quantity < coalesce(old.fulfilled_quantity, 0) then
    raise exception 'Cannot reduce required quantity (%) below already contributed quantity (%)',
      new.required_quantity, coalesce(old.fulfilled_quantity, 0);
  end if;

  if upper(coalesce(old.status, '')) = 'FULFILLED' and upper(coalesce(new.status, '')) = 'CANCELLED' then
    raise exception 'Fulfilled food requests cannot be cancelled';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_food_requests_guard on public.food_requests;
create trigger trg_food_requests_guard
  before update on public.food_requests
  for each row execute function public.trg_guard_food_requests_update();

drop function if exists public.update_ngo_food_request(uuid, text, text, text, integer, numeric, text, timestamptz, text, text, text, text, text, text, text);
create or replace function public.update_ngo_food_request(
  p_request_id            uuid,
  p_title                 text default null,
  p_food_type             text default null,
  p_dietary_preference    text default null,
  p_people_count          integer default null,
  p_required_quantity     numeric default null,
  p_quantity_unit         text default null,
  p_needed_by             timestamptz default null,
  p_urgency               text default null,
  p_collection_preference text default null,
  p_address               text default null,
  p_city                  text default null,
  p_storage_requirements  text default null,
  p_instructions          text default null,
  p_status                text default null
)
returns jsonb
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid        uuid := auth.uid();
  v_req        public.food_requests%rowtype;
  v_next_req   numeric;
  v_next_stat  text;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  select * into v_req from public.food_requests where id = p_request_id for update;
  if not found then raise exception 'Food request not found'; end if;

  if v_req.ngo_id <> v_uid and public.get_auth_user_role() <> 'admin' then
    raise exception 'Unauthorized: only the owning NGO can update this request';
  end if;

  v_next_req := coalesce(p_required_quantity, v_req.required_quantity);
  if v_next_req <= 0 then raise exception 'Required quantity must be greater than zero'; end if;
  if v_next_req < coalesce(v_req.fulfilled_quantity, 0) then
    raise exception 'Required quantity cannot be less than fulfilled quantity (%)', v_req.fulfilled_quantity;
  end if;

  v_next_stat := upper(coalesce(nullif(trim(p_status), ''), v_req.status));
  if v_next_stat not in ('OPEN', 'PARTIALLY_FULFILLED', 'FULFILLED', 'EXPIRED', 'CANCELLED') then
    raise exception 'Invalid food request status: %', v_next_stat;
  end if;

  if v_next_stat = 'CANCELLED' and (upper(v_req.status) = 'FULFILLED' or coalesce(v_req.fulfilled_quantity, 0) >= v_next_req) then
    raise exception 'Fulfilled food requests cannot be cancelled';
  end if;

  if p_status is null and v_next_stat in ('OPEN', 'PARTIALLY_FULFILLED', 'FULFILLED') then
    v_next_stat := case
      when coalesce(v_req.fulfilled_quantity, 0) >= v_next_req then 'FULFILLED'
      when coalesce(v_req.fulfilled_quantity, 0) > 0 then 'PARTIALLY_FULFILLED'
      else 'OPEN'
    end;
  end if;

  update public.food_requests
  set
    title = coalesce(nullif(trim(p_title), ''), title),
    food_type = coalesce(nullif(trim(p_food_type), ''), food_type),
    dietary_preference = coalesce(nullif(trim(p_dietary_preference), ''), dietary_preference),
    people_count = coalesce(p_people_count, people_count),
    required_quantity = v_next_req,
    quantity_unit = coalesce(nullif(trim(p_quantity_unit), ''), quantity_unit),
    needed_by = coalesce(p_needed_by, needed_by),
    urgency = coalesce(nullif(trim(p_urgency), ''), urgency),
    collection_preference = coalesce(nullif(trim(p_collection_preference), ''), collection_preference),
    address = coalesce(p_address, address),
    city = coalesce(p_city, city),
    storage_requirements = coalesce(p_storage_requirements, storage_requirements),
    instructions = coalesce(p_instructions, instructions),
    status = v_next_stat,
    updated_at = now()
  where id = p_request_id
  returning * into v_req;

  return to_jsonb(v_req);
end;
$$;
revoke all on function public.update_ngo_food_request(uuid, text, text, text, integer, numeric, text, timestamptz, text, text, text, text, text, text, text) from public;
grant execute on function public.update_ngo_food_request(uuid, text, text, text, integer, numeric, text, timestamptz, text, text, text, text, text, text, text) to authenticated;

-- ─── 7. Recreate Views with Volunteer & Lifecycle Metadata ────────────────────
drop view if exists public.ngo_claims_dashboard_view;
create view public.ngo_claims_dashboard_view as
select
  nc.id,
  nc.food_listing_id,
  nc.ngo_id,
  nc.reservation_id,
  nc.servings_claimed,
  nc.status,
  nc.collection_method,
  coalesce(dt.pickup_code, nc.pickup_code) as pickup_code,
  nc.pickup_time,
  nc.notes,
  nc.cancellation_reason,
  nc.ngo_name,
  nc.confirmed_at,
  nc.rider_assigned_at,
  nc.collected_at,
  nc.delivered_at,
  nc.assigned_volunteer_id,
  nc.assigned_volunteer_name,
  nc.pickup_scheduled_at,
  nc.arrived_at_ngo_at,
  nc.quality_verified_at,
  nc.created_at,
  nc.updated_at,
  coalesce(fl.title, 'Food Donation') as food_title,
  fl.category,
  fl.food_type,
  fl.available_until,
  fl.pickup_address,
  fl.city as pickup_city,
  fl.latitude as pickup_lat,
  fl.longitude as pickup_lng,
  fl.image_url,
  fl.donor_id,
  p.full_name as donor_name,
  p.phone as donor_phone,
  dt.id as delivery_task_id,
  dt.status as delivery_status,
  dt.dropoff_code,
  dt.dropoff_address,
  dt.dropoff_lat,
  dt.dropoff_lng,
  dt.pickup_confirmed_at,
  dt.delivery_confirmed_at,
  dt.rider_id,
  r.user_id as rider_user_id,
  r.name as rider_name,
  r.phone as rider_phone,
  dr.id as distribution_record_id,
  dr.quantity_received,
  dr.quantity_distributed,
  dr.quantity_remaining,
  dr.status as distribution_status
from public.ngo_claims nc
join public.food_listings fl on fl.id = nc.food_listing_id
join public.profiles p on p.id = fl.donor_id
left join public.delivery_tasks dt on dt.claim_id = nc.id and dt.status not in ('cancelled')
left join public.riders r on r.id = dt.rider_id
left join public.distribution_records dr on dr.claim_id = nc.id;

-- ─── 8. Realtime & Replica Identity Registration ─────────────────────────────
alter table if exists public.food_request_contributions replica identity full;
alter table if exists public.food_safety_inspections    replica identity full;
alter table if exists public.delivery_verifications     replica identity full;
alter table if exists public.food_distributions         replica identity full;
alter table if exists public.volunteer_assignments      replica identity full;
alter table if exists public.ngo_verifications          replica identity full;

do $$
declare
  v_tbl text;
  v_tables text[] := array[
    'food_request_contributions',
    'food_safety_inspections',
    'delivery_verifications',
    'food_distributions',
    'volunteer_assignments',
    'ngo_verifications'
  ];
begin
  foreach v_tbl in array v_tables loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_tbl);
    end if;
  end loop;
end $$;
