import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { normalizeRole, getSafeDashboardPath } from '../../services/auth';
import styles from './SettingsPage.module.css';

export default function SettingsPage() {
  const { user, logout, switchRole, isSwitchingRole } = useAuth();
  const navigate = useNavigate();
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [switchingRole, setSwitchingRole] = useState(false);
  const canonicalRole = normalizeRole(user?.role);

  const handleLogout = async () => {
    setLogoutLoading(true);
    await logout();
    navigate('/');
  };

  const handleSwitchRole = async (target: 'donor' | 'rider' | 'ngo') => {
    if (switchingRole || isSwitchingRole) return;
    setSwitchingRole(true);
    try {
      const switched = await switchRole(target);
      navigate(getSafeDashboardPath(switched.role), { replace: true });
    } catch (err) {
      console.error('Settings role switch error:', err);
    } finally {
      setSwitchingRole(false);
    }
  };

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Settings</h1>

      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Account</h2>
        <div className={styles.settingRow}>
          <div>
            <p className={styles.settingLabel}>Email address</p>
            <p className={styles.settingValue}>{user?.email}</p>
          </div>
        </div>
        <div className={styles.settingRow}>
          <div>
            <p className={styles.settingLabel}>Active Portal Role</p>
            <p className={styles.settingValue} style={{ textTransform: 'capitalize' }}>{canonicalRole || user?.role}</p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {canonicalRole !== 'donor' && (
              <button
                type="button"
                className={styles.actionBtn}
                disabled={switchingRole || isSwitchingRole}
                onClick={() => handleSwitchRole('donor')}
                style={{ background: '#F0FDF4', color: '#16A34A', borderColor: '#BBF7D0' }}
              >
                🍲 Switch to Donor
              </button>
            )}
            {canonicalRole !== 'rider' && (
              <button
                type="button"
                className={styles.actionBtn}
                disabled={switchingRole || isSwitchingRole}
                onClick={() => handleSwitchRole('rider')}
                style={{ background: '#FFF7ED', color: '#EA580C', borderColor: '#FED7AA' }}
              >
                🛵 Switch to Rider
              </button>
            )}
            {canonicalRole !== 'ngo' && (
              <button
                type="button"
                className={styles.actionBtn}
                disabled={switchingRole || isSwitchingRole}
                onClick={() => handleSwitchRole('ngo')}
                style={{ background: '#FEF3C7', color: '#D97706', borderColor: '#FCD34D' }}
              >
                🏢 Switch to NGO
              </button>
            )}
          </div>
        </div>
        <div className={styles.settingRow}>
          <div>
            <p className={styles.settingLabel}>Verification status</p>
            <p className={styles.settingValue}>{user?.isVerified ? 'Verified ✓' : 'Not verified'}</p>
          </div>
          {!user?.isVerified && (
            <button className={styles.actionBtn} onClick={() => navigate('/verification')}>Apply</button>
          )}
        </div>
      </div>

      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Danger Zone</h2>
        <div className={styles.settingRow}>
          <div>
            <p className={styles.settingLabel}>Sign out of ShareBite</p>
            <p className={styles.settingDesc}>You will be redirected to the homepage.</p>
          </div>
          <button className={styles.dangerBtn} onClick={handleLogout} disabled={logoutLoading}>
            {logoutLoading ? 'Signing out...' : 'Sign Out'}
          </button>
        </div>
      </div>
    </div>
  );
}
