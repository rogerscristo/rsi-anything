/**
 * Naive baseline TSPTW solver: Earliest Deadline First (EDF).
 * Sorts customers strictly by ascending `latest` time window (tie-break `earliest`).
 *
 * @param {{ seed: number, numCustomers: number, nodes: Array<{ id: number, x: number, y: number, earliest: number, latest: number, service: number }>, distMatrix: number[][] }} instance
 * @returns {number[]} Customer visit order (1..numCustomers); depot 0 is implicit.
 */
export function solveTsptw(instance) {
  const customers = instance.nodes.slice(1);
  customers.sort((a, b) => a.latest - b.latest || a.earliest - b.earliest || a.id - b.id);
  return customers.map((c) => c.id);
}
