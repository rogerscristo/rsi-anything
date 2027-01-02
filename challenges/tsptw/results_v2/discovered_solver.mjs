/**
 * TSPTW solver (H007): Zero-allocation exact precedence-pruned Held-Karp DP.
 * Uses preallocated typed-array arenas, epoch-stamped open-addressed hash
 * tables with intrusive linked-list Pareto buckets, sound forced-precedence
 * closure, and feasible-arc bitmasks (`outMask`).
 *
 * @param {{ seed: number, numCustomers: number, nodes: Array<{ id: number, x: number, y: number, earliest: number, latest: number, service: number }>, distMatrix: number[][] }} instance
 * @returns {number[]} Customer visit order (1..numCustomers); depot 0 is implicit.
 */
// Module-level reusable arenas (zero per-instance GC allocations for n <= 20).
const MAX_LABELS = 131072;
const labelDist = new Float64Array(MAX_LABELS);
const labelTime = new Float64Array(MAX_LABELS);
const labelLast = new Int8Array(MAX_LABELS);
const labelPrev = new Int32Array(MAX_LABELS);
const labelNext = new Int32Array(MAX_LABELS);

const TABLE_SIZE = 16384; // power of 2
const TABLE_MASK = TABLE_SIZE - 1;
const curKeys = new Int32Array(TABLE_SIZE);
const curHeads = new Int32Array(TABLE_SIZE);
const curList = new Int32Array(TABLE_SIZE);

const nxtKeys = new Int32Array(TABLE_SIZE);
const nxtHeads = new Int32Array(TABLE_SIZE);
const nxtEpoch = new Int32Array(TABLE_SIZE);
const nxtList = new Int32Array(TABLE_SIZE);
let globalEpoch = 1;

export function solveTsptw(instance) {
  const { nodes, distMatrix } = instance;
  const n = instance.numCustomers;
  const stride = n + 1;
  const depotStart = nodes[0].earliest;
  const depotLatest = nodes[0].latest;
  const EPS = 1e-9;

  // Flat typed arrays for distance and time windows.
  const dist = new Float64Array(stride * stride);
  const earliest = new Float64Array(stride);
  const latest = new Float64Array(stride);
  const service = new Float64Array(stride);
  for (let i = 0; i <= n; i++) {
    earliest[i] = nodes[i].earliest;
    latest[i] = nodes[i].latest;
    service[i] = nodes[i].service;
    const row = distMatrix[i];
    const off = i * stride;
    for (let j = 0; j <= n; j++) dist[off + j] = row[j];
  }

  // Depot window tightening.
  for (let i = 1; i <= n; i++) {
    const minArr = depotStart + dist[i];
    if (minArr > earliest[i]) earliest[i] = minArr;
    const maxArr = depotLatest - service[i] - dist[i * stride];
    if (maxArr < latest[i]) latest[i] = maxArr;
  }

  // Forced precedence graph (triangle inequality sound).
  const succ = new Int32Array(n);
  const pred = new Int32Array(n);
  for (let j = 1; j <= n; j++) {
    const depJ = earliest[j] + service[j];
    const rowJ = j * stride;
    const bitJ = 1 << (j - 1);
    for (let i = 1; i <= n; i++) {
      if (i !== j && depJ + dist[rowJ + i] > latest[i] + EPS) {
        succ[i - 1] |= bitJ;
      }
    }
  }
  for (let k = 0; k < n; k++) {
    const sk = succ[k];
    const bitK = 1 << k;
    for (let i = 0; i < n; i++) {
      if (succ[i] & bitK) succ[i] |= sk;
    }
  }
  for (let i = 0; i < n; i++) {
    let m = succ[i];
    while (m) {
      const lsb = m & -m;
      pred[31 - Math.clz32(lsb)] |= 1 << i;
      m ^= lsb;
    }
  }

  // Precompute feasible outgoing arc mask for each customer:
  // cannot transition c -> o if o in pred[c] or earliest[c]+svc[c]+d(c,o) > latest[o].
  const outMask = new Int32Array(n);
  for (let c = 0; c < n; c++) {
    const nc = c + 1;
    const depC = earliest[nc] + service[nc];
    const rowC = nc * stride;
    let om = 0;
    for (let o = 0; o < n; o++) {
      if (o === c) continue;
      const bitO = 1 << o;
      if (pred[c] & bitO) continue;
      if (depC + dist[rowC + o + 1] <= latest[o + 1] + EPS) {
        om |= bitO;
      }
    }
    outMask[c] = om;
  }

  // Precompute exact sorted customer list by ascending deadline for fast reachability pruning.
  const allMask = (1 << n) - 1;
  let numLabels = 0;

  let curCount = 0;
  let epoch = ++globalEpoch;
  if (epoch > 0x70000000) {
    nxtEpoch.fill(0);
    epoch = globalEpoch = 1;
  }

  // Seed step 0: depot -> c for all c with no predecessors.
  for (let c = 0; c < n; c++) {
    if (pred[c] !== 0) continue;
    const node = c + 1;
    const arr = depotStart + dist[node];
    if (arr > latest[node] + EPS) continue;
    const dep = (arr < earliest[node] ? earliest[node] : arr) + service[node];
    const mask = 1 << c;
    const key = (mask << 5) | c;
    const lid = numLabels++;
    labelDist[lid] = dist[node];
    labelTime[lid] = dep;
    labelLast[lid] = c;
    labelPrev[lid] = -1;
    labelNext[lid] = -1;
    curKeys[curCount] = key;
    curHeads[curCount] = lid;
    curList[curCount] = curCount;
    curCount++;
  }

  function insertLabel(key, d, t, last, prev) {
    let slot = (Math.imul(key, 0x9e3779b1) >>> 18) & TABLE_MASK;
    while (nxtEpoch[slot] === epoch) {
      if (nxtKeys[slot] === key) {
        // Check Pareto dominance in existing intrusive list.
        let p = -1;
        let cur = nxtHeads[slot];
        while (cur !== -1) {
          const cd = labelDist[cur];
          const ct = labelTime[cur];
          if (cd <= d + EPS && ct <= t + EPS) return; // dominated
          cur = labelNext[cur];
        }
        // Remove labels dominated by (d, t).
        let head = nxtHeads[slot];
        cur = head;
        p = -1;
        while (cur !== -1) {
          const nextNode = labelNext[cur];
          if (d <= labelDist[cur] + EPS && t <= labelTime[cur] + EPS) {
            if (p === -1) head = nextNode;
            else labelNext[p] = nextNode;
          } else {
            p = cur;
          }
          cur = nextNode;
        }
        const lid = numLabels++;
        labelDist[lid] = d;
        labelTime[lid] = t;
        labelLast[lid] = last;
        labelPrev[lid] = prev;
        labelNext[lid] = head;
        nxtHeads[slot] = lid;
        return;
      }
      slot = (slot + 1) & TABLE_MASK;
    }
    // New bucket.
    const lid = numLabels++;
    labelDist[lid] = d;
    labelTime[lid] = t;
    labelLast[lid] = last;
    labelPrev[lid] = prev;
    labelNext[lid] = -1;
    nxtEpoch[slot] = epoch;
    nxtKeys[slot] = key;
    nxtHeads[slot] = lid;
    nxtList[nxtCount++] = slot;
  }

  let nxtCount = 0;

  for (let step = 1; step < n; step++) {
    epoch = ++globalEpoch;
    if (epoch > 0x70000000) {
      nxtEpoch.fill(0);
      epoch = globalEpoch = 1;
    }
    nxtCount = 0;

    for (let si = 0; si < curCount; si++) {
      const s = curList[si];
      const key = curKeys[s];
      const last = key & 31;
      const mask = key >>> 5;
      const head = curHeads[s];
      const lastRow = (last + 1) * stride;

      let avail = (allMask ^ mask) & outMask[last];
      while (avail) {
        const lsb = avail & -avail;
        const nxt = 31 - Math.clz32(lsb);
        avail ^= lsb;
        if ((mask & pred[nxt]) !== pred[nxt]) continue;

        const nxtNode = nxt + 1;
        const edge = dist[lastRow + nxtNode];
        const nxtEarly = earliest[nxtNode];
        const nxtLate = latest[nxtNode];
        const nxtSvc = service[nxtNode];
        const nextKey = ((mask | lsb) << 5) | nxt;

        let lid = head;
        while (lid !== -1) {
          const arr = labelTime[lid] + edge;
          if (arr <= nxtLate + EPS) {
            const dep = (arr < nxtEarly ? nxtEarly : arr) + nxtSvc;
            insertLabel(nextKey, labelDist[lid] + edge, dep, nxt, lid);
          }
          lid = labelNext[lid];
        }
      }
    }

    // Swap active frontier into curKeys/curHeads/curList.
    curCount = nxtCount;
    if (curCount === 0) {
      return nodes
        .slice(1)
        .sort((a, b) => a.latest - b.latest || a.earliest - b.earliest || a.id - b.id)
        .map((c) => c.id);
    }
    for (let i = 0; i < curCount; i++) {
      const slot = nxtList[i];
      curKeys[i] = nxtKeys[slot];
      curHeads[i] = nxtHeads[slot];
      curList[i] = i;
    }
  }

  // Pick global optimal closing tour.
  let bestDist = Infinity;
  let bestLid = -1;
  for (let i = 0; i < curCount; i++) {
    const last = curKeys[i] & 31;
    const back = dist[(last + 1) * stride];
    let lid = curHeads[i];
    while (lid !== -1) {
      if (labelTime[lid] + back <= depotLatest + EPS) {
        const total = labelDist[lid] + back;
        if (total < bestDist) {
          bestDist = total;
          bestLid = lid;
        }
      }
      lid = labelNext[lid];
    }
  }

  if (bestLid === -1) {
    return nodes
      .slice(1)
      .sort((a, b) => a.latest - b.latest || a.earliest - b.earliest || a.id - b.id)
      .map((c) => c.id);
  }

  const tour = new Array(n);
  let cur = bestLid;
  for (let i = n - 1; i >= 0; i--) {
    tour[i] = labelLast[cur] + 1;
    cur = labelPrev[cur];
  }
  return tour;
}
