import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemberDialog } from "./member-dialog";

const subscribeMock = vi.fn();
const unsubscribeMock = vi.fn();
const blockEmailMock = vi.fn().mockResolvedValue(undefined);
const mockAuthHolder = vi.hoisted(() => ({
  value: null as {
    isOwner: boolean;
    isDemoMode: boolean;
    getIdToken: () => Promise<string>;
  } | null,
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useOptionalAuth: () => mockAuthHolder.value,
}));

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
  blockEmailAccess: (...args: unknown[]) => blockEmailMock(...args),
  removeAllowedEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
  mockAuthHolder.value = null;
  subscribeMock.mockClear();
  unsubscribeMock.mockClear();
  blockEmailMock.mockClear();
  vi.restoreAllMocks();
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

  it("loads all self-registered accounts from /api/admin/users for owner and supports 1-click lock", async () => {
    mockAuthHolder.value = {
      isOwner: true,
      isDemoMode: false,
      getIdToken: vi.fn().mockResolvedValue("owner-id-token"),
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          totalCount: 2,
          dayKey: "2026-12-16",
          users: [
            {
              uid: "u-owner",
              email: "owner@gmail.com",
              displayName: "Chủ nhà",
              emailVerified: true,
              providers: ["google"],
              createdAt: 1700000000000,
              lastSignInAt: 1700000000000,
              isOwner: true,
              blocked: false,
              aiUsedToday: 0,
              aiLimitToday: null,
            },
            {
              uid: "u-self",
              email: "trannamk56@gmail.com",
              displayName: "Khánh",
              emailVerified: true,
              providers: ["password"],
              createdAt: 1700000005000,
              lastSignInAt: 1700000005000,
              isOwner: false,
              blocked: false,
              aiUsedToday: 2,
              aiLimitToday: 5,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(
      <MemberDialog
        open={true}
        onClose={vi.fn()}
        ownerEmail="owner@gmail.com"
      />
    );

    await waitFor(() => {
      expect(screen.getByText("trannamk56@gmail.com")).toBeTruthy();
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/admin/users",
      expect.objectContaining({
        method: "GET",
        headers: { Authorization: "Bearer owner-id-token" },
      })
    );
    expect(screen.getByText("2/5 AI")).toBeTruthy();
    expect(screen.getByText("Email")).toBeTruthy();

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Tạm khóa trannamk56@gmail.com" })
      );
      await Promise.resolve();
    });

    expect(blockEmailMock).toHaveBeenCalledWith("trannamk56@gmail.com");
  });
});
