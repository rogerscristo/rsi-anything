/**
 * H010: Speed-tuned hybrid 3-to-4-ply cprob expectimax engineered to stay
 * comfortably under the 5000ms guardrail:
 * - DEEP_ROOT_EMPTY=3 (4 full moves on tight crisis boards, 3 full moves otherwise)
 * - CPROB_THRESH=0.045 (expands 4-spawns only when empty <= 2)
 * - L2-cache-friendly TT (16384 slots) at rem >= 2
 * - Zero heap allocations in chooseMove / search hot path
 */

const ROW_LEFT = new Uint16Array(65536);
const ROW_RIGHT = new Uint16Array(65536);
const ROW_EMPTY = new Uint8Array(65536);
const ROW_HEUR = new Float32Array(65536);

const SCORE_LOST_PENALTY = 200000.0;
const SCORE_EMPTY_WEIGHT = 270.0;
const SCORE_MERGES_WEIGHT = 700.0;
const SCORE_MONOTONICITY_WEIGHT = 47.0;
const SCORE_MONOTONICITY_POWER = 4.0;
const SCORE_SUM_WEIGHT = 11.0;
const SCORE_SUM_POWER = 3.5;

const LOST_SCORE = -1e9;
const CPROB_THRESH = 0.045;
const DEEP_ROOT_EMPTY = 3;

const TT_SIZE = 1 << 14;
const TT_MASK = TT_SIZE - 1;
const TT_LO = new Uint32Array(TT_SIZE);
const TT_HI = new Uint32Array(TT_SIZE);
const TT_TAG = new Uint8Array(TT_SIZE);
const TT_CPROB = new Float32Array(TT_SIZE);
const TT_VAL = new Float32Array(TT_SIZE);

function reverseRow(row) {
  return (
    ((row & 0x000f) << 12) |
    ((row & 0x00f0) << 4) |
    ((row & 0x0f00) >>> 4) |
    ((row & 0xf000) >>> 12)
  );
}

function slideRowLeft(row) {
  const line = [
    row & 0xf,
    (row >>> 4) & 0xf,
    (row >>> 8) & 0xf,
    (row >>> 12) & 0xf,
  ];
  for (let i = 0; i < 3; i += 1) {
    let j = i + 1;
    while (j < 4 && line[j] === 0) j += 1;
    if (j === 4) break;
    if (line[i] === 0) {
      line[i] = line[j];
      line[j] = 0;
      i -= 1;
    } else if (line[i] === line[j]) {
      if (line[i] !== 15) line[i] += 1;
      line[j] = 0;
    }
  }
  return line[0] | (line[1] << 4) | (line[2] << 8) | (line[3] << 12);
}

function initTables() {
  for (let row = 0; row < 65536; row += 1) {
    const line = [
      row & 0xf,
      (row >>> 4) & 0xf,
      (row >>> 8) & 0xf,
      (row >>> 12) & 0xf,
    ];

    ROW_LEFT[row] = slideRowLeft(row);
    ROW_RIGHT[row] = reverseRow(slideRowLeft(reverseRow(row)));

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
    ROW_EMPTY[row] = empty;

    let monoLeft = 0;
    let monoRight = 0;
    for (let i = 1; i < 4; i += 1) {
      const a = line[i - 1];
      const b = line[i];
      if (a > b) {
        monoLeft += Math.pow(a, SCORE_MONOTONICITY_POWER) - Math.pow(b, SCORE_MONOTONICITY_POWER);
      } else {
        monoRight += Math.pow(b, SCORE_MONOTONICITY_POWER) - Math.pow(a, SCORE_MONOTONICITY_POWER);
      }
    }

    ROW_HEUR[row] =
      SCORE_LOST_PENALTY +
      SCORE_EMPTY_WEIGHT * empty +
      SCORE_MERGES_WEIGHT * merges -
      SCORE_MONOTONICITY_WEIGHT * Math.min(monoLeft, monoRight) -
      SCORE_SUM_WEIGHT * sum;
  }
}

initTables();

function evalBoard(r0, r1, r2, r3) {
  const c0 = (r0 & 0xf) | ((r1 & 0xf) << 4) | ((r2 & 0xf) << 8) | ((r3 & 0xf) << 12);
  const c1 = ((r0 >>> 4) & 0xf) | (((r1 >>> 4) & 0xf) << 4) | (((r2 >>> 4) & 0xf) << 8) | (((r3 >>> 4) & 0xf) << 12);
  const c2 = ((r0 >>> 8) & 0xf) | (((r1 >>> 8) & 0xf) << 4) | (((r2 >>> 8) & 0xf) << 8) | (((r3 >>> 8) & 0xf) << 12);
  const c3 = ((r0 >>> 12) & 0xf) | (((r1 >>> 12) & 0xf) << 4) | (((r2 >>> 12) & 0xf) << 8) | (((r3 >>> 12) & 0xf) << 12);
  return (
    ROW_HEUR[r0] + ROW_HEUR[r1] + ROW_HEUR[r2] + ROW_HEUR[r3] +
    ROW_HEUR[c0] + ROW_HEUR[c1] + ROW_HEUR[c2] + ROW_HEUR[c3]
  );
}

let rootMaxRem = 2;

function expectNode(r0, r1, r2, r3, rem, cprob) {
  if (rem === 0 || (rem < rootMaxRem && cprob < CPROB_THRESH)) {
    return evalBoard(r0, r1, r2, r3);
  }

  let lo = 0;
  let hi = 0;
  let idx = 0;
  const useTT = rem >= 2;
  if (useTT) {
    lo = (r0 | (r1 << 16)) >>> 0;
    hi = (r2 | (r3 << 16)) >>> 0;
    let h = Math.imul(lo ^ (hi >>> 16), 0x45d9f3b) ^ Math.imul(hi ^ (lo >>> 16) ^ rem, 0x27d4eb2f);
    idx = (h ^ (h >>> 15)) & TT_MASK;
    if (
      TT_TAG[idx] === rem + 1 &&
      TT_LO[idx] === lo &&
      TT_HI[idx] === hi &&
      TT_CPROB[idx] >= cprob - 1e-6
    ) {
      return TT_VAL[idx];
    }
  }

  const empty = ROW_EMPTY[r0] + ROW_EMPTY[r1] + ROW_EMPTY[r2] + ROW_EMPTY[r3];
  let result;
  if (empty === 0) {
    result = maxNode(r0, r1, r2, r3, rem, cprob);
  } else {
    const prob = cprob / empty;
    const p2 = prob * 0.9;
    const p4 = prob * 0.1;
    const expand4 = p4 >= CPROB_THRESH;
    const nextRem = rem - 1;
    let total = 0;

    for (let shift = 0; shift < 16; shift += 4) {
      if (((r0 >>> shift) & 0xf) === 0) {
        const s2 = maxNode(r0 | (1 << shift), r1, r2, r3, nextRem, p2);
        total += expand4 ? 0.9 * s2 + 0.1 * maxNode(r0 | (2 << shift), r1, r2, r3, nextRem, p4) : s2;
      }
      if (((r1 >>> shift) & 0xf) === 0) {
        const s2 = maxNode(r0, r1 | (1 << shift), r2, r3, nextRem, p2);
        total += expand4 ? 0.9 * s2 + 0.1 * maxNode(r0, r1 | (2 << shift), r2, r3, nextRem, p4) : s2;
      }
      if (((r2 >>> shift) & 0xf) === 0) {
        const s2 = maxNode(r0, r1, r2 | (1 << shift), r3, nextRem, p2);
        total += expand4 ? 0.9 * s2 + 0.1 * maxNode(r0, r1, r2 | (2 << shift), r3, nextRem, p4) : s2;
      }
      if (((r3 >>> shift) & 0xf) === 0) {
        const s2 = maxNode(r0, r1, r2, r3 | (1 << shift), nextRem, p2);
        total += expand4 ? 0.9 * s2 + 0.1 * maxNode(r0, r1, r2, r3 | (2 << shift), nextRem, p4) : s2;
      }
    }
    result = total / empty;
  }

  if (useTT) {
    TT_TAG[idx] = rem + 1;
    TT_LO[idx] = lo;
    TT_HI[idx] = hi;
    TT_CPROB[idx] = cprob;
    TT_VAL[idx] = result;
  }
  return result;
}

function maxNode(r0, r1, r2, r3, rem, cprob) {
  let best = LOST_SCORE;
  let movedAny = false;
  const atLeaf = rem === 0 || (rem < rootMaxRem && cprob < CPROB_THRESH);

  let n0 = ROW_LEFT[r0], n1 = ROW_LEFT[r1], n2 = ROW_LEFT[r2], n3 = ROW_LEFT[r3];
  if (n0 !== r0 || n1 !== r1 || n2 !== r2 || n3 !== r3) {
    movedAny = true;
    const s = atLeaf ? evalBoard(n0, n1, n2, n3) : expectNode(n0, n1, n2, n3, rem, cprob);
    if (s > best) best = s;
  }
  n0 = ROW_RIGHT[r0]; n1 = ROW_RIGHT[r1]; n2 = ROW_RIGHT[r2]; n3 = ROW_RIGHT[r3];
  if (n0 !== r0 || n1 !== r1 || n2 !== r2 || n3 !== r3) {
    movedAny = true;
    const s = atLeaf ? evalBoard(n0, n1, n2, n3) : expectNode(n0, n1, n2, n3, rem, cprob);
    if (s > best) best = s;
  }
  const c0 = (r0 & 0xf) | ((r1 & 0xf) << 4) | ((r2 & 0xf) << 8) | ((r3 & 0xf) << 12);
  const c1 = ((r0 >>> 4) & 0xf) | (((r1 >>> 4) & 0xf) << 4) | (((r2 >>> 4) & 0xf) << 8) | (((r3 >>> 4) & 0xf) << 12);
  const c2 = ((r0 >>> 8) & 0xf) | (((r1 >>> 8) & 0xf) << 4) | (((r2 >>> 8) & 0xf) << 8) | (((r3 >>> 8) & 0xf) << 12);
  const c3 = ((r0 >>> 12) & 0xf) | (((r1 >>> 12) & 0xf) << 4) | (((r2 >>> 12) & 0xf) << 8) | (((r3 >>> 12) & 0xf) << 12);
  let u0 = ROW_LEFT[c0], u1 = ROW_LEFT[c1], u2 = ROW_LEFT[c2], u3 = ROW_LEFT[c3];
  if (u0 !== c0 || u1 !== c1 || u2 !== c2 || u3 !== c3) {
    movedAny = true;
    const tr0 = (u0 & 0xf) | ((u1 & 0xf) << 4) | ((u2 & 0xf) << 8) | ((u3 & 0xf) << 12);
    const tr1 = ((u0 >>> 4) & 0xf) | (((u1 >>> 4) & 0xf) << 4) | (((u2 >>> 4) & 0xf) << 8) | (((u3 >>> 4) & 0xf) << 12);
    const tr2 = ((u0 >>> 8) & 0xf) | (((u1 >>> 8) & 0xf) << 4) | (((u2 >>> 8) & 0xf) << 8) | (((u3 >>> 8) & 0xf) << 12);
    const tr3 = ((u0 >>> 12) & 0xf) | (((u1 >>> 12) & 0xf) << 4) | (((u2 >>> 12) & 0xf) << 8) | (((u3 >>> 12) & 0xf) << 12);
    const s = atLeaf
      ? ROW_HEUR[u0] + ROW_HEUR[u1] + ROW_HEUR[u2] + ROW_HEUR[u3] +
        ROW_HEUR[tr0] + ROW_HEUR[tr1] + ROW_HEUR[tr2] + ROW_HEUR[tr3]
      : expectNode(tr0, tr1, tr2, tr3, rem, cprob);
    if (s > best) best = s;
  }
  u0 = ROW_RIGHT[c0]; u1 = ROW_RIGHT[c1]; u2 = ROW_RIGHT[c2]; u3 = ROW_RIGHT[c3];
  if (u0 !== c0 || u1 !== c1 || u2 !== c2 || u3 !== c3) {
    movedAny = true;
    const tr0 = (u0 & 0xf) | ((u1 & 0xf) << 4) | ((u2 & 0xf) << 8) | ((u3 & 0xf) << 12);
    const tr1 = ((u0 >>> 4) & 0xf) | (((u1 >>> 4) & 0xf) << 4) | (((u2 >>> 4) & 0xf) << 8) | (((u3 >>> 4) & 0xf) << 12);
    const tr2 = ((u0 >>> 8) & 0xf) | (((u1 >>> 8) & 0xf) << 4) | (((u2 >>> 8) & 0xf) << 8) | (((u3 >>> 8) & 0xf) << 12);
    const tr3 = ((u0 >>> 12) & 0xf) | (((u1 >>> 12) & 0xf) << 4) | (((u2 >>> 12) & 0xf) << 8) | (((u3 >>> 12) & 0xf) << 12);
    const s = atLeaf
      ? ROW_HEUR[u0] + ROW_HEUR[u1] + ROW_HEUR[u2] + ROW_HEUR[u3] +
        ROW_HEUR[tr0] + ROW_HEUR[tr1] + ROW_HEUR[tr2] + ROW_HEUR[tr3]
      : expectNode(tr0, tr1, tr2, tr3, rem, cprob);
    if (s > best) best = s;
  }
  return movedAny ? best : LOST_SCORE;
}

export function chooseMove(board, legalMoves) {
  if (legalMoves.length === 1) return legalMoves[0];

  let r0 = 0, r1 = 0, r2 = 0, r3 = 0;
  for (let c = 0; c < 4; c += 1) {
    const s = c << 2;
    if (board[0][c]) r0 |= Math.min(15, 31 - Math.clz32(board[0][c])) << s;
    if (board[1][c]) r1 |= Math.min(15, 31 - Math.clz32(board[1][c])) << s;
    if (board[2][c]) r2 |= Math.min(15, 31 - Math.clz32(board[2][c])) << s;
    if (board[3][c]) r3 |= Math.min(15, 31 - Math.clz32(board[3][c])) << s;
  }

  const rootEmpty = ROW_EMPTY[r0] + ROW_EMPTY[r1] + ROW_EMPTY[r2] + ROW_EMPTY[r3];
  rootMaxRem = rootEmpty <= DEEP_ROOT_EMPTY ? 3 : 2;

  let bestMove = legalMoves[0];
  let bestScore = -Infinity;
  let c0 = 0, c1 = 0, c2 = 0, c3 = 0;
  let transposed = false;

  for (let i = 0; i < legalMoves.length; i += 1) {
    const dir = legalMoves[i];
    let n0, n1, n2, n3;
    if (dir === "left") {
      n0 = ROW_LEFT[r0]; n1 = ROW_LEFT[r1]; n2 = ROW_LEFT[r2]; n3 = ROW_LEFT[r3];
    } else if (dir === "right") {
      n0 = ROW_RIGHT[r0]; n1 = ROW_RIGHT[r1]; n2 = ROW_RIGHT[r2]; n3 = ROW_RIGHT[r3];
    } else {
      if (!transposed) {
        c0 = (r0 & 0xf) | ((r1 & 0xf) << 4) | ((r2 & 0xf) << 8) | ((r3 & 0xf) << 12);
        c1 = ((r0 >>> 4) & 0xf) | (((r1 >>> 4) & 0xf) << 4) | (((r2 >>> 4) & 0xf) << 8) | (((r3 >>> 4) & 0xf) << 12);
        c2 = ((r0 >>> 8) & 0xf) | (((r1 >>> 8) & 0xf) << 4) | (((r2 >>> 8) & 0xf) << 8) | (((r3 >>> 8) & 0xf) << 12);
        c3 = ((r0 >>> 12) & 0xf) | (((r1 >>> 12) & 0xf) << 4) | (((r2 >>> 12) & 0xf) << 8) | (((r3 >>> 12) & 0xf) << 12);
        transposed = true;
      }
      const tbl = dir === "up" ? ROW_LEFT : ROW_RIGHT;
      const u0 = tbl[c0], u1 = tbl[c1], u2 = tbl[c2], u3 = tbl[c3];
      n0 = (u0 & 0xf) | ((u1 & 0xf) << 4) | ((u2 & 0xf) << 8) | ((u3 & 0xf) << 12);
      n1 = ((u0 >>> 4) & 0xf) | (((u1 >>> 4) & 0xf) << 4) | (((u2 >>> 4) & 0xf) << 8) | (((u3 >>> 4) & 0xf) << 12);
      n2 = ((u0 >>> 8) & 0xf) | (((u1 >>> 8) & 0xf) << 4) | (((u2 >>> 8) & 0xf) << 8) | (((u3 >>> 8) & 0xf) << 12);
      n3 = ((u0 >>> 12) & 0xf) | (((u1 >>> 12) & 0xf) << 4) | (((u2 >>> 12) & 0xf) << 8) | (((u3 >>> 12) & 0xf) << 12);
    }

    if (n0 === r0 && n1 === r1 && n2 === r2 && n3 === r3) continue;
    const score = expectNode(n0, n1, n2, n3, rootMaxRem, 1.0);
    if (score > bestScore) {
      bestScore = score;
      bestMove = dir;
    }
  }

  return bestMove;
}
