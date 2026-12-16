import { describe, expect, it } from "vitest";
import { AuthError } from "@/lib/firebase/admin";
import { handleListAdminUsersRequest } from "./users-server";

describe("handleListAdminUsersRequest", () => {
  it("returns 401 when unauthenticated and 403 for non-owner accounts", async () => {
    const req = new Request("http://localhost/api/admin/users");

    const unauthRes = await handleListAdminUsersRequest(req, {
      verifyRequest: async () => {
        throw new AuthError("Missing header", 401, "UNAUTHORIZED");
      },
    });
    expect(unauthRes.status).toBe(401);

    const memberRes = await handleListAdminUsersRequest(req, {
      verifyRequest: async () => ({
        uid: "u-member",
        email: "friend@gmail.com",
        isOwner: false,
      }),
    });
    expect(memberRes.status).toBe(403);
  });

  it("lists all registered accounts sorted owner-first with providers, block status, and today AI counts", async () => {
    const req = new Request("http://localhost/api/admin/users");
    const fixedNow = () => Date.UTC(2026, 11, 16, 10, 0, 0);

    const res = await handleListAdminUsersRequest(req, {
      verifyRequest: async () => ({
        uid: "u-owner",
        email: "owner@gmail.com",
        isOwner: true,
      }),
      ownerEmail: "owner@gmail.com",
      now: fixedNow,
      listAuthUsers: async () => [
        {
          uid: "u-2",
          email: "Blocked@School.EDU",
          displayName: "Blocked User",
          emailVerified: false,
          disabled: false,
          providerData: [{ providerId: "password" }],
          metadata: {
            creationTime: "Tue, 15 Dec 2026 10:00:00 GMT",
            lastSignInTime: "Tue, 15 Dec 2026 11:00:00 GMT",
          },
        },
        {
          uid: "u-owner",
          email: "owner@gmail.com",
          displayName: "Owner",
          emailVerified: true,
          disabled: false,
          providerData: [{ providerId: "google.com" }],
          metadata: {
            creationTime: "Thu, 10 Dec 2026 02:15:18 GMT",
          },
        },
        {
          uid: "u-3",
          email: "newfriend@gmail.com",
          displayName: "New Friend",
          emailVerified: true,
          disabled: false,
          providerData: [{ providerId: "password" }],
          metadata: {
            creationTime: "Wed, 16 Dec 2026 09:00:00 GMT",
          },
        },
      ],
      listBlockedEmails: async () => new Set(["blocked@school.edu"]),
      listTodayAiCounts: async () => new Map([["u-3", 2]]),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      totalCount: number;
      dayKey: string;
      users: Array<{
        email: string;
        isOwner: boolean;
        blocked: boolean;
        providers: string[];
        aiUsedToday: number;
        aiLimitToday: number | null;
      }>;
    };

    expect(body.totalCount).toBe(3);
    expect(body.dayKey).toBe("2026-12-16");
    expect(body.users.map((u) => u.email)).toEqual([
      "owner@gmail.com",
      "newfriend@gmail.com",
      "blocked@school.edu",
    ]);
    expect(body.users[0]).toMatchObject({
      isOwner: true,
      blocked: false,
      providers: ["google"],
      aiLimitToday: null,
    });
    expect(body.users[1]).toMatchObject({
      isOwner: false,
      blocked: false,
      providers: ["password"],
      aiUsedToday: 2,
      aiLimitToday: 5,
    });
    expect(body.users[2]).toMatchObject({
      isOwner: false,
      blocked: true,
      providers: ["password"],
      aiUsedToday: 0,
      aiLimitToday: 5,
    });
  });
});
