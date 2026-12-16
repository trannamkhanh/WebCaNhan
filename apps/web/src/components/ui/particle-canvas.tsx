"use client";

import React, { useEffect, useRef } from "react";
import {
  useTheme,
  type ThemeMotionLevel,
  type ThemePresetId,
} from "../layout/theme-provider";

export interface ParticleState {
  x: number;
  y: number;
  bx: number;
  by: number;
  vx: number;
  vy: number;
  angle: number;
  driftAngle: number;
  driftSpeed: number;
  length?: number;
  thickness?: number;
  colorIdx?: number;
  opacity?: number;
}

export interface CursorState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  active: boolean;
}

export const LIGHT_PARTICLE_PALETTE = [
  "#2563eb",
  "#4f46e5",
  "#7c3aed",
  "#db2777",
  "#ea580c",
  "#0284c7",
  "#52525b",
] as const;

export const DARK_PARTICLE_PALETTE = [
  "#60a5fa",
  "#818cf8",
  "#a78bfa",
  "#f472b6",
  "#fb923c",
  "#38bdf8",
  "#a1a1aa",
] as const;

const PAPER_LIGHT_PALETTE = ["#a86c1f", "#1c4229", "#9c442d", "#827565"] as const;
const PAPER_DARK_PALETTE = ["#e3b978", "#8ed1a4", "#df8a6f", "#b5a999"] as const;

const REPEL_RADIUS = 155;
const REPEL_STRENGTH = 4.6;
const SPRING_K = 0.038;
const DAMPING = 0.86;

function wrapCoord(val: number, max: number): number {
  if (max <= 0) return 0;
  const mod = val % max;
  return mod < 0 ? mod + max : mod;
}

function toroidalDelta(target: number, current: number, max: number): number {
  if (max <= 0) return target - current;
  let delta = target - current;
  if (delta > max * 0.5) delta -= max;
  if (delta < -max * 0.5) delta += max;
  return delta;
}

function shortestAngleDelta(target: number, current: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function stepParticle(
  p: ParticleState,
  cursor: CursorState,
  bounds: { width: number; height: number },
  options?: { allowDrift?: boolean }
): ParticleState {
  const width = Math.max(1, bounds.width);
  const height = Math.max(1, bounds.height);
  const allowDrift = options?.allowDrift ?? true;

  const driftAngle = allowDrift ? p.driftAngle + 0.004 : p.driftAngle;
  const effectiveDriftSpeed = allowDrift ? p.driftSpeed : 0;

  const rawBx = p.bx + Math.cos(driftAngle) * effectiveDriftSpeed;
  const rawBy = p.by + Math.sin(driftAngle) * effectiveDriftSpeed;
  const bx = wrapCoord(rawBx, width);
  const by = wrapCoord(rawBy, height);

  let vx = p.vx;
  let vy = p.vy;
  let targetAngle = driftAngle;

  if (cursor.active) {
    const dx = toroidalDelta(p.x, cursor.x, width);
    const dy = toroidalDelta(p.y, cursor.y, height);
    const distSq = dx * dx + dy * dy;

    if (distSq > 0.0001 && distSq < REPEL_RADIUS * REPEL_RADIUS) {
      const dist = Math.sqrt(distSq);
      const falloff = 1 - dist / REPEL_RADIUS;
      const force = falloff * falloff * REPEL_STRENGTH;
      vx += (dx / dist) * force + cursor.vx * 0.065 * falloff;
      vy += (dy / dist) * force + cursor.vy * 0.065 * falloff;
      targetAngle = Math.atan2(dy, dx) + Math.PI * 0.5;
    } else if (distSq <= 0.0001) {
      vx += Math.cos(driftAngle) * REPEL_STRENGTH;
      vy += Math.sin(driftAngle) * REPEL_STRENGTH;
    }
  }

  const springX = toroidalDelta(bx, p.x, width) * SPRING_K;
  const springY = toroidalDelta(by, p.y, height) * SPRING_K;

  vx = (vx + springX) * DAMPING;
  vy = (vy + springY) * DAMPING;

  const x = wrapCoord(p.x + vx, width);
  const y = wrapCoord(p.y + vy, height);

  const speedSq = vx * vx + vy * vy;
  if (speedSq > 0.06) {
    targetAngle = Math.atan2(vy, vx);
  }
  const angle = p.angle + shortestAngleDelta(targetAngle, p.angle) * 0.16;

  return {
    ...p,
    x,
    y,
    bx,
    by,
    vx,
    vy,
    angle,
    driftAngle,
  };
}

function createParticles(
  width: number,
  height: number,
  intensity: "full" | "subtle",
  isTouchCompact = false
): ParticleState[] {
  const area = width * height;
  const baseCount =
    intensity === "full"
      ? Math.round(area / 11500)
      : Math.round(area / 14500);
  const minCount = intensity === "full" ? 70 : 55;
  const maxCount = intensity === "full" ? 140 : 115;
  const count = isTouchCompact
    ? intensity === "full"
      ? 28
      : 20
    : Math.max(minCount, Math.min(maxCount, baseCount));

  const particles: ParticleState[] = [];
  for (let i = 0; i < count; i += 1) {
    const x = Math.random() * width;
    const y = Math.random() * height;
    const driftAngle = Math.random() * Math.PI * 2;
    particles.push({
      x,
      y,
      bx: x,
      by: y,
      vx: 0,
      vy: 0,
      angle: driftAngle,
      driftAngle,
      driftSpeed:
        intensity === "full"
          ? 0.14 + Math.random() * 0.22
          : 0.1 + Math.random() * 0.16,
      length:
        intensity === "full"
          ? 4.5 + Math.random() * 5.0
          : 4.0 + Math.random() * 4.5,
      thickness:
        intensity === "full"
          ? 1.8 + Math.random() * 1.1
          : 1.5 + Math.random() * 0.9,
      colorIdx: i % LIGHT_PARTICLE_PALETTE.length,
      opacity: 0.48 + Math.random() * 0.4,
    });
  }
  return particles;
}

export function ParticleCanvas({
  intensity = "subtle",
}: {
  intensity?: "full" | "subtle";
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { theme, preset, motion } = useTheme();
  const themeRef = useRef(theme);
  const presetRef = useRef<ThemePresetId>(preset);
  const motionRef = useRef<ThemeMotionLevel>(motion);
  const drawFrameRef = useRef<(() => void) | null>(null);
  const syncAnimationRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    themeRef.current = theme;
    presetRef.current = preset;
    motionRef.current = motion;
    syncAnimationRef.current?.();
  }, [theme, preset, motion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;

    const computeTouchCompact = (viewportWidth: number) =>
      (window.matchMedia?.("(pointer: coarse)")?.matches ?? false) ||
      viewportWidth < 768;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let isTouchCompact = computeTouchCompact(width);
    let phaseTick = 0;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    isTouchCompact = computeTouchCompact(width);
    let particles = createParticles(width, height, intensity, isTouchCompact);
    const cursor: CursorState = {
      x: -9999,
      y: -9999,
      vx: 0,
      vy: 0,
      active: false,
    };

    const drawBento = (isDark: boolean, motionAlphaMult: number) => {
      const palette = isDark ? DARK_PARTICLE_PALETTE : LIGHT_PARTICLE_PALETTE;
      const globalAlphaMult =
        (intensity === "full" ? 0.92 : isDark ? 0.56 : 0.66) * motionAlphaMult;
      const supportsRoundRect =
        typeof ctx.save === "function" &&
        typeof ctx.translate === "function" &&
        typeof ctx.rotate === "function" &&
        typeof ctx.roundRect === "function" &&
        typeof ctx.fill === "function" &&
        typeof ctx.restore === "function";

      if (!supportsRoundRect) {
        ctx.lineCap = "round";
      }

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        let boost = 0;

        if (cursor.active) {
          const dx = p.x - cursor.x;
          const dy = p.y - cursor.y;
          const dist = Math.hypot(dx, dy);
          if (dist < REPEL_RADIUS) {
            boost =
              (1 - dist / REPEL_RADIUS) * (intensity === "full" ? 0.42 : 0.36);
          }
        }

        const baseLen = p.length ?? 6;
        const len = baseLen + boost * 4.5;
        const thick = p.thickness ?? (intensity === "full" ? 2.1 : 1.75);
        const alpha = Math.min(
          1,
          (p.opacity ?? 0.65) * globalAlphaMult + boost * motionAlphaMult
        );
        const color = palette[(p.colorIdx ?? i) % palette.length];

        if (supportsRoundRect) {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.roundRect(-len / 2, -thick / 2, len, thick, thick / 2);
          ctx.fill();
          ctx.restore();
        } else {
          const halfLen = len * 0.5;
          const cos = Math.cos(p.angle);
          const sin = Math.sin(p.angle);
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = color;
          ctx.lineWidth = thick;
          ctx.beginPath();
          ctx.moveTo(p.x - cos * halfLen, p.y - sin * halfLen);
          ctx.lineTo(p.x + cos * halfLen, p.y + sin * halfLen);
          ctx.stroke();
        }
      }
    };

    const drawNordic = (isDark: boolean, motionAlphaMult: number) => {
      if (typeof ctx.arc !== "function" || typeof ctx.fill !== "function") {
        drawBento(isDark, motionAlphaMult);
        return;
      }
      const nodeColor = isDark ? "#7dd3fc" : "#1e3a68";
      const lineColor = isDark ? "#94a3f8" : "#4f46e5";
      const maxNodes = Math.min(particles.length, isTouchCompact ? 18 : 54);
      const baseMult = (intensity === "full" ? 0.88 : 0.65) * motionAlphaMult;

      for (let i = 0; i < maxNodes; i += 1) {
        const p = particles[i];
        const pulse = 0.38 + 0.34 * Math.sin(phaseTick * 1.4 + p.driftAngle);
        const radius = 1.4 + ((p.colorIdx ?? i) % 3) * 0.55;
        ctx.fillStyle = nodeColor;
        ctx.globalAlpha = Math.min(1, pulse * baseMult);
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.fill();

        if (
          cursor.active &&
          typeof ctx.moveTo === "function" &&
          typeof ctx.lineTo === "function" &&
          typeof ctx.stroke === "function"
        ) {
          const dist = Math.hypot(p.x - cursor.x, p.y - cursor.y);
          if (dist < 165) {
            ctx.strokeStyle = lineColor;
            ctx.lineWidth = 1;
            ctx.globalAlpha = (1 - dist / 165) * 0.45 * baseMult;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(cursor.x, cursor.y);
            ctx.stroke();
          }
        }
      }

      if (
        typeof ctx.moveTo === "function" &&
        typeof ctx.lineTo === "function" &&
        typeof ctx.stroke === "function"
      ) {
        ctx.strokeStyle = nodeColor;
        ctx.lineWidth = 0.8;
        for (let i = 0; i < maxNodes; i += 1) {
          const a = particles[i];
          for (let j = i + 1; j < maxNodes; j += 1) {
            const b = particles[j];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            if (dist < 105) {
              ctx.globalAlpha = (1 - dist / 105) * 0.16 * baseMult;
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.stroke();
            }
          }
        }
      }
    };

    const drawPaper = (isDark: boolean, motionAlphaMult: number) => {
      if (
        typeof ctx.save !== "function" ||
        typeof ctx.moveTo !== "function" ||
        typeof ctx.lineTo !== "function" ||
        typeof ctx.closePath !== "function" ||
        typeof ctx.fill !== "function"
      ) {
        drawBento(isDark, motionAlphaMult);
        return;
      }
      const pal = isDark ? PAPER_DARK_PALETTE : PAPER_LIGHT_PALETTE;
      const maxLeaves = Math.min(particles.length, isTouchCompact ? 16 : 44);
      const baseMult = (intensity === "full" ? 0.56 : 0.4) * motionAlphaMult;

      for (let i = 0; i < maxLeaves; i += 1) {
        const p = particles[i];
        const size = 4 + ((p.length ?? 5) * 0.55);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.globalAlpha = Math.min(1, (p.opacity ?? 0.65) * baseMult);
        ctx.fillStyle = pal[(p.colorIdx ?? i) % pal.length];
        ctx.beginPath();
        ctx.moveTo(0, -size);
        ctx.lineTo(size * 0.52, 0);
        ctx.lineTo(0, size);
        ctx.lineTo(-size * 0.52, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    };

    const drawMatrix = (isDark: boolean, motionAlphaMult: number) => {
      if (typeof ctx.arc !== "function" || typeof ctx.fill !== "function") {
        drawBento(isDark, motionAlphaMult);
        return;
      }
      const gap = isTouchCompact ? 38 : 30;
      const baseColor = isDark ? "#52525b" : "#a1a1aa";
      const signalColor = isDark ? "#f97316" : "#ea580c";
      const baseMult = (intensity === "full" ? 0.9 : 0.68) * motionAlphaMult;

      for (let x = gap / 2; x < width; x += gap) {
        for (let y = gap / 2; y < height; y += gap) {
          let r = 1.05;
          let color = baseColor;
          let alpha = 0.24;

          const wave = Math.sin(phaseTick * 1.05 + x * 0.014 + y * 0.014);
          if (wave > 0.86) {
            r = 1.45;
            alpha = 0.48;
          }

          if (cursor.active) {
            const dist = Math.hypot(x - cursor.x, y - cursor.y);
            if (dist < 145) {
              const k = 1 - dist / 145;
              r = 1.15 + k * 2.3;
              color = signalColor;
              alpha = 0.34 + k * 0.62;
            }
          }

          ctx.fillStyle = color;
          ctx.globalAlpha = Math.min(1, alpha * baseMult);
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const drawRain = (isDark: boolean, motionAlphaMult: number) => {
      if (
        typeof ctx.moveTo !== "function" ||
        typeof ctx.lineTo !== "function" ||
        typeof ctx.stroke !== "function"
      ) {
        drawBento(isDark, motionAlphaMult);
        return;
      }
      const dropColor = isDark ? "#67d4e0" : "#0e7490";
      const tilt = cursor.active
        ? Math.max(-3.5, Math.min(1.8, -1.35 + cursor.vx * 0.05))
        : -1.35;
      const baseMult = (intensity === "full" ? 0.48 : 0.32) * motionAlphaMult;

      ctx.strokeStyle = dropColor;
      ctx.lineWidth = 1.1;
      ctx.lineCap = "round";

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        const len = 10 + (p.length ?? 6) * 1.4;
        ctx.globalAlpha = Math.min(1, (p.opacity ?? 0.6) * baseMult);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + tilt * 2.1, p.y + len);
        ctx.stroke();
      }
    };

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);
      if (motionRef.current === "off") {
        ctx.globalAlpha = 1;
        return;
      }

      const isDark = themeRef.current === "dark";
      const currentPreset = presetRef.current;
      const motionAlphaMult = motionRef.current === "subtle" ? 0.55 : 1;

      if (currentPreset === "nordic") {
        drawNordic(isDark, motionAlphaMult);
      } else if (currentPreset === "paper") {
        drawPaper(isDark, motionAlphaMult);
      } else if (currentPreset === "matrix") {
        drawMatrix(isDark, motionAlphaMult);
      } else if (currentPreset === "rain") {
        drawRain(isDark, motionAlphaMult);
      } else {
        drawBento(isDark, motionAlphaMult);
      }
      ctx.globalAlpha = 1;
    };

    drawFrameRef.current = drawFrame;

    let rafId = 0;
    let rafRunning = false;

    const scheduleNextFrame = () => {
      if (rafRunning || motionRef.current === "off") return;
      rafRunning = true;
      rafId = window.requestAnimationFrame(tick);
    };

    const tick = () => {
      rafRunning = false;
      if (isTouchCompact || motionRef.current === "off") return;

      const bounds = { width, height };
      const currentPreset = presetRef.current;
      const speedMult = motionRef.current === "subtle" ? 0.6 : 1;
      let maxSpeed = 0;

      if (!reducedMotion) {
        phaseTick += 0.02 * speedMult;
      }

      if (currentPreset === "rain") {
        if (!reducedMotion) {
          const tilt = cursor.active
            ? Math.max(-3.5, Math.min(1.8, -1.35 + cursor.vx * 0.05))
            : -1.35;
          for (let i = 0; i < particles.length; i += 1) {
            const p = particles[i];
            const fallSpeed = (2.1 + (p.driftSpeed ?? 0.2) * 8) * speedMult;
            const nextX = wrapCoord(p.x + tilt * 0.35 * speedMult, width);
            const nextY = p.y + fallSpeed > height + 20 ? -18 : p.y + fallSpeed;
            particles[i] = { ...p, x: nextX, y: nextY, bx: nextX, by: nextY };
          }
        }
      } else if (currentPreset === "matrix") {
        // Grid positions are deterministic; phaseTick + cursor drive wave/highlight.
      } else {
        for (let i = 0; i < particles.length; i += 1) {
          const next = stepParticle(particles[i], cursor, bounds, {
            allowDrift: !reducedMotion,
          });
          particles[i] = next;
          if (reducedMotion) {
            const speed = Math.abs(next.vx) + Math.abs(next.vy);
            if (speed > maxSpeed) {
              maxSpeed = speed;
            }
          }
        }
      }

      cursor.vx *= 0.8;
      cursor.vy *= 0.8;
      drawFrame();

      const cursorSpeed = Math.abs(cursor.vx) + Math.abs(cursor.vy);
      if (!reducedMotion || maxSpeed > 0.04 || cursorSpeed > 0.05) {
        scheduleNextFrame();
      }
    };

    const syncAnimation = () => {
      if (motionRef.current === "off") {
        window.cancelAnimationFrame(rafId);
        rafRunning = false;
        drawFrame();
        return;
      }
      drawFrame();
      if (!reducedMotion && !isTouchCompact) {
        scheduleNextFrame();
      }
    };
    syncAnimationRef.current = syncAnimation;

    const onPointerMove = (e: PointerEvent) => {
      if (isTouchCompact || motionRef.current === "off") return;
      if (typeof e.clientX !== "number" || typeof e.clientY !== "number") {
        scheduleNextFrame();
        return;
      }
      if (cursor.active) {
        cursor.vx = e.clientX - cursor.x;
        cursor.vy = e.clientY - cursor.y;
      }
      cursor.x = e.clientX;
      cursor.y = e.clientY;
      cursor.active = true;
      scheduleNextFrame();
    };

    const onPointerLeave = () => {
      if (isTouchCompact || motionRef.current === "off") return;
      cursor.active = false;
      cursor.vx = 0;
      cursor.vy = 0;
      scheduleNextFrame();
    };

    const onResize = () => {
      resize();
      const prevTouchCompact = isTouchCompact;
      isTouchCompact = computeTouchCompact(width);
      particles = createParticles(width, height, intensity, isTouchCompact);
      if (isTouchCompact || motionRef.current === "off") {
        window.cancelAnimationFrame(rafId);
        rafRunning = false;
        cursor.active = false;
        cursor.vx = 0;
        cursor.vy = 0;
        drawFrame();
        return;
      }
      drawFrame();
      if (prevTouchCompact && !reducedMotion) {
        scheduleNextFrame();
      }
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      window.cancelAnimationFrame(rafId);
      rafRunning = false;
      if (reducedMotion || isTouchCompact || motionRef.current === "off") {
        drawFrame();
      } else {
        scheduleNextFrame();
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("blur", onPointerLeave);
    window.addEventListener("resize", onResize);
    motionQuery.addEventListener("change", onMotionChange);

    if (reducedMotion || isTouchCompact || motionRef.current === "off") {
      drawFrame();
    } else {
      scheduleNextFrame();
    }

    return () => {
      drawFrameRef.current = null;
      syncAnimationRef.current = null;
      window.cancelAnimationFrame(rafId);
      rafRunning = false;
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("blur", onPointerLeave);
      window.removeEventListener("resize", onResize);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, [intensity]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 select-none"
    />
  );
}
