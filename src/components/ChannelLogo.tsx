import React, { useState } from 'react';
import type { TvChannel } from '../types/tv';

interface ChannelLogoProps {
  channel: TvChannel;
  size?: 'sm' | 'md' | 'lg';
}

export const ChannelLogo: React.FC<ChannelLogoProps> = ({ channel, size = 'md' }) => {
  const [imgFailed, setImgFailed] = useState(false);

  const dims =
    size === 'sm'
      ? 'h-9 w-12 text-xs'
      : size === 'lg'
        ? 'h-12 w-16 text-sm'
        : 'h-10 w-14 text-xs';

  const showImg = Boolean(channel.logo) && !imgFailed;

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/[0.08] ${dims}`}
      style={{
        background: showImg
          ? '#F1F4F8'
          : `linear-gradient(135deg, ${channel.accentColor}33 0%, #151923 100%)`,
      }}
    >
      {showImg ? (
        <img
          src={channel.logo}
          alt={`Logo ${channel.name}`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-contain p-1.5"
        />
      ) : (
        <span className="font-display font-bold tracking-tight text-[#F1F3F6]">
          {channel.shortCode}
        </span>
      )}
    </div>
  );
};
