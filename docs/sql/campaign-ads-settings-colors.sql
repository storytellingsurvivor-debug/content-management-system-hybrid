-- Allow per-wall color overrides on Happy Wall campaign ads.
--
-- The original table only allowed NULL in text_color / bg_color
-- (CHECK (text_color IS NULL) / CHECK (bg_color IS NULL)), so the admin's
-- "Wall colors" override can't be saved. This swaps those checks for a light
-- format check (hex, rgb/rgba, hsl/hsla or a CSS color name).
--
-- Run once per environment (STAGING first, then PROD) in the Supabase SQL editor.

alter table public.happy_wall_campaign_ads_settings
  drop constraint if exists hope_wall_campaign_ads_settings_text_color_check,
  drop constraint if exists hope_wall_campaign_ads_settings_bg_color_check;

alter table public.happy_wall_campaign_ads_settings
  add constraint happy_wall_campaign_ads_settings_text_color_check check (
    text_color is null
    or text_color ~* '^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([^)]*\)|[a-z]+)$'
  ),
  add constraint happy_wall_campaign_ads_settings_bg_color_check check (
    bg_color is null
    or bg_color ~* '^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([^)]*\)|[a-z]+)$'
  );

-- Same format check on the ads table itself (optional but recommended).
-- NOT VALID: existing rows aren't re-checked, so this never fails on old data.
alter table public.happy_wall_campaign_ads
  drop constraint if exists happy_wall_campaign_ads_text_color_check,
  drop constraint if exists happy_wall_campaign_ads_bg_color_check;

alter table public.happy_wall_campaign_ads
  add constraint happy_wall_campaign_ads_text_color_check check (
    text_color is null
    or text_color ~* '^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([^)]*\)|[a-z]+)$'
  ) not valid,
  add constraint happy_wall_campaign_ads_bg_color_check check (
    bg_color is null
    or bg_color ~* '^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([^)]*\)|[a-z]+)$'
  ) not valid;
