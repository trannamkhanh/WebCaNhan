import { handleGenerateTestRequest } from "@/lib/toeic/gemini";

export const runtime = "nodejs";

/**
 * Generates a fresh 16-question TOEIC diagnostic mini-test for authenticated allowlisted users.
 */
export async function POST(req: Request): Promise<Response> {
  return handleGenerateTestRequest(req);
}
