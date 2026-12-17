// Preview helpers for Happy Wall campaign ads: which ads run on a wall, which
// colors they end up with, and the "is this readable / will it fit" checks
// shown next to the preview. Pure functions: no React, no Supabase.

import type {
  CampaignAdRow,
  CampaignAdSettingRow,
} from "./campaignAdSchema";

// What the banner falls back to when neither the wall setting nor the ad sets
// a color. Keep in sync with the public site's default banner style.
export const DEFAULT_BANNER_TEXT = "#FFFFFF";
export const DEFAULT_BANNER_BG = "#111827";
// Used when an ad has no duration_ms.
export const DEFAULT_AD_DURATION_MS = 6000;

// Beyond this the banner wraps to 3+ lines on a phone.
export const MOBILE_COMFORT_CHARS = 90;

// How a wall with NO settings row treats an ad. The site decides this; the
// preview lets you pick so you can see both behaviours.
export type NoSettingBehaviour = "shown" | "hidden";

export type ColorSource = "wall" | "ad" | "default";

export interface ResolvedColors {
  text: string;
  bg: string;
  textSource: ColorSource;
  bgSource: ColorSource;
}

function clean(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  return v ? v : null;
}

// Wall override > ad color > default.
export function resolveColors(
  ad: Pick<CampaignAdRow, "text_color" | "bg_color">,
  setting?: Pick<CampaignAdSettingRow, "text_color" | "bg_color"> | null,
): ResolvedColors {
  const wallText = clean(setting?.text_color);
  const wallBg = clean(setting?.bg_color);
  const adText = clean(ad.text_color);
  const adBg = clean(ad.bg_color);
  return {
    text: wallText ?? adText ?? DEFAULT_BANNER_TEXT,
    bg: wallBg ?? adBg ?? DEFAULT_BANNER_BG,
    textSource: wallText ? "wall" : adText ? "ad" : "default",
    bgSource: wallBg ? "wall" : adBg ? "ad" : "default",
  };
}

export type AdSkipReason = "inactive" | "locale" | "disabled" | "noSetting";

export const SKIP_REASON_LABELS: Record<AdSkipReason, string> = {
  inactive: "Ad is switched off",
  locale: "Ad language doesn't match the wall",
  disabled: "Disabled for this wall",
  noSetting: "No setting for this wall",
};

// Why an ad would NOT run on a wall, or null when it runs.
export function adSkipReason(
  ad: CampaignAdRow,
  wallLanguage: string | null,
  setting: CampaignAdSettingRow | undefined,
  noSetting: NoSettingBehaviour,
): AdSkipReason | null {
  if (!ad.is_active) return "inactive";
  if (setting && !setting.is_enabled) return "disabled";
  if (!setting && noSetting === "hidden") return "noSetting";
  const lang = (wallLanguage ?? "").trim().toLowerCase().slice(0, 2);
  if (ad.locale && lang && ad.locale !== lang) return "locale";
  return null;
}

// The ads that rotate on a wall, in display order.
export function adsForWall(
  ads: CampaignAdRow[],
  wallId: number,
  wallLanguage: string | null,
  settings: CampaignAdSettingRow[],
  noSetting: NoSettingBehaviour,
): CampaignAdRow[] {
  const forWall = new Map(
    settings.filter((s) => s.wall_id === wallId).map((s) => [s.campaign_id, s]),
  );
  return [...ads]
    .sort((a, b) => a.position - b.position || a.id - b.id)
    .filter(
      (ad) =>
        adSkipReason(ad, wallLanguage, forWall.get(ad.id), noSetting) === null,
    );
}

// ---------------------------------------------------------------------------
// Color math (WCAG contrast)
// ---------------------------------------------------------------------------

export type Rgb = [number, number, number];

// Parses #rgb, #rrggbb, #rrggbbaa and rgb()/rgba(). Anything else (named
// colors, hsl, var()) returns null and contrast is simply not checked.
export function parseColor(value: string): Rgb | null {
  const v = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(v);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
  }
  const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(v);
  if (rgb) {
    const parts = [rgb[1], rgb[2], rgb[3]].map(Number);
    if (parts.every((n) => n <= 255)) return parts as Rgb;
  }
  return null;
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a: string, b: string): number | null {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return null;
  const la = luminance(ca);
  const lb = luminance(cb);
  const ratio = (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  return Math.round(ratio * 100) / 100;
}

export type ContrastGrade = "AAA" | "AA" | "AA large" | "Fail";

export function contrastGrade(ratio: number): ContrastGrade {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return "AA";
  if (ratio >= 3) return "AA large";
  return "Fail";
}

// Black or white, whichever reads better on `bg`.
export function bestTextOn(bg: string): string {
  const black = contrastRatio("#000000", bg) ?? 0;
  const white = contrastRatio("#FFFFFF", bg) ?? 0;
  return black > white ? "#000000" : "#FFFFFF";
}

// Ready-made banner palettes offered as one-click presets.
export const BANNER_PRESETS: { name: string; text: string; bg: string }[] = [
  { name: "Midnight", text: "#FFFFFF", bg: "#111827" },
  { name: "Indigo", text: "#FFFFFF", bg: "#4F46E5" },
  { name: "Pink", text: "#FFFFFF", bg: "#DB2777" },
  { name: "Sunshine", text: "#1F2937", bg: "#FDE68A" },
  { name: "Mint", text: "#064E3B", bg: "#A7F3D0" },
  { name: "Cream", text: "#3F2A1D", bg: "#FFF7ED" },
  { name: "Glass", text: "#FFFFFF", bg: "rgba(17,24,39,0.6)" },
];

// ---------------------------------------------------------------------------
// Checks shown under the preview
// ---------------------------------------------------------------------------

export interface PreviewCheck {
  tone: "success" | "warning" | "error" | "info";
  text: string;
}

export function previewChecks(
  ad: CampaignAdRow,
  colors: ResolvedColors,
  skip: AdSkipReason | null,
): PreviewCheck[] {
  const checks: PreviewCheck[] = [];

  if (skip) {
    checks.push({
      tone: "warning",
      text: `Won't run on this wall: ${SKIP_REASON_LABELS[skip].toLowerCase()}.`,
    });
  }

  const ratio = contrastRatio(colors.text, colors.bg);
  if (ratio === null) {
    checks.push({
      tone: "info",
      text: "Contrast not checked (use #hex or rgb() colors to check it).",
    });
  } else {
    const grade = contrastGrade(ratio);
    checks.push({
      tone: grade === "Fail" ? "error" : grade === "AA large" ? "warning" : "success",
      text:
        grade === "Fail"
          ? `Contrast ${ratio}:1 is too low — hard to read. Try ${bestTextOn(colors.bg)} text.`
          : grade === "AA large"
            ? `Contrast ${ratio}:1 only passes for large/bold text (aim for 4.5:1).`
            : `Contrast ${ratio}:1 — ${grade}, easy to read.`,
    });
  }
  if (/^rgba\(/i.test(colors.bg.trim())) {
    checks.push({
      tone: "info",
      text: "Background is see-through: check it on both backgrounds below.",
    });
  }

  const length = ad.message.trim().length;
  if (length > MOBILE_COMFORT_CHARS) {
    checks.push({
      tone: "warning",
      text: `${length} characters — long for a phone (aim for under ${MOBILE_COMFORT_CHARS}).`,
    });
  }

  const duration = ad.duration_ms ?? DEFAULT_AD_DURATION_MS;
  // ~ 15 characters per second reading speed, plus 1.5 s to notice the banner.
  const readMs = Math.round((length / 15) * 1000 + 1500);
  if (duration < readMs) {
    checks.push({
      tone: "warning",
      text: `Shown for ${(duration / 1000).toFixed(1)} s but needs about ${(readMs / 1000).toFixed(1)} s to read.`,
    });
  }

  if (ad.href) {
    if (/^http:\/\//i.test(ad.href)) {
      checks.push({ tone: "warning", text: "Link uses http:// — prefer https://." });
    }
    if (ad.open_in_new_tab && ad.rel_policy === "follow") {
      checks.push({
        tone: "info",
        text: "Opens in a new tab with rel “follow”: noopener-noreferrer is safer.",
      });
    }
  }

  return checks;
}
