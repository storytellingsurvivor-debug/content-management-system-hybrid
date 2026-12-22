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
import type { BlogColumnDefinition, BlogRow } from "@/types/blog";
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

const WALLS_PER_PAGE = 25;
const NO_RECAP = "__none__";

type SortKey = "newest" | "oldest" | "most_messages" | "fewest_messages" | "next_event";
const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "most_messages", label: "Most messages" },
  { value: "fewest_messages", label: "Fewest messages" },
  { value: "next_event", label: "Next event day" },
];

// A choreography counts as present when it holds something (not null, "", [] or {}).
function hasChoreography(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  let v: unknown = value;
  if (typeof v === "string") {
    const t = v.trim();
    if (!t || t === "null") return false;
    try {
      v = JSON.parse(t);
    } catch {
      return true;
    }
  }
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object" && v !== null) return Object.keys(v).length > 0;
  return Boolean(v);
}
const EVENT_DAY_FIELDS = ["event_day", "event_date", "date"];

// Usable as an <img src>: http(s) URL or an inline data:image.
function imageSrc(value: unknown): string {
  const v = str(value);
  return /^(https?:\/\/|data:image\/)/i.test(v) ? v : "";
}

/** A message-count bound typed by the admin: a whole number >= 0, or null (empty / invalid). */
const toCountBound = (value: string): number | null => {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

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
    "private",
  );
  const [sortBy, setSortBy] = useState<SortKey>("newest");
  // Message count range, inclusive; "" = no bound. "0" / "0" = no messages yet.
  const [messagesMin, setMessagesMin] = useState("");
  const [messagesMax, setMessagesMax] = useState("");
  const minMessages = toCountBound(messagesMin);
  const maxMessages = toCountBound(messagesMax);
  const [eventFilter, setEventFilter] = useState<"any" | "upcoming" | "past" | "none">("any");
  const [choreoFilter, setChoreoFilter] = useState<"any" | "with" | "without">("any");
  const [activeFilter, setActiveFilter] = useState<"any" | "active" | "inactive">("any");
  // "" = any, NO_RECAP = no recap status set, otherwise an exact status value.
  const [recapFilter, setRecapFilter] = useState("");
  const filtersActive =
    sortBy !== "newest" ||
    minMessages !== null ||
    maxMessages !== null ||
    eventFilter !== "any" ||
    choreoFilter !== "any" ||
    activeFilter !== "any" ||
    recapFilter !== "" ||
    languageFilter !== "";
  const resetFilters = () => {
    setSortBy("newest");
    setMessagesMin("");
    setMessagesMax("");
    setEventFilter("any");
    setChoreoFilter("any");
    setActiveFilter("any");
    setRecapFilter("");
    setLanguageFilter("");
  };

  const distinctLanguages = useMemo(() => {
    if (!languageField) return [];
    return Array.from(
      new Set(
        wall.rows.map((row) => str(row[languageField])).filter(Boolean),
      ),
    ).sort((a, b) => a.localeCompare(b));
  }, [wall.rows, languageField]);

  const cardFields = useMemo(() => {
    const names = new Set(wall.columns.map((c) => c.name));
    return {
      background: [background.desktop, background.generic, background.mobile].filter(
        (n): n is string => Boolean(n),
      ),
      uploaded: wall.columns.find((c) => /upload/i.test(c.name) && /(image|img|photo)/i.test(c.name))?.name ?? null,
      eventDay: EVENT_DAY_FIELDS.find((n) => names.has(n)) ?? null,
      choreography: wall.columns.find((c) => /choreograph/i.test(c.name))?.name ?? null,
      // Skipped when the same column already drives the Public / Private tabs.
      active: names.has("is_active") && publicField !== "is_active" ? "is_active" : null,
      recap: names.has("recap_status") ? "recap_status" : null,
    };
  }, [wall.columns, background, publicField]);

  const distinctRecapStatuses = useMemo(() => {
    const field = cardFields.recap;
    if (!field) return [];
    return Array.from(new Set(wall.rows.map((row) => str(row[field])).filter(Boolean))).sort();
  }, [wall.rows, cardFields.recap]);

  // Message count for every wall (not only the visible page) so we can sort/filter on it.
  // Recounted whenever the wall list is reloaded (Refresh).
  const messageCounts = useWallMessageCounts(client, messageTable, table, wall.rows);
  const countFor = (row: BlogRow): number | null => {
    if (!messageCounts.ready) return null;
    const key = messageCounts.keyBy === "slug" ? str(row.slug) : str(row.id);
    return messageCounts.counts[key] ?? 0;
  };
  const eventTime = (row: BlogRow): number | null => {
    if (!cardFields.eventDay) return null;
    const t = new Date(str(row[cardFields.eventDay])).getTime();
    return Number.isNaN(t) ? null : t;
  };

  // Language + toolbar filters (everything except the visibility tab).
  const passesFilters = (row: BlogRow): boolean => {
    if (languageField && languageFilter && str(row[languageField]) !== languageFilter) return false;
    if ((minMessages !== null || maxMessages !== null) && messageCounts.ready) {
      const n = countFor(row) ?? 0;
      if (minMessages !== null && n < minMessages) return false;
      if (maxMessages !== null && n > maxMessages) return false;
    }
    if (eventFilter !== "any" && cardFields.eventDay) {
      const t = eventTime(row);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (eventFilter === "none" && t !== null) return false;
      if (eventFilter === "upcoming" && (t === null || t < today.getTime())) return false;
      if (eventFilter === "past" && (t === null || t >= today.getTime())) return false;
    }
    if (activeFilter !== "any" && cardFields.active) {
      const active = row[cardFields.active] === true;
      if (activeFilter === "active" ? !active : active) return false;
    }
    if (recapFilter && cardFields.recap) {
      const status = str(row[cardFields.recap]);
      if (recapFilter === NO_RECAP ? status !== "" : status !== recapFilter) return false;
    }
    if (choreoFilter !== "any" && cardFields.choreography) {
      const has = hasChoreography(row[cardFields.choreography]);
      if (choreoFilter === "with" ? !has : has) return false;
    }
    return true;
  };

  const isPublicRow = (row: BlogRow) => Boolean(publicField) && row[publicField as string] === true;

  const filteredRows = (() => {
    const rows = wall.rows.filter((row) => {
      if (!passesFilters(row)) return false;
      if (publicField && publicFilter !== "all") {
        if (publicFilter === "public" && !isPublicRow(row)) return false;
        if (publicFilter === "private" && isPublicRow(row)) return false;
      }
      return true;
    });
    const byId = (row: BlogRow) => Number(row.id) || 0;
    const sorted = [...rows];
    switch (sortBy) {
      case "oldest":
        sorted.sort((a, b) => byId(a) - byId(b));
        break;
      case "most_messages":
        sorted.sort((a, b) => (countFor(b) ?? 0) - (countFor(a) ?? 0) || byId(b) - byId(a));
        break;
      case "fewest_messages":
        sorted.sort((a, b) => (countFor(a) ?? 0) - (countFor(b) ?? 0) || byId(b) - byId(a));
        break;
      case "next_event": {
        // Upcoming events soonest first, then past events most recent first, then no date.
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const rank = (row: BlogRow): [number, number] => {
          const t = eventTime(row);
          if (t === null) return [2, 0];
          return t >= today.getTime() ? [0, t] : [1, -t];
        };
        sorted.sort((a, b) => {
          const [ra, ta] = rank(a);
          const [rb, tb] = rank(b);
          return ra - rb || ta - tb || byId(b) - byId(a);
        });
        break;
      }
      default:
        sorted.sort((a, b) => byId(b) - byId(a));
    }
    return sorted;
  })();

  // Counts per visibility tab (other filters applied), shown in the tab labels.
  const tabCounts = (() => {
    let pub = 0;
    let all = 0;
    for (const row of wall.rows) {
      if (!passesFilters(row)) continue;
      all += 1;
      if (isPublicRow(row)) pub += 1;
    }
    return { public: pub, private: all - pub, all };
  })();

  // Card grid: background artwork, uploaded image, title, messages, event day.
  const [page, setPage] = useState(1);
  useEffect(
    () => setPage(1),
    [
      languageFilter,
      publicFilter,
      sortBy,
      minMessages,
      maxMessages,
      eventFilter,
      choreoFilter,
      activeFilter,
      recapFilter,
    ],
  );
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / WALLS_PER_PAGE));
  const safePage = Math.min(page, pageCount);
  const pageRows = filteredRows.slice((safePage - 1) * WALLS_PER_PAGE, safePage * WALLS_PER_PAGE);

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
      messageCount: countFor(row),
      hasChoreography: cardFields.choreography ? hasChoreography(row[cardFields.choreography]) : null,
      isActive: cardFields.active ? row[cardFields.active] === true : null,
      recapStatus: cardFields.recap ? str(row[cardFields.recap]) : "",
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

          {/* Sort + simple filters. Each one only shows when its column exists. */}
          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 1.5,
              mb: 2,
              "& .MuiTextField-root": { minWidth: 160, flex: { xs: "1 1 140px", sm: "0 0 auto" } },
            }}
          >
            <TextField
              select
              size="small"
              label="Sort by"
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value as SortKey)}
            >
              {SORT_OPTIONS.filter(
                (o) =>
                  (messageCounts.ready || !o.value.includes("messages")) &&
                  (cardFields.eventDay || o.value !== "next_event"),
              ).map((o) => (
                <MenuItem key={o.value} value={o.value}>
                  {o.label}
                </MenuItem>
              ))}
            </TextField>
            {messageCounts.ready && (
              <>
                <TextField
                  type="number"
                  size="small"
                  label="Min messages"
                  placeholder="No min"
                  value={messagesMin}
                  onChange={(event) => setMessagesMin(event.target.value)}
                  error={messagesMin !== "" && minMessages === null}
                  slotProps={{ htmlInput: { min: 0, step: 1 }, inputLabel: { shrink: true } }}
                  sx={{ "&&": { minWidth: 120, maxWidth: 140 } }}
                />
                <TextField
                  type="number"
                  size="small"
                  label="Max messages"
                  placeholder="No max"
                  value={messagesMax}
                  onChange={(event) => setMessagesMax(event.target.value)}
                  error={
                    (messagesMax !== "" && maxMessages === null) ||
                    (minMessages !== null && maxMessages !== null && maxMessages < minMessages)
                  }
                  slotProps={{ htmlInput: { min: 0, step: 1 }, inputLabel: { shrink: true } }}
                  sx={{ "&&": { minWidth: 120, maxWidth: 140 } }}
                />
              </>
            )}
            {cardFields.eventDay && (
              <TextField
                select
                size="small"
                label="Event day"
                value={eventFilter}
                onChange={(event) => setEventFilter(event.target.value as typeof eventFilter)}
              >
                <MenuItem value="any">Any</MenuItem>
                <MenuItem value="upcoming">Upcoming</MenuItem>
                <MenuItem value="past">Past</MenuItem>
                <MenuItem value="none">Not set</MenuItem>
              </TextField>
            )}
            {cardFields.choreography && (
              <TextField
                select
                size="small"
                label="Bubbles choreography"
                value={choreoFilter}
                onChange={(event) => setChoreoFilter(event.target.value as typeof choreoFilter)}
              >
                <MenuItem value="any">Any</MenuItem>
                <MenuItem value="with">With choreography</MenuItem>
                <MenuItem value="without">Without</MenuItem>
              </TextField>
            )}
            {cardFields.active && (
              <TextField
                select
                size="small"
                label="Active"
                value={activeFilter}
                onChange={(event) => setActiveFilter(event.target.value as typeof activeFilter)}
              >
                <MenuItem value="any">Any</MenuItem>
                <MenuItem value="active">Active</MenuItem>
                <MenuItem value="inactive">Not active</MenuItem>
              </TextField>
            )}
            {cardFields.recap && (
              <TextField
                select
                size="small"
                label="Recap status"
                value={recapFilter}
                onChange={(event) => setRecapFilter(event.target.value)}
              >
                <MenuItem value="">Any</MenuItem>
                {distinctRecapStatuses.map((status) => (
                  <MenuItem key={status} value={status}>
                    {status}
                  </MenuItem>
                ))}
                <MenuItem value={NO_RECAP}>Not set</MenuItem>
              </TextField>
            )}
            {languageField && (
              <TextField
                select
                size="small"
                label="Language"
                value={languageFilter}
                onChange={(event) => setLanguageFilter(event.target.value)}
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
            {filtersActive && (
              <Button size="small" onClick={resetFilters}>
                Reset
              </Button>
            )}
            <Box sx={{ flex: 1 }} />
            <Typography variant="caption" color="text.secondary">
              {filteredRows.length}/{wall.rows.length} wall(s)
              {messageCounts.loading ? " · counting messages…" : ""}
            </Typography>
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
