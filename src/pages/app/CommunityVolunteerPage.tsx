import { useCallback, useEffect, useState } from 'react';
import {
  Users, Award, ShieldCheck, CheckCircle2, AlertCircle, Clock, Loader2, Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { CommunityPortalService } from '../../services/communityPortal';
import type {
  CommunityVolunteerApplication,
  VerifiedNGODirectoryItem,
  VolunteerActivity,
  VolunteerCategory,
} from '../../types';
import styles from './CommunityPortal.module.css';

const VOLUNTEER_LIFECYCLE = [
  { key: 'applied', label: 'Applied' },
  { key: 'under_review', label: 'Under Review' },
  { key: 'approved', label: 'Approved' },
  { key: 'activity_assigned', label: 'Activity Assigned' },
  { key: 'completed', label: 'Completed' },
];

export default function CommunityVolunteerPage() {
  const { user } = useAuth();
  const userId = user?.id || '';

  const [applications, setApplications] = useState<CommunityVolunteerApplication[]>([]);
  const [activities, setActivities] = useState<VolunteerActivity[]>([]);
  const [ngos, setNgos] = useState<VerifiedNGODirectoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [category, setCategory] = useState<VolunteerCategory>('community_distribution');
  const [city, setCity] = useState(user?.location?.city || '');
  const [availability, setAvailability] = useState('weekends');
  const [preferredNgoId, setPreferredNgoId] = useState('');
  const [skills, setSkills] = useState('');
  const [motivation, setMotivation] = useState('');
  const [adultOrSupervised, setAdultOrSupervised] = useState(true);

  const loadData = useCallback(async (silent = false) => {
    if (!userId) return;
    if (!silent) setLoading(true);
    try {
      const [volState, ngoList] = await Promise.all([
        CommunityPortalService.getMyVolunteerState(userId),
        CommunityPortalService.getVerifiedNgosDirectory({ onlyVerified: false }),
      ]);
      setApplications(volState.applications);
      setActivities(volState.activities);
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

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!city.trim()) {
      setFeedback({ type: 'err', text: 'Please enter your city/area so nearby NGOs can match activities.' });
      return;
    }
    if (!adultOrSupervised) {
      setFeedback({ type: 'err', text: 'Please confirm age 18+ or guardian supervision.' });
      return;
    }

    setSubmitting(true);
    try {
      const created = await CommunityPortalService.submitVolunteerApplication({
        volunteerCategory: category,
        city: city.trim(),
        availability,
        skills: skills.trim() || undefined,
        motivation: motivation.trim() || undefined,
        preferredNgoId: preferredNgoId || null,
        isAdultOrSupervised: adultOrSupervised,
      });
      await loadData(true);
      setSkills('');
      setMotivation('');
      setFeedback({
        type: 'ok',
        text: `Volunteer application submitted (${created.volunteerCategory.replace(/_/g, ' ')}). Partner NGOs have been notified.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Unable to submit volunteer application.' });
    } finally {
      setSubmitting(false);
    }
  };

  const verifiedHours = activities
    .filter((a) => a.verificationStatus === 'verified_by_ngo')
    .reduce((acc, a) => acc + a.hoursVerified, 0);

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.pageTitle}>Become a Community Volunteer</h1>
          <p className={styles.pageSub}>
            Contribute time with verified NGOs in packing, distribution, events, and hunger-awareness campaigns.
          </p>
        </div>
        <div className={styles.pillGreen}>
          <Clock size={14} /> {verifiedHours.toFixed(1)} Verified Hours Recorded
        </div>
      </div>

      {feedback && (
        <div className={feedback.type === 'ok' ? styles.alertOk : styles.alertErr}>
          {feedback.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className={styles.splitGrid}>
        {/* Volunteer Application Form */}
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>
            <Users size={18} color="#F45100" /> Community Volunteer Application
          </h2>

          <div className={styles.privacyNote} style={{ marginBottom: 14 }}>
            <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Community Volunteering operates exclusively under NGO supervision within the Community Portal and never grants Donor, Rider, NGO Staff, or Admin permissions.
            </span>
          </div>

          <form onSubmit={handleApply} className={styles.form}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="vol-category">Volunteer Category</label>
              <select
                id="vol-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as VolunteerCategory)}
                className={styles.select}
              >
                <option value="food_packing">Food Packing &amp; Sorting</option>
                <option value="community_distribution">Community Meal Distribution</option>
                <option value="event_coordination">Food Drive Event Coordination</option>
                <option value="awareness_outreach">Zero Food Waste Awareness Outreach</option>
                <option value="surplus_reporting">Community Surplus Coordination</option>
              </select>
            </div>

            <div className={styles.formRow2}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="vol-city">City / Area</label>
                <input
                  id="vol-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Gurugram, Bengaluru"
                  className={styles.input}
                  required
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="vol-avail">Availability</label>
                <select id="vol-avail" value={availability} onChange={(e) => setAvailability(e.target.value)} className={styles.select}>
                  <option value="weekends">Weekends</option>
                  <option value="weekday_mornings">Weekday Mornings</option>
                  <option value="weekday_evenings">Weekday Evenings</option>
                  <option value="flexible">Flexible Schedule</option>
                </select>
              </div>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="vol-ngo">Preferred NGO Partner (Optional)</label>
              <select
                id="vol-ngo"
                value={preferredNgoId}
                onChange={(e) => setPreferredNgoId(e.target.value)}
                className={styles.select}
              >
                <option value="">Open to Any Verified NGO Nearby</option>
                {ngos.map((ngo) => (
                  <option key={ngo.id} value={ngo.id}>
                    {ngo.organizationName} {ngo.city ? `(${ngo.city})` : ''} {ngo.isVerified ? '✓' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="vol-skills">Relevant Skills / Languages</label>
              <input
                id="vol-skills"
                type="text"
                placeholder="e.g. Crowd coordination, Hindi/English, first-aid..."
                value={skills}
                onChange={(e) => setSkills(e.target.value)}
                className={styles.input}
              />
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="vol-motivation">Why do you want to volunteer?</label>
              <textarea
                id="vol-motivation"
                rows={3}
                placeholder="Share briefly how you'd like to help your local community..."
                value={motivation}
                onChange={(e) => setMotivation(e.target.value)}
                className={styles.textarea}
              />
            </div>

            <label className={styles.privacyNote} style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={adultOrSupervised}
                onChange={(e) => setAdultOrSupervised(e.target.checked)}
                style={{ marginTop: 2, accentColor: '#194D3A' }}
              />
              <span>I confirm I am 18+ years old or participating with explicit parent/guardian supervision.</span>
            </label>

            <button type="submit" disabled={submitting} className={styles.primaryBtn}>
              {submitting ? <Loader2 size={16} className="animate-spin" /> : <Users size={16} />}
              {submitting ? 'Submitting Application...' : 'Submit Volunteer Application'}
            </button>
          </form>
        </section>

        {/* Status & Verified Activities */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>
              <Sparkles size={17} color="#F45100" /> Application Status Tracker ({applications.length})
            </h2>
            {loading ? (
              <p className={styles.pageSub}>Loading applications...</p>
            ) : applications.length === 0 ? (
              <div className={styles.itemCard}>
                <p style={{ margin: 0, fontSize: 13.5, color: '#4B5563' }}>
                  You haven&apos;t applied as a volunteer yet. Submit the form to connect with verified NGOs.
                </p>
              </div>
            ) : (
              <div className={styles.itemList}>
                {applications.map((app) => {
                  const idx = VOLUNTEER_LIFECYCLE.findIndex((s) => s.key === app.status);
                  const isNegative = ['rejected', 'withdrawn'].includes(app.status);
                  return (
                    <div key={app.id} className={styles.itemCard}>
                      <div className={styles.itemTop}>
                        <div>
                          <strong style={{ fontSize: 14.5, color: '#194D3A', textTransform: 'capitalize' }}>
                            {app.volunteerCategory.replace(/_/g, ' ')}
                          </strong>
                          <div style={{ fontSize: 12.5, color: '#6B7280', marginTop: 2 }}>
                            {app.city} · {app.availability.replace(/_/g, ' ')}
                            {app.assignedNgoName || app.preferredNgoName
                              ? ` · NGO: ${app.assignedNgoName || app.preferredNgoName}`
                              : ''}
                          </div>
                        </div>
                        <span className={`${styles.badge} ${isNegative ? styles.badgeRed : app.status === 'completed' ? styles.badgeGreen : styles.badgeOrange}`}>
                          {app.status.replace(/_/g, ' ')}
                        </span>
                      </div>

                      {!isNegative && (
                        <div className={styles.stepper}>
                          {VOLUNTEER_LIFECYCLE.map((st, stepIdx) => {
                            const done = idx > stepIdx || app.status === 'completed';
                            const current = idx === stepIdx && app.status !== 'completed';
                            return (
                              <span key={st.key} className={`${styles.stepDot} ${done ? styles.stepDotDone : ''} ${current ? styles.stepDotCurrent : ''}`}>
                                {done ? '✓ ' : ''}{st.label}
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {app.assignedActivityTitle && (
                        <div style={{ fontSize: 12.5, color: '#194D3A', fontWeight: 700 }}>
                          Assigned Task: {app.assignedActivityTitle}
                        </div>
                      )}

                      {app.reviewerNotes && (
                        <div style={{ fontSize: 12.5, background: '#fff', border: '1px solid #EAE3D7', borderRadius: 9, padding: '7px 10px' }}>
                          <strong>NGO Note:</strong> {app.reviewerNotes}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className={styles.card}>
            <h2 className={styles.cardTitle}>
              <Award size={17} color="#194D3A" /> Volunteer Activities &amp; Verified Certificates ({activities.length})
            </h2>
            {activities.length === 0 ? (
              <div className={styles.itemCard}>
                <p style={{ margin: 0, fontSize: 13.5, color: '#4B5563' }}>
                  Verified volunteer hours and downloadable NGO certificates appear here once an NGO assigns and verifies your activity.
                </p>
              </div>
            ) : (
              <div className={styles.itemList}>
                {activities.map((act) => (
                  <div key={act.id} className={styles.itemCard}>
                    <div className={styles.itemTop}>
                      <div>
                        <strong style={{ fontSize: 14, color: '#194D3A' }}>{act.activityTitle}</strong>
                        <div style={{ fontSize: 12.5, color: '#6B7280', marginTop: 2 }}>
                          {act.ngoName} · {new Date(act.activityDate).toLocaleDateString()}
                        </div>
                      </div>
                      <span className={`${styles.badge} ${act.verificationStatus === 'verified_by_ngo' ? styles.badgeGreen : styles.badgeOrange}`}>
                        {act.verificationStatus.replace(/_/g, ' ')}
                      </span>
                    </div>
                    {act.verificationStatus === 'verified_by_ngo' && (
                      <div className={styles.alertOk} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                        <span>
                          <strong>{act.hoursVerified}h Verified</strong> · {act.mealsSupported} meals supported
                        </span>
                        {act.certificateCode && (
                          <span style={{ fontFamily: 'monospace', fontWeight: 800 }}>
                            Cert: {act.certificateCode}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
