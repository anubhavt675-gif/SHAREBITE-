import { useCallback, useEffect, useState } from 'react';
import { Award, HeartHandshake, Calendar, Clock, AlertTriangle, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { CommunityPortalService } from '../../services/communityPortal';
import type { CommunityImpactSummary } from '../../types';
import styles from './CommunityPortal.module.css';

export default function CommunityImpactPage() {
  const { user } = useAuth();
  const userId = user?.id || '';

  const [impact, setImpact] = useState<CommunityImpactSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const loadImpact = useCallback(async (silent = false) => {
    if (!userId) return;
    if (!silent) setLoading(true);
    try {
      const data = await CommunityPortalService.getImpactSummary(userId);
      setImpact(data);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    loadImpact(false);
    if (!userId) return;
    const sub = CommunityPortalService.subscribeToCommunityUpdates(userId, () => loadImpact(true));
    return () => sub.unsubscribe();
  }, [userId, loadImpact]);

  const summary = impact?.summary;
  const monthly = impact?.monthly || [];
  const certificates = impact?.certificates || [];
  const maxChartVal = Math.max(
    1,
    ...monthly.map((m) => Math.max(m.meals_supported || 0, m.volunteer_hours || 0))
  );

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.pageTitle}>My Community Impact</h1>
          <p className={styles.pageSub}>
            Verified impact metrics calculated directly from completed food rescues, food drives, and NGO-verified volunteer service.
          </p>
        </div>
      </div>

      {/* Authentic Stat Cards */}
      <section className={styles.statsGrid}>
        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: '#FFF3EB', color: '#F45100' }}>
            <HeartHandshake size={18} />
          </div>
          <div className={styles.statVal}>{loading ? '—' : summary?.mealsReceived ?? 0}</div>
          <div className={styles.statLabel}>Meals Received / Supported</div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: '#EAF4EC', color: '#194D3A' }}>
            <Calendar size={18} />
          </div>
          <div className={styles.statVal}>{loading ? '—' : summary?.attendedDrives ?? 0}</div>
          <div className={styles.statLabel}>Food Drives Attended</div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: '#EFF6FF', color: '#1D4ED8' }}>
            <Clock size={18} />
          </div>
          <div className={styles.statVal}>{loading ? '—' : `${summary?.volunteerHours ?? 0}h`}</div>
          <div className={styles.statLabel}>Verified Volunteer Hours</div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: '#FEF3C7', color: '#B45309' }}>
            <AlertTriangle size={18} />
          </div>
          <div className={styles.statVal}>{loading ? '—' : summary?.reportsResolved ?? 0}</div>
          <div className={styles.statLabel}>Waste Reports Resolved</div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: '#EAF4EC', color: '#194D3A' }}>
            <Award size={18} />
          </div>
          <div className={styles.statVal}>{loading ? '—' : certificates.length}</div>
          <div className={styles.statLabel}>Verified Certificates</div>
        </div>
      </section>

      <div className={styles.splitGrid}>
        {/* Monthly Progress SVG Bar Chart */}
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>6-Month Activity Progress</h2>
          {loading ? (
            <p className={styles.pageSub}>Loading monthly data...</p>
          ) : monthly.length === 0 ? (
            <p className={styles.pageSub}>No monthly activity recorded yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${monthly.length}, minmax(0, 1fr))`, gap: 12, alignItems: 'end', height: 190, paddingTop: 18 }}>
                {monthly.map((m) => {
                  const mealH = Math.round(((m.meals_supported || 0) / maxChartVal) * 130);
                  const hourH = Math.round(((m.volunteer_hours || 0) / maxChartVal) * 130);
                  return (
                    <div key={m.month} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 136 }}>
                        <div
                          title={`${m.meals_supported} meals supported`}
                          style={{
                            width: 16,
                            height: Math.max(4, mealH),
                            background: '#F45100',
                            borderRadius: '6px 6px 2px 2px',
                          }}
                        />
                        <div
                          title={`${m.volunteer_hours} volunteer hours`}
                          style={{
                            width: 16,
                            height: Math.max(4, hourH),
                            background: '#194D3A',
                            borderRadius: '6px 6px 2px 2px',
                          }}
                        />
                      </div>
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: '#4B5563' }}>{m.month}</span>
                    </div>
                  );
                })}
              </div>
              <div style={{ display: 'flex', gap: 18, fontSize: 12.5, color: '#4B5563' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 12, height: 12, borderRadius: 3, background: '#F45100' }} /> Meals Supported
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 12, height: 12, borderRadius: 3, background: '#194D3A' }} /> Volunteer Hours
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Official Verified Volunteer Certificates */}
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>
            <Award size={18} color="#F45100" /> Verified Volunteer Certificates
          </h2>
          {loading ? (
            <p className={styles.pageSub}>Checking verified credentials...</p>
          ) : certificates.length === 0 ? (
            <div className={styles.itemCard}>
              <p style={{ margin: 0, fontSize: 13.5, color: '#4B5563', lineHeight: 1.5 }}>
                No certificates earned yet. ShareBite only issues certificates after a verified partner NGO confirms your completed volunteer activity and hours.
              </p>
            </div>
          ) : (
            <div className={styles.itemList}>
              {certificates.map((cert) => (
                <div
                  key={cert.id}
                  style={{
                    background: 'linear-gradient(135deg, #FFFFFF 0%, #F4FAF5 100%)',
                    border: '1px solid #C6E2CC',
                    borderRadius: 16,
                    padding: 16,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div className={styles.itemTop}>
                    <div>
                      <span className={`${styles.badge} ${styles.badgeGreen}`}>
                        <ShieldCheck size={12} /> NGO Verified Certificate
                      </span>
                      <h3 style={{ margin: '6px 0 2px', fontSize: 15.5, color: '#194D3A' }}>
                        {cert.activity_title}
                      </h3>
                      <div style={{ fontSize: 12.5, color: '#4B5563' }}>
                        Verified by <strong>{cert.ngo_name}</strong> · {new Date(cert.verified_at).toLocaleDateString()}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 16, fontWeight: 800, color: '#F45100' }}>{cert.hours_verified}h</div>
                      <div style={{ fontSize: 11.5, color: '#6B7280' }}>{cert.meals_supported} meals</div>
                    </div>
                  </div>
                  <div style={{ fontSize: 12, fontFamily: 'monospace', background: '#FFFFFF', border: '1px dashed #B5D7BD', borderRadius: 8, padding: '6px 10px', color: '#194D3A', fontWeight: 700 }}>
                    Certificate ID: {cert.certificate_code}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
