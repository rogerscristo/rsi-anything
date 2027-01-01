import { blitImage, cloneImage, cropImage, readPng, sha256Rgba, writePng } from "./png_codec.mjs";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key.startsWith("--") && argv[i + 1] !== undefined) {
      out[key.slice(2)] = argv[i + 1];
      i++;
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const basePath = args.base;
const quadrant = (args.quadrant || "").toUpperCase();
const patchPath = args.patch;
const outPath = args.out;

const QUADRANTS = ["TL", "TR", "BL", "BR"];
if (!basePath || !patchPath || !outPath || !QUADRANTS.includes(quadrant)) {
  process.stderr.write(
    "Usage: node splice_quadrant.mjs --base <sheet.png> --quadrant <TL|TR|BL|BR> --patch <cell.png> --out <out.png>\n",
  );
  process.exit(2);
}

const base = readPng(basePath);
const patch = readPng(patchPath);

if (base.width % 2 !== 0 || base.height % 2 !== 0) {
  throw new Error(`Base sheet dimensions must be even, got ${base.width}x${base.height}`);
}

const cw = base.width / 2;
const ch = base.height / 2;
if (patch.width !== cw || patch.height !== ch) {
  throw new Error(
    `Patch dimensions (${patch.width}x${patch.height}) must match quadrant size (${cw}x${ch})`,
  );
}

const offsets = {
  TL: [0, 0],
  TR: [cw, 0],
  BL: [0, ch],
  BR: [cw, ch],
};

const beforeHashes = {};
for (const q of QUADRANTS) {
  const [ox, oy] = offsets[q];
  beforeHashes[q] = sha256Rgba(cropImage(base, ox, oy, cw, ch));
}

const spliced = cloneImage(base);
const [tx, ty] = offsets[quadrant];
blitImage(spliced, patch, tx, ty);
writePng(outPath, spliced.width, spliced.height, spliced.data);

const afterHashes = {};
const verification = {};
for (const q of QUADRANTS) {
  const [ox, oy] = offsets[q];
  afterHashes[q] = sha256Rgba(cropImage(spliced, ox, oy, cw, ch));
  const identical = beforeHashes[q] === afterHashes[q];
  if (q !== quadrant && !identical) {
    throw new Error(`Collateral pixel drift detected in untouched quadrant ${q}!`);
  }
  verification[q] = {
    status: q === quadrant ? "REPLACED" : "UNCHANGED",
    beforeSha256: beforeHashes[q],
    afterSha256: afterHashes[q],
    identical,
  };
}

process.stdout.write(
  `${JSON.stringify(
    {
      base: basePath,
      patch: patchPath,
      out: outPath,
      splicedQuadrant: quadrant,
      quadrants: verification,
    },
    null,
    2,
  )}\n`,
);
