/**
 * Naive baseline character-level language model (unigram with Laplace +1 smoothing).
 * Ready to evolve into interpolated n-gram Kneser-Ney, PPM, hashed logistic
 * regression, or a tiny pure-JS Float64Array neural MLP/RNN.
 */

export function trainAndEval(trainText, _valText, _budgetMs) {
  const vocab = [...new Set(trainText)].sort();
  const charToIdx = new Map();
  for (let i = 0; i < vocab.length; i += 1) {
    charToIdx.set(vocab[i], i);
  }

  const counts = new Float64Array(vocab.length);
  counts.fill(1); // Laplace +1 smoothing
  for (let i = 0; i < trainText.length; i += 1) {
    const idx = charToIdx.get(trainText[i]);
    if (idx !== undefined) counts[idx] += 1;
  }

  let total = 0;
  for (let i = 0; i < counts.length; i += 1) total += counts[i];

  const probs = new Float64Array(vocab.length);
  for (let i = 0; i < counts.length; i += 1) {
    probs[i] = counts[i] / total;
  }

  return {
    modelName: "unigram-laplace-baseline",
    params: vocab.length,
    vocab,
    predictProbs(_context) {
      return probs;
    },
  };
}
