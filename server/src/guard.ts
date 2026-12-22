/**
 * Spend guard for the paid image endpoints.
 *
 * Every generation costs real money, and the people using this are children with
 * a big colourful button. Three independent limits apply, and a request must
 * clear all of them:
 *
 *  - concurrency: only so many drawings may be in flight at once. This is a
 *    ceiling on parallel spend, not a one-at-a-time lock -- several drawings
 *    may run together, and a request over the ceiling is refused rather than
 *    displacing anything already running;
 *  - a rolling hourly cap, which absorbs an excited burst;
 *  - a rolling daily cap, which bounds the worst case if something upstream
 *    starts retrying on its own.
 *
 * Counters are in-memory on purpose: a restart is a deliberate human act, and
 * persisting them would let a corrupt file lock the app out of its own hardware.
 */

export interface GuardLimits {
  maxConcurrent: number;
  maxPerHour: number;
  maxPerDay: number;
}

/** What the user is told when a limit stops them. */
export interface GuardMessages {
  concurrent: string;
  daily: string;
  hourly: string;
}

const DEFAULT_MESSAGES: GuardMessages = {
  concurrent: 'Lots of drawings going already! Wait for one to finish.',
  daily: "That's all the drawing for today. Come back tomorrow!",
  hourly: 'Wow, that is a lot of pages! Take a colouring break and try again soon.',
};

export class GuardRejection extends Error {
  readonly statusCode = 429;
  readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super(message);
    this.name = 'GuardRejection';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export class GenerationGuard {
  private readonly limits: GuardLimits;
  private readonly messages: GuardMessages;
  private inFlight = 0;
  /** Timestamps of accepted generations, newest last. */
  private history: number[] = [];

  constructor(limits: GuardLimits, messages: Partial<GuardMessages> = {}) {
    this.limits = limits;
    this.messages = { ...DEFAULT_MESSAGES, ...messages };
  }

  private prune(now: number): void {
    const cutoff = now - DAY_MS;
    if (this.history.length > 0 && this.history[0]! < cutoff) {
      this.history = this.history.filter((at) => at >= cutoff);
    }
  }

  private countSince(now: number, windowMs: number): number {
    const cutoff = now - windowMs;
    let count = 0;
    for (let i = this.history.length - 1; i >= 0; i -= 1) {
      if (this.history[i]! < cutoff) break;
      count += 1;
    }
    return count;
  }

  /**
   * Seconds until the oldest entry in a window falls out of it. The extra
   * millisecond matters: an entry is still counted at exactly
   * `at + windowMs`, so rounding to that instant would advertise a delay that
   * gets the caller rejected a second time.
   */
  private retryAfter(now: number, windowMs: number, limit: number): number {
    const cutoff = now - windowMs;
    const inWindow = this.history.filter((at) => at >= cutoff);
    const oldest = inWindow[inWindow.length - limit];
    if (oldest === undefined) return 60;
    return Math.max(1, Math.ceil((oldest + windowMs + 1 - now) / 1000));
  }

  /**
   * Reserves a slot, or throws GuardRejection. The returned function must be
   * called when the work finishes — success or failure — to free the slot.
   */
  acquire(now: number = Date.now()): () => void {
    this.prune(now);

    if (this.inFlight >= this.limits.maxConcurrent) {
      throw new GuardRejection(this.messages.concurrent, this.limits.maxConcurrent > 1 ? 10 : 30);
    }
    if (this.countSince(now, DAY_MS) >= this.limits.maxPerDay) {
      throw new GuardRejection(
        this.messages.daily,
        this.retryAfter(now, DAY_MS, this.limits.maxPerDay),
      );
    }
    if (this.countSince(now, HOUR_MS) >= this.limits.maxPerHour) {
      throw new GuardRejection(
        this.messages.hourly,
        this.retryAfter(now, HOUR_MS, this.limits.maxPerHour),
      );
    }

    this.inFlight += 1;
    this.history.push(now);

    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.inFlight -= 1;
    };
  }

  stats(now: number = Date.now()): {
    inFlight: number;
    lastHour: number;
    lastDay: number;
    limits: GuardLimits;
  } {
    this.prune(now);
    return {
      inFlight: this.inFlight,
      lastHour: this.countSince(now, HOUR_MS),
      lastDay: this.countSince(now, DAY_MS),
      limits: this.limits,
    };
  }
}
