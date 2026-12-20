import { describe, expect, it } from 'vitest';
import { FlightPhysics } from '../src/aircraft/FlightPhysics';
import type { ControlInput, SimSettings } from '../src/types/sim';
import { DEFAULT_SEED } from '../src/world/Airfields';

const BASE_SETTINGS: SimSettings = {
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
  callsign: 'TEST-1',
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

describe('FlightPhysics (Multi-Aircraft 6-DOF, Cold Start, Gear, Clouds, Fauna)', () => {
  it('maintains normalized quaternion with zero NaN across steep climbs and rolls', () => {
    const physics = new FlightPhysics();
    physics.resetToPreset('freeFlight', DEFAULT_SEED);

    const input: ControlInput = { pitch: 0.85, roll: 0.9, rudder: 0.1, throttle: 1.0, brakes: 0 };
    for (let i = 0; i < 600; i++) {
      physics.step(1 / 120, input, BASE_SETTINGS);
      expect(Number.isFinite(physics.quaternion.w)).toBe(true);
      expect(Number.isFinite(physics.position.y)).toBe(true);
      expect(physics.quaternion.length()).toBeCloseTo(1.0, 5);
    }
  });

  it('gates Runway 09 takeoff thrust behind engine cold-start and lifts off cleanly once started', () => {
    const physics = new FlightPhysics();
    physics.resetToPreset('runway09', DEFAULT_SEED);
    const startX = physics.position.x;
    const startY = physics.position.y;

    expect(physics.engineState).toBe('off');
    for (let i = 0; i < 120 * 2; i++) {
      physics.step(1 / 120, { pitch: 0, roll: 0, rudder: 0, throttle: 1.0, brakes: 0 }, BASE_SETTINGS);
    }
    // Engine OFF produces zero thrust (aircraft remains parked near threshold)
    expect(Math.abs(physics.position.x - startX)).toBeLessThan(2.0);

    // Start engine and spool to running, then take off
    physics.startEngine();
    for (let i = 0; i < 120 * 17.5; i++) {
      const kts = physics.airspeedMs * 1.943844;
      const pitch = kts > 52 ? 0.55 : 0;
      physics.step(1 / 120, { pitch, roll: 0, rudder: 0, throttle: 1.0, brakes: 0 }, BASE_SETTINGS);
    }

    expect(physics.engineState).toBe('running');
    expect(physics.position.x).toBeGreaterThan(startX + 200);
    expect(physics.airspeedMs * 1.943844).toBeGreaterThan(55);
    expect(physics.position.y).toBeGreaterThan(startY + 4.0);
    expect(physics.onGround).toBe(false);
    expect(physics.crashed).toBe(false);
  });

  it('increases lift/climb and drag when deploying flaps (0° -> 30°)', () => {
    const clean = new FlightPhysics();
    const flapped = new FlightPhysics();
    clean.resetToPreset('finalApproach', DEFAULT_SEED);
    flapped.resetToPreset('finalApproach', DEFAULT_SEED);

    clean.setFlapsStage(0);
    clean.flapsAngleDeg = 0;
    flapped.setFlapsStage(2);
    flapped.flapsAngleDeg = 30;

    const hold: ControlInput = { pitch: 0.05, roll: 0, rudder: 0, throttle: 0.4, brakes: 0 };
    for (let i = 0; i < 60; i++) {
      clean.step(1 / 120, hold, BASE_SETTINGS);
      flapped.step(1 / 120, hold, BASE_SETTINGS);
    }

    expect(flapped.velocity.y).toBeGreaterThan(clean.velocity.y);
    expect(flapped.airspeedMs).toBeLessThan(clean.airspeedMs);
  });

  it('detects aerodynamic stall at high pitch / low speed and recovers on nose-down + power', () => {
    const physics = new FlightPhysics();
    physics.resetToPreset('freeFlight', DEFAULT_SEED);

    let sawStall = false;
    for (let i = 0; i < 120 * 12; i++) {
      physics.step(1 / 120, { pitch: 0.65, roll: 0, rudder: 0, throttle: 0.0, brakes: 0 }, BASE_SETTINGS);
      if (physics.isStalling) {
        sawStall = true;
        break;
      }
    }
    expect(sawStall).toBe(true);

    for (let i = 0; i < 120 * 6; i++) {
      physics.step(1 / 120, { pitch: -0.5, roll: 0, rudder: 0, throttle: 1.0, brakes: 0 }, BASE_SETTINGS);
    }
    expect(physics.isStalling).toBe(false);
    expect(physics.airspeedMs * 1.943844).toBeGreaterThan(55);
  });

  it('accelerates VX-22 RaptorJet past 480 kts with afterburner and reduces drag with gear retracted', () => {
    const fighter = new FlightPhysics();
    fighter.setAircraft('fighter', DEFAULT_SEED);
    fighter.resetToPreset('freeFlight', DEFAULT_SEED);

    const fighterSettings = { ...BASE_SETTINGS, aircraftId: 'fighter' as const };
    const retracted = new FlightPhysics();
    retracted.setAircraft('fighter', DEFAULT_SEED);
    retracted.resetToPreset('freeFlight', DEFAULT_SEED);
    retracted.setGearTarget(0);
    retracted.gearDeploy = 0;

    const deployed = new FlightPhysics();
    deployed.setAircraft('fighter', DEFAULT_SEED);
    deployed.resetToPreset('freeFlight', DEFAULT_SEED);
    deployed.setGearTarget(1);
    deployed.gearDeploy = 1;

    for (let i = 0; i < 120 * 12; i++) {
      fighter.step(1 / 120, { pitch: 0, roll: 0, rudder: 0, throttle: 1.0, brakes: 0 }, fighterSettings);
      retracted.step(1 / 120, { pitch: 0, roll: 0, rudder: 0, throttle: 0.6, brakes: 0 }, fighterSettings);
      deployed.step(1 / 120, { pitch: 0, roll: 0, rudder: 0, throttle: 0.6, brakes: 0 }, fighterSettings);
    }

    expect(fighter.afterburnerActive).toBe(true);
    expect(fighter.airspeedMs * 1.943844).toBeGreaterThan(480);
    expect(retracted.airspeedMs).toBeGreaterThan(deployed.airspeedMs);
  });

  it('flies X-09 Aetherion past 580 kts and stabilizes low-speed anti-grav hover without stalling', () => {
    const alien = new FlightPhysics();
    alien.setAircraft('alien', DEFAULT_SEED);
    alien.resetToPreset('freeFlight', DEFAULT_SEED);
    const alienSettings = { ...BASE_SETTINGS, aircraftId: 'alien' as const };

    for (let i = 0; i < 120 * 10; i++) {
      alien.step(1 / 120, { pitch: 0, roll: 0, rudder: 0, throttle: 1.0, brakes: 0 }, alienSettings);
    }
    expect(alien.airspeedMs * 1.943844).toBeGreaterThan(580);
    expect(alien.isStalling).toBe(false);

    // Check low-speed anti-grav envelope stability
    alien.resetToPreset('finalApproach', DEFAULT_SEED);
    alien.velocity.set(16, 0, 0); // ~31 kts
    for (let i = 0; i < 120 * 2; i++) {
      alien.step(1 / 120, { pitch: 0, roll: 0, rudder: 0, throttle: 0.5, brakes: 0 }, alienSettings);
    }
    expect(alien.isStalling).toBe(false);
    expect(alien.velocity.y).toBeGreaterThan(-4.5);
  });

  it('injects turbulence buffeting inside dense clouds', () => {
    const calm = new FlightPhysics();
    const cloudy = new FlightPhysics();
    calm.resetToPreset('freeFlight', DEFAULT_SEED);
    cloudy.resetToPreset('freeFlight', DEFAULT_SEED);
    cloudy.setExternalCloudDensity(0.95);

    for (let i = 0; i < 60; i++) {
      calm.step(1 / 120, { pitch: 0, roll: 0, rudder: 0, throttle: 0.72, brakes: 0 }, BASE_SETTINGS);
      cloudy.step(1 / 120, { pitch: 0, roll: 0, rudder: 0, throttle: 0.72, brakes: 0 }, BASE_SETTINGS);
    }

    expect(cloudy.cloudTurbulence).toBeGreaterThan(0.5);
    expect(Math.abs(cloudy.velocity.y - calm.velocity.y)).toBeGreaterThan(0.4);
  });

  it('emits unique explosion kinds from bird-strike hull depletion (standard / incendiary / sonic)', () => {
    const cases: Array<{ id: 'bush' | 'fighter' | 'alien'; expected: 'standard' | 'incendiary' | 'sonic' }> = [
      { id: 'bush', expected: 'standard' },
      { id: 'fighter', expected: 'incendiary' },
      { id: 'alien', expected: 'sonic' },
    ];

    for (const c of cases) {
      const p = new FlightPhysics();
      p.setAircraft(c.id, DEFAULT_SEED);
      p.resetToPreset('freeFlight', DEFAULT_SEED);
      p.applyBirdStrike(45, p.position.x, p.position.y, p.position.z);
      expect(p.hullIntegrity).toBe(55);
      expect(p.crashed).toBe(false);
      p.applyBirdStrike(60, p.position.x, p.position.y, p.position.z);
      expect(p.crashed).toBe(true);
      expect(p.pendingCrashEvent?.kind).toBe(c.expected);
    }
  });

  it('grades landing touchdowns accurately across Butter, Firm, Bush, and Gear Collapse', () => {
    expect(FlightPhysics.gradeLanding(48, 1.8, 'asphalt', 0, true)).toBe('Butter!');
    expect(FlightPhysics.gradeLanding(135, 3.0, 'asphalt', 0, true)).toBe('Smooth');
    expect(FlightPhysics.gradeLanding(260, 6.2, 'asphalt', 0, true)).toBe('Firm');
    expect(FlightPhysics.gradeLanding(420, 2.0, 'asphalt', 1, true)).toBe('Hard Bounce');
    expect(FlightPhysics.gradeLanding(140, 0.0, 'grass', 0, false)).toBe('Bush Landing!');
    expect(FlightPhysics.gradeLanding(820, 2.0, 'asphalt', 0, true)).toBe('Gear Collapse');
    expect(FlightPhysics.gradeLanding(200, 0.0, 'water', 0, false)).toBe('Water Splashdown');
  });
});
