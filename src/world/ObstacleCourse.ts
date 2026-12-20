import * as THREE from 'three';
import type { CourseCircuitId, CourseRingMarker } from '../types/sim';
import { WATER_LEVEL, WATER_RUNWAYS } from './Airfields';
import { sampleTerrain } from './Noise';

export interface CourseRingDef {
  wx: number;
  wy: number;
  wz: number;
  yawRad: number; // ring normal direction (+Z facing along track)
  radius: number;
}

export interface CourseCircuitMeta {
  id: CourseCircuitId;
  name: string;
  ringCount: number;
  desc: string;
}

export const COURSE_CIRCUITS: readonly CourseCircuitMeta[] = [
  { id: 'valley', name: 'Valley Slalom', ringCount: 14, desc: 'Home valley & winding river loop' },
  { id: 'fjord', name: 'Emerald Fjord Skim', ringCount: 14, desc: 'Low-altitude waterway sprint' },
  { id: 'alpine', name: 'Alpine Peak Gauntlet', ringCount: 16, desc: 'High mountain ridge & lake run' },
];

export interface CourseCallbacks {
  onRingPassed: (ringIndex: number, total: number, combo: number, pointsEarned: number, isFinish: boolean) => void;
  onCourseComplete: (courseName: string, elapsedSec: number, bonusPts: number) => void;
}

interface RingNode {
  def: CourseRingDef;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  normal: THREE.Vector3;
  passed: boolean;
}

export class ObstacleCourse {
  public readonly root = new THREE.Group();
  public active = false;
  public circuitId: CourseCircuitId = 'valley';
  public courseName = 'Valley Slalom';
  public currentIndex = 0;
  public combo = 0;
  public elapsedSec = 0;
  public finished = false;

  private rings: RingNode[] = [];
  private comboWindowSec = 0;
  private prevPx = 0;
  private prevPy = 0;
  private prevPz = 0;
  private hasPrevPos = false;
  private originX = 0;
  private originZ = 0;
  private pulseTime = 0;

  private readonly callbacks: CourseCallbacks;
  private readonly disposables: { dispose: () => void }[] = [];

  constructor(callbacks: CourseCallbacks) {
    this.callbacks = callbacks;
    this.root.visible = false;
  }

  public get totalRings(): number {
    return this.rings.length;
  }

  public buildCircuit(circuitId: CourseCircuitId, seed: number): void {
    this.clearMeshes();
    this.circuitId = circuitId;
    const meta = COURSE_CIRCUITS.find((c) => c.id === circuitId) ?? COURSE_CIRCUITS[0];
    this.courseName = meta.name;

    const defs = this.generateRingDefs(circuitId, seed);
    const torusGeo = new THREE.TorusGeometry(1, 0.065, 10, 32);
    this.disposables.push(torusGeo);

    for (let i = 0; i < defs.length; i++) {
      const d = defs[i];
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.2, 2.2, 2.8),
        transparent: true,
        opacity: 0.4,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(torusGeo, mat);
      mesh.scale.setScalar(d.radius);
      mesh.position.set(d.wx - this.originX, d.wy, d.wz - this.originZ);
      mesh.rotation.y = d.yawRad;
      this.root.add(mesh);

      const normal = new THREE.Vector3(Math.sin(d.yawRad), 0, Math.cos(d.yawRad)).normalize();
      this.rings.push({ def: d, mesh, mat, normal, passed: false });
      this.disposables.push(mat);
    }

    this.currentIndex = 0;
    this.combo = 0;
    this.comboWindowSec = 0;
    this.elapsedSec = 0;
    this.finished = false;
    this.hasPrevPos = false;
    this.refreshRingVisuals();
  }

  private generateRingDefs(circuitId: CourseCircuitId, seed: number): CourseRingDef[] {
    const pts: { x: number; y: number; z: number; r: number }[] = [];

    if (circuitId === 'valley') {
      const count = 14;
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const ang = t * Math.PI * 2;
        const x = Math.cos(ang) * 1450 + 250;
        const z = Math.sin(ang) * 1100 + 380;
        const ground = Math.max(WATER_LEVEL, sampleTerrain(x, z, seed).height);
        const y = ground + 95 + Math.sin(ang * 3) * 45;
        pts.push({ x, y, z, r: 42 });
      }
    } else if (circuitId === 'fjord') {
      const wr = WATER_RUNWAYS[0];
      const count = 14;
      for (let i = 0; i < count; i++) {
        const u = i / (count - 1);
        const x = wr.cx - wr.length * 0.48 + u * wr.length * 0.96;
        const z = wr.cz + Math.sin(u * Math.PI * 3.5) * 85;
        const y = WATER_LEVEL + 42 + Math.sin(u * Math.PI * 2) * 28;
        pts.push({ x, y, z, r: 40 });
      }
    } else {
      // Alpine Peak Gauntlet
      const count = 16;
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const ang = t * Math.PI * 2 - Math.PI * 0.4;
        const x = 1950 + Math.cos(ang) * 2100;
        const z = -1800 + Math.sin(ang) * 1750;
        const ground = Math.max(WATER_LEVEL, sampleTerrain(x, z, seed).height);
        const y = ground + 115 + Math.cos(ang * 4) * 65;
        pts.push({ x, y, z, r: 48 });
      }
    }

    return pts.map((p, idx) => {
      const next = pts[(idx + 1) % pts.length];
      const prev = pts[(idx - 1 + pts.length) % pts.length];
      const dirX = idx === pts.length - 1 ? p.x - prev.x : next.x - p.x;
      const dirZ = idx === pts.length - 1 ? p.z - prev.z : next.z - p.z;
      const yawRad = Math.atan2(dirX, dirZ);
      return { wx: p.x, wy: p.y, wz: p.z, yawRad, radius: p.r };
    });
  }

  public getStartSpawn(): { x: number; y: number; z: number; yawDeg: number } {
    if (this.rings.length === 0) return { x: -450, y: 185, z: 0, yawDeg: 90 };
    const r0 = this.rings[0].def;
    const distBack = 210;
    const sx = r0.wx - Math.sin(r0.yawRad) * distBack;
    const sz = r0.wz - Math.cos(r0.yawRad) * distBack;
    // Aircraft heading: 0° = -Z, 90° = +X => atan2(dx, -dz)
    const dx = r0.wx - sx;
    const dz = r0.wz - sz;
    const yawDeg = (Math.atan2(dx, -dz) * 180) / Math.PI;
    return { x: sx, y: r0.wy + 4, z: sz, yawDeg };
  }

  public setActive(active: boolean, seed: number, circuitId?: CourseCircuitId): void {
    this.active = active;
    this.root.visible = active;
    if (active) {
      this.buildCircuit(circuitId ?? this.circuitId, seed);
    } else {
      this.hasPrevPos = false;
    }
  }

  public resetRun(): void {
    for (const r of this.rings) r.passed = false;
    this.currentIndex = 0;
    this.combo = 0;
    this.comboWindowSec = 0;
    this.elapsedSec = 0;
    this.finished = false;
    this.hasPrevPos = false;
    this.refreshRingVisuals();
  }

  public applyOriginShift(originX: number, originZ: number): void {
    this.originX = originX;
    this.originZ = originZ;
    for (const r of this.rings) {
      r.mesh.position.set(r.def.wx - originX, r.def.wy, r.def.wz - originZ);
    }
  }

  private refreshRingVisuals(): void {
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (r.passed) {
        r.mesh.visible = false;
        continue;
      }
      r.mesh.visible = true;
      const isCurrent = i === this.currentIndex;
      const isNext = i === this.currentIndex + 1;
      const isFinish = i === this.rings.length - 1;
      if (isCurrent) {
        r.mat.color.setRGB(isFinish ? 4.0 : 0.25, isFinish ? 2.9 : 3.6, isFinish ? 0.45 : 2.1);
        r.mat.opacity = 0.96;
      } else if (isNext) {
        r.mat.color.setRGB(0.45, 1.8, 2.8);
        r.mat.opacity = 0.58;
      } else {
        r.mat.color.setRGB(0.35, 1.0, 1.6);
        r.mat.opacity = 0.24;
      }
    }
  }

  public update(dt: number, px: number, py: number, pz: number): void {
    if (!this.active || this.finished || this.rings.length === 0) return;

    this.pulseTime += dt;
    this.elapsedSec += dt;
    if (this.comboWindowSec > 0) {
      this.comboWindowSec -= dt;
      if (this.comboWindowSec <= 0) this.combo = 0;
    }

    const activeRing = this.rings[this.currentIndex];
    if (activeRing) {
      const s = activeRing.def.radius * (1.0 + Math.sin(this.pulseTime * 5.2) * 0.045);
      activeRing.mesh.scale.setScalar(s);

      // Segment-to-ring-plane check + generous direct radius check (zero supersonic tunneling)
      const hitNow = Math.hypot(px - activeRing.def.wx, py - activeRing.def.wy, pz - activeRing.def.wz) <= activeRing.def.radius * 1.18;
      let hitSwept = false;
      if (this.hasPrevPos) {
        const dPrev =
          (this.prevPx - activeRing.def.wx) * activeRing.normal.x +
          (this.prevPy - activeRing.def.wy) * activeRing.normal.y +
          (this.prevPz - activeRing.def.wz) * activeRing.normal.z;
        const dCur =
          (px - activeRing.def.wx) * activeRing.normal.x +
          (py - activeRing.def.wy) * activeRing.normal.y +
          (pz - activeRing.def.wz) * activeRing.normal.z;
        if (dPrev * dCur <= 0 && Math.abs(dPrev - dCur) > 0.001) {
          const frac = Math.max(0, Math.min(1, dPrev / (dPrev - dCur)));
          const ix = this.prevPx + (px - this.prevPx) * frac;
          const iy = this.prevPy + (py - this.prevPy) * frac;
          const iz = this.prevPz + (pz - this.prevPz) * frac;
          if (Math.hypot(ix - activeRing.def.wx, iy - activeRing.def.wy, iz - activeRing.def.wz) <= activeRing.def.radius * 1.22) {
            hitSwept = true;
          }
        }
      }

      if (hitNow || hitSwept) {
        activeRing.passed = true;
        this.combo = Math.min(4, this.combo + 1);
        this.comboWindowSec = 14.0;
        const pts = 50 * this.combo;
        const isFinish = this.currentIndex === this.rings.length - 1;
        this.callbacks.onRingPassed(this.currentIndex + 1, this.rings.length, this.combo, pts, isFinish);
        this.currentIndex++;
        if (isFinish) {
          this.finished = true;
          this.callbacks.onCourseComplete(this.courseName, this.elapsedSec, 400);
        }
        this.refreshRingVisuals();
      }
    }

    this.prevPx = px;
    this.prevPy = py;
    this.prevPz = pz;
    this.hasPrevPos = true;
  }

  public getNextRingMarker(
    camera: THREE.PerspectiveCamera,
    px: number,
    py: number,
    pz: number,
    originX: number,
    originZ: number
  ): CourseRingMarker | null {
    if (!this.active || this.finished || this.currentIndex >= this.rings.length) return null;
    const r = this.rings[this.currentIndex];
    const distKm = Math.hypot(r.def.wx - px, r.def.wy - py, r.def.wz - pz) / 1000;
    const proj = new THREE.Vector3(r.def.wx - originX, r.def.wy, r.def.wz - originZ).project(camera);
    const behind = proj.z > 1;
    let nx = behind ? -proj.x : proj.x;
    let ny = behind ? -proj.y : proj.y;
    const onScreen = !behind && Math.abs(nx) <= 0.90 && Math.abs(ny) <= 0.85;
    let edgeAngleDeg = 0;
    if (!onScreen) {
      const len = Math.max(0.001, Math.hypot(nx, ny));
      nx = (nx / len) * 0.85;
      ny = (ny / len) * 0.78;
      edgeAngleDeg = (Math.atan2(-ny, nx) * 180) / Math.PI;
    }
    return {
      index: this.currentIndex + 1,
      total: this.rings.length,
      xPct: (nx * 0.5 + 0.5) * 100,
      yPct: (-ny * 0.5 + 0.5) * 100,
      onScreen,
      distanceKm: distKm,
      edgeAngleDeg,
      isFinish: this.currentIndex === this.rings.length - 1,
    };
  }

  private clearMeshes(): void {
    for (const r of this.rings) {
      this.root.remove(r.mesh);
      r.mat.dispose();
    }
    this.rings = [];
  }

  public dispose(): void {
    this.clearMeshes();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
