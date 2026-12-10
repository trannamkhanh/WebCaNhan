import type { ToeicAccent } from "@/types/domain";

export const TOEIC_ACCENTS: readonly ToeicAccent[] = ["US", "UK", "AU", "CA"];

export const ACCENT_LABELS_VI: Record<ToeicAccent, string> = {
  US: "Anh – Mỹ (US)",
  UK: "Anh – Anh (UK)",
  AU: "Anh – Úc (AU)",
  CA: "Anh – Canada (CA)",
};

export const ACCENT_SHORT_LABELS: Record<ToeicAccent, string> = {
  US: "US",
  UK: "UK",
  AU: "AU",
  CA: "CA",
};

export const ACCENT_BCP47: Record<ToeicAccent, string> = {
  US: "en-US",
  UK: "en-GB",
  AU: "en-AU",
  CA: "en-CA",
};

export interface ToeicAudioCache {
  get: (accent: ToeicAccent, text: string) => string | undefined;
  set: (accent: ToeicAccent, text: string, url: string) => void;
  delete: (accent: ToeicAccent, text: string) => void;
  revokeAll: () => void;
  size: () => number;
}

export type SynthesizeSpeechOutcome =
  | { mode: "audio_url"; url: string; fromCache: boolean }
  | { mode: "web_speech"; lang: string; fallbackReasonVi?: string }
  | { mode: "aborted" };

function buildCacheKey(accent: ToeicAccent, text: string): string {
  return `${accent}:${text.trim()}`;
}

function safeRevokeObjectUrl(url: string): void {
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore cleanup errors on non-browser test environments
    }
  }
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) {
    return true;
  }
  if (
    typeof err === "object" &&
    err !== null &&
    (err as { name?: unknown }).name === "AbortError"
  ) {
    return true;
  }
  return false;
}

/**
 * Creates a session-scoped in-memory object URL cache for synthesized listening audio.
 */
export function createToeicAudioCache(): ToeicAudioCache {
  const store = new Map<string, string>();

  return {
    get(accent, text) {
      return store.get(buildCacheKey(accent, text));
    },
    set(accent, text, url) {
      const key = buildCacheKey(accent, text);
      const previous = store.get(key);
      if (previous && previous !== url) {
        safeRevokeObjectUrl(previous);
      }
      store.set(key, url);
    },
    delete(accent, text) {
      const key = buildCacheKey(accent, text);
      const previous = store.get(key);
      if (previous) {
        safeRevokeObjectUrl(previous);
      }
      store.delete(key);
    },
    revokeAll() {
      for (const url of store.values()) {
        safeRevokeObjectUrl(url);
      }
      store.clear();
    },
    size() {
      return store.size;
    },
  };
}

/**
 * Resolves neural listening audio from session cache or /api/toeic/tts, degrading
 * gracefully to browser speech on Demo Mode, rate limits, or network errors.
 */
export async function synthesizeOrFallbackSpeech(params: {
  text: string;
  accent: ToeicAccent;
  isDemoMode: boolean;
  getIdToken?: () => Promise<string>;
  cache: ToeicAudioCache;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<SynthesizeSpeechOutcome> {
  const {
    text,
    accent,
    isDemoMode,
    getIdToken,
    cache,
    signal,
    fetchImpl = fetch,
  } = params;

  if (signal?.aborted) {
    return { mode: "aborted" };
  }

  const normalizedText = text.trim();
  const lang = ACCENT_BCP47[accent];

  if (normalizedText.length < 2) {
    return { mode: "web_speech", lang };
  }

  const cachedUrl = cache.get(accent, normalizedText);
  if (cachedUrl) {
    return { mode: "audio_url", url: cachedUrl, fromCache: true };
  }

  if (isDemoMode || !getIdToken) {
    return { mode: "web_speech", lang };
  }

  if (normalizedText.length > 1500) {
    return {
      mode: "web_speech",
      lang,
      fallbackReasonVi: "Đoạn thoại dài nên dùng giọng trình duyệt dự phòng.",
    };
  }

  let token = "";
  try {
    token = (await getIdToken()).trim();
  } catch (err) {
    if (isAbortError(err, signal)) {
      return { mode: "aborted" };
    }
    return {
      mode: "web_speech",
      lang,
      fallbackReasonVi: "Đang dùng giọng trình duyệt dự phòng.",
    };
  }

  if (signal?.aborted) {
    return { mode: "aborted" };
  }
  if (!token) {
    return {
      mode: "web_speech",
      lang,
      fallbackReasonVi: "Đang dùng giọng trình duyệt dự phòng.",
    };
  }

  let response: Response;
  try {
    response = await fetchImpl("/api/toeic/tts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ text: normalizedText, accent }),
      signal,
    });
  } catch (err) {
    if (isAbortError(err, signal)) {
      return { mode: "aborted" };
    }
    return {
      mode: "web_speech",
      lang,
      fallbackReasonVi:
        "Không thể tải giọng đọc trực tuyến, đang dùng giọng trình duyệt dự phòng.",
    };
  }

  if (signal?.aborted) {
    return { mode: "aborted" };
  }

  if (!response.ok) {
    const fallbackReasonVi =
      response.status === 429
        ? "Giọng đọc trực tuyến đang tạm bận, đã chuyển sang giọng trình duyệt dự phòng."
        : "Đang dùng giọng trình duyệt dự phòng.";
    return { mode: "web_speech", lang, fallbackReasonVi };
  }

  const contentType = response.headers?.get("content-type")?.trim() ?? "";
  if (contentType && !contentType.toLowerCase().startsWith("audio/")) {
    return {
      mode: "web_speech",
      lang,
      fallbackReasonVi: "Đang dùng giọng trình duyệt dự phòng.",
    };
  }

  let audioBlob: Blob;
  try {
    audioBlob = await response.blob();
  } catch (err) {
    if (isAbortError(err, signal)) {
      return { mode: "aborted" };
    }
    return {
      mode: "web_speech",
      lang,
      fallbackReasonVi: "Đang dùng giọng trình duyệt dự phòng.",
    };
  }

  if (signal?.aborted) {
    return { mode: "aborted" };
  }

  if (!audioBlob || audioBlob.size === 0 || typeof URL?.createObjectURL !== "function") {
    return {
      mode: "web_speech",
      lang,
      fallbackReasonVi: "Đang dùng giọng trình duyệt dự phòng.",
    };
  }

  const objectUrl = URL.createObjectURL(audioBlob);
  cache.set(accent, normalizedText, objectUrl);
  return { mode: "audio_url", url: objectUrl, fromCache: false };
}

/**
 * Plays TOEIC listening text through the browser's Web Speech synthesis fallback
 * with regional BCP-47 voice matching and returns a cancel cleanup callback.
 */
export function speakWithWebSpeechFallback(
  text: string,
  accent: ToeicAccent,
  rate = 0.95,
  callbacks?: { onEnd?: () => void; onError?: (msg: string) => void }
): () => void {
  if (
    typeof window === "undefined" ||
    !("speechSynthesis" in window) ||
    !window.speechSynthesis ||
    typeof window.speechSynthesis.speak !== "function" ||
    typeof SpeechSynthesisUtterance !== "function"
  ) {
    callbacks?.onError?.(
      "Trình duyệt chưa hỗ trợ đọc giọng nói tự động. Bạn có thể xem lời thoại bên dưới."
    );
    return () => {};
  }

  let cancelled = false;
  const synth = window.speechSynthesis;
  const targetLang = ACCENT_BCP47[accent];
  const lowerLang = targetLang.toLowerCase();

  try {
    synth.cancel?.();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = targetLang;
    utterance.rate = Number.isFinite(rate)
      ? Math.max(0.5, Math.min(2, rate))
      : 0.95;

    const normalizeVoiceLang = (raw: string | undefined): string =>
      (raw ?? "").trim().toLowerCase().replace(/_/g, "-");
    const voices = typeof synth.getVoices === "function" ? synth.getVoices() : [];
    const matchedVoice =
      voices.find((v) => normalizeVoiceLang(v.lang) === lowerLang) ??
      voices.find((v) => normalizeVoiceLang(v.lang).startsWith(lowerLang)) ??
      voices.find((v) => normalizeVoiceLang(v.lang).startsWith("en"));

    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    utterance.onend = () => {
      if (!cancelled) {
        callbacks?.onEnd?.();
      }
    };

    utterance.onerror = (event) => {
      if (cancelled) {
        return;
      }
      const errorCode = (event as SpeechSynthesisErrorEvent | undefined)?.error;
      if (errorCode === "canceled" || errorCode === "interrupted") {
        return;
      }
      callbacks?.onError?.(
        "Không thể phát giọng nói trên trình duyệt này. Bạn có thể xem lời thoại bên dưới."
      );
    };

    synth.speak(utterance);
  } catch {
    if (!cancelled) {
      callbacks?.onError?.(
        "Không thể phát giọng nói trên trình duyệt này. Bạn có thể xem lời thoại bên dưới."
      );
    }
  }

  return () => {
    cancelled = true;
    try {
      window.speechSynthesis?.cancel?.();
    } catch {
      // Ignore cleanup errors on teardown
    }
  };
}
