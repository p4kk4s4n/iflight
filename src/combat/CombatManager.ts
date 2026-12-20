import * as THREE from 'three';
import type {
  AircraftId,
  CombatTargetMarker,
  CrashEvent,
  Difficulty,
  GameMode,
  SkinId,
  SquadCalloutMarker,
} from '../types/sim';
import { AircraftMesh } from '../aircraft/AircraftMesh';
import type { FlightPhysics } from '../aircraft/FlightPhysics';
import { sampleTerrain } from '../world/Noise';
import type { DestructibleWorld } from './DestructibleWorld';
import { PRIMARY_WEAPONS, getSecondaryWeapon, type WeaponDef } from './Weapons';

interface Projectile {
  active: boolean;
  wx: number;
  wy: number;
  wz: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  damage: number;
  splashRadius: number;
  gravity: number;
  homing: boolean;
  targetId: string | null;
  fromEnemy: boolean;
  fromPlayer: boolean;
  weaponKind: WeaponDef['kind'];
  color: THREE.Color;
  scale: number;
}

interface BeamFx {
  line: THREE.Line;
  mat: THREE.LineBasicMaterial;
  life: number;
  maxLife: number;
}

interface EnemyPlane {
  id: string;
  label: string;
  aircraftId: AircraftId;
  mesh: AircraftMesh;
  wx: number;
  wy: number;
  wz: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  maxHp: number;
  fireCooldown: number;
  turnPhase: number;
  alive: boolean;
}

interface AiWingman {
  id: string;
  callsign: string;
  aircraftId: AircraftId;
  skinId: SkinId;
  mesh: AircraftMesh;
  wx: number;
  wy: number;
  wz: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  fireCooldown: number;
  pingText: string | null;
  pingTimer: number;
}

export interface CombatCallbacks {
  onExplosion: (ev: CrashEvent) => void;
  onPointsEarned: (pts: number, reason: string) => void;
  onHitConfirm: () => void;
  onWeaponFire: (weaponId: string) => void;
  onPlayerDamaged: (dmg: number, source: string) => void;
  onWaveCleared: (wave: number, bonusPts: number) => void;
  onTargetLockChanged: (lockedName: string | null) => void;
  onBombBayOpen?: () => void;
}

const MAX_PROJECTILES = 180;
const WINGMAN_NAMES = ['VIPER-2', 'APEX-3', 'NOVA-4'] as const;
const WINGMAN_SKINS: SkinId[] = ['crimson', 'arctic', 'nordic'];

export class CombatManager {
  public readonly root = new THREE.Group();
  public gameMode: GameMode = 'free';
  public difficulty: Difficulty = 'veteran';
  public wave = 0;
  public score = 0;
  public lockedTargetId: string | null = null;
  public lockedTargetName: string | null = null;
  public combatBanner: string | null = null;
  public incomingWarning = false;

  public primaryCooldown = 0;
  public secondaryCooldown = 0;
  public secondaryMaxCooldown = 2.2;

  private readonly world: DestructibleWorld;
  private readonly callbacks: CombatCallbacks;
  private readonly projInst: THREE.InstancedMesh;
  private readonly projectiles: Projectile[] = [];
  private readonly beams: BeamFx[] = [];
  private enemies: EnemyPlane[] = [];
  private wingmen: AiWingman[] = [];
  private enemyIdCounter = 1;
  private waveCooldown = 0;
  private combatBannerTimer = 0;
  private incomingTimer = 0;
  private desiredAiWingmen = 1;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpFwd = new THREE.Vector3(0, 0, -1);

  constructor(world: DestructibleWorld, callbacks: CombatCallbacks) {
    this.world = world;
    this.callbacks = callbacks;

    const pGeo = new THREE.SphereGeometry(0.65, 6, 5);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.projInst = new THREE.InstancedMesh(pGeo, pMat, MAX_PROJECTILES);
    this.projInst.frustumCulled = false;
    this.projInst.count = 0;
    this.root.add(this.projInst);

    for (let i = 0; i < MAX_PROJECTILES; i++) {
      this.projectiles.push({
        active: false, wx: 0, wy: 0, wz: 0, vx: 0, vy: 0, vz: 0,
        age: 0, life: 2, damage: 10, splashRadius: 0, gravity: 0,
        homing: false, targetId: null, fromEnemy: false, fromPlayer: false,
        weaponKind: 'bullet', color: new THREE.Color(1, 1, 0.4), scale: 1,
      });
    }

    this.syncWingmenMeshes(1);
  }

  public setModeAndDifficulty(mode: GameMode, diff: Difficulty, px: number, py: number, pz: number): void {
    const changed = this.gameMode !== mode;
    this.gameMode = mode;
    this.difficulty = diff;

    if (mode === 'free' || mode === 'course') {
      this.clearEnemies();
      this.wave = 0;
      this.waveCooldown = 0;
      this.setBanner(
        mode === 'course'
          ? 'RING RACE — Fly Through Glowing Gates!'
          : 'FREE FLIGHT — Practice Targets Active',
        2.4
      );
    } else if (changed || this.enemies.length === 0) {
      this.clearEnemies();
      this.world.resetAll();
      this.wave = 0;
      this.score = 0;
      this.spawnNextWave(px, py, pz);
    }
  }

  public setAiWingmenCount(count: number, px = 0, py = 400, pz = 0): void {
    const clamped = Math.max(0, Math.min(3, Math.floor(count)));
    this.desiredAiWingmen = clamped;
    this.syncWingmenMeshes(clamped, px, py, pz);
  }

  private syncWingmenMeshes(count: number, px = 0, py = 400, pz = 0): void {
    while (this.wingmen.length > count) {
      const w = this.wingmen.pop()!;
      this.root.remove(w.mesh.root);
      w.mesh.dispose();
    }
    while (this.wingmen.length < count) {
      const idx = this.wingmen.length;
      const mesh = new AircraftMesh();
      const acId: AircraftId = idx === 2 ? 'alien' : idx === 1 ? 'fighter' : 'fighter';
      mesh.setAircraft(acId);
      mesh.applySkin(WINGMAN_SKINS[idx % WINGMAN_SKINS.length]);
      this.root.add(mesh.root);
      this.wingmen.push({
        id: `ai_wing_${idx + 1}`,
        callsign: WINGMAN_NAMES[idx],
        aircraftId: acId,
        skinId: WINGMAN_SKINS[idx % WINGMAN_SKINS.length],
        mesh,
        wx: px + (idx % 2 === 0 ? -42 : 42) * (Math.floor(idx / 2) + 1),
        wy: Math.max(220, py + 12),
        wz: pz + 28 * (idx + 1),
        vx: 40, vy: 0, vz: 0,
        hp: 100,
        fireCooldown: 1.5,
        pingText: null,
        pingTimer: 0,
      });
    }
  }

  public setBanner(msg: string, dur = 3.0): void {
    this.combatBanner = msg;
    this.combatBannerTimer = dur;
  }

  private clearEnemies(): void {
    for (const e of this.enemies) {
      this.root.remove(e.mesh.root);
      e.mesh.dispose();
    }
    this.enemies = [];
    if (this.lockedTargetId?.startsWith('enemy_')) {
      this.lockedTargetId = null;
      this.lockedTargetName = null;
      this.callbacks.onTargetLockChanged(null);
    }
  }

  private spawnNextWave(px: number, py: number, pz: number): void {
    this.wave++;
    const diffMult = this.difficulty === 'rookie' ? 0.75 : this.difficulty === 'ace' ? 1.45 : 1.0;
    const count = Math.min(8, Math.round((2 + this.wave) * (this.difficulty === 'rookie' ? 0.8 : 1.0)));

    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const dist = 1250 + Math.random() * 850;
      const ex = px + Math.cos(ang) * dist;
      const ez = pz + Math.sin(ang) * dist;
      const ey = Math.max(260, Math.min(950, py + (Math.random() - 0.35) * 260));

      const acId: AircraftId =
        this.wave >= 4 && i % 3 === 0 ? 'alien' : this.wave >= 2 || this.difficulty === 'ace' ? 'fighter' : 'bush';
      const maxHp = Math.round((acId === 'alien' ? 140 : acId === 'fighter' ? 105 : 65) * diffMult);
      const mesh = new AircraftMesh();
      mesh.setAircraft(acId);
      mesh.applySkin(acId === 'alien' ? 'stealth' : 'crimson');
      this.root.add(mesh.root);

      this.enemies.push({
        id: `enemy_${this.enemyIdCounter++}`,
        label: acId === 'alien' ? 'Raider' : acId === 'fighter' ? 'Bandit Jet' : 'Hostile Prop',
        aircraftId: acId,
        mesh,
        wx: ex, wy: ey, wz: ez,
        vx: -Math.cos(ang) * 60, vy: 0, vz: -Math.sin(ang) * 60,
        hp: maxHp, maxHp,
        fireCooldown: 1.5 + Math.random() * 2.5,
        turnPhase: Math.random() * Math.PI * 2,
        alive: true,
      });
    }

    this.setBanner(`SURVIVOR WAVE ${this.wave} — ${count} HOSTILES`, 3.5);
  }

  public getWaveEnemiesLeft(): number {
    return this.enemies.filter((e) => e.alive).length;
  }

  private getTargetPosition(id: string | null): { x: number; y: number; z: number; label: string } | null {
    if (!id) return null;
    const e = this.enemies.find((x) => x.id === id && x.alive);
    if (e) return { x: e.wx, y: e.wy, z: e.wz, label: e.label };
    const b = this.world.buildings.find((x) => x.id === id && !x.destroyed);
    if (b) return { x: b.wx, y: b.wy + b.height * 0.5, z: b.wz, label: b.label };
    return null;
  }

  public cycleTargetLock(physics: FlightPhysics): string | null {
    const candidates: { id: string; label: string; dist: number }[] = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      candidates.push({ id: e.id, label: e.label, dist: Math.hypot(e.wx - physics.position.x, e.wz - physics.position.z) });
    }
    for (const b of this.world.buildings) {
      if (b.destroyed) continue;
      const d = Math.hypot(b.wx - physics.position.x, b.wz - physics.position.z);
      if (d < 4200) candidates.push({ id: b.id, label: b.label, dist: d });
    }
    if (candidates.length === 0) {
      this.lockedTargetId = null;
      this.lockedTargetName = null;
      this.callbacks.onTargetLockChanged(null);
      return null;
    }
    candidates.sort((a, b) => a.dist - b.dist);
    const curIdx = candidates.findIndex((c) => c.id === this.lockedTargetId);
    const next = candidates[(curIdx + 1) % candidates.length];
    this.lockedTargetId = next.id;
    this.lockedTargetName = next.label;
    this.callbacks.onTargetLockChanged(next.label);
    return next.label;
  }

  public pingTarget(): string {
    const t = this.getTargetPosition(this.lockedTargetId);
    const msg = t ? `ENGAGING ${t.label.toUpperCase()}` : 'REGROUP ON LEAD';
    for (const w of this.wingmen) {
      w.pingText = msg;
      w.pingTimer = 4.5;
    }
    this.setBanner(`RADIO: ${msg}`, 2.5);
    return msg;
  }

  private spawnProjectile(p: Omit<Projectile, 'active' | 'age'>): void {
    const slot = this.projectiles.find((x) => !x.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    Object.assign(slot, p);
  }

  private spawnBeam(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, colorHex: number, originX: number, originZ: number): void {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(x1 - originX, y1, z1 - originZ),
      new THREE.Vector3(x2 - originX, y2, z2 - originZ),
    ]);
    const mat = new THREE.LineBasicMaterial({ color: new THREE.Color(colorHex).multiplyScalar(2.4), transparent: true, opacity: 0.95, toneMapped: false });
    const line = new THREE.Line(geo, mat);
    this.root.add(line);
    this.beams.push({ line, mat, life: 0.24, maxLife: 0.24 });
  }

  public firePrimary(physics: FlightPhysics): void {
    if (this.primaryCooldown > 0 || physics.crashed) return;
    const def = PRIMARY_WEAPONS[physics.aircraftId];
    this.primaryCooldown = def.cooldown;
    this.callbacks.onWeaponFire(def.id);

    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(physics.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(physics.quaternion);
    const offsets = def.projectileCount === 2 ? [-2.2, 2.2] : [0];

    for (const ox of offsets) {
      this.spawnProjectile({
        wx: physics.position.x + fwd.x * 5 + right.x * ox,
        wy: physics.position.y + fwd.y * 5 + right.y * ox,
        wz: physics.position.z + fwd.z * 5 + right.z * ox,
        vx: fwd.x * def.speed + physics.velocity.x * 0.4,
        vy: fwd.y * def.speed + physics.velocity.y * 0.4,
        vz: fwd.z * def.speed + physics.velocity.z * 0.4,
        life: 1.9,
        damage: def.damage,
        splashRadius: def.splashRadius,
        gravity: def.gravity,
        homing: false,
        targetId: null,
        fromEnemy: false,
        fromPlayer: true,
        weaponKind: def.kind,
        color: new THREE.Color(def.colorHex).multiplyScalar(2.2),
        scale: def.kind === 'plasma' ? 1.05 : 0.65,
      });
    }
  }

  public fireSecondary(physics: FlightPhysics, selectedWeaponId: string, originX: number, originZ: number): void {
    if (this.secondaryCooldown > 0 || physics.crashed) return;
    const def = getSecondaryWeapon(physics.aircraftId, selectedWeaponId);
    this.secondaryCooldown = def.cooldown;
    this.secondaryMaxCooldown = def.cooldown;
    this.callbacks.onWeaponFire(def.id);

    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(physics.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(physics.quaternion);
    const locked = this.getTargetPosition(this.lockedTargetId);

    if (def.isBeam) {
      // Instant hitscan Phase Beam / Chain-Lightning Arc
      const endX = locked ? locked.x : physics.position.x + fwd.x * 1800;
      const endY = locked ? locked.y : physics.position.y + fwd.y * 1800;
      const endZ = locked ? locked.z : physics.position.z + fwd.z * 1800;
      this.spawnBeam(physics.position.x, physics.position.y, physics.position.z, endX, endY, endZ, def.colorHex, originX, originZ);
      if (locked && this.lockedTargetId) {
        this.applyDirectDamage(this.lockedTargetId, def.damage, true);
        if (def.chainCount > 0) {
          let chains = 0;
          for (const b of this.world.buildings) {
            if (chains >= def.chainCount || b.destroyed || b.id === this.lockedTargetId) continue;
            if (Math.hypot(b.wx - endX, b.wz - endZ) < 180) {
              this.spawnBeam(endX, endY, endZ, b.wx, b.wy + 8, b.wz, 0x38bdf8, originX, originZ);
              this.applyDirectDamage(b.id, def.damage * 0.75, true);
              chains++;
            }
          }
          for (const e of this.enemies) {
            if (chains >= def.chainCount || !e.alive || e.id === this.lockedTargetId) continue;
            if (Math.hypot(e.wx - endX, e.wz - endZ) < 350) {
              this.spawnBeam(endX, endY, endZ, e.wx, e.wy, e.wz, 0x38bdf8, originX, originZ);
              this.applyDirectDamage(e.id, def.damage * 0.75, true);
              chains++;
            }
          }
        }
      }
      return;
    }

    if (physics.aircraftId === 'bomber') {
      this.callbacks.onBombBayOpen?.();
    }

    const spreadOffsets =
      def.projectileCount === 5
        ? [-4.0, -2.0, 0, 2.0, 4.0]
        : def.projectileCount === 4
          ? [-3.8, -1.3, 1.3, 3.8]
          : def.projectileCount === 3
            ? [-3.5, 0, 3.5]
            : def.projectileCount === 2
              ? [-2.6, 2.6]
              : [0];
    for (let i = 0; i < spreadOffsets.length; i++) {
      const ox = spreadOffsets[i];
      const stagger = def.kind === 'bomb' && spreadOffsets.length > 2 ? (i - (spreadOffsets.length - 1) * 0.5) * 4.5 : 0;
      this.spawnProjectile({
        wx: physics.position.x + fwd.x * (5 + stagger) + right.x * ox,
        wy: physics.position.y + fwd.y * 5 - (physics.aircraftId === 'bomber' ? 1.8 : 0.6),
        wz: physics.position.z + fwd.z * (5 + stagger) + right.z * ox,
        vx: fwd.x * def.speed + physics.velocity.x * 0.5 + right.x * ox * 2.5,
        vy: fwd.y * def.speed + physics.velocity.y * 0.5,
        vz: fwd.z * def.speed + physics.velocity.z * 0.5 + right.z * ox * 2.5,
        life: def.kind === 'bomb' ? 8.0 : 5.5,
        damage: def.damage,
        splashRadius: def.splashRadius,
        gravity: def.gravity,
        homing: def.homing,
        targetId: def.homing ? this.lockedTargetId : null,
        fromEnemy: false,
        fromPlayer: true,
        weaponKind: def.kind,
        color: new THREE.Color(def.colorHex).multiplyScalar(2.8),
        scale: def.kind === 'singularity' ? 1.8 : def.kind === 'bomb' ? 1.35 : 1.15,
      });
    }
  }

  private applyDirectDamage(targetId: string, dmg: number, fromPlayer: boolean): void {
    const enemy = this.enemies.find((e) => e.id === targetId && e.alive);
    if (enemy) {
      enemy.hp -= dmg;
      if (fromPlayer) this.callbacks.onHitConfirm();
      if (enemy.hp <= 0) {
        enemy.alive = false;
        this.root.remove(enemy.mesh.root);
        enemy.mesh.dispose();
        const pts = enemy.aircraftId === 'alien' ? 500 : enemy.aircraftId === 'fighter' ? 350 : 200;
        this.score += pts;
        this.callbacks.onPointsEarned(pts, `${enemy.label} Destroyed`);
        this.callbacks.onExplosion({
          worldX: enemy.wx, worldY: enemy.wy, worldZ: enemy.wz,
          vx: enemy.vx * 0.3, vy: enemy.vy * 0.3, vz: enemy.vz * 0.3,
          kind: enemy.aircraftId === 'alien' ? 'sonic' : enemy.aircraftId === 'fighter' ? 'incendiary' : 'standard',
        });
        if (this.lockedTargetId === enemy.id) {
          this.lockedTargetId = null;
          this.lockedTargetName = null;
          this.callbacks.onTargetLockChanged(null);
        }
      }
      return;
    }

    const destroyed = this.world.applyDamage(targetId, dmg);
    if (fromPlayer) this.callbacks.onHitConfirm();
    if (destroyed) {
      this.score += destroyed.points;
      this.callbacks.onPointsEarned(destroyed.points, `${destroyed.label} Destroyed`);
      this.callbacks.onExplosion({
        worldX: destroyed.wx, worldY: destroyed.wy, worldZ: destroyed.wz,
        vx: 0, vy: 0, vz: 0,
        kind: destroyed.explosionKind,
      });
      if (this.lockedTargetId === destroyed.id) {
        this.lockedTargetId = null;
        this.lockedTargetName = null;
        this.callbacks.onTargetLockChanged(null);
      }
      // Fuel silo chain explosion!
      if (destroyed.chainRadius > 0) {
        this.applySplashDamage(destroyed.wx, destroyed.wy, destroyed.wz, destroyed.chainRadius, 95, fromPlayer);
      }
    }
  }

  private applySplashDamage(wx: number, wy: number, wz: number, radius: number, dmg: number, fromPlayer: boolean): void {
    for (const b of this.world.buildings) {
      if (b.destroyed) continue;
      const d = Math.hypot(b.wx - wx, b.wz - wz);
      if (d <= radius + b.radius) {
        this.applyDirectDamage(b.id, dmg * Math.max(0.35, 1 - d / (radius + b.radius + 10)), fromPlayer);
      }
    }
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.wx - wx, e.wy - wy, e.wz - wz);
      if (d <= radius + 12) {
        this.applyDirectDamage(e.id, dmg, fromPlayer);
      }
    }
  }

  public update(
    dt: number,
    physics: FlightPhysics,
    originX: number,
    originZ: number,
    seed: number
  ): void {
    if (this.primaryCooldown > 0) this.primaryCooldown = Math.max(0, this.primaryCooldown - dt);
    if (this.secondaryCooldown > 0) this.secondaryCooldown = Math.max(0, this.secondaryCooldown - dt);
    if (this.combatBannerTimer > 0) {
      this.combatBannerTimer -= dt;
      if (this.combatBannerTimer <= 0) this.combatBanner = null;
    }
    if (this.incomingTimer > 0) {
      this.incomingTimer -= dt;
      this.incomingWarning = true;
    } else {
      this.incomingWarning = false;
    }

    // Update instant beam/arc FX fade
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const bf = this.beams[i];
      bf.life -= dt;
      if (bf.life <= 0) {
        this.root.remove(bf.line);
        bf.line.geometry.dispose();
        bf.mat.dispose();
        this.beams.splice(i, 1);
      } else {
        bf.mat.opacity = bf.life / bf.maxLife;
      }
    }

    // Auto-clear destroyed lock target
    if (this.lockedTargetId && !this.getTargetPosition(this.lockedTargetId)) {
      this.lockedTargetId = null;
      this.lockedTargetName = null;
    }

    // Survivor Wave Management
    if (this.gameMode === 'survivor' && !physics.crashed) {
      const alive = this.getWaveEnemiesLeft();
      if (alive === 0) {
        if (this.waveCooldown <= 0) {
          if (this.wave > 0) {
            const bonus = this.wave * 500;
            this.score += bonus;
            this.callbacks.onWaveCleared(this.wave, bonus);
          }
          this.waveCooldown = 3.8;
        } else {
          this.waveCooldown -= dt;
          if (this.waveCooldown <= 0) {
            this.spawnNextWave(physics.position.x, physics.position.y, physics.position.z);
          }
        }
      }

      // Active AA turrets fire back in Survivor Mode
      for (const b of this.world.buildings) {
        if (b.destroyed || b.kind !== 'aa') continue;
        const dist = Math.hypot(b.wx - physics.position.x, b.wz - physics.position.z);
        if (dist < 1450) {
          b.aaCooldown -= dt;
          if (b.aaCooldown <= 0) {
            b.aaCooldown = this.difficulty === 'ace' ? 1.1 : this.difficulty === 'rookie' ? 2.6 : 1.8;
            const dx = physics.position.x - b.wx;
            const dy = physics.position.y - (b.wy + 8);
            const dz = physics.position.z - b.wz;
            const len = Math.max(1, Math.hypot(dx, dy, dz));
            this.spawnProjectile({
              wx: b.wx, wy: b.wy + 10, wz: b.wz,
              vx: (dx / len) * 290, vy: (dy / len) * 290, vz: (dz / len) * 290,
              life: 4.0, damage: this.difficulty === 'ace' ? 14 : 9, splashRadius: 0,
              gravity: 0, homing: false, targetId: null, fromEnemy: true, fromPlayer: false,
              weaponKind: 'bullet', color: new THREE.Color(3.2, 0.35, 0.2), scale: 0.9,
            });
          }
        }
      }
    }

    // Update Hostile AI Aircraft
    const accMult = this.difficulty === 'ace' ? 1.0 : this.difficulty === 'rookie' ? 0.5 : 0.75;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.turnPhase += dt * 0.4;
      const spd = e.aircraftId === 'alien' ? 165 : e.aircraftId === 'fighter' ? 140 : 62;
      const dx = physics.position.x - e.wx;
      const dy = physics.position.y - e.wy + Math.sin(e.turnPhase) * 80;
      const dz = physics.position.z - e.wz;
      const dist = Math.max(1, Math.hypot(dx, dy, dz));

      // Pursue player until close range, then peel off & weave
      const desireX = dist > 260 ? dx / dist : Math.sin(e.turnPhase * 2);
      const desireY = dist > 260 ? dy / dist : 0.15;
      const desireZ = dist > 260 ? dz / dist : Math.cos(e.turnPhase * 2);
      e.vx += (desireX * spd - e.vx) * Math.min(1, dt * 1.4);
      e.vy += (desireY * spd * 0.65 - e.vy) * Math.min(1, dt * 1.4);
      e.vz += (desireZ * spd - e.vz) * Math.min(1, dt * 1.4);
      e.wx += e.vx * dt;
      e.wy = Math.max(sampleTerrain(e.wx, e.wz, seed).height + 42, e.wy + e.vy * dt);
      e.wz += e.vz * dt;

      e.mesh.root.position.set(e.wx - originX, e.wy, e.wz - originZ);
      this.tmpVec.set(e.vx, e.vy, e.vz).normalize();
      e.mesh.root.quaternion.setFromUnitVectors(this.tmpFwd, this.tmpVec);

      // Fire red tracers toward player
      if (dist < 1150 && !physics.crashed) {
        e.fireCooldown -= dt;
        if (e.fireCooldown <= 0) {
          e.fireCooldown = (this.difficulty === 'ace' ? 1.0 : this.difficulty === 'rookie' ? 2.8 : 1.7) + Math.random() * 0.8;
          this.incomingTimer = 1.2;
          const spread = (1 - accMult) * 18;
          this.spawnProjectile({
            wx: e.wx, wy: e.wy, wz: e.wz,
            vx: (dx / dist) * 320 + (Math.random() - 0.5) * spread,
            vy: (dy / dist) * 320 + (Math.random() - 0.5) * spread,
            vz: (dz / dist) * 320 + (Math.random() - 0.5) * spread,
            life: 3.6,
            damage: this.difficulty === 'ace' ? 12 : 7,
            splashRadius: 0, gravity: 0, homing: false, targetId: null,
            fromEnemy: true, fromPlayer: false, weaponKind: 'bullet',
            color: new THREE.Color(3.5, 0.25, 0.15), scale: 0.95,
          });
        }
      }
    }

    // Update AI Wingmen (formation fly in Free Flight, engage enemies in Survivor!)
    const pFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(physics.quaternion);
    const pRight = new THREE.Vector3(1, 0, 0).applyQuaternion(physics.quaternion);
    for (let i = 0; i < this.wingmen.length; i++) {
      const w = this.wingmen[i];
      if (w.pingTimer > 0) {
        w.pingTimer -= dt;
        if (w.pingTimer <= 0) w.pingText = null;
      }

      const targetEnemy = this.enemies.find((e) => e.alive);
      let goalX: number;
      let goalY: number;
      let goalZ: number;
      if (targetEnemy) {
        goalX = targetEnemy.wx + Math.sin(performance.now() * 0.001 + i) * 90;
        goalY = targetEnemy.wy + 20;
        goalZ = targetEnemy.wz + Math.cos(performance.now() * 0.001 + i) * 90;
      } else {
        const side = i % 2 === 0 ? -1 : 1;
        const slot = Math.floor(i / 2) + 1;
        goalX = physics.position.x + pRight.x * side * (36 * slot) - pFwd.x * (24 * slot);
        goalY = Math.max(physics.position.y + 4, sampleTerrain(goalX, physics.position.z, seed).height + 55);
        goalZ = physics.position.z + pRight.z * side * (36 * slot) - pFwd.z * (24 * slot);
      }

      const dx = goalX - w.wx;
      const dy = goalY - w.wy;
      const dz = goalZ - w.wz;
      const d = Math.max(1, Math.hypot(dx, dy, dz));
      const spd = Math.max(58, physics.airspeedMs * 1.02 + Math.min(80, d * 0.4));
      w.vx += ((dx / d) * spd - w.vx) * Math.min(1, dt * 2.5);
      w.vy += ((dy / d) * spd - w.vy) * Math.min(1, dt * 2.5);
      w.vz += ((dz / d) * spd - w.vz) * Math.min(1, dt * 2.5);
      w.wx += w.vx * dt;
      w.wy += w.vy * dt;
      w.wz += w.vz * dt;

      w.mesh.root.position.set(w.wx - originX, w.wy, w.wz - originZ);
      this.tmpVec.set(w.vx, w.vy, w.vz).normalize();
      w.mesh.root.quaternion.setFromUnitVectors(this.tmpFwd, this.tmpVec);

      // Wingmen autonomously shoot at active enemies
      if (targetEnemy) {
        const td = Math.hypot(targetEnemy.wx - w.wx, targetEnemy.wy - w.wy, targetEnemy.wz - w.wz);
        w.fireCooldown -= dt;
        if (td < 900 && w.fireCooldown <= 0) {
          w.fireCooldown = 1.65;
          this.spawnProjectile({
            wx: w.wx, wy: w.wy, wz: w.wz,
            vx: ((targetEnemy.wx - w.wx) / Math.max(1, td)) * 420,
            vy: ((targetEnemy.wy - w.wy) / Math.max(1, td)) * 420,
            vz: ((targetEnemy.wz - w.wz) / Math.max(1, td)) * 420,
            life: 2.2, damage: 22, splashRadius: 0, gravity: 0,
            homing: false, targetId: null, fromEnemy: false, fromPlayer: false,
            weaponKind: 'bullet', color: new THREE.Color(0.3, 2.8, 1.4), scale: 0.75,
          });
        }
      }
    }

    // Update Projectiles & Hit Detection
    let activeCount = 0;
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }

      if (p.homing && p.targetId) {
        const t = this.getTargetPosition(p.targetId);
        if (t) {
          const dx = t.x - p.wx;
          const dy = t.y - p.wy;
          const dz = t.z - p.wz;
          const len = Math.max(1, Math.hypot(dx, dy, dz));
          const spd = Math.hypot(p.vx, p.vy, p.vz);
          p.vx += ((dx / len) * spd - p.vx) * Math.min(1, dt * 6.5);
          p.vy += ((dy / len) * spd - p.vy) * Math.min(1, dt * 6.5);
          p.vz += ((dz / len) * spd - p.vz) * Math.min(1, dt * 6.5);
        }
      }

      p.vy -= p.gravity * dt;
      p.wx += p.vx * dt;
      p.wy += p.vy * dt;
      p.wz += p.vz * dt;

      let impacted = false;
      if (p.fromEnemy) {
        if (!physics.crashed && Math.hypot(p.wx - physics.position.x, p.wy - physics.position.y, p.wz - physics.position.z) < 8.5) {
          this.callbacks.onPlayerDamaged(p.damage, 'Enemy Fire');
          impacted = true;
        }
      } else {
        // Check enemy hits
        for (const e of this.enemies) {
          if (!e.alive) continue;
          if (Math.hypot(p.wx - e.wx, p.wy - e.wy, p.wz - e.wz) < 16.0 + p.splashRadius * 0.4) {
            this.applyDirectDamage(e.id, p.damage, p.fromPlayer);
            impacted = true;
            break;
          }
        }
        // Check destructible buildings
        if (!impacted) {
          for (const b of this.world.buildings) {
            if (b.destroyed) continue;
            if (
              Math.hypot(p.wx - b.wx, p.wz - b.wz) < b.radius + Math.max(4, p.splashRadius * 0.5) &&
              p.wy <= b.wy + b.height + 6 && p.wy >= b.wy - 4
            ) {
              if (p.splashRadius > 8) {
                this.applySplashDamage(p.wx, p.wy, p.wz, p.splashRadius, p.damage, p.fromPlayer);
              } else {
                this.applyDirectDamage(b.id, p.damage, p.fromPlayer);
              }
              impacted = true;
              break;
            }
          }
        }
      }

      // Ground detonation for rockets / bombs / singularity torpedoes
      const gH = sampleTerrain(p.wx, p.wz, seed).height;
      if (!impacted && p.wy <= gH + 0.5) {
        impacted = true;
        if (!p.fromEnemy && p.splashRadius >= 10) {
          this.applySplashDamage(p.wx, p.wy, p.wz, p.splashRadius, p.damage, p.fromPlayer);
          this.callbacks.onExplosion({
            worldX: p.wx, worldY: gH + 1, worldZ: p.wz, vx: 0, vy: 0, vz: 0,
            kind: p.weaponKind === 'singularity' ? 'sonic' : p.weaponKind === 'bomb' ? 'incendiary' : 'standard',
          });
        }
      }

      if (impacted) {
        p.active = false;
        continue;
      }

      this.tmpPos.set(p.wx - originX, p.wy, p.wz - originZ);
      this.tmpQuat.identity();
      this.tmpScale.setScalar(p.scale);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.projInst.setMatrixAt(activeCount, this.tmpMat);
      this.projInst.setColorAt(activeCount, p.color);
      activeCount++;
    }
    this.projInst.count = activeCount;
    if (activeCount > 0) {
      this.projInst.instanceMatrix.needsUpdate = true;
      if (this.projInst.instanceColor) this.projInst.instanceColor.needsUpdate = true;
    }

    void this.desiredAiWingmen;
  }

  public getTargetMarkers(
    camera: THREE.PerspectiveCamera,
    px: number,
    pz: number,
    originX: number,
    originZ: number
  ): CombatTargetMarker[] {
    const out: CombatTargetMarker[] = [];
    const proj = new THREE.Vector3();

    const push = (id: string, label: string, kind: 'building' | 'enemy', wx: number, wy: number, wz: number, hp: number, maxHp: number) => {
      const distKm = Math.hypot(wx - px, wz - pz) / 1000;
      if (kind === 'building' && distKm > 3.6 && id !== this.lockedTargetId) return;

      proj.set(wx - originX, wy, wz - originZ).project(camera);
      const behind = proj.z > 1;
      let nx = behind ? -proj.x : proj.x;
      let ny = behind ? -proj.y : proj.y;
      const onScreen = !behind && Math.abs(nx) <= 0.94 && Math.abs(ny) <= 0.9;
      let edgeAngleDeg = 0;
      if (!onScreen) {
        const len = Math.max(0.001, Math.hypot(nx, ny));
        nx = (nx / len) * 0.88;
        ny = (ny / len) * 0.78;
        edgeAngleDeg = (Math.atan2(-ny, nx) * 180) / Math.PI;
      }
      out.push({
        id,
        label,
        kind,
        hpPct: Math.round((hp / maxHp) * 100),
        xPct: (nx * 0.5 + 0.5) * 100,
        yPct: (-ny * 0.5 + 0.5) * 100,
        onScreen,
        distanceKm: distKm,
        locked: id === this.lockedTargetId,
        edgeAngleDeg,
      });
    };

    for (const e of this.enemies) {
      if (e.alive) push(e.id, e.label, 'enemy', e.wx, e.wy, e.wz, e.hp, e.maxHp);
    }
    for (const b of this.world.buildings) {
      if (!b.destroyed) push(b.id, b.label, 'building', b.wx, b.wy + b.height + 4, b.wz, b.hp, b.maxHp);
    }
    return out.slice(0, 14);
  }

  public getAiWingmenMarkers(
    camera: THREE.PerspectiveCamera,
    px: number,
    pz: number,
    originX: number,
    originZ: number
  ): SquadCalloutMarker[] {
    const out: SquadCalloutMarker[] = [];
    const proj = new THREE.Vector3();
    for (const w of this.wingmen) {
      const distKm = Math.hypot(w.wx - px, w.wz - pz) / 1000;
      proj.set(w.wx - originX, w.wy + 6, w.wz - originZ).project(camera);
      const behind = proj.z > 1;
      let nx = behind ? -proj.x : proj.x;
      let ny = behind ? -proj.y : proj.y;
      const onScreen = !behind && Math.abs(nx) <= 0.92 && Math.abs(ny) <= 0.88;
      let edgeAngleDeg = 0;
      if (!onScreen) {
        const len = Math.max(0.001, Math.hypot(nx, ny));
        nx = (nx / len) * 0.86;
        ny = (ny / len) * 0.78;
        edgeAngleDeg = (Math.atan2(-ny, nx) * 180) / Math.PI;
      }
      out.push({
        id: w.id,
        callsign: w.callsign,
        isAi: true,
        aircraftId: w.aircraftId,
        hpPct: Math.round(w.hp),
        xPct: (nx * 0.5 + 0.5) * 100,
        yPct: (-ny * 0.5 + 0.5) * 100,
        onScreen,
        distanceKm: distKm,
        edgeAngleDeg,
        pingText: w.pingText,
      });
    }
    return out;
  }

  public getAiWingmenSummaries() {
    return this.wingmen.map((w) => ({
      id: w.id,
      callsign: w.callsign,
      aircraftId: w.aircraftId,
      skinId: w.skinId,
      isAi: true,
      hull: Math.round(w.hp),
    }));
  }

  public dispose(): void {
    this.clearEnemies();
    for (const w of this.wingmen) {
      this.root.remove(w.mesh.root);
      w.mesh.dispose();
    }
    this.wingmen = [];
    for (const bf of this.beams) {
      bf.line.geometry.dispose();
      bf.mat.dispose();
    }
    this.projInst.geometry.dispose();
    (this.projInst.material as THREE.Material).dispose();
  }
}
