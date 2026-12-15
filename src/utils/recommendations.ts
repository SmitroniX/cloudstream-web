import type {
  HomePageSection,
  LibraryItem,
  SearchItem,
  WatchProgress,
} from '../types/cloudstream';

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'part',
  'season',
  'episode',
  'movie',
  'series',
  'hindi',
  'english',
  'dubbed',
  'subbed',
  'dual',
  'audio',
  'hd',
  'full',
]);

function tokenizeTitle(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 4 && !STOP_WORDS.has(token));
}

/**
 * Compute personalized home recommendations from watch history, favorites/library,
 * provider-supplied recommendations for recent titles, and catalog ratings/recency.
 */
export function buildPersonalizedRecommendations(params: {
  sections: HomePageSection[];
  library: LibraryItem[];
  watchHistory: WatchProgress[];
  providerRecommendations: SearchItem[];
  limit?: number;
}): SearchItem[] {
  const {
    sections,
    library,
    watchHistory,
    providerRecommendations,
    limit = 14,
  } = params;

  const historyUrls = new Set(watchHistory.map((w) => w.mediaUrl));
  const completedUrls = new Set(
    watchHistory
      .filter((w) => w.durationSecs > 0 && w.positionSecs / w.durationSecs > 0.92)
      .map((w) => w.mediaUrl),
  );
  const directRecUrls = new Set(providerRecommendations.map((r) => r.url));

  const tvTypeWeights = new Map<string, number>();
  const keywordWeights = new Map<string, number>();

  for (const lib of library) {
    const typeKey = lib.tvType.toLowerCase();
    tvTypeWeights.set(typeKey, (tvTypeWeights.get(typeKey) ?? 0) + 2);
    for (const tok of tokenizeTitle(lib.name)) {
      keywordWeights.set(tok, (keywordWeights.get(tok) ?? 0) + 2);
    }
  }

  for (const wp of watchHistory) {
    for (const tok of tokenizeTitle(wp.title)) {
      keywordWeights.set(tok, (keywordWeights.get(tok) ?? 0) + 1);
    }
  }

  // Deduplicate candidate pool (provider recommendations first, then home sections)
  const pool = new Map<string, SearchItem>();
  for (const rec of providerRecommendations) {
    if (rec.url && !pool.has(rec.url)) pool.set(rec.url, rec);
  }
  for (const sec of sections) {
    for (const item of sec.items) {
      if (item.url && !pool.has(item.url)) pool.set(item.url, item);
    }
  }

  const currentYear = new Date().getFullYear();
  const candidates = Array.from(pool.values());
  const excludeWatched = candidates.length > limit + 4;

  const scored: Array<{ item: SearchItem; score: number }> = [];
  for (const item of candidates) {
    if (completedUrls.has(item.url)) continue;
    if (excludeWatched && historyUrls.has(item.url) && !directRecUrls.has(item.url)) {
      continue;
    }

    let score = 0;
    if (directRecUrls.has(item.url)) {
      score += 50;
    }

    const typeKey = item.tvType.toLowerCase();
    const affinity = tvTypeWeights.get(typeKey) ?? 0;
    if (affinity > 0) {
      score += Math.min(20, affinity * 5);
    }

    let keywordMatches = 0;
    for (const tok of tokenizeTitle(item.name)) {
      if (keywordWeights.has(tok)) {
        keywordMatches += 1;
      }
    }
    score += Math.min(36, keywordMatches * 12);

    if (item.rating && item.rating > 0) {
      score += item.rating * 1.5;
    }

    if (item.year && item.year >= currentYear - 2) {
      score += 6;
    }

    scored.push({ item, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((entry) => entry.item);
}
