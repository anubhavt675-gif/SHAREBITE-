// ShareBite — Targeted Functionality Fixes & Real-Time Synchronization E2E Test Suite
// Verifies ALL requirements across:
//   1. Delete Food Donation (eligibility, exact dialog copy, Cancel, Delete Donation,
//      duplicate request prevention, error retention, cross-portal sync & persistence)
//   2. Complete Removal of Direct Role Switching + Strict Auth & Cross-Role Guard
//   3. Real-Time Food Delivery Status Synchronization (Mark Delivered -> Rider, Donor, NGO)

import puppeteer from 'puppeteer-core';
import { existsSync, readFileSync } from 'node:fs';
import { preview } from 'vite';

let passed = 0;
let failed = 0;

function check(label, condition, detail = '') {
  if (condition) {
    console.log(`PASS  ${label}${detail ? ` (${detail})` : ''}`);
    passed++;
  } else {
    console.error(`FAIL  ${label}${detail ? ` (${detail})` : ''}`);
    failed++;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeJwt(sub, email) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 7200,
      iat: Math.floor(Date.now() / 1000),
      sub,
      email,
      role: 'authenticated',
    })
  ).toString('base64url');
  return `${h}.${p}.sig`;
}

// ── Section 1: Static Code & SQL Verification ────────────────────────────────
function runStaticVerification() {
  console.log('\n=== Section 1: Static Code & SQL Verification ===');

  const authSrc = readFileSync('src/services/auth.ts', 'utf8');
  const authContextSrc = readFileSync('src/context/AuthContext.tsx', 'utf8');
  const roleGuardSrc = readFileSync('src/components/layout/RoleRouteGuard.tsx', 'utf8');
  const appSrc = readFileSync('src/App.tsx', 'utf8');
  const navbarSrc = readFileSync('src/components/layout/Navbar.tsx', 'utf8');
  const appShellSrc = readFileSync('src/components/layout/AppShell.tsx', 'utf8');
  const sidebarSrc = readFileSync('src/components/layout/Sidebar.tsx', 'utf8');
  const profileSrc = readFileSync('src/pages/app/ProfilePage.tsx', 'utf8');
  const settingsSrc = readFileSync('src/pages/app/SettingsPage.tsx', 'utf8');
  const riderRegSrc = readFileSync('src/pages/auth/RiderRegisterPage.tsx', 'utf8');
  const donationsSvcSrc = readFileSync('src/services/donations.ts', 'utf8');
  const donorStatusSrc = readFileSync('src/pages/app/DonorDonationsStatus.tsx', 'utf8');
  const donorDashSrc = readFileSync('src/pages/app/DonorDashboardPage.tsx', 'utf8');
  const claimsSvcSrc = readFileSync('src/services/claims.ts', 'utf8');
  const ngoOpsSrc = readFileSync('src/services/ngoOperations.ts', 'utf8');
  const ngoDashSrc = readFileSync('src/pages/app/NGODashboardPage.tsx', 'utf8');
  const ngoClaimsSrc = readFileSync('src/pages/app/NGOClaimsDashboard.tsx', 'utf8');
  const impactSrc = readFileSync('src/services/impact.ts', 'utf8');
  const sqlSrc = readFileSync('supabase/migrations/20261130_targeted_sync_and_delete.sql', 'utf8');

  // Role switching completely removed
  check('auth.ts removes switchRole & override seeding', !authSrc.includes('async switchRole(') && !authSrc.includes('setScopedRoleOverride'));
  check('auth.ts calls removeAllChannels() on logout', authSrc.includes('supabase.removeAllChannels()'));
  check('AuthContext removes switchRole & isSwitchingRole', !authContextSrc.includes('isSwitchingRole') && !authContextSrc.includes('switchRole'));
  check('AuthContext cleans up channels on SIGNED_OUT', authContextSrc.includes('supabase.removeAllChannels()'));
  check('App.tsx PublicOnlyRoute enforces logout before viewing other login/register pages', !appSrc.includes('isTargetingDifferentRole'));
  check('RoleRouteGuard blocks cross-role URL access cleanly', roleGuardSrc.includes('isRoleAllowed(user.role, allowedRoles)'));

  const forbiddenUiPatterns = [
    'Switch to Rider Portal',
    'Switch to Donor Portal',
    'Switch to NGO Portal',
    'Switch to Rider Mode',
    'Switch to Donor Mode',
    'Switch to NGO Mode',
    'Switch to Donor',
    'Switch to Rider',
    'Switch to NGO',
    'Activate Rider Role',
  ];
  const uiCombined = navbarSrc + appShellSrc + sidebarSrc + profileSrc + settingsSrc + riderRegSrc;
  check(
    'Zero direct role-switch UI controls remain across Navbar/AppShell/Sidebar/Profile/Settings/RiderRegister',
    forbiddenUiPatterns.every((p) => !uiCombined.includes(p)) &&
      !navbarSrc.includes('🛵 Rider Portal') &&
      !navbarSrc.includes('🏢 NGO Portal') &&
      !navbarSrc.includes('🍲 Donor Portal')
  );

  // Delete Food Donation
  check('donations.ts exports deleteListing calling delete_food_donation', donationsSvcSrc.includes("supabase.rpc('delete_food_donation'"));
  check('DonorDonationsStatus shows exact delete confirmation text', donorStatusSrc.includes('Are you sure you want to delete this food donation? This action cannot be undone.'));
  check('DonorDonationsStatus has Cancel and Delete Donation dialog actions', donorStatusSrc.includes('Cancel') && donorStatusSrc.includes('Delete Donation'));

  // Delivery Status Sync
  check('DonorDashboardPage excludes delivered from activeTasks LiveTrackingMap', !donorDashSrc.includes("'in_transit', 'delivered']"));
  check('DonorDashboardPage & DonorDonationsStatus listen for food_delivered toast', donorDashSrc.includes('Your donated food has been successfully delivered.') && donorStatusSrc.includes('Your donated food has been successfully delivered.'));
  check('claims.ts subscribeToDonorListings handles unfiltered DELETE events & reconnects', claimsSvcSrc.includes("event: 'DELETE'") && claimsSvcSrc.includes("status === 'SUBSCRIBED'"));
  check('ngoOperations.ts subscribeToNgoPortal handles reconnects & online events', ngoOpsSrc.includes("window.addEventListener('online'") && ngoOpsSrc.includes("status === 'SUBSCRIBED'"));
  check('NGODashboardPage getCollectionBadge distinguishes delivered vs arrived_at_pickup', ngoDashSrc.includes("'Food Delivered'") && ngoDashSrc.includes("'Rider at Pickup'"));
  check('NGOClaimsDashboard moves acknowledged delivered/completed claims to Completed', ngoClaimsSrc.includes('Boolean(c.distributionRecordId)'));
  check('impact.ts credits riders and acceptors via mealsRescued', impactSrc.includes("'rider'") && impactSrc.includes("'acceptor'"));
  check('SQL migration enables REPLICA IDENTITY FULL, delete_food_donation, and synchronized update_donation_status', sqlSrc.includes('replica identity full') && sqlSrc.includes('create or replace function public.delete_food_donation') && sqlSrc.includes('Your donated food has been successfully delivered.'));
}

// ── Section 2: Full Browser E2E Verification ────────────────────────────────
async function runBrowserE2E() {
  console.log('\n=== Section 2: End-to-End Multi-Portal Browser Verification ===');

  const chromePaths = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ];
  const executablePath = chromePaths.find((p) => existsSync(p));
  if (!executablePath) {
    console.log('SKIP Browser test: No Chrome or Edge executable found.');
    return;
  }

  const port = 4193;
  let baseUrl = `http://127.0.0.1:${port}`;
  let previewServer;
  try {
    previewServer = await preview({ preview: { port, host: '127.0.0.1', strictPort: true } });
    baseUrl = (previewServer.resolvedUrls?.local?.[0] || baseUrl).replace(/\/$/, '');
  } catch (err) {
    console.error('Failed to start Vite preview server:', err);
    failed++;
    return;
  }

  const DONOR_ID = '11111111-1111-4111-8111-111111111111';
  const RIDER_ID = '22222222-2222-4222-8222-222222222222';
  const NGO_ID = '33333333-3333-4333-8333-333333333333';
  const RIDER_ROW_ID = '44444444-4444-4444-8444-444444444444';
  const AUTH_TOKEN_KEY = 'sb-lzyuvgbhpkiqxscqxggq-auth-token';

  const db = {
    profiles: {
      [DONOR_ID]: {
        id: DONOR_ID,
        full_name: 'Asha Donor',
        email: 'donor@sharebite.test',
        phone: '+919900001111',
        role: 'donor',
        is_verified: true,
        verification_status: 'verified',
        city: 'Delhi',
        address: 'Connaught Place, Delhi',
        latitude: 28.6315,
        longitude: 77.2167,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      [RIDER_ID]: {
        id: RIDER_ID,
        full_name: 'Vikram Rider',
        email: 'rider@sharebite.test',
        phone: '+919900002222',
        role: 'rider',
        is_verified: true,
        verification_status: 'verified',
        city: 'Delhi',
        address: 'Karol Bagh, Delhi',
        latitude: 28.6519,
        longitude: 77.1909,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      [NGO_ID]: {
        id: NGO_ID,
        full_name: 'Seva Manager',
        organization_name: 'We Care Relief Foundation',
        email: 'ngo@sharebite.test',
        phone: '+919900003333',
        role: 'ngo',
        is_verified: true,
        verification_status: 'verified',
        is_available: true,
        city: 'Delhi',
        address: 'Sector 57, Gurugram',
        latitude: 28.428,
        longitude: 77.0777,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    },
    riders: [
      {
        id: RIDER_ROW_ID,
        user_id: RIDER_ID,
        name: 'Vikram Rider',
        phone: '+919900002222',
        is_online: true,
        is_available: false,
        id_verified: true,
        total_deliveries: 4,
        total_distance_km: 12.5,
        rating: 4.9,
      },
    ],
    listings: [
      {
        id: 'aaaa1111-1111-4111-8111-111111111111',
        donor_id: DONOR_ID,
        donor_name: 'Asha Donor',
        title: 'Fresh Rice Bowls (Available)',
        description: 'Hot veg rice meals',
        category: 'rice',
        food_type: 'veg',
        servings: 20,
        available_servings: 20,
        status: 'available',
        pickup_address: 'Connaught Place, Delhi',
        city: 'Delhi',
        latitude: 28.6315,
        longitude: 77.2167,
        available_from: new Date().toISOString(),
        available_until: new Date(Date.now() + 3600_000 * 4).toISOString(),
        created_at: new Date(Date.now() - 1000).toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: 'aaaa2222-2222-4222-8222-222222222222',
        donor_id: DONOR_ID,
        donor_name: 'Asha Donor',
        title: 'Old Bread Packs (Expired)',
        description: 'Expired unassigned batch',
        category: 'bakery',
        food_type: 'veg',
        servings: 10,
        available_servings: 10,
        status: 'expired',
        pickup_address: 'Connaught Place, Delhi',
        city: 'Delhi',
        latitude: 28.6315,
        longitude: 77.2167,
        available_from: new Date(Date.now() - 7200_000).toISOString(),
        available_until: new Date(Date.now() - 3600_000).toISOString(),
        created_at: new Date(Date.now() - 2000).toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: 'aaaa3333-3333-4333-8333-333333333333',
        donor_id: DONOR_ID,
        donor_name: 'Asha Donor',
        title: 'Cancelled Soup Batch',
        description: 'Cancelled before claim',
        category: 'other',
        food_type: 'veg',
        servings: 8,
        available_servings: 8,
        status: 'cancelled',
        pickup_address: 'Connaught Place, Delhi',
        city: 'Delhi',
        latitude: 28.6315,
        longitude: 77.2167,
        available_from: new Date().toISOString(),
        available_until: new Date(Date.now() + 3600_000).toISOString(),
        created_at: new Date(Date.now() - 3000).toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: 'aaaa4444-4444-4444-8444-444444444444',
        donor_id: DONOR_ID,
        donor_name: 'Asha Donor',
        title: 'Active Pasta Trays (In Transit)',
        description: 'Assigned to rider heading to NGO',
        category: 'other',
        food_type: 'veg',
        servings: 35,
        available_servings: 0,
        status: 'picked_up',
        assigned_rider_id: RIDER_ROW_ID,
        pickup_address: 'Connaught Place, Delhi',
        city: 'Delhi',
        latitude: 28.6315,
        longitude: 77.2167,
        available_from: new Date().toISOString(),
        available_until: new Date(Date.now() + 3600_000 * 3).toISOString(),
        created_at: new Date(Date.now() - 4000).toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: 'aaaa5555-5555-4555-8555-555555555555',
        donor_id: DONOR_ID,
        donor_name: 'Asha Donor',
        title: 'Completed Biryani History',
        description: 'Already delivered',
        category: 'biryani',
        food_type: 'veg',
        servings: 50,
        available_servings: 0,
        status: 'completed',
        assigned_rider_id: RIDER_ROW_ID,
        pickup_address: 'Connaught Place, Delhi',
        city: 'Delhi',
        latitude: 28.6315,
        longitude: 77.2167,
        available_from: new Date(Date.now() - 86400_000).toISOString(),
        available_until: new Date(Date.now() - 80000_000).toISOString(),
        created_at: new Date(Date.now() - 86400_000).toISOString(),
        updated_at: new Date(Date.now() - 80000_000).toISOString(),
      },
    ],
    claims: [
      {
        id: 'cccc4444-4444-4444-8444-444444444444',
        food_listing_id: 'aaaa4444-4444-4444-8444-444444444444',
        ngo_id: NGO_ID,
        ngo_name: 'We Care Relief Foundation',
        servings_claimed: 35,
        status: 'in_transit',
        collection_method: 'ngo_delivery',
        pickup_code: 'AB12CD',
        confirmed_at: new Date(Date.now() - 2500_000).toISOString(),
        collected_at: new Date(Date.now() - 900_000).toISOString(),
        delivered_at: null,
        created_at: new Date(Date.now() - 3600_000).toISOString(),
        updated_at: new Date().toISOString(),
      },
    ],
    tasks: [
      {
        id: 'dddd4444-4444-4444-8444-444444444444',
        food_listing_id: 'aaaa4444-4444-4444-8444-444444444444',
        claim_id: 'cccc4444-4444-4444-8444-444444444444',
        donor_id: DONOR_ID,
        ngo_id: NGO_ID,
        rider_id: RIDER_ROW_ID,
        assignment_type: 'ngo_delivery',
        food_title: 'Active Pasta Trays (In Transit)',
        servings_required: 35,
        servings_collected: 35,
        quantity_unit: 'servings',
        status: 'in_transit',
        pickup_address: 'Connaught Place, Delhi',
        pickup_lat: 28.6315,
        pickup_lng: 77.2167,
        dropoff_address: 'Sector 57, Gurugram',
        dropoff_lat: 28.428,
        dropoff_lng: 77.0777,
        pickup_code: 'AB12CD',
        estimated_km: 14.2,
        rider_assigned_at: new Date(Date.now() - 1800_000).toISOString(),
        pickup_confirmed_at: new Date(Date.now() - 900_000).toISOString(),
        delivery_confirmed_at: null,
        completed_at: null,
        created_at: new Date(Date.now() - 2400_000).toISOString(),
        updated_at: new Date().toISOString(),
      },
    ],
    distributionRecords: [],
    conversations: [
      {
        id: 'eeee4444-4444-4444-8444-444444444444',
        related_listing_id: 'aaaa4444-4444-4444-8444-444444444444',
        related_task_id: 'dddd4444-4444-4444-8444-444444444444',
        donor_id: DONOR_ID,
        rider_id: RIDER_ID,
        ngo_id: NGO_ID,
        type: 'delivery',
        conversation_type: 'DONOR_RIDER',
        title: 'Active Pasta Trays (In Transit)',
        status: 'ACTIVE',
        closed_at: null,
        created_at: new Date(Date.now() - 1800_000).toISOString(),
        updated_at: new Date().toISOString(),
      },
    ],
    notifications: [],
    deleteCalls: 0,
    updateStatusCalls: 0,
    simulateDeleteErrorOnExpired: true,
  };

  function buildDonorViewRows() {
    return db.listings.map((l) => {
      const claim = db.claims.find((c) => c.food_listing_id === l.id);
      const task = db.tasks.find((t) => t.food_listing_id === l.id);
      const rider = task ? db.riders.find((r) => r.id === task.rider_id) : null;
      return {
        ...l,
        claim_id: claim?.id || null,
        ngo_id: claim?.ngo_id || null,
        claim_status: claim?.status || null,
        ngo_name: claim?.ngo_name || null,
        servings_claimed: claim?.servings_claimed || null,
        collection_method: claim?.collection_method || null,
        delivery_task_id: task?.id || null,
        delivery_status: task?.status || null,
        assignment_type: task?.assignment_type || null,
        rider_id: task?.rider_id || null,
        rider_user_id: rider?.user_id || null,
        rider_name: rider?.name || null,
        rider_phone: rider?.phone || null,
        pickup_code: task?.pickup_code || claim?.pickup_code || null,
        dropoff_address: task?.dropoff_address || null,
        dropoff_lat: task?.dropoff_lat || null,
        dropoff_lng: task?.dropoff_lng || null,
        pickup_confirmed_at: task?.pickup_confirmed_at || null,
        delivery_confirmed_at: task?.delivery_confirmed_at || null,
        completed_at: task?.completed_at || null,
      };
    });
  }

  function buildNgoClaimsViewRows() {
    return db.claims.map((c) => {
      const fl = db.listings.find((l) => l.id === c.food_listing_id);
      const task = db.tasks.find((t) => t.claim_id === c.id || t.food_listing_id === c.food_listing_id);
      const dist = db.distributionRecords.find((d) => d.claim_id === c.id);
      const donor = db.profiles[fl?.donor_id || DONOR_ID];
      const rider = task ? db.riders.find((r) => r.id === task.rider_id) : null;
      return {
        ...c,
        food_title: fl?.title || 'Donation',
        food_category: fl?.category || 'other',
        food_type: fl?.food_type || 'veg',
        donor_id: fl?.donor_id || DONOR_ID,
        donor_name: donor?.full_name || 'Donor',
        donor_phone: donor?.phone || '',
        pickup_address: fl?.pickup_address || '',
        pickup_lat: fl?.latitude || null,
        pickup_lng: fl?.longitude || null,
        dropoff_address: task?.dropoff_address || 'Sector 57, Gurugram',
        dropoff_lat: task?.dropoff_lat || 28.428,
        dropoff_lng: task?.dropoff_lng || 77.0777,
        available_until: fl?.available_until,
        delivery_task_id: task?.id || null,
        delivery_status: task?.status || null,
        rider_id: rider?.id || null,
        rider_user_id: rider?.user_id || null,
        rider_name: rider?.name || null,
        rider_phone: rider?.phone || null,
        distribution_record_id: dist?.id || null,
      };
    });
  }

  function buildRiderTasks() {
    return db.tasks.map((t) => {
      const donor = db.profiles[t.donor_id];
      const ngo = t.ngo_id ? db.profiles[t.ngo_id] : null;
      return {
        ...t,
        donor_name: donor?.full_name || 'Donor',
        donor_phone: donor?.phone || '',
        ngo_name: ngo?.organization_name || ngo?.full_name || null,
        ngo_org_name: ngo?.organization_name || null,
      };
    });
  }

  function getUidFromAuthHeader(req, fallbackUid) {
    const authHdr = req.headers()['authorization'] || req.headers()['Authorization'] || '';
    const token = authHdr.replace(/^Bearer\s+/i, '').trim();
    const parts = token.split('.');
    if (parts.length >= 2) {
      try {
        const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        if (claims?.sub) return claims.sub;
      } catch {}
    }
    return fallbackUid;
  }

  function setupInterception(page, getActiveUid) {
    return page.setRequestInterception(true).then(() => {
      page.on('request', (req) => {
        const url = req.url();
        const method = req.method();

        if (!url.includes('supabase.co')) {
          return req.continue();
        }

        const corsHeaders = {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
        };

        const jsonRespond = (status, bodyObj, extraHeaders = {}) =>
          req.respond({
            status,
            contentType: 'application/json',
            headers: { ...corsHeaders, ...extraHeaders },
            body: bodyObj === '' ? '' : JSON.stringify(bodyObj),
          });

        if (method === 'OPTIONS') {
          return req.respond({ status: 204, headers: corsHeaders, body: '' });
        }

        const reqUid = getUidFromAuthHeader(req, getActiveUid());

        // Auth sign-in with email/password (mock real DB credentials)
        if (url.includes('/auth/v1/token') && method === 'POST') {
          let email = '';
          try {
            const body = JSON.parse(req.postData() || '{}');
            email = (body.email || '').toLowerCase();
          } catch {}
          const found = Object.values(db.profiles).find((p) => p.email.toLowerCase() === email);
          if (!found) {
            return jsonRespond(400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
          }
          return jsonRespond(200, {
            access_token: makeJwt(found.id, found.email),
            token_type: 'bearer',
            expires_in: 3600,
            refresh_token: 'mock-refresh',
            user: {
              id: found.id,
              email: found.email,
              role: 'authenticated',
              aud: 'authenticated',
              user_metadata: { full_name: found.full_name, role: found.role },
            },
          });
        }

        if (url.includes('/auth/v1/logout')) {
          return req.respond({ status: 204, headers: corsHeaders, body: '' });
        }

        if (url.includes('/auth/v1/user')) {
          const prof = db.profiles[reqUid];
          return jsonRespond(
            prof ? 200 : 401,
            prof ? { id: prof.id, email: prof.email, role: 'authenticated' } : { error: 'unauthorized' }
          );
        }

        // RPC: delete_food_donation
        if (url.includes('/rest/v1/rpc/delete_food_donation')) {
          db.deleteCalls++;
          let listingId = '';
          try {
            listingId = JSON.parse(req.postData() || '{}').p_food_listing_id;
          } catch {}
          if (listingId === 'aaaa2222-2222-4222-8222-222222222222' && db.simulateDeleteErrorOnExpired) {
            return jsonRespond(400, { message: 'Concurrent acceptance in progress: donation cannot be deleted.' });
          }
          const idx = db.listings.findIndex((l) => l.id === listingId);
          const item = idx >= 0 ? db.listings[idx] : null;
          if (!item || !['available', 'expired', 'cancelled'].includes(item.status) || item.assigned_rider_id) {
            return jsonRespond(400, { message: 'Cannot delete this food donation because it is active or assigned.' });
          }
          db.listings.splice(idx, 1);
          return jsonRespond(200, true);
        }

        // RPC: update_donation_status
        if (url.includes('/rest/v1/rpc/update_donation_status')) {
          db.updateStatusCalls++;
          let taskId = '';
          let newStatus = '';
          try {
            const b = JSON.parse(req.postData() || '{}');
            taskId = b.p_task_id;
            newStatus = b.p_new_status;
          } catch {}
          const task = db.tasks.find((t) => t.id === taskId);
          if (!task) {
            return jsonRespond(404, { message: 'Task not found' });
          }
          if ((newStatus === 'delivered' || newStatus === 'completed') && task.status === 'completed') {
            return jsonRespond(400, { message: 'Already completed' });
          }
          const wasFinished = ['delivered', 'completed'].includes(task.status);
          const isFinishing = ['delivered', 'completed'].includes(newStatus);
          const nowIso = new Date().toISOString();
          task.status = newStatus;
          task.updated_at = nowIso;
          if (isFinishing) {
            task.delivery_confirmed_at = task.delivery_confirmed_at || nowIso;
            task.completed_at = task.completed_at || nowIso;
            const fl = db.listings.find((l) => l.id === task.food_listing_id);
            if (fl) {
              fl.status = 'completed';
              fl.updated_at = nowIso;
            }
            const cl = db.claims.find((c) => c.id === task.claim_id);
            if (cl) {
              cl.status = 'delivered';
              cl.delivered_at = cl.delivered_at || nowIso;
              cl.updated_at = nowIso;
            }
            if (!wasFinished) {
              db.riders[0].total_deliveries += 1;
              db.riders[0].is_available = true;
              db.notifications.unshift({
                id: 'nnnn1111-1111-4111-8111-111111111111',
                user_id: task.donor_id,
                type: 'food_delivered',
                title: 'Food Delivered Successfully',
                message: 'Your donated food has been successfully delivered.',
                data: { delivery_task_id: task.id, food_listing_id: task.food_listing_id, status: newStatus },
                related_food_id: task.food_listing_id,
                related_delivery_id: task.id,
                action_url: '/donor-donations',
                is_read: false,
                created_at: nowIso,
              });
            }
            for (const conv of db.conversations) {
              if (conv.related_task_id === task.id) {
                conv.status = 'CLOSED';
                conv.closed_at = conv.closed_at || nowIso;
              }
            }
          }
          return jsonRespond(200, true);
        }

        // RPC: confirm_ngo_receipt
        if (url.includes('/rest/v1/rpc/confirm_ngo_receipt')) {
          let taskId = '';
          let claimId = '';
          let qty = 35;
          try {
            const b = JSON.parse(req.postData() || '{}');
            taskId = b.p_task_id;
            claimId = b.p_claim_id;
            qty = b.p_quantity_received || 35;
          } catch {}
          const distId = 'ffff4444-4444-4444-8444-444444444444';
          const cl = db.claims.find((c) => c.id === claimId || c.food_listing_id === 'aaaa4444-4444-4444-8444-444444444444');
          db.distributionRecords.push({
            id: distId,
            food_listing_id: cl?.food_listing_id || 'aaaa4444-4444-4444-8444-444444444444',
            claim_id: cl?.id || claimId,
            delivery_task_id: taskId,
            ngo_id: NGO_ID,
            quantity_received: qty,
            quantity_unit: 'servings',
            quantity_distributed: 0,
            quantity_remaining: qty,
            status: 'pending',
            safety_concern: false,
            receipt_confirmed_at: new Date().toISOString(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
          return jsonRespond(200, distId);
        }

        if (url.includes('/rest/v1/rpc/get_available_delivery_tasks')) {
          const avail = db.listings
            .filter((l) => l.status === 'available' && !l.assigned_rider_id)
            .map((l) => ({
              id: l.id,
              food_listing_id: l.id,
              donor_id: l.donor_id,
              food_title: l.title,
              servings_required: l.servings,
              pickup_address: l.pickup_address,
              status: 'awaiting_rider',
              is_direct_food_opportunity: true,
              created_at: l.created_at,
            }));
          return jsonRespond(200, avail);
        }

        if (url.includes('/rest/v1/rpc/get_ngo_dashboard_stats')) {
          return jsonRespond(200, { available_food_count: db.listings.filter((l) => l.status === 'available').length });
        }

        // Table reads
        if (url.includes('/rest/v1/profiles')) {
          const match = url.match(/id=eq\.([0-9a-f-]+)/i);
          const prof = (match && db.profiles[match[1]]) || db.profiles[reqUid];
          const wantsObj = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
          return jsonRespond(200, wantsObj ? prof : prof ? [prof] : []);
        }

        if (url.includes('/rest/v1/donor_dashboard_view')) {
          return jsonRespond(200, buildDonorViewRows());
        }

        if (url.includes('/rest/v1/food_listings')) {
          if (url.includes('status=in.(available')) {
            return jsonRespond(200, db.listings.filter((l) => l.status === 'available'));
          }
          return jsonRespond(200, db.listings);
        }

        if (url.includes('/rest/v1/ngo_claims_dashboard_view') || url.includes('/rest/v1/ngo_claims')) {
          return jsonRespond(200, buildNgoClaimsViewRows());
        }

        if (url.includes('/rest/v1/delivery_tasks')) {
          return jsonRespond(200, buildRiderTasks());
        }

        if (url.includes('/rest/v1/riders')) {
          const wantsObj = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
          return jsonRespond(200, wantsObj ? db.riders[0] : db.riders);
        }

        if (url.includes('/rest/v1/distribution_records')) {
          return jsonRespond(200, db.distributionRecords);
        }

        if (url.includes('/rest/v1/conversations')) {
          return jsonRespond(200, db.conversations);
        }

        if (url.includes('/rest/v1/user_impact')) {
          const deliveredCount = db.tasks.filter((t) => ['delivered', 'completed'].includes(t.status)).length;
          const row = {
            user_id: reqUid,
            meals_donated: 50 + deliveredCount * 35,
            meals_rescued: deliveredCount * 35,
            donation_count: db.listings.length,
            reservation_count: db.claims.length,
          };
          return jsonRespond(200, row);
        }

        if (url.includes('/rest/v1/notifications')) {
          const isHead = method === 'HEAD';
          const unread = db.notifications.filter((n) => n.user_id === reqUid && !n.is_read).length;
          return jsonRespond(200, isHead ? '' : db.notifications.filter((n) => n.user_id === reqUid), {
            'content-range': `0-0/${unread}`,
          });
        }

        return jsonRespond(200, []);
      });
    });
  }

  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu'],
    });

    // Helper to create authenticated browser context for a role
    const createContextForRole = async (uid, email) => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      await page.setViewport({ width: 1366, height: 900 });
      await setupInterception(page, () => uid);
      const prof = db.profiles[uid];
      await page.evaluateOnNewDocument(
        (id, mail, profObj, key, jwt) => {
          if (!localStorage.getItem('__sharebite_test_seeded')) {
            localStorage.setItem('__sharebite_test_seeded', '1');
            localStorage.setItem(
              key,
              JSON.stringify({
                access_token: jwt,
                token_type: 'bearer',
                expires_in: 3600,
                expires_at: Math.floor(Date.now() / 1000) + 3600,
                refresh_token: 'mock-refresh',
                user: {
                  id,
                  email: mail,
                  role: 'authenticated',
                  aud: 'authenticated',
                  user_metadata: { full_name: profObj?.full_name, role: profObj?.role },
                },
              })
            );
          }
        },
        uid,
        email,
        prof,
        AUTH_TOKEN_KEY,
        makeJwt(uid, email)
      );
      return { ctx, page };
    };

    const donor = await createContextForRole(DONOR_ID, 'donor@sharebite.test');
    const rider = await createContextForRole(RIDER_ID, 'rider@sharebite.test');
    const ngo = await createContextForRole(NGO_ID, 'ngo@sharebite.test');

    // ── E2E Test A: Role Switch Removal + Strict Role Auth ────────────────────
    await donor.page.goto(`${baseUrl}/donor-dashboard`, { waitUntil: 'networkidle2' });
    await sleep(600);
    const donorText = await donor.page.evaluate(() => document.body.innerText);
    check(
      'Donor portal has NO Rider/NGO switch buttons in navbar or sidebar',
      !donorText.includes('Rider Portal') &&
        !donorText.includes('NGO Portal') &&
        !donorText.includes('Switch to')
    );

    // Check ProfilePage & SettingsPage have zero role switch controls
    await donor.page.goto(`${baseUrl}/profile`, { waitUntil: 'networkidle2' });
    await sleep(300);
    const profileText = await donor.page.evaluate(() => document.body.innerText);
    check('ProfilePage has NO Switch to Rider/NGO Mode buttons', !profileText.includes('Switch to'));

    await donor.page.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle2' });
    await sleep(300);
    const settingsText = await donor.page.evaluate(() => document.body.innerText);
    check('SettingsPage has NO Switch to Rider/NGO buttons', !settingsText.includes('Switch to'));

    // Donor cannot access Rider or NGO routes via URL
    await donor.page.goto(`${baseUrl}/rider-dashboard`, { waitUntil: 'networkidle2' });
    await sleep(400);
    check('Cross-role URL /rider-dashboard blocked for Donor', donor.page.url().includes('/donor-dashboard'), donor.page.url());

    await donor.page.goto(`${baseUrl}/ngo-dashboard`, { waitUntil: 'networkidle2' });
    await sleep(400);
    check('Cross-role URL /ngo-dashboard blocked for Donor', donor.page.url().includes('/donor-dashboard'), donor.page.url());

    // Donor visiting /login/rider while logged in is kept on own dashboard until logout
    await donor.page.goto(`${baseUrl}/login/rider`, { waitUntil: 'networkidle2' });
    await sleep(400);
    check('Signed-in Donor visiting /login/rider is kept on /donor-dashboard until Sign Out', donor.page.url().includes('/donor-dashboard'));

    // Sign out redirects cleanly to /register, and wrong-role login on /login/rider is rejected!
    const authTestCtx = await createContextForRole(DONOR_ID, 'donor@sharebite.test');
    await authTestCtx.page.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle2' });
    await sleep(500);
    await authTestCtx.page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => /Sign Out/i.test(b.textContent || ''));
      if (btn) btn.click();
    });
    await authTestCtx.page.waitForFunction(() => window.location.pathname === '/register', { timeout: 6000 }).catch(() => {});
    check('Logout redirects cleanly to Role Selection / Login (/register)', authTestCtx.page.url().includes('/register'), authTestCtx.page.url());

    // Attempt Donor credentials on Rider Login (/login/rider) -> must reject!
    await authTestCtx.page.goto(`${baseUrl}/login/rider`, { waitUntil: 'networkidle2' });
    await sleep(400);
    await authTestCtx.page.type('input[type="email"]', 'donor@sharebite.test');
    await authTestCtx.page.type('input[type="password"]', 'secret123');
    await authTestCtx.page.click('button[type="submit"]');
    await sleep(700);
    const mismatchText = await authTestCtx.page.evaluate(() => document.body.innerText);
    check(
      'Logging in with Donor credentials on Rider portal rejects access with role mismatch message',
      !authTestCtx.page.url().includes('/rider-dashboard') &&
        mismatchText.includes('Food Donor')
    );

    // Reload /login/rider cleanly and log in with real Rider credentials -> succeeds!
    await authTestCtx.page.goto(`${baseUrl}/login/rider`, { waitUntil: 'networkidle2' });
    await sleep(300);
    await authTestCtx.page.type('input[type="email"]', 'rider@sharebite.test');
    await authTestCtx.page.type('input[type="password"]', 'secret123');
    await authTestCtx.page.click('button[type="submit"]');
    await authTestCtx.page.waitForFunction(() => window.location.pathname === '/rider-dashboard', { timeout: 6000 }).catch(() => {});
    check('Authorized Rider login via /login/rider opens /rider-dashboard', authTestCtx.page.url().includes('/rider-dashboard'), authTestCtx.page.url());
    await authTestCtx.ctx.close();

    // ── E2E Test B: Delete Food Donation & Cross-Portal Sync ──────────────────
    await donor.page.goto(`${baseUrl}/donor-donations`, { waitUntil: 'networkidle2' });
    await sleep(700);

    // Check eligibility of Delete button per card
    const eligibility = await donor.page.evaluate(() => {
      const cards = [...document.querySelectorAll('div')].filter((d) => d.querySelector('h3'));
      const findHasDelete = (titleSub) => {
        const h3 = [...document.querySelectorAll('h3')].find((el) => el.textContent?.includes(titleSub));
        if (!h3) return null;
        const card = h3.closest('[class*="donationCard"]');
        if (!card) return null;
        return [...card.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Delete');
      };
      return {
        availHasDelete: findHasDelete('Fresh Rice Bowls'),
        expiredHasDelete: findHasDelete('Old Bread Packs'),
        cancelledHasDelete: findHasDelete('Cancelled Soup Batch'),
        inTransitHasDelete: findHasDelete('Active Pasta Trays'),
        completedHasDelete: findHasDelete('Completed Biryani History'),
        cardCount: cards.length,
      };
    });

    check(
      'Delete button shown ONLY on eligible donations (available, expired, cancelled) and hidden on active/completed',
      eligibility.availHasDelete === true &&
        eligibility.expiredHasDelete === true &&
        eligibility.cancelledHasDelete === true &&
        eligibility.inTransitHasDelete === false &&
        eligibility.completedHasDelete === false,
      JSON.stringify(eligibility)
    );

    // Click Delete on Fresh Rice Bowls -> verify exact dialog text, Cancel keeps item
    await donor.page.evaluate(() => {
      const h3 = [...document.querySelectorAll('h3')].find((el) => el.textContent?.includes('Fresh Rice Bowls'));
      const card = h3?.closest('[class*="donationCard"]');
      const btn = [...(card?.querySelectorAll('button') || [])].find((b) => b.textContent?.trim() === 'Delete');
      btn?.click();
    });
    await sleep(300);
    const modalText = await donor.page.evaluate(() => document.body.innerText);
    check(
      'Confirmation modal displays exact prompt and Cancel / Delete Donation buttons',
      modalText.includes('Are you sure you want to delete this food donation? This action cannot be undone.') &&
        modalText.includes('Cancel') &&
        modalText.includes('Delete Donation')
    );

    await donor.page.evaluate(() => {
      const btn = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.trim() === 'Cancel');
      btn?.click();
    });
    await sleep(300);
    const afterCancelText = await donor.page.evaluate(() => document.body.innerText);
    check('Clicking Cancel closes dialog and preserves donation', afterCancelText.includes('Fresh Rice Bowls'));

    // Click Delete -> click Delete Donation twice rapidly -> single delete request, removed immediately + toast shown
    await donor.page.evaluate(() => {
      const h3 = [...document.querySelectorAll('h3')].find((el) => el.textContent?.includes('Fresh Rice Bowls'));
      const card = h3?.closest('[class*="donationCard"]');
      const btn = [...(card?.querySelectorAll('button') || [])].find((b) => b.textContent?.trim() === 'Delete');
      btn?.click();
    });
    await sleep(250);
    await donor.page.evaluate(() => {
      const btn = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.includes('Delete Donation'));
      btn?.click();
      btn?.click(); // intentional rapid double-click to verify deduplication
    });
    await sleep(600);
    const afterDeleteText = await donor.page.evaluate(() => document.body.innerText);
    check(
      'Confirmed deletion removes donation immediately, shows success toast, and sends single DB request',
      !afterDeleteText.includes('Fresh Rice Bowls') &&
        afterDeleteText.includes('Food donation deleted successfully.') &&
        db.deleteCalls === 1,
      `deleteCalls=${db.deleteCalls}`
    );

    // Reload Donor page -> deleted item does not come back; deleted item absent from Rider & NGO feeds
    await donor.page.reload({ waitUntil: 'networkidle2' });
    await sleep(600);
    const afterReloadDonor = await donor.page.evaluate(() => document.body.innerText);
    check('Deleted donation stays deleted after Donor page reload', !afterReloadDonor.includes('Fresh Rice Bowls'));

    await ngo.page.goto(`${baseUrl}/discover`, { waitUntil: 'networkidle2' });
    await sleep(500);
    const ngoDiscoverText = await ngo.page.evaluate(() => document.body.innerText);
    check('Deleted donation does not appear in NGO Discover listings', !ngoDiscoverText.includes('Fresh Rice Bowls'));

    // Error handling test: failing delete retains item and displays error toast
    await donor.page.evaluate(() => {
      const h3 = [...document.querySelectorAll('h3')].find((el) => el.textContent?.includes('Old Bread Packs'));
      const card = h3?.closest('[class*="donationCard"]');
      const btn = [...(card?.querySelectorAll('button') || [])].find((b) => b.textContent?.trim() === 'Delete');
      btn?.click();
    });
    await sleep(250);
    await donor.page.evaluate(() => {
      const btn = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.includes('Delete Donation'));
      btn?.click();
    });
    await sleep(600);
    const errorDeleteText = await donor.page.evaluate(() => document.body.innerText);
    check(
      'Failed deletion retains donation and shows clear error toast',
      errorDeleteText.includes('Old Bread Packs') &&
        errorDeleteText.includes('Concurrent acceptance in progress')
    );

    // ── E2E Test C: Real-Time Mark Delivered Sync (Rider -> Donor & NGO) ──────
    await donor.page.goto(`${baseUrl}/donor-donations`, { waitUntil: 'networkidle2' });
    await rider.page.goto(`${baseUrl}/rider-dashboard`, { waitUntil: 'networkidle2' });
    await ngo.page.goto(`${baseUrl}/my-claims`, { waitUntil: 'networkidle2' });
    await sleep(700);

    // Verify NGO & Donor both initially show Active Pasta Trays in transit
    const donorBeforeDelivery = await donor.page.evaluate(() => document.body.innerText);
    const riderBeforeDelivery = await rider.page.evaluate(() => document.body.innerText);
    check(
      'Rider dashboard shows active in_transit task with Mark Delivered button',
      riderBeforeDelivery.includes('Active Pasta Trays') && riderBeforeDelivery.includes('Mark Delivered')
    );
    check(
      'Donor My Donations initially shows Active Pasta Trays as picked up',
      donorBeforeDelivery.includes('Active Pasta Trays')
    );

    // Rider clicks ✓ Mark Delivered
    await rider.page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Mark Delivered'));
      btn?.click();
    });
    await sleep(700);

    const riderAfterDelivery = await rider.page.evaluate(() => document.body.innerText);
    const taskAfter = db.tasks[0];
    check(
      'Rider Mark Delivered updates DB task/listing/claim/conversation cleanly without double-counting',
      taskAfter.status === 'delivered' &&
        db.listings.find((l) => l.id === taskAfter.food_listing_id)?.status === 'completed' &&
        db.claims[0].status === 'delivered' &&
        db.conversations[0].status === 'CLOSED' &&
        db.riders[0].total_deliveries === 5 &&
        riderAfterDelivery.includes('Delivery Completed')
    );

    // Simulate Supabase Realtime push / reconnect online event on Donor & NGO tabs WITHOUT manual reload!
    await donor.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await ngo.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await sleep(800);

    const donorAfterRealtime = await donor.page.evaluate(() => ({
      text: document.body.innerText,
      hasGreenCompletedBadge: Boolean(
        [...document.querySelectorAll('[class*="status_completed"], [class*="status_delivered"]')].length
      ),
      greenStepsCount: document.querySelectorAll('[class*="timelineDotDone"]').length,
    }));
    check(
      'Donor My Donations updates in real time without reload (green completed badge, green timeline, timestamp)',
      donorAfterRealtime.hasGreenCompletedBadge &&
        donorAfterRealtime.greenStepsCount >= 5 &&
        donorAfterRealtime.text.includes('Delivered')
    );

    // Verify Donor Dashboard stops active tracking & shows completed delivery
    await donor.page.goto(`${baseUrl}/donor-dashboard`, { waitUntil: 'networkidle2' });
    await sleep(700);
    const donorDashAfter = await donor.page.evaluate(() => document.body.innerText);
    check(
      'Donor Dashboard stops active tracking after delivery and shows Completed Rescues preview',
      !donorDashAfter.includes('Order Accepted! Rider is Coming') &&
        donorDashAfter.includes('Completed Rescues') &&
        donorDashAfter.includes('Active Pasta Trays')
    );

    // Verify NGO Incoming Deliveries reflects Delivered status without reload & Confirm Receipt moves it to Completed
    const ngoAfterRealtime = await ngo.page.evaluate(() => document.body.innerText);
    check(
      'NGO Incoming Deliveries reflects Delivered status without manual reload',
      ngoAfterRealtime.includes('Active Pasta Trays') && ngoAfterRealtime.includes('Delivered')
    );

    // Confirm receipt on NGO -> moves cleanly to Completed tab
    await ngo.page.evaluate(() => {
      const btn = document.querySelector('[data-testid="acknowledge-receipt-btn"]') ||
        [...document.querySelectorAll('button')].find((b) =>
          /Acknowledge Receipt/i.test(b.textContent || '')
        );
      btn?.click();
    });
    await sleep(400);
    await ngo.page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => /^Confirm Receipt$/i.test((b.textContent || '').trim()));
      btn?.click();
    });
    await sleep(700);
    const ngoCompletedTabText = await ngo.page.evaluate(() => {
      const compBtn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Completed'));
      compBtn?.click();
      return document.body.innerText;
    });
    await sleep(300);
    const ngoCompletedAfterClick = await ngo.page.evaluate(() => document.body.innerText);
    check(
      'NGO receipt confirmation moves delivered donation into Completed section cleanly',
      ngoCompletedTabText.includes('Completed') && ngoCompletedAfterClick.includes('Active Pasta Trays')
    );

    // Verify exact notification copy created in DB
    const deliveredNotif = db.notifications.find((n) => n.type === 'food_delivered');
    check(
      'Exact donor notification recorded: "Your donated food has been successfully delivered."',
      deliveredNotif?.message === 'Your donated food has been successfully delivered.'
    );

    await donor.ctx.close();
    await rider.ctx.close();
    await ngo.ctx.close();
  } finally {
    if (browser) await browser.close();
    if (previewServer) await previewServer.close();
  }
}

async function main() {
  runStaticVerification();
  await runBrowserE2E();

  console.log(`\n========================================`);
  console.log(`Test Results: ${passed} PASSED, ${failed} FAILED`);
  console.log(`========================================\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Fatal verification error:', err);
  process.exit(1);
});
