"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Crosshair,
  Gamepad2,
  Heart,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Skull,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { DawnAudioSynth } from "@/lib/game/dawn-audio";
import {
  applyUpgrade,
  createInitialWorld,
  formatCountdownMMSS,
  getWeaponConfig,
  stepWorld,
} from "@/lib/game/dawn-engine";
import { renderDawnWorld } from "@/lib/game/dawn-renderer";
import {
  getDawnPreviewUrls,
  type DawnPreviewUrls,
} from "@/lib/game/dawn-sprites";
import {
  UPGRADE_CATALOG,
  WEAPON_CATALOG,
  type DawnRecords,
  type GamePhase,
  type GameWorld,
  type SurvivalDurationMin,
  type UpgradeDefinition,
  type UpgradeId,
  type WeaponId,
} from "@/lib/game/dawn-types";

const RECORDS_STORAGE_KEY = "nook.dawn-game.records.v1";
const DURATION_OPTIONS: ReadonlyArray<{
  min: SurvivalDurationMin;
  label: string;
  sub: string;
}> = [
  { min: 5, label: "5 phút", sub: "Giải lao nhanh" },
  { min: 10, label: "10 phút", sub: "Bình minh" },
  { min: 20, label: "20 phút", sub: "Thử thách gốc" },
];

const EMPTY_RECORDS: DawnRecords = {
  bestElapsedSec: 0,
  bestKills: 0,
  bestLevel: 1,
  victories: 0,
};

interface HudSnapshot {
  phase: GamePhase;
  hp: number;
  maxHp: number;
  ammo: number;
  magazineSize: number;
  isReloading: boolean;
  level: number;
  xp: number;
  xpToNext: number;
  kills: number;
  elapsedSec: number;
  durationSec: number;
  choices: UpgradeDefinition[];
  upgradeLevels: Partial<Record<UpgradeId, number>>;
}

function readStoredRecords(): DawnRecords {
  if (typeof window === "undefined") return EMPTY_RECORDS;
  try {
    const raw = window.localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return EMPTY_RECORDS;
    const parsed = JSON.parse(raw) as Partial<DawnRecords>;
    return {
      bestElapsedSec:
        typeof parsed.bestElapsedSec === "number" &&
        Number.isFinite(parsed.bestElapsedSec)
          ? Math.max(0, parsed.bestElapsedSec)
          : 0,
      bestKills:
        typeof parsed.bestKills === "number" && Number.isFinite(parsed.bestKills)
          ? Math.max(0, Math.floor(parsed.bestKills))
          : 0,
      bestLevel:
        typeof parsed.bestLevel === "number" && Number.isFinite(parsed.bestLevel)
          ? Math.max(1, Math.floor(parsed.bestLevel))
          : 1,
      victories:
        typeof parsed.victories === "number" && Number.isFinite(parsed.victories)
          ? Math.max(0, Math.floor(parsed.victories))
          : 0,
    };
  } catch {
    return EMPTY_RECORDS;
  }
}

function writeStoredRecords(next: DawnRecords) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore private-mode storage quota errors.
  }
}

function extractHudSnapshot(world: GameWorld): HudSnapshot {
  return {
    phase: world.phase,
    hp: world.player.hp,
    maxHp: world.player.maxHp,
    ammo: world.player.ammo,
    magazineSize: world.player.magazineSize,
    isReloading: world.player.isReloading,
    level: world.player.level,
    xp: world.player.xp,
    xpToNext: world.player.xpToNext,
    kills: world.kills,
    elapsedSec: world.elapsedSec,
    durationSec: world.durationSec,
    choices: world.pendingChoices,
    upgradeLevels: { ...world.upgradeLevels },
  };
}

export function DawnGameView() {
  const [selectedWeapon, setSelectedWeapon] = useState<WeaponId>("revolver");
  const [selectedDuration, setSelectedDuration] =
    useState<SurvivalDurationMin>(5);
  const [autoFire, setAutoFire] = useState(false);
  const [muted, setMuted] = useState(false);
  const [records, setRecords] = useState<DawnRecords>(EMPTY_RECORDS);
  const [previewUrls, setPreviewUrls] = useState<DawnPreviewUrls | null>(null);
  const [touchPadActive, setTouchPadActive] = useState(false);
  const [joyKnob, setJoyKnob] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<DawnAudioSynth | null>(null);

  const initialWorldRef = useRef<GameWorld | null>(null);
  if (!initialWorldRef.current) {
    const w = createInitialWorld("revolver", 5);
    w.phase = "menu";
    initialWorldRef.current = w;
  }

  const [hud, setHud] = useState<HudSnapshot>(() =>
    extractHudSnapshot(initialWorldRef.current!)
  );

  // Live input refs (zero re-renders at 60 FPS)
  const keysRef = useRef<Set<string>>(new Set());
  const mouseRef = useRef<{
    x: number;
    y: number;
    down: boolean;
    inside: boolean;
  }>({
    x: 420,
    y: 260,
    down: false,
    inside: false,
  });
  const joyVecRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const joyOriginRef = useRef<{ x: number; y: number; pointerId: number } | null>(
    null
  );
  const manualReloadRef = useRef(false);
  const autoFireRef = useRef(autoFire);
  const recordsSavedForRunRef = useRef(false);

  useEffect(() => {
    autoFireRef.current = autoFire;
  }, [autoFire]);

  useEffect(() => {
    setRecords(readStoredRecords());
    setPreviewUrls(getDawnPreviewUrls());
    const synth = new DawnAudioSynth();
    audioRef.current = synth;
    return () => {
      synth.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    const w = initialWorldRef.current;
    if (w && w.phase === "menu") {
      w.player.weaponId = selectedWeapon;
    }
  }, [selectedWeapon]);

  useEffect(() => {
    audioRef.current?.setMuted(muted);
  }, [muted]);

  const commitRunRecords = useCallback((w: GameWorld) => {
    if (recordsSavedForRunRef.current) return;
    recordsSavedForRunRef.current = true;
    setRecords((prev) => {
      const next: DawnRecords = {
        bestElapsedSec: Math.max(prev.bestElapsedSec, Math.floor(w.elapsedSec)),
        bestKills: Math.max(prev.bestKills, w.kills),
        bestLevel: Math.max(prev.bestLevel, w.player.level),
        victories: prev.victories + (w.phase === "victory" ? 1 : 0),
      };
      writeStoredRecords(next);
      return next;
    });
  }, []);

  const syncHudFromWorld = useCallback(() => {
    const w = initialWorldRef.current;
    if (!w) return;
    setHud(extractHudSnapshot(w));
  }, []);

  const handleStartRun = useCallback(() => {
    const nextWorld = createInitialWorld(selectedWeapon, selectedDuration);
    initialWorldRef.current = nextWorld;
    recordsSavedForRunRef.current = false;
    keysRef.current.clear();
    manualReloadRef.current = false;
    setHud(extractHudSnapshot(nextWorld));
  }, [selectedWeapon, selectedDuration]);

  const handleReturnToMenu = useCallback(() => {
    const nextWorld = createInitialWorld(selectedWeapon, selectedDuration);
    nextWorld.phase = "menu";
    initialWorldRef.current = nextWorld;
    keysRef.current.clear();
    mouseRef.current.down = false;
    setHud(extractHudSnapshot(nextWorld));
  }, [selectedWeapon, selectedDuration]);

  const handleTogglePause = useCallback(() => {
    const w = initialWorldRef.current;
    if (!w) return;
    if (w.phase === "playing") {
      w.phase = "paused";
      keysRef.current.clear();
      mouseRef.current.down = false;
      syncHudFromWorld();
    } else if (w.phase === "paused") {
      w.phase = "playing";
      syncHudFromWorld();
    }
  }, [syncHudFromWorld]);

  const handlePickUpgrade = useCallback(
    (upgradeId: UpgradeId) => {
      const w = initialWorldRef.current;
      if (!w || w.phase !== "level_up") return;
      applyUpgrade(w, upgradeId);
      for (const sfx of w.soundEvents) {
        audioRef.current?.play(sfx);
      }
      w.soundEvents.length = 0;
      syncHudFromWorld();
    },
    [syncHudFromWorld]
  );

  // Keyboard controls + pause + 1/2/3 upgrade hotkeys + auto-pause on tab hide
  useEffect(() => {
    const MOVE_CODES = new Set([
      "KeyW",
      "KeyA",
      "KeyS",
      "KeyD",
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
    ]);

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      const w = initialWorldRef.current;
      if (!w) return;

      if (w.phase === "level_up") {
        if (e.key === "1" && w.pendingChoices[0]) {
          e.preventDefault();
          handlePickUpgrade(w.pendingChoices[0].id);
        } else if (e.key === "2" && w.pendingChoices[1]) {
          e.preventDefault();
          handlePickUpgrade(w.pendingChoices[1].id);
        } else if (e.key === "3" && w.pendingChoices[2]) {
          e.preventDefault();
          handlePickUpgrade(w.pendingChoices[2].id);
        }
        return;
      }

      if (e.code === "KeyP" || e.code === "Escape") {
        if (w.phase === "playing" || w.phase === "paused") {
          e.preventDefault();
          handleTogglePause();
        }
        return;
      }

      if (w.phase !== "playing") return;

      if (MOVE_CODES.has(e.code)) {
        e.preventDefault();
        keysRef.current.add(e.code);
      } else if (e.code === "KeyR") {
        e.preventDefault();
        manualReloadRef.current = true;
      } else if (e.code === "Space") {
        e.preventDefault();
        setAutoFire((prev) => !prev);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onBlurOrHide = () => {
      keysRef.current.clear();
      mouseRef.current.down = false;
      const w = initialWorldRef.current;
      if (w && w.phase === "playing") {
        w.phase = "paused";
        syncHudFromWorld();
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        onBlurOrHide();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlurOrHide);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlurOrHide);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [handlePickUpgrade, handleTogglePause, syncHudFromWorld]);

  // Main 60 FPS Canvas Simulation + Render Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let hudTimer = 0;

    const resizeCanvas = () => {
      const canvas = canvasRef.current;
      const stage = stageRef.current;
      if (!canvas || !stage) return;
      const rect = stage.getBoundingClientRect();
      const cssW = Math.max(320, Math.floor(rect.width));
      const cssH = Math.max(360, Math.floor(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (
        canvas.width !== Math.floor(cssW * dpr) ||
        canvas.height !== Math.floor(cssH * dpr)
      ) {
        canvas.width = Math.floor(cssW * dpr);
        canvas.height = Math.floor(cssH * dpr);
      }
    };

    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const canvas = canvasRef.current;
      const w = initialWorldRef.current;
      if (canvas && w) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const cssW = canvas.width / dpr;
        const cssH = canvas.height / dpr;

        if (w.phase === "playing") {
          const keys = keysRef.current;
          let moveX = joyVecRef.current.x;
          let moveY = joyVecRef.current.y;
          if (keys.has("KeyA") || keys.has("ArrowLeft")) moveX -= 1;
          if (keys.has("KeyD") || keys.has("ArrowRight")) moveX += 1;
          if (keys.has("KeyW") || keys.has("ArrowUp")) moveY -= 1;
          if (keys.has("KeyS") || keys.has("ArrowDown")) moveY += 1;

          const prevPhase = w.phase;
          const nextPhase = stepWorld(
            w,
            {
              moveX,
              moveY,
              aimScreenX: mouseRef.current.x,
              aimScreenY: mouseRef.current.y,
              canvasWidth: cssW,
              canvasHeight: cssH,
              firing: mouseRef.current.down,
              autoFire: autoFireRef.current,
              manualReload: manualReloadRef.current,
            },
            dt
          );
          manualReloadRef.current = false;

          for (const sfx of w.soundEvents) {
            audioRef.current?.play(sfx);
          }
          w.soundEvents.length = 0;

          if (nextPhase === "gameover" || nextPhase === "victory") {
            commitRunRecords(w);
            setHud(extractHudSnapshot(w));
          } else if (nextPhase !== prevPhase) {
            setHud(extractHudSnapshot(w));
          } else {
            hudTimer += dt;
            if (hudTimer >= 0.1) {
              hudTimer = 0;
              setHud(extractHudSnapshot(w));
            }
          }
        }

        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          renderDawnWorld(
            ctx,
            w,
            cssW,
            cssH,
            mouseRef.current.x,
            mouseRef.current.y,
            mouseRef.current.inside && !autoFireRef.current,
            now / 1000
          );
          ctx.restore();
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resizeCanvas);
    };
  }, [commitRunRecords]);

  const remainingSec = Math.max(0, hud.durationSec - hud.elapsedSec);
  const xpPct = Math.min(
    100,
    Math.round((hud.xp / Math.max(1, hud.xpToNext)) * 100)
  );
  const activeWeaponMeta = getWeaponConfig(selectedWeapon);

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch") return;
    const rect = e.currentTarget.getBoundingClientRect();
    mouseRef.current.x = e.clientX - rect.left;
    mouseRef.current.y = e.clientY - rect.top;
    mouseRef.current.inside = true;
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch") {
      setTouchPadActive(true);
      setAutoFire(true);
      return;
    }
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    mouseRef.current.x = e.clientX - rect.left;
    mouseRef.current.y = e.clientY - rect.top;
    mouseRef.current.down = true;
  };

  const handleCanvasPointerUp = () => {
    mouseRef.current.down = false;
  };

  const handleJoystickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    joyOriginRef.current = { x: cx, y: cy, pointerId: e.pointerId };
    setTouchPadActive(true);
    setAutoFire(true);
  };

  const handleJoystickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = joyOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    const maxR = 38;
    const dx = e.clientX - origin.x;
    const dy = e.clientY - origin.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const ang = Math.atan2(dy, dx);
    const kx = dist > 2 ? Math.cos(ang) * clamped : 0;
    const ky = dist > 2 ? Math.sin(ang) * clamped : 0;
    joyVecRef.current = { x: kx / maxR, y: ky / maxR };
    setJoyKnob({ x: kx, y: ky });
  };

  const handleJoystickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyOriginRef.current?.pointerId === e.pointerId) {
      joyOriginRef.current = null;
      joyVecRef.current = { x: 0, y: 0 };
      setJoyKnob({ x: 0, y: 0 });
    }
  };

  const acquiredUpgradeCount = Object.values(hud.upgradeLevels).reduce(
    (sum, v) => sum + (v ?? 0),
    0
  );

  return (
    <section className="space-y-3">
      {/* Compact Top Game HUD Bar */}
      <div className="bento-tile bento-crimson px-3.5 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--w-crimson-line)] bg-[var(--surface)]/80 text-[var(--w-crimson-ink)]">
              <Gamepad2 className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h1 className="font-editorial text-sm font-bold tracking-tight text-[var(--w-crimson-ink)] sm:text-base">
                Đêm trước Bình minh
              </h1>
              <p className="bento-muted text-[11px]">
                WASD di chuyển · Chuột ngắm bắn · R nạp đạn · Space bật/tắt tự
                bắn
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-pressed={autoFire}
              onClick={() => setAutoFire((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                autoFire
                  ? "border-transparent bg-[var(--w-crimson-ink)] text-[var(--w-crimson-bg)]"
                  : "border-[var(--w-crimson-line)] bg-[var(--surface)]/75 text-[var(--w-crimson-ink)] hover:bg-[var(--surface)]"
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{autoFire ? "Tự bắn: Bật" : "Tự bắn: Tắt"}</span>
            </button>

            <button
              type="button"
              aria-pressed={!muted}
              aria-label={muted ? "Bật âm thanh" : "Tắt âm thanh"}
              onClick={() => setMuted((m) => !m)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--w-crimson-line)] bg-[var(--surface)]/75 text-[var(--w-crimson-ink)] transition-colors hover:bg-[var(--surface)]"
            >
              {muted ? (
                <VolumeX className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </button>

            {(hud.phase === "playing" || hud.phase === "paused") && (
              <button
                type="button"
                onClick={handleTogglePause}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--w-crimson-line)] bg-[var(--surface)]/75 px-2.5 text-xs font-medium text-[var(--w-crimson-ink)] transition-colors hover:bg-[var(--surface)]"
              >
                {hud.phase === "paused" ? (
                  <>
                    <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Tiếp tục</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Tạm dừng</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Live Match Stats Row (shown during active run) */}
        {hud.phase !== "menu" && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--w-crimson-line)] pt-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              {/* Hearts */}
              <div
                className="flex items-center gap-1"
                aria-label={`Máu ${hud.hp}/${hud.maxHp}`}
              >
                {Array.from({ length: hud.maxHp }).map((_, i) => (
                  <Heart
                    key={i}
                    className={`h-4 w-4 ${
                      i < hud.hp
                        ? "fill-[#f43f5e] text-[#f43f5e]"
                        : "text-[var(--w-crimson-line)]"
                    }`}
                    strokeWidth={1.8}
                  />
                ))}
              </div>

              {/* Ammo */}
              <span className="tabular-nums rounded-md border border-[var(--w-crimson-line)] bg-[var(--surface)]/75 px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--w-crimson-ink)]">
                {hud.isReloading
                  ? "Đang nạp đạn..."
                  : `Đạn ${hud.ammo}/${hud.magazineSize}`}
              </span>

              {/* Kills */}
              <span className="tabular-nums inline-flex items-center gap-1 font-mono text-[11.5px] font-semibold text-[var(--w-crimson-ink)]">
                <Skull className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{hud.kills}</span>
              </span>
            </div>

            {/* Center Countdown */}
            <div className="tabular-nums font-mono text-base font-bold tracking-tight text-[var(--w-crimson-ink)]">
              {formatCountdownMMSS(remainingSec)}
            </div>

            {/* Level + XP bar */}
            <div className="flex items-center gap-2">
              <span className="tabular-nums font-mono text-[11px] font-semibold text-[var(--w-crimson-ink)]">
                Cấp {hud.level}
              </span>
              <div className="h-2 w-24 overflow-hidden rounded-full bg-black/25 sm:w-32">
                <div
                  className="h-full rounded-full bg-[#34d399] transition-[width] duration-150"
                  style={{ width: `${xpPct}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Arena Stage Container */}
      <div
        ref={stageRef}
        className="relative h-[490px] w-full overflow-hidden rounded-[22px] border border-[var(--border-strong)] bg-[#141e27] select-none sm:h-[540px] lg:h-[calc(100dvh-13.5rem)] lg:min-h-[460px] lg:max-h-[650px]"
      >
        <canvas
          ref={canvasRef}
          aria-label="Sân chơi sinh tồn Đêm trước Bình minh"
          onPointerMove={handleCanvasPointerMove}
          onPointerDown={handleCanvasPointerDown}
          onPointerUp={handleCanvasPointerUp}
          onPointerLeave={() => {
            mouseRef.current.inside = false;
            mouseRef.current.down = false;
          }}
          className={`h-full w-full touch-none ${
            hud.phase === "playing" && !autoFire ? "cursor-none" : "cursor-default"
          }`}
        />

        {/* Mobile / Touch Virtual Movement Joystick */}
        {hud.phase === "playing" && (
          <div
            onPointerDown={handleJoystickDown}
            onPointerMove={handleJoystickMove}
            onPointerUp={handleJoystickUp}
            onPointerCancel={handleJoystickUp}
            aria-label="Cần điều khiển di chuyển cảm ứng"
            className={`absolute bottom-5 left-5 z-20 flex h-24 w-24 touch-none items-center justify-center rounded-full border border-white/20 bg-white/8 lg:hidden ${
              touchPadActive ? "opacity-95" : "opacity-65"
            }`}
          >
            <div
              className="h-10 w-10 rounded-full border border-amber-300/70 bg-amber-300/35"
              style={{
                transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)`,
              }}
            />
          </div>
        )}

        {/* START MENU OVERLAY */}
        {hud.phase === "menu" && (
          <div className="absolute inset-0 z-20 flex items-center justify-center overflow-y-auto bg-[#0a1017]/55 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-2xl space-y-4 rounded-[22px] border border-[#2b3c4f] bg-[#101822]/92 p-5 text-zinc-100 shadow-2xl sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3.5">
                  {previewUrls && (
                    <div className="hidden h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-[#2b3c4f] bg-[#141e27] sm:flex">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={previewUrls.hunter}
                        alt="Thợ săn bóng đêm"
                        className="h-12 w-12 object-contain"
                        style={{ imageRendering: "pixelated" }}
                      />
                    </div>
                  )}
                  <div>
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/35 bg-rose-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300">
                      <Sparkles className="h-3 w-3" strokeWidth={1.8} />
                      <span>Pixel 16-bit · Sinh tồn Roguelike</span>
                    </div>
                    <h2 className="font-editorial mt-2 text-2xl font-bold tracking-tight text-[#f2e9dc]">
                      Đêm trước Bình minh
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">
                      Sống sót qua các đợt quái bóng đêm trong khu rừng tối, thu
                      thập ngọc kinh nghiệm để ghép bộ nâng cấp súng &amp; nguyên
                      tố tới khi bình minh ló dạng.
                    </p>
                  </div>
                </div>

                {records.bestKills > 0 && (
                  <div className="rounded-xl border border-[#2b3c4f] bg-[#141e27] px-3 py-2 text-right text-[11px]">
                    <div className="inline-flex items-center gap-1 font-semibold text-amber-300">
                      <Trophy className="h-3.5 w-3.5" strokeWidth={1.8} />
                      <span>Kỷ lục của bạn</span>
                    </div>
                    <div className="mt-0.5 font-mono text-slate-300">
                      {formatCountdownMMSS(records.bestElapsedSec)} ·{" "}
                      {records.bestKills} hạ gục · {records.victories} thắng
                    </div>
                  </div>
                )}
              </div>

              {/* Weapon Picker */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                  1. Chọn vũ khí khởi đầu
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {WEAPON_CATALOG.map((weapon) => {
                    const active = selectedWeapon === weapon.id;
                    const weaponImg = previewUrls?.[weapon.id];
                    return (
                      <button
                        key={weapon.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedWeapon(weapon.id)}
                        className={`flex flex-col items-start gap-1 rounded-2xl border p-3 text-left transition-colors ${
                          active
                            ? "border-amber-300 bg-amber-300/12 text-[#f2e9dc]"
                            : "border-[#253547] bg-[#141e27]/90 text-slate-300 hover:border-[#3c546e] hover:bg-[#192632]"
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="text-xs font-bold">
                            {weapon.nameVi}
                          </span>
                          {weaponImg ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={weaponImg}
                              alt=""
                              aria-hidden="true"
                              className="h-5 w-9 object-contain"
                              style={{ imageRendering: "pixelated" }}
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: weapon.accentHex }}
                            />
                          )}
                        </div>
                        <p className="text-[11px] leading-snug text-slate-400">
                          {weapon.taglineVi}
                        </p>
                        <div className="mt-1 font-mono text-[10px] text-slate-300">
                          ST {weapon.damage} · Băng {weapon.magazineSize}
                          {weapon.pierce > 0 ? ` · Xuyên ${weapon.pierce}` : ""}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Duration Picker */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                  2. Thời lượng màn chơi
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {DURATION_OPTIONS.map((opt) => {
                    const active = selectedDuration === opt.min;
                    return (
                      <button
                        key={opt.min}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedDuration(opt.min)}
                        className={`rounded-xl border px-3 py-2 text-center transition-colors ${
                          active
                            ? "border-rose-400 bg-rose-500/18 text-[#f2e9dc]"
                            : "border-[#253547] bg-[#141e27]/90 text-slate-300 hover:border-[#3c546e]"
                        }`}
                      >
                        <div className="font-mono text-xs font-bold">
                          {opt.label}
                        </div>
                        <div className="text-[10.5px] text-slate-400">
                          {opt.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#253547] pt-3">
                <span className="text-[11px] text-slate-400">
                  Vũ khí đang chọn:{" "}
                  <strong className="text-[#f2e9dc]">
                    {activeWeaponMeta.nameVi}
                  </strong>{" "}
                  · Trùm xuất hiện mỗi 2 phút
                </span>

                <button
                  type="button"
                  onClick={handleStartRun}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-amber-300 px-6 text-xs font-bold text-zinc-950 transition-colors hover:bg-amber-200"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Bắt đầu sinh tồn</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* LEVEL-UP ROGUELIKE DRAFT OVERLAY */}
        {hud.phase === "level_up" && (
          <div className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-[#070b10]/75 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-2xl space-y-4 rounded-[22px] border border-amber-300/40 bg-[#101822] p-5 text-zinc-100 shadow-2xl">
              <div className="text-center">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/35 bg-amber-300/15 px-3 py-0.5 font-mono text-xs font-bold text-amber-200">
                  <Zap className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>LÊN CẤP {hud.level}</span>
                </div>
                <h2 className="font-editorial mt-2 text-xl font-bold text-white">
                  Chọn 1 nâng cấp sức mạnh
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Bấm trực tiếp thẻ hoặc nhấn phím 1, 2, 3 trên bàn phím
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {hud.choices.map((choice, idx) => {
                  const curLvl = hud.upgradeLevels[choice.id] ?? 0;
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      onClick={() => handlePickUpgrade(choice.id)}
                      className="flex flex-col justify-between gap-3 rounded-2xl border border-white/15 bg-white/5 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-amber-300 hover:bg-white/10"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="rounded-md px-2 py-0.5 text-[10px] font-bold text-zinc-950"
                            style={{ backgroundColor: choice.badgeColor }}
                          >
                            {choice.category}
                          </span>
                          <span className="font-mono text-[10.5px] text-zinc-400">
                            Cấp {curLvl} → {curLvl + 1}
                          </span>
                        </div>
                        <div className="text-sm font-bold text-white">
                          {choice.titleVi}
                        </div>
                        <p className="text-xs leading-relaxed text-zinc-300">
                          {choice.descVi}
                        </p>
                      </div>
                      <div className="font-mono text-[10.5px] text-amber-300">
                        Nhấn [{idx + 1}] để chọn
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* PAUSED OVERLAY */}
        {hud.phase === "paused" && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#070b10]/70 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-sm space-y-4 rounded-[22px] border border-[#2b3c4f] bg-[#101822] p-6 text-center text-zinc-100 shadow-2xl">
              <h2 className="font-editorial text-xl font-bold text-white">
                Đang tạm dừng
              </h2>
              <p className="text-xs text-zinc-400">
                Đã hạ {hud.kills} quái · Cấp {hud.level} · Còn lại{" "}
                {formatCountdownMMSS(remainingSec)}
              </p>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleTogglePause}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-amber-300 px-4 text-xs font-bold text-zinc-950 hover:bg-amber-200"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Tiếp tục chiến đấu</span>
                </button>
                <button
                  type="button"
                  onClick={handleStartRun}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 text-xs font-semibold text-zinc-200 hover:bg-white/10"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Chơi lại từ đầu</span>
                </button>
                <button
                  type="button"
                  onClick={handleReturnToMenu}
                  className="inline-flex h-9 w-full items-center justify-center rounded-full text-xs text-zinc-400 hover:text-white"
                >
                  Đổi vũ khí &amp; thời lượng
                </button>
              </div>
            </div>
          </div>
        )}

        {/* GAME OVER / VICTORY OVERLAY */}
        {(hud.phase === "gameover" || hud.phase === "victory") && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#070b10]/80 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-md space-y-4 rounded-[22px] border border-[#2b3c4f] bg-[#101822] p-6 text-center text-zinc-100 shadow-2xl">
              <div
                className={`mx-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                  hud.phase === "victory"
                    ? "bg-emerald-400/15 text-emerald-300"
                    : "bg-rose-500/15 text-rose-300"
                }`}
              >
                {hud.phase === "victory" ? (
                  <>
                    <Trophy className="h-4 w-4" />
                    <span>BÌNH MINH ĐÃ LÓ DẠNG!</span>
                  </>
                ) : (
                  <>
                    <Shield className="h-4 w-4" />
                    <span>BẠN ĐÃ GỤC NGÃ TRONG ĐÊM</span>
                  </>
                )}
              </div>

              <h2 className="font-editorial text-2xl font-bold text-white">
                {hud.phase === "victory"
                  ? "Chúc mừng chiến thắng!"
                  : "Thử lại thêm ván nữa nhé"}
              </h2>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-white/10 bg-white/5 p-2.5">
                  <div className="text-[10.5px] text-zinc-400">Sinh tồn</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-white">
                    {formatCountdownMMSS(hud.elapsedSec)}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/5 p-2.5">
                  <div className="text-[10.5px] text-zinc-400">Hạ gục</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-rose-300">
                    {hud.kills}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/5 p-2.5">
                  <div className="text-[10.5px] text-zinc-400">Nâng cấp</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-amber-300">
                    {acquiredUpgradeCount}
                  </div>
                </div>
              </div>

              {acquiredUpgradeCount > 0 && (
                <div className="flex flex-wrap justify-center gap-1">
                  {UPGRADE_CATALOG.filter(
                    (u) => (hud.upgradeLevels[u.id] ?? 0) > 0
                  ).map((u) => (
                    <span
                      key={u.id}
                      className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10.5px] text-zinc-300"
                    >
                      {u.titleVi} ×{hud.upgradeLevels[u.id]}
                    </span>
                  ))}
                </div>
              )}

              <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                <button
                  type="button"
                  onClick={handleStartRun}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-amber-300 px-4 text-xs font-bold text-zinc-950 hover:bg-amber-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Chơi lại ngay</span>
                </button>
                <button
                  type="button"
                  onClick={handleReturnToMenu}
                  className="inline-flex h-10 flex-1 items-center justify-center rounded-full border border-white/15 bg-white/5 px-4 text-xs font-semibold text-zinc-200 hover:bg-white/10"
                >
                  Đổi vũ khí
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
