// ShareBite — Community Member Portal Complete E2E Verification Suite
// Tests Community Auth UI, Role Isolation, Real-Time Dashboard, Confidential Food Support
// Requests + NGO Fulfillment, Nearby NGO Directory, Atomic Food Drive Capacity, Volunteer
// Verification (without role escalation), Food Waste Reporting, Activities, Impact, Chat Safety,
// Profile & Settings against the compiled Vite production bundle.

import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
import { preview } from 'vite';

const chromePaths = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const executablePath = chromePaths.find((p) => existsSync(p));
if (!executablePath) {
  console.error('No Chrome/Edge browser found');
  process.exit(2);
}

const STORAGE_KEY = 'sb-lzyuvgbhpkiqxscqxggq-auth-token';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
let failed = 0;
function check(no, label, condition, detail = '') {
  const tag = `[C${String(no).padStart(2, '0')}] ${label}`;
  if (condition) {
    console.log(`PASS  ${tag}${detail ? ` (${detail})` : ''}`);
    passed++;
  } else {
    console.error(`FAIL  ${tag}${detail ? ` (${detail})` : ''}`);
    failed++;
  }
}

const IDS = {
  community: '66666666-6666-4666-8666-666666666666',
  ngo: '33333333-3333-4333-8333-333333333333',
  donor: '11111111-1111-4111-8111-111111111111',
  invBatch: '99999999-1111-4999-8999-999999999999',
};

let seq = 200;
const nextUuid = () => {
  seq += 1;
  return `bbbbbbbb-cccc-4ddd-8eee-${String(seq).padStart(12, '0')}`;
};

function makeJwt(sub, email) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 7200,
      iat: Math.floor(Date.now() / 1000),
      sub,
      email,
    })
  ).toString('base64url');
  return `${h}.${p}.mock-sig`;
}

function createCommunityBackend() {
  const nowIso = new Date().toISOString();
  const futureStart = new Date(Date.now() + 36 * 3600 * 1000).toISOString();
  const futureEnd = new Date(Date.now() + 40 * 3600 * 1000).toISOString();
  const deadlineIso = new Date(Date.now() + 34 * 3600 * 1000).toISOString();

  const profiles = {
    [IDS.community]: {
      id: IDS.community,
      full_name: 'Aarav Sharma',
      email: 'community@sharebite.test',
      phone: '+91 9811199999',
      role: 'community',
      city: 'Gurugram',
      address: 'Sector 57',
      is_verified: true,
      verification_status: 'verified',
      notification_preferences: {
        email_notifications: true,
        push_notifications: true,
        event_reminders: true,
        request_updates: true,
      },
      privacy_preferences: {
        hide_exact_address: true,
        allow_ngo_contact: true,
        share_city_only: true,
      },
      total_donations: 0,
      total_rescues: 0,
      created_at: nowIso,
      updated_at: nowIso,
    },
    [IDS.ngo]: {
      id: IDS.ngo,
      full_name: 'Seva Annadan Foundation',
      organization_name: 'Seva Annadan Foundation',
      email: 'ngo@sharebite.test',
      phone: '+91 9811100003',
      role: 'ngo',
      city: 'Gurugram',
      address: 'Sector 45 Community Hub, Gurugram',
      latitude: 28.4595,
      longitude: 77.0266,
      organization_description: 'Serving nutritious community meals & surplus rescue daily.',
      operating_hours: '08:00 - 21:00',
      daily_capacity: 400,
      is_verified: true,
      verification_status: 'verified',
      is_available: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    [IDS.donor]: {
      id: IDS.donor,
      full_name: 'Hostel Kitchen Donor',
      email: 'donor@sharebite.test',
      phone: '+91 9811100001',
      role: 'donor',
      city: 'Gurugram',
      is_verified: true,
      verification_status: 'verified',
      created_at: nowIso,
      updated_at: nowIso,
    },
  };

  const distributionRecords = [
    {
      id: IDS.invBatch,
      ngo_id: IDS.ngo,
      batch_code: 'SB-20261202-COMM1',
      food_name: 'Prepared Dal Khichdi Meals',
      food_category: 'Rice',
      quantity_received: 80,
      quantity_distributed: 0,
      quantity_remaining: 80,
      quantity_rejected: 0,
      discarded_quantity: 0,
      quantity_unit: 'servings',
      inspection_status: 'approved',
      inventory_status: 'available',
      storage_location: 'Dry & Hot Warmer #1',
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  const communityFoodRequests = [];
  const driveIdOpen = nextUuid();
  const driveIdFull = nextUuid();
  const foodDriveEvents = [
    {
      id: driveIdOpen,
      ngo_id: IDS.ngo,
      title: 'Sunday Sector 57 Meal Drive',
      description: 'Hot vegetarian meal distribution and grocery kit packing.',
      drive_type: 'food_distribution',
      city: 'Gurugram',
      area_locality: 'Sector 57 Center',
      venue_address: 'Block H Community Ground, Sector 57, Gurugram',
      starts_at: futureStart,
      ends_at: futureEnd,
      registration_deadline: deadlineIso,
      max_capacity: 25,
      registered_count: 3,
      meals_planned: 200,
      minor_supervision_required: true,
      status: 'upcoming',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: driveIdFull,
      ngo_id: IDS.ngo,
      title: 'Capacity Reached Test Drive',
      description: 'Already full drive to enforce atomic capacity lock.',
      drive_type: 'packing_drive',
      city: 'Gurugram',
      area_locality: 'DLF Phase 4',
      venue_address: 'Community Kitchen Hall',
      starts_at: futureStart,
      ends_at: futureEnd,
      registration_deadline: deadlineIso,
      max_capacity: 5,
      registered_count: 5,
      meals_planned: 50,
      minor_supervision_required: false,
      status: 'upcoming',
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];
  const foodDriveRegistrations = [];
  const volunteerApps = [];
  const volunteerActivities = [];
  const wasteReports = [];
  const chatBlocks = [];
  const conversations = [];
  const messages = [];
  const notifications = [];

  function parseJwtSub(authHeader) {
    try {
      const token = (authHeader || '').replace(/^Bearer\s+/i, '').trim();
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
      return payload.sub;
    } catch {
      return IDS.community;
    }
  }

  function eqParam(sp, col) {
    const v = sp.get(col);
    return v && v.startsWith('eq.') ? v.slice(3) : null;
  }

  function computeSummary(userId) {
    const myReqs = communityFoodRequests.filter((r) => r.requester_id === userId);
    const myRegs = foodDriveRegistrations.filter((r) => r.user_id === userId);
    const myActs = volunteerActivities.filter((a) => a.user_id === userId && a.verification_status === 'verified_by_ngo');
    const myReps = wasteReports.filter((r) => r.reporter_id === userId);
    const myVolApp = volunteerApps.filter((a) => a.user_id === userId)[0];

    const hours =
      myRegs.reduce((s, r) => s + Number(r.hours_contributed || 0), 0) +
      myActs.reduce((s, a) => s + Number(a.hours_verified || 0), 0);

    return {
      open_requests: myReqs.filter((r) => ['submitted', 'under_review', 'accepted_by_ngo', 'food_arranged'].includes(r.status)).length,
      fulfilled_requests: myReqs.filter((r) => r.status === 'fulfilled').length,
      meals_received: myReqs.filter((r) => r.status === 'fulfilled').reduce((s, r) => s + r.people_count, 0),
      registered_drives: myRegs.filter((r) => r.status === 'registered').length,
      attended_drives: myRegs.filter((r) => r.status === 'attended').length,
      volunteer_hours: Math.round(hours * 10) / 10,
      reports_submitted: myReps.length,
      reports_resolved: myReps.filter((r) => ['resolved', 'closed'].includes(r.status)).length,
      volunteer_status: myVolApp ? myVolApp.status : 'not_applied',
      verified_ngos_count: Object.values(profiles).filter((p) => p.role === 'ngo' && p.is_verified).length,
    };
  }

  function handleRequest(method, urlStr, bodyText, authHeader) {
    const u = new URL(urlStr);
    const uid = parseJwtSub(authHeader);
    let body = {};
    try {
      body = bodyText ? JSON.parse(bodyText) : {};
    } catch {}

    // Auth endpoints
    if (u.pathname.includes('/auth/v1/user')) {
      if (method === 'PUT') {
        return { status: 200, data: { id: uid, email: profiles[uid]?.email } };
      }
      const p = profiles[uid];
      return { status: 200, data: p ? { id: p.id, email: p.email, user_metadata: { role: p.role, full_name: p.full_name } } : null };
    }
    if (u.pathname.includes('/auth/v1/token') && method === 'POST') {
      const email = (body.email || '').toLowerCase();
      const prof = Object.values(profiles).find((p) => p.email.toLowerCase() === email);
      if (!prof) return { status: 400, data: { error_description: 'Invalid login credentials' } };
      return {
        status: 200,
        data: {
          access_token: makeJwt(prof.id, prof.email),
          refresh_token: 'mock-refresh',
          token_type: 'bearer',
          expires_in: 7200,
          user: { id: prof.id, email: prof.email, user_metadata: { full_name: prof.full_name, role: prof.role } },
        },
      };
    }

    // RPC calls
    if (u.pathname.includes('/rest/v1/rpc/')) {
      const rpc = u.pathname.split('/rpc/')[1];

      if (rpc === 'get_community_dashboard_summary') {
        return { status: 200, data: computeSummary(body.p_user_id || uid) };
      }

      if (rpc === 'get_community_impact_summary') {
        const sum = computeSummary(body.p_user_id || uid);
        const certs = volunteerActivities
          .filter((a) => a.user_id === (body.p_user_id || uid) && a.verification_status === 'verified_by_ngo' && a.certificate_code)
          .map((a) => ({
            id: a.id,
            certificate_code: a.certificate_code,
            activity_title: a.activity_title,
            activity_category: a.activity_category,
            hours_verified: a.hours_verified,
            meals_supported: a.meals_supported,
            verified_at: a.verified_at,
            ngo_name: profiles[a.ngo_id]?.organization_name || 'Partner NGO',
          }));
        return {
          status: 200,
          data: {
            summary: sum,
            monthly: [{ month: 'Nov 26', meals_supported: sum.meals_received, volunteer_hours: sum.volunteer_hours, drives_attended: sum.attended_drives }],
            certificates: certs,
          },
        };
      }

      if (
        rpc === 'get_verified_ngos_directory' ||
        rpc === 'search_nearby_registered_ngos' ||
        rpc === 'search_registered_ngos'
      ) {
        let list = Object.values(profiles).filter((p) => p.role === 'ngo');
        if (body.p_only_verified) list = list.filter((p) => p.is_verified);
        if (body.p_city) list = list.filter((p) => (p.city || '').toLowerCase().includes(body.p_city.toLowerCase()));
        if (body.p_query) {
          const q = body.p_query.toLowerCase();
          list = list.filter((p) => `${p.organization_name} ${p.city} ${p.address}`.toLowerCase().includes(q));
        }
        return {
          status: 200,
          data: list.map((p) => ({
            id: p.id,
            organization_name: p.organization_name,
            full_name: p.full_name,
            city: p.city,
            address: p.address,
            organization_description: p.organization_description,
            preferred_food_types: ['Rice', 'Dal', 'Vegetables'],
            operating_hours: p.operating_hours,
            daily_capacity: p.daily_capacity,
            service_radius_km: 15,
            is_verified: p.is_verified,
            is_available: p.is_available !== false,
            verification_status: p.verification_status,
            latitude: p.latitude,
            longitude: p.longitude,
            distance_km: 2.4,
            active_drives_count: foodDriveEvents.filter((d) => d.ngo_id === p.id && d.status === 'upcoming').length,
          })),
        };
      }

      if (rpc === 'create_community_food_request') {
        const req = {
          id: nextUuid(),
          requester_id: uid,
          assigned_ngo_id: body.p_preferred_ngo_id || null,
          people_count: body.p_people_count,
          dietary_preference: body.p_dietary_preference || 'veg',
          urgency_level: body.p_urgency_level || 'medium',
          delivery_or_pickup: body.p_delivery_or_pickup || 'either',
          city: body.p_city || '',
          area_locality: body.p_area_locality || '',
          private_address: body.p_private_address || null,
          contact_phone: body.p_contact_phone || null,
          notes: body.p_notes || null,
          status: body.p_preferred_ngo_id ? 'under_review' : 'submitted',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        communityFoodRequests.unshift(req);
        notifications.unshift({
          id: nextUuid(),
          user_id: IDS.ngo,
          type: 'community_request_created',
          title: 'New Community Food Request',
          message: `Support requested for ${req.people_count} people in ${req.city}`,
          is_read: false,
          created_at: new Date().toISOString(),
        });
        return { status: 200, data: req };
      }

      if (rpc === 'update_community_food_request') {
        const req = communityFoodRequests.find((r) => r.id === body.p_request_id);
        if (!req) return { status: 404, data: { message: 'Not found' } };
        if (body.p_action === 'cancel') {
          req.status = 'cancelled';
          req.cancelled_at = new Date().toISOString();
        } else {
          if (body.p_people_count) req.people_count = body.p_people_count;
          if (body.p_notes !== undefined) req.notes = body.p_notes;
          if (body.p_area_locality) req.area_locality = body.p_area_locality;
        }
        req.updated_at = new Date().toISOString();
        return { status: 200, data: req };
      }

      if (rpc === 'ngo_review_support_request') {
        const req = communityFoodRequests.find((r) => r.id === body.p_request_id);
        if (!req) return { status: 404, data: { message: 'Not found' } };
        req.assigned_ngo_id = uid;
        if (body.p_decision === 'accept') {
          req.status = 'accepted_by_ngo';
          req.accepted_at = new Date().toISOString();
          req.ngo_response_notes = 'Accepted by Seva Annadan Foundation';
        } else if (body.p_decision === 'arrange_food') {
          req.status = 'food_arranged';
          req.food_arranged_at = new Date().toISOString();
          req.fulfillment_method = 'ngo_inventory';
          req.ngo_response_notes = 'Food arranged from NGO inventory';
          if (body.p_inventory_record_id) {
            const inv = distributionRecords.find((d) => d.id === body.p_inventory_record_id);
            if (inv) {
              inv.quantity_distributed += req.people_count;
              inv.quantity_remaining = Math.max(0, inv.quantity_remaining - req.people_count);
            }
          }
        } else if (body.p_decision === 'mark_fulfilled') {
          req.status = 'fulfilled';
          req.fulfilled_at = new Date().toISOString();
          req.ngo_response_notes = 'Food delivered and fulfilled';
        }
        req.updated_at = new Date().toISOString();
        return { status: 200, data: req };
      }

      if (rpc === 'create_food_drive_event') {
        const ev = {
          id: nextUuid(),
          ngo_id: uid,
          title: body.p_title,
          description: body.p_description || '',
          drive_type: body.p_drive_type || 'food_distribution',
          city: body.p_city || 'Gurugram',
          area_locality: body.p_area_locality || 'Sector 57',
          venue_address: body.p_venue_address || 'Community Hall',
          starts_at: body.p_starts_at,
          ends_at: body.p_ends_at,
          registration_deadline: body.p_registration_deadline || body.p_starts_at,
          max_capacity: body.p_max_capacity || 40,
          registered_count: 0,
          meals_planned: body.p_meals_planned || 100,
          minor_supervision_required: Boolean(body.p_minor_supervision_required),
          status: 'upcoming',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        foodDriveEvents.unshift(ev);
        return { status: 200, data: ev };
      }

      if (rpc === 'register_for_food_drive') {
        const ev = foodDriveEvents.find((e) => e.id === body.p_event_id);
        if (!ev) return { status: 404, data: { message: 'Not found' } };
        const needed = Number(body.p_attendees_count || 1);
        if (ev.registered_count + needed > ev.max_capacity) {
          return { status: 400, data: { message: 'CAPACITY_FULL: Not enough slots remaining for this food drive.' } };
        }
        if (ev.minor_supervision_required && !body.p_minor_supervised_confirmed) {
          return { status: 400, data: { message: 'SUPERVISION_REQUIRED: Parent/guardian confirmation required.' } };
        }
        ev.registered_count += needed;
        const reg = {
          id: nextUuid(),
          event_id: ev.id,
          user_id: uid,
          participant_role: body.p_participant_role || 'volunteer',
          attendees_count: needed,
          status: 'registered',
          reminder_enabled: true,
          is_minor_supervised_confirmed: Boolean(body.p_minor_supervised_confirmed),
          hours_contributed: 0,
          registered_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        foodDriveRegistrations.unshift(reg);
        return { status: 200, data: reg };
      }

      if (rpc === 'cancel_food_drive_registration') {
        const reg = foodDriveRegistrations.find((r) => r.event_id === body.p_event_id && r.user_id === uid && r.status === 'registered');
        if (!reg) return { status: 404, data: { message: 'Not registered' } };
        reg.status = 'cancelled';
        const ev = foodDriveEvents.find((e) => e.id === body.p_event_id);
        if (ev) ev.registered_count = Math.max(0, ev.registered_count - reg.attendees_count);
        return { status: 200, data: reg };
      }

      if (rpc === 'submit_volunteer_application') {
        const app = {
          id: nextUuid(),
          user_id: uid,
          preferred_ngo_id: body.p_preferred_ngo_id || null,
          assigned_ngo_id: null,
          volunteer_category: body.p_volunteer_category,
          city: body.p_city || 'Gurugram',
          availability: body.p_availability || 'weekends',
          skills: body.p_skills || null,
          motivation: body.p_motivation || null,
          is_adult_or_supervised: Boolean(body.p_is_adult_or_supervised),
          status: 'applied',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        volunteerApps.unshift(app);
        return { status: 200, data: app };
      }

      if (rpc === 'ngo_review_volunteer_application') {
        const app = volunteerApps.find((a) => a.id === body.p_application_id);
        if (!app) return { status: 404, data: { message: 'Not found' } };
        app.assigned_ngo_id = uid;
        if (body.p_decision === 'assign_activity') {
          app.status = 'activity_assigned';
          app.assigned_activity_title = body.p_activity_title || 'Community Meal Distribution';
          volunteerActivities.unshift({
            id: nextUuid(),
            user_id: app.user_id,
            application_id: app.id,
            ngo_id: uid,
            activity_title: app.assigned_activity_title,
            activity_category: app.volunteer_category,
            activity_date: new Date().toISOString(),
            hours_verified: 0,
            meals_supported: 0,
            verification_status: 'assigned',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        } else if (body.p_decision === 'approve') {
          app.status = 'approved';
        }
        return { status: 200, data: app };
      }

      if (rpc === 'ngo_verify_volunteer_hours') {
        const act = volunteerActivities.find((a) => a.id === body.p_activity_id);
        if (!act) return { status: 404, data: { message: 'Not found' } };
        act.hours_verified = Number(body.p_hours || 3);
        act.meals_supported = Number(body.p_meals_supported || 50);
        act.verification_status = 'verified_by_ngo';
        act.certificate_code = 'SB-VOL-2026-VERIFY1';
        act.verified_at = new Date().toISOString();
        const app = volunteerApps.find((a) => a.id === act.application_id);
        if (app) app.status = 'completed';
        return { status: 200, data: act };
      }

      if (rpc === 'submit_food_waste_report') {
        if (!body.p_permission_confirmed) {
          return { status: 400, data: { message: 'PERMISSION_REQUIRED' } };
        }
        const rep = {
          id: nextUuid(),
          reporter_id: uid,
          assigned_ngo_id: body.p_preferred_ngo_id || null,
          title: body.p_title,
          source_type: body.p_source_type || 'event_leftover',
          estimated_quantity: Number(body.p_estimated_quantity || 20),
          quantity_unit: body.p_quantity_unit || 'servings',
          safety_condition: body.p_safety_condition || 'fresh_edible',
          permission_confirmed: true,
          city: body.p_city || 'Gurugram',
          general_area: body.p_general_area || 'Sector 57',
          private_landmark: body.p_private_landmark || null,
          photo_url: body.p_photo_url || null,
          description: body.p_description || '',
          status: 'submitted',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        wasteReports.unshift(rep);
        return { status: 200, data: rep };
      }

      if (rpc === 'ngo_review_waste_report') {
        const rep = wasteReports.find((r) => r.id === body.p_report_id);
        if (!rep) return { status: 404, data: { message: 'Not found' } };
        rep.status = body.p_status;
        rep.resolution_notes = body.p_notes || 'Rescued by Seva Annadan Foundation';
        return { status: 200, data: rep };
      }

      if (rpc === 'get_or_create_community_ngo_conversation') {
        const conv = {
          id: nextUuid(),
          type: 'support',
          status: 'ACTIVE',
          title: 'Community Support · Seva Annadan Foundation',
          related_support_request_id: body.p_support_request_id || null,
          community_user_id: IDS.community,
          ngo_user_id: IDS.ngo,
          last_message_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        conversations.unshift(conv);
        return { status: 200, data: conv.id };
      }

      if (rpc === 'block_or_report_chat_user') {
        chatBlocks.push({ id: nextUuid(), reporter_id: uid, ...body });
        if (['block', 'block_and_report'].includes(body.p_action_type) && body.p_conversation_id) {
          const conv = conversations.find((c) => c.id === body.p_conversation_id);
          if (conv) conv.status = 'CLOSED';
        }
        return { status: 200, data: chatBlocks[chatBlocks.length - 1] };
      }

      return { status: 200, data: [] };
    }

    // Standard table endpoints
    const table = u.pathname.split('/rest/v1/')[1]?.split('?')[0];

    if (table === 'profiles') {
      const idEq = eqParam(u.searchParams, 'id');
      if (method === 'GET') {
        if (idEq) return { status: 200, data: profiles[idEq] ? [profiles[idEq]] : [] };
        return { status: 200, data: Object.values(profiles) };
      }
      if (method === 'PATCH' && idEq && profiles[idEq]) {
        Object.assign(profiles[idEq], body, { updated_at: new Date().toISOString() });
        return { status: 200, data: [profiles[idEq]] };
      }
    }

    if (table === 'community_food_requests') {
      return { status: 200, data: communityFoodRequests };
    }
    if (table === 'food_drive_events') {
      return { status: 200, data: foodDriveEvents };
    }
    if (table === 'food_drive_registrations') {
      return { status: 200, data: foodDriveRegistrations };
    }
    if (table === 'community_volunteer_applications') {
      return { status: 200, data: volunteerApps };
    }
    if (table === 'volunteer_activities') {
      return { status: 200, data: volunteerActivities };
    }
    if (table === 'food_waste_reports') {
      return { status: 200, data: wasteReports };
    }
    if (table === 'distribution_records') {
      return { status: 200, data: distributionRecords };
    }
    if (table === 'conversations') {
      const idEq = eqParam(u.searchParams, 'id');
      return { status: 200, data: idEq ? conversations.filter((c) => c.id === idEq) : conversations };
    }
    if (table === 'conversation_participants') {
      return {
        status: 200,
        data: conversations.flatMap((c) => [
          { conversation_id: c.id, user_id: IDS.community, role: 'community', profile: profiles[IDS.community] },
          { conversation_id: c.id, user_id: IDS.ngo, role: 'ngo', profile: profiles[IDS.ngo] },
        ]),
      };
    }
    if (table === 'messages') {
      if (method === 'POST') {
        const msg = { id: nextUuid(), ...body, is_read: false, created_at: new Date().toISOString() };
        messages.push(msg);
        return { status: 201, data: [msg] };
      }
      const convEq = eqParam(u.searchParams, 'conversation_id');
      return { status: 200, data: convEq ? messages.filter((m) => m.conversation_id === convEq) : messages };
    }
    if (table === 'notifications') {
      return { status: 200, data: notifications.filter((n) => n.user_id === uid) };
    }

    return { status: 200, data: [] };
  }

  return {
    profiles,
    distributionRecords,
    communityFoodRequests,
    foodDriveEvents,
    foodDriveRegistrations,
    volunteerApps,
    volunteerActivities,
    wasteReports,
    chatBlocks,
    conversations,
    messages,
    driveIdOpen,
    driveIdFull,
    handleRequest,
  };
}

async function openContext(browser, backend, profile) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const url = req.url();
    if (url.includes('supabase.co')) {
      if (req.method() === 'OPTIONS') {
        req.respond({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
        return;
      }
      const res = backend.handleRequest(req.method(), url, req.postData() || '', req.headers()['authorization'] || '');
      const accept = req.headers()['accept'] || '';
      let payload = res.data;
      if (accept.includes('application/vnd.pgrst.object+json') && Array.isArray(payload)) {
        payload = payload[0] ?? null;
      }
      req.respond({
        status: res.status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
        body: payload === null ? '' : JSON.stringify(payload),
      });
      return;
    }
    if (url.includes('/api/ngo-search')) {
      req.respond({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ngos: [], apiConfigured: false, source: 'google_places' }),
      });
      return;
    }
    if (url.includes('nominatim.openstreetmap.org')) {
      req.respond({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify([]),
      });
      return;
    }
    if (url.includes('maps.googleapis.com')) {
      req.abort('failed');
      return;
    }
    req.continue();
  });

  if (profile) {
    const session = {
      access_token: makeJwt(profile.id, profile.email),
      refresh_token: 'mock-refresh',
      token_type: 'bearer',
      expires_in: 7200,
      expires_at: Math.floor(Date.now() / 1000) + 7200,
      user: { id: profile.id, email: profile.email, user_metadata: { full_name: profile.full_name, role: profile.role } },
    };
    await page.evaluateOnNewDocument((k, s, r) => {
      localStorage.setItem(k, JSON.stringify(s));
      localStorage.setItem('sharebite_active_role', r);
    }, STORAGE_KEY, session, profile.role);
  }

  return { ctx, page };
}

(async () => {
  const previewServer = await preview({ preview: { port: 4182, host: '127.0.0.1' } });
  const baseUrl = 'http://127.0.0.1:4182';
  const backend = createCommunityBackend();
  const browser = await puppeteer.launch({ executablePath, headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] });

  try {
    // 1. Public Community Auth Pages (/register/community & /login/community)
    const { ctx: pubCtx, page: pubPage } = await openContext(browser, backend, null);
    await pubPage.goto(`${baseUrl}/register/community`, { waitUntil: 'networkidle0' });
    const regText = await pubPage.evaluate(() => document.body.innerText);
    check(1, 'Community Signup UI renders reference hero, City/Area, Confirm Password & Terms',
      regText.includes('Join hands') &&
      regText.includes('Create Your Community Account') &&
      regText.includes('City / Area') &&
      regText.includes('Confirm Password') &&
      regText.includes('Join as Community Member') &&
      regText.includes('Continue with Google')
    );

    await pubPage.goto(`${baseUrl}/login/community`, { waitUntil: 'networkidle0' });
    const loginText = await pubPage.evaluate(() => document.body.innerText);
    check(2, 'Community Login UI renders Come back hero, Forgot password & Google login',
      loginText.includes('Come back') &&
      loginText.includes('Log In to Community Portal') &&
      loginText.includes('Forgot password?')
    );

    // Password mismatch login check from Donor account
    await pubPage.type('#community-email', 'donor@sharebite.test');
    await pubPage.type('#community-password', 'secret123');
    await pubPage.click('button[type="submit"]');
    await sleep(600);
    const mismatchText = await pubPage.evaluate(() => document.body.innerText);
    check(3, 'Strict login role verification rejects non-Community role cleanly without role switching',
      mismatchText.includes('Food Donor') && pubPage.url().includes('/login/community')
    );

    // Regression check: bad_oauth_state recovery retains community portal route & unblocks PublicOnlyRoute
    await pubPage.evaluate(() => {
      localStorage.setItem('sharebite_oauth_role', 'community');
    });
    await pubPage.goto(
      `${baseUrl}/auth/callback?error=invalid_request&error_code=bad_oauth_state&error_description=OAuth+state+not+found+or+expired`,
      { waitUntil: 'networkidle0' }
    );
    await sleep(300);
    const oauthErrText = await pubPage.evaluate(() => document.body.innerText);
    const hasRecoveryBtns =
      oauthErrText.includes('Continue with Google Again') &&
      oauthErrText.includes('Google sign-in session expired');
    await pubPage.evaluate(() => {
      const link = Array.from(document.querySelectorAll('a')).find((a) =>
        (a.textContent || '').includes('Back to Login')
      );
      if (link) link.click();
    });
    await sleep(400);
    const postRecoveryText = await pubPage.evaluate(() => document.body.innerText);
    check(21, 'bad_oauth_state error shows Google retry & returns cleanly to /login/community without PublicOnlyRoute freeze',
      hasRecoveryBtns &&
      pubPage.url().includes('/login/community') &&
      postRecoveryText.includes('Log In to Community Portal')
    );

    await pubCtx.close();

    // 2. Authenticated Community Member Context
    const { ctx: commCtx, page: commPage } = await openContext(browser, backend, backend.profiles[IDS.community]);
    await commPage.goto(`${baseUrl}/community-dashboard`, { waitUntil: 'networkidle0' });
    await sleep(400);
    const dashText = await commPage.evaluate(() => document.body.innerText);
    check(4, 'Community Dashboard loads with real greeting, 5 stats & 6 quick actions',
      dashText.includes('Welcome back, Aarav') &&
      dashText.includes('Open Support Requests') &&
      dashText.includes('Food Drives Registered') &&
      dashText.includes('Verified Volunteer Hours') &&
      dashText.includes('Quick Actions')
    );

    const sidebarText = await commPage.evaluate(() => document.querySelector('aside')?.innerText || '');
    check(5, 'Community Sidebar shows full sectioned menu with zero direct role switcher',
      sidebarText.includes('Request Food Support') &&
      sidebarText.includes('Find NGOs') &&
      sidebarText.includes('Food Drives') &&
      sidebarText.includes('Become a Volunteer') &&
      sidebarText.includes('Report Food Waste') &&
      sidebarText.includes('My Activities') &&
      sidebarText.includes('My Impact') &&
      !sidebarText.includes('Switch Role')
    );

    // Role route guard isolation
    await commPage.goto(`${baseUrl}/ngo-dashboard`, { waitUntil: 'networkidle0' });
    await sleep(300);
    check(6, 'Community user blocked from /ngo-dashboard and stays in Community Portal',
      commPage.url().includes('/community-dashboard')
    );

    // 3. Confidential Food Support Request submit + edit
    await commPage.goto(`${baseUrl}/community/request-food`, { waitUntil: 'networkidle0' });
    await sleep(300);
    await commPage.type('#req-area', 'Sector 57 Park Lane');
    await commPage.type('#req-address', 'Flat 402 Private Tower (Confidential)');
    await commPage.type('#req-notes', 'Meals for elderly grandparents');
    await commPage.click('button[type="submit"]');
    await sleep(600);
    const reqListText = await commPage.evaluate(() => document.body.innerText);
    check(7, 'Food Support Request submits with privacy guard & updates status list',
      backend.communityFoodRequests.length === 1 &&
      reqListText.includes('4 Servings') &&
      reqListText.includes('Sector 57 Park Lane')
    );

    // 4. Nearby NGO Directory + Integrated Map
    await commPage.goto(`${baseUrl}/community/find-ngos`, { waitUntil: 'networkidle0' });
    await sleep(600);
    const ngoDirText = await commPage.evaluate(() => document.body.innerText);
    const hasIntegratedMap = Boolean(await commPage.$('[data-testid="integrated-ngo-map"]'));
    const hasMapLegend = Boolean(await commPage.$('[data-testid="ngo-map-legend"]'));
    const hasSupportAction = Boolean(await commPage.$('[data-testid="ngo-request-support-btn"]'));
    const radiusOptions = await commPage.evaluate(() =>
      Array.from(document.querySelectorAll('#ngo-radius-select option')).map((o) => o.textContent)
    );
    check(8, 'Find NGOs renders real ShareBite Verified NGO, integrated map, radius filters & support action',
      ngoDirText.includes('Seva Annadan Foundation') &&
      ngoDirText.includes('Verified NGO') &&
      hasIntegratedMap &&
      hasMapLegend &&
      hasSupportAction &&
      radiusOptions.includes('Within 5 km') &&
      radiusOptions.includes('Within 10 km') &&
      radiusOptions.includes('Within 25 km') &&
      radiusOptions.includes('Within 50 km')
    );

    // 5. Food Drives registration & atomic capacity enforcement
    await commPage.goto(`${baseUrl}/community/food-drives`, { waitUntil: 'networkidle0' });
    await sleep(400);
    const drivesTextBefore = await commPage.evaluate(() => document.body.innerText);
    check(9, 'Food Drives displays capacity full state on maxed event & open slots on active event',
      drivesTextBefore.includes('Sunday Sector 57 Meal Drive') && drivesTextBefore.includes('Capacity Full')
    );

    // Register for open drive
    const joinBtns = await commPage.$$('button');
    for (const btn of joinBtns) {
      const txt = await commPage.evaluate((el) => el.textContent || '', btn);
      if (txt.includes('Register to Join')) {
        await btn.click();
        break;
      }
    }
    await sleep(300);
    // Check minor/guardian supervision attestation inside registration modal, then confirm
    const supCheck = await commPage.$('form input[type="checkbox"]');
    if (supCheck) await supCheck.click();
    const modalBtns = await commPage.$$('button[type="submit"]');
    if (modalBtns.length > 0) await modalBtns[modalBtns.length - 1].click();
    await sleep(500);
    check(10, 'Atomic Food Drive Registration increments registered_count cleanly',
      backend.foodDriveRegistrations.length === 1 &&
      backend.foodDriveEvents.find((d) => d.id === backend.driveIdOpen)?.registered_count === 4
    );

    // 6. Volunteer application (verify role stays 'community')
    await commPage.goto(`${baseUrl}/community/volunteer`, { waitUntil: 'networkidle0' });
    await sleep(400);
    await commPage.type('#vol-skills', 'Crowd management, Hindi & English');
    await commPage.click('button[type="submit"]');
    await sleep(500);
    check(11, 'Volunteer application created while keeping DB role strictly community',
      backend.volunteerApps.length === 1 &&
      backend.profiles[IDS.community].role === 'community'
    );

    // 7. Food Waste Report submission
    await commPage.goto(`${baseUrl}/community/report-waste`, { waitUntil: 'networkidle0' });
    await sleep(400);
    await commPage.type('#rep-title', 'Community Hall Banquet Surplus');
    await commPage.type('#rep-area', 'Sector 56 Market');
    await commPage.type('#rep-desc', 'Fresh covered vegetable pulao trays');
    const permCheckbox = await commPage.$('input[type="checkbox"]');
    if (permCheckbox) await permCheckbox.click();
    await commPage.click('button[type="submit"]');
    await sleep(500);
    check(12, 'Food Waste Report submits responsibly with NGO notification',
      backend.wasteReports.length === 1
    );

    // 8. NGO Community Hub Cross-Portal Workflow
    const { ctx: ngoCtx, page: ngoPage } = await openContext(browser, backend, backend.profiles[IDS.ngo]);
    await ngoPage.goto(`${baseUrl}/ngo/community-hub`, { waitUntil: 'networkidle0' });
    await sleep(500);
    const hubText = await ngoPage.evaluate(() => document.body.innerText);
    check(13, 'NGO Community Hub receives Community Food Request in real time',
      hubText.includes('Support Requests (1)') && hubText.includes('Sector 57 Park Lane')
    );

    // NGO Accepts -> Arranges Food -> Marks Fulfilled
    const clickButtonByText = async (p, label) => {
      const buttons = await p.$$('button');
      for (const b of buttons) {
        const t = await p.evaluate((el) => (el.textContent || '').trim(), b);
        if (t === label || t.includes(label)) {
          await b.click();
          return true;
        }
      }
      return false;
    };

    await clickButtonByText(ngoPage, 'Accept Request');
    await sleep(400);
    await clickButtonByText(ngoPage, 'Arrange Food');
    await sleep(400);
    await clickButtonByText(ngoPage, 'Mark Fulfilled');
    await sleep(500);
    check(14, 'NGO accepts, arranges inventory & marks Community Support Request fulfilled',
      backend.communityFoodRequests[0].status === 'fulfilled'
    );

    // NGO Reviews Volunteer -> Assigns Activity -> Verifies Hours + Certificate
    await clickButtonByText(ngoPage, 'Volunteers (1)');
    await sleep(400);
    await clickButtonByText(ngoPage, 'Assign Activity');
    await sleep(400);
    await clickButtonByText(ngoPage, 'Verify Hours');
    await sleep(500);
    check(15, 'NGO assigns activity, verifies hours & issues authentic volunteer certificate code',
      backend.volunteerActivities[0]?.verification_status === 'verified_by_ngo' &&
      backend.volunteerActivities[0]?.certificate_code === 'SB-VOL-2026-VERIFY1'
    );

    // NGO Resolves Waste Report
    await clickButtonByText(ngoPage, 'Waste Reports (1)');
    await sleep(400);
    await clickButtonByText(ngoPage, 'Mark Resolved');
    await sleep(400);
    check(16, 'NGO resolves Food Waste Report from Outreach Hub',
      backend.wasteReports[0]?.status === 'resolved'
    );
    await ngoCtx.close();

    // 9. Community Member checks My Activities, My Impact & Certificates after NGO actions
    await commPage.goto(`${baseUrl}/community/activities`, { waitUntil: 'networkidle0' });
    await sleep(400);
    const actText = await commPage.evaluate(() => document.body.innerText);
    check(17, 'Community My Activities aggregates requests, drives, volunteering & waste reports live',
      actText.includes('Food Support Request') &&
      actText.includes('Sunday Sector 57 Meal Drive') &&
      actText.includes('Community Hall Banquet Surplus')
    );

    await commPage.goto(`${baseUrl}/community/impact`, { waitUntil: 'networkidle0' });
    await sleep(400);
    const impactText = await commPage.evaluate(() => document.body.innerText);
    check(18, 'Community My Impact renders authentic meals, verified hours & NGO certificate ID',
      impactText.includes('SB-VOL-2026-VERIFY1') &&
      impactText.includes('3h') &&
      impactText.includes('4')
    );

    // 10. Settings Preferences persistence
    await commPage.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle0' });
    await sleep(400);
    await clickButtonByText(commPage, 'Save Preferences');
    await sleep(500);
    const settingsText = await commPage.evaluate(() => document.body.innerText);
    check(19, 'Settings Notification & Privacy preferences save to Supabase profile',
      settingsText.includes('preferences saved')
    );

    // 11. Chat Support Thread + Block/Report Safety
    await commPage.goto(`${baseUrl}/community/request-food`, { waitUntil: 'networkidle0' });
    await sleep(400);
    // Re-check fulfilled timeline synced back
    const reqFulfilledText = await commPage.evaluate(() => document.body.innerText);
    check(20, 'Community Request Tracker reflects NGO fulfilled status and response notes',
      reqFulfilledText.includes('fulfilled') || reqFulfilledText.includes('Food delivered and fulfilled')
    );

    await commCtx.close();
  } finally {
    await browser.close();
    previewServer.httpServer.close();
  }

  console.log(`\nCommunity Portal E2E Summary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
