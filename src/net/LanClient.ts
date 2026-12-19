import { io, type Socket } from 'socket.io-client';
import type { CoopWireMsg } from './CoopProtocol';

export interface LanInfo {
  ip: string;
  port: number;
  url: string;
  candidates: string[];
}

export async function probeLanServer(): Promise<LanInfo | null> {
  if (typeof fetch === 'undefined') return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1400);
  try {
    const res = await fetch('./api/lan-info', { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<LanInfo>;
    if (typeof data.url === 'string' && typeof data.ip === 'string') {
      return {
        ip: data.ip,
        port: Number(data.port) || 3000,
        url: data.url,
        candidates: Array.isArray(data.candidates) ? data.candidates : [data.url],
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export class LanClient {
  private socket: Socket | null = null;
  public roomCode: string | null = null;
  public lanUrl: string | null = null;

  private readonly onMessage: (msg: CoopWireMsg) => void;
  private readonly onRoomRoster: (members: { id: string; callsign: string }[], roomCode: string) => void;
  private readonly onError: (msg: string) => void;

  constructor(
    onMessage: (msg: CoopWireMsg) => void,
    onRoomRoster: (members: { id: string; callsign: string }[], roomCode: string) => void,
    onError: (msg: string) => void
  ) {
    this.onMessage = onMessage;
    this.onRoomRoster = onRoomRoster;
    this.onError = onError;
  }

  private ensureSocket(): Socket {
    if (this.socket) return this.socket;
    const s = io({ transports: ['websocket', 'polling'] });
    s.on('peer:state', (msg: CoopWireMsg) => this.onMessage(msg));
    s.on('combat:event', (msg: CoopWireMsg) => this.onMessage(msg));
    s.on('room:meta', (msg: CoopWireMsg) => this.onMessage(msg));
    s.on('room:roster', (data: { roomCode: string; members: { id: string; callsign: string }[] }) => {
      this.roomCode = data.roomCode;
      this.onRoomRoster(data.members, data.roomCode);
    });
    s.on('room:error', (err: { message?: string }) => {
      this.onError(err.message ?? 'Room error');
    });
    this.socket = s;
    return s;
  }

  public hostRoom(callsign: string, baseUrl: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const s = this.ensureSocket();
      s.emit('room:host', { callsign }, (res: { ok?: boolean; roomCode?: string; error?: string }) => {
        if (res?.ok && res.roomCode) {
          this.roomCode = res.roomCode;
          this.lanUrl = `${baseUrl}/?room=${res.roomCode}`;
          resolve(res.roomCode);
        } else {
          reject(new Error(res?.error ?? 'Failed to host LAN room'));
        }
      });
    });
  }

  public joinRoom(roomCode: string, callsign: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const s = this.ensureSocket();
      const code = roomCode.trim().toUpperCase();
      s.emit('room:join', { roomCode: code, callsign }, (res: { ok?: boolean; error?: string }) => {
        if (res?.ok) {
          this.roomCode = code;
          resolve();
        } else {
          const msg = res?.error ?? 'Could not join room';
          this.onError(msg);
          reject(new Error(msg));
        }
      });
    });
  }

  public send(msg: CoopWireMsg): void {
    if (!this.socket || !this.roomCode) return;
    if (msg.t === 'state') this.socket.emit('peer:state', msg);
    else if (msg.t === 'combat') this.socket.emit('combat:event', msg);
    else if (msg.t === 'meta') this.socket.emit('room:meta', msg);
  }

  public disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.roomCode = null;
    this.lanUrl = null;
  }
}
