import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCENT_BCP47,
  ACCENT_LABELS_VI,
  ACCENT_SHORT_LABELS,
  TOEIC_ACCENTS,
  createToeicAudioCache,
  speakWithWebSpeechFallback,
  synthesizeOrFallbackSpeech,
} from "./tts-client";

const BANNED_JARGON_REGEX = /\b(gemini|tts|pcm|wav|model|api|vercel|blob)\b/i;

describe("tts-client metadata & audio cache", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    let seq = 0;
    URL.createObjectURL = vi.fn(() => `blob:nook-audio-${++seq}`);
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it("defines 4 TOEIC accents and exact BCP-47 fallback codes", () => {
    expect(TOEIC_ACCENTS).toEqual(["US", "UK", "AU", "CA"]);
    expect(ACCENT_BCP47).toEqual({
      US: "en-US",
      UK: "en-GB",
      AU: "en-AU",
      CA: "en-CA",
    });
    expect(Object.keys(ACCENT_LABELS_VI)).toHaveLength(4);
    expect(Object.keys(ACCENT_SHORT_LABELS)).toHaveLength(4);
  });

  it("caches blob URLs in memory and revokes every URL on revokeAll()", () => {
    const cache = createToeicAudioCache();
    expect(cache.size()).toBe(0);

    cache.set("US", "First sentence.", "blob:url-1");
    cache.set("UK", "Second sentence.", "blob:url-2");
    expect(cache.size()).toBe(2);
    expect(cache.get("US", "First sentence.")).toBe("blob:url-1");
    expect(cache.get("AU", "First sentence.")).toBeUndefined();

    cache.revokeAll();
    expect(cache.size()).toBe(0);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:url-1");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:url-2");
  });

  it("returns cached Blob URL on hit without invoking fetch, and caches newly fetched audio", async () => {
    const cache = createToeicAudioCache();
    const fetchImpl = vi.fn(async () => {
      return new Response(new Blob(["RIFFmock"], { type: "audio/wav" }), {
        status: 200,
        headers: { "Content-Type": "audio/wav" },
      });
    }) as unknown as typeof fetch;

    const first = await synthesizeOrFallbackSpeech({
      text: "The budget meeting starts at two.",
      accent: "UK",
      isDemoMode: false,
      getIdToken: async () => "token-123",
      cache,
      fetchImpl,
    });
    expect(first).toEqual({
      mode: "audio_url",
      url: "blob:nook-audio-1",
      fromCache: false,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const second = await synthesizeOrFallbackSpeech({
      text: "The budget meeting starts at two.",
      accent: "UK",
      isDemoMode: false,
      getIdToken: async () => "token-123",
      cache,
      fetchImpl,
    });
    expect(second).toEqual({
      mode: "audio_url",
      url: "blob:nook-audio-1",
      fromCache: true,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("skips network in Demo Mode and returns web_speech with exact BCP-47 language tag", async () => {
    const cache = createToeicAudioCache();
    const fetchImpl = vi.fn() as unknown as typeof fetch;

    for (const accent of TOEIC_ACCENTS) {
      const outcome = await synthesizeOrFallbackSpeech({
        text: "Demo listening line.",
        accent,
        isDemoMode: true,
        cache,
        fetchImpl,
      });
      expect(outcome).toEqual({
        mode: "web_speech",
        lang: ACCENT_BCP47[accent],
      });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("degrades cleanly to web_speech with jargon-free Vietnamese reason on 429, 503, and network failure", async () => {
    const cache = createToeicAudioCache();

    const rateLimitFetch = vi.fn(
      async () => new Response(JSON.stringify({ error: "busy" }), { status: 429 })
    ) as unknown as typeof fetch;
    const res429 = await synthesizeOrFallbackSpeech({
      text: "Flight 402 departs shortly.",
      accent: "AU",
      isDemoMode: false,
      getIdToken: async () => "tok",
      cache,
      fetchImpl: rateLimitFetch,
    });
    expect(res429.mode).toBe("web_speech");
    if (res429.mode === "web_speech") {
      expect(res429.lang).toBe("en-AU");
      expect(res429.fallbackReasonVi?.trim().length).toBeGreaterThan(5);
      expect(res429.fallbackReasonVi).not.toMatch(BANNED_JARGON_REGEX);
    }

    const serverErrFetch = vi.fn(
      async () => new Response(JSON.stringify({ error: "down" }), { status: 503 })
    ) as unknown as typeof fetch;
    const res503 = await synthesizeOrFallbackSpeech({
      text: "Please sign in at reception.",
      accent: "CA",
      isDemoMode: false,
      getIdToken: async () => "tok",
      cache,
      fetchImpl: serverErrFetch,
    });
    expect(res503.mode).toBe("web_speech");
    if (res503.mode === "web_speech") {
      expect(res503.lang).toBe("en-CA");
      expect(res503.fallbackReasonVi).not.toMatch(BANNED_JARGON_REGEX);
    }

    const networkErrFetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    const resNet = await synthesizeOrFallbackSpeech({
      text: "Check the invoice number.",
      accent: "US",
      isDemoMode: false,
      getIdToken: async () => "tok",
      cache,
      fetchImpl: networkErrFetch,
    });
    expect(resNet.mode).toBe("web_speech");
    if (resNet.mode === "web_speech") {
      expect(resNet.lang).toBe("en-US");
      expect(resNet.fallbackReasonVi).not.toMatch(BANNED_JARGON_REGEX);
    }
  });

  it("returns aborted (NEVER web_speech) when AbortController cancels the request", async () => {
    const cache = createToeicAudioCache();
    const controller = new AbortController();
    const abortFetch = vi.fn(async (_url, init?: RequestInit) => {
      controller.abort();
      if (init?.signal?.aborted) {
        throw new DOMException("The operation was aborted", "AbortError");
      }
      return new Response();
    }) as unknown as typeof fetch;

    const outcome = await synthesizeOrFallbackSpeech({
      text: "This request will be aborted.",
      accent: "US",
      isDemoMode: false,
      getIdToken: async () => "tok",
      cache,
      signal: controller.signal,
      fetchImpl: abortFetch,
    });
    expect(outcome).toEqual({ mode: "aborted" });
  });
});

describe("speakWithWebSpeechFallback", () => {
  const originalSpeech = Object.getOwnPropertyDescriptor(
    window,
    "speechSynthesis"
  );
  const originalUtterance = (
    globalThis as { SpeechSynthesisUtterance?: unknown }
  ).SpeechSynthesisUtterance;

  afterEach(() => {
    if (originalSpeech) {
      Object.defineProperty(window, "speechSynthesis", originalSpeech);
    } else {
      delete (window as unknown as Record<string, unknown>).speechSynthesis;
    }
    if (originalUtterance) {
      (
        globalThis as { SpeechSynthesisUtterance?: unknown }
      ).SpeechSynthesisUtterance = originalUtterance;
    } else {
      delete (globalThis as { SpeechSynthesisUtterance?: unknown })
        .SpeechSynthesisUtterance;
    }
  });

  it("sets matching BCP-47 voice and triggers callbacks & cancel cleanup", () => {
    const speakMock = vi.fn();
    const cancelMock = vi.fn();
    const captured: Array<{
      lang: string;
      rate: number;
      voice: unknown;
      onend: (() => void) | null;
      onerror: ((ev: { error?: string }) => void) | null;
    }> = [];

    class MockUtterance {
      text: string;
      lang = "";
      rate = 1;
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: ((ev: { error?: string }) => void) | null = null;
      constructor(text: string) {
        this.text = text;
        captured.push(this);
      }
    }

    const ukVoice = { lang: "en-GB", name: "Daniel" };
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak: speakMock,
        cancel: cancelMock,
        getVoices: () => [{ lang: "en-US", name: "Samantha" }, ukVoice],
      },
    });
    (
      globalThis as { SpeechSynthesisUtterance: typeof MockUtterance }
    ).SpeechSynthesisUtterance = MockUtterance;

    const onEnd = vi.fn();
    const onError = vi.fn();
    const stop = speakWithWebSpeechFallback("Mind the gap.", "UK", 0.9, {
      onEnd,
      onError,
    });

    expect(cancelMock).toHaveBeenCalledTimes(1);
    expect(speakMock).toHaveBeenCalledTimes(1);
    expect(captured[0].lang).toBe("en-GB");
    expect(captured[0].rate).toBe(0.9);
    expect(captured[0].voice).toBe(ukVoice);

    captured[0].onerror?.({ error: "interrupted" });
    expect(onError).not.toHaveBeenCalled();

    captured[0].onend?.();
    expect(onEnd).toHaveBeenCalledTimes(1);

    stop();
    expect(cancelMock).toHaveBeenCalledTimes(2);
  });

  it("normalizes underscore voice locales (e.g. en_GB -> en-gb) when matching speechSynthesis voices", () => {
    const speakMock = vi.fn();
    const cancelMock = vi.fn();
    const captured: Array<{ voice: unknown }> = [];

    class MockUtterance {
      text: string;
      lang = "";
      rate = 1;
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: ((ev: { error?: string }) => void) | null = null;
      constructor(text: string) {
        this.text = text;
        captured.push(this);
      }
    }

    const androidUkVoice = { lang: "en_GB", name: "English United Kingdom" };
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak: speakMock,
        cancel: cancelMock,
        getVoices: () => [
          { lang: "en_US", name: "English US" },
          androidUkVoice,
        ],
      },
    });
    (
      globalThis as { SpeechSynthesisUtterance: typeof MockUtterance }
    ).SpeechSynthesisUtterance = MockUtterance;

    speakWithWebSpeechFallback("Platform two.", "UK", 1);
    expect(captured[0]?.voice).toBe(androidUkVoice);
  });

  it("reports jargon-free Vietnamese error when speechSynthesis is unavailable or throws", () => {
    delete (window as unknown as Record<string, unknown>).speechSynthesis;

    const onError = vi.fn();
    const stop = speakWithWebSpeechFallback("Hello.", "US", 1, { onError });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).not.toMatch(BANNED_JARGON_REGEX);
    stop();
  });
});
