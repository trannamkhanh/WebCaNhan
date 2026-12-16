import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, useTheme } from "../layout/theme-provider";
import {
  DARK_PARTICLE_PALETTE,
  LIGHT_PARTICLE_PALETTE,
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

  it("keeps anchors stationary while still repelling on cursor move when allowDrift is false", () => {
    const p: ParticleState = {
      x: 100,
      y: 100,
      bx: 100,
      by: 100,
      vx: 0,
      vy: 0,
      angle: 0,
      driftAngle: 0.4,
      driftSpeed: 0.3,
    };

    const idle = stepParticle(
      p,
      { x: -9999, y: -9999, vx: 0, vy: 0, active: false },
      bounds,
      { allowDrift: false }
    );
    expect(idle.bx).toBe(100);
    expect(idle.by).toBe(100);

    const pushed = stepParticle(
      p,
      { x: 115, y: 100, vx: -4, vy: 0, active: true },
      bounds,
      { allowDrift: false }
    );
    expect(pushed.bx).toBe(100);
    expect(pushed.x).toBeLessThan(100);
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
  const originalMatchMediaDescriptor = Object.getOwnPropertyDescriptor(
    window,
    "matchMedia"
  );

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.removeAttribute("data-preset");
    if (originalMatchMediaDescriptor) {
      Object.defineProperty(window, "matchMedia", originalMatchMediaDescriptor);
    } else {
      Reflect.deleteProperty(window, "matchMedia");
    }
  });

  it("renders vibrant Antigravity palette across theme switches without resetting listeners and still reacts to pointermove when reduced motion is enabled", () => {
    const fillStyles: string[] = [];
    const mockCtx = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      save: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      fill: vi.fn(() => {
        fillStyles.push(mockCtx.fillStyle);
      }),
      restore: vi.fn(),
      globalAlpha: 1,
      fillStyle: "",
    };

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D
    );

    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation(() => 42);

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
    expect(fillStyles.some((s) => LIGHT_PARTICLE_PALETTE.includes(s as (typeof LIGHT_PARTICLE_PALETTE)[number]))).toBe(true);
    expect(rafSpy).not.toHaveBeenCalled();

    // Pointer move wakes interactive spring response even under prefers-reduced-motion
    act(() => {
      window.dispatchEvent(
        new MouseEvent("pointermove", { clientX: 120, clientY: 140 })
      );
    });
    expect(rafSpy).toHaveBeenCalledTimes(1);

    act(() => {
      fireEvent.click(getByTestId("toggle"));
    });

    const resizeAddsAfter = winAddSpy.mock.calls.filter(
      ([evt]) => evt === "resize"
    ).length;
    expect(resizeAddsAfter).toBe(1);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(window.localStorage.getItem("nook-theme")).toBe("dark");
    expect(fillStyles.some((s) => DARK_PARTICLE_PALETTE.includes(s as (typeof DARK_PARTICLE_PALETTE)[number]))).toBe(true);
  });

  it("caps particles and skips requestAnimationFrame loop on compact/touch viewports while redrawing on theme change", () => {
    const origInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: 390,
    });

    const fillMock = vi.fn();
    const mockCtx = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      save: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      fill: fillMock,
      restore: vi.fn(),
      globalAlpha: 1,
      fillStyle: "",
    };

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D
    );

    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation(() => 99);

    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === "(pointer: coarse)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    function TouchHarness() {
      const { theme, toggleTheme } = useTheme();
      return React.createElement(
        "div",
        null,
        React.createElement(ParticleCanvas, { intensity: "subtle" }),
        React.createElement(
          "button",
          { type: "button", onClick: toggleTheme, "data-testid": "toggle-touch" },
          theme
        )
      );
    }

    try {
      const { getByTestId } = render(
        React.createElement(ThemeProvider, null, React.createElement(TouchHarness))
      );

      // Subtle intensity on touch/compact caps at 20 particles for the initial static frame
      expect(fillMock).toHaveBeenCalledTimes(20);
      expect(rafSpy).not.toHaveBeenCalled();

      act(() => {
        window.dispatchEvent(
          new MouseEvent("pointermove", { clientX: 100, clientY: 120 })
        );
      });
      expect(rafSpy).not.toHaveBeenCalled();

      // Theme switch redraws a static frame with the capped particle count
      fillMock.mockClear();
      act(() => {
        fireEvent.click(getByTestId("toggle-touch"));
      });
      expect(fillMock).toHaveBeenCalledTimes(20);
      expect(rafSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        writable: true,
        value: origInnerWidth,
      });
    }
  });

  it("renders nordic, paper, matrix, and rain presets and clears canvas when motion is turned off", () => {
    const arcMock = vi.fn();
    const fillMock = vi.fn();
    const strokeMock = vi.fn();
    const clearRectMock = vi.fn();
    const mockCtx = {
      setTransform: vi.fn(),
      clearRect: clearRectMock,
      save: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      roundRect: vi.fn(),
      arc: arcMock,
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      fill: fillMock,
      stroke: strokeMock,
      restore: vi.fn(),
      globalAlpha: 1,
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      lineCap: "round",
    };

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D
    );

    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation(() => 77);
    const cancelSpy = vi.spyOn(window, "cancelAnimationFrame");
    const winAddSpy = vi.spyOn(window, "addEventListener");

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

    function PresetHarness() {
      const { setPreset, setMotion } = useTheme();
      return React.createElement(
        "div",
        null,
        React.createElement(ParticleCanvas, { intensity: "subtle" }),
        React.createElement(
          "button",
          {
            type: "button",
            onClick: () => setPreset("nordic"),
            "data-testid": "p-nordic",
          },
          "nordic"
        ),
        React.createElement(
          "button",
          {
            type: "button",
            onClick: () => setPreset("paper"),
            "data-testid": "p-paper",
          },
          "paper"
        ),
        React.createElement(
          "button",
          {
            type: "button",
            onClick: () => setPreset("matrix"),
            "data-testid": "p-matrix",
          },
          "matrix"
        ),
        React.createElement(
          "button",
          {
            type: "button",
            onClick: () => setPreset("rain"),
            "data-testid": "p-rain",
          },
          "rain"
        ),
        React.createElement(
          "button",
          {
            type: "button",
            onClick: () => setMotion("off"),
            "data-testid": "m-off",
          },
          "off"
        )
      );
    }

    const { getByTestId } = render(
      React.createElement(ThemeProvider, null, React.createElement(PresetHarness))
    );

    arcMock.mockClear();
    act(() => {
      fireEvent.click(getByTestId("p-nordic"));
    });
    expect(arcMock).toHaveBeenCalled();

    fillMock.mockClear();
    act(() => {
      fireEvent.click(getByTestId("p-paper"));
    });
    expect(fillMock).toHaveBeenCalled();

    arcMock.mockClear();
    act(() => {
      fireEvent.click(getByTestId("p-matrix"));
    });
    expect(arcMock).toHaveBeenCalled();

    strokeMock.mockClear();
    act(() => {
      fireEvent.click(getByTestId("p-rain"));
    });
    expect(strokeMock).toHaveBeenCalled();

    // Turning motion off clears the canvas and cancels RAF without drawing
    clearRectMock.mockClear();
    fillMock.mockClear();
    strokeMock.mockClear();
    rafSpy.mockClear();
    act(() => {
      fireEvent.click(getByTestId("m-off"));
    });
    expect(cancelSpy).toHaveBeenCalled();
    expect(clearRectMock).toHaveBeenCalledTimes(1);
    expect(fillMock).not.toHaveBeenCalled();
    expect(strokeMock).not.toHaveBeenCalled();
    expect(rafSpy).not.toHaveBeenCalled();

    // Listeners were never duplicated across preset or motion transitions
    const resizeAdds = winAddSpy.mock.calls.filter(
      ([evt]) => evt === "resize"
    ).length;
    expect(resizeAdds).toBe(1);
  });
});
