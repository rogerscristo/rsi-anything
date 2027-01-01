import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  blitImage,
  cloneImage,
  compositeOntoColor,
  createImage,
  cropImage,
  readPng,
  writePng,
} from "./png_codec.mjs";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_DIR = process.env.RSI_WORKSPACE
  ? basename(process.env.RSI_WORKSPACE) === ".rsi"
    ? dirname(process.env.RSI_WORKSPACE)
    : process.env.RSI_WORKSPACE
  : EXAMPLE_DIR;

const BG_RGB = [128, 128, 128]; // #808080 nominal flat matte background
const TARGET_GROUND_Y = 228; // inclusive bottom pixel index inside 256x256 cell

const DEFAULTS = {
  sheet_file: "raw_sheet_02.png",
  bg_dist_thresh: 8,
  bg_sat_thresh: 14,
  halo_defringe_passes: 0,
  dust_max_area: 0,
  clear_trapped_pockets: false,
  ground_align: false,
  ink_reinforce: 0.0,
};

function loadJson(path, fallback) {
  if (!path || !existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8"));
}

function rgbDistToBg(r, g, b) {
  const dr = r - BG_RGB[0];
  const dg = g - BG_RGB[1];
  const db = b - BG_RGB[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function rgbSat(r, g, b) {
  return Math.max(r, g, b) - Math.min(r, g, b);
}

function rgbLuma(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Clear the 2px center dividing cross line along the shared seam of a quadrant.
 */
function clearCrossSeam(img, quadId) {
  const { width: w, height: h, data } = img;
  const zero = (x, y) => {
    const off = (y * w + x) * 4;
    data[off] = 0;
    data[off + 1] = 0;
    data[off + 2] = 0;
    data[off + 3] = 0;
  };
  for (let i = 0; i < w; i++) {
    for (let t = 0; t < 2; t++) {
      if (quadId === "TR" || quadId === "BR") zero(t, i);
      if (quadId === "TL" || quadId === "BL") zero(w - 1 - t, i);
      if (quadId === "BL" || quadId === "BR") zero(i, t);
      if (quadId === "TL" || quadId === "TR") zero(i, h - 1 - t);
    }
  }
}

/**
 * 8-connected component labeling on pixels with alpha > 20.
 */
function findAlphaComponents8(img) {
  const { width: w, height: h, data } = img;
  const visited = new Uint8Array(w * h);
  const comps = [];
  const queue = new Int32Array(w * h);

  for (let start = 0; start < w * h; start++) {
    if (visited[start] || data[start * 4 + 3] <= 20) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    const pixels = [];
    while (head < tail) {
      const idx = queue[head++];
      pixels.push(idx);
      const x = idx % w;
      const y = (idx - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const nIdx = ny * w + nx;
          if (!visited[nIdx] && data[nIdx * 4 + 3] > 20) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }
    }
    comps.push(pixels);
  }
  return comps;
}

/**
 * Identify neutral mid-grey AA halo fringe pixels while sparing warm sepia ink
 * (#2B1D14), colorful green hood/cloak pixels, and bright steel highlights.
 */
function isNeutralHaloPixel(r, g, b) {
  const sat = rgbSat(r, g, b);
  const luma = rgbLuma(r, g, b);
  // Warm sepia/brown ink or ivory bowstring (r > g > b, r - b > 8) always stays opaque
  if (r - b > 8) return false;
  return sat <= 18 && luma >= 90 && luma <= 165;
}

/**
 * Real pixel-level HD-2D sprite cell processor.
 */
function processCell(src, quadId, cfg) {
  const img = cloneImage(src);
  const { width: w, height: h, data } = img;

  // Step 0: Clear the 2px center dividing cross seam belonging to this quadrant
  clearCrossSeam(img, quadId);

  // Step 1: Exterior BFS flood-fill from cell borders to remove #808080 matte background
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const tryPush = (x, y) => {
    const idx = y * w + x;
    if (visited[idx]) return;
    const off = idx * 4;
    if (data[off + 3] === 0) {
      visited[idx] = 1;
      queue[tail++] = idx;
      return;
    }
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    if (
      rgbDistToBg(r, g, b) <= cfg.bg_dist_thresh &&
      rgbSat(r, g, b) <= cfg.bg_sat_thresh
    ) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    tryPush(x, 0);
    tryPush(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    tryPush(0, y);
    tryPush(w - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const off = idx * 4;
    data[off] = 0;
    data[off + 1] = 0;
    data[off + 2] = 0;
    data[off + 3] = 0;

    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) tryPush(x - 1, y);
    if (x + 1 < w) tryPush(x + 1, y);
    if (y > 0) tryPush(x, y - 1);
    if (y + 1 < h) tryPush(x, y + 1);
  }

  // Step 2: Strip detached dust islands with area <= dust_max_area
  if (cfg.dust_max_area > 0) {
    const comps = findAlphaComponents8(img);
    for (const comp of comps) {
      if (comp.length <= cfg.dust_max_area) {
        for (const idx of comp) {
          const off = idx * 4;
          data[off] = 0;
          data[off + 1] = 0;
          data[off + 2] = 0;
          data[off + 3] = 0;
        }
      }
    }
  }

  // Step 3: Clear enclosed interior trapped #808080 background cavities
  // (bow-to-bowstring, arm gaps, upper/lower draw cavities) without touching small highlights (<12px)
  if (cfg.clear_trapped_pockets) {
    const seen = new Uint8Array(w * h);
    const q = new Int32Array(w * h);
    for (let start = 0; start < w * h; start++) {
      if (seen[start] || data[start * 4 + 3] <= 20) continue;
      const soff = start * 4;
      if (
        rgbDistToBg(data[soff], data[soff + 1], data[soff + 2]) > 24 ||
        rgbSat(data[soff], data[soff + 1], data[soff + 2]) > 16
      ) {
        continue;
      }
      let qh = 0;
      let qt = 0;
      q[qt++] = start;
      seen[start] = 1;
      const comp = [];
      let touchesBorder = false;
      while (qh < qt) {
        const idx = q[qh++];
        comp.push(idx);
        const x = idx % w;
        const y = (idx - x) / w;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touchesBorder = true;
        const nbrs = [
          x > 0 ? idx - 1 : -1,
          x + 1 < w ? idx + 1 : -1,
          y > 0 ? idx - w : -1,
          y + 1 < h ? idx + w : -1,
        ];
        for (const nIdx of nbrs) {
          if (nIdx < 0 || seen[nIdx] || data[nIdx * 4 + 3] <= 20) continue;
          const noff = nIdx * 4;
          if (
            rgbDistToBg(data[noff], data[noff + 1], data[noff + 2]) <= 24 &&
            rgbSat(data[noff], data[noff + 1], data[noff + 2]) <= 16
          ) {
            seen[nIdx] = 1;
            q[qt++] = nIdx;
          }
        }
      }
      if (!touchesBorder && comp.length >= 12) {
        for (const idx of comp) {
          const off = idx * 4;
          data[off] = 0;
          data[off + 1] = 0;
          data[off + 2] = 0;
          data[off + 3] = 0;
        }
      }
    }
  }

  // Step 4: Peel neutral low-saturation mid-grey halo pixels on transparent boundaries
  if (cfg.halo_defringe_passes > 0) {
    const passes = Math.min(4, Math.max(0, Math.round(cfg.halo_defringe_passes)));
    for (let pass = 0; pass < passes; pass++) {
      const toClear = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = y * w + x;
          const off = idx * 4;
          if (data[off + 3] <= 20) continue;
          const adjTrans =
            x === 0 ||
            y === 0 ||
            x === w - 1 ||
            y === h - 1 ||
            data[(idx - 1) * 4 + 3] <= 20 ||
            data[(idx + 1) * 4 + 3] <= 20 ||
            data[(idx - w) * 4 + 3] <= 20 ||
            data[(idx + w) * 4 + 3] <= 20;
          if (adjTrans && isNeutralHaloPixel(data[off], data[off + 1], data[off + 2])) {
            toClear.push(idx);
          }
        }
      }
      if (toClear.length === 0) break;
      for (const idx of toClear) {
        const off = idx * 4;
        data[off] = 0;
        data[off + 1] = 0;
        data[off + 2] = 0;
        data[off + 3] = 0;
      }
    }
  }

  // Step 5: Ground align using main silhouette bottom pixel y1
  let groundYBefore = 0;
  let groundYAfter = 0;
  const compsForGround = findAlphaComponents8(img);
  if (compsForGround.length > 0) {
    let mainComp = compsForGround[0];
    for (const c of compsForGround) {
      if (c.length > mainComp.length) mainComp = c;
    }
    for (const idx of mainComp) {
      const y = Math.floor(idx / w);
      if (y > groundYBefore) groundYBefore = y;
    }
    groundYAfter = groundYBefore;

    if (cfg.ground_align) {
      const shiftY = TARGET_GROUND_Y - groundYBefore;
      if (shiftY !== 0) {
        const shifted = createImage(w, h, 0, 0, 0, 0);
        for (let y = 0; y < h; y++) {
          const ty = y + shiftY;
          if (ty < 0 || ty >= h) continue;
          for (let x = 0; x < w; x++) {
            const si = (y * w + x) * 4;
            const di = (ty * w + x) * 4;
            shifted.data[di] = data[si];
            shifted.data[di + 1] = data[si + 1];
            shifted.data[di + 2] = data[si + 2];
            shifted.data[di + 3] = data[si + 3];
          }
        }
        img.data.set(shifted.data);
        groundYAfter = TARGET_GROUND_Y;
      }
    }
  }

  // Step 6: Gently reinforce outer 1px dark contour pixels
  if (cfg.ink_reinforce > 0) {
    const factor = clamp(1 - 0.55 * cfg.ink_reinforce, 0.55, 1.0);
    const isOuter = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (img.data[idx * 4 + 3] <= 20) continue;
        const adjTrans =
          x === 0 ||
          y === 0 ||
          x === w - 1 ||
          y === h - 1 ||
          img.data[(idx - 1) * 4 + 3] <= 20 ||
          img.data[(idx + 1) * 4 + 3] <= 20 ||
          img.data[(idx - w) * 4 + 3] <= 20 ||
          img.data[(idx + w) * 4 + 3] <= 20;
        if (adjTrans) isOuter[idx] = 1;
      }
    }
    for (let idx = 0; idx < w * h; idx++) {
      if (!isOuter[idx]) continue;
      const off = idx * 4;
      img.data[off] = Math.round(img.data[off] * factor);
      img.data[off + 1] = Math.round(img.data[off + 1] * factor);
      img.data[off + 2] = Math.round(img.data[off + 2] * factor);
    }
  }

  return { img, groundYBefore, groundYAfter };
}

/**
 * Independent, non-circular RGBA measurements on a processed cell.
 */
function measureCell(img) {
  const { width: w, height: h, data } = img;

  // 1. Exterior-border opaque neutral mid-grey halo scan
  let borderPixels = 0;
  let haloPixels = 0;
  let contourLumaSum = 0;
  let opaqueCount = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const off = idx * 4;
      if (data[off + 3] <= 20) continue;
      opaqueCount++;
      const adjTrans =
        x === 0 ||
        y === 0 ||
        x === w - 1 ||
        y === h - 1 ||
        data[(idx - 1) * 4 + 3] <= 20 ||
        data[(idx + 1) * 4 + 3] <= 20 ||
        data[(idx - w) * 4 + 3] <= 20 ||
        data[(idx + w) * 4 + 3] <= 20;
      if (adjTrans) {
        borderPixels++;
        const r = data[off];
        const g = data[off + 1];
        const b = data[off + 2];
        const luma = rgbLuma(r, g, b);
        contourLumaSum += luma;
        if (rgbSat(r, g, b) <= 18 && luma >= 90 && luma <= 165 && r - b <= 8) {
          haloPixels++;
        }
      }
    }
  }

  // 2. Detached alpha islands (>= 4px non-main 8-connected components)
  const comps = findAlphaComponents8(img);
  let mainSize = 0;
  let mainComp = [];
  for (const c of comps) {
    if (c.length > mainSize) {
      mainSize = c.length;
      mainComp = c;
    }
  }
  let detachedIslands = 0;
  for (const c of comps) {
    if (c !== mainComp && c.length >= 4) detachedIslands++;
  }

  // 3. Independent enclosed interior flat-grey pocket scan (regions >= 20px)
  const exterior = new Uint8Array(w * h);
  const eq = new Int32Array(w * h);
  let eh = 0;
  let et = 0;
  const pushExt = (x, y) => {
    const idx = y * w + x;
    if (exterior[idx] || data[idx * 4 + 3] > 20) return;
    exterior[idx] = 1;
    eq[et++] = idx;
  };
  for (let x = 0; x < w; x++) {
    pushExt(x, 0);
    pushExt(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    pushExt(0, y);
    pushExt(w - 1, y);
  }
  while (eh < et) {
    const idx = eq[eh++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) pushExt(x - 1, y);
    if (x + 1 < w) pushExt(x + 1, y);
    if (y > 0) pushExt(x, y - 1);
    if (y + 1 < h) pushExt(x, y + 1);
  }

  const pocketSeen = new Uint8Array(w * h);
  let trappedPocketPixels = 0;
  for (let start = 0; start < w * h; start++) {
    if (exterior[start] || pocketSeen[start] || data[start * 4 + 3] <= 20) continue;
    const soff = start * 4;
    if (
      rgbDistToBg(data[soff], data[soff + 1], data[soff + 2]) > 24 ||
      rgbSat(data[soff], data[soff + 1], data[soff + 2]) > 16
    ) {
      continue;
    }
    let qh = 0;
    let qt = 0;
    eq[qt++] = start;
    pocketSeen[start] = 1;
    let count = 0;
    while (qh < qt) {
      const idx = eq[qh++];
      count++;
      const x = idx % w;
      const y = (idx - x) / w;
      const nbrs = [
        x > 0 ? idx - 1 : -1,
        x + 1 < w ? idx + 1 : -1,
        y > 0 ? idx - w : -1,
        y + 1 < h ? idx + w : -1,
      ];
      for (const nIdx of nbrs) {
        if (
          nIdx < 0 ||
          exterior[nIdx] ||
          pocketSeen[nIdx] ||
          data[nIdx * 4 + 3] <= 20
        ) {
          continue;
        }
        const noff = nIdx * 4;
        if (
          rgbDistToBg(data[noff], data[noff + 1], data[noff + 2]) <= 24 &&
          rgbSat(data[noff], data[noff + 1], data[noff + 2]) <= 16
        ) {
          pocketSeen[nIdx] = 1;
          eq[qt++] = nIdx;
        }
      }
    }
    if (count >= 20) {
      trappedPocketPixels += count;
    }
  }

  // 4. Main silhouette grounding y1 and facing/chirality features (cloak/hood + quiver left vs right)
  let groundY = 0;
  let minX = w;
  let maxX = -1;
  for (const idx of mainComp) {
    const x = idx % w;
    const y = (idx - x) / w;
    if (y > groundY) groundY = y;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  }
  const midX = maxX >= minX ? (minX + maxX) / 2 : w / 2;

  let leftCloakGreen = 0;
  let rightCloakGreen = 0;
  let leftQuiverRed = 0;
  let rightQuiverRed = 0;
  for (const idx of mainComp) {
    const x = idx % w;
    const off = idx * 4;
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    const isLeft = x < midX;
    if (g > r + 12 && g > b + 12) {
      if (isLeft) leftCloakGreen++;
      else rightCloakGreen++;
    }
    if (r > 130 && g < 90 && b < 90) {
      if (isLeft) leftQuiverRed++;
      else rightQuiverRed++;
    }
  }

  const totalGreen = leftCloakGreen + rightCloakGreen;
  const totalRed = leftQuiverRed + rightQuiverRed;
  const cloakLeftShare = totalGreen > 0 ? leftCloakGreen / totalGreen : 0.5;
  const quiverLeftShare = totalRed > 0 ? leftQuiverRed / totalRed : 0.5;

  return {
    opaqueCount,
    borderPixels,
    haloPixels,
    contourLumaMean: borderPixels > 0 ? contourLumaSum / borderPixels : 255,
    detachedIslands,
    trappedPocketPixels,
    groundY,
    leftCloakGreen,
    rightCloakGreen,
    cloakLeftShare,
    leftQuiverRed,
    rightQuiverRed,
    quiverLeftShare,
    quiverRedTotal: totalRed,
  };
}

/**
 * Compute reference foreground mass from raw cell by excluding #808080 bg + AA halo band
 * and small floating dust specks (used strictly to catch destructive over-matting).
 */
function measureReferenceForegroundMass(rawCell, quadId) {
  const tmp = cloneImage(rawCell);
  clearCrossSeam(tmp, quadId);
  const { width: w, height: h, data } = tmp;
  const fg = createImage(w, h, 0, 0, 0, 0);
  for (let i = 0; i < w * h; i++) {
    const off = i * 4;
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    const a = data[off + 3];
    if (a <= 20) continue;
    if (rgbDistToBg(r, g, b) <= 26 && rgbSat(r, g, b) <= 22) continue;
    fg.data[off] = r;
    fg.data[off + 1] = g;
    fg.data[off + 2] = b;
    fg.data[off + 3] = 255;
  }
  const comps = findAlphaComponents8(fg);
  let largest = 0;
  for (const c of comps) {
    if (c.length > largest) largest = c.length;
  }
  return largest;
}

const rawEnvelope = loadJson(process.env.RSI_CANDIDATE_CONFIG, {});
const rawCfg = rawEnvelope.params ?? rawEnvelope;
const iteration = Number(rawEnvelope.iteration ?? process.env.RSI_ITERATION ?? 0);

const cfg = {
  sheet_file: String(rawCfg.sheet_file ?? DEFAULTS.sheet_file),
  bg_dist_thresh: Number(rawCfg.bg_dist_thresh ?? DEFAULTS.bg_dist_thresh),
  bg_sat_thresh: Number(rawCfg.bg_sat_thresh ?? DEFAULTS.bg_sat_thresh),
  halo_defringe_passes: Number(
    rawCfg.halo_defringe_passes ?? DEFAULTS.halo_defringe_passes,
  ),
  dust_max_area: Number(rawCfg.dust_max_area ?? DEFAULTS.dust_max_area),
  clear_trapped_pockets: Boolean(
    rawCfg.clear_trapped_pockets ?? DEFAULTS.clear_trapped_pockets,
  ),
  ground_align: Boolean(rawCfg.ground_align ?? DEFAULTS.ground_align),
  ink_reinforce: Number(rawCfg.ink_reinforce ?? DEFAULTS.ink_reinforce),
};

const sheetPath = existsSync(join(WORK_DIR, cfg.sheet_file))
  ? join(WORK_DIR, cfg.sheet_file)
  : join(EXAMPLE_DIR, cfg.sheet_file);

if (!existsSync(sheetPath)) {
  throw new Error(
    `Sprite sheet not found: ${sheetPath}. Run prepare_raw_sheet.mjs first.`,
  );
}

const rawSheet = readPng(sheetPath);
const cw = rawSheet.width / 2;
const ch = rawSheet.height / 2;
const quadDefs = [
  { id: "TL", x: 0, y: 0 },
  { id: "TR", x: cw, y: 0 },
  { id: "BL", x: 0, y: ch },
  { id: "BR", x: cw, y: ch },
];

const processedSheet = createImage(rawSheet.width, rawSheet.height, 0, 0, 0, 0);
const cellMetrics = {};
const cellMassRatios = {};
let totalBorder = 0;
let totalHalo = 0;
let totalDetached = 0;
let totalTrappedPixels = 0;
let maxGroundError = 0;
let meanContourLuma = 0;
let minMassRatio = Infinity;
let maxMassRatio = 0;

for (const q of quadDefs) {
  const rawCell = cropImage(rawSheet, q.x, q.y, cw, ch);
  const refMass = measureReferenceForegroundMass(rawCell, q.id);
  const { img: procCell } = processCell(rawCell, q.id, cfg);
  blitImage(processedSheet, procCell, q.x, q.y);

  const m = measureCell(procCell);
  cellMetrics[q.id] = m;
  const mr = refMass > 0 ? m.opaqueCount / refMass : 0;
  cellMassRatios[q.id] = Number(mr.toFixed(4));
  minMassRatio = Math.min(minMassRatio, mr);
  maxMassRatio = Math.max(maxMassRatio, mr);

  totalBorder += m.borderPixels;
  totalHalo += m.haloPixels;
  totalDetached += m.detachedIslands;
  totalTrappedPixels += m.trappedPocketPixels;
  maxGroundError = Math.max(maxGroundError, Math.abs(m.groundY - TARGET_GROUND_Y));
  meanContourLuma += m.contourLumaMean;
}
meanContourLuma /= quadDefs.length;

const massRatio = Number(
  (
    Object.values(cellMassRatios).reduce((a, b) => a + b, 0) / quadDefs.length
  ).toFixed(4),
);

// Write real transparent atlas PNG and magenta proof PNG
const outDir = join(WORK_DIR, "out");
mkdirSync(outDir, { recursive: true });
const iterTag = iteration > 0 ? `iter_${iteration}` : "standalone";
const atlasPath = join(outDir, `${iterTag}_atlas.png`);
const magentaPath = join(outDir, `${iterTag}_magenta_proof.png`);
writePng(atlasPath, processedSheet.width, processedSheet.height, processedSheet.data);
const magenta = compositeOntoColor(processedSheet, 255, 0, 255);
writePng(magentaPath, magenta.width, magenta.height, magenta.data);

const haloRatio = Number((totalBorder > 0 ? totalHalo / totalBorder : 1).toFixed(4));

// Structural facing/chirality + quiver parity comparing TR directly against TL reference
const tl = cellMetrics.TL;
const tr = cellMetrics.TR;
const cloakFacingParity =
  tl.cloakLeftShare > 0
    ? clamp(1 - Math.abs(tr.cloakLeftShare - tl.cloakLeftShare) / 0.55, 0, 1)
    : 1;
const quiverSideParity =
  tl.quiverRedTotal > 0
    ? clamp(tr.quiverLeftShare / tl.quiverLeftShare, 0, 1)
    : 1;
const quiverMassParity =
  tl.quiverRedTotal > 0
    ? clamp(tr.quiverRedTotal / tl.quiverRedTotal, 0, 1)
    : 1;
const trFacingParity = Number(
  ((cloakFacingParity * 0.5 + quiverSideParity * 0.3 + quiverMassParity * 0.2) * 100).toFixed(2),
);

// Score axes (0..100) derived solely from measured output pixels
const edgeCrispness = Number(
  clamp(
    (1 - Math.min(1, haloRatio * 4)) * 70 +
      (totalDetached === 0 ? 15 : 0) +
      (totalTrappedPixels === 0 ? 15 : 0),
    0,
    100,
  ).toFixed(2),
);
const groundingAccuracy = Number(clamp(100 - maxGroundError * 8, 0, 100).toFixed(2));
// Target crisp dark contour luma <= 52
const inkContourWeight = Number(
  clamp(100 - Math.max(0, meanContourLuma - 52) * 1.4, 0, 100).toFixed(2),
);

const axes = {
  edge_crispness: edgeCrispness,
  grounding_accuracy: groundingAccuracy,
  ink_contour_weight: inkContourWeight,
  tr_facing_parity: trFacingParity,
};

const compositeScore = Number(
  (
    axes.edge_crispness * 0.35 +
    axes.grounding_accuracy * 0.2 +
    axes.ink_contour_weight * 0.15 +
    axes.tr_facing_parity * 0.3
  ).toFixed(2),
);

const haloOk = haloRatio <= 0.03;
const detachedZero = totalDetached === 0;
const trappedZero = totalTrappedPixels === 0;
const massPreserved = minMassRatio >= 0.92 && maxMassRatio <= 1.05;

const guardrails = [
  {
    name: "halo_ok",
    passed: haloOk,
    nonCircular: true,
    measured: haloRatio,
    threshold: "<= 0.03",
  },
  {
    name: "detached_islands_zero",
    passed: detachedZero,
    nonCircular: true,
    measured: totalDetached,
    threshold: "== 0",
  },
  {
    name: "trapped_bg_pockets_zero",
    passed: trappedZero,
    nonCircular: true,
    measured: totalTrappedPixels,
    threshold: "== 0",
  },
  {
    name: "silhouette_mass_preserved",
    passed: massPreserved,
    nonCircular: true,
    measured: Number(minMassRatio.toFixed(4)),
    threshold: "[0.92, 1.05]",
  },
];

const bottlenecks = [];
if (!massPreserved) {
  bottlenecks.push({
    metric: "silhouette_mass_preserved",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "critical",
    headroom: 90.0,
    diagnosis: `Sprite silhouette mass out of bounds (minCellRatio=${minMassRatio.toFixed(3)}, maxCellRatio=${maxMassRatio.toFixed(3)}, perCell=${JSON.stringify(cellMassRatios)}).`,
    prescription: "Tighten bg_dist_thresh to ~26 and bg_sat_thresh to ~22 to preserve hood, cloak, tunic, and bow pixels.",
  });
}
if (!haloOk || !detachedZero || !trappedZero) {
  bottlenecks.push({
    metric: "edge_crispness",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "high",
    headroom: Number((100 - edgeCrispness).toFixed(2)),
    diagnosis: `Pixel artifacts remain (haloRatio=${haloRatio}, detachedIslands=${totalDetached}, trappedPocketPx=${totalTrappedPixels}).`,
    prescription: "Set bg_dist_thresh=26, bg_sat_thresh=22, halo_defringe_passes=2, dust_max_area=25, clear_trapped_pockets=true.",
  });
}
if (maxGroundError > 0) {
  bottlenecks.push({
    metric: "grounding_accuracy",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "medium",
    headroom: Number((100 - groundingAccuracy).toFixed(2)),
    diagnosis: `Vertical grounding drift up to ${maxGroundError}px across quadrants (target y1=${TARGET_GROUND_Y}).`,
    prescription: "Enable ground_align=true to lock all 4 cells to y1=228.",
  });
}
if (trFacingParity < 85) {
  bottlenecks.push({
    metric: "tr_facing_parity",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "high",
    headroom: Number((100 - trFacingParity).toFixed(2)),
    diagnosis: `sheet_02:TR fails facing/chirality parity vs TL (cloakLeftShare: TR=${tr.cloakLeftShare.toFixed(2)} vs TL=${tl.cloakLeftShare.toFixed(2)}; quiverLeftShare: TR=${tr.quiverLeftShare.toFixed(2)} vs TL=${tl.quiverLeftShare.toFixed(2)}; quiverRedTotal: TR=${tr.quiverRedTotal} vs TL=${tl.quiverRedTotal}).`,
    prescription: "Run surgical single-quadrant splice replacing ONLY sheet_02:TR with fixed_tr_quadrant.png while preserving TL, BL, BR bit-for-bit.",
    faultUnits: ["sheet_02:TR"],
    promptPatch: "Fix TR quadrant facing direction (archer faces right matching TL/BL/BR) and restore quiver with arrows on the ranger's back.",
  });
}

const report = {
  compositeScore,
  axes,
  guardrails,
  bottlenecks,
  graderVersion: "3.0.0",
  summary: `sheet=${basename(sheetPath)} atlas=${atlasPath} magenta=${magentaPath} massRatio=${massRatio} (min=${minMassRatio.toFixed(3)},max=${maxMassRatio.toFixed(3)}) halo=${haloRatio} islands=${totalDetached} trappedPx=${totalTrappedPixels} groundErr=${maxGroundError}px trFacing=${trFacingParity}`,
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
