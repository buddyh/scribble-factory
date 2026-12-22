import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from './App.tsx';
import { fetchConfig, fetchPages, fetchPrinters, fetchUsage, generatePage } from './api/client.ts';
import type { AppConfigResponse, ColoringPage } from './api/types.ts';

vi.mock('./api/client.ts', async (original) => ({
  ...await original<typeof import('./api/client.ts')>(),
  fetchConfig: vi.fn(), fetchPages: vi.fn(), fetchPrinters: vi.fn(),
  fetchUsage: vi.fn(), generatePage: vi.fn(),
}));

const config: AppConfigResponse = {
  imageProviders: [{ id: 'gemini', label: 'Gemini', envVar: 'GEMINI_API_KEY', configured: true,
    defaultModel: 'gemini-3.1-flash-image', models: [] }],
  transcriptionProviders: [], detailLevels: [], styles: [], orientations: [],
};
const page: ColoringPage = {
  id: 'cat', subject: 'a cat', createdAt: '2026-10-11T12:00:00Z', prompt: 'line art',
  provider: 'gemini', model: 'gemini-3.1-flash-image', detail: 'kid', style: 'classic',
  orientation: 'portrait', file: 'cat.png', mimeType: 'image/png', bytes: 100, favorite: false,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(fetchConfig).mockResolvedValue(config);
  vi.mocked(fetchPages).mockResolvedValue({ pages: [] });
  vi.mocked(fetchPrinters).mockResolvedValue({ printers: [], preferred: undefined });
  vi.mocked(fetchUsage).mockResolvedValue({ inFlight: 0, lastHour: 0, lastDay: 0,
    limits: { maxConcurrent: 3, maxPerHour: 30, maxPerDay: 100 } });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(cleanup);

function draw(subject: string): void {
  fireEvent.change(screen.getByRole('textbox', { name: 'What should I draw?' }), { target: { value: subject } });
  fireEvent.click(screen.getByRole('button', { name: 'Draw it' }));
}

describe('provider choice', () => {
  it('switches to a provider that has a key when the saved one has none', async () => {
    vi.mocked(fetchConfig).mockResolvedValue({
      ...config,
      imageProviders: [
        { id: 'gemini', label: 'Gemini', envVar: 'GEMINI_API_KEY', configured: false,
          defaultModel: 'gemini-3.1-flash-image', models: [] },
        { id: 'mock', label: 'Practice drawer', envVar: 'MOCK_IMAGES', configured: true,
          defaultModel: 'mock-outline', models: [] },
      ],
    });
    vi.mocked(generatePage).mockResolvedValue({ page: { ...page, provider: 'mock' } });
    render(<App />);
    await screen.findByRole('button', { name: 'Draw it' });
    draw('a cat');
    await waitFor(() => expect(generatePage).toHaveBeenCalled());
    expect(vi.mocked(generatePage).mock.calls[0]?.[0]).toMatchObject({ provider: 'mock', model: 'mock-outline' });
    // The saved choice is not overwritten, so it returns once its key does.
    expect(JSON.parse(localStorage.getItem('scribble-factory:settings:v1') ?? '{}').provider).toBe('gemini');
  });
});

describe('compose and drawing queue', () => {
  it('accepts separate prompts, adds results to the pile, opens each result and preserves active work', async () => {
    const first = deferred<{ page: ColoringPage }>();
    const second = deferred<{ page: ColoringPage }>();
    vi.mocked(generatePage).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<App />);
    await screen.findByRole('button', { name: 'Draw it' });
    draw('a cat');
    draw('a dog');
    expect(generatePage).toHaveBeenCalledTimes(2);
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('');
    const queue = screen.getByRole('region', { name: 'Drawing queue' });
    expect(within(queue).getAllByRole('button', { name: 'Stop waiting' })).toHaveLength(2);
    await act(async () => second.resolve({ page: { ...page, id: 'dog', subject: 'a dog' } }));
    expect(within(queue).getByText(/^Ready ·/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Color them on a tablet' }).getAttribute('href')).toBe('/color');
    fireEvent.click(within(queue).getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('heading', { name: 'a dog' })).toBeTruthy();
    expect(vi.mocked(generatePage).mock.calls[0]?.[1]?.aborted).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Back to the start' }));
    expect(screen.getByRole('region', { name: 'Drawing queue' })).toBeTruthy();
    await act(async () => first.resolve({ page }));
    expect(screen.getAllByRole('button', { name: 'Open' })).toHaveLength(2);
    expect(fetchPages).toHaveBeenCalledTimes(1);
    // Initial read, two submissions and both completions; no usage polling.
    await waitFor(() => expect(fetchUsage).toHaveBeenCalledTimes(5));
    fireEvent.click(screen.getByRole('button', { name: 'Clear finished' }));
    expect(screen.queryByRole('region', { name: 'Drawing queue' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Color them on a tablet' })).toBeTruthy();
  });

  it('shows failures and the honest stop notice while leaving another request active', async () => {
    const first = deferred<{ page: ColoringPage }>();
    const second = deferred<{ page: ColoringPage }>();
    const third = deferred<{ page: ColoringPage }>();
    vi.mocked(generatePage).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);
    render(<App />);
    await screen.findByRole('button', { name: 'Draw it' });
    draw('a cat');
    draw('a dog');
    draw('a fox');
    await act(async () => first.reject(new Error('Hourly drawing limit reached')));
    const queue = screen.getByRole('region', { name: 'Drawing queue' });
    expect(within(queue).getByText(/Hourly drawing limit reached/)).toBeTruthy();
    fireEvent.click(within(queue).getAllByRole('button', { name: 'Stop waiting' })[0]!);
    expect(screen.getByText(/The drawing may still finish on the server/)).toBeTruthy();
    expect(vi.mocked(generatePage).mock.calls[1]?.[1]?.aborted).toBe(true);
    expect(vi.mocked(generatePage).mock.calls[2]?.[1]?.aborted).toBe(false);
    expect(generatePage).toHaveBeenCalledTimes(3);
    fireEvent.click(within(queue).getByRole('button', { name: 'Clear finished' }));
    expect(within(queue).getAllByRole('listitem')).toHaveLength(1);
    expect(within(queue).getByText('a fox')).toBeTruthy();
  });
});
