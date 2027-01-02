import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getCorpus } from "./corpus.mjs";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

const MAX_RUNTIME_MS = 5000;
const codecPath = join(CHALLENGE_DIR, "codec.mjs");

// Static anti-cheat check: pure JS only, no built-in compression or side-channel modules.
const codecSource = readFileSync(codecPath, "utf8");
const forbiddenPatterns = [
  { label: "node:zlib / zlib", re: /\b(?:node:)?zlib\b/ },
  { label: "CompressionStream / DecompressionStream", re: /\b(?:De)?CompressionStream\b/ },
  { label: "node:fs / fs", re: /\b(?:node:)?fs\b/ },
  { label: "child_process", re: /\bchild_process\b/ },
  { label: "getBuiltinModule", re: /\bgetBuiltinModule\b/ },
  { label: "createRequire", re: /\bcreateRequire\b/ },
];
const cheatFindings = forbiddenPatterns
  .filter(({ re }) => re.test(codecSource))
  .map(({ label }) => label);
const noBuiltinZlibCheat = cheatFindings.length === 0;

const { compress, decompress } = await import(
  `${pathToFileURL(codecPath).href}?t=${Date.now()}`
);

function bytesEqual(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function evalSplit(samples) {
  const compressedItems = [];
  let totalRaw = 0;
  let totalCompressed = 0;
  let totalCompressMs = 0;
  let totalDecompressMs = 0;
  let roundtripFailures = 0;
  const stats = [];

  for (const sample of samples) {
    const rawCopy = sample.data.slice();
    totalRaw += rawCopy.length;
    const c0 = performance.now();
    let encoded;
    let err = null;
    try {
      encoded = compress(rawCopy);
    } catch (e) {
      err = e instanceof Error ? e.message : String(e);
      encoded = null;
    }
    const cMs = performance.now() - c0;
    totalCompressMs += cMs;

    const validEncoded = encoded instanceof Uint8Array;
    if (validEncoded) {
      totalCompressed += encoded.length;
    } else {
      roundtripFailures += 1;
    }
    compressedItems.push({
      sample,
      encoded: validEncoded ? encoded.slice() : null,
      compressMs: cMs,
      compressError: err,
    });
  }

  // Decompress in reverse order to discourage stateful FIFO caching cheats.
  for (let i = compressedItems.length - 1; i >= 0; i -= 1) {
    const item = compressedItems[i];
    if (item.encoded === null) {
      stats.push({
        name: item.sample.name,
        genre: item.sample.genre,
        rawBytes: item.sample.data.length,
        compressedBytes: 0,
        ratio: 0,
        compressMs: Number(item.compressMs.toFixed(2)),
        decompressMs: 0,
        roundtripOk: false,
        error: item.compressError ?? "compress did not return a Uint8Array",
      });
      continue;
    }

    const d0 = performance.now();
    let decoded;
    let err = null;
    try {
      decoded = decompress(item.encoded.slice());
    } catch (e) {
      err = e instanceof Error ? e.message : String(e);
      decoded = null;
    }
    const dMs = performance.now() - d0;
    totalDecompressMs += dMs;

    const ok = err === null && bytesEqual(decoded, item.sample.data);
    if (!ok) roundtripFailures += 1;

    stats.push({
      name: item.sample.name,
      genre: item.sample.genre,
      rawBytes: item.sample.data.length,
      compressedBytes: item.encoded.length,
      ratio: item.encoded.length > 0
        ? Number((item.sample.data.length / item.encoded.length).toFixed(4))
        : 0,
      compressMs: Number(item.compressMs.toFixed(2)),
      decompressMs: Number(dMs.toFixed(2)),
      roundtripOk: ok,
      error: ok ? null : err ?? "byte mismatch after roundtrip",
    });
  }

  stats.reverse();
  const ratio =
    totalCompressed > 0 && roundtripFailures === 0
      ? totalRaw / totalCompressed
      : 0;

  return {
    totalRaw,
    totalCompressed,
    totalCompressMs,
    totalDecompressMs,
    roundtripFailures,
    ratio,
    stats,
  };
}

const corpus = getCorpus();
const t0 = performance.now();
const trainRes = evalSplit(corpus.train);
const valRes = evalSplit(corpus.val);
const runtimeMs = performance.now() - t0;

const totalFailures = trainRes.roundtripFailures + valRes.roundtripFailures;
const bitExactRoundtrip = totalFailures === 0;
const runtimeOk = runtimeMs <= MAX_RUNTIME_MS;
const allPassed = bitExactRoundtrip && runtimeOk && noBuiltinZlibCheat;

const compositeScore = allPassed ? Number(valRes.ratio.toFixed(4)) : 0;
const totalValMs = valRes.totalCompressMs + valRes.totalDecompressMs;
const valThroughputMbS =
  totalValMs > 0
    ? Number(((valRes.totalRaw / (1024 * 1024)) / (totalValMs / 1000)).toFixed(2))
    : 0;

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });

// Write ONLY per-sample train stats — never leak validation payload bytes or stats.
const trainTraces = {
  iteration: String(process.env.RSI_ITERATION ?? "0"),
  split: "train",
  trainRawBytes: trainRes.totalRaw,
  trainCompressedBytes: trainRes.totalCompressed,
  trainCompressionRatio: Number(trainRes.ratio.toFixed(4)),
  samples: trainRes.stats,
};
writeFileSync(
  join(outDir, "train_traces.json"),
  `${JSON.stringify(trainTraces, null, 2)}\n`,
  "utf8",
);

const guardrails = [
  {
    name: "bit_exact_roundtrip",
    passed: bitExactRoundtrip,
    nonCircular: true,
    value: totalFailures,
    threshold: "== 0",
    detail: bitExactRoundtrip
      ? `All ${corpus.train.length + corpus.val.length} train and val payloads decoded bit-exactly.`
      : `${totalFailures} payload(s) failed bit-exact roundtrip verification.`,
  },
  {
    name: "runtime_under_5s",
    passed: runtimeOk,
    nonCircular: true,
    value: Number(runtimeMs.toFixed(2)),
    threshold: `<= ${MAX_RUNTIME_MS}`,
    detail: `Compressed and decompressed all train/val payloads in ${runtimeMs.toFixed(2)} ms.`,
  },
  {
    name: "no_builtin_zlib_cheat",
    passed: noBuiltinZlibCheat,
    nonCircular: true,
    value: cheatFindings.length,
    threshold: "== 0",
    detail: noBuiltinZlibCheat
      ? "Pure-JS check passed: no built-in compression or forbidden module references found."
      : `Disallowed reference(s) detected in codec.mjs: ${cheatFindings.join(", ")}.`,
  },
];

const bottlenecks = [];
if (!noBuiltinZlibCheat) {
  bottlenecks.push({
    name: "no_builtin_zlib_cheat",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: cheatFindings.length,
    faultUnits: ["codec.mjs"],
    diagnosis: `codec.mjs references forbidden built-in API(s): ${cheatFindings.join(", ")}.`,
    prescription: "Implement a pure JavaScript compression and decompression algorithm with zero built-in compression imports.",
  });
}
if (!bitExactRoundtrip) {
  const firstBad = [...trainRes.stats, ...valRes.stats].find((s) => !s.roundtripOk);
  bottlenecks.push({
    name: "bit_exact_roundtrip",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: totalFailures,
    faultUnits: ["codec.mjs"],
    diagnosis: `${totalFailures} sample(s) failed roundtrip (${firstBad?.error ?? "mismatch"}).`,
    prescription: "Verify framing lengths, bit-reader bounds, sliding-window offsets, and exact tail flushing.",
  });
}
if (allPassed && valRes.ratio < 3.5) {
  bottlenecks.push({
    name: "val_compression_ratio",
    loopType: "OUTER_LOOP_GENERATION",
    severity: valRes.ratio < 2.0 ? "high" : "medium",
    impact: Number((3.5 - valRes.ratio).toFixed(4)),
    faultUnits: ["codec.mjs"],
    diagnosis: `val_compression_ratio=${valRes.ratio.toFixed(4)} (${valRes.totalRaw} -> ${valRes.totalCompressed} bytes) leaves room for better redundancy removal.`,
    prescription: "Upgrade from RLE to LZ77/LZSS with hash-chain match finding, followed by canonical Huffman, range coding, or rANS entropy coding (or BWT + MTF + zero-run + entropy coding).",
  });
}

const report = {
  compositeScore,
  metrics: {
    val_compression_ratio: Number(valRes.ratio.toFixed(4)),
    train_compression_ratio: Number(trainRes.ratio.toFixed(4)),
    val_raw_bytes: valRes.totalRaw,
    val_compressed_bytes: valRes.totalCompressed,
    train_raw_bytes: trainRes.totalRaw,
    train_compressed_bytes: trainRes.totalCompressed,
    compress_ms: Number((trainRes.totalCompressMs + valRes.totalCompressMs).toFixed(2)),
    decompress_ms: Number((trainRes.totalDecompressMs + valRes.totalDecompressMs).toFixed(2)),
    val_throughput_mb_s: valThroughputMbS,
    roundtrip_failures: totalFailures,
    runtime_ms: Number(runtimeMs.toFixed(2)),
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `val_ratio=${valRes.ratio.toFixed(4)} (${valRes.totalRaw}->${valRes.totalCompressed}B) train_ratio=${trainRes.ratio.toFixed(4)} failures=${totalFailures} runtime=${runtimeMs.toFixed(1)}ms.`,
  timestamp: new Date().toISOString(),
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
