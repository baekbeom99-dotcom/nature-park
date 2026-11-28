import type {
  BiomePlugin,
  CreatureInstance,
  CreatureRecord,
  SpeciesDefinition,
  Vec2,
  WorldEvent,
} from '../../types/world';
import { clamp } from '../core/vec2';
import { bodyLength, createCreatureInstance, isWalker } from './behaviors';

export interface EcosystemStepParams {
  biome: BiomePlugin;
  speciesMap: Record<string, SpeciesDefinition>;
  creatures: CreatureInstance[];
  rng: () => number;
  dt: number;
  tick: number;
  maxPopulation: number;
  nextId: () => string;
  emit: (evt: WorldEvent) => void;
}

function isStudentArtwork(c: CreatureInstance): boolean {
  return c.record.source === 'digital' || c.record.source === 'scan';
}

function nearestShelter(biome: BiomePlugin, x: number, y: number): Vec2 {
  const zones = biome.terrain.getShelterZones();
  if (zones.length === 0) {
    return { x: x < biome.worldWidth * 0.5 ? 140 : biome.worldWidth - 140, y };
  }
  let best = zones[0];
  let bestD2 = Infinity;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    const d2 = (z.x - x) * (z.x - x) + (z.y - y) * (z.y - y);
    if (d2 < bestD2) {
      bestD2 = d2;
      best = z;
    }
  }
  return { x: best.x, y: best.y };
}

export function computeTrophicCounts(creatures: readonly CreatureInstance[]): {
  producer: number;
  herbivore: number;
  carnivore: number;
} {
  let producer = 0;
  let herbivore = 0;
  let carnivore = 0;
  for (let i = 0; i < creatures.length; i++) {
    const role = creatures[i].species.ecology.role;
    if (role === 'producer') producer++;
    else if (role === 'carnivore') carnivore++;
    else herbivore++; // herbivore + omnivore
  }
  return { producer, herbivore, carnivore };
}

export function stepEcosystem(params: EcosystemStepParams): boolean {
  const { biome, speciesMap, creatures, rng, dt, tick, maxPopulation, nextId, emit } = params;
  let populationChanged = false;

  // Count by species
  const counts = new Map<string, number>();
  for (let i = 0; i < creatures.length; i++) {
    const sid = creatures[i].species.id;
    counts.set(sid, (counts.get(sid) ?? 0) + 1);
  }

  // 1. Basal energy decay & student artwork predator-avoidance hiding
  for (let i = 0; i < creatures.length; i++) {
    const c = creatures[i];
    const eco = c.species.ecology;
    if (eco.role === 'producer') {
      c.energy = Math.min(1, c.energy + 0.05 * dt);
      continue;
    }
    const normDecay = eco.maxEnergy > 0 ? (eco.basalDecayPerSec / eco.maxEnergy) * dt : 0;
    c.energy = clamp(c.energy - normDecay, 0.08, 1);

    if (isStudentArtwork(c) && c.state !== 'hiding') {
      for (let j = 0; j < creatures.length; j++) {
        if (i === j) continue;
        const pred = creatures[j];
        if (!pred.species.ecology.dietSpeciesIds.includes(c.species.id)) continue;
        const dx = pred.pos.x - c.pos.x;
        const dy = pred.pos.y - c.pos.y;
        if (dx * dx + dy * dy < 200 * 200) {
          c.homePos = nearestShelter(biome, c.pos.x, c.pos.y);
          c.state = 'hiding';
          c.stateTimer = 3.0;
          c.tailKick = 1;
          emit({
            type: 'ECOLOGY_FEEDBACK',
            kind: 'hid',
            x: c.pos.x,
            y: c.pos.y,
            speciesId: c.species.id,
          });
          break;
        }
      }
    }
  }

  // 2. Hunting / grazing
  const removedIndices = new Set<number>();
  for (let i = 0; i < creatures.length; i++) {
    if (removedIndices.has(i)) continue;
    const c = creatures[i];
    const eco = c.species.ecology;
    if (eco.role === 'producer' || eco.dietSpeciesIds.length === 0) continue;
    if (c.state === 'fleeing' || c.state === 'hiding') continue;
    if (c.energy > 0.72 && c.hunger < 0.35) continue;

    // Find closest valid prey/producer (never target student artwork)
    let bestIdx = -1;
    let bestD2 = 440 * 440;
    for (let j = 0; j < creatures.length; j++) {
      if (i === j || removedIndices.has(j)) continue;
      const target = creatures[j];
      if (isStudentArtwork(target)) continue;
      if (target.state === 'hiding') continue;
      if (!eco.dietSpeciesIds.includes(target.species.id)) continue;

      const dx = target.pos.x - c.pos.x;
      const dy = target.pos.y - c.pos.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = j;
      }
    }

    if (bestIdx < 0) continue;
    const target = creatures[bestIdx];
    const dx = target.pos.x - c.pos.x;
    const dy = target.pos.y - c.pos.y;
    const dist = Math.hypot(dx, dy);
    const reach = (bodyLength(c) + bodyLength(target)) * 0.55 + 18;

    if (dist <= reach) {
      // Non-violent Pop consumption
      c.energy = Math.min(1, c.energy + 0.38);
      c.hunger = Math.max(0, c.hunger - 0.45);
      c.eatAnimTimer = 0.3;
      c.tailKick = 1;
      emit({
        type: 'ECOLOGY_FEEDBACK',
        kind: 'ate',
        x: target.pos.x,
        y: target.pos.y,
        speciesId: c.species.id,
      });

      const targetCount = counts.get(target.species.id) ?? 0;
      if (target.species.ecology.role === 'producer' && targetCount <= target.species.ecology.minPopulationFloor) {
        // Graze without removing the last floor producers
        target.energy = Math.max(0.2, target.energy - 0.25);
      } else {
        removedIndices.add(bestIdx);
        counts.set(target.species.id, Math.max(0, targetCount - 1));
        populationChanged = true;
      }
    } else if (dist > 1) {
      // Gentle pursuit steer
      const speed = Math.min(c.species.locomotion.maxSpeed, c.species.locomotion.cruiseSpeed * 1.35);
      c.vel.x += ((dx / dist) * speed - c.vel.x) * Math.min(1, 3.5 * dt);
      if (!isWalker(c.species)) {
        c.vel.y += ((dy / dist) * speed - c.vel.y) * Math.min(1, 3.5 * dt);
      }
    }
  }

  if (removedIndices.size > 0) {
    const sorted = Array.from(removedIndices).sort((a, b) => b - a);
    for (const idx of sorted) {
      creatures.splice(idx, 1);
    }
  }

  // 3. Reproduction (high energy)
  const newOffspring: CreatureInstance[] = [];
  for (let i = 0; i < creatures.length; i++) {
    const c = creatures[i];
    const eco = c.species.ecology;
    if (eco.role === 'producer') continue;
    if (c.ageSec < 12) continue;
    if (c.energy * eco.maxEnergy < eco.reproductionEnergyMin) continue;

    const spCount = counts.get(c.species.id) ?? 0;
    if (spCount >= eco.carryingCapacity) continue;
    if (creatures.length + newOffspring.length >= maxPopulation) break;

    c.energy = Math.max(0.3, c.energy - 0.35);
    const rec: CreatureRecord = {
      id: nextId(),
      schemaVersion: 1,
      speciesId: c.species.id,
      biomeId: biome.id,
      nickname: c.species.nameKo,
      source: 'offspring',
      visibility: 'active',
      textureRef: { kind: 'builtin' },
      scale: 0.78,
      createdAt: Date.now(),
    };
    const child = createCreatureInstance(rec, c.species, biome, rng, 'birth', {
      x: c.pos.x,
      y: c.pos.y,
    }, c.z);
    newOffspring.push(child);
    counts.set(c.species.id, spCount + 1);
    populationChanged = true;
    emit({
      type: 'ECOLOGY_FEEDBACK',
      kind: 'born',
      x: child.pos.x,
      y: child.pos.y,
      speciesId: c.species.id,
    });
  }
  for (const child of newOffspring) {
    creatures.push(child);
  }

  // 4. PopulationDirector: replenish species below minPopulationFloor every 30 ticks (1s)
  if (tick % 30 === 0) {
    for (const sp of Object.values(speciesMap)) {
      if (sp.biomeId !== biome.id) continue;
      const current = counts.get(sp.id) ?? 0;
      if (current < sp.ecology.minPopulationFloor && creatures.length < maxPopulation) {
        const rec: CreatureRecord = {
          id: nextId(),
          schemaVersion: 1,
          speciesId: sp.id,
          biomeId: biome.id,
          nickname: sp.nameKo,
          source: 'preset',
          visibility: 'active',
          textureRef: { kind: 'builtin' },
          scale: 1,
          createdAt: Date.now(),
        };
        const inst = createCreatureInstance(rec, sp, biome, rng, 'edge-swim-in');
        creatures.push(inst);
        counts.set(sp.id, current + 1);
        populationChanged = true;
        emit({
          type: 'ECOLOGY_FEEDBACK',
          kind: 'spawned',
          x: inst.pos.x,
          y: inst.pos.y,
          speciesId: sp.id,
        });
      }
    }
  }

  return populationChanged;
}
