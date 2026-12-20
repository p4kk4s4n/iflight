import * as THREE from 'three';
import type { AircraftId, SkinId } from '../types/sim';
import type { FlightPhysics } from './FlightPhysics';
import { getSkinMeta, getSkinTexture } from './Skins';

function createPanelTexture(theme: 'bush' | 'fighter' | 'alien'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d')!;

  if (theme === 'bush') {
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, c.width - 8, c.height - 8);

    const dials = [
      { x: 96, y: 80, r: 44, label: 'IAS', col: '#10b981' },
      { x: 204, y: 80, r: 46, label: 'AI', col: '#38bdf8' },
      { x: 312, y: 80, r: 44, label: 'ALT', col: '#f8fafc' },
      { x: 416, y: 80, r: 38, label: 'RPM', col: '#f59e0b' },
    ];
    for (const d of dials) {
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fillStyle = '#091018';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#475569';
      ctx.stroke();
      if (d.label === 'AI') {
        ctx.save();
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r - 4, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = '#0284c7';
        ctx.fillRect(d.x - d.r, d.y - d.r, d.r * 2, d.r);
        ctx.fillStyle = '#78350f';
        ctx.fillRect(d.x - d.r, d.y, d.r * 2, d.r);
        ctx.restore();
      }
      ctx.strokeStyle = d.col;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x + Math.cos(-0.8) * (d.r - 10), d.y + Math.sin(-0.8) * (d.r - 10));
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 14px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(d.label, d.x, d.y + d.r - 12);
    }
  } else if (theme === 'fighter') {
    ctx.fillStyle = '#050b07';
    ctx.fillRect(0, 0, c.width, c.height);
    // Triple military MFDs
    const mfds = [
      { x: 24, w: 140, title: 'RDR / MAP' },
      { x: 186, w: 140, title: 'ENG / N1' },
      { x: 348, w: 140, title: 'HSI / NAV' },
    ];
    for (const m of mfds) {
      ctx.fillStyle = '#06190e';
      ctx.fillRect(m.x, 20, m.w, 120);
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(m.x, 20, m.w, 120);
      ctx.strokeStyle = 'rgba(34,197,94,0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(m.x + m.w / 2, 84, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(m.x + 12, 84);
      ctx.lineTo(m.x + m.w - 12, 84);
      ctx.stroke();
      ctx.fillStyle = '#4ade80';
      ctx.font = 'bold 13px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(m.title, m.x + m.w / 2, 38);
    }
  } else {
    // Alien holographic plasma console
    ctx.fillStyle = '#040612';
    ctx.fillRect(0, 0, c.width, c.height);
    const grad = ctx.createLinearGradient(0, 0, c.width, 0);
    grad.addColorStop(0, '#06b6d4');
    grad.addColorStop(0.5, '#a855f7');
    grad.addColorStop(1, '#06b6d4');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 14, c.width - 20, c.height - 28);
    for (let i = 0; i < 3; i++) {
      const cx = 104 + i * 152;
      ctx.strokeStyle = i === 1 ? '#c084fc' : '#22d3ee';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, 80, 42 - i * 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, 80, 22, 0.3, Math.PI * 1.6);
      ctx.stroke();
    }
    ctx.fillStyle = '#67e8f9';
    ctx.font = 'bold 13px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PHASE FLUX', 104, 138);
    ctx.fillText('GRAV CORE', 256, 138);
    ctx.fillText('VECTOR NAV', 408, 138);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function normalizePlanarUVs(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  if (!pos || !uv) return;
  let minX = Infinity, maxX = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const spanX = Math.max(0.001, maxX - minX);
  const spanZ = Math.max(0.001, maxZ - minZ);
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) - minX) / spanX, 1 - (pos.getZ(i) - minZ) / spanZ);
  }
  uv.needsUpdate = true;
}

interface SkinMatEntry {
  primary: THREE.MeshStandardMaterial;
  secondary: THREE.MeshStandardMaterial;
  accent?: THREE.MeshStandardMaterial;
  defaults: [number, number, number];
  defaultMetalness: number;
  defaultRoughness: number;
}

export class AircraftMesh {
  public readonly root = new THREE.Group();
  private activeId: AircraftId = 'bush';
  private activeSkin: SkinId = 'standard';

  // Skin-targetable material handles per airframe (universal across all 6 aircraft)
  private skinRegistry: Partial<Record<AircraftId, SkinMatEntry>> = {};

  private readonly bushGroup = new THREE.Group();
  private readonly fighterGroup = new THREE.Group();
  private readonly alienGroup = new THREE.Group();
  private readonly seaplaneGroup = new THREE.Group();
  private readonly heliGroup = new THREE.Group();
  private readonly bomberGroup = new THREE.Group();

  // Seaplane articulated pivots
  private readonly spLeftProp = new THREE.Group();
  private readonly spRightProp = new THREE.Group();
  private readonly spPropBlurMat: THREE.MeshBasicMaterial;
  private readonly spGearGroup = new THREE.Group();
  private readonly spRudderPivot = new THREE.Group();
  private readonly spElevatorPivot = new THREE.Group();

  // Helicopter articulated pivots
  private readonly hMainRotor = new THREE.Group();
  private readonly hTailRotor = new THREE.Group();
  private readonly hRotorBlurMat: THREE.MeshBasicMaterial;
  private heliRotorAngle = 0;

  // Bomber articulated pivots & animated bomb bay doors
  private readonly bGearGroup = new THREE.Group();
  private readonly bDoorLeft = new THREE.Group();
  private readonly bDoorRight = new THREE.Group();
  private readonly bTurbineGlowMats: THREE.MeshBasicMaterial[] = [];
  private bombBayTimer = 0;
  private bombBayOpen = 0;

  // Bushcat articulated pivots
  private readonly leftAileronPivot = new THREE.Group();
  private readonly rightAileronPivot = new THREE.Group();
  private readonly leftFlapPivot = new THREE.Group();
  private readonly rightFlapPivot = new THREE.Group();
  private readonly elevatorPivot = new THREE.Group();
  private readonly rudderPivot = new THREE.Group();
  private readonly yokeColumnPivot = new THREE.Group();
  private readonly yokeWheelPivot = new THREE.Group();
  private readonly propPivot = new THREE.Group();
  private readonly propBlurMat: THREE.MeshBasicMaterial;
  private readonly noseGearPivot = new THREE.Group();
  private readonly noseWheelMesh: THREE.Mesh;
  private readonly leftWheelMesh: THREE.Mesh;
  private readonly rightWheelMesh: THREE.Mesh;
  private readonly noseStrut: THREE.Mesh;
  private readonly leftGearLeg: THREE.Mesh;
  private readonly rightGearLeg: THREE.Mesh;
  private readonly strobeLeftMat: THREE.MeshBasicMaterial;
  private readonly strobeRightMat: THREE.MeshBasicMaterial;
  private readonly beaconTailMat: THREE.MeshBasicMaterial;

  // Fighter Jet articulated pivots & afterburner plumes
  private readonly fLeftElevon = new THREE.Group();
  private readonly fRightElevon = new THREE.Group();
  private readonly fLeftRudder = new THREE.Group();
  private readonly fRightRudder = new THREE.Group();
  private readonly fHotasPivot = new THREE.Group();
  private readonly fGearGroup = new THREE.Group();
  private readonly fGearDoors: { pivot: THREE.Group; side: number }[] = [];
  private readonly fBurners: THREE.Group[] = [];
  private readonly fBurnerMats: THREE.MeshBasicMaterial[] = [];
  private readonly fDiamondMats: THREE.MeshBasicMaterial[] = [];

  // Alien Prototype articulated pivots & plasma rings
  private readonly aOuterRing = new THREE.Group();
  private readonly aInnerRing = new THREE.Group();
  private readonly aLeftFin = new THREE.Group();
  private readonly aRightFin = new THREE.Group();
  private readonly aCoreMat: THREE.MeshBasicMaterial;
  private readonly aConduitMat: THREE.MeshBasicMaterial;
  private readonly aOrbPivot = new THREE.Group();
  private readonly aGearGroup = new THREE.Group();

  private strobeTimer = 0;
  private readonly disposables: { dispose: () => void }[] = [];

  constructor() {
    this.propBlurMat = new THREE.MeshBasicMaterial({
      color: 0x1e293b,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.strobeLeftMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.1, 0.1), toneMapped: false });
    this.strobeRightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.1, 0.1), toneMapped: false });
    this.beaconTailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.2, 0.12), toneMapped: false });
    this.aCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.25, 2.7, 3.6),
      transparent: true,
      opacity: 0.9,
      toneMapped: false,
    });
    this.aConduitMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.2, 2.2, 3.4),
      toneMapped: false,
    });
    this.spPropBlurMat = new THREE.MeshBasicMaterial({
      color: 0x1e293b,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.hRotorBlurMat = new THREE.MeshBasicMaterial({
      color: 0x1e293b,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposables.push(
      this.propBlurMat,
      this.spPropBlurMat,
      this.hRotorBlurMat,
      this.strobeLeftMat,
      this.strobeRightMat,
      this.beaconTailMat,
      this.aCoreMat,
      this.aConduitMat
    );

    const refs = this.buildBushcat();
    this.noseWheelMesh = refs.noseWheelMesh;
    this.leftWheelMesh = refs.leftWheelMesh;
    this.rightWheelMesh = refs.rightWheelMesh;
    this.noseStrut = refs.noseStrut;
    this.leftGearLeg = refs.leftGearLeg;
    this.rightGearLeg = refs.rightGearLeg;

    this.buildFighterJet();
    this.buildAlienPrototype();
    this.buildSeaplane();
    this.buildHelicopter();
    this.buildBomber();

    this.root.add(this.bushGroup);
    this.root.add(this.fighterGroup);
    this.root.add(this.alienGroup);
    this.root.add(this.seaplaneGroup);
    this.root.add(this.heliGroup);
    this.root.add(this.bomberGroup);

    this.setAircraft('bush');
  }

  public triggerBombBay(): void {
    this.bombBayTimer = 3.2;
  }

  public setAircraft(id: AircraftId): void {
    this.activeId = id;
    this.bushGroup.visible = id === 'bush';
    this.fighterGroup.visible = id === 'fighter';
    this.alienGroup.visible = id === 'alien';
    this.seaplaneGroup.visible = id === 'seaplane';
    this.heliGroup.visible = id === 'heli';
    this.bomberGroup.visible = id === 'bomber';
    this.applySkin(this.activeSkin);
  }

  public applySkin(skinId: SkinId): void {
    this.activeSkin = skinId;
    const meta = getSkinMeta(skinId);
    const tex = getSkinTexture(skinId);

    for (const entry of Object.values(this.skinRegistry)) {
      if (!entry) continue;
      if (skinId === 'standard') {
        entry.primary.color.setHex(entry.defaults[0]);
        entry.primary.map = null;
        entry.primary.metalness = entry.defaultMetalness;
        entry.primary.roughness = entry.defaultRoughness;
        entry.primary.needsUpdate = true;

        entry.secondary.color.setHex(entry.defaults[1]);
        entry.secondary.map = null;
        entry.secondary.needsUpdate = true;

        if (entry.accent) {
          entry.accent.color.setHex(entry.defaults[2]);
          entry.accent.map = null;
          entry.accent.needsUpdate = true;
        }
      } else {
        entry.primary.color.setHex(tex ? 0xffffff : meta.primaryHex);
        entry.primary.map = tex;
        entry.primary.metalness = Math.min(0.28, entry.defaultMetalness);
        entry.primary.roughness = Math.max(0.42, entry.defaultRoughness);
        entry.primary.needsUpdate = true;

        entry.secondary.color.setHex(meta.secondaryHex);
        entry.secondary.map = null;
        entry.secondary.needsUpdate = true;

        if (entry.accent) {
          entry.accent.color.setHex(meta.accentHex);
          entry.accent.map = null;
          entry.accent.needsUpdate = true;
        }
      }
    }
  }

  private addMesh(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    parent: THREE.Object3D,
    castShadow = true
  ): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = castShadow;
    m.receiveShadow = true;
    parent.add(m);
    this.disposables.push(geo);
    return m;
  }

  // =========================================================================
  // 1. AW-182 Bushcat (High-wing touring/bush prop — overhead seam fixed!)
  // =========================================================================
  private buildBushcat() {
    const p = this.bushGroup;
    const bodyWhite = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.58, metalness: 0.12 });
    const accentNavy = new THREE.MeshStandardMaterial({ color: 0x0f2744, roughness: 0.38, metalness: 0.25 });
    const accentAmber = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.36, metalness: 0.18 });
    this.skinRegistry.bush = {
      primary: bodyWhite,
      secondary: accentNavy,
      accent: accentAmber,
      defaults: [0xf1f5f9, 0x0f2744, 0xf59e0b],
      defaultMetalness: 0.12,
      defaultRoughness: 0.58,
    };
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e252e, roughness: 0.52, metalness: 0.65 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.92, metalness: 0.05 });
    const cabinDark = new THREE.MeshStandardMaterial({ color: 0x171d26, roughness: 0.85, metalness: 0.15 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x8ec5e8,
      roughness: 0.12,
      metalness: 0.0,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const redNavMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.25, 0.2), toneMapped: false });
    const greenNavMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 2.6, 0.55), toneMapped: false });
    const tailWhiteMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.4, 2.3), toneMapped: false });
    const landingLightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.0, 2.4), toneMapped: false });

    this.disposables.push(
      bodyWhite, accentNavy, accentAmber, darkMetal, tireMat, cabinDark, glassMat,
      redNavMat, greenNavMat, tailWhiteMat, landingLightMat
    );

    const cowl = this.addMesh(new THREE.BoxGeometry(1.16, 0.88, 1.55), bodyWhite, p);
    cowl.position.set(0, -0.05, -2.05);
    const cowlStripe = this.addMesh(new THREE.BoxGeometry(1.19, 0.18, 1.56), accentAmber, p);
    cowlStripe.position.set(0, -0.14, -2.05);
    const cowlLip = this.addMesh(new THREE.BoxGeometry(1.12, 0.80, 0.16), accentNavy, p);
    cowlLip.position.set(0, -0.05, -2.84);

    const cabinFloor = this.addMesh(new THREE.BoxGeometry(1.24, 0.56, 2.35), bodyWhite, p);
    cabinFloor.position.set(0, -0.22, -0.12);
    const bellyStripe = this.addMesh(new THREE.BoxGeometry(1.26, 0.16, 2.36), accentNavy, p);
    bellyStripe.position.set(0, -0.28, -0.12);

    const tailConeGeo = new THREE.CylinderGeometry(0.18, 0.56, 3.65, 8);
    tailConeGeo.rotateX(Math.PI / 2);
    tailConeGeo.scale(0.95, 1.12, 1.0);
    const tailCone = this.addMesh(tailConeGeo, bodyWhite, p);
    tailCone.position.set(0, 0.08, 2.72);

    const rearStripe = this.addMesh(new THREE.BoxGeometry(0.86, 0.14, 3.4), accentAmber, p);
    rearStripe.position.set(0, -0.02, 2.45);

    const roof = this.addMesh(new THREE.BoxGeometry(1.26, 0.16, 1.92), cabinDark, p);
    roof.position.set(0, 1.00, -0.06);

    for (const side of [-1, 1]) {
      const aPillar = this.addMesh(new THREE.CylinderGeometry(0.032, 0.038, 0.86, 6), cabinDark, p);
      aPillar.position.set(side * 0.56, 0.65, -1.1);
      aPillar.rotation.x = 0.58;
      const bPillar = this.addMesh(new THREE.BoxGeometry(0.055, 0.88, 0.08), cabinDark, p);
      bPillar.position.set(side * 0.58, 0.58, 0.15);
      const cPillar = this.addMesh(new THREE.BoxGeometry(0.08, 0.88, 0.18), bodyWhite, p);
      cPillar.position.set(side * 0.56, 0.58, 0.92);
    }

    const windscreen = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 0.92), glassMat);
    windscreen.position.set(0, 0.74, -1.04);
    windscreen.rotation.set(-0.62, 0, 0);
    p.add(windscreen);
    this.disposables.push(windscreen.geometry);

    for (const side of [-1, 1]) {
      const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.68), glassMat);
      sideGlass.position.set(side * 0.60, 0.64, 0.02);
      sideGlass.rotation.y = side * (Math.PI / 2);
      p.add(sideGlass);
      this.disposables.push(sideGlass.geometry);
    }

    const dash = this.addMesh(new THREE.BoxGeometry(1.16, 0.34, 0.42), cabinDark, p);
    dash.position.set(0, 0.26, -1.06);
    const glareShield = this.addMesh(new THREE.BoxGeometry(1.18, 0.07, 0.50), cabinDark, p);
    glareShield.position.set(0, 0.44, -1.02);

    const panelTex = createPanelTexture('bush');
    const panelMat = new THREE.MeshStandardMaterial({
      map: panelTex,
      emissiveMap: panelTex,
      emissive: new THREE.Color(0.35, 0.55, 0.52),
      emissiveIntensity: 0.65,
      roughness: 0.5,
    });
    const panelPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.28), panelMat);
    panelPlane.position.set(0, 0.28, -0.84);
    p.add(panelPlane);
    this.disposables.push(panelTex, panelMat, panelPlane.geometry);

    this.yokeColumnPivot.position.set(0, 0.27, -0.78);
    p.add(this.yokeColumnPivot);
    const yokeShaft = this.addMesh(new THREE.CylinderGeometry(0.022, 0.025, 0.34, 8), darkMetal, this.yokeColumnPivot);
    yokeShaft.rotation.x = Math.PI / 2;
    yokeShaft.position.set(0, 0, 0.16);
    this.yokeWheelPivot.position.set(0, 0, 0.33);
    this.yokeColumnPivot.add(this.yokeWheelPivot);
    const yokeBar = this.addMesh(new THREE.BoxGeometry(0.32, 0.036, 0.032), cabinDark, this.yokeWheelPivot);
    yokeBar.position.set(0, -0.02, 0);
    for (const side of [-1, 1]) {
      const grip = this.addMesh(new THREE.BoxGeometry(0.036, 0.16, 0.038), cabinDark, this.yokeWheelPivot);
      grip.position.set(side * 0.15, 0.05, 0);
    }

    // Seamless solid wing center carry-through box (eliminates 1–2 px roof/wing slit!)
    const wingCenterBox = this.addMesh(new THREE.BoxGeometry(1.65, 0.24, 1.45), bodyWhite, p);
    wingCenterBox.position.set(0, 1.01, -0.22);

    const dihedral = (2.5 * Math.PI) / 180;
    const wingOutSpan = 4.95;
    const wingChord = 1.62;

    for (const side of [-1, 1]) {
      const wingGroup = new THREE.Group();
      wingGroup.position.set(0, 0.98, -0.15);
      wingGroup.rotation.z = side * dihedral;
      p.add(wingGroup);

      // Start wing halves cleanly inside the carry-through box at ±0.52 (no center seam!)
      const mainWing = this.addMesh(new THREE.BoxGeometry(wingOutSpan, 0.19, wingChord * 0.72), bodyWhite, wingGroup);
      mainWing.position.set(side * (0.52 + wingOutSpan * 0.5), 0, -0.16);

      const tipCap = this.addMesh(new THREE.BoxGeometry(0.36, 0.17, wingChord * 0.74), accentAmber, wingGroup);
      tipCap.position.set(side * (0.52 + wingOutSpan + 0.14), 0, -0.15);

      const leBand = this.addMesh(new THREE.BoxGeometry(wingOutSpan, 0.14, 0.16), accentNavy, wingGroup);
      leBand.position.set(side * (0.52 + wingOutSpan * 0.5), 0, -0.78);

      const strutGeo = new THREE.CylinderGeometry(0.035, 0.035, 2.42, 6);
      strutGeo.rotateZ(-side * 1.0);
      const strut = this.addMesh(strutGeo, accentNavy, p);
      strut.position.set(side * 1.63, 0.30, -0.22);

      const flapPivot = side === -1 ? this.leftFlapPivot : this.rightFlapPivot;
      flapPivot.position.set(side * 1.95, -0.02, 0.42);
      wingGroup.add(flapPivot);
      const flapMesh = this.addMesh(new THREE.BoxGeometry(2.15, 0.09, 0.46), accentAmber, flapPivot);
      flapMesh.position.set(0, 0, 0.22);

      const ailPivot = side === -1 ? this.leftAileronPivot : this.rightAileronPivot;
      ailPivot.position.set(side * 4.22, -0.01, 0.42);
      wingGroup.add(ailPivot);
      const ailMesh = this.addMesh(new THREE.BoxGeometry(2.05, 0.08, 0.42), accentNavy, ailPivot);
      ailMesh.position.set(0, 0, 0.20);

      const navGeo = new THREE.SphereGeometry(0.09, 8, 6);
      const navMesh = new THREE.Mesh(navGeo, side === -1 ? redNavMat : greenNavMat);
      navMesh.position.set(side * (0.52 + wingOutSpan + 0.32), 0.02, -0.35);
      wingGroup.add(navMesh);
      const strobeMesh = new THREE.Mesh(navGeo, side === -1 ? this.strobeLeftMat : this.strobeRightMat);
      strobeMesh.position.set(side * (0.52 + wingOutSpan + 0.34), 0.06, 0.1);
      wingGroup.add(strobeMesh);
      this.disposables.push(navGeo);
    }

    const lLight = new THREE.Mesh(new THREE.CircleGeometry(0.11, 10), landingLightMat);
    lLight.position.set(0.32, -0.24, -2.93);
    lLight.rotation.y = Math.PI;
    p.add(lLight);
    this.disposables.push(lLight.geometry);

    const hStab = this.addMesh(new THREE.BoxGeometry(3.45, 0.10, 0.72), bodyWhite, p);
    hStab.position.set(0, 0.22, 4.08);
    this.elevatorPivot.position.set(0, 0.22, 4.44);
    p.add(this.elevatorPivot);
    const elevator = this.addMesh(new THREE.BoxGeometry(3.38, 0.08, 0.42), accentAmber, this.elevatorPivot);
    elevator.position.set(0, 0, 0.20);

    const vFin = this.addMesh(new THREE.BoxGeometry(0.12, 1.55, 1.05), accentNavy, p);
    vFin.position.set(0, 0.96, 4.02);
    vFin.rotation.x = -0.22;
    this.rudderPivot.position.set(0, 0.98, 4.54);
    p.add(this.rudderPivot);
    const rudder = this.addMesh(new THREE.BoxGeometry(0.10, 1.52, 0.56), accentAmber, this.rudderPivot);
    rudder.position.set(0, 0, 0.26);

    const tailGeo = new THREE.SphereGeometry(0.08, 8, 6);
    const tailBeacon = new THREE.Mesh(tailGeo, this.beaconTailMat);
    tailBeacon.position.set(0, 1.78, 4.18);
    p.add(tailBeacon);
    const sternLight = new THREE.Mesh(tailGeo, tailWhiteMat);
    sternLight.position.set(0, 0.26, 4.92);
    p.add(sternLight);
    this.disposables.push(tailGeo);

    this.propPivot.position.set(0, -0.06, -2.96);
    p.add(this.propPivot);
    const spinnerGeo = new THREE.ConeGeometry(0.24, 0.52, 12);
    spinnerGeo.rotateX(-Math.PI / 2);
    const spinner = this.addMesh(spinnerGeo, accentAmber, this.propPivot);
    spinner.position.z = -0.18;
    const blade = this.addMesh(new THREE.BoxGeometry(0.15, 2.08, 0.035), darkMetal, this.propPivot);
    blade.position.z = 0.02;
    for (const end of [-1, 1]) {
      const tip = this.addMesh(new THREE.BoxGeometry(0.155, 0.16, 0.038), accentAmber, this.propPivot);
      tip.position.set(0, end * 0.96, 0.02);
    }
    const blurDisc = new THREE.Mesh(new THREE.CircleGeometry(1.06, 24), this.propBlurMat);
    blurDisc.position.set(0, -0.06, -2.95);
    p.add(blurDisc);
    this.disposables.push(blurDisc.geometry);

    const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    this.disposables.push(wheelGeo);

    this.noseGearPivot.position.set(0, -0.46, -2.05);
    p.add(this.noseGearPivot);
    const noseStrut = this.addMesh(new THREE.CylinderGeometry(0.045, 0.045, 0.92, 6), darkMetal, this.noseGearPivot);
    noseStrut.position.y = -0.44;
    const noseWheelMesh = new THREE.Mesh(wheelGeo, tireMat);
    noseWheelMesh.scale.setScalar(0.84);
    noseWheelMesh.position.y = -0.88;
    noseWheelMesh.castShadow = true;
    this.noseGearPivot.add(noseWheelMesh);

    const leftGearLeg = this.addMesh(new THREE.BoxGeometry(0.14, 1.38, 0.16), darkMetal, p);
    leftGearLeg.position.set(-0.95, -0.82, 0.35);
    leftGearLeg.rotation.z = -0.52;
    const leftWheelMesh = new THREE.Mesh(wheelGeo, tireMat);
    leftWheelMesh.position.set(-1.32, -1.30, 0.35);
    leftWheelMesh.castShadow = true;
    p.add(leftWheelMesh);

    const rightGearLeg = this.addMesh(new THREE.BoxGeometry(0.14, 1.38, 0.16), darkMetal, p);
    rightGearLeg.position.set(0.95, -0.82, 0.35);
    rightGearLeg.rotation.z = 0.52;
    const rightWheelMesh = new THREE.Mesh(wheelGeo, tireMat);
    rightWheelMesh.position.set(1.32, -1.30, 0.35);
    rightWheelMesh.castShadow = true;
    p.add(rightWheelMesh);

    return { noseWheelMesh, leftWheelMesh, rightWheelMesh, noseStrut, leftGearLeg, rightGearLeg };
  }

  // =========================================================================
  // 2. VX-22 RaptorJet (Supersonic stealth swept-wing fighter + Afterburners)
  // =========================================================================
  private buildFighterJet(): void {
    const p = this.fighterGroup;
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.42, metalness: 0.52 });
    const hullDark = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.46, metalness: 0.62 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.3 });
    this.skinRegistry.fighter = {
      primary: hullMat,
      secondary: hullDark,
      accent: trimMat,
      defaults: [0x475569, 0x1e293b, 0xf59e0b],
      defaultMetalness: 0.52,
      defaultRoughness: 0.42,
    };
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.9 });
    const canopyMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      roughness: 0.08,
      metalness: 0.15,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const hudGlassMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.25, 2.2, 0.7),
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.disposables.push(hullMat, hullDark, trimMat, tireMat, canopyMat, hudGlassMat);

    // Pointed supersonic nose radome
    const radomeGeo = new THREE.ConeGeometry(0.68, 3.6, 8);
    radomeGeo.rotateX(-Math.PI / 2);
    radomeGeo.scale(1.15, 0.72, 1.0);
    const radome = this.addMesh(radomeGeo, hullDark, p);
    radome.position.set(0, 0.02, -5.6);

    // Blended angular main fuselage
    const fuse = this.addMesh(new THREE.BoxGeometry(2.1, 0.96, 8.8), hullMat, p);
    fuse.position.set(0, 0.0, 0.4);
    const spine = this.addMesh(new THREE.BoxGeometry(1.15, 0.55, 6.2), hullDark, p);
    spine.position.set(0, 0.56, 1.2);

    // Chined side air intakes
    for (const side of [-1, 1]) {
      const intake = this.addMesh(new THREE.BoxGeometry(0.95, 0.74, 5.2), hullDark, p);
      intake.position.set(side * 1.48, -0.08, -0.4);
      const lip = this.addMesh(new THREE.BoxGeometry(0.98, 0.12, 0.3), trimMat, p);
      lip.position.set(side * 1.48, 0.30, -2.95);
    }

    // Swept diamond/delta wings using ExtrudeGeometry
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, -3.2);
    wingShape.lineTo(5.6, 1.8);
    wingShape.lineTo(5.6, 3.2);
    wingShape.lineTo(0, 3.8);
    wingShape.closePath();

    for (const side of [-1, 1]) {
      const wGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.05, bevelSegments: 1 });
      wGeo.rotateX(Math.PI / 2);
      if (side === -1) wGeo.scale(-1, 1, 1);
      normalizePlanarUVs(wGeo);
      const w = this.addMesh(wGeo, hullMat, p);
      w.position.set(side * 1.15, 0.14, 0.5);

      // Wingtip nav strobe
      const nGeo = new THREE.SphereGeometry(0.11, 6, 5);
      const nav = new THREE.Mesh(
        nGeo,
        new THREE.MeshBasicMaterial({ color: side === -1 ? new THREE.Color(2.8, 0.25, 0.2) : new THREE.Color(0.25, 2.8, 0.6), toneMapped: false })
      );
      nav.position.set(side * 6.72, 0.08, 3.0);
      p.add(nav);
      this.disposables.push(nGeo, nav.material as THREE.Material);
    }

    // Twin outward-canted vertical stabilizers & articulated rudders
    for (const side of [-1, 1]) {
      const tailHolder = new THREE.Group();
      tailHolder.position.set(side * 1.55, 0.45, 3.9);
      tailHolder.rotation.z = -side * 0.42;
      p.add(tailHolder);

      const vTail = this.addMesh(new THREE.BoxGeometry(0.14, 2.35, 2.15), hullDark, tailHolder);
      vTail.position.set(0, 1.15, 0);
      vTail.rotation.x = -0.35;

      const rPivot = side === -1 ? this.fLeftRudder : this.fRightRudder;
      rPivot.position.set(0, 1.15, 1.1);
      tailHolder.add(rPivot);
      const rudder = this.addMesh(new THREE.BoxGeometry(0.11, 1.9, 0.65), trimMat, rPivot);
      rudder.position.set(0, 0, 0.3);
    }

    // Horizontal rear articulated elevons
    for (const side of [-1, 1]) {
      const ePivot = side === -1 ? this.fLeftElevon : this.fRightElevon;
      ePivot.position.set(side * 2.45, 0.06, 4.95);
      p.add(ePivot);
      const elevon = this.addMesh(new THREE.BoxGeometry(2.65, 0.10, 1.55), hullDark, ePivot);
      elevon.position.set(0, 0, 0.72);
    }

    // Twin Rear Exhaust Nozzles + HDR Afterburner Plumes & Mach Shock Diamonds
    for (const side of [-1, 1]) {
      const nozGeo = new THREE.CylinderGeometry(0.56, 0.46, 1.25, 12);
      nozGeo.rotateX(Math.PI / 2);
      const noz = this.addMesh(nozGeo, hullDark, p);
      noz.position.set(side * 0.78, -0.02, 5.25);

      const burnerGroup = new THREE.Group();
      burnerGroup.position.set(side * 0.78, -0.02, 5.9);
      p.add(burnerGroup);

      const plumeGeo = new THREE.ConeGeometry(0.46, 4.8, 12, 1, true);
      plumeGeo.rotateX(Math.PI / 2);
      plumeGeo.translate(0, 0, 2.4);
      const bMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(3.6, 1.35, 0.25),
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      });
      const plume = new THREE.Mesh(plumeGeo, bMat);
      burnerGroup.add(plume);

      const dGeo = new THREE.OctahedronGeometry(0.28, 0);
      dGeo.scale(1.0, 1.0, 2.2);
      const dMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.4, 2.4, 4.2),
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        toneMapped: false,
      });
      for (let d = 0; d < 3; d++) {
        const dia = new THREE.Mesh(dGeo, dMat);
        dia.position.z = 0.8 + d * 1.15;
        burnerGroup.add(dia);
      }

      this.fBurners.push(burnerGroup);
      this.fBurnerMats.push(bMat);
      this.fDiamondMats.push(dMat);
      this.disposables.push(plumeGeo, bMat, dGeo, dMat);
    }

    // Fighter Bubble Canopy, Glowing HUD Combiner, Triple MFDs & HOTAS Stick
    const canopyGeo = new THREE.SphereGeometry(0.76, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
    canopyGeo.scale(0.95, 0.82, 2.8);
    const canopy = new THREE.Mesh(canopyGeo, canopyMat);
    canopy.position.set(0, 0.42, -2.05);
    p.add(canopy);
    this.disposables.push(canopyGeo);

    const frame = this.addMesh(new THREE.BoxGeometry(1.18, 0.14, 0.6), hullDark, p);
    frame.position.set(0, 0.48, -3.1);
    const hudCombiner = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.34), hudGlassMat);
    hudCombiner.position.set(0, 0.74, -2.85);
    hudCombiner.rotation.x = -0.32;
    p.add(hudCombiner);
    this.disposables.push(hudCombiner.geometry);

    const fTex = createPanelTexture('fighter');
    const fPanelMat = new THREE.MeshStandardMaterial({
      map: fTex,
      emissiveMap: fTex,
      emissive: new THREE.Color(0.25, 1.0, 0.45),
      emissiveIntensity: 0.85,
      roughness: 0.4,
    });
    const fPanel = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 0.34), fPanelMat);
    fPanel.position.set(0, 0.42, -2.82);
    p.add(fPanel);
    this.disposables.push(fTex, fPanelMat, fPanel.geometry);

    this.fHotasPivot.position.set(0, 0.18, -2.42);
    p.add(this.fHotasPivot);
    const stick = this.addMesh(new THREE.CylinderGeometry(0.032, 0.042, 0.42, 8), hullDark, this.fHotasPivot);
    stick.position.y = 0.21;

    // Retractable Tricycle Landing Gear + Bay Doors
    p.add(this.fGearGroup);
    const wGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 12);
    wGeo.rotateZ(Math.PI / 2);
    this.disposables.push(wGeo);

    // Nose wheel
    const nStrut = this.addMesh(new THREE.CylinderGeometry(0.06, 0.06, 1.25, 6), hullDark, this.fGearGroup);
    nStrut.position.set(0, -0.95, -4.1);
    const nWheel = new THREE.Mesh(wGeo, tireMat);
    nWheel.scale.setScalar(0.8);
    nWheel.position.set(0, -1.52, -4.1);
    this.fGearGroup.add(nWheel);

    for (const side of [-1, 1]) {
      const mStrut = this.addMesh(new THREE.CylinderGeometry(0.075, 0.075, 1.35, 6), hullDark, this.fGearGroup);
      mStrut.position.set(side * 1.85, -0.92, 1.3);
      const mWheel = new THREE.Mesh(wGeo, tireMat);
      mWheel.position.set(side * 1.85, -1.52, 1.3);
      this.fGearGroup.add(mWheel);

      // Animated bay door hatch
      const dPivot = new THREE.Group();
      dPivot.position.set(side * 1.15, -0.49, 1.3);
      p.add(dPivot);
      const door = this.addMesh(new THREE.BoxGeometry(0.75, 0.05, 1.85), hullDark, dPivot);
      door.position.x = side * 0.37;
      this.fGearDoors.push({ pivot: dPivot, side });
    }
  }

  // =========================================================================
  // 3. X-09 Aetherion (Futuristic / Alien Anti-Grav Prototype)
  // =========================================================================
  private buildAlienPrototype(): void {
    const p = this.alienGroup;
    const obsidianMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.24, metalness: 0.82 });
    const slateMat = new THREE.MeshStandardMaterial({ color: 0x1e1b4b, roughness: 0.30, metalness: 0.68 });
    this.skinRegistry.alien = {
      primary: obsidianMat,
      secondary: slateMat,
      defaults: [0x0f172a, 0x1e1b4b, 0x22d3ee],
      defaultMetalness: 0.82,
      defaultRoughness: 0.24,
    };
    const violetGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.45, 3.6), toneMapped: false });
    const canopyMat = new THREE.MeshPhysicalMaterial({
      color: 0x67e8f9,
      roughness: 0.05,
      metalness: 0.35,
      transparent: true,
      opacity: 0.20,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposables.push(obsidianMat, slateMat, violetGlow, canopyMat);

    // Sculpted crescent-delta fuselage
    const hullShape = new THREE.Shape();
    hullShape.moveTo(0, -6.6);
    hullShape.lineTo(1.8, -2.5);
    hullShape.lineTo(7.1, 0.4);
    hullShape.lineTo(6.2, 1.9);
    hullShape.lineTo(2.9, 1.2);
    hullShape.lineTo(2.2, 4.9);
    hullShape.lineTo(0, 3.6);
    hullShape.lineTo(-2.2, 4.9);
    hullShape.lineTo(-2.9, 1.2);
    hullShape.lineTo(-6.2, 1.9);
    hullShape.lineTo(-7.1, 0.4);
    hullShape.lineTo(-1.8, -2.5);
    hullShape.closePath();

    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.42,
      bevelEnabled: true,
      bevelThickness: 0.26,
      bevelSize: 0.22,
      bevelSegments: 2,
    });
    hullGeo.rotateX(Math.PI / 2);
    normalizePlanarUVs(hullGeo);
    const hull = this.addMesh(hullGeo, obsidianMat, p);
    hull.position.set(0, 0.22, 0);

    // Upper sculpted dorsal fairing
    const dorsalGeo = new THREE.SphereGeometry(1.55, 16, 10);
    dorsalGeo.scale(1.05, 0.48, 3.4);
    const dorsal = this.addMesh(dorsalGeo, slateMat, p);
    dorsal.position.set(0, 0.42, -0.8);

    // Glowing HDR Cyan & Violet Energy Conduits along leading edges
    for (const side of [-1, 1]) {
      const conduit = this.addMesh(new THREE.BoxGeometry(0.14, 0.14, 5.95), this.aConduitMat, p, false);
      conduit.position.set(side * 4.45, 0.26, -1.0);
      conduit.rotation.y = side * 1.07;

      const tipCore = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), violetGlow);
      tipCore.position.set(side * 6.95, 0.14, 0.5);
      p.add(tipCore);
      this.disposables.push(tipCore.geometry);

      // Articulated rear plasma-tipped control fins
      const fPivot = side === -1 ? this.aLeftFin : this.aRightFin;
      fPivot.position.set(side * 2.25, 0.35, 3.85);
      p.add(fPivot);
      const fin = this.addMesh(new THREE.BoxGeometry(0.12, 1.45, 1.85), obsidianMat, fPivot);
      fin.position.set(0, 0.72, 0.35);
      fin.rotation.x = -0.45;
      fin.rotation.z = -side * 0.55;
      const finEdge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.45, 0.12), violetGlow);
      finEdge.position.set(0, 0.72, 1.26);
      finEdge.rotation.x = -0.45;
      finEdge.rotation.z = -side * 0.55;
      fPivot.add(finEdge);
      this.disposables.push(finEdge.geometry);
    }

    // Twin Counter-Rotating Plasma Core Rings at rear nacelle!
    this.aOuterRing.position.set(0, 0.28, 3.6);
    this.aInnerRing.position.set(0, 0.28, 3.6);
    p.add(this.aOuterRing, this.aInnerRing);

    const outerTorus = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.11, 8, 28), this.aConduitMat);
    outerTorus.rotation.x = Math.PI / 2;
    this.aOuterRing.add(outerTorus);
    const outerNodeGeo = new THREE.BoxGeometry(0.28, 0.16, 0.28);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const node = new THREE.Mesh(outerNodeGeo, violetGlow);
      node.position.set(Math.cos(a) * 1.55, 0, Math.sin(a) * 1.55);
      this.aOuterRing.add(node);
    }

    const innerTorus = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.09, 8, 24), violetGlow);
    innerTorus.rotation.x = Math.PI / 2;
    this.aInnerRing.add(innerTorus);
    this.disposables.push(outerTorus.geometry, outerNodeGeo, innerTorus.geometry);

    // Central pulsing plasma thrust core
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.68, 16, 12), this.aCoreMat);
    core.position.set(0, 0.16, 4.15);
    p.add(core);
    this.disposables.push(core.geometry);

    // Futuristic Holographic Cockpit Console + Floating Control Orb
    const canopyGeo = new THREE.SphereGeometry(0.95, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
    canopyGeo.scale(1.0, 0.72, 2.5);
    const canopy = new THREE.Mesh(canopyGeo, canopyMat);
    canopy.position.set(0, 0.42, -1.7);
    p.add(canopy);
    this.disposables.push(canopyGeo);

    const aTex = createPanelTexture('alien');
    const aPanelMat = new THREE.MeshBasicMaterial({ map: aTex, transparent: true, opacity: 0.85, toneMapped: false });
    const aPanel = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.34), aPanelMat);
    aPanel.position.set(0, 0.40, -2.55);
    p.add(aPanel);
    this.disposables.push(aTex, aPanelMat, aPanel.geometry);

    this.aOrbPivot.position.set(0, 0.38, -2.05);
    p.add(this.aOrbPivot);
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 1), this.aCoreMat);
    this.aOrbPivot.add(orb);
    this.disposables.push(orb.geometry);

    // Retractable Glowing Cyan Repulsor Landing Pads
    p.add(this.aGearGroup);
    const padGeo = new THREE.CylinderGeometry(0.42, 0.48, 0.16, 12);
    const padPositions: [number, number, number][] = [
      [0, -1.42, -3.5],
      [-2.3, -1.42, 1.4],
      [2.3, -1.42, 1.4],
    ];
    for (const [x, y, z] of padPositions) {
      const stalk = this.addMesh(new THREE.CylinderGeometry(0.06, 0.08, 1.05, 6), obsidianMat, this.aGearGroup);
      stalk.position.set(x, y + 0.56, z);
      const pad = new THREE.Mesh(padGeo, this.aConduitMat);
      pad.position.set(x, y, z);
      this.aGearGroup.add(pad);
    }
    this.disposables.push(padGeo);
  }

  // =========================================================================
  // 4. CL-215 AquaWing (Amphibious Twin-Prop Seaplane)
  // =========================================================================
  private buildSeaplane(): void {
    const p = this.seaplaneGroup;
    const primary = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.48, metalness: 0.14 });
    const secondary = new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.42, metalness: 0.22 });
    const accent = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.42, metalness: 0.18 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.65 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.92 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x7dd3fc, roughness: 0.1, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false,
    });
    this.skinRegistry.seaplane = {
      primary, secondary, accent,
      defaults: [0xfacc15, 0x0e7490, 0xea580c],
      defaultMetalness: 0.14,
      defaultRoughness: 0.48,
    };
    this.disposables.push(primary, secondary, accent, darkMetal, tireMat, glassMat);

    // Stepped boat-hull fuselage
    const hull = this.addMesh(new THREE.BoxGeometry(2.3, 1.55, 10.6), primary, p);
    hull.position.set(0, 0.2, -0.3);
    const keel = this.addMesh(new THREE.BoxGeometry(2.1, 0.65, 9.6), secondary, p);
    keel.position.set(0, -0.78, -0.2);
    const bowGeo = new THREE.ConeGeometry(1.18, 2.5, 8);
    bowGeo.rotateX(-Math.PI / 2);
    bowGeo.scale(0.98, 0.78, 1.0);
    const bow = this.addMesh(bowGeo, secondary, p);
    bow.position.set(0, -0.1, -6.4);

    // Cockpit wrap-around windscreen
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.72, 1.8), glassMat);
    canopy.position.set(0, 1.02, -3.5);
    p.add(canopy);
    this.disposables.push(canopy.geometry);

    // High straight amphibious wing + pylon
    const pylon = this.addMesh(new THREE.BoxGeometry(1.4, 0.7, 2.8), secondary, p);
    pylon.position.set(0, 1.15, 0.1);
    const wing = this.addMesh(new THREE.BoxGeometry(16.4, 0.30, 2.45), primary, p);
    wing.position.set(0, 1.55, 0.15);

    // Stabilizing wingtip pontoons & twin engine nacelles
    const propBlurGeo = new THREE.CircleGeometry(1.28, 20);
    this.disposables.push(propBlurGeo);
    for (const side of [-1, 1]) {
      const floatStrut = this.addMesh(new THREE.BoxGeometry(0.14, 1.35, 0.35), darkMetal, p);
      floatStrut.position.set(side * 6.8, 0.85, 0.15);
      const pontoonGeo = new THREE.CylinderGeometry(0.42, 0.38, 3.6, 10);
      pontoonGeo.rotateX(Math.PI / 2);
      const pontoon = this.addMesh(pontoonGeo, accent, p);
      pontoon.position.set(side * 6.8, 0.15, 0.0);

      const nacGeo = new THREE.CylinderGeometry(0.56, 0.50, 2.8, 10);
      nacGeo.rotateX(Math.PI / 2);
      const nac = this.addMesh(nacGeo, secondary, p);
      nac.position.set(side * 3.15, 1.62, -0.45);

      const propPivot = side === -1 ? this.spLeftProp : this.spRightProp;
      propPivot.position.set(side * 3.15, 1.62, -1.95);
      p.add(propPivot);
      const spinner = this.addMesh(new THREE.ConeGeometry(0.24, 0.52, 10), accent, propPivot);
      spinner.rotation.x = -Math.PI / 2;
      for (let b = 0; b < 3; b++) {
        const blade = this.addMesh(new THREE.BoxGeometry(0.18, 1.25, 0.04), darkMetal, propPivot);
        const ang = (b * Math.PI * 2) / 3;
        blade.position.set(Math.cos(ang) * 0.62, Math.sin(ang) * 0.62, 0);
        blade.rotation.z = ang + Math.PI / 2;
      }
      const blur = new THREE.Mesh(propBlurGeo, this.spPropBlurMat);
      blur.position.z = -0.02;
      propPivot.add(blur);
    }

    // High T-Tail with articulated rudder & elevator
    const vFin = this.addMesh(new THREE.BoxGeometry(0.26, 3.1, 2.2), primary, p);
    vFin.position.set(0, 2.15, 4.9);
    vFin.rotation.x = -0.22;
    this.spRudderPivot.position.set(0, 2.15, 6.0);
    p.add(this.spRudderPivot);
    const rudder = this.addMesh(new THREE.BoxGeometry(0.18, 2.6, 0.75), accent, this.spRudderPivot);
    rudder.position.z = 0.35;

    const hStab = this.addMesh(new THREE.BoxGeometry(6.2, 0.18, 1.35), primary, p);
    hStab.position.set(0, 3.45, 5.1);
    this.spElevatorPivot.position.set(0, 3.45, 5.75);
    p.add(this.spElevatorPivot);
    const elev = this.addMesh(new THREE.BoxGeometry(6.0, 0.14, 0.55), secondary, this.spElevatorPivot);
    elev.position.z = 0.25;

    // Retractable amphibious wheels
    p.add(this.spGearGroup);
    const wGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.24, 12);
    wGeo.rotateZ(Math.PI / 2);
    this.disposables.push(wGeo);
    const nWheel = new THREE.Mesh(wGeo, tireMat);
    nWheel.position.set(0, -1.55, -3.4);
    this.spGearGroup.add(nWheel);
    for (const side of [-1, 1]) {
      const leg = this.addMesh(new THREE.BoxGeometry(0.16, 1.15, 0.22), darkMetal, this.spGearGroup);
      leg.position.set(side * 1.55, -1.05, 0.9);
      const w = new THREE.Mesh(wGeo, tireMat);
      w.position.set(side * 1.85, -1.55, 0.9);
      this.spGearGroup.add(w);
    }
  }

  // =========================================================================
  // 5. AH-64V Valkyrie (VTOL Attack / Utility Helicopter)
  // =========================================================================
  private buildHelicopter(): void {
    const p = this.heliGroup;
    const primary = new THREE.MeshStandardMaterial({ color: 0x3f4e3a, roughness: 0.55, metalness: 0.28 });
    const secondary = new THREE.MeshStandardMaterial({ color: 0x1e2521, roughness: 0.50, metalness: 0.45 });
    const accent = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45, metalness: 0.2 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8, roughness: 0.08, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false,
    });
    this.skinRegistry.heli = {
      primary, secondary, accent,
      defaults: [0x3f4e3a, 0x1e2521, 0xf59e0b],
      defaultMetalness: 0.28,
      defaultRoughness: 0.55,
    };
    this.disposables.push(primary, secondary, accent, glassMat);

    // Tandem fuselage + armored cockpit canopy
    const body = this.addMesh(new THREE.BoxGeometry(1.85, 1.45, 6.2), primary, p);
    body.position.set(0, 0.15, -0.4);
    const nose = this.addMesh(new THREE.BoxGeometry(1.35, 1.05, 2.2), secondary, p);
    nose.position.set(0, -0.05, -4.0);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.85, 3.0), glassMat);
    canopy.position.set(0, 0.92, -1.9);
    canopy.rotation.x = 0.22;
    p.add(canopy);
    this.disposables.push(canopy.geometry);

    // Chin-mounted 30mm M230 chain gun
    const gunMount = this.addMesh(new THREE.BoxGeometry(0.45, 0.38, 0.6), secondary, p);
    gunMount.position.set(0, -0.78, -3.5);
    const barrel = this.addMesh(new THREE.CylinderGeometry(0.055, 0.065, 1.8, 8), secondary, p);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, -0.82, -4.5);

    // Stub weapon wings + Hydra rocket pods
    for (const side of [-1, 1]) {
      const stub = this.addMesh(new THREE.BoxGeometry(2.2, 0.22, 1.15), primary, p);
      stub.position.set(side * 1.95, 0.05, -0.1);
      const podGeo = new THREE.CylinderGeometry(0.26, 0.26, 1.45, 10);
      podGeo.rotateX(Math.PI / 2);
      const pod = this.addMesh(podGeo, secondary, p);
      pod.position.set(side * 2.55, -0.28, -0.15);
      const ring = this.addMesh(new THREE.CylinderGeometry(0.27, 0.27, 0.14, 10), accent, p);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(side * 2.55, -0.28, -0.82);
    }

    // Twin turbine cowlings + tapering tail boom
    for (const side of [-1, 1]) {
      const turb = this.addMesh(new THREE.BoxGeometry(0.72, 0.72, 2.8), secondary, p);
      turb.position.set(side * 0.92, 0.95, 0.4);
    }
    const tailBoom = this.addMesh(new THREE.BoxGeometry(0.68, 0.78, 5.4), primary, p);
    tailBoom.position.set(0, 0.35, 5.0);
    const vTail = this.addMesh(new THREE.BoxGeometry(0.18, 2.2, 1.2), primary, p);
    vTail.position.set(0, 1.15, 7.35);
    vTail.rotation.x = -0.32;
    const hTail = this.addMesh(new THREE.BoxGeometry(2.6, 0.14, 0.75), accent, p);
    hTail.position.set(0, 0.32, 6.75);

    // Main 4-blade spinning rotor + translucent blur disc
    const mast = this.addMesh(new THREE.CylinderGeometry(0.14, 0.18, 0.95, 8), secondary, p);
    mast.position.set(0, 1.45, -0.1);
    this.hMainRotor.position.set(0, 1.92, -0.1);
    p.add(this.hMainRotor);
    const hub = this.addMesh(new THREE.CylinderGeometry(0.42, 0.42, 0.22, 10), secondary, this.hMainRotor);
    hub.position.y = 0;
    for (let b = 0; b < 4; b++) {
      const holder = new THREE.Group();
      holder.rotation.y = (b * Math.PI) / 2;
      const blade = this.addMesh(new THREE.BoxGeometry(0.32, 0.05, 6.8), secondary, holder);
      blade.position.z = 3.55;
      const tip = this.addMesh(new THREE.BoxGeometry(0.34, 0.06, 0.65), accent, holder);
      tip.position.z = 6.7;
      this.hMainRotor.add(holder);
    }
    const rBlurGeo = new THREE.CircleGeometry(7.0, 28);
    rBlurGeo.rotateX(-Math.PI / 2);
    const rBlur = new THREE.Mesh(rBlurGeo, this.hRotorBlurMat);
    rBlur.position.y = 0.03;
    this.hMainRotor.add(rBlur);
    this.disposables.push(rBlurGeo);

    // Tail rotor (4 blades on starboard side)
    this.hTailRotor.position.set(0.42, 1.75, 7.65);
    p.add(this.hTailRotor);
    for (let b = 0; b < 4; b++) {
      const tb = this.addMesh(new THREE.BoxGeometry(0.05, 1.65, 0.18), accent, this.hTailRotor);
      tb.rotation.x = (b * Math.PI) / 2;
    }

    // Tubular landing skids
    for (const side of [-1, 1]) {
      const skid = this.addMesh(new THREE.CylinderGeometry(0.11, 0.11, 5.2, 8), secondary, p);
      skid.rotation.x = Math.PI / 2;
      skid.position.set(side * 1.35, -1.72, 0.0);
      for (const z of [-1.4, 1.4]) {
        const strut = this.addMesh(new THREE.CylinderGeometry(0.08, 0.08, 1.35, 6), secondary, p);
        strut.position.set(side * 1.15, -1.12, z);
        strut.rotation.z = side * 0.25;
      }
    }
  }

  // =========================================================================
  // 6. B-52X Stratofortress (Heavy 4-Engine Bomber + Animated Bomb Bay)
  // =========================================================================
  private buildBomber(): void {
    const p = this.bomberGroup;
    const primary = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.46, metalness: 0.36 });
    const secondary = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.50, metalness: 0.48 });
    const accent = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.40, metalness: 0.25 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.92 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x93c5fd, roughness: 0.10, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false,
    });
    this.skinRegistry.bomber = {
      primary, secondary, accent,
      defaults: [0x64748b, 0x1e293b, 0xf59e0b],
      defaultMetalness: 0.36,
      defaultRoughness: 0.46,
    };
    this.disposables.push(primary, secondary, accent, tireMat, glassMat);

    // Long cylindrical heavy fuselage
    const fuse = this.addMesh(new THREE.BoxGeometry(2.75, 2.35, 19.2), primary, p);
    fuse.position.set(0, 0.25, -0.3);
    const noseGeo = new THREE.SphereGeometry(1.38, 12, 10);
    noseGeo.scale(1.0, 0.85, 1.85);
    const nose = this.addMesh(noseGeo, secondary, p);
    nose.position.set(0, 0.15, -9.8);
    const cockpitGlass = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.72, 2.2), glassMat);
    cockpitGlass.position.set(0, 1.15, -7.8);
    p.add(cockpitGlass);
    this.disposables.push(cockpitGlass.geometry);

    // Massive swept heavy wings (normalized UVs for vivid flags/liveries!)
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, -3.0);
    wingShape.lineTo(12.2, 2.6);
    wingShape.lineTo(12.2, 4.4);
    wingShape.lineTo(0, 2.4);
    wingShape.closePath();

    for (const side of [-1, 1]) {
      const wGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.36, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.08, bevelSegments: 1 });
      wGeo.rotateX(Math.PI / 2);
      if (side === -1) wGeo.scale(-1, 1, 1);
      normalizePlanarUVs(wGeo);
      const wing = this.addMesh(wGeo, primary, p);
      wing.position.set(side * 1.32, 0.78, -0.4);

      // Twin under-wing jet nacelles per side (4 engines total!)
      for (const offset of [4.4, 8.2]) {
        const pylon = this.addMesh(new THREE.BoxGeometry(0.32, 0.85, 2.1), secondary, p);
        pylon.position.set(side * offset, 0.25, -0.4 + offset * 0.26);
        const nacGeo = new THREE.CylinderGeometry(0.58, 0.50, 3.6, 12);
        nacGeo.rotateX(Math.PI / 2);
        const nac = this.addMesh(nacGeo, secondary, p);
        nac.position.set(side * offset, -0.35, -0.6 + offset * 0.26);

        const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.1, 0.25), toneMapped: false });
        const glow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 10), glowMat);
        glow.position.set(side * offset, -0.35, 1.25 + offset * 0.26);
        p.add(glow);
        this.bTurbineGlowMats.push(glowMat);
        this.disposables.push(glowMat, glow.geometry);
      }

      // Twin canted vertical stabilizers
      const tail = this.addMesh(new THREE.BoxGeometry(0.28, 3.9, 3.2), secondary, p);
      tail.position.set(side * 2.1, 2.65, 8.0);
      tail.rotation.z = -side * 0.12;
      tail.rotation.x = -0.25;
      const tip = this.addMesh(new THREE.BoxGeometry(0.30, 0.55, 2.8), accent, p);
      tip.position.set(side * 2.32, 4.4, 8.4);
    }

    const hStab = this.addMesh(new THREE.BoxGeometry(11.4, 0.22, 2.35), primary, p);
    hStab.position.set(0, 1.05, 8.4);

    // Animated ventral bomb-bay doors
    this.bDoorLeft.position.set(-1.15, -0.92, -0.4);
    this.bDoorRight.position.set(1.15, -0.92, -0.4);
    p.add(this.bDoorLeft, this.bDoorRight);
    const lDoor = this.addMesh(new THREE.BoxGeometry(1.12, 0.12, 5.2), secondary, this.bDoorLeft);
    lDoor.position.x = 0.56;
    const rDoor = this.addMesh(new THREE.BoxGeometry(1.12, 0.12, 5.2), secondary, this.bDoorRight);
    rDoor.position.x = -0.56;

    // Retractable heavy bogie landing gear
    p.add(this.bGearGroup);
    const wGeo = new THREE.CylinderGeometry(0.50, 0.50, 0.34, 12);
    wGeo.rotateZ(Math.PI / 2);
    this.disposables.push(wGeo);
    const nStrut = this.addMesh(new THREE.CylinderGeometry(0.11, 0.11, 1.7, 6), secondary, this.bGearGroup);
    nStrut.position.set(0, -1.35, -6.2);
    const nWheel = new THREE.Mesh(wGeo, tireMat);
    nWheel.position.set(0, -1.95, -6.2);
    this.bGearGroup.add(nWheel);
    for (const side of [-1, 1]) {
      const mStrut = this.addMesh(new THREE.CylinderGeometry(0.13, 0.13, 1.85, 6), secondary, this.bGearGroup);
      mStrut.position.set(side * 2.6, -1.25, 1.5);
      const mWheel = new THREE.Mesh(wGeo, tireMat);
      mWheel.position.set(side * 2.6, -1.95, 1.5);
      this.bGearGroup.add(mWheel);
    }
  }

  public sync(dt: number, physics: FlightPhysics, originX: number, originZ: number): void {
    this.root.position.set(
      physics.position.x - originX,
      physics.position.y,
      physics.position.z - originZ
    );
    this.root.quaternion.copy(physics.quaternion);

    // Hide airframe cleanly right after explosive crash flash
    this.root.visible = !physics.crashed || physics.crashTime < 0.09;

    if (this.activeId === 'bush') {
      const ailAngle = physics.surfaceDeflections.aileron * 0.42;
      this.leftAileronPivot.rotation.x = ailAngle;
      this.rightAileronPivot.rotation.x = -ailAngle;
      const flapRad = (physics.flapsAngleDeg * Math.PI) / 180;
      this.leftFlapPivot.rotation.x = flapRad;
      this.rightFlapPivot.rotation.x = flapRad;
      this.elevatorPivot.rotation.x = -physics.surfaceDeflections.elevator * 0.42;
      this.rudderPivot.rotation.y = physics.surfaceDeflections.rudder * 0.45;
      this.yokeColumnPivot.position.z = -0.78 + physics.surfaceDeflections.elevator * 0.085;
      this.yokeWheelPivot.rotation.z = -physics.surfaceDeflections.aileron * 0.95;

      this.propPivot.rotation.z = physics.propAngle;
      const rpmFrac = Math.max(0, Math.min(1, (physics.rpm - 500) / 1950));
      this.propBlurMat.opacity = physics.engineSpool > 0.2 ? rpmFrac * 0.34 : 0;

      this.noseGearPivot.rotation.y = -physics.surfaceDeflections.rudder * 0.42;
      this.noseWheelMesh.position.y = -0.88 + physics.gearCompression[0] * 0.32;
      this.noseStrut.scale.y = 1 - physics.gearCompression[0] * 0.3;
      this.leftWheelMesh.position.y = -1.30 + physics.gearCompression[1] * 0.30;
      this.rightWheelMesh.position.y = -1.30 + physics.gearCompression[2] * 0.30;
      this.leftGearLeg.rotation.z = -0.52 - physics.gearCompression[1] * 0.14;
      this.rightGearLeg.rotation.z = 0.52 + physics.gearCompression[2] * 0.14;
      this.noseWheelMesh.rotation.x = -physics.wheelSpin;
      this.leftWheelMesh.rotation.x = -physics.wheelSpin;
      this.rightWheelMesh.rotation.x = -physics.wheelSpin;

      this.strobeTimer = (this.strobeTimer + dt) % 1.35;
      const strobeOn =
        (this.strobeTimer > 0.0 && this.strobeTimer < 0.06) ||
        (this.strobeTimer > 0.14 && this.strobeTimer < 0.20);
      this.strobeLeftMat.color.setRGB(strobeOn ? 3.5 : 0.08, strobeOn ? 3.6 : 0.08, strobeOn ? 3.8 : 0.08);
      this.strobeRightMat.color.copy(this.strobeLeftMat.color);
      const beaconFlash = Math.sin((this.strobeTimer * Math.PI * 2) / 1.35) > 0.86;
      this.beaconTailMat.color.setRGB(beaconFlash ? 3.3 : 0.35, beaconFlash ? 0.2 : 0.04, beaconFlash ? 0.1 : 0.02);
    } else if (this.activeId === 'fighter') {
      const pitch = physics.surfaceDeflections.elevator * 0.38;
      const roll = physics.surfaceDeflections.aileron * 0.34;
      this.fLeftElevon.rotation.x = -pitch + roll;
      this.fRightElevon.rotation.x = -pitch - roll;
      this.fLeftRudder.rotation.y = physics.surfaceDeflections.rudder * 0.42;
      this.fRightRudder.rotation.y = physics.surfaceDeflections.rudder * 0.42;
      this.fHotasPivot.rotation.x = -physics.surfaceDeflections.elevator * 0.35;
      this.fHotasPivot.rotation.z = -physics.surfaceDeflections.aileron * 0.4;

      // Retractable landing gear & bay doors
      const gd = physics.gearDeploy;
      this.fGearGroup.visible = gd > 0.04;
      this.fGearGroup.scale.y = Math.max(0.05, gd);
      this.fGearGroup.position.y = (1 - gd) * -0.45;
      for (const d of this.fGearDoors) {
        d.pivot.rotation.z = -d.side * gd * 1.48;
      }

      // Dynamic HDR Afterburner plumes + Mach shock diamonds
      const spool = physics.engineSpool;
      const thr = physics.engineState === 'running' ? physics.throttle : 0;
      const flicker = 0.88 + Math.random() * 0.26;
      const ab = physics.afterburnerActive ? 1.0 : 0.0;
      for (let i = 0; i < this.fBurners.length; i++) {
        this.fBurners[i].scale.set(0.75 + thr * 0.35, 0.75 + thr * 0.35, (0.28 + thr * 0.65 + ab * 0.85) * flicker * spool);
        this.fBurnerMats[i].opacity = spool > 0.1 ? (0.18 + thr * 0.32 + ab * 0.45) : 0;
        this.fBurnerMats[i].color.setRGB(ab > 0 ? 3.8 : 0.6, ab > 0 ? 1.45 : 1.3, ab > 0 ? 0.32 : 3.2);
        this.fDiamondMats[i].opacity = ab * 0.82 * spool;
      }
    } else if (this.activeId === 'seaplane') {
      this.spLeftProp.rotation.z = physics.propAngle;
      this.spRightProp.rotation.z = -physics.propAngle;
      const rpmFrac = Math.max(0, Math.min(1, (physics.rpm - 500) / 1950));
      this.spPropBlurMat.opacity = physics.engineSpool > 0.2 ? rpmFrac * 0.34 : 0;
      this.spElevatorPivot.rotation.x = -physics.surfaceDeflections.elevator * 0.42;
      this.spRudderPivot.rotation.y = physics.surfaceDeflections.rudder * 0.45;
      const gd = physics.gearDeploy;
      this.spGearGroup.visible = gd > 0.05;
      this.spGearGroup.scale.y = Math.max(0.05, gd);
    } else if (this.activeId === 'heli') {
      const rotorRate = (6.0 + physics.engineSpool * 24.0 + physics.throttle * 6.0);
      this.heliRotorAngle = (this.heliRotorAngle + dt * rotorRate) % (Math.PI * 2);
      this.hMainRotor.rotation.y = this.heliRotorAngle;
      this.hTailRotor.rotation.x = this.heliRotorAngle * 3.8;
      this.hRotorBlurMat.opacity = physics.engineSpool > 0.15 ? Math.min(0.40, physics.engineSpool * 0.38) : 0;
    } else if (this.activeId === 'bomber') {
      const gd = physics.gearDeploy;
      this.bGearGroup.visible = gd > 0.05;
      this.bGearGroup.scale.y = Math.max(0.05, gd);
      if (this.bombBayTimer > 0) {
        this.bombBayTimer -= dt;
        this.bombBayOpen = Math.min(1, this.bombBayOpen + dt * 3.2);
      } else {
        this.bombBayOpen = Math.max(0, this.bombBayOpen - dt * 2.0);
      }
      this.bDoorLeft.rotation.z = -this.bombBayOpen * 1.45;
      this.bDoorRight.rotation.z = this.bombBayOpen * 1.45;
      const thr = physics.engineState === 'running' ? 0.35 + physics.throttle * 0.65 : 0.05;
      for (const gm of this.bTurbineGlowMats) {
        gm.color.setRGB(2.6 * thr, 1.15 * thr, 0.25 * thr);
      }
    } else {
      // Alien X-09 Aetherion
      this.aOuterRing.rotation.y = physics.plasmaAngle;
      this.aInnerRing.rotation.y = -physics.plasmaAngle * 1.65;
      const pitch = physics.surfaceDeflections.elevator * 0.35;
      const roll = physics.surfaceDeflections.aileron * 0.32;
      this.aLeftFin.rotation.x = -pitch + roll;
      this.aRightFin.rotation.x = -pitch - roll;

      // Floating holographic control orb mirrors pilot stick inputs
      this.aOrbPivot.position.set(
        physics.surfaceDeflections.aileron * 0.12,
        0.38 - physics.surfaceDeflections.elevator * 0.08,
        -2.05
      );
      this.aOrbPivot.rotation.y += dt * 3.0;

      // Retractable repulsor pads
      const gd = physics.gearDeploy;
      this.aGearGroup.visible = gd > 0.05;
      this.aGearGroup.scale.y = Math.max(0.05, gd);
      this.aGearGroup.position.y = (1 - gd) * -0.45;

      // Pulse plasma core with engine spool & overdrive
      const spool = physics.engineSpool;
      const glowScale = 0.45 + spool * (0.55 + physics.throttle * 0.65) + Math.sin(performance.now() * 0.015) * 0.06;
      this.aCoreMat.opacity = spool > 0.05 ? 0.9 : 0.15;
      if (physics.afterburnerActive) {
        this.aCoreMat.color.setRGB(2.6, 0.9, 4.0);
        this.aConduitMat.color.setRGB(2.0, 0.8, 3.8);
      } else {
        this.aCoreMat.color.setRGB(0.25 * (0.2 + spool), 2.5 * (0.2 + spool), 3.6 * (0.2 + spool));
        this.aConduitMat.color.setRGB(0.2 * (0.25 + spool), 2.0 * (0.25 + spool), 3.2 * (0.25 + spool));
      }
      this.aOuterRing.scale.setScalar(0.96 + (physics.afterburnerActive ? 0.08 : 0) * Math.sin(performance.now() * 0.02));
      void glowScale;
    }
  }

  public dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
