import {useSyncExternalStore} from 'react';

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};
const read = () => (window.location.hash.replace(/^#/, '') || '/').split('?')[0];

/** Đường dẫn hiện tại (hash router), ví dụ "/san-pham/cherry-my". */
export const usePath = () => useSyncExternalStore(subscribe, read, () => '/');
export const href = (p: string) => `#${p}`;
export const go = (p: string) => {
  window.location.hash = p;
  window.scrollTo(0, 0);
};

/** So khớp mẫu "/san-pham/:slug" với đường dẫn; trả về tham số hoặc null. */
export function match(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/').filter(Boolean);
  const b = path.split('/').filter(Boolean);
  if (a.length !== b.length) return null;
  const out: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) out[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return out;
}

const readQ = () => window.location.hash.split('?')[1] ?? '';
/** Tham số truy vấn trong hash, ví dụ "#/san-pham?q=cam". */
export const useQuery = () => new URLSearchParams(useSyncExternalStore(subscribe, readQ, () => ''));
