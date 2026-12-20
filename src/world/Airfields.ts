import type { AirfieldDef } from '../types/sim';

export const WATER_LEVEL = 0.0;
export const CHUNK_SIZE = 512;
export const ORIGIN_SHIFT_STEP = 4096; // Exact 8 * CHUNK_SIZE multiple
export const RUNWAY_SLAB_OFFSET = 0.12;
export const DEFAULT_SEED = 42071;

export const SEED_PRESETS: readonly { label: string; seed: number }[] = [
  { label: 'Alpine Valley #42071', seed: 42071 },
  { label: 'Emerald Fjords #10847', seed: 10847 },
  { label: 'Crimson Peaks #88319', seed: 88319 },
];

export const ALPINE_LAKE_CENTER = {
  x: 3920,
  z: -3480,
  radius: 1050,
} as const;

export interface WaterRunwayDef {
  id: string;
  name: string;
  shortName: string;
  cx: number;
  cz: number;
  headingDeg: number;
  length: number;
  width: number;
}

export const WATER_RUNWAYS: readonly WaterRunwayDef[] = [
  {
    id: 'EFJW',
    name: 'Emerald Fjord Waterway',
    shortName: 'FJORD',
    cx: 950,
    cz: 1950,
    headingDeg: 90,
    length: 2400,
    width: 260,
  },
  {
    id: 'ALKL',
    name: 'Alpine Mirror Lake',
    shortName: 'MIRROR',
    cx: 3920,
    cz: -3480,
    headingDeg: 50,
    length: 1800,
    width: 340,
  },
  {
    id: 'SLVR',
    name: 'Silver River Strait',
    shortName: 'SILVER',
    cx: -2100,
    cz: -1750,
    headingDeg: 15,
    length: 2800,
    width: 230,
  },
];

interface WaterRunwayFrame {
  def: WaterRunwayDef;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  halfLen: number;
  halfWid: number;
}

const WATER_RUNWAY_FRAMES: readonly WaterRunwayFrame[] = WATER_RUNWAYS.map((def) => {
  const rad = (def.headingDeg * Math.PI) / 180;
  const fx = Math.sin(rad);
  const fz = -Math.cos(rad);
  return {
    def,
    fx,
    fz,
    rx: -fz,
    rz: fx,
    halfLen: def.length * 0.5,
    halfWid: def.width * 0.5,
  };
});

export function evaluateWaterwayCarve(wx: number, wz: number): { bankMask: number; bedMask: number } {
  let bankMask = 0;
  let bedMask = 0;
  for (let i = 0; i < WATER_RUNWAY_FRAMES.length; i++) {
    const f = WATER_RUNWAY_FRAMES[i];
    const dx = wx - f.def.cx;
    const dz = wz - f.def.cz;
    const along = Math.abs(dx * f.fx + dz * f.fz);
    const cross = Math.abs(dx * f.rx + dz * f.rz);
    if (along > f.halfLen + 450 || cross > f.halfWid + 340) continue;

    const ex = Math.max(0, along - (f.halfLen + 90));
    const ez = Math.max(0, cross - (f.halfWid * 0.85));
    const dist = Math.hypot(ex, ez);
    const bMask = 1 - smoothstep01((dist - 10) / 240);
    const cMask = 1 - smoothstep01(Math.hypot(Math.max(0, along - f.halfLen), Math.max(0, cross - f.halfWid * 0.58)) / 85);
    if (bMask > bankMask) bankMask = bMask;
    if (cMask > bedMask) bedMask = cMask;
  }
  return { bankMask, bedMask };
}

export function getWaterRunwayAt(wx: number, wz: number): WaterRunwayDef | null {
  for (let i = 0; i < WATER_RUNWAY_FRAMES.length; i++) {
    const f = WATER_RUNWAY_FRAMES[i];
    const dx = wx - f.def.cx;
    const dz = wz - f.def.cz;
    const along = Math.abs(dx * f.fx + dz * f.fz);
    const cross = Math.abs(dx * f.rx + dz * f.rz);
    if (along <= f.halfLen + 60 && cross <= f.halfWid * 0.65) {
      return f.def;
    }
  }
  return null;
}

export const AIRFIELDS: readonly AirfieldDef[] = [
  {
    id: 'KAEW',
    name: 'Home Valley Field',
    shortName: 'HOME 09',
    cx: 0,
    cz: 0,
    headingDeg: 90,
    length: 1100,
    width: 36,
    elevation: 42,
    surface: 'asphalt',
    hasPapi: true,
    hasPapiBothEnds: true,
    hasTower: true,
    hasHangar: true,
    hasPier: false,
    designatorA: '09',
    designatorB: '27',
  },
  {
    id: 'KALP',
    name: 'Alpine Lake Strip',
    shortName: 'LAKE 05',
    cx: 3300,
    cz: -3100,
    headingDeg: 50,
    length: 780,
    width: 26,
    elevation: 18,
    surface: 'gravel',
    hasPapi: false,
    hasPapiBothEnds: false,
    hasTower: false,
    hasHangar: false,
    hasPier: true,
    designatorA: '05',
    designatorB: '23',
  },
  {
    id: 'KHLG',
    name: 'Highland Ridge Strip',
    shortName: 'RIDGE 14',
    cx: -3900,
    cz: 3900,
    headingDeg: 140,
    length: 820,
    width: 28,
    elevation: 265,
    surface: 'asphalt',
    hasPapi: true,
    hasPapiBothEnds: false,
    hasTower: false,
    hasHangar: false,
    hasPier: false,
    designatorA: '14',
    designatorB: '32',
  },
];

// Precompute unit heading & right vectors for fast hot-loop evaluation in Noise/Worker
interface AirfieldFrame {
  def: AirfieldDef;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  halfLen: number;
  halfWid: number;
}

const AIRFIELD_FRAMES: readonly AirfieldFrame[] = AIRFIELDS.map((def) => {
  const rad = (def.headingDeg * Math.PI) / 180;
  // Heading 0 = North (-Z), 90 = East (+X)
  const fx = Math.sin(rad);
  const fz = -Math.cos(rad);
  // Right vector = cross(forward, up) = (-fz, fx)
  const rx = -fz;
  const rz = fx;
  return {
    def,
    fx,
    fz,
    rx,
    rz,
    halfLen: def.length * 0.5,
    halfWid: def.width * 0.5,
  };
});

export function getAirfieldDirection(af: AirfieldDef): { fx: number; fz: number; rx: number; rz: number } {
  const rad = (af.headingDeg * Math.PI) / 180;
  const fx = Math.sin(rad);
  const fz = -Math.cos(rad);
  return { fx, fz, rx: -fz, rz: fx };
}

export function worldToAirfieldLocal(af: AirfieldDef, wx: number, wz: number): { along: number; cross: number } {
  const { fx, fz, rx, rz } = getAirfieldDirection(af);
  const dx = wx - af.cx;
  const dz = wz - af.cz;
  return {
    along: dx * fx + dz * fz,
    cross: dx * rx + dz * rz,
  };
}

function smoothstep01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

export interface AirfieldBlendResult {
  weight: number;
  elevation: number;
  airfieldId: string | null;
  approachCarveWeight: number;
  approachMaxHeight: number;
}

/**
 * Smoothly blends terrain around every airfield plateau and gently trims
 * towering peaks along final approach corridors so every strip has safe approaches.
 */
export function evaluateAirfieldBlend(wx: number, wz: number): AirfieldBlendResult {
  let maxWeight = 0;
  let elevation = 0;
  let airfieldId: string | null = null;
  let approachCarveWeight = 0;
  let approachMaxHeight = 1e9;

  for (let i = 0; i < AIRFIELD_FRAMES.length; i++) {
    const f = AIRFIELD_FRAMES[i];
    const dx = wx - f.def.cx;
    const dz = wz - f.def.cz;
    const along = dx * f.fx + dz * f.fz;
    const cross = dx * f.rx + dz * f.rz;
    const absAlong = Math.abs(along);
    const absCross = Math.abs(cross);

    // Quick bounding cull
    if (absAlong > f.halfLen + 2100 && absCross > 600) {
      continue;
    }

    // Inner flat plateau (accommodates runway, shoulders, taxiway apron, tower & hangar)
    const innerAlong = f.halfLen + 115;
    const innerCross = f.def.hasHangar ? f.halfWid + 175 : f.halfWid + 115;
    const blendMargin = f.def.id === 'KHLG' ? 320 : 280;

    const ex = Math.max(0, absAlong - innerAlong);
    const ez = Math.max(0, absCross - innerCross);
    const dist = Math.hypot(ex, ez);

    if (dist < blendMargin) {
      const w = 1 - smoothstep01(dist / blendMargin);
      if (w > maxWeight) {
        maxWeight = w;
        elevation = f.def.elevation;
        airfieldId = f.def.id;
      }
    }

    // Gentle approach terrain funnel starting outside the runway end up to 2650m out
    if (absAlong > f.halfLen + 50 && absAlong < f.halfLen + 2650 && absCross < 280) {
      const distOut = absAlong - (f.halfLen + 50);
      // Clear 2.0-degree cone underneath nominal 3.0° glide slope so PAPI & runway stay unobstructed
      const capHeight = f.def.elevation + 2 + distOut * Math.tan((2.0 * Math.PI) / 180);
      const alongFade = 1 - smoothstep01((distOut - 1900) / 700);
      const crossFade = 1 - smoothstep01((absCross - 130) / 150);
      const cw = alongFade * crossFade;
      if (cw > approachCarveWeight) {
        approachCarveWeight = cw;
        approachMaxHeight = Math.min(approachMaxHeight, capHeight);
      }
    }
  }

  return { weight: maxWeight, elevation, airfieldId, approachCarveWeight, approachMaxHeight };
}

/**
 * Strictly excludes trees from runway surfaces, aprons/buildings, and
 * 1800m x 170m final approach clearance funnels at both ends of all 3 airfields.
 */
export function isInsideAirfieldExclusion(wx: number, wz: number): boolean {
  for (let i = 0; i < AIRFIELD_FRAMES.length; i++) {
    const f = AIRFIELD_FRAMES[i];
    const dx = wx - f.def.cx;
    const dz = wz - f.def.cz;
    const along = dx * f.fx + dz * f.fz;
    const cross = dx * f.rx + dz * f.rz;
    const absAlong = Math.abs(along);
    const absCross = Math.abs(cross);

    // Main airfield pad + shoulders + buildings
    const padCross = f.def.hasHangar ? f.halfWid + 185 : f.halfWid + 130;
    if (absAlong <= f.halfLen + 145 && absCross <= padCross) {
      return true;
    }

    // Approach & departure clearance boxes (1800m past each threshold, 170m wide)
    if (absAlong <= f.halfLen + 1800 && absCross <= 85) {
      return true;
    }

    // Extra pier clearance corridor for Alpine Lake Strip
    if (f.def.hasPier && cross > 0 && cross < 260 && absAlong < 140) {
      return true;
    }
  }

  for (let i = 0; i < WATER_RUNWAY_FRAMES.length; i++) {
    const f = WATER_RUNWAY_FRAMES[i];
    const dx = wx - f.def.cx;
    const dz = wz - f.def.cz;
    const along = Math.abs(dx * f.fx + dz * f.fz);
    const cross = Math.abs(dx * f.rx + dz * f.rz);
    if (along <= f.halfLen + 900 && cross <= f.halfWid * 0.68) {
      return true;
    }
  }
  return false;
}

export interface RunwaySurfaceInfo {
  airfield: AirfieldDef;
  onRunway: boolean;
  onApron: boolean;
  along: number;
  cross: number;
  surfaceHeight: number;
  surfaceType: 'asphalt' | 'gravel';
}

/**
 * Checks whether a world coordinate sits on any runway slab or taxiway apron.
 */
export function getRunwaySurfaceAt(wx: number, wz: number): RunwaySurfaceInfo | null {
  for (let i = 0; i < AIRFIELD_FRAMES.length; i++) {
    const f = AIRFIELD_FRAMES[i];
    const dx = wx - f.def.cx;
    const dz = wz - f.def.cz;
    const along = dx * f.fx + dz * f.fz;
    const cross = dx * f.rx + dz * f.rz;

    if (Math.abs(along) <= f.halfLen + 6 && Math.abs(cross) <= f.halfWid + 3) {
      return {
        airfield: f.def,
        onRunway: true,
        onApron: false,
        along,
        cross,
        surfaceHeight: f.def.elevation + RUNWAY_SLAB_OFFSET,
        surfaceType: f.def.surface,
      };
    }

    // Home Valley taxiway + apron pad south of Runway 09/27 (cross > 0 = South when heading East)
    if (f.def.hasHangar && along >= -190 && along <= 210 && cross >= f.halfWid && cross <= f.halfWid + 125) {
      return {
        airfield: f.def,
        onRunway: false,
        onApron: true,
        along,
        cross,
        surfaceHeight: f.def.elevation + RUNWAY_SLAB_OFFSET - 0.02,
        surfaceType: 'asphalt',
      };
    }
  }
  return null;
}

export function getAirfieldById(id: string): AirfieldDef {
  const found = AIRFIELDS.find((a) => a.id === id);
  return found ?? AIRFIELDS[0];
}
