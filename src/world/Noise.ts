import type { SurfaceType } from '../types/sim';
import {
  ALPINE_LAKE_CENTER,
  WATER_LEVEL,
  evaluateAirfieldBlend,
  evaluateWaterwayCarve,
  getRunwaySurfaceAt,
} from './Airfields';

// Deterministic Mulberry32 PRNG
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 2D Simplex Noise constants
const F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
const G2 = (3.0 - Math.sqrt(3.0)) / 6.0;
const GRAD2 = new Float32Array([
  1, 1, -1, 1, 1, -1, -1, -1,
  1, 0, -1, 0, 1, 0, -1, 0,
  0, 1, 0, -1, 0, 1, 0, -1,
]);

interface PermTable {
  perm: Uint8Array;
  permMod12: Uint8Array;
}

const permCache = new Map<number, PermTable>();

function getPermTable(seed: number): PermTable {
  const key = seed | 0;
  const cached = permCache.get(key);
  if (cached) return cached;

  const rand = mulberry32(key ^ 0x9e3779b9);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }

  const perm = new Uint8Array(512);
  const permMod12 = new Uint8Array(512);
  for (let i = 0; i < 512; i++) {
    perm[i] = p[i & 255];
    permMod12[i] = perm[i] % 12;
  }

  const table = { perm, permMod12 };
  permCache.set(key, table);
  return table;
}

export function simplex2D(xin: number, yin: number, seed: number): number {
  const { perm, permMod12 } = getPermTable(seed);
  const s = (xin + yin) * F2;
  const i = Math.floor(xin + s);
  const j = Math.floor(yin + s);
  const t = (i + j) * G2;
  const X0 = i - t;
  const Y0 = j - t;
  const x0 = xin - X0;
  const y0 = yin - Y0;

  let i1 = 0;
  let j1 = 1;
  if (x0 > y0) {
    i1 = 1;
    j1 = 0;
  }

  const x1 = x0 - i1 + G2;
  const y1 = y0 - j1 + G2;
  const x2 = x0 - 1.0 + 2.0 * G2;
  const y2 = y0 - 1.0 + 2.0 * G2;

  const ii = i & 255;
  const jj = j & 255;

  let n0 = 0;
  let t0 = 0.5 - x0 * x0 - y0 * y0;
  if (t0 >= 0) {
    const gi0 = permMod12[ii + perm[jj]] * 2;
    t0 *= t0;
    n0 = t0 * t0 * (GRAD2[gi0] * x0 + GRAD2[gi0 + 1] * y0);
  }

  let n1 = 0;
  let t1 = 0.5 - x1 * x1 - y1 * y1;
  if (t1 >= 0) {
    const gi1 = permMod12[ii + i1 + perm[jj + j1]] * 2;
    t1 *= t1;
    n1 = t1 * t1 * (GRAD2[gi1] * x1 + GRAD2[gi1 + 1] * y1);
  }

  let n2 = 0;
  let t2 = 0.5 - x2 * x2 - y2 * y2;
  if (t2 >= 0) {
    const gi2 = permMod12[ii + 1 + perm[jj + 1]] * 2;
    t2 *= t2;
    n2 = t2 * t2 * (GRAD2[gi2] * x2 + GRAD2[gi2 + 1] * y2);
  }

  return 70.0 * (n0 + n1 + n2);
}

export function fbm2D(x: number, y: number, seed: number, octaves = 5): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * simplex2D(x * freq, y * freq, seed + i * 1013);
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return value / norm;
}

export function ridged2D(x: number, y: number, seed: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let weight = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    let n = 1.0 - Math.abs(simplex2D(x * freq, y * freq, seed + i * 1619));
    n = n * n * weight;
    weight = Math.max(0.18, Math.min(1.0, n * 1.65));
    sum += n * amp;
    norm += amp;
    freq *= 2.08;
    amp *= 0.5;
  }
  return sum / norm;
}

export function domainWarpedFbm(x: number, y: number, seed: number): number {
  const qx = fbm2D(x, y, seed + 17, 3);
  const qy = fbm2D(x + 5.2, y + 1.3, seed + 79, 3);
  return fbm2D(x + qx * 1.35, y + qy * 1.35, seed + 211, 4);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export interface TerrainSample {
  height: number;
  riverMask: number;
  lakeMask: number;
  airfieldBlend: number;
}

/**
 * Deterministic multi-biome terrain evaluator shared between main thread
 * (FlightPhysics, AirfieldBuilder) and TerrainWorker.ts.
 */
export function sampleTerrain(wx: number, wz: number, seed: number): TerrainSample {
  const blend = evaluateAirfieldBlend(wx, wz);

  // Macro coordinate scales
  const mx = wx * 0.00024;
  const mz = wz * 0.00024;

  // Continental mountain envelope (keeps broad valley near Home, dramatic snow peaks framing it)
  const distHome = Math.hypot(wx - 0, wz - 0);
  const valleyBowl = smoothstep(850, 3200, distHome);

  const macroWarp = domainWarpedFbm(mx * 0.85, mz * 0.85, seed + 307);
  const mountainEnvelope = clamp01(
    smoothstep(-0.18, 0.52, macroWarp + valleyBowl * 0.42 - 0.12)
  );

  // Rolling foothills & broad terraced valley floor
  const hills = fbm2D(wx * 0.00055, wz * 0.00055, seed + 521, 5);
  const terrace = Math.sin(hills * 7.0) * 0.015;
  const baseValley = 48 + hills * 92 + terrace * 55;

  // Dramatic sweeping alpine massifs (420m - 620m crests, broad natural ridges instead of narrow spires)
  const ridge = ridged2D(wx * 0.00019 + macroWarp * 0.25, wz * 0.00019 - macroWarp * 0.25, seed + 911, 5);
  const alpineBase = Math.max(0, fbm2D(wx * 0.00018, wz * 0.00018, seed + 773, 4) * 0.55 + 0.45);
  const alpineHeight = (alpineBase * 240 + Math.pow(Math.max(0, ridge), 1.2) * 340) * mountainEnvelope;

  // Fine geological roughness
  const detail = fbm2D(wx * 0.0024, wz * 0.0024, seed + 1301, 3) * (10 + mountainEnvelope * 26);

  // Combine raw land elevation
  let height = baseValley * (0.65 + 0.35 * (1 - mountainEnvelope)) + alpineHeight + detail;

  // Gentle natural scenic framing: boost dramatic alpine backdrop 2.2-6 km north/east of Runway 09
  const backdropRing = smoothstep(2100, 4400, Math.hypot(wx - 2200, wz + 1600));
  const farPeakBoost = (1 - smoothstep(4400, 9000, Math.hypot(wx - 2200, wz + 1600))) * 0.0;
  height += (backdropRing + farPeakBoost) * 0; // kept purely deterministic via noise below

  // -------------------------------------------------------------------------
  // Continuous Sinuous Rivers (domain-warped ridge bands: 1 - |noise|)
  // -------------------------------------------------------------------------
  const rScale = 0.00027;
  const rwX = fbm2D(wx * 0.00036, wz * 0.00036, seed + 2111, 3) * 1.45;
  const rwZ = fbm2D(wx * 0.00036 + 7.3, wz * 0.00036 - 4.1, seed + 2203, 3) * 1.45;
  const riverBandA = 1.0 - Math.abs(simplex2D(wx * rScale + rwX, wz * rScale + rwZ, seed + 2309));
  const riverBandB =
    1.0 - Math.abs(simplex2D(wx * rScale * 1.15 - rwZ * 0.9 + 3.1, wz * rScale * 1.15 + rwX * 0.9 - 1.9, seed + 2411));

  // Scenic main river gracefully curving ~780m south/east of Home Valley Runway 09
  const homeRiverCenterZ =
    780 +
    Math.sin(wx * 0.00072 + 0.4) * 320 +
    Math.cos(wx * 0.00145) * 110 +
    fbm2D(wx * 0.0008, wz * 0.0008, seed + 2609, 2) * 140;
  const distHomeRiver = Math.abs(wz - homeRiverCenterZ);
  const homeRiverMask = 1.0 - smoothstep(95, 260, distHomeRiver);
  const homeRiverChannel = 1.0 - smoothstep(48, 135, distHomeRiver);

  const procRiverMask = Math.max(
    smoothstep(0.84, 0.955, riverBandA),
    smoothstep(0.865, 0.962, riverBandB) * 0.85
  );
  const procRiverChannel = Math.max(
    smoothstep(0.918, 0.986, riverBandA),
    smoothstep(0.93, 0.989, riverBandB) * 0.9
  );

  let riverMask = Math.max(procRiverMask, homeRiverMask);
  let riverChannel = Math.max(procRiverChannel, homeRiverChannel);

  // Carve smooth valley floor + river bed dipping to -7.2m below WATER_LEVEL
  const riverBankInfluence = riverMask * (1 - blend.weight);
  const channelInfluence = riverChannel * (1 - blend.weight);
  if (riverBankInfluence > 0.001) {
    // Lower steep ridges gracefully around river valleys so rivers never slice vertical canyons
    const riverBankTarget = 16 + detail * 0.25;
    height = height + (riverBankTarget - height) * (riverBankInfluence * 0.84);
  }
  if (channelInfluence > 0.001) {
    const bedDepth = -7.2 + simplex2D(wx * 0.015, wz * 0.015, seed + 2819) * 1.1;
    height = height + (bedDepth - height) * channelInfluence;
  }

  // -------------------------------------------------------------------------
  // Carved Alpine Lake adjacent to KALP (Alpine Lake Strip ~4.5 km NE)
  // -------------------------------------------------------------------------
  const lakeDx = wx - ALPINE_LAKE_CENTER.x;
  const lakeDz = wz - ALPINE_LAKE_CENTER.z;
  const lakeWarp = fbm2D(wx * 0.0014, wz * 0.0014, seed + 3001, 3) * 185;
  const lakeDist = Math.hypot(lakeDx, lakeDz) + lakeWarp;
  const lakeMask = (1.0 - smoothstep(ALPINE_LAKE_CENTER.radius * 0.45, ALPINE_LAKE_CENTER.radius * 1.15, lakeDist)) * (1 - blend.weight);
  const lakeBedMask = (1.0 - smoothstep(ALPINE_LAKE_CENTER.radius * 0.22, ALPINE_LAKE_CENTER.radius * 0.88, lakeDist)) * (1 - blend.weight);

  if (lakeMask > 0.001) {
    const shoreTarget = 12 + detail * 0.2;
    height = height + (shoreTarget - height) * (lakeMask * 0.88);
  }
  if (lakeBedMask > 0.001) {
    const lakeBed = -14.5 + simplex2D(wx * 0.01, wz * 0.01, seed + 3109) * 1.8;
    height = height + (lakeBed - height) * lakeBedMask;
  }

  // -------------------------------------------------------------------------
  // Carved Wide & Long Seaplane Waterways (Emerald Fjord, Silver River, Mirror Lake)
  // -------------------------------------------------------------------------
  const waterRunway = evaluateWaterwayCarve(wx, wz);
  const wrBank = waterRunway.bankMask * (1 - blend.weight);
  const wrBed = waterRunway.bedMask * (1 - blend.weight);
  if (wrBank > 0.001) {
    const shore = 9 + detail * 0.14;
    height = height + (shore - height) * (wrBank * 0.90);
    riverMask = Math.max(riverMask, wrBank);
  }
  if (wrBed > 0.001) {
    const bed = -9.5 + simplex2D(wx * 0.009, wz * 0.009, seed + 3313) * 0.9;
    height = height + (bed - height) * wrBed;
  }

  // Gentle approach clearance funnel trimming blocking high ridges
  if (blend.approachCarveWeight > 0.001 && height > blend.approachMaxHeight) {
    height = height + (blend.approachMaxHeight - height) * blend.approachCarveWeight;
  }

  // Smoothstep blend into flattened airfield plateau
  if (blend.weight > 0.0001) {
    height = height + (blend.elevation - height) * blend.weight;
    riverMask *= 1 - blend.weight;
  }

  return {
    height,
    riverMask: clamp01(Math.max(riverMask, lakeMask)),
    lakeMask: clamp01(lakeMask),
    airfieldBlend: blend.weight,
  };
}

export function sampleTerrainNormal(
  wx: number,
  wz: number,
  seed: number,
  eps = 2.0
): { nx: number; ny: number; nz: number } {
  const hL = sampleTerrain(wx - eps, wz, seed).height;
  const hR = sampleTerrain(wx + eps, wz, seed).height;
  const hD = sampleTerrain(wx, wz - eps, seed).height;
  const hU = sampleTerrain(wx, wz + eps, seed).height;

  const nx = hL - hR;
  const ny = 2.0 * eps;
  const nz = hD - hU;
  const invLen = 1.0 / Math.hypot(nx, ny, nz);
  return { nx: nx * invLen, ny: ny * invLen, nz: nz * invLen };
}

export interface GroundSurfaceSample {
  height: number;
  nx: number;
  ny: number;
  nz: number;
  surfaceType: SurfaceType;
  airfieldId: string | null;
}

/**
 * Exact physics ground query combining procedural heightmap, water surface,
 * and flattened runway/apron slabs.
 */
export function sampleGroundSurface(wx: number, wz: number, seed: number): GroundSurfaceSample {
  const runway = getRunwaySurfaceAt(wx, wz);
  if (runway) {
    return {
      height: runway.surfaceHeight,
      nx: 0,
      ny: 1,
      nz: 0,
      surfaceType: runway.surfaceType,
      airfieldId: runway.airfield.id,
    };
  }

  const t = sampleTerrain(wx, wz, seed);
  if (t.height <= WATER_LEVEL) {
    return {
      height: WATER_LEVEL,
      nx: 0,
      ny: 1,
      nz: 0,
      surfaceType: 'water',
      airfieldId: null,
    };
  }

  const n = sampleTerrainNormal(wx, wz, seed, 1.5);
  return {
    height: t.height,
    nx: n.nx,
    ny: n.ny,
    nz: n.nz,
    surfaceType: 'grass',
    airfieldId: null,
  };
}
