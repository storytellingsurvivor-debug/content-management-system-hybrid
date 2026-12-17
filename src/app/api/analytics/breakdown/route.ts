// GET /api/analytics/breakdown?key=browsers&sort=totalUsers&limit=10&range=…&f=…
// One breakdown table: a tab opened later, another sort, or "View all".
import { getGa4Api, reportCache } from "@/lib/webAnalytics/ga4Client";
import { handle, invalid } from "@/lib/webAnalytics/http";
import {
  BREAKDOWNS,
  COMPACT_ROWS,
  EXPANDED_ROWS,
  isBreakdownKey,
  parseAnalyticsQuery,
  type BreakdownMetric,
} from "@/lib/webAnalytics/model";
import { fetchBreakdown } from "@/lib/webAnalytics/reports";

export async function GET(request: Request): Promise<Response> {
  return handle(request, async (params) => {
    const query = parseAnalyticsQuery(params);
    if (!query.ok) invalid(query.error);

    const key = params.get("key") ?? "";
    if (!isBreakdownKey(key)) invalid(`Unknown breakdown "${key}".`);
    const metrics = BREAKDOWNS[key].metrics;
    const sort = (params.get("sort") ?? metrics[0]) as BreakdownMetric;
    if (!metrics.includes(sort)) invalid(`Cannot sort ${key} by "${sort}".`);
    // Only the two sizes the UI uses, so the cache stays small.
    const limit = params.get("limit") === String(EXPANDED_ROWS) ? EXPANDED_ROWS : COMPACT_ROWS;

    return fetchBreakdown(getGa4Api(), reportCache, query.value, key, sort, limit, {
      forceRefresh: params.get("refresh") === "1",
    });
  });
}
