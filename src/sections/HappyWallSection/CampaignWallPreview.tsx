"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import PauseRounded from "@mui/icons-material/PauseRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import SkipNextRounded from "@mui/icons-material/SkipNextRounded";
import SkipPreviousRounded from "@mui/icons-material/SkipPreviousRounded";
import {
  isValidCssColor,
  settingKey,
  type CampaignAdRow,
  type CampaignAdSettingRow,
} from "@/lib/campaignAdSchema";
import {
  adSkipReason,
  adsForWall,
  BANNER_PRESETS,
  bestTextOn,
  DEFAULT_AD_DURATION_MS,
  previewChecks,
  resolveColors,
  type ColorSource,
  type NoSettingBehaviour,
  type ResolvedColors,
} from "@/lib/campaignAdPreview";
import { DeviceFrame } from "./BackgroundPreview";
import type { SettingPair, WallOption } from "./CampaignAdSettingsPanel";

interface CampaignWallPreviewProps {
  walls: WallOption[];
  ads: CampaignAdRow[];
  settings: CampaignAdSettingRow[];
  wallId: string;
  onWallId: (id: string) => void;
  // "" = play the wall's whole rotation; an id = pin that one ad.
  adId: string;
  onAdId: (id: string) => void;
  busy: boolean;
  onSaveColors: (pair: SettingPair, text: string | null, bg: string | null) => void;
}

// Best-effort icon for common icon_key values; the site owns the real mapping.
const ICON_GUESS: Record<string, string> = {
  heart: "❤️",
  love: "❤️",
  gift: "🎁",
  star: "⭐",
  sparkles: "✨",
  megaphone: "📣",
  announcement: "📣",
  info: "ℹ️",
  calendar: "📅",
  event: "📅",
  ticket: "🎟️",
  music: "🎵",
  fire: "🔥",
  party: "🎉",
  celebration: "🎉",
  link: "🔗",
  shop: "🛍️",
  cart: "🛒",
};

const SOURCE_LABEL: Record<ColorSource, string> = {
  wall: "this wall",
  ad: "the ad",
  default: "default",
};

function Banner({
  ad,
  colors,
  variant,
  progressKey,
  durationMs,
  playing,
}: {
  ad: CampaignAdRow;
  colors: ResolvedColors;
  variant: "mobile" | "desktop";
  progressKey: string;
  durationMs: number;
  playing: boolean;
}) {
  const isMobile = variant === "mobile";
  const icon = ad.icon_key ? ICON_GUESS[ad.icon_key.trim().toLowerCase()] ?? "•" : null;
  return (
    <Box
      role="status"
      sx={{
        position: "absolute",
        left: isMobile ? 6 : 12,
        right: isMobile ? 6 : 12,
        bottom: isMobile ? 10 : 12,
        px: isMobile ? 1 : 1.5,
        py: isMobile ? 0.75 : 1,
        borderRadius: isMobile ? 1.5 : 2,
        color: colors.text,
        background: colors.bg,
        boxShadow: "0 6px 18px rgba(0,0,0,0.35)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        gap: isMobile ? 0.5 : 1,
        overflow: "hidden",
        animation: "campaignBannerIn 350ms ease-out",
        "@keyframes campaignBannerIn": {
          from: { opacity: 0, transform: "translateY(12px)" },
          to: { opacity: 1, transform: "translateY(0)" },
        },
      }}
      key={progressKey}
    >
      {icon && (
        <Box component="span" sx={{ fontSize: isMobile ? 11 : 15, lineHeight: 1 }}>
          {icon}
        </Box>
      )}
      <Typography
        component="span"
        sx={{
          flex: 1,
          minWidth: 0,
          fontSize: isMobile ? 9.5 : 13,
          fontWeight: 600,
          lineHeight: 1.3,
          color: "inherit",
          display: "-webkit-box",
          WebkitLineClamp: isMobile ? 3 : 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {ad.message}
      </Typography>
      {ad.href && (
        <Box
          component="span"
          sx={{
            fontSize: isMobile ? 9 : 12,
            fontWeight: 700,
            whiteSpace: "nowrap",
            textDecoration: "underline",
            opacity: 0.95,
          }}
        >
          {isMobile ? "›" : "Learn more ›"}
        </Box>
      )}
      {/* Remaining time on this ad. */}
      <Box
        sx={{
          position: "absolute",
          left: 0,
          bottom: 0,
          height: 2,
          width: "100%",
          bgcolor: "currentColor",
          opacity: 0.45,
          transformOrigin: "left",
          animation: `campaignBannerProgress ${durationMs}ms linear forwards`,
          animationPlayState: playing ? "running" : "paused",
          "@keyframes campaignBannerProgress": {
            from: { transform: "scaleX(1)" },
            to: { transform: "scaleX(0)" },
          },
        }}
      />
    </Box>
  );
}

function ColorField({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const invalid = value.trim() !== "" && !isValidCssColor(value);
  return (
    <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
      <input
        type="color"
        aria-label={`Pick ${label.toLowerCase()}`}
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : /^#[0-9a-f]{6}$/i.test(placeholder) ? placeholder : "#ffffff"}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        style={{ width: 36, height: 36, border: "none", background: "none", padding: 0 }}
      />
      <TextField
        size="small"
        label={label}
        value={value}
        placeholder={placeholder}
        error={invalid}
        helperText={invalid ? "Not a valid color" : value ? " " : `Inherits ${placeholder}`}
        onChange={(e) => onChange(e.target.value)}
        sx={{ width: 180 }}
      />
    </Box>
  );
}

export function CampaignWallPreview({
  walls,
  ads,
  settings,
  wallId,
  onWallId,
  adId,
  onAdId,
  busy,
  onSaveColors,
}: CampaignWallPreviewProps) {
  const [noSetting, setNoSetting] = useState<NoSettingBehaviour>("shown");
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [draftText, setDraftText] = useState("");
  const [draftBg, setDraftBg] = useState("");

  const wall = walls.find((w) => String(w.id) === wallId) ?? null;

  const rotation = useMemo(
    () =>
      wall
        ? adsForWall(ads, wall.id, wall.language, settings, noSetting)
        : [],
    [ads, wall, settings, noSetting],
  );
  const pinned = adId ? ads.find((a) => String(a.id) === adId) ?? null : null;
  const playlist = pinned ? [pinned] : rotation;
  const safeIndex = playlist.length ? index % playlist.length : 0;
  const ad = playlist[safeIndex] ?? null;

  const setting = ad && wall
    ? settings.find((s) => s.campaign_id === ad.id && s.wall_id === wall.id)
    : undefined;
  const pairKey = ad && wall ? settingKey(ad.id, wall.id) : "";

  // Load the wall's color override into the editor when the pair (or its
  // saved colors) changes — reset during render, no effect needed.
  const draftSource = `${pairKey}|${setting?.text_color ?? ""}|${setting?.bg_color ?? ""}`;
  const [loadedSource, setLoadedSource] = useState<string | null>(null);
  if (loadedSource !== draftSource) {
    setLoadedSource(draftSource);
    setDraftText(setting?.text_color ?? "");
    setDraftBg(setting?.bg_color ?? "");
  }

  // Restart the rotation when what's being played changes.
  const playSource = `${wallId}|${adId}|${noSetting}`;
  const [loadedPlay, setLoadedPlay] = useState(playSource);
  if (loadedPlay !== playSource) {
    setLoadedPlay(playSource);
    setIndex(0);
  }

  const durationMs = ad?.duration_ms ?? DEFAULT_AD_DURATION_MS;

  // Auto-advance through the rotation like the live wall.
  useEffect(() => {
    if (!playing || playlist.length < 2) return;
    const timer = window.setTimeout(
      () => setIndex((i) => (i + 1) % playlist.length),
      durationMs,
    );
    return () => window.clearTimeout(timer);
  }, [playing, playlist.length, durationMs, safeIndex]);

  const colors = ad
    ? resolveColors(ad, { text_color: draftText, bg_color: draftBg })
    : null;
  const skip = ad && wall ? adSkipReason(ad, wall.language, setting, noSetting) : null;
  const checks = ad && colors ? previewChecks(ad, colors, skip) : [];

  const dirty =
    (setting?.text_color ?? "") !== draftText.trim() ||
    (setting?.bg_color ?? "") !== draftBg.trim();
  const draftInvalid =
    (draftText.trim() !== "" && !isValidCssColor(draftText)) ||
    (draftBg.trim() !== "" && !isValidCssColor(draftBg));

  const editColor = (setter: (v: string) => void) => (value: string) => {
    setPlaying(false);
    setter(value);
  };

  const progressKey = `${pairKey}:${safeIndex}:${playing}`;
  const banner = (variant: "mobile" | "desktop") =>
    ad && colors ? (
      <Banner
        ad={ad}
        colors={colors}
        variant={variant}
        progressKey={progressKey}
        durationMs={durationMs}
        playing={playing && playlist.length > 1}
      />
    ) : null;

  return (
    <Paper variant="outlined" sx={{ p: 2, mt: 3 }}>
      <Typography variant="h6">Live preview on a wall</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        See the campaign banner over the wall’s mobile and desktop backgrounds,
        then fine-tune its colors for that wall.
      </Typography>

      <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", mb: 2 }}>
        <TextField
          select
          size="small"
          label="Wall"
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          value={wallId}
          onChange={(e) => onWallId(e.target.value)}
          sx={{ minWidth: 260, flex: 1 }}
        >
          <MenuItem value="">Select a wall…</MenuItem>
          {walls.map((w) => (
            <MenuItem key={w.id} value={String(w.id)}>
              {w.label}
              {w.language ? ` · ${w.language.toUpperCase()}` : ""}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Show"
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          value={adId}
          onChange={(e) => onAdId(e.target.value)}
          sx={{ minWidth: 260, flex: 1 }}
        >
          <MenuItem value="">Rotation — every ad that runs on this wall</MenuItem>
          {ads.map((a) => (
            <MenuItem key={a.id} value={String(a.id)}>
              Only #{a.id} · {a.message.slice(0, 50)}
              {a.message.length > 50 ? "…" : ""}
            </MenuItem>
          ))}
        </TextField>
        <Tooltip title="How the site treats an ad on a wall that has no setting row. Pick the one that matches the site.">
          <TextField
            select
            size="small"
            label="Wall with no setting"
            value={noSetting}
            onChange={(e) => setNoSetting(e.target.value as NoSettingBehaviour)}
            sx={{ width: 200 }}
          >
            <MenuItem value="shown">Shows the ad</MenuItem>
            <MenuItem value="hidden">Hides the ad</MenuItem>
          </TextField>
        </Tooltip>
      </Box>

      {!wall ? (
        <Alert severity="info">Pick a wall to preview its campaign banner.</Alert>
      ) : (
        <>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              mb: 1.5,
              flexWrap: "wrap",
            }}
          >
            <IconButton
              size="small"
              onClick={() => setIndex((i) => (i - 1 + playlist.length) % Math.max(playlist.length, 1))}
              disabled={playlist.length < 2}
              aria-label="Previous ad"
            >
              <SkipPreviousRounded />
            </IconButton>
            <IconButton
              size="small"
              onClick={() => setPlaying((p) => !p)}
              disabled={playlist.length < 2}
              aria-label={playing ? "Pause" : "Play"}
            >
              {playing ? <PauseRounded /> : <PlayArrowRounded />}
            </IconButton>
            <IconButton
              size="small"
              onClick={() => setIndex((i) => (i + 1) % Math.max(playlist.length, 1))}
              disabled={playlist.length < 2}
              aria-label="Next ad"
            >
              <SkipNextRounded />
            </IconButton>
            <Typography variant="body2" color="text.secondary">
              {playlist.length === 0
                ? "No ad runs on this wall."
                : `Ad ${safeIndex + 1} of ${playlist.length} · #${ad!.id} · ${(durationMs / 1000).toFixed(1)} s${
                    ad!.duration_ms ? "" : " (default)"
                  }`}
            </Typography>
            {!pinned && rotation.length > 0 && (
              <Typography variant="caption" color="text.secondary">
                · full loop {(rotation.reduce((t, a) => t + (a.duration_ms ?? DEFAULT_AD_DURATION_MS), 0) / 1000).toFixed(1)} s
              </Typography>
            )}
          </Box>

          <Box
            sx={{
              display: "flex",
              gap: 3,
              flexWrap: "wrap",
              alignItems: "flex-start",
              justifyContent: "center",
              p: 2,
              borderRadius: 2,
              bgcolor: "action.hover",
            }}
          >
            <DeviceFrame
              variant="mobile"
              imageUrl={wall.mobileUrl}
              title=""
              fieldName={wall.mobileField}
              width={200}
            >
              {banner("mobile")}
            </DeviceFrame>
            <DeviceFrame
              variant="desktop"
              imageUrl={wall.desktopUrl}
              title=""
              fieldName={wall.desktopField}
              width={480}
            >
              {banner("desktop")}
            </DeviceFrame>
          </Box>

          {ad && colors && (
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
                gap: 2,
                mt: 2,
              }}
            >
              <Paper variant="outlined" sx={{ p: 2 }}>
                <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                  Colors of ad #{ad.id} on this wall
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1.5 }}>
                  Leave empty to inherit. Now: text from {SOURCE_LABEL[colors.textSource]},
                  background from {SOURCE_LABEL[colors.bgSource]}.
                </Typography>
                <Stack spacing={1}>
                  <ColorField
                    label="Text color"
                    value={draftText}
                    placeholder={ad.text_color || colors.text}
                    onChange={editColor(setDraftText)}
                  />
                  <ColorField
                    label="Background"
                    value={draftBg}
                    placeholder={ad.bg_color || colors.bg}
                    onChange={editColor(setDraftBg)}
                  />
                </Stack>
                <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
                  Presets
                </Typography>
                <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap", mt: 0.5 }}>
                  {BANNER_PRESETS.map((preset) => (
                    <Chip
                      key={preset.name}
                      size="small"
                      label={preset.name}
                      onClick={() => {
                        setPlaying(false);
                        setDraftText(preset.text);
                        setDraftBg(preset.bg);
                      }}
                      sx={{ color: preset.text, background: preset.bg, fontWeight: 600 }}
                    />
                  ))}
                </Box>
                <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mt: 1.5 }}>
                  <Button
                    size="small"
                    onClick={() => {
                      setPlaying(false);
                      setDraftText(bestTextOn(colors.bg));
                    }}
                  >
                    Auto text color
                  </Button>
                  <Button
                    size="small"
                    color="inherit"
                    onClick={() => {
                      setDraftText("");
                      setDraftBg("");
                    }}
                    disabled={!draftText && !draftBg}
                  >
                    Use ad colors
                  </Button>
                  <Box sx={{ flex: 1 }} />
                  <Button
                    size="small"
                    variant="contained"
                    color="success"
                    disabled={busy || !dirty || draftInvalid}
                    onClick={() =>
                      onSaveColors(
                        { campaignId: ad.id, wallId: wall.id },
                        draftText.trim() || null,
                        draftBg.trim() || null,
                      )
                    }
                  >
                    {setting ? "Save for this wall" : "Enable & save for this wall"}
                  </Button>
                </Box>
              </Paper>

              <Paper variant="outlined" sx={{ p: 2 }}>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>
                  Checks
                </Typography>
                <Stack spacing={0.75}>
                  {checks.map((check) => (
                    <Alert key={check.text} severity={check.tone} sx={{ py: 0 }}>
                      {check.text}
                    </Alert>
                  ))}
                </Stack>
                {ad.icon_key && !ICON_GUESS[ad.icon_key.trim().toLowerCase()] && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
                    Icon “{ad.icon_key}” is shown as • here; the site draws the real icon.
                  </Typography>
                )}
              </Paper>
            </Box>
          )}
        </>
      )}
    </Paper>
  );
}
