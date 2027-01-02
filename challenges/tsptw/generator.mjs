/**
 * Deterministic TSPTW instance generator (READ-ONLY).
 * Uses a Mulberry32 PRNG so every seed replays identically.
 *
 * Each instance has a depot (id 0) and N = 18 customers (id 1..18).
 * Feasibility is guaranteed by constructing time windows around a hidden
 * reference tour (never exposed on the returned instance object).
 */

export const NUM_CUSTOMERS = 18;
export const WORLD_SIZE = 100;

export function createRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function euclideanDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Generate a deterministic, guaranteed-feasible TSPTW instance.
 * @param {number} seed
 * @param {number} [numCustomers=18]
 */
export function generateInstance(seed, numCustomers = NUM_CUSTOMERS) {
  const rng = createRng(seed);

  const depot = {
    id: 0,
    x: 50,
    y: 50,
    earliest: 0,
    latest: 0,
    service: 0,
  };

  const nodes = [depot];
  for (let id = 1; id <= numCustomers; id += 1) {
    nodes.push({
      id,
      x: Number((5 + rng() * (WORLD_SIZE - 10)).toFixed(2)),
      y: Number((5 + rng() * (WORLD_SIZE - 10)).toFixed(2)),
      earliest: 0,
      latest: 0,
      service: 5 + Math.floor(rng() * 11),
    });
  }

  // Hidden shuffled tour ensures at least one feasible solution exists
  // while keeping plenty of crossing edges for solvers to untangle.
  const hiddenOrder = Array.from({ length: numCustomers }, (_, i) => i + 1);
  for (let i = hiddenOrder.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [hiddenOrder[i], hiddenOrder[j]] = [hiddenOrder[j], hiddenOrder[i]];
  }

  let time = 0;
  let prev = 0;
  for (let p = 0; p < hiddenOrder.length; p += 1) {
    const cid = hiddenOrder[p];
    const travel = euclideanDistance(nodes[prev], nodes[cid]);
    time += travel;
    const earlySlack = 100 + Math.floor(rng() * 81);
    const lateSlack = 120 + Math.floor(rng() * 121);
    nodes[cid].earliest = Math.max(0, Math.floor(time - earlySlack));
    nodes[cid].latest = Math.ceil(time + lateSlack);
    time += nodes[cid].service;
    prev = cid;
  }

  const returnTime = time + euclideanDistance(nodes[prev], depot);
  depot.latest = Math.ceil(returnTime * 1.5 + 200);

  const n = nodes.length;
  const distMatrix = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      distMatrix[i][j] = euclideanDistance(nodes[i], nodes[j]);
    }
  }

  return {
    seed,
    numCustomers,
    nodes,
    distMatrix,
  };
}

/**
 * Strictly simulate a candidate tour (array of customer IDs 1..N).
 * Depot 0 is implicit at start and end.
 */
export function evaluateTour(instance, tour, tol = 1e-9) {
  const { numCustomers, nodes, distMatrix } = instance;
  if (!Array.isArray(tour)) {
    return {
      validTour: false,
      feasible: false,
      distance: 0,
      makespan: 0,
      totalWait: 0,
      missedWindows: numCustomers,
      detail: "Tour is not an array.",
      legs: [],
    };
  }

  const seen = new Set();
  for (const id of tour) {
    if (!Number.isInteger(id) || id < 1 || id > numCustomers || seen.has(id)) {
      return {
        validTour: false,
        feasible: false,
        distance: 0,
        makespan: 0,
        totalWait: 0,
        missedWindows: numCustomers,
        detail: `Invalid or duplicate customer id: ${String(id)}.`,
        legs: [],
      };
    }
    seen.add(id);
  }

  if (seen.size !== numCustomers) {
    return {
      validTour: false,
      feasible: false,
      distance: 0,
      makespan: 0,
      totalWait: 0,
      missedWindows: numCustomers - seen.size,
      detail: `Expected ${numCustomers} unique customers, got ${seen.size}.`,
      legs: [],
    };
  }

  let time = 0;
  let prev = 0;
  let distance = 0;
  let totalWait = 0;
  let missedWindows = 0;
  const legs = [];

  for (const cid of tour) {
    const travel = distMatrix[prev][cid];
    const arrival = time + travel;
    const node = nodes[cid];
    const missed = arrival > node.latest + tol;
    if (missed) missedWindows += 1;
    const wait = Math.max(0, node.earliest - arrival);
    const serviceStart = arrival + wait;
    const departure = serviceStart + node.service;

    legs.push({
      from: prev,
      to: cid,
      travel: Number(travel.toFixed(3)),
      arrival: Number(arrival.toFixed(3)),
      wait: Number(wait.toFixed(3)),
      departure: Number(departure.toFixed(3)),
      earliest: node.earliest,
      latest: node.latest,
      missed,
    });

    distance += travel;
    totalWait += wait;
    time = departure;
    prev = cid;
  }

  const returnTravel = distMatrix[prev][0];
  const finishTime = time + returnTravel;
  const depotMissed = finishTime > nodes[0].latest + tol;
  if (depotMissed) missedWindows += 1;
  distance += returnTravel;
  legs.push({
    from: prev,
    to: 0,
    travel: Number(returnTravel.toFixed(3)),
    arrival: Number(finishTime.toFixed(3)),
    wait: 0,
    departure: Number(finishTime.toFixed(3)),
    earliest: 0,
    latest: nodes[0].latest,
    missed: depotMissed,
  });

  return {
    validTour: true,
    feasible: missedWindows === 0,
    distance,
    makespan: finishTime,
    totalWait,
    missedWindows,
    detail: missedWindows === 0 ? "Feasible tour." : `${missedWindows} missed time window(s).`,
    legs,
  };
}
