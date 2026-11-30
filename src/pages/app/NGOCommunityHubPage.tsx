import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  HeartHandshake, Calendar, Users, AlertTriangle, CheckCircle2, AlertCircle,
  MessageSquare, Plus, RefreshCw, Loader2, ShieldCheck, Truck, Package,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { CommunityPortalService } from '../../services/communityPortal';
import { NGOPortalApi } from '../../services/ngoPortalApi';
import type {
  CommunityFoodRequest,
  CommunityVolunteerApplication,
  FoodDriveEvent,
  FoodDriveRegistration,
  FoodWasteReport,
  InventoryBatch,
  VolunteerActivity,
} from '../../types';
import styles from './CommunityPortal.module.css';

export default function NGOCommunityHubPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const ngoId = user?.id || '';

  const [tab, setTab] = useState<'requests' | 'drives' | 'volunteers' | 'waste'>('requests');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [requests, setRequests] = useState<CommunityFoodRequest[]>([]);
  const [inventoryBatches, setInventoryBatches] = useState<InventoryBatch[]>([]);
  const [drives, setDrives] = useState<FoodDriveEvent[]>([]);
  const [registrations, setRegistrations] = useState<FoodDriveRegistration[]>([]);
  const [volApps, setVolApps] = useState<CommunityVolunteerApplication[]>([]);
  const [volActs, setVolActs] = useState<VolunteerActivity[]>([]);
  const [wasteReports, setWasteReports] = useState<FoodWasteReport[]>([]);
  const [signedPhotos, setSignedPhotos] = useState<Record<string, string>>({});

  // Request fulfillment controls
  const [selectedInvByReq, setSelectedInvByReq] = useState<Record<string, string>>({});
  const [dispatchRiderByReq, setDispatchRiderByReq] = useState<Record<string, boolean>>({});

  // New food drive form
  const [showDriveForm, setShowDriveForm] = useState(false);
  const [driveTitle, setDriveTitle] = useState('');
  const [driveDesc, setDriveDesc] = useState('');
  const [driveType, setDriveType] = useState('food_distribution');
  const [driveCity, setDriveCity] = useState(user?.location?.city || '');
  const [driveArea, setDriveArea] = useState('');
  const [driveVenue, setDriveVenue] = useState('');
  const [driveStart, setDriveStart] = useState('');
  const [driveEnd, setDriveEnd] = useState('');
  const [driveCapacity, setDriveCapacity] = useState(40);
  const [driveMeals, setDriveMeals] = useState(150);
  const [minorSupervised, setMinorSupervised] = useState(false);

  // Volunteer assignment input
  const [assignTitleByApp, setAssignTitleByApp] = useState<Record<string, string>>({});
  const [verifyHoursByAct, setVerifyHoursByAct] = useState<Record<string, number>>({});

  const loadHub = useCallback(async (silent = false) => {
    if (!ngoId) return;
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const [reqs, inv, drvRes, volRes, reps] = await Promise.all([
        CommunityPortalService.getNgoFoodSupportRequests(ngoId),
        NGOPortalApi.getInventoryBatches(ngoId),
        CommunityPortalService.getNgoFoodDrivesWithRegistrations(ngoId),
        CommunityPortalService.getNgoVolunteerQueue(ngoId),
        CommunityPortalService.getNgoWasteReports(ngoId),
      ]);

      setRequests(reqs);
      setInventoryBatches(inv.filter((b: InventoryBatch) => b.quantityRemaining > 0 && b.inspectionStatus !== 'rejected'));
      setDrives(drvRes.drives);
      setRegistrations(drvRes.registrations);
      setVolApps(volRes.applications);
      setVolActs(volRes.activities);
      setWasteReports(reps);

      // Resolve signed URLs for attached waste report photos
      const withPhotos = reps.filter((r: FoodWasteReport) => Boolean(r.photoUrl));
      if (withPhotos.length > 0) {
        const pairs = await Promise.all(
          withPhotos.map(async (r: FoodWasteReport): Promise<readonly [string, string]> => [
            r.id,
            (await CommunityPortalService.resolveWasteReportPhotoUrl(r.photoUrl)) || '',
          ])
        );
        const map: Record<string, string> = {};
        pairs.forEach(([id, url]) => { if (url) map[id] = url; });
        setSignedPhotos(map);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [ngoId]);

  useEffect(() => {
    loadHub(false);
    if (!ngoId) return;
    const sub = CommunityPortalService.subscribeToNgoCommunityUpdates(ngoId, () => loadHub(true));
    return () => sub.unsubscribe();
  }, [ngoId, loadHub]);

  const handleRequestAction = async (
    req: CommunityFoodRequest,
    decision: 'mark_under_review' | 'accept' | 'decline' | 'arrange_food' | 'mark_fulfilled'
  ) => {
    setBusyId(req.id);
    setFeedback(null);
    try {
      const invId = selectedInvByReq[req.id] || undefined;
      const createRider = Boolean(dispatchRiderByReq[req.id]);
      await CommunityPortalService.ngoReviewSupportRequest(req.id, decision, {
        inventoryRecordId: invId,
        createRiderDelivery: createRider,
      });
      await loadHub(true);
      setFeedback({ type: 'ok', text: `Support request updated (${decision.replace(/_/g, ' ')}).` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Action failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleChatRequester = async (req: CommunityFoodRequest) => {
    setBusyId(req.id);
    setFeedback(null);
    try {
      const convId = await CommunityPortalService.openSupportConversation(ngoId, req.id);
      navigate(`/chat/${convId}`);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Unable to open support conversation.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateDrive = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('create-drive');
    setFeedback(null);
    try {
      const startIso = driveStart ? new Date(driveStart).toISOString() : new Date(Date.now() + 86400000).toISOString();
      const endIso = driveEnd ? new Date(driveEnd).toISOString() : new Date(Date.now() + 86400000 + 14400000).toISOString();
      await CommunityPortalService.createFoodDriveEvent({
        title: driveTitle,
        description: driveDesc,
        driveType,
        city: driveCity,
        areaLocality: driveArea,
        venueAddress: driveVenue,
        startsAt: startIso,
        endsAt: endIso,
        maxCapacity: driveCapacity,
        mealsPlanned: driveMeals,
        minorSupervisionRequired: minorSupervised,
        contactPhone: user?.phone || undefined,
      });
      setDriveTitle('');
      setDriveDesc('');
      setDriveVenue('');
      setShowDriveForm(false);
      await loadHub(true);
      setFeedback({ type: 'ok', text: 'Food Drive published! Local community members have been notified.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Unable to publish food drive.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleVolunteerAction = async (
    app: CommunityVolunteerApplication,
    decision: 'under_review' | 'approve' | 'assign_activity' | 'reject'
  ) => {
    setBusyId(app.id);
    setFeedback(null);
    try {
      await CommunityPortalService.ngoReviewVolunteerApplication(app.id, decision, {
        activityTitle: assignTitleByApp[app.id] || 'Weekend Meal Distribution Support',
      });
      await loadHub(true);
      setFeedback({ type: 'ok', text: `Volunteer application updated (${decision.replace(/_/g, ' ')}).` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Volunteer action failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyHours = async (act: VolunteerActivity) => {
    setBusyId(act.id);
    setFeedback(null);
    try {
      const hrs = verifyHoursByAct[act.id] || 3;
      await CommunityPortalService.ngoVerifyVolunteerHours(act.id, hrs, 50);
      await loadHub(true);
      setFeedback({ type: 'ok', text: `Verified ${hrs} volunteer hours and issued certificate code.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Could not verify hours.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleWasteDecision = async (rep: FoodWasteReport, status: 'under_review' | 'resolved' | 'closed' | 'dismissed') => {
    setBusyId(rep.id);
    setFeedback(null);
    try {
      await CommunityPortalService.ngoReviewWasteReport(rep.id, status);
      await loadHub(true);
      setFeedback({ type: 'ok', text: `Waste report marked as ${status.replace(/_/g, ' ')}.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Could not update waste report.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.pageTitle}>Community Outreach Hub</h1>
          <p className={styles.pageSub}>
            Respond to confidential Community food support requests, host Food Drives, review Volunteers &amp; verify surplus Waste Reports.
          </p>
        </div>
        <button type="button" onClick={() => loadHub(true)} className={styles.secondaryBtn} disabled={refreshing}>
          {refreshing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          Refresh Live Data
        </button>
      </div>

      {feedback && (
        <div className={feedback.type === 'ok' ? styles.alertOk : styles.alertErr}>
          {feedback.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className={styles.tabs}>
        <button type="button" className={`${styles.tabBtn} ${tab === 'requests' ? styles.tabBtnActive : ''}`} onClick={() => setTab('requests')}>
          <HeartHandshake size={14} /> Support Requests ({requests.length})
        </button>
        <button type="button" className={`${styles.tabBtn} ${tab === 'drives' ? styles.tabBtnActive : ''}`} onClick={() => setTab('drives')}>
          <Calendar size={14} /> Food Drives ({drives.length})
        </button>
        <button type="button" className={`${styles.tabBtn} ${tab === 'volunteers' ? styles.tabBtnActive : ''}`} onClick={() => setTab('volunteers')}>
          <Users size={14} /> Volunteers ({volApps.length})
        </button>
        <button type="button" className={`${styles.tabBtn} ${tab === 'waste' ? styles.tabBtnActive : ''}`} onClick={() => setTab('waste')}>
          <AlertTriangle size={14} /> Waste Reports ({wasteReports.length})
        </button>
      </div>

      {loading ? (
        <div className={styles.card}>Loading Community Hub data...</div>
      ) : tab === 'requests' ? (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Community Food Support Requests</h2>
          {requests.length === 0 ? (
            <p className={styles.pageSub}>No open community food support requests right now.</p>
          ) : (
            <div className={styles.itemList}>
              {requests.map((req) => (
                <div key={req.id} className={styles.itemCard}>
                  <div className={styles.itemTop}>
                    <div>
                      <strong style={{ fontSize: 15, color: '#194D3A' }}>
                        {req.requesterName || 'Community Member'} · {req.peopleCount} servings ({req.dietaryPreference})
                      </strong>
                      <div style={{ fontSize: 12.5, color: '#6B7280', marginTop: 2 }}>
                        {req.areaLocality}, {req.city} · {req.deliveryOrPickup} · {req.urgencyLevel} priority
                      </div>
                      {req.privateAddress && (
                        <div style={{ fontSize: 12.5, color: '#194D3A', marginTop: 3 }}>
                          <ShieldCheck size={12} style={{ display: 'inline', marginRight: 4 }} />
                          Delivery Landmark: {req.privateAddress} {req.contactPhone ? `(${req.contactPhone})` : ''}
                        </div>
                      )}
                      {req.notes && <p style={{ margin: '6px 0 0', fontSize: 13 }}>{req.notes}</p>}
                    </div>
                    <span className={`${styles.badge} ${req.status === 'fulfilled' ? styles.badgeGreen : styles.badgeOrange}`}>
                      {req.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  {['submitted', 'under_review', 'accepted_by_ngo'].includes(req.status) && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 4 }}>
                      {inventoryBatches.length > 0 && (
                        <select
                          value={selectedInvByReq[req.id] || ''}
                          onChange={(e) => setSelectedInvByReq((p) => ({ ...p, [req.id]: e.target.value }))}
                          className={styles.select}
                          style={{ width: 240, padding: '7px 10px' }}
                        >
                          <option value="">Select Inventory Batch (Optional)</option>
                          {inventoryBatches.map((b: InventoryBatch) => (
                            <option key={b.id} value={b.id}>
                              {b.foodName} ({b.quantityRemaining} {b.quantityUnit} left)
                            </option>
                          ))}
                        </select>
                      )}

                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, fontWeight: 700 }}>
                        <input
                          type="checkbox"
                          checked={Boolean(dispatchRiderByReq[req.id])}
                          onChange={(e) => setDispatchRiderByReq((p) => ({ ...p, [req.id]: e.target.checked }))}
                        />
                        <Truck size={13} /> Dispatch Rider Delivery
                      </label>
                    </div>
                  )}

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {req.status === 'submitted' && (
                      <button type="button" className={styles.secondaryBtn} disabled={busyId === req.id} onClick={() => handleRequestAction(req, 'mark_under_review')}>
                        Mark Under Review
                      </button>
                    )}
                    {['submitted', 'under_review'].includes(req.status) && (
                      <>
                        <button type="button" className={styles.primaryBtn} disabled={busyId === req.id} onClick={() => handleRequestAction(req, 'accept')}>
                          Accept Request
                        </button>
                        <button type="button" className={styles.dangerBtn} disabled={busyId === req.id} onClick={() => handleRequestAction(req, 'decline')}>
                          Decline
                        </button>
                      </>
                    )}
                    {['under_review', 'accepted_by_ngo'].includes(req.status) && (
                      <button type="button" className={styles.primaryBtn} disabled={busyId === req.id} onClick={() => handleRequestAction(req, 'arrange_food')}>
                        <Package size={14} /> Arrange Food
                      </button>
                    )}
                    {['accepted_by_ngo', 'food_arranged'].includes(req.status) && (
                      <button type="button" className={styles.secondaryBtn} disabled={busyId === req.id} onClick={() => handleRequestAction(req, 'mark_fulfilled')}>
                        <CheckCircle2 size={14} /> Mark Fulfilled
                      </button>
                    )}
                    {req.assignedNgoId === ngoId && (
                      <button type="button" className={styles.secondaryBtn} onClick={() => handleChatRequester(req)}>
                        <MessageSquare size={14} /> Open Thread
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : tab === 'drives' ? (
        <section className={styles.card}>
          <div className={styles.headerRow} style={{ marginBottom: 14 }}>
            <h2 className={styles.cardTitle} style={{ margin: 0 }}>Hosted Food Drives</h2>
            <button type="button" className={styles.primaryBtn} onClick={() => setShowDriveForm((v) => !v)}>
              <Plus size={15} /> {showDriveForm ? 'Close Form' : 'Publish New Food Drive'}
            </button>
          </div>

          {showDriveForm && (
            <form onSubmit={handleCreateDrive} className={styles.itemCard} style={{ marginBottom: 18 }}>
              <div className={styles.formRow2}>
                <div className={styles.field}>
                  <label className={styles.label}>Event Title</label>
                  <input type="text" required value={driveTitle} onChange={(e) => setDriveTitle(e.target.value)} className={styles.input} placeholder="e.g. Sunday Community Dinner Drive" />
                </div>
                <div className={styles.field}>
                  <label className={styles.label}>Drive Type</label>
                  <select value={driveType} onChange={(e) => setDriveType(e.target.value)} className={styles.select}>
                    <option value="food_distribution">Food Distribution</option>
                    <option value="community_kitchen">Community Kitchen</option>
                    <option value="packing_drive">Packing Drive</option>
                    <option value="awareness_camp">Awareness Camp</option>
                    <option value="relief_camp">Relief Camp</option>
                  </select>
                </div>
              </div>
              <div className={styles.formRow2}>
                <div className={styles.field}>
                  <label className={styles.label}>City</label>
                  <input type="text" required value={driveCity} onChange={(e) => setDriveCity(e.target.value)} className={styles.input} />
                </div>
                <div className={styles.field}>
                  <label className={styles.label}>Area / Venue</label>
                  <input type="text" required value={driveArea} onChange={(e) => setDriveArea(e.target.value)} className={styles.input} placeholder="Sector 57 Community Center" />
                </div>
              </div>
              <div className={styles.formRow2}>
                <div className={styles.field}>
                  <label className={styles.label}>Starts At</label>
                  <input type="datetime-local" value={driveStart} onChange={(e) => setDriveStart(e.target.value)} className={styles.input} />
                </div>
                <div className={styles.field}>
                  <label className={styles.label}>Ends At</label>
                  <input type="datetime-local" value={driveEnd} onChange={(e) => setDriveEnd(e.target.value)} className={styles.input} />
                </div>
              </div>
              <div className={styles.formRow2}>
                <div className={styles.field}>
                  <label className={styles.label}>Participant Capacity</label>
                  <input type="number" min={1} max={1000} value={driveCapacity} onChange={(e) => setDriveCapacity(Number(e.target.value))} className={styles.input} />
                </div>
                <div className={styles.field}>
                  <label className={styles.label}>Target Meals Planned</label>
                  <input type="number" min={10} value={driveMeals} onChange={(e) => setDriveMeals(Number(e.target.value))} className={styles.input} />
                </div>
              </div>
              <div className={styles.field}>
                <label className={styles.label}>Venue Address</label>
                <input type="text" value={driveVenue} onChange={(e) => setDriveVenue(e.target.value)} className={styles.input} placeholder="Full distribution center address" />
              </div>
              <div className={styles.field}>
                <label className={styles.label}>Description</label>
                <textarea rows={2} value={driveDesc} onChange={(e) => setDriveDesc(e.target.value)} className={styles.textarea} />
              </div>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                <input type="checkbox" checked={minorSupervised} onChange={(e) => setMinorSupervised(e.target.checked)} />
                Require 18+ or Parent/Guardian Supervision Attestation
              </label>
              <button type="submit" className={styles.primaryBtn} disabled={busyId === 'create-drive'}>
                Publish Food Drive
              </button>
            </form>
          )}

          <div className={styles.itemList}>
            {drives.map((ev) => {
              const evRegs = registrations.filter((r) => r.eventId === ev.id);
              return (
                <div key={ev.id} className={styles.itemCard}>
                  <div className={styles.itemTop}>
                    <div>
                      <strong style={{ fontSize: 15, color: '#194D3A' }}>{ev.title}</strong>
                      <div style={{ fontSize: 12.5, color: '#6B7280' }}>
                        {new Date(ev.startsAt).toLocaleString()} · {ev.areaLocality}, {ev.city}
                      </div>
                    </div>
                    <span className={`${styles.badge} ${styles.badgeGreen}`}>
                      {ev.registeredCount} / {ev.maxCapacity} registered
                    </span>
                  </div>

                  {evRegs.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                      <strong style={{ fontSize: 12.5 }}>Registrations ({evRegs.length}):</strong>
                      {evRegs.map((r) => (
                        <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#fff', padding: '7px 10px', borderRadius: 8, border: '1px solid #EAE3D7', fontSize: 12.5 }}>
                          <span>
                            {r.userName || 'Member'} ({r.participantRole}, {r.attendeesCount} spot) — <strong>{r.status}</strong>
                          </span>
                          {r.status === 'registered' && (
                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              style={{ padding: '4px 10px', fontSize: 12 }}
                              onClick={async () => {
                                await CommunityPortalService.ngoMarkDriveAttendance(r.id, 'attended', 2);
                                await loadHub(true);
                              }}
                            >
                              Verify Attendance (2h)
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ) : tab === 'volunteers' ? (
        <div className={styles.splitGrid}>
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Community Volunteer Applications ({volApps.length})</h2>
            <div className={styles.itemList}>
              {volApps.map((app) => (
                <div key={app.id} className={styles.itemCard}>
                  <div className={styles.itemTop}>
                    <div>
                      <strong style={{ color: '#194D3A' }}>{app.userName || 'Community Member'}</strong>
                      <div style={{ fontSize: 12.5, color: '#6B7280' }}>
                        {app.volunteerCategory.replace(/_/g, ' ')} · {app.city} · {app.availability}
                      </div>
                    </div>
                    <span className={`${styles.badge} ${styles.badgeOrange}`}>{app.status.replace(/_/g, ' ')}</span>
                  </div>
                  {['applied', 'under_review', 'approved'].includes(app.status) && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <input
                        type="text"
                        placeholder="Activity title (e.g. Saturday Meal Packing)"
                        value={assignTitleByApp[app.id] || ''}
                        onChange={(e) => setAssignTitleByApp((p) => ({ ...p, [app.id]: e.target.value }))}
                        className={styles.input}
                      />
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {app.status === 'applied' && (
                          <button type="button" className={styles.secondaryBtn} onClick={() => handleVolunteerAction(app, 'approve')} disabled={busyId === app.id}>
                            Approve
                          </button>
                        )}
                        <button type="button" className={styles.primaryBtn} onClick={() => handleVolunteerAction(app, 'assign_activity')} disabled={busyId === app.id}>
                          Assign Activity
                        </button>
                        <button type="button" className={styles.dangerBtn} onClick={() => handleVolunteerAction(app, 'reject')} disabled={busyId === app.id}>
                          Decline
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Assigned Activities &amp; Hour Verification ({volActs.length})</h2>
            <div className={styles.itemList}>
              {volActs.map((act) => (
                <div key={act.id} className={styles.itemCard}>
                  <div className={styles.itemTop}>
                    <div>
                      <strong style={{ color: '#194D3A' }}>{act.activityTitle}</strong>
                      <div style={{ fontSize: 12.5, color: '#6B7280' }}>
                        {act.userName || 'Volunteer'} · {act.verificationStatus.replace(/_/g, ' ')}
                      </div>
                    </div>
                    {act.certificateCode && (
                      <span className={`${styles.badge} ${styles.badgeGreen}`}>{act.certificateCode}</span>
                    )}
                  </div>
                  {act.verificationStatus !== 'verified_by_ngo' && (
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <input
                        type="number"
                        min={1}
                        max={24}
                        value={verifyHoursByAct[act.id] ?? 3}
                        onChange={(e) => setVerifyHoursByAct((p) => ({ ...p, [act.id]: Number(e.target.value) }))}
                        className={styles.input}
                        style={{ width: 90 }}
                      />
                      <button type="button" className={styles.primaryBtn} onClick={() => handleVerifyHours(act)} disabled={busyId === act.id}>
                        Verify Hours &amp; Issue Certificate
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Food Waste &amp; Surplus Reports ({wasteReports.length})</h2>
          <div className={styles.itemList}>
            {wasteReports.map((rep) => (
              <div key={rep.id} className={styles.itemCard}>
                <div className={styles.itemTop}>
                  <div>
                    <strong style={{ color: '#194D3A' }}>{rep.title}</strong>
                    <div style={{ fontSize: 12.5, color: '#6B7280' }}>
                      {rep.generalArea}, {rep.city} · {rep.estimatedQuantity} {rep.quantityUnit} · {rep.safetyCondition.replace(/_/g, ' ')}
                    </div>
                    {rep.description && <p style={{ margin: '6px 0 0', fontSize: 13 }}>{rep.description}</p>}
                  </div>
                  <span className={`${styles.badge} ${rep.status === 'resolved' ? styles.badgeGreen : styles.badgeOrange}`}>
                    {rep.status.replace(/_/g, ' ')}
                  </span>
                </div>
                {signedPhotos[rep.id] && (
                  <img
                    src={signedPhotos[rep.id]}
                    alt="Surplus report attachment"
                    style={{ maxWidth: 260, borderRadius: 10, border: '1px solid #E5DFD3' }}
                  />
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {rep.status === 'submitted' && (
                    <button type="button" className={styles.secondaryBtn} onClick={() => handleWasteDecision(rep, 'under_review')} disabled={busyId === rep.id}>
                      Review
                    </button>
                  )}
                  {['submitted', 'under_review'].includes(rep.status) && (
                    <>
                      <button type="button" className={styles.primaryBtn} onClick={() => handleWasteDecision(rep, 'resolved')} disabled={busyId === rep.id}>
                        Mark Resolved / Rescued
                      </button>
                      <button type="button" className={styles.dangerBtn} onClick={() => handleWasteDecision(rep, 'dismissed')} disabled={busyId === rep.id}>
                        Dismiss
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
