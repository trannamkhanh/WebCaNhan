import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemberDialog } from "./member-dialog";

const subscribeMock = vi.fn();
const unsubscribeMock = vi.fn();

vi.mock("@/lib/firebase/allowlist-client", () => ({
  subscribeAllowlist: (
    onData: (entries: unknown[]) => void,
    onError?: (err: Error) => void
  ) => {
    subscribeMock(onData, onError);
    onData([
      {
        email: "friend@gmail.com",
        enabled: true,
        role: "member",
        addedAt: 1000,
      },
    ]);
    return unsubscribeMock;
  },
  validateEmailInput: (raw: string) => {
    const trimmed = raw.trim().toLowerCase();
    return trimmed.includes("@") ? trimmed : null;
  },
  addAllowedEmail: vi.fn(),
  blockEmailAccess: vi.fn(),
  removeAllowedEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
  subscribeMock.mockClear();
  unsubscribeMock.mockClear();
});

describe("MemberDialog", () => {
  it("does not resubscribe or clear formError when onClose reference changes on re-render", () => {
    const firstClose = vi.fn();
    const secondClose = vi.fn();

    const { rerender } = render(
      <MemberDialog
        open={true}
        onClose={firstClose}
        ownerEmail="owner@gmail.com"
      />
    );

    expect(subscribeMock).toHaveBeenCalledTimes(1);

    const input = screen.getByLabelText("Mời thêm Gmail mới");
    fireEvent.change(input, { target: { value: "invalid-email" } });
    fireEvent.submit(input.closest("form")!);
    expect(
      screen.getByText("Vui lòng nhập địa chỉ Gmail hợp lệ.")
    ).toBeTruthy();

    rerender(
      <MemberDialog
        open={true}
        onClose={secondClose}
        ownerEmail="owner@gmail.com"
      />
    );

    expect(subscribeMock).toHaveBeenCalledTimes(1);
    expect(unsubscribeMock).not.toHaveBeenCalled();
    expect(
      screen.getByText("Vui lòng nhập địa chỉ Gmail hợp lệ.")
    ).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(firstClose).not.toHaveBeenCalled();
    expect(secondClose).toHaveBeenCalledTimes(1);
  });
});
