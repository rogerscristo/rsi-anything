/**
 * Naive baseline reasoning workflow for offline mode (and optional answer extractor).
 * - For math items: adds the last two numbers appearing in the question.
 * - For multihop items: returns the title of the first context passage matching a word.
 * Always emits structured `FINAL: <answer>` output.
 */

export function solve(item, _systemPrompt) {
  const question = String(item?.question ?? "");
  const context = Array.isArray(item?.context) ? item.context : [];

  if (item?.type === "math" || context.length === 0) {
    const nums = (question.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    if (nums.length >= 2) {
      const sum = nums[nums.length - 1] + nums[nums.length - 2];
      return `Add the last two numbers found.\nFINAL: ${sum}`;
    }
    return `Single number fallback.\nFINAL: ${nums[0] ?? 0}`;
  }

  const qWords = new Set(
    question
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length > 3),
  );
  let bestTitle = context[0]?.title ?? "";
  let bestScore = -1;
  for (const passage of context) {
    const hay = `${passage?.title ?? ""} ${passage?.text ?? ""}`.toLowerCase();
    let score = 0;
    for (const w of qWords) {
      if (hay.includes(w)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestTitle = passage?.title ?? bestTitle;
    }
  }
  return `Matched passage title by word overlap.\nFINAL: ${bestTitle}`;
}

export function extractAnswer(rawText) {
  const text = String(rawText ?? "");
  const finalMatch = text.match(/^\s*FINAL:\s*(.+?)\s*$/im);
  if (finalMatch) return finalMatch[1].trim();
  const hashMatch = text.match(/####\s*(.+?)\s*$/m);
  if (hashMatch) return hashMatch[1].trim();
  return null;
}
