import { clamp } from '../../engine/core/vec2';
import type { Vec2 } from '../../types/world';
import { applyHomography, computeHomography, isConvexQuad } from './homography';

export const CORNER_MARKER_IDS = [0, 1, 2, 3] as const;

/**
 * Curated 4x4 inner bit patterns (1 = black, 0 = white) for corner markers 0..3 (TL, TR, BR, BL).
 * Rotationally asymmetric across all 4 orientations with high pairwise Hamming distance (>= 4).
 */
const INNER_PATTERNS_4X4: readonly number[][][] = [
  // ID 0 (TL)
  [
    [1, 0, 0, 0],
    [1, 1, 0, 1],
    [0, 1, 0, 0],
    [0, 1, 1, 1],
  ],
  // ID 1 (TR)
  [
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [1, 1, 0, 0],
    [0, 1, 0, 1],
  ],
  // ID 2 (BR)
  [
    [0, 1, 1, 0],
    [0, 0, 1, 1],
    [1, 0, 0, 1],
    [1, 0, 1, 0],
  ],
  // ID 3 (BL)
  [
    [1, 1, 1, 0],
    [0, 0, 0, 1],
    [1, 0, 1, 0],
    [0, 1, 0, 0],
  ],
];

/**
 * Returns a 6x6 fiducial marker bit matrix (1 = black, 0 = white):
 * - Outer 1-cell border is solid black (1)
 * - Inner 4x4 region encodes the unique rotationally asymmetric pattern for `id`
 */
export function getMarkerMatrix(id: number): number[][] {
  const safeIdx = ((Math.trunc(id) % INNER_PATTERNS_4X4.length) + INNER_PATTERNS_4X4.length) %
    INNER_PATTERNS_4X4.length;
  const inner = INNER_PATTERNS_4X4[safeIdx];

  const mat: number[][] = [];
  for (let r = 0; r < 6; r += 1) {
    const row: number[] = [];
    for (let c = 0; c < 6; c += 1) {
      if (r === 0 || r === 5 || c === 0 || c === 5) {
        row.push(1);
      } else {
        row.push(inner[r - 1][c - 1]);
      }
    }
    mat.push(row);
  }
  return mat;
}

/**
 * Draws a 6x6 fiducial marker with surrounding white quiet zone onto a 2D canvas context.
 */
export function drawFiducialMarker(
  ctx: CanvasRenderingContext2D,
  id: number,
  x: number,
  y: number,
  size: number,
): void {
  if (!ctx || size <= 0) return;

  const matrix = getMarkerMatrix(id);
  const cell = size / 6;
  const quietPad = cell * 0.75;

  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x - quietPad, y - quietPad, size + quietPad * 2, size + quietPad * 2);

  ctx.fillStyle = '#000000';
  for (let r = 0; r < 6; r += 1) {
    const y0 = Math.round(y + r * cell);
    const y1 = Math.round(y + (r + 1) * cell);
    for (let c = 0; c < 6; c += 1) {
      if (matrix[r][c] === 1) {
        const x0 = Math.round(x + c * cell);
        const x1 = Math.round(x + (c + 1) * cell);
        ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
      }
    }
  }
  ctx.restore();
}

export interface DetectedMarkers {
  quad: [Vec2, Vec2, Vec2, Vec2] | null;
  foundCount: number;
  templateIndex?: number;
  warnings: string[];
}

function rotateInner4x4CW(mat4: number[][], quarterTurns: number): number[][] {
  let cur = mat4.map((r) => [...r]);
  const turns = ((quarterTurns % 4) + 4) % 4;
  for (let t = 0; t < turns; t += 1) {
    const next: number[][] = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 4; c += 1) {
        next[r][c] = cur[3 - c][r];
      }
    }
    cur = next;
  }
  return cur;
}

function hamming4x4(a: number[][], b: number[][]): number {
  let diff = 0;
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      if (a[r][c] !== b[r][c]) diff += 1;
    }
  }
  return diff;
}

function sampleGrayBilinear(gray: Uint8Array, w: number, h: number, x: number, y: number): number {
  const sx = clamp(x, 0, w - 1);
  const sy = clamp(y, 0, h - 1);
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const x1 = x0 < w - 1 ? x0 + 1 : x0;
  const y1 = y0 < h - 1 ? y0 + 1 : y0;
  const fx = sx - x0;
  const fy = sy - y0;
  return (
    gray[y0 * w + x0] * (1 - fx) * (1 - fy) +
    gray[y0 * w + x1] * fx * (1 - fy) +
    gray[y1 * w + x0] * (1 - fx) * fy +
    gray[y1 * w + x1] * fx * fy
  );
}

interface MarkerMatch {
  id: number;
  center: Vec2;
  corners: [Vec2, Vec2, Vec2, Vec2];
  sidePx: number;
  hamming: number;
}

function extractQuadFromBoundary(boundary: Vec2[], cx: number, cy: number): [Vec2, Vec2, Vec2, Vec2] | null {
  if (boundary.length < 12) return null;

  let v0 = boundary[0];
  let maxD0 = -1;
  for (let i = 0; i < boundary.length; i += 1) {
    const p = boundary[i];
    const d2 = (p.x - cx) * (p.x - cx) + (p.y - cy) * (p.y - cy);
    if (d2 > maxD0) {
      maxD0 = d2;
      v0 = p;
    }
  }

  let v2 = boundary[0];
  let maxD2 = -1;
  for (let i = 0; i < boundary.length; i += 1) {
    const p = boundary[i];
    const d2 = (p.x - v0.x) * (p.x - v0.x) + (p.y - v0.y) * (p.y - v0.y);
    if (d2 > maxD2) {
      maxD2 = d2;
      v2 = p;
    }
  }

  const dx = v2.x - v0.x;
  const dy = v2.y - v0.y;
  if (dx * dx + dy * dy < 64) return null;

  let v1 = boundary[0];
  let v3 = boundary[0];
  let maxPos = -Infinity;
  let minNeg = Infinity;

  for (let i = 0; i < boundary.length; i += 1) {
    const p = boundary[i];
    const cross = dx * (p.y - v0.y) - dy * (p.x - v0.x);
    if (cross > maxPos) {
      maxPos = cross;
      v1 = p;
    }
    if (cross < minNeg) {
      minNeg = cross;
      v3 = p;
    }
  }

  // Order clockwise in screen coordinates (x right, y down): v0 -> v1 -> v2 -> v3
  // Note: cross = (v2 - v0) x (p - v0). For p = v1 on the right-hand side in screen coords,
  // (v1 - v0) x (v2 - v0) = -cross. Swap v1/v3 so v0->v1->v2->v3 turns clockwise (positive cross).
  const turn = (v1.x - v0.x) * (v2.y - v0.y) - (v1.y - v0.y) * (v2.x - v0.x);
  const quad: [Vec2, Vec2, Vec2, Vec2] =
    turn > 0 ? [v0, v1, v2, v3] : [v0, v3, v2, v1];

  return isConvexQuad(quad) ? quad : null;
}

/**
 * Detects the 4 corner fiducial markers on a grayscale image buffer:
 * - Adaptive integral-image binarization
 * - Connected-component boundary quad extraction & perspective 6x6 cell decoding
 * - 4 markers -> perspective-accurate inner `A4_SCAN_RECT` corners `[tl, tr, br, bl]`
 * - 3 markers -> extrapolates missing corner with warning
 * - <= 2 markers -> returns `quad: null`
 */
export function detectCornerMarkers(
  gray: Uint8Array,
  width: number,
  height: number,
): DetectedMarkers {
  if (width < 32 || height < 32 || gray.length < width * height) {
    return {
      quad: null,
      foundCount: 0,
      warnings: ['이미지 해상도가 너무 작아 마커를 검출할 수 없습니다.'],
    };
  }

  // 1. Integral image for adaptive local thresholding
  const stride = width + 1;
  const integral = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    const dstOff = (y + 1) * stride;
    const prevOff = y * stride;
    const srcOff = y * width;
    for (let x = 0; x < width; x += 1) {
      rowSum += gray[srcOff + x];
      integral[dstOff + x + 1] = integral[prevOff + x + 1] + rowSum;
    }
  }

  const rad = Math.max(8, Math.round(Math.min(width, height) / 22));
  const dark = new Uint8Array(width * height);

  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - rad);
    const y1 = Math.min(height - 1, y + rad);
    const r0 = y0 * stride;
    const r1 = (y1 + 1) * stride;
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - rad);
      const x1 = Math.min(width - 1, x + rad);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum = integral[r1 + x1 + 1] - integral[r0 + x1 + 1] - integral[r1 + x0] + integral[r0 + x0];
      const mean = sum / area;
      const g = gray[y * width + x];
      if (g < mean * 0.82 && g < 210) {
        dark[y * width + x] = 1;
      }
    }
  }

  // 2. Connected components of dark pixels
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  const minSide = Math.max(12, Math.floor(Math.min(width, height) * 0.02));
  const maxSide = Math.ceil(Math.min(width, height) * 0.45);

  const bestById = new Map<number, MarkerMatch>();
  const unitMarkerQuad: [Vec2, Vec2, Vec2, Vec2] = [
    { x: 0, y: 0 },
    { x: 6, y: 0 },
    { x: 6, y: 6 },
    { x: 0, y: 6 },
  ];

  for (let startY = 1; startY < height - 1; startY += 1) {
    for (let startX = 1; startX < width - 1; startX += 1) {
      const startIdx = startY * width + startX;
      if (!dark[startIdx] || visited[startIdx]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      let minX = startX;
      let maxX = startX;
      let minY = startY;
      let maxY = startY;
      let sumX = 0;
      let sumY = 0;
      const boundary: Vec2[] = [];

      while (head < tail) {
        const idx = queue[head++];
        const py = Math.floor(idx / width);
        const px = idx - py * width;

        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        sumX += px;
        sumY += py;

        let isBoundary =
          px === 0 || px === width - 1 || py === 0 || py === height - 1;

        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = py + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const nx = px + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = ny * width + nx;
            if (!dark[nIdx]) {
              if (dx === 0 || dy === 0) isBoundary = true;
            } else if (!visited[nIdx]) {
              visited[nIdx] = 1;
              queue[tail++] = nIdx;
            }
          }
        }

        if (isBoundary) {
          boundary.push({ x: px + 0.5, y: py + 0.5 });
        }
      }

      const count = tail;
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw < minSide || bh < minSide || bw > maxSide || bh > maxSide) continue;
      const aspect = bw / bh;
      if (aspect < 0.42 || aspect > 2.4) continue;
      const fillRatio = count / (bw * bh);
      if (fillRatio < 0.16 || fillRatio > 0.94) continue;

      const cx = sumX / count + 0.5;
      const cy = sumY / count + 0.5;
      const candQuad = extractQuadFromBoundary(boundary, cx, cy);
      if (!candQuad) continue;

      let H: number[];
      try {
        H = computeHomography(unitMarkerQuad, candQuad);
      } catch {
        continue;
      }

      // Check surrounding quiet zone brightness vs outer black border brightness
      let quietSum = 0;
      let quietCnt = 0;
      for (const s of [1, 3, 5]) {
        for (const [ux, uy] of [
          [s, -0.45],
          [s, 6.45],
          [-0.45, s],
          [6.45, s],
        ]) {
          const pt = applyHomography(H, ux, uy);
          if (pt.x >= 0 && pt.x < width && pt.y >= 0 && pt.y < height) {
            quietSum += sampleGrayBilinear(gray, width, height, pt.x, pt.y);
            quietCnt += 1;
          }
        }
      }
      if (quietCnt < 6) continue;
      const quietMean = quietSum / quietCnt;

      // Sample 6x6 cell means (with 3x3 sub-sampling inside each cell center)
      const cellMeans = new Float32Array(36);
      let borderSum = 0;
      for (let r = 0; r < 6; r += 1) {
        for (let c = 0; c < 6; c += 1) {
          let subSum = 0;
          for (const oy of [0.35, 0.5, 0.65]) {
            for (const ox of [0.35, 0.5, 0.65]) {
              const pt = applyHomography(H, c + ox, r + oy);
              subSum += sampleGrayBilinear(gray, width, height, pt.x, pt.y);
            }
          }
          const m = subSum / 9;
          cellMeans[r * 6 + c] = m;
          if (r === 0 || r === 5 || c === 0 || c === 5) {
            borderSum += m;
          }
        }
      }

      const borderMean = borderSum / 20;
      if (quietMean - borderMean < 25) continue;

      const cellThresh = 0.5 * (quietMean + borderMean);
      let borderBlackCount = 0;
      for (let r = 0; r < 6; r += 1) {
        for (let c = 0; c < 6; c += 1) {
          if (r === 0 || r === 5 || c === 0 || c === 5) {
            if (cellMeans[r * 6 + c] < cellThresh) borderBlackCount += 1;
          }
        }
      }
      if (borderBlackCount < 18) continue;

      const observedInner: number[][] = Array.from({ length: 4 }, (_, r) =>
        Array.from({ length: 4 }, (__, c) =>
          cellMeans[(r + 1) * 6 + (c + 1)] < cellThresh ? 1 : 0,
        ),
      );

      let matchedId = -1;
      let matchedRot = 0;
      let bestDist = 99;

      for (let id = 0; id < 4; id += 1) {
        for (let rot = 0; rot < 4; rot += 1) {
          // If candidate is rotated by `rot * 90° CW` in image, rotating canonical pattern CW by `rot` matches observedInner
          const rotatedCanon = rotateInner4x4CW(INNER_PATTERNS_4X4[id], rot);
          const d = hamming4x4(observedInner, rotatedCanon);
          if (d < bestDist) {
            bestDist = d;
            matchedId = id;
            matchedRot = rot;
          }
        }
      }

      if (matchedId < 0 || bestDist > 2) continue;

      // Rotate quad corners back so index 0..3 aligns with canonical TL, TR, BR, BL of the marker
      const alignedCorners: [Vec2, Vec2, Vec2, Vec2] = [
        candQuad[(0 + matchedRot) % 4],
        candQuad[(1 + matchedRot) % 4],
        candQuad[(2 + matchedRot) % 4],
        candQuad[(3 + matchedRot) % 4],
      ];

      const center = applyHomography(H, 3, 3);
      const sidePx =
        0.25 *
        (Math.hypot(alignedCorners[1].x - alignedCorners[0].x, alignedCorners[1].y - alignedCorners[0].y) +
          Math.hypot(alignedCorners[2].x - alignedCorners[1].x, alignedCorners[2].y - alignedCorners[1].y) +
          Math.hypot(alignedCorners[3].x - alignedCorners[2].x, alignedCorners[3].y - alignedCorners[2].y) +
          Math.hypot(alignedCorners[0].x - alignedCorners[3].x, alignedCorners[0].y - alignedCorners[3].y));

      const prev = bestById.get(matchedId);
      if (!prev || bestDist < prev.hamming || (bestDist === prev.hamming && sidePx > prev.sidePx)) {
        bestById.set(matchedId, {
          id: matchedId,
          center,
          corners: alignedCorners,
          sidePx,
          hamming: bestDist,
        });
      }
    }
  }

  const foundCount = bestById.size;
  const warnings: string[] = [];

  if (foundCount <= 2) {
    return {
      quad: null,
      foundCount,
      warnings: ['네 모서리 마커를 충분히 찾지 못했습니다. 4개 모서리를 직접 맞춰 주세요.'],
    };
  }

  const centers: Array<Vec2 | null> = [
    bestById.get(0)?.center ?? null,
    bestById.get(1)?.center ?? null,
    bestById.get(2)?.center ?? null,
    bestById.get(3)?.center ?? null,
  ];

  if (foundCount === 3) {
    if (!centers[0] && centers[1] && centers[2] && centers[3]) {
      centers[0] = {
        x: centers[1].x + centers[3].x - centers[2].x,
        y: centers[1].y + centers[3].y - centers[2].y,
      };
    } else if (!centers[1] && centers[0] && centers[2] && centers[3]) {
      centers[1] = {
        x: centers[0].x + centers[2].x - centers[3].x,
        y: centers[0].y + centers[2].y - centers[3].y,
      };
    } else if (!centers[2] && centers[0] && centers[1] && centers[3]) {
      centers[2] = {
        x: centers[1].x + centers[3].x - centers[0].x,
        y: centers[1].y + centers[3].y - centers[0].y,
      };
    } else if (!centers[3] && centers[0] && centers[1] && centers[2]) {
      centers[3] = {
        x: centers[0].x + centers[2].x - centers[1].x,
        y: centers[0].y + centers[2].y - centers[1].y,
      };
    }
    warnings.push('마커 3개만 인식되어 가려진 한 모서리를 자동 추정했습니다.');
  }

  const c0 = centers[0]!;
  const c1 = centers[1]!;
  const c2 = centers[2]!;
  const c3 = centers[3]!;
  const centerQuad: [Vec2, Vec2, Vec2, Vec2] = [c0, c1, c2, c3];

  if (!isConvexQuad(centerQuad)) {
    return {
      quad: null,
      foundCount,
      warnings: ['인식된 마커 배치가 올바른 사각형을 이루지 않습니다.'],
    };
  }

  // Compute canonical inset from marker centers to the inner A4_SCAN_RECT corners:
  // In printSheet.ts, marker width = mSize, gap to scan rect = mSize/6 (1 cell),
  // so center-to-scan-corner offset = (2/3)*mSize along each sheet axis.
  let sumSide = 0;
  for (const m of bestById.values()) sumSide += m.sidePx;
  const avgSide = sumSide / bestById.size;
  const avgSpan =
    0.25 *
    (Math.hypot(c1.x - c0.x, c1.y - c0.y) +
      Math.hypot(c2.x - c1.x, c2.y - c1.y) +
      Math.hypot(c3.x - c2.x, c3.y - c2.y) +
      Math.hypot(c0.x - c3.x, c0.y - c3.y));

  const r = avgSide / Math.max(1, avgSpan);
  const delta = clamp(((2 / 3) * r) / Math.max(0.25, 1 - (4 / 3) * r), 0, 0.25);

  const canonCenters: [Vec2, Vec2, Vec2, Vec2] = [
    { x: -delta, y: -delta },
    { x: 1 + delta, y: -delta },
    { x: 1 + delta, y: 1 + delta },
    { x: -delta, y: 1 + delta },
  ];

  try {
    const Hsheet = computeHomography(canonCenters, centerQuad);
    const scanQuad: [Vec2, Vec2, Vec2, Vec2] = [
      applyHomography(Hsheet, 0, 0),
      applyHomography(Hsheet, 1, 0),
      applyHomography(Hsheet, 1, 1),
      applyHomography(Hsheet, 0, 1),
    ];
    if (!isConvexQuad(scanQuad)) {
      return {
        quad: null,
        foundCount,
        warnings: ['보정된 스캔 영역이 유효하지 않습니다.'],
      };
    }
    return {
      quad: scanQuad,
      foundCount,
      warnings,
    };
  } catch {
    return {
      quad: null,
      foundCount,
      warnings: ['원근 변환 행렬 계산에 실패했습니다.'],
    };
  }
}
