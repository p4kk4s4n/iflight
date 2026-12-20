import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import {
  QUALITY_CONFIGS,
  type AircraftId,
  type CameraMode,
  type CourseCircuitId,
  type Difficulty,
  type FlightTelemetry,
  type GameMode,
  type HangarPhase,
  type HorizonFrame,
  type RunwayScreenMarker,
  type SimSettings,
  type SpawnPreset,
  type TimeOfDayPreset,
} from '../types/sim';
import { AIRFIELDS, DEFAULT_SEED, ORIGIN_SHIFT_STEP } from '../world/Airfields';
import { SkySystem } from '../world/SkySystem';
import { ChunkManager } from '../world/ChunkManager';
import { AirfieldBuilder, type HangarWaypoints } from '../world/AirfieldBuilder';
import { ObstacleCourse } from '../world/ObstacleCourse';
import { AirFauna } from '../world/AirFauna';
import { FlightPhysics } from '../aircraft/FlightPhysics';
import { AircraftMesh } from '../aircraft/AircraftMesh';
import { CrashEffect } from '../aircraft/CrashEffect';
import { CameraRig } from '../aircraft/CameraRig';
import { AIRCRAFT_ORDER } from '../aircraft/AircraftProfiles';
import { DestructibleWorld } from '../combat/DestructibleWorld';
import { CombatManager } from '../combat/CombatManager';
import { PRIMARY_WEAPONS, SECONDARY_WEAPONS, getSecondaryWeapon } from '../combat/Weapons';
import { CoopManager } from '../net/CoopManager';
import { SoundEngine } from '../audio/SoundEngine';
import { InputManager } from './InputManager';
import type { ProgressionManager } from './ProgressionManager';

export interface EngineHooks {
  onTelemetry: (telemetry: FlightTelemetry) => void;
  onHorizonFrame: (frame: HorizonFrame) => void;
  onSettingsChange: (patch: Partial<SimSettings>) => void;
}

export class Engine {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly renderTarget: THREE.WebGLRenderTarget;
  private readonly bloomPass: UnrealBloomPass;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  private readonly skySystem: SkySystem;
  private readonly chunkManager: ChunkManager;
  private readonly airfieldBuilder: AirfieldBuilder;
  private readonly obstacleCourse: ObstacleCourse;
  private readonly airFauna: AirFauna;
  private readonly destructibleWorld: DestructibleWorld;
  private readonly combatManager: CombatManager;
  public readonly coopManager: CoopManager;
  private readonly progression: ProgressionManager;

  private readonly physics: FlightPhysics;
  private readonly aircraftMesh: AircraftMesh;
  private readonly crashEffect: CrashEffect;
  private readonly cameraRig: CameraRig;
  private readonly soundEngine: SoundEngine;
  private readonly inputManager: InputManager;
  private readonly hooks: EngineHooks;

  private settings: SimSettings;
  private originX = 0;
  private originZ = 0;
  private originShifts = 0;
  private lastScorecardTs = 0;

  // Hangar storage completion sequence state
  private hangarPhase: HangarPhase = 'idle';
  private hangarAirfieldId = 'KAEW';
  private hangarWaypoints: HangarWaypoints | null = null;
  private hangarProgress = 0;
  private hangarStartPos = new THREE.Vector3();
  private hangarStartYaw = 0;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private physicsAccum = 0;
  private simElapsed = 0;
  private telemetryTimer = 0;
  private fpsSmooth = 60;
  private disposed = false;

  private readonly tmpProj = new THREE.Vector3();

  constructor(
    canvas: HTMLCanvasElement,
    initialSettings: SimSettings,
    progression: ProgressionManager,
    hooks: EngineHooks
  ) {
    this.canvas = canvas;
    this.settings = { ...initialSettings };
    this.progression = progression;
    this.hooks = hooks;

    const qualityCfg = QUALITY_CONFIGS[this.settings.quality];
    const width = Math.max(1, canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, canvas.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualityCfg.pixelRatioCap));
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, width / height, 0.35, 22000);

    const isWebGL2 = this.renderer.capabilities.isWebGL2;
    this.renderTarget = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: isWebGL2 ? 4 : 0,
    });
    this.composer = new EffectComposer(this.renderer, this.renderTarget);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualityCfg.pixelRatioCap));
    this.composer.setSize(width, height);

    const renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), qualityCfg.bloomStrength, 0.42, 1.45);
    const outputPass = new OutputPass();
    this.composer.addPass(renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(outputPass);

    this.skySystem = new SkySystem(this.settings.timeOfDay, this.settings.quality, qualityCfg.shadowSize);
    this.chunkManager = new ChunkManager(this.settings.quality, this.settings.seed);
    this.airfieldBuilder = new AirfieldBuilder();
    this.airFauna = new AirFauna();
    this.destructibleWorld = new DestructibleWorld(this.settings.seed);
    this.physics = new FlightPhysics();
    this.aircraftMesh = new AircraftMesh();
    this.crashEffect = new CrashEffect();
    this.cameraRig = new CameraRig();
    this.soundEngine = new SoundEngine();
    this.soundEngine.setMuted(this.settings.muted);

    this.combatManager = new CombatManager(this.destructibleWorld, {
      onExplosion: (ev) => {
        this.crashEffect.triggerExplosion(ev);
        this.soundEngine.playExplosion(ev.kind);
        this.cameraRig.triggerShake(ev.kind === 'incendiary' ? 1.0 : ev.kind === 'sonic' ? 1.15 : 0.65, 2.8);
      },
      onPointsEarned: (pts, reason) => {
        this.progression.addPoints(pts);
        this.combatManager.setBanner(`+${pts} PTS — ${reason}`, 2.4);
      },
      onHitConfirm: () => {
        this.soundEngine.playHitConfirm();
      },
      onWeaponFire: (wId) => {
        this.soundEngine.playWeaponFire(wId);
      },
      onPlayerDamaged: (dmg, source) => {
        this.physics.applyBirdStrike(dmg, this.physics.position.x, this.physics.position.y, this.physics.position.z);
        this.physics.birdStrikeBanner = `${source.toUpperCase()} — HULL ${Math.round(this.physics.hullIntegrity)}%`;
        this.cameraRig.triggerShake(0.45, 4.2);
      },
      onWaveCleared: (wave, bonus) => {
        this.progression.addPoints(bonus);
        this.progression.recordSurvivorResult(wave, this.combatManager.score);
        this.combatManager.setBanner(`WAVE ${wave} CLEARED! +${bonus} PTS`, 3.5);
      },
      onTargetLockChanged: (name) => {
        if (name) this.soundEngine.playTargetLock();
      },
      onBombBayOpen: () => {
        this.aircraftMesh.triggerBombBay();
      },
    });

    this.obstacleCourse = new ObstacleCourse({
      onRingPassed: (idx, total, combo, pts, isFinish) => {
        this.progression.addPoints(pts);
        this.soundEngine.playRingPass(combo);
        this.combatManager.setBanner(
          isFinish
            ? `FINISH GATE! +${pts} PTS`
            : `RING ${idx}/${total} · ${combo}x COMBO · +${pts} PTS`,
          2.1
        );
      },
      onCourseComplete: (name, elapsedSec, bonusPts) => {
        this.progression.addPoints(bonusPts);
        this.progression.recordCourseCompletion(elapsedSec);
        this.soundEngine.playCourseComplete();
        this.combatManager.setBanner(
          `${name.toUpperCase()} CLEAR! ${elapsedSec.toFixed(1)}s · +${bonusPts} BONUS`,
          4.5
        );
      },
    });

    this.coopManager = new CoopManager(
      this.settings.callsign,
      this.settings.aiWingmenCount,
      (msg) => {
        if (msg.event === 'ping' && msg.text) {
          this.soundEngine.playRadioPing();
          this.combatManager.setBanner(`SQUAD: ${msg.text}`, 3.0);
        } else if (msg.event === 'hit_bldg' && msg.targetId && msg.dmg) {
          this.destructibleWorld.applyDamage(msg.targetId, msg.dmg);
        }
      },
      (clampedAi) => {
        this.settings.aiWingmenCount = clampedAi;
        this.combatManager.setAiWingmenCount(clampedAi, this.physics.position.x, this.physics.position.y, this.physics.position.z);
        this.hooks.onSettingsChange({ aiWingmenCount: clampedAi });
      }
    );

    this.physics.setAircraft(this.settings.aircraftId, this.settings.seed);
    this.aircraftMesh.setAircraft(this.settings.aircraftId);
    this.aircraftMesh.applySkin(this.settings.skinId);

    this.inputManager = new InputManager(canvas, {
      onFirstGesture: () => this.soundEngine.unlock(),
      onFlapsCycle: () => {
        if (this.physics.isHelicopter) {
          this.physics.toggleAutoHover();
          this.combatManager.setBanner(
            this.physics.autoHover ? 'AUTO-HOVER ON' : 'AUTO-HOVER OFF',
            1.6
          );
        } else {
          this.physics.cycleFlaps();
        }
      },
      onCameraCycle: () => { this.cameraRig.cycleMode(); },
      onTimeOfDayCycle: () => {
        const next = this.skySystem.cycleTimeOfDay();
        this.settings.timeOfDay = next;
        this.settings.sunCycle = false;
        this.hooks.onSettingsChange({ timeOfDay: next, sunCycle: false });
      },
      onMuteToggle: () => {
        this.settings.muted = !this.settings.muted;
        this.soundEngine.setMuted(this.settings.muted);
        this.hooks.onSettingsChange({ muted: this.settings.muted });
      },
      onHudToggle: () => {
        this.settings.hudVisible = !this.settings.hudVisible;
        this.hooks.onSettingsChange({ hudVisible: this.settings.hudVisible });
      },
      onQuickRespawn: () => { this.spawnAtPreset(this.physics.getCurrentPreset()); },
      onEngineToggle: () => { if (this.hangarPhase === 'idle') this.physics.toggleEngine(); },
      onGearToggle: () => { this.physics.toggleGear(); },
      onAircraftCycle: () => {
        const unlocked = AIRCRAFT_ORDER.filter((id) => this.progression.isAircraftUnlocked(id));
        const pool = unlocked.length > 0 ? unlocked : ['bush' as AircraftId];
        const idx = (pool.indexOf(this.settings.aircraftId) + 1) % pool.length;
        const next = pool[idx];
        this.setAircraft(next);
        this.hooks.onSettingsChange({ aircraftId: next });
      },
      onThrottleAttemptWhileOff: () => {},
      onPrimaryFire: () => { this.firePrimary(); },
      onSecondaryFire: () => { this.fireSecondary(); },
      onTargetLockCycle: () => { this.cycleTargetLock(); },
      onSwapSecondaryWeapon: () => { this.swapSecondaryWeapon(); },
      onSquadPing: () => { this.pingSquad(); },
      onOrbitDrag: (dx, dy) => this.cameraRig.addOrbitDrag(dx, dy),
      onOrbitZoom: (deltaY) => this.cameraRig.addOrbitZoom(deltaY),
      isOrbitMode: () => this.cameraRig.mode === 'orbit',
    });

    this.scene.add(this.skySystem.skyGroup);
    this.scene.add(this.skySystem.sunLight);
    this.scene.add(this.skySystem.sunLight.target);
    this.scene.add(this.skySystem.hemiLight);
    this.scene.add(this.chunkManager.root);
    this.scene.add(this.airfieldBuilder.root);
    this.scene.add(this.obstacleCourse.root);
    this.scene.add(this.destructibleWorld.root);
    this.scene.add(this.combatManager.root);
    this.scene.add(this.coopManager.root);
    this.scene.add(this.airFauna.root);
    this.scene.add(this.aircraftMesh.root);
    this.scene.add(this.crashEffect.root);
    this.scene.add(this.skySystem.cloudGroup);

    this.spawnAtPreset('runway09');

    window.addEventListener('resize', this.handleResize);
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  public isActiveFlight(): boolean {
    return !this.physics.onGround && !this.physics.crashed && this.hangarPhase === 'idle';
  }

  public setTouchInput(patch: {
    pitch?: number;
    pitchShift?: number;
    roll?: number;
    rudder?: number;
    throttle?: number;
    firingPrimary?: boolean;
    active?: boolean;
  }): void {
    this.soundEngine.unlock();
    this.inputManager.setTouchInput(patch);
  }

  public firePrimary(): void {
    if (this.hangarPhase !== 'idle') return;
    this.combatManager.firePrimary(this.physics);
  }

  public fireSecondary(): void {
    if (this.hangarPhase !== 'idle') return;
    const selectedId = this.settings.selectedSecondaryWeapon[this.settings.aircraftId];
    this.combatManager.fireSecondary(this.physics, selectedId, this.originX, this.originZ);
  }

  public cycleTargetLock(): void {
    this.combatManager.cycleTargetLock(this.physics);
  }

  public swapSecondaryWeapon(): void {
    const ac = this.settings.aircraftId;
    const unlocked = SECONDARY_WEAPONS[ac].filter((w) => this.progression.isWeaponUnlocked(w.id));
    if (unlocked.length <= 1) return;
    const curId = this.settings.selectedSecondaryWeapon[ac];
    const idx = unlocked.findIndex((w) => w.id === curId);
    const next = unlocked[(idx + 1) % unlocked.length];
    const map = { ...this.settings.selectedSecondaryWeapon, [ac]: next.id };
    this.settings.selectedSecondaryWeapon = map;
    this.combatManager.setBanner(`WEAPON: ${next.name}`, 2.0);
    this.hooks.onSettingsChange({ selectedSecondaryWeapon: map });
  }

  public pingSquad(): void {
    const msg = this.combatManager.pingTarget();
    this.soundEngine.playRadioPing();
    this.coopManager.broadcastCombat('ping', `${this.settings.callsign}: ${msg}`);
  }

  public setGameMode(mode: GameMode, diff?: Difficulty, circuit?: CourseCircuitId): void {
    const nextDiff = diff ?? this.settings.difficulty;
    const nextCircuit = circuit ?? this.settings.courseCircuit;
    this.settings.gameMode = mode;
    this.settings.difficulty = nextDiff;
    this.settings.courseCircuit = nextCircuit;

    if (mode === 'course') {
      this.obstacleCourse.setActive(true, this.settings.seed, nextCircuit);
      const sp = this.obstacleCourse.getStartSpawn();
      this.physics.setCourseSpawn(sp.x, sp.y, sp.z, sp.yawDeg);
      this.spawnAtPreset('courseStart');
    } else {
      this.obstacleCourse.setActive(false, this.settings.seed);
      if (mode === 'survivor' && this.physics.onGround) {
        this.spawnAtPreset('freeFlight');
      }
    }

    this.combatManager.setModeAndDifficulty(
      mode,
      nextDiff,
      this.physics.position.x,
      this.physics.position.y,
      this.physics.position.z
    );
    this.pushTelemetry();
  }

  public setAiWingmenCount(count: number): void {
    const clamped = this.coopManager.setDesiredAiWingmen(count);
    this.settings.aiWingmenCount = clamped;
    this.combatManager.setAiWingmenCount(clamped, this.physics.position.x, this.physics.position.y, this.physics.position.z);
    this.pushTelemetry();
  }

  public applySettings(next: SimSettings): void {
    const prev = this.settings;
    this.settings = { ...next };

    if (next.callsign !== prev.callsign) {
      this.coopManager.setCallsign(next.callsign);
    }

    if (next.aircraftId !== prev.aircraftId) {
      this.setAircraft(next.aircraftId);
    }

    if (next.skinId !== prev.skinId) {
      this.aircraftMesh.applySkin(next.skinId);
    }

    if (
      next.gameMode !== prev.gameMode ||
      next.difficulty !== prev.difficulty ||
      next.courseCircuit !== prev.courseCircuit
    ) {
      this.setGameMode(next.gameMode, next.difficulty, next.courseCircuit);
    }

    if (next.aiWingmenCount !== prev.aiWingmenCount) {
      this.setAiWingmenCount(next.aiWingmenCount);
    }

    if (next.quality !== prev.quality) {
      const qCfg = QUALITY_CONFIGS[next.quality];
      this.chunkManager.setQuality(next.quality);
      this.skySystem.setQuality(next.quality);
      this.bloomPass.strength = qCfg.bloomStrength;
      const pr = Math.min(window.devicePixelRatio || 1, qCfg.pixelRatioCap);
      this.renderer.setPixelRatio(pr);
      this.composer.setPixelRatio(pr);
      this.handleResize();
    }

    if (next.timeOfDay !== prev.timeOfDay) {
      this.skySystem.setTimeOfDay(next.timeOfDay);
    }

    if (next.seed !== prev.seed) {
      const safeSeed = Number.isFinite(next.seed) ? Math.floor(next.seed) : DEFAULT_SEED;
      this.settings.seed = safeSeed;
      this.chunkManager.setSeed(safeSeed);
      this.destructibleWorld.rebuild(safeSeed);
      if (this.obstacleCourse.active) {
        this.obstacleCourse.buildCircuit(this.settings.courseCircuit, safeSeed);
      }
      this.spawnAtPreset(this.physics.getCurrentPreset());
    }

    if (next.muted !== prev.muted) {
      this.soundEngine.setMuted(next.muted);
    }
  }

  public setAircraft(id: AircraftId): void {
    this.cancelHangarStorage();
    this.settings.aircraftId = id;
    this.crashEffect.reset();
    this.aircraftMesh.setAircraft(id);
    this.aircraftMesh.applySkin(this.settings.skinId);
    this.physics.setAircraft(id, this.settings.seed);
    this.inputManager.throttle = this.physics.throttle;
    this.recenterOriginIfNeeded(true);
    this.aircraftMesh.sync(0.016, this.physics, this.originX, this.originZ);
    this.cameraRig.snapToAircraft(this.camera, this.physics, this.originX, this.originZ);
    this.pushTelemetry();
  }

  public spawnAtPreset(preset: SpawnPreset): void {
    this.cancelHangarStorage();
    this.crashEffect.reset();
    if (preset === 'courseStart' && this.obstacleCourse.active) {
      this.obstacleCourse.resetRun();
      const sp = this.obstacleCourse.getStartSpawn();
      this.physics.setCourseSpawn(sp.x, sp.y, sp.z, sp.yawDeg);
    }
    this.physics.resetToPreset(preset, this.settings.seed);
    this.inputManager.throttle = this.physics.throttle;
    this.recenterOriginIfNeeded(true);
    this.aircraftMesh.sync(0.016, this.physics, this.originX, this.originZ);
    this.cameraRig.snapToAircraft(this.camera, this.physics, this.originX, this.originZ);
    this.chunkManager.update(this.physics.position.x, this.physics.position.z);
    this.combatManager.setAiWingmenCount(
      this.coopManager.getState().aiWingmenCount,
      this.physics.position.x,
      this.physics.position.y,
      this.physics.position.z
    );
    this.pushTelemetry();
  }

  public toggleEngine(): void {
    if (this.hangarPhase !== 'idle') return;
    this.physics.toggleEngine();
    this.pushTelemetry();
  }

  public toggleGear(): void {
    this.physics.toggleGear();
    this.pushTelemetry();
  }

  public cycleFlaps(): void {
    if (this.physics.isHelicopter) {
      this.physics.toggleAutoHover();
      this.combatManager.setBanner(this.physics.autoHover ? 'AUTO-HOVER ON' : 'AUTO-HOVER OFF', 1.6);
    } else {
      this.physics.cycleFlaps();
    }
    this.pushTelemetry();
  }

  public startHangarStorage(): void {
    if (this.physics.crashed || !this.physics.onGround) return;
    const afId = this.physics.scorecard?.airfieldId ?? 'KAEW';
    const wp = this.airfieldBuilder.getHangarWaypoints(afId);
    if (!wp) return;

    this.hangarAirfieldId = afId;
    this.hangarWaypoints = wp;
    this.hangarPhase = 'opening';
    this.hangarProgress = 0;
    this.hangarStartPos.set(this.physics.position.x, this.physics.position.y, this.physics.position.z);
    this.hangarStartYaw = this.physics.getHeadingDeg();
    this.physics.dismissScorecard();
    this.physics.velocity.set(0, 0, 0);
    this.inputManager.throttle = 0.08;

    this.airfieldBuilder.setHangarDoorTarget(afId, 1);
    this.cameraRig.setCinematicTarget(
      new THREE.Vector3(wp.camPos.x - this.originX, wp.camPos.y, wp.camPos.z - this.originZ),
      new THREE.Vector3(wp.camLook.x - this.originX, wp.camLook.y, wp.camLook.z - this.originZ)
    );
    this.pushTelemetry();
  }

  public skipHangarStorage(): void {
    if (!this.hangarWaypoints) return;
    const wp = this.hangarWaypoints;
    this.physics.position = {
      x: wp.bayPark.x,
      y: wp.bayPark.y + this.physics.profile.gearRestHeight - 0.14,
      z: wp.bayPark.z,
    };
    this.physics.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (-wp.parkHeadingDeg * Math.PI) / 180);
    this.physics.shutdownEngine();
    this.physics.repairHull();
    this.airfieldBuilder.setHangarDoorTarget(this.hangarAirfieldId, 0);
    this.hangarPhase = 'stored';
    this.pushTelemetry();
  }

  private cancelHangarStorage(): void {
    if (this.hangarPhase !== 'idle') {
      this.airfieldBuilder.setHangarDoorTarget(this.hangarAirfieldId, 0);
    }
    this.hangarPhase = 'idle';
    this.hangarWaypoints = null;
    this.hangarProgress = 0;
    this.cameraRig.clearCinematicTarget();
  }

  private updateHangarSequence(dt: number): void {
    if (!this.hangarWaypoints || this.hangarPhase === 'idle' || this.hangarPhase === 'stored') return;
    const wp = this.hangarWaypoints;
    const gearY = wp.bayPark.y + this.physics.profile.gearRestHeight - 0.14;
    const lerpHeading = (a: number, b: number, t: number) => {
      let diff = b - a;
      while (diff > 180) diff -= 360;
      while (diff < -180) diff += 360;
      return a + diff * t;
    };

    if (this.hangarPhase === 'opening') {
      this.hangarProgress += dt;
      if (this.airfieldBuilder.isHangarDoorAtTarget(this.hangarAirfieldId) || this.hangarProgress > 2.2) {
        this.hangarPhase = 'taxiing';
        this.hangarProgress = 0;
      }
    } else if (this.hangarPhase === 'taxiing') {
      this.hangarProgress = Math.min(1, this.hangarProgress + dt / 3.8);
      const t = this.hangarProgress;
      const smooth = t * t * (3 - 2 * t);
      const omt = 1 - smooth;
      this.physics.position = {
        x: omt * omt * this.hangarStartPos.x + 2 * omt * smooth * wp.apronTurn.x + smooth * smooth * wp.doorFront.x,
        y: gearY,
        z: omt * omt * this.hangarStartPos.z + 2 * omt * smooth * wp.apronTurn.z + smooth * smooth * wp.doorFront.z,
      };
      this.physics.wheelSpin += dt * 8.5;
      const hdg = lerpHeading(this.hangarStartYaw, wp.taxiHeadingDeg, smooth);
      this.physics.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (-hdg * Math.PI) / 180);
      if (t >= 1) {
        this.hangarPhase = 'parking';
        this.hangarProgress = 0;
      }
    } else if (this.hangarPhase === 'parking') {
      this.hangarProgress = Math.min(1, this.hangarProgress + dt / 2.2);
      const smooth = this.hangarProgress * this.hangarProgress * (3 - 2 * this.hangarProgress);
      this.physics.position = {
        x: wp.doorFront.x + (wp.bayPark.x - wp.doorFront.x) * smooth,
        y: gearY,
        z: wp.doorFront.z + (wp.bayPark.z - wp.doorFront.z) * smooth,
      };
      this.physics.wheelSpin += dt * 4.5 * (1 - this.hangarProgress);
      this.physics.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (-wp.parkHeadingDeg * Math.PI) / 180);
      if (this.hangarProgress >= 1) {
        this.physics.shutdownEngine();
        this.physics.repairHull();
        this.airfieldBuilder.setHangarDoorTarget(this.hangarAirfieldId, 0);
        this.hangarPhase = 'closing';
        this.hangarProgress = 0;
      }
    } else if (this.hangarPhase === 'closing') {
      this.hangarProgress += dt;
      if (this.airfieldBuilder.isHangarDoorAtTarget(this.hangarAirfieldId) || this.hangarProgress > 2.2) {
        this.hangarPhase = 'stored';
      }
    }
  }

  private computeRunwayMarkers(): RunwayScreenMarker[] {
    let nearestId = AIRFIELDS[0].id;
    let nearestDist = Infinity;
    const dists: number[] = [];

    for (const af of AIRFIELDS) {
      const d = Math.hypot(af.cx - this.physics.position.x, af.cz - this.physics.position.z);
      dists.push(d);
      if (d < nearestDist) { nearestDist = d; nearestId = af.id; }
    }

    return AIRFIELDS.map((af, idx) => {
      const distKm = dists[idx] / 1000;
      this.tmpProj.set(af.cx - this.originX, af.elevation + 18, af.cz - this.originZ).project(this.camera);
      const behind = this.tmpProj.z > 1;
      let ndcX = behind ? -this.tmpProj.x : this.tmpProj.x;
      let ndcY = behind ? -this.tmpProj.y : this.tmpProj.y;
      const onScreen = !behind && Math.abs(ndcX) <= 0.92 && Math.abs(ndcY) <= 0.88;
      let edgeAngleDeg = 0;
      if (!onScreen) {
        const len = Math.max(0.001, Math.hypot(ndcX, ndcY));
        ndcX = (ndcX / len) * 0.88;
        ndcY = (ndcY / len) * 0.78;
        edgeAngleDeg = (Math.atan2(-ndcY, ndcX) * 180) / Math.PI;
      }
      const opacity = distKm < 0.45 ? 0 : Math.min(0.68, (distKm - 0.45) / 0.55) * (af.id === nearestId ? 1.0 : 0.65);
      return {
        id: af.id,
        shortName: af.shortName,
        xPct: (ndcX * 0.5 + 0.5) * 100,
        yPct: (-ndcY * 0.5 + 0.5) * 100,
        onScreen,
        distanceKm: distKm,
        opacity,
        edgeAngleDeg,
        isNearest: af.id === nearestId,
      };
    });
  }

  public cycleCamera(): CameraMode { return this.cameraRig.cycleMode(); }
  public setCameraMode(mode: CameraMode): void { this.cameraRig.setMode(mode); }
  public cycleTimeOfDay(): TimeOfDayPreset {
    const next = this.skySystem.cycleTimeOfDay();
    this.settings.timeOfDay = next;
    this.settings.sunCycle = false;
    return next;
  }
  public dismissScorecard(): void {
    this.physics.dismissScorecard();
    this.pushTelemetry();
  }

  private pushTelemetry(): void {
    const ac = this.settings.aircraftId;
    const secDef = getSecondaryWeapon(ac, this.settings.selectedSecondaryWeapon[ac]);
    const cdPct = this.combatManager.secondaryMaxCooldown > 0
      ? Math.round((this.combatManager.secondaryCooldown / this.combatManager.secondaryMaxCooldown) * 100)
      : 0;

    const base = this.physics.getTelemetry(
      this.cameraRig.mode,
      this.fpsSmooth,
      this.originShifts,
      this.hangarPhase,
      this.computeRunwayMarkers()
    );

    const squadMarkers = [
      ...this.coopManager.getSquadMarkers(this.camera, this.physics.position.x, this.physics.position.z, this.originX, this.originZ),
      ...this.combatManager.getAiWingmenMarkers(this.camera, this.physics.position.x, this.physics.position.z, this.originX, this.originZ),
    ];

    this.hooks.onTelemetry({
      ...base,
      skinId: this.settings.skinId,
      gameMode: this.settings.gameMode,
      difficulty: this.settings.difficulty,
      wave: this.combatManager.wave,
      waveEnemiesLeft: this.combatManager.getWaveEnemiesLeft(),
      score: this.combatManager.score,
      points: this.progression.getState().points,
      primaryWeaponName: PRIMARY_WEAPONS[ac].shortName,
      secondaryWeaponName: secDef.shortName,
      secondaryCooldownPct: cdPct,
      lockedTargetName: this.combatManager.lockedTargetName,
      targetMarkers: this.combatManager.getTargetMarkers(
        this.camera, this.physics.position.x, this.physics.position.z, this.originX, this.originZ
      ),
      squadMarkers,
      combatBanner: this.combatManager.combatBanner,
      incomingWarning: this.combatManager.incomingWarning,
      courseActive: this.obstacleCourse.active,
      courseName: this.obstacleCourse.courseName,
      courseRingIndex: this.obstacleCourse.currentIndex,
      courseRingTotal: this.obstacleCourse.totalRings,
      courseCombo: this.obstacleCourse.combo,
      courseElapsedSec: this.obstacleCourse.elapsedSec,
      courseNextRingMarker: this.obstacleCourse.getNextRingMarker(
        this.camera,
        this.physics.position.x,
        this.physics.position.y,
        this.physics.position.z,
        this.originX,
        this.originZ
      ),
    });
  }

  private recenterOriginIfNeeded(force = false): void {
    const dx = this.physics.position.x - this.originX;
    const dz = this.physics.position.z - this.originZ;
    if (!force && Math.abs(dx) < ORIGIN_SHIFT_STEP && Math.abs(dz) < ORIGIN_SHIFT_STEP) return;

    const newOriginX = Math.round(this.physics.position.x / ORIGIN_SHIFT_STEP) * ORIGIN_SHIFT_STEP;
    const newOriginZ = Math.round(this.physics.position.z / ORIGIN_SHIFT_STEP) * ORIGIN_SHIFT_STEP;
    const shiftX = newOriginX - this.originX;
    const shiftZ = newOriginZ - this.originZ;
    if (shiftX === 0 && shiftZ === 0 && !force) return;

    this.originX = newOriginX;
    this.originZ = newOriginZ;
    if (shiftX !== 0 || shiftZ !== 0) {
      this.originShifts++;
      this.cameraRig.applyOriginShift(shiftX, shiftZ);
      this.crashEffect.applyOriginShift(this.originX, this.originZ);
    }

    this.chunkManager.applyOriginShift(this.originX, this.originZ);
    this.airfieldBuilder.applyOriginShift(this.originX, this.originZ);
    this.obstacleCourse.applyOriginShift(this.originX, this.originZ);
    this.destructibleWorld.applyOriginShift(this.originX, this.originZ);
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  };

  private loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.max(0.0001, (nowMs - this.lastFrameMs) / 1000);
    this.lastFrameMs = nowMs;
    const dt = Math.min(rawDt, 0.05);
    this.simElapsed += dt;
    this.fpsSmooth = this.fpsSmooth * 0.92 + Math.min(144, 1 / rawDt) * 0.08;

    if (this.hangarPhase !== 'idle') {
      this.updateHangarSequence(dt);
    } else {
      const cloudD = this.skySystem.getCloudDensityAt(this.physics.position.x, this.physics.position.y, this.physics.position.z);
      this.physics.setExternalCloudDensity(cloudD);

      const ctrl = this.inputManager.sample(dt, this.settings.invertPitch, this.settings.mouseYoke);
      this.physicsAccum += dt;
      const fixedDt = 1 / 120;
      while (this.physicsAccum >= fixedDt) {
        this.physics.step(fixedDt, ctrl, this.settings);
        this.physicsAccum -= fixedDt;
      }
    }

    // Award points on safe landing touchdown scorecard
    if (this.physics.scorecard && !this.physics.scorecard.isCrash && this.physics.scorecard.timestamp !== this.lastScorecardTs) {
      this.lastScorecardTs = this.physics.scorecard.timestamp;
      const g = this.physics.scorecard.grade;
      const bonus = g === 'Butter!' ? 250 : g === 'Smooth' ? 140 : g === 'Bush Landing!' ? 120 : 60;
      this.progression.addPoints(bonus);
      this.combatManager.setBanner(`+${bonus} PTS — ${g} Landing`, 2.8);
    }

    if (this.physics.pendingCrashEvent) {
      const ev = this.physics.pendingCrashEvent;
      this.crashEffect.triggerExplosion(ev);
      this.soundEngine.playExplosion(ev.kind);
      this.cameraRig.triggerShake(
        ev.kind === 'incendiary' ? 1.75 : ev.kind === 'sonic' ? 1.55 : ev.kind === 'water' ? 0.9 : 1.05,
        ev.kind === 'incendiary' ? 1.9 : 2.3
      );
      this.physics.pendingCrashEvent = null;
      if (this.settings.gameMode === 'survivor') {
        this.progression.recordSurvivorResult(this.combatManager.wave, this.combatManager.score);
      }
    }

    if (this.physics.sonicBoomEvent) this.cameraRig.triggerShake(0.45, 3.8);
    if (this.physics.hullIntegrity < 60 && !this.physics.crashed) {
      this.crashEffect.emitDamageSmoke(dt, this.physics.position.x, this.physics.position.y, this.physics.position.z);
    }

    this.recenterOriginIfNeeded();
    this.chunkManager.update(this.physics.position.x, this.physics.position.z);

    this.combatManager.update(dt, this.physics, this.originX, this.originZ, this.settings.seed);
    this.obstacleCourse.update(dt, this.physics.position.x, this.physics.position.y, this.physics.position.z);
    this.coopManager.update(dt, this.physics, this.settings.skinId, this.originX, this.originZ);

    const hit = this.airFauna.update(
      dt, this.physics.position.x, this.physics.position.y, this.physics.position.z,
      this.originX, this.originZ, this.settings.seed, this.physics.airspeedMs,
      !this.physics.onGround && !this.physics.crashed && this.hangarPhase === 'idle'
    );
    if (hit) {
      this.physics.applyBirdStrike(hit.damagePct, hit.worldX, hit.worldY, hit.worldZ);
      this.crashEffect.triggerBirdStrike(hit.worldX, hit.worldY, hit.worldZ);
      this.cameraRig.triggerShake(0.65, 4.2);
    }

    this.cameraRig.setTurbulenceShake(this.physics.cloudTurbulence);
    this.aircraftMesh.sync(dt, this.physics, this.originX, this.originZ);
    this.crashEffect.update(dt, this.physics.windX, this.physics.windZ, this.originX, this.originZ, this.settings.seed);
    this.cameraRig.update(dt, this.camera, this.physics, this.originX, this.originZ, this.settings.seed);

    this.skySystem.update(
      dt, this.settings.sunCycle,
      this.physics.position.x, this.physics.position.y, this.physics.position.z,
      this.originX, this.originZ, this.camera.position,
      this.physics.windX, this.physics.windZ
    );

    this.renderer.toneMappingExposure +=
      (this.skySystem.targetExposure - this.renderer.toneMappingExposure) * Math.min(1, dt * 3.0);

    const windMag = Math.max(0.001, Math.hypot(this.physics.windX, this.physics.windZ));
    this.chunkManager.syncAtmosphere({
      sunDir: this.skySystem.atmosphere.sunDir,
      sunColor: this.skySystem.atmosphere.sunColor,
      skyZenith: this.skySystem.atmosphere.zenithColor,
      horizonColor: this.skySystem.atmosphere.horizonColor,
      groundBounce: this.skySystem.atmosphere.groundColor,
      sunIntensity: this.skySystem.atmosphere.sunIntensity,
      ambientIntensity: this.skySystem.atmosphere.ambientIntensity,
      fogDensity: this.skySystem.atmosphere.fogDensity,
      windDirX: this.physics.windX / windMag,
      windDirZ: this.physics.windZ / windMag,
      windSpeed: windMag,
      time: this.simElapsed,
    });
    this.airFauna.syncAtmosphere({
      sunDir: this.skySystem.atmosphere.sunDir,
      sunColor: this.skySystem.atmosphere.sunColor,
      skyZenith: this.skySystem.atmosphere.zenithColor,
      horizonColor: this.skySystem.atmosphere.horizonColor,
      sunIntensity: this.skySystem.atmosphere.sunIntensity,
      ambientIntensity: this.skySystem.atmosphere.ambientIntensity,
      fogDensity: this.skySystem.atmosphere.fogDensity,
    });
    this.airfieldBuilder.update(
      dt, this.physics.position.x, this.physics.position.y, this.physics.position.z,
      this.physics.windX, this.physics.windZ
    );

    this.soundEngine.update(dt, this.physics, this.cameraRig.mode);
    this.composer.render();

    const hc = this.skySystem.atmosphere.horizonColor;
    const sc = this.skySystem.atmosphere.sunColor;
    this.hooks.onHorizonFrame({
      pitchDeg: this.physics.getPitchDeg(),
      rollDeg: this.physics.getRollDeg(),
      headingDeg: this.physics.getHeadingDeg(),
      airspeedKts: this.physics.airspeedMs * 1.943844,
      altitudeMslFt: this.physics.position.y * 3.28084,
      vsiFpm: this.physics.vsiMs * 196.8504,
      mouseYokeX: this.inputManager.mouseYokeX,
      mouseYokeY: this.inputManager.mouseYokeY,
      mouseYokeActive: this.settings.mouseYoke && this.cameraRig.mode !== 'orbit',
      flightPathXDeg: this.physics.flightPathXDeg,
      flightPathYDeg: this.physics.flightPathYDeg,
      inCloudDensity: this.physics.inCloudDensity,
      cloudMistRgb: [
        Math.round(Math.min(255, (hc.r * 0.65 + sc.r * 0.35) * 255)),
        Math.round(Math.min(255, (hc.g * 0.65 + sc.g * 0.35) * 255)),
        Math.round(Math.min(255, (hc.b * 0.65 + sc.b * 0.35) * 255)),
      ],
    });

    this.telemetryTimer += dt;
    if (this.telemetryTimer >= 1 / 30) {
      this.telemetryTimer = 0;
      this.pushTelemetry();
    }
  };

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null; }
    window.removeEventListener('resize', this.handleResize);
    this.inputManager.dispose();
    this.soundEngine.dispose();
    this.chunkManager.dispose();
    this.airfieldBuilder.dispose();
    this.obstacleCourse.dispose();
    this.destructibleWorld.dispose();
    this.combatManager.dispose();
    this.coopManager.dispose();
    this.airFauna.dispose();
    this.crashEffect.dispose();
    this.skySystem.dispose();
    this.aircraftMesh.dispose();
    this.composer.dispose();
    this.renderTarget.dispose();
    this.renderer.dispose();
  }
}
