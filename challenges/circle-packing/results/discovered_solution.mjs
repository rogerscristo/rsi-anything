/**
 * H007: Two-phase funnel optimizer (Fast multi-start Adam exploration + ALM/L-BFGS
 * polish + Exact 26-variable Log-Barrier Newton LP radius solver).
 *
 * Phase 1 sweeps ~120 diverse starts using fast penalty-Adam continuation (~3ms/start).
 * Phase 2 polishes the top 10 basins with high-precision ALM + L-BFGS and finishes
 * every candidate with an exact interior-point LP solve for radii given centers.
 *
 * @param {number} [n=26]
 * @returns {Array<{ x: number, y: number, r: number }>}
 */
function wallClearance(x, y) {
  return Math.min(x, 1 - x, y, 1 - y);
}

// Cholesky solve A x = b for symmetric positive-definite n x n matrix A (flat Float64Array).
function solveSPD(A, b, n) {
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j <= i; j += 1) {
      let sum = A[i * n + j];
      for (let k = 0; k < j; k += 1) sum -= L[i * n + k] * L[j * n + k];
      if (i === j) {
        if (sum <= 1e-18) return null;
        L[i * n + j] = Math.sqrt(sum);
      } else {
        L[i * n + j] = sum / L[j * n + j];
      }
    }
  }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    let sum = b[i];
    for (let k = 0; k < i; k += 1) sum -= L[i * n + k] * y[k];
    y[i] = sum / L[i * n + i];
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i -= 1) {
    let sum = y[i];
    for (let k = i + 1; k < n; k += 1) sum -= L[k * n + i] * x[k];
    x[i] = sum / L[i * n + i];
  }
  return x;
}

// Exact Interior-Point Log-Barrier Newton LP solver:
//   max sum(r_i)  subject to  r_i >= 0,  r_i <= wall_i,  r_i + r_j <= d_ij
function solveRadiusLP(x, y, n) {
  const wall = new Float64Array(n);
  const dist = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) {
    wall[i] = Math.max(1e-7, wallClearance(x[i], y[i]) - 1.5e-10);
    for (let j = i + 1; j < n; j += 1) {
      const d = Math.max(1e-7, Math.hypot(x[i] - x[j], y[i] - y[j]) - 1.5e-10);
      dist[i * n + j] = d;
      dist[j * n + i] = d;
    }
  }

  // Strictly feasible starting radius vector.
  const r = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    let cap = wall[i];
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      if (dist[i * n + j] * 0.5 < cap) cap = dist[i * n + j] * 0.5;
    }
    r[i] = Math.max(1e-9, cap * 0.9);
  }

  const grad = new Float64Array(n);
  const H = new Float64Array(n * n);
  const negGrad = new Float64Array(n);

  // Barrier parameter continuation: t grows from 10 -> 1e10.
  for (let t = 10; t <= 1e10; t *= 4) {
    for (let newton = 0; newton < 18; newton += 1) {
      grad.fill(-t);
      H.fill(0);

      for (let i = 0; i < n; i += 1) {
        const s0 = r[i];
        const sw = wall[i] - r[i];
        if (s0 <= 0 || sw <= 0) break;
        grad[i] += -1 / s0 + 1 / sw;
        H[i * n + i] += 1 / (s0 * s0) + 1 / (sw * sw);
      }
      for (let i = 0; i < n; i += 1) {
        for (let j = i + 1; j < n; j += 1) {
          const sp = dist[i * n + j] - r[i] - r[j];
          const inv = 1 / sp;
          const inv2 = inv * inv;
          grad[i] += inv;
          grad[j] += inv;
          H[i * n + i] += inv2;
          H[j * n + j] += inv2;
          H[i * n + j] += inv2;
          H[j * n + i] += inv2;
        }
      }

      for (let i = 0; i < n; i += 1) negGrad[i] = -grad[i];
      const stepVec = solveSPD(H, negGrad, n);
      if (!stepVec) break;

      let dec2 = 0;
      for (let i = 0; i < n; i += 1) dec2 += -grad[i] * stepVec[i];
      if (dec2 < 1e-16) break;

      // Fraction-to-the-boundary rule keeps r strictly feasible.
      let alpha = 1.0;
      for (let i = 0; i < n; i += 1) {
        if (stepVec[i] < 0) alpha = Math.min(alpha, (-0.98 * r[i]) / stepVec[i]);
        if (stepVec[i] > 0) alpha = Math.min(alpha, (0.98 * (wall[i] - r[i])) / stepVec[i]);
      }
      for (let i = 0; i < n; i += 1) {
        for (let j = i + 1; j < n; j += 1) {
          const ds = stepVec[i] + stepVec[j];
          if (ds > 0) {
            alpha = Math.min(alpha, (0.98 * (dist[i * n + j] - r[i] - r[j])) / ds);
          }
        }
      }
      if (alpha <= 1e-14) break;
      for (let i = 0; i < n; i += 1) r[i] += alpha * stepVec[i];
      if (dec2 < 1e-12) break;
    }
  }

  return r;
}

function greedyInflate(circles, passes = 60) {
  const n = circles.length;
  const eps = 2e-10;
  for (let pass = 0; pass < passes; pass += 1) {
    let grew = false;
    for (let i = 0; i < n; i += 1) {
      let maxR = wallClearance(circles[i].x, circles[i].y) - eps;
      for (let j = 0; j < n; j += 1) {
        if (i === j) continue;
        const d = Math.hypot(circles[i].x - circles[j].x, circles[i].y - circles[j].y);
        const cap = d - circles[j].r - eps;
        if (cap < maxR) maxR = cap;
      }
      if (maxR > circles[i].r + 1e-12) {
        circles[i].r = maxR;
        grew = true;
      }
    }
    if (!grew) break;
  }
}

function repairFast(p, n) {
  const circles = new Array(n);
  const eps = 3e-10;
  for (let i = 0; i < n; i += 1) {
    const xi = Math.min(1 - 1e-5, Math.max(1e-5, p[3 * i]));
    const yi = Math.min(1 - 1e-5, Math.max(1e-5, p[3 * i + 1]));
    const ri = Math.max(1e-6, Math.min(p[3 * i + 2], wallClearance(xi, yi) - eps));
    circles[i] = { x: xi, y: yi, r: ri };
  }
  for (let it = 0; it < 160; it += 1) {
    let any = false;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const d = Math.hypot(circles[i].x - circles[j].x, circles[i].y - circles[j].y);
        const ov = circles[i].r + circles[j].r - d;
        if (ov > -eps) {
          const shrink = (ov + eps) * 0.505;
          circles[i].r = Math.max(1e-6, circles[i].r - shrink);
          circles[j].r = Math.max(1e-6, circles[j].r - shrink);
          any = true;
        }
      }
    }
    if (!any) break;
  }
  greedyInflate(circles, 50);
  return circles;
}

function finalizeWithLP(p, n) {
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    xs[i] = Math.min(1 - 1e-5, Math.max(1e-5, p[3 * i]));
    ys[i] = Math.min(1 - 1e-5, Math.max(1e-5, p[3 * i + 1]));
  }
  const rs = solveRadiusLP(xs, ys, n);
  const circles = new Array(n);
  for (let i = 0; i < n; i += 1) {
    circles[i] = { x: xs[i], y: ys[i], r: rs[i] };
  }
  // Safety check & fallback repair if LP hit numerical issue.
  if (scoreIfValid(circles, n) < 0) {
    return repairFast(p, n);
  }
  return circles;
}

function evalPenaltyGrad(p, g, n, rho) {
  g.fill(0);
  for (let i = 0; i < n; i += 1) {
    const bi = 3 * i;
    const xi = p[bi];
    const yi = p[bi + 1];
    const ri = p[bi + 2];
    g[bi + 2] -= 1;

    let v = ri - xi;
    if (v > 0) { g[bi + 2] += rho * v; g[bi] -= rho * v; }
    v = ri + xi - 1;
    if (v > 0) { g[bi + 2] += rho * v; g[bi] += rho * v; }
    v = ri - yi;
    if (v > 0) { g[bi + 2] += rho * v; g[bi + 1] -= rho * v; }
    v = ri + yi - 1;
    if (v > 0) { g[bi + 2] += rho * v; g[bi + 1] += rho * v; }
    if (ri < 0.005) { g[bi + 2] -= rho * (0.005 - ri); }
  }
  for (let i = 0; i < n; i += 1) {
    const bi = 3 * i;
    const xi = p[bi];
    const yi = p[bi + 1];
    const ri = p[bi + 2];
    for (let j = i + 1; j < n; j += 1) {
      const bj = 3 * j;
      const dx = xi - p[bj];
      const dy = yi - p[bj + 1];
      const d = Math.hypot(dx, dy);
      const ov = ri + p[bj + 2] - d;
      if (ov > 0) {
        const gv = rho * ov;
        g[bi + 2] += gv;
        g[bj + 2] += gv;
        if (d > 1e-12) {
          const invD = gv / d;
          const fx = invD * dx;
          const fy = invD * dy;
          g[bi] -= fx;
          g[bi + 1] -= fy;
          g[bj] += fx;
          g[bj + 1] += fy;
        }
      }
    }
  }
}

function fastAdamRun(seed, n) {
  const dim = 3 * n;
  const p = new Float64Array(dim);
  for (let i = 0; i < n; i += 1) {
    p[3 * i] = seed[i].x;
    p[3 * i + 1] = seed[i].y;
    p[3 * i + 2] = seed[i].r;
  }
  const g = new Float64Array(dim);
  const m = new Float64Array(dim);
  const v = new Float64Array(dim);

  const stages = [
    { rho: 80, lr: 0.01, steps: 140 },
    { rho: 800, lr: 0.004, steps: 140 },
    { rho: 8000, lr: 0.0012, steps: 150 },
    { rho: 80000, lr: 0.00035, steps: 150 },
  ];

  for (const st of stages) {
    m.fill(0); v.fill(0);
    for (let t = 1; t <= st.steps; t += 1) {
      evalPenaltyGrad(p, g, n, st.rho);
      const b1t = 1 - Math.pow(0.9, t);
      const b2t = 1 - Math.pow(0.999, t);
      const lr = st.lr * (1 - 0.65 * (t / st.steps));
      for (let i = 0; i < dim; i += 1) {
        m[i] = 0.9 * m[i] + 0.1 * g[i];
        v[i] = 0.999 * v[i] + 0.001 * g[i] * g[i];
        p[i] -= lr * (m[i] / b1t) / (Math.sqrt(v[i] / b2t) + 1e-10);
      }
      for (let i = 0; i < n; i += 1) {
        const bi = 3 * i;
        if (p[bi] < 0) p[bi] = 0;
        if (p[bi] > 1) p[bi] = 1;
        if (p[bi + 1] < 0) p[bi + 1] = 0;
        if (p[bi + 1] > 1) p[bi + 1] = 1;
        if (p[bi + 2] < 0.005) p[bi + 2] = 0.005;
        if (p[bi + 2] > 0.3) p[bi + 2] = 0.3;
      }
    }
  }
  return p;
}

function evalALM(p, g, n, rho, lamWall, lamPair, lamMinR) {
  g.fill(0);
  let f = 0;
  for (let i = 0; i < n; i += 1) {
    const bi = 3 * i;
    const xi = p[bi];
    const yi = p[bi + 1];
    const ri = p[bi + 2];
    f -= ri;
    g[bi + 2] -= 1;

    const wi = 4 * i;
    const w0 = ri - xi;
    const w1 = ri + xi - 1;
    const w2 = ri - yi;
    const w3 = ri + yi - 1;

    let t = lamWall[wi] + rho * w0;
    if (t > 0) { f += (t * t - lamWall[wi] * lamWall[wi]) / (2 * rho); g[bi + 2] += t; g[bi] -= t; }
    else f -= (lamWall[wi] * lamWall[wi]) / (2 * rho);

    t = lamWall[wi + 1] + rho * w1;
    if (t > 0) { f += (t * t - lamWall[wi + 1] * lamWall[wi + 1]) / (2 * rho); g[bi + 2] += t; g[bi] += t; }
    else f -= (lamWall[wi + 1] * lamWall[wi + 1]) / (2 * rho);

    t = lamWall[wi + 2] + rho * w2;
    if (t > 0) { f += (t * t - lamWall[wi + 2] * lamWall[wi + 2]) / (2 * rho); g[bi + 2] += t; g[bi + 1] -= t; }
    else f -= (lamWall[wi + 2] * lamWall[wi + 2]) / (2 * rho);

    t = lamWall[wi + 3] + rho * w3;
    if (t > 0) { f += (t * t - lamWall[wi + 3] * lamWall[wi + 3]) / (2 * rho); g[bi + 2] += t; g[bi + 1] += t; }
    else f -= (lamWall[wi + 3] * lamWall[wi + 3]) / (2 * rho);

    const cr = 0.005 - ri;
    t = lamMinR[i] + rho * cr;
    if (t > 0) { f += (t * t - lamMinR[i] * lamMinR[i]) / (2 * rho); g[bi + 2] -= t; }
    else f -= (lamMinR[i] * lamMinR[i]) / (2 * rho);
  }

  let k = 0;
  for (let i = 0; i < n; i += 1) {
    const bi = 3 * i;
    const xi = p[bi];
    const yi = p[bi + 1];
    const ri = p[bi + 2];
    for (let j = i + 1; j < n; j += 1) {
      const bj = 3 * j;
      const dx = xi - p[bj];
      const dy = yi - p[bj + 1];
      const d = Math.hypot(dx, dy);
      const c = ri + p[bj + 2] - d;
      const lam = lamPair[k];
      const t = lam + rho * c;
      if (t > 0) {
        f += (t * t - lam * lam) / (2 * rho);
        g[bi + 2] += t;
        g[bj + 2] += t;
        if (d > 1e-12) {
          const invD = t / d;
          const fx = invD * dx;
          const fy = invD * dy;
          g[bi] -= fx;
          g[bi + 1] -= fy;
          g[bj] += fx;
          g[bj + 1] += fy;
        }
      } else {
        f -= (lam * lam) / (2 * rho);
      }
      k += 1;
    }
  }
  return f;
}

function polishALM(pInit, n) {
  const dim = 3 * n;
  const p = new Float64Array(pInit);
  const numPairs = (n * (n - 1)) / 2;
  const lamWall = new Float64Array(4 * n);
  const lamPair = new Float64Array(numPairs);
  const lamMinR = new Float64Array(n);

  const g = new Float64Array(dim);
  const gNew = new Float64Array(dim);
  const pNew = new Float64Array(dim);
  const q = new Float64Array(dim);
  const dir = new Float64Array(dim);
  const alpha = new Float64Array(12);

  let rho = 500;
  let prevMaxViol = Infinity;

  for (let outer = 0; outer < 14; outer += 1) {
    const sHist = [];
    const yHist = [];
    const rhoHist = [];
    let f = evalALM(p, g, n, rho, lamWall, lamPair, lamMinR);

    for (let iter = 0; iter < 150; iter += 1) {
      let gNorm2 = 0;
      for (let i = 0; i < dim; i += 1) gNorm2 += g[i] * g[i];
      if (Math.sqrt(gNorm2) < (outer < 5 ? 1e-6 : 1e-8)) break;

      q.set(g);
      const kLen = sHist.length;
      for (let k = kLen - 1; k >= 0; k -= 1) {
        let dot = 0;
        const sk = sHist[k];
        const yk = yHist[k];
        for (let i = 0; i < dim; i += 1) dot += sk[i] * q[i];
        const a = rhoHist[k] * dot;
        alpha[k] = a;
        for (let i = 0; i < dim; i += 1) q[i] -= a * yk[i];
      }
      let gamma = 1.0;
      if (kLen > 0) {
        const sk = sHist[kLen - 1];
        const yk = yHist[kLen - 1];
        let sy = 0, yy = 0;
        for (let i = 0; i < dim; i += 1) { sy += sk[i] * yk[i]; yy += yk[i] * yk[i]; }
        if (yy > 1e-24 && sy > 0) gamma = sy / yy;
      }
      for (let i = 0; i < dim; i += 1) dir[i] = gamma * q[i];
      for (let k = 0; k < kLen; k += 1) {
        let dot = 0;
        const sk = sHist[k];
        const yk = yHist[k];
        for (let i = 0; i < dim; i += 1) dot += yk[i] * dir[i];
        const diff = alpha[k] - rhoHist[k] * dot;
        for (let i = 0; i < dim; i += 1) dir[i] += sk[i] * diff;
      }
      let dg = 0;
      for (let i = 0; i < dim; i += 1) { dir[i] = -dir[i]; dg += dir[i] * g[i]; }
      if (dg >= 0) {
        sHist.length = 0; yHist.length = 0; rhoHist.length = 0;
        for (let i = 0; i < dim; i += 1) dir[i] = -g[i];
        dg = -gNorm2;
      }

      let dMax = 0;
      for (let i = 0; i < dim; i += 1) { const ad = Math.abs(dir[i]); if (ad > dMax) dMax = ad; }
      let step = dMax > 0.1 ? 0.1 / dMax : 1.0;
      let accepted = false;
      for (let ls = 0; ls < 28; ls += 1) {
        for (let i = 0; i < dim; i += 1) pNew[i] = p[i] + step * dir[i];
        const fNew = evalALM(pNew, gNew, n, rho, lamWall, lamPair, lamMinR);
        if (Number.isFinite(fNew) && fNew <= f + 1e-4 * step * dg) {
          const s = new Float64Array(dim);
          const y = new Float64Array(dim);
          let sy = 0, ss = 0;
          for (let i = 0; i < dim; i += 1) {
            s[i] = pNew[i] - p[i];
            y[i] = gNew[i] - g[i];
            sy += s[i] * y[i];
            ss += s[i] * s[i];
          }
          p.set(pNew); g.set(gNew); f = fNew;
          if (sy > 1e-14 * ss && sy > 1e-22) {
            if (sHist.length >= 12) { sHist.shift(); yHist.shift(); rhoHist.shift(); }
            sHist.push(s); yHist.push(y); rhoHist.push(1 / sy);
          }
          accepted = true;
          break;
        }
        step *= 0.5;
      }
      if (!accepted) break;
    }

    let maxViol = 0;
    for (let i = 0; i < n; i += 1) {
      const bi = 3 * i;
      const xi = p[bi], yi = p[bi + 1], ri = p[bi + 2];
      const wi = 4 * i;
      const ws = [ri - xi, ri + xi - 1, ri - yi, ri + yi - 1];
      for (let w = 0; w < 4; w += 1) {
        if (ws[w] > maxViol) maxViol = ws[w];
        lamWall[wi + w] = Math.max(0, lamWall[wi + w] + rho * ws[w]);
      }
      const cr = 0.005 - ri;
      if (cr > maxViol) maxViol = cr;
      lamMinR[i] = Math.max(0, lamMinR[i] + rho * cr);
    }
    let k = 0;
    for (let i = 0; i < n; i += 1) {
      const bi = 3 * i;
      const xi = p[bi], yi = p[bi + 1], ri = p[bi + 2];
      for (let j = i + 1; j < n; j += 1) {
        const bj = 3 * j;
        const c = ri + p[bj + 2] - Math.hypot(xi - p[bj], yi - p[bj + 1]);
        if (c > maxViol) maxViol = c;
        lamPair[k] = Math.max(0, lamPair[k] + rho * c);
        k += 1;
      }
    }
    if (maxViol < 1e-10) break;
    rho = Math.min(1e8, maxViol > 0.25 * prevMaxViol ? rho * 3.5 : rho * 1.5);
    prevMaxViol = maxViol;
  }

  return p;
}

function scoreIfValid(circles, n) {
  if (circles.length !== n) return -1;
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const a = circles[i];
    if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(a.r) || a.r <= 0) return -1;
    if (a.x - a.r < -1e-9 || a.x + a.r > 1 + 1e-9 || a.y - a.r < -1e-9 || a.y + a.r > 1 + 1e-9) return -1;
    sum += a.r;
    for (let j = i + 1; j < n; j += 1) {
      const b = circles[j];
      if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - 1e-9) return -1;
    }
  }
  return sum;
}

function buildSeeds(n) {
  const seeds = [];
  let state = 202701;
  const rand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };

  // Classic 5x5 + 1 starts with jittered positions.
  if (n === 26) {
    for (const [gx, gy] of [
      [0.2, 0.2], [0.4, 0.4], [0.4, 0.2], [0.05, 0.05], [0.5, 0.05], [0.3, 0.5],
    ]) {
      const s = [];
      for (let row = 0; row < 5; row += 1) {
        for (let col = 0; col < 5; col += 1) {
          s.push({ x: (col + 0.5) / 5, y: (row + 0.5) / 5, r: 0.1 });
        }
      }
      s.push({ x: gx, y: gy, r: 0.04 });
      seeds.push(s);
    }
  }

  // Row-partitioned hex seeds (with slight perturbations).
  for (const rowCounts of [
    [5, 6, 5, 5, 5],
    [6, 5, 6, 5, 4],
    [5, 5, 6, 5, 5],
    [5, 4, 5, 4, 5, 3],
    [4, 5, 4, 5, 4, 4],
    [6, 5, 5, 5, 5],
    [5, 5, 5, 6, 5],
    [4, 5, 5, 5, 4, 3],
    [5, 6, 4, 6, 5],
  ]) {
    if (rowCounts.reduce((a, b) => a + b, 0) !== n) continue;
    const base = [];
    const rows = rowCounts.length;
    for (let i = 0; i < rows; i += 1) {
      const c = rowCounts[i];
      for (let j = 0; j < c; j += 1) {
        base.push({ x: (j + 0.5) / c, y: (i + 0.5) / rows, r: 0.095 });
      }
    }
    seeds.push(base);
    // Add 3 jittered copies of each structural layout.
    for (let j = 0; j < 3; j += 1) {
      seeds.push(base.map((c) => ({
        x: Math.min(0.95, Math.max(0.05, c.x + (rand() - 0.5) * 0.06)),
        y: Math.min(0.95, Math.max(0.05, c.y + (rand() - 0.5) * 0.06)),
        r: Math.max(0.04, c.r + (rand() - 0.5) * 0.04),
      })));
    }
  }

  // Diverse random starts with uniform and heterogeneous initial radii.
  for (let k = 0; k < 80; k += 1) {
    const mode = k % 4;
    const s = [];
    for (let i = 0; i < n; i += 1) {
      const rInit =
        mode === 0 ? 0.095 :
        mode === 1 ? 0.06 + 0.06 * rand() :
        mode === 2 ? 0.04 + 0.08 * rand() :
        0.10 + (rand() - 0.5) * 0.04;
      s.push({
        x: 0.06 + 0.88 * rand(),
        y: 0.06 + 0.88 * rand(),
        r: rInit,
      });
    }
    seeds.push(s);
  }

  return seeds;
}

export function packCircles(n = 26) {
  const t0 = performance.now();
  const seeds = buildSeeds(n);

  // Phase 1: Fast multi-start Adam exploration.
  const screened = [];
  for (const seed of seeds) {
    if (performance.now() - t0 > 2000) break;
    if (seed.length !== n) continue;
    const p = fastAdamRun(seed, n);
    const repaired = repairFast(p, n);
    const score = scoreIfValid(repaired, n);
    if (score > 0) screened.push({ p, score });
  }

  screened.sort((a, b) => b.score - a.score);

  let best = null;
  let bestSum = -1;
  if (screened.length > 0) {
    const initBest = finalizeWithLP(screened[0].p, n);
    const s0 = scoreIfValid(initBest, n);
    if (s0 > bestSum) { bestSum = s0; best = initBest; }
  }

  // Phase 2: Polish top candidates with ALM + L-BFGS + exact LP radius solve.
  const polishCount = Math.min(12, screened.length);
  for (let i = 0; i < polishCount; i += 1) {
    if (performance.now() - t0 > 3700) break;
    const pPolished = polishALM(screened[i].p, n);
    const cand = finalizeWithLP(pPolished, n);
    const score = scoreIfValid(cand, n);
    if (score > bestSum) {
      bestSum = score;
      best = cand;
    }
  }

  return best;
}
