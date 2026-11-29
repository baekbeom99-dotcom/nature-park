/**
 * Headless fixed-timestep (30Hz) simulation world.
 *
 * Pure TypeScript, renderer-agnostic, deterministic (Mulberry32 PRNG).
 * All state mutations flow through CommandQueue -> step(dt) so future
 * Web Worker or multi-device authority sync can reuse the same contract.
 */
import type {
  BiomePlugin,
  CreatureInstance,
  CreatureRecord,
  FoodPellet,
  SpeciesDefinition,
  Vec2,
  WorldCommand,
  WorldEvent,
} from '../../types/world';
import { createRng, randRange } from '../core/rng';
import { SpatialHash, type SpatialItem } from '../core/spatialHash';
import { clamp, normalizeAngle } from '../core/vec2';
import {
  applyRipple,
  bodyLength,
  createCreatureInstance,
  isWalker,
  SIM_DT,
  swimBounds,
  updateAnchored,
  updateSwimmer,
  updateWalker,
  type BehaviorContext,
  type NeighborEntry,
  type SpawnEntry,
} from './behaviors';
import { computeTrophicCounts, stepEcosystem } from './ecosystem';

const MAX_STEPS_PER_FRAME = 5;
const MAX_FRAME_DELTA_SEC = 0.25;
const FOOD_DROP_COOLDOWN_SEC = 0.35;
const MAX_ACTIVE_PELLETS = 45;
const PELLET_MAX_AGE_SEC = 40;
const PELLET_SETTLED_MAX_AGE_SEC = 15;
const DEFAULT_MAX_POPULATION = 60;
const HARD_MAX_POPULATION = 120;
const POPULATION_EVENT_INTERVAL_TICKS = 8; // ~3.75Hz at 30Hz

interface FoodSpatialItem extends SpatialItem {
  pellet: FoodPellet;
}

interface SchoolLeader {
  pos: Vec2;
  angle: number;
  timer: number;
}

interface ClearBackup {
  creatures: CreatureInstance[];
  scope: 'presets-only' | 'all-to-archive';
}

export interface SharkState {
  active: boolean;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  phase: 'chase' | 'carry-out';
  targetCreatureId: string | null;
  caughtSpeciesId: string | null;
  chompTimer: number;
  chaseElapsedSec: number;
}

export interface WorldSnapshot {
  creatures: CreatureInstance[];
  pellets: FoodPellet[];
  shark: SharkState;
  tick: number;
  timeSec: number;
}

const SHARK_INTERVAL_SEC = 90;

export class SimulationWorld {
  readonly biome: BiomePlugin;
  readonly speciesMap: Record<string, SpeciesDefinition>;

  private readonly rng: () => number;
  private readonly commandQueue: WorldCommand[] = [];
  private readonly listeners = new Set<(e: WorldEvent) => void>();
  private readonly creatures: CreatureInstance[] = [];
  private readonly pellets: FoodPellet[] = [];
  private readonly pelletById = new Map<string, FoodPellet>();
  private readonly creatureGrid = new SpatialHash<NeighborEntry>(80);
  private readonly foodGrid = new SpatialHash<FoodSpatialItem>(100);
  private readonly creatureQueryBuf: NeighborEntry[] = [];
  private readonly foodQueryBuf: FoodSpatialItem[] = [];
  private readonly foodQueryOut: FoodPellet[] = [];
  private readonly schoolLeaders = new Map<string, SchoolLeader>();

  private tickCount = 0;
  private timeSec = 0;
  private accumulator = 0;
  private timeScale = 1;
  private maxPopulation = DEFAULT_MAX_POPULATION;
  private lastFoodDropTime = -10;
  private nextEntitySeq = 1;
  private nextPelletSeq = 1;
  private populationDirty = false;
  private ecosystemEnabled = false;
  private lastClearBackup: ClearBackup | null = null;
  private sharkCooldownSec = SHARK_INTERVAL_SEC;
  private readonly shark: SharkState = {
    active: false,
    x: -300,
    y: 340,
    prevX: -300,
    prevY: 340,
    vx: 0,
    vy: 0,
    facing: 1,
    phase: 'chase',
    targetCreatureId: null,
    caughtSpeciesId: null,
    chompTimer: 0,
    chaseElapsedSec: 0,
  };

  constructor(
    biome: BiomePlugin,
    speciesMap: Record<string, SpeciesDefinition>,
    seed = 20261128,
  ) {
    this.biome = biome;
    this.speciesMap = speciesMap;
    this.rng = createRng(seed);
  }

  enqueue(cmd: WorldCommand): void {
    this.commandQueue.push(cmd);
  }

  onEvent(cb: (e: WorldEvent) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private emit(evt: WorldEvent): void {
    for (const cb of this.listeners) {
      cb(evt);
    }
  }

  spawnInitialLineup(): void {
    const W = this.biome.worldWidth;
    const H = this.biome.worldHeight;
    const records: CreatureRecord[] = [];
    for (const species of Object.values(this.speciesMap)) {
      if (species.biomeId !== this.biome.id) continue;
      for (let i = 0; i < species.defaultSpawnCount; i++) {
        records.push({
          id: `preset-${species.id}-${this.nextEntitySeq++}`,
          schemaVersion: 1,
          speciesId: species.id,
          biomeId: this.biome.id,
          nickname: species.nameKo,
          source: 'preset',
          visibility: 'active',
          textureRef: { kind: 'builtin' },
          scale: 1,
          createdAt: 0,
        });
      }
    }
    for (const rec of records) {
      const sp = this.speciesMap[rec.speciesId];
      if (!sp) continue;
      const at: Vec2 | undefined =
        sp.locomotion.mode === 'swim-school'
          ? { x: W * 0.55 + randRange(this.rng, -160, 160), y: H * 0.45 + randRange(this.rng, -60, 60) }
          : undefined;
      const inst = createCreatureInstance(rec, sp, this.biome, this.rng, 'lineup', at);
      this.creatures.push(inst);
    }
    this.populationDirty = true;
    this.emitPopulation();
  }

  advanceFrame(frameDeltaSec: number): number {
    this.drainCommands();
    if (this.timeScale <= 0) {
      return 0;
    }
    const clamped = clamp(frameDeltaSec, 0, MAX_FRAME_DELTA_SEC) * this.timeScale;
    this.accumulator += clamped;

    let steps = 0;
    while (this.accumulator >= SIM_DT && steps < MAX_STEPS_PER_FRAME) {
      this.step(SIM_DT);
      this.accumulator -= SIM_DT;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME && this.accumulator >= SIM_DT) {
      // Spiral-of-death guard: discard excess accumulated time.
      this.accumulator = 0;
    }
    return clamp(this.accumulator / SIM_DT, 0, 1);
  }

  step(dt: number = SIM_DT): void {
    this.drainCommands();

    if (this.timeScale <= 0) {
      return;
    }

    this.tickCount++;
    this.timeSec += dt;

    // 1. Snapshot prev positions/headings for render interpolation.
    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      c.prevPos.x = c.pos.x;
      c.prevPos.y = c.pos.y;
      c.prevHeadingRad = c.headingRad;
    }

    // 2. Advance food pellets & rebuild spatial hashes.
    this.updatePellets(dt);
    this.rebuildSpatialHashes();
    this.updateSchoolLeaders(dt);

    // 3. Step creature behaviors.
    const ctx = this.createBehaviorContext();
    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      const mode = c.species.locomotion.mode;
      if (mode === 'anchored-sway') {
        updateAnchored(c, dt);
      } else if (isWalker(c.species)) {
        updateWalker(c, ctx, dt);
      } else {
        updateSwimmer(c, ctx, dt);
      }
    }

    // 4. Periodic 90s Shark event in Ocean biome
    if (this.biome.id === 'ocean') {
      this.updateShark(dt);
    }

    // 5. Optional food-web ecosystem simulation
    if (this.ecosystemEnabled) {
      const ecoChanged = stepEcosystem({
        biome: this.biome,
        speciesMap: this.speciesMap,
        creatures: this.creatures,
        rng: this.rng,
        dt,
        tick: this.tickCount,
        maxPopulation: this.maxPopulation,
        nextId: () => `eco-${this.biome.id}-${this.nextEntitySeq++}`,
        emit: (evt) => this.emit(evt),
      });
      if (ecoChanged) {
        this.populationDirty = true;
      }
    }

    // 6. Emit throttled population updates.
    if (this.populationDirty && this.tickCount % POPULATION_EVENT_INTERVAL_TICKS === 0) {
      this.emitPopulation();
      this.populationDirty = false;
    }
  }

  /** Manually or periodically triggers a dramatic Shark appearance across the Ocean! */
  triggerShark(): void {
    if (this.biome.id !== 'ocean' || this.shark.active) return;
    const W = this.biome.worldWidth;
    const fromLeft = this.rng() < 0.5;
    const startX = fromLeft ? -220 : W + 220;
    const startY = randRange(this.rng, 250, 480);

    // Pick 1 preset small/medium swimming fish (never student artwork or large creatures!)
    const preyPool = this.creatures.filter(
      (c) =>
        c.record.source === 'preset' &&
        c.species.locomotion.mode !== 'bottom-walk' &&
        c.species.paletteCategory !== 'large',
    );
    const target = preyPool.length > 0 ? preyPool[Math.floor(this.rng() * preyPool.length)] : null;

    this.shark.active = true;
    this.shark.x = startX;
    this.shark.y = startY;
    this.shark.prevX = startX;
    this.shark.prevY = startY;
    this.shark.facing = fromLeft ? 1 : -1;
    this.shark.vx = this.shark.facing * 260;
    this.shark.vy = 0;
    this.shark.phase = target ? 'chase' : 'carry-out';
    this.shark.targetCreatureId = target ? target.record.id : null;
    this.shark.caughtSpeciesId = null;
    this.shark.chompTimer = 0;
    this.shark.chaseElapsedSec = 0;
    this.sharkCooldownSec = SHARK_INTERVAL_SEC;
  }

  private updateShark(dt: number): void {
    const s = this.shark;
    if (!s.active) {
      this.sharkCooldownSec -= dt;
      if (this.sharkCooldownSec <= 0) {
        this.triggerShark();
      }
      return;
    }

    s.prevX = s.x;
    s.prevY = s.y;
    if (s.chompTimer > 0) {
      s.chompTimer = Math.max(0, s.chompTimer - dt);
    }

    // Scare nearby creatures so they panic and flee away from the shark!
    const scareR = 520;
    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      const dx = c.pos.x - s.x;
      const dy = c.pos.y - s.y;
      if (dx * dx + dy * dy < scareR * scareR) {
        c.state = 'fleeing';
        c.stateTimer = Math.max(c.stateTimer, 1.8);
        c.fleeOrigin = { x: s.x, y: s.y };
        c.targetFoodId = null;
      }
    }

    const W = this.biome.worldWidth;
    if (s.phase === 'chase') {
      s.chaseElapsedSec += dt;
      const targetIdx = s.targetCreatureId
        ? this.creatures.findIndex((c) => c.record.id === s.targetCreatureId)
        : -1;
      const target = targetIdx >= 0 ? this.creatures[targetIdx] : null;

      if (!target || s.chaseElapsedSec > 8.0) {
        s.phase = 'carry-out';
        s.vx = s.facing * 310;
        s.vy = -18;
      } else {
        const dx = target.pos.x - s.x;
        const dy = target.pos.y - s.y;
        const d = Math.hypot(dx, dy) || 1;
        const speed = 305;
        const desiredVx = (dx / d) * speed;
        const desiredVy = (dy / d) * speed;
        s.vx += (desiredVx - s.vx) * Math.min(1, dt * 4.5);
        s.vy += (desiredVy - s.vy) * Math.min(1, dt * 4.5);
        if (Math.abs(s.vx) > 20) s.facing = s.vx >= 0 ? 1 : -1;

        if (d < 72) {
          // Chomp! Catch the preset fish and carry it away off-screen!
          s.caughtSpeciesId = target.species.id;
          s.chompTimer = 0.65;
          s.phase = 'carry-out';
          this.creatures.splice(targetIdx, 1);
          this.populationDirty = true;
          // Swim swiftly out toward whichever edge is ahead
          s.vx = s.facing * 320;
          s.vy = -25;
        }
      }
    } else {
      // Carry-out: cruise swiftly off the screen edge
      const exitDir = s.facing;
      s.vx += (exitDir * 335 - s.vx) * Math.min(1, dt * 3);
      s.vy += (-15 - s.vy) * Math.min(1, dt * 2);
    }

    s.x += s.vx * dt;
    s.y = clamp(s.y + s.vy * dt, 150, this.biome.worldHeight - 200);

    if (s.phase === 'carry-out' && (s.x < -340 || s.x > W + 340)) {
      s.active = false;
      s.targetCreatureId = null;
      s.caughtSpeciesId = null;
      this.sharkCooldownSec = SHARK_INTERVAL_SEC;
    }
  }

  getSnapshot(): WorldSnapshot {
    return {
      creatures: this.creatures,
      pellets: this.pellets,
      shark: this.shark,
      tick: this.tickCount,
      timeSec: this.timeSec,
    };
  }

  getCreatureById(id: string): CreatureInstance | null {
    for (let i = 0; i < this.creatures.length; i++) {
      if (this.creatures[i].record.id === id) return this.creatures[i];
    }
    return null;
  }

  getCreatureAt(worldX: number, worldY: number, padPx = 12): CreatureInstance | null {
    // Prefer higher-z (closer/foreground) creatures first.
    let best: CreatureInstance | null = null;
    let bestZ = -Infinity;
    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      const len = bodyLength(c);
      const halfW = len * 0.52 + padPx;
      const halfH = (len / Math.max(0.3, c.species.aspectRatio)) * 0.55 + padPx;
      const dx = worldX - c.pos.x;
      const dy = worldY - c.pos.y;
      const norm = (dx * dx) / (halfW * halfW) + (dy * dy) / (halfH * halfH);
      if (norm <= 1 && c.z > bestZ) {
        best = c;
        bestZ = c.z;
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // Command handling
  // -------------------------------------------------------------------------
  private drainCommands(): void {
    while (this.commandQueue.length > 0) {
      const cmd = this.commandQueue.shift()!;
      switch (cmd.type) {
        case 'SPAWN_CREATURES':
          this.handleSpawn(cmd.records, cmd.at, cmd.entry);
          break;
        case 'DROP_FOOD':
          this.handleDropFood(cmd.normX, cmd.normY);
          break;
        case 'TRIGGER_RIPPLE':
          this.handleRipple(cmd.normX, cmd.normY);
          break;
        case 'ARCHIVE_OR_CLEAR':
          this.handleClear(cmd.scope);
          break;
        case 'RESTORE_LAST_CLEAR':
          this.handleRestoreClear();
          break;
        case 'SET_TIME_SCALE':
          this.timeScale = clamp(cmd.timeScale, 0, 4);
          break;
        case 'SET_MAX_POPULATION':
          this.maxPopulation = clamp(Math.round(cmd.maxPopulation), 10, HARD_MAX_POPULATION);
          this.enforcePopulationCap();
          break;
        case 'SET_ECOSYSTEM_ENABLED':
          this.ecosystemEnabled = cmd.enabled;
          this.emitPopulation();
          break;
        case 'RESET_DEFAULT_LINEUP':
          this.creatures.length = 0;
          this.pellets.length = 0;
          this.pelletById.clear();
          this.spawnInitialLineup();
          break;
      }
    }
  }

  private handleSpawn(
    records: CreatureRecord[],
    at: { normX: number; normY: number } | undefined,
    entry: SpawnEntry,
  ): void {
    const W = this.biome.worldWidth;
    const H = this.biome.worldHeight;
    const worldAt = at ? { x: clamp(at.normX, 0.03, 0.97) * W, y: clamp(at.normY, 0.1, 0.92) * H } : undefined;
    let spawnedAny = false;

    for (const rec of records) {
      const sp = this.speciesMap[rec.speciesId];
      if (!sp) continue;
      // Avoid duplicate active ids
      if (this.getCreatureById(rec.id)) continue;
      const inst = createCreatureInstance(rec, sp, this.biome, this.rng, entry, worldAt);
      this.creatures.push(inst);
      spawnedAny = true;
      this.emit({
        type: 'ECOLOGY_FEEDBACK',
        kind: 'spawned',
        x: inst.pos.x,
        y: inst.pos.y,
        speciesId: sp.id,
      });
    }

    if (spawnedAny) {
      this.enforcePopulationCap();
      this.populationDirty = true;
      this.emitPopulation();
    }
  }

  private enforcePopulationCap(): void {
    const cap = Math.min(this.maxPopulation, HARD_MAX_POPULATION);
    while (this.creatures.length > cap) {
      // Evict oldest preset schooler first, then oldest preset, NEVER student artwork.
      let evictIdx = -1;
      for (let i = 0; i < this.creatures.length; i++) {
        const c = this.creatures[i];
        if (c.record.source === 'preset' && c.species.locomotion.mode === 'swim-school') {
          evictIdx = i;
          break;
        }
      }
      if (evictIdx < 0) {
        for (let i = 0; i < this.creatures.length; i++) {
          if (this.creatures[i].record.source === 'preset') {
            evictIdx = i;
            break;
          }
        }
      }
      if (evictIdx < 0) {
        // Only student/offspring creatures remain; stop evicting to protect student work.
        break;
      }
      const [removed] = this.creatures.splice(evictIdx, 1);
      this.emit({ type: 'CAPACITY_EVICTED', creatureId: removed.record.id });
    }
  }

  private handleDropFood(normX: number, normY: number): void {
    if (this.timeSec - this.lastFoodDropTime < FOOD_DROP_COOLDOWN_SEC) return;
    if (this.pellets.length >= MAX_ACTIVE_PELLETS) return;

    this.lastFoodDropTime = this.timeSec;
    const W = this.biome.worldWidth;
    const H = this.biome.worldHeight;
    const cx = clamp(normX, 0.04, 0.96) * W;
    const cy = Math.max(this.biome.terrain.getCeilingY(clamp(normX, 0, 1)) + 16, clamp(normY, 0.08, 0.85) * H);

    const wantCount = Math.floor(randRange(this.rng, 5, 9)); // 5..8
    const available = MAX_ACTIVE_PELLETS - this.pellets.length;
    const count = Math.min(wantCount, available);
    const palette = [0xf59e0b, 0xfbbf24, 0xf97316, 0x84cc16];

    for (let i = 0; i < count; i++) {
      const px = clamp(cx + randRange(this.rng, -32, 32), 20, W - 20);
      const py = cy + randRange(this.rng, -12, 12);
      const id = `food-${this.nextPelletSeq++}`;
      const pellet: FoodPellet = {
        id,
        x: px,
        y: py,
        prevX: px,
        prevY: py,
        vx: randRange(this.rng, -12, 12),
        vy: randRange(this.rng, 5, 18),
        baseX: px,
        ageSec: 0,
        settled: false,
        settledAgeSec: 0,
        claimedBy: [],
        radius: randRange(this.rng, 4.5, 6.5),
        color: palette[i % palette.length],
      };
      this.pellets.push(pellet);
      this.pelletById.set(id, pellet);
    }

    this.populationDirty = true;
    this.emit({ type: 'ECOLOGY_FEEDBACK', kind: 'food-dropped', x: cx, y: cy });
  }

  private handleRipple(normX: number, normY: number): void {
    const x = clamp(normX, 0, 1) * this.biome.worldWidth;
    const y = clamp(normY, 0, 1) * this.biome.worldHeight;
    for (let i = 0; i < this.creatures.length; i++) {
      applyRipple(this.creatures[i], x, y, this.rng);
    }
    this.emit({ type: 'ECOLOGY_FEEDBACK', kind: 'ripple', x, y });
  }

  private handleClear(scope: 'presets-only' | 'all-to-archive'): void {
    const removedList: CreatureInstance[] = [];
    let archivedCount = 0;
    let removedCount = 0;

    if (scope === 'presets-only') {
      for (let i = this.creatures.length - 1; i >= 0; i--) {
        if (this.creatures[i].record.source === 'preset') {
          removedList.push(this.creatures[i]);
          this.creatures.splice(i, 1);
          removedCount++;
        }
      }
    } else {
      for (let i = this.creatures.length - 1; i >= 0; i--) {
        const c = this.creatures[i];
        removedList.push(c);
        if (c.record.source === 'digital' || c.record.source === 'scan') {
          c.record.visibility = 'archived';
          archivedCount++;
        } else {
          removedCount++;
        }
      }
      this.creatures.length = 0;
    }

    this.lastClearBackup = { creatures: removedList.reverse(), scope };
    this.populationDirty = true;
    this.emitPopulation();
    this.emit({
      type: 'CLEAR_COMPLETED',
      scope,
      archivedCount,
      removedCount,
    });
  }

  private handleRestoreClear(): void {
    if (!this.lastClearBackup) return;
    const backup = this.lastClearBackup;
    this.lastClearBackup = null;

    for (const c of backup.creatures) {
      if (this.getCreatureById(c.record.id)) continue;
      if (c.record.visibility === 'archived') {
        c.record.visibility = 'active';
      }
      c.spawnAlpha = 0.2;
      this.creatures.push(c);
    }
    this.enforcePopulationCap();
    this.populationDirty = true;
    this.emitPopulation();
  }

  // -------------------------------------------------------------------------
  // Per-step helpers
  // -------------------------------------------------------------------------
  private updatePellets(dt: number): void {
    const W = this.biome.worldWidth;
    const termVy = this.biome.foodPhysics.terminalFallSpeedY;

    for (let i = this.pellets.length - 1; i >= 0; i--) {
      const p = this.pellets[i];
      p.prevX = p.x;
      p.prevY = p.y;
      p.ageSec += dt;

      if (!p.settled) {
        p.vy = Math.min(termVy, p.vy + 22 * dt);
        p.vx *= 1 - 2.5 * dt;
        p.baseX = clamp(p.baseX + p.vx * dt, 18, W - 18);
        p.x = p.baseX + Math.sin(p.ageSec * 3 + i) * 6;
        p.y += p.vy * dt;

        const groundY = this.biome.terrain.getGroundY(clamp(p.x / W, 0, 1)) - p.radius;
        if (p.y >= groundY) {
          p.y = groundY;
          p.vy = 0;
          p.vx = 0;
          if (this.biome.foodPhysics.settlesOnGround) {
            p.settled = true;
          }
        }
      } else {
        p.settledAgeSec += dt;
      }

      if (p.ageSec >= PELLET_MAX_AGE_SEC || p.settledAgeSec >= PELLET_SETTLED_MAX_AGE_SEC) {
        this.pelletById.delete(p.id);
        this.pellets.splice(i, 1);
        this.populationDirty = true;
      }
    }
  }

  private rebuildSpatialHashes(): void {
    this.creatureGrid.clear();
    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      this.creatureGrid.insert({
        id: c.record.id,
        x: c.pos.x,
        y: c.pos.y,
        c,
      });
    }

    this.foodGrid.clear();
    for (let i = 0; i < this.pellets.length; i++) {
      const p = this.pellets[i];
      this.foodGrid.insert({ id: p.id, x: p.x, y: p.y, pellet: p });
    }
  }

  private updateSchoolLeaders(dt: number): void {
    const W = this.biome.worldWidth;
    const H = this.biome.worldHeight;
    for (const sp of Object.values(this.speciesMap)) {
      if (sp.locomotion.mode !== 'swim-school') continue;
      let leader = this.schoolLeaders.get(sp.id);
      if (!leader) {
        leader = {
          pos: { x: W * 0.5, y: H * ((sp.locomotion.preferredBandY[0] + sp.locomotion.preferredBandY[1]) * 0.5) },
          angle: randRange(this.rng, 0, Math.PI * 2),
          timer: randRange(this.rng, 3, 6),
        };
        this.schoolLeaders.set(sp.id, leader);
      }
      leader.timer -= dt;
      if (leader.timer <= 0) {
        leader.angle = normalizeAngle(leader.angle + randRange(this.rng, -1.4, 1.4));
        leader.timer = randRange(this.rng, 2.5, 5.5);
      }
      const speed = sp.locomotion.cruiseSpeed * 0.85;
      leader.pos.x += Math.cos(leader.angle) * speed * dt;
      leader.pos.y += Math.sin(leader.angle) * speed * 0.35 * dt;

      const marginX = 240;
      if (leader.pos.x < marginX) {
        leader.pos.x = marginX;
        leader.angle = 0;
      } else if (leader.pos.x > W - marginX) {
        leader.pos.x = W - marginX;
        leader.angle = Math.PI;
      }
      const bounds = swimBounds(this.biome, leader.pos.x);
      const bandTop = Math.max(bounds.top + 30, H * sp.locomotion.preferredBandY[0]);
      const bandBot = Math.min(bounds.bottom - 30, H * sp.locomotion.preferredBandY[1]);
      if (leader.pos.y < bandTop) {
        leader.pos.y = bandTop;
        leader.angle = Math.abs(leader.angle) > Math.PI * 0.5 ? Math.PI - 0.2 : 0.2;
      } else if (leader.pos.y > bandBot) {
        leader.pos.y = bandBot;
        leader.angle = Math.abs(leader.angle) > Math.PI * 0.5 ? -Math.PI + 0.2 : -0.2;
      }
    }
  }

  private createBehaviorContext(): BehaviorContext {
    return {
      biome: this.biome,
      rng: this.rng,
      timeSec: this.timeSec,
      tick: this.tickCount,
      queryCreatures: (x, y, radius) => this.creatureGrid.query(x, y, radius, this.creatureQueryBuf),
      queryFood: (x, y, radius) => {
        this.foodGrid.query(x, y, radius, this.foodQueryBuf);
        this.foodQueryOut.length = 0;
        for (let i = 0; i < this.foodQueryBuf.length; i++) {
          this.foodQueryOut.push(this.foodQueryBuf[i].pellet);
        }
        return this.foodQueryOut;
      },
      findPellet: (id) => this.pelletById.get(id),
      getSchoolLeader: (speciesId) => this.schoolLeaders.get(speciesId)?.pos ?? null,
      getShelterHome: (tag, x, y) => {
        const zones = this.biome.terrain.getShelterZones();
        let best: Vec2 | null = null;
        let bestD2 = Infinity;
        for (const z of zones) {
          if (z.tag !== tag) continue;
          const d2 = (z.x - x) * (z.x - x) + (z.y - y) * (z.y - y);
          if (d2 < bestD2) {
            bestD2 = d2;
            best = { x: z.x, y: z.y };
          }
        }
        return best;
      },
      onAte: (c, pellet) => {
        const idx = this.pellets.indexOf(pellet);
        if (idx >= 0) {
          this.pellets.splice(idx, 1);
          this.pelletById.delete(pellet.id);
          this.populationDirty = true;
        }
        this.emit({
          type: 'ECOLOGY_FEEDBACK',
          kind: 'ate',
          x: pellet.x,
          y: pellet.y,
          speciesId: c.species.id,
        });
      },
    };
  }

  private emitPopulation(): void {
    const bySpecies: Record<string, number> = {};
    for (let i = 0; i < this.creatures.length; i++) {
      const id = this.creatures[i].species.id;
      bySpecies[id] = (bySpecies[id] ?? 0) + 1;
    }
    this.emit({
      type: 'POPULATION_CHANGED',
      totalCount: this.creatures.length,
      bySpecies,
      foodCount: this.pellets.length,
      ecosystemEnabled: this.ecosystemEnabled,
      trophicCounts: computeTrophicCounts(this.creatures),
    });
  }
}
