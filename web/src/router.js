import { useSyncExternalStore, createElement } from 'react';
const ls = new Set();
const snap = () => location.pathname + location.search;
export const useLocation = () => useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, snap);
addEventListener('popstate', () => ls.forEach((l) => l()));
export function navigate(to, { replace = false } = {}) {
  if (to === snap()) return;
  const go = () => { history[replace ? 'replaceState' : 'pushState']({}, '', to); ls.forEach((l) => l()); window.scrollTo(0, 0); };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches && document.documentElement.dataset.motion !== 'reduce') document.startViewTransition(go); else go();
}
export function Link({ to, children, onClick, ...p }) {
  return createElement('a', { href: to, ...p, onClick: (e) => { onClick?.(e); if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || p.target) return; if (/^https?:/.test(to)) return; e.preventDefault(); navigate(to); } }, children);
}
export function match(pattern, path) {
  const keys = []; const re = new RegExp('^' + pattern.replace(/:([a-z]+)/gi, (_, k) => { keys.push(k); return '([^/]+)'; }).replace(/\*$/, '(.*)') + '/?$');
  const m = re.exec(path); if (!m) return null; const o = {}; keys.forEach((k, i) => (o[k] = decodeURIComponent(m[i + 1]))); if (pattern.endsWith('*')) o.rest = m[keys.length + 1]; return o;
}
export const qs = (search) => Object.fromEntries(new URLSearchParams(search));
