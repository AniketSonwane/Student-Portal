import { useEffect } from 'react';

/**
 * Ref-counted page scroll lock manager.
 *
 * Uses a Set of active lock tokens on `<html>` (`document.documentElement`)
 * rather than writing `document.body.style.overflow = 'unset'` directly from
 * individual modals — avoiding conflicts when multiple modals are mounted
 * (e.g., SettingsPage) and preserving CSS `overflow-x: clip`.
 */
const activeLocks = new Set<symbol>();

const applyScrollState = () => {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  const body = document.body;

  if (activeLocks.size > 0) {
    html.style.overflowY = 'hidden';
  } else {
    html.style.removeProperty('overflow-y');
    html.style.removeProperty('overflow');
    if (body) {
      body.style.removeProperty('overflow');
      body.style.removeProperty('overflow-y');
    }
  }
};

export const acquirePageScrollLock = (): (() => void) => {
  const token = Symbol('scroll-lock');
  activeLocks.add(token);
  applyScrollState();

  return () => {
    if (activeLocks.delete(token)) {
      applyScrollState();
    }
  };
};

export const resetAllPageScrollLocks = (): void => {
  activeLocks.clear();
  applyScrollState();
};

export const usePageScrollLock = (locked: boolean): void => {
  useEffect(() => {
    if (!locked) return;
    const release = acquirePageScrollLock();
    return () => {
      release();
    };
  }, [locked]);
};
