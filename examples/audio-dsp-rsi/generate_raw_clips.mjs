import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));
const SAMPLE_RATE = 16000;
const DURATION_SEC = 1.0;
const NUM_SAMPLES = Math.round(SAMPLE_RATE * DURATION_SEC);
const CHANNELS = 1;
const BITS_PER_SAMPLE = 16;

const CLIPS = [
  { name: "clip_01.wav", f0: 196.0, targetRmsDbfs: -18.0, dcOffset: 0.0, cadenceHz: 3.2 },
  { name: "clip_02.wav", f0: 220.0, targetRmsDbfs: -26.0, dcOffset: 0.0, cadenceHz: 2.7 },
  { name: "clip_03.wav", f0: 174.61, targetRmsDbfs: -11.0, dcOffset: 0.06, cadenceHz: 3.8 },
  { name: "clip_04.wav", f0: 246.94, targetRmsDbfs: -21.0, dcOffset: 0.0, cadenceHz: 2.9 },
];

export function encodeWavPcm16(samples, sampleRate = SAMPLE_RATE) {
  const dataBytes = samples.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  // RIFF header
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8, "ascii");

  // fmt subchunk
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  buf.writeUInt16LE(CHANNELS, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * CHANNELS * (BITS_PER_SAMPLE / 8), 28); // ByteRate
  buf.writeUInt16LE(CHANNELS * (BITS_PER_SAMPLE / 8), 32); // BlockAlign
  buf.writeUInt16LE(BITS_PER_SAMPLE, 34);

  // data subchunk
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = Math.round(clamped < 0 ? clamped * 32768 : clamped * 32767);
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, int16)), 44 + i * 2);
  }
  return buf;
}

function synthesizeClip({ f0, targetRmsDbfs, dcOffset, cadenceHz }) {
  const raw = new Float64Array(NUM_SAMPLES);
  let sumSq = 0;

  for (let i = 0; i < NUM_SAMPLES; i += 1) {
    const t = i / SAMPLE_RATE;
    // Cosine phase deliberately causes non-zero boundary discontinuity (audible click/pop)
    const harmonic =
      0.52 * Math.cos(2 * Math.PI * f0 * t + 0.15) +
      0.27 * Math.cos(2 * Math.PI * (f0 * 2) * t + 0.4) +
      0.14 * Math.sin(2 * Math.PI * (f0 * 3) * t + 0.9) +
      0.07 * Math.cos(2 * Math.PI * (f0 * 4) * t);

    // Gentle voice-like cadence envelope that stays non-zero at t=0 and t=1.0
    const envelope = 0.65 + 0.35 * Math.cos(2 * Math.PI * cadenceHz * t);
    const val = harmonic * envelope;
    raw[i] = val;
    sumSq += val * val;
  }

  const currentRms = Math.sqrt(sumSq / NUM_SAMPLES);
  const desiredRms = 10 ** (targetRmsDbfs / 20);
  const gain = currentRms > 0 ? desiredRms / currentRms : 1;

  for (let i = 0; i < NUM_SAMPLES; i += 1) {
    raw[i] = raw[i] * gain + dcOffset;
  }
  return raw;
}

export function generateRawClips(outDir) {
  mkdirSync(outDir, { recursive: true });
  const written = [];
  for (const spec of CLIPS) {
    const samples = synthesizeClip(spec);
    const wav = encodeWavPcm16(samples, SAMPLE_RATE);
    const filePath = join(outDir, spec.name);
    writeFileSync(filePath, wav);
    written.push({
      file: spec.name,
      path: filePath,
      bytes: wav.length,
      targetRmsDbfs: spec.targetRmsDbfs,
      dcOffset: spec.dcOffset,
    });
  }
  return written;
}

const isDirectRun =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const outDir = resolve(process.argv[2] ?? join(EXAMPLE_DIR, "raw_clips"));
  const files = generateRawClips(outDir);
  process.stdout.write(`${JSON.stringify({ outDir, sampleRate: SAMPLE_RATE, clips: files }, null, 2)}\n`);
}
