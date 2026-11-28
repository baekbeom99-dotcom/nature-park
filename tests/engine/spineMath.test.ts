import { describe, it, expect } from 'vitest';
import {
  applySpineToPlaneVertices,
  computeSpinePoints,
  computeSquashScaleX,
} from '../../src/engine/anim/spineMath';

describe('SpineMesh math', () => {
  it('preserves segment lengths within 2% during strong swimming wave and turn bend', () => {
    const L = 160;
    const cols = 14;
    const expectedSeg = L / (cols - 1);
    const pts = computeSpinePoints({
      length: L,
      cols,
      phase: 2.4,
      tailAmp: 0.1,
      uHinge: 0.3,
      turnBendRad: 0.45,
    });
    expect(pts.length).toBe(cols);
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x;
      const dy = pts[i].y - pts[i - 1].y;
      const dist = Math.hypot(dx, dy);
      expect(Math.abs(dist - expectedSeg) / expectedSeg).toBeLessThan(0.02);
    }
  });

  it('squash-turn transitions smoothly from +1 to -1 through 0', () => {
    expect(computeSquashScaleX(0, 1, -1)).toBeCloseTo(1, 3);
    expect(computeSquashScaleX(0.5, 1, -1)).toBeCloseTo(0, 3);
    expect(computeSquashScaleX(1, 1, -1)).toBeCloseTo(-1, 3);
  });

  it('applies spine points to MeshPlane vertex buffer in-place', () => {
    const cols = 6;
    const rows = 3;
    const verts = new Float32Array(cols * rows * 2);
    const pts = computeSpinePoints({
      length: 100,
      cols,
      phase: 1.0,
      tailAmp: 0.08,
      uHinge: 0.3,
      turnBendRad: 0,
    });
    applySpineToPlaneVertices(verts, cols, rows, 100, 50, pts);
    // Head column (cols - 1) should sit near +50 on X (within small headYaw normal offset)
    const headTopX = verts[((0 * cols) + (cols - 1)) * 2];
    expect(Math.abs(headTopX - 50)).toBeLessThan(3);
  });
});
