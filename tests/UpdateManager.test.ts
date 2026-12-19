import { describe, expect, it } from 'vitest';
import { isNewerVersion, shouldDeferAutoInstall } from '../src/core/UpdateManager';

describe('UpdateManager SemVer & Deferral Logic', () => {
  it('compares semantic versions accurately including v-prefixes', () => {
    expect(isNewerVersion('1.0.1', '1.0.0')).toBe(true);
    expect(isNewerVersion('v1.2.0', '1.1.9')).toBe(true);
    expect(isNewerVersion('2.0.0', '1.99.99')).toBe(true);
    expect(isNewerVersion('1.0.0', '1.0.0')).toBe(false);
    expect(isNewerVersion('v1.0.0', '1.0.0')).toBe(false);
    expect(isNewerVersion('0.9.9', '1.0.0')).toBe(false);
    expect(isNewerVersion('1.0.0', '1.0.1')).toBe(false);
    expect(isNewerVersion('invalid', '1.0.0')).toBe(false);
  });

  it('defers automatic reload when staged for next-load or active flight/input', () => {
    expect(shouldDeferAutoInstall('next-load', false).defer).toBe(true);
    expect(shouldDeferAutoInstall('idle', true).defer).toBe(true);
    expect(shouldDeferAutoInstall('idle', false).defer).toBe(false);
  });
});
