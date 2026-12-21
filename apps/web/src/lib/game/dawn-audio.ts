import type { GameSoundEvent } from "./dawn-types";

/**
 * Lightweight Web Audio procedural synth for zero-asset, $0 arcade SFX.
 */
export class DawnAudioSynth {
  private ctx: AudioContext | null = null;
  private muted = false;
  private xpPitchStep = 0;
  private lastXpTime = 0;

  setMuted(muted: boolean) {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
    delaySec = 0
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, freqEnd),
      now + durationSec
    );
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.01);
  }

  play(event: GameSoundEvent) {
    if (this.muted) return;
    switch (event) {
      case "shoot_revolver":
        this.tone(420, 110, 0.075, "triangle", 0.08);
        break;
      case "shoot_shotgun":
        this.tone(190, 52, 0.13, "sawtooth", 0.1);
        break;
      case "shoot_crossbow":
        this.tone(680, 240, 0.09, "square", 0.06);
        break;
      case "reload_start":
        this.tone(260, 320, 0.06, "sine", 0.05);
        break;
      case "reload_done":
        this.tone(520, 780, 0.08, "triangle", 0.07);
        break;
      case "hit":
        this.tone(260, 140, 0.04, "sine", 0.035);
        break;
      case "kill":
        this.tone(320, 95, 0.09, "triangle", 0.065);
        break;
      case "xp": {
        const now = performance.now();
        if (now - this.lastXpTime < 450) {
          this.xpPitchStep = Math.min(8, this.xpPitchStep + 1);
        } else {
          this.xpPitchStep = 0;
        }
        this.lastXpTime = now;
        const base = 540 * Math.pow(1.07, this.xpPitchStep);
        this.tone(base, base * 1.25, 0.06, "sine", 0.045);
        break;
      }
      case "lightning":
        this.tone(1100, 320, 0.08, "sawtooth", 0.045);
        break;
      case "hurt":
        this.tone(170, 58, 0.22, "sawtooth", 0.12);
        break;
      case "heal":
        this.tone(440, 660, 0.11, "sine", 0.07);
        this.tone(660, 880, 0.14, "sine", 0.07, 0.08);
        break;
      case "level_up":
        this.tone(440, 440, 0.12, "triangle", 0.08, 0);
        this.tone(554, 554, 0.12, "triangle", 0.08, 0.08);
        this.tone(659, 659, 0.16, "triangle", 0.08, 0.16);
        this.tone(880, 880, 0.24, "triangle", 0.09, 0.24);
        break;
      case "victory":
        this.tone(523, 523, 0.14, "triangle", 0.09, 0);
        this.tone(659, 659, 0.14, "triangle", 0.09, 0.12);
        this.tone(784, 784, 0.16, "triangle", 0.09, 0.24);
        this.tone(1046, 1046, 0.35, "triangle", 0.1, 0.36);
        break;
    }
  }

  dispose() {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
