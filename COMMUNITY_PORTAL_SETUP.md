# ShareBite — Community Member Portal Setup & Verification Guide

This document explains how to deploy, configure, and verify the complete **Community Member Portal** inside ShareBite without disrupting any existing Donor, Rider, or NGO records.

---

## 1. Prerequisites

1. Run all prior ShareBite baseline migrations in order (`20261123` through `20261201`).
2. Ensure Supabase Authentication has Email/Password and Google OAuth configured for your site domain (`https://<your-domain>/auth/callback` and `http://localhost:5173/auth/callback`).

---

## 2. Database & Storage Setup (Supabase SQL Editor)

Execute **either** of the synchronized files in your **Supabase Dashboard → SQL Editor**:

- [COMMUNITY_PORTAL_SUPABASE_SETUP.sql](COMMUNITY_PORTAL_SUPABASE_SETUP.sql)
- [supabase/migrations/20261202_community_portal_complete.sql](supabase/migrations/20261202_community_portal_complete.sql)

### What the migration creates / extends (100% additive & idempotent):

1. **Enum extensions (`public.notification_type`)**:
   - `community_request_created`, `community_request_update`, `food_drive_published`, `food_drive_registered`, `volunteer_application_update`, `volunteer_hours_verified`, `waste_report_update`
   - Plus safe `public.notify_user_safe(...)` helper so enum fallbacks never fail transactions.
2. **Profile & Conversation columns**:
   - `profiles.pincode`, `profiles.notification_preferences`, `profiles.privacy_preferences`, `profiles.community_suspended`
   - `conversations.related_support_request_id`, `conversations.community_user_id`, `conversations.ngo_user_id`
   - Updates `conversations_type_check` to include `'support'` alongside `'direct'`, `'donation'`, `'delivery'`.
3. **New normalized Community tables with RLS & rate-limiting triggers**:
   - `public.community_food_requests` (`submitted` → `under_review` → `accepted_by_ngo` → `food_arranged` → `fulfilled`, plus `cancelled` / `declined` / `expired`; max 5 open requests per member)
   - `public.food_drive_events`
   - `public.food_drive_registrations` (unique `(event_id, user_id)`, atomic capacity checks with `FOR UPDATE`)
   - `public.community_volunteer_applications` (`applied` → `under_review` → `approved` → `activity_assigned` → `completed` / `rejected` / `withdrawn`)
   - `public.volunteer_activities` (verified hours + generated certificate IDs `SB-VOL-YYYY-XXXXXX`)
   - `public.food_waste_reports` (`submitted` → `under_review` → `resolved` / `closed` / `dismissed`; max 5 open reports)
   - `public.chat_blocks_and_reports` (enforced inside `guard_message_insert()` trigger)
4. **Private Storage Bucket & Policies**:
   - Creates `waste-report-images` (`public = false`) with owner upload/delete and owner + verified NGO/admin read access via signed URLs.
5. **Realtime Publication & Replica Identity**:
   - Enables `REPLICA IDENTITY FULL` and adds all 6 Community tables to `supabase_realtime`.

---

## 3. Role Separation & Security Guarantees

- Community registration (`/register/community`) and Google OAuth assign `role = 'community'` on new accounts only.
- Logging in via `/login/community` verifies `profiles.role === 'community'` (or `'admin'`) and never switches portals automatically.
- Direct role switching remains completely removed.
- Community Volunteer approvals and task assignments strictly remain inside the Community Portal (`community_volunteer_applications`, `volunteer_activities`) and never grant `'rider'`, `'ngo'`, or `'admin'` roles.
- Exact home addresses and phone numbers submitted inside Community Food Support Requests or Waste Reports remain hidden behind strict RLS from public or non-assigned accounts.

---

## 4. Verification SQL Checks

Run in Supabase SQL Editor after executing the migration:

```sql
-- 1. Confirm tables exist and RLS is enabled
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'community_food_requests',
    'food_drive_events',
    'food_drive_registrations',
    'community_volunteer_applications',
    'volunteer_activities',
    'food_waste_reports',
    'chat_blocks_and_reports'
  );

-- 2. Confirm private waste-report-images bucket exists
select id, name, public from storage.buckets where id = 'waste-report-images';

-- 3. Confirm Realtime publication membership
select tablename
from pg_publication_tables
where pubname = 'supabase_realtime'
  and tablename like '%community%' or tablename like '%food_drive%' or tablename like '%waste%' or tablename like '%volunteer_act%';
```

---

## 5. Local Build & End-to-End Verification

```bash
npm run build
node scripts/verify_community_portal_e2e.mjs
```
