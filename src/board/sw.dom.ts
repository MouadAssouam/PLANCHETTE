// Offline Service Worker registration (Spec 4, Requirement 7.1; NEV-6).
// Fails silently with zero user-facing error on unsupported or insecure browsers.
//
// Built page only. On the dev server every module is served under the same path after each save, so a worker caching
// them kept showing the page as it was on the day it first cached it (found in QA: the walnut-and-gold skin went on
// showing at localhost:5173 long after the Breathing Window replaced it). In dev this removes any worker and offline
// cache an earlier run left, so the next reload is the code on disk.

const CACHE_PREFIX = 'planchette-offline';

export function registerOfflineWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  if (typeof window !== 'undefined' && !window.isSecureContext) return;
  try {
    if (import.meta.env.DEV) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
        .catch(() => undefined);
      if (typeof caches !== 'undefined') {
        void caches
          .keys()
          .then((names) => Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX)).map((name) => caches.delete(name))))
          .catch(() => undefined);
      }
      return;
    }
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  } catch {
    // Offline caching is progressive enhancement; never block the board.
  }
}
