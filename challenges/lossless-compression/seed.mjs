/**
 * Naive pure-JS baseline lossless codec: PackBits-style Run-Length Encoding (RLE).
 *
 * Frame format:
 *   - Control byte 0x00..0x7F: literal run of (ctrl + 1) raw bytes follow.
 *   - Control byte 0x80..0xFF: repeat the next single byte ((ctrl - 0x80) + 3) times.
 *
 * Achieves ~1.0x - 1.15x on mixed structured data, leaving large headroom for
 * LZ77/LZSS/LZ4, BWT+MTF, Huffman, or rANS/range coders.
 */

const MIN_RUN = 3;
const MAX_RUN = 130; // (255 - 128) + 3
const MAX_LIT = 128;

/**
 * @param {Uint8Array} input
 * @returns {Uint8Array}
 */
export function compress(input) {
  const n = input.length;
  if (n === 0) return new Uint8Array(0);

  const out = [];
  let i = 0;

  while (i < n) {
    let runLen = 1;
    while (i + runLen < n && input[i + runLen] === input[i] && runLen < MAX_RUN) {
      runLen += 1;
    }

    if (runLen >= MIN_RUN) {
      out.push(0x80 | (runLen - MIN_RUN));
      out.push(input[i]);
      i += runLen;
    } else {
      const litStart = i;
      i += 1;
      while (i < n && i - litStart < MAX_LIT) {
        let ahead = 1;
        while (i + ahead < n && input[i + ahead] === input[i] && ahead < MIN_RUN) {
          ahead += 1;
        }
        if (ahead >= MIN_RUN) break;
        i += 1;
      }
      const litLen = i - litStart;
      out.push(litLen - 1);
      for (let k = litStart; k < i; k += 1) {
        out.push(input[k]);
      }
    }
  }

  return Uint8Array.from(out);
}

/**
 * @param {Uint8Array} input
 * @returns {Uint8Array}
 */
export function decompress(input) {
  const n = input.length;
  if (n === 0) return new Uint8Array(0);

  const out = [];
  let i = 0;

  while (i < n) {
    const ctrl = input[i];
    i += 1;
    if (ctrl < 0x80) {
      const len = ctrl + 1;
      if (i + len > n) {
        throw new Error(`Truncated literal run at offset ${i - 1}`);
      }
      for (let k = 0; k < len; k += 1) {
        out.push(input[i + k]);
      }
      i += len;
    } else {
      const len = (ctrl & 0x7f) + MIN_RUN;
      if (i >= n) {
        throw new Error(`Truncated repeat run at offset ${i - 1}`);
      }
      const value = input[i];
      i += 1;
      for (let k = 0; k < len; k += 1) {
        out.push(value);
      }
    }
  }

  return Uint8Array.from(out);
}
