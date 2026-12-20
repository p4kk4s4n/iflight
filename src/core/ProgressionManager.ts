import type { AircraftId, ProgressionState, SkinId } from '../types/sim';

export const AIRCRAFT_COSTS: Record<AircraftId, number> = {
  bush: 0,
  seaplane: 600,
  heli: 950,
  fighter: 1200,
  bomber: 1600,
  alien: 2800,
};

export const SKIN_COSTS: Record<SkinId, number> = {
  standard: 0,
  stealth: 300,
  crimson: 350,
  arctic: 350,
  usa: 450,
  uk: 450,
  japan: 450,
  nordic: 450,
};

export const WEAPON_COSTS: Record<string, number> = {
  bush_rockets: 0,
  bush_napalm: 400,
  seaplane_torpedo: 0,
  seaplane_depth: 450,
  heli_hydra: 0,
  heli_hellfire: 650,
  fighter_aim9: 0,
  fighter_cluster: 650,
  fighter_bunker: 850,
  bomber_carpet: 0,
  bomber_cruise: 750,
  bomber_moab: 1100,
  alien_beam: 0,
  alien_arc: 900,
  alien_singularity: 1200,
};

const STORAGE_KEY = 'aetherwing.progression.v2';

function createDefaultState(): ProgressionState {
  return {
    points: 0,
    totalEarned: 0,
    unlockedAircraft: ['bush'],
    unlockedSkins: ['standard'],
    unlockedWeapons: [
      'bush_rockets',
      'seaplane_torpedo',
      'heli_hydra',
      'fighter_aim9',
      'bomber_carpet',
      'alien_beam',
    ],
    bestSurvivorWave: 0,
    bestScore: 0,
    bestCourseTimeSec: null,
    sandboxUnlockAll: false,
  };
}

export class ProgressionManager {
  private state: ProgressionState;
  private listeners = new Set<(s: ProgressionState) => void>();

  constructor(persist = true) {
    this.state = persist ? this.load() : createDefaultState();
    this.persistEnabled = persist;
  }

  private readonly persistEnabled: boolean;

  private load(): ProgressionState {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw) as Partial<ProgressionState>;
      const def = createDefaultState();
      return {
        points: typeof parsed.points === 'number' && parsed.points >= 0 ? Math.floor(parsed.points) : 0,
        totalEarned: typeof parsed.totalEarned === 'number' && parsed.totalEarned >= 0 ? Math.floor(parsed.totalEarned) : 0,
        unlockedAircraft: Array.isArray(parsed.unlockedAircraft)
          ? Array.from(new Set(['bush' as AircraftId, ...parsed.unlockedAircraft]))
          : def.unlockedAircraft,
        unlockedSkins: Array.isArray(parsed.unlockedSkins)
          ? Array.from(new Set(['standard' as SkinId, ...parsed.unlockedSkins]))
          : def.unlockedSkins,
        unlockedWeapons: Array.isArray(parsed.unlockedWeapons)
          ? Array.from(new Set([...def.unlockedWeapons, ...parsed.unlockedWeapons]))
          : def.unlockedWeapons,
        bestSurvivorWave: typeof parsed.bestSurvivorWave === 'number' ? parsed.bestSurvivorWave : 0,
        bestScore: typeof parsed.bestScore === 'number' ? parsed.bestScore : 0,
        bestCourseTimeSec:
          typeof parsed.bestCourseTimeSec === 'number' && Number.isFinite(parsed.bestCourseTimeSec)
            ? parsed.bestCourseTimeSec
            : null,
        sandboxUnlockAll: Boolean(parsed.sandboxUnlockAll),
      };
    } catch {
      return createDefaultState();
    }
  }

  private save(): void {
    if (!this.persistEnabled) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // ignore storage errors
    }
  }

  private emit(): void {
    this.save();
    const snap = this.getState();
    for (const l of this.listeners) l(snap);
  }

  public getState(): ProgressionState {
    return {
      ...this.state,
      unlockedAircraft: [...this.state.unlockedAircraft],
      unlockedSkins: [...this.state.unlockedSkins],
      unlockedWeapons: [...this.state.unlockedWeapons],
    };
  }

  public subscribe(listener: (s: ProgressionState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public addPoints(delta: number): void {
    if (!Number.isFinite(delta) || delta <= 0) return;
    const rounded = Math.round(delta);
    this.state.points += rounded;
    this.state.totalEarned += rounded;
    this.emit();
  }

  public recordSurvivorResult(wave: number, score: number): void {
    let changed = false;
    if (wave > this.state.bestSurvivorWave) {
      this.state.bestSurvivorWave = wave;
      changed = true;
    }
    if (score > this.state.bestScore) {
      this.state.bestScore = score;
      changed = true;
    }
    if (changed) this.emit();
  }

  public recordCourseCompletion(timeSec: number): void {
    if (!Number.isFinite(timeSec) || timeSec <= 0) return;
    if (this.state.bestCourseTimeSec === null || timeSec < this.state.bestCourseTimeSec) {
      this.state.bestCourseTimeSec = Number(timeSec.toFixed(2));
      this.emit();
    }
  }

  public isAircraftUnlocked(id: AircraftId): boolean {
    return this.state.sandboxUnlockAll || this.state.unlockedAircraft.includes(id);
  }

  public isSkinUnlocked(id: SkinId): boolean {
    return this.state.sandboxUnlockAll || this.state.unlockedSkins.includes(id);
  }

  public isWeaponUnlocked(id: string): boolean {
    return this.state.sandboxUnlockAll || this.state.unlockedWeapons.includes(id);
  }

  public unlockAircraft(id: AircraftId): boolean {
    if (this.state.unlockedAircraft.includes(id)) return true;
    const cost = AIRCRAFT_COSTS[id];
    if (this.state.points < cost) return false;
    this.state.points -= cost;
    this.state.unlockedAircraft.push(id);
    this.emit();
    return true;
  }

  public unlockSkin(id: SkinId): boolean {
    if (this.state.unlockedSkins.includes(id)) return true;
    const cost = SKIN_COSTS[id];
    if (this.state.points < cost) return false;
    this.state.points -= cost;
    this.state.unlockedSkins.push(id);
    this.emit();
    return true;
  }

  public unlockWeapon(id: string): boolean {
    if (this.state.unlockedWeapons.includes(id)) return true;
    const cost = WEAPON_COSTS[id] ?? 0;
    if (this.state.points < cost) return false;
    this.state.points -= cost;
    this.state.unlockedWeapons.push(id);
    this.emit();
    return true;
  }

  public setSandboxUnlockAll(enabled: boolean): void {
    this.state.sandboxUnlockAll = enabled;
    this.emit();
  }
}
