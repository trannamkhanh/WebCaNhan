import { handleAnalyzeDiagnosticRequest } from "@/lib/toeic/gemini";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Analyzes graded TOEIC diagnostic results for authenticated allowlisted users.
 */
export async function POST(req: Request): Promise<Response> {
  return handleAnalyzeDiagnosticRequest(req);
}
