import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, Upload, ShieldCheck, CheckCircle2, AlertCircle, Loader2, MapPin, Image as ImageIcon,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { CommunityPortalService } from '../../services/communityPortal';
import type { FoodWasteReport, VerifiedNGODirectoryItem } from '../../types';
import styles from './CommunityPortal.module.css';

export default function CommunityReportWastePage() {
  const { user } = useAuth();
  const userId = user?.id || '';

  const [reports, setReports] = useState<FoodWasteReport[]>([]);
  const [ngos, setNgos] = useState<VerifiedNGODirectoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [title, setTitle] = useState('');
  const [sourceType, setSourceType] = useState<FoodWasteReport['sourceType']>('event_leftover');
  const [estimatedQuantity, setEstimatedQuantity] = useState(25);
  const [quantityUnit, setQuantityUnit] = useState('servings');
  const [safetyCondition, setSafetyCondition] = useState<FoodWasteReport['safetyCondition']>('fresh_edible');
  const [city, setCity] = useState(user?.location?.city || '');
  const [generalArea, setGeneralArea] = useState('');
  const [privateLandmark, setPrivateLandmark] = useState('');
  const [preferredNgoId, setPreferredNgoId] = useState('');
  const [description, setDescription] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [permissionConfirmed, setPermissionConfirmed] = useState(false);

  const loadData = useCallback(async (silent = false) => {
    if (!userId) return;
    if (!silent) setLoading(true);
    try {
      const [repList, ngoList] = await Promise.all([
        CommunityPortalService.getMyWasteReports(userId),
        CommunityPortalService.getVerifiedNgosDirectory({ onlyVerified: false }),
      ]);
      setReports(repList);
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

    if (!title.trim() || !city.trim() || !generalArea.trim()) {
      setFeedback({ type: 'err', text: 'Please enter a report title, city, and general area.' });
      return;
    }
    if (!permissionConfirmed) {
      setFeedback({ type: 'err', text: 'Please confirm permission/non-trespass attestation before submitting.' });
      return;
    }

    setSubmitting(true);
    try {
      let uploadedPath: string | null = null;
      if (photoFile && userId) {
        uploadedPath = await CommunityPortalService.uploadWasteReportPhoto(userId, photoFile);
      }

      const created = await CommunityPortalService.submitWasteReport({
        title: title.trim(),
        sourceType,
        estimatedQuantity,
        quantityUnit,
        safetyCondition,
        permissionConfirmed,
        city: city.trim(),
        generalArea: generalArea.trim(),
        privateLandmark: privateLandmark.trim() || undefined,
        photoUrl: uploadedPath,
        description: description.trim(),
        preferredNgoId: preferredNgoId || null,
      });

      setReports((prev) => [created, ...prev]);
      setTitle('');
      setDescription('');
      setPrivateLandmark('');
      setPhotoFile(null);
      setPermissionConfirmed(false);
      setFeedback({
        type: 'ok',
        text: 'Report submitted privately to nearby verified NGOs for assessment.',
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Unable to submit food waste report.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.pageTitle}>Report Food Waste &amp; Surplus</h1>
          <p className={styles.pageSub}>
            Alert partner NGOs about safe surplus food from public events or cafeterias, or report urgent food waste hotspots.
          </p>
        </div>
      </div>

      {feedback && (
        <div className={feedback.type === 'ok' ? styles.alertOk : styles.alertErr}>
          {feedback.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className={styles.splitGrid}>
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>
            <AlertTriangle size={18} color="#B45309" /> Submit Responsible Food Waste Report
          </h2>

          <div className={styles.privacyNote} style={{ marginBottom: 14 }}>
            <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <strong>Responsible Reporting:</strong> Reports are reviewed privately by NGOs/Admins and are never published as public accusations. Do not enter private homes without consent.
            </span>
          </div>

          <form onSubmit={handleSubmit} className={styles.form}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="rep-title">Report Summary / Title</label>
              <input
                id="rep-title"
                type="text"
                placeholder="e.g. Packaged wedding banquet trays left at Community Hall"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={styles.input}
                required
              />
            </div>

            <div className={styles.formRow2}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="rep-source">Source Category</label>
                <select id="rep-source" value={sourceType} onChange={(e) => setSourceType(e.target.value as any)} className={styles.select}>
                  <option value="event_leftover">Public / Banquet Event Leftover</option>
                  <option value="hostel_canteen">Hostel / Institutional Canteen</option>
                  <option value="restaurant_excess">Restaurant / Bakery Excess</option>
                  <option value="market_surplus">Produce / Mandi Surplus</option>
                  <option value="expired_spoilage">Spoilage / Compost Need</option>
                  <option value="other">Other</option>
                </select>
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="rep-safety">Food Condition</label>
                <select id="rep-safety" value={safetyCondition} onChange={(e) => setSafetyCondition(e.target.value as any)} className={styles.select}>
                  <option value="fresh_edible">Fresh &amp; Hygienically Covered</option>
                  <option value="needs_inspection">Needs Quality Inspection First</option>
                  <option value="unsafe_compost_only">Unsafe for Eating (Compost Only)</option>
                </select>
              </div>
            </div>

            <div className={styles.formRow2}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="rep-qty">Estimated Quantity</label>
                <input
                  id="rep-qty"
                  type="number"
                  min={1}
                  max={50000}
                  value={estimatedQuantity}
                  onChange={(e) => setEstimatedQuantity(Number(e.target.value))}
                  className={styles.input}
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="rep-unit">Unit</label>
                <select id="rep-unit" value={quantityUnit} onChange={(e) => setQuantityUnit(e.target.value)} className={styles.select}>
                  <option value="servings">Servings / Meals</option>
                  <option value="kg">Kilograms (kg)</option>
                  <option value="boxes">Food Boxes / Trays</option>
                </select>
              </div>
            </div>

            <div className={styles.formRow2}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="rep-city">City</label>
                <input
                  id="rep-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="City"
                  className={styles.input}
                  required
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="rep-area">General Neighborhood / Venue Area</label>
                <input
                  id="rep-area"
                  type="text"
                  value={generalArea}
                  onChange={(e) => setGeneralArea(e.target.value)}
                  placeholder="e.g. Sector 45 Market"
                  className={styles.input}
                  required
                />
              </div>
            </div>

            <div className={styles.formRow2}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="rep-landmark">Exact Gate / Contact Landmark (Private)</label>
                <input
                  id="rep-landmark"
                  type="text"
                  value={privateLandmark}
                  onChange={(e) => setPrivateLandmark(e.target.value)}
                  placeholder="Optional coordination landmark"
                  className={styles.input}
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="rep-ngo">Notify Specific NGO (Optional)</label>
                <select id="rep-ngo" value={preferredNgoId} onChange={(e) => setPreferredNgoId(e.target.value)} className={styles.select}>
                  <option value="">Route to Nearby NGOs</option>
                  {ngos.map((ngo) => (
                    <option key={ngo.id} value={ngo.id}>{ngo.organizationName}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="rep-photo">Optional Photo Evidence (Stored Privately)</label>
              <label className={styles.secondaryBtn} style={{ justifyContent: 'flex-start', cursor: 'pointer' }}>
                <Upload size={15} />
                <span>{photoFile ? photoFile.name : 'Choose JPG/PNG Photo (Optional)'}</span>
                <input
                  id="rep-photo"
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="rep-desc">Details &amp; Time Window</label>
              <textarea
                id="rep-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe packaging, temperature/freshness, and organizer point-of-contact permission..."
                className={styles.textarea}
              />
            </div>

            <label className={styles.privacyNote} style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={permissionConfirmed}
                onChange={(e) => setPermissionConfirmed(e.target.checked)}
                style={{ marginTop: 2, accentColor: '#194D3A' }}
              />
              <span>
                I confirm this report is truthful, does not target a private residence improperly, and food inspection/collection occurs only with owner permission.
              </span>
            </label>

            <button type="submit" disabled={submitting} className={styles.primaryBtn}>
              {submitting ? <Loader2 size={16} className="animate-spin" /> : <AlertTriangle size={16} />}
              {submitting ? 'Submitting Report...' : 'Submit Waste Report'}
            </button>
          </form>
        </section>

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>My Submitted Reports ({reports.length})</h2>
          {loading ? (
            <p className={styles.pageSub}>Loading reports...</p>
          ) : reports.length === 0 ? (
            <div className={styles.itemCard}>
              <p style={{ margin: 0, fontSize: 13.5, color: '#4B5563' }}>
                No reports submitted yet. When you report surplus food or food waste, NGO review updates will appear here in real time.
              </p>
            </div>
          ) : (
            <div className={styles.itemList}>
              {reports.map((rep) => (
                <div key={rep.id} className={styles.itemCard}>
                  <div className={styles.itemTop}>
                    <div>
                      <strong style={{ fontSize: 14.5, color: '#194D3A' }}>{rep.title}</strong>
                      <div style={{ fontSize: 12.5, color: '#6B7280', marginTop: 2, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <MapPin size={11} /> {rep.generalArea}, {rep.city}
                        </span>
                        <span>·</span>
                        <span>{rep.estimatedQuantity} {rep.quantityUnit}</span>
                      </div>
                    </div>
                    <span
                      className={`${styles.badge} ${
                        rep.status === 'resolved' || rep.status === 'closed'
                          ? styles.badgeGreen
                          : rep.status === 'dismissed'
                          ? styles.badgeGray
                          : styles.badgeOrange
                      }`}
                    >
                      {rep.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  {rep.photoUrl && (
                    <div style={{ fontSize: 12, color: '#194D3A', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <ImageIcon size={12} /> Private photo attached for NGO inspection
                    </div>
                  )}

                  {rep.resolutionNotes && (
                    <div style={{ fontSize: 12.5, background: '#fff', border: '1px solid #EAE3D7', borderRadius: 9, padding: '8px 10px' }}>
                      <strong>NGO Resolution Note:</strong> {rep.resolutionNotes}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
