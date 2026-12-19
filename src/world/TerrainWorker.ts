/// <reference lib="webworker" />
import type { ChunkRequest, ChunkResponse } from '../types/sim';
import { CHUNK_SIZE, WATER_LEVEL, isInsideAirfieldExclusion } from './Airfields';
import { fbm2D, mulberry32, sampleTerrain, sampleTerrainNormal } from './Noise';

const SKIRT_DEPTH = 24.0;
const SHORELINE_TREE_MARGIN = 3.2;
const MAX_TREELINE_CONIFER = 360.0;
const MAX_TREELINE_BROADLEAF = 210.0;
const MIN_TREE_NORMAL_Y = 0.78;

function hashChunkSeed(cx: number, cz: number, seed: number): number {
  let h = (Math.imul(cx, 374761393) + Math.imul(cz, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

// Write a 4x4 column-major transform matrix (rotation Y + slight tilt + scale + translation)
function writeTreeMatrix(
  out: Float32Array,
  offset: number,
  tx: number,
  ty: number,
  tz: number,
  sx: number,
  sy: number,
  sz: number,
  yaw: number,
  tiltX: number,
  tiltZ: number
): void {
  const cy = Math.cos(yaw);
  const syaw = Math.sin(yaw);

  // Basis with small lean perturbation for natural forest silhouette
  out[offset + 0] = cy * sx;
  out[offset + 1] = tiltX * sx;
  out[offset + 2] = -syaw * sx;
  out[offset + 3] = 0;

  out[offset + 4] = -tiltX * sy;
  out[offset + 5] = sy;
  out[offset + 6] = tiltZ * sy;
  out[offset + 7] = 0;

  out[offset + 8] = syaw * sz;
  out[offset + 9] = -tiltZ * sz;
  out[offset + 10] = cy * sz;
  out[offset + 11] = 0;

  out[offset + 12] = tx;
  out[offset + 13] = ty;
  out[offset + 14] = tz;
  out[offset + 15] = 1;
}

function buildChunk(req: ChunkRequest): ChunkResponse {
  const { jobId, cx, cz, lod, seed, foliageDensity } = req;
  const cells = lod === 0 ? 64 : 16;
  const step = CHUNK_SIZE / cells;
  const vertsPerSide = cells + 1;
  const baseVertCount = vertsPerSide * vertsPerSide;
  const worldStartX = cx * CHUNK_SIZE;
  const worldStartZ = cz * CHUNK_SIZE;

  // Perimeter edge skirt vertices (4 sides * vertsPerSide) to prevent LOD T-junction cracks
  const skirtVertCount = vertsPerSide * 4;
  const totalVerts = baseVertCount + skirtVertCount;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const waterMask = new Float32Array(totalVerts);

  const baseTriCount = cells * cells * 2;
  const skirtTriCount = cells * 4 * 2;
  const indices = new Uint32Array((baseTriCount + skirtTriCount) * 3);

  let minHeight = Infinity;

  // 1. Sample base terrain grid + analytical normals
  const normalEps = lod === 0 ? 3.5 : 8.0;
  for (let gz = 0; gz < vertsPerSide; gz++) {
    const lz = gz * step;
    const wz = worldStartZ + lz;
    for (let gx = 0; gx < vertsPerSide; gx++) {
      const lx = gx * step;
      const wx = worldStartX + lx;
      const idx = gz * vertsPerSide + gx;

      const s = sampleTerrain(wx, wz, seed);
      const n = sampleTerrainNormal(wx, wz, seed, normalEps);

      if (s.height < minHeight) minHeight = s.height;

      const v3 = idx * 3;
      positions[v3 + 0] = lx;
      positions[v3 + 1] = s.height;
      positions[v3 + 2] = lz;

      normals[v3 + 0] = n.nx;
      normals[v3 + 1] = n.ny;
      normals[v3 + 2] = n.nz;

      waterMask[idx] = s.riverMask;
    }
  }

  // 2. Base grid triangle indices (CCW upward-facing normals)
  let ii = 0;
  for (let gz = 0; gz < cells; gz++) {
    for (let gx = 0; gx < cells; gx++) {
      const a = gz * vertsPerSide + gx;
      const b = a + 1;
      const c = a + vertsPerSide;
      const d = c + 1;

      indices[ii++] = a;
      indices[ii++] = c;
      indices[ii++] = b;

      indices[ii++] = b;
      indices[ii++] = c;
      indices[ii++] = d;
    }
  }

  // 3. Downward edge skirts on all 4 borders
  let sv = baseVertCount;
  const appendSkirtVertex = (srcIdx: number): number => {
    const dst = sv++;
    const s3 = srcIdx * 3;
    const d3 = dst * 3;
    positions[d3 + 0] = positions[s3 + 0];
    positions[d3 + 1] = positions[s3 + 1] - SKIRT_DEPTH;
    positions[d3 + 2] = positions[s3 + 2];
    normals[d3 + 0] = normals[s3 + 0];
    normals[d3 + 1] = normals[s3 + 1];
    normals[d3 + 2] = normals[s3 + 2];
    waterMask[dst] = waterMask[srcIdx];
    return dst;
  };

  // North edge (gz = 0)
  let prevTop = 0;
  let prevBot = appendSkirtVertex(prevTop);
  for (let gx = 1; gx < vertsPerSide; gx++) {
    const curTop = gx;
    const curBot = appendSkirtVertex(curTop);
    indices[ii++] = prevTop;
    indices[ii++] = curTop;
    indices[ii++] = prevBot;
    indices[ii++] = curTop;
    indices[ii++] = curBot;
    indices[ii++] = prevBot;
    prevTop = curTop;
    prevBot = curBot;
  }

  // South edge (gz = cells)
  prevTop = cells * vertsPerSide;
  prevBot = appendSkirtVertex(prevTop);
  for (let gx = 1; gx < vertsPerSide; gx++) {
    const curTop = cells * vertsPerSide + gx;
    const curBot = appendSkirtVertex(curTop);
    indices[ii++] = prevTop;
    indices[ii++] = prevBot;
    indices[ii++] = curTop;
    indices[ii++] = curTop;
    indices[ii++] = prevBot;
    indices[ii++] = curBot;
    prevTop = curTop;
    prevBot = curBot;
  }

  // West edge (gx = 0)
  prevTop = 0;
  prevBot = appendSkirtVertex(prevTop);
  for (let gz = 1; gz < vertsPerSide; gz++) {
    const curTop = gz * vertsPerSide;
    const curBot = appendSkirtVertex(curTop);
    indices[ii++] = prevTop;
    indices[ii++] = prevBot;
    indices[ii++] = curTop;
    indices[ii++] = curTop;
    indices[ii++] = prevBot;
    indices[ii++] = curBot;
    prevTop = curTop;
    prevBot = curBot;
  }

  // East edge (gx = cells)
  prevTop = cells;
  prevBot = appendSkirtVertex(prevTop);
  for (let gz = 1; gz < vertsPerSide; gz++) {
    const curTop = gz * vertsPerSide + cells;
    const curBot = appendSkirtVertex(curTop);
    indices[ii++] = prevTop;
    indices[ii++] = curTop;
    indices[ii++] = prevBot;
    indices[ii++] = curTop;
    indices[ii++] = curBot;
    indices[ii++] = prevBot;
    prevTop = curTop;
    prevBot = curBot;
  }

  // 4. Water surface tile (only when chunk contains submerged basins below WATER_LEVEL + 2m)
  let hasWater = false;
  let waterPositions: Float32Array | undefined;
  let waterDepths: Float32Array | undefined;
  let waterIndices: Uint32Array | undefined;

  if (minHeight < WATER_LEVEL + 2.0) {
    hasWater = true;
    const wCells = lod === 0 ? 32 : 8;
    const wStep = CHUNK_SIZE / wCells;
    const wSide = wCells + 1;
    waterPositions = new Float32Array(wSide * wSide * 3);
    waterDepths = new Float32Array(wSide * wSide);
    waterIndices = new Uint32Array(wCells * wCells * 6);

    for (let gz = 0; gz < wSide; gz++) {
      const lz = gz * wStep;
      const wz = worldStartZ + lz;
      for (let gx = 0; gx < wSide; gx++) {
        const lx = gx * wStep;
        const wx = worldStartX + lx;
        const idx = gz * wSide + gx;
        const w3 = idx * 3;
        waterPositions[w3 + 0] = lx;
        waterPositions[w3 + 1] = WATER_LEVEL;
        waterPositions[w3 + 2] = lz;

        const h = sampleTerrain(wx, wz, seed).height;
        waterDepths[idx] = Math.max(0, WATER_LEVEL - h);
      }
    }

    let wi = 0;
    for (let gz = 0; gz < wCells; gz++) {
      for (let gx = 0; gx < wCells; gx++) {
        const a = gz * wSide + gx;
        const b = a + 1;
        const c = a + wSide;
        const d = c + 1;
        waterIndices[wi++] = a;
        waterIndices[wi++] = c;
        waterIndices[wi++] = b;
        waterIndices[wi++] = b;
        waterIndices[wi++] = c;
        waterIndices[wi++] = d;
      }
    }
  }

  // 5. Dense GPU-Instanced Foliage (LOD 0 only, strictly masked outside water, cliffs, treeline & airfields)
  let coniferCount = 0;
  let broadleafCount = 0;
  let coniferMatrices = new Float32Array(0);
  let coniferColors = new Float32Array(0);
  let broadleafMatrices = new Float32Array(0);
  let broadleafColors = new Float32Array(0);

  if (lod === 0 && foliageDensity > 0.01) {
    const rand = mulberry32(hashChunkSeed(cx, cz, seed));
    const gridN = Math.max(10, Math.round(24 * Math.sqrt(foliageDensity)));
    const cellSize = CHUNK_SIZE / gridN;
    const maxCandidates = gridN * gridN;

    const tempConMat = new Float32Array(maxCandidates * 16);
    const tempConCol = new Float32Array(maxCandidates * 3);
    const tempBrdMat = new Float32Array(maxCandidates * 16);
    const tempBrdCol = new Float32Array(maxCandidates * 3);

    for (let gz = 0; gz < gridN; gz++) {
      for (let gx = 0; gx < gridN; gx++) {
        const lx = (gx + rand()) * cellSize;
        const lz = (gz + rand()) * cellSize;
        const wx = worldStartX + lx;
        const wz = worldStartZ + lz;

        // Forest grove density modulation (natural clearings & lush woodland pockets)
        const grove = fbm2D(wx * 0.0022, wz * 0.0022, seed + 4409, 2);
        if (rand() > 0.42 + grove * 0.65) continue;

        // Strict Airfield Runway & Approach Clearance Exclusion
        if (isInsideAirfieldExclusion(wx, wz)) continue;

        const t = sampleTerrain(wx, wz, seed);
        if (t.height <= WATER_LEVEL + SHORELINE_TREE_MARGIN) continue;
        if (t.height >= MAX_TREELINE_CONIFER) continue;

        const n = sampleTerrainNormal(wx, wz, seed, 2.5);
        if (n.ny <= MIN_TREE_NORMAL_Y) continue;

        // Species selection: broadleaf thrives in lower sunlit valleys, conifers dominate uplands
        const elevFactor = Math.max(0, Math.min(1, (t.height - 45) / 170));
        const broadleafProb = t.height < MAX_TREELINE_BROADLEAF ? 0.46 * (1 - elevFactor) : 0.0;
        const isBroadleaf = rand() < broadleafProb;

        const yaw = rand() * Math.PI * 2;
        const tiltX = (rand() - 0.5) * 0.07;
        const tiltZ = (rand() - 0.5) * 0.07;
        const sinkY = t.height - 0.35; // Seat trunks snugly into sloped terrain

        if (isBroadleaf) {
          const sBase = 0.85 + rand() * 0.72;
          const sx = sBase * (0.9 + rand() * 0.25);
          const sy = sBase * (0.85 + rand() * 0.35);
          const sz = sBase * (0.9 + rand() * 0.25);

          writeTreeMatrix(tempBrdMat, broadleafCount * 16, lx, sinkY, lz, sx, sy, sz, yaw, tiltX, tiltZ);

          // Linear RGB natural emerald / olive / occasional warm autumn gold variance
          const cPick = rand();
          const cOff = broadleafCount * 3;
          if (cPick > 0.88) {
            // Warm golden-amber autumn accent
            tempBrdCol[cOff + 0] = 0.28 + rand() * 0.14;
            tempBrdCol[cOff + 1] = 0.16 + rand() * 0.09;
            tempBrdCol[cOff + 2] = 0.025 + rand() * 0.015;
          } else if (cPick > 0.52) {
            // Olive-lime sunlit canopy
            tempBrdCol[cOff + 0] = 0.095 + rand() * 0.05;
            tempBrdCol[cOff + 1] = 0.195 + rand() * 0.075;
            tempBrdCol[cOff + 2] = 0.032 + rand() * 0.018;
          } else {
            // Lush emerald valley broadleaf
            tempBrdCol[cOff + 0] = 0.048 + rand() * 0.035;
            tempBrdCol[cOff + 1] = 0.155 + rand() * 0.065;
            tempBrdCol[cOff + 2] = 0.032 + rand() * 0.02;
          }
          broadleafCount++;
        } else {
          // Conifer (pine/spruce) — taller & denser at mid-alpine elevations
          const alpineShrink = t.height > 290 ? 1 - (t.height - 290) / 110 : 1.0;
          const sBase = (0.78 + rand() * 0.88) * Math.max(0.55, alpineShrink);
          const sx = sBase * (0.88 + rand() * 0.24);
          const sy = sBase * (0.95 + rand() * 0.38);
          const sz = sBase * (0.88 + rand() * 0.24);

          writeTreeMatrix(tempConMat, coniferCount * 16, lx, sinkY, lz, sx, sy, sz, yaw, tiltX, tiltZ);

          // Linear RGB spruce / pine / blue-spruce variance
          const tone = rand();
          const cOff = coniferCount * 3;
          if (tone > 0.72) {
            // Cool blue-green alpine spruce
            tempConCol[cOff + 0] = 0.025 + rand() * 0.02;
            tempConCol[cOff + 1] = 0.095 + rand() * 0.045;
            tempConCol[cOff + 2] = 0.048 + rand() * 0.03;
          } else {
            // Rich forest emerald pine
            tempConCol[cOff + 0] = 0.028 + rand() * 0.028;
            tempConCol[cOff + 1] = 0.11 + rand() * 0.065;
            tempConCol[cOff + 2] = 0.024 + rand() * 0.018;
          }
          coniferCount++;
        }
      }
    }

    coniferMatrices = tempConMat.slice(0, coniferCount * 16);
    coniferColors = tempConCol.slice(0, coniferCount * 3);
    broadleafMatrices = tempBrdMat.slice(0, broadleafCount * 16);
    broadleafColors = tempBrdCol.slice(0, broadleafCount * 3);
  }

  return {
    jobId,
    cx,
    cz,
    lod,
    positions,
    normals,
    waterMask,
    indices,
    hasWater,
    waterPositions,
    waterDepths,
    waterIndices,
    coniferCount,
    coniferMatrices,
    coniferColors,
    broadleafCount,
    broadleafMatrices,
    broadleafColors,
  };
}

self.onmessage = (event: MessageEvent<ChunkRequest>) => {
  const res = buildChunk(event.data);
  const transferables: Transferable[] = [
    res.positions.buffer,
    res.normals.buffer,
    res.waterMask.buffer,
    res.indices.buffer,
    res.coniferMatrices.buffer,
    res.coniferColors.buffer,
    res.broadleafMatrices.buffer,
    res.broadleafColors.buffer,
  ];
  if (res.waterPositions) transferables.push(res.waterPositions.buffer);
  if (res.waterDepths) transferables.push(res.waterDepths.buffer);
  if (res.waterIndices) transferables.push(res.waterIndices.buffer);

  self.postMessage(res, transferables);
};
