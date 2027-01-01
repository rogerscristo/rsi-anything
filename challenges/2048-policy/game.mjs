/**
 * Deterministic 4x4 2048 game engine (READ-ONLY).
 * Uses a Mulberry32 PRNG so every seed replays identically.
 */

export const BOARD_SIZE = 4;
export const DIRECTIONS = ["up", "left", "right", "down"];

export function createRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function cloneBoard(board) {
  return board.map((row) => row.slice());
}

export function emptyBoard() {
  return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(0));
}

function slideLineLeft(line) {
  const nonZero = line.filter((v) => v !== 0);
  const out = [];
  let scoreDelta = 0;

  for (let i = 0; i < nonZero.length; i += 1) {
    if (i + 1 < nonZero.length && nonZero[i] === nonZero[i + 1]) {
      const merged = nonZero[i] * 2;
      out.push(merged);
      scoreDelta += merged;
      i += 1;
    } else {
      out.push(nonZero[i]);
    }
  }

  while (out.length < BOARD_SIZE) {
    out.push(0);
  }
  return { line: out, scoreDelta };
}

export function step(board, dir) {
  const next = emptyBoard();
  let scoreDelta = 0;
  let moved = false;

  if (dir === "left" || dir === "right") {
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      const source =
        dir === "left" ? board[r].slice() : board[r].slice().reverse();
      const { line, scoreDelta: gain } = slideLineLeft(source);
      const finalRow = dir === "left" ? line : line.reverse();
      next[r] = finalRow;
      scoreDelta += gain;
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        if (finalRow[c] !== board[r][c]) moved = true;
      }
    }
  } else if (dir === "up" || dir === "down") {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      const col = [];
      for (let r = 0; r < BOARD_SIZE; r += 1) {
        col.push(board[r][c]);
      }
      const source = dir === "up" ? col : col.slice().reverse();
      const { line, scoreDelta: gain } = slideLineLeft(source);
      const finalCol = dir === "up" ? line : line.reverse();
      scoreDelta += gain;
      for (let r = 0; r < BOARD_SIZE; r += 1) {
        next[r][c] = finalCol[r];
        if (finalCol[r] !== board[r][c]) moved = true;
      }
    }
  } else {
    return { board: cloneBoard(board), moved: false, scoreDelta: 0 };
  }

  return { board: next, moved, scoreDelta };
}

export function getLegalMoves(board) {
  const legal = [];
  for (const dir of DIRECTIONS) {
    if (step(board, dir).moved) {
      legal.push(dir);
    }
  }
  return legal;
}

export function isGameOver(board) {
  return getLegalMoves(board).length === 0;
}

export function spawnTile(board, rng) {
  const empties = [];
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      if (board[r][c] === 0) empties.push([r, c]);
    }
  }
  if (empties.length === 0) return false;
  const [r, c] = empties[Math.floor(rng() * empties.length)];
  board[r][c] = rng() < 0.9 ? 2 : 4;
  return true;
}

export function getMaxTile(board) {
  let max = 0;
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      if (board[r][c] > max) max = board[r][c];
    }
  }
  return max;
}

export function createInitialBoard(seed) {
  const rng = createRng(seed);
  const board = emptyBoard();
  spawnTile(board, rng);
  spawnTile(board, rng);
  return { board, rng };
}

export function playGame(policyFn, seed, options = {}) {
  const maxMoves = options.maxMoves ?? 20000;
  const { board: initial, rng } = createInitialBoard(seed);
  let board = initial;
  let score = 0;
  let moves = 0;
  let illegalMove = false;
  let illegalDetail = null;

  while (moves < maxMoves) {
    const legalMoves = getLegalMoves(board);
    if (legalMoves.length === 0) break;

    let chosen;
    try {
      chosen = policyFn(cloneBoard(board), legalMoves.slice());
    } catch (err) {
      illegalMove = true;
      illegalDetail = err instanceof Error ? err.message : String(err);
      break;
    }

    if (!legalMoves.includes(chosen)) {
      illegalMove = true;
      illegalDetail = `Policy returned illegal move "${String(chosen)}" (legal: ${legalMoves.join(", ")}).`;
      break;
    }

    const result = step(board, chosen);
    if (!result.moved) {
      illegalMove = true;
      illegalDetail = `Move "${chosen}" did not change the board.`;
      break;
    }

    board = result.board;
    score += result.scoreDelta;
    moves += 1;
    spawnTile(board, rng);
  }

  return {
    seed,
    score,
    maxTile: getMaxTile(board),
    moves,
    illegalMove,
    illegalDetail,
    finalBoard: board,
  };
}
