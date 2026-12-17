// GET /api/analytics/realtime — active users over the last 30 minutes.
import { getGa4Api, reportCache } from "@/lib/webAnalytics/ga4Client";
import { handle } from "@/lib/webAnalytics/http";
import { fetchRealtime } from "@/lib/webAnalytics/reports";

export async function GET(request: Request): Promise<Response> {
  return handle(request, () => fetchRealtime(getGa4Api(), reportCache));
}
