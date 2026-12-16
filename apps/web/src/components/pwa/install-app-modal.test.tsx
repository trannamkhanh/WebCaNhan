import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ANDROID_APK_DOWNLOAD_URL,
  InstallAppModal,
} from "./install-app-modal";

describe("InstallAppModal (PWA + Android APK dual install UX)", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows native PWA install trigger when prompt is available and direct Android APK download link", () => {
    const onClose = vi.fn();
    const onTriggerNativeInstall = vi.fn();

    const { container } = render(
      <InstallAppModal
        open={true}
        onClose={onClose}
        canPromptNativeInstall={true}
        onTriggerNativeInstall={onTriggerNativeInstall}
      />
    );

    // Zero internal technical jargon
    expect(container.textContent).not.toMatch(
      /\b(Firestore|Firebase|API|SDK|Vercel|Render|JSON|Zod)\b/
    );

    const installBtn = screen.getByRole("button", {
      name: /Cài đặt ứng dụng ngay/i,
    });
    fireEvent.click(installBtn);
    expect(onTriggerNativeInstall).toHaveBeenCalledTimes(1);

    const apkLink = screen.getByRole("link", {
      name: /Tải tệp nook\.apk cho Android/i,
    });
    expect(apkLink.getAttribute("href")).toBe(ANDROID_APK_DOWNLOAD_URL);

    const privacyLink = screen.getByRole("link", {
      name: /Chính sách quyền riêng tư/i,
    });
    expect(privacyLink.getAttribute("href")).toBe("/privacy");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows step-by-step browser install instructions when native install prompt is unavailable", () => {
    render(
      <InstallAppModal
        open={true}
        onClose={vi.fn()}
        canPromptNativeInstall={false}
      />
    );

    expect(screen.getByText(/Android \(Chrome \/ Brave\)/i)).toBeTruthy();
    expect(screen.getByText(/iPhone \/ iPad \(Safari\)/i)).toBeTruthy();
  });
});
