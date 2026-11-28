import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Texture } from 'pixi.js';
import { createOceanBiome } from './biomes/ocean/oceanBiome';
import { OCEAN_SPECIES, OCEAN_SPECIES_MAP } from './biomes/ocean/species';
import { SimulationWorld } from './engine/sim/SimulationWorld';
import type { RenderSystem } from './engine/render/RenderSystem';
import { LocalCreatureRepository } from './storage/localCreatureRepository';
import { useUiStore } from './state/uiStore';
import { PixiStage } from './components/PixiStage';
import { ObservationHUD } from './components/ObservationHUD';
import { CreatureBubbleCard } from './components/CreatureBubbleCard';
import type { SubmittedDrawing } from './components/ColoringStudio';
import type { CreatureInstance, CreatureRecord } from './types/world';

interface NatureParkDebugApi {
  getStats: () => { total: number; pellets: number; tick: number; bySpecies: Record<string, number> };
  dropFood: (normX?: number, normY?: number) => void;
  spawn: (speciesId: string) => void;
  stepTicks: (count: number) => void;
}

declare global {
  interface Window {
    __NATURE_PARK_DEBUG__?: NatureParkDebugApi;
  }
}

function loadImageAsTexture(url: string): Promise<Texture> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(Texture.from(img));
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

export default function App() {
  const biome = useMemo(() => createOceanBiome(), []);
  const world = useMemo(() => {
    const w = new SimulationWorld(biome, OCEAN_SPECIES_MAP, 20261128);
    w.spawnInitialLineup();
    return w;
  }, [biome]);
  const repo = useMemo(() => new LocalCreatureRepository(), []);

  const [selectedCreature, setSelectedCreature] = useState<CreatureInstance | null>(null);
  const [myDrawings, setMyDrawings] = useState<CreatureRecord[]>([]);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderSystemRef = useRef<RenderSystem | null>(null);

  const registerSavedTextures = useCallback(
    async (records: CreatureRecord[]) => {
      const render = renderSystemRef.current;
      if (!render) return;
      for (const rec of records) {
        if (rec.textureRef.kind === 'builtin') continue;
        try {
          const url = await repo.resolveTextureUrl(rec);
          if (!url) continue;
          const tex = await loadImageAsTexture(url);
          render.registerCreatureTexture(rec.id, tex);
          if (rec.textureRef.kind === 'local-blob') {
            render.registerCreatureTexture(rec.textureRef.blobKey, tex);
          }
        } catch {
          // Fallback to species default texture if image decode fails
        }
      }
    },
    [repo],
  );

  // Sync initial population count & saved student drawings
  useEffect(() => {
    const snap = world.getSnapshot();
    const bySpecies: Record<string, number> = {};
    for (const c of snap.creatures) {
      bySpecies[c.species.id] = (bySpecies[c.species.id] ?? 0) + 1;
    }
    useUiStore.getState().setPopulation(snap.creatures.length, bySpecies);

    let active = true;
    const loadSaved = async () => {
      try {
        const list = await repo.list({ biomeId: 'ocean', visibility: 'active' });
        if (!active) return;
        const drawings = list.filter((r) => r.source === 'digital' || r.source === 'scan');
        setMyDrawings(drawings);
        void registerSavedTextures(drawings);
      } catch {
        // IndexedDB may be unavailable in restricted contexts
      }
    };
    void loadSaved();
    const unsub = repo.subscribe(() => void loadSaved());
    return () => {
      active = false;
      unsub();
    };
  }, [world, repo, registerSavedTextures]);

  // Expose debug helper for deterministic verification
  useEffect(() => {
    window.__NATURE_PARK_DEBUG__ = {
      getStats: () => {
        const snap = world.getSnapshot();
        const bySpecies: Record<string, number> = {};
        for (const c of snap.creatures) {
          bySpecies[c.species.id] = (bySpecies[c.species.id] ?? 0) + 1;
        }
        return {
          total: snap.creatures.length,
          pellets: snap.pellets.length,
          tick: snap.tick,
          bySpecies,
        };
      },
      dropFood: (normX = 0.5, normY = 0.25) => {
        world.enqueue({ type: 'DROP_FOOD', normX, normY });
      },
      spawn: (speciesId: string) => {
        const spec = OCEAN_SPECIES_MAP[speciesId];
        if (!spec) return;
        world.enqueue({
          type: 'SPAWN_CREATURES',
          records: [
            {
              id: `debug-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              schemaVersion: 1,
              speciesId: spec.id,
              biomeId: spec.biomeId,
              nickname: spec.nameKo,
              source: 'preset',
              visibility: 'active',
              textureRef: { kind: 'builtin' },
              scale: 1,
              createdAt: Date.now(),
            },
          ],
          entry: 'bubble-pop',
        });
      },
      stepTicks: (count: number) => {
        for (let i = 0; i < count; i++) {
          world.step(1 / 30);
        }
      },
    };
    return () => {
      delete window.__NATURE_PARK_DEBUG__;
    };
  }, [world]);

  const handleBubblePosition = useCallback((pos: { x: number; y: number } | null) => {
    const el = bubbleRef.current;
    if (!el) return;
    if (!pos) {
      el.style.transform = 'translate3d(-9999px, -9999px, 0)';
      return;
    }
    el.style.transform = `translate3d(${Math.round(pos.x)}px, ${Math.round(pos.y)}px, 0)`;
  }, []);

  const handleCloseBubble = useCallback(() => {
    useUiStore.getState().selectCreature(null);
    setSelectedCreature(null);
    handleBubblePosition(null);
  }, [handleBubblePosition]);

  const handleFeedCreature = useCallback(
    (creature: CreatureInstance) => {
      const normX = Math.max(0.08, Math.min(0.92, creature.pos.x / biome.worldWidth));
      const normY = Math.max(0.14, Math.min(0.75, (creature.pos.y - 120) / biome.worldHeight));
      world.enqueue({ type: 'DROP_FOOD', normX, normY });
    },
    [world, biome],
  );

  const handleCanvasReady = useCallback((canvas: HTMLCanvasElement) => {
    canvasRef.current = canvas;
  }, []);

  const handleRenderSystemReady = useCallback(
    (render: RenderSystem) => {
      renderSystemRef.current = render;
      void registerSavedTextures(myDrawings);
    },
    [myDrawings, registerSavedTextures],
  );

  const handleSubmitDrawing = useCallback(
    async (drawing: SubmittedDrawing & { source?: 'digital' | 'scan' }) => {
      const id = `student-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const record: CreatureRecord = {
        id,
        schemaVersion: 1,
        speciesId: drawing.speciesId,
        templateId: drawing.templateId,
        biomeId: 'ocean',
        nickname: drawing.nickname,
        studentName: drawing.studentName || undefined,
        source: drawing.source ?? 'digital',
        visibility: 'active',
        textureRef: { kind: 'local-blob', blobKey: `tex:${id}`, thumbBlobKey: `thumb:${id}` },
        scale: 1.05,
        createdAt: Date.now(),
      };

      // Register student's colored canvas immediately into PixiJS RenderSystem
      const customTexture = Texture.from(drawing.textureCanvas);
      renderSystemRef.current?.registerCreatureTexture(id, customTexture);
      renderSystemRef.current?.registerCreatureTexture(`tex:${id}`, customTexture);

      // Persist asynchronously to IndexedDB
      try {
        await repo.save(record, { texture: drawing.textureBlob, thumb: drawing.thumbBlob });
      } catch {
        // Keep swimming even if IndexedDB quota or private mode blocks persistence
      }

      // Spawn right into the upper-center ocean with bubble-pop entrance
      world.enqueue({
        type: 'SPAWN_CREATURES',
        records: [record],
        at: { normX: 0.5, normY: 0.36 },
        entry: 'bubble-pop',
      });
    },
    [repo, world],
  );

  const getCanvas = useCallback(() => canvasRef.current, []);

  return (
    <main style={{ position: 'relative', width: '100vw', height: '100vh', overflow: 'hidden' }}>
      <PixiStage
        world={world}
        biome={biome}
        onSelectCreature={setSelectedCreature}
        onBubblePosition={handleBubblePosition}
        onCanvasReady={handleCanvasReady}
        onRenderSystemReady={handleRenderSystemReady}
      />
      <CreatureBubbleCard
        ref={bubbleRef}
        creature={selectedCreature}
        onClose={handleCloseBubble}
        onFeed={handleFeedCreature}
      />
      <ObservationHUD
        world={world}
        species={OCEAN_SPECIES}
        myDrawings={myDrawings}
        getCanvas={getCanvas}
        onSubmitDrawing={handleSubmitDrawing}
      />
    </main>
  );
}
