import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  HeartHandshake, ShieldCheck, MessageSquare, X, CheckCircle2,
  AlertCircle, Loader2, Edit3, Trash2, MapPin, Phone,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { CommunityPortalService } from '../../services/communityPortal';
import type { CommunityFoodRequest, VerifiedNGODirectoryItem } from '../../types';
import styles from './CommunityPortal.module.css';

const LIFECYCLE_STEPS: Array<{ key: CommunityFoodRequest['status']; label: string }> = [
  { key: 'submitted', label: 'Submitted' },
  { key: 'under_review', label: 'Under Review' },
  { key: 'accepted_by_ngo', label: 'Accepted by NGO' },
  { key: 'food_arranged', label: 'Food Arranged' },
  { key: 'fulfilled', label: 'Fulfilled' },
];

export default function CommunityRequestFoodPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const userId = user?.id || '';
  const presetNgoId = searchParams.get('ngoId') || '';

  const [requests, setRequests] = useState<CommunityFoodRequest[]>([]);
  const [ngos, setNgos] = useState<VerifiedNGODirectoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create form state
  const [peopleCount, setPeopleCount] = useState(4);
  const [dietaryPreference, setDietaryPreference] = useState('veg');
  const [urgencyLevel, setUrgencyLevel] = useState('medium');
  const [deliveryOrPickup, setDeliveryOrPickup] = useState('either');
  const [city, setCity] = useState(user?.location?.city || '');
  const [areaLocality, setAreaLocality] = useState('');
  const [privateAddress, setPrivateAddress] = useState('');
  const [contactPhone, setContactPhone] = useState(user?.phone || '');
  const [preferredNgoId, setPreferredNgoId] = useState(presetNgoId);
  const [neededBy, setNeededBy] = useState('');
  const [notes, setNotes] = useState('');

  // Inline Edit modal
  const [editingReq, setEditingReq] = useState<CommunityFoodRequest | null>(null);
  const [editPeople, setEditPeople] = useState(4);
  const [editUrgency, setEditUrgency] = useState('medium');
  const [editArea, setEditArea] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const loadData = useCallback(async (silent = false) => {
    if (!userId) return;
    if (!silent) setLoading(true);
    try {
      const [reqList, ngoList] = await Promise.all([
        CommunityPortalService.getMyFoodRequests(userId),
        CommunityPortalService.getVerifiedNgosDirectory({ onlyVerified: false }),
      ]);
      setRequests(reqList);
      setNgos(ngoList);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    loadData(false);
    if (!userId) return;
    const sub = CommunityPortalService.subscribeToCommunityUpdates(userId, () => loadData(true));
    return () => sub.unsubscribe();
  }, [userId, loadData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!city.trim() || !areaLocality.trim()) {
      setFeedback({ type: 'err', text: 'Please provide both city and general locality/area so nearby NGOs can respond.' });
      return;
    }

    setSubmitting(true);
    try {
      const created = await CommunityPortalService.createFoodRequest({
        peopleCount: Math.max(1, Math.min(500, peopleCount)),
        dietaryPreference,
        urgencyLevel,
        deliveryOrPickup,
        city: city.trim(),
        areaLocality: areaLocality.trim(),
        privateAddress: privateAddress.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined,
        neededBy: neededBy ? new Date(neededBy).toISOString() : undefined,
        notes: notes.trim() || undefined,
        preferredNgoId: preferredNgoId || null,
      });

      setRequests((prev) => [created, ...prev]);
      setNotes('');
      setPrivateAddress('');
      setFeedback({
        type: 'ok',
        text: 'Your food support request has been submitted privately. Nearby verified NGOs have been notified.',
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Unable to submit food support request.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRequest = async (req: CommunityFoodRequest) => {
    setBusyId(req.id);
    setFeedback(null);
    try {
      const updated = await CommunityPortalService.updateMyFoodRequest(req.id, 'cancel');
      setRequests((prev) => prev.map((r) => (r.id === req.id ? updated : r)));
      setFeedback({ type: 'ok', text: 'Support request cancelled.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Could not cancel request.' });
    } finally {
      setBusyId(null);
    }
  };

  const openEditModal = (req: CommunityFoodRequest) => {
    setEditingReq(req);
    setEditPeople(req.peopleCount);
    setEditUrgency(req.urgencyLevel);
    setEditArea(req.areaLocality);
    setEditNotes(req.notes || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReq) return;
    setBusyId(editingReq.id);
    setFeedback(null);
    try {
      const updated = await CommunityPortalService.updateMyFoodRequest(editingReq.id, 'edit', {
        peopleCount: editPeople,
        urgencyLevel: editUrgency,
        areaLocality: editArea,
        notes: editNotes,
      });
      setRequests((prev) => prev.map((r) => (r.id === editingReq.id ? updated : r)));
      setEditingReq(null);
      setFeedback({ type: 'ok', text: 'Food support request updated.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Could not update request.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleMessageNgo = async (req: CommunityFoodRequest) => {
    if (!req.assignedNgoId) return;
    setBusyId(req.id);
    try {
      const convId = await CommunityPortalService.openSupportConversation(req.assignedNgoId, req.id);
      navigate(`/chat/${convId}`);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Unable to open chat with NGO.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.pageTitle}>Request Food Support</h1>
          <p className={styles.pageSub}>Submit confidential food assistance requests directly to verified ShareBite NGOs.</p>
        </div>
      </div>

      {feedback && (
        <div className={feedback.type === 'ok' ? styles.alertOk : styles.alertErr}>
          {feedback.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className={styles.splitGrid}>
        {/* Request Form */}
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>
            <HeartHandshake size={18} color="#F45100" /> New Food Assistance Request
          </h2>

          <div className={styles.privacyNote} style={{ marginBottom: 14 }}>
            <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <strong>Privacy Protection:</strong> Your exact street address and phone number are never shown publicly. Only verified accepting NGOs can view delivery details.
            </span>
          </div>

          <form onSubmit={handleSubmit} className={styles.form}>
            <div className={styles.formRow2}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="req-people">Number of People</label>
                <input
                  id="req-people"
                  type="number"
                  min={1}
                  max={500}
                  value={peopleCount}
                  onChange={(e) => setPeopleCount(Number(e.target.value))}
                  className={styles.input}
                  required
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="req-diet">Dietary Preference</label>
                <select
                  id="req-diet"
                  value={dietaryPreference}
                  onChange={(e) => setDietaryPreference(e.target.value)}
                  className={styles.select}
                >
                  <option value="veg">Vegetarian</option>
                  <option value="vegan">Vegan</option>
                  <option value="non_veg">Non-Vegetarian</option>
                  <option value="halal">Halal</option>
                  <option value="any">Any Balanced Meal</option>
                </select>
              </div>
            </div>

            <div className={styles.formRow2}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="req-urgency">Urgency Level</label>
                <select
                  id="req-urgency"
                  value={urgencyLevel}
                  onChange={(e) => setUrgencyLevel(e.target.value)}
                  className={styles.select}
                >
                  <option value="low">Low (Within 24–48 hrs)</option>
                  <option value="medium">Medium (Today)</option>
                  <option value="high">High (Urgent Meal Needed)</option>
                  <option value="critical">Critical (Immediate Relief)</option>
                </select>
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="req-method">Delivery or Pickup</label>
                <select
                  id="req-method"
                  value={deliveryOrPickup}
                  onChange={(e) => setDeliveryOrPickup(e.target.value)}
                  className={styles.select}
                >
                  <option value="either">Either Delivery or Pickup</option>
                  <option value="delivery">Delivery Preferred</option>
                  <option value="pickup">Self Pickup from NGO Center</option>
                </select>
              </div>
            </div>

            <div className={styles.formRow2}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="req-city">City</label>
                <input
                  id="req-city"
                  type="text"
                  placeholder="e.g. Gurugram, Delhi, Mumbai"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className={styles.input}
                  required
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="req-area">Locality / Area</label>
                <input
                  id="req-area"
                  type="text"
                  placeholder="e.g. Sector 57, Near Community Park"
                  value={areaLocality}
                  onChange={(e) => setAreaLocality(e.target.value)}
                  className={styles.input}
                  required
                />
              </div>
            </div>

            <div className={styles.formRow2}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="req-address">Exact Address (Private)</label>
                <input
                  id="req-address"
                  type="text"
                  placeholder="House/Flat no. (shared only with accepting NGO)"
                  value={privateAddress}
                  onChange={(e) => setPrivateAddress(e.target.value)}
                  className={styles.input}
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="req-phone">Contact Phone (Optional &amp; Private)</label>
                <input
                  id="req-phone"
                  type="tel"
                  placeholder="10-digit mobile number"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className={styles.input}
                />
              </div>
            </div>

            <div className={styles.formRow2}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="req-ngo">Preferred Verified NGO (Optional)</label>
                <select
                  id="req-ngo"
                  value={preferredNgoId}
                  onChange={(e) => setPreferredNgoId(e.target.value)}
                  className={styles.select}
                >
                  <option value="">Broadcast to Verified NGOs Nearby</option>
                  {ngos.map((ngo) => (
                    <option key={ngo.id} value={ngo.id}>
                      {ngo.organizationName} {ngo.city ? `(${ngo.city})` : ''} {ngo.isVerified ? '✓' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="req-neededby">Preferred Meal Time (Optional)</label>
                <input
                  id="req-neededby"
                  type="datetime-local"
                  value={neededBy}
                  onChange={(e) => setNeededBy(e.target.value)}
                  className={styles.input}
                />
              </div>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="req-notes">Additional Notes / Special Needs</label>
              <textarea
                id="req-notes"
                rows={3}
                placeholder="e.g. Elderly family members, child meals, allergy details..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={styles.textarea}
              />
            </div>

            <button type="submit" disabled={submitting} className={styles.primaryBtn}>
              {submitting ? <Loader2 size={16} className="animate-spin" /> : <HeartHandshake size={16} />}
              {submitting ? 'Submitting Request...' : 'Submit Confidential Support Request'}
            </button>
          </form>
        </section>

        {/* Live Requests Tracker */}
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>
            My Food Support Requests ({requests.length})
          </h2>

          {loading ? (
            <p className={styles.pageSub}>Loading your requests...</p>
          ) : requests.length === 0 ? (
            <div className={styles.itemCard}>
              <p style={{ margin: 0, fontSize: 13.5, color: '#4B5563' }}>
                No support requests submitted yet. Use the form on the left to submit a request.
              </p>
            </div>
          ) : (
            <div className={styles.itemList}>
              {requests.map((req) => {
                const currentIdx = LIFECYCLE_STEPS.findIndex((s) => s.key === req.status);
                const isTerminalNonFlow = ['cancelled', 'declined', 'expired'].includes(req.status);
                const canModify = ['submitted', 'under_review'].includes(req.status);

                return (
                  <div key={req.id} className={styles.itemCard} data-testid={`community-request-${req.id}`}>
                    <div className={styles.itemTop}>
                      <div>
                        <strong style={{ fontSize: 15, color: '#194D3A' }}>
                          {req.peopleCount} Servings · {req.dietaryPreference.toUpperCase()}
                        </strong>
                        <div style={{ fontSize: 12.5, color: '#6B7280', marginTop: 3, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            <MapPin size={12} /> {req.areaLocality}, {req.city}
                          </span>
                          <span>·</span>
                          <span>{req.deliveryOrPickup}</span>
                          <span>·</span>
                          <span style={{ textTransform: 'capitalize' }}>{req.urgencyLevel} urgency</span>
                        </div>
                      </div>
                      <span
                        className={`${styles.badge} ${
                          isTerminalNonFlow ? styles.badgeRed : req.status === 'fulfilled' ? styles.badgeGreen : styles.badgeOrange
                        }`}
                      >
                        {req.status.replace(/_/g, ' ')}
                      </span>
                    </div>

                    {/* Lifecycle Stepper */}
                    {!isTerminalNonFlow && (
                      <div className={styles.stepper}>
                        {LIFECYCLE_STEPS.map((st, idx) => {
                          const done = currentIdx > idx || req.status === 'fulfilled';
                          const current = currentIdx === idx && req.status !== 'fulfilled';
                          return (
                            <span
                              key={st.key}
                              className={`${styles.stepDot} ${done ? styles.stepDotDone : ''} ${current ? styles.stepDotCurrent : ''}`}
                            >
                              {done ? '✓ ' : ''}{st.label}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {req.assignedNgoName && (
                      <div style={{ fontSize: 12.5, color: '#194D3A' }}>
                        Partner NGO: <strong>{req.assignedNgoName}</strong>
                        {req.fulfillmentMethod ? ` (${req.fulfillmentMethod.replace(/_/g, ' ')})` : ''}
                      </div>
                    )}

                    {req.ngoResponseNotes && (
                      <div style={{ fontSize: 12.5, background: '#FFFFFF', border: '1px solid #EAE3D7', borderRadius: 10, padding: '8px 10px', color: '#374151' }}>
                        <strong>NGO Update:</strong> {req.ngoResponseNotes}
                      </div>
                    )}

                    {req.contactPhone && (
                      <div style={{ fontSize: 12, color: '#6B7280', display: 'flex', alignItems: 'center', gap: 5 }}>
                        <Phone size={12} /> Private contact provided
                      </div>
                    )}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 2 }}>
                      {canModify && (
                        <>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            onClick={() => openEditModal(req)}
                            disabled={busyId === req.id}
                          >
                            <Edit3 size={13} /> Edit
                          </button>
                          <button
                            type="button"
                            className={styles.dangerBtn}
                            onClick={() => handleCancelRequest(req)}
                            disabled={busyId === req.id}
                          >
                            <Trash2 size={13} /> Cancel Request
                          </button>
                        </>
                      )}

                      {req.assignedNgoId && !isTerminalNonFlow && (
                        <button
                          type="button"
                          className={styles.primaryBtn}
                          onClick={() => handleMessageNgo(req)}
                          disabled={busyId === req.id}
                        >
                          <MessageSquare size={14} /> Message NGO
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Edit Request Modal */}
      {editingReq && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 60,
          }}
        >
          <form onSubmit={handleSaveEdit} className={styles.card} style={{ maxWidth: 440, width: '100%' }}>
            <div className={styles.headerRow} style={{ marginBottom: 12 }}>
              <h3 className={styles.cardTitle} style={{ margin: 0 }}>Edit Food Support Request</h3>
              <button type="button" onClick={() => setEditingReq(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <div className={styles.form}>
              <div className={styles.field}>
                <label className={styles.label}>Number of People</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={editPeople}
                  onChange={(e) => setEditPeople(Number(e.target.value))}
                  className={styles.input}
                />
              </div>
              <div className={styles.field}>
                <label className={styles.label}>Urgency Level</label>
                <select value={editUrgency} onChange={(e) => setEditUrgency(e.target.value)} className={styles.select}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div className={styles.field}>
                <label className={styles.label}>Locality / Area</label>
                <input
                  type="text"
                  value={editArea}
                  onChange={(e) => setEditArea(e.target.value)}
                  className={styles.input}
                />
              </div>
              <div className={styles.field}>
                <label className={styles.label}>Notes</label>
                <textarea rows={3} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className={styles.textarea} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className={styles.secondaryBtn} onClick={() => setEditingReq(null)}>Cancel</button>
                <button type="submit" className={styles.primaryBtn} disabled={busyId === editingReq.id}>
                  {busyId === editingReq.id ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
