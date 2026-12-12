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

const THEME_TRANSITION_DURATION_MS = 900;

/**
 * Generate a sequence of smooth, water-like fluid ripple clip-path keyframes
 * radiating from (originX, originY) with gentle surface-tension slosh.
 */
function buildWaterFluidKeyframes(originX: number, originY: number, maxRadius: number): Keyframe[] {
  const vertexCount = 96;
  const steps = 16;
  const keyframes: Keyframe[] = [];

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    // Fluid water-drop curve: responsive spread with a silky surface settle
    const tIn = Math.pow(t, 1.15);
    const tOut = Math.pow(1 - t, 2.2);
    const ease = tIn + tOut === 0 ? t : tIn / (tIn + tOut);

    const baseRadius = ease * maxRadius * 1.22;
    // Smooth ripple envelope that swells mid-flow and flattens cleanly at the edges
    const envelope = Math.sin(Math.PI * Math.pow(t, 0.75));

    const points: string[] = [];
    for (let i = 0; i < vertexCount; i++) {
      const angle = (i / vertexCount) * Math.PI * 2;
      // Low-frequency travelling waves for rounded, sloshing water contours
      const ripple1 = Math.sin(angle * 3 + t * 3.2);
      const ripple2 = Math.cos(angle * 5 - t * 2.4 + 0.7);
      const ripple3 = Math.sin(angle * 2 - t * 1.8 + 1.4);
      const wave = 0.45 * ripple1 + 0.30 * ripple2 + 0.25 * ripple3;

      const r = Math.max(0, baseRadius * (1 + envelope * 0.16 * wave));

      const px = (originX + Math.cos(angle) * r).toFixed(1);
      const py = (originY + Math.sin(angle) * r).toFixed(1);
      points.push(`${px}px ${py}px`);
    }

    keyframes.push({
      offset: t,
      clipPath: `polygon(${points.join(', ')})`,
    });
  }

  return keyframes;
}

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
          buildWaterFluidKeyframes(x, y, endRadius),
          {
            duration: THEME_TRANSITION_DURATION_MS,
            easing: 'linear',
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
      }, 900);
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
