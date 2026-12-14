import { useEffect, useState } from 'react';
import { proxyImage } from '../api/tauri';

export function useProxiedImage(
  url?: string | null,
  referer?: string | null,
): string | null {
  const [resolved, setResolved] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!url) {
      setResolved(null);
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
