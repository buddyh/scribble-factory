import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { GuardLimits } from './guard.ts';
import { parseAllowedHosts } from './hosts.ts';

const here = dirname(fileURLToPath(import.meta.url));

/** Repo root, whether running from `src/` (tsx/strip-types) or `dist/`. */
export const repoRoot = resolve(here, '../..');

export interface AppConfig {
  host: string;
  port: number;
  /**
   * Host names the server answers to, besides loopback. Undefined means any,
   * which is the default.
   */
  allowedHosts: readonly string[] | undefined;
  /** Where generated pages and the gallery index live. */
  dataDir: string;
  /** Built web client, served as static files in production. */
  webDist: string;
  keys: {
    gemini: string | undefined;
    openai: string | undefined;
    xai: string | undefined;
    /** Not a secret: set when MOCK_IMAGES turns on the local practice drawer. */
    mock: string | undefined;
  };
  /** Upper bound on a single upload (audio clips), in bytes. */
  maxUploadBytes: number;
  /** How long to wait on an upstream provider before giving up. */
  providerTimeoutMs: number;
  /** Hard ceilings on paid generation calls. */
  guard: GuardLimits;
  /** Ceilings on paid speech-to-text calls. */
  transcribeGuard: GuardLimits;
  /** Ceilings on printing, which costs paper and toner rather than money. */
  printGuard: GuardLimits;
  /** Let the `bigkid` level skip the wholesome-subject steer. */
  allowUnfilteredDetail: boolean;
  /** Preferred CUPS queue; falls back to the system default when unset. */
  printerName: string | undefined;
}

/**
 * Loads `.env` from the repo root if present. Node's own loader is used so the
 * project stays dependency-free for config; keys may equally come from the
 * surrounding shell (systemd/launchd `Environment=`, Caddy, plain `export`).
 */
export function loadEnvFile(root: string = repoRoot): void {
  const envPath = resolve(root, '.env');
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

function flagFromEnv(raw: string | undefined): boolean {
  return ['1', 'true', 'yes', 'on'].includes(raw?.trim().toLowerCase() ?? '');
}

function intFromEnv(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** A blank or whitespace-only env var counts as "not configured". */
function keyFromEnv(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    // Local-only unless asked: there is no login, so reaching it from other
    // devices is an explicit choice (HOST=0.0.0.0).
    host: env.HOST?.trim() || '127.0.0.1',
    port: intFromEnv(env.PORT, 4321),
    allowedHosts: parseAllowedHosts(env.ALLOWED_HOSTS),
    dataDir: env.DATA_DIR?.trim() || resolve(repoRoot, 'data'),
    webDist: env.WEB_DIST?.trim() || resolve(repoRoot, 'web/dist'),
    keys: {
      gemini: keyFromEnv(env.GEMINI_API_KEY),
      openai: keyFromEnv(env.OPENAI_API_KEY),
      xai: keyFromEnv(env.XAI_API_KEY),
      mock: flagFromEnv(env.MOCK_IMAGES) ? 'enabled' : undefined,
    },
    maxUploadBytes: intFromEnv(env.MAX_UPLOAD_BYTES, 25 * 1024 * 1024),
    providerTimeoutMs: intFromEnv(env.PROVIDER_TIMEOUT_MS, 180_000),
    guard: {
      maxConcurrent: intFromEnv(env.MAX_CONCURRENT_GENERATIONS, 3),
      maxPerHour: intFromEnv(env.MAX_GENERATIONS_PER_HOUR, 30),
      maxPerDay: intFromEnv(env.MAX_GENERATIONS_PER_DAY, 100),
    },
    transcribeGuard: {
      maxConcurrent: intFromEnv(env.MAX_CONCURRENT_TRANSCRIPTIONS, 2),
      maxPerHour: intFromEnv(env.MAX_TRANSCRIPTIONS_PER_HOUR, 60),
      maxPerDay: intFromEnv(env.MAX_TRANSCRIPTIONS_PER_DAY, 300),
    },
    printGuard: {
      maxConcurrent: intFromEnv(env.MAX_CONCURRENT_PRINTS, 2),
      maxPerHour: intFromEnv(env.MAX_PRINTS_PER_HOUR, 40),
      maxPerDay: intFromEnv(env.MAX_PRINTS_PER_DAY, 150),
    },
    printerName: keyFromEnv(env.PRINTER_NAME),
    allowUnfilteredDetail: flagFromEnv(env.ALLOW_UNFILTERED_DETAIL),
  };
}
