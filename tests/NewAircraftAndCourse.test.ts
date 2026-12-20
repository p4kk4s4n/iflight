import { describe, expect, it } from 'vitest';
import { FlightPhysics } from '../src/aircraft/FlightPhysics';
import { AIRCRAFT_ORDER, AIRCRAFT_PROFILES } from '../src/aircraft/AircraftProfiles';
import type { ControlInput, SimSettings } from '../src/types/sim';
import { DEFAULT_SEED, WATER_LEVEL, WATER_RUNWAYS } from '../src/world/Airfields';
import { sampleTerrain } from '../src/world/Noise';
import { ObstacleCourse } from '../src/world/ObstacleCourse';

const SETTINGS: SimSettings = {
  aircraftId: 'bush',
  skinId: 'standard',
  gameMode: 'free',
  courseCircuit: 'valley',
  difficulty: 'veteran',
  aiWingmenCount: 0,
  selectedSecondaryWeapon: {
    bush: 'bush_rockets',
    seaplane: 'seaplane_torpedo',
    heli: 'heli_hydra',
    fighter: 'fighter_aim9',
    bomber: 'bomber_carpet',
    alien: 'alien_beam',
  },
  mobileControls: 'auto',
  tiltSteer: false,
  callsign: 'TEST-V21',
  quality: 'high',
  timeOfDay: 'dawn',
  sunCycle: false,
  windLevel: 'calm',
  seed: DEFAULT_SEED,
  invertPitch: false,
  autoRudder: true,
  mouseYoke: false,
  muted: true,
  hudVisible: true,
};

describe('v2.1.0 Expanded Fleet, Waterways & Ring Race', () => {
  it('carves wide, deep water corridors below WATER_LEVEL for all 3 seaplane basins', () => {
    for (const wr of WATER_RUNWAYS) {
      const sCenter = sampleTerrain(wr.cx, wr.cz, DEFAULT_SEED);
      expect(sCenter.height).toBeLessThan(WATER_LEVEL - 1.0);
    }
  });

  it('floats CL-215 AquaWing safely on Emerald Fjord and lifts off from water', () => {
    const physics = new FlightPhysics();
    physics.setAircraft('seaplane', DEFAULT_SEED);
    physics.resetToPreset('emeraldWater', DEFAULT_SEED);
    expect(physics.onWater).toBe(true);
    expect(physics.crashed).toBe(false);

    // Accelerate across water & rotate gently for takeoff
    for (let i = 0; i < 120 * 14; i++) {
      const pitch = i > 120 * 8 ? 0.45 : 0.0;
      const ctrl: ControlInput = { pitch, roll: 0, rudder: 0, throttle: 1.0, brakes: 0 };
      physics.step(1 / 120, ctrl, { ...SETTINGS, aircraftId: 'seaplane' });
    }
    expect(physics.crashed).toBe(false);
    expect(physics.position.y).toBeGreaterThan(WATER_LEVEL + 6.0);
  });

  it('lifts AH-64V Valkyrie vertically with Collective > 55% and yaws cleanly in hover', () => {
    const physics = new FlightPhysics();
    physics.setAircraft('heli', DEFAULT_SEED);
    physics.resetToPreset('runway09', DEFAULT_SEED);
    physics.startEngine();

    const startY = physics.position.y;
    const startHdg = physics.getHeadingDeg();

    // Spool up & pull Collective up + rudder yaw
    for (let i = 0; i < 120 * 6; i++) {
      const ctrl: ControlInput = { pitch: 0, roll: 0, rudder: 0.7, throttle: 0.85, brakes: 0 };
      physics.step(1 / 120, ctrl, { ...SETTINGS, aircraftId: 'heli' });
    }
    expect(physics.crashed).toBe(false);
    expect(physics.position.y).toBeGreaterThan(startY + 8.0);
    expect(Math.abs(physics.getHeadingDeg() - startHdg)).toBeGreaterThan(15);
  });

  it('keeps B-52X Bomber durable (160 hull) and all 6 aircraft numerically stable', () => {
    expect(AIRCRAFT_PROFILES.bomber.maxHullIntegrity).toBe(160);
    expect(AIRCRAFT_ORDER.length).toBe(6);

    for (const id of AIRCRAFT_ORDER) {
      const physics = new FlightPhysics();
      physics.setAircraft(id, DEFAULT_SEED);
      physics.resetToPreset('freeFlight', DEFAULT_SEED);
      const ctrl: ControlInput = { pitch: 0.2, roll: 0.35, rudder: 0.1, throttle: 0.8, brakes: 0 };
      for (let i = 0; i < 240; i++) {
        physics.step(1 / 120, ctrl, { ...SETTINGS, aircraftId: id });
        expect(Number.isFinite(physics.position.y)).toBe(true);
        expect(Number.isFinite(physics.quaternion.w)).toBe(true);
      }
    }
  });

  it('detects ObstacleCourse ring passes, scales combo points, and awards completion bonus', () => {
    let earned = 0;
    let completed = false;
    const course = new ObstacleCourse({
      onRingPassed: (_i, _t, _c, pts) => { earned += pts; },
      onCourseComplete: (_name, _sec, bonus) => {
        earned += bonus;
        completed = true;
      },
    });
    course.setActive(true, DEFAULT_SEED, 'fjord');
    expect(course.totalRings).toBe(14);
    expect(course.getStartSpawn().y).toBeGreaterThan(WATER_LEVEL + 20);

    // Fly through every ring position in order
    for (let i = 0; i < course.totalRings; i++) {
      const sp = (course as unknown as { rings: { def: { wx: number; wy: number; wz: number } }[] }).rings[i].def;
      course.update(0.5, sp.wx, sp.wy, sp.wz);
    }
    expect(completed).toBe(true);
    // 50+100+150+11*200 = 2500 + 400 bonus = 2900
    expect(earned).toBe(2900);
    course.dispose();
  });
});
