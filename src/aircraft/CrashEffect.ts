import * as THREE from 'three';
import type { CrashEvent, ExplosionKind } from '../types/sim';
import { sampleGroundSurface } from '../world/Noise';

interface PlumeParticle {
  active: boolean;
  wx: number;
  wy: number;
  wz: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  kind: 'fire' | 'smoke' | 'plasma' | 'water' | 'damage';
}

interface DebrisParticle {
  active: boolean;
  wx: number;
  wy: number;
  wz: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  age: number;
  life: number;
  scale: number;
  isFeather: boolean;
  color: THREE.Color;
}

const MAX_PLUMES = 160;
const MAX_DEBRIS = 96;

export class CrashEffect {
  public readonly root = new THREE.Group();

  private readonly coreMeshes: THREE.Mesh[] = [];
  private readonly coreMats: THREE.MeshBasicMaterial[] = [];
  private readonly shockRingA: THREE.Mesh;
  private readonly shockRingB: THREE.Mesh;
  private readonly shockDome: THREE.Mesh;
  private readonly ringAMat: THREE.MeshBasicMaterial;
  private readonly ringBMat: THREE.MeshBasicMaterial;
  private readonly domeMat: THREE.MeshBasicMaterial;

  private readonly plumeInst: THREE.InstancedMesh;
  private readonly debrisInst: THREE.InstancedMesh;
  private readonly plumes: PlumeParticle[] = [];
  private readonly debris: DebrisParticle[] = [];

  private active = false;
  private kind: ExplosionKind = 'standard';
  private center = { x: 0, y: 0, z: 0 };
  private elapsed = 0;
  private smokeTimer = 0;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();

  constructor() {
    // 3 layered HDR explosion core spheres (supports staggered multi-wave incendiary blasts!)
    const coreGeo = new THREE.SphereGeometry(1, 20, 14);
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(4.5, 2.2, 0.5),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(coreGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.coreMeshes.push(mesh);
      this.coreMats.push(mat);
    }

    // Dual expanding shockwave rings
    const ringGeo = new THREE.TorusGeometry(1, 0.08, 8, 36);
    ringGeo.rotateX(Math.PI / 2);
    this.ringAMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(3.6, 2.0, 0.8),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    });
    this.ringBMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 0.6, 3.8),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    });
    this.shockRingA = new THREE.Mesh(ringGeo, this.ringAMat);
    this.shockRingB = new THREE.Mesh(ringGeo, this.ringBMat);
    this.shockRingA.visible = false;
    this.shockRingB.visible = false;
    this.root.add(this.shockRingA, this.shockRingB);

    // Expanding translucent shockwave dome (alien sonic blast & incendiary pressure wave)
    const domeGeo = new THREE.SphereGeometry(1, 24, 16);
    this.domeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.3, 2.8, 4.0),
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.shockDome = new THREE.Mesh(domeGeo, this.domeMat);
    this.shockDome.visible = false;
    this.root.add(this.shockDome);

    // Instanced fire / smoke / plasma / water spray / damage smoke plumes
    const pGeo = new THREE.IcosahedronGeometry(1, 1);
    const pMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.plumeInst = new THREE.InstancedMesh(pGeo, pMat, MAX_PLUMES);
    this.plumeInst.frustumCulled = false;
    this.plumeInst.count = 0;
    this.root.add(this.plumeInst);

    // Instanced ballistic debris shards & bird feathers
    const dGeo = new THREE.BoxGeometry(1, 0.25, 0.55);
    const dMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.55,
      metalness: 0.3,
    });
    this.debrisInst = new THREE.InstancedMesh(dGeo, dMat, MAX_DEBRIS);
    this.debrisInst.frustumCulled = false;
    this.debrisInst.count = 0;
    this.root.add(this.debrisInst);

    for (let i = 0; i < MAX_PLUMES; i++) {
      this.plumes.push({
        active: false, wx: 0, wy: 0, wz: 0, vx: 0, vy: 0, vz: 0,
        age: 0, life: 1, startScale: 1, endScale: 4, kind: 'smoke',
      });
    }
    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debris.push({
        active: false, wx: 0, wy: 0, wz: 0, vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, vrz: 0,
        age: 0, life: 2, scale: 0.5, isFeather: false, color: new THREE.Color(0.2, 0.2, 0.2),
      });
    }
  }

  private spawnPlume(p: Omit<PlumeParticle, 'active' | 'age'>): void {
    const slot = this.plumes.find((x) => !x.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.wx = p.wx;
    slot.wy = p.wy;
    slot.wz = p.wz;
    slot.vx = p.vx;
    slot.vy = p.vy;
    slot.vz = p.vz;
    slot.life = p.life;
    slot.startScale = p.startScale;
    slot.endScale = p.endScale;
    slot.kind = p.kind;
  }

  private spawnDebris(d: Omit<DebrisParticle, 'active' | 'age'>): void {
    const slot = this.debris.find((x) => !x.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    Object.assign(slot, d);
  }

  public triggerExplosion(ev: CrashEvent): void {
    this.active = true;
    this.kind = ev.kind;
    this.center = { x: ev.worldX, y: ev.worldY, z: ev.worldZ };
    this.elapsed = 0;

    // Configure core & ring colors per unique aircraft explosion type
    if (ev.kind === 'incendiary') {
      this.coreMats[0].color.setRGB(4.8, 2.8, 0.8);
      this.coreMats[1].color.setRGB(4.2, 1.35, 0.25);
      this.coreMats[2].color.setRGB(3.6, 0.75, 0.15);
      this.ringAMat.color.setRGB(4.0, 1.6, 0.4);
      this.ringBMat.color.setRGB(3.2, 0.8, 0.2);
      this.domeMat.color.setRGB(3.5, 1.4, 0.35);
    } else if (ev.kind === 'sonic') {
      this.coreMats[0].color.setRGB(0.6, 3.6, 4.8);
      this.coreMats[1].color.setRGB(3.0, 0.6, 4.6);
      this.coreMats[2].color.setRGB(0.4, 2.4, 4.2);
      this.ringAMat.color.setRGB(0.35, 3.4, 4.8);
      this.ringBMat.color.setRGB(3.2, 0.55, 4.8);
      this.domeMat.color.setRGB(0.35, 2.6, 4.4);
    } else if (ev.kind === 'water') {
      this.coreMats[0].color.setRGB(1.4, 1.8, 2.0);
      this.ringAMat.color.setRGB(1.5, 1.9, 2.1);
      this.ringBMat.color.setRGB(1.2, 1.7, 2.0);
      this.domeMat.color.setRGB(0.9, 1.4, 1.6);
    } else {
      // Standard Bushcat crash explosion
      this.coreMats[0].color.setRGB(4.2, 2.1, 0.45);
      this.coreMats[1].color.setRGB(3.4, 1.1, 0.22);
      this.ringAMat.color.setRGB(3.0, 1.5, 0.5);
      this.domeMat.color.setRGB(2.6, 1.4, 0.6);
    }

    const plumeCount = ev.kind === 'incendiary' ? 120 : ev.kind === 'sonic' ? 88 : ev.kind === 'water' ? 85 : 68;
    const speedScale = ev.kind === 'incendiary' ? 1.65 : ev.kind === 'sonic' ? 1.85 : ev.kind === 'water' ? 1.25 : 1.0;

    for (let i = 0; i < plumeCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rSpd = (4 + Math.random() * 24) * speedScale;
      const upSpd = ev.kind === 'water' ? 18 + Math.random() * 44 : (8 + Math.random() * 28) * speedScale;
      const pKind: PlumeParticle['kind'] =
        ev.kind === 'water'
          ? 'water'
          : ev.kind === 'sonic'
            ? i % 2 === 0 ? 'plasma' : 'smoke'
            : i < plumeCount * 0.52 ? 'fire' : 'smoke';

      this.spawnPlume({
        wx: ev.worldX + (Math.random() - 0.5) * 4,
        wy: ev.worldY + (Math.random() * 2),
        wz: ev.worldZ + (Math.random() - 0.5) * 4,
        vx: Math.cos(ang) * rSpd + ev.vx * 0.12,
        vy: upSpd,
        vz: Math.sin(ang) * rSpd + ev.vz * 0.12,
        life: pKind === 'smoke' ? 4.5 + Math.random() * 3.5 : 1.8 + Math.random() * 2.2,
        startScale: ev.kind === 'incendiary' ? 3.2 + Math.random() * 3.0 : 1.8 + Math.random() * 2.0,
        endScale: ev.kind === 'incendiary' ? 18 + Math.random() * 14 : ev.kind === 'sonic' ? 14 + Math.random() * 10 : 9 + Math.random() * 7,
        kind: pKind,
      });
    }

    const debrisCount = ev.kind === 'incendiary' ? 72 : ev.kind === 'sonic' ? 54 : 38;
    for (let i = 0; i < debrisCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rSpd = (12 + Math.random() * 42) * speedScale;
      const col =
        ev.kind === 'sonic'
          ? i % 2 === 0 ? new THREE.Color(0.3, 2.2, 3.2) : new THREE.Color(0.08, 0.1, 0.16)
          : ev.kind === 'water'
            ? new THREE.Color(0.7, 0.9, 0.95)
            : i % 3 === 0 ? new THREE.Color(2.4, 0.85, 0.2) : new THREE.Color(0.18, 0.2, 0.24);
      this.spawnDebris({
        wx: ev.worldX,
        wy: ev.worldY + 1.0,
        wz: ev.worldZ,
        vx: Math.cos(ang) * rSpd + ev.vx * 0.2,
        vy: 10 + Math.random() * 34,
        vz: Math.sin(ang) * rSpd + ev.vz * 0.2,
        rx: Math.random() * 6,
        ry: Math.random() * 6,
        rz: Math.random() * 6,
        vrx: (Math.random() - 0.5) * 14,
        vry: (Math.random() - 0.5) * 14,
        vrz: (Math.random() - 0.5) * 14,
        life: 3.5 + Math.random() * 2.5,
        scale: ev.kind === 'water' ? 0.55 + Math.random() * 0.65 : 0.45 + Math.random() * 1.15,
        isFeather: false,
        color: col,
      });
    }
  }

  public triggerBirdStrike(wx: number, wy: number, wz: number): void {
    for (let i = 0; i < 18; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 14;
      this.spawnDebris({
        wx,
        wy,
        wz,
        vx: Math.cos(ang) * spd,
        vy: 2 + Math.random() * 8,
        vz: Math.sin(ang) * spd,
        rx: Math.random() * 6,
        ry: Math.random() * 6,
        rz: Math.random() * 6,
        vrx: (Math.random() - 0.5) * 10,
        vry: (Math.random() - 0.5) * 10,
        vrz: (Math.random() - 0.5) * 10,
        life: 1.8 + Math.random() * 1.2,
        scale: 0.35 + Math.random() * 0.35,
        isFeather: true,
        color: i % 2 === 0 ? new THREE.Color(0.88, 0.86, 0.82) : new THREE.Color(0.32, 0.24, 0.18),
      });
    }
  }

  public emitDamageSmoke(dt: number, wx: number, wy: number, wz: number): void {
    this.smokeTimer -= dt;
    if (this.smokeTimer > 0) return;
    this.smokeTimer = 0.08;
    this.spawnPlume({
      wx: wx + (Math.random() - 0.5) * 0.6,
      wy: wy + (Math.random() - 0.5) * 0.6,
      wz: wz + (Math.random() - 0.5) * 0.6,
      vx: (Math.random() - 0.5) * 1.8,
      vy: 1.5 + Math.random() * 2.5,
      vz: (Math.random() - 0.5) * 1.8,
      life: 2.2 + Math.random() * 1.1,
      startScale: 0.9,
      endScale: 5.2,
      kind: 'damage',
    });
  }

  public reset(): void {
    this.active = false;
    this.elapsed = 0;
    for (const m of this.coreMeshes) m.visible = false;
    this.shockRingA.visible = false;
    this.shockRingB.visible = false;
    this.shockDome.visible = false;
    for (const p of this.plumes) p.active = false;
    for (const d of this.debris) d.active = false;
    this.plumeInst.count = 0;
    this.debrisInst.count = 0;
  }

  public applyOriginShift(_originX: number, _originZ: number): void {
    // Particles live in Float64 world coords; render offset is applied every frame in update().
  }

  public update(
    dt: number,
    windX: number,
    windZ: number,
    originX: number,
    originZ: number,
    seed: number
  ): void {
    if (this.active) {
      this.elapsed += dt;
      const cx = this.center.x - originX;
      const cy = this.center.y;
      const cz = this.center.z - originZ;

      // Animate core flash spheres
      if (this.kind === 'incendiary') {
        const offsets: [number, number, number, number][] = [
          [0, 0, 0, 0.0],
          [8, 3, -5, 0.22],
          [-7, 4, 6, 0.48],
        ];
        for (let i = 0; i < 3; i++) {
          const t = this.elapsed - offsets[i][3];
          if (t >= 0 && t < 1.35) {
            this.coreMeshes[i].visible = true;
            this.coreMeshes[i].position.set(cx + offsets[i][0], cy + offsets[i][1], cz + offsets[i][2]);
            const s = 4 + Math.pow(t, 0.55) * 34;
            this.coreMeshes[i].scale.setScalar(s);
            this.coreMats[i].opacity = Math.max(0, 1 - t / 1.35) * 0.9;
          } else {
            this.coreMeshes[i].visible = false;
          }
        }
      } else if (this.kind === 'sonic') {
        // Brief dramatic implosion pinch (0..0.18s) -> massive cyan-violet shockwave burst!
        const t = this.elapsed;
        if (t < 0.18) {
          this.coreMeshes[0].visible = true;
          this.coreMeshes[0].position.set(cx, cy, cz);
          this.coreMeshes[0].scale.setScalar(Math.max(0.4, 9 * (1 - t / 0.18)));
          this.coreMats[0].opacity = 0.95;
          this.coreMeshes[1].visible = false;
        } else if (t < 1.6) {
          const bt = t - 0.18;
          this.coreMeshes[0].visible = true;
          this.coreMeshes[0].position.set(cx, cy, cz);
          this.coreMeshes[0].scale.setScalar(2 + Math.pow(bt, 0.48) * 52);
          this.coreMats[0].opacity = Math.max(0, 0.9 - bt / 1.42);
          this.coreMeshes[1].visible = true;
          this.coreMeshes[1].position.set(cx, cy, cz);
          this.coreMeshes[1].scale.setScalar(1 + Math.pow(bt, 0.55) * 38);
          this.coreMats[1].opacity = Math.max(0, 0.75 - bt / 1.2);
        } else {
          this.coreMeshes[0].visible = false;
          this.coreMeshes[1].visible = false;
        }
        this.coreMeshes[2].visible = false;
      } else {
        const t = this.elapsed;
        if (t < 0.85) {
          this.coreMeshes[0].visible = true;
          this.coreMeshes[0].position.set(cx, cy, cz);
          this.coreMeshes[0].scale.setScalar(2.5 + Math.pow(t, 0.55) * (this.kind === 'water' ? 16 : 22));
          this.coreMats[0].opacity = Math.max(0, 0.88 - t / 0.85);
        } else {
          this.coreMeshes[0].visible = false;
        }
        this.coreMeshes[1].visible = false;
        this.coreMeshes[2].visible = false;
      }

      // Shockwave rings
      const maxRing = this.kind === 'sonic' ? 135 : this.kind === 'incendiary' ? 72 : this.kind === 'water' ? 48 : 34;
      const ringDur = this.kind === 'sonic' ? 1.55 : this.kind === 'incendiary' ? 1.15 : 1.0;
      const rt = this.elapsed - (this.kind === 'sonic' ? 0.18 : 0.0);
      if (rt >= 0 && rt < ringDur) {
        const frac = rt / ringDur;
        this.shockRingA.visible = true;
        this.shockRingA.position.set(cx, cy + 0.6, cz);
        this.shockRingA.scale.setScalar(2 + frac * maxRing);
        this.ringAMat.opacity = (1 - frac) * (1 - frac) * 0.92;
      } else {
        this.shockRingA.visible = false;
      }

      if ((this.kind === 'sonic' || this.kind === 'incendiary' || this.kind === 'water') && rt >= 0.14 && rt < ringDur + 0.25) {
        const frac2 = (rt - 0.14) / (ringDur + 0.11);
        this.shockRingB.visible = true;
        this.shockRingB.position.set(cx, cy + 1.2, cz);
        this.shockRingB.scale.setScalar(2 + frac2 * maxRing * 0.85);
        this.ringBMat.opacity = (1 - frac2) * 0.78;
      } else {
        this.shockRingB.visible = false;
      }

      // Translucent shockwave dome
      if (rt >= 0 && rt < ringDur * 0.9) {
        const dFrac = rt / (ringDur * 0.9);
        this.shockDome.visible = true;
        this.shockDome.position.set(cx, cy, cz);
        this.shockDome.scale.setScalar(2 + dFrac * (this.kind === 'sonic' ? 120 : this.kind === 'incendiary' ? 58 : 24));
        this.domeMat.opacity = (1 - dFrac) * (this.kind === 'sonic' ? 0.34 : 0.18);
      } else {
        this.shockDome.visible = false;
      }
    }

    // Update instanced plume particles
    let pCount = 0;
    for (let i = 0; i < this.plumes.length; i++) {
      const p = this.plumes[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      const f = p.age / p.life;
      if (p.kind === 'water') {
        p.vy -= 26 * dt;
      } else {
        p.vy += (p.kind === 'fire' ? 6.5 : 3.2) * dt;
      }
      p.vx *= Math.max(0, 1 - dt * 1.4);
      p.vz *= Math.max(0, 1 - dt * 1.4);
      p.wx += (p.vx + windX * 0.65) * dt;
      p.wy += p.vy * dt;
      p.wz += (p.vz + windZ * 0.65) * dt;

      const s = p.startScale + (p.endScale - p.startScale) * Math.pow(f, 0.7);
      this.tmpPos.set(p.wx - originX, p.wy, p.wz - originZ);
      this.tmpQuat.identity();
      this.tmpScale.setScalar(s * (1 - f * 0.25));
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.plumeInst.setMatrixAt(pCount, this.tmpMat);

      if (p.kind === 'fire') {
        if (f < 0.28) this.tmpColor.setRGB(1.0, 0.85 - f, 0.25);
        else if (f < 0.55) this.tmpColor.setRGB(0.85, 0.28, 0.05);
        else this.tmpColor.setRGB(0.14, 0.13, 0.13);
      } else if (p.kind === 'plasma') {
        if (f < 0.35) this.tmpColor.setRGB(0.2, 0.9, 1.0);
        else if (f < 0.65) this.tmpColor.setRGB(0.65, 0.2, 0.95);
        else this.tmpColor.setRGB(0.12, 0.1, 0.2);
      } else if (p.kind === 'water') {
        this.tmpColor.setRGB(0.68 + (1 - f) * 0.28, 0.82 + (1 - f) * 0.16, 0.88 + (1 - f) * 0.1);
      } else if (p.kind === 'damage') {
        this.tmpColor.setRGB(0.14, 0.13, 0.14);
      } else {
        this.tmpColor.setRGB(0.11, 0.11, 0.12);
      }

      this.plumeInst.setColorAt(pCount, this.tmpColor);
      pCount++;
    }
    this.plumeInst.count = pCount;
    if (pCount > 0) {
      this.plumeInst.instanceMatrix.needsUpdate = true;
      if (this.plumeInst.instanceColor) this.plumeInst.instanceColor.needsUpdate = true;
    }

    // Update instanced ballistic debris shards & feathers
    let dCount = 0;
    for (let i = 0; i < this.debris.length; i++) {
      const d = this.debris[i];
      if (!d.active) continue;
      d.age += dt;
      if (d.age >= d.life) {
        d.active = false;
        continue;
      }
      d.vy -= (d.isFeather ? 5.5 : 21.0) * dt;
      d.wx += (d.vx + (d.isFeather ? windX * 0.8 : 0)) * dt;
      d.wy += d.vy * dt;
      d.wz += (d.vz + (d.isFeather ? windZ * 0.8 : 0)) * dt;
      d.rx += d.vrx * dt;
      d.ry += d.vry * dt;
      d.rz += d.vrz * dt;

      const groundY = sampleGroundSurface(d.wx, d.wz, seed).height + 0.15;
      if (d.wy < groundY) {
        d.wy = groundY;
        d.vy = Math.abs(d.vy) * 0.35;
        d.vx *= 0.62;
        d.vz *= 0.62;
      }

      this.tmpPos.set(d.wx - originX, d.wy, d.wz - originZ);
      this.tmpEuler.set(d.rx, d.ry, d.rz);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      const shrink = 1 - Math.max(0, (d.age / d.life - 0.7) / 0.3);
      this.tmpScale.setScalar(d.scale * shrink);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.debrisInst.setMatrixAt(dCount, this.tmpMat);
      this.debrisInst.setColorAt(dCount, d.color);
      dCount++;
    }
    this.debrisInst.count = dCount;
    if (dCount > 0) {
      this.debrisInst.instanceMatrix.needsUpdate = true;
      if (this.debrisInst.instanceColor) this.debrisInst.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.coreMeshes[0].geometry.dispose();
    for (const m of this.coreMats) m.dispose();
    this.shockRingA.geometry.dispose();
    this.ringAMat.dispose();
    this.ringBMat.dispose();
    this.shockDome.geometry.dispose();
    this.domeMat.dispose();
    this.plumeInst.geometry.dispose();
    (this.plumeInst.material as THREE.Material).dispose();
    this.debrisInst.geometry.dispose();
    (this.debrisInst.material as THREE.Material).dispose();
  }
}
