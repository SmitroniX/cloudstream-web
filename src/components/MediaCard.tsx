import { Heart, Play, Star } from 'lucide-react';
import { useApp } from '../context/AppContext';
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
  const { settings, library, toggleLibraryBookmark } = useApp();
  const isFavorited = library.some(
    (entry) => entry.apiName === item.apiName && entry.url === item.url,
  );

  const referer =
    item.posterHeaders?.Referer ??
    item.posterHeaders?.referer ??
    undefined;

  const compactWidthClass =
    settings.posterSize === 'compact'
      ? 'w-[132px]'
      : settings.posterSize === 'large'
      ? 'w-[180px]'
      : 'w-[154px]';

  const hasRating =
    settings.showRatings && item.rating != null && item.rating > 0;

  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className={`group relative flex flex-col text-left focus:outline-none ${
        compact ? `${compactWidthClass} shrink-0` : 'w-full'
      }`}
    >
      <div className="keep-dark-overlay relative aspect-[2/3] w-full overflow-hidden rounded-md border border-white/[0.08] bg-[var(--bg-card)] transition-colors duration-150 group-hover:border-white/25">
        <ProxiedImage
          src={item.posterUrl}
          referer={referer}
          alt={item.name}
          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />

        {/* Subtle Quality / Dub Tag */}
        {settings.showQualityBadges && (item.quality || item.dubStatus) && (
          <div className="pointer-events-none absolute top-2 left-2 right-9 flex flex-wrap items-center gap-1">
            {item.quality && (
              <span className="rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider text-white/95 uppercase">
                {item.quality}
              </span>
            )}
            {item.dubStatus && (
              <span className="rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider text-[var(--accent-brand)] uppercase">
                {item.dubStatus}
              </span>
            )}
          </div>
        )}

        {/* Top-right Favorite Toggle */}
        <span
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            toggleLibraryBookmark(item);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              toggleLibraryBookmark(item);
            }
          }}
          aria-label={isFavorited ? 'Remove from Library' : 'Save to Library'}
          title={isFavorited ? 'Remove from Library' : 'Save to Library'}
          className={`absolute top-2 right-2 z-10 flex h-6 w-6 items-center justify-center rounded-md transition-opacity ${
            isFavorited
              ? 'bg-black/80 text-[#ef4444] opacity-100'
              : 'bg-black/70 text-white/85 opacity-0 group-hover:opacity-100 hover:bg-black/90'
          }`}
        >
          <Heart className={`h-3.5 w-3.5 ${isFavorited ? 'fill-current' : ''}`} />
        </span>

        {/* Subtle Bottom Hover Gradient + Crisp Corner Play Mark */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-black/80 via-black/30 to-transparent p-2 pt-8 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
          {showProviderBadge && item.apiName ? (
            <span className="max-w-[110px] truncate font-mono text-[10px] text-white/85">
              {item.apiName}
            </span>
          ) : (
            <span />
          )}
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-white text-[#09090b]">
            <Play className="h-3.5 w-3.5 fill-current pl-0.5" />
          </span>
        </div>

        {/* Always-visible minimal provider tag when multi-provider search */}
        {showProviderBadge && item.apiName && (
          <div className="pointer-events-none absolute bottom-2 left-2 transition-opacity group-hover:opacity-0">
            <span className="max-w-[120px] truncate rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] text-white/85">
              {item.apiName}
            </span>
          </div>
        )}
      </div>

      {/* Crisp Title & Monospace Metadata */}
      <div className="mt-2 px-0.5">
        <p className="line-clamp-1 text-[13px] font-medium leading-snug text-[var(--text-primary)] transition-colors group-hover:text-white">
          {item.name}
        </p>
        <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-muted)]">
          <span>{item.year ?? item.tvType}</span>
          {hasRating && (
            <>
              <span>·</span>
              <span className="inline-flex items-center gap-0.5 text-[var(--text-secondary)]">
                <Star className="h-2.5 w-2.5 fill-[var(--accent-brand)] text-[var(--accent-brand)]" />
                {item.rating!.toFixed(1)}
              </span>
            </>
          )}
        </div>
      </div>
    </button>
  );
}
