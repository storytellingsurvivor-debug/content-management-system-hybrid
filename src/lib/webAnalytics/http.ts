import "server-only";

// Shared plumbing of the /api/analytics/* route handlers: admin check, JSON
// answers, typed errors. Responses are private and never cached by a CDN —
// they depend on the caller's credentials.

import { requireAdmin } from "./adminAuth";
import { AnalyticsError, toAnalyticsError } from "./reports";
import type { AnalyticsErrorBody } from "./model";

const NO_STORE = { "Cache-Control": "private, no-store" };

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export function errorResponse(error: unknown): Response {
  const typed = toAnalyticsError(error);
  if (typed.code === "internal") console.error("[analytics]", error);
  const body: AnalyticsErrorBody = {
    error: { code: typed.code, message: typed.message, retryable: typed.retryable },
  };
  return json(body, typed.status);
}

export async function handle(
  request: Request,
  run: (params: URLSearchParams) => Promise<unknown>,
): Promise<Response> {
  try {
    await requireAdmin(request);
    return json(await run(new URL(request.url).searchParams));
  } catch (error) {
    return errorResponse(error);
  }
}

export function invalid(message: string): never {
  throw new AnalyticsError("invalid_request", message);
}
