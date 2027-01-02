/**
 * Heilbronn Triangle Problem (n = 11) — Multi-Start Targeted SA Funnel + Exact SLP Polish.
 *
 * Runs 32 diverse SA restarts (uniform random, corner-bracketed, and boundary-seeded)
 * using worst-triangle vertex perturbations and occasional edge jumps, deduplicates
 * the top basins, and polishes the top 16 with exact trust-region minimax SLP.
 *
 * @param {number} [n=11]
 * @returns {Array<{ x: number, y: number }>}
 */

const BASE = Math.sqrt(4 / Math.sqrt(3));
const HEIGHT = Math.sqrt(Math.sqrt(3));

function projectSimplex2(u, v) {
  const w = 1 - u - v;
  if (u >= 0 && v >= 0 && w >= 0) return [u, v];
  const a = [u, v, w];
  if (a[0] < a[1]) { const tmp = a[0]; a[0] = a[1]; a[1] = tmp; }
  if (a[1] < a[2]) { const tmp = a[1]; a[1] = a[2]; a[2] = tmp; }
  if (a[0] < a[1]) { const tmp = a[0]; a[0] = a[1]; a[1] = tmp; }
  let t;
  if (a[0] - 1 >= a[1]) t = a[0] - 1;
  else if ((a[0] + a[1] - 1) * 0.5 >= a[2]) t = (a[0] + a[1] - 1) * 0.5;
  else t = (a[0] + a[1] + a[2] - 1) / 3;
  const pu = u > t ? u - t : 0;
  const pv = v > t ? v - t : 0;
  const pw = w > t ? w - t : 0;
  const inv = 1 / (pu + pv + pw);
  return [pu * inv, pv * inv];
}

function baryToXY(u, v) {
  const [pu, pv] = projectSimplex2(u, v);
  const pw = Math.max(0, 1 - pu - pv);
  return { x: pv * BASE + pw * (BASE * 0.5), y: pw * HEIGHT };
}

function makeTriples(n) {
  const m = (n * (n - 1) * (n - 2)) / 6;
  const ti = new Int32Array(m);
  const tj = new Int32Array(m);
  const tk = new Int32Array(m);
  let idx = 0;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      for (let k = j + 1; k < n; k += 1) {
        ti[idx] = i; tj[idx] = j; tk[idx] = k; idx += 1;
      }
    }
  }
  return { ti, tj, tk, m };
}

function exactMinArea(us, vs, ti, tj, tk, m) {
  let minA = Infinity;
  for (let t = 0; t < m; t += 1) {
    const i = ti[t]; const j = tj[t]; const k = tk[t];
    const s = (us[j] - us[i]) * (vs[k] - vs[i]) - (us[k] - us[i]) * (vs[j] - vs[i]);
    const a = s < 0 ? -s : s;
    if (a < minA) minA = a;
  }
  return minA;
}

function evalMinAndWorst(us, vs, ti, tj, tk, m) {
  let minA = Infinity;
  let wi = 0; let wj = 1; let wk = 2;
  for (let t = 0; t < m; t += 1) {
    const i = ti[t]; const j = tj[t]; const k = tk[t];
    const s = (us[j] - us[i]) * (vs[k] - vs[i]) - (us[k] - us[i]) * (vs[j] - vs[i]);
    const a = s < 0 ? -s : s;
    if (a < minA) { minA = a; wi = i; wj = j; wk = k; }
  }
  return { minA, wi, wj, wk };
}

function gauss(rand01) {
  const u1 = Math.max(1e-12, rand01());
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rand01());
}

function solveLinear(A, b, x, dim) {
  for (let col = 0; col < dim; col += 1) {
    let pivotRow = col;
    let pivotVal = Math.abs(A[col * dim + col]);
    for (let r = col + 1; r < dim; r += 1) {
      const val = Math.abs(A[r * dim + col]);
      if (val > pivotVal) { pivotVal = val; pivotRow = r; }
    }
    if (pivotVal < 1e-18) return false;
    if (pivotRow !== col) {
      const rOff = pivotRow * dim; const cOff = col * dim;
      for (let j = col; j < dim; j += 1) {
        const tmp = A[cOff + j]; A[cOff + j] = A[rOff + j]; A[rOff + j] = tmp;
      }
      const tb = b[col]; b[col] = b[pivotRow]; b[pivotRow] = tb;
    }
    const cOff = col * dim;
    const invP = 1 / A[cOff + col];
    for (let r = col + 1; r < dim; r += 1) {
      const rOff = r * dim;
      const factor = A[rOff + col] * invP;
      if (factor === 0) continue;
      A[rOff + col] = 0;
      for (let j = col + 1; j < dim; j += 1) A[rOff + j] -= factor * A[cOff + j];
      b[r] -= factor * b[col];
    }
  }
  for (let r = dim - 1; r >= 0; r -= 1) {
    let sum = b[r]; const rOff = r * dim;
    for (let j = r + 1; j < dim; j += 1) sum -= A[rOff + j] * x[j];
    x[r] = sum / A[rOff + r];
  }
  return true;
}

function polishSLP(us, vs, n, ti, tj, tk, m, maxOuter = 70) {
  const dim = 2 * n + 1;
  const H = new Float64Array(dim * dim);
  const g = new Float64Array(dim);
  const dx = new Float64Array(dim);
  const x = new Float64Array(dim);
  const candU = new Float64Array(n);
  const candV = new Float64Array(n);
  const activeIdx = new Int32Array(m);
  const aBase = new Float64Array(m);
  const gradRow = new Float64Array(m * 6);

  let curMin = exactMinArea(us, vs, ti, tj, tk, m);
  let trust = 0.025;
  for (let outer = 0; outer < maxOuter; outer += 1) {
    if (trust < 1e-11) break;
    const margin = Math.max(trust * 3.0, curMin * 0.35 + 1e-5);
    const thresh = curMin + margin;
    let na = 0;
    for (let t = 0; t < m; t += 1) {
      const i = ti[t]; const j = tj[t]; const k = tk[t];
      const det = (us[j] - us[i]) * (vs[k] - vs[i]) - (us[k] - us[i]) * (vs[j] - vs[i]);
      const a = det < 0 ? -det : det;
      if (a <= thresh) {
        const sgn = det >= 0 ? 1 : -1;
        activeIdx[na] = t;
        aBase[na] = a - curMin;
        const off = na * 6;
        gradRow[off] = sgn * (vs[j] - vs[k]);
        gradRow[off + 1] = sgn * (us[k] - us[j]);
        gradRow[off + 2] = sgn * (vs[k] - vs[i]);
        gradRow[off + 3] = sgn * (us[i] - us[k]);
        gradRow[off + 4] = sgn * (vs[i] - vs[j]);
        gradRow[off + 5] = sgn * (us[j] - us[i]);
        na += 1;
      }
    }
    x.fill(0);
    x[dim - 1] = -trust * 0.05 - 1e-9;
    const reg = 1e-3 / (trust * trust + 1e-14);
    const muSchedule = [trust * 0.2, trust * 0.04, trust * 0.008, trust * 0.0015, trust * 0.0002];
    for (let ms = 0; ms < muSchedule.length; ms += 1) {
      const mu = muSchedule[ms];
      for (let nt = 0; nt < 8; nt += 1) {
        H.fill(0); g.fill(0);
        g[dim - 1] = -1;
        for (let r = 0; r < 2 * n; r += 1) { g[r] += reg * x[r]; H[r * dim + r] += reg; }
        H[(dim - 1) * dim + (dim - 1)] += 1e-10;
        for (let c = 0; c < na; c += 1) {
          const t = activeIdx[c];
          const i = ti[t]; const j = tj[t]; const k = tk[t];
          const off = c * 6;
          const idx = [2 * i, 2 * i + 1, 2 * j, 2 * j + 1, 2 * k, 2 * k + 1, dim - 1];
          const coef = [gradRow[off], gradRow[off + 1], gradRow[off + 2], gradRow[off + 3], gradRow[off + 4], gradRow[off + 5], -1];
          let slack = aBase[c];
          for (let p = 0; p < 7; p += 1) slack += coef[p] * x[idx[p]];
          if (slack <= 1e-15) slack = 1e-15;
          const invS = mu / slack;
          const invS2 = invS / slack;
          for (let p = 0; p < 7; p += 1) {
            const ip = idx[p]; const cp = coef[p];
            g[ip] -= invS * cp;
            const rowOff = ip * dim;
            for (let q = 0; q < 7; q += 1) H[rowOff + idx[q]] += invS2 * cp * coef[q];
          }
        }
        for (let i = 0; i < n; i += 1) {
          const iu = 2 * i; const iv = 2 * i + 1;
          const sU = Math.max(1e-15, us[i] + x[iu]);
          const sV = Math.max(1e-15, vs[i] + x[iv]);
          const sW = Math.max(1e-15, 1 - us[i] - vs[i] - x[iu] - x[iv]);
          const bmu = mu * 0.25;
          g[iu] -= bmu / sU - bmu / sW;
          g[iv] -= bmu / sV - bmu / sW;
          H[iu * dim + iu] += bmu / (sU * sU) + bmu / (sW * sW);
          H[iv * dim + iv] += bmu / (sV * sV) + bmu / (sW * sW);
          H[iu * dim + iv] += bmu / (sW * sW);
          H[iv * dim + iu] += bmu / (sW * sW);
        }
        for (let r = 0; r < dim; r += 1) g[r] = -g[r];
        if (!solveLinear(H, g, dx, dim)) break;
        let alpha = 1.0;
        for (let c = 0; c < na; c += 1) {
          const t = activeIdx[c];
          const i = ti[t]; const j = tj[t]; const k = tk[t];
          const off = c * 6;
          const s0 = aBase[c] + gradRow[off] * x[2 * i] + gradRow[off + 1] * x[2 * i + 1] +
            gradRow[off + 2] * x[2 * j] + gradRow[off + 3] * x[2 * j + 1] +
            gradRow[off + 4] * x[2 * k] + gradRow[off + 5] * x[2 * k + 1] - x[dim - 1];
          const ds = gradRow[off] * dx[2 * i] + gradRow[off + 1] * dx[2 * i + 1] +
            gradRow[off + 2] * dx[2 * j] + gradRow[off + 3] * dx[2 * j + 1] +
            gradRow[off + 4] * dx[2 * k] + gradRow[off + 5] * dx[2 * k + 1] - dx[dim - 1];
          if (ds < 0 && s0 > 0) { const l = (-0.92 * s0) / ds; if (l < alpha) alpha = l; }
        }
        for (let i = 0; i < n; i += 1) {
          const iu = 2 * i; const iv = 2 * i + 1;
          const su = us[i] + x[iu]; const sv = vs[i] + x[iv]; const sw = 1 - us[i] - vs[i] - x[iu] - x[iv];
          if (dx[iu] < 0 && su > 0) { const l = (-0.95 * su) / dx[iu]; if (l < alpha) alpha = l; }
          if (dx[iv] < 0 && sv > 0) { const l = (-0.95 * sv) / dx[iv]; if (l < alpha) alpha = l; }
          const dsw = -dx[iu] - dx[iv];
          if (dsw < 0 && sw > 0) { const l = (-0.95 * sw) / dsw; if (l < alpha) alpha = l; }
        }
        let stepNorm = 0;
        for (let r = 0; r < 2 * n; r += 1) stepNorm += dx[r] * dx[r];
        stepNorm = Math.sqrt(stepNorm);
        if (stepNorm * alpha > trust * 1.5) alpha = (trust * 1.5) / stepNorm;
        for (let r = 0; r < dim; r += 1) x[r] += alpha * dx[r];
        if (stepNorm * alpha < trust * 1e-4) break;
      }
    }
    for (let i = 0; i < n; i += 1) {
      const [pu, pv] = projectSimplex2(us[i] + x[2 * i], vs[i] + x[2 * i + 1]);
      candU[i] = pu; candV[i] = pv;
    }
    const candMin = exactMinArea(candU, candV, ti, tj, tk, m);
    if (candMin > curMin) {
      us.set(candU); vs.set(candV);
      trust = candMin - curMin > 1e-8 ? Math.min(0.05, trust * 1.25) : trust * 0.6;
      curMin = candMin;
    } else {
      trust *= 0.5;
    }
  }
  return curMin;
}

export function placePoints(n = 11) {
  const startTime = Date.now();
  const { ti, tj, tk, m } = makeTriples(n);
  let rng = 20270102;
  const rand01 = () => {
    rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
    return (rng >>> 0) / 4294967296;
  };

  const initDiverse = (us, vs, mode) => {
    if (mode === 0) {
      // Uniform random in simplex
      for (let i = 0; i < n; i += 1) {
        let r1 = rand01(); let r2 = rand01();
        if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
        us[i] = r1; vs[i] = r2;
      }
    } else if (mode === 1) {
      // 6 boundary (2 per edge) + 5 interior
      let idx = 0;
      for (let e = 0; e < 3; e += 1) {
        for (let k = 0; k < 2; k += 1) {
          const t = k === 0 ? 0.08 + 0.3 * rand01() : 0.62 + 0.3 * rand01();
          if (e === 0) { us[idx] = 0; vs[idx] = t; }
          else if (e === 1) { us[idx] = t; vs[idx] = 0; }
          else { us[idx] = t; vs[idx] = 1 - t; }
          idx += 1;
        }
      }
      while (idx < n) {
        let r1 = rand01(); let r2 = rand01();
        if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
        us[idx] = r1; vs[idx] = r2; idx += 1;
      }
    } else {
      // 3 corners bracketed + rest random
      const pts = [
        [0.05 + 0.08 * rand01(), 0.05 + 0.08 * rand01()],
        [0.85 - 0.08 * rand01(), 0.05 + 0.08 * rand01()],
        [0.05 + 0.08 * rand01(), 0.85 - 0.08 * rand01()],
      ];
      for (let i = 0; i < n; i += 1) {
        if (i < 3) {
          const [pu, pv] = projectSimplex2(pts[i][0], pts[i][1]);
          us[i] = pu; vs[i] = pv;
        } else {
          let r1 = rand01(); let r2 = rand01();
          if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
          us[i] = r1; vs[i] = r2;
        }
      }
    }
  };

  const numRestarts = 40;
  const stepsPerRestart = 100000;
  const tStart = 0.008;
  const tEnd = 1.5e-6;
  const logRatio = Math.log(tEnd / tStart);

  const candidates = [];
  for (let r = 0; r < numRestarts; r += 1) {
    const us = new Float64Array(n);
    const vs = new Float64Array(n);
    initDiverse(us, vs, r % 3);

    let cur = evalMinAndWorst(us, vs, ti, tj, tk, m);
    let bScore = cur.minA;
    const bU = new Float64Array(us);
    const bV = new Float64Array(vs);

    for (let step = 0; step < stepsPerRestart; step += 1) {
      const frac = step / stepsPerRestart;
      const temp = tStart * Math.exp(logRatio * frac);
      const sigma = 0.16 * Math.pow(0.0007 / 0.16, frac);

      const idx = rand01() < 0.68
        ? (rand01() < 0.3333 ? cur.wi : rand01() < 0.5 ? cur.wj : cur.wk)
        : Math.floor(rand01() * n);

      const oldU = us[idx];
      const oldV = vs[idx];
      let nu; let nv;
      const mv = rand01();
      if (mv < 0.045 && frac < 0.72) {
        // Snap/slide onto an edge
        const edge = Math.floor(rand01() * 3);
        const t = rand01();
        if (edge === 0) { nu = 0; nv = t; }
        else if (edge === 1) { nu = t; nv = 0; }
        else { nu = t; nv = 1 - t; }
      } else if (mv < 0.075 && frac < 0.5) {
        // Jump to random interior point
        let r1 = rand01(); let r2 = rand01();
        if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
        nu = r1; nv = r2;
      } else {
        [nu, nv] = projectSimplex2(oldU + gauss(rand01) * sigma, oldV + gauss(rand01) * sigma);
      }

      us[idx] = nu; vs[idx] = nv;
      const nxt = evalMinAndWorst(us, vs, ti, tj, tk, m);
      const delta = nxt.minA - cur.minA;
      if (delta >= 0 || rand01() < Math.exp(delta / temp)) {
        cur = nxt;
        if (cur.minA > bScore) {
          bScore = cur.minA;
          bU.set(us); bV.set(vs);
        }
      } else {
        us[idx] = oldU; vs[idx] = oldV;
      }
    }

    candidates.push({ score: bScore, us: bU, vs: bV });
  }

  candidates.sort((a, b) => b.score - a.score);
  let bestScore = -1;
  const bestU = new Float64Array(n);
  const bestV = new Float64Array(n);

  for (let k = 0; k < Math.min(14, candidates.length); k += 1) {
    const cu = new Float64Array(candidates[k].us);
    const cv = new Float64Array(candidates[k].vs);
    const polished = polishSLP(cu, cv, n, ti, tj, tk, m, 80);
    if (polished > bestScore) {
      bestScore = polished;
      bestU.set(cu); bestV.set(cv);
    }
  }

  // Phase 3: High-precision SLP + targeted basin-hopping kicks inside 3.95s budget
  const DEADLINE_MS = 3950;
  bestScore = polishSLP(bestU, bestV, n, ti, tj, tk, m, 160);

  let hop = 0;
  const trialU = new Float64Array(n);
  const trialV = new Float64Array(n);
  while (Date.now() - startTime < DEADLINE_MS) {
    trialU.set(bestU);
    trialV.set(bestV);
    const mode = hop % 4;
    if (mode === 0) {
      // Gentle multi-point jitter to break rigid active set
      const cnt = 2 + (hop % 3);
      for (let j = 0; j < cnt; j += 1) {
        const idx = Math.floor(rand01() * n);
        const [pu, pv] = projectSimplex2(trialU[idx] + gauss(rand01) * 0.025, trialV[idx] + gauss(rand01) * 0.025);
        trialU[idx] = pu; trialV[idx] = pv;
      }
    } else if (mode === 1) {
      // Larger kick on 2 vertices of the current worst triangle
      const w = evalMinAndWorst(trialU, trialV, ti, tj, tk, m);
      const idxs = [w.wi, w.wj, w.wk];
      for (let j = 0; j < 2; j += 1) {
        const idx = idxs[Math.floor(rand01() * 3)];
        const [pu, pv] = projectSimplex2(trialU[idx] + gauss(rand01) * 0.045, trialV[idx] + gauss(rand01) * 0.045);
        trialU[idx] = pu; trialV[idx] = pv;
      }
    } else if (mode === 2) {
      // Slide one boundary point slightly along its edge, pull one interior point gently
      for (let i = 0; i < n; i += 1) {
        if (Math.min(trialU[i], trialV[i], 1 - trialU[i] - trialV[i]) < 1e-4) {
          if (rand01() < 0.4) {
            const [pu, pv] = projectSimplex2(trialU[i] + gauss(rand01) * 0.04, trialV[i] + gauss(rand01) * 0.04);
            trialU[i] = pu; trialV[i] = pv;
          }
        }
      }
    } else {
      // Global soft perturbation of all interior points
      for (let i = 0; i < n; i += 1) {
        if (Math.min(trialU[i], trialV[i], 1 - trialU[i] - trialV[i]) > 1e-3) {
          const [pu, pv] = projectSimplex2(trialU[i] + gauss(rand01) * 0.02, trialV[i] + gauss(rand01) * 0.02);
          trialU[i] = pu; trialV[i] = pv;
        }
      }
    }

    // Short cooling SA to settle into neighboring topology before exact SLP
    let cur = evalMinAndWorst(trialU, trialV, ti, tj, tk, m);
    let bS = cur.minA;
    const bU = new Float64Array(trialU);
    const bV = new Float64Array(trialV);
    const saSteps = 12000;
    for (let s = 0; s < saSteps; s += 1) {
      const frac = s / saSteps;
      const temp = 0.0008 * Math.exp(Math.log(1e-6 / 0.0008) * frac);
      const sigma = 0.025 * Math.pow(0.0004 / 0.025, frac);
      const idx = rand01() < 0.7
        ? (rand01() < 0.3333 ? cur.wi : rand01() < 0.5 ? cur.wj : cur.wk)
        : Math.floor(rand01() * n);
      const ou = trialU[idx]; const ov = trialV[idx];
      const [nu, nv] = projectSimplex2(ou + gauss(rand01) * sigma, ov + gauss(rand01) * sigma);
      trialU[idx] = nu; trialV[idx] = nv;
      const nxt = evalMinAndWorst(trialU, trialV, ti, tj, tk, m);
      if (nxt.minA >= cur.minA || rand01() < Math.exp((nxt.minA - cur.minA) / temp)) {
        cur = nxt;
        if (cur.minA > bS) { bS = cur.minA; bU.set(trialU); bV.set(trialV); }
      } else {
        trialU[idx] = ou; trialV[idx] = ov;
      }
    }
    trialU.set(bU); trialV.set(bV);
    const pScore = polishSLP(trialU, trialV, n, ti, tj, tk, m, 120);
    if (pScore > bestScore) {
      bestScore = pScore;
      bestU.set(trialU); bestV.set(trialV);
    }
    hop += 1;
  }

  const out = [];
  for (let i = 0; i < n; i += 1) out.push(baryToXY(bestU[i], bestV[i]));
  return out;
}
