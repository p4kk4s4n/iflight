import * as THREE from 'three';
import type { SkinId } from '../types/sim';

export interface SkinMeta {
  id: SkinId;
  label: string;
  tag: string;
  primaryHex: number;
  secondaryHex: number;
  accentHex: number;
  swatchCss: string;
}

export const SKIN_LIST: readonly SkinMeta[] = [
  {
    id: 'standard',
    label: 'Standard',
    tag: 'Classic',
    primaryHex: 0xf1f5f9,
    secondaryHex: 0x0f2744,
    accentHex: 0xf59e0b,
    swatchCss: 'linear-gradient(135deg,#f1f5f9 0%,#0f2744 65%,#f59e0b 100%)',
  },
  {
    id: 'stealth',
    label: 'Midnight',
    tag: 'Stealth',
    primaryHex: 0x1e293b,
    secondaryHex: 0x090d16,
    accentHex: 0x38bdf8,
    swatchCss: 'linear-gradient(135deg,#334155 0%,#090d16 70%,#38bdf8 100%)',
  },
  {
    id: 'crimson',
    label: 'Crimson Ace',
    tag: 'Racing',
    primaryHex: 0xb91c1c,
    secondaryHex: 0x1c1917,
    accentHex: 0xfbbf24,
    swatchCss: 'linear-gradient(135deg,#dc2626 0%,#7f1d1d 65%,#fbbf24 100%)',
  },
  {
    id: 'arctic',
    label: 'Arctic Camo',
    tag: 'Splinter',
    primaryHex: 0xe2e8f0,
    secondaryHex: 0x475569,
    accentHex: 0x38bdf8,
    swatchCss: 'linear-gradient(135deg,#f8fafc 0%,#94a3b8 50%,#38bdf8 100%)',
  },
  {
    id: 'usa',
    label: 'USA Flag',
    tag: 'Stars & Stripes',
    primaryHex: 0xf8fafc,
    secondaryHex: 0x1d4ed8,
    accentHex: 0xdc2626,
    swatchCss: 'linear-gradient(135deg,#1d4ed8 0%,#1d4ed8 38%,#dc2626 38%,#f8fafc 60%,#dc2626 80%)',
  },
  {
    id: 'uk',
    label: 'UK Flag',
    tag: 'Union Jack',
    primaryHex: 0x1e3a8a,
    secondaryHex: 0xf8fafc,
    accentHex: 0xdc2626,
    swatchCss: 'linear-gradient(135deg,#1e3a8a 0%,#ffffff 44%,#dc2626 50%,#ffffff 56%,#1e3a8a 100%)',
  },
  {
    id: 'japan',
    label: 'Japan Flag',
    tag: 'Hinomaru',
    primaryHex: 0xf8fafc,
    secondaryHex: 0xdc2626,
    accentHex: 0xef4444,
    swatchCss: 'radial-gradient(circle,#dc2626 0%,#dc2626 36%,#f8fafc 38%,#f8fafc 100%)',
  },
  {
    id: 'nordic',
    label: 'Nordic Cross',
    tag: 'Nordic',
    primaryHex: 0x1d4ed8,
    secondaryHex: 0xfacc15,
    accentHex: 0xf8fafc,
    swatchCss: 'linear-gradient(90deg,#1d4ed8 0%,#1d4ed8 34%,#facc15 34%,#facc15 48%,#1d4ed8 48%)',
  },
];

export function getSkinMeta(id: SkinId): SkinMeta {
  return SKIN_LIST.find((s) => s.id === id) ?? SKIN_LIST[0];
}

const textureCache = new Map<SkinId, THREE.CanvasTexture>();

export function getSkinTexture(id: SkinId): THREE.CanvasTexture | null {
  if (id === 'standard') return null;
  const cached = textureCache.get(id);
  if (cached) return cached;
  if (typeof document === 'undefined') return null;

  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;

  if (id === 'stealth') {
    ctx.fillStyle = '#18212f';
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#0f172a';
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 46, 0);
      ctx.lineTo(i * 46 + 26, 0);
      ctx.lineTo(i * 46 - 10, S);
      ctx.lineTo(i * 46 - 36, S);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(56,189,248,0.42)';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, S - 20, S - 20);
  } else if (id === 'crimson') {
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(0, S * 0.42, S, S * 0.16);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(0, S * 0.37, S, 10);
    ctx.fillRect(0, S * 0.59, S, 10);
  } else if (id === 'arctic') {
    ctx.fillStyle = '#e5edf5';
    ctx.fillRect(0, 0, S, S);
    const poly = (pts: [number, number][], col: string) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fill();
    };
    poly([[0, 0], [110, 0], [72, 96], [0, 74]], '#64748b');
    poly([[140, 0], [256, 0], [256, 84], [176, 128]], '#94a3b8');
    poly([[40, 140], [180, 120], [140, 256], [0, 256]], '#475569');
    poly([[195, 170], [256, 150], [256, 256], [160, 256]], '#38bdf8');
  } else if (id === 'usa') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, S, S);
    const stripeH = S / 13;
    ctx.fillStyle = '#dc2626';
    for (let i = 0; i < 13; i += 2) {
      ctx.fillRect(0, i * stripeH, S, stripeH);
    }
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 0, S * 0.44, stripeH * 7);
    ctx.fillStyle = '#ffffff';
    for (let r = 0; r < 5; r++) {
      for (let col = 0; col < 6; col++) {
        ctx.beginPath();
        ctx.arc(10 + col * 18, 12 + r * 24, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (id === 'uk') {
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 34;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(S, S);
    ctx.moveTo(S, 0); ctx.lineTo(0, S);
    ctx.stroke();
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(S, S);
    ctx.moveTo(S, 0); ctx.lineTo(0, S);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, S * 0.37, S, S * 0.26);
    ctx.fillRect(S * 0.37, 0, S * 0.26, S);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, S * 0.42, S, S * 0.16);
    ctx.fillRect(S * 0.42, 0, S * 0.16, S);
  } else if (id === 'japan') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, S, S);
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.fillStyle = 'rgba(220,38,38,0.88)';
    for (let i = 0; i < 12; i++) {
      ctx.rotate(Math.PI / 6);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-14, -S);
      ctx.lineTo(14, -S);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, 54, 0, Math.PI * 2);
    ctx.fill();
  } else if (id === 'nordic') {
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, S * 0.35, S, S * 0.30);
    ctx.fillRect(S * 0.28, 0, S * 0.24, S);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, S * 0.41, S, S * 0.18);
    ctx.fillRect(S * 0.33, 0, S * 0.14, S);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  textureCache.set(id, tex);
  return tex;
}
