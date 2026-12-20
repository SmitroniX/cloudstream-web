import { useEffect, useState } from 'react';
import { proxyImage, proxyImageSync } from '../api/tauri';

export function useProxiedImage(
  url?: string | null,
  referer?: string | null,
): string | null {
  const [resolved, setResolved] = useState<string | null>(() =>
    proxyImageSync(url, referer),
  );

  useEffect(() => {
    let active = true;
    if (!url) {
      setResolved(null);
      return;
    }
    const immediate = proxyImageSync(url, referer);
    if (immediate) {
      setResolved(immediate);
      return;
    }
    proxyImage(url, referer).then((res) => {
      if (active) setResolved(res);
    });
    return () => {
      active = false;
    };
  }, [url, referer]);

  return resolved;
}
