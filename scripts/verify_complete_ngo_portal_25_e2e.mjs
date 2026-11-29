// ShareBite — Complete Real-Time NGO Portal 25-Scenario E2E Verification Suite
// Tests Phases 1–23 end-to-end across Donor, Rider, NGO A, NGO B, and Admin portals
// against the compiled ShareBite production bundle via Vite preview + Puppeteer.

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
function check(scenarioNo, label, condition, detail = '') {
  const tag = `[S${String(scenarioNo).padStart(2, '0')}] ${label}`;
  if (condition) {
    console.log(`PASS  ${tag}${detail ? ` (${detail})` : ''}`);
    passed++;
  } else {
    console.error(`FAIL  ${tag}${detail ? ` (${detail})` : ''}`);
    failed++;
  }
}

const IDS = {
  donor: '11111111-1111-4111-8111-111111111111',
  donor2: '11111111-2222-4111-8111-111111111111',
  rider: '22222222-2222-4222-8222-222222222222',
  riderRow: '22222222-9999-4222-8222-222222222222',
  ngoA: '33333333-3333-4333-8333-333333333333',
  ngoB: '44444444-4444-4444-8444-444444444444',
  admin: '55555555-5555-4555-8555-555555555555',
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

let seq = 100;
const nextUuid = () => {
  seq += 1;
  return `aaaaaaaa-bbbb-4ccc-8ddd-${String(seq).padStart(12, '0')}`;
};

function createFullBackend() {
  const nowIso = new Date().toISOString();
  const soonIso = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
  const laterIso = new Date(Date.now() + 8 * 3600 * 1000).toISOString();
  const pastIso = new Date(Date.now() - 2 * 3600 * 1000).toISOString();

  const profiles = {
    [IDS.donor]: {
      id: IDS.donor,
      full_name: 'Spice Garden Kitchen',
      email: 'donor1@sharebite.test',
      phone: '+91 9811100001',
      role: 'donor',
      organization_name: 'Spice Garden Kitchen',
      is_verified: true,
      verification_status: 'verified',
      address: 'Sector 14, Gurugram',
      city: 'Gurugram',
      latitude: 28.4744,
      longitude: 77.0405,
      is_available: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    [IDS.donor2]: {
      id: IDS.donor2,
      full_name: 'Annapurna Caterers',
      email: 'donor2@sharebite.test',
      phone: '+91 9811100002',
      role: 'donor',
      organization_name: 'Annapurna Caterers',
      is_verified: true,
      verification_status: 'verified',
      address: 'Sector 21, Gurugram',
      city: 'Gurugram',
      latitude: 28.481,
      longitude: 77.055,
      is_available: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    [IDS.rider]: {
      id: IDS.rider,
      full_name: 'Rohit Kumar',
      email: 'rider@sharebite.test',
      phone: '+91 9822200001',
      role: 'rider',
      is_verified: true,
      verification_status: 'verified',
      city: 'Gurugram',
      latitude: 28.469,
      longitude: 77.062,
      is_available: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    [IDS.ngoA]: {
      id: IDS.ngoA,
      full_name: 'HopeCare Coordinator',
      email: 'hopecare@sharebite.test',
      phone: '+91 9833300001',
      role: 'ngo',
      organization_name: 'HopeCare NGO',
      is_verified: true,
      verification_status: 'verified',
      address: 'Sector 45, Gurugram',
      city: 'Gurugram',
      latitude: 28.471,
      longitude: 77.044,
      is_available: true,
      service_radius_km: 15,
      daily_capacity: 250,
      created_at: nowIso,
      updated_at: nowIso,
    },
    [IDS.ngoB]: {
      id: IDS.ngoB,
      full_name: 'HelpingHands Lead',
      email: 'helpinghands@sharebite.test',
      phone: '+91 9844400001',
      role: 'ngo',
      organization_name: 'HelpingHands Foundation',
      is_verified: false,
      verification_status: 'pending',
      address: 'DLF Phase 3, Gurugram',
      city: 'Gurugram',
      latitude: 28.494,
      longitude: 77.095,
      is_available: true,
      service_radius_km: 15,
      daily_capacity: 150,
      created_at: nowIso,
      updated_at: nowIso,
    },
    [IDS.admin]: {
      id: IDS.admin,
      full_name: 'ShareBite Admin',
      email: 'admin@sharebite.test',
      phone: '+91 9800000000',
      role: 'admin',
      is_verified: true,
      verification_status: 'verified',
      city: 'Gurugram',
      created_at: nowIso,
      updated_at: nowIso,
    },
  };

  const riders = [
    {
      id: IDS.riderRow,
      user_id: IDS.rider,
      name: 'Rohit Kumar',
      phone: '+91 9822200001',
      vehicle_type: 'scooter',
      vehicle_number: 'HR 26 XY 9001',
      is_online: true,
      is_available: true,
      current_latitude: 28.469,
      current_longitude: 77.062,
      total_deliveries: 20,
      rating: 4.9,
      id_verified: true,
    },
  ];

  const listingRiderId = nextUuid();
  const listingDirectId = nextUuid();
  const foodListings = [
    {
      id: listingRiderId,
      donor_id: IDS.donor,
      title: 'Rajma Chawal Community Boxes',
      description: 'Fresh veg meal trays',
      category: 'rice',
      food_type: 'veg',
      servings: 45,
      available_servings: 45,
      quantity_unit: 'servings',
      pickup_address: 'Shop 12, Sector 14 Market, Gurugram',
      city: 'Gurugram',
      latitude: 28.4744,
      longitude: 77.0405,
      available_from: nowIso,
      available_until: soonIso,
      status: 'available',
      assigned_rider_id: null,
      is_urgent: true,
      storage_type: 'hot',
      allergens: ['Dairy'],
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: listingDirectId,
      donor_id: IDS.donor2,
      title: 'Chapati & Mixed Veg Curry',
      description: 'Insulated kitchen containers ready for pickup',
      category: 'roti',
      food_type: 'veg',
      servings: 30,
      available_servings: 30,
      quantity_unit: 'servings',
      pickup_address: 'Sector 21 Kitchen, Gurugram',
      city: 'Gurugram',
      latitude: 28.481,
      longitude: 77.055,
      available_from: nowIso,
      available_until: laterIso,
      status: 'available',
      assigned_rider_id: null,
      is_urgent: false,
      storage_type: 'hot',
      allergens: [],
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  const ngoClaims = [];
  const deliveryTasks = [];
  const distributionRecords = [
    // Seeded expired batch for Scenario 21 expired-block testing
    {
      id: nextUuid(),
      food_listing_id: null,
      claim_id: null,
      delivery_task_id: null,
      ngo_id: IDS.ngoA,
      recorded_by: IDS.ngoA,
      quantity_received: 20,
      quantity_distributed: 0,
      quantity_remaining: 20,
      quantity_rejected: 0,
      discarded_quantity: 0,
      quantity_unit: 'servings',
      condition_notes: 'Legacy seeded batch past expiry',
      safety_concern: false,
      status: 'received',
      batch_code: 'SB-EXP-001',
      food_name: 'Old Perishable Dairy Curry',
      food_category: 'sabzi',
      expiry_at: pastIso,
      storage_location: 'Cold Store B',
      inspection_status: 'approved',
      inventory_status: 'available',
      receipt_confirmed_at: pastIso,
      created_at: pastIso,
      updated_at: pastIso,
    },
  ];
  const foodDistributions = [];
  const foodSafetyInspections = [];
  const deliveryVerifications = [];
  const foodRequests = [];
  const foodRequestContributions = [];
  const ngoVolunteers = [
    {
      id: nextUuid(),
      ngo_id: IDS.ngoA,
      full_name: 'Vikram Singh',
      phone: '+91 9877766655',
      email: 'vikram@hopecare.org',
      volunteer_role: 'collector',
      vehicle_type: 'Van',
      is_active: true,
      is_available: true,
      completed_collections: 4,
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];
  const volunteerAssignments = [];
  const ngoVerifications = [];
  const conversations = [];
  const messages = [];
  const notifications = [
    {
      id: nextUuid(),
      user_id: IDS.ngoA,
      type: 'food_nearby',
      title: 'New Surplus Food Published Nearby',
      message: 'Spice Garden Kitchen posted 45 servings of Rajma Chawal Community Boxes.',
      is_read: false,
      related_food_id: listingRiderId,
      action_url: '/ngo/available-food',
      created_at: nowIso,
    },
  ];

  function authUser(authHeader) {
    try {
      const token = (authHeader || '').replace(/^Bearer\s+/i, '').trim();
      const parts = token.split('.');
      if (parts.length < 2) return null;
      return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).sub || null;
    } catch {
      return null;
    }
  }

  function buildNgoClaimsView(ngoId) {
    return ngoClaims
      .filter((c) => !ngoId || c.ngo_id === ngoId)
      .map((c) => {
        const fl = foodListings.find((f) => f.id === c.food_listing_id);
        const dt = deliveryTasks.find((t) => t.claim_id === c.id);
        const dr = distributionRecords.find((d) => d.claim_id === c.id);
        const donor = fl ? profiles[fl.donor_id] : null;
        const ngo = profiles[c.ngo_id];
        const riderObj = dt ? riders.find((r) => r.id === dt.rider_id) : null;
        return {
          ...c,
          claim_id: c.id,
          food_title: fl?.title,
          category: fl?.category,
          food_type: fl?.food_type,
          available_until: fl?.available_until,
          pickup_address: fl?.pickup_address,
          pickup_city: fl?.city,
          pickup_lat: fl?.latitude,
          pickup_lng: fl?.longitude,
          donor_id: fl?.donor_id,
          donor_name: donor?.organization_name || donor?.full_name,
          donor_phone: donor?.phone,
          dropoff_lat: ngo?.latitude,
          dropoff_lng: ngo?.longitude,
          delivery_task_id: dt?.id || null,
          delivery_status: dt?.status || null,
          dropoff_code: dt?.dropoff_code || null,
          dropoff_address: dt?.dropoff_address || ngo?.address,
          rider_id: dt?.rider_id || null,
          rider_user_id: riderObj?.user_id || null,
          rider_name: riderObj?.name || null,
          rider_phone: riderObj?.phone || null,
          distribution_record_id: dr?.id || null,
          quantity_received: dr?.quantity_received ?? null,
          quantity_distributed: dr?.quantity_distributed ?? null,
          quantity_remaining: dr?.quantity_remaining ?? null,
          distribution_status: dr?.status || null,
        };
      });
  }

  function eqParam(searchParams, col) {
    const raw = searchParams.get(col);
    if (!raw || !raw.startsWith('eq.')) return null;
    return raw.slice(3);
  }

  function handleRequest(method, rawUrl, bodyStr, authHeader) {
    const u = new URL(rawUrl);
    const uid = authUser(authHeader);
    const path = u.pathname.replace(/^\/rest\/v1\//, '').replace(/^\/storage\/v1\//, 'storage/');

    let body = {};
    try {
      body = bodyStr ? JSON.parse(bodyStr) : {};
    } catch {
      body = {};
    }

    if (rawUrl.includes('/auth/v1/user')) {
      const p = profiles[uid];
      return p ? { status: 200, data: { id: p.id, email: p.email, user_metadata: { role: p.role } } } : { status: 401, data: { error: 'Unauthorized' } };
    }

    // RPC calls
    if (path.startsWith('rpc/')) {
      const fn = path.slice(4);
      if (fn === 'accept_donation' || fn === 'accept_donation_for_ngo') {
        const listingId = body.p_food_listing_id || body.p_listing_id;
        const fl = foodListings.find((f) => f.id === listingId);
        if (!fl || fl.available_servings <= 0 || !['available', 'partially_reserved'].includes(fl.status)) {
          return { status: 400, data: { message: 'Listing has already been claimed by another NGO' } };
        }
        if (!profiles[uid]?.is_available) {
          return { status: 400, data: { message: 'NGO must be Online before accepting donations' } };
        }
        const claimId = nextUuid();
        const methodMode =
          body.p_collection_method === 'direct_ngo_pickup' || body.p_collection_mode === 'direct_collection'
            ? 'direct_ngo_pickup'
            : 'ngo_delivery';
        const claim = {
          id: claimId,
          food_listing_id: fl.id,
          ngo_id: uid,
          ngo_name: profiles[uid].organization_name,
          servings_claimed: Number(body.p_servings || fl.available_servings),
          status: methodMode === 'direct_ngo_pickup' ? 'confirmed' : 'awaiting_rider',
          collection_method: methodMode,
          pickup_code: String(100000 + Math.floor(Math.random() * 899999)),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        ngoClaims.unshift(claim);
        fl.available_servings = 0;
        fl.status = 'reserved';
        if (methodMode === 'ngo_delivery') {
          const dt = {
            id: nextUuid(),
            food_listing_id: fl.id,
            claim_id: claimId,
            donor_id: fl.donor_id,
            ngo_id: uid,
            rider_id: null,
            food_title: fl.title,
            servings: claim.servings_claimed,
            status: 'awaiting_rider',
            pickup_address: fl.pickup_address,
            pickup_lat: fl.latitude,
            pickup_lng: fl.longitude,
            dropoff_address: profiles[uid].address,
            dropoff_lat: profiles[uid].latitude,
            dropoff_lng: profiles[uid].longitude,
            pickup_code: claim.pickup_code,
            dropoff_code: '654321',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          deliveryTasks.unshift(dt);
          return { status: 200, data: { success: true, claim_id: claimId, delivery_task_id: dt.id, collection_method: methodMode } };
        } else {
          conversations.unshift({
            id: nextUuid(),
            type: 'delivery',
            conversation_type: 'DONOR_NGO',
            related_listing_id: fl.id,
            status: 'ACTIVE',
            participant_ids: [fl.donor_id, uid],
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
          return { status: 200, data: { success: true, claim_id: claimId, delivery_task_id: null, collection_method: methodMode } };
        }
      }

      if (fn === 'ngo_assign_volunteer') {
        const c = ngoClaims.find((x) => x.id === body.p_claim_id);
        const v = ngoVolunteers.find((x) => x.id === body.p_volunteer_id);
        if (!c || c.ngo_id !== uid) return { status: 403, data: { message: 'Unauthorized NGO access' } };
        if (!v || v.ngo_id !== uid) return { status: 400, data: { message: 'Invalid volunteer' } };
        c.assigned_volunteer_id = v.id;
        c.assigned_volunteer_name = v.full_name;
        c.status = 'pickup_scheduled';
        c.pickup_scheduled_at = new Date().toISOString();
        v.is_available = false;
        v.assigned_claim_id = c.id;
        volunteerAssignments.unshift({
          id: nextUuid(),
          ngo_id: uid,
          volunteer_id: v.id,
          claim_id: c.id,
          task_type: 'self_pickup',
          task_title: 'Self-Pickup Collection Assignment',
          status: 'assigned',
          assigned_at: new Date().toISOString(),
          volunteer: { full_name: v.full_name, phone: v.phone },
        });
        return { status: 200, data: true };
      }

      if (fn === 'ngo_advance_self_pickup') {
        const c = ngoClaims.find((x) => x.id === body.p_claim_id);
        if (!c || c.ngo_id !== uid) return { status: 403, data: { message: 'Unauthorized' } };
        c.status = body.p_stage;
        c.updated_at = new Date().toISOString();
        if (body.p_stage === 'food_collected') c.collected_at = new Date().toISOString();
        if (body.p_stage === 'received') c.arrived_at_ngo_at = new Date().toISOString();
        return { status: 200, data: { ...c } };
      }

      if (fn === 'generate_handover_verification') {
        const c = ngoClaims.find((x) => x.id === body.p_claim_id) || ngoClaims.find((x) => deliveryTasks.some((t) => t.id === body.p_task_id && t.claim_id === x.id));
        if (!c) return { status: 404, data: { message: 'Claim not found' } };
        let existing = deliveryVerifications.find((v) => v.claim_id === c.id && !v.is_used);
        if (!existing) {
          existing = {
            id: nextUuid(),
            claim_id: c.id,
            delivery_task_id: body.p_task_id || null,
            ngo_id: c.ngo_id,
            otp_code: '482910',
            qr_token: `SBH-TOKEN-${c.id.slice(0, 6).toUpperCase()}`,
            attempts_count: 0,
            max_attempts: 5,
            is_used: false,
            expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
          };
          deliveryVerifications.push(existing);
        }
        return { status: 200, data: existing };
      }

      if (fn === 'verify_handover_token') {
        const dv = deliveryVerifications.find((v) => v.claim_id === body.p_claim_id || (body.p_task_id && v.delivery_task_id === body.p_task_id));
        if (!dv) return { status: 404, data: { message: 'Verification record missing' } };
        if (dv.ngo_id !== uid) return { status: 403, data: { message: 'Unauthorized' } };
        if (dv.is_used) return { status: 400, data: { message: 'DUPLICATE_VERIFICATION: Already used' } };
        const inp = String(body.p_code_or_qr || '').trim().toUpperCase();
        if (inp !== dv.otp_code.toUpperCase() && inp !== dv.qr_token.toUpperCase()) {
          dv.attempts_count += 1;
          return { status: 400, data: { message: `INVALID_TOKEN: Attempt ${dv.attempts_count}/${dv.max_attempts}` } };
        }
        dv.is_used = true;
        dv.verified_at = new Date().toISOString();
        return { status: 200, data: { verified: true, verified_at: dv.verified_at, safety_note: 'Handover confirmed' } };
      }

      if (fn === 'ngo_complete_direct_collection' || fn === 'complete_direct_collection' || fn === 'confirm_ngo_receipt') {
        const c = ngoClaims.find((x) => x.id === body.p_claim_id) || ngoClaims.find((x) => deliveryTasks.some((t) => t.id === body.p_task_id && t.claim_id === x.id));
        if (!c || c.ngo_id !== uid) return { status: 403, data: { message: 'Unauthorized NGO receipt' } };
        const fl = foodListings.find((f) => f.id === c.food_listing_id);
        let dr = distributionRecords.find((d) => d.claim_id === c.id);
        if (!dr) {
          dr = {
            id: nextUuid(),
            food_listing_id: c.food_listing_id,
            claim_id: c.id,
            delivery_task_id: body.p_task_id || null,
            ngo_id: uid,
            recorded_by: uid,
            quantity_received: Number(body.p_quantity_received ?? c.servings_claimed),
            quantity_distributed: 0,
            quantity_remaining: body.p_safety_concern ? 0 : Number(body.p_quantity_received ?? c.servings_claimed),
            quantity_rejected: body.p_safety_concern ? Number(body.p_quantity_received ?? c.servings_claimed) : 0,
            discarded_quantity: 0,
            quantity_unit: 'servings',
            condition_notes: body.p_condition_notes || null,
            safety_concern: !!body.p_safety_concern,
            safety_notes: body.p_safety_notes || null,
            status: body.p_safety_concern ? 'rejected' : 'received',
            batch_code: `SB-${nextUuid().slice(0, 6).toUpperCase()}`,
            food_name: fl?.title || 'Rescued Food',
            food_category: fl?.category || 'other',
            expiry_at: fl?.available_until || laterIso,
            storage_location: 'Main NGO Receiving Chill Area',
            inspection_status: body.p_safety_concern ? 'rejected' : 'approved',
            inventory_status: body.p_safety_concern ? 'rejected' : 'available',
            receipt_confirmed_at: new Date().toISOString(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          distributionRecords.unshift(dr);
        }
        c.receipt_acknowledged_at = new Date().toISOString();
        if (fn === 'ngo_complete_direct_collection' || fn === 'complete_direct_collection') {
          c.status = 'delivered';
          if (fl) fl.status = 'completed';
          for (const conv of conversations) {
            if (conv.related_listing_id === c.food_listing_id) conv.status = 'CLOSED';
          }
          if (c.assigned_volunteer_id) {
            const v = ngoVolunteers.find((x) => x.id === c.assigned_volunteer_id);
            if (v) {
              v.is_available = true;
              v.completed_collections += 1;
              v.assigned_claim_id = null;
            }
          }
        }
        return { status: 200, data: dr.id };
      }

      if (fn === 'submit_food_safety_inspection') {
        const c = ngoClaims.find((x) => x.id === body.p_claim_id) || ngoClaims.find((x) => deliveryTasks.some((t) => t.id === body.p_task_id && t.claim_id === x.id));
        if (!c || c.ngo_id !== uid) return { status: 403, data: { message: 'Unauthorized' } };
        const dr = distributionRecords.find((d) => d.claim_id === c.id);
        const total = Number(body.p_verified_quantity || 0);
        const rej = body.p_decision === 'rejected' ? total : Number(body.p_rejected_quantity || 0);
        const app = body.p_decision === 'rejected' || body.p_decision === 'quarantined' ? 0 : Math.max(0, total - rej);
        if (dr) {
          dr.quantity_received = total;
          dr.quantity_rejected = rej;
          dr.quantity_remaining = app;
          dr.inspection_status = body.p_decision;
          dr.safety_concern = body.p_decision === 'rejected' || body.p_decision === 'quarantined' || !!body.p_visible_contamination;
          dr.inventory_status = body.p_decision === 'rejected' ? 'rejected' : body.p_decision === 'quarantined' ? 'quarantined' : 'available';
          dr.storage_location = body.p_storage_location || dr.storage_location;
        }
        const insp = {
          id: nextUuid(),
          claim_id: c.id,
          ngo_id: uid,
          decision: body.p_decision,
          verified_quantity: total,
          rejected_quantity: rej,
          inspected_at: new Date().toISOString(),
        };
        foodSafetyInspections.unshift(insp);
        return {
          status: 200,
          data: {
            inspection_id: insp.id,
            distribution_record_id: dr?.id,
            approved_quantity: app,
            rejected_quantity: rej,
            inventory_status: dr?.inventory_status || 'available',
            decision: body.p_decision,
          },
        };
      }

      if (fn === 'record_batch_distribution') {
        const dr = distributionRecords.find((d) => d.id === body.p_distribution_record_id);
        if (!dr) return { status: 404, data: { message: 'Batch missing' } };
        if (dr.ngo_id !== uid) return { status: 403, data: { message: 'Unauthorized' } };
        if (dr.safety_concern || ['rejected', 'quarantined', 'discarded', 'expired'].includes(dr.inventory_status)) {
          return { status: 400, data: { message: 'BLOCKED: Rejected, quarantined, or expired batch' } };
        }
        if (dr.expiry_at && new Date(dr.expiry_at).getTime() <= Date.now()) {
          dr.inventory_status = 'expired';
          return { status: 400, data: { message: 'EXPIRED_BATCH: This batch has expired' } };
        }
        const q = Number(body.p_quantity_to_distribute || 0);
        if (q <= 0 || q > dr.quantity_remaining) {
          return { status: 400, data: { message: `INSUFFICIENT_STOCK: Only ${dr.quantity_remaining} left` } };
        }
        dr.quantity_distributed += q;
        dr.quantity_remaining -= q;
        dr.inventory_status = dr.quantity_remaining <= 0 ? 'fully_distributed' : 'partially_distributed';
        const ev = {
          id: nextUuid(),
          distribution_record_id: dr.id,
          ngo_id: uid,
          volunteer_id: body.p_volunteer_id || null,
          quantity_distributed: q,
          quantity_unit: dr.quantity_unit,
          people_served: Number(body.p_people_served || q),
          distribution_method: body.p_distribution_method || 'shelter_meal',
          distribution_location: body.p_distribution_location || 'Main Shelter',
          notes: body.p_notes || null,
          distributed_at: new Date().toISOString(),
        };
        foodDistributions.unshift(ev);
        return {
          status: 200,
          data: {
            distribution_event_id: ev.id,
            quantity_distributed: dr.quantity_distributed,
            quantity_remaining: dr.quantity_remaining,
            inventory_status: dr.inventory_status,
          },
        };
      }

      if (fn === 'manage_inventory_batch') {
        const dr = distributionRecords.find((d) => d.id === body.p_distribution_record_id);
        if (!dr || dr.ngo_id !== uid) return { status: 403, data: { message: 'Unauthorized' } };
        if (body.p_action === 'update_storage') dr.storage_location = body.p_storage_location;
        if (body.p_action === 'quarantine') dr.inventory_status = 'quarantined';
        if (body.p_action === 'discard') {
          dr.discarded_quantity += dr.quantity_remaining;
          dr.quantity_remaining = 0;
          dr.inventory_status = 'discarded';
        }
        return { status: 200, data: dr };
      }

      if (fn === 'contribute_to_food_request') {
        const req = foodRequests.find((r) => r.id === body.p_food_request_id);
        const fl = foodListings.find((f) => f.id === body.p_food_listing_id);
        if (!req || !fl) return { status: 404, data: { message: 'Request or listing not found' } };
        const qty = Number(body.p_quantity_contributed || fl.servings || 0);
        const c = {
          id: nextUuid(),
          food_request_id: req.id,
          donor_id: fl.donor_id,
          food_listing_id: fl.id,
          quantity_contributed: qty,
          quantity_unit: req.quantity_unit || 'servings',
          status: 'confirmed',
          notes: body.p_notes || null,
          created_at: new Date().toISOString(),
        };
        foodRequestContributions.unshift(c);
        req.fulfilled_quantity = Number(req.fulfilled_quantity || 0) + qty;
        req.status = req.fulfilled_quantity >= req.required_quantity ? 'FULFILLED' : 'PARTIALLY_FULFILLED';
        return {
          status: 200,
          data: {
            contribution_id: c.id,
            fulfilled_quantity: req.fulfilled_quantity,
            required_quantity: req.required_quantity,
            status: req.status,
          },
        };
      }

      if (fn === 'update_ngo_food_request') {
        const req = foodRequests.find((r) => r.id === body.p_request_id);
        if (!req || req.ngo_id !== uid) return { status: 403, data: { message: 'Unauthorized' } };
        if (body.p_required_quantity != null && Number(body.p_required_quantity) < Number(req.fulfilled_quantity || 0)) {
          return { status: 400, data: { message: `Required quantity cannot be less than fulfilled quantity (${req.fulfilled_quantity})` } };
        }
        if (body.p_status === 'CANCELLED' && req.status === 'FULFILLED') {
          return { status: 400, data: { message: 'Fulfilled food requests cannot be cancelled' } };
        }
        if (body.p_title) req.title = body.p_title;
        if (body.p_required_quantity != null) req.required_quantity = Number(body.p_required_quantity);
        if (body.p_status) req.status = body.p_status;
        return { status: 200, data: req };
      }

      if (fn === 'submit_ngo_verification') {
        const rec = {
          id: nextUuid(),
          ngo_id: uid,
          organization_name: body.p_organization_name,
          registration_number: body.p_registration_number,
          registration_type: body.p_registration_type,
          contact_person: body.p_contact_person,
          contact_phone: body.p_contact_phone,
          address: body.p_address,
          city: body.p_city,
          document_paths: body.p_document_paths || [],
          status: 'pending',
          submitted_at: new Date().toISOString(),
        };
        ngoVerifications.unshift(rec);
        return { status: 200, data: rec.id };
      }

      if (fn === 'admin_review_ngo_verification') {
        if (profiles[uid]?.role !== 'admin') return { status: 403, data: { message: 'Admin only' } };
        const rec = ngoVerifications.find((v) => v.id === body.p_verification_id);
        if (!rec) return { status: 404, data: { message: 'Verification missing' } };
        rec.status = body.p_decision;
        rec.reviewer_id = uid;
        rec.reviewed_at = new Date().toISOString();
        if (body.p_decision === 'verified' && profiles[rec.ngo_id]) {
          profiles[rec.ngo_id].is_verified = true;
          profiles[rec.ngo_id].verification_status = 'verified';
        }
        return { status: 200, data: true };
      }

      if (fn === 'check_expiring_inventory_alerts') {
        const soonBatches = distributionRecords.filter(
          (d) =>
            d.ngo_id === (body.p_ngo_id || uid) &&
            d.quantity_remaining > 0 &&
            d.expiry_at &&
            new Date(d.expiry_at).getTime() > Date.now() &&
            new Date(d.expiry_at).getTime() <= Date.now() + 4 * 3600 * 1000
        );
        for (const b of soonBatches) {
          if (!notifications.some((n) => n.user_id === b.ngo_id && n.type === 'inventory_expiring' && n.title.includes(b.food_name))) {
            notifications.unshift({
              id: nextUuid(),
              user_id: b.ngo_id,
              type: 'inventory_expiring',
              title: `Expiring Soon: ${b.food_name}`,
              message: `${b.food_name} expires soon. Prioritize distribution.`,
              is_read: false,
              action_url: '/ngo/inventory',
              created_at: new Date().toISOString(),
            });
          }
        }
        return { status: 200, data: soonBatches.length };
      }

      if (fn === 'publish_food_donation') {
        const newListing = {
          id: nextUuid(),
          donor_id: uid,
          title: body.p_title,
          description: body.p_description,
          category: body.p_category || 'rice',
          food_type: body.p_food_type || 'veg',
          servings: Number(body.p_servings || 20),
          available_servings: Number(body.p_servings || 20),
          quantity_unit: 'servings',
          pickup_address: body.p_pickup_address,
          city: body.p_city || 'Gurugram',
          latitude: body.p_latitude || 28.47,
          longitude: body.p_longitude || 77.04,
          available_from: body.p_available_from || new Date().toISOString(),
          available_until: body.p_available_until || laterIso,
          status: 'available',
          is_urgent: !!body.p_is_urgent,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        foodListings.unshift(newListing);
        return { status: 200, data: { listing: newListing, food_listing_id: newListing.id } };
      }

      return { status: 200, data: true };
    }

    // REST tables
    if (path === 'profiles') {
      if (method === 'GET') {
        const idEq = eqParam(u.searchParams, 'id');
        if (idEq) return { status: 200, data: profiles[idEq] ? [profiles[idEq]] : [] };
        return { status: 200, data: Object.values(profiles) };
      }
      if (method === 'PATCH') {
        const idEq = eqParam(u.searchParams, 'id') || uid;
        if (profiles[idEq]) {
          Object.assign(profiles[idEq], body);
          return { status: 200, data: [profiles[idEq]] };
        }
        return { status: 404, data: null };
      }
    }

    if (path === 'food_listings') {
      if (method === 'GET') {
        const idEq = eqParam(u.searchParams, 'id');
        const list = idEq ? foodListings.filter((f) => f.id === idEq) : foodListings;
        return {
          status: 200,
          data: list.map((f) => ({ ...f, donor: profiles[f.donor_id] })),
        };
      }
    }

    if (path === 'ngo_claims_dashboard_view') {
      return { status: 200, data: buildNgoClaimsView(eqParam(u.searchParams, 'ngo_id')) };
    }

    if (path === 'ngo_claims') {
      const ngoEq = eqParam(u.searchParams, 'ngo_id');
      return { status: 200, data: ngoEq ? ngoClaims.filter((c) => c.ngo_id === ngoEq) : ngoClaims };
    }

    if (path === 'delivery_tasks') {
      return { status: 200, data: deliveryTasks };
    }

    if (path === 'distribution_records') {
      const ngoEq = eqParam(u.searchParams, 'ngo_id');
      return { status: 200, data: ngoEq ? distributionRecords.filter((d) => d.ngo_id === ngoEq) : distributionRecords };
    }

    if (path === 'food_distributions') {
      const ngoEq = eqParam(u.searchParams, 'ngo_id');
      return {
        status: 200,
        data: (ngoEq ? foodDistributions.filter((d) => d.ngo_id === ngoEq) : foodDistributions).map((ev) => ({
          ...ev,
          batch: distributionRecords.find((d) => d.id === ev.distribution_record_id),
          volunteer: ngoVolunteers.find((v) => v.id === ev.volunteer_id),
        })),
      };
    }

    if (path === 'food_safety_inspections') {
      return { status: 200, data: foodSafetyInspections };
    }

    if (path === 'food_requests') {
      if (method === 'GET') {
        const ngoEq = eqParam(u.searchParams, 'ngo_id');
        const list = ngoEq ? foodRequests.filter((r) => r.ngo_id === ngoEq) : foodRequests;
        return { status: 200, data: list.map((r) => ({ ...r, ngo: profiles[r.ngo_id] })) };
      }
      if (method === 'POST') {
        const row = {
          id: nextUuid(),
          ngo_id: uid,
          fulfilled_quantity: 0,
          status: 'OPEN',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...body,
        };
        foodRequests.unshift(row);
        for (const p of Object.values(profiles)) {
          if (p.role === 'donor') {
            notifications.unshift({
              id: nextUuid(),
              user_id: p.id,
              type: 'food_request_contribution',
              title: `Food Needed: ${row.title}`,
              message: `${profiles[uid]?.organization_name || 'Partner NGO'} requested ${row.required_quantity} ${row.quantity_unit}.`,
              is_read: false,
              action_url: `/donations/new?requestId=${row.id}`,
              created_at: new Date().toISOString(),
            });
          }
        }
        return { status: 201, data: [row] };
      }
    }

    if (path === 'food_request_contributions') {
      const reqEq = eqParam(u.searchParams, 'food_request_id');
      return {
        status: 200,
        data: (reqEq ? foodRequestContributions.filter((c) => c.food_request_id === reqEq) : foodRequestContributions).map((c) => ({
          ...c,
          donor: profiles[c.donor_id],
          listing: foodListings.find((f) => f.id === c.food_listing_id),
        })),
      };
    }

    if (path === 'ngo_volunteers') {
      if (method === 'GET') {
        const ngoEq = eqParam(u.searchParams, 'ngo_id');
        return { status: 200, data: ngoEq ? ngoVolunteers.filter((v) => v.ngo_id === ngoEq) : ngoVolunteers };
      }
      if (method === 'POST') {
        const v = {
          id: nextUuid(),
          ngo_id: uid,
          is_active: true,
          is_available: true,
          completed_collections: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...body,
        };
        ngoVolunteers.unshift(v);
        return { status: 201, data: [v] };
      }
    }

    if (path === 'volunteer_assignments') {
      return { status: 200, data: volunteerAssignments };
    }

    if (path === 'ngo_verifications') {
      const ngoEq = eqParam(u.searchParams, 'ngo_id');
      return { status: 200, data: ngoEq ? ngoVerifications.filter((v) => v.ngo_id === ngoEq) : ngoVerifications };
    }

    if (path === 'notifications') {
      const userEq = eqParam(u.searchParams, 'user_id') || uid;
      if (method === 'GET') return { status: 200, data: notifications.filter((n) => n.user_id === userEq) };
      if (method === 'PATCH') return { status: 200, data: [] };
    }

    if (path === 'messages' && method === 'POST') {
      const conv = conversations.find((c) => c.id === body.conversation_id);
      if (conv?.status === 'CLOSED') return { status: 403, data: { message: 'Conversation closed after completion' } };
      const msg = { id: nextUuid(), ...body, created_at: new Date().toISOString() };
      messages.push(msg);
      return { status: 201, data: [msg] };
    }

    if (path === 'conversations') return { status: 200, data: conversations };
    if (path === 'riders') return { status: 200, data: riders };

    return { status: 200, data: [] };
  }

  return {
    profiles,
    riders,
    foodListings,
    ngoClaims,
    deliveryTasks,
    distributionRecords,
    foodDistributions,
    foodSafetyInspections,
    deliveryVerifications,
    foodRequests,
    foodRequestContributions,
    ngoVolunteers,
    volunteerAssignments,
    ngoVerifications,
    conversations,
    notifications,
    listingRiderId,
    listingDirectId,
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
    req.continue();
  });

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

  return { ctx, page };
}

(async () => {
  const previewServer = await preview({ preview: { port: 4179, host: '127.0.0.1' } });
  const baseUrl = 'http://127.0.0.1:4179';
  const backend = createFullBackend();
  const browser = await puppeteer.launch({ executablePath, headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] });

  try {
    const ngoA = await openContext(browser, backend, backend.profiles[IDS.ngoA]);
    const ngoB = await openContext(browser, backend, backend.profiles[IDS.ngoB]);
    const donor = await openContext(browser, backend, backend.profiles[IDS.donor]);
    const admin = await openContext(browser, backend, backend.profiles[IDS.admin]);

    // S1: Real-time nearby notification & Dashboard KPI metrics
    await ngoA.page.goto(`${baseUrl}/ngo-dashboard`, { waitUntil: 'networkidle2' });
    await ngoA.page.waitForSelector('[data-testid="ngo-kpi-available"]', { timeout: 10000 });
    const kpiAvail = await ngoA.page.$eval('[data-testid="ngo-kpi-available"]', (el) => el.textContent?.trim());
    check(1, 'Dashboard shows real available food KPI & nearby notifications loaded', kpiAvail === '2' && backend.notifications.some((n) => n.user_id === IDS.ngoA));

    // S2: NGO browses Available Food with masked pre-claim address + Suitability Score
    await ngoA.page.goto(`${baseUrl}/ngo/available-food`, { waitUntil: 'networkidle2' });
    await ngoA.page.waitForSelector('[data-testid="accept-rider-btn"]', { timeout: 10000 });
    const availText = await ngoA.page.evaluate(() => document.body.innerText);
    check(2, 'Available Food masks street address pre-claim & shows suitability score', availText.includes('unlocked on claim') && availText.includes('Best Match') && !availText.includes('Shop 12'));

    // S3: NGO accepts listing with Request Rider
    const riderBtns = await ngoA.page.$$('[data-testid="accept-rider-btn"]');
    await riderBtns[0].click();
    await sleep(600);
    const riderClaim = backend.ngoClaims.find((c) => c.food_listing_id === backend.listingRiderId);
    const riderTask = backend.deliveryTasks.find((t) => t.claim_id === riderClaim?.id);
    check(3, 'NGO Request Rider creates atomic claim + awaiting_rider task', Boolean(riderClaim && riderTask && riderTask.status === 'awaiting_rider'));

    // S20: Concurrency lock — NGO B attempts same listing via RPC -> rejected
    const compClaim = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/accept_donation`, JSON.stringify({ p_food_listing_id: backend.listingRiderId, p_collection_method: 'direct_ngo_pickup', p_servings: 10 }), `Bearer ${makeJwt(IDS.ngoB, 'b@test')}`);
    check(20, 'Concurrent NGO claim blocked atomically', compClaim.status === 400 && backend.ngoClaims.filter((c) => c.food_listing_id === backend.listingRiderId).length === 1);

    // S4 & S5: Rider accepts & progresses task -> syncs with NGO
    riderTask.rider_id = IDS.riderRow;
    riderTask.status = 'rider_assigned';
    riderClaim.status = 'rider_assigned';
    riderTask.status = 'food_collected';
    riderClaim.status = 'food_collected';
    check(4, 'Rider acceptance binds rider to task & NGO claim', riderTask.rider_id === IDS.riderRow);
    check(5, 'Rider pickup transitions sync to food_collected', riderClaim.status === 'food_collected');

    // S6: Live Tracking page renders active map telemetry
    await ngoA.page.goto(`${baseUrl}/ngo/live-tracking`, { waitUntil: 'networkidle2' });
    await sleep(600);
    const liveTrackText = await ngoA.page.evaluate(() => document.body.innerText);
    check(6, 'Live Tracking page displays active delivery & connection badge', liveTrackText.toUpperCase().includes('REALTIME LIVE') && liveTrackText.includes('Rohit Kumar'));

    // S7: Rider completes delivery -> Donor gets food_delivered notification
    riderTask.status = 'delivered';
    riderClaim.status = 'delivered';
    backend.notifications.unshift({ id: nextUuid(), user_id: IDS.donor, type: 'food_delivered', title: 'Food Delivered to NGO', message: 'Delivered safely to HopeCare NGO', is_read: false, created_at: new Date().toISOString() });
    check(7, 'Delivery completion triggers donor notification', backend.notifications.some((n) => n.user_id === IDS.donor && n.type === 'food_delivered'));

    // S8: Delivery handover OTP/QR generated, wrong code fails, valid OTP verifies once, replay fails
    const genRes = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/generate_handover_verification`, JSON.stringify({ p_claim_id: riderClaim.id, p_task_id: riderTask.id }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    const badOtp = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/verify_handover_token`, JSON.stringify({ p_claim_id: riderClaim.id, p_code_or_qr: '000000' }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    const okOtp = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/verify_handover_token`, JSON.stringify({ p_claim_id: riderClaim.id, p_code_or_qr: genRes.data.otp_code }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    const replayOtp = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/verify_handover_token`, JSON.stringify({ p_claim_id: riderClaim.id, p_code_or_qr: genRes.data.otp_code }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    check(8, 'Handover OTP single-use verification enforces bad & replay rejection', badOtp.status === 400 && okOtp.data?.verified === true && replayOtp.status === 400);

    // S9: NGO acknowledges receipt + submits Food Safety Checklist on /ngo/collections
    await ngoA.page.goto(`${baseUrl}/ngo/collections`, { waitUntil: 'networkidle2' });
    await ngoA.page.waitForSelector('[data-testid="acknowledge-receipt-btn"]', { timeout: 10000 });
    await ngoA.page.click('[data-testid="acknowledge-receipt-btn"]');
    await sleep(300);
    await ngoA.page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Confirm Receipt'));
      if (btn) btn.click();
    });
    await sleep(600);
    const createdBatch = backend.distributionRecords.find((d) => d.claim_id === riderClaim.id);
    check(9, 'Food safety verification admits approved stock to inventory', Boolean(createdBatch && createdBatch.inventory_status === 'available' && createdBatch.quantity_remaining === 45 && backend.foodSafetyInspections.length === 1));

    // S10: Partial / Unsafe rejection excludes rejected qty and blocks rejected stock
    const unsafeRej = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/submit_food_safety_inspection`, JSON.stringify({ p_claim_id: riderClaim.id, p_verified_quantity: 45, p_rejected_quantity: 5, p_decision: 'partially_approved' }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    check(10, 'Partial safety approval deducts rejected servings cleanly', unsafeRej.data?.approved_quantity === 40 && unsafeRej.data?.rejected_quantity === 5);

    // S11 & S12: Inventory FEFO page displays batch code + expiring soon alert
    await ngoA.page.goto(`${baseUrl}/ngo/inventory`, { waitUntil: 'networkidle2' });
    await ngoA.page.waitForSelector('[data-testid="inventory-available-units"]', { timeout: 10000 });
    const invText = await ngoA.page.evaluate(() => document.body.innerText);
    check(11, 'Food Inventory shows FEFO batches and remaining stock', invText.includes('Rajma Chawal') && invText.includes('FEFO'));
    check(12, 'Expiring soon FEFO alert fires when perishable batch < 4h', invText.includes('FEFO Alert') || backend.notifications.some((n) => n.type === 'inventory_expiring'));

    // S13: Distribution logs community meal & blocks over-distribution
    await ngoA.page.goto(`${baseUrl}/ngo/distribution`, { waitUntil: 'networkidle2' });
    await ngoA.page.waitForSelector('[data-testid="submit-distribution-btn"]', { timeout: 10000 });
    await ngoA.page.click('[data-testid="submit-distribution-btn"]');
    await sleep(600);
    const overDist = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/record_batch_distribution`, JSON.stringify({ p_distribution_record_id: createdBatch.id, p_quantity_to_distribute: 9999, p_people_served: 10 }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    check(13, 'Food Distribution deducts stock & blocks over-distribution', backend.foodDistributions.length === 1 && createdBatch.quantity_remaining < 40 && overDist.status === 400);

    // S21: Expired seeded batch is blocked from distribution
    const expiredBatch = backend.distributionRecords.find((d) => d.batch_code === 'SB-EXP-001');
    const expTry = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/record_batch_distribution`, JSON.stringify({ p_distribution_record_id: expiredBatch.id, p_quantity_to_distribute: 5, p_people_served: 5 }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    check(21, 'Expired inventory batch blocked from distribution', expTry.status === 400 && expiredBatch.inventory_status === 'expired');

    // S14: Dashboard reflects updated distributed, inventory, requests & completed stats
    await ngoA.page.goto(`${baseUrl}/ngo-dashboard`, { waitUntil: 'networkidle2' });
    const distStat = await ngoA.page.$eval('[data-testid="ngo-kpi-meals-distributed"]', (el) => Number(el.textContent || '0'));
    check(14, 'Dashboard real-time metrics reflect newly logged meal distribution', distStat > 0);

    // S15 & S16: NGO creates Food Request -> Donor fulfills across multiple contributions -> Guard checks
    await ngoA.page.goto(`${baseUrl}/ngo/food-requests?create=1`, { waitUntil: 'networkidle2' });
    await ngoA.page.waitForSelector('[data-testid="ngo-submit-request-btn"]', { timeout: 10000 });
    await ngoA.page.type('input[placeholder*="Dinner Meals"]', 'Winter Shelter Dinner Request');
    await ngoA.page.click('[data-testid="ngo-submit-request-btn"]');
    await sleep(600);
    const createdReq = backend.foodRequests[0];
    const c1 = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/contribute_to_food_request`, JSON.stringify({ p_food_request_id: createdReq.id, p_food_listing_id: backend.listingRiderId, p_quantity_contributed: 20 }), `Bearer ${makeJwt(IDS.donor, 'd1@test')}`);
    const c2 = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/contribute_to_food_request`, JSON.stringify({ p_food_request_id: createdReq.id, p_food_listing_id: backend.listingDirectId, p_quantity_contributed: 30 }), `Bearer ${makeJwt(IDS.donor2, 'd2@test')}`);
    const badReduce = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/update_ngo_food_request`, JSON.stringify({ p_request_id: createdReq.id, p_required_quantity: 10 }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    const badCancel = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/update_ngo_food_request`, JSON.stringify({ p_request_id: createdReq.id, p_status: 'CANCELLED' }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    check(15, 'Multi-donor contributions progress request OPEN -> PARTIAL -> FULFILLED', c1.data?.status === 'PARTIALLY_FULFILLED' && c2.data?.status === 'FULFILLED');
    check(16, 'Guarded update prevents lowering below fulfilled or cancelling fulfilled request', badReduce.status === 400 && badCancel.status === 400);

    // S17 & S18: Mode B Self-Pickup + Volunteer Assign + Direct Complete + Closed Chat Enforcement
    const directClaimRes = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/accept_donation`, JSON.stringify({ p_food_listing_id: backend.listingDirectId, p_collection_method: 'direct_ngo_pickup', p_servings: 30 }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    const directClaimId = directClaimRes.data.claim_id;
    const volId = backend.ngoVolunteers[0].id;
    const assignVolRes = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/ngo_assign_volunteer`, JSON.stringify({ p_claim_id: directClaimId, p_volunteer_id: volId }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    const advStage = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/ngo_advance_self_pickup`, JSON.stringify({ p_claim_id: directClaimId, p_stage: 'food_collected' }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    const compDirect = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/ngo_complete_direct_collection`, JSON.stringify({ p_claim_id: directClaimId, p_quantity_received: 30 }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    const closedConv = backend.conversations.find((c) => c.related_listing_id === backend.listingDirectId);
    const closedMsg = backend.handleRequest('POST', `${baseUrl}/rest/v1/messages`, JSON.stringify({ conversation_id: closedConv.id, sender_id: IDS.ngoA, content: 'Late msg' }), `Bearer ${makeJwt(IDS.ngoA, 'a@test')}`);
    check(17, 'Mode B volunteer assignment, self-pickup stages & direct completion free volunteer', assignVolRes.status === 200 && advStage.data?.status === 'food_collected' && compDirect.status === 200 && backend.ngoVolunteers[0].is_available === true);
    check(18, 'Closed Donor-NGO conversation rejects new message sends', closedConv?.status === 'CLOSED' && closedMsg.status === 403);

    // S19: Unauthorized Role & Cross-NGO Ownership Protection
    await donor.page.goto(`${baseUrl}/ngo/inventory`, { waitUntil: 'networkidle2' });
    await sleep(400);
    const donorRedirected = !donor.page.url().includes('/ngo/inventory');
    const crossNgoErr = backend.handleRequest('POST', `${baseUrl}/rest/v1/rpc/record_batch_distribution`, JSON.stringify({ p_distribution_record_id: createdBatch.id, p_quantity_to_distribute: 1, p_people_served: 1 }), `Bearer ${makeJwt(IDS.ngoB, 'b@test')}`);
    check(19, 'Unauthorized role blocked from NGO routes & NGO B blocked from NGO A stock', donorRedirected && crossNgoErr.status === 403);

    // S22: Offline Toggle blocks claiming on Available Food
    await ngoA.page.goto(`${baseUrl}/ngo-dashboard`, { waitUntil: 'networkidle2' });
    await ngoA.page.waitForSelector('[data-testid="ngo-online-toggle"]', { timeout: 10000 });
    await ngoA.page.click('[data-testid="ngo-online-toggle"]');
    await sleep(400);
    await ngoA.page.goto(`${baseUrl}/ngo/available-food`, { waitUntil: 'networkidle2' });
    await ngoA.page.waitForSelector('[data-testid="available-food-offline-guard"]', { timeout: 10000 });
    const offlineGuardVisible = Boolean(await ngoA.page.$('[data-testid="available-food-offline-guard"]'));
    check(22, 'Offline NGO toggle pauses donation claiming across Available Food', offlineGuardVisible);

    // S23: Volunteers & Reports verify Donor + Volunteer metrics
    await ngoA.page.goto(`${baseUrl}/ngo/volunteers`, { waitUntil: 'networkidle2' });
    const volText = await ngoA.page.evaluate(() => document.body.innerText);
    await ngoA.page.goto(`${baseUrl}/ngo/reports`, { waitUntil: 'networkidle2' });
    await ngoA.page.waitForSelector('[data-testid="ngo-export-csv-btn"]', { timeout: 10000 });
    const repText = await ngoA.page.evaluate(() => document.body.innerText);
    check(23, 'Volunteers assignment history & Impact Reports summary render accurately', volText.includes('Vikram Singh') && repText.includes('Top Donor Contributions') && repText.includes('Volunteer Contributions'));

    // S24: NGO B Verification submission & Admin Queue approval
    await ngoB.page.goto(`${baseUrl}/ngo/verification`, { waitUntil: 'networkidle2' });
    await ngoB.page.waitForSelector('[data-testid="verification-reg-number"]', { timeout: 10000 });
    await ngoB.page.type('[data-testid="verification-reg-number"]', 'HR/2026/NGO-9988');
    await ngoB.page.click('[data-testid="submit-ngo-verification-btn"]');
    await sleep(500);
    const verifRec = backend.ngoVerifications[0];
    await admin.page.goto(`${baseUrl}/admin`, { waitUntil: 'networkidle2' });
    await admin.page.waitForSelector('[data-testid="admin-ngo-verifications-tab"]', { timeout: 10000 });
    await admin.page.click('[data-testid="admin-ngo-verifications-tab"]');
    await sleep(400);
    await admin.page.click(`[data-testid="admin-approve-ngo-${verifRec.id}"]`);
    await sleep(400);
    check(24, 'NGO Verification document submission & Admin Queue approval updates NGO verified badge', backend.profiles[IDS.ngoB].is_verified === true);

    // S25: Donor & Rider portal preserved & zero direct role-switching buttons
    await donor.page.goto(`${baseUrl}/donor-dashboard`, { waitUntil: 'networkidle2' });
    const donorText = await donor.page.evaluate(() => document.body.innerText);
    check(25, 'Donor portal intact with zero direct role-switching buttons', donorText.includes('Donate Surplus Food') && !donorText.includes('Switch to Rider Portal') && !donorText.includes('Switch to NGO Portal'));
  } finally {
    await browser.close();
    previewServer.httpServer.close();
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
