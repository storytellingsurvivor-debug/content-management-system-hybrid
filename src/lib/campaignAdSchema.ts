// Happy Wall campaign ads: the rotating promo messages shown on the wall.
//
// Tables follow the wall table's name: on Happy-Milo that is
//   happy_wall_campaign_ads           -> the ads themselves
//   happy_wall_campaign_ads_settings  -> one row per (ad, wall): on/off per wall
// (constraint names still say hope_wall from the old naming).

export interface CampaignAdTables {
  ads: string;
  settings: string;
  // FK column in the settings table pointing at the wall (happy_wall_id).
  wallColumn: string;
}

export function campaignAdTablesFor(wallTable: string): CampaignAdTables {
  return {
    ads: `${wallTable}_campaign_ads`,
    settings: `${wallTable}_campaign_ads_settings`,
    wallColumn: `${wallTable}_id`,
  };
}

// A per-wall setting row. text_color / bg_color override the ad's colors on
// that wall only. NOTE: the original schema has CHECK (... IS NULL) on both;
// run docs/sql/campaign-ads-settings-colors.sql to allow real colors.
export interface CampaignAdSettingRow {
  id: number;
  campaign_id: number;
  wall_id: number;
  is_enabled: boolean;
  text_color: string | null;
  bg_color: string | null;
}

// "none" = no settings row for that (ad, wall) pair.
export type CampaignAdWallState = "none" | "enabled" | "disabled";

export const WALL_STATE_LABELS: Record<CampaignAdWallState, string> = {
  none: "No setting",
  enabled: "Enabled",
  disabled: "Disabled",
};

export function settingState(
  row: CampaignAdSettingRow | undefined,
): CampaignAdWallState {
  if (!row) return "none";
  return row.is_enabled ? "enabled" : "disabled";
}

export function settingKey(campaignId: number, wallId: number): string {
  return `${campaignId}:${wallId}`;
}

export const CAMPAIGN_AD_LOCALES = ["en", "fr"] as const;
export type CampaignAdLocale = (typeof CAMPAIGN_AD_LOCALES)[number];

export const CAMPAIGN_AD_REL_POLICIES = [
  "follow",
  "nofollow",
  "noopener-noreferrer",
  "nofollow-noopener-noreferrer",
] as const;
export type CampaignAdRelPolicy = (typeof CAMPAIGN_AD_REL_POLICIES)[number];

export const DEFAULT_REL_POLICY: CampaignAdRelPolicy = "noopener-noreferrer";

export interface CampaignAdRow {
  id: number;
  created_at: string;
  is_active: boolean;
  position: number;
  locale: CampaignAdLocale | null;
  message: string;
  duration_ms: number | null;
  href: string | null;
  icon_key: string | null;
  open_in_new_tab: boolean;
  rel_policy: CampaignAdRelPolicy;
  text_color: string | null;
  bg_color: string | null;
}

// What the form edits. Strings stay strings until save so inputs can be empty.
export interface CampaignAdDraft {
  is_active: boolean;
  position: string;
  locale: "" | CampaignAdLocale;
  message: string;
  duration_ms: string;
  href: string;
  icon_key: string;
  open_in_new_tab: boolean;
  rel_policy: CampaignAdRelPolicy;
  text_color: string;
  bg_color: string;
}

export type CampaignAdPayload = Omit<CampaignAdRow, "id" | "created_at">;

export function emptyDraft(position = 0): CampaignAdDraft {
  return {
    is_active: true,
    position: String(position),
    locale: "",
    message: "",
    duration_ms: "",
    href: "",
    icon_key: "",
    open_in_new_tab: true,
    rel_policy: DEFAULT_REL_POLICY,
    text_color: "",
    bg_color: "",
  };
}

export function rowToDraft(row: CampaignAdRow): CampaignAdDraft {
  return {
    is_active: row.is_active,
    position: String(row.position ?? 0),
    locale: row.locale ?? "",
    message: row.message ?? "",
    duration_ms: row.duration_ms == null ? "" : String(row.duration_ms),
    href: row.href ?? "",
    icon_key: row.icon_key ?? "",
    open_in_new_tab: row.open_in_new_tab,
    rel_policy: row.rel_policy ?? DEFAULT_REL_POLICY,
    text_color: row.text_color ?? "",
    bg_color: row.bg_color ?? "",
  };
}

const COLOR_RE =
  /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([^)]*\)|[a-z]+)$/i;

export function isValidCssColor(value: string): boolean {
  return COLOR_RE.test(value.trim());
}

function blankToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

// Validates a draft and builds the row to send. Returns errors when invalid.
export function draftToPayload(
  draft: CampaignAdDraft,
): { payload: CampaignAdPayload; errors: [] } | { payload: null; errors: string[] } {
  const errors: string[] = [];

  const message = draft.message.trim();
  if (!message) errors.push("Message is required.");

  const position = Number(draft.position.trim() || "0");
  if (!Number.isInteger(position)) errors.push("Position must be a whole number.");

  let duration: number | null = null;
  if (draft.duration_ms.trim()) {
    duration = Number(draft.duration_ms.trim());
    if (!Number.isInteger(duration) || duration <= 0) {
      errors.push("Duration must be a whole number of milliseconds above 0.");
    }
  }

  const href = blankToNull(draft.href);
  if (href && !/^(https?:\/\/|\/|mailto:|tel:|#)/i.test(href)) {
    errors.push("Link must start with https://, http://, /, mailto:, tel: or #.");
  }

  const textColor = blankToNull(draft.text_color);
  if (textColor && !COLOR_RE.test(textColor)) {
    errors.push("Text color is not a valid CSS color.");
  }
  const bgColor = blankToNull(draft.bg_color);
  if (bgColor && !COLOR_RE.test(bgColor)) {
    errors.push("Background color is not a valid CSS color.");
  }

  if (errors.length > 0) return { payload: null, errors };

  return {
    errors: [],
    payload: {
      is_active: draft.is_active,
      position,
      locale: draft.locale || null,
      message,
      duration_ms: duration,
      href,
      icon_key: blankToNull(draft.icon_key),
      open_in_new_tab: draft.open_in_new_tab,
      rel_policy: draft.rel_policy,
      text_color: textColor,
      bg_color: bgColor,
    },
  };
}

// The rel attribute the site should render for a policy.
export function relAttribute(policy: CampaignAdRelPolicy): string | undefined {
  switch (policy) {
    case "follow":
      return undefined;
    case "nofollow":
      return "nofollow";
    case "noopener-noreferrer":
      return "noopener noreferrer";
    case "nofollow-noopener-noreferrer":
      return "nofollow noopener noreferrer";
  }
}
