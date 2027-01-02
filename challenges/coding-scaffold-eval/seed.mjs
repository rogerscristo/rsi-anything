/**
 * Naive baseline candidate-selection scaffold.
 * Always returns the first candidate verbatim without stripping markdown
 * fences, renaming mismatched entry points, or checking public tests.
 */

export function selectAndRepair(_problem, candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return "";
  }
  return String(candidates[0] ?? "");
}
