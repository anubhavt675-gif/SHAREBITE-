// ShareBite — TypeScript Type Definitions (web)
// Shared with mobile app; matches Supabase schema

export type UserRole =
  | 'donor'
  | 'ngo'
  | 'receiver'
  | 'volunteer'
  | 'partner'
  | 'admin'
  | 'rider'
  | 'community'
  | 'acceptor'
  | 'household';

export type CanonicalRole = 'donor' | 'ngo' | 'rider' | 'community' | 'admin';

export type AuthStatus =
  | 'initializing'
  | 'loading_profile'
  | 'authenticated'
  | 'unauthenticated'
  | 'profile_missing'
  | 'invalid_role'
  | 'error';

export type FoodStatus =
  | 'available'
  | 'reserved'
  | 'partially_reserved'
  | 'picked_up'
  | 'completed'
  | 'expired'
  | 'cancelled';

export type ReservationStatus =
  | 'pending'
  | 'confirmed'
  | 'ready_for_pickup'
  | 'picked_up'
  | 'completed'
  | 'cancelled'
  | 'expired';

export type NotificationType =
  | 'reservation_created'
  | 'reservation_confirmed'
  | 'pickup_ready'
  | 'pickup_completed'
  | 'donation_created'
  | 'donation_completed'
  | 'listing_expiring'
  | 'partner_verified'
  | 'donation_claimed'
  | 'food_nearby'
  | 'pickup_nearby'
  | 'donation_already_claimed'
  | 'donation_cancelled'
  | 'donation_reassigned'
  | 'pickup_started'
  | 'rider_assigned'
  | 'delivery_update'
  | 'food_collected'
  | 'food_delivered'
  | 'delivery_completed'
  | 'ngo_receipt_confirmed'
  | 'new_donation'
  | 'food_request_contribution'
  | 'inventory_expiring'
  | 'volunteer_assigned'
  | 'ngo_verification_submitted'
  | 'quality_verified'
  | 'verification_update'
  | 'system';

export type FoodCategory =
  | 'rice'
  | 'roti'
  | 'sabzi'
  | 'dal'
  | 'biryani'
  | 'snacks'
  | 'sweets'
  | 'fruits'
  | 'bakery'
  | 'beverages'
  | 'other';

export type FoodType = 'veg' | 'non_veg' | 'vegan' | 'other';

export interface Location {
  latitude: number;
  longitude: number;
  address: string;
  city: string;
  pincode?: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  avatar?: string;
  bio?: string;
  organizationName?: string;
  registrationNumber?: string;
  dateOfBirth?: string;
  location?: Location;
  isVerified: boolean;
  verificationStatus?: string;
  isAvailable?: boolean;
  serviceRadiusKm?: number;
  operatingHours?: string;
  dailyCapacity?: number;
  totalDonations: number;
  totalRescues: number;
  createdAt: string;
  updatedAt: string;
}

export interface LocationCaptureResult {
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  timestamp: string;
  status: 'granted' | 'denied' | 'unavailable';
  errorMessage?: string;
}

export interface FoodListing {
  id: string;
  donorId: string;
  donor?: User;
  title: string;
  description?: string;
  category: string;
  foodType: FoodType;
  servings: number;
  availableServings: number;
  imageUrl?: string;
  pickupAddress?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  locationAccuracyM?: number;
  locationCapturedAt?: string;
  notificationRadiusKm?: number;
  availableFrom: string;
  availableUntil: string;
  status: FoodStatus;
  isUrgent: boolean;
  allergens?: string[];
  storageType?: string;
  createdAt: string;
  updatedAt: string;
  distanceKm?: number;
}

export interface Reservation {
  id: string;
  foodListingId: string;
  foodListing?: FoodListing;
  userId: string;
  user?: User;
  servings: number;
  status: ReservationStatus;
  pickupTime?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Partner {
  id: string;
  profileId?: string;
  organizationName: string;
  organizationType: string;
  description?: string;
  address?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  logoUrl?: string;
  isVerified: boolean;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, any>;
  actionUrl?: string;
  relatedFoodId?: string;
  relatedDeliveryId?: string;
  isRead: boolean;
  createdAt: string;
}

export interface DonationStatusHistoryItem {
  id: string;
  foodListingId: string;
  deliveryTaskId?: string;
  claimId?: string;
  previousStatus?: string;
  newStatus: string;
  changedBy?: string;
  actorRole?: string;
  notes?: string;
  createdAt: string;
}

export interface NearbyRider {
  riderId: string;
  userId: string;
  name: string;
  vehicleType: string;
  rating: number;
  isOnline: boolean;
  isAvailable: boolean;
  lastLocationAt?: string;
  distanceKm: number;
}

export interface ImpactStats {
  mealsSaved: number;
  foodRedistributedKg: number;
  peopleReached: number;
  wastePreventedKg: number;
  co2SavedKg: number;
  donationsCount: number;
  claimsCount: number;
}

export interface CommunityImpact extends ImpactStats {
  activeNGOs: number;
  activeDonors: number;
  citiesCovered: number;
  thisMonthMeals: number;
}

export interface CreateFoodListingForm {
  title: string;
  description: string;
  category: string;
  foodType: FoodType;
  servings: number;
  quantityUnit?: string;
  quantityValue?: number;
  preparationDate?: string;
  packagingType?: string;
  packagingNotes?: string;
  specialInstructions?: string;
  directHandover?: boolean;
  contactPhone?: string;
  safetyDeclarationSigned?: boolean;
  imageFile?: File;
  pickupAddress: string;
  city: string;
  pickupDate?: string;
  pickupTime?: string;
  latitude?: number;
  longitude?: number;
  locationAccuracyM?: number;
  locationCapturedAt?: string;
  notificationRadiusKm?: number;
  availableFrom: string;
  availableUntil: string;
  isUrgent: boolean;
  allergens?: string[];
  storageType?: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface ApiResponse<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

export type ConversationStatus = 'ACTIVE' | 'CLOSED';

export interface Conversation {
  id: string;
  type: 'direct' | 'donation' | 'delivery';
  relatedListingId?: string;
  relatedTaskId?: string;
  donorId?: string;
  riderId?: string;
  status: ConversationStatus;
  closedAt?: string;
  deliveryStatus?: string;
  pickupAddress?: string;
  donationServings?: number;
  donationImageUrl?: string;
  partnerIsOnline?: boolean;
  title?: string;
  lastMessageAt?: string;
  createdAt: string;
  updatedAt: string;
  participants?: ConversationParticipant[];
  lastMessage?: ChatMessage;
  unreadCount?: number;
}

export interface ConversationParticipant {
  id: string;
  conversationId: string;
  userId: string;
  user?: User;
  role?: string;
  lastReadAt?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  sender?: User;
  content: string;
  messageType: 'text' | 'image' | 'location' | 'system';
  metadata?: Record<string, any>;
  isRead: boolean;
  readAt?: string;
  createdAt: string;
}

export interface RiderLocationUpdate {
  id: string;
  riderId: string;
  deliveryTaskId?: string;
  latitude: number;
  longitude: number;
  heading?: number;
  speed?: number;
  accuracyM?: number;
  recordedAt: string;
}

export interface NearbyNGO {
  id: string;
  fullName: string;
  organizationName?: string;
  phone?: string;
  address?: string;
  city?: string;
  latitude: number;
  longitude: number;
  avatarUrl?: string;
  isVerified: boolean;
  isAvailable?: boolean;
  serviceRadiusKm?: number;
  operatingHours?: string;
  dailyCapacity?: number;
  distanceKm: number;
}

// ─── India NGO Discovery System ──────────────────────────────────────────────

export type NGOVerificationStatus = 'source_listed' | 'contact_available' | 'sharebite_verified' | 'unverified';

export type NGOListingType = 'sharebite_registered' | 'external_listing';

export type NGODataSource = 'sharebite' | 'google_places' | 'openstreetmap' | 'public_outreach';

export type NGOCategory =
  | 'food_distribution'
  | 'child_welfare'
  | 'education'
  | 'women_empowerment'
  | 'elderly_care'
  | 'disability_support'
  | 'animal_welfare'
  | 'healthcare'
  | 'disaster_relief'
  | 'homeless_support'
  | 'environment'
  | 'general_charity'
  | 'other';

export interface IndiaNGO {
  id: string;
  name: string;
  slug?: string;
  description?: string;
  categories: NGOCategory[];
  address?: string;
  city?: string;
  district?: string;
  state?: string;
  pincode?: string;
  latitude?: number;
  longitude?: number;
  phone?: string;
  email?: string;
  website?: string;
  registrationNumber?: string;
  registrationType?: string;
  govRegistrationVerified?: boolean;
  sourceName: string;
  sourceUrl?: string;
  dataSource?: NGODataSource;
  listingType?: NGOListingType;
  verificationStatus: NGOVerificationStatus;
  acceptsFoodDonations?: boolean;
  acceptsVolunteers?: boolean;
  operatingHours?: string;
  imageUrl?: string;
  placeId?: string;
  googleMapsUri?: string;
  businessStatus?: string;
  sharebiteProfileId?: string;
  lastVerifiedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  distanceKm?: number;
  osmId?: string;
}

export type NGOInventoryStatus =
  | 'available'
  | 'partially_distributed'
  | 'fully_distributed'
  | 'expiring_soon'
  | 'expired'
  | 'discarded'
  | 'quarantined'
  | 'rejected';

export type SafetyDecision = 'approved' | 'partially_approved' | 'quarantined' | 'rejected';

export interface InventoryBatch {
  id: string;
  batchCode: string;
  foodListingId?: string;
  claimId?: string;
  deliveryTaskId?: string;
  ngoId: string;
  foodName: string;
  foodCategory: string;
  quantityReceived: number;
  quantityDistributed: number;
  quantityRemaining: number;
  quantityRejected: number;
  discardedQuantity: number;
  quantityUnit: string;
  expiryAt?: string;
  storageLocation?: string;
  inspectionStatus: SafetyDecision;
  inventoryStatus: NGOInventoryStatus;
  safetyConcern: boolean;
  safetyNotes?: string;
  conditionNotes?: string;
  lastSafetyInspectionId?: string;
  receiptConfirmedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FoodSafetyInspection {
  id: string;
  foodListingId?: string;
  claimId?: string;
  deliveryTaskId?: string;
  distributionRecordId?: string;
  ngoId: string;
  inspectedBy: string;
  packagingCondition: 'intact' | 'minor_wear' | 'damaged';
  preparationTimeVerified: boolean;
  expiryVerified: boolean;
  storageTransportOk: boolean;
  allergensChecked: boolean;
  visibleContamination: boolean;
  verifiedQuantity: number;
  rejectedQuantity: number;
  decision: SafetyDecision;
  rejectionReason?: string;
  inspectionNotes?: string;
  inspectedAt: string;
  createdAt: string;
}

export interface DeliveryVerification {
  id: string;
  deliveryTaskId?: string;
  claimId?: string;
  ngoId: string;
  otpCode: string;
  qrToken: string;
  verificationMethod: 'otp' | 'qr_scan' | 'manual_token';
  verifiedBy?: string;
  verifiedAt?: string;
  expiresAt: string;
  attemptsCount: number;
  maxAttempts: number;
  isUsed: boolean;
}

export interface FoodDistributionEvent {
  id: string;
  distributionRecordId: string;
  ngoId: string;
  recordedBy?: string;
  volunteerId?: string;
  volunteerName?: string;
  foodName?: string;
  batchCode?: string;
  quantityDistributed: number;
  quantityUnit: string;
  peopleServed: number;
  distributionMethod: string;
  distributionLocation?: string;
  notes?: string;
  distributedAt: string;
}

export interface FoodRequestContribution {
  id: string;
  foodRequestId: string;
  donorId: string;
  donorName?: string;
  foodListingId?: string;
  foodTitle?: string;
  quantityContributed: number;
  quantityUnit: string;
  status: 'pledged' | 'in_progress' | 'confirmed' | 'cancelled';
  notes?: string;
  createdAt: string;
}

export interface NGOVerificationRecord {
  id: string;
  ngoId: string;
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
  status: 'pending' | 'under_review' | 'verified' | 'rejected';
  reviewerId?: string;
  reviewerNotes?: string;
  rejectionReason?: string;
  submittedAt: string;
  reviewedAt?: string;
}

export interface NGOSuitabilityMatch {
  score: number;
  label: 'Best Match' | 'Good Fit' | 'Standard';
  reasons: string[];
}

export interface NGOExtendedDashboardMetrics {
  pendingRequestsCount: number;
  completedCollectionsCount: number;
  mealsReceived: number;
  mealsDistributed: number;
  availableInventoryUnits: number;
  expiringSoonCount: number;
  expiredUnits: number;
  rejectedUnits: number;
  activeVolunteersCount: number;
  monthlyPeopleFed: number;
  monthlyFoodSavedKg: number;
  monthlyMealsDistributed: number;
}


