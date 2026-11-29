# ShareBite — Supabase SQL Editor Execution & Production Deployment Guide

This guide explains how to deploy the **Complete Real-Time NGO Portal System** safely onto your existing ShareBite Supabase project without modifying or resetting existing user accounts, donations, claims, riders, or chat history.

---

## 1. Exact SQL Migration Execution Order

If starting from an older database state, run any unapplied baseline migrations first in exact chronological order inside **Supabase Dashboard → SQL Editor**:

1. `supabase/migrations/20261123_auth_role_security_fix.sql`
2. `supabase/migrations/20261123_realtime_logistics_upgrade.sql`
3. `supabase/migrations/20261124_dual_workflow_complete.sql`
4. `supabase/migrations/20261124_rider_portal_complete.sql`
5. `supabase/migrations/20261125_realtime_donor_rider_ecosystem.sql`
6. `supabase/migrations/20261126_rider_delivery_lifecycle_fix.sql`
7. `supabase/migrations/20261127_realtime_messaging_closure.sql`
8. `supabase/migrations/20261128_ngo_portal_complete.sql`
9. `supabase/migrations/20261129_complete_three_portal_integration.sql`
10. `supabase/migrations/20261130_ngo_search_indexes.sql`
11. `supabase/migrations/20261130_targeted_sync_and_delete.sql`
12. **`supabase/migrations/20261201_complete_ngo_portal_system.sql`** ← *New Complete NGO Portal System migration*

> **Already live on `20261130_targeted_sync_and_delete.sql`?** You only need to run step 12 (`supabase/migrations/20261201_complete_ngo_portal_system.sql`), because it is 100% additive and idempotent.

---

## 2. Step-by-Step Supabase SQL Editor Execution

1. Open **Supabase Dashboard** → Select your ShareBite project (`lzyuvgbhpkiqxscqxggq` or your custom project).
2. Navigate to **SQL Editor** → Click **New Query**.
3. Open `supabase/migrations/20261201_complete_ngo_portal_system.sql` from this repository, copy its **entire contents**, and paste into the editor.
4. Click **Run** (Ctrl/Cmd + Enter).
5. Verify output returns `Success. No rows returned` without errors.

### What `20261201_complete_ngo_portal_system.sql` Deploys
- **Safe Enum Extensions:** `notification_type` (`food_request_contribution`, `inventory_expiring`, `volunteer_assigned`, `ngo_verification_submitted`, `quality_verified`, `verification_update`) and `claim_status` (`pickup_scheduled`, `received`, `quality_verified`, `completed`).
- **Additive Column Upgrades:**
  - `ngo_claims`: `assigned_volunteer_id`, `assigned_volunteer_name`, `pickup_scheduled_at`, `arrived_at_ngo_at`, `quality_verified_at`.
  - `distribution_records`: FEFO batch columns (`batch_code`, `food_name`, `food_category`, `expiry_at`, `storage_location`, `inspection_status`, `inventory_status`, `discarded_quantity`, `last_safety_inspection_id`).
  - `notifications`: deduplicated `event_key` unique index.
- **New Normalized Tables + Strict RLS + Realtime Replication (`REPLICA IDENTITY FULL`):**
  - `public.food_request_contributions`
  - `public.food_safety_inspections`
  - `public.delivery_verifications`
  - `public.food_distributions`
  - `public.volunteer_assignments`
  - `public.ngo_verifications`
- **Private Document Storage Bucket:** Creates private bucket `ngo-verification-docs` (`public = false`) with owner/admin-only RLS policies on `storage.objects`.
- **Atomic `SECURITY DEFINER` RPCs:**
  - `notify_nearby_donors_on_food_request`
  - `contribute_to_food_request`
  - `ngo_assign_volunteer`
  - `ngo_advance_self_pickup`
  - `update_ngo_food_request` (+ `trg_food_requests_guard`)
  - `generate_handover_verification` & `verify_handover_token`
  - `submit_food_safety_inspection`
  - `record_batch_distribution`
  - `manage_inventory_batch`
  - `get_recommended_ngos_for_listing`
  - `submit_ngo_verification` & `admin_review_ngo_verification`
  - `check_expiring_inventory_alerts`
- **Updated View:** `public.ngo_claims_dashboard_view` (includes volunteer assignment & lifecycle timestamps).

---

## 3. Storage Bucket & RLS Checklist

Confirm under **Supabase Dashboard → Storage**:

| Bucket ID | Visibility | Purpose |
| :--- | :--- | :--- |
| `food-images` | Public | Donor food listing photos |
| `avatars` | Public | Profile / NGO avatars |
| `id-documents` | Private | Rider identification verification |
| `ngo-verification-docs` | Private | NGO registration / Darpan / 12A certificates (signed URLs only) |

---

## 4. Environment Variables (`.env.local` & Vercel)

Verify your environment variables match `.env.example`:

- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_ANON_KEY` — Public anon key (**never** paste `service_role` key into any `VITE_` variable)
- `VITE_GOOGLE_MAPS_API_KEY` — Optional restricted referrer key (falls back to OpenStreetMap / Leaflet automatically)
- `GOOGLE_MAPS_SERVER_API_KEY` — Server-side only (Vercel / API routes, **no `VITE_` prefix**)

---

## 5. Post-Migration Verification Queries

Run this verification query block in **Supabase SQL Editor** after running `20261201_complete_ngo_portal_system.sql`:

```sql
-- 1. Confirm all 6 new NGO portal tables exist with RLS enabled
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'food_request_contributions',
    'food_safety_inspections',
    'delivery_verifications',
    'food_distributions',
    'volunteer_assignments',
    'ngo_verifications'
  )
order by tablename;

-- 2. Confirm all 12 new RPCs are registered cleanly
select routine_name
from information_schema.routines
where routine_schema = 'public'
  and routine_name in (
    'notify_nearby_donors_on_food_request',
    'contribute_to_food_request',
    'ngo_assign_volunteer',
    'ngo_advance_self_pickup',
    'update_ngo_food_request',
    'generate_handover_verification',
    'verify_handover_token',
    'submit_food_safety_inspection',
    'record_batch_distribution',
    'manage_inventory_batch',
    'get_recommended_ngos_for_listing',
    'submit_ngo_verification',
    'admin_review_ngo_verification',
    'check_expiring_inventory_alerts'
  )
order by routine_name;

-- 3. Confirm Realtime Publication includes all new NGO tables
select tablename
from pg_publication_tables
where pubname = 'supabase_realtime'
  and tablename in (
    'food_request_contributions',
    'food_safety_inspections',
    'delivery_verifications',
    'food_distributions',
    'volunteer_assignments',
    'ngo_verifications'
  )
order by tablename;

-- 4. Confirm private storage bucket exists
select id, public, file_size_limit
from storage.buckets
where id = 'ngo-verification-docs';
```

All 4 verification queries should return the full expected rows with `rowsecurity = true` and `public = false` for `ngo-verification-docs`.

---

## 6. Safe Rollback Instructions (Non-Destructive)

Because `20261201_complete_ngo_portal_system.sql` is strictly additive, existing Donor, Rider, and NGO accounts and food history are never overwritten. If you ever need to remove the newly added NGO objects (only if unused in production):

```sql
-- Safe cleanup (run only if reverting 20261201 upgrade)
drop trigger if exists trg_food_requests_guard on public.food_requests;
drop function if exists public.trg_guard_food_requests_update();
drop function if exists public.update_ngo_food_request(uuid, text, text, text, integer, numeric, text, timestamptz, text, text, text, text, text, text, text);
drop function if exists public.ngo_advance_self_pickup(uuid, text, text);
drop function if exists public.ngo_assign_volunteer(uuid, uuid, text);
drop function if exists public.generate_handover_verification(uuid, uuid);
drop function if exists public.verify_handover_token(uuid, uuid, text, text);
drop function if exists public.submit_food_safety_inspection(uuid, uuid, text, boolean, boolean, boolean, boolean, boolean, numeric, numeric, text, text, text, text);
drop function if exists public.record_batch_distribution(uuid, numeric, integer, text, text, uuid, text);
drop function if exists public.manage_inventory_batch(uuid, text, text, text);
drop function if exists public.submit_ngo_verification(text, text, text, text, text, text, text, text, text, text[]);
drop function if exists public.admin_review_ngo_verification(uuid, text, text, text);
drop function if exists public.check_expiring_inventory_alerts(uuid);
drop function if exists public.contribute_to_food_request(uuid, uuid, numeric, text);
drop function if exists public.notify_nearby_donors_on_food_request();
drop function if exists public.get_recommended_ngos_for_listing(uuid, double precision);
```
