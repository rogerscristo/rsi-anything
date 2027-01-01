import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));

export const DEFAULT_CARD_PARAMS = {
  box_sizing: "content-box",
  card_width_px: 380,
  max_width_px: 0,
  padding_px: 14,
  border_width_px: 1,
  border_radius_px: 4,
  fg_hex: "#94a3b8",
  bg_hex: "#ffffff",
  cta_bg_hex: "#93c5fd",
  cta_fg_hex: "#ffffff",
  include_focus_ring: false,
  include_aria_label: false,
};

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function buildCardHtml(params, meta = {}) {
  const cfg = { ...DEFAULT_CARD_PARAMS, ...params };
  const isBorderBox = cfg.box_sizing === "border-box";
  const widthRule = isBorderBox
    ? `width: 100%;\n        max-width: ${cfg.max_width_px || cfg.card_width_px}px;`
    : `width: ${cfg.card_width_px}px;`;

  const focusRule = cfg.include_focus_ring
    ? `      .cta:focus-visible {\n        outline: 2px solid #1d4ed8;\n        outline-offset: 2px;\n      }\n`
    : "";

  const ariaAttr = cfg.include_aria_label
    ? ' aria-label="Start free trial of Team Plan at $29 per month"'
    : "";

  const label = meta.label ? escapeHtml(meta.label) : "Pricing Card";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${label} — Team Plan</title>
    <style>
      body {
        margin: 0;
        padding: 16px;
        background: #f8fafc;
        font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
      }
      .card {
        box-sizing: ${escapeHtml(cfg.box_sizing)};
        ${widthRule}
        padding: ${Number(cfg.padding_px)}px;
        border-width: ${Number(cfg.border_width_px)}px;
        border-style: solid;
        border-color: #cbd5e1;
        border-radius: ${Number(cfg.border_radius_px)}px;
        background-color: ${escapeHtml(cfg.bg_hex)};
        color: ${escapeHtml(cfg.fg_hex)};
        box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
      }
      .card h2 {
        margin: 0 0 8px;
        font-size: 20px;
        line-height: 1.3;
      }
      .price {
        margin: 8px 0 12px;
        font-size: 32px;
        font-weight: 700;
      }
      .price span {
        font-size: 16px;
        font-weight: 400;
      }
      .summary {
        margin: 0 0 20px;
        font-size: 15px;
        line-height: 1.5;
      }
      .cta {
        display: block;
        box-sizing: border-box;
        width: 100%;
        padding: 12px 16px;
        border: 0;
        border-radius: 8px;
        background-color: ${escapeHtml(cfg.cta_bg_hex)};
        color: ${escapeHtml(cfg.cta_fg_hex)};
        font-size: 15px;
        font-weight: 600;
        cursor: pointer;
      }
${focusRule}    </style>
  </head>
  <body>
    <main class="card" data-reference-bar="reference-card.css" data-iteration="${Number(meta.iteration ?? 0)}">
      <h2>Team Plan</h2>
      <p class="price">$29<span>/mo</span></p>
      <p class="summary">Shared workspaces, deterministic checks, and reproducible audit history.</p>
      <button type="button" class="cta"${ariaAttr}>Start free trial</button>
    </main>
  </body>
</html>
`;
}

export function buildCompareHtml({ baselineFile, latestFile, latestIteration, summary }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>UI Visual Parity Comparison (360px Mobile Viewport)</title>
    <style>
      body {
        margin: 0;
        padding: 24px;
        background: #f1f5f9;
        color: #0f172a;
        font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
      }
      h1 {
        margin: 0 0 8px;
        font-size: 20px;
      }
      .meta {
        margin: 0 0 20px;
        color: #475569;
        font-size: 14px;
      }
      .grid {
        display: flex;
        flex-wrap: wrap;
        gap: 24px;
        align-items: flex-start;
      }
      .pane {
        background: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 12px;
        padding: 16px;
      }
      .pane h2 {
        margin: 0 0 12px;
        font-size: 15px;
      }
      .viewport-frame {
        width: 360px;
        height: 300px;
        border: 2px dashed #64748b;
        border-radius: 8px;
        overflow: auto;
        background: #f8fafc;
      }
      iframe {
        width: 360px;
        height: 296px;
        border: 0;
        display: block;
      }
    </style>
  </head>
  <body>
    <h1>Pricing Card — Baseline vs. Iteration ${Number(latestIteration)}</h1>
    <p class="meta">Each frame renders at an exact 360px mobile viewport width. Dashed border marks horizontal overflow limits. ${escapeHtml(summary || "")}</p>
    <div class="grid">
      <section class="pane">
        <h2>Baseline (${escapeHtml(baselineFile)})</h2>
        <div class="viewport-frame">
          <iframe src="./${escapeHtml(baselineFile)}" title="Baseline pricing card"></iframe>
        </div>
      </section>
      <section class="pane">
        <h2>Latest (${escapeHtml(latestFile)})</h2>
        <div class="viewport-frame">
          <iframe src="./${escapeHtml(latestFile)}" title="Latest pricing card"></iframe>
        </div>
      </section>
    </div>
  </body>
</html>
`;
}

export function renderCardArtifacts({ workDir, iteration, params, summary }) {
  const outDir = join(workDir, "out");
  mkdirSync(outDir, { recursive: true });
  const tag = iteration > 0 ? `iter_${iteration}` : "standalone";
  const cardFile = `${tag}_pricing-card.html`;
  const cardPath = join(outDir, cardFile);

  const html = buildCardHtml(params, {
    iteration,
    label: iteration > 0 ? `Iteration ${iteration}` : "Standalone",
  });
  writeFileSync(cardPath, html, "utf8");

  const baselineFile = existsSync(join(outDir, "iter_1_pricing-card.html"))
    ? "iter_1_pricing-card.html"
    : cardFile;
  const comparePath = join(outDir, "compare.html");
  writeFileSync(
    comparePath,
    buildCompareHtml({
      baselineFile,
      latestFile: cardFile,
      latestIteration: iteration,
      summary,
    }),
    "utf8",
  );

  return { cardPath, comparePath, cardFile };
}

// Allow CLI execution directly
if (process.argv[1] && basename(process.argv[1]) === basename(fileURLToPath(import.meta.url))) {
  const configPath = process.env.RSI_CANDIDATE_CONFIG;
  const rawEnvelope =
    configPath && existsSync(configPath)
      ? JSON.parse(readFileSync(configPath, "utf8"))
      : {};
  const params = rawEnvelope.params ?? rawEnvelope;
  const iteration = Number(rawEnvelope.iteration ?? process.env.RSI_ITERATION ?? 0);
  const res = renderCardArtifacts({
    workDir: EXAMPLE_DIR,
    iteration,
    params,
  });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
}
