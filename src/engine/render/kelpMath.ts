/**
 * Pure flora sway math (no pixi imports so it is testable in jsdom).
 *
 * offset_i = A·u^1.6·sin(ωt + φ − 0.35i) + bias·u² + impulse·u²,  u = i/(N−1)
 * i = 0 is the root (always 0), the tip has the largest excursion.
 */
export function kelpOffsetAt(
  i: number,
  points: number,
  timeSec: number,
  phase: number,
  amplitude: number,
  omega: number,
  currentBias: number,
  impulse: number,
): number {
  if (points <= 1 || i <= 0) return 0;
  const u = i / (points - 1);
  const u2 = u * u;
  return (
    amplitude * Math.pow(u, 1.6) * Math.sin(omega * timeSec + phase - 0.35 * i) +
    (currentBias + impulse) * u2
  );
}

export function computeKelpOffsets(
  points: number,
  timeSec: number,
  phase: number,
  amplitude: number,
  omega: number,
  currentBias: number,
  impulse: number,
): number[] {
  const out = new Array<number>(Math.max(0, points));
  for (let i = 0; i < points; i++) {
    out[i] = kelpOffsetAt(i, points, timeSec, phase, amplitude, omega, currentBias, impulse);
  }
  return out;
}
