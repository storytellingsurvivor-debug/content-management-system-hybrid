// Display formatting for the Web Analytics dashboard.

import type { BreakdownKey, Change, MetricKey } from "@/lib/webAnalytics/model";

const full = new Intl.NumberFormat("en-US");
const compactFormat = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatMetric(metric: MetricKey, value: number | null): string {
  if (value === null) return "—";
  if (metric === "bounceRate") return `${(value * 100).toFixed(1)}%`;
  return full.format(Math.round(value));
}

// Tables: 12.3K style past 10,000, exact below.
export function formatCompact(value: number | undefined): string {
  if (value === undefined) return "—";
  return value >= 10000 ? compactFormat.format(value) : full.format(value);
}

export function formatExact(value: number | undefined): string {
  return value === undefined ? "—" : full.format(value);
}

export function formatShare(share: number | undefined): string {
  if (share === undefined) return "—";
  if (share > 0 && share < 0.005) return "<0.5%";
  return `${Math.round(share * 100)}%`;
}

// Magnitude only; the badge's arrow and colour carry the direction.
export function formatChange(change: Change): string {
  switch (change.kind) {
    case "none":
      return "";
    case "new":
      return "New";
    case "points":
      return `${Math.abs(change.value).toFixed(1)} pts`;
    case "percent": {
      const pct = Math.abs(change.value * 100);
      const rounded = pct < 10 && pct !== 0 ? Number(pct.toFixed(1)) : Math.round(pct);
      return `${compactFormat.format(rounded)}%`;
    }
  }
}

// ── Dates (bucket keys are already in the property time zone) ────────────────

function keyToUtcDate(key: string): Date {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(4, 6)) - 1;
  const d = Number(key.slice(6, 8));
  const h = key.length >= 10 ? Number(key.slice(8, 10)) : 0;
  return new Date(Date.UTC(y, m, d, h));
}

const dayShort = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dayLong = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function bucketAxisLabel(key: string): string {
  if (key.length >= 10) return `${key.slice(8, 10)}:00`;
  return dayShort.format(keyToUtcDate(key));
}

export function bucketTooltipLabel(key: string): string {
  const day = dayLong.format(keyToUtcDate(key));
  return key.length >= 10 ? `${day}, ${key.slice(8, 10)}:00` : day;
}

export function formatSpan(start: string, end: string): string {
  const a = keyToUtcDate(start.replaceAll("-", ""));
  const b = keyToUtcDate(end.replaceAll("-", ""));
  const withYear = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  if (start === end) return withYear.format(a);
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return `${(sameYear ? dayShort : withYear).format(a)} – ${withYear.format(b)}`;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// ── Row labels ──────────────────────────────────────────────────────────────

export function flagEmoji(code: string | undefined): string {
  if (!code || !/^[A-Z]{2}$/i.test(code)) return "";
  return String.fromCodePoint(
    ...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65),
  );
}

export function rowLabel(key: BreakdownKey, value: string): string {
  if (!value) return "(not set)";
  if (key === "sources" && value === "(direct)") return "Direct";
  if (key === "mediums" && value === "(none)") return "None (direct)";
  if (key === "devices") return value.charAt(0).toUpperCase() + value.slice(1);
  if (key === "referrers") {
    try {
      const url = new URL(value);
      return `${url.host}${url.pathname === "/" ? "" : url.pathname}`;
    } catch {
      return value;
    }
  }
  return value;
}

// Domain to fetch a favicon for, when the row names a website.
export function faviconDomain(key: BreakdownKey, value: string): string | null {
  if (key === "referrers") {
    try {
      return new URL(value).hostname;
    } catch {
      return null;
    }
  }
  if (key !== "sources") return null;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(value) ? value : null;
}
