/**
 * Pure Node.js markdown chunker and Okapi BM25 retriever for rag-chunking-rsi.
 */

const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "for", "of", "to", "in", "on", "and", "or",
  "by", "with", "at", "from", "as", "be", "if", "when", "what", "how", "many",
  "does", "do", "before", "after", "that", "this", "it", "its", "can", "use",
]);

export function tokenize(text) {
  const raw = text.toLowerCase().split(/[^a-z0-9_]+/);
  const out = [];
  for (let i = 0; i < raw.length; i += 1) {
    const tok = raw[i];
    if (tok.length > 0 && !STOP_WORDS.has(tok)) {
      out.push(tok);
    }
  }
  return out;
}

function splitFixedWindow(text, chunkChars, overlapChars, docName, heading, startIdx) {
  const chunks = [];
  const step = Math.max(1, chunkChars - Math.min(overlapChars, Math.max(0, chunkChars - 1)));
  let idx = startIdx;
  for (let pos = 0; pos < text.length; pos += step) {
    const slice = text.slice(pos, pos + chunkChars).trim();
    if (slice.length > 0) {
      chunks.push({
        id: `${docName}#c${idx}`,
        doc: docName,
        heading,
        text: slice,
      });
      idx += 1;
    }
    if (pos + chunkChars >= text.length) break;
  }
  return chunks;
}

export function chunkDocument(docName, markdown, cfg) {
  const chunkChars = Math.max(20, Number(cfg.chunkChars ?? 90));
  const overlapChars = Math.max(0, Number(cfg.overlapChars ?? 0));
  const splitOnHeadings = Boolean(cfg.splitOnHeadings ?? false);

  if (!splitOnHeadings) {
    return splitFixedWindow(markdown.trim(), chunkChars, overlapChars, docName, "", 0);
  }

  const lines = markdown.split(/\r?\n/);
  const sections = [];
  let docTitle = "";
  let currentHeading = "";
  let buffer = [];

  const flush = () => {
    const body = buffer.join("\n").trim();
    if (body.length > 0) {
      sections.push({ heading: currentHeading, body });
    }
    buffer = [];
  };

  for (const line of lines) {
    const h1 = /^#\s+(.+)$/.exec(line);
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h1) {
      flush();
      docTitle = h1[1].trim();
      currentHeading = docTitle;
      buffer.push(line);
    } else if (h2) {
      flush();
      currentHeading = docTitle ? `${docTitle} - ${h2[1].trim()}` : h2[1].trim();
      buffer.push(line);
    } else {
      buffer.push(line);
    }
  }
  flush();

  const chunks = [];
  for (const section of sections) {
    if (section.body.length <= chunkChars) {
      chunks.push({
        id: `${docName}#c${chunks.length}`,
        doc: docName,
        heading: section.heading,
        text: section.body,
      });
    } else {
      const subChunks = splitFixedWindow(
        section.body,
        chunkChars,
        overlapChars,
        docName,
        section.heading,
        chunks.length,
      );
      chunks.push(...subChunks);
    }
  }
  return chunks;
}

export function buildBm25Index(chunks, cfg) {
  const k1 = Number(cfg.bm25K1 ?? 1.2);
  const b = Number(cfg.bm25B ?? 0.75);
  const titleBoost = Number(cfg.titleBoost ?? 1.0);
  const topK = Math.max(1, Number(cfg.topK ?? 3));

  const docCount = chunks.length;
  const termFreqs = new Array(docCount);
  const docLens = new Array(docCount);
  const docFreq = new Map();
  let totalLen = 0;

  for (let i = 0; i < docCount; i += 1) {
    const chunk = chunks[i];
    const bodyTokens = tokenize(chunk.text);
    const headingTokens = chunk.heading ? tokenize(chunk.heading) : [];
    const tf = new Map();

    for (const tok of bodyTokens) {
      tf.set(tok, (tf.get(tok) ?? 0) + 1);
    }
    if (titleBoost > 0 && headingTokens.length > 0) {
      for (const tok of headingTokens) {
        tf.set(tok, (tf.get(tok) ?? 0) + titleBoost);
      }
    }

    const len = bodyTokens.length + headingTokens.length * Math.max(0, titleBoost * 0.25);
    termFreqs[i] = tf;
    docLens[i] = len;
    totalLen += len;

    for (const tok of tf.keys()) {
      docFreq.set(tok, (docFreq.get(tok) ?? 0) + 1);
    }
  }

  const avgDocLen = docCount > 0 ? totalLen / docCount : 1;

  return {
    search(query) {
      const qTokens = tokenize(query);
      const scores = [];

      for (let i = 0; i < docCount; i += 1) {
        const tfMap = termFreqs[i];
        const dl = docLens[i];
        let score = 0;

        for (let q = 0; q < qTokens.length; q += 1) {
          const term = qTokens[q];
          const tf = tfMap.get(term) ?? 0;
          if (tf <= 0) continue;
          const df = docFreq.get(term) ?? 0;
          const idf = Math.log(1 + (docCount - df + 0.5) / (df + 0.5));
          const denom = tf + k1 * (1 - b + b * (dl / avgDocLen));
          score += idf * ((tf * (k1 + 1)) / denom);
        }

        if (score > 0) {
          scores.push({ chunk: chunks[i], score });
        }
      }

      scores.sort((x, y) => y.score - x.score);
      return scores.slice(0, topK);
    },
  };
}
