"use client";

// "View all": up to 1,000 rows of one breakdown, searchable and sortable.
// Fetched only when opened.

import { useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  TextField,
  Typography,
} from "@mui/material";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import {
  BREAKDOWNS,
  EXPANDED_ROWS,
  type BreakdownKey,
  type BreakdownMetric,
  type BreakdownResponse,
} from "@/lib/webAnalytics/model";
import {
  BreakdownColumns,
  BreakdownRowItem,
  RowsSkeleton,
  breakdownParams,
  type BreakdownContext,
} from "./BreakdownRows";
import { rowLabel } from "./format";
import { useAnalyticsResource } from "./useAnalyticsResource";

interface ExpandedBreakdownDialogProps extends BreakdownContext {
  breakdownKey: BreakdownKey;
  initialSort: BreakdownMetric;
  onClose: () => void;
}

export function ExpandedBreakdownDialog({
  breakdownKey,
  initialSort,
  onClose,
  ...context
}: ExpandedBreakdownDialogProps) {
  const def = BREAKDOWNS[breakdownKey];
  const [sort, setSort] = useState(initialSort);
  const [search, setSearch] = useState("");
  const [retry, setRetry] = useState({ params: "", nonce: 0 });
  const params = breakdownParams(context.queryParams, breakdownKey, sort, EXPANDED_ROWS);
  const resource = useAnalyticsResource<BreakdownResponse>(
    "breakdown",
    params,
    context.accessKey,
    retry.params === params ? retry : context.refresh,
  );
  const result = resource.isCurrent ? resource.data?.result : undefined;
  const activeFilter = context.filters.find((f) => f.dimension === def.dimension);

  const visible = useMemo(() => {
    if (result?.status !== "ok") return [];
    const needle = search.trim().toLowerCase();
    if (!needle) return result.rows;
    return result.rows.filter(
      (row) =>
        row.value.toLowerCase().includes(needle) ||
        rowLabel(breakdownKey, row.value).toLowerCase().includes(needle),
    );
  }, [result, search, breakdownKey]);
  const max = result?.status === "ok" ? Math.max(0, ...result.rows.map((r) => r.metrics[result.sort] ?? 0)) : 0;

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" scroll="paper">
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 2, py: 1.5, fontSize: 16 }}>
        <Box sx={{ flex: 1 }}>{def.label}</Box>
        <TextField
          size="small"
          autoFocus
          placeholder="Search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchRoundedIcon fontSize="small" />
                </InputAdornment>
              ),
            },
            htmlInput: { "aria-label": `Search ${def.label}` },
          }}
          sx={{ width: 240, "& input": { py: 0.75, fontSize: 13 } }}
        />
        <IconButton onClick={onClose} aria-label="Close" size="small">
          <CloseRoundedIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <Box sx={{ display: "flex", justifyContent: "flex-end", px: 3, pb: 1, borderBottom: 1, borderColor: "divider" }}>
        <BreakdownColumns breakdownKey={breakdownKey} sort={sort} onSort={setSort} />
      </Box>
      <DialogContent sx={{ px: 2, py: 1, minHeight: 360 }}>
        {resource.error && !result ? (
          <Box sx={{ p: 2 }}>
            <Typography variant="body2" color="error" sx={{ mb: 1 }}>
              {resource.error.message}
            </Typography>
            <Button size="small" onClick={() => setRetry({ params, nonce: retry.nonce + 1 })}>
              Retry
            </Button>
          </Box>
        ) : !result ? (
          <RowsSkeleton rows={10} />
        ) : result.status === "incompatible" ? (
          <Alert severity="info">{result.message}</Alert>
        ) : visible.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ p: 3, textAlign: "center" }}>
            {search ? "No match" : "No data for this period"}
          </Typography>
        ) : (
          visible.map((row) => (
            <BreakdownRowItem
              key={`${row.value}|${row.code ?? ""}`}
              breakdownKey={breakdownKey}
              row={row}
              sort={result.sort}
              max={max}
              active={activeFilter?.value === row.value}
              onClick={() => {
                context.onToggleFilter({ dimension: def.dimension, value: row.value });
                onClose();
              }}
              siteUrl={context.siteUrl}
            />
          ))
        )}
        {result?.status === "ok" && result.rowCount > result.rows.length && (
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", textAlign: "center", py: 1 }}>
            Top {result.rows.length.toLocaleString("en-US")} of {result.rowCount.toLocaleString("en-US")} — search covers these rows.
          </Typography>
        )}
      </DialogContent>
    </Dialog>
  );
}
