/**
 * Naive baseline circle packing for n circles in a non-convex L-shaped domain
 * with a forbidden circular pillar obstacle:
 *   - Outer bounding box: [0, 1] x [0, 1]
 *   - Cut-out forbidden notch: (0.55, 1.0] x (0.55, 1.0]
 *   - Forbidden circular pillar: center (0.28, 0.28), radius 0.11
 *
 * Places circles on the coarsest uniform grid that fits at least n valid
 * equal-radius circles cleanly inside the domain.
 *
 * @param {number} [n=26]
 * @returns {Array<{ x: number, y: number, r: number }>}
 */
const NOTCH = 0.55;
const OBS_X = 0.28;
const OBS_Y = 0.28;
const OBS_R = 0.11;

function isValidPlacement(x, y, r) {
  if (x - r < 0 || x + r > 1 || y - r < 0 || y + r > 1) return false;
  if (x > NOTCH && y > NOTCH) return false;
  const dx = Math.max(0, NOTCH - x);
  const dy = Math.max(0, NOTCH - y);
  if (Math.hypot(dx, dy) < r) return false;
  if (Math.hypot(x - OBS_X, y - OBS_Y) < r + OBS_R) return false;
  return true;
}

export function packCircles(n = 26) {
  if (n <= 0) return [];

  for (let m = Math.ceil(Math.sqrt(n)); m < 200; m += 1) {
    const step = 1 / m;
    const r = step / 2;
    const circles = [];

    for (let row = 0; row < m && circles.length < n; row += 1) {
      const y = (row + 0.5) * step;
      for (let col = 0; col < m && circles.length < n; col += 1) {
        const x = (col + 0.5) * step;
        if (isValidPlacement(x, y, r)) {
          circles.push({ x, y, r });
        }
      }
    }

    if (circles.length === n) {
      return circles;
    }
  }

  throw new Error(`Could not construct naive grid for n = ${n}`);
}
