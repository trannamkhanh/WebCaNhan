import { handleGetAiQuotaRequest } from "@/lib/ai/quota";

export const runtime = "nodejs";

/**
 * Returns the authenticated user's daily AI quota status (5/day for regular users, unlimited for owner).
 */
export async function GET(req: Request): Promise<Response> {
  return handleGetAiQuotaRequest(req);
}
