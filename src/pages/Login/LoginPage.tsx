import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  ShieldAlert,
  Mail,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { useTheme } from '../../hooks/useTheme';
import { useAuth } from '../../hooks/useAuth';
import { SignInFrame, GoogleSignInButton } from '../../components/common/SignInFrame';
import { APP_CONFIG, ROUTES } from '../../utils/constants';

export const LoginPage: React.FC = () => {
  const { loginWithGoogle, isLoading, error, clearError, isPortalLocked, lockReason, checkPortalLock } = useAuth();
  const navigate = useNavigate();
  const { theme } = useTheme();
  const signIn = useRef({ loginWithGoogle, navigate });
  const renderedTheme = useRef<string | null>(null);

  // Keep the SDK callback current without replacing its iframe on portal updates.
  React.useLayoutEffect(() => {
    signIn.current = { loginWithGoogle, navigate };
  }, [loginWithGoogle, navigate]);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const gsiButtonRef = useRef<HTMLDivElement>(null);
  const [hasGsiButton, setHasGsiButton] = useState(false);


  useEffect(() => {
    try {
      const blockedMsg = sessionStorage.getItem('student_portal_blocked_reason');
      if (blockedMsg) {
        setLocalError(blockedMsg);
        sessionStorage.removeItem('student_portal_blocked_reason');
      }
    } catch {}

    checkPortalLock(true);

  }, []);

  // Initialize Google Identity Services if client ID is configured
  useEffect(() => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
    if (!clientId || clientId.includes('your_google_client_id')) return;

    const initGoogleAuth = () => {
      if (window.google?.accounts?.id && gsiButtonRef.current && renderedTheme.current !== theme) {
        try {
          window.google.accounts.id.initialize({
            client_id: clientId,
            callback: async (response: any) => {
              if (response.credential) {
                setSubmitting(true);
                setLocalError(null);


                const { loginWithGoogle, navigate } = signIn.current;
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
              theme: theme === 'dark' ? 'filled_black' : 'outline',
              size: 'large',
              width: buttonWidth,
              text: 'continue_with',
              shape: 'rectangular',
              logo_alignment: 'left',
            });
            renderedTheme.current = theme;
            setHasGsiButton(true);
          }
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
  }, [theme]);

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
                const res = await loginWithGoogle(tokenResponse.access_token, 'access');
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
    <SignInFrame>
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

            <GoogleSignInButton gsiButtonRef={gsiButtonRef} hasGsiButton={hasGsiButton}
              busy={isLoading || submitting} onClick={handleGoogleSignInClick} />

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
    </SignInFrame>
  );
};

export default LoginPage;
