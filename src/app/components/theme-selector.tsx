'use client';

import { useSyncExternalStore } from 'react';

const storageKey = 'kdp-studio-theme';
const changeEvent = 'kdp-theme-change';

function currentTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function subscribe(onChange: () => void) {
  const syncStorage = (event: StorageEvent) => {
    if (event.key !== storageKey && event.key !== null) return;
    document.documentElement.dataset.theme = event.newValue === 'dark' ? 'dark' : 'light';
    onChange();
  };
  window.addEventListener('storage', syncStorage);
  window.addEventListener(changeEvent, onChange);
  return () => {
    window.removeEventListener('storage', syncStorage);
    window.removeEventListener(changeEvent, onChange);
  };
}

export function ThemeSelector() {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => 'light');

  function setTheme(value: string) {
    const nextTheme = value === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = nextTheme;
    try { localStorage.setItem(storageKey, nextTheme); } catch { /* The current page still supports themes when storage is unavailable. */ }
    window.dispatchEvent(new Event(changeEvent));
  }

  return <div className="theme-selector" role="group" aria-label="Color theme">
    <button type="button" className="theme-option" data-theme-option="light" aria-label="Light theme" aria-pressed={theme === 'light'} title="Use light theme" onClick={() => setTheme('light')}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
      </svg>
      <span>Light</span>
    </button>
    <button type="button" className="theme-option" data-theme-option="dark" aria-label="Dark theme" aria-pressed={theme === 'dark'} title="Use dark theme" onClick={() => setTheme('dark')}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20.5 13.1A8.6 8.6 0 0 1 10.9 3.5a8.6 8.6 0 1 0 9.6 9.6Z" />
      </svg>
      <span>Dark</span>
    </button>
  </div>;
}
