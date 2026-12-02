"use client";

import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BlogRow } from "@/types/blog";
import { detectMessageWallFk, inferMessageColumns } from "@/lib/happyWallSchema";

const PAGE_SIZE = 1000; // PostgREST default max rows per request

export interface WallMessageCounts {
  // Keyed by wall id, or by slug when messages reference walls by slug.
  counts: Record<string, number>;
  keyBy: "id" | "slug";
  loading: boolean;
  ready: boolean; // false when there is no message table / FK to count with
}

// Message count for every wall, so the grid can sort and filter on it.
// Reads only the FK column of the message table, 1000 rows at a time.
// `reloadKey` changes (e.g. after Refresh) trigger a recount.
export function useWallMessageCounts(
  client: SupabaseClient | null,
  messageTable: string | null,
  wallTable: string,
  reloadKey: unknown,
): WallMessageCounts {
  const [state, setState] = useState<WallMessageCounts>({
    counts: {},
    keyBy: "id",
    loading: false,
    ready: false,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!client || !messageTable) {
        if (!cancelled) setState({ counts: {}, keyBy: "id", loading: false, ready: false });
        return;
      }
      setState((prev) => ({ ...prev, loading: true }));
      const probe = await client.from(messageTable).select("*").limit(1);
      const fk = detectMessageWallFk(
        inferMessageColumns((probe.data?.[0] ?? null) as BlogRow | null),
        wallTable,
      );
      if (cancelled) return;
      if (!fk) {
        setState({ counts: {}, keyBy: "id", loading: false, ready: false });
        return;
      }
      const counts: Record<string, number> = {};
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await client
          .from(messageTable)
          .select(fk)
          .order(fk, { ascending: true })
          .order("id", { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        if (cancelled) return;
        if (error || !data) break;
        for (const row of data as unknown as Record<string, unknown>[]) {
          const key = String(row[fk] ?? "").trim();
          if (key) counts[key] = (counts[key] ?? 0) + 1;
        }
        if (data.length < PAGE_SIZE) break;
      }
      if (cancelled) return;
      setState({ counts, keyBy: /slug/i.test(fk) ? "slug" : "id", loading: false, ready: true });
    })();
    return () => {
      cancelled = true;
    };
  }, [client, messageTable, wallTable, reloadKey]);

  return state;
}
