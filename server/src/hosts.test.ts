import { describe, expect, it } from 'vitest';

import { isHostAllowed, parseAllowedHosts } from './hosts.ts';

describe('parseAllowedHosts', () => {
  it('reads a comma-separated list, trimmed and lowercased', () => {
    expect(parseAllowedHosts(' Coloring.example , kitchen.local ,')).toEqual([
      'coloring.example',
      'kitchen.local',
    ]);
  });

  it('accepts entries with a port, a trailing dot or a bare IPv6 address', () => {
    expect(parseAllowedHosts('a.test:4321, B.test., fd00::5, [fd00::6]:4321')).toEqual([
      'a.test',
      'b.test',
      '[fd00::5]',
      '[fd00::6]',
    ]);
    expect(isHostAllowed('[fd00::5]', parseAllowedHosts('fd00::5'))).toBe(true);
  });

  it('treats unset or blank as no allowlist', () => {
    expect(parseAllowedHosts(undefined)).toBeUndefined();
    expect(parseAllowedHosts(' , ')).toBeUndefined();
  });
});

describe('isHostAllowed', () => {
  const allowed = ['coloring.example', '192.168.1.20'];

  it('allows everything when no list is set', () => {
    expect(isHostAllowed('anything.test', undefined)).toBe(true);
  });

  it('allows listed names, case-insensitively and with a trailing dot', () => {
    expect(isHostAllowed('Coloring.Example', allowed)).toBe(true);
    expect(isHostAllowed('coloring.example.', allowed)).toBe(true);
    expect(isHostAllowed('192.168.1.20', allowed)).toBe(true);
  });

  it('always allows loopback', () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      expect(isHostAllowed(host, allowed)).toBe(true);
    }
  });

  it('refuses any other name, including a rebound attacker domain', () => {
    expect(isHostAllowed('evil.example', allowed)).toBe(false);
    expect(isHostAllowed('coloring.example.evil.test', allowed)).toBe(false);
    expect(isHostAllowed('', allowed)).toBe(false);
  });
});
