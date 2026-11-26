import React, { useMemo, useState } from 'react';
import { Play, Search, Star, X } from 'lucide-react';
import type {
  BroadcasterGroup,
  ChannelCategory,
  ChannelEpg,
  TvChannel,
} from '../types/tv';
import {
  BROADCASTER_GROUPS_ORDER,
  CATEGORIES_ORDER,
} from '../data/italianChannelsMeta';
import {
  findEpgForChannel,
  formatLcn,
  formatRomeTime,
  getLiveProgramState,
} from '../utils/epgHelpers';
import { ChannelLogo } from './ChannelLogo';

interface ChannelDirectoryProps {
  channels: TvChannel[];
  activeChannelId: string;
  epgByKey: Record<string, ChannelEpg>;
  favoriteIds: Set<string>;
  nowMs: number;
  onWatchChannel: (channel: TvChannel) => void;
  onToggleFavorite: (channelId: string) => void;
}

export const ChannelDirectory: React.FC<ChannelDirectoryProps> = ({
  channels,
  activeChannelId,
  epgByKey,
  favoriteIds,
  nowMs,
  onWatchChannel,
  onToggleFavorite,
}) => {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ChannelCategory | 'Tutti'>('Tutti');
  const [selectedGroup, setSelectedGroup] = useState<BroadcasterGroup | 'Tutti'>('Tutti');
  const [onlyGlobalStreams, setOnlyGlobalStreams] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return channels.filter((ch) => {
      if (selectedCategory !== 'Tutti' && ch.category !== selectedCategory) return false;
      if (selectedGroup !== 'Tutti' && ch.group !== selectedGroup) return false;
      if (onlyGlobalStreams && ch.isGeoRestrictedOnly) return false;
      if (!q) return true;
      const lcnStr = ch.lcn !== null ? String(ch.lcn) : '';
      return (
        ch.name.toLowerCase().includes(q) ||
        lcnStr === q ||
        lcnStr.startsWith(q) ||
        ch.group.toLowerCase().includes(q) ||
        ch.category.toLowerCase().includes(q)
      );
    });
  }, [channels, query, selectedCategory, selectedGroup, onlyGlobalStreams]);

  const nationalCount = useMemo(
    () => channels.filter((c) => c.isNational).length,
    [channels]
  );

  return (
    <section className="space-y-6">
      {/* Header & Summary */}
      <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl [text-wrap:balance]">
            Tutti i canali del digitale terrestre
          </h1>
          <p className="mt-1.5 text-sm text-[#9BA3B0]">
            {channels.length} emittenti italiane in chiaro · {nationalCount} canali nazionali LCN e TV regionali in diretta.
          </p>
        </div>

        {/* Search & Global Filter */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#7C8698]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cerca per nome, LCN o editore..."
              aria-label="Cerca canali"
              className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#11141B] pr-8 pl-9 text-sm text-white placeholder-[#6B7485] focus:border-[#3B82F6] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Cancella ricerca"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#7C8698] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setOnlyGlobalStreams((v) => !v)}
            className={`h-10 rounded-lg border px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              onlyGlobalStreams
                ? 'border-[#3B82F6] bg-[#2563EB]/15 text-[#93C5FD]'
                : 'border-white/[0.1] bg-[#11141B] text-[#CBD5E1] hover:border-white/20'
            }`}
          >
            {onlyGlobalStreams ? 'Solo senza geo-blocco: Attivo' : 'Filtra senza geo-blocco'}
          </button>
        </div>
      </div>

      {/* Category & Broadcaster Filter Bars */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCategory('Tutti')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              selectedCategory === 'Tutti'
                ? 'bg-[#2563EB] text-white'
                : 'bg-[#11141B] text-[#9BA3B0] hover:bg-[#191E29] hover:text-white'
            }`}
          >
            Tutte le categorie
          </button>
          {CATEGORIES_ORDER.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-[#11141B] text-[#9BA3B0] hover:bg-[#191E29] hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/[0.06] pt-3 text-xs">
          <span className="font-medium text-[#7C8698]">Editore:</span>
          <button
            type="button"
            onClick={() => setSelectedGroup('Tutti')}
            className={`transition-colors whitespace-nowrap cursor-pointer ${
              selectedGroup === 'Tutti'
                ? 'font-semibold text-white underline underline-offset-4 decoration-[#3B82F6]'
                : 'text-[#9BA3B0] hover:text-white'
            }`}
          >
            Tutti
          </button>
          {BROADCASTER_GROUPS_ORDER.map((grp) => (
            <button
              key={grp}
              type="button"
              onClick={() => setSelectedGroup(grp)}
              className={`transition-colors whitespace-nowrap cursor-pointer ${
                selectedGroup === grp
                  ? 'font-semibold text-white underline underline-offset-4 decoration-[#3B82F6]'
                  : 'text-[#9BA3B0] hover:text-white'
              }`}
            >
              {grp}
            </button>
          ))}
        </div>
      </div>

      {/* Results Count */}
      <div className="flex items-center justify-between text-xs text-[#8A94A6]">
        <span className="font-mono-tabular">
          {filtered.length} canali visualizzati
        </span>
        {(query || selectedCategory !== 'Tutti' || selectedGroup !== 'Tutti' || onlyGlobalStreams) && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSelectedCategory('Tutti');
              setSelectedGroup('Tutti');
              setOnlyGlobalStreams(false);
            }}
            className="text-[#60A5FA] hover:underline cursor-pointer"
          >
            Ripristina filtri
          </button>
        )}
      </div>

      {/* Channel Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#11141B] px-6 py-16 text-center">
          <p className="font-display text-base font-semibold text-white">
            Nessun canale corrisponde ai criteri selezionati
          </p>
          <p className="mt-1.5 text-sm text-[#8A94A6]">
            Prova a rimuovere uno dei filtri attivi per tornare all’elenco completo.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((ch) => {
            const isPlaying = ch.id === activeChannelId;
            const isFav = favoriteIds.has(ch.id);
            const epg = findEpgForChannel(ch, epgByKey);
            const { now, progress } = getLiveProgramState(epg, nowMs);

            return (
              <article
                key={ch.id}
                className={`group flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                  isPlaying
                    ? 'border-[#3B82F6]/60 bg-[#151C2B]'
                    : 'border-white/[0.08] bg-[#11141B] hover:border-white/[0.16] hover:bg-[#151923]'
                }`}
              >
                <div>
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
                          {ch.category} · {ch.group}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleFavorite(ch.id)}
                      aria-label={
                        isFav
                          ? `Rimuovi ${ch.name} dai preferiti`
                          : `Aggiungi ${ch.name} ai preferiti`
                      }
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors cursor-pointer ${
                        isFav
                          ? 'text-[#F59E0B] hover:bg-white/[0.06]'
                          : 'text-[#647084] hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      <Star className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  {/* Live EPG or Channel Description */}
                  <div className="mt-4 min-h-[44px]">
                    {now ? (
                      <>
                        <div className="flex items-center justify-between gap-2 text-xs text-[#8A94A6]">
                          <span className="truncate font-medium text-[#E2E6EC]">
                            {now.title}
                          </span>
                          <span className="font-mono-tabular shrink-0 text-[11px]">
                            {formatRomeTime(now.start)}
                          </span>
                        </div>
                        <div className="mt-2 h-[2px] w-full overflow-hidden rounded-full bg-white/[0.08]">
                          <div
                            className="h-full bg-[#3B82F6]"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                      </>
                    ) : (
                      <p className="line-clamp-2 text-xs leading-relaxed text-[#8A94A6]">
                        {ch.description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                  <span className="text-[11px] text-[#7C8698] truncate">
                    {ch.sources[0]?.streamType === 'dash'
                      ? 'Shaka ClearKey · Audio IT'
                      : ch.isGeoRestrictedOnly
                        ? 'Solo territorio IT'
                        : 'Flusso aperto HD'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onWatchChannel(ch)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    <span>{isPlaying ? 'In riproduzione' : 'Guarda'}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
