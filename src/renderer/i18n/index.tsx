import React, { createContext, useContext, useMemo } from 'react';
import { en, type TranslationDict } from './en';
import { fa } from './fa';
import type { LanguageMode } from '@shared/types';

export interface I18nContextValue {
  lang: 'en' | 'fa';
  isRtl: boolean;
  persianDigits: boolean;
  t: (key: keyof TranslationDict, ...args: (string | number)[]) => string;
  units: { b: string; kb: string; mb: string; gb: string; tb: string; perSec: string };
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function resolveLanguage(mode: LanguageMode): 'en' | 'fa' {
  if (mode === 'PERSIAN') return 'fa';
  if (mode === 'ENGLISH') return 'en';
  const nav = typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : 'en';
  return nav.startsWith('fa') ? 'fa' : 'en';
}

export function I18nProvider({
  languageMode,
  persianDigits,
  children,
}: {
  languageMode: LanguageMode;
  persianDigits: boolean;
  children: React.ReactNode;
}) {
  const value = useMemo<I18nContextValue>(() => {
    const lang = resolveLanguage(languageMode);
    const dict = lang === 'fa' ? fa : en;
    const t = (key: keyof TranslationDict, ...args: (string | number)[]) => {
      let str = dict[key] ?? en[key] ?? String(key);
      args.forEach((arg, idx) => {
        str = str.replace(`{${idx}}`, String(arg));
      });
      return str;
    };
    return {
      lang,
      isRtl: lang === 'fa',
      persianDigits,
      t,
      units: {
        b: dict.unitB,
        kb: dict.unitKb,
        mb: dict.unitMb,
        gb: dict.unitGb,
        tb: dict.unitTb,
        perSec: dict.unitPerSec,
      },
    };
  }, [languageMode, persianDigits]);

  return React.createElement(I18nContext.Provider, { value }, children);
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
