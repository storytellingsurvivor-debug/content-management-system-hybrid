// Reporting service behind the Web Analytics dashboard: turns a validated
// query into GA4 Data API requests, runs them (batched, cached, deduplicated),
// and normalizes the answers into the shapes in model.ts.
//
// It talks to GA4 through the small `Ga4Api` interface so it can be exercised
// with fixtures (reports.check.ts); ga4Client.ts provides the real one.
//
// Rules that keep the numbers honest:
//  - Period totals (visitors, bounce rate…) come from a GA4 report with no
//    date dimension. They are never sums of daily unique users nor averages
//    of daily bounce rates.
//  - A missing chart bucket is a real zero (GA4 omits all-zero rows), but only
//    because the request succeeded; failures throw, they never become zeros.
//  - Dates are resolved in the GA4 property's time zone.

import type { protos } from "@google-analytics/data";
import type { ReportCache } from "./cache";
import {
  addDays,
  BREAKDOWNS,
  COMPACT_ROWS,
  FILTER_DIMENSIONS,
  METRIC_KEYS,
  OVERVIEW_BREAKDOWNS,
  resolveRange,
  type AnalyticsErrorCode,
  type AnalyticsQuery,
  type BreakdownKey,
  type BreakdownMetric,
  type BreakdownResponse,
  type BreakdownResult,
  type DataNotices,
  type DateSpan,
  type Filter,
  type MetricKey,
  type MetricTotal,
  type MetricValues,
  type OverviewResponse,
  type RealtimeResponse,
  type ResolvedRange,
  type SeriesBucket,
} from "./model";

type RunReportRequest = protos.google.analytics.data.v1beta.IRunReportRequest;
type RunReportResponse = protos.google.analytics.data.v1beta.IRunReportResponse;
type FilterExpression = protos.google.analytics.data.v1beta.IFilterExpression;

// What the service needs from GA4. Requests omit `property`; the adapter adds it.
export interface Ga4Api {
  propertyId: string;
  runReport(request: RunReportRequest): Promise<RunReportResponse>;
  batchRunReports(
    requests: RunReportRequest[],
  ): Promise<protos.google.analytics.data.v1beta.IBatchRunReportsResponse>;
  runRealtimeReport(
    request: protos.google.analytics.data.v1beta.IRunRealtimeReportRequest,
  ): Promise<protos.google.analytics.data.v1beta.IRunRealtimeReportResponse>;
  checkCompatibility(
    request: protos.google.analytics.data.v1beta.ICheckCompatibilityRequest,
  ): Promise<protos.google.analytics.data.v1beta.ICheckCompatibilityResponse>;
}

// ── Errors ──────────────────────────────────────────────────────────────────

const HTTP_STATUS: Record<AnalyticsErrorCode, number> = {
  not_configured: 503,
  unauthorized: 401,
  invalid_credentials: 502,
  permission_denied: 502,
  invalid_request: 400,
  quota_exceeded: 429,
  unavailable: 503,
  internal: 500,
};

export class AnalyticsError extends Error {
  readonly code: AnalyticsErrorCode;
  readonly retryable: boolean;
  readonly status: number;
  constructor(code: AnalyticsErrorCode, message: string, retryable = false) {
    super(message);
    this.name = "AnalyticsError";
    this.code = code;
    this.retryable = retryable;
    this.status = HTTP_STATUS[code];
  }
}

// gRPC status codes, as used by google-gax errors (also in REST mode).
const GRPC = {
  INVALID_ARGUMENT: 3,
  DEADLINE_EXCEEDED: 4,
  NOT_FOUND: 5,
  PERMISSION_DENIED: 7,
  RESOURCE_EXHAUSTED: 8,
  INTERNAL: 13,
  UNAVAILABLE: 14,
  UNAUTHENTICATED: 16,
};

// Maps whatever the GA4 client threw to a typed, user-actionable error.
// Messages never echo credentials; GA4's own messages do not contain them.
export function toAnalyticsError(error: unknown): AnalyticsError {
  if (error instanceof AnalyticsError) return error;
  const raw = error as { code?: unknown; message?: unknown } | null;
  const code = typeof raw?.code === "number" ? raw.code : null;
  const message = typeof raw?.message === "string" ? raw.message : "";
  const lower = message.toLowerCase();

  if (
    code === GRPC.UNAUTHENTICATED ||
    /invalid_grant|invalid_client|invalid jwt|private key|decoder routines|asymmetric|pem routines|no key or keyfile/.test(
      lower,
    )
  ) {
    return new AnalyticsError(
      "invalid_credentials",
      "Google rejected the service account credentials. Check GA_CLIENT_EMAIL and GA_PRIVATE_KEY (the full key, including the BEGIN/END lines).",
    );
  }
  if (/has not been used in project|is disabled|service_disabled/.test(lower)) {
    return new AnalyticsError(
      "permission_denied",
      "The Google Analytics Data API is not enabled in the service account's Google Cloud project. Enable it, wait a few minutes, then retry.",
    );
  }
  if (code === GRPC.PERMISSION_DENIED || code === GRPC.NOT_FOUND) {
    return new AnalyticsError(
      "permission_denied",
      "The service account cannot read this GA4 property. Check that GA_PROPERTY_ID is the numeric property ID (not the G- measurement ID) and that the service account email has Viewer access in GA4 › Admin › Property access management.",
    );
  }
  if (code === GRPC.RESOURCE_EXHAUSTED) {
    return new AnalyticsError(
      "quota_exceeded",
      "The Google Analytics Data API quota is exhausted for now. Try again later.",
      true,
    );
  }
  if (code === GRPC.INVALID_ARGUMENT) {
    return new AnalyticsError(
      "invalid_request",
      message ? `Google Analytics rejected the request: ${message}` : "Google Analytics rejected the request.",
    );
  }
  if (
    code === GRPC.UNAVAILABLE ||
    code === GRPC.DEADLINE_EXCEEDED ||
    code === GRPC.INTERNAL ||
    /econnreset|etimedout|enotfound|eai_again|socket hang up|fetch failed|network/.test(lower)
  ) {
    return new AnalyticsError(
      "unavailable",
      "Google Analytics is temporarily unreachable. Try again in a moment.",
      true,
    );
  }
  return new AnalyticsError(
    "internal",
    "Unexpected error while querying Google Analytics.",
    true,
  );
}

// ── Request building ────────────────────────────────────────────────────────

const TTL_RECENT_MS = 5 * 60 * 1000; // ranges that include today
const TTL_HISTORY_MS = 10 * 60 * 1000;
const TTL_REALTIME_MS = 45 * 1000;
const TTL_TIMEZONE_MS = 6 * 60 * 60 * 1000;
const TTL_COMPAT_MS = 24 * 60 * 60 * 1000;
// A manual refresh only bypasses entries at least this old.
const MIN_REFRESH_AGE_MS = 60 * 1000;
const BATCH_SIZE = 5; // batchRunReports accepts at most 5 reports

function span(range: DateSpan, name?: string) {
  return { startDate: range.start, endDate: range.end, ...(name ? { name } : {}) };
}

export function buildDimensionFilter(
  filters: Filter[],
  extra: FilterExpression[] = [],
): FilterExpression | undefined {
  const expressions: FilterExpression[] = [
    ...filters.map((filter) => ({
      filter: {
        fieldName: filter.dimension,
        stringFilter: { matchType: "EXACT" as const, value: filter.value, caseSensitive: true },
      },
    })),
    ...extra,
  ];
  if (expressions.length === 0) return undefined;
  if (expressions.length === 1) return expressions[0];
  return { andGroup: { expressions } };
}

// Keeps hours 00..cutoff, so "today so far" compares with the same hours of
// the previous day instead of a full day.
function hourFilter(cutoff: number): FilterExpression {
  const values = Array.from({ length: cutoff + 1 }, (_, h) => String(h).padStart(2, "0"));
  return { filter: { fieldName: "hour", inListFilter: { values } } };
}

function allMetrics() {
  return METRIC_KEYS.map((name) => ({ name }));
}

export function buildTotalsRequest(range: ResolvedRange, filters: Filter[]): RunReportRequest {
  const extra = range.hourCutoff !== null ? [hourFilter(range.hourCutoff)] : [];
  return {
    dateRanges: [span(range.current, "current"), span(range.previous, "previous")],
    metrics: allMetrics(),
    dimensionFilter: buildDimensionFilter(filters, extra),
  };
}

export function buildSeriesRequest(range: ResolvedRange, filters: Filter[]): RunReportRequest {
  return {
    dateRanges: [span(range.current, "current"), span(range.previous, "previous")],
    dimensions: [{ name: range.granularity === "hour" ? "dateHour" : "date" }],
    metrics: allMetrics(),
    dimensionFilter: buildDimensionFilter(filters),
    limit: 10000,
  };
}

export function buildBreakdownRequest(
  key: BreakdownKey,
  range: ResolvedRange,
  filters: Filter[],
  sort: BreakdownMetric,
  limit: number,
): RunReportRequest {
  const def = BREAKDOWNS[key];
  return {
    dateRanges: [span(range.current)],
    dimensions: [{ name: def.dimension }, ...(def.extraDimension ? [{ name: def.extraDimension }] : [])],
    metrics: def.metrics.map((name) => ({ name })),
    dimensionFilter: buildDimensionFilter(filters),
    orderBys: [{ metric: { metricName: sort }, desc: true }],
    limit,
    // GA4 de-duplicates user totals across rows: the denominator for shares.
    // 1 = MetricAggregation.TOTAL (numeric so this file needs no runtime import).
    metricAggregations: [1],
  };
}

// ── Response normalization ──────────────────────────────────────────────────

interface FlatRow {
  dims: Record<string, string>;
  metrics: Record<string, number | null>;
}

function toNumber(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

// Rows keyed by header name, so column order never matters.
export function flattenRows(response: RunReportResponse): FlatRow[] {
  const dimNames = (response.dimensionHeaders ?? []).map((h) => h.name ?? "");
  const metricNames = (response.metricHeaders ?? []).map((h) => h.name ?? "");
  return (response.rows ?? []).map((row) => {
    const dims: Record<string, string> = {};
    dimNames.forEach((name, i) => {
      dims[name] = row.dimensionValues?.[i]?.value ?? "";
    });
    const metrics: Record<string, number | null> = {};
    metricNames.forEach((name, i) => {
      metrics[name] = toNumber(row.metricValues?.[i]?.value);
    });
    return { dims, metrics };
  });
}

// With several named date ranges GA4 adds a `dateRange` dimension.
function rangeOf(row: FlatRow): "current" | "previous" {
  return row.dims.dateRange === "previous" ? "previous" : "current";
}

// The report succeeded: counts without a row are zero; a bounce rate without
// sessions is undefined, not 0%.
function metricValues(metrics: Record<string, number | null> | undefined): MetricValues {
  const sessions = metrics?.sessions ?? 0;
  return {
    totalUsers: metrics?.totalUsers ?? 0,
    screenPageViews: metrics?.screenPageViews ?? 0,
    sessions,
    bounceRate: sessions > 0 ? (metrics?.bounceRate ?? null) : null,
  };
}

export function normalizeTotals(response: RunReportResponse): Record<MetricKey, MetricTotal> {
  const byRange: Partial<Record<"current" | "previous", FlatRow>> = {};
  flattenRows(response).forEach((row) => {
    byRange[rangeOf(row)] = row;
  });
  const current = metricValues(byRange.current?.metrics);
  const previous = metricValues(byRange.previous?.metrics);
  const totals = {} as Record<MetricKey, MetricTotal>;
  METRIC_KEYS.forEach((key) => {
    totals[key] = { current: current[key], previous: previous[key] };
  });
  return totals;
}

const compact = (date: string) => date.replaceAll("-", "");

// Every bucket of a span, so days/hours without traffic still appear.
export function bucketKeys(
  period: DateSpan,
  granularity: "hour" | "day",
  stopAt?: { date: string; hour: number },
): string[] {
  const keys: string[] = [];
  for (let day = period.start; day <= period.end; day = addDays(day, 1)) {
    if (granularity === "day") {
      keys.push(compact(day));
      continue;
    }
    for (let hour = 0; hour < 24; hour++) {
      if (stopAt && day === stopAt.date && hour > stopAt.hour) break;
      keys.push(`${compact(day)}${String(hour).padStart(2, "0")}`);
    }
  }
  return keys;
}

export function normalizeSeries(
  response: RunReportResponse,
  range: ResolvedRange,
): SeriesBucket[] {
  const dimension = range.granularity === "hour" ? "dateHour" : "date";
  const rows = { current: new Map<string, FlatRow>(), previous: new Map<string, FlatRow>() };
  flattenRows(response).forEach((row) => {
    rows[rangeOf(row)].set(row.dims[dimension], row);
  });

  // No future buckets: today stops at the hour in progress.
  const now = { date: range.today, hour: range.currentHour };
  const currentKeys = bucketKeys(range.current, range.granularity, now);
  const previousKeys = bucketKeys(range.previous, range.granularity);
  const partialKey =
    range.granularity === "hour"
      ? `${compact(range.today)}${String(range.currentHour).padStart(2, "0")}`
      : compact(range.today);

  return currentKeys.map((key, i) => {
    const prevKey = previousKeys[i];
    return {
      key,
      current: metricValues(rows.current.get(key)?.metrics),
      previous: prevKey ? metricValues(rows.previous.get(prevKey)?.metrics) : null,
      partial: key === partialKey,
    };
  });
}

export function normalizeBreakdown(
  key: BreakdownKey,
  response: RunReportResponse,
  sort: BreakdownMetric,
): BreakdownResult {
  const def = BREAKDOWNS[key];
  const metricNames = (response.metricHeaders ?? []).map((h) => h.name ?? "");
  const usersIndex = metricNames.indexOf("totalUsers");
  const totalUsers =
    usersIndex >= 0 ? toNumber(response.totals?.[0]?.metricValues?.[usersIndex]?.value) : null;

  const rows = flattenRows(response).map((row) => {
    const metrics: Partial<Record<BreakdownMetric, number>> = {};
    def.metrics.forEach((name) => {
      metrics[name] = row.metrics[name] ?? 0;
    });
    const users = metrics.totalUsers;
    return {
      value: row.dims[def.dimension] ?? "",
      ...(def.extraDimension ? { code: row.dims[def.extraDimension] } : {}),
      metrics,
      ...(def.showPercent && totalUsers && users !== undefined
        ? { share: users / totalUsers }
        : {}),
    };
  });
  return {
    status: "ok",
    rows,
    rowCount: response.rowCount ?? rows.length,
    totalUsers,
    sort,
  };
}

function collectNotices(responses: RunReportResponse[], range: ResolvedRange): DataNotices {
  return {
    thresholded: responses.some((r) => Boolean(r.metadata?.subjectToThresholding)),
    otherRow: responses.some((r) => Boolean(r.metadata?.dataLossFromOtherRow)),
    // GA4 can take 24–48 h to finish processing a day.
    processing: range.current.end >= addDays(range.today, -2),
  };
}

// ── Execution ───────────────────────────────────────────────────────────────

async function runAll(api: Ga4Api, requests: RunReportRequest[]): Promise<RunReportResponse[]> {
  if (requests.length === 1) return [await api.runReport(requests[0])];
  const chunks: RunReportRequest[][] = [];
  for (let i = 0; i < requests.length; i += BATCH_SIZE) {
    chunks.push(requests.slice(i, i + BATCH_SIZE));
  }
  const results = await Promise.all(
    chunks.map((chunk) =>
      chunk.length === 1
        ? api.runReport(chunk[0]).then((r) => [r])
        : api.batchRunReports(chunk).then((r) => r.reports ?? []),
    ),
  );
  const flat = results.flat();
  if (flat.length !== requests.length) {
    throw new AnalyticsError("internal", "Google Analytics returned an incomplete batch.", true);
  }
  return flat;
}

// The property's reporting time zone, from any report's metadata.
export async function getPropertyTimeZone(api: Ga4Api, cache: ReportCache): Promise<string> {
  const { value } = await cache.get(
    `tz|${api.propertyId}`,
    async () => {
      const response = await api.runReport({
        dateRanges: [{ startDate: "today", endDate: "today" }],
        metrics: [{ name: "sessions" }],
        limit: 1,
      });
      return response.metadata?.timeZone || "UTC";
    },
    { ttlMs: TTL_TIMEZONE_MS },
  );
  return value;
}

// Names (dimensions/metrics) GA4 says cannot be used with the active filters.
// Cached by field names only: compatibility does not depend on filter values.
export async function findIncompatibleFields(
  api: Ga4Api,
  cache: ReportCache,
  request: RunReportRequest,
  filters: Filter[],
): Promise<string[]> {
  if (filters.length === 0) return [];
  const dimensions = (request.dimensions ?? []).map((d) => d.name ?? "");
  const metrics = (request.metrics ?? []).map((m) => m.name ?? "");
  const filterDims = filters.map((f) => f.dimension);
  const key = `compat|${api.propertyId}|${[...dimensions].sort()}|${[...metrics].sort()}|${[...filterDims].sort()}`;
  const { value } = await cache.get(
    key,
    async () => {
      const response = await api.checkCompatibility({
        dimensions: dimensions.map((name) => ({ name })),
        metrics: metrics.map((name) => ({ name })),
        dimensionFilter: buildDimensionFilter(filters),
        compatibilityFilter: 2, // Compatibility.INCOMPATIBLE
      });
      const isIncompatible = (c: unknown) => c === "INCOMPATIBLE" || c === 2;
      const names = [
        ...(response.dimensionCompatibilities ?? [])
          .filter((c) => isIncompatible(c.compatibility))
          .map((c) => c.dimensionMetadata?.apiName ?? ""),
        ...(response.metricCompatibilities ?? [])
          .filter((c) => isIncompatible(c.compatibility))
          .map((c) => c.metricMetadata?.apiName ?? ""),
      ];
      const used = new Set([...dimensions, ...metrics, ...filterDims]);
      return names.filter((name) => used.has(name));
    },
    { ttlMs: TTL_COMPAT_MS },
  );
  return value;
}

function incompatibleMessage(fields: string[], filters: Filter[]): string {
  const filterLabels = filters.map((f) => FILTER_DIMENSIONS[f.dimension]).join(" + ");
  return `Google Analytics cannot combine the ${filterLabels} filter with ${fields.join(", ")}. Remove a filter to see this table.`;
}

function cacheKey(kind: string, api: Ga4Api, range: ResolvedRange, filters: Filter[], extra = "") {
  return [
    kind,
    api.propertyId,
    range.current.start,
    range.current.end,
    range.previous.start,
    range.hourCutoff ?? "",
    range.granularity,
    filters.map((f) => `${f.dimension}=${f.value}`).sort().join("&"),
    extra,
  ].join("|");
}

function ttlFor(range: ResolvedRange): number {
  return range.current.end >= range.today ? TTL_RECENT_MS : TTL_HISTORY_MS;
}

const describe = (error: unknown) => toAnalyticsError(error).message;

export interface FetchOptions {
  forceRefresh?: boolean;
  now?: Date;
}

export async function fetchOverview(
  api: Ga4Api,
  cache: ReportCache,
  query: AnalyticsQuery,
  options: FetchOptions = {},
): Promise<OverviewResponse> {
  const timeZone = await getPropertyTimeZone(api, cache);
  const range = resolveRange(query.range, timeZone, options.now);
  const { filters } = query;

  const result = await cache.get(
    cacheKey("overview", api, range, filters),
    async (): Promise<Omit<OverviewResponse, "stale" | "staleReason">> => {
      const totalsRequest = buildTotalsRequest(range, filters);
      const seriesRequest = buildSeriesRequest(range, filters);
      const breakdownRequests = OVERVIEW_BREAKDOWNS.map((key) =>
        buildBreakdownRequest(key, range, filters, BREAKDOWNS[key].metrics[0], COMPACT_ROWS),
      );

      // Never let GA4 silently drop a filter: ask first when filters apply.
      const [headline, ...perBreakdown] = await Promise.all([
        findIncompatibleFields(api, cache, seriesRequest, filters),
        ...breakdownRequests.map((request) => findIncompatibleFields(api, cache, request, filters)),
      ]);
      if (headline.length > 0) {
        throw new AnalyticsError("invalid_request", incompatibleMessage(headline, filters));
      }

      const runnable = breakdownRequests.filter((_, i) => perBreakdown[i].length === 0);
      const [totalsResponse, seriesResponse, ...breakdownResponses] = await runAll(api, [
        totalsRequest,
        seriesRequest,
        ...runnable,
      ]);

      const breakdowns: OverviewResponse["breakdowns"] = {};
      let next = 0;
      OVERVIEW_BREAKDOWNS.forEach((key, i) => {
        breakdowns[key] =
          perBreakdown[i].length > 0
            ? { status: "incompatible", message: incompatibleMessage(perBreakdown[i], filters) }
            : normalizeBreakdown(key, breakdownResponses[next++], BREAKDOWNS[key].metrics[0]);
      });

      return {
        range,
        totals: normalizeTotals(totalsResponse),
        series: normalizeSeries(seriesResponse, range),
        breakdowns,
        notices: collectNotices([totalsResponse, seriesResponse, ...breakdownResponses], range),
        fetchedAt: new Date().toISOString(),
      };
    },
    { ttlMs: ttlFor(range), forceRefresh: options.forceRefresh, minAgeMs: MIN_REFRESH_AGE_MS },
    describe,
  );
  return { ...result.value, stale: result.stale, staleReason: result.staleReason };
}

export async function fetchBreakdown(
  api: Ga4Api,
  cache: ReportCache,
  query: AnalyticsQuery,
  key: BreakdownKey,
  sort: BreakdownMetric,
  limit: number,
  options: FetchOptions = {},
): Promise<BreakdownResponse> {
  const timeZone = await getPropertyTimeZone(api, cache);
  const range = resolveRange(query.range, timeZone, options.now);
  const { filters } = query;

  const result = await cache.get(
    cacheKey("breakdown", api, range, filters, `${key}|${sort}|${limit}`),
    async (): Promise<Omit<BreakdownResponse, "stale" | "staleReason">> => {
      const request = buildBreakdownRequest(key, range, filters, sort, limit);
      const incompatible = await findIncompatibleFields(api, cache, request, filters);
      if (incompatible.length > 0) {
        return {
          key,
          result: { status: "incompatible", message: incompatibleMessage(incompatible, filters) },
          notices: collectNotices([], range),
          fetchedAt: new Date().toISOString(),
        };
      }
      const response = await api.runReport(request);
      return {
        key,
        result: normalizeBreakdown(key, response, sort),
        notices: collectNotices([response], range),
        fetchedAt: new Date().toISOString(),
      };
    },
    { ttlMs: ttlFor(range), forceRefresh: options.forceRefresh, minAgeMs: MIN_REFRESH_AGE_MS },
    describe,
  );
  return { ...result.value, stale: result.stale, staleReason: result.staleReason };
}

export async function fetchRealtime(api: Ga4Api, cache: ReportCache): Promise<RealtimeResponse> {
  const result = await cache.get(
    `realtime|${api.propertyId}`,
    async () => {
      const response = await api.runRealtimeReport({
        metrics: [{ name: "activeUsers" }],
        // Standard properties expose the last 30 minutes (0–29 minutes ago).
        minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }],
      });
      // No row = the request worked and nobody is active.
      const value = toNumber(response.rows?.[0]?.metricValues?.[0]?.value) ?? 0;
      return { activeUsers: value, fetchedAt: new Date().toISOString() };
    },
    { ttlMs: TTL_REALTIME_MS },
    describe,
  );
  return { ...result.value, stale: result.stale };
}
