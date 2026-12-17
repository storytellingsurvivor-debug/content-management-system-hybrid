"use client";

// The four headline numbers. Selecting one switches the chart below.

import { Box, ButtonBase, Skeleton, Tooltip, Typography } from "@mui/material";
import {
  computeChange,
  isImprovement,
  METRICS,
  type MetricKey,
  type MetricTotal,
} from "@/lib/webAnalytics/model";
import { formatChange, formatMetric } from "./format";

interface MetricTabsProps {
  totals: Record<MetricKey, MetricTotal> | null;
  selected: MetricKey;
  onSelect: (metric: MetricKey) => void;
  comparisonLabel: string;
}

function ChangeBadge({ metric, total, comparisonLabel }: { metric: MetricKey; total: MetricTotal; comparisonLabel: string }) {
  const change = computeChange(metric, total);
  const text = formatChange(change);
  if (!text) return null;
  const good = isImprovement(metric, change);
  const tone = good === null ? "neutral" : good ? "good" : "bad";
  const value = change.kind === "percent" || change.kind === "points" ? change.value : 0;
  const arrow = value > 0 ? "↑ " : value < 0 ? "↓ " : "";
  return (
    <Tooltip title={`${formatMetric(metric, total.previous)} ${comparisonLabel}`}>
      <Box
        component="span"
        sx={{
          px: 0.75,
          py: 0.125,
          borderRadius: 1,
          fontSize: 11,
          fontWeight: 600,
          lineHeight: 1.6,
          whiteSpace: "nowrap",
          color: tone === "good" ? "success.dark" : tone === "bad" ? "error.dark" : "text.secondary",
          bgcolor: (t) =>
            tone === "good"
              ? `${t.palette.success.main}1f`
              : tone === "bad"
                ? `${t.palette.error.main}1a`
                : t.palette.action.hover,
        }}
      >
        {arrow}
        {text}
      </Box>
    </Tooltip>
  );
}

export function MetricTabs({ totals, selected, onSelect, comparisonLabel }: MetricTabsProps) {
  return (
    <Box
      role="tablist"
      aria-label="Metric"
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "repeat(2, 1fr)", md: "repeat(4, minmax(0, 200px))" },
        borderBottom: 1,
        borderColor: "divider",
      }}
    >
      {METRICS.map(({ key, label }) => {
        const active = key === selected;
        const total = totals?.[key];
        return (
          <ButtonBase
            key={key}
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(key)}
            sx={{
              display: "block",
              textAlign: "left",
              px: 2,
              py: 1.5,
              borderBottom: 2,
              borderColor: active ? "text.primary" : "transparent",
              mb: "-1px",
              bgcolor: active ? "transparent" : "action.hover",
              "&:hover": { bgcolor: active ? "transparent" : "action.selected" },
              "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: -2 },
            }}
          >
            <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 500 }}>
              {label}
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.25, minHeight: 32 }}>
              {total ? (
                <>
                  <Typography
                    component="span"
                    sx={{
                      fontSize: 24,
                      fontWeight: 600,
                      letterSpacing: "-0.02em",
                      color: active ? "text.primary" : "text.secondary",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {formatMetric(key, total.current)}
                  </Typography>
                  <ChangeBadge metric={key} total={total} comparisonLabel={comparisonLabel} />
                </>
              ) : (
                <Skeleton variant="text" width={90} sx={{ fontSize: 24 }} />
              )}
            </Box>
          </ButtonBase>
        );
      })}
    </Box>
  );
}
