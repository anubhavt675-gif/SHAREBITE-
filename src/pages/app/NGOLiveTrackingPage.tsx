import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bike,
  Clock,
  Loader2,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { useAuth } from '../../context/AuthContext';
import { ClaimsService, type NgoClaim } from '../../services/claims';
import { ChatService } from '../../services/chat';
import { LocationService } from '../../services/location';
import { NGOOperationsService } from '../../services/ngoOperations';
import LiveTrackingMap from '../../components/map/LiveTrackingMap';
import styles from './NGOPortalSubpages.module.css';

const TERMINAL_STATUSES = new Set(['delivered', 'distributed', 'completed', 'cancelled']);

function formatStepLabel(claim: NgoClaim): string {
  const s = String(claim.deliveryStatus || claim.status || '').toLowerCase();
  if (s === 'awaiting_rider') return 'Awaiting Rider Assignment';
  if (s === 'rider_assigned') return 'Rider Assigned';
  if (s === 'going_to_pickup') return 'Rider Heading to Donor';
  if (s === 'food_collected' || s === 'picked_up') return 'Food Picked Up';
  if (s === 'on_the_way' || s === 'in_transit') return 'In Transit to NGO';
  if (s === 'pickup_scheduled') return 'Self Pickup Scheduled';
  if (s === 'confirmed') return 'Confirmed for Pickup';
  return 'In Progress';
}

export default function NGOLiveTrackingPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const userId = user?.id;

  const [claims, setClaims] = useState<NgoClaim[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [networkState, setNetworkState] = useState<'live' | 'reconnecting' | 'offline'>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'live'
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(new Date().toISOString());

  const loadClaims = useCallback(
    async (silent = false) => {
      if (!userId) return;
      if (!silent) setLoading(true);
      try {
        const all = await ClaimsService.getMyClaims(userId);
        const active = all.filter((c) => {
          const st = String(c.deliveryStatus || c.status || '').toLowerCase();
          return !TERMINAL_STATUSES.has(st);
        });
        setClaims(active);
        setSelectedId((prev) => {
          if (prev && active.some((c) => c.id === prev)) return prev;
          return active.find((c) => Boolean(c.deliveryTaskId))?.id || active[0]?.id || null;
        });
        setLastSyncedAt(new Date().toISOString());
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [userId]
  );

  const loadRef = useRef(loadClaims);
  useEffect(() => {
    loadRef.current = loadClaims;
  }, [loadClaims]);

  useEffect(() => {
    const onOnline = () => {
      setNetworkState('reconnecting');
      loadRef.current(true).finally(() => setNetworkState('live'));
    };
    const onOffline = () => setNetworkState('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    loadRef.current(false);
    if (!userId) return;
    const sub = NGOOperationsService.subscribeToNgoPortal(userId, () => {
      setNetworkState('live');
      loadRef.current(true);
    });
    return () => sub.unsubscribe();
  }, [userId]);

  const selected = claims.find((c) => c.id === selectedId) || claims[0] || null;

  const estimatedDistanceKm =
    selected?.pickupLat != null &&
    selected?.pickupLng != null &&
    selected?.dropoffLat != null &&
    selected?.dropoffLng != null
      ? Number(
          LocationService.calculateDistance(
            selected.pickupLat,
            selected.pickupLng,
            selected.dropoffLat,
            selected.dropoffLng
          ).toFixed(1)
        )
      : null;
  const estimatedEtaMins =
    estimatedDistanceKm != null ? Math.max(5, Math.round(estimatedDistanceKm * 3.2)) : null;

  const handleOpenChat = async (claim: NgoClaim) => {
    if (!userId) return;
    try {
      if (claim.riderUserId) {
        const conv = await ChatService.openDeliveryConversation(userId, claim.riderUserId, {
          relatedTaskId: claim.deliveryTaskId,
          relatedListingId: claim.foodListingId,
          conversationType: 'RIDER_NGO',
          title: claim.foodTitle || 'Rider Delivery Chat',
        });
        navigate(`/chat?conversationId=${conv.id}`);
        return;
      }
      if (claim.donorId) {
        const conv = await ChatService.openDeliveryConversation(userId, claim.donorId, {
          relatedListingId: claim.foodListingId,
          conversationType: 'DONOR_NGO',
          title: claim.foodTitle || 'Donor Collection Chat',
        });
        navigate(`/chat?conversationId=${conv.id}`);
        return;
      }
      navigate('/chat');
    } catch {
      navigate('/chat');
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.headerRow}>
        <div className={styles.titleBlock}>
          <h1>Live Delivery Tracking</h1>
          <p>
            Real-time rider telemetry, route waypoints, ETAs, and collection coordination across active donations.
          </p>
        </div>
        <div className={styles.headerActions}>
          <span
            className={`${styles.pill} ${
              networkState === 'live'
                ? styles.pillGreen
                : networkState === 'reconnecting'
                  ? styles.pillAmber
                  : styles.pillRed
            }`}
          >
            {networkState === 'offline' ? <WifiOff size={12} /> : <Wifi size={12} />}
            {networkState === 'live'
              ? 'Realtime Live'
              : networkState === 'reconnecting'
                ? 'Reconnecting…'
                : 'Offline Mode'}
          </span>
          <button type="button" className={styles.outlineBtn} onClick={() => loadClaims(true)}>
            <RefreshCw size={14} /> Sync Now
          </button>
        </div>
      </header>

      {loading ? (
        <div className={styles.emptyPanel}>
          <Loader2 size={28} className="animate-spin" style={{ color: '#ea580c', margin: '0 auto 10px' }} />
          <p>Connecting to live GPS feed...</p>
        </div>
      ) : claims.length === 0 ? (
        <div className={styles.emptyPanel}>
          <Navigation size={30} color="#ea580c" style={{ margin: '0 auto 10px' }} />
          <h3>No active incoming deliveries right now</h3>
          <p>Claim available food or dispatch a rider to start tracking live collections here.</p>
          <Link to="/ngo/available-food" className={styles.primaryBtn} style={{ marginTop: 12 }}>
            Browse Available Food
          </Link>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(290px, 0.95fr) minmax(0, 1.55fr)', gap: 18 }}>
          {/* Active Collection Switcher */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {claims.map((claim) => {
              const isSel = selected?.id === claim.id;
              return (
                <div
                  key={claim.id}
                  onClick={() => setSelectedId(claim.id)}
                  style={{
                    background: isSel ? '#fff7ed' : '#ffffff',
                    border: `1.5px solid ${isSel ? '#ea580c' : '#f1e4d3'}`,
                    borderRadius: 16,
                    padding: '14px 16px',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ color: '#192538', fontSize: 14.5 }}>
                      {claim.foodTitle || 'Food Collection'}
                    </strong>
                    <span className={`${styles.pill} ${styles.pillOrange}`}>
                      {formatStepLabel(claim)}
                    </span>
                  </div>
                  <div style={{ fontSize: 12.5, color: '#475569' }}>
                    {claim.servingsClaimed} servings ·{' '}
                    {claim.collectionMethod === 'direct_ngo_pickup'
                      ? `Self Pickup${claim.assignedVolunteerName ? ` (${claim.assignedVolunteerName})` : ''}`
                      : claim.riderName
                        ? `Rider: ${claim.riderName}`
                        : 'Awaiting Rider'}
                  </div>
                  {claim.pickupAddress && (
                    <div style={{ fontSize: 12, color: '#64748b', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <MapPin size={12} color="#ea580c" />
                      <span>{claim.pickupAddress}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Live Map + Telemetry Panel */}
          {selected && (
            <div className={styles.formCard} style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 18, color: '#192538' }}>
                    {selected.foodTitle || 'Active Collection'}
                  </h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
                    Status: <strong>{formatStepLabel(selected)}</strong>
                    {estimatedDistanceKm != null ? ` · Distance: ${estimatedDistanceKm} km` : ''}
                    {estimatedEtaMins != null ? ` · Est. ETA: ~${estimatedEtaMins} min` : ''}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {selected.riderPhone && (
                    <a href={`tel:${selected.riderPhone}`} className={styles.outlineBtn}>
                      <Phone size={14} /> Call Rider
                    </a>
                  )}
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => handleOpenChat(selected)}
                  >
                    <MessageSquare size={14} /> Open Chat
                  </button>
                </div>
              </div>

              {selected.deliveryTaskId ? (
                <LiveTrackingMap
                  deliveryTaskId={selected.deliveryTaskId}
                  taskStatus={selected.deliveryStatus || selected.status}
                  pickupLat={selected.pickupLat}
                  pickupLng={selected.pickupLng}
                  pickupLabel={selected.donorName || 'Donor Pickup'}
                  dropoffLat={selected.dropoffLat}
                  dropoffLng={selected.dropoffLng}
                  dropoffLabel={selected.ngoName || 'Your NGO'}
                  viewerRole="ngo"
                  riderName={selected.riderName || 'Assigned Rider'}
                  riderPhone={selected.riderPhone}
                  donorName={selected.donorName || 'Food Donor'}
                  foodTitle={selected.foodTitle}
                  servings={selected.servingsClaimed}
                  height={370}
                  onOpenChat={() => handleOpenChat(selected)}
                />
              ) : (
                <div className={styles.emptyPanel} style={{ padding: '28px 18px' }}>
                  <Bike size={28} color="#ea580c" style={{ margin: '0 auto 8px' }} />
                  <h4 style={{ margin: '0 0 4px', color: '#192538' }}>
                    {selected.collectionMethod === 'direct_ngo_pickup'
                      ? 'Self-Pickup Mission (No External Rider)'
                      : 'Waiting for Delivery Rider Assignment'}
                  </h4>
                  <p style={{ margin: 0 }}>
                    {selected.collectionMethod === 'direct_ngo_pickup'
                      ? `Manage pickup stages for this collection directly in Active Collections. Pickup address: ${selected.pickupAddress || selected.pickupCity || 'Confirmed location'}`
                      : 'Once an online rider accepts this task, live GPS coordinates will stream here automatically.'}
                  </p>
                  <Link to="/ngo/collections" className={styles.primaryBtn} style={{ marginTop: 12 }}>
                    Go to Active Collections
                  </Link>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, fontSize: 12, color: '#64748b' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Clock size={12} /> Last telemetry sync {formatDistanceToNow(new Date(lastSyncedAt), { addSuffix: true })}
                </span>
                <span>Claim Code: <strong>{selected.pickupCode || selected.dropoffCode || '—'}</strong></span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
