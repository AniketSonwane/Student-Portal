export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

const DISMISS_KEY = 'student_portal_pwa_install_dismissed_at';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

const notify = () => {
  listeners.forEach((cb) => cb());
};

let initialized = false;

export const pwaService = {
  init(): void {
    if (initialized || typeof window === 'undefined') return;
    initialized = true;

    window.addEventListener('beforeinstallprompt', (e: Event) => {
      e.preventDefault();
      deferredInstallPrompt = e as BeforeInstallPromptEvent;
      notify();
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      notify();
    });

    if ('serviceWorker' in navigator && import.meta.env.PROD) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
          // Service worker registration is progressive; ignore errors cleanly
        });
      });
    }
  },

  subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },

  isStandalone(): boolean {
    if (typeof window === 'undefined') return false;
    const nav = window.navigator as Navigator & { standalone?: boolean };
    return (
      Boolean(nav.standalone) ||
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches
    );
  },

  isIOS(): boolean {
    if (typeof window === 'undefined') return false;
    const ua = window.navigator.userAgent || '';
    const isAppleMobile = /iPhone|iPad|iPod/i.test(ua);
    const isIpadOS =
      navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
    return isAppleMobile || isIpadOS;
  },

  canPromptNativeInstall(): boolean {
    return Boolean(deferredInstallPrompt);
  },

  isDismissedRecently(): boolean {
    try {
      const raw = localStorage.getItem(DISMISS_KEY);
      if (!raw) return false;
      const ts = parseInt(raw, 10);
      return !isNaN(ts) && Date.now() - ts < DISMISS_TTL_MS;
    } catch {
      return false;
    }
  },

  dismissPrompt(): void {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
    notify();
  },

  async triggerInstall(): Promise<'accepted' | 'dismissed' | 'ios-guide' | 'unavailable'> {
    if (deferredInstallPrompt) {
      try {
        await deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          deferredInstallPrompt = null;
        }
        notify();
        return choice.outcome;
      } catch {
        return 'unavailable';
      }
    }
    if (this.isIOS() && !this.isStandalone()) {
      return 'ios-guide';
    }
    return 'unavailable';
  },
};
