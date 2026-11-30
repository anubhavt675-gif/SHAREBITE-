import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  User, Phone, Mail, MapPin, Lock, Eye, EyeOff,
  ArrowRight, Loader2, CheckCircle2, AlertCircle,
  Search, Users, HeartHandshake, Sparkles, Bell, Zap, ClipboardCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { AuthService, getRoleDashboardPath } from '../../services/auth';
import communityPhoto from '../../assets/community_member_photo.jpg';
import leafTopLeft from '../../assets/leaf_tl_pure.png';
import leafBottomLeft from '../../assets/leaf_bl_pure.png';
import leafTopRight from '../../assets/leaf_tr_pure.png';
import styles from './CommunityAuth.module.css';

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
    </svg>
  );
}

function ShareBiteLogoFull({ compact = false }: { compact?: boolean }) {
  return (
    <div className={styles.logoFull}>
      <div className={compact ? styles.logoIconCompact : styles.logoIcon}>
        <Users size={compact ? 16 : 19} color="#FFFFFF" />
      </div>
      <div className={styles.logoText}>
        <span className={compact ? styles.logoNameCompact : styles.logoName}>
          <span className={styles.logoShareDark}>Share</span>
          <span className={styles.logoBiteOrange}>Bite</span>
        </span>
        <span className={compact ? styles.logoTaglineCompact : styles.logoTagline}>Share Food. Share Hope.</span>
      </div>
    </div>
  );
}

interface CommunityAuthPageProps {
  initialMode?: 'register' | 'login';
}

export default function CommunityAuthPage({ initialMode = 'register' }: CommunityAuthPageProps) {
  const { signup, login, signInWithGoogle } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const isLoginRoute = location.pathname.includes('/login');
  const [mode, setMode] = useState<'register' | 'login'>(isLoginRoute ? 'login' : initialMode);

  // Registration fields
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [cityArea, setCityArea] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  // Login options
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [navSearchQuery, setNavSearchQuery] = useState('');

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mismatchRedirect, setMismatchRedirect] = useState<{ path: string; label: string } | null>(null);
  const [createdSuccess, setCreatedSuccess] = useState(false);
  const [needsEmailConfirm, setNeedsEmailConfirm] = useState(false);
  const [suggestRegister, setSuggestRegister] = useState(false);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const handleModeSwitch = (nextMode: 'register' | 'login') => {
    setError(null);
    setMismatchRedirect(null);
    setCreatedSuccess(false);
    setNeedsEmailConfirm(false);
    setSuggestRegister(false);
    setResendStatus(null);
    setMode(nextMode);
    navigate(nextMode === 'login' ? '/login/community' : '/register/community', { replace: true });
  };

  const handleResendConfirmation = async () => {
    setResendStatus(null);
    setResending(true);
    try {
      await AuthService.resendConfirmationEmail(email.trim(), 'community');
      setResendStatus('Verification email resent! Please check your Inbox and Spam folder.');
    } catch (err: any) {
      setResendStatus(err?.message || 'Could not resend verification email. Please wait a moment and try again.');
    } finally {
      setResending(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setMismatchRedirect(null);
    setNeedsEmailConfirm(false);
    setSuggestRegister(false);
    setResendStatus(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle('community');
    } catch (err: any) {
      setError(err?.message || 'Google authentication is unavailable right now.');
      setGoogleLoading(false);
    }
  };

  const handleNavSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = navSearchQuery.trim();
    navigate(q ? `/ngo-search?q=${encodeURIComponent(q)}` : '/ngo-search');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMismatchRedirect(null);
    setNeedsEmailConfirm(false);
    setSuggestRegister(false);
    setResendStatus(null);

    if (mode === 'login') {
      if (!email.trim() || !password) {
        setError('Please enter both your email address and password.');
        return;
      }
      setLoading(true);
      try {
        const loggedInUser = await login(email.trim(), password, 'community');
        const dest = getRoleDashboardPath(loggedInUser.role);
        if (dest) navigate(dest, { replace: true });
      } catch (err: any) {
        const msg = err?.message || 'Login failed. Please verify your credentials.';
        const lowerMsg = msg.toLowerCase();
        if (msg.includes('ROLE_MISMATCH:')) {
          const match = msg.match(/portal at (\/login\/[a-z]+)/);
          const redirectPath = match ? match[1] : '/login';
          const readable = redirectPath.includes('acceptor')
            ? 'NGO / Acceptor Portal'
            : redirectPath.includes('rider')
            ? 'Rider Portal'
            : 'Food Donor Portal';
          setMismatchRedirect({ path: redirectPath, label: readable });
          setError(msg.replace('ROLE_MISMATCH: ', ''));
        } else if (lowerMsg.includes('email not confirmed')) {
          setNeedsEmailConfirm(true);
          setError(
            'Your email address has not been verified yet. Please click the confirmation link sent to your email (check Spam too), or use "Continue with Google" for instant sign-in.'
          );
        } else if (lowerMsg.includes('invalid login credentials')) {
          setSuggestRegister(true);
          setError(
            'Incorrect email or password — or you have not created a Community Member account with this email yet (Donor, Rider, and NGO accounts are separate).'
          );
        } else {
          setError(msg);
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    // Registration validation
    if (!fullName.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }
    if (!cityArea.trim()) {
      setError('Please enter your city or local area so we can connect you with nearby NGOs.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Password and confirm password do not match.');
      return;
    }
    if (!acceptedTerms) {
      setError('Please accept the ShareBite Terms & Privacy Policy to create your community account.');
      return;
    }

    setLoading(true);
    try {
      const res = await signup({
        name: fullName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        role: 'community',
        password,
        city: cityArea.trim(),
      });

      if (res.sessionExists) {
        const dest = getRoleDashboardPath(res.user.role);
        if (dest) navigate(dest, { replace: true });
        return;
      }

      try {
        const loggedIn = await login(email.trim(), password, 'community');
        const dest = getRoleDashboardPath(loggedIn.role);
        if (dest) {
          navigate(dest, { replace: true });
          return;
        }
      } catch {
        // Email confirmation is required before first login
      }

      setCreatedSuccess(true);
    } catch (err: any) {
      setError(err?.message || 'Registration failed. Please check your details and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.page}>
      <img src={leafTopLeft} className={styles.leafTopLeft} alt="" aria-hidden="true" />
      <img src={leafBottomLeft} className={styles.leafBottomLeft} alt="" aria-hidden="true" />
      <img src={leafTopRight} className={styles.leafTopRight} alt="" aria-hidden="true" />

      {/* Top Navigation */}
      <header className={styles.navbar}>
        <div className={styles.navInner}>
          <Link to="/" className={styles.navLogo}>
            <ShareBiteLogoFull />
          </Link>

          <nav className={styles.navLinks}>
            <Link to="/" className={`${styles.navLink} ${styles.navLinkActive}`}>Home</Link>
            <Link to="/about" className={styles.navLink}>About</Link>
            <Link to="/how-it-works" className={styles.navLink}>How It Works</Link>
            <Link to="/impact" className={styles.navLink}>Impact</Link>
            <Link to="/partners" className={styles.navLink}>Partners</Link>
          </nav>

          <div className={styles.navRight}>
            <form onSubmit={handleNavSearchSubmit} className={styles.navSearch}>
              <Search size={14} className={styles.navSearchIcon} />
              <input
                type="text"
                value={navSearchQuery}
                onChange={(e) => setNavSearchQuery(e.target.value)}
                placeholder="Search food, NGOs, or location..."
                className={styles.navSearchInput}
              />
            </form>
            <Link to="/register" className={styles.navGetStartedBtn}>
              Get Started <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </header>

      {/* Main Split Portal */}
      <main className={styles.main}>
        {/* Left Editorial Hero */}
        <section className={styles.heroSection}>
          <div className={styles.heroBadge}>
            <Users size={14} />
            <span>COMMUNITY MEMBER</span>
          </div>

          {mode === 'register' ? (
            <>
              <h1 className={styles.heroTitle}>
                <span className={styles.heroTitleRow}>
                  <span className={styles.heroTitleGreen}>Join hands,</span>
                  <span className={styles.sparkleWrap} aria-hidden="true">
                    <Sparkles size={24} color="#F45100" />
                  </span>
                </span>
                <span className={styles.heroTitleOrange}>spread hope.</span>
              </h1>
              <p className={styles.heroPara}>
                Support food drives, volunteer for local initiatives, request dignified food assistance, and be part of a hunger-free future across India.
              </p>
              <div className={styles.impactRow}>
                <div className={styles.impactItem}>
                  <div className={styles.impactIcon}><HeartHandshake size={18} /></div>
                  <span>Support Food Drives</span>
                </div>
                <div className={styles.impactItem}>
                  <div className={styles.impactIcon}><Users size={18} /></div>
                  <span>Volunteer Nearby</span>
                </div>
                <div className={styles.impactItem}>
                  <div className={styles.impactIcon}><Sparkles size={18} /></div>
                  <span>Create Real Impact</span>
                </div>
              </div>
            </>
          ) : (
            <>
              <h1 className={styles.heroTitle}>
                <span className={styles.heroTitleRow}>
                  <span className={styles.heroTitleGreen}>Come back,</span>
                  <span className={styles.sparkleWrap} aria-hidden="true">
                    <Sparkles size={24} color="#F45100" />
                  </span>
                </span>
                <span className={styles.heroTitleOrange}>make a difference.</span>
              </h1>
              <p className={styles.heroPara}>
                Access community opportunities, discover verified NGOs nearby, join upcoming food drives, and track support requests in your area.
              </p>
              <div className={styles.impactRow}>
                <div className={styles.impactItem}>
                  <div className={styles.impactIcon}><ClipboardCheck size={18} /></div>
                  <span>Track Requests</span>
                </div>
                <div className={styles.impactItem}>
                  <div className={styles.impactIcon}><Bell size={18} /></div>
                  <span>Stay Updated</span>
                </div>
                <div className={styles.impactItem}>
                  <div className={styles.impactIcon}><Zap size={18} /></div>
                  <span>Help Faster</span>
                </div>
              </div>
            </>
          )}

          <div className={styles.handwrittenNote}>
            <span>Good food.</span>
            <span>Real people.</span>
            <span>Real impact. ❤️</span>
          </div>
        </section>

        {/* Center Circular Photo */}
        <div className={styles.photoCol} aria-hidden="true">
          <div className={styles.photoAura} />
          <div className={styles.floatingLeaf}>
            <svg width="42" height="54" viewBox="0 0 44 58" fill="none">
              <path d="M22 2C12 10 6 24 8 38C10 52 20 57 28 55C36 53 41 41 39 27C37 13 29 4 22 2Z" fill="#194D3A" />
              <path d="M22 4C21 20 18 36 12 52" stroke="#EAF4EC" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </div>
          <div className={styles.photoCircle}>
            <img
              src={communityPhoto}
              alt="ShareBite community volunteer helping serve meals"
              className={styles.photoImg}
            />
          </div>
        </div>

        {/* Right Card */}
        <aside className={styles.cardContainer}>
          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <ShareBiteLogoFull compact />
              <div className={styles.cardBadge}>
                <Users size={11} />
                <span>COMMUNITY MEMBER</span>
              </div>
            </div>

            <h2 className={styles.cardTitle}>
              {mode === 'login' ? (
                <>Log In to <span className={styles.cardTitleHighlight}>Community Portal</span></>
              ) : (
                <>Create Your <span className={styles.cardTitleHighlight}>Community</span> Account</>
              )}
            </h2>
            <p className={styles.cardSubtitle}>
              {mode === 'login'
                ? 'Access your community account and continue making an impact.'
                : 'Join the ShareBite community and start making a difference today.'}
            </p>

            {error && (
              <div className={styles.errorBox} role="alert">
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <div>{error}</div>
                  {mismatchRedirect && (
                    <button
                      type="button"
                      className={styles.mismatchBtn}
                      onClick={() => navigate(mismatchRedirect.path)}
                    >
                      Go to {mismatchRedirect.label} <ArrowRight size={12} />
                    </button>
                  )}
                  {needsEmailConfirm && (
                    <button
                      type="button"
                      className={styles.mismatchBtn}
                      onClick={handleResendConfirmation}
                      disabled={resending}
                    >
                      {resending ? 'Sending...' : 'Resend Verification Email'}
                    </button>
                  )}
                  {suggestRegister && (
                    <button
                      type="button"
                      className={styles.mismatchBtn}
                      onClick={() => handleModeSwitch('register')}
                    >
                      Create Community Account →
                    </button>
                  )}
                  {resendStatus && (
                    <div style={{ marginTop: 6, fontSize: '0.78rem', color: '#194d3a', fontWeight: 600 }}>
                      {resendStatus}
                    </div>
                  )}
                </div>
              </div>
            )}

            {createdSuccess ? (
              <div className={styles.successBox}>
                <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Community Account Created!</strong>
                  <p style={{ margin: '4px 0 0' }}>
                    Please click the verification link sent to <strong>{email}</strong> (check Spam too), then log in to access the Community Member Portal.
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                    <button
                      type="button"
                      onClick={() => handleModeSwitch('login')}
                      className={styles.proceedBtn}
                      style={{ marginTop: 0 }}
                    >
                      Proceed to Log In →
                    </button>
                    <button
                      type="button"
                      onClick={handleResendConfirmation}
                      disabled={resending}
                      className={styles.mismatchBtn}
                      style={{ marginTop: 0 }}
                    >
                      {resending ? 'Sending...' : 'Resend Verification Email'}
                    </button>
                  </div>
                  {resendStatus && (
                    <div style={{ marginTop: 8, fontSize: '0.78rem', fontWeight: 600 }}>
                      {resendStatus}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className={styles.form} noValidate>
                {mode === 'register' && (
                  <>
                    <div className={styles.fieldGroup}>
                      <label className={styles.fieldLabel} htmlFor="community-fullname">
                        <span>Full Name</span>
                      </label>
                      <div className={styles.inputWrap}>
                        <User size={15} className={styles.inputIcon} />
                        <input
                          id="community-fullname"
                          type="text"
                          placeholder="Enter your full name"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          className={styles.input}
                          required
                        />
                      </div>
                    </div>

                    <div className={styles.formRow2}>
                      <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel} htmlFor="community-phone">
                          <span>Mobile Number</span>
                          <span className={styles.optionalTag}>Optional</span>
                        </label>
                        <div className={styles.inputWrap}>
                          <Phone size={15} className={styles.inputIcon} />
                          <input
                            id="community-phone"
                            type="tel"
                            placeholder="10-digit number"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            className={styles.input}
                          />
                        </div>
                      </div>

                      <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel} htmlFor="community-city">
                          <span>City / Area</span>
                        </label>
                        <div className={styles.inputWrap}>
                          <MapPin size={15} className={styles.inputIcon} />
                          <input
                            id="community-city"
                            type="text"
                            placeholder="e.g. Sector 57, Gurugram"
                            value={cityArea}
                            onChange={(e) => setCityArea(e.target.value)}
                            className={styles.input}
                            required
                          />
                        </div>
                      </div>
                    </div>
                  </>
                )}

                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel} htmlFor="community-email">
                    <span>Email Address</span>
                  </label>
                  <div className={styles.inputWrap}>
                    <Mail size={15} className={styles.inputIcon} />
                    <input
                      id="community-email"
                      type="email"
                      placeholder="Enter your email address"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={styles.input}
                      required
                    />
                  </div>
                </div>

                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel} htmlFor="community-password">
                    <span>Password</span>
                  </label>
                  <div className={styles.inputWrap}>
                    <Lock size={15} className={styles.inputIcon} />
                    <input
                      id="community-password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder={mode === 'login' ? 'Enter your password' : 'Create a strong password (min 6 chars)'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={styles.input}
                      required
                    />
                    <button
                      type="button"
                      className={styles.eyeBtn}
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                {mode === 'register' && (
                  <>
                    <div className={styles.fieldGroup}>
                      <label className={styles.fieldLabel} htmlFor="community-confirm-password">
                        <span>Confirm Password</span>
                      </label>
                      <div className={styles.inputWrap}>
                        <Lock size={15} className={styles.inputIcon} />
                        <input
                          id="community-confirm-password"
                          type={showConfirmPassword ? 'text' : 'password'}
                          placeholder="Re-enter your password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          className={styles.input}
                          required
                        />
                        <button
                          type="button"
                          className={styles.eyeBtn}
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        >
                          {showConfirmPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </div>

                    <label className={styles.checkboxLabel}>
                      <input
                        type="checkbox"
                        checked={acceptedTerms}
                        onChange={(e) => setAcceptedTerms(e.target.checked)}
                      />
                      <span>
                        I agree to ShareBite&apos;s{' '}
                        <Link to="/how-it-works" target="_blank" rel="noopener noreferrer" className={styles.forgotLink}>
                          Community Guidelines &amp; Privacy Policy
                        </Link>
                        .
                      </span>
                    </label>
                  </>
                )}

                {mode === 'login' && (
                  <div className={styles.checkboxRow}>
                    <label className={styles.checkboxLabel}>
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                      />
                      <span>Remember me</span>
                    </label>
                    <Link to="/forgot-password" className={styles.forgotLink}>
                      Forgot password?
                    </Link>
                  </div>
                )}

                <button type="submit" disabled={loading || googleLoading} className={styles.ctaBtn}>
                  {loading ? (
                    <Loader2 size={17} className={styles.spinner} />
                  ) : (
                    <>
                      <span>{mode === 'login' ? 'Log In' : 'Join as Community Member'}</span>
                      <ArrowRight size={15} />
                    </>
                  )}
                </button>

                <div className={styles.dividerRow}>
                  <div className={styles.dividerLine} />
                  <span className={styles.dividerText}>Or continue with</span>
                  <div className={styles.dividerLine} />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={loading || googleLoading}
                  className={styles.googleBtn}
                >
                  {googleLoading ? <Loader2 size={16} className={styles.spinner} /> : <GoogleIcon />}
                  <span>Continue with Google</span>
                </button>

                <div className={styles.cardFooter}>
                  {mode === 'login' ? (
                    <span>
                      New here?{' '}
                      <button
                        type="button"
                        onClick={() => handleModeSwitch('register')}
                        className={styles.cardFooterLink}
                      >
                        Create account
                      </button>
                    </span>
                  ) : (
                    <span>
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => handleModeSwitch('login')}
                        className={styles.cardFooterLink}
                      >
                        Log in
                      </button>
                    </span>
                  )}
                </div>
              </form>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
