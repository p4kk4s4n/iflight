import type { AircraftId, Difficulty, GameMode, SkinId } from '../types/sim';

export const MAX_PARTY_SIZE = 4;

/**
 * Plain-HTTP-safe unique ID generator (never relies on crypto.randomUUID()).
 */
export function uid(prefix = 'p'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
}

/**
 * Auto-clamps AI wingmen so human players + AI wingmen never exceed MAX_PARTY_SIZE (4).
 */
export function clampAiWingmen(desired: number, humanCount: number): number {
  const maxAi = Math.max(0, MAX_PARTY_SIZE - Math.max(1, humanCount));
  return Math.max(0, Math.min(maxAi, Math.floor(desired)));
}

/**
 * Plain-HTTP-safe clipboard copy helper with textarea + execCommand fallback.
 */
export async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export interface PeerStateMsg {
  t: 'state';
  id: string;
  callsign: string;
  aircraftId: AircraftId;
  skinId: SkinId;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  hull: number;
  gear: number;
  ab: boolean;
  ping?: string | null;
}

export interface RoomMetaMsg {
  t: 'meta';
  gameMode: GameMode;
  difficulty: Difficulty;
  aiWingmenCount: number;
}

export interface CombatSyncMsg {
  t: 'combat';
  fromId: string;
  event: 'ping' | 'hit_bldg';
  text?: string;
  targetId?: string;
  dmg?: number;
}

export type CoopWireMsg = PeerStateMsg | RoomMetaMsg | CombatSyncMsg;
