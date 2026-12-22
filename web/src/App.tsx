import { useCallback, useEffect, useMemo, useState } from 'react';

import { fetchUsage } from './api/client.ts';
import type { ColoringPage, UsageStats } from './api/types.ts';
import { ComposeForm } from './components/ComposeForm.tsx';
import { CrayonStrip } from './components/CrayonStrip.tsx';
import { DrawingMachine } from './components/DrawingMachine.tsx';
import { ErrorNote } from './components/ErrorNote.tsx';
import { Eyebrow } from './components/Eyebrow.tsx';
import { Gallery } from './components/Gallery.tsx';
import { Icon } from './components/Icon.tsx';
import { QueuePanel } from './components/QueuePanel.tsx';
import { ResultSheet } from './components/ResultSheet.tsx';
import { SettingsSheet } from './components/SettingsSheet.tsx';
import { useConfig } from './hooks/useConfig.ts';
import { useGallery } from './hooks/useGallery.ts';
import { useJobs } from './hooks/useJobs.ts';
import { useHomePrinter } from './hooks/usePrinters.ts';
import { useSettings } from './hooks/useSettings.ts';
import {
  isVoiceSupported,
  useVoiceCapture,
  voiceUnavailableReason,
} from './hooks/useVoiceCapture.ts';

type View = 'compose' | 'result';

export function App(): React.ReactElement {
  const { config, error: configError, loading: configLoading, reload: reloadConfig } = useConfig();
  const { settings, update, setModelFor } = useSettings();
  const gallery = useGallery();
  const homePrinter = useHomePrinter();

  const [subject, setSubject] = useState('');
  const [view, setView] = useState<View>('compose');
  const [current, setCurrent] = useState<ColoringPage>();
  const [notice, setNotice] = useState<string>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [usage, setUsage] = useState<UsageStats>();

  const refreshUsage = useCallback(() => {
    // Fire and forget; usage is informational and must never block or alert.
    fetchUsage()
      .then(setUsage)
      .catch(() => setUsage(undefined));
  }, []);

  /**
   * Several drawings may run at once. Each is a job with its own
   * AbortController, so starting one never displaces another and stopping one
   * never touches its siblings. The server's GenerationGuard still caps how
   * many run concurrently and owns the hourly and daily spend budgets.
   */
  const jobs = useJobs(
    useCallback(
      (page: ColoringPage) => {
        gallery.add(page);
      },
      [gallery],
    ),
    refreshUsage,
  );

  /** Drives the elapsed-time readouts in the queue without a per-row timer. */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (jobs.active.length === 0) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [jobs.active.length]);

  useEffect(() => {
    refreshUsage();
  }, [refreshUsage]);

  const handleTranscript = useCallback((text: string) => {
    setSubject((existing) => (existing.trim() === '' ? text : `${existing.trim()} ${text}`));
  }, []);

  const voice = useVoiceCapture(settings.voiceProvider, handleTranscript);
  const voiceProviderReady =
    config?.transcriptionProviders.some(
      (provider) => provider.id === settings.voiceProvider && provider.configured,
    ) ?? false;
  const voiceAvailable = settings.voiceEnabled && voiceProviderReady && isVoiceSupported();
  const voiceBlockedReason = voiceUnavailableReason();

  // A fresh install defaults to Gemini. If the saved choice has no key on this
  // server but another provider does, draw with that one instead of leaving the
  // Draw button dead. The saved choice is left alone, so it comes back as soon
  // as its key does.
  const savedProvider = config?.imageProviders.find((item) => item.id === settings.provider);
  const activeProvider = savedProvider?.configured
    ? savedProvider
    : (config?.imageProviders.find((item) => item.configured) ?? savedProvider);
  const anyProviderReady = config?.imageProviders.some((item) => item.configured) ?? false;
  const effectiveSettings = useMemo(
    () => (activeProvider ? { ...settings, provider: activeProvider.id } : settings),
    [activeProvider, settings],
  );

  const handleGenerate = useCallback(() => {
    if (!config || !activeProvider?.configured) return;

    const trimmed = subject.trim();
    if (trimmed === '') return;

    setNotice(undefined);
    // Stay on the compose screen. The queue shows what is drawing, so asking
    // for another page never interrupts or replaces one already going.
    setView('compose');
    setSubject('');

    jobs.start({
      subject: trimmed,
      provider: activeProvider.id,
      model: settings.models[activeProvider.id] ?? activeProvider.defaultModel,
      detail: settings.detail,
      style: settings.style,
      orientation: settings.orientation,
    });

    refreshUsage();
  }, [activeProvider, config, jobs, refreshUsage, settings, subject]);

  const handleStopJob = useCallback(
    (id: string) => {
      jobs.stop(id);
      setNotice(
        'Stopped waiting. The drawing may still finish on the server — refresh the pile in a minute to look for it.',
      );
      refreshUsage();
    },
    [jobs, refreshUsage],
  );

  /** Title click: back to the compose screen, keeping whatever is typed. */
  const goHome = useCallback(() => {
    setCurrent(undefined);
    setNotice(undefined);
    setView('compose');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleAgain = useCallback(() => {
    setCurrent(undefined);
    setSubject('');
    setView('compose');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleOpen = useCallback((page: ColoringPage) => {
    setCurrent(page);
    setView('result');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleDeleteCurrent = useCallback(() => {
    if (!current) return;
    gallery.remove(current);
    handleAgain();
  }, [current, gallery, handleAgain]);

  return (
    <div className="flex min-h-dvh flex-col">
      <header
        className="mx-auto flex w-full max-w-[56rem] items-center justify-between gap-4 px-4 pt-6 pb-5 sm:pt-10"
        data-print="hide"
      >
        <div className="flex min-w-0 flex-col gap-1">
          <Eyebrow tone="desk">Home printer · fresh pages</Eyebrow>
          <button
            type="button"
            onClick={goHome}
            aria-label="Back to the start"
            className="rounded-sm text-left transition-colors duration-150 hover:text-accent"
          >
            <h1 className="font-display text-[clamp(2.5rem,9vw,4.5rem)] text-on-desk hover:text-accent">
              Scribble Factory
            </h1>
          </button>
        </div>
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="Settings"
          className="flex size-11 shrink-0 items-center justify-center rounded-full border-2 border-on-desk-soft/35 text-on-desk transition-colors duration-150 hover:border-accent hover:text-accent"
        >
          <Icon name="sliders" className="size-5" />
        </button>
      </header>

      <div className="mx-auto w-full max-w-[56rem] px-4 pb-4" data-print="hide">
        <CrayonStrip />
      </div>

      <main className="mx-auto w-full max-w-[56rem] flex-1 px-4 pb-10">
        <div className="sheet p-5 sm:p-8" data-print="sheet">
          {configLoading ? (
            <p className="py-10 text-center text-ink-soft">Opening the workshop…</p>
          ) : configError ? (
            <ErrorNote message={configError} onRetry={reloadConfig} retryLabel="Reload" />
          ) : !config ? null : !anyProviderReady ? (
            <div className="flex flex-col gap-4 py-4">
              <h2 className="font-display text-2xl text-ink">No drawing service is set up yet</h2>
              <p className="text-ink-soft">
                Add at least one API key to <code className="font-micro">.env</code> in the project
                root, then restart the server:
              </p>
              <ul className="flex flex-col gap-1">
                {config.imageProviders.map((provider) => (
                  <li key={provider.id} className="font-micro text-sm text-ink">
                    {provider.envVar}
                    <span className="text-ink-faint"> — {provider.label}</span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={reloadConfig}
                className="self-start rounded-sm border-2 border-accent-deep px-4 py-2 font-display font-bold text-accent-deep transition-colors duration-150 hover:bg-accent-deep hover:text-white"
              >
                Check again
              </button>
            </div>
          ) : view === 'result' && current ? (
            <ResultSheet
              page={current}
              onAgain={handleAgain}
              onToggleFavorite={() => {
                gallery.toggleFavorite(current);
                setCurrent({ ...current, favorite: !current.favorite });
              }}
              onDelete={handleDeleteCurrent}
              homePrinter={homePrinter}
            />
          ) : (
            <div className="flex flex-col gap-5">
              {notice ? (
                <ErrorNote message={notice} onDismiss={() => setNotice(undefined)} />
              ) : null}
              {jobs.active.length > 0 ? (
                <DrawingMachine subject={jobs.active[0]!.subject} />
              ) : null}
              <QueuePanel
                jobs={jobs.jobs}
                now={now}
                onOpen={(job) => {
                  if (job.page) handleOpen(job.page);
                }}
                onStop={handleStopJob}
                onDismiss={jobs.dismiss}
                onClearFinished={jobs.clearFinished}
              />
              <ComposeForm
                config={config}
                settings={settings}
                subject={subject}
                onSubjectChange={setSubject}
                onSettingsChange={update}
                onSubmit={handleGenerate}
                voice={voice}
                voiceAvailable={voiceAvailable}
                busy={false}
                canGenerate={Boolean(activeProvider?.configured)}
              />
            </div>
          )}
        </div>
      </main>

      <Gallery
        pages={gallery.pages}
        error={gallery.error}
        loading={gallery.loading}
        onOpen={handleOpen}
        onToggleFavorite={gallery.toggleFavorite}
        onReload={gallery.reload}
      />

      <footer className="mx-auto w-full max-w-[56rem] px-4 pb-8 text-center" data-print="hide">
        <button
          type="button"
          onClick={gallery.reload}
          className="inline-flex items-center gap-1.5 text-sm text-on-desk-soft underline decoration-dotted underline-offset-4 transition-colors duration-150 hover:text-accent"
        >
          <Icon name="refresh" className="size-4" />
          Refresh the pile
        </button>
      </footer>

      {config ? (
        <SettingsSheet
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          config={config}
          settings={effectiveSettings}
          onChange={update}
          onModelChange={setModelFor}
          usage={usage}
          voiceBlockedReason={voiceBlockedReason}
        />
      ) : null}
    </div>
  );
}
