import { handleTtsRequest } from "@/lib/toeic/tts-server";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Synthesizes multi-accent TOEIC listening audio for authenticated allowlisted users.
 */
export async function POST(req: Request): Promise<Response> {
  return handleTtsRequest(req);
}
