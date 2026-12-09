import { webcrypto } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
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

async function getSecretKey(
  secret: string,
  usage: "sign" | "verify"
): Promise<webcrypto.CryptoKey> {
  if (typeof secret !== "string" || secret.trim().length < MIN_SECRET_LENGTH) {
    throw new Error(
      `Converter shared secret must be at least ${MIN_SECRET_LENGTH} characters.`
    );
  }
  return webcrypto.subtle.importKey(
    "raw",
    Buffer.from(secret, "utf8"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage]
  );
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

  const key = await getSecretKey(secret, "sign");
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + Math.trunc(ttlSeconds);

  return new SignJWT({ uid: payload.uid, email: payload.email })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt(nowSec)
    .setExpirationTime(expSec)
    .sign(key);
}

/**
 * Verifies an HS256 converter JWT and extracts { uid, email }.
 */
export async function verifyConverterToken(
  token: string,
  secret: string
): Promise<ConverterTokenPayload> {
  const key = await getSecretKey(secret, "verify");
  if (typeof token !== "string" || !token.trim()) {
    throw new Error("Converter token is required.");
  }

  const { payload } = await jwtVerify(token, key, {
    algorithms: ["HS256"],
  });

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
