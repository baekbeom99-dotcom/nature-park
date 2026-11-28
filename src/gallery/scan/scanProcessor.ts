import type { Vec2 } from '../../types/world';
import { renderTemplateLayers } from '../templates';
import { detectCornerMarkers } from './fiducial';
import {
  isConvexQuad,
  normalizeLightingFlatField,
  warpPerspectiveRGBA,
} from './homography';

const OUTPUT_SIZE = 512;

export interface ScanOptions {
  templateId: string;
  manualQuad?: [Vec2, Vec2, Vec2, Vec2];
  brightness?: number;
  saturation?: number;
}

export interface ScanResult {
  status: 'ok' | 'manual-required';
  templateId: string;
  detectedQuad: [Vec2, Vec2, Vec2, Vec2] | null;
  warnings: string[];
  textureCanvas: HTMLCanvasElement | null;
  textureBlob: Blob | null;
  thumbBlob: Blob | null;
}

function defaultSuggestedQuad(w: number, h: number): [Vec2, Vec2, Vec2, Vec2] {
  const padX = Math.round(w * 0.12);
  const padY = Math.round(h * 0.14);
  return [
    { x: padX, y: padY },
    { x: w - padX, y: padY },
    { x: w - padX, y: h - padY },
    { x: padX, y: h - padY },
  ];
}

function rgbaToGrayscale(rgba: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const gray = new Uint8Array(w * h);
  for (let i = 0; i < gray.length; i++) {
    const off = i * 4;
    gray[i] = Math.round(0.299 * rgba[off] + 0.587 * rgba[off + 1] + 0.114 * rgba[off + 2]);
  }
  return gray;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        resolve(blob ?? new Blob([], { type: 'image/png' }));
      }, 'image/png');
    } else {
      resolve(new Blob([], { type: 'image/png' }));
    }
  });
}

/**
 * Pure RGBA extraction pipeline (deterministic & jsdom-testable without real Canvas2D pixels):
 * 1) Warps `srcRgba` from `srcQuad` to a 512x512 square
 * 2) Normalizes lighting & white-balance + optional brightness/saturation
 * 3) Masks out background (`maskData[i] === 0` -> alpha = 0)
 */
export function extractCreatureRgba(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  srcQuad: [Vec2, Vec2, Vec2, Vec2],
  maskData: Uint8Array,
  opts: { size?: number; brightness?: number; saturation?: number } = {},
): Uint8ClampedArray {
  const size = opts.size ?? OUTPUT_SIZE;
  const warped = warpPerspectiveRGBA(srcRgba, srcW, srcH, size, size, srcQuad);
  const lit = normalizeLightingFlatField(warped, size, size, {
    brightness: opts.brightness,
    saturation: opts.saturation,
  });

  const total = size * size;
  for (let i = 0; i < total; i++) {
    const off = i * 4;
    if (maskData[i] === 0) {
      lit[off] = 0;
      lit[off + 1] = 0;
      lit[off + 2] = 0;
      lit[off + 3] = 0;
    } else {
      lit[off + 3] = 255;
    }
  }
  return lit;
}

export async function processScannedCanvas(
  sourceCanvas: HTMLCanvasElement,
  options: ScanOptions,
): Promise<ScanResult> {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx || srcW <= 0 || srcH <= 0) {
    return {
      status: 'manual-required',
      templateId: options.templateId,
      detectedQuad: defaultSuggestedQuad(Math.max(1, srcW), Math.max(1, srcH)),
      warnings: ['이미지 데이터를 읽을 수 없습니다.'],
      textureCanvas: null,
      textureBlob: null,
      thumbBlob: null,
    };
  }

  const srcImg = ctx.getImageData(0, 0, srcW, srcH);
  const warnings: string[] = [];
  let quad: [Vec2, Vec2, Vec2, Vec2] | null = null;

  if (options.manualQuad) {
    if (!isConvexQuad(options.manualQuad)) {
      return {
        status: 'manual-required',
        templateId: options.templateId,
        detectedQuad: defaultSuggestedQuad(srcW, srcH),
        warnings: ['선택한 네 모서리가 볼록 사각형이 아닙니다. 모서리를 다시 맞춰 주세요.'],
        textureCanvas: null,
        textureBlob: null,
        thumbBlob: null,
      };
    }
    quad = options.manualQuad;
  } else {
    const gray = rgbaToGrayscale(srcImg.data, srcW, srcH);
    const detected = detectCornerMarkers(gray, srcW, srcH);
    warnings.push(...detected.warnings);
    if (detected.quad && isConvexQuad(detected.quad)) {
      quad = detected.quad;
    } else {
      return {
        status: 'manual-required',
        templateId: options.templateId,
        detectedQuad: defaultSuggestedQuad(srcW, srcH),
        warnings:
          warnings.length > 0
            ? warnings
            : ['네 모서리 마커를 자동으로 찾지 못했습니다. 모서리를 직접 맞춰 주세요.'],
        textureCanvas: null,
        textureBlob: null,
        thumbBlob: null,
      };
    }
  }

  const layers = renderTemplateLayers(options.templateId, OUTPUT_SIZE);
  const extracted = extractCreatureRgba(srcImg.data, srcW, srcH, quad, layers.maskData, {
    size: OUTPUT_SIZE,
    brightness: options.brightness,
    saturation: options.saturation,
  });

  const outCanvas = document.createElement('canvas');
  outCanvas.width = OUTPUT_SIZE;
  outCanvas.height = OUTPUT_SIZE;
  const outCtx = outCanvas.getContext('2d');
  if (outCtx && typeof ImageData !== 'undefined') {
    const outImg = new ImageData(new Uint8ClampedArray(extracted), OUTPUT_SIZE, OUTPUT_SIZE);
    outCtx.putImageData(outImg, 0, 0);
    // Composite crisp vector outline over scanned colors so lines stay sharp
    outCtx.drawImage(layers.outlineCanvas, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
  }

  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = 128;
  thumbCanvas.height = 128;
  const thumbCtx = thumbCanvas.getContext('2d');
  if (thumbCtx) {
    thumbCtx.drawImage(outCanvas, 0, 0, 128, 128);
  }

  const [textureBlob, thumbBlob] = outCtx
    ? await Promise.all([canvasToBlob(outCanvas), canvasToBlob(thumbCanvas)])
    : [new Blob([], { type: 'image/png' }), new Blob([], { type: 'image/png' })];

  return {
    status: 'ok',
    templateId: options.templateId,
    detectedQuad: quad,
    warnings,
    textureCanvas: outCanvas,
    textureBlob,
    thumbBlob,
  };
}
