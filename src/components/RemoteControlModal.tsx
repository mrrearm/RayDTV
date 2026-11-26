import React, { useEffect, useMemo, useState } from 'react';
import { Delete, Search, X } from 'lucide-react';
import type { TvChannel } from '../types/tv';
import { formatLcn } from '../utils/epgHelpers';
import { ChannelLogo } from './ChannelLogo';

interface RemoteControlModalProps {
  isOpen: boolean;
  channels: TvChannel[];
  onClose: () => void;
  onSelectChannel: (channel: TvChannel) => void;
}

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export const RemoteControlModal: React.FC<RemoteControlModalProps> = ({
  isOpen,
  channels,
  onClose,
  onSelectChannel,
}) => {
  const [input, setInput] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setInput('');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const matches = useMemo(() => {
    const q = input.trim().toLowerCase();
    if (!q) {
      return channels.filter((c) => c.isNational).slice(0, 12);
    }
    const exactLcn = channels.filter(
      (c) => c.lcn !== null && String(c.lcn) === q
    );
    const others = channels.filter((c) => {
      if (exactLcn.includes(c)) return false;
      const lcnStr = c.lcn !== null ? String(c.lcn) : '';
      return (
        lcnStr.startsWith(q) ||
        c.name.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q)
      );
    });
    return [...exactLcn, ...others].slice(0, 12);
  }, [channels, input]);

  if (!isOpen) return null;

  const handleDigit = (digit: string) => {
    setInput((prev) => (prev.length < 4 ? prev + digit : prev));
  };

  const handleTuneExact = () => {
    if (matches.length > 0) {
      onSelectChannel(matches[0]);
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Telecomando LCN e ricerca rapida"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-white/[0.1] bg-[#11141B] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Telecomando digitale terrestre
            </h2>
            <p className="text-xs text-[#8A94A6]">
              Digita il numero LCN (es. 1, 5, 7, 48, 50) o il nome del canale
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi telecomando"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#9BA3B0] hover:bg-white/[0.06] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 divide-y divide-white/[0.08] sm:grid-cols-12 sm:divide-x sm:divide-y-0">
          {/* Left: Numeric Keypad */}
          <div className="p-5 sm:col-span-5">
            <div className="relative mb-4">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#7C8698]" />
              <input
                type="text"
                autoFocus
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleTuneExact();
                }}
                placeholder="LCN o nome..."
                className="font-mono-tabular h-10 w-full rounded-lg border border-white/[0.12] bg-[#0A0C10] pr-3 pl-9 text-sm font-semibold text-white placeholder-[#6B7485] focus:border-[#3B82F6] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              {KEYPAD_DIGITS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleDigit(d)}
                  className="font-mono-tabular flex h-11 items-center justify-center rounded-lg border border-white/[0.08] bg-[#171B24] text-base font-semibold text-white transition-colors hover:border-white/20 hover:bg-[#1E2431] active:scale-[0.98] cursor-pointer"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setInput((prev) => prev.slice(0, -1))}
                aria-label="Cancella cifra"
                className="flex h-11 items-center justify-center rounded-lg border border-white/[0.08] bg-[#171B24] text-[#9BA3B0] transition-colors hover:bg-[#1E2431] hover:text-white cursor-pointer"
              >
                <Delete className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => handleDigit('0')}
                className="font-mono-tabular flex h-11 items-center justify-center rounded-lg border border-white/[0.08] bg-[#171B24] text-base font-semibold text-white transition-colors hover:border-white/20 hover:bg-[#1E2431] cursor-pointer"
              >
                0
              </button>
              <button
                type="button"
                onClick={handleTuneExact}
                disabled={matches.length === 0}
                className="flex h-11 items-center justify-center rounded-lg bg-[#2563EB] text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-40 cursor-pointer"
              >
                OK
              </button>
            </div>
          </div>

          {/* Right: Live Channel Results */}
          <div className="flex max-h-[340px] flex-col sm:col-span-7">
            <div className="border-b border-white/[0.06] px-4 py-2.5 text-xs font-medium text-[#8A94A6]">
              {input ? 'Risultati sintonizzazione' : 'Canali principali LCN'}
            </div>
            <div className="custom-scrollbar flex-1 overflow-y-auto divide-y divide-white/[0.05]">
              {matches.length === 0 ? (
                <div className="px-4 py-10 text-center text-xs text-[#8A94A6]">
                  Nessun canale trovato per “{input}”.
                </div>
              ) : (
                matches.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      onSelectChannel(ch);
                      onClose();
                    }}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
                  >
                    <span className="font-mono-tabular w-8 text-right text-xs font-semibold text-[#60A5FA]">
                      {formatLcn(ch.lcn)}
                    </span>
                    <ChannelLogo channel={ch} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white">
                        {ch.name}
                      </p>
                      <p className="truncate text-xs text-[#8A94A6]">
                        {ch.category} · {ch.group}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
