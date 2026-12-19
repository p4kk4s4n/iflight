import * as THREE from 'three';
import terrainVert from '../shaders/terrain.vert.glsl?raw';
import terrainFrag from '../shaders/terrain.frag.glsl?raw';
import waterVert from '../shaders/water.vert.glsl?raw';
import waterFrag from '../shaders/water.frag.glsl?raw';
import foliageVert from '../shaders/foliage.vert.glsl?raw';
import foliageFrag from '../shaders/foliage.frag.glsl?raw';
import {
  QUALITY_CONFIGS,
  type ChunkRequest,
  type ChunkResponse,
  type QualityPreset,
} from '../types/sim';
import { CHUNK_SIZE, WATER_LEVEL } from './Airfields';

interface ChunkEntry {
  key: string;
  cx: number;
  cz: number;
  lod: 0 | 1;
  group: THREE.Group;
  terrainMesh: THREE.Mesh;
  waterMesh: THREE.Mesh | null;
  coniferMesh: THREE.InstancedMesh | null;
  broadleafMesh: THREE.InstancedMesh | null;
}

function mergeGeometriesWithMasks(
  parts: { geo: THREE.BufferGeometry; maskMin: number; maskMax: number; partTint: number }[]
): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;

  for (const p of parts) {
    const pos = p.geo.getAttribute('position');
    totalVerts += pos.count;
    totalIndices += p.geo.index ? p.geo.index.count : pos.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const canopyMask = new Float32Array(totalVerts);
  const partTint = new Float32Array(totalVerts);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  // Compute total height span for smooth canopy mask mapping
  let maxH = 1;
  for (const p of parts) {
    const pos = p.geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > maxH) maxH = y;
    }
  }

  for (const p of parts) {
    const pos = p.geo.getAttribute('position');
    const norm = p.geo.getAttribute('normal');
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const dst = (vOffset + i) * 3;
      const y = pos.getY(i);
      positions[dst + 0] = pos.getX(i);
      positions[dst + 1] = y;
      positions[dst + 2] = pos.getZ(i);

      normals[dst + 0] = norm.getX(i);
      normals[dst + 1] = norm.getY(i);
      normals[dst + 2] = norm.getZ(i);

      const hNorm = Math.max(0, Math.min(1, y / maxH));
      canopyMask[vOffset + i] = p.maskMin + (p.maskMax - p.maskMin) * hNorm;
      partTint[vOffset + i] = p.partTint;
    }

    if (p.geo.index) {
      const idx = p.geo.index;
      for (let i = 0; i < idx.count; i++) {
        indices[iOffset + i] = idx.getX(i) + vOffset;
      }
      iOffset += idx.count;
    } else {
      for (let i = 0; i < count; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += count;
    }

    vOffset += count;
    p.geo.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('aCanopyMask', new THREE.BufferAttribute(canopyMask, 1));
  out.setAttribute('aPartTint', new THREE.BufferAttribute(partTint, 1));
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  return out;
}

function createConiferGeometry(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.18, 0.34, 4.2, 5, 1);
  trunk.translate(0, 2.1, 0);

  const tier1 = new THREE.ConeGeometry(3.2, 5.2, 7, 1);
  tier1.translate(0, 5.2, 0);

  const tier2 = new THREE.ConeGeometry(2.6, 4.6, 7, 1);
  tier2.translate(0, 8.2, 0);

  const tier3 = new THREE.ConeGeometry(1.9, 4.1, 6, 1);
  tier3.translate(0, 10.9, 0);

  const tier4 = new THREE.ConeGeometry(1.15, 3.2, 6, 1);
  tier4.translate(0, 13.1, 0);

  return mergeGeometriesWithMasks([
    { geo: trunk, maskMin: 0.0, maskMax: 0.25, partTint: 0.0 },
    { geo: tier1, maskMin: 0.2, maskMax: 0.55, partTint: 1.0 },
    { geo: tier2, maskMin: 0.42, maskMax: 0.76, partTint: 1.0 },
    { geo: tier3, maskMin: 0.65, maskMax: 0.92, partTint: 1.0 },
    { geo: tier4, maskMin: 0.80, maskMax: 1.0, partTint: 1.0 },
  ]);
}

function createBroadleafGeometry(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.24, 0.42, 4.4, 5, 1);
  trunk.translate(0, 2.2, 0);

  const crownMain = new THREE.IcosahedronGeometry(3.15, 1);
  crownMain.scale(1.05, 0.92, 1.05);
  crownMain.translate(0, 6.2, 0);

  const crownLeft = new THREE.IcosahedronGeometry(2.15, 0);
  crownLeft.translate(-1.85, 5.4, 0.9);

  const crownRight = new THREE.IcosahedronGeometry(2.05, 0);
  crownRight.translate(1.75, 5.6, -1.05);

  return mergeGeometriesWithMasks([
    { geo: trunk, maskMin: 0.0, maskMax: 0.35, partTint: 0.0 },
    { geo: crownMain, maskMin: 0.4, maskMax: 1.0, partTint: 1.0 },
    { geo: crownLeft, maskMin: 0.35, maskMax: 0.88, partTint: 1.0 },
    { geo: crownRight, maskMin: 0.38, maskMax: 0.92, partTint: 1.0 },
  ]);
}

export class ChunkManager {
  public readonly root = new THREE.Group();
  public readonly terrainMaterial: THREE.ShaderMaterial;
  public readonly waterMaterial: THREE.ShaderMaterial;
  public readonly foliageMaterial: THREE.ShaderMaterial;

  private readonly coniferGeometry: THREE.BufferGeometry;
  private readonly broadleafGeometry: THREE.BufferGeometry;
  private readonly workers: Worker[] = [];
  private readonly workerBusy: boolean[] = [];
  private readonly chunks = new Map<string, ChunkEntry>();
  private readonly inflightKeys = new Set<string>();
  private pendingQueue: ChunkRequest[] = [];

  private nextJobId = 1;
  private generation = 1;
  private quality: QualityPreset;
  private seed: number;
  private originX = 0;
  private originZ = 0;
  private lastCenterCx = NaN;
  private lastCenterCz = NaN;

  constructor(quality: QualityPreset, seed: number) {
    this.quality = quality;
    this.seed = seed;

    const sharedFogDensity = 0.000145;
    const defaultSunDir = new THREE.Vector3(0.92, 0.22, -0.32).normalize();
    const defaultSunCol = new THREE.Color(1.0, 0.72, 0.42);
    const defaultZenith = new THREE.Color(0.06, 0.19, 0.48);
    const defaultHorizon = new THREE.Color(0.76, 0.56, 0.42);
    const defaultGround = new THREE.Color(0.11, 0.10, 0.08);

    // Terrain ShaderMaterial integrating Three.js PCFSoftShadowMap uniforms
    const terrainUniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.lights,
      {
        uWorldOriginOffset: { value: new THREE.Vector2(0, 0) },
        uSunDir: { value: defaultSunDir.clone() },
        uSunColor: { value: defaultSunCol.clone() },
        uSkyZenith: { value: defaultZenith.clone() },
        uHorizonColor: { value: defaultHorizon.clone() },
        uGroundBounce: { value: defaultGround.clone() },
        uSunIntensity: { value: 1.5 },
        uAmbientIntensity: { value: 0.75 },
        uFogDensity: { value: sharedFogDensity },
        uWaterLevel: { value: WATER_LEVEL },
      },
    ]);

    this.terrainMaterial = new THREE.ShaderMaterial({
      vertexShader: terrainVert,
      fragmentShader: terrainFrag,
      uniforms: terrainUniforms,
      lights: true,
      side: THREE.FrontSide,
    });

    this.waterMaterial = new THREE.ShaderMaterial({
      vertexShader: waterVert,
      fragmentShader: waterFrag,
      uniforms: {
        uWorldOriginOffset: { value: new THREE.Vector2(0, 0) },
        uSunDir: { value: defaultSunDir.clone() },
        uSunColor: { value: defaultSunCol.clone() },
        uSkyZenith: { value: defaultZenith.clone() },
        uHorizonColor: { value: defaultHorizon.clone() },
        uWindDir: { value: new THREE.Vector2(1, 0) },
        uWindSpeed: { value: 4.0 },
        uTime: { value: 0 },
        uSunIntensity: { value: 1.5 },
        uFogDensity: { value: sharedFogDensity },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    this.foliageMaterial = new THREE.ShaderMaterial({
      vertexShader: foliageVert,
      fragmentShader: foliageFrag,
      uniforms: {
        uWorldOriginOffset: { value: new THREE.Vector2(0, 0) },
        uSunDir: { value: defaultSunDir.clone() },
        uSunColor: { value: defaultSunCol.clone() },
        uSkyZenith: { value: defaultZenith.clone() },
        uHorizonColor: { value: defaultHorizon.clone() },
        uGroundBounce: { value: defaultGround.clone() },
        uWindDir: { value: new THREE.Vector2(1, 0) },
        uWindSpeed: { value: 4.0 },
        uTime: { value: 0 },
        uSunIntensity: { value: 1.5 },
        uAmbientIntensity: { value: 0.75 },
        uFogDensity: { value: sharedFogDensity },
      },
      side: THREE.FrontSide,
    });

    this.coniferGeometry = createConiferGeometry();
    this.broadleafGeometry = createBroadleafGeometry();

    // Spin up Web Worker pool (2–4 workers depending on CPU cores)
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    const workerCount = Math.min(4, Math.max(2, cores - 1));
    for (let i = 0; i < workerCount; i++) {
      const w = new Worker(new URL('./TerrainWorker.ts', import.meta.url), { type: 'module' });
      const idx = i;
      w.onmessage = (ev: MessageEvent<ChunkResponse>) => {
        this.workerBusy[idx] = false;
        this.handleChunkResponse(ev.data);
        this.dispatchJobs();
      };
      w.onerror = (err) => {
        console.error('[TerrainWorker error]', err);
        this.workerBusy[idx] = false;
        this.dispatchJobs();
      };
      this.workers.push(w);
      this.workerBusy.push(false);
    }
  }

  public syncAtmosphere(params: {
    sunDir: THREE.Vector3;
    sunColor: THREE.Color;
    skyZenith: THREE.Color;
    horizonColor: THREE.Color;
    groundBounce: THREE.Color;
    sunIntensity: number;
    ambientIntensity: number;
    fogDensity: number;
    windDirX: number;
    windDirZ: number;
    windSpeed: number;
    time: number;
  }): void {
    const tU = this.terrainMaterial.uniforms;
    tU.uSunDir.value.copy(params.sunDir);
    tU.uSunColor.value.copy(params.sunColor);
    tU.uSkyZenith.value.copy(params.skyZenith);
    tU.uHorizonColor.value.copy(params.horizonColor);
    tU.uGroundBounce.value.copy(params.groundBounce);
    tU.uSunIntensity.value = params.sunIntensity;
    tU.uAmbientIntensity.value = params.ambientIntensity;
    tU.uFogDensity.value = params.fogDensity;

    const wU = this.waterMaterial.uniforms;
    wU.uSunDir.value.copy(params.sunDir);
    wU.uSunColor.value.copy(params.sunColor);
    wU.uSkyZenith.value.copy(params.skyZenith);
    wU.uHorizonColor.value.copy(params.horizonColor);
    wU.uWindDir.value.set(params.windDirX, params.windDirZ);
    wU.uWindSpeed.value = params.windSpeed;
    wU.uTime.value = params.time;
    wU.uSunIntensity.value = params.sunIntensity;
    wU.uFogDensity.value = params.fogDensity;

    const fU = this.foliageMaterial.uniforms;
    fU.uSunDir.value.copy(params.sunDir);
    fU.uSunColor.value.copy(params.sunColor);
    fU.uSkyZenith.value.copy(params.skyZenith);
    fU.uHorizonColor.value.copy(params.horizonColor);
    fU.uGroundBounce.value.copy(params.groundBounce);
    fU.uWindDir.value.set(params.windDirX, params.windDirZ);
    fU.uWindSpeed.value = params.windSpeed;
    fU.uTime.value = params.time;
    fU.uSunIntensity.value = params.sunIntensity;
    fU.uAmbientIntensity.value = params.ambientIntensity;
    fU.uFogDensity.value = params.fogDensity;
  }

  public applyOriginShift(originX: number, originZ: number): void {
    this.originX = originX;
    this.originZ = originZ;

    this.terrainMaterial.uniforms.uWorldOriginOffset.value.set(originX, originZ);
    this.waterMaterial.uniforms.uWorldOriginOffset.value.set(originX, originZ);
    this.foliageMaterial.uniforms.uWorldOriginOffset.value.set(originX, originZ);

    for (const entry of this.chunks.values()) {
      entry.group.position.set(
        entry.cx * CHUNK_SIZE - originX,
        0,
        entry.cz * CHUNK_SIZE - originZ
      );
    }
  }

  public setQuality(quality: QualityPreset): void {
    if (this.quality === quality) return;
    this.quality = quality;
    this.rebuildAllChunks();
  }

  public setSeed(seed: number): void {
    if (this.seed === seed) return;
    this.seed = seed;
    this.rebuildAllChunks();
  }

  public rebuildAllChunks(): void {
    this.generation++;
    this.pendingQueue = [];
    this.inflightKeys.clear();
    for (const entry of this.chunks.values()) {
      this.disposeChunkEntry(entry);
    }
    this.chunks.clear();
    this.lastCenterCx = NaN;
    this.lastCenterCz = NaN;
  }

  public update(worldX: number, worldZ: number): void {
    const centerCx = Math.floor(worldX / CHUNK_SIZE);
    const centerCz = Math.floor(worldZ / CHUNK_SIZE);

    if (centerCx === this.lastCenterCx && centerCz === this.lastCenterCz) {
      this.dispatchJobs();
      return;
    }

    this.lastCenterCx = centerCx;
    this.lastCenterCz = centerCz;

    const cfg = QUALITY_CONFIGS[this.quality];
    const farR = cfg.farRadius;
    const nearR = cfg.nearRadius;
    const evictR = farR + 1.5;

    // 1. Evict chunks well outside far radius
    for (const [key, entry] of this.chunks.entries()) {
      const dist = Math.hypot(entry.cx - centerCx, entry.cz - centerCz);
      if (dist > evictR) {
        this.disposeChunkEntry(entry);
        this.chunks.delete(key);
      }
    }

    // 2. Build distance-prioritized request queue
    const desired: { cx: number; cz: number; lod: 0 | 1; distSq: number }[] = [];
    for (let dz = -farR; dz <= farR; dz++) {
      for (let dx = -farR; dx <= farR; dx++) {
        const dist = Math.hypot(dx, dz);
        if (dist > farR + 0.35) continue;
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        const lod: 0 | 1 = dist <= nearR + 0.35 ? 0 : 1;
        const key = `${cx},${cz}`;
        const existing = this.chunks.get(key);
        const inflightKey = `${this.generation}:${cx},${cz}:${lod}`;

        if (existing && existing.lod === lod) continue;
        if (this.inflightKeys.has(inflightKey)) continue;

        desired.push({ cx, cz, lod, distSq: dx * dx + dz * dz });
      }
    }

    // Prioritize LOD 0 closest chunks immediately around runway/aircraft
    desired.sort((a, b) => a.distSq - b.distSq);

    this.pendingQueue = desired.map((d) => ({
      jobId: (this.generation << 20) | (this.nextJobId++ & 0xfffff),
      cx: d.cx,
      cz: d.cz,
      lod: d.lod,
      seed: this.seed,
      foliageDensity: cfg.foliageDensity,
    }));

    this.dispatchJobs();
  }

  private dispatchJobs(): void {
    for (let i = 0; i < this.workers.length; i++) {
      if (this.workerBusy[i]) continue;
      const req = this.pendingQueue.shift();
      if (!req) break;

      const inflightKey = `${this.generation}:${req.cx},${req.cz}:${req.lod}`;
      this.inflightKeys.add(inflightKey);
      this.workerBusy[i] = true;
      this.workers[i].postMessage(req);
    }
  }

  private handleChunkResponse(res: ChunkResponse): void {
    const resGen = res.jobId >>> 20;
    const inflightKey = `${resGen}:${res.cx},${res.cz}:${res.lod}`;
    this.inflightKeys.delete(inflightKey);

    // Discard stale responses from previous quality/seed generation
    if (resGen !== this.generation) return;

    const cfg = QUALITY_CONFIGS[this.quality];
    if (!Number.isNaN(this.lastCenterCx)) {
      const dist = Math.hypot(res.cx - this.lastCenterCx, res.cz - this.lastCenterCz);
      if (dist > cfg.farRadius + 1.5) return;
    }

    const key = `${res.cx},${res.cz}`;
    const existing = this.chunks.get(key);

    // Build terrain BufferGeometry
    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.BufferAttribute(res.positions, 3));
    tGeo.setAttribute('normal', new THREE.BufferAttribute(res.normals, 3));
    tGeo.setAttribute('aWaterMask', new THREE.BufferAttribute(res.waterMask, 1));
    tGeo.setIndex(new THREE.BufferAttribute(res.indices, 1));
    tGeo.computeBoundingSphere();

    const terrainMesh = new THREE.Mesh(tGeo, this.terrainMaterial);
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = false;
    terrainMesh.matrixAutoUpdate = false;
    terrainMesh.updateMatrix();

    const group = new THREE.Group();
    group.position.set(
      res.cx * CHUNK_SIZE - this.originX,
      0,
      res.cz * CHUNK_SIZE - this.originZ
    );
    group.add(terrainMesh);

    // Optional water surface tile
    let waterMesh: THREE.Mesh | null = null;
    if (res.hasWater && res.waterPositions && res.waterDepths && res.waterIndices) {
      const wGeo = new THREE.BufferGeometry();
      wGeo.setAttribute('position', new THREE.BufferAttribute(res.waterPositions, 3));
      wGeo.setAttribute('aBedDepth', new THREE.BufferAttribute(res.waterDepths, 1));
      wGeo.setIndex(new THREE.BufferAttribute(res.waterIndices, 1));
      wGeo.computeBoundingSphere();

      waterMesh = new THREE.Mesh(wGeo, this.waterMaterial);
      waterMesh.renderOrder = 2;
      waterMesh.matrixAutoUpdate = false;
      waterMesh.updateMatrix();
      group.add(waterMesh);
    }

    // GPU-Instanced multi-species foliage (LOD 0)
    let coniferMesh: THREE.InstancedMesh | null = null;
    if (res.coniferCount > 0) {
      coniferMesh = new THREE.InstancedMesh(
        this.coniferGeometry,
        this.foliageMaterial,
        res.coniferCount
      );
      coniferMesh.instanceMatrix = new THREE.InstancedBufferAttribute(res.coniferMatrices, 16);
      coniferMesh.instanceColor = new THREE.InstancedBufferAttribute(res.coniferColors, 3);
      coniferMesh.castShadow = false;
      coniferMesh.receiveShadow = false;
      coniferMesh.frustumCulled = true;
      coniferMesh.computeBoundingSphere();
      group.add(coniferMesh);
    }

    let broadleafMesh: THREE.InstancedMesh | null = null;
    if (res.broadleafCount > 0) {
      broadleafMesh = new THREE.InstancedMesh(
        this.broadleafGeometry,
        this.foliageMaterial,
        res.broadleafCount
      );
      broadleafMesh.instanceMatrix = new THREE.InstancedBufferAttribute(res.broadleafMatrices, 16);
      broadleafMesh.instanceColor = new THREE.InstancedBufferAttribute(res.broadleafColors, 3);
      broadleafMesh.castShadow = false;
      broadleafMesh.receiveShadow = false;
      broadleafMesh.frustumCulled = true;
      broadleafMesh.computeBoundingSphere();
      group.add(broadleafMesh);
    }

    // Zero-flicker swap: add replacement mesh first, then dispose previous LOD
    this.root.add(group);
    if (existing) {
      this.disposeChunkEntry(existing);
    }

    this.chunks.set(key, {
      key,
      cx: res.cx,
      cz: res.cz,
      lod: res.lod,
      group,
      terrainMesh,
      waterMesh,
      coniferMesh,
      broadleafMesh,
    });
  }

  private disposeChunkEntry(entry: ChunkEntry): void {
    this.root.remove(entry.group);
    entry.terrainMesh.geometry.dispose();
    if (entry.waterMesh) entry.waterMesh.geometry.dispose();
    if (entry.coniferMesh) entry.coniferMesh.dispose();
    if (entry.broadleafMesh) entry.broadleafMesh.dispose();
  }

  public getStats(): { loadedChunks: number; totalTrees: number } {
    let trees = 0;
    for (const c of this.chunks.values()) {
      if (c.coniferMesh) trees += c.coniferMesh.count;
      if (c.broadleafMesh) trees += c.broadleafMesh.count;
    }
    return { loadedChunks: this.chunks.size, totalTrees: trees };
  }

  public dispose(): void {
    for (const w of this.workers) {
      w.terminate();
    }
    this.workers.length = 0;
    for (const entry of this.chunks.values()) {
      this.disposeChunkEntry(entry);
    }
    this.chunks.clear();
    this.coniferGeometry.dispose();
    this.broadleafGeometry.dispose();
    this.terrainMaterial.dispose();
    this.waterMaterial.dispose();
    this.foliageMaterial.dispose();
  }
}
