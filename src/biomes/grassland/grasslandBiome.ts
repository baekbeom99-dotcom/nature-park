import { clamp } from '../../engine/core/vec2';
import type { BiomePlugin, ShelterZone, Vec2 } from '../../types/world';

export const GRASSLAND_WORLD_WIDTH = 1920;
export const GRASSLAND_WORLD_HEIGHT = 1080;

const MAX_SLOPE_RAD = Math.PI / 12; // ±15°

const GRASSLAND_SHELTER_ZONES: readonly ShelterZone[] = [
  {
    id: 'shelter-bush-left',
    tag: 'bush',
    x: 340,
    y: 805,
    radius: 120,
  },
  {
    id: 'shelter-oak-tree',
    tag: 'tree',
    x: 980,
    y: 745,
    radius: 150,
  },
  {
    id: 'shelter-bush-right',
    tag: 'bush',
    x: 1585,
    y: 815,
    radius: 125,
  },
];

function evalMeadowGroundY(u: number): number {
  // Smooth rolling meadow hills within [780, 870]
  const hillA = -30 * Math.sin(Math.PI * 1.6 * u + 0.25);
  const hillB = 12 * Math.cos(Math.PI * 3.2 * u - 0.3);
  return clamp(826 + hillA + hillB, 780, 870);
}

function evalMeadowDerivativeDu(u: number): number {
  const dHillA = -30 * Math.PI * 1.6 * Math.cos(Math.PI * 1.6 * u + 0.25);
  const dHillB = -12 * Math.PI * 3.2 * Math.sin(Math.PI * 3.2 * u - 0.3);
  return dHillA + dHillB;
}

export function createGrasslandBiome(): BiomePlugin {
  return {
    id: 'grassland',
    nameKo: '햇살 푸른 초원',
    worldWidth: GRASSLAND_WORLD_WIDTH,
    worldHeight: GRASSLAND_WORLD_HEIGHT,
    physics: {
      gravityY: 480,
      fluidDrag: 0.02,
      sampleFlowField(x: number, y: number, t: number): Vec2 {
        const nx = x / GRASSLAND_WORLD_WIDTH;
        const ny = y / GRASSLAND_WORLD_HEIGHT;
        // Gentle spring breeze across the meadow + soft thermal lift for butterflies/birds
        const vx =
          14 * Math.sin(t * 0.55 + nx * Math.PI * 1.4) +
          5 * Math.cos(t * 0.3 + ny * Math.PI);
        const vy = -3.5 * Math.sin(t * 0.7 + nx * Math.PI * 2.2) * (1 - clamp(ny, 0, 1) * 0.5);
        return { x: vx, y: vy };
      },
    },
    terrain: {
      getGroundY(normX: number): number {
        const u = clamp(normX, 0, 1);
        return evalMeadowGroundY(u);
      },
      getCeilingY(normX: number): number {
        const u = clamp(normX, 0, 1);
        return 90 + 4 * Math.sin(u * Math.PI * 2);
      },
      getSlopeRad(normX: number): number {
        const u = clamp(normX, 0, 1);
        const dyDx = evalMeadowDerivativeDu(u) / GRASSLAND_WORLD_WIDTH;
        return clamp(Math.atan(dyDx), -MAX_SLOPE_RAD, MAX_SLOPE_RAD);
      },
      getShelterZones(): ShelterZone[] {
        return GRASSLAND_SHELTER_ZONES.map((zone) => ({ ...zone }));
      },
    },
    foodPhysics: {
      terminalFallSpeedY: 145,
      settlesOnGround: true,
    },
    allowedLocomotions: ['ground-walk', 'hop', 'fly-glide', 'anchored-sway'],
  };
}
