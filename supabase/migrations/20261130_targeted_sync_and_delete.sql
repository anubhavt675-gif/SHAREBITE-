-- ==============================================================================
-- ShareBite — Targeted Fixes: Delete Donation, Disable Role Switch RPC, &
-- Real-Time Mark Delivered Synchronization
-- File: supabase/migrations/20261130_targeted_sync_and_delete.sql
--
-- SAFE & IDEMPOTENT PRODUCTION MIGRATION:
-- - Zero destructive table drops; preserves all user accounts, roles, and
--   completed delivery/impact records.
-- - Enables REPLICA IDENTITY FULL + Realtime publication on core delivery tables.
-- - Adds delete_food_donation() with atomic row locking and active-assignment
--   safety checks.
-- - Disables direct role switching RPC for non-admin accounts.
-- - Synchronizes Mark Delivered across delivery_tasks, food_listings, ngo_claims,
--   donations, conversations, riders, impact_events, and notifications.
-- ==============================================================================

-- ─── 1. Replica Identity FULL & Realtime Publication Guarantee ───────────────
alter table if exists public.food_listings           replica identity full;
alter table if exists public.delivery_tasks          replica identity full;
alter table if exists public.ngo_claims              replica identity full;
alter table if exists public.conversations           replica identity full;
alter table if exists public.notifications           replica identity full;
alter table if exists public.distribution_records    replica identity full;
alter table if exists public.donation_status_history replica identity full;
alter table if exists public.reservations            replica identity full;

do $$
declare
  v_tbl text;
  v_tables text[] := array[
    'food_listings',
    'delivery_tasks',
    'ngo_claims',
    'conversations',
    'messages',
    'notifications',
    'distribution_records',
    'donation_status_history',
    'reservations',
    'riders',
    'donations'
  ];
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  foreach v_tbl in array v_tables loop
    if exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = v_tbl
    ) then
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = v_tbl
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_tbl);
      end if;
    end if;
  end loop;
end $$;

-- Track optional task/claim linkage on impact_events for duplicate-free sync
alter table if exists public.impact_events
  add column if not exists delivery_task_id uuid references public.delivery_tasks(id) on delete set null;

create index if not exists idx_impact_events_task_user
  on public.impact_events (user_id, event_type, delivery_task_id)
  where delivery_task_id is not null;

-- ─── 2. Change 1: Safe Atomic Donor Delete Food Donation RPC & RLS ───────────
drop function if exists public.delete_food_donation(uuid);
create or replace function public.delete_food_donation(
  p_food_listing_id uuid
)
returns boolean
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid  uuid := auth.uid();
  v_role text;
  v_food public.food_listings%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_food
  from public.food_listings
  where id = p_food_listing_id
  for update;

  if not found then
    raise exception 'Food donation not found';
  end if;

  v_role := coalesce(public.get_auth_user_role(), '');
  if v_food.donor_id <> v_uid and v_role <> 'admin' then
    raise exception 'Not authorized to delete this food donation';
  end if;

  -- Only eligible statuses without active rider/NGO/recipient assignment may be deleted
  if v_food.status::text not in ('available', 'expired', 'cancelled') then
    raise exception 'Cannot delete a donation that is currently active, claimed, in transit, or completed';
  end if;

  if v_food.assigned_rider_id is not null then
    raise exception 'Cannot delete a donation with an assigned rider';
  end if;

  -- Lock and check for any non-cancelled delivery task
  perform 1 from public.delivery_tasks where food_listing_id = p_food_listing_id for update;
  if exists (
    select 1 from public.delivery_tasks
    where food_listing_id = p_food_listing_id
      and status::text <> 'cancelled'
  ) then
    raise exception 'Cannot delete a donation that has an active or completed delivery assignment';
  end if;

  -- Check for any active/completed NGO claims
  perform 1 from public.ngo_claims where food_listing_id = p_food_listing_id for update;
  if exists (
    select 1 from public.ngo_claims
    where food_listing_id = p_food_listing_id
      and status::text not in ('cancelled', 'expired')
  ) then
    raise exception 'Cannot delete a donation that has been claimed by an NGO';
  end if;

  -- Check for any active/completed community reservations
  perform 1 from public.reservations where food_listing_id = p_food_listing_id for update;
  if exists (
    select 1 from public.reservations
    where food_listing_id = p_food_listing_id
      and status::text not in ('cancelled', 'expired')
  ) then
    raise exception 'Cannot delete a donation with an active or completed reservation';
  end if;

  -- Preserve any completed distribution or completed donation history
  if exists (
    select 1 from public.distribution_records
    where food_listing_id = p_food_listing_id
  ) then
    raise exception 'Cannot delete a donation with recorded distribution history';
  end if;

  if exists (
    select 1 from public.donations
    where food_listing_id = p_food_listing_id
      and status::text = 'completed'
  ) then
    raise exception 'Cannot delete a completed donation';
  end if;

  -- Remove uncompleted pending donation rows/events only; completed impact remains preserved
  delete from public.impact_events
  where donation_id in (
    select id from public.donations
    where food_listing_id = p_food_listing_id
      and status::text <> 'completed'
  );

  delete from public.donations
  where food_listing_id = p_food_listing_id
    and status::text <> 'completed';

  -- Delete the food listing (cascades cancelled child tasks/claims/reservations; preserves audit nulls)
  delete from public.food_listings
  where id = p_food_listing_id;

  return true;
end;
$$;

revoke all on function public.delete_food_donation(uuid) from public;
grant execute on function public.delete_food_donation(uuid) to authenticated;

-- Harden direct DELETE RLS on food_listings so direct table calls enforce the same safety rule
drop policy if exists "food_delete_own" on public.food_listings;
create policy "food_delete_own" on public.food_listings
  for delete to authenticated
  using (
    donor_id = auth.uid()
    and status::text in ('available', 'expired', 'cancelled')
    and assigned_rider_id is null
    and not exists (
      select 1 from public.delivery_tasks dt
      where dt.food_listing_id = food_listings.id
        and dt.status::text <> 'cancelled'
    )
    and not exists (
      select 1 from public.ngo_claims nc
      where nc.food_listing_id = food_listings.id
        and nc.status::text not in ('cancelled', 'expired')
    )
    and not exists (
      select 1 from public.reservations r
      where r.food_listing_id = food_listings.id
        and r.status::text not in ('cancelled', 'expired')
    )
    and not exists (
      select 1 from public.distribution_records dr
      where dr.food_listing_id = food_listings.id
    )
  );

-- ─── 3. Change 2: Disable Direct Role-Switching RPC for Regular Users ─────────
create or replace function public.switch_user_role(p_target_role text)
returns jsonb
security definer
set search_path = public, extensions
language plpgsql as $$
begin
  raise exception 'DIRECT_ROLE_SWITCH_DISABLED: Direct role switching is disabled. Please sign out and log in through your authorized role portal.'
    using errcode = '42501';
end;
$$;

revoke all on function public.switch_user_role(text) from public;
revoke all on function public.switch_user_role(text) from anon;
revoke all on function public.switch_user_role(text) from authenticated;

-- ─── 4. Change 3: Real-Time Conversation Closure & Delivery Status Sync ──────
create or replace function public.is_conversation_active(p_conversation_id uuid)
returns boolean
security definer
set search_path = public
language plpgsql
stable as $$
declare
  v_conv public.conversations%rowtype;
  v_task_status text;
  v_listing_status text;
begin
  select * into v_conv from public.conversations where id = p_conversation_id;
  if not found then
    return false;
  end if;

  if coalesce(v_conv.status, 'ACTIVE') <> 'ACTIVE' or v_conv.closed_at is not null then
    return false;
  end if;

  if v_conv.related_task_id is not null then
    select status::text into v_task_status
    from public.delivery_tasks
    where id = v_conv.related_task_id;
    if v_task_status in ('delivered', 'completed') then
      return false;
    end if;
  elsif v_conv.related_listing_id is not null and v_conv.type = 'delivery' then
    select status::text into v_listing_status
    from public.food_listings
    where id = v_conv.related_listing_id;
    if v_listing_status = 'completed' then
      return false;
    end if;
  end if;

  return true;
end;
$$;
revoke all on function public.is_conversation_active(uuid) from public;
grant execute on function public.is_conversation_active(uuid) to authenticated;

create or replace function public.handle_delivery_task_lifecycle_events()
returns trigger
security definer
set search_path = public
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    insert into public.activity_logs (
      actor_id, donation_id, delivery_id, claim_id, ngo_id, event_type, event_description, metadata
    ) values (
      auth.uid(),
      new.food_listing_id,
      new.id,
      new.claim_id,
      new.ngo_id,
      'delivery_status_' || new.status::text,
      'Delivery status transitioned from ' || coalesce(old.status::text, 'none') || ' to ' || new.status::text,
      jsonb_build_object('from', old.status::text, 'to', new.status::text)
    );

    if new.status::text in ('delivered', 'completed') then
      perform public.close_conversation_for_delivery(new.id, new.food_listing_id);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_delivery_task_lifecycle_events on public.delivery_tasks;
create trigger trg_delivery_task_lifecycle_events
  after update on public.delivery_tasks
  for each row execute function public.handle_delivery_task_lifecycle_events();

-- Atomic Delivery Status Update RPC (used by Rider Mark Delivered & lifecycle transitions)
create or replace function public.update_donation_status(
  p_task_id    uuid,
  p_new_status text,
  p_notes      text default null
)
returns boolean
security definer
set search_path = public, extensions
language plpgsql as $$
declare
  v_uid           uuid := auth.uid();
  v_task          public.delivery_tasks%rowtype;
  v_rider         public.riders%rowtype;
  v_role          text;
  v_prev_status   text;
  v_allowed       boolean := false;
  v_was_finished  boolean := false;
  v_is_finishing  boolean := false;
  v_rider_uid     uuid;
  v_servings      integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_task from public.delivery_tasks where id = p_task_id for update;
  if not found then
    raise exception 'Delivery task not found';
  end if;

  select * into v_rider from public.riders where user_id = v_uid;
  v_role := coalesce(public.get_auth_user_role(), 'donor');
  v_prev_status := v_task.status::text;

  if not (
    v_role = 'admin'
    or (v_rider.id is not null and v_task.rider_id = v_rider.id)
    or v_task.rider_id = v_uid
    or v_task.donor_id = v_uid
    or v_task.ngo_id = v_uid
  ) then
    raise exception 'Not authorised to update this delivery status';
  end if;

  if v_prev_status = p_new_status and p_new_status in ('delivered', 'completed') then
    raise exception 'This delivery has already been completed.';
  end if;

  if v_prev_status = 'rider_assigned' and p_new_status in ('going_to_pickup', 'arrived_at_pickup', 'food_collected', 'incident') then v_allowed := true; end if;
  if v_prev_status = 'going_to_pickup' and p_new_status in ('arrived_at_pickup', 'food_collected', 'incident') then v_allowed := true; end if;
  if v_prev_status = 'arrived_at_pickup' and p_new_status in ('food_collected', 'incident') then v_allowed := true; end if;
  if v_prev_status = 'food_collected' and p_new_status in ('in_transit', 'delivered', 'completed', 'incident') then v_allowed := true; end if;
  if v_prev_status = 'in_transit' and p_new_status in ('delivered', 'completed', 'incident') then v_allowed := true; end if;
  if v_prev_status = 'delivered' and p_new_status in ('completed') then v_allowed := true; end if;
  if v_role = 'admin' then v_allowed := true; end if;

  if not v_allowed then
    raise exception 'Invalid status transition from % to %', v_prev_status, p_new_status;
  end if;

  v_was_finished := v_prev_status in ('delivered', 'completed');
  v_is_finishing := p_new_status in ('delivered', 'completed');

  -- 1. Update delivery task with atomic delivery & completion timestamps
  update public.delivery_tasks
  set
    status = p_new_status::public.delivery_task_status,
    arrived_at_pickup_at = case when p_new_status = 'arrived_at_pickup' then coalesce(arrived_at_pickup_at, now()) else arrived_at_pickup_at end,
    pickup_confirmed_at = case when p_new_status = 'food_collected' then coalesce(pickup_confirmed_at, now()) else pickup_confirmed_at end,
    pickup_confirmed_by = case when p_new_status = 'food_collected' then coalesce(pickup_confirmed_by, v_uid) else pickup_confirmed_by end,
    servings_collected = case when p_new_status = 'food_collected' then coalesce(servings_collected, servings_required) else servings_collected end,
    delivery_confirmed_at = case when v_is_finishing then coalesce(delivery_confirmed_at, now()) else delivery_confirmed_at end,
    delivery_confirmed_by = case when v_is_finishing then coalesce(delivery_confirmed_by, v_uid) else delivery_confirmed_by end,
    completed_at = case when v_is_finishing then coalesce(completed_at, now()) else completed_at end,
    incident_reported = case when p_new_status = 'incident' then true else incident_reported end,
    incident_notes = case when p_new_status = 'incident' then coalesce(p_notes, incident_notes) else incident_notes end,
    updated_at = now()
  where id = p_task_id;

  -- 2. Synchronize parent food_listings status immediately
  if v_task.food_listing_id is not null then
    update public.food_listings
    set
      status = case
        when v_is_finishing then 'completed'::public.food_status
        when p_new_status in ('food_collected', 'in_transit') then 'picked_up'::public.food_status
        when p_new_status = 'cancelled' then 'cancelled'::public.food_status
        else status
      end,
      updated_at = now()
    where id = v_task.food_listing_id;

    if v_is_finishing then
      update public.donations
      set status = 'completed',
          completed_at = coalesce(completed_at, now()),
          updated_at = now()
      where food_listing_id = v_task.food_listing_id
        and status::text <> 'completed';
    end if;
  end if;

  -- 3. Synchronize linked ngo_claims record cleanly across dashboards
  if v_task.claim_id is not null then
    update public.ngo_claims
    set
      status = case
        when v_is_finishing and status::text <> 'distributed' then 'delivered'::public.claim_status
        when p_new_status = 'in_transit' and status::text not in ('delivered', 'distributed') then 'in_transit'::public.claim_status
        when p_new_status = 'food_collected' and status::text not in ('in_transit', 'delivered', 'distributed') then 'food_collected'::public.claim_status
        when p_new_status = 'arrived_at_pickup' and status::text in ('pending', 'confirmed', 'awaiting_rider', 'rider_assigned') then 'pickup_in_progress'::public.claim_status
        else status
      end,
      collected_at = case when p_new_status = 'food_collected' then coalesce(collected_at, now()) else collected_at end,
      delivered_at = case when v_is_finishing then coalesce(delivered_at, now()) else delivered_at end,
      servings_collected = case when p_new_status = 'food_collected' then coalesce(servings_collected, v_task.servings_required) else servings_collected end,
      updated_at = now()
    where id = v_task.claim_id
      and status::text not in ('cancelled', 'expired');
  end if;

  -- 4. Synchronize community reservation if present
  if v_task.reservation_id is not null and v_is_finishing then
    update public.reservations
    set status = 'completed',
        completed_at = coalesce(completed_at, now()),
        updated_at = now()
    where id = v_task.reservation_id
      and status::text <> 'completed';
  end if;

  -- 5. Release rider & record single delivery metric + impact event (never double-counted)
  if v_is_finishing and not v_was_finished and v_task.rider_id is not null then
    update public.riders
    set
      is_available = true,
      total_deliveries = coalesce(total_deliveries, 0) + 1,
      total_distance_km = coalesce(total_distance_km, 0) + coalesce(v_task.estimated_km, 2.5),
      updated_at = now()
    where id = v_task.rider_id or user_id = v_uid;

    select user_id into v_rider_uid from public.riders where id = v_task.rider_id;
    v_rider_uid := coalesce(v_rider_uid, v_uid);
    v_servings := greatest(1, coalesce(v_task.servings_collected, v_task.servings_required, 1));

    if v_rider_uid is not null and not exists (
      select 1 from public.impact_events
      where user_id = v_rider_uid
        and event_type = 'food_rescued'
        and delivery_task_id = p_task_id
    ) then
      insert into public.impact_events (user_id, reservation_id, delivery_task_id, event_type, servings)
      values (v_rider_uid, v_task.reservation_id, p_task_id, 'food_rescued', v_servings);
    end if;
  end if;

  -- 6. Close delivery chat threads on delivered/completed while preserving history
  if v_is_finishing then
    perform public.close_conversation_for_delivery(p_task_id, v_task.food_listing_id);
  end if;

  -- 7. Record status audit trail
  if v_task.food_listing_id is not null then
    insert into public.donation_status_history (
      food_listing_id, delivery_task_id, claim_id, previous_status, new_status, changed_by, actor_role, notes
    ) values (
      v_task.food_listing_id, p_task_id, v_task.claim_id, v_prev_status, upper(p_new_status), v_uid, v_role,
      coalesce(p_notes, 'Delivery status updated to ' || p_new_status)
    );
  end if;

  -- 8. Real-time notifications (exact donor message + NGO delivery notice, deduplicated)
  if p_new_status = 'going_to_pickup' and v_task.donor_id is not null then
    insert into public.notifications (user_id, type, title, message, data, related_food_id, related_delivery_id, action_url)
    values (
      v_task.donor_id, 'delivery_update', 'Rider is On the Way to Pick Up Your Food!',
      'Rider is heading to your pickup location for "' || v_task.food_title || '". Please keep the food ready.',
      jsonb_build_object('delivery_task_id', p_task_id, 'food_listing_id', v_task.food_listing_id, 'status', p_new_status),
      v_task.food_listing_id, p_task_id, '/donor-dashboard'
    );
  elsif p_new_status = 'arrived_at_pickup' and v_task.donor_id is not null then
    insert into public.notifications (user_id, type, title, message, data, related_food_id, related_delivery_id, action_url)
    values (
      v_task.donor_id, 'delivery_update', 'Rider Has Arrived at Your Pickup Location!',
      'Your rider is outside! Share the 6-character verification code shown on your dashboard to complete the handover.',
      jsonb_build_object('delivery_task_id', p_task_id, 'food_listing_id', v_task.food_listing_id, 'status', p_new_status),
      v_task.food_listing_id, p_task_id, '/donor-dashboard'
    );
  elsif p_new_status = 'food_collected' and v_task.donor_id is not null then
    insert into public.notifications (user_id, type, title, message, data, related_food_id, related_delivery_id, action_url)
    values (
      v_task.donor_id, 'food_collected', 'Food Collected by Rider!',
      'Food handover verified! Rider has collected "' || v_task.food_title || '" and is now heading to deliver it.',
      jsonb_build_object('delivery_task_id', p_task_id, 'food_listing_id', v_task.food_listing_id, 'status', p_new_status),
      v_task.food_listing_id, p_task_id, '/donor-dashboard'
    );
  elsif v_is_finishing and not v_was_finished then
    if v_task.donor_id is not null and not exists (
      select 1 from public.notifications
      where user_id = v_task.donor_id
        and related_delivery_id = p_task_id
        and type = 'food_delivered'
    ) then
      insert into public.notifications (user_id, type, title, message, data, related_food_id, related_delivery_id, action_url)
      values (
        v_task.donor_id,
        'food_delivered',
        'Food Delivered Successfully',
        'Your donated food has been successfully delivered.',
        jsonb_build_object('delivery_task_id', p_task_id, 'food_listing_id', v_task.food_listing_id, 'status', p_new_status),
        v_task.food_listing_id,
        p_task_id,
        '/donor-donations'
      );
    end if;

    if v_task.ngo_id is not null and v_task.ngo_id <> v_task.donor_id and not exists (
      select 1 from public.notifications
      where user_id = v_task.ngo_id
        and related_delivery_id = p_task_id
        and type = 'food_delivered'
    ) then
      insert into public.notifications (user_id, type, title, message, data, related_food_id, related_delivery_id, action_url)
      values (
        v_task.ngo_id,
        'food_delivered',
        'Food Delivered to NGO Facility',
        '"' || coalesce(v_task.food_title, 'Donated food') || '" has been marked delivered by your assigned rider.',
        jsonb_build_object('delivery_task_id', p_task_id, 'food_listing_id', v_task.food_listing_id, 'status', p_new_status),
        v_task.food_listing_id,
        p_task_id,
        '/my-claims'
      );
    end if;
  end if;

  return true;
end;
$$;

grant execute on function public.update_donation_status(uuid, text, text) to authenticated;

-- Keep confirm_ngo_receipt synchronized with both 'delivered' and 'completed' rider states
-- without overwriting an incomplete rider task (preserves Mode A authority) or duplicating impact_events.
create or replace function public.confirm_ngo_receipt(
  p_task_id           uuid default null,
  p_quantity_received numeric default 1,
  p_condition_notes   text default null,
  p_safety_concern    boolean default false,
  p_safety_notes      text default null,
  p_claim_id          uuid default null
)
returns uuid
security definer
set search_path = public
language plpgsql as $$
declare
  v_uid     uuid := auth.uid();
  v_task    public.delivery_tasks%rowtype;
  v_claim   public.ngo_claims%rowtype;
  v_food    public.food_listings%rowtype;
  v_profile public.profiles%rowtype;
  v_dist_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    raise exception 'Profile not found';
  end if;

  if p_task_id is null and p_claim_id is null then
    raise exception 'Either p_task_id or p_claim_id is required to confirm receipt';
  end if;

  if p_task_id is not null then
    select * into v_task from public.delivery_tasks where id = p_task_id for update;
    if not found then
      raise exception 'Task not found';
    end if;

    if v_task.ngo_id != v_uid then
      raise exception 'Only the receiving NGO can confirm receipt';
    end if;

    if v_task.status::text not in ('delivered', 'completed', 'food_collected', 'in_transit') then
      raise exception 'Cannot confirm receipt in status: %', v_task.status;
    end if;

    -- Idempotency check if distribution record already exists for this task
    select id into v_dist_id
    from public.distribution_records
    where delivery_task_id = p_task_id and ngo_id = v_uid
    limit 1;

    if v_task.claim_id is not null then
      update public.ngo_claims
      set status = case when status::text = 'distributed' then status else 'delivered'::public.claim_status end,
          delivered_at = coalesce(delivered_at, now()),
          updated_at = now()
      where id = v_task.claim_id;
    end if;

    update public.food_listings
    set status = 'completed',
        updated_at = now()
    where id = v_task.food_listing_id;

    if v_dist_id is null then
      insert into public.distribution_records (
        food_listing_id, claim_id, delivery_task_id,
        ngo_id, recorded_by,
        quantity_received, quantity_unit,
        distribution_date,
        condition_notes, safety_concern, safety_notes,
        status, receipt_confirmed_at
      )
      values (
        v_task.food_listing_id, v_task.claim_id, p_task_id,
        v_uid, v_uid,
        greatest(1, p_quantity_received), coalesce(v_task.quantity_unit, 'servings'),
        current_date,
        p_condition_notes, p_safety_concern, p_safety_notes,
        'pending', now()
      )
      returning id into v_dist_id;

      if not exists (
        select 1 from public.impact_events
        where user_id = v_uid
          and event_type = 'food_rescued'
          and delivery_task_id = p_task_id
      ) then
        insert into public.impact_events (user_id, delivery_task_id, event_type, servings)
        values (v_uid, p_task_id, 'food_rescued', greatest(1, floor(p_quantity_received)::integer));
      end if;
    end if;

    insert into public.donation_status_history (
      food_listing_id, delivery_task_id, claim_id, previous_status, new_status, changed_by, actor_role, notes
    ) values (
      v_task.food_listing_id, p_task_id, v_task.claim_id, v_task.status::text, 'DELIVERED', v_uid, 'ngo',
      'NGO confirmed receipt of food delivery'
    );

    if v_task.donor_id is not null and not exists (
      select 1 from public.notifications
      where user_id = v_task.donor_id
        and related_delivery_id = p_task_id
        and type = 'ngo_receipt_confirmed'
    ) then
      insert into public.notifications (user_id, type, title, message, data, related_food_id, related_delivery_id, action_url)
      values (
        v_task.donor_id,
        'ngo_receipt_confirmed',
        'Food Received by NGO',
        'The NGO has confirmed receipt of "' || v_task.food_title || '". Your donation is making a real impact!',
        jsonb_build_object('delivery_task_id', p_task_id, 'quantity_received', p_quantity_received),
        v_task.food_listing_id,
        p_task_id,
        '/donations/' || v_task.food_listing_id
      );
    end if;

    return v_dist_id;
  else
    -- Workflow B: Direct NGO pickup receipt without rider delivery_task
    select * into v_claim from public.ngo_claims where id = p_claim_id for update;
    if not found then
      raise exception 'Claim not found';
    end if;

    if v_claim.ngo_id != v_uid then
      raise exception 'Only the receiving NGO can confirm receipt';
    end if;

    if exists (
      select 1 from public.delivery_tasks
      where claim_id = p_claim_id and status not in ('cancelled')
    ) then
      raise exception 'Use the delivery task confirmation flow while an active rider task exists';
    end if;

    if v_claim.status not in ('confirmed', 'food_collected') then
      raise exception 'Cannot confirm direct receipt in status: %', v_claim.status;
    end if;

    select * into v_food from public.food_listings where id = v_claim.food_listing_id for update;
    if not found then
      raise exception 'Food listing not found';
    end if;

    update public.ngo_claims
    set status = 'delivered',
        collected_at = coalesce(collected_at, now()),
        delivered_at = now(),
        servings_collected = coalesce(servings_collected, greatest(1, floor(p_quantity_received)::integer)),
        updated_at = now()
    where id = p_claim_id;

    update public.food_listings
    set status = 'completed',
        updated_at = now()
    where id = v_claim.food_listing_id;

    insert into public.distribution_records (
      food_listing_id, claim_id, delivery_task_id,
      ngo_id, recorded_by,
      quantity_received, quantity_unit,
      distribution_date,
      condition_notes, safety_concern, safety_notes,
      status, receipt_confirmed_at
    )
    values (
      v_claim.food_listing_id, p_claim_id, null,
      v_uid, v_uid,
      greatest(1, p_quantity_received), coalesce(v_food.quantity_unit, 'servings'),
      current_date,
      p_condition_notes, p_safety_concern, p_safety_notes,
      'pending', now()
    )
    returning id into v_dist_id;

    insert into public.impact_events (user_id, event_type, servings)
    values (v_uid, 'food_rescued', greatest(1, floor(p_quantity_received)::integer));

    insert into public.donation_status_history (
      food_listing_id, claim_id, previous_status, new_status, changed_by, actor_role, notes
    ) values (
      v_claim.food_listing_id, p_claim_id, v_claim.status::text, 'DELIVERED', v_uid, 'ngo',
      'NGO confirmed direct pickup arrival at facility'
    );

    insert into public.notifications (user_id, type, title, message, data, related_food_id, related_claim_id, action_url)
    values (
      v_food.donor_id,
      'ngo_receipt_confirmed',
      'Food Received by NGO',
      coalesce(v_claim.ngo_name, 'The NGO') || ' has confirmed direct collection and receipt of "' || v_food.title || '"!',
      jsonb_build_object('claim_id', p_claim_id, 'quantity_received', p_quantity_received),
      v_food.id,
      p_claim_id,
      '/donations/' || v_food.id
    );

    return v_dist_id;
  end if;
end;
$$;

grant execute on function public.confirm_ngo_receipt(uuid, numeric, text, boolean, text, uuid) to authenticated;
