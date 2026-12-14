import type { StreamLink } from '../types/cloudstream';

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
