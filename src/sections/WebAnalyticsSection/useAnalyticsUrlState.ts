"use client";

// Dashboard state that survives a page refresh: range, filters, chosen
// metric and the comparison toggle live in the URL search params.

import { useCallback, useState } from "react";
import {
  analyticsQueryToParams,
  DEFAULT_RANGE,
  METRIC_KEYS,
  parseAnalyticsQuery,
  type AnalyticsQuery,
  type Filter,
  type MetricKey,
  type RangeQuery,
} from "@/lib/webAnalytics/model";

export const ANALYTICS_URL_PARAMS = ["range", "from", "to", "f", "metric", "compare"];

interface UrlState {
  query: AnalyticsQuery;
  metric: MetricKey;
  compare: boolean;
}

const DEFAULT_STATE: UrlState = {
  query: { range: { preset: DEFAULT_RANGE }, filters: [] },
  metric: "totalUsers",
  compare: false,
};

function readUrl(): UrlState {
  if (typeof window === "undefined") return DEFAULT_STATE;
  const params = new URLSearchParams(window.location.search);
  // An invalid or tampered URL falls back to the defaults.
  const parsed = parseAnalyticsQuery(params);
  const metric = params.get("metric") as MetricKey | null;
  return {
    query: parsed.ok ? parsed.value : DEFAULT_STATE.query,
    metric: metric && METRIC_KEYS.includes(metric) ? metric : DEFAULT_STATE.metric,
    compare: params.get("compare") === "1",
  };
}

function writeUrl(state: UrlState) {
  const url = new URL(window.location.href);
  ANALYTICS_URL_PARAMS.forEach((name) => url.searchParams.delete(name));
  analyticsQueryToParams(state.query).forEach((value, name) => url.searchParams.append(name, value));
  if (state.metric !== DEFAULT_STATE.metric) url.searchParams.set("metric", state.metric);
  if (state.compare) url.searchParams.set("compare", "1");
  window.history.replaceState(window.history.state, "", url);
}

export function clearAnalyticsUrl() {
  const url = new URL(window.location.href);
  ANALYTICS_URL_PARAMS.forEach((name) => url.searchParams.delete(name));
  window.history.replaceState(window.history.state, "", url);
}

export function useAnalyticsUrlState() {
  const [state, setState] = useState<UrlState>(readUrl);

  const update = useCallback((change: (previous: UrlState) => UrlState) => {
    setState((previous) => {
      const next = change(previous);
      writeUrl(next);
      return next;
    });
  }, []);

  return {
    ...state,
    setRange: (range: RangeQuery) => update((s) => ({ ...s, query: { ...s.query, range } })),
    setMetric: (metric: MetricKey) => update((s) => ({ ...s, metric })),
    setCompare: (compare: boolean) => update((s) => ({ ...s, compare })),
    // One value per dimension: clicking another value replaces it, clicking
    // the active one removes it.
    toggleFilter: (filter: Filter) =>
      update((s) => {
        const others = s.query.filters.filter((f) => f.dimension !== filter.dimension);
        const active = s.query.filters.some(
          (f) => f.dimension === filter.dimension && f.value === filter.value,
        );
        return { ...s, query: { ...s.query, filters: active ? others : [...others, filter] } };
      }),
    removeFilter: (filter: Filter) =>
      update((s) => ({
        ...s,
        query: { ...s.query, filters: s.query.filters.filter((f) => f.dimension !== filter.dimension) },
      })),
    clearFilters: () => update((s) => ({ ...s, query: { ...s.query, filters: [] } })),
  };
}
