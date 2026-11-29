import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { normalizeRole } from '../../services/auth';
import { NGOPortalApi } from '../../services/ngoPortalApi';
import type { NGOVerificationRecord } from '../../types';
import styles from './NGOPortalSubpages.module.css';

export default function VerificationPage() {
  const { user, refreshUser } = useAuth();
  const userId = user?.id;
  const role = normalizeRole(user?.role);

  const [record, setRecord] = useState<NGOVerificationRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [orgName, setOrgName] = useState(user?.organizationName || user?.name || '');
  const [regNumber, setRegNumber] = useState(user?.registrationNumber || '');
  const [regType, setRegType] = useState('NGO Darpan / 12A / 80G');
  const [contactPerson, setContactPerson] = useState(user?.name || '');
  const [contactPhone, setContactPhone] = useState(user?.phone || '');
  const [address, setAddress] = useState(user?.location?.address || '');
  const [city, setCity] = useState(user?.location?.city || '');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState(user?.location?.pincode || '');
  const [docPaths, setDocPaths] = useState<string[]>([]);

  const loadVerification = useCallback(async () => {
    if (!userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const latest = await NGOPortalApi.getMyVerificationStatus(userId);
      setRecord(latest);
      if (latest) {
        setOrgName(latest.organizationName);
        setRegNumber(latest.registrationNumber);
        setRegType(latest.registrationType);
        setContactPerson(latest.contactPerson);
        setContactPhone(latest.contactPhone || '');
        setAddress(latest.address);
        setCity(latest.city || '');
        setStateName(latest.state || '');
        setPincode(latest.pincode || '');
        setDocPaths(latest.documentPaths || []);
      }
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    loadVerification();
    if (!userId) return;
    const sub = NGOPortalApi.subscribeToExtendedNgoTables(userId, () => {
      loadVerification();
      refreshUser();
    });
    return () => sub.unsubscribe();
  }, [userId, loadVerification, refreshUser]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !userId) return;
    setUploadingFile(true);
    setBanner(null);
    try {
      const path = await NGOPortalApi.uploadVerificationDocument(userId, file);
      setDocPaths((prev) => [...prev, path]);
      setBanner({ kind: 'ok', text: `Uploaded "${file.name}" securely to private verification storage.` });
    } catch (err: any) {
      setBanner({ kind: 'err', text: err?.message || 'Document upload failed.' });
    } finally {
      setUploadingFile(false);
      e.target.value = '';
    }
  };

  const handlePreviewDoc = async (path: string) => {
    const url = await NGOPortalApi.getVerificationDocSignedUrl(path);
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      setBanner({ kind: 'err', text: 'Unable to open signed document link.' });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || submitting) return;
    if (!orgName.trim() || !regNumber.trim() || !contactPerson.trim() || !address.trim()) {
      setBanner({ kind: 'err', text: 'Please fill Organization Name, Registration Number, Contact Person, and Address.' });
      return;
    }
    setSubmitting(true);
    setBanner(null);
    try {
      await NGOPortalApi.submitNgoVerification({
        organizationName: orgName.trim(),
        registrationNumber: regNumber.trim(),
        registrationType: regType.trim(),
        contactPerson: contactPerson.trim(),
        contactPhone: contactPhone.trim() || undefined,
        address: address.trim(),
        city: city.trim() || undefined,
        state: stateName.trim() || undefined,
        pincode: pincode.trim() || undefined,
        documentPaths: docPaths,
      });
      setBanner({ kind: 'ok', text: 'Verification documents submitted! Admin review typically completes within 24 hours.' });
      await loadVerification();
    } catch (err: any) {
      setBanner({ kind: 'err', text: err?.message || 'Verification submission failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  if (role !== 'ngo' && role !== 'admin') {
    return (
      <div style={{ maxWidth: 620, margin: '40px auto', padding: '0 20px' }}>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 28, marginBottom: 16 }}>Verification Center</h1>
        <div className={styles.formCard}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <ShieldCheck size={28} color="#ea580c" />
            <div>
              <h2 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>Account Verification</h2>
              <p style={{ fontSize: 13.5, color: '#64748b', margin: '3px 0 0' }}>
                Verified badge builds community trust for Donors, Riders, and Partner NGOs.
              </p>
            </div>
          </div>
          <p style={{ fontSize: 14, lineHeight: 1.65, color: '#475569' }}>
            Status: <strong>{user?.isVerified ? 'Verified Partner' : 'Pending Review'}</strong>. Contact{' '}
            <a href="mailto:verify@sharebite.in" style={{ color: '#ea580c', fontWeight: 600 }}>
              verify@sharebite.in
            </a>{' '}
            if you need document assistance.
          </p>
        </div>
      </div>
    );
  }

  const effectiveStatus = user?.isVerified
    ? 'verified'
    : record?.status || 'pending';

  return (
    <div className={styles.page}>
      <header className={styles.headerRow}>
        <div className={styles.titleBlock}>
          <h1>NGO Registration &amp; Trust Verification</h1>
          <p>
            Submit your legal NGO registration details and supporting documents for ShareBite Admin verification. Files are stored in encrypted private Storage.
          </p>
        </div>
        <span
          className={`${styles.pill} ${
            effectiveStatus === 'verified'
              ? styles.pillGreen
              : effectiveStatus === 'rejected'
                ? styles.pillRed
                : effectiveStatus === 'under_review'
                  ? styles.pillBlue
                  : styles.pillAmber
          }`}
          data-testid="ngo-verification-status-badge"
        >
          {effectiveStatus === 'verified' && <CheckCircle2 size={13} />}
          {effectiveStatus === 'rejected' && <ShieldAlert size={13} />}
          {(effectiveStatus === 'pending' || effectiveStatus === 'under_review') && <Clock size={13} />}
          {effectiveStatus.replace('_', ' ')}
        </span>
      </header>

      {banner && (
        <div className={banner.kind === 'ok' ? styles.bannerOk : styles.bannerErr}>
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700, color: 'inherit' }}
          >
            Dismiss
          </button>
        </div>
      )}

      {record?.status === 'rejected' && record.rejectionReason && (
        <div className={styles.bannerErr}>
          <span>
            <strong>Review Note:</strong> {record.rejectionReason} — please update details or re-upload clear documents and resubmit below.
          </span>
        </div>
      )}

      {loading ? (
        <div className={styles.emptyPanel}>
          <Loader2 size={28} className="animate-spin" style={{ color: '#ea580c', margin: '0 auto 10px' }} />
          <p>Loading verification record...</p>
        </div>
      ) : (
        <form className={styles.formCard} onSubmit={handleSubmit} data-testid="ngo-verification-form">
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label className={styles.fieldLabel}>Organization Name *</label>
              <input className={styles.input} value={orgName} onChange={(e) => setOrgName(e.target.value)} required />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel}>Registration Number (Darpan / Trust / 12A) *</label>
              <input
                className={styles.input}
                placeholder="e.g. HR/2021/0294812"
                value={regNumber}
                onChange={(e) => setRegNumber(e.target.value)}
                required
                data-testid="verification-reg-number"
              />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel}>Registration Type</label>
              <select className={styles.select} value={regType} onChange={(e) => setRegType(e.target.value)}>
                <option value="NGO Darpan / 12A / 80G">NGO Darpan / 12A / 80G</option>
                <option value="Society Registration Act">Society Registration Act</option>
                <option value="Public Charitable Trust">Public Charitable Trust</option>
                <option value="Section 8 Company">Section 8 Company</option>
              </select>
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel}>Authorized Contact Person *</label>
              <input className={styles.input} value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} required />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel}>Contact Phone</label>
              <input className={styles.input} value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel}>Registered Street Address *</label>
              <input className={styles.input} value={address} onChange={(e) => setAddress(e.target.value)} required />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel}>City</label>
              <input className={styles.input} value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel}>State</label>
              <input className={styles.input} value={stateName} onChange={(e) => setStateName(e.target.value)} />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel}>PIN Code</label>
              <input className={styles.input} value={pincode} onChange={(e) => setPincode(e.target.value)} />
            </div>
          </div>

          <div style={{ marginTop: 18, padding: 14, background: '#fffaf4', border: '1px dashed #fdba74', borderRadius: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <strong style={{ fontSize: 13.5, color: '#9a3412' }}>Supporting Registration Documents (Private Storage)</strong>
                <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                  Upload Registration Certificate, 12A/80G, or Darpan PDF / image (max 8 MB per file).
                </p>
              </div>
              <label className={styles.outlineBtn} style={{ cursor: 'pointer' }}>
                {uploadingFile ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                Upload Document
                <input
                  type="file"
                  accept=".pdf,image/*"
                  onChange={handleFileChange}
                  style={{ display: 'none' }}
                  disabled={uploadingFile}
                />
              </label>
            </div>

            {docPaths.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 }}>
                {docPaths.map((p) => (
                  <div
                    key={p}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      background: '#ffffff',
                      border: '1px solid #f1e4d3',
                      borderRadius: 8,
                      padding: '6px 10px',
                      fontSize: 12.5,
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <FileText size={13} color="#ea580c" /> {p.split('/').pop()}
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePreviewDoc(p)}
                      style={{
                        border: 'none',
                        background: 'none',
                        color: '#2563eb',
                        fontWeight: 700,
                        fontSize: 12,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      View <ExternalLink size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
            <button
              type="submit"
              className={styles.primaryBtn}
              disabled={submitting}
              data-testid="submit-ngo-verification-btn"
            >
              {submitting ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
              {record ? 'Update & Resubmit Verification' : 'Submit NGO Verification'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
