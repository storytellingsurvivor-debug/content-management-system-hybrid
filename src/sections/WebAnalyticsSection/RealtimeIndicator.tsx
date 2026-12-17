"use client";

// "● 12 active users · Last 30 min" from GA4's realtime API. Polls on its own
// (~60 s) and only while the tab is visible; the historical reports are not
// refetched when it ticks.

import { useEffect, useState } from "react";
import { Box, Skeleton, Tooltip, Typography } from "@mui/material";
import type { RealtimeResponse } from "@/lib/webAnalytics/model";
import { AnalyticsRequestError, getAnalytics } from "./api";
import { formatTime } from "./format";

const POLL_MS = 60 * 1000;

interface RealtimeState {
  data: RealtimeResponse | null;
  error: AnalyticsRequestError | null;
}

export function RealtimeIndicator({ accessKey }: { accessKey: string }) {
  const [state, setState] = useState<RealtimeState>({ data: null, error: null });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;
    let lastFetch = 0;

    const poll = async () => {
      clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      controller?.abort();
      controller = new AbortController();
      lastFetch = Date.now();
      try {
        const data = await getAnalytics<RealtimeResponse>(
          "realtime",
          new URLSearchParams(),
          accessKey,
          controller.signal,
        );
        setState({ data, error: null });
      } catch (error) {
        if (controller.signal.aborted) return;
        setState((previous) => ({
          data: previous.data,
          error:
            error instanceof AnalyticsRequestError
              ? error
              : new AnalyticsRequestError("internal", "Realtime failed.", true),
        }));
      }
      timer = setTimeout(poll, POLL_MS);
    };

    const onVisibility = () => {
      if (document.visibilityState !== "visible") {
        clearTimeout(timer);
        controller?.abort();
        return;
      }
      // Back on the tab: refresh at once if the last value is old.
      if (Date.now() - lastFetch >= POLL_MS) void poll();
      else timer = setTimeout(poll, POLL_MS - (Date.now() - lastFetch));
    };

    void poll();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [accessKey]);

  const { data, error } = state;
  if (!data && !error) {
    return <Skeleton variant="text" width={170} sx={{ fontSize: 13 }} />;
  }
  if (!data && error) {
    // Configuration problems are explained by the main dashboard.
    return (
      <Tooltip title={error.message}>
        <Typography variant="caption" color="text.secondary">
          ○ Realtime unavailable
        </Typography>
      </Tooltip>
    );
  }

  const active = data!.activeUsers;
  const stale = Boolean(error) || data!.stale;
  return (
    <Tooltip
      title={
        stale
          ? `Last known value (${formatTime(data!.fetchedAt)}) — realtime refresh failed.`
          : `GA4 realtime · updated ${formatTime(data!.fetchedAt)} · refreshes every minute`
      }
    >
      <Box
        sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}
        aria-live="polite"
      >
        <Box
          sx={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            bgcolor: stale ? "text.disabled" : "success.main",
            boxShadow: stale ? "none" : (t) => `0 0 0 3px ${t.palette.success.main}33`,
          }}
        />
        <Typography variant="caption" sx={{ color: "text.secondary", whiteSpace: "nowrap" }}>
          <Box component="span" sx={{ color: "text.primary", fontWeight: 600 }}>
            {active.toLocaleString("en-US")}
          </Box>{" "}
          active {active === 1 ? "user" : "users"} · Last 30 min
        </Typography>
      </Box>
    </Tooltip>
  );
}
