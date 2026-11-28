import {
  Container,
  MeshRope,
  Particle,
  ParticleContainer,
  Point,
  Rectangle,
  RopeGeometry,
  Sprite,
} from 'pixi.js';
import type { BiomePlugin, CreatureInstance } from '../../types/world';
import type { LandTextures } from '../../biomes/biomeArtwork';
import { createRng, randRange } from '../core/rng';
import { kelpOffsetAt } from './kelpMath';

const BG_X = -240;
const BG_W = 2400;
const BG_H = 1080;

const PLANT_SPRING_K = 9;
const PLANT_DAMPING = 3.2;
const PLANT_PROXIMITY_X = 64;

const PARTICLE_POOL_SIZE = 100;
const CLOUD_DRIFT_SPEED = 10;

interface SwayPlantStrand {
  rope: MeshRope;
  points: Point[];
  baseX: number;
  baseY: number;
  height: number;
  phase: number;
  amplitude: number;
  omega: number;
  windBias: number;
  impulse: number;
  impulseVel: number;
}

interface AmbientParticleSlot {
  particle: Particle;
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  wobbleAmp: number;
  wobbleFreq: number;
  wobblePhase: number;
  baseScale: number;
  maxAlpha: number;
  age: number;
  life: number;
}

export class LandBiomeScene {
  readonly root: Container;
  readonly farCreatureLayer: Container;
  readonly nearCreatureLayer: Container;
  readonly foodLayer: Container;
  readonly overlayLayer: Container;

  private readonly biome: BiomePlugin;
  private readonly rng: () => number;

  private readonly cloudsA: Sprite;
  private readonly cloudsB: Sprite;
  private readonly swayStrands: SwayPlantStrand[] = [];
  private readonly particleContainer: ParticleContainer;
  private readonly particlePool: AmbientParticleSlot[] = [];

  private qualityLevel: 0 | 1 | 2 = 2;
  private floraAccumSec = 0;
  private activeParticleCap = PARTICLE_POOL_SIZE;
  private spawnCooldown = 0;

  constructor(biome: BiomePlugin, textures: LandTextures) {
    this.biome = biome;
    this.rng = createRng(biome.id === 'desert' ? 20261202 : 20261201);

    this.root = new Container();
    this.farCreatureLayer = new Container();
    this.nearCreatureLayer = new Container();
    this.foodLayer = new Container();
    this.overlayLayer = new Container();

    // L0: Sky gradient
    const skySprite = new Sprite(textures.sky);
    skySprite.x = BG_X;
    skySprite.y = 0;
    skySprite.width = BG_W;
    skySprite.height = BG_H;
    this.root.addChild(skySprite);

    // L1: Clouds with seamless slow horizontal drift
    const cloudsLayer = new Container();
    this.cloudsA = new Sprite(textures.clouds);
    this.cloudsA.x = BG_X;
    this.cloudsA.y = 0;
    this.cloudsB = new Sprite(textures.clouds);
    this.cloudsB.x = BG_X - BG_W;
    this.cloudsB.y = 0;
    cloudsLayer.addChild(this.cloudsA, this.cloudsB);
    this.root.addChild(cloudsLayer);

    // L2: Far hills / mesas
    const farHillsSprite = new Sprite(textures.farHills);
    farHillsSprite.x = BG_X;
    farHillsSprite.y = 0;
    this.root.addChild(farHillsSprite);

    // L3: Mid-ground hills, trees, dunes & oasis
    const midGroundSprite = new Sprite(textures.midGround);
    midGroundSprite.x = BG_X;
    midGroundSprite.y = 0;
    this.root.addChild(midGroundSprite);

    // L4: Far creature layer
    this.root.addChild(this.farCreatureLayer);

    // L5: Ground floor
    const groundSprite = new Sprite(textures.ground);
    groundSprite.x = BG_X;
    groundSprite.y = 0;
    this.root.addChild(groundSprite);

    // L6: Foreground framing + MeshRope swaying grass/flowers/cacti
    const foregroundLayer = new Container();
    const foregroundSprite = new Sprite(textures.foreground);
    foregroundSprite.x = BG_X;
    foregroundSprite.y = 0;
    foregroundLayer.addChild(foregroundSprite);

    const isDesert = biome.id === 'desert';
    const plantSpecs: [number, number, number, number, number][] = isDesert
      ? [
          [110, 995, 130, 8, 1],
          [240, 965, 115, 8, 2],
          [520, 920, 105, 8, 1],
          [890, 945, 125, 8, 0],
          [1390, 935, 110, 8, 1],
          [1675, 955, 120, 8, 2],
          [1840, 990, 135, 8, 0],
        ]
      : [
          [90, 995, 145, 8, 0],
          [145, 1005, 130, 8, 1],
          [390, 920, 115, 8, 2],
          [670, 935, 125, 8, 0],
          [1040, 925, 120, 8, 1],
          [1420, 940, 130, 8, 2],
          [1790, 995, 140, 8, 0],
          [1850, 1008, 125, 8, 1],
        ];

    const plantTextures = textures.swayPlants;
    if (plantTextures.length > 0) {
      for (let i = 0; i < plantSpecs.length; i++) {
        const [px, py, ph, ptsCount, texIdx] = plantSpecs[i];
        const strand = this.createSwayStrand(
          px,
          py,
          ph,
          ptsCount,
          plantTextures[texIdx % plantTextures.length],
          i * 0.85,
          isDesert ? 7 + (i % 2) * 3 : 11 + (i % 3) * 2.5,
          isDesert ? 1.05 : 1.35 + (i % 2) * 0.2,
          isDesert ? 2.0 : 3.0,
        );
        foregroundLayer.addChild(strand.rope);
        this.swayStrands.push(strand);
      }
    }
    this.root.addChild(foregroundLayer);

    // L7: Food layer
    this.root.addChild(this.foodLayer);

    // L8: Near creature layer
    this.root.addChild(this.nearCreatureLayer);

    // L9: Ambient floating particles (dandelion puffs / shimmering sand motes, pool 100)
    this.particleContainer = new ParticleContainer({
      texture: textures.particle,
      boundsArea: new Rectangle(BG_X, 0, BG_W, BG_H),
      dynamicProperties: {
        position: true,
        scale: true,
        rotation: false,
        uvs: false,
        color: true,
      },
    });
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = new Particle({
        texture: textures.particle,
        anchorX: 0.5,
        anchorY: 0.5,
        x: -9999,
        y: -9999,
        scaleX: 0.25,
        scaleY: 0.25,
        alpha: 0,
      });
      this.particleContainer.addParticle(p);
      this.particlePool.push({
        particle: p,
        active: false,
        x: -9999,
        y: -9999,
        vx: 20,
        vy: -8,
        wobbleAmp: 8,
        wobbleFreq: 1.5,
        wobblePhase: 0,
        baseScale: 0.25,
        maxAlpha: 0.75,
        age: 0,
        life: 8,
      });
    }
    this.root.addChild(this.particleContainer);

    // Seed initial ambient particles
    for (let i = 0; i < 28; i++) {
      this.activateParticle(
        randRange(this.rng, 0, this.biome.worldWidth),
        randRange(this.rng, 140, 880),
        isDesert ? randRange(this.rng, 28, 56) : randRange(this.rng, 14, 34),
        isDesert ? randRange(this.rng, -6, 6) : randRange(this.rng, -16, 4),
      );
    }

    // L10: Overlay layer
    this.root.addChild(this.overlayLayer);
  }

  private createSwayStrand(
    baseX: number,
    baseY: number,
    height: number,
    pointCount: number,
    texture: LandTextures['swayPlants'][number],
    phase: number,
    amplitude: number,
    omega: number,
    windBias: number,
  ): SwayPlantStrand {
    const points: Point[] = new Array(pointCount);
    const stepY = height / (pointCount - 1);
    for (let i = 0; i < pointCount; i++) {
      points[i] = new Point(0, -i * stepY);
    }
    const rope = new MeshRope({
      texture,
      points,
      textureScale: 0,
    });
    rope.x = baseX;
    rope.y = baseY;
    rope.autoUpdate = false;

    const strand: SwayPlantStrand = {
      rope,
      points,
      baseX,
      baseY,
      height,
      phase,
      amplitude,
      omega,
      windBias,
      impulse: 0,
      impulseVel: 0,
    };
    this.applyPlantPoints(strand, 0);
    return strand;
  }

  private applyPlantPoints(strand: SwayPlantStrand, timeSec: number): void {
    const pts = strand.points;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      pts[i].x = kelpOffsetAt(
        i,
        n,
        timeSec,
        strand.phase,
        strand.amplitude,
        strand.omega,
        strand.windBias,
        strand.impulse,
      );
    }
    const geom = strand.rope.geometry as RopeGeometry;
    geom.update();
  }

  private activateParticle(x: number, y: number, vx?: number, vy?: number): void {
    const isDesert = this.biome.id === 'desert';
    for (let i = 0; i < this.activeParticleCap; i++) {
      const slot = this.particlePool[i];
      if (!slot.active) {
        slot.active = true;
        slot.x = x;
        slot.y = y;
        slot.vx = vx ?? (isDesert ? randRange(this.rng, 32, 68) : randRange(this.rng, 12, 34));
        slot.vy = vy ?? (isDesert ? randRange(this.rng, -8, 8) : randRange(this.rng, -18, 6));
        slot.wobbleAmp = randRange(this.rng, 5, 15);
        slot.wobbleFreq = randRange(this.rng, 1.2, 2.6);
        slot.wobblePhase = randRange(this.rng, 0, Math.PI * 2);
        slot.baseScale = randRange(this.rng, 0.16, 0.36);
        slot.maxAlpha = randRange(this.rng, 0.45, 0.85);
        slot.age = 0;
        slot.life = randRange(this.rng, 6, 12);
        slot.particle.x = x;
        slot.particle.y = y;
        slot.particle.scaleX = slot.baseScale;
        slot.particle.scaleY = slot.baseScale;
        slot.particle.alpha = slot.maxAlpha;
        return;
      }
    }
  }

  spawnSplashBubbles(x: number, y: number, count: number): void {
    const n = Math.min(count, 24);
    for (let i = 0; i < n; i++) {
      this.activateParticle(
        x + randRange(this.rng, -24, 24),
        y + randRange(this.rng, -18, 18),
        randRange(this.rng, -24, 42),
        randRange(this.rng, -36, -12),
      );
    }
  }

  setQualityLevel(level: 0 | 1 | 2): void {
    this.qualityLevel = level;
    const nextCap = level === 0 ? Math.floor(PARTICLE_POOL_SIZE * 0.5) : PARTICLE_POOL_SIZE;
    if (nextCap < this.activeParticleCap) {
      for (let i = nextCap; i < PARTICLE_POOL_SIZE; i++) {
        const slot = this.particlePool[i];
        if (slot.active) {
          slot.active = false;
          slot.particle.alpha = 0;
          slot.particle.y = -9999;
        }
      }
    }
    this.activeParticleCap = nextCap;
  }

  update(dt: number, timeSec: number, creatures: readonly CreatureInstance[]): void {
    const clampedDt = Math.min(dt, 0.1);

    // L1: Clouds slow horizontal drift with seamless wrap
    this.cloudsA.x += CLOUD_DRIFT_SPEED * clampedDt;
    this.cloudsB.x += CLOUD_DRIFT_SPEED * clampedDt;
    if (this.cloudsA.x >= BG_X + BG_W) {
      this.cloudsA.x = this.cloudsB.x - BG_W;
    }
    if (this.cloudsB.x >= BG_X + BG_W) {
      this.cloudsB.x = this.cloudsA.x - BG_W;
    }

    // L6: Swaying plants creature-brush impulse + spring recovery
    for (let i = 0; i < this.swayStrands.length; i++) {
      const strand = this.swayStrands[i];
      const topY = strand.baseY - strand.height;

      for (let c = 0; c < creatures.length; c++) {
        const cr = creatures[c];
        const dx = cr.pos.x - strand.baseX;
        if (dx > -PLANT_PROXIMITY_X && dx < PLANT_PROXIMITY_X) {
          const cy = cr.pos.y;
          if (cy >= topY && cy <= strand.baseY) {
            const weight = 1 - Math.abs(dx) / PLANT_PROXIMITY_X;
            const push = (cr.vel.x * 0.35 + (dx >= 0 ? -16 : 16)) * weight;
            strand.impulseVel += push * clampedDt * 4;
          }
        }
      }

      const accel = -PLANT_SPRING_K * strand.impulse - PLANT_DAMPING * strand.impulseVel;
      strand.impulseVel += accel * clampedDt;
      strand.impulse += strand.impulseVel * clampedDt;
      if (strand.impulse > 50) strand.impulse = 50;
      else if (strand.impulse < -50) strand.impulse = -50;
    }

    this.floraAccumSec += clampedDt;
    const floraStep = this.qualityLevel === 0 ? 1 / 15 : 0;
    if (this.floraAccumSec >= floraStep) {
      this.floraAccumSec = 0;
      for (let i = 0; i < this.swayStrands.length; i++) {
        this.applyPlantPoints(this.swayStrands[i], timeSec);
      }
    }

    // L9: Ambient dandelion / sand-wind particles
    this.spawnCooldown -= clampedDt;
    if (this.spawnCooldown <= 0) {
      this.spawnCooldown = this.qualityLevel === 0 ? 0.45 : 0.22;
      this.activateParticle(
        randRange(this.rng, -120, this.biome.worldWidth * 0.85),
        randRange(this.rng, 160, 880),
      );
    }

    const maxX = this.biome.worldWidth + 160;
    for (let i = 0; i < this.activeParticleCap; i++) {
      const slot = this.particlePool[i];
      if (!slot.active) continue;

      slot.age += clampedDt;
      slot.x += slot.vx * clampedDt;
      slot.y += slot.vy * clampedDt;

      if (slot.age >= slot.life || slot.x > maxX || slot.y < 40 || slot.y > BG_H - 20) {
        slot.active = false;
        slot.particle.alpha = 0;
        slot.particle.y = -9999;
        continue;
      }

      const wobbleY = Math.sin(timeSec * slot.wobbleFreq + slot.wobblePhase) * slot.wobbleAmp;
      slot.particle.x = slot.x;
      slot.particle.y = slot.y + wobbleY;

      const lifeT = slot.age / slot.life;
      const fade = lifeT < 0.15 ? lifeT / 0.15 : lifeT > 0.75 ? (1 - lifeT) / 0.25 : 1;
      slot.particle.alpha = slot.maxAlpha * Math.max(0, fade);
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
