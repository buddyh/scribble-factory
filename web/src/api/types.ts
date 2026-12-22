export type ImageProviderId = 'gemini' | 'openai' | 'xai' | 'mock';
export type TranscriptionProviderId = 'openai' | 'xai';
export type DetailLevel = 'toddler' | 'kid' | 'bigkid';
export type PageStyle = 'classic' | 'cute' | 'storybook' | 'bold' | 'pattern';
export type Orientation = 'portrait' | 'landscape' | 'square';

export interface ModelOption {
  id: string;
  label: string;
  blurb: string;
}

export interface ImageProviderInfo {
  id: ImageProviderId;
  label: string;
  envVar: string;
  configured: boolean;
  defaultModel: string;
  models: ModelOption[];
}

export interface TranscriptionProviderInfo {
  id: TranscriptionProviderId;
  label: string;
  envVar: string;
  modelLabel: string;
  configured: boolean;
}

export interface Choice<T extends string> {
  id: T;
  label: string;
  hint: string;
  icon: string;
}

export interface AppConfigResponse {
  imageProviders: ImageProviderInfo[];
  transcriptionProviders: TranscriptionProviderInfo[];
  detailLevels: Choice<DetailLevel>[];
  styles: Choice<PageStyle>[];
  orientations: Choice<Orientation>[];
}

export interface ColoringPage {
  id: string;
  createdAt: string;
  subject: string;
  prompt: string;
  provider: ImageProviderId;
  model: string;
  detail: DetailLevel;
  style: PageStyle;
  orientation: Orientation;
  file: string;
  mimeType: string;
  bytes: number;
  favorite: boolean;
}

export interface GenerateRequest {
  subject: string;
  provider: ImageProviderId;
  model: string;
  detail: DetailLevel;
  style: PageStyle;
  orientation: Orientation;
}

export interface ProviderCall {
  endpoint: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

export interface ActivityEvent {
  id: string;
  at: string;
  kind: 'generate' | 'transcribe' | 'print';
  ok: boolean;
  ms: number;
  provider: string;
  model?: string;
  subject?: string;
  /** The complete composed prompt, exactly as sent. */
  prompt?: string;
  options?: Record<string, string>;
  call?: ProviderCall;
  status?: number;
  result?: string;
  error?: string;
}

export interface PrinterInfo {
  name: string;
  label: string;
  isDefault: boolean;
  ready: boolean;
  status: string;
}

export interface PrintersResponse {
  printers: PrinterInfo[];
  preferred: string | undefined;
}

export interface PrintJobResult {
  jobId: string;
  printer: string;
  label: string;
}

export interface UsageStats {
  inFlight: number;
  lastHour: number;
  lastDay: number;
  limits: { maxConcurrent: number; maxPerHour: number; maxPerDay: number };
}

/** The original file, full resolution and colour. Used for Save. */
export function imageUrlFor(page: Pick<ColoringPage, 'id'>): string {
  return `/api/pages/${encodeURIComponent(page.id)}/image`;
}

/**
 * The print-ready copy: greyscale, true white, downscaled. Used for display and
 * for printing — several times lighter, and visually identical on paper.
 */
export function printUrlFor(page: Pick<ColoringPage, 'id'>): string {
  return `/api/pages/${encodeURIComponent(page.id)}/print`;
}

/** Gallery-tile copy. Small enough that a long pile stays quick on a phone. */
export function thumbUrlFor(page: Pick<ColoringPage, 'id'>): string {
  return `/api/pages/${encodeURIComponent(page.id)}/thumb`;
}
