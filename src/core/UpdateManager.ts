import type { AppVersionManifest, UpdateInstallMode, UpdateState } from '../types/sim';

export const APP_VERSION = '2.1.1';
const STORAGE_KEY_AUTO = 'aetherwing.autoUpdateEnabled';
const STORAGE_KEY_MODE = 'aetherwing.updateInstallMode';
const CHECK_INTERVAL_MS = 20 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4000;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function parseSemVer(v: string): [number, number, number] | null {
  const cleaned = v.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.');
  if (parts.length < 2) return null;
  const nums = parts.slice(0, 3).map((p) => Number.parseInt(p, 10));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0];
}

export function isNewerVersion(latest: string, current: string): boolean {
  const l = parseSemVer(latest);
  const c = parseSemVer(current);
  if (!l || !c) return false;
  if (l[0] !== c[0]) return l[0] > c[0];
  if (l[1] !== c[1]) return l[1] > c[1];
  return l[2] > c[2];
}

export function shouldDeferAutoInstall(
  mode: UpdateInstallMode,
  isDirtyOrActiveFlight: boolean
): { defer: boolean; reason: string | null } {
  if (mode === 'next-load') {
    return { defer: true, reason: 'Staged for next app load' };
  }
  if (isDirtyOrActiveFlight) {
    return { defer: true, reason: 'Deferred while active flight / input is open' };
  }
  return { defer: false, reason: null };
}

async function fetchWithTimeout(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { cache: 'no-store', signal: ctrl.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export class UpdateManager {
  private state: UpdateState;
  private listeners = new Set<(s: UpdateState) => void>();
  private intervalId: number | null = null;
  private waitingSw: ServiceWorker | null = null;
  private deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
  private readonly isActiveGuard: () => boolean;
  private disposed = false;

  constructor(isActiveGuard: () => boolean) {
    this.isActiveGuard = isActiveGuard;

    let autoUpdateEnabled = true;
    let installMode: UpdateInstallMode = 'idle';
    try {
      const savedAuto = localStorage.getItem(STORAGE_KEY_AUTO);
      if (savedAuto !== null) autoUpdateEnabled = savedAuto === 'true';
      const savedMode = localStorage.getItem(STORAGE_KEY_MODE);
      if (savedMode === 'idle' || savedMode === 'next-load') installMode = savedMode;
    } catch {
      // ignore
    }

    const isStandalone =
      typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        Boolean((window.navigator as unknown as { standalone?: boolean }).standalone));

    this.state = {
      currentVersion: APP_VERSION,
      latestVersion: APP_VERSION,
      releaseNotesUrl: 'https://github.com/p4kk4s4n/iflight/releases',
      updateAvailable: false,
      checking: false,
      lastCheckedAt: null,
      error: null,
      autoUpdateEnabled,
      installMode,
      deferredReason: null,
      waitingWorker: false,
      canInstallPwa: false,
      isStandalonePwa: isStandalone,
    };

    this.initServiceWorkerHooks();
    this.initPwaInstallHook();
    this.scheduleChecks();
  }

  public getState(): UpdateState {
    return { ...this.state };
  }

  public subscribe(listener: (s: UpdateState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getState();
    for (const l of this.listeners) l(snap);
  }

  public setAutoUpdateEnabled(enabled: boolean): void {
    this.state.autoUpdateEnabled = enabled;
    try {
      localStorage.setItem(STORAGE_KEY_AUTO, String(enabled));
    } catch {
      // ignore
    }
    this.emit();
  }

  public setInstallMode(mode: UpdateInstallMode): void {
    this.state.installMode = mode;
    try {
      localStorage.setItem(STORAGE_KEY_MODE, mode);
    } catch {
      // ignore
    }
    if (this.state.updateAvailable) {
      this.state.deferredReason = shouldDeferAutoInstall(mode, this.isActiveGuard()).reason;
    }
    this.emit();
  }

  private handleBeforeInstallPrompt = (ev: Event): void => {
    ev.preventDefault();
    this.deferredInstallPrompt = ev as BeforeInstallPromptEvent;
    this.state.canInstallPwa = true;
    this.emit();
  };

  private handleAppInstalled = (): void => {
    this.deferredInstallPrompt = null;
    this.state.canInstallPwa = false;
    this.state.isStandalonePwa = true;
    this.emit();
  };

  private initPwaInstallHook(): void {
    if (typeof window === 'undefined') return;
    window.addEventListener('beforeinstallprompt', this.handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', this.handleAppInstalled);
  }

  public async promptInstallPwa(): Promise<boolean> {
    if (!this.deferredInstallPrompt) return false;
    await this.deferredInstallPrompt.prompt();
    const choice = await this.deferredInstallPrompt.userChoice;
    this.deferredInstallPrompt = null;
    this.state.canInstallPwa = false;
    if (choice.outcome === 'accepted') this.state.isStandalonePwa = true;
    this.emit();
    return choice.outcome === 'accepted';
  }

  private initServiceWorkerHooks(): void {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (!reg || this.disposed) return;
        if (reg.waiting) {
          this.waitingSw = reg.waiting;
          this.state.waitingWorker = true;
          this.emit();
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              this.waitingSw = installing;
              this.state.waitingWorker = true;
              this.emit();
            }
          });
        });
      })
      .catch(() => undefined);
  }

  private scheduleChecks(): void {
    window.setTimeout(() => {
      if (!this.disposed) void this.checkNow();
    }, 3500);

    this.intervalId = window.setInterval(() => {
      if (!this.disposed) void this.checkNow();
    }, CHECK_INTERVAL_MS);

    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private handleVisibilityChange = (): void => {
    if (document.visibilityState === 'visible' && !this.disposed) {
      void this.checkNow();
    }
  };

  public async checkNow(): Promise<void> {
    if (this.state.checking) return;
    this.state.checking = true;
    this.state.error = null;
    this.emit();

    try {
      let latest = APP_VERSION;
      let releaseUrl = 'https://github.com/p4kk4s4n/iflight/releases';

      // Prefer GitHub Releases API check (or fall back to local cache-busted version.json)
      try {
        const res = await fetchWithTimeout(`./version.json?t=${Date.now()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const manifest = (await res.json()) as Partial<AppVersionManifest>;
        if (typeof manifest.version === 'string') latest = manifest.version;
      } catch {
        const ghRes = await fetchWithTimeout('https://api.github.com/repos/p4kk4s4n/iflight/releases/latest');
        if (!ghRes.ok) throw new Error(`HTTP ${ghRes.status}`);
        const rel = (await ghRes.json()) as { tag_name?: string; html_url?: string };
        if (typeof rel.tag_name === 'string') latest = rel.tag_name.replace(/^v/i, '');
        if (typeof rel.html_url === 'string') releaseUrl = rel.html_url;
      }

      // Also silently check GitHub Releases for newer tagged versions if online
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        try {
          const ghRes = await fetchWithTimeout('https://api.github.com/repos/p4kk4s4n/iflight/releases/latest');
          if (ghRes.ok) {
            const rel = (await ghRes.json()) as { tag_name?: string; html_url?: string };
            if (typeof rel.tag_name === 'string') {
              const ghVer = rel.tag_name.replace(/^v/i, '');
              if (isNewerVersion(ghVer, latest)) latest = ghVer;
            }
            if (typeof rel.html_url === 'string') releaseUrl = rel.html_url;
          }
        } catch {
          // Offline / isolated Wi-Fi router — silently keep version.json result
        }
      }

      this.state.latestVersion = latest;
      this.state.releaseNotesUrl = releaseUrl;
      this.state.updateAvailable = isNewerVersion(latest, this.state.currentVersion);
      this.state.lastCheckedAt = Date.now();

      if (this.state.updateAvailable && this.state.autoUpdateEnabled) {
        const decision = shouldDeferAutoInstall(this.state.installMode, this.isActiveGuard());
        if (!decision.defer) {
          this.installNow();
          return;
        }
        this.state.deferredReason = decision.reason;
      } else {
        this.state.deferredReason = null;
      }
    } catch (err) {
      this.state.error = err instanceof Error ? err.message : 'Offline (no update server)';
    } finally {
      this.state.checking = false;
      this.emit();
    }
  }

  public installNow(): void {
    if (this.waitingSw) {
      this.waitingSw.postMessage({ type: 'SKIP_WAITING' });
      navigator.serviceWorker?.addEventListener(
        'controllerchange',
        () => {
          window.location.reload();
        },
        { once: true }
      );
      return;
    }
    if (typeof caches !== 'undefined') {
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .finally(() => {
          const url = new URL(window.location.href);
          url.searchParams.set('v', this.state.latestVersion ?? String(Date.now()));
          window.location.replace(url.toString());
        });
    } else {
      window.location.reload();
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    window.removeEventListener('beforeinstallprompt', this.handleBeforeInstallPrompt);
    window.removeEventListener('appinstalled', this.handleAppInstalled);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.listeners.clear();
  }
}
