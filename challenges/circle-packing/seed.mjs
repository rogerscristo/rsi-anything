/**
 * Naive baseline circle packing for n circles in the unit square [0, 1] x [0, 1].
 * Places circles on a uniform grid with identical radius.
 *
 * Known literature SOTA for n = 26 is sum(r) ~= 2.635.
 *
 * @param {number} [n=26]
 * @returns {Array<{ x: number, y: number, r: number }>}
 */
export function packCircles(n = 26) {
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const r = 1 / (2 * Math.max(cols, rows));
  const cellW = 1 / cols;
  const cellH = 1 / rows;

  const circles = [];
  for (let row = 0; row < rows && circles.length < n; row += 1) {
    for (let col = 0; col < cols && circles.length < n; col += 1) {
      circles.push({
        x: (col + 0.5) * cellW,
        y: (row + 0.5) * cellH,
        r,
      });
    }
  }
  return circles;
}
