import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, useTheme } from "../layout/theme-provider";
import {
  ParticleCanvas,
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

describe("ThemeProvider and ParticleCanvas integration", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
  });

  it("toggles theme via effect without resetting ParticleCanvas listeners and registers pointerleave on document", () => {
    const strokeStyles: string[] = [];
    const mockCtx = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(() => {
        strokeStyles.push(mockCtx.strokeStyle);
      }),
      lineCap: "butt",
      lineWidth: 1,
      strokeStyle: "",
    };

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D
    );

    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    const winAddSpy = vi.spyOn(window, "addEventListener");
    const docAddSpy = vi.spyOn(document, "addEventListener");

    function Harness() {
      const { theme, toggleTheme } = useTheme();
      return React.createElement(
        "div",
        null,
        React.createElement(ParticleCanvas, { intensity: "subtle" }),
        React.createElement(
          "button",
          { type: "button", onClick: toggleTheme, "data-testid": "toggle" },
          theme
        )
      );
    }

    const { getByTestId } = render(
      React.createElement(ThemeProvider, null, React.createElement(Harness))
    );

    const resizeAddsBefore = winAddSpy.mock.calls.filter(
      ([evt]) => evt === "resize"
    ).length;
    const winPointerLeaveAdds = winAddSpy.mock.calls.filter(
      ([evt]) => evt === "pointerleave"
    ).length;
    const docPointerLeaveAdds = docAddSpy.mock.calls.filter(
      ([evt]) => evt === "pointerleave"
    ).length;

    expect(resizeAddsBefore).toBe(1);
    expect(winPointerLeaveAdds).toBe(0);
    expect(docPointerLeaveAdds).toBe(1);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(strokeStyles.some((s) => s.includes("24, 24, 27"))).toBe(true);

    act(() => {
      fireEvent.click(getByTestId("toggle"));
    });

    const resizeAddsAfter = winAddSpy.mock.calls.filter(
      ([evt]) => evt === "resize"
    ).length;
    expect(resizeAddsAfter).toBe(1);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(window.localStorage.getItem("nook-theme")).toBe("dark");
    expect(strokeStyles.some((s) => s.includes("244, 244, 245"))).toBe(true);
  });
});
