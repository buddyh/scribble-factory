import { useCallback, useEffect, useRef, useState } from 'react';

import { AbortedError, describeError, transcribe } from '../api/client.ts';
import type { TranscriptionProviderId } from '../api/types.ts';

export type VoiceStatus = 'idle' | 'requesting' | 'recording' | 'transcribing';

/** Safari only offers mp4; everything else prefers webm/opus. */
const PREFERRED_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

/**
 * Hard stop for a recording. Without it, a tab left open with the mic on would
 * hold the microphone indefinitely and then upload a very long clip.
 */
const MAX_RECORDING_MS = 30_000;

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return PREFERRED_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

export function isVoiceSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof MediaRecorder !== 'undefined'
  );
}

/**
 * Why the microphone is missing, in a sentence, or undefined if it is fine.
 *
 * Browsers only expose `getUserMedia` in a secure context, so over plain http on
 * the home network `navigator.mediaDevices` is simply undefined and the mic
 * button disappears. Without this the app looks broken rather than constrained.
 */
export function voiceUnavailableReason(): string | undefined {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Your browser only allows the microphone over a secure (https) connection. Typing still works — open the https address to talk to it.';
  }
  if (!isVoiceSupported()) {
    return 'This browser will not let me use the microphone.';
  }
  return undefined;
}

export interface VoiceCapture {
  status: VoiceStatus;
  error: string | undefined;
  /** 0-1 microphone loudness, for the recording animation. */
  level: number;
  start: () => void;
  stop: () => void;
  cancel: () => void;
  clearError: () => void;
}

/**
 * Records a short clip and hands the transcript back through `onTranscript`.
 * The microphone is released on every exit path — stop, cancel, error, unmount —
 * and a single in-flight recording is enforced by the status check in `start`.
 */
export function useVoiceCapture(
  provider: TranscriptionProviderId,
  onTranscript: (text: string) => void,
): VoiceCapture {
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [error, setError] = useState<string>();
  const [level, setLevel] = useState(0);

  const recorderRef = useRef<MediaRecorder>(null);
  const streamRef = useRef<MediaStream>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioContextRef = useRef<AudioContext>(null);
  const frameRef = useRef<number>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>(null);
  /** Aborts the transcription upload, which outlives the media teardown. */
  const uploadRef = useRef<AbortController>(null);
  const cancelledRef = useRef(false);
  /** Latest callback, so the recorder's stop handler never closes over a stale one. */
  const onTranscriptRef = useRef(onTranscript);
  const providerRef = useRef(provider);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
    providerRef.current = provider;
  }, [onTranscript, provider]);

  const teardown = useCallback(() => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    void audioContextRef.current?.close().catch(() => {});
    audioContextRef.current = null;
    recorderRef.current = null;
    setLevel(0);
  }, []);

  const abortUpload = useCallback(() => {
    uploadRef.current?.abort();
    uploadRef.current = null;
  }, []);

  // On unmount, release the microphone AND stop any transcription still in
  // flight, so a paid upload cannot outlive the component that started it.
  useEffect(
    () => () => {
      teardown();
      abortUpload();
    },
    [abortUpload, teardown],
  );

  const start = useCallback(() => {
    if (status !== 'idle') return;
    if (!isVoiceSupported()) {
      setError('This browser will not let me use the microphone.');
      return;
    }
    const mimeType = pickMimeType();
    if (!mimeType) {
      setError('This browser cannot record audio I can send.');
      return;
    }

    cancelledRef.current = false;
    setError(undefined);
    setStatus('requesting');

    navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      .then((stream) => {
        streamRef.current = stream;
        chunksRef.current = [];

        const recorder = new MediaRecorder(stream, { mimeType });
        recorderRef.current = recorder;

        recorder.addEventListener('dataavailable', (event) => {
          if (event.data.size > 0) chunksRef.current.push(event.data);
        });

        recorder.addEventListener('stop', () => {
          const chunks = chunksRef.current;
          chunksRef.current = [];
          teardown();

          if (cancelledRef.current) {
            setStatus('idle');
            return;
          }

          const blob = new Blob(chunks, { type: mimeType });
          if (blob.size < 1024) {
            setStatus('idle');
            setError("I didn't hear anything. Hold it a little longer.");
            return;
          }

          setStatus('transcribing');
          const upload = new AbortController();
          uploadRef.current = upload;
          transcribe(blob, providerRef.current, upload.signal)
            .then((result) => {
              // No retry: an empty or failed transcript stops here and the user
              // can speak again or type.
              if (result.text.trim() === '') {
                setError("I couldn't make out any words. Try again?");
                return;
              }
              onTranscriptRef.current(result.text.trim());
            })
            .catch((cause: unknown) => {
              // A deliberate cancel is not a failure worth showing.
              if (cause instanceof AbortedError || upload.signal.aborted) return;
              setError(describeError(cause));
            })
            .finally(() => {
              if (uploadRef.current === upload) uploadRef.current = null;
              setStatus('idle');
            });
        });

        // Live loudness for the recording ring.
        try {
          const context = new AudioContext();
          audioContextRef.current = context;
          const analyser = context.createAnalyser();
          analyser.fftSize = 512;
          context.createMediaStreamSource(stream).connect(analyser);
          const samples = new Uint8Array(analyser.frequencyBinCount);

          const tick = (): void => {
            analyser.getByteTimeDomainData(samples);
            let peak = 0;
            for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128));
            setLevel(Math.min(1, peak / 70));
            frameRef.current = requestAnimationFrame(tick);
          };
          frameRef.current = requestAnimationFrame(tick);
        } catch {
          // A missing AudioContext costs the animation only, not the recording.
        }

        recorder.start();
        setStatus('recording');
        timeoutRef.current = setTimeout(() => {
          if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
        }, MAX_RECORDING_MS);
      })
      .catch((cause: unknown) => {
        teardown();
        setStatus('idle');
        setError(
          cause instanceof DOMException && cause.name === 'NotAllowedError'
            ? 'I need permission to use the microphone.'
            : describeError(cause),
        );
      });
  }, [status, teardown]);

  const stop = useCallback(() => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }, []);

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.stop();
    } else {
      // Already past recording: the thing to stop is the upload.
      abortUpload();
      teardown();
      setStatus('idle');
    }
  }, [abortUpload, teardown]);

  const clearError = useCallback(() => setError(undefined), []);

  return { status, error, level, start, stop, cancel, clearError };
}
