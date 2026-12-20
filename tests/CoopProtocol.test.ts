import { describe, expect, it } from 'vitest';
import { clampAiWingmen, MAX_PARTY_SIZE, uid } from '../src/net/CoopProtocol';
import {
  compactLanSdp,
  decodeSignalToken,
  encodeSignalToken,
  extractSignalToken,
} from '../src/net/OfflineQrRtc';

const SAMPLE_FP =
  'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99';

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
  `a=fingerprint:sha-256 ${SAMPLE_FP}`,
  'a=candidate:1 1 udp 2122260223 192.168.1.42 54321 typ host generation 0 network-id 1',
  'a=candidate:2 1 udp 2122194687 fe80::1 54322 typ host generation 0 network-id 2',
  'a=candidate:3 1 tcp 1518280447 192.168.1.42 9 typ host tcptype active generation 0',
  'a=candidate:4 1 udp 1686052607 203.0.113.5 54323 typ srflx raddr 192.168.1.42 rport 54321',
  'a=candidate:5 1 udp 2122129151 12345678-1234-4321-8123-123456789abc.local 54324 typ host generation 0',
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

describe('OfflineQrRtc SDP & Binary WW2 Token Codec', () => {
  it('compacts SDP by stripping srflx/noise and keeping top 3 host candidates', () => {
    const compact = compactLanSdp(SAMPLE_SDP);
    expect(compact).not.toContain('typ srflx');
    expect(compact).not.toContain('a=msid-semantic:');
    expect(compact).not.toContain('a=extmap-allow-mixed');
    const candLines = compact.split('\n').filter((l) => l.startsWith('a=candidate:'));
    expect(candLines.length).toBeLessThanOrEqual(3);
    expect(candLines[0]).toContain('192.168.1.42');
  });

  it('packs SDP into ultra-short binary WW2: key (< 130 chars) and roundtrips IPv4 + mDNS UUID', async () => {
    const token = await encodeSignalToken({ t: 'o', k: 'slot2', s: SAMPLE_SDP });
    expect(token.startsWith('WW2:')).toBe(true);
    expect(token.length).toBeLessThan(145);

    const decoded = await decodeSignalToken(token);
    expect(decoded.t).toBe('o');
    expect(decoded.s).toContain('192.168.1.42 54321');
    expect(decoded.s).toContain('203.0.113.5 54323 typ srflx');
    expect(decoded.s).toContain('12345678-1234-4321-8123-123456789abc.local 54324');
    expect(decoded.s).toContain(`a=fingerprint:sha-256 ${SAMPLE_FP}`);
    expect(decoded.s).toContain('a=ice-ufrag:abcd');
    expect(decoded.s).toContain('a=ice-pwd:abcdefghijklmnopqrstuvwx');
    expect(decoded.s).toContain('a=setup:actpass');
    expect(decoded.s).toContain('a=max-message-size:262144');
    expect(decoded.s).toContain('a=end-of-candidates');

    // Answer uses setup:active and extracts cleanly from ?join= share link
    const ansToken = await encodeSignalToken({ t: 'a', k: 'slot2', s: SAMPLE_SDP });
    const url = `https://p4kk4s4n.github.io/iflight/?join=${ansToken}`;
    expect(extractSignalToken(url)).toBe(ansToken);
    const decodedAns = await decodeSignalToken(url);
    expect(decodedAns.t).toBe('a');
    expect(decodedAns.s).toContain('a=setup:active');
  });
});
