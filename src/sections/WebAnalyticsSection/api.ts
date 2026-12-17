// Browser-side client of /api/analytics/*. Sends the admin's CMS key (kept in
// memory by the Connect section) so the server can authorize the request.

import {
  ADMIN_KEY_HEADER,
  type AnalyticsErrorBody,
  type AnalyticsErrorCode,
} from "@/lib/webAnalytics/model";

export class AnalyticsRequestError extends Error {
  readonly code: AnalyticsErrorCode;
  readonly retryable: boolean;
  constructor(code: AnalyticsErrorCode, message: string, retryable: boolean) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

export async function getAnalytics<T>(
  path: "overview" | "breakdown" | "realtime",
  params: URLSearchParams,
  accessKey: string,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    const query = params.toString();
    response = await fetch(`/api/analytics/${path}${query ? `?${query}` : ""}`, {
      headers: { [ADMIN_KEY_HEADER]: accessKey },
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new AnalyticsRequestError("unavailable", "Network error — check your connection.", true);
  }

  const body = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const error = (body as AnalyticsErrorBody | null)?.error;
    throw new AnalyticsRequestError(
      error?.code ?? "internal",
      error?.message ?? `The analytics service answered ${response.status}.`,
      error?.retryable ?? response.status >= 500,
    );
  }
  if (body === null) {
    throw new AnalyticsRequestError("internal", "The analytics service sent an unreadable answer.", true);
  }
  return body as T;
}
