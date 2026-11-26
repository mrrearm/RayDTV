import type {
  BroadcasterGroup,
  ChannelCategory,
  ChannelEpg,
  ChannelsResponse,
  EpgResponse,
  StreamSource,
  TvChannel,
} from '../types/tv';
import {
  CURATED_ITALIAN_CHANNELS,
  type CuratedChannelMeta,
} from '../data/italianChannelsMeta';

const PLAYLIST_SOURCE_URL =
  'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlists/playlist_italy.m3u8';

const PREFER_PROXY_HOSTS = [
  'd3k8wzt41aflvx.cloudfront.net',
  'mediapolis.rai.it',
  'sportsitalia-samsungitaly.amagi.tv',
];

const GEO_BLOCKED_HOST_HINTS = [
  'mediapolis.rai.it',
  'msf.cdn.mediaset.net',
  'msr.cdn.mediaset.net',
  'hlslive-web-gcdn-skycdn-it.akamaized.net',
];

export interface LoadedCatalogResult {
  channels: TvChannel[];
  source: 'live' | 'fallback' | 'client-direct';
  proxyBaseUrl: string | null;
}

export interface LoadedEpgResult {
  epgByKey: Record<string, ChannelEpg>;
  available: boolean;
}

function getConfiguredApiBase(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';
  return raw.trim().replace(/\/+$/, '');
}

function normalizeKey(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ⒼⓈⓘ]/g, '')
    .replace(/\[.*?\]|\(.*?\)/g, '')
    .replace(/\.it$/i, '')
    .replace(/\b(hd|sd|fhd|uhd|4k|italia|italy|live|plus)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

function cleanChannelTitle(raw: string): string {
  return raw
    .replace(/[ⒼⓈⓘ]/g, '')
    .replace(/\s*\[(?:Geo-blocked|Not 24\/7)\]\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildShortCode(name: string, lcn: number | null): string {
  if (lcn !== null && lcn <= 99) {
    return String(lcn).padStart(2, '0');
  }
  const words = name.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return (words[0] || 'TV').slice(0, 2).toUpperCase();
}

function inferCategoryAndGroup(name: string, lcn: number | null): {
  category: ChannelCategory;
  group: BroadcasterGroup;
  accentColor: string;
} {
  const lower = name.toLowerCase();
  let group: BroadcasterGroup =
    lcn !== null && lcn <= 260 ? 'Editori Indipendenti' : 'Emittenti Regionali';
  if (lower.includes('rai')) group = 'Rai';
  else if (lower.includes('mediaset') || lower.includes('tgcom')) group = 'Mediaset';
  else if (lower.includes('sky')) group = 'Sky';
  else if (lower.includes('la7')) group = 'La7';
  else if (lower.includes('rsi')) group = 'RSI';

  if (
    lower.includes('news') ||
    lower.includes('tg') ||
    lower.includes('24') ||
    lower.includes('giornale') ||
    lower.includes('sole 24') ||
    lower.includes('class cnbc') ||
    lower.includes('byoblu') ||
    lower.includes('rainews')
  ) {
    return { category: 'Informazione', group, accentColor: '#2563EB' };
  }
  if (
    lower.includes('sport') ||
    lower.includes('tennis') ||
    lower.includes('calcio') ||
    lower.includes('bike') ||
    lower.includes('motor') ||
    lower.includes('aci ') ||
    lower.includes('equi')
  ) {
    return { category: 'Sport', group, accentColor: '#16A34A' };
  }
  if (
    lower.includes('radio') ||
    lower.includes('music') ||
    lower.includes('rtl') ||
    lower.includes('deejay') ||
    lower.includes('rds') ||
    lower.includes('kiss kiss') ||
    lower.includes('m2o') ||
    lower.includes('virgin') ||
    lower.includes('radionorba') ||
    lower.includes('70-80') ||
    lower.includes('rock')
  ) {
    return { category: 'Musica', group, accentColor: '#E11D48' };
  }
  if (
    lower.includes('kids') ||
    lower.includes('boing') ||
    lower.includes('cartoon') ||
    lower.includes('gulp') ||
    lower.includes('yoyo') ||
    lower.includes('super!') ||
    lower.includes('frisbee') ||
    lower.includes('baby') ||
    lower.includes('bimbi')
  ) {
    return { category: 'Bambini', group, accentColor: '#0EA5E9' };
  }
  if (
    lower.includes('cine') ||
    lower.includes('movie') ||
    lower.includes('film') ||
    lower.includes('crime') ||
    lower.includes('giallo') ||
    lower.includes('manga') ||
    lower.includes('man-ga')
  ) {
    return { category: 'Cinema e Serie', group, accentColor: '#9333EA' };
  }
  if (
    lower.includes('storia') ||
    lower.includes('scuola') ||
    lower.includes('focus') ||
    lower.includes('arte') ||
    lower.includes('travel') ||
    lower.includes('discovery') ||
    lower.includes('dmax') ||
    lower.includes('natura') ||
    lower.includes('alma')
  ) {
    return { category: 'Documentari', group, accentColor: '#0D9488' };
  }
  if (lcn !== null && lcn <= 75) {
    return { category: 'Intrattenimento', group, accentColor: '#4F46E5' };
  }
  return { category: 'Regionali', group: 'Emittenti Regionali', accentColor: '#475569' };
}

function findCuratedMeta(rawName: string, lcn: number | null): CuratedChannelMeta | undefined {
  const cleaned = cleanChannelTitle(rawName).toLowerCase();
  if (lcn !== null) {
    const byLcn = CURATED_ITALIAN_CHANNELS.find((c) => c.lcn === lcn);
    if (byLcn) return byLcn;
  }
  return CURATED_ITALIAN_CHANNELS.find((c) =>
    c.matchNames.some(
      (alias) => alias === cleaned || normalizeKey(alias) === normalizeKey(cleaned)
    )
  );
}

function buildCuratedFallbackChannels(): TvChannel[] {
  return CURATED_ITALIAN_CHANNELS.filter(
    (c) => c.fallbackSources && c.fallbackSources.length > 0
  ).map((c) => {
    const sources = c.fallbackSources || [];
    return {
      id: `ch-${c.lcn}`,
      lcn: c.lcn,
      name: c.name,
      shortCode: c.shortCode,
      logo: '',
      category: c.category,
      group: c.group,
      description: c.description,
      officialUrl: c.officialUrl,
      accentColor: c.accentColor,
      epgIds: c.epgIds,
      sources,
      isNational: true,
      isGeoRestrictedOnly: sources.every((s) => s.geoBlocked),
    };
  });
}

function parseItalyM3UClient(m3uText: string): TvChannel[] {
  const lines = m3uText.split(/\r?\n/);
  const channelMap = new Map<string, TvChannel>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXTINF')) continue;

    let streamUrl = '';
    for (let j = i + 1; j < Math.min(i + 5, lines.length); j++) {
      const candidate = lines[j].trim();
      if (!candidate || candidate.startsWith('#')) continue;
      if (candidate.startsWith('http://') || candidate.startsWith('https://')) {
        streamUrl = candidate;
      }
      break;
    }
    if (!streamUrl) continue;

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(streamUrl);
    } catch {
      continue;
    }

    const chnoMatch = line.match(/tvg-chno="([^"]*)"/);
    const logoMatch = line.match(/tvg-logo="([^"]*)"/);
    const idMatch = line.match(/tvg-id="([^"]*)"/);
    const nameAttrMatch = line.match(/tvg-name="([^"]*)"/);
    const commaIdx = line.indexOf(',');
    const displayRaw = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : '';

    const rawName = nameAttrMatch?.[1]?.trim() || displayRaw || 'Canale TV';
    const cleanName = cleanChannelTitle(rawName);
    const lcnNum = chnoMatch?.[1] ? parseInt(chnoMatch[1], 10) : NaN;
    const lcn = Number.isFinite(lcnNum) && lcnNum > 0 ? lcnNum : null;
    const logo = logoMatch?.[1]?.trim() || '';
    const tvgId = idMatch?.[1]?.trim() || '';

    const curated = findCuratedMeta(cleanName, lcn);
    const dedupeKey = curated
      ? `curated-${curated.lcn}`
      : lcn !== null
        ? `lcn-${lcn}-${normalizeKey(cleanName)}`
        : `name-${normalizeKey(cleanName)}`;

    const host = parsedUrl.hostname.toLowerCase();
    const isGeo =
      displayRaw.includes('Ⓖ') ||
      displayRaw.toLowerCase().includes('geo-blocked') ||
      GEO_BLOCKED_HOST_HINTS.some((h) => host.includes(h));

    const preferProxy =
      PREFER_PROXY_HOSTS.some((h) => host.includes(h)) || parsedUrl.protocol === 'http:';

    const sourceLabel = isGeo
      ? host.includes('rai.it')
        ? 'Flusso Ufficiale Rai (IT)'
        : host.includes('mediaset.net')
          ? 'Flusso Mediaset (IT)'
          : host.includes('skycdn')
            ? 'Flusso Sky (IT)'
            : 'Flusso Italia (IT)'
      : host.includes('cloudfront.net')
        ? 'Flusso HD Globale'
        : host.includes('enhanced.live')
          ? 'Flusso HD Discovery'
          : 'Flusso Diretto HD';

    const streamSource: StreamSource = {
      url: streamUrl,
      label: sourceLabel,
      geoBlocked: isGeo,
      preferProxy,
    };

    const existing = channelMap.get(dedupeKey);
    if (existing) {
      if (!existing.sources.some((s) => s.url === streamUrl)) {
        existing.sources.push(streamSource);
        existing.sources.sort((a, b) => Number(a.geoBlocked) - Number(b.geoBlocked));
        existing.isGeoRestrictedOnly = existing.sources.every((s) => s.geoBlocked);
      }
      if (!existing.logo && logo) existing.logo = logo;
      if (tvgId && !existing.epgIds.includes(tvgId)) existing.epgIds.push(tvgId);
      continue;
    }

    const inferred = inferCategoryAndGroup(curated?.name || cleanName, curated?.lcn ?? lcn);
    const epgIds = Array.from(
      new Set([
        ...(curated?.epgIds || []),
        ...(tvgId ? [tvgId] : []),
        normalizeKey(curated?.name || cleanName),
      ])
    ).filter(Boolean);

    const isNational = Boolean(curated) || (lcn !== null && lcn <= 265);

    channelMap.set(dedupeKey, {
      id: curated ? `ch-${curated.lcn}` : `ch-${normalizeKey(cleanName)}-${lcn ?? channelMap.size}`,
      lcn: curated?.lcn ?? lcn,
      name: curated?.name || cleanName,
      shortCode: curated?.shortCode || buildShortCode(cleanName, lcn),
      logo,
      category: curated?.category || inferred.category,
      group: curated?.group || inferred.group,
      description:
        curated?.description ||
        (isNational
          ? 'Canale televisivo italiano gratuito del digitale terrestre.'
          : 'Emittente televisiva regionale italiana in diretta streaming gratuita.'),
      officialUrl: curated?.officialUrl || '',
      accentColor: curated?.accentColor || inferred.accentColor,
      epgIds,
      sources: [streamSource],
      isNational,
      isGeoRestrictedOnly: isGeo,
    });
  }

  // Merge curated DASH ClearKey channels (RSI LA 1, RSI LA 2)
  for (const curated of CURATED_ITALIAN_CHANNELS) {
    if (!curated.fallbackSources || curated.fallbackSources.length === 0) continue;
    const hasDashSource = curated.fallbackSources.some((s) => s.streamType === 'dash');
    if (!hasDashSource) continue;

    const dedupeKey = `curated-${curated.lcn}`;
    if (!channelMap.has(dedupeKey)) {
      channelMap.set(dedupeKey, {
        id: `ch-${curated.lcn}`,
        lcn: curated.lcn,
        name: curated.name,
        shortCode: curated.shortCode,
        logo: '',
        category: curated.category,
        group: curated.group,
        description: curated.description,
        officialUrl: curated.officialUrl,
        accentColor: curated.accentColor,
        epgIds: curated.epgIds,
        sources: curated.fallbackSources,
        isNational: true,
        isGeoRestrictedOnly: curated.fallbackSources.every((s) => s.geoBlocked),
      });
    }
  }

  const channels = Array.from(channelMap.values());
  channels.sort((a, b) => {
    if (a.lcn !== null && b.lcn !== null) return a.lcn - b.lcn;
    if (a.lcn !== null) return -1;
    if (b.lcn !== null) return 1;
    return a.name.localeCompare(b.name, 'it');
  });

  return channels;
}

export async function loadChannelsCatalog(): Promise<LoadedCatalogResult> {
  const configuredBase = getConfiguredApiBase();
  const isCapacitorNative =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'capacitor:' ||
      window.location.hostname === 'localhost' && window.location.port === '');

  // 1. Try backend API when configured or running on an HTTP(S) web server
  if (configuredBase || !isCapacitorNative) {
    try {
      const endpoint = `${configuredBase}/api/channels`;
      const res = await fetch(endpoint, {
        headers: { Accept: 'application/json' },
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as ChannelsResponse;
        if (Array.isArray(data.channels) && data.channels.length > 0) {
          return {
            channels: data.channels,
            source: data.source,
            proxyBaseUrl: configuredBase,
          };
        }
      }
    } catch {
      // Static GitHub Pages or offline backend -> fall through to direct client fetch
    }
  }

  // 2. Direct browser/APK fetch of the Italian FTA M3U playlist (CORS *)
  try {
    const res = await fetch(PLAYLIST_SOURCE_URL);
    if (res.ok) {
      const m3uText = await res.text();
      const channels = parseItalyM3UClient(m3uText);
      if (channels.length > 0) {
        return {
          channels,
          source: 'client-direct',
          proxyBaseUrl: null,
        };
      }
    }
  } catch {
    // Fall back to embedded curated list
  }

  // 3. Embedded fallback catalog (works even if GitHub Raw is momentarily unreachable)
  return {
    channels: buildCuratedFallbackChannels(),
    source: 'fallback',
    proxyBaseUrl: null,
  };
}

export async function loadEpgCatalog(
  proxyBaseUrl: string | null
): Promise<LoadedEpgResult> {
  if (proxyBaseUrl === null) {
    return { epgByKey: {}, available: false };
  }

  try {
    const res = await fetch(`${proxyBaseUrl}/api/epg`, {
      headers: { Accept: 'application/json' },
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as EpgResponse;
      return {
        epgByKey: data.epgByKey || {},
        available: true,
      };
    }
  } catch {
    // Ignore EPG failure in static mode
  }

  return { epgByKey: {}, available: false };
}
