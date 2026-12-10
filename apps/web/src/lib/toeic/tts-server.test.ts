import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthError } from "@/lib/firebase/admin";
import {
  DEFAULT_GEMINI_TTS_MODEL,
  TtsServiceError,
  handleTtsRequest,
  parseScriptToSpeechTurns,
  resolveGeminiTtsModel,
  synthesizeToeicSpeechWithGemini,
  wrapPcm16MonoToWav,
} from "./tts-server";
import {
  maxDuration as ttsMaxDuration,
  runtime as ttsRuntime,
} from "@/app/api/toeic/tts/route";

const BANNED_JARGON_REGEX = /\b(gemini|tts|pcm|wav|model|api|vercel|blob)\b/i;

function makeAuthDeps() {
  return {
    verifyRequest: async () => ({
      uid: "u1",
      email: "minh@gmail.com",
      isOwner: true,
    }),
  };
}

describe("tts-server configuration & route metadata", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("defaults to gemini-3.8-flash-lite-tts and honors GEMINI_TTS_MODEL override", () => {
    expect(DEFAULT_GEMINI_TTS_MODEL).toBe("gemini-3.8-flash-lite-tts");
    vi.stubEnv("GEMINI_TTS_MODEL", "");
    expect(resolveGeminiTtsModel()).toBe("gemini-3.8-flash-lite-tts");

    vi.stubEnv("GEMINI_TTS_MODEL", "  gemini-3.8-flash-tts  ");
    expect(resolveGeminiTtsModel()).toBe("gemini-3.8-flash-tts");
  });

  it("exports nodejs runtime and 60s maxDuration on /api/toeic/tts route", () => {
    expect(ttsRuntime).toBe("nodejs");
    expect(ttsMaxDuration).toBe(60);
  });
});

describe("parseScriptToSpeechTurns", () => {
  it("strips multi-speaker prefixes from verbatim text and maps 2 speakers into speech_metadata + speakers", () => {
    const script = [
      "Sophie: Have you finished reviewing the Q3 budget report?",
      "Daniel: Yes, I emailed the updated numbers before noon.",
      "Sophie: Perfect, let's meet in Room 4B at two o'clock.",
    ].join("\n");

    const parsed = parseScriptToSpeechTurns(script, "UK");

    expect(parsed.input).toHaveLength(3);
    expect(parsed.input[0]).toEqual({
      type: "text",
      text: "Have you finished reviewing the Q3 budget report?",
      annotations: [
        {
          type: "speech_metadata",
          speaker: "Speaker1",
          style: expect.stringContaining("British"),
        },
      ],
    });
    expect(parsed.input[1]).toEqual({
      type: "text",
      text: "Yes, I emailed the updated numbers before noon.",
      annotations: [
        {
          type: "speech_metadata",
          speaker: "Speaker2",
          style: expect.stringContaining("British"),
        },
      ],
    });
    expect(parsed.input[2].text).toBe(
      "Perfect, let's meet in Room 4B at two o'clock."
    );
    expect(parsed.input[2].annotations[0]?.speaker).toBe("Speaker1");

    for (const turn of parsed.input) {
      expect(turn.text).not.toMatch(/^(Sophie|Daniel):/i);
      expect(turn.annotations).toHaveLength(1);
      expect(turn.annotations[0]?.type).toBe("speech_metadata");
    }

    expect(parsed.speakers).toHaveLength(2);
    expect(parsed.speakers[0].speaker).toBe("Speaker1");
    expect(parsed.speakers[1].speaker).toBe("Speaker2");
    expect(parsed.speakers[0].language).toBe("en-GB");
    expect(parsed.speakers[1].language).toBe("en-GB");
    expect(parsed.speakers[0].voice).not.toBe(parsed.speakers[1].voice);
  });

  it("preserves leading unlabeled intro lines before multi-speaker turns without discarding text", () => {
    const script = [
      "Listen to the following conversation.",
      "Questions 1 through 3 refer to this dialogue.",
      "Sophie: Have you seen the updated shipping schedule?",
      "Daniel: Yes, it arrived in my inbox ten minutes ago.",
    ].join("\n");

    const parsed = parseScriptToSpeechTurns(script, "US");

    expect(parsed.input).toHaveLength(3);
    expect(parsed.input[0]).toEqual({
      type: "text",
      text: "Listen to the following conversation. Questions 1 through 3 refer to this dialogue.",
      annotations: [
        {
          type: "speech_metadata",
          speaker: "Speaker1",
          style: expect.stringContaining("American"),
        },
      ],
    });
    expect(parsed.input[1]).toEqual({
      type: "text",
      text: "Have you seen the updated shipping schedule?",
      annotations: [
        {
          type: "speech_metadata",
          speaker: "Speaker1",
          style: expect.stringContaining("American"),
        },
      ],
    });
    expect(parsed.input[2]).toEqual({
      type: "text",
      text: "Yes, it arrived in my inbox ten minutes ago.",
      annotations: [
        {
          type: "speech_metadata",
          speaker: "Speaker2",
          style: expect.stringContaining("American"),
        },
      ],
    });
    expect(parsed.speakers).toHaveLength(2);
    expect(parsed.speakers.map((s) => s.speaker)).toEqual([
      "Speaker1",
      "Speaker2",
    ]);
  });

  it("handles single-narrator scripts without multi-speaker keys and with zero prompt instructions inside text", () => {
    const plain =
      "Good morning, everyone. The shuttle bus leaves at 3:30 PM from Gate B.";
    const parsedPlain = parseScriptToSpeechTurns(plain, "AU");

    expect(parsedPlain.input).toHaveLength(1);
    expect(parsedPlain.input[0]).toEqual({
      type: "text",
      text: plain,
      annotations: [
        {
          type: "speech_metadata",
          style: expect.stringContaining("Australian"),
        },
      ],
    });
    expect(parsedPlain.speakers).toHaveLength(1);
    expect(parsedPlain.speakers[0].speaker).toBeUndefined();
    expect(parsedPlain.speakers[0].language).toBe("en-AU");

    const singleLabel =
      "Speaker: Has the quarterly sales report been sent to the regional director yet?";
    const parsedLabeled = parseScriptToSpeechTurns(singleLabel, "CA");
    expect(parsedLabeled.input).toHaveLength(1);
    expect(parsedLabeled.input[0].text).toBe(
      "Has the quarterly sales report been sent to the regional director yet?"
    );
    expect(parsedLabeled.input[0].annotations[0]?.speaker).toBeUndefined();
    expect(parsedLabeled.speakers[0].speaker).toBeUndefined();
    expect(parsedLabeled.speakers[0].language).toBe("en-CA");
  });
});

describe("wrapPcm16MonoToWav", () => {
  it("prepends a valid 44-byte RIFF PCM16 mono WAV header", () => {
    const pcm = Buffer.from([0x01, 0x02, 0x03, 0x04, 0x05, 0x06]);
    const wav = wrapPcm16MonoToWav(pcm, 24000);

    expect(wav.byteLength).toBe(44 + pcm.byteLength);
    expect(wav.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(wav.readUInt32LE(4)).toBe(36 + pcm.byteLength);
    expect(wav.subarray(8, 12).toString("ascii")).toBe("WAVE");
    expect(wav.subarray(12, 16).toString("ascii")).toBe("fmt ");
    expect(wav.readUInt32LE(16)).toBe(16);
    expect(wav.readUInt16LE(20)).toBe(1);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(wav.readUInt32LE(28)).toBe(48000);
    expect(wav.readUInt16LE(32)).toBe(2);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.subarray(36, 40).toString("ascii")).toBe("data");
    expect(wav.readUInt32LE(40)).toBe(pcm.byteLength);
    expect(wav.subarray(44)).toEqual(pcm);
  });
});

describe("synthesizeToeicSpeechWithGemini & handleTtsRequest", () => {
  it("calls Gemini 3.8 Interactions API with speech_config and passes through audio/wav directly", async () => {
    const wavBytes = wrapPcm16MonoToWav(Buffer.from([10, 20, 30, 40]), 24000);
    const createInteraction = vi.fn(async () => ({
      output_audio: {
        type: "audio" as const,
        mime_type: "audio/wav",
        data: wavBytes.toString("base64"),
      },
    }));

    const result = await synthesizeToeicSpeechWithGemini(
      "Sophie: Ready?\nDaniel: Almost done.",
      "US",
      { createInteraction }
    );

    expect(createInteraction).toHaveBeenCalledTimes(1);
    expect(createInteraction).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "gemini-3.8-flash-lite-tts",
        store: false,
        response_format: { type: "audio", mime_type: "audio/wav" },
        generation_config: {
          speech_config: {
            speakers: expect.arrayContaining([
              expect.objectContaining({ speaker: "Speaker1", language: "en-US" }),
              expect.objectContaining({ speaker: "Speaker2", language: "en-US" }),
            ]),
          },
        },
      })
    );
    expect(result.mimeType).toBe("audio/wav");
    expect(Buffer.from(result.audioBytes)).toEqual(wavBytes);
  });

  it("wraps headerless audio/l16;rate=24000 fallback from steps into RIFF WAV", async () => {
    const rawPcm = Buffer.from([0x11, 0x22, 0x33, 0x44]);
    const createInteraction = vi.fn(async () => ({
      steps: [
        {
          type: "model_output",
          content: [
            {
              type: "audio",
              mime_type: "audio/l16;rate=24000",
              data: rawPcm.toString("base64"),
            },
          ],
        },
      ],
    }));

    const result = await synthesizeToeicSpeechWithGemini(
      "Please enter through the east lobby.",
      "UK",
      { createInteraction }
    );

    expect(result.mimeType).toBe("audio/wav");
    const outBuf = Buffer.from(result.audioBytes);
    expect(outBuf.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(outBuf.readUInt32LE(24)).toBe(24000);
    expect(outBuf.subarray(44)).toEqual(rawPcm);

    // Passes through audio/mpeg directly without wrapping WAV header
    const mp3Bytes = Buffer.from([0x49, 0x44, 0x33, 0x03]);
    const mp3Res = await synthesizeToeicSpeechWithGemini(
      "Gate 5 is now open for boarding.",
      "US",
      {
        createInteraction: async () => ({
          output_audio: {
            type: "audio",
            mime_type: "audio/mpeg",
            data: mp3Bytes.toString("base64"),
          },
        }),
      }
    );
    expect(mp3Res.mimeType).toBe("audio/mpeg");
    expect(Buffer.from(mp3Res.audioBytes)).toEqual(mp3Bytes);

    // Wraps audio/pcm;rate=16000 with 16000 Hz header
    const pcm16kRes = await synthesizeToeicSpeechWithGemini(
      "Please check your boarding pass.",
      "CA",
      {
        createInteraction: async () => ({
          output_audio: {
            type: "audio",
            mime_type: "audio/pcm;rate=16000",
            data: rawPcm.toString("base64"),
          },
        }),
      }
    );
    expect(pcm16kRes.mimeType).toBe("audio/wav");
    expect(Buffer.from(pcm16kRes.audioBytes).readUInt32LE(24)).toBe(16000);
  });

  it("enforces auth, validation, Cache-Control: no-store, and jargon-free Vietnamese errors in handleTtsRequest", async () => {
    const unauthRes = await handleTtsRequest(
      new Request("http://localhost/api/toeic/tts", {
        method: "POST",
        body: JSON.stringify({ text: "Hello world", accent: "US" }),
      }),
      {
        verifyRequest: async () => {
          throw new AuthError("Missing token", 401, "UNAUTHORIZED");
        },
      }
    );
    expect(unauthRes.status).toBe(401);

    const invalidAccRes = await handleTtsRequest(
      new Request("http://localhost/api/toeic/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Hello world", accent: "FR" }),
      }),
      makeAuthDeps()
    );
    expect(invalidAccRes.status).toBe(400);
    const invalidJson = (await invalidAccRes.json()) as { error: string };
    expect(invalidJson.error).not.toMatch(BANNED_JARGON_REGEX);

    const shortTextRes = await handleTtsRequest(
      new Request("http://localhost/api/toeic/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "a", accent: "US" }),
      }),
      makeAuthDeps()
    );
    expect(shortTextRes.status).toBe(400);
    const shortJson = (await shortTextRes.json()) as { error: string };
    expect(shortJson.error).not.toMatch(BANNED_JARGON_REGEX);

    const rateLimitRes = await handleTtsRequest(
      new Request("http://localhost/api/toeic/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "Good morning, passengers on flight 402.",
          accent: "UK",
        }),
      }),
      {
        ...makeAuthDeps(),
        createInteraction: async () => {
          const err = new Error("RESOURCE_EXHAUSTED 429") as Error & {
            status?: number;
          };
          err.status = 429;
          throw err;
        },
      }
    );
    expect(rateLimitRes.status).toBe(429);
    const rateJson = (await rateLimitRes.json()) as { error: string };
    expect(rateJson.error).not.toMatch(BANNED_JARGON_REGEX);

    const upstreamErrRes = await handleTtsRequest(
      new Request("http://localhost/api/toeic/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "Good morning, passengers on flight 402.",
          accent: "AU",
        }),
      }),
      {
        ...makeAuthDeps(),
        createInteraction: async () => {
          throw new TtsServiceError("Upstream unavailable", 503, "TTS_FAILED");
        },
      }
    );
    expect(upstreamErrRes.status).toBe(503);

    const failServiceRes = await handleTtsRequest(
      new Request("http://localhost/api/toeic/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "Good morning, passengers on flight 402.",
          accent: "AU",
        }),
      }),
      {
        ...makeAuthDeps(),
        createInteraction: async () => {
          throw new Error("Socket hang up");
        },
      }
    );
    expect(failServiceRes.status).toBe(503);
    const failJson = (await failServiceRes.json()) as { error: string };
    expect(failJson.error).not.toMatch(BANNED_JARGON_REGEX);

    const wavBytes = wrapPcm16MonoToWav(Buffer.from([1, 2, 3, 4]), 24000);
    const okRes = await handleTtsRequest(
      new Request("http://localhost/api/toeic/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "Good morning, passengers on flight 402.",
          accent: "AU",
        }),
      }),
      {
        ...makeAuthDeps(),
        createInteraction: async () => ({
          output_audio: {
            type: "audio",
            mime_type: "audio/wav",
            data: wavBytes.toString("base64"),
          },
        }),
      }
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Cache-Control")).toBe("no-store");
    expect(okRes.headers.get("X-Toeic-Accent")).toBe("AU");
    expect(okRes.headers.get("Content-Type")).toBe("audio/wav");
    const returnedBuf = Buffer.from(await okRes.arrayBuffer());
    expect(returnedBuf).toEqual(wavBytes);
  });
});
