/**
 * H010: Three-Family Hybrid Ensemble —
 *   1. Rich Structural Hashed Softmax (32K buckets, L2=3.5e-4, labelSmooth=0.002)
 *   2. Modified Kneser-Ney order-6 (exact char context, continuation counts)
 *   3. Digit-Collapsed Modified Kneser-Ney order-6 (generalizes across arbitrary numbers)
 * Pooled with a calibrated uniform tail floor (epsUnif=5e-4) to bound worst-case surprise.
 */

import { performance } from "node:perf_hooks";

function mixHash(h, x) {
  h ^= (x + 0x9e3779b9 + ((h << 6) >>> 0) + (h >>> 2)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  return h;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function charClassId(ch) {
  const code = ch.charCodeAt(0);
  if (code >= 97 && code <= 122) return 1;
  if (code >= 65 && code <= 90) return 2;
  if (code >= 48 && code <= 57) return 3;
  if (code === 10 || code === 13) return 4;
  if (code === 32 || code === 9) return 5;
  if (code === 45 || code === 95) return 6;
  return 7;
}

function buildMknOrder6(seq, alphabetSize, maxOrder = 6) {
  const n = seq.length;
  const base = alphabetSize + 1;

  const tables = new Array(maxOrder + 1);
  for (let k = 1; k <= maxOrder; k += 1) tables[k] = new Map();

  for (let i = 0; i < n; i += 1) {
    const target = seq[i];
    let key = 0;
    const maxK = Math.min(maxOrder, i);
    for (let k = 1; k <= maxK; k += 1) {
      key = key * base + (seq[i - k] + 1);
      const tbl = tables[k];
      let entry = tbl.get(key);
      if (entry === undefined) {
        entry = { total: 0, n1: 0, n2: 0, n3p: 0, counts: new Map() };
        tbl.set(key, entry);
      }
      entry.total += 1;
      const prev = entry.counts.get(target) || 0;
      if (prev === 0) {
        entry.counts.set(target, 1);
        entry.n1 += 1;
      } else if (prev === 1) {
        entry.counts.set(target, 2);
        entry.n1 -= 1;
        entry.n2 += 1;
      } else if (prev === 2) {
        entry.counts.set(target, 3);
        entry.n2 -= 1;
        entry.n3p += 1;
      } else {
        entry.counts.set(target, prev + 1);
      }
    }
  }

  const contTables = new Array(maxOrder);
  for (let k = 1; k < maxOrder; k += 1) {
    const tbl = new Map();
    const higher = tables[k + 1];
    for (const [hKey, hEntry] of higher) {
      const parentKey = Math.floor(hKey / base);
      let pEntry = tbl.get(parentKey);
      if (pEntry === undefined) {
        pEntry = { total: 0, n1: 0, n2: 0, n3p: 0, counts: new Map() };
        tbl.set(parentKey, pEntry);
      }
      for (const sym of hEntry.counts.keys()) {
        pEntry.total += 1;
        const prev = pEntry.counts.get(sym) || 0;
        if (prev === 0) {
          pEntry.counts.set(sym, 1);
          pEntry.n1 += 1;
        } else if (prev === 1) {
          pEntry.counts.set(sym, 2);
          pEntry.n1 -= 1;
          pEntry.n2 += 1;
        } else if (prev === 2) {
          pEntry.counts.set(sym, 3);
          pEntry.n2 -= 1;
          pEntry.n3p += 1;
        } else {
          pEntry.counts.set(sym, prev + 1);
        }
      }
    }
    contTables[k] = tbl;
  }

  const uniCont = new Float64Array(alphabetSize);
  let uniContTotal = 0;
  for (const entry of tables[1].values()) {
    for (const sym of entry.counts.keys()) {
      uniCont[sym] += 1;
      uniContTotal += 1;
    }
  }
  const baseProbs = new Float64Array(alphabetSize);
  const unif = 1 / alphabetSize;
  for (let c = 0; c < alphabetSize; c += 1) {
    const pCont = uniContTotal > 0 ? (uniCont[c] + 0.5) / (uniContTotal + alphabetSize * 0.5) : unif;
    baseProbs[c] = 0.85 * pCont + 0.15 * unif;
  }

  function estimateDiscounts(tbl) {
    let f1 = 0, f2 = 0, f3 = 0, f4 = 0;
    for (const entry of tbl.values()) {
      for (const cnt of entry.counts.values()) {
        if (cnt === 1) f1 += 1;
        else if (cnt === 2) f2 += 1;
        else if (cnt === 3) f3 += 1;
        else if (cnt === 4) f4 += 1;
      }
    }
    if (f1 === 0 || f2 === 0) return [0.75, 1.0, 1.25];
    const Y = f1 / (f1 + 2 * f2);
    const d1 = Math.max(0.1, Math.min(0.95, 1 - 2 * Y * (f2 / f1)));
    const d2 = f3 > 0 ? Math.max(0.2, Math.min(1.9, 2 - 3 * Y * (f3 / f2))) : d1 + 0.25;
    const d3p = (f3 > 0 && f4 > 0) ? Math.max(0.3, Math.min(2.9, 3 - 4 * Y * (f4 / f3))) : d2 + 0.25;
    return [d1, d2, d3p];
  }

  const activeTables = new Array(maxOrder + 1);
  const discounts = new Array(maxOrder + 1);
  let params = alphabetSize;
  for (let k = 1; k < maxOrder; k += 1) {
    activeTables[k] = contTables[k];
    discounts[k] = estimateDiscounts(contTables[k]);
    for (const entry of contTables[k].values()) params += entry.counts.size;
  }
  activeTables[maxOrder] = tables[maxOrder];
  discounts[maxOrder] = estimateDiscounts(tables[maxOrder]);
  for (const entry of tables[maxOrder].values()) params += entry.counts.size;

  const keys = new Float64Array(maxOrder + 1);
  const out = new Float64Array(alphabetSize);

  function predict(context, mapChar) {
    for (let c = 0; c < alphabetSize; c += 1) out[c] = baseProbs[c];
    const ctxLen = context.length;
    const maxK = Math.min(maxOrder, ctxLen);
    let key = 0;
    let validK = 0;
    for (let k = 1; k <= maxK; k += 1) {
      const idx = mapChar(context[ctxLen - k]);
      if (idx === undefined) break;
      key = key * base + (idx + 1);
      keys[k] = key;
      validK = k;
    }

    for (let k = 1; k <= validK; k += 1) {
      const entry = activeTables[k].get(keys[k]);
      if (entry === undefined || entry.total === 0) continue;
      const [d1, d2, d3p] = discounts[k];
      const gamma = Math.min(
        0.999999,
        Math.max(1e-6, (d1 * entry.n1 + d2 * entry.n2 + d3p * entry.n3p) / entry.total),
      );
      const invDenom = 1 / entry.total;
      for (let c = 0; c < alphabetSize; c += 1) out[c] *= gamma;
      for (const [sym, cnt] of entry.counts) {
        const d = cnt === 1 ? d1 : cnt === 2 ? d2 : d3p;
        out[sym] += Math.max(0, cnt - d) * invDenom;
      }
    }

    let sum = 0;
    for (let c = 0; c < alphabetSize; c += 1) sum += out[c];
    const invSum = 1 / sum;
    for (let c = 0; c < alphabetSize; c += 1) out[c] *= invSum;
    return out;
  }

  return { predict, params };
}

export function trainAndEval(trainText, _valText, budgetMs) {
  const tStart = performance.now();
  const vocab = [...new Set(trainText)].sort();
  const V = vocab.length;
  const charToIdx = new Map();
  const idxToClass = new Uint8Array(V);
  const idxToIsIdent = new Uint8Array(V);
  const idxToCollapsed = new Uint16Array(V);
  const idxToIsNewline = new Uint8Array(V);
  const idxToSyntaxBit = new Uint8Array(V);

  const DIGIT_SENTINEL = V + 10;
  const UNK = V + 1;

  // Build compact digit-collapsed alphabet mapping for Component 3
  const colCharMap = new Map();
  const idxToColAlpha = new Uint16Array(V);
  const colSymToOrigIdxs = [];
  let digitColSym = -1;
  let colV = 0;

  for (let i = 0; i < V; i += 1) {
    const ch = vocab[i];
    charToIdx.set(ch, i);
    const cls = charClassId(ch);
    idxToClass[i] = cls;
    idxToIsIdent[i] = (cls === 1 || cls === 2 || cls === 3 || cls === 6) ? 1 : 0;
    idxToCollapsed[i] = cls === 3 ? DIGIT_SENTINEL : i;
    idxToIsNewline[i] = cls === 4 ? 1 : 0;
    if (ch === '"') idxToSyntaxBit[i] = 1;
    else if (ch === "(") idxToSyntaxBit[i] = 2;
    else if (ch === ")") idxToSyntaxBit[i] = 3;
    else if (ch === "{") idxToSyntaxBit[i] = 4;
    else if (ch === "}") idxToSyntaxBit[i] = 5;
    else if (ch === "[") idxToSyntaxBit[i] = 6;
    else if (ch === "]") idxToSyntaxBit[i] = 7;

    if (cls === 3) {
      if (digitColSym === -1) {
        digitColSym = colV;
        colSymToOrigIdxs.push([]);
        colV += 1;
      }
      idxToColAlpha[i] = digitColSym;
      colSymToOrigIdxs[digitColSym].push(i);
      colCharMap.set(ch, digitColSym);
    } else {
      idxToColAlpha[i] = colV;
      colSymToOrigIdxs.push([i]);
      colCharMap.set(ch, colV);
      colV += 1;
    }
  }

  const n = trainText.length;
  const ids = new Uint16Array(n);
  const colIds = new Uint16Array(n);
  const digitCounts = new Float64Array(V);
  let totalDigits = 0;
  for (let i = 0; i < n; i += 1) {
    const id = charToIdx.get(trainText[i]) ?? 0;
    ids[i] = id;
    colIds[i] = idxToColAlpha[id];
    if (idxToClass[id] === 3) {
      digitCounts[id] += 1;
      totalDigits += 1;
    }
  }
  const digitDist = new Float64Array(V);
  if (digitColSym >= 0) {
    const dList = colSymToOrigIdxs[digitColSym];
    const denom = totalDigits + dList.length * 0.5;
    for (let k = 0; k < dList.length; k += 1) {
      const idx = dList[k];
      digitDist[idx] = (digitCounts[idx] + 0.5) / denom;
    }
  }

  // Component 1: MKN order-6 on exact alphabet
  const mkn = buildMknOrder6(ids, V, 6);
  // Component 2: MKN order-6 on digit-collapsed alphabet
  const colMkn = buildMknOrder6(colIds, colV, 6);

  // Component 3: Rich Structural Hashed Softmax (32K buckets)
  const BUCKETS = 32768;
  const MASK = BUCKETS - 1;
  const NUM_FEATS = 20;

  const W = new Float32Array(BUCKETS * V);
  const G = new Float32Array(BUCKETS * V);
  G.fill(0.1);
  const bias = new Float64Array(V);
  const biasG = new Float64Array(V);
  biasG.fill(0.1);

  const uniCounts = new Float64Array(V);
  for (let i = 0; i < n; i += 1) uniCounts[ids[i]] += 1;
  let logMean = 0;
  for (let c = 0; c < V; c += 1) {
    bias[c] = Math.log((uniCounts[c] + 1) / (n + V));
    logMean += bias[c];
  }
  logMean /= V;
  for (let c = 0; c < V; c += 1) bias[c] -= logMean;

  const featBuf = new Int32Array(NUM_FEATS);
  const logits = new Float64Array(V);
  const lrProbs = new Float64Array(V);
  const outProbs = new Float64Array(V);

  function extractFeatures(getCharId, len, out) {
    const c1 = len >= 1 ? getCharId(len - 1) : UNK;
    const c2 = len >= 2 ? getCharId(len - 2) : UNK;
    const c3 = len >= 3 ? getCharId(len - 3) : UNK;
    const c4 = len >= 4 ? getCharId(len - 4) : UNK;
    const c5 = len >= 5 ? getCharId(len - 5) : UNK;
    const c6 = len >= 6 ? getCharId(len - 6) : UNK;

    let h = mixHash(11, c1);
    out[0] = h & MASK;
    h = mixHash(h, c2);
    out[1] = h & MASK;
    h = mixHash(h, c3);
    out[2] = h & MASK;
    h = mixHash(h, c4);
    out[3] = h & MASK;
    h = mixHash(h, c5);
    out[4] = h & MASK;
    h = mixHash(h, c6);
    out[5] = h & MASK;

    out[6] = mixHash(mixHash(23, c2), 101) & MASK;
    out[7] = mixHash(mixHash(37, c3), c1) & MASK;
    out[8] = mixHash(mixHash(mixHash(53, c4), c3), c1) & MASK;

    let hc = 71;
    const kMax = Math.min(12, len);
    for (let k = 1; k <= kMax; k += 1) {
      const id = getCharId(len - k);
      const cls = id < V ? idxToClass[id] : 0;
      hc = mixHash(hc, cls + 1);
      if (k === 4) out[9] = hc & MASK;
      if (k === 8) out[10] = hc & MASK;
    }
    if (kMax < 4) out[9] = hc & MASK;
    if (kMax < 8) out[10] = hc & MASK;
    out[11] = hc & MASK;

    let hdg = 191;
    const dgMax = Math.min(8, len);
    for (let k = 1; k <= dgMax; k += 1) {
      const id = getCharId(len - k);
      const col = id < V ? idxToCollapsed[id] : UNK;
      hdg = mixHash(hdg, col);
      if (k === 4) out[12] = hdg & MASK;
    }
    if (dgMax < 4) out[12] = hdg & MASK;
    out[13] = hdg & MASK;

    const scanMax = Math.min(48, len);
    let posInLine = scanMax;
    let foundNl = false;
    let delimHash = 97;
    let delimCount = 0;
    let curTokLen = 0;
    let inCurTok = true;
    let prevTokHash = 211;
    let prev2TokHash = 223;
    let tokState = 0;
    let lastDelim = UNK;
    let curTokStart = -1;

    let quoteParity = 0;
    let parenBal = 0;
    let braceBal = 0;
    let bracketBal = 0;

    for (let k = 1; k <= scanMax; k += 1) {
      const pos = len - k;
      const id = getCharId(pos);
      if (!foundNl && id < V && idxToIsNewline[id] === 1) {
        posInLine = k - 1;
        foundNl = true;
      }
      if (id < V) {
        const sb = idxToSyntaxBit[id];
        if (sb === 1) quoteParity ^= 1;
        else if (sb === 2) parenBal += 1;
        else if (sb === 3) parenBal -= 1;
        else if (sb === 4) braceBal += 1;
        else if (sb === 5) braceBal -= 1;
        else if (sb === 6) bracketBal += 1;
        else if (sb === 7) bracketBal -= 1;
      }

      const isIdent = id < V && idxToIsIdent[id] === 1;
      if (!isIdent) {
        if (delimCount === 0) lastDelim = id;
        if (delimCount < 4) {
          delimHash = mixHash(delimHash, id + 2);
          delimCount += 1;
        }
        if (inCurTok) {
          inCurTok = false;
          curTokStart = pos + 1;
          tokState = 1;
        } else if (tokState === 2) {
          tokState = 3;
        } else if (tokState === 4) {
          tokState = 5;
        }
      } else {
        if (inCurTok) {
          curTokLen += 1;
        } else if (tokState === 1 || tokState === 2) {
          tokState = 2;
          prevTokHash = mixHash(prevTokHash, id);
        } else if (tokState === 3 || tokState === 4) {
          tokState = 4;
          prev2TokHash = mixHash(prev2TokHash, id);
        }
      }
    }
    if (inCurTok) curTokStart = len - curTokLen;

    const lineBucket = posInLine === 0 ? 0 : posInLine <= 1 ? 1 : posInLine <= 3 ? 2 : posInLine <= 7 ? 3 : posInLine <= 15 ? 4 : posInLine <= 31 ? 5 : 6;
    const runBucket = curTokLen === 0 ? 0 : curTokLen <= 2 ? 1 : curTokLen <= 5 ? 2 : curTokLen <= 10 ? 3 : 4;
    const syntaxState =
      (quoteParity & 1) |
      ((parenBal > 0 ? 1 : 0) << 1) |
      ((braceBal > 0 ? 1 : 0) << 2) |
      ((bracketBal > 0 ? 1 : 0) << 3);

    out[14] = delimHash & MASK;
    out[15] = mixHash(mixHash(151, delimHash), runBucket) & MASK;
    out[16] = mixHash(mixHash(mixHash(167, prevTokHash), lastDelim), runBucket) & MASK;
    out[17] = mixHash(mixHash(179, prev2TokHash), lastDelim) & MASK;
    out[18] = mixHash(mixHash(mixHash(233, lineBucket), c1), syntaxState) & MASK;

    let htp = mixHash(251, lastDelim);
    if (curTokStart >= 0 && curTokLen > 0) {
      const pLim = Math.min(3, curTokLen);
      for (let p = 0; p < pLim; p += 1) {
        const pid = getCharId(curTokStart + p);
        htp = mixHash(htp, pid < V ? idxToCollapsed[pid] : UNK);
      }
    }
    out[19] = mixHash(htp, runBucket) & MASK;
  }

  function forwardLr(feats) {
    for (let c = 0; c < V; c += 1) logits[c] = bias[c];
    for (let f = 0; f < NUM_FEATS; f += 1) {
      const off = feats[f] * V;
      for (let c = 0; c < V; c += 1) logits[c] += W[off + c];
    }
    let maxL = logits[0];
    for (let c = 1; c < V; c += 1) if (logits[c] > maxL) maxL = logits[c];
    let sumExp = 0;
    for (let c = 0; c < V; c += 1) {
      const e = Math.exp(logits[c] - maxL);
      lrProbs[c] = e;
      sumExp += e;
    }
    const invSum = 1 / sumExp;
    for (let c = 0; c < V; c += 1) lrProbs[c] *= invSum;
  }

  const getTrainId = (idx) => ids[idx];
  const trainFeats = new Int32Array(n * NUM_FEATS);
  for (let i = 0; i < n; i += 1) {
    extractFeatures(getTrainId, i, featBuf);
    trainFeats.set(featBuf, i * NUM_FEATS);
  }

  const order = new Int32Array(n);
  for (let i = 0; i < n; i += 1) order[i] = i;
  const rng = mulberry32(0x1337cafe);

  const maxMs = Math.min(3000, Math.max(800, budgetMs * 0.60));
  const MAX_EPOCHS = 8;
  const baseLr = 0.19;
  const l2 = 3.5e-4;
  const labelSmooth = 0.002;
  const smoothTarget = 1 - labelSmooth;
  const smoothOther = labelSmooth / V;

  for (let epoch = 0; epoch < MAX_EPOCHS; epoch += 1) {
    if (performance.now() - tStart > maxMs) break;
    for (let i = n - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }

    const lr = baseLr / (1 + 0.20 * epoch);
    const decay = 1 - lr * l2;

    for (let step = 0; step < n; step += 1) {
      if ((step & 4095) === 0 && performance.now() - tStart > maxMs) break;
      const i = order[step];
      const target = ids[i];
      const fBase = i * NUM_FEATS;

      for (let c = 0; c < V; c += 1) logits[c] = bias[c];
      for (let f = 0; f < NUM_FEATS; f += 1) {
        const off = trainFeats[fBase + f] * V;
        for (let c = 0; c < V; c += 1) logits[c] += W[off + c];
      }

      let maxL = logits[0];
      for (let c = 1; c < V; c += 1) if (logits[c] > maxL) maxL = logits[c];
      let sumExp = 0;
      for (let c = 0; c < V; c += 1) {
        const e = Math.exp(logits[c] - maxL);
        lrProbs[c] = e;
        sumExp += e;
      }
      const invSum = 1 / sumExp;
      for (let c = 0; c < V; c += 1) lrProbs[c] *= invSum;

      for (let c = 0; c < V; c += 1) {
        const y = c === target ? smoothTarget + smoothOther : smoothOther;
        const g = lrProbs[c] - y;
        const bg = biasG[c] + g * g;
        biasG[c] = bg;
        bias[c] -= (lr * 0.25 * g) / Math.sqrt(bg);
      }

      for (let f = 0; f < NUM_FEATS; f += 1) {
        const off = trainFeats[fBase + f] * V;
        for (let c = 0; c < V; c += 1) {
          const y = c === target ? smoothTarget + smoothOther : smoothOther;
          const g = lrProbs[c] - y;
          const gi = G[off + c] + g * g;
          G[off + c] = gi;
          W[off + c] = W[off + c] * decay - (lr * g) / Math.sqrt(gi);
        }
      }
    }
  }

  let activeParams = V + mkn.params + colMkn.params;
  for (let i = 0; i < W.length; i += 1) if (W[i] !== 0) activeParams += 1;

  const predFeatBuf = new Int32Array(NUM_FEATS);
  const wLr = 0.74;
  const wMkn = 0.14;
  const wCol = 0.12;
  const epsUnif = 5e-4;
  const unifFloor = epsUnif / V;
  const scaleMain = 1 - epsUnif;
  const mapExact = (ch) => charToIdx.get(ch);
  const mapCol = (ch) => colCharMap.get(ch);

  return {
    modelName: "ensemble3-softmax-mkn6-digitcol6",
    params: activeParams,
    vocab,
    predictProbs(context) {
      const len = context.length;
      const getCtxId = (idx) => {
        const id = charToIdx.get(context[idx]);
        return id === undefined ? UNK : id;
      };
      extractFeatures(getCtxId, len, predFeatBuf);
      forwardLr(predFeatBuf);
      const pm = mkn.predict(context, mapExact);
      const pc = colMkn.predict(context, mapCol);

      // Expand digit-collapsed distribution back to full vocab V
      let sum = 0;
      for (let c = 0; c < V; c += 1) {
        const colSym = idxToColAlpha[c];
        const pCol = colSym === digitColSym ? pc[colSym] * digitDist[c] : pc[colSym];
        const p = scaleMain * (wLr * lrProbs[c] + wMkn * pm[c] + wCol * pCol) + unifFloor;
        outProbs[c] = p;
        sum += p;
      }
      const invSum = 1 / sum;
      for (let c = 0; c < V; c += 1) outProbs[c] *= invSum;
      return outProbs;
    },
  };
}
