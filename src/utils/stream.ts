import type { StreamLink, StreamPerformanceMode } from '../types/cloudstream';

export const LAST_THROUGHPUT_STORAGE_KEY = 'cs_last_throughput_bps';

export function recordMeasuredBandwidthBps(bps: number): void {
  if (!Number.isFinite(bps) || bps <= 0) return;
  try {
    localStorage.setItem(LAST_THROUGHPUT_STORAGE_KEY, String(Math.round(bps)));
  } catch {
    // ignore storage errors
  }
}

export function readMeasuredBandwidthBps(): number | null {
  try {
    const raw = localStorage.getItem(LAST_THROUGHPUT_STORAGE_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  if (typeof navigator !== 'undefined') {
    const conn = (navigator as Navigator & {
      connection?: { downlink?: number };
    }).connection;
    if (
      conn &&
      typeof conn.downlink === 'number' &&
      Number.isFinite(conn.downlink) &&
      conn.downlink > 0
    ) {
      // navigator.connection.downlink is in megabits/sec -> convert to bytes/sec
      return (conn.downlink * 1_000_000) / 8;
    }
  }
  return null;
}

/**
 * Adapts `preferredQuality` to measured bandwidth and `streamPerformanceMode`.
 * - slow (< 2 MB/s) or `saver` -> 720p cap
 * - medium (2-6 MB/s) -> 1080p cap
 * - fast (>= 6 MB/s) or `turbo` -> `preferredQuality`
 */
export function getEffectivePreferredQuality(
  preferredQuality: number,
  streamPerformanceMode?: StreamPerformanceMode,
): number {
  const capQuality = (cap: number) =>
    preferredQuality > 0 ? Math.min(preferredQuality, cap) : cap;

  if (streamPerformanceMode === 'saver') {
    return capQuality(720);
  }
  if (streamPerformanceMode === 'turbo') {
    return preferredQuality;
  }

  const bps = readMeasuredBandwidthBps();
  if (bps === null) {
    return preferredQuality;
  }

  const mbps = bps / (1024 * 1024);
  if (mbps < 2) {
    return capQuality(720);
  }
  if (mbps < 6) {
    return capQuality(1080);
  }
  return preferredQuality;
}

export function isPlayableStreamLink(link: StreamLink): boolean {
  return (
    !link.isDrm &&
    link.linkType !== 'Torrent' &&
    link.linkType !== 'Magnet'
  );
}

function typeScore(link: StreamLink): number {
  const lt = link.linkType;
  const lowerUrl = link.url.toLowerCase();
  if (lt === 'M3u8' || lowerUrl.includes('.m3u8')) return 2;
  if (lt === 'Video' || lowerUrl.includes('.mp4')) return 1;
  return 0;
}

/**
 * Picks the index of the best playable non-DRM stream in `links`.
 * Prefers M3u8/Video over other types (e.g. Dash), then matches `preferredQuality`.
 * Returns -1 if no playable non-DRM stream exists.
 */
export function pickBestStreamIndex(
  links: StreamLink[],
  preferredQuality: number,
): number {
  let bestIdx = -1;
  let bestKey: [number, number, number] | null = null;

  for (let i = 0; i < links.length; i += 1) {
    const link = links[i];
    if (!isPlayableStreamLink(link)) continue;

    const tScore = typeScore(link);
    const preferredTypeRank = tScore > 0 ? 1 : 0;

    const q = link.quality || 0;
    let qualityTier = 0;
    let qualitySubScore = 0;
    if (q > 0 && preferredQuality > 0) {
      if (q === preferredQuality) {
        qualityTier = 3;
        qualitySubScore = q;
      } else if (q < preferredQuality) {
        qualityTier = 2;
        qualitySubScore = q;
      } else {
        qualityTier = 1;
        qualitySubScore = -q;
      }
    } else if (q > 0) {
      qualityTier = 2;
      qualitySubScore = q;
    }

    const candidateKey: [number, number, number] = [
      preferredTypeRank,
      qualityTier * 100000 + qualitySubScore,
      tScore,
    ];

    if (
      !bestKey ||
      candidateKey[0] > bestKey[0] ||
      (candidateKey[0] === bestKey[0] && candidateKey[1] > bestKey[1]) ||
      (candidateKey[0] === bestKey[0] &&
        candidateKey[1] === bestKey[1] &&
        candidateKey[2] > bestKey[2])
    ) {
      bestIdx = i;
      bestKey = candidateKey;
    }
  }

  return bestIdx;
}

export function pickBestStreamIndexForSpeed(
  links: StreamLink[],
  preferredQuality: number,
  streamPerformanceMode?: StreamPerformanceMode,
): number {
  const effectiveQuality = getEffectivePreferredQuality(
    preferredQuality,
    streamPerformanceMode,
  );
  return pickBestStreamIndex(links, effectiveQuality);
}
