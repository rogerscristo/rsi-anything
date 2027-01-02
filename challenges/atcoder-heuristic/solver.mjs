import { bfsPath } from "./engine.mjs";

/**
 * Naive baseline solver for AHC-style Grid Delivery & Warehouse Routing.
 * Delivers orders strictly one at a time in ID order using BFS shortest paths,
 * stopping before exceeding instance.maxSteps.
 *
 * Leaves large headroom for capacity-3 batching, nearest-neighbor / regret routing,
 * beam search, simulated annealing, or large neighborhood search (LNS).
 *
 * @param {{ seed: number, gridSize: number, capacity: number, maxSteps: number, start: { r: number, c: number }, grid: number[][], orders: Array<{ id: number, pickup: { r: number, c: number }, dropoff: { r: number, c: number }, value: number }> }} instance
 * @returns {string[]}
 */
export function solveGridDelivery(instance) {
  const actions = [];
  let pos = { r: instance.start.r, c: instance.start.c };

  for (const order of instance.orders) {
    const toPickup = bfsPath(instance.grid, pos, order.pickup);
    if (!toPickup) continue;
    const toDropoff = bfsPath(instance.grid, order.pickup, order.dropoff);
    if (!toDropoff) continue;

    // Need: move to pickup + PICK + move to dropoff + DROP
    const needed = toPickup.length + 1 + toDropoff.length + 1;
    if (actions.length + needed > instance.maxSteps) break;

    actions.push(...toPickup, "PICK", ...toDropoff, "DROP");
    pos = { r: order.dropoff.r, c: order.dropoff.c };
  }

  return actions;
}
