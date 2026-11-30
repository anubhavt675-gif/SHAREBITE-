import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, AlertCircle, Lock, Bell, Shield } from 'lucide-react';
import { normalizeRole } from '../../services/auth';
import { CommunityPortalService } from '../../services/communityPortal';
import type { CommunityNotificationPreferences, CommunityPrivacyPreferences } from '../../types';
import styles from './SettingsPage.module.css';

export default function SettingsPage() {
  const { user, logout, updatePassword, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [logoutLoading, setLogoutLoading] = useState(false);
  const canonicalRole = normalizeRole(user?.role);

  const [notifPrefs, setNotifPrefs] = useState<CommunityNotificationPreferences>({
    email_notifications: user?.notificationPreferences?.email_notifications ?? true,
    push_notifications: user?.notificationPreferences?.push_notifications ?? true,
    event_reminders: user?.notificationPreferences?.event_reminders ?? true,
    request_updates: user?.notificationPreferences?.request_updates ?? true,
  });

  const [privacyPrefs, setPrivacyPrefs] = useState<CommunityPrivacyPreferences>({
    hide_exact_address: user?.privacyPreferences?.hide_exact_address ?? true,
    allow_ngo_contact: user?.privacyPreferences?.allow_ngo_contact ?? true,
    share_city_only: user?.privacyPreferences?.share_city_only ?? true,
  });

  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsMsg, setPrefsMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (user?.notificationPreferences) {
      setNotifPrefs({
        email_notifications: user.notificationPreferences.email_notifications ?? true,
        push_notifications: user.notificationPreferences.push_notifications ?? true,
        event_reminders: user.notificationPreferences.event_reminders ?? true,
        request_updates: user.notificationPreferences.request_updates ?? true,
      });
    }
    if (user?.privacyPreferences) {
      setPrivacyPrefs({
        hide_exact_address: user.privacyPreferences.hide_exact_address ?? true,
        allow_ngo_contact: user.privacyPreferences.allow_ngo_contact ?? true,
        share_city_only: user.privacyPreferences.share_city_only ?? true,
      });
    }
  }, [user]);

  const handleSavePreferences = async () => {
    if (!user?.id) return;
    setSavingPrefs(true);
    setPrefsMsg(null);
    try {
      await CommunityPortalService.updateAccountPreferences(user.id, {
        notificationPreferences: notifPrefs,
        privacyPreferences: privacyPrefs,
      });
      await refreshUser();
      setPrefsMsg({ type: 'ok', text: 'Notification and privacy preferences saved.' });
    } catch (err: any) {
      setPrefsMsg({ type: 'err', text: err?.message || 'Unable to save preferences.' });
    } finally {
      setSavingPrefs(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);
    if (newPassword.length < 6) {
      setPasswordMsg({ type: 'err', text: 'New password must be at least 6 characters long.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMsg({ type: 'err', text: 'Passwords do not match.' });
      return;
    }
    setSavingPassword(true);
    try {
      await updatePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setPasswordMsg({ type: 'ok', text: 'Password updated successfully.' });
    } catch (err: any) {
      setPasswordMsg({ type: 'err', text: err?.message || 'Could not update password.' });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogout = async () => {
    setLogoutLoading(true);
    await logout();
    navigate(canonicalRole === 'community' ? '/login/community' : '/register', { replace: true });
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
            <p className={styles.settingLabel}>Account Role</p>
            <p className={styles.settingValue} style={{ textTransform: 'capitalize' }}>
              {canonicalRole === 'community' ? 'Community Member' : canonicalRole || user?.role}
            </p>
          </div>
        </div>
        {canonicalRole !== 'community' && (
          <div className={styles.settingRow}>
            <div>
              <p className={styles.settingLabel}>Verification status</p>
              <p className={styles.settingValue}>{user?.isVerified ? 'Verified ✓' : 'Not verified'}</p>
            </div>
            {!user?.isVerified && (
              <button className={styles.actionBtn} onClick={() => navigate('/verification')}>Apply</button>
            )}
          </div>
        )}
      </div>

      <div className={styles.section}>
        <h2 className={styles.sectionTitle} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Bell size={14} /> Notifications &amp; Privacy Preferences
        </h2>

        {prefsMsg && (
          <div
            style={{
              margin: '12px 24px 0',
              padding: '10px 12px',
              borderRadius: 10,
              fontSize: 13,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              background: prefsMsg.type === 'ok' ? '#EAF4EC' : '#FEF2F2',
              color: prefsMsg.type === 'ok' ? '#194D3A' : '#B91C1C',
            }}
          >
            {prefsMsg.type === 'ok' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
            <span>{prefsMsg.text}</span>
          </div>
        )}

        <div className={styles.settingRow}>
          <div>
            <p className={styles.settingLabel}>Food Request Status Updates</p>
            <p className={styles.settingDesc}>Receive live updates when NGOs review, accept, or arrange food.</p>
          </div>
          <input
            type="checkbox"
            checked={notifPrefs.request_updates}
            onChange={(e) => setNotifPrefs((p) => ({ ...p, request_updates: e.target.checked }))}
            aria-label="Food request status updates"
            style={{ width: 18, height: 18, accentColor: '#F45100' }}
          />
        </div>

        <div className={styles.settingRow}>
          <div>
            <p className={styles.settingLabel}>Food Drive &amp; Volunteer Reminders</p>
            <p className={styles.settingDesc}>Stay notified before scheduled community drives begin.</p>
          </div>
          <input
            type="checkbox"
            checked={notifPrefs.event_reminders}
            onChange={(e) => setNotifPrefs((p) => ({ ...p, event_reminders: e.target.checked }))}
            aria-label="Food drive reminders"
            style={{ width: 18, height: 18, accentColor: '#F45100' }}
          />
        </div>

        <div className={styles.settingRow}>
          <div>
            <p className={styles.settingLabel}>Email Notifications</p>
            <p className={styles.settingDesc}>Summary updates for food drives and verified volunteer certificates.</p>
          </div>
          <input
            type="checkbox"
            checked={notifPrefs.email_notifications}
            onChange={(e) => setNotifPrefs((p) => ({ ...p, email_notifications: e.target.checked }))}
            aria-label="Email notifications"
            style={{ width: 18, height: 18, accentColor: '#F45100' }}
          />
        </div>

        <div className={styles.settingRow}>
          <div>
            <p className={styles.settingLabel} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Shield size={14} /> Hide Exact Home Address Publicly
            </p>
            <p className={styles.settingDesc}>Share only city/area publicly; reveal exact details solely to an accepting verified NGO.</p>
          </div>
          <input
            type="checkbox"
            checked={privacyPrefs.hide_exact_address}
            onChange={(e) => setPrivacyPrefs((p) => ({ ...p, hide_exact_address: e.target.checked }))}
            aria-label="Hide exact home address publicly"
            style={{ width: 18, height: 18, accentColor: '#194D3A' }}
          />
        </div>

        <div className={styles.settingRow}>
          <div>
            <p className={styles.settingLabel}>Allow Verified NGO Messaging</p>
            <p className={styles.settingDesc}>Permit assigned verified NGOs to message you about active support requests.</p>
          </div>
          <input
            type="checkbox"
            checked={privacyPrefs.allow_ngo_contact}
            onChange={(e) => setPrivacyPrefs((p) => ({ ...p, allow_ngo_contact: e.target.checked }))}
            aria-label="Allow verified NGO messaging"
            style={{ width: 18, height: 18, accentColor: '#194D3A' }}
          />
        </div>

        <div className={styles.settingRow}>
          <div>
            <p className={styles.settingDesc}>Preferences sync directly to your ShareBite Supabase profile.</p>
          </div>
          <button
            type="button"
            className={styles.actionBtn}
            onClick={handleSavePreferences}
            disabled={savingPrefs}
          >
            {savingPrefs ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </div>

      <form className={styles.section} onSubmit={handlePasswordChange}>
        <h2 className={styles.sectionTitle} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Lock size={14} /> Security &amp; Password
        </h2>
        {passwordMsg && (
          <div
            style={{
              margin: '12px 24px 0',
              padding: '10px 12px',
              borderRadius: 10,
              fontSize: 13,
              background: passwordMsg.type === 'ok' ? '#EAF4EC' : '#FEF2F2',
              color: passwordMsg.type === 'ok' ? '#194D3A' : '#B91C1C',
            }}
          >
            {passwordMsg.text}
          </div>
        )}
        <div className={styles.settingRow} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
          <label className={styles.settingLabel} htmlFor="settings-new-pass">New Password</label>
          <input
            id="settings-new-pass"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Minimum 6 characters"
            style={{ padding: '9px 12px', borderRadius: 10, border: '1px solid #E5E7EB', fontSize: 13.5 }}
          />
          <label className={styles.settingLabel} htmlFor="settings-confirm-pass">Confirm New Password</label>
          <input
            id="settings-confirm-pass"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter new password"
            style={{ padding: '9px 12px', borderRadius: 10, border: '1px solid #E5E7EB', fontSize: 13.5 }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="submit" className={styles.actionBtn} disabled={savingPassword}>
              {savingPassword ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </div>
      </form>

      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Danger Zone</h2>
        <div className={styles.settingRow}>
          <div>
            <p className={styles.settingLabel}>Sign out of ShareBite</p>
            <p className={styles.settingDesc}>Sign out to return to the role selection and login screen.</p>
          </div>
          <button className={styles.dangerBtn} onClick={handleLogout} disabled={logoutLoading}>
            {logoutLoading ? 'Signing out...' : 'Sign Out'}
          </button>
        </div>
      </div>
    </div>
  );
}

