import { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Package, Truck, CheckCircle, X, MapPin, Clock,
  Users, Loader2, RefreshCw, ChevronDown, ChevronUp,
  ShieldCheck, PieChart, MessageSquare, LocateFixed, Navigation,
  QrCode, UserPlus
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ClaimsService, type NgoClaim, type DistributionRecord } from '../../services/claims';
import { NGOService } from '../../services/ngo';
import { NGOOperationsService, type NGOVolunteer } from '../../services/ngoOperations';
import { NGOPortalApi } from '../../services/ngoPortalApi';
import type { SafetyDecision } from '../../types';
import HandoverQrModal from '../../components/ngo/HandoverQrModal';
import { LocationService } from '../../services/location';
import { ChatService } from '../../services/chat';
import LiveTrackingMap from '../../components/map/LiveTrackingMap';
import { formatDistanceToNow } from 'date-fns';
import styles from './NGOClaimsDashboard.module.css';

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  pickup_scheduled: 'Pickup Scheduled',
  awaiting_rider: 'Awaiting Rider',
  rider_assigned: 'Rider Assigned',
  pickup_in_progress: 'Pickup in Progress',
  food_collected: 'Food Collected',
  in_transit: 'In Transit',
  received: 'Arrived at NGO',
  quality_verified: 'Quality Verified',
  delivered: 'Delivered — Confirm Receipt',
  completed: 'Completed',
  distribution_in_progress: 'Distributing',
  distributed: 'Fully Distributed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  disputed: 'Disputed',
};

interface ReceiptModalProps {
  claim: NgoClaim;
  userId?: string;
  isDirectPickup: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

function ReceiptConfirmModal({ claim, userId, isDirectPickup, onClose, onSuccess }: ReceiptModalProps) {
  const [quantity, setQuantity] = useState(claim.servingsClaimed);
  const [rejectedQuantity, setRejectedQuantity] = useState(0);
  const [conditionNotes, setConditionNotes] = useState('');
  const [safetyConcern, setSafetyConcern] = useState(false);
  const [safetyNotes, setSafetyNotes] = useState('');
  const [packagingCondition, setPackagingCondition] = useState<'intact' | 'minor_wear' | 'damaged'>('intact');
  const [prepVerified, setPrepVerified] = useState(true);
  const [expiryVerified, setExpiryVerified] = useState(true);
  const [storageTransportOk, setStorageTransportOk] = useState(true);
  const [allergensChecked, setAllergensChecked] = useState(true);
  const [visibleContamination, setVisibleContamination] = useState(false);
  const [decision, setDecision] = useState<SafetyDecision>('approved');
  const [storageLocation, setStorageLocation] = useState('Main NGO Receiving Chill Area');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleDecisionChange = (next: SafetyDecision) => {
    setDecision(next);
    if (next === 'rejected' || next === 'quarantined') {
      setSafetyConcern(true);
      if (next === 'rejected') setRejectedQuantity(quantity);
    } else {
      setSafetyConcern(false);
      if (next === 'approved') setRejectedQuantity(0);
    }
  };

  const submit = async () => {
    if (!claim.deliveryTaskId && !claim.id) {
      setError('No claim or delivery reference found');
      return;
    }
    if ((decision === 'rejected' || decision === 'quarantined') && !safetyNotes.trim() && !conditionNotes.trim()) {
      setError('Please provide a reason when quarantining or rejecting food.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const hasSafetyIssue = safetyConcern || visibleContamination || decision === 'rejected' || decision === 'quarantined';
      if (isDirectPickup && userId) {
        await NGOOperationsService.completeDirectCollection({
          claimId: claim.id,
          foodListingId: claim.foodListingId,
          ngoId: userId,
          quantityReceived: quantity,
          conditionNotes: conditionNotes || undefined,
          safetyConcern: hasSafetyIssue,
          safetyNotes: safetyNotes || undefined,
        });
      } else {
        await ClaimsService.confirmNgoReceipt(
          claim.deliveryTaskId,
          quantity,
          conditionNotes || undefined,
          hasSafetyIssue,
          safetyNotes || undefined,
          claim.id
        );
      }

      try {
        await NGOPortalApi.submitFoodSafetyInspection({
          claimId: claim.id,
          taskId: claim.deliveryTaskId || null,
          packagingCondition,
          preparationTimeVerified: prepVerified,
          expiryVerified,
          storageTransportOk,
          allergensChecked,
          visibleContamination,
          verifiedQuantity: quantity,
          rejectedQuantity: decision === 'rejected' ? quantity : rejectedQuantity,
          decision,
          rejectionReason: safetyNotes || undefined,
          inspectionNotes: conditionNotes || undefined,
          storageLocation: storageLocation || undefined,
        });
      } catch (inspErr: any) {
        const msg = String(inspErr?.message || '');
        if (!/PGRST202|Could not find the function|42883/i.test(msg)) {
          throw inspErr;
        }
      }

      onSuccess();
      onClose();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.receiptModal}>
      <div className={styles.receiptModalCard} style={{ maxWidth: 560, maxHeight: '90vh', overflowY: 'auto' }}>
        <button className={styles.modalClose} onClick={onClose}><X size={14} /></button>
        <h3 className={styles.modalTitle}>
          {isDirectPickup ? 'Complete Direct Collection & Safety Check' : 'Acknowledge Receipt & Food Safety Inspection'}
        </h3>
        <p style={{ fontSize: 12.5, color: '#6b7280', marginBottom: 14 }}>
          {isDirectPickup
            ? 'Verify food safety and record collected servings before admitting stock into FEFO Inventory.'
            : 'Verify physical handover & inspect food safety. The rider handles final transit completion separately.'}
        </p>

        <div className={styles.formGrid}>
          <div className={styles.formField}>
            <label className={styles.formLabel}>Quantity Received (servings)</label>
            <input
              className={styles.formInput}
              type="number"
              min={0}
              value={quantity}
              onChange={e => setQuantity(parseFloat(e.target.value) || 0)}
            />
          </div>
          <div className={styles.formField}>
            <label className={styles.formLabel}>Safety Decision</label>
            <select
              className={styles.formInput}
              value={decision}
              onChange={(e) => handleDecisionChange(e.target.value as SafetyDecision)}
              data-testid="safety-decision-select"
            >
              <option value="approved">Approve All for Distribution</option>
              <option value="partially_approved">Partially Approve</option>
              <option value="quarantined">Quarantine (Hold for Review)</option>
              <option value="rejected">Reject Entire Batch (Unsafe)</option>
            </select>
          </div>
        </div>

        {decision === 'partially_approved' && (
          <div className={styles.formGrid}>
            <div className={styles.formField}>
              <label className={styles.formLabel}>Rejected / Discarded Portion</label>
              <input
                className={styles.formInput}
                type="number"
                min={0}
                max={quantity}
                value={rejectedQuantity}
                onChange={e => setRejectedQuantity(parseFloat(e.target.value) || 0)}
              />
            </div>
          </div>
        )}

        <div style={{ background: '#fffaf4', border: '1px solid #f1e4d3', borderRadius: 12, padding: 12, marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: '#9a3412', marginBottom: 8 }}>
            Food Safety Inspection Checklist (Required)
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
            <div className={styles.formField} style={{ marginBottom: 0 }}>
              <label className={styles.formLabel}>Packaging Condition</label>
              <select
                className={styles.formInput}
                value={packagingCondition}
                onChange={(e) => setPackagingCondition(e.target.value as any)}
              >
                <option value="intact">Intact &amp; Sealed</option>
                <option value="minor_wear">Minor External Wear</option>
                <option value="damaged">Damaged / Unsealed</option>
              </select>
            </div>
            <div className={styles.formField} style={{ marginBottom: 0 }}>
              <label className={styles.formLabel}>Storage Location</label>
              <input
                className={styles.formInput}
                value={storageLocation}
                onChange={e => setStorageLocation(e.target.value)}
                placeholder="e.g. Chiller Rack B"
              />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 12, color: '#334155' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={prepVerified} onChange={e => setPrepVerified(e.target.checked)} />
              Prep time verified
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={expiryVerified} onChange={e => setExpiryVerified(e.target.checked)} />
              Within safe expiry window
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={storageTransportOk} onChange={e => setStorageTransportOk(e.target.checked)} />
              Transport temp / storage OK
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={allergensChecked} onChange={e => setAllergensChecked(e.target.checked)} />
              Allergens checked &amp; labeled
            </label>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#b91c1c', marginTop: 8, fontWeight: 700 }}>
            <input
              type="checkbox"
              checked={visibleContamination}
              onChange={e => {
                setVisibleContamination(e.target.checked);
                if (e.target.checked) handleDecisionChange('rejected');
              }}
            />
            Visible spoilage / foreign contamination detected
          </label>
        </div>

        <div className={styles.formField} style={{ marginBottom: 10 }}>
          <label className={styles.formLabel}>Inspection / Condition Notes</label>
          <textarea
            className={styles.formInput}
            value={conditionNotes}
            onChange={e => setConditionNotes(e.target.value)}
            placeholder="Packaging condition, temperature, quality observations..."
            rows={2}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <input
            type="checkbox" id="safety"
            checked={safetyConcern}
            onChange={e => setSafetyConcern(e.target.checked)}
          />
          <label htmlFor="safety" style={{ fontSize: 12.5, color: '#374151' }}>
            Flag safety concern (blocks distribution until reviewed)
          </label>
        </div>

        {(safetyConcern || decision === 'rejected' || decision === 'quarantined') && (
          <div className={styles.safetyWarning} style={{ marginBottom: 10 }}>
            <strong>⚠️ Safety Flag Active</strong>
            Rejected or quarantined batches will NOT enter distributable inventory.
            <textarea
              className={styles.formInput}
              value={safetyNotes}
              onChange={e => setSafetyNotes(e.target.value)}
              placeholder="Explain the safety concern or rejection reason..."
              rows={2}
              style={{ marginTop: 6 }}
            />
          </div>
        )}

        <div style={{ fontSize: 11, color: '#64748b', background: '#f8fafc', padding: '7px 10px', borderRadius: 8, marginBottom: 10 }}>
          Compliance note: Visual checks, QR codes, or automated hints never replace manual human inspection for food freshness and safety.
        </div>

        {error && <div className={styles.errorMsg}>{error}</div>}
        <div className={styles.modalActions}>
          <button className={`${styles.btn} ${styles.btnOutline}`} onClick={onClose}>Cancel</button>
          <button className={`${styles.btn} ${styles.btnSuccess}`} onClick={submit} disabled={loading}>
            {loading ? <Loader2 size={14} /> : <CheckCircle size={14} />} Confirm Receipt
          </button>
        </div>
      </div>
    </div>
  );
}

interface DistributionFormProps {
  record: DistributionRecord;
  onSuccess: () => void;
}

function DistributionForm({ record, onSuccess }: DistributionFormProps) {
  const [quantity, setQuantity] = useState(record.quantityRemaining);
  const [peopleServed, setPeopleServed] = useState<number | ''>('');
  const [method, setMethod] = useState('direct');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const submit = async () => {
    setError('');
    if (quantity <= 0) { setError('Distribution quantity must be positive'); return; }
    if (quantity > record.quantityRemaining) {
      setError(`Cannot distribute ${quantity} — only ${record.quantityRemaining} remaining`);
      return;
    }
    setLoading(true);
    try {
      await ClaimsService.recordDistribution(
        record.id, quantity,
        peopleServed ? Number(peopleServed) : undefined,
        undefined, method, location || undefined, notes || undefined
      );
      setSuccess(`Successfully distributed ${quantity} ${record.quantityUnit}!`);
      onSuccess();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const pct = record.quantityReceived > 0
    ? ((record.quantityDistributed / record.quantityReceived) * 100)
    : 0;

  return (
    <div className={styles.distributionCard}>
      <h4 className={styles.distributionTitle}>
        <PieChart size={16} /> Record Food Distribution
      </h4>

      {/* Progress bar */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#6b7280', marginBottom: 4 }}>
          <span>{record.quantityDistributed} distributed</span>
          <span>{record.quantityRemaining} remaining of {record.quantityReceived} {record.quantityUnit}</span>
        </div>
        <div className={styles.progressBar}>
          <div className={styles.progressFill} style={{ width: `${pct}%` }} />
        </div>
      </div>

      {record.safetyConcern && (
        <div className={styles.safetyWarning} style={{ marginBottom: 12 }}>
          <strong>⚠️ Safety Concern Flagged</strong>
          Distribution is blocked until an administrator reviews this food.
        </div>
      )}

      {!record.safetyConcern && record.quantityRemaining > 0 && (
        <>
          <div className={styles.formGrid}>
            <div className={styles.formField}>
              <label className={styles.formLabel}>Quantity to Distribute ({record.quantityUnit})</label>
              <input
                className={styles.formInput} type="number" min={0} max={record.quantityRemaining}
                value={quantity} onChange={e => setQuantity(parseFloat(e.target.value) || 0)}
              />
            </div>
            <div className={styles.formField}>
              <label className={styles.formLabel}>People Served (est.)</label>
              <input
                className={styles.formInput} type="number" min={0}
                value={peopleServed} onChange={e => setPeopleServed(parseInt(e.target.value) || '')}
                placeholder="Optional"
              />
            </div>
            <div className={styles.formField}>
              <label className={styles.formLabel}>Distribution Method</label>
              <select className={styles.formSelect} value={method} onChange={e => setMethod(e.target.value)}>
                <option value="direct">Direct Handout</option>
                <option value="shelter_meal">Shelter Meal Service</option>
                <option value="community_kitchen">Community Kitchen</option>
                <option value="food_bank">Food Bank Distribution</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className={styles.formField}>
              <label className={styles.formLabel}>Distribution Location</label>
              <input
                className={styles.formInput}
                value={location} onChange={e => setLocation(e.target.value)}
                placeholder="e.g., Main shelter hall"
              />
            </div>
          </div>
          <div className={styles.formField} style={{ marginBottom: 12 }}>
            <label className={styles.formLabel}>Notes</label>
            <textarea
              className={styles.formInput}
              value={notes} onChange={e => setNotes(e.target.value)}
              placeholder="Any relevant notes..."
              rows={2}
            />
          </div>

          {error && <div className={styles.errorMsg}>{error}</div>}
          {success && <div className={styles.successMsg}>{success}</div>}

          <div className={styles.actionsRow}>
            <button className={`${styles.btn} ${styles.btnSuccess}`} onClick={submit} disabled={loading}>
              {loading ? <Loader2 size={14} /> : <Users size={14} />}
              Record Distribution of {quantity} {record.quantityUnit}
            </button>
          </div>
        </>
      )}

      {record.quantityRemaining <= 0 && (
        <div className={styles.successMsg}>
          <CheckCircle size={14} style={{ marginRight: 4 }} />
          All food has been distributed! Total: {record.quantityDistributed} {record.quantityUnit}
          {record.peopleServed ? ` to ${record.peopleServed} people` : ''}
        </div>
      )}
    </div>
  );
}

function ClaimCard({
  claim,
  userId,
  volunteers,
  onRefresh,
}: {
  claim: NgoClaim;
  userId?: string;
  volunteers: NGOVolunteer[];
  onRefresh: () => void;
}) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [selectedVolId, setSelectedVolId] = useState(claim.assignedVolunteerId || '');
  const [assigningVol, setAssigningVol] = useState(false);
  const [advancingStage, setAdvancingStage] = useState(false);
  const [distribution, setDistribution] = useState<DistributionRecord | null>(null);
  const [loadingDist, setLoadingDist] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [capacityConfirmed, setCapacityConfirmed] = useState(false);
  const [confirmingCapacity, setConfirmingCapacity] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [error, setError] = useState('');

  const handleOpenChat = async () => {
    if (!userId) return;
    const recipient = claim.riderUserId || claim.donorId;
    if (!recipient) {
      navigate('/chat');
      return;
    }
    try {
      const conv = await ChatService.getOrCreateDirectConversation(userId, recipient, {
        type: 'delivery',
        relatedListingId: claim.foodListingId,
        relatedTaskId: claim.deliveryTaskId,
        title: claim.foodTitle || 'Food Claim Coordination',
      });
      navigate(`/chat/${conv.id}`);
    } catch {
      navigate('/chat');
    }
  };

  const loadDistribution = useCallback(async () => {
    if (!claim.distributionRecordId) return;
    setLoadingDist(true);
    try {
      const dr = await ClaimsService.getDistributionRecord(claim.distributionRecordId);
      setDistribution(dr);
    } finally {
      setLoadingDist(false);
    }
  }, [claim.distributionRecordId]);

  useEffect(() => {
    if (expanded) loadDistribution();
  }, [expanded, loadDistribution]);

  const handleCancel = async () => {
    if (!window.confirm('Cancel this claim? This will release the food back to the listing.')) return;
    setCancelling(true);
    try {
      await ClaimsService.cancelClaim(claim.id, 'Cancelled by NGO');
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setCancelling(false);
    }
  };

  const handleRequestDelivery = async () => {
    try {
      await ClaimsService.createDeliveryTask(claim.id);
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const isDirectPickup = !claim.deliveryTaskId && claim.collectionMethod === 'direct_ngo_pickup';

  const handleConfirmCapacity = async () => {
    setError('');
    setConfirmingCapacity(true);
    try {
      await NGOOperationsService.confirmIncomingCapacity(claim.id);
      setCapacityConfirmed(true);
      onRefresh();
    } catch (e: any) {
      setError(e?.message || 'Failed to confirm capacity');
    } finally {
      setConfirmingCapacity(false);
    }
  };

  const handleDeclineIncoming = async () => {
    if (!window.confirm('Decline this incoming delivery? ShareBite will automatically look for another nearby eligible NGO.')) {
      return;
    }
    setError('');
    setDeclining(true);
    try {
      await NGOOperationsService.declineIncomingAssignment(claim.id, 'NGO capacity currently unavailable');
      onRefresh();
    } catch (e: any) {
      setError(e?.message || 'Failed to decline incoming delivery');
    } finally {
      setDeclining(false);
    }
  };

  const handleConfirmDirectPickup = async () => {
    setError('');
    setCancelling(true);
    try {
      await ClaimsService.ngoConfirmPickup(claim.id, claim.servingsClaimed);
      onRefresh();
    } catch (e: any) {
      setError(e.message || 'Failed to confirm pickup');
    } finally {
      setCancelling(false);
    }
  };

  const canCancel = ['pending', 'confirmed', 'awaiting_rider', 'pickup_scheduled'].includes(claim.status);
  const canNgoDirectPickup = isDirectPickup && claim.status === 'confirmed';
  const canConfirmCapacity =
    !isDirectPickup &&
    !capacityConfirmed &&
    ['confirmed', 'awaiting_rider', 'rider_assigned', 'pickup_in_progress', 'food_collected', 'in_transit'].includes(claim.status);
  const needsDeliveryTask = (claim.status === 'confirmed' || claim.status === 'awaiting_rider') && !claim.deliveryTaskId;
  const canConfirmReceipt =
    !claim.distributionRecordId &&
    (['delivered', 'food_collected', 'in_transit'].includes(claim.deliveryStatus || '') ||
      (isDirectPickup && ['food_collected', 'confirmed', 'pickup_scheduled', 'received'].includes(claim.status)));
  const canVerifyHandoverQr =
    !claim.distributionRecordId &&
    !['cancelled', 'expired', 'distributed', 'completed'].includes(claim.status);

  const handleAssignVolunteer = async () => {
    if (!selectedVolId) return;
    setError('');
    setAssigningVol(true);
    try {
      await NGOPortalApi.assignVolunteerToClaim(claim.id, selectedVolId);
      onRefresh();
    } catch (e: any) {
      setError(e?.message || 'Unable to assign volunteer');
    } finally {
      setAssigningVol(false);
    }
  };

  const handleAdvanceSelfPickup = async (
    stage: 'pickup_scheduled' | 'food_collected' | 'received'
  ) => {
    setError('');
    setAdvancingStage(true);
    try {
      await NGOPortalApi.advanceSelfPickupStage(claim.id, stage);
      onRefresh();
    } catch (e: any) {
      setError(e?.message || 'Unable to advance self-pickup stage');
    } finally {
      setAdvancingStage(false);
    }
  };
  const deadline = claim.availableUntil
    ? formatDistanceToNow(new Date(claim.availableUntil), { addSuffix: true })
    : '';

  return (
    <div className={styles.claimCard}>
      {showReceiptModal && (
        <ReceiptConfirmModal
          claim={claim}
          userId={userId}
          isDirectPickup={isDirectPickup}
          onClose={() => setShowReceiptModal(false)}
          onSuccess={() => { onRefresh(); setShowReceiptModal(false); }}
        />
      )}
      {showQrModal && (
        <HandoverQrModal
          claim={claim}
          onClose={() => setShowQrModal(false)}
          onVerified={() => { onRefresh(); setShowQrModal(false); }}
        />
      )}

      <div className={styles.claimHeader}>
        {claim.foodImageUrl
          ? <img src={claim.foodImageUrl} alt={claim.foodTitle} className={styles.claimImage} />
          : <div className={styles.claimImageFallback}>🍱</div>
        }
        <div className={styles.claimInfo}>
          <h3 className={styles.claimTitle}>{claim.foodTitle || 'Food Donation'}</h3>
          <div className={styles.claimMeta}>
            {claim.pickupCity && <span><MapPin size={11} /> {claim.pickupCity}</span>}
            {' · '}
            <span><Package size={11} /> {claim.servingsClaimed} servings</span>
            {deadline && <span> · <Clock size={11} /> {deadline}</span>}
          </div>
          {claim.donorName && (
            <div style={{ fontSize: 12, color: '#9ca3af' }}>Donor: {claim.donorName}</div>
          )}
        </div>
        <span className={`${styles.statusBadge} ${styles[`status_${claim.status}`] || styles.status_pending}`}>
          {STATUS_LABELS[claim.status] || claim.status}
        </span>
      </div>

      {/* Info grid */}
      <div className={styles.infoGrid}>
        {claim.riderName && (
          <div className={styles.infoItem}>
            <div className={styles.infoLabel}>Rider</div>
            <div className={styles.infoValue}>{claim.riderName}</div>
          </div>
        )}
        {claim.deliveryStatus && (
          <div className={styles.infoItem}>
            <div className={styles.infoLabel}>Delivery Status</div>
            <div className={styles.infoValue}>{STATUS_LABELS[claim.deliveryStatus] || claim.deliveryStatus}</div>
          </div>
        )}
        {claim.quantityReceived !== undefined && (
          <div className={styles.infoItem}>
            <div className={styles.infoLabel}>Received</div>
            <div className={styles.infoValue}>{claim.quantityReceived} servings</div>
          </div>
        )}
        {claim.quantityRemaining !== undefined && (
          <div className={styles.infoItem}>
            <div className={styles.infoLabel}>Remaining</div>
            <div className={styles.infoValue}>{claim.quantityRemaining} servings</div>
          </div>
        )}
      </div>

      {/* Live Map: either Rider Live Tracking OR Direct NGO Pickup Donor Navigation */}
      {((claim.deliveryTaskId && ['rider_assigned', 'going_to_pickup', 'food_collected', 'in_transit'].includes(claim.deliveryStatus || '')) ||
        (isDirectPickup && ['confirmed', 'food_collected'].includes(claim.status) && claim.pickupLat && claim.pickupLng)) && (
        <LiveTrackingMap
          deliveryTaskId={claim.deliveryTaskId || ''}
          taskStatus={claim.deliveryStatus || claim.status}
          pickupLat={claim.pickupLat}
          pickupLng={claim.pickupLng}
          pickupLabel={claim.pickupAddress || claim.donorName || 'Donor Pickup'}
          dropoffLat={claim.dropoffLat}
          dropoffLng={claim.dropoffLng}
          dropoffLabel={claim.ngoName || 'Your NGO'}
          viewerRole="ngo"
          height={200}
        />
      )}

      {/* Delivery codes — show dropoff code to NGO for verification */}
      {claim.dropoffCode && ['rider_assigned', 'going_to_pickup', 'food_collected', 'in_transit', 'delivered'].includes(claim.deliveryStatus || '') && (
        <div className={`${styles.codeBox} ${styles.codeBoxDropoff}`}>
          <ShieldCheck size={20} color="#1e40af" />
          <div>
            <div className={styles.codeTitle}>Delivery Verification Code (share with rider on arrival):</div>
            <div className={`${styles.codeValue} ${styles.codeDropoffColor}`}>{claim.dropoffCode}</div>
          </div>
        </div>
      )}

      {error && <div className={styles.errorMsg}>{error}</div>}

      <div className={styles.actionsRow}>
        {isDirectPickup && ['confirmed', 'food_collected'].includes(claim.status) && claim.pickupLat && claim.pickupLng && (
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${claim.pickupLat},${claim.pickupLng}`}
            target="_blank"
            rel="noopener noreferrer"
            className={`${styles.btn} ${styles.btnOutline}`}
            style={{ textDecoration: 'none', borderColor: '#ea580c', color: '#ea580c' }}
          >
            <Navigation size={14} /> Navigate to Donor
          </a>
        )}

        {canNgoDirectPickup && (
          <button className={`${styles.btn} ${styles.btnPrimary}`} onClick={handleConfirmDirectPickup} disabled={cancelling}>
            <CheckCircle size={14} /> Confirm Direct Pickup
          </button>
        )}

        {needsDeliveryTask && (
          <button className={`${styles.btn} ${isDirectPickup ? styles.btnOutline : styles.btnPrimary}`} onClick={handleRequestDelivery}>
            <Truck size={14} /> Request Rider
          </button>
        )}

        {canConfirmCapacity && (
          <>
            <button
              className={`${styles.btn} ${styles.btnOutline}`}
              onClick={handleConfirmCapacity}
              disabled={confirmingCapacity || declining}
              data-testid="confirm-capacity-btn"
            >
              {confirmingCapacity ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
              Confirm Capacity
            </button>
            {claim.deliveryTaskId && !['delivered', 'completed'].includes(claim.deliveryStatus || '') && (
              <button
                className={`${styles.btn} ${styles.btnDanger}`}
                onClick={handleDeclineIncoming}
                disabled={declining || confirmingCapacity}
                data-testid="decline-incoming-btn"
              >
                {declining ? <Loader2 size={14} className="animate-spin" /> : <X size={14} />}
                Decline
              </button>
            )}
          </>
        )}

        {capacityConfirmed && !isDirectPickup && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700, color: '#15803d', background: '#dcfce7', padding: '5px 10px', borderRadius: 999 }}>
            <CheckCircle size={12} /> Capacity Confirmed
          </span>
        )}

        {canConfirmReceipt && (
          <button
            className={`${styles.btn} ${styles.btnSuccess}`}
            onClick={() => setShowReceiptModal(true)}
            data-testid={isDirectPickup ? 'complete-direct-collection-btn' : 'acknowledge-receipt-btn'}
          >
            <CheckCircle size={14} />
            {isDirectPickup ? 'Complete Direct Collection' : 'Acknowledge Receipt'}
          </button>
        )}

        {isDirectPickup && claim.status === 'pickup_scheduled' && (
          <button
            className={`${styles.btn} ${styles.btnPrimary}`}
            onClick={() => handleAdvanceSelfPickup('food_collected')}
            disabled={advancingStage}
          >
            <Package size={14} /> Mark Collected
          </button>
        )}

        {isDirectPickup && claim.status === 'food_collected' && (
          <button
            className={`${styles.btn} ${styles.btnOutline}`}
            onClick={() => handleAdvanceSelfPickup('received')}
            disabled={advancingStage}
          >
            <CheckCircle size={14} /> Arrived at NGO
          </button>
        )}

        {canVerifyHandoverQr && (
          <button
            className={`${styles.btn} ${styles.btnOutline}`}
            onClick={() => setShowQrModal(true)}
            data-testid="verify-handover-qr-btn"
          >
            <QrCode size={14} /> Verify QR / OTP
          </button>
        )}

        {isDirectPickup && !claim.distributionRecordId && volunteers.length > 0 && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <select
              value={selectedVolId}
              onChange={(e) => setSelectedVolId(e.target.value)}
              style={{ border: '1px solid #e2d9cc', borderRadius: 8, padding: '5px 8px', fontSize: 12, background: '#fff' }}
              data-testid="claim-volunteer-select"
            >
              <option value="">Assign Volunteer…</option>
              {volunteers.filter((v) => v.isActive !== false).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.fullName}{v.isAvailable ? ' (Free)' : ' (Busy)'}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnOutline}`}
              disabled={!selectedVolId || assigningVol}
              onClick={handleAssignVolunteer}
              data-testid="claim-assign-volunteer-btn"
            >
              <UserPlus size={13} /> {assigningVol ? 'Assigning…' : 'Assign'}
            </button>
          </div>
        )}

        {!['cancelled', 'expired', 'distributed'].includes(claim.status) && (
          <button className={`${styles.btn} ${styles.btnOutline}`} onClick={handleOpenChat}>
            <MessageSquare size={14} /> Chat
          </button>
        )}

        {canCancel && (
          <button className={`${styles.btn} ${styles.btnDanger}`} onClick={handleCancel} disabled={cancelling}>
            <X size={14} /> Cancel Claim
          </button>
        )}

        <button
          className={`${styles.btn} ${styles.btnOutline}`}
          onClick={() => setExpanded(e => !e)}
          style={{ marginLeft: 'auto' }}
        >
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          {expanded ? 'Less' : 'Details & Distribution'}
        </button>
      </div>

      {expanded && (
        <div style={{ marginTop: 16, borderTop: '1px solid #f3f4f6', paddingTop: 16 }}>
          {loadingDist ? (
            <div style={{ textAlign: 'center', padding: 16 }}><Loader2 size={24} style={{ color: '#ea580c' }} /></div>
          ) : distribution ? (
            <DistributionForm record={distribution} onSuccess={() => { onRefresh(); loadDistribution(); }} />
          ) : (
            <div style={{ color: '#9ca3af', fontSize: 14, textAlign: 'center', padding: 16 }}>
              {claim.status === 'delivered' || claim.distributionRecordId
                ? 'Confirm receipt above to start distribution'
                : 'Distribution records will appear here after food is received.'}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function NGOClaimsDashboard() {
  const { user, refreshUser } = useAuth();
  const userId = user?.id;
  const [tab, setTab] = useState<'active' | 'completed' | 'cancelled'>('active');
  const [claims, setClaims] = useState<NgoClaim[]>([]);
  const [volunteers, setVolunteers] = useState<NGOVolunteer[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isAvailable, setIsAvailable] = useState<boolean>(user?.isAvailable ?? true);
  const [serviceRadiusKm, setServiceRadiusKm] = useState<number>(user?.serviceRadiusKm ?? 15);
  const [updatingLocation, setUpdatingLocation] = useState(false);
  const [ngoStatusMsg, setNgoStatusMsg] = useState('');

  useEffect(() => {
    if (user?.isAvailable !== undefined) setIsAvailable(user.isAvailable);
    if (user?.serviceRadiusKm !== undefined) setServiceRadiusKm(user.serviceRadiusKm);
  }, [user?.isAvailable, user?.serviceRadiusKm]);

  const handleToggleAvailability = async () => {
    if (!userId) return;
    const next = !isAvailable;
    setIsAvailable(next);
    const ok = await NGOService.updateAvailability(userId, { isAvailable: next });
    if (ok) {
      setNgoStatusMsg(next ? 'NGO status set to Accepting Donations' : 'NGO status paused');
      refreshUser();
    }
  };

  const handleRadiusChange = async (nextRadius: number) => {
    setServiceRadiusKm(nextRadius);
    if (!userId) return;
    await NGOService.updateAvailability(userId, { serviceRadiusKm: nextRadius });
    setNgoStatusMsg(`Alert radius updated to ${nextRadius} km`);
  };

  const handleUpdateNgoGPS = async () => {
    if (!userId) return;
    setUpdatingLocation(true);
    setNgoStatusMsg('');
    const gps = await LocationService.detectCurrentGPS();
    if (gps.status === 'granted' && gps.latitude !== null && gps.longitude !== null) {
      const rev = await LocationService.reverseGeocode(gps.latitude, gps.longitude);
      await NGOService.updateAvailability(userId, {
        latitude: gps.latitude,
        longitude: gps.longitude,
        address: rev?.address,
        city: rev?.city,
      });
      setNgoStatusMsg(`NGO GPS updated (${gps.latitude.toFixed(4)}, ${gps.longitude.toFixed(4)})`);
      refreshUser();
    } else {
      setNgoStatusMsg(gps.errorMessage || 'Could not detect GPS location.');
    }
    setUpdatingLocation(false);
  };

  const fetchClaims = useCallback(async (isSilent = false) => {
    if (!userId) return;
    if (!isSilent) setLoading(true);
    else setRefreshing(true);

    try {
      const [data, volRes] = await Promise.all([
        ClaimsService.getMyClaims(userId),
        NGOOperationsService.getVolunteers(userId).catch(() => ({ volunteers: [], tableMissing: false })),
      ]);
      setClaims(data);
      setVolunteers(volRes.volunteers || []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [userId]);

  const fetchClaimsRef = useRef(fetchClaims);
  useEffect(() => {
    fetchClaimsRef.current = fetchClaims;
  }, [fetchClaims]);

  useEffect(() => {
    fetchClaimsRef.current(false);
    if (!userId) return;
    const sub = ClaimsService.subscribeToMyClaims(userId, () => {
      fetchClaimsRef.current(true);
    });
    return () => { sub.unsubscribe(); };
  }, [userId]);

  const isClaimDone = (c: NgoClaim) =>
    c.status === 'distributed' ||
    (Boolean(c.distributionRecordId) && ['delivered', 'completed'].includes(c.deliveryStatus || c.status));
  const activeClaims = claims.filter(c => !['cancelled', 'expired'].includes(c.status) && !isClaimDone(c));
  const completedClaims = claims.filter(c => isClaimDone(c));
  const cancelledClaims = claims.filter(c => ['cancelled', 'expired'].includes(c.status));
  const displayClaims = tab === 'active' ? activeClaims : tab === 'completed' ? completedClaims : cancelledClaims;

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>Active Collections & Distribution</h1>
        <p className={styles.pageSubtitle}>Track rider-assisted deliveries, complete direct NGO pickups, and record beneficiary distribution</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 12 }}>
          <button
            type="button"
            className={`${styles.btn} ${isAvailable ? styles.btnSuccess : styles.btnOutline}`}
            onClick={handleToggleAvailability}
          >
            {isAvailable ? 'Accepting Food Donations' : 'Paused (Not Accepting)'}
          </button>
          <select
            aria-label="Service radius"
            value={serviceRadiusKm}
            onChange={(e) => handleRadiusChange(Number(e.target.value))}
            style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 13, background: '#fff' }}
          >
            <option value={5}>Radius: 5 km</option>
            <option value={10}>Radius: 10 km</option>
            <option value={15}>Radius: 15 km</option>
            <option value={20}>Radius: 20 km</option>
            <option value={30}>Radius: 30 km</option>
          </select>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnOutline}`}
            onClick={handleUpdateNgoGPS}
            disabled={updatingLocation}
          >
            {updatingLocation ? <Loader2 size={14} className="animate-spin" /> : <LocateFixed size={14} />}
            Update NGO GPS
          </button>
          {ngoStatusMsg && <span style={{ fontSize: 12, color: '#4b5563' }}>{ngoStatusMsg}</span>}
        </div>
      </div>

      <div className={styles.tabs}>
        <button className={`${styles.tab} ${tab === 'active' ? styles.tabActive : ''}`} onClick={() => setTab('active')}>
          Active {activeClaims.length > 0 && `(${activeClaims.length})`}
        </button>
        <button className={`${styles.tab} ${tab === 'completed' ? styles.tabActive : ''}`} onClick={() => setTab('completed')}>
          Completed {completedClaims.length > 0 && `(${completedClaims.length})`}
        </button>
        <button className={`${styles.tab} ${tab === 'cancelled' ? styles.tabActive : ''}`} onClick={() => setTab('cancelled')}>
          Cancelled/Expired
        </button>
        <button
          style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', padding: '8px', color: '#6b7280' }}
          onClick={() => fetchClaims(false)}
          title="Refresh claims"
        >
          <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: 48 }}><Loader2 size={32} style={{ color: '#ea580c' }} /></div>
      ) : displayClaims.length === 0 ? (
        <div className={styles.emptyState}>
          <div className={styles.emptyIcon}>{tab === 'active' ? '📋' : tab === 'completed' ? '✅' : '❌'}</div>
          <h3 className={styles.emptyTitle}>
            {tab === 'active' ? 'No active claims' : tab === 'completed' ? 'No completed distributions yet' : 'No cancelled claims'}
          </h3>
          <p className={styles.emptyText}>
            {tab === 'active' ? 'Go to Discover to find and claim available food donations.' : ''}
          </p>
        </div>
      ) : (
        displayClaims.map(claim => (
          <ClaimCard key={claim.id} claim={claim} userId={userId} volunteers={volunteers} onRefresh={() => fetchClaims(true)} />
        ))
      )}
    </div>
  );
}
