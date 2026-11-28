import { clamp } from '../../engine/core/vec2';
import type { BiomePlugin, ShelterZone, Vec2 } from '../../types/world';

export const OCEAN_WORLD_WIDTH = 1920;
export const OCEAN_WORLD_HEIGHT = 1080;

const MAX_SLOPE_RAD = Math.PI / 12; // ±15°

const OCEAN_SHELTER_ZONES: readonly ShelterZone[] = [
  {
    id: 'shelter-center-arch',
    tag: 'arch',
    x: 960,
    y: 760,
    radius: 135,
  },
  {
    id: 'shelter-anemone-left',
    tag: 'anemone',
    x: 615,
    y: 745,
    radius: 110,
  },
  {
    id: 'shelter-anemone-colony',
    tag: 'anemone',
    x: 1715,
    y: 725,
    radius: 165,
  },
  {
    id: 'shelter-coral-left',
    tag: 'coral',
    x: 310,
    y: 475,
    radius: 120,
  },
];

function evalSeabedY(u: number): number {
  // Smooth sandy floor: slightly higher along left/right reef bases (~912..922)
  // and gently dipping into the central sandy clearing (~942..950), always within [905, 955].
  const basin = 28 * Math.sin(Math.PI * u);
  const rippleA = 5 * Math.sin(4 * Math.PI * u + 0.35);
  const rippleB = 3 * Math.cos(6 * Math.PI * u - 0.2);
  return clamp(916 + basin + rippleA + rippleB, 905, 955);
}

function evalSeabedDerivativeDu(u: number): number {
  const dBasin = 28 * Math.PI * Math.cos(Math.PI * u);
  const dRippleA = 20 * Math.PI * Math.cos(4 * Math.PI * u + 0.35);
  const dRippleB = -18 * Math.PI * Math.sin(6 * Math.PI * u - 0.2);
  return dBasin + dRippleA + dRippleB;
}

export function createOceanBiome(): BiomePlugin {
  return {
    id: 'ocean',
    nameKo: '푸른 산호 바다',
    worldWidth: OCEAN_WORLD_WIDTH,
    worldHeight: OCEAN_WORLD_HEIGHT,
    physics: {
      gravityY: 0,
      fluidDrag: 0.08,
      sampleFlowField(x: number, y: number, t: number): Vec2 {
        const nx = x / OCEAN_WORLD_WIDTH;
        const ny = y / OCEAN_WORLD_HEIGHT;
        // Gentle lateral current sway + subtle vertical swell
        const vx =
          9.5 * Math.sin(t * 0.45 + ny * Math.PI * 1.6) +
          3.5 * Math.cos(t * 0.23 + nx * Math.PI * 2.0);
        const vy =
          3.2 * Math.sin(t * 0.6 + nx * Math.PI * 2.4) * (1 - clamp(ny, 0, 1) * 0.4);
        return { x: vx, y: vy };
      },
    },
    terrain: {
      getGroundY(normX: number): number {
        const u = clamp(normX, 0, 1);
        return evalSeabedY(u);
      },
      getCeilingY(normX: number): number {
        const u = clamp(normX, 0, 1);
        return 130 + 4 * Math.sin(u * Math.PI * 2);
      },
      getSlopeRad(normX: number): number {
        const u = clamp(normX, 0, 1);
        const dyDx = evalSeabedDerivativeDu(u) / OCEAN_WORLD_WIDTH;
        return clamp(Math.atan(dyDx), -MAX_SLOPE_RAD, MAX_SLOPE_RAD);
      },
      getShelterZones(): ShelterZone[] {
        return OCEAN_SHELTER_ZONES.map((zone) => ({ ...zone }));
      },
    },
    foodPhysics: {
      terminalFallSpeedY: 30,
      settlesOnGround: true,
    },
    allowedLocomotions: [
      'swim-free',
      'swim-school',
      'vertical-bob',
      'bottom-walk',
      'anchored-sway',
    ],
  };
}
