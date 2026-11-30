import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Search, HeartHandshake, Calendar, Users, AlertTriangle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { CommunityPortalService } from '../../services/communityPortal';
import styles from './CommunityPortal.module.css';

interface TimelineEntry {
  id: string;
  kind: 'request' | 'drive' | 'volunteer' | 'waste_report';
  title: string;
  subtitle: string;
  status: string;
  timestamp: string;
  link: string;
}

export default function CommunityActivitiesPage() {
  const { user } = useAuth();
  const userId = user?.id || '';

  const [entries, setEntries] = useState<TimelineEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [kindFilter, setKindFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const loadActivities = useCallback(async (silent = false) => {
    if (!userId) return;
    if (!silent) setLoading(true);
    try {
      const [reqs, drives, vol, reports] = await Promise.all([
        CommunityPortalService.getMyFoodRequests(userId),
        CommunityPortalService.getFoodDrives(userId),
        CommunityPortalService.getMyVolunteerState(userId),
        CommunityPortalService.getMyWasteReports(userId),
      ]);

      const combined: TimelineEntry[] = [
        ...reqs.map((r) => ({
          id: `req-${r.id}`,
          kind: 'request' as const,
          title: `Food Support Request (${r.peopleCount} servings)`,
          subtitle: `${r.areaLocality || r.city}${r.assignedNgoName ? ` · Assigned to ${r.assignedNgoName}` : ''}`,
          status: r.status,
          timestamp: r.updatedAt || r.createdAt,
          link: '/community/request-food',
        })),
        ...drives
          .filter((d) => Boolean(d.myRegistration))
          .map((d) => ({
            id: `drv-${d.id}`,
            kind: 'drive' as const,
            title: `Food Drive: ${d.title}`,
            subtitle: `${d.ngoName} · ${d.areaLocality || d.city}`,
            status: d.myRegistration!.status,
            timestamp: d.myRegistration!.registeredAt,
            link: '/community/food-drives',
          })),
        ...vol.applications.map((v) => ({
          id: `vol-${v.id}`,
          kind: 'volunteer' as const,
          title: `Volunteer: ${v.volunteerCategory.replace(/_/g, ' ')}`,
          subtitle: `${v.city}${v.assignedActivityTitle ? ` · ${v.assignedActivityTitle}` : ''}`,
          status: v.status,
          timestamp: v.updatedAt || v.createdAt,
          link: '/community/volunteer',
        })),
        ...reports.map((rep) => ({
          id: `rep-${rep.id}`,
          kind: 'waste_report' as const,
          title: `Waste Report: ${rep.title}`,
          subtitle: `${rep.generalArea}, ${rep.city} · ${rep.estimatedQuantity} ${rep.quantityUnit}`,
          status: rep.status,
          timestamp: rep.updatedAt || rep.createdAt,
          link: '/community/report-waste',
        })),
      ].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

      setEntries(combined);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    loadActivities(false);
    if (!userId) return;
    const sub = CommunityPortalService.subscribeToCommunityUpdates(userId, () => loadActivities(true));
    return () => sub.unsubscribe();
  }, [userId, loadActivities]);

  const filtered = entries.filter((item) => {
    if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (!`${item.title} ${item.subtitle} ${item.status}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const renderIcon = (kind: TimelineEntry['kind']) => {
    switch (kind) {
      case 'request': return <HeartHandshake size={16} color="#F45100" />;
      case 'drive': return <Calendar size={16} color="#194D3A" />;
      case 'volunteer': return <Users size={16} color="#1D4ED8" />;
      case 'waste_report': return <AlertTriangle size={16} color="#B45309" />;
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.pageTitle}>My Activities</h1>
          <p className={styles.pageSub}>Real-time log of all food support requests, drive registrations, volunteer steps, and waste reports.</p>
        </div>
      </div>

      <section className={styles.card}>
        <div className={styles.filterBar}>
          <div style={{ flex: '1 1 240px', position: 'relative' }}>
            <Search size={15} style={{ position: 'absolute', left: 12, top: 12, color: '#9CA3AF' }} />
            <input
              type="text"
              placeholder="Search activities..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={styles.input}
              style={{ paddingLeft: 36 }}
            />
          </div>
          <div className={styles.tabs}>
            {[
              { id: 'all', label: 'All' },
              { id: 'request', label: 'Food Requests' },
              { id: 'drive', label: 'Food Drives' },
              { id: 'volunteer', label: 'Volunteering' },
              { id: 'waste_report', label: 'Waste Reports' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                className={`${styles.tabBtn} ${kindFilter === t.id ? styles.tabBtnActive : ''}`}
                onClick={() => setKindFilter(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>
          <Activity size={17} color="#F45100" /> Activity Feed ({filtered.length})
        </h2>
        {loading ? (
          <p className={styles.pageSub}>Loading activity timeline...</p>
        ) : filtered.length === 0 ? (
          <div className={styles.itemCard}>
            <p style={{ margin: 0, fontSize: 13.5, color: '#4B5563' }}>
              No activities match your filters yet.
            </p>
          </div>
        ) : (
          <div className={styles.itemList}>
            {filtered.map((item) => (
              <div key={item.id} className={styles.itemCard}>
                <div className={styles.itemTop}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                    <div className={styles.statIcon} style={{ background: '#F8F5EF', flexShrink: 0 }}>
                      {renderIcon(item.kind)}
                    </div>
                    <div>
                      <strong style={{ fontSize: 14.5, color: '#194D3A' }}>{item.title}</strong>
                      <div style={{ fontSize: 12.5, color: '#6B7280', marginTop: 2 }}>{item.subtitle}</div>
                      <div style={{ fontSize: 11.5, color: '#9CA3AF', marginTop: 3 }}>
                        Updated {new Date(item.timestamp).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className={`${styles.badge} ${['fulfilled', 'attended', 'completed', 'resolved', 'approved'].includes(item.status) ? styles.badgeGreen : ['cancelled', 'declined', 'rejected'].includes(item.status) ? styles.badgeRed : styles.badgeOrange}`}>
                      {item.status.replace(/_/g, ' ')}
                    </span>
                    <Link to={item.link} className={styles.secondaryBtn}>Open</Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
