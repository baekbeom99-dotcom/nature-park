import { clamp, smoothstep } from '../core/vec2';

export interface SpinePoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

export interface SpineParams {
  /** Total body length in local pixels. */
  length: number;
  /** Number of columns along the spine (head=0 .. tail=cols-1). */
  cols: number;
  /** Accumulated wave phase in radians. */
  phase: number;
  /** Tail amplitude as a fraction of body length (e.g. 0.08). */
  tailAmp: number;
  /** Normalized hinge position along [0..1] where bending begins. */
  uHinge: number;
  /** Static C-curve bend angle in radians due to turning angular velocity. */
  turnBendRad: number;
  /** Optional out array to avoid per-frame allocations. */
  out?: SpinePoint[];
}

/**
 * Computes angle-accumulated carangiform spine points from head (+x) to tail (-x).
 * Using angle accumulation preserves segment lengths and body thickness during strong turns.
 */
export function computeSpinePoints(params: SpineParams): SpinePoint[] {
  const { length, cols, phase, tailAmp, uHinge, turnBendRad } = params;
  const n = Math.max(2, cols);
  const segLen = length / (n - 1);
  const waveNumber = Math.PI * 2 * 0.8;
  const ampPx = tailAmp * length;
  const hinge = clamp(uHinge, 0.05, 0.85);
  const out = params.out ?? new Array<SpinePoint>(n);
  out.length = n;

  // Compute lateral wave slope + turn curvature along u in [0, 1] (0 = head, 1 = tail).
  // Accumulate spine points toward -x (tail) from head at +0.4*length (or centered around 0).
  const headX = length * 0.5;
  let x = headX;
  let y = 0;

  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const w = Math.pow(smoothstep(hinge, 1, u), 1.6);
    const dwDu =
      i === 0
        ? 0
        : (Math.pow(smoothstep(hinge, 1, u), 1.6) -
            Math.pow(smoothstep(hinge, 1, (i - 1) / (n - 1)), 1.6)) *
          (n - 1);

    const waveAngle =
      (ampPx / Math.max(1, length)) *
      (dwDu * Math.sin(phase - waveNumber * u) - w * waveNumber * Math.cos(phase - waveNumber * u));
    const headYaw = 0.04 * (1 - u) * Math.sin(phase);
    const theta = clamp(turnBendRad * w + waveAngle + headYaw, -0.85, 0.85);

    // Spine moves from head (+x) toward tail (-x). Tangent pointing toward tail is (-cos(theta), -sin(theta)).
    const tx = -Math.cos(theta);
    const ty = -Math.sin(theta);
    // Normal pointing "up" in local space (perpendicular to forward +x).
    const nx = -Math.sin(theta);
    const ny = Math.cos(theta);

    if (!out[i]) {
      out[i] = { x, y, nx, ny };
    } else {
      out[i].x = x;
      out[i].y = y;
      out[i].nx = nx;
      out[i].ny = ny;
    }

    if (i < n - 1) {
      x += tx * segLen;
      y += ty * segLen;
    }
  }

  return out;
}

/**
 * Smoothly squashes horizontal scale from `fromFacing` (+1/-1) to `toFacing` through 0
 * over `progress` in [0, 1], giving a 2.5D "turning around" feel instead of an instant pop.
 */
export function computeSquashScaleX(
  progress: number,
  fromFacing: 1 | -1,
  toFacing: 1 | -1,
): number {
  if (fromFacing === toFacing || progress <= 0) return fromFacing;
  if (progress >= 1) return toFacing;
  const p = clamp(progress, 0, 1);
  return fromFacing * Math.cos(Math.PI * p);
}

/**
 * Deforms a PixiJS PlaneGeometry-compatible Float32Array vertex buffer in place
 * using precomputed spine points.
 *
 * PlaneGeometry stores vertices row-major: `row * cols + col`, where col=0 is left (-x, tail)
 * and col=cols-1 is right (+x, head). Note that `spine[0]` is head and `spine[cols-1]` is tail.
 */
export function applySpineToPlaneVertices(
  vertices: Float32Array,
  cols: number,
  rows: number,
  width: number,
  height: number,
  spine: readonly SpinePoint[],
): void {
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  for (let r = 0; r < rows; r++) {
    const v = rows > 1 ? r / (rows - 1) : 0.5;
    const localY = (v - 0.5) * height;
    for (let c = 0; c < cols; c++) {
      // Plane column 0 is tail (-halfW), column cols-1 is head (+halfW)
      const spineIdx = cols - 1 - c;
      const pt = spine[spineIdx];
      const idx = (r * cols + c) * 2;
      // Offset spine around center so anchor stays near (0, 0)
      vertices[idx] = pt.x - (halfW * 0.0) + pt.nx * localY;
      vertices[idx + 1] = pt.y + pt.ny * localY;
      // Clamp extreme distortion
      if (!Number.isFinite(vertices[idx])) vertices[idx] = ((c / (cols - 1)) - 0.5) * width;
      if (!Number.isFinite(vertices[idx + 1])) vertices[idx + 1] = clamp(localY, -halfH * 2, halfH * 2);
    }
  }
}
