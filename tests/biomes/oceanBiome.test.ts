import { describe, expect, it } from 'vitest';
import { createOceanBiome } from '../../src/biomes/ocean/oceanBiome';
import { OCEAN_SPECIES, OCEAN_SPECIES_MAP } from '../../src/biomes/ocean/species';

describe('OCEAN_SPECIES & OCEAN_SPECIES_MAP', () => {
  it('defines all 11 ocean species with expected categories, locomotion modes, and spawn counts', () => {
    const ids = OCEAN_SPECIES.map((s) => s.id);
    expect(ids).toEqual([
      'blue-tang',
      'butterfly-fish',
      'school-fish',
      'crab',
      'sea-turtle',
      'clownfish',
      'jellyfish',
      'pufferfish',
      'baby-whale',
      'octopus',
      'seahorse',
    ]);
    expect(OCEAN_SPECIES).toHaveLength(11);

    expect(OCEAN_SPECIES_MAP['blue-tang'].paletteCategory).toBe('fish');
    expect(OCEAN_SPECIES_MAP['blue-tang'].defaultSpawnCount).toBe(2);

    expect(OCEAN_SPECIES_MAP['butterfly-fish'].paletteCategory).toBe('fish');
    expect(OCEAN_SPECIES_MAP['butterfly-fish'].defaultSpawnCount).toBe(2);

    expect(OCEAN_SPECIES_MAP['school-fish'].paletteCategory).toBe('school');
    expect(OCEAN_SPECIES_MAP['school-fish'].defaultSpawnCount).toBe(14);
    expect(OCEAN_SPECIES_MAP['school-fish'].locomotion.mode).toBe('swim-school');
    expect(OCEAN_SPECIES_MAP['school-fish'].locomotion.boids).toBeDefined();

    expect(OCEAN_SPECIES_MAP['crab'].paletteCategory).toBe('bottom');
    expect(OCEAN_SPECIES_MAP['crab'].defaultSpawnCount).toBe(2);
    expect(OCEAN_SPECIES_MAP['crab'].locomotion.mode).toBe('bottom-walk');
    expect(OCEAN_SPECIES_MAP['crab'].meshRig.flipAxis).toBe('none');

    expect(OCEAN_SPECIES_MAP['sea-turtle'].paletteCategory).toBe('large');
    expect(OCEAN_SPECIES_MAP['sea-turtle'].defaultSpawnCount).toBe(1);

    expect(OCEAN_SPECIES_MAP['clownfish'].paletteCategory).toBe('fish');
    expect(OCEAN_SPECIES_MAP['clownfish'].defaultSpawnCount).toBe(3);
    expect(OCEAN_SPECIES_MAP['clownfish'].locomotion.territoryAnchorTag).toBe('anemone');

    expect(OCEAN_SPECIES_MAP['jellyfish'].paletteCategory).toBe('fish');
    expect(OCEAN_SPECIES_MAP['jellyfish'].locomotion.mode).toBe('vertical-bob');
    expect(OCEAN_SPECIES_MAP['jellyfish'].defaultSpawnCount).toBe(1);
    expect(OCEAN_SPECIES_MAP['jellyfish'].sizePx).toBe(88);
    expect(OCEAN_SPECIES_MAP['jellyfish'].aspectRatio).toBe(0.85);
    expect(OCEAN_SPECIES_MAP['jellyfish'].accentColor).toBe('#D8B4FE');
    expect(OCEAN_SPECIES_MAP['jellyfish'].meshRig.flipAxis).toBe('none');

    expect(OCEAN_SPECIES_MAP['pufferfish'].paletteCategory).toBe('fish');
    expect(OCEAN_SPECIES_MAP['pufferfish'].locomotion.mode).toBe('swim-free');
    expect(OCEAN_SPECIES_MAP['pufferfish'].defaultSpawnCount).toBe(1);
    expect(OCEAN_SPECIES_MAP['pufferfish'].sizePx).toBe(86);
    expect(OCEAN_SPECIES_MAP['pufferfish'].aspectRatio).toBe(1.15);
    expect(OCEAN_SPECIES_MAP['pufferfish'].accentColor).toBe('#FDE08D');

    expect(OCEAN_SPECIES_MAP['baby-whale'].paletteCategory).toBe('large');
    expect(OCEAN_SPECIES_MAP['baby-whale'].locomotion.mode).toBe('swim-free');
    expect(OCEAN_SPECIES_MAP['baby-whale'].defaultSpawnCount).toBe(1);
    expect(OCEAN_SPECIES_MAP['baby-whale'].sizePx).toBe(175);
    expect(OCEAN_SPECIES_MAP['baby-whale'].aspectRatio).toBe(1.55);
    expect(OCEAN_SPECIES_MAP['baby-whale'].accentColor).toBe('#93C5FD');

    expect(OCEAN_SPECIES_MAP['octopus'].paletteCategory).toBe('bottom');
    expect(OCEAN_SPECIES_MAP['octopus'].locomotion.mode).toBe('swim-free');
    expect(OCEAN_SPECIES_MAP['octopus'].locomotion.preferredBandY).toEqual([0.58, 0.82]);
    expect(OCEAN_SPECIES_MAP['octopus'].defaultSpawnCount).toBe(1);
    expect(OCEAN_SPECIES_MAP['octopus'].sizePx).toBe(94);
    expect(OCEAN_SPECIES_MAP['octopus'].aspectRatio).toBe(1.0);
    expect(OCEAN_SPECIES_MAP['octopus'].accentColor).toBe('#FCA5A5');
    expect(OCEAN_SPECIES_MAP['octopus'].meshRig.flipAxis).toBe('none');

    expect(OCEAN_SPECIES_MAP['seahorse'].paletteCategory).toBe('fish');
    expect(OCEAN_SPECIES_MAP['seahorse'].locomotion.mode).toBe('vertical-bob');
    expect(OCEAN_SPECIES_MAP['seahorse'].defaultSpawnCount).toBe(1);
    expect(OCEAN_SPECIES_MAP['seahorse'].sizePx).toBe(78);
    expect(OCEAN_SPECIES_MAP['seahorse'].aspectRatio).toBe(0.65);
    expect(OCEAN_SPECIES_MAP['seahorse'].accentColor).toBe('#6EE7B7');
  });

  it('maintains valid physical, mesh, personality, and ecological ranges for every species', () => {
    for (const species of OCEAN_SPECIES) {
      expect(species.biomeId).toBe('ocean');
      expect(species.sizePx).toBeGreaterThan(20);
      expect(species.aspectRatio).toBeGreaterThan(0.5);
      expect(species.locomotion.maxSpeed).toBeGreaterThan(species.locomotion.cruiseSpeed);
      expect(species.locomotion.preferredBandY[0]).toBeLessThan(
        species.locomotion.preferredBandY[1],
      );
      expect(species.locomotion.depthRange[0]).toBeLessThan(species.locomotion.depthRange[1]);
      expect(species.meshRig.cols).toBeGreaterThanOrEqual(4);
      expect(species.meshRig.rows).toBeGreaterThanOrEqual(2);
      expect(species.ecology.carryingCapacity).toBeGreaterThanOrEqual(
        species.ecology.minPopulationFloor,
      );
    }
  });
});

describe('createOceanBiome', () => {
  it('provides 1920x1080 ocean world dimensions, neutral buoyancy, and smooth seabed heightmap', () => {
    const biome = createOceanBiome();
    expect(biome.id).toBe('ocean');
    expect(biome.worldWidth).toBe(1920);
    expect(biome.worldHeight).toBe(1080);
    expect(biome.physics.gravityY).toBe(0);
    expect(biome.physics.fluidDrag).toBeGreaterThan(0);

    for (let i = -10; i <= 110; i += 1) {
      const normX = i / 100;
      const groundY = biome.terrain.getGroundY(normX);
      const ceilingY = biome.terrain.getCeilingY(normX);
      const slopeRad = biome.terrain.getSlopeRad(normX);

      expect(groundY).toBeGreaterThanOrEqual(905);
      expect(groundY).toBeLessThanOrEqual(955);
      expect(ceilingY).toBeGreaterThanOrEqual(124);
      expect(ceilingY).toBeLessThanOrEqual(136);
      expect(groundY).toBeGreaterThan(ceilingY + 700);
      expect(Math.abs(slopeRad)).toBeLessThanOrEqual(Math.PI / 12 + 1e-6);
    }
  });

  it('computes seabed slope consistent with numerical finite differences of getGroundY', () => {
    const biome = createOceanBiome();
    const eps = 1e-4;

    for (const u of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      const yPrev = biome.terrain.getGroundY(u - eps);
      const yNext = biome.terrain.getGroundY(u + eps);
      const numericSlope = Math.atan((yNext - yPrev) / (2 * eps * biome.worldWidth));
      expect(biome.terrain.getSlopeRad(u)).toBeCloseTo(numericSlope, 3);
    }
  });

  it('exposes rock arch and left/right anemone shelter zones without leaking mutable state', () => {
    const biome = createOceanBiome();
    const zones = biome.terrain.getShelterZones();

    const archZones = zones.filter((z) => z.tag === 'arch');
    const anemoneZones = zones.filter((z) => z.tag === 'anemone');

    expect(archZones.length).toBeGreaterThanOrEqual(1);
    expect(anemoneZones.length).toBeGreaterThanOrEqual(2);

    const leftAnemone = anemoneZones.some((z) => z.x < biome.worldWidth * 0.5);
    const rightAnemone = anemoneZones.some((z) => z.x > biome.worldWidth * 0.5);
    expect(leftAnemone).toBe(true);
    expect(rightAnemone).toBe(true);

    zones[0].x = -9999;
    expect(biome.terrain.getShelterZones()[0].x).not.toBe(-9999);
  });

  it('samples finite, gentle current vectors across the flow field', () => {
    const biome = createOceanBiome();
    for (const t of [0, 3.5, 12.8]) {
      const flow = biome.physics.sampleFlowField(960, 540, t);
      expect(Number.isFinite(flow.x)).toBe(true);
      expect(Number.isFinite(flow.y)).toBe(true);
      expect(Math.hypot(flow.x, flow.y)).toBeLessThan(25);
    }
  });
});
