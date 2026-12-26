import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { MESSAGES } from './locales';
import {
  DEFAULT_LOCALE,
  LOCALE_OPTIONS,
  LOCALE_STORAGE_KEY,
  type Locale,
  type Messages,
} from './types';

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: Messages;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function isSupportedLocale(value: unknown): value is Locale {
  return value === 'zh' || value === 'en' || value === 'ja';
}

function readInitialLocale(): Locale {
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isSupportedLocale(saved)) return saved;
  } catch {
    // Ignore storage access errors in private browsing modes
  }
  return DEFAULT_LOCALE;
}

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<Locale>(readInitialLocale);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota or private mode errors
    }
  }, []);

  const t = MESSAGES[locale];

  useEffect(() => {
    const meta = LOCALE_OPTIONS.find((opt) => opt.code === locale) ?? LOCALE_OPTIONS[0];
    document.documentElement.lang = meta.htmlLang;
    document.title = t.brand.pageTitle;
  }, [locale, t.brand.pageTitle]);

  const value = useMemo<I18nContextValue>(
    () => ({ locale, setLocale, t }),
    [locale, setLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}
