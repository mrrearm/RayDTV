import React from 'react';
import { Grid3X3, Tv } from 'lucide-react';
import type { AppView } from '../types/tv';

interface HeaderProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  onOpenRemote: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'diretta', label: 'Diretta' },
  { id: 'canali', label: 'Canali' },
  { id: 'guida', label: 'Guida TV' },
  { id: 'preferiti', label: 'Preferiti' },
];

export const Header: React.FC<HeaderProps> = ({
  activeView,
  onChangeView,
  onOpenRemote,
}) => {
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#0A0C10]/95 pt-[var(--safe-area-inset-top,env(safe-area-inset-top,0px))] backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line Brand Wordmark with TV Icon */}
        <button
          type="button"
          onClick={() => onChangeView('diretta')}
          className="inline-flex items-center gap-2.5 font-display text-lg font-semibold tracking-tight text-[#F4F5F7] transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0C10] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span
            aria-hidden="true"
            className="flex h-7 w-7 items-center justify-center rounded-md bg-[#2563EB] text-white"
          >
            <Tv className="h-4 w-4" />
          </span>
          <span>RayDTV</span>
        </button>

        {/* Zone 2: Clean Single-Line Navigation Links */}
        <nav
          aria-label="Navigazione principale"
          className="hidden md:flex items-center gap-7"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeView(item.id)}
                className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:text-white ${
                  isActive
                    ? 'text-[#F4F5F7]'
                    : 'text-[#9BA3B0] hover:text-[#E2E6EC]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#3B82F6]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenRemote}
            className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0C10] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Grid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Telecomando</span>
          </button>
        </div>
      </div>

      {/* Mobile Navigation Bar (Compact, well within 15% sticky budget) */}
      <nav
        aria-label="Navigazione mobile"
        className="flex md:hidden items-center justify-around border-t border-white/[0.06] px-2"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeView(item.id)}
              className={`relative px-2 py-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive ? 'text-white' : 'text-[#9BA3B0]'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2 bottom-0 h-[2px] bg-[#3B82F6]"
                />
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
};
