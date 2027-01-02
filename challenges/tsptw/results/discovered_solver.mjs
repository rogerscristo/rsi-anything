/**
 * TSPTW Solver — H006: Penalized Simulated Annealing (Infeasible Bridges) + VND.
 * Allows temporarily infeasible intermediate tours during SA by minimizing:
 *   cost = distance + penalty * totalLateness
 * with adaptive penalty scaling, relocate/swap/2-opt/Or-opt-2 moves, and multiple
 * deterministic restarts. Only strictly feasible tours can update the incumbent;
 * every new feasible tour is polished with VND.
 */

function makeRng() {
  let state = 0x51a7c3d9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildContext(instance) {
  const { numCustomers, nodes, distMatrix } = instance;
  const stride = numCustomers + 1;
  const dist = new Float64Array(stride * stride);
  const earliest = new Float64Array(stride);
  const latest = new Float64Array(stride);
  const service = new Float64Array(stride);
  for (let i = 0; i < stride; i += 1) {
    earliest[i] = nodes[i].earliest;
    latest[i] = nodes[i].latest;
    service[i] = nodes[i].service;
    const row = distMatrix[i];
    const base = i * stride;
    for (let j = 0; j < stride; j += 1) dist[base + j] = row[j];
  }
  return { n: numCustomers, stride, dist, earliest, latest, service, depotLatest: nodes[0].latest };
}

const TOL = 1e-9;

function evalTourArr(tour, len, ctx) {
  const { stride, dist, earliest, latest, service, depotLatest } = ctx;
  let time = 0;
  let prev = 0;
  let distance = 0;
  for (let i = 0; i < len; i += 1) {
    const cid = tour[i];
    const d = dist[prev * stride + cid];
    const arr = time + d;
    if (arr > latest[cid] + TOL) return -1;
    time = (arr < earliest[cid] ? earliest[cid] : arr) + service[cid];
    distance += d;
    prev = cid;
  }
  const ret = dist[prev * stride];
  if (time + ret > depotLatest + TOL) return -1;
  return distance + ret;
}

function evalPenalized(tour, ctx) {
  const { n, stride, dist, earliest, latest, service, depotLatest } = ctx;
  let time = 0;
  let prev = 0;
  let distance = 0;
  let lateness = 0;
  for (let i = 0; i < n; i += 1) {
    const cid = tour[i];
    const d = dist[prev * stride + cid];
    const arr = time + d;
    const lat = latest[cid];
    if (arr > lat) lateness += arr - lat;
    time = (arr < earliest[cid] ? earliest[cid] : arr) + service[cid];
    distance += d;
    prev = cid;
  }
  const ret = dist[prev * stride];
  const fin = time + ret;
  if (fin > depotLatest) lateness += fin - depotLatest;
  return { distance: distance + ret, lateness };
}

function reverseSeg(arr, i, j) {
  while (i < j) {
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
    i += 1;
    j -= 1;
  }
}

function vndFast(tour, ctx, scratch) {
  const { n, stride, dist } = ctx;
  let curDist = evalTourArr(tour, n, ctx);
  if (curDist < 0) return -1;

  while (true) {
    let bestI = -1;
    let bestJ = -1;
    let bestDist = curDist - TOL;
    for (let i = 0; i < n - 1; i += 1) {
      const a = i === 0 ? 0 : tour[i - 1];
      const b = tour[i];
      const ab = dist[a * stride + b];
      for (let j = i + 1; j < n; j += 1) {
        const c = tour[j];
        const d = j === n - 1 ? 0 : tour[j + 1];
        const delta = dist[a * stride + c] + dist[b * stride + d] - ab - dist[c * stride + d];
        if (delta >= -TOL) continue;
        reverseSeg(tour, i, j);
        const nd = evalTourArr(tour, n, ctx);
        if (nd >= 0 && nd < bestDist) {
          bestDist = nd;
          bestI = i;
          bestJ = j;
        }
        reverseSeg(tour, i, j);
      }
    }
    if (bestI !== -1) {
      reverseSeg(tour, bestI, bestJ);
      curDist = bestDist;
      continue;
    }

    let improved = false;
    for (let chainLen = 1; chainLen <= 3 && chainLen < n; chainLen += 1) {
      let bFrom = -1;
      let bTo = -1;
      bestDist = curDist - TOL;
      const remLen = n - chainLen;
      for (let i = 0; i <= n - chainLen; i += 1) {
        const prevI = i === 0 ? 0 : tour[i - 1];
        const first = tour[i];
        const last = tour[i + chainLen - 1];
        const nextI = i + chainLen === n ? 0 : tour[i + chainLen];
        const remDelta = dist[prevI * stride + nextI] - dist[prevI * stride + first] - dist[last * stride + nextI];
        for (let pos = 0; pos <= remLen; pos += 1) {
          if (pos === i) continue;
          const pNode = pos === 0 ? 0 : tour[pos <= i ? pos - 1 : pos - 1 + chainLen];
          const nNode = pos === remLen ? 0 : tour[pos < i ? pos : pos + chainLen];
          const insDelta = dist[pNode * stride + first] + dist[last * stride + nNode] - dist[pNode * stride + nNode];
          if (remDelta + insDelta >= -TOL) continue;

          let w = 0;
          for (let r = 0; r < remLen; r += 1) {
            if (r === pos) {
              for (let k = 0; k < chainLen; k += 1) scratch[w++] = tour[i + k];
            }
            scratch[w++] = tour[r < i ? r : r + chainLen];
          }
          if (pos === remLen) {
            for (let k = 0; k < chainLen; k += 1) scratch[w++] = tour[i + k];
          }
          const nd = evalTourArr(scratch, n, ctx);
          if (nd >= 0 && nd < bestDist) {
            bestDist = nd;
            bFrom = i;
            bTo = pos;
          }
        }
      }
      if (bFrom !== -1) {
        let w = 0;
        for (let r = 0; r < remLen; r += 1) {
          if (r === bTo) {
            for (let k = 0; k < chainLen; k += 1) scratch[w++] = tour[bFrom + k];
          }
          scratch[w++] = tour[r < bFrom ? r : r + chainLen];
        }
        if (bTo === remLen) {
          for (let k = 0; k < chainLen; k += 1) scratch[w++] = tour[bFrom + k];
        }
        for (let k = 0; k < n; k += 1) tour[k] = scratch[k];
        curDist = bestDist;
        improved = true;
        break;
      }
    }
    if (improved) continue;

    bestI = -1;
    bestJ = -1;
    bestDist = curDist - TOL;
    for (let i = 0; i < n - 1; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const tmp = tour[i];
        tour[i] = tour[j];
        tour[j] = tmp;
        const nd = evalTourArr(tour, n, ctx);
        if (nd >= 0 && nd < bestDist) {
          bestDist = nd;
          bestI = i;
          bestJ = j;
        }
        tour[j] = tour[i];
        tour[i] = tmp;
      }
    }
    if (bestI !== -1) {
      const tmp = tour[bestI];
      tour[bestI] = tour[bestJ];
      tour[bestJ] = tmp;
      curDist = bestDist;
      continue;
    }

    break;
  }
  return curDist;
}

function buildEdf(nodes) {
  const customers = nodes.slice(1);
  customers.sort((a, b) => a.latest - b.latest || a.earliest - b.earliest || a.id - b.id);
  return customers.map((c) => c.id);
}

export function solveTsptw(instance) {
  const { nodes } = instance;
  const ctx = buildContext(instance);
  const { n } = ctx;
  const rng = makeRng();
  const scratch = new Int32Array(n);
  const cur = new Int32Array(n);
  const cand = new Int32Array(n);

  const edf = buildEdf(nodes);
  let bestTour = edf.slice();
  let bestDist = evalTourArr(bestTour, n, ctx);
  if (bestDist < 0) bestDist = Infinity;

  // Polish EDF first as guaranteed fallback
  for (let i = 0; i < n; i += 1) cur[i] = edf[i];
  const edfPolished = vndFast(cur, ctx, scratch);
  if (edfPolished >= 0 && edfPolished < bestDist) {
    bestDist = edfPolished;
    bestTour = Array.from(cur);
  }

  const RESTARTS = 8;
  const STEPS = 18000;

  for (let r = 0; r < RESTARTS; r += 1) {
    if (r === 0) {
      for (let i = 0; i < n; i += 1) cur[i] = bestTour[i];
    } else if (r % 2 === 1) {
      for (let i = 0; i < n; i += 1) cur[i] = edf[i];
    } else {
      for (let i = 0; i < n; i += 1) cur[i] = bestTour[i];
      // Shuffle small block or random swaps
      const swaps = 3 + r;
      for (let s = 0; s < swaps; s += 1) {
        const a = Math.floor(rng() * n);
        const b = Math.floor(rng() * n);
        const t = cur[a]; cur[a] = cur[b]; cur[b] = t;
      }
    }

    let curEval = evalPenalized(cur, ctx);
    let penalty = 2.0 + r * 0.5;
    const tStart = 35.0 + (r % 3) * 15.0;
    const tEnd = 0.08;
    const decay = Math.pow(tEnd / tStart, 1 / STEPS);
    let temp = tStart;
    let curObj = curEval.distance + penalty * curEval.lateness;

    for (let step = 0; step < STEPS; step += 1) {
      for (let k = 0; k < n; k += 1) cand[k] = cur[k];
      const move = rng();

      if (move < 0.35) {
        // Relocate single node
        const from = Math.floor(rng() * n);
        let to = Math.floor(rng() * (n - 1));
        if (to >= from) to += 1;
        const val = cand[from];
        if (from < to) {
          for (let k = from; k < to; k += 1) cand[k] = cand[k + 1];
        } else {
          for (let k = from; k > to; k -= 1) cand[k] = cand[k - 1];
        }
        cand[to] = val;
      } else if (move < 0.65) {
        // 2-opt reversal
        let i = Math.floor(rng() * n);
        let j = Math.floor(rng() * n);
        if (i === j) j = (j + 1) % n;
        if (i > j) { const t = i; i = j; j = t; }
        reverseSeg(cand, i, j);
      } else if (move < 0.85) {
        // Swap
        let i = Math.floor(rng() * n);
        let j = Math.floor(rng() * n);
        if (i === j) j = (j + 1) % n;
        const t = cand[i]; cand[i] = cand[j]; cand[j] = t;
      } else {
        // Or-opt-2 relocate
        const from = Math.floor(rng() * (n - 1));
        const remLen = n - 2;
        const to = Math.floor(rng() * (remLen + 1));
        if (to !== from) {
          const a = cur[from];
          const b = cur[from + 1];
          let w = 0;
          for (let idx = 0; idx < remLen; idx += 1) {
            if (idx === to) { cand[w++] = a; cand[w++] = b; }
            cand[w++] = cur[idx < from ? idx : idx + 2];
          }
          if (to === remLen) { cand[w++] = a; cand[w++] = b; }
        }
      }

      const ne = evalPenalized(cand, ctx);
      const nObj = ne.distance + penalty * ne.lateness;
      const diff = nObj - curObj;

      if (diff <= 0 || rng() < Math.exp(-diff / temp)) {
        for (let k = 0; k < n; k += 1) cur[k] = cand[k];
        curEval = ne;
        curObj = nObj;

        if (ne.lateness <= TOL && ne.distance < bestDist - TOL) {
          bestDist = ne.distance;
          bestTour = Array.from(cur);
        }
      }

      // Periodically adapt penalty based on feasibility
      if ((step & 255) === 255) {
        if (curEval.lateness > TOL) {
          penalty = Math.min(200, penalty * 1.18);
        } else {
          penalty = Math.max(0.8, penalty * 0.94);
        }
        curObj = curEval.distance + penalty * curEval.lateness;
      }

      temp *= decay;
    }

    // Polish current tour if feasible
    if (curEval.lateness <= TOL) {
      const pd = vndFast(cur, ctx, scratch);
      if (pd >= 0 && pd < bestDist - TOL) {
        bestDist = pd;
        bestTour = Array.from(cur);
      }
    }
  }

  // Final VND polish on global best
  for (let i = 0; i < n; i += 1) cur[i] = bestTour[i];
  const finalD = vndFast(cur, ctx, scratch);
  if (finalD >= 0 && finalD < bestDist - TOL) {
    bestTour = Array.from(cur);
  }

  return bestTour;
}
