import { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MapPin, Clock, Package, Plus, RefreshCw, Loader2, MessageSquare, Trash2, AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ClaimsService } from '../../services/claims';
import { DonationService } from '../../services/donations';
import { ChatService } from '../../services/chat';
import { NotificationsService } from '../../services/notifications';
import LiveTrackingMap from '../../components/map/LiveTrackingMap';
import { formatDistanceToNow } from 'date-fns';
import styles from './DonorDonationsStatus.module.css';

const LIFECYCLE_STEPS = [
  { key: 'available', label: 'Listed & Available' },
  { key: 'claimed', label: 'Claimed / Accepted' },
  { key: 'rider', label: 'Rider Assigned' },
  { key: 'collected', label: 'Food Collected' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'distributed', label: 'Completed' },
];

function getActiveStep(row: any): number {
  const cs = row.claim_status;
  const ds = row.delivery_status;
  const st = row.status;
  if (st === 'completed' || ds === 'completed') return 5;
  if (cs === 'distributed') return 5;
  if (cs === 'delivered' || ds === 'delivered') return 4;
  if (cs === 'food_collected' || ds === 'food_collected' || ds === 'in_transit' || st === 'picked_up') return 3;
  if (cs === 'rider_assigned' || ds === 'rider_assigned' || ds === 'going_to_pickup' || ds === 'arrived_at_pickup') return 2;
  if (cs === 'pending' || cs === 'confirmed' || cs === 'awaiting_rider') return 1;
  return 0;
}

function canDeleteDonation(row: any): boolean {
  const status = String(row.status || '').toLowerCase();
  const deliveryStatus = String(row.delivery_status || '').toLowerCase();
  const claimStatus = String(row.claim_status || '').toLowerCase();

  if (!['available', 'expired', 'cancelled'].includes(status)) {
    return false;
  }
  if (row.assigned_rider_id || row.rider_id || row.rider_user_id || row.rider_name) {
    return false;
  }
  if (row.delivery_task_id && deliveryStatus !== 'cancelled') {
    return false;
  }
  if (claimStatus && !['cancelled', 'expired'].includes(claimStatus)) {
    return false;
  }
  return true;
}

export default function DonorDonationsStatus() {
  const { user } = useAuth();
  const userId = user?.id;
  const navigate = useNavigate();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const inFlightDeleteRef = useRef<Set<string>>(new Set());

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const fetchData = useCallback(async (isSilent = false) => {
    if (!userId) return;
    if (!isSilent) setLoading(true);
    else setRefreshing(true);

    try {
      // Use the donor dashboard view
      const data = await ClaimsService.getDonorDashboardListings(userId);
      // Deduplicate by listing id (view may have multiple rows for multiple claims)
      const seen = new Set<string>();
      const deduped: any[] = [];
      for (const row of data) {
        if (!seen.has(row.id)) {
          seen.add(row.id);
          deduped.push(row);
        }
      }
      setRows(deduped);
    } catch {
      // fallback: use donations service
      const listings = await DonationService.getMyListings(userId);
      setRows(listings.map(l => ({ ...l, id: l.id, title: l.title, status: l.status })));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [userId]);

  const fetchDataRef = useRef(fetchData);
  useEffect(() => {
    fetchDataRef.current = fetchData;
  }, [fetchData]);

  useEffect(() => {
    fetchDataRef.current(false);
    if (!userId) return;
    const sub = ClaimsService.subscribeToDonorListings(userId, () => {
      fetchDataRef.current(true);
    });
    const notifSub = NotificationsService.subscribeToNotifications(userId, (notif) => {
      if (notif?.type === 'food_delivered' || notif?.type === 'delivery_update' || notif?.type === 'ngo_receipt_confirmed') {
        fetchDataRef.current(true);
        if (notif.type === 'food_delivered') {
          showToast('success', notif.body || 'Your donated food has been successfully delivered.');
        }
      }
    });
    return () => {
      sub.unsubscribe();
      notifSub.unsubscribe();
    };
  }, [userId, showToast]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    if (inFlightDeleteRef.current.has(targetId)) return;

    inFlightDeleteRef.current.add(targetId);
    setDeletingId(targetId);
    try {
      await DonationService.deleteListing(targetId);
      setRows((prev) => prev.filter((r) => r.id !== targetId));
      setDeleteTarget(null);
      showToast('success', 'Food donation deleted successfully.');
    } catch (err: any) {
      setDeleteTarget(null);
      showToast('error', err?.message || 'Unable to delete this food donation.');
      fetchDataRef.current(true);
    } finally {
      inFlightDeleteRef.current.delete(targetId);
      setDeletingId(null);
    }
  };

  if (loading) return (
    <div style={{ textAlign: 'center', padding: 64 }}>
      <Loader2 size={32} className="animate-spin" style={{ color: '#ea580c' }} />
    </div>
  );

  const toastBanner = toast ? (
    <div
      role="status"
      className={`${styles.toastBanner} ${toast.kind === 'success' ? styles.toastSuccess : styles.toastError}`}
    >
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        {toast.kind === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
        {toast.text}
      </span>
      <button
        type="button"
        className={styles.toastClose}
        onClick={() => setToast(null)}
        aria-label="Dismiss notification"
      >
        <X size={14} />
      </button>
    </div>
  ) : null;

  if (rows.length === 0) return (
    <div className={styles.page}>
      {toastBanner}
      <div className={styles.emptyState}>
        <div className={styles.emptyIcon}>🍱</div>
        <h2 className={styles.emptyTitle}>No donations yet</h2>
        <p className={styles.emptyText}>Create your first food donation to help communities near you.</p>
        <Link to="/donations/new" className={styles.createBtn}><Plus size={16} /> Create Donation</Link>
      </div>
    </div>
  );

  return (
    <div className={styles.page}>
      {toastBanner}
      <div className={styles.pageHeader}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h1 className={styles.pageTitle}>My Donations</h1>
            <p className={styles.pageSubtitle}>Track your food listings through the full rescue lifecycle</p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              style={{ background: 'none', border: '1px solid #e5e7eb', borderRadius: 8, padding: '6px 10px', cursor: 'pointer' }}
              onClick={() => fetchData(false)}
              title="Refresh listings"
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            </button>
            <Link to="/donations/new" className={styles.createBtn}><Plus size={16} /> New Donation</Link>
          </div>
        </div>
      </div>

      <div className={styles.grid}>
        {rows.map(row => {
          const activeStep = getActiveStep(row);
          const deadline = row.available_until || row.availableUntil;
          const isExpired = deadline && new Date(deadline) < new Date();
          const title = row.title || row.food_title || 'Food Donation';
          const status = row.status || 'available';
          const ds = row.delivery_status;
          const cs = row.claim_status;
          const displayStatus =
            ds === 'completed' || status === 'completed'
              ? 'completed'
              : ds === 'delivered' || cs === 'delivered'
              ? 'delivered'
              : status;
          const isFinished =
            activeStep >= 4 &&
            ['completed', 'delivered', 'distributed'].includes(displayStatus);
          const completedAt = row.delivery_confirmed_at || row.completed_at || row.delivered_at;
          const city = row.city || row.pickup_city;

          return (
            <div key={row.id} className={styles.donationCard}>
              {row.image_url && <img src={row.image_url} alt={title} className={styles.cardImage} />}
              <div className={styles.cardBody}>
                <div className={styles.cardTitleRow}>
                  <h3 className={styles.cardTitle}>{title}</h3>
                  <span className={`${styles.statusBadge} ${styles[`status_${displayStatus}`] || styles.status_available}`}>
                    {displayStatus.replace(/_/g, ' ')}
                  </span>
                </div>

                <div className={styles.cardMeta}>
                  {city && <span className={styles.cardMetaItem}><MapPin size={12} />{city}</span>}
                  <span className={styles.cardMetaItem}>
                    <Package size={12} />
                    {row.servings_claimed || row.servings || row.available_servings || '?'} servings
                  </span>
                  {deadline && (
                    <span className={styles.cardMetaItem}>
                      <Clock size={12} />
                      {isExpired ? 'Expired' : formatDistanceToNow(new Date(deadline), { addSuffix: true })}
                    </span>
                  )}
                  {row.ngo_name && (
                    <span className={styles.claimBadge}>
                      Claimed by {row.ngo_name}
                    </span>
                  )}
                  {row.rider_name && (
                    <span style={{ fontSize: 12, color: '#059669' }}>
                      🚴 {row.rider_name}
                    </span>
                  )}
                </div>

                {/* Handover Code Card for Arriving Rider (Phase 5) */}
                {row.pickup_code && activeStep >= 1 && activeStep <= 2 && (
                  <div style={{
                    background: '#fff7ed',
                    border: '1.5px solid #fed7aa',
                    borderRadius: 8,
                    padding: '8px 12px',
                    margin: '10px 0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}>
                    <div>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#c2410c', textTransform: 'uppercase', letterSpacing: 0.5, display: 'block' }}>
                        Pickup Handover Code
                      </span>
                      <span style={{ fontSize: 12, color: '#7c2d12' }}>Give this code to the arriving rider</span>
                    </div>
                    <span style={{
                      fontFamily: 'monospace',
                      fontSize: 18,
                      fontWeight: 800,
                      color: '#ea580c',
                      letterSpacing: 3,
                      background: '#ffffff',
                      padding: '4px 10px',
                      borderRadius: 6,
                      border: '1px solid #fdba74',
                    }}>
                      {row.pickup_code}
                    </span>
                  </div>
                )}

                {/* Live Tracking Map for active delivery tasks */}
                {row.delivery_task_id && ['rider_assigned', 'going_to_pickup', 'arrived_at_pickup', 'food_collected', 'in_transit'].includes(row.delivery_status) && (
                  <LiveTrackingMap
                    deliveryTaskId={row.delivery_task_id}
                    taskStatus={row.delivery_status}
                    pickupLat={row.latitude}
                    pickupLng={row.longitude}
                    pickupLabel={row.pickup_address || 'Pickup'}
                    dropoffLat={row.dropoff_lat}
                    dropoffLng={row.dropoff_lng}
                    dropoffLabel={row.ngo_name || 'Destination'}
                    viewerRole="donor"
                    riderName={row.rider_name || 'Assigned Rider'}
                    riderPhone={row.rider_phone}
                    assignedAt={row.created_at}
                    height={220}
                  />
                )}

                {/* Lifecycle timeline */}
                <div className={styles.timeline}>
                  {LIFECYCLE_STEPS.map((step, idx) => {
                    const isDone = isFinished ? idx <= activeStep : idx < activeStep;
                    const isActive = idx === activeStep;
                    return (
                      <div key={step.key} className={styles.timelineStep}>
                        <div className={`${styles.timelineDot} ${isDone ? styles.timelineDotDone : isActive ? styles.timelineDotActive : ''}`} />
                        <span className={`${styles.timelineText} ${isDone ? styles.timelineTextDone : isActive ? styles.timelineTextActive : ''}`}>
                          {step.label}
                          {isActive && ' ←'}
                        </span>
                      </div>
                    );
                  })}
                  {isFinished && completedAt && (
                    <div style={{ fontSize: 12, color: '#065f46', fontWeight: 600, marginTop: 6 }}>
                      ✓ Delivered {formatDistanceToNow(new Date(completedAt), { addSuffix: true })} ({new Date(completedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Link to={`/donations/${row.id}`} className={`${styles.btn} ${styles.btnView}`}>
                    View Details
                  </Link>
                  {row.rider_user_id && userId && (
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnView}`}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      onClick={async () => {
                        try {
                          const conv = await ChatService.openDeliveryConversation(userId, row.rider_user_id, {
                            relatedListingId: row.id,
                            relatedTaskId: row.delivery_task_id,
                            title: row.title || 'Pickup Coordination',
                          });
                          navigate(`/chat/${conv.id}`);
                        } catch {
                          navigate('/chat');
                        }
                      }}
                    >
                      <MessageSquare size={13} /> Chat with Rider
                    </button>
                  )}
                  {['available', 'partially_reserved'].includes(status) && (
                    <Link to={`/donations/${row.id}/edit`} className={`${styles.btn} ${styles.btnView}`}>
                      Edit
                    </Link>
                  )}
                  {['available', 'partially_reserved'].includes(status) && (
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnCancel}`}
                      onClick={async () => {
                        if (window.confirm('Cancel this donation?')) {
                          try {
                            await DonationService.cancelListing(row.id);
                            fetchData(true);
                          } catch (err: any) {
                            showToast('error', err?.message || 'Unable to cancel this donation.');
                          }
                        }
                      }}
                    >
                      Cancel
                    </button>
                  )}
                  {canDeleteDonation(row) && (
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnDelete}`}
                      disabled={deletingId === row.id}
                      onClick={() => setDeleteTarget({ id: row.id, title })}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {deleteTarget && (
        <div
          className={styles.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-donation-title"
          onClick={() => {
            if (!deletingId) setDeleteTarget(null);
          }}
        >
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <AlertTriangle size={20} color="#dc2626" />
              <h3 id="delete-donation-title" className={styles.modalTitle}>
                Delete Food Donation
              </h3>
            </div>
            <p className={styles.modalBody}>
              Are you sure you want to delete this food donation? This action cannot be undone.
            </p>
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.modalBtnCancel}
                disabled={Boolean(deletingId)}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.modalBtnDelete}
                disabled={Boolean(deletingId)}
                onClick={handleConfirmDelete}
              >
                {deletingId ? (
                  <>
                    <Loader2 size={14} className="animate-spin" /> Deleting...
                  </>
                ) : (
                  'Delete Donation'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
