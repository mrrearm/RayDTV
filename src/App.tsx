import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RefreshCw,
  Star,
} from 'lucide-react';
import type {
  AppView,
  ChannelEpg,
  TvChannel,
} from './types/tv';
import { Header } from './components/Header';
import { VideoPlayer } from './components/VideoPlayer';
import { LiveChannelSidebar } from './components/LiveChannelSidebar';
import { ChannelDirectory } from './components/ChannelDirectory';
import { TvGuideView } from './components/TvGuideView';
import { FavoritesView } from './components/FavoritesView';
import { RemoteControlModal } from './components/RemoteControlModal';
import { ChannelLogo } from './components/ChannelLogo';
import {
  findEpgForChannel,
  formatLcn,
  formatRomeTime,
  getLiveProgramState,
  isSafeHttpUrl,
} from './utils/epgHelpers';
import {
  loadChannelsCatalog,
  loadEpgCatalog,
} from './utils/tvCatalogClient';

const STORAGE_FAVS_KEY = 'raydtv_favorites_v1';
const STORAGE_RECENT_KEY = 'raydtv_recent_v1';
const STORAGE_LAST_CHANNEL_KEY = 'raydtv_last_channel_v1';

function readStoredIds(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function App() {
  const [activeView, setActiveView] = useState<AppView>('diretta');
  const [channels, setChannels] = useState<TvChannel[]>([]);
  const [channelsLoading, setChannelsLoading] = useState(true);
  const [channelsError, setChannelsError] = useState('');

  const [epgByKey, setEpgByKey] = useState<Record<string, ChannelEpg>>({});
  const [epgLoading, setEpgLoading] = useState(true);
  const [epgAvailable, setEpgAvailable] = useState(true);
  const [proxyBaseUrl, setProxyBaseUrl] = useState<string | null>('');

  const [activeChannelId, setActiveChannelId] = useState<string>(() => {
    try {
      return window.localStorage.getItem(STORAGE_LAST_CHANNEL_KEY) || 'ch-1';
    } catch {
      return 'ch-1';
    }
  });

  const [favoriteIdsList, setFavoriteIdsList] = useState<string[]>(() =>
    readStoredIds(STORAGE_FAVS_KEY)
  );
  const [recentIdsList, setRecentIdsList] = useState<string[]>(() =>
    readStoredIds(STORAGE_RECENT_KEY)
  );

  const [isTheaterMode, setIsTheaterMode] = useState(false);
  const [isRemoteOpen, setIsRemoteOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Direct keyboard LCN OSD buffer (typing 1, 4, 8 on keyboard tunes like a real TV)
  const [lcnBuffer, setLcnBuffer] = useState('');
  const lcnTimerRef = useRef<number | null>(null);

  const favoriteIds = useMemo(() => new Set(favoriteIdsList), [favoriteIdsList]);

  // Keep current clock synced for live EPG progress bars and Guida TV
  useEffect(() => {
    const interval = window.setInterval(
      () => setNowMs(Date.now()),
      activeView === 'guida' ? 1000 : 30_000
    );
    return () => window.clearInterval(interval);
  }, [activeView]);

  // Load channels & EPG (supports Node backend, GitHub Pages static web, and Android APK)
  const loadCatalog = useCallback(async () => {
    setChannelsLoading(true);
    setEpgLoading(true);
    setChannelsError('');
    try {
      const result = await loadChannelsCatalog();
      setChannels(result.channels);
      setProxyBaseUrl(result.proxyBaseUrl);

      if (result.channels.length > 0) {
        setActiveChannelId((prev) => {
          if (result.channels.some((c) => c.id === prev)) return prev;
          return result.channels[0].id;
        });
      }

      const epgResult = await loadEpgCatalog(result.proxyBaseUrl);
      setEpgByKey(epgResult.epgByKey);
      setEpgAvailable(epgResult.available);
    } catch (err) {
      setChannelsError(
        err instanceof Error
          ? err.message
          : 'Impossibile caricare la lista dei canali.'
      );
    } finally {
      setChannelsLoading(false);
      setEpgLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  // Persist favorites & recent history
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_FAVS_KEY, JSON.stringify(favoriteIdsList));
    } catch {
      // ignore storage quota errors
    }
  }, [favoriteIdsList]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(recentIdsList));
    } catch {
      // ignore storage quota errors
    }
  }, [recentIdsList]);

  const activeChannel = useMemo(() => {
    return channels.find((c) => c.id === activeChannelId) ?? channels[0] ?? null;
  }, [channels, activeChannelId]);

  const handleSelectChannel = useCallback((channel: TvChannel, switchToLive = false) => {
    setActiveChannelId(channel.id);
    if (switchToLive) {
      setActiveView('diretta');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    try {
      window.localStorage.setItem(STORAGE_LAST_CHANNEL_KEY, channel.id);
    } catch {
      // ignore
    }
    setRecentIdsList((prev) => [channel.id, ...prev.filter((id) => id !== channel.id)].slice(0, 12));
  }, []);

  const handleToggleFavorite = useCallback((channelId: string) => {
    setFavoriteIdsList((prev) =>
      prev.includes(channelId)
        ? prev.filter((id) => id !== channelId)
        : [...prev, channelId]
    );
  }, []);

  const stepChannel = useCallback(
    (delta: number) => {
      if (channels.length === 0 || !activeChannel) return;
      const idx = channels.findIndex((c) => c.id === activeChannel.id);
      if (idx < 0) return;
      const nextIdx = (idx + delta + channels.length) % channels.length;
      handleSelectChannel(channels[nextIdx]);
    },
    [channels, activeChannel, handleSelectChannel]
  );

  // Global keyboard shortcuts: ArrowUp/ArrowDown for zapping, 0-9 for LCN tuning
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isRemoteOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (activeView === 'diretta' && e.key === 'ArrowUp') {
        e.preventDefault();
        stepChannel(-1);
        return;
      }
      if (activeView === 'diretta' && e.key === 'ArrowDown') {
        e.preventDefault();
        stepChannel(1);
        return;
      }

      if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setLcnBuffer((prev) => {
          const next = (prev + e.key).slice(0, 3);
          if (lcnTimerRef.current) window.clearTimeout(lcnTimerRef.current);
          lcnTimerRef.current = window.setTimeout(() => {
            const targetLcn = parseInt(next, 10);
            const found = channels.find((c) => c.lcn === targetLcn);
            if (found) {
              handleSelectChannel(found, true);
            }
            setLcnBuffer('');
          }, 850);
          return next;
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, channels, handleSelectChannel, isRemoteOpen, stepChannel]);

  useEffect(() => {
    return () => {
      if (lcnTimerRef.current) window.clearTimeout(lcnTimerRef.current);
    };
  }, []);

  const favoriteChannels = useMemo(
    () => channels.filter((c) => favoriteIds.has(c.id)),
    [channels, favoriteIds]
  );

  const recentChannels = useMemo(
    () =>
      recentIdsList
        .map((id) => channels.find((c) => c.id === id))
        .filter((c): c is TvChannel => Boolean(c)),
    [channels, recentIdsList]
  );

  const activeEpg = useMemo(
    () => (activeChannel ? findEpgForChannel(activeChannel, epgByKey) : null),
    [activeChannel, epgByKey]
  );

  const liveProgramState = useMemo(
    () => getLiveProgramState(activeEpg, nowMs),
    [activeEpg, nowMs]
  );

  const upcomingPrograms = useMemo(() => {
    if (!activeEpg) return [];
    return activeEpg.today.filter((p) => p.stop > nowMs).slice(0, 6);
  }, [activeEpg, nowMs]);

  return (
    <div className="min-h-screen flex flex-col bg-[#0A0C10] text-[#F1F3F6]">
      <Header
        activeView={activeView}
        onChangeView={setActiveView}
        onOpenRemote={() => setIsRemoteOpen(true)}
      />

      {/* Keyboard LCN Numeric OSD Overlay */}
      {lcnBuffer && (
        <div
          aria-live="polite"
          className="fixed top-20 right-6 z-50 rounded-xl border border-[#3B82F6]/50 bg-[#0F131C]/95 px-5 py-3 shadow-2xl backdrop-blur-md"
        >
          <p className="text-[11px] font-medium text-[#8A94A6]">Canale LCN</p>
          <p className="font-mono-tabular text-3xl font-semibold tracking-wider text-white">
            {lcnBuffer}
          </p>
        </div>
      )}

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6 lg:px-8">
        {channelsLoading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-8">
              <div className="aspect-video w-full animate-pulse rounded-xl border border-white/[0.06] bg-[#11141B]" />
              <div className="h-28 animate-pulse rounded-xl border border-white/[0.06] bg-[#11141B]" />
            </div>
            <div className="h-[560px] animate-pulse rounded-xl border border-white/[0.06] bg-[#11141B] lg:col-span-4" />
          </div>
        ) : channelsError && channels.length === 0 ? (
          <div className="mx-auto my-16 max-w-md rounded-xl border border-white/[0.08] bg-[#11141B] p-8 text-center">
            <h1 className="font-display text-lg font-semibold text-white">
              Impossibile caricare i canali TV
            </h1>
            <p className="mt-2 text-sm text-[#9BA3B0]">{channelsError}</p>
            <button
              type="button"
              onClick={loadCatalog}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Riprova</span>
            </button>
          </div>
        ) : (
          <>
            {activeView === 'diretta' && activeChannel && (
              <div
                className={`grid grid-cols-1 gap-6 ${
                  isTheaterMode ? 'lg:grid-cols-1' : 'lg:grid-cols-12'
                }`}
              >
                {/* Primary Live Theater Stage */}
                <div className={isTheaterMode ? '' : 'lg:col-span-8'}>
                  <VideoPlayer
                    channel={activeChannel}
                    epg={activeEpg}
                    nowMs={nowMs}
                    proxyBaseUrl={proxyBaseUrl}
                    isTheaterMode={isTheaterMode}
                    onToggleTheaterMode={() => setIsTheaterMode((v) => !v)}
                    onPrevChannel={() => stepChannel(-1)}
                    onNextChannel={() => stepChannel(1)}
                  />

                  {/* Channel Identity & Live EPG Details */}
                  <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#11141B] p-5">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex items-start gap-4 min-w-0">
                        <ChannelLogo channel={activeChannel} size="lg" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                            <span className="font-mono-tabular text-sm font-semibold text-[#60A5FA]">
                              Canale {formatLcn(activeChannel.lcn)}
                            </span>
                            <h1 className="font-display text-xl font-semibold tracking-tight text-white sm:text-2xl">
                              {activeChannel.name}
                            </h1>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#9BA3B0]">
                            <span>{activeChannel.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{activeChannel.group}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {activeChannel.sources[0]?.streamType === 'dash'
                                ? 'Shaka ClearKey · Audio italiano'
                                : activeChannel.isGeoRestrictedOnly
                                  ? 'Diretta territorio italiano'
                                  : 'Diretta in chiaro'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => stepChannel(-1)}
                          className="inline-flex h-9 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#161A23] px-3 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E2431] hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                          <span>Prec.</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => stepChannel(1)}
                          className="inline-flex h-9 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#161A23] px-3 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E2431] hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          <span>Succ.</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleFavorite(activeChannel.id)}
                          className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            favoriteIds.has(activeChannel.id)
                              ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FBBF24]'
                              : 'border-white/[0.1] bg-[#161A23] text-[#CBD5E1] hover:bg-[#1E2431] hover:text-white'
                          }`}
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${
                              favoriteIds.has(activeChannel.id) ? 'fill-current' : ''
                            }`}
                          />
                          <span>
                            {favoriteIds.has(activeChannel.id) ? 'Nei preferiti' : 'Preferiti'}
                          </span>
                        </button>
                        {isSafeHttpUrl(activeChannel.officialUrl) && (
                          <a
                            href={activeChannel.officialUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-transparent px-3 text-xs font-medium text-[#9BA3B0] transition-colors hover:border-white/25 hover:text-white whitespace-nowrap"
                          >
                            <span>Sito ufficiale</span>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Now Playing & Next Up EPG Strip */}
                    <div className="mt-5 border-t border-white/[0.07] pt-4">
                      {liveProgramState.now ? (
                        <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
                          <div className="md:col-span-8">
                            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-xs text-[#9BA3B0]">
                              <span className="font-semibold text-[#93C5FD]">In onda ora</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-tabular">
                                {formatRomeTime(liveProgramState.now.start)} –{' '}
                                {formatRomeTime(liveProgramState.now.stop)}
                              </span>
                            </div>
                            <h2 className="mt-1 font-display text-base font-semibold text-white">
                              {liveProgramState.now.title}
                            </h2>
                            {liveProgramState.now.description && (
                              <p className="mt-1.5 text-xs leading-relaxed text-[#9BA3B0] max-w-[68ch]">
                                {liveProgramState.now.description}
                              </p>
                            )}
                            <div className="mt-3 h-[3px] w-full max-w-md overflow-hidden rounded-full bg-white/[0.08]">
                              <div
                                className="h-full bg-[#3B82F6] transition-all duration-500"
                                style={{ width: `${liveProgramState.progress}%` }}
                              />
                            </div>
                          </div>

                          {liveProgramState.next && (
                            <div className="border-t border-white/[0.06] pt-4 md:col-span-4 md:border-t-0 md:border-l md:pt-0 md:pl-5">
                              <div className="flex items-center gap-2 text-xs text-[#8A94A6]">
                                <span>A seguire</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-tabular text-[#CBD5E1]">
                                  {formatRomeTime(liveProgramState.next.start)}
                                </span>
                              </div>
                              <p className="mt-1 text-sm font-medium text-[#E2E6EC]">
                                {liveProgramState.next.title}
                              </p>
                              {liveProgramState.next.description && (
                                <p className="mt-1 line-clamp-2 text-xs text-[#8A94A6]">
                                  {liveProgramState.next.description}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-sm leading-relaxed text-[#9BA3B0] max-w-[70ch]">
                          {activeChannel.description}
                        </p>
                      )}
                    </div>

                    {/* Upcoming Programs Strip for Active Channel */}
                    {upcomingPrograms.length > 1 && (
                      <div className="mt-5 border-t border-white/[0.07] pt-4">
                        <div className="mb-3 flex items-center justify-between">
                          <h3 className="text-xs font-semibold text-[#CBD5E1]">
                            Prossimi programmi su {activeChannel.name}
                          </h3>
                          <button
                            type="button"
                            onClick={() => setActiveView('guida')}
                            className="text-xs font-medium text-[#60A5FA] hover:underline cursor-pointer"
                          >
                            Apri Guida TV completa
                          </button>
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {upcomingPrograms.slice(0, 6).map((prog, idx) => {
                            const isLive = prog.start <= nowMs && prog.stop > nowMs;
                            return (
                              <div
                                key={`${prog.start}-${idx}`}
                                className={`rounded-lg border px-3 py-2 text-xs ${
                                  isLive
                                    ? 'border-[#3B82F6]/45 bg-[#161F31]'
                                    : 'border-white/[0.06] bg-[#0D1016]'
                                }`}
                              >
                                <div className="font-mono-tabular text-[11px] text-[#93C5FD]">
                                  {formatRomeTime(prog.start)} – {formatRomeTime(prog.stop)}
                                </div>
                                <p className="mt-0.5 truncate font-medium text-[#F1F3F6]">
                                  {prog.title}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Channel Zapper Sidebar */}
                {!isTheaterMode && (
                  <div className="lg:col-span-4">
                    <LiveChannelSidebar
                      channels={channels}
                      activeChannelId={activeChannel.id}
                      epgByKey={epgByKey}
                      favoriteIds={favoriteIds}
                      nowMs={nowMs}
                      onSelectChannel={(ch) => handleSelectChannel(ch, false)}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  </div>
                )}
              </div>
            )}

            {activeView === 'canali' && (
              <ChannelDirectory
                channels={channels}
                activeChannelId={activeChannel?.id ?? ''}
                epgByKey={epgByKey}
                favoriteIds={favoriteIds}
                nowMs={nowMs}
                onWatchChannel={(ch) => handleSelectChannel(ch, true)}
                onToggleFavorite={handleToggleFavorite}
              />
            )}

            {activeView === 'guida' && (
              <TvGuideView
                channels={channels}
                epgByKey={epgByKey}
                epgLoading={epgLoading}
                epgAvailable={epgAvailable}
                nowMs={nowMs}
                onWatchChannel={(ch) => handleSelectChannel(ch, true)}
              />
            )}

            {activeView === 'preferiti' && (
              <FavoritesView
                favoriteChannels={favoriteChannels}
                recentChannels={recentChannels}
                epgByKey={epgByKey}
                nowMs={nowMs}
                onWatchChannel={(ch) => handleSelectChannel(ch, true)}
                onToggleFavorite={handleToggleFavorite}
                onExploreAll={() => setActiveView('canali')}
              />
            )}
          </>
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="mt-12 border-t border-white/[0.07] py-6">
        <div className="mx-auto flex max-w-[1440px] flex-col items-start justify-between gap-3 px-4 text-xs text-[#7C8698] sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <p>
            RayDTV · Tutti i canali italiani in chiaro, RSI LA 1 e RSI LA 2 in diretta streaming.
          </p>
          <p>
            Scorciatoie tastiera: 0–9 per canale LCN · Frecce Su/Giù per cambiare canale · F schermo intero
          </p>
        </div>
      </footer>

      <RemoteControlModal
        isOpen={isRemoteOpen}
        channels={channels}
        onClose={() => setIsRemoteOpen(false)}
        onSelectChannel={(ch) => handleSelectChannel(ch, true)}
      />
    </div>
  );
}

export default App;
