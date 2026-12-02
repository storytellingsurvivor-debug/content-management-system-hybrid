"use client";

import { useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BlogRow } from "@/types/blog";
import { detectMessageWallFk, inferMessageColumns } from "@/lib/happyWallSchema";

// Message count per wall, for the walls currently on screen only (one cheap
// HEAD count query per wall, cached so paging back does not refetch).
export function useWallMessageCounts(
  client: SupabaseClient | null,
  messageTable: string | null,
  wallTable: string,
  walls: { id: string; slug: string }[],
): Record<string, number> {
  const [fkField, setFkField] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});

  // Find the column linking a message to its wall (probe one row).
  useEffect(() => {
    let cancelled = false;
    setCounts({});
    (async () => {
      if (!client || !messageTable) {
        if (!cancelled) setFkField(null);
        return;
      }
      const { data } = await client.from(messageTable).select("*").limit(1);
      if (cancelled) return;
      const columns = inferMessageColumns((data?.[0] ?? null) as BlogRow | null);
      setFkField(detectMessageWallFk(columns, wallTable));
    })();
    return () => {
      cancelled = true;
    };
  }, [client, messageTable, wallTable]);

  const key = useMemo(() => walls.map((w) => w.id).join(","), [walls]);

  useEffect(() => {
    if (!client || !messageTable || !fkField) return;
    const missing = walls.filter((w) => counts[w.id] === undefined);
    if (missing.length === 0) return;
    let cancelled = false;
    (async () => {
      const results = await Promise.all(
        missing.map(async (w) => {
          const value: string | number = /slug/i.test(fkField)
            ? w.slug
            : Number.isNaN(Number(w.id))
              ? w.id
              : Number(w.id);
          const { count, error } = await client
            .from(messageTable)
            .select("*", { count: "exact", head: true })
            .eq(fkField, value);
          return [w.id, error ? 0 : (count ?? 0)] as const;
        }),
      );
      if (cancelled) return;
      setCounts((prev) => ({ ...prev, ...Object.fromEntries(results) }));
    })();
    return () => {
      cancelled = true;
    };
    // `counts` is read only to skip cached walls; refetch when the page changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, messageTable, fkField, key]);

  return counts;
}
