import { handleOcrRequest } from "@/lib/converter/ocr-server";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Extracts text from 1..3 prepared page images for authenticated, allowlisted users.
 */
export async function POST(req: Request): Promise<Response> {
  return handleOcrRequest(req);
}
