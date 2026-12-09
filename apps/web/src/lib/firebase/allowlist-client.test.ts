import { describe, expect, it } from "vitest";
import {
  checkSelfAllowed,
  removeAllowedEmail,
  validateEmailInput,
} from "./allowlist-client";

describe("validateEmailInput", () => {
  it("trims and lowercases valid email addresses", () => {
    expect(validateEmailInput("  Friend.Toeic@Gmail.COM ")).toBe(
      "friend.toeic@gmail.com"
    );
    expect(validateEmailInput("minh_123+toeic@example.co.uk")).toBe(
      "minh_123+toeic@example.co.uk"
    );
  });

  it("returns null for invalid or malformed email inputs", () => {
    expect(validateEmailInput("not-an-email")).toBeNull();
    expect(validateEmailInput("")).toBeNull();
    expect(validateEmailInput("   ")).toBeNull();
    expect(validateEmailInput("@gmail.com")).toBeNull();
    expect(validateEmailInput("user@localhost")).toBeNull();
    expect(validateEmailInput("a b@gmail.com")).toBeNull();
    expect(validateEmailInput("user@.com")).toBeNull();
  });
});

describe("removeAllowedEmail", () => {
  it("rejects malformed email inputs before touching Firestore", async () => {
    await expect(removeAllowedEmail("not-an-email")).rejects.toThrow(
      "Địa chỉ email không hợp lệ."
    );
    await expect(removeAllowedEmail("foo/bar@evil.com")).rejects.toThrow(
      "Địa chỉ email không hợp lệ."
    );
  });
});

describe("checkSelfAllowed", () => {
  it("immediately grants owner access when normalized email matches ownerEmail", async () => {
    const result = await checkSelfAllowed(
      "  Owner.User@Gmail.COM ",
      "owner.user@gmail.com"
    );
    expect(result).toEqual({ allowed: true, isOwner: true });
  });

  it("rejects empty emails without hitting Firestore", async () => {
    const result = await checkSelfAllowed("   ", "owner@gmail.com");
    expect(result).toEqual({ allowed: false, isOwner: false });
  });
});
