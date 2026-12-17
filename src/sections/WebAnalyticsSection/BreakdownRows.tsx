"use client";

// Shared table pieces of the breakdown cards and the "View all" dialog:
// column headers (click to sort) and rows with a proportional bar behind them.

import { useState } from "react";
import { Box, ButtonBase, IconButton, Skeleton, Tooltip } from "@mui/material";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import {
  BREAKDOWNS,
  metricLabel,
  type BreakdownKey,
  type BreakdownMetric,
  type BreakdownRow,
  type Filter,
} from "@/lib/webAnalytics/model";
import { faviconDomain, flagEmoji, formatCompact, formatExact, formatShare, rowLabel } from "./format";

export interface BreakdownContext {
  accessKey: string;
  // Serialized analytics query (range + filters).
  queryParams: string;
  refresh: { params: string; nonce: number };
  filters: Filter[];
  onToggleFilter: (filter: Filter) => void;
  siteUrl?: string;
}

export function breakdownParams(queryParams: string, key: BreakdownKey, sort: BreakdownMetric, limit: number) {
  const params = new URLSearchParams(queryParams);
  params.set("key", key);
  params.set("sort", sort);
  params.set("limit", String(limit));
  return params.toString();
}

export function RowsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <Box sx={{ px: 1 }}>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} variant="rounded" height={ROW_HEIGHT - 6} sx={{ my: "3px", width: `${92 - i * 11}%` }} />
      ))}
    </Box>
  );
}

const COL_WIDTH = 76;
export const ROW_HEIGHT = 32;

const columnSx = {
  width: COL_WIDTH,
  flexShrink: 0,
  textAlign: "right",
  whiteSpace: "nowrap",
  fontVariantNumeric: "tabular-nums",
} as const;

export function BreakdownColumns({
  breakdownKey,
  sort,
  onSort,
}: {
  breakdownKey: BreakdownKey;
  sort: BreakdownMetric;
  onSort: (metric: BreakdownMetric) => void;
}) {
  const def = BREAKDOWNS[breakdownKey];
  const sortable = def.metrics.length > 1;
  return (
    <Box sx={{ display: "flex", gap: 1, flexShrink: 0 }}>
      {def.metrics.map((metric) => {
        const label = metric === "screenPageViews" ? "Views" : metricLabel(metric);
        const active = sort === metric;
        return (
          <ButtonBase
            key={metric}
            disabled={!sortable}
            onClick={() => onSort(metric)}
            aria-label={sortable ? `Sort by ${label}` : undefined}
            sx={{
              ...columnSx,
              justifyContent: "flex-end",
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: "0.04em",
              textTransform: "uppercase",
              color: active && sortable ? "text.primary" : "text.secondary",
              borderRadius: 0.5,
            }}
          >
            {label}
            {sortable && active ? " ↓" : ""}
          </ButtonBase>
        );
      })}
      {def.showPercent && (
        <Box sx={{ ...columnSx, width: 44, fontSize: 11, fontWeight: 600, color: "text.secondary" }}>%</Box>
      )}
    </Box>
  );
}

function RowIcon({ breakdownKey, row }: { breakdownKey: BreakdownKey; row: BreakdownRow }) {
  const [failed, setFailed] = useState(false);
  if (breakdownKey === "countries") {
    const flag = flagEmoji(row.code);
    return flag ? (
      <Box component="span" aria-hidden sx={{ fontSize: 14, lineHeight: 1, width: 18 }}>
        {flag}
      </Box>
    ) : null;
  }
  const domain = faviconDomain(breakdownKey, row.value);
  if (!domain || failed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`}
      alt=""
      width={14}
      height={14}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={{ borderRadius: 2, flexShrink: 0 }}
    />
  );
}

interface BreakdownRowItemProps {
  breakdownKey: BreakdownKey;
  row: BreakdownRow;
  sort: BreakdownMetric;
  max: number;
  active: boolean;
  onClick: () => void;
  // Happy Milo site origin, to open a page row on the live site.
  siteUrl?: string;
}

export function BreakdownRowItem({ breakdownKey, row, sort, max, active, onClick, siteUrl }: BreakdownRowItemProps) {
  const def = BREAKDOWNS[breakdownKey];
  const label = rowLabel(breakdownKey, row.value);
  const width = max > 0 ? ((row.metrics[sort] ?? 0) / max) * 100 : 0;
  const isPath = def.dimension === "pagePath" || def.dimension === "landingPage";
  const pageUrl = isPath && siteUrl && row.value.startsWith("/") ? `${siteUrl}${row.value}` : null;

  return (
    <Box
      sx={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        height: ROW_HEIGHT,
        "&:hover .row-link": { opacity: 1 },
      }}
    >
      <ButtonBase
        onClick={onClick}
        title={active ? `Remove filter ${label}` : `Filter by ${label}`}
        sx={{
          position: "absolute",
          inset: 0,
          justifyContent: "flex-start",
          borderRadius: 1,
          "&:hover .row-bar": { bgcolor: active ? undefined : "action.selected" },
          "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main" },
        }}
      >
        <Box
          className="row-bar"
          sx={{
            position: "absolute",
            left: 0,
            top: 2,
            bottom: 2,
            width: `${Math.max(width, 0.5)}%`,
            borderRadius: 1,
            bgcolor: (t) => (active ? `${t.palette.primary.main}29` : t.palette.action.hover),
            transition: "width 200ms ease",
          }}
        />
      </ButtonBase>
      <Box
        sx={{
          position: "relative",
          pointerEvents: "none",
          flex: 1,
          minWidth: 0,
          display: "flex",
          alignItems: "center",
          gap: 1,
          px: 1,
          fontSize: 13,
        }}
      >
        <RowIcon breakdownKey={breakdownKey} row={row} />
        <Box
          component="span"
          title={row.value}
          sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: active ? 600 : 400 }}
        >
          {label}
        </Box>
        {pageUrl && (
          <Tooltip title="Open on happy-milo.com">
            <IconButton
              className="row-link"
              size="small"
              component="a"
              href={pageUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${row.value} on the site`}
              sx={{ p: 0.25, opacity: 0, pointerEvents: "auto", "&:focus-visible": { opacity: 1 } }}
            >
              <OpenInNewRoundedIcon sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
        )}
      </Box>
      <Box sx={{ position: "relative", pointerEvents: "none", display: "flex", gap: 1, pr: 1, fontSize: 13 }}>
        {def.metrics.map((metric) => (
          <Box
            key={metric}
            component="span"
            title={formatExact(row.metrics[metric])}
            sx={{ ...columnSx, fontWeight: metric === sort ? 600 : 400, color: metric === sort ? "text.primary" : "text.secondary" }}
          >
            {formatCompact(row.metrics[metric])}
          </Box>
        ))}
        {def.showPercent && (
          <Box component="span" sx={{ ...columnSx, width: 44, color: "text.secondary" }}>
            {formatShare(row.share)}
          </Box>
        )}
      </Box>
    </Box>
  );
}
