import * as THREE from 'three';
import type { AircraftId, CoopPeerSummary, CoopState, SkinId, SquadCalloutMarker } from '../types/sim';
import { AircraftMesh } from '../aircraft/AircraftMesh';
import type { FlightPhysics } from '../aircraft/FlightPhysics';
import { clampAiWingmen, MAX_PARTY_SIZE, uid, type CoopWireMsg, type PeerStateMsg } from './CoopProtocol';
import { LanClient, probeLanServer, type LanInfo } from './LanClient';
import { OfflineQrRtcGuest, OfflineQrRtcHost } from './OfflineQrRtc';

interface RemotePeerRender {
  id: string;
  callsign: string;
  aircraftId: AircraftId;
  skinId: SkinId;
  mesh: AircraftMesh;
  wx: number;
  wy: number;
  wz: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetQ: THREE.Quaternion;
  hull: number;
  lastSeen: number;
  pingText: string | null;
  pingTimer: number;
}

export class CoopManager {
  public readonly root = new THREE.Group();
  public readonly localId = uid('pilot');

  private state: CoopState;
  private listeners = new Set<(s: CoopState) => void>();
  private lanInfo: LanInfo | null = null;
  private lanClient: LanClient | null = null;
  private qrHost: OfflineQrRtcHost | null = null;
  private qrGuest: OfflineQrRtcGuest | null = null;
  private remotePeers = new Map<string, RemotePeerRender>();
  private sendTimer = 0;

  private readonly onRemoteCombat: (msg: Extract<CoopWireMsg, { t: 'combat' }>) => void;
  private readonly onWingmenClamped: (count: number) => void;

  constructor(
    initialCallsign: string,
    initialAiWingmen: number,
    onRemoteCombat: (msg: Extract<CoopWireMsg, { t: 'combat' }>) => void,
    onWingmenClamped: (count: number) => void
  ) {
    this.onRemoteCombat = onRemoteCombat;
    this.onWingmenClamped = onWingmenClamped;
    this.state = {
      mode: 'solo',
      role: 'none',
      lanAvailable: false,
      roomCode: null,
      lanUrl: null,
      connectedCount: 1,
      maxPartySize: MAX_PARTY_SIZE,
      aiWingmenCount: initialAiWingmen,
      callsign: initialCallsign,
      peers: [],
      statusText: 'Solo flight',
      error: null,
    };

    void probeLanServer().then((info) => {
      if (info) {
        this.lanInfo = info;
        this.state.lanAvailable = true;
        this.state.lanUrl = info.url;
        this.emit();

        // Check ?room=XXXX 1-scan auto-join query param
        if (typeof window !== 'undefined') {
          const room = new URLSearchParams(window.location.search).get('room');
          if (room && room.length === 4) {
            void this.joinLanRoom(room);
          }
        }
      }
    });
  }

  public getState(): CoopState {
    return { ...this.state, peers: [...this.state.peers] };
  }

  public subscribe(listener: (s: CoopState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getState();
    for (const l of this.listeners) l(snap);
  }

  public setCallsign(callsign: string): void {
    const clean = callsign.trim().toUpperCase().slice(0, 14) || 'PILOT-1';
    this.state.callsign = clean;
    this.emit();
  }

  public setDesiredAiWingmen(desired: number): number {
    const clamped = clampAiWingmen(desired, this.state.connectedCount);
    this.state.aiWingmenCount = clamped;
    this.emit();
    return clamped;
  }

  // ---- Mode B: Local LAN Server (1-Scan QR / 4-Letter Code) ----
  public async hostLanRoom(): Promise<string> {
    this.leaveRoom();
    if (!this.lanInfo) throw new Error('No local LAN server detected');
    const client = new LanClient(
      (msg) => this.handleWireMsg(msg),
      (members, code) => this.handleLanRoster(members, code),
      (err) => { this.state.error = err; this.emit(); }
    );
    this.lanClient = client;
    const code = await client.hostRoom(this.state.callsign, this.lanInfo.url);
    this.state.mode = 'lan';
    this.state.role = 'host';
    this.state.roomCode = code;
    this.state.lanUrl = `${this.lanInfo.url}/?room=${code}`;
    this.state.statusText = `LAN Room ${code} hosting`;
    this.state.error = null;
    this.emit();
    return code;
  }

  public async joinLanRoom(code: string): Promise<void> {
    this.leaveRoom();
    if (!this.lanInfo) throw new Error('No local LAN server detected');
    const client = new LanClient(
      (msg) => this.handleWireMsg(msg),
      (members, rc) => this.handleLanRoster(members, rc),
      (err) => { this.state.error = err; this.emit(); }
    );
    this.lanClient = client;
    await client.joinRoom(code, this.state.callsign);
    this.state.mode = 'lan';
    this.state.role = 'guest';
    this.state.roomCode = code.toUpperCase();
    this.state.statusText = `Joined LAN Room ${code.toUpperCase()}`;
    this.state.error = null;
    this.emit();
  }

  private handleLanRoster(members: { id: string; callsign: string }[], roomCode: string): void {
    this.state.roomCode = roomCode;
    this.state.connectedCount = Math.max(1, members.length);
    const clamped = clampAiWingmen(this.state.aiWingmenCount, this.state.connectedCount);
    if (clamped !== this.state.aiWingmenCount) {
      this.state.aiWingmenCount = clamped;
      this.onWingmenClamped(clamped);
    }
    this.emit();
  }

  // ---- Mode A: PC-Less Serverless Offline QR WebRTC (iceServers: []) ----
  public async hostQrCreateInvite(): Promise<{ slotIndex: number; token: string }> {
    if (this.state.mode !== 'qr' || this.state.role !== 'host' || !this.qrHost) {
      this.leaveRoom();
      this.qrHost = new OfflineQrRtcHost(
        (_slot, raw) => this.handleRawJson(raw, true),
        (iceState) => {
          const count = 1 + (this.qrHost?.getConnectedCount() ?? 0);
          this.state.connectedCount = count;
          if (count > 1) {
            this.state.statusText = `Connected (${count}/4 pilots)!`;
            this.state.error = null;
          } else if (iceState === 'checking') {
            this.state.statusText = 'ICE checking direct Wi-Fi…';
            this.state.error = null;
          } else if (iceState === 'failed') {
            this.state.statusText = 'P2P connection failed';
            this.state.error = 'Wi-Fi router blocked direct P2P — try a Phone Hotspot or PC LAN Host.';
          } else {
            this.state.statusText = 'Waiting for wingman Reply Key…';
          }
          const clamped = clampAiWingmen(this.state.aiWingmenCount, count);
          if (clamped !== this.state.aiWingmenCount) {
            this.state.aiWingmenCount = clamped;
            this.onWingmenClamped(clamped);
          }
          this.emit();
        }
      );
      this.state.mode = 'qr';
      this.state.role = 'host';
    }
    const slot = await this.qrHost.createNextInvite();
    this.state.statusText = `Share Slot ${slot.slotIndex} QR with guest`;
    this.state.error = null;
    this.emit();
    return { slotIndex: slot.slotIndex, token: slot.inviteToken };
  }

  public async hostQrAcceptReply(slotIndex: number, replyToken: string): Promise<void> {
    if (!this.qrHost) throw new Error('Not hosting a QR room');
    await this.qrHost.acceptReplyToken(slotIndex, replyToken);
    this.state.statusText = `Slot ${slotIndex} pairing…`;
    this.state.error = null;
    this.emit();
  }

  public async guestQrCreateReply(inviteToken: string): Promise<string> {
    this.leaveRoom();
    this.qrGuest = new OfflineQrRtcGuest(
      (raw) => this.handleRawJson(raw, false),
      (connected, iceState) => {
        this.state.connectedCount = connected ? 2 : 1;
        if (connected) {
          this.state.statusText = 'Connected (2/4 pilots)!';
          this.state.error = null;
        } else if (iceState === 'checking') {
          this.state.statusText = 'ICE checking direct Wi-Fi…';
          this.state.error = null;
        } else if (iceState === 'failed') {
          this.state.statusText = 'P2P connection failed';
          this.state.error = 'Wi-Fi router blocked direct P2P — try a Phone Hotspot or PC LAN Host.';
        } else {
          this.state.statusText = 'Waiting for Host to accept Reply Key…';
        }
        if (connected) {
          const clamped = clampAiWingmen(this.state.aiWingmenCount, 2);
          if (clamped !== this.state.aiWingmenCount) {
            this.state.aiWingmenCount = clamped;
            this.onWingmenClamped(clamped);
          }
        }
        this.emit();
      }
    );
    this.state.mode = 'qr';
    this.state.role = 'guest';
    const reply = await this.qrGuest.acceptInviteAndCreateReply(inviteToken);
    this.state.statusText = 'Show Reply QR to Host';
    this.state.error = null;
    this.emit();
    return reply;
  }

  public leaveRoom(): void {
    this.lanClient?.disconnect();
    this.lanClient = null;
    this.qrHost?.closeAll();
    this.qrHost = null;
    this.qrGuest?.close();
    this.qrGuest = null;

    for (const rp of this.remotePeers.values()) {
      this.root.remove(rp.mesh.root);
      rp.mesh.dispose();
    }
    this.remotePeers.clear();

    this.state.mode = 'solo';
    this.state.role = 'none';
    this.state.roomCode = null;
    this.state.connectedCount = 1;
    this.state.peers = [];
    this.state.statusText = 'Solo flight';
    this.state.error = null;
    this.emit();
  }

  private handleRawJson(raw: string, relayFromHost: boolean): void {
    try {
      const msg = JSON.parse(raw) as CoopWireMsg;
      this.handleWireMsg(msg);
      if (relayFromHost && this.qrHost) {
        this.qrHost.broadcast(raw);
      }
    } catch {
      // ignore malformed packet
    }
  }

  private handleWireMsg(msg: CoopWireMsg): void {
    if (msg.t === 'combat') {
      if (msg.fromId !== this.localId) {
        if (msg.event === 'ping' && msg.text) {
          const p = this.remotePeers.get(msg.fromId);
          if (p) {
            p.pingText = msg.text;
            p.pingTimer = 4.5;
          }
        }
        this.onRemoteCombat(msg);
      }
      return;
    }

    if (msg.t === 'state' && msg.id !== this.localId) {
      let rp = this.remotePeers.get(msg.id);
      if (!rp) {
        const mesh = new AircraftMesh();
        mesh.setAircraft(msg.aircraftId);
        mesh.applySkin(msg.skinId);
        this.root.add(mesh.root);
        rp = {
          id: msg.id,
          callsign: msg.callsign,
          aircraftId: msg.aircraftId,
          skinId: msg.skinId,
          mesh,
          wx: msg.x, wy: msg.y, wz: msg.z,
          targetX: msg.x, targetY: msg.y, targetZ: msg.z,
          targetQ: new THREE.Quaternion(msg.qx, msg.qy, msg.qz, msg.qw),
          hull: msg.hull,
          lastSeen: performance.now(),
          pingText: msg.ping ?? null,
          pingTimer: msg.ping ? 4.0 : 0,
        };
        this.remotePeers.set(msg.id, rp);
      } else {
        if (rp.aircraftId !== msg.aircraftId) {
          rp.aircraftId = msg.aircraftId;
          rp.mesh.setAircraft(msg.aircraftId);
        }
        if (rp.skinId !== msg.skinId) {
          rp.skinId = msg.skinId;
          rp.mesh.applySkin(msg.skinId);
        }
        rp.callsign = msg.callsign;
        rp.targetX = msg.x;
        rp.targetY = msg.y;
        rp.targetZ = msg.z;
        rp.targetQ.set(msg.qx, msg.qy, msg.qz, msg.qw);
        rp.hull = msg.hull;
        rp.lastSeen = performance.now();
      }
    }
  }

  public broadcastCombat(event: 'ping' | 'hit_bldg', text?: string, targetId?: string, dmg?: number): void {
    const msg: CoopWireMsg = { t: 'combat', fromId: this.localId, event, text, targetId, dmg };
    const raw = JSON.stringify(msg);
    if (this.state.mode === 'lan') this.lanClient?.send(msg);
    else if (this.state.mode === 'qr') {
      this.qrHost?.broadcast(raw);
      this.qrGuest?.send(raw);
    }
  }

  public update(
    dt: number,
    physics: FlightPhysics,
    skinId: SkinId,
    originX: number,
    originZ: number
  ): void {
    // 20 Hz outbound position broadcast when in any co-op room
    if (this.state.mode !== 'solo') {
      this.sendTimer += dt;
      if (this.sendTimer >= 0.05) {
        this.sendTimer = 0;
        const msg: PeerStateMsg = {
          t: 'state',
          id: this.localId,
          callsign: this.state.callsign,
          aircraftId: physics.aircraftId,
          skinId,
          x: physics.position.x,
          y: physics.position.y,
          z: physics.position.z,
          qx: physics.quaternion.x,
          qy: physics.quaternion.y,
          qz: physics.quaternion.z,
          qw: physics.quaternion.w,
          hull: Math.round(physics.hullIntegrity),
          gear: physics.gearDeploy,
          ab: physics.afterburnerActive,
        };
        const raw = JSON.stringify(msg);
        if (this.state.mode === 'lan') this.lanClient?.send(msg);
        else {
          this.qrHost?.broadcast(raw);
          this.qrGuest?.send(raw);
        }
      }
    }

    // Smoothly interpolate & prune stale remote peers
    const now = performance.now();
    const summaries: CoopPeerSummary[] = [];
    for (const [id, rp] of this.remotePeers.entries()) {
      if (now - rp.lastSeen > 8000) {
        this.root.remove(rp.mesh.root);
        rp.mesh.dispose();
        this.remotePeers.delete(id);
        continue;
      }
      if (rp.pingTimer > 0) {
        rp.pingTimer -= dt;
        if (rp.pingTimer <= 0) rp.pingText = null;
      }
      const alpha = 1 - Math.exp(-10 * dt);
      rp.wx += (rp.targetX - rp.wx) * alpha;
      rp.wy += (rp.targetY - rp.wy) * alpha;
      rp.wz += (rp.targetZ - rp.wz) * alpha;
      rp.mesh.root.position.set(rp.wx - originX, rp.wy, rp.wz - originZ);
      rp.mesh.root.quaternion.slerp(rp.targetQ, alpha);

      summaries.push({
        id: rp.id,
        callsign: rp.callsign,
        aircraftId: rp.aircraftId,
        skinId: rp.skinId,
        isAi: false,
        hull: rp.hull,
      });
    }
    this.state.peers = summaries;
  }

  public getSquadMarkers(
    camera: THREE.PerspectiveCamera,
    px: number,
    pz: number,
    originX: number,
    originZ: number
  ): SquadCalloutMarker[] {
    const out: SquadCalloutMarker[] = [];
    const proj = new THREE.Vector3();
    for (const rp of this.remotePeers.values()) {
      const distKm = Math.hypot(rp.wx - px, rp.wz - pz) / 1000;
      proj.set(rp.wx - originX, rp.wy + 6, rp.wz - originZ).project(camera);
      const behind = proj.z > 1;
      let nx = behind ? -proj.x : proj.x;
      let ny = behind ? -proj.y : proj.y;
      const onScreen = !behind && Math.abs(nx) <= 0.92 && Math.abs(ny) <= 0.88;
      let edgeAngleDeg = 0;
      if (!onScreen) {
        const len = Math.max(0.001, Math.hypot(nx, ny));
        nx = (nx / len) * 0.86;
        ny = (ny / len) * 0.78;
        edgeAngleDeg = (Math.atan2(-ny, nx) * 180) / Math.PI;
      }
      out.push({
        id: rp.id,
        callsign: rp.callsign,
        isAi: false,
        aircraftId: rp.aircraftId,
        hpPct: rp.hull,
        xPct: (nx * 0.5 + 0.5) * 100,
        yPct: (-ny * 0.5 + 0.5) * 100,
        onScreen,
        distanceKm: distKm,
        edgeAngleDeg,
        pingText: rp.pingText,
      });
    }
    return out;
  }

  public dispose(): void {
    this.leaveRoom();
  }
}
