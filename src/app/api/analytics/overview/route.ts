// GET /api/analytics/overview?range=7d[&from&to][&f=dimension:value…][&refresh=1]
// Headline totals, the traffic chart and the default breakdown tables.
import { getGa4Api, reportCache } from "@/lib/webAnalytics/ga4Client";
import { handle, invalid } from "@/lib/webAnalytics/http";
import { parseAnalyticsQuery } from "@/lib/webAnalytics/model";
import { fetchOverview } from "@/lib/webAnalytics/reports";

export async function GET(request: Request): Promise<Response> {
  return handle(request, async (params) => {
    const query = parseAnalyticsQuery(params);
    if (!query.ok) invalid(query.error);
    return fetchOverview(getGa4Api(), reportCache, query.value, {
      forceRefresh: params.get("refresh") === "1",
    });
  });
}
