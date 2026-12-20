import * as THREE from 'three';
import type { AirfieldDef } from '../types/sim';
import {
  AIRFIELDS,
  RUNWAY_SLAB_OFFSET,
  WATER_LEVEL,
  WATER_RUNWAYS,
  type WaterRunwayDef,
} from './Airfields';
import { mulberry32 } from './Noise';

interface PapiUnit {
  worldX: number;
  worldY: number;
  worldZ: number;
  approachDirX: number; // Points from threshold toward incoming aircraft
  approachDirZ: number;
  lamps: THREE.MeshBasicMaterial[];
}

interface WindsockUnit {
  pivot: THREE.Group;
  segments: THREE.Mesh[];
}

interface HangarUnit {
  airfieldId: string;
  def: AirfieldDef;
  doorLeft: THREE.Mesh;
  doorRight: THREE.Mesh;
  doorHalfTravel: number;
  openCurrent: number;
  openTarget: number;
  localBayX: number;
  localBayZ: number;
  localDoorX: number;
  localDoorZ: number;
}

export interface HangarWaypoints {
  runwayExit: THREE.Vector3;
  apronTurn: THREE.Vector3;
  doorFront: THREE.Vector3;
  bayPark: THREE.Vector3;
  taxiHeadingDeg: number;
  parkHeadingDeg: number;
  camPos: THREE.Vector3;
  camLook: THREE.Vector3;
}

interface AirfieldGroupEntry {
  def: AirfieldDef;
  group: THREE.Group;
}

function generateRunwayTextures(def: AirfieldDef): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const W = 512;
  const H = 1024;
  const rand = mulberry32(def.id.charCodeAt(0) * 997 + def.id.charCodeAt(1) * 31);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = W;
  albedoCanvas.height = H;
  const ctx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = W;
  roughCanvas.height = H;
  const rctx = roughCanvas.getContext('2d')!;

  const isAsphalt = def.surface === 'asphalt';

  // Base surface fill
  ctx.fillStyle = isAsphalt ? '#2a2d32' : '#736857';
  ctx.fillRect(0, 0, W, H);
  rctx.fillStyle = isAsphalt ? '#c8c8c8' : '#e6e6e6';
  rctx.fillRect(0, 0, W, H);

  // Aggregate grain & subtle weathering patches
  const speckles = isAsphalt ? 9500 : 12000;
  for (let i = 0; i < speckles; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const s = 1 + rand() * (isAsphalt ? 2.5 : 3.8);
    const v = isAsphalt ? Math.floor(30 + rand() * 34) : Math.floor(85 + rand() * 58);
    ctx.fillStyle = isAsphalt ? `rgba(${v},${v + 2},${v + 5},0.35)` : `rgba(${v + 12},${v + 2},${v - 14},0.38)`;
    ctx.fillRect(x, y, s, s);

    const rv = Math.floor(155 + rand() * 85);
    rctx.fillStyle = `rgba(${rv},${rv},${rv},0.25)`;
    rctx.fillRect(x, y, s, s);
  }

  // Subtle longitudinal tire track wear & cracks
  if (isAsphalt) {
    const gradL = ctx.createLinearGradient(0, 0, W, 0);
    gradL.addColorStop(0.0, 'rgba(18,20,24,0.35)');
    gradL.addColorStop(0.18, 'rgba(40,44,49,0.0)');
    gradL.addColorStop(0.5, 'rgba(20,22,25,0.22)');
    gradL.addColorStop(0.82, 'rgba(40,44,49,0.0)');
    gradL.addColorStop(1.0, 'rgba(18,20,24,0.35)');
    ctx.fillStyle = gradL;
    ctx.fillRect(0, 0, W, H);

    // Touchdown rubber skid marks at both ends
    for (let i = 0; i < 42; i++) {
      const side = rand() > 0.5 ? 1 : -1;
      const sx = W * 0.5 + side * (22 + rand() * 56);
      const syA = 140 + rand() * 145;
      const syB = H - 140 - rand() * 145;
      const len = 35 + rand() * 85;
      ctx.fillStyle = `rgba(12,13,15,${0.22 + rand() * 0.35})`;
      ctx.fillRect(sx, syA, 3 + rand() * 5, len);
      ctx.fillRect(sx, syB - len, 3 + rand() * 5, len);

      rctx.fillStyle = 'rgba(70,70,70,0.45)';
      rctx.fillRect(sx, syA, 4, len);
      rctx.fillRect(sx, syB - len, 4, len);
    }

    // Fine asphalt hairline cracks
    ctx.strokeStyle = 'rgba(14,16,19,0.42)';
    ctx.lineWidth = 1.2;
    for (let c = 0; c < 18; c++) {
      let cx = rand() * W;
      let cy = rand() * H;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 5; s++) {
        cx += (rand() - 0.5) * 38;
        cy += (rand() - 0.5) * 44;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
  } else {
    // Gravel bush-strip wheel ruts
    ctx.fillStyle = 'rgba(65,58,46,0.28)';
    ctx.fillRect(W * 0.36, 0, 48, H);
    ctx.fillRect(W * 0.55, 0, 48, H);
  }

  // Crisp aviation markings
  ctx.fillStyle = isAsphalt ? 'rgba(238,240,242,0.94)' : 'rgba(232,226,210,0.78)';

  // Side edge stripes
  if (isAsphalt) {
    ctx.fillRect(16, 20, 9, H - 40);
    ctx.fillRect(W - 25, 20, 9, H - 40);
  }

  // Threshold piano keys (both ends)
  const keyCount = isAsphalt ? 8 : 4;
  const keyW = isAsphalt ? 26 : 36;
  const keyH = isAsphalt ? 62 : 40;
  const totalKeySpan = W - 110;
  const keyStep = totalKeySpan / keyCount;
  for (let i = 0; i < keyCount; i++) {
    const kx = 55 + i * keyStep + (keyStep - keyW) * 0.5;
    ctx.fillRect(kx, 28, keyW, keyH);
    ctx.fillRect(kx, H - 28 - keyH, keyW, keyH);
  }

  // Centerline dashes
  const dashCount = 13;
  const dashH = 38;
  const dashStart = 210;
  const dashSpan = H - 420;
  for (let i = 0; i < dashCount; i++) {
    const dy = dashStart + (i / (dashCount - 1)) * (dashSpan - dashH);
    ctx.fillRect(W * 0.5 - 6, dy, 12, dashH);
  }

  // Aiming point blocks (asphalt runways)
  if (isAsphalt) {
    ctx.fillRect(W * 0.23, 215, 58, 72);
    ctx.fillRect(W * 0.77 - 58, 215, 58, 72);
    ctx.fillRect(W * 0.23, H - 287, 58, 72);
    ctx.fillRect(W * 0.77 - 58, H - 287, 58, 72);
  }

  // Runway designator numbers:
  // UV top (y near 0) maps to +Z local (end B), UV bottom (y near H) maps to -Z local (end A)
  ctx.save();
  ctx.font = 'bold 74px ui-monospace, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Designator A (read when arriving from A -> B, i.e., moving toward -Z in local frame)
  ctx.fillText(def.designatorA, W * 0.5, H - 148);

  // Designator B (rotated 180° at opposite end)
  ctx.translate(W * 0.5, 148);
  ctx.rotate(Math.PI);
  ctx.fillText(def.designatorB, 0, 0);
  ctx.restore();

  // Procedural normal map derived from roughness luminance gradients
  const rData = rctx.getImageData(0, 0, W, H).data;
  const normCanvas = document.createElement('canvas');
  normCanvas.width = W;
  normCanvas.height = H;
  const nctx = normCanvas.getContext('2d')!;
  const nImg = nctx.createImageData(W, H);
  const nd = nImg.data;
  const strength = isAsphalt ? 1.4 : 2.2;

  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(H - 1, y + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(W - 1, x + 1);
      const hL = rData[(y * W + x0) * 4] / 255;
      const hR = rData[(y * W + x1) * 4] / 255;
      const hU = rData[(y0 * W + x) * 4] / 255;
      const hD = rData[(y1 * W + x) * 4] / 255;
      const nx = (hL - hR) * strength;
      const ny = (hU - hD) * strength;
      const nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      const idx = (y * W + x) * 4;
      nd[idx + 0] = Math.floor((nx * inv * 0.5 + 0.5) * 255);
      nd[idx + 1] = Math.floor((ny * inv * 0.5 + 0.5) * 255);
      nd[idx + 2] = Math.floor((nz * inv * 0.5 + 0.5) * 255);
      nd[idx + 3] = 255;
    }
  }
  nctx.putImageData(nImg, 0, 0);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 4;

  const normalMap = new THREE.CanvasTexture(normCanvas);
  normalMap.anisotropy = 4;

  return { map, roughnessMap, normalMap };
}

function createHangarSignTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1b2733';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, c.width - 8, c.height - 8);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 42px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AETHERWING AIRFIELD', c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class AirfieldBuilder {
  public readonly root = new THREE.Group();
  private readonly entries: AirfieldGroupEntry[] = [];
  private readonly waterEntries: { def: WaterRunwayDef; group: THREE.Group }[] = [];
  private readonly papis: PapiUnit[] = [];
  private readonly windsocks: WindsockUnit[] = [];
  private readonly towerBeacons: THREE.Group[] = [];
  private readonly hangars = new Map<string, HangarUnit>();
  private readonly disposables: { dispose: () => void }[] = [];
  private originX = 0;
  private originZ = 0;
  private elapsed = 0;

  constructor() {
    for (const def of AIRFIELDS) {
      const group = this.buildAirfield(def);
      this.entries.push({ def, group });
      this.root.add(group);
    }
    for (const wr of WATER_RUNWAYS) {
      if (wr.id === 'EFJW') {
        const wg = this.buildSeaplaneWaterway(wr);
        this.waterEntries.push({ def: wr, group: wg });
        this.root.add(wg);
      }
    }
  }

  private buildSeaplaneWaterway(def: WaterRunwayDef): THREE.Group {
    const g = new THREE.Group();
    const rad = (def.headingDeg * Math.PI) / 180;
    g.position.set(def.cx, WATER_LEVEL, def.cz);
    g.rotation.y = -rad;

    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 });
    const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 1.4, 0.25), toneMapped: false });
    const dockMat = new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.88 });
    const buoyGeo = new THREE.CylinderGeometry(0.95, 1.15, 1.8, 10);
    const capGeo = new THREE.ConeGeometry(0.75, 1.0, 10);
    const lampGeo = new THREE.SphereGeometry(0.32, 8, 6);
    this.disposables.push(orangeMat, whiteMat, beaconMat, dockMat, buoyGeo, capGeo, lampGeo);

    const halfLen = def.length * 0.5 - 120;
    const halfWid = def.width * 0.34;
    const step = 360;
    for (let z = -halfLen; z <= halfLen; z += step) {
      for (const side of [-1, 1]) {
        const isEnd = Math.abs(z) >= halfLen - step * 0.5;
        const body = new THREE.Mesh(buoyGeo, isEnd ? orangeMat : whiteMat);
        body.position.set(side * halfWid, 0.55, z);
        g.add(body);
        const cap = new THREE.Mesh(capGeo, orangeMat);
        cap.position.set(side * halfWid, 1.9, z);
        g.add(cap);
        if (isEnd) {
          const lamp = new THREE.Mesh(lampGeo, beaconMat);
          lamp.position.set(side * halfWid, 2.55, z);
          g.add(lamp);
        }
      }
    }

    // Timber floating seaplane dock near the west end
    const dockDeck = new THREE.Mesh(new THREE.BoxGeometry(10, 0.5, 42), dockMat);
    dockDeck.position.set(-halfWid - 18, 0.65, halfLen - 180);
    g.add(dockDeck);
    this.disposables.push(dockDeck.geometry);
    const shed = new THREE.Mesh(new THREE.BoxGeometry(7, 3.6, 12), whiteMat);
    shed.position.set(-halfWid - 19, 2.7, halfLen - 185);
    g.add(shed);
    this.disposables.push(shed.geometry);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.5, 13), orangeMat);
    roof.position.set(-halfWid - 19, 4.7, halfLen - 185);
    g.add(roof);
    this.disposables.push(roof.geometry);

    return g;
  }

  private buildAirfield(def: AirfieldDef): THREE.Group {
    const g = new THREE.Group();
    const rad = (def.headingDeg * Math.PI) / 180;
    // Heading 0 -> -Z, Heading 90 -> +X => rotationY = -rad
    g.position.set(def.cx, def.elevation, def.cz);
    g.rotation.y = -rad;

    const { map, roughnessMap, normalMap } = generateRunwayTextures(def);
    this.disposables.push(map, roughnessMap, normalMap);

    // 1. Beveled runway shoulder embankment (prevents floating edges)
    const shoulderGeo = new THREE.BoxGeometry(def.width + 10, 0.28, def.length + 22);
    const shoulderMat = new THREE.MeshStandardMaterial({
      color: def.surface === 'asphalt' ? 0x3b4036 : 0x5c5342,
      roughness: 0.96,
      metalness: 0.0,
    });
    const shoulder = new THREE.Mesh(shoulderGeo, shoulderMat);
    shoulder.position.y = RUNWAY_SLAB_OFFSET - 0.16;
    shoulder.receiveShadow = true;
    g.add(shoulder);
    this.disposables.push(shoulderGeo, shoulderMat);

    // 2. Main PBR Runway Surface (width X, length Z; designator A sits near +Z end, arriving heading -Z)
    const rwyGeo = new THREE.PlaneGeometry(def.width, def.length);
    rwyGeo.rotateX(-Math.PI / 2);
    const rwyMat = new THREE.MeshStandardMaterial({
      map,
      roughnessMap,
      normalMap,
      roughness: 1.0,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    const runway = new THREE.Mesh(rwyGeo, rwyMat);
    runway.position.y = RUNWAY_SLAB_OFFSET + 0.005;
    runway.receiveShadow = true;
    g.add(runway);
    this.disposables.push(rwyGeo, rwyMat);

    // 3. Emissive HDR Runway Edge Lights + Threshold Bars (blooms gently above threshold 1.05)
    const edgeLightGeo = new THREE.SphereGeometry(0.32, 6, 5);
    const whiteLightMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 2.25, 1.75),
      toneMapped: false,
    });
    const greenLightMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.3, 2.5, 0.9),
      toneMapped: false,
    });
    const redLightMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.6, 0.35, 0.2),
      toneMapped: false,
    });
    const postGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.65, 5);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x333840, roughness: 0.6 });
    this.disposables.push(edgeLightGeo, whiteLightMat, greenLightMat, redLightMat, postGeo, postMat);

    const edgeSpacing = 60;
    const halfLen = def.length * 0.5;
    const halfWid = def.width * 0.5;
    for (let z = -halfLen + 25; z <= halfLen - 25; z += edgeSpacing) {
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(side * (halfWid + 2.2), RUNWAY_SLAB_OFFSET + 0.32, z);
        g.add(post);

        const bulb = new THREE.Mesh(edgeLightGeo, whiteLightMat);
        bulb.position.set(side * (halfWid + 2.2), RUNWAY_SLAB_OFFSET + 0.72, z);
        g.add(bulb);
      }
    }

    // Threshold green / end red lights
    for (let i = -3; i <= 3; i++) {
      const tx = i * (def.width / 8);
      const tA = new THREE.Mesh(edgeLightGeo, greenLightMat);
      tA.position.set(tx, RUNWAY_SLAB_OFFSET + 0.55, halfLen + 1.5);
      g.add(tA);

      const tB = new THREE.Mesh(edgeLightGeo, redLightMat);
      tB.position.set(tx, RUNWAY_SLAB_OFFSET + 0.55, -halfLen - 1.5);
      g.add(tB);
    }

    // 4. Functional 4-Lamp PAPI Arrays (3.0° optimal glide slope)
    if (def.hasPapi) {
      this.addPapiArray(g, def, true); // End A (e.g., Runway 09 or 14)
      if (def.hasPapiBothEnds) {
        this.addPapiArray(g, def, false); // End B (e.g., Runway 27)
      }
    }

    // 5. Home Valley Apron, Taxiway, Control Tower & Hangar
    if (def.hasHangar) {
      const apronMat = new THREE.MeshStandardMaterial({
        color: 0x33373d,
        roughness: 0.92,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      const apronGeo = new THREE.BoxGeometry(118, 0.16, 360);
      const apron = new THREE.Mesh(apronGeo, apronMat);
      apron.position.set(halfWid + 64, RUNWAY_SLAB_OFFSET - 0.02, 10);
      apron.receiveShadow = true;
      g.add(apron);

      // Connecting taxiways
      const twyGeo = new THREE.BoxGeometry(40, 0.15, 22);
      const twy1 = new THREE.Mesh(twyGeo, apronMat);
      twy1.position.set(halfWid + 12, RUNWAY_SLAB_OFFSET - 0.02, 130);
      twy1.receiveShadow = true;
      g.add(twy1);
      const twy2 = new THREE.Mesh(twyGeo, apronMat);
      twy2.position.set(halfWid + 12, RUNWAY_SLAB_OFFSET - 0.02, -110);
      twy2.receiveShadow = true;
      g.add(twy2);

      // Hollow illuminated corrugated hangar with animated sliding doors
      const hangarData = this.buildHangar(def, false);
      const hx = halfWid + 104;
      const hz = -45;
      hangarData.group.position.set(hx, 0, hz);
      hangarData.group.rotation.y = -Math.PI / 2; // Door faces -X (toward apron & runway)
      g.add(hangarData.group);
      this.hangars.set(def.id, {
        airfieldId: def.id,
        def,
        doorLeft: hangarData.doorLeft,
        doorRight: hangarData.doorRight,
        doorHalfTravel: hangarData.doorHalfTravel,
        openCurrent: 0,
        openTarget: 0,
        localBayX: hx,
        localBayZ: hz,
        localDoorX: hx - 22,
        localDoorZ: hz,
      });

      this.disposables.push(apronGeo, twyGeo, apronMat);
    } else {
      // Compact backcountry openable hangar beside remote airstrips (Alpine Lake & Highland Ridge)
      const padMat = new THREE.MeshStandardMaterial({ color: 0x3f4348, roughness: 0.94, polygonOffset: true, polygonOffsetFactor: -1 });
      const padGeo = new THREE.BoxGeometry(58, 0.16, 46);
      const pad = new THREE.Mesh(padGeo, padMat);
      const side = -1; // Opposite pier on Alpine Lake
      const hx = side * (halfWid + 48);
      const hz = -40;
      pad.position.set(hx - side * 14, RUNWAY_SLAB_OFFSET - 0.02, hz);
      pad.receiveShadow = true;
      g.add(pad);
      this.disposables.push(padMat, padGeo);

      const hangarData = this.buildHangar(def, true);
      hangarData.group.position.set(hx, 0, hz);
      hangarData.group.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
      g.add(hangarData.group);
      this.hangars.set(def.id, {
        airfieldId: def.id,
        def,
        doorLeft: hangarData.doorLeft,
        doorRight: hangarData.doorRight,
        doorHalfTravel: hangarData.doorHalfTravel,
        openCurrent: 0,
        openTarget: 0,
        localBayX: hx,
        localBayZ: hz,
        localDoorX: hx - side * 20,
        localDoorZ: hz,
      });
    }

    if (def.hasTower) {
      const tower = this.buildControlTower();
      tower.position.set(halfWid + 102, 0, 125);
      g.add(tower);
    }

    // 6. Alpine Lake Wooden Pier & Mooring Buoys extending directly into ALPINE_LAKE_CENTER
    if (def.hasPier) {
      const pier = this.buildWoodenPier(def.elevation - WATER_LEVEL);
      // From KALP (3300,-3100) toward ALPINE_LAKE_CENTER (3880,-3480) is past end B (-Z local)
      pier.position.set(16, 0, -(halfLen + 60));
      pier.rotation.y = Math.PI / 2;
      g.add(pier);
    }

    // 7. Animated Cloth-Wave Windsock at every airfield
    const windsock = this.buildWindsock();
    windsock.pivot.parent!.position.set(-(halfWid + 22), 0, halfLen - 220);
    g.add(windsock.pivot.parent!);

    return g;
  }

  private addPapiArray(parent: THREE.Group, def: AirfieldDef, forEndA: boolean): void {
    const housingGeo = new THREE.BoxGeometry(1.8, 0.75, 1.1);
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.75 });
    const lensGeo = new THREE.CircleGeometry(0.32, 12);
    this.disposables.push(housingGeo, housingMat, lensGeo);

    const halfLen = def.length * 0.5;
    const halfWid = def.width * 0.5;
    const localZ = forEndA ? halfLen - 210 : -halfLen + 210;
    const localSide = forEndA ? -1 : 1; // Left side of runway from approaching pilot's view

    const lamps: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < 4; i++) {
      // Ordered from inner (closest to runway) to outer (farthest)
      const lx = localSide * (halfWid + 12 + i * 6.5);
      const box = new THREE.Mesh(housingGeo, housingMat);
      box.position.set(lx, 0.55, localZ);
      box.castShadow = true;
      parent.add(box);

      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(2.9, 2.8, 2.6),
        toneMapped: false,
      });
      this.disposables.push(mat);

      const lens = new THREE.Mesh(lensGeo, mat);
      lens.position.set(lx, 0.55, localZ + (forEndA ? 0.57 : -0.57));
      if (!forEndA) lens.rotation.y = Math.PI;
      parent.add(lens);

      lamps.push(mat);
    }

    // Precompute world-space coordinates for live glide-slope evaluation
    const rad = (def.headingDeg * Math.PI) / 180;
    const cosY = Math.cos(-rad);
    const sinY = Math.sin(-rad);
    const baseLocalX = localSide * (halfWid + 21.75);
    const wx = def.cx + baseLocalX * cosY + localZ * sinY;
    const wz = def.cz - baseLocalX * sinY + localZ * cosY;

    // Direction pointing toward incoming aircraft (forEndA => local +Z, forEndB => local -Z)
    const dirLocalZ = forEndA ? 1 : -1;
    const approachDirX = dirLocalZ * sinY;
    const approachDirZ = dirLocalZ * cosY;

    this.papis.push({
      worldX: wx,
      worldY: def.elevation + 0.55,
      worldZ: wz,
      approachDirX,
      approachDirZ,
      lamps,
    });
  }

  private buildControlTower(): THREE.Group {
    const g = new THREE.Group();
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc2c6c9, roughness: 0.85 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x26323e, roughness: 0.55, metalness: 0.25 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x1e4058,
      roughness: 0.12,
      metalness: 0.65,
      transparent: true,
      opacity: 0.82,
    });

    // Base building
    const baseGeo = new THREE.BoxGeometry(14, 5.5, 14);
    const base = new THREE.Mesh(baseGeo, concreteMat);
    base.position.y = 2.75;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    // Tapered shaft
    const shaftGeo = new THREE.CylinderGeometry(3.4, 4.4, 18, 8);
    const shaft = new THREE.Mesh(shaftGeo, concreteMat);
    shaft.position.y = 14.5;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    g.add(shaft);

    // Observation deck collar
    const collarGeo = new THREE.CylinderGeometry(6.8, 5.0, 1.4, 8);
    const collar = new THREE.Mesh(collarGeo, trimMat);
    collar.position.y = 23.8;
    collar.castShadow = true;
    g.add(collar);

    // Glass cab
    const cabGeo = new THREE.CylinderGeometry(6.4, 5.7, 3.8, 8);
    const cab = new THREE.Mesh(cabGeo, glassMat);
    cab.position.y = 26.4;
    g.add(cab);

    // Roof cap
    const roofGeo = new THREE.CylinderGeometry(7.2, 6.7, 0.9, 8);
    const roof = new THREE.Mesh(roofGeo, trimMat);
    roof.position.y = 28.7;
    roof.castShadow = true;
    g.add(roof);

    // Rotating Dual-Lens Green/White HDR Airport Beacon
    const mastGeo = new THREE.CylinderGeometry(0.18, 0.24, 3.2, 6);
    const mast = new THREE.Mesh(mastGeo, trimMat);
    mast.position.y = 30.7;
    g.add(mast);

    const beaconGroup = new THREE.Group();
    beaconGroup.position.y = 32.5;
    const lensGeo = new THREE.SphereGeometry(0.55, 8, 6);
    const whiteMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 3.3, 2.9), toneMapped: false });
    const greenMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 3.3, 1.1), toneMapped: false });
    const lensW = new THREE.Mesh(lensGeo, whiteMat);
    lensW.position.x = 0.65;
    const lensG = new THREE.Mesh(lensGeo, greenMat);
    lensG.position.x = -0.65;
    beaconGroup.add(lensW, lensG);
    g.add(beaconGroup);
    this.towerBeacons.push(beaconGroup);

    this.disposables.push(
      concreteMat, trimMat, glassMat, baseGeo, shaftGeo, collarGeo, cabGeo, roofGeo, mastGeo, lensGeo, whiteMat, greenMat
    );
    return g;
  }

  private buildHangar(_def: AirfieldDef, compact: boolean): {
    group: THREE.Group;
    doorLeft: THREE.Mesh;
    doorRight: THREE.Mesh;
    doorHalfTravel: number;
  } {
    const g = new THREE.Group();
    const w = compact ? 28 : 38;
    const d = compact ? 22 : 28;
    const h = compact ? 8.2 : 10.5;
    const doorW = compact ? 20 : 28;
    const doorH = compact ? 6.8 : 8.2;

    const wallMat = new THREE.MeshStandardMaterial({ color: compact ? 0x6b7280 : 0xb0b8bf, roughness: 0.72, metalness: 0.35 });
    const innerMat = new THREE.MeshStandardMaterial({ color: 0x2b323b, roughness: 0.88, metalness: 0.15 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x3b4e5c, roughness: 0.62, metalness: 0.45 });
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x2a333c, roughness: 0.56, metalness: 0.42 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.5 });
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.9 });
    const bayLightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.2, 1.5), toneMapped: false });

    // Concrete interior bay floor + yellow parking line
    const floor = new THREE.Mesh(new THREE.BoxGeometry(w - 0.5, 0.22, d - 0.5), floorMat);
    floor.position.set(0, 0.11, 0);
    floor.receiveShadow = true;
    g.add(floor);
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.24, d - 3), trimMat);
    line.position.set(0, 0.12, 0);
    g.add(line);

    // Back wall & left/right hollow bay walls
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.6), wallMat);
    backWall.position.set(0, h / 2, -d / 2);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    g.add(backWall);

    const sideGeo = new THREE.BoxGeometry(0.6, h, d);
    const leftWall = new THREE.Mesh(sideGeo, wallMat);
    leftWall.position.set(-w / 2, h / 2, 0);
    leftWall.castShadow = true;
    g.add(leftWall);
    const rightWall = new THREE.Mesh(sideGeo, wallMat);
    rightWall.position.set(w / 2, h / 2, 0);
    rightWall.castShadow = true;
    g.add(rightWall);

    // Front doorway side cheeks + overhead lintel beam
    const cheekW = (w - doorW) * 0.5;
    const cheekGeo = new THREE.BoxGeometry(cheekW, h, 0.6);
    for (const s of [-1, 1]) {
      const cheek = new THREE.Mesh(cheekGeo, wallMat);
      cheek.position.set(s * (doorW / 2 + cheekW / 2), h / 2, d / 2);
      cheek.castShadow = true;
      g.add(cheek);
    }
    const lintelH = h - doorH;
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.5, lintelH, 0.7), wallMat);
    lintel.position.set(0, doorH + lintelH / 2, d / 2);
    g.add(lintel);

    // Interior ceiling strips (warm glowing bay lighting)
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(w - 0.6, 0.25, d - 0.6), innerMat);
    ceiling.position.set(0, h - 0.15, 0);
    g.add(ceiling);
    const lampGeo = new THREE.BoxGeometry(doorW * 0.6, 0.18, 0.6);
    for (const lz of [-d * 0.25, d * 0.15]) {
      const lamp = new THREE.Mesh(lampGeo, bayLightMat);
      lamp.position.set(0, h - 0.35, lz);
      g.add(lamp);
    }

    // Arched corrugated roof
    const archGeo = new THREE.CylinderGeometry(d * 0.52, d * 0.52, w + 0.8, 16, 1, false, 0, Math.PI);
    archGeo.rotateZ(Math.PI / 2);
    archGeo.scale(1, 0.36, 1);
    const arch = new THREE.Mesh(archGeo, roofMat);
    arch.position.y = h;
    arch.castShadow = true;
    g.add(arch);

    // Animated twin sliding hangar doors
    const leafGeo = new THREE.BoxGeometry(doorW * 0.5 + 0.15, doorH, 0.35);
    const doorLeft = new THREE.Mesh(leafGeo, doorMat);
    doorLeft.position.set(-doorW * 0.25, doorH * 0.5, d / 2 + 0.18);
    doorLeft.castShadow = true;
    g.add(doorLeft);

    const doorRight = new THREE.Mesh(leafGeo, doorMat);
    doorRight.position.set(doorW * 0.25, doorH * 0.5, d / 2 + 0.18);
    doorRight.castShadow = true;
    g.add(doorRight);

    // Amber stripe accent
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.65, 0.4), trimMat);
    stripe.position.set(0, h - 0.6, d / 2 + 0.38);
    g.add(stripe);

    if (!compact) {
      const signTex = createHangarSignTexture();
      const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.4 });
      const signGeo = new THREE.PlaneGeometry(16, 2.8);
      const sign = new THREE.Mesh(signGeo, signMat);
      sign.position.set(0, h + 1.2, d / 2 + 0.42);
      g.add(sign);
      this.disposables.push(signTex, signMat, signGeo);
    }

    this.disposables.push(
      wallMat, innerMat, roofMat, doorMat, trimMat, floorMat, bayLightMat,
      floor.geometry, line.geometry, backWall.geometry, sideGeo, cheekGeo,
      lintel.geometry, ceiling.geometry, lampGeo, archGeo, leafGeo, stripe.geometry
    );
    return { group: g, doorLeft, doorRight, doorHalfTravel: doorW * 0.46 };
  }

  public setHangarDoorTarget(airfieldId: string, openTarget: number): void {
    const h = this.hangars.get(airfieldId);
    if (h) h.openTarget = Math.max(0, Math.min(1, openTarget));
  }

  public isHangarDoorAtTarget(airfieldId: string): boolean {
    const h = this.hangars.get(airfieldId);
    if (!h) return true;
    return Math.abs(h.openCurrent - h.openTarget) < 0.02;
  }

  public getHangarWaypoints(airfieldId: string): HangarWaypoints | null {
    const h = this.hangars.get(airfieldId) ?? this.hangars.get('KAEW');
    if (!h) return null;
    const def = h.def;
    const rad = (def.headingDeg * Math.PI) / 180;
    const cosY = Math.cos(-rad);
    const sinY = Math.sin(-rad);
    const toWorld = (lx: number, ly: number, lz: number) =>
      new THREE.Vector3(
        def.cx + lx * cosY + lz * sinY,
        def.elevation + ly,
        def.cz - lx * sinY + lz * cosY
      );

    const side = Math.sign(h.localBayX);
    const runwayExit = toWorld(0, RUNWAY_SLAB_OFFSET, h.localBayZ + 55);
    const apronTurn = toWorld(side * 42, RUNWAY_SLAB_OFFSET, h.localBayZ);
    const doorFront = toWorld(h.localDoorX, RUNWAY_SLAB_OFFSET, h.localDoorZ);
    const bayPark = toWorld(h.localBayX, RUNWAY_SLAB_OFFSET, h.localBayZ);

    const taxiHeadingDeg = ((def.headingDeg + (side > 0 ? 90 : -90)) + 360) % 360;
    const camPos = toWorld(h.localDoorX - side * 26, 11.5, h.localBayZ + 38);
    const camLook = toWorld(h.localBayX, 4.2, h.localBayZ);

    return {
      runwayExit,
      apronTurn,
      doorFront,
      bayPark,
      taxiHeadingDeg,
      parkHeadingDeg: taxiHeadingDeg,
      camPos,
      camLook,
    };
  }

  private buildWoodenPier(dropToWater: number): THREE.Group {
    const g = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4f34, roughness: 0.92 });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x453220, roughness: 0.95 });
    const buoyMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.45 });

    // Ramp sloping toward lake level
    const deckY = -Math.max(1.5, dropToWater - 1.2);
    const deckGeo = new THREE.BoxGeometry(58, 0.45, 5.2);
    const deck = new THREE.Mesh(deckGeo, woodMat);
    deck.position.set(24, deckY, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    g.add(deck);

    // Timber pilings
    const pileGeo = new THREE.CylinderGeometry(0.28, 0.32, 9.0, 6);
    for (let x = -2; x <= 52; x += 9) {
      for (const z of [-2.2, 2.2]) {
        const pile = new THREE.Mesh(pileGeo, postMat);
        pile.position.set(x, deckY - 3.6, z);
        g.add(pile);
      }
    }

    // Floating mooring buoys
    const buoyGeo = new THREE.SphereGeometry(0.85, 10, 8);
    for (const [bx, bz] of [
      [58, -14],
      [64, 16],
    ]) {
      const buoy = new THREE.Mesh(buoyGeo, buoyMat);
      buoy.position.set(bx, -dropToWater + 0.15, bz);
      g.add(buoy);
    }

    this.disposables.push(woodMat, postMat, buoyMat, deckGeo, pileGeo, buoyGeo);
    return g;
  }

  private buildWindsock(): WindsockUnit {
    const holder = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.5, metalness: 0.4 });
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.14, 9.2, 6);
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = 4.6;
    pole.castShadow = true;
    holder.add(pole);

    const pivot = new THREE.Group();
    pivot.position.y = 8.95;
    holder.add(pivot);

    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.72, side: THREE.DoubleSide });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.72, side: THREE.DoubleSide });
    this.disposables.push(poleMat, poleGeo, orangeMat, whiteMat);

    const segments: THREE.Mesh[] = [];
    const segLen = 0.78;
    for (let i = 0; i < 5; i++) {
      const r0 = 0.62 - i * 0.08;
      const r1 = 0.62 - (i + 1) * 0.08;
      const sGeo = new THREE.CylinderGeometry(r1, r0, segLen, 10, 1, true);
      sGeo.rotateX(Math.PI / 2);
      sGeo.translate(0, 0, segLen * 0.5);
      const seg = new THREE.Mesh(sGeo, i % 2 === 0 ? orangeMat : whiteMat);
      seg.position.z = i * segLen;
      pivot.add(seg);
      segments.push(seg);
      this.disposables.push(sGeo);
    }

    const unit = { pivot, segments };
    this.windsocks.push(unit);
    return unit;
  }

  public applyOriginShift(originX: number, originZ: number): void {
    this.originX = originX;
    this.originZ = originZ;
    for (const e of this.entries) {
      e.group.position.set(e.def.cx - originX, e.def.elevation, e.def.cz - originZ);
    }
    for (const we of this.waterEntries) {
      we.group.position.set(we.def.cx - originX, WATER_LEVEL, we.def.cz - originZ);
    }
  }

  public update(
    dt: number,
    aircraftWorldX: number,
    aircraftWorldY: number,
    aircraftWorldZ: number,
    windX: number,
    windZ: number
  ): void {
    this.elapsed += dt;

    // Rotate control tower beacons (~0.85 rad/s)
    for (const b of this.towerBeacons) {
      b.rotation.y += dt * 1.4;
    }

    // Smoothly slide hangar doors open / closed
    for (const h of this.hangars.values()) {
      const diff = h.openTarget - h.openCurrent;
      if (Math.abs(diff) > 0.002) {
        h.openCurrent += Math.sign(diff) * Math.min(Math.abs(diff), dt * 0.55);
      } else {
        h.openCurrent = h.openTarget;
      }
      const baseHalf = h.doorHalfTravel * 0.54;
      const offset = baseHalf + h.openCurrent * h.doorHalfTravel;
      h.doorLeft.position.x = -offset;
      h.doorRight.position.x = offset;
    }

    // Animate cloth-wave windsocks aligned with live wind direction & speed
    const windSpeed = Math.hypot(windX, windZ);
    const windYaw = windSpeed > 0.1 ? Math.atan2(windX, windZ) : 0;
    const inflate = Math.min(1, windSpeed / 10.5);

    for (const ws of this.windsocks) {
      ws.pivot.rotation.y = windYaw;
      for (let i = 0; i < ws.segments.length; i++) {
        const seg = ws.segments[i];
        // Droop when calm, snap horizontal when breezy/gusty
        const droop = (1 - inflate) * (0.28 + i * 0.12);
        const ripple = Math.sin(this.elapsed * (4.5 + windSpeed * 0.8) - i * 1.1) * (0.04 + 0.08 * inflate);
        seg.rotation.x = droop + ripple;
        seg.rotation.y = Math.cos(this.elapsed * (3.8 + windSpeed * 0.6) - i * 0.9) * 0.05 * inflate;
      }
    }

    // Update functional 4-lamp PAPI arrays based on live 3.0° glide slope
    const whiteHdr = new THREE.Color(3.0, 2.9, 2.65);
    const redHdr = new THREE.Color(3.2, 0.25, 0.15);
    const thresholdsDeg = [2.5, 2.83, 3.17, 3.5]; // Inner (leftmost/closest) -> Outer

    for (const p of this.papis) {
      const dx = aircraftWorldX - p.worldX;
      const dz = aircraftWorldZ - p.worldZ;
      const dy = aircraftWorldY - p.worldY;
      const alongApproach = dx * p.approachDirX + dz * p.approachDirZ;

      if (alongApproach <= 20) {
        // Default nominal 2-white / 2-red when behind or departing
        p.lamps[0].color.copy(redHdr);
        p.lamps[1].color.copy(redHdr);
        p.lamps[2].color.copy(whiteHdr);
        p.lamps[3].color.copy(whiteHdr);
      } else {
        const horiz = Math.hypot(dx, dz);
        const glideDeg = (Math.atan2(dy, Math.max(1, horiz)) * 180) / Math.PI;
        for (let i = 0; i < 4; i++) {
          // Standard PAPI: outer (i=3) turns white first at 2.5°, inner (i=0) last at 3.5°
          const thresh = thresholdsDeg[3 - i];
          p.lamps[i].color.copy(glideDeg >= thresh ? whiteHdr : redHdr);
        }
      }
    }

    // Keep reference to origin for potential future dynamic airfield cues
    void this.originX;
    void this.originZ;
  }

  public dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
