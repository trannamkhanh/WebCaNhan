import { createHmac, timingSafeEqual } from "node:crypto";
import {
  AuthError,
  verifyAllowedRequest,
  type VerifiedUserIdentity,
} from "./firebase/admin";

export const CONVERTER_TOKEN_TTL_SECONDS = 120;
const MIN_SECRET_LENGTH = 32;

export interface ConverterTokenPayload {
  uid: string;
  email: string;
}

export interface ConverterTokenRouteDeps {
  verifyRequest: (req: Request) => Promise<VerifiedUserIdentity>;
  converterSecret: string;
  converterBaseUrl: string;
}

function assertValidSecret(secret: string): Buffer {
  if (typeof secret !== "string" || secret.trim().length < MIN_SECRET_LENGTH) {
    throw new Error(
      `Converter shared secret must be at least ${MIN_SECRET_LENGTH} characters.`
    );
  }
  return Buffer.from(secret, "utf8");
}

function encodeBase64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) {
    throw new Error("Invalid base64url segment in converter token.");
  }
  const raw = Buffer.from(segment, "base64url").toString("utf8");
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Converter token segment must decode to a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

function signHs256(signingInput: string, secretBuf: Buffer): Buffer {
  return createHmac("sha256", secretBuf).update(signingInput, "utf8").digest();
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Mints a short-lived HS256 JWT containing { uid, email } for the Python converter service.
 */
export async function mintConverterToken(
  payload: ConverterTokenPayload,
  secret: string,
  ttlSeconds: number = CONVERTER_TOKEN_TTL_SECONDS
): Promise<string> {
  if (!payload.uid || !payload.email) {
    throw new Error("Converter token payload requires non-empty uid and email.");
  }
  if (!Number.isFinite(ttlSeconds)) {
    throw new Error("Converter token TTL must be a finite number.");
  }

  const secretBuf = assertValidSecret(secret);
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + Math.trunc(ttlSeconds);

  const headerPart = encodeBase64UrlJson({ alg: "HS256", typ: "JWT" });
  const payloadPart = encodeBase64UrlJson({
    uid: payload.uid,
    email: payload.email,
    iat: nowSec,
    exp: expSec,
  });
  const signingInput = `${headerPart}.${payloadPart}`;
  const signaturePart = signHs256(signingInput, secretBuf).toString("base64url");

  return `${signingInput}.${signaturePart}`;
}

/**
 * Verifies an HS256 converter JWT and extracts { uid, email }.
 */
export async function verifyConverterToken(
  token: string,
  secret: string
): Promise<ConverterTokenPayload> {
  const secretBuf = assertValidSecret(secret);
  if (typeof token !== "string" || !token.trim()) {
    throw new Error("Converter token is required.");
  }

  const parts = token.trim().split(".");
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    throw new Error("Malformed converter JWT.");
  }

  const [headerPart, payloadPart, signaturePart] = parts;
  if (!/^[A-Za-z0-9_-]+$/.test(signaturePart)) {
    throw new Error("Malformed converter JWT signature.");
  }

  const header = decodeBase64UrlJson(headerPart);
  if (header.alg !== "HS256") {
    throw new Error("Unsupported converter JWT algorithm.");
  }

  const expectedSig = signHs256(`${headerPart}.${payloadPart}`, secretBuf);
  const providedSig = Buffer.from(signaturePart, "base64url");
  if (
    providedSig.length !== expectedSig.length ||
    !timingSafeEqual(expectedSig, providedSig) ||
    expectedSig.toString("base64url") !== signaturePart
  ) {
    throw new Error("Invalid converter token signature.");
  }

  const payload = decodeBase64UrlJson(payloadPart);
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    throw new Error("Converter token is missing exp claim.");
  }
  if (nowSec >= payload.exp) {
    throw new Error("Converter token has expired.");
  }

  if (
    typeof payload.uid !== "string" ||
    !payload.uid ||
    typeof payload.email !== "string" ||
    !payload.email
  ) {
    throw new Error("Converter token payload is missing uid or email.");
  }

  return {
    uid: payload.uid,
    email: payload.email,
  };
}

/**
 * Handles POST /api/converter/token with injectable dependencies for unit testing.
 */
export async function handleConverterTokenRequest(
  req: Request,
  overrides?: Partial<ConverterTokenRouteDeps>
): Promise<Response> {
  const verifyRequest = overrides?.verifyRequest ?? verifyAllowedRequest;

  let identity: VerifiedUserIdentity;
  try {
    identity = await verifyRequest(req);
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonResponse({ error: err.message, code: err.code }, err.status);
    }
    return jsonResponse(
      { error: "Authentication verification failed.", code: "INTERNAL_ERROR" },
      500
    );
  }

  const secret =
    overrides?.converterSecret ?? process.env.CONVERTER_SHARED_SECRET ?? "";
  const rawConverterBaseUrl =
    overrides?.converterBaseUrl !== undefined
      ? overrides.converterBaseUrl
      : process.env.CONVERTER_BASE_URL?.trim() ||
        process.env.NEXT_PUBLIC_CONVERTER_BASE_URL?.trim() ||
        "";
  const converterBaseUrl = rawConverterBaseUrl.trim().replace(/\/+$/, "");

  if (secret.trim().length < MIN_SECRET_LENGTH || !converterBaseUrl) {
    return jsonResponse(
      {
        error: "Converter service is not configured.",
        code: "CONVERTER_NOT_CONFIGURED",
      },
      500
    );
  }

  let token: string;
  try {
    token = await mintConverterToken(
      { uid: identity.uid, email: identity.email },
      secret,
      CONVERTER_TOKEN_TTL_SECONDS
    );
  } catch (err) {
    const message =
      err instanceof Error && err.message
        ? err.message
        : "Failed to mint converter token.";
    return jsonResponse({ error: message, code: "INTERNAL_ERROR" }, 500);
  }

  return jsonResponse(
    {
      token,
      expiresIn: CONVERTER_TOKEN_TTL_SECONDS,
      converterBaseUrl,
    },
    200
  );
}
