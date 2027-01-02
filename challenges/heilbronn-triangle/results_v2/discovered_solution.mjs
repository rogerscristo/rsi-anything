/**
 * Heilbronn Triangle (n = 11) — H011 (parent: H009, iter 10):
 * Synthesis of H009 (exact KKT 0.036529889880026) + H010 (zero-GC preallocated SLP solver).
 * Blind multi-orbit D1-mirror SA (6-bnd 2-2-2 + 5-bnd apex+2-1-1, 11 DOF) + zero-GC exact
 * barrier-Newton minimax SLP polish to IEEE-754 double precision (~1e-14 tight spread).
 */

const BASE = Math.sqrt(4 / Math.sqrt(3));
const HEIGHT = Math.sqrt(Math.sqrt(3));

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fillSymPoints(params, vs, ws) {
  for (let p = 0; p < 5; p++) {
    const v = params[p * 2], w = params[p * 2 + 1];
    vs[p * 2] = v; ws[p * 2] = w;
    vs[p * 2 + 1] = 1 - v - w; ws[p * 2 + 1] = w;
  }
  const wm = params[10];
  vs[10] = 0.5 * (1 - wm); ws[10] = wm;
}

function clampPair(v, w, mode) {
  if (mode === 1) return [v < 0 ? 0 : v > 0.5 ? 0.5 : v, 0];
  if (mode === 2) return [0, w < 0 ? 0 : w > 1 ? 1 : w];
  if (w < 0) w = 0; else if (w > 1) w = 1;
  const maxV = 0.5 * (1 - w);
  if (v < 0) v = 0; else if (v > maxV) v = maxV;
  return [v, w];
}

function evalMinArea(vs, ws, triOut) {
  let minA = Infinity, bi = 0, bj = 1, bk = 2;
  for (let i = 0; i < 9; i++) {
    const vi = vs[i], wi = ws[i];
    for (let j = i + 1; j < 10; j++) {
      const dvj = vs[j] - vi, dwj = ws[j] - wi;
      for (let k = j + 1; k < 11; k++) {
        const a = Math.abs(dvj * (ws[k] - wi) - (vs[k] - vi) * dwj);
        if (a < minA) { minA = a; bi = i; bj = j; bk = k; }
      }
    }
  }
  if (triOut) { triOut[0] = bi; triOut[1] = bj; triOut[2] = bk; }
  return minA;
}

function cholSolve(dim, A, b, x, L) {
  for (let i = 0; i < dim; i++) {
    const row = i * dim;
    for (let j = 0; j <= i; j++) {
      let sum = A[row + j];
      const jrow = j * dim;
      for (let k = 0; k < j; k++) sum -= L[row + k] * L[jrow + k];
      if (i === j) {
        if (sum <= 1e-22 || !Number.isFinite(sum)) return false;
        L[row + j] = Math.sqrt(sum);
      } else L[row + j] = sum / L[jrow + j];
    }
  }
  for (let i = 0; i < dim; i++) {
    let sum = b[i];
    const row = i * dim;
    for (let k = 0; k < i; k++) sum -= L[row + k] * x[k];
    x[i] = sum / L[row + i];
  }
  for (let i = dim - 1; i >= 0; i--) {
    let sum = x[i];
    for (let k = i + 1; k < dim; k++) sum -= L[k * dim + i] * x[k];
    x[i] = sum / L[i * dim + i];
  }
  return true;
}

function createSLPSolver(maxDim, maxCon) {
  return {
    C: new Float64Array(maxCon * maxDim),
    B: new Float64Array(maxCon),
    z: new Float64Array(maxDim),
    g: new Float64Array(maxDim),
    H: new Float64Array(maxDim * maxDim),
    L: new Float64Array(maxDim * maxDim),
    step: new Float64Array(maxDim),
    zNew: new Float64Array(maxDim),
    tp: new Float64Array(11),
    tv: new Float64Array(11),
    tw: new Float64Array(11),
    vs: new Float64Array(11),
    ws: new Float64Array(11),
    dofStart: new Int32Array(6),
  };
}

function polishSymSLP(buf, params, spec, maxOuter, initRho, barrierRounds) {
  const { C, B, z, g, H, L, step, zNew, tp, tv, tw, vs, ws, dofStart } = buf;
  let nd = 0;
  for (let p = 0; p < 5; p++) { dofStart[p] = nd; nd += spec.modes[p] === 0 ? 2 : 1; }
  dofStart[5] = nd;
  if (spec.mid === 0) nd += 1;
  const dim = nd + 1;
  const MAX_CON = B.length;

  fillSymPoints(params, vs, ws);
  let bestA = evalMinArea(vs, ws, null);
  let rho = initRho;

  const addPt = (pt, cv, cw, row) => {
    if (pt === 10) { if (spec.mid === 0) C[row + dofStart[5]] += -0.5 * cv + cw; return; }
    const grp = pt >> 1, isMirror = (pt & 1) === 1, mode = spec.modes[grp], d = dofStart[grp];
    const dcv = isMirror ? -cv : cv, dcw = isMirror ? -cv + cw : cw;
    if (mode === 1) C[row + d] += dcv;
    else if (mode === 2) C[row + d] += dcw;
    else { C[row + d] += dcv; C[row + d + 1] += dcw; }
  };

  for (let outer = 0; outer < maxOuter && rho > 1e-13; outer++) {
    fillSymPoints(params, vs, ws);
    const thresh = bestA + Math.max(1e-4, 2.0 * rho);
    let m = 0;
    for (let i = 0; i < 9; i++) {
      for (let j = i + 1; j < 10; j++) {
        for (let k = j + 1; k < 11; k++) {
          const sArea = (vs[j] - vs[i]) * (ws[k] - ws[i]) - (vs[k] - vs[i]) * (ws[j] - ws[i]);
          const a = Math.abs(sArea);
          if (a > thresh) continue;
          if (m >= MAX_CON - 35) break;
          const sg = sArea >= 0 ? 1 : -1, row = m * dim;
          C.fill(0, row, row + dim);
          addPt(i, sg * (ws[j] - ws[k]), sg * (vs[k] - vs[j]), row);
          addPt(j, sg * (ws[k] - ws[i]), sg * (vs[i] - vs[k]), row);
          addPt(k, sg * (ws[i] - ws[j]), sg * (vs[j] - vs[i]), row);
          C[row + nd] = -1; B[m] = a; m++;
        }
      }
    }
    const addBox = (idx, sgn, slack) => {
      if (m >= MAX_CON) return;
      const row = m * dim; C.fill(0, row, row + dim); C[row + idx] = sgn; B[m] = Math.max(1e-14, slack); m++;
    };
    for (let p = 0; p < 5; p++) {
      const mode = spec.modes[p], d = dofStart[p], pv = params[p * 2], pw = params[p * 2 + 1];
      if (mode === 1) { addBox(d, 1, Math.min(rho, pv)); addBox(d, -1, Math.min(rho, 0.5 - pv)); }
      else if (mode === 2) { addBox(d, 1, Math.min(rho, pw)); addBox(d, -1, Math.min(rho, 1 - pw)); }
      else {
        addBox(d, 1, Math.min(rho, pv)); addBox(d, -1, rho);
        addBox(d + 1, 1, Math.min(rho, pw)); addBox(d + 1, -1, Math.min(rho, 1 - pw));
        if (m < MAX_CON) {
          const row = m * dim; C.fill(0, row, row + dim);
          C[row + d] = -2; C[row + d + 1] = -1; B[m] = Math.max(1e-14, 1 - 2 * pv - pw); m++;
        }
      }
    }
    if (spec.mid === 0) {
      const d = dofStart[5];
      addBox(d, 1, Math.min(rho, params[10])); addBox(d, -1, Math.min(rho, 1 - params[10]));
    }

    z.fill(0, 0, dim);
    z[nd] = bestA - Math.max(1e-11, rho * 0.05);
    let mu = 200 / Math.max(rho, 1e-8);
    for (let bi = 0; bi < barrierRounds; bi++) {
      for (let nt = 0; nt < 6; nt++) {
        g.fill(0, 0, dim); g[nd] = -mu;
        H.fill(0, 0, dim * dim);
        for (let c = 0; c < m; c++) {
          const row = c * dim;
          let s = B[c];
          for (let q = 0; q < dim; q++) s += C[row + q] * z[q];
          if (s <= 1e-18) s = 1e-18;
          const inv = 1 / s, inv2 = inv * inv;
          for (let q = 0; q < dim; q++) {
            const cq = C[row + q];
            if (cq === 0) continue;
            g[q] -= cq * inv;
            const hrow = q * dim, wq = cq * inv2;
            for (let r = 0; r <= q; r++) {
              const cr = C[row + r];
              if (cr !== 0) H[hrow + r] += wq * cr;
            }
          }
        }
        for (let q = 0; q < dim; q++) { H[q * dim + q] += 1e-13; g[q] = -g[q]; }
        if (!cholSolve(dim, H, g, step, L)) break;
        let alpha = 1, maxS = 0;
        for (let q = 0; q < dim; q++) { const as = Math.abs(step[q]); if (as > maxS) maxS = as; }
        if (maxS < 1e-14) break;
        for (let c = 0; c < m; c++) {
          const row = c * dim;
          let s = B[c], ds = 0;
          for (let q = 0; q < dim; q++) {
            const cq = C[row + q];
            if (cq !== 0) { s += cq * z[q]; ds += cq * step[q]; }
          }
          if (ds < 0) { const amax = -0.95 * s / ds; if (amax < alpha) alpha = amax; }
        }
        if (alpha < 1e-11) break;
        let obj0 = -mu * z[nd];
        for (let c = 0; c < m; c++) {
          const row = c * dim;
          let s = B[c];
          for (let q = 0; q < dim; q++) s += C[row + q] * z[q];
          obj0 -= Math.log(Math.max(1e-18, s));
        }
        let accepted = false;
        while (alpha > 1e-9) {
          for (let q = 0; q < dim; q++) zNew[q] = z[q] + alpha * step[q];
          let obj1 = -mu * zNew[nd], ok = true;
          for (let c = 0; c < m; c++) {
            const row = c * dim;
            let s = B[c];
            for (let q = 0; q < dim; q++) s += C[row + q] * zNew[q];
            if (s <= 0) { ok = false; break; }
            obj1 -= Math.log(s);
          }
          if (ok && obj1 < obj0) { z.set(zNew.subarray(0, dim)); accepted = true; break; }
          alpha *= 0.5;
        }
        if (!accepted) break;
      }
      mu *= 15;
    }
    let improved = false;
    for (let ls = 0; ls < 6; ls++) {
      const f = Math.pow(0.5, ls);
      tp.set(params);
      for (let p = 0; p < 5; p++) {
        const mode = spec.modes[p], d = dofStart[p];
        let nv = tp[p * 2], nw = tp[p * 2 + 1];
        if (mode === 1) nv += f * z[d];
        else if (mode === 2) nw += f * z[d];
        else { nv += f * z[d]; nw += f * z[d + 1]; }
        [nv, nw] = clampPair(nv, nw, mode);
        tp[p * 2] = nv; tp[p * 2 + 1] = nw;
      }
      if (spec.mid === 0) {
        let nm = tp[10] + f * z[dofStart[5]];
        tp[10] = nm < 0 ? 0 : nm > 1 ? 1 : nm;
      }
      fillSymPoints(tp, tv, tw);
      const na = evalMinArea(tv, tw, null);
      if (na > bestA + 1e-14) { bestA = na; params.set(tp); improved = true; break; }
    }
    if (improved) rho = Math.min(0.05, rho * 1.15);
    else rho *= 0.45;
  }
  return bestA;
}

const ORBITS = [
  { modes: [1, 2, 2, 0, 0], mid: 0, starts: 18 }, // 6-bnd D1 mirror (2-2-2) + free midline
  { modes: [1, 2, 0, 0, 0], mid: 1, starts: 10 }, // 5-bnd D1 mirror (apex + 2-1-1)
];

export function placePoints(n = 11) {
  const rng = makeRng(202706);
  const vs = new Float64Array(11), ws = new Float64Array(11);
  const params = new Float64Array(11), tri = new Int32Array(3);
  const cands = [];
  const steps = 8500;

  for (let o = 0; o < ORBITS.length; o++) {
    const spec = ORBITS[o];
    for (let st = 0; st < spec.starts; st++) {
      for (let p = 0; p < 5; p++) {
        const m = spec.modes[p];
        let v = 0.04 + rng() * 0.44, w = 0.04 + rng() * 0.90;
        if (m === 0) v = rng() * 0.45 * (1 - w);
        [v, w] = clampPair(v, w, m);
        params[p * 2] = v; params[p * 2 + 1] = w;
      }
      params[10] = spec.mid === 1 ? 1 : rng();
      fillSymPoints(params, vs, ws);
      let cur = evalMinArea(vs, ws, tri), lBest = cur;
      const lp = Float64Array.from(params);
      for (let s = 0; s < steps; s++) {
        const frac = s / steps;
        const temp = 0.005 * Math.pow(0.001, frac);
        const step = 0.22 * Math.pow(0.002, frac);
        const grp = rng() < 0.72 ? (tri[(rng() * 3) | 0] === 10 ? 5 : tri[(rng() * 3) | 0] >> 1) : (rng() * 6) | 0;
        if (grp === 5) {
          if (spec.mid !== 0) continue;
          const old = params[10];
          let nw = old + (rng() * 2 - 1) * step;
          params[10] = nw < 0 ? 0 : nw > 1 ? 1 : nw;
          fillSymPoints(params, vs, ws);
          const na = evalMinArea(vs, ws, null), d = na - cur;
          if (d >= 0 || rng() < Math.exp(d / temp)) {
            cur = na; if (cur > lBest) { lBest = cur; lp.set(params); }
            evalMinArea(vs, ws, tri);
          } else params[10] = old;
        } else {
          const m = spec.modes[grp], ov = params[grp * 2], ow = params[grp * 2 + 1];
          let nv = ov, nw = ow;
          if (m === 1) nv = ov + (rng() * 2 - 1) * step;
          else if (m === 2) nw = ow + (rng() * 2 - 1) * step;
          else { const ang = rng() * Math.PI * 2, mag = step * (0.15 + 0.85 * rng()); nv = ov + mag * Math.cos(ang); nw = ow + mag * Math.sin(ang); }
          [nv, nw] = clampPair(nv, nw, m);
          params[grp * 2] = nv; params[grp * 2 + 1] = nw;
          fillSymPoints(params, vs, ws);
          const na = evalMinArea(vs, ws, null), d = na - cur;
          if (d >= 0 || rng() < Math.exp(d / temp)) {
            cur = na; if (cur > lBest) { lBest = cur; lp.set(params); }
            evalMinArea(vs, ws, tri);
          } else { params[grp * 2] = ov; params[grp * 2 + 1] = ow; }
        }
      }
      cands.push({ score: lBest, params: lp, spec });
    }
  }

  cands.sort((a, b) => b.score - a.score);
  const slpBuf = createSLPSolver(12, 260);
  let bestGlobal = -1, bestSpec = null, bestParams = null;

  for (let c = 0; c < Math.min(8, cands.length); c++) {
    const p = Float64Array.from(cands[c].params);
    const sc = polishSymSLP(slpBuf, p, cands[c].spec, 30, 0.03, 5);
    if (sc > bestGlobal) { bestGlobal = sc; bestSpec = cands[c].spec; bestParams = p; }
  }
  if (bestParams) {
    polishSymSLP(slpBuf, bestParams, bestSpec, 40, 0.002, 6);
    fillSymPoints(bestParams, vs, ws);
  }

  const out = [];
  for (let i = 0; i < 11; i++) out.push({ x: (vs[i] + 0.5 * ws[i]) * BASE, y: ws[i] * HEIGHT });
  return out;
}
