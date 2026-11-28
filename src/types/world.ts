export type BiomeId = 'ocean' | 'grassland' | 'desert';

export type LocomotionMode =
  | 'swim-free'
  | 'swim-school'
  | 'vertical-bob'
  | 'bottom-walk'
  | 'ground-walk'
  | 'hop'
  | 'fly-glide'
  | 'burrow'
  | 'anchored-sway';

export type TrophicRole = 'producer' | 'herbivore' | 'omnivore' | 'carnivore';
export type CreatureSource = 'preset' | 'digital' | 'scan' | 'offspring';
export type PaletteCategory = 'fish' | 'school' | 'bottom' | 'large' | 'my-drawings';

export interface Vec2 {
  x: number;
  y: number;
}

export interface MeshRigSpec {
  deformMode: 'spine-wave' | 'wing-flap' | 'walk-bob' | 'anchored-sway' | 'rigid';
  cols: number;
  rows: number;
  uHinge: number;
  tailAmp: number;
  waveFrequency: number;
  flipAxis: 'horizontal' | 'none';
  anchor: Vec2;
}

export interface SpeciesDefinition {
  id: string;
  biomeId: BiomeId;
  nameKo: string;
  nameEn: string;
  description: string;
  paletteCategory: PaletteCategory;
  defaultSpawnCount: number;
  sizePx: number;
  aspectRatio: number; // width / height
  accentColor: string;
  meshRig: MeshRigSpec;
  locomotion: {
    mode: LocomotionMode;
    cruiseSpeed: number;
    maxSpeed: number;
    maxAccel: number;
    maxTurnRateRad: number;
    preferredBandY: [minNorm: number, maxNorm: number];
    depthRange: [zMin: number, zMax: number];
    boids?: {
      perceptionRadius: number;
      separation: number;
      alignment: number;
      cohesion: number;
    };
    territoryAnchorTag?: string;
  };
  personalityRange: {
    curiosity: [number, number];
    shyness: [number, number];
    territoriality: [number, number];
  };
  ecology: {
    role: TrophicRole;
    sizeRank: 1 | 2 | 3 | 4;
    dietSpeciesIds: string[];
    maxEnergy: number;
    basalDecayPerSec: number;
    reproductionEnergyMin: number;
    reproductionCooldownSec: number;
    carryingCapacity: number;
    minPopulationFloor: number;
  };
}

export interface CreatureRecord {
  id: string;
  schemaVersion: 1;
  speciesId: string;
  templateId?: string;
  biomeId: BiomeId;
  nickname: string;
  studentName?: string;
  speechBubble?: string;
  source: CreatureSource;
  visibility: 'active' | 'archived';
  textureRef:
    | { kind: 'builtin' }
    | { kind: 'local-blob'; blobKey: string; thumbBlobKey?: string }
    | { kind: 'remote-url'; textureUrl: string; thumbUrl?: string };
  scale: number;
  createdAt: number;
  roomId?: string;
  authorDeviceId?: string;
}

export type CreatureBehaviorState =
  | 'wander'
  | 'idle'
  | 'dart'
  | 'schooling'
  | 'seeking-food'
  | 'eating'
  | 'fleeing'
  | 'curious'
  | 'territory'
  | 'hiding';

export interface CreatureInstance {
  record: CreatureRecord;
  species: SpeciesDefinition;
  pos: Vec2;
  prevPos: Vec2;
  vel: Vec2;
  headingRad: number;
  prevHeadingRad: number;
  angularVel: number;
  z: number;
  facing: 1 | -1;
  targetFacing: 1 | -1;
  turnHoldTimer: number;
  flipProgress: number; // 0..1 squash turn
  state: CreatureBehaviorState;
  stateTimer: number;
  eatAnimTimer: number;
  animPhase: number;
  tailKick: number;
  energy: number;
  hunger: number;
  ageSec: number;
  curiosity: number;
  shyness: number;
  territoriality: number;
  homePos: Vec2 | null;
  targetFoodId: string | null;
  wanderAngle: number;
  fleeOrigin: Vec2 | null;
  curiousTarget: Vec2 | null;
  spawnAlpha: number;
}

export interface FoodPellet {
  id: string;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  baseX: number;
  ageSec: number;
  settled: boolean;
  settledAgeSec: number;
  claimedBy: string[];
  radius: number;
  color: number;
}

export interface ShelterZone {
  id: string;
  tag: string;
  x: number;
  y: number;
  radius: number;
}

export interface BiomePlugin {
  id: BiomeId;
  nameKo: string;
  worldWidth: number;
  worldHeight: number;
  physics: {
    gravityY: number;
    fluidDrag: number;
    sampleFlowField(x: number, y: number, t: number): Vec2;
  };
  terrain: {
    getGroundY(normX: number): number;
    getCeilingY(normX: number): number;
    getSlopeRad(normX: number): number;
    getShelterZones(): ShelterZone[];
  };
  foodPhysics: {
    terminalFallSpeedY: number;
    settlesOnGround: boolean;
  };
  allowedLocomotions: LocomotionMode[];
}

export type WorldCommand =
  | {
      type: 'SPAWN_CREATURES';
      records: CreatureRecord[];
      at?: { normX: number; normY: number };
      entry: 'bubble-pop' | 'edge-swim-in' | 'birth';
    }
  | { type: 'DROP_FOOD'; normX: number; normY: number }
  | { type: 'TRIGGER_RIPPLE'; normX: number; normY: number }
  | { type: 'ARCHIVE_OR_CLEAR'; scope: 'presets-only' | 'all-to-archive' }
  | { type: 'RESTORE_LAST_CLEAR' }
  | { type: 'SET_TIME_SCALE'; timeScale: number }
  | { type: 'SET_MAX_POPULATION'; maxPopulation: number }
  | { type: 'SET_ECOSYSTEM_ENABLED'; enabled: boolean }
  | { type: 'RESET_DEFAULT_LINEUP' };

export type WorldEvent =
  | {
      type: 'POPULATION_CHANGED';
      totalCount: number;
      bySpecies: Record<string, number>;
      foodCount: number;
      ecosystemEnabled?: boolean;
      trophicCounts?: { producer: number; herbivore: number; carnivore: number };
    }
  | {
      type: 'ECOLOGY_FEEDBACK';
      kind: 'ate' | 'spawned' | 'food-dropped' | 'ripple' | 'born' | 'hid';
      x: number;
      y: number;
      speciesId?: string;
    }
  | {
      type: 'CLEAR_COMPLETED';
      scope: 'presets-only' | 'all-to-archive';
      archivedCount: number;
      removedCount: number;
    }
  | {
      type: 'CAPACITY_EVICTED';
      creatureId: string;
    };

export interface RepoSyncEvent {
  type: 'saved' | 'updated' | 'removed';
  id: string;
}

export interface CreatureRepository {
  list(filter?: {
    biomeId?: BiomeId;
    visibility?: 'active' | 'archived';
    source?: CreatureSource;
  }): Promise<CreatureRecord[]>;
  save(
    record: CreatureRecord,
    blobs?: { texture: Blob; thumb?: Blob },
  ): Promise<CreatureRecord>;
  updateVisibility(ids: string[], visibility: 'active' | 'archived'): Promise<void>;
  remove(id: string): Promise<void>;
  resolveTextureUrl(record: CreatureRecord): Promise<string | null>;
  subscribe(onEvent: (evt: RepoSyncEvent) => void): () => void;
}
