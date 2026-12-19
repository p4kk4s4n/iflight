import * as THREE from 'three';
import skyVert from '../shaders/sky.vert.glsl?raw';
import skyFrag from '../shaders/sky.frag.glsl?raw';
import cloudsVert from '../shaders/clouds.vert.glsl?raw';
import cloudsFrag from '../shaders/clouds.frag.glsl?raw';
import cumulusVert from '../shaders/cumulus.vert.glsl?raw';
import cumulusFrag from '../shaders/cumulus.frag.glsl?raw';
import { QUALITY_CONFIGS, type QualityPreset, type TimeOfDayPreset } from '../types/sim';
import { mulberry32 } from './Noise';

export interface AtmosphereState {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  zenithColor: THREE.Color;
  horizonColor: THREE.Color;
  groundColor: THREE.Color;
  sunIntensity: number;
  ambientIntensity: number;
  fogDensity: number;
}

interface TimePresetPalette {
  elevDeg: number;
  azimDeg: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  ground: THREE.Color;
  sunColor: THREE.Color;
  cloudLit: THREE.Color;
  cloudShadow: THREE.Color;
  mie: number;
  stars: number;
  sunIntensity: number;
  ambientIntensity: number;
  fogDensity: number;
  cloudOpacity: number;
  exposure: number;
}

const TIME_PRESETS: Record<TimeOfDayPreset, TimePresetPalette> = {
  dawn: {
    elevDeg: 10.5,
    azimDeg: 74,
    zenith: new THREE.Color(0.035, 0.145, 0.52),
    horizon: new THREE.Color(0.82, 0.44, 0.24),
    ground: new THREE.Color(0.09, 0.08, 0.075),
    sunColor: new THREE.Color(1.0, 0.69, 0.36),
    cloudLit: new THREE.Color(1.12, 0.84, 0.62),
    cloudShadow: new THREE.Color(0.24, 0.26, 0.38),
    mie: 0.52,
    stars: 0.08,
    sunIntensity: 1.85,
    ambientIntensity: 0.72,
    fogDensity: 0.000095,
    cloudOpacity: 0.68,
    exposure: 0.96,
  },
  noon: {
    elevDeg: 58,
    azimDeg: 152,
    zenith: new THREE.Color(0.055, 0.26, 0.78),
    horizon: new THREE.Color(0.48, 0.68, 0.88),
    ground: new THREE.Color(0.14, 0.16, 0.13),
    sunColor: new THREE.Color(1.0, 0.96, 0.89),
    cloudLit: new THREE.Color(1.05, 1.04, 1.02),
    cloudShadow: new THREE.Color(0.36, 0.44, 0.58),
    mie: 0.32,
    stars: 0.0,
    sunIntensity: 2.35,
    ambientIntensity: 0.88,
    fogDensity: 0.000085,
    cloudOpacity: 0.62,
    exposure: 0.92,
  },
  sunset: {
    elevDeg: 6.2,
    azimDeg: 262,
    zenith: new THREE.Color(0.045, 0.095, 0.36),
    horizon: new THREE.Color(0.92, 0.34, 0.16),
    ground: new THREE.Color(0.07, 0.055, 0.06),
    sunColor: new THREE.Color(1.0, 0.52, 0.22),
    cloudLit: new THREE.Color(1.18, 0.64, 0.38),
    cloudShadow: new THREE.Color(0.20, 0.16, 0.30),
    mie: 0.65,
    stars: 0.22,
    sunIntensity: 1.7,
    ambientIntensity: 0.64,
    fogDensity: 0.000105,
    cloudOpacity: 0.74,
    exposure: 0.98,
  },
  twilight: {
    elevDeg: -1.6,
    azimDeg: 282,
    zenith: new THREE.Color(0.012, 0.025, 0.095),
    horizon: new THREE.Color(0.14, 0.18, 0.38),
    ground: new THREE.Color(0.012, 0.016, 0.028),
    sunColor: new THREE.Color(0.92, 0.42, 0.36),
    cloudLit: new THREE.Color(0.34, 0.26, 0.46),
    cloudShadow: new THREE.Color(0.04, 0.055, 0.12),
    mie: 0.58,
    stars: 1.0,
    sunIntensity: 0.42,
    ambientIntensity: 0.42,
    fogDensity: 0.000115,
    cloudOpacity: 0.52,
    exposure: 1.18,
  },
};

const CYCLE_ORDER: readonly TimeOfDayPreset[] = ['dawn', 'noon', 'sunset', 'twilight'];
const CLOUD_FIELD_SIZE = 9200;

interface CumulusClusterData {
  baseX: number;
  baseY: number;
  baseZ: number;
  puffs: { ox: number; oy: number; oz: number; scale: number; shade: number; seed: number; opacity: number }[];
}

export class SkySystem {
  public readonly skyGroup = new THREE.Group();
  public readonly cloudGroup = new THREE.Group();
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly atmosphere: AtmosphereState;
  public targetExposure = 1.05;

  private readonly skyMat: THREE.ShaderMaterial;
  private readonly cirrusMat: THREE.ShaderMaterial;
  private readonly cumulusMat: THREE.ShaderMaterial;
  private readonly skyMesh: THREE.Mesh;
  private readonly cirrusMesh: THREE.Mesh;
  private cumulusMesh: THREE.InstancedMesh | null = null;
  private cumulusClusters: CumulusClusterData[] = [];
  private puffCount = 0;

  private preset: TimeOfDayPreset;
  private quality: QualityPreset;
  private cyclePhase = 0; // 0..4 looping across CYCLE_ORDER
  private elapsed = 0;
  private windOffset = new THREE.Vector2(0, 0);

  constructor(preset: TimeOfDayPreset, quality: QualityPreset, shadowSize: number) {
    this.preset = preset;
    this.quality = quality;
    this.cyclePhase = CYCLE_ORDER.indexOf(preset);

    this.atmosphere = {
      sunDir: new THREE.Vector3(0.92, 0.2, -0.3).normalize(),
      sunColor: new THREE.Color(),
      zenithColor: new THREE.Color(),
      horizonColor: new THREE.Color(),
      groundColor: new THREE.Color(),
      sunIntensity: 1.8,
      ambientIntensity: 0.72,
      fogDensity: 0.000145,
    };

    // Physical Rayleigh + Mie Sky Dome
    const skyGeo = new THREE.SphereGeometry(16000, 40, 24);
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      uniforms: {
        uSunDir: { value: new THREE.Vector3() },
        uZenithColor: { value: new THREE.Color() },
        uHorizonColor: { value: new THREE.Color() },
        uGroundColor: { value: new THREE.Color() },
        uSunColor: { value: new THREE.Color() },
        uMieIntensity: { value: 1.0 },
        uStarIntensity: { value: 0.0 },
        uTime: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, this.skyMat);
    this.skyMesh.renderOrder = -10;
    this.skyGroup.add(this.skyMesh);

    // High-altitude FBM Cirrus / Stratus Dome
    const cirrusGeo = new THREE.SphereGeometry(14200, 32, 18);
    this.cirrusMat = new THREE.ShaderMaterial({
      vertexShader: cloudsVert,
      fragmentShader: cloudsFrag,
      uniforms: {
        uSunDir: { value: new THREE.Vector3() },
        uSunColor: { value: new THREE.Color() },
        uCloudLitColor: { value: new THREE.Color() },
        uCloudShadowColor: { value: new THREE.Color() },
        uWindOffset: { value: new THREE.Vector2() },
        uTime: { value: 0 },
        uOpacity: { value: 0.65 },
      },
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.cirrusMesh = new THREE.Mesh(cirrusGeo, this.cirrusMat);
    this.cirrusMesh.renderOrder = -5;
    this.skyGroup.add(this.cirrusMesh);

    // Mid-altitude 3D Cumulus Cloud Puff Material
    this.cumulusMat = new THREE.ShaderMaterial({
      vertexShader: cumulusVert,
      fragmentShader: cumulusFrag,
      uniforms: {
        uSunDir: { value: new THREE.Vector3() },
        uSunColor: { value: new THREE.Color() },
        uCloudLitColor: { value: new THREE.Color() },
        uCloudShadowColor: { value: new THREE.Color() },
        uHorizonColor: { value: new THREE.Color() },
        uFogDensity: { value: 0.000145 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    // Primary Directional Sun Light with tight texel-snapped aircraft-following shadow frustum
    this.sunLight = new THREE.DirectionalLight(0xffffff, 2.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 520;
    this.sunLight.shadow.camera.left = -140;
    this.sunLight.shadow.camera.right = 140;
    this.sunLight.shadow.camera.top = 140;
    this.sunLight.shadow.camera.bottom = -140;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;

    this.hemiLight = new THREE.HemisphereLight(0x88b0e8, 0x3a3228, 0.85);

    this.rebuildCumulus(quality);
    this.applyPalette(TIME_PRESETS[preset]);
  }

  public setShadowResolution(size: number): void {
    if (this.sunLight.shadow.mapSize.x === size) return;
    this.sunLight.shadow.mapSize.set(size, size);
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  public setQuality(quality: QualityPreset): void {
    if (this.quality === quality) return;
    this.quality = quality;
    this.setShadowResolution(QUALITY_CONFIGS[quality].shadowSize);
    this.rebuildCumulus(quality);
  }

  public setTimeOfDay(preset: TimeOfDayPreset): void {
    this.preset = preset;
    this.cyclePhase = CYCLE_ORDER.indexOf(preset);
    this.applyPalette(TIME_PRESETS[preset]);
  }

  public cycleTimeOfDay(): TimeOfDayPreset {
    const nextIdx = (CYCLE_ORDER.indexOf(this.preset) + 1) % CYCLE_ORDER.length;
    this.setTimeOfDay(CYCLE_ORDER[nextIdx]);
    return this.preset;
  }

  private rebuildCumulus(quality: QualityPreset): void {
    if (this.cumulusMesh) {
      this.cloudGroup.remove(this.cumulusMesh);
      this.cumulusMesh.geometry.dispose();
      this.cumulusMesh.dispose();
      this.cumulusMesh = null;
    }

    const rand = mulberry32(99173);
    const clusterCount = QUALITY_CONFIGS[quality].cumulusCount;
    this.cumulusClusters = [];
    let totalPuffs = 0;

    for (let i = 0; i < clusterCount; i++) {
      // Spread clouds across 9.2 km field at cruising altitude (380 - 1040 m / 1,250 - 3,400 ft)
      const baseX = (rand() - 0.5) * CLOUD_FIELD_SIZE;
      const baseZ = (rand() - 0.5) * CLOUD_FIELD_SIZE;
      const baseY = 390 + rand() * 640;

      const puffInCluster = 6 + Math.floor(rand() * 5);
      const spreadX = 95 + rand() * 145;
      const spreadZ = 80 + rand() * 125;
      const puffs: CumulusClusterData['puffs'] = [];

      for (let p = 0; p < puffInCluster; p++) {
        const ang = rand() * Math.PI * 2;
        const rad = Math.sqrt(rand());
        const ox = Math.cos(ang) * rad * spreadX;
        const oz = Math.sin(ang) * rad * spreadZ;
        // Billowing mound shape: higher puffs toward center
        const oy = (1 - rad * 0.65) * (28 + rand() * 65) - 18;
        const scale = (115 + rand() * 145) * (1 - rad * 0.25);
        const shade = Math.max(0.12, Math.min(1, 0.32 + oy / 95 + rand() * 0.22));
        puffs.push({
          ox,
          oy,
          oz,
          scale,
          shade,
          seed: rand() * 100,
          opacity: 0.42 + rand() * 0.28,
        });
      }

      totalPuffs += puffs.length;
      this.cumulusClusters.push({ baseX, baseY, baseZ, puffs });
    }

    this.puffCount = totalPuffs;
    const planeGeo = new THREE.PlaneGeometry(2, 2);
    const metaArray = new Float32Array(totalPuffs * 4);
    let mi = 0;
    for (const c of this.cumulusClusters) {
      for (const p of c.puffs) {
        metaArray[mi * 4 + 0] = p.seed;
        metaArray[mi * 4 + 1] = p.shade;
        metaArray[mi * 4 + 2] = p.scale;
        metaArray[mi * 4 + 3] = p.opacity;
        mi++;
      }
    }
    planeGeo.setAttribute('aPuffMeta', new THREE.InstancedBufferAttribute(metaArray, 4));

    this.cumulusMesh = new THREE.InstancedMesh(planeGeo, this.cumulusMat, totalPuffs);
    this.cumulusMesh.frustumCulled = false;
    this.cumulusMesh.renderOrder = 3;
    this.cloudGroup.add(this.cumulusMesh);
  }

  private applyPalette(p: TimePresetPalette): void {
    const elev = (p.elevDeg * Math.PI) / 180;
    const azim = (p.azimDeg * Math.PI) / 180;
    const sunDir = new THREE.Vector3(
      Math.cos(elev) * Math.sin(azim),
      Math.sin(elev),
      -Math.cos(elev) * Math.cos(azim)
    ).normalize();

    this.atmosphere.sunDir.copy(sunDir);
    this.atmosphere.sunColor.copy(p.sunColor);
    this.atmosphere.zenithColor.copy(p.zenith);
    this.atmosphere.horizonColor.copy(p.horizon);
    this.atmosphere.groundColor.copy(p.ground);
    this.atmosphere.sunIntensity = p.sunIntensity;
    this.atmosphere.ambientIntensity = p.ambientIntensity;
    this.atmosphere.fogDensity = p.fogDensity;
    this.targetExposure = p.exposure;

    this.skyMat.uniforms.uSunDir.value.copy(sunDir);
    this.skyMat.uniforms.uZenithColor.value.copy(p.zenith);
    this.skyMat.uniforms.uHorizonColor.value.copy(p.horizon);
    this.skyMat.uniforms.uGroundColor.value.copy(p.ground);
    this.skyMat.uniforms.uSunColor.value.copy(p.sunColor);
    this.skyMat.uniforms.uMieIntensity.value = p.mie;
    this.skyMat.uniforms.uStarIntensity.value = p.stars;

    this.cirrusMat.uniforms.uSunDir.value.copy(sunDir);
    this.cirrusMat.uniforms.uSunColor.value.copy(p.sunColor);
    this.cirrusMat.uniforms.uCloudLitColor.value.copy(p.cloudLit);
    this.cirrusMat.uniforms.uCloudShadowColor.value.copy(p.cloudShadow);
    this.cirrusMat.uniforms.uOpacity.value = p.cloudOpacity;

    this.cumulusMat.uniforms.uSunDir.value.copy(sunDir);
    this.cumulusMat.uniforms.uSunColor.value.copy(p.sunColor);
    this.cumulusMat.uniforms.uCloudLitColor.value.copy(p.cloudLit);
    this.cumulusMat.uniforms.uCloudShadowColor.value.copy(p.cloudShadow);
    this.cumulusMat.uniforms.uHorizonColor.value.copy(p.horizon);
    this.cumulusMat.uniforms.uFogDensity.value = p.fogDensity;

    this.sunLight.color.copy(p.sunColor);
    this.sunLight.intensity = p.sunIntensity * 1.45;
    this.hemiLight.color.copy(p.zenith).lerp(p.horizon, 0.45);
    this.hemiLight.groundColor.copy(p.ground);
    this.hemiLight.intensity = p.ambientIntensity * 1.15;
  }

  private blendPalette(a: TimePresetPalette, b: TimePresetPalette, t: number): TimePresetPalette {
    const lerpNum = (x: number, y: number) => x + (y - x) * t;
    let azimDelta = b.azimDeg - a.azimDeg;
    if (azimDelta > 180) azimDelta -= 360;
    if (azimDelta < -180) azimDelta += 360;
    return {
      elevDeg: lerpNum(a.elevDeg, b.elevDeg),
      azimDeg: (a.azimDeg + azimDelta * t + 360) % 360,
      zenith: a.zenith.clone().lerp(b.zenith, t),
      horizon: a.horizon.clone().lerp(b.horizon, t),
      ground: a.ground.clone().lerp(b.ground, t),
      sunColor: a.sunColor.clone().lerp(b.sunColor, t),
      cloudLit: a.cloudLit.clone().lerp(b.cloudLit, t),
      cloudShadow: a.cloudShadow.clone().lerp(b.cloudShadow, t),
      mie: lerpNum(a.mie, b.mie),
      stars: lerpNum(a.stars, b.stars),
      sunIntensity: lerpNum(a.sunIntensity, b.sunIntensity),
      ambientIntensity: lerpNum(a.ambientIntensity, b.ambientIntensity),
      fogDensity: lerpNum(a.fogDensity, b.fogDensity),
      cloudOpacity: lerpNum(a.cloudOpacity, b.cloudOpacity),
      exposure: lerpNum(a.exposure, b.exposure),
    };
  }

  private readonly tmpMat = new THREE.Matrix4();

  /**
   * Volumetric cumulus cloud density query [0..1] in world coordinates
   * matching the exact toroidal cluster field rendered on screen.
   */
  public getCloudDensityAt(wx: number, wy: number, wz: number): number {
    if (wy < 220 || wy > 1250) return 0;
    const halfField = CLOUD_FIELD_SIZE * 0.5;
    let maxDensity = 0;

    for (let i = 0; i < this.cumulusClusters.length; i++) {
      const c = this.cumulusClusters[i];
      let dx = c.baseX + this.windOffset.x * 0.65 - wx;
      let dz = c.baseZ + this.windOffset.y * 0.65 - wz;
      dx = ((((dx + halfField) % CLOUD_FIELD_SIZE) + CLOUD_FIELD_SIZE) % CLOUD_FIELD_SIZE) - halfField;
      dz = ((((dz + halfField) % CLOUD_FIELD_SIZE) + CLOUD_FIELD_SIZE) % CLOUD_FIELD_SIZE) - halfField;
      if (dx * dx + dz * dz > 380 * 380) continue;

      for (let p = 0; p < c.puffs.length; p++) {
        const pf = c.puffs[p];
        const px = dx + pf.ox;
        const py = c.baseY + pf.oy - wy;
        const pz = dz + pf.oz;
        const r = pf.scale * 0.78;
        const distSq = px * px + py * py + pz * pz;
        if (distSq < r * r) {
          const d = 1 - Math.sqrt(distSq) / r;
          const smooth = d * d * (3 - 2 * d);
          if (smooth > maxDensity) maxDensity = smooth;
        }
      }
    }
    return maxDensity;
  }

  public update(
    dt: number,
    sunCycle: boolean,
    aircraftWorldX: number,
    aircraftWorldY: number,
    aircraftWorldZ: number,
    originX: number,
    originZ: number,
    camRenderPos: THREE.Vector3,
    windX: number,
    windZ: number
  ): void {
    this.elapsed += dt;
    this.windOffset.x += windX * dt;
    this.windOffset.y += windZ * dt;

    if (sunCycle) {
      // Smooth slow day cycle (~1 full loop every 3.5 minutes)
      this.cyclePhase = (this.cyclePhase + dt * 0.019) % CYCLE_ORDER.length;
      const i0 = Math.floor(this.cyclePhase);
      const i1 = (i0 + 1) % CYCLE_ORDER.length;
      const frac = this.cyclePhase - i0;
      const smoothFrac = frac * frac * (3 - 2 * frac);
      this.applyPalette(this.blendPalette(TIME_PRESETS[CYCLE_ORDER[i0]], TIME_PRESETS[CYCLE_ORDER[i1]], smoothFrac));
    }

    this.skyMat.uniforms.uTime.value = this.elapsed;
    this.cirrusMat.uniforms.uTime.value = this.elapsed;
    this.cirrusMat.uniforms.uWindOffset.value.copy(this.windOffset);

    // Keep sky & cirrus domes centered on camera
    this.skyGroup.position.copy(camRenderPos);

    // Wrap drifting 3D cumulus cloud field smoothly around aircraft in world space
    if (this.cumulusMesh && this.puffCount > 0) {
      const halfField = CLOUD_FIELD_SIZE * 0.5;
      let idx = 0;
      for (const c of this.cumulusClusters) {
        let wx = c.baseX + this.windOffset.x * 0.65 - aircraftWorldX;
        let wz = c.baseZ + this.windOffset.y * 0.65 - aircraftWorldZ;
        wx = (((wx + halfField) % CLOUD_FIELD_SIZE) + CLOUD_FIELD_SIZE) % CLOUD_FIELD_SIZE - halfField;
        wz = (((wz + halfField) % CLOUD_FIELD_SIZE) + CLOUD_FIELD_SIZE) % CLOUD_FIELD_SIZE - halfField;
        const cxRender = wx + aircraftWorldX - originX;
        const czRender = wz + aircraftWorldZ - originZ;

        for (const p of c.puffs) {
          this.tmpMat.makeTranslation(cxRender + p.ox, c.baseY + p.oy, czRender + p.oz);
          this.cumulusMesh.setMatrixAt(idx++, this.tmpMat);
        }
      }
      this.cumulusMesh.instanceMatrix.needsUpdate = true;
    }

    // Snap directional shadow camera target to texel grid around aircraft to prevent shadow swimming
    const renderX = aircraftWorldX - originX;
    const renderZ = aircraftWorldZ - originZ;
    const frustumSize = 280;
    const texelSize = frustumSize / Math.max(512, this.sunLight.shadow.mapSize.x);
    const snapX = Math.round(renderX / texelSize) * texelSize;
    const snapZ = Math.round(renderZ / texelSize) * texelSize;
    const snapY = Math.max(18, Math.min(360, aircraftWorldY));

    this.sunLight.target.position.set(snapX, snapY, snapZ);
    this.sunLight.position.set(
      snapX + this.atmosphere.sunDir.x * 240,
      snapY + Math.max(this.atmosphere.sunDir.y, 0.14) * 240,
      snapZ + this.atmosphere.sunDir.z * 240
    );
    this.sunLight.target.updateMatrixWorld();
  }

  public dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.cirrusMesh.geometry.dispose();
    this.cirrusMat.dispose();
    if (this.cumulusMesh) {
      this.cumulusMesh.geometry.dispose();
      this.cumulusMesh.dispose();
    }
    this.cumulusMat.dispose();
  }
}
