import { afterEach, describe, expect, it } from "vitest";
import {
  AuthError,
  extractBearerToken,
  getAdminApp,
  isEmailAllowed,
  normalizeEmail,
  parseServiceAccountJson,
  verifyRequestWithDeps,
} from "../firebase/admin";
import { isFirebaseConfigured } from "../firebase/client";
import {
  handleConverterTokenRequest,
  mintConverterToken,
  verifyConverterToken,
} from "../converter-token";

const VALID_SECRET = "test-converter-shared-secret-32-chars-min";

describe("normalizeEmail & isEmailAllowed", () => {
  it("normalizes mixed-case emails with surrounding whitespace", () => {
    expect(normalizeEmail("  Minh@Gmail.COM ")).toBe("minh@gmail.com");
    expect(normalizeEmail("   ")).toBe("");
  });

  it("grants owner, allowlisted member, and denies uninvited or empty emails", async () => {
    let allowlistChecked = false;
    const ownerRes = await isEmailAllowed(
      "Owner@Gmail.com",
      "  owner@gmail.com ",
      async () => {
        allowlistChecked = true;
        return false;
      }
    );
    expect(ownerRes).toEqual({ allowed: true, isOwner: true });
    expect(allowlistChecked).toBe(false);

    let receivedEmail = "";
    const memberRes = await isEmailAllowed(
      "Friend@Gmail.COM",
      "owner@gmail.com",
      async (emailLower) => {
        receivedEmail = emailLower;
        return emailLower === "friend@gmail.com";
      }
    );
    expect(receivedEmail).toBe("friend@gmail.com");
    expect(memberRes).toEqual({ allowed: true, isOwner: false });

    const deniedRes = await isEmailAllowed(
      "stranger@gmail.com",
      "owner@gmail.com",
      async () => false
    );
    expect(deniedRes).toEqual({ allowed: false, isOwner: false });

    const emptyRes = await isEmailAllowed("   ", "", async () => true);
    expect(emptyRes).toEqual({ allowed: false, isOwner: false });
  });
});

describe("converter HS256 JWT minting & verification", () => {
  it("mints and verifies a 120s HS256 JWT round-trip", async () => {
    const token = await mintConverterToken(
      { uid: "u1", email: "minh@gmail.com" },
      VALID_SECRET,
      120
    );
    const verified = await verifyConverterToken(token, VALID_SECRET);
    expect(verified).toEqual({ uid: "u1", email: "minh@gmail.com" });
  });

  it("rejects wrong secret and expired tokens", async () => {
    const token = await mintConverterToken(
      { uid: "u1", email: "minh@gmail.com" },
      VALID_SECRET,
      120
    );
    await expect(
      verifyConverterToken(token, "wrong-converter-shared-secret-32-chars")
    ).rejects.toThrow();

    const expiredToken = await mintConverterToken(
      { uid: "u1", email: "minh@gmail.com" },
      VALID_SECRET,
      -1
    );
    await expect(
      verifyConverterToken(expiredToken, VALID_SECRET)
    ).rejects.toThrow();
  });

  it("throws cleanly on missing or short secret", async () => {
    await expect(
      mintConverterToken({ uid: "u1", email: "minh@gmail.com" }, "")
    ).rejects.toThrow(/32/);
    await expect(
      mintConverterToken({ uid: "u1", email: "minh@gmail.com" }, "too-short")
    ).rejects.toThrow(/32/);
    await expect(
      verifyConverterToken("a.b.c", "short")
    ).rejects.toThrow(/32/);
  });
});

describe("extractBearerToken & verifyRequestWithDeps", () => {
  it("throws 401 when Authorization Bearer header is missing or malformed", () => {
    const missingReq = new Request("http://localhost/api/test");
    expect(() => extractBearerToken(missingReq)).toThrowError(AuthError);
    try {
      extractBearerToken(missingReq);
    } catch (err) {
      expect(err).toBeInstanceOf(AuthError);
      expect((err as AuthError).status).toBe(401);
    }

    const basicReq = new Request("http://localhost/api/test", {
      headers: { Authorization: "Basic dXNlcjpwYXNz" },
    });
    expect(() => extractBearerToken(basicReq)).toThrowError(AuthError);

    const emptyBearerReq = new Request("http://localhost/api/test", {
      headers: { Authorization: "Bearer   " },
    });
    expect(() => extractBearerToken(emptyBearerReq)).toThrowError(AuthError);

    const validReq = new Request("http://localhost/api/test", {
      headers: { Authorization: "Bearer id-token-123" },
    });
    expect(extractBearerToken(validReq)).toBe("id-token-123");
  });

  it("enforces 401 invalid token, 403 unverified email, 403 uninvited, and passes allowlisted/owner users", async () => {
    const reqWithToken = new Request("http://localhost/api/test", {
      headers: { Authorization: "Bearer raw-id-token" },
    });

    await expect(
      verifyRequestWithDeps(reqWithToken, {
        ownerEmail: "owner@gmail.com",
        verifyIdToken: async () => {
          throw new Error("bad signature");
        },
        checkAllowlistDoc: async () => true,
      })
    ).rejects.toMatchObject({ status: 401 });

    await expect(
      verifyRequestWithDeps(reqWithToken, {
        ownerEmail: "owner@gmail.com",
        verifyIdToken: async () => ({
          uid: "u1",
          email: "owner@gmail.com",
          email_verified: false,
        }),
        checkAllowlistDoc: async () => true,
      })
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      verifyRequestWithDeps(reqWithToken, {
        ownerEmail: "owner@gmail.com",
        verifyIdToken: async () => ({
          uid: "u2",
          email: "Stranger@Gmail.com",
          email_verified: true,
        }),
        checkAllowlistDoc: async () => false,
      })
    ).rejects.toMatchObject({ status: 403 });

    const memberIdentity = await verifyRequestWithDeps(reqWithToken, {
      ownerEmail: "owner@gmail.com",
      verifyIdToken: async () => ({
        uid: "u3",
        email: "Friend@Gmail.COM",
        email_verified: true,
      }),
      checkAllowlistDoc: async (emailLower) => emailLower === "friend@gmail.com",
    });
    expect(memberIdentity).toEqual({
      uid: "u3",
      email: "friend@gmail.com",
      isOwner: false,
    });

    const selfSignupUnverified = await verifyRequestWithDeps(reqWithToken, {
      ownerEmail: "owner@gmail.com",
      verifyIdToken: async () => ({
        uid: "u4",
        email: "NewStudent@School.EDU",
        email_verified: false,
      }),
      checkAllowlistDoc: async () => true,
    });
    expect(selfSignupUnverified).toEqual({
      uid: "u4",
      email: "newstudent@school.edu",
      isOwner: false,
    });

    const ownerIdentity = await verifyRequestWithDeps(reqWithToken, {
      ownerEmail: "OWNER@gmail.com",
      verifyIdToken: async () => ({
        uid: "u1",
        email: "Owner@Gmail.COM",
        email_verified: true,
      }),
      checkAllowlistDoc: async () => false,
    });
    expect(ownerIdentity).toEqual({
      uid: "u1",
      email: "owner@gmail.com",
      isOwner: true,
    });
  });
});

describe("parseServiceAccountJson", () => {
  const sampleServiceAccount = {
    project_id: "nook-demo",
    client_email: "firebase-adminsdk@nook-demo.iam.gserviceaccount.com",
    private_key: "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n",
  };

  it("parses raw JSON and base64-encoded JSON service accounts", () => {
    const rawJson = JSON.stringify(sampleServiceAccount);
    const fromRaw = parseServiceAccountJson(rawJson);
    expect(fromRaw).toEqual({
      projectId: "nook-demo",
      clientEmail: "firebase-adminsdk@nook-demo.iam.gserviceaccount.com",
      privateKey: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n",
    });

    const encoded = Buffer.from(rawJson, "utf8").toString("base64");
    const fromBase64 = parseServiceAccountJson(encoded);
    expect(fromBase64).toEqual(fromRaw);
  });

  it("throws AuthError(500) on empty or malformed service account input", () => {
    expect(() => parseServiceAccountJson("")).toThrowError(AuthError);
    try {
      parseServiceAccountJson("not-json-or-valid-base64");
    } catch (err) {
      expect(err).toBeInstanceOf(AuthError);
      expect((err as AuthError).status).toBe(500);
    }
  });

  it("wraps cert()/initializeApp failures in getAdminApp() as AuthError(500, SERVER_CONFIG_ERROR)", () => {
    const prevSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      project_id: "nook-demo",
      client_email: "firebase-adminsdk@nook-demo.iam.gserviceaccount.com",
      private_key: "invalid-non-pem-private-key",
    });

    try {
      expect(() => getAdminApp()).toThrowError(AuthError);
      try {
        getAdminApp();
      } catch (err) {
        expect(err).toBeInstanceOf(AuthError);
        expect((err as AuthError).status).toBe(500);
        expect((err as AuthError).code).toBe("SERVER_CONFIG_ERROR");
      }
    } finally {
      if (prevSa === undefined) {
        delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      } else {
        process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevSa;
      }
    }
  });
});

describe("isFirebaseConfigured", () => {
  const prevEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it("returns false when any public Firebase env variable is missing and true when all are set", () => {
    delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    delete process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;
    delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    delete process.env.NEXT_PUBLIC_FIREBASE_APP_ID;
    expect(isFirebaseConfigured()).toBe(false);

    process.env.NEXT_PUBLIC_FIREBASE_API_KEY = "AIzaTest";
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN = "nook.firebaseapp.com";
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "nook";
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID = "1:123:web:abc";
    expect(isFirebaseConfigured()).toBe(true);
  });
});

describe("handleConverterTokenRequest", () => {
  it("returns 200 with 120s verifiable token and converterBaseUrl for authorized requests", async () => {
    const req = new Request("http://localhost/api/converter/token", {
      method: "POST",
      headers: { Authorization: "Bearer valid-firebase-token" },
    });

    const res = await handleConverterTokenRequest(req, {
      verifyRequest: async () => ({
        uid: "u1",
        email: "minh@gmail.com",
        isOwner: true,
      }),
      converterSecret: VALID_SECRET,
      converterBaseUrl: "https://converter.example.com/",
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as {
      token: string;
      expiresIn: number;
      converterBaseUrl: string;
    };
    expect(body.expiresIn).toBe(120);
    expect(body.converterBaseUrl).toBe("https://converter.example.com");
    await expect(verifyConverterToken(body.token, VALID_SECRET)).resolves.toEqual({
      uid: "u1",
      email: "minh@gmail.com",
    });
  });

  it("returns 401/403 on AuthError and 500 when converter config is missing", async () => {
    const req = new Request("http://localhost/api/converter/token", {
      method: "POST",
    });

    const unauthRes = await handleConverterTokenRequest(req, {
      verifyRequest: async () => {
        throw new AuthError("Missing token", 401, "UNAUTHORIZED");
      },
      converterSecret: VALID_SECRET,
      converterBaseUrl: "http://localhost:8000",
    });
    expect(unauthRes.status).toBe(401);
    expect(await unauthRes.json()).toEqual({
      error: "Missing token",
      code: "UNAUTHORIZED",
    });

    const forbiddenRes = await handleConverterTokenRequest(req, {
      verifyRequest: async () => {
        throw new AuthError("Not allowlisted", 403, "FORBIDDEN");
      },
      converterSecret: VALID_SECRET,
      converterBaseUrl: "http://localhost:8000",
    });
    expect(forbiddenRes.status).toBe(403);
    expect(await forbiddenRes.json()).toEqual({
      error: "Not allowlisted",
      code: "FORBIDDEN",
    });

    const misconfigRes = await handleConverterTokenRequest(req, {
      verifyRequest: async () => ({
        uid: "u1",
        email: "minh@gmail.com",
        isOwner: true,
      }),
      converterSecret: "short",
      converterBaseUrl: "http://localhost:8000",
    });
    expect(misconfigRes.status).toBe(500);
    expect(await misconfigRes.json()).toMatchObject({
      code: "CONVERTER_NOT_CONFIGURED",
    });

    const missingUrlRes = await handleConverterTokenRequest(req, {
      verifyRequest: async () => ({
        uid: "u1",
        email: "minh@gmail.com",
        isOwner: true,
      }),
      converterSecret: VALID_SECRET,
      converterBaseUrl: "   ",
    });
    expect(missingUrlRes.status).toBe(500);
    expect(await missingUrlRes.json()).toMatchObject({
      code: "CONVERTER_NOT_CONFIGURED",
    });
  });

  it("falls back to NEXT_PUBLIC_CONVERTER_BASE_URL when CONVERTER_BASE_URL is whitespace and catches mintConverterToken errors", async () => {
    const prevBase = process.env.CONVERTER_BASE_URL;
    const prevPublicBase = process.env.NEXT_PUBLIC_CONVERTER_BASE_URL;
    const prevSecret = process.env.CONVERTER_SHARED_SECRET;

    process.env.CONVERTER_BASE_URL = "   ";
    process.env.NEXT_PUBLIC_CONVERTER_BASE_URL = "https://public-conv.example.com/";
    process.env.CONVERTER_SHARED_SECRET = VALID_SECRET;

    try {
      const okReq = new Request("http://localhost/api/converter/token", {
        method: "POST",
      });
      const okRes = await handleConverterTokenRequest(okReq, {
        verifyRequest: async () => ({
          uid: "u1",
          email: "minh@gmail.com",
          isOwner: true,
        }),
      });
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get("cache-control")).toBe("no-store");
      expect(await okRes.json()).toMatchObject({
        converterBaseUrl: "https://public-conv.example.com",
      });

      const mintFailRes = await handleConverterTokenRequest(okReq, {
        verifyRequest: async () => ({
          uid: "",
          email: "minh@gmail.com",
          isOwner: true,
        }),
        converterSecret: VALID_SECRET,
        converterBaseUrl: "https://conv.example.com",
      });
      expect(mintFailRes.status).toBe(500);
      expect(mintFailRes.headers.get("cache-control")).toBe("no-store");
      expect(await mintFailRes.json()).toMatchObject({
        code: "INTERNAL_ERROR",
      });
    } finally {
      if (prevBase === undefined) delete process.env.CONVERTER_BASE_URL;
      else process.env.CONVERTER_BASE_URL = prevBase;

      if (prevPublicBase === undefined) delete process.env.NEXT_PUBLIC_CONVERTER_BASE_URL;
      else process.env.NEXT_PUBLIC_CONVERTER_BASE_URL = prevPublicBase;

      if (prevSecret === undefined) delete process.env.CONVERTER_SHARED_SECRET;
      else process.env.CONVERTER_SHARED_SECRET = prevSecret;
    }
  });
});
