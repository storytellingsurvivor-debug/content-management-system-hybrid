"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Divider,
  MenuItem,
  Pagination,
  Paper,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BlogColumnDefinition } from "@/types/blog";
import type { EnvironmentLabel } from "@/types/connection";
import {
  detectBackgroundFields,
  detectImageFields,
  detectLanguageField,
  detectPublicField,
  inferWallColumns,
} from "@/lib/happyWallSchema";
import {
  actionRowSx,
  contentGridSx,
  editorColumnSx,
  groupHeaderSx,
  groupSx,
  sectionPaperSx,
} from "@/sections/TemplateEditorSection/styles";
import { AdaptiveField } from "./AdaptiveField";
import { BackgroundPreview } from "./BackgroundPreview";
import { useAdaptiveTable } from "./useAdaptiveTable";
import { useWallMessageCounts } from "./useWallMessageCounts";
import { WallCard, type WallCardData } from "./WallCard";

const WALLS_PER_PAGE = 12;
const EVENT_DAY_FIELDS = ["event_day", "event_date", "date"];

// Usable as an <img src>: http(s) URL or an inline data:image.
function imageSrc(value: unknown): string {
  const v = str(value);
  return /^(https?:\/\/|data:image\/)/i.test(v) ? v : "";
}

export interface SelectedWall {
  id: string;
  slug: string;
  title: string;
}

interface WallManagerPanelProps {
  isConnected: boolean;
  client: SupabaseClient | null;
  environment: EnvironmentLabel;
  table: string;
  // Audience-message table (detected by the parent), used for message counts.
  messageTable: string | null;
  onSelectWall: (wall: SelectedWall | null) => void;
  onFeedback: (message: string | null) => void;
}

function str(value: unknown): string {
  return typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";
}

const IDENTITY_FIELDS = [
  "id",
  "created_at",
  "slug",
  "title_or_description",
  "language",
  "name",
  "is_active",
  "is_live",
];
const ANIMATION_FIELDS = ["animation_duration", "bubbles_choreography"];

// Groups the runtime-discovered wall columns into Identity / Background /
// Animation / Other so the editor stays readable across schema variants.
function buildGroups(
  columns: BlogColumnDefinition[],
  backgroundNames: string[],
): { title: string; columns: BlogColumnDefinition[] }[] {
  const byName = new Map(columns.map((c) => [c.name, c]));
  const used = new Set<string>();
  const pick = (names: string[]) =>
    names
      .map((n) => byName.get(n))
      .filter((c): c is BlogColumnDefinition => {
        if (!c || used.has(c.name)) return false;
        used.add(c.name);
        return true;
      });

  const identity = pick(IDENTITY_FIELDS);
  const background = pick(backgroundNames);
  const animation = pick(ANIMATION_FIELDS);
  const rest = columns.filter((c) => !used.has(c.name));

  return [
    { title: "Identity", columns: identity },
    { title: "Background artwork", columns: background },
    { title: "Animation", columns: animation },
    { title: "Other", columns: rest },
  ].filter((group) => group.columns.length > 0);
}

const MULTILINE_WALL_NAMES = new Set([
  "title_or_description",
  "description",
  "bubbles_choreography",
]);

export function WallManagerPanel({
  isConnected,
  client,
  environment,
  table,
  messageTable,
  onSelectWall,
  onFeedback,
}: WallManagerPanelProps) {
  const wall = useAdaptiveTable({
    client,
    table,
    label: "Wall",
    inferColumns: inferWallColumns,
    environment,
    onFeedback,
  });

  useEffect(() => {
    if (!isConnected || !client) return;
    void wall.load();
    // Load once connected; hook callbacks are stable per client.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected, client]);

  // Keep the shared selection (used by the Messages tab) in sync. Report the
  // selected wall's real id/slug so messages can be filtered by their FK.
  useEffect(() => {
    const id = str(wall.form.id);
    if (!wall.selectedId || !id) {
      onSelectWall(null);
      return;
    }
    onSelectWall({
      id,
      slug: str(wall.form.slug),
      title:
        str(wall.form.title_or_description) ||
        str(wall.form.name) ||
        str(wall.form.slug) ||
        `wall #${id}`,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wall.selectedId, wall.form.id]);

  const background = useMemo(
    () => detectBackgroundFields(wall.columns),
    [wall.columns],
  );
  const groups = useMemo(
    () => buildGroups(wall.columns, background.all),
    [wall.columns, background.all],
  );

  // --- Filters: by language and by public flag (defaults to public only) ---
  const languageField = useMemo(
    () => detectLanguageField(wall.columns),
    [wall.columns],
  );
  const publicField = useMemo(
    () => detectPublicField(wall.columns),
    [wall.columns],
  );
  const [languageFilter, setLanguageFilter] = useState("");
  const [publicFilter, setPublicFilter] = useState<"public" | "private" | "all">(
    "public",
  );

  const distinctLanguages = useMemo(() => {
    if (!languageField) return [];
    return Array.from(
      new Set(
        wall.rows.map((row) => str(row[languageField])).filter(Boolean),
      ),
    ).sort((a, b) => a.localeCompare(b));
  }, [wall.rows, languageField]);

  const filteredRows = useMemo(
    () =>
      wall.rows.filter((row) => {
        if (
          languageField &&
          languageFilter &&
          str(row[languageField]) !== languageFilter
        ) {
          return false;
        }
        if (publicField && publicFilter !== "all") {
          const isPublic = row[publicField] === true;
          if (publicFilter === "public" && !isPublic) return false;
          if (publicFilter === "private" && isPublic) return false;
        }
        return true;
      }),
    [wall.rows, languageField, languageFilter, publicField, publicFilter],
  );

  // Counts per visibility tab (language filter applied), shown in the tab labels.
  const tabCounts = useMemo(() => {
    let pub = 0;
    let all = 0;
    for (const row of wall.rows) {
      if (languageField && languageFilter && str(row[languageField]) !== languageFilter) continue;
      all += 1;
      if (publicField && row[publicField] === true) pub += 1;
    }
    return { public: pub, private: all - pub, all };
  }, [wall.rows, languageField, languageFilter, publicField]);

  // Card grid: background artwork, uploaded image, title, messages, event day.
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [languageFilter, publicFilter]);
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / WALLS_PER_PAGE));
  const safePage = Math.min(page, pageCount);

  const cardFields = useMemo(() => {
    const names = new Set(wall.columns.map((c) => c.name));
    return {
      background: [background.desktop, background.generic, background.mobile].filter(
        (n): n is string => Boolean(n),
      ),
      uploaded: wall.columns.find((c) => /upload/i.test(c.name) && /(image|img|photo)/i.test(c.name))?.name ?? null,
      eventDay: EVENT_DAY_FIELDS.find((n) => names.has(n)) ?? null,
    };
  }, [wall.columns, background]);

  const pageRows = useMemo(
    () => filteredRows.slice((safePage - 1) * WALLS_PER_PAGE, safePage * WALLS_PER_PAGE),
    [filteredRows, safePage],
  );
  const messageCounts = useWallMessageCounts(
    client,
    messageTable,
    table,
    useMemo(
      () => pageRows.map((row) => ({ id: str(row.id), slug: str(row.slug) })),
      [pageRows],
    ),
  );

  const cards: WallCardData[] = pageRows.map((row) => {
    const id = str(row.id);
    return {
      value: id ? `id:${id}` : "",
      id,
      title: str(row.title_or_description) || str(row.name) || str(row.slug) || `wall #${id}`,
      backgroundUrl: cardFields.background.map((n) => imageSrc(row[n])).find(Boolean) ?? "",
      uploadedImageUrl: cardFields.uploaded ? imageSrc(row[cardFields.uploaded]) : "",
      language: languageField ? str(row[languageField]) : "",
      eventDay: cardFields.eventDay ? str(row[cardFields.eventDay]) : "",
      isPublic: publicField ? row[publicField] === true : null,
      messageCount: messageTable ? (messageCounts[id] ?? null) : null,
    };
  });

  const title =
    str(wall.form.title_or_description) ||
    str(wall.form.name) ||
    str(wall.form.slug) ||
    "Untitled wall";
  const mobileField = background.mobile ?? background.generic;
  const desktopField = background.desktop ?? background.generic;
  const mobileUrl = mobileField ? str(wall.form[mobileField]) : "";
  const desktopUrl = desktopField ? str(wall.form[desktopField]) : "";

  // Any other uploaded image on the wall (cover, logo, hero…) — everything that
  // isn't already shown in the mobile/desktop background frames.
  const galleryImages = useMemo(() => {
    const usedForBackground = new Set(
      [mobileField, desktopField].filter((name): name is string => Boolean(name)),
    );
    return detectImageFields(wall.columns)
      .filter((name) => !usedForBackground.has(name))
      .map((name) => ({ name, url: str(wall.form[name]) }));
  }, [wall.columns, wall.form, mobileField, desktopField]);

  const hasSelection = Boolean(wall.selectedId);

  return (
    <Paper elevation={2} sx={sectionPaperSx}>
      <Typography variant="h6" sx={{ mb: 1 }}>
        Walls — manage &amp; preview
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Click a wall card to edit its title, background artwork and settings. The
        selection is shared with the Messages and Bubbles choreography tabs.
      </Typography>

      {wall.unavailable && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Could not load `{table}`: {wall.unavailable}
        </Alert>
      )}

      {!isConnected ? (
        <Alert severity="info">Connect to Supabase first.</Alert>
      ) : (
        <>
          {publicField && (
            <Tabs
              value={publicFilter}
              onChange={(_event, value: "public" | "private" | "all") => setPublicFilter(value)}
              aria-label="Wall visibility"
              sx={{ mb: 1.5, borderBottom: 1, borderColor: "divider" }}
            >
              <Tab value="public" label={`Public (${tabCounts.public})`} />
              <Tab value="private" label={`Private (${tabCounts.private})`} />
              <Tab value="all" label={`All (${tabCounts.all})`} />
            </Tabs>
          )}

          <Box
            sx={{
              display: "flex",
              flexDirection: { xs: "column", sm: "row" },
              alignItems: { sm: "center" },
              gap: 1.5,
              mb: 2,
            }}
          >
            {languageField && (
              <TextField
                select
                size="small"
                label="Language"
                value={languageFilter}
                onChange={(event) => setLanguageFilter(event.target.value)}
                sx={{ minWidth: 180 }}
                disabled={distinctLanguages.length === 0}
              >
                <MenuItem value="">All languages</MenuItem>
                {distinctLanguages.map((language) => (
                  <MenuItem key={language} value={language}>
                    {language.toUpperCase()}
                  </MenuItem>
                ))}
              </TextField>
            )}
            <Typography variant="caption" color="text.secondary">
              {filteredRows.length}/{wall.rows.length} wall(s)
            </Typography>
            <Box sx={{ flex: 1 }} />
            <Button variant="outlined" onClick={() => wall.load()} disabled={wall.loading}>
              {wall.loading ? "Refreshing…" : "Refresh"}
            </Button>
          </Box>

          {wall.loading && wall.rows.length === 0 ? (
            <Alert severity="info" sx={{ mb: 2 }}>Loading walls…</Alert>
          ) : cards.length === 0 ? (
            <Alert severity="info" sx={{ mb: 2 }}>No wall in this tab.</Alert>
          ) : (
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                gap: 2,
                mb: 2,
              }}
            >
              {cards.map((card) => (
                <WallCard
                  key={card.value || card.title}
                  wall={card}
                  isSelected={card.value === wall.selectedId}
                  // Clicking the selected card again clears the selection.
                  onSelect={() => wall.select(card.value === wall.selectedId ? "" : card.value)}
                />
              ))}
            </Box>
          )}

          {pageCount > 1 && (
            <Box sx={{ display: "flex", justifyContent: "center", mb: 2 }}>
              <Pagination
                count={pageCount}
                page={safePage}
                onChange={(_event, value) => setPage(value)}
                color="primary"
              />
            </Box>
          )}

          {!hasSelection ? (
            <Alert severity="info">
              Click a wall card above to edit its content and preview its artwork.
            </Alert>
          ) : (
          <>
          <Box sx={contentGridSx}>
            <Box sx={editorColumnSx}>
              {groups.map((group) => (
                <Box key={group.title} sx={groupSx}>
                  <Typography sx={groupHeaderSx}>{group.title}</Typography>
                  {group.columns.map((column) => (
                    <AdaptiveField
                      key={column.name}
                      column={column}
                      value={wall.form[column.name]}
                      multiline={
                        MULTILINE_WALL_NAMES.has(column.name) ||
                        column.uiType === "json"
                      }
                      onChange={(value) => wall.changeField(column.name, value)}
                    />
                  ))}
                </Box>
              ))}
            </Box>

            <Box>
              <Typography variant="subtitle1" sx={{ mb: 1.5 }}>
                Background preview
              </Typography>
              <BackgroundPreview
                title={title}
                mobileUrl={mobileUrl}
                desktopUrl={desktopUrl}
                mobileField={mobileField}
                desktopField={desktopField}
                extraImages={galleryImages}
              />
              {background.all.length === 0 && galleryImages.length === 0 && (
                <Alert severity="info" sx={{ mt: 2 }}>
                  No image column detected on `{table}`. Add a background/image
                  URL column (e.g. `background_image_url_mobile` /
                  `background_image_url_desktop`) to preview artwork here.
                </Alert>
              )}
            </Box>
          </Box>

          {wall.error && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {wall.error}
            </Alert>
          )}

          <Divider sx={{ mt: 2 }} />
          <Box sx={actionRowSx}>
            <Button
              variant="contained"
              disabled={wall.submitting}
              onClick={() => wall.submit("update")}
            >
              {wall.submitting ? "Saving…" : "Update wall"}
            </Button>
            <Button
              variant="outlined"
              color="error"
              disabled={wall.submitting}
              onClick={() => wall.submit("delete")}
            >
              Delete wall
            </Button>
          </Box>
          </>
          )}
        </>
      )}
    </Paper>
  );
}
