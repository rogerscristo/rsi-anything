/**
 * H010: Wide beam search (width=1024) + O(1) detour-pruned LNS (2500 iters,
 * adaptive reheating, Shaw/random ruin k=2..6, swaps) + exhaustive single-order
 * reinsertion polish. Exact coalesced multi-order dropoff simulation throughout.
 */

const DR = [-1, 0, 1, 0];
const DC = [0, -1, 0, 1];

function createLocalRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildKeyGraph(instance) {
  const N = instance.gridSize;
  const NN = N * N;
  const blocked = new Uint8Array(NN);
  for (let r = 0; r < N; r += 1) {
    for (let c = 0; c < N; c += 1) {
      if (instance.grid[r][c] === 1) blocked[r * N + c] = 1;
    }
  }

  const cellToKey = new Int16Array(NN);
  cellToKey.fill(-1);
  const keyCells = [];
  const addKey = (cell) => {
    if (cellToKey[cell] === -1) {
      cellToKey[cell] = keyCells.length;
      keyCells.push(cell);
    }
    return cellToKey[cell];
  };

  const startKey = addKey(instance.start.r * N + instance.start.c);
  const M = instance.orders.length;
  const pKey = new Int16Array(M);
  const dKey = new Int16Array(M);
  const val = new Int32Array(M);
  for (let i = 0; i < M; i += 1) {
    const o = instance.orders[i];
    pKey[i] = addKey(o.pickup.r * N + o.pickup.c);
    dKey[i] = addKey(o.dropoff.r * N + o.dropoff.c);
    val[i] = o.value;
  }

  const K = keyCells.length;
  const dist = new Int16Array(K * K);
  dist.fill(-1);
  const parentAll = new Int16Array(K * NN);
  parentAll.fill(-1);
  const localDist = new Int16Array(NN);
  const q = new Int16Array(NN);

  for (let ki = 0; ki < K; ki += 1) {
    const s = keyCells[ki];
    localDist.fill(-1);
    localDist[s] = 0;
    const pBase = ki * NN;
    const dBase = ki * K;
    let head = 0;
    let tail = 0;
    q[tail++] = s;
    while (head < tail) {
      const u = q[head++];
      const du = localDist[u] + 1;
      const ur = (u / N) | 0;
      const uc = u - ur * N;
      for (let d = 0; d < 4; d += 1) {
        const nr = ur + DR[d];
        const nc = uc + DC[d];
        if (nr < 0 || nr >= N || nc < 0 || nc >= N) continue;
        const v = nr * N + nc;
        if (blocked[v] || localDist[v] !== -1) continue;
        localDist[v] = du;
        parentAll[pBase + v] = u;
        q[tail++] = v;
      }
    }
    for (let kj = 0; kj < K; kj += 1) {
      dist[dBase + kj] = localDist[keyCells[kj]];
    }
  }

  function appendPath(out, fromKey, toKey) {
    if (fromKey === toKey) return;
    const fromCell = keyCells[fromKey];
    const toCell = keyCells[toKey];
    const pBase = fromKey * NN;
    const rev = [];
    let cur = toCell;
    while (cur !== fromCell) {
      const p = parentAll[pBase + cur];
      const diff = cur - p;
      if (diff === -N) rev.push("U");
      else if (diff === N) rev.push("D");
      else if (diff === -1) rev.push("L");
      else rev.push("R");
      cur = p;
    }
    for (let i = rev.length - 1; i >= 0; i -= 1) out.push(rev[i]);
  }

  const dropGroupMask = new Int32Array(K);
  const dropCountByKey = new Int16Array(K);
  for (let i = 0; i < M; i += 1) {
    dropGroupMask[dKey[i]] |= 1 << i;
    dropCountByKey[dKey[i]] += 1;
  }
  const dupDrop = new Uint8Array(M);
  for (let i = 0; i < M; i += 1) {
    if (dropCountByKey[dKey[i]] > 1) dupDrop[i] = 1;
  }

  return { N, K, M, startKey, pKey, dKey, val, dist, dropGroupMask, dupDrop, appendPath };
}

function beamSearchInitialRoute(g, cap, maxSteps, beamWidth) {
  const { K, M, startKey, pKey, dKey, val, dist, dropGroupMask } = g;
  const fullMask = (1 << M) - 1;
  const totalStages = M * 2;
  const shiftMask = 1 << M;
  const kStride = K + 1;

  const buckets = Array.from({ length: totalStages + 1 }, () => new Map());
  const initNode = {
    cur: startKey,
    steps: 0,
    pending: fullMask,
    carry: 0,
    carryCnt: 0,
    delivered: 0,
    score: 0,
    prev: null,
    type: 0,
    oi: -1,
  };
  buckets[0].set((fullMask * shiftMask) * kStride + startKey, initNode);

  let bestNode = initNode;

  const tryInsert = (stage, cur, steps, pending, carry, carryCnt, delivered, score, prev, type, oi) => {
    const map = buckets[stage];
    const key = (pending * shiftMask + carry) * kStride + cur;
    const existing = map.get(key);
    if (existing !== undefined) {
      if (steps < existing.steps || (steps === existing.steps && score > existing.score)) {
        existing.steps = steps;
        existing.score = score;
        existing.prev = prev;
        existing.type = type;
        existing.oi = oi;
        if (score > bestNode.score || (score === bestNode.score && steps < bestNode.steps)) {
          bestNode = existing;
        }
      }
      return;
    }
    const node = { cur, steps, pending, carry, carryCnt, delivered, score, prev, type, oi };
    map.set(key, node);
    if (score > bestNode.score || (score === bestNode.score && steps < bestNode.steps)) {
      bestNode = node;
    }
  };

  for (let s = 0; s < totalStages; s += 1) {
    const map = buckets[s];
    if (map.size === 0) continue;

    let nodes = Array.from(map.values());
    if (nodes.length > beamWidth) {
      nodes.sort((a, b) => a.steps - b.steps || b.score - a.score);
      nodes.length = beamWidth;
    }
    buckets[s] = null;

    for (let ni = 0; ni < nodes.length; ni += 1) {
      const node = nodes[ni];
      const dRow = node.cur * K;

      if (node.carry !== 0) {
        let cm = node.carry;
        while (cm !== 0) {
          const lsb = cm & -cm;
          const idx = 31 - Math.clz32(lsb);
          cm ^= lsb;
          const dk = dKey[idx];
          const grpMask = node.carry & dropGroupMask[dk];
          if ((grpMask & -grpMask) !== lsb) continue;

          const d = dist[dRow + dk];
          if (d < 0) continue;
          const newSteps = node.steps + d + 1;
          if (newSteps > maxSteps) continue;

          let dropCnt = 0;
          let addScore = 0;
          let gm = grpMask;
          const earlyBonus = (maxSteps - newSteps) >> 1;
          while (gm !== 0) {
            const b = gm & -gm;
            const oi = 31 - Math.clz32(b);
            gm ^= b;
            dropCnt += 1;
            addScore += val[oi] + earlyBonus;
          }

          const newDelivered = node.delivered + dropCnt;
          let newScore = node.score + addScore;
          if (newDelivered === M) {
            newScore += 500 + (maxSteps - newSteps) * 5;
          }

          tryInsert(
            s + dropCnt,
            dk,
            newSteps,
            node.pending,
            node.carry ^ grpMask,
            node.carryCnt - dropCnt,
            newDelivered,
            newScore,
            node,
            2,
            idx,
          );
        }
      }

      if (node.carryCnt < cap && node.pending !== 0) {
        let pm = node.pending;
        while (pm !== 0) {
          const lsb = pm & -pm;
          const idx = 31 - Math.clz32(lsb);
          pm ^= lsb;
          const pk = pKey[idx];
          const dk = dKey[idx];
          const d1 = dist[dRow + pk];
          const d2 = dist[pk * K + dk];
          if (d1 < 0 || d2 < 0) continue;
          const newSteps = node.steps + d1 + 1;
          if (newSteps + d2 + 1 > maxSteps) continue;

          tryInsert(
            s + 1,
            pk,
            newSteps,
            node.pending ^ lsb,
            node.carry | lsb,
            node.carryCnt + 1,
            node.delivered,
            node.score,
            node,
            1,
            idx,
          );
        }
      }
    }
  }

  const nodesPath = [];
  let cur = bestNode;
  while (cur.prev !== null) {
    nodesPath.push(cur);
    cur = cur.prev;
  }
  nodesPath.reverse();

  const route = [];
  const usedPick = new Uint8Array(M);
  const usedDrop = new Uint8Array(M);
  const carrySet = new Uint8Array(M);

  for (let i = 0; i < nodesPath.length; i += 1) {
    const n = nodesPath[i];
    if (n.type === 1) {
      route.push(n.oi);
      usedPick[n.oi] = 1;
      carrySet[n.oi] = 1;
    } else {
      const dk = dKey[n.oi];
      for (let j = 0; j < M; j += 1) {
        if (carrySet[j] && dKey[j] === dk) {
          route.push(~j);
          usedDrop[j] = 1;
          carrySet[j] = 0;
        }
      }
    }
  }
  for (let j = 0; j < M; j += 1) {
    if (!usedPick[j]) route.push(j);
    if (!usedDrop[j]) route.push(~j);
  }
  return route;
}

function evalRouteExact(route, len, g, cap, maxSteps, stateBuf, carryList) {
  const { K, M, startKey, pKey, dKey, val, dist } = g;
  stateBuf.fill(0);
  let carryCount = 0;
  let cur = startKey;
  let steps = 0;
  let score = 0;
  let delivered = 0;

  for (let t = 0; t < len; t += 1) {
    const ev = route[t];
    if (ev >= 0) {
      if (stateBuf[ev] !== 0 || carryCount >= cap) return -1;
      const pk = pKey[ev];
      const d = dist[cur * K + pk];
      if (d < 0) return -1;
      steps += d + 1;
      cur = pk;
      stateBuf[ev] = 1;
      carryList[carryCount++] = ev;
    } else {
      const idx = ~ev;
      if (stateBuf[idx] === 2) continue;
      if (stateBuf[idx] === 0) return -1;
      const dk = dKey[idx];
      const d = dist[cur * K + dk];
      if (d < 0) return -1;
      steps += d + 1;
      cur = dk;
      const earlyBonus = steps <= maxSteps ? (maxSteps - steps) >> 1 : -100000;
      let w = 0;
      for (let j = 0; j < carryCount; j += 1) {
        const oi = carryList[j];
        if (dKey[oi] === dk) {
          stateBuf[oi] = 2;
          delivered += 1;
          if (steps <= maxSteps) score += val[oi] + earlyBonus;
        } else {
          carryList[w++] = oi;
        }
      }
      carryCount = w;
      if (delivered === M) {
        if (steps <= maxSteps) score += 500 + (maxSteps - steps) * 5;
        else score -= (steps - maxSteps) * 20;
      }
    }
  }
  return score;
}

function evalInsertionFast(base, baseLen, pi, di, pEv, dEv, g, cap, maxSteps, stateBuf, carryList, isFull) {
  const { K, M, startKey, pKey, dKey, val, dist } = g;
  stateBuf.fill(0);
  let carryCount = 0;
  let cur = startKey;
  let steps = 0;
  let score = 0;
  let delivered = 0;
  const newLen = baseLen + 2;
  let r = 0;

  for (let t = 0; t < newLen; t += 1) {
    const ev = t === pi ? pEv : t === di ? dEv : base[r++];
    if (ev >= 0) {
      if (stateBuf[ev] !== 0 || carryCount >= cap) return -1e9;
      const pk = pKey[ev];
      const d = dist[cur * K + pk];
      if (d < 0) return -1e9;
      steps += d + 1;
      cur = pk;
      stateBuf[ev] = 1;
      carryList[carryCount++] = ev;
    } else {
      const idx = ~ev;
      if (stateBuf[idx] === 2) continue;
      if (stateBuf[idx] === 0) return -1e9;
      const dk = dKey[idx];
      const d = dist[cur * K + dk];
      if (d < 0) return -1e9;
      steps += d + 1;
      cur = dk;
      const earlyBonus = (maxSteps - steps) >> 1;
      let w = 0;
      for (let j = 0; j < carryCount; j += 1) {
        const oi = carryList[j];
        if (dKey[oi] === dk) {
          stateBuf[oi] = 2;
          delivered += 1;
          if (!isFull || steps <= maxSteps) score += val[oi] + earlyBonus;
        } else {
          carryList[w++] = oi;
        }
      }
      carryCount = w;
      if (delivered === M) {
        if (steps <= maxSteps) score += 500 + (maxSteps - steps) * 5;
        else score -= (steps - maxSteps) * 20;
      }
    }
  }
  return isFull ? score : -steps * 10 + score * 0.01;
}

function bestInsertOrder(base, baseLen, oi, g, cap, maxSteps, bufs, isFull) {
  const { K, startKey, pKey, dKey, dupDrop, dist } = g;
  const { stateBuf, carryList, loadAfter, prevKey, nextKey, executed } = bufs;

  // One forward pass to compute loadAfter, prevKey, and which events actually execute
  stateBuf.fill(0);
  let carryCount = 0;
  let cur = startKey;
  loadAfter[0] = 0;
  prevKey[0] = startKey;
  for (let t = 0; t < baseLen; t += 1) {
    const ev = base[t];
    if (ev >= 0) {
      stateBuf[ev] = 1;
      carryList[carryCount++] = ev;
      cur = pKey[ev];
      executed[t] = cur;
    } else {
      const idx = ~ev;
      if (stateBuf[idx] === 1) {
        const dk = dKey[idx];
        let w = 0;
        for (let j = 0; j < carryCount; j += 1) {
          const x = carryList[j];
          if (dKey[x] === dk) stateBuf[x] = 2;
          else carryList[w++] = x;
        }
        carryCount = w;
        cur = dk;
        executed[t] = cur;
      } else {
        executed[t] = -1;
      }
    }
    loadAfter[t + 1] = carryCount;
    prevKey[t + 1] = cur;
  }

  // Backward pass to compute next executed key at each insertion slot 0..baseLen
  let lastKey = -1;
  nextKey[baseLen] = -1;
  for (let t = baseLen - 1; t >= 0; t -= 1) {
    if (executed[t] !== -1) lastKey = executed[t];
    nextKey[t] = lastKey;
  }

  const pEv = oi;
  const dEv = ~oi;
  const pk = pKey[oi];
  const dk = dKey[oi];
  const pkRow = pk * K;
  const dkRow = dk * K;
  const dPD = dist[pkRow + dk];
  const canCoalesce = dupDrop[oi] === 1;

  let bestVal = -1e12;
  let bestDelta = 1e9;
  let bestPi = baseLen;
  let bestDi = baseLen + 1;

  const slack = isFull ? 14 : 2;

  for (let pi = 0; pi <= baseLen; pi += 1) {
    if (loadAfter[pi] >= cap) continue;
    const prevP = prevKey[pi];
    const nextP = nextKey[pi];
    const baseEdgeP = nextP === -1 ? 0 : dist[prevP * K + nextP];
    const dP = dist[prevP * K + pk] + 1;
    const deltaP = dP + (nextP === -1 ? 0 : dist[pkRow + nextP] - baseEdgeP);

    for (let di = pi + 1; di <= baseLen + 1; di += 1) {
      if (di > pi + 1 && loadAfter[di - 1] >= cap) break;

      if (!canCoalesce) {
        let delta;
        if (di === pi + 1) {
          delta =
            dP + dPD + 1 + (nextP === -1 ? 0 : dist[dkRow + nextP] - baseEdgeP);
        } else {
          const prevD = prevKey[di - 1];
          const nextD = nextKey[di - 1];
          const baseEdgeD = nextD === -1 ? 0 : dist[prevD * K + nextD];
          const deltaD =
            dist[prevD * K + dk] + 1 + (nextD === -1 ? 0 : dist[dkRow + nextD] - baseEdgeD);
          delta = deltaP + deltaD;
        }
        if (delta > bestDelta + slack) continue;
        if (delta < bestDelta) bestDelta = delta;
      }

      const sc = evalInsertionFast(base, baseLen, pi, di, pEv, dEv, g, cap, maxSteps, stateBuf, carryList, isFull);
      if (sc > bestVal) {
        bestVal = sc;
        bestPi = pi;
        bestDi = di;
      }
    }
  }

  for (let i = baseLen; i > bestPi; i -= 1) base[i] = base[i - 1];
  base[bestPi] = pEv;
  for (let i = baseLen + 1; i > bestDi; i -= 1) base[i] = base[i - 1];
  base[bestDi] = dEv;
  return bestVal;
}

function optimizeLNS(initRoute, g, cap, maxSteps, iterations, seed) {
  const len = initRoute.length;
  const M = g.M;
  const { K, pKey, dKey, dist } = g;
  const rng = createLocalRng(seed);
  const bufs = {
    stateBuf: new Uint8Array(M),
    carryList: new Int16Array(cap + 2),
    loadAfter: new Int16Array(len + 2),
    prevKey: new Int16Array(len + 2),
    nextKey: new Int16Array(len + 2),
    executed: new Int16Array(len + 2),
  };
  const removed = new Uint8Array(M);
  const remList = new Int16Array(M);

  const cur = Int16Array.from(initRoute);
  const work = new Int16Array(len);
  const best = Int16Array.from(initRoute);

  let curScore = evalRouteExact(cur, len, g, cap, maxSteps, bufs.stateBuf, bufs.carryList);
  let bestScore = curScore;

  const polish = () => {
    for (let pass = 0; pass < 4; pass += 1) {
      let improved = false;
      for (let oi = 0; oi < M; oi += 1) {
        let w = 0;
        const pEv = oi;
        const dEv = ~oi;
        for (let i = 0; i < len; i += 1) {
          const ev = cur[i];
          if (ev !== pEv && ev !== dEv) work[w++] = ev;
        }
        const sc = bestInsertOrder(work, w, oi, g, cap, maxSteps, bufs, true);
        if (sc > curScore) {
          cur.set(work);
          curScore = sc;
          improved = true;
          if (sc > bestScore) {
            bestScore = sc;
            best.set(work);
          }
        }
      }
      if (!improved) break;
    }
  };
  polish();

  const tStart = 120.0;
  const tEnd = 0.5;
  let stale = 0;

  for (let it = 0; it < iterations; it += 1) {
    const progress = it / iterations;
    // Slight cosine reheat at 50%
    const phase = progress < 0.5 ? progress * 2 : (progress - 0.5) * 2;
    const temp = (progress < 0.5 ? tStart : tStart * 0.6) * Math.pow(tEnd / tStart, phase);
    const mode = rng();

    if (mode < 0.18) {
      const a = (rng() * M) | 0;
      const b = (rng() * M) | 0;
      if (a === b) continue;
      work.set(cur);
      const pa = a;
      const da = ~a;
      const pb = b;
      const db = ~b;
      for (let i = 0; i < len; i += 1) {
        const ev = work[i];
        if (ev === pa) work[i] = pb;
        else if (ev === pb) work[i] = pa;
        else if (ev === da) work[i] = db;
        else if (ev === db) work[i] = da;
      }
      const sc = evalRouteExact(work, len, g, cap, maxSteps, bufs.stateBuf, bufs.carryList);
      if (sc < 0) continue;
      const delta = sc - curScore;
      if (delta >= 0 || rng() < Math.exp(delta / temp)) {
        cur.set(work);
        curScore = sc;
        if (sc > bestScore) {
          bestScore = sc;
          best.set(work);
          stale = 0;
        }
      }
    } else if (mode < 0.3) {
      const a = (rng() * M) | 0;
      const b = (rng() * M) | 0;
      if (a === b) continue;
      work.set(cur);
      const ea = rng() < 0.5 ? a : ~a;
      const eb = ea >= 0 ? b : ~b;
      let ia = -1;
      let ib = -1;
      for (let i = 0; i < len; i += 1) {
        if (work[i] === ea) ia = i;
        else if (work[i] === eb) ib = i;
      }
      work[ia] = eb;
      work[ib] = ea;
      const sc = evalRouteExact(work, len, g, cap, maxSteps, bufs.stateBuf, bufs.carryList);
      if (sc < 0) continue;
      const delta = sc - curScore;
      if (delta >= 0 || rng() < Math.exp(delta / temp)) {
        cur.set(work);
        curScore = sc;
        if (sc > bestScore) {
          bestScore = sc;
          best.set(work);
          stale = 0;
        }
      }
    } else {
      const k = 2 + ((rng() * 5) | 0); // 2..6 orders
      removed.fill(0);
      let rCnt = 0;
      const seedOrder = (rng() * M) | 0;
      removed[seedOrder] = 1;
      remList[rCnt++] = seedOrder;

      if (rng() < 0.55) {
        const sp = pKey[seedOrder];
        const sd = dKey[seedOrder];
        while (rCnt < k) {
          let bestO = -1;
          let bestRel = 1e9;
          for (let j = 0; j < M; j += 1) {
            if (removed[j]) continue;
            const rel = dist[sp * K + pKey[j]] + dist[sd * K + dKey[j]] + ((rng() * 8) | 0);
            if (rel < bestRel) {
              bestRel = rel;
              bestO = j;
            }
          }
          if (bestO === -1) break;
          removed[bestO] = 1;
          remList[rCnt++] = bestO;
        }
      } else {
        while (rCnt < k) {
          const j = (rng() * M) | 0;
          if (!removed[j]) {
            removed[j] = 1;
            remList[rCnt++] = j;
          }
        }
      }

      let w = 0;
      for (let i = 0; i < len; i += 1) {
        const ev = cur[i];
        const oi = ev >= 0 ? ev : ~ev;
        if (!removed[oi]) work[w++] = ev;
      }

      for (let i = rCnt - 1; i > 0; i -= 1) {
        const j = (rng() * (i + 1)) | 0;
        const tmp = remList[i];
        remList[i] = remList[j];
        remList[j] = tmp;
      }

      let sc = -1;
      for (let i = 0; i < rCnt; i += 1) {
        sc = bestInsertOrder(work, w, remList[i], g, cap, maxSteps, bufs, i === rCnt - 1);
        w += 2;
      }

      if (sc < 0) continue;
      const delta = sc - curScore;
      if (delta >= 0 || rng() < Math.exp(delta / temp)) {
        cur.set(work);
        curScore = sc;
        if (sc > bestScore) {
          bestScore = sc;
          best.set(work);
          stale = 0;
        }
      }
    }

    stale += 1;
    if (stale > 300 && bestScore > curScore) {
      cur.set(best);
      curScore = bestScore;
      stale = 0;
    }
  }

  cur.set(best);
  curScore = bestScore;
  polish();

  return Array.from(best);
}

function emitActions(route, g, cap, maxSteps) {
  const { K, M, startKey, pKey, dKey, dist, appendPath } = g;
  const state = new Uint8Array(M);
  const carry = [];
  let cur = startKey;
  const actions = [];

  for (let t = 0; t < route.length; t += 1) {
    const ev = route[t];
    if (ev >= 0) {
      if (state[ev] !== 0 || carry.length >= cap) continue;
      const pk = pKey[ev];
      const d = dist[cur * K + pk];
      if (d < 0 || actions.length + d + 1 > maxSteps) continue;
      appendPath(actions, cur, pk);
      actions.push("PICK");
      cur = pk;
      state[ev] = 1;
      carry.push(ev);
    } else {
      const idx = ~ev;
      if (state[idx] !== 1) continue;
      const dk = dKey[idx];
      const d = dist[cur * K + dk];
      if (d < 0 || actions.length + d + 1 > maxSteps) continue;
      appendPath(actions, cur, dk);
      actions.push("DROP");
      cur = dk;
      let w = 0;
      for (let j = 0; j < carry.length; j += 1) {
        const oi = carry[j];
        if (dKey[oi] === dk) state[oi] = 2;
        else carry[w++] = oi;
      }
      carry.length = w;
    }
  }
  return actions;
}

export function solveGridDelivery(instance) {
  const g = buildKeyGraph(instance);
  const cap = instance.capacity;
  const maxSteps = instance.maxSteps;
  const initRoute = beamSearchInitialRoute(g, cap, maxSteps, 1024);
  const polished = optimizeLNS(initRoute, g, cap, maxSteps, 2500, 0x9e3779b9);
  return emitActions(polished, g, cap, maxSteps);
}
