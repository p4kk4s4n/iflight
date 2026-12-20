import { describe, expect, it } from 'vitest';
import {
  AIRCRAFT_COSTS,
  ProgressionManager,
  SKIN_COSTS,
  WEAPON_COSTS,
} from '../src/core/ProgressionManager';
import { getSecondaryWeapon, PRIMARY_WEAPONS, SECONDARY_WEAPONS } from '../src/combat/Weapons';
import { SKIN_LIST } from '../src/aircraft/Skins';

describe('ProgressionManager', () => {
  it('starts with Bushcat, standard skin, and base weapons unlocked', () => {
    const pm = new ProgressionManager(false);
    expect(pm.isAircraftUnlocked('bush')).toBe(true);
    expect(pm.isAircraftUnlocked('fighter')).toBe(false);
    expect(pm.isAircraftUnlocked('alien')).toBe(false);
    expect(pm.isSkinUnlocked('standard')).toBe(true);
    expect(pm.isSkinUnlocked('usa')).toBe(false);
    expect(pm.isWeaponUnlocked('bush_rockets')).toBe(true);
    expect(pm.isWeaponUnlocked('fighter_aim9')).toBe(true);
    expect(pm.isWeaponUnlocked('alien_beam')).toBe(true);
    expect(pm.isWeaponUnlocked('alien_singularity')).toBe(false);
  });

  it('earns points, rejects unaffordable unlocks, and unlocks when affordable', () => {
    const pm = new ProgressionManager(false);
    pm.addPoints(200);
    expect(pm.getState().points).toBe(200);
    expect(pm.unlockAircraft('fighter')).toBe(false);

    pm.addPoints(AIRCRAFT_COSTS.fighter);
    expect(pm.unlockAircraft('fighter')).toBe(true);
    expect(pm.isAircraftUnlocked('fighter')).toBe(true);
    expect(pm.getState().points).toBe(200);

    expect(pm.unlockSkin('usa')).toBe(false);
    pm.addPoints(SKIN_COSTS.usa);
    expect(pm.unlockSkin('usa')).toBe(true);
    expect(pm.isSkinUnlocked('usa')).toBe(true);

    pm.addPoints(WEAPON_COSTS.bush_napalm);
    expect(pm.unlockWeapon('bush_napalm')).toBe(true);
    expect(pm.isWeaponUnlocked('bush_napalm')).toBe(true);
  });

  it('supports sandboxUnlockAll toggle without spending points', () => {
    const pm = new ProgressionManager(false);
    pm.setSandboxUnlockAll(true);
    expect(pm.isAircraftUnlocked('alien')).toBe(true);
    expect(pm.isSkinUnlocked('nordic')).toBe(true);
    expect(pm.isWeaponUnlocked('alien_singularity')).toBe(true);
    expect(pm.getState().points).toBe(0);

    pm.setSandboxUnlockAll(false);
    expect(pm.isAircraftUnlocked('alien')).toBe(false);
  });

  it('records best survivor wave and score monotonically', () => {
    const pm = new ProgressionManager(false);
    pm.recordSurvivorResult(3, 1500);
    pm.recordSurvivorResult(2, 900);
    expect(pm.getState().bestSurvivorWave).toBe(3);
    expect(pm.getState().bestScore).toBe(1500);
    pm.recordSurvivorResult(5, 3200);
    expect(pm.getState().bestSurvivorWave).toBe(5);
    expect(pm.getState().bestScore).toBe(3200);
  });
});

describe('Weapons & Skins catalog', () => {
  it('provides unique primary and secondary weapons for every airframe', () => {
    for (const id of ['bush', 'seaplane', 'heli', 'fighter', 'bomber', 'alien'] as const) {
      expect(PRIMARY_WEAPONS[id].aircraftId).toBe(id);
      expect(SECONDARY_WEAPONS[id].length).toBeGreaterThanOrEqual(2);
      const fallback = getSecondaryWeapon(id, 'nonexistent');
      expect(fallback.id).toBe(SECONDARY_WEAPONS[id][0].id);
    }
    expect(getSecondaryWeapon('alien', 'alien_singularity').kind).toBe('singularity');
    expect(getSecondaryWeapon('bomber', 'bomber_carpet').projectileCount).toBe(5);
    expect(AIRCRAFT_COSTS.seaplane).toBe(600);
    expect(AIRCRAFT_COSTS.heli).toBe(950);
    expect(AIRCRAFT_COSTS.bomber).toBe(1600);
    expect(SKIN_LIST.length).toBe(8);
  });
});
