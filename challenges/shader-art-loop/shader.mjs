/**
 * Baseline shader seed: boring, nearly static 2-color vertical blue gradient
 * with a tiny 1% brightness pulse.
 *
 * Contract:
 *   export function shadePixel(u, v, t)
 *   - u, v in [0, 1] (screen coordinates; v=0 top, v=1 bottom)
 *   - t in [0, 1) (seamless loop phase)
 *   - returns [r, g, b] with each channel finite in [0, 1]
 */
export function shadePixel(u, v, t) {
  const pulse = 1 + 0.01 * Math.sin(t * Math.PI * 2);
  const r = (0.08 + 0.14 * v) * pulse;
  const g = (0.14 + 0.24 * v) * pulse;
  const b = (0.34 + 0.30 * v) * pulse;
  return [r, g, b];
}
