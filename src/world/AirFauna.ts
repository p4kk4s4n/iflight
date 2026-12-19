import * as THREE from 'three';
import faunaVert from '../shaders/fauna.vert.glsl?raw';
import faunaFrag from '../shaders/fauna.frag.glsl?raw';
import { mulberry32, sampleGroundSurface } from './Noise';

interface BirdMember {
  ox: number;
  oy: number;
  oz: number;
  phase: number;
  scale: number;
  isWhite: boolean;
  hitCooldown: number;
}

interface BirdFlock {
  cx: number;
  cz: number;
  altAgl: number;
  orbitRadius: number;
  orbitAngle: number;
  orbitSpeed: number;
  species: 'eagle' | 'goose';
  birds: BirdMember[];
}

export interface BirdStrikeHit {
  worldX: number;
  worldY: number;
  worldZ: number;
  damagePct: number;
}

function createBirdGeometry(): THREE.BufferGeometry {
  // Stylized swept bird geometry (~30 tris): body + dihedral swept wings + fan tail
  const verts: number[] = [];
  const wingSpan: number[] = [];

  const pushTri = (
    ax: number, ay: number, az: number, aw: number,
    bx: number, by: number, bz: number, bw: number,
    cx: number, cy: number, cz: number, cw: number
  ) => {
    verts.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    wingSpan.push(aw, bw, cw);
  };

  // Fuselage top/side wedges (forward = -Z)
  pushTri(0, 0.14, -0.95, 0, -0.22, 0.0, 0.35, 0, 0.22, 0.0, 0.35, 0);
  pushTri(0, -0.14, -0.95, 0, 0.22, 0.0, 0.35, 0, -0.22, 0.0, 0.35, 0);

  // Swept left & right wings (inner + outer tip)
  for (const s of [-1, 1]) {
    // Inner wing
    pushTri(s * 0.15, 0.05, -0.25, 0.1, s * 1.1, 0.22, 0.12, 0.55, s * 0.15, 0.05, 0.42, 0.1);
    pushTri(s * 0.15, 0.05, 0.42, 0.1, s * 1.1, 0.22, 0.12, 0.55, s * 1.05, 0.20, 0.58, 0.55);
    // Outer soaring wingtip
    pushTri(s * 1.1, 0.22, 0.12, 0.55, s * 2.15, 0.36, 0.55, 1.0, s * 1.05, 0.20, 0.58, 0.55);
  }

  // Fan tail
  pushTri(0, 0.05, 0.32, 0, -0.45, 0.06, 0.98, 0.08, 0.45, 0.06, 0.98, 0.08);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('aWingSpan', new THREE.Float32BufferAttribute(wingSpan, 1));
  geo.computeVertexNormals();
  return geo;
}

const FLOCK_COUNT = 12;
const BIRDS_PER_FLOCK = 9;
const TOTAL_BIRDS = FLOCK_COUNT * BIRDS_PER_FLOCK;

export class AirFauna {
  public readonly root = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.BufferGeometry;
  private readonly phaseAttr: THREE.InstancedBufferAttribute;
  private readonly flocks: BirdFlock[] = [];
  private elapsed = 0;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();

  constructor() {
    this.geometry = createBirdGeometry();
    const phases = new Float32Array(TOTAL_BIRDS);
    this.phaseAttr = new THREE.InstancedBufferAttribute(phases, 1);
    this.geometry.setAttribute('aBirdPhase', this.phaseAttr);

    this.material = new THREE.ShaderMaterial({
      vertexShader: faunaVert,
      fragmentShader: faunaFrag,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.9, 0.25, -0.3).normalize() },
        uSunColor: { value: new THREE.Color(1, 0.72, 0.4) },
        uSkyZenith: { value: new THREE.Color(0.05, 0.16, 0.5) },
        uHorizonColor: { value: new THREE.Color(0.8, 0.5, 0.3) },
        uSunIntensity: { value: 1.8 },
        uAmbientIntensity: { value: 0.75 },
        uFogDensity: { value: 0.0001 },
      },
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, TOTAL_BIRDS);
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);

    const rand = mulberry32(77319);
    let idx = 0;
    for (let f = 0; f < FLOCK_COUNT; f++) {
      const ang = (f / FLOCK_COUNT) * Math.PI * 2 + rand() * 0.4;
      const dist = 520 + rand() * 2200;
      const species = f % 2 === 0 ? 'eagle' : 'goose';
      const birds: BirdMember[] = [];
      for (let b = 0; b < BIRDS_PER_FLOCK; b++) {
        // Loose V-formation / thermal cluster
        const ox = (b - 4) * (species === 'goose' ? 7.5 : 10.5) + (rand() - 0.5) * 4;
        const oz = Math.abs(b - 4) * (species === 'goose' ? 6.5 : 8.5) + (rand() - 0.5) * 5;
        const oy = (rand() - 0.5) * 14;
        const phase = rand() * Math.PI * 2;
        phases[idx] = phase;
        birds.push({
          ox,
          oy,
          oz,
          phase,
          scale: species === 'eagle' ? 1.45 + rand() * 0.45 : 1.05 + rand() * 0.32,
          isWhite: species === 'goose',
          hitCooldown: 0,
        });
        this.tmpColor.setRGB(
          species === 'goose' ? 0.85 : 0.20,
          species === 'goose' ? 0.86 : 0.14,
          species === 'goose' ? 0.88 : 0.09
        );
        this.mesh.setColorAt(idx, this.tmpColor);
        idx++;
      }

      this.flocks.push({
        cx: Math.cos(ang) * dist,
        cz: Math.sin(ang) * dist,
        altAgl: 85 + rand() * 270,
        orbitRadius: 160 + rand() * 260,
        orbitAngle: rand() * Math.PI * 2,
        orbitSpeed: (0.09 + rand() * 0.08) * (rand() > 0.5 ? 1 : -1),
        species,
        birds,
      });
    }
    this.phaseAttr.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  public syncAtmosphere(params: {
    sunDir: THREE.Vector3;
    sunColor: THREE.Color;
    skyZenith: THREE.Color;
    horizonColor: THREE.Color;
    sunIntensity: number;
    ambientIntensity: number;
    fogDensity: number;
  }): void {
    const u = this.material.uniforms;
    u.uSunDir.value.copy(params.sunDir);
    u.uSunColor.value.copy(params.sunColor);
    u.uSkyZenith.value.copy(params.skyZenith);
    u.uHorizonColor.value.copy(params.horizonColor);
    u.uSunIntensity.value = params.sunIntensity;
    u.uAmbientIntensity.value = params.ambientIntensity;
    u.uFogDensity.value = params.fogDensity;
  }

  public update(
    dt: number,
    aircraftX: number,
    aircraftY: number,
    aircraftZ: number,
    originX: number,
    originZ: number,
    seed: number,
    airspeedMs: number,
    checkCollisions: boolean
  ): BirdStrikeHit | null {
    this.elapsed += dt;
    this.material.uniforms.uTime.value = this.elapsed;

    let hit: BirdStrikeHit | null = null;
    let idx = 0;

    for (let f = 0; f < this.flocks.length; f++) {
      const fl = this.flocks[f];

      // Recycle distant flocks cleanly ahead around aircraft
      const dfx = fl.cx - aircraftX;
      const dfz = fl.cz - aircraftZ;
      if (dfx * dfx + dfz * dfz > 3600 * 3600) {
        const ang = Math.random() * Math.PI * 2;
        const r = 900 + Math.random() * 1900;
        fl.cx = aircraftX + Math.cos(ang) * r;
        fl.cz = aircraftZ + Math.sin(ang) * r;
      }

      fl.orbitAngle += fl.orbitSpeed * dt;
      const fx = fl.cx + Math.cos(fl.orbitAngle) * fl.orbitRadius;
      const fz = fl.cz + Math.sin(fl.orbitAngle) * fl.orbitRadius;
      const groundY = sampleGroundSurface(fx, fz, seed).height;
      const fy = Math.max(groundY + 52, groundY + fl.altAgl);

      // Tangent heading of flock orbit
      const dirSign = fl.orbitSpeed >= 0 ? 1 : -1;
      const tx = -Math.sin(fl.orbitAngle) * dirSign;
      const tz = Math.cos(fl.orbitAngle) * dirSign;
      const yaw = Math.atan2(-tx, -tz);
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);

      for (let b = 0; b < fl.birds.length; b++) {
        const bird = fl.birds[b];
        if (bird.hitCooldown > 0) bird.hitCooldown -= dt;

        const wx = fx + bird.ox * cosY + bird.oz * sinY;
        const wz = fz - bird.ox * sinY + bird.oz * cosY;
        const wy = fy + bird.oy + Math.sin(this.elapsed * 0.9 + bird.phase) * 3.5;

        // Bird-strike proximity collision check
        if (checkCollisions && !hit && bird.hitCooldown <= 0) {
          const dSq =
            (wx - aircraftX) * (wx - aircraftX) +
            (wy - aircraftY) * (wy - aircraftY) +
            (wz - aircraftZ) * (wz - aircraftZ);
          if (dSq < 6.4 * 6.4) {
            bird.hitCooldown = 8.0;
            const speedFactor = Math.max(0.75, Math.min(1.6, airspeedMs / 65));
            hit = {
              worldX: wx,
              worldY: wy,
              worldZ: wz,
              damagePct: Math.round(24 * speedFactor),
            };
          }
        }

        // Hide recently struck bird briefly
        const s = bird.hitCooldown > 4.0 ? 0.001 : bird.scale;
        this.tmpPos.set(wx - originX, wy, wz - originZ);
        this.tmpEuler.set(0, yaw, dirSign * -0.18);
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpScale.setScalar(s);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.mesh.setMatrixAt(idx++, this.tmpMat);
      }
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    return hit;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
