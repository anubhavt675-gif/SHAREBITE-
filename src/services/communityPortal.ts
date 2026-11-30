import { supabase } from '../lib/supabase';
import type {
  CommunityDashboardSummary,
  CommunityFoodRequest,
  CommunityImpactSummary,
  CommunityNotificationPreferences,
  CommunityPrivacyPreferences,
  CommunityVolunteerApplication,
  FoodDriveEvent,
  FoodDriveRegistration,
  FoodWasteReport,
  VerifiedNGODirectoryItem,
  VolunteerActivity,
  VolunteerCategory,
} from '../types';

function mapRequestRow(row: any, ngoNames?: Record<string, string>, requesterNames?: Record<string, string>): CommunityFoodRequest {
  return {
    id: row.id,
    requesterId: row.requester_id,
    requesterName: requesterNames?.[row.requester_id] || row.requester_name,
    assignedNgoId: row.assigned_ngo_id ?? null,
    assignedNgoName: row.assigned_ngo_id ? ngoNames?.[row.assigned_ngo_id] || row.assigned_ngo_name || 'Partner NGO' : null,
    assignedFoodListingId: row.assigned_food_listing_id ?? null,
    assignedDistributionRecordId: row.assigned_distribution_record_id ?? null,
    assignedDeliveryId: row.assigned_delivery_id ?? null,
    assignedDeliveryTaskId: row.assigned_delivery_task_id ?? null,
    peopleCount: Number(row.people_count || 1),
    dietaryPreference: row.dietary_preference || 'veg',
    urgencyLevel: row.urgency_level || 'medium',
    deliveryOrPickup: row.delivery_or_pickup || 'either',
    city: row.city || '',
    areaLocality: row.area_locality || '',
    privateAddress: row.private_address ?? null,
    contactPhone: row.contact_phone ?? null,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    neededBy: row.needed_by ?? null,
    notes: row.notes ?? null,
    ngoResponseNotes: row.ngo_response_notes ?? null,
    fulfillmentMethod: row.fulfillment_method ?? null,
    status: row.status || 'submitted',
    acceptedAt: row.accepted_at ?? null,
    foodArrangedAt: row.food_arranged_at ?? null,
    fulfilledAt: row.fulfilled_at ?? null,
    cancelledAt: row.cancelled_at ?? null,
    expiredAt: row.expired_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDriveRow(
  row: any,
  ngoMap?: Record<string, { name: string; verified: boolean }>,
  myRegs?: Record<string, FoodDriveRegistration>
): FoodDriveEvent {
  return {
    id: row.id,
    ngoId: row.ngo_id,
    ngoName: ngoMap?.[row.ngo_id]?.name || row.ngo_name || 'ShareBite Partner NGO',
    ngoVerified: ngoMap?.[row.ngo_id]?.verified ?? Boolean(row.ngo_verified),
    title: row.title || 'Community Food Drive',
    description: row.description || '',
    driveType: row.drive_type || 'food_distribution',
    city: row.city || '',
    areaLocality: row.area_locality || '',
    venueAddress: row.venue_address || '',
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    registrationDeadline: row.registration_deadline ?? null,
    maxCapacity: Number(row.max_capacity || 0),
    registeredCount: Number(row.registered_count || 0),
    mealsPlanned: Number(row.meals_planned || 0),
    minorSupervisionRequired: Boolean(row.minor_supervision_required),
    contactPhone: row.contact_phone ?? null,
    status: row.status || 'upcoming',
    myRegistration: myRegs?.[row.id] ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRegistrationRow(row: any, userNames?: Record<string, string>): FoodDriveRegistration {
  return {
    id: row.id,
    eventId: row.event_id,
    userId: row.user_id,
    userName: userNames?.[row.user_id],
    participantRole: row.participant_role || 'volunteer',
    attendeesCount: Number(row.attendees_count || 1),
    status: row.status || 'registered',
    reminderEnabled: row.reminder_enabled !== false,
    isMinorSupervisedConfirmed: Boolean(row.is_minor_supervised_confirmed),
    hoursContributed: Number(row.hours_contributed || 0),
    notes: row.notes ?? null,
    registeredAt: row.registered_at,
    attendedAt: row.attended_at ?? null,
    cancelledAt: row.cancelled_at ?? null,
    updatedAt: row.updated_at,
  };
}

function mapVolunteerAppRow(row: any, profileNames?: Record<string, string>): CommunityVolunteerApplication {
  return {
    id: row.id,
    userId: row.user_id,
    userName: profileNames?.[row.user_id],
    preferredNgoId: row.preferred_ngo_id ?? null,
    preferredNgoName: row.preferred_ngo_id ? profileNames?.[row.preferred_ngo_id] : null,
    assignedNgoId: row.assigned_ngo_id ?? null,
    assignedNgoName: row.assigned_ngo_id ? profileNames?.[row.assigned_ngo_id] : null,
    volunteerCategory: row.volunteer_category,
    city: row.city || '',
    availability: row.availability || 'weekends',
    skills: row.skills ?? null,
    motivation: row.motivation ?? null,
    isAdultOrSupervised: row.is_adult_or_supervised !== false,
    status: row.status || 'applied',
    reviewerNotes: row.reviewer_notes ?? null,
    reviewedAt: row.reviewed_at ?? null,
    assignedActivityTitle: row.assigned_activity_title ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapActivityRow(row: any, profileNames?: Record<string, string>): VolunteerActivity {
  return {
    id: row.id,
    userId: row.user_id,
    userName: profileNames?.[row.user_id],
    applicationId: row.application_id ?? null,
    ngoId: row.ngo_id,
    ngoName: profileNames?.[row.ngo_id] || 'Partner NGO',
    eventId: row.event_id ?? null,
    activityTitle: row.activity_title,
    activityCategory: row.activity_category || 'community_distribution',
    activityDate: row.activity_date,
    hoursVerified: Number(row.hours_verified || 0),
    mealsSupported: Number(row.meals_supported || 0),
    verificationStatus: row.verification_status || 'assigned',
    certificateCode: row.certificate_code ?? null,
    notes: row.notes ?? null,
    verifiedAt: row.verified_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapWasteReportRow(row: any, profileNames?: Record<string, string>): FoodWasteReport {
  return {
    id: row.id,
    reporterId: row.reporter_id,
    reporterName: profileNames?.[row.reporter_id],
    assignedNgoId: row.assigned_ngo_id ?? null,
    assignedNgoName: row.assigned_ngo_id ? profileNames?.[row.assigned_ngo_id] : null,
    title: row.title,
    sourceType: row.source_type || 'event_leftover',
    estimatedQuantity: Number(row.estimated_quantity || 0),
    quantityUnit: row.quantity_unit || 'servings',
    safetyCondition: row.safety_condition || 'fresh_edible',
    permissionConfirmed: Boolean(row.permission_confirmed),
    city: row.city || '',
    generalArea: row.general_area || '',
    privateLandmark: row.private_landmark ?? null,
    photoUrl: row.photo_url ?? null,
    description: row.description || '',
    status: row.status || 'submitted',
    resolutionNotes: row.resolution_notes ?? null,
    resolvedAt: row.resolved_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function fetchProfileDisplayMap(ids: Array<string | null | undefined>): Promise<Record<string, { name: string; verified: boolean }>> {
  const uniqueIds = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  if (uniqueIds.length === 0) return {};

  const { data } = await supabase
    .from('profiles')
    .select('id, full_name, organization_name, is_verified, verification_status')
    .in('id', uniqueIds);

  const map: Record<string, { name: string; verified: boolean }> = {};
  (data || []).forEach((p: any) => {
    map[p.id] = {
      name: p.organization_name || p.full_name || 'ShareBite Member',
      verified: Boolean(p.is_verified) || p.verification_status === 'verified',
    };
  });
  return map;
}

function formatRpcError(error: any, fallback: string): string {
  const msg = String(error?.message || '');
  if (
    error?.code === 'PGRST202' ||
    error?.code === '42P01' ||
    /schema cache|Could not find the function/i.test(msg)
  ) {
    return 'Database migration pending: Please run COMMUNITY_PORTAL_SUPABASE_SETUP.sql in your Supabase Dashboard -> SQL Editor to enable this feature.';
  }
  return msg || fallback;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export const CommunityPortalService = {
  async getDashboardSummary(userId: string): Promise<CommunityDashboardSummary> {
    const { data, error } = await supabase.rpc('get_community_dashboard_summary', { p_user_id: userId });
    if (error || !data) {
      let verifiedNgosCount = 0;
      try {
        const { count } = await supabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .in('role', ['ngo', 'acceptor', 'receiver'])
          .eq('is_verified', true);
        verifiedNgosCount = Number(count || 0);
      } catch {
        verifiedNgosCount = 0;
      }

      return {
        openRequests: 0,
        fulfilledRequests: 0,
        mealsReceived: 0,
        registeredDrives: 0,
        attendedDrives: 0,
        volunteerHours: 0,
        reportsSubmitted: 0,
        reportsResolved: 0,
        volunteerStatus: 'not_applied',
        verifiedNgosCount,
      };
    }

    return {
      openRequests: Number(data.open_requests || 0),
      fulfilledRequests: Number(data.fulfilled_requests || 0),
      mealsReceived: Number(data.meals_received || 0),
      registeredDrives: Number(data.registered_drives || 0),
      attendedDrives: Number(data.attended_drives || 0),
      volunteerHours: Number(data.volunteer_hours || 0),
      reportsSubmitted: Number(data.reports_submitted || 0),
      reportsResolved: Number(data.reports_resolved || 0),
      volunteerStatus: data.volunteer_status || 'not_applied',
      verifiedNgosCount: Number(data.verified_ngos_count || 0),
    };
  },

  async getVerifiedNgosDirectory(params?: {
    query?: string;
    city?: string;
    onlyVerified?: boolean;
    lat?: number;
    lng?: number;
    radiusKm?: number;
  }): Promise<VerifiedNGODirectoryItem[]> {
    const { data, error } = await supabase.rpc('get_verified_ngos_directory', {
      p_query: params?.query?.trim() || null,
      p_city: params?.city?.trim() || null,
      p_only_verified: Boolean(params?.onlyVerified),
      p_lat: params?.lat ?? null,
      p_lng: params?.lng ?? null,
      p_radius_km: params?.radiusKm ?? null,
    });

    if (error || !Array.isArray(data)) {
      const { data: profileRows, error: profileErr } = await supabase
        .from('profiles')
        .select(
          'id, organization_name, full_name, city, address, organization_description, bio, preferred_food_types, operating_hours, daily_capacity, service_radius_km, is_verified, verification_status, avatar_url, latitude, longitude'
        )
        .in('role', ['ngo', 'acceptor', 'receiver'])
        .limit(100);

      if (profileErr || !Array.isArray(profileRows)) {
        return [];
      }

      const cityFilter = params?.city?.trim().toLowerCase() || '';
      const queryFilter = params?.query?.trim().toLowerCase() || '';
      const hasCoords = typeof params?.lat === 'number' && typeof params?.lng === 'number';
      const maxRadiusKm = typeof params?.radiusKm === 'number' ? params.radiusKm : null;

      return profileRows
        .map((row: any): VerifiedNGODirectoryItem => {
          const isVerified = Boolean(row.is_verified) || row.verification_status === 'verified';
          const latVal = row.latitude != null ? Number(row.latitude) : null;
          const lngVal = row.longitude != null ? Number(row.longitude) : null;
          const distanceKm =
            hasCoords && latVal != null && lngVal != null
              ? haversineKm(params!.lat!, params!.lng!, latVal, lngVal)
              : null;

          return {
            id: row.id,
            organizationName: row.organization_name || row.full_name || 'Partner NGO',
            fullName: row.full_name || undefined,
            city: row.city || '',
            address: row.address || '',
            organizationDescription: row.organization_description || row.bio || '',
            preferredFoodTypes: Array.isArray(row.preferred_food_types) ? row.preferred_food_types : [],
            operatingHours: row.operating_hours || undefined,
            dailyCapacity: row.daily_capacity ?? undefined,
            serviceRadiusKm: row.service_radius_km ?? undefined,
            isVerified,
            verificationStatus: row.verification_status || (isVerified ? 'verified' : 'pending'),
            avatarUrl: row.avatar_url || undefined,
            latitude: latVal,
            longitude: lngVal,
            distanceKm,
            activeDrivesCount: 0,
          };
        })
        .filter((ngo) => {
          if (params?.onlyVerified && !ngo.isVerified) return false;
          if (cityFilter && !ngo.city.toLowerCase().includes(cityFilter)) return false;
          if (
            queryFilter &&
            !`${ngo.organizationName} ${ngo.city} ${ngo.address} ${ngo.organizationDescription}`
              .toLowerCase()
              .includes(queryFilter)
          ) {
            return false;
          }
          if (maxRadiusKm != null && ngo.distanceKm != null && ngo.distanceKm > maxRadiusKm) {
            return false;
          }
          return true;
        })
        .sort((a, b) => {
          if (a.isVerified !== b.isVerified) return a.isVerified ? -1 : 1;
          if (a.distanceKm != null && b.distanceKm != null) return a.distanceKm - b.distanceKm;
          return a.organizationName.localeCompare(b.organizationName);
        });
    }

    return data.map((row: any) => ({
      id: row.id,
      organizationName: row.organization_name || row.full_name || 'Partner NGO',
      fullName: row.full_name || undefined,
      city: row.city || '',
      address: row.address || '',
      organizationDescription: row.organization_description || '',
      preferredFoodTypes: Array.isArray(row.preferred_food_types) ? row.preferred_food_types : [],
      operatingHours: row.operating_hours || undefined,
      dailyCapacity: row.daily_capacity ?? undefined,
      serviceRadiusKm: row.service_radius_km ?? undefined,
      isVerified: Boolean(row.is_verified),
      verificationStatus: row.verification_status || 'pending',
      avatarUrl: row.avatar_url || undefined,
      latitude: row.latitude ?? null,
      longitude: row.longitude ?? null,
      distanceKm: row.distance_km != null ? Number(row.distance_km) : null,
      activeDrivesCount: Number(row.active_drives_count || 0),
    }));
  },

  async getMyFoodRequests(userId: string): Promise<CommunityFoodRequest[]> {
    const { data, error } = await supabase
      .from('community_food_requests')
      .select('*')
      .eq('requester_id', userId)
      .order('created_at', { ascending: false });

    if (error || !data) return [];
    const profileMap = await fetchProfileDisplayMap(data.map((r: any) => r.assigned_ngo_id));
    const ngoNames: Record<string, string> = {};
    Object.entries(profileMap).forEach(([k, v]) => { ngoNames[k] = v.name; });
    return data.map((r: any) => mapRequestRow(r, ngoNames));
  },

  async getNgoFoodSupportRequests(ngoId: string): Promise<CommunityFoodRequest[]> {
    const { data, error } = await supabase
      .from('community_food_requests')
      .select('*')
      .or(`assigned_ngo_id.eq.${ngoId},and(assigned_ngo_id.is.null,status.in.(submitted,under_review))`)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error || !data) return [];
    const profileMap = await fetchProfileDisplayMap(data.flatMap((r: any) => [r.assigned_ngo_id, r.requester_id]));
    const names: Record<string, string> = {};
    Object.entries(profileMap).forEach(([k, v]) => { names[k] = v.name; });
    return data.map((r: any) => mapRequestRow(r, names, names));
  },

  async createFoodRequest(input: {
    peopleCount: number;
    dietaryPreference: string;
    urgencyLevel: string;
    deliveryOrPickup: string;
    city: string;
    areaLocality: string;
    privateAddress?: string;
    contactPhone?: string;
    latitude?: number | null;
    longitude?: number | null;
    neededBy?: string | null;
    notes?: string;
    preferredNgoId?: string | null;
  }): Promise<CommunityFoodRequest> {
    const { data, error } = await supabase.rpc('create_community_food_request', {
      p_people_count: input.peopleCount,
      p_dietary_preference: input.dietaryPreference,
      p_urgency_level: input.urgencyLevel,
      p_delivery_or_pickup: input.deliveryOrPickup,
      p_city: input.city,
      p_area_locality: input.areaLocality,
      p_private_address: input.privateAddress || null,
      p_contact_phone: input.contactPhone || null,
      p_latitude: input.latitude ?? null,
      p_longitude: input.longitude ?? null,
      p_needed_by: input.neededBy || null,
      p_notes: input.notes || null,
      p_preferred_ngo_id: input.preferredNgoId || null,
    });

    if (error || !data) {
      throw new Error(formatRpcError(error, 'Unable to submit food support request.'));
    }
    return mapRequestRow(data);
  },

  async updateMyFoodRequest(
    requestId: string,
    action: 'edit' | 'cancel',
    updates?: { peopleCount?: number; urgencyLevel?: string; notes?: string; areaLocality?: string }
  ): Promise<CommunityFoodRequest> {
    const { data, error } = await supabase.rpc('update_community_food_request', {
      p_request_id: requestId,
      p_action: action,
      p_people_count: updates?.peopleCount ?? null,
      p_urgency_level: updates?.urgencyLevel ?? null,
      p_notes: updates?.notes ?? null,
      p_area_locality: updates?.areaLocality ?? null,
    });

    if (error || !data) {
      throw new Error(formatRpcError(error, `Unable to ${action} support request.`));
    }
    return mapRequestRow(data);
  },

  async ngoReviewSupportRequest(
    requestId: string,
    decision: 'mark_under_review' | 'accept' | 'decline' | 'arrange_food' | 'mark_fulfilled',
    options?: {
      notes?: string;
      fulfillmentMethod?: 'ngo_inventory' | 'donor_listing' | 'rider_delivery' | 'self_pickup';
      inventoryRecordId?: string;
      createRiderDelivery?: boolean;
    }
  ): Promise<CommunityFoodRequest> {
    const { data, error } = await supabase.rpc('ngo_review_support_request', {
      p_request_id: requestId,
      p_decision: decision,
      p_notes: options?.notes || null,
      p_fulfillment_method: options?.fulfillmentMethod || null,
      p_inventory_record_id: options?.inventoryRecordId || null,
      p_create_rider_delivery: Boolean(options?.createRiderDelivery),
    });

    if (error || !data) {
      throw new Error(formatRpcError(error, 'Failed to update support request status.'));
    }
    return mapRequestRow(data);
  },

  async getFoodDrives(userId: string): Promise<FoodDriveEvent[]> {
    const { data: events, error } = await supabase
      .from('food_drive_events')
      .select('*')
      .order('starts_at', { ascending: true });

    if (error || !events) return [];

    const [ngoMap, myRegsRes] = await Promise.all([
      fetchProfileDisplayMap(events.map((e: any) => e.ngo_id)),
      supabase
        .from('food_drive_registrations')
        .select('*')
        .eq('user_id', userId),
    ]);

    const myRegs: Record<string, FoodDriveRegistration> = {};
    (myRegsRes.data || []).forEach((reg: any) => {
      myRegs[reg.event_id] = mapRegistrationRow(reg);
    });

    return events.map((ev: any) => mapDriveRow(ev, ngoMap, myRegs));
  },

  async getNgoFoodDrivesWithRegistrations(ngoId: string): Promise<{
    drives: FoodDriveEvent[];
    registrations: FoodDriveRegistration[];
  }> {
    const { data: events, error } = await supabase
      .from('food_drive_events')
      .select('*')
      .eq('ngo_id', ngoId)
      .order('starts_at', { ascending: false });

    if (error || !events) return { drives: [], registrations: [] };

    const eventIds = events.map((e: any) => e.id);
    let registrations: FoodDriveRegistration[] = [];
    if (eventIds.length > 0) {
      const { data: regs } = await supabase
        .from('food_drive_registrations')
        .select('*')
        .in('event_id', eventIds)
        .order('registered_at', { ascending: false });
      const userMap = await fetchProfileDisplayMap((regs || []).map((r: any) => r.user_id));
      const userNames: Record<string, string> = {};
      Object.entries(userMap).forEach(([k, v]) => { userNames[k] = v.name; });
      registrations = (regs || []).map((r: any) => mapRegistrationRow(r, userNames));
    }

    return {
      drives: events.map((ev: any) => mapDriveRow(ev)),
      registrations,
    };
  },

  async createFoodDriveEvent(input: {
    title: string;
    description: string;
    driveType: string;
    city: string;
    areaLocality: string;
    venueAddress: string;
    startsAt: string;
    endsAt: string;
    registrationDeadline?: string;
    maxCapacity: number;
    mealsPlanned: number;
    minorSupervisionRequired?: boolean;
    contactPhone?: string;
  }): Promise<FoodDriveEvent> {
    const { data, error } = await supabase.rpc('create_food_drive_event', {
      p_title: input.title,
      p_description: input.description,
      p_drive_type: input.driveType,
      p_city: input.city,
      p_area_locality: input.areaLocality,
      p_venue_address: input.venueAddress,
      p_starts_at: input.startsAt,
      p_ends_at: input.endsAt,
      p_registration_deadline: input.registrationDeadline || null,
      p_max_capacity: input.maxCapacity,
      p_meals_planned: input.mealsPlanned,
      p_minor_supervision_required: Boolean(input.minorSupervisionRequired),
      p_contact_phone: input.contactPhone || null,
    });

    if (error || !data) {
      throw new Error(formatRpcError(error, 'Unable to publish food drive event.'));
    }
    return mapDriveRow(data);
  },

  async registerForFoodDrive(
    eventId: string,
    input: {
      participantRole: 'volunteer' | 'beneficiary_family' | 'supporter';
      attendeesCount: number;
      minorSupervisedConfirmed: boolean;
      notes?: string;
    }
  ): Promise<FoodDriveRegistration> {
    const { data, error } = await supabase.rpc('register_for_food_drive', {
      p_event_id: eventId,
      p_participant_role: input.participantRole,
      p_attendees_count: input.attendeesCount,
      p_minor_supervised_confirmed: input.minorSupervisedConfirmed,
      p_notes: input.notes || null,
    });

    if (error || !data) {
      throw new Error(formatRpcError(error, 'Could not register for this food drive.'));
    }
    return mapRegistrationRow(data);
  },

  async cancelFoodDriveRegistration(eventId: string): Promise<FoodDriveRegistration> {
    const { data, error } = await supabase.rpc('cancel_food_drive_registration', {
      p_event_id: eventId,
    });

    if (error || !data) {
      throw new Error(formatRpcError(error, 'Could not cancel registration.'));
    }
    return mapRegistrationRow(data);
  },

  async toggleDriveReminder(registrationId: string, enabled: boolean): Promise<void> {
    const { error } = await supabase
      .from('food_drive_registrations')
      .update({ reminder_enabled: enabled })
      .eq('id', registrationId);
    if (error) throw new Error(formatRpcError(error, 'Unable to update reminder preference.'));
  },

  async ngoMarkDriveAttendance(registrationId: string, status: 'attended' | 'no_show' | 'registered', hours = 2): Promise<void> {
    const { error } = await supabase.rpc('ngo_mark_food_drive_attendance', {
      p_registration_id: registrationId,
      p_status: status,
      p_hours: hours,
    });
    if (error) throw new Error(formatRpcError(error, 'Unable to update attendance.'));
  },

  async getMyVolunteerState(userId: string): Promise<{
    applications: CommunityVolunteerApplication[];
    activities: VolunteerActivity[];
  }> {
    const [appsRes, actsRes] = await Promise.all([
      supabase
        .from('community_volunteer_applications')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      supabase
        .from('volunteer_activities')
        .select('*')
        .eq('user_id', userId)
        .order('activity_date', { ascending: false }),
    ]);

    const appsRaw = appsRes.data || [];
    const actsRaw = actsRes.data || [];
    const profileMap = await fetchProfileDisplayMap([
      ...appsRaw.flatMap((a: any) => [a.preferred_ngo_id, a.assigned_ngo_id, a.user_id]),
      ...actsRaw.flatMap((a: any) => [a.ngo_id, a.user_id]),
    ]);
    const names: Record<string, string> = {};
    Object.entries(profileMap).forEach(([k, v]) => { names[k] = v.name; });

    return {
      applications: appsRaw.map((a: any) => mapVolunteerAppRow(a, names)),
      activities: actsRaw.map((a: any) => mapActivityRow(a, names)),
    };
  },

  async getNgoVolunteerQueue(ngoId: string): Promise<{
    applications: CommunityVolunteerApplication[];
    activities: VolunteerActivity[];
  }> {
    const [appsRes, actsRes] = await Promise.all([
      supabase
        .from('community_volunteer_applications')
        .select('*')
        .or(`assigned_ngo_id.eq.${ngoId},preferred_ngo_id.eq.${ngoId},preferred_ngo_id.is.null`)
        .order('created_at', { ascending: false })
        .limit(80),
      supabase
        .from('volunteer_activities')
        .select('*')
        .eq('ngo_id', ngoId)
        .order('created_at', { ascending: false })
        .limit(80),
    ]);

    const appsRaw = appsRes.data || [];
    const actsRaw = actsRes.data || [];
    const profileMap = await fetchProfileDisplayMap([
      ...appsRaw.flatMap((a: any) => [a.user_id, a.preferred_ngo_id, a.assigned_ngo_id]),
      ...actsRaw.flatMap((a: any) => [a.user_id, a.ngo_id]),
    ]);
    const names: Record<string, string> = {};
    Object.entries(profileMap).forEach(([k, v]) => { names[k] = v.name; });

    return {
      applications: appsRaw.map((a: any) => mapVolunteerAppRow(a, names)),
      activities: actsRaw.map((a: any) => mapActivityRow(a, names)),
    };
  },

  async submitVolunteerApplication(input: {
    volunteerCategory: VolunteerCategory;
    city: string;
    availability: string;
    skills?: string;
    motivation?: string;
    preferredNgoId?: string | null;
    isAdultOrSupervised: boolean;
  }): Promise<CommunityVolunteerApplication> {
    const { data, error } = await supabase.rpc('submit_volunteer_application', {
      p_volunteer_category: input.volunteerCategory,
      p_city: input.city,
      p_availability: input.availability,
      p_skills: input.skills || null,
      p_motivation: input.motivation || null,
      p_preferred_ngo_id: input.preferredNgoId || null,
      p_is_adult_or_supervised: input.isAdultOrSupervised,
    });

    if (error || !data) {
      throw new Error(formatRpcError(error, 'Unable to submit volunteer application.'));
    }
    return mapVolunteerAppRow(data);
  },

  async ngoReviewVolunteerApplication(
    applicationId: string,
    decision: 'under_review' | 'approve' | 'assign_activity' | 'complete' | 'reject',
    options?: { activityTitle?: string; notes?: string }
  ): Promise<CommunityVolunteerApplication> {
    const { data, error } = await supabase.rpc('ngo_review_volunteer_application', {
      p_application_id: applicationId,
      p_decision: decision,
      p_activity_title: options?.activityTitle || null,
      p_notes: options?.notes || null,
    });

    if (error || !data) {
      throw new Error(formatRpcError(error, 'Unable to update volunteer application.'));
    }
    return mapVolunteerAppRow(data);
  },

  async ngoVerifyVolunteerHours(
    activityId: string,
    hours: number,
    mealsSupported = 0,
    notes?: string
  ): Promise<VolunteerActivity> {
    const { data, error } = await supabase.rpc('ngo_verify_volunteer_hours', {
      p_activity_id: activityId,
      p_hours: hours,
      p_meals_supported: mealsSupported,
      p_notes: notes || null,
    });

    if (error || !data) {
      throw new Error(formatRpcError(error, 'Unable to verify volunteer hours.'));
    }
    return mapActivityRow(data);
  },

  async uploadWasteReportPhoto(userId: string, file: File): Promise<string> {
    const ext = file.name.split('.').pop() || 'jpg';
    const objectPath = `${userId}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage
      .from('waste-report-images')
      .upload(objectPath, file, { upsert: true, contentType: file.type || 'image/jpeg' });

    if (error) {
      throw new Error(error.message || 'Image upload failed.');
    }
    return `storage://waste-report-images/${objectPath}`;
  },

  async resolveWasteReportPhotoUrl(photoRef?: string | null): Promise<string | null> {
    if (!photoRef) return null;
    if (!photoRef.startsWith('storage://waste-report-images/')) return photoRef;
    const path = photoRef.replace('storage://waste-report-images/', '');
    const { data } = await supabase.storage
      .from('waste-report-images')
      .createSignedUrl(path, 3600);
    return data?.signedUrl || null;
  },

  async getMyWasteReports(userId: string): Promise<FoodWasteReport[]> {
    const { data, error } = await supabase
      .from('food_waste_reports')
      .select('*')
      .eq('reporter_id', userId)
      .order('created_at', { ascending: false });

    if (error || !data) return [];
    const profileMap = await fetchProfileDisplayMap(data.map((r: any) => r.assigned_ngo_id));
    const names: Record<string, string> = {};
    Object.entries(profileMap).forEach(([k, v]) => { names[k] = v.name; });
    return data.map((r: any) => mapWasteReportRow(r, names));
  },

  async getNgoWasteReports(ngoId: string): Promise<FoodWasteReport[]> {
    const { data, error } = await supabase
      .from('food_waste_reports')
      .select('*')
      .or(`assigned_ngo_id.eq.${ngoId},and(assigned_ngo_id.is.null,status.in.(submitted,under_review))`)
      .order('created_at', { ascending: false })
      .limit(80);

    if (error || !data) return [];
    const profileMap = await fetchProfileDisplayMap(data.flatMap((r: any) => [r.reporter_id, r.assigned_ngo_id]));
    const names: Record<string, string> = {};
    Object.entries(profileMap).forEach(([k, v]) => { names[k] = v.name; });
    return data.map((r: any) => mapWasteReportRow(r, names));
  },

  async submitWasteReport(input: {
    title: string;
    sourceType: FoodWasteReport['sourceType'];
    estimatedQuantity: number;
    quantityUnit: string;
    safetyCondition: FoodWasteReport['safetyCondition'];
    permissionConfirmed: boolean;
    city: string;
    generalArea: string;
    privateLandmark?: string;
    photoUrl?: string | null;
    description: string;
    preferredNgoId?: string | null;
  }): Promise<FoodWasteReport> {
    const { data, error } = await supabase.rpc('submit_food_waste_report', {
      p_title: input.title,
      p_source_type: input.sourceType,
      p_estimated_quantity: input.estimatedQuantity,
      p_quantity_unit: input.quantityUnit,
      p_safety_condition: input.safetyCondition,
      p_permission_confirmed: input.permissionConfirmed,
      p_city: input.city,
      p_general_area: input.generalArea,
      p_private_landmark: input.privateLandmark || null,
      p_photo_url: input.photoUrl || null,
      p_description: input.description,
      p_preferred_ngo_id: input.preferredNgoId || null,
    });

    if (error || !data) {
      throw new Error(formatRpcError(error, 'Unable to submit food waste report.'));
    }
    return mapWasteReportRow(data);
  },

  async ngoReviewWasteReport(
    reportId: string,
    status: 'under_review' | 'resolved' | 'closed' | 'dismissed',
    notes?: string
  ): Promise<FoodWasteReport> {
    const { data, error } = await supabase.rpc('ngo_review_waste_report', {
      p_report_id: reportId,
      p_status: status,
      p_notes: notes || null,
    });

    if (error || !data) {
      throw new Error(formatRpcError(error, 'Unable to update report status.'));
    }
    return mapWasteReportRow(data);
  },

  async getImpactSummary(userId: string): Promise<CommunityImpactSummary> {
    const { data, error } = await supabase.rpc('get_community_impact_summary', {
      p_user_id: userId,
    });

    if (error || !data) {
      const summary = await this.getDashboardSummary(userId);
      return { summary, monthly: [], certificates: [] };
    }

    const rawSum = data.summary || {};
    return {
      summary: {
        openRequests: Number(rawSum.open_requests || 0),
        fulfilledRequests: Number(rawSum.fulfilled_requests || 0),
        mealsReceived: Number(rawSum.meals_received || 0),
        registeredDrives: Number(rawSum.registered_drives || 0),
        attendedDrives: Number(rawSum.attended_drives || 0),
        volunteerHours: Number(rawSum.volunteer_hours || 0),
        reportsSubmitted: Number(rawSum.reports_submitted || 0),
        reportsResolved: Number(rawSum.reports_resolved || 0),
        volunteerStatus: rawSum.volunteer_status || 'not_applied',
        verifiedNgosCount: Number(rawSum.verified_ngos_count || 0),
      },
      monthly: Array.isArray(data.monthly) ? data.monthly : [],
      certificates: Array.isArray(data.certificates) ? data.certificates : [],
    };
  },

  async openSupportConversation(ngoId: string, supportRequestId?: string): Promise<string> {
    const { data, error } = await supabase.rpc('get_or_create_community_ngo_conversation', {
      p_ngo_id: ngoId,
      p_support_request_id: supportRequestId || null,
    });
    if (error || !data) {
      throw new Error(formatRpcError(error, 'Unable to start conversation with NGO.'));
    }
    return data as string;
  },

  async blockOrReportChatUser(
    targetUserId: string,
    conversationId: string | null,
    actionType: 'block' | 'report' | 'block_and_report',
    reason: string
  ): Promise<void> {
    const { error } = await supabase.rpc('block_or_report_chat_user', {
      p_target_user_id: targetUserId,
      p_conversation_id: conversationId,
      p_action_type: actionType,
      p_reason: reason,
    });
    if (error) throw new Error(formatRpcError(error, 'Could not submit safety report.'));
  },

  async updateAccountPreferences(
    userId: string,
    prefs: {
      notificationPreferences?: CommunityNotificationPreferences;
      privacyPreferences?: CommunityPrivacyPreferences;
    }
  ): Promise<void> {
    const payload: Record<string, any> = { updated_at: new Date().toISOString() };
    if (prefs.notificationPreferences) {
      payload.notification_preferences = prefs.notificationPreferences;
    }
    if (prefs.privacyPreferences) {
      payload.privacy_preferences = prefs.privacyPreferences;
    }

    const { error } = await supabase.from('profiles').update(payload).eq('id', userId);
    if (error) throw new Error(error.message || 'Failed to save preferences.');
  },

  subscribeToCommunityUpdates(userId: string, onChange: () => void) {
    const channel = supabase
      .channel(`community-portal-${userId}-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'community_food_requests', filter: `requester_id=eq.${userId}` }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'food_drive_events' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'food_drive_registrations', filter: `user_id=eq.${userId}` }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'community_volunteer_applications', filter: `user_id=eq.${userId}` }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'volunteer_activities', filter: `user_id=eq.${userId}` }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'food_waste_reports', filter: `reporter_id=eq.${userId}` }, onChange)
      .subscribe();

    return {
      unsubscribe: () => {
        void supabase.removeChannel(channel);
      },
    };
  },

  subscribeToNgoCommunityUpdates(ngoId: string, onChange: () => void) {
    const channel = supabase
      .channel(`ngo-community-hub-${ngoId}-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'community_food_requests' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'food_drive_events', filter: `ngo_id=eq.${ngoId}` }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'food_drive_registrations' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'community_volunteer_applications' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'volunteer_activities', filter: `ngo_id=eq.${ngoId}` }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'food_waste_reports' }, onChange)
      .subscribe();

    return {
      unsubscribe: () => {
        void supabase.removeChannel(channel);
      },
    };
  },
};
