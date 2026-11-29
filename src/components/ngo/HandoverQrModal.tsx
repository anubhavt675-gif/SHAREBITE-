import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  KeyRound,
  Loader2,
  QrCode,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { NgoClaim } from '../../services/claims';
import { NGOPortalApi } from '../../services/ngoPortalApi';
import type { DeliveryVerification } from '../../types';

interface HandoverQrModalProps {
  claim: NgoClaim;
  onClose: () => void;
  onVerified: () => void;
}

/**
 * Deterministic 21x21 QR-style matrix SVG seeded from verification token.
 * Provides offline-safe visual scanning representation alongside manual OTP/QR input.
 */
function buildDeterministicMatrix(seedText: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const placeFinder = (rowOffset: number, colOffset: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[rowOffset + r][colOffset + c] = border || inner;
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= size - 8;
      const inBottomLeft = r >= size - 8 && c < 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;
      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      grid[r][c] = (hash & 1) === 1;
    }
  }
  return grid;
}

export default function HandoverQrModal({ claim, onClose, onVerified }: HandoverQrModalProps) {
  const [tokenInfo, setTokenInfo] = useState<DeliveryVerification | null>(null);
  const [loadingToken, setLoadingToken] = useState(true);
  const [codeInput, setCodeInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifiedNote, setVerifiedNote] = useState('');
  const [error, setError] = useState('');
  const [cameraActive, setCameraActive] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingToken(true);
    setError('');
    NGOPortalApi.generateHandoverVerification(claim.deliveryTaskId || null, claim.id)
      .then((res) => {
        if (!active) return;
        setTokenInfo(res);
      })
      .catch((e: any) => {
        if (!active) return;
        setError(e?.message || 'Unable to generate handover verification token.');
      })
      .finally(() => {
        if (active) setLoadingToken(false);
      });
    return () => {
      active = false;
    };
  }, [claim.id, claim.deliveryTaskId]);

  const stopCamera = () => {
    if (scanTimerRef.current) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => () => stopCamera(), []);

  const matrix = useMemo(
    () => buildDeterministicMatrix(tokenInfo?.qrToken || claim.pickupCode || claim.id),
    [tokenInfo?.qrToken, claim.pickupCode, claim.id]
  );

  const handleVerify = async (value: string, method: 'otp' | 'qr_scan' | 'manual_token') => {
    const trimmed = value.trim();
    if (!trimmed) {
      setError('Enter the 6-digit OTP or QR token shown by the rider / donor.');
      return;
    }
    setVerifying(true);
    setError('');
    try {
      const res = await NGOPortalApi.verifyHandoverToken({
        claimId: claim.id,
        taskId: claim.deliveryTaskId || null,
        codeOrQr: trimmed,
        method,
      });
      setVerifiedNote(
        res.safetyNote || 'Handover verified! Complete Food Safety Inspection before adding stock to inventory.'
      );
      stopCamera();
      setTimeout(() => {
        onVerified();
      }, 750);
    } catch (e: any) {
      setError(e?.message || 'Verification failed. Check code and try again.');
    } finally {
      setVerifying(false);
    }
  };

  const handleStartCameraScan = async () => {
    setError('');
    const Detector = (window as any).BarcodeDetector;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera is unavailable on this browser. Enter the OTP or QR token manually below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
      if (Detector) {
        const detector = new Detector({ formats: ['qr_code'] });
        scanTimerRef.current = window.setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const barcodes = await detector.detect(videoRef.current);
            const hit = barcodes?.[0]?.rawValue;
            if (hit) {
              setCodeInput(hit);
              await handleVerify(hit, 'qr_scan');
            }
          } catch {
            // Keep scanning until valid QR frame
          }
        }, 450);
      } else {
        setError('Live BarcodeDetector API not supported in this browser — enter the token manually below.');
      }
    } catch {
      setError('Camera permission denied. Enter the 6-digit OTP or QR token manually.');
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(15, 23, 42, 0.56)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      data-testid="handover-qr-modal"
    >
      <div
        style={{
          background: '#ffffff',
          borderRadius: 20,
          maxWidth: 460,
          width: '100%',
          padding: 22,
          border: '1px solid #f1e4d3',
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.25)',
          position: 'relative',
        }}
      >
        <button
          type="button"
          onClick={() => {
            stopCamera();
            onClose();
          }}
          aria-label="Close handover verification"
          style={{
            position: 'absolute',
            top: 14,
            right: 14,
            width: 30,
            height: 30,
            borderRadius: '50%',
            border: '1px solid #e2e8f0',
            background: '#fff',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <X size={15} />
        </button>

        <h3 style={{ margin: '0 0 6px', fontSize: 18, color: '#192538', display: 'flex', alignItems: 'center', gap: 8 }}>
          <QrCode size={18} color="#ea580c" />
          Delivery Handover Verification
        </h3>
        <p style={{ margin: '0 0 14px', fontSize: 12.5, color: '#475569' }}>
          Verify physical arrival of <strong>{claim.foodTitle || 'Food Collection'}</strong> using the single-use OTP or QR token.
        </p>

        {loadingToken ? (
          <div style={{ padding: 28, textAlign: 'center', color: '#64748b' }}>
            <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px', color: '#ea580c' }} />
            Generating handover token...
          </div>
        ) : tokenInfo ? (
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', background: '#fffaf4', border: '1px solid #f1e4d3', borderRadius: 14, padding: 12, marginBottom: 14 }}>
            <svg width={96} height={96} viewBox="0 0 21 21" aria-label="Handover QR code" style={{ flexShrink: 0, background: '#fff', padding: 4, borderRadius: 8, border: '1px solid #e7dfd3' }}>
              {matrix.map((row, r) =>
                row.map((on, c) =>
                  on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#192538" /> : null
                )
              )}
            </svg>
            <div style={{ fontSize: 12.5, color: '#334155', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div>
                <span style={{ color: '#64748b' }}>Handover OTP:</span>{' '}
                <strong data-testid="handover-otp-display" style={{ fontSize: 16, letterSpacing: 1.5, color: '#ea580c' }}>
                  {tokenInfo.otpCode}
                </strong>
              </div>
              <div style={{ fontSize: 11.5, color: '#475569', wordBreak: 'break-all' }}>
                QR Token: <strong data-testid="handover-qr-token">{tokenInfo.qrToken}</strong>
              </div>
              <div style={{ fontSize: 11, color: '#64748b' }}>
                Attempts: {tokenInfo.attemptsCount}/{tokenInfo.maxAttempts} ·{' '}
                {tokenInfo.isUsed ? 'Already Verified' : 'Single-use Active'}
              </div>
            </div>
          </div>
        ) : null}

        {cameraActive && (
          <div style={{ marginBottom: 12, borderRadius: 12, overflow: 'hidden', border: '1px solid #e2e8f0' }}>
            <video ref={videoRef} muted playsInline style={{ width: '100%', maxHeight: 180, objectFit: 'cover' }} />
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <input
            type="text"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="Enter 6-digit OTP or SBH-... QR token"
            data-testid="handover-code-input"
            style={{
              flex: 1,
              border: '1px solid #e2d9cc',
              borderRadius: 10,
              padding: '9px 12px',
              fontSize: 13.5,
              textTransform: 'uppercase',
            }}
          />
          <button
            type="button"
            onClick={cameraActive ? stopCamera : handleStartCameraScan}
            title="Scan QR with camera"
            style={{
              border: '1px solid #e2d9cc',
              background: '#fffaf4',
              borderRadius: 10,
              padding: '0 12px',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 12.5,
              fontWeight: 700,
              color: '#334155',
            }}
          >
            <Camera size={14} /> {cameraActive ? 'Stop' : 'Scan'}
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', borderRadius: 10, padding: '8px 10px', fontSize: 11.5, marginBottom: 12 }}>
          <ShieldAlert size={14} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>QR / OTP verifies handover identity only. Complete the Food Safety Checklist before inventory admission.</span>
        </div>

        {error && (
          <div style={{ color: '#b91c1c', background: '#fef2f2', padding: '8px 10px', borderRadius: 8, fontSize: 12.5, marginBottom: 10 }}>
            {error}
          </div>
        )}

        {verifiedNote && (
          <div style={{ color: '#15803d', background: '#f0fdf4', padding: '8px 10px', borderRadius: 8, fontSize: 12.5, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
            <CheckCircle2 size={15} /> {verifiedNote}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            style={{
              border: '1px solid #e2d9cc',
              background: '#fff',
              borderRadius: 10,
              padding: '9px 14px',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            Close
          </button>
          <button
            type="button"
            disabled={verifying || Boolean(tokenInfo?.isUsed)}
            onClick={() => handleVerify(codeInput, codeInput.toUpperCase().startsWith('SBH-') ? 'manual_token' : 'otp')}
            data-testid="submit-handover-verify-btn"
            style={{
              border: 'none',
              background: '#ea580c',
              color: '#fff',
              borderRadius: 10,
              padding: '9px 16px',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            {verifying ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
            Verify Handover
          </button>
        </div>
      </div>
    </div>
  );
}
