import { describe, it, expect } from 'vitest';
import { createRng, randRange } from '../../src/engine/core/rng';
import { clamp, lerp, lerpAngle, smoothstep } from '../../src/engine/core/vec2';
import { SpatialHash } from '../../src/engine/core/spatialHash';

describe('engine/core', () => {
  it('createRng produces deterministic sequence for same seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    const v = randRange(a, 10, 20);
    expect(v).toBeGreaterThanOrEqual(10);
    expect(v).toBeLessThanOrEqual(20);
  });

  it('vec2 helpers clamp, lerp, smoothstep, and shortest-arc lerpAngle', () => {
    expect(clamp(15, 0, 10)).toBe(10);
    expect(lerp(0, 10, 0.5)).toBe(5);
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5, 5);
    const mid = lerpAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5);
    expect(Math.abs(Math.abs(mid) - Math.PI)).toBeLessThan(0.01);
  });

  it('SpatialHash finds all items within radius and excludes distant ones', () => {
    const grid = new SpatialHash<{ id: string; x: number; y: number }>(80);
    grid.insert({ id: 'near', x: 100, y: 100 });
    grid.insert({ id: 'edge', x: 170, y: 100 });
    grid.insert({ id: 'far', x: 400, y: 400 });
    const hits = grid.query(100, 100, 80);
    expect(hits.map((h) => h.id).sort()).toEqual(['edge', 'near']);
  });
});
