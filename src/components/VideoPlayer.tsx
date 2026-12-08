import React, { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import shaka from 'shaka-player';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Maximize,
  Minimize,
  Monitor,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ChannelEpg, TvChannel } from '../types/tv';
import {
  formatLcn,
  formatRomeTime,
  getLiveProgramState,
  isSafeHttpUrl,
} from '../utils/epgHelpers';
import {
  enterFullscreenLandscapeMode,
  exitFullscreenLandscapeMode,
  isNativeAndroidFullscreenBridgeAvailable,
} from '../utils/mobileStatusBar';
import standbyBackdrop from '../assets/images/broadcast_standby_backdrop_1795708949843.jpg';

interface VideoPlayerProps {
  channel: TvChannel;
  epg: ChannelEpg | null;
  nowMs: number;
  proxyBaseUrl: string | null;
  isTheaterMode: boolean;
  onToggleTheaterMode: () => void;
  onPrevChannel: () => void;
  onNextChannel: () => void;
}

type PlaybackStatus = 'loading' | 'playing' | 'paused' | 'error';

interface QualityOption {
  index: number; // HLS level index or Shaka track height key
  label: string;
  height: number;
  shakaTrackId?: number;
}

const STANDBY_BACKDROP = standbyBackdrop;

let shakaPolyfillsInstalled = false;

function isItalianLanguage(lang?: string | null): boolean {
  if (!lang) return false;
  const norm = lang.toLowerCase().trim();
  return norm === 'it' || norm === 'ita' || norm.startsWith('it-');
}

function isPrimaryAudioTrack(track: shaka.extern.Track): boolean {
  const roles = [...(track.roles || []), ...(track.audioRoles || [])].map((r) =>
    r.toLowerCase()
  );
  return !roles.some(
    (r) =>
      r.includes('description') ||
      r.includes('commentary') ||
      r.includes('visually')
  );
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  channel,
  epg,
  nowMs,
  proxyBaseUrl,
  isTheaterMode,
  onToggleTheaterMode,
  onPrevChannel,
  onNextChannel,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const shakaRef = useRef<shaka.Player | null>(null);
  const cleanupChainRef = useRef<Promise<void>>(Promise.resolve());
  const hideControlsTimerRef = useRef<number | null>(null);

  const hasProxy = proxyBaseUrl !== null;

  const [playbackPrefs, setPlaybackPrefs] = useState<{
    channelId: string;
    sourceIdx: number;
    useProxy: boolean;
  }>(() => ({
    channelId: channel.id,
    sourceIdx: 0,
    useProxy: Boolean(channel.sources[0]?.preferProxy && proxyBaseUrl !== null),
  }));

  const isCurrentChannelPrefs = playbackPrefs.channelId === channel.id;
  const sourceIdx = isCurrentChannelPrefs ? playbackPrefs.sourceIdx : 0;
  const activeSource = channel.sources[sourceIdx] ?? channel.sources[0];
  const useProxy = isCurrentChannelPrefs
    ? playbackPrefs.useProxy
    : Boolean(activeSource?.preferProxy && hasProxy);

  const setChannelSourceState = useCallback(
    (nextIdx: number, nextProxy: boolean) => {
      setPlaybackPrefs({
        channelId: channel.id,
        sourceIdx: nextIdx,
        useProxy: nextProxy && hasProxy,
      });
    },
    [channel.id, hasProxy]
  );

  const [status, setStatus] = useState<PlaybackStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);
  const userMutedRef = useRef(false);
  const autoMutedRef = useRef(false);
  const [showControls, setShowControls] = useState(true);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [activeQuality, setActiveQuality] = useState<number>(-1);
  const [currentResolution, setCurrentResolution] = useState<string>('');
  const [activeAudioLabel, setActiveAudioLabel] = useState<string>('');
  const [retryNonce, setRetryNonce] = useState(0);

  const fallbackAttemptRef = useRef<{
    channelId: string;
    triedModes: Set<string>;
    dashAutoReloads: number;
  }>({ channelId: '', triedModes: new Set(), dashAutoReloads: 0 });

  // Reset UI & failover tracker when switching channel
  useEffect(() => {
    const primary = channel.sources[0];
    setPlaybackPrefs({
      channelId: channel.id,
      sourceIdx: 0,
      useProxy: Boolean(primary?.preferProxy && hasProxy),
    });
    setStatus('loading');
    setErrorMessage('');
    setQualities([]);
    setActiveQuality(-1);
    setCurrentResolution('');
    setActiveAudioLabel(primary?.italianAudioOnly ? 'Italiano' : '');
    setShowSettingsMenu(false);
    fallbackAttemptRef.current = {
      channelId: channel.id,
      triedModes: new Set(),
      dashAutoReloads: 0,
    };
  }, [channel.id, channel.sources, hasProxy]);

  const isDashSource =
    activeSource?.streamType === 'dash' ||
    Boolean(activeSource?.url.toLowerCase().includes('.mpd'));

  const attemptAutomaticRecovery = useCallback(
    (currentIdx: number, currentProxy: boolean, reason: string) => {
      const tracker = fallbackAttemptRef.current;
      tracker.triedModes.add(`${currentIdx}:${currentProxy ? 'proxy' : 'direct'}`);

      // Toggle between proxy and direct for the current source (supports both HLS and DASH)
      if (hasProxy) {
        const alternateProxy = !currentProxy;
        const altKey = `${currentIdx}:${alternateProxy ? 'proxy' : 'direct'}`;
        if (!tracker.triedModes.has(altKey)) {
          tracker.triedModes.add(altKey);
          setChannelSourceState(currentIdx, alternateProxy);
          return true;
        }
      }

      // Try next mirror if available
      if (currentIdx + 1 < channel.sources.length) {
        const nextIdx = currentIdx + 1;
        const nextSrc = channel.sources[nextIdx];
        setChannelSourceState(nextIdx, Boolean(nextSrc.preferProxy && hasProxy));
        return true;
      }

      setStatus('error');
      setErrorMessage(reason);
      return false;
    },
    [channel.sources, hasProxy, setChannelSourceState]
  );

  // Initialize & manage HLS or Shaka DASH playback
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeSource) {
      setStatus('error');
      setErrorMessage('Nessun flusso streaming disponibile per questo canale.');
      return;
    }

    let cancelled = false;

    const cleanupEngines = () => {
      const nextCleanup = cleanupChainRef.current.then(async () => {
        if (hlsRef.current) {
          hlsRef.current.destroy();
          hlsRef.current = null;
        }
        if (shakaRef.current) {
          const prev = shakaRef.current;
          shakaRef.current = null;
          try {
            await prev.destroy();
          } catch {
            // ignore destroy cleanup errors
          }
        }
        try {
          if (video.mediaKeys && typeof video.setMediaKeys === 'function') {
            await video.setMediaKeys(null);
          }
        } catch {
          // ignore EME MediaKeys detach errors
        }
        try {
          video.pause();
          video.removeAttribute('src');
          video.load();
        } catch {
          // ignore media element reset errors
        }
      });
      cleanupChainRef.current = nextCleanup.catch(() => {});
      return cleanupChainRef.current;
    };

    setStatus('loading');
    setErrorMessage('');
    setQualities([]);
    setActiveQuality(-1);
    setCurrentResolution('');
    setActiveAudioLabel(activeSource.italianAudioOnly ? 'Italiano' : '');

    const handlePlaying = () => {
      if (!cancelled) setStatus('playing');
    };
    const handlePause = () => {
      if (!cancelled && !video.ended) setStatus('paused');
    };
    const handleWaiting = () => {
      if (!cancelled) setStatus('loading');
    };

    video.addEventListener('playing', handlePlaying);
    video.addEventListener('pause', handlePause);
    video.addEventListener('waiting', handleWaiting);

    const tryAutoplay = () => {
      // Se l'utente non ha silenziato manualmente, tenta sempre l'avvio con audio attivo
      if (!userMutedRef.current) {
        video.muted = false;
      }
      video
        .play()
        .then(() => {
          if (cancelled) return;
          if (!userMutedRef.current) {
            autoMutedRef.current = false;
            setIsMuted(false);
          }
          setStatus('playing');
        })
        .catch(() => {
          if (cancelled) return;
          // Se il browser blocca l'autoplay sonoro prima della prima interazione,
          // avvia subito il video in mute e riattiva l'audio automaticamente al primo tocco
          autoMutedRef.current = true;
          video.muted = true;
          setIsMuted(true);
          video
            .play()
            .then(() => {
              if (!cancelled) setStatus('playing');
            })
            .catch(() => {
              if (!cancelled) setStatus('paused');
            });
        });
    };

    if (isDashSource) {
      (async () => {
        await cleanupEngines();
        if (cancelled) return;

        if (!shakaPolyfillsInstalled) {
          shaka.polyfill.installAll();
          shakaPolyfillsInstalled = true;
        }

        if (!shaka.Player.isBrowserSupported()) {
          setStatus('error');
          setErrorMessage(
            'Il browser corrente non supporta la riproduzione DASH ClearKey tramite Shaka Player.'
          );
          return;
        }

        const player = new shaka.Player();
        shakaRef.current = player;

        try {
          await player.attach(video);
          if (cancelled) {
            await player.destroy();
            return;
          }

          player.configure({
            drm: activeSource.clearKeys
              ? { clearKeys: activeSource.clearKeys }
              : {},
            preferredAudio: [
              {
                language: 'it',
                role: '',
                label: '',
                channelCount: 2,
                codec: 'mp4a.40.2',
                spatialAudio: false,
              },
              {
                language: 'it',
                role: '',
                label: '',
                channelCount: 2,
                codec: '',
                spatialAudio: false,
              },
            ],
            abr: { enabled: true },
            streaming: {
              bufferingGoal: 18,
              rebufferingGoal: 1.5,
              stallEnabled: true,
              stallThreshold: 1.5,
              stallSkip: 0.25,
              retryParameters: {
                maxAttempts: 4,
                baseDelay: 400,
                backoffFactor: 1.8,
                fuzzFactor: 0.3,
                timeout: 18000,
              },
            },
            manifest: {
              defaultPresentationDelay: 12,
              retryParameters: {
                maxAttempts: 4,
                baseDelay: 400,
                backoffFactor: 1.8,
                fuzzFactor: 0.3,
                timeout: 25000,
              },
            },
          });

          // Route DASH manifest and segment requests through the backend proxy to avoid geo-blocking
          const networkingEngine = player.getNetworkingEngine();
          if (networkingEngine && useProxy && proxyBaseUrl !== null) {
            networkingEngine.registerRequestFilter((type, request) => {
              if (
                type === shaka.net.NetworkingEngine.RequestType.MANIFEST ||
                type === shaka.net.NetworkingEngine.RequestType.SEGMENT
              ) {
                request.uris = request.uris.map((uri) => {
                  if (
                    (uri.startsWith('http://') || uri.startsWith('https://')) &&
                    !uri.includes('/api/stream/proxy?url=')
                  ) {
                    return `${proxyBaseUrl}/api/stream/proxy?url=${encodeURIComponent(uri)}`;
                  }
                  return uri;
                });
              }
            });
          }

          // Enforce Italian-only audio tracks in Shaka v5 when italianAudioOnly is enabled
          const enforceItalianAudio = () => {
            if (activeSource.italianAudioOnly) {
              const audioTracks = player.getAudioTracks();
              const italianAudios = audioTracks.filter((a) =>
                isItalianLanguage(a.language)
              );
              const primaryItalianAudios = italianAudios.filter((a) => {
                const roles = (a.roles || []).map((r) => r.toLowerCase());
                return !roles.some(
                  (r) =>
                    r.includes('description') ||
                    r.includes('commentary') ||
                    r.includes('visually')
                );
              });
              const aacItalianAudios = primaryItalianAudios.filter((a) =>
                (a.codecs || '').toLowerCase().includes('mp4a')
              );
              const targetAudio =
                aacItalianAudios[0] ??
                primaryItalianAudios[0] ??
                italianAudios[0] ??
                null;

              if (targetAudio && !targetAudio.active) {
                player.selectAudioTrack(targetAudio);
              }
              if (targetAudio) {
                setActiveAudioLabel('Italiano');
              }
            }

            const tracks = player.getVariantTracks();
            const italianTracks = tracks.filter((t) =>
              isItalianLanguage(t.language)
            );
            const primaryItalian = italianTracks.filter(isPrimaryAudioTrack);
            const pool =
              primaryItalian.length > 0
                ? primaryItalian
                : italianTracks.length > 0
                  ? italianTracks
                  : tracks;

            // Build deduplicated video quality list exclusively from the Italian audio pool
            const byHeight = new Map<number, shaka.extern.Track>();
            for (const tr of pool) {
              const h = tr.height || 0;
              if (!h) continue;
              const prev = byHeight.get(h);
              if (!prev || (tr.bandwidth || 0) > (prev.bandwidth || 0)) {
                byHeight.set(h, tr);
              }
            }

            const qList: QualityOption[] = Array.from(byHeight.entries())
              .sort((a, b) => b[0] - a[0])
              .map(([height, tr]) => ({
                index: height,
                height,
                label: `${height}p`,
                shakaTrackId: tr.id,
              }));

            setQualities(qList);

            const currentActive = player
              .getVariantTracks()
              .find((t) => t.active);
            if (currentActive?.height) {
              setCurrentResolution(`${currentActive.height}p`);
            }
          };

          const onAdaptation = () => {
            if (cancelled) return;
            const current = player.getVariantTracks().find((t) => t.active);
            if (current?.height) {
              setCurrentResolution(`${current.height}p`);
            }
            if (
              activeSource.italianAudioOnly &&
              current &&
              !isItalianLanguage(current.language)
            ) {
              enforceItalianAudio();
            }
          };

          const onShakaError = () => {
            if (cancelled) return;
            attemptAutomaticRecovery(
              sourceIdx,
              useProxy,
              'Impossibile riprodurre lo stream DASH ClearKey in questo momento. Verifica che il browser supporti EME/ClearKey o riprova.'
            );
          };

          let startupNudgeTimer: number | null = null;
          let startupReloadTimer: number | null = null;
          let hasStartedPlaying = false;

          const clearStartupWatchdogs = () => {
            if (startupNudgeTimer !== null) {
              window.clearTimeout(startupNudgeTimer);
              startupNudgeTimer = null;
            }
            if (startupReloadTimer !== null) {
              window.clearTimeout(startupReloadTimer);
              startupReloadTimer = null;
            }
          };

          const onDashTimeUpdate = () => {
            if (video.currentTime > 0 && video.readyState >= 3) {
              hasStartedPlaying = true;
              clearStartupWatchdogs();
            }
          };
          video.addEventListener('timeupdate', onDashTimeUpdate);

          player.addEventListener('adaptation', onAdaptation);
          player.addEventListener('variantchanged', onAdaptation);
          player.addEventListener('error', onShakaError);

          await player.load(activeSource.url);
          if (cancelled) {
            video.removeEventListener('timeupdate', onDashTimeUpdate);
            return;
          }

          enforceItalianAudio();
          tryAutoplay();

          // Watchdog 1: if live DASH buffer stalls at initial frame after 6s, nudge to safe live edge
          startupNudgeTimer = window.setTimeout(() => {
            if (cancelled || hasStartedPlaying) return;
            try {
              const range = player.seekRange();
              if (range.end > range.start + 4) {
                video.currentTime = Math.max(range.start, range.end - 11);
              }
              tryAutoplay();
            } catch {
              // ignore nudge failure
            }
          }, 6000);

          // Watchdog 2: if still frozen after 12s, automatically reload the DASH session once
          startupReloadTimer = window.setTimeout(() => {
            if (cancelled || hasStartedPlaying) return;
            if (fallbackAttemptRef.current.dashAutoReloads < 2) {
              fallbackAttemptRef.current.dashAutoReloads += 1;
              setRetryNonce((n) => n + 1);
            }
          }, 12000);

          // Store cleanup callback on ref-local closure via video listener cleanup below
          const prevCleanup = () => {
            clearStartupWatchdogs();
            video.removeEventListener('timeupdate', onDashTimeUpdate);
          };
          player.addEventListener('unloading', prevCleanup);
        } catch {
          if (cancelled) return;
          attemptAutomaticRecovery(
            sourceIdx,
            useProxy,
            'Errore di avvio dello stream DASH ClearKey tramite Shaka Player. Riprova tra qualche istante.'
          );
        }
      })();

      return () => {
        cancelled = true;
        video.removeEventListener('playing', handlePlaying);
        video.removeEventListener('pause', handlePause);
        video.removeEventListener('waiting', handleWaiting);
        void cleanupEngines();
      };
    }

    // --- HLS Playback via hls.js / Safari native ---
    const targetUrl =
      useProxy && proxyBaseUrl !== null
        ? `${proxyBaseUrl}/api/stream/proxy?url=${encodeURIComponent(activeSource.url)}`
        : activeSource.url;

    void cleanupEngines().then(() => {
      if (cancelled) return;

      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: true,
          backBufferLength: 30,
          maxBufferLength: 24,
          manifestLoadingTimeOut: 10000,
          manifestLoadingMaxRetry: 1,
          levelLoadingTimeOut: 10000,
          fragLoadingTimeOut: 12000,
        });
        hlsRef.current = hls;

        hls.loadSource(targetUrl);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
          if (cancelled) return;
          const levels: QualityOption[] = data.levels
            .map((lvl, idx) => ({
              index: idx,
              height: lvl.height || 0,
              label: lvl.height
                ? `${lvl.height}p`
                : `${Math.round(lvl.bitrate / 1000)} kbps`,
            }))
            .sort((a, b) => b.height - a.height);
          setQualities(levels);
          tryAutoplay();
        });

        hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
          if (cancelled) return;
          const lvl = hls.levels[data.level];
          if (lvl?.height) {
            setCurrentResolution(`${lvl.height}p`);
          }
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (cancelled || !data.fatal) return;

          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }

          const httpCode = data.response?.code;
          const geoHint =
            activeSource.geoBlocked || httpCode === 403 || httpCode === 451
              ? 'Questo canale potrebbe essere limitato geograficamente al territorio italiano dall’emittente.'
              : 'Il flusso live non risponde al momento. Puoi riprovare o aprire la diretta sul sito ufficiale.';

          hls.destroy();
          hlsRef.current = null;
          attemptAutomaticRecovery(sourceIdx, useProxy, geoHint);
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = targetUrl;
        const onLoaded = () => {
          if (!cancelled) tryAutoplay();
        };
        const onNativeError = () => {
          if (!cancelled) {
            attemptAutomaticRecovery(
              sourceIdx,
              useProxy,
              'Impossibile riprodurre questo flusso nel browser corrente.'
            );
          }
        };
        video.addEventListener('loadedmetadata', onLoaded, { once: true });
        video.addEventListener('error', onNativeError, { once: true });
      } else {
        setStatus('error');
        setErrorMessage('Il browser non supporta lo streaming HLS.');
      }
    });

    return () => {
      cancelled = true;
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('waiting', handleWaiting);
      void cleanupEngines();
    };
  }, [activeSource, isDashSource, useProxy, proxyBaseUrl, retryNonce, sourceIdx, attemptAutomaticRecovery]);

  // Sync volume & mute to video element
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = isMuted;
  }, [volume, isMuted]);

  // Se il browser ha forzato il mute iniziale per policy autoplay, riattiva l'audio
  // automaticamente alla primissima interazione dell'utente ovunque nella pagina
  useEffect(() => {
    if (!isMuted || !autoMutedRef.current || userMutedRef.current) return;

    const unlockAudioOnFirstGesture = () => {
      const video = videoRef.current;
      if (!video || userMutedRef.current) return;
      autoMutedRef.current = false;
      video.muted = false;
      setIsMuted(false);
      if (video.paused) {
        video.play().catch(() => {});
      }
    };

    window.addEventListener('pointerdown', unlockAudioOnFirstGesture, {
      capture: true,
      once: true,
    });
    window.addEventListener('touchstart', unlockAudioOnFirstGesture, {
      capture: true,
      once: true,
    });
    window.addEventListener('keydown', unlockAudioOnFirstGesture, {
      capture: true,
      once: true,
    });
    return () => {
      window.removeEventListener('pointerdown', unlockAudioOnFirstGesture, true);
      window.removeEventListener('touchstart', unlockAudioOnFirstGesture, true);
      window.removeEventListener('keydown', unlockAudioOnFirstGesture, true);
    };
  }, [isMuted]);

  // Fullscreen listener (syncs landscape lock and system bars on enter/exit, including Back/ESC)
  useEffect(() => {
    const onFsChange = () => {
      const fsEl =
        document.fullscreenElement ??
        (document as Document & { webkitFullscreenElement?: Element | null })
          .webkitFullscreenElement ??
        null;
      const active = Boolean(fsEl);
      setIsFullscreen(active);
      if (active) {
        void enterFullscreenLandscapeMode();
      } else {
        setIsPseudoFullscreen(false);
        void exitFullscreenLandscapeMode();
      }
    };
    const onNativeBackExit = () => {
      setIsPseudoFullscreen(false);
      setIsFullscreen(false);
      void exitFullscreenLandscapeMode();
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    window.addEventListener('raydtv-exit-fullscreen', onNativeBackExit);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      window.removeEventListener('raydtv-exit-fullscreen', onNativeBackExit);
    };
  }, []);

  // Ensure orientation & system bars are always restored if the player unmounts while fullscreen
  useEffect(() => {
    return () => {
      void exitFullscreenLandscapeMode();
    };
  }, []);

  // Lock page scroll during pseudo-fullscreen fallback
  useEffect(() => {
    if (!isPseudoFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isPseudoFullscreen]);

  const revealControlsTemporarily = useCallback(() => {
    setShowControls(true);
    if (hideControlsTimerRef.current) {
      window.clearTimeout(hideControlsTimerRef.current);
    }
    hideControlsTimerRef.current = window.setTimeout(() => {
      setShowControls(false);
      setShowSettingsMenu(false);
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (hideControlsTimerRef.current) {
        window.clearTimeout(hideControlsTimerRef.current);
      }
    };
  }, []);

  const togglePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (autoMutedRef.current && video.muted && !video.paused) {
      autoMutedRef.current = false;
      userMutedRef.current = false;
      video.muted = false;
      setIsMuted(false);
      return;
    }
    if (video.paused) {
      if (!userMutedRef.current) {
        autoMutedRef.current = false;
        video.muted = false;
        setIsMuted(false);
      }
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      autoMutedRef.current = false;
      userMutedRef.current = next;
      const video = videoRef.current;
      if (video) {
        video.muted = next;
        if (!next && video.paused) {
          video.play().catch(() => {});
        }
      }
      return next;
    });
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    const video = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    if (!el) return;

    const nativeFsActive = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);

    if (nativeFsActive || isPseudoFullscreen) {
      if (nativeFsActive) {
        try {
          if (document.exitFullscreen) {
            await document.exitFullscreen();
          } else if (doc.webkitExitFullscreen) {
            await doc.webkitExitFullscreen();
          }
        } catch {
          // ignore exit failure
        }
      }
      setIsPseudoFullscreen(false);
      setIsFullscreen(false);
      await exitFullscreenLandscapeMode();
      return;
    }

    // In APK Android (Capacitor): evita HTML5 requestFullscreen() sulla WebView perché
    // Capacitor BridgeWebChromeClient chiude il customView e Chromium può bloccare il toast
    // "Scorri dall'alto per uscire dallo schermo intero". Usiamo full-viewport + bridge nativo.
    if (isNativeAndroidFullscreenBridgeAvailable()) {
      setIsPseudoFullscreen(true);
      setIsFullscreen(true);
      await enterFullscreenLandscapeMode();
      return;
    }

    // Web browser (Desktop / Chrome Android): entra in fullscreen standard
    // e blocca subito l'orientamento orizzontale dentro lo stesso gesto utente.
    let enteredNative = false;
    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
        enteredNative = true;
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
        enteredNative = true;
      }
    } catch {
      enteredNative = false;
    }

    if (enteredNative) {
      setIsFullscreen(true);
      await enterFullscreenLandscapeMode();
      return;
    }

    // iOS Safari fallback (supports native video fullscreen when container fullscreen is unavailable)
    if (video?.webkitEnterFullscreen) {
      try {
        video.webkitEnterFullscreen();
        return;
      } catch {
        // fall through to pseudo-fullscreen
      }
    }

    // Seamless full-viewport fallback
    setIsPseudoFullscreen(true);
    setIsFullscreen(true);
    await enterFullscreenLandscapeMode();
  }, [isPseudoFullscreen]);

  const togglePiP = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // ignore PiP denial
    }
  }, []);

  const handleSelectQuality = (option: QualityOption | null) => {
    if (!option) {
      setActiveQuality(-1);
      if (hlsRef.current) {
        hlsRef.current.currentLevel = -1;
      }
      if (shakaRef.current) {
        shakaRef.current.configure({
          abr: { enabled: true },
          preferredAudio: [
            {
              language: 'it',
              role: '',
              label: '',
              channelCount: 2,
              codec: '',
              spatialAudio: false,
            },
          ],
        });
      }
      setShowSettingsMenu(false);
      return;
    }

    setActiveQuality(option.index);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = option.index;
    }
    if (shakaRef.current && option.shakaTrackId !== undefined) {
      const tracks = shakaRef.current.getVariantTracks();
      const target = tracks.find((t) => t.id === option.shakaTrackId);
      if (target) {
        shakaRef.current.configure({ abr: { enabled: false } });
        shakaRef.current.selectVariantTrack(target, true);
        setCurrentResolution(option.label);
      }
    }
    setShowSettingsMenu(false);
  };

  const handleSelectSource = (idx: number, forceProxy?: boolean) => {
    const nextSrc = channel.sources[idx];
    if (!nextSrc) return;
    setChannelSourceState(
      idx,
      forceProxy !== undefined ? forceProxy : Boolean(nextSrc.preferProxy && hasProxy)
    );
    setShowSettingsMenu(false);
  };

  // Keyboard shortcuts when focus is not inside an input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key.toLowerCase() === 'm') {
        toggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      } else if (e.key === 'Escape' && isPseudoFullscreen) {
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlayPause, toggleMute, toggleFullscreen, isPseudoFullscreen]);

  const { now: currentProgram, progress } = getLiveProgramState(epg, nowMs);
  const safeOfficialUrl = isSafeHttpUrl(channel.officialUrl) ? channel.officialUrl : '';

  return (
    <div
      ref={containerRef}
      onMouseMove={revealControlsTemporarily}
      onTouchStart={revealControlsTemporarily}
      onMouseLeave={() => {
        if (status === 'playing' && !showSettingsMenu) {
          setShowControls(false);
        }
      }}
      className={
        isPseudoFullscreen
          ? 'group fixed inset-0 z-[100] h-[100dvh] w-[100vw] overflow-hidden bg-black'
          : isFullscreen
            ? 'group relative h-full w-full overflow-hidden bg-black'
            : 'group relative aspect-video w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#06080B]'
      }
    >
      {/* Subtle Broadcast Studio Backdrop while loading or in standby */}
      <img
        src={STANDBY_BACKDROP}
        alt=""
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
          status === 'playing' ? 'opacity-0' : 'opacity-30'
        }`}
      />

      {/* Native HTML5 Video Element */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        onClick={togglePlayPause}
        className="relative z-10 h-full w-full cursor-pointer object-contain"
      />

      {/* Top Scrim & Channel OSD */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-4 bg-gradient-to-b from-black/80 via-black/35 to-transparent px-4 pt-3.5 pb-10 transition-opacity duration-200 sm:px-5 ${
          showControls || status !== 'playing' ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-mono-tabular text-sm font-semibold text-[#93C5FD]">
            {formatLcn(channel.lcn)}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <span className="font-display text-base font-semibold text-white truncate">
                {channel.name}
              </span>
              {status === 'playing' && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#FDA4AF] whitespace-nowrap shrink-0">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#E11D48]" />
                  IN DIRETTA
                </span>
              )}
            </div>
            {currentProgram ? (
              <p className="truncate text-xs text-white/75">
                {currentProgram.title} · {formatRomeTime(currentProgram.start)} –{' '}
                {formatRomeTime(currentProgram.stop)}
              </p>
            ) : activeAudioLabel ? (
              <p className="truncate text-xs text-white/75">
                Audio {activeAudioLabel} · Shaka ClearKey
              </p>
            ) : null}
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          {currentResolution && status === 'playing' && (
            <span className="font-mono-tabular text-xs font-medium text-white/80 mr-1">
              {currentResolution}
            </span>
          )}
          <button
            type="button"
            onClick={onPrevChannel}
            title="Canale precedente"
            aria-label="Canale precedente"
            className="flex h-8 w-8 items-center justify-center rounded-md bg-black/50 text-white/85 transition-colors hover:bg-black/80 hover:text-white cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onNextChannel}
            title="Canale successivo"
            aria-label="Canale successivo"
            className="flex h-8 w-8 items-center justify-center rounded-md bg-black/50 text-white/85 transition-colors hover:bg-black/80 hover:text-white cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Loading Overlay */}
      {status === 'loading' && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/45">
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-white/20 border-t-[#3B82F6]" />
          <p className="text-xs font-medium text-white/85">
            Sintonizzazione su {channel.name}…
          </p>
        </div>
      )}

      {/* Unmute Prompt Banner if browser auto-muted */}
      {status === 'playing' && isMuted && (
        <div className="absolute right-4 bottom-16 z-30">
          <button
            type="button"
            onClick={toggleMute}
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-black/80 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-black cursor-pointer"
          >
            <VolumeX className="h-4 w-4 text-[#60A5FA]" />
            <span>Attiva audio</span>
          </button>
        </div>
      )}

      {/* Broadcast Error / Geo-Block Recovery Screen */}
      {status === 'error' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#090B10]/88 p-6 backdrop-blur-sm">
          <div className="max-w-md text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#141821] text-[#F59E0B]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h3 className="font-display text-lg font-semibold text-white">
              Segnale non disponibile su questo flusso
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#A1AAB8]">
              {errorMessage}
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  fallbackAttemptRef.current.triedModes.clear();
                  setRetryNonce((n) => n + 1);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Riprova segnale</span>
              </button>

              {hasProxy && (
                <button
                  type="button"
                  onClick={() => setChannelSourceState(sourceIdx, !useProxy)}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#151923] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1D2330] cursor-pointer whitespace-nowrap"
                >
                  <span>
                    {useProxy ? 'Prova connessione diretta' : 'Prova modalità proxy'}
                  </span>
                </button>
              )}

              {safeOfficialUrl && (
                <a
                  href={safeOfficialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-transparent px-4 py-2 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-white/30 hover:text-white whitespace-nowrap"
                >
                  <span>Sito ufficiale</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Control Bar */}
      <div
        className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-4 pt-10 pb-3 transition-opacity duration-200 sm:px-5 ${
          showControls || status === 'paused' || showSettingsMenu
            ? 'opacity-100'
            : 'pointer-events-none opacity-0'
        }`}
      >
        {/* Live Program Progress Hairline */}
        {currentProgram && (
          <div className="mb-2.5 h-[2px] w-full overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full bg-[#3B82F6] transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          {/* Left Controls: Play/Pause + Volume */}
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={status === 'playing' ? 'Metti in pausa' : 'Riproduci'}
              className="flex h-9 w-9 items-center justify-center rounded-md text-white transition-colors hover:bg-white/15 cursor-pointer"
            >
              {status === 'playing' ? (
                <Pause className="h-4.5 w-4.5" />
              ) : (
                <Play className="h-4.5 w-4.5 fill-current" />
              )}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? 'Riattiva audio' : 'Disattiva audio'}
                className="flex h-9 w-9 items-center justify-center rounded-md text-white transition-colors hover:bg-white/15 cursor-pointer"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="h-4.5 w-4.5" />
                ) : (
                  <Volume2 className="h-4.5 w-4.5" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                aria-label="Volume"
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setVolume(val);
                  if (val > 0 && isMuted) setIsMuted(false);
                }}
                className="hidden sm:block h-1 w-20 accent-[#3B82F6] cursor-pointer"
              />
            </div>

            <button
              type="button"
              onClick={() => setRetryNonce((n) => n + 1)}
              title="Ricarica diretta"
              aria-label="Ricarica diretta"
              className="flex h-8 w-8 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Right Controls: Stream/Quality Settings, PiP, Theater, Fullscreen */}
          <div className="relative flex items-center gap-1.5 sm:gap-2">
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowSettingsMenu((v) => !v)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-white/90 transition-colors hover:bg-white/15 cursor-pointer whitespace-nowrap"
              >
                <Settings className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {activeQuality === -1
                    ? 'Auto'
                    : qualities.find((q) => q.index === activeQuality)?.label || 'Auto'}
                </span>
                <ChevronDown className="h-3 w-3 opacity-75" />
              </button>

              {showSettingsMenu && (
                <div className="absolute right-0 bottom-10 z-40 w-64 rounded-lg border border-white/12 bg-[#12161F]/98 p-2 shadow-2xl backdrop-blur-md">
                  {qualities.length > 0 && (
                    <div className="mb-2 border-b border-white/[0.08] pb-2">
                      <div className="px-2 py-1 text-[11px] font-semibold text-[#9BA3B0]">
                        Qualità video
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectQuality(null)}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                          activeQuality === -1
                            ? 'bg-[#2563EB]/20 text-[#93C5FD] font-semibold'
                            : 'text-white/85 hover:bg-white/[0.06]'
                        }`}
                      >
                        <span>Automatica</span>
                        {currentResolution && activeQuality === -1 && (
                          <span className="font-mono-tabular text-[11px] opacity-75">
                            {currentResolution}
                          </span>
                        )}
                      </button>
                      {qualities.map((q) => (
                        <button
                          key={q.index}
                          type="button"
                          onClick={() => handleSelectQuality(q)}
                          className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                            activeQuality === q.index
                              ? 'bg-[#2563EB]/20 text-[#93C5FD] font-semibold'
                              : 'text-white/85 hover:bg-white/[0.06]'
                          }`}
                        >
                          <span className="font-mono-tabular">{q.label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {activeAudioLabel && (
                    <div className="mb-2 border-b border-white/[0.08] pb-2">
                      <div className="flex items-center justify-between px-2.5 py-1 text-xs">
                        <span className="text-[#9BA3B0]">Traccia audio</span>
                        <span className="font-medium text-[#93C5FD]">
                          {activeAudioLabel}
                        </span>
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="px-2 py-1 text-[11px] font-semibold text-[#9BA3B0]">
                      Sorgente streaming
                    </div>
                    {channel.sources.map((src, idx) => (
                      <button
                        key={src.url}
                        type="button"
                        onClick={() => handleSelectSource(idx)}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                          idx === sourceIdx
                            ? 'bg-[#2563EB]/20 text-[#93C5FD] font-semibold'
                            : 'text-white/85 hover:bg-white/[0.06]'
                        }`}
                      >
                        <span className="truncate">{src.label}</span>
                      </button>
                    ))}
                    {hasProxy && (
                      <button
                        type="button"
                        onClick={() => {
                          setChannelSourceState(sourceIdx, !useProxy);
                          setShowSettingsMenu(false);
                        }}
                        className="mt-1 flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs text-[#CBD5E1] transition-colors hover:bg-white/[0.06] cursor-pointer"
                      >
                        <span>Modalità Proxy</span>
                        <span className="font-mono-tabular text-[11px] text-[#93C5FD]">
                          {useProxy ? 'Attiva' : 'Diretta'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
              <button
                type="button"
                onClick={togglePiP}
                title="Picture-in-Picture"
                aria-label="Picture-in-Picture"
                className="flex h-8 w-8 items-center justify-center rounded-md text-white/85 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <PictureInPicture2 className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTheaterMode}
              title={isTheaterMode ? 'Esci da modalità cinema' : 'Modalità cinema'}
              aria-label={isTheaterMode ? 'Esci da modalità cinema' : 'Modalità cinema'}
              className="hidden lg:flex h-8 w-8 items-center justify-center rounded-md text-white/85 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
            >
              <Monitor className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Esci da schermo intero' : 'Schermo intero'}
              aria-label={isFullscreen ? 'Esci da schermo intero' : 'Schermo intero'}
              className="flex h-8 w-8 items-center justify-center rounded-md text-white/85 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize className="h-4 w-4" />
              ) : (
                <Maximize className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
