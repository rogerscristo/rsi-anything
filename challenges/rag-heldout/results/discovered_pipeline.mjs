/**
 * AuroraDB RAG pipeline — H001: Markdown heading-aware section chunking.
 * Splits documents on Markdown headings (H1/H2/H3) so facts stay intact
 * inside coherent sections instead of being sliced at arbitrary 100-char boundaries.
 */

function splitOversizedSection(sectionText, maxChars = 480) {
  if (sectionText.length <= maxChars) return [sectionText];
  const sentences = sectionText.match(/[^.!?\n]+[.!?\n]*/g) || [sectionText];
  const parts = [];
  let current = '';
  for (const raw of sentences) {
    const piece = raw;
    if (current.length > 0 && current.length + piece.length > maxChars) {
      if (current.trim().length > 0) parts.push(current.trim());
      if (piece.length > maxChars) {
        for (let i = 0; i < piece.length; i += maxChars) {
          const slice = piece.slice(i, i + maxChars).trim();
          if (slice.length > 0) parts.push(slice);
        }
        current = '';
      } else {
        current = piece;
      }
    } else {
      current += piece;
    }
  }
  if (current.trim().length > 0) parts.push(current.trim());
  return parts;
}

export function chunkDocuments(docs) {
  const maxChars = 480;
  const chunks = [];

  for (const doc of docs) {
    const lines = doc.content.split(/\r?\n/);
    const sections = [];
    let currentLines = [];

    for (const line of lines) {
      if (/^#{2,3}\s+/.test(line) && currentLines.some((l) => l.trim().length > 0)) {
        sections.push(currentLines.join('\n').trim());
        currentLines = [line];
      } else {
        currentLines.push(line);
      }
    }
    if (currentLines.some((l) => l.trim().length > 0)) {
      sections.push(currentLines.join('\n').trim());
    }

    let part = 0;
    for (const section of sections) {
      const pieces = splitOversizedSection(section, maxChars);
      for (const piece of pieces) {
        if (piece.trim().length > 0) {
          chunks.push({ id: `${doc.id}#${part}`, doc: doc.id, text: piece });
          part += 1;
        }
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
