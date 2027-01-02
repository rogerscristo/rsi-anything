import { step } from "./game.mjs";

/**
 * H008 (branched from iter 6):
 * Unified continuous cprob-pruned expectimax (MAX_DEPTH=4, CPROB_THRESH=0.048),
 * row-empty skip optimization in chance node (skips full rows in endgame),
 * renormalized low-p4 skip (avoids leaf eval on low-prob 4-spawns),
 * and 262k quality-preserving persistent TT.
 */
const LEFT_TABLE = new Uint16Array(65536);
const RIGHT_TABLE = new Uint16Array(65536);
const HEUR_TABLE = new Float32Array(65536);
const EMPTY_TABLE = new Uint8Array(65536);

const SCORE_MONOTONICITY_POWER = 4.0;
const SCORE_MONOTONICITY_WEIGHT = 47.0;
const SCORE_SUM_POWER = 3.5;
const SCORE_SUM_WEIGHT = 11.0;
const SCORE_MERGES_WEIGHT = 700.0;
const SCORE_EMPTY_WEIGHT = 270.0;
const LOSS_SCORE = -1e9;

const MAX_DEPTH = 4;
const CPROB_THRESH = 0.048;

// Persistent zero-GC flat TT (262,144 slots)
const TT_SIZE = 1 << 18;
const TT_MASK = TT_SIZE - 1;
const ttLo = new Uint32Array(TT_SIZE);
const ttHi = new Uint32Array(TT_SIZE);
const ttDepth = new Uint8Array(TT_SIZE);
const ttCprob = new Float32Array(TT_SIZE);
const ttVal = new Float64Array(TT_SIZE);

function reverseRow(row) {
  return (
    ((row & 0x000f) << 12) |
    ((row & 0x00f0) << 4) |
    ((row & 0x0f00) >>> 4) |
    ((row & 0xf000) >>> 12)
  );
}

function slideLineLeftRanks(a, b, c, d) {
  const line = [a, b, c, d];
  const nz = [];
  for (let i = 0; i < 4; i += 1) {
    if (line[i] !== 0) nz.push(line[i]);
  }
  const out = [0, 0, 0, 0];
  let k = 0;
  for (let i = 0; i < nz.length; i += 1) {
    let val = nz[i];
    if (i + 1 < nz.length && nz[i + 1] === val) {
      val = val < 15 ? val + 1 : 15;
      i += 1;
    }
    out[k++] = val;
  }
  return out[0] | (out[1] << 4) | (out[2] << 8) | (out[3] << 12);
}

(function initTables() {
  for (let row = 0; row < 65536; row += 1) {
    const r0 = row & 0xf;
    const r1 = (row >>> 4) & 0xf;
    const r2 = (row >>> 8) & 0xf;
    const r3 = (row >>> 12) & 0xf;

    LEFT_TABLE[row] = slideLineLeftRanks(r0, r1, r2, r3);
    const rev = reverseRow(row);
    RIGHT_TABLE[row] = reverseRow(
      slideLineLeftRanks(rev & 0xf, (rev >>> 4) & 0xf, (rev >>> 8) & 0xf, (rev >>> 12) & 0xf),
    );

    const line = [r0, r1, r2, r3];
    let sum = 0;
    let empty = 0;
    let merges = 0;
    let prev = 0;
    let counter = 0;

    for (let i = 0; i < 4; i += 1) {
      const rank = line[i];
      sum += Math.pow(rank, SCORE_SUM_POWER);
      if (rank === 0) {
        empty += 1;
      } else {
        if (prev === rank) {
          counter += 1;
        } else if (counter > 0) {
          merges += 1 + counter;
          counter = 0;
        }
        prev = rank;
      }
    }
    if (counter > 0) merges += 1 + counter;

    let monoLeft = 0;
    let monoRight = 0;
    for (let i = 1; i < 4; i += 1) {
      if (line[i - 1] > line[i]) {
        monoLeft += Math.pow(line[i - 1], SCORE_MONOTONICITY_POWER) - Math.pow(line[i], SCORE_MONOTONICITY_POWER);
      } else {
        monoRight += Math.pow(line[i], SCORE_MONOTONICITY_POWER) - Math.pow(line[i - 1], SCORE_MONOTONICITY_POWER);
      }
    }

    EMPTY_TABLE[row] = empty;
    HEUR_TABLE[row] =
      SCORE_EMPTY_WEIGHT * empty +
      SCORE_MERGES_WEIGHT * merges -
      SCORE_MONOTONICITY_WEIGHT * (monoLeft < monoRight ? monoLeft : monoRight) -
      SCORE_SUM_WEIGHT * sum;
  }
})();

function tileToRank(v) {
  return v === 0 ? 0 : 31 - Math.clz32(v);
}

function encodeBoard(board) {
  let lo = 0;
  let hi = 0;
  let overflow = false;
  for (let c = 0; c < 4; c += 1) {
    const v0 = board[0][c];
    const v1 = board[1][c];
    const v2 = board[2][c];
    const v3 = board[3][c];
    if (v0 >= 32768 || v1 >= 32768 || v2 >= 32768 || v3 >= 32768) overflow = true;
    lo |= (tileToRank(v0) << (c * 4)) | (tileToRank(v1) << (16 + c * 4));
    hi |= (tileToRank(v2) << (c * 4)) | (tileToRank(v3) << (16 + c * 4));
  }
  return { lo: lo >>> 0, hi: hi >>> 0, overflow };
}

function evalBoard(lo, hi) {
  const r0 = lo & 0xffff;
  const r1 = lo >>> 16;
  const r2 = hi & 0xffff;
  const r3 = hi >>> 16;

  const c0 = (r0 & 0x000f) | ((r1 & 0x000f) << 4) | ((r2 & 0x000f) << 8) | ((r3 & 0x000f) << 12);
  const c1 = ((r0 >>> 4) & 0x000f) | (((r1 >>> 4) & 0x000f) << 4) | (((r2 >>> 4) & 0x000f) << 8) | (((r3 >>> 4) & 0x000f) << 12);
  const c2 = ((r0 >>> 8) & 0x000f) | (((r1 >>> 8) & 0x000f) << 4) | (((r2 >>> 8) & 0x000f) << 8) | (((r3 >>> 8) & 0x000f) << 12);
  const c3 = ((r0 >>> 12) & 0x000f) | (((r1 >>> 12) & 0x000f) << 4) | (((r2 >>> 12) & 0x000f) << 8) | (((r3 >>> 12) & 0x000f) << 12);

  return (
    HEUR_TABLE[r0] + HEUR_TABLE[r1] + HEUR_TABLE[r2] + HEUR_TABLE[r3] +
    HEUR_TABLE[c0] + HEUR_TABLE[c1] + HEUR_TABLE[c2] + HEUR_TABLE[c3]
  );
}

function packColsLo(nc0, nc1, nc2, nc3) {
  return (
    ((nc0 & 0x000f) | ((nc1 & 0x000f) << 4) | ((nc2 & 0x000f) << 8) | ((nc3 & 0x000f) << 12)) |
    ((((nc0 >>> 4) & 0x000f) | (((nc1 >>> 4) & 0x000f) << 4) | (((nc2 >>> 4) & 0x000f) << 8) | (((nc3 >>> 4) & 0x000f) << 12)) << 16)
  ) >>> 0;
}

function packColsHi(nc0, nc1, nc2, nc3) {
  return (
    (((nc0 >>> 8) & 0x000f) | (((nc1 >>> 8) & 0x000f) << 4) | (((nc2 >>> 8) & 0x000f) << 8) | (((nc3 >>> 8) & 0x000f) << 12)) |
    ((((nc0 >>> 12) & 0x000f) | (((nc1 >>> 12) & 0x000f) << 4) | (((nc2 >>> 12) & 0x000f) << 8) | (((nc3 >>> 12) & 0x000f) << 12)) << 16)
  ) >>> 0;
}

function scoreChanceNode(lo, hi, depth, cprob) {
  if (depth === 0 || cprob < CPROB_THRESH) {
    return evalBoard(lo, hi);
  }

  let h = Math.imul(lo ^ (hi >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16) ^ hi, 0x45d9f3b);
  const idx = (h ^ (h >>> 16)) & TT_MASK;

  if (
    ttLo[idx] === lo &&
    ttHi[idx] === hi &&
    ttDepth[idx] >= depth &&
    ttCprob[idx] >= cprob
  ) {
    return ttVal[idx];
  }

  const r0 = lo & 0xffff;
  const r1 = lo >>> 16;
  const r2 = hi & 0xffff;
  const r3 = hi >>> 16;
  const e0 = EMPTY_TABLE[r0];
  const e1 = EMPTY_TABLE[r1];
  const e2 = EMPTY_TABLE[r2];
  const e3 = EMPTY_TABLE[r3];
  const numEmpty = e0 + e1 + e2 + e3;
  if (numEmpty === 0) {
    return evalBoard(lo, hi);
  }

  const nextDepth = depth - 1;
  const probPerCell = cprob / numEmpty;
  const p2 = probPerCell * 0.9;
  const p4 = probPerCell * 0.1;
  const evalP4 = p4 >= CPROB_THRESH;
  let total = 0;

  if (e0 !== 0) {
    if ((r0 & 0x000f) === 0) {
      total += 0.9 * scoreMoveNode((lo | 0x1) >>> 0, hi, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode((lo | 0x2) >>> 0, hi, nextDepth, p4);
    }
    if ((r0 & 0x00f0) === 0) {
      total += 0.9 * scoreMoveNode((lo | 0x10) >>> 0, hi, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode((lo | 0x20) >>> 0, hi, nextDepth, p4);
    }
    if ((r0 & 0x0f00) === 0) {
      total += 0.9 * scoreMoveNode((lo | 0x100) >>> 0, hi, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode((lo | 0x200) >>> 0, hi, nextDepth, p4);
    }
    if ((r0 & 0xf000) === 0) {
      total += 0.9 * scoreMoveNode((lo | 0x1000) >>> 0, hi, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode((lo | 0x2000) >>> 0, hi, nextDepth, p4);
    }
  }
  if (e1 !== 0) {
    if ((r1 & 0x000f) === 0) {
      total += 0.9 * scoreMoveNode((lo | 0x10000) >>> 0, hi, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode((lo | 0x20000) >>> 0, hi, nextDepth, p4);
    }
    if ((r1 & 0x00f0) === 0) {
      total += 0.9 * scoreMoveNode((lo | 0x100000) >>> 0, hi, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode((lo | 0x200000) >>> 0, hi, nextDepth, p4);
    }
    if ((r1 & 0x0f00) === 0) {
      total += 0.9 * scoreMoveNode((lo | 0x1000000) >>> 0, hi, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode((lo | 0x2000000) >>> 0, hi, nextDepth, p4);
    }
    if ((r1 & 0xf000) === 0) {
      total += 0.9 * scoreMoveNode((lo | 0x10000000) >>> 0, hi, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode((lo | 0x20000000) >>> 0, hi, nextDepth, p4);
    }
  }
  if (e2 !== 0) {
    if ((r2 & 0x000f) === 0) {
      total += 0.9 * scoreMoveNode(lo, (hi | 0x1) >>> 0, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode(lo, (hi | 0x2) >>> 0, nextDepth, p4);
    }
    if ((r2 & 0x00f0) === 0) {
      total += 0.9 * scoreMoveNode(lo, (hi | 0x10) >>> 0, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode(lo, (hi | 0x20) >>> 0, nextDepth, p4);
    }
    if ((r2 & 0x0f00) === 0) {
      total += 0.9 * scoreMoveNode(lo, (hi | 0x100) >>> 0, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode(lo, (hi | 0x200) >>> 0, nextDepth, p4);
    }
    if ((r2 & 0xf000) === 0) {
      total += 0.9 * scoreMoveNode(lo, (hi | 0x1000) >>> 0, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode(lo, (hi | 0x2000) >>> 0, nextDepth, p4);
    }
  }
  if (e3 !== 0) {
    if ((r3 & 0x000f) === 0) {
      total += 0.9 * scoreMoveNode(lo, (hi | 0x10000) >>> 0, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode(lo, (hi | 0x20000) >>> 0, nextDepth, p4);
    }
    if ((r3 & 0x00f0) === 0) {
      total += 0.9 * scoreMoveNode(lo, (hi | 0x100000) >>> 0, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode(lo, (hi | 0x200000) >>> 0, nextDepth, p4);
    }
    if ((r3 & 0x0f00) === 0) {
      total += 0.9 * scoreMoveNode(lo, (hi | 0x1000000) >>> 0, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode(lo, (hi | 0x2000000) >>> 0, nextDepth, p4);
    }
    if ((r3 & 0xf000) === 0) {
      total += 0.9 * scoreMoveNode(lo, (hi | 0x10000000) >>> 0, nextDepth, p2);
      if (evalP4) total += 0.1 * scoreMoveNode(lo, (hi | 0x20000000) >>> 0, nextDepth, p4);
    }
  }

  const res = total / (evalP4 ? numEmpty : numEmpty * 0.9);
  if (
    ttLo[idx] !== lo ||
    ttHi[idx] !== hi ||
    ttDepth[idx] < depth ||
    (ttDepth[idx] === depth && cprob > ttCprob[idx])
  ) {
    ttLo[idx] = lo;
    ttHi[idx] = hi;
    ttDepth[idx] = depth;
    ttCprob[idx] = cprob;
    ttVal[idx] = res;
  }
  return res;
}

function scoreMoveNode(lo, hi, depth, cprob) {
  const r0 = lo & 0xffff;
  const r1 = lo >>> 16;
  const r2 = hi & 0xffff;
  const r3 = hi >>> 16;
  let best = -1e18;

  // left
  let nLo = (LEFT_TABLE[r0] | (LEFT_TABLE[r1] << 16)) >>> 0;
  let nHi = (LEFT_TABLE[r2] | (LEFT_TABLE[r3] << 16)) >>> 0;
  if (nLo !== lo || nHi !== hi) {
    const v = scoreChanceNode(nLo, nHi, depth, cprob);
    if (v > best) best = v;
  }

  // right
  nLo = (RIGHT_TABLE[r0] | (RIGHT_TABLE[r1] << 16)) >>> 0;
  nHi = (RIGHT_TABLE[r2] | (RIGHT_TABLE[r3] << 16)) >>> 0;
  if (nLo !== lo || nHi !== hi) {
    const v = scoreChanceNode(nLo, nHi, depth, cprob);
    if (v > best) best = v;
  }

  // Single transpose for up & down
  const c0 = (r0 & 0x000f) | ((r1 & 0x000f) << 4) | ((r2 & 0x000f) << 8) | ((r3 & 0x000f) << 12);
  const c1 = ((r0 >>> 4) & 0x000f) | (((r1 >>> 4) & 0x000f) << 4) | (((r2 >>> 4) & 0x000f) << 8) | (((r3 >>> 4) & 0x000f) << 12);
  const c2 = ((r0 >>> 8) & 0x000f) | (((r1 >>> 8) & 0x000f) << 4) | (((r2 >>> 8) & 0x000f) << 8) | (((r3 >>> 8) & 0x000f) << 12);
  const c3 = ((r0 >>> 12) & 0x000f) | (((r1 >>> 12) & 0x000f) << 4) | (((r2 >>> 12) & 0x000f) << 8) | (((r3 >>> 12) & 0x000f) << 12);

  // up
  let nc0 = LEFT_TABLE[c0], nc1 = LEFT_TABLE[c1], nc2 = LEFT_TABLE[c2], nc3 = LEFT_TABLE[c3];
  nLo = packColsLo(nc0, nc1, nc2, nc3);
  nHi = packColsHi(nc0, nc1, nc2, nc3);
  if (nLo !== lo || nHi !== hi) {
    const v = scoreChanceNode(nLo, nHi, depth, cprob);
    if (v > best) best = v;
  }

  // down
  nc0 = RIGHT_TABLE[c0]; nc1 = RIGHT_TABLE[c1]; nc2 = RIGHT_TABLE[c2]; nc3 = RIGHT_TABLE[c3];
  nLo = packColsLo(nc0, nc1, nc2, nc3);
  nHi = packColsHi(nc0, nc1, nc2, nc3);
  if (nLo !== lo || nHi !== hi) {
    const v = scoreChanceNode(nLo, nHi, depth, cprob);
    if (v > best) best = v;
  }

  return best === -1e18 ? LOSS_SCORE : best;
}

export function chooseMove(board, legalMoves) {
  const { lo, hi, overflow } = encodeBoard(board);
  if (overflow) {
    let best = legalMoves[0];
    let bestGain = -1;
    for (const dir of legalMoves) {
      const r = step(board, dir);
      if (r.moved && r.scoreDelta > bestGain) {
        bestGain = r.scoreDelta;
        best = dir;
      }
    }
    return best;
  }

  const r0 = lo & 0xffff;
  const r1 = lo >>> 16;
  const r2 = hi & 0xffff;
  const r3 = hi >>> 16;
  const c0 = (r0 & 0x000f) | ((r1 & 0x000f) << 4) | ((r2 & 0x000f) << 8) | ((r3 & 0x000f) << 12);
  const c1 = ((r0 >>> 4) & 0x000f) | (((r1 >>> 4) & 0x000f) << 4) | (((r2 >>> 4) & 0x000f) << 8) | (((r3 >>> 4) & 0x000f) << 12);
  const c2 = ((r0 >>> 8) & 0x000f) | (((r1 >>> 8) & 0x000f) << 4) | (((r2 >>> 8) & 0x000f) << 8) | (((r3 >>> 8) & 0x000f) << 12);
  const c3 = ((r0 >>> 12) & 0x000f) | (((r1 >>> 12) & 0x000f) << 4) | (((r2 >>> 12) & 0x000f) << 8) | (((r3 >>> 12) & 0x000f) << 12);

  let bestMove = legalMoves[0];
  let bestScore = -1e18;

  for (const dir of legalMoves) {
    let nLo, nHi;
    if (dir === "left") {
      nLo = (LEFT_TABLE[r0] | (LEFT_TABLE[r1] << 16)) >>> 0;
      nHi = (LEFT_TABLE[r2] | (LEFT_TABLE[r3] << 16)) >>> 0;
    } else if (dir === "right") {
      nLo = (RIGHT_TABLE[r0] | (RIGHT_TABLE[r1] << 16)) >>> 0;
      nHi = (RIGHT_TABLE[r2] | (RIGHT_TABLE[r3] << 16)) >>> 0;
    } else if (dir === "up") {
      const nc0 = LEFT_TABLE[c0], nc1 = LEFT_TABLE[c1], nc2 = LEFT_TABLE[c2], nc3 = LEFT_TABLE[c3];
      nLo = packColsLo(nc0, nc1, nc2, nc3);
      nHi = packColsHi(nc0, nc1, nc2, nc3);
    } else {
      const nc0 = RIGHT_TABLE[c0], nc1 = RIGHT_TABLE[c1], nc2 = RIGHT_TABLE[c2], nc3 = RIGHT_TABLE[c3];
      nLo = packColsLo(nc0, nc1, nc2, nc3);
      nHi = packColsHi(nc0, nc1, nc2, nc3);
    }
    if (nLo === lo && nHi === hi) continue;
    const score = scoreChanceNode(nLo, nHi, MAX_DEPTH, 1.0);
    if (score > bestScore) {
      bestScore = score;
      bestMove = dir;
    }
  }

  return bestMove;
}
