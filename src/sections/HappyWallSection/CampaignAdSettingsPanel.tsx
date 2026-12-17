"use client";

import { useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  IconButton,
  Tooltip,
  MenuItem,
  Paper,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import VisibilityRounded from "@mui/icons-material/VisibilityRounded";
import PaletteRounded from "@mui/icons-material/PaletteRounded";
import {
  settingKey,
  settingState,
  WALL_STATE_LABELS,
  type CampaignAdRow,
  type CampaignAdSettingRow,
  type CampaignAdWallState,
} from "@/lib/campaignAdSchema";

export interface WallOption {
  id: number;
  label: string;
  language: string | null;
  mobileUrl: string;
  desktopUrl: string;
  mobileField: string | null;
  desktopField: string | null;
}

export interface SettingPair {
  campaignId: number;
  wallId: number;
}

export type SettingsMode = "byAd" | "byWall";

interface CampaignAdSettingsPanelProps {
  settingsTable: string;
  ads: CampaignAdRow[];
  walls: WallOption[];
  settings: CampaignAdSettingRow[];
  unavailable: string | null;
  busy: boolean;
  mode: SettingsMode;
  onModeChange: (mode: SettingsMode) => void;
  selectedAdId: string;
  onSelectAd: (id: string) => void;
  onWrite: (pairs: SettingPair[], state: CampaignAdWallState) => void;
  onPreview: (pair: SettingPair) => void;
}

const STATE_COLORS: Record<CampaignAdWallState, "default" | "success" | "error"> = {
  none: "default",
  enabled: "success",
  disabled: "error",
};

function adLabel(ad: CampaignAdRow): string {
  const message = ad.message.length > 60 ? `${ad.message.slice(0, 60)}…` : ad.message;
  return `#${ad.id} · ${ad.locale ? ad.locale.toUpperCase() : "All"} · ${message}`;
}

export function CampaignAdSettingsPanel({
  settingsTable,
  ads,
  walls,
  settings,
  unavailable,
  busy,
  mode,
  onModeChange,
  selectedAdId,
  onSelectAd,
  onWrite,
  onPreview,
}: CampaignAdSettingsPanelProps) {
  const [selectedWallId, setSelectedWallId] = useState("");
  const [search, setSearch] = useState("");

  const byPair = useMemo(() => {
    const map = new Map<string, CampaignAdSettingRow>();
    for (const row of settings) map.set(settingKey(row.campaign_id, row.wall_id), row);
    return map;
  }, [settings]);

  // The list being edited: walls of one ad, or ads of one wall.
  const items = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (mode === "byAd") {
      if (!selectedAdId) return [];
      const campaignId = Number(selectedAdId);
      return walls
        .filter((w) => !needle || w.label.toLowerCase().includes(needle))
        .map((w) => ({
          key: w.id,
          label: w.label,
          pair: { campaignId, wallId: w.id },
        }));
    }
    if (!selectedWallId) return [];
    const wallId = Number(selectedWallId);
    return ads
      .filter((a) => !needle || adLabel(a).toLowerCase().includes(needle))
      .map((a) => ({
        key: a.id,
        label: adLabel(a),
        pair: { campaignId: a.id, wallId },
      }));
  }, [mode, selectedAdId, selectedWallId, walls, ads, search]);

  const stateOf = (pair: SettingPair) =>
    settingState(byPair.get(settingKey(pair.campaignId, pair.wallId)));

  const counts = items.reduce(
    (acc, item) => {
      acc[stateOf(item.pair)] += 1;
      return acc;
    },
    { none: 0, enabled: 0, disabled: 0 } as Record<CampaignAdWallState, number>,
  );

  const bulk = (state: CampaignAdWallState) => {
    const pairs = items.map((i) => i.pair).filter((p) => stateOf(p) !== state);
    if (pairs.length === 0) return;
    const target = WALL_STATE_LABELS[state].toLowerCase();
    if (!window.confirm(`Set ${pairs.length} item(s) to “${target}”?`)) return;
    onWrite(pairs, state);
  };

  const hasSelection = mode === "byAd" ? !!selectedAdId : !!selectedWallId;

  return (
    <Paper variant="outlined" sx={{ p: 2, mt: 3 }}>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 2,
          flexWrap: "wrap",
          mb: 2,
        }}
      >
        <Box>
          <Typography variant="h6">Per-wall settings</Typography>
          <Typography variant="body2" color="text.secondary">
            Turn each ad on or off for specific walls (<code>{settingsTable}</code>).
            “No setting” removes the row for that pair.
          </Typography>
        </Box>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={mode}
          onChange={(_e, value: SettingsMode | null) => value && onModeChange(value)}
        >
          <ToggleButton value="byAd">By ad</ToggleButton>
          <ToggleButton value="byWall">By wall</ToggleButton>
        </ToggleButtonGroup>
      </Box>

      {unavailable ? (
        <Alert severity="warning">
          Could not load <code>{settingsTable}</code>: {unavailable}
        </Alert>
      ) : (
        <Stack spacing={2}>
          <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap" }}>
            {mode === "byAd" ? (
              <TextField
                select
                size="small"
                label="Ad"
                value={selectedAdId}
                onChange={(e) => onSelectAd(e.target.value)}
                sx={{ minWidth: 320, flex: 1 }}
              >
                <MenuItem value="">Select an ad…</MenuItem>
                {ads.map((ad) => (
                  <MenuItem key={ad.id} value={String(ad.id)}>
                    {adLabel(ad)}
                  </MenuItem>
                ))}
              </TextField>
            ) : (
              <TextField
                select
                size="small"
                label="Wall"
                value={selectedWallId}
                onChange={(e) => setSelectedWallId(e.target.value)}
                sx={{ minWidth: 320, flex: 1 }}
              >
                <MenuItem value="">Select a wall…</MenuItem>
                {walls.map((wall) => (
                  <MenuItem key={wall.id} value={String(wall.id)}>
                    {wall.label}
                  </MenuItem>
                ))}
              </TextField>
            )}
            <TextField
              size="small"
              label={mode === "byAd" ? "Search walls" : "Search ads"}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              sx={{ width: 220 }}
            />
          </Box>

          {hasSelection && (
            <>
              <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
                <Typography variant="body2" color="text.secondary" sx={{ mr: 1 }}>
                  {counts.enabled} enabled · {counts.disabled} disabled ·{" "}
                  {counts.none} no setting
                </Typography>
                <Button size="small" color="success" disabled={busy} onClick={() => bulk("enabled")}>
                  Enable all listed
                </Button>
                <Button size="small" color="error" disabled={busy} onClick={() => bulk("disabled")}>
                  Disable all listed
                </Button>
                <Button size="small" color="inherit" disabled={busy} onClick={() => bulk("none")}>
                  Clear all listed
                </Button>
              </Box>

              {items.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  Nothing to show.
                </Typography>
              ) : (
                <Stack spacing={0.5} sx={{ maxHeight: 420, overflowY: "auto", pr: 1 }}>
                  {items.map((item) => {
                    const state = stateOf(item.pair);
                    const row = byPair.get(settingKey(item.pair.campaignId, item.pair.wallId));
                    const hasColors = !!(row?.text_color || row?.bg_color);
                    return (
                      <Box
                        key={item.key}
                        sx={{
                          display: "flex",
                          alignItems: "center",
                          gap: 1,
                          py: 0.5,
                          borderBottom: 1,
                          borderColor: "divider",
                        }}
                      >
                        <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap>
                          {item.label}
                        </Typography>
                        {hasColors && (
                          <Tooltip title={`Custom colors on this wall: ${row?.text_color ?? "inherit"} on ${row?.bg_color ?? "inherit"}`}>
                            <PaletteRounded fontSize="small" color="action" />
                          </Tooltip>
                        )}
                        <Chip size="small" color={STATE_COLORS[state]} label={WALL_STATE_LABELS[state]} />
                        <Tooltip title="Preview on this wall">
                          <IconButton size="small" onClick={() => onPreview(item.pair)} aria-label="Preview">
                            <VisibilityRounded fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <ToggleButtonGroup
                          size="small"
                          exclusive
                          value={state}
                          disabled={busy}
                          onChange={(_e, value: CampaignAdWallState | null) => {
                            if (value && value !== state) onWrite([item.pair], value);
                          }}
                        >
                          <ToggleButton value="enabled">On</ToggleButton>
                          <ToggleButton value="disabled">Off</ToggleButton>
                          <ToggleButton value="none">—</ToggleButton>
                        </ToggleButtonGroup>
                      </Box>
                    );
                  })}
                </Stack>
              )}
            </>
          )}
        </Stack>
      )}
    </Paper>
  );
}
