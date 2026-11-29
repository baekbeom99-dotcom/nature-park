import { Container, Graphics, Sprite, Texture, type Application, type Ticker } from 'pixi.js';
import type { BiomePlugin, FoodPellet, Vec2, WorldEvent } from '../../types/world';
import { createLandSpeciesTextures, createLandTextures } from '../../biomes/biomeArtwork';
import { createOceanTextures, createSpeciesTextures } from '../../biomes/ocean/oceanArtwork';
import { clamp, lerp } from '../core/vec2';
import { bodyLength } from '../sim/behaviors';
import type { SimulationWorld } from '../sim/SimulationWorld';
import { CreatureView } from '../anim/CreatureView';
import { LandBiomeScene } from './LandBiomeScene';
import { OceanScene } from './OceanScene';

const Z_LAYER_THRESHOLD = 0.5;
const Z_HYSTERESIS = 0.05;
const DEPTH_SORT_INTERVAL_SEC = 0.5;
const QUALITY_WINDOW_SEC = 2.0;

const HIGH_RES_SPRITE_IDS = [
  'sea-turtle',
  'blue-tang',
  'butterfly-fish',
  'school-fish',
  'clownfish',
  'crab',
  'jellyfish',
  'pufferfish',
  'octopus',
  'seahorse',
  'baby-dolphin',
  'manta-ray',
  'moorish-idol',
  'hermit-crab',
  'shark',
  'clover-bush',
  'deer',
] as const;

const loadedHighResCache = new Map<string, Texture>();

interface PelletSprite {
  g: Graphics;
}

export class RenderSystem {
  private readonly app: Application;
  private readonly world: SimulationWorld;
  private readonly biome: BiomePlugin;
  private readonly speciesTextures: Record<string, Texture>;
  private readonly dynamicTextures = new Map<string, Texture>();
  private readonly scene: OceanScene | LandBiomeScene;
  private readonly views = new Map<string, CreatureView>();
  private readonly pelletViews = new Map<string, PelletSprite>();
  private readonly rippleRings: { g: Graphics; age: number; maxAge: number }[] = [];
  private sharkContainer: Container | null = null;
  private sharkSprite: Sprite | null = null;
  private sharkCaughtSprite: Sprite | null = null;

  private selectedId: string | null = null;
  private bubbleCb: ((pos: { x: number; y: number } | null) => void) | null = null;
  private unsubWorld: (() => void) | null = null;

  private viewportW = 1920;
  private viewportH = 1080;
  private viewScale = 1;
  private viewOffsetX = 0;
  private viewOffsetY = 0;

  private depthSortTimer = 0;
  private qualityLevel: 0 | 1 | 2 = 2;
  private fpsSamples = 0;
  private fpsAccumTime = 0;
  private goodFpsTime = 0;
  private destroyed = false;

  private readonly tickHandler: (ticker: Ticker) => void;
  private readonly visibilityHandler: () => void;

  constructor(app: Application, world: SimulationWorld, biome: BiomePlugin) {
    this.app = app;
    this.world = world;
    this.biome = biome;
    this.speciesTextures = {
      ...createSpeciesTextures(),
      ...createLandSpeciesTextures(),
    };
    for (const [id, tex] of loadedHighResCache) {
      this.speciesTextures[id] = tex;
    }
    this.preloadHighResSprites();
    this.scene =
      biome.id === 'ocean'
        ? new OceanScene(biome, createOceanTextures())
        : new LandBiomeScene(biome, createLandTextures(biome.id));

    this.app.stage.addChild(this.scene.root);
    this.resize(app.screen.width || biome.worldWidth, app.screen.height || biome.worldHeight);

    this.unsubWorld = this.world.onEvent((evt) => this.handleWorldEvent(evt));

    this.tickHandler = (ticker: Ticker) => {
      if (this.destroyed) return;
      const dtSec = Math.min(ticker.deltaMS / 1000, 0.1);
      this.sync(dtSec);
    };
    this.app.ticker.add(this.tickHandler);

    this.visibilityHandler = () => {
      if (this.destroyed) return;
      if (document.hidden) {
        this.app.ticker.stop();
      } else {
        this.app.ticker.start();
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  /** Loads high-craft transparent kawaii PNG sprites and upgrades active views seamlessly. */
  private preloadHighResSprites(): void {
    if (typeof Image === 'undefined') return;
    const base = import.meta.env.BASE_URL ?? '/';
    for (const id of HIGH_RES_SPRITE_IDS) {
      if (loadedHighResCache.has(id)) continue;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (this.destroyed) return;
        const tex = Texture.from(img);
        loadedHighResCache.set(id, tex);
        this.speciesTextures[id] = tex;
        // Recreate existing views of this species on next sync so they swap to the PNG sprite
        const snap = this.world.getSnapshot();
        for (const c of snap.creatures) {
          if (c.species.id === id && c.record.textureRef.kind === 'builtin') {
            const oldView = this.views.get(c.record.id);
            if (oldView) {
              oldView.destroy();
              this.views.delete(c.record.id);
            }
          }
        }
      };
      img.src = `${base}assets/sprites/${id}.png`;
    }
  }

  onBubblePosition(cb: (pos: { x: number; y: number } | null) => void): void {
    this.bubbleCb = cb;
  }

  setSelectedId(id: string | null): void {
    this.selectedId = id;
    if (!id) this.bubbleCb?.(null);
  }

  /** Triggers a species-specific playful touch animation on the tapped creature. */
  triggerCreatureTouchAction(creatureId: string): void {
    this.views.get(creatureId)?.triggerTouchAction();
  }

  /** Handles tapping interactive ocean rocks (shake, peeking eyes, 3-tap crab/octopus spawn). */
  tapRockAt(
    worldX: number,
    worldY: number,
  ): { hit: boolean; spawn?: { speciesId: 'crab' | 'octopus'; x: number; y: number } } {
    if (this.scene instanceof OceanScene) {
      return this.scene.tapRockAt(worldX, worldY);
    }
    return { hit: false };
  }

  /** Registers an uploaded student creature texture so RenderSystem uses it instead of species fallback. */
  registerCreatureTexture(creatureId: string, texture: Texture): void {
    this.dynamicTextures.set(creatureId, texture);
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.viewportW = w;
    this.viewportH = h;

    // Cover scaling of the 1920x1080 logical world (2400px artwork handles ultrawide/4:3 without letterbox)
    const sx = w / this.biome.worldWidth;
    const sy = h / this.biome.worldHeight;
    this.viewScale = Math.max(sx, sy);
    this.viewOffsetX = (w - this.biome.worldWidth * this.viewScale) * 0.5;
    this.viewOffsetY = (h - this.biome.worldHeight * this.viewScale) * 0.5;

    this.scene.root.scale.set(this.viewScale);
    this.scene.root.position.set(this.viewOffsetX, this.viewOffsetY);
  }

  screenToWorld(clientX: number, clientY: number, rect: DOMRect): Vec2 {
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    return {
      x: clamp((localX - this.viewOffsetX) / this.viewScale, 0, this.biome.worldWidth),
      y: clamp((localY - this.viewOffsetY) / this.viewScale, 0, this.biome.worldHeight),
    };
  }

  worldToScreen(wx: number, wy: number): Vec2 {
    return {
      x: wx * this.viewScale + this.viewOffsetX,
      y: wy * this.viewScale + this.viewOffsetY,
    };
  }

  private handleWorldEvent(evt: WorldEvent): void {
    if (evt.type !== 'ECOLOGY_FEEDBACK') return;
    if (evt.kind === 'food-dropped' || evt.kind === 'spawned' || evt.kind === 'born' || evt.kind === 'hid') {
      this.scene.spawnSplashBubbles(evt.x, evt.y, evt.kind === 'spawned' || evt.kind === 'born' ? 10 : 6);
    } else if (evt.kind === 'ripple') {
      this.spawnRippleRing(evt.x, evt.y);
      this.scene.spawnSplashBubbles(evt.x, evt.y, 4);
    }
  }

  private spawnRippleRing(x: number, y: number): void {
    const g = new Graphics();
    g.circle(0, 0, 20);
    g.stroke({ width: 3, color: 0xe0f2fe, alpha: 0.85 });
    g.position.set(x, y);
    this.scene.overlayLayer.addChild(g);
    this.rippleRings.push({ g, age: 0, maxAge: 0.65 });
  }

  private sync(dtSec: number): void {
    const alpha = this.world.advanceFrame(dtSec);
    const snap = this.world.getSnapshot();
    const creatures = snap.creatures;
    const pellets = snap.pellets;

    // 1. Sync creatures
    const activeIds = new Set<string>();
    for (let i = 0; i < creatures.length; i++) {
      const c = creatures[i];
      activeIds.add(c.record.id);
      let view = this.views.get(c.record.id);
      if (!view) {
        const blobKey =
          c.record.textureRef.kind === 'local-blob' ? c.record.textureRef.blobKey : undefined;
        const tex =
          this.dynamicTextures.get(c.record.id) ??
          (blobKey ? this.dynamicTextures.get(blobKey) : undefined) ??
          this.speciesTextures[c.species.id] ??
          Texture.WHITE;
        view = new CreatureView(c, tex);
        const far = c.z < Z_LAYER_THRESHOLD;
        view.setInFarLayer(far);
        (far ? this.scene.farCreatureLayer : this.scene.nearCreatureLayer).addChild(view.container);
        this.views.set(c.record.id, view);
      } else {
        // Hysteresis depth layer swap
        if (view.inFarLayer && c.z > Z_LAYER_THRESHOLD + Z_HYSTERESIS) {
          view.setInFarLayer(false);
          this.scene.nearCreatureLayer.addChild(view.container);
        } else if (!view.inFarLayer && c.z < Z_LAYER_THRESHOLD - Z_HYSTERESIS) {
          view.setInFarLayer(true);
          this.scene.farCreatureLayer.addChild(view.container);
        }
      }

      const isSelected = c.record.id === this.selectedId;
      view.update(c, alpha, snap.timeSec, isSelected, dtSec);
      view.container.zIndex = Math.round(c.z * 1000);

      // Cull off-screen creatures
      const screenPos = this.worldToScreen(view.container.x, view.container.y);
      const margin = bodyLength(c) * this.viewScale + 40;
      view.container.renderable =
        screenPos.x >= -margin &&
        screenPos.x <= this.viewportW + margin &&
        screenPos.y >= -margin &&
        screenPos.y <= this.viewportH + margin;

      if (isSelected && this.bubbleCb) {
        const len = bodyLength(c);
        const topScreen = this.worldToScreen(view.container.x, view.container.y - len * 0.48);
        this.bubbleCb({
          x: clamp(topScreen.x, 120, Math.max(120, this.viewportW - 120)),
          y: clamp(topScreen.y - 14, 70, Math.max(70, this.viewportH - 120)),
        });
      }
    }

    // Remove disappeared creatures
    for (const [id, view] of this.views) {
      if (!activeIds.has(id)) {
        view.destroy();
        this.views.delete(id);
        if (this.selectedId === id) {
          this.selectedId = null;
          this.bubbleCb?.(null);
        }
      }
    }

    // Periodic depth sort within creature layers (every 0.5s)
    this.depthSortTimer += dtSec;
    if (this.depthSortTimer >= DEPTH_SORT_INTERVAL_SEC) {
      this.depthSortTimer = 0;
      this.scene.farCreatureLayer.sortChildren();
      this.scene.nearCreatureLayer.sortChildren();
    }

    // 2. Sync food pellets & 90s Shark Event
    this.syncPellets(pellets, alpha);
    this.syncShark(snap.shark, alpha, snap.timeSec);

    // 3. Update underwater scene (kelp, bubbles, light rays)
    this.scene.update(dtSec, snap.timeSec, creatures);

    // 4. Update tap ripple rings
    for (let i = this.rippleRings.length - 1; i >= 0; i--) {
      const r = this.rippleRings[i];
      r.age += dtSec;
      const t = r.age / r.maxAge;
      if (t >= 1) {
        r.g.destroy();
        this.rippleRings.splice(i, 1);
      } else {
        r.g.scale.set(1 + t * 3.2);
        r.g.alpha = 1 - t;
      }
    }

    // 5. Adaptive quality monitor
    this.updateAdaptiveQuality(dtSec);
  }

  private syncShark(
    shark: ReturnType<SimulationWorld['getSnapshot']>['shark'],
    alpha: number,
    timeSec: number,
  ): void {
    if (!shark || !shark.active) {
      if (this.sharkContainer) this.sharkContainer.visible = false;
      return;
    }

    if (!this.sharkContainer) {
      const container = new Container();
      const caughtSp = new Sprite();
      caughtSp.anchor.set(0.5, 0.5);
      caughtSp.position.set(112, 22);
      caughtSp.visible = false;

      const sharkTex = loadedHighResCache.get('shark') ?? this.speciesTextures['shark'];
      const sharkSp = new Sprite(sharkTex);
      sharkSp.anchor.set(0.5, 0.5);

      container.addChild(caughtSp, sharkSp);
      this.scene.overlayLayer.addChild(container);
      this.sharkContainer = container;
      this.sharkSprite = sharkSp;
      this.sharkCaughtSprite = caughtSp;
    }

    const sharkTex = loadedHighResCache.get('shark');
    if (sharkTex && this.sharkSprite && this.sharkSprite.texture !== sharkTex) {
      this.sharkSprite.texture = sharkTex;
    }

    const sx = lerp(shark.prevX, shark.x, alpha);
    const sy = lerp(shark.prevY, shark.y, alpha);
    const targetW = 300;
    const texW = this.sharkSprite?.texture?.width || 300;
    const baseSc = targetW / Math.max(1, texW);
    const chomp = shark.chompTimer > 0 ? 1 + 0.16 * Math.sin((shark.chompTimer / 0.65) * Math.PI) : 1;

    this.sharkContainer.visible = true;
    this.sharkContainer.position.set(sx, sy + Math.sin(timeSec * 5.2) * 8);
    this.sharkContainer.scale.set(shark.facing * baseSc * chomp, baseSc * chomp);
    const pitch = clamp(shark.vy / 420, -0.32, 0.32) * shark.facing;
    this.sharkContainer.rotation = pitch + Math.sin(timeSec * 6.5) * 0.04;

    if (this.sharkCaughtSprite) {
      if (shark.caughtSpeciesId) {
        const preyTex =
          loadedHighResCache.get(shark.caughtSpeciesId) ?? this.speciesTextures[shark.caughtSpeciesId];
        if (preyTex) {
          this.sharkCaughtSprite.texture = preyTex;
          const preySc = (88 / Math.max(1, preyTex.width)) / baseSc;
          this.sharkCaughtSprite.scale.set(preySc, preySc);
          this.sharkCaughtSprite.rotation = Math.sin(timeSec * 14) * 0.25;
          this.sharkCaughtSprite.visible = true;
        }
      } else {
        this.sharkCaughtSprite.visible = false;
      }
    }
  }

  private syncPellets(pellets: readonly FoodPellet[], alpha: number): void {
    const activeFood = new Set<string>();
    for (let i = 0; i < pellets.length; i++) {
      const p = pellets[i];
      activeFood.add(p.id);
      let pv = this.pelletViews.get(p.id);
      if (!pv) {
        const g = new Graphics();
        g.circle(0, 0, p.radius);
        g.fill({ color: p.color });
        g.stroke({ width: 1.5, color: 0xffffff, alpha: 0.7 });
        this.scene.foodLayer.addChild(g);
        pv = { g };
        this.pelletViews.set(p.id, pv);
      }
      pv.g.position.set(lerp(p.prevX, p.x, alpha), lerp(p.prevY, p.y, alpha));
      if (p.settled && p.settledAgeSec > 11) {
        pv.g.alpha = clamp(1 - (p.settledAgeSec - 11) / 4, 0, 1);
      } else {
        pv.g.alpha = 1;
      }
    }

    for (const [id, pv] of this.pelletViews) {
      if (!activeFood.has(id)) {
        pv.g.destroy();
        this.pelletViews.delete(id);
      }
    }
  }

  private updateAdaptiveQuality(dtSec: number): void {
    this.fpsSamples++;
    this.fpsAccumTime += dtSec;
    if (this.fpsAccumTime < QUALITY_WINDOW_SEC) return;

    const avgFps = this.fpsSamples / this.fpsAccumTime;
    this.fpsSamples = 0;
    this.fpsAccumTime = 0;

    if (avgFps < 50 && this.qualityLevel > 0) {
      this.qualityLevel = (this.qualityLevel - 1) as 0 | 1 | 2;
      this.scene.setQualityLevel(this.qualityLevel);
      this.goodFpsTime = 0;
    } else if (avgFps > 58 && this.qualityLevel < 2) {
      this.goodFpsTime += QUALITY_WINDOW_SEC;
      if (this.goodFpsTime >= 5) {
        this.qualityLevel = (this.qualityLevel + 1) as 0 | 1 | 2;
        this.scene.setQualityLevel(this.qualityLevel);
        this.goodFpsTime = 0;
      }
    } else {
      this.goodFpsTime = 0;
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    document.removeEventListener('visibilitychange', this.visibilityHandler);
    this.app.ticker.remove(this.tickHandler);
    this.unsubWorld?.();
    this.unsubWorld = null;

    for (const v of this.views.values()) v.destroy();
    this.views.clear();
    for (const pv of this.pelletViews.values()) pv.g.destroy();
    this.pelletViews.clear();
    for (const r of this.rippleRings) r.g.destroy();
    this.rippleRings.length = 0;
    this.scene.destroy();
  }
}
