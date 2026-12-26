import React, { createContext, useContext, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

type Theme = 'light' | 'dark';

type ThemeTransitionTrigger =
  | React.MouseEvent<HTMLElement>
  | { x: number; y: number }
  | unknown;

interface ThemeContextType {
  theme: Theme;
  toggleTheme: (trigger?: ThemeTransitionTrigger) => void;
  setTheme: (theme: Theme, trigger?: ThemeTransitionTrigger) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const THEME_STORAGE_KEY = 'student_portal_theme';

function applyThemeClass(nextTheme: Theme) {
  const root = document.documentElement;
  if (nextTheme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  const metaTheme = document.getElementById('theme-color-meta') as HTMLMetaElement | null;
  if (metaTheme) {
    metaTheme.setAttribute('content', nextTheme === 'dark' ? '#000000' : '#ffffff');
  }
  localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
}

const THEME_TRANSITION_DURATION_MS = 240;

function getTransitionOrigin(trigger?: ThemeTransitionTrigger): { x: number; y: number } {
  const fallback = {
    x: typeof window !== 'undefined' ? window.innerWidth - 40 : 0,
    y: 28,
  };

  if (!trigger || typeof trigger !== 'object') {
    return fallback;
  }

  const maybeCoords = trigger as { x?: number; y?: number };
  if (typeof maybeCoords.x === 'number' && typeof maybeCoords.y === 'number') {
    return { x: maybeCoords.x, y: maybeCoords.y };
  }

  const maybeEvent = trigger as {
    clientX?: number;
    clientY?: number;
    currentTarget?: HTMLElement | null;
  };

  if (
    typeof maybeEvent.clientX === 'number' &&
    typeof maybeEvent.clientY === 'number' &&
    (maybeEvent.clientX > 0 || maybeEvent.clientY > 0)
  ) {
    return { x: maybeEvent.clientX, y: maybeEvent.clientY };
  }

  if (maybeEvent.currentTarget && typeof maybeEvent.currentTarget.getBoundingClientRect === 'function') {
    const rect = maybeEvent.currentTarget.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  }

  return fallback;
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<Theme>(() => {
    // Check saved local storage first
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY) as Theme | null;
    if (savedTheme === 'light' || savedTheme === 'dark') {
      return savedTheme;
    }
    // Check system preference
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  });

  useEffect(() => {
    applyThemeClass(theme);
  }, [theme]);

  const runThemeTransition = (next: Theme, trigger?: ThemeTransitionTrigger) => {
    if (next === theme) return;

    const doc = typeof document !== 'undefined' ? (document as Document) : null;
    if (!doc) {
      setThemeState(next);
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const anyDoc = doc as unknown as {
      startViewTransition?: (cb: () => void) => { ready?: Promise<void> };
    };

    if (!prefersReducedMotion && typeof anyDoc.startViewTransition === 'function') {
      const { x, y } = getTransitionOrigin(trigger);
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );

      const transition = anyDoc.startViewTransition(() => {
        applyThemeClass(next);
        flushSync(() => {
          setThemeState(next);
        });
      });

      transition?.ready?.then(() => {
        doc.documentElement.animate(
          [{clipPath: 'circle(0px at '+x+'px '+y+'px)'}, {clipPath:'circle('+Math.ceil(endRadius)+'px at '+x+'px '+y+'px)'}],
          {
            duration: THEME_TRANSITION_DURATION_MS,
            easing: 'ease-out',
            pseudoElement: '::view-transition-new(root)',
          }
        );
      }).catch(() => {});
      return;
    }

    // Fallback: Smooth CSS transition across surfaces, borders, text, and icons
    if (!prefersReducedMotion) {
      doc.documentElement.classList.add('theme-transitioning');
      window.setTimeout(() => {
        doc.documentElement.classList.remove('theme-transitioning');
      }, THEME_TRANSITION_DURATION_MS);
    }
    applyThemeClass(next);
    setThemeState(next);
  };

  const toggleTheme = (trigger?: ThemeTransitionTrigger) => {
    const next = theme === 'light' ? 'dark' : 'light';
    runThemeTransition(next, trigger);
  };

  const setTheme = (newTheme: Theme, trigger?: ThemeTransitionTrigger) => {
    runThemeTransition(newTheme, trigger);
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
