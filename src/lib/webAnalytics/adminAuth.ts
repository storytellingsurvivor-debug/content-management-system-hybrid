import "server-only";

// Admin gate for the analytics endpoints. The CMS has no login of its own:
// an admin "connects" by entering the Happy Milo Supabase key, which the
// browser keeps in memory. The analytics routes reuse exactly that credential:
// the dashboard sends it in a header and the server checks it against the
// Happy Milo Supabase project with the same probe the Connect button runs
// (read one `blog` row). The project URL is fixed server-side, so a caller
// cannot point the check at a Supabase project of their own.

import { createHash } from "node:crypto";
import { BRAND_PRESETS } from "@/lib/brands";
import { ADMIN_KEY_HEADER } from "./model";
import { AnalyticsError } from "./reports";

const HAPPY_SUPABASE_URL =
  BRAND_PRESETS.find((preset) => preset.key === "happy")?.url ?? "";
const VERIFIED_TTL_MS = 10 * 60 * 1000;
const PROBE_TIMEOUT_MS = 5000;

// sha256(key) -> expiry. Keys themselves are never stored.
const verified = new Map<string, number>();

function fingerprint(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

async function probe(key: string): Promise<boolean> {
  let response: Response;
  try {
    response = await fetch(`${HAPPY_SUPABASE_URL}/rest/v1/blog?select=id&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new AnalyticsError(
      "unavailable",
      "Could not verify admin access (Supabase unreachable). Try again.",
      true,
    );
  }
  if (response.ok) return true;
  if (response.status === 401 || response.status === 403) return false;
  throw new AnalyticsError(
    "unavailable",
    `Could not verify admin access (Supabase answered ${response.status}).`,
    true,
  );
}

// Throws `unauthorized` unless the request carries a valid Happy Milo key.
export async function requireAdmin(request: Request): Promise<void> {
  const key = request.headers.get(ADMIN_KEY_HEADER)?.trim() ?? "";
  if (!key || key.length > 4096 || !HAPPY_SUPABASE_URL) {
    throw new AnalyticsError("unauthorized", "Connect to Happy Milo in the CMS first.");
  }
  const id = fingerprint(key);
  const now = Date.now();
  const expiry = verified.get(id);
  if (expiry && expiry > now) return;

  if (!(await probe(key))) {
    verified.delete(id);
    throw new AnalyticsError(
      "unauthorized",
      "This key is not a valid Happy Milo key. Reconnect in the CMS.",
    );
  }
  verified.set(id, now + VERIFIED_TTL_MS);
  if (verified.size > 100) {
    for (const [entry, until] of verified) if (until <= now) verified.delete(entry);
  }
}
