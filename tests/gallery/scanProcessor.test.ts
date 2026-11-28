import { describe, it, expect } from 'vitest';
import {
  A4_SCAN_RECT,
  A4_SHEET_HEIGHT,
  A4_SHEET_WIDTH,
  buildPrintableSheetCanvas,
} from '../../src/gallery/print/printSheet';
import {
  extractCreatureRgba,
  processScannedCanvas,
} from '../../src/gallery/scan/scanProcessor';

describe('A4 Print Sheet & Scan Processor', () => {
  it('generates A4 sheet canvas with exact dimensions and square scan rect', () => {
    expect(A4_SHEET_WIDTH).toBe(1240);
    expect(A4_SHEET_HEIGHT).toBe(1754);
    expect(A4_SCAN_RECT).toEqual({ x: 160, y: 260, size: 920 });

    const sheet = buildPrintableSheetCanvas('tpl-blue-tang');
    expect(sheet.width).toBe(A4_SHEET_WIDTH);
    expect(sheet.height).toBe(A4_SHEET_HEIGHT);
  });

  it('extractCreatureRgba warps perspective quad and masks background pixels to transparent', () => {
    const srcW = 64;
    const srcH = 64;
    const srcRgba = new Uint8ClampedArray(srcW * srcH * 4);
    for (let i = 0; i < srcW * srcH; i++) {
      const off = i * 4;
      srcRgba[off] = 240;
      srcRgba[off + 1] = 120;
      srcRgba[off + 2] = 60;
      srcRgba[off + 3] = 255;
    }

    const outSize = 32;
    const maskData = new Uint8Array(outSize * outSize);
    for (let y = 8; y < 24; y++) {
      for (let x = 8; x < 24; x++) {
        maskData[y * outSize + x] = 1;
      }
    }

    const extracted = extractCreatureRgba(
      srcRgba,
      srcW,
      srcH,
      [
        { x: 4, y: 4 },
        { x: 58, y: 6 },
        { x: 56, y: 58 },
        { x: 6, y: 56 },
      ],
      maskData,
      { size: outSize },
    );

    // Outside mask -> transparent
    expect(extracted[3]).toBe(0);
    // Inside mask -> opaque
    const centerOff = (16 * outSize + 16) * 4;
    expect(extracted[centerOff + 3]).toBe(255);
  });

  it('processScannedCanvas returns manual-required when markers cannot be detected on blank canvas', async () => {
    const blank = document.createElement('canvas');
    blank.width = 400;
    blank.height = 400;

    const res = await processScannedCanvas(blank, { templateId: 'tpl-crab' });
    expect(res.status).toBe('manual-required');
    expect(res.detectedQuad).not.toBeNull();
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('processScannedCanvas rejects twisted manualQuad and accepts convex manualQuad', async () => {
    const src = document.createElement('canvas');
    src.width = 200;
    src.height = 200;
    const fakeData = new Uint8ClampedArray(200 * 200 * 4).fill(255);
    src.getContext = (() => ({
      getImageData: () => ({ data: fakeData, width: 200, height: 200 }),
    })) as unknown as HTMLCanvasElement['getContext'];

    // Twisted bowtie quad
    const twisted = await processScannedCanvas(src, {
      templateId: 'tpl-blue-tang',
      manualQuad: [
        { x: 20, y: 20 },
        { x: 180, y: 180 },
        { x: 180, y: 20 },
        { x: 20, y: 180 },
      ],
    });
    expect(twisted.status).toBe('manual-required');

    const valid = await processScannedCanvas(src, {
      templateId: 'tpl-blue-tang',
      manualQuad: [
        { x: 20, y: 20 },
        { x: 180, y: 20 },
        { x: 180, y: 180 },
        { x: 20, y: 180 },
      ],
    });
    expect(valid.status).toBe('ok');
    expect(valid.textureCanvas?.width).toBe(512);
    expect(valid.textureBlob).not.toBeNull();
    expect(valid.thumbBlob).not.toBeNull();
  });
});
