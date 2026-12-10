import { handleGenerateTestRequest } from "@/lib/toeic/gemini";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Generates TOEIC diagnostic, weakness drill, or mock test question sets for authenticated allowlisted users.
 */
export async function POST(req: Request): Promise<Response> {
  return handleGenerateTestRequest(req);
}
