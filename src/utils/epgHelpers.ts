import type { ChannelEpg, EpgProgram, TvChannel } from '../types/tv';

export function normalizeEpgKey(input: string): string {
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

export function findEpgForChannel(
  channel: TvChannel,
  epgByKey: Record<string, ChannelEpg>
): ChannelEpg | null {
  for (const id of channel.epgIds) {
    const exact = epgByKey[id.toLowerCase()];
    if (exact) return exact;
    const norm = epgByKey[normalizeEpgKey(id)];
    if (norm) return norm;
  }
  const byName = epgByKey[normalizeEpgKey(channel.name)];
  if (byName) return byName;
  return null;
}

export function getLiveProgramState(
  epg: ChannelEpg | null,
  nowMs: number
): { now: EpgProgram | null; next: EpgProgram | null; progress: number } {
  if (!epg || epg.today.length === 0) {
    return { now: null, next: null, progress: 0 };
  }
  const currentIdx = epg.today.findIndex((p) => p.start <= nowMs && p.stop > nowMs);
  if (currentIdx >= 0) {
    const current = epg.today[currentIdx];
    const next = epg.today[currentIdx + 1] ?? null;
    const duration = Math.max(1, current.stop - current.start);
    const progress = Math.min(100, Math.max(0, ((nowMs - current.start) / duration) * 100));
    return { now: current, next, progress };
  }
  const upcoming = epg.today.find((p) => p.start > nowMs) ?? null;
  return { now: null, next: upcoming, progress: 0 };
}

export function formatRomeTime(ts: number): string {
  return new Intl.DateTimeFormat('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Rome',
  }).format(new Date(ts));
}

export function formatRomeClock(ts: number): string {
  return new Intl.DateTimeFormat('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Europe/Rome',
  }).format(new Date(ts));
}

export function formatLcn(lcn: number | null): string {
  if (lcn === null) return 'WEB';
  return String(lcn).padStart(2, '0');
}

export function isPrimeTimeProgram(program: EpgProgram): boolean {
  // Check if program starts or runs between 20:45 and 22:30 Europe/Rome today
  const parts = new Intl.DateTimeFormat('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Europe/Rome',
  }).formatToParts(new Date(program.start));
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const totalMinutes = hour * 60 + minute;
  return totalMinutes >= 20 * 60 + 30 && totalMinutes <= 22 * 60 + 15;
}

export function isSafeHttpUrl(raw: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}
