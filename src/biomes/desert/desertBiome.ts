import { clamp } from '../../engine/core/vec2';
import type { BiomePlugin, ShelterZone, Vec2 } from '../../types/world';

export const DESERT_WORLD_WIDTH = 1920;
export const DESERT_WORLD_HEIGHT = 1080;

const MAX_SLOPE_RAD = Math.PI / 12; // ±15°

const DESERT_SHELTER_ZONES: readonly ShelterZone[] = [
  {
    id: 'shelter-desert-rock-left',
    tag: 'rock',
    x: 360,
    y: 815,
    radius: 120,
  },
  {
    id: 'shelter-desert-oasis',
    tag: 'oasis',
    x: 1020,
    y: 835,
    radius: 150,
  },
  {
    id: 'shelter-desert-rock-right',
    tag: 'rock',
    x: 1610,
    y: 805,
    radius: 125,
  },
];

function evalDesertDuneY(u: number): number {
  // Smooth golden sand dunes within [790, 885]
  const duneA = -32 * Math.sin(Math.PI * 2.0 * u - 0.35);
  const duneB = 11 * Math.cos(Math.PI * 4.0 * u + 0.5);
  return clamp(838 + duneA + duneB, 790, 885);
}

function evalDesertDerivativeDu(u: number): number {
  const dDuneA = -32 * Math.PI * 2.0 * Math.cos(Math.PI * 2.0 * u - 0.35);
  const dDuneB = -11 * Math.PI * 4.0 * Math.sin(Math.PI * 4.0 * u + 0.5);
  return dDuneA + dDuneB;
}

export function createDesertBiome(): BiomePlugin {
  return {
    id: 'desert',
    nameKo: '황금빛 오아시스 사막',
    worldWidth: DESERT_WORLD_WIDTH,
    worldHeight: DESERT_WORLD_HEIGHT,
    physics: {
      gravityY: 480,
      fluidDrag: 0.015,
      sampleFlowField(x: number, y: number, t: number): Vec2 {
        const nx = x / DESERT_WORLD_WIDTH;
        const ny = y / DESERT_WORLD_HEIGHT;
        // Warm desert wind + rising thermal currents for soaring hawks
        const vx =
          16 * Math.sin(t * 0.42 + nx * Math.PI * 1.2) +
          6 * Math.cos(t * 0.25 + ny * Math.PI * 1.5);
        const vy = -5.5 * (0.5 + 0.5 * Math.sin(t * 0.5 + nx * Math.PI * 3.0)) * (1 - clamp(ny, 0, 1) * 0.35);
        return { x: vx, y: vy };
      },
    },
    terrain: {
      getGroundY(normX: number): number {
        const u = clamp(normX, 0, 1);
        return evalDesertDuneY(u);
      },
      getCeilingY(normX: number): number {
        const u = clamp(normX, 0, 1);
        return 85 + 3 * Math.cos(u * Math.PI * 2);
      },
      getSlopeRad(normX: number): number {
        const u = clamp(normX, 0, 1);
        const dyDx = evalDesertDerivativeDu(u) / DESERT_WORLD_WIDTH;
        return clamp(Math.atan(dyDx), -MAX_SLOPE_RAD, MAX_SLOPE_RAD);
      },
      getShelterZones(): ShelterZone[] {
        return DESERT_SHELTER_ZONES.map((zone) => ({ ...zone }));
      },
    },
    foodPhysics: {
      terminalFallSpeedY: 155,
      settlesOnGround: true,
    },
    allowedLocomotions: ['ground-walk', 'hop', 'fly-glide', 'burrow', 'anchored-sway'],
  };
}
