"use client";

import { Box, Card, CardActionArea, Chip, Typography } from "@mui/material";
import type { SxProps, Theme } from "@mui/material/styles";
import WallpaperIcon from "@mui/icons-material/Wallpaper";
import ChatBubbleOutlineIcon from "@mui/icons-material/ChatBubbleOutlined";
import EventIcon from "@mui/icons-material/Event";
import PublicIcon from "@mui/icons-material/Public";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";

export interface WallCardData {
  value: string; // selection value understood by useAdaptiveTable ("id:<id>")
  id: string;
  title: string;
  backgroundUrl: string;
  uploadedImageUrl: string;
  language: string;
  eventDay: string;
  isPublic: boolean | null; // null when the table has no visibility column
  messageCount: number | null; // null while loading or when unknown
  hasChoreography: boolean | null; // null when the table has no choreography column
  isActive: boolean | null; // null when there is no separate active column
  recapStatus: string; // "" when not set or no column
}

interface WallCardProps {
  wall: WallCardData;
  isSelected: boolean;
  onSelect: () => void;
}

const cardSx: SxProps<Theme> = {
  display: "flex",
  flexDirection: "column",
  height: "100%",
  transition: "transform 120ms ease, box-shadow 120ms ease",
  "&:hover": { transform: "translateY(-2px)", boxShadow: 4 },
};

const selectedSx: SxProps<Theme> = {
  outline: "3px solid",
  outlineColor: "primary.main",
  outlineOffset: 2,
};

const badgeSx: SxProps<Theme> = {
  position: "absolute",
  top: 8,
  right: 8,
  display: "flex",
  alignItems: "center",
  gap: 0.5,
  px: 0.75,
  py: 0.25,
  borderRadius: 1,
  backgroundColor: "rgba(0,0,0,0.55)",
  color: "common.white",
  fontSize: 12,
  fontWeight: 600,
};

function formatEventDay(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function WallCard({ wall, isSelected, onSelect }: WallCardProps) {
  const eventDay = formatEventDay(wall.eventDay);

  return (
    <Card
      elevation={2}
      sx={[cardSx, isSelected ? selectedSx : null].filter(Boolean) as SxProps<Theme>}
      aria-selected={isSelected}
    >
      <CardActionArea
        onClick={onSelect}
        sx={{ display: "flex", flexDirection: "column", alignItems: "stretch", height: "100%" }}
      >
        {/* Background artwork, with the wall's uploaded image on top when present. */}
        <Box
          sx={{
            position: "relative",
            height: 150,
            overflow: "hidden",
            backgroundColor: "action.hover",
          }}
        >
          {wall.backgroundUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={wall.backgroundUrl}
              alt=""
              loading="lazy"
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          ) : (
            <Box
              sx={{
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "text.disabled",
              }}
            >
              <WallpaperIcon fontSize="large" />
            </Box>
          )}
          {wall.uploadedImageUrl && (
            <Box
              sx={{
                position: "absolute",
                left: "50%",
                top: "50%",
                transform: "translate(-50%, -50%)",
                width: 84,
                height: 84,
                borderRadius: 2,
                overflow: "hidden",
                border: "3px solid #fff",
                boxShadow: 3,
                backgroundColor: "background.paper",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={wall.uploadedImageUrl}
                alt=""
                loading="lazy"
                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
              />
            </Box>
          )}
          {(wall.isActive === false || wall.recapStatus) && (
            <Box sx={{ position: "absolute", left: 8, bottom: 8, display: "flex", gap: 0.5 }}>
              {wall.isActive === false && (
                <Chip label="Not active" size="small" color="warning" sx={{ height: 20, fontSize: 11 }} />
              )}
              {wall.recapStatus && (
                <Chip
                  label={`Recap: ${wall.recapStatus}`}
                  size="small"
                  sx={{ height: 20, fontSize: 11, bgcolor: "rgba(0,0,0,0.55)", color: "common.white" }}
                />
              )}
            </Box>
          )}
          {wall.isPublic !== null && (
            <Box sx={badgeSx}>
              {wall.isPublic ? (
                <PublicIcon sx={{ fontSize: 14 }} />
              ) : (
                <LockOutlinedIcon sx={{ fontSize: 14 }} />
              )}
              <Box component="span">{wall.isPublic ? "Public" : "Private"}</Box>
            </Box>
          )}
        </Box>

        <Box sx={{ display: "flex", flexDirection: "column", gap: 1, p: 1.5, flex: 1 }}>
          <Typography
            title={wall.title}
            sx={{
              fontWeight: 600,
              fontSize: 14,
              lineHeight: 1.3,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {wall.title}
          </Typography>

          <Box
            sx={{
              mt: "auto",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 1,
              color: "text.secondary",
              fontSize: 12,
            }}
          >
            <Box
              component="span"
              sx={{ display: "flex", alignItems: "center", gap: 0.25 }}
              title="Messages on this wall"
            >
              <ChatBubbleOutlineIcon sx={{ fontSize: 14 }} />
              {wall.messageCount === null ? "…" : wall.messageCount}
            </Box>
            {eventDay && (
              <Box
                component="span"
                sx={{ display: "flex", alignItems: "center", gap: 0.25 }}
                title="Event day"
              >
                <EventIcon sx={{ fontSize: 14 }} />
                {eventDay}
              </Box>
            )}
            {wall.hasChoreography && (
              <Box
                component="span"
                sx={{ display: "flex", alignItems: "center", color: "secondary.main" }}
                title="Has a bubbles choreography"
              >
                <AutoAwesomeIcon sx={{ fontSize: 14 }} />
              </Box>
            )}
            {wall.language && (
              <Chip label={wall.language.toUpperCase()} size="small" sx={{ height: 20, fontSize: 11 }} />
            )}
            <Box component="span" sx={{ ml: "auto", color: "text.disabled" }}>
              #{wall.id}
            </Box>
          </Box>
        </Box>
      </CardActionArea>
    </Card>
  );
}
