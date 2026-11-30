import type { TemplateLayers } from './templates';

const MAX_UNDO_STEPS = 40;

export function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) || 0;
    const g = parseInt(clean[1] + clean[1], 16) || 0;
    const b = parseInt(clean[2] + clean[2], 16) || 0;
    return [r, g, b];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return [0, 0, 0];
  return [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff];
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

export class ColoringEngine {
  readonly width: number;
  readonly height: number;
  readonly maskData: Uint8Array;
  readonly outlineCanvas: HTMLCanvasElement;
  readonly paintPixels: Uint8ClampedArray;
  readonly freeDraw: boolean;

  private readonly undoStack: Uint8ClampedArray[] = [];
  private readonly redoStack: Uint8ClampedArray[] = [];

  constructor(layers: TemplateLayers) {
    this.width = layers.width;
    this.height = layers.height;
    this.maskData = layers.maskData;
    this.outlineCanvas = layers.outlineCanvas;
    this.freeDraw = Boolean(layers.freeDraw);
    this.paintPixels = new Uint8ClampedArray(this.width * this.height * 4);
    // Initial white-filled base inside mask (or fully transparent for free-draw mode)
    this.resetBaseFill();
  }

  private resetBaseFill(): void {
    const total = this.width * this.height;
    if (this.freeDraw) {
      this.paintPixels.fill(0);
      return;
    }
    for (let i = 0; i < total; i++) {
      const off = i * 4;
      if (this.maskData[i] > 0) {
        this.paintPixels[off] = 255;
        this.paintPixels[off + 1] = 255;
        this.paintPixels[off + 2] = 255;
        this.paintPixels[off + 3] = 255;
      } else {
        this.paintPixels[off] = 0;
        this.paintPixels[off + 1] = 0;
        this.paintPixels[off + 2] = 0;
        this.paintPixels[off + 3] = 0;
      }
    }
  }

  /** Returns true if at least one visible pixel has been painted (useful in free-draw mode). */
  hasPaintedPixels(): boolean {
    if (!this.freeDraw) return true;
    for (let i = 3; i < this.paintPixels.length; i += 4) {
      if (this.paintPixels[i] > 0) return true;
    }
    return false;
  }

  /** Saves a snapshot of paintPixels onto the undo stack (up to 40 steps). */
  commitStep(): void {
    this.undoStack.push(new Uint8ClampedArray(this.paintPixels));
    if (this.undoStack.length > MAX_UNDO_STEPS) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(new Uint8ClampedArray(this.paintPixels));
    this.paintPixels.set(prev);
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(new Uint8ClampedArray(this.paintPixels));
    this.paintPixels.set(next);
    return true;
  }

  clear(): void {
    this.commitStep();
    this.resetBaseFill();
  }

  /**
   * Region-aware bucket fill using maskData region IDs (or BFS flood-fill on paintPixels in free-draw mode).
   */
  floodFill(x: number, y: number, hexColor: string): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return false;

    const [r, g, b] = parseHexColor(hexColor);

    if (this.freeDraw) {
      const startIdx = iy * this.width + ix;
      const startOff = startIdx * 4;
      const tr = this.paintPixels[startOff];
      const tg = this.paintPixels[startOff + 1];
      const tb = this.paintPixels[startOff + 2];
      const ta = this.paintPixels[startOff + 3];

      if (ta === 255 && tr === r && tg === g && tb === b) return false;

      this.commitStep();
      const visited = new Uint8Array(this.width * this.height);
      const queue = new Int32Array(this.width * this.height);
      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      const matches = (idx: number): boolean => {
        const o = idx * 4;
        return (
          Math.abs(this.paintPixels[o] - tr) <= 18 &&
          Math.abs(this.paintPixels[o + 1] - tg) <= 18 &&
          Math.abs(this.paintPixels[o + 2] - tb) <= 18 &&
          Math.abs(this.paintPixels[o + 3] - ta) <= 18
        );
      };

      while (head < tail) {
        const cur = queue[head++];
        const o = cur * 4;
        this.paintPixels[o] = r;
        this.paintPixels[o + 1] = g;
        this.paintPixels[o + 2] = b;
        this.paintPixels[o + 3] = 255;

        const cx = cur % this.width;
        const cy = (cur - cx) / this.width;
        if (cx > 0) {
          const n = cur - 1;
          if (!visited[n] && matches(n)) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cx < this.width - 1) {
          const n = cur + 1;
          if (!visited[n] && matches(n)) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cy > 0) {
          const n = cur - this.width;
          if (!visited[n] && matches(n)) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cy < this.height - 1) {
          const n = cur + this.width;
          if (!visited[n] && matches(n)) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }
      return true;
    }

    const regionId = this.maskData[iy * this.width + ix];
    if (regionId === 0) return false;

    this.commitStep();
    const total = this.width * this.height;
    let changed = false;

    for (let i = 0; i < total; i++) {
      if (this.maskData[i] === regionId) {
        const off = i * 4;
        if (
          this.paintPixels[off] !== r ||
          this.paintPixels[off + 1] !== g ||
          this.paintPixels[off + 2] !== b ||
          this.paintPixels[off + 3] !== 255
        ) {
          this.paintPixels[off] = r;
          this.paintPixels[off + 1] = g;
          this.paintPixels[off + 2] = b;
          this.paintPixels[off + 3] = 255;
          changed = true;
        }
      }
    }

    if (!changed) {
      this.undoStack.pop();
      return false;
    }
    return true;
  }

  /**
   * Draws an interpolated brush/eraser stroke clipped strictly to `maskData > 0`
   * (or anywhere on canvas in free-draw mode, where eraser paints transparent).
   */
  drawStroke(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    hexColor: string,
    isEraser = false,
  ): void {
    const [r, g, b] = isEraser
      ? this.freeDraw
        ? [0, 0, 0]
        : [255, 255, 255]
      : parseHexColor(hexColor);
    const a = isEraser && this.freeDraw ? 0 : 255;
    const rad = Math.max(1, radius);
    const radSq = rad * rad;
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, rad * 0.35)));

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;

      const minX = Math.max(0, Math.floor(cx - rad));
      const maxX = Math.min(this.width - 1, Math.ceil(cx + rad));
      const minY = Math.max(0, Math.floor(cy - rad));
      const maxY = Math.min(this.height - 1, Math.ceil(cy + rad));

      for (let py = minY; py <= maxY; py++) {
        const dy = py - cy;
        const rowOff = py * this.width;
        for (let px = minX; px <= maxX; px++) {
          const dx = px - cx;
          if (dx * dx + dy * dy > radSq) continue;
          const idx = rowOff + px;
          if (!this.freeDraw && this.maskData[idx] === 0) continue; // strict mask clipping
          const off = idx * 4;
          this.paintPixels[off] = r;
          this.paintPixels[off + 1] = g;
          this.paintPixels[off + 2] = b;
          this.paintPixels[off + 3] = a;
        }
      }
    }
  }

  /** Composites optional white paper background + paintPixels + outlineCanvas onto targetCanvas. */
  renderToCanvas(targetCanvas: HTMLCanvasElement, transparentBg = false): void {
    if (targetCanvas.width !== this.width) targetCanvas.width = this.width;
    if (targetCanvas.height !== this.height) targetCanvas.height = this.height;
    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, this.width, this.height);
    if (!transparentBg && !this.freeDraw) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, this.width, this.height);
    }

    const paintCanvas = document.createElement('canvas');
    paintCanvas.width = this.width;
    paintCanvas.height = this.height;
    const pCtx = paintCanvas.getContext('2d');
    if (pCtx && typeof ImageData !== 'undefined') {
      const img = new ImageData(new Uint8ClampedArray(this.paintPixels), this.width, this.height);
      pCtx.putImageData(img, 0, 0);
      ctx.drawImage(paintCanvas, 0, 0);
    }

    if (!this.freeDraw) {
      ctx.drawImage(this.outlineCanvas, 0, 0, this.width, this.height);
    }
  }

  /** Returns a tight-trimmed transparent-background RGBA canvas matching preset sprite proportions. */
  exportTextureCanvas(): HTMLCanvasElement {
    const raw = document.createElement('canvas');
    this.renderToCanvas(raw, true);

    // Find tight bounding box of the creature (+10px padding)
    let minX = this.width;
    let minY = this.height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < this.height; y++) {
      const row = y * this.width;
      for (let x = 0; x < this.width; x++) {
        const idx = row + x;
        const filled = this.freeDraw
          ? this.paintPixels[idx * 4 + 3] > 0
          : this.maskData[idx] > 0;
        if (filled) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX <= minX || maxY <= minY) {
      return raw;
    }

    const pad = 10;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(this.width - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(this.height - sy, maxY - minY + 1 + pad * 2);

    const trimmed = document.createElement('canvas');
    trimmed.width = sw;
    trimmed.height = sh;
    const tCtx = trimmed.getContext('2d');
    if (!tCtx) return raw;
    tCtx.drawImage(raw, sx, sy, sw, sh, 0, 0, sw, sh);
    return trimmed;
  }

  async exportBlobs(): Promise<{ textureBlob: Blob; thumbBlob: Blob }> {
    const texCanvas = this.exportTextureCanvas();
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = 128;
    thumbCanvas.height = 128;
    const tCtx = thumbCanvas.getContext('2d');
    if (tCtx) {
      tCtx.drawImage(texCanvas, 0, 0, 128, 128);
    }
    const [textureBlob, thumbBlob] = await Promise.all([
      canvasToBlob(texCanvas),
      canvasToBlob(thumbCanvas),
    ]);
    return { textureBlob, thumbBlob };
  }
}
