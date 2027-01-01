import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_CARD_PARAMS, renderCardArtifacts } from "./render_card.mjs";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_DIR = process.env.RSI_WORKSPACE
  ? basename(process.env.RSI_WORKSPACE) === ".rsi"
    ? dirname(process.env.RSI_WORKSPACE)
    : process.env.RSI_WORKSPACE
  : EXAMPLE_DIR;

function loadJson(path, fallback) {
  if (!path || !existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8"));
}

function parseCssCustomProps(cssText) {
  const vars = {};
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m;
  while ((m = re.exec(cssText)) !== null) {
    vars[m[1].toLowerCase()] = m[2].trim();
  }
  return vars;
}

function parseRuleDeclarations(cssText, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "i");
  const m = re.exec(cssText);
  if (!m) return {};
  const decls = {};
  for (const part of m[1].split(";")) {
    const idx = part.indexOf(":");
    if (idx === -1) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (prop) decls[prop] = val;
  }
  return decls;
}

function parsePx(val, fallback = 0) {
  if (!val) return fallback;
  const m = /(-?\d+(?:\.\d+)?)px/i.exec(val);
  return m ? Number(m[1]) : fallback;
}

/**
 * W3C WCAG 2.1 relative luminance for 6-digit hex colors.
 */
function relativeLuminance(hex) {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) {
    throw new Error(`Invalid hex color parsed from rendered HTML: "${hex}"`);
  }
  const channels = [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255);
  const linear = channels.map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  return Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
}

function deltaScore(actual, target, tolerance) {
  const diff = Math.abs(actual - target);
  return Number(Math.max(0, 100 - (diff / tolerance) * 100).toFixed(2));
}

const rawEnvelope = loadJson(process.env.RSI_CANDIDATE_CONFIG, {});
const rawCfg = rawEnvelope.params ?? rawEnvelope;
const iteration = Number(rawEnvelope.iteration ?? process.env.RSI_ITERATION ?? 0);

const cfg = {
  box_sizing: String(rawCfg.box_sizing ?? DEFAULT_CARD_PARAMS.box_sizing),
  card_width_px: Number(rawCfg.card_width_px ?? DEFAULT_CARD_PARAMS.card_width_px),
  max_width_px: Number(rawCfg.max_width_px ?? DEFAULT_CARD_PARAMS.max_width_px),
  padding_px: Number(rawCfg.padding_px ?? DEFAULT_CARD_PARAMS.padding_px),
  border_width_px: Number(rawCfg.border_width_px ?? DEFAULT_CARD_PARAMS.border_width_px),
  border_radius_px: Number(rawCfg.border_radius_px ?? DEFAULT_CARD_PARAMS.border_radius_px),
  fg_hex: String(rawCfg.fg_hex ?? DEFAULT_CARD_PARAMS.fg_hex),
  bg_hex: String(rawCfg.bg_hex ?? DEFAULT_CARD_PARAMS.bg_hex),
  cta_bg_hex: String(rawCfg.cta_bg_hex ?? DEFAULT_CARD_PARAMS.cta_bg_hex),
  cta_fg_hex: String(rawCfg.cta_fg_hex ?? DEFAULT_CARD_PARAMS.cta_fg_hex),
  include_focus_ring: Boolean(
    rawCfg.include_focus_ring ?? DEFAULT_CARD_PARAMS.include_focus_ring,
  ),
  include_aria_label: Boolean(
    rawCfg.include_aria_label ?? DEFAULT_CARD_PARAMS.include_aria_label,
  ),
};

// 1. Render real standalone HTML + CSS file on disk
const { cardPath, comparePath } = renderCardArtifacts({
  workDir: WORK_DIR,
  iteration,
  params: cfg,
});

// 2. Read and parse BOTH the rendered HTML artifact and reference-card.css from disk
const html = readFileSync(cardPath, "utf8");
const refPath = existsSync(join(WORK_DIR, "reference-card.css"))
  ? join(WORK_DIR, "reference-card.css")
  : join(EXAMPLE_DIR, "reference-card.css");
const refVars = parseCssCustomProps(readFileSync(refPath, "utf8"));

const refViewportPx = parsePx(refVars["--viewport-min-width"], 360);
const refMaxWidthPx = parsePx(refVars["--card-max-width"], 320);
const refPaddingPx = parsePx(refVars["--card-padding"], 24);
const refRadiusPx = parsePx(refVars["--card-radius"], 12);

const styleMatch = /<style[^>]*>([\s\S]*?)<\/style>/i.exec(html);
const css = styleMatch ? styleMatch[1] : "";

const cardDecls = parseRuleDeclarations(css, ".card");
const ctaDecls = parseRuleDeclarations(css, ".cta");
const focusDecls = parseRuleDeclarations(css, ".cta:focus-visible");

// 3. Real horizontal box-model computation from parsed CSS declarations
const parsedBoxSizing = (cardDecls["box-sizing"] || "content-box").toLowerCase();
const parsedPadding = parsePx(cardDecls["padding"], 0);
const parsedBorder = parsePx(cardDecls["border-width"], 0);
const parsedRadius = parsePx(cardDecls["border-radius"], 0);
const declaredWidth = cardDecls["width"] || "";
const declaredMaxWidth = parsePx(cardDecls["max-width"], 0);

let renderedWidthPx;
if (declaredWidth.includes("%")) {
  const pct = Number.parseFloat(declaredWidth) / 100;
  const effectiveBase = declaredMaxWidth > 0
    ? Math.min(refViewportPx * pct, declaredMaxWidth)
    : refViewportPx * pct;
  renderedWidthPx =
    parsedBoxSizing === "border-box"
      ? effectiveBase
      : effectiveBase + 2 * parsedPadding + 2 * parsedBorder;
} else {
  const wPx = parsePx(declaredWidth, 0);
  renderedWidthPx =
    parsedBoxSizing === "border-box"
      ? wPx
      : wPx + 2 * parsedPadding + 2 * parsedBorder;
}
const overflowPx = Math.max(0, Number((renderedWidthPx - refViewportPx).toFixed(2)));

// 4. Real W3C WCAG 2.1 contrast audit from parsed hex colors
const parsedBodyFg = cardDecls["color"] || "#000000";
const parsedBodyBg = cardDecls["background-color"] || cardDecls["background"] || "#ffffff";
const parsedCtaBg = ctaDecls["background-color"] || ctaDecls["background"] || "#ffffff";
const parsedCtaFg = ctaDecls["color"] || "#000000";

const bodyContrast = contrastRatio(parsedBodyFg, parsedBodyBg);
const ctaContrast = contrastRatio(parsedCtaFg, parsedCtaBg);

// 5. Real HTML semantic & accessibility check
const hasMain = /<main\b[^>]*>/i.test(html);
const hasH2 = /<h2\b[^>]*>[\s\S]*?<\/h2>/i.test(html);
const hasButton = /<button\b[^>]*class="cta"[^>]*>/i.test(html);
const hasAriaLabel = /<button\b[^>]*aria-label="[^"]+"[^>]*>/i.test(html);
const hasFocusRing = Boolean(
  focusDecls["outline"] && focusDecls["outline"].toLowerCase() !== "none",
);
const a11yOk = hasMain && hasH2 && hasButton && hasAriaLabel && hasFocusRing;

// 6. Token parity against parsed reference-card.css
const widthParity = deltaScore(renderedWidthPx, refMaxWidthPx, 100);
const spacingParity = deltaScore(parsedPadding, refPaddingPx, 20);
const radiusParity = deltaScore(parsedRadius, refRadiusPx, 16);
const contrastScore = Number(
  Math.min(
    100,
    (Math.min(bodyContrast, 7) / 7) * 50 + (Math.min(ctaContrast, 6.5) / 6.5) * 50,
  ).toFixed(2),
);
const a11yScore = a11yOk ? 100 : (hasMain ? 20 : 0) + (hasH2 ? 20 : 0) + (hasButton ? 20 : 0) + (hasAriaLabel ? 20 : 0) + (hasFocusRing ? 20 : 0);

const axes = {
  spacing_parity: Number(((spacingParity + widthParity) / 2).toFixed(2)),
  radius_parity: radiusParity,
  contrast_clarity: contrastScore,
  a11y_compliance: a11yScore,
};

const compositeScore = Number(
  (
    axes.spacing_parity * 0.25 +
    axes.radius_parity * 0.15 +
    axes.contrast_clarity * 0.4 +
    axes.a11y_compliance * 0.2
  ).toFixed(2),
);

const guardrails = [
  {
    name: "no_horizontal_overflow",
    passed: overflowPx === 0,
    nonCircular: true,
    measured: overflowPx,
    threshold: `== 0 px at ${refViewportPx}px viewport`,
  },
  {
    name: "wcag_aa_body_contrast",
    passed: bodyContrast >= 4.5,
    nonCircular: true,
    measured: bodyContrast,
    threshold: ">= 4.5:1",
  },
  {
    name: "wcag_aa_cta_contrast",
    passed: ctaContrast >= 4.5,
    nonCircular: true,
    measured: ctaContrast,
    threshold: ">= 4.5:1",
  },
  {
    name: "a11y_focus_and_aria",
    passed: a11yOk,
    nonCircular: true,
    measured: a11yOk,
    threshold: "main + h2 + button + aria-label + :focus-visible outline",
  },
];

const bottlenecks = [];
if (overflowPx > 0) {
  bottlenecks.push({
    metric: "layout_overflow",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "critical",
    headroom: 35.0,
    diagnosis: `Rendered box width ${renderedWidthPx}px overflows ${refViewportPx}px viewport by ${overflowPx}px (box-sizing: ${parsedBoxSizing}).`,
    prescription: "Switch to box-sizing: border-box, width: 100%, max-width: 320px.",
    faultUnits: ["pricing-card"],
  });
}
if (bodyContrast < 4.5) {
  bottlenecks.push({
    metric: "wcag_aa_body_contrast",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "high",
    headroom: 30.0,
    diagnosis: `Parsed body contrast ${parsedBodyFg} on ${parsedBodyBg} is ${bodyContrast}:1 (< 4.5:1).`,
    prescription: "Darken fg_hex to #0f172a.",
    faultUnits: ["pricing-card"],
  });
}
if (ctaContrast < 4.5) {
  bottlenecks.push({
    metric: "wcag_aa_cta_contrast",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "high",
    headroom: 30.0,
    diagnosis: `Parsed CTA contrast ${parsedCtaFg} on ${parsedCtaBg} is ${ctaContrast}:1 (< 4.5:1).`,
    prescription: "Set cta_bg_hex to #1d4ed8 with #ffffff label.",
    faultUnits: ["pricing-card"],
  });
}
if (!a11yOk) {
  bottlenecks.push({
    metric: "a11y_focus_and_aria",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "high",
    headroom: 20.0,
    diagnosis: `Missing accessibility features (aria-label=${hasAriaLabel}, :focus-visible=${hasFocusRing}).`,
    prescription: "Enable include_aria_label=true and include_focus_ring=true.",
    faultUnits: ["pricing-card"],
  });
}

const report = {
  compositeScore,
  axes,
  guardrails,
  bottlenecks,
  graderVersion: "2.0.0",
  summary: `html=${cardPath} compare=${comparePath} width=${renderedWidthPx}px overflow=${overflowPx}px bodyContrast=${bodyContrast}:1 ctaContrast=${ctaContrast}:1 a11y=${a11yOk}`,
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
