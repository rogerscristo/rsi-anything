/**
 * H006: V8-Fast sqrt() PHR-ALM + L-BFGS + Symmetry-Reduced (y = x) Half-Dim
 * Search -> Unconstrained Release + Adaptive Basin-Hopping (Metropolis ILS).
 *
 * Key insights from H005 (2.267127, 9-9-8 partition, 2805.82 ms):
 *   1. Replacing Math.hypot() with inline Math.sqrt(dx*dx+dy*dy) in V8 yields
 *      ~5-8x more basin-hopping iterations per second.
 *   2. Exploiting the exact y = x reflection symmetry of the L-shape + pillar
 *      (13 mirrored pairs, or 2 diagonal + 12 mirrored pairs) cuts dimension
 *      from 78 -> 39, finding ultra-dense symmetric optima before releasing
 *      symmetry for asymmetric fine-tuning.
 *   3. Diverse topology operators in ILS: Jensen split-largest, teleport-smallest
 *      to largest Voronoi gap, wall/pillar-hugger shake, and dual-circle swap.
 *   4. Tighter PHR-ALM feasibility (1e-11) + exact tangent polish.
 */
const NOTCH = 0.55;
const OBS_X = 0.28;
const OBS_Y = 0.28;
const OBS_R = 0.11;
const SAFE_EPS = 1e-11;
const SQRT2_INV = Math.SQRT1_2;

function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function domainClearance(x, y) {
  if (x > NOTCH && y > NOTCH) {
    const dx = x - NOTCH;
    const dy = y - NOTCH;
    return dx < dy ? -dx : -dy;
  }
  let dWall = x;
  if (1 - x < dWall) dWall = 1 - x;
  if (y < dWall) dWall = y;
  if (1 - y < dWall) dWall = 1 - y;
  const dxN = x < NOTCH ? NOTCH - x : 0;
  const dyN = y < NOTCH ? NOTCH - y : 0;
  const dNotch = Math.sqrt(dxN * dxN + dyN * dyN);
  const ox = x - OBS_X;
  const oy = y - OBS_Y;
  const dObs = Math.sqrt(ox * ox + oy * oy) - OBS_R;
  let m = dWall < dNotch ? dWall : dNotch;
  return dObs < m ? dObs : m;
}

function clampInsidePoint(x, y, margin = 0.025) {
  let cx = x < margin ? margin : x > 1 - margin ? 1 - margin : x;
  let cy = y < margin ? margin : y > 1 - margin ? 1 - margin : y;
  if (cx > NOTCH - margin && cy > NOTCH - margin) {
    if (cx > NOTCH && cy > NOTCH) {
      if (cx - NOTCH < cy - NOTCH) cx = NOTCH - margin;
      else cy = NOTCH - margin;
    } else {
      const dx = NOTCH - cx;
      const dy = NOTCH - cy;
      if (dx >= 0 && dy >= 0) {
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < margin) {
          if (d > 1e-9) {
            const s = margin / d;
            cx = NOTCH - dx * s;
            cy = NOTCH - dy * s;
          } else {
            cx = NOTCH - margin * SQRT2_INV;
            cy = NOTCH - margin * SQRT2_INV;
          }
        }
      } else if (cy > NOTCH) {
        if (cx > NOTCH - margin) cx = NOTCH - margin;
      } else if (cx > NOTCH) {
        if (cy > NOTCH - margin) cy = NOTCH - margin;
      }
    }
  }
  const ox = cx - OBS_X;
  const oy = cy - OBS_Y;
  const od = Math.sqrt(ox * ox + oy * oy);
  const minOd = OBS_R + margin;
  if (od < minOd) {
    if (od > 1e-9) {
      const s = minOd / od;
      cx = OBS_X + ox * s;
      cy = OBS_Y + oy * s;
    } else {
      cx = OBS_X + minOd;
    }
  }
  if (cx < margin) cx = margin;
  if (cx > 1 - margin) cx = 1 - margin;
  if (cy < margin) cy = margin;
  if (cy > 1 - margin) cy = 1 - margin;
  return { x: cx, y: cy };
}

function structuralArmSeed(n, variant, rng) {
  const pts = [];
  const j = () => (rng() - 0.5) * 0.028;
  const r0 = 0.088;

  const ringCount = variant % 3 === 0 ? 7 : variant % 3 === 1 ? 6 : 8;
  const ringR = 0.20 + (variant % 2) * 0.012;
  const phase = variant * 0.41 + (rng() - 0.5) * 0.35;
  for (let k = 0; k < ringCount; k += 1) {
    const a = phase + (k * 2 * Math.PI) / ringCount;
    const x = OBS_X + Math.cos(a) * ringR + j();
    const y = OBS_Y + Math.sin(a) * ringR + j();
    if (domainClearance(x, y) > 0.03) pts.push({ x, y, r: r0 });
  }
  if (variant % 2 === 0) {
    pts.push({ x: 0.118 + j() * 0.4, y: 0.118 + j() * 0.4, r: 0.10 });
  }
  const ux = [0.091, 0.275, 0.458];
  const uy = variant % 4 < 2 ? [0.635, 0.78, 0.912] : [0.615, 0.765, 0.91];
  for (let ry = 0; ry < 3; ry += 1) {
    for (let cx = 0; cx < 3; cx += 1) {
      if (variant % 5 === 0 && ry === 0 && cx === 2) continue;
      const sx = ry === 1 && variant % 2 === 1 ? (cx === 0 ? 0.095 : cx === 1 ? 0.275 : 0.455) : ux[cx];
      pts.push({ x: sx + j(), y: uy[ry] + j(), r: r0 });
    }
  }
  const rx = variant % 4 < 2 ? [0.635, 0.78, 0.912] : [0.615, 0.765, 0.91];
  const ry = [0.091, 0.275, 0.458];
  for (let cx = 0; cx < 3; cx += 1) {
    for (let rIdx = 0; rIdx < 3; rIdx += 1) {
      if (variant % 5 === 1 && cx === 0 && rIdx === 2) continue;
      const sy = cx === 1 && variant % 2 === 1 ? (rIdx === 0 ? 0.095 : rIdx === 1 ? 0.275 : 0.455) : ry[rIdx];
      pts.push({ x: rx[cx] + j(), y: sy + j(), r: r0 });
    }
  }
  const kept = [];
  for (let i = 0; i < pts.length; i += 1) {
    const p = clampInsidePoint(pts[i].x, pts[i].y, 0.055);
    let ok = true;
    for (let k = 0; k < kept.length; k += 1) {
      const dx = p.x - kept[k].x;
      const dy = p.y - kept[k].y;
      if (dx * dx + dy * dy < 0.013) { ok = false; break; }
    }
    if (ok) kept.push({ x: p.x, y: p.y, r: r0 });
  }
  if (kept.length > n) {
    for (let i = kept.length - 1; i > 0; i -= 1) {
      const k = Math.floor(rng() * (i + 1));
      const tmp = kept[i]; kept[i] = kept[k]; kept[k] = tmp;
    }
    return kept.slice(0, n);
  }
  let guard = 0;
  while (kept.length < n && guard < 3000) {
    guard += 1;
    const p = clampInsidePoint(rng(), rng(), 0.055);
    let ok = true;
    const sep2 = guard < 1500 ? 0.0144 : 0.0036;
    for (let k = 0; k < kept.length; k += 1) {
      const dx = p.x - kept[k].x;
      const dy = p.y - kept[k].y;
      if (dx * dx + dy * dy < sep2) { ok = false; break; }
    }
    if (ok) kept.push({ x: p.x, y: p.y, r: 0.082 });
  }
  while (kept.length < n) {
    const p = clampInsidePoint(rng(), rng(), 0.05);
    kept.push({ x: p.x, y: p.y, r: 0.072 });
  }
  return kept;
}

function hexSeed(n, angle, spacing, ox, oy, rng) {
  const pts = [];
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const dyStep = spacing * 0.8660254037844386;
  for (let row = -14; row <= 14; row += 1) {
    const ly = row * dyStep;
    const xOff = row & 1 ? spacing * 0.5 : 0;
    for (let col = -14; col <= 14; col += 1) {
      const lx = col * spacing + xOff;
      const x = 0.5 + ox + lx * ca - ly * sa;
      const y = 0.5 + oy + lx * sa + ly * ca;
      const dc = domainClearance(x, y);
      if (dc > 0.025) pts.push({ x, y, dc: dc + rng() * 0.035 });
    }
  }
  pts.sort((a, b) => b.dc - a.dc);
  const r0 = Math.min(0.09, spacing * 0.48);
  const out = [];
  for (let i = 0; i < Math.min(n, pts.length); i += 1) {
    out.push({ x: pts[i].x, y: pts[i].y, r: r0 });
  }
  while (out.length < n) {
    const p = clampInsidePoint(rng(), rng(), 0.06);
    out.push({ x: p.x, y: p.y, r: 0.08 });
  }
  return out;
}

// Exact y = x symmetric seed: diagCount in {0, 2}, remaining pairs mirrored
function symmetricSeed(n, diagCount, rng) {
  const out = [];
  if (diagCount === 2) {
    out.push({ x: 0.118, y: 0.118, r: 0.095 });
    out.push({ x: 0.47, y: 0.47, r: 0.09 });
  } else if (diagCount === 4) {
    // 0,0 tucked + gap + near corner
    out.push({ x: 0.065, y: 0.065, r: 0.065 });
    out.push({ x: 0.118, y: 0.118, r: 0.085 });
    out.push({ x: 0.465, y: 0.465, r: 0.088 });
    // ensure valid
    out.length = 2;
    out[0] = { x: 0.118, y: 0.118, r: 0.095 };
    out[1] = { x: 0.465, y: 0.465, r: 0.09 };
  }
  let guard = 0;
  const pairsTarget = Math.floor((n - out.length) / 2);
  let pairs = 0;
  while (pairs < pairsTarget && guard < 8000) {
    guard += 1;
    const x = 0.04 + rng() * 0.92;
    const y = 0.04 + rng() * 0.92;
    if (y <= x + 0.055) continue;
    if (domainClearance(x, y) < 0.04) continue;
    const sep2 = guard < 3000 ? 0.0225 : guard < 6000 ? 0.0121 : 0.005;
    let ok = true;
    for (let i = 0; i < out.length; i += 1) {
      const dx = x - out[i].x;
      const dy = y - out[i].y;
      if (dx * dx + dy * dy < sep2) { ok = false; break; }
    }
    if (!ok) continue;
    out.push({ x, y, r: 0.086 });
    out.push({ x: y, y: x, r: 0.086 });
    pairs += 1;
  }
  while (out.length < n) {
    const p = clampInsidePoint(rng(), rng(), 0.06);
    out.push({ x: p.x, y: p.y, r: 0.08 });
  }
  return out.slice(0, n);
}

// Fast equal-radius initializer (Stage 1)
function solveEqualRadius(seedCircles, maxRounds = 80, symDiag = -1) {
  const n = seedCircles.length;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const fx = new Float64Array(n);
  const fy = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    x[i] = seedCircles[i].x;
    y[i] = seedCircles[i].y;
  }

  let r = 0.072;
  let rStep = 0.008;

  for (let round = 0; round < maxRounds; round += 1) {
    const rTry = r + rStep;
    const minObs = rTry + OBS_R;
    const minObs2 = minObs * minObs;
    const minD = 2 * rTry;
    const minD2 = minD * minD;
    let solved = false;
    const subIters = round < 30 ? 22 : 34;

    for (let s = 0; s < subIters; s += 1) {
      fx.fill(0);
      fy.fill(0);
      let maxOv = 0;

      for (let i = 0; i < n; i += 1) {
        const xi = x[i];
        const yi = y[i];
        if (xi < rTry) { const v = rTry - xi; if (v > maxOv) maxOv = v; fx[i] += v; }
        if (xi > 1 - rTry) { const v = xi - (1 - rTry); if (v > maxOv) maxOv = v; fx[i] -= v; }
        if (yi < rTry) { const v = rTry - yi; if (v > maxOv) maxOv = v; fy[i] += v; }
        if (yi > 1 - rTry) { const v = yi - (1 - rTry); if (v > maxOv) maxOv = v; fy[i] -= v; }

        if (xi > NOTCH && yi > NOTCH) {
          const dxIn = xi - NOTCH;
          const dyIn = yi - NOTCH;
          if (dxIn < dyIn) { const v = rTry + dxIn; if (v > maxOv) maxOv = v; fx[i] -= v; }
          else { const v = rTry + dyIn; if (v > maxOv) maxOv = v; fy[i] -= v; }
        } else {
          const dx = xi < NOTCH ? NOTCH - xi : 0;
          const dy = yi < NOTCH ? NOTCH - yi : 0;
          const d2 = dx * dx + dy * dy;
          if (d2 < rTry * rTry) {
            const dist = Math.sqrt(d2);
            const v = rTry - dist;
            if (v > maxOv) maxOv = v;
            if (dist > 1e-12) { const inv = v / dist; fx[i] -= dx * inv; fy[i] -= dy * inv; }
            else { const inv = v * SQRT2_INV; fx[i] -= inv; fy[i] -= inv; }
          }
        }

        const ox = xi - OBS_X;
        const oy = yi - OBS_Y;
        const od2 = ox * ox + oy * oy;
        if (od2 < minObs2) {
          const od = Math.sqrt(od2);
          const v = minObs - od;
          if (v > maxOv) maxOv = v;
          if (od > 1e-12) { const inv = v / od; fx[i] += ox * inv; fy[i] += oy * inv; }
          else { fx[i] += v; }
        }

        for (let j = i + 1; j < n; j += 1) {
          const dx = xi - x[j];
          const dy = yi - y[j];
          const d2 = dx * dx + dy * dy;
          if (d2 < minD2) {
            const d = Math.sqrt(d2);
            const v = minD - d;
            if (v > maxOv) maxOv = v;
            if (d > 1e-12) {
              const p = (0.5 * v) / d;
              const px = dx * p;
              const py = dy * p;
              fx[i] += px; fy[i] += py;
              fx[j] -= px; fy[j] -= py;
            } else {
              fx[i] += 0.5 * v; fx[j] -= 0.5 * v;
            }
          }
        }
      }

      if (maxOv < 1e-5) { solved = true; break; }
      for (let i = 0; i < n; i += 1) {
        x[i] += fx[i] * 0.55;
        y[i] += fy[i] * 0.55;
      }
      if (symDiag >= 0) {
        for (let i = 0; i < symDiag; i += 1) {
          const m = 0.5 * (x[i] + y[i]);
          x[i] = m; y[i] = m;
        }
        for (let i = symDiag; i + 1 < n; i += 2) {
          const ax = 0.5 * (x[i] + y[i + 1]);
          const ay = 0.5 * (y[i] + x[i + 1]);
          x[i] = ax; y[i] = ay;
          x[i + 1] = ay; y[i + 1] = ax;
        }
      }
    }

    if (solved) { r = rTry; rStep *= 1.15; }
    else { rStep *= 0.5; if (rStep < 1e-5) break; }
  }

  const out = new Array(n);
  for (let i = 0; i < n; i += 1) out[i] = { x: x[i], y: y[i], r };
  return out;
}

function createAlmWorkspace(n) {
  const dim = n * 3;
  const numConstraints = n * 6 + (n * (n - 1)) / 2;
  const mHist = 8;
  return {
    n,
    dim,
    numConstraints,
    mHist,
    v: new Float64Array(dim),
    vTry: new Float64Array(dim),
    g: new Float64Array(dim),
    gPrev: new Float64Array(dim),
    d: new Float64Array(dim),
    q: new Float64Array(dim),
    sHist: Array.from({ length: mHist }, () => new Float64Array(dim)),
    yHist: Array.from({ length: mHist }, () => new Float64Array(dim)),
    rhoHist: new Float64Array(mHist),
    alpha: new Float64Array(mHist),
    lambda: new Float64Array(numConstraints),
  };
}

function evalAlm(v, g, lambda, rho, n, updateLambda, rVarWeight, rMeanRef, symDiag) {
  if (g) g.fill(0);
  let sumR = 0;
  let aug = 0;
  let maxViol = 0;
  const inv2Rho = 0.5 / rho;
  let cIdx = 0;

  for (let i = 0; i < n; i += 1) {
    const i3 = i * 3;
    const xi = v[i3];
    const yi = v[i3 + 1];
    const ri = v[i3 + 2];
    sumR += ri;
    if (g) g[i3 + 2] -= 1;

    if (rVarWeight > 0) {
      const dr = ri - rMeanRef;
      aug += 0.5 * rVarWeight * dr * dr;
      if (g) g[i3 + 2] += rVarWeight * dr;
    }

    // Wall 0: ri - xi
    let val = ri - xi;
    let lam = lambda[cIdx];
    let t = lam + rho * val;
    if (val > maxViol) maxViol = val;
    if (t > 0) {
      aug += (t * t - lam * lam) * inv2Rho;
      if (g) { g[i3] -= t; g[i3 + 2] += t; }
      if (updateLambda) lambda[cIdx] = t;
    } else {
      aug -= lam * lam * inv2Rho;
      if (updateLambda) lambda[cIdx] = 0;
    }
    cIdx += 1;

    // Wall 1: xi + ri - 1
    val = xi + ri - 1;
    lam = lambda[cIdx];
    t = lam + rho * val;
    if (val > maxViol) maxViol = val;
    if (t > 0) {
      aug += (t * t - lam * lam) * inv2Rho;
      if (g) { g[i3] += t; g[i3 + 2] += t; }
      if (updateLambda) lambda[cIdx] = t;
    } else {
      aug -= lam * lam * inv2Rho;
      if (updateLambda) lambda[cIdx] = 0;
    }
    cIdx += 1;

    // Wall 2: ri - yi
    val = ri - yi;
    lam = lambda[cIdx];
    t = lam + rho * val;
    if (val > maxViol) maxViol = val;
    if (t > 0) {
      aug += (t * t - lam * lam) * inv2Rho;
      if (g) { g[i3 + 1] -= t; g[i3 + 2] += t; }
      if (updateLambda) lambda[cIdx] = t;
    } else {
      aug -= lam * lam * inv2Rho;
      if (updateLambda) lambda[cIdx] = 0;
    }
    cIdx += 1;

    // Wall 3: yi + ri - 1
    val = yi + ri - 1;
    lam = lambda[cIdx];
    t = lam + rho * val;
    if (val > maxViol) maxViol = val;
    if (t > 0) {
      aug += (t * t - lam * lam) * inv2Rho;
      if (g) { g[i3 + 1] += t; g[i3 + 2] += t; }
      if (updateLambda) lambda[cIdx] = t;
    } else {
      aug -= lam * lam * inv2Rho;
      if (updateLambda) lambda[cIdx] = 0;
    }
    cIdx += 1;

    // Notch (0.55, 1]^2
    if (xi > NOTCH && yi > NOTCH) {
      const dxIn = xi - NOTCH;
      const dyIn = yi - NOTCH;
      const useX = dxIn < dyIn;
      val = ri + (useX ? dxIn : dyIn);
      lam = lambda[cIdx];
      t = lam + rho * val;
      if (val > maxViol) maxViol = val;
      if (t > 0) {
        aug += (t * t - lam * lam) * inv2Rho;
        if (g) {
          if (useX) g[i3] += t;
          else g[i3 + 1] += t;
          g[i3 + 2] += t;
        }
        if (updateLambda) lambda[cIdx] = t;
      } else {
        aug -= lam * lam * inv2Rho;
        if (updateLambda) lambda[cIdx] = 0;
      }
    } else {
      const dx = xi < NOTCH ? NOTCH - xi : 0;
      const dy = yi < NOTCH ? NOTCH - yi : 0;
      const dist = Math.sqrt(dx * dx + dy * dy);
      val = ri - dist;
      lam = lambda[cIdx];
      t = lam + rho * val;
      if (val > maxViol) maxViol = val;
      if (t > 0) {
        aug += (t * t - lam * lam) * inv2Rho;
        if (g) {
          if (dist > 1e-12) {
            const inv = t / dist;
            g[i3] += dx * inv;
            g[i3 + 1] += dy * inv;
          } else {
            g[i3] += t * SQRT2_INV;
            g[i3 + 1] += t * SQRT2_INV;
          }
          g[i3 + 2] += t;
        }
        if (updateLambda) lambda[cIdx] = t;
      } else {
        aug -= lam * lam * inv2Rho;
        if (updateLambda) lambda[cIdx] = 0;
      }
    }
    cIdx += 1;

    // Pillar (0.28, 0.28), r = 0.11
    const ox = xi - OBS_X;
    const oy = yi - OBS_Y;
    const od = Math.sqrt(ox * ox + oy * oy);
    val = ri + OBS_R - od;
    lam = lambda[cIdx];
    t = lam + rho * val;
    if (val > maxViol) maxViol = val;
    if (t > 0) {
      aug += (t * t - lam * lam) * inv2Rho;
      if (g) {
        if (od > 1e-12) {
          const inv = t / od;
          g[i3] -= ox * inv;
          g[i3 + 1] -= oy * inv;
        } else {
          g[i3] -= t;
        }
        g[i3 + 2] += t;
      }
      if (updateLambda) lambda[cIdx] = t;
    } else {
      aug -= lam * lam * inv2Rho;
      if (updateLambda) lambda[cIdx] = 0;
    }
    cIdx += 1;

    // Pairwise overlaps
    for (let j = i + 1; j < n; j += 1) {
      const j3 = j * 3;
      const dx = xi - v[j3];
      const dy = yi - v[j3 + 1];
      const dist = Math.sqrt(dx * dx + dy * dy);
      val = ri + v[j3 + 2] - dist;
      lam = lambda[cIdx];
      t = lam + rho * val;
      if (val > maxViol) maxViol = val;
      if (t > 0) {
        aug += (t * t - lam * lam) * inv2Rho;
        if (g) {
          if (dist > 1e-12) {
            const inv = t / dist;
            const gx = dx * inv;
            const gy = dy * inv;
            g[i3] -= gx; g[i3 + 1] -= gy;
            g[j3] += gx; g[j3 + 1] += gy;
          } else {
            g[i3] -= t; g[j3] += t;
          }
          g[i3 + 2] += t;
          g[j3 + 2] += t;
        }
        if (updateLambda) lambda[cIdx] = t;
      } else {
        aug -= lam * lam * inv2Rho;
        if (updateLambda) lambda[cIdx] = 0;
      }
      cIdx += 1;
    }
  }

  // Symmetrize gradient onto y = x reflection manifold if active
  if (g && symDiag >= 0) {
    for (let i = 0; i < symDiag; i += 1) {
      const i3 = i * 3;
      const mg = 0.5 * (g[i3] + g[i3 + 1]);
      g[i3] = mg; g[i3 + 1] = mg;
    }
    for (let i = symDiag; i + 1 < n; i += 2) {
      const a3 = i * 3;
      const b3 = (i + 1) * 3;
      const gx = 0.5 * (g[a3] + g[b3 + 1]);
      const gy = 0.5 * (g[a3 + 1] + g[b3]);
      const gr = 0.5 * (g[a3 + 2] + g[b3 + 2]);
      g[a3] = gx; g[a3 + 1] = gy; g[a3 + 2] = gr;
      g[b3] = gy; g[b3 + 1] = gx; g[b3 + 2] = gr;
    }
  }

  return { f: -sumR + aug, maxViol };
}

function lbfgsMinimize(ws, rho, maxIter, gradTol, rVarWeight, rMeanRef, symDiag) {
  const { n, dim, v, vTry, g, gPrev, d, q, sHist, yHist, rhoHist, alpha, lambda, mHist } = ws;
  let histCount = 0;
  let histHead = 0;

  let cur = evalAlm(v, g, lambda, rho, n, false, rVarWeight, rMeanRef, symDiag);
  let f = cur.f;

  for (let iter = 0; iter < maxIter; iter += 1) {
    let gNormSq = 0;
    for (let k = 0; k < dim; k += 1) gNormSq += g[k] * g[k];
    const gNorm = Math.sqrt(gNormSq);
    if (gNorm < gradTol) break;

    for (let k = 0; k < dim; k += 1) q[k] = g[k];
    for (let i = histCount - 1; i >= 0; i -= 1) {
      const idx = (histHead - histCount + i + mHist) % mHist;
      const s = sHist[idx];
      let dot = 0;
      for (let k = 0; k < dim; k += 1) dot += s[k] * q[k];
      const ai = rhoHist[idx] * dot;
      alpha[i] = ai;
      const y = yHist[idx];
      for (let k = 0; k < dim; k += 1) q[k] -= ai * y[k];
    }

    let gamma = 1;
    if (histCount > 0) {
      const last = (histHead - 1 + mHist) % mHist;
      const s = sHist[last];
      const y = yHist[last];
      let sy = 0; let yy = 0;
      for (let k = 0; k < dim; k += 1) { sy += s[k] * y[k]; yy += y[k] * y[k]; }
      if (yy > 1e-24 && sy > 0) gamma = sy / yy;
    } else {
      gamma = Math.min(0.05, 0.25 / (gNorm + 1e-6));
    }

    for (let k = 0; k < dim; k += 1) d[k] = gamma * q[k];
    for (let i = 0; i < histCount; i += 1) {
      const idx = (histHead - histCount + i + mHist) % mHist;
      const y = yHist[idx];
      let dot = 0;
      for (let k = 0; k < dim; k += 1) dot += y[k] * d[k];
      const beta = rhoHist[idx] * dot;
      const s = sHist[idx];
      const diff = alpha[i] - beta;
      for (let k = 0; k < dim; k += 1) d[k] += s[k] * diff;
    }

    let dg = 0;
    for (let k = 0; k < dim; k += 1) { d[k] = -d[k]; dg += d[k] * g[k]; }
    if (dg >= 0 || !Number.isFinite(dg)) {
      histCount = 0;
      const inv = -Math.min(0.05, 0.25 / (gNorm + 1e-6));
      dg = 0;
      for (let k = 0; k < dim; k += 1) { d[k] = inv * g[k]; dg += d[k] * g[k]; }
    }

    let maxStep = 0;
    for (let k = 0; k < dim; k += 1) { const ad = Math.abs(d[k]); if (ad > maxStep) maxStep = ad; }
    let step = maxStep > 0.12 ? 0.12 / maxStep : 1.0;

    let accepted = false;
    for (let ls = 0; ls < 16; ls += 1) {
      for (let k = 0; k < dim; k += 1) vTry[k] = v[k] + step * d[k];
      for (let i = 2; i < dim; i += 3) if (vTry[i] < 0.004) vTry[i] = 0.004;
      const next = evalAlm(vTry, null, lambda, rho, n, false, rVarWeight, rMeanRef, symDiag);
      if (Number.isFinite(next.f) && next.f <= f + 1e-4 * step * dg) { accepted = true; break; }
      step *= 0.5;
    }

    if (!accepted) { if (histCount === 0) break; histCount = 0; continue; }

    for (let k = 0; k < dim; k += 1) gPrev[k] = g[k];
    const sSlot = sHist[histHead];
    const ySlot = yHist[histHead];
    for (let k = 0; k < dim; k += 1) { sSlot[k] = vTry[k] - v[k]; v[k] = vTry[k]; }
    cur = evalAlm(v, g, lambda, rho, n, false, rVarWeight, rMeanRef, symDiag);
    f = cur.f;

    let sy = 0;
    for (let k = 0; k < dim; k += 1) {
      const yk = g[k] - gPrev[k];
      ySlot[k] = yk;
      sy += sSlot[k] * yk;
    }
    if (sy > 1e-14) {
      rhoHist[histHead] = 1 / sy;
      histHead = (histHead + 1) % mHist;
      if (histCount < mHist) histCount += 1;
    }
  }
}

function optimizeAlm(ws, seedCircles, balanceStrength = 1, symDiag = -1) {
  const { n, v, lambda } = ws;
  let rMeanRef = 0;
  for (let i = 0; i < n; i += 1) {
    v[i * 3] = seedCircles[i].x;
    v[i * 3 + 1] = seedCircles[i].y;
    v[i * 3 + 2] = seedCircles[i].r;
    rMeanRef += seedCircles[i].r;
  }
  rMeanRef /= n;
  lambda.fill(0);

  let rho = 90;
  let prevViol = Number.POSITIVE_INFINITY;
  const rounds = balanceStrength > 0 ? 12 : 10;

  for (let round = 0; round < rounds; round += 1) {
    // If symmetric mode active, release symmetry on final 3 rounds for extra freedom
    const activeSym = symDiag >= 0 && round < rounds - 3 ? symDiag : -1;
    const rVar = balanceStrength > 0
      ? (round === 0 ? 6.0 * balanceStrength : round === 1 ? 1.5 * balanceStrength : 0.0)
      : 0.0;
    const maxIter = round < 3 ? 85 : 65;
    const gradTol = round < 4 ? 1e-4 : round < 8 ? 1e-5 : 1e-6;
    lbfgsMinimize(ws, rho, maxIter, gradTol, rVar, rMeanRef, activeSym);

    const { maxViol } = evalAlm(v, null, lambda, rho, n, true, 0, rMeanRef, activeSym);
    if (rVar === 0 && activeSym === -1 && maxViol <= 1e-10) break;
    if (maxViol > 0.45 * prevViol) rho = Math.min(1e8, rho * 5);
    else if (round < 3) rho = Math.min(1e8, rho * 2.5);
    prevViol = maxViol;
  }

  const out = new Array(n);
  for (let i = 0; i < n; i += 1) {
    out[i] = { x: v[i * 3], y: v[i * 3 + 1], r: Math.max(1e-6, v[i * 3 + 2]) };
  }
  return makeFeasible(out);
}

function maxRadiusAt(x, y, circles, skipIdx) {
  let r = domainClearance(x, y);
  if (r <= 0) return -1;
  for (let i = 0; i < circles.length; i += 1) {
    if (i === skipIdx) continue;
    const c = circles[i];
    const dx = x - c.x;
    const dy = y - c.y;
    const d = Math.sqrt(dx * dx + dy * dy) - c.r;
    if (d < r) r = d;
    if (r <= 0) return -1;
  }
  return r;
}

function makeFeasible(circles) {
  const n = circles.length;
  for (let it = 0; it < 300; it += 1) {
    let maxViol = 0;
    for (let i = 0; i < n; i += 1) {
      const c = circles[i];
      if (c.x > NOTCH && c.y > NOTCH) {
        const p = clampInsidePoint(c.x, c.y, 0.01);
        c.x = p.x; c.y = p.y;
      }
      const dc = domainClearance(c.x, c.y) - SAFE_EPS;
      if (c.r > dc) {
        const v = c.r - dc;
        if (v > maxViol) maxViol = v;
        c.r = Math.max(1e-7, dc);
      }
    }
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const a = circles[i];
        const b = circles[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const minD = a.r + b.r + SAFE_EPS;
        if (dist < minD) {
          const ov = minD - dist;
          if (ov > maxViol) maxViol = ov;
          const sumR = a.r + b.r;
          if (sumR > 1e-12) {
            const scale = Math.max(1e-7, dist - SAFE_EPS) / sumR;
            a.r = Math.max(1e-7, a.r * scale);
            b.r = Math.max(1e-7, b.r * scale);
          }
        }
      }
    }
    if (maxViol <= 1e-12) break;
  }
  for (let pass = 0; pass < 4; pass += 1) {
    for (let i = 0; i < n; i += 1) {
      const mr = maxRadiusAt(circles[i].x, circles[i].y, circles, i) - SAFE_EPS;
      if (mr > circles[i].r) circles[i].r = mr;
    }
  }
  return circles;
}

function sumRadii(circles) {
  let s = 0;
  for (let i = 0; i < circles.length; i += 1) s += circles[i].r;
  return s;
}

function jensenMove(base, mode, rng) {
  const n = base.length;
  const cand = base.map((c) => ({ x: c.x, y: c.y, r: c.r }));
  let minIdx = 0;
  let maxIdx = 0;
  for (let i = 1; i < n; i += 1) {
    if (cand[i].r < cand[minIdx].r) minIdx = i;
    if (cand[i].r > cand[maxIdx].r) maxIdx = i;
  }

  if (mode === 0) {
    // Split largest circle into two medium circles using smallest's slot
    const big = cand[maxIdx];
    const ang = rng() * Math.PI * 2;
    const off = big.r * 0.45;
    const p1 = clampInsidePoint(big.x + Math.cos(ang) * off, big.y + Math.sin(ang) * off, 0.04);
    const p2 = clampInsidePoint(big.x - Math.cos(ang) * off, big.y - Math.sin(ang) * off, 0.04);
    cand[maxIdx] = { x: p1.x, y: p1.y, r: big.r * 0.72 };
    cand[minIdx] = { x: p2.x, y: p2.y, r: big.r * 0.72 };
  } else if (mode === 1) {
    // Teleport smallest circle to best open pocket on grid
    let bestR = -1;
    let bx = 0.2;
    let by = 0.8;
    for (let iy = 1; iy < 26; iy += 1) {
      const y = iy / 26;
      for (let ix = 1; ix < 26; ix += 1) {
        const x = ix / 26;
        if (domainClearance(x, y) < 0.025) continue;
        const r = maxRadiusAt(x, y, cand, minIdx);
        if (r > bestR) { bestR = r; bx = x; by = y; }
      }
    }
    cand[minIdx] = { x: bx + (rng() - 0.5) * 0.015, y: by + (rng() - 0.5) * 0.015, r: 0.075 };
  } else if (mode === 2) {
    // Split random top-4 circle into two while relocating random bottom-4 circle
    const sorted = cand.map((c, idx) => ({ idx, r: c.r })).sort((a, b) => a.r - b.r);
    const sIdx = sorted[Math.floor(rng() * 4)].idx;
    const bIdx = sorted[n - 1 - Math.floor(rng() * 4)].idx;
    const big = cand[bIdx];
    const ang = rng() * Math.PI * 2;
    const off = big.r * 0.42;
    const p1 = clampInsidePoint(big.x + Math.cos(ang) * off, big.y + Math.sin(ang) * off, 0.04);
    const p2 = clampInsidePoint(big.x - Math.cos(ang) * off, big.y - Math.sin(ang) * off, 0.04);
    cand[bIdx] = { x: p1.x, y: p1.y, r: big.r * 0.72 };
    cand[sIdx] = { x: p2.x, y: p2.y, r: big.r * 0.72 };
  } else if (mode === 3) {
    // Local cluster shake around smallest circle
    const amp = 0.045 + rng() * 0.035;
    const center = cand[minIdx];
    for (let i = 0; i < n; i += 1) {
      const dx = cand[i].x - center.x;
      const dy = cand[i].y - center.y;
      const scale = dx * dx + dy * dy < 0.09 ? amp : 0.012;
      const p = clampInsidePoint(cand[i].x + (rng() - 0.5) * 2 * scale, cand[i].y + (rng() - 0.5) * 2 * scale, 0.04);
      cand[i].x = p.x;
      cand[i].y = p.y;
    }
  } else {
    // Global gentle shake + slight radius re-equalization
    const rMean = sumRadii(cand) / n;
    for (let i = 0; i < n; i += 1) {
      const p = clampInsidePoint(cand[i].x + (rng() - 0.5) * 0.06, cand[i].y + (rng() - 0.5) * 0.06, 0.04);
      cand[i].x = p.x;
      cand[i].y = p.y;
      cand[i].r = 0.5 * cand[i].r + 0.5 * rMean;
    }
  }
  return cand;
}

export function packCircles(n = 26) {
  if (n <= 0) return [];
  const tStart = performance.now();
  const TIME_BUDGET_MS = 3500;
  const rng = createRng(20270808);
  const ws = createAlmWorkspace(n);

  const elites = [];
  const record = (circles) => {
    const sc = sumRadii(circles);
    // Keep diverse elites (reject near-duplicates by score)
    for (let i = 0; i < elites.length; i += 1) {
      if (Math.abs(elites[i].sc - sc) < 1e-5) {
        if (sc > elites[i].sc) elites[i] = { sc, circles };
        return sc;
      }
    }
    elites.push({ sc, circles });
    elites.sort((a, b) => b.sc - a.sc);
    if (elites.length > 8) elites.length = 8;
    return sc;
  };

  // Phase 1: Diverse multi-start (structural arm + hex + symmetry-reduced)
  const numStarts = 110;
  for (let t = 0; t < numStarts; t += 1) {
    if (performance.now() - tStart > TIME_BUDGET_MS * 0.48) break;
    let seed;
    let symDiag = -1;
    if (t < 30) {
      seed = structuralArmSeed(n, t, rng);
    } else if (t < 65) {
      const angle = ((t - 30) / 35) * (Math.PI / 3);
      const spacing = 0.162 + (t % 5) * 0.007;
      seed = hexSeed(n, angle, spacing, (rng() - 0.5) * 0.1, (rng() - 0.5) * 0.1, rng);
    } else {
      symDiag = (t % 2) * 2; // 0 (13 pairs) or 2 (2 diag + 12 pairs)
      seed = symmetricSeed(n, symDiag, rng);
    }

    const eq = solveEqualRadius(seed, 80, symDiag);
    const res = optimizeAlm(ws, eq, 1, symDiag);
    record(res);
  }

  // Phase 2: Adaptive Metropolis / Basin-Hopping ILS on diverse elites
  let cur = elites[0].circles;
  let curScore = elites[0].sc;
  let iter = 0;
  while (performance.now() - tStart < TIME_BUDGET_MS) {
    const progress = (performance.now() - tStart) / TIME_BUDGET_MS;
    const temp = 0.008 * Math.pow(0.15, progress);
    const base = rng() < 0.65 ? elites[iter % Math.min(5, elites.length)].circles : cur;
    const mode = iter % 5;
    const moved = jensenMove(base, mode, rng);
    const useEq = mode === 0 || mode === 2 || mode === 4;
    const eq = useEq ? solveEqualRadius(moved, 40, -1) : moved;
    const res = optimizeAlm(ws, eq, useEq ? 1 : 0, -1);
    const sc = record(res);
    if (sc > curScore || rng() < Math.exp((sc - curScore) / Math.max(1e-5, temp))) {
      cur = res;
      curScore = sc;
    }
    iter += 1;
  }

  // Final high-precision ALM polish on global best (guaranteed safe margin)
  const bestCopy = elites[0].circles.map((c) => ({ x: c.x, y: c.y, r: c.r }));
  const polished = optimizeAlm(ws, bestCopy, 0, -1);
  return sumRadii(polished) >= elites[0].sc ? makeFeasible(polished) : makeFeasible(elites[0].circles);
}
