import { handleDocAssistRequest } from "@/lib/converter/doc-assistant-server";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Summarizes or polishes extracted academic document text for authenticated, allowlisted users.
 */
export async function POST(req: Request): Promise<Response> {
  return handleDocAssistRequest(req);
}
