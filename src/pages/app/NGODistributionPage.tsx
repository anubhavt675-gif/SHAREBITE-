import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Share2,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { format } from 'date-fns';
import { useAuth } from '../../context/AuthContext';
import { NGOOperationsService, type NGOVolunteer } from '../../services/ngoOperations';
import { NGOPortalApi } from '../../services/ngoPortalApi';
import type { FoodDistributionEvent, InventoryBatch } from '../../types';
import styles from './NGOPortalSubpages.module.css';

export default function NGODistributionPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const userId = user?.id;

  const [batches, setBatches] = useState<InventoryBatch[]>([]);
  const [events, setEvents] = useState<FoodDistributionEvent[]>([]);
  const [volunteers, setVolunteers] = useState<NGOVolunteer[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Form states
  const [selectedBatchId, setSelectedBatchId] = useState(searchParams.get('batchId') || '');
  const [quantity, setQuantity] = useState('10');
  const [peopleServed, setPeopleServed] = useState('10');
  const [method, setMethod] = useState('shelter_meal');
  const [locationText, setLocationText] = useState(user?.location?.address || '');
  const [volunteerId, setVolunteerId] = useState('');
  const [notes, setNotes] = useState('');

  const loadData = useCallback(
    async (silent = false) => {
      if (!userId) return;
      if (!silent) setLoading(true);
      try {
        const [inv, ev, volRes] = await Promise.all([
          NGOPortalApi.getInventoryBatches(userId),
          NGOPortalApi.getDistributionEvents(userId),
          NGOOperationsService.getVolunteers(userId),
        ]);
        const eligible = inv.filter(
          (b) =>
            ['available', 'partially_distributed', 'expiring_soon'].includes(b.inventoryStatus) &&
            b.quantityRemaining > 0
        );
        setBatches(inv);
        setEvents(ev);
        setVolunteers((volRes.volunteers || []).filter((v) => v.isActive !== false));
        setSelectedBatchId((prev) => {
          if (prev && eligible.some((b) => b.id === prev)) return prev;
          return eligible[0]?.id || '';
        });
      } catch (e: any) {
        if (!silent) setBanner({ kind: 'err', text: e?.message || 'Unable to load distribution workspace.' });
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [userId]
  );

  const loadRef = useRef(loadData);
  useEffect(() => {
    loadRef.current = loadData;
  }, [loadData]);

  useEffect(() => {
    loadRef.current(false);
    if (!userId) return;
    const sub = NGOPortalApi.subscribeToExtendedNgoTables(userId, () => loadRef.current(true));
    return () => sub.unsubscribe();
  }, [userId]);

  const eligibleBatches = useMemo(
    () =>
      batches.filter(
        (b) =>
          ['available', 'partially_distributed', 'expiring_soon'].includes(b.inventoryStatus) &&
          b.quantityRemaining > 0
      ),
    [batches]
  );

  const selectedBatch = eligibleBatches.find((b) => b.id === selectedBatchId) || null;

  useEffect(() => {
    if (selectedBatch) {
      const defQty = Math.min(selectedBatch.quantityRemaining, 25);
      setQuantity(String(defQty));
      setPeopleServed(String(Math.round(defQty)));
    }
  }, [selectedBatchId, selectedBatch?.quantityRemaining]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBatch || submitting) return;
    const qtyNum = Number(quantity);
    const peopleNum = Number(peopleServed);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setBanner({ kind: 'err', text: 'Enter a positive quantity to distribute.' });
      return;
    }
    if (qtyNum > selectedBatch.quantityRemaining) {
      setBanner({
        kind: 'err',
        text: `Requested quantity (${qtyNum}) exceeds remaining safe stock (${selectedBatch.quantityRemaining}).`,
      });
      return;
    }

    setSubmitting(true);
    setBanner(null);
    try {
      const res = await NGOPortalApi.recordBatchDistribution({
        distributionRecordId: selectedBatch.id,
        quantityToDistribute: qtyNum,
        peopleServed: Math.max(0, Math.round(peopleNum || qtyNum)),
        distributionMethod: method,
        distributionLocation: locationText.trim() || undefined,
        volunteerId: volunteerId || null,
        notes: notes.trim() || undefined,
      });
      setBanner({
        kind: 'ok',
        text: `Logged distribution of ${qtyNum} ${selectedBatch.quantityUnit} from ${selectedBatch.batchCode}. Remaining stock: ${res.quantity_remaining}.`,
      });
      setNotes('');
      await loadData(true);
    } catch (err: any) {
      setBanner({ kind: 'err', text: err?.message || 'Could not record food distribution.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.headerRow}>
        <div className={styles.titleBlock}>
          <h1>Food Distribution</h1>
          <p>
            Log community food distributions from verified inventory batches. Remaining stock updates atomically and blocks over-distribution or expired food.
          </p>
        </div>
        <Link to="/ngo/inventory" className={styles.outlineBtn}>
          View Full FEFO Inventory
        </Link>
      </header>

      {banner && (
        <div className={banner.kind === 'ok' ? styles.bannerOk : styles.bannerErr}>
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: 700 }}
          >
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className={styles.emptyPanel}>
          <Loader2 size={28} className="animate-spin" style={{ color: '#ea580c', margin: '0 auto 10px' }} />
          <p>Loading distributable food stock...</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 1fr) minmax(0, 1.35fr)', gap: 18 }}>
          {/* Distribution Logging Form */}
          <form className={styles.formCard} onSubmit={handleSubmit} data-testid="ngo-distribution-form">
            <h2 style={{ margin: '0 0 14px', fontSize: 17, color: '#192538', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Share2 size={18} color="#ea580c" /> Record Food Distribution
            </h2>

            {eligibleBatches.length === 0 ? (
              <div className={styles.emptyPanel} style={{ padding: '24px 16px' }}>
                <p style={{ margin: 0 }}>
                  No verified unexpired inventory batches have remaining stock right now. Complete Safety Verification in Active Collections first.
                </p>
                <Link to="/ngo/collections" className={styles.primaryBtn} style={{ marginTop: 12 }}>
                  Go to Collections
                </Link>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Select Inventory Batch (FEFO Order)</label>
                  <select
                    className={styles.select}
                    value={selectedBatchId}
                    onChange={(e) => setSelectedBatchId(e.target.value)}
                    data-testid="distribution-batch-select"
                  >
                    {eligibleBatches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.batchCode} · {b.foodName} ({b.quantityRemaining} {b.quantityUnit} left)
                      </option>
                    ))}
                  </select>
                </div>

                <div className={styles.formGrid}>
                  <div className={styles.field}>
                    <label className={styles.fieldLabel}>
                      Quantity ({selectedBatch?.quantityUnit || 'servings'})
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      max={selectedBatch?.quantityRemaining || 10000}
                      step="any"
                      className={styles.input}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      required
                      data-testid="distribution-quantity-input"
                    />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.fieldLabel}>People Served</label>
                    <input
                      type="number"
                      min={0}
                      className={styles.input}
                      value={peopleServed}
                      onChange={(e) => setPeopleServed(e.target.value)}
                      required
                      data-testid="distribution-people-input"
                    />
                  </div>
                </div>

                <div className={styles.formGrid}>
                  <div className={styles.field}>
                    <label className={styles.fieldLabel}>Distribution Channel</label>
                    <select className={styles.select} value={method} onChange={(e) => setMethod(e.target.value)}>
                      <option value="shelter_meal">Shelter Meal Service</option>
                      <option value="community_kitchen">Community Kitchen</option>
                      <option value="mobile_van">Mobile Van Outreach</option>
                      <option value="food_packets">Packed Parcel Drive</option>
                      <option value="direct">Direct Counter Distribution</option>
                    </select>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.fieldLabel}>Responsible Volunteer</label>
                    <select
                      className={styles.select}
                      value={volunteerId}
                      onChange={(e) => setVolunteerId(e.target.value)}
                    >
                      <option value="">NGO Staff (Unassigned)</option>
                      {volunteers.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Distribution Location / Ward</label>
                  <input
                    className={styles.input}
                    placeholder="e.g. Sector 14 Community Kitchen, Gurgaon"
                    value={locationText}
                    onChange={(e) => setLocationText(e.target.value)}
                  />
                </div>

                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Aggregate Notes (No Personal Beneficiary Data)</label>
                  <textarea
                    rows={2}
                    className={styles.textarea}
                    placeholder="Aggregate community distribution notes only (do not record Aadhaar, phones, or personal names)"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#15803d', background: '#f0fdf4', padding: '7px 10px', borderRadius: 8 }}>
                  <ShieldCheck size={14} />
                  <span>Privacy First: ShareBite tracks aggregate meals and people served without storing beneficiary PII.</span>
                </div>

                <button
                  type="submit"
                  className={styles.primaryBtn}
                  disabled={submitting}
                  data-testid="submit-distribution-btn"
                >
                  {submitting ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                  Save Distribution Record
                </button>
              </div>
            )}
          </form>

          {/* Auditable Distribution History */}
          <div className={styles.formCard} style={{ padding: 18 }}>
            <h2 style={{ margin: '0 0 14px', fontSize: 17, color: '#192538', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Users size={18} color="#16a34a" /> Distribution Event Ledger ({events.length})
            </h2>

            {events.length === 0 ? (
              <div className={styles.emptyPanel} style={{ padding: '28px 16px' }}>
                <p style={{ margin: 0 }}>No distribution events recorded yet. Saved entries appear here in real time.</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 540, overflowY: 'auto' }}>
                {events.map((ev) => (
                  <div
                    key={ev.id}
                    style={{
                      border: '1px solid #f1e4d3',
                      borderRadius: 12,
                      padding: '11px 14px',
                      background: '#fffcf9',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <strong style={{ color: '#192538', fontSize: 14 }}>
                        {ev.foodName || 'Rescued Food'}{' '}
                        <span style={{ color: '#9a3412', fontSize: 12 }}>({ev.batchCode || 'Batch'})</span>
                      </strong>
                      <span className={`${styles.pill} ${styles.pillGreen}`}>
                        +{ev.peopleServed} fed
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, color: '#475569' }}>
                      <strong>{ev.quantityDistributed} {ev.quantityUnit}</strong> via{' '}
                      {ev.distributionMethod.replace(/_/g, ' ')}
                      {ev.volunteerName ? ` · Volunteer: ${ev.volunteerName}` : ''}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#64748b' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <MapPin size={11} /> {ev.distributionLocation || 'Main Center'}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Clock size={11} /> {format(new Date(ev.distributedAt), 'dd MMM, p')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
