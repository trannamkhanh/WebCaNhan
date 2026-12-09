import { describe, expect, it } from "vitest";
import {
  stepParticle,
  type CursorState,
  type ParticleState,
} from "./particle-canvas";

describe("stepParticle", () => {
  const bounds = { width: 800, height: 600 };

  it("repels nearby particle away from cursor and springs back smoothly when cursor leaves", () => {
    const p: ParticleState = {
      x: 100,
      y: 100,
      bx: 100,
      by: 100,
      vx: 0,
      vy: 0,
      angle: 0,
      driftAngle: 0,
      driftSpeed: 0,
    };

    const nearCursor: CursorState = {
      x: 110,
      y: 100,
      vx: 0,
      vy: 0,
      active: true,
    };

    const pushed = stepParticle(p, nearCursor, bounds);
    expect(pushed.x).toBeLessThan(100);
    expect(pushed.vx).toBeLessThan(0);

    const idleCursor: CursorState = {
      x: -9999,
      y: -9999,
      vx: 0,
      vy: 0,
      active: false,
    };

    let settled = pushed;
    const initialOffset = Math.abs(pushed.x - pushed.bx);
    for (let i = 0; i < 20; i += 1) {
      settled = stepParticle(settled, idleCursor, bounds);
    }

    expect(Math.abs(settled.x - settled.bx)).toBeLessThan(initialOffset);
  });

  it("wraps particles and home anchors cleanly around viewport bounds", () => {
    const rightEdge: ParticleState = {
      x: 805,
      y: 300,
      bx: 805,
      by: 300,
      vx: 1,
      vy: 0,
      angle: 0,
      driftAngle: 0,
      driftSpeed: 1,
    };

    const wrappedRight = stepParticle(
      rightEdge,
      { x: -9999, y: -9999, vx: 0, vy: 0, active: false },
      bounds
    );
    expect(wrappedRight.x).toBeGreaterThanOrEqual(0);
    expect(wrappedRight.x).toBeLessThan(bounds.width);
    expect(wrappedRight.bx).toBeGreaterThanOrEqual(0);
    expect(wrappedRight.bx).toBeLessThan(bounds.width);

    const topEdge: ParticleState = {
      x: 200,
      y: -12,
      bx: -5,
      by: -12,
      vx: 0,
      vy: -1,
      angle: 0,
      driftAngle: Math.PI,
      driftSpeed: 0.5,
    };

    const wrappedTop = stepParticle(
      topEdge,
      { x: -9999, y: -9999, vx: 0, vy: 0, active: false },
      bounds
    );
    expect(wrappedTop.x).toBeGreaterThanOrEqual(0);
    expect(wrappedTop.x).toBeLessThan(bounds.width);
    expect(wrappedTop.y).toBeGreaterThanOrEqual(0);
    expect(wrappedTop.y).toBeLessThan(bounds.height);
    expect(wrappedTop.by).toBeGreaterThanOrEqual(0);
    expect(wrappedTop.by).toBeLessThan(bounds.height);
  });
});
