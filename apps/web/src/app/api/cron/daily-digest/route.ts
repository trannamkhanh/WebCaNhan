import { handleCronDailyDigestRequest } from "@/lib/digest/digest-server";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<Response> {
  return handleCronDailyDigestRequest(req);
}
