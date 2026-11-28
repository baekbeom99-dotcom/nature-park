import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../../src/engine/sim/SimulationWorld';
import type { BiomePlugin, CreatureRecord, SpeciesDefinition, WorldEvent } from '../../src/types/world';

function createLandTestBiome(): BiomePlugin {
  return {
    id: 'grassland',
    nameKo: '초원',
    worldWidth: 1920,
    worldHeight: 1080,
    physics: {
      gravityY: 480,
      fluidDrag: 0.3,
      sampleFlowField: (_x, _y, t) => ({ x: Math.sin(t * 0.3) * 10, y: 0 }),
    },
    terrain: {
      getGroundY: (nx) => 820 + Math.sin(nx * Math.PI * 2) * 30,
      getCeilingY: () => 90,
      getSlopeRad: (nx) => Math.atan2(Math.cos(nx * Math.PI * 2) * 30 * Math.PI * 2, 1920),
      getShelterZones: () => [{ id: 'burrow-1', tag: 'burrow', x: 380, y: 820, radius: 140 }],
    },
    foodPhysics: { terminalFallSpeedY: 90, settlesOnGround: true },
    allowedLocomotions: ['anchored-sway', 'hop', 'ground-walk', 'fly-glide'],
  };
}

function makeSpecies(overrides: Partial<SpeciesDefinition> & { id: string }): SpeciesDefinition {
  return {
    biomeId: 'grassland',
    nameKo: overrides.id,
    nameEn: overrides.id,
    description: '',
    paletteCategory: 'fish',
    defaultSpawnCount: 2,
    sizePx: 90,
    aspectRatio: 1.4,
    accentColor: '#4ADE80',
    meshRig: {
      deformMode: 'walk-bob',
      cols: 6,
      rows: 4,
      uHinge: 0.5,
      tailAmp: 0,
      waveFrequency: 2.0,
      flipAxis: 'horizontal',
      anchor: { x: 0.5, y: 0.5 },
    },
    locomotion: {
      mode: 'ground-walk',
      cruiseSpeed: 85,
      maxSpeed: 180,
      maxAccel: 260,
      maxTurnRateRad: 2.5,
      preferredBandY: [0.7, 0.85],
      depthRange: [0.5, 0.85],
    },
    personalityRange: { curiosity: [0.3, 0.6], shyness: [0.3, 0.7], territoriality: [0.1, 0.4] },
    ecology: {
      role: 'herbivore',
      sizeRank: 2,
      dietSpeciesIds: ['clover-bush'],
      maxEnergy: 100,
      basalDecayPerSec: 0.4,
      reproductionEnergyMin: 82,
      reproductionCooldownSec: 25,
      carryingCapacity: 12,
      minPopulationFloor: 2,
    },
    ...overrides,
  };
}

function createEcosystemSpeciesMap(): Record<string, SpeciesDefinition> {
  return {
    'clover-bush': makeSpecies({
      id: 'clover-bush',
      paletteCategory: 'bottom',
      defaultSpawnCount: 4,
      locomotion: {
        mode: 'anchored-sway',
        cruiseSpeed: 0,
        maxSpeed: 0,
        maxAccel: 0,
        maxTurnRateRad: 0,
        preferredBandY: [0.75, 0.85],
        depthRange: [0.5, 0.8],
      },
      meshRig: {
        deformMode: 'anchored-sway',
        cols: 6,
        rows: 4,
        uHinge: 0.5,
        tailAmp: 0.04,
        waveFrequency: 1.0,
        flipAxis: 'none',
        anchor: { x: 0.5, y: 1.0 },
      },
      ecology: {
        role: 'producer',
        sizeRank: 1,
        dietSpeciesIds: [],
        maxEnergy: 100,
        basalDecayPerSec: 0,
        reproductionEnergyMin: 100,
        reproductionCooldownSec: 60,
        carryingCapacity: 10,
        minPopulationFloor: 3,
      },
    }),
    rabbit: makeSpecies({
      id: 'rabbit',
      defaultSpawnCount: 4,
      locomotion: {
        mode: 'hop',
        cruiseSpeed: 95,
        maxSpeed: 200,
        maxAccel: 280,
        maxTurnRateRad: 3.0,
        preferredBandY: [0.7, 0.85],
        depthRange: [0.55, 0.85],
      },
      ecology: {
        role: 'herbivore',
        sizeRank: 2,
        dietSpeciesIds: ['clover-bush'],
        maxEnergy: 100,
        basalDecayPerSec: 0.8,
        reproductionEnergyMin: 80,
        reproductionCooldownSec: 20,
        carryingCapacity: 10,
        minPopulationFloor: 2,
      },
    }),
    butterfly: makeSpecies({
      id: 'butterfly',
      paletteCategory: 'school',
      defaultSpawnCount: 4,
      sizePx: 64,
      locomotion: {
        mode: 'fly-glide',
        cruiseSpeed: 90,
        maxSpeed: 180,
        maxAccel: 240,
        maxTurnRateRad: 2.8,
        preferredBandY: [0.22, 0.55],
        depthRange: [0.35, 0.8],
      },
      ecology: {
        role: 'herbivore',
        sizeRank: 1,
        dietSpeciesIds: ['clover-bush'],
        maxEnergy: 100,
        basalDecayPerSec: 0.5,
        reproductionEnergyMin: 82,
        reproductionCooldownSec: 25,
        carryingCapacity: 12,
        minPopulationFloor: 2,
      },
    }),
    fox: makeSpecies({
      id: 'fox',
      defaultSpawnCount: 2,
      sizePx: 120,
      ecology: {
        role: 'carnivore',
        sizeRank: 3,
        dietSpeciesIds: ['rabbit'],
        maxEnergy: 100,
        basalDecayPerSec: 0.7,
        reproductionEnergyMin: 85,
        reproductionCooldownSec: 30,
        carryingCapacity: 5,
        minPopulationFloor: 1,
      },
    }),
  };
}

describe('Food-Web Ecosystem & Land Locomotion', () => {
  it('sustains all trophic levels and guarantees 100% student artwork survival across 6,000 ticks', () => {
    const world = new SimulationWorld(createLandTestBiome(), createEcosystemSpeciesMap(), 2026);
    const events: WorldEvent[] = [];
    world.onEvent((e) => events.push(e));

    world.spawnInitialLineup();
    const studentDigital: CreatureRecord = {
      id: 'student-rabbit-digital',
      schemaVersion: 1,
      speciesId: 'rabbit',
      biomeId: 'grassland',
      nickname: '민수토끼',
      studentName: '민수',
      source: 'digital',
      visibility: 'active',
      textureRef: { kind: 'builtin' },
      scale: 1,
      createdAt: Date.now(),
    };
    const studentScan: CreatureRecord = {
      id: 'student-rabbit-scan',
      schemaVersion: 1,
      speciesId: 'rabbit',
      biomeId: 'grassland',
      nickname: '지우토끼',
      studentName: '지우',
      source: 'scan',
      visibility: 'active',
      textureRef: { kind: 'builtin' },
      scale: 1,
      createdAt: Date.now(),
    };

    world.enqueue({
      type: 'SPAWN_CREATURES',
      records: [studentDigital, studentScan],
      entry: 'bubble-pop',
    });
    world.enqueue({ type: 'SET_ECOSYSTEM_ENABLED', enabled: true });

    for (let i = 0; i < 6000; i++) {
      world.step(1 / 30);
    }

    const snap = world.getSnapshot();
    const ids = snap.creatures.map((c) => c.record.id);
    expect(ids).toContain('student-rabbit-digital');
    expect(ids).toContain('student-rabbit-scan');

    const popEvents = events.filter((e) => e.type === 'POPULATION_CHANGED');
    const lastPop = popEvents[popEvents.length - 1];
    expect(lastPop?.type).toBe('POPULATION_CHANGED');
    if (lastPop?.type === 'POPULATION_CHANGED') {
      expect(lastPop.ecosystemEnabled).toBe(true);
      expect(lastPop.trophicCounts?.producer).toBeGreaterThan(0);
      expect(lastPop.trophicCounts?.herbivore).toBeGreaterThan(0);
      expect(lastPop.trophicCounts?.carnivore).toBeGreaterThan(0);
    }

    for (const c of snap.creatures) {
      expect(Number.isFinite(c.pos.x)).toBe(true);
      expect(Number.isFinite(c.pos.y)).toBe(true);
      expect(c.pos.x).toBeGreaterThanOrEqual(0);
      expect(c.pos.x).toBeLessThanOrEqual(1920);
      expect(c.pos.y).toBeGreaterThanOrEqual(80);
      expect(c.pos.y).toBeLessThanOrEqual(1080);
    }
  });
});
