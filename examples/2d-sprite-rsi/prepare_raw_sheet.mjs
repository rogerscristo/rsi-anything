import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  blitImage,
  cloneImage,
  createImage,
  cropImage,
  readPng,
  writePng,
} from "./png_codec.mjs";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));
const BG_REF = [128, 128, 128]; // #808080 nominal flat background
const HALO_RGB = [140, 140, 140]; // #8C8C8C neutral AA halo fringe
const DUST_RGB = [90, 88, 92]; // dark matte dust speck

function parseArgs(argv) {
  let outDir = EXAMPLE_DIR;
  let source = "";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out-dir" && argv[i + 1]) {
      outDir = argv[i + 1];
      i++;
    } else if (argv[i] === "--source" && argv[i + 1]) {
      source = argv[i + 1];
      i++;
    }
  }
  return { outDir, source };
}

function rgbDist(r, g, b, target = BG_REF) {
  return Math.hypot(r - target[0], g - target[1], b - target[2]);
}

function rgbSat(r, g, b) {
  return Math.max(r, g, b) - Math.min(r, g, b);
}

/**
 * Sample median flat background color from outer corners inside a quadrant cell.
 */
function sampleCellBg(cell) {
  const rs = [];
  const gs = [];
  const bs = [];
  const regions = [
    [6, 6, 28, 28],
    [cell.width - 34, 6, 28, 28],
    [6, cell.height - 34, 28, 28],
    [cell.width - 34, cell.height - 34, 28, 28],
  ];
  for (const [sx, sy, rw, rh] of regions) {
    for (let y = sy; y < sy + rh; y += 2) {
      for (let x = sx; x < sx + rw; x += 2) {
        const off = (y * cell.width + x) * 4;
        rs.push(cell.data[off]);
        gs.push(cell.data[off + 1]);
        bs.push(cell.data[off + 2]);
      }
    }
  }
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(rs.length / 2);
  return [rs[mid], gs[mid], bs[mid]];
}

/**
 * Clear the 2px center dividing cross seam belonging to a given quadrant.
 */
function clearCrossSeam(cell, quadId, fillRgb) {
  const { width: w, height: h, data } = cell;
  const setFill = (x, y) => {
    const off = (y * w + x) * 4;
    data[off] = fillRgb[0];
    data[off + 1] = fillRgb[1];
    data[off + 2] = fillRgb[2];
    data[off + 3] = 255;
  };
  for (let i = 0; i < w; i++) {
    for (let t = 0; t < 2; t++) {
      if (quadId === "TR" || quadId === "BR") setFill(t, i);
      if (quadId === "TL" || quadId === "BL") setFill(w - 1 - t, i);
      if (quadId === "BL" || quadId === "BR") setFill(i, t);
      if (quadId === "TL" || quadId === "TR") setFill(i, h - 1 - t);
    }
  }
}

/**
 * Build an exterior background mask (1 = exterior background, 0 = foreground/interior).
 */
function findExteriorMask(cell) {
  const { width: w, height: h, data } = cell;
  const ext = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const tryPush = (x, y) => {
    const idx = y * w + x;
    if (ext[idx]) return;
    const off = idx * 4;
    if (
      data[off + 3] === 0 ||
      (rgbDist(data[off], data[off + 1], data[off + 2]) <= 26 &&
        rgbSat(data[off], data[off + 1], data[off + 2]) <= 22)
    ) {
      ext[idx] = 1;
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
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) tryPush(x - 1, y);
    if (x + 1 < w) tryPush(x + 1, y);
    if (y > 0) tryPush(x, y - 1);
    if (y + 1 < h) tryPush(x, y + 1);
  }
  return ext;
}

/**
 * Shift cell contents upward by shiftUp px, filling vacated bottom rows with bgRgb.
 */
function shiftCellVertical(cell, shiftUp, bgRgb) {
  const { width: w, height: h, data } = cell;
  const out = createImage(w, h, bgRgb[0], bgRgb[1], bgRgb[2], 255);
  for (let y = shiftUp; y < h; y++) {
    const ty = y - shiftUp;
    for (let x = 0; x < w; x++) {
      const si = (y * w + x) * 4;
      const di = (ty * w + x) * 4;
      out.data[di] = data[si];
      out.data[di + 1] = data[si + 1];
      out.data[di + 2] = data[si + 2];
      out.data[di + 3] = data[si + 3];
    }
  }
  return out;
}

/**
 * Stamp a subtle mid-grey patch over the quiver & fletching on TR (leaving green hood intact)
 * and horizontally flip the cell so the archer faces the wrong direction vs TL/BL/BR.
 */
function corruptTrQuadrant(cell, bgRgb) {
  const { width: w, height: h, data } = cell;

  // 1. Patch out quiver/fletching pixels in the back-shoulder quiver pocket (x=48..100, y=72..121)
  for (let y = 72; y <= 121; y++) {
    for (let x = 48; x <= 100; x++) {
      const off = (y * w + x) * 4;
      const r = data[off];
      const g = data[off + 1];
      const b = data[off + 2];
      // Preserve green hood/cloak pixels so the defect reads as a realistic missing-quiver artifact
      const isHoodGreen = g > r + 8 && g > b + 8;
      if (!isHoodGreen) {
        data[off] = bgRgb[0];
        data[off + 1] = bgRgb[1];
        data[off + 2] = bgRgb[2];
        data[off + 3] = 255;
      }
    }
  }

  // 2. Horizontally flip the entire cell interior (classic sprite-sheet chirality/facing defect)
  const flipped = cloneImage(cell);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = w - 1 - x;
      const si = (y * w + sx) * 4;
      const di = (y * w + x) * 4;
      flipped.data[di] = data[si];
      flipped.data[di + 1] = data[si + 1];
      flipped.data[di + 2] = data[si + 2];
      flipped.data[di + 3] = data[si + 3];
    }
  }
  return flipped;
}

/**
 * Dilate a 2px neutral #8C8C8C anti-aliasing halo fringe into the exterior background
 * immediately outside opaque foreground boundaries.
 */
function injectHaloFringe(cell, bgRgb, passes = 2) {
  const { width: w, height: h, data } = cell;
  let ext = findExteriorMask(cell);

  for (let p = 0; p < passes; p++) {
    // Slightly softer outer ring on pass 2 (still neutral mid-grey)
    const hr = p === 0 ? HALO_RGB[0] : Math.round((HALO_RGB[0] + bgRgb[0]) / 2);
    const hg = p === 0 ? HALO_RGB[1] : Math.round((HALO_RGB[1] + bgRgb[1]) / 2);
    const hb = p === 0 ? HALO_RGB[2] : Math.round((HALO_RGB[2] + bgRgb[2]) / 2);
    const paint = [];
    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        const idx = y * w + x;
        if (!ext[idx]) continue;
        if (
          !ext[idx - 1] ||
          !ext[idx + 1] ||
          !ext[idx - w] ||
          !ext[idx + w]
        ) {
          paint.push(idx);
        }
      }
    }
    for (const idx of paint) {
      const off = idx * 4;
      data[off] = hr;
      data[off + 1] = hg;
      data[off + 2] = hb;
      data[off + 3] = 255;
      ext[idx] = 0;
    }
  }
}

/**
 * Stamp 3 floating 3x3 dark matte dust specks well inside the quadrant margins.
 */
function injectDustSpecks(cell, quadId) {
  const spotsByQuad = {
    TL: [
      [28, 34],
      [220, 48],
      [34, 212],
    ],
    TR: [
      [222, 32],
      [24, 54],
      [216, 216],
    ],
    BL: [
      [26, 28],
      [222, 42],
      [32, 208],
    ],
    BR: [
      [24, 30],
      [226, 40],
      [30, 210],
    ],
  };
  const { width: w, height: h, data } = cell;
  for (const [cx, cy] of spotsByQuad[quadId]) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
        const off = (y * w + x) * 4;
        data[off] = DUST_RGB[0];
        data[off + 1] = DUST_RGB[1];
        data[off + 2] = DUST_RGB[2];
        data[off + 3] = 255;
      }
    }
  }
}

/**
 * Restore the original subtle 2px center dividing cross from the source sheet.
 */
function copyCenterCross(dst, src) {
  const { width: w, height: h } = dst;
  const midX = w / 2;
  const midY = h / 2;
  for (let y = 0; y < h; y++) {
    for (const x of [midX - 1, midX]) {
      const off = (y * w + x) * 4;
      dst.data[off] = src.data[off];
      dst.data[off + 1] = src.data[off + 1];
      dst.data[off + 2] = src.data[off + 2];
      dst.data[off + 3] = 255;
    }
  }
  for (let x = 0; x < w; x++) {
    for (const y of [midY - 1, midY]) {
      const off = (y * w + x) * 4;
      dst.data[off] = src.data[off];
      dst.data[off + 1] = src.data[off + 1];
      dst.data[off + 2] = src.data[off + 2];
      dst.data[off + 3] = 255;
    }
  }
}

const { outDir, source } = parseArgs(process.argv.slice(2));
const candidatePaths = [
  source,
  join(outDir, "assets", "ranger_hd_clean_512.png"),
  join(EXAMPLE_DIR, "assets", "ranger_hd_clean_512.png"),
].filter(Boolean);
const srcPath = candidatePaths.find((p) => existsSync(p));
if (!srcPath) {
  throw new Error(
    `Clean source sprite sheet not found. Checked: ${candidatePaths.join(", ")}`,
  );
}

mkdirSync(outDir, { recursive: true });
const cleanSheet = readPng(srcPath);
if (cleanSheet.width !== 512 || cleanSheet.height !== 512) {
  throw new Error(
    `Expected 512x512 HD-2D sprite sheet, got ${cleanSheet.width}x${cleanSheet.height}`,
  );
}

const cw = cleanSheet.width / 2; // 256
const ch = cleanSheet.height / 2; // 256
const quads = [
  { id: "TL", x: 0, y: 0, shiftUp: 0, corrupt: false },
  { id: "TR", x: cw, y: 0, shiftUp: 0, corrupt: true },
  { id: "BL", x: 0, y: ch, shiftUp: 10, corrupt: false },
  { id: "BR", x: cw, y: ch, shiftUp: 10, corrupt: false },
];

// 1. Save clean reference sheet and clean TR quadrant patch
const raw01Path = join(outDir, "raw_sheet_01.png");
writePng(raw01Path, cleanSheet.width, cleanSheet.height, cleanSheet.data);

const fixedTr = cropImage(cleanSheet, cw, 0, cw, ch);
const fixedTrPath = join(outDir, "fixed_tr_quadrant.png");
writePng(fixedTrPath, fixedTr.width, fixedTr.height, fixedTr.data);

// 2. Build raw_sheet_02.png with realistic AI-sheet flaws
const raw02 = createImage(cleanSheet.width, cleanSheet.height, 0, 0, 0, 255);
for (const q of quads) {
  let cell = cropImage(cleanSheet, q.x, q.y, cw, ch);
  const bgRgb = sampleCellBg(cell);
  // Clear cross seam before shifting/flipping so dark seam line never smears inside the cell
  clearCrossSeam(cell, q.id, bgRgb);

  if (q.shiftUp > 0) {
    cell = shiftCellVertical(cell, q.shiftUp, bgRgb);
  }
  if (q.corrupt) {
    cell = corruptTrQuadrant(cell, bgRgb);
  }
  injectHaloFringe(cell, bgRgb, 2);
  injectDustSpecks(cell, q.id);
  blitImage(raw02, cell, q.x, q.y);
}
copyCenterCross(raw02, cleanSheet);

const raw02Path = join(outDir, "raw_sheet_02.png");
writePng(raw02Path, raw02.width, raw02.height, raw02.data);

process.stdout.write(
  `${JSON.stringify(
    {
      source: srcPath,
      dimensions: `${cleanSheet.width}x${cleanSheet.height}`,
      cellSize: `${cw}x${ch}`,
      generated: [raw01Path, raw02Path, fixedTrPath],
      injectedArtifacts: [
        "3 floating 3x3 dark matte dust specks per cell in background margins",
        "10px upward grounding drift on BL and BR quadrants",
        "2px neutral #8C8C8C anti-aliasing halo fringe around opaque sprite boundaries",
        "TR quadrant horizontally flipped (wrong facing vs TL/BL/BR) + quiver patched out",
        "Real enclosed #808080 background cavities already present between bow, bowstring, arms, and cloak",
      ],
    },
    null,
    2,
  )}\n`,
);
