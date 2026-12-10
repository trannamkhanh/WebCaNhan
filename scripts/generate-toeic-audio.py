"""Build-time TOEIC MP3 generator driven by scripts/toeic-audio-manifest.json.

Run using the project-local converter venv:
  D:\\AppCaNhan\\services\\converter\\.venv\\Scripts\\python.exe scripts/generate-toeic-audio.py
"""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import edge_tts

# MPEG-2 Layer 3, 48 kbps, 24 kHz, Mono -> 144 bytes per frame (24 ms/frame)
SILENT_FRAME_BYTES = b"\xff\xf3\x64\xc4" + (b"\x00" * 140)
FRAME_DURATION_MS = 24
MIN_OUTPUT_BYTES = 5_000

BITRATE_TABLE_MPEG2_L3 = [
    0, 8000, 16000, 24000, 32000, 40000, 48000, 56000,
    64000, 80000, 96000, 112000, 128000, 144000, 160000, 0,
]
BITRATE_TABLE_MPEG1_L3 = [
    0, 32000, 40000, 48000, 56000, 64000, 80000, 96000,
    112000, 128000, 160000, 192000, 224000, 256000, 320000, 0,
]
SAMPLE_RATE_MAP = {
    3: [44100, 48000, 32000, 0],  # MPEG-1
    2: [22050, 24000, 16000, 0],  # MPEG-2
    0: [11025, 12000, 8000, 0],   # MPEG-2.5
}


def strip_id3_tags(raw: bytes) -> bytes:
    """Remove leading ID3v2 and trailing ID3v1 tags if present."""
    start = 0
    if len(raw) >= 10 and raw[:3] == b"ID3":
        size_bytes = raw[6:10]
        tag_size = (
            ((size_bytes[0] & 0x7F) << 21)
            | ((size_bytes[1] & 0x7F) << 14)
            | ((size_bytes[2] & 0x7F) << 7)
            | (size_bytes[3] & 0x7F)
        )
        start = 10 + tag_size
    end = len(raw)
    if end - start >= 128 and raw[end - 128 : end - 125] == b"TAG":
        end -= 128
    return raw[start:end]


def parse_mp3_frame_length(data: bytes, offset: int) -> int:
    """Validate an MPEG Layer III frame header at `offset` and return its byte length."""
    if offset + 4 > len(data):
        raise ValueError(f"Truncated MP3 frame header at offset {offset}")

    b0, b1, b2, _b3 = data[offset : offset + 4]
    if b0 != 0xFF or (b1 & 0xE0) != 0xE0:
        raise ValueError(
            f"Invalid MP3 sync word at offset {offset}: {data[offset:offset+4].hex()}"
        )

    version_id = (b1 >> 3) & 0x03
    layer_id = (b1 >> 1) & 0x03
    if version_id == 1 or layer_id != 1:
        raise ValueError(
            f"Unsupported MPEG version/layer at offset {offset}: v={version_id}, l={layer_id}"
        )

    bitrate_idx = (b2 >> 4) & 0x0F
    sample_idx = (b2 >> 2) & 0x03
    padding = (b2 >> 1) & 0x01

    sample_rate = SAMPLE_RATE_MAP[version_id][sample_idx]
    bitrate = (
        BITRATE_TABLE_MPEG1_L3[bitrate_idx]
        if version_id == 3
        else BITRATE_TABLE_MPEG2_L3[bitrate_idx]
    )
    if sample_rate == 0 or bitrate == 0:
        raise ValueError(f"Invalid MP3 bitrate/samplerate at offset {offset}")

    coeff = 144 if version_id == 3 else 72
    return (coeff * bitrate) // sample_rate + padding


def count_and_verify_mp3_frames(data: bytes) -> int:
    """Walk every frame in `data` and ensure clean alignment to EOF."""
    offset = 0
    frames = 0
    while offset < len(data):
        frame_len = parse_mp3_frame_length(data, offset)
        if offset + frame_len > len(data):
            raise ValueError(
                f"Incomplete trailing MP3 frame at offset {offset} (need {frame_len}, have {len(data) - offset})"
            )
        offset += frame_len
        frames += 1
    if frames == 0:
        raise ValueError("MP3 stream contains zero frames")
    return frames


async def synthesize_line(text: str, voice: str, retries: int = 3) -> bytes:
    """Synthesize a single utterance via neural TTS with retry protection."""
    last_error: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            comm = edge_tts.Communicate(text=text, voice=voice)
            chunks: list[bytes] = []
            async for chunk in comm.stream():
                if chunk.get("type") == "audio":
                    chunks.append(chunk["data"])
            raw = strip_id3_tags(b"".join(chunks))
            count_and_verify_mp3_frames(raw)
            return raw
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            if attempt < retries:
                await asyncio.sleep(0.8 * attempt)
    raise RuntimeError(f"Failed synthesizing voice={voice}: {last_error}")


async def build_clip(item: dict[str, Any], out_dir: Path) -> tuple[Path, int, int]:
    """Synthesize all speaker turns for one clip and concatenate cleanly."""
    pause_ms = int(item.get("pauseMs", 360))
    pause_frames = max(0, round(pause_ms / FRAME_DURATION_MS))
    silence = SILENT_FRAME_BYTES * pause_frames

    parts: list[bytes] = []
    lines = item["lines"]
    for idx, line in enumerate(lines):
        segment = await synthesize_line(line["text"], line["voice"])
        parts.append(segment)
        if idx < len(lines) - 1 and silence:
            parts.append(silence)

    combined = b"".join(parts)
    frame_count = count_and_verify_mp3_frames(combined)
    if len(combined) < MIN_OUTPUT_BYTES:
        raise ValueError(
            f"Generated file {item['outputFile']} too small ({len(combined)} bytes)"
        )

    dest = out_dir / item["outputFile"]
    dest.write_bytes(combined)
    return dest, len(combined), frame_count


async def main() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    manifest_path = repo_root / "scripts" / "toeic-audio-manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    out_dir = repo_root / manifest["outputDir"]
    out_dir.mkdir(parents=True, exist_ok=True)

    clips = [*manifest["drills"], *manifest["diagnostics"]]
    for item in clips:
        dest, byte_count, frame_count = await build_clip(item, out_dir)
        duration_sec = (frame_count * FRAME_DURATION_MS) / 1000.0
        print(
            f"Generated {dest.name}: {byte_count:,} bytes, "
            f"{frame_count} frames (~{duration_sec:.2f}s)"
        )


if __name__ == "__main__":
    asyncio.run(main())
