// Shared vocabulary of the Web Analytics dashboard: date ranges, metrics,
// breakdowns, filters, their validation and the response shapes. Pure and
// client-safe — the server-side GA4 code (reports.ts) and the dashboard both
// import it, so a value the UI can produce is a value the API accepts.

// Header carrying the admin's CMS key to /api/analytics/*.
export const ADMIN_KEY_HEADER = "x-milo-cms-key";

// ── Date ranges ─────────────────────────────────────────────────────────────

export type RangePreset =
  | "today"
  | "yesterday"
  | "7d"
  | "14d"
  | "30d"
  | "90d"
  | "custom";

export const DEFAULT_RANGE: RangePreset = "7d";

export const RANGE_PRESETS: { value: RangePreset; label: string; days?: number }[] =
  [
    { value: "today", label: "Today" },
    { value: "yesterday", label: "Yesterday" },
    { value: "7d", label: "Last 7 days", days: 7 },
    { value: "14d", label: "Last 14 days", days: 14 },
    { value: "30d", label: "Last 30 days", days: 30 },
    { value: "90d", label: "Last 90 days", days: 90 },
    { value: "custom", label: "Custom range" },
  ];

// GA4 has no data before this day; the Data API rejects earlier dates.
export const GA4_MIN_DATE = "2015-08-14";
// Keeps a custom range (and its daily chart) to a sane size.
export const MAX_CUSTOM_DAYS = 732;

export interface RangeQuery {
  preset: RangePreset;
  // YYYY-MM-DD, inclusive; only for "custom".
  from?: string;
  to?: string;
}

export interface DateSpan {
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD, inclusive
}

export type Granularity = "hour" | "day";

export interface ResolvedRange {
  preset: RangePreset;
  current: DateSpan;
  previous: DateSpan;
  granularity: Granularity;
  timeZone: string;
  // Property-local "now": today's date and the hour in progress.
  today: string;
  currentHour: number;
  // Today: compare with the same hours of yesterday, not the full day.
  // Holds the last hour (0–23) included on both sides, else null.
  hourCutoff: number | null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const t = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  const t = Date.parse(`${date}T00:00:00Z`) + days * DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

// Inclusive number of calendar days between two YYYY-MM-DD dates.
export function daysBetween(start: string, end: string): number {
  return (
    Math.round(
      (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) /
        DAY_MS,
    ) + 1
  );
}

// Date and hour "now" in an IANA time zone (the GA4 property's), so "today"
// means the property's today, not the server's or the browser's.
export function nowInTimeZone(
  timeZone: string,
  now: Date = new Date(),
): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number(get("hour")) % 24,
  };
}

// Turns a validated range query into concrete current/previous date spans.
// "Last N days" are N complete days ending yesterday (GA4's own convention),
// so a morning check compares whole days instead of a few hours of today
// against a full previous period.
export function resolveRange(
  query: RangeQuery,
  timeZone: string,
  now: Date = new Date(),
): ResolvedRange {
  const { date: today, hour } = nowInTimeZone(timeZone, now);
  const base = { preset: query.preset, timeZone, today, currentHour: hour };

  if (query.preset === "today") {
    const yesterday = addDays(today, -1);
    return {
      ...base,
      current: { start: today, end: today },
      previous: { start: yesterday, end: yesterday },
      granularity: "hour",
      hourCutoff: hour,
    };
  }
  if (query.preset === "yesterday") {
    const yesterday = addDays(today, -1);
    const before = addDays(today, -2);
    return {
      ...base,
      current: { start: yesterday, end: yesterday },
      previous: { start: before, end: before },
      granularity: "hour",
      hourCutoff: null,
    };
  }

  let start: string;
  let end: string;
  if (query.preset === "custom") {
    start = query.from!;
    end = query.to! > today ? today : query.to!;
  } else {
    const days =
      RANGE_PRESETS.find((preset) => preset.value === query.preset)?.days ?? 7;
    end = addDays(today, -1);
    start = addDays(today, -days);
  }
  const length = daysBetween(start, end);
  return {
    ...base,
    current: { start, end },
    previous: { start: addDays(start, -length), end: addDays(start, -1) },
    // A single custom day reads best hour by hour, like Today/Yesterday.
    granularity: length === 1 ? "hour" : "day",
    // A custom single "today" compares like the Today preset.
    hourCutoff: length === 1 && start === today ? hour : null,
  };
}

// ── Metrics ─────────────────────────────────────────────────────────────────

// GA4 API names are used as keys end to end, so there is one mapping only.
export type MetricKey =
  | "totalUsers"
  | "screenPageViews"
  | "sessions"
  | "bounceRate";

export const METRICS: { key: MetricKey; label: string }[] = [
  { key: "totalUsers", label: "Visitors" },
  { key: "screenPageViews", label: "Page Views" },
  { key: "sessions", label: "Sessions" },
  { key: "bounceRate", label: "Bounce Rate" },
];

export const METRIC_KEYS = METRICS.map((metric) => metric.key);

export function metricLabel(key: MetricKey): string {
  return METRICS.find((metric) => metric.key === key)?.label ?? key;
}

// ── Breakdowns & filters ────────────────────────────────────────────────────

export type FilterDimension =
  | "pagePath"
  | "landingPage"
  | "sessionSource"
  | "sessionMedium"
  | "sessionDefaultChannelGroup"
  | "pageReferrer"
  | "country"
  | "deviceCategory"
  | "browser"
  | "operatingSystem";

export const FILTER_DIMENSIONS: Record<FilterDimension, string> = {
  pagePath: "Page",
  landingPage: "Landing page",
  sessionSource: "Source",
  sessionMedium: "Medium",
  sessionDefaultChannelGroup: "Channel",
  pageReferrer: "Referrer URL",
  country: "Country",
  deviceCategory: "Device",
  browser: "Browser",
  operatingSystem: "OS",
};

export type BreakdownKey =
  | "pages"
  | "landingPages"
  | "sources"
  | "mediums"
  | "channels"
  | "referrers"
  | "countries"
  | "devices"
  | "browsers"
  | "operatingSystems";

export type BreakdownMetric = Exclude<MetricKey, "bounceRate">;

export interface BreakdownDefinition {
  label: string;
  dimension: FilterDimension;
  // Extra dimension fetched alongside, e.g. countryId for the flag.
  extraDimension?: "countryId";
  // First metric is the default sort and the bar length.
  metrics: BreakdownMetric[];
  // Show each row's share of the period's visitors.
  showPercent?: boolean;
}

export const BREAKDOWNS: Record<BreakdownKey, BreakdownDefinition> = {
  pages: {
    label: "Pages",
    dimension: "pagePath",
    metrics: ["totalUsers", "screenPageViews"],
  },
  landingPages: {
    label: "Landing pages",
    dimension: "landingPage",
    metrics: ["sessions", "totalUsers"],
  },
  sources: {
    label: "Sources",
    dimension: "sessionSource",
    metrics: ["totalUsers", "sessions"],
  },
  mediums: {
    label: "Mediums",
    dimension: "sessionMedium",
    metrics: ["totalUsers", "sessions"],
  },
  channels: {
    label: "Channels",
    dimension: "sessionDefaultChannelGroup",
    metrics: ["totalUsers", "sessions"],
  },
  referrers: {
    label: "Referrer URLs",
    dimension: "pageReferrer",
    metrics: ["totalUsers", "screenPageViews"],
  },
  countries: {
    label: "Countries",
    dimension: "country",
    extraDimension: "countryId",
    metrics: ["totalUsers"],
    showPercent: true,
  },
  devices: {
    label: "Devices",
    dimension: "deviceCategory",
    metrics: ["totalUsers"],
    showPercent: true,
  },
  browsers: {
    label: "Browsers",
    dimension: "browser",
    metrics: ["totalUsers"],
    showPercent: true,
  },
  operatingSystems: {
    label: "Operating systems",
    dimension: "operatingSystem",
    metrics: ["totalUsers"],
    showPercent: true,
  },
};

export const BREAKDOWN_KEYS = Object.keys(BREAKDOWNS) as BreakdownKey[];

// Shown on the first load; the other tabs are fetched when opened.
export const OVERVIEW_BREAKDOWNS: BreakdownKey[] = [
  "pages",
  "sources",
  "countries",
  "devices",
];

export const COMPACT_ROWS = 10;
export const EXPANDED_ROWS = 1000;

export interface Filter {
  dimension: FilterDimension;
  value: string;
}

export const MAX_FILTERS = 6;
const MAX_FILTER_VALUE = 500;

// ── Query validation (shared by the URL state and the API) ──────────────────

export interface AnalyticsQuery {
  range: RangeQuery;
  filters: Filter[];
}

export type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

function isPreset(value: string): value is RangePreset {
  return RANGE_PRESETS.some((preset) => preset.value === value);
}

export function isFilterDimension(value: string): value is FilterDimension {
  return Object.prototype.hasOwnProperty.call(FILTER_DIMENSIONS, value);
}

export function isBreakdownKey(value: string): value is BreakdownKey {
  return Object.prototype.hasOwnProperty.call(BREAKDOWNS, value);
}

export function validateRange(
  preset: string | null,
  from: string | null,
  to: string | null,
): Validation<RangeQuery> {
  const value = preset ?? DEFAULT_RANGE;
  if (!isPreset(value)) return { ok: false, error: `Unknown range "${value}".` };
  if (value !== "custom") return { ok: true, value: { preset: value } };

  if (!from || !to || !isValidDate(from) || !isValidDate(to)) {
    return { ok: false, error: "A custom range needs valid from and to dates." };
  }
  if (from > to) {
    return { ok: false, error: "The start date must be before the end date." };
  }
  if (from < GA4_MIN_DATE) {
    return { ok: false, error: `GA4 has no data before ${GA4_MIN_DATE}.` };
  }
  // The property may be a day ahead of UTC; resolveRange clamps the end.
  const tomorrowUtc = addDays(new Date().toISOString().slice(0, 10), 1);
  if (from > tomorrowUtc) {
    return { ok: false, error: "The range starts in the future." };
  }
  if (daysBetween(from, to) > MAX_CUSTOM_DAYS) {
    return {
      ok: false,
      error: `A custom range can span at most ${MAX_CUSTOM_DAYS} days.`,
    };
  }
  return { ok: true, value: { preset: "custom", from, to } };
}

// Filters travel as repeated `f=<dimension>:<value>` parameters.
export function encodeFilter(filter: Filter): string {
  return `${filter.dimension}:${filter.value}`;
}

export function validateFilters(raw: string[]): Validation<Filter[]> {
  const filters: Filter[] = [];
  for (const entry of raw) {
    const colon = entry.indexOf(":");
    const dimension = colon > 0 ? entry.slice(0, colon) : "";
    const value = colon > 0 ? entry.slice(colon + 1) : "";
    if (!isFilterDimension(dimension)) {
      return { ok: false, error: `Unknown filter "${dimension || entry}".` };
    }
    if (!value || value.length > MAX_FILTER_VALUE) {
      return { ok: false, error: `Invalid value for the ${dimension} filter.` };
    }
    if (/[\u0000-\u001f\u007f]/.test(value)) {
      return { ok: false, error: "Filter values cannot hold control characters." };
    }
    if (filters.some((filter) => filter.dimension === dimension)) {
      return {
        ok: false,
        error: `Only one ${FILTER_DIMENSIONS[dimension]} filter can be active.`,
      };
    }
    filters.push({ dimension, value });
  }
  if (filters.length > MAX_FILTERS) {
    return { ok: false, error: `At most ${MAX_FILTERS} filters can be combined.` };
  }
  return { ok: true, value: filters };
}

export function parseAnalyticsQuery(
  params: URLSearchParams,
): Validation<AnalyticsQuery> {
  const range = validateRange(
    params.get("range"),
    params.get("from"),
    params.get("to"),
  );
  if (!range.ok) return range;
  const filters = validateFilters(params.getAll("f"));
  if (!filters.ok) return filters;
  return { ok: true, value: { range: range.value, filters: filters.value } };
}

export function analyticsQueryToParams(query: AnalyticsQuery): URLSearchParams {
  const params = new URLSearchParams();
  params.set("range", query.range.preset);
  if (query.range.preset === "custom") {
    params.set("from", query.range.from ?? "");
    params.set("to", query.range.to ?? "");
  }
  query.filters.forEach((filter) => params.append("f", encodeFilter(filter)));
  return params;
}

// ── API response shapes ─────────────────────────────────────────────────────

export type MetricValues = Record<MetricKey, number | null>;

export interface MetricTotal {
  current: number | null;
  previous: number | null;
}

export interface SeriesBucket {
  key: string; // YYYYMMDD or YYYYMMDDHH, property time zone
  current: MetricValues;
  // Same position in the previous period; null when it has no counterpart.
  previous: MetricValues | null;
  // Today / the hour in progress: the value is still growing.
  partial: boolean;
}

export interface BreakdownRow {
  value: string; // raw GA4 dimension value, used for filtering
  code?: string; // e.g. ISO country code for the flag
  metrics: Partial<Record<BreakdownMetric, number>>;
  // Share of the period's visitors, 0–1.
  share?: number;
}

export type BreakdownResult =
  | {
      status: "ok";
      rows: BreakdownRow[];
      rowCount: number;
      totalUsers: number | null;
      sort: BreakdownMetric;
    }
  | { status: "incompatible"; message: string };

export interface DataNotices {
  // GA4 withheld rows to protect privacy (Google signals thresholds).
  thresholded: boolean;
  // Some rows were folded into "(other)" because of cardinality limits.
  otherRow: boolean;
  // The range ends within GA4's processing window (~48 h).
  processing: boolean;
}

export interface OverviewResponse {
  range: ResolvedRange;
  totals: Record<MetricKey, MetricTotal>;
  series: SeriesBucket[];
  breakdowns: Partial<Record<BreakdownKey, BreakdownResult>>;
  notices: DataNotices;
  fetchedAt: string;
  // Served from cache because GA4 failed; `staleReason` says why.
  stale: boolean;
  staleReason?: string;
}

export interface BreakdownResponse {
  key: BreakdownKey;
  result: BreakdownResult;
  notices: DataNotices;
  fetchedAt: string;
  stale: boolean;
  staleReason?: string;
}

export interface RealtimeResponse {
  activeUsers: number;
  fetchedAt: string;
  stale: boolean;
}

export type AnalyticsErrorCode =
  | "not_configured"
  | "unauthorized"
  | "invalid_credentials"
  | "permission_denied"
  | "invalid_request"
  | "quota_exceeded"
  | "unavailable"
  | "internal";

export interface AnalyticsErrorBody {
  error: { code: AnalyticsErrorCode; message: string; retryable: boolean };
}

// ── Number helpers (UI and tests) ───────────────────────────────────────────

export type Change =
  | { kind: "percent"; value: number } // relative change, 0.12 = +12%
  | { kind: "points"; value: number } // bounce rate: percentage points
  | { kind: "new" } // previous was 0, current > 0
  | { kind: "none" }; // nothing to compare

// Previous-period change. Bounce rate is already a ratio, so its change is
// expressed in percentage points rather than a ratio of ratios.
export function computeChange(metric: MetricKey, total: MetricTotal): Change {
  const { current, previous } = total;
  if (current === null || previous === null) return { kind: "none" };
  if (metric === "bounceRate") {
    return { kind: "points", value: (current - previous) * 100 };
  }
  if (previous === 0) {
    return current === 0 ? { kind: "percent", value: 0 } : { kind: "new" };
  }
  return { kind: "percent", value: (current - previous) / previous };
}

// Is this change good news? A lower bounce rate is.
export function isImprovement(metric: MetricKey, change: Change): boolean | null {
  if (change.kind === "new") return true;
  if (change.kind === "none") return null;
  if (change.value === 0) return null;
  const up = change.value > 0;
  return metric === "bounceRate" ? !up : up;
}
