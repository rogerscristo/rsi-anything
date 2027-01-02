import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createImage, writePng } from "./png_codec.mjs";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

const FFMPEG_BIN = existsSync("/opt/homebrew/bin/ffmpeg")
  ? "/opt/homebrew/bin/ffmpeg"
  : "ffmpeg";

const FRAME_W = 160;
const FRAME_H = 120;
const FRAME_COUNT = 16;
const FPS = 16;
const FRAME_PIXELS = FRAME_W * FRAME_H;
const GRID_COLS = 4;
const GRID_ROWS = 4;
const CONTACT_W = FRAME_W * GRID_COLS; // 640
const CONTACT_H = FRAME_H * GRID_ROWS; // 480
const VIDEO_W = 320;
const VIDEO_H = 240;

const MIN_MOTION_MAE = 0.015;
const MAX_LOOP_RATIO = 2.2;
const MAX_RUNTIME_MS = 5000;
const EDGE_THRESHOLD = 0.08;

// Tiny 3x5 pixel bitmap font for contact-sheet frame indices 00..15
const DIGITS_3X5 = [
  ["111", "101", "101", "101", "111"], // 0
  ["010", "110", "010", "010", "111"], // 1
  ["111", "001", "111", "100", "111"], // 2
  ["111", "001", "111", "001", "111"], // 3
  ["101", "101", "111", "001", "001"], // 4
  ["111", "100", "111", "001", "111"], // 5
  ["111", "100", "111", "101", "111"], // 6
  ["111", "001", "001", "010", "010"], // 7
  ["111", "101", "111", "101", "111"], // 8
  ["111", "101", "111", "001", "111"], // 9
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

function mean(arr) {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  return sum / arr.length;
}

function stdDev(arr, avg) {
  if (arr.length === 0) return 0;
  let acc = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - avg;
    acc += d * d;
  }
  return Math.sqrt(acc / arr.length);
}

function percentileSorted(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = clamp(Math.floor(p * (sorted.length - 1)), 0, sorted.length - 1);
  return sorted[idx];
}

function luma(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function rgbToHsv(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta > 1e-6) {
    if (max === r) {
      h = ((g - b) / delta) % 6;
    } else if (max === g) {
      h = (b - r) / delta + 2;
    } else {
      h = (r - g) / delta + 4;
    }
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max > 1e-6 ? delta / max : 0;
  return [h, s, max];
}

function computeFrameMae(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / a.length;
}

function computeSobelStats(lumaGrid, w, h) {
  let sumMag = 0;
  let edgeCount = 0;
  let interior = 0;
  for (let y = 1; y < h - 1; y++) {
    const rowUp = (y - 1) * w;
    const rowMid = y * w;
    const rowDn = (y + 1) * w;
    for (let x = 1; x < w - 1; x++) {
      const tl = lumaGrid[rowUp + x - 1];
      const tc = lumaGrid[rowUp + x];
      const tr = lumaGrid[rowUp + x + 1];
      const ml = lumaGrid[rowMid + x - 1];
      const mr = lumaGrid[rowMid + x + 1];
      const bl = lumaGrid[rowDn + x - 1];
      const bc = lumaGrid[rowDn + x];
      const br = lumaGrid[rowDn + x + 1];

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.sqrt(gx * gx + gy * gy) * 0.25;
      sumMag += mag;
      if (mag >= EDGE_THRESHOLD) edgeCount++;
      interior++;
    }
  }
  return {
    meanMag: interior > 0 ? sumMag / interior : 0,
    density: interior > 0 ? edgeCount / interior : 0,
  };
}

function downsampleGrid(src, w, h, factor) {
  const dw = Math.floor(w / factor);
  const dh = Math.floor(h / factor);
  const out = new Float32Array(dw * dh);
  const inv = 1 / (factor * factor);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      let sum = 0;
      const sy0 = y * factor;
      const sx0 = x * factor;
      for (let dy = 0; dy < factor; dy++) {
        const row = (sy0 + dy) * w;
        for (let dx = 0; dx < factor; dx++) {
          sum += src[row + sx0 + dx];
        }
      }
      out[y * dw + x] = sum * inv;
    }
  }
  return { data: out, w: dw, h: dh };
}

function drawFrameBadge(img, ox, oy, frameIndex) {
  const label = String(frameIndex).padStart(2, "0");
  // Subtle dark badge backdrop (11x7) inside top-left of cell
  for (let by = 0; by < 7; by++) {
    for (let bx = 0; bx < 11; bx++) {
      const idx = ((oy + 2 + by) * CONTACT_W + (ox + 2 + bx)) * 4;
      img.data[idx] = 12;
      img.data[idx + 1] = 14;
      img.data[idx + 2] = 20;
      img.data[idx + 3] = 255;
    }
  }
  for (let ci = 0; ci < 2; ci++) {
    const glyph = DIGITS_3X5[Number(label[ci])];
    const gx0 = ox + 4 + ci * 4;
    const gy0 = oy + 3;
    for (let gy = 0; gy < 5; gy++) {
      for (let gx = 0; gx < 3; gx++) {
        if (glyph[gy][gx] !== "1") continue;
        const idx = ((gy0 + gy) * CONTACT_W + (gx0 + gx)) * 4;
        img.data[idx] = 230;
        img.data[idx + 1] = 236;
        img.data[idx + 2] = 245;
        img.data[idx + 3] = 255;
      }
    }
  }
}

function buildContactSheet(rgbaFrames, iterPath, latestPath) {
  const img = createImage(CONTACT_W, CONTACT_H, 14, 16, 22, 255);

  for (let f = 0; f < FRAME_COUNT; f++) {
    const col = f % GRID_COLS;
    const row = Math.floor(f / GRID_COLS);
    const ox = col * FRAME_W;
    const oy = row * FRAME_H;
    const src = rgbaFrames[f];

    for (let y = 0; y < FRAME_H; y++) {
      const dstRow = ((oy + y) * CONTACT_W + ox) * 4;
      const srcRow = y * FRAME_W * 4;
      img.data.set(src.subarray(srcRow, srcRow + FRAME_W * 4), dstRow);
    }

    drawFrameBadge(img, ox, oy, f);
  }

  // Crisp 1px dark grid dividers and outer border
  const setDivider = (x, y) => {
    const idx = (y * CONTACT_W + x) * 4;
    img.data[idx] = 14;
    img.data[idx + 1] = 16;
    img.data[idx + 2] = 22;
    img.data[idx + 3] = 255;
  };
  for (let x = 0; x < CONTACT_W; x++) {
    setDivider(x, 0);
    for (let r = 1; r < GRID_ROWS; r++) setDivider(x, r * FRAME_H - 1);
    setDivider(x, CONTACT_H - 1);
  }
  for (let y = 0; y < CONTACT_H; y++) {
    setDivider(0, y);
    for (let c = 1; c < GRID_COLS; c++) setDivider(c * FRAME_W - 1, y);
    setDivider(CONTACT_W - 1, y);
  }

  writePng(iterPath, CONTACT_W, CONTACT_H, img.data);
  copyFileSync(iterPath, latestPath);
}

function encodeMediaWithFfmpeg(rgbaFrames, outDir) {
  const tmpDir = join(outDir, ".frames_tmp");
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });

  const gifPath = join(outDir, "latest_shader.gif");
  const mp4Path = join(outDir, "latest_shader.mp4");

  try {
    for (let f = 0; f < FRAME_COUNT; f++) {
      const name = `frame_${String(f).padStart(2, "0")}.png`;
      writePng(join(tmpDir, name), FRAME_W, FRAME_H, rgbaFrames[f]);
    }
    const inputPattern = join(tmpDir, "frame_%02d.png");

    const gifRes = spawnSync(
      FFMPEG_BIN,
      [
        "-y",
        "-loglevel",
        "error",
        "-framerate",
        String(FPS),
        "-i",
        inputPattern,
        "-filter_complex",
        `[0:v]scale=${VIDEO_W}:${VIDEO_H}:flags=neighbor,split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=3`,
        "-loop",
        "0",
        gifPath,
      ],
      { encoding: "utf8", timeout: 30_000 },
    );

    const mp4Res = spawnSync(
      FFMPEG_BIN,
      [
        "-y",
        "-loglevel",
        "error",
        "-framerate",
        String(FPS),
        "-i",
        inputPattern,
        "-vf",
        `scale=${VIDEO_W}:${VIDEO_H}:flags=neighbor,format=yuv420p`,
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "18",
        "-movflags",
        "+faststart",
        mp4Path,
      ],
      { encoding: "utf8", timeout: 30_000 },
    );

    const gifOk = !gifRes.error && gifRes.status === 0 && existsSync(gifPath);
    const mp4Ok = !mp4Res.error && mp4Res.status === 0 && existsSync(mp4Path);
    return {
      gifOk,
      mp4Ok,
      gifError: gifOk
        ? ""
        : gifRes.error?.message || gifRes.stderr?.trim() || `exit ${gifRes.status}`,
      mp4Error: mp4Ok
        ? ""
        : mp4Res.error?.message || mp4Res.stderr?.trim() || `exit ${mp4Res.status}`,
    };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

function emitFailureReport(reason, detail) {
  const report = {
    compositeScore: 0,
    metrics: {
      render_ms: 0,
      invalid_pixel_count: 0,
      mean_consecutive_mae: 0,
      wrap_mae: 0,
      wrap_ratio: 0,
      diff_cv: 0,
      max_luma_jump: 0,
      mean_luma_range: 0,
      mean_luma_std: 0,
      mean_edge_density: 0,
      mean_edge_magnitude: 0,
      spatial_coherence: 0,
      active_hue_bins: 0,
      warm_share: 0,
      cool_share: 0,
      mean_saturation: 0,
      dynamic_range_and_contrast: 0,
      spatial_structure_and_detail: 0,
      color_harmony_and_richness: 0,
      temporal_fluidity: 0,
      loop_seamlessness: 0,
    },
    guardrails: [
      {
        name: "valid_rgb_bounds",
        passed: false,
        nonCircular: true,
        value: false,
        threshold: "all finite [r, g, b] in [0, 1]",
        detail: `${reason}: ${detail}`,
      },
      {
        name: "non_static_motion",
        passed: false,
        nonCircular: true,
        value: 0,
        threshold: `>= ${MIN_MOTION_MAE}`,
        detail: "Skipped because shader failed to load or execute.",
      },
      {
        name: "seamless_loop_continuity",
        passed: false,
        nonCircular: true,
        value: 0,
        threshold: `<= ${MAX_LOOP_RATIO}x mean_consecutive_mae`,
        detail: "Skipped because shader failed to load or execute.",
      },
      {
        name: "runtime_under_5s",
        passed: false,
        nonCircular: true,
        value: 0,
        threshold: `<= ${MAX_RUNTIME_MS} ms`,
        detail: "Skipped because shader failed to load or execute.",
      },
    ],
    bottlenecks: [
      {
        name: "shader_load_error",
        loopType: "OUTER_LOOP_GENERATION",
        severity: "critical",
        score: 0,
        impact: 100,
        faultUnits: ["shader.mjs"],
        diagnosis: `${reason}: ${detail}`,
        prescription:
          "Export shadePixel(u, v, t) from shader.mjs returning finite [r, g, b] values in [0, 1].",
      },
    ],
    graderVersion: "1.0.0",
    summary: `EVALUATION FAILED: ${reason}`,
    timestamp: new Date().toISOString(),
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

async function main() {
  const outDir = join(WORK_ROOT, "out");
  mkdirSync(outDir, { recursive: true });
  const iterTag = String(process.env.RSI_ITERATION ?? "0").replace(
    /[^a-zA-Z0-9_-]/g,
    "",
  );

  const shaderPath = join(CHALLENGE_DIR, "shader.mjs");
  if (!existsSync(shaderPath)) {
    emitFailureReport("shader.mjs missing", shaderPath);
    return;
  }

  let shadePixel;
  try {
    const mod = await import(pathToFileURL(shaderPath).href);
    shadePixel = mod.shadePixel;
  } catch (err) {
    emitFailureReport(
      "Failed to import shader.mjs",
      err instanceof Error ? err.message : String(err),
    );
    return;
  }

  if (typeof shadePixel !== "function") {
    emitFailureReport(
      "Invalid shader.mjs export",
      "Expected named export `export function shadePixel(u, v, t)`.",
    );
    return;
  }

  const rgbFrames = new Array(FRAME_COUNT);
  const rgbaFrames = new Array(FRAME_COUNT);
  const lumaFrames = new Array(FRAME_COUNT);

  let invalidPixelCount = 0;
  let firstInvalidSample = "";
  let minChannel = Infinity;
  let maxChannel = -Infinity;
  let runtimeError = null;

  const t0 = performance.now();
  try {
    for (let f = 0; f < FRAME_COUNT; f++) {
      const t = f / FRAME_COUNT;
      const rgb = new Float32Array(FRAME_PIXELS * 3);
      const rgba = new Uint8Array(FRAME_PIXELS * 4);
      const lum = new Float32Array(FRAME_PIXELS);

      for (let y = 0; y < FRAME_H; y++) {
        const v = (y + 0.5) / FRAME_H;
        for (let x = 0; x < FRAME_W; x++) {
          const u = (x + 0.5) / FRAME_W;
          const pIdx = y * FRAME_W + x;
          const out = shadePixel(u, v, t);

          const isArr =
            Array.isArray(out) ||
            (ArrayBuffer.isView(out) && !(out instanceof DataView));
          if (!isArr || out.length < 3) {
            invalidPixelCount++;
            if (!firstInvalidSample) {
              firstInvalidSample = `f=${f} x=${x} y=${y} returned ${String(out)}`;
            }
            rgba[pIdx * 4 + 3] = 255;
            continue;
          }

          const rawR = out[0];
          const rawG = out[1];
          const rawB = out[2];
          const ok =
            typeof rawR === "number" &&
            typeof rawG === "number" &&
            typeof rawB === "number" &&
            Number.isFinite(rawR) &&
            Number.isFinite(rawG) &&
            Number.isFinite(rawB) &&
            rawR >= 0 &&
            rawR <= 1 &&
            rawG >= 0 &&
            rawG <= 1 &&
            rawB >= 0 &&
            rawB <= 1;

          if (!ok) {
            invalidPixelCount++;
            if (!firstInvalidSample) {
              firstInvalidSample = `f=${f} x=${x} y=${y} returned [${rawR}, ${rawG}, ${rawB}]`;
            }
          }

          if (typeof rawR === "number" && Number.isFinite(rawR)) {
            if (rawR < minChannel) minChannel = rawR;
            if (rawR > maxChannel) maxChannel = rawR;
          }
          if (typeof rawG === "number" && Number.isFinite(rawG)) {
            if (rawG < minChannel) minChannel = rawG;
            if (rawG > maxChannel) maxChannel = rawG;
          }
          if (typeof rawB === "number" && Number.isFinite(rawB)) {
            if (rawB < minChannel) minChannel = rawB;
            if (rawB > maxChannel) maxChannel = rawB;
          }

          const r = Number.isFinite(rawR) ? clamp(rawR, 0, 1) : 0;
          const g = Number.isFinite(rawG) ? clamp(rawG, 0, 1) : 0;
          const b = Number.isFinite(rawB) ? clamp(rawB, 0, 1) : 0;

          rgb[pIdx * 3] = r;
          rgb[pIdx * 3 + 1] = g;
          rgb[pIdx * 3 + 2] = b;

          rgba[pIdx * 4] = Math.round(r * 255);
          rgba[pIdx * 4 + 1] = Math.round(g * 255);
          rgba[pIdx * 4 + 2] = Math.round(b * 255);
          rgba[pIdx * 4 + 3] = 255;

          lum[pIdx] = luma(r, g, b);
        }
      }

      rgbFrames[f] = rgb;
      rgbaFrames[f] = rgba;
      lumaFrames[f] = lum;
    }
  } catch (err) {
    runtimeError = err instanceof Error ? err.message : String(err);
  }
  const renderMs = performance.now() - t0;

  if (runtimeError !== null) {
    emitFailureReport("shadePixel threw at runtime", runtimeError);
    return;
  }

  // Write inspection artifacts: 4x4 contact sheet PNG + 320x240 GIF & MP4
  const iterContactPath = join(outDir, `iter_${iterTag}_contact.png`);
  const latestContactPath = join(outDir, "latest_contact.png");
  buildContactSheet(rgbaFrames, iterContactPath, latestContactPath);
  const media = encodeMediaWithFfmpeg(rgbaFrames, outDir);

  // Per-frame visual analysis
  const lumaRanges = [];
  const lumaP05s = [];
  const lumaP95s = [];
  const lumaStds = [];
  const frameMeanLumas = [];

  const fineEdgeMeans = [];
  const fineEdgeDensities = [];
  const coherenceRatios = [];

  const frameHueBinCounts = new Float64Array(12);
  let totalChromaticPixels = 0;
  let warmPixels = 0;
  let coolPixels = 0;
  let sumSat = 0;
  const frameSatP90s = [];

  for (let f = 0; f < FRAME_COUNT; f++) {
    const rgb = rgbFrames[f];
    const lum = lumaFrames[f];

    // Luma distribution
    const sortedLum = Float32Array.from(lum).sort();
    const p05 = percentileSorted(sortedLum, 0.05);
    const p95 = percentileSorted(sortedLum, 0.95);
    const avgLum = mean(lum);
    const stdLum = stdDev(lum, avgLum);
    lumaP05s.push(p05);
    lumaP95s.push(p95);
    lumaRanges.push(p95 - p05);
    lumaStds.push(stdLum);
    frameMeanLumas.push(avgLum);

    // Multi-scale Sobel edge analysis
    const fine = computeSobelStats(lum, FRAME_W, FRAME_H);
    const coarseGrid = downsampleGrid(lum, FRAME_W, FRAME_H, 4);
    const coarse = computeSobelStats(coarseGrid.data, coarseGrid.w, coarseGrid.h);
    fineEdgeMeans.push(fine.meanMag);
    fineEdgeDensities.push(fine.density);
    const coh =
      fine.meanMag >= 0.01
        ? clamp(coarse.meanMag / fine.meanMag, 0, 1.5)
        : 0;
    coherenceRatios.push(coh);

    // Color harmony & saturation
    const satSample = new Float32Array(FRAME_PIXELS);
    for (let i = 0; i < FRAME_PIXELS; i++) {
      const r = rgb[i * 3];
      const g = rgb[i * 3 + 1];
      const b = rgb[i * 3 + 2];
      const [h, s] = rgbToHsv(r, g, b);
      satSample[i] = s;
      sumSat += s;

      const l = lum[i];
      if (l >= 0.06 && l <= 0.97 && s >= 0.15) {
        const bin = Math.min(11, Math.floor(h / 30));
        frameHueBinCounts[bin]++;
        totalChromaticPixels++;
        if (h <= 65 || h >= 300) warmPixels++;
        else if (h >= 165 && h <= 285) coolPixels++;
      }
    }
    satSample.sort();
    frameSatP90s.push(percentileSorted(satSample, 0.9));
  }

  const totalPixelsAll = FRAME_PIXELS * FRAME_COUNT;
  const meanP05 = mean(lumaP05s);
  const meanP95 = mean(lumaP95s);
  const meanLumaRange = mean(lumaRanges);
  const meanLumaStd = mean(lumaStds);

  const meanEdgeMag = mean(fineEdgeMeans);
  const meanEdgeDensity = mean(fineEdgeDensities);
  const meanCoherence = mean(coherenceRatios);

  let activeHueBins = 0;
  for (let b = 0; b < 12; b++) {
    if (frameHueBinCounts[b] / totalPixelsAll >= 0.015) activeHueBins++;
  }
  const warmShare = warmPixels / totalPixelsAll;
  const coolShare = coolPixels / totalPixelsAll;
  const meanSat = sumSat / totalPixelsAll;
  const meanSatP90 = mean(frameSatP90s);

  // Temporal motion metrics
  const consecutiveMaes = [];
  let maxLumaJump = 0;
  for (let f = 0; f < FRAME_COUNT - 1; f++) {
    consecutiveMaes.push(computeFrameMae(rgbFrames[f], rgbFrames[f + 1]));
    const jump = Math.abs(frameMeanLumas[f + 1] - frameMeanLumas[f]);
    if (jump > maxLumaJump) maxLumaJump = jump;
  }
  const meanConsecutiveMae = mean(consecutiveMaes);
  const maeStd = stdDev(consecutiveMaes, meanConsecutiveMae);
  const diffCv = meanConsecutiveMae > 1e-8 ? maeStd / meanConsecutiveMae : 0;

  const wrapMae = computeFrameMae(rgbFrames[FRAME_COUNT - 1], rgbFrames[0]);
  const wrapJump = Math.abs(frameMeanLumas[0] - frameMeanLumas[FRAME_COUNT - 1]);
  if (wrapJump > maxLumaJump) maxLumaJump = wrapJump;
  const wrapRatio =
    meanConsecutiveMae > 1e-8 ? wrapMae / meanConsecutiveMae : 0;

  // Hard guardrails (nonCircular: true)
  const validRgbOk = invalidPixelCount === 0;
  const nonStaticOk = meanConsecutiveMae >= MIN_MOTION_MAE;
  const seamlessLoopOk =
    meanConsecutiveMae > 0 && wrapMae <= MAX_LOOP_RATIO * meanConsecutiveMae;
  const runtimeOk = renderMs <= MAX_RUNTIME_MS;

  // Axis 1: dynamic_range_and_contrast (0..20)
  const rangeSub = clamp(meanLumaRange / 0.75, 0, 1) * 10;
  const shadowSub =
    meanP05 <= 0.14 ? 3 : clamp((0.45 - meanP05) / (0.45 - 0.14), 0, 1) * 3;
  const highlightSub =
    meanP95 >= 0.82 ? 3 : clamp((meanP95 - 0.5) / (0.82 - 0.5), 0, 1) * 3;
  let stdSub;
  if (meanLumaStd < 0.18) {
    stdSub = clamp(meanLumaStd / 0.18, 0, 1) * 4;
  } else if (meanLumaStd <= 0.36) {
    stdSub = 4;
  } else {
    stdSub = clamp(4 - ((meanLumaStd - 0.36) / 0.2) * 3, 1, 4);
  }
  const dynamicRangeScore = clamp(
    rangeSub + shadowSub + highlightSub + stdSub,
    0,
    20,
  );

  // Axis 2: spatial_structure_and_detail (0..20)
  let densitySub = 0;
  if (meanEdgeDensity <= 0.005) {
    densitySub = 0;
  } else if (meanEdgeDensity < 0.12) {
    densitySub = ((meanEdgeDensity - 0.005) / (0.12 - 0.005)) * 11;
  } else if (meanEdgeDensity <= 0.42) {
    densitySub = 11;
  } else {
    densitySub = clamp(11 * (1 - (meanEdgeDensity - 0.42) / 0.43), 0, 11);
  }
  const edgeActivity = clamp((meanEdgeMag - 0.01) / 0.05, 0, 1);
  const noiseDamping =
    meanEdgeDensity <= 0.5
      ? 1
      : clamp(1 - (meanEdgeDensity - 0.5) / 0.4, 0, 1);
  const coherenceSub =
    clamp(meanCoherence / 0.7, 0, 1) * 9 * edgeActivity * noiseDamping;
  const spatialStructureScore = clamp(densitySub + coherenceSub, 0, 20);

  // Axis 3: color_harmony_and_richness (0..20)
  const hueBinsSub = clamp(((activeHueBins - 1) / 3.5) * 8, 0, 8);
  const warmSub = clamp(warmShare / 0.05, 0, 1) * 2.5;
  const coolSub = clamp(coolShare / 0.05, 0, 1) * 2.5;
  let meanSatSub;
  if (meanSat < 0.24) {
    meanSatSub = clamp(meanSat / 0.24, 0, 1) * 4;
  } else if (meanSat <= 0.72) {
    meanSatSub = 4;
  } else {
    meanSatSub = clamp(4 - ((meanSat - 0.72) / 0.28) * 3, 1, 4);
  }
  const peakSatSub = clamp((meanSatP90 - 0.15) / 0.55, 0, 1) * 3;
  const colorHarmonyScore = clamp(
    hueBinsSub + warmSub + coolSub + meanSatSub + peakSatSub,
    0,
    20,
  );

  // Axis 4: temporal_fluidity (0..20)
  let magSub;
  if (meanConsecutiveMae <= 0.002) {
    magSub = 0;
  } else if (meanConsecutiveMae < 0.025) {
    magSub = ((meanConsecutiveMae - 0.002) / (0.025 - 0.002)) * 10;
  } else if (meanConsecutiveMae <= 0.14) {
    magSub = 10;
  } else {
    magSub = clamp(10 * (1 - (meanConsecutiveMae - 0.14) / 0.24), 0, 10);
  }
  const motionGate = clamp(meanConsecutiveMae / MIN_MOTION_MAE, 0, 1);
  const consistencySub =
    (diffCv <= 0.25 ? 6 : clamp(6 * (1 - (diffCv - 0.25) / 0.75), 0, 6)) *
    motionGate;
  const flickerSub =
    (maxLumaJump <= 0.04
      ? 4
      : clamp(4 * (1 - (maxLumaJump - 0.04) / 0.14), 0, 4)) * motionGate;
  const temporalFluidityScore = clamp(
    magSub + consistencySub + flickerSub,
    0,
    20,
  );

  // Axis 5: loop_seamlessness (0..20)
  let loopSeamlessnessScore = 0;
  if (meanConsecutiveMae > 1e-8) {
    const err = Math.abs(wrapRatio - 1.0);
    loopSeamlessnessScore =
      err <= 0.15 ? 20 : clamp(20 * (1 - (err - 0.15) / 1.35), 0, 20);
  }

  const compositeScore = round2(
    dynamicRangeScore +
      spatialStructureScore +
      colorHarmonyScore +
      temporalFluidityScore +
      loopSeamlessnessScore,
  );

  const guardrails = [
    {
      name: "valid_rgb_bounds",
      passed: validRgbOk,
      nonCircular: true,
      value: invalidPixelCount,
      threshold: 0,
      detail: validRgbOk
        ? `All ${totalPixelsAll} pixels finite in [0, 1] (min=${round4(minChannel)}, max=${round4(maxChannel)}). gif=${media.gifOk ? "ok" : media.gifError} mp4=${media.mp4Ok ? "ok" : media.mp4Error}.`
        : `${invalidPixelCount} invalid/out-of-bounds pixel(s). First: ${firstInvalidSample}`,
    },
    {
      name: "non_static_motion",
      passed: nonStaticOk,
      nonCircular: true,
      value: round4(meanConsecutiveMae),
      threshold: `>= ${MIN_MOTION_MAE}`,
      detail: `Mean consecutive RGB MAE is ${round4(meanConsecutiveMae)} (target >= ${MIN_MOTION_MAE}).`,
    },
    {
      name: "seamless_loop_continuity",
      passed: seamlessLoopOk,
      nonCircular: true,
      value: round4(wrapMae),
      threshold: `<= ${round4(MAX_LOOP_RATIO * meanConsecutiveMae)}`,
      detail:
        meanConsecutiveMae > 0
          ? `Wrap-around MAE (15->0)=${round4(wrapMae)} (${round2(wrapRatio)}x mean consecutive MAE).`
          : "No consecutive motion detected across frames.",
    },
    {
      name: "runtime_under_5s",
      passed: runtimeOk,
      nonCircular: true,
      value: round2(renderMs),
      threshold: `<= ${MAX_RUNTIME_MS}`,
      detail: `Rendered ${FRAME_COUNT} frames (${FRAME_W}x${FRAME_H}) in ${round2(renderMs)} ms.`,
    },
  ];

  const bottlenecks = [];
  if (!validRgbOk) {
    bottlenecks.push({
      name: "valid_rgb_bounds",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "critical",
      score: invalidPixelCount,
      impact: invalidPixelCount,
      faultUnits: ["shader.mjs"],
      diagnosis: `${invalidPixelCount} pixel(s) returned non-finite or out-of-range RGB values (${firstInvalidSample}).`,
      prescription:
        "Clamp all returned channels to finite numbers in [0, 1] and guard divisions/sqrts/logs.",
    });
  }
  if (!nonStaticOk) {
    bottlenecks.push({
      name: "non_static_motion",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "critical",
      score: round4(meanConsecutiveMae),
      impact: round2((MIN_MOTION_MAE - meanConsecutiveMae) * 1000),
      faultUnits: ["shader.mjs"],
      diagnosis: `Mean consecutive frame RGB MAE is ${round4(meanConsecutiveMae)} (< ${MIN_MOTION_MAE}).`,
      prescription:
        "Introduce clearly visible periodic motion driven by 2*pi*t (scrolling waves/grid, rotating 3D geometry, pulsing glow, drifting stars/clouds).",
    });
  }
  if (!seamlessLoopOk) {
    bottlenecks.push({
      name: "seamless_loop_continuity",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "high",
      score: round4(wrapMae),
      impact: round2(wrapRatio),
      faultUnits: ["shader.mjs"],
      diagnosis: `Loop wrap (15->0) MAE=${round4(wrapMae)} is ${round2(wrapRatio)}x mean consecutive MAE (limit ${MAX_LOOP_RATIO}x).`,
      prescription:
        "Express every animated quantity strictly as a periodic function of t (e.g., sin/cos(2*pi*k*t) with integer k, or tileable modulo scrolling).",
    });
  }
  if (!runtimeOk) {
    bottlenecks.push({
      name: "runtime_under_5s",
      loopType: "INNER_LOOP_TUNING",
      severity: "high",
      score: round2(renderMs),
      impact: round2(renderMs - MAX_RUNTIME_MS),
      faultUnits: ["shader.mjs"],
      diagnosis: `Rendering took ${round2(renderMs)} ms (> ${MAX_RUNTIME_MS} ms).`,
      prescription:
        "Keep raymarching steps tight (24-48 steps), avoid unnecessary allocations per pixel, and hoist frame-level constants.",
    });
  }

  if (dynamicRangeScore < 16) {
    bottlenecks.push({
      name: "dynamic_range_and_contrast",
      loopType: "OUTER_LOOP_GENERATION",
      severity: dynamicRangeScore < 9 ? "high" : "medium",
      score: round2(dynamicRangeScore),
      impact: round2(20 - dynamicRangeScore),
      faultUnits: ["shader.mjs"],
      diagnosis: `p05=${round2(meanP05)}, p95=${round2(meanP95)}, range=${round2(meanLumaRange)}, std=${round2(meanLumaStd)}.`,
      prescription:
        "Anchor deep shadows (p05 <= 0.14) and crisp glowing highlights (p95 >= 0.82) using tone mapping (ACES/Reinhard) and rim/specular lighting.",
    });
  }
  if (spatialStructureScore < 16) {
    bottlenecks.push({
      name: "spatial_structure_and_detail",
      loopType: "OUTER_LOOP_GENERATION",
      severity: spatialStructureScore < 8 ? "high" : "medium",
      score: round2(spatialStructureScore),
      impact: round2(20 - spatialStructureScore),
      faultUnits: ["shader.mjs"],
      diagnosis: `edgeDensity=${round4(meanEdgeDensity)}, edgeMean=${round4(meanEdgeMag)}, coarseCoherence=${round2(meanCoherence)}.`,
      prescription:
        "Add coherent multi-scale geometry: crisp silhouettes (mountains, planet limb, rings, torus), horizon lines, perspective grids, reflections, or volumetric rays — avoid flat gradients and white noise.",
    });
  }
  if (colorHarmonyScore < 16) {
    bottlenecks.push({
      name: "color_harmony_and_richness",
      loopType: "OUTER_LOOP_GENERATION",
      severity: colorHarmonyScore < 9 ? "high" : "medium",
      score: round2(colorHarmonyScore),
      impact: round2(20 - colorHarmonyScore),
      faultUnits: ["shader.mjs"],
      diagnosis: `activeHueBins=${activeHueBins}, warmShare=${round4(warmShare)}, coolShare=${round4(coolShare)}, meanSat=${round2(meanSat)}.`,
      prescription:
        "Pair complementary warm and cool hues (e.g., amber/magenta sun & glow against cyan/indigo ocean or deep-space atmosphere) with rich saturation ramps.",
    });
  }
  if (temporalFluidityScore < 16) {
    bottlenecks.push({
      name: "temporal_fluidity",
      loopType: "OUTER_LOOP_GENERATION",
      severity: temporalFluidityScore < 8 ? "high" : "medium",
      score: round2(temporalFluidityScore),
      impact: round2(20 - temporalFluidityScore),
      faultUnits: ["shader.mjs"],
      diagnosis: `meanMae=${round4(meanConsecutiveMae)}, diffCv=${round2(diffCv)}, maxLumaJump=${round4(maxLumaJump)}.`,
      prescription:
        "Target steady motion in MAE [0.025..0.14] with uniform angular/scrolling velocity (CV <= 0.25) and avoid global brightness flashes.",
    });
  }
  if (loopSeamlessnessScore < 16) {
    bottlenecks.push({
      name: "loop_seamlessness",
      loopType: "OUTER_LOOP_GENERATION",
      severity: loopSeamlessnessScore < 10 ? "high" : "medium",
      score: round2(loopSeamlessnessScore),
      impact: round2(20 - loopSeamlessnessScore),
      faultUnits: ["shader.mjs"],
      diagnosis: `wrapRatio=${round2(wrapRatio)} (ideal ~1.0, wrapMae=${round4(wrapMae)}).`,
      prescription:
        "Ensure all animation frequencies are integer multiples of 2*pi*t and use constant-speed cyclic travel so frame 15 flows seamlessly into frame 0.",
    });
  }

  const report = {
    compositeScore,
    metrics: {
      render_ms: round2(renderMs),
      invalid_pixel_count: invalidPixelCount,
      mean_consecutive_mae: round4(meanConsecutiveMae),
      wrap_mae: round4(wrapMae),
      wrap_ratio: round2(wrapRatio),
      diff_cv: round2(diffCv),
      max_luma_jump: round4(maxLumaJump),
      mean_luma_p05: round4(meanP05),
      mean_luma_p95: round4(meanP95),
      mean_luma_range: round4(meanLumaRange),
      mean_luma_std: round4(meanLumaStd),
      mean_edge_density: round4(meanEdgeDensity),
      mean_edge_magnitude: round4(meanEdgeMag),
      spatial_coherence: round4(meanCoherence),
      active_hue_bins: activeHueBins,
      chromatic_share: round4(totalChromaticPixels / totalPixelsAll),
      warm_share: round4(warmShare),
      cool_share: round4(coolShare),
      mean_saturation: round4(meanSat),
      mean_sat_p90: round4(meanSatP90),
      dynamic_range_and_contrast: round2(dynamicRangeScore),
      spatial_structure_and_detail: round2(spatialStructureScore),
      color_harmony_and_richness: round2(colorHarmonyScore),
      temporal_fluidity: round2(temporalFluidityScore),
      loop_seamlessness: round2(loopSeamlessnessScore),
    },
    guardrails,
    bottlenecks,
    graderVersion: "1.0.0",
    summary: `score=${compositeScore.toFixed(2)}/100 (contrast=${dynamicRangeScore.toFixed(1)}, structure=${spatialStructureScore.toFixed(1)}, color=${colorHarmonyScore.toFixed(1)}, fluidity=${temporalFluidityScore.toFixed(1)}, loop=${loopSeamlessnessScore.toFixed(1)}) mae=${round4(meanConsecutiveMae)} wrap=${round2(wrapRatio)}x render=${round2(renderMs)}ms.`,
    timestamp: new Date().toISOString(),
  };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main();
