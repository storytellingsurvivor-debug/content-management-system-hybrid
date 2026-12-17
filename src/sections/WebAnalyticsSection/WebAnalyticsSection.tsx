"use client";

// Web Analytics: a Vercel-style traffic dashboard over the Happy Milo GA4
// property. Everything comes from /api/analytics/* (server-side GA4 Data API);
// this component only lays it out. See docs/web-analytics.md.

import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  IconButton,
  LinearProgress,
  Paper,
  Skeleton,
  Tooltip,
  Typography,
} from "@mui/material";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import {
  analyticsQueryToParams,
  FILTER_DIMENSIONS,
  type OverviewResponse,
} from "@/lib/webAnalytics/model";
import { BreakdownCard } from "./BreakdownCard";
import { RowsSkeleton } from "./BreakdownRows";
import { DateRangeSelector } from "./DateRangeSelector";
import { formatSpan, formatTime, rowLabel } from "./format";
import { MetricTabs } from "./MetricTabs";
import { RealtimeIndicator } from "./RealtimeIndicator";
import { TrafficChart } from "./TrafficChart";
import { useAnalyticsResource } from "./useAnalyticsResource";
import { useAnalyticsUrlState } from "./useAnalyticsUrlState";
import type { AnalyticsRequestError } from "./api";

interface WebAnalyticsSectionProps {
  // The admin's Happy Milo key, held in memory by the Connect section.
  accessKey: string;
  // Public site origin, to open a page row on the live site.
  siteUrl?: string;
}

const CARDS = [
  ["pages", "landingPages"],
  ["sources", "mediums", "channels", "referrers"],
  ["countries"],
  ["devices", "browsers", "operatingSystems"],
] as const;

const CHART_HEIGHT = 240;

function comparisonLabel(data: OverviewResponse): string {
  if (data.range.hourCutoff !== null) return "same hours the day before";
  return `previous period (${formatSpan(data.range.previous.start, data.range.previous.end)})`;
}

function Notices({ data }: { data: OverviewResponse }) {
  const lines: string[] = [];
  const partial = data.series.some((b) => b.partial);
  if (partial) {
    lines.push(
      `The dashed end of the line is ${data.range.granularity === "hour" ? "the hour" : "the day"} in progress.`,
    );
  }
  if (data.notices.processing) {
    lines.push("GA4 takes up to 24–48 h to finish processing; recent numbers may still rise.");
  }
  if (data.notices.thresholded) {
    lines.push("GA4 applied privacy thresholds: some data is withheld, so values can be lower than reality.");
  }
  if (data.notices.otherRow) {
    lines.push("Some rows were grouped as “(other)” by GA4.");
  }
  if (lines.length === 0) return null;
  return (
    <Typography variant="caption" color="text.secondary" component="div" sx={{ px: 2, pb: 1.5 }}>
      {lines.join(" ")}
    </Typography>
  );
}

function ErrorState({ error, onRetry }: { error: AnalyticsRequestError; onRetry: () => void }) {
  if (error.code === "not_configured") {
    return (
      <Alert severity="info" sx={{ mb: 2 }}>
        <Typography variant="subtitle2">Google Analytics is not connected yet</Typography>
        <Typography variant="body2" sx={{ mt: 0.5 }}>
          {error.message} Set <code>GA_PROPERTY_ID</code>, <code>GA_CLIENT_EMAIL</code> and{" "}
          <code>GA_PRIVATE_KEY</code> on the server (Netlify › Site configuration › Environment
          variables), then redeploy. Step-by-step guide: <code>docs/web-analytics.md</code>.
        </Typography>
      </Alert>
    );
  }
  const title: Record<string, string> = {
    unauthorized: "Admin access required",
    invalid_credentials: "Invalid Google credentials",
    permission_denied: "Google Analytics access denied",
    quota_exceeded: "Google Analytics quota reached",
    invalid_request: "Request not supported",
    unavailable: "Google Analytics unavailable",
  };
  return (
    <Alert
      severity={error.code === "unauthorized" ? "warning" : "error"}
      sx={{ mb: 2 }}
      action={
        error.code !== "unauthorized" && (
          <Button color="inherit" size="small" onClick={onRetry}>
            Retry
          </Button>
        )
      }
    >
      <Typography variant="subtitle2">{title[error.code] ?? "Could not load analytics"}</Typography>
      <Typography variant="body2">{error.message}</Typography>
    </Alert>
  );
}

function DashboardSkeleton() {
  return (
    <>
      <Paper variant="outlined" sx={{ borderRadius: 2, mb: 2, overflow: "hidden" }}>
        <MetricTabs totals={null} selected="totalUsers" onSelect={() => {}} comparisonLabel="" />
        <Box sx={{ p: 2 }}>
          <Skeleton variant="rounded" height={CHART_HEIGHT} />
        </Box>
      </Paper>
      <Box sx={gridSx}>
        {CARDS.map((tabs) => (
          <Paper key={tabs[0]} variant="outlined" sx={{ borderRadius: 2, p: 1.5 }}>
            <Skeleton variant="text" width={120} sx={{ mb: 1 }} />
            <RowsSkeleton rows={8} />
          </Paper>
        ))}
      </Box>
    </>
  );
}

const gridSx = {
  display: "grid",
  gap: 2,
  gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" },
} as const;

export function WebAnalyticsSection({ accessKey, siteUrl }: WebAnalyticsSectionProps) {
  const url = useAnalyticsUrlState();
  const queryParams = analyticsQueryToParams(url.query).toString();
  const [refresh, setRefresh] = useState({ params: "", nonce: 0 });
  const overview = useAnalyticsResource<OverviewResponse>("overview", queryParams, accessKey, refresh);

  const doRefresh = () => setRefresh({ params: queryParams, nonce: refresh.nonce + 1 });
  const data = overview.data;
  const current = overview.isCurrent ? data : null;
  // A failure only replaces the dashboard when there is nothing valid for
  // this query to show; otherwise the last good data stays, marked stale.
  const blockingError = overview.error && !current ? overview.error : null;
  const staleReason = current
    ? overview.error
      ? overview.error.message
      : current.stale
        ? (current.staleReason ?? "Google Analytics could not be reached.")
        : null
    : null;

  const header = (
    <Box sx={{ mb: 2 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
        <Typography component="h2" sx={{ fontSize: 20, fontWeight: 600, letterSpacing: "-0.01em" }}>
          Web Analytics
        </Typography>
        <RealtimeIndicator accessKey={accessKey} />
        <Box sx={{ flex: 1 }} />
        <DateRangeSelector value={url.query.range} onChange={url.setRange} />
        <Tooltip title="Refresh">
          <span>
            <IconButton
              size="small"
              onClick={doRefresh}
              disabled={overview.loading}
              aria-label="Refresh analytics"
              sx={{ border: 1, borderColor: "divider", borderRadius: 1.5 }}
            >
              <RefreshRoundedIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      </Box>
      <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5, minHeight: 20 }}>
        {data ? (
          <>
            {formatSpan(data.range.current.start, data.range.current.end)}
            {data.range.granularity === "hour" && " · hourly"} · vs {comparisonLabel(data)} · {data.range.timeZone}{" "}
            · Updated {formatTime(data.fetchedAt)}
          </>
        ) : (
          " "
        )}
      </Typography>
    </Box>
  );

  const filters = url.query.filters.length > 0 && (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", mb: 1.5 }}>
      {url.query.filters.map((filter) => (
        <Chip
          key={filter.dimension}
          size="small"
          variant="outlined"
          label={
            <>
              <Box component="span" sx={{ color: "text.secondary" }}>
                {FILTER_DIMENSIONS[filter.dimension]} is
              </Box>{" "}
              {filter.dimension === "deviceCategory" || filter.dimension === "sessionSource"
                ? rowLabel(filter.dimension === "deviceCategory" ? "devices" : "sources", filter.value)
                : filter.value}
            </>
          }
          onDelete={() => url.removeFilter(filter)}
          sx={{ fontWeight: 500, maxWidth: 360 }}
        />
      ))}
      <Button size="small" color="inherit" onClick={url.clearFilters} sx={{ fontSize: 12, color: "text.secondary" }}>
        Clear all
      </Button>
    </Box>
  );

  if (!data || blockingError) {
    return (
      <Box>
        {header}
        {filters}
        {blockingError ? <ErrorState error={blockingError} onRetry={doRefresh} /> : <DashboardSkeleton />}
      </Box>
    );
  }

  const shown = data;
  return (
    <Box>
      {header}
      {filters}
      {staleReason && (
        <Alert
          severity="warning"
          sx={{ mb: 1.5, py: 0 }}
          action={
            <Button color="inherit" size="small" onClick={doRefresh}>
              Retry
            </Button>
          }
        >
          Showing data from {formatTime(shown.fetchedAt)} — could not refresh: {staleReason}
        </Alert>
      )}

      <Paper variant="outlined" sx={{ borderRadius: 2, mb: 2, overflow: "hidden", position: "relative" }}>
        {overview.loading && <LinearProgress sx={{ position: "absolute", top: 0, left: 0, right: 0, height: 2 }} />}
        <Box sx={{ opacity: overview.loading && !current ? 0.55 : 1, transition: "opacity 150ms" }}>
          <MetricTabs
            totals={shown.totals}
            selected={url.metric}
            onSelect={url.setMetric}
            comparisonLabel={comparisonLabel(shown)}
          />
          <Box sx={{ display: "flex", justifyContent: "flex-end", px: 2, pt: 0.5 }}>
            <FormControlLabel
              control={
                <Checkbox size="small" checked={url.compare} onChange={(e) => url.setCompare(e.target.checked)} />
              }
              label={<Typography variant="caption">Compare to previous period</Typography>}
              sx={{ mr: 0 }}
            />
          </Box>
          <Box sx={{ px: 1, pb: 1 }}>
            <TrafficChart buckets={shown.series} metric={url.metric} compare={url.compare} height={CHART_HEIGHT} />
          </Box>
          <Notices data={shown} />
        </Box>
      </Paper>

      <Box sx={gridSx}>
        {CARDS.map((tabs) => (
          <BreakdownCard
            key={tabs[0]}
            tabs={[...tabs]}
            initial={current ? current.breakdowns : null}
            accessKey={accessKey}
            queryParams={queryParams}
            refresh={refresh}
            filters={url.query.filters}
            onToggleFilter={url.toggleFilter}
            siteUrl={siteUrl}
          />
        ))}
      </Box>
    </Box>
  );
}
