import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  HeartHandshake, Building2, Calendar, Users, AlertTriangle, Award,
  ArrowRight, Clock, CheckCircle2, Sparkles, RefreshCw, Loader2, MapPin,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { CommunityPortalService } from '../../services/communityPortal';
import type {
  CommunityDashboardSummary,
  CommunityFoodRequest,
  FoodDriveEvent,
} from '../../types';
import communityPhoto from '../../assets/community_member_photo.jpg';
import styles from './CommunityPortal.module.css';

const STATUS_BADGE_CLASS: Record<string, string> = {
  submitted: styles.badgeOrange,
  under_review: styles.badgeBlue,
  accepted_by_ngo: styles.badgeGreen,
  food_arranged: styles.badgeGreen,
  fulfilled: styles.badgeGreen,
  cancelled: styles.badgeGray,
  declined: styles.badgeRed,
  expired: styles.badgeGray,
};

export default function BeneficiaryDashboardPage() {
  const { user } = useAuth();
  const userId = user?.id || '';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [summary, setSummary] = useState<CommunityDashboardSummary>({
    openRequests: 0,
    fulfilledRequests: 0,
    mealsReceived: 0,
    registeredDrives: 0,
    attendedDrives: 0,
    volunteerHours: 0,
    reportsSubmitted: 0,
    reportsResolved: 0,
    volunteerStatus: 'not_applied',
    verifiedNgosCount: 0,
  });
  const [recentRequests, setRecentRequests] = useState<CommunityFoodRequest[]>([]);
  const [upcomingDrives, setUpcomingDrives] = useState<FoodDriveEvent[]>([]);

  const loadDashboard = useCallback(async (silent = false) => {
    if (!userId) return;
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const [sum, reqs, drives] = await Promise.all([
        CommunityPortalService.getDashboardSummary(userId),
        CommunityPortalService.getMyFoodRequests(userId),
        CommunityPortalService.getFoodDrives(userId),
      ]);
      setSummary(sum);
      setRecentRequests(reqs.slice(0, 4));
      setUpcomingDrives(
        drives
          .filter((d) => d.status === 'upcoming' || d.status === 'ongoing')
          .slice(0, 4)
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [userId]);

  useEffect(() => {
    loadDashboard(false);
    if (!userId) return;
    const sub = CommunityPortalService.subscribeToCommunityUpdates(userId, () => {
      loadDashboard(true);
    });
    return () => sub.unsubscribe();
  }, [userId, loadDashboard]);

  const greetingName = user?.name?.split(' ')[0] || 'Friend';

  return (
    <div className={styles.page}>
      {/* Hero Welcome Banner */}
      <section className={styles.heroBanner}>
        <div className={styles.heroLeft}>
          <div className={styles.pillGreen}>
            <Users size={13} />
            <span>COMMUNITY MEMBER · {user?.location?.city || 'INDIA NETWORK'}</span>
          </div>
          <h1 className={styles.heroTitle}>
            Welcome back, {greetingName}! Together, we can build a hunger-free India.
          </h1>
          <p className={styles.heroSub}>
            Request confidential food support from verified NGOs, register for nearby community food drives, volunteer responsibly, and help rescue surplus meals before they go to waste.
          </p>
          <div className={styles.heroActions}>
            <Link to="/community/request-food" className={styles.primaryBtn}>
              <HeartHandshake size={16} /> Request Food Support <ArrowRight size={14} />
            </Link>
            <Link to="/community/food-drives" className={styles.secondaryBtn}>
              <Calendar size={15} /> Explore Food Drives
            </Link>
            <button
              type="button"
              onClick={() => loadDashboard(true)}
              className={styles.secondaryBtn}
              disabled={refreshing}
            >
              {refreshing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              Refresh
            </button>
          </div>
        </div>
        <img
          src={communityPhoto}
          alt="ShareBite community volunteer helping families"
          className={styles.heroPhoto}
        />
      </section>

      {/* 5 Real-Time Stats Cards */}
      <section className={styles.statsGrid} aria-label="Community statistics">
        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: '#FFF3EB', color: '#F45100' }}>
            <HeartHandshake size={19} />
          </div>
          <div className={styles.statVal}>{loading ? '—' : summary.openRequests}</div>
          <div className={styles.statLabel}>Open Support Requests</div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: '#EAF4EC', color: '#194D3A' }}>
            <Calendar size={19} />
          </div>
          <div className={styles.statVal}>{loading ? '—' : summary.registeredDrives}</div>
          <div className={styles.statLabel}>Food Drives Registered</div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: '#EFF6FF', color: '#1D4ED8' }}>
            <Clock size={19} />
          </div>
          <div className={styles.statVal}>{loading ? '—' : summary.volunteerHours}h</div>
          <div className={styles.statLabel}>Verified Volunteer Hours</div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: '#FEF3C7', color: '#B45309' }}>
            <AlertTriangle size={19} />
          </div>
          <div className={styles.statVal}>{loading ? '—' : summary.reportsSubmitted}</div>
          <div className={styles.statLabel}>Waste Reports Submitted</div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: '#EAF4EC', color: '#194D3A' }}>
            <Building2 size={19} />
          </div>
          <div className={styles.statVal}>{loading ? '—' : summary.verifiedNgosCount}</div>
          <div className={styles.statLabel}>Verified NGOs Available</div>
        </div>
      </section>

      {/* 6 Quick Actions */}
      <section>
        <div className={styles.headerRow} style={{ marginBottom: 12 }}>
          <div>
            <h2 className={styles.pageTitle} style={{ fontSize: '1.22rem' }}>Quick Actions</h2>
            <p className={styles.pageSub}>Choose how you would like support or contribute today.</p>
          </div>
        </div>

        <div className={styles.quickGrid}>
          <Link to="/community/request-food" className={styles.quickCard}>
            <div className={styles.statIcon} style={{ background: '#FFF3EB', color: '#F45100', flexShrink: 0 }}>
              <HeartHandshake size={18} />
            </div>
            <div>
              <h3 className={styles.quickTitle}>Request Food Support</h3>
              <p className={styles.quickDesc}>Privately request meals for individuals or families through verified local NGOs.</p>
            </div>
          </Link>

          <Link to="/community/find-ngos" className={styles.quickCard}>
            <div className={styles.statIcon} style={{ background: '#EAF4EC', color: '#194D3A', flexShrink: 0 }}>
              <Building2 size={18} />
            </div>
            <div>
              <h3 className={styles.quickTitle}>Find Nearby NGOs</h3>
              <p className={styles.quickDesc}>Discover verified organizations by city, distance, and active distribution drives.</p>
            </div>
          </Link>

          <Link to="/community/food-drives" className={styles.quickCard}>
            <div className={styles.statIcon} style={{ background: '#EFF6FF', color: '#1D4ED8', flexShrink: 0 }}>
              <Calendar size={18} />
            </div>
            <div>
              <h3 className={styles.quickTitle}>Join a Food Drive</h3>
              <p className={styles.quickDesc}>Browse NGO-hosted community kitchens, packing drives, and RSVP instantly.</p>
            </div>
          </Link>

          <Link to="/community/volunteer" className={styles.quickCard}>
            <div className={styles.statIcon} style={{ background: '#EAF4EC', color: '#194D3A', flexShrink: 0 }}>
              <Users size={18} />
            </div>
            <div>
              <h3 className={styles.quickTitle}>Become a Volunteer</h3>
              <p className={styles.quickDesc}>Apply for community volunteering ({summary.volunteerStatus.replace('_', ' ')}).</p>
            </div>
          </Link>

          <Link to="/community/report-waste" className={styles.quickCard}>
            <div className={styles.statIcon} style={{ background: '#FEF3C7', color: '#B45309', flexShrink: 0 }}>
              <AlertTriangle size={18} />
            </div>
            <div>
              <h3 className={styles.quickTitle}>Report Food Waste</h3>
              <p className={styles.quickDesc}>Notify NGOs about safe event surplus or urgent rescue needs nearby.</p>
            </div>
          </Link>

          <Link to="/community/impact" className={styles.quickCard}>
            <div className={styles.statIcon} style={{ background: '#FFF3EB', color: '#F45100', flexShrink: 0 }}>
              <Award size={18} />
            </div>
            <div>
              <h3 className={styles.quickTitle}>View My Impact</h3>
              <p className={styles.quickDesc}>Track {summary.mealsReceived} meals supported, volunteer hours &amp; verified certificates.</p>
            </div>
          </Link>
        </div>
      </section>

      {/* Live Recent Requests & Upcoming Drives */}
      <div className={styles.splitGrid}>
        <section className={styles.card}>
          <div className={styles.headerRow} style={{ marginBottom: 14 }}>
            <h2 className={styles.cardTitle} style={{ margin: 0 }}>
              <Sparkles size={17} color="#F45100" /> Active Food Support Requests
            </h2>
            <Link to="/community/request-food" className={styles.pillOrange} style={{ textDecoration: 'none' }}>
              Manage All <ArrowRight size={12} />
            </Link>
          </div>

          {loading ? (
            <p className={styles.pageSub}>Loading real-time requests...</p>
          ) : recentRequests.length === 0 ? (
            <div className={styles.itemCard}>
              <p style={{ margin: 0, fontSize: 13.5, color: '#4B5563' }}>
                You haven&apos;t submitted any food support requests yet. Need help for a family or community gathering?
              </p>
              <Link to="/community/request-food" className={styles.primaryBtn} style={{ alignSelf: 'flex-start' }}>
                Submit Confidential Request
              </Link>
            </div>
          ) : (
            <div className={styles.itemList}>
              {recentRequests.map((req) => (
                <div key={req.id} className={styles.itemCard}>
                  <div className={styles.itemTop}>
                    <div>
                      <strong style={{ fontSize: 14, color: '#194D3A' }}>
                        {req.peopleCount} servings · {req.dietaryPreference.toUpperCase()}
                      </strong>
                      <div style={{ fontSize: 12.5, color: '#6B7280', marginTop: 2 }}>
                        {req.areaLocality || req.city || 'Local area'} · {req.deliveryOrPickup} · {req.urgencyLevel} priority
                      </div>
                    </div>
                    <span className={`${styles.badge} ${STATUS_BADGE_CLASS[req.status] || styles.badgeGray}`}>
                      {req.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  {req.assignedNgoName && (
                    <div style={{ fontSize: 12.5, color: '#194D3A', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <CheckCircle2 size={13} /> Assigned NGO: <strong>{req.assignedNgoName}</strong>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={styles.card}>
          <div className={styles.headerRow} style={{ marginBottom: 14 }}>
            <h2 className={styles.cardTitle} style={{ margin: 0 }}>
              <Calendar size={17} color="#194D3A" /> Upcoming Food Drives Nearby
            </h2>
            <Link to="/community/food-drives" className={styles.pillGreen} style={{ textDecoration: 'none' }}>
              Browse All <ArrowRight size={12} />
            </Link>
          </div>

          {loading ? (
            <p className={styles.pageSub}>Loading upcoming drives...</p>
          ) : upcomingDrives.length === 0 ? (
            <div className={styles.itemCard}>
              <p style={{ margin: 0, fontSize: 13.5, color: '#4B5563' }}>
                No upcoming food drives listed right now. Check back soon or explore verified NGOs in your city.
              </p>
              <Link to="/community/find-ngos" className={styles.secondaryBtn} style={{ alignSelf: 'flex-start' }}>
                Find Verified NGOs
              </Link>
            </div>
          ) : (
            <div className={styles.itemList}>
              {upcomingDrives.map((ev) => {
                const slotsLeft = Math.max(0, ev.maxCapacity - ev.registeredCount);
                return (
                  <div key={ev.id} className={styles.itemCard}>
                    <div className={styles.itemTop}>
                      <div>
                        <strong style={{ fontSize: 14, color: '#194D3A' }}>{ev.title}</strong>
                        <div style={{ fontSize: 12.5, color: '#6B7280', marginTop: 2, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span>{ev.ngoName}</span>
                          <span>·</span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            <MapPin size={11} /> {ev.areaLocality || ev.city}
                          </span>
                        </div>
                      </div>
                      <span className={`${styles.badge} ${ev.myRegistration?.status === 'registered' ? styles.badgeGreen : styles.badgeOrange}`}>
                        {ev.myRegistration?.status === 'registered' ? 'Registered ✓' : `${slotsLeft} spots left`}
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, color: '#4B5563', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>{new Date(ev.startsAt).toLocaleString()}</span>
                      <Link to="/community/food-drives" style={{ color: '#F45100', fontWeight: 700, textDecoration: 'none' }}>
                        Details →
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
