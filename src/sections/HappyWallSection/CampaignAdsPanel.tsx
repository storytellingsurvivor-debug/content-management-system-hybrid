"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import AddRounded from "@mui/icons-material/AddRounded";
import ArrowDownwardRounded from "@mui/icons-material/ArrowDownwardRounded";
import ArrowUpwardRounded from "@mui/icons-material/ArrowUpwardRounded";
import ContentCopyRounded from "@mui/icons-material/ContentCopyRounded";
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded";
import EditRounded from "@mui/icons-material/EditRounded";
import RefreshRounded from "@mui/icons-material/RefreshRounded";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EnvironmentLabel } from "@/types/connection";
import {
  CAMPAIGN_AD_LOCALES,
  CAMPAIGN_AD_REL_POLICIES,
  campaignAdTablesFor,
  draftToPayload,
  emptyDraft,
  rowToDraft,
  type CampaignAdDraft,
  type CampaignAdRow,
  type CampaignAdSettingRow,
  type CampaignAdWallState,
} from "@/lib/campaignAdSchema";
import {
  CampaignAdSettingsPanel,
  type SettingPair,
  type SettingsMode,
  type WallOption,
} from "./CampaignAdSettingsPanel";
import { CampaignWallPreview } from "./CampaignWallPreview";
import {
  detectBackgroundFields,
  detectLanguageField,
  inferWallColumns,
} from "@/lib/happyWallSchema";
import type { BlogRow } from "@/types/blog";

interface CampaignAdsPanelProps {
  isConnected: boolean;
  client: SupabaseClient | null;
  environment: EnvironmentLabel;
  onFeedback: (message: string | null) => void;
  // Wall table of this DB ("happy_wall" or "hope_wall"): picks the default ads table.
  wallTable: string;
}

type LocaleFilter = "all" | "none" | (typeof CAMPAIGN_AD_LOCALES)[number];

const RLS_HINT = (action: string, table: string) =>
  `${action} affected 0 rows. The anon key probably can't ${action.toUpperCase()} ${table} (missing RLS ${action.toUpperCase()} policy for the anon role in this environment).`;

function readableError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

type RawSettingRow = Record<string, unknown> & {
  id: number;
  campaign_id: number;
  is_enabled: boolean;
};

const COLOR_CHECK_HINT = (table: string) =>
  `The database refused the colors: ${table} only allows empty text_color / bg_color. Run docs/sql/campaign-ads-settings-colors.sql in Supabase (STAGING, then PROD) to allow per-wall colors.`;

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

// Wall row -> option with what the preview needs (backgrounds + language).
function toWallOptions(rows: BlogRow[]): WallOption[] {
  const columns = inferWallColumns(rows[0] ?? null);
  const bg = detectBackgroundFields(columns);
  const mobileField = bg.mobile ?? bg.generic;
  const desktopField = bg.desktop ?? bg.generic;
  const languageField = detectLanguageField(columns);
  return rows.map((row) => {
    const title = str(row.title_or_description);
    const slug = str(row.slug);
    const id = Number(row.id);
    return {
      id,
      label: `${title || slug || "Untitled wall"} (#${id})`,
      language: languageField ? str(row[languageField]) || null : null,
      mobileUrl: mobileField ? str(row[mobileField]) : "",
      desktopUrl: desktopField ? str(row[desktopField]) : "",
      mobileField,
      desktopField,
    };
  });
}

// Small pill showing the ad with its own colors.
function AdPreview({
  message,
  textColor,
  bgColor,
  iconKey,
}: {
  message: string;
  textColor: string | null;
  bgColor: string | null;
  iconKey: string | null;
}) {
  return (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.75,
        px: 1.5,
        py: 0.75,
        borderRadius: 999,
        maxWidth: "100%",
        color: textColor || "common.white",
        bgcolor: bgColor || "primary.main",
        fontSize: 14,
        fontWeight: 600,
        border: 1,
        borderColor: "divider",
      }}
    >
      {iconKey && (
        <Box component="span" sx={{ opacity: 0.8, fontSize: 12 }}>
          [{iconKey}]
        </Box>
      )}
      <Box
        component="span"
        sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
      >
        {message || "Your message…"}
      </Box>
    </Box>
  );
}

export function CampaignAdsPanel({
  isConnected,
  client,
  environment,
  onFeedback,
  wallTable,
}: CampaignAdsPanelProps) {
  const tables = useMemo(() => campaignAdTablesFor(wallTable), [wallTable]);
  const adsTable = tables.ads;
  const [rows, setRows] = useState<CampaignAdRow[]>([]);
  const [settings, setSettings] = useState<CampaignAdSettingRow[]>([]);
  const [settingsUnavailable, setSettingsUnavailable] = useState<string | null>(null);
  const [walls, setWalls] = useState<WallOption[]>([]);
  const [settingsMode, setSettingsMode] = useState<SettingsMode>("byAd");
  const [settingsAdId, setSettingsAdId] = useState("");
  const [previewWallId, setPreviewWallId] = useState("");
  const [previewAdId, setPreviewAdId] = useState("");
  const [loading, setLoading] = useState(false);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localeFilter, setLocaleFilter] = useState<LocaleFilter>("all");
  const [activeOnly, setActiveOnly] = useState(false);

  // Dialog state: editingId null + open = create.
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState<CampaignAdDraft>(emptyDraft());
  const [formErrors, setFormErrors] = useState<string[]>([]);

  const load = useCallback(async () => {
    if (!client) return;
    setLoading(true);
    setUnavailable(null);
    setSettingsUnavailable(null);
    const [adsResult, settingsResult, wallsResult] = await Promise.all([
      client
        .from(tables.ads)
        .select("*")
        .order("position", { ascending: true })
        .order("id", { ascending: true }),
      client
        .from(tables.settings)
        .select(`id, campaign_id, ${tables.wallColumn}, is_enabled, text_color, bg_color`)
        .limit(10000),
      client
        .from(wallTable)
        .select("*")
        .order("id", { ascending: false })
        .limit(2000),
    ]);
    setLoading(false);

    if (adsResult.error) {
      setUnavailable(readableError(adsResult.error, `Failed to load ${tables.ads}.`));
      setRows([]);
    } else {
      setRows((adsResult.data ?? []) as CampaignAdRow[]);
    }

    if (settingsResult.error) {
      setSettingsUnavailable(
        readableError(settingsResult.error, `Failed to load ${tables.settings}.`),
      );
      setSettings([]);
    } else {
      setSettings(
        ((settingsResult.data ?? []) as unknown as RawSettingRow[]).map((r) => ({
          id: r.id,
          campaign_id: Number(r.campaign_id),
          wall_id: Number(r[tables.wallColumn]),
          is_enabled: r.is_enabled,
          text_color: typeof r.text_color === "string" ? r.text_color : null,
          bg_color: typeof r.bg_color === "string" ? r.bg_color : null,
        })),
      );
    }

    if (wallsResult.error) {
      setSettingsUnavailable(
        readableError(wallsResult.error, `Failed to load ${wallTable}.`),
      );
      setWalls([]);
    } else {
      setWalls(toWallOptions((wallsResult.data ?? []) as BlogRow[]));
    }
  }, [client, tables, wallTable]);

  useEffect(() => {
    if (!isConnected || !client) return;
    void load();
  }, [isConnected, client, load]);

  const visibleRows = useMemo(
    () =>
      rows.filter((row) => {
        if (activeOnly && !row.is_active) return false;
        if (localeFilter === "all") return true;
        if (localeFilter === "none") return row.locale === null;
        return row.locale === localeFilter;
      }),
    [rows, localeFilter, activeOnly],
  );

  const activeCount = rows.filter((row) => row.is_active).length;

  // Per (ad, wall) counts for the "Walls" column.
  const settingCounts = useMemo(() => {
    const map = new Map<number, { on: number; off: number }>();
    for (const s of settings) {
      const c = map.get(s.campaign_id) ?? { on: 0, off: 0 };
      if (s.is_enabled) c.on += 1;
      else c.off += 1;
      map.set(s.campaign_id, c);
    }
    return map;
  }, [settings]);

  const confirmProd = (action: string, table = adsTable): boolean => {
    if (environment !== "PROD") return true;
    const answer = window.prompt(
      `PROD action: type PROD to confirm ${action} on ${table}.`,
    );
    return answer === "PROD";
  };

  // Runs a write with shared busy/error/feedback handling.
  const run = async (
    action: string,
    work: () => Promise<void>,
    successMessage: string,
    table = adsTable,
  ): Promise<boolean> => {
    if (!client) return false;
    setError(null);
    onFeedback(null);
    if (!confirmProd(action, table)) {
      onFeedback("Action cancelled: PROD confirmation not accepted.");
      return false;
    }
    setBusy(true);
    try {
      await work();
      onFeedback(successMessage);
      await load();
      return true;
    } catch (writeError) {
      setError(readableError(writeError, `Failed to ${action.toLowerCase()}.`));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const nextPosition = () =>
    rows.reduce((max, row) => Math.max(max, row.position ?? 0), -1) + 1;

  const openCreate = () => {
    setEditingId(null);
    setDraft(emptyDraft(nextPosition()));
    setFormErrors([]);
    setDialogOpen(true);
  };

  const openEdit = (row: CampaignAdRow) => {
    setEditingId(row.id);
    setDraft(rowToDraft(row));
    setFormErrors([]);
    setDialogOpen(true);
  };

  const openDuplicate = (row: CampaignAdRow) => {
    setEditingId(null);
    setDraft({ ...rowToDraft(row), position: String(nextPosition()) });
    setFormErrors([]);
    setDialogOpen(true);
  };

  const saveDraft = async () => {
    if (!client) return;
    const result = draftToPayload(draft);
    if (!result.payload) {
      setFormErrors(result.errors);
      return;
    }
    const payload = result.payload;
    setFormErrors([]);
    const isEdit = editingId !== null;
    const ok = await run(
      isEdit ? "UPDATE" : "INSERT",
      async () => {
        if (isEdit) {
          const { data, error: updateError } = await client
            .from(adsTable)
            .update(payload)
            .eq("id", editingId)
            .select("id");
          if (updateError) throw updateError;
          if (!data || data.length === 0) throw new Error(RLS_HINT("Update", adsTable));
        } else {
          const { data, error: insertError } = await client
            .from(adsTable)
            .insert(payload)
            .select("id");
          if (insertError) throw insertError;
          if (!data || data.length === 0) throw new Error(RLS_HINT("Insert", adsTable));
        }
      },
      isEdit ? `Campaign ad #${editingId} updated.` : "Campaign ad created.",
    );
    if (ok) setDialogOpen(false);
  };

  const toggleActive = (row: CampaignAdRow) =>
    run(
      "UPDATE",
      async () => {
        const { data, error: updateError } = await client!
          .from(adsTable)
          .update({ is_active: !row.is_active })
          .eq("id", row.id)
          .select("id");
        if (updateError) throw updateError;
        if (!data || data.length === 0) throw new Error(RLS_HINT("Update", adsTable));
      },
      `Campaign ad #${row.id} ${row.is_active ? "deactivated" : "activated"}.`,
    );

  const remove = (row: CampaignAdRow) => {
    const linked = settingCounts.get(row.id);
    const linkedCount = linked ? linked.on + linked.off : 0;
    const cascadeNote =
      linkedCount > 0 ? `\n\nIts ${linkedCount} per-wall setting(s) will be deleted too.` : "";
    if (!window.confirm(`Delete campaign ad #${row.id}? "${row.message}"${cascadeNote}`)) return;
    void run(
      "DELETE",
      async () => {
        const { data, error: deleteError } = await client!
          .from(adsTable)
          .delete()
          .eq("id", row.id)
          .select("id");
        if (deleteError) throw deleteError;
        if (!data || data.length === 0) throw new Error(RLS_HINT("Delete", adsTable));
      },
      `Campaign ad #${row.id} deleted.`,
    );
  };

  // Moves a row up/down in the full ordered list and renumbers positions 0..n.
  const move = (row: CampaignAdRow, direction: -1 | 1) => {
    const index = rows.findIndex((r) => r.id === row.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= rows.length) return;
    const ordered = [...rows];
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    const changes = ordered
      .map((r, i) => ({ id: r.id, position: i, before: r.position }))
      .filter((c) => c.position !== c.before);
    void run(
      "UPDATE",
      async () => {
        for (const change of changes) {
          const { data, error: updateError } = await client!
            .from(adsTable)
            .update({ position: change.position })
            .eq("id", change.id)
            .select("id");
          if (updateError) throw updateError;
          if (!data || data.length === 0) throw new Error(RLS_HINT("Update", adsTable));
        }
      },
      "Order saved.",
    );
  };

  // Insert/update/delete settings rows so each pair ends up in `state`.
  const writeSettings = (pairs: SettingPair[], state: CampaignAdWallState) => {
    if (pairs.length === 0) return;
    const existing = new Map(
      settings.map((s) => [`${s.campaign_id}:${s.wall_id}`, s] as const),
    );
    const label =
      pairs.length === 1 ? "1 per-wall setting" : `${pairs.length} per-wall settings`;
    void run(
      state === "none" ? "DELETE" : "UPSERT",
      async () => {
        if (state === "none") {
          const ids = pairs
            .map((p) => existing.get(`${p.campaignId}:${p.wallId}`)?.id)
            .filter((id): id is number => typeof id === "number");
          if (ids.length === 0) return;
          const { data, error: deleteError } = await client!
            .from(tables.settings)
            .delete()
            .in("id", ids)
            .select("id");
          if (deleteError) throw deleteError;
          if (!data || data.length === 0) throw new Error(RLS_HINT("Delete", tables.settings));
          return;
        }
        // text_color / bg_color are left out: a CHECK forces them to NULL.
        const payload = pairs.map((p) => ({
          campaign_id: p.campaignId,
          [tables.wallColumn]: p.wallId,
          is_enabled: state === "enabled",
        }));
        const { data, error: upsertError } = await client!
          .from(tables.settings)
          .upsert(payload, { onConflict: `campaign_id,${tables.wallColumn}` })
          .select("id");
        if (upsertError) throw upsertError;
        if (!data || data.length === 0) throw new Error(RLS_HINT("Insert/update", tables.settings));
      },
      `${label} ${state === "none" ? "cleared" : `set to ${state}`}.`,
      tables.settings,
    );
  };

  // Per-wall color override; creates the (enabled) row when missing.
  const saveColors = (pair: SettingPair, text: string | null, bg: string | null) => {
    const existing = settings.find(
      (s) => s.campaign_id === pair.campaignId && s.wall_id === pair.wallId,
    );
    void run(
      existing ? "UPDATE" : "INSERT",
      async () => {
        const query = existing
          ? client!
              .from(tables.settings)
              .update({ text_color: text, bg_color: bg })
              .eq("id", existing.id)
          : client!.from(tables.settings).insert({
              campaign_id: pair.campaignId,
              [tables.wallColumn]: pair.wallId,
              is_enabled: true,
              text_color: text,
              bg_color: bg,
            });
        const { data, error: writeError } = await query.select("id");
        if (writeError) {
          if ((writeError as { code?: string }).code === "23514") {
            throw new Error(COLOR_CHECK_HINT(tables.settings));
          }
          throw writeError;
        }
        if (!data || data.length === 0) {
          throw new Error(RLS_HINT(existing ? "Update" : "Insert", tables.settings));
        }
      },
      `Colors saved for ad #${pair.campaignId} on wall #${pair.wallId}.`,
      tables.settings,
    );
  };

  const openPreview = (pair: SettingPair) => {
    setPreviewWallId(String(pair.wallId));
    setPreviewAdId(String(pair.campaignId));
    document
      .getElementById("campaign-ad-preview")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const openWallSettings = (row: CampaignAdRow) => {
    setSettingsMode("byAd");
    setSettingsAdId(String(row.id));
    document
      .getElementById("campaign-ad-settings")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const setField = <K extends keyof CampaignAdDraft>(
    key: K,
    value: CampaignAdDraft[K],
  ) => setDraft((prev) => ({ ...prev, [key]: value }));

  const durationSeconds = Number(draft.duration_ms) / 1000;

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Box
        sx={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 2,
          mb: 2,
          flexWrap: "wrap",
        }}
      >
        <Box>
          <Typography variant="h6">Happy Wall — Campaign ads</Typography>
          <Typography variant="body2" color="text.secondary">
            The rotating promo messages shown on the walls (<code>{adsTable}</code>).
            Create, edit, reorder, switch on/off or delete them, then choose
            which walls show them below.
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
          <IconButton onClick={load} disabled={!isConnected || loading} aria-label="Refresh">
            <RefreshRounded />
          </IconButton>
          <Button
            variant="contained"
            startIcon={<AddRounded />}
            onClick={openCreate}
            disabled={!isConnected || busy || !!unavailable}
          >
            New ad
          </Button>
        </Box>
      </Box>

      {!isConnected && (
        <Alert severity="info">Connect to manage campaign ads.</Alert>
      )}
      {isConnected && unavailable && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Could not load <code>{adsTable}</code>: {unavailable}
        </Alert>
      )}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {isConnected && !unavailable && (
        <>
          <Box sx={{ display: "flex", gap: 2, alignItems: "center", mb: 1.5, flexWrap: "wrap" }}>
            <TextField
              select
              size="small"
              label="Locale"
              value={localeFilter}
              onChange={(e) => setLocaleFilter(e.target.value as LocaleFilter)}
              sx={{ width: 160 }}
            >
              <MenuItem value="all">All locales</MenuItem>
              {CAMPAIGN_AD_LOCALES.map((locale) => (
                <MenuItem key={locale} value={locale}>
                  {locale.toUpperCase()}
                </MenuItem>
              ))}
              <MenuItem value="none">No locale (all)</MenuItem>
            </TextField>
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={activeOnly}
                  onChange={(e) => setActiveOnly(e.target.checked)}
                />
              }
              label="Active only"
            />
            <Typography variant="body2" color="text.secondary">
              {rows.length} ads · {activeCount} active
            </Typography>
          </Box>

          <TableContainer component={Paper} variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Order</TableCell>
                  <TableCell>Active</TableCell>
                  <TableCell>Message</TableCell>
                  <TableCell>Locale</TableCell>
                  <TableCell>Duration</TableCell>
                  <TableCell>Link</TableCell>
                  <TableCell>Walls</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {visibleRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8}>
                      <Typography variant="body2" color="text.secondary">
                        {loading ? "Loading…" : "No campaign ads yet — click “New ad”."}
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  visibleRows.map((row) => {
                    const index = rows.findIndex((r) => r.id === row.id);
                    return (
                      <TableRow key={row.id} hover sx={{ opacity: row.is_active ? 1 : 0.55 }}>
                        <TableCell sx={{ whiteSpace: "nowrap" }}>
                          <Typography component="span" variant="body2" sx={{ mr: 0.5 }}>
                            {row.position}
                          </Typography>
                          <IconButton
                            size="small"
                            onClick={() => move(row, -1)}
                            disabled={busy || index <= 0}
                            aria-label="Move up"
                          >
                            <ArrowUpwardRounded fontSize="small" />
                          </IconButton>
                          <IconButton
                            size="small"
                            onClick={() => move(row, 1)}
                            disabled={busy || index >= rows.length - 1}
                            aria-label="Move down"
                          >
                            <ArrowDownwardRounded fontSize="small" />
                          </IconButton>
                        </TableCell>
                        <TableCell>
                          <Switch
                            size="small"
                            checked={row.is_active}
                            onChange={() => void toggleActive(row)}
                            disabled={busy}
                          />
                        </TableCell>
                        <TableCell sx={{ maxWidth: 360 }}>
                          <AdPreview
                            message={row.message}
                            textColor={row.text_color}
                            bgColor={row.bg_color}
                            iconKey={row.icon_key}
                          />
                        </TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={row.locale ? row.locale.toUpperCase() : "All"}
                          />
                        </TableCell>
                        <TableCell sx={{ whiteSpace: "nowrap" }}>
                          {row.duration_ms ? `${(row.duration_ms / 1000).toFixed(1)}s` : "Default"}
                        </TableCell>
                        <TableCell sx={{ maxWidth: 220 }}>
                          {row.href ? (
                            <Tooltip
                              title={`${row.open_in_new_tab ? "New tab" : "Same tab"} · rel: ${row.rel_policy}`}
                            >
                              <Typography
                                variant="body2"
                                component="a"
                                href={row.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                sx={{
                                  display: "block",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {row.href}
                              </Typography>
                            </Tooltip>
                          ) : (
                            <Typography variant="body2" color="text.secondary">
                              —
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell sx={{ whiteSpace: "nowrap" }}>
                          <Tooltip title="Per-wall settings">
                            <Chip
                              size="small"
                              variant="outlined"
                              clickable
                              onClick={() => openWallSettings(row)}
                              label={(() => {
                                const c = settingCounts.get(row.id);
                                return c ? `${c.on} on · ${c.off} off` : "None";
                              })()}
                            />
                          </Tooltip>
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                          <IconButton size="small" onClick={() => openEdit(row)} disabled={busy} aria-label="Edit">
                            <EditRounded fontSize="small" />
                          </IconButton>
                          <IconButton size="small" onClick={() => openDuplicate(row)} disabled={busy} aria-label="Duplicate">
                            <ContentCopyRounded fontSize="small" />
                          </IconButton>
                          <IconButton size="small" onClick={() => remove(row)} disabled={busy} aria-label="Delete">
                            <DeleteOutlineRounded fontSize="small" />
                          </IconButton>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </TableContainer>

          <Box id="campaign-ad-settings">
            <CampaignAdSettingsPanel
              settingsTable={tables.settings}
              ads={rows}
              walls={walls}
              settings={settings}
              unavailable={settingsUnavailable}
              busy={busy}
              mode={settingsMode}
              onModeChange={setSettingsMode}
              selectedAdId={settingsAdId}
              onSelectAd={setSettingsAdId}
              onWrite={writeSettings}
              onPreview={openPreview}
            />
          </Box>

          <Box id="campaign-ad-preview">
            <CampaignWallPreview
              walls={walls}
              ads={rows}
              settings={settings}
              wallId={previewWallId}
              onWallId={setPreviewWallId}
              adId={previewAdId}
              onAdId={setPreviewAdId}
              busy={busy}
              onSaveColors={saveColors}
            />
          </Box>
        </>
      )}

      <Dialog open={dialogOpen} onClose={() => !busy && setDialogOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>
          {editingId !== null ? `Edit campaign ad #${editingId}` : "New campaign ad"}
          <Typography variant="body2" color="text.secondary">
            {adsTable} · {environment}
          </Typography>
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {formErrors.length > 0 && (
              <Alert severity="error">
                <Stack spacing={0.25}>
                  {formErrors.map((message) => (
                    <span key={message}>{message}</span>
                  ))}
                </Stack>
              </Alert>
            )}

            <TextField
              label="Message"
              required
              multiline
              minRows={2}
              value={draft.message}
              onChange={(e) => setField("message", e.target.value)}
            />

            <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap" }}>
              <TextField
                select
                label="Locale"
                value={draft.locale}
                onChange={(e) => setField("locale", e.target.value as CampaignAdDraft["locale"])}
                sx={{ width: 160 }}
                helperText="Empty = every locale"
              >
                <MenuItem value="">All locales</MenuItem>
                {CAMPAIGN_AD_LOCALES.map((locale) => (
                  <MenuItem key={locale} value={locale}>
                    {locale.toUpperCase()}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Position"
                type="number"
                value={draft.position}
                onChange={(e) => setField("position", e.target.value)}
                sx={{ width: 120 }}
                helperText="Lower shows first"
              />
              <TextField
                label="Duration (ms)"
                type="number"
                value={draft.duration_ms}
                onChange={(e) => setField("duration_ms", e.target.value)}
                sx={{ width: 160 }}
                helperText={
                  draft.duration_ms && Number.isFinite(durationSeconds)
                    ? `= ${durationSeconds.toFixed(1)} s`
                    : "Empty = site default"
                }
                slotProps={{ htmlInput: { min: 1, step: 500 } }}
              />
            </Box>

            <FormControlLabel
              control={
                <Switch
                  checked={draft.is_active}
                  onChange={(e) => setField("is_active", e.target.checked)}
                />
              }
              label="Active"
            />

            <TextField
              label="Link (href)"
              placeholder="https://…"
              value={draft.href}
              onChange={(e) => setField("href", e.target.value)}
              helperText="Optional. Leave empty for a plain message."
            />
            <Box sx={{ display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap" }}>
              <TextField
                select
                label="Rel policy"
                value={draft.rel_policy}
                onChange={(e) =>
                  setField("rel_policy", e.target.value as CampaignAdDraft["rel_policy"])
                }
                sx={{ minWidth: 260 }}
              >
                {CAMPAIGN_AD_REL_POLICIES.map((policy) => (
                  <MenuItem key={policy} value={policy}>
                    {policy}
                  </MenuItem>
                ))}
              </TextField>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={draft.open_in_new_tab}
                    onChange={(e) => setField("open_in_new_tab", e.target.checked)}
                  />
                }
                label="Open in new tab"
              />
            </Box>

            <TextField
              label="Icon key"
              value={draft.icon_key}
              onChange={(e) => setField("icon_key", e.target.value)}
              helperText="Optional icon name the site understands (e.g. heart, gift)."
            />

            <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap" }}>
              {(["text_color", "bg_color"] as const).map((key) => (
                <Box key={key} sx={{ display: "flex", gap: 1, alignItems: "center" }}>
                  <input
                    type="color"
                    aria-label={key === "text_color" ? "Pick text color" : "Pick background color"}
                    value={/^#[0-9a-f]{6}$/i.test(draft[key]) ? draft[key] : "#ffffff"}
                    onChange={(e) => setField(key, e.target.value)}
                    style={{ width: 40, height: 40, border: "none", background: "none", padding: 0 }}
                  />
                  <TextField
                    size="small"
                    label={key === "text_color" ? "Text color" : "Background color"}
                    placeholder="#RRGGBB"
                    value={draft[key]}
                    onChange={(e) => setField(key, e.target.value)}
                    sx={{ width: 170 }}
                  />
                  {draft[key] && (
                    <Button size="small" onClick={() => setField(key, "")}>
                      Clear
                    </Button>
                  )}
                </Box>
              ))}
            </Box>

            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 0.5 }}>
                Preview
              </Typography>
              <AdPreview
                message={draft.message}
                textColor={draft.text_color.trim() || null}
                bgColor={draft.bg_color.trim() || null}
                iconKey={draft.icon_key.trim() || null}
              />
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogOpen(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="contained" color="success" onClick={saveDraft} disabled={busy}>
            {busy ? "Saving…" : editingId !== null ? "Save changes" : "Create ad"}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
