import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../../src/engine/sim/SimulationWorld';
import type { BiomePlugin, CreatureRecord, SpeciesDefinition } from '../../src/types/world';

function createTestBiome(): BiomePlugin {
  return {
    id: 'ocean',
    nameKo: '바닷속',
    worldWidth: 1920,
    worldHeight: 1080,
    physics: {
      gravityY: 0,
      fluidDrag: 0.8,
      sampleFlowField: (_x, _y, t) => ({ x: Math.sin(t * 0.2) * 8, y: 0 }),
    },
    terrain: {
      getGroundY: (nx) => 930 + Math.sin(nx * Math.PI * 2) * 20,
      getCeilingY: () => 130,
      getSlopeRad: (nx) => Math.atan2(Math.cos(nx * Math.PI * 2) * 20 * Math.PI * 2, 1920),
      getShelterZones: () => [{ id: 'anemone-1', tag: 'anemone', x: 340, y: 800, radius: 140 }],
    },
    foodPhysics: { terminalFallSpeedY: 25, settlesOnGround: true },
    allowedLocomotions: ['swim-free', 'swim-school', 'bottom-walk'],
  };
}

function makeSpecies(overrides: Partial<SpeciesDefinition> & { id: string }): SpeciesDefinition {
  return {
    biomeId: 'ocean',
    nameKo: overrides.id,
    nameEn: overrides.id,
    description: '',
    paletteCategory: 'fish',
    defaultSpawnCount: 2,
    sizePx: 110,
    aspectRatio: 1.6,
    accentColor: '#2563eb',
    meshRig: {
      deformMode: 'spine-wave',
      cols: 12,
      rows: 4,
      uHinge: 0.3,
      tailAmp: 0.08,
      waveFrequency: 1.8,
      flipAxis: 'horizontal',
      anchor: { x: 0.4, y: 0.5 },
    },
    locomotion: {
      mode: 'swim-free',
      cruiseSpeed: 90,
      maxSpeed: 210,
      maxAccel: 260,
      maxTurnRateRad: 2.2,
      preferredBandY: [0.25, 0.72],
      depthRange: [0.35, 0.85],
    },
    personalityRange: { curiosity: [0.3, 0.7], shyness: [0.2, 0.6], territoriality: [0.1, 0.4] },
    ecology: {
      role: 'omnivore',
      sizeRank: 2,
      dietSpeciesIds: [],
      maxEnergy: 100,
      basalDecayPerSec: 0.4,
      reproductionEnergyMin: 85,
      reproductionCooldownSec: 30,
      carryingCapacity: 20,
      minPopulationFloor: 1,
    },
    ...overrides,
  };
}

function createTestSpeciesMap(): Record<string, SpeciesDefinition> {
  return {
    'blue-tang': makeSpecies({ id: 'blue-tang', defaultSpawnCount: 2 }),
    'school-fish': makeSpecies({
      id: 'school-fish',
      paletteCategory: 'school',
      defaultSpawnCount: 12,
      sizePx: 54,
      locomotion: {
        mode: 'swim-school',
        cruiseSpeed: 125,
        maxSpeed: 240,
        maxAccel: 320,
        maxTurnRateRad: 3.1,
        preferredBandY: [0.3, 0.65],
        depthRange: [0.2, 0.55],
        boids: { perceptionRadius: 85, separation: 1.6, alignment: 1.0, cohesion: 0.7 },
      },
    }),
    crab: makeSpecies({
      id: 'crab',
      paletteCategory: 'bottom',
      defaultSpawnCount: 2,
      sizePx: 86,
      aspectRatio: 1.3,
      meshRig: {
        deformMode: 'walk-bob',
        cols: 6,
        rows: 4,
        uHinge: 0.5,
        tailAmp: 0,
        waveFrequency: 2.0,
        flipAxis: 'none',
        anchor: { x: 0.5, y: 0.5 },
      },
      locomotion: {
        mode: 'bottom-walk',
        cruiseSpeed: 72,
        maxSpeed: 130,
        maxAccel: 280,
        maxTurnRateRad: 3,
        preferredBandY: [0.85, 0.95],
        depthRange: [0.7, 0.9],
      },
    }),
  };
}

describe('SimulationWorld', () => {
  it('maintains finite coordinates within biome bounds across 10,000 fixed ticks', () => {
    const world = new SimulationWorld(createTestBiome(), createTestSpeciesMap(), 12345);
    world.spawnInitialLineup();
    for (let i = 0; i < 10_000; i++) {
      world.step(1 / 30);
    }
    const { creatures } = world.getSnapshot();
    expect(creatures.length).toBeGreaterThan(10);
    for (const c of creatures) {
      expect(Number.isFinite(c.pos.x)).toBe(true);
      expect(Number.isFinite(c.pos.y)).toBe(true);
      expect(c.pos.x).toBeGreaterThanOrEqual(0);
      expect(c.pos.x).toBeLessThanOrEqual(1920);
      expect(c.pos.y).toBeGreaterThanOrEqual(80);
      expect(c.pos.y).toBeLessThanOrEqual(1080);
    }
  });

  it('drops food with cooldown/cap and creatures eat pellets', () => {
    const world = new SimulationWorld(createTestBiome(), createTestSpeciesMap(), 99);
    const events: string[] = [];
    world.onEvent((e) => {
      if (e.type === 'ECOLOGY_FEEDBACK') events.push(e.kind);
    });
    world.spawnInitialLineup();
    world.enqueue({ type: 'DROP_FOOD', normX: 0.5, normY: 0.25 });
    world.enqueue({ type: 'DROP_FOOD', normX: 0.6, normY: 0.25 }); // blocked by 0.35s cooldown
    world.step(1 / 30);
    const firstDropCount = world.getSnapshot().pellets.length;
    expect(firstDropCount).toBeGreaterThanOrEqual(5);
    expect(firstDropCount).toBeLessThanOrEqual(8);

    for (let i = 0; i < 600; i++) world.step(1 / 30);
    expect(events).toContain('ate');
  });

  it('archives student artwork instead of deleting and supports undo restore', () => {
    const world = new SimulationWorld(createTestBiome(), createTestSpeciesMap(), 7);
    const studentRecord: CreatureRecord = {
      id: 'student-1',
      schemaVersion: 1,
      speciesId: 'blue-tang',
      biomeId: 'ocean',
      nickname: '파랑이',
      studentName: '민수',
      source: 'digital',
      visibility: 'active',
      textureRef: { kind: 'builtin' },
      scale: 1,
      createdAt: Date.now(),
    };
    world.enqueue({
      type: 'SPAWN_CREATURES',
      records: [studentRecord],
      entry: 'bubble-pop',
    });
    world.step(1 / 30);
    world.enqueue({ type: 'ARCHIVE_OR_CLEAR', scope: 'all-to-archive' });
    world.step(1 / 30);
    expect(world.getSnapshot().creatures.length).toBe(0);
    expect(studentRecord.visibility).toBe('archived');

    world.enqueue({ type: 'RESTORE_LAST_CLEAR' });
    world.step(1 / 30);
    expect(world.getSnapshot().creatures.map((c) => c.record.id)).toContain('student-1');
    expect(studentRecord.visibility).toBe('active');
  });

  it('never evicts student artwork when enforcing population cap', () => {
    const world = new SimulationWorld(createTestBiome(), createTestSpeciesMap(), 11);
    world.spawnInitialLineup();
    const studentRecord: CreatureRecord = {
      id: 'student-keep',
      schemaVersion: 1,
      speciesId: 'blue-tang',
      biomeId: 'ocean',
      nickname: '민수물고기',
      studentName: '민수',
      source: 'digital',
      visibility: 'active',
      textureRef: { kind: 'builtin' },
      scale: 1,
      createdAt: Date.now(),
    };
    world.enqueue({ type: 'SPAWN_CREATURES', records: [studentRecord], entry: 'bubble-pop' });
    world.enqueue({ type: 'SET_MAX_POPULATION', maxPopulation: 10 });
    world.step(1 / 30);
    const snap = world.getSnapshot();
    expect(snap.creatures.length).toBe(10);
    expect(snap.creatures.map((c) => c.record.id)).toContain('student-keep');
  });

  it('supports deterministic fixed-timestep advanceFrame and hit testing', () => {
    const world = new SimulationWorld(createTestBiome(), createTestSpeciesMap(), 5);
    world.spawnInitialLineup();
    const alpha = world.advanceFrame(0.05);
    expect(alpha).toBeGreaterThanOrEqual(0);
    expect(alpha).toBeLessThanOrEqual(1);
    const first = world.getSnapshot().creatures[0];
    const hit = world.getCreatureAt(first.pos.x, first.pos.y, 12);
    expect(hit).not.toBeNull();
  });

  it('triggers a shark event every 90s that scares fish, catches 1 preset fish, and exits cleanly', () => {
    const world = new SimulationWorld(createTestBiome(), createTestSpeciesMap(), 77);
    world.spawnInitialLineup();
    const initialCount = world.getSnapshot().creatures.length;

    // Step 89s: shark still inactive
    for (let i = 0; i < 89 * 30; i++) world.step(1 / 30);
    expect(world.getSnapshot().shark.active).toBe(false);

    // Step 2 more seconds (past 90s): shark activates!
    for (let i = 0; i < 2 * 30; i++) world.step(1 / 30);
    expect(world.getSnapshot().shark.active).toBe(true);

    // Run until shark catches a fish and exits off-screen (within 20s)
    let sawCaught = false;
    let sawFleeing = false;
    for (let i = 0; i < 20 * 30; i++) {
      world.step(1 / 30);
      const snap = world.getSnapshot();
      if (snap.creatures.some((c) => c.state === 'fleeing')) sawFleeing = true;
      if (snap.shark.caughtSpeciesId) sawCaught = true;
      if (!snap.shark.active) break;
    }

    expect(sawFleeing).toBe(true);
    expect(sawCaught).toBe(true);
    expect(world.getSnapshot().shark.active).toBe(false);
    expect(world.getSnapshot().creatures.length).toBe(initialCount - 1);
  });
});
