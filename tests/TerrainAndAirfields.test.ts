import { describe, expect, it } from 'vitest';
import {
  AIRFIELDS,
  DEFAULT_SEED,
  getAirfieldDirection,
  isInsideAirfieldExclusion,
} from '../src/world/Airfields';
import { sampleTerrain } from '../src/world/Noise';

describe('Deterministic Terrain & Airfield Plateaus', () => {
  it('returns identical heights deterministically for the same world coordinate and seed', () => {
    const a = sampleTerrain(1240.5, -830.25, DEFAULT_SEED);
    const b = sampleTerrain(1240.5, -830.25, DEFAULT_SEED);
    expect(a.height).toBe(b.height);
    expect(a.riverMask).toBe(b.riverMask);
  });

  it('smoothly flattens all three airfields to their exact target elevations', () => {
    for (const af of AIRFIELDS) {
      const { fx, fz, rx, rz } = getAirfieldDirection(af);
      // Check center, both thresholds, and runway edges
      const offsets = [
        [0, 0],
        [af.length * 0.48, 0],
        [-af.length * 0.48, 0],
        [0, af.width * 0.5],
        [0, -af.width * 0.5],
      ];
      for (const [along, cross] of offsets) {
        const wx = af.cx + fx * along + rx * cross;
        const wz = af.cz + fz * along + rz * cross;
        const s = sampleTerrain(wx, wz, DEFAULT_SEED);
        expect(s.height).toBeCloseTo(af.elevation, 1);
      }
    }
  });

  it('exposes carved waterways dipping below WATER_LEVEL (0.0m)', () => {
    let minSample = Infinity;
    for (let x = -2000; x <= 2000; x += 120) {
      for (let z = 350; z <= 1450; z += 40) {
        const h = sampleTerrain(x, z, DEFAULT_SEED).height;
        if (h < minSample) minSample = h;
      }
    }
    expect(minSample).toBeLessThan(-2.0);
  });

  it('strictly excludes foliage on all runways, aprons, and 1800m approach corridors', () => {
    for (const af of AIRFIELDS) {
      const { fx, fz, rx, rz } = getAirfieldDirection(af);
      // Runway centerline & edges
      for (let along = -af.length * 0.5; along <= af.length * 0.5; along += 100) {
        for (const cross of [-af.width * 0.5, 0, af.width * 0.5]) {
          const wx = af.cx + fx * along + rx * cross;
          const wz = af.cz + fz * along + rz * cross;
          expect(isInsideAirfieldExclusion(wx, wz)).toBe(true);
        }
      }

      // Final approach clearance corridors out to 1700m past both thresholds
      for (const sign of [-1, 1]) {
        for (let d = 50; d <= 1700; d += 150) {
          const along = sign * (af.length * 0.5 + d);
          const wx = af.cx + fx * along;
          const wz = af.cz + fz * along;
          expect(isInsideAirfieldExclusion(wx, wz)).toBe(true);
        }
      }
    }
  });
});
