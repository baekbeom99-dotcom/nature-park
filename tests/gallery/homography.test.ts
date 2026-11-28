import { describe, expect, it } from 'vitest';
import {
  CORNER_MARKER_IDS,
  detectCornerMarkers,
  drawFiducialMarker,
  getMarkerMatrix,
} from '../../src/gallery/scan/fiducial';
import {
  applyHomography,
  computeHomography,
  computeReprojectionError,
  isConvexQuad,
  normalizeLightingFlatField,
  warpPerspectiveRGBA,
} from '../../src/gallery/scan/homography';
import type { Vec2 } from '../../src/types/world';

function rotate4x4CW(mat: number[][], turns: number): number[][] {
  let cur = mat.map((r) => [...r]);
  for (let t = 0; t < ((turns % 4) + 4) % 4; t += 1) {
    const nxt = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 4; c += 1) {
        nxt[r][c] = cur[3 - c][r];
      }
    }
    cur = nxt;
  }
  return cur;
}

function createGrayCanvasMock(width: number, height: number, bgGray = 245) {
  const gray = new Uint8Array(width * height);
  gray.fill(bgGray);

  let currentGray = 255;
  const parseGray = (style: string): number => {
    const s = style.trim().toLowerCase();
    if (s === '#000' || s === '#000000' || s === 'black') return 18;
    if (s === '#fff' || s === '#ffffff' || s === 'white') return 250;
    if (s.startsWith('#') && s.length === 7) {
      const r = parseInt(s.slice(1, 3), 16);
      const g = parseInt(s.slice(3, 5), 16);
      const b = parseInt(s.slice(5, 7), 16);
      return Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    }
    return 128;
  };

  const ctx = {
    save() {},
    restore() {},
    set fillStyle(val: string) {
      currentGray = parseGray(val);
    },
    get fillStyle() {
      return '#000000';
    },
    fillRect(x: number, y: number, w: number, h: number) {
      const x0 = Math.max(0, Math.round(x));
      const y0 = Math.max(0, Math.round(y));
      const x1 = Math.min(width, Math.round(x + w));
      const y1 = Math.min(height, Math.round(y + h));
      for (let py = y0; py < y1; py += 1) {
        gray.fill(currentGray, py * width + x0, py * width + x1);
      }
    },
  } as unknown as CanvasRenderingContext2D;

  return { gray, ctx };
}

describe('homography & quad geometry', () => {
  it('validates convex quads and rejects twisted, concave, or degenerate quads', () => {
    // Clockwise convex trapezoid
    expect(
      isConvexQuad([
        { x: 40, y: 30 },
        { x: 260, y: 45 },
        { x: 290, y: 270 },
        { x: 20, y: 255 },
      ]),
    ).toBe(true);

    // Counter-clockwise convex quad
    expect(
      isConvexQuad([
        { x: 40, y: 30 },
        { x: 20, y: 255 },
        { x: 290, y: 270 },
        { x: 260, y: 45 },
      ]),
    ).toBe(true);

    // Twisted bowtie quad
    expect(
      isConvexQuad([
        { x: 20, y: 20 },
        { x: 180, y: 180 },
        { x: 180, y: 20 },
        { x: 20, y: 180 },
      ]),
    ).toBe(false);

    // Concave dart/arrowhead
    expect(
      isConvexQuad([
        { x: 100, y: 20 },
        { x: 200, y: 180 },
        { x: 100, y: 110 },
        { x: 20, y: 180 },
      ]),
    ).toBe(false);

    // Collinear points
    expect(
      isConvexQuad([
        { x: 10, y: 10 },
        { x: 50, y: 10 },
        { x: 90, y: 10 },
        { x: 50, y: 80 },
      ]),
    ).toBe(false);
  });

  it('computes perspective homography with sub-pixel reprojection error (< 1.0px)', () => {
    const src: [Vec2, Vec2, Vec2, Vec2] = [
      { x: 0, y: 0 },
      { x: 512, y: 0 },
      { x: 512, y: 512 },
      { x: 0, y: 512 },
    ];
    const dst: [Vec2, Vec2, Vec2, Vec2] = [
      { x: 142.5, y: 88.2 },
      { x: 612.8, y: 118.6 },
      { x: 698.4, y: 645.1 },
      { x: 74.3, y: 612.9 },
    ];

    const H = computeHomography(src, dst);
    expect(H).toHaveLength(9);
    expect(computeReprojectionError(H, src, dst)).toBeLessThan(1e-6);

    // Inverse recovery with synthetic sub-pixel detector jitter (±0.35px)
    const noisyDst: [Vec2, Vec2, Vec2, Vec2] = [
      { x: dst[0].x + 0.3, y: dst[0].y - 0.25 },
      { x: dst[1].x - 0.2, y: dst[1].y + 0.3 },
      { x: dst[2].x + 0.25, y: dst[2].y + 0.2 },
      { x: dst[3].x - 0.3, y: dst[3].y - 0.15 },
    ];
    const Hinv = computeHomography(noisyDst, src);
    const reprojErr = computeReprojectionError(Hinv, dst, src);
    expect(reprojErr).toBeLessThan(1.0);

    const centerMapped = applyHomography(Hinv, applyHomography(H, 256, 256).x, applyHomography(H, 256, 256).y);
    expect(Math.hypot(centerMapped.x - 256, centerMapped.y - 256)).toBeLessThan(1.0);
  });

  it('warps a perspective-distorted RGBA quad accurately back to a canonical square', () => {
    const srcW = 120;
    const srcH = 120;
    const srcRgba = new Uint8ClampedArray(srcW * srcH * 4);

    const quad: [Vec2, Vec2, Vec2, Vec2] = [
      { x: 24, y: 18 },
      { x: 98, y: 26 },
      { x: 108, y: 104 },
      { x: 14, y: 96 },
    ];
    const canon: [Vec2, Vec2, Vec2, Vec2] = [
      { x: 0, y: 0 },
      { x: 63, y: 0 },
      { x: 63, y: 63 },
      { x: 0, y: 63 },
    ];
    const H = computeHomography(quad, canon);

    for (let y = 0; y < srcH; y += 1) {
      for (let x = 0; x < srcW; x += 1) {
        const uv = applyHomography(H, x, y);
        const idx = (y * srcW + x) * 4;
        if (uv.x >= 0 && uv.x <= 63 && uv.y >= 0 && uv.y <= 63) {
          // Top-left red, top-right green, bottom-left blue, bottom-right yellow
          const right = uv.x >= 32;
          const bottom = uv.y >= 32;
          srcRgba[idx] = !right && !bottom ? 230 : right && bottom ? 230 : 30;
          srcRgba[idx + 1] = right ? 220 : 30;
          srcRgba[idx + 2] = !right && bottom ? 235 : 30;
          srcRgba[idx + 3] = 255;
        } else {
          srcRgba[idx] = 255;
          srcRgba[idx + 1] = 255;
          srcRgba[idx + 2] = 255;
          srcRgba[idx + 3] = 255;
        }
      }
    }

    const warped = warpPerspectiveRGBA(srcRgba, srcW, srcH, 64, 64, quad);

    const sample = (x: number, y: number) => {
      const i = (y * 64 + x) * 4;
      return [warped[i], warped[i + 1], warped[i + 2]];
    };

    const tl = sample(12, 12);
    expect(tl[0]).toBeGreaterThan(200);
    expect(tl[1]).toBeLessThan(60);

    const tr = sample(50, 12);
    expect(tr[1]).toBeGreaterThan(190);
    expect(tr[0]).toBeLessThan(60);

    const bl = sample(12, 50);
    expect(bl[2]).toBeGreaterThan(200);

    const br = sample(50, 50);
    expect(br[0]).toBeGreaterThan(200);
    expect(br[1]).toBeGreaterThan(190);
  });

  it('normalizes uneven shadow gradients and warm color cast while preserving vivid paint', () => {
    const w = 64;
    const h = 64;
    const rgba = new Uint8ClampedArray(w * h * 4);

    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        // Strong horizontal shadow + warm yellow cast: 0.55 on left -> 0.96 on right
        const illum = 0.55 + 0.41 * (x / (w - 1));
        const idx = (y * w + x) * 4;
        const inBluePatch = x >= 22 && x <= 42 && y >= 22 && y <= 42;
        const baseR = inBluePatch ? 45 : 252;
        const baseG = inBluePatch ? 115 : 246;
        const baseB = inBluePatch ? 245 : 225;

        rgba[idx] = Math.round(baseR * illum);
        rgba[idx + 1] = Math.round(baseG * illum * 0.97);
        rgba[idx + 2] = Math.round(baseB * illum * 0.88);
        rgba[idx + 3] = 255;
      }
    }

    const norm = normalizeLightingFlatField(rgba, w, h, { brightness: 1.0, saturation: 1.1 });

    const leftPaperIdx = (8 * w + 4) * 4;
    const rightPaperIdx = (8 * w + 59) * 4;
    expect(norm[leftPaperIdx]).toBeGreaterThan(235);
    expect(norm[leftPaperIdx + 2]).toBeGreaterThan(235);
    expect(Math.abs(norm[rightPaperIdx] - norm[leftPaperIdx])).toBeLessThan(12);

    // Center blue painted patch stays vividly blue
    const centerIdx = (32 * w + 32) * 4;
    expect(norm[centerIdx + 2]).toBeGreaterThan(norm[centerIdx] + 120);
  });
});

describe('fiducial markers & corner detection', () => {
  it('generates 6x6 black-bordered matrices with unique rotationally asymmetric 4x4 codes', () => {
    expect(CORNER_MARKER_IDS).toEqual([0, 1, 2, 3]);

    const inners: Array<{ id: number; rot: number; mat: number[][] }> = [];
    for (const id of CORNER_MARKER_IDS) {
      const mat6 = getMarkerMatrix(id);
      expect(mat6).toHaveLength(6);
      for (let r = 0; r < 6; r += 1) {
        expect(mat6[r]).toHaveLength(6);
        for (let c = 0; c < 6; c += 1) {
          if (r === 0 || r === 5 || c === 0 || c === 5) {
            expect(mat6[r][c]).toBe(1);
          }
        }
      }
      const inner = mat6.slice(1, 5).map((row) => row.slice(1, 5));
      for (let rot = 0; rot < 4; rot += 1) {
        inners.push({ id, rot, mat: rotate4x4CW(inner, rot) });
      }
    }

    // All 16 rotated patterns must be pairwise distinct with Hamming distance >= 3
    for (let i = 0; i < inners.length; i += 1) {
      for (let j = i + 1; j < inners.length; j += 1) {
        let diff = 0;
        for (let r = 0; r < 4; r += 1) {
          for (let c = 0; c < 4; c += 1) {
            if (inners[i].mat[r][c] !== inners[j].mat[r][c]) diff += 1;
          }
        }
        expect(diff).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('detects 4 perspective-tilted & shadowed markers accurately, extrapolates 3, and rejects <= 2', () => {
    // Half-scale A4 sheet (620 x 877) matching printSheet.ts layout exactly
    const sheetW = 620;
    const sheetH = 877;
    const scanRect = { x: 80, y: 130, size: 460 };
    const mSize = 48;
    const gap = 8; // mSize / 6

    const sheet = createGrayCanvasMock(sheetW, sheetH, 248);
    const leftX = scanRect.x - mSize - gap;
    const rightX = scanRect.x + scanRect.size + gap;
    const topY = scanRect.y - mSize - gap;
    const botY = scanRect.y + scanRect.size + gap;

    drawFiducialMarker(sheet.ctx, 0, leftX, topY, mSize);
    drawFiducialMarker(sheet.ctx, 1, rightX, topY, mSize);
    drawFiducialMarker(sheet.ctx, 2, rightX, botY, mSize);
    drawFiducialMarker(sheet.ctx, 3, leftX, botY, mSize);

    // Project onto a perspective camera photo (700 x 900) with uneven shadow
    const photoW = 700;
    const photoH = 900;
    const sheetCorners: [Vec2, Vec2, Vec2, Vec2] = [
      { x: 0, y: 0 },
      { x: sheetW, y: 0 },
      { x: sheetW, y: sheetH },
      { x: 0, y: sheetH },
    ];
    const cameraQuad: [Vec2, Vec2, Vec2, Vec2] = [
      { x: 75, y: 55 },
      { x: 615, y: 80 },
      { x: 655, y: 845 },
      { x: 35, y: 820 },
    ];

    const HsheetToCam = computeHomography(sheetCorners, cameraQuad);
    const HcamToSheet = computeHomography(cameraQuad, sheetCorners);

    const photoGray = new Uint8Array(photoW * photoH);
    for (let y = 0; y < photoH; y += 1) {
      for (let x = 0; x < photoW; x += 1) {
        const sp = applyHomography(HcamToSheet, x, y);
        const shadow = 0.68 + 0.3 * (x / photoW);
        if (sp.x >= 0 && sp.x < sheetW - 1 && sp.y >= 0 && sp.y < sheetH - 1) {
          const g = sheet.gray[Math.round(sp.y) * sheetW + Math.round(sp.x)];
          photoGray[y * photoW + x] = Math.round(g * shadow);
        } else {
          photoGray[y * photoW + x] = Math.round(110 * shadow);
        }
      }
    }

    const expectedScanQuad: [Vec2, Vec2, Vec2, Vec2] = [
      applyHomography(HsheetToCam, scanRect.x, scanRect.y),
      applyHomography(HsheetToCam, scanRect.x + scanRect.size, scanRect.y),
      applyHomography(HsheetToCam, scanRect.x + scanRect.size, scanRect.y + scanRect.size),
      applyHomography(HsheetToCam, scanRect.x, scanRect.y + scanRect.size),
    ];

    const detected4 = detectCornerMarkers(photoGray, photoW, photoH);
    expect(detected4.foundCount).toBe(4);
    expect(detected4.warnings).toHaveLength(0);
    expect(detected4.quad).not.toBeNull();

    for (let i = 0; i < 4; i += 1) {
      const err = Math.hypot(
        detected4.quad![i].x - expectedScanQuad[i].x,
        detected4.quad![i].y - expectedScanQuad[i].y,
      );
      expect(err).toBeLessThan(3.0);
    }

    // Occlude bottom-right marker (ID 2) -> should extrapolate 4th corner with warning
    const occluded3 = new Uint8Array(photoGray);
    const brPos = applyHomography(HsheetToCam, rightX + mSize / 2, botY + mSize / 2);
    for (let y = Math.max(0, Math.floor(brPos.y - 45)); y < Math.min(photoH, Math.ceil(brPos.y + 45)); y += 1) {
      for (let x = Math.max(0, Math.floor(brPos.x - 45)); x < Math.min(photoW, Math.ceil(brPos.x + 45)); x += 1) {
        occluded3[y * photoW + x] = 200;
      }
    }

    const detected3 = detectCornerMarkers(occluded3, photoW, photoH);
    expect(detected3.foundCount).toBe(3);
    expect(detected3.quad).not.toBeNull();
    expect(detected3.warnings.length).toBeGreaterThan(0);

    // Occlude top-left marker too (only 2 left) -> should return quad: null
    const occluded2 = new Uint8Array(occluded3);
    const tlPos = applyHomography(HsheetToCam, leftX + mSize / 2, topY + mSize / 2);
    for (let y = Math.max(0, Math.floor(tlPos.y - 45)); y < Math.min(photoH, Math.ceil(tlPos.y + 45)); y += 1) {
      for (let x = Math.max(0, Math.floor(tlPos.x - 45)); x < Math.min(photoW, Math.ceil(tlPos.x + 45)); x += 1) {
        occluded2[y * photoW + x] = 200;
      }
    }

    const detected2 = detectCornerMarkers(occluded2, photoW, photoH);
    expect(detected2.foundCount).toBeLessThanOrEqual(2);
    expect(detected2.quad).toBeNull();
  });
});
