import { useCallback, useEffect, useState } from 'react';

import type {
  DetailLevel,
  ImageProviderId,
  Orientation,
  PageStyle,
  TranscriptionProviderId,
} from '../api/types.ts';

export interface Settings {
  provider: ImageProviderId;
  /** Chosen model per provider, so switching back remembers the pick. */
  models: Partial<Record<ImageProviderId, string>>;
  detail: DetailLevel;
  style: PageStyle;
  orientation: Orientation;
  voiceEnabled: boolean;
  voiceProvider: TranscriptionProviderId;
}

const STORAGE_KEY = 'scribble-factory:settings:v1';

export const DEFAULT_SETTINGS: Settings = {
  provider: 'gemini',
  models: {},
  detail: 'kid',
  style: 'classic',
  orientation: 'portrait',
  voiceEnabled: true,
  voiceProvider: 'openai',
};

/**
 * Merges stored settings over the defaults key by key, so a value written by an
 * older build (or hand-edited to nonsense) can never leave the app in a state it
 * cannot render — the worst case is falling back to a default.
 */
function parse(raw: string | null): Settings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_SETTINGS;
    const stored = parsed as Partial<Settings>;
    return {
      provider: stored.provider ?? DEFAULT_SETTINGS.provider,
      models: typeof stored.models === 'object' && stored.models ? stored.models : {},
      detail: stored.detail ?? DEFAULT_SETTINGS.detail,
      style: stored.style ?? DEFAULT_SETTINGS.style,
      orientation: stored.orientation ?? DEFAULT_SETTINGS.orientation,
      voiceEnabled: stored.voiceEnabled ?? DEFAULT_SETTINGS.voiceEnabled,
      voiceProvider: stored.voiceProvider ?? DEFAULT_SETTINGS.voiceProvider,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function read(): Settings {
  try {
    return parse(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    // Private-mode Safari throws on localStorage access rather than returning null.
    return DEFAULT_SETTINGS;
  }
}

export function useSettings(): {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  setModelFor: (provider: ImageProviderId, model: string) => void;
} {
  const [settings, setSettings] = useState<Settings>(read);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Persistence is a nicety; the app works fine without it.
    }
  }, [settings]);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  const setModelFor = useCallback((provider: ImageProviderId, model: string) => {
    setSettings((current) => ({ ...current, models: { ...current.models, [provider]: model } }));
  }, []);

  return { settings, update, setModelFor };
}
