import { describe, expect, it } from 'vitest';
import { clampAiWingmen, MAX_PARTY_SIZE, uid } from '../src/net/CoopProtocol';
import { compactLanSdp, decodeSignalToken, encodeSignalToken } from '../src/net/OfflineQrRtc';

const SAMPLE_SDP = [
  'v=0',
  'o=- 123456789 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=msid-semantic: WMS',
  'a=extmap-allow-mixed',
  'a=ice-options:trickle',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
  'a=ice-ufrag:abcd',
  'a=ice-pwd:abcdefghijklmnopqrstuvwx',
  'a=candidate:1 1 udp 2122260223 192.168.1.42 54321 typ host generation 0 network-id 1',
  'a=candidate:2 1 udp 2122194687 fe80::1 54322 typ host generation 0 network-id 2',
  'a=candidate:3 1 tcp 1518280447 192.168.1.42 9 typ host tcptype active generation 0',
  'a=candidate:4 1 udp 1686052607 203.0.113.5 54323 typ srflx raddr 192.168.1.42 rport 54321',
  'a=candidate:5 1 udp 2122129151 my-device.local 54324 typ host generation 0',
].join('\r\n');

describe('CoopProtocol', () => {
  it('enforces MAX_PARTY_SIZE = 4 and clamps AI wingmen cleanly', () => {
    expect(MAX_PARTY_SIZE).toBe(4);
    expect(clampAiWingmen(3, 1)).toBe(3);
    expect(clampAiWingmen(3, 2)).toBe(2);
    expect(clampAiWingmen(3, 3)).toBe(1);
    expect(clampAiWingmen(3, 4)).toBe(0);
    expect(clampAiWingmen(-2, 1)).toBe(0);
    expect(clampAiWingmen(2, 5)).toBe(0);
  });

  it('generates plain-HTTP-safe unique IDs', () => {
    const ids = new Set(Array.from({ length: 50 }, () => uid('pilot')));
    expect(ids.size).toBe(50);
  });
});

describe('OfflineQrRtc SDP & Token Codec', () => {
  it('compacts SDP by stripping srflx/noise and keeping top 3 host candidates', () => {
    const compact = compactLanSdp(SAMPLE_SDP);
    expect(compact).not.toContain('typ srflx');
    expect(compact).not.toContain('a=msid-semantic:');
    expect(compact).not.toContain('a=extmap-allow-mixed');
    const candLines = compact.split('\n').filter((l) => l.startsWith('a=candidate:'));
    expect(candLines.length).toBeLessThanOrEqual(3);
    expect(candLines[0]).toContain('192.168.1.42');
  });

  it('roundtrips WW1:/WW0: signal tokens cleanly', async () => {
    const token = await encodeSignalToken({ t: 'o', k: 'slot2', s: SAMPLE_SDP });
    expect(token.startsWith('WW1:') || token.startsWith('WW0:')).toBe(true);
    const decoded = await decodeSignalToken(token);
    expect(decoded.t).toBe('o');
    expect(decoded.k).toBe('slot2');
    expect(decoded.s).toContain('192.168.1.42');
    expect(decoded.s.endsWith('\r\n')).toBe(true);
  });
});
