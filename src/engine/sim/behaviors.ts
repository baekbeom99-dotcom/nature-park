/**
 * Creature steering behaviours for the headless 30Hz simulation.
 *
 * Pure TypeScript, renderer-agnostic, deterministic (all randomness via ctx.rng).
 * Priority-based acceleration allocation (Reynolds): Boundary > Flee > Separation >
 * Eat > Territory > School > Wander > Band. Higher priorities consume the maxAccel
 * budget first, so e.g. a fleeing fish ignores its school until it is safe.
 */
import type {
  BiomePlugin,
  CreatureInstance,
  CreatureRecord,
  FoodPellet,
  SpeciesDefinition,
  Vec2,
} from '../../types/world';
import { clamp, normalizeAngle } from '../core/vec2';
import { randRange } from '../core/rng';

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------
export const SIM_DT = 1 / 30;
export const BOUNDARY_MARGIN = 120;
export const HARD_MARGIN_X = 12;
export const SURFACE_GAP = 40; // swimmers stay this far below the ceiling
export const SEABED_GAP = 28; // swimmers stay this far above the ground
export const TURN_HOLD_SEC = 0.25;
export const FLIP_DURATION_SEC = 0.28;
export const EAT_ANIM_SEC = 0.3;
export const HUNGER_RATE_PER_SEC = 0.012;
export const HUNGER_SEEK_THRESHOLD = 0.25;
export const MAX_CLAIMS_PER_PELLET = 2;
export const FOOD_RETARGET_TICKS = 15; // 0.5s at 30Hz
export const BOIDS_MAX_NEIGHBORS = 7;
export const BOIDS_FOV_COS = Math.cos((135 * Math.PI) / 180); // 270° field of view
export const MAX_PITCH_RAD = (30 * Math.PI) / 180;
export const CRAB_MAX_SLOPE_RAD = (15 * Math.PI) / 180;

/** Visual/physical scale factor for a given depth (shared with the renderer + hit testing). */
export function depthScale(z: number): number {
  return 0.55 + 0.45 * clamp(z, 0, 1);
}

/** Effective on-screen body length in world px. */
export function bodyLength(c: CreatureInstance): number {
  return c.species.sizePx * (c.record.scale || 1) * depthScale(c.z);
}

// ---------------------------------------------------------------------------
// Context supplied by SimulationWorld each tick
// ---------------------------------------------------------------------------
export interface NeighborEntry {
  id: string;
  x: number;
  y: number;
  c: CreatureInstance;
}

export interface BehaviorContext {
  biome: BiomePlugin;
  rng: () => number;
  timeSec: number;
  tick: number;
  /** Returns a shared scratch array; copy before issuing another creature query. */
  queryCreatures(x: number, y: number, radius: number): NeighborEntry[];
  /** Returns a shared scratch array. */
  queryFood(x: number, y: number, radius: number): FoodPellet[];
  findPellet(id: string): FoodPellet | undefined;
  getSchoolLeader(speciesId: string): Vec2 | null;
  getShelterHome(tag: string, x: number, y: number): Vec2 | null;
  onAte(c: CreatureInstance, pellet: FoodPellet): void;
}

// ---------------------------------------------------------------------------
// Instance creation
// ---------------------------------------------------------------------------
export type SpawnEntry = 'bubble-pop' | 'edge-swim-in' | 'birth' | 'lineup';

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function swimBounds(biome: BiomePlugin, x: number): { top: number; bottom: number } {
  const nx = clamp(x / biome.worldWidth, 0, 1);
  return {
    top: biome.terrain.getCeilingY(nx) + SURFACE_GAP,
    bottom: biome.terrain.getGroundY(nx) - SEABED_GAP,
  };
}

export function walkerY(biome: BiomePlugin, c: CreatureInstance, x: number): number {
  const nx = clamp(x / biome.worldWidth, 0, 1);
  const bodyH = bodyLength(c) / Math.max(0.3, c.species.aspectRatio);
  return biome.terrain.getGroundY(nx) - bodyH * 0.42;
}

export function isWalker(species: SpeciesDefinition): boolean {
  const m = species.locomotion.mode;
  return m === 'bottom-walk' || m === 'ground-walk' || m === 'hop' || m === 'burrow';
}

export function isAnchored(species: SpeciesDefinition): boolean {
  return species.locomotion.mode === 'anchored-sway';
}

export function createCreatureInstance(
  record: CreatureRecord,
  species: SpeciesDefinition,
  biome: BiomePlugin,
  rng: () => number,
  entry: SpawnEntry,
  at?: Vec2,
  zOverride?: number,
): CreatureInstance {
  const W = biome.worldWidth;
  const H = biome.worldHeight;
  const loc = species.locomotion;
  const pr = species.personalityRange;
  const z = zOverride ?? randRange(rng, loc.depthRange[0], loc.depthRange[1]);

  let x: number;
  let y: number;
  let vx = 0;
  const vy = 0;
  let initialHome: Vec2 | null = null;
  if (at) {
    x = at.x + randRange(rng, -30, 30);
    y = at.y + randRange(rng, -20, 20);
  } else if (loc.territoryAnchorTag) {
    const zones = biome.terrain.getShelterZones().filter((z) => z.tag === loc.territoryAnchorTag);
    if (zones.length > 0) {
      // Prefer the largest colony (e.g. main right-side anemone colony) as primary habitat
      zones.sort((a, b) => b.radius - a.radius);
      const zone = zones[0];
      initialHome = { x: zone.x, y: zone.y };
      const r = zone.radius * 0.55;
      x = zone.x + randRange(rng, -r, r);
      y = zone.y + randRange(rng, -r * 0.7, r * 0.5);
    } else {
      x = randRange(rng, 200, W - 200);
      y = H * randRange(rng, loc.preferredBandY[0], loc.preferredBandY[1]);
    }
  } else if (entry === 'edge-swim-in') {
    const left = rng() < 0.5;
    x = left ? HARD_MARGIN_X + 4 : W - HARD_MARGIN_X - 4;
    vx = (left ? 1 : -1) * loc.cruiseSpeed;
    y = H * randRange(rng, loc.preferredBandY[0], loc.preferredBandY[1]);
  } else {
    x = randRange(rng, 200, W - 200);
    y = H * randRange(rng, loc.preferredBandY[0], loc.preferredBandY[1]);
  }
  x = clamp(x, HARD_MARGIN_X, W - HARD_MARGIN_X);

  const heading = vx < 0 ? Math.PI : rng() < 0.5 ? 0 : Math.PI;
  const facing: 1 | -1 = Math.cos(heading) >= 0 ? 1 : -1;
  if (vx === 0 && !isWalker(species)) vx = facing * loc.cruiseSpeed * 0.5;

  const c: CreatureInstance = {
    record,
    species,
    pos: { x, y },
    prevPos: { x, y },
    vel: { x: vx, y: vy },
    headingRad: heading,
    prevHeadingRad: heading,
    angularVel: 0,
    z,
    facing,
    targetFacing: facing,
    turnHoldTimer: 0,
    flipProgress: 0,
    state: 'wander',
    stateTimer: randRange(rng, 4, 10),
    eatAnimTimer: 0,
    animPhase: rng() * Math.PI * 2,
    tailKick: 0,
    energy: randRange(rng, 0.6, 0.9),
    hunger: randRange(rng, 0.35, 0.7),
    ageSec: 0,
    curiosity: randRange(rng, pr.curiosity[0], pr.curiosity[1]),
    shyness: randRange(rng, pr.shyness[0], pr.shyness[1]),
    territoriality: randRange(rng, pr.territoriality[0], pr.territoriality[1]),
    homePos: initialHome,
    targetFoodId: null,
    wanderAngle: rng() * Math.PI * 2,
    fleeOrigin: null,
    curiousTarget: null,
    spawnAlpha: entry === 'lineup' ? 1 : 0,
  };

  if (isWalker(species) || isAnchored(species)) {
    c.pos.y = walkerY(biome, c, c.pos.x);
    c.headingRad = 0;
    c.prevHeadingRad = 0;
    c.facing = 1;
    c.targetFacing = 1;
    c.vel.x = 0;
    c.state = 'idle';
    c.stateTimer = randRange(rng, 1, 4);
  } else {
    const b = swimBounds(biome, c.pos.x);
    c.pos.y = clamp(c.pos.y, b.top, b.bottom);
  }
  c.prevPos.x = c.pos.x;
  c.prevPos.y = c.pos.y;
  return c;
}

/** Stable per-creature integer used to stagger periodic work across ticks. */
export function creatureSlot(c: CreatureInstance): number {
  return hashString(c.record.id) % FOOD_RETARGET_TICKS;
}

// ---------------------------------------------------------------------------
// Prioritised force accumulator (module scratch -> zero allocations)
// ---------------------------------------------------------------------------
const acc = { x: 0, y: 0, budget: 0 };
const tmp = { x: 0, y: 0 };

function resetAcc(budget: number): void {
  acc.x = 0;
  acc.y = 0;
  acc.budget = budget;
}

function addForce(fx: number, fy: number): void {
  if (acc.budget <= 0) return;
  const m = Math.hypot(fx, fy);
  if (m < 1e-9 || !Number.isFinite(m)) return;
  if (m <= acc.budget) {
    acc.x += fx;
    acc.y += fy;
    acc.budget -= m;
  } else {
    const s = acc.budget / m;
    acc.x += fx * s;
    acc.y += fy * s;
    acc.budget = 0;
  }
}

/** Unbudgeted force (used for hard boundary containment). */
function addForceRaw(fx: number, fy: number): void {
  acc.x += fx;
  acc.y += fy;
}

const STEER_GAIN = 2.5;

interface TunnelPlayState {
  phase: 'enter' | 'behind' | 'exit';
  exitDir: 1 | -1;
  timer: number;
}
const tunnelStates = new WeakMap<CreatureInstance, TunnelPlayState>();
const walkerTargetZ = new WeakMap<CreatureInstance, number>();

/** steer toward desired velocity -> tmp, magnitude limited to maxAccel*weight */
function steerToVelocity(c: CreatureInstance, dvx: number, dvy: number, weight: number): void {
  let fx = (dvx - c.vel.x) * STEER_GAIN;
  let fy = (dvy - c.vel.y) * STEER_GAIN;
  const lim = c.species.locomotion.maxAccel * weight;
  const m = Math.hypot(fx, fy);
  if (m > lim && m > 0) {
    fx *= lim / m;
    fy *= lim / m;
  }
  tmp.x = fx;
  tmp.y = fy;
}

function seek(c: CreatureInstance, tx: number, ty: number, speed: number, weight: number, arriveRadius = 0): void {
  const dx = tx - c.pos.x;
  const dy = ty - c.pos.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) {
    tmp.x = 0;
    tmp.y = 0;
    return;
  }
  const s = arriveRadius > 0 ? speed * Math.min(1, d / arriveRadius) : speed;
  steerToVelocity(c, (dx / d) * s, (dy / d) * s, weight);
}

function flee(c: CreatureInstance, ox: number, oy: number, speed: number, weight: number): void {
  const dx = c.pos.x - ox;
  const dy = c.pos.y - oy;
  const d = Math.hypot(dx, dy) || 1;
  steerToVelocity(c, (dx / d) * speed, (dy / d) * speed, weight);
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------
function enterState(c: CreatureInstance, state: CreatureInstance['state'], timer: number): void {
  c.state = state;
  c.stateTimer = timer;
}

function releaseFood(c: CreatureInstance, ctx: BehaviorContext): void {
  if (!c.targetFoodId) return;
  const p = ctx.findPellet(c.targetFoodId);
  if (p) {
    const idx = p.claimedBy.indexOf(c.record.id);
    if (idx >= 0) p.claimedBy.splice(idx, 1);
  }
  c.targetFoodId = null;
}

function foodDetectRadius(c: CreatureInstance): number {
  const r = 340 * (0.6 + c.curiosity);
  return c.hunger > 0.8 ? r * 1.3 : r;
}

/**
 * Picks (or keeps) a food target. Score = distance + 100px per existing claim.
 * Retarget only every FOOD_RETARGET_TICKS (staggered) with 30% hysteresis.
 */
function selectFood(c: CreatureInstance, ctx: BehaviorContext, walker: boolean): FoodPellet | null {
  let current = c.targetFoodId ? ctx.findPellet(c.targetFoodId) ?? null : null;
  if (!current && c.targetFoodId) c.targetFoodId = null;
  if (c.hunger < HUNGER_SEEK_THRESHOLD && !current) return null;

  const evaluate = !current || (ctx.tick + creatureSlot(c)) % FOOD_RETARGET_TICKS === 0;
  if (!evaluate) return current;

  const radius = walker ? 520 : foodDetectRadius(c);
  const candidates = ctx.queryFood(c.pos.x, c.pos.y, radius);
  const hx = Math.cos(c.headingRad);
  const hy = Math.sin(c.headingRad);
  const bandBottom = c.species.locomotion.preferredBandY[1];
  const groundY = ctx.biome.terrain.getGroundY(clamp(c.pos.x / ctx.biome.worldWidth, 0, 1));

  let best: FoodPellet | null = null;
  let bestScore = Infinity;
  let currentScore = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const p = candidates[i];
    const nearGround = p.settled || p.y > groundY - 70;
    if (walker && !nearGround) continue;
    if (!walker && p.settled && bandBottom < 0.75) continue;
    const mine = p.claimedBy.indexOf(c.record.id) >= 0;
    if (!mine && p.claimedBy.length >= MAX_CLAIMS_PER_PELLET) continue;
    const dx = p.x - c.pos.x;
    const dy = p.y - c.pos.y;
    const d = Math.hypot(dx, dy);
    // Behind-the-head pellets are slightly less attractive (field of view feel).
    const behind = d > 1 && (dx * hx + dy * hy) / d < BOIDS_FOV_COS ? 80 : 0;
    const claims = mine ? p.claimedBy.length - 1 : p.claimedBy.length;
    const score = d + claims * 100 + behind;
    if (p === current) currentScore = score;
    if (score < bestScore) {
      bestScore = score;
      best = p;
    }
  }
  if (current && best !== current && currentScore !== Infinity && bestScore > currentScore * 0.7) {
    best = current; // hysteresis: keep current unless 30% better
  }
  if (best !== current) {
    releaseFood(c, ctx);
    if (best) {
      if (best.claimedBy.indexOf(c.record.id) < 0) best.claimedBy.push(c.record.id);
      c.targetFoodId = best.id;
    }
  }
  if (!best && c.hunger < HUNGER_SEEK_THRESHOLD) return null;
  return best;
}

function tickCommon(c: CreatureInstance, dt: number): void {
  c.ageSec += dt;
  c.stateTimer -= dt;
  if (c.eatAnimTimer > 0) c.eatAnimTimer = Math.max(0, c.eatAnimTimer - dt);
  if (c.tailKick > 0) c.tailKick = Math.max(0, c.tailKick - dt * 3.3);
  if (c.spawnAlpha < 1) c.spawnAlpha = Math.min(1, c.spawnAlpha + dt / 0.8);
  c.hunger = Math.min(1, c.hunger + HUNGER_RATE_PER_SEC * dt);
  const decay = c.species.ecology.maxEnergy > 0 ? c.species.ecology.basalDecayPerSec / c.species.ecology.maxEnergy : 0;
  c.energy = clamp(c.energy - decay * dt * 0.1, 0.05, 1);
}

function tryEat(c: CreatureInstance, ctx: BehaviorContext, pellet: FoodPellet, reach: number): boolean {
  const dx = pellet.x - c.pos.x;
  const dy = pellet.y - c.pos.y;
  if (dx * dx + dy * dy > reach * reach) return false;
  c.targetFoodId = null;
  c.eatAnimTimer = EAT_ANIM_SEC;
  c.hunger = Math.max(0, c.hunger - 0.15);
  c.energy = Math.min(1, c.energy + 0.1);
  c.tailKick = 1;
  enterState(c, 'eating', EAT_ANIM_SEC);
  ctx.onAte(c, pellet);
  return true;
}

/** Squash-turn facing state machine with hysteresis (shared by all non-walkers). */
export function updateFacing(c: CreatureInstance, dt: number): void {
  const cruise = c.species.locomotion.cruiseSpeed;
  if (c.flipProgress > 0) {
    c.flipProgress += dt / FLIP_DURATION_SEC;
    if (c.flipProgress >= 1) {
      c.flipProgress = 0;
      c.facing = c.targetFacing;
      c.turnHoldTimer = 0;
    }
    return;
  }
  if (c.species.meshRig.flipAxis === 'none') {
    c.targetFacing = c.facing;
    return;
  }
  const desired: 1 | -1 = c.vel.x >= 0 ? 1 : -1;
  if (desired !== c.facing && Math.abs(c.vel.x) > 0.2 * cruise) {
    c.turnHoldTimer += dt;
    if (c.turnHoldTimer >= TURN_HOLD_SEC) {
      c.targetFacing = desired;
      c.flipProgress = 1e-4;
    }
  } else {
    c.turnHoldTimer = Math.max(0, c.turnHoldTimer - dt * 2);
    c.targetFacing = c.facing;
  }
}

// ---------------------------------------------------------------------------
// Swimmers (swim-free / swim-school / vertical-bob)
// ---------------------------------------------------------------------------
const neighborBuf: NeighborEntry[] = [];
const neighborDist: number[] = [];

function collectSchoolNeighbors(c: CreatureInstance, all: NeighborEntry[], radius: number): number {
  neighborBuf.length = 0;
  neighborDist.length = 0;
  const hx = Math.cos(c.headingRad);
  const hy = Math.sin(c.headingRad);
  const r2 = radius * radius;
  for (let i = 0; i < all.length; i++) {
    const n = all[i];
    if (n.c === c || n.c.species.id !== c.species.id) continue;
    const dx = n.x - c.pos.x;
    const dy = n.y - c.pos.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > r2 || d2 < 1e-9) continue;
    const d = Math.sqrt(d2);
    if ((dx * hx + dy * hy) / d < BOIDS_FOV_COS) continue;
    // insertion into top-K by distance
    let k = neighborBuf.length;
    if (k < BOIDS_MAX_NEIGHBORS) {
      neighborBuf.push(n);
      neighborDist.push(d);
    } else if (d < neighborDist[k - 1]) {
      k -= 1;
      neighborBuf[k] = n;
      neighborDist[k] = d;
    } else {
      continue;
    }
    while (k > 0 && neighborDist[k - 1] > neighborDist[k]) {
      const td = neighborDist[k - 1];
      neighborDist[k - 1] = neighborDist[k];
      neighborDist[k] = td;
      const tn = neighborBuf[k - 1];
      neighborBuf[k - 1] = neighborBuf[k];
      neighborBuf[k] = tn;
      k--;
    }
  }
  return neighborBuf.length;
}

function boundaryForce(c: CreatureInstance, biome: BiomePlugin): void {
  const W = biome.worldWidth;
  const maxA = c.species.locomotion.maxAccel * 1.5;
  const { top, bottom } = swimBounds(biome, c.pos.x);
  const x = c.pos.x;
  const y = c.pos.y;
  if (x < BOUNDARY_MARGIN) addForceRaw(maxA * (1 - x / BOUNDARY_MARGIN), 0);
  else if (x > W - BOUNDARY_MARGIN) addForceRaw(-maxA * (1 - (W - x) / BOUNDARY_MARGIN), 0);
  const vMargin = Math.min(BOUNDARY_MARGIN * 0.6, (bottom - top) * 0.25);
  if (y < top + vMargin) addForceRaw(0, maxA * clamp(1 - (y - top) / vMargin, 0, 1.5));
  else if (y > bottom - vMargin) addForceRaw(0, -maxA * clamp(1 - (bottom - y) / vMargin, 0, 1.5));
}

export function updateSwimmer(c: CreatureInstance, ctx: BehaviorContext, dt: number): void {
  const sp = c.species;
  const loc = sp.locomotion;
  const biome = ctx.biome;
  const rng = ctx.rng;
  tickCommon(c, dt);

  const len = bodyLength(c);
  const perception = Math.max(loc.boids?.perceptionRadius ?? 80, len * 1.5);

  // ----- state transitions ------------------------------------------------
  if (c.state === 'fleeing' && c.stateTimer <= 0) {
    c.fleeOrigin = null;
    enterState(c, 'wander', randRange(rng, 3, 7));
  }
  if (c.state === 'hiding' && c.stateTimer <= 0) {
    enterState(c, 'wander', randRange(rng, 3, 7));
  }
  if (c.state === 'curious' && c.stateTimer <= 0) {
    c.curiousTarget = null;
    enterState(c, 'wander', randRange(rng, 3, 7));
  }
  if (c.state === 'territory' && c.stateTimer <= 0) {
    c.curiousTarget = null;
    enterState(c, 'wander', randRange(rng, 2, 5));
  }
  if (c.state === 'eating' && c.stateTimer <= 0) {
    enterState(c, loc.mode === 'swim-school' ? 'schooling' : 'wander', randRange(rng, 3, 7));
  }

  const busy = c.state === 'fleeing' || c.state === 'eating' || c.state === 'hiding';
  const pellet = busy ? null : selectFood(c, ctx, false);
  if (pellet && c.state !== 'seeking-food') enterState(c, 'seeking-food', 0);
  if (!pellet && c.state === 'seeking-food') {
    enterState(c, loc.mode === 'swim-school' ? 'schooling' : 'wander', randRange(rng, 3, 7));
  }

  // Territory: lazily resolve home and react to intruders.
  if (c.homePos === null && loc.territoryAnchorTag) {
    c.homePos = ctx.getShelterHome(loc.territoryAnchorTag, c.pos.x, c.pos.y);
  }

  // Wander sub-state machine (cruise / idle / dart)
  if (c.state === 'wander' || c.state === 'idle' || c.state === 'dart' || c.state === 'schooling') {
    if (loc.mode === 'swim-school') {
      if (c.state !== 'schooling') enterState(c, 'schooling', randRange(rng, 4, 8));
    } else if (c.stateTimer <= 0) {
      if (c.state === 'wander') {
        if (rng() < 0.1) {
          enterState(c, 'dart', 0.4);
          c.tailKick = 1;
        } else enterState(c, 'idle', randRange(rng, 1, 3));
      } else {
        enterState(c, 'wander', randRange(rng, 4, 10));
      }
    }
  }

  // ----- neighbour query (shared by separation, schooling, avoidance) ------
  const all = ctx.queryCreatures(c.pos.x, c.pos.y, Math.max(perception, 220));

  // Intruder check for territorial fish (cheap, only near home).
  if (
    c.homePos &&
    c.territoriality > 0.7 &&
    c.state !== 'territory' &&
    c.state !== 'fleeing' &&
    c.state !== 'seeking-food' &&
    (ctx.tick + creatureSlot(c)) % 10 === 0
  ) {
    for (let i = 0; i < all.length; i++) {
      const o = all[i].c;
      if (o === c || isWalker(o.species) || o.species.ecology.sizeRank > sp.ecology.sizeRank) continue;
      const dhx = o.pos.x - c.homePos.x;
      const dhy = o.pos.y - c.homePos.y;
      if (dhx * dhx + dhy * dhy < 160 * 160 && rng() < 0.5) {
        c.curiousTarget = { x: o.pos.x, y: o.pos.y };
        enterState(c, 'territory', 1.5);
        break;
      }
    }
  }

  // ----- forces -----------------------------------------------------------
  resetAcc(loc.maxAccel * 1.6);
  boundaryForce(c, biome);

  // Flee / Hide in shelter
  if (c.state === 'hiding' && c.homePos) {
    seek(c, c.homePos.x, c.homePos.y, loc.maxSpeed, 1.6, 36);
    addForce(tmp.x, tmp.y);
  } else if (c.state === 'fleeing' && c.fleeOrigin) {
    flee(c, c.fleeOrigin.x, c.fleeOrigin.y, loc.maxSpeed, 1.6);
    addForce(tmp.x, tmp.y);
  }

  // Separation (all species) + large-creature avoidance
  let sepX = 0;
  let sepY = 0;
  let bigX = 0;
  let bigY = 0;
  for (let i = 0; i < all.length; i++) {
    const n = all[i];
    const o = n.c;
    if (o === c) continue;
    const dx = c.pos.x - n.x;
    const dy = c.pos.y - n.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 1e-6) {
      sepX += rng() - 0.5;
      sepY += rng() - 0.5;
      continue;
    }
    const oLen = bodyLength(o);
    const same = o.species.id === sp.id;
    const minDist = same ? Math.max(18, len * 0.9) : (len + oLen) * 0.5 * 1.1;
    if (d2 < minDist * minDist) {
      const d = Math.sqrt(d2);
      const s = (minDist - d) / minDist / d; // stronger when closer
      sepX += dx * s;
      sepY += dy * s;
    }
    if (!isWalker(o.species) && oLen >= len * 1.8) {
      const r = oLen * 1.5;
      if (d2 < r * r) {
        const d = Math.sqrt(d2);
        bigX += (dx / d) * (1 - d / r);
        bigY += (dy / d) * (1 - d / r);
      }
    }
  }
  if (sepX !== 0 || sepY !== 0) {
    const m = Math.hypot(sepX, sepY);
    const w = loc.boids?.separation ?? 1.6;
    addForce((sepX / m) * loc.maxAccel * Math.min(1, m) * w, (sepY / m) * loc.maxAccel * Math.min(1, m) * w);
  }
  if (bigX !== 0 || bigY !== 0) {
    flee(c, c.pos.x - bigX * 100, c.pos.y - bigY * 100, loc.maxSpeed * 0.9, 1.2);
    addForce(tmp.x, tmp.y);
  }

  // Eat / approach food (Arrive)
  if (pellet) {
    const reach = len * 0.5 + pellet.radius + 6;
    if (!tryEat(c, ctx, pellet, reach)) {
      seek(c, pellet.x, pellet.y, Math.min(loc.maxSpeed, loc.cruiseSpeed * 1.4), 1.4, len * 3);
      addForce(tmp.x, tmp.y);
    }
  }

  // Territory chase / home return
  if (c.state === 'territory' && c.curiousTarget) {
    seek(c, c.curiousTarget.x, c.curiousTarget.y, loc.maxSpeed * 0.9, 1.2);
    addForce(tmp.x, tmp.y);
  } else if (c.homePos && c.state !== 'seeking-food' && c.state !== 'fleeing') {
    const dhx = c.homePos.x - c.pos.x;
    const dhy = c.homePos.y - c.pos.y;
    const dh = Math.hypot(dhx, dhy);
    const isAnemoneHome = loc.territoryAnchorTag === 'anemone';
    const homeR = isAnemoneHome ? 145 : 200;
    const innerR = isAnemoneHome ? 70 : homeR * 0.6;
    if (dh > innerR) {
      const strength = isAnemoneHome ? 1.45 : 1.0;
      const pull = clamp((dh - innerR) / homeR, 0, 1.3) * c.territoriality * strength;
      seek(c, c.homePos.x, c.homePos.y, loc.cruiseSpeed, pull);
      addForce(tmp.x, tmp.y);
    }
  }

  // Central rock arch tunnel playground (fish enter tunnel -> loop behind arch -> emerge other side!)
  if (
    biome.id === 'ocean' &&
    c.state === 'wander' &&
    (c.species.id === 'blue-tang' ||
      c.species.id === 'butterfly-fish' ||
      c.species.id === 'pufferfish' ||
      c.species.id === 'octopus')
  ) {
    let ts = tunnelStates.get(c);
    if (!ts) {
      const dxA = c.pos.x - 960;
      const dyA = c.pos.y - 760;
      if (Math.abs(dxA) < 250 && dyA > -220 && dyA < 130 && rng() < dt * 0.14) {
        ts = {
          phase: 'enter',
          exitDir: dxA <= 0 ? 1 : -1,
          timer: 6.0,
        };
        tunnelStates.set(c, ts);
      }
    }
    if (ts) {
      ts.timer -= dt;
      if (ts.timer <= 0) {
        tunnelStates.delete(c);
      } else if (ts.phase === 'enter') {
        seek(c, 960, 770, loc.cruiseSpeed * 1.15, 1.35);
        addForce(tmp.x, tmp.y);
        if (Math.hypot(c.pos.x - 960, c.pos.y - 770) < 58) {
          ts.phase = 'behind';
          ts.timer = 4.5;
        }
      } else if (ts.phase === 'behind') {
        // Duck behind the arch rock (farCreatureLayer) and curve out the opposite side!
        c.z += (0.32 - c.z) * Math.min(1, dt * 4.5);
        const destX = 960 + ts.exitDir * 240;
        const destY = 670;
        seek(c, destX, destY, loc.cruiseSpeed * 1.2, 1.45);
        addForce(tmp.x, tmp.y);
        if (Math.hypot(c.pos.x - destX, c.pos.y - destY) < 70) {
          ts.phase = 'exit';
          ts.timer = 2.0;
        }
      } else {
        // Re-emerge into nearCreatureLayer on the far side!
        c.z += (0.78 - c.z) * Math.min(1, dt * 3.5);
        if (Math.abs(c.z - 0.78) < 0.05) {
          tunnelStates.delete(c);
        }
      }
    } else if (c.species.id === 'octopus') {
      // Octopus smoothly strolls both behind and in front of rocks
      let zt = walkerTargetZ.get(c);
      if (zt === undefined || rng() < dt * 0.18) {
        zt = rng() < 0.45 ? 0.36 : 0.85;
        walkerTargetZ.set(c, zt);
      }
      c.z += (zt - c.z) * Math.min(1, dt * 1.2);
    }
  }

  // Curiosity: orbit a point at ~120px
  if (c.state === 'curious' && c.curiousTarget) {
    const dx = c.pos.x - c.curiousTarget.x;
    const dy = c.pos.y - c.curiousTarget.y;
    const d = Math.hypot(dx, dy) || 1;
    const orbitR = 120;
    // tangent + radial correction
    const tx = -dy / d;
    const ty = dx / d;
    const radial = (orbitR - d) / orbitR;
    steerToVelocity(
      c,
      (tx + (dx / d) * radial) * loc.cruiseSpeed,
      (ty + (dy / d) * radial) * loc.cruiseSpeed,
      1.0,
    );
    addForce(tmp.x, tmp.y);
  }

  // Schooling (alignment + cohesion + virtual leader)
  if (loc.mode === 'swim-school' && c.state !== 'fleeing') {
    const k = collectSchoolNeighbors(c, all, perception);
    const foodDamp = pellet ? 0.3 : 1;
    if (k > 0) {
      let ax = 0;
      let ay = 0;
      let cx = 0;
      let cy = 0;
      for (let i = 0; i < k; i++) {
        ax += neighborBuf[i].c.vel.x;
        ay += neighborBuf[i].c.vel.y;
        cx += neighborBuf[i].x;
        cy += neighborBuf[i].y;
      }
      ax /= k;
      ay /= k;
      cx /= k;
      cy /= k;
      steerToVelocity(c, ax, ay, (loc.boids?.alignment ?? 1.0) * foodDamp);
      addForce(tmp.x, tmp.y);
      seek(c, cx, cy, loc.cruiseSpeed, (loc.boids?.cohesion ?? 0.7) * foodDamp);
      addForce(tmp.x, tmp.y);
    }
    const leader = ctx.getSchoolLeader(sp.id);
    if (leader) {
      seek(c, leader.x, leader.y, loc.cruiseSpeed, 0.5 * foodDamp, 150);
      addForce(tmp.x, tmp.y);
    }
  }

  // Wander
  if (c.state === 'wander' || c.state === 'idle' || c.state === 'dart' || c.state === 'schooling') {
    const jitter = 1.2;
    c.wanderAngle = normalizeAngle(c.wanderAngle + (rng() + rng() - 1) * jitter * 2 * dt * 3);
    const speedNow = Math.hypot(c.vel.x, c.vel.y);
    const fx = speedNow > 1e-3 ? c.vel.x / speedNow : Math.cos(c.headingRad);
    const fy = speedNow > 1e-3 ? c.vel.y / speedNow : Math.sin(c.headingRad);
    const rd = 2;
    const rw = 0.8;
    let wx = fx * rd + Math.cos(c.wanderAngle) * rw;
    let wy = fy * rd + Math.sin(c.wanderAngle) * rw;
    const wm = Math.hypot(wx, wy) || 1;
    wx /= wm;
    wy /= wm;
    let speed = loc.cruiseSpeed;
    if (c.state === 'idle') speed *= 0.15;
    else if (c.state === 'dart') speed = Math.min(loc.maxSpeed, loc.cruiseSpeed * 2);
    if (loc.mode === 'vertical-bob') {
      // Jellyfish-like: mostly vertical pulsing drift.
      wx *= 0.3;
      wy = Math.sin(ctx.timeSec * 1.2 + c.animPhase) * 0.8;
    } else if (loc.mode === 'fly-glide') {
      // Soaring / fluttering aerial glide.
      wy += Math.sin(ctx.timeSec * 2.2 + c.animPhase) * 0.35;
    }
    steerToVelocity(c, wx * speed, wy * speed * 0.6, loc.mode === 'swim-school' ? 0.6 : 1.0);
    addForce(tmp.x, tmp.y);
  }

  // Preferred depth band (soft restore)
  {
    const H = biome.worldHeight;
    const bandTop = loc.preferredBandY[0] * H;
    const bandBot = loc.preferredBandY[1] * H;
    let dy = 0;
    if (c.pos.y < bandTop) dy = bandTop - c.pos.y;
    else if (c.pos.y > bandBot) dy = bandBot - c.pos.y;
    if (dy !== 0 && c.state !== 'seeking-food' && c.state !== 'fleeing') {
      addForce(0, clamp(dy * 0.6, -loc.maxAccel, loc.maxAccel));
    }
  }

  integrateSwimmer(c, ctx, dt, acc.x, acc.y);
}

function integrateSwimmer(c: CreatureInstance, ctx: BehaviorContext, dt: number, ax: number, ay: number): void {
  const loc = c.species.locomotion;
  const biome = ctx.biome;
  const oldSpeed = Math.hypot(c.vel.x, c.vel.y);
  const oldAngle = oldSpeed > 1e-3 ? Math.atan2(c.vel.y, c.vel.x) : c.headingRad;

  let vx = c.vel.x + ax * dt;
  let vy = c.vel.y + ay * dt;
  const drag = 1 - clamp(biome.physics.fluidDrag, 0, 5) * dt * 0.5;
  vx *= drag;
  vy *= drag;

  // Speed limits (vertical motion capped — fish mostly swim horizontally)
  const maxSp = c.state === 'dart' || c.state === 'fleeing' ? loc.maxSpeed : Math.min(loc.maxSpeed, loc.cruiseSpeed * 1.5);
  const vyCap = (c.state === 'fleeing' || c.state === 'seeking-food' ? 0.7 : 0.45) * loc.maxSpeed;
  vy = clamp(vy, -vyCap, vyCap);
  let sp = Math.hypot(vx, vy);
  if (sp > maxSp) {
    vx *= maxSp / sp;
    vy *= maxSp / sp;
    sp = maxSp;
  }

  // Turn-rate limit (smooth fish-like arcs). Below a small speed we allow free turning.
  if (sp > loc.cruiseSpeed * 0.15 && oldSpeed > 1e-3) {
    const newAngle = Math.atan2(vy, vx);
    const diff = normalizeAngle(newAngle - oldAngle);
    const maxTurn = loc.maxTurnRateRad * dt * (c.state === 'fleeing' ? 1.8 : 1);
    if (Math.abs(diff) > maxTurn) {
      const a = oldAngle + Math.sign(diff) * maxTurn;
      vx = Math.cos(a) * sp;
      vy = Math.sin(a) * sp;
    }
  }

  if (!Number.isFinite(vx) || !Number.isFinite(vy)) {
    vx = 0;
    vy = 0;
  }
  c.vel.x = vx;
  c.vel.y = vy;

  const flow = biome.physics.sampleFlowField(c.pos.x, c.pos.y, ctx.timeSec);
  const fx = Number.isFinite(flow.x) ? flow.x : 0;
  const fy = Number.isFinite(flow.y) ? flow.y : 0;
  c.pos.x += (vx + fx * 0.5) * dt;
  c.pos.y += (vy + fy * 0.5) * dt;

  // Hard containment (last resort)
  const W = biome.worldWidth;
  c.pos.x = clamp(c.pos.x, HARD_MARGIN_X, W - HARD_MARGIN_X);
  const { top, bottom } = swimBounds(biome, c.pos.x);
  c.pos.y = clamp(c.pos.y, top, Math.max(top, bottom));

  // Heading follows velocity, with pitch clamp relative to facing
  if (sp > 1e-3) {
    let h = Math.atan2(vy, vx);
    const base = vx >= 0 ? 0 : Math.PI;
    const pitch = clamp(normalizeAngle(h - base), -MAX_PITCH_RAD, MAX_PITCH_RAD);
    h = normalizeAngle(base + pitch);
    const dh = normalizeAngle(h - c.headingRad);
    c.angularVel = dh / dt;
    c.headingRad = h;
  } else {
    c.angularVel *= 0.8;
  }

  // Swim animation phase (renderer may extrapolate)
  const rig = c.species.meshRig;
  const f = rig.waveFrequency * (0.6 + 1.4 * clamp(sp / loc.maxSpeed, 0, 1)) * (1 + c.tailKick * 0.5);
  c.animPhase = (c.animPhase + Math.PI * 2 * f * dt) % (Math.PI * 2 * 1000);

  updateFacing(c, dt);
}

// ---------------------------------------------------------------------------
// Bottom walkers (crab side-scuttle)
// ---------------------------------------------------------------------------
export function updateWalker(c: CreatureInstance, ctx: BehaviorContext, dt: number): void {
  const loc = c.species.locomotion;
  const biome = ctx.biome;
  const rng = ctx.rng;
  const W = biome.worldWidth;
  tickCommon(c, dt);

  const len = bodyLength(c);
  // Bottom walkers (crabs) smoothly weave both behind (z < 0.5) and in front of (z >= 0.5) foreground rocks
  if (biome.id === 'ocean') {
    let zt = walkerTargetZ.get(c);
    if (zt === undefined || (c.state === 'idle' && c.stateTimer <= dt * 2)) {
      zt = rng() < 0.45 ? 0.38 : 0.86;
      walkerTargetZ.set(c, zt);
    }
    c.z += (zt - c.z) * Math.min(1, dt * 1.4);
  }
  if (c.state === 'fleeing' && c.stateTimer <= 0) {
    c.fleeOrigin = null;
    enterState(c, 'idle', randRange(rng, 1, 3));
  }
  if (c.state === 'hiding' && c.stateTimer <= 0) {
    enterState(c, 'idle', randRange(rng, 1, 3));
  }
  if (c.state === 'eating' && c.stateTimer <= 0) enterState(c, 'idle', randRange(rng, 1.5, 4));

  const busy = c.state === 'fleeing' || c.state === 'eating' || c.state === 'hiding';
  const pellet = busy ? null : selectFood(c, ctx, true);
  let targetVx = 0;

  if (c.state === 'hiding' && c.homePos) {
    const dx = c.homePos.x - c.pos.x;
    targetVx = Math.abs(dx) > 16 ? Math.sign(dx) * loc.maxSpeed : 0;
  } else if (c.state === 'fleeing' && c.fleeOrigin) {
    const dir = c.pos.x >= c.fleeOrigin.x ? 1 : -1;
    targetVx = dir * loc.maxSpeed;
  } else if (pellet) {
    if (c.state !== 'seeking-food') enterState(c, 'seeking-food', 0);
    const dx = pellet.x - c.pos.x;
    if (Math.abs(dx) < len * 0.4 && tryEat(c, ctx, pellet, len * 0.6 + pellet.radius + 20)) {
      targetVx = 0;
    } else {
      targetVx = Math.sign(dx) * Math.min(loc.maxSpeed, loc.cruiseSpeed * 1.3) * clamp(Math.abs(dx) / (len * 0.8), 0.25, 1);
    }
  } else {
    if (c.state === 'seeking-food') enterState(c, 'idle', randRange(rng, 1, 3));
    if (c.state !== 'idle' && c.state !== 'wander') enterState(c, 'idle', randRange(rng, 1, 3));
    if (c.stateTimer <= 0) {
      if (c.state === 'idle') {
        enterState(c, 'wander', randRange(rng, 0.8, 2.5));
        c.wanderAngle = rng() < 0.5 ? 0 : Math.PI; // reuse as walk direction
      } else {
        enterState(c, 'idle', randRange(rng, 2, 6));
      }
    }
    if (c.state === 'wander') {
      const dir = Math.cos(c.wanderAngle) >= 0 ? 1 : -1;
      targetVx = dir * loc.cruiseSpeed;
    }
  }

  // Edge reversal (40px margin)
  const edge = 40 + len * 0.5;
  if (c.pos.x < edge && targetVx < 0) {
    targetVx = -targetVx;
    c.wanderAngle = 0;
  } else if (c.pos.x > W - edge && targetVx > 0) {
    targetVx = -targetVx;
    c.wanderAngle = Math.PI;
  }

  // Accelerate horizontally only
  const dv = targetVx - c.vel.x;
  const maxDv = loc.maxAccel * dt;
  c.vel.x += clamp(dv, -maxDv, maxDv);
  const oldY = c.pos.y;
  c.pos.x = clamp(c.pos.x + c.vel.x * dt, HARD_MARGIN_X, W - HARD_MARGIN_X);
  const baseGroundY = walkerY(biome, c, c.pos.x);
  const gait = Math.abs(c.vel.x) / Math.max(1, loc.cruiseSpeed);
  c.animPhase = (c.animPhase + Math.PI * 2 * (0.4 + 2.6 * gait) * dt) % (Math.PI * 2 * 1000);

  if (loc.mode === 'hop' && gait > 0.1) {
    const hopHeight = Math.min(36, len * 0.42) * clamp(gait, 0.2, 1.2);
    c.pos.y = baseGroundY - Math.abs(Math.sin(c.animPhase * 0.5)) * hopHeight;
  } else {
    c.pos.y = baseGroundY;
  }
  c.vel.y = (c.pos.y - oldY) / dt;

  // Body tilt follows the terrain slope (±15°)
  const slope = clamp(biome.terrain.getSlopeRad(clamp(c.pos.x / W, 0, 1)), -CRAB_MAX_SLOPE_RAD, CRAB_MAX_SLOPE_RAD);
  const prevH = c.headingRad;
  c.headingRad = Number.isFinite(slope) ? slope : 0;
  c.angularVel = normalizeAngle(c.headingRad - prevH) / dt;

  if (c.species.meshRig.flipAxis === 'none') {
    c.facing = 1;
    c.targetFacing = 1;
    c.flipProgress = 0;
  } else {
    updateFacing(c, dt);
  }
}

// ---------------------------------------------------------------------------
// Anchored (anemone-like, purely decorative swaying creatures)
// ---------------------------------------------------------------------------
export function updateAnchored(c: CreatureInstance, dt: number): void {
  tickCommon(c, dt);
  c.vel.x = 0;
  c.vel.y = 0;
  c.angularVel = 0;
  c.animPhase = (c.animPhase + Math.PI * 2 * c.species.meshRig.waveFrequency * dt) % (Math.PI * 2 * 1000);
}

/** Startle reaction from a user tap ("ripple"). Returns true if the creature reacted. */
export function applyRipple(c: CreatureInstance, x: number, y: number, rng: () => number): 'flee' | 'curious' | null {
  const dx = c.pos.x - x;
  const dy = c.pos.y - y;
  const d = Math.hypot(dx, dy);
  const fleeR = 180 * (0.7 + c.shyness);
  if (d < fleeR) {
    c.fleeOrigin = { x, y };
    c.curiousTarget = null;
    c.state = 'fleeing';
    c.stateTimer = randRange(rng, 2, 4);
    c.tailKick = 1;
    return 'flee';
  }
  if (!isWalker(c.species) && c.curiosity > 0.6 && d < 420 && c.state !== 'seeking-food' && rng() < 0.3) {
    c.curiousTarget = { x, y };
    c.state = 'curious';
    c.stateTimer = 2.5;
    return 'curious';
  }
  return null;
}
