/**
 * Naive baseline 2048 move-selection policy.
 * Always picks the first legal move in the fixed priority order.
 *
 * @param {number[][]} _board - 4x4 board (row-major, 0 = empty)
 * @param {string[]} legalMoves - non-empty subset of ["up", "left", "right", "down"]
 * @returns {string} chosen direction
 */
const PRIORITY = ["up", "left", "right", "down"];

export function chooseMove(_board, legalMoves) {
  for (const dir of PRIORITY) {
    if (legalMoves.includes(dir)) return dir;
  }
  return legalMoves[0];
}
