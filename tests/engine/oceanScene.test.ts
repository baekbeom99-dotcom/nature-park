import { describe, it, expect } from 'vitest';
import { computeKelpOffsets, kelpOffsetAt } from '../../src/engine/render/OceanScene';

describe('OceanScene flora sway math', () => {
  it('pins kelp base at 0 offset and increases sway monotonically toward tip', () => {
    const offsets = computeKelpOffsets(10, 1.5, 0, 14, 1.1, 2.0, 0);
    expect(offsets).toHaveLength(10);
    expect(offsets[0]).toBeCloseTo(0, 5);
    expect(Math.abs(offsets[9])).toBeGreaterThan(Math.abs(offsets[3]));
  });

  it('root stays pinned for any time / impulse', () => {
    for (let t = 0; t < 10; t += 0.7) {
      expect(computeKelpOffsets(12, t, 1.3, 20, 1.4, -5, 30)[0]).toBe(0);
    }
  });

  it('bias + impulse push the tip in their direction when amplitude is 0', () => {
    const o = computeKelpOffsets(8, 3, 0, 0, 1, 4, 6);
    expect(o[7]).toBeCloseTo(10, 5);
    for (let i = 1; i < 8; i++) expect(o[i]).toBeGreaterThan(o[i - 1]);
  });

  it('scalar helper matches array version', () => {
    const arr = computeKelpOffsets(10, 2.2, 0.4, 14, 1.1, 2, 3);
    for (let i = 0; i < 10; i++) {
      expect(kelpOffsetAt(i, 10, 2.2, 0.4, 14, 1.1, 2, 3)).toBeCloseTo(arr[i], 10);
    }
  });
});
