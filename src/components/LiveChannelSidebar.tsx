import React, { useMemo, useState } from 'react';
import { Search, Star, X } from 'lucide-react';
import type { ChannelCategory, ChannelEpg, TvChannel } from '../types/tv';
import { CATEGORIES_ORDER } from '../data/italianChannelsMeta';
import {
  findEpgForChannel,
  formatLcn,
  getLiveProgramState,
} from '../utils/epgHelpers';
import { ChannelLogo } from './ChannelLogo';

interface LiveChannelSidebarProps {
  channels: TvChannel[];
  activeChannelId: string;
  epgByKey: Record<string, ChannelEpg>;
  favoriteIds: Set<string>;
  nowMs: number;
  onSelectChannel: (channel: TvChannel) => void;
  onToggleFavorite: (channelId: string) => void;
}

type SidebarFilter = 'Nazionali' | 'Tutti' | ChannelCategory;

const QUICK_FILTERS: SidebarFilter[] = [
  'Nazionali',
  'Tutti',
  ...CATEGORIES_ORDER,
];

export const LiveChannelSidebar: React.FC<LiveChannelSidebarProps> = ({
  channels,
  activeChannelId,
  epgByKey,
  favoriteIds,
  nowMs,
  onSelectChannel,
  onToggleFavorite,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SidebarFilter>('Nazionali');

  const filteredChannels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return channels.filter((ch) => {
      if (filter === 'Nazionali' && !q && !ch.isNational) return false;
      if (filter !== 'Nazionali' && filter !== 'Tutti' && ch.category !== filter) {
        return false;
      }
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
  }, [channels, query, filter]);

  return (
    <aside className="flex h-[560px] lg:h-[calc(100vh-116px)] lg:max-h-[780px] flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#11141B]">
      {/* Search & Category Controls */}
      <div className="border-b border-white/[0.08] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-[#F1F3F6]">
            Lista canali
          </h2>
          <span className="font-mono-tabular text-xs text-[#8A94A6]">
            {filteredChannels.length} canali
          </span>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#7C8698]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cerca canale o numero LCN..."
            aria-label="Cerca canale o numero LCN"
            className="h-9 w-full rounded-lg border border-white/[0.09] bg-[#0B0D12] pr-8 pl-9 text-xs text-[#F1F3F6] placeholder-[#6B7485] focus:border-[#3B82F6] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Cancella ricerca"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#7C8698] hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Horizontal Filter Tabs */}
        <div className="custom-scrollbar flex items-center gap-1 overflow-x-auto pb-1">
          {QUICK_FILTERS.map((item) => {
            const active = filter === item;
            return (
              <button
                key={item}
                type="button"
                onClick={() => setFilter(item)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[#9BA3B0] hover:bg-white/[0.06] hover:text-[#F1F3F6]'
                }`}
              >
                {item}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Channel Rows */}
      <div className="custom-scrollbar flex-1 overflow-y-auto divide-y divide-white/[0.05]">
        {filteredChannels.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#CBD5E1]">
              Nessun canale trovato
            </p>
            <p className="mt-1 text-xs text-[#7C8698]">
              Prova a cambiare categoria o cerca un altro numero LCN.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setFilter('Tutti');
              }}
              className="mt-4 rounded-lg border border-white/12 bg-[#171B24] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1F2533] cursor-pointer"
            >
              Mostra tutti i canali
            </button>
          </div>
        ) : (
          filteredChannels.map((ch) => {
            const isSelected = ch.id === activeChannelId;
            const isFav = favoriteIds.has(ch.id);
            const epg = findEpgForChannel(ch, epgByKey);
            const { now, progress } = getLiveProgramState(epg, nowMs);

            return (
              <div
                key={ch.id}
                className={`group flex items-center gap-3 px-3.5 py-2.5 transition-colors ${
                  isSelected
                    ? 'bg-[#1A2233]'
                    : 'hover:bg-white/[0.035]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectChannel(ch)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer focus-visible:outline-none"
                >
                  <span
                    className={`font-mono-tabular w-7 shrink-0 text-right text-xs font-semibold ${
                      isSelected ? 'text-[#60A5FA]' : 'text-[#7C8698]'
                    }`}
                  >
                    {formatLcn(ch.lcn)}
                  </span>

                  <ChannelLogo channel={ch} size="sm" />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`truncate text-sm font-medium ${
                          isSelected ? 'text-white' : 'text-[#E2E6EC]'
                        }`}
                      >
                        {ch.name}
                      </span>
                    </div>
                    <p className="truncate text-xs text-[#8A94A6]">
                      {now ? now.title : `${ch.category} · ${ch.group}`}
                    </p>
                    {now && (
                      <div className="mt-1.5 h-[2px] w-full overflow-hidden rounded-full bg-white/[0.08]">
                        <div
                          className="h-full bg-[#3B82F6]"
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                    )}
                  </div>
                </button>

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
                      : 'text-[#5C6678] opacity-60 hover:bg-white/[0.06] hover:text-[#CBD5E1] group-hover:opacity-100'
                  }`}
                >
                  <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
