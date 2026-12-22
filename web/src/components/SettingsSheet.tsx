import { useEffect, useRef } from 'react';

import type { AppConfigResponse, ImageProviderId, UsageStats } from '../api/types.ts';
import type { Settings } from '../hooks/useSettings.ts';
import { ActivityPanel } from './ActivityPanel.tsx';
import { Eyebrow } from './Eyebrow.tsx';
import { Icon } from './Icon.tsx';

/**
 * Settings live in a native <dialog>, which brings focus trapping, Escape to
 * close and inert background content with no hand-rolled ARIA — the primitive
 * does it better than we would.
 */
export function SettingsSheet({
  open,
  onClose,
  config,
  settings,
  onChange,
  onModelChange,
  usage,
  voiceBlockedReason,
}: {
  open: boolean;
  onClose: () => void;
  config: AppConfigResponse;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onModelChange: (provider: ImageProviderId, model: string) => void;
  usage: UsageStats | undefined;
  /** Set when the browser will not give us a microphone at all. */
  voiceBlockedReason: string | undefined;
}): React.ReactElement {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const activeProvider = config.imageProviders.find((item) => item.id === settings.provider);
  const activeModel = settings.models[settings.provider] ?? activeProvider?.defaultModel ?? '';

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(event) => {
        // Clicking the backdrop (the dialog element itself) dismisses.
        if (event.target === dialogRef.current) onClose();
      }}
      className="m-0 max-h-dvh w-full max-w-none border-0 bg-transparent p-0 backdrop:bg-[oklch(0.245_0.022_62/0.55)] sm:mx-auto sm:my-8 sm:max-w-[34rem]"
    >
      <div className="sheet mt-auto flex max-h-[92dvh] flex-col overflow-y-auto rounded-b-none p-6 sm:rounded-b-[var(--radius-lg)]">
        <div className="mb-6 flex items-start justify-between gap-4">
          <h2 className="font-display text-2xl text-ink">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex size-9 items-center justify-center rounded-full border-2 border-ink-faint text-ink-soft transition-colors duration-150 hover:border-accent hover:text-accent-deep"
          >
            <Icon name="close" className="size-5" />
          </button>
        </div>

        <section className="mb-7">
          <div className="mb-3">
            <Eyebrow>Who draws it</Eyebrow>
          </div>
          <div className="flex flex-col gap-2">
            {config.imageProviders.map((provider) => {
              const selected = provider.id === settings.provider;
              return (
                <label
                  key={provider.id}
                  className={[
                    'flex cursor-pointer items-center gap-3 rounded-md border-2 px-4 py-3 transition-colors duration-150',
                    selected
                      ? 'border-accent bg-accent-wash'
                      : 'border-ink-faint hover:border-ink-soft/60',
                    provider.configured ? '' : 'cursor-not-allowed opacity-55',
                  ].join(' ')}
                >
                  <input
                    type="radio"
                    name="provider"
                    value={provider.id}
                    checked={selected}
                    disabled={!provider.configured}
                    onChange={() => onChange({ provider: provider.id })}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={[
                      'flex size-5 shrink-0 items-center justify-center rounded-full border-2',
                      selected ? 'border-accent bg-accent text-white' : 'border-ink-faint',
                    ].join(' ')}
                  >
                    {selected ? <Icon name="check" className="size-3" strokeWidth={3.5} /> : null}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-display font-bold text-ink">{provider.label}</span>
                    <span className="text-sm text-ink-soft">
                      {provider.configured
                        ? `${provider.models.length} models available`
                        : `No key — set ${provider.envVar} in .env`}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </section>

        {activeProvider?.configured ? (
          <section className="mb-7">
            <div className="mb-3">
              <Eyebrow>{activeProvider.label} model</Eyebrow>
            </div>
            <div className="flex flex-col gap-2">
              {activeProvider.models.map((model) => {
                const selected = model.id === activeModel;
                return (
                  <label
                    key={model.id}
                    className={[
                      'flex cursor-pointer items-start gap-3 rounded-md border-2 px-4 py-3 transition-colors duration-150',
                      selected
                        ? 'border-accent bg-accent-wash'
                        : 'border-ink-faint hover:border-ink-soft/60',
                    ].join(' ')}
                  >
                    <input
                      type="radio"
                      name="model"
                      value={model.id}
                      checked={selected}
                      onChange={() => onModelChange(activeProvider.id, model.id)}
                      className="sr-only"
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-display font-bold text-ink">{model.label}</span>
                      <span className="text-sm text-ink-soft">{model.blurb}</span>
                      <span className="eyebrow mt-1 text-ink-faint">{model.id}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </section>
        ) : null}

        <section className="mb-7">
          <div className="mb-3">
            <Eyebrow>Talking to it</Eyebrow>
          </div>

          <label className="flex cursor-pointer items-center gap-3 rounded-md border-2 border-ink-faint px-4 py-3">
            <input
              type="checkbox"
              checked={settings.voiceEnabled}
              onChange={(event) => onChange({ voiceEnabled: event.target.checked })}
              className="sr-only"
            />
            <span
              aria-hidden="true"
              className={[
                'flex h-6 w-11 shrink-0 items-center rounded-full border-2 px-0.5 transition-colors duration-150',
                settings.voiceEnabled ? 'border-accent bg-accent' : 'border-ink-faint bg-transparent',
              ].join(' ')}
            >
              <span
                className={[
                  'size-4 rounded-full transition-transform duration-150',
                  settings.voiceEnabled
                    ? 'translate-x-5 bg-paper'
                    : 'translate-x-0 bg-ink-faint',
                ].join(' ')}
              />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-display font-bold text-ink">Show the microphone</span>
              <span className="text-sm text-ink-soft">
                Say what to draw instead of typing it.
              </span>
            </span>
          </label>

          {settings.voiceEnabled && voiceBlockedReason ? (
            <p className="mt-2 rounded-md border-2 border-ink-faint bg-accent-wash px-4 py-3 text-sm text-ink">
              {voiceBlockedReason}
            </p>
          ) : null}

          {settings.voiceEnabled ? (
            <div className="mt-2 flex flex-col gap-2">
              {config.transcriptionProviders.map((provider) => {
                const selected = provider.id === settings.voiceProvider;
                return (
                  <label
                    key={provider.id}
                    className={[
                      'flex cursor-pointer items-center gap-3 rounded-md border-2 px-4 py-3 transition-colors duration-150',
                      selected
                        ? 'border-accent bg-accent-wash'
                        : 'border-ink-faint hover:border-ink-soft/60',
                      provider.configured ? '' : 'cursor-not-allowed opacity-55',
                    ].join(' ')}
                  >
                    <input
                      type="radio"
                      name="voiceProvider"
                      value={provider.id}
                      checked={selected}
                      disabled={!provider.configured}
                      onChange={() => onChange({ voiceProvider: provider.id })}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={[
                        'flex size-5 shrink-0 items-center justify-center rounded-full border-2',
                        selected ? 'border-accent bg-accent text-white' : 'border-ink-faint',
                      ].join(' ')}
                    >
                      {selected ? (
                        <Icon name="check" className="size-3" strokeWidth={3.5} />
                      ) : null}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-display font-bold text-ink">
                        {provider.label} listens
                      </span>
                      <span className="text-sm text-ink-soft">
                        {provider.configured
                          ? provider.modelLabel
                          : `No key — set ${provider.envVar} in .env`}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          ) : null}
        </section>

        {usage ? (
          <section>
            <div className="mb-3">
              <Eyebrow>Today's drawing budget</Eyebrow>
            </div>
            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-md border-2 border-ink-faint px-4 py-3">
                <dt className="eyebrow text-ink-soft">This hour</dt>
                <dd className="font-display text-2xl text-ink">
                  {usage.lastHour}
                  <span className="text-base text-ink-faint"> / {usage.limits.maxPerHour}</span>
                </dd>
              </div>
              <div className="rounded-md border-2 border-ink-faint px-4 py-3">
                <dt className="eyebrow text-ink-soft">Today</dt>
                <dd className="font-display text-2xl text-ink">
                  {usage.lastDay}
                  <span className="text-base text-ink-faint"> / {usage.limits.maxPerDay}</span>
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-sm text-ink-soft">
              Caps are set on the server so a stuck tab can never run up a bill. Change them with
              MAX_GENERATIONS_PER_HOUR and MAX_GENERATIONS_PER_DAY.
            </p>
          </section>
        ) : null}

        <div className="mt-7">
          <ActivityPanel open={open} />
        </div>
      </div>
    </dialog>
  );
}
