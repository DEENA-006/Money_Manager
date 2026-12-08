import type { AppLocale } from "@/config/app";

export const SPEECH_LANG_MAP: Record<AppLocale, string> = {
  en: "en-IN",
  ta: "ta-IN",
  hi: "hi-IN",
};

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0?: SpeechRecognitionAlternativeLike;
  isFinal?: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function createSpeechRecognitionSession(params: {
  locale: AppLocale;
  onTranscript: (text: string, isFinal: boolean) => void;
  onError?: (errorCode: string) => void;
  onEnd?: () => void;
}): { start: () => boolean; stop: () => void } {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    return {
      start: () => false,
      stop: () => {},
    };
  }

  let activeInstance: SpeechRecognitionLike | null = null;

  return {
    start: () => {
      try {
        const rec = new Ctor();
        rec.lang = SPEECH_LANG_MAP[params.locale] ?? "en-IN";
        rec.interimResults = true;
        rec.continuous = false;
        rec.maxAlternatives = 1;

        rec.onresult = (event) => {
          const transcripts: string[] = [];
          let finalFlag = false;
          for (let i = 0; i < event.results.length; i += 1) {
            const item = event.results[i];
            const piece = item?.[0]?.transcript?.trim();
            if (piece) transcripts.push(piece);
            if (item?.isFinal) finalFlag = true;
          }
          const combined = transcripts.join(" ").trim();
          if (combined) {
            params.onTranscript(combined, finalFlag);
          }
        };

        rec.onerror = (ev) => {
          params.onError?.(ev.error ?? "speech_error");
        };

        rec.onend = () => {
          activeInstance = null;
          params.onEnd?.();
        };

        activeInstance = rec;
        rec.start();
        return true;
      } catch {
        activeInstance = null;
        params.onError?.("start_failed");
        return false;
      }
    },
    stop: () => {
      try {
        activeInstance?.stop();
      } catch {
        // Ignore stop errors if already ended
      }
      activeInstance = null;
    },
  };
}
