import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Play, Search } from 'lucide-react';
import type { ChannelEpg, TvChannel } from '../types/tv';
import {
  findEpgForChannel,
  formatLcn,
  formatRomeClock,
  formatRomeTime,
  getLiveProgramState,
  isPrimeTimeProgram,
  isSafeHttpUrl,
} from '../utils/epgHelpers';
import { ChannelLogo } from './ChannelLogo';

interface TvGuideViewProps {
  channels: TvChannel[];
  epgByKey: Record<string, ChannelEpg>;
  epgLoading: boolean;
  epgAvailable: boolean;
  nowMs: number;
  onWatchChannel: (channel: TvChannel) => void;
}

type GuideMode = 'ora' | 'prima_serata' | 'palinsesto';

export const TvGuideView: React.FC<TvGuideViewProps> = ({
  channels,
  epgByKey,
  epgLoading,
  epgAvailable,
  nowMs,
  onWatchChannel,
}) => {
  const [mode, setMode] = useState<GuideMode>('ora');
  const [query, setQuery] = useState('');
  const [expandedChannelId, setExpandedChannelId] = useState<string | null>(null);

  const channelsWithEpg = useMemo(() => {
    const q = query.trim().toLowerCase();
    return channels
      .map((channel) => {
        const epg = findEpgForChannel(channel, epgByKey);
        const liveState = getLiveProgramState(epg, nowMs);
        const primeTime =
          epg?.today.find((p) => isPrimeTimeProgram(p)) ?? null;
        return { channel, epg, liveState, primeTime };
      })
      .filter(({ channel, epg, liveState, primeTime }) => {
        if (!epg || epg.today.length === 0) return false;
        if (mode === 'ora' && !liveState.now) return false;
        if (mode === 'prima_serata' && !primeTime) return false;
        if (!q) return true;
        return (
          channel.name.toLowerCase().includes(q) ||
          (liveState.now?.title.toLowerCase().includes(q) ?? false) ||
          (primeTime?.title.toLowerCase().includes(q) ?? false) ||
          epg.today.some((p) => p.title.toLowerCase().includes(q))
        );
      });
  }, [channels, epgByKey, nowMs, mode, query]);

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl [text-wrap:balance]">
            Guida TV Italia
          </h1>
          <p className="mt-1.5 text-sm text-[#9BA3B0]">
            Palinsesti aggiornati in tempo reale · Ora locale Roma{' '}
            <span className="font-mono-tabular text-[#E2E6EC]">
              {formatRomeClock(nowMs)}
            </span>
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          {/* Mode Segmented Control */}
          <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#11141B] p-1">
            {(
              [
                { id: 'ora', label: 'In onda ora' },
                { id: 'prima_serata', label: 'Prima serata' },
                { id: 'palinsesto', label: 'Palinsesto' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  mode === tab.id
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[#9BA3B0] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search Input */}
          <div className="relative sm:w-64">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#7C8698]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cerca programma o canale..."
              aria-label="Cerca programma o canale"
              className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#11141B] pr-3 pl-9 text-xs text-white placeholder-[#6B7485] focus:border-[#3B82F6] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Loading Skeleton */}
      {epgLoading && channelsWithEpg.length === 0 ? (
        <div className="space-y-3">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-20 animate-pulse rounded-xl border border-white/[0.06] bg-[#11141B]"
            />
          ))}
        </div>
      ) : !epgAvailable && channelsWithEpg.length === 0 ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#11141B] p-6">
            <h2 className="font-display text-base font-semibold text-white">
              Guide ufficiali delle emittenti
            </h2>
            <p className="mt-1.5 text-sm text-[#9BA3B0]">
              In versione statica (GitHub Pages o APK senza server proxy configurato), puoi consultare i palinsesti ufficiali qui sotto oppure avviare subito la diretta dei canali principali.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {channels
              .filter((c) => c.isNational && isSafeHttpUrl(c.officialUrl))
              .slice(0, 18)
              .map((ch) => (
                <div
                  key={ch.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#11141B] p-4"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono-tabular w-6 text-right text-xs font-semibold text-[#60A5FA]">
                      {formatLcn(ch.lcn)}
                    </span>
                    <ChannelLogo channel={ch} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-semibold text-white">
                        {ch.name}
                      </p>
                      <p className="truncate text-xs text-[#8A94A6]">{ch.group}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={ch.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] px-2.5 py-1.5 text-xs text-[#CBD5E1] hover:bg-white/[0.06] hover:text-white"
                    >
                      <span>Guida</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onWatchChannel(ch)}
                      className="inline-flex items-center gap-1 rounded-md bg-[#2563EB] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      <span>Live</span>
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      ) : channelsWithEpg.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#11141B] px-6 py-16 text-center">
          <p className="font-display text-base font-semibold text-white">
            Nessun programma trovato per questa selezione
          </p>
          <p className="mt-1.5 text-sm text-[#8A94A6]">
            Prova a cambiare fascia oraria o rimuovi il filtro di ricerca.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-white/[0.07] overflow-hidden rounded-xl border border-white/[0.08] bg-[#11141B]">
          {channelsWithEpg.map(({ channel, epg, liveState, primeTime }) => {
            const isExpanded = expandedChannelId === channel.id;
            const featured = mode === 'prima_serata' ? primeTime : liveState.now ?? epg?.today[0] ?? null;

            return (
              <div key={channel.id} className="p-4 transition-colors hover:bg-white/[0.02]">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  {/* Channel Identity */}
                  <div className="flex items-center gap-3.5 md:w-64 shrink-0">
                    <span className="font-mono-tabular w-7 text-right text-xs font-semibold text-[#60A5FA]">
                      {formatLcn(channel.lcn)}
                    </span>
                    <ChannelLogo channel={channel} size="sm" />
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-sm font-semibold text-white">
                        {channel.name}
                      </h3>
                      <p className="truncate text-xs text-[#8A94A6]">
                        {channel.category}
                      </p>
                    </div>
                  </div>

                  {/* Program Highlight */}
                  <div className="min-w-0 flex-1">
                    {featured && (
                      <>
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                          <span className="font-mono-tabular text-xs font-medium text-[#93C5FD]">
                            {formatRomeTime(featured.start)} – {formatRomeTime(featured.stop)}
                          </span>
                          <span className="text-sm font-semibold text-[#F1F3F6]">
                            {featured.title}
                          </span>
                        </div>
                        {featured.description && (
                          <p className="mt-1 line-clamp-1 text-xs text-[#8A94A6]">
                            {featured.description}
                          </p>
                        )}
                        {mode === 'ora' && liveState.now && (
                          <div className="mt-2 flex items-center gap-3">
                            <div className="h-[3px] max-w-xs flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                              <div
                                className="h-full bg-[#3B82F6]"
                                style={{ width: `${liveState.progress}%` }}
                              />
                            </div>
                            {liveState.next && (
                              <span className="truncate text-xs text-[#7C8698]">
                                A seguire ({formatRomeTime(liveState.next.start)}):{' '}
                                <span className="text-[#CBD5E1]">{liveState.next.title}</span>
                              </span>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedChannelId(isExpanded ? null : channel.id)
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-white/[0.06] hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      <span>{isExpanded ? 'Chiudi' : 'Orari'}</span>
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onWatchChannel(channel)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] cursor-pointer whitespace-nowrap"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      <span>Guarda</span>
                    </button>
                  </div>
                </div>

                {/* Expanded Daily Schedule */}
                {(isExpanded || mode === 'palinsesto') && epg && (
                  <div className="mt-4 grid grid-cols-1 gap-2 border-t border-white/[0.06] pt-3.5 sm:grid-cols-2 lg:grid-cols-3">
                    {epg.today
                      .filter((p) => p.stop >= nowMs - 30 * 60 * 1000)
                      .slice(0, isExpanded ? 15 : 6)
                      .map((prog, i) => {
                        const isLiveNow = prog.start <= nowMs && prog.stop > nowMs;
                        return (
                          <div
                            key={`${prog.start}-${i}`}
                            className={`rounded-lg border px-3 py-2 text-xs ${
                              isLiveNow
                                ? 'border-[#3B82F6]/45 bg-[#172033]'
                                : 'border-white/[0.06] bg-[#0D1016]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono-tabular font-medium text-[#93C5FD]">
                                {formatRomeTime(prog.start)} – {formatRomeTime(prog.stop)}
                              </span>
                              {isLiveNow && (
                                <span className="text-[10px] font-semibold text-[#FDA4AF]">
                                  IN ONDA
                                </span>
                              )}
                            </div>
                            <p className="mt-1 font-medium text-[#F1F3F6] line-clamp-1">
                              {prog.title}
                            </p>
                            {isExpanded && prog.description && (
                              <p className="mt-1 line-clamp-2 text-[11px] text-[#8A94A6]">
                                {prog.description}
                              </p>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
