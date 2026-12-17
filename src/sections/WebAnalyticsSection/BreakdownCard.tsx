"use client";

// A compact Vercel-style table: tabs for related breakdowns, top 10 rows with
// proportional bars, click a row to filter the whole dashboard, "View all"
// for a searchable list. Tabs and sorts other than the defaults are fetched
// only when opened.

import { useState } from "react";
import { Alert, Box, Button, ButtonBase, Paper, Typography } from "@mui/material";
import OpenInFullRoundedIcon from "@mui/icons-material/OpenInFullRounded";
import {
  BREAKDOWNS,
  COMPACT_ROWS,
  type BreakdownKey,
  type BreakdownMetric,
  type BreakdownResponse,
  type BreakdownResult,
} from "@/lib/webAnalytics/model";
import {
  BreakdownColumns,
  BreakdownRowItem,
  ROW_HEIGHT,
  RowsSkeleton,
  breakdownParams,
  type BreakdownContext,
} from "./BreakdownRows";
import { ExpandedBreakdownDialog } from "./ExpandedBreakdownDialog";
import { useAnalyticsResource } from "./useAnalyticsResource";


interface BreakdownCardProps extends BreakdownContext {
  tabs: BreakdownKey[];
  // Default tables delivered with the overview (null while it loads).
  initial: Partial<Record<BreakdownKey, BreakdownResult>> | null;
}

export function BreakdownCard({ tabs, initial, ...context }: BreakdownCardProps) {
  const [active, setActive] = useState<BreakdownKey>(tabs[0]);
  const [sort, setSort] = useState<BreakdownMetric>(BREAKDOWNS[tabs[0]].metrics[0]);
  const [expanded, setExpanded] = useState(false);
  const [retry, setRetry] = useState({ params: "", nonce: 0 });

  const def = BREAKDOWNS[active];
  const fromOverview = sort === def.metrics[0] ? initial?.[active] : undefined;
  const ownParams =
    fromOverview || (initial === null && sort === def.metrics[0] && tabs[0] === active)
      ? null
      : breakdownParams(context.queryParams, active, sort, COMPACT_ROWS);
  const refresh = retry.params === ownParams ? retry : context.refresh;
  const own = useAnalyticsResource<BreakdownResponse>("breakdown", ownParams, context.accessKey, refresh);

  const result: BreakdownResult | undefined =
    fromOverview ?? (own.isCurrent ? own.data?.result : undefined);
  const error = ownParams !== null && !own.isCurrent ? own.error : null;
  const activeFilter = context.filters.find((f) => f.dimension === def.dimension);

  const selectTab = (key: BreakdownKey) => {
    setActive(key);
    setSort(BREAKDOWNS[key].metrics[0]);
  };

  let body: React.ReactNode;
  if (error) {
    body = (
      <Box sx={{ p: 2 }}>
        <Typography variant="body2" color="error" sx={{ mb: 1 }}>
          {error.message}
        </Typography>
        <Button size="small" onClick={() => setRetry({ params: ownParams ?? "", nonce: retry.nonce + 1 })}>
          Retry
        </Button>
      </Box>
    );
  } else if (!result) {
    body = <RowsSkeleton />;
  } else if (result.status === "incompatible") {
    body = (
      <Alert severity="info" sx={{ m: 1.5, fontSize: 12 }}>
        {result.message}
      </Alert>
    );
  } else if (result.rows.length === 0) {
    body = (
      <Typography variant="body2" color="text.secondary" sx={{ p: 2, textAlign: "center" }}>
        No data for this period
      </Typography>
    );
  } else {
    const max = Math.max(...result.rows.map((r) => r.metrics[result.sort] ?? 0));
    body = (
      <Box sx={{ px: 1, py: 0.5, opacity: own.loading && !fromOverview ? 0.6 : 1 }}>
        {result.rows.map((row) => (
          <BreakdownRowItem
            key={`${row.value}|${row.code ?? ""}`}
            breakdownKey={active}
            row={row}
            sort={result.sort}
            max={max}
            active={activeFilter?.value === row.value}
            onClick={() => context.onToggleFilter({ dimension: def.dimension, value: row.value })}
            siteUrl={context.siteUrl}
          />
        ))}
      </Box>
    );
  }

  return (
    <Paper variant="outlined" sx={{ display: "flex", flexDirection: "column", minWidth: 0, borderRadius: 2 }}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1,
          px: 1.5,
          py: 1,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Box
          role="tablist"
          // One line; scrolls sideways on narrow screens instead of wrapping.
          sx={{ display: "flex", gap: 0.5, minWidth: 0, overflowX: "auto", scrollbarWidth: "none" }}
        >
          {tabs.map((key) => (
            <ButtonBase
              key={key}
              role="tab"
              aria-selected={key === active}
              onClick={() => selectTab(key)}
              disabled={tabs.length === 1}
              sx={{
                px: 1,
                py: 0.5,
                borderRadius: 1,
                fontSize: 13,
                whiteSpace: "nowrap",
                flexShrink: 0,
                fontWeight: key === active ? 600 : 500,
                color: key === active ? "text.primary" : "text.secondary",
                bgcolor: key === active && tabs.length > 1 ? "action.selected" : "transparent",
                "&:hover": { color: "text.primary" },
                "&.Mui-disabled": { color: "text.primary" },
              }}
            >
              {BREAKDOWNS[key].label}
            </ButtonBase>
          ))}
        </Box>
        <BreakdownColumns breakdownKey={active} sort={sort} onSort={setSort} />
      </Box>

      <Box sx={{ minHeight: COMPACT_ROWS * ROW_HEIGHT + 8, flex: 1 }}>{body}</Box>

      {result?.status === "ok" && result.rows.length > 0 && (
        <Box sx={{ display: "flex", justifyContent: "center", py: 0.75, borderTop: 1, borderColor: "divider" }}>
          <Button
            size="small"
            color="inherit"
            endIcon={<OpenInFullRoundedIcon sx={{ fontSize: "14px !important" }} />}
            onClick={() => setExpanded(true)}
            sx={{ fontSize: 12, color: "text.secondary" }}
          >
            View all{result.rowCount > result.rows.length ? ` (${result.rowCount.toLocaleString("en-US")})` : ""}
          </Button>
        </Box>
      )}

      {expanded && (
        <ExpandedBreakdownDialog
          breakdownKey={active}
          initialSort={sort}
          onClose={() => setExpanded(false)}
          {...context}
        />
      )}
    </Paper>
  );
}
