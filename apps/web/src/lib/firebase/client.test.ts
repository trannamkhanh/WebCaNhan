import { describe, expect, it } from "vitest";
import { resolveFirebaseAuthDomain } from "./client";

describe("resolveFirebaseAuthDomain", () => {
  const defaultDomain = "nook-workspace-bc92f.firebaseapp.com";

  it("switches to the current hostname when listed in sameOriginHostsCsv", () => {
    expect(
      resolveFirebaseAuthDomain(
        defaultDomain,
        "nook-desk.vercel.app",
        "nook-desk.vercel.app"
      )
    ).toBe("nook-desk.vercel.app");
  });

  it("matches case-insensitively and supports comma-separated host lists", () => {
    expect(
      resolveFirebaseAuthDomain(
        defaultDomain,
        " example.com , NOOK-DESK.VERCEL.APP ",
        "nook-desk.vercel.app"
      )
    ).toBe("nook-desk.vercel.app");
  });

  it("keeps the default firebaseapp authDomain on localhost, preview URLs, or unlisted aliases", () => {
    expect(
      resolveFirebaseAuthDomain(
        defaultDomain,
        "nook-desk.vercel.app",
        "localhost"
      )
    ).toBe(defaultDomain);

    expect(
      resolveFirebaseAuthDomain(
        defaultDomain,
        "nook-desk.vercel.app",
        "web-ca-nhan-eight.vercel.app"
      )
    ).toBe(defaultDomain);

    expect(
      resolveFirebaseAuthDomain(
        defaultDomain,
        "nook-desk.vercel.app",
        "nook-desk-git-preview.vercel.app"
      )
    ).toBe(defaultDomain);
  });

  it("keeps default authDomain during SSR or when sameOriginHostsCsv is empty", () => {
    expect(
      resolveFirebaseAuthDomain(defaultDomain, "nook-desk.vercel.app", undefined)
    ).toBe(defaultDomain);

    expect(
      resolveFirebaseAuthDomain(defaultDomain, "", "nook-desk.vercel.app")
    ).toBe(defaultDomain);
  });
});
