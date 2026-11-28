import type { BiomeId, BiomePlugin, SpeciesDefinition } from '../types/world';
import { createDesertBiome } from './desert/desertBiome';
import { DESERT_SPECIES, DESERT_SPECIES_MAP } from './desert/species';
import { createGrasslandBiome } from './grassland/grasslandBiome';
import { GRASSLAND_SPECIES, GRASSLAND_SPECIES_MAP } from './grassland/species';
import { createOceanBiome } from './ocean/oceanBiome';
import { OCEAN_SPECIES, OCEAN_SPECIES_MAP } from './ocean/species';

export interface BiomeBundle {
  id: BiomeId;
  nameKo: string;
  emoji: string;
  createBiome: () => BiomePlugin;
  species: SpeciesDefinition[];
  speciesMap: Record<string, SpeciesDefinition>;
}

export const BIOME_BUNDLES: BiomeBundle[] = [
  {
    id: 'ocean',
    nameKo: '바다',
    emoji: '🌊',
    createBiome: createOceanBiome,
    species: OCEAN_SPECIES,
    speciesMap: OCEAN_SPECIES_MAP,
  },
  {
    id: 'grassland',
    nameKo: '초원',
    emoji: '🌿',
    createBiome: createGrasslandBiome,
    species: GRASSLAND_SPECIES,
    speciesMap: GRASSLAND_SPECIES_MAP,
  },
  {
    id: 'desert',
    nameKo: '사막',
    emoji: '🏜️',
    createBiome: createDesertBiome,
    species: DESERT_SPECIES,
    speciesMap: DESERT_SPECIES_MAP,
  },
];

const BUNDLE_BY_ID: Record<BiomeId, BiomeBundle> = {
  ocean: BIOME_BUNDLES[0],
  grassland: BIOME_BUNDLES[1],
  desert: BIOME_BUNDLES[2],
};

export const ALL_SPECIES_MAP: Record<string, SpeciesDefinition> = {
  ...OCEAN_SPECIES_MAP,
  ...GRASSLAND_SPECIES_MAP,
  ...DESERT_SPECIES_MAP,
};

export function getBiomeBundle(id: BiomeId): BiomeBundle {
  return BUNDLE_BY_ID[id] ?? BUNDLE_BY_ID.ocean;
}
