import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Search, MapPin, Phone, Globe, Mail, Navigation,
  Filter, X, ChevronDown, SlidersHorizontal, Building2,
  ExternalLink, Loader2, RotateCcw, Map, List, AlertCircle,
  CheckCircle2, Info, ShieldCheck, Crosshair, Eye, ArrowRight,
  AlertTriangle, WifiOff, HeartHandshake, MessageSquare, Clock,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Navbar from '../../components/layout/Navbar';
import Footer from '../../components/layout/Footer';
import IntegratedNGOMap from '../../components/map/IntegratedNGOMap';
import { useAuth } from '../../context/AuthContext';
import { normalizeRole } from '../../services/auth';
import { CommunityPortalService } from '../../services/communityPortal';
import {
  NGODiscoveryService,
  type NGOSearchParams,
} from '../../services/ngoDiscovery';
import type { IndiaNGO, NGOCategory } from '../../types';
import styles from './NGODiscoveryPage.module.css';

// ─── Truthful Listing & Registration Badges ───────────────────────────────────

function ListingStatusBadges({ ngo }: { ngo: IndiaNGO }) {
  const isRegistered = ngo.listingType === 'sharebite_registered';
  const isAvailable = ngo.isAvailable !== false;
  const isShareBiteVerified =
    isRegistered &&
    (ngo.isShareBiteVerified === true || ngo.verificationStatus === 'sharebite_verified');

  return (
    <div className={styles.cardStatusRow}>
      {isRegistered ? (
        <span
          className={styles.badge}
          style={{ color: '#166534', background: '#ECFDF3', border: '1px solid #BBF7D0' }}
          data-testid="badge-sharebite-registered"
        >
          <CheckCircle2 size={11} />
          ShareBite Registered NGO
        </span>
      ) : (
        <span
          className={styles.badge}
          style={{ color: '#9A3412', background: '#FFF7ED', border: '1px solid #FED7AA' }}
          data-testid="badge-external-listing"
        >
          <Globe size={11} />
          External NGO Listing
        </span>
      )}

      {isShareBiteVerified && (
        <span
          className={styles.badge}
          style={{ color: '#194D3A', background: '#EAF4EC', border: '1px solid #CCE3D2' }}
          data-testid="badge-sharebite-verified"
        >
          <ShieldCheck size={11} />
          Verified NGO
        </span>
      )}

      {isRegistered && !isAvailable && (
        <span
          className={styles.badge}
          style={{ color: '#4B5563', background: '#F3F4F6', border: '1px solid #D1D5DB' }}
        >
          Currently Unavailable
        </span>
      )}

      {ngo.govRegistrationVerified === true && (
        <span
          className={styles.badge}
          style={{ color: '#1E40AF', background: '#EFF6FF', border: '1px solid #BFDBFE' }}
          data-testid="badge-gov-verified"
        >
          <ShieldCheck size={11} />
          Government Registration Confirmed
        </span>
      )}
    </div>
  );
}

// ─── NGO Result Card ──────────────────────────────────────────────────────────

function NGOCard({
  ngo,
  selected,
  onSelect,
  onViewDetails,
  onViewLocation,
  onRequestSupport,
  onChatNgo,
  chatBusy,
  showChat,
}: {
  ngo: IndiaNGO;
  selected: boolean;
  onSelect: () => void;
  onViewDetails: () => void;
  onViewLocation: () => void;
  onRequestSupport: () => void;
  onChatNgo?: () => void;
  chatBusy?: boolean;
  showChat?: boolean;
}) {
  const catLabels = NGODiscoveryService.NGO_CATEGORIES
    .filter((c) => ngo.categories.includes(c.value))
    .slice(0, 3);

  const canRequestSupport =
    ngo.listingType === 'sharebite_registered' &&
    ngo.isAvailable !== false &&
    Boolean(ngo.sharebiteProfileId);

  const locationLine = [ngo.address, ngo.city, ngo.state, ngo.pincode]
    .filter(Boolean)
    .reduce<string[]>((acc, part) => {
      const p = String(part).trim();
      if (!p) return acc;
      const alreadyIncluded = acc.some((prev) => prev.toLowerCase().includes(p.toLowerCase()));
      if (!alreadyIncluded) acc.push(p);
      return acc;
    }, [])
    .join(', ');

  return (
    <article
      id={`ngo-card-${ngo.id}`}
      className={`${styles.ngoCard} ${selected ? styles.ngoCardSelected : ''}`}
      onClick={onSelect}
      data-testid="ngo-result-card"
      data-listing-type={ngo.listingType || 'external_listing'}
    >
      {/* Header row */}
      <div className={styles.cardHeader}>
        {ngo.imageUrl ? (
          <img
            src={ngo.imageUrl}
            alt={ngo.name}
            className={styles.cardThumb}
            loading="lazy"
          />
        ) : (
          <div className={styles.cardIcon}>
            <Building2 size={20} />
          </div>
        )}
        <div className={styles.cardMeta}>
          <h3 className={styles.cardName}>{ngo.name}</h3>
          <div className={styles.cardTagRow}>
            {catLabels.map((c) => (
              <span key={c.value} className={styles.catTag}>
                {c.emoji} {c.label}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Status badges */}
      <ListingStatusBadges ngo={ngo} />

      {/* Description (if real) */}
      {ngo.description && (
        <p className={styles.cardDesc}>{ngo.description}</p>
      )}

      {/* Available public organization details */}
      <div className={styles.cardInfo}>
        {locationLine && (
          <div className={styles.infoRow}>
            <MapPin size={13} />
            <span>{locationLine}</span>
          </div>
        )}
        {ngo.distanceKm != null && (
          <div className={styles.infoRow} style={{ color: '#194D3A', fontWeight: 700 }}>
            <Navigation size={13} />
            <span>{ngo.distanceKm} km from selected location</span>
          </div>
        )}
        {ngo.operatingHours && (
          <div className={styles.infoRow}>
            <Clock size={13} />
            <span>{ngo.operatingHours}</span>
          </div>
        )}
        {ngo.phone && (
          <div className={styles.infoRow}>
            <Phone size={13} />
            <a href={`tel:${ngo.phone}`} onClick={(e) => e.stopPropagation()}>
              {ngo.phone}
            </a>
          </div>
        )}
        {ngo.email && (
          <div className={styles.infoRow}>
            <Mail size={13} />
            <a href={`mailto:${ngo.email}`} onClick={(e) => e.stopPropagation()}>
              {ngo.email}
            </a>
          </div>
        )}
        {ngo.website && (
          <div className={styles.infoRow}>
            <Globe size={13} />
            <a
              href={ngo.website}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
            >
              {ngo.website.replace(/^https?:\/\//, '').replace(/\/$/, '').slice(0, 46)}
              <ExternalLink size={10} style={{ marginLeft: 4 }} />
            </a>
          </div>
        )}
        {ngo.govRegistrationVerified && ngo.registrationNumber && (
          <div className={styles.infoRow}>
            <ShieldCheck size={13} />
            <span>Reg. ID: {ngo.registrationNumber}</span>
          </div>
        )}
      </div>

      {/* Source attribution */}
      <div className={styles.cardSource}>
        Data Source: <strong>{ngo.sourceName}</strong>
        {ngo.updatedAt &&
          ` · Updated ${new Date(ngo.updatedAt).toLocaleDateString('en-IN', {
            year: 'numeric',
            month: 'short',
          })}`}
      </div>

      {/* Functional actions */}
      <div className={styles.cardActions}>
        <button
          type="button"
          className={`${styles.actionBtn} ${styles.actionBtnPrimary}`}
          onClick={(e) => {
            e.stopPropagation();
            onViewDetails();
          }}
          data-testid="ngo-view-details-btn"
        >
          <Eye size={14} />
          View Details
        </button>

        {canRequestSupport && (
          <button
            type="button"
            className={`${styles.actionBtn} ${styles.actionBtnSupport}`}
            onClick={(e) => {
              e.stopPropagation();
              onRequestSupport();
            }}
            data-testid="ngo-request-support-btn"
          >
            <HeartHandshake size={14} />
            Request Food Support
          </button>
        )}

        {showChat && canRequestSupport && onChatNgo && (
          <button
            type="button"
            className={styles.actionBtn}
            onClick={(e) => {
              e.stopPropagation();
              onChatNgo();
            }}
            disabled={chatBusy}
          >
            <MessageSquare size={14} />
            {chatBusy ? 'Opening...' : 'Chat'}
          </button>
        )}

        {ngo.website && (
          <a
            href={ngo.website}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.actionBtn}
            onClick={(e) => e.stopPropagation()}
            data-testid="ngo-visit-website-btn"
          >
            <ExternalLink size={14} />
            Visit Website
          </a>
        )}

        {ngo.latitude != null && ngo.longitude != null && (
          <button
            type="button"
            className={styles.actionBtn}
            onClick={(e) => {
              e.stopPropagation();
              onViewLocation();
            }}
            data-testid="ngo-view-location-btn"
          >
            <MapPin size={14} />
            View on Map
          </button>
        )}
      </div>
    </article>
  );
}

// ─── Skeleton Loader ──────────────────────────────────────────────────────────

function NGOSkeleton() {
  return (
    <div className={styles.skeletonCard} aria-hidden="true">
      <div className={styles.skeletonRow}>
        <div className={`${styles.skeleton} ${styles.skeletonIcon}`} />
        <div className={styles.skeletonLines}>
          <div className={`${styles.skeleton} ${styles.skeletonTitle}`} />
          <div className={`${styles.skeleton} ${styles.skeletonSub}`} />
        </div>
      </div>
      <div className={`${styles.skeleton} ${styles.skeletonBody}`} />
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

const RADII = [
  { label: 'Within 5 km', value: 5 },
  { label: 'Within 10 km', value: 10 },
  { label: 'Within 25 km', value: 25 },
  { label: 'Within 50 km', value: 50 },
  { label: 'All India', value: 9999 },
];

const QUICK_SEARCH_CHIPS = [
  'We Care Foundation',
  'NGOs in Delhi',
  'Food donation NGOs in Gurugram',
  'NGOs in Mumbai',
  'NGOs in Punjab',
  '122003',
];

const INITIAL_PAGE_SIZE = 12;

export default function NGODiscoveryPage({
  embeddedInShell = false,
  portalMode = 'public',
}: {
  embeddedInShell?: boolean;
  portalMode?: 'public' | 'donor' | 'community';
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlQuery = searchParams.get('q') || '';
  const urlNearby = searchParams.get('nearby') === '1';

  // Search & filter state
  const [searchInput, setSearchInput] = useState(urlQuery);
  const [activeQuery, setActiveQuery] = useState(urlQuery);
  const [selectedState, setSelectedState] = useState(searchParams.get('state') || '');
  const [selectedCity, setSelectedCity] = useState(searchParams.get('city') || '');
  const [pincodeFilter, setPincodeFilter] = useState(searchParams.get('pincode') || '');
  const [selectedCategories, setSelectedCategories] = useState<NGOCategory[]>([]);
  const [radiusKm, setRadiusKm] = useState<number>(urlNearby ? 10 : 9999);
  const [onlyShareBiteRegistered, setOnlyShareBiteRegistered] = useState(false);
  const [onlyVerifiedShareBite, setOnlyVerifiedShareBite] = useState(false);
  const [onlyFoodAssistance, setOnlyFoodAssistance] = useState(false);
  const [onlyGovVerified, setOnlyGovVerified] = useState(false);
  const [sortBy, setSortBy] = useState<'relevance' | 'nearest' | 'name'>('relevance');
  const [showFilters, setShowFilters] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');

  // Location & map area state (never persisted unnecessarily)
  const [userCoords, setUserCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [searchCoords, setSearchCoords] = useState<{ lat: number; lng: number; city: string } | null>(null);
  const [areaSearchCoords, setAreaSearchCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locPermission, setLocPermission] = useState<'idle' | 'requesting' | 'granted' | 'denied' | 'unsupported'>('idle');
  const [locStatusMessage, setLocStatusMessage] = useState<string | null>(null);

  // Results state
  const [ngos, setNgos] = useState<IndiaNGO[]>([]);
  const [visibleCount, setVisibleCount] = useState(INITIAL_PAGE_SIZE);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [sources, setSources] = useState<string[]>([]);
  const [googleAttribution, setGoogleAttribution] = useState(false);
  const [quotaNotice, setQuotaNotice] = useState<string | null>(null);
  const [googleApiWarning, setGoogleApiWarning] = useState<string | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [chatBusyId, setChatBusyId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mapSectionRef = useRef<HTMLDivElement>(null);

  // Keep local state in sync when URL query changes
  useEffect(() => {
    setSearchInput(urlQuery);
    setActiveQuery(urlQuery);
    setVisibleCount(INITIAL_PAGE_SIZE);
    setSelectedId(null);
  }, [urlQuery]);

  // Debounce typed search query cleanly (320ms) without full-page refresh
  useEffect(() => {
    if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);
    typingDebounceRef.current = setTimeout(() => {
      setActiveQuery(searchInput.trim());
    }, 320);
    return () => {
      if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);
    };
  }, [searchInput]);

  // Explicit geolocation permission request (defaults to 10 km radius on success)
  const requestUserLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocPermission('unsupported');
      setLocStatusMessage('Geolocation is not supported in this browser. Search by city, state, or PIN code instead.');
      return;
    }

    setLocPermission('requesting');
    setLocStatusMessage(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        });
        setAreaSearchCoords(null);
        setLocPermission('granted');
        setLocStatusMessage('Location active — showing NGOs within your selected radius (default 10 km).');
        setSortBy('nearest');
        setRadiusKm((prev) => (prev === 9999 ? 10 : prev));
      },
      (err) => {
        setLocPermission('denied');
        if (err.code === err.PERMISSION_DENIED) {
          setLocStatusMessage(
            'Location permission was denied. Enter your city, locality, or 6-digit pincode to discover NGOs.'
          );
          setShowFilters(true);
        } else {
          setLocStatusMessage(
            'Could not determine your location. Enter a city, state, or pincode to search.'
          );
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300_000 }
    );
  }, []);

  // Auto-detect on explicit ?nearby=1 OR when Community Member opens Find NGOs initially
  useEffect(() => {
    if ((urlNearby || portalMode === 'community') && locPermission === 'idle') {
      if (urlNearby) {
        requestUserLocation();
      } else if (user?.location?.city && !selectedCity && !urlQuery) {
        setSelectedCity(user.location.city);
      }
    }
  }, [urlNearby, portalMode, locPermission, requestUserLocation, user?.location?.city, selectedCity, urlQuery]);

  const effectiveCoords = areaSearchCoords
    ? areaSearchCoords
    : searchCoords
    ? { lat: searchCoords.lat, lng: searchCoords.lng }
    : userCoords
    ? { lat: userCoords.latitude, lng: userCoords.longitude }
    : null;

  // Geocode query / city / pincode so map centers & distance calculations work accurately
  useEffect(() => {
    const cleanPin = pincodeFilter.trim();
    const cleanCity = selectedCity.trim();
    const q = activeQuery.trim();
    const parsed = NGODiscoveryService.parseIndiaQuery(q);
    const geoTarget =
      (/^[1-9]\d{5}$/.test(cleanPin) ? cleanPin : '') ||
      parsed.detectedPincode ||
      cleanCity ||
      parsed.detectedCity ||
      parsed.detectedState ||
      selectedState;

    if (!geoTarget) {
      setSearchCoords(null);
      return;
    }

    const controller = new AbortController();
    setGeocoding(true);
    NGODiscoveryService.geocodeSearchQuery(geoTarget, controller.signal)
      .then((geo) => {
        if (!controller.signal.aborted) {
          setSearchCoords(geo ? { lat: geo.lat, lng: geo.lng, city: geo.city } : null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setGeocoding(false);
      });

    return () => controller.abort();
  }, [activeQuery, selectedCity, selectedState, pincodeFilter]);

  // Main debounced hybrid search runner with AbortController
  const runSearch = useCallback(
    async (override?: Partial<NGOSearchParams>, append = false) => {
      if (!append && abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      if (append) setLoadingMore(true);
      else setLoading(true);

      setNetworkError(null);
      if (!append) {
        setQuotaNotice(null);
        setGoogleApiWarning(null);
      }

      const refLat = areaSearchCoords?.lat ?? searchCoords?.lat ?? userCoords?.latitude;
      const refLng = areaSearchCoords?.lng ?? searchCoords?.lng ?? userCoords?.longitude;

      const params: NGOSearchParams = {
        query: activeQuery || undefined,
        state: selectedState || undefined,
        city: selectedCity || undefined,
        pincode: pincodeFilter.trim() || undefined,
        categories: selectedCategories.length > 0 ? selectedCategories : undefined,
        lat: refLat,
        lng: refLng,
        radiusKm,
        onlyShareBiteRegistered,
        onlyVerifiedShareBite,
        onlyFoodAssistance,
        onlyGovVerified,
        strictRadius: Boolean(userCoords || areaSearchCoords),
        sortBy,
        ...override,
      };

      try {
        const res = await NGODiscoveryService.searchNGOs(params, controller.signal);
        if (controller.signal.aborted) return;

        if (append) {
          setNgos((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            return [...prev, ...res.ngos.filter((n) => !seen.has(n.id))];
          });
        } else {
          setNgos(res.ngos);
          setVisibleCount(INITIAL_PAGE_SIZE);
        }

        setSources(res.sources);
        setNextPageToken(res.nextPageToken);
        setGoogleAttribution(res.googleAttribution);
        setQuotaNotice(res.quotaExceeded ? res.quotaMessage || 'API search quota reached.' : null);
        setGoogleApiWarning(res.googleApiWarning || null);
        setNetworkError(res.networkError ? res.networkMessage || 'Network error while searching.' : null);
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setNetworkError('Unable to complete the search. Please check your internet connection and retry.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [
      activeQuery,
      selectedState,
      selectedCity,
      pincodeFilter,
      selectedCategories,
      userCoords?.latitude,
      userCoords?.longitude,
      searchCoords?.lat,
      searchCoords?.lng,
      areaSearchCoords?.lat,
      areaSearchCoords?.lng,
      radiusKm,
      onlyShareBiteRegistered,
      onlyVerifiedShareBite,
      onlyFoodAssistance,
      onlyGovVerified,
      sortBy,
    ]
  );

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      runSearch();
    }, 60);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [runSearch]);

  // Live Realtime updates for registered NGO availability / verification changes
  useEffect(() => {
    const unsubscribe = NGODiscoveryService.subscribeToRegisteredNGOUpdates(() => {
      void runSearch();
    });
    return () => unsubscribe();
  }, [runSearch]);

  const handleSubmitSearch = (overrideQuery?: string) => {
    const q = (overrideQuery !== undefined ? overrideQuery : searchInput).trim();
    if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);
    setAreaSearchCoords(null);
    setSearchInput(q);
    setActiveQuery(q);
    if (q) {
      NGODiscoveryService.saveRecentSearch(q);
      setSearchParams({ q });
    } else {
      setSearchParams({});
    }
  };

  const handleSearchThisArea = useCallback((lat: number, lng: number, areaRadiusKm: number) => {
    setAreaSearchCoords({ lat, lng });
    setSelectedCity('');
    setSelectedState('');
    setPincodeFilter('');
    setRadiusKm(areaRadiusKm);
    setSortBy('nearest');
  }, []);

  const handleLoadMore = async () => {
    if (visibleCount < ngos.length) {
      setVisibleCount((prev) => prev + INITIAL_PAGE_SIZE);
      return;
    }
    if (nextPageToken && !loadingMore) {
      await runSearch({ pageToken: nextPageToken }, true);
      setVisibleCount((prev) => prev + INITIAL_PAGE_SIZE);
    }
  };

  const handleReset = () => {
    setSearchInput('');
    setActiveQuery('');
    setSelectedState('');
    setSelectedCity('');
    setPincodeFilter('');
    setSelectedCategories([]);
    setRadiusKm(9999);
    setOnlyShareBiteRegistered(false);
    setOnlyVerifiedShareBite(false);
    setOnlyFoodAssistance(false);
    setOnlyGovVerified(false);
    setSortBy('relevance');
    setSearchCoords(null);
    setAreaSearchCoords(null);
    setSearchParams({});
  };

  const toggleCategory = (cat: NGOCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const isFilterActive = Boolean(
    selectedState ||
      selectedCity ||
      pincodeFilter.trim() ||
      selectedCategories.length > 0 ||
      radiusKm !== 9999 ||
      onlyShareBiteRegistered ||
      onlyVerifiedShareBite ||
      onlyFoodAssistance ||
      onlyGovVerified ||
      areaSearchCoords ||
      sortBy !== 'relevance'
  );

  const visibleNGOs = ngos.slice(0, visibleCount);
  const canLoadMore = visibleCount < ngos.length || Boolean(nextPageToken);

  const detailsBasePath = embeddedInShell ? '/ngos' : '/ngo-search';

  const openDetails = (ngo: IndiaNGO) => {
    navigate(`${detailsBasePath}/${encodeURIComponent(ngo.id)}`, {
      state: { ngo, backSearch: searchParams.toString() },
    });
  };

  const handleRequestSupport = (ngo: IndiaNGO) => {
    if (!ngo.sharebiteProfileId) return;
    const role = normalizeRole(user?.role);
    if (role === 'community' || role === 'admin') {
      navigate(`/community/request-food?ngoId=${encodeURIComponent(ngo.sharebiteProfileId)}`);
    } else {
      navigate('/login/community');
    }
  };

  const handleChatNgo = async (ngo: IndiaNGO) => {
    if (!ngo.sharebiteProfileId) return;
    setChatBusyId(ngo.id);
    try {
      const convId = await CommunityPortalService.openSupportConversation(ngo.sharebiteProfileId);
      navigate(`/chat/${convId}`);
    } catch (err: any) {
      setNetworkError(err?.message || 'Unable to open chat with NGO.');
    } finally {
      setChatBusyId(null);
    }
  };

  const handleSelectFromMap = useCallback(
    (ngo: IndiaNGO | null) => {
      if (!ngo) {
        setSelectedId(null);
        return;
      }
      setSelectedId(ngo.id);
      const idx = ngos.findIndex((item) => item.id === ngo.id);
      if (idx >= visibleCount) {
        setVisibleCount(idx + 2);
      }
      setTimeout(() => {
        document
          .getElementById(`ngo-card-${ngo.id}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 80);
    },
    [ngos, visibleCount]
  );

  const focusLocationOnMap = (ngo: IndiaNGO) => {
    setSelectedId(ngo.id);
    if (window.innerWidth < 1024) {
      setViewMode('map');
    } else {
      mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const activeScopeMode: 'all' | 'verified' | 'food' = onlyVerifiedShareBite
    ? 'verified'
    : onlyFoodAssistance
    ? 'food'
    : 'all';

  const handleScopeMode = (scope: 'all' | 'verified' | 'food') => {
    if (scope === 'all') {
      setOnlyVerifiedShareBite(false);
      setOnlyFoodAssistance(false);
    } else if (scope === 'verified') {
      setOnlyVerifiedShareBite(true);
      setOnlyFoodAssistance(false);
    } else {
      setOnlyVerifiedShareBite(false);
      setOnlyFoodAssistance(true);
    }
  };

  const pageBody = (
    <div className={`${styles.page} ${!embeddedInShell ? styles.publicPageOffset : ''}`}>
      {/* ── Header ── */}
      <div className={styles.header}>
        <div className={styles.headerBadge}>
          <Building2 size={12} />
          <span>REAL-TIME NEARBY NGO DISCOVERY</span>
        </div>
        <h1 className={styles.title}>
          Find Nearby <span className={styles.titleAccent}>NGOs &amp; Food Banks</span>
        </h1>
        <p className={styles.subtitle}>
          Explore verified ShareBite NGOs and publicly listed hunger relief organizations nearby
          with live radius filters, synchronized interactive maps, and in-app directions.
        </p>
      </div>

      {/* ── Search Bar ── */}
      <div className={styles.searchSection}>
        <div className={styles.searchBar}>
          <Search size={18} className={styles.searchIcon} />
          <input
            className={styles.searchInput}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSubmitSearch()}
            placeholder="Search NGO name, city, locality, food bank, or 6-digit PIN code..."
            id="ngo-search-input"
            data-testid="ngo-page-search-input"
          />
          {geocoding && <Loader2 size={16} className={styles.searchSpinner} />}
          {searchInput && (
            <button
              type="button"
              className={styles.clearBtn}
              onClick={() => handleSubmitSearch('')}
              aria-label="Clear NGO search"
              data-testid="ngo-page-clear-btn"
            >
              <X size={15} />
            </button>
          )}
          <button
            type="button"
            className={styles.searchBtn}
            onClick={() => handleSubmitSearch()}
            disabled={geocoding}
            data-testid="ngo-page-search-btn"
          >
            Search
          </button>
        </div>

        {/* Quick suggestions */}
        <div className={styles.quickSearches}>
          <span className={styles.quickLabel}>Try searching:</span>
          {QUICK_SEARCH_CHIPS.map((q) => (
            <button
              key={q}
              type="button"
              className={styles.quickChip}
              onClick={() => handleSubmitSearch(q)}
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* ── Scope Tabs ── */}
      <div className={styles.modeTabs} role="tablist" aria-label="NGO listing scope">
        <button
          type="button"
          className={`${styles.modeTab} ${activeScopeMode === 'all' ? styles.modeTabActive : ''}`}
          onClick={() => handleScopeMode('all')}
          data-testid="tab-all-ngos"
        >
          All NGO Results
        </button>
        <button
          type="button"
          className={`${styles.modeTab} ${activeScopeMode === 'verified' ? styles.modeTabActive : ''}`}
          onClick={() => handleScopeMode('verified')}
          data-testid="tab-verified-sharebite"
        >
          <ShieldCheck size={14} /> Verified ShareBite NGOs
        </button>
        <button
          type="button"
          className={`${styles.modeTab} ${activeScopeMode === 'food' ? styles.modeTabActive : ''}`}
          onClick={() => handleScopeMode('food')}
          data-testid="tab-food-assistance"
        >
          <HeartHandshake size={14} /> Food Assistance Orgs
        </button>
      </div>

      {/* ── Controls & Location Permission Bar ── */}
      <div className={styles.controlBar}>
        <div className={styles.controlLeft}>
          <button
            type="button"
            className={`${styles.filterToggle} ${showFilters ? styles.filterToggleActive : ''}`}
            onClick={() => setShowFilters((v) => !v)}
            data-testid="ngo-filters-toggle"
          >
            <SlidersHorizontal size={15} />
            City / Pincode &amp; Filters
            {isFilterActive && <span className={styles.filterDot} />}
          </button>

          {/* Explicit Location Permission Button */}
          <button
            type="button"
            className={`${styles.filterToggle} ${locPermission === 'granted' ? styles.filterToggleActive : ''}`}
            onClick={requestUserLocation}
            disabled={locPermission === 'requesting'}
            data-testid="ngo-use-location-btn"
          >
            {locPermission === 'requesting' ? (
              <Loader2 size={14} className={styles.searchSpinner} />
            ) : (
              <Crosshair size={14} />
            )}
            {locPermission === 'granted' ? 'Using My Location' : 'Use My Location'}
          </button>

          {/* Distance filter */}
          <div className={styles.pillSelect}>
            <Navigation size={13} />
            <span>{RADII.find((r) => r.value === radiusKm)?.label || 'All India'}</span>
            <select
              className={styles.nativeSelect}
              value={radiusKm}
              onChange={(e) => setRadiusKm(Number(e.target.value))}
              id="ngo-radius-select"
              aria-label="Distance filter"
            >
              {RADII.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
            <ChevronDown size={13} />
          </div>

          {/* Sort */}
          <div className={styles.pillSelect}>
            <Filter size={13} />
            <span>
              {sortBy === 'relevance' ? 'Relevance' : sortBy === 'nearest' ? 'Nearest First' : 'Name A–Z'}
            </span>
            <select
              className={styles.nativeSelect}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'relevance' | 'nearest' | 'name')}
              id="ngo-sort-select"
              aria-label="Sort NGOs"
            >
              <option value="relevance">Relevance</option>
              <option value="nearest">Nearest First</option>
              <option value="name">Name A–Z</option>
            </select>
            <ChevronDown size={13} />
          </div>

          {/* Quick toggle pills */}
          <button
            type="button"
            className={`${styles.filterToggle} ${onlyShareBiteRegistered ? styles.filterToggleActive : ''}`}
            onClick={() => setOnlyShareBiteRegistered((v) => !v)}
            data-testid="filter-sharebite-registered"
          >
            <CheckCircle2 size={14} />
            ShareBite Registered
          </button>

          <button
            type="button"
            className={`${styles.filterToggle} ${onlyGovVerified ? styles.filterToggleActive : ''}`}
            onClick={() => setOnlyGovVerified((v) => !v)}
            data-testid="filter-gov-verified"
          >
            <ShieldCheck size={14} />
            Gov. Registration Confirmed
          </button>

          {isFilterActive && (
            <button type="button" className={styles.resetBtn} onClick={handleReset}>
              <RotateCcw size={13} /> Reset
            </button>
          )}
        </div>

        <div className={styles.controlRight}>
          <div className={styles.viewToggle}>
            <button
              type="button"
              className={`${styles.viewBtn} ${viewMode === 'list' ? styles.viewBtnActive : ''}`}
              onClick={() => setViewMode('list')}
              id="ngo-list-view-btn"
            >
              <List size={15} /> Split / List
            </button>
            <button
              type="button"
              className={`${styles.viewBtn} ${viewMode === 'map' ? styles.viewBtnActive : ''}`}
              onClick={() => setViewMode('map')}
              id="ngo-map-view-btn"
            >
              <Map size={15} /> Map View
            </button>
          </div>
        </div>
      </div>

      {/* ── Expandable Filters Panel (Manual City, Pincode, State & Category) ── */}
      {showFilters && (
        <div className={styles.filterPanel} data-testid="ngo-filters-panel">
          <div className={styles.filterSection}>
            <p className={styles.filterLabel}>NGO Category</p>
            <div className={styles.categoryGrid}>
              {NGODiscoveryService.NGO_CATEGORIES.map((cat) => (
                <button
                  key={cat.value}
                  type="button"
                  className={`${styles.catBtn} ${
                    selectedCategories.includes(cat.value) ? styles.catBtnActive : ''
                  }`}
                  onClick={() => toggleCategory(cat.value)}
                >
                  <span>{cat.emoji}</span>
                  <span>{cat.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className={styles.filterColumnNarrow}>
            <div className={styles.filterSection}>
              <label className={styles.filterLabel} htmlFor="ngo-city-input">
                City / Locality (Manual)
              </label>
              <input
                id="ngo-city-input"
                type="text"
                className={styles.stateSelect}
                value={selectedCity}
                onChange={(e) => setSelectedCity(e.target.value)}
                placeholder="e.g., Gurugram, Sector 57, Delhi..."
                data-testid="ngo-city-input"
              />
            </div>

            <div className={styles.filterSection}>
              <label className={styles.filterLabel} htmlFor="ngo-pincode-input">
                PIN Code
              </label>
              <input
                id="ngo-pincode-input"
                type="text"
                inputMode="numeric"
                maxLength={6}
                className={styles.stateSelect}
                value={pincodeFilter}
                onChange={(e) => setPincodeFilter(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="e.g., 122003, 110001"
                data-testid="ngo-pincode-input"
              />
            </div>

            <div className={styles.filterSection}>
              <label className={styles.filterLabel} htmlFor="ngo-state-select">
                State / Union Territory
              </label>
              <select
                className={styles.stateSelect}
                value={selectedState}
                onChange={(e) => setSelectedState(e.target.value)}
                id="ngo-state-select"
                data-testid="ngo-state-select"
              >
                <option value="">All India</option>
                {NGODiscoveryService.INDIA_STATES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {/* ── Status / Permission / Quota / Google / Network Banners ── */}
      {locStatusMessage && (
        <div
          className={
            locPermission === 'denied' || locPermission === 'unsupported'
              ? styles.warningBanner
              : styles.successBanner
          }
          role="status"
          data-testid="ngo-location-banner"
        >
          {locPermission === 'denied' || locPermission === 'unsupported' ? (
            <AlertCircle size={15} />
          ) : (
            <CheckCircle2 size={15} />
          )}
          <span>{locStatusMessage}</span>
        </div>
      )}

      {quotaNotice && (
        <div className={styles.warningBanner} role="alert" data-testid="ngo-quota-banner">
          <AlertTriangle size={15} />
          <span>{quotaNotice}</span>
        </div>
      )}

      {googleApiWarning && !quotaNotice && (
        <div className={styles.warningBanner} role="status">
          <Info size={15} />
          <span>
            External Google Places lookup returned a notice ({googleApiWarning}). Showing ShareBite
            registered NGOs and verified public directory listings.
          </span>
        </div>
      )}

      {networkError && (
        <div className={styles.errorBanner} role="alert" data-testid="ngo-network-banner">
          <WifiOff size={15} />
          <span>{networkError}</span>
          <button type="button" className={styles.inlineRetryBtn} onClick={() => runSearch()}>
            Retry
          </button>
        </div>
      )}

      {/* ── Data Transparency & Attribution Notice ── */}
      <div className={styles.dataNotice}>
        <Info size={14} />
        <span>
          <strong>ShareBite Registered NGOs</strong> can accept food rescue &amp; food support requests;{' '}
          <strong>Publicly Listed NGOs</strong> are shown for discovery and are not marked verified
          automatically.
          {sources.length > 0 ? (
            <>
              {' '}
              Sources in view: <strong>{sources.join(' · ')}</strong>.
            </>
          ) : null}
          {googleAttribution ? ' Powered by Google Maps / Places.' : ''}
        </span>
      </div>

      {/* ── Main Content: Map Only OR Desktop Left List / Right Map Split ── */}
      {viewMode === 'map' ? (
        <div className={styles.fullMapWrap}>
          <IntegratedNGOMap
            ngos={ngos}
            selectedId={selectedId}
            onSelectNgo={handleSelectFromMap}
            onViewDetails={openDetails}
            onRequestSupport={handleRequestSupport}
            userCoords={userCoords}
            referenceCoords={effectiveCoords}
            radiusKm={radiusKm}
            onRequestUserLocation={requestUserLocation}
            locatingUser={locPermission === 'requesting'}
            onSearchThisArea={handleSearchThisArea}
            height="calc(100vh - 250px)"
          />
          <button type="button" className={styles.backToList} onClick={() => setViewMode('list')}>
            <List size={15} /> Back to List
          </button>
        </div>
      ) : (
        <div className={styles.splitLayout}>
          {/* Left Panel: Search Results List */}
          <div className={styles.listCol}>
            <div className={styles.listHeader}>
              <div>
                <h2 className={styles.listTitle}>
                  {areaSearchCoords
                    ? 'NGOs in Selected Map Area'
                    : activeQuery
                    ? `Results for "${activeQuery}"`
                    : selectedState
                    ? `NGOs in ${selectedState}`
                    : selectedCity
                    ? `NGOs in ${selectedCity}`
                    : pincodeFilter
                    ? `NGOs near PIN ${pincodeFilter}`
                    : 'NGOs Across India'}
                </h2>
                <p className={styles.listCount} data-testid="ngo-results-count">
                  {loading
                    ? 'Searching NGOs...'
                    : `${ngos.length} organisation${ngos.length !== 1 ? 's' : ''} found`}
                </p>
              </div>
              <button
                type="button"
                className={styles.mapViewMobileBtn}
                onClick={() => setViewMode('map')}
              >
                <Map size={14} /> Full Map
              </button>
            </div>

            <div className={styles.cardsList}>
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => <NGOSkeleton key={i} />)
              ) : ngos.length === 0 ? (
                <div className={styles.emptyState} data-testid="ngo-empty-state">
                  <Building2 size={38} color="#C4B49E" />
                  <h3>No matching NGOs found</h3>
                  <p>
                    {activeQuery
                      ? `We could not find verified or public NGO listings matching "${activeQuery}" within this radius. Try expanding the distance filter or searching another city or pincode.`
                      : 'Try increasing the search radius (e.g. 25 km or 50 km), switching tabs, or entering a city or pincode.'}
                  </p>
                  <div className={styles.emptyActions}>
                    <button type="button" className={styles.retryBtn} onClick={handleReset}>
                      Reset Search &amp; Filters
                    </button>
                    {networkError && (
                      <button type="button" className={styles.retryBtn} onClick={() => runSearch()}>
                        Retry Search
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {visibleNGOs.map((ngo) => (
                    <NGOCard
                      key={ngo.id}
                      ngo={ngo}
                      selected={ngo.id === selectedId}
                      onSelect={() => setSelectedId(ngo.id === selectedId ? null : ngo.id)}
                      onViewDetails={() => openDetails(ngo)}
                      onViewLocation={() => focusLocationOnMap(ngo)}
                      onRequestSupport={() => handleRequestSupport(ngo)}
                      onChatNgo={() => handleChatNgo(ngo)}
                      chatBusy={chatBusyId === ngo.id}
                      showChat={portalMode === 'community'}
                    />
                  ))}

                  {canLoadMore && (
                    <button
                      type="button"
                      className={styles.loadMoreBtn}
                      onClick={handleLoadMore}
                      disabled={loadingMore}
                      data-testid="ngo-load-more-btn"
                    >
                      {loadingMore ? (
                        <>
                          <Loader2 size={15} className={styles.searchSpinner} /> Loading more NGOs...
                        </>
                      ) : (
                        <>
                          Load More NGOs <ArrowRight size={15} />
                        </>
                      )}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Right Panel: Large Interactive Integrated Map */}
          <div className={styles.mapCol} ref={mapSectionRef}>
            <IntegratedNGOMap
              ngos={ngos}
              selectedId={selectedId}
              onSelectNgo={handleSelectFromMap}
              onViewDetails={openDetails}
              onRequestSupport={handleRequestSupport}
              userCoords={userCoords}
              referenceCoords={effectiveCoords}
              radiusKm={radiusKm}
              onRequestUserLocation={requestUserLocation}
              locatingUser={locPermission === 'requesting'}
              onSearchThisArea={handleSearchThisArea}
              height="calc(100vh - 185px)"
            />
            <div className={styles.mapLegend} data-testid="ngo-map-legend">
              <span>
                <span className={styles.dot} style={{ background: '#2563EB' }} /> Your Location
              </span>
              <span>
                <span className={styles.dot} style={{ background: '#194D3A' }} /> ShareBite Verified NGO
              </span>
              <span>
                <span className={styles.dot} style={{ background: '#F45100' }} /> Publicly Listed NGO
              </span>
              <span>
                <span className={styles.dot} style={{ background: '#6B7280' }} /> Unavailable Registered NGO
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (embeddedInShell) {
    return pageBody;
  }

  return (
    <div className={styles.publicShell}>
      <Navbar />
      <main className={styles.publicMain}>{pageBody}</main>
      <Footer />
    </div>
  );
}
