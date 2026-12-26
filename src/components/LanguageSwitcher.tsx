import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Languages } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { LOCALE_OPTIONS } from '../i18n/types';

export const LanguageSwitcher: React.FC = () => {
  const { locale, setLocale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const activeOption =
    LOCALE_OPTIONS.find((opt) => opt.code === locale) ?? LOCALE_OPTIONS[0];

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t.langSwitcher.ariaLabel}
        title={t.langSwitcher.title}
        className="liquid-chip-active inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold leading-none text-white whitespace-nowrap transition hover:brightness-105 active:scale-[0.97] cursor-pointer"
      >
        <Languages className="h-3.5 w-3.5 shrink-0 text-white" aria-hidden="true" />
        <span>{activeOption.buttonLabel}</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 text-blue-100 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t.langSwitcher.ariaLabel}
          className="liquid-glass absolute right-0 top-full mt-1.5 z-50 w-[158px] rounded-2xl p-1.5 shadow-xl"
        >
          <div className="relative z-10 flex flex-col gap-0.5">
            <div className="px-2 py-1 text-xs font-semibold text-slate-500 border-b border-slate-200/80 mb-0.5 whitespace-nowrap">
              {t.langSwitcher.menuHeader}
            </div>
            {LOCALE_OPTIONS.map((opt) => {
              const active = opt.code === locale;
              return (
                <button
                  key={opt.code}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    setLocale(opt.code);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-xs whitespace-nowrap transition cursor-pointer ${
                    active
                      ? 'liquid-key-active font-bold text-blue-800'
                      : 'border border-transparent font-medium text-slate-700 hover:bg-white/90 hover:text-slate-950'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`font-mono text-xs font-bold ${
                        active ? 'text-blue-600' : 'text-slate-400'
                      }`}
                    >
                      {opt.iso}
                    </span>
                    <span>{opt.nativeLabel}</span>
                  </span>
                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-blue-600" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
