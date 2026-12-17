"use client";

import { useState } from "react";
import { Box, Button, MenuItem, TextField } from "@mui/material";
import {
  RANGE_PRESETS,
  validateRange,
  type RangePreset,
  type RangeQuery,
} from "@/lib/webAnalytics/model";

interface DateRangeSelectorProps {
  value: RangeQuery;
  onChange: (range: RangeQuery) => void;
}

const inputSx = { "& .MuiInputBase-input": { py: 0.75, fontSize: 13 } };

export function DateRangeSelector({ value, onChange }: DateRangeSelectorProps) {
  const [editingCustom, setEditingCustom] = useState(false);
  const [from, setFrom] = useState(value.from ?? "");
  const [to, setTo] = useState(value.to ?? "");
  const showCustom = editingCustom || value.preset === "custom";
  const check = validateRange("custom", from, to);
  const dirty = value.preset !== "custom" || value.from !== from || value.to !== to;

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
      <Box id="analytics-range-label" component="span" sx={{ display: "none" }}>
        Date range
      </Box>
      {showCustom && (
        <Box
          component="form"
          sx={{ display: "flex", gap: 0.75, alignItems: "center" }}
          onSubmit={(event) => {
            event.preventDefault();
            if (check.ok) {
              onChange(check.value);
              setEditingCustom(false);
            }
          }}
        >
          <TextField
            type="date"
            size="small"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            slotProps={{ htmlInput: { "aria-label": "From date", max: to || undefined } }}
            sx={inputSx}
          />
          <Box component="span" sx={{ color: "text.secondary", fontSize: 13 }}>
            –
          </Box>
          <TextField
            type="date"
            size="small"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            slotProps={{ htmlInput: { "aria-label": "To date", min: from || undefined } }}
            sx={inputSx}
          />
          <Button
            type="submit"
            size="small"
            variant="outlined"
            disabled={!check.ok || !dirty}
            title={!check.ok && from && to ? check.error : undefined}
          >
            Apply
          </Button>
        </Box>
      )}
      <TextField
        select
        size="small"
        value={showCustom ? "custom" : value.preset}
        onChange={(event) => {
          const preset = event.target.value as RangePreset;
          if (preset === "custom") {
            setEditingCustom(true);
            return;
          }
          setEditingCustom(false);
          onChange({ preset });
        }}
        // Name the visible combobox (MUI otherwise labels it by its value).
        slotProps={{
          select: { SelectDisplayProps: { "aria-labelledby": "analytics-range-label" } as object },
        }}
        sx={{ minWidth: 150, "& .MuiSelect-select": { py: 0.75, fontSize: 13 } }}
      >
        {RANGE_PRESETS.map((preset) => (
          <MenuItem key={preset.value} value={preset.value} sx={{ fontSize: 13 }}>
            {preset.label}
          </MenuItem>
        ))}
      </TextField>
    </Box>
  );
}
