// PWA: service-worker registration and an honest install state machine.
// States: installed | available (native prompt ready) | requested | unsupported-ios (manual) | manual (desktop/other manual steps) | unavailable
import { useSyncExternalStore } from 'react';
import { toast } from './store.js';

let deferred = null; const listeners = new Set();
const ua = navigator.userAgent;
export const platform = (() => {
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua), mac = /Macintosh/.test(ua) && !ios, win = /Windows/.test(ua);
  const edge = /Edg\//.test(ua), firefox = /Firefox|FxiOS/.test(ua), chrome = /Chrome|CriOS/.test(ua) && !edge && !/OPR|SamsungBrowser/.test(ua), samsung = /SamsungBrowser/.test(ua);
  const safari = /Safari/.test(ua) && !chrome && !firefox && !edge && !/Android/.test(ua);
  return { ios, android, mac, win, edge, firefox, chrome, safari, samsung, os: ios ? 'iOS / iPadOS' : android ? 'Android' : mac ? 'macOS' : win ? 'Windows' : 'your device', browser: edge ? 'Edge' : samsung ? 'Samsung Internet' : firefox ? 'Firefox' : chrome ? 'Chrome' : safari ? 'Safari' : 'your browser' };
})();
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let state = { installed: isStandalone(), prompt: false, requested: false, swReady: false, swError: null, outcome: null };
const set = (p) => { state = { ...state, ...p }; listeners.forEach((l) => l()); };
export const usePwa = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);

export function pwaStatus(s = state) {
  if (s.installed) return 'installed';
  if (s.requested) return 'requested';
  if (s.prompt) return 'available';
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return 'unavailable';
  if (platform.ios || (platform.mac && platform.safari) || platform.firefox || platform.samsung) return 'manual';
  return 'manual';
}
export async function install() {
  if (!deferred) return false;
  set({ requested: true }); deferred.prompt();
  const r = await deferred.userChoice; deferred = null;
  set({ requested: false, prompt: false, outcome: r.outcome });       // "installed" is only claimed after the appinstalled event
  if (r.outcome === 'dismissed') toast('Installation cancelled — you can install later from the menu.', { kind: 'info' });
  return r.outcome === 'accepted';
}
export function instructions() {
  const p = platform;
  if (p.ios) return { title: 'Add to Home Screen (Safari)', steps: p.safari ? ['Tap the Share button in Safari’s toolbar (the square with an arrow).', 'Scroll down and choose “Add to Home Screen”.', 'Tap “Add”. মুক্তপাতা now opens like an app.'] : ['Open this page in Safari — iPhone and iPad can only install web apps from Safari.', 'Then tap Share → “Add to Home Screen” → “Add”.'], note: 'iOS does not show an automatic install prompt, so this one-time manual step is required.' };
  if (p.mac && p.safari) return { title: 'Add to Dock (Safari)', steps: ['In the menu bar choose File → “Add to Dock…”.', 'Confirm the name and click “Add”.'], note: 'Requires macOS Sonoma or later.' };
  if (p.firefox) return { title: 'Firefox', steps: p.android ? ['Open the ⋮ menu.', 'Choose “Install”.'] : ['Firefox on desktop cannot install web apps. Open this site in Chrome or Edge to install it, or just keep using it in a tab — offline downloads still work.'] };
  if (p.samsung) return { title: 'Samsung Internet', steps: ['Open the ☰ menu.', 'Choose “Add page to” → “Home screen”.'] };
  if (p.android) return { title: 'Install on Android', steps: ['Open the browser menu (⋮).', 'Choose “Install app” or “Add to Home screen”.'] };
  if (p.mac || p.win) return { title: `Install in ${p.browser}`, steps: [`Look for the install icon in the address bar (a small monitor with a down-arrow), or open the ⋮ menu → “Install মুক্তপাতা…”.`, 'Click “Install”. The app opens in its own window.'] };
  return { title: 'Install', steps: ['Use your browser’s menu and look for “Install app” or “Add to Home screen”.'] };
}
let installEventsCaptured = false;
export function captureInstallEvents() {
  if (installEventsCaptured) return;
  installEventsCaptured = true;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; set({ prompt: true }); });
  addEventListener('appinstalled', () => { deferred = null; set({ installed: true, prompt: false, requested: false }); toast('মুক্তপাতা is installed. Open it from your apps.', { kind: 'success' }); });
  matchMedia('(display-mode: standalone)').addEventListener?.('change', (e) => set({ installed: e.matches }));
}
export function initPwa(enabled = true) {
  captureInstallEvents();
  if (!('serviceWorker' in navigator) || !window.isSecureContext) { set({ swError: window.isSecureContext ? 'Service workers are not supported in this browser.' : 'Offline features need HTTPS (or localhost).' }); return; }
  if (!enabled) { navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())); return; }
  navigator.serviceWorker.register('/sw.js').then((reg) => {
    set({ swReady: true }); reg.update().catch(() => {});
    if ('sync' in reg) addEventListener('online', () => reg.sync.register('lib-sync').catch(() => {}));
  }).catch((e) => set({ swError: e.message }));
}
