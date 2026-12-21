import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmailDigestModal } from "./email-digest-modal";

const authState = vi.hoisted(() => ({
  isDemoMode: false,
  user: { uid: "u-1", email: "khanh@example.com" } as {
    uid: string;
    email: string;
  } | null,
  getIdToken: vi.fn(async () => "mock-token"),
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useOptionalAuth: () => authState,
}));

describe("EmailDigestModal (Morning Email Reminder UI)", () => {
  beforeEach(() => {
    authState.isDemoMode = false;
    authState.user = { uid: "u-1", email: "khanh@example.com" };
    authState.getIdToken.mockResolvedValue("mock-token");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("loads preferences, toggles 07:00 schedule, sends test email, and contains zero banned jargon", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url === "/api/digest/preferences" && (!init?.method || init.method === "GET")) {
          return new Response(
            JSON.stringify({
              email: "khanh@example.com",
              preferences: {
                enabled: false,
                sendHourVn: 7,
                includeCalendar: true,
                includeProjects: true,
                includeToeic: true,
                lastSentDayKey: "2026-12-20",
                updatedAt: 1000,
              },
              resendConfigured: true,
              customDomainReady: true,
            }),
            { status: 200 }
          );
        }
        if (url === "/api/digest/preferences" && init?.method === "PUT") {
          const parsed = JSON.parse(String(init.body));
          return new Response(
            JSON.stringify({
              email: "khanh@example.com",
              preferences: {
                ...parsed,
                lastSentDayKey: "2026-12-20",
                updatedAt: 2000,
              },
              nextRun: "today",
              resendConfigured: true,
              customDomainReady: true,
            }),
            { status: 200 }
          );
        }
        if (url === "/api/digest/send-test" && init?.method === "POST") {
          return new Response(
            JSON.stringify({
              ok: true,
              sentTo: "khanh@example.com",
              emailId: "em_999",
              remainingTestsToday: 2,
            }),
            { status: 200 }
          );
        }
        return new Response("Not Found", { status: 404 });
      });

    const onClose = vi.fn();
    let container!: HTMLElement;
    await act(async () => {
      const rendered = render(
        <EmailDigestModal
          open={true}
          onClose={onClose}
          userEmail="khanh@example.com"
        />
      );
      container = rendered.container;
    });

    expect(container.textContent).not.toMatch(
      /\b(Firestore|Firebase|API|SDK|Vercel|Render|JSON|Zod|Resend)\b/
    );
    expect(screen.getByText("khanh@example.com")).toBeTruthy();
    expect(screen.getByText(/20\/12\/2026/)).toBeTruthy();

    const toggle = screen.getByRole("switch", {
      name: /Bật tự động nhắc việc qua email/i,
    });
    expect(toggle.getAttribute("aria-checked")).toBe("false");

    await act(async () => {
      fireEvent.click(toggle);
    });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/07:00 hôm nay/i)).toBeTruthy();

    // Pick custom evening hour 20:00 via quick preset pill
    const eveningPreset = screen.getByRole("button", { name: "20:00" });
    await act(async () => {
      fireEvent.click(eveningPreset);
    });
    expect(eveningPreset.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/Tự động nhắc việc lúc 20:00/i)).toBeTruthy();

    const sendBtn = screen.getByRole("button", {
      name: /Gửi thử email nhắc ngay/i,
    });
    await act(async () => {
      fireEvent.click(sendBtn);
    });

    expect(
      screen.getByText(/Đã gửi bản tin mẫu tới khanh@example\.com/i)
    ).toBeTruthy();
    expect(fetchSpy).toHaveBeenCalledTimes(4);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
