import { useCallback, useEffect, useState } from 'react';
import {
  Calendar, MapPin, Users, ShieldCheck, CheckCircle2, AlertCircle,
  Bell, BellOff, Clock, X, Loader2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { CommunityPortalService } from '../../services/communityPortal';
import type { FoodDriveEvent } from '../../types';
import styles from './CommunityPortal.module.css';

export default function CommunityFoodDrivesPage() {
  const { user } = useAuth();
  const userId = user?.id || '';

  const [drives, setDrives] = useState<FoodDriveEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'upcoming' | 'registered' | 'history'>('upcoming');
  const [searchQuery, setSearchQuery] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  const [selectedDrive, setSelectedDrive] = useState<FoodDriveEvent | null>(null);
  const [participantRole, setParticipantRole] = useState<'volunteer' | 'beneficiary_family' | 'supporter'>('volunteer');
  const [attendeesCount, setAttendeesCount] = useState(1);
  const [minorSupervisedConfirmed, setMinorSupervisedConfirmed] = useState(true);
  const [regNotes, setRegNotes] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadDrives = useCallback(async (silent = false) => {
    if (!userId) return;
    if (!silent) setLoading(true);
    try {
      const data = await CommunityPortalService.getFoodDrives(userId);
      setDrives(data);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    loadDrives(false);
    if (!userId) return;
    const sub = CommunityPortalService.subscribeToCommunityUpdates(userId, () => loadDrives(true));
    return () => sub.unsubscribe();
  }, [userId, loadDrives]);

  const handleConfirmRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDrive) return;
    setModalError(null);
    if (selectedDrive.minorSupervisionRequired && !minorSupervisedConfirmed) {
      setModalError('Please confirm age 18+ or parent/guardian supervision before registering.');
      return;
    }
    setBusyId(selectedDrive.id);
    setFeedback(null);
    try {
      await CommunityPortalService.registerForFoodDrive(selectedDrive.id, {
        participantRole,
        attendeesCount,
        minorSupervisedConfirmed,
        notes: regNotes.trim() || undefined,
      });
      await loadDrives(true);
      setFeedback({ type: 'ok', text: `Successfully registered for "${selectedDrive.title}"!` });
      setSelectedDrive(null);
      setRegNotes('');
      setModalError(null);
    } catch (err: any) {
      const msg = err?.message || 'Registration failed.';
      setModalError(msg);
      setFeedback({ type: 'err', text: msg });
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelRegistration = async (drive: FoodDriveEvent) => {
    setBusyId(drive.id);
    setFeedback(null);
    try {
      await CommunityPortalService.cancelFoodDriveRegistration(drive.id);
      await loadDrives(true);
      setFeedback({ type: 'ok', text: `Cancelled registration for "${drive.title}".` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Could not cancel registration.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleReminder = async (drive: FoodDriveEvent) => {
    if (!drive.myRegistration) return;
    setBusyId(drive.id);
    try {
      const next = !drive.myRegistration.reminderEnabled;
      await CommunityPortalService.toggleDriveReminder(drive.myRegistration.id, next);
      await loadDrives(true);
      setFeedback({ type: 'ok', text: next ? 'Event reminder enabled.' : 'Event reminder muted.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Unable to update reminder.' });
    } finally {
      setBusyId(null);
    }
  };

  const filtered = drives.filter((ev) => {
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      const hay = `${ev.title} ${ev.description} ${ev.ngoName} ${ev.city} ${ev.areaLocality}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (cityFilter.trim() && !ev.city.toLowerCase().includes(cityFilter.trim().toLowerCase())) {
      return false;
    }
    if (typeFilter && ev.driveType !== typeFilter) return false;

    if (tab === 'upcoming') {
      return ev.status === 'upcoming' || ev.status === 'ongoing';
    }
    if (tab === 'registered') {
      return ev.myRegistration?.status === 'registered';
    }
    return Boolean(ev.myRegistration);
  });

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.pageTitle}>Food Drives &amp; Community Events</h1>
          <p className={styles.pageSub}>
            Discover NGO-led food distributions, community kitchens, and packing drives with real-time slot tracking.
          </p>
        </div>
        <div className={styles.tabs}>
          <button
            type="button"
            className={`${styles.tabBtn} ${tab === 'upcoming' ? styles.tabBtnActive : ''}`}
            onClick={() => setTab('upcoming')}
          >
            Upcoming Drives
          </button>
          <button
            type="button"
            className={`${styles.tabBtn} ${tab === 'registered' ? styles.tabBtnActive : ''}`}
            onClick={() => setTab('registered')}
          >
            My Registrations ({drives.filter((d) => d.myRegistration?.status === 'registered').length})
          </button>
          <button
            type="button"
            className={`${styles.tabBtn} ${tab === 'history' ? styles.tabBtnActive : ''}`}
            onClick={() => setTab('history')}
          >
            Participation History
          </button>
        </div>
      </div>

      {feedback && (
        <div className={feedback.type === 'ok' ? styles.alertOk : styles.alertErr}>
          {feedback.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Search & Filters */}
      <section className={styles.card}>
        <div className={styles.filterBar}>
          <input
            type="text"
            placeholder="Search drives, NGOs, or neighborhood..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={styles.input}
            style={{ flex: '1 1 220px' }}
          />
          <input
            type="text"
            placeholder="Filter by city..."
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            className={styles.input}
            style={{ width: 170 }}
          />
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={styles.select} style={{ width: 190 }}>
            <option value="">All Drive Types</option>
            <option value="food_distribution">Food Distribution</option>
            <option value="community_kitchen">Community Kitchen</option>
            <option value="packing_drive">Packing Drive</option>
            <option value="awareness_camp">Awareness Camp</option>
            <option value="relief_camp">Relief Camp</option>
          </select>
        </div>
      </section>

      {loading ? (
        <div className={styles.card}>Loading community food drives...</div>
      ) : filtered.length === 0 ? (
        <div className={styles.card}>
          <p style={{ margin: 0, color: '#4B5563' }}>
            No food drives found for the selected view. Check upcoming drives or broaden your filters.
          </p>
        </div>
      ) : (
        <div className={styles.grid2}>
          {filtered.map((ev) => {
            const slotsRemaining = Math.max(0, ev.maxCapacity - ev.registeredCount);
            const isRegistered = ev.myRegistration?.status === 'registered';
            const isAttended = ev.myRegistration?.status === 'attended';
            const deadlinePassed = Boolean(ev.registrationDeadline && Date.now() > new Date(ev.registrationDeadline).getTime());
            const isFull = slotsRemaining <= 0;

            return (
              <article key={ev.id} className={styles.card} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className={styles.itemTop}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                      <span className={`${styles.badge} ${styles.badgeOrange}`}>{ev.driveType.replace(/_/g, ' ')}</span>
                      {ev.ngoVerified && (
                        <span className={`${styles.badge} ${styles.badgeGreen}`}>
                          <ShieldCheck size={11} /> Verified NGO
                        </span>
                      )}
                      {ev.minorSupervisionRequired && (
                        <span className={`${styles.badge} ${styles.badgeBlue}`}>Adult / Guardian Supervised</span>
                      )}
                    </div>
                    <h3 style={{ margin: 0, fontSize: 16.5, color: '#194D3A' }}>{ev.title}</h3>
                    <div style={{ fontSize: 12.5, color: '#6B7280', marginTop: 2 }}>
                      Organized by <strong>{ev.ngoName}</strong>
                    </div>
                  </div>
                  <span
                    className={`${styles.badge} ${
                      isAttended
                        ? styles.badgeGreen
                        : isRegistered
                        ? styles.badgeGreen
                        : isFull
                        ? styles.badgeRed
                        : styles.badgeOrange
                    }`}
                  >
                    {isAttended
                      ? 'Attended ✓'
                      : isRegistered
                      ? `Registered (${ev.myRegistration?.attendeesCount || 1})`
                      : isFull
                      ? 'Full'
                      : `${slotsRemaining} / ${ev.maxCapacity} slots left`}
                  </span>
                </div>

                {ev.description && (
                  <p style={{ margin: 0, fontSize: 13.5, color: '#374151', lineHeight: 1.5 }}>{ev.description}</p>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.8, color: '#4B5563' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Calendar size={14} color="#F45100" />
                    <span>
                      {new Date(ev.startsAt).toLocaleString()} — {new Date(ev.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <MapPin size={14} color="#194D3A" />
                    <span>{ev.venueAddress || ev.areaLocality}, {ev.city}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Users size={14} color="#194D3A" />
                    <span>Target Impact: ~{ev.mealsPlanned} meals · {ev.registeredCount} registered</span>
                  </div>
                  {ev.registrationDeadline && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Clock size={14} color="#6B7280" />
                      <span>RSVP before {new Date(ev.registrationDeadline).toLocaleString()}</span>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 'auto', paddingTop: 6 }}>
                  {!isRegistered && !isAttended && ev.status !== 'completed' && ev.status !== 'cancelled' && (
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      disabled={isFull || deadlinePassed || busyId === ev.id}
                      onClick={() => {
                        setSelectedDrive(ev);
                        setModalError(null);
                        setMinorSupervisedConfirmed(!ev.minorSupervisionRequired);
                      }}
                    >
                      {isFull ? 'Capacity Full' : deadlinePassed ? 'Registration Closed' : 'Register to Join'}
                    </button>
                  )}

                  {isRegistered && (
                    <>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => handleToggleReminder(ev)}
                        disabled={busyId === ev.id}
                      >
                        {ev.myRegistration?.reminderEnabled ? <Bell size={14} /> : <BellOff size={14} />}
                        {ev.myRegistration?.reminderEnabled ? 'Reminder On' : 'Reminder Off'}
                      </button>
                      <button
                        type="button"
                        className={styles.dangerBtn}
                        onClick={() => handleCancelRegistration(ev)}
                        disabled={busyId === ev.id}
                      >
                        Cancel Registration
                      </button>
                    </>
                  )}

                  {isAttended && (
                    <div className={styles.pillGreen}>
                      Completed · {ev.myRegistration?.hoursContributed || 0} verified volunteer hours
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Registration Modal */}
      {selectedDrive && (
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
          <form onSubmit={handleConfirmRegistration} className={styles.card} style={{ maxWidth: 460, width: '100%' }}>
            <div className={styles.headerRow} style={{ marginBottom: 12 }}>
              <h2 className={styles.cardTitle} style={{ margin: 0 }}>Join "{selectedDrive.title}"</h2>
              <button type="button" onClick={() => setSelectedDrive(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            {modalError && (
              <div className={styles.alertErr} style={{ marginBottom: 10 }}>
                <AlertCircle size={15} />
                <span>{modalError}</span>
              </div>
            )}

            <div className={styles.form}>
              <div className={styles.field}>
                <label className={styles.label}>Participating As</label>
                <select
                  value={participantRole}
                  onChange={(e) => setParticipantRole(e.target.value as any)}
                  className={styles.select}
                >
                  <option value="volunteer">Community Volunteer (Help serve/pack)</option>
                  <option value="beneficiary_family">Meal Recipient / Family</option>
                  <option value="supporter">Local Supporter</option>
                </select>
              </div>

              <div className={styles.field}>
                <label className={styles.label}>Number of Spots Needed</label>
                <input
                  type="number"
                  min={1}
                  max={Math.min(10, Math.max(1, selectedDrive.maxCapacity - selectedDrive.registeredCount))}
                  value={attendeesCount}
                  onChange={(e) => setAttendeesCount(Number(e.target.value))}
                  className={styles.input}
                />
              </div>

              {selectedDrive.minorSupervisionRequired && (
                <label className={styles.privacyNote} style={{ cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={minorSupervisedConfirmed}
                    onChange={(e) => setMinorSupervisedConfirmed(e.target.checked)}
                    style={{ marginTop: 2, accentColor: '#194D3A' }}
                  />
                  <span>
                    <strong>Age &amp; Safety Confirmation:</strong> I confirm all participants are 18+ or accompanied by a parent/legal guardian during this NGO drive.
                  </span>
                </label>
              )}

              <div className={styles.field}>
                <label className={styles.label}>Optional Note for Organizer</label>
                <textarea
                  rows={2}
                  value={regNotes}
                  onChange={(e) => setRegNotes(e.target.value)}
                  placeholder="Arrival timing or special assistance note..."
                  className={styles.textarea}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className={styles.secondaryBtn} onClick={() => setSelectedDrive(null)}>Cancel</button>
                <button type="submit" className={styles.primaryBtn} disabled={busyId === selectedDrive.id}>
                  {busyId === selectedDrive.id ? <Loader2 size={14} className="animate-spin" /> : null}
                  Confirm Registration
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
