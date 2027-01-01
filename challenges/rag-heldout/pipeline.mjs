/**
 * Naive baseline chunking + retrieval pipeline for AuroraDB docs.
 * Uses fixed 100-char slices and simple lowercase term-overlap scoring.
 */

export function chunkDocuments(docs) {
  const chunkSize = 100;
  const chunks = [];
  for (const doc of docs) {
    const content = doc.content;
    let part = 0;
    for (let offset = 0; offset < content.length; offset += chunkSize) {
      const text = content.slice(offset, offset + chunkSize);
      if (text.trim().length > 0) {
        chunks.push({ id: `${doc.id}#${part}`, doc: doc.id, text });
        part += 1;
      }
    }
  }
  return chunks;
}

export function retrieve(query, chunks, topK = 3) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const scored = chunks.map((chunk) => {
    const lower = chunk.text.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (lower.includes(term)) score += 1;
    }
    return { chunk, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK).map((entry) => entry.chunk);
}
