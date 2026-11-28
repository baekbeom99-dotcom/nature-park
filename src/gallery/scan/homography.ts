import { clamp } from '../../engine/core/vec2';
import type { Vec2 } from '../../types/world';

const EPS = 1e-9;

function segmentsProperlyOrCollinearlyIntersect(
  a: Vec2,
  b: Vec2,
  c: Vec2,
  d: Vec2,
): boolean {
  const orient = (p: Vec2, q: Vec2, r: Vec2): number =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);

  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);

  if ((o1 > 0 && o2 < 0 || o1 < 0 && o2 > 0) && (o3 > 0 && o4 < 0 || o3 < 0 && o4 > 0)) {
    return true;
  }
  return false;
}

/**
 * Checks whether 4 ordered vertices form a strictly convex, non-degenerate quadrilateral
 * (either clockwise or counter-clockwise) with no self-intersection (bowtie rejected).
 */
export function isConvexQuad(pts: [Vec2, Vec2, Vec2, Vec2]): boolean {
  if (pts.length !== 4) return false;
  for (let i = 0; i < 4; i += 1) {
    if (!Number.isFinite(pts[i].x) || !Number.isFinite(pts[i].y)) {
      return false;
    }
  }

  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % 4];
    const p2 = pts[(i + 2) % 4];

    const e1x = p1.x - p0.x;
    const e1y = p1.y - p0.y;
    const e2x = p2.x - p1.x;
    const e2y = p2.y - p1.y;

    if (e1x * e1x + e1y * e1y < 1) {
      return false;
    }

    const cross = e1x * e2y - e1y * e2x;
    if (Math.abs(cross) < 1e-3) {
      return false;
    }

    const curSign = cross > 0 ? 1 : -1;
    if (sign === 0) {
      sign = curSign;
    } else if (sign !== curSign) {
      return false;
    }
  }

  if (
    segmentsProperlyOrCollinearlyIntersect(pts[0], pts[1], pts[2], pts[3]) ||
    segmentsProperlyOrCollinearlyIntersect(pts[1], pts[2], pts[3], pts[0])
  ) {
    return false;
  }

  let twiceArea = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    twiceArea += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twiceArea) > 16;
}

function normalizePoints(pts: readonly Vec2[]): {
  normPts: Vec2[];
  scale: number;
  cx: number;
  cy: number;
} {
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= pts.length;
  cy /= pts.length;

  let meanDist = 0;
  for (const p of pts) {
    meanDist += Math.hypot(p.x - cx, p.y - cy);
  }
  meanDist /= pts.length;

  const scale = meanDist > EPS ? Math.SQRT2 / meanDist : 1;
  const normPts = pts.map((p) => ({
    x: (p.x - cx) * scale,
    y: (p.y - cy) * scale,
  }));

  return { normPts, scale, cx, cy };
}

function solveLinear8x8(A: Float64Array, b: Float64Array): Float64Array {
  const n = 8;
  const aug = new Float64Array(n * (n + 1));
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      aug[r * (n + 1) + c] = A[r * n + c];
    }
    aug[r * (n + 1) + n] = b[r];
  }

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let maxAbs = Math.abs(aug[col * (n + 1) + col]);
    for (let r = col + 1; r < n; r += 1) {
      const val = Math.abs(aug[r * (n + 1) + col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = r;
      }
    }

    if (maxAbs < 1e-13) {
      throw new Error('Singular homography system: degenerate point configuration');
    }

    if (pivotRow !== col) {
      for (let c = col; c <= n; c += 1) {
        const tmp = aug[col * (n + 1) + c];
        aug[col * (n + 1) + c] = aug[pivotRow * (n + 1) + c];
        aug[pivotRow * (n + 1) + c] = tmp;
      }
    }

    const pivot = aug[col * (n + 1) + col];
    for (let c = col; c <= n; c += 1) {
      aug[col * (n + 1) + c] /= pivot;
    }

    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const factor = aug[r * (n + 1) + col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let c = col; c <= n; c += 1) {
        aug[r * (n + 1) + c] -= factor * aug[col * (n + 1) + c];
      }
    }
  }

  const x = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    x[i] = aug[i * (n + 1) + n];
  }
  return x;
}

function mul3x3(A: readonly number[], B: readonly number[]): number[] {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      out[r * 3 + c] =
        A[r * 3 + 0] * B[0 * 3 + c] +
        A[r * 3 + 1] * B[1 * 3 + c] +
        A[r * 3 + 2] * B[2 * 3 + c];
    }
  }
  return out;
}

/**
 * Computes a 3x3 perspective homography matrix (9 elements, row-major) mapping `src` -> `dst`
 * via Hartley-normalized Direct Linear Transform (8x8 Gaussian elimination with partial pivoting).
 */
export function computeHomography(
  src: [Vec2, Vec2, Vec2, Vec2],
  dst: [Vec2, Vec2, Vec2, Vec2],
): number[] {
  const sNorm = normalizePoints(src);
  const dNorm = normalizePoints(dst);

  const A = new Float64Array(64);
  const b = new Float64Array(8);

  for (let i = 0; i < 4; i += 1) {
    const x = sNorm.normPts[i].x;
    const y = sNorm.normPts[i].y;
    const u = dNorm.normPts[i].x;
    const v = dNorm.normPts[i].y;

    const r0 = (2 * i) * 8;
    A[r0 + 0] = x;
    A[r0 + 1] = y;
    A[r0 + 2] = 1;
    A[r0 + 3] = 0;
    A[r0 + 4] = 0;
    A[r0 + 5] = 0;
    A[r0 + 6] = -u * x;
    A[r0 + 7] = -u * y;
    b[2 * i] = u;

    const r1 = (2 * i + 1) * 8;
    A[r1 + 0] = 0;
    A[r1 + 1] = 0;
    A[r1 + 2] = 0;
    A[r1 + 3] = x;
    A[r1 + 4] = y;
    A[r1 + 5] = 1;
    A[r1 + 6] = -v * x;
    A[r1 + 7] = -v * y;
    b[2 * i + 1] = v;
  }

  const h = solveLinear8x8(A, b);
  const Hnorm = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];

  const Tsrc = [
    sNorm.scale, 0, -sNorm.scale * sNorm.cx,
    0, sNorm.scale, -sNorm.scale * sNorm.cy,
    0, 0, 1,
  ];
  const invScaleD = 1 / dNorm.scale;
  const TdstInv = [
    invScaleD, 0, dNorm.cx,
    0, invScaleD, dNorm.cy,
    0, 0, 1,
  ];

  const H = mul3x3(TdstInv, mul3x3(Hnorm, Tsrc));
  const wScale = Math.abs(H[8]) > 1e-12 ? 1 / H[8] : 1;
  return H.map((v) => v * wScale);
}

export function applyHomography(H: number[], x: number, y: number): Vec2 {
  const w = H[6] * x + H[7] * y + H[8];
  const invW = Math.abs(w) > 1e-12 ? 1 / w : 1;
  return {
    x: (H[0] * x + H[1] * y + H[2]) * invW,
    y: (H[3] * x + H[4] * y + H[5]) * invW,
  };
}

export function computeReprojectionError(H: number[], src: Vec2[], dst: Vec2[]): number {
  const n = Math.min(src.length, dst.length);
  if (n === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < n; i += 1) {
    const p = applyHomography(H, src[i].x, src[i].y);
    const dx = p.x - dst[i].x;
    const dy = p.y - dst[i].y;
    sumSq += dx * dx + dy * dy;
  }
  return Math.sqrt(sumSq / n);
}

/**
 * Inverse-mapped bilinear perspective warp from `srcQuad` ([tl, tr, br, bl] in source image)
 * onto a `dstW x dstH` RGBA buffer.
 */
export function warpPerspectiveRGBA(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  srcQuad: [Vec2, Vec2, Vec2, Vec2],
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) {
    return out;
  }

  const dstQuad: [Vec2, Vec2, Vec2, Vec2] = [
    { x: 0, y: 0 },
    { x: Math.max(1, dstW - 1), y: 0 },
    { x: Math.max(1, dstW - 1), y: Math.max(1, dstH - 1) },
    { x: 0, y: Math.max(1, dstH - 1) },
  ];

  const Hinv = computeHomography(dstQuad, srcQuad);
  const h0 = Hinv[0], h1 = Hinv[1], h2 = Hinv[2];
  const h3 = Hinv[3], h4 = Hinv[4], h5 = Hinv[5];
  const h6 = Hinv[6], h7 = Hinv[7], h8 = Hinv[8];

  const maxX = srcW - 1;
  const maxY = srcH - 1;

  for (let dy = 0; dy < dstH; dy += 1) {
    const rowH1 = h1 * dy + h2;
    const rowH4 = h4 * dy + h5;
    const rowH7 = h7 * dy + h8;

    for (let dx = 0; dx < dstW; dx += 1) {
      const denom = h6 * dx + rowH7;
      const invW = Math.abs(denom) > 1e-12 ? 1 / denom : 1;
      const sx = clamp((h0 * dx + rowH1) * invW, 0, maxX);
      const sy = clamp((h3 * dx + rowH4) * invW, 0, maxY);

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = x0 < maxX ? x0 + 1 : x0;
      const y1 = y0 < maxY ? y0 + 1 : y0;

      const fx = sx - x0;
      const fy = sy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      const outIdx = (dy * dstW + dx) * 4;
      out[outIdx] = Math.round(
        srcRgba[i00] * w00 + srcRgba[i10] * w10 + srcRgba[i01] * w01 + srcRgba[i11] * w11,
      );
      out[outIdx + 1] = Math.round(
        srcRgba[i00 + 1] * w00 +
          srcRgba[i10 + 1] * w10 +
          srcRgba[i01 + 1] * w01 +
          srcRgba[i11 + 1] * w11,
      );
      out[outIdx + 2] = Math.round(
        srcRgba[i00 + 2] * w00 +
          srcRgba[i10 + 2] * w10 +
          srcRgba[i01 + 2] * w01 +
          srcRgba[i11 + 2] * w11,
      );
      out[outIdx + 3] = Math.round(
        srcRgba[i00 + 3] * w00 +
          srcRgba[i10 + 3] * w10 +
          srcRgba[i01 + 3] * w01 +
          srcRgba[i11 + 3] * w11,
      );
    }
  }

  return out;
}

/**
 * Flat-field illumination & white-balance normalization:
 * Estimates a smooth 2D paper-white illumination map from low-chroma background pixels
 * (removing uneven shadows and indoor color casts while preserving saturated paint),
 * then applies optional brightness and saturation multipliers (1.0 = neutral).
 */
export function normalizeLightingFlatField(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  opts?: { brightness?: number; saturation?: number },
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  if (w <= 0 || h <= 0 || rgba.length < w * h * 4) {
    return out;
  }

  const brightness = opts?.brightness ?? 1.0;
  const saturation = opts?.saturation ?? 1.0;

  const gridN = 8;
  const cellWr = new Float32Array(gridN * gridN);
  const cellWg = new Float32Array(gridN * gridN);
  const cellWb = new Float32Array(gridN * gridN);
  const cellValid = new Uint8Array(gridN * gridN);

  let globalR = 0;
  let globalG = 0;
  let globalB = 0;
  let globalCount = 0;

  // Step 1: Estimate local paper white at each coarse cell center using low-chroma samples
  for (let gy = 0; gy < gridN; gy += 1) {
    const yStart = Math.floor((gy * h) / gridN);
    const yEnd = Math.max(yStart + 1, Math.floor(((gy + 1) * h) / gridN));

    for (let gx = 0; gx < gridN; gx += 1) {
      const xStart = Math.floor((gx * w) / gridN);
      const xEnd = Math.max(xStart + 1, Math.floor(((gx + 1) * w) / gridN));

      const stepY = Math.max(1, Math.floor((yEnd - yStart) / 16));
      const stepX = Math.max(1, Math.floor((xEnd - xStart) / 16));

      const samples: Array<{ lum: number; r: number; g: number; b: number }> = [];

      for (let y = yStart; y < yEnd; y += stepY) {
        for (let x = xStart; x < xEnd; x += stepX) {
          const idx = (y * w + x) * 4;
          if (rgba[idx + 3] < 128) continue;
          const r = rgba[idx];
          const g = rgba[idx + 1];
          const b = rgba[idx + 2];
          const cMax = Math.max(r, g, b);
          const cMin = Math.min(r, g, b);
          if (cMax < 70) continue;
          const chroma = (cMax - cMin) / cMax;
          if (chroma > 0.32) continue;
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          samples.push({ lum, r, g, b });
        }
      }

      if (samples.length > 0) {
        samples.sort((a, b) => a.lum - b.lum);
        // Upper-middle paper band (55th..90th percentile) avoids dark outline ink while staying centered in the cell
        const i0 = Math.floor(samples.length * 0.55);
        const i1 = Math.max(i0 + 1, Math.ceil(samples.length * 0.9));
        let sr = 0;
        let sg = 0;
        let sb = 0;
        const cnt = i1 - i0;
        for (let k = i0; k < i1; k += 1) {
          sr += samples[k].r;
          sg += samples[k].g;
          sb += samples[k].b;
        }
        const ci = gy * gridN + gx;
        cellWr[ci] = sr / cnt;
        cellWg[ci] = sg / cnt;
        cellWb[ci] = sb / cnt;
        cellValid[ci] = 1;
        globalR += cellWr[ci];
        globalG += cellWg[ci];
        globalB += cellWb[ci];
        globalCount += 1;
      }
    }
  }

  // Fallback to neutral 255 if no uncolored paper exists in synthetic test buffers
  const fallbackR = globalCount > 0 ? globalR / globalCount : 255;
  const fallbackG = globalCount > 0 ? globalG / globalCount : 255;
  const fallbackB = globalCount > 0 ? globalB / globalCount : 255;

  for (let i = 0; i < gridN * gridN; i += 1) {
    if (!cellValid[i]) {
      cellWr[i] = fallbackR;
      cellWg[i] = fallbackG;
      cellWb[i] = fallbackB;
    }
  }

  // Propagate valid neighbor illumination into painted interior cells, then lightly smooth
  const inpaintAndSmooth = (src: Float32Array): Float32Array => {
    const cur = new Float32Array(src);
    for (let iter = 0; iter < 6; iter += 1) {
      for (let gy = 0; gy < gridN; gy += 1) {
        for (let gx = 0; gx < gridN; gx += 1) {
          const ci = gy * gridN + gx;
          if (cellValid[ci]) continue;
          let sum = 0;
          let cnt = 0;
          for (let dy = -1; dy <= 1; dy += 1) {
            const ny = gy + dy;
            if (ny < 0 || ny >= gridN) continue;
            for (let dx = -1; dx <= 1; dx += 1) {
              const nx = gx + dx;
              if (nx < 0 || nx >= gridN || (dx === 0 && dy === 0)) continue;
              sum += cur[ny * gridN + nx];
              cnt += 1;
            }
          }
          if (cnt > 0) cur[ci] = sum / cnt;
        }
      }
    }

    const outGrid = new Float32Array(cur.length);
    for (let gy = 0; gy < gridN; gy += 1) {
      for (let gx = 0; gx < gridN; gx += 1) {
        let sum = 0;
        let wSum = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = gy + dy;
          if (ny < 0 || ny >= gridN) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = gx + dx;
            if (nx < 0 || nx >= gridN) continue;
            const weight = dx === 0 && dy === 0 ? 6 : dx === 0 || dy === 0 ? 1.5 : 0.75;
            sum += cur[ny * gridN + nx] * weight;
            wSum += weight;
          }
        }
        outGrid[gy * gridN + gx] = sum / wSum;
      }
    }
    return outGrid;
  };

  const mapR = globalCount > 0 ? inpaintAndSmooth(cellWr) : cellWr;
  const mapG = globalCount > 0 ? inpaintAndSmooth(cellWg) : cellWg;
  const mapB = globalCount > 0 ? inpaintAndSmooth(cellWb) : cellWb;

  const targetWhite = globalCount > 0 ? 250 : 255;

  // Step 2: Bilinearly sample white field per pixel + apply brightness & saturation
  for (let y = 0; y < h; y += 1) {
    const gy = clamp(((y + 0.5) / h) * gridN - 0.5, 0, gridN - 1);
    const gy0 = Math.floor(gy);
    const gy1 = gy0 < gridN - 1 ? gy0 + 1 : gy0;
    const fy = gy - gy0;

    for (let x = 0; x < w; x += 1) {
      const gx = clamp(((x + 0.5) / w) * gridN - 0.5, 0, gridN - 1);
      const gx0 = Math.floor(gx);
      const gx1 = gx0 < gridN - 1 ? gx0 + 1 : gx0;
      const fx = gx - gx0;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const c00 = gy0 * gridN + gx0;
      const c10 = gy0 * gridN + gx1;
      const c01 = gy1 * gridN + gx0;
      const c11 = gy1 * gridN + gx1;

      const wr = Math.max(80, mapR[c00] * w00 + mapR[c10] * w10 + mapR[c01] * w01 + mapR[c11] * w11);
      const wg = Math.max(80, mapG[c00] * w00 + mapG[c10] * w10 + mapG[c01] * w01 + mapG[c11] * w11);
      const wb = Math.max(80, mapB[c00] * w00 + mapB[c10] * w10 + mapB[c01] * w01 + mapB[c11] * w11);

      const idx = (y * w + x) * 4;
      let r = rgba[idx] * (targetWhite / wr) * brightness;
      let g = rgba[idx + 1] * (targetWhite / wg) * brightness;
      let b = rgba[idx + 2] * (targetWhite / wb) * brightness;

      if (Math.abs(saturation - 1) > 1e-4) {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        r = lum + (r - lum) * saturation;
        g = lum + (g - lum) * saturation;
        b = lum + (b - lum) * saturation;
      }

      out[idx] = clamp(Math.round(r), 0, 255);
      out[idx + 1] = clamp(Math.round(g), 0, 255);
      out[idx + 2] = clamp(Math.round(b), 0, 255);
      out[idx + 3] = rgba[idx + 3];
    }
  }

  return out;
}
