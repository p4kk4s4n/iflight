import * as THREE from 'three';
import type {
  AircraftId,
  BirdStrikeEvent,
  ControlInput,
  CrashEvent,
  EngineState,
  ExplosionKind,
  FlapsStage,
  FlightTelemetry,
  HangarPhase,
  LandingGrade,
  LandingScorecard,
  NavBeacon,
  RunwayScreenMarker,
  SimSettings,
  SpawnPreset,
  SurfaceType,
  WindLevel,
} from '../types/sim';
import {
  AIRFIELDS,
  WATER_LEVEL,
  WATER_RUNWAYS,
  getAirfieldById,
  getAirfieldDirection,
  getRunwaySurfaceAt,
  getWaterRunwayAt,
} from '../world/Airfields';
import { sampleGroundSurface } from '../world/Noise';
import { AIRCRAFT_PROFILES, type AircraftProfile } from './AircraftProfiles';

const G = 9.80665;
const MS_TO_KTS = 1.943844;
const M_TO_FT = 3.28084;
const MS_TO_FPM = 196.8504;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const SPEED_OF_SOUND_MS = 340.29;
const FLAP_STAGES_DEG: readonly number[] = [0, 15, 30];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class FlightPhysics {
  public aircraftId: AircraftId = 'bush';
  public profile: AircraftProfile = AIRCRAFT_PROFILES.bush;

  // Double-precision world position (meters; +X East, +Y Up, -Z North)
  public position = { x: 0, y: 42 + 0.12 + 1.62, z: 0 };
  public velocity = new THREE.Vector3();
  public quaternion = new THREE.Quaternion();
  public angularVelocity = new THREE.Vector3(); // body-frame rad/s (x: pitch up, y: yaw left, z: roll left)

  // Engine startup / shutdown state machine
  public engineState: EngineState = 'off';
  public engineSpool = 0.0; // 0 (off) .. 1 (running)
  public throttle = 0.0;
  public rpm = 0;
  public afterburnerActive = false;

  // Flaps & retractable landing gear
  public flapsStage: FlapsStage = 0;
  public flapsAngleDeg = 0;
  public gearTarget: 0 | 1 = 1;
  public gearDeploy = 1.0; // 0 retracted .. 1 deployed
  public gearMoving = false;
  public gearWarning = false;
  public brakes = 0;

  // Hull damage & environment
  public hullIntegrity = 100; // 0..100%
  public inCloudDensity = 0;
  public cloudTurbulence = 0;
  public birdStrikeBanner: string | null = null;
  private birdStrikeTimer = 0;

  // Aerodynamic readouts
  public surfaceDeflections = { aileron: 0, elevator: 0, rudder: 0 };
  public gearCompression: [number, number, number] = [0, 0, 0];
  public wheelSpin = 0;
  public propAngle = 0;
  public plasmaAngle = 0;

  public onGround = true;
  public onWater = false;
  public autoHover = true;
  public surfaceType: SurfaceType = 'asphalt';
  private courseSpawnOverride: { x: number; y: number; z: number; yawDeg: number } | null = null;
  public aoaDeg = 0;
  public airspeedMs = 0;
  public mach = 0;
  public gLoad = 1.0;
  public vsiMs = 0;
  public altitudeAglM = 0;
  public isStalling = false;
  public terrainWarning = false;
  public crashed = false;
  public crashTime = 0;
  public crashReason: string | null = null;
  public scorecard: LandingScorecard | null = null;
  public flightPathXDeg = 0;
  public flightPathYDeg = 0;

  public windX = 0;
  public windZ = 0;
  public windSpeedKts = 0;
  public windDirDeg = 270;

  // Event triggers consumed by Engine / SoundEngine / CrashEffect
  public lastTouchdownChirp = 0;
  public flapMoving = false;
  public lastImpactThud = 0;
  public pendingCrashEvent: CrashEvent | null = null;
  public sonicBoomEvent = false;
  public engineStartSfx = false;
  public engineStopSfx = false;
  public birdStrikeSfx = false;
  public gearCycleSfx = false;

  // Landing tracking state
  private simTime = 0;
  private wasAirborne = false;
  private airborneDuration = 0;
  private touchdownRecorded = false;
  private touchdownVsiFpm = 0;
  private touchdownCenterlineM = 0;
  private touchdownFlareDeg = 0;
  private touchdownSpeedKts = 0;
  private touchdownAirfieldId: string | null = null;
  private touchdownSurface: SurfaceType = 'grass';
  private bounceCount = 0;
  private lastGroundTouchTime = -10;
  private currentPreset: SpawnPreset = 'runway09';
  private prevMach = 0;

  // Reusable scratch vectors (zero per-step GC allocation)
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpInvQ = new THREE.Quaternion();
  private readonly tmpRelWindWorld = new THREE.Vector3();
  private readonly tmpVelBody = new THREE.Vector3();
  private readonly tmpForceBody = new THREE.Vector3();
  private readonly tmpForceWorld = new THREE.Vector3();
  private readonly tmpTorqueBody = new THREE.Vector3();
  private readonly tmpPtWorld = new THREE.Vector3();
  private readonly tmpPtVelWorld = new THREE.Vector3();
  private readonly tmpArmWorld = new THREE.Vector3();
  private readonly tmpDq = new THREE.Quaternion();
  private readonly tmpQDot = new THREE.Quaternion();
  private readonly tmpSurfNormal = new THREE.Vector3();

  constructor() {
    this.resetToPreset('runway09', 42071);
  }

  public getHeadingDeg(): number {
    this.tmpFwd.set(0, 0, -1).applyQuaternion(this.quaternion);
    return ((Math.atan2(this.tmpFwd.x, -this.tmpFwd.z) * RAD2DEG) + 360) % 360;
  }

  public getPitchDeg(): number {
    this.tmpFwd.set(0, 0, -1).applyQuaternion(this.quaternion);
    return Math.asin(clamp(this.tmpFwd.y, -1, 1)) * RAD2DEG;
  }

  public getRollDeg(): number {
    this.tmpRight.set(1, 0, 0).applyQuaternion(this.quaternion);
    this.tmpUp.set(0, 1, 0).applyQuaternion(this.quaternion);
    return Math.atan2(-this.tmpRight.y, this.tmpUp.y) * RAD2DEG;
  }

  public getCurrentPreset(): SpawnPreset {
    return this.currentPreset;
  }

  public dismissScorecard(): void {
    this.scorecard = null;
  }

  public setAircraft(id: AircraftId, seed: number): void {
    this.aircraftId = id;
    this.profile = AIRCRAFT_PROFILES[id];
    this.resetToPreset(this.currentPreset, seed);
  }

  public cycleFlaps(): FlapsStage {
    this.flapsStage = ((this.flapsStage + 1) % 3) as FlapsStage;
    return this.flapsStage;
  }

  public setFlapsStage(stage: FlapsStage): void {
    this.flapsStage = stage;
  }

  public startEngine(): void {
    if (this.crashed) return;
    if (this.engineState === 'off' || this.engineState === 'shutting_down') {
      this.engineState = 'starting';
      this.engineStartSfx = true;
    }
  }

  public shutdownEngine(): void {
    if (this.engineState === 'running' || this.engineState === 'starting') {
      this.engineState = 'shutting_down';
      this.afterburnerActive = false;
      this.engineStopSfx = true;
    }
  }

  public toggleEngine(): EngineState {
    if (this.engineState === 'off' || this.engineState === 'shutting_down') {
      this.startEngine();
    } else {
      this.shutdownEngine();
    }
    return this.engineState;
  }

  public toggleGear(): 0 | 1 {
    if (!this.profile.hasRetractableGear) return 1;
    // Prevent accidental retraction while weight-on-wheels
    if (this.onGround && this.gearTarget === 1) return 1;
    this.gearTarget = this.gearTarget === 1 ? 0 : 1;
    this.gearCycleSfx = true;
    return this.gearTarget;
  }

  public setGearTarget(target: 0 | 1): void {
    if (!this.profile.hasRetractableGear) return;
    this.gearTarget = target;
  }

  public setExternalCloudDensity(density: number): void {
    this.inCloudDensity = clamp(density, 0, 1);
  }

  public toggleAutoHover(): void {
    this.autoHover = !this.autoHover;
  }

  public setCourseSpawn(x: number, y: number, z: number, yawDeg: number): void {
    this.courseSpawnOverride = { x, y, z, yawDeg };
  }

  public get isHelicopter(): boolean {
    return this.profile.flightModel === 'rotorcraft';
  }

  public repairHull(): void {
    this.hullIntegrity = this.profile.maxHullIntegrity;
    this.birdStrikeBanner = null;
    this.birdStrikeTimer = 0;
  }

  public applyBirdStrike(damagePct: number, _hitX: number, _hitY: number, _hitZ: number): BirdStrikeEvent {
    const applied = Math.round(clamp(damagePct, 10, 60));
    this.hullIntegrity = Math.max(0, this.hullIntegrity - applied);
    this.birdStrikeSfx = true;
    this.birdStrikeTimer = 3.2;
    this.birdStrikeBanner = `BIRD STRIKE — HULL ${Math.round(this.hullIntegrity)}%`;

    // Sharp fuselage shudder impulse
    this.angularVelocity.x += (Math.random() - 0.5) * 0.55;
    this.angularVelocity.z += (Math.random() - 0.5) * 0.85;
    this.velocity.y -= 1.2;

    const ev: BirdStrikeEvent = {
      worldX: this.position.x,
      worldY: this.position.y,
      worldZ: this.position.z,
      damagePct: applied,
      hullAfter: this.hullIntegrity,
    };

    if (this.hullIntegrity <= 0 && !this.crashed) {
      this.triggerCrash(
        'Terrain Impact',
        'Catastrophic Bird Strike',
        null,
        Math.abs(this.velocity.y) * MS_TO_FPM,
        0
      );
    }

    return ev;
  }

  public resetToPreset(preset: SpawnPreset, seed: number): void {
    this.currentPreset = preset;
    this.profile = AIRCRAFT_PROFILES[this.aircraftId];
    const p = this.profile;

    this.angularVelocity.set(0, 0, 0);
    this.velocity.set(0, 0, 0);
    this.gearCompression = [0, 0, 0];
    this.isStalling = false;
    this.terrainWarning = false;
    this.gearWarning = false;
    this.crashed = false;
    this.crashTime = 0;
    this.crashReason = null;
    this.scorecard = null;
    this.pendingCrashEvent = null;
    this.sonicBoomEvent = false;
    this.afterburnerActive = false;
    this.wasAirborne = false;
    this.airborneDuration = 0;
    this.touchdownRecorded = false;
    this.bounceCount = 0;
    this.touchdownVsiFpm = 0;
    this.touchdownCenterlineM = 0;
    this.touchdownFlareDeg = 0;
    this.touchdownSpeedKts = 0;
    this.touchdownAirfieldId = null;
    this.lastTouchdownChirp = 0;
    this.lastImpactThud = 0;
    this.aoaDeg = 0;
    this.mach = 0;
    this.prevMach = 0;
    this.gLoad = 1.0;
    this.brakes = 0;
    this.hullIntegrity = p.maxHullIntegrity;
    this.onWater = false;
    this.autoHover = p.flightModel === 'rotorcraft';
    this.birdStrikeBanner = null;
    this.birdStrikeTimer = 0;
    this.inCloudDensity = 0;
    this.cloudTurbulence = 0;
    this.flightPathXDeg = 0;
    this.flightPathYDeg = 0;

    const home = getAirfieldById('KAEW');
    const lake = getAirfieldById('KALP');
    const ridge = getAirfieldById('KHLG');

    if (preset === 'runway09') {
      // Cold & dark start on Runway 09 threshold facing East (090°)
      const startX = home.cx - home.length * 0.5 + 52;
      const startZ = home.cz;
      const surf = sampleGroundSurface(startX, startZ, seed);
      this.position = { x: startX, y: surf.height + p.gearRestHeight - 0.14, z: startZ };
      this.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
      this.engineState = 'off';
      this.engineSpool = 0;
      this.throttle = 0.0;
      this.rpm = 0;
      this.flapsStage = 0;
      this.flapsAngleDeg = 0;
      this.gearTarget = 1;
      this.gearDeploy = 1;
      this.onGround = true;
      this.surfaceType = 'asphalt';
      this.airspeedMs = 0;
      this.altitudeAglM = 0;
    } else if (preset === 'finalApproach') {
      const threshX = home.cx - home.length * 0.5;
      const distOut = 2000;
      const approachX = threshX - distOut;
      const glideHeight = distOut * Math.tan(3.0 * DEG2RAD) + 11.5;
      const approachY = home.elevation + glideHeight;
      const speedMs = p.approachSpeedKts / MS_TO_KTS;

      this.position = { x: approachX, y: approachY, z: home.cz };
      this.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
      this.velocity.set(speedMs, -speedMs * Math.tan(3.0 * DEG2RAD), 0);
      this.engineState = 'running';
      this.engineSpool = 1;
      this.throttle = this.aircraftId === 'bush' ? 0.42 : 0.36;
      this.rpm = p.idleRpm + (p.maxRpm - p.idleRpm) * 0.45;
      this.flapsStage = 1;
      this.flapsAngleDeg = 15;
      this.gearTarget = 1;
      this.gearDeploy = 1;
      this.onGround = false;
      this.wasAirborne = true;
      this.airborneDuration = 5.0;
      this.airspeedMs = speedMs;
      this.mach = speedMs / SPEED_OF_SOUND_MS;
      this.prevMach = this.mach;
      this.altitudeAglM = approachY - sampleGroundSurface(approachX, home.cz, seed).height;
    } else if (preset === 'freeFlight') {
      const startX = -1350;
      const startZ = 340;
      const startY = p.freeFlightAltM;
      const speedMs = p.freeFlightSpeedKts / MS_TO_KTS;
      this.position = { x: startX, y: startY, z: startZ };
      const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -72 * DEG2RAD);
      this.quaternion.copy(yaw);
      this.velocity.set(0, 0, -speedMs).applyQuaternion(this.quaternion);
      this.engineState = 'running';
      this.engineSpool = 1;
      this.throttle = this.aircraftId === 'bush' ? 0.72 : 0.78;
      this.rpm = p.idleRpm + (p.maxRpm - p.idleRpm) * this.throttle;
      this.flapsStage = 0;
      this.flapsAngleDeg = 0;
      this.gearTarget = p.hasRetractableGear ? 0 : 1;
      this.gearDeploy = this.gearTarget;
      this.onGround = false;
      this.wasAirborne = true;
      this.airborneDuration = 5.0;
      this.airspeedMs = speedMs;
      this.mach = speedMs / SPEED_OF_SOUND_MS;
      this.prevMach = this.mach;
      this.altitudeAglM = startY - sampleGroundSurface(startX, startZ, seed).height;
    } else if (preset === 'alpineLake') {
      const { fx, fz } = getAirfieldDirection(lake);
      const startX = lake.cx - fx * (lake.length * 0.5 - 45);
      const startZ = lake.cz - fz * (lake.length * 0.5 - 45);
      const surf = sampleGroundSurface(startX, startZ, seed);
      this.position = { x: startX, y: surf.height + p.gearRestHeight - 0.14, z: startZ };
      this.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -lake.headingDeg * DEG2RAD);
      this.engineState = 'off';
      this.engineSpool = 0;
      this.throttle = 0.0;
      this.rpm = 0;
      this.flapsStage = 1;
      this.flapsAngleDeg = 15;
      this.gearTarget = 1;
      this.gearDeploy = 1;
      this.onGround = true;
      this.surfaceType = 'gravel';
      this.airspeedMs = 0;
      this.altitudeAglM = 0;
    } else if (preset === 'emeraldWater') {
      const wr = WATER_RUNWAYS[0];
      const rad = wr.headingDeg * DEG2RAD;
      const startX = wr.cx - Math.sin(rad) * (wr.length * 0.36);
      const startZ = wr.cz + Math.cos(rad) * (wr.length * 0.36);
      this.position = { x: startX, y: WATER_LEVEL + p.gearRestHeight - 0.35, z: startZ };
      this.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -rad);
      this.engineState = 'running';
      this.engineSpool = 1;
      this.throttle = p.flightModel === 'rotorcraft' ? 0.50 : 0.08;
      this.rpm = p.idleRpm + (p.maxRpm - p.idleRpm) * 0.25;
      this.flapsStage = 1;
      this.flapsAngleDeg = 15;
      this.gearTarget = 0;
      this.gearDeploy = 0;
      this.onGround = p.canFloatOnWater;
      this.onWater = p.canFloatOnWater;
      this.surfaceType = 'water';
      this.airspeedMs = 0;
      this.altitudeAglM = p.canFloatOnWater ? 0 : 12;
      if (!p.canFloatOnWater) {
        this.position.y = WATER_LEVEL + (p.flightModel === 'rotorcraft' ? 18 : 110);
        this.onGround = false;
        this.onWater = false;
        if (p.flightModel !== 'rotorcraft') {
          const spdMs = p.approachSpeedKts / MS_TO_KTS;
          this.velocity.set(0, 0, -spdMs).applyQuaternion(this.quaternion);
          this.throttle = 0.65;
          this.airspeedMs = spdMs;
        }
      }
    } else if (preset === 'courseStart') {
      const ov = this.courseSpawnOverride ?? { x: -450, y: 185, z: 0, yawDeg: 90 };
      const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -ov.yawDeg * DEG2RAD);
      this.position = { x: ov.x, y: ov.y, z: ov.z };
      this.quaternion.copy(yaw);
      const speedMs = p.flightModel === 'rotorcraft' ? 28 : (p.freeFlightSpeedKts / MS_TO_KTS) * 0.72;
      this.velocity.set(0, 0, -speedMs).applyQuaternion(this.quaternion);
      this.engineState = 'running';
      this.engineSpool = 1;
      this.throttle = p.flightModel === 'rotorcraft' ? 0.56 : 0.68;
      this.rpm = p.idleRpm + (p.maxRpm - p.idleRpm) * this.throttle;
      this.flapsStage = 0;
      this.flapsAngleDeg = 0;
      this.gearTarget = p.hasRetractableGear ? 0 : 1;
      this.gearDeploy = this.gearTarget;
      this.onGround = false;
      this.onWater = false;
      this.wasAirborne = true;
      this.airborneDuration = 2.0;
      this.airspeedMs = speedMs;
      this.mach = speedMs / SPEED_OF_SOUND_MS;
      this.prevMach = this.mach;
      this.altitudeAglM = Math.max(0, ov.y - sampleGroundSurface(ov.x, ov.z, seed).height);
    } else {
      const { fx, fz } = getAirfieldDirection(ridge);
      const startX = ridge.cx - fx * (ridge.length * 0.5 - 48);
      const startZ = ridge.cz - fz * (ridge.length * 0.5 - 48);
      const surf = sampleGroundSurface(startX, startZ, seed);
      this.position = { x: startX, y: surf.height + p.gearRestHeight - 0.14, z: startZ };
      this.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -ridge.headingDeg * DEG2RAD);
      this.engineState = 'off';
      this.engineSpool = 0;
      this.throttle = 0.0;
      this.rpm = 0;
      this.flapsStage = 0;
      this.flapsAngleDeg = 0;
      this.gearTarget = 1;
      this.gearDeploy = 1;
      this.onGround = true;
      this.surfaceType = 'asphalt';
      this.airspeedMs = 0;
      this.altitudeAglM = 0;
    }
  }

  private updateWind(windLevel: WindLevel): void {
    const baseMs = windLevel === 'calm' ? 1.4 : windLevel === 'breeze' ? 4.4 : 8.2;
    const gust =
      windLevel === 'gusty'
        ? Math.sin(this.simTime * 0.7) * 1.9 + Math.cos(this.simTime * 1.9) * 1.1
        : Math.sin(this.simTime * 0.35) * 0.6;
    const speedMs = Math.max(0.4, baseMs + gust);
    const dirRad = (320 + Math.sin(this.simTime * 0.11) * 14) * DEG2RAD;
    this.windX = -Math.sin(dirRad) * speedMs;
    this.windZ = Math.cos(dirRad) * speedMs;
    this.windSpeedKts = speedMs * MS_TO_KTS;
    this.windDirDeg = ((dirRad * RAD2DEG) % 360 + 360) % 360;
  }

  public step(dt: number, input: ControlInput, settings: SimSettings): void {
    this.simTime += dt;
    this.updateWind(settings.windLevel);

    if (this.birdStrikeTimer > 0) {
      this.birdStrikeTimer -= dt;
      if (this.birdStrikeTimer <= 0) this.birdStrikeBanner = null;
    }

    if (this.crashed) {
      this.crashTime += dt;
      this.throttle = 0;
      this.engineState = 'off';
      this.engineSpool = 0;
      this.afterburnerActive = false;
      this.rpm += (0 - this.rpm) * Math.min(1, dt * 4);
      this.velocity.multiplyScalar(Math.max(0, 1 - dt * 5));
      this.angularVelocity.multiplyScalar(Math.max(0, 1 - dt * 6));
      this.isStalling = false;
      this.terrainWarning = false;
      this.gearWarning = false;
      this.flapMoving = false;
      this.gearMoving = false;
      return;
    }

    const p = this.profile;

    // 1. Engine Startup / Shutdown Spool State Machine
    if (this.engineState === 'starting') {
      const startRate = this.aircraftId === 'alien' ? 1 / 1.7 : this.aircraftId === 'fighter' ? 1 / 2.5 : 1 / 2.0;
      this.engineSpool = Math.min(1, this.engineSpool + dt * startRate);
      if (this.engineSpool >= 1) {
        this.engineState = 'running';
      }
    } else if (this.engineState === 'shutting_down') {
      this.engineSpool = Math.max(0, this.engineSpool - dt * 0.58);
      if (this.engineSpool <= 0) {
        this.engineState = 'off';
      }
    }

    // Smooth throttle, brakes, flaps, and retractable landing gear
    this.throttle = clamp(input.throttle, 0, 1);
    this.brakes = clamp(input.brakes, 0, 1);

    const targetFlap = FLAP_STAGES_DEG[this.flapsStage];
    const flapDiff = targetFlap - this.flapsAngleDeg;
    if (Math.abs(flapDiff) > 0.05) {
      this.flapsAngleDeg += Math.sign(flapDiff) * Math.min(Math.abs(flapDiff), 18.0 * dt);
      this.flapMoving = true;
    } else {
      this.flapsAngleDeg = targetFlap;
      this.flapMoving = false;
    }

    if (p.hasRetractableGear) {
      const gearDiff = this.gearTarget - this.gearDeploy;
      if (Math.abs(gearDiff) > 0.008) {
        this.gearDeploy += Math.sign(gearDiff) * Math.min(Math.abs(gearDiff), 0.65 * dt);
        this.gearMoving = true;
      } else {
        this.gearDeploy = this.gearTarget;
        this.gearMoving = false;
      }
    } else {
      this.gearDeploy = 1;
      this.gearTarget = 1;
      this.gearMoving = false;
    }

    const pitchIn = clamp(input.pitch, -1, 1);
    const rollIn = clamp(input.roll, -1, 1);
    let rudderIn = clamp(input.rudder, -1, 1);
    this.surfaceDeflections.elevator = pitchIn;
    this.surfaceDeflections.aileron = rollIn;
    this.surfaceDeflections.rudder = rudderIn;

    // Spin propeller / plasma rings & RPM/N1/FLUX readout
    const effectiveThrottle = this.engineState === 'running' ? this.throttle : 0;
    const targetRpm =
      this.engineSpool < 0.01
        ? 0
        : p.idleRpm * this.engineSpool +
          effectiveThrottle * (p.maxRpm - p.idleRpm) * this.engineSpool;
    this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 4.5);

    if (this.aircraftId === 'bush' || this.aircraftId === 'seaplane') {
      const propRpm = Math.max(this.rpm, this.airspeedMs * 5.0);
      this.propAngle = (this.propAngle + (propRpm / 60) * Math.PI * 2 * dt) % (Math.PI * 2);
    } else if (this.aircraftId === 'alien') {
      const spinRate = 1.8 * this.engineSpool + effectiveThrottle * 9.5 + Math.min(6, this.airspeedMs * 0.02);
      this.plasmaAngle = (this.plasmaAngle + spinRate * dt) % (Math.PI * 2);
    }

    if (p.flightModel === 'rotorcraft') {
      this.stepHelicopter(dt, input, settings);
      return;
    }

    // 2. Body-frame relative airspeed vector (includes live wind vector)
    this.tmpInvQ.copy(this.quaternion).invert();
    this.tmpRelWindWorld.set(
      this.velocity.x - this.windX,
      this.velocity.y,
      this.velocity.z - this.windZ
    );
    this.tmpVelBody.copy(this.tmpRelWindWorld).applyQuaternion(this.tmpInvQ);

    const forwardSpeed = Math.max(0, -this.tmpVelBody.z);
    const airspeed = this.tmpVelBody.length();
    this.airspeedMs = airspeed;
    this.prevMach = this.mach;
    this.mach = airspeed / SPEED_OF_SOUND_MS;

    // Flight Path Marker vector relative to nose (for Fighter HUD)
    if (forwardSpeed > 8.0) {
      this.flightPathXDeg = clamp(Math.atan2(this.tmpVelBody.x, forwardSpeed) * RAD2DEG, -20, 20);
      this.flightPathYDeg = clamp(Math.atan2(this.tmpVelBody.y, forwardSpeed) * RAD2DEG, -20, 20);
    } else {
      this.flightPathXDeg *= 0.9;
      this.flightPathYDeg *= 0.9;
    }

    // Sonic boom detection crossing Mach 1.0
    if (this.aircraftId !== 'bush' && this.prevMach < 0.99 && this.mach >= 1.0) {
      this.sonicBoomEvent = true;
    }

    const aoaRad = forwardSpeed > 1.0 ? Math.atan2(-this.tmpVelBody.y, forwardSpeed) : 0;
    const sideslipRad = forwardSpeed > 1.0 ? Math.atan2(this.tmpVelBody.x, forwardSpeed) : 0;
    this.aoaDeg = aoaRad * RAD2DEG;

    const altM = Math.max(0, this.position.y);
    const rho = 1.225 * Math.pow(Math.max(0.18, 1 - 2.25577e-5 * altM), 4.25588);
    const qBar = 0.5 * rho * airspeed * airspeed;

    // Ground proximity check (for ground effect & warnings)
    const centerGround = sampleGroundSurface(this.position.x, this.position.z, settings.seed);
    this.altitudeAglM = Math.max(0, this.position.y - p.gearRestHeight - centerGround.height);
    const groundEffect =
      this.altitudeAglM < p.wingspan
        ? 1 + 0.24 * Math.pow(1 - this.altitudeAglM / p.wingspan, 1.8)
        : 1.0;

    // Flaps + retractable gear drag
    const flapFrac = this.flapsAngleDeg / 30.0;
    const clFlap = flapFrac * 0.58;
    const cdFlap = flapFrac * 0.068;
    const cdGear = p.hasRetractableGear ? this.gearDeploy * p.gearDragCd : 0;

    // Lift curve with realistic stall drop
    const critAoaRad = (p.critAoaDeg + flapFrac * 1.6) * DEG2RAD;
    const cl0 = this.aircraftId === 'bush' ? 0.30 : this.aircraftId === 'fighter' ? 0.14 : 0.24;
    const liftSlope = this.aircraftId === 'fighter' ? 3.8 : this.aircraftId === 'alien' ? 4.4 : 5.1;
    const clLinear = (cl0 + clFlap + liftSlope * aoaRad) * groundEffect;
    let cl = clLinear;
    let stallFactor = 0;

    if (!this.onGround && aoaRad > critAoaRad && airspeed > 10 && p.antiGravAssist < 0.5) {
      stallFactor = clamp((aoaRad - critAoaRad) / (9.0 * DEG2RAD), 0, 1);
      cl = clLinear * (1 - stallFactor * 0.62) + Math.sin(aoaRad * 2) * 0.28 * stallFactor;
    } else if (aoaRad < -14 * DEG2RAD) {
      cl = clamp(clLinear, -1.25, 2.0);
    }

    const stallSpeedMs = Math.max(8, p.stallSpeedMs - flapFrac * 4.5);
    const airborneSlowStall =
      !this.onGround &&
      p.antiGravAssist < 0.5 &&
      this.altitudeAglM > 4.0 &&
      airspeed < stallSpeedMs * 1.04 &&
      aoaRad > 9.5 * DEG2RAD;
    this.isStalling =
      !this.onGround && p.antiGravAssist < 0.5 && this.altitudeAglM > 3.5 && (stallFactor > 0.14 || airborneSlowStall);

    const aspectRatio = (p.wingspan * p.wingspan) / p.wingArea;
    const cd0 = p.cd0 + cdFlap + cdGear + stallFactor * stallFactor * 0.22;
    const cdInduced = (cl * cl) / (Math.PI * aspectRatio * p.oswaldE * groundEffect);
    const cd = cd0 + cdInduced;

    const liftMag = qBar * p.wingArea * cl;
    const dragMag = qBar * p.wingArea * cd;

    // 3. Thrust curve (engine-gated + afterburner/overdrive + hull damage degradation)
    let thrustMag = 0;
    this.afterburnerActive = false;
    if (this.engineState === 'running') {
      const hullFactor = this.hullIntegrity < 60 ? 0.62 + 0.38 * (this.hullIntegrity / 60) : 1.0;
      const densityFactor = Math.max(0.45, Math.pow(rho / 1.225, this.aircraftId === 'alien' ? 0.15 : 0.65));

      if (p.afterburnerThrustN > 0 && this.throttle > 0.80) {
        this.afterburnerActive = true;
        const abFrac = (this.throttle - 0.80) / 0.20;
        const rawThrust = p.maxThrustN + (p.afterburnerThrustN - p.maxThrustN) * abFrac;
        const speedTaper = clamp(1.0 - airspeed / (p.maxSpeedMs * 1.25), 0.35, 1.0);
        thrustMag = rawThrust * speedTaper * densityFactor * hullFactor;
      } else {
        const dryNorm = p.afterburnerThrustN > 0 ? this.throttle / 0.80 : this.throttle;
        const speedTaper =
          this.aircraftId === 'bush'
            ? clamp(1.0 - airspeed / 92.0, 0.28, 1.0)
            : clamp(1.0 - airspeed / (p.maxSpeedMs * 1.3), 0.42, 1.0);
        thrustMag = dryNorm * p.maxThrustN * speedTaper * densityFactor * hullFactor;
      }
    }

    // Correct wind-to-body projection (-Z forward, +Y up)
    this.tmpForceBody.set(
      -qBar * p.wingArea * 0.42 * sideslipRad,
      liftMag * Math.cos(aoaRad) + dragMag * Math.sin(aoaRad),
      -thrustMag + dragMag * Math.cos(aoaRad) - liftMag * Math.sin(aoaRad)
    );

    if (!Number.isFinite(this.tmpForceBody.y)) this.tmpForceBody.set(0, 0, 0);

    // Track live G-load (vertical load factor)
    const instG = this.onGround ? 1.0 : clamp(this.tmpForceBody.y / (p.mass * G), -3.5, 9.5);
    this.gLoad += (instG - this.gLoad) * Math.min(1, dt * 8.0);

    // Convert aerodynamic forces to world frame & add gravity
    this.tmpForceWorld.copy(this.tmpForceBody).applyQuaternion(this.quaternion);
    this.tmpForceWorld.y -= p.mass * G;

    // Anti-gravity low-speed hover lift assist for X-09 Aetherion
    if (p.antiGravAssist > 0 && this.engineSpool > 0.35 && !this.onGround) {
      const hoverBlend = clamp(1 - airspeed / 72, 0, 1);
      const liftAssist = p.mass * G * p.antiGravAssist * hoverBlend * (0.72 + 0.32 * effectiveThrottle) * this.engineSpool;
      this.tmpForceWorld.y += liftAssist;
    }

    // 4. In-Cloud Turbulence Buffeting
    if (!this.onGround && this.inCloudDensity > 0.04) {
      const turb = this.inCloudDensity * clamp(airspeed / 32, 0.35, 2.0);
      this.cloudTurbulence = turb;
      const t = this.simTime;
      this.tmpForceWorld.y += (Math.sin(t * 7.3) + 0.6 * Math.cos(t * 14.1)) * 3.4 * p.mass * turb;
      this.tmpForceWorld.x += (Math.cos(t * 6.1) + 0.5 * Math.sin(t * 11.7)) * 1.8 * p.mass * turb;
      this.tmpForceWorld.z += (Math.sin(t * 5.7) + 0.4 * Math.cos(t * 13.3)) * 1.4 * p.mass * turb;
    } else {
      this.cloudTurbulence *= Math.max(0, 1 - dt * 5);
    }

    // 5. Rotational Torques & Stability
    const qControl = clamp(qBar / p.refQBar, 0.14, 1.45);
    const propWash = (this.engineState === 'running' ? this.throttle * 0.28 : 0.0) + p.antiGravAssist * 0.45;
    const tailAuthority = Math.max(qControl, propWash);

    if (settings.autoRudder && !this.onGround && Math.abs(rudderIn) < 0.05) {
      rudderIn = clamp(rollIn * 0.35 + sideslipRad * 1.6, -0.65, 0.65);
      this.surfaceDeflections.rudder = rudderIn;
    }

    const turbPitch = this.cloudTurbulence * Math.sin(this.simTime * 11.3) * 0.55;
    const turbRoll = this.cloudTurbulence * (Math.cos(this.simTime * 9.7) + 0.4 * Math.sin(this.simTime * 17.5)) * 0.72;

    const pitchTorque =
      pitchIn * p.pitchAuth * tailAuthority -
      aoaRad * (this.aircraftId === 'bush' ? 2.1 : 1.45) * Math.max(qControl, 0.35) -
      this.angularVelocity.x * (2.6 + 1.8 * qControl) -
      (this.isStalling ? 1.15 : 0) +
      turbPitch;

    const rollBuffet = this.isStalling
      ? Math.sin(this.simTime * 19.0) * 0.55 + Math.cos(this.simTime * 29.0) * 0.35
      : 0;
    const rollTorque =
      -rollIn * p.rollAuth * tailAuthority +
      sideslipRad * 0.65 * qControl -
      this.angularVelocity.z * (3.1 + 1.9 * qControl) +
      rollBuffet +
      turbRoll;

    const adverseYaw = -rollIn * (settings.autoRudder ? 0.04 : 0.20) * qControl;
    const yawTorque =
      -rudderIn * p.yawAuth * tailAuthority -
      sideslipRad * 1.75 * qControl +
      adverseYaw -
      this.angularVelocity.y * (2.1 + 1.4 * qControl);

    this.tmpTorqueBody.set(pitchTorque, yawTorque, rollTorque);

    // 6. Mass-Scaled Tricycle Landing Gear Spring-Damper Contact
    const massRatio = p.mass / 1050;
    const kSpring = 26500 * massRatio;
    const cDamper = 5800 * massRatio;
    let wheelsTouching = 0;
    let waterTouching = 0;
    let maxTouchImpactMs = 0;
    let activeSurface: SurfaceType = 'grass';
    let activeAirfieldId: string | null = null;

    for (let i = 0; i < p.gearPoints.length; i++) {
      const gp = p.gearPoints[i];
      const gearOffset = p.hasRetractableGear ? (1 - this.gearDeploy) * 0.95 : 0;
      this.tmpArmWorld.set(gp.x, gp.y + gearOffset, gp.z).applyQuaternion(this.quaternion);
      const wx = this.position.x + this.tmpArmWorld.x;
      const wy = this.position.y + this.tmpArmWorld.y;
      const wz = this.position.z + this.tmpArmWorld.z;

      const surf = sampleGroundSurface(wx, wz, settings.seed);
      const pen = surf.height - wy;

      if (pen > 0) {
        if (surf.surfaceType === 'water') {
          if (!p.canFloatOnWater) {
            this.triggerCrash('Water Splashdown', 'Water Splashdown', null, Math.abs(this.velocity.y) * MS_TO_FPM, 0);
            return;
          }
          const impactDown = Math.max(0, -this.velocity.y);
          const upY = 1 - Math.abs(this.getRollDeg()) / 90;
          if (impactDown > 11.5 || upY < 0.35) {
            this.triggerCrash('Water Splashdown', 'Hard Water Impact', null, impactDown * MS_TO_FPM, 0);
            return;
          }
          waterTouching++;
          wheelsTouching++;
          activeSurface = 'water';
          const wr = getWaterRunwayAt(wx, wz);
          if (wr) activeAirfieldId = wr.id;
          const comp = clamp(pen, 0, 0.95);
          this.gearCompression[i] = comp * 0.4;
          const buoyF = Math.max(0, kSpring * 0.62 * comp - cDamper * 1.15 * this.velocity.y);
          this.tmpForceWorld.y += buoyF;
          if (impactDown > maxTouchImpactMs) maxTouchImpactMs = impactDown;

          const hSpd = Math.hypot(this.velocity.x, this.velocity.z);
          if (hSpd > 0.05) {
            this.tmpFwd.set(0, 0, -1).applyQuaternion(this.quaternion);
            this.tmpFwd.y = 0;
            if (this.tmpFwd.lengthSq() > 0.001) this.tmpFwd.normalize();
            this.tmpRight.set(-this.tmpFwd.z, 0, this.tmpFwd.x);
            const vFwd = this.velocity.x * this.tmpFwd.x + this.velocity.z * this.tmpFwd.z;
            const vLat = this.velocity.x * this.tmpRight.x + this.velocity.z * this.tmpRight.z;
            const hydroDrag = 18 * massRatio * (1 + this.brakes * 9.0);
            this.tmpForceWorld.x -= this.tmpFwd.x * vFwd * hydroDrag;
            this.tmpForceWorld.z -= this.tmpFwd.z * vFwd * hydroDrag;
            this.tmpForceWorld.x -= this.tmpRight.x * vLat * 950 * massRatio;
            this.tmpForceWorld.z -= this.tmpRight.z * vLat * 950 * massRatio;
          }
          if (pen > 0.72 && this.velocity.y < 0) {
            this.position.y += pen - 0.55;
            this.velocity.y *= 0.25;
          }
          continue;
        }

        // Belly contact with retracted landing gear triggers Gear Collapse!
        if (p.hasRetractableGear && this.gearDeploy < 0.65 && airspeed > 18) {
          this.triggerCrash('Gear Collapse', 'Belly Landing — Gear Up', surf.airfieldId, Math.abs(this.velocity.y) * MS_TO_FPM, this.getCenterlineOffset());
          return;
        }

        wheelsTouching++;
        activeSurface = surf.surfaceType;
        if (surf.airfieldId) activeAirfieldId = surf.airfieldId;

        const comp = clamp(pen, 0, 0.58);
        this.gearCompression[i] = comp;

        this.tmpPtWorld.copy(this.angularVelocity).applyQuaternion(this.quaternion);
        this.tmpPtVelWorld.crossVectors(this.tmpPtWorld, this.tmpArmWorld).add(this.velocity);

        this.tmpSurfNormal.set(surf.nx, surf.ny, surf.nz);
        const vn = this.tmpPtVelWorld.dot(this.tmpSurfNormal);
        if (-vn > maxTouchImpactMs) maxTouchImpactMs = -vn;

        const normalForce = Math.max(0, kSpring * comp - cDamper * vn);
        this.tmpForceWorld.addScaledVector(this.tmpSurfNormal, normalForce);

        const rCrossN = this.tmpPtWorld.crossVectors(this.tmpArmWorld, this.tmpSurfNormal).multiplyScalar(normalForce);
        rCrossN.applyQuaternion(this.tmpInvQ);
        const invScale = 1 / massRatio;
        this.tmpTorqueBody.x += rCrossN.x * 0.00022 * invScale;
        this.tmpTorqueBody.y += rCrossN.y * 0.00018 * invScale;
        this.tmpTorqueBody.z += rCrossN.z * 0.00022 * invScale;

        const horizSpeed = Math.hypot(this.tmpPtVelWorld.x, this.tmpPtVelWorld.z);
        if (horizSpeed > 0.05) {
          const isPaved = surf.surfaceType === 'asphalt' || surf.surfaceType === 'gravel';
          const muRoll = isPaved ? 0.022 : 0.088;
          const muBrake = this.brakes * (isPaved ? 0.58 : 0.44);
          const dragMu = muRoll + muBrake;

          this.tmpFwd.set(0, 0, -1).applyQuaternion(this.quaternion);
          this.tmpFwd.y = 0;
          if (this.tmpFwd.lengthSq() > 0.001) this.tmpFwd.normalize();
          this.tmpRight.set(-this.tmpFwd.z, 0, this.tmpFwd.x);

          const vFwd = this.tmpPtVelWorld.dot(this.tmpFwd);
          const vLat = this.tmpPtVelWorld.dot(this.tmpRight);

          const fRoll = -Math.sign(vFwd) * Math.min(Math.abs(vFwd) * 900 * massRatio, normalForce * dragMu);
          const fLat = -Math.sign(vLat) * Math.min(Math.abs(vLat) * 1800 * massRatio, normalForce * (isPaved ? 0.65 : 0.45));

          this.tmpForceWorld.addScaledVector(this.tmpFwd, fRoll);
          this.tmpForceWorld.addScaledVector(this.tmpRight, fLat);

          if (!isPaved && horizSpeed > 4.0) {
            const bump = Math.sin(wx * 1.15) * Math.cos(wz * 1.15) * 0.08 * Math.min(1, horizSpeed / 18);
            this.tmpTorqueBody.x += bump;
            this.tmpTorqueBody.z += bump * 0.7;
          }
        }

        if (pen > 0.48 && this.velocity.y < 0) {
          this.position.y += pen - 0.36;
          if (this.velocity.y < -0.5) this.velocity.y *= -0.1;
        }
      } else {
        this.gearCompression[i] *= Math.max(0, 1 - dt * 14);
      }
    }

    const prevOnGround = this.onGround;
    this.onGround = wheelsTouching > 0;
    this.onWater = waterTouching > 0;
    this.surfaceType = activeSurface;

    if (this.onGround) {
      const groundSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      this.wheelSpin += (groundSpeed / 0.36) * dt;
      if (groundSpeed > 0.6) {
        const steerTorque = -input.rudder * clamp(groundSpeed / 6.0, 0.2, 1.0) * 1.75;
        this.tmpTorqueBody.y += steerTorque;
      }
      this.tmpTorqueBody.x -= this.angularVelocity.x * 1.4;
      this.tmpTorqueBody.z -= this.angularVelocity.z * 2.2;
    }

    // Airframe / wingtip / inverted terrain strike checks
    const rollAbs = Math.abs(this.getRollDeg());
    for (const sp of p.strikePoints) {
      this.tmpArmWorld.copy(sp).applyQuaternion(this.quaternion);
      const wx = this.position.x + this.tmpArmWorld.x;
      const wy = this.position.y + this.tmpArmWorld.y;
      const wz = this.position.z + this.tmpArmWorld.z;
      const surf = sampleGroundSurface(wx, wz, settings.seed);
      if (wy < surf.height + 0.05) {
        if (surf.surfaceType === 'water') {
          if (p.canFloatOnWater && rollAbs < 40 && Math.abs(this.velocity.y) < 10) {
            this.onWater = true;
            continue;
          }
          this.triggerCrash('Water Splashdown', 'Water Splashdown', null, Math.abs(this.velocity.y) * MS_TO_FPM, 0);
          return;
        }
        if (rollAbs > 42 || Math.abs(this.velocity.y) > 4.5 || airspeed > 16) {
          this.triggerCrash('Terrain Impact', 'Terrain Impact', surf.airfieldId, Math.abs(this.velocity.y) * MS_TO_FPM, 0);
          return;
        }
      }
    }

    if (this.position.y < WATER_LEVEL + 0.45 && !p.canFloatOnWater) {
      this.triggerCrash('Water Splashdown', 'Water Splashdown', null, Math.abs(this.velocity.y) * MS_TO_FPM, 0);
      return;
    }

    // 7. Integrate Linear Velocity & Float64 Position
    this.velocity.x += (this.tmpForceWorld.x / p.mass) * dt;
    this.velocity.y += (this.tmpForceWorld.y / p.mass) * dt;
    this.velocity.z += (this.tmpForceWorld.z / p.mass) * dt;

    const spd = this.velocity.length();
    if (spd > p.maxSpeedMs) this.velocity.multiplyScalar(p.maxSpeedMs / spd);

    this.position.x += this.velocity.x * dt;
    this.position.y += this.velocity.y * dt;
    this.position.z += this.velocity.z * dt;
    this.vsiMs = this.velocity.y;

    // 8. Integrate Quaternion Orientation (gimbal-lock free)
    this.angularVelocity.x = clamp(this.angularVelocity.x + this.tmpTorqueBody.x * dt, -3.8, 3.8);
    this.angularVelocity.y = clamp(this.angularVelocity.y + this.tmpTorqueBody.y * dt, -2.8, 2.8);
    this.angularVelocity.z = clamp(this.angularVelocity.z + this.tmpTorqueBody.z * dt, -4.4, 4.4);

    const wx = this.angularVelocity.x;
    const wy = this.angularVelocity.y;
    const wz = this.angularVelocity.z;
    this.tmpDq.set(0.5 * dt * wx, 0.5 * dt * wy, 0.5 * dt * wz, 0);
    this.tmpQDot.multiplyQuaternions(this.quaternion, this.tmpDq);
    this.quaternion.x += this.tmpQDot.x;
    this.quaternion.y += this.tmpQDot.y;
    this.quaternion.z += this.tmpQDot.z;
    this.quaternion.w += this.tmpQDot.w;
    this.quaternion.normalize();

    // 9. Flight Warnings (Terrain Pull-Up & Deploy Gear)
    this.terrainWarning =
      !this.onGround &&
      this.altitudeAglM > 8 &&
      this.altitudeAglM < 110 &&
      this.velocity.y < -6.5 &&
      !this.isNearApproachThreshold();

    this.gearWarning =
      p.hasRetractableGear &&
      !this.onGround &&
      this.gearDeploy < 0.85 &&
      this.altitudeAglM < 185 &&
      this.velocity.y < -1.5 &&
      this.airspeedMs < p.approachSpeedKts / MS_TO_KTS + 35;

    // 10. Touchdown & Landing Scorecard Analyzer
    if (!this.onGround && this.altitudeAglM > 3.0) {
      this.airborneDuration += dt;
      if (this.airborneDuration > 1.2) {
        this.wasAirborne = true;
      }
    }

    if (this.onGround && !prevOnGround && this.wasAirborne) {
      const impactFpm = Math.max(Math.abs(this.velocity.y), maxTouchImpactMs) * MS_TO_FPM;
      const maxSafeFpm = this.aircraftId === 'fighter' ? 880 : this.aircraftId === 'alien' ? 950 : 700;

      if (impactFpm > maxSafeFpm) {
        this.triggerCrash('Gear Collapse', 'Gear Collapse', activeAirfieldId, impactFpm, this.getCenterlineOffset());
        return;
      }

      if (this.simTime - this.lastGroundTouchTime > 0.35) {
        this.lastTouchdownChirp = clamp(impactFpm / 350, 0.25, 1.0);
        if (!this.touchdownRecorded) {
          this.touchdownRecorded = true;
          this.touchdownVsiFpm = impactFpm;
          this.touchdownFlareDeg = this.getPitchDeg();
          this.touchdownSpeedKts = airspeed * MS_TO_KTS;
          this.touchdownAirfieldId = activeAirfieldId;
          this.touchdownSurface = activeSurface;
          this.touchdownCenterlineM = this.getCenterlineOffset();
          this.scorecard = null;
        } else {
          this.bounceCount++;
        }
        this.lastGroundTouchTime = this.simTime;
      }
    }

    if (this.onGround && this.touchdownRecorded && !this.scorecard) {
      const gsKts = Math.hypot(this.velocity.x, this.velocity.z) * MS_TO_KTS;
      if (gsKts < 15.0) {
        const grade = FlightPhysics.gradeLanding(
          this.touchdownVsiFpm,
          this.touchdownCenterlineM,
          this.touchdownSurface,
          this.bounceCount,
          this.touchdownAirfieldId !== null
        );
        const af = this.touchdownAirfieldId ? getAirfieldById(this.touchdownAirfieldId) : null;
        this.scorecard = {
          grade,
          isCrash: false,
          airfieldId: af ? af.id : null,
          airfieldName: af ? af.name : 'Backcountry Meadow',
          verticalSpeedFpm: Math.round(this.touchdownVsiFpm),
          centerlineOffsetM: Number(Math.abs(this.touchdownCenterlineM).toFixed(1)),
          flarePitchDeg: Number(this.touchdownFlareDeg.toFixed(1)),
          bounces: this.bounceCount,
          touchdownSpeedKts: Math.round(this.touchdownSpeedKts),
          timestamp: Date.now(),
        };
        this.touchdownRecorded = false;
        this.wasAirborne = false;
        this.airborneDuration = 0;
        this.bounceCount = 0;
      }
    }
  }

  private stepHelicopter(dt: number, input: ControlInput, settings: SimSettings): void {
    const p = this.profile;
    const pitchIn = clamp(input.pitch, -1, 1);
    const rollIn = clamp(input.roll, -1, 1);
    const rudderIn = clamp(input.rudder, -1, 1);

    this.isStalling = false;
    this.gearWarning = false;
    this.afterburnerActive = false;

    const spool = this.engineState === 'running' ? this.engineSpool : this.engineSpool * 0.65;
    // Collective maps 0.0 -> gentle autorotation/descent, 0.50 -> 1g neutral hover, 1.0 -> brisk climb
    const collectiveAccelY = spool > 0.25 ? (this.throttle - 0.5) * 2.0 * 8.4 * spool : -G * 0.45;
    const hoverSupport = spool > 0.25 ? G * clamp(spool * 1.15, 0, 1) : 0;

    // Extract yaw, pitch, roll cleanly from quaternion
    const eul = new THREE.Euler().setFromQuaternion(this.quaternion, 'YXZ');
    const maxPitchRad = 26 * DEG2RAD;
    const maxRollRad = 32 * DEG2RAD;

    // Direct responsive yaw rotation around world Y (full 360° authority in stationary hover!)
    const yawRate = -rudderIn * p.yawAuth * 0.95;
    eul.y += yawRate * dt;

    // Cyclic pitch/roll with spring-leveling stability for intuitive hover
    const targetPitch = this.onGround ? 0 : pitchIn * maxPitchRad;
    const targetRoll = this.onGround ? 0 : -rollIn * maxRollRad;
    eul.x += (targetPitch - eul.x) * Math.min(1, dt * 6.5);
    eul.z += (targetRoll - eul.z) * Math.min(1, dt * 6.5);
    this.quaternion.setFromEuler(eul);

    this.tmpFwd.set(0, 0, -1).applyQuaternion(this.quaternion);
    const fwdFlat = new THREE.Vector3(this.tmpFwd.x, 0, this.tmpFwd.z);
    if (fwdFlat.lengthSq() > 0.0001) fwdFlat.normalize();
    const rightFlat = new THREE.Vector3(-fwdFlat.z, 0, fwdFlat.x);

    const horizAccelMag = 24.0 * spool;
    const fwdAccel = -eul.x * horizAccelMag * 1.65;
    const latAccel = -eul.z * horizAccelMag * 1.35;

    let ax = fwdFlat.x * fwdAccel + rightFlat.x * latAccel;
    let az = fwdFlat.z * fwdAccel + rightFlat.z * latAccel;
    let ay = hoverSupport + collectiveAccelY - G;

    const stickNeutral = Math.abs(pitchIn) < 0.08 && Math.abs(rollIn) < 0.08;
    const dragLin = this.autoHover && stickNeutral ? 2.4 : 0.42;
    ax -= this.velocity.x * dragLin;
    az -= this.velocity.z * dragLin;
    ay -= this.velocity.y * (this.autoHover && Math.abs(this.throttle - 0.5) < 0.07 ? 2.6 : 0.85);

    this.velocity.x += ax * dt;
    this.velocity.y += ay * dt;
    this.velocity.z += az * dt;

    const spd = this.velocity.length();
    if (spd > p.maxSpeedMs) this.velocity.multiplyScalar(p.maxSpeedMs / spd);

    this.position.x += this.velocity.x * dt;
    this.position.y += this.velocity.y * dt;
    this.position.z += this.velocity.z * dt;

    const surf = sampleGroundSurface(this.position.x, this.position.z, settings.seed);
    const minY = surf.height + p.gearRestHeight - 0.14;
    if (this.position.y <= minY) {
      if (surf.surfaceType === 'water') {
        this.triggerCrash('Water Splashdown', 'Water Splashdown', null, Math.abs(this.velocity.y) * MS_TO_FPM, 0);
        return;
      }
      if (this.velocity.y < -12.5) {
        this.triggerCrash('Terrain Impact', 'Hard Rotorcraft Impact', surf.airfieldId, Math.abs(this.velocity.y) * MS_TO_FPM, 0);
        return;
      }
      this.position.y = minY;
      this.velocity.y = Math.max(0, this.velocity.y);
      this.velocity.x *= Math.max(0, 1 - dt * 5.0);
      this.velocity.z *= Math.max(0, 1 - dt * 5.0);
      this.onGround = true;
      this.onWater = false;
      this.surfaceType = surf.surfaceType;
      this.altitudeAglM = 0;
    } else {
      this.onGround = false;
      this.onWater = false;
      this.altitudeAglM = Math.max(0, this.position.y - minY);
    }

    this.airspeedMs = Math.hypot(this.velocity.x - this.windX, this.velocity.y, this.velocity.z - this.windZ);
    this.mach = this.airspeedMs / SPEED_OF_SOUND_MS;
    this.vsiMs = this.velocity.y;
    this.gLoad = clamp(1 + ay / G, -1.5, 3.5);
    this.aoaDeg = 0;
    this.terrainWarning = !this.onGround && this.altitudeAglM < 25 && this.velocity.y < -4;
    this.flightPathXDeg = 0;
    this.flightPathYDeg = 0;
  }

  private getCenterlineOffset(): number {
    const rwy = getRunwaySurfaceAt(this.position.x, this.position.z);
    if (rwy) return Math.abs(rwy.cross);
    return 0;
  }

  private isNearApproachThreshold(): boolean {
    for (const af of AIRFIELDS) {
      const dist = Math.hypot(this.position.x - af.cx, this.position.z - af.cz);
      if (dist < af.length * 0.5 + 1150) return true;
    }
    return false;
  }

  private triggerCrash(
    grade: LandingGrade,
    reason: string,
    airfieldId: string | null,
    verticalSpeedFpm: number,
    centerlineOffsetM: number
  ): void {
    this.crashed = true;
    this.crashTime = 0;
    this.crashReason = reason;
    this.lastImpactThud = 1.0;

    const kind: ExplosionKind = grade === 'Water Splashdown' ? 'water' : this.profile.explosionKind;
    this.pendingCrashEvent = {
      worldX: this.position.x,
      worldY: this.position.y,
      worldZ: this.position.z,
      vx: this.velocity.x,
      vy: this.velocity.y,
      vz: this.velocity.z,
      kind,
    };

    this.velocity.set(0, 0, 0);
    const af = airfieldId ? getAirfieldById(airfieldId) : null;
    this.scorecard = {
      grade,
      isCrash: true,
      airfieldId: af ? af.id : null,
      airfieldName: af ? af.name : grade === 'Water Splashdown' ? 'Alpine Waterway' : 'Open Terrain',
      verticalSpeedFpm: Math.round(verticalSpeedFpm),
      centerlineOffsetM: Number(Math.abs(centerlineOffsetM).toFixed(1)),
      flarePitchDeg: Number(this.getPitchDeg().toFixed(1)),
      bounces: this.bounceCount,
      touchdownSpeedKts: Math.round(this.airspeedMs * MS_TO_KTS),
      timestamp: Date.now(),
    };
  }

  public static gradeLanding(
    verticalSpeedFpm: number,
    centerlineOffsetM: number,
    surface: SurfaceType,
    bounces: number,
    onAirfield: boolean
  ): LandingGrade {
    if (surface === 'water') return 'Water Splashdown';
    if (verticalSpeedFpm > 700) return 'Gear Collapse';
    if (!onAirfield || surface === 'grass') return 'Bush Landing!';
    if (bounces >= 2 || verticalSpeedFpm >= 350) return 'Hard Bounce';
    if (verticalSpeedFpm < 80 && Math.abs(centerlineOffsetM) < 5.0) return 'Butter!';
    if (verticalSpeedFpm < 180) return 'Smooth';
    return 'Firm';
  }

  public getNavBeacons(): NavBeacon[] {
    return AIRFIELDS.map((af) => {
      const dx = af.cx - this.position.x;
      const dz = af.cz - this.position.z;
      const distM = Math.hypot(dx, dz);
      const bearingDeg = ((Math.atan2(dx, -dz) * RAD2DEG) + 360) % 360;
      return {
        id: af.id,
        name: af.name,
        shortName: af.shortName,
        bearingDeg,
        distanceKm: distM / 1000,
        elevationFt: Math.round(af.elevation * M_TO_FT),
      };
    });
  }

  public getTelemetry(
    cameraMode: FlightTelemetry['cameraMode'],
    fps: number,
    originShifts: number,
    hangarPhase: HangarPhase,
    runwayMarkers: RunwayScreenMarker[]
  ): FlightTelemetry {
    return {
      aircraftId: this.aircraftId,
      aircraftName: this.profile.name,
      aircraftCallsign: this.profile.callsign,
      skinId: 'standard',
      gameMode: 'free',
      difficulty: 'veteran',
      wave: 0,
      waveEnemiesLeft: 0,
      score: 0,
      points: 0,
      primaryWeaponName: '',
      secondaryWeaponName: '',
      secondaryCooldownPct: 0,
      lockedTargetName: null,
      targetMarkers: [],
      squadMarkers: [],
      combatBanner: null,
      incomingWarning: false,
      isHelicopter: this.isHelicopter,
      autoHover: this.autoHover,
      onWater: this.onWater,
      courseActive: false,
      courseName: '',
      courseRingIndex: 0,
      courseRingTotal: 0,
      courseCombo: 0,
      courseElapsedSec: 0,
      courseNextRingMarker: null,
      engineState: this.engineState,
      engineSpoolPct: Math.round(this.engineSpool * 100),
      mach: Number(this.mach.toFixed(2)),
      gLoad: Number(this.gLoad.toFixed(1)),
      afterburnerActive: this.afterburnerActive,
      hasRetractableGear: this.profile.hasRetractableGear,
      gearDeploy: this.gearDeploy,
      gearTarget: this.gearTarget,
      gearWarning: this.gearWarning,
      hullIntegrity: Math.round(this.hullIntegrity),
      inCloudDensity: this.inCloudDensity,
      cloudTurbulence: this.cloudTurbulence,
      birdStrikeBanner: this.birdStrikeBanner,
      hangarPhase,
      runwayMarkers,
      airspeedKts: Math.round(this.airspeedMs * MS_TO_KTS),
      groundspeedKts: Math.round(Math.hypot(this.velocity.x, this.velocity.z) * MS_TO_KTS),
      altitudeMslFt: Math.round(this.position.y * M_TO_FT),
      altitudeAglFt: Math.round(this.altitudeAglM * M_TO_FT),
      vsiFpm: Math.round(this.vsiMs * MS_TO_FPM),
      headingDeg: Math.round(this.getHeadingDeg()),
      pitchDeg: Number(this.getPitchDeg().toFixed(1)),
      rollDeg: Number(this.getRollDeg().toFixed(1)),
      aoaDeg: Number(this.aoaDeg.toFixed(1)),
      throttlePct: Math.round(this.throttle * 100),
      rpm: Math.round(this.rpm),
      flapsDeg: Math.round(this.flapsAngleDeg),
      flapsStage: this.flapsStage,
      braking: this.brakes > 0.1,
      onGround: this.onGround,
      surfaceType: this.surfaceType,
      isStalling: this.isStalling,
      terrainWarning: this.terrainWarning,
      crashed: this.crashed,
      crashReason: this.crashReason,
      windSpeedKts: Math.round(this.windSpeedKts),
      windDirDeg: Math.round(this.windDirDeg),
      cameraMode,
      fps: Math.round(fps),
      worldX: this.position.x,
      worldZ: this.position.z,
      navBeacons: this.getNavBeacons(),
      scorecard: this.scorecard,
      originShifts,
    };
  }
}
