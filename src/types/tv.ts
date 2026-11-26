export type ChannelCategory =
  | 'Generalisti'
  | 'Informazione'
  | 'Intrattenimento'
  | 'Cinema e Serie'
  | 'Documentari'
  | 'Sport'
  | 'Musica'
  | 'Bambini'
  | 'Regionali';

export type BroadcasterGroup =
  | 'Rai'
  | 'Mediaset'
  | 'Warner Bros. Discovery'
  | 'Sky'
  | 'La7'
  | 'RSI'
  | 'Editori Indipendenti'
  | 'Emittenti Regionali';

export interface StreamSource {
  url: string;
  label: string;
  geoBlocked: boolean;
  preferProxy: boolean;
  streamType?: 'hls' | 'dash';
  clearKeys?: Record<string, string>;
  italianAudioOnly?: boolean;
}

export interface TvChannel {
  id: string;
  lcn: number | null;
  name: string;
  shortCode: string;
  logo: string;
  category: ChannelCategory;
  group: BroadcasterGroup;
  description: string;
  officialUrl: string;
  accentColor: string;
  epgIds: string[];
  sources: StreamSource[];
  isNational: boolean;
  isGeoRestrictedOnly: boolean;
}

export interface EpgProgram {
  title: string;
  description: string;
  start: number; // unix ms
  stop: number; // unix ms
  category?: string;
}

export interface ChannelEpg {
  channelKey: string;
  displayName: string;
  now: EpgProgram | null;
  next: EpgProgram | null;
  today: EpgProgram[];
}

export interface ChannelsResponse {
  channels: TvChannel[];
  updatedAt: string;
  source: 'live' | 'fallback';
}

export interface EpgResponse {
  epgByKey: Record<string, ChannelEpg>;
  updatedAt: string;
  channelCount: number;
}

export type AppView = 'diretta' | 'canali' | 'guida' | 'preferiti';
