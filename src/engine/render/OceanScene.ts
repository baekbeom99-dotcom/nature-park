import {
  Container,
  Graphics,
  MeshRope,
  Particle,
  ParticleContainer,
  Point,
  Rectangle,
  RopeGeometry,
  Sprite,
  Texture,
} from 'pixi.js';
import type { BiomePlugin, CreatureInstance } from '../../types/world';
import type { OceanTextures } from '../../biomes/ocean/oceanArtwork';
import { createRng, randRange } from '../core/rng';
import { computeKelpOffsets, kelpOffsetAt } from './kelpMath';

export { computeKelpOffsets, kelpOffsetAt };

const BG_X = -240;
const BG_W = 2400;
const BG_H = 1080;

const KELP_SPRING_K = 8;
const KELP_DAMPING = 3;
const KELP_PROXIMITY_X = 60;

const BUBBLE_POOL_SIZE = 150;

interface LightRayRig {
  sprite: Sprite;
  baseX: number;
  baseAlpha: number;
  ampAlpha: number;
  freq: number;
  phase: number;
  baseRotation: number;
}

interface FarFishRig {
  sprite: Sprite;
  speed: number;
  dir: 1 | -1;
  baseY: number;
  bobPhase: number;
}

interface KelpStrand {
  rope: MeshRope;
  points: Point[];
  baseX: number;
  baseY: number;
  height: number;
  phase: number;
  amplitude: number;
  omega: number;
  currentBias: number;
  impulse: number;
  impulseVel: number;
}

interface AnemoneRig {
  sprite: Sprite;
  phase: number;
  baseScaleX: number;
  baseScaleY: number;
}

interface SwayPropRig {
  sprite: Sprite;
  phase: number;
  freq: number;
  rotAmp: number;
  baseScaleX: number;
  baseScaleY: number;
  breatheAmp: number;
}

interface InteractiveRockRig {
  id: 'left' | 'right';
  container: Container;
  rockSprite: Sprite;
  eyesGroup: Graphics;
  baseX: number;
  baseY: number;
  hitHalfW: number;
  hitHalfH: number;
  tapCount: number;
  shakeTimer: number;
  eyePeekTimer: number;
  nextSpawn: 'crab' | 'octopus';
}

interface BubbleSlot {
  particle: Particle;
  active: boolean;
  baseX: number;
  y: number;
  vy: number;
  wobbleAmp: number;
  wobbleFreq: number;
  wobblePhase: number;
  baseScale: number;
  maxAlpha: number;
}

interface BubbleEmitter {
  x: number;
  y: number;
  cooldown: number;
  intervalMin: number;
  intervalMax: number;
  burstMin: number;
  burstMax: number;
}

export class OceanScene {
  readonly root: Container;
  readonly farCreatureLayer: Container;
  readonly nearCreatureLayer: Container;
  readonly foodLayer: Container;
  readonly overlayLayer: Container;

  private readonly biome: BiomePlugin;
  private readonly rng: () => number;

  private readonly surfaceSprite: Sprite;
  private readonly lightRays: LightRayRig[] = [];
  private readonly farFishes: FarFishRig[] = [];
  private readonly kelpStrands: KelpStrand[] = [];
  private readonly anemones: AnemoneRig[] = [];
  private readonly swayingProps: SwayPropRig[] = [];
  private readonly interactiveRocks: InteractiveRockRig[] = [];
  private readonly midPropsLayer: Container;
  private readonly seabedPropsLayer: Container;
  private readonly nearPropsLayer: Container;
  private readonly forePropsLayer: Container;
  private destroyed = false;
  private readonly bubbleContainer: ParticleContainer;
  private readonly bubblePool: BubbleSlot[] = [];
  private readonly emitters: BubbleEmitter[] = [];
  private readonly causticsA: Sprite;
  private readonly causticsB: Sprite;
  private readonly causticsLayer: Container;

  private qualityLevel: 0 | 1 | 2 = 2;
  private floraAccumSec = 0;
  private activeBubbleCap = BUBBLE_POOL_SIZE;

  constructor(biome: BiomePlugin, textures: OceanTextures) {
    this.biome = biome;
    this.rng = createRng(20261128);

    this.root = new Container();
    this.farCreatureLayer = new Container();
    this.nearCreatureLayer = new Container();
    this.foodLayer = new Container();
    this.overlayLayer = new Container();
    this.midPropsLayer = new Container();
    this.seabedPropsLayer = new Container();
    this.nearPropsLayer = new Container();
    this.forePropsLayer = new Container();

    // L0: Water gradient background (stretched to 2400x1080 at x=-240)
    const waterSprite = new Sprite(textures.water);
    waterSprite.x = BG_X;
    waterSprite.y = 0;
    waterSprite.width = BG_W;
    waterSprite.height = BG_H;
    this.root.addChild(waterSprite);

    // L1: Surface ripple belt at the top
    this.surfaceSprite = new Sprite(textures.surface);
    this.surfaceSprite.x = BG_X;
    this.surfaceSprite.y = 0;
    this.root.addChild(this.surfaceSprite);

    // L2: 7 sunbeam light rays (additive blend, low-frequency alpha/sway oscillation)
    const raysLayer = new Container();
    const rayConfigs: [number, number, number, number][] = [
      [120, 0.24, 1.05, 0.14],
      [410, 0.18, 1.25, 0.16],
      [710, 0.08, 1.35, 0.17],
      [960, 0.0, 1.5, 0.18],
      [1220, -0.08, 1.35, 0.16],
      [1520, -0.17, 1.2, 0.14],
      [1800, -0.24, 1.0, 0.11],
    ];
    for (let i = 0; i < rayConfigs.length; i++) {
      const [rx, rot, scaleX, baseAlpha] = rayConfigs[i];
      const sp = new Sprite(textures.lightRay);
      sp.anchor.set(0.5, 0);
      sp.x = rx;
      sp.y = -20;
      sp.scale.set(scaleX, 1.08);
      sp.rotation = rot;
      sp.blendMode = 'add';
      sp.alpha = baseAlpha;
      raysLayer.addChild(sp);
      this.lightRays.push({
        sprite: sp,
        baseX: rx,
        baseAlpha,
        ampAlpha: 0.04,
        freq: 0.35 + i * 0.07,
        phase: i * 1.15,
        baseRotation: rot,
      });
    }
    this.root.addChild(raysLayer);

    // L3: Far silhouette reef + 5 distant silhouette fish drifting slowly
    const farReefLayer = new Container();
    const farReefSprite = new Sprite(textures.farReef);
    farReefSprite.x = BG_X;
    farReefSprite.y = 0;
    farReefLayer.addChild(farReefSprite);

    const farFishSpecs: [number, number, number, 1 | -1, number][] = [
      [340, 325, 0.72, -1, 18],
      [430, 352, 0.85, -1, 16],
      [1390, 275, 0.76, 1, 20],
      [1120, 390, 0.58, -1, 14],
      [760, 295, 0.64, 1, 15],
    ];
    for (let i = 0; i < farFishSpecs.length; i++) {
      const [fx, fy, sc, dir, spd] = farFishSpecs[i];
      const fsp = new Sprite(textures.farFish);
      fsp.anchor.set(0.5, 0.5);
      fsp.x = fx;
      fsp.y = fy;
      fsp.scale.set(sc * dir, sc);
      fsp.alpha = 0.55;
      farReefLayer.addChild(fsp);
      this.farFishes.push({
        sprite: fsp,
        speed: spd,
        dir,
        baseY: fy,
        bobPhase: i * 1.4,
      });
    }
    this.root.addChild(farReefLayer);

    // L4: Mid-ground reef (central rocky arch + AI mid-ground corals)
    const midReefSprite = new Sprite(textures.midReef);
    midReefSprite.x = BG_X;
    midReefSprite.y = 0;
    this.root.addChild(midReefSprite);
    this.root.addChild(this.midPropsLayer);

    // L5: Far creature layer (schooling fish & distant swimmers behind the seabed/foreground rocks)
    this.root.addChild(this.farCreatureLayer);

    // L6: Sandy lavender seabed
    const seabedSprite = new Sprite(textures.seabed);
    seabedSprite.x = BG_X;
    seabedSprite.y = 0;
    this.root.addChild(seabedSprite);

    // L7: Near reef (left/right foreground rock clusters + AI corals/anemones + swaying kelp)
    const nearReefLayer = new Container();
    const nearLeftSprite = new Sprite(textures.nearLeft);
    nearLeftSprite.x = BG_X;
    nearLeftSprite.y = 0;
    const nearRightSprite = new Sprite(textures.nearRight);
    nearRightSprite.x = BG_X;
    nearRightSprite.y = 0;
    nearReefLayer.addChild(nearLeftSprite);
    nearReefLayer.addChild(nearRightSprite);
    this.nearPropsLayer.sortableChildren = true;
    nearReefLayer.addChild(this.nearPropsLayer);

    // Interactive foreground rocks (tap to shake + peeking eyes under shadow; 3 taps spawns crab/octopus!)
    const rockDefs: {
      id: 'left' | 'right';
      tex?: Texture;
      x: number;
      y: number;
      hitHalfW: number;
      hitHalfH: number;
      firstSpawn: 'crab' | 'octopus';
    }[] = [
      { id: 'left', tex: textures.frontLeftRock, x: 595, y: 942, hitHalfW: 150, hitHalfH: 72, firstSpawn: 'crab' },
      { id: 'right', tex: textures.frontRightRock, x: 1410, y: 928, hitHalfW: 168, hitHalfH: 74, firstSpawn: 'octopus' },
    ];
    for (const def of rockDefs) {
      if (!def.tex) continue;
      const rc = new Container();
      rc.x = def.x;
      rc.y = def.y;
      rc.zIndex = Math.round(def.y - 30);

      // 1. Dark shadow cave matched to rock width, centered on rock bottom rim so rock covers top half (only bottom semicircle exposed!)
      const cave = new Graphics();
      cave.ellipse(0, 0, def.hitHalfW * 0.98, 24).fill({ color: 0x160a20, alpha: 0.9 });
      rc.addChild(cave);

      // 2. Rock sprite placed IN FRONT of the shadow (covers the upper half of the ellipse)
      const sp = new Sprite(def.tex);
      sp.anchor.set(0.5, 0.92);
      rc.addChild(sp);

      // 3. Hidden peeking eyes inside the exposed lower semicircle below the rock edge
      const eyes = new Graphics();
      eyes.circle(-14, 11, 5.0).fill({ color: 0xfff8dc });
      eyes.circle(14, 11, 5.0).fill({ color: 0xfff8dc });
      eyes.circle(-12.5, 11, 2.7).fill({ color: 0x14081d });
      eyes.circle(15.5, 11, 2.7).fill({ color: 0x14081d });
      eyes.circle(-14, 9.7, 1.2).fill({ color: 0xffffff });
      eyes.circle(14, 9.7, 1.2).fill({ color: 0xffffff });
      eyes.alpha = 0.22;
      rc.addChild(eyes);

      this.nearPropsLayer.addChild(rc);
      this.interactiveRocks.push({
        id: def.id,
        container: rc,
        rockSprite: sp,
        eyesGroup: eyes,
        baseX: def.x,
        baseY: def.y,
        hitHalfW: def.hitHalfW,
        hitHalfH: def.hitHalfH,
        tapCount: 0,
        shakeTimer: 0,
        eyePeekTimer: 0,
        nextSpawn: def.firstSpawn,
      });
    }

    // Interactive breathing anemones: 1 beside left rock + 1 inside grounded right-side colony
    const anemoneSpots: [number, number, number][] = [
      [755, 916, 0.72],
      [1745, 880, 0.78],
    ];
    for (let i = 0; i < anemoneSpots.length; i++) {
      const [ax, ay, sc] = anemoneSpots[i];
      const asp = new Sprite(textures.anemone);
      asp.anchor.set(0.5, 0.88);
      asp.x = ax;
      asp.y = ay;
      asp.zIndex = Math.round(ay);
      asp.scale.set(sc, sc);
      this.nearPropsLayer.addChild(asp);
      this.anemones.push({
        sprite: asp,
        phase: i * 2.1,
        baseScaleX: sc,
        baseScaleY: sc,
      });
    }

    // Swaying kelp strands in L7 (rooted at the bottom of the left/right rocks)
    const midKelpSpecs: [number, number, number, number, number][] = [
      [130, 865, 230, 10, 0],
      [172, 875, 195, 10, 1],
      [212, 882, 245, 10, 2],
      [1290, 850, 210, 10, 1],
      [1335, 860, 185, 10, 0],
    ];
    for (let i = 0; i < midKelpSpecs.length; i++) {
      const [kx, ky, kh, ptsCount, texIdx] = midKelpSpecs[i];
      const strand = this.createKelpStrand(
        kx,
        ky,
        kh,
        ptsCount,
        textures.kelp[texIdx % textures.kelp.length],
        i * 0.9,
        13 + (i % 3) * 2,
        1.15 + (i % 2) * 0.18,
        1.5,
      );
      nearReefLayer.addChild(strand.rope);
      this.kelpStrands.push(strand);
    }
    this.root.addChild(nearReefLayer);

    // L7b: Shells & starfish rendered ABOVE the foreground rocks (and below creatures)
    this.root.addChild(this.seabedPropsLayer);

    // L8a: Food layer
    this.root.addChild(this.foodLayer);

    // L8b: Near creature layer (main fish, crabs, turtles, user drawings)
    this.root.addChild(this.nearCreatureLayer);

    // L9: Closest foreground kelp framing the bottom corners (in front of creatures)
    const foreKelpLayer = new Container();
    const foreKelpSpecs: [number, number, number, number, number][] = [
      [48, 995, 260, 10, 0],
      [92, 1010, 220, 10, 2],
      [1825, 1005, 250, 10, 1],
      [1872, 1020, 210, 10, 0],
    ];
    for (let i = 0; i < foreKelpSpecs.length; i++) {
      const [kx, ky, kh, ptsCount, texIdx] = foreKelpSpecs[i];
      const strand = this.createKelpStrand(
        kx,
        ky,
        kh,
        ptsCount,
        textures.kelp[texIdx % textures.kelp.length],
        2.4 + i * 1.1,
        16,
        1.25,
        2.0,
      );
      strand.rope.tint = 0x8ad8a0;
      foreKelpLayer.addChild(strand.rope);
      this.kelpStrands.push(strand);
    }
    foreKelpLayer.addChild(this.forePropsLayer);
    this.root.addChild(foreKelpLayer);

    // L10: Rising bubbles (Pixi v8 ParticleContainer + preallocated 150 Particle pool)
    this.bubbleContainer = new ParticleContainer({
      texture: textures.bubble,
      boundsArea: new Rectangle(BG_X, 0, BG_W, BG_H),
      dynamicProperties: {
        position: true,
        scale: true,
        rotation: false,
        uvs: false,
        color: true,
      },
    });
    for (let i = 0; i < BUBBLE_POOL_SIZE; i++) {
      const p = new Particle({
        texture: textures.bubble,
        anchorX: 0.5,
        anchorY: 0.5,
        x: -9999,
        y: -9999,
        scaleX: 0.25,
        scaleY: 0.25,
        alpha: 0,
      });
      this.bubbleContainer.addParticle(p);
      this.bubblePool.push({
        particle: p,
        active: false,
        baseX: 0,
        y: -9999,
        vy: 60,
        wobbleAmp: 8,
        wobbleFreq: 2,
        wobblePhase: 0,
        baseScale: 0.25,
        maxAlpha: 0.75,
      });
    }
    this.root.addChild(this.bubbleContainer);

    // 5 periodic coral/vent bubble emitters across the reef
    this.emitters.push(
      { x: 265, y: 690, cooldown: 0.4, intervalMin: 1.4, intervalMax: 2.8, burstMin: 2, burstMax: 5 },
      { x: 455, y: 625, cooldown: 1.1, intervalMin: 1.8, intervalMax: 3.4, burstMin: 2, burstMax: 4 },
      { x: 1030, y: 760, cooldown: 0.8, intervalMin: 1.5, intervalMax: 3.0, burstMin: 3, burstMax: 6 },
      { x: 1410, y: 685, cooldown: 1.6, intervalMin: 1.6, intervalMax: 3.2, burstMin: 2, burstMax: 5 },
      { x: 1690, y: 650, cooldown: 0.5, intervalMin: 1.4, intervalMax: 2.9, burstMin: 2, burstMax: 5 },
    );

    // Seed initial ambient bubbles so the tank feels alive on frame 0
    for (let i = 0; i < 24; i++) {
      const em = this.emitters[i % this.emitters.length];
      this.activateBubble(
        em.x + randRange(this.rng, -35, 35),
        randRange(this.rng, 140, em.y),
        randRange(this.rng, 42, 78),
      );
    }

    // L11: Subtle additive caustics shimmer
    this.causticsLayer = new Container();
    this.causticsA = new Sprite(textures.caustics);
    this.causticsA.x = BG_X;
    this.causticsA.y = 660;
    this.causticsA.width = BG_W;
    this.causticsA.height = 420;
    this.causticsA.blendMode = 'add';
    this.causticsA.alpha = 0.06;

    this.causticsB = new Sprite(textures.caustics);
    this.causticsB.x = BG_X;
    this.causticsB.y = 660;
    this.causticsB.width = BG_W;
    this.causticsB.height = 420;
    this.causticsB.blendMode = 'add';
    this.causticsB.alpha = 0.045;

    this.causticsLayer.addChild(this.causticsA);
    this.causticsLayer.addChild(this.causticsB);
    this.root.addChild(this.causticsLayer);

    // L12: Overlay layer for selection rings, debug gizmos, or ripples
    this.root.addChild(this.overlayLayer);

    // Upgrade reef props (corals, anemones, seaweed, shells, starfish) to AI kawaii PNGs
    void this.loadHighResProps();
  }

  private createKelpStrand(
    baseX: number,
    baseY: number,
    height: number,
    pointCount: number,
    texture: OceanTextures['kelp'][number],
    phase: number,
    amplitude: number,
    omega: number,
    currentBias: number,
  ): KelpStrand {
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

    const strand: KelpStrand = {
      rope,
      points,
      baseX,
      baseY,
      height,
      phase,
      amplitude,
      omega,
      currentBias,
      impulse: 0,
      impulseVel: 0,
    };
    this.applyKelpPoints(strand, 0);
    return strand;
  }

  private applyKelpPoints(strand: KelpStrand, timeSec: number): void {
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
        strand.currentBias,
        strand.impulse,
      );
    }
    const geom = strand.rope.geometry as RopeGeometry;
    geom.update();
  }

  private activateBubble(x: number, y: number, vy?: number): void {
    for (let i = 0; i < this.activeBubbleCap; i++) {
      const slot = this.bubblePool[i];
      if (!slot.active) {
        slot.active = true;
        slot.baseX = x;
        slot.y = y;
        slot.vy = vy ?? randRange(this.rng, 45, 88);
        slot.wobbleAmp = randRange(this.rng, 6, 16);
        slot.wobbleFreq = randRange(this.rng, 1.6, 3.2);
        slot.wobblePhase = randRange(this.rng, 0, Math.PI * 2);
        slot.baseScale = randRange(this.rng, 0.14, 0.36);
        slot.maxAlpha = randRange(this.rng, 0.5, 0.85);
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
    const n = Math.min(count, 32);
    for (let i = 0; i < n; i++) {
      this.activateBubble(
        x + randRange(this.rng, -24, 24),
        y + randRange(this.rng, -18, 18),
        randRange(this.rng, 65, 125),
      );
    }
  }

  setQualityLevel(level: 0 | 1 | 2): void {
    this.qualityLevel = level;
    this.causticsLayer.visible = level >= 1;
    const nextCap = level === 0 ? Math.floor(BUBBLE_POOL_SIZE * 0.5) : BUBBLE_POOL_SIZE;
    if (nextCap < this.activeBubbleCap) {
      for (let i = nextCap; i < BUBBLE_POOL_SIZE; i++) {
        const slot = this.bubblePool[i];
        if (slot.active) {
          slot.active = false;
          slot.particle.alpha = 0;
          slot.particle.y = -9999;
        }
      }
    }
    this.activeBubbleCap = nextCap;
  }

  update(dt: number, timeSec: number, creatures: readonly CreatureInstance[]): void {
    const clampedDt = Math.min(dt, 0.1);

    // L1: Subtle surface shimmer drift
    this.surfaceSprite.x = BG_X + Math.sin(timeSec * 0.45) * 18;
    this.surfaceSprite.scale.y = 1 + Math.sin(timeSec * 0.8) * 0.025;

    // L2: Sunbeams gentle pulse & sway
    for (let i = 0; i < this.lightRays.length; i++) {
      const ray = this.lightRays[i];
      const s = Math.sin(timeSec * ray.freq + ray.phase);
      ray.sprite.alpha = ray.baseAlpha + s * ray.ampAlpha;
      ray.sprite.rotation = ray.baseRotation + s * 0.018;
    }

    // L3: Distant silhouette fish cruise
    const maxW = this.biome.worldWidth + 180;
    for (let i = 0; i < this.farFishes.length; i++) {
      const ff = this.farFishes[i];
      ff.sprite.x += ff.speed * ff.dir * clampedDt;
      ff.sprite.y = ff.baseY + Math.sin(timeSec * 1.1 + ff.bobPhase) * 6;
      if (ff.dir === 1 && ff.sprite.x > maxW) {
        ff.sprite.x = -180;
      } else if (ff.dir === -1 && ff.sprite.x < -180) {
        ff.sprite.x = maxW;
      }
    }

    // L7: Anemone breathing oscillation
    for (let i = 0; i < this.anemones.length; i++) {
      const an = this.anemones[i];
      const w = Math.sin(timeSec * 1.8 + an.phase);
      an.sprite.scale.set(an.baseScaleX * (1 + w * 0.045), an.baseScaleY * (1 - w * 0.035));
      an.sprite.rotation = Math.sin(timeSec * 1.2 + an.phase) * 0.04;
    }

    // AI kawaii corals, seaweed & anemones gentle underwater sway
    for (let i = 0; i < this.swayingProps.length; i++) {
      const p = this.swayingProps[i];
      const w = Math.sin(timeSec * p.freq + p.phase);
      p.sprite.rotation = w * p.rotAmp;
      if (p.breatheAmp > 0) {
        p.sprite.scale.set(
          p.baseScaleX * (1 + w * p.breatheAmp),
          p.baseScaleY * (1 - w * p.breatheAmp * 0.75),
        );
      }
    }

    // Interactive rocks: damped wobble + peeking eyes under shadow
    for (let i = 0; i < this.interactiveRocks.length; i++) {
      const rk = this.interactiveRocks[i];
      if (rk.shakeTimer > 0) {
        rk.shakeTimer = Math.max(0, rk.shakeTimer - clampedDt);
        const decay = rk.shakeTimer / 0.55;
        rk.rockSprite.rotation = Math.sin(rk.shakeTimer * 44) * 0.08 * decay;
        rk.rockSprite.x = Math.sin(rk.shakeTimer * 52) * 7 * decay;
        rk.rockSprite.y = -Math.abs(Math.sin(rk.shakeTimer * 26)) * 6 * decay;
      } else {
        rk.rockSprite.rotation = 0;
        rk.rockSprite.x = 0;
        rk.rockSprite.y = 0;
      }

      if (rk.eyePeekTimer > 0) {
        rk.eyePeekTimer = Math.max(0, rk.eyePeekTimer - clampedDt);
        const blink = Math.sin(timeSec * 5.2 + i) > -0.82 ? 1 : 0.15;
        rk.eyesGroup.alpha = Math.min(1, rk.eyePeekTimer * 1.4) * 0.95;
        rk.eyesGroup.scale.set(1.15, blink * 1.15);
      } else {
        // Subtle occasional ambient peek from the dark shadow under the rock
        const ambientPulse = Math.max(0, Math.sin(timeSec * 0.85 + i * 2.7));
        rk.eyesGroup.alpha = ambientPulse > 0.72 ? (ambientPulse - 0.72) * 2.1 : 0.08;
        rk.eyesGroup.scale.set(1, 1);
      }
    }

    // L7 & L9: Kelp proximity spring impulses + vertex updates (throttled to 15Hz at quality 0)
    for (let i = 0; i < this.kelpStrands.length; i++) {
      const strand = this.kelpStrands[i];
      const topY = strand.baseY - strand.height;

      for (let c = 0; c < creatures.length; c++) {
        const cr = creatures[c];
        const dx = cr.pos.x - strand.baseX;
        if (dx > -KELP_PROXIMITY_X && dx < KELP_PROXIMITY_X) {
          const cy = cr.pos.y;
          if (cy >= topY && cy <= strand.baseY) {
            const weight = 1 - Math.abs(dx) / KELP_PROXIMITY_X;
            const push = (cr.vel.x * 0.35 + (dx >= 0 ? -18 : 18)) * weight;
            strand.impulseVel += push * clampedDt * 4;
          }
        }
      }

      // Damped harmonic oscillator: a = -k*x - c*v
      const accel = -KELP_SPRING_K * strand.impulse - KELP_DAMPING * strand.impulseVel;
      strand.impulseVel += accel * clampedDt;
      strand.impulse += strand.impulseVel * clampedDt;
      if (strand.impulse > 55) strand.impulse = 55;
      else if (strand.impulse < -55) strand.impulse = -55;
    }

    this.floraAccumSec += clampedDt;
    const floraStep = this.qualityLevel === 0 ? 1 / 15 : 0;
    if (this.floraAccumSec >= floraStep) {
      this.floraAccumSec = 0;
      for (let i = 0; i < this.kelpStrands.length; i++) {
        this.applyKelpPoints(this.kelpStrands[i], timeSec);
      }
    }

    // L10: Periodic bubble emitters & rising particle simulation
    for (let i = 0; i < this.emitters.length; i++) {
      const em = this.emitters[i];
      em.cooldown -= clampedDt;
      if (em.cooldown <= 0) {
        em.cooldown = randRange(this.rng, em.intervalMin, em.intervalMax);
        const burst = Math.floor(randRange(this.rng, em.burstMin, em.burstMax + 0.99));
        for (let b = 0; b < burst; b++) {
          this.activateBubble(
            em.x + randRange(this.rng, -14, 14),
            em.y + randRange(this.rng, -10, 10),
          );
        }
      }
    }

    const ceilingY = 75;
    for (let i = 0; i < this.activeBubbleCap; i++) {
      const slot = this.bubblePool[i];
      if (!slot.active) continue;
      slot.y -= slot.vy * clampedDt;
      if (slot.y <= ceilingY) {
        slot.active = false;
        slot.particle.alpha = 0;
        slot.particle.y = -9999;
        continue;
      }
      const wobble = Math.sin(timeSec * slot.wobbleFreq + slot.wobblePhase) * slot.wobbleAmp;
      slot.particle.x = slot.baseX + wobble;
      slot.particle.y = slot.y;
      if (slot.y < 180) {
        slot.particle.alpha = slot.maxAlpha * Math.max(0, (slot.y - ceilingY) / 105);
      }
    }

    // L11: Caustics counter-drift
    if (this.causticsLayer.visible) {
      this.causticsA.x = BG_X + Math.sin(timeSec * 0.55) * 32;
      this.causticsA.alpha = 0.055 + Math.sin(timeSec * 0.9) * 0.015;
      this.causticsB.x = BG_X - Math.cos(timeSec * 0.42) * 28;
    }
  }

  private async loadHighResProps(): Promise<void> {
    if (typeof Image === 'undefined') return;
    const base = import.meta.env.BASE_URL ?? '/';
    const keys = [
      'anemone-orange',
      'anemone-pink',
      'kelp-tall',
      'coral-orange',
      'coral-purple',
      'tube-coral',
      'starfish',
      'shell-clam',
      'shell-spiral',
    ] as const;

    const loadTex = (key: string): Promise<[string, Texture] | null> =>
      new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve([key, Texture.from(img)]);
        img.onerror = () => resolve(null);
        img.src = `${base}assets/props/${key}.png`;
      });

    const loaded = await Promise.all(keys.map(loadTex));
    if (this.destroyed) return;

    const map = new Map<string, Texture>();
    for (const item of loaded) {
      if (item) map.set(item[0], item[1]);
    }
    if (map.size === 0) return;

    const place = (
      layer: Container,
      key: string,
      x: number,
      y: number,
      targetH: number,
      anchorY = 0.92,
      flipX = false,
      sway?: { freq: number; rotAmp: number; breatheAmp?: number; phase?: number },
    ) => {
      const tex = map.get(key);
      if (!tex || tex.height <= 0) return;
      const sp = new Sprite(tex);
      sp.anchor.set(0.5, anchorY);
      sp.x = x;
      sp.y = y;
      sp.zIndex = Math.round(y);
      const sc = targetH / tex.height;
      const sx = flipX ? -sc : sc;
      sp.scale.set(sx, sc);
      layer.addChild(sp);
      if (sway) {
        this.swayingProps.push({
          sprite: sp,
          phase: sway.phase ?? x * 0.01,
          freq: sway.freq,
          rotAmp: sway.rotAmp,
          baseScaleX: sx,
          baseScaleY: sc,
          breatheAmp: sway.breatheAmp ?? 0,
        });
      }
    };

    // Upgrade interactive breathing anemones in place with AI orange anemone
    const orangeAnemoneTex = map.get('anemone-orange');
    if (orangeAnemoneTex && orangeAnemoneTex.height > 0) {
      for (const an of this.anemones) {
        an.sprite.texture = orangeAnemoneTex;
        const targetH = an.baseScaleY * 185;
        const sc = targetH / orangeAnemoneTex.height;
        an.baseScaleX = sc;
        an.baseScaleY = sc;
        an.sprite.scale.set(sc, sc);
      }
    }

    // L4 mid-ground: dreamy purple branching corals & right-of-arch seaweed
    place(this.midPropsLayer, 'coral-purple', 1420, 800, 275, 0.94, false, { freq: 0.9, rotAmp: 0.028 });
    place(this.midPropsLayer, 'coral-purple', 1520, 818, 210, 0.94, true, { freq: 1.05, rotAmp: 0.032, phase: 1.4 });
    place(this.midPropsLayer, 'tube-coral', 1470, 825, 125, 0.92, false, { freq: 1.1, rotAmp: 0.02 });
    place(this.midPropsLayer, 'kelp-tall', 1235, 865, 225, 0.95, false, { freq: 1.35, rotAmp: 0.055, breatheAmp: 0.02 });

    // L7b: Seabed starfish & shells flattened + angled so they rest flush on the sandy floor
    const placeFloorProp = (key: string, x: number, y: number, targetH: number, rot: number, flipX = false) => {
      const tex = map.get(key);
      if (!tex || tex.height <= 0) return;
      const sc = targetH / tex.height;
      // Soft ground contact shadow
      const shadow = new Graphics();
      shadow.ellipse(x, y + 4, tex.width * sc * 0.44, targetH * 0.22).fill({ color: 0x58346e, alpha: 0.28 });
      this.seabedPropsLayer.addChild(shadow);

      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 0.68);
      sp.x = x;
      sp.y = y;
      sp.rotation = rot;
      // Perspective flatten on sand (scaleY * 0.66)
      sp.scale.set(flipX ? -sc : sc, sc * 0.66);
      this.seabedPropsLayer.addChild(sp);
    };
    placeFloorProp('starfish', 395, 968, 92, -0.18, false);
    placeFloorProp('starfish', 1075, 946, 72, 0.22, true);
    placeFloorProp('shell-spiral', 845, 978, 102, -0.1, false);
    placeFloorProp('shell-clam', 1320, 1002, 118, 0.1, false);

    // L7 near reef: left coral tree & tube coral (single left anemone sits beside rock at [755, 916])
    place(this.nearPropsLayer, 'coral-orange', 285, 565, 310, 0.94, false, { freq: 0.85, rotAmp: 0.026 });
    place(this.nearPropsLayer, 'tube-coral', 445, 650, 132, 0.92, false, { freq: 1.0, rotAmp: 0.02 });

    // Lush Right-Side Anemone Colony grounded on the sandy floor between shifted right rock and right edge (Y: 860 -> 980)
    place(this.nearPropsLayer, 'anemone-orange', 1835, 860, 146, 0.88, true, { freq: 1.65, rotAmp: 0.035, breatheAmp: 0.042, phase: 0.4 });
    // (anemoneSpots[1] sits right here at [1745, 880] in Y-sorted order!)
    place(this.nearPropsLayer, 'anemone-pink', 1655, 900, 144, 0.88, false, { freq: 1.55, rotAmp: 0.032, breatheAmp: 0.04, phase: 1.1 });
    place(this.nearPropsLayer, 'anemone-orange', 1805, 920, 148, 0.88, false, { freq: 1.8, rotAmp: 0.038, breatheAmp: 0.045, phase: 2.2 });
    place(this.nearPropsLayer, 'anemone-pink', 1875, 940, 142, 0.88, true, { freq: 1.7, rotAmp: 0.032, breatheAmp: 0.042, phase: 3.1 });
    place(this.nearPropsLayer, 'anemone-orange', 1640, 960, 138, 0.88, true, { freq: 1.9, rotAmp: 0.035, breatheAmp: 0.04, phase: 0.8 });
    place(this.nearPropsLayer, 'anemone-pink', 1755, 980, 144, 0.88, false, { freq: 1.6, rotAmp: 0.03, breatheAmp: 0.04, phase: 1.9 });

    // Replace procedural flat kelp ropes with lush AI swaying kelp tufts
    if (map.has('kelp-tall')) {
      for (const strand of this.kelpStrands) {
        strand.rope.visible = false;
      }
      place(this.nearPropsLayer, 'kelp-tall', 140, 885, 255, 0.95, false, { freq: 1.25, rotAmp: 0.06, breatheAmp: 0.025 });
      place(this.nearPropsLayer, 'kelp-tall', 210, 895, 210, 0.95, true, { freq: 1.4, rotAmp: 0.065, breatheAmp: 0.02, phase: 1.1 });
      place(this.forePropsLayer, 'kelp-tall', 65, 1045, 265, 0.95, false, { freq: 1.3, rotAmp: 0.07, breatheAmp: 0.025, phase: 2.0 });
      place(this.forePropsLayer, 'kelp-tall', 1855, 1045, 255, 0.95, true, { freq: 1.35, rotAmp: 0.07, breatheAmp: 0.025, phase: 0.7 });
    }
  }

  /**
   * Handles tapping an interactive foreground rock:
   * - Wobbles the rock, reveals peeking eyes in the shadow, emits bubbles
   * - On every 3rd tap, returns a crab or octopus spawn payload bursting from the rock!
   */
  tapRockAt(
    worldX: number,
    worldY: number,
  ): { hit: boolean; spawn?: { speciesId: 'crab' | 'octopus'; x: number; y: number } } {
    for (const rk of this.interactiveRocks) {
      const dx = worldX - rk.baseX;
      const dy = worldY - (rk.baseY - rk.hitHalfH * 0.85);
      if (Math.abs(dx) <= rk.hitHalfW && Math.abs(dy) <= rk.hitHalfH) {
        rk.tapCount += 1;
        rk.shakeTimer = 0.55;
        rk.eyePeekTimer = 3.5;
        for (let b = 0; b < 7; b++) {
          this.activateBubble(
            rk.baseX + randRange(this.rng, -60, 60),
            rk.baseY - randRange(this.rng, 10, 45),
            randRange(this.rng, 70, 130),
          );
        }
        if (rk.tapCount >= 3) {
          rk.tapCount = 0;
          const speciesId = rk.nextSpawn;
          rk.nextSpawn = speciesId === 'crab' ? 'octopus' : 'crab';
          for (let b = 0; b < 14; b++) {
            this.activateBubble(
              rk.baseX + randRange(this.rng, -75, 75),
              rk.baseY - randRange(this.rng, 20, 80),
              randRange(this.rng, 95, 165),
            );
          }
          return {
            hit: true,
            spawn: { speciesId, x: rk.baseX, y: rk.baseY - 40 },
          };
        }
        return { hit: true };
      }
    }
    return { hit: false };
  }

  destroy(): void {
    this.destroyed = true;
    this.root.destroy({ children: true });
  }
}
