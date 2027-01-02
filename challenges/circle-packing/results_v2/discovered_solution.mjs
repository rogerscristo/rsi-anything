/**
 * H011: Sparse J*J^T assembly + Cholesky LL^T SPD solver in Active-Set polish,
 * preserving the exact H009 ALM inner-iteration schedule (160/220/300) so the
 * r6=1, yWarp=+0.06 trajectory stays in the 2.635983079 basin.
 *
 * @param {number} [n=26]
 * @returns {Array<{ x: number, y: number, r: number }>}
 */

class AlmWorkspace {
  constructor(n, maxM = 14) {
    this.n = n;
    this.dim = 3 * n;
    this.maxM = maxM;
    this.pairCount = (n * (n - 1)) >> 1;

    this.v = new Float64Array(this.dim);
    this.vNew = new Float64Array(this.dim);
    this.g = new Float64Array(this.dim);
    this.gNew = new Float64Array(this.dim);
    this.d = new Float64Array(this.dim);
    this.q = new Float64Array(this.dim);
    this.alpha = new Float64Array(maxM);

    this.sBuf = new Float64Array(maxM * this.dim);
    this.yBuf = new Float64Array(maxM * this.dim);
    this.rhoBuf = new Float64Array(maxM);

    this.lamWall = new Float64Array(4 * n);
    this.lamPair = new Float64Array(this.pairCount);
    this.lamRmin = new Float64Array(n);
  }

  evalObjGrad(vec, grad, rho, rMin) {
    const { n, lamWall, lamPair, lamRmin } = this;
    grad.fill(0);
    let obj = 0;
    const inv2Rho = 0.5 / rho;

    for (let i = 0; i < n; i += 1) {
      const idx = 3 * i;
      const x = vec[idx];
      const y = vec[idx + 1];
      const r = vec[idx + 2];
      obj -= r;
      grad[idx + 2] -= 1;

      const wBase = 4 * i;
      let l = lamWall[wBase];
      let t = l + rho * (r - x);
      if (t > 0) {
        obj += (t * t - l * l) * inv2Rho;
        grad[idx] -= t;
        grad[idx + 2] += t;
      } else if (l !== 0) {
        obj -= l * l * inv2Rho;
      }

      l = lamWall[wBase + 1];
      t = l + rho * (x + r - 1);
      if (t > 0) {
        obj += (t * t - l * l) * inv2Rho;
        grad[idx] += t;
        grad[idx + 2] += t;
      } else if (l !== 0) {
        obj -= l * l * inv2Rho;
      }

      l = lamWall[wBase + 2];
      t = l + rho * (r - y);
      if (t > 0) {
        obj += (t * t - l * l) * inv2Rho;
        grad[idx + 1] -= t;
        grad[idx + 2] += t;
      } else if (l !== 0) {
        obj -= l * l * inv2Rho;
      }

      l = lamWall[wBase + 3];
      t = l + rho * (y + r - 1);
      if (t > 0) {
        obj += (t * t - l * l) * inv2Rho;
        grad[idx + 1] += t;
        grad[idx + 2] += t;
      } else if (l !== 0) {
        obj -= l * l * inv2Rho;
      }

      l = lamRmin[i];
      t = l + rho * (rMin - r);
      if (t > 0) {
        obj += (t * t - l * l) * inv2Rho;
        grad[idx + 2] -= t;
      } else if (l !== 0) {
        obj -= l * l * inv2Rho;
      }
    }

    let p = 0;
    for (let i = 0; i < n; i += 1) {
      const i3 = 3 * i;
      const xi = vec[i3];
      const yi = vec[i3 + 1];
      const ri = vec[i3 + 2];
      for (let j = i + 1; j < n; j += 1, p += 1) {
        const j3 = 3 * j;
        const dx = xi - vec[j3];
        const dy = yi - vec[j3 + 1];
        const dist = Math.sqrt(dx * dx + dy * dy + 1e-22);
        const lp = lamPair[p];
        const tp = lp + rho * (ri + vec[j3 + 2] - dist);
        if (tp > 0) {
          obj += (tp * tp - lp * lp) * inv2Rho;
          const invD = tp / dist;
          const gx = invD * dx;
          const gy = invD * dy;
          grad[i3] -= gx;
          grad[i3 + 1] -= gy;
          grad[i3 + 2] += tp;
          grad[j3] += gx;
          grad[j3 + 1] += gy;
          grad[j3 + 2] += tp;
        } else if (lp !== 0) {
          obj -= lp * lp * inv2Rho;
        }
      }
    }
    return obj;
  }

  lbfgs(rho, maxIter, gradTol, rMin, m) {
    const { dim, v, vNew, g, gNew, d, q, alpha, sBuf, yBuf, rhoBuf } = this;
    let head = 0;
    let count = 0;

    let f = this.evalObjGrad(v, g, rho, rMin);
    for (let iter = 0; iter < maxIter; iter += 1) {
      let gInf = 0;
      for (let i = 0; i < dim; i += 1) {
        const ag = Math.abs(g[i]);
        if (ag > gInf) gInf = ag;
      }
      if (gInf < gradTol) break;

      q.set(g);
      for (let k = 0; k < count; k += 1) {
        const slot = (head - 1 - k + m) % m;
        const base = slot * dim;
        let dot = 0;
        for (let i = 0; i < dim; i += 1) dot += sBuf[base + i] * q[i];
        const ak = rhoBuf[slot] * dot;
        alpha[k] = ak;
        for (let i = 0; i < dim; i += 1) q[i] -= ak * yBuf[base + i];
      }

      let gamma = 1;
      if (count > 0) {
        const slot = (head - 1 + m) % m;
        const base = slot * dim;
        let sy = 0;
        let yy = 0;
        for (let i = 0; i < dim; i += 1) {
          const si = sBuf[base + i];
          const yi = yBuf[base + i];
          sy += si * yi;
          yy += yi * yi;
        }
        if (yy > 1e-28 && sy > 0) gamma = sy / yy;
      } else {
        gamma = Math.min(1, 0.25 / Math.max(gInf, 1e-8));
      }

      for (let i = 0; i < dim; i += 1) d[i] = -gamma * q[i];

      for (let k = count - 1; k >= 0; k -= 1) {
        const slot = (head - 1 - k + m) % m;
        const base = slot * dim;
        let dot = 0;
        for (let i = 0; i < dim; i += 1) dot += yBuf[base + i] * d[i];
        const beta = rhoBuf[slot] * dot;
        const diff = alpha[k] - beta;
        for (let i = 0; i < dim; i += 1) d[i] += sBuf[base + i] * diff;
      }

      let dg = 0;
      for (let i = 0; i < dim; i += 1) dg += d[i] * g[i];
      if (dg >= 0 || !Number.isFinite(dg)) {
        count = 0;
        head = 0;
        const invNorm = Math.min(1, 0.1 / Math.max(gInf, 1e-8));
        for (let i = 0; i < dim; i += 1) d[i] = -invNorm * g[i];
        dg = 0;
        for (let i = 0; i < dim; i += 1) dg += d[i] * g[i];
      }

      let step = 1.0;
      let accepted = false;
      let fNew = f;
      for (let ls = 0; ls < 18; ls += 1) {
        for (let i = 0; i < dim; i += 1) vNew[i] = v[i] + step * d[i];
        fNew = this.evalObjGrad(vNew, gNew, rho, rMin);
        if (Number.isFinite(fNew) && fNew <= f + 1e-4 * step * dg) {
          accepted = true;
          break;
        }
        step *= 0.5;
      }
      if (!accepted) break;

      const base = head * dim;
      let sy = 0;
      for (let i = 0; i < dim; i += 1) {
        const si = vNew[i] - v[i];
        const yi = gNew[i] - g[i];
        sBuf[base + i] = si;
        yBuf[base + i] = yi;
        sy += si * yi;
        v[i] = vNew[i];
        g[i] = gNew[i];
      }
      f = fNew;
      if (sy > 1e-24) {
        rhoBuf[head] = 1 / sy;
        head = (head + 1) % m;
        if (count < m) count += 1;
      }
    }
  }

  solve(seedCircles, outerSteps = 12, rhoInit = 30) {
    const { n, v, lamWall, lamPair, lamRmin } = this;
    for (let i = 0; i < n; i += 1) {
      const idx = 3 * i;
      v[idx] = seedCircles[i].x;
      v[idx + 1] = seedCircles[i].y;
      v[idx + 2] = seedCircles[i].r;
    }
    lamWall.fill(0);
    lamPair.fill(0);
    lamRmin.fill(0);

    const rMin = 1e-3;
    const m = this.maxM;
    const rhoMax = 1e10;
    let rho = rhoInit;
    let prevViol = Infinity;

    for (let outer = 0; outer < outerSteps; outer += 1) {
      const innerIter = outer < 4 ? 160 : outer < 10 ? 220 : 300;
      const gradTol = Math.max(1e-10, 1e-3 * Math.pow(0.22, outer));
      this.lbfgs(rho, innerIter, gradTol, rMin, m);

      let maxViol = 0;
      for (let i = 0; i < n; i += 1) {
        const idx = 3 * i;
        const x = v[idx];
        const y = v[idx + 1];
        const r = v[idx + 2];
        const wBase = 4 * i;
        const g0 = r - x;
        const g1 = x + r - 1;
        const g2 = r - y;
        const g3 = y + r - 1;
        if (g0 > maxViol) maxViol = g0;
        if (g1 > maxViol) maxViol = g1;
        if (g2 > maxViol) maxViol = g2;
        if (g3 > maxViol) maxViol = g3;
        let t;
        t = lamWall[wBase] + rho * g0; lamWall[wBase] = t > 0 ? t : 0;
        t = lamWall[wBase + 1] + rho * g1; lamWall[wBase + 1] = t > 0 ? t : 0;
        t = lamWall[wBase + 2] + rho * g2; lamWall[wBase + 2] = t > 0 ? t : 0;
        t = lamWall[wBase + 3] + rho * g3; lamWall[wBase + 3] = t > 0 ? t : 0;

        const gr = rMin - r;
        if (gr > maxViol) maxViol = gr;
        t = lamRmin[i] + rho * gr; lamRmin[i] = t > 0 ? t : 0;
      }

      let p = 0;
      for (let i = 0; i < n; i += 1) {
        const i3 = 3 * i;
        const xi = v[i3];
        const yi = v[i3 + 1];
        const ri = v[i3 + 2];
        for (let j = i + 1; j < n; j += 1, p += 1) {
          const j3 = 3 * j;
          const dx = xi - v[j3];
          const dy = yi - v[j3 + 1];
          const dist = Math.sqrt(dx * dx + dy * dy);
          const gp = ri + v[j3 + 2] - dist;
          if (gp > maxViol) maxViol = gp;
          const t = lamPair[p] + rho * gp;
          lamPair[p] = t > 0 ? t : 0;
        }
      }

      if (maxViol < 1e-12) break;
      rho = Math.min(rhoMax, maxViol > 0.3 * prevViol ? rho * 4.0 : rho * 1.8);
      prevViol = maxViol;
    }

    const out = new Float64Array(this.dim);
    out.set(v);
    return out;
  }
}

function solveCholesky(A, b, m, L, y) {
  // Factor A = L L^T where A is symmetric positive definite (m x m flat)
  for (let i = 0; i < m; i += 1) {
    const iOff = i * m;
    for (let j = 0; j <= i; j += 1) {
      const jOff = j * m;
      let sum = A[iOff + j];
      for (let k = 0; k < j; k += 1) sum -= L[iOff + k] * L[jOff + k];
      if (i === j) {
        L[iOff + j] = sum > 1e-15 ? Math.sqrt(sum) : 1e-7;
      } else {
        L[iOff + j] = sum / L[jOff + j];
      }
    }
  }
  // Forward solve L y = b
  for (let i = 0; i < m; i += 1) {
    const iOff = i * m;
    let sum = b[i];
    for (let k = 0; k < i; k += 1) sum -= L[iOff + k] * y[k];
    y[i] = sum / L[iOff + i];
  }
  // Backward solve L^T x = y (store x in b)
  for (let i = m - 1; i >= 0; i -= 1) {
    let sum = y[i];
    for (let k = i + 1; k < m; k += 1) sum -= L[k * m + i] * b[k];
    b[i] = sum / L[i * m + i];
  }
}

function maxViolationOf(n, v) {
  let maxV = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const i3 = 3 * i;
    const x = v[i3];
    const y = v[i3 + 1];
    const r = v[i3 + 2];
    let w;
    w = r - x; if (w > maxV) maxV = w;
    w = x + r - 1; if (w > maxV) maxV = w;
    w = r - y; if (w > maxV) maxV = w;
    w = y + r - 1; if (w > maxV) maxV = w;
    for (let j = i + 1; j < n; j += 1) {
      const j3 = 3 * j;
      const dx = x - v[j3];
      const dy = y - v[j3 + 1];
      const rs = r + v[j3 + 2];
      // Fast reject before sqrt when clearly separated
      const d2 = dx * dx + dy * dy;
      if (d2 < (rs + 0.01) * (rs + 0.01)) {
        const gp = rs - Math.sqrt(d2);
        if (gp > maxV) maxV = gp;
      }
    }
  }
  return maxV;
}

class PolishWorkspace {
  constructor(n) {
    this.n = n;
    this.dim = 3 * n;
    this.maxM = 3 * n + 20;
    // Sparse row representation: up to 2 indices/values for walls, 6 for pairs
    // Store nx, ny for each pair constraint and constraint values
    this.nx = new Float64Array(this.maxM);
    this.ny = new Float64Array(this.maxM);
    this.cVal = new Float64Array(this.maxM);

    // Sparse normal-matrix assembly helper: incident constraint list per circle
    this.A = new Float64Array(this.maxM * this.maxM);
    this.L = new Float64Array(this.maxM * this.maxM);
    this.yTmp = new Float64Array(this.maxM);
    this.rhs = new Float64Array(this.maxM);
    this.d = new Float64Array(this.dim);
    this.trial = new Float64Array(this.dim);
    this.proj = new Float64Array(this.dim);

    // Dense sparse-built J only over each row's 2 or 6 entries via incident lists
    this.head = new Int32Array(n);
    this.nextA = new Int32Array(this.maxM);
    this.nextB = new Int32Array(this.maxM);
    this.colA = new Float64Array(this.maxM * 3); // [dx, dy, dr] for circle i
    this.colB = new Float64Array(this.maxM * 3); // [dx, dy, dr] for circle j
    this.rowI = new Int32Array(this.maxM);
    this.rowJ = new Int32Array(this.maxM);
  }

  evalSparseJacobianAndJJT(v, active, needJJT) {
    const { n, A, cVal, colA, colB, rowI, rowJ } = this;
    const m = active.length;
    for (let k = 0; k < m; k += 1) {
      const con = active[k];
      const k3 = 3 * k;
      const i = con.i;
      const i3 = 3 * i;
      rowI[k] = i;
      if (con.type === 0) {
        colA[k3] = -1; colA[k3 + 1] = 0; colA[k3 + 2] = 1;
        rowJ[k] = -1;
        cVal[k] = v[i3 + 2] - v[i3];
      } else if (con.type === 1) {
        colA[k3] = 1; colA[k3 + 1] = 0; colA[k3 + 2] = 1;
        rowJ[k] = -1;
        cVal[k] = v[i3] + v[i3 + 2] - 1;
      } else if (con.type === 2) {
        colA[k3] = 0; colA[k3 + 1] = -1; colA[k3 + 2] = 1;
        rowJ[k] = -1;
        cVal[k] = v[i3 + 2] - v[i3 + 1];
      } else if (con.type === 3) {
        colA[k3] = 0; colA[k3 + 1] = 1; colA[k3 + 2] = 1;
        rowJ[k] = -1;
        cVal[k] = v[i3 + 1] + v[i3 + 2] - 1;
      } else {
        const j = con.j;
        const j3 = 3 * j;
        const dx = v[i3] - v[j3];
        const dy = v[i3 + 1] - v[j3 + 1];
        const d = Math.sqrt(dx * dx + dy * dy + 1e-24);
        const invD = 1 / d;
        const ux = dx * invD;
        const uy = dy * invD;
        colA[k3] = -ux; colA[k3 + 1] = -uy; colA[k3 + 2] = 1;
        colB[k3] = ux; colB[k3 + 1] = uy; colB[k3 + 2] = 1;
        rowJ[k] = j;
        cVal[k] = v[i3 + 2] + v[j3 + 2] - d;
      }
    }

    if (!needJJT) return;

    // Zero upper/lower triangle of m x m matrix A
    for (let r = 0; r < m; r += 1) {
      const rOff = r * m;
      for (let c = 0; c <= r; c += 1) A[rOff + c] = 0;
    }

    // Sparse O(m * degree) J J^T assembly using circle incidence
    for (let r = 0; r < m; r += 1) {
      const r3 = 3 * r;
      const ri = rowI[r];
      const rj = rowJ[r];
      const rax = colA[r3];
      const ray = colA[r3 + 1];
      const rar = colA[r3 + 2];
      const rbx = rj >= 0 ? colB[r3] : 0;
      const rby = rj >= 0 ? colB[r3 + 1] : 0;
      const rbr = rj >= 0 ? colB[r3 + 2] : 0;
      const rOff = r * m;

      // Diagonal entry: ||J_r||^2 = 2 (wall) or 4 (pair) + regularization
      A[rOff + r] = (rj >= 0 ? 4 : 2) + 1e-11;

      for (let c = 0; c < r; c += 1) {
        const ci = rowI[c];
        const cj = rowJ[c];
        // Fast skip if rows share no circles
        if (ci !== ri && ci !== rj && (cj < 0 || (cj !== ri && cj !== rj))) continue;
        const c3 = 3 * c;
        let dot = 0;
        if (ci === ri) {
          dot += rax * colA[c3] + ray * colA[c3 + 1] + rar * colA[c3 + 2];
        } else if (ci === rj) {
          dot += rbx * colA[c3] + rby * colA[c3 + 1] + rbr * colA[c3 + 2];
        }
        if (cj >= 0) {
          if (cj === ri) {
            dot += rax * colB[c3] + ray * colB[c3 + 1] + rar * colB[c3 + 2];
          } else if (cj === rj) {
            dot += rbx * colB[c3] + rby * colB[c3 + 1] + rbr * colB[c3 + 2];
          }
        }
        A[rOff + c] = dot;
      }
    }
  }

  polish(vInit, maxSteps = 80) {
    const { n, dim, A, L, yTmp, cVal, rhs, d, trial, proj, colA, colB, rowI, rowJ } = this;
    const v = new Float64Array(vInit);
    const active = [];
    const keySet = new Set();
    const addActive = (type, i, j = -1) => {
      const key = type * 10000 + i * 100 + (j + 1);
      if (!keySet.has(key) && active.length < this.maxM) {
        keySet.add(key);
        active.push({ type, i, j, key });
      }
    };
    const scanActive = (tol) => {
      for (let i = 0; i < n; i += 1) {
        const i3 = 3 * i;
        const x = v[i3];
        const y = v[i3 + 1];
        const r = v[i3 + 2];
        if (r - x >= -tol) addActive(0, i);
        if (x + r - 1 >= -tol) addActive(1, i);
        if (r - y >= -tol) addActive(2, i);
        if (y + r - 1 >= -tol) addActive(3, i);
        for (let j = i + 1; j < n; j += 1) {
          const j3 = 3 * j;
          const dx = x - v[j3];
          const dy = y - v[j3 + 1];
          const rs = r + v[j3 + 2];
          const d2 = dx * dx + dy * dy;
          if (d2 < (rs + tol + 0.005) * (rs + tol + 0.005)) {
            if (rs - Math.sqrt(d2) >= -tol) addActive(4, i, j);
          }
        }
      }
    };

    scanActive(1e-5);

    const newtonProject = (target) => {
      const m = active.length;
      if (m === 0) return true;
      proj.set(target);
      for (let it = 0; it < 5; it += 1) {
        this.evalSparseJacobianAndJJT(proj, active, true);
        let maxC = 0;
        for (let k = 0; k < m; k += 1) {
          const ac = Math.abs(cVal[k]);
          if (ac > maxC) maxC = ac;
        }
        if (maxC < 1e-11) {
          target.set(proj);
          return true;
        }
        for (let k = 0; k < m; k += 1) rhs[k] = -cVal[k];
        solveCholesky(A, rhs, m, L, yTmp);
        for (let k = 0; k < m; k += 1) {
          const yk = rhs[k];
          const k3 = 3 * k;
          const i3 = 3 * rowI[k];
          proj[i3] += colA[k3] * yk;
          proj[i3 + 1] += colA[k3 + 1] * yk;
          proj[i3 + 2] += colA[k3 + 2] * yk;
          const j = rowJ[k];
          if (j >= 0) {
            const j3 = 3 * j;
            proj[j3] += colB[k3] * yk;
            proj[j3 + 1] += colB[k3 + 1] * yk;
            proj[j3 + 2] += colB[k3 + 2] * yk;
          }
        }
      }
      this.evalSparseJacobianAndJJT(proj, active, false);
      let maxC = 0;
      for (let k = 0; k < m; k += 1) {
        const ac = Math.abs(cVal[k]);
        if (ac > maxC) maxC = ac;
      }
      if (maxC < 1e-9) {
        target.set(proj);
        return true;
      }
      return false;
    };

    let curSum = 0;
    for (let i = 0; i < n; i += 1) curSum += v[3 * i + 2];

    for (let step = 0; step < maxSteps; step += 1) {
      const m = active.length;
      if (m === 0) break;
      this.evalSparseJacobianAndJJT(v, active, true);
      // rhs = -J g where g = [0, 0, -1, ...], so -J_r g = colA_r + colB_r
      for (let r = 0; r < m; r += 1) {
        rhs[r] = rowJ[r] >= 0 ? 2 : 1;
      }
      solveCholesky(A, rhs, m, L, yTmp);

      // d = -(g + J^T lam)
      d.fill(0);
      for (let i = 0; i < n; i += 1) d[3 * i + 2] = 1;
      for (let r = 0; r < m; r += 1) {
        const lr = rhs[r];
        const r3 = 3 * r;
        const i3 = 3 * rowI[r];
        d[i3] -= lr * colA[r3];
        d[i3 + 1] -= lr * colA[r3 + 1];
        d[i3 + 2] -= lr * colA[r3 + 2];
        const j = rowJ[r];
        if (j >= 0) {
          const j3 = 3 * j;
          d[j3] -= lr * colB[r3];
          d[j3 + 1] -= lr * colB[r3 + 1];
          d[j3 + 2] -= lr * colB[r3 + 2];
        }
      }

      let dNorm = 0;
      for (let k = 0; k < dim; k += 1) dNorm += d[k] * d[k];
      dNorm = Math.sqrt(dNorm);

      if (dNorm < 1e-8) {
        let minIdx = -1;
        let minLam = -1e-6;
        for (let r = 0; r < m; r += 1) {
          if (rhs[r] < minLam) {
            minLam = rhs[r];
            minIdx = r;
          }
        }
        if (minIdx >= 0) {
          keySet.delete(active[minIdx].key);
          active.splice(minIdx, 1);
          continue;
        }
        break;
      }

      let alpha = Math.min(0.05, 0.008 / Math.max(dNorm, 1e-6));
      let moved = false;
      for (let ls = 0; ls < 24; ls += 1) {
        for (let k = 0; k < dim; k += 1) trial[k] = v[k] + alpha * d[k];
        if (newtonProject(trial)) {
          const mv = maxViolationOf(n, trial);
          let ns = 0;
          for (let i = 0; i < n; i += 1) ns += trial[3 * i + 2];
          if (mv < 1e-9 && ns > curSum + 1e-11) {
            v.set(trial);
            curSum = ns;
            moved = true;
            scanActive(1e-7);
            break;
          }
        }
        alpha *= 0.5;
      }
      if (!moved) {
        const before = active.length;
        scanActive(5e-6);
        if (active.length === before) break;
      }
    }

    const out = new Array(n);
    for (let i = 0; i < n; i += 1) {
      out[i] = {
        x: v[3 * i],
        y: v[3 * i + 1],
        r: Math.max(1e-6, v[3 * i + 2]),
      };
    }
    enforceStrictFeasibility(out);
    return out;
  }
}

function enforceStrictFeasibility(circles) {
  const n = circles.length;
  for (let i = 0; i < n; i += 1) {
    const c = circles[i];
    c.x = Math.min(Math.max(c.x, 1e-6), 1 - 1e-6);
    c.y = Math.min(Math.max(c.y, 1e-6), 1 - 1e-6);
    const w = Math.min(c.x, 1 - c.x, c.y, 1 - c.y);
    if (c.r > w) c.r = w;
  }
  let minFactor = 1;
  for (let i = 0; i < n; i += 1) {
    const a = circles[i];
    for (let j = i + 1; j < n; j += 1) {
      const b = circles[j];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const sum = a.r + b.r;
      if (sum > d) {
        const f = d / sum;
        if (f < minFactor) minFactor = f;
      }
    }
  }
  if (minFactor < 1) {
    const safeFactor = Math.max(1e-6, minFactor - 1e-11);
    for (let i = 0; i < n; i += 1) {
      circles[i].r *= safeFactor;
    }
  }
  for (let i = 0; i < n; i += 1) {
    const c = circles[i];
    c.r = Math.min(c.r, Math.min(c.x, 1 - c.x, c.y, 1 - c.y));
  }
}

function makeWarpedRadialSeed(counts, yWarp) {
  const rows = counts.length;
  const circles = [];
  for (let r = 0; r < rows; r += 1) {
    const cnt = counts[r];
    const dx = 1 / cnt;
    const baseY = (r + 0.5) / rows;
    const y = Math.min(0.95, Math.max(0.05, baseY + yWarp * Math.sin(Math.PI * baseY)));
    for (let c = 0; c < cnt; c += 1) {
      const x = (c + 0.5) * dx;
      const rad = 0.11 - 0.03 * Math.hypot(x - 0.5, y - 0.5);
      circles.push({ x, y, r: rad });
    }
  }
  return circles;
}

function makeGenericSeed(n) {
  const rows = Math.max(2, Math.round(Math.sqrt(n)));
  const q = Math.floor(n / rows);
  const rem = n % rows;
  const counts = Array(rows).fill(q);
  for (let i = 0; i < rem; i += 1) counts[(i + 1) % rows] += 1;
  return makeWarpedRadialSeed(counts, 0.04);
}

function scoreOf(circles) {
  let s = 0;
  for (let i = 0; i < circles.length; i += 1) s += circles[i].r;
  return s;
}

export function packCircles(n = 26) {
  const almWs = new AlmWorkspace(n, 14);
  const polWs = new PolishWorkspace(n);
  const seeds = [];
  if (n === 26) {
    for (const row6 of [1, 2]) {
      const counts = [5, 5, 5, 5, 5];
      counts[row6] = 6;
      for (const yWarp of [-0.06, 0.0, 0.06]) {
        seeds.push(makeWarpedRadialSeed(counts, yWarp));
      }
    }
  } else {
    seeds.push(makeGenericSeed(n));
  }

  let best = null;
  let bestSum = -1;
  for (let i = 0; i < seeds.length; i += 1) {
    const vSol = almWs.solve(seeds[i], 12, 30);
    const polished = polWs.polish(vSol, 80);
    const s = scoreOf(polished);
    if (s > bestSum) {
      bestSum = s;
      best = polished;
    }
  }
  return best;
}
