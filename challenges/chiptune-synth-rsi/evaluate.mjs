import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

const FFMPEG_BIN = existsSync("/opt/homebrew/bin/ffmpeg")
  ? "/opt/homebrew/bin/ffmpeg"
  : "ffmpeg";

const SAMPLE_RATE = 22050;
const DURATION_SEC = 8;
const EXPECTED_SAMPLES = SAMPLE_RATE * DURATION_SEC; // 176400
const MAX_PEAK = 0.98;
const MAX_DC_OFFSET = 0.02;
const MAX_LOOP_JUMP = 0.05;
const MAX_RUNTIME_MS = 5000;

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

function quantile(sorted, q) {
  if (sorted.length === 0) return 0;
  const pos = clamp(q, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  const frac = pos - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

function cosineSimilarity(a, b) {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA <= 1e-12 || normB <= 1e-12) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function shannonEntropy(vec) {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) sum += Math.max(0, vec[i]);
  if (sum <= 1e-12) return 0;
  let h = 0;
  for (let i = 0; i < vec.length; i++) {
    const p = Math.max(0, vec[i]) / sum;
    if (p > 1e-12) h -= p * Math.log2(p);
  }
  return h;
}

/**
 * In-place radix-2 Cooley-Tukey FFT. Length must be a power of 2.
 */
function fftInPlace(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (-2 * Math.PI) / len;
    const wStepRe = Math.cos(angle);
    const wStepIm = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uIdx = i + j;
        const vIdx = uIdx + half;
        const tRe = wRe * re[vIdx] - wIm * im[vIdx];
        const tIm = wRe * im[vIdx] + wIm * re[vIdx];
        re[vIdx] = re[uIdx] - tRe;
        im[vIdx] = im[uIdx] - tIm;
        re[uIdx] += tRe;
        im[uIdx] += tIm;
        const nextRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextRe;
      }
    }
  }
}

function makeHannWindow(size) {
  const win = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
  }
  return win;
}

function freqToMidi(freq) {
  return 69 + 12 * Math.log2(freq / 440);
}

/**
 * Encode mono 16-bit PCM RIFF/WAVE file without external dependencies.
 */
function writeWav16Mono(filePath, samples, sampleRate) {
  const n = samples.length;
  const dataSize = n * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);

  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample

  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < n; i++) {
    const raw = Number.isFinite(samples[i]) ? samples[i] : 0;
    const s = clamp(raw, -1, 1);
    const pcm = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
    buf.writeInt16LE(clamp(pcm, -32768, 32767), 44 + i * 2);
  }

  writeFileSync(filePath, buf);
}

function renderSpectrogramAndVideo(wavPath, outDir, iterTag) {
  const latestSpec = join(outDir, "latest_spectrogram.png");
  const iterSpec = join(outDir, `iter_${iterTag}_spectrogram.png`);

  const specRes = spawnSync(
    FFMPEG_BIN,
    [
      "-y",
      "-i",
      wavPath,
      "-lavfi",
      "showspectrumpic=s=800x400:legend=1:color=magma",
      latestSpec,
    ],
    { encoding: "utf8", timeout: 20_000 },
  );

  let specOk = specRes.status === 0 && existsSync(latestSpec);
  if (specOk) {
    copyFileSync(latestSpec, iterSpec);
  }

  const latestMp4 = join(outDir, "latest_visualizer.mp4");
  const iterMp4 = join(outDir, `iter_${iterTag}_visualizer.mp4`);

  const mp4Res = spawnSync(
    FFMPEG_BIN,
    [
      "-y",
      "-i",
      wavPath,
      "-filter_complex",
      "[0:a]showspectrum=s=800x260:mode=combined:color=magma:slide=scroll:scale=log:fps=24[spec];[0:a]showwaves=s=800x140:mode=line:rate=24:colors=0x5ce1e6[wave];[spec][wave]vstack=inputs=2[v]",
      "-map",
      "[v]",
      "-map",
      "0:a",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-shortest",
      "-movflags",
      "+faststart",
      latestMp4,
    ],
    { encoding: "utf8", timeout: 30_000 },
  );

  let mp4Ok = mp4Res.status === 0 && existsSync(latestMp4);
  if (mp4Ok) {
    copyFileSync(latestMp4, iterMp4);
  }

  return {
    specOk,
    specDetail: specOk
      ? "ok"
      : specRes.error?.message || specRes.stderr?.trim() || `exit ${specRes.status}`,
    mp4Ok,
    mp4Detail: mp4Ok
      ? "ok"
      : mp4Res.error?.message || mp4Res.stderr?.trim() || `exit ${mp4Res.status}`,
  };
}

function emitFailureReport(reason, detail) {
  const report = {
    compositeScore: 0,
    metrics: {
      sample_count: 0,
      runtime_ms: 0,
      peak_abs: 0,
      dc_offset: 0,
      loop_jump: 0,
      rms_dbfs: -96,
      crest_factor_db: 0,
      loudness_and_dynamics: 0,
      multi_band_spectrum: 0,
      melodic_pitch_variety: 0,
      rhythmic_pulse_and_groove: 0,
      harmonic_clarity_and_structure: 0,
    },
    guardrails: [
      {
        name: "valid_audio_length",
        passed: false,
        nonCircular: true,
        value: 0,
        threshold: EXPECTED_SAMPLES,
        detail: `${reason}: ${detail}`,
      },
      {
        name: "zero_clipping",
        passed: false,
        nonCircular: true,
        value: 0,
        threshold: `<= ${MAX_PEAK}`,
        detail: "Skipped due to invalid synthesis output.",
      },
      {
        name: "no_dc_offset",
        passed: false,
        nonCircular: true,
        value: 0,
        threshold: `<= ${MAX_DC_OFFSET}`,
        detail: "Skipped due to invalid synthesis output.",
      },
      {
        name: "seamless_audio_loop",
        passed: false,
        nonCircular: true,
        value: 0,
        threshold: `<= ${MAX_LOOP_JUMP}`,
        detail: "Skipped due to invalid synthesis output.",
      },
      {
        name: "runtime_under_5s",
        passed: false,
        nonCircular: true,
        value: 0,
        threshold: `<= ${MAX_RUNTIME_MS}`,
        detail: "Skipped due to invalid synthesis output.",
      },
    ],
    bottlenecks: [
      {
        name: "valid_audio_length",
        loopType: "OUTER_LOOP_GENERATION",
        severity: "critical",
        impact: 100,
        faultUnits: ["compose.mjs"],
        diagnosis: `${reason}: ${detail}`,
        prescription:
          "Fix compose.mjs so renderTrack(22050, 8) returns a Float32Array of 176400 finite samples in [-1, 1].",
      },
    ],
    graderVersion: "1.0.0",
    summary: `SYNTH FAILED: ${reason}`,
    timestamp: new Date().toISOString(),
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

function analyzeDsp(samples, sampleRate) {
  const n = samples.length;

  // --- Global time-domain stats ---
  let sum = 0;
  let sumSq = 0;
  let peak = 0;
  let clippedCount = 0;
  let nonFiniteCount = 0;

  for (let i = 0; i < n; i++) {
    const v = samples[i];
    if (!Number.isFinite(v)) {
      nonFiniteCount++;
      continue;
    }
    const av = Math.abs(v);
    if (av > peak) peak = av;
    if (av > MAX_PEAK) clippedCount++;
    sum += v;
    sumSq += v * v;
  }

  const validCount = Math.max(1, n - nonFiniteCount);
  const dcOffset = sum / validCount;
  const rms = Math.sqrt(sumSq / validCount);
  const rmsDbfs = rms > 1e-9 ? 20 * Math.log10(rms) : -96;
  const crestFactorDb =
    rms > 1e-9 && peak > 1e-9 ? 20 * Math.log10(peak / rms) : 0;
  const loopJump =
    n >= 2 && Number.isFinite(samples[0]) && Number.isFinite(samples[n - 1])
      ? Math.abs(samples[0] - samples[n - 1])
      : 1;

  // --- Axis 1: loudness_and_dynamics (0..20) ---
  // Target healthy chiptune loudness: -18 to -10 dBFS (8 pts)
  let loudnessSub = 0;
  if (rmsDbfs >= -18 && rmsDbfs <= -10) {
    loudnessSub = 8;
  } else if (rmsDbfs < -18) {
    loudnessSub = clamp((rmsDbfs - -40) / (-18 - -40), 0, 1) * 8;
  } else {
    loudnessSub = clamp((-2 - rmsDbfs) / (-2 - -10), 0, 1) * 8;
  }

  // Crest factor: real dynamic music sits around 7..18 dB (6 pts)
  let crestSub = 0;
  if (crestFactorDb >= 7 && crestFactorDb <= 18) {
    crestSub = 6;
  } else if (crestFactorDb < 7) {
    crestSub = clamp((crestFactorDb - 1) / (7 - 1), 0, 1) * 6;
  } else {
    crestSub = clamp((28 - crestFactorDb) / (28 - 18), 0, 1) * 6;
  }

  // 16th-note window RMS dynamic variation (128 windows over 8s = 62.5ms each) (6 pts)
  const dynWindows = 128;
  const dynSize = Math.floor(n / dynWindows);
  const dynRms = new Float64Array(dynWindows);
  for (let w = 0; w < dynWindows; w++) {
    let acc = 0;
    const start = w * dynSize;
    const end = Math.min(n, start + dynSize);
    for (let i = start; i < end; i++) {
      const s = Number.isFinite(samples[i]) ? samples[i] : 0;
      acc += s * s;
    }
    dynRms[w] = Math.sqrt(acc / Math.max(1, end - start));
  }
  const dynMean = mean(dynRms);
  const dynCv = dynMean > 1e-9 ? stdDev(dynRms, dynMean) / dynMean : 0;
  let envDynSub = 0;
  if (dynCv >= 0.25 && dynCv <= 0.85) {
    envDynSub = 6;
  } else if (dynCv < 0.25) {
    envDynSub = clamp(dynCv / 0.25, 0, 1) * 6;
  } else {
    envDynSub = clamp((1.6 - dynCv) / (1.6 - 0.85), 0, 1) * 6;
  }

  const loudnessDynamicsScore = clamp(loudnessSub + crestSub + envDynSub, 0, 20);

  // --- Axis 2: multi_band_spectrum (0..20) via 1024-pt Hann STFT ---
  const fftSize = 1024;
  const hop = 512;
  const hann = makeHannWindow(fftSize);
  const binHz = sampleRate / fftSize;
  const halfBins = fftSize >> 1;

  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);

  let totalBass = 0;
  let totalMid = 0;
  let totalHigh = 0;
  const highFrameEnergies = [];
  const bassFrameEnergies = [];
  const logBandProfilesA = new Float64Array(8);
  const logBandProfilesB = new Float64Array(8);

  const halfSamples = n >> 1;
  // 8 log-spaced frequency edges from 60 Hz to 8000 Hz
  const logEdges = [60, 110, 200, 370, 680, 1250, 2300, 4250, 8000];

  for (let start = 0; start + fftSize <= n; start += hop) {
    for (let i = 0; i < fftSize; i++) {
      const s = Number.isFinite(samples[start + i]) ? samples[start + i] : 0;
      re[i] = s * hann[i];
      im[i] = 0;
    }
    fftInPlace(re, im);

    let fBass = 0;
    let fMid = 0;
    let fHigh = 0;
    const targetLog = start + (fftSize >> 1) < halfSamples ? logBandProfilesA : logBandProfilesB;

    for (let k = 1; k < halfBins; k++) {
      const freq = k * binHz;
      if (freq < 60 || freq > 8000) continue;
      const p = re[k] * re[k] + im[k] * im[k];
      if (freq < 250) {
        fBass += p;
      } else if (freq < 1600) {
        fMid += p;
      } else {
        fHigh += p;
      }
      for (let b = 0; b < 8; b++) {
        if (freq >= logEdges[b] && freq < logEdges[b + 1]) {
          targetLog[b] += p;
          break;
        }
      }
    }

    totalBass += fBass;
    totalMid += fMid;
    totalHigh += fHigh;
    highFrameEnergies.push(Math.sqrt(fHigh));
    bassFrameEnergies.push(Math.sqrt(fBass));
  }

  const totalSpec = totalBass + totalMid + totalHigh;
  const bassRatio = totalSpec > 1e-12 ? totalBass / totalSpec : 0;
  const midRatio = totalSpec > 1e-12 ? totalMid / totalSpec : 0;
  const highRatio = totalSpec > 1e-12 ? totalHigh / totalSpec : 0;

  // Balanced energy across all 3 bands (14 pts)
  const scoreBand = (ratio, lo, hi, fullPts) => {
    if (ratio >= lo && ratio <= hi) return fullPts;
    if (ratio < lo) return clamp(ratio / Math.max(1e-6, lo), 0, 1) * fullPts;
    return clamp((1 - ratio) / Math.max(1e-6, 1 - hi), 0, 1) * fullPts;
  };
  const bassBandSub = scoreBand(bassRatio, 0.14, 0.52, 5);
  const midBandSub = scoreBand(midRatio, 0.22, 0.62, 5);
  const highBandSub = scoreBand(highRatio, 0.08, 0.45, 4);

  // Temporal modulation in high band (hi-hats/snares/bright transients) & bass band (6 pts)
  const highMean = mean(highFrameEnergies);
  const highCv = highMean > 1e-9 ? stdDev(highFrameEnergies, highMean) / highMean : 0;
  const bassMean = mean(bassFrameEnergies);
  const bassCv = bassMean > 1e-9 ? stdDev(bassFrameEnergies, bassMean) / bassMean : 0;
  const highVarSub = clamp(highCv / 0.45, 0, 1) * 3.5;
  const bassVarSub = clamp(bassCv / 0.35, 0, 1) * 2.5;

  const multiBandScore = clamp(
    bassBandSub + midBandSub + highBandSub + highVarSub + bassVarSub,
    0,
    20,
  );

  // --- Axis 3: melodic_pitch_variety (0..20) via 32 windows x 2048-pt FFT ---
  const melWindows = 32;
  const melWinSize = Math.floor(n / melWindows); // 5512 samples (0.25s)
  const melFftSize = 2048;
  const melHann = makeHannWindow(melFftSize);
  const melBinHz = sampleRate / melFftSize;
  const melHalf = melFftSize >> 1;
  const melRe = new Float64Array(melFftSize);
  const melIm = new Float64Array(melFftSize);

  const detectedMidi = [];
  const chromaTotal = new Float64Array(12);
  const chromaA = new Float64Array(12);
  const chromaB = new Float64Array(12);
  const winChroma = [];
  const winEnergy = new Float64Array(melWindows);

  for (let w = 0; w < melWindows; w++) {
    const winStart = w * melWinSize;
    const center = winStart + ((melWinSize - melFftSize) >> 1);
    const start = clamp(center, 0, Math.max(0, n - melFftSize));

    let energyAcc = 0;
    for (let i = 0; i < melFftSize; i++) {
      const s = Number.isFinite(samples[start + i]) ? samples[start + i] : 0;
      energyAcc += s * s;
      melRe[i] = s * melHann[i];
      melIm[i] = 0;
    }
    winEnergy[w] = Math.sqrt(energyAcc / melFftSize);
    fftInPlace(melRe, melIm);

    // Find strongest pitched peak in melody range (200..1800 Hz)
    let bestBin = -1;
    let bestMag = 0;
    const cVec = new Float64Array(12);

    for (let k = 1; k < melHalf; k++) {
      const freq = k * melBinHz;
      if (freq < 65 || freq > 2093) continue;
      const mag = melRe[k] * melRe[k] + melIm[k] * melIm[k];

      // Build 12-bin chromagram
      const midi = freqToMidi(freq);
      const pc = ((Math.round(midi) % 12) + 12) % 12;
      cVec[pc] += mag;
      chromaTotal[pc] += mag;
      if (w < melWindows / 2) {
        chromaA[pc] += mag;
      } else {
        chromaB[pc] += mag;
      }

      if (freq >= 200 && freq <= 1800 && mag > bestMag) {
        bestMag = mag;
        bestBin = k;
      }
    }

    winChroma.push(cVec);

    if (bestBin > 0 && winEnergy[w] > 0.015) {
      // Parabolic interpolation for sub-bin frequency accuracy
      let refined = bestBin;
      if (bestBin > 1 && bestBin < melHalf - 1) {
        const l = Math.log(
          Math.max(1e-12, melRe[bestBin - 1] ** 2 + melIm[bestBin - 1] ** 2),
        );
        const c = Math.log(
          Math.max(1e-12, melRe[bestBin] ** 2 + melIm[bestBin] ** 2),
        );
        const r = Math.log(
          Math.max(1e-12, melRe[bestBin + 1] ** 2 + melIm[bestBin + 1] ** 2),
        );
        const denom = l - 2 * c + r;
        if (Math.abs(denom) > 1e-6) {
          refined = bestBin + clamp((0.5 * (l - r)) / denom, -0.5, 0.5);
        }
      }
      const peakFreq = refined * melBinHz;
      detectedMidi.push(Math.round(freqToMidi(peakFreq)));
    } else {
      detectedMidi.push(-1);
    }
  }

  const pitchedNotes = detectedMidi.filter((m) => m >= 0);
  const uniqueNotes = new Set(pitchedNotes).size;
  let pitchTransitions = 0;
  for (let i = 1; i < detectedMidi.length; i++) {
    if (
      detectedMidi[i] >= 0 &&
      detectedMidi[i - 1] >= 0 &&
      Math.abs(detectedMidi[i] - detectedMidi[i - 1]) >= 1
    ) {
      pitchTransitions++;
    }
  }

  const chromaEntropyNorm = shannonEntropy(chromaTotal) / Math.log2(12);

  // Distinct melody notes: 1 -> 0, 2 -> ~2, >= 6 -> 10 pts
  const uniqueNoteSub = clamp((uniqueNotes - 1) / 5, 0, 1) * 10;
  // Melodic transitions: 0 -> 0, >= 12 -> 5 pts
  const transitionSub = clamp(pitchTransitions / 12, 0, 1) * 5;
  // Pitch-class entropy: rewards musical scale/chord richness [0.40..0.88] (penalizes 1-note & noise)
  let entropySub = 0;
  if (chromaEntropyNorm >= 0.4 && chromaEntropyNorm <= 0.88) {
    entropySub = 5;
  } else if (chromaEntropyNorm < 0.4) {
    entropySub = clamp((chromaEntropyNorm - 0.1) / (0.4 - 0.1), 0, 1) * 5;
  } else {
    entropySub = clamp((1.0 - chromaEntropyNorm) / (1.0 - 0.88), 0, 1) * 5;
  }

  const melodicVarietyScore = clamp(
    uniqueNoteSub + transitionSub + entropySub,
    0,
    20,
  );

  // --- Axis 4: rhythmic_pulse_and_groove (0..20) ---
  // Onset envelope at ~10ms hop (220 samples -> 801 frames)
  const envHop = 220;
  const envLen = Math.floor(n / envHop);
  const envRms = new Float64Array(envLen);
  for (let f = 0; f < envLen; f++) {
    const start = f * envHop;
    let acc = 0;
    for (let i = 0; i < envHop; i++) {
      const s = Number.isFinite(samples[start + i]) ? samples[start + i] : 0;
      acc += s * s;
    }
    envRms[f] = Math.sqrt(acc / envHop);
  }

  // Half-wave rectified onset novelty curve
  const onset = new Float64Array(envLen);
  for (let f = 1; f < envLen; f++) {
    const diff = envRms[f] - envRms[f - 1];
    onset[f] = diff > 0 ? diff : 0;
  }

  const onsetMean = mean(onset);
  const onsetCentered = new Float64Array(envLen);
  let onsetVar = 0;
  for (let f = 0; f < envLen; f++) {
    const d = onset[f] - onsetMean;
    onsetCentered[f] = d;
    onsetVar += d * d;
  }

  const autocorrAt = (lag) => {
    if (onsetVar <= 1e-12 || lag <= 0 || lag >= envLen) return 0;
    let sumProd = 0;
    let norm0 = 0;
    let norm1 = 0;
    const count = envLen - lag;
    for (let f = 0; f < count; f++) {
      const a = onsetCentered[f];
      const b = onsetCentered[f + lag];
      sumProd += a * b;
      norm0 += a * a;
      norm1 += b * b;
    }
    if (norm0 <= 1e-12 || norm1 <= 1e-12) return 0;
    return sumProd / Math.sqrt(norm0 * norm1);
  };

  // Search musical beat lags between 90 BPM and 180 BPM
  const fps = sampleRate / envHop; // ~100.227 Hz
  const minBeatLag = Math.floor((60 / 180) * fps); // ~33 frames (333ms)
  const maxBeatLag = Math.ceil((60 / 90) * fps); // ~67 frames (667ms)

  let bestBeatCorr = 0;
  let bestBeatLag = Math.round(0.5 * fps);
  for (let lag = minBeatLag; lag <= maxBeatLag; lag++) {
    const c = autocorrAt(lag);
    if (c > bestBeatCorr) {
      bestBeatCorr = c;
      bestBeatLag = lag;
    }
  }
  const estimatedBpm = (60 * fps) / bestBeatLag;
  const subLagHalf = Math.round(bestBeatLag / 2);
  const subLagDouble = bestBeatLag * 2;
  const subdivisionCorr = Math.max(
    0,
    autocorrAt(subLagHalf),
    autocorrAt(subLagDouble),
  );

  // Rhythmic contrast via P90/P25 on 16th-note RMS windows
  const sortedDyn = Array.from(dynRms).sort((a, b) => a - b);
  const p25 = quantile(sortedDyn, 0.25);
  const p90 = quantile(sortedDyn, 0.9);
  const contrastRatio = p25 > 1e-6 ? p90 / p25 : p90 > 0.02 ? 4 : 1;

  // Beat periodicity (10 pts), grid/subdivision alignment (5 pts), rhythmic contrast (5 pts)
  const beatSub = clamp((bestBeatCorr - 0.05) / (0.45 - 0.05), 0, 1) * 10;
  const gridSub = clamp((subdivisionCorr - 0.05) / (0.4 - 0.05), 0, 1) * 5;
  const contrastSub = clamp((contrastRatio - 1.1) / (2.4 - 1.1), 0, 1) * 5;

  const rhythmScore = clamp(beatSub + gridSub + contrastSub, 0, 20);

  // --- Axis 5: harmonic_clarity_and_structure (0..20) ---
  // Global coherence between first 4s (A) and second 4s (B)
  const chromaSimAB = cosineSimilarity(chromaA, chromaB);
  const logSimAB = cosineSimilarity(logBandProfilesA, logBandProfilesB);
  const globalSimAB = 0.6 * chromaSimAB + 0.4 * logSimAB;

  // Phrase-level variation: compare aligned 0.25s windows between A (0..15) and B (16..31)
  const halfWins = melWindows >> 1; // 16
  let alignedChromaSimSum = 0;
  let alignedEnergyDiffSum = 0;
  for (let w = 0; w < halfWins; w++) {
    alignedChromaSimSum += cosineSimilarity(winChroma[w], winChroma[w + halfWins]);
    const eA = winEnergy[w];
    const eB = winEnergy[w + halfWins];
    const maxE = Math.max(eA, eB, 1e-6);
    alignedEnergyDiffSum += Math.abs(eA - eB) / maxE;
  }
  const alignedChromaSim = alignedChromaSimSum / halfWins;
  const alignedEnergyDiff = alignedEnergyDiffSum / halfWins;
  // Combine pitch variation & contour variation (0 = identical loop, 1 = completely different)
  const phraseVariation = clamp(
    0.75 * (1 - alignedChromaSim) + 0.25 * alignedEnergyDiff,
    0,
    1,
  );

  // Tonality / harmonic clarity: share of chroma energy in top 5 pitch classes
  const sortedChroma = Array.from(chromaTotal).sort((a, b) => b - a);
  const totalChromaEnergy = sortedChroma.reduce((a, b) => a + b, 0);
  const top5Share =
    totalChromaEnergy > 1e-12
      ? sortedChroma.slice(0, 5).reduce((a, b) => a + b, 0) / totalChromaEnergy
      : 0;

  // 1) Coherence (6 pts): shared key/timbre across A and B (only credited when A and B actually differ)
  let coherenceSub = 0;
  if (phraseVariation < 0.02) {
    coherenceSub = 0;
  } else if (globalSimAB >= 0.55) {
    coherenceSub = 6;
  } else {
    coherenceSub = clamp(globalSimAB / 0.55, 0, 1) * 6;
  }

  // 2) Phrase A/B development (8 pts): identical A==B gets 0; sweet spot 0.16..0.68 gets 8
  let developmentSub = 0;
  if (phraseVariation < 0.02) {
    developmentSub = 0;
  } else if (phraseVariation < 0.16) {
    developmentSub = clamp((phraseVariation - 0.02) / (0.16 - 0.02), 0, 1) * 8;
  } else if (phraseVariation <= 0.68) {
    developmentSub = 8;
  } else {
    developmentSub = clamp((1 - phraseVariation) / (1 - 0.68), 0, 1) * 8;
  }

  // 3) Tonality / harmonic clarity (6 pts): white noise has top5Share ~ 5/12 = 0.417; musical scale >= 0.62
  const tonalitySub = clamp((top5Share - 0.42) / (0.72 - 0.42), 0, 1) * 6;

  const structureScore = clamp(
    coherenceSub + developmentSub + tonalitySub,
    0,
    20,
  );

  const compositeScore = round2(
    loudnessDynamicsScore +
      multiBandScore +
      melodicVarietyScore +
      rhythmScore +
      structureScore,
  );

  return {
    nonFiniteCount,
    clippedCount,
    peak,
    dcOffset,
    rms,
    rmsDbfs,
    crestFactorDb,
    loopJump,
    dynCv,
    bassRatio,
    midRatio,
    highRatio,
    highCv,
    bassCv,
    uniqueNotes,
    pitchTransitions,
    chromaEntropyNorm,
    bestBeatCorr,
    subdivisionCorr,
    estimatedBpm,
    contrastRatio,
    globalSimAB,
    phraseVariation,
    top5Share,
    loudnessDynamicsScore,
    multiBandScore,
    melodicVarietyScore,
    rhythmScore,
    structureScore,
    compositeScore,
  };
}

async function main() {
  const outDir = join(WORK_ROOT, "out");
  mkdirSync(outDir, { recursive: true });
  const iterTag = String(process.env.RSI_ITERATION ?? "0").replace(
    /[^a-zA-Z0-9_-]/g,
    "",
  );

  const composePath = join(CHALLENGE_DIR, "compose.mjs");
  if (!existsSync(composePath)) {
    emitFailureReport("compose.mjs missing", composePath);
    return;
  }

  let mod;
  try {
    mod = await import(`${pathToFileURL(composePath).href}?t=${Date.now()}`);
  } catch (err) {
    emitFailureReport(
      "Failed to import compose.mjs",
      err instanceof Error ? err.message : String(err),
    );
    return;
  }

  if (typeof mod.renderTrack !== "function") {
    emitFailureReport(
      "Missing renderTrack export",
      "compose.mjs must export function renderTrack(sampleRate, durationSec)",
    );
    return;
  }

  let samples;
  let runtimeMs = 0;
  try {
    const t0 = performance.now();
    samples = mod.renderTrack(SAMPLE_RATE, DURATION_SEC);
    runtimeMs = performance.now() - t0;
  } catch (err) {
    emitFailureReport(
      "renderTrack threw exception",
      err instanceof Error ? err.message : String(err),
    );
    return;
  }

  const isBufferLike =
    samples instanceof Float32Array ||
    (Array.isArray(samples) && samples.length > 0);
  if (!isBufferLike) {
    emitFailureReport(
      "Invalid return type",
      `Expected Float32Array of length ${EXPECTED_SAMPLES}`,
    );
    return;
  }

  // Always write inspection artifacts if we have audio samples
  const latestWav = join(outDir, "latest_track.wav");
  const iterWav = join(outDir, `iter_${iterTag}_track.wav`);
  writeWav16Mono(latestWav, samples, SAMPLE_RATE);
  copyFileSync(latestWav, iterWav);
  const media = renderSpectrogramAndVideo(latestWav, outDir, iterTag);

  const dsp = analyzeDsp(samples, SAMPLE_RATE);

  const lengthOk =
    samples.length === EXPECTED_SAMPLES && dsp.nonFiniteCount === 0;
  const zeroClipOk = dsp.peak <= MAX_PEAK && dsp.clippedCount === 0;
  const noDcOk = Math.abs(dsp.dcOffset) <= MAX_DC_OFFSET;
  const seamlessLoopOk = dsp.loopJump <= MAX_LOOP_JUMP;
  const runtimeOk = runtimeMs <= MAX_RUNTIME_MS;

  const guardrails = [
    {
      name: "valid_audio_length",
      passed: lengthOk,
      nonCircular: true,
      value: samples.length,
      threshold: EXPECTED_SAMPLES,
      detail: `${samples.length} samples (${dsp.nonFiniteCount} non-finite). wav=ok spectrogram=${media.specOk ? "ok" : media.specDetail} mp4=${media.mp4Ok ? "ok" : media.mp4Detail}.`,
    },
    {
      name: "zero_clipping",
      passed: zeroClipOk,
      nonCircular: true,
      value: round4(dsp.peak),
      threshold: `<= ${MAX_PEAK}`,
      detail: `peak=${dsp.peak.toFixed(4)}, clipped_samples=${dsp.clippedCount}.`,
    },
    {
      name: "no_dc_offset",
      passed: noDcOk,
      nonCircular: true,
      value: round4(Math.abs(dsp.dcOffset)),
      threshold: `<= ${MAX_DC_OFFSET}`,
      detail: `mean=${dsp.dcOffset.toFixed(5)}.`,
    },
    {
      name: "seamless_audio_loop",
      passed: seamlessLoopOk,
      nonCircular: true,
      value: round4(dsp.loopJump),
      threshold: `<= ${MAX_LOOP_JUMP}`,
      detail: `|samples[0] - samples[N-1]| = ${dsp.loopJump.toFixed(4)}.`,
    },
    {
      name: "runtime_under_5s",
      passed: runtimeOk,
      nonCircular: true,
      value: round2(runtimeMs),
      threshold: `<= ${MAX_RUNTIME_MS}`,
      detail: `renderTrack completed in ${runtimeMs.toFixed(1)} ms.`,
    },
  ];

  const bottlenecks = [];
  if (!lengthOk) {
    bottlenecks.push({
      name: "valid_audio_length",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "critical",
      score: samples.length,
      impact: 20,
      faultUnits: ["compose.mjs:renderTrack"],
      diagnosis: `Returned ${samples.length} samples with ${dsp.nonFiniteCount} non-finite values (expected ${EXPECTED_SAMPLES} finite samples).`,
      prescription:
        "Return a Float32Array of exact length sampleRate * durationSec with finite values in [-1, 1].",
    });
  }
  if (!zeroClipOk) {
    bottlenecks.push({
      name: "zero_clipping",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "high",
      score: round4(dsp.peak),
      impact: round2((dsp.peak - MAX_PEAK) * 50),
      faultUnits: ["compose.mjs:mix"],
      diagnosis: `Peak amplitude ${dsp.peak.toFixed(4)} exceeds 0.98 (${dsp.clippedCount} samples clipped).`,
      prescription:
        "Normalize or apply soft-limiting/master gain so the final mix peak stays <= 0.95.",
    });
  }
  if (!noDcOk) {
    bottlenecks.push({
      name: "no_dc_offset",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "high",
      score: round4(Math.abs(dsp.dcOffset)),
      impact: 10,
      faultUnits: ["compose.mjs:mix"],
      diagnosis: `DC offset mean=${dsp.dcOffset.toFixed(5)} exceeds +/-0.02.`,
      prescription:
        "Ensure oscillators are zero-centered (subtract pulse duty-cycle DC bias) or apply a gentle DC-blocking high-pass filter.",
    });
  }
  if (!seamlessLoopOk) {
    bottlenecks.push({
      name: "seamless_audio_loop",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "high",
      score: round4(dsp.loopJump),
      impact: round2(clamp(dsp.loopJump * 10, 1, 15)),
      faultUnits: ["compose.mjs:loop"],
      diagnosis: `Loop seam jump |samples[0] - samples[N-1]| = ${dsp.loopJump.toFixed(4)} exceeds 0.05 (audible click/pop).`,
      prescription:
        "Apply short zero-crossing fade-in/fade-out envelopes (e.g. 5-10 ms) or wrap/crossfade the tail cleanly into sample 0.",
    });
  }
  if (!runtimeOk) {
    bottlenecks.push({
      name: "runtime_under_5s",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "high",
      score: round2(runtimeMs),
      impact: 10,
      faultUnits: ["compose.mjs:perf"],
      diagnosis: `Synthesis took ${runtimeMs.toFixed(1)} ms (> 5000 ms limit).`,
      prescription:
        "Precompute wavetables/frequencies outside the sample loop and avoid heavy per-sample allocations.",
    });
  }

  if (dsp.loudnessDynamicsScore < 17) {
    bottlenecks.push({
      name: "loudness_and_dynamics",
      loopType: "OUTER_LOOP_GENERATION",
      severity: dsp.loudnessDynamicsScore < 8 ? "high" : "medium",
      score: round2(dsp.loudnessDynamicsScore),
      impact: round2(20 - dsp.loudnessDynamicsScore),
      faultUnits: ["compose.mjs:mix", "compose.mjs:envelopes"],
      diagnosis: `rms=${dsp.rmsDbfs.toFixed(2)} dBFS (target -18..-10), crest=${dsp.crestFactorDb.toFixed(2)} dB (target 7..18), 16th-note envCV=${dsp.dynCv.toFixed(2)}.`,
      prescription:
        "Shape notes and drums with crisp ADSR envelopes, accents, and short rests, and scale master gain so RMS lands in -18..-10 dBFS with healthy crest factor.",
    });
  }
  if (dsp.multiBandScore < 17) {
    bottlenecks.push({
      name: "multi_band_spectrum",
      loopType: "OUTER_LOOP_GENERATION",
      severity: dsp.multiBandScore < 8 ? "high" : "medium",
      score: round2(dsp.multiBandScore),
      impact: round2(20 - dsp.multiBandScore),
      faultUnits: ["compose.mjs:bass", "compose.mjs:drums", "compose.mjs:lead"],
      diagnosis: `Band shares bass=${(dsp.bassRatio * 100).toFixed(1)}% mid=${(dsp.midRatio * 100).toFixed(1)}% high=${(dsp.highRatio * 100).toFixed(1)}%, highCV=${dsp.highCv.toFixed(2)}, bassCV=${dsp.bassCv.toFixed(2)}.`,
      prescription:
        "Layer all 4 NES channels: triangle bass (60-250 Hz), pulse lead + harmony/arp (250-1600 Hz), and bright LFSR noise snares/hi-hats + upper harmonics (1600-8000 Hz).",
    });
  }
  if (dsp.melodicVarietyScore < 17) {
    bottlenecks.push({
      name: "melodic_pitch_variety",
      loopType: "OUTER_LOOP_GENERATION",
      severity: dsp.melodicVarietyScore < 8 ? "critical" : "medium",
      score: round2(dsp.melodicVarietyScore),
      impact: round2(20 - dsp.melodicVarietyScore),
      faultUnits: ["compose.mjs:melody", "compose.mjs:harmony"],
      diagnosis: `Detected ${dsp.uniqueNotes} unique melody notes, ${dsp.pitchTransitions} transitions across 32 windows, chromaEntropy=${dsp.chromaEntropyNorm.toFixed(2)}.`,
      prescription:
        "Compose a real boss-theme melody and chord progression (e.g., D minor / E minor harmonic minor motifs, fast arpeggios, counter-melody) with >= 6 distinct lead notes.",
    });
  }
  if (dsp.rhythmScore < 17) {
    bottlenecks.push({
      name: "rhythmic_pulse_and_groove",
      loopType: "OUTER_LOOP_GENERATION",
      severity: dsp.rhythmScore < 8 ? "high" : "medium",
      score: round2(dsp.rhythmScore),
      impact: round2(20 - dsp.rhythmScore),
      faultUnits: ["compose.mjs:drums", "compose.mjs:rhythm"],
      diagnosis: `beatCorr=${dsp.bestBeatCorr.toFixed(2)} (@ ~${dsp.estimatedBpm.toFixed(0)} BPM), subdivisionCorr=${dsp.subdivisionCorr.toFixed(2)}, contrastP90/P25=${dsp.contrastRatio.toFixed(2)}.`,
      prescription:
        "Add a driving 120 or 150 BPM kick/snare/hi-hat pattern synced to an integer number of bars over 8 seconds, with punchy transient attacks and rhythmic rests.",
    });
  }
  if (dsp.structureScore < 17) {
    bottlenecks.push({
      name: "harmonic_clarity_and_structure",
      loopType: "OUTER_LOOP_GENERATION",
      severity: dsp.structureScore < 8 ? "high" : "medium",
      score: round2(dsp.structureScore),
      impact: round2(20 - dsp.structureScore),
      faultUnits: ["compose.mjs:structure", "compose.mjs:harmony"],
      diagnosis: `A/B globalSim=${dsp.globalSimAB.toFixed(2)}, phraseVariation=${dsp.phraseVariation.toFixed(2)}, top5ChromaShare=${dsp.top5Share.toFixed(2)}.`,
      prescription:
        "Write an A (0-4s) and B (4-8s) phrase sharing the same key/palette but evolving melody, chords, or drum fill in the second half (avoid identical repetition or random noise).",
    });
  }

  const report = {
    compositeScore: dsp.compositeScore,
    metrics: {
      sample_count: samples.length,
      runtime_ms: round2(runtimeMs),
      peak_abs: round4(dsp.peak),
      clipped_samples: dsp.clippedCount,
      dc_offset: round4(Math.abs(dsp.dcOffset)),
      loop_jump: round4(dsp.loopJump),
      rms_dbfs: round2(dsp.rmsDbfs),
      crest_factor_db: round2(dsp.crestFactorDb),
      env_cv: round4(dsp.dynCv),
      bass_ratio: round4(dsp.bassRatio),
      mid_ratio: round4(dsp.midRatio),
      high_ratio: round4(dsp.highRatio),
      high_band_cv: round4(dsp.highCv),
      bass_band_cv: round4(dsp.bassCv),
      unique_melody_notes: dsp.uniqueNotes,
      pitch_transitions: dsp.pitchTransitions,
      chroma_entropy_norm: round4(dsp.chromaEntropyNorm),
      beat_autocorr: round4(dsp.bestBeatCorr),
      subdivision_autocorr: round4(dsp.subdivisionCorr),
      estimated_bpm: round2(dsp.estimatedBpm),
      rhythmic_contrast: round2(dsp.contrastRatio),
      ab_global_similarity: round4(dsp.globalSimAB),
      ab_phrase_variation: round4(dsp.phraseVariation),
      top5_chroma_share: round4(dsp.top5Share),
      loudness_and_dynamics: round2(dsp.loudnessDynamicsScore),
      multi_band_spectrum: round2(dsp.multiBandScore),
      melodic_pitch_variety: round2(dsp.melodicVarietyScore),
      rhythmic_pulse_and_groove: round2(dsp.rhythmScore),
      harmonic_clarity_and_structure: round2(dsp.structureScore),
    },
    guardrails,
    bottlenecks,
    graderVersion: "1.0.0",
    summary: `score=${dsp.compositeScore.toFixed(2)}/100 (loud=${dsp.loudnessDynamicsScore.toFixed(1)}, spec=${dsp.multiBandScore.toFixed(1)}, mel=${dsp.melodicVarietyScore.toFixed(1)}, rhy=${dsp.rhythmScore.toFixed(1)}, str=${dsp.structureScore.toFixed(1)}) rms=${dsp.rmsDbfs.toFixed(1)}dB crest=${dsp.crestFactorDb.toFixed(1)}dB notes=${dsp.uniqueNotes} bpm~${dsp.estimatedBpm.toFixed(0)} loopJump=${dsp.loopJump.toFixed(4)}.`,
    timestamp: new Date().toISOString(),
  };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main().catch((err) => {
  emitFailureReport(
    "Unhandled evaluator error",
    err instanceof Error ? err.message : String(err),
  );
  process.exitCode = 1;
});
