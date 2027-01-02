import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createImage, readPng, writePng } from "./png_codec.mjs";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

const ASEPRITE_BIN = existsSync("/opt/homebrew/bin/aseprite")
  ? "/opt/homebrew/bin/aseprite"
  : "aseprite";
const FFMPEG_BIN = existsSync("/opt/homebrew/bin/ffmpeg")
  ? "/opt/homebrew/bin/ffmpeg"
  : "ffmpeg";

const FRAME_W = 96;
const FRAME_H = 96;
const FRAME_COUNT = 8;
const EXPECTED_SHEET_W = FRAME_W * FRAME_COUNT; // 768
const EXPECTED_SHEET_H = FRAME_H; // 96
const FRAME_PIXELS = FRAME_W * FRAME_H; // 9216

const MAX_PALETTE_COLORS = 32;
const MIN_MARGIN_X = 3;
const MAX_MARGIN_X = 92;
const MIN_MARGIN_Y = 3;
const MAX_MARGIN_Y = 92;
const MIN_MEAN_DIFF = 0.012;
const MAX_LOOP_RATIO = 2.5;

const FIRE_ZONE = { x0: 24, x1: 72, y0: 14, y1: 58 };
const UPPER_ANIM_ZONE = { x0: 28, x1: 68, y0: 4, y1: 52 };
const MID_ANIM_ZONE = { x0: 10, x1: 86, y0: 28, y1: 68 };
const LOWER_ANIM_ZONE = { x0: 12, x1: 84, y0: 58, y1: 92 };

// Crisp 3x5 pixel bitmap font for contact-sheet frame indices 0..7
const DIGITS_3X5 = [
  ["111", "101", "101", "101", "111"], // 0
  ["010", "110", "010", "010", "111"], // 1
  ["111", "001", "111", "100", "111"], // 2
  ["111", "001", "111", "001", "111"], // 3
  ["101", "101", "111", "001", "001"], // 4
  ["111", "100", "111", "001", "111"], // 5
  ["111", "100", "111", "101", "111"], // 6
  ["111", "001", "001", "010", "010"], // 7
];

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round2(v) {
  return Number.isFinite(v) ? Number(v.toFixed(2)) : 0;
}

function round4(v) {
  return Number.isFinite(v) ? Number(v.toFixed(4)) : 0;
}

function luma(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function mean(arr) {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (const v of arr) sum += v;
  return sum / arr.length;
}

function stdDev(arr, avg) {
  if (arr.length === 0) return 0;
  let acc = 0;
  for (const v of arr) {
    const d = v - avg;
    acc += d * d;
  }
  return Math.sqrt(acc / arr.length);
}

function pxIdx(frame, x, y) {
  return (y * EXPECTED_SHEET_W + frame * FRAME_W + x) * 4;
}

function getRgba(sheet, frame, x, y) {
  const i = pxIdx(frame, x, y);
  return [sheet.data[i], sheet.data[i + 1], sheet.data[i + 2], sheet.data[i + 3]];
}

function pixelsDiffer(a, b, tol = 12) {
  return (
    Math.abs(a[0] - b[0]) +
    Math.abs(a[1] - b[1]) +
    Math.abs(a[2] - b[2]) +
    Math.abs(a[3] - b[3]) >
    tol
  );
}

function detectSolidCornerBg(sheet, frame) {
  const samples = [
    getRgba(sheet, frame, 0, 0),
    getRgba(sheet, frame, FRAME_W - 1, 0),
    getRgba(sheet, frame, 0, 1),
    getRgba(sheet, frame, FRAME_W - 1, 1),
    getRgba(sheet, frame, 0, FRAME_H - 1),
    getRgba(sheet, frame, FRAME_W - 1, FRAME_H - 1),
  ];
  for (const s of samples) {
    if (s[3] < 200) return null;
  }
  const ref = samples[0];
  for (let i = 1; i < samples.length; i++) {
    const dist =
      Math.abs(samples[i][0] - ref[0]) +
      Math.abs(samples[i][1] - ref[1]) +
      Math.abs(samples[i][2] - ref[2]);
    if (dist > 12) return null;
  }
  return ref;
}

function isForeground(rgba, cornerBg) {
  if (rgba[3] <= 16) return false;
  if (!cornerBg) return true;
  const dist =
    Math.abs(rgba[0] - cornerBg[0]) +
    Math.abs(rgba[1] - cornerBg[1]) +
    Math.abs(rgba[2] - cornerBg[2]);
  return dist > 18;
}

function isWarmColor(r, g, b) {
  return r >= 145 && r - b >= 45 && r >= g - 15;
}

function isCoolColor(r, g, b) {
  return b >= r + 10 || (b >= 60 && b >= g && b >= r);
}

function buildContactSheet(sheet, outPath, latestPath) {
  const cols = 4;
  const rows = 2;
  const scale = 4;
  const cellW = FRAME_W * scale; // 384
  const cellH = FRAME_H * scale; // 384
  const outW = cols * cellW; // 1536
  const outH = rows * cellH; // 768

  const img = createImage(outW, outH, 24, 29, 42, 255);

  for (let f = 0; f < FRAME_COUNT; f++) {
    const col = f % cols;
    const row = Math.floor(f / cols);
    const ox = col * cellW;
    const oy = row * cellH;

    for (let sy = 0; sy < FRAME_H; sy++) {
      for (let sx = 0; sx < FRAME_W; sx++) {
        const [r, g, b, a] = getRgba(sheet, f, sx, sy);
        const alpha = a / 255;

        for (let dy = 0; dy < scale; dy++) {
          const py = oy + sy * scale + dy;
          for (let dx = 0; dx < scale; dx++) {
            const px = ox + sx * scale + dx;
            // Clean dark-night slate checkerboard
            const checker = (((px >> 4) + (py >> 4)) & 1) === 0;
            const br = checker ? 26 : 36;
            const bg = checker ? 31 : 43;
            const bb = checker ? 45 : 60;
            const idx = (py * outW + px) * 4;
            img.data[idx] = Math.round(r * alpha + br * (1 - alpha));
            img.data[idx + 1] = Math.round(g * alpha + bg * (1 - alpha));
            img.data[idx + 2] = Math.round(b * alpha + bb * (1 - alpha));
            img.data[idx + 3] = 255;
          }
        }
      }
    }

    // Crisp frame label badge (0..7) in top-left corner of cell
    const glyph = DIGITS_3X5[f];
    if (glyph) {
      for (let by = 0; by < 22; by++) {
        for (let bx = 0; bx < 16; bx++) {
          const idx = ((oy + 6 + by) * outW + (ox + 6 + bx)) * 4;
          img.data[idx] = 12;
          img.data[idx + 1] = 15;
          img.data[idx + 2] = 24;
          img.data[idx + 3] = 255;
        }
      }
      // Subtle warm-tinted border accent around badge
      for (let bx = 0; bx < 16; bx++) {
        const topIdx = ((oy + 6) * outW + (ox + 6 + bx)) * 4;
        const botIdx = ((oy + 27) * outW + (ox + 6 + bx)) * 4;
        img.data[topIdx] = 56; img.data[topIdx + 1] = 66; img.data[topIdx + 2] = 92;
        img.data[botIdx] = 56; img.data[botIdx + 1] = 66; img.data[botIdx + 2] = 92;
      }
      for (let by = 0; by < 22; by++) {
        const lIdx = ((oy + 6 + by) * outW + (ox + 6)) * 4;
        const rIdx = ((oy + 6 + by) * outW + (ox + 21)) * 4;
        img.data[lIdx] = 56; img.data[lIdx + 1] = 66; img.data[lIdx + 2] = 92;
        img.data[rIdx] = 56; img.data[rIdx + 1] = 66; img.data[rIdx + 2] = 92;
      }
      for (let gy = 0; gy < 5; gy++) {
        for (let gx = 0; gx < 3; gx++) {
          if (glyph[gy][gx] !== "1") continue;
          for (let sy = 0; sy < 3; sy++) {
            for (let sx = 0; sx < 3; sx++) {
              const px = ox + 10 + gx * 3 + sx;
              const py = oy + 10 + gy * 3 + sy;
              const idx = (py * outW + px) * 4;
              img.data[idx] = 238;
              img.data[idx + 1] = 236;
              img.data[idx + 2] = 224;
              img.data[idx + 3] = 255;
            }
          }
        }
      }
    }
  }

  // Crisp 1px dark grid dividers and outer border
  const setDark = (x, y) => {
    const idx = (y * outW + x) * 4;
    img.data[idx] = 10;
    img.data[idx + 1] = 13;
    img.data[idx + 2] = 20;
    img.data[idx + 3] = 255;
  };
  for (let x = 0; x < outW; x++) {
    setDark(x, 0);
    setDark(x, cellH - 1);
    setDark(x, outH - 1);
  }
  for (let y = 0; y < outH; y++) {
    setDark(0, y);
    for (let c = 1; c < cols; c++) setDark(c * cellW - 1, y);
    setDark(outW - 1, y);
  }

  writePng(outPath, outW, outH, img.data);
  copyFileSync(outPath, latestPath);
}

function renderUpscaledGif(srcGif, outPath, latestPath) {
  if (!existsSync(srcGif)) return { ok: false, detail: `missing ${srcGif}` };
  const res = spawnSync(
    FFMPEG_BIN,
    [
      "-y",
      "-loglevel",
      "error",
      "-i",
      srcGif,
      "-filter_complex",
      "[0:v]scale=384:384:flags=neighbor,split[a][b];[a]palettegen=reserve_transparent=1:stats_mode=full[p];[b][p]paletteuse=dither=none",
      outPath,
    ],
    { encoding: "utf8", timeout: 20_000 },
  );
  if (res.error || res.status !== 0 || !existsSync(outPath)) {
    const msg = res.error?.message || res.stderr?.trim() || `exit ${res.status}`;
    return { ok: false, detail: msg };
  }
  copyFileSync(outPath, latestPath);
  return { ok: true, detail: `wrote ${outPath}` };
}

function zoneMotionStats(sheet, zone) {
  const zoneW = zone.x1 - zone.x0 + 1;
  const zoneH = zone.y1 - zone.y0 + 1;
  const zonePx = zoneW * zoneH;
  const diffs = [];
  const hashes = new Set();

  for (let f = 0; f < FRAME_COUNT; f++) {
    let sig = "";
    const next = (f + 1) % FRAME_COUNT;
    let changed = 0;
    for (let y = zone.y0; y <= zone.y1; y++) {
      for (let x = zone.x0; x <= zone.x1; x++) {
        const a = getRgba(sheet, f, x, y);
        const b = getRgba(sheet, next, x, y);
        sig += `${a[0]},${a[1]},${a[2]},${a[3]};`;
        if (pixelsDiffer(a, b)) changed++;
      }
    }
    hashes.add(sig);
    diffs.push(changed / zonePx);
  }

  return {
    avgDiff: mean(diffs),
    uniqueFrames: hashes.size,
  };
}

function analyzeComponents(mask) {
  const visited = new Uint8Array(FRAME_PIXELS);
  let components = 0;
  let largestSize = 0;
  let totalPx = 0;
  let orphans = 0;
  const stack = [];

  for (let y = 0; y < FRAME_H; y++) {
    for (let x = 0; x < FRAME_W; x++) {
      const start = y * FRAME_W + x;
      if (!mask[start]) continue;
      totalPx++;
      if (visited[start]) continue;
      components++;
      let size = 0;
      visited[start] = 1;
      stack.push(start);
      while (stack.length > 0) {
        const cur = stack.pop();
        size++;
        const cy = Math.floor(cur / FRAME_W);
        const cx = cur % FRAME_W;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= FRAME_H) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx < 0 || nx >= FRAME_W) continue;
            const ni = ny * FRAME_W + nx;
            if (mask[ni] && !visited[ni]) {
              visited[ni] = 1;
              stack.push(ni);
            }
          }
        }
      }
      if (size > largestSize) largestSize = size;
      if (size === 1) orphans++;
    }
  }
  const cohesion = totalPx > 0 ? largestSize / totalPx : 0;
  return { components, largestSize, totalPx, orphans, cohesion };
}

function emitFailureReport(reason, detail) {
  const report = {
    compositeScore: 0,
    metrics: {
      palette_colors: 0,
      mean_frame_diff: 0,
      loop_wrap_diff: 0,
      loop_wrap_ratio: 0,
      diff_cv: 0,
      isometric_depth_and_silhouette: 0,
      warm_fire_vs_cool_night_lighting: 0,
      shading_and_palette_richness: 0,
      outline_and_craft_clarity: 0,
      living_animation_and_loop: 0,
    },
    guardrails: [
      {
        name: "aseprite_export_ok",
        passed: false,
        nonCircular: true,
        value: false,
        threshold: true,
        detail: `${reason}: ${detail}`,
      },
      {
        name: "palette_discipline",
        passed: false,
        nonCircular: true,
        value: 0,
        threshold: `<= ${MAX_PALETTE_COLORS}`,
        detail: "Skipped because sprite sheet export failed.",
      },
      {
        name: "frame_margins_clean",
        passed: false,
        nonCircular: true,
        value: false,
        threshold: true,
        detail: "Skipped because sprite sheet export failed.",
      },
      {
        name: "non_static_animation",
        passed: false,
        nonCircular: true,
        value: 0,
        threshold: `>= ${MIN_MEAN_DIFF}`,
        detail: "Skipped because sprite sheet export failed.",
      },
      {
        name: "loop_continuity",
        passed: false,
        nonCircular: true,
        value: 0,
        threshold: `<= ${MAX_LOOP_RATIO}x mean_diff`,
        detail: "Skipped because sprite sheet export failed.",
      },
    ],
    bottlenecks: [
      {
        name: "aseprite_export_ok",
        loopType: "OUTER_LOOP_GENERATION",
        severity: "critical",
        impact: 100,
        faultUnits: ["draw_diorama.lua"],
        diagnosis: `${reason}: ${detail}`,
        prescription:
          "Fix draw_diorama.lua so Aseprite exports out/diorama.aseprite, 768x96 out/sheet.png, and out/diorama_1x.gif cleanly.",
      },
    ],
    graderVersion: "1.0.0",
    summary: `EXPORT FAILED: ${reason}`,
    timestamp: new Date().toISOString(),
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

function main() {
  const outDir = join(WORK_ROOT, "out");
  mkdirSync(outDir, { recursive: true });
  const iterTag = String(process.env.RSI_ITERATION ?? "0").replace(
    /[^a-zA-Z0-9_-]/g,
    "",
  );

  const scriptPath = join(CHALLENGE_DIR, "draw_diorama.lua");
  if (!existsSync(scriptPath)) {
    emitFailureReport("draw_diorama.lua missing", scriptPath);
    return;
  }

  const aseRes = spawnSync(ASEPRITE_BIN, ["-b", "--script", scriptPath], {
    cwd: CHALLENGE_DIR,
    env: { ...process.env, DIORAMA_OUT_DIR: outDir },
    encoding: "utf8",
    timeout: 30_000,
  });

  if (aseRes.error || aseRes.status !== 0) {
    const errText =
      aseRes.error?.message ||
      aseRes.stderr?.trim() ||
      aseRes.stdout?.trim() ||
      `exit code ${aseRes.status}`;
    emitFailureReport("Aseprite execution failed", errText);
    return;
  }

  const asePath = join(outDir, "diorama.aseprite");
  const sheetPath = join(outDir, "sheet.png");
  const gif1xPath = join(outDir, "diorama_1x.gif");

  const aseValid = existsSync(asePath) && statSync(asePath).size > 0;
  let sheet = null;
  let sheetError = "";
  if (existsSync(sheetPath)) {
    try {
      sheet = readPng(sheetPath);
    } catch (err) {
      sheetError = err instanceof Error ? err.message : String(err);
    }
  } else {
    sheetError = "out/sheet.png not found";
  }

  const sheetValid =
    sheet !== null &&
    sheet.width === EXPECTED_SHEET_W &&
    sheet.height === EXPECTED_SHEET_H;

  if (!aseValid || !sheetValid) {
    const detail = !aseValid
      ? "out/diorama.aseprite missing or empty"
      : sheetError ||
        `expected ${EXPECTED_SHEET_W}x${EXPECTED_SHEET_H}, got ${sheet?.width}x${sheet?.height}`;
    emitFailureReport("Invalid Aseprite outputs", detail);
    return;
  }

  // Generate inspection artifacts: 4x2 contact sheet PNG (1536x768) + 4x upscaled animated GIF (384x384)
  const iterContactPath = join(outDir, `iter_${iterTag}_contact.png`);
  const latestContactPath = join(outDir, "latest_contact.png");
  buildContactSheet(sheet, iterContactPath, latestContactPath);

  const iterGifPath = join(outDir, `iter_${iterTag}_diorama.gif`);
  const latestGifPath = join(outDir, "latest_diorama.gif");
  const gifResult = renderUpscaledGif(gif1xPath, iterGifPath, latestGifPath);

  // Palette & tonal metrics across all 8 frames
  const uniqueColors = new Set();
  const lumaBuckets = new Set();
  const shadowColors = new Set();
  const midColors = new Set();
  const hiColors = new Set();
  let warmHuePresent = false;
  let coolHuePresent = false;
  let darkInkPresent = false;
  let lushOrBrightPresent = false;

  // Bounds & per-frame analysis accumulators
  let minXAll = FRAME_W;
  let maxXAll = -1;
  let minYAll = FRAME_H;
  let maxYAll = -1;

  const depthScores = [];
  const lightingScores = [];
  const outlineRatios = [];
  const clusterRatios = [];
  const cohesionScores = [];
  const orphanCounts = [];
  const componentCounts = [];
  const spanYs = [];
  const warmPxCounts = [];
  const coolPxCounts = [];
  const fgPxCounts = [];

  for (let f = 0; f < FRAME_COUNT; f++) {
    const cornerBg = detectSolidCornerBg(sheet, f);
    const mask = new Uint8Array(FRAME_PIXELS);

    let fgPx = 0;
    let sumX = 0;
    let fMinX = FRAME_W;
    let fMaxX = -1;
    let fMinY = FRAME_H;
    let fMaxY = -1;

    // Vertical strata tracking (upper canopy/fire/smoke, mid deck/cliff, lower roots/waterfall)
    let upperPx = 0;
    let midPx = 0;
    let lowerPx = 0;
    const upperColors = new Set();
    const midColorsStratum = new Set();
    const lowerColors = new Set();

    // Lighting tracking
    let fireWarmPx = 0;
    const fireWarmColors = new Set();
    let warmLumaSum = 0;
    let coolTerrainPx = 0;
    const coolColors = new Set();
    let coolLumaSum = 0;

    for (let y = 0; y < FRAME_H; y++) {
      for (let x = 0; x < FRAME_W; x++) {
        const rgba = getRgba(sheet, f, x, y);
        const [r, g, b, a] = rgba;

        if (a > 0) {
          const colorKey = `${r},${g},${b},${a}`;
          uniqueColors.add(colorKey);
          const lum = luma(r, g, b);
          lumaBuckets.add(Math.floor(lum / 24));
          if (lum < 75) shadowColors.add(colorKey);
          else if (lum < 175) midColors.add(colorKey);
          else hiColors.add(colorKey);

          if (isWarmColor(r, g, b)) warmHuePresent = true;
          if (isCoolColor(r, g, b)) coolHuePresent = true;
          if (lum < 55) darkInkPresent = true;
          if (g > r + 15 || lum >= 195) lushOrBrightPresent = true;
        }

        if (!isForeground(rgba, cornerBg)) continue;
        mask[y * FRAME_W + x] = 1;
        fgPx++;
        sumX += x;

        if (x < minXAll) minXAll = x;
        if (x > maxXAll) maxXAll = x;
        if (y < minYAll) minYAll = y;
        if (y > maxYAll) maxYAll = y;
        if (x < fMinX) fMinX = x;
        if (x > fMaxX) fMaxX = x;
        if (y < fMinY) fMinY = y;
        if (y > fMaxY) fMaxY = y;

        const rgbKey = `${r},${g},${b}`;
        if (y <= 34) {
          upperPx++;
          upperColors.add(rgbKey);
        }
        if (y >= 32 && y <= 64) {
          midPx++;
          midColorsStratum.add(rgbKey);
        }
        if (y >= 64) {
          lowerPx++;
          lowerColors.add(rgbKey);
        }

        if (
          x >= FIRE_ZONE.x0 &&
          x <= FIRE_ZONE.x1 &&
          y >= FIRE_ZONE.y0 &&
          y <= FIRE_ZONE.y1 &&
          isWarmColor(r, g, b)
        ) {
          fireWarmPx++;
          fireWarmColors.add(rgbKey);
          warmLumaSum += luma(r, g, b);
        } else if (isCoolColor(r, g, b)) {
          coolTerrainPx++;
          coolColors.add(rgbKey);
          coolLumaSum += luma(r, g, b);
        }
      }
    }

    fgPxCounts.push(fgPx);
    warmPxCounts.push(fireWarmPx);
    coolPxCounts.push(coolTerrainPx);

    const centroidX = fgPx > 0 ? sumX / fgPx : 0;
    const spanX = fMaxX >= fMinX ? fMaxX - fMinX + 1 : 0;
    const spanY = fMaxY >= fMinY ? fMaxY - fMinY + 1 : 0;
    spanYs.push(spanY);

    // Axis 1 per-frame: isometric_depth_and_silhouette (0..20)
    // - Centering & footprint (0..5)
    const centerDist = Math.abs(centroidX - (FRAME_W - 1) / 2);
    const centerSub = clamp(1 - centerDist / 16, 0, 1) * 2.5;
    let fillSub = 0;
    if (fgPx > 0) {
      if (fgPx < 1800) {
        fillSub = (fgPx / 1800) * 2.5;
      } else if (fgPx <= 5200) {
        fillSub = 2.5;
      } else {
        fillSub = clamp(2.5 - ((fgPx - 5200) / 3000) * 2.0, 0.5, 2.5);
      }
    }
    const footprintSub = centerSub + fillSub;

    // - Vertical depth & 3-stratum layering (0..8)
    const spanYSub = clamp((spanY - 24) / 40, 0, 1) * 3.0;
    const spanXSub =
      spanX >= 48 && spanX <= 84
        ? 1.0
        : spanX < 48
          ? clamp(spanX / 48, 0, 1)
          : clamp(1 - (spanX - 84) / 14, 0.3, 1);
    const upperSub = clamp(upperPx / 140, 0, 1) * 1.5;
    const midSub = clamp(midPx / 650, 0, 1) * 1.0;
    const lowerSub = clamp(lowerPx / 220, 0, 1) * 1.5;
    const layerSub = spanYSub + spanXSub + upperSub + midSub + lowerSub;

    // - Material/tone depth across strata + low orphan noise (0..7)
    const stratumVarietySub =
      clamp((upperColors.size - 1) / 3, 0, 1) * 1.75 +
      clamp((midColorsStratum.size - 2) / 5, 0, 1) * 1.75 +
      clamp((lowerColors.size - 1) / 3, 0, 1) * 1.5;
    const compStats = analyzeComponents(mask);
    componentCounts.push(compStats.components);
    orphanCounts.push(compStats.orphans);
    cohesionScores.push(compStats.cohesion);
    // Allow up to ~12 tiny floating embers/sparks/stars before penalizing orphan noise
    const orphanNoiseSub =
      compStats.orphans <= 12
        ? 2.0
        : clamp(2.0 - (compStats.orphans - 12) * 0.12, 0, 2.0);
    depthScores.push(footprintSub + layerSub + stratumVarietySub + orphanNoiseSub);

    // Axis 2 per-frame: warm_fire_vs_cool_night_lighting (0..20)
    let warmAreaSub = 0;
    if (fireWarmPx <= 0) {
      warmAreaSub = 0;
    } else if (fireWarmPx < 80) {
      warmAreaSub = (fireWarmPx / 80) * 4.0;
    } else if (fireWarmPx <= 700) {
      warmAreaSub = 4.0;
    } else {
      warmAreaSub = clamp(4.0 - (fireWarmPx - 700) / 800, 1.5, 4.0);
    }
    const warmRampSub = clamp((fireWarmColors.size - 1) / 3, 0, 1) * 4.0;

    let coolAreaSub = 0;
    if (coolTerrainPx <= 0) {
      coolAreaSub = 0;
    } else if (coolTerrainPx < 240) {
      coolAreaSub = (coolTerrainPx / 240) * 4.0;
    } else if (coolTerrainPx <= 2800) {
      coolAreaSub = 4.0;
    } else {
      coolAreaSub = clamp(4.0 - (coolTerrainPx - 2800) / 2000, 1.5, 4.0);
    }
    const coolRampSub = clamp((coolColors.size - 1) / 3, 0, 1) * 4.0;

    let contrastSub = 0;
    if (fireWarmPx > 0 && coolTerrainPx > 0) {
      const avgWarmLum = warmLumaSum / fireWarmPx;
      const avgCoolLum = coolLumaSum / coolTerrainPx;
      const lumGap = avgWarmLum - avgCoolLum;
      const balanceBonus = clamp(Math.min(fireWarmPx / 45, coolTerrainPx / 160), 0, 1);
      contrastSub =
        balanceBonus * 2.0 + clamp((lumGap + 10) / 60, 0, 1) * 2.0;
    }
    lightingScores.push(warmAreaSub + warmRampSub + coolAreaSub + coolRampSub + contrastSub);

    // Axis 4 per-frame: outline_and_craft_clarity
    let boundaryTotal = 0;
    let boundaryDark = 0;
    let clusteredPx = 0;
    for (let y = 0; y < FRAME_H; y++) {
      for (let x = 0; x < FRAME_W; x++) {
        const idx = y * FRAME_W + x;
        if (!mask[idx]) continue;
        const [r, g, b] = getRgba(sheet, f, x, y);

        const left = x > 0 ? mask[y * FRAME_W + (x - 1)] : 0;
        const right = x + 1 < FRAME_W ? mask[y * FRAME_W + (x + 1)] : 0;
        const up = y > 0 ? mask[(y - 1) * FRAME_W + x] : 0;
        const down = y + 1 < FRAME_H ? mask[(y + 1) * FRAME_W + x] : 0;
        if (!(left && right && up && down)) {
          boundaryTotal++;
          if (luma(r, g, b) <= 88) boundaryDark++;
        }

        // Check same-color 4-neighbor for clean pixel clusters
        let sameN = 0;
        if (left) {
          const n = getRgba(sheet, f, x - 1, y);
          if (n[0] === r && n[1] === g && n[2] === b) sameN++;
        }
        if (right) {
          const n = getRgba(sheet, f, x + 1, y);
          if (n[0] === r && n[1] === g && n[2] === b) sameN++;
        }
        if (up) {
          const n = getRgba(sheet, f, x, y - 1);
          if (n[0] === r && n[1] === g && n[2] === b) sameN++;
        }
        if (down) {
          const n = getRgba(sheet, f, x, y + 1);
          if (n[0] === r && n[1] === g && n[2] === b) sameN++;
        }
        if (sameN >= 1) clusteredPx++;
      }
    }
    outlineRatios.push(boundaryTotal > 0 ? boundaryDark / boundaryTotal : 0);
    clusterRatios.push(fgPx > 0 ? clusteredPx / fgPx : 0);
  }

  // Consecutive frame diffs (0->1 .. 6->7) and loop wrap diff (7->0)
  const consecutiveDiffs = [];
  for (let f = 0; f < FRAME_COUNT - 1; f++) {
    let changed = 0;
    for (let y = 0; y < FRAME_H; y++) {
      for (let x = 0; x < FRAME_W; x++) {
        if (pixelsDiffer(getRgba(sheet, f, x, y), getRgba(sheet, f + 1, x, y))) {
          changed++;
        }
      }
    }
    consecutiveDiffs.push(changed / FRAME_PIXELS);
  }

  let wrapChanged = 0;
  for (let y = 0; y < FRAME_H; y++) {
    for (let x = 0; x < FRAME_W; x++) {
      if (pixelsDiffer(getRgba(sheet, FRAME_COUNT - 1, x, y), getRgba(sheet, 0, x, y))) {
        wrapChanged++;
      }
    }
  }
  const wrapDiff = wrapChanged / FRAME_PIXELS;
  const meanDiff = mean(consecutiveDiffs);
  const diffStd = stdDev(consecutiveDiffs, meanDiff);
  const diffCv = meanDiff > 0 ? diffStd / meanDiff : 0;
  const wrapRatio = meanDiff > 0 ? wrapDiff / meanDiff : 0;

  // Hard guardrails (all nonCircular: true)
  const paletteCount = uniqueColors.size;
  const paletteOk = paletteCount >= 1 && paletteCount <= MAX_PALETTE_COLORS;
  const marginsOk =
    maxXAll >= minXAll &&
    minXAll >= MIN_MARGIN_X &&
    maxXAll <= MAX_MARGIN_X &&
    minYAll >= MIN_MARGIN_Y &&
    maxYAll <= MAX_MARGIN_Y;
  const nonStaticOk = meanDiff >= MIN_MEAN_DIFF;
  const loopOk = meanDiff > 0 ? wrapDiff <= MAX_LOOP_RATIO * meanDiff : wrapDiff === 0;

  // Axis 1: isometric_depth_and_silhouette (0..20)
  const depthScore = clamp(mean(depthScores), 0, 20);

  // Axis 2: warm_fire_vs_cool_night_lighting (0..20)
  const lightingScore = clamp(mean(lightingScores), 0, 20);

  // Axis 3: shading_and_palette_richness (0..20) — sweet spot 12..26 colors
  let paletteSub;
  if (paletteCount <= 4) {
    paletteSub = clamp(paletteCount * 0.6, 0, 2.5);
  } else if (paletteCount < 12) {
    paletteSub = 2.5 + ((paletteCount - 4) / 8) * 7.5;
  } else if (paletteCount <= 26) {
    paletteSub = 10.0;
  } else if (paletteCount <= 32) {
    paletteSub = 10.0 - ((paletteCount - 26) / 6) * 2.5;
  } else {
    paletteSub = clamp(7.5 - (paletteCount - 32) * 0.25, 0, 7.5);
  }
  const bandSub =
    (clamp(shadowColors.size / 2, 0, 1) +
      clamp(midColors.size / 2, 0, 1) +
      clamp(hiColors.size / 2, 0, 1)) *
    1.5; // up to 4.5
  const bucketSub = clamp(lumaBuckets.size / 7, 0, 1) * 3.0; // up to 3.0
  const hueSub =
    ((warmHuePresent ? 1 : 0) +
      (coolHuePresent ? 1 : 0) +
      (darkInkPresent ? 1 : 0) +
      (lushOrBrightPresent ? 1 : 0)) *
    (2.5 / 4); // up to 2.5
  const shadingScore = clamp(paletteSub + bandSub + bucketSub + hueSub, 0, 20);

  // Axis 4: outline_and_craft_clarity (0..20)
  const avgOutlineRatio = mean(outlineRatios);
  const avgClusterRatio = mean(clusterRatios);
  const avgCohesion = mean(cohesionScores);
  const avgOrphans = mean(orphanCounts);
  const avgComponents = mean(componentCounts);

  const outlineSub = clamp(avgOutlineRatio / 0.68, 0, 1) * 12;
  const clusterSub = clamp((avgClusterRatio - 0.5) / 0.42, 0, 1) * 5;
  const cohesionSub = clamp((avgCohesion - 0.55) / 0.35, 0, 1) * 3;
  const outlineScore = clamp(outlineSub + clusterSub + cohesionSub, 0, 20);

  // Axis 5: living_animation_and_loop (0..20) — 1.5%..15% diff, low CV, smooth wrap
  const upperAnim = zoneMotionStats(sheet, UPPER_ANIM_ZONE);
  const midAnim = zoneMotionStats(sheet, MID_ANIM_ZONE);
  const lowerAnim = zoneMotionStats(sheet, LOWER_ANIM_ZONE);
  const activeZones = [upperAnim, midAnim, lowerAnim].filter(
    (z) => z.uniqueFrames >= 4 && z.avgDiff >= 0.005,
  ).length;

  let motionSub = 0;
  if (meanDiff <= 0.002) {
    motionSub = 0;
  } else if (meanDiff < 0.015) {
    motionSub = clamp((meanDiff - 0.002) / (0.015 - 0.002), 0, 1) * 4.0;
  } else if (meanDiff < 0.03) {
    motionSub = 4.0 + clamp((meanDiff - 0.015) / (0.03 - 0.015), 0, 1) * 4.0;
  } else if (meanDiff <= 0.15) {
    motionSub = 8.0;
  } else {
    motionSub = clamp(8.0 - ((meanDiff - 0.15) / 0.25) * 6.0, 1.0, 8.0);
  }

  let pacingSub = 0;
  if (meanDiff > 0) {
    pacingSub =
      diffCv <= 0.45 ? 5.0 : clamp(5.0 * (1 - (diffCv - 0.45) / 1.0), 0, 5.0);
  }

  let wrapSub = 0;
  if (meanDiff > 0) {
    if (wrapRatio >= 0.5 && wrapRatio <= 1.5) {
      wrapSub = 4.0;
    } else if (wrapRatio < 0.5) {
      wrapSub = clamp((wrapRatio / 0.5) * 4.0, 0, 4.0);
    } else {
      wrapSub = clamp(4.0 * (1 - (wrapRatio - 1.5) / 1.5), 0, 4.0);
    }
  }
  const zoneVarietySub = clamp(activeZones, 0, 3);
  const animationScore = clamp(
    motionSub + pacingSub + wrapSub + zoneVarietySub,
    0,
    20,
  );

  const compositeScore = round2(
    depthScore + lightingScore + shadingScore + outlineScore + animationScore,
  );

  const guardrails = [
    {
      name: "aseprite_export_ok",
      passed: true,
      nonCircular: true,
      value: true,
      threshold: true,
      detail: `diorama.aseprite (${statSync(asePath).size} bytes) and ${sheet.width}x${sheet.height} sheet.png decoded cleanly. upscaled_gif=${gifResult.ok ? "ok" : gifResult.detail}.`,
    },
    {
      name: "palette_discipline",
      passed: paletteOk,
      nonCircular: true,
      value: paletteCount,
      threshold: `<= ${MAX_PALETTE_COLORS}`,
      detail: `${paletteCount} unique non-transparent color(s) across 8 frames.`,
    },
    {
      name: "frame_margins_clean",
      passed: marginsOk,
      nonCircular: true,
      value: `x=[${minXAll}..${maxXAll}], y=[${minYAll}..${maxYAll}]`,
      threshold: `x in [${MIN_MARGIN_X}..${MAX_MARGIN_X}], y in [${MIN_MARGIN_Y}..${MAX_MARGIN_Y}]`,
      detail: marginsOk
        ? "Diorama stays cleanly inside frame margins across all 8 frames."
        : `Diorama touches/clips outer margin (x=[${minXAll}..${maxXAll}], y=[${minYAll}..${maxYAll}]).`,
    },
    {
      name: "non_static_animation",
      passed: nonStaticOk,
      nonCircular: true,
      value: round4(meanDiff),
      threshold: `>= ${MIN_MEAN_DIFF}`,
      detail: `Mean consecutive pixel diff ratio is ${(meanDiff * 100).toFixed(2)}%.`,
    },
    {
      name: "loop_continuity",
      passed: loopOk,
      nonCircular: true,
      value: round4(wrapDiff),
      threshold: `<= ${round4(MAX_LOOP_RATIO * meanDiff)}`,
      detail:
        meanDiff > 0
          ? `Wrap-around diff (7->0)=${(wrapDiff * 100).toFixed(2)}% (${wrapRatio.toFixed(2)}x mean consecutive diff).`
          : "Static sequence (wrap diff 0.00%).",
    },
  ];

  const bottlenecks = [];
  if (!paletteOk) {
    bottlenecks.push({
      name: "palette_discipline",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "high",
      score: paletteCount,
      impact: paletteCount - MAX_PALETTE_COLORS,
      faultUnits: ["draw_diorama.lua:palette"],
      diagnosis: `Used ${paletteCount} unique non-transparent colors (limit ${MAX_PALETTE_COLORS}).`,
      prescription:
        "Consolidate into a cohesive 14–24 color pixel-art palette with deliberate warm firelight and cool night ramps.",
    });
  }
  if (!marginsOk) {
    bottlenecks.push({
      name: "frame_margins_clean",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "high",
      impact: 10,
      faultUnits: ["draw_diorama.lua:layout"],
      diagnosis: `Foreground bounds x=[${minXAll}..${maxXAll}], y=[${minYAll}..${maxYAll}] violate safe margins [${MIN_MARGIN_X}..${MAX_MARGIN_X}].`,
      prescription:
        "Keep floating island, trees, rising smoke, sparks, waterfall tip, and bob animation inside x=[3..92], y=[3..92] across all 8 frames.",
    });
  }
  if (!nonStaticOk) {
    bottlenecks.push({
      name: "non_static_animation",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "critical",
      score: round4(meanDiff),
      impact: round2((MIN_MEAN_DIFF - meanDiff) * 1000),
      faultUnits: ["draw_diorama.lua:animation"],
      diagnosis: `Mean consecutive frame diff is only ${(meanDiff * 100).toFixed(2)}% (< ${(MIN_MEAN_DIFF * 100).toFixed(1)}% minimum).`,
      prescription:
        "Animate flickering campfire flames, rising smoke puffs, drifting embers, cascading waterfall droplets, swaying pines, and gentle floating island bob across all 8 frames.",
    });
  }
  if (!loopOk) {
    bottlenecks.push({
      name: "loop_continuity",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "high",
      score: round4(wrapDiff),
      impact: round2(wrapRatio),
      faultUnits: ["draw_diorama.lua:animation"],
      diagnosis: `Loop wrap (7->0) diff ${(wrapDiff * 100).toFixed(2)}% is ${wrapRatio.toFixed(2)}x mean consecutive diff (> ${MAX_LOOP_RATIO}x).`,
      prescription:
        "Drive every cyclic effect (bob, flames, smoke, sparks, waterfall scroll) with periodic 2*pi*(f-1)/8 phases so frame 7 flows seamlessly into frame 0.",
    });
  }

  if (depthScore < 17) {
    bottlenecks.push({
      name: "isometric_depth_and_silhouette",
      loopType: "OUTER_LOOP_GENERATION",
      severity: depthScore < 9 ? "high" : "medium",
      score: round2(depthScore),
      impact: round2(20 - depthScore),
      faultUnits: ["draw_diorama.lua:island"],
      diagnosis: `Mean spanY=${mean(spanYs).toFixed(1)}px, mean fgPx=${mean(fgPxCounts).toFixed(0)}, mean orphans=${avgOrphans.toFixed(1)}.`,
      prescription:
        "Sculpt a taller, layered floating island silhouette: pine trees and cozy tent/cabin above, wide isometric mossy deck, craggy faceted rock cliff in the middle, and tapered hanging roots plus cascading waterfall below.",
    });
  }
  if (lightingScore < 17) {
    bottlenecks.push({
      name: "warm_fire_vs_cool_night_lighting",
      loopType: "OUTER_LOOP_GENERATION",
      severity: lightingScore < 8 ? "high" : "medium",
      score: round2(lightingScore),
      impact: round2(20 - lightingScore),
      faultUnits: ["draw_diorama.lua:palette", "draw_diorama.lua:lighting"],
      diagnosis: `Mean center warm px=${mean(warmPxCounts).toFixed(1)}, cool terrain/water px=${mean(coolPxCounts).toFixed(1)}.`,
      prescription:
        "Pair a rich warm campfire ramp (pale yellow core, bright orange, deep ember, warm bounce on grass/tent/logs) with cool twilight/night blues, indigo rock shadows, and cyan waterfall highlights.",
    });
  }
  if (shadingScore < 17) {
    bottlenecks.push({
      name: "shading_and_palette_richness",
      loopType: "OUTER_LOOP_GENERATION",
      severity: shadingScore < 8 ? "high" : "medium",
      score: round2(shadingScore),
      impact: round2(20 - shadingScore),
      faultUnits: ["draw_diorama.lua:palette"],
      diagnosis: `Palette has ${paletteCount} colors (${shadowColors.size} shadow, ${midColors.size} mid, ${hiColors.size} highlight, ${lumaBuckets.size} luma buckets).`,
      prescription:
        "Expand into a harmonious 12–26 color palette with crisp shadow/mid/highlight ramps across grass, pines, tent, stone, fire, smoke, and waterfall.",
    });
  }
  if (outlineScore < 17) {
    bottlenecks.push({
      name: "outline_and_craft_clarity",
      loopType: "OUTER_LOOP_GENERATION",
      severity: outlineScore < 9 ? "high" : "medium",
      score: round2(outlineScore),
      impact: round2(20 - outlineScore),
      faultUnits: ["draw_diorama.lua:island", "draw_diorama.lua:props"],
      diagnosis: `Dark boundary ratio=${(avgOutlineRatio * 100).toFixed(1)}%, cluster ratio=${(avgClusterRatio * 100).toFixed(1)}%, cohesion=${(avgCohesion * 100).toFixed(1)}%, components=${avgComponents.toFixed(1)}.`,
      prescription:
        "Wrap the island, rocks, trees, and tent in a dark twilight ink outline (luma <= 88) and favor clean clustered pixel shapes over noisy single-pixel speckles.",
    });
  }
  if (animationScore < 17) {
    bottlenecks.push({
      name: "living_animation_and_loop",
      loopType: "OUTER_LOOP_GENERATION",
      severity: animationScore < 8 ? "high" : "medium",
      score: round2(animationScore),
      impact: round2(20 - animationScore),
      faultUnits: ["draw_diorama.lua:animation"],
      diagnosis: `meanDiff=${(meanDiff * 100).toFixed(2)}%, pacingCV=${diffCv.toFixed(2)}, wrapRatio=${wrapRatio.toFixed(2)}, activeZones=${activeZones}/3.`,
      prescription:
        "Target 1.5%–15% pixel change per transition with steady pacing (CV <= 0.45), smooth wrap-around (0.5x–1.5x), and living motion in fire/smoke, island/foliage, and waterfall/underside zones.",
    });
  }

  const report = {
    compositeScore,
    metrics: {
      palette_colors: paletteCount,
      mean_frame_diff: round4(meanDiff),
      loop_wrap_diff: round4(wrapDiff),
      loop_wrap_ratio: round2(wrapRatio),
      diff_cv: round2(diffCv),
      mean_fg_px: round2(mean(fgPxCounts)),
      mean_span_y: round2(mean(spanYs)),
      mean_warm_fire_px: round2(mean(warmPxCounts)),
      mean_cool_night_px: round2(mean(coolPxCounts)),
      mean_outline_ratio: round4(avgOutlineRatio),
      mean_cluster_ratio: round4(avgClusterRatio),
      mean_cohesion: round4(avgCohesion),
      mean_orphan_px: round2(avgOrphans),
      active_motion_zones: activeZones,
      upper_zone_diff: round4(upperAnim.avgDiff),
      mid_zone_diff: round4(midAnim.avgDiff),
      lower_zone_diff: round4(lowerAnim.avgDiff),
      isometric_depth_and_silhouette: round2(depthScore),
      warm_fire_vs_cool_night_lighting: round2(lightingScore),
      shading_and_palette_richness: round2(shadingScore),
      outline_and_craft_clarity: round2(outlineScore),
      living_animation_and_loop: round2(animationScore),
    },
    guardrails,
    bottlenecks,
    graderVersion: "1.0.0",
    summary: `score=${compositeScore.toFixed(2)}/100 (depth=${depthScore.toFixed(1)}, lighting=${lightingScore.toFixed(1)}, shading=${shadingScore.toFixed(1)}, outline=${outlineScore.toFixed(1)}, anim=${animationScore.toFixed(1)}) colors=${paletteCount} diff=${(meanDiff * 100).toFixed(2)}% wrap=${wrapRatio.toFixed(2)}x zones=${activeZones}/3.`,
    timestamp: new Date().toISOString(),
  };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main();
