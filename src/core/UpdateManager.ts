import type { AppVersionManifest, UpdateInstallMode, UpdateState } from '../types/sim';

export const APP_VERSION = '1.1.0';
const STORAGE_KEY_AUTO = 'aetherwing.autoUpdateEnabled';
const STORAGE_KEY_MODE = 'aetherwing.updateInstallMode';
const CHECK_INTERVAL_MS = 20 * 60 * 1000; // 20 minutes

function parseSemVer(v: string): [number, number, number] | null {
  const cleaned = v.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.');
  if (parts.length < 2) return null;
  const nums = parts.slice(0, 3).map((p) => Number.parseInt(p, 10));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0];
}

/**
 * Pure SemVer comparator (strips leading 'v', compares major.minor.patch).
 */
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

export class UpdateManager {
  private state: UpdateState;
  private listeners = new Set<(s: UpdateState) => void>();
  private intervalId: number | null = null;
  private waitingSw: ServiceWorker | null = null;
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
      // Ignore storage access errors in restricted sandboxes
    }

    this.state = {
      currentVersion: APP_VERSION,
      latestVersion: APP_VERSION,
      updateAvailable: false,
      checking: false,
      lastCheckedAt: null,
      error: null,
      autoUpdateEnabled,
      installMode,
      deferredReason: null,
      waitingWorker: false,
    };

    this.initServiceWorkerHooks();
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
      const d = shouldDeferAutoInstall(mode, this.isActiveGuard());
      this.state.deferredReason = d.reason;
    }
    this.emit();
  }

  private initServiceWorkerHooks(): void {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    navigator.serviceWorker.getRegistration().then((reg) => {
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
    }).catch(() => undefined);
  }

  private scheduleChecks(): void {
    // Initial check deferred slightly so first WebGL2 render is unblocked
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
      try {
        const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const manifest = (await res.json()) as Partial<AppVersionManifest>;
        if (typeof manifest.version === 'string') latest = manifest.version;
      } catch {
        // Fallback to GitHub Releases API when deployed manifest is unreachable
        const ghRes = await fetch('https://api.github.com/repos/p4kk4s4n/iflight/releases/latest', {
          cache: 'no-store',
        });
        if (!ghRes.ok) throw new Error(`HTTP ${ghRes.status}`);
        const rel = (await ghRes.json()) as { tag_name?: string };
        if (typeof rel.tag_name === 'string') latest = rel.tag_name.replace(/^v/i, '');
      }

      this.state.latestVersion = latest;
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
      this.state.error = err instanceof Error ? err.message : 'Unable to reach version manifest';
    } finally {
      this.state.checking = false;
      this.emit();
    }
  }

  public installNow(): void {
    if (this.waitingSw) {
      this.waitingSw.postMessage({ type: 'SKIP_WAITING' });
      navigator.serviceWorker?.addEventListener('controllerchange', () => {
        window.location.reload();
      }, { once: true });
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
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.listeners.clear();
  }
}
