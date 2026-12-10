"use client";

import React, { useEffect, useRef } from "react";
import { useTheme } from "../layout/theme-provider";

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
  opacity?: number;
}

export interface CursorState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  active: boolean;
}

const REPEL_RADIUS = 135;
const REPEL_STRENGTH = 2.8;
const SPRING_K = 0.045;
const DAMPING = 0.85;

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

export function stepParticle(
  p: ParticleState,
  cursor: CursorState,
  bounds: { width: number; height: number }
): ParticleState {
  const width = Math.max(1, bounds.width);
  const height = Math.max(1, bounds.height);

  const rawBx = p.bx + Math.cos(p.driftAngle) * p.driftSpeed;
  const rawBy = p.by + Math.sin(p.driftAngle) * p.driftSpeed;
  const bx = wrapCoord(rawBx, width);
  const by = wrapCoord(rawBy, height);

  let vx = p.vx;
  let vy = p.vy;

  if (cursor.active) {
    const dx = toroidalDelta(p.x, cursor.x, width);
    const dy = toroidalDelta(p.y, cursor.y, height);
    const distSq = dx * dx + dy * dy;

    if (distSq > 0.0001 && distSq < REPEL_RADIUS * REPEL_RADIUS) {
      const dist = Math.sqrt(distSq);
      const falloff = 1 - dist / REPEL_RADIUS;
      const force = falloff * falloff * REPEL_STRENGTH;
      vx += (dx / dist) * force + cursor.vx * 0.035 * falloff;
      vy += (dy / dist) * force + cursor.vy * 0.035 * falloff;
    } else if (distSq <= 0.0001) {
      vx += Math.cos(p.driftAngle) * REPEL_STRENGTH;
      vy += Math.sin(p.driftAngle) * REPEL_STRENGTH;
    }
  }

  const springX = toroidalDelta(bx, p.x, width) * SPRING_K;
  const springY = toroidalDelta(by, p.y, height) * SPRING_K;

  vx = (vx + springX) * DAMPING;
  vy = (vy + springY) * DAMPING;

  const x = wrapCoord(p.x + vx, width);
  const y = wrapCoord(p.y + vy, height);

  const speedSq = vx * vx + vy * vy;
  const angle =
    speedSq > 0.04 ? Math.atan2(vy, vx) : p.angle + (p.driftSpeed > 0 ? 0.002 : 0);

  return {
    ...p,
    x,
    y,
    bx,
    by,
    vx,
    vy,
    angle,
  };
}

function createParticles(
  width: number,
  height: number,
  intensity: "full" | "subtle"
): ParticleState[] {
  const area = width * height;
  const baseCount =
    intensity === "full"
      ? Math.round(area / 15000)
      : Math.round(area / 32000);
  const minCount = intensity === "full" ? 44 : 20;
  const maxCount = intensity === "full" ? 110 : 48;
  const count = Math.max(minCount, Math.min(maxCount, baseCount));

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
      driftSpeed: intensity === "full" ? 0.16 + Math.random() * 0.22 : 0.1 + Math.random() * 0.14,
      length: intensity === "full" ? 6 + Math.random() * 6 : 5 + Math.random() * 4,
      opacity: intensity === "full" ? 0.28 + Math.random() * 0.24 : 0.14 + Math.random() * 0.14,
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
  const { theme } = useTheme();
  const themeRef = useRef(theme);
  const drawFrameRef = useRef<(() => void) | null>(null);
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    themeRef.current = theme;
    if (reducedMotionRef.current) {
      drawFrameRef.current?.();
    }
  }, [theme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;
    reducedMotionRef.current = reducedMotion;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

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
    let particles = createParticles(width, height, intensity);
    const cursor: CursorState = {
      x: -9999,
      y: -9999,
      vx: 0,
      vy: 0,
      active: false,
    };

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);
      const rgb = themeRef.current === "dark" ? "244, 244, 245" : "24, 24, 27";
      ctx.lineCap = "round";

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        const halfLen = (p.length ?? 7) * 0.5;
        let alpha = p.opacity ?? (intensity === "full" ? 0.36 : 0.18);

        if (cursor.active && !reducedMotion) {
          const dx = p.x - cursor.x;
          const dy = p.y - cursor.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < REPEL_RADIUS) {
            const boost = (1 - dist / REPEL_RADIUS) * (intensity === "full" ? 0.36 : 0.2);
            alpha = Math.min(0.82, alpha + boost);
          }
        }

        const cos = Math.cos(p.angle);
        const sin = Math.sin(p.angle);

        ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = intensity === "full" ? 1.65 : 1.35;
        ctx.beginPath();
        ctx.moveTo(p.x - cos * halfLen, p.y - sin * halfLen);
        ctx.lineTo(p.x + cos * halfLen, p.y + sin * halfLen);
        ctx.stroke();
      }
    };

    drawFrameRef.current = drawFrame;

    let rafId = 0;
    const tick = () => {
      if (!reducedMotion) {
        const bounds = { width, height };
        for (let i = 0; i < particles.length; i += 1) {
          particles[i] = stepParticle(particles[i], cursor, bounds);
        }
        cursor.vx *= 0.8;
        cursor.vy *= 0.8;
      }

      drawFrame();
      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (reducedMotion) return;
      if (cursor.active) {
        cursor.vx = e.clientX - cursor.x;
        cursor.vy = e.clientY - cursor.y;
      }
      cursor.x = e.clientX;
      cursor.y = e.clientY;
      cursor.active = true;
    };

    const onPointerLeave = () => {
      cursor.active = false;
      cursor.vx = 0;
      cursor.vy = 0;
    };

    const onResize = () => {
      resize();
      particles = createParticles(width, height, intensity);
      if (reducedMotion) {
        drawFrame();
      }
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      reducedMotionRef.current = reducedMotion;
      window.cancelAnimationFrame(rafId);
      if (reducedMotion) {
        drawFrame();
      } else {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("blur", onPointerLeave);
    window.addEventListener("resize", onResize);
    motionQuery.addEventListener("change", onMotionChange);

    if (reducedMotion) {
      drawFrame();
    } else {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      drawFrameRef.current = null;
      window.cancelAnimationFrame(rafId);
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
