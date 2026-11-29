import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  Boxes,
  Clock,
  Loader2,
  MapPin,
  Search,
  Share2,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { useAuth } from '../../context/AuthContext';
import { NGOPortalApi } from '../../services/ngoPortalApi';
import type { InventoryBatch, NGOInventoryStatus } from '../../types';
import styles from './NGOPortalSubpages.module.css';

function getStatusPill(status: NGOInventoryStatus): { label: string; cls: string } {
  switch (status) {
    case 'available':
      return { label: 'Available', cls: styles.pillGreen };
    case 'partially_distributed':
      return { label: 'Partially Distributed', cls: styles.pillBlue };
    case 'expiring_soon':
      return { label: 'Expiring Soon (<6h)', cls: styles.pillAmber };
    case 'expired':
      return { label: 'Expired', cls: styles.pillRed };
    case 'discarded':
      return { label: 'Discarded', cls: styles.pillMuted };
    case 'quarantined':
      return { label: 'Quarantined', cls: styles.pillAmber };
    case 'rejected':
      return { label: 'Rejected', cls: styles.pillRed };
    default:
      return { label: 'Fully Distributed', cls: styles.pillMuted };
  }
}

export default function NGOInventoryPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const userId = user?.id;

  const [batches, setBatches] = useState<InventoryBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>(
    searchParams.get('filter') || 'all'
  );
  const [editingStorageId, setEditingStorageId] = useState<string | null>(null);
  const [storageInput, setStorageInput] = useState('');

  const loadBatches = useCallback(
    async (silent = false) => {
      if (!userId) return;
      if (!silent) setLoading(true);
      try {
        const list = await NGOPortalApi.getInventoryBatches(userId);
        setBatches(list);
      } catch (e: any) {
        if (!silent) setBanner({ kind: 'err', text: e?.message || 'Unable to load food inventory.' });
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [userId]
  );

  const loadRef = useRef(loadBatches);
  useEffect(() => {
    loadRef.current = loadBatches;
  }, [loadBatches]);

  useEffect(() => {
    loadRef.current(false);
    if (!userId) return;
    const sub = NGOPortalApi.subscribeToExtendedNgoTables(userId, () => loadRef.current(true));
    return () => sub.unsubscribe();
  }, [userId]);

  const expiringSoonCount = useMemo(
    () => batches.filter((b) => b.inventoryStatus === 'expiring_soon').length,
    [batches]
  );
  const totalAvailableUnits = useMemo(
    () =>
      batches
        .filter((b) => ['available', 'partially_distributed', 'expiring_soon'].includes(b.inventoryStatus))
        .reduce((acc, b) => acc + b.quantityRemaining, 0),
    [batches]
  );

  const filtered = useMemo(() => {
    return batches.filter((b) => {
      if (statusFilter !== 'all' && b.inventoryStatus !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hit =
          b.foodName.toLowerCase().includes(q) ||
          b.batchCode.toLowerCase().includes(q) ||
          (b.foodCategory || '').toLowerCase().includes(q) ||
          (b.storageLocation || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [batches, statusFilter, search]);

  const handleAction = async (
    batchId: string,
    action: 'discard' | 'quarantine' | 'update_storage' | 'mark_expired',
    storageLocation?: string
  ) => {
    setBusyId(batchId);
    setBanner(null);
    try {
      await NGOPortalApi.manageInventoryBatch(batchId, action, storageLocation);
      setBanner({
        kind: 'ok',
        text:
          action === 'update_storage'
            ? 'Storage location updated.'
            : `Batch updated (${action.replace('_', ' ')}).`,
      });
      setEditingStorageId(null);
      await loadBatches(true);
    } catch (e: any) {
      setBanner({ kind: 'err', text: e?.message || 'Inventory update failed.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.headerRow}>
        <div className={styles.titleBlock}>
          <h1>Food Inventory (FEFO)</h1>
          <p>
            Safety-verified food batches ordered by First-Expiry-First-Out (FEFO) priority. Expired or rejected stock is automatically blocked from distribution.
          </p>
        </div>
        <div className={styles.headerActions}>
          <Link to="/ngo/distribution" className={styles.primaryBtn}>
            <Share2 size={14} /> Distribute Food
          </Link>
        </div>
      </header>

      <section className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>Distributable Stock</div>
          <div className={styles.kpiValue} data-testid="inventory-available-units">
            {totalAvailableUnits}
          </div>
          <div className={styles.kpiSub}>Verified &amp; unexpired units</div>
        </div>
        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>Total Tracked Batches</div>
          <div className={styles.kpiValue}>{batches.length}</div>
          <div className={styles.kpiSub}>Sorted earliest expiry first</div>
        </div>
        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>Expiring Soon (&lt;6h)</div>
          <div className={styles.kpiValue} style={{ color: expiringSoonCount > 0 ? '#b45309' : '#192538' }}>
            {expiringSoonCount}
          </div>
          <div className={styles.kpiSub}>Prioritize immediate distribution</div>
        </div>
      </section>

      {expiringSoonCount > 0 && (
        <div className={styles.bannerWarn}>
          <AlertTriangle size={18} />
          <span>
            <strong>FEFO Alert:</strong> {expiringSoonCount} food batch(es) expire within 6 hours. Distribute them immediately or discard if past safe consumption window.
          </span>
        </div>
      )}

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

      <div className={styles.filterBar}>
        <div className={styles.searchWrap}>
          <Search size={15} color="#94a3b8" />
          <input
            className={styles.searchInput}
            placeholder="Search by batch code, food name, category, or storage bin..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            data-testid="inventory-search-input"
          />
        </div>
        <select
          className={styles.filterSelect}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          data-testid="inventory-status-filter"
        >
          <option value="all">All Batches</option>
          <option value="available">Available</option>
          <option value="expiring_soon">Expiring Soon (&lt;6h)</option>
          <option value="partially_distributed">Partially Distributed</option>
          <option value="fully_distributed">Fully Distributed</option>
          <option value="expired">Expired</option>
          <option value="quarantined">Quarantined</option>
          <option value="discarded">Discarded</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      {loading ? (
        <div className={styles.emptyPanel}>
          <Loader2 size={28} className="animate-spin" style={{ color: '#ea580c', margin: '0 auto 10px' }} />
          <p>Loading FEFO inventory batches...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className={styles.emptyPanel}>
          <Boxes size={30} color="#ea580c" style={{ margin: '0 auto 10px' }} />
          <h3>No inventory batches match this filter</h3>
          <p>Confirm receipt and complete Food Safety Verification in Active Collections to admit stock into inventory.</p>
        </div>
      ) : (
        <div className={styles.cardsGrid}>
          {filtered.map((batch) => {
            const pill = getStatusPill(batch.inventoryStatus);
            const canDistribute =
              ['available', 'partially_distributed', 'expiring_soon'].includes(batch.inventoryStatus) &&
              batch.quantityRemaining > 0;
            const isBusy = busyId === batch.id;

            return (
              <article key={batch.id} className={styles.card} data-testid={`inventory-batch-${batch.id}`}>
                <div className={styles.cardBody}>
                  <div className={styles.cardTitleRow}>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 800, color: '#9a3412', letterSpacing: 0.4 }}>
                        {batch.batchCode} · {batch.foodCategory.toUpperCase()}
                      </div>
                      <h3 className={styles.cardTitle} style={{ marginTop: 2 }}>
                        {batch.foodName}
                      </h3>
                    </div>
                    <span className={`${styles.pill} ${pill.cls}`}>{pill.label}</span>
                  </div>

                  <div className={styles.metaGrid}>
                    <span className={styles.metaItem}>
                      Remaining: <strong>{batch.quantityRemaining}</strong> / {batch.quantityReceived} {batch.quantityUnit}
                    </span>
                    <span className={styles.metaItem}>
                      Distributed: <strong>{batch.quantityDistributed}</strong>
                    </span>
                    {batch.quantityRejected > 0 && (
                      <span className={styles.metaItem} style={{ color: '#b91c1c' }}>
                        Rejected: <strong>{batch.quantityRejected}</strong>
                      </span>
                    )}
                    {batch.expiryAt && (
                      <span className={styles.metaItem}>
                        <Clock size={12} color="#ea580c" />
                        Expiry: {formatDistanceToNow(new Date(batch.expiryAt), { addSuffix: true })}
                      </span>
                    )}
                    <span className={styles.metaItem}>
                      <MapPin size={12} color="#2563eb" />
                      Storage: {batch.storageLocation || 'Main Receiving Area'}
                    </span>
                  </div>

                  <div className={styles.progressTrack}>
                    <div
                      className={styles.progressFill}
                      style={{
                        width: `${Math.min(
                          100,
                          batch.quantityReceived > 0
                            ? Math.round((batch.quantityDistributed / batch.quantityReceived) * 100)
                            : 0
                        )}%`,
                      }}
                    />
                  </div>

                  {editingStorageId === batch.id && (
                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                      <input
                        className={styles.input}
                        style={{ flex: 1, padding: '6px 10px' }}
                        placeholder="e.g. Walk-in Chiller Rack 2"
                        value={storageInput}
                        onChange={(e) => setStorageInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        style={{ padding: '6px 12px' }}
                        disabled={isBusy}
                        onClick={() => handleAction(batch.id, 'update_storage', storageInput)}
                      >
                        Save
                      </button>
                    </div>
                  )}

                  <div className={styles.cardActions}>
                    {canDistribute && (
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        onClick={() => navigate(`/ngo/distribution?batchId=${batch.id}`)}
                        data-testid={`distribute-batch-${batch.id}`}
                      >
                        <Share2 size={13} /> Distribute
                      </button>
                    )}

                    <button
                      type="button"
                      className={styles.outlineBtn}
                      onClick={() => {
                        setEditingStorageId(editingStorageId === batch.id ? null : batch.id);
                        setStorageInput(batch.storageLocation || '');
                      }}
                    >
                      <Archive size={13} /> Storage
                    </button>

                    {canDistribute && (
                      <>
                        <button
                          type="button"
                          className={styles.outlineBtn}
                          disabled={isBusy}
                          onClick={() => handleAction(batch.id, 'quarantine')}
                        >
                          <ShieldAlert size={13} /> Quarantine
                        </button>
                        <button
                          type="button"
                          className={styles.dangerBtn}
                          disabled={isBusy}
                          onClick={() => handleAction(batch.id, 'discard')}
                        >
                          <Trash2 size={13} /> Discard
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
