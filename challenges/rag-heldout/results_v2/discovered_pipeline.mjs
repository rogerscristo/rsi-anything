/**
 * H008: Parent-child adaptive granularity BM25 (branched from iter 8).
 * Keeps zero domain heuristics and zero regex answerability rules.
 * Stage 1 routes to winning Markdown section(s) via iter 8's decoupled-metadata
 * section BM25 with a 0.65 confidence gate.
 * Stage 2 checks sentence-level BM25 clarity inside each winning section:
 * if one child sentence decisively dominates (runner-up < 0.62 * best), return
 * just that verbatim sentence (~130 chars); if two sentences compete closely,
 * return the parent section chunk so context and MRR=1.0 are preserved.
 */

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "before", "by", "can", "do", "does",
  "for", "from", "how", "in", "into", "is", "it", "its", "many", "more", "must",
  "not", "of", "on", "or", "per", "that", "the", "their", "them", "then", "this",
  "to", "use", "was", "were", "what", "when", "where", "which", "who", "will",
  "with", "would",
]);

const chunkMeta = new WeakMap();
const indexCache = new WeakMap();

function stem(token) {
  if (token.length <= 3 || token.includes("_") || /^\d+$/.test(token)) {
    return token;
  }
  if (token.endsWith("ies") && token.length > 4) return `${token.slice(0, -3)}y`;
  if (token.endsWith("ing") && token.length > 5) {
    let base = token.slice(0, -3);
    if (base.length > 3 && base[base.length - 1] === base[base.length - 2]) {
      base = base.slice(0, -1);
    }
    return base;
  }
  if (token.endsWith("tion") && token.length > 6) return `${token.slice(0, -4)}t`;
  if (token.endsWith("ments") && token.length > 7) return token.slice(0, -5);
  if (token.endsWith("ment") && token.length > 6) return token.slice(0, -4);
  if (token.endsWith("ed") && token.length > 4) return token.slice(0, -2);
  if (token.endsWith("es") && token.length > 4) return token.slice(0, -2);
  if (token.endsWith("s") && !token.endsWith("ss") && token.length > 3) {
    return token.slice(0, -1);
  }
  return token;
}

function tokenize(text) {
  if (!text) return [];
  const raw = text.toLowerCase().split(/[^a-z0-9_]+/).filter(Boolean);
  const tokens = [];
  for (const tok of raw) {
    if (STOPWORDS.has(tok)) continue;
    tokens.push(stem(tok));
    if (tok.includes("_")) {
      for (const part of tok.split("_")) {
        if (part.length > 1 && !STOPWORDS.has(part)) {
          tokens.push(stem(part));
        }
      }
    }
  }
  return tokens;
}

function splitSentences(paragraph) {
  const sentences = [];
  let start = 0;
  let inBacktick = false;
  for (let i = 0; i < paragraph.length; i += 1) {
    const ch = paragraph[i];
    if (ch === "`") {
      inBacktick = !inBacktick;
      continue;
    }
    if (inBacktick) continue;
    if (ch === "." || ch === "!" || ch === "?") {
      const next = paragraph[i + 1];
      const afterSpace = paragraph.slice(i + 1).match(/^\s+([A-Z`"0-9])/);
      if (next === undefined || afterSpace) {
        const seg = paragraph.slice(start, i + 1).trim();
        if (seg.length > 0) sentences.push(seg);
        if (afterSpace) {
          start = i + 1 + afterSpace[0].length - 1;
          i = start - 1;
        } else {
          start = paragraph.length;
        }
      }
    }
  }
  const tail = paragraph.slice(start).trim();
  if (tail.length > 0) sentences.push(tail);
  return sentences;
}

function addWeighted(target, tokens, weight) {
  for (const tok of tokens) {
    target.set(tok, (target.get(tok) ?? 0) + weight);
  }
}

function computeIdf(entries) {
  const df = new Map();
  let totalLen = 0;
  for (const e of entries) {
    totalLen += e.len;
    for (const term of e.tf.keys()) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }
  const N = entries.length || 1;
  const idf = new Map();
  for (const [term, count] of df.entries()) {
    idf.set(term, Math.log(1 + (N - count + 0.5) / (count + 0.5)));
  }
  return { idf, avgdl: totalLen / N };
}

function bm25(entry, queryTerms, idf, avgdl, k1 = 1.2, b = 0.75) {
  let score = 0;
  for (const term of queryTerms) {
    const tf = entry.tf.get(term);
    if (!tf) continue;
    const termIdf = idf.get(term) ?? 0;
    const norm = tf + k1 * (1 - b + b * (entry.len / avgdl));
    score += termIdf * ((tf * (k1 + 1)) / norm);
  }
  return score;
}

function buildIndex(chunks) {
  const cached = indexCache.get(chunks);
  if (cached) return cached;

  const parentEntries = [];
  const childBySection = new Map();
  const childEntries = [];

  for (const chunk of chunks) {
    const meta = chunkMeta.get(chunk) ?? {
      kind: "parent",
      sectionKey: chunk.id,
      docTitle: "",
      sectionTitle: "",
    };

    if (meta.kind === "parent") {
      const bodyTokens = tokenize(chunk.text);
      const titleTokens = tokenize(meta.docTitle);
      const headingTokens = tokenize(meta.sectionTitle);
      const tf = new Map();
      addWeighted(tf, bodyTokens, 1.0);
      addWeighted(tf, headingTokens, 2.0);
      addWeighted(tf, titleTokens, 1.2);
      parentEntries.push({
        chunk,
        sectionKey: meta.sectionKey,
        tf,
        len: bodyTokens.length + headingTokens.length * 0.5 + 1,
      });
    } else {
      const bodyTokens = tokenize(chunk.text);
      const tf = new Map();
      addWeighted(tf, bodyTokens, 1.0);
      const entry = { chunk, sectionKey: meta.sectionKey, tf, len: bodyTokens.length + 1 };
      childEntries.push(entry);
      let list = childBySection.get(meta.sectionKey);
      if (!list) {
        list = [];
        childBySection.set(meta.sectionKey, list);
      }
      list.push(entry);
    }
  }

  const parentStats = computeIdf(parentEntries);
  const childStats = computeIdf(childEntries);
  const idx = {
    parentEntries,
    childBySection,
    parentIdf: parentStats.idf,
    parentAvgdl: parentStats.avgdl,
    childIdf: childStats.idf,
    childAvgdl: childStats.avgdl,
  };
  indexCache.set(chunks, idx);
  return idx;
}

export function chunkDocuments(docs) {
  const chunks = [];
  for (const doc of docs) {
    const lines = doc.content.split(/\r?\n/);
    let docTitle = doc.title || doc.id;
    let sectionTitle = "";
    let bodyLines = [];
    let secIdx = 0;

    const flush = () => {
      const body = bodyLines.join("\n").trim();
      bodyLines = [];
      if (!body) return;
      const sectionKey = `${doc.id}::s${secIdx}`;
      const parentChunk = { id: `${doc.id}#s${secIdx}`, doc: doc.id, text: body };
      chunkMeta.set(parentChunk, {
        kind: "parent",
        sectionKey,
        docTitle,
        sectionTitle,
      });
      chunks.push(parentChunk);

      const flatBody = body.replace(/\s+/g, " ");
      const sentences = splitSentences(flatBody);
      if (sentences.length > 1) {
        for (let i = 0; i < sentences.length; i += 1) {
          const childChunk = {
            id: `${doc.id}#s${secIdx}.${i}`,
            doc: doc.id,
            text: sentences[i],
          };
          chunkMeta.set(childChunk, {
            kind: "child",
            sectionKey,
            docTitle,
            sectionTitle,
          });
          chunks.push(childChunk);
        }
      }
      secIdx += 1;
    };

    for (const line of lines) {
      const h1 = line.match(/^#\s+(.+)$/);
      if (h1) {
        flush();
        docTitle = h1[1].trim();
        sectionTitle = "";
        continue;
      }
      const h2 = line.match(/^##+\s+(.+)$/);
      if (h2) {
        flush();
        sectionTitle = h2[1].trim();
        continue;
      }
      bodyLines.push(line);
    }
    flush();
  }
  return chunks;
}

function pickGranularity(parentEntry, idx, queryTerms) {
  const children = idx.childBySection.get(parentEntry.sectionKey);
  if (!children || children.length <= 1) return parentEntry.chunk;

  const scoredChildren = children
    .map((child) => ({
      chunk: child.chunk,
      score: bm25(child, queryTerms, idx.childIdf, idx.childAvgdl, 1.2, 0.5),
    }))
    .sort((a, b) => b.score - a.score);

  const best = scoredChildren[0];
  const second = scoredChildren[1];
  // Only zoom into a single sentence when it decisively dominates all siblings.
  if (best.score > 0 && second.score < best.score * 0.62) {
    return best.chunk;
  }
  return parentEntry.chunk;
}

export function retrieve(query, chunks, topK = 3) {
  const idx = buildIndex(chunks);
  const queryTerms = Array.from(new Set(tokenize(query)));

  const scoredParents = idx.parentEntries
    .map((entry) => ({
      entry,
      score: bm25(entry, queryTerms, idx.parentIdf, idx.parentAvgdl),
    }))
    .sort((a, b) => b.score - a.score);

  const candidates = scoredParents.slice(0, topK);
  if (candidates.length === 0) return [];
  const topScore = candidates[0].score;
  if (topScore <= 0) return candidates.map((c) => c.entry.chunk);

  const results = [pickGranularity(candidates[0].entry, idx, queryTerms)];
  for (let i = 1; i < candidates.length; i += 1) {
    if (candidates[i].score >= topScore * 0.65) {
      results.push(pickGranularity(candidates[i].entry, idx, queryTerms));
    }
  }
  return results;
}
