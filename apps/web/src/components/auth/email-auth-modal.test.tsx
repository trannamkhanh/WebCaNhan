import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmailAuthModal } from "./email-auth-modal";

describe("EmailAuthModal", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  function renderModal(
    overrides: Partial<React.ComponentProps<typeof EmailAuthModal>> = {}
  ) {
    const props: React.ComponentProps<typeof EmailAuthModal> = {
      open: true,
      initialMode: "signin",
      onClose: vi.fn(),
      onSignInWithEmail: vi.fn().mockResolvedValue(undefined),
      onSignUpWithEmail: vi.fn().mockResolvedValue(undefined),
      onSendPasswordReset: vi.fn().mockResolvedValue(undefined),
      onGoogleSignIn: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    };
    render(<EmailAuthModal {...props} />);
    return props;
  }

  it("validates email/password and submits sign-in cleanly", async () => {
    const props = renderModal();

    fireEvent.change(screen.getByLabelText("Địa chỉ email"), {
      target: { value: "invalid-email" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Đăng nhập bằng Email/i })
    );
    expect(screen.getByRole("alert").textContent).toContain("email hợp lệ");

    fireEvent.change(screen.getByLabelText("Địa chỉ email"), {
      target: { value: "  User@Example.COM " },
    });
    fireEvent.change(screen.getByLabelText("Mật khẩu"), {
      target: { value: "secret123" },
    });

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Đăng nhập bằng Email/i })
      );
      await Promise.resolve();
    });

    expect(props.onSignInWithEmail).toHaveBeenCalledWith(
      "user@example.com",
      "secret123"
    );
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("switches to sign-up tab, validates confirm password, and registers with display name", async () => {
    const props = renderModal();

    fireEvent.click(screen.getByRole("tab", { name: /Đăng ký mới/i }));
    fireEvent.change(screen.getByLabelText("Tên hiển thị"), {
      target: { value: "Minh Anh" },
    });
    fireEvent.change(screen.getByLabelText("Địa chỉ email"), {
      target: { value: "minh@school.edu.vn" },
    });
    fireEvent.change(screen.getByLabelText("Mật khẩu"), {
      target: { value: "pass1234" },
    });
    fireEvent.change(screen.getByLabelText("Nhập lại mật khẩu"), {
      target: { value: "different" },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Tạo tài khoản miễn phí/i })
    );
    expect(screen.getByRole("alert").textContent).toContain("chưa khớp");
    expect(props.onSignUpWithEmail).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Nhập lại mật khẩu"), {
      target: { value: "pass1234" },
    });

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Tạo tài khoản miễn phí/i })
      );
      await Promise.resolve();
    });

    expect(props.onSignUpWithEmail).toHaveBeenCalledWith(
      "minh@school.edu.vn",
      "pass1234",
      "Minh Anh"
    );
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("handles password reset flow and shows confirmation card", async () => {
    const props = renderModal();

    fireEvent.click(screen.getByRole("button", { name: /Quên mật khẩu/i }));
    fireEvent.change(screen.getByLabelText("Địa chỉ email"), {
      target: { value: "member@gmail.com" },
    });

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Gửi liên kết đặt lại mật khẩu/i })
      );
      await Promise.resolve();
    });

    expect(props.onSendPasswordReset).toHaveBeenCalledWith("member@gmail.com");
    expect(
      screen.getByText(/Đã gửi liên kết đặt lại mật khẩu/i)
    ).toBeTruthy();
  });

  it("closes on Escape and triggers Google shortcut", async () => {
    const props = renderModal();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Đăng nhập nhanh bằng Google/i })
      );
      await Promise.resolve();
    });
    expect(props.onGoogleSignIn).toHaveBeenCalledTimes(1);
  });
});
