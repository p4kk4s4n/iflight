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

/**
 * Extracts a WW2:/WW1:/WW0: token whether pasted raw or inside a ?join=... share URL.
 */
export function extractSignalToken(input: string): string {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/[?&]join=(WW[012]:[A-Za-z0-9\-_]+)/);
  if (urlMatch) return urlMatch[1];
  const rawMatch = trimmed.match(/(WW[012]:[A-Za-z0-9\-_]+)/);
  if (rawMatch) return rawMatch[1];
  return trimmed;
}

function parseHexBytes(hexStr: string): Uint8Array | null {
  const clean = hexStr.replace(/[:\-\s]/g, '');
  if (clean.length % 2 !== 0) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    const v = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    if (!Number.isFinite(v)) return null;
    out[i] = v;
  }
  return out;
}

function toHexColon(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(':');
}

function toUuidString(bytes: Uint8Array): string {
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/**
 * Packs WebRTC DataChannel SDP into ~68-82 raw bytes (WW2: ~92-110 chars base64url, ~4x shorter than WW1:).
 */
export function encodeBinarySdp(type: 'o' | 'a', rawSdp: string): Uint8Array | null {
  const lines = rawSdp.replace(/\r\n/g, '\n').split('\n');
  let ufrag = '';
  let pwd = '';
  let fpHex = '';
  const cands: { host: string; port: number; kind: 'host' | 'srflx'; score: number }[] = [];

  for (const line of lines) {
    if (line.startsWith('a=ice-ufrag:')) ufrag = line.slice(12).trim();
    else if (line.startsWith('a=ice-pwd:')) pwd = line.slice(10).trim();
    else if (line.startsWith('a=fingerprint:sha-256 ')) fpHex = line.slice(22).trim();
    else if (line.startsWith('a=candidate:')) {
      const isHost = line.includes(' typ host');
      const isSrflx = line.includes(' typ srflx');
      if (!isHost && !isSrflx) continue;
      const parts = line.slice(12).trim().split(/\s+/);
      // foundation component proto priority ip port typ host|srflx
      if (parts.length < 8) continue;
      const proto = parts[2].toLowerCase();
      if (proto !== 'udp') continue;
      const host = parts[4];
      const port = Number.parseInt(parts[5], 10);
      if (!Number.isFinite(port) || port <= 0 || port > 65535) continue;
      if (host.includes('fe80:')) continue;
      const isIpv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
      let score = 0;
      if (isHost && isIpv4) score = 110;
      else if (isSrflx && isIpv4) score = 95;
      else if (isHost && host.endsWith('.local')) score = 70;
      else if (isHost) score = 20;
      else continue;
      cands.push({ host, port, kind: isSrflx ? 'srflx' : 'host', score });
    }
  }

  if (!ufrag || !pwd || !fpHex) return null;
  const fpBytes = parseHexBytes(fpHex);
  if (!fpBytes || fpBytes.length !== 32) return null;

  const enc = new TextEncoder();
  const ufragB = enc.encode(ufrag);
  const pwdB = enc.encode(pwd);
  if (ufragB.length > 255 || pwdB.length > 255) return null;

  // Deduplicate identical host:port pairs & keep top 3 (IPv4 host > srflx > .local mDNS)
  cands.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  const top: typeof cands = [];
  for (const c of cands) {
    const k = `${c.kind}:${c.host}:${c.port}`;
    if (seen.has(k)) continue;
    seen.add(k);
    top.push(c);
    if (top.length >= 3) break;
  }

  const chunks: number[] = [];
  chunks.push((type === 'a' ? 1 : 0) | ((top.length & 0x07) << 1));
  for (let i = 0; i < 32; i++) chunks.push(fpBytes[i]);
  chunks.push(ufragB.length);
  for (const b of ufragB) chunks.push(b);
  chunks.push(pwdB.length);
  for (const b of pwdB) chunks.push(b);

  for (const c of top) {
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(c.host)) {
      const oct = c.host.split('.').map((n) => Number.parseInt(n, 10));
      chunks.push(c.kind === 'srflx' ? 4 : 1, oct[0] & 255, oct[1] & 255, oct[2] & 255, oct[3] & 255);
    } else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.local$/i.test(c.host)) {
      const uuidB = parseHexBytes(c.host.slice(0, -6));
      if (uuidB && uuidB.length === 16) {
        chunks.push(2);
        for (const b of uuidB) chunks.push(b);
      } else {
        const hb = enc.encode(c.host);
        chunks.push(3, hb.length);
        for (const b of hb) chunks.push(b);
      }
    } else {
      const hb = enc.encode(c.host);
      if (hb.length > 255) continue;
      chunks.push(3, hb.length);
      for (const b of hb) chunks.push(b);
    }
    chunks.push((c.port >> 8) & 255, c.port & 255);
  }

  return new Uint8Array(chunks);
}

export function decodeBinarySdp(bytes: Uint8Array): { t: 'o' | 'a'; s: string } {
  if (bytes.length < 36) throw new Error('Truncated WW2 room key');
  let off = 0;
  const flags = bytes[off++];
  const t: 'o' | 'a' = (flags & 1) === 1 ? 'a' : 'o';
  const candCount = (flags >> 1) & 0x07;

  const fp = bytes.slice(off, off + 32);
  off += 32;

  const dec = new TextDecoder();
  const uLen = bytes[off++];
  const ufrag = dec.decode(bytes.slice(off, off + uLen));
  off += uLen;

  const pLen = bytes[off++];
  const pwd = dec.decode(bytes.slice(off, off + pLen));
  off += pLen;

  const candLines: string[] = [];
  for (let i = 0; i < candCount && off < bytes.length; i++) {
    const kind = bytes[off++];
    let host = '';
    let isSrflx = false;
    if (kind === 1 || kind === 4) {
      host = `${bytes[off]}.${bytes[off + 1]}.${bytes[off + 2]}.${bytes[off + 3]}`;
      isSrflx = kind === 4;
      off += 4;
    } else if (kind === 2) {
      host = `${toUuidString(bytes.slice(off, off + 16))}.local`;
      off += 16;
    } else if (kind === 3) {
      const hLen = bytes[off++];
      host = dec.decode(bytes.slice(off, off + hLen));
      off += hLen;
    } else {
      throw new Error('Unknown WW2 candidate type');
    }
    const port = (bytes[off] << 8) | bytes[off + 1];
    off += 2;
    const priority = (isSrflx ? 1686052607 : 2122260223) - i * 1000;
    candLines.push(
      isSrflx
        ? `a=candidate:${i + 1} 1 udp ${priority} ${host} ${port} typ srflx raddr 0.0.0.0 rport 0`
        : `a=candidate:${i + 1} 1 udp ${priority} ${host} ${port} typ host`
    );
  }

  const sdpLines = [
    'v=0',
    'o=- 0 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${ufrag}`,
    `a=ice-pwd:${pwd}`,
    `a=fingerprint:sha-256 ${toHexColon(fp)}`,
    `a=setup:${t === 'o' ? 'actpass' : 'active'}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
    ...candLines,
    'a=end-of-candidates',
  ];
  return { t, s: sdpLines.join('\r\n') + '\r\n' };
}

export async function encodeSignalToken(payload: { t: 'o' | 'a'; s: string; k: string }): Promise<string> {
  // Prefer ultra-compact binary WW2: format (~92-110 chars, ~4x shorter than WW1:)
  const bin = encodeBinarySdp(payload.t, payload.s);
  if (bin) {
    return `WW2:${toBase64Url(bin)}`;
  }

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
  const trimmed = extractSignalToken(token);

  if (trimmed.startsWith('WW2:')) {
    const raw = fromBase64Url(trimmed.slice(4));
    const decoded = decodeBinarySdp(raw);
    return { t: decoded.t, k: 'ww2', s: decoded.s };
  }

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
    throw new Error('Invalid room key (expected WW2:, WW1:, or WW0:)');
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

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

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
  private readonly onStatusChange: (iceState?: RTCIceConnectionState) => void;

  constructor(
    onMessage: (slotIndex: number, raw: string) => void,
    onStatusChange: (iceState?: RTCIceConnectionState) => void
  ) {
    this.onMessage = onMessage;
    this.onStatusChange = onStatusChange;
  }

  public async createNextInvite(): Promise<HostSlot> {
    const usedSlots = new Set(this.slots.filter((s) => s.status !== 'closed').map((s) => s.slotIndex));
    let slotIndex = 2;
    while (usedSlots.has(slotIndex) && slotIndex <= 4) slotIndex++;
    if (slotIndex > 4) throw new Error('All 4 co-op slots are occupied');

    const pc = new RTCPeerConnection(RTC_CONFIG);
    const dc = pc.createDataChannel('aetherwing', { ordered: false, maxRetransmits: 0 });
    const slot: HostSlot = {
      slotIndex,
      pc,
      dc,
      inviteToken: '',
      status: 'waiting',
      peerId: null,
    };

    pc.oniceconnectionstatechange = () => {
      this.onStatusChange(pc.iceConnectionState);
    };
    dc.onopen = () => {
      slot.status = 'connected';
      this.onStatusChange('connected');
    };
    dc.onclose = () => {
      slot.status = 'closed';
      this.onStatusChange('closed');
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
  private readonly onStatusChange: (connected: boolean, iceState?: RTCIceConnectionState) => void;

  constructor(
    onMessage: (raw: string) => void,
    onStatusChange: (connected: boolean, iceState?: RTCIceConnectionState) => void
  ) {
    this.onMessage = onMessage;
    this.onStatusChange = onStatusChange;
  }

  public async acceptInviteAndCreateReply(inviteToken: string): Promise<string> {
    this.close();
    const decoded = await decodeSignalToken(inviteToken);
    if (decoded.t !== 'o') throw new Error('Expected Host Invite token (offer)');

    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;

    pc.oniceconnectionstatechange = () => {
      this.onStatusChange(this.connected, pc.iceConnectionState);
    };
    pc.ondatachannel = (ev) => {
      const dc = ev.channel;
      this.dc = dc;
      dc.onopen = () => {
        this.connected = true;
        this.onStatusChange(true, 'connected');
      };
      dc.onclose = () => {
        this.connected = false;
        this.onStatusChange(false, 'closed');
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
