import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  Clock,
  Filter,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Thermometer,
  Truck,
  Utensils,
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { useAuth } from '../../context/AuthContext';
import { DonationService } from '../../services/donations';
import { LocationService } from '../../services/location';
import { NGOOperationsService, type NGOFoodRequest } from '../../services/ngoOperations';
import { NGOPortalApi } from '../../services/ngoPortalApi';
import type { FoodListing, NGOSuitabilityMatch } from '../../types';
import styles from './NGOPortalSubpages.module.css';

type SortOption = 'recommended' | 'nearest' | 'expiring_soon' | 'largest';

function formatMaskedArea(listing: FoodListing): string {
  if (listing.city) return `${listing.city} (exact pickup unlocked on claim)`;
  return 'Local Verified Donor Area (address unlocks on claim)';
}

function getStorageLabel(storageType?: string): string {
  switch ((storageType || '').toLowerCase()) {
    case 'refrigerated':
      return 'Refrigerated';
    case 'frozen':
      return 'Frozen';
    case 'hot':
      return 'Hot / Insulated';
    default:
      return 'Ambient / Room Temp';
  }
}

export default function NGOAvailableFoodPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const userId = user?.id;

  const [listings, setListings] = useState<FoodListing[]>([]);
  const [openRequests, setOpenRequests] = useState<NGOFoodRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Filters & sorting
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [foodTypeFilter, setFoodTypeFilter] = useState('all');
  const [storageFilter, setStorageFilter] = useState('all');
  const [maxDistanceKm, setMaxDistanceKm] = useState<number>(0);
  const [minServings, setMinServings] = useState<number>(0);
  const [expiryWindowFilter, setExpiryWindowFilter] = useState<'all' | '4h' | '12h'>('all');
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('recommended');

  const isOffline = user?.isAvailable === false;

  const fetchAvailableFood = useCallback(
    async (silent = false) => {
      if (!userId) return;
      if (!silent) setLoading(true);
      try {
        const [activeListings, myRequests] = await Promise.all([
          DonationService.getActiveListings(),
          NGOOperationsService.getMyFoodRequests(userId),
        ]);
        const eligible = activeListings.filter(
          (l) =>
            (l.status === 'available' || l.status === 'partially_reserved') &&
            l.availableServings > 0 &&
            (!l.availableUntil || new Date(l.availableUntil).getTime() > Date.now())
        );
        setListings(eligible);
        setOpenRequests(
          myRequests.filter((r) => r.status === 'OPEN' || r.status === 'PARTIALLY_FULFILLED')
        );
      } catch (e: any) {
        if (!silent) setBanner({ kind: 'err', text: e?.message || 'Unable to load available donations.' });
      } finally {
        if (!silent) setLoading(false);
        setRefreshing(false);
      }
    },
    [userId]
  );

  const fetchRef = useRef(fetchAvailableFood);
  useEffect(() => {
    fetchRef.current = fetchAvailableFood;
  }, [fetchAvailableFood]);

  useEffect(() => {
    fetchRef.current(false);
    if (!userId) return;
    const sub = NGOOperationsService.subscribeToNgoPortal(userId, () => {
      fetchRef.current(true);
    });
    return () => sub.unsubscribe();
  }, [userId]);

  const enriched = useMemo(() => {
    const ngoLat = user?.location?.latitude ?? 28.4595;
    const ngoLng = user?.location?.longitude ?? 77.0266;

    return listings
      .map((item) => {
        const distanceKm =
          typeof item.latitude === 'number' && typeof item.longitude === 'number'
            ? Number(LocationService.calculateDistance(ngoLat, ngoLng, item.latitude, item.longitude).toFixed(1))
            : item.distanceKm;
        const match: NGOSuitabilityMatch = NGOPortalApi.scoreFoodListingMatch(
          item,
          user,
          openRequests,
          { lat: ngoLat, lng: ngoLng }
        );
        const hoursLeft = (new Date(item.availableUntil).getTime() - Date.now()) / 3600_000;
        return { item, distanceKm, match, hoursLeft };
      })
      .filter(({ item, distanceKm, hoursLeft }) => {
        if (categoryFilter !== 'all' && item.category.toLowerCase() !== categoryFilter.toLowerCase()) {
          return false;
        }
        if (foodTypeFilter !== 'all' && item.foodType !== foodTypeFilter) {
          return false;
        }
        if (storageFilter !== 'all' && (item.storageType || 'room_temp').toLowerCase() !== storageFilter) {
          return false;
        }
        if (urgentOnly && !item.isUrgent && hoursLeft > 4) {
          return false;
        }
        if (minServings > 0 && item.availableServings < minServings) {
          return false;
        }
        if (maxDistanceKm > 0 && typeof distanceKm === 'number' && distanceKm > maxDistanceKm) {
          return false;
        }
        if (expiryWindowFilter === '4h' && hoursLeft > 4) return false;
        if (expiryWindowFilter === '12h' && hoursLeft > 12) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const hit =
            item.title.toLowerCase().includes(q) ||
            (item.category || '').toLowerCase().includes(q) ||
            (item.city || '').toLowerCase().includes(q) ||
            (item.donor?.organizationName || item.donor?.name || '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'nearest') {
          return (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999);
        }
        if (sortBy === 'expiring_soon') {
          return new Date(a.item.availableUntil).getTime() - new Date(b.item.availableUntil).getTime();
        }
        if (sortBy === 'largest') {
          return b.item.availableServings - a.item.availableServings;
        }
        return b.match.score - a.match.score;
      });
  }, [
    listings,
    openRequests,
    user,
    categoryFilter,
    foodTypeFilter,
    storageFilter,
    urgentOnly,
    minServings,
    maxDistanceKm,
    expiryWindowFilter,
    searchQuery,
    sortBy,
  ]);

  const handleClaim = async (listing: FoodListing, mode: 'direct_collection' | 'rider_delivery') => {
    if (!userId || busyKey) return;
    if (isOffline) {
      setBanner({
        kind: 'err',
        text: 'Your organization is currently Offline. Toggle Online in the header before accepting donations.',
      });
      return;
    }
    const key = `${listing.id}:${mode}`;
    setBusyKey(key);
    setBanner(null);
    try {
      await NGOOperationsService.acceptDonationForNGO(
        listing.id,
        mode,
        listing.availableServings
      );
      setBanner({
        kind: 'ok',
        text:
          mode === 'direct_collection'
            ? `Accepted "${listing.title}" for NGO Self Pickup! Exact pickup address is now unlocked in Active Collections.`
            : `Claimed "${listing.title}" and dispatched Rider Delivery request!`,
      });
      await fetchAvailableFood(true);
      setTimeout(() => navigate('/ngo/collections'), 750);
    } catch (e: any) {
      setBanner({
        kind: 'err',
        text: e?.message || 'This listing was just claimed or updated by another user. Refreshing list...',
      });
      await fetchAvailableFood(true);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.headerRow}>
        <div className={styles.titleBlock}>
          <h1>Available Surplus Food</h1>
          <p>
            Browse verified live donor listings ranked by proximity, expiry urgency, dietary fit, and your active requests.
          </p>
        </div>
        <button
          type="button"
          className={styles.outlineBtn}
          onClick={() => {
            setRefreshing(true);
            fetchAvailableFood(true);
          }}
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          Refresh Feed
        </button>
      </header>

      {isOffline && (
        <div className={styles.bannerWarn} data-testid="available-food-offline-guard">
          <ShieldAlert size={18} />
          <span>
            Organization status is <strong>Offline</strong>. Viewing live listings is allowed, but accepting new donations is blocked until you switch Online.
          </span>
        </div>
      )}

      {banner && (
        <div className={banner.kind === 'ok' ? styles.bannerOk : styles.bannerErr}>
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700, color: 'inherit' }}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filters */}
      <div className={styles.filterBar}>
        <div className={styles.searchWrap}>
          <Search size={15} color="#94a3b8" />
          <input
            className={styles.searchInput}
            placeholder="Search by food item, category, donor, or city..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            data-testid="available-food-search"
          />
        </div>

        <select className={styles.filterSelect} value={foodTypeFilter} onChange={(e) => setFoodTypeFilter(e.target.value)}>
          <option value="all">All Diets</option>
          <option value="veg">Veg</option>
          <option value="vegan">Vegan</option>
          <option value="non_veg">Non-Veg</option>
        </select>

        <select className={styles.filterSelect} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
          <option value="all">All Categories</option>
          <option value="rice">Rice</option>
          <option value="roti">Roti / Bread</option>
          <option value="sabzi">Sabzi / Curry</option>
          <option value="dal">Dal / Lentils</option>
          <option value="biryani">Biryani</option>
          <option value="snacks">Snacks</option>
          <option value="bakery">Bakery</option>
          <option value="fruits">Fruits</option>
          <option value="other">Cooked / Other</option>
        </select>

        <select className={styles.filterSelect} value={storageFilter} onChange={(e) => setStorageFilter(e.target.value)}>
          <option value="all">Any Storage</option>
          <option value="hot">Hot / Insulated</option>
          <option value="refrigerated">Refrigerated</option>
          <option value="room_temp">Room Temp</option>
          <option value="frozen">Frozen</option>
        </select>

        <select
          className={styles.filterSelect}
          value={String(maxDistanceKm)}
          onChange={(e) => setMaxDistanceKm(Number(e.target.value))}
        >
          <option value="0">Any Distance</option>
          <option value="3">Within 3 km</option>
          <option value="5">Within 5 km</option>
          <option value="10">Within 10 km</option>
          <option value="25">Within 25 km</option>
        </select>

        <select
          className={styles.filterSelect}
          value={String(minServings)}
          onChange={(e) => setMinServings(Number(e.target.value))}
        >
          <option value="0">Any Qty</option>
          <option value="15">15+ servings</option>
          <option value="30">30+ servings</option>
          <option value="60">60+ servings</option>
        </select>

        <select
          className={styles.filterSelect}
          value={expiryWindowFilter}
          onChange={(e) => setExpiryWindowFilter(e.target.value as any)}
        >
          <option value="all">All Expiry Windows</option>
          <option value="4h">Expires in &lt; 4 hrs</option>
          <option value="12h">Expires in &lt; 12 hrs</option>
        </select>

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12.5,
            fontWeight: 700,
            color: '#9a3412',
            cursor: 'pointer',
          }}
        >
          <input type="checkbox" checked={urgentOnly} onChange={(e) => setUrgentOnly(e.target.checked)} />
          Urgent Only
        </label>

        <select className={styles.filterSelect} value={sortBy} onChange={(e) => setSortBy(e.target.value as SortOption)}>
          <option value="recommended">Sort: Recommended Match</option>
          <option value="expiring_soon">Sort: Expiring Soonest</option>
          <option value="nearest">Sort: Nearest</option>
          <option value="largest">Sort: Largest Quantity</option>
        </select>
      </div>

      {loading ? (
        <div className={styles.emptyPanel}>
          <Loader2 size={28} className="animate-spin" style={{ color: '#ea580c', margin: '0 auto 10px' }} />
          <p>Loading live food donations...</p>
        </div>
      ) : enriched.length === 0 ? (
        <div className={styles.emptyPanel}>
          <Filter size={28} color="#ea580c" style={{ margin: '0 auto 10px' }} />
          <h3>No matching surplus food donations right now</h3>
          <p>Try widening distance/quantity filters, or post an NGO Food Request so nearby donors are notified.</p>
          <button
            type="button"
            className={styles.primaryBtn}
            style={{ marginTop: 12 }}
            onClick={() => navigate('/ngo/food-requests?create=1')}
          >
            Create Food Request
          </button>
        </div>
      ) : (
        <div className={styles.cardsGrid}>
          {enriched.map(({ item, distanceKm, match, hoursLeft }) => {
            const directBusy = busyKey === `${item.id}:direct_collection`;
            const riderBusy = busyKey === `${item.id}:rider_delivery`;
            const isExpiringUrgent = item.isUrgent || hoursLeft <= 4;

            return (
              <article
                key={item.id}
                className={styles.card}
                data-testid={`available-food-card-${item.id}`}
              >
                <div className={styles.cardImgWrap}>
                  {item.imageUrl ? (
                    <img src={item.imageUrl} alt={item.title} className={styles.cardImg} />
                  ) : (
                    <div className={styles.cardImgFallback}>🍲</div>
                  )}
                  <span className={styles.cardImgBadge}>
                    {item.foodType === 'veg' ? 'Veg' : item.foodType === 'vegan' ? 'Vegan' : 'Non-Veg'} · {item.availableServings} servings
                  </span>
                  <span
                    style={{
                      position: 'absolute',
                      top: 12,
                      right: 12,
                      padding: '4px 10px',
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 800,
                      background: match.score >= 75 ? '#15803d' : '#fff7ed',
                      color: match.score >= 75 ? '#ffffff' : '#c2410c',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                    title={match.reasons.join(' · ')}
                  >
                    <Sparkles size={11} /> {match.score}% {match.label}
                  </span>
                </div>

                <div className={styles.cardBody}>
                  <div className={styles.cardTitleRow}>
                    <h3 className={styles.cardTitle}>{item.title}</h3>
                    {isExpiringUrgent && (
                      <span className={`${styles.pill} ${styles.pillRed}`}>
                        <AlertTriangle size={11} /> Urgent
                      </span>
                    )}
                  </div>

                  {match.reasons.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                      {match.reasons.slice(0, 3).map((r) => (
                        <span key={r} className={`${styles.pill} ${styles.pillOrange}`} style={{ textTransform: 'none', fontSize: 10.5 }}>
                          {r}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className={styles.metaGrid}>
                    <span className={styles.metaItem}>
                      <MapPin size={13} color="#ea580c" />
                      {formatMaskedArea(item)}
                      {typeof distanceKm === 'number' ? ` · ${distanceKm} km` : ''}
                    </span>
                    <span className={styles.metaItem}>
                      <Clock size={13} color="#ea580c" />
                      Expires {formatDistanceToNow(new Date(item.availableUntil), { addSuffix: true })}
                    </span>
                    <span className={styles.metaItem}>
                      <Thermometer size={13} color="#2563eb" />
                      {getStorageLabel(item.storageType)}
                    </span>
                    <span className={styles.metaItem}>
                      <Utensils size={13} color="#16a34a" />
                      Donor: {item.donor?.organizationName || item.donor?.name || 'Verified Donor'}
                    </span>
                  </div>

                  {item.allergens && item.allergens.length > 0 && (
                    <div style={{ fontSize: 11.5, color: '#991b1b', background: '#fef2f2', padding: '5px 9px', borderRadius: 8 }}>
                      <strong>Allergens:</strong> {item.allergens.join(', ')}
                    </div>
                  )}

                  {item.description && (
                    <p style={{ margin: 0, fontSize: 12.5, color: '#475569', lineHeight: 1.45 }}>
                      {item.description.slice(0, 140)}
                      {item.description.length > 140 ? '…' : ''}
                    </p>
                  )}

                  <div className={styles.cardActions}>
                    <button
                      type="button"
                      className={styles.outlineBtn}
                      disabled={isOffline || Boolean(busyKey)}
                      onClick={() => handleClaim(item, 'direct_collection')}
                      data-testid="accept-direct-btn"
                    >
                      {directBusy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                      Self Pickup
                    </button>
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      disabled={isOffline || Boolean(busyKey)}
                      onClick={() => handleClaim(item, 'rider_delivery')}
                      data-testid="accept-rider-btn"
                    >
                      {riderBusy ? <Loader2 size={14} className="animate-spin" /> : <Truck size={14} />}
                      Request Rider
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#64748b' }}>
        <Bike size={14} />
        <span>
          Privacy notice: Exact street address and donor phone unlock only after claiming to protect donor safety.
        </span>
      </div>
    </div>
  );
}
