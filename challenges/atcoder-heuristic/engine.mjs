/**
 * Deterministic AHC / ALE-Bench style Grid Delivery & Warehouse Routing engine (READ-ONLY).
 *
 * 12x12 grid with obstacles (4-connected free space guaranteed), carry capacity = 3,
 * 18 pickup/drop-off orders, fixed step budget = 180.
 *
 * Valid actions: "U", "D", "L", "R", "PICK", "DROP", "WAIT".
 */

export const GRID_SIZE = 12;
export const NUM_ORDERS = 18;
export const CAPACITY = 3;
export const MAX_STEPS = 180;
export const OBSTACLE_COUNT = 18;
export const VALID_ACTIONS = new Set(["U", "D", "L", "R", "PICK", "DROP", "WAIT"]);

const DIRS = {
  U: [-1, 0],
  D: [1, 0],
  L: [0, -1],
  R: [0, 1],
};

export function createRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isConnected(grid, start) {
  let totalFree = 0;
  for (let r = 0; r < GRID_SIZE; r += 1) {
    for (let c = 0; c < GRID_SIZE; c += 1) {
      if (grid[r][c] === 0) totalFree += 1;
    }
  }
  const seen = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(false));
  const queue = [start];
  seen[start.r][start.c] = true;
  let reached = 0;

  while (queue.length > 0) {
    const cur = queue.shift();
    reached += 1;
    for (const [dr, dc] of Object.values(DIRS)) {
      const nr = cur.r + dr;
      const nc = cur.c + dc;
      if (
        nr >= 0 &&
        nr < GRID_SIZE &&
        nc >= 0 &&
        nc < GRID_SIZE &&
        grid[nr][nc] === 0 &&
        !seen[nr][nc]
      ) {
        seen[nr][nc] = true;
        queue.push({ r: nr, c: nc });
      }
    }
  }
  return reached === totalFree;
}

/**
 * Shortest-path BFS on the warehouse grid returning move actions ("U","D","L","R").
 */
export function bfsPath(grid, from, to) {
  if (from.r === to.r && from.c === to.c) return [];
  const prev = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(null));
  const prevAction = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(null));
  const queue = [from];
  prev[from.r][from.c] = from;

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head];
    head += 1;
    for (const [action, [dr, dc]] of Object.entries(DIRS)) {
      const nr = cur.r + dr;
      const nc = cur.c + dc;
      if (
        nr >= 0 &&
        nr < GRID_SIZE &&
        nc >= 0 &&
        nc < GRID_SIZE &&
        grid[nr][nc] === 0 &&
        prev[nr][nc] === null
      ) {
        prev[nr][nc] = cur;
        prevAction[nr][nc] = action;
        if (nr === to.r && nc === to.c) {
          const path = [];
          let p = { r: nr, c: nc };
          while (!(p.r === from.r && p.c === from.c)) {
            path.push(prevAction[p.r][p.c]);
            p = prev[p.r][p.c];
          }
          return path.reverse();
        }
        queue.push({ r: nr, c: nc });
      }
    }
  }
  return null;
}

export function generateInstance(seed) {
  const rng = createRng(seed);
  const grid = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
  const start = { r: 0, c: 0 };

  let placed = 0;
  let attempts = 0;
  while (placed < OBSTACLE_COUNT && attempts < 400) {
    attempts += 1;
    const r = Math.floor(rng() * GRID_SIZE);
    const c = Math.floor(rng() * GRID_SIZE);
    if ((r === start.r && c === start.c) || grid[r][c] === 1) continue;
    grid[r][c] = 1;
    if (!isConnected(grid, start)) {
      grid[r][c] = 0;
      continue;
    }
    placed += 1;
  }

  const freeCells = [];
  for (let r = 0; r < GRID_SIZE; r += 1) {
    for (let c = 0; c < GRID_SIZE; c += 1) {
      if (grid[r][c] === 0) freeCells.push({ r, c });
    }
  }

  const pickCell = () => freeCells[Math.floor(rng() * freeCells.length)];
  const usedPickups = new Set();
  const orders = [];
  for (let id = 0; id < NUM_ORDERS; id += 1) {
    let pickup = pickCell();
    while (usedPickups.has(`${pickup.r},${pickup.c}`)) {
      pickup = pickCell();
    }
    usedPickups.add(`${pickup.r},${pickup.c}`);
    let dropoff = pickCell();
    while (dropoff.r === pickup.r && dropoff.c === pickup.c) {
      dropoff = pickCell();
    }
    const manhattan = Math.abs(pickup.r - dropoff.r) + Math.abs(pickup.c - dropoff.c);
    orders.push({
      id,
      pickup: { r: pickup.r, c: pickup.c },
      dropoff: { r: dropoff.r, c: dropoff.c },
      value: 100 + manhattan * 8,
    });
  }

  return {
    seed,
    gridSize: GRID_SIZE,
    capacity: CAPACITY,
    maxSteps: MAX_STEPS,
    start,
    grid,
    orders,
  };
}

export function simulate(instance, actions) {
  if (!Array.isArray(actions)) {
    return {
      validActions: false,
      withinStepLimit: false,
      score: 0,
      delivered: 0,
      totalOrders: instance.orders.length,
      stepsUsed: 0,
      detail: "Actions must be an array of strings.",
    };
  }

  const withinStepLimit = actions.length <= instance.maxSteps;
  const grid = instance.grid;
  const pending = new Map(instance.orders.map((o) => [o.id, o]));
  const carrying = [];

  let r = instance.start.r;
  let c = instance.start.c;
  let score = 0;
  let delivered = 0;
  let validActions = true;
  let detail = "OK";

  for (let i = 0; i < actions.length; i += 1) {
    const stepNum = i + 1;
    const action = actions[i];

    if (typeof action !== "string" || !VALID_ACTIONS.has(action)) {
      validActions = false;
      detail = `Step ${stepNum}: invalid action token "${String(action)}".`;
      break;
    }

    if (action === "WAIT") continue;

    if (action in DIRS) {
      const [dr, dc] = DIRS[action];
      const nr = r + dr;
      const nc = c + dc;
      if (
        nr < 0 ||
        nr >= instance.gridSize ||
        nc < 0 ||
        nc >= instance.gridSize ||
        grid[nr][nc] === 1
      ) {
        validActions = false;
        detail = `Step ${stepNum}: move "${action}" from (${r},${c}) hits boundary or obstacle.`;
        break;
      }
      r = nr;
      c = nc;
      continue;
    }

    if (action === "PICK") {
      if (carrying.length >= instance.capacity) {
        validActions = false;
        detail = `Step ${stepNum}: PICK while already carrying ${carrying.length}/${instance.capacity}.`;
        break;
      }
      let best = null;
      for (const order of pending.values()) {
        if (order.pickup.r === r && order.pickup.c === c) {
          if (
            best === null ||
            order.value > best.value ||
            (order.value === best.value && order.id < best.id)
          ) {
            best = order;
          }
        }
      }
      if (best === null) {
        validActions = false;
        detail = `Step ${stepNum}: PICK at (${r},${c}) with no waiting order.`;
        break;
      }
      pending.delete(best.id);
      carrying.push(best);
      continue;
    }

    if (action === "DROP") {
      const remaining = [];
      let droppedCount = 0;
      for (const order of carrying) {
        if (order.dropoff.r === r && order.dropoff.c === c) {
          droppedCount += 1;
          delivered += 1;
          score += order.value + Math.floor((instance.maxSteps - stepNum) * 0.5);
        } else {
          remaining.push(order);
        }
      }
      if (droppedCount === 0) {
        validActions = false;
        detail = `Step ${stepNum}: DROP at (${r},${c}) with no matching carried order.`;
        break;
      }
      carrying.length = 0;
      carrying.push(...remaining);

      if (delivered === instance.orders.length) {
        score += 500 + Math.max(0, instance.maxSteps - stepNum) * 5;
      }
    }
  }

  return {
    validActions,
    withinStepLimit,
    score: validActions && withinStepLimit ? score : 0,
    delivered,
    totalOrders: instance.orders.length,
    stepsUsed: actions.length,
    detail,
  };
}
