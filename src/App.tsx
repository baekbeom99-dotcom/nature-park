import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Texture } from 'pixi.js';
import { getBiomeBundle } from './biomes/registry';
import { COLORING_TEMPLATES } from './gallery/templates';
import { SimulationWorld } from './engine/sim/SimulationWorld';
import type { RenderSystem } from './engine/render/RenderSystem';
import { LocalCreatureRepository } from './storage/localCreatureRepository';
import { ClassroomSyncRepository } from './storage/classroomSyncRepository';
import { useUiStore } from './state/uiStore';
import { PixiStage } from './components/PixiStage';
import { ObservationHUD } from './components/ObservationHUD';
import { CreatureBubbleCard } from './components/CreatureBubbleCard';
import type { SubmittedDrawing } from './components/ColoringStudio';
import type { BiomeId, CreatureInstance, CreatureRecord } from './types/world';

interface NatureParkDebugApi {
  getStats: () => { total: number; pellets: number; tick: number; biome: BiomeId; bySpecies: Record<string, number> };
  dropFood: (normX?: number, normY?: number) => void;
  spawn: (speciesId: string) => void;
  stepTicks: (count: number) => void;
  triggerShark: () => void;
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
  const [currentBiome, setCurrentBiome] = useState<BiomeId>('ocean');
  const bundle = useMemo(() => getBiomeBundle(currentBiome), [currentBiome]);
  const biome = useMemo(() => bundle.createBiome(), [bundle]);
  const world = useMemo(() => {
    const w = new SimulationWorld(biome, bundle.speciesMap, 20261128);
    w.spawnInitialLineup();
    return w;
  }, [biome, bundle]);

  const syncRepo = useMemo(
    () => new ClassroomSyncRepository({ localRepo: new LocalCreatureRepository() }),
    [],
  );

  const [selectedCreature, setSelectedCreature] = useState<CreatureInstance | null>(null);
  const [myDrawings, setMyDrawings] = useState<CreatureRecord[]>([]);
  const [classroomRoomId, setClassroomRoomId] = useState<string | null>(null);
  const [classroomRole, setClassroomRole] = useState<'host' | 'student'>('host');
  const [classroomPeers, setClassroomPeers] = useState(0);
  const [arrivalBanner, setArrivalBanner] = useState<string | null>(null);
  const arrivalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showBanner = useCallback((msg: string) => {
    setArrivalBanner(msg);
    if (arrivalTimerRef.current) clearTimeout(arrivalTimerRef.current);
    arrivalTimerRef.current = setTimeout(() => setArrivalBanner(null), 4000);
  }, []);

  // Auto-join classroom room when opened via QR code (?room=XXXX&role=student)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room')?.trim().toUpperCase().slice(0, 4);
    const roleParam = params.get('role') === 'host' ? 'host' : 'student';
    if (!roomParam) return;

    syncRepo.connect(roomParam, roleParam);
    setClassroomRoomId(roomParam);
    setClassroomRole(roleParam);
    setClassroomPeers(syncRepo.getConnectedPeers());

    if (roleParam === 'student') {
      useUiStore.getState().setMode('gallery');
      world.enqueue({ type: 'SET_TIME_SCALE', timeScale: 0 });
      showBanner(`📡 방 ${roomParam}에 연결되었어요! 색칠하거나 사진을 찍어 큰 화면으로 보내세요.`);
    }
  }, [syncRepo, world, showBanner]);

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
          const url = await syncRepo.resolveTextureUrl(rec);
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
    [syncRepo],
  );

  // Clear selection when switching biomes
  useEffect(() => {
    setSelectedCreature(null);
    useUiStore.getState().selectCreature(null);
  }, [currentBiome]);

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
        const list = await syncRepo.list({ biomeId: currentBiome, visibility: 'active' });
        if (!active) return;
        const drawings = list.filter((r) => r.source === 'digital' || r.source === 'scan');
        setMyDrawings(drawings);
        void registerSavedTextures(drawings);
      } catch {
        // IndexedDB may be unavailable in restricted contexts
      }
    };
    void loadSaved();
    const unsub = syncRepo.subscribe(() => void loadSaved());
    return () => {
      active = false;
      unsub();
    };
  }, [world, syncRepo, currentBiome, registerSavedTextures]);

  // Listen for classroom remote submissions & peer count
  useEffect(() => {
    const unsubPresence = syncRepo.onPresenceChange((count) => setClassroomPeers(count));
    const unsubRemote = syncRepo.onRemoteCreature(async (record, textureUrl) => {
      if (record.biomeId !== currentBiome) {
        setCurrentBiome(record.biomeId);
      }
      if (textureUrl) {
        try {
          const tex = await loadImageAsTexture(textureUrl);
          renderSystemRef.current?.registerCreatureTexture(record.id, tex);
          if (record.textureRef.kind === 'local-blob') {
            renderSystemRef.current?.registerCreatureTexture(record.textureRef.blobKey, tex);
          }
        } catch {
          // Fallback to species texture
        }
      }
      world.enqueue({
        type: 'SPAWN_CREATURES',
        records: [record],
        at: { normX: 0.5, normY: record.biomeId === 'ocean' ? 0.35 : 0.72 },
        entry: 'bubble-pop',
      });
      const who = record.studentName ? `${record.studentName} 학생의 ` : '';
      showBanner(`🎉 ${who}'${record.nickname}' 작품이 도착했어요!`);
    });
    return () => {
      unsubPresence();
      unsubRemote();
    };
  }, [syncRepo, world, currentBiome, showBanner]);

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
          biome: currentBiome,
          bySpecies,
        };
      },
      dropFood: (normX = 0.5, normY = 0.25) => {
        world.enqueue({ type: 'DROP_FOOD', normX, normY });
      },
      spawn: (speciesId: string) => {
        const spec = bundle.speciesMap[speciesId];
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
      triggerShark: () => {
        world.triggerShark();
      },
    };
    return () => {
      delete window.__NATURE_PARK_DEBUG__;
    };
  }, [world, bundle, currentBiome]);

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
      const tpl = COLORING_TEMPLATES.find((t) => t.id === drawing.templateId);
      const targetBiome: BiomeId = tpl?.biomeId ?? currentBiome;
      const id = `student-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const record: CreatureRecord = {
        id,
        schemaVersion: 1,
        speciesId: drawing.speciesId,
        templateId: drawing.templateId,
        biomeId: targetBiome,
        nickname: drawing.nickname,
        studentName: drawing.studentName || undefined,
        speechBubble: drawing.speechBubble?.trim() || undefined,
        source: drawing.source ?? 'digital',
        visibility: 'active',
        textureRef: { kind: 'local-blob', blobKey: `tex:${id}`, thumbBlobKey: `thumb:${id}` },
        scale: 1,
        createdAt: Date.now(),
        roomId: classroomRoomId ?? undefined,
      };

      const customTexture = Texture.from(drawing.textureCanvas);
      renderSystemRef.current?.registerCreatureTexture(id, customTexture);
      renderSystemRef.current?.registerCreatureTexture(`tex:${id}`, customTexture);

      try {
        await syncRepo.save(record, { texture: drawing.textureBlob, thumb: drawing.thumbBlob });
      } catch {
        // Keep moving even if IndexedDB blocks persistence
      }

      if (classroomRoomId && classroomRole === 'student') {
        showBanner(`✨ '${record.nickname}' 작품을 큰 화면(방 ${classroomRoomId})으로 보냈어요!`);
      }

      if (currentBiome !== targetBiome) {
        setCurrentBiome(targetBiome);
      } else {
        world.enqueue({
          type: 'SPAWN_CREATURES',
          records: [record],
          at: { normX: 0.5, normY: targetBiome === 'ocean' ? 0.36 : 0.72 },
          entry: 'bubble-pop',
        });
      }
    },
    [syncRepo, world, currentBiome, classroomRoomId, classroomRole, showBanner],
  );

  const handleConnectClassroom = useCallback(
    (roomId: string, role: 'host' | 'student') => {
      syncRepo.connect(roomId, role);
      setClassroomRoomId(roomId);
      setClassroomRole(role);
      setClassroomPeers(syncRepo.getConnectedPeers());
    },
    [syncRepo],
  );

  const handleDisconnectClassroom = useCallback(() => {
    syncRepo.disconnect();
    setClassroomRoomId(null);
    setClassroomPeers(0);
  }, [syncRepo]);

  const getCanvas = useCallback(() => canvasRef.current, []);

  return (
    <main style={{ position: 'relative', width: '100vw', height: '100dvh', overflow: 'hidden' }}>
      <PixiStage
        key={currentBiome}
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
        species={bundle.species}
        myDrawings={myDrawings}
        getCanvas={getCanvas}
        onSubmitDrawing={handleSubmitDrawing}
        currentBiome={currentBiome}
        onSelectBiome={(id) => {
          if (id === 'ocean') setCurrentBiome(id);
        }}
        classroomRoomId={classroomRoomId}
        classroomRole={classroomRole}
        classroomPeers={classroomPeers}
        onConnectClassroom={handleConnectClassroom}
        onDisconnectClassroom={handleDisconnectClassroom}
      />
      {arrivalBanner && (
        <div className="np-arrival-banner" role="status">
          {arrivalBanner}
        </div>
      )}
    </main>
  );
}
