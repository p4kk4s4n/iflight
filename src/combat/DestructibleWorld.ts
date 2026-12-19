import * as THREE from 'three';
import type { ExplosionKind } from '../types/sim';
import { sampleTerrain } from '../world/Noise';

export type BuildingKind = 'radar' | 'fuel' | 'tower' | 'bunker' | 'aa';

export interface DestructibleBuilding {
  id: string;
  label: string;
  kind: BuildingKind;
  wx: number;
  wy: number;
  wz: number;
  radius: number;
  height: number;
  hp: number;
  maxHp: number;
  points: number;
  destroyed: boolean;
  aaCooldown: number;
  intactMesh: THREE.Group;
  rubbleMesh: THREE.Group;
}

interface ComplexDef {
  id: string;
  name: string;
  cx: number;
  cz: number;
  items: { kind: BuildingKind; dx: number; dz: number; label: string }[];
}

const COMPLEXES: readonly ComplexDef[] = [
  {
    id: 'radar_alpha',
    name: 'Valley Radar Outpost',
    cx: 1750,
    cz: -520,
    items: [
      { kind: 'radar', dx: 0, dz: 0, label: 'Radar Dome' },
      { kind: 'bunker', dx: -48, dz: 28, label: 'Control Bunker' },
      { kind: 'tower', dx: 52, dz: -20, label: 'Comms Mast' },
      { kind: 'aa', dx: 22, dz: 56, label: 'AA Site Alpha' },
    ],
  },
  {
    id: 'fuel_bravo',
    name: 'River Fuel Depot',
    cx: 1620,
    cz: 1180,
    items: [
      { kind: 'fuel', dx: 0, dz: 0, label: 'Fuel Silo A' },
      { kind: 'fuel', dx: 34, dz: 8, label: 'Fuel Silo B' },
      { kind: 'fuel', dx: -32, dz: -12, label: 'Fuel Silo C' },
      { kind: 'bunker', dx: 18, dz: -46, label: 'Depot Ops' },
      { kind: 'aa', dx: -42, dz: 48, label: 'AA Site Bravo' },
    ],
  },
  {
    id: 'relay_charlie',
    name: 'Alpine Ridge Relay',
    cx: 2150,
    cz: -2350,
    items: [
      { kind: 'tower', dx: 0, dz: 0, label: 'Relay Tower' },
      { kind: 'radar', dx: 44, dz: 22, label: 'Dish Dome' },
      { kind: 'bunker', dx: -40, dz: -24, label: 'Relay Bunker' },
      { kind: 'aa', dx: -8, dz: 46, label: 'AA Site Charlie' },
    ],
  },
  {
    id: 'canyon_delta',
    name: 'Highland Bunker Base',
    cx: -2350,
    cz: 1850,
    items: [
      { kind: 'bunker', dx: 0, dz: 0, label: 'Command Bunker' },
      { kind: 'fuel', dx: 42, dz: -26, label: 'Fuel Tank' },
      { kind: 'radar', dx: -46, dz: 18, label: 'Warning Radar' },
      { kind: 'aa', dx: 24, dz: 46, label: 'AA Site Delta' },
    ],
  },
];

export interface BuildingDestroyedInfo {
  id: string;
  label: string;
  wx: number;
  wy: number;
  wz: number;
  points: number;
  explosionKind: ExplosionKind;
  chainRadius: number;
}

export class DestructibleWorld {
  public readonly root = new THREE.Group();
  public buildings: DestructibleBuilding[] = [];
  private originX = 0;
  private originZ = 0;
  private seed: number;
  private readonly disposables: { dispose: () => void }[] = [];

  constructor(seed: number) {
    this.seed = seed;
    this.rebuild(seed);
  }

  public rebuild(seed: number): void {
    this.seed = seed;
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    this.buildings = [];

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.85 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.35 });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45 });
    const fuelMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.48, metalness: 0.25 });
    const bandMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 });
    const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x26211e, roughness: 0.96 });
    const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.35, 0.25), toneMapped: false });
    this.disposables.push(concreteMat, darkMat, domeMat, fuelMat, bandMat, rubbleMat, beaconMat);

    for (const cpx of COMPLEXES) {
      cpx.items.forEach((it, idx) => {
        const wx = cpx.cx + it.dx;
        const wz = cpx.cz + it.dz;
        const tH = Math.max(4, sampleTerrain(wx, wz, seed).height);

        const intact = new THREE.Group();
        const rubble = new THREE.Group();
        rubble.visible = false;

        let maxHp = 100;
        let radius = 14;
        let height = 16;
        let points = 200;

        if (it.kind === 'radar') {
          maxHp = 95; radius = 14; height = 22; points = 250;
          const base = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 9.5, 11, 10), concreteMat);
          base.position.y = 5.5;
          base.castShadow = true;
          const dome = new THREE.Mesh(new THREE.SphereGeometry(9.2, 14, 10), domeMat);
          dome.position.y = 14.5;
          dome.castShadow = true;
          const topLight = new THREE.Mesh(new THREE.SphereGeometry(0.9, 6, 5), beaconMat);
          topLight.position.y = 24;
          intact.add(base, dome, topLight);
          this.disposables.push(base.geometry, dome.geometry, topLight.geometry);
        } else if (it.kind === 'fuel') {
          maxHp = 70; radius = 12; height = 15; points = 220;
          const tank = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.2, 13.5, 14), fuelMat);
          tank.position.y = 6.75;
          tank.castShadow = true;
          const band = new THREE.Mesh(new THREE.CylinderGeometry(7.4, 7.4, 2.2, 14), bandMat);
          band.position.y = 8.0;
          intact.add(tank, band);
          this.disposables.push(tank.geometry, band.geometry);
        } else if (it.kind === 'tower') {
          maxHp = 85; radius = 10; height = 38; points = 280;
          const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 3.8, 36, 6), darkMat);
          mast.position.y = 18;
          mast.castShadow = true;
          const dish = new THREE.Mesh(new THREE.BoxGeometry(8, 2.5, 2.5), bandMat);
          dish.position.y = 29;
          const tip = new THREE.Mesh(new THREE.SphereGeometry(1.2, 6, 5), beaconMat);
          tip.position.y = 37;
          intact.add(mast, dish, tip);
          this.disposables.push(mast.geometry, dish.geometry, tip.geometry);
        } else if (it.kind === 'aa') {
          maxHp = 80; radius = 11; height = 12; points = 320;
          const pad = new THREE.Mesh(new THREE.BoxGeometry(11, 3.2, 11), concreteMat);
          pad.position.y = 1.6;
          const turret = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 4.2, 8), darkMat);
          turret.position.y = 5.2;
          const barrel = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 9.5), darkMat);
          barrel.position.set(0, 7.4, -2.5);
          barrel.rotation.x = 0.55;
          const light = new THREE.Mesh(new THREE.SphereGeometry(0.95, 6, 5), beaconMat);
          light.position.y = 8.8;
          intact.add(pad, turret, barrel, light);
          this.disposables.push(pad.geometry, turret.geometry, barrel.geometry, light.geometry);
        } else {
          // Reinforced bunker
          maxHp = 150; radius = 16; height = 10; points = 300;
          const box = new THREE.Mesh(new THREE.BoxGeometry(22, 8.5, 16), concreteMat);
          box.position.y = 4.25;
          box.castShadow = true;
          const roof = new THREE.Mesh(new THREE.BoxGeometry(24, 1.8, 18), darkMat);
          roof.position.y = 9.0;
          intact.add(box, roof);
          this.disposables.push(box.geometry, roof.geometry);
        }

        // Charred rubble pile shown upon destruction
        const rBase = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.72, radius * 1.0, 2.2, 7), rubbleMat);
        rBase.position.y = 1.0;
        const rChunk = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.65, 2.8, radius * 0.45), rubbleMat);
        rChunk.position.set(2, 1.8, -1);
        rChunk.rotation.set(0.2, 0.7, 0.3);
        rubble.add(rBase, rChunk);
        this.disposables.push(rBase.geometry, rChunk.geometry);

        const holder = new THREE.Group();
        holder.position.set(wx - this.originX, tH - 0.5, wz - this.originZ);
        holder.add(intact, rubble);
        this.root.add(holder);

        this.buildings.push({
          id: `${cpx.id}_${idx}`,
          label: it.label,
          kind: it.kind,
          wx,
          wy: tH,
          wz,
          radius,
          height,
          hp: maxHp,
          maxHp,
          points,
          destroyed: false,
          aaCooldown: 1.5 + Math.random() * 2.0,
          intactMesh: intact,
          rubbleMesh: rubble,
        });
      });
    }
  }

  public resetAll(): void {
    for (const b of this.buildings) {
      b.hp = b.maxHp;
      b.destroyed = false;
      b.intactMesh.visible = true;
      b.rubbleMesh.visible = false;
      b.aaCooldown = 1.5 + Math.random() * 2.0;
    }
  }

  public applyOriginShift(originX: number, originZ: number): void {
    this.originX = originX;
    this.originZ = originZ;
    for (const b of this.buildings) {
      const parent = b.intactMesh.parent;
      if (parent) parent.position.set(b.wx - originX, b.wy - 0.5, b.wz - originZ);
    }
  }

  public applyDamage(id: string, dmg: number): BuildingDestroyedInfo | null {
    const b = this.buildings.find((x) => x.id === id);
    if (!b || b.destroyed) return null;
    b.hp = Math.max(0, b.hp - dmg);
    if (b.hp <= 0) {
      b.destroyed = true;
      b.intactMesh.visible = false;
      b.rubbleMesh.visible = true;
      return {
        id: b.id,
        label: b.label,
        wx: b.wx,
        wy: b.wy + b.height * 0.45,
        wz: b.wz,
        points: b.points,
        explosionKind: b.kind === 'fuel' ? 'incendiary' : 'standard',
        chainRadius: b.kind === 'fuel' ? 46 : 0,
      };
    }
    return null;
  }

  public getSeed(): number {
    return this.seed;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
