// Self-check for the Web Analytics service, run against GA4-shaped fixtures.
//   node --experimental-strip-types src/lib/webAnalytics/webAnalytics.check.ts
// No test framework in this repo, one assert script is enough.

import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Next resolves extensionless imports; plain Node ESM does not.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch {
      return next(`${specifier}.ts`, context);
    }
  },
});

const model = await import("./model.ts");
const reports = await import("./reports.ts");
const { ReportCache } = await import("./cache.ts");
const { readGa4Config, normalizePrivateKey } = await import("./config.ts");
type Ga4Api = import("./reports.ts").Ga4Api;
type Req = import("@google-analytics/data").protos.google.analytics.data.v1beta.IRunReportRequest;

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`ok - ${name}`);
}

// 2026-12-17 10:30 UTC = 11:30 in Paris.
const NOW = new Date("2026-12-17T10:30:00Z");
const TZ = "Europe/Paris";

// ── Fixture GA4 API ─────────────────────────────────────────────────────────

type Row = { dims: string[]; metrics: (number | string)[] };

function report(dimNames: string[], metricNames: string[], rows: Row[], extra: object = {}) {
  return {
    dimensionHeaders: dimNames.map((name) => ({ name })),
    metricHeaders: metricNames.map((name) => ({ name })),
    rows: rows.map((r) => ({
      dimensionValues: r.dims.map((value) => ({ value })),
      metricValues: r.metrics.map((value) => ({ value: String(value) })),
    })),
    rowCount: rows.length,
    metadata: { timeZone: TZ },
    ...extra,
  };
}

const ALL = ["totalUsers", "screenPageViews", "sessions", "bounceRate"];

function fakeReport(request: Req) {
  const dims = (request.dimensions ?? []).map((d) => d.name!);
  const ranges = request.dateRanges ?? [];
  if (dims.length === 0 && ranges[0]?.startDate === "today") {
    return report([], ["sessions"], []); // time-zone probe
  }
  if (dims.length === 0) {
    // Period totals: deliberately NOT the sum of the daily rows below.
    // Rows come previous-first to prove parsing goes by name, not order.
    return report(["dateRange"], ALL, [
      { dims: ["previous"], metrics: [80, 300, 120, 0.5] },
      { dims: ["current"], metrics: [100, 400, 150, 0.4] },
    ]);
  }
  if (dims[0] === "date") {
    return report(["date", "dateRange"], ALL, [
      { dims: ["20261210", "current"], metrics: [60, 100, 70, 0.3] },
      // 20261211 has no row: a real zero.
      { dims: ["20261212", "current"], metrics: [90, 150, 95, 0.6] },
      { dims: ["20261203", "previous"], metrics: [10, 20, 12, 0.25] },
    ]);
  }
  if (dims[0] === "dateHour") {
    return report(["dateHour", "dateRange"], ALL, [
      { dims: ["2026121709", "current"], metrics: [5, 9, 6, 0.5] },
      { dims: ["2026121609", "previous"], metrics: [4, 8, 4, 0.25] },
    ]);
  }
  const metrics = (request.metrics ?? []).map((m) => m.name!);
  const rows: Row[] =
    dims[0] === "country"
      ? [
          { dims: ["France", "FR"], metrics: [60] },
          { dims: ["Belgium", "BE"], metrics: [30] },
        ]
      : [
          { dims: ["/", ""], metrics: metrics.map(() => 50) },
          { dims: ["/happy-wall", ""], metrics: metrics.map(() => 20) },
        ];
  return report(dims, metrics, rows, {
    totals: [{ metricValues: metrics.map((m) => ({ value: m === "totalUsers" ? "100" : "70" })) }],
    rowCount: 42,
  });
}

function fakeApi(overrides: Partial<Ga4Api> = {}) {
  const calls = { runReport: 0, batch: 0, batchSizes: [] as number[], compat: 0, requests: [] as Req[] };
  const api: Ga4Api = {
    propertyId: "123",
    async runReport(request) {
      calls.runReport++;
      calls.requests.push(request);
      return fakeReport(request);
    },
    async batchRunReports(requests) {
      calls.batch++;
      calls.batchSizes.push(requests.length);
      calls.requests.push(...requests);
      return { reports: requests.map(fakeReport) };
    },
    async runRealtimeReport() {
      return { rows: [] };
    },
    async checkCompatibility(request) {
      calls.compat++;
      const filters = JSON.stringify(request.dimensionFilter ?? {});
      const dims = (request.dimensions ?? []).map((d) => d.name);
      // Pretend GA4 cannot combine pageReferrer filters with countries.
      if (filters.includes("pageReferrer") && dims.includes("country")) {
        return {
          dimensionCompatibilities: [
            { dimensionMetadata: { apiName: "country" }, compatibility: 2 },
            { dimensionMetadata: { apiName: "cityId" }, compatibility: 2 },
          ],
        };
      }
      return {};
    },
    ...overrides,
  };
  return { api, calls };
}

const q7: import("./model.ts").AnalyticsQuery = { range: { preset: "7d" }, filters: [] };

// ── Validation ──────────────────────────────────────────────────────────────

await test("range validation", () => {
  assert.deepEqual(model.validateRange(null, null, null), { ok: true, value: { preset: "7d" } });
  for (const preset of ["today", "yesterday", "7d", "14d", "30d", "90d"]) {
    assert.equal(model.validateRange(preset, null, null).ok, true, preset);
  }
  assert.equal(model.validateRange("365d", null, null).ok, false);
  assert.equal(model.validateRange("custom", "2026-12-01", "2026-12-10").ok, true);
  assert.equal(model.validateRange("custom", "2026-12-10", "2026-12-01").ok, false);
  assert.equal(model.validateRange("custom", "2026-02-30", "2026-03-01").ok, false);
  assert.equal(model.validateRange("custom", "2014-01-01", "2014-02-01").ok, false);
  assert.equal(model.validateRange("custom", "2020-01-01", "2026-01-01").ok, false); // too long
  assert.equal(model.validateRange("custom", "2999-01-01", "2999-01-02").ok, false);
  assert.equal(model.validateRange("custom", null, null).ok, false);
});

await test("filter validation", () => {
  const ok = model.validateFilters(["country:France", "sessionSource:google", "pagePath:/a:b"]);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value[2].value, "/a:b"); // only the first colon splits
  assert.equal(model.validateFilters(["city:Paris"]).ok, false);
  assert.equal(model.validateFilters(["country:"]).ok, false);
  assert.equal(model.validateFilters(["country:France", "country:Spain"]).ok, false);
  assert.equal(model.validateFilters(["pagePath:/x\u0000"]).ok, false);
  assert.equal(model.validateFilters([`pagePath:${"x".repeat(501)}`]).ok, false);
  // Round trip through URL params.
  const params = model.analyticsQueryToParams({
    range: { preset: "custom", from: "2026-11-01", to: "2026-11-30" },
    filters: [{ dimension: "country", value: "Côte d'Ivoire" }],
  });
  const back = model.parseAnalyticsQuery(new URLSearchParams(params.toString()));
  assert.deepEqual(back, {
    ok: true,
    value: {
      range: { preset: "custom", from: "2026-11-01", to: "2026-11-30" },
      filters: [{ dimension: "country", value: "Côte d'Ivoire" }],
    },
  });
});

// ── Date ranges ─────────────────────────────────────────────────────────────

await test("date ranges resolve in the property time zone", () => {
  const r7 = model.resolveRange({ preset: "7d" }, TZ, NOW);
  assert.deepEqual(r7.current, { start: "2026-12-10", end: "2026-12-16" });
  assert.deepEqual(r7.previous, { start: "2026-12-03", end: "2026-12-09" });
  assert.equal(r7.granularity, "day");

  const today = model.resolveRange({ preset: "today" }, TZ, NOW);
  assert.deepEqual(today.current, { start: "2026-12-17", end: "2026-12-17" });
  assert.deepEqual(today.previous, { start: "2026-12-16", end: "2026-12-16" });
  assert.equal(today.granularity, "hour");
  assert.equal(today.hourCutoff, 11);

  const yesterday = model.resolveRange({ preset: "yesterday" }, TZ, NOW);
  assert.deepEqual(yesterday.current, { start: "2026-12-16", end: "2026-12-16" });
  assert.deepEqual(yesterday.previous, { start: "2026-12-15", end: "2026-12-15" });
  assert.equal(yesterday.hourCutoff, null);

  for (const [preset, days] of [["14d", 14], ["30d", 30], ["90d", 90]] as const) {
    const r = model.resolveRange({ preset }, TZ, NOW);
    assert.equal(model.daysBetween(r.current.start, r.current.end), days);
    assert.equal(model.daysBetween(r.previous.start, r.previous.end), days);
    assert.equal(model.addDays(r.previous.end, 1), r.current.start);
  }

  // Auckland (UTC+13 in December) vs Los Angeles (UTC−8).
  assert.deepEqual(model.nowInTimeZone("Pacific/Auckland", new Date("2026-12-16T10:30:00Z")), { date: "2026-12-16", hour: 23 });
  assert.deepEqual(model.nowInTimeZone("Pacific/Auckland", new Date("2026-12-16T11:30:00Z")), { date: "2026-12-17", hour: 0 });
  assert.deepEqual(model.nowInTimeZone("America/Los_Angeles", new Date("2026-12-17T10:30:00Z")), { date: "2026-12-17", hour: 2 });

  // Custom: previous period of equal length, end clamped to today.
  const custom = model.resolveRange({ preset: "custom", from: "2026-12-01", to: "2026-12-31" }, TZ, NOW);
  assert.deepEqual(custom.current, { start: "2026-12-01", end: "2026-12-17" });
  assert.deepEqual(custom.previous, { start: "2026-11-14", end: "2026-11-30" });
  const single = model.resolveRange({ preset: "custom", from: "2026-12-05", to: "2026-12-05" }, TZ, NOW);
  assert.equal(single.granularity, "hour");
  assert.equal(single.hourCutoff, null);
});

// ── Requests ────────────────────────────────────────────────────────────────

await test("requests: exact filters, today compares the same hours", () => {
  const today = model.resolveRange({ preset: "today" }, TZ, NOW);
  const totals = reports.buildTotalsRequest(today, [{ dimension: "country", value: "France" }]);
  const group = totals.dimensionFilter?.andGroup?.expressions ?? [];
  assert.equal(group.length, 2);
  assert.deepEqual(group[0].filter?.stringFilter, { matchType: "EXACT", value: "France", caseSensitive: true });
  assert.equal(group[1].filter?.fieldName, "hour");
  assert.equal(group[1].filter?.inListFilter?.values?.length, 12); // 00..11
  assert.deepEqual(totals.dateRanges?.map((r) => r.name), ["current", "previous"]);
  assert.equal(totals.dimensions, undefined); // period totals, no date dimension

  const r7 = model.resolveRange({ preset: "7d" }, TZ, NOW);
  assert.equal(reports.buildTotalsRequest(r7, []).dimensionFilter, undefined);
  assert.equal(reports.buildSeriesRequest(r7, []).dimensions?.[0].name, "date");
  assert.equal(reports.buildSeriesRequest(today, []).dimensions?.[0].name, "dateHour");
});

// ── Overview end to end ─────────────────────────────────────────────────────

await test("overview: totals come from GA4, never from summed days", async () => {
  const { api, calls } = fakeApi();
  const overview = await reports.fetchOverview(api, new ReportCache(), q7, { now: NOW });
  assert.deepEqual(overview.totals.totalUsers, { current: 100, previous: 80 });
  assert.deepEqual(overview.totals.bounceRate, { current: 0.4, previous: 0.5 });
  const summed = overview.series.reduce((sum, b) => sum + (b.current.totalUsers ?? 0), 0);
  assert.equal(summed, 150); // daily uniques add up to more than the period total
  assert.equal(overview.stale, false);
  // tz probe + 6 reports in one batch of 5 and a single runReport, no compat calls.
  assert.equal(calls.batch, 1);
  assert.deepEqual(calls.batchSizes, [5]);
  assert.equal(calls.runReport, 2);
  assert.equal(calls.compat, 0);
});

await test("overview: series fills missing days and aligns the previous period", async () => {
  const { api } = fakeApi();
  const { series } = await reports.fetchOverview(api, new ReportCache(), q7, { now: NOW });
  assert.equal(series.length, 7);
  assert.deepEqual(series.map((b) => b.key), [
    "20261210", "20261211", "20261212", "20261213", "20261214", "20261215", "20261216",
  ]);
  assert.deepEqual(series[1].current, { totalUsers: 0, screenPageViews: 0, sessions: 0, bounceRate: null });
  assert.equal(series[0].previous?.totalUsers, 10); // Dec 3 ↔ Dec 10
  assert.equal(series[1].previous?.totalUsers, 0);
  assert.equal(series.some((b) => b.partial), false); // 7d ends yesterday
});

await test("overview: hourly today stops at the hour in progress", async () => {
  const { api } = fakeApi();
  const overview = await reports.fetchOverview(
    api,
    new ReportCache(),
    { range: { preset: "today" }, filters: [] },
    { now: NOW },
  );
  assert.equal(overview.series.length, 12); // 00:00 … 11:00 Paris
  assert.equal(overview.series[9].current.totalUsers, 5);
  assert.equal(overview.series[9].previous?.totalUsers, 4);
  assert.equal(overview.series.at(-1)?.partial, true);
  assert.equal(overview.series.filter((b) => b.partial).length, 1);
  assert.equal(overview.notices.processing, true);
});

await test("overview: breakdowns carry shares from GA4's de-duplicated total", async () => {
  const { api } = fakeApi();
  const { breakdowns } = await reports.fetchOverview(api, new ReportCache(), q7, { now: NOW });
  const countries = breakdowns.countries;
  assert.equal(countries?.status, "ok");
  if (countries?.status !== "ok") return;
  assert.equal(countries.rows[0].code, "FR");
  assert.equal(countries.rows[0].share, 0.6);
  assert.equal(countries.rowCount, 42);
  const pages = breakdowns.pages;
  assert.equal(pages?.status === "ok" && pages.rows[1].metrics.screenPageViews, 20);
  assert.equal(pages?.status === "ok" && pages.rows[0].share, undefined);
});

await test("filters: incompatible tables are reported, not silently run", async () => {
  const { api, calls } = fakeApi();
  const overview = await reports.fetchOverview(
    api,
    new ReportCache(),
    { range: { preset: "7d" }, filters: [{ dimension: "pageReferrer", value: "https://x.test/" }] },
    { now: NOW },
  );
  assert.equal(overview.breakdowns.countries?.status, "incompatible");
  if (overview.breakdowns.countries?.status === "incompatible") {
    assert.match(overview.breakdowns.countries.message, /Referrer URL.*country/);
    assert.doesNotMatch(overview.breakdowns.countries.message, /cityId/); // unrelated field
  }
  assert.equal(overview.breakdowns.pages?.status, "ok");
  assert.equal(calls.compat, 5); // headline + 4 tables
  // The countries report was never sent.
  assert.equal(calls.requests.some((r) => r.dimensions?.[0]?.name === "country"), false);
});

await test("filters: an incompatible headline fails loudly", async () => {
  const { api } = fakeApi({
    async checkCompatibility() {
      return { metricCompatibilities: [{ metricMetadata: { apiName: "sessions" }, compatibility: "INCOMPATIBLE" }] };
    },
  });
  await assert.rejects(
    reports.fetchOverview(api, new ReportCache(), { range: { preset: "7d" }, filters: [{ dimension: "country", value: "France" }] }, { now: NOW }),
    (error: InstanceType<typeof reports.AnalyticsError>) => error.code === "invalid_request" && /sessions/.test(error.message),
  );
});

await test("failures are errors, never zero visitors", async () => {
  const { api } = fakeApi({
    async batchRunReports() {
      throw Object.assign(new Error("quota"), { code: 8 });
    },
  });
  await assert.rejects(
    reports.fetchOverview(api, new ReportCache(), q7, { now: NOW }),
    (error: unknown) => reports.toAnalyticsError(error).code === "quota_exceeded",
  );
});

await test("stale cache rescues a failed refresh, flagged as stale", async () => {
  let fail = false;
  const base = fakeApi().api;
  const api: Ga4Api = {
    ...base,
    async batchRunReports(requests) {
      if (fail) throw Object.assign(new Error("unavailable"), { code: 14 });
      return base.batchRunReports(requests);
    },
  };
  let clock = 0;
  const cache = new ReportCache(300, 6 * 3600_000, () => clock);
  const first = await reports.fetchOverview(api, cache, q7, { now: NOW });
  assert.equal(first.stale, false);
  fail = true;
  clock = 11 * 60_000; // past the 10 min TTL
  const second = await reports.fetchOverview(api, cache, q7, { now: NOW });
  assert.equal(second.stale, true);
  assert.match(second.staleReason ?? "", /temporarily unreachable/);
  assert.deepEqual(second.totals, first.totals);
});

// ── Cache ───────────────────────────────────────────────────────────────────

await test("cache: dedupes concurrent loads, honours TTL and refresh floor", async () => {
  let clock = 0;
  let loads = 0;
  const cache = new ReportCache(300, 1000, () => clock);
  const load = async () => {
    loads++;
    await new Promise((r) => setTimeout(r, 5));
    return loads;
  };
  const [a, b] = await Promise.all([cache.get("k", load, { ttlMs: 100 }), cache.get("k", load, { ttlMs: 100 })]);
  assert.equal(loads, 1);
  assert.equal(a.value, b.value);
  clock = 50;
  await cache.get("k", load, { ttlMs: 100, forceRefresh: true, minAgeMs: 60 });
  assert.equal(loads, 1); // too young to force
  clock = 70;
  await cache.get("k", load, { ttlMs: 100, forceRefresh: true, minAgeMs: 60 });
  assert.equal(loads, 2);
  // Errors without a usable entry propagate.
  await assert.rejects(cache.get("other", async () => { throw new Error("x"); }, { ttlMs: 1 }));
  // Bounded size.
  const small = new ReportCache(2);
  for (const key of ["a", "b", "c"]) await small.get(key, async () => key, { ttlMs: 1000 });
  let reloaded = false;
  await small.get("a", async () => { reloaded = true; return "a"; }, { ttlMs: 1000 });
  assert.equal(reloaded, true);
});

// ── Realtime, errors, config, maths ─────────────────────────────────────────

await test("realtime: no rows is zero active users", async () => {
  const { api } = fakeApi();
  assert.equal((await reports.fetchRealtime(api, new ReportCache())).activeUsers, 0);
  const busy = fakeApi({ async runRealtimeReport() { return { rows: [{ metricValues: [{ value: "12" }] }] }; } });
  assert.equal((await reports.fetchRealtime(busy.api, new ReportCache())).activeUsers, 12);
});

await test("GA4 errors map to actionable codes", () => {
  const map = (e: object) => reports.toAnalyticsError(e).code;
  assert.equal(map({ code: 7, message: "User does not have sufficient permissions" }), "permission_denied");
  assert.equal(map({ code: 7, message: "Google Analytics Data API has not been used in project 1 before or it is disabled" }), "permission_denied");
  assert.equal(map({ code: 16, message: "x" }), "invalid_credentials");
  assert.equal(map({ message: "invalid_grant: Invalid JWT Signature." }), "invalid_credentials");
  assert.equal(map({ message: "error:1E08010C:DECODER routines::unsupported" }), "invalid_credentials");
  assert.equal(map({ code: 8, message: "Exhausted property tokens" }), "quota_exceeded");
  assert.equal(map({ code: 14 }), "unavailable");
  assert.equal(map({ code: 3, message: "bad field" }), "invalid_request");
  assert.equal(map({}), "internal");
  assert.equal(reports.toAnalyticsError({ code: 8 }).retryable, true);
  assert.match(reports.toAnalyticsError({ code: 7 }).message, /numeric property ID/);
});

await test("config: env parsing, escaped newlines, G- ids", () => {
  const key = '"-----BEGIN PRIVATE KEY-----\\nMIIabc\\n-----END PRIVATE KEY-----\\n"';
  const ok = readGa4Config({
    GA_PROPERTY_ID: "559331917",
    GA_CLIENT_EMAIL: "happy@proj.iam.gserviceaccount.com",
    GA_PRIVATE_KEY: key,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.config.privateKey, "-----BEGIN PRIVATE KEY-----\nMIIabc\n-----END PRIVATE KEY-----\n");
  }
  assert.equal(normalizePrivateKey("a\\nb"), "a\nb\n");
  const alias = readGa4Config({ GA4_PROPERTY_ID: "properties/1", GA4_CLIENT_EMAIL: "a@b.iam.gserviceaccount.com", GA4_PRIVATE_KEY: key });
  assert.equal(alias.ok && alias.config.propertyId, "1");
  const missing = readGa4Config({});
  assert.deepEqual(!missing.ok && missing.missing, ["GA_PROPERTY_ID", "GA_CLIENT_EMAIL", "GA_PRIVATE_KEY"]);
  const measurement = readGa4Config({ GA_PROPERTY_ID: "G-ABC123", GA_CLIENT_EMAIL: "a@b.iam.gserviceaccount.com", GA_PRIVATE_KEY: key });
  assert.match(!measurement.ok ? measurement.problems.join() : "", /measurement ID/);
  const badKey = readGa4Config({ GA_PROPERTY_ID: "1", GA_CLIENT_EMAIL: "a@b.iam.gserviceaccount.com", GA_PRIVATE_KEY: "abc" });
  assert.equal(badKey.ok, false);
});

await test("previous-period change", () => {
  const c = model.computeChange;
  assert.deepEqual(c("totalUsers", { current: 120, previous: 100 }), { kind: "percent", value: 0.2 });
  assert.deepEqual(c("totalUsers", { current: 5, previous: 0 }), { kind: "new" });
  assert.deepEqual(c("totalUsers", { current: 0, previous: 0 }), { kind: "percent", value: 0 });
  assert.deepEqual(c("sessions", { current: null, previous: 3 }), { kind: "none" });
  const bounce = c("bounceRate", { current: 0.42, previous: 0.4 });
  assert.equal(bounce.kind, "points");
  assert.ok(bounce.kind === "points" && Math.abs(bounce.value - 2) < 1e-9);
  assert.equal(model.isImprovement("bounceRate", bounce), false); // higher bounce is worse
  assert.equal(model.isImprovement("totalUsers", { kind: "percent", value: -0.1 }), false);
  assert.equal(model.isImprovement("totalUsers", { kind: "percent", value: 0 }), null);
});

console.log(`\n${passed} checks passed`);
