/**
 * Search engine supporting 4 real execution strategies for perf-algorithm-rsi.
 * Strategies:
 *   - linear_scan: baseline, re-lowercases and tokenizes every record on every query
 *   - lossy_prefix_only: fast shortcut keying only on first 3 chars of first token (INEXACT!)
 *   - normalized_linear: pre-normalizes record token sets once, exact linear scan
 *   - inverted_token_index: real Map<string, Int32Array> posting-list intersection (exact & fast)
 */

const TOKEN_SPLIT_RE = /[^a-z0-9]+/;

export function tokenize(text) {
  const lowered = text.toLowerCase();
  const parts = lowered.split(TOKEN_SPLIT_RE);
  const out = [];
  for (let i = 0; i < parts.length; i += 1) {
    const tok = parts[i];
    if (tok.length > 0) out.push(tok);
  }
  return out;
}

function recordText(record) {
  return `${record.service} ${record.level} ${record.message} ${record.tags.join(" ")}`;
}

function intersectSortedInt32(a, b) {
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const va = a[i];
    const vb = b[j];
    if (va === vb) {
      out.push(va);
      i += 1;
      j += 1;
    } else if (va < vb) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return out;
}

export function buildSearchEngine(records, strategy = "linear_scan") {
  if (strategy === "linear_scan") {
    return {
      strategy,
      search(queryText) {
        const qTokens = tokenize(queryText);
        const hits = [];
        for (let i = 0; i < records.length; i += 1) {
          const rec = records[i];
          const hay = tokenize(recordText(rec));
          let matchedAll = true;
          for (let q = 0; q < qTokens.length; q += 1) {
            if (!hay.includes(qTokens[q])) {
              matchedAll = false;
              break;
            }
          }
          if (matchedAll) hits.push(rec.id);
        }
        return hits;
      },
    };
  }

  if (strategy === "lossy_prefix_only") {
    // Intentional buggy shortcut: indexes only first 3 chars of each token and checks only first query token.
    const prefixMap = new Map();
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      const toks = tokenize(recordText(rec));
      const seen = new Set();
      for (let t = 0; t < toks.length; t += 1) {
        const prefix = toks[t].slice(0, 3);
        if (seen.has(prefix)) continue;
        seen.add(prefix);
        let list = prefixMap.get(prefix);
        if (!list) {
          list = [];
          prefixMap.set(prefix, list);
        }
        list.push(rec.id);
      }
    }
    const frozen = new Map();
    for (const [k, v] of prefixMap.entries()) {
      frozen.set(k, Int32Array.from(v));
    }
    return {
      strategy,
      search(queryText) {
        const qTokens = tokenize(queryText);
        if (qTokens.length === 0) return [];
        const prefix = qTokens[0].slice(0, 3);
        const arr = frozen.get(prefix);
        if (!arr) return [];
        return Array.from(arr);
      },
    };
  }

  if (strategy === "normalized_linear") {
    const tokenSets = new Array(records.length);
    const ids = new Int32Array(records.length);
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      ids[i] = rec.id;
      tokenSets[i] = new Set(tokenize(recordText(rec)));
    }
    return {
      strategy,
      search(queryText) {
        const qTokens = tokenize(queryText);
        const hits = [];
        for (let i = 0; i < tokenSets.length; i += 1) {
          const set = tokenSets[i];
          let matchedAll = true;
          for (let q = 0; q < qTokens.length; q += 1) {
            if (!set.has(qTokens[q])) {
              matchedAll = false;
              break;
            }
          }
          if (matchedAll) hits.push(ids[i]);
        }
        return hits;
      },
    };
  }

  if (strategy === "inverted_token_index") {
    const tempPostings = new Map();
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      const toks = tokenize(recordText(rec));
      const seen = new Set();
      for (let t = 0; t < toks.length; t += 1) {
        const tok = toks[t];
        if (seen.has(tok)) continue;
        seen.add(tok);
        let list = tempPostings.get(tok);
        if (!list) {
          list = [];
          tempPostings.set(tok, list);
        }
        list.push(rec.id);
      }
    }
    const index = new Map();
    for (const [tok, list] of tempPostings.entries()) {
      index.set(tok, Int32Array.from(list));
    }

    return {
      strategy,
      search(queryText) {
        const qTokens = tokenize(queryText);
        if (qTokens.length === 0) return [];
        const postings = [];
        const seen = new Set();
        for (let q = 0; q < qTokens.length; q += 1) {
          const tok = qTokens[q];
          if (seen.has(tok)) continue;
          seen.add(tok);
          const list = index.get(tok);
          if (!list) return [];
          postings.push(list);
        }
        postings.sort((a, b) => a.length - b.length);
        let acc = Array.from(postings[0]);
        for (let p = 1; p < postings.length; p += 1) {
          acc = intersectSortedInt32(acc, postings[p]);
          if (acc.length === 0) return [];
        }
        return acc;
      },
    };
  }

  throw new Error(`Unknown search strategy: ${strategy}`);
}
