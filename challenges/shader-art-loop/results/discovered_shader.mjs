/**
 * H007: Analytical box-filter anti-aliased synthwave canyon sunset —
 * eliminates sub-pixel dashing on receding perspective lines, keeps crisp neon
 * silhouette rims, fiery sliced sunset disc with volumetric rays, shimmering
 * ocean reflection ripples, cross-glint twinkling stars, and dramatic framing.
 */
const TWO_PI = Math.PI * 2;
const HORIZON_Y = 0.50;
const ASPECT = 160 / 120; // 4/3

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function fract(x) {
  return x - Math.floor(x);
}

function hash21(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function ridgeHeight(x, valleyWidth, amp, seed) {
  const ax = Math.abs(x);
  const valley = smoothstep(valleyWidth * 0.28, valleyWidth * 1.52, ax);
  const u = x * 1.88 + seed;
  const h1 = 1 - Math.abs(Math.sin(u * 1.85));
  const h2 = 1 - Math.abs(Math.sin(u * 3.7 - seed * 1.1 + 0.5));
  const h3 = 1 - Math.abs(Math.sin(u * 7.4 + seed * 0.4 + 1.2));
  const peak = h1 * h1 * 0.56 + h2 * 0.30 + h3 * 0.14;
  return amp * valley * (0.14 + 0.86 * peak);
}

function starLayer(px, py, scale, threshold, phaseT) {
  if (py < 0.08) return 0;
  const sx = px * scale;
  const sy = py * scale;
  const ix = Math.floor(sx);
  const iy = Math.floor(sy);
  const fx = sx - ix - 0.5;
  const fy = sy - iy - 0.5;
  const rnd = hash21(ix, iy);
  if (rnd <= threshold) return 0;

  const ox = (hash21(ix + 11.3, iy + 7.1) - 0.5) * 0.58;
  const oy = (hash21(ix + 3.7, iy + 19.4) - 0.5) * 0.58;
  const dx = fx - ox;
  const dy = fy - oy;
  const d2 = dx * dx + dy * dy;

  const phase = hash21(ix + 5.0, iy + 2.0) * TWO_PI;
  const twinkle = 0.74 + 0.26 * Math.sin(phaseT + phase);
  const core = Math.exp(-d2 * 92.0);
  const glint =
    rnd > threshold + (1 - threshold) * 0.62
      ? Math.exp(-(Math.abs(dx) * 18.0 + Math.abs(dy) * 3.2)) * 0.38 +
        Math.exp(-(Math.abs(dy) * 18.0 + Math.abs(dx) * 3.2)) * 0.38
      : 0;
  return (core + glint) * twinkle * smoothstep(0.08, 0.26, py);
}

// Analytical anti-aliased periodic grid line (coverage-conserving box filter)
function filteredGridLine(coord, halfWidth, footprint) {
  const f = Math.abs(fract(coord + 0.5) - 0.5);
  const aa = Math.max(0.028, footprint * 1.15);
  const w = halfWidth + footprint * 0.5;
  const raw = 1 - smoothstep(w - aa * 0.25, w + aa, f);
  // Conserve energy when fading out sub-pixel lines into smooth mist
  const densityFade = 1 - smoothstep(0.18, 0.55, footprint);
  return raw * densityFade;
}

function toneMapChannel(x) {
  const v = x > 0 ? x : 0;
  return clamp01((v / (1 + v * 0.14)) * 1.12);
}

export function shadePixel(u, v, t) {
  const px = (u - 0.5) * ASPECT;
  const py = HORIZON_Y - v;
  const phaseT = TWO_PI * t;
  const phase2T = phaseT * 2.0;

  let r = 0;
  let g = 0;
  let b = 0;

  if (py >= 0) {
    const skyT = clamp01(py / HORIZON_Y);
    const lowBand = smoothstep(0.0, 0.28, skyT);
    const highBand = smoothstep(0.20, 0.78, skyT);

    // Velvet midnight-indigo zenith -> electric violet -> warm rose-magenta horizon
    r = mix(0.72, 0.14, lowBand);
    g = mix(0.11, 0.022, lowBand);
    b = mix(0.45, 0.30, lowBand);

    r = mix(r, 0.009, highBand);
    g = mix(g, 0.008, highBand);
    b = mix(b, 0.068, highBand);

    // Drifting aurora nebula ribbons
    const neb = Math.sin(px * 2.2 - phaseT + Math.sin(py * 10.0) * 0.85) * 0.5 + 0.5;
    const neb2 = Math.sin(px * 3.4 + phaseT + py * 8.0) * 0.5 + 0.5;
    const nebMask =
      smoothstep(0.32, 0.86, neb * 0.65 + neb2 * 0.35) *
      smoothstep(0.12, 0.24, py) *
      (1 - smoothstep(0.35, 0.50, py));
    r += nebMask * 0.10;
    g += nebMask * 0.024;
    b += nebMask * 0.23;

    // Twin starfield layers with subtle diamond glints
    const s1 = starLayer(px, py, 20.0, 0.88, phaseT);
    const s2 = starLayer(px + 0.37, py + 0.19, 32.0, 0.91, phaseT);
    r += s1 * 0.96 + s2 * 0.84;
    g += s1 * 0.98 + s2 * 0.70;
    b += s1 * 1.20 + s2 * 1.10;

    // Hero sun & radial volumetric sunset rays
    const sunCy = 0.185;
    const sunR = 0.232;
    const dx = px;
    const dy = py - sunCy;
    const dist = Math.sqrt(dx * dx + dy * dy);

    const ang = Math.atan2(dy, dx);
    const rayWave = Math.sin(ang * 9.0) * 0.5 + 0.5;
    const rayFalloff =
      Math.exp(-Math.max(0, dist - sunR * 0.72) * 2.9) *
      smoothstep(0.0, 0.18, py) *
      (1 - smoothstep(0.0, 0.02, sunR - dist));
    const rays = rayWave * rayWave * rayFalloff * 0.22;
    r += rays * 1.08;
    g += rays * 0.36;
    b += rays * 0.54;

    // Tight incandescent corona + soft magenta outer glow
    const corona = Math.exp(-Math.max(0, dist - sunR * 0.95) * 7.2);
    const haze = Math.exp(-Math.max(0, dist - sunR * 0.55) * 3.0);
    r += corona * 0.74 + haze * 0.22;
    g += corona * 0.22 + haze * 0.045;
    b += corona * 0.34 + haze * 0.18;

    // Crisp sliced retro sunset disc
    if (dist < sunR + 0.01) {
      const edge = 1 - smoothstep(sunR - 0.006, sunR + 0.005, dist);
      const sunV = clamp01((py - (sunCy - sunR)) / (2 * sunR));

      const sr = mix(1.06, 1.26, sunV);
      const sg = mix(0.12, 1.14, Math.pow(sunV, 0.84));
      const sb = mix(0.42, 0.26, Math.pow(sunV, 0.65));

      let mask = 1;
      if (sunV < 0.65) {
        const stripePhase = fract(sunV * 7.0 - t * 2.0);
        const gapWidth = mix(0.54, 0.09, smoothstep(0.0, 0.65, sunV));
        mask = smoothstep(gapWidth - 0.032, gapWidth + 0.042, stripePhase);
      }

      const disc = edge * mask;
      r = mix(r, sr, disc);
      g = mix(g, sg, disc);
      b = mix(b, sb, disc);
    }

    // Horizon sunset glow peeking between mountain peaks
    const hGlow = Math.exp(-py * 21.0) * (0.65 + 0.35 * Math.exp(-px * px * 5.0));
    r += hGlow * 0.58;
    g += hGlow * 0.13;
    b += hGlow * 0.42;

    // Far magenta-rimmed mountain range
    const farH = ridgeHeight(px, 0.16, 0.22, 0.65);
    if (py < farH + 0.014) {
      const fill = 1 - smoothstep(farH - 0.003, farH + 0.003, py);
      const rim = Math.exp(-Math.abs(py - farH) * 165.0);
      r = mix(r, 0.048, fill * 0.95) + rim * 0.86;
      g = mix(g, 0.010, fill * 0.95) + rim * 0.18;
      b = mix(b, 0.175, fill * 0.95) + rim * 0.76;
    }

    // Near hero mountain ridge with cyan/magenta split rim-light & dark synth facets
    const nearH = ridgeHeight(px * 1.15, 0.24, 0.21, 2.35);
    if (py < nearH + 0.016) {
      const fill = 1 - smoothstep(nearH - 0.003, nearH + 0.003, py);
      const rim = Math.exp(-Math.abs(py - nearH) * 190.0);
      const ridgeCrest = Math.exp(-Math.abs(Math.sin(px * 19.0 + py * 24.0)) * 12.0) * 0.20;
      const baseR = 0.012 + ridgeCrest * 0.48;
      const baseG = 0.007 + ridgeCrest * 0.11;
      const baseB = 0.054 + ridgeCrest * 0.80;
      const sunSide = Math.exp(-px * px * 5.0);
      r = mix(r, baseR, fill) + rim * mix(0.14, 1.04, sunSide);
      g = mix(g, baseG, fill) + rim * mix(0.94, 0.36, sunSide);
      b = mix(b, baseB, fill) + rim * mix(1.10, 0.78, sunSide);
    }
  } else {
    // Razor-smooth filtered perspective neon grid + shimmering ocean reflections
    const absPy = -py;
    const depth = 1.0 / (absPy + 0.025);

    const zScale = 0.72;
    const xScale = 0.86;
    const gx = px * depth * xScale;
    const gz = depth * zScale - t * 2.0;

    // Conservative pixel footprint in grid units (accounts for diagonal slope on gx!)
    const fpX = xScale * depth * (ASPECT / 160 + Math.abs(px) * depth * (1 / 120));
    const fpZ = zScale * (1 / 120) * depth * depth;
    const horizonMist = Math.exp(-absPy * 8.6);
    const horizonSoft = smoothstep(0.012, 0.088, absPy);

    // Glossy midnight-ocean base with subtle traveling wave crests
    const swell = Math.sin(gz * TWO_PI) * 0.5 + 0.5;
    r = mix(0.008, 0.16, horizonMist) + swell * 0.014 * (1 - horizonMist);
    g = mix(0.016, 0.045, horizonMist) + swell * 0.030 * (1 - horizonMist);
    b = mix(0.068, 0.30, horizonMist) + swell * 0.065 * (1 - horizonMist);

    const lineX = filteredGridLine(gx, 0.024, fpX) * horizonSoft;
    const lineZ = filteredGridLine(gz, 0.024, fpZ) * horizonSoft;

    const fx = Math.abs(fract(gx + 0.5) - 0.5);
    const fz = Math.abs(fract(gz + 0.5) - 0.5);
    const glowX = Math.exp(-fx * 18.0) * (1 - smoothstep(0.08, 0.38, fpX)) * horizonSoft;
    const glowZ = Math.exp(-fz * 16.0) * (1 - smoothstep(0.08, 0.38, fpZ)) * horizonSoft;

    // Electric cyan foreground -> neon violet-magenta into the misty horizon
    const gridBlend = clamp01(horizonMist * 1.4 + Math.abs(px) * 0.24);
    const gr = mix(0.06, 0.98, gridBlend);
    const gg = mix(0.94, 0.18, gridBlend);
    const gb = mix(1.00, 0.88, gridBlend);

    const botFade = smoothstep(0.0, 0.09, 1 - v);
    const gridVis = mix(0.70, 1.0, botFade);

    const core = Math.max(lineX, lineZ);
    const halo = Math.max(glowX, glowZ) * 0.32;

    r += (core * 1.02 + halo) * gr * gridVis;
    g += (core * 1.02 + halo) * gg * gridVis;
    b += (core * 1.02 + halo) * gb * gridVis;

    // Luminous intersection nodes
    const node = lineX * lineZ * 0.62 * gridVis;
    r += node * 0.84;
    g += node * 0.94;
    b += node * 1.05;

    // Shimmering molten-gold/coral sun reflection rippling down the central channel
    const ripple = Math.sin(gz * TWO_PI * 1.5 + Math.sin(px * 12.0) * 0.9) * 0.5 + 0.5;
    const wobble = Math.sin(depth * 1.4 - phase2T) * 0.025;
    const reflWidth = 7.0 + absPy * 15.0;
    const reflCore = Math.exp(-(px + wobble) * (px + wobble) * reflWidth);
    const reflFalloff = Math.exp(-absPy * 3.4);
    const refl = reflCore * reflFalloff * (0.48 + 0.52 * ripple);

    r += refl * 1.28;
    g += refl * mix(0.24, 0.82, reflFalloff);
    b += refl * 0.32;

    // Silky glowing horizon mist + crisp razor magenta horizon laser line
    const seam = Math.exp(-absPy * 25.0);
    const laser = Math.exp(-absPy * 120.0);
    r = mix(r, 0.98, seam * 0.72) + laser * 0.25;
    g = mix(g, 0.28, seam * 0.52) + laser * 0.14;
    b = mix(b, 0.86, seam * 0.76) + laser * 0.28;
  }

  // Subtle theatrical vignette framing the edges without crushing midtones
  const vx = (u - 0.5) * 1.15;
  const vy = (v - 0.5) * 1.15;
  const vig = 1 - clamp01((vx * vx + vy * vy) * 0.32);
  r *= vig;
  g *= vig;
  b *= vig;

  return [toneMapChannel(r), toneMapChannel(g), toneMapChannel(b)];
}
