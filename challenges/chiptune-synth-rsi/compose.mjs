/**
 * Seed baseline for Chiptune Boss-Theme Synth RSI.
 *
 * Monotonous flat 440 Hz square wave beep with constant amplitude and a
 * hard-cut loop seam (jumps sharply from -0.65 to +0.65 at wrap-around).
 *
 * Contract:
 *   export function renderTrack(sampleRate = 22050, durationSec = 8): Float32Array
 */
export function renderTrack(sampleRate = 22050, durationSec = 8) {
  const numSamples = Math.round(sampleRate * durationSec);
  const out = new Float32Array(numSamples);

  const freq = 440; // Constant A4 beep
  const amp = 0.65;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const phase = Math.sin(2 * Math.PI * freq * t);
    out[i] = phase >= 0 ? amp : -amp;
  }

  return out;
}
