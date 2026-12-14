import { Play, Star } from 'lucide-react';
import type { SearchItem } from '../types/cloudstream';
import { ProxiedImage } from './ProxiedImage';

interface MediaCardProps {
  item: SearchItem;
  onSelect: (item: SearchItem) => void;
  showProviderBadge?: boolean;
  compact?: boolean;
}

export function MediaCard({
  item,
  onSelect,
  showProviderBadge = false,
  compact = false,
}: MediaCardProps) {
  const referer =
    item.posterHeaders?.Referer ??
    item.posterHeaders?.referer ??
    undefined;

  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className={`group relative flex flex-col text-left focus:outline-none ${
        compact ? 'w-[152px] shrink-0' : 'w-full'
      }`}
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-white/[0.07] bg-[#11141D] shadow-lg transition-all duration-200 group-hover:-translate-y-0.5 group-hover:border-blue-400/40 group-hover:shadow-blue-950/30">
        <ProxiedImage
          src={item.posterUrl}
          referer={referer}
          alt={item.name}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
        />

        {/* Top Badges */}
        <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-1.5">
          {item.quality ? (
            <span className="rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-blue-300 backdrop-blur-md border border-white/10">
              {item.quality}
            </span>
          ) : (
            <span />
          )}
          {item.rating != null && item.rating > 0 && (
            <span className="inline-flex items-center gap-0.5 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 backdrop-blur-md border border-white/10">
              <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
              {item.rating.toFixed(1)}
            </span>
          )}
        </div>

        {/* Hover Scrim + Play Icon */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-gradient-to-t from-black/85 via-black/25 to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-500 text-white shadow-lg shadow-blue-500/40 transition-transform duration-200 group-hover:scale-105">
            <Play className="h-5 w-5 fill-current pl-0.5" />
          </div>
        </div>

        {/* Bottom Meta Pill */}
        <div className="pointer-events-none absolute inset-x-2 bottom-2 flex items-center justify-between gap-1">
          {showProviderBadge ? (
            <span className="max-w-[75%] truncate rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-slate-200 backdrop-blur-md border border-white/10">
              {item.apiName}
            </span>
          ) : item.dubStatus ? (
            <span className="rounded-md bg-blue-500/20 px-1.5 py-0.5 text-[10px] font-medium text-blue-200 backdrop-blur-md border border-blue-400/20">
              {item.dubStatus}
            </span>
          ) : (
            <span />
          )}
          {item.year ? (
            <span className="rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 backdrop-blur-md">
              {item.year}
            </span>
          ) : null}
        </div>
      </div>

      <div className="mt-2 px-0.5">
        <p className="line-clamp-2 text-[13px] font-medium leading-snug text-slate-100 group-hover:text-blue-300 transition-colors">
          {item.name}
        </p>
        <p className="mt-0.5 truncate text-[11px] text-slate-500">
          {item.tvType}
          {!showProviderBadge && item.apiName ? ` · ${item.apiName}` : ''}
        </p>
      </div>
    </button>
  );
}
