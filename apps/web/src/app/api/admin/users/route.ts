import { handleListAdminUsersRequest } from "@/lib/admin/users-server";

export const runtime = "nodejs";

/**
 * Lists all registered workspace accounts (owner-only) with status and daily AI usage.
 */
export async function GET(req: Request): Promise<Response> {
  return handleListAdminUsersRequest(req);
}
