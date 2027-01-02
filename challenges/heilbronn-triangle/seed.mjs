/**
 * Naive baseline placement for the Heilbronn Triangle Problem (n = 11).
 * Places points evenly on a circle inscribed inside the unit-area equilateral triangle.
 *
 * Unit-area equilateral triangle vertices:
 *   A = (0, 0), B = (b, 0), C = (b / 2, h)
 *   where b = sqrt(4 / sqrt(3)) and h = sqrt(sqrt(3)), area = 1.0.
 *
 * Known literature best for n = 11 is min_area ~= 0.0365.
 *
 * @param {number} [n=11]
 * @returns {Array<{ x: number, y: number }>}
 */
export function placePoints(n = 11) {
  const b = Math.sqrt(4 / Math.sqrt(3));
  const h = Math.sqrt(Math.sqrt(3));
  const cx = b / 2;
  const cy = h / 3;
  const radius = (h / 3) * 0.95;

  const points = [];
  for (let i = 0; i < n; i += 1) {
    const theta = (2 * Math.PI * i) / n + Math.PI / 2;
    points.push({
      x: cx + radius * Math.cos(theta),
      y: cy + radius * Math.sin(theta),
    });
  }
  return points;
}
