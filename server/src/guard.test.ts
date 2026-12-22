import { describe, expect, it } from 'vitest';

import { GenerationGuard, GuardRejection } from './guard.ts';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function guard(overrides: Partial<ConstructorParameters<typeof GenerationGuard>[0]> = {}) {
  return new GenerationGuard({ maxConcurrent: 1, maxPerHour: 5, maxPerDay: 10, ...overrides });
}

describe('GenerationGuard concurrency', () => {
  it('refuses a second simultaneous generation', () => {
    const g = guard();
    g.acquire(0);
    expect(() => g.acquire(0)).toThrow(GuardRejection);
  });

  it('accepts the next one after the first releases', () => {
    const g = guard();
    const release = g.acquire(0);
    release();
    expect(() => g.acquire(1)).not.toThrow();
  });

  it('releases on failure too, so an error cannot wedge the app shut', () => {
    const g = guard();
    const release = g.acquire(0);
    release();
    release(); // double release must not drive the counter negative
    g.acquire(1);
    expect(() => g.acquire(1)).toThrow(GuardRejection);
  });

  it('allows parallel work when configured for it', () => {
    const g = guard({ maxConcurrent: 3 });
    g.acquire(0);
    g.acquire(0);
    g.acquire(0);
    expect(() => g.acquire(0)).toThrow(GuardRejection);
  });
});

describe('GenerationGuard rolling caps', () => {
  it('stops at the hourly cap and reopens once the window slides', () => {
    const g = guard({ maxPerHour: 3, maxPerDay: 100 });
    for (let i = 0; i < 3; i += 1) g.acquire(i)();

    expect(() => g.acquire(4)).toThrow(/colouring break/i);
    // One hour after the first accepted call, a slot frees up.
    expect(() => g.acquire(HOUR + 1)).not.toThrow();
  });

  it('stops at the daily cap even when the hourly window is clear', () => {
    const g = guard({ maxPerHour: 100, maxPerDay: 3 });
    for (let i = 0; i < 3; i += 1) g.acquire(i * HOUR)();

    expect(() => g.acquire(5 * HOUR)).toThrow(/all the drawing for today/i);
  });

  it('forgets entries older than a day', () => {
    const g = guard({ maxPerHour: 100, maxPerDay: 2 });
    g.acquire(0)();
    g.acquire(1)();
    expect(() => g.acquire(2)).toThrow(GuardRejection);
    expect(() => g.acquire(DAY + 10)).not.toThrow();
  });

  it('reports a positive retry-after that actually clears the limit', () => {
    const g = guard({ maxPerHour: 2, maxPerDay: 100 });
    g.acquire(0)();
    g.acquire(1000)();

    try {
      g.acquire(2000);
      expect.unreachable('should have been rejected');
    } catch (error) {
      expect(error).toBeInstanceOf(GuardRejection);
      const rejection = error as GuardRejection;
      expect(rejection.retryAfterSeconds).toBeGreaterThan(0);
      expect(rejection.statusCode).toBe(429);
      // Waiting the advertised time must genuinely work.
      expect(() => g.acquire(2000 + rejection.retryAfterSeconds * 1000)).not.toThrow();
    }
  });

  it('does not count rejected attempts against the budget', () => {
    const g = guard({ maxConcurrent: 1, maxPerHour: 100, maxPerDay: 100 });
    g.acquire(0);
    for (let i = 0; i < 20; i += 1) {
      expect(() => g.acquire(0)).toThrow(GuardRejection);
    }
    expect(g.stats(0).lastDay).toBe(1);
  });
});

describe('GenerationGuard stats', () => {
  it('reports current usage against the configured limits', () => {
    const g = guard({ maxPerHour: 5, maxPerDay: 10 });
    g.acquire(0)();
    g.acquire(2 * HOUR)();

    const stats = g.stats(2 * HOUR);
    expect(stats.inFlight).toBe(0);
    expect(stats.lastHour).toBe(1);
    expect(stats.lastDay).toBe(2);
    expect(stats.limits).toEqual({ maxConcurrent: 1, maxPerHour: 5, maxPerDay: 10 });
  });
});
