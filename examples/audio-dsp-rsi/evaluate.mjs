import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeWavPcm16, generateRawClips } from "./generate_raw_clips.mjs";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? resolve(process.env.RSI_WORKSPACE, "..")
  : EXAMPLE_DIR;

const CLIP_FILES = ["clip_01.wav", "clip_02.wav", "clip_03.wav", "clip_04.wav"];

const DEFAULTS = {
  targetRmsDbfs: null,
  removeDcOffset: false,
  fadeMs: 0,
  softLimiterCeiling: 1.0,
};

function loadJson(path, fallback) {
  if (!path || !existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8"));
}

function decodeWavPcm16(buffer) {
  if (buffer.length < 44) {
    throw new Error(`Invalid WAV buffer (length ${buffer.length} < 44)`);
  }
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Unsupported file: missing RIFF/WAVE header");
  }
  const sampleRate = buffer.readUInt32LE(24);
  const bitsPerSample = buffer.readUInt16LE(34);
  if (bitsPerSample !== 16) {
    throw new Error(`Unsupported bits per sample: ${bitsPerSample}`);
  }
  // Find 'data' chunk
  let offset = 12;
  let dataOffset = -1;
  let dataSize = 0;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    if (id === "data") {
      dataOffset = offset + 8;
      dataSize = Math.min(size, buffer.length - dataOffset);
      break;
    }
    offset += 8 + size;
  }
  if (dataOffset === -1) {
    throw new Error("Invalid WAV: missing data chunk");
  }
  const numSamples = Math.floor(dataSize / 2);
  const int16 = new Int16Array(numSamples);
  for (let i = 0; i < numSamples; i += 1) {
    int16[i] = buffer.readInt16LE(dataOffset + i * 2);
  }
  return { sampleRate, int16 };
}

function applySoftLimiter(samples, ceiling) {
  if (ceiling >= 1.0) return samples;
  const knee = ceiling * 0.75;
  const range = Math.max(1e-6, ceiling - knee);
  const out = new Float64Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i];
    const ax = Math.abs(x);
    if (ax <= knee) {
      out[i] = x;
    } else {
      const compressed = knee + range * Math.tanh((ax - knee) / range);
      out[i] = Math.sign(x) * Math.min(ceiling, compressed);
    }
  }
  return out;
}

function processSamples(int16Input, sampleRate, cfg) {
  const n = int16Input.length;
  let samples = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    samples[i] = int16Input[i] / 32767;
  }

  // 1. Optional DC offset removal
  if (cfg.removeDcOffset) {
    let mean = 0;
    for (let i = 0; i < n; i += 1) mean += samples[i];
    mean /= Math.max(1, n);
    for (let i = 0; i < n; i += 1) samples[i] -= mean;
  }

  // 2. Optional RMS normalization
  if (cfg.targetRmsDbfs !== null && Number.isFinite(cfg.targetRmsDbfs)) {
    let sumSq = 0;
    for (let i = 0; i < n; i += 1) sumSq += samples[i] * samples[i];
    const rms = Math.sqrt(sumSq / Math.max(1, n));
    if (rms > 1e-9) {
      const desiredRms = 10 ** (cfg.targetRmsDbfs / 20);
      const gain = desiredRms / rms;
      for (let i = 0; i < n; i += 1) samples[i] *= gain;
    }
  }

  // 3. Optional soft limiter (skipped when softLimiterCeiling >= 1.0)
  samples = applySoftLimiter(samples, cfg.softLimiterCeiling);

  // 4. Optional smooth raised-cosine fade-in / fade-out
  const fadeSamples = Math.min(Math.floor(n / 4), Math.round((cfg.fadeMs / 1000) * sampleRate));
  if (fadeSamples > 0) {
    for (let i = 0; i < fadeSamples; i += 1) {
      const w = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
      samples[i] *= w;
      samples[n - 1 - i] *= w;
    }
  }

  return samples;
}

function measureWavPcm(buffer) {
  const { sampleRate, int16 } = decodeWavPcm16(buffer);
  const n = int16.length;
  let sum = 0;
  let sumSq = 0;
  let clippedSamples = 0;
  let peakAbs = 0;

  for (let i = 0; i < n; i += 1) {
    const s = int16[i];
    const norm = s / 32767;
    sum += norm;
    sumSq += norm * norm;
    const absS = Math.abs(s);
    if (absS >= 32767) clippedSamples += 1;
    if (absS > peakAbs) peakAbs = absS;
  }

  const meanDc = Math.abs(sum / Math.max(1, n));
  const rms = Math.sqrt(sumSq / Math.max(1, n));
  const rmsDbfs = rms > 1e-9 ? 20 * Math.log10(rms) : -120;
  const peakDbfs = peakAbs > 0 ? 20 * Math.log10(peakAbs / 32767) : -120;

  const edgeSamples = Math.min(Math.floor(n / 2), Math.max(1, Math.round(0.002 * sampleRate)));
  let maxEdgeAmp = 0;
  for (let i = 0; i < edgeSamples; i += 1) {
    const startAmp = Math.abs(int16[i]) / 32767;
    const endAmp = Math.abs(int16[n - 1 - i]) / 32767;
    if (startAmp > maxEdgeAmp) maxEdgeAmp = startAmp;
    if (endAmp > maxEdgeAmp) maxEdgeAmp = endAmp;
  }

  return {
    sampleRate,
    numSamples: n,
    rmsDbfs: Number(rmsDbfs.toFixed(3)),
    peakDbfs: Number(peakDbfs.toFixed(3)),
    clippedSamples,
    dcOffset: Number(meanDc.toFixed(5)),
    edgeMaxAmp: Number(maxEdgeAmp.toFixed(5)),
  };
}

const rawEnvelope = loadJson(process.env.RSI_CANDIDATE_CONFIG, {});
const rawCfg = rawEnvelope.params ?? rawEnvelope;
const iteration = Number(rawEnvelope.iteration ?? process.env.RSI_ITERATION ?? 0);

const cfg = {
  targetRmsDbfs:
    rawCfg.targetRmsDbfs === null || rawCfg.targetRmsDbfs === undefined
      ? DEFAULTS.targetRmsDbfs
      : Number(rawCfg.targetRmsDbfs),
  removeDcOffset: Boolean(rawCfg.removeDcOffset ?? DEFAULTS.removeDcOffset),
  fadeMs: Number(rawCfg.fadeMs ?? DEFAULTS.fadeMs),
  softLimiterCeiling: Number(rawCfg.softLimiterCeiling ?? DEFAULTS.softLimiterCeiling),
};

const rawDir = existsSync(join(WORK_ROOT, "raw_clips"))
  ? join(WORK_ROOT, "raw_clips")
  : join(EXAMPLE_DIR, "raw_clips");

if (!existsSync(join(rawDir, CLIP_FILES[0]))) {
  generateRawClips(rawDir);
}

const iterOutDir = join(WORK_ROOT, "out", `iter_${iteration}`);
mkdirSync(iterOutDir, { recursive: true });

const clipReports = [];
let totalClipped = 0;
let maxEdgeAmp = 0;
let maxDcOffset = 0;
const rmsValues = [];

for (const filename of CLIP_FILES) {
  const inputPath = join(rawDir, filename);
  const inputBuf = readFileSync(inputPath);
  const decoded = decodeWavPcm16(inputBuf);
  const inputMetrics = measureWavPcm(inputBuf);

  const processed = processSamples(decoded.int16, decoded.sampleRate, cfg);
  const outputBuf = encodeWavPcm16(processed, decoded.sampleRate);
  const outputPath = join(iterOutDir, filename);
  writeFileSync(outputPath, outputBuf);

  // Re-read the written .wav file independently to measure final PCM samples
  const verifiedBuf = readFileSync(outputPath);
  const outputMetrics = measureWavPcm(verifiedBuf);

  totalClipped += outputMetrics.clippedSamples;
  if (outputMetrics.edgeMaxAmp > maxEdgeAmp) maxEdgeAmp = outputMetrics.edgeMaxAmp;
  if (outputMetrics.dcOffset > maxDcOffset) maxDcOffset = outputMetrics.dcOffset;
  rmsValues.push(outputMetrics.rmsDbfs);

  clipReports.push({
    file: filename,
    outputPath: `out/iter_${iteration}/${filename}`,
    bytes: verifiedBuf.length,
    before: inputMetrics,
    after: outputMetrics,
  });
}

const minRms = Math.min(...rmsValues);
const maxRms = Math.max(...rmsValues);
const loudnessSpreadDb = Number((maxRms - minRms).toFixed(3));
const meanRmsDb = Number((rmsValues.reduce((a, b) => a + b, 0) / rmsValues.length).toFixed(3));

const zeroClippedOk = totalClipped === 0;
const loudnessSpreadOk = loudnessSpreadDb <= 1.0;
const zeroClicksOk = maxEdgeAmp <= 0.02;
const dcOffsetOk = maxDcOffset <= 0.005;

// Composite score (0..100)
const clipScore = zeroClippedOk ? 100 : Math.max(0, 100 - Math.min(100, totalClipped * 0.1));
const spreadScore = Math.max(0, 100 - Math.max(0, loudnessSpreadDb - 0.5) * 6.5);
const clickScore = zeroClicksOk ? 100 : Math.max(0, 100 - (maxEdgeAmp / 0.02) * 15);
const dcScore = dcOffsetOk ? 100 : Math.max(0, 100 - (maxDcOffset / 0.005) * 8);

const compositeScore = Number(
  (clipScore * 0.3 + spreadScore * 0.3 + clickScore * 0.25 + dcScore * 0.15).toFixed(2),
);

const metrics = {
  total_clipped_samples: totalClipped,
  loudness_spread_db: loudnessSpreadDb,
  mean_rms_dbfs: meanRmsDb,
  max_edge_amp: Number(maxEdgeAmp.toFixed(5)),
  max_dc_offset: Number(maxDcOffset.toFixed(5)),
};

const guardrails = [
  {
    name: "zero_clipped_samples",
    passed: zeroClippedOk,
    nonCircular: true,
    value: totalClipped,
    threshold: "== 0",
    detail: zeroClippedOk
      ? "0 samples at or beyond +/-32767 across all 4 written WAV files"
      : `${totalClipped} clipped PCM samples detected in output WAV files`,
  },
  {
    name: "loudness_spread_ok",
    passed: loudnessSpreadOk,
    nonCircular: true,
    value: loudnessSpreadDb,
    threshold: "<= 1.0 dB",
    detail: `Measured RMS spread ${loudnessSpreadDb} dB across 4 clips (min ${minRms.toFixed(2)}, max ${maxRms.toFixed(2)} dBFS)`,
  },
  {
    name: "zero_boundary_clicks",
    passed: zeroClicksOk,
    nonCircular: true,
    value: Number(maxEdgeAmp.toFixed(5)),
    threshold: "<= 0.02",
    detail: `Max normalized amplitude in first/last 2ms: ${maxEdgeAmp.toFixed(5)}`,
  },
  {
    name: "dc_offset_ok",
    passed: dcOffsetOk,
    nonCircular: true,
    value: Number(maxDcOffset.toFixed(5)),
    threshold: "<= 0.005",
    detail: `Max normalized mean DC bias: ${maxDcOffset.toFixed(5)}`,
  },
];

const bottlenecks = [];
if (!zeroClippedOk) {
  bottlenecks.push({
    name: "sample_clipping",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "critical",
    impact: totalClipped,
    faultUnits: clipReports.filter((c) => c.after.clippedSamples > 0).map((c) => c.file),
    diagnosis: `Aggressive gain caused ${totalClipped} hard-clipped PCM samples.`,
    prescription: "Set targetRmsDbfs=-16.0 and enable softLimiterCeiling=0.891 (-1.0 dBFS).",
  });
}
if (!loudnessSpreadOk) {
  bottlenecks.push({
    name: "loudness_spread",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "high",
    impact: loudnessSpreadDb,
    faultUnits: CLIP_FILES,
    diagnosis: `Clip RMS loudness varies by ${loudnessSpreadDb} dB (> 1.0 dB target).`,
    prescription: "Enable RMS normalization with targetRmsDbfs=-16.0.",
  });
}
if (!zeroClicksOk) {
  bottlenecks.push({
    name: "boundary_clicks",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "high",
    impact: Number((maxEdgeAmp * 100).toFixed(2)),
    faultUnits: clipReports.filter((c) => c.after.edgeMaxAmp > 0.02).map((c) => c.file),
    diagnosis: `Abrupt clip boundaries peak at ${maxEdgeAmp.toFixed(4)} normalized amplitude.`,
    prescription: "Apply raised-cosine fade-in/fade-out with fadeMs=25.",
  });
}
if (!dcOffsetOk) {
  bottlenecks.push({
    name: "dc_offset",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "medium",
    impact: Number((maxDcOffset * 100).toFixed(2)),
    faultUnits: clipReports.filter((c) => c.after.dcOffset > 0.005).map((c) => c.file),
    diagnosis: `DC offset bias ${maxDcOffset.toFixed(5)} exceeds 0.005 threshold.`,
    prescription: "Enable removeDcOffset=true before RMS normalization.",
  });
}

const outDir = join(WORK_ROOT, "out");
writeFileSync(
  join(outDir, "dsp_report.json"),
  `${JSON.stringify(
    {
      iteration,
      config: cfg,
      summary: {
        ...metrics,
        compositeScore,
      },
      guardrails,
      clips: clipReports,
    },
    null,
    2,
  )}\n`,
  "utf8",
);

const report = {
  compositeScore,
  metrics,
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `spread=${loudnessSpreadDb}dB, clipped=${totalClipped}, edgeMax=${maxEdgeAmp.toFixed(5)}, dcMax=${maxDcOffset.toFixed(5)}`,
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
