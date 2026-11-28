import type { WorldCommand, WorldEvent } from '../types/world';

/** UI가 시뮬레이션 코어에 요구하는 최소 포트 (SimulationWorld가 구조적으로 만족). */
export interface WorldPort {
  enqueue(cmd: WorldCommand): void;
  onEvent?(cb: (e: WorldEvent) => void): () => void;
}

export function makeId(prefix: string): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return `${prefix}-${c.randomUUID()}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
