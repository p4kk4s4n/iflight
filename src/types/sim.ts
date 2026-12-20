export type QualityPreset = 'balanced' | 'high' | 'ultra';
export type TimeOfDayPreset = 'dawn' | 'noon' | 'sunset' | 'twilight';
export type CameraMode = 'chase' | 'cockpit' | 'orbit';
export type SpawnPreset =
  | 'runway09'
  | 'finalApproach'
  | 'freeFlight'
  | 'alpineLake'
  | 'highlandRidge'
  | 'emeraldWater'
  | 'courseStart';
export type WindLevel = 'calm' | 'breeze' | 'gusty';
export type SurfaceType = 'asphalt' | 'gravel' | 'grass' | 'water';
export type FlapsStage = 0 | 1 | 2;
export type UpdateInstallMode = 'idle' | 'next-load';
export type AircraftId = 'bush' | 'fighter' | 'alien' | 'seaplane' | 'heli' | 'bomber';
export type EngineState = 'off' | 'starting' | 'running' | 'shutting_down';
export type ExplosionKind = 'standard' | 'incendiary' | 'sonic' | 'water';
export type HangarPhase = 'idle' | 'opening' | 'taxiing' | 'parking' | 'closing' | 'stored';
export type GameMode = 'free' | 'survivor' | 'course';
export type CourseCircuitId = 'valley' | 'fjord' | 'alpine';
export type Difficulty = 'rookie' | 'veteran' | 'ace';
export type SkinId = 'standard' | 'stealth' | 'crimson' | 'arctic' | 'usa' | 'uk' | 'japan' | 'nordic';
export type MobileControlsMode = 'auto' | 'on' | 'off';

export interface CourseRingMarker {
  index: number;
  total: number;
  xPct: number;
  yPct: number;
  onScreen: boolean;
  distanceKm: number;
  edgeAngleDeg: number;
  isFinish: boolean;
}

export interface RunwayScreenMarker {
  id: string;
  shortName: string;
  xPct: number;
  yPct: number;
  onScreen: boolean;
  distanceKm: number;
  opacity: number;
  edgeAngleDeg: number;
  isNearest: boolean;
}

export interface CombatTargetMarker {
  id: string;
  label: string;
  kind: 'building' | 'enemy';
  hpPct: number;
  xPct: number;
  yPct: number;
  onScreen: boolean;
  distanceKm: number;
  locked: boolean;
  edgeAngleDeg: number;
}

export interface SquadCalloutMarker {
  id: string;
  callsign: string;
  isAi: boolean;
  aircraftId: AircraftId;
  hpPct: number;
  xPct: number;
  yPct: number;
  onScreen: boolean;
  distanceKm: number;
  edgeAngleDeg: number;
  pingText: string | null;
}

export interface CrashEvent {
  worldX: number;
  worldY: number;
  worldZ: number;
  vx: number;
  vy: number;
  vz: number;
  kind: ExplosionKind;
}

export interface BirdStrikeEvent {
  worldX: number;
  worldY: number;
  worldZ: number;
  damagePct: number;
  hullAfter: number;
}

export interface ProgressionState {
  points: number;
  totalEarned: number;
  unlockedAircraft: AircraftId[];
  unlockedSkins: SkinId[];
  unlockedWeapons: string[];
  bestSurvivorWave: number;
  bestScore: number;
  bestCourseTimeSec: number | null;
  sandboxUnlockAll: boolean;
}

export interface CoopPeerSummary {
  id: string;
  callsign: string;
  aircraftId: AircraftId;
  skinId: SkinId;
  isAi: boolean;
  hull: number;
}

export interface CoopState {
  mode: 'solo' | 'lan' | 'qr';
  role: 'none' | 'host' | 'guest';
  lanAvailable: boolean;
  roomCode: string | null;
  lanUrl: string | null;
  connectedCount: number;
  maxPartySize: number;
  aiWingmenCount: number;
  callsign: string;
  peers: CoopPeerSummary[];
  statusText: string;
  error: string | null;
}

export interface QualityConfig {
  label: string;
  nearRadius: number;
  farRadius: number;
  shadowSize: number;
  bloomStrength: number;
  foliageDensity: number;
  cumulusCount: number;
  pixelRatioCap: number;
}

export const QUALITY_CONFIGS: Record<QualityPreset, QualityConfig> = {
  balanced: {
    label: 'Balanced',
    nearRadius: 3,
    farRadius: 8,
    shadowSize: 1024,
    bloomStrength: 0.18,
    foliageDensity: 0.55,
    cumulusCount: 28,
    pixelRatioCap: 1.5,
  },
  high: {
    label: 'High',
    nearRadius: 4,
    farRadius: 12,
    shadowSize: 2048,
    bloomStrength: 0.24,
    foliageDensity: 1.0,
    cumulusCount: 44,
    pixelRatioCap: 2.0,
  },
  ultra: {
    label: 'Ultra',
    nearRadius: 6,
    farRadius: 18,
    shadowSize: 4096,
    bloomStrength: 0.28,
    foliageDensity: 1.65,
    cumulusCount: 64,
    pixelRatioCap: 2.0,
  },
};

export interface AirfieldDef {
  id: string;
  name: string;
  shortName: string;
  cx: number;
  cz: number;
  headingDeg: number; // Runway direction A -> B (0 = North/-Z, 90 = East/+X)
  length: number;
  width: number;
  elevation: number; // MSL meters (flattened terrain plateau height)
  surface: 'asphalt' | 'gravel';
  hasPapi: boolean;
  hasPapiBothEnds: boolean;
  hasTower: boolean;
  hasHangar: boolean;
  hasPier: boolean;
  designatorA: string;
  designatorB: string;
}

export interface ControlInput {
  pitch: number;    // -1 (nose down) .. +1 (nose up)
  roll: number;     // -1 (left wing down) .. +1 (right wing down)
  rudder: number;   // -1 (yaw left) .. +1 (yaw right)
  throttle: number; // 0 .. 1
  brakes: number;   // 0 .. 1
}

export interface SimSettings {
  aircraftId: AircraftId;
  skinId: SkinId;
  gameMode: GameMode;
  courseCircuit: CourseCircuitId;
  difficulty: Difficulty;
  aiWingmenCount: number;
  selectedSecondaryWeapon: Record<AircraftId, string>;
  mobileControls: MobileControlsMode;
  tiltSteer: boolean;
  callsign: string;
  quality: QualityPreset;
  timeOfDay: TimeOfDayPreset;
  sunCycle: boolean;
  windLevel: WindLevel;
  seed: number;
  invertPitch: boolean;
  autoRudder: boolean;
  mouseYoke: boolean;
  muted: boolean;
  hudVisible: boolean;
}

export interface NavBeacon {
  id: string;
  name: string;
  shortName: string;
  bearingDeg: number;
  distanceKm: number;
  elevationFt: number;
}

export type LandingGrade =
  | 'Butter!'
  | 'Smooth'
  | 'Firm'
  | 'Hard Bounce'
  | 'Bush Landing!'
  | 'Gear Collapse'
  | 'Terrain Impact'
  | 'Water Splashdown';

export interface LandingScorecard {
  grade: LandingGrade;
  isCrash: boolean;
  airfieldId: string | null;
  airfieldName: string;
  verticalSpeedFpm: number; // Positive magnitude at touchdown
  centerlineOffsetM: number;
  flarePitchDeg: number;
  bounces: number;
  touchdownSpeedKts: number;
  timestamp: number;
}

export interface HorizonFrame {
  pitchDeg: number;
  rollDeg: number;
  headingDeg: number;
  airspeedKts: number;
  altitudeMslFt: number;
  vsiFpm: number;
  mouseYokeX: number;
  mouseYokeY: number;
  mouseYokeActive: boolean;
  flightPathXDeg: number;
  flightPathYDeg: number;
  inCloudDensity: number;
  cloudMistRgb: [number, number, number];
}

export interface FlightTelemetry {
  aircraftId: AircraftId;
  aircraftName: string;
  aircraftCallsign: string;
  skinId: SkinId;
  gameMode: GameMode;
  difficulty: Difficulty;
  wave: number;
  waveEnemiesLeft: number;
  score: number;
  points: number;
  primaryWeaponName: string;
  secondaryWeaponName: string;
  secondaryCooldownPct: number;
  lockedTargetName: string | null;
  targetMarkers: CombatTargetMarker[];
  squadMarkers: SquadCalloutMarker[];
  combatBanner: string | null;
  incomingWarning: boolean;
  isHelicopter: boolean;
  autoHover: boolean;
  onWater: boolean;
  courseActive: boolean;
  courseName: string;
  courseRingIndex: number;
  courseRingTotal: number;
  courseCombo: number;
  courseElapsedSec: number;
  courseNextRingMarker: CourseRingMarker | null;
  engineState: EngineState;
  engineSpoolPct: number;
  mach: number;
  gLoad: number;
  afterburnerActive: boolean;
  hasRetractableGear: boolean;
  gearDeploy: number;
  gearTarget: 0 | 1;
  gearWarning: boolean;
  hullIntegrity: number;
  inCloudDensity: number;
  cloudTurbulence: number;
  birdStrikeBanner: string | null;
  hangarPhase: HangarPhase;
  runwayMarkers: RunwayScreenMarker[];
  airspeedKts: number;
  groundspeedKts: number;
  altitudeMslFt: number;
  altitudeAglFt: number;
  vsiFpm: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  aoaDeg: number;
  throttlePct: number;
  rpm: number;
  flapsDeg: number;
  flapsStage: FlapsStage;
  braking: boolean;
  onGround: boolean;
  surfaceType: SurfaceType;
  isStalling: boolean;
  terrainWarning: boolean;
  crashed: boolean;
  crashReason: string | null;
  windSpeedKts: number;
  windDirDeg: number;
  cameraMode: CameraMode;
  fps: number;
  worldX: number;
  worldZ: number;
  navBeacons: NavBeacon[];
  scorecard: LandingScorecard | null;
  originShifts: number;
}

export interface ChunkRequest {
  jobId: number;
  cx: number;
  cz: number;
  lod: 0 | 1;
  seed: number;
  foliageDensity: number;
}

export interface ChunkResponse {
  jobId: number;
  cx: number;
  cz: number;
  lod: 0 | 1;
  positions: Float32Array;
  normals: Float32Array;
  waterMask: Float32Array;
  indices: Uint32Array;
  hasWater: boolean;
  waterPositions?: Float32Array;
  waterDepths?: Float32Array;
  waterIndices?: Uint32Array;
  coniferCount: number;
  coniferMatrices: Float32Array;
  coniferColors: Float32Array;
  broadleafCount: number;
  broadleafMatrices: Float32Array;
  broadleafColors: Float32Array;
}

export interface AppVersionManifest {
  version: string;
  releasedAt: string;
  commit: string;
  repo: string;
}

export interface UpdateState {
  currentVersion: string;
  latestVersion: string | null;
  releaseNotesUrl: string | null;
  updateAvailable: boolean;
  checking: boolean;
  lastCheckedAt: number | null;
  error: string | null;
  autoUpdateEnabled: boolean;
  installMode: UpdateInstallMode;
  deferredReason: string | null;
  waitingWorker: boolean;
  canInstallPwa: boolean;
  isStandalonePwa: boolean;
}
