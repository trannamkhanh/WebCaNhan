import { handleSendTestDigestRequest } from "@/lib/digest/digest-server";

export const runtime = "nodejs";

export async function POST(req: Request): Promise<Response> {
  return handleSendTestDigestRequest(req);
}
