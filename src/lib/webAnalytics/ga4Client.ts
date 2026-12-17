import "server-only";

// The real GA4 Data API behind the `Ga4Api` interface, using the official
// @google-analytics/data client (Data API v1, `v1beta` endpoint). REST
// fallback mode (HTTP/1.1) suits short-lived serverless functions better than
// a gRPC channel. One client per warm function instance.

import { BetaAnalyticsDataClient } from "@google-analytics/data";
import { GoogleAuth } from "google-gax";
import { readGa4Config, type Ga4Config } from "./config";
import { ReportCache } from "./cache";
import { AnalyticsError, type Ga4Api } from "./reports";

// Netlify synchronous functions stop at ~10 s by default; leave headroom.
const CALL_OPTIONS = { timeout: 8000 };

let cached: { signature: string; api: Ga4Api } | null = null;

// Shared by every analytics route of this function instance.
export const reportCache = new ReportCache();

function createApi(config: Ga4Config): Ga4Api {
  const auth = new GoogleAuth({
    credentials: { client_email: config.clientEmail, private_key: config.privateKey },
    // Least privilege: the dashboard only reads reports.
    scopes: ["https://www.googleapis.com/auth/analytics.readonly"],
  });
  const client = new BetaAnalyticsDataClient({ auth, fallback: true });
  const property = `properties/${config.propertyId}`;
  return {
    propertyId: config.propertyId,
    async runReport(request) {
      const [response] = await client.runReport({ ...request, property }, CALL_OPTIONS);
      return response;
    },
    async batchRunReports(requests) {
      const [response] = await client.batchRunReports(
        // Each report inherits the batch's property.
        { property, requests: requests.map((r) => ({ ...r, property: undefined })) },
        CALL_OPTIONS,
      );
      return response;
    },
    async runRealtimeReport(request) {
      const [response] = await client.runRealtimeReport({ ...request, property }, CALL_OPTIONS);
      return response;
    },
    async checkCompatibility(request) {
      const [response] = await client.checkCompatibility({ ...request, property }, CALL_OPTIONS);
      return response;
    },
  };
}

// The GA4 API, or a typed error saying what to configure.
export function getGa4Api(): Ga4Api {
  const result = readGa4Config();
  if (!result.ok) {
    const parts = [
      result.missing.length > 0 ? `Missing ${result.missing.join(", ")}.` : "",
      ...result.problems,
    ].filter(Boolean);
    throw new AnalyticsError("not_configured", parts.join(" "));
  }
  const { config } = result;
  const signature = `${config.propertyId}|${config.clientEmail}|${config.privateKey.length}`;
  if (!cached || cached.signature !== signature) {
    cached = { signature, api: createApi(config) };
  }
  return cached.api;
}
