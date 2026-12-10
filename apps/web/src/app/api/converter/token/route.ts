import { handleConverterTokenRequest } from "@/lib/converter-token";

export const runtime = "nodejs";

/**
 * Mints a 120-second HS256 JWT for authenticated, allowlisted users uploading files to the converter.
 */
export async function POST(req: Request): Promise<Response> {
  return handleConverterTokenRequest(req);
}
