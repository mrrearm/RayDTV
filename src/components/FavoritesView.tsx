import React from 'react';
import { Clock, Play, Star } from 'lucide-react';
import type { ChannelEpg, TvChannel } from '../types/tv';
import {
  findEpgForChannel,
  formatLcn,
  getLiveProgramState,
} from '../utils/epgHelpers';
import { ChannelLogo } from './ChannelLogo';

interface FavoritesViewProps {
  favoriteChannels: TvChannel[];
  recentChannels: TvChannel[];
  epgByKey: Record<string, ChannelEpg>;
  nowMs: number;
  onWatchChannel: (channel: TvChannel) => void;
  onToggleFavorite: (channelId: string) => void;
  onExploreAll: () => void;
}

export const FavoritesView: React.FC<FavoritesViewProps> = ({
  favoriteChannels,
  recentChannels,
  epgByKey,
  nowMs,
  onWatchChannel,
  onToggleFavorite,
  onExploreAll,
}) => {
  return (
    <section className="space-y-10">
      {/* Saved Favorites */}
      <div>
        <div className="border-b border-white/[0.08] pb-5">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            I tuoi canali preferiti
          </h1>
          <p className="mt-1.5 text-sm text-[#9BA3B0]">
            Accesso rapido ai canali salvati sul tuo dispositivo.
          </p>
        </div>

        {favoriteChannels.length === 0 ? (
          <div className="mt-6 rounded-xl border border-white/[0.08] bg-[#11141B] px-6 py-14 text-center">
            <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-[#171B24] text-[#9BA3B0]">
              <Star className="h-5 w-5" />
            </div>
            <h2 className="font-display text-base font-semibold text-white">
              Nessun canale nei preferiti
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-[#8A94A6]">
              Tocca l’icona stella accanto a qualsiasi canale nella diretta o nella lista completa per ritrovarlo subito qui.
            </p>
            <button
              type="button"
              onClick={onExploreAll}
              className="mt-5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] cursor-pointer"
            >
              Esplora tutti i canali
            </button>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {favoriteChannels.map((ch) => {
              const epg = findEpgForChannel(ch, epgByKey);
              const { now } = getLiveProgramState(epg, nowMs);
              return (
                <article
                  key={ch.id}
                  className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#11141B] p-4 transition-colors hover:border-white/[0.16]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <ChannelLogo channel={ch} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular text-xs font-semibold text-[#60A5FA]">
                            {formatLcn(ch.lcn)}
                          </span>
                          <h3 className="truncate font-display text-base font-semibold text-white">
                            {ch.name}
                          </h3>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[#8A94A6]">
                          {now ? now.title : `${ch.category} · ${ch.group}`}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleFavorite(ch.id)}
                      aria-label={`Rimuovi ${ch.name} dai preferiti`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#F59E0B] hover:bg-white/[0.06] cursor-pointer"
                    >
                      <Star className="h-4 w-4 fill-current" />
                    </button>
                  </div>

                  <div className="mt-4 flex justify-end border-t border-white/[0.06] pt-3">
                    <button
                      type="button"
                      onClick={() => onWatchChannel(ch)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] cursor-pointer"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      <span>Guarda in diretta</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Recently Watched */}
      {recentChannels.length > 0 && (
        <div>
          <div className="flex items-center gap-2 border-b border-white/[0.08] pb-4">
            <Clock className="h-4 w-4 text-[#8A94A6]" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold text-white">
              Visti di recente
            </h2>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {recentChannels.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => onWatchChannel(ch)}
                className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#11141B] p-3.5 text-left transition-colors hover:border-white/[0.16] hover:bg-[#151923] cursor-pointer"
              >
                <span className="font-mono-tabular w-7 text-right text-xs font-semibold text-[#60A5FA]">
                  {formatLcn(ch.lcn)}
                </span>
                <ChannelLogo channel={ch} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-sm font-semibold text-white">
                    {ch.name}
                  </p>
                  <p className="truncate text-xs text-[#8A94A6]">{ch.category}</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
