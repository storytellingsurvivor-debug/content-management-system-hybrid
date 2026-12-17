// Self-check for the campaign ad preview helpers.
//   node --experimental-strip-types src/lib/campaignAdPreview.check.ts

import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch {
      return next(`${specifier}.ts`, context);
    }
  },
});

const {
  adsForWall,
  adSkipReason,
  contrastRatio,
  contrastGrade,
  bestTextOn,
  parseColor,
  previewChecks,
  resolveColors,
  DEFAULT_BANNER_BG,
  DEFAULT_BANNER_TEXT,
} = await import("./campaignAdPreview.ts");
const { draftToPayload, emptyDraft, isValidCssColor } = await import(
  "./campaignAdSchema.ts"
);

const ad = (over: Record<string, unknown> = {}) => ({
  id: 1,
  created_at: "2026-01-01T00:00:00Z",
  is_active: true,
  position: 0,
  locale: null,
  message: "Hello",
  duration_ms: null,
  href: null,
  icon_key: null,
  open_in_new_tab: true,
  rel_policy: "noopener-noreferrer",
  text_color: null,
  bg_color: null,
  ...over,
});
const setting = (over: Record<string, unknown> = {}) => ({
  id: 10,
  campaign_id: 1,
  wall_id: 7,
  is_enabled: true,
  text_color: null,
  bg_color: null,
  ...over,
});

// Colors: wall > ad > default.
let c = resolveColors(ad());
assert.equal(c.text, DEFAULT_BANNER_TEXT);
assert.equal(c.bg, DEFAULT_BANNER_BG);
assert.equal(c.bgSource, "default");
c = resolveColors(ad({ bg_color: "#ff0000" }), setting({ bg_color: " " }));
assert.equal(c.bg, "#ff0000");
assert.equal(c.bgSource, "ad");
c = resolveColors(ad({ bg_color: "#ff0000" }), setting({ bg_color: "#00ff00" }));
assert.equal(c.bg, "#00ff00");
assert.equal(c.bgSource, "wall");

// Who runs where.
assert.equal(adSkipReason(ad({ is_active: false }), "en", undefined, "shown"), "inactive");
assert.equal(adSkipReason(ad(), "en", setting({ is_enabled: false }), "shown"), "disabled");
assert.equal(adSkipReason(ad(), "en", undefined, "hidden"), "noSetting");
assert.equal(adSkipReason(ad({ locale: "fr" }), "en-US", setting(), "shown"), "locale");
assert.equal(adSkipReason(ad({ locale: "fr" }), null, setting(), "shown"), null);
assert.equal(adSkipReason(ad(), "fr", undefined, "shown"), null);

const ads = [
  ad({ id: 1, position: 2 }),
  ad({ id: 2, position: 0 }),
  ad({ id: 3, position: 1, is_active: false }),
  ad({ id: 4, position: 1 }),
];
const settings = [setting({ campaign_id: 4, is_enabled: false })];
assert.deepEqual(
  adsForWall(ads, 7, null, settings, "shown").map((a) => a.id),
  [2, 1],
);
assert.deepEqual(adsForWall(ads, 7, null, [setting({ campaign_id: 1 })], "hidden").map((a) => a.id), [1]);

// Contrast.
assert.deepEqual(parseColor("#fff"), [255, 255, 255]);
assert.deepEqual(parseColor("rgba(1, 2, 3, 0.5)"), [1, 2, 3]);
assert.equal(parseColor("red"), null);
assert.equal(contrastRatio("#000000", "#FFFFFF"), 21);
assert.equal(contrastGrade(21), "AAA");
assert.equal(contrastGrade(2), "Fail");
assert.equal(bestTextOn("#FDE68A"), "#000000");
assert.equal(bestTextOn("#111827"), "#FFFFFF");

// Checks.
const low = previewChecks(ad(), resolveColors(ad({ text_color: "#777", bg_color: "#888" })), null);
assert.ok(low.some((x) => x.tone === "error"));
const long = previewChecks(ad({ message: "x".repeat(120), duration_ms: 2000 }), resolveColors(ad()), "disabled");
assert.ok(long.some((x) => /long for a phone/.test(x.text)));
assert.ok(long.some((x) => /needs about/.test(x.text)));
assert.ok(long.some((x) => /Won't run/.test(x.text)));

// Form validation.
assert.ok(isValidCssColor("#ABCDEF"));
assert.ok(!isValidCssColor("not a color!"));
const bad = draftToPayload({ ...emptyDraft(), message: " ", bg_color: "zz zz" });
assert.equal(bad.payload, null);
assert.equal(bad.errors.length, 2);
const good = draftToPayload({ ...emptyDraft(3), message: "Hi", locale: "fr", duration_ms: "5000" });
assert.equal(good.payload?.position, 3);
assert.equal(good.payload?.locale, "fr");
assert.equal(good.payload?.duration_ms, 5000);

console.log("campaignAdPreview checks passed");
