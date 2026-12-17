# Happy Wall — Campaign ads

Admin: **Happy Wall → Campaign ads** tab (after Analytics).

## Tables

| Table | What |
| --- | --- |
| `happy_wall_campaign_ads` | The ads: message, locale (`en`/`fr`/empty = all), order (`position`), duration, link + rel policy, icon, colors, on/off. |
| `happy_wall_campaign_ads_settings` | One row per (ad, wall): `is_enabled`, and optional `text_color` / `bg_color` that override the ad's colors on that wall. |

Names follow the wall table (`hope_wall_*` on older DBs).

## What the tab does

1. **Ads** — create, edit, duplicate, delete, reorder, switch on/off. Form validation mirrors the DB checks.
2. **Per-wall settings** — by ad or by wall, set each pair to On / Off / No setting (deletes the row). Bulk buttons for everything listed.
3. **Live preview** — the bottom banner over the wall's mobile and desktop backgrounds, playing the wall's real rotation (or one pinned ad), with:
   - per-wall color overrides, presets, "auto text color";
   - checks: contrast (WCAG), message length on phones, enough time to read, http links, rel policy, and why an ad wouldn't run on the wall.

Color priority: **wall setting → ad → default** (`#FFFFFF` on `#111827`, see `src/lib/campaignAdPreview.ts`; keep in sync with the site).

An ad runs on a wall when it is active, not disabled for that wall, and its locale matches the wall's language (empty locale = every language). What a wall with **no setting** does is decided by the site: the preview has a switch to show both behaviours.

## Required migration for per-wall colors

The original schema forces `text_color` / `bg_color` to be NULL in the settings table. Run
[`docs/sql/campaign-ads-settings-colors.sql`](sql/campaign-ads-settings-colors.sql) in the Supabase SQL editor (STAGING, then PROD). Until then, saving colors shows a clear error; everything else works.

## RLS

The anon key needs SELECT / INSERT / UPDATE / DELETE on both tables (and SELECT on the wall table). A write that changes 0 rows is reported as a missing RLS policy.

## Self-check

```bash
node --experimental-strip-types src/lib/campaignAdPreview.check.ts
```
