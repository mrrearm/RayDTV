import 'dotenv/config';
import express from 'express';
import path from 'path';
import dns from 'dns/promises';
import net from 'net';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import type {
  BroadcasterGroup,
  ChannelCategory,
  ChannelEpg,
  ChannelsResponse,
  EpgProgram,
  EpgResponse,
  StreamSource,
  TvChannel,
} from './src/types/tv.js';
import {
  CURATED_ITALIAN_CHANNELS,
  type CuratedChannelMeta,
} from './src/data/italianChannelsMeta.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const PLAYLIST_SOURCE_URL =
  'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlists/playlist_italy.m3u8';
const EPG_SOURCE_URL = 'https://epgshare01.online/epgshare01/epg_ripper_IT1.xml.gz';

const CHANNELS_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const EPG_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_PLAYLIST_BYTES = 2 * 1024 * 1024;
const MAX_SEGMENT_BYTES = 16 * 1024 * 1024;
const PROXY_TIMEOUT_MS = 15_000;
const DNS_VALIDATION_CACHE_TTL_MS = 60_000;

// Trusted broadcast CDN suffixes for HLS variant/segment redirects
const TRUSTED_CDN_SUFFIXES = [
  '.cloudfront.net',
  '.akamaized.net',
  '.akamaihd.net',
  '.edgesuite.net',
  '.mediaset.net',
  '.rai.it',
  '.enhanced.live',
  '.msvdn.net',
  '.streamlock.net',
  '.amagi.tv',
  '.fluid.stream',
  '.hiway.media',
  '.netplus.ch',
  '.netrw.it',
  '.xdevel.com',
  '.multistream.it',
  '.top-ix.org',
  '.paroledivita.org',
  '.fastly.net',
  '.llnwd.net',
  '.azureedge.net',
  '.skycdn.it',
  '.dmcdn.net',
  '.dailymotion.com',
  '.streamshow.it',
  '.azotosolutions.com',
  '.antennasudwebtv.it',
  '.liveplustv.com',
  '.sen-gt.com',
  '.uplynk.com',
  '.brightcove.com',
  '.wurl.tv',
  '.ott-cdn.net',
  '.telenorba.it',
  '.telelombardia.it',
  '.telecity.it',
  '.videolina.it',
  '.telenorba.it',
  '.radiomontecarlo.net',
  '.mediacdn.it',
  '.kaltura.com',
  '.cdn77.org',
  '.stackpathdns.com',
  '.bunnycdn.com',
  '.b-cdn.net',
  '.dmdsdp.com',
  '.upcbroadband.com',
];

const PREFER_PROXY_HOSTS = [
  'd3k8wzt41aflvx.cloudfront.net',
  'mediapolis.rai.it',
  'sportsitalia-samsungitaly.amagi.tv',
  'wp3-s-anp31323132-live-ch-prod.prod.cdn.dmdsdp.com',
  'wp2-s-anp31323132-live-ch-prod.prod.cdn.dmdsdp.com',
];

const GEO_BLOCKED_HOST_HINTS = [
  'mediapolis.rai.it',
  'msf.cdn.mediaset.net',
  'msr.cdn.mediaset.net',
  'hlslive-web-gcdn-skycdn-it.akamaized.net',
];

const allowedStreamHosts = new Set<string>([
  'd3k8wzt41aflvx.cloudfront.net',
  'mediapolis.rai.it',
  'live02-seg.msf.cdn.mediaset.net',
  'live02-seg.msr.cdn.mediaset.net',
  'streaming.aurora.enhanced.live',
  'hls-live-tv2000.akamaized.net',
  'qrg.akamaized.net',
  'radioitaliatv.akamaized.net',
  'ilsole24ore-radiovisual.akamaized.net',
  'wp3-s-anp31323132-live-ch-prod.prod.cdn.dmdsdp.com',
  'wp2-s-anp31323132-live-ch-prod.prod.cdn.dmdsdp.com',
]);

let channelsCache: { data: ChannelsResponse; fetchedAt: number } | null = null;
let channelsInflight: Promise<ChannelsResponse> | null = null;

let epgCache: { data: EpgResponse; fetchedAt: number } | null = null;
let epgInflight: Promise<EpgResponse> | null = null;

// --- Security Helpers (SSRF & IP Validation) ---

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();
  if (net.isIPv4(normalized)) {
    return isPrivateOrReservedIpv4(normalized);
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    if (normalized.startsWith('ff')) return true; // multicast
    const mappedV4 = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mappedV4) {
      return isPrivateOrReservedIpv4(mappedV4[1]);
    }
    return false;
  }
  return true;
}

function isAllowedStreamHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return false;
  }
  if (net.isIP(host)) {
    // Allow literal IPs only if explicitly registered from the trusted upstream playlist and strictly public
    return allowedStreamHosts.has(host) && !isPrivateOrReservedIp(host);
  }
  if (allowedStreamHosts.has(host)) {
    return true;
  }
  return TRUSTED_CDN_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

const validatedHostDnsCache = new Map<string, number>();

async function validateOutboundStreamUrl(rawUrl: string): Promise<URL> {
  if (!rawUrl || rawUrl.length > 2048) {
    throw new Error('Invalid stream URL length');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Malformed stream URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Unsupported stream URL scheme');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in stream URL are not allowed');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!isAllowedStreamHost(hostname)) {
    throw new Error(`Stream host not permitted: ${hostname}`);
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Private IP target blocked');
    }
    return parsed;
  }

  const cachedExpiry = validatedHostDnsCache.get(hostname);
  if (cachedExpiry && cachedExpiry > Date.now()) {
    return parsed;
  }

  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Unable to resolve stream host');
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('Resolved private IP target blocked');
    }
  }
  validatedHostDnsCache.set(hostname, Date.now() + DNS_VALIDATION_CACHE_TTL_MS);
  return parsed;
}

// --- Text & Channel Normalization Helpers ---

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
  let group: BroadcasterGroup = lcn !== null && lcn <= 260 ? 'Editori Indipendenti' : 'Emittenti Regionali';
  if (lower.includes('rai')) group = 'Rai';
  else if (lower.includes('mediaset') || lower.includes('tgcom')) group = 'Mediaset';
  else if (lower.includes('sky')) group = 'Sky';
  else if (lower.includes('la7')) group = 'La7';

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
    lower.includes('alma') ||
    lower.includes('caccia') ||
    lower.includes('pesca')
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
    c.matchNames.some((alias) => alias === cleaned || normalizeKey(alias) === normalizeKey(cleaned))
  );
}

function registerStreamHost(streamUrl: string): void {
  try {
    const u = new URL(streamUrl);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      const host = u.hostname.toLowerCase();
      if (host && host !== 'localhost' && !isPrivateOrReservedIp(host)) {
        allowedStreamHosts.add(host);
      }
    }
  } catch {
    // ignore malformed
  }
}

function buildFallbackChannels(): TvChannel[] {
  return CURATED_ITALIAN_CHANNELS.filter((c) => c.fallbackSources && c.fallbackSources.length > 0).map(
    (c) => {
      const sources = c.fallbackSources || [];
      sources.forEach((s) => registerStreamHost(s.url));
      return {
        id: `lcn-${c.lcn}`,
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
    }
  );
}

function parseItalyM3U(m3uText: string): TvChannel[] {
  const lines = m3uText.split(/\r?\n/);
  const channelMap = new Map<string, TvChannel>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXTINF')) continue;

    // Find next non-comment stream URL line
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

    registerStreamHost(streamUrl);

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
        // Always prioritize non-geo-blocked sources first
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

  // Merge curated DASH/ClearKey channels (e.g., RSI LA 1, RSI LA 2) if not already in M3U
  for (const curated of CURATED_ITALIAN_CHANNELS) {
    if (!curated.fallbackSources || curated.fallbackSources.length === 0) continue;
    const hasDashSource = curated.fallbackSources.some((s) => s.streamType === 'dash');
    if (!hasDashSource) continue;

    const dedupeKey = `curated-${curated.lcn}`;
    if (!channelMap.has(dedupeKey)) {
      curated.fallbackSources.forEach((s) => registerStreamHost(s.url));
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

async function getItalianChannels(): Promise<ChannelsResponse> {
  if (channelsCache && Date.now() - channelsCache.fetchedAt < CHANNELS_CACHE_TTL_MS) {
    return channelsCache.data;
  }
  if (channelsInflight) return channelsInflight;

  channelsInflight = (async () => {
    try {
      const response = await fetch(PLAYLIST_SOURCE_URL, {
        signal: AbortSignal.timeout(10_000),
        headers: { 'User-Agent': 'RayDTV/1.0' },
      });
      if (!response.ok) {
        throw new Error(`Playlist upstream returned ${response.status}`);
      }
      const m3uText = await response.text();
      const channels = parseItalyM3U(m3uText);
      if (channels.length < 10) {
        throw new Error('Parsed playlist returned too few channels');
      }
      const payload: ChannelsResponse = {
        channels,
        updatedAt: new Date().toISOString(),
        source: 'live',
      };
      channelsCache = { data: payload, fetchedAt: Date.now() };
      return payload;
    } catch (err) {
      console.error('Errore recupero playlist canali italiani:', err);
      if (channelsCache) return channelsCache.data;
      return {
        channels: buildFallbackChannels(),
        updatedAt: new Date().toISOString(),
        source: 'fallback',
      };
    } finally {
      channelsInflight = null;
    }
  })();

  return channelsInflight;
}

// --- XMLTV EPG Parser ---

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .trim();
}

function parseXmltvDate(raw: string): number {
  // Format: YYYYMMDDHHMMSS +0000 or +0100
  const m = raw.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\s*([+-]\d{4})?/);
  if (!m) return 0;
  const [, yr, mo, dy, hr, mi, sc, tz] = m;
  const tzIso = tz ? `${tz.slice(0, 3)}:${tz.slice(3)}` : 'Z';
  const iso = `${yr}-${mo}-${dy}T${hr}:${mi}:${sc}${tzIso}`;
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? 0 : ts;
}

function parseXmltvEpg(xml: string): EpgResponse {
  const now = Date.now();
  const windowStart = now - 2 * 3600 * 1000;
  const windowEnd = now + 26 * 3600 * 1000;

  const displayNameById = new Map<string, string>();
  const channelRegex = /<channel\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/channel>/g;
  let chMatch: RegExpExecArray | null;
  while ((chMatch = channelRegex.exec(xml)) !== null) {
    const id = decodeXmlEntities(chMatch[1]);
    const dnMatch = chMatch[2].match(/<display-name[^>]*>([\s\S]*?)<\/display-name>/);
    const displayName = dnMatch ? decodeXmlEntities(dnMatch[1]) : id;
    displayNameById.set(id, displayName);
  }

  const programmesByChannel = new Map<string, EpgProgram[]>();
  const progRegex =
    /<programme\s+start="([^"]+)"\s+stop="([^"]+)"\s+channel="([^"]+)"[^>]*>([\s\S]*?)<\/programme>/g;
  let pMatch: RegExpExecArray | null;
  while ((pMatch = progRegex.exec(xml)) !== null) {
    const start = parseXmltvDate(pMatch[1]);
    const stop = parseXmltvDate(pMatch[2]);
    if (!start || !stop || stop < windowStart || start > windowEnd) continue;

    const channelId = decodeXmlEntities(pMatch[3]);
    const inner = pMatch[4];
    const titleMatch = inner.match(/<title[^>]*>([\s\S]*?)<\/title>/);
    if (!titleMatch) continue;
    const descMatch = inner.match(/<desc[^>]*>([\s\S]*?)<\/desc>/);
    const catMatch = inner.match(/<category[^>]*>([\s\S]*?)<\/category>/);

    const prog: EpgProgram = {
      title: decodeXmlEntities(titleMatch[1]),
      description: descMatch ? decodeXmlEntities(descMatch[1]) : '',
      start,
      stop,
      category: catMatch ? decodeXmlEntities(catMatch[1]) : undefined,
    };

    const list = programmesByChannel.get(channelId);
    if (list) {
      list.push(prog);
    } else {
      programmesByChannel.set(channelId, [prog]);
    }
  }

  const epgByKey: Record<string, ChannelEpg> = {};
  let channelCount = 0;

  for (const [channelId, progs] of programmesByChannel.entries()) {
    progs.sort((a, b) => a.start - b.start);
    const currentIdx = progs.findIndex((p) => p.start <= now && p.stop > now);
    const nowProg = currentIdx >= 0 ? progs[currentIdx] : null;
    const nextProg =
      currentIdx >= 0
        ? progs[currentIdx + 1] ?? null
        : progs.find((p) => p.start > now) ?? null;

    const displayName = displayNameById.get(channelId) || channelId;
    const entry: ChannelEpg = {
      channelKey: channelId,
      displayName,
      now: nowProg,
      next: nextProg,
      today: progs.slice(0, 32),
    };

    const keysToRegister = [
      channelId.toLowerCase(),
      normalizeKey(channelId),
      normalizeKey(displayName),
    ].filter(Boolean);

    for (const k of keysToRegister) {
      if (!epgByKey[k]) {
        epgByKey[k] = entry;
      }
    }
    channelCount++;
  }

  return {
    epgByKey,
    updatedAt: new Date().toISOString(),
    channelCount,
  };
}

async function getItalianEpg(): Promise<EpgResponse> {
  if (epgCache && Date.now() - epgCache.fetchedAt < EPG_CACHE_TTL_MS) {
    return epgCache.data;
  }
  if (epgInflight) return epgInflight;

  epgInflight = (async () => {
    try {
      const response = await fetch(EPG_SOURCE_URL, {
        signal: AbortSignal.timeout(15_000),
        headers: { 'User-Agent': 'OndaChiara-TV/1.0' },
      });
      if (!response.ok) {
        throw new Error(`EPG upstream returned ${response.status}`);
      }
      const compressed = Buffer.from(await response.arrayBuffer());
      const xml = zlib.gunzipSync(compressed).toString('utf8');
      const parsed = parseXmltvEpg(xml);
      epgCache = { data: parsed, fetchedAt: Date.now() };
      return parsed;
    } catch (err) {
      console.error('Errore recupero guida TV EPG:', err);
      if (epgCache) return epgCache.data;
      return {
        epgByKey: {},
        updatedAt: new Date().toISOString(),
        channelCount: 0,
      };
    } finally {
      epgInflight = null;
    }
  })();

  return epgInflight;
}

// --- HLS Manifest Rewriter & Safe Fetcher ---

function toProxyUrl(targetUrl: string): string {
  return `/api/stream/proxy?url=${encodeURIComponent(targetUrl)}`;
}

function canRegisterManifestChildHost(resolvedUrl: string, baseUrl: string): void {
  try {
    const child = new URL(resolvedUrl);
    const parent = new URL(baseUrl);
    const childHost = child.hostname.toLowerCase();
    const parentHost = parent.hostname.toLowerCase();
    if (
      childHost === parentHost ||
      TRUSTED_CDN_SUFFIXES.some((suffix) => childHost.endsWith(suffix))
    ) {
      registerStreamHost(resolvedUrl);
    }
  } catch {
    // ignore malformed URL
  }
}

function rewriteHlsManifest(manifestText: string, baseUrl: string): string {
  const lines = manifestText.split(/\r?\n/);
  const rewritten = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;

    // Rewrite URI="..." inside HLS tags (#EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA, etc.)
    if (trimmed.startsWith('#')) {
      if (!trimmed.includes('URI="')) return line;
      return line.replace(/URI="([^"]+)"/g, (_match, uriVal: string) => {
        try {
          const resolved = new URL(uriVal, baseUrl).toString();
          canRegisterManifestChildHost(resolved, baseUrl);
          return `URI="${toProxyUrl(resolved)}"`;
        } catch {
          return `URI="${uriVal}"`;
        }
      });
    }

    // Rewrite segment / child playlist URL line
    try {
      const resolved = new URL(trimmed, baseUrl).toString();
      canRegisterManifestChildHost(resolved, baseUrl);
      return toProxyUrl(resolved);
    } catch {
      return line;
    }
  });

  return rewritten.join('\n');
}

function escapeXmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function rewriteDashManifest(manifestXml: string, finalUrl: string): string {
  const baseDirUrl = new URL('./', finalUrl).toString();
  canRegisterManifestChildHost(finalUrl, finalUrl);

  // Resolve any existing relative <BaseURL> tags against the final redirected URL
  let hasBaseUrl = false;
  let updated = manifestXml.replace(
    /<BaseURL([^>]*)>([\s\S]*?)<\/BaseURL>/gi,
    (fullMatch, attrs: string, rawVal: string) => {
      hasBaseUrl = true;
      const trimmed = decodeXmlEntities(rawVal.trim());
      if (!trimmed) return fullMatch;
      try {
        const resolved = new URL(trimmed, finalUrl).toString();
        canRegisterManifestChildHost(resolved, finalUrl);
        return `<BaseURL${attrs}>${escapeXmlText(resolved)}</BaseURL>`;
      } catch {
        return fullMatch;
      }
    }
  );

  // Inject top-level <BaseURL> pointing to the redirected CDN directory so Shaka resolves
  // relative init/media segment templates to the true CDN URL (then proxied via requestFilter)
  if (!hasBaseUrl) {
    const baseTag = `\n  <BaseURL>${escapeXmlText(baseDirUrl)}</BaseURL>`;
    updated = updated.replace(/(<MPD\b[^>]*>)/i, `$1${baseTag}`);
  }

  return updated;
}

async function safeFetchStream(
  initialUrl: string,
  maxRedirects = 5,
  rangeHeader?: string
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = initialUrl;
  const safeRange =
    rangeHeader && /^bytes=\d*-\d*(,\s*\d*-\d*)*$/i.test(rangeHeader.trim())
      ? rangeHeader.trim()
      : undefined;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = await validateOutboundStreamUrl(currentUrl);
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      Accept: '*/*',
    };
    if (safeRange) {
      headers.Range = safeRange;
    }

    const response = await fetch(validated.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
      headers,
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error('Redirect without Location header');
      }
      const nextUrl = new URL(location, validated).toString();
      // Register redirect target host if it shares a trusted CDN suffix
      const nextHost = new URL(nextUrl).hostname.toLowerCase();
      if (TRUSTED_CDN_SUFFIXES.some((s) => nextHost.endsWith(s))) {
        allowedStreamHosts.add(nextHost);
      }
      currentUrl = nextUrl;
      continue;
    }

    return { response, finalUrl: validated.toString() };
  }

  throw new Error('Too many redirects');
}

// --- API Routes ---

app.use('/api', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'Content-Length, Content-Range, Accept-Ranges, Content-Type'
  );
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.get('/healthz', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.get('/api/channels', async (_req, res) => {
  const data = await getItalianChannels();
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json(data);
});

app.get('/api/epg', async (_req, res) => {
  const data = await getItalianEpg();
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json(data);
});

app.get('/api/stream/proxy', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl) {
    res.status(400).json({ error: 'Parametro url mancante.' });
    return;
  }

  // Ensure channel allowlist is populated before first proxy call
  if (!channelsCache) {
    await getItalianChannels();
  }

  const incomingRange =
    typeof req.headers.range === 'string' ? req.headers.range : undefined;

  try {
    const { response, finalUrl } = await safeFetchStream(rawUrl, 5, incomingRange);

    if (!response.ok) {
      res.status(response.status).json({
        error:
          response.status === 403 || response.status === 451
            ? 'Flusso soggetto a restrizione geografica o temporaneamente protetto dall’emittente.'
            : `Il server del canale ha risposto con codice ${response.status}.`,
      });
      return;
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const isDashByExt = /\.mpd(\?|$)/i.test(finalUrl);
    const isDashByType = contentType.includes('dash+xml');

    if (isDashByExt || isDashByType) {
      const contentLength = Number(response.headers.get('content-length') || 0);
      if (contentLength > MAX_PLAYLIST_BYTES) {
        res.status(413).json({ error: 'Manifest DASH troppo grande.' });
        return;
      }

      const xmlText = await response.text();
      if (Buffer.byteLength(xmlText, 'utf8') > MAX_PLAYLIST_BYTES) {
        res.status(413).json({ error: 'Manifest DASH troppo grande.' });
        return;
      }

      if (!xmlText.includes('<MPD')) {
        res.status(502).json({
          error: 'Il flusso restituito non è un manifest DASH valido.',
        });
        return;
      }

      const rewrittenXml = rewriteDashManifest(xmlText, finalUrl);
      res.setHeader('Content-Type', 'application/dash+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(rewrittenXml);
      return;
    }

    const isManifestByExt = /\.m3u8?(\?|$)/i.test(finalUrl);
    const isManifestByType =
      contentType.includes('mpegurl') ||
      contentType.includes('x-mpegurl') ||
      contentType.includes('vnd.apple.mpegurl') ||
      contentType.includes('text/plain');

    if (isManifestByExt || isManifestByType) {
      const contentLength = Number(response.headers.get('content-length') || 0);
      if (contentLength > MAX_PLAYLIST_BYTES) {
        res.status(413).json({ error: 'Manifest HLS troppo grande.' });
        return;
      }

      const text = await response.text();
      if (Buffer.byteLength(text, 'utf8') > MAX_PLAYLIST_BYTES) {
        res.status(413).json({ error: 'Manifest HLS troppo grande.' });
        return;
      }

      // Handle Rai relinker plain-text URL redirect response
      const trimmed = text.trim();
      if (
        !trimmed.startsWith('#EXTM3U') &&
        (trimmed.startsWith('http://') || trimmed.startsWith('https://')) &&
        !trimmed.includes('\n')
      ) {
        const relinked = await safeFetchStream(trimmed);
        if (relinked.response.ok) {
          const relinkedText = await relinked.response.text();
          if (relinkedText.trim().startsWith('#EXTM3U')) {
            const rewritten = rewriteHlsManifest(relinkedText, relinked.finalUrl);
            res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-store');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.send(rewritten);
            return;
          }
        }
      }

      if (trimmed.startsWith('#EXTM3U')) {
        const rewritten = rewriteHlsManifest(text, finalUrl);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(rewritten);
        return;
      }

      res.status(502).json({
        error: 'Il flusso restituito non è un manifest HLS valido (possibile geo-blocco).',
      });
      return;
    }

    // Binary HLS/DASH segment (.ts, .m4s, .aac, .mp4, .vtt, etc.)
    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > MAX_SEGMENT_BYTES) {
      res.status(413).json({ error: 'Segmento multimediale oltre il limite consentito.' });
      return;
    }

    const arrayBuf = await response.arrayBuffer();
    if (arrayBuf.byteLength > MAX_SEGMENT_BYTES) {
      res.status(413).json({ error: 'Segmento multimediale oltre il limite consentito.' });
      return;
    }

    const contentRange = response.headers.get('content-range');
    const acceptRanges = response.headers.get('accept-ranges');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
    res.status(response.status === 206 ? 206 : 200);
    res.setHeader('Content-Type', contentType || 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=15');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(Buffer.from(arrayBuf));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Errore proxy flusso';
    if (
      message.includes('not permitted') ||
      message.includes('blocked') ||
      message.includes('Unsupported') ||
      message.includes('Malformed')
    ) {
      res.status(403).json({ error: 'Origine del flusso non autorizzata.' });
      return;
    }
    res.status(502).json({
      error: 'Impossibile raggiungere il flusso live del canale.',
    });
  }
});

async function startServer() {
  // Warm up channel allowlist in background
  getItalianChannels().catch(() => {});

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RayDTV server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
