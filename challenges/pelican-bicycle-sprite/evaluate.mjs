import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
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

const FRAME_W = 64;
const FRAME_H = 64;
const FRAME_COUNT = 8;
const EXPECTED_SHEET_W = FRAME_W * FRAME_COUNT; // 512
const EXPECTED_SHEET_H = FRAME_H; // 64
const FRAME_PIXELS = FRAME_W * FRAME_H; // 4096

const MAX_PALETTE_COLORS = 32;
const MIN_MARGIN_X = 2;
const MAX_MARGIN_X = 61;
const MIN_MARGIN_Y = 2;
const MIN_MEAN_DIFF = 0.015;
const MAX_LOOP_RATIO = 2.5;

const LEFT_WHEEL = { x0: 8, x1: 28, y0: 36, y1: 58 };
const RIGHT_WHEEL = { x0: 36, x1: 56, y0: 36, y1: 58 };

// Tiny 3x5 pixel bitmap font for contact-sheet frame indices 0..7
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

function buildContactSheet(sheet, outPath, latestPath) {
  const cols = 4;
  const rows = 2;
  const scale = 4;
  const cellW = FRAME_W * scale; // 256
  const cellH = FRAME_H * scale; // 256
  const outW = cols * cellW; // 1024
  const outH = rows * cellH; // 512

  const img = createImage(outW, outH, 42, 48, 58, 255);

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
            const checker = (((px >> 4) + (py >> 4)) & 1) === 0;
            const br = checker ? 124 : 143;
            const bg = checker ? 136 : 155;
            const bb = checker ? 153 : 173;
            const idx = (py * outW + px) * 4;
            img.data[idx] = Math.round(r * alpha + br * (1 - alpha));
            img.data[idx + 1] = Math.round(g * alpha + bg * (1 - alpha));
            img.data[idx + 2] = Math.round(b * alpha + bb * (1 - alpha));
            img.data[idx + 3] = 255;
          }
        }
      }
    }

    // Crisp frame label badge in top-left corner of cell
    const glyph = DIGITS_3X5[f];
    if (glyph) {
      for (let by = 0; by < 14; by++) {
        for (let bx = 0; bx < 10; bx++) {
          const idx = ((oy + 4 + by) * outW + (ox + 4 + bx)) * 4;
          img.data[idx] = 15;
          img.data[idx + 1] = 18;
          img.data[idx + 2] = 24;
          img.data[idx + 3] = 255;
        }
      }
      for (let gy = 0; gy < 5; gy++) {
        for (let gx = 0; gx < 3; gx++) {
          if (glyph[gy][gx] !== "1") continue;
          for (let sy = 0; sy < 2; sy++) {
            for (let sx = 0; sx < 2; sx++) {
              const px = ox + 6 + gx * 2 + sx;
              const py = oy + 6 + gy * 2 + sy;
              const idx = (py * outW + px) * 4;
              img.data[idx] = 228;
              img.data[idx + 1] = 234;
              img.data[idx + 2] = 242;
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
    img.data[idx] = 14;
    img.data[idx + 1] = 16;
    img.data[idx + 2] = 22;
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

function zoneMotionScore(sheet, zone) {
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

  const avgDiff = mean(diffs);
  const uniqueFrames = hashes.size;

  // Score peaks when wheel actively rotates across >= 4 distinct states.
  let diffFactor;
  if (avgDiff <= 0.002) {
    diffFactor = 0;
  } else if (avgDiff < 0.06) {
    diffFactor = clamp((avgDiff - 0.002) / (0.06 - 0.002), 0, 1);
  } else if (avgDiff <= 0.32) {
    diffFactor = 1;
  } else {
    diffFactor = clamp(1 - (avgDiff - 0.32) / 0.4, 0.25, 1);
  }
  const diversityFactor = 0.35 + 0.65 * clamp((uniqueFrames - 1) / 3, 0, 1);
  const score = diffFactor * diversityFactor;

  return {
    avgDiff,
    uniqueFrames,
    score,
  };
}

function countComponentsAndOrphans(mask) {
  const visited = new Uint8Array(FRAME_PIXELS);
  let components = 0;
  let orphans = 0;
  const stack = [];

  for (let y = 0; y < FRAME_H; y++) {
    for (let x = 0; x < FRAME_W; x++) {
      const start = y * FRAME_W + x;
      if (!mask[start] || visited[start]) continue;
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
      if (size === 1) orphans++;
    }
  }
  return { components, orphans };
}

function emitFailureReport(reason, detail) {
  const report = {
    compositeScore: 0,
    metrics: {
      palette_colors: 0,
      mean_frame_diff: 0,
      loop_wrap_diff: 0,
      loop_wrap_ratio: 0,
      left_wheel_diff: 0,
      right_wheel_diff: 0,
      wheel_rotation_motion: 0,
      pelican_anatomy_and_beak: 0,
      shading_and_palette_richness: 0,
      outline_and_silhouette_clarity: 0,
      animation_fluidity_and_loop: 0,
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
        faultUnits: ["draw_pelican.lua"],
        diagnosis: `${reason}: ${detail}`,
        prescription:
          "Fix draw_pelican.lua so Aseprite exports out/pelican.aseprite, 512x64 out/sheet.png, and out/pelican_1x.gif cleanly.",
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

  const scriptPath = join(CHALLENGE_DIR, "draw_pelican.lua");
  if (!existsSync(scriptPath)) {
    emitFailureReport("draw_pelican.lua missing", scriptPath);
    return;
  }

  const aseRes = spawnSync(ASEPRITE_BIN, ["-b", "--script", scriptPath], {
    cwd: CHALLENGE_DIR,
    env: { ...process.env, PELICAN_OUT_DIR: outDir },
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

  const asePath = join(outDir, "pelican.aseprite");
  const sheetPath = join(outDir, "sheet.png");
  const gif1xPath = join(outDir, "pelican_1x.gif");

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
      ? "out/pelican.aseprite missing or empty"
      : sheetError ||
        `expected ${EXPECTED_SHEET_W}x${EXPECTED_SHEET_H}, got ${sheet?.width}x${sheet?.height}`;
    emitFailureReport("Invalid Aseprite outputs", detail);
    return;
  }

  // Generate inspection artifacts: 4x2 contact sheet PNG + 6x upscaled animated GIF
  const iterContactPath = join(outDir, `iter_${iterTag}_contact.png`);
  const latestContactPath = join(outDir, "latest_contact.png");
  buildContactSheet(sheet, iterContactPath, latestContactPath);

  const iterGifPath = join(outDir, `iter_${iterTag}_pelican.gif`);
  const latestGifPath = join(outDir, "latest_pelican.gif");
  const gifResult = renderUpscaledGif(gif1xPath, iterGifPath, latestGifPath);

  // Palette & tonal distribution across all 8 frames
  const uniqueColors = new Set();
  const lumaBuckets = new Set();
  const shadowColors = new Set();
  const midColors = new Set();
  const hiColors = new Set();
  let warmHuePresent = false;
  let coolOrNeutralPresent = false;
  let darkInkPresent = false;

  // Per-frame subject & anatomy tracking
  let minXAll = FRAME_W;
  let maxXAll = -1;
  let minYAll = FRAME_H;
  const anatomyScores = [];
  const beakCounts = [];
  const plumageCounts = [];
  const contrastCounts = [];
  const upperOutlineRatios = [];
  const lowerOutlineRatios = [];
  const outlineRatios = [];
  const orphanCounts = [];
  const componentCounts = [];

  for (let f = 0; f < FRAME_COUNT; f++) {
    const cornerBg = detectSolidCornerBg(sheet, f);
    const mask = new Uint8Array(FRAME_PIXELS);
    let beakPx = 0;
    let beakMinX = FRAME_W;
    let beakMaxX = -1;
    let beakMinY = FRAME_H;
    let beakMaxY = -1;
    const beakColors = new Set();
    let plumagePx = 0;
    const plumageColors = new Set();
    let darkAdjUpperPx = 0;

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

          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          if (r - b >= 45 && r >= g) warmHuePresent = true;
          else if (sat <= 35 || b >= r) coolOrNeutralPresent = true;
          if (lum < 65) darkInkPresent = true;
        }

        if (!isForeground(rgba, cornerBg)) continue;
        mask[y * FRAME_W + x] = 1;
        if (x < minXAll) minXAll = x;
        if (x > maxXAll) maxXAll = x;
        if (y < minYAll) minYAll = y;

        // Upper-right head/beak region
        if (x >= 30 && x <= 61 && y >= 4 && y <= 34) {
          if (r >= 170 && g >= 70 && g <= 215 && b <= 125 && r - b >= 65 && r >= g) {
            beakPx++;
            if (x < beakMinX) beakMinX = x;
            if (x > beakMaxX) beakMaxX = x;
            if (y < beakMinY) beakMinY = y;
            if (y > beakMaxY) beakMaxY = y;
            beakColors.add(`${r},${g},${b}`);
          }
        }
        // Mid-upper torso/head white/cream plumage
        if (x >= 14 && x <= 48 && y >= 6 && y <= 40) {
          const spread = Math.max(r, g, b) - Math.min(r, g, b);
          if (r >= 185 && g >= 180 && b >= 165 && spread <= 60) {
            plumagePx++;
            plumageColors.add(`${r},${g},${b}`);
          }
        }
      }
    }

    // Dark outline / eye contrast pixels directly adjacent (4-neighbor) to plumage or beak
    const isPlumageOrBeak = (x, y) => {
      if (x < 0 || x >= FRAME_W || y < 0 || y >= FRAME_H) return false;
      const [r, g, b, a] = getRgba(sheet, f, x, y);
      if (a <= 16) return false;
      const isBeak =
        x >= 30 && x <= 61 && y >= 4 && y <= 34 &&
        r >= 170 && g >= 70 && g <= 215 && b <= 125 && r - b >= 65 && r >= g;
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      const isPlum =
        x >= 14 && x <= 48 && y >= 6 && y <= 40 &&
        r >= 185 && g >= 180 && b >= 165 && spread <= 60;
      return isBeak || isPlum;
    };
    for (let y = 4; y <= 40; y++) {
      for (let x = 14; x <= 58; x++) {
        if (!mask[y * FRAME_W + x]) continue;
        const [r, g, b] = getRgba(sheet, f, x, y);
        if (luma(r, g, b) >= 65) continue;
        if (
          isPlumageOrBeak(x - 1, y) ||
          isPlumageOrBeak(x + 1, y) ||
          isPlumageOrBeak(x, y - 1) ||
          isPlumageOrBeak(x, y + 1)
        ) {
          darkAdjUpperPx++;
        }
      }
    }

    beakCounts.push(beakPx);
    plumageCounts.push(plumagePx);
    contrastCounts.push(darkAdjUpperPx);

    const beakW = beakMaxX >= beakMinX ? beakMaxX - beakMinX + 1 : 0;
    const beakH = beakMaxY >= beakMinY ? beakMaxY - beakMinY + 1 : 0;
    const beakAreaSub =
      beakPx <= 0
        ? 0
        : beakPx < 24
          ? (beakPx / 24) * 3.0
          : beakPx <= 115
            ? 3.0 + Math.min(1.5, ((beakPx - 24) / 24) * 1.5)
            : clamp(4.5 - (beakPx - 115) / 45, 1.5, 4.5);
    const beakShapeSub =
      clamp(beakW / 9, 0, 1) * 1.0 + clamp(beakH / 4, 0, 1) * 1.0;
    const beakToneSub = clamp((beakColors.size - 1) / 2, 0, 1) * 1.5;
    const beakSub = beakAreaSub + beakShapeSub + beakToneSub; // 0..8

    const plumageAreaSub =
      plumagePx <= 0
        ? 0
        : plumagePx < 60
          ? (plumagePx / 60) * 3.5
          : plumagePx <= 320
            ? 3.5 + Math.min(1.0, ((plumagePx - 60) / 80) * 1.0)
            : clamp(4.5 - (plumagePx - 320) / 120, 1.5, 4.5);
    const plumageToneSub = clamp((plumageColors.size - 1) / 2, 0, 1) * 2.5;
    const plumageSub = plumageAreaSub + plumageToneSub; // 0..7

    const contrastSub =
      darkAdjUpperPx <= 0
        ? 0
        : darkAdjUpperPx < 24
          ? (darkAdjUpperPx / 24) * 3.5
          : darkAdjUpperPx <= 220
            ? 3.5 + Math.min(1.5, ((darkAdjUpperPx - 24) / 36) * 1.5)
            : clamp(5.0 - (darkAdjUpperPx - 220) / 120, 1.5, 5.0);
    anatomyScores.push(beakSub + plumageSub + contrastSub);

    // Outline clarity on outer boundary pixels, weighted toward upper pelican silhouette
    let upperTotal = 0;
    let upperDark = 0;
    let lowerTotal = 0;
    let lowerDark = 0;
    for (let y = 0; y < FRAME_H; y++) {
      for (let x = 0; x < FRAME_W; x++) {
        if (!mask[y * FRAME_W + x]) continue;
        const left = x > 0 ? mask[y * FRAME_W + (x - 1)] : 0;
        const right = x + 1 < FRAME_W ? mask[y * FRAME_W + (x + 1)] : 0;
        const up = y > 0 ? mask[(y - 1) * FRAME_W + x] : 0;
        const down = y + 1 < FRAME_H ? mask[(y + 1) * FRAME_W + x] : 0;
        if (left && right && up && down) continue;
        const [r, g, b] = getRgba(sheet, f, x, y);
        const isDark = luma(r, g, b) <= 95;
        if (y < 36) {
          upperTotal++;
          if (isDark) upperDark++;
        } else {
          lowerTotal++;
          if (isDark) lowerDark++;
        }
      }
    }
    const uRatio = upperTotal > 0 ? upperDark / upperTotal : 0;
    const lRatio = lowerTotal > 0 ? lowerDark / lowerTotal : 0;
    upperOutlineRatios.push(uRatio);
    lowerOutlineRatios.push(lRatio);
    outlineRatios.push(0.65 * uRatio + 0.35 * lRatio);

    const { components, orphans } = countComponentsAndOrphans(mask);
    componentCounts.push(components);
    orphanCounts.push(orphans);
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
  const diffCv = meanDiff > 0 ? diffStd / meanDiff : 99;
  const wrapRatio = meanDiff > 0 ? wrapDiff / meanDiff : wrapDiff === 0 ? 0 : 99;

  // Hard guardrails (all nonCircular: true)
  const paletteCount = uniqueColors.size;
  const paletteOk = paletteCount >= 1 && paletteCount <= MAX_PALETTE_COLORS;
  const marginsOk =
    maxXAll >= minXAll &&
    minXAll >= MIN_MARGIN_X &&
    maxXAll <= MAX_MARGIN_X &&
    minYAll >= MIN_MARGIN_Y;
  const nonStaticOk = meanDiff >= MIN_MEAN_DIFF;
  const loopOk = meanDiff > 0 ? wrapDiff <= MAX_LOOP_RATIO * meanDiff : wrapDiff === 0;

  // Axis 1: wheel_rotation_motion (0..20)
  const leftWheel = zoneMotionScore(sheet, LEFT_WHEEL);
  const rightWheel = zoneMotionScore(sheet, RIGHT_WHEEL);
  const wheelCombined =
    0.6 * ((leftWheel.score + rightWheel.score) / 2) +
    0.4 * Math.min(leftWheel.score, rightWheel.score);
  const wheelRotationScore = clamp(wheelCombined * 20, 0, 20);

  // Axis 2: pelican_anatomy_and_beak (0..20)
  const anatomyScore = clamp(mean(anatomyScores), 0, 20);

  // Axis 3: shading_and_palette_richness (0..20)
  let paletteSub;
  if (paletteCount <= 4) {
    paletteSub = clamp(paletteCount * 0.6, 0, 2.5);
  } else if (paletteCount < 10) {
    paletteSub = 2.5 + ((paletteCount - 4) / 6) * 6.5;
  } else if (paletteCount <= 24) {
    paletteSub = 10;
  } else if (paletteCount <= 32) {
    paletteSub = 10 - ((paletteCount - 24) / 8) * 3;
  } else {
    paletteSub = clamp(7 - (paletteCount - 32) * 0.25, 0, 7);
  }

  const bandSub =
    (clamp(shadowColors.size / 2, 0, 1) +
      clamp(midColors.size / 2, 0, 1) +
      clamp(hiColors.size / 2, 0, 1)) *
    1.5; // up to 4.5
  const bucketSub = clamp(lumaBuckets.size / 6, 0, 1) * 3.0; // up to 3.0
  const hueSub =
    ((warmHuePresent ? 1 : 0) +
      (coolOrNeutralPresent ? 1 : 0) +
      (darkInkPresent ? 1 : 0)) *
    (2.5 / 3); // up to 2.5
  const shadingScore = clamp(paletteSub + bandSub + bucketSub + hueSub, 0, 20);

  // Axis 4: outline_and_silhouette_clarity (0..20)
  const avgUpperOutline = mean(upperOutlineRatios);
  const avgLowerOutline = mean(lowerOutlineRatios);
  const avgOutlineRatio = mean(outlineRatios);
  const avgOrphans = mean(orphanCounts);
  const avgComponents = mean(componentCounts);
  const outlineSub = clamp(avgOutlineRatio / 0.72, 0, 1) * 12;
  const orphanSub = clamp(5 - avgOrphans * 0.8, 0, 5);
  const cohesionSub =
    avgComponents <= 2 ? 3 : clamp(3 - (avgComponents - 2) * 0.6, 0, 3);
  const outlineScore = clamp(outlineSub + orphanSub + cohesionSub, 0, 20);

  // Axis 5: animation_fluidity_and_loop (0..20)
  let motionSub;
  if (meanDiff <= 0.002) {
    motionSub = 0;
  } else if (meanDiff < 0.03) {
    motionSub = clamp((meanDiff - 0.002) / (0.03 - 0.002), 0, 1) * 8;
  } else if (meanDiff <= 0.18) {
    motionSub = 8;
  } else {
    motionSub = clamp(8 - ((meanDiff - 0.18) / 0.25) * 6, 1, 8);
  }

  let pacingSub = 0;
  if (meanDiff > 0) {
    pacingSub =
      diffCv <= 0.45 ? 6 : clamp(6 * (1 - (diffCv - 0.45) / 1.05), 0, 6);
  }

  let wrapSub = 0;
  if (meanDiff > 0) {
    if (wrapRatio >= 0.5 && wrapRatio <= 1.5) {
      wrapSub = 6;
    } else if (wrapRatio < 0.5) {
      wrapSub = clamp((wrapRatio / 0.5) * 6, 0, 6);
    } else {
      wrapSub = clamp(6 * (1 - (wrapRatio - 1.5) / 1.5), 0, 6);
    }
  }
  const fluidityScore = clamp(motionSub + pacingSub + wrapSub, 0, 20);

  const compositeScore = round2(
    wheelRotationScore +
      anatomyScore +
      shadingScore +
      outlineScore +
      fluidityScore,
  );

  const guardrails = [
    {
      name: "aseprite_export_ok",
      passed: true,
      nonCircular: true,
      value: true,
      threshold: true,
      detail: `pelican.aseprite (${statSync(asePath).size} bytes) and ${sheet.width}x${sheet.height} sheet.png decoded cleanly. upscaled_gif=${gifResult.ok ? "ok" : gifResult.detail}.`,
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
      value: `x=[${minXAll}..${maxXAll}], y_min=${minYAll}`,
      threshold: `x in [${MIN_MARGIN_X}..${MAX_MARGIN_X}], y >= ${MIN_MARGIN_Y}`,
      detail: marginsOk
        ? "Subject stays cleanly inside frame margins across all 8 frames."
        : `Subject touches/clips outer margin (x=[${minXAll}..${maxXAll}], y_min=${minYAll}).`,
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
      detail: `Wrap-around diff (7->0)=${(wrapDiff * 100).toFixed(2)}% (${wrapRatio.toFixed(2)}x mean consecutive diff).`,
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
      faultUnits: ["draw_pelican.lua:palette"],
      diagnosis: `Used ${paletteCount} unique non-transparent colors (limit ${MAX_PALETTE_COLORS}).`,
      prescription:
        "Consolidate into a deliberate 12–22 color pixel-art palette with clean highlight/midtone/shadow ramps and no anti-aliasing.",
    });
  }
  if (!marginsOk) {
    bottlenecks.push({
      name: "frame_margins_clean",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "high",
      impact: 10,
      faultUnits: ["draw_pelican.lua:layout"],
      diagnosis: `Foreground bounds x=[${minXAll}..${maxXAll}], y_min=${minYAll} violate safe margins x in [2..61], y >= 2.`,
      prescription:
        "Keep wheels, beak tip, and bobbing crest inside x in [2..61] and y >= 2 across all 8 frames.",
    });
  }
  if (!nonStaticOk) {
    bottlenecks.push({
      name: "non_static_animation",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "critical",
      score: round4(meanDiff),
      impact: round2((MIN_MEAN_DIFF - meanDiff) * 1000),
      faultUnits: ["draw_pelican.lua:bike", "draw_pelican.lua:pelican"],
      diagnosis: `Mean consecutive frame diff is only ${(meanDiff * 100).toFixed(2)}% (< 1.5% minimum).`,
      prescription:
        "Animate spinning spokes, rotating crank/pedals, pedaling pelican legs, bobbing torso/neck/beak, and flapping tail/wing feathers across all 8 frames.",
    });
  }
  if (!loopOk) {
    bottlenecks.push({
      name: "loop_continuity",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "high",
      score: round4(wrapDiff),
      impact: round2(wrapRatio),
      faultUnits: ["draw_pelican.lua:animation"],
      diagnosis: `Loop wrap (7->0) diff ${(wrapDiff * 100).toFixed(2)}% is ${wrapRatio.toFixed(2)}x mean consecutive diff (> 2.5x).`,
      prescription:
        "Drive every cyclic part (wheel angle, crank phase, body bob, wing/crest bounce) with periodic 2*pi*(f-1)/8 trigonometry so frame 7 flows smoothly into frame 0.",
    });
  }

  if (wheelRotationScore < 17) {
    bottlenecks.push({
      name: "wheel_rotation_motion",
      loopType: "OUTER_LOOP_GENERATION",
      severity: wheelRotationScore < 6 ? "critical" : "high",
      score: round2(wheelRotationScore),
      impact: round2(20 - wheelRotationScore),
      faultUnits: ["draw_pelican.lua:bike"],
      diagnosis: `Wheel zone diffs L=${(leftWheel.avgDiff * 100).toFixed(2)}% (${leftWheel.uniqueFrames} unique) R=${(rightWheel.avgDiff * 100).toFixed(2)}% (${rightWheel.uniqueFrames} unique).`,
      prescription:
        "Draw thick tires, inner metallic rims, and rotating spokes/valve markers inside both wheels (centers near x=18,y=47 and x=46,y=47) advancing evenly over 8 frames.",
    });
  }
  if (anatomyScore < 17) {
    bottlenecks.push({
      name: "pelican_anatomy_and_beak",
      loopType: "OUTER_LOOP_GENERATION",
      severity: anatomyScore < 10 ? "high" : "medium",
      score: round2(anatomyScore),
      impact: round2(20 - anatomyScore),
      faultUnits: ["draw_pelican.lua:pelican"],
      diagnosis: `Mean beak px=${mean(beakCounts).toFixed(1)}, plumage px=${mean(plumageCounts).toFixed(1)}, upper dark contrast px=${mean(contrastCounts).toFixed(1)}.`,
      prescription:
        "Sculpt an unmistakable pelican silhouette: S-curved neck, rounded feathered body, wing feathers, bright golden-orange beak with rounded gular pouch, crisp dark eye and outline contrast.",
    });
  }
  if (shadingScore < 17) {
    bottlenecks.push({
      name: "shading_and_palette_richness",
      loopType: "OUTER_LOOP_GENERATION",
      severity: shadingScore < 8 ? "high" : "medium",
      score: round2(shadingScore),
      impact: round2(20 - shadingScore),
      faultUnits: ["draw_pelican.lua:palette"],
      diagnosis: `Palette has ${paletteCount} colors (${shadowColors.size} shadow, ${midColors.size} mid, ${hiColors.size} highlight, ${lumaBuckets.size} luma buckets).`,
      prescription:
        "Build a cohesive 12–22 color pixel-art ramp with shadow/midtone/highlight tones for plumage, orange beak/pouch, teal/crimson bike frame, warm tires/metal rims, and crisp dark ink outline.",
    });
  }
  if (outlineScore < 17) {
    bottlenecks.push({
      name: "outline_and_silhouette_clarity",
      loopType: "OUTER_LOOP_GENERATION",
      severity: outlineScore < 10 ? "high" : "medium",
      score: round2(outlineScore),
      impact: round2(20 - outlineScore),
      faultUnits: ["draw_pelican.lua:pelican", "draw_pelican.lua:bike"],
      diagnosis: `Boundary dark-outline ratio=${(avgOutlineRatio * 100).toFixed(1)}% (upper=${(avgUpperOutline * 100).toFixed(1)}%, lower=${(avgLowerOutline * 100).toFixed(1)}%), mean orphans=${avgOrphans.toFixed(2)}, mean components=${avgComponents.toFixed(2)}.`,
      prescription:
        "Wrap foreground silhouette in a deliberate dark ink outline (luma <= 85) and remove detached 1px orphan speckles.",
    });
  }
  if (fluidityScore < 17) {
    bottlenecks.push({
      name: "animation_fluidity_and_loop",
      loopType: "OUTER_LOOP_GENERATION",
      severity: fluidityScore < 8 ? "high" : "medium",
      score: round2(fluidityScore),
      impact: round2(20 - fluidityScore),
      faultUnits: ["draw_pelican.lua:animation"],
      diagnosis: `meanDiff=${(meanDiff * 100).toFixed(2)}%, pacingCV=${diffCv.toFixed(2)}, wrapRatio=${wrapRatio.toFixed(2)}.`,
      prescription:
        "Target 3%–18% pixel change per transition with steady frame pacing (CV <= 0.45) and smooth 7->0 loop wrap (0.5x–1.5x mean diff).",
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
      left_wheel_diff: round4(leftWheel.avgDiff),
      right_wheel_diff: round4(rightWheel.avgDiff),
      left_wheel_unique_frames: leftWheel.uniqueFrames,
      right_wheel_unique_frames: rightWheel.uniqueFrames,
      mean_beak_px: round2(mean(beakCounts)),
      mean_plumage_px: round2(mean(plumageCounts)),
      mean_outline_ratio: round4(avgOutlineRatio),
      mean_upper_outline_ratio: round4(avgUpperOutline),
      mean_lower_outline_ratio: round4(avgLowerOutline),
      mean_orphan_px: round2(avgOrphans),
      wheel_rotation_motion: round2(wheelRotationScore),
      pelican_anatomy_and_beak: round2(anatomyScore),
      shading_and_palette_richness: round2(shadingScore),
      outline_and_silhouette_clarity: round2(outlineScore),
      animation_fluidity_and_loop: round2(fluidityScore),
    },
    guardrails,
    bottlenecks,
    graderVersion: "1.0.0",
    summary: `score=${compositeScore.toFixed(2)}/100 (wheels=${wheelRotationScore.toFixed(1)}, anatomy=${anatomyScore.toFixed(1)}, shading=${shadingScore.toFixed(1)}, outline=${outlineScore.toFixed(1)}, fluidity=${fluidityScore.toFixed(1)}) colors=${paletteCount} diff=${(meanDiff * 100).toFixed(2)}% wrap=${wrapRatio.toFixed(2)}x.`,
    timestamp: new Date().toISOString(),
  };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main();
