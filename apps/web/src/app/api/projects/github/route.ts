import { handleGitHubProjectRequest } from "@/lib/projects/github-server";

export const runtime = "nodejs";
export const maxDuration = 20;

/**
 * Fetches read-only GitHub repository metadata, open PRs, open issues, and latest commits for authenticated users.
 */
export async function GET(req: Request): Promise<Response> {
  return handleGitHubProjectRequest(req);
}
