// ShareBite — Extended Real-Time NGO Portal API Service
// Connects Inventory (FEFO), Food Safety Inspections, Handover QR/OTP,
// Distribution Ledger, Multi-Donor Food Requests, Volunteer Assignments,
// Transparent Matching, and Private Verification Workflows to Supabase.

import { supabase } from '../lib/supabase';
import { ESTIMATED_KG_PER_SERVING, type NGOFoodRequest } from './ngoOperations';
import type {
  DeliveryVerification,
  FoodDistributionEvent,
  FoodListing,
  FoodRequestContribution,
  FoodSafetyInspection,
  InventoryBatch,
  NGOExtendedDashboardMetrics,
  NGOInventoryStatus,
  NGOSuitabilityMatch,
  NGOVerificationRecord,
  SafetyDecision,
  User,
} from '../types';

const isUUID = (val?: string | null): val is string =>
  typeof val === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

let lastExpiryCheckAt = 0;

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function deriveEffectiveInventoryStatus(row: any): NGOInventoryStatus {
  const raw = String(row.inventory_status || '').toLowerCase();
  const qtyRemaining = Number(row.quantity_remaining ?? 0);
  const qtyDistributed = Number(row.quantity_distributed ?? 0);
  const discarded = Number(row.discarded_quantity ?? 0);
  const expiryAt = row.expiry_at ? new Date(row.expiry_at).getTime() : null;
  const now = Date.now();

  if (row.safety_concern || row.status === 'rejected' || row.inspection_status === 'rejected') {
    return 'rejected';
  }
  if (raw === 'quarantined' || row.inspection_status === 'quarantined') return 'quarantined';
  if (raw === 'discarded' || row.status === 'discarded' || (discarded > 0 && qtyRemaining <= 0 && qtyDistributed <= 0)) {
    return 'discarded';
  }
  if (qtyRemaining <= 0) {
    return qtyDistributed > 0 ? 'fully_distributed' : 'discarded';
  }
  if (expiryAt && expiryAt <= now) return 'expired';
  if (expiryAt && expiryAt <= now + 6 * 3600 * 1000) return 'expiring_soon';
  if (qtyDistributed > 0) return 'partially_distributed';
  return 'available';
}

function mapInventoryBatch(row: any): InventoryBatch {
  const effectiveStatus = deriveEffectiveInventoryStatus(row);
  return {
    id: row.id,
    batchCode: row.batch_code || `SB-${String(row.id || '').slice(0, 6).toUpperCase()}`,
    foodListingId: row.food_listing_id || undefined,
    claimId: row.claim_id || undefined,
    deliveryTaskId: row.delivery_task_id || undefined,
    ngoId: row.ngo_id,
    foodName: row.food_name || 'Rescued Food Batch',
    foodCategory: row.food_category || 'other',
    quantityReceived: Number(row.quantity_received ?? 0),
    quantityDistributed: Number(row.quantity_distributed ?? 0),
    quantityRemaining: Number(row.quantity_remaining ?? 0),
    quantityRejected: Number(row.quantity_rejected ?? 0),
    discardedQuantity: Number(row.discarded_quantity ?? 0),
    quantityUnit: row.quantity_unit || 'servings',
    expiryAt: row.expiry_at || undefined,
    storageLocation: row.storage_location || undefined,
    inspectionStatus: (row.inspection_status as SafetyDecision) || 'approved',
    inventoryStatus: effectiveStatus,
    safetyConcern: !!row.safety_concern,
    safetyNotes: row.safety_notes || undefined,
    conditionNotes: row.condition_notes || undefined,
    lastSafetyInspectionId: row.last_safety_inspection_id || undefined,
    receiptConfirmedAt: row.receipt_confirmed_at || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

export class NGOPortalApi {
  /**
   * Compute full real-time NGO metrics (Phases 1, 8, 9, 13) strictly from Postgres rows.
   */
  static async getExtendedDashboardMetrics(ngoId: string): Promise<NGOExtendedDashboardMetrics> {
    if (!isUUID(ngoId)) {
      return {
        pendingRequestsCount: 0,
        completedCollectionsCount: 0,
        mealsReceived: 0,
        mealsDistributed: 0,
        availableInventoryUnits: 0,
        expiringSoonCount: 0,
        expiredUnits: 0,
        rejectedUnits: 0,
        activeVolunteersCount: 0,
        monthlyPeopleFed: 0,
        monthlyFoodSavedKg: 0,
        monthlyMealsDistributed: 0,
      };
    }

    const nowMs = Date.now();
    if (nowMs - lastExpiryCheckAt > 60_000) {
      lastExpiryCheckAt = nowMs;
      void supabase.rpc('check_expiring_inventory_alerts', { p_ngo_id: ngoId }).then(
        () => undefined,
        () => undefined
      );
    }

    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const monthStartMs = monthStart.getTime();

    const [reqRes, claimsRes, distRecRes, distEventsRes, volRes] = await Promise.all([
      supabase
        .from('food_requests')
        .select('id, status')
        .eq('ngo_id', ngoId)
        .in('status', ['OPEN', 'PARTIALLY_FULFILLED']),
      supabase
        .from('ngo_claims')
        .select('id, status, servings_claimed, delivered_at, completed_at, created_at')
        .eq('ngo_id', ngoId),
      supabase
        .from('distribution_records')
        .select(
          'id, quantity_received, quantity_distributed, quantity_remaining, quantity_rejected, discarded_quantity, expiry_at, inventory_status, inspection_status, safety_concern, status, created_at'
        )
        .eq('ngo_id', ngoId),
      supabase
        .from('food_distributions')
        .select('id, quantity_distributed, people_served, distributed_at')
        .eq('ngo_id', ngoId),
      supabase
        .from('ngo_volunteers')
        .select('id, is_active, is_available')
        .eq('ngo_id', ngoId),
    ]);

    const requests = reqRes.data || [];
    const claims = claimsRes.data || [];
    const batches = distRecRes.data || [];
    const events = distEventsRes.data || [];
    const volunteers = volRes.data || [];

    const completedStatuses = new Set(['delivered', 'distributed', 'completed']);
    const completedCollectionsCount = claims.filter((c: any) =>
      completedStatuses.has(String(c.status || '').toLowerCase())
    ).length;

    let mealsReceived = 0;
    let mealsDistributed = 0;
    let availableInventoryUnits = 0;
    let expiringSoonCount = 0;
    let expiredUnits = 0;
    let rejectedUnits = 0;
    let monthlyReceivedQty = 0;

    for (const row of batches) {
      const qtyRec = Number(row.quantity_received ?? 0);
      const qtyDist = Number(row.quantity_distributed ?? 0);
      const qtyRem = Number(row.quantity_remaining ?? 0);
      const qtyRej = Number(row.quantity_rejected ?? 0);
      const eff = deriveEffectiveInventoryStatus(row);

      mealsReceived += qtyRec;
      mealsDistributed += qtyDist;
      rejectedUnits += qtyRej;

      if (eff === 'expired') {
        expiredUnits += qtyRem;
      } else if (eff === 'expiring_soon') {
        expiringSoonCount += 1;
        availableInventoryUnits += qtyRem;
      } else if (eff === 'available' || eff === 'partially_distributed') {
        availableInventoryUnits += qtyRem;
      }

      const createdAtMs = row.created_at ? new Date(row.created_at).getTime() : 0;
      if (createdAtMs >= monthStartMs) {
        monthlyReceivedQty += Math.max(0, qtyRec - qtyRej);
      }
    }

    let monthlyPeopleFed = 0;
    let monthlyMealsDistributed = 0;
    if (events.length > 0) {
      for (const ev of events) {
        const dt = ev.distributed_at ? new Date(ev.distributed_at).getTime() : 0;
        if (dt >= monthStartMs) {
          monthlyPeopleFed += Number(ev.people_served ?? 0);
          monthlyMealsDistributed += Number(ev.quantity_distributed ?? 0);
        }
      }
    } else {
      // Fallback to distribution_records when event ledger is empty (legacy pre-upgrade batches)
      for (const row of batches) {
        const createdAtMs = row.created_at ? new Date(row.created_at).getTime() : 0;
        if (createdAtMs >= monthStartMs) {
          monthlyMealsDistributed += Number(row.quantity_distributed ?? 0);
        }
      }
      monthlyPeopleFed = monthlyMealsDistributed;
    }

    const activeVolunteersCount = volunteers.filter((v: any) => v.is_active !== false).length;

    return {
      pendingRequestsCount: requests.length,
      completedCollectionsCount,
      mealsReceived: Math.round(mealsReceived),
      mealsDistributed: Math.round(mealsDistributed),
      availableInventoryUnits: Math.round(availableInventoryUnits),
      expiringSoonCount,
      expiredUnits: Math.round(expiredUnits),
      rejectedUnits: Math.round(rejectedUnits),
      activeVolunteersCount,
      monthlyPeopleFed: Math.round(monthlyPeopleFed),
      monthlyFoodSavedKg: Number((monthlyReceivedQty * ESTIMATED_KG_PER_SERVING).toFixed(1)),
      monthlyMealsDistributed: Math.round(monthlyMealsDistributed),
    };
  }

  /**
   * Phase 14 — Rule-Based & Explainable Donor-to-NGO Suitability Matching
   */
  static scoreFoodListingMatch(
    listing: FoodListing,
    ngoProfile: User | null | undefined,
    openRequests: NGOFoodRequest[],
    fallbackCoords?: { lat?: number | null; lng?: number | null }
  ): NGOSuitabilityMatch {
    let score = 15;
    const reasons: string[] = [];

    const ngoLat = ngoProfile?.location?.latitude ?? fallbackCoords?.lat ?? null;
    const ngoLng = ngoProfile?.location?.longitude ?? fallbackCoords?.lng ?? null;
    const fLat = listing.latitude ?? null;
    const fLng = listing.longitude ?? null;

    if (ngoLat != null && ngoLng != null && fLat != null && fLng != null) {
      const km = haversineKm(ngoLat, ngoLng, fLat, fLng);
      if (km <= 3) {
        score += 35;
        reasons.push(`Very close (${km.toFixed(1)} km)`);
      } else if (km <= 8) {
        score += 26;
        reasons.push(`Nearby (${km.toFixed(1)} km)`);
      } else if (km <= 15) {
        score += 15;
        reasons.push(`${km.toFixed(1)} km distance`);
      } else {
        score += 5;
      }
    } else if (
      ngoProfile?.location?.city &&
      listing.city &&
      ngoProfile.location.city.toLowerCase() === listing.city.toLowerCase()
    ) {
      score += 22;
      reasons.push(`Same city (${listing.city})`);
    }

    // Expiry urgency
    const hoursLeft = (new Date(listing.availableUntil).getTime() - Date.now()) / 3600_000;
    if (listing.isUrgent || (hoursLeft > 0 && hoursLeft <= 4)) {
      score += 20;
      reasons.push(hoursLeft <= 4 ? `Expires in ${Math.max(0.5, hoursLeft).toFixed(1)}h` : 'Marked Urgent');
    } else if (hoursLeft > 0 && hoursLeft <= 12) {
      score += 12;
      reasons.push('Same-day pickup');
    }

    // Open food requests alignment
    const matchedReq = openRequests.find((r) => {
      const catHit =
        r.foodType.toLowerCase().includes(listing.category.toLowerCase()) ||
        listing.title.toLowerCase().includes(r.foodType.toLowerCase()) ||
        r.foodType.toLowerCase().includes('cooked') ||
        r.foodType.toLowerCase().includes('any');
      const dietHit =
        r.dietaryPreference === 'both' ||
        (r.dietaryPreference === 'veg' && (listing.foodType === 'veg' || listing.foodType === 'vegan')) ||
        r.dietaryPreference === listing.foodType;
      return catHit && dietHit;
    });
    if (matchedReq) {
      score += 20;
      reasons.push(`Matches open request "${matchedReq.title}"`);
    }

    // Capacity / dietary fit
    const cap = ngoProfile?.dailyCapacity ?? 100;
    const servings = listing.availableServings ?? listing.servings ?? 0;
    if (servings <= cap && servings > 0) {
      score += 10;
      reasons.push('Fits storage capacity');
    }

    const bounded = Math.min(100, Math.max(20, score));
    const label: NGOSuitabilityMatch['label'] =
      bounded >= 75 ? 'Best Match' : bounded >= 50 ? 'Good Fit' : 'Standard';

    return { score: bounded, label, reasons };
  }

  // ── Phase 10: Multi-Donor Food Request Contributions & Guarded Updates ───

  static async contributeToFoodRequest(
    foodRequestId: string,
    foodListingId: string,
    quantityContributed: number,
    notes?: string
  ): Promise<{
    contributionId: string;
    fulfilledQuantity: number;
    requiredQuantity: number;
    status: string;
  }> {
    if (!isUUID(foodRequestId) || !isUUID(foodListingId)) {
      throw new Error('Invalid food request or donation ID');
    }
    const { data, error } = await supabase.rpc('contribute_to_food_request', {
      p_food_request_id: foodRequestId,
      p_food_listing_id: foodListingId,
      p_quantity_contributed: quantityContributed,
      p_notes: notes || null,
    });
    if (error) throw new Error(error.message || 'Failed to record donation contribution');
    return {
      contributionId: data?.contribution_id,
      fulfilledQuantity: Number(data?.fulfilled_quantity ?? 0),
      requiredQuantity: Number(data?.required_quantity ?? 0),
      status: String(data?.status || 'PARTIALLY_FULFILLED'),
    };
  }

  static async getRequestContributions(foodRequestId: string): Promise<FoodRequestContribution[]> {
    if (!isUUID(foodRequestId)) return [];
    const { data, error } = await supabase
      .from('food_request_contributions')
      .select(
        '*, donor:profiles!food_request_contributions_donor_id_fkey(full_name, organization_name), listing:food_listings!food_request_contributions_food_listing_id_fkey(title)'
      )
      .eq('food_request_id', foodRequestId)
      .order('created_at', { ascending: false });
    if (error || !data) return [];
    return data.map((row: any) => ({
      id: row.id,
      foodRequestId: row.food_request_id,
      donorId: row.donor_id,
      donorName: row.donor?.organization_name || row.donor?.full_name || 'Food Donor',
      foodListingId: row.food_listing_id || undefined,
      foodTitle: row.listing?.title || undefined,
      quantityContributed: Number(row.quantity_contributed ?? 0),
      quantityUnit: row.quantity_unit || 'servings',
      status: row.status,
      notes: row.notes || undefined,
      createdAt: row.created_at,
    }));
  }

  static async updateFoodRequestSafe(
    requestId: string,
    patch: Partial<{
      title: string;
      foodType: string;
      dietaryPreference: string;
      peopleCount: number;
      requiredQuantity: number;
      quantityUnit: string;
      neededBy: string;
      urgency: string;
      collectionPreference: string;
      address: string;
      city: string;
      storageRequirements: string;
      instructions: string;
      status: 'OPEN' | 'PARTIALLY_FULFILLED' | 'FULFILLED' | 'EXPIRED' | 'CANCELLED';
    }>
  ): Promise<boolean> {
    if (!isUUID(requestId)) throw new Error('Invalid food request ID');
    const { error } = await supabase.rpc('update_ngo_food_request', {
      p_request_id: requestId,
      p_title: patch.title ?? null,
      p_food_type: patch.foodType ?? null,
      p_dietary_preference: patch.dietaryPreference ?? null,
      p_people_count: patch.peopleCount ?? null,
      p_required_quantity: patch.requiredQuantity ?? null,
      p_quantity_unit: patch.quantityUnit ?? null,
      p_needed_by: patch.neededBy ? new Date(patch.neededBy).toISOString() : null,
      p_urgency: patch.urgency ?? null,
      p_collection_preference: patch.collectionPreference ?? null,
      p_address: patch.address ?? null,
      p_city: patch.city ?? null,
      p_storage_requirements: patch.storageRequirements ?? null,
      p_instructions: patch.instructions ?? null,
      p_status: patch.status ?? null,
    });
    if (error) throw new Error(error.message || 'Failed to update food request');
    return true;
  }

  // ── Phase 12 & 4: Volunteer Self-Pickup Assignment & Stage Progression ──

  static async assignVolunteerToClaim(
    claimId: string,
    volunteerId: string,
    notes?: string
  ): Promise<boolean> {
    if (!isUUID(claimId) || !isUUID(volunteerId)) {
      throw new Error('Invalid claim or volunteer ID');
    }
    const { data, error } = await supabase.rpc('ngo_assign_volunteer', {
      p_claim_id: claimId,
      p_volunteer_id: volunteerId,
      p_notes: notes || null,
    });
    if (error) throw new Error(error.message || 'Failed to assign volunteer');
    return !!data;
  }

  static async advanceSelfPickupStage(
    claimId: string,
    stage: 'pickup_scheduled' | 'food_collected' | 'received' | 'quality_verified' | 'completed',
    notes?: string
  ) {
    if (!isUUID(claimId)) throw new Error('Invalid claim ID');
    const { data, error } = await supabase.rpc('ngo_advance_self_pickup', {
      p_claim_id: claimId,
      p_stage: stage,
      p_notes: notes || null,
    });
    if (error) throw new Error(error.message || 'Failed to advance self-pickup stage');
    return data;
  }

  static async getVolunteerAssignments(ngoId: string): Promise<any[]> {
    if (!isUUID(ngoId)) return [];
    const { data, error } = await supabase
      .from('volunteer_assignments')
      .select('*, volunteer:ngo_volunteers(full_name, phone)')
      .eq('ngo_id', ngoId)
      .order('assigned_at', { ascending: false })
      .limit(50);
    if (error || !data) return [];
    return data;
  }

  // ── Phase 6: Single-Use Handover QR & OTP Verification ───────────────────

  static async generateHandoverVerification(
    taskId?: string | null,
    claimId?: string | null
  ): Promise<DeliveryVerification> {
    const { data, error } = await supabase.rpc('generate_handover_verification', {
      p_task_id: isUUID(taskId) ? taskId : null,
      p_claim_id: isUUID(claimId) ? claimId : null,
    });
    if (error || !data) {
      throw new Error(error?.message || 'Failed to generate handover verification token');
    }
    return {
      id: data.id,
      deliveryTaskId: isUUID(taskId) ? taskId : undefined,
      claimId: isUUID(claimId) ? claimId : undefined,
      ngoId: '',
      otpCode: data.otp_code,
      qrToken: data.qr_token,
      verificationMethod: 'otp',
      expiresAt: data.expires_at,
      attemptsCount: Number(data.attempts_count ?? 0),
      maxAttempts: Number(data.max_attempts ?? 5),
      isUsed: !!data.is_used,
    };
  }

  static async verifyHandoverToken(params: {
    claimId?: string | null;
    taskId?: string | null;
    codeOrQr: string;
    method?: 'otp' | 'qr_scan' | 'manual_token';
  }): Promise<{ verified: boolean; verifiedAt: string; safetyNote: string }> {
    const { data, error } = await supabase.rpc('verify_handover_token', {
      p_claim_id: isUUID(params.claimId) ? params.claimId : null,
      p_task_id: isUUID(params.taskId) ? params.taskId : null,
      p_code_or_qr: params.codeOrQr,
      p_method: params.method || 'otp',
    });
    if (error) throw new Error(error.message || 'Handover token verification failed');
    return {
      verified: !!data?.verified,
      verifiedAt: data?.verified_at || new Date().toISOString(),
      safetyNote: data?.safety_note || '',
    };
  }

  // ── Phase 7: Food Safety Inspection Checklist ─────────────────────────────

  static async submitFoodSafetyInspection(params: {
    claimId?: string | null;
    taskId?: string | null;
    packagingCondition: 'intact' | 'minor_wear' | 'damaged';
    preparationTimeVerified: boolean;
    expiryVerified: boolean;
    storageTransportOk: boolean;
    allergensChecked: boolean;
    visibleContamination: boolean;
    verifiedQuantity: number;
    rejectedQuantity?: number;
    decision: SafetyDecision;
    rejectionReason?: string;
    inspectionNotes?: string;
    storageLocation?: string;
  }) {
    const { data, error } = await supabase.rpc('submit_food_safety_inspection', {
      p_claim_id: isUUID(params.claimId) ? params.claimId : null,
      p_task_id: isUUID(params.taskId) ? params.taskId : null,
      p_packaging_condition: params.packagingCondition,
      p_preparation_time_verified: params.preparationTimeVerified,
      p_expiry_verified: params.expiryVerified,
      p_storage_transport_ok: params.storageTransportOk,
      p_allergens_checked: params.allergensChecked,
      p_visible_contamination: params.visibleContamination,
      p_verified_quantity: params.verifiedQuantity,
      p_rejected_quantity: params.rejectedQuantity ?? 0,
      p_decision: params.decision,
      p_rejection_reason: params.rejectionReason || null,
      p_inspection_notes: params.inspectionNotes || null,
      p_storage_location: params.storageLocation || null,
    });
    if (error) throw new Error(error.message || 'Failed to save food safety inspection');
    return data as {
      inspection_id: string;
      distribution_record_id: string;
      approved_quantity: number;
      rejected_quantity: number;
      inventory_status: string;
      decision: SafetyDecision;
    };
  }

  static async getSafetyInspections(ngoId: string): Promise<FoodSafetyInspection[]> {
    if (!isUUID(ngoId)) return [];
    const { data, error } = await supabase
      .from('food_safety_inspections')
      .select('*')
      .eq('ngo_id', ngoId)
      .order('inspected_at', { ascending: false })
      .limit(100);
    if (error || !data) return [];
    return data.map((row: any) => ({
      id: row.id,
      foodListingId: row.food_listing_id || undefined,
      claimId: row.claim_id || undefined,
      deliveryTaskId: row.delivery_task_id || undefined,
      distributionRecordId: row.distribution_record_id || undefined,
      ngoId: row.ngo_id,
      inspectedBy: row.inspected_by,
      packagingCondition: row.packaging_condition,
      preparationTimeVerified: !!row.preparation_time_verified,
      expiryVerified: !!row.expiry_verified,
      storageTransportOk: !!row.storage_transport_ok,
      allergensChecked: !!row.allergens_checked,
      visibleContamination: !!row.visible_contamination,
      verifiedQuantity: Number(row.verified_quantity ?? 0),
      rejectedQuantity: Number(row.rejected_quantity ?? 0),
      decision: row.decision,
      rejectionReason: row.rejection_reason || undefined,
      inspectionNotes: row.inspection_notes || undefined,
      inspectedAt: row.inspected_at,
      createdAt: row.created_at,
    }));
  }

  // ── Phase 8 & 9: FEFO Inventory & Distribution Ledger ─────────────────────

  static async getInventoryBatches(ngoId: string): Promise<InventoryBatch[]> {
    if (!isUUID(ngoId)) return [];
    const { data, error } = await supabase
      .from('distribution_records')
      .select('*')
      .eq('ngo_id', ngoId)
      .order('expiry_at', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false });
    if (error || !data) return [];
    return data.map(mapInventoryBatch);
  }

  static async manageInventoryBatch(
    distributionRecordId: string,
    action: 'discard' | 'quarantine' | 'update_storage' | 'mark_expired',
    storageLocation?: string,
    notes?: string
  ) {
    if (!isUUID(distributionRecordId)) throw new Error('Invalid inventory batch ID');
    const { data, error } = await supabase.rpc('manage_inventory_batch', {
      p_distribution_record_id: distributionRecordId,
      p_action: action,
      p_storage_location: storageLocation || null,
      p_notes: notes || null,
    });
    if (error) throw new Error(error.message || 'Failed to update inventory batch');
    return data;
  }

  static async recordBatchDistribution(params: {
    distributionRecordId: string;
    quantityToDistribute: number;
    peopleServed: number;
    distributionMethod: string;
    distributionLocation?: string;
    volunteerId?: string | null;
    notes?: string;
  }) {
    if (!isUUID(params.distributionRecordId)) throw new Error('Invalid batch ID');
    const { data, error } = await supabase.rpc('record_batch_distribution', {
      p_distribution_record_id: params.distributionRecordId,
      p_quantity_to_distribute: params.quantityToDistribute,
      p_people_served: params.peopleServed,
      p_distribution_method: params.distributionMethod || 'shelter_meal',
      p_distribution_location: params.distributionLocation || null,
      p_volunteer_id: isUUID(params.volunteerId) ? params.volunteerId : null,
      p_notes: params.notes || null,
    });
    if (error) throw new Error(error.message || 'Failed to record food distribution');
    return data as {
      distribution_event_id: string;
      quantity_distributed: number;
      quantity_remaining: number;
      inventory_status: string;
    };
  }

  static async getDistributionEvents(ngoId: string): Promise<FoodDistributionEvent[]> {
    if (!isUUID(ngoId)) return [];
    const { data, error } = await supabase
      .from('food_distributions')
      .select(
        '*, batch:distribution_records(food_name, batch_code, quantity_unit), volunteer:ngo_volunteers(full_name)'
      )
      .eq('ngo_id', ngoId)
      .order('distributed_at', { ascending: false })
      .limit(150);
    if (error || !data) return [];
    return data.map((row: any) => ({
      id: row.id,
      distributionRecordId: row.distribution_record_id,
      ngoId: row.ngo_id,
      recordedBy: row.recorded_by || undefined,
      volunteerId: row.volunteer_id || undefined,
      volunteerName: row.volunteer?.full_name || undefined,
      foodName: row.batch?.food_name || 'Food Batch',
      batchCode: row.batch?.batch_code || undefined,
      quantityDistributed: Number(row.quantity_distributed ?? 0),
      quantityUnit: row.quantity_unit || row.batch?.quantity_unit || 'servings',
      peopleServed: Number(row.people_served ?? 0),
      distributionMethod: row.distribution_method || 'shelter_meal',
      distributionLocation: row.distribution_location || undefined,
      notes: row.notes || undefined,
      distributedAt: row.distributed_at,
    }));
  }

  // ── Phase 13: NGO Verification & Private Document Storage ─────────────────

  static async uploadVerificationDocument(ngoId: string, file: File): Promise<string> {
    if (!isUUID(ngoId)) throw new Error('Invalid user session');
    if (file.size > 8 * 1024 * 1024) {
      throw new Error('Document exceeds maximum size of 8 MB');
    }
    const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${ngoId}/${Date.now()}-${cleanName}`;
    const { error } = await supabase.storage
      .from('ngo-verification-docs')
      .upload(storagePath, file, { upsert: false });
    if (error) throw new Error(error.message || 'Document upload failed');
    return storagePath;
  }

  static async submitNgoVerification(params: {
    organizationName: string;
    registrationNumber: string;
    registrationType: string;
    contactPerson: string;
    contactPhone?: string;
    address: string;
    city?: string;
    state?: string;
    pincode?: string;
    documentPaths: string[];
  }): Promise<string> {
    const { data, error } = await supabase.rpc('submit_ngo_verification', {
      p_organization_name: params.organizationName,
      p_registration_number: params.registrationNumber,
      p_registration_type: params.registrationType,
      p_contact_person: params.contactPerson,
      p_contact_phone: params.contactPhone || null,
      p_address: params.address,
      p_city: params.city || null,
      p_state: params.state || null,
      p_pincode: params.pincode || null,
      p_document_paths: params.documentPaths || [],
    });
    if (error || !data) throw new Error(error?.message || 'Failed to submit verification');
    return String(data);
  }

  static async getMyVerificationStatus(ngoId: string): Promise<NGOVerificationRecord | null> {
    if (!isUUID(ngoId)) return null;
    const { data, error } = await supabase
      .from('ngo_verifications')
      .select('*')
      .eq('ngo_id', ngoId)
      .order('submitted_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    return mapVerificationRow(data);
  }

  static async getVerificationDocSignedUrl(storagePath: string): Promise<string | null> {
    if (!storagePath) return null;
    const { data, error } = await supabase.storage
      .from('ngo-verification-docs')
      .createSignedUrl(storagePath, 600);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }

  static async adminGetNgoVerifications(): Promise<NGOVerificationRecord[]> {
    const { data, error } = await supabase
      .from('ngo_verifications')
      .select('*')
      .order('submitted_at', { ascending: false });
    if (error || !data) return [];
    return data.map(mapVerificationRow);
  }

  static async adminReviewNgoVerification(
    verificationId: string,
    decision: 'under_review' | 'verified' | 'rejected',
    notes?: string,
    rejectionReason?: string
  ): Promise<boolean> {
    if (!isUUID(verificationId)) throw new Error('Invalid verification ID');
    const { data, error } = await supabase.rpc('admin_review_ngo_verification', {
      p_verification_id: verificationId,
      p_decision: decision,
      p_notes: notes || null,
      p_rejection_reason: rejectionReason || null,
    });
    if (error) throw new Error(error.message || 'Verification review failed');
    return !!data;
  }

  // ── Phase 16: Real-time Subscriptions for Extended NGO Tables ─────────────

  static subscribeToExtendedNgoTables(ngoId: string, onUpdate: () => void) {
    if (!isUUID(ngoId)) return { unsubscribe: () => {} };

    let timer: any = null;
    const trigger = () => {
      clearTimeout(timer);
      timer = setTimeout(onUpdate, 250);
    };

    const channel = supabase
      .channel(`ngo-portal-ext:${ngoId}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'food_request_contributions' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'food_distributions', filter: `ngo_id=eq.${ngoId}` }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'food_safety_inspections', filter: `ngo_id=eq.${ngoId}` }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ngo_volunteers', filter: `ngo_id=eq.${ngoId}` }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'volunteer_assignments', filter: `ngo_id=eq.${ngoId}` }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ngo_verifications', filter: `ngo_id=eq.${ngoId}` }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_verifications', filter: `ngo_id=eq.${ngoId}` }, trigger)
      .subscribe();

    return {
      unsubscribe: () => {
        clearTimeout(timer);
        supabase.removeChannel(channel);
      },
    };
  }
}

function mapVerificationRow(row: any): NGOVerificationRecord {
  return {
    id: row.id,
    ngoId: row.ngo_id,
    organizationName: row.organization_name,
    registrationNumber: row.registration_number,
    registrationType: row.registration_type || 'NGO Darpan / Society',
    contactPerson: row.contact_person,
    contactPhone: row.contact_phone || undefined,
    address: row.address,
    city: row.city || undefined,
    state: row.state || undefined,
    pincode: row.pincode || undefined,
    documentPaths: Array.isArray(row.document_paths) ? row.document_paths : [],
    status: row.status,
    reviewerId: row.reviewer_id || undefined,
    reviewerNotes: row.reviewer_notes || undefined,
    rejectionReason: row.rejection_reason || undefined,
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at || undefined,
  };
}
