/**
 * Serverless Offline Wi-Fi WebRTC (iceServers: []) QR Handshake Codec & Multi-Slot Host/Guest.
 * Implements non-deadlocking Blob.stream().pipeThrough(CompressionStream('deflate-raw'))
 * with WW1: (deflated) / WW0: (uncompressed base64url) fallback and compact host-only SDP.
 */

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const bin = typeof atob === 'function' ? atob(b64 + pad) : Buffer.from(b64 + pad, 'base64').toString('binary');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function timeoutReject(ms: number): Promise<never> {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('codec-timeout')), ms));
}

/**
 * Strips noisy non-essential SDP lines and keeps top 3 LAN `typ host` candidates
 * (preferring UDP + IPv4 / .local mDNS over fe80: link-local IPv6).
 */
export function compactLanSdp(rawSdp: string): string {
  const lines = rawSdp.replace(/\r\n/g, '\n').split('\n').filter(Boolean);
  const kept: string[] = [];
  const candidates: { line: string; score: number }[] = [];

  for (const line of lines) {
    if (
      line.startsWith('a=msid-semantic:') ||
      line.startsWith('a=extmap-allow-mixed') ||
      line.startsWith('a=ice-options:trickle')
    ) {
      continue;
    }
    if (line.startsWith('a=candidate:')) {
      if (!line.includes(' typ host')) continue;
      // Strip noisy tail attributes
      const cleaned = line
        .replace(/\s+(generation|ufrag|network-id|network-cost)\s+\S+/g, '')
        .trim();
      let score = 0;
      if (cleaned.toLowerCase().includes(' udp ')) score += 100;
      if (cleaned.includes('.local')) score += 40;
      if (/\b\d{1,3}(\.\d{1,3}){3}\b/.test(cleaned)) score += 60;
      if (cleaned.includes('fe80:')) score -= 50;
      candidates.push({ line: cleaned, score });
      continue;
    }
    kept.push(line);
  }

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates.slice(0, 3).map((c) => c.line);
  return [...kept, ...top].join('\n');
}

export function restoreSdpEndings(compact: string): string {
  return compact.replace(/\r\n/g, '\n').split('\n').filter(Boolean).join('\r\n') + '\r\n';
}

export async function encodeSignalToken(payload: { t: 'o' | 'a'; s: string; k: string }): Promise<string> {
  const json = JSON.stringify({ t: payload.t, k: payload.k, s: compactLanSdp(payload.s) });
  const rawBytes = new TextEncoder().encode(json);

  if (typeof CompressionStream !== 'undefined' && typeof Blob !== 'undefined' && typeof Response !== 'undefined') {
    try {
      const copy = new Uint8Array(rawBytes.length);
      copy.set(rawBytes);
      const stream = new Blob([copy]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      const buf = await Promise.race([new Response(stream).arrayBuffer(), timeoutReject(1500)]);
      const compressed = new Uint8Array(buf);
      if (compressed.length < rawBytes.length) {
        return `WW1:${toBase64Url(compressed)}`;
      }
    } catch {
      // Fall back to WW0: uncompressed token
    }
  }
  return `WW0:${toBase64Url(rawBytes)}`;
}

export async function decodeSignalToken(token: string): Promise<{ t: 'o' | 'a'; s: string; k: string }> {
  const trimmed = token.trim();
  let jsonBytes: Uint8Array;

  if (trimmed.startsWith('WW1:')) {
    const comp = fromBase64Url(trimmed.slice(4));
    const copy = new Uint8Array(comp.length);
    copy.set(comp);
    const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const buf = await Promise.race([new Response(stream).arrayBuffer(), timeoutReject(1500)]);
    jsonBytes = new Uint8Array(buf);
  } else if (trimmed.startsWith('WW0:')) {
    jsonBytes = fromBase64Url(trimmed.slice(4));
  } else {
    throw new Error('Invalid offline co-op token (expected WW1: or WW0:)');
  }

  const parsed = JSON.parse(new TextDecoder().decode(jsonBytes)) as { t?: string; s?: string; k?: string };
  if ((parsed.t !== 'o' && parsed.t !== 'a') || typeof parsed.s !== 'string' || typeof parsed.k !== 'string') {
    throw new Error('Malformed offline co-op token');
  }
  return { t: parsed.t, k: parsed.k, s: restoreSdpEndings(parsed.s) };
}

/**
 * Fast LAN ICE gathering: never hangs forever on virtual adapters.
 * Resolves on 'complete', OR 450ms after first 'typ host' candidate, OR 1800ms hard ceiling.
 */
export function waitForLanIceGathering(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    let hostTimer: number | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      pc.removeEventListener('icegatheringstatechange', onState);
      pc.removeEventListener('icecandidate', onCand);
      if (hostTimer !== null) clearTimeout(hostTimer);
      clearTimeout(ceilTimer);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const onCand = (ev: RTCPeerConnectionIceEvent) => {
      if (!ev.candidate) {
        finish();
      } else if (ev.candidate.candidate.includes('typ host') && hostTimer === null) {
        hostTimer = window.setTimeout(finish, 450);
      }
    };
    const ceilTimer = window.setTimeout(finish, 1800);
    pc.addEventListener('icegatheringstatechange', onState);
    pc.addEventListener('icecandidate', onCand);
  });
}

export interface HostSlot {
  slotIndex: number; // 2..4
  pc: RTCPeerConnection;
  dc: RTCDataChannel;
  inviteToken: string;
  status: 'waiting' | 'connected' | 'closed';
  peerId: string | null;
}

export class OfflineQrRtcHost {
  public readonly slots: HostSlot[] = [];
  private readonly onMessage: (slotIndex: number, raw: string) => void;
  private readonly onStatusChange: () => void;

  constructor(onMessage: (slotIndex: number, raw: string) => void, onStatusChange: () => void) {
    this.onMessage = onMessage;
    this.onStatusChange = onStatusChange;
  }

  public async createNextInvite(): Promise<HostSlot> {
    const usedSlots = new Set(this.slots.filter((s) => s.status !== 'closed').map((s) => s.slotIndex));
    let slotIndex = 2;
    while (usedSlots.has(slotIndex) && slotIndex <= 4) slotIndex++;
    if (slotIndex > 4) throw new Error('All 4 co-op slots are occupied');

    const pc = new RTCPeerConnection({ iceServers: [] });
    const dc = pc.createDataChannel('aetherwing', { ordered: false, maxRetransmits: 0 });
    const slot: HostSlot = {
      slotIndex,
      pc,
      dc,
      inviteToken: '',
      status: 'waiting',
      peerId: null,
    };

    dc.onopen = () => {
      slot.status = 'connected';
      this.onStatusChange();
    };
    dc.onclose = () => {
      slot.status = 'closed';
      this.onStatusChange();
    };
    dc.onmessage = (ev) => {
      if (typeof ev.data === 'string') this.onMessage(slot.slotIndex, ev.data);
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForLanIceGathering(pc);

    slot.inviteToken = await encodeSignalToken({
      t: 'o',
      k: `S${slotIndex}`,
      s: pc.localDescription?.sdp ?? offer.sdp ?? '',
    });
    this.slots.push(slot);
    this.onStatusChange();
    return slot;
  }

  public async acceptReplyToken(slotIndex: number, replyToken: string): Promise<void> {
    const slot = this.slots.find((s) => s.slotIndex === slotIndex && s.status === 'waiting');
    if (!slot) throw new Error(`Slot ${slotIndex} is not waiting for a reply`);
    const decoded = await decodeSignalToken(replyToken);
    if (decoded.t !== 'a') throw new Error('Expected Guest Reply token (answer)');
    await slot.pc.setRemoteDescription({ type: 'answer', sdp: decoded.s });
  }

  public broadcast(data: string): void {
    for (const s of this.slots) {
      if (s.status === 'connected' && s.dc.readyState === 'open') {
        try {
          s.dc.send(data);
        } catch {
          // Ignore transient send drop
        }
      }
    }
  }

  public getConnectedCount(): number {
    return this.slots.filter((s) => s.status === 'connected').length;
  }

  public closeAll(): void {
    for (const s of this.slots) {
      try { s.dc.close(); } catch { /* ignore */ }
      try { s.pc.close(); } catch { /* ignore */ }
    }
    this.slots.length = 0;
  }
}

export class OfflineQrRtcGuest {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private connected = false;
  private readonly onMessage: (raw: string) => void;
  private readonly onStatusChange: (connected: boolean) => void;

  constructor(onMessage: (raw: string) => void, onStatusChange: (connected: boolean) => void) {
    this.onMessage = onMessage;
    this.onStatusChange = onStatusChange;
  }

  public async acceptInviteAndCreateReply(inviteToken: string): Promise<string> {
    this.close();
    const decoded = await decodeSignalToken(inviteToken);
    if (decoded.t !== 'o') throw new Error('Expected Host Invite token (offer)');

    const pc = new RTCPeerConnection({ iceServers: [] });
    this.pc = pc;

    pc.ondatachannel = (ev) => {
      const dc = ev.channel;
      this.dc = dc;
      dc.onopen = () => {
        this.connected = true;
        this.onStatusChange(true);
      };
      dc.onclose = () => {
        this.connected = false;
        this.onStatusChange(false);
      };
      dc.onmessage = (m) => {
        if (typeof m.data === 'string') this.onMessage(m.data);
      };
    };

    await pc.setRemoteDescription({ type: 'offer', sdp: decoded.s });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForLanIceGathering(pc);

    return encodeSignalToken({
      t: 'a',
      k: decoded.k,
      s: pc.localDescription?.sdp ?? answer.sdp ?? '',
    });
  }

  public send(data: string): void {
    if (this.connected && this.dc && this.dc.readyState === 'open') {
      try {
        this.dc.send(data);
      } catch {
        // Ignore transient send drop
      }
    }
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public close(): void {
    this.connected = false;
    try { this.dc?.close(); } catch { /* ignore */ }
    try { this.pc?.close(); } catch { /* ignore */ }
    this.dc = null;
    this.pc = null;
  }
}
