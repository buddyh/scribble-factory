import type { FastifyInstance } from 'fastify';

import type { AppConfig } from '../config.ts';
import { DETAIL_CHOICES, ORIENTATION_CHOICES, STYLE_CHOICES } from '../options.ts';
import { orderedImageProviders } from '../providers/index.ts';
import { orderedTranscriptionProviders } from '../transcription/index.ts';

/**
 * Tells the client what this install can actually do. Only whether a key is
 * present is reported — never the key itself — so the UI can grey out a provider
 * instead of failing at generation time.
 */
export function registerConfigRoutes(app: FastifyInstance, config: AppConfig): void {
  app.get('/api/config', () => ({
    imageProviders: orderedImageProviders
      // The practice drawer is a development aid: list it only when it is on.
      .filter((provider) => provider.id !== 'mock' || Boolean(config.keys.mock))
      .map((provider) => ({
      id: provider.id,
      label: provider.label,
      envVar: provider.envVar,
      configured: Boolean(config.keys[provider.id]),
      defaultModel: provider.defaultModel,
      models: provider.models,
    })),
    transcriptionProviders: orderedTranscriptionProviders.map((provider) => ({
      id: provider.id,
      label: provider.label,
      envVar: provider.envVar,
      modelLabel: provider.modelLabel,
      configured: Boolean(config.keys[provider.id]),
    })),
    detailLevels: DETAIL_CHOICES,
    styles: STYLE_CHOICES,
    orientations: ORIENTATION_CHOICES,
  }));
}
