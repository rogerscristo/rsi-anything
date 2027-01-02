/**
 * H012: Stateless multi-codec container combining two orthogonal pure-JS engines:
 *   - Mode 0x00: Stored raw (incompressible fallback)
 *   - Mode 0x06: BWT + MTF-1 + Context-Adaptive 32-bit Binary Range Coder (from H006)
 *   - Mode 0x0b: PPM-SEE Order-12 exact trie + binary SEE + 32-bit Range Coder (from H011)
 *
 * For each input payload, both codecs run independently and the smallest bit-exact frame
 * is emitted (1-byte mode header selects the matching decoder). Completely stateless and
 * general-purpose (same design philosophy as multi-mode frame selectors in modern codecs).
 */

// ---------------------------------------------------------------------------
// Shared carry-buffered 32-bit Range Coder (binary + multi-symbol)
// ---------------------------------------------------------------------------

class RangeEncoder {
  constructor() {
    this.out = [];
    this.low = 0;
    this.range = 0xffffffff;
    this.cache = 0;
    this.cacheSize = 1;
  }
  shiftLow() {
    const carry = this.low >= 0x100000000 ? 1 : 0;
    if (this.low < 0xff000000 || carry) {
      let temp = this.cache;
      do {
        this.out.push((temp + carry) & 0xff);
        temp = 0xff;
      } while (--this.cacheSize !== 0);
      this.cache = (this.low >>> 24) & 0xff;
    }
    this.cacheSize += 1;
    this.low = (this.low & 0x00ffffff) * 256;
  }
  encode(cumLow, freq, total) {
    const r = Math.floor(this.range / total);
    this.low += r * cumLow;
    this.range = r * freq;
    while (this.range < 0x01000000) {
      this.range *= 256;
      this.shiftLow();
    }
  }
  encodeBit(probs, idx, bit, rate) {
    const p = probs[idx];
    const bound = (this.range >>> 11) * p;
    if (bit === 0) {
      this.range = bound;
      probs[idx] = p + ((2048 - p) >>> rate);
    } else {
      this.low += bound;
      this.range -= bound;
      probs[idx] = p - (p >>> rate);
    }
    if (this.range < 0x01000000) {
      this.range = this.range * 256;
      this.shiftLow();
    }
  }
  flush() {
    for (let i = 0; i < 5; i += 1) this.shiftLow();
  }
}

class RangeDecoder {
  constructor(data, offset) {
    this.data = data;
    this.pos = offset;
    this.range = 0xffffffff;
    this.code = 0;
    this.r = 1;
    for (let i = 0; i < 5; i += 1) {
      this.code = (this.code * 256 + (this.pos < this.data.length ? this.data[this.pos++] : 0)) >>> 0;
    }
  }
  getFreq(total) {
    this.r = Math.floor(this.range / total);
    const val = Math.floor(this.code / this.r);
    return val >= total ? total - 1 : val;
  }
  decode(cumLow, freq) {
    this.code = (this.code - this.r * cumLow) >>> 0;
    this.range = this.r * freq;
    while (this.range < 0x01000000) {
      this.range *= 256;
      this.code = (this.code * 256 + (this.pos < this.data.length ? this.data[this.pos++] : 0)) >>> 0;
    }
  }
  decodeBit(probs, idx, rate) {
    const p = probs[idx];
    const bound = (this.range >>> 11) * p;
    let bit;
    if (this.code < bound) {
      this.range = bound;
      probs[idx] = p + ((2048 - p) >>> rate);
      bit = 0;
    } else {
      this.code -= bound;
      this.range -= bound;
      probs[idx] = p - (p >>> rate);
      bit = 1;
    }
    if (this.range < 0x01000000) {
      this.range = this.range * 256;
      this.code = (this.code * 256 + (this.pos < this.data.length ? this.data[this.pos++] : 0)) >>> 0;
    }
    return bit;
  }
}

function makeProbs(size) {
  const p = new Int32Array(size);
  p.fill(1024);
  return p;
}

function buildAlphabet(input) {
  const bitmap = new Uint8Array(32);
  const present = new Uint8Array(256);
  const alphabet = [];
  for (let i = 0; i < input.length; i += 1) {
    const b = input[i];
    if (!present[b]) {
      present[b] = 1;
      bitmap[b >>> 3] |= 1 << (b & 7);
    }
  }
  for (let b = 0; b < 256; b += 1) {
    if (present[b]) alphabet.push(b);
  }
  return { bitmap, alphabet };
}

function readAlphabet(input, offset) {
  const alphabet = [];
  for (let b = 0; b < 256; b += 1) {
    if ((input[offset + (b >>> 3)] & (1 << (b & 7))) !== 0) alphabet.push(b);
  }
  return alphabet;
}

// ---------------------------------------------------------------------------
// Engine A: BWT + MTF-1 + Context-Adaptive 32-bit Binary Range Coder (0x06)
// ---------------------------------------------------------------------------

function bwtEncode(input) {
  const n = input.length;
  const sa = new Int32Array(n);
  const newSa = new Int32Array(n);
  const rank = new Int32Array(n);
  const newRank = new Int32Array(n);
  const cnt = new Int32Array(Math.max(256, n));

  for (let i = 0; i < n; i += 1) {
    rank[i] = input[i];
    cnt[input[i]] += 1;
  }
  for (let i = 1; i < 256; i += 1) cnt[i] += cnt[i - 1];
  for (let i = n - 1; i >= 0; i -= 1) sa[--cnt[rank[i]]] = i;

  let classes = 1;
  newRank[sa[0]] = 0;
  for (let i = 1; i < n; i += 1) {
    if (rank[sa[i]] !== rank[sa[i - 1]]) classes += 1;
    newRank[sa[i]] = classes - 1;
  }
  rank.set(newRank);

  for (let k = 1; k < n && classes < n; k <<= 1) {
    for (let i = 0; i < n; i += 1) {
      let s = sa[i] - k;
      if (s < 0) s += n;
      newSa[i] = s;
    }
    cnt.fill(0, 0, classes);
    for (let i = 0; i < n; i += 1) cnt[rank[newSa[i]]] += 1;
    for (let i = 1; i < classes; i += 1) cnt[i] += cnt[i - 1];
    for (let i = n - 1; i >= 0; i -= 1) {
      const idx = newSa[i];
      sa[--cnt[rank[idx]]] = idx;
    }
    newRank[sa[0]] = 0;
    let nextClasses = 1;
    for (let i = 1; i < n; i += 1) {
      const cur = sa[i];
      const prev = sa[i - 1];
      let cur2 = cur + k;
      if (cur2 >= n) cur2 -= n;
      let prev2 = prev + k;
      if (prev2 >= n) prev2 -= n;
      if (rank[cur] !== rank[prev] || rank[cur2] !== rank[prev2]) nextClasses += 1;
      newRank[cur] = nextClasses - 1;
    }
    rank.set(newRank);
    classes = nextClasses;
  }

  const lastCol = new Uint8Array(n);
  let primaryIndex = 0;
  for (let i = 0; i < n; i += 1) {
    const s = sa[i];
    if (s === 0) {
      primaryIndex = i;
      lastCol[i] = input[n - 1];
    } else {
      lastCol[i] = input[s - 1];
    }
  }
  return { lastCol, primaryIndex };
}

function bwtDecode(lastCol, primaryIndex) {
  const n = lastCol.length;
  const counts = new Int32Array(256);
  for (let i = 0; i < n; i += 1) counts[lastCol[i]] += 1;
  const base = new Int32Array(256);
  let sum = 0;
  for (let i = 0; i < 256; i += 1) {
    base[i] = sum;
    sum += counts[i];
  }
  const lf = new Int32Array(n);
  for (let i = 0; i < n; i += 1) {
    const c = lastCol[i];
    lf[i] = base[c]++;
  }
  const out = new Uint8Array(n);
  let idx = primaryIndex;
  for (let i = n - 1; i >= 0; i -= 1) {
    out[i] = lastCol[idx];
    idx = lf[idx];
  }
  return out;
}

function mtfBucket(v) {
  if (v === 0) return 0;
  if (v === 1) return 1;
  if (v <= 3) return 2;
  if (v <= 7) return 3;
  if (v <= 15) return 4;
  return 5;
}

function zeroStreakBin(s) {
  if (s === 0) return 0;
  if (s === 1) return 1;
  if (s <= 3) return 2;
  if (s <= 7) return 3;
  if (s <= 15) return 4;
  return 5;
}

function makeMtfModel() {
  return {
    isZero: makeProbs(6 * 4),
    cascade: makeProbs(12 * 8),
    b2: makeProbs(6 * 2),
    b3: makeProbs(6 * 4),
    b4: makeProbs(4 * 8),
    b5: makeProbs(16),
    b6: makeProbs(32),
    b7: makeProbs(64),
    b8: makeProbs(128),
  };
}

function encodeMtfSym(rc, m, val, ctxZero, ctxCas, prevNZ, alphaSize) {
  if (val === 0) {
    rc.encodeBit(m.isZero, ctxZero, 0, 5);
    return;
  }
  rc.encodeBit(m.isZero, ctxZero, 1, 5);
  if (alphaSize <= 2) return;
  if (val === 1) {
    rc.encodeBit(m.cascade, ctxCas * 8 + 0, 0, 5);
    return;
  }
  rc.encodeBit(m.cascade, ctxCas * 8 + 0, 1, 5);
  if (alphaSize <= 4) {
    if (alphaSize > 3) rc.encodeBit(m.b2, prevNZ * 2, val - 2, 5);
    return;
  }
  if (val <= 3) {
    rc.encodeBit(m.cascade, ctxCas * 8 + 1, 0, 5);
    rc.encodeBit(m.b2, prevNZ * 2, val - 2, 5);
    return;
  }
  rc.encodeBit(m.cascade, ctxCas * 8 + 1, 1, 5);
  if (val <= 7) {
    if (alphaSize > 8) rc.encodeBit(m.cascade, ctxCas * 8 + 2, 0, 5);
    let node = 1;
    const base = prevNZ * 4;
    const off = val - 4;
    for (let b = 1; b >= 0; b -= 1) {
      const bit = (off >>> b) & 1;
      rc.encodeBit(m.b3, base + node, bit, 5);
      node = (node << 1) | bit;
    }
    return;
  }
  rc.encodeBit(m.cascade, ctxCas * 8 + 2, 1, 5);
  if (val <= 15) {
    if (alphaSize > 16) rc.encodeBit(m.cascade, ctxCas * 8 + 3, 0, 5);
    let node = 1;
    const base = (prevNZ & 3) * 8;
    const off = val - 8;
    for (let b = 2; b >= 0; b -= 1) {
      const bit = (off >>> b) & 1;
      rc.encodeBit(m.b4, base + node, bit, 5);
      node = (node << 1) | bit;
    }
    return;
  }
  rc.encodeBit(m.cascade, ctxCas * 8 + 3, 1, 5);
  if (val <= 31) {
    if (alphaSize > 32) rc.encodeBit(m.cascade, ctxCas * 8 + 4, 0, 5);
    let node = 1;
    const off = val - 16;
    for (let b = 3; b >= 0; b -= 1) {
      const bit = (off >>> b) & 1;
      rc.encodeBit(m.b5, node, bit, 5);
      node = (node << 1) | bit;
    }
    return;
  }
  rc.encodeBit(m.cascade, ctxCas * 8 + 4, 1, 5);
  if (val <= 63) {
    if (alphaSize > 64) rc.encodeBit(m.cascade, ctxCas * 8 + 5, 0, 5);
    let node = 1;
    const off = val - 32;
    for (let b = 4; b >= 0; b -= 1) {
      const bit = (off >>> b) & 1;
      rc.encodeBit(m.b6, node, bit, 5);
      node = (node << 1) | bit;
    }
    return;
  }
  rc.encodeBit(m.cascade, ctxCas * 8 + 5, 1, 5);
  if (val <= 127) {
    if (alphaSize > 128) rc.encodeBit(m.cascade, ctxCas * 8 + 6, 0, 5);
    let node = 1;
    const off = val - 64;
    for (let b = 5; b >= 0; b -= 1) {
      const bit = (off >>> b) & 1;
      rc.encodeBit(m.b7, node, bit, 5);
      node = (node << 1) | bit;
    }
    return;
  }
  rc.encodeBit(m.cascade, ctxCas * 8 + 6, 1, 5);
  let node = 1;
  const off = val - 128;
  for (let b = 6; b >= 0; b -= 1) {
    const bit = (off >>> b) & 1;
    rc.encodeBit(m.b8, node, bit, 5);
    node = (node << 1) | bit;
  }
}

function decodeMtfSym(rc, m, ctxZero, ctxCas, prevNZ, alphaSize) {
  if (rc.decodeBit(m.isZero, ctxZero, 5) === 0) return 0;
  if (alphaSize <= 2) return 1;
  if (rc.decodeBit(m.cascade, ctxCas * 8 + 0, 5) === 0) return 1;
  if (alphaSize <= 4) {
    if (alphaSize <= 3) return 2;
    return 2 + rc.decodeBit(m.b2, prevNZ * 2, 5);
  }
  if (rc.decodeBit(m.cascade, ctxCas * 8 + 1, 5) === 0) {
    return 2 + rc.decodeBit(m.b2, prevNZ * 2, 5);
  }
  if (alphaSize <= 8 || rc.decodeBit(m.cascade, ctxCas * 8 + 2, 5) === 0) {
    let node = 1;
    const base = prevNZ * 4;
    for (let b = 0; b < 2; b += 1) node = (node << 1) | rc.decodeBit(m.b3, base + node, 5);
    return 4 + (node - 4);
  }
  if (alphaSize <= 16 || rc.decodeBit(m.cascade, ctxCas * 8 + 3, 5) === 0) {
    let node = 1;
    const base = (prevNZ & 3) * 8;
    for (let b = 0; b < 3; b += 1) node = (node << 1) | rc.decodeBit(m.b4, base + node, 5);
    return 8 + (node - 8);
  }
  if (alphaSize <= 32 || rc.decodeBit(m.cascade, ctxCas * 8 + 4, 5) === 0) {
    let node = 1;
    for (let b = 0; b < 4; b += 1) node = (node << 1) | rc.decodeBit(m.b5, node, 5);
    return 16 + (node - 16);
  }
  if (alphaSize <= 64 || rc.decodeBit(m.cascade, ctxCas * 8 + 5, 5) === 0) {
    let node = 1;
    for (let b = 0; b < 5; b += 1) node = (node << 1) | rc.decodeBit(m.b6, node, 5);
    return 32 + (node - 32);
  }
  if (alphaSize <= 128 || rc.decodeBit(m.cascade, ctxCas * 8 + 6, 5) === 0) {
    let node = 1;
    for (let b = 0; b < 6; b += 1) node = (node << 1) | rc.decodeBit(m.b7, node, 5);
    return 64 + (node - 64);
  }
  let node = 1;
  for (let b = 0; b < 7; b += 1) node = (node << 1) | rc.decodeBit(m.b8, node, 5);
  return 128 + (node - 128);
}

function compressBwtRc(input, bitmap, mtfInit) {
  const n = input.length;
  const { lastCol, primaryIndex } = bwtEncode(input);
  const mtf = mtfInit.slice();
  const alphaSize = mtf.length;
  const rc = new RangeEncoder();
  const model = makeMtfModel();

  if (alphaSize > 1) {
    let zeroStreak = 0;
    let prevNZ = 0;
    let prevSym = 0;
    let lastWasZero = 0;
    let prevNonZeroForB = 0;
    for (let i = 0; i < n; i += 1) {
      const b = lastCol[i];
      let idx = 0;
      while (mtf[idx] !== b) idx += 1;
      if (idx === 1) {
        mtf[1] = mtf[0];
        mtf[0] = b;
      } else if (idx > 1) {
        for (let j = idx; j > 1; j -= 1) mtf[j] = mtf[j - 1];
        mtf[1] = b;
      }
      const ctxZero = zeroStreakBin(zeroStreak) * 4 + prevNZ;
      const ctxCas = prevSym * 2 + lastWasZero;
      encodeMtfSym(rc, model, idx, ctxZero, ctxCas, prevNonZeroForB, alphaSize);
      if (idx === 0) {
        zeroStreak += 1;
        lastWasZero = 1;
        prevSym = 0;
      } else {
        zeroStreak = 0;
        lastWasZero = 0;
        const bk = mtfBucket(idx);
        prevSym = bk;
        prevNonZeroForB = bk;
        prevNZ = bk <= 1 ? 0 : bk === 2 ? 1 : bk === 3 ? 2 : 3;
      }
    }
    rc.flush();
  }

  const headerLen = 1 + 4 + 4 + 32;
  const res = new Uint8Array(headerLen + rc.out.length);
  res[0] = 6;
  res[1] = n & 0xff;
  res[2] = (n >>> 8) & 0xff;
  res[3] = (n >>> 16) & 0xff;
  res[4] = (n >>> 24) & 0xff;
  res[5] = primaryIndex & 0xff;
  res[6] = (primaryIndex >>> 8) & 0xff;
  res[7] = (primaryIndex >>> 16) & 0xff;
  res[8] = (primaryIndex >>> 24) & 0xff;
  res.set(bitmap, 9);
  res.set(rc.out, headerLen);
  return res;
}

function decompressBwtRc(input) {
  const headerLen = 1 + 4 + 4 + 32;
  if (input.length < headerLen) throw new Error("Truncated BWT-RC header");
  const rawLen =
    (input[1] | (input[2] << 8) | (input[3] << 16) | (input[4] << 24)) >>> 0;
  const primaryIndex =
    (input[5] | (input[6] << 8) | (input[7] << 16) | (input[8] << 24)) >>> 0;
  if (primaryIndex >= rawLen) throw new Error("Invalid BWT primary index");

  const mtf = readAlphabet(input, 9);
  const alphaSize = mtf.length;
  if (alphaSize === 0) throw new Error("Empty alphabet bitmap");

  const lastCol = new Uint8Array(rawLen);
  if (alphaSize === 1) {
    lastCol.fill(mtf[0]);
  } else {
    const rc = new RangeDecoder(input, headerLen);
    const model = makeMtfModel();
    let zeroStreak = 0;
    let prevNZ = 0;
    let prevSym = 0;
    let lastWasZero = 0;
    let prevNonZeroForB = 0;
    for (let i = 0; i < rawLen; i += 1) {
      const ctxZero = zeroStreakBin(zeroStreak) * 4 + prevNZ;
      const ctxCas = prevSym * 2 + lastWasZero;
      const idx = decodeMtfSym(rc, model, ctxZero, ctxCas, prevNonZeroForB, alphaSize);
      if (idx >= alphaSize) throw new Error(`Invalid MTF index: ${idx}`);
      const b = mtf[idx];
      lastCol[i] = b;
      if (idx === 1) {
        mtf[1] = mtf[0];
        mtf[0] = b;
      } else if (idx > 1) {
        for (let j = idx; j > 1; j -= 1) mtf[j] = mtf[j - 1];
        mtf[1] = b;
      }
      if (idx === 0) {
        zeroStreak += 1;
        lastWasZero = 1;
        prevSym = 0;
      } else {
        zeroStreak = 0;
        lastWasZero = 0;
        const bk = mtfBucket(idx);
        prevSym = bk;
        prevNonZeroForB = bk;
        prevNZ = bk <= 1 ? 0 : bk === 2 ? 1 : bk === 3 ? 2 : 3;
      }
    }
  }
  return bwtDecode(lastCol, primaryIndex);
}

// ---------------------------------------------------------------------------
// Engine B: PPM-SEE Order-12 Exact Trie + Binary SEE + Range Coder (0x0b)
// ---------------------------------------------------------------------------

const MAX_ORDER = 12;
const MAX_NODE_SUM = 256;

class PpmNode {
  constructor() {
    this.syms = [];
    this.counts = [];
    this.sum = 0;
    this.children = null;
  }
  getChild(b) {
    return this.children !== null ? this.children.get(b) : undefined;
  }
  ensureChild(b) {
    if (this.children === null) this.children = new Map();
    let ch = this.children.get(b);
    if (ch === undefined) {
      ch = new PpmNode();
      this.children.set(b, ch);
    }
    return ch;
  }
  update(sym, inc) {
    const syms = this.syms;
    const counts = this.counts;
    const len = syms.length;
    for (let i = 0; i < len; i += 1) {
      if (syms[i] === sym) {
        counts[i] += inc;
        this.sum += inc;
        if (this.sum > MAX_NODE_SUM) this.rescale();
        return;
      }
    }
    syms.push(sym);
    counts.push(1);
    this.sum += 1;
    if (this.sum > MAX_NODE_SUM) this.rescale();
  }
  rescale() {
    const counts = this.counts;
    let s = 0;
    for (let i = 0; i < counts.length; i += 1) {
      const nc = (counts[i] + 1) >>> 1;
      counts[i] = nc;
      s += nc;
    }
    this.sum = s;
  }
}

function makeSeeProbs() {
  const size = 7 * 5 * 4 * 5 * 2;
  const probs = new Int32Array(size);
  for (let o = 0; o < 7; o += 1) {
    for (let u = 0; u < 5; u += 1) {
      for (let s = 0; s < 4; s += 1) {
        for (let h = 0; h < 5; h += 1) {
          for (let e = 0; e < 2; e += 1) {
            let p;
            if (u === 0) p = 880 + o * 145 + s * 150 + h * 150 - e * 140;
            else p = 1120 + s * 185 - u * 115 + h * 70 - e * 90;
            probs[(((((o * 5 + u) * 4 + s) * 5) + h) * 2) + e] = Math.max(256, Math.min(2016, p));
          }
        }
      }
    }
  }
  return probs;
}

function seeIndex(ord, visible, total, hitStreak, prevEsc) {
  const o = ord === 0 ? 0 : ord === 1 ? 1 : ord === 2 ? 2 : ord === 3 ? 3 : ord <= 5 ? 4 : ord <= 8 ? 5 : 6;
  const u = visible === 1 ? 0 : visible === 2 ? 1 : visible <= 4 ? 2 : visible <= 8 ? 3 : 4;
  const s = total <= 2 ? 0 : total <= 6 ? 1 : total <= 16 ? 2 : 3;
  const h = hitStreak === 0 ? 0 : hitStreak === 1 ? 1 : hitStreak <= 3 ? 2 : hitStreak <= 7 ? 3 : 4;
  return (((((o * 5 + u) * 4 + s) * 5) + h) * 2) + prevEsc;
}

function updateContexts(root, data, pos, maxOrd, sym, stopOrd) {
  const depth = Math.min(maxOrd, pos);
  for (let ord = depth; ord >= stopOrd; ord -= 1) {
    let cur = root;
    const start = pos - ord;
    for (let p = start; p < pos; p += 1) cur = cur.ensureChild(data[p]);
    cur.update(sym, 2);
  }
}

function compressPpmSee(input, bitmap, alphabet) {
  const n = input.length;
  const rc = new RangeEncoder();
  const root = new PpmNode();
  const seeProbs = makeSeeProbs();
  const excl = new Uint32Array(256);
  let exclGen = 1;
  let hitStreak = 0;

  for (let pos = 0; pos < n; pos += 1) {
    const sym = input[pos];
    exclGen += 1;
    const depth = Math.min(MAX_ORDER, pos);
    let encoded = false;
    let matchedOrd = 0;
    let prevEsc = 0;

    for (let ord = depth; ord >= 0; ord -= 1) {
      let cur = root;
      let ok = true;
      const start = pos - ord;
      for (let p = start; p < pos; p += 1) {
        cur = cur.getChild(input[p]);
        if (cur === undefined) {
          ok = false;
          break;
        }
      }
      if (!ok || cur.syms.length === 0) continue;

      const syms = cur.syms;
      const counts = cur.counts;
      const len = syms.length;
      let total = 0;
      let foundFreq = 0;
      let foundCum = 0;
      let visible = 0;
      for (let i = 0; i < len; i += 1) {
        const s = syms[i];
        if (excl[s] !== exclGen) {
          const c = counts[i];
          if (s === sym) {
            foundFreq = c;
            foundCum = total;
          }
          total += c;
          visible += 1;
        }
      }
      if (visible === 0) continue;

      const si = seeIndex(ord, visible, total, hitStreak, prevEsc);
      const rate = visible === 1 ? 4 : 5;
      if (foundFreq > 0) {
        rc.encodeBit(seeProbs, si, 0, rate);
        if (visible > 1) rc.encode(foundCum, foundFreq, total);
        encoded = true;
        matchedOrd = ord;
        if (ord >= 2) hitStreak = Math.min(hitStreak + 1, 16);
        else hitStreak = 0;
        break;
      }

      rc.encodeBit(seeProbs, si, 1, rate);
      prevEsc = 1;
      hitStreak = 0;
      for (let i = 0; i < len; i += 1) excl[syms[i]] = exclGen;
    }

    if (!encoded) {
      let total = 0;
      let foundCum = 0;
      for (let i = 0; i < alphabet.length; i += 1) {
        const s = alphabet[i];
        if (excl[s] !== exclGen) {
          if (s === sym) foundCum = total;
          total += 1;
        }
      }
      if (total > 1) rc.encode(foundCum, 1, total);
      matchedOrd = 0;
      hitStreak = 0;
    }

    updateContexts(root, input, pos, MAX_ORDER, sym, matchedOrd);
  }

  rc.flush();
  const headerLen = 1 + 4 + 32;
  const res = new Uint8Array(headerLen + rc.out.length);
  res[0] = 11;
  res[1] = n & 0xff;
  res[2] = (n >>> 8) & 0xff;
  res[3] = (n >>> 16) & 0xff;
  res[4] = (n >>> 24) & 0xff;
  res.set(bitmap, 5);
  res.set(rc.out, headerLen);
  return res;
}

function decompressPpmSee(input) {
  const headerLen = 1 + 4 + 32;
  if (input.length < headerLen) throw new Error("Truncated PPM-SEE header");
  const rawLen =
    (input[1] | (input[2] << 8) | (input[3] << 16) | (input[4] << 24)) >>> 0;
  const alphabet = readAlphabet(input, 5);
  if (alphabet.length === 0) throw new Error("Empty alphabet bitmap");

  const out = new Uint8Array(rawLen);
  const rc = new RangeDecoder(input, headerLen);
  const root = new PpmNode();
  const seeProbs = makeSeeProbs();
  const excl = new Uint32Array(256);
  let exclGen = 1;
  let hitStreak = 0;

  for (let pos = 0; pos < rawLen; pos += 1) {
    exclGen += 1;
    const depth = Math.min(MAX_ORDER, pos);
    let sym = -1;
    let matchedOrd = 0;
    let prevEsc = 0;

    for (let ord = depth; ord >= 0; ord -= 1) {
      let cur = root;
      let ok = true;
      const start = pos - ord;
      for (let p = start; p < pos; p += 1) {
        cur = cur.getChild(out[p]);
        if (cur === undefined) {
          ok = false;
          break;
        }
      }
      if (!ok || cur.syms.length === 0) continue;

      const syms = cur.syms;
      const counts = cur.counts;
      const len = syms.length;
      let total = 0;
      let visible = 0;
      let firstSym = -1;
      for (let i = 0; i < len; i += 1) {
        const s = syms[i];
        if (excl[s] !== exclGen) {
          total += counts[i];
          visible += 1;
          firstSym = s;
        }
      }
      if (visible === 0) continue;

      const si = seeIndex(ord, visible, total, hitStreak, prevEsc);
      const rate = visible === 1 ? 4 : 5;
      if (rc.decodeBit(seeProbs, si, rate) === 0) {
        if (visible === 1) {
          sym = firstSym;
        } else {
          const target = rc.getFreq(total);
          let cum = 0;
          for (let i = 0; i < len; i += 1) {
            const s = syms[i];
            if (excl[s] !== exclGen) {
              const c = counts[i];
              if (target < cum + c) {
                rc.decode(cum, c);
                sym = s;
                break;
              }
              cum += c;
            }
          }
        }
        matchedOrd = ord;
        if (ord >= 2) hitStreak = Math.min(hitStreak + 1, 16);
        else hitStreak = 0;
        break;
      }

      prevEsc = 1;
      hitStreak = 0;
      for (let i = 0; i < len; i += 1) excl[syms[i]] = exclGen;
    }

    if (sym < 0) {
      let total = 0;
      for (let i = 0; i < alphabet.length; i += 1) {
        if (excl[alphabet[i]] !== exclGen) total += 1;
      }
      if (total === 0) throw new Error("Order -1 alphabet exhausted");
      if (total === 1) {
        for (let i = 0; i < alphabet.length; i += 1) {
          if (excl[alphabet[i]] !== exclGen) {
            sym = alphabet[i];
            break;
          }
        }
      } else {
        const target = rc.getFreq(total);
        let cum = 0;
        for (let i = 0; i < alphabet.length; i += 1) {
          const s = alphabet[i];
          if (excl[s] !== exclGen) {
            if (cum === target) {
              rc.decode(cum, 1);
              sym = s;
              break;
            }
            cum += 1;
          }
        }
      }
      matchedOrd = 0;
      hitStreak = 0;
    }

    out[pos] = sym;
    updateContexts(root, out, pos, MAX_ORDER, sym, matchedOrd);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Public stateless API
// ---------------------------------------------------------------------------

/**
 * @param {Uint8Array} input
 * @returns {Uint8Array}
 */
export function compress(input) {
  const n = input.length;
  if (n === 0) return new Uint8Array(0);
  if (n < 32) {
    const raw = new Uint8Array(n + 1);
    raw[0] = 0;
    raw.set(input, 1);
    return raw;
  }

  const { bitmap, alphabet } = buildAlphabet(input);
  const ppm = compressPpmSee(input, bitmap, alphabet);
  const bwt = compressBwtRc(input, bitmap, alphabet);

  let best = ppm.length <= bwt.length ? ppm : bwt;
  if (best.length >= n + 1) {
    const raw = new Uint8Array(n + 1);
    raw[0] = 0;
    raw.set(input, 1);
    best = raw;
  }
  return best;
}

/**
 * @param {Uint8Array} input
 * @returns {Uint8Array}
 */
export function decompress(input) {
  if (input.length === 0) return new Uint8Array(0);
  const mode = input[0];
  if (mode === 0) return input.slice(1);
  if (mode === 6) return decompressBwtRc(input);
  if (mode === 11) return decompressPpmSee(input);
  throw new Error(`Unknown mode byte: ${mode}`);
}
