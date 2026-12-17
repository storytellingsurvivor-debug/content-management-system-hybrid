"use client";

// Fetches one analytics endpoint for a given query string. Keeps the last
// good answer so the dashboard can dim it while a new query loads, or show it
// flagged as stale when a refresh fails — but never presents an old query's
// numbers as the answer to a new one.

import { useEffect, useState } from "react";
import { AnalyticsRequestError, getAnalytics } from "./api";

interface State<T> {
  requestKey: string | null;
  paramsKey: string | null;
  data: T | null;
  receivedAt: number | null;
  error: AnalyticsRequestError | null;
}

export interface Resource<T> {
  // Last successful answer, possibly for other params (see `isCurrent`).
  data: T | null;
  // `data` answers the params currently asked for.
  isCurrent: boolean;
  loading: boolean;
  error: AnalyticsRequestError | null;
}

const EMPTY = { requestKey: null, paramsKey: null, data: null, receivedAt: null, error: null };

export function useAnalyticsResource<T>(
  path: "overview" | "breakdown",
  // null = nothing to fetch (e.g. the overview already holds this table).
  params: string | null,
  accessKey: string,
  // Bumped by the Refresh button; sends refresh=1 for these params only.
  refresh: { params: string; nonce: number },
): Resource<T> {
  const forced = params !== null && refresh.nonce > 0 && refresh.params === params;
  const requestKey = params === null ? null : `${params}#${forced ? refresh.nonce : 0}`;
  const [state, setState] = useState<State<T>>(EMPTY);

  useEffect(() => {
    if (requestKey === null || params === null) return;
    const controller = new AbortController();
    const search = new URLSearchParams(params);
    if (forced) search.set("refresh", "1");
    getAnalytics<T>(path, search, accessKey, controller.signal).then(
      (data) =>
        setState({ requestKey, paramsKey: params, data, receivedAt: Date.now(), error: null }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState((previous) => ({
          ...previous,
          requestKey,
          error:
            error instanceof AnalyticsRequestError
              ? error
              : new AnalyticsRequestError("internal", "Unexpected error.", true),
        }));
      },
    );
    return () => controller.abort();
    // requestKey encodes params and the refresh nonce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey, accessKey, path]);

  return {
    data: state.data,
    isCurrent: params !== null && state.paramsKey === params,
    loading: requestKey !== null && state.requestKey !== requestKey,
    error: state.requestKey === requestKey ? state.error : null,
  };
}
