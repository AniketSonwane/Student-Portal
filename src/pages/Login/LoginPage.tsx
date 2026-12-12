import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  GraduationCap,
  ShieldAlert,
  Mail,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { ThemeToggle } from '../../components/common/ThemeToggle';
import { APP_CONFIG, ROUTES } from '../../utils/constants';
import { adminSheetService } from '../../services/adminSheetService';
import { profileService } from '../../services/profile';

const decodeGoogleJwt = (token: string): { email?: string; name?: string; picture?: string } | null => {
  try {
    const base64Url = token.split('.')[1];
    if (!base64Url) return null;
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch {
    return null;
  }
};

export const LoginPage: React.FC = () => {
  const { loginWithGoogle, isLoading, error, clearError, isPortalLocked, lockReason, checkPortalLock } = useAuth();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const gsiButtonRef = useRef<HTMLDivElement>(null);
  const [hasGsiButton, setHasGsiButton] = useState(false);

  // Preload lock status (forced refresh) and warm up student directory in background on mount
  useEffect(() => {
    try {
      const blockedMsg = sessionStorage.getItem('student_portal_blocked_reason');
      if (blockedMsg) {
        setLocalError(blockedMsg);
        sessionStorage.removeItem('student_portal_blocked_reason');
      }
    } catch {}

    checkPortalLock(true);
    profileService.fetchAllStudents(false);

    // Poll live lock status every 3 seconds while on login screen so maintenance activates instantly
    const interval = setInterval(() => {
      checkPortalLock(true);
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  // Initialize Google Identity Services if client ID is configured
  useEffect(() => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
    if (!clientId || clientId.includes('your_google_client_id')) return;

    const initGoogleAuth = () => {
      if (window.google?.accounts?.id) {
        try {
          window.google.accounts.id.initialize({
            client_id: clientId,
            callback: async (response: any) => {
              if (response.credential) {
                setSubmitting(true);
                setLocalError(null);

                // Direct check: if authorized administrator signs in, open admin dashboard directly
                const decoded = decodeGoogleJwt(response.credential);
                if (decoded?.email && adminSheetService.isAuthorizedAdminEmail(decoded.email)) {
                  adminSheetService.setAdminAuthenticated(true, {
                    email: decoded.email,
                    name: decoded.name || 'Administrator',
                    picture: decoded.picture,
                  });

                  setSubmitting(false);
                  navigate(ROUTES.ADMIN);
                  return;
                }

                // Regular student login flow
                const res = await loginWithGoogle(response.credential);
                setSubmitting(false);
                if (res.isAdmin) {
                  navigate(ROUTES.ADMIN);
                } else if (res.success) {
                  navigate(ROUTES.DASHBOARD);
                }
              }
            },
            auto_select: false,
            cancel_on_tap_outside: true,
          });

          if (gsiButtonRef.current) {
            gsiButtonRef.current.innerHTML = '';
            const containerW = gsiButtonRef.current.clientWidth || 280;
            const buttonWidth = Math.min(300, Math.max(200, Math.floor(containerW - 12)));
            window.google.accounts.id.renderButton(gsiButtonRef.current, {
              type: 'standard',
              theme: document.documentElement.classList.contains('dark') ? 'filled_black' : 'outline',
              size: 'large',
              width: buttonWidth,
              text: 'continue_with',
              shape: 'rectangular',
              logo_alignment: 'left',
            });
            setHasGsiButton(true);
          }

          window.google.accounts.id.prompt();
        } catch (err) {
          console.warn('Google Identity Services init error:', err);
        }
      }
    };

    if (window.google?.accounts?.id) {
      initGoogleAuth();
    } else {
      const interval = setInterval(() => {
        if (window.google?.accounts?.id) {
          clearInterval(interval);
          initGoogleAuth();
        }
      }, 200);
      return () => clearInterval(interval);
    }
  }, [loginWithGoogle, navigate]);

  const handleGoogleSignInClick = () => {
    clearError();
    setLocalError(null);
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

    if (!clientId || clientId.includes('your_google_client_id')) {
      setLocalError(
        'Google Client ID is missing. In Netlify Site Settings > Environment variables, ensure VITE_GOOGLE_CLIENT_ID is set, then trigger "Clear cache and deploy site".'
      );
      return;
    }

    if (!window.google) {
      setLocalError(
        'Google Sign-In services could not load. Please check your internet connection or disable ad blockers and refresh.'
      );
      return;
    }

    // Primary: Open standard Google Sign-In popup using Google OAuth 2.0 Token Client
    if (window.google?.accounts?.oauth2) {
      try {
        setSubmitting(true);
        const tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: 'email profile openid',
          callback: async (tokenResponse: any) => {
            if (tokenResponse.error) {
              setSubmitting(false);
              setLocalError(`Google Sign-In notice: ${tokenResponse.error_description || tokenResponse.error}`);
              return;
            }

            if (tokenResponse.access_token) {
              try {
                const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                  headers: { Authorization: `Bearer ${tokenResponse.access_token}` },
                });
                if (!userRes.ok) {
                  throw new Error(`Profile fetch failed (${userRes.status})`);
                }
                const userInfo = await userRes.json();
                const userEmail = (userInfo.email || '').trim().toLowerCase();

                if (!userEmail) {
                  setSubmitting(false);
                  setLocalError('Could not retrieve email from Google profile.');
                  return;
                }

                // Check Admin authorization
                if (adminSheetService.isAuthorizedAdminEmail(userEmail)) {
                  adminSheetService.setAdminAuthenticated(true, {
                    email: userEmail,
                    name: userInfo.name || 'Administrator',
                    picture: userInfo.picture,
                  });
                  setSubmitting(false);
                  navigate(ROUTES.ADMIN);
                  return;
                }

                // Student login
                const res = await loginWithGoogle('', userEmail, userInfo.picture);
                setSubmitting(false);
                if (res.isAdmin) {
                  navigate(ROUTES.ADMIN);
                } else if (res.success) {
                  navigate(ROUTES.DASHBOARD);
                }
              } catch (fetchErr: any) {
                setSubmitting(false);
                setLocalError('Failed to verify Google account: ' + (fetchErr?.message || 'Network error'));
              }
            } else {
              setSubmitting(false);
            }
          },
        });

        tokenClient.requestAccessToken({ prompt: 'select_account' });
        return;
      } catch (err: any) {
        setSubmitting(false);
        console.warn('OAuth tokenClient failed, attempting prompt fallback:', err);
      }
    }

    // Fallback: One-tap prompt
    if (window.google?.accounts?.id) {
      window.google.accounts.id.prompt((notification: any) => {
        if (notification.isNotDisplayed()) {
          const reason = notification.getNotDisplayedReason?.() || 'restricted by browser';
          setLocalError(
            `Google prompt not displayed (${reason}). Please ensure this domain is added to Authorized JavaScript Origins in Google Cloud Console.`
          );
        }
      });
    }
  };

  return (
    <div className="flex-1 flex flex-col justify-between p-2 sm:p-4 bg-transparent text-slate-900 dark:text-slate-100 transition-colors duration-200">
      {/* Top Header */}
      <header className="w-full max-w-5xl mx-auto flex items-center justify-between py-2 px-1">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-[#16161B] border border-slate-700/50 dark:border-[#8048A8]/40 flex items-center justify-center text-[#F8D299] shadow-sm flex-shrink-0">
            <GraduationCap className="w-4 h-4" />
          </div>
          <span className="font-bold text-xs sm:text-sm tracking-tight text-slate-900 dark:text-white truncate">
            {APP_CONFIG.name}
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
          <ThemeToggle />
        </div>
      </header>

      {/* Main Login Card Section */}
      <main className="flex-1 flex items-center justify-center py-2 sm:py-4">
        <div className="w-full max-w-md">
          <div className="bg-white/95 dark:bg-[#0A0A0D]/95 backdrop-blur-md border border-slate-200/90 dark:border-[#222228] rounded-2xl shadow-card dark:shadow-card-dark p-5 sm:p-6 transition-all duration-200 relative overflow-hidden">
            {/* Highlight gradient bar at top of card */}
            <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[#8048A8] to-[#F8D299] opacity-75" />

            {/* Logo and Welcome header */}
            <div className="text-center mb-4 sm:mb-5">
              <div className="inline-flex w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-slate-900 dark:bg-[#141418] border border-slate-800 dark:border-[#2A2A32] text-[#F8D299] items-center justify-center shadow-md mb-3.5 relative group">
                <GraduationCap className="w-6 h-6 sm:w-7 sm:h-7" />
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#8048A8] border-2 border-white dark:border-[#0A0A0D]" />
              </div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Student Portal
              </h1>
            </div>

            {/* Maintenance Mode / Portal Locked Notice */}
            {isPortalLocked && (
              <div
                className="mb-5 p-3.5 sm:p-4 rounded-xl border border-rose-300/80 dark:border-rose-900/60 bg-rose-50/90 dark:bg-rose-950/40 text-xs transition-all animate-fade-in shadow-xs"
                role="alert"
              >
                <div className="flex items-start gap-2.5">
                  <div className="w-6 h-6 rounded-lg bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center flex-shrink-0 mt-0.5 shadow-xs">
                    <Lock className="w-3.5 h-3.5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <p className="font-bold text-rose-900 dark:text-rose-200 text-xs flex items-center gap-1.5">
                        <span>Portal Under Maintenance</span>
                      </p>
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-200/90 dark:bg-rose-900/80 text-rose-800 dark:text-rose-300 uppercase tracking-wider">
                        Locked
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 text-xs leading-relaxed break-words mb-1.5">
                      {lockReason || 'The student portal is temporarily locked by the administrator for maintenance.'}
                    </p>
                    <p className="text-[11px] text-rose-700 dark:text-rose-400 font-medium">
                      Student logins are currently paused.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Error Notification */}
            {(!isPortalLocked && (localError || (error && !error.toLowerCase().includes('session')))) && (
              <div
                className={`mb-5 p-3.5 sm:p-4 rounded-xl border text-xs transition-all animate-shake ${
                  (localError || error || '').toLowerCase().includes('lock') ||
                  (localError || error || '').toLowerCase().includes('maintenance')
                    ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-900/60 text-rose-900 dark:text-rose-200'
                    : 'bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200'
                }`}
                role="alert"
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold mb-1 text-rose-900 dark:text-rose-100">
                      {(localError || error || '').toLowerCase().includes('lock') ||
                      (localError || error || '').toLowerCase().includes('maintenance')
                        ? 'Portal Locked'
                        : (localError || error || '').toLowerCase().includes('blocked')
                        ? 'Account Access Blocked'
                        : 'Sign-In Notice'}
                    </p>
                    <p className="leading-relaxed text-slate-700 dark:text-slate-300 break-words">
                      {localError || error}
                    </p>
                    <div className="mt-2.5 pt-2 border-t border-slate-200/60 dark:border-zinc-800/60 flex items-center justify-between gap-2">
                      <a
                        href={APP_CONFIG.adminContactUrl}
                        className="inline-flex items-center gap-1 font-semibold text-[#8048A8] dark:text-[#D1A7FF] hover:underline truncate text-[11px]"
                      >
                        <Mail className="w-3 h-3 flex-shrink-0" />
                        <span>Contact Admin</span>
                      </a>
                      <button
                        onClick={() => {
                          clearError();
                          setLocalError(null);
                        }}
                        className="text-slate-500 dark:text-slate-400 hover:text-slate-700 underline text-[11px] flex-shrink-0"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Google Sign-In Container */}
            <div className="space-y-4">
              {/* Native Google Sign-In Button Mount */}
              <div ref={gsiButtonRef} className="flex items-center justify-center w-full max-w-full py-1 min-h-[48px] overflow-visible" />

              {/* Styled Fallback / Direct Google Sign In Button */}
              {!hasGsiButton && (
                <button
                  type="button"
                  id="google-signin-btn"
                  onClick={handleGoogleSignInClick}
                  disabled={isLoading || submitting}
                  className="w-full min-h-[48px] py-3 px-4 rounded-xl border border-slate-300 dark:border-[#2A2A32] bg-white dark:bg-[#121216] hover:bg-slate-50 dark:hover:bg-[#18181F] active:scale-[0.99] text-slate-800 dark:text-slate-100 font-medium text-sm flex items-center justify-center gap-3 shadow-sm hover:shadow transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-[#8048A8] disabled:opacity-60 disabled:cursor-not-allowed group touch-manipulation"
                >
                  {/* Google SVG Logo */}
                  <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.65v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.14z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                    />
                  </svg>

                  <span className="font-semibold text-sm group-hover:text-slate-900 dark:group-hover:text-white leading-tight">
                    {isLoading || submitting ? 'Signing In...' : 'Sign in with Google'}
                  </span>
                </button>
              )}
            </div>

            {/* Terms and Conditions Link */}
            <div className="mt-4 text-center">
              <Link
                to={ROUTES.TERMS}
                className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white underline transition-colors py-1 touch-manipulation"
              >
                <span>Terms and Conditions</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default LoginPage;
