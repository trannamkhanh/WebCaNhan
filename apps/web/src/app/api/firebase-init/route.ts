import { NextResponse } from "next/server";
import { resolveFirebaseAuthDomain } from "@/lib/firebase/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Serves the public Firebase Web SDK init JSON at `/__/firebase/init.json`
 * (via Next.js rewrite) for Firebase's same-origin `/__/auth/handler` script.
 * Contains strictly public client keys — never any server secret.
 */
export function GET(request: Request) {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() ?? "";
  const configuredAuthDomain =
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() ?? "";
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ?? "";
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim() ?? "";

  if (!apiKey || !configuredAuthDomain || !projectId || !appId) {
    return NextResponse.json(
      { error: "Firebase client configuration is unavailable." },
      { status: 404 }
    );
  }

  const sameOriginHostsCsv =
    process.env.NEXT_PUBLIC_SAME_ORIGIN_AUTH_HOSTS?.trim() ?? "";
  const rawHost =
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    "";
  const hostname = rawHost.split(",")[0]?.trim().split(":")[0] ?? "";

  const authDomain = resolveFirebaseAuthDomain(
    configuredAuthDomain,
    sameOriginHostsCsv,
    hostname
  );

  return NextResponse.json(
    {
      apiKey,
      authDomain,
      projectId,
      appId,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
