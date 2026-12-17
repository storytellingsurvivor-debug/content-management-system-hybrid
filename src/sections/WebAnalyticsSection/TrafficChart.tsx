"use client";

// Full-width traffic chart: one area series for the selected metric, an
// optional dashed previous-period line, crosshair + tooltip on hover. Plain
// SVG — the CMS ships no chart library and this needs none.

import { useEffect, useRef, useState } from "react";
import { Box, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { metricLabel, type MetricKey, type SeriesBucket } from "@/lib/webAnalytics/model";
import { bucketAxisLabel, bucketTooltipLabel, formatMetric } from "./format";

interface TrafficChartProps {
  buckets: SeriesBucket[];
  metric: MetricKey;
  compare: boolean;
  height?: number;
}

const PAD = { top: 12, right: 12, bottom: 26, left: 44 };
const visuallyHidden = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
} as const;

function niceStep(raw: number): number {
  const exp = 10 ** Math.floor(Math.log10(raw));
  const f = raw / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}

// Four gridlines from 0 to a round top value.
export function yScale(max: number, ratio: boolean): { top: number; ticks: number[] } {
  if (max <= 0) return { top: ratio ? 1 : 4, ticks: ratio ? [0, 0.25, 0.5, 0.75, 1] : [0, 1, 2, 3, 4] };
  let step = niceStep(max / 4);
  if (!ratio) step = Math.max(1, Math.round(step));
  const top = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Number(v.toPrecision(12)));
  return { top, ticks };
}

function tickLabel(value: number, ratio: boolean): string {
  if (ratio) return `${Math.round(value * 100)}%`;
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

// "M x y L x y" runs over consecutive non-null points.
function linePath(points: ({ x: number; y: number } | null)[]): string {
  let d = "";
  let open = false;
  points.forEach((p) => {
    if (!p) {
      open = false;
      return;
    }
    d += `${open ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    open = true;
  });
  return d;
}

export function TrafficChart({ buckets, metric, compare, height = 240 }: TrafficChartProps) {
  const theme = useTheme();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const ratio = metric === "bounceRate";
  const n = buckets.length;
  const current = buckets.map((b) => b.current[metric]);
  const previous = buckets.map((b) => (compare ? (b.previous?.[metric] ?? null) : null));
  const max = Math.max(0, ...current.map((v) => v ?? 0), ...previous.map((v) => v ?? 0));
  const { top, ticks } = yScale(max, ratio);

  const innerW = Math.max(0, width - PAD.left - PAD.right);
  const innerH = height - PAD.top - PAD.bottom;
  const x = (i: number) => (n <= 1 ? PAD.left + innerW / 2 : PAD.left + (i * innerW) / (n - 1));
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const point = (v: number | null, i: number) => (v === null ? null : { x: x(i), y: y(v) });

  const currentPoints = current.map(point);
  // The bucket in progress is drawn dashed: its value is still growing.
  const partialIndex = buckets.findIndex((b) => b.partial);
  const solidPoints = currentPoints.map((p, i) => (partialIndex >= 0 && i >= partialIndex ? null : p));
  const partialPoints =
    partialIndex > 0 ? currentPoints.map((p, i) => (i === partialIndex || i === partialIndex - 1 ? p : null)) : [];
  const areaRuns = linePath(currentPoints);
  const baseline = y(0);
  const area = areaRuns
    .split("M")
    .filter(Boolean)
    .map((run) => {
      const coords = run.split("L").map((pair) => pair.split(",").map(Number));
      const first = coords[0];
      const last = coords[coords.length - 1];
      return `M${first[0]},${baseline}L${run}L${last[0]},${baseline}Z`;
    })
    .join("");

  const maxLabels = Math.max(2, Math.floor(innerW / 64));
  const labelEvery = Math.max(1, Math.ceil(n / maxLabels));
  const color = theme.palette.primary.main;
  const muted = theme.palette.text.disabled;
  const grid = theme.palette.divider;
  const allZero = current.every((v) => !v);

  const hovered = hover !== null ? buckets[hover] : null;
  const tooltipLeft = hover !== null ? x(hover) : 0;
  const flip = tooltipLeft > width - 200;

  return (
    <Box ref={wrapRef} sx={{ position: "relative", width: "100%", height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${metricLabel(metric)} per ${buckets[0]?.key.length >= 10 ? "hour" : "day"}`}
          style={{ display: "block", touchAction: "pan-y" }}
          onPointerMove={(event) => {
            if (n === 0) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const px = event.clientX - rect.left;
            const i = n <= 1 ? 0 : Math.round(((px - PAD.left) / innerW) * (n - 1));
            setHover(Math.min(n - 1, Math.max(0, i)));
          }}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke={grid} strokeWidth={1} />
              <text
                x={PAD.left - 8}
                y={y(tick)}
                textAnchor="end"
                dominantBaseline="middle"
                fontSize={11}
                fill={theme.palette.text.secondary}
              >
                {tickLabel(tick, ratio)}
              </text>
            </g>
          ))}
          {buckets.map((b, i) =>
            i % labelEvery === 0 ? (
              <text
                key={b.key}
                x={x(i)}
                y={height - 8}
                textAnchor={n > 1 && i === 0 ? "start" : n > 1 && i === n - 1 ? "end" : "middle"}
                fontSize={11}
                fill={theme.palette.text.secondary}
              >
                {bucketAxisLabel(b.key)}
              </text>
            ) : null,
          )}

          <path d={area} fill={color} fillOpacity={0.1} />
          {compare && (
            <path
              d={linePath(previous.map(point))}
              fill="none"
              stroke={muted}
              strokeWidth={1.5}
              strokeDasharray="4 4"
              strokeLinejoin="round"
            />
          )}
          <path d={linePath(solidPoints)} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {partialPoints.length > 0 && (
            <path d={linePath(partialPoints)} fill="none" stroke={color} strokeWidth={2} strokeDasharray="3 4" strokeLinecap="round" />
          )}
          {n === 1 && currentPoints[0] && <circle cx={currentPoints[0].x} cy={currentPoints[0].y} r={4} fill={color} />}

          {hover !== null && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={baseline} stroke={theme.palette.text.secondary} strokeOpacity={0.4} />
              {compare && previous[hover] !== null && (
                <circle cx={x(hover)} cy={y(previous[hover]!)} r={4} fill={muted} stroke={theme.palette.background.paper} strokeWidth={2} />
              )}
              {current[hover] !== null && (
                <circle cx={x(hover)} cy={y(current[hover]!)} r={4.5} fill={color} stroke={theme.palette.background.paper} strokeWidth={2} />
              )}
            </g>
          )}
        </svg>
      )}

      {allZero && width > 0 && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ position: "absolute", top: "40%", left: 0, right: 0, textAlign: "center", pointerEvents: "none" }}
        >
          No {metric === "bounceRate" ? "sessions" : metricLabel(metric).toLowerCase()} recorded in this period
        </Typography>
      )}

      {hovered && hover !== null && (
        <Box
          sx={{
            position: "absolute",
            top: 4,
            left: flip ? undefined : tooltipLeft + 12,
            right: flip ? width - tooltipLeft + 12 : undefined,
            minWidth: 150,
            px: 1.25,
            py: 1,
            bgcolor: "background.paper",
            border: 1,
            borderColor: "divider",
            borderRadius: 1.5,
            boxShadow: 3,
            pointerEvents: "none",
            fontSize: 12,
            zIndex: 1,
          }}
        >
          <Box sx={{ color: "text.secondary", mb: 0.5 }}>
            {bucketTooltipLabel(hovered.key)}
            {hovered.partial && " · in progress"}
          </Box>
          <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2 }}>
            <Box component="span" sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
              <Box component="span" sx={{ width: 8, height: 2, bgcolor: color, borderRadius: 1 }} />
              {metricLabel(metric)}
            </Box>
            <Box component="span" sx={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
              {formatMetric(metric, hovered.current[metric])}
            </Box>
          </Box>
          {compare && hovered.previous && (
            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, color: "text.secondary" }}>
              <Box component="span" sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                <Box component="span" sx={{ width: 8, borderTop: "2px dashed", borderColor: muted }} />
                Previous
              </Box>
              <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                {formatMetric(metric, hovered.previous[metric])}
              </Box>
            </Box>
          )}
        </Box>
      )}

      {/* Screen-reader table view of the plotted values. */}
      <Box component="table" sx={visuallyHidden}>
        <caption>{metricLabel(metric)}</caption>
        <tbody>
          {buckets.map((b) => (
            <tr key={b.key}>
              <th scope="row">{bucketTooltipLabel(b.key)}</th>
              <td>{formatMetric(metric, b.current[metric])}</td>
              {compare && <td>{b.previous ? formatMetric(metric, b.previous[metric]) : ""}</td>}
            </tr>
          ))}
        </tbody>
      </Box>
    </Box>
  );
}
