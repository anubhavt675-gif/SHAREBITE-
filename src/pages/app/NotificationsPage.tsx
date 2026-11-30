import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { normalizeRole } from '../../services/auth';
import { NotificationsService } from '../../services/notifications';
import { EmptyState } from '../../components/states/EmptyState';
import { PageLoader } from '../../components/states/LoadingState';
import { formatDistanceToNow } from 'date-fns';
import type { AppNotification } from '../../types';
import styles from './AppPage.module.css';
import nstyles from './NotificationsPage.module.css';

export default function NotificationsPage() {
  const { user } = useAuth();
  const userId = user?.id;
  const canonicalRole = normalizeRole(user?.role);
  const [notifs, setNotifs] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) return;
    let active = true;

    NotificationsService.getNotifications(userId)
      .then((list) => {
        if (active) setNotifs(list);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const sub = NotificationsService.subscribeToNotifications(userId, (n) => {
      if (!active) return;
      setNotifs((prev) => (prev.some((p) => p.id === n.id) ? prev : [n, ...prev]));
    });
    return () => {
      active = false;
      sub.unsubscribe();
    };
  }, [userId]);

  const markAll = async () => {
    if (!userId) return;
    await NotificationsService.markAllAsRead(userId);
    setNotifs(prev => prev.map(n => ({ ...n, isRead: true })));
  };

  const navigate = useNavigate();

  const markOne = async (n: AppNotification) => {
    await NotificationsService.markAsRead(n.id);
    setNotifs(prev => prev.map(item => item.id === n.id ? { ...item, isRead: true } : item));

    // Smart navigation honoring explicit actionUrl first
    const targetUrl = n.actionUrl || n.data?.url;
    if (targetUrl) {
      navigate(targetUrl);
    } else if (n.data?.support_request_id) {
      navigate(canonicalRole === 'ngo' ? '/ngo/community-hub' : '/community/request-food');
    } else if (n.data?.event_id) {
      navigate(canonicalRole === 'ngo' ? '/ngo/community-hub' : '/community/food-drives');
    } else if (n.data?.application_id || n.data?.activity_id) {
      navigate(canonicalRole === 'ngo' ? '/ngo/community-hub' : '/community/volunteer');
    } else if (n.data?.report_id) {
      navigate(canonicalRole === 'ngo' ? '/ngo/community-hub' : '/community/report-waste');
    } else if (n.data?.claimId || n.type?.includes('claim')) {
      navigate(canonicalRole === 'donor' ? '/donor-donations' : '/my-claims');
    } else if (n.data?.taskId || n.type?.includes('rider') || n.type?.includes('transit')) {
      if (canonicalRole === 'rider') navigate('/rider-dashboard');
      else if (canonicalRole === 'donor') navigate('/donor-donations');
      else navigate('/my-claims');
    } else if (n.relatedFoodId) {
      navigate(`/donations/${n.relatedFoodId}`);
    } else if (n.type?.includes('donation')) {
      navigate(canonicalRole === 'community' ? '/community/find-ngos' : '/discover');
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>Notifications</h1>
          <p className={styles.pageSubtitle}>{notifs.filter(n => !n.isRead).length} unread</p>
        </div>
        {notifs.some(n => !n.isRead) && (
          <button className={styles.primaryBtn} onClick={markAll}>
            <CheckCheck size={15} /> Mark all read
          </button>
        )}
      </div>
      {loading ? <PageLoader /> : notifs.length === 0 ? (
        <EmptyState icon={<Bell size={28} />} title="No notifications yet" description="We will notify you about food listings, pickups, and important updates." />
      ) : (
        <div className={nstyles.list}>
          {notifs.map(n => (
            <div key={n.id} className={`${nstyles.item} ${!n.isRead ? nstyles.unread : ''}`} onClick={() => markOne(n)}>
              <div className={nstyles.dot} style={{ background: n.isRead ? 'var(--color-border)' : 'var(--color-primary)' }} />
              <div className={nstyles.content}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <h3 className={nstyles.title}>{n.title}</h3>
                  {n.type && (
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        padding: '2px 7px',
                        borderRadius: 999,
                        background: '#fff7ed',
                        color: '#c2410c',
                        flexShrink: 0,
                      }}
                    >
                      {String(n.type).replace(/_/g, ' ')}
                    </span>
                  )}
                </div>
                <p className={nstyles.body}>{n.body}</p>
                <span className={nstyles.time}>{formatDistanceToNow(new Date(n.createdAt), { addSuffix: true })}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
