import {
  handleGetDigestPreferencesRequest,
  handleUpdateDigestPreferencesRequest,
} from "@/lib/digest/digest-server";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<Response> {
  return handleGetDigestPreferencesRequest(req);
}

export async function PUT(req: Request): Promise<Response> {
  return handleUpdateDigestPreferencesRequest(req);
}
