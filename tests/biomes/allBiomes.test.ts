import { describe, expect, it } from 'vitest';
import { createDesertBiome } from '../../src/biomes/desert/desertBiome';
import { DESERT_SPECIES, DESERT_SPECIES_MAP } from '../../src/biomes/desert/species';
import { createGrasslandBiome } from '../../src/biomes/grassland/grasslandBiome';
import { GRASSLAND_SPECIES, GRASSLAND_SPECIES_MAP } from '../../src/biomes/grassland/species';
import { BIOME_BUNDLES, getBiomeBundle } from '../../src/biomes/registry';

describe('BIOME_BUNDLES & getBiomeBundle', () => {
  it('registers ocean, grassland, and desert bundles with complete species catalogs', () => {
    expect(BIOME_BUNDLES.map((b) => b.id)).toEqual(['ocean', 'grassland', 'desert']);

    const ocean = getBiomeBundle('ocean');
    expect(ocean.emoji).toBe('🌊');
    expect(ocean.species.length).toBe(14);

    const grassland = getBiomeBundle('grassland');
    expect(grassland.emoji).toBe('🌿');
    expect(grassland.species.length).toBe(6);

    const desert = getBiomeBundle('desert');
    expect(desert.emoji).toBe('🏜️');
    expect(desert.species.length).toBe(5);
  });
});

describe('Grassland Biome & Species', () => {
  it('defines the 6 grassland species with trophic roles, diets, and locomotion modes', () => {
    expect(GRASSLAND_SPECIES.map((s) => s.id)).toEqual([
      'clover-bush',
      'rabbit',
      'deer',
      'butterfly',
      'fox',
      'bluebird',
    ]);

    expect(GRASSLAND_SPECIES_MAP['clover-bush'].ecology.role).toBe('producer');
    expect(GRASSLAND_SPECIES_MAP['clover-bush'].locomotion.mode).toBe('anchored-sway');
    expect(GRASSLAND_SPECIES_MAP['clover-bush'].defaultSpawnCount).toBe(4);

    expect(GRASSLAND_SPECIES_MAP['rabbit'].ecology.role).toBe('herbivore');
    expect(GRASSLAND_SPECIES_MAP['rabbit'].locomotion.mode).toBe('hop');
    expect(GRASSLAND_SPECIES_MAP['rabbit'].ecology.dietSpeciesIds).toEqual([
      'clover-bush',
      'user-pellet',
    ]);

    expect(GRASSLAND_SPECIES_MAP['deer'].ecology.role).toBe('herbivore');
    expect(GRASSLAND_SPECIES_MAP['deer'].locomotion.mode).toBe('ground-walk');
    expect(GRASSLAND_SPECIES_MAP['deer'].paletteCategory).toBe('large');

    expect(GRASSLAND_SPECIES_MAP['butterfly'].ecology.role).toBe('herbivore');
    expect(GRASSLAND_SPECIES_MAP['butterfly'].locomotion.mode).toBe('fly-glide');
    expect(GRASSLAND_SPECIES_MAP['butterfly'].defaultSpawnCount).toBe(6);

    expect(GRASSLAND_SPECIES_MAP['fox'].ecology.role).toBe('carnivore');
    expect(GRASSLAND_SPECIES_MAP['fox'].ecology.sizeRank).toBe(3);
    expect(GRASSLAND_SPECIES_MAP['fox'].ecology.dietSpeciesIds).toEqual(['rabbit', 'user-pellet']);

    expect(GRASSLAND_SPECIES_MAP['bluebird'].ecology.role).toBe('omnivore');
    expect(GRASSLAND_SPECIES_MAP['bluebird'].locomotion.mode).toBe('fly-glide');
    expect(GRASSLAND_SPECIES_MAP['bluebird'].ecology.dietSpeciesIds).toEqual([
      'butterfly',
      'clover-bush',
      'user-pellet',
    ]);
  });

  it('provides 480 gravity, rolling hill heightmap [780..870], sky ceiling ~90, and bush/tree shelters', () => {
    const biome = createGrasslandBiome();
    expect(biome.id).toBe('grassland');
    expect(biome.physics.gravityY).toBe(480);

    for (let i = 0; i <= 100; i += 5) {
      const nx = i / 100;
      const gY = biome.terrain.getGroundY(nx);
      const cY = biome.terrain.getCeilingY(nx);
      const slope = biome.terrain.getSlopeRad(nx);
      expect(gY).toBeGreaterThanOrEqual(780);
      expect(gY).toBeLessThanOrEqual(870);
      expect(cY).toBeGreaterThanOrEqual(84);
      expect(cY).toBeLessThanOrEqual(96);
      expect(Math.abs(slope)).toBeLessThanOrEqual(Math.PI / 12 + 1e-6);
    }

    const shelters = biome.terrain.getShelterZones();
    expect(shelters.some((s) => s.tag === 'bush')).toBe(true);
    expect(shelters.some((s) => s.tag === 'tree')).toBe(true);

    const breeze = biome.physics.sampleFlowField(600, 400, 2.5);
    expect(Number.isFinite(breeze.x)).toBe(true);
    expect(Number.isFinite(breeze.y)).toBe(true);
  });
});

describe('Desert Biome & Species', () => {
  it('defines the 5 desert species with trophic roles, diets, and locomotion modes', () => {
    expect(DESERT_SPECIES.map((s) => s.id)).toEqual([
      'cactus-fruit',
      'fennec-fox',
      'camel',
      'desert-lizard',
      'desert-hawk',
    ]);

    expect(DESERT_SPECIES_MAP['cactus-fruit'].ecology.role).toBe('producer');
    expect(DESERT_SPECIES_MAP['cactus-fruit'].locomotion.mode).toBe('anchored-sway');
    expect(DESERT_SPECIES_MAP['cactus-fruit'].defaultSpawnCount).toBe(3);

    expect(DESERT_SPECIES_MAP['fennec-fox'].ecology.role).toBe('omnivore');
    expect(DESERT_SPECIES_MAP['fennec-fox'].ecology.dietSpeciesIds).toEqual([
      'desert-lizard',
      'cactus-fruit',
      'user-pellet',
    ]);

    expect(DESERT_SPECIES_MAP['camel'].ecology.role).toBe('herbivore');
    expect(DESERT_SPECIES_MAP['camel'].paletteCategory).toBe('large');

    expect(DESERT_SPECIES_MAP['desert-lizard'].ecology.role).toBe('herbivore');
    expect(DESERT_SPECIES_MAP['desert-lizard'].paletteCategory).toBe('bottom');

    expect(DESERT_SPECIES_MAP['desert-hawk'].ecology.role).toBe('carnivore');
    expect(DESERT_SPECIES_MAP['desert-hawk'].locomotion.mode).toBe('fly-glide');
    expect(DESERT_SPECIES_MAP['desert-hawk'].ecology.sizeRank).toBe(3);
  });

  it('provides 480 gravity, sand dune heightmap [790..885], and oasis/rock shelters', () => {
    const biome = createDesertBiome();
    expect(biome.id).toBe('desert');
    expect(biome.physics.gravityY).toBe(480);

    const eps = 1e-4;
    for (const u of [0.1, 0.35, 0.6, 0.85]) {
      const gY = biome.terrain.getGroundY(u);
      expect(gY).toBeGreaterThanOrEqual(790);
      expect(gY).toBeLessThanOrEqual(885);

      const numSlope = Math.atan(
        (biome.terrain.getGroundY(u + eps) - biome.terrain.getGroundY(u - eps)) /
          (2 * eps * biome.worldWidth),
      );
      expect(biome.terrain.getSlopeRad(u)).toBeCloseTo(numSlope, 3);
    }

    const shelters = biome.terrain.getShelterZones();
    expect(shelters.some((s) => s.tag === 'oasis')).toBe(true);
    expect(shelters.some((s) => s.tag === 'rock')).toBe(true);

    const thermal = biome.physics.sampleFlowField(900, 300, 4.0);
    expect(Number.isFinite(thermal.x)).toBe(true);
    expect(Number.isFinite(thermal.y)).toBe(true);
  });
});
