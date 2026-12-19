import * as THREE from 'three';
import type { AircraftId, ExplosionKind } from '../types/sim';

export interface AircraftProfile {
  id: AircraftId;
  name: string;
  shortName: string;
  callsign: string;
  role: string;
  hudTheme: 'bush' | 'fighter' | 'alien';
  powerLabel: string; // 'RPM' | 'N1' | 'FLUX'
  powerUnit: string;  // '' | '%' | '%'
  mass: number;
  wingArea: number;
  wingspan: number;
  oswaldE: number;
  maxThrustN: number;
  afterburnerThrustN: number; // 0 if no afterburner/overdrive
  cd0: number;
  gearDragCd: number;
  critAoaDeg: number;
  stallSpeedMs: number;
  maxSpeedMs: number;
  refQBar: number;
  pitchAuth: number;
  rollAuth: number;
  yawAuth: number;
  hasRetractableGear: boolean;
  antiGravAssist: number; // 0..1 low-speed anti-gravity lift
  explosionKind: Exclude<ExplosionKind, 'water'>;
  gearRestHeight: number;
  gearPoints: readonly THREE.Vector3[];
  strikePoints: readonly THREE.Vector3[];
  chaseDist: number;
  chaseHeight: number;
  cockpitEye: readonly [number, number, number];
  cockpitLook: readonly [number, number, number];
  cockpitFov: number;
  approachSpeedKts: number;
  freeFlightSpeedKts: number;
  freeFlightAltM: number;
  idleRpm: number;
  maxRpm: number;
  maxFov: number;
  speedTag: string;
}

export const AIRCRAFT_ORDER: readonly AircraftId[] = ['bush', 'fighter', 'alien'];

export const AIRCRAFT_PROFILES: Record<AircraftId, AircraftProfile> = {
  bush: {
    id: 'bush',
    name: 'AW-182 Bushcat',
    shortName: 'Bushcat',
    callsign: 'AW-182',
    role: 'STOL Touring Prop',
    hudTheme: 'bush',
    powerLabel: 'RPM',
    powerUnit: '',
    mass: 1050,
    wingArea: 16.2,
    wingspan: 11.0,
    oswaldE: 0.78,
    maxThrustN: 3900,
    afterburnerThrustN: 0,
    cd0: 0.032,
    gearDragCd: 0,
    critAoaDeg: 15.5,
    stallSpeedMs: 23.6,
    maxSpeedMs: 135,
    refQBar: 1450,
    pitchAuth: 1.92,
    rollAuth: 2.55,
    yawAuth: 1.38,
    hasRetractableGear: false,
    antiGravAssist: 0,
    explosionKind: 'standard',
    gearRestHeight: 1.62,
    gearPoints: [
      new THREE.Vector3(0, -1.62, -2.05),
      new THREE.Vector3(-1.32, -1.62, 0.35),
      new THREE.Vector3(1.32, -1.62, 0.35),
    ],
    strikePoints: [
      new THREE.Vector3(-5.5, 0.88, 0.0),
      new THREE.Vector3(5.5, 0.88, 0.0),
      new THREE.Vector3(0.0, -0.45, -3.1),
      new THREE.Vector3(0.0, 0.25, 4.1),
    ],
    chaseDist: 13.8,
    chaseHeight: 3.5,
    cockpitEye: [0, 0.65, 0.04],
    cockpitLook: [0, 0.42, -20.0],
    cockpitFov: 72,
    approachSpeedKts: 68,
    freeFlightSpeedKts: 104,
    freeFlightAltM: 853,
    idleRpm: 680,
    maxRpm: 2700,
    maxFov: 68,
    speedTag: '~120 kt',
  },
  fighter: {
    id: 'fighter',
    name: 'VX-22 RaptorJet',
    shortName: 'RaptorJet',
    callsign: 'VX-22',
    role: 'Supersonic Interceptor',
    hudTheme: 'fighter',
    powerLabel: 'N1',
    powerUnit: '%',
    mass: 11800,
    wingArea: 42.0,
    wingspan: 13.4,
    oswaldE: 0.74,
    maxThrustN: 122000,
    afterburnerThrustN: 205000,
    cd0: 0.017,
    gearDragCd: 0.026,
    critAoaDeg: 24.0,
    stallSpeedMs: 58.0,
    maxSpeedMs: 385,
    refQBar: 9500,
    pitchAuth: 3.15,
    rollAuth: 4.85,
    yawAuth: 1.95,
    hasRetractableGear: true,
    antiGravAssist: 0,
    explosionKind: 'incendiary',
    gearRestHeight: 1.82,
    gearPoints: [
      new THREE.Vector3(0, -1.82, -4.1),
      new THREE.Vector3(-1.85, -1.82, 1.3),
      new THREE.Vector3(1.85, -1.82, 1.3),
    ],
    strikePoints: [
      new THREE.Vector3(-6.7, 0.1, 1.2),
      new THREE.Vector3(6.7, 0.1, 1.2),
      new THREE.Vector3(0.0, -0.35, -7.2),
      new THREE.Vector3(0.0, 0.0, 6.2),
    ],
    chaseDist: 18.2,
    chaseHeight: 4.3,
    cockpitEye: [0, 0.88, -1.95],
    cockpitLook: [0, 0.65, -24.0],
    cockpitFov: 74,
    approachSpeedKts: 142,
    freeFlightSpeedKts: 360,
    freeFlightAltM: 1020,
    idleRpm: 24,
    maxRpm: 104,
    maxFov: 78,
    speedTag: 'Mach 1.1+',
  },
  alien: {
    id: 'alien',
    name: 'X-09 Aetherion',
    shortName: 'Aetherion',
    callsign: 'X-09',
    role: 'Anti-Grav Prototype',
    hudTheme: 'alien',
    powerLabel: 'FLUX',
    powerUnit: '%',
    mass: 6200,
    wingArea: 34.0,
    wingspan: 14.2,
    oswaldE: 0.88,
    maxThrustN: 155000,
    afterburnerThrustN: 215000,
    cd0: 0.012,
    gearDragCd: 0.014,
    critAoaDeg: 38.0,
    stallSpeedMs: 14.0,
    maxSpeedMs: 445,
    refQBar: 11000,
    pitchAuth: 3.6,
    rollAuth: 5.4,
    yawAuth: 2.65,
    hasRetractableGear: true,
    antiGravAssist: 1.0,
    explosionKind: 'sonic',
    gearRestHeight: 1.55,
    gearPoints: [
      new THREE.Vector3(0, -1.55, -3.5),
      new THREE.Vector3(-2.3, -1.55, 1.4),
      new THREE.Vector3(2.3, -1.55, 1.4),
    ],
    strikePoints: [
      new THREE.Vector3(-7.1, 0.25, -0.5),
      new THREE.Vector3(7.1, 0.25, -0.5),
      new THREE.Vector3(0.0, -0.25, -6.5),
      new THREE.Vector3(0.0, 0.15, 5.2),
    ],
    chaseDist: 17.6,
    chaseHeight: 4.1,
    cockpitEye: [0, 0.72, -1.55],
    cockpitLook: [0, 0.52, -24.0],
    cockpitFov: 76,
    approachSpeedKts: 105,
    freeFlightSpeedKts: 430,
    freeFlightAltM: 1120,
    idleRpm: 18,
    maxRpm: 100,
    maxFov: 82,
    speedTag: 'Mach 1.3+',
  },
};
