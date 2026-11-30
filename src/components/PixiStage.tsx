import { useEffect, useRef } from 'react';
import { Application } from 'pixi.js';
import type { BiomePlugin, CreatureInstance } from '../types/world';
import type { SimulationWorld } from '../engine/sim/SimulationWorld';
import { RenderSystem } from '../engine/render/RenderSystem';
import { useUiStore } from '../state/uiStore';

export interface PixiStageProps {
  world: SimulationWorld;
  biome: BiomePlugin;
  onSelectCreature: (creature: CreatureInstance | null) => void;
  onBubblePosition: (pos: { x: number; y: number } | null) => void;
  onCanvasReady?: (canvas: HTMLCanvasElement) => void;
  onRenderSystemReady?: (render: RenderSystem) => void;
}

const FEED_REPEAT_MS = 350;
const HIT_PAD_PX = 12;

export function PixiStage(props: PixiStageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  // 최신 props를 ref로 보관 → Application을 재생성하지 않고 콜백만 갱신
  const propsRef = useRef(props);
  propsRef.current = props;

  const { world, biome } = props;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let app: Application | null = null;
    let render: RenderSystem | null = null;
    let feedTimer: ReturnType<typeof setInterval> | null = null;
    let cleanupListeners: (() => void) | null = null;

    const init = async () => {
      const a = new Application();
      await a.init({
        resizeTo: host,
        background: '#0b4f6c',
        antialias: true,
        autoDensity: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
      });
      if (cancelled) {
        // StrictMode 이중 마운트: init 중 언마운트되면 즉시 파기
        a.destroy(true, { children: true });
        return;
      }
      app = a;
      host.appendChild(a.canvas);
      a.canvas.style.display = 'block';
      a.canvas.style.touchAction = 'none';

      render = new RenderSystem(a, world, biome);
      render.onBubblePosition((pos) => propsRef.current.onBubblePosition(pos));
      render.resize(host.clientWidth, host.clientHeight);
      propsRef.current.onCanvasReady?.(a.canvas);
      propsRef.current.onRenderSystemReady?.(render);

      const unsubSel = useUiStore.subscribe((s, prev) => {
        if (s.selectedCreatureId !== prev.selectedCreatureId) render?.setSelectedId(s.selectedCreatureId);
      });

      const toNorm = (ev: PointerEvent) => {
        const rect = a.canvas.getBoundingClientRect();
        const w = render!.screenToWorld(ev.clientX, ev.clientY, rect);
        return { x: w.x, y: w.y, normX: w.x / biome.worldWidth, normY: w.y / biome.worldHeight };
      };

      const drop = (ev: PointerEvent) => {
        const p = toNorm(ev);
        world.enqueue({ type: 'DROP_FOOD', normX: p.normX, normY: p.normY });
      };

      const stopFeed = () => {
        if (feedTimer) clearInterval(feedTimer);
        feedTimer = null;
      };

      const onDown = (ev: PointerEvent) => {
        const ui = useUiStore.getState();
        if (ui.mode !== 'observation') return;
        if (ui.paletteOpen || ui.moreMenuOpen || ui.clearMenuOpen || ui.gameMenuOpen) {
          ui.closeAllMenus();
          return;
        }
        if (ui.feedMode) {
          drop(ev);
          stopFeed();
          let last = ev;
          const move = (m: PointerEvent) => (last = m);
          window.addEventListener('pointermove', move);
          feedTimer = setInterval(() => drop(last), FEED_REPEAT_MS);
          const end = () => {
            stopFeed();
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', end);
            window.removeEventListener('pointercancel', end);
          };
          window.addEventListener('pointerup', end);
          window.addEventListener('pointercancel', end);
          return;
        }
        const p = toNorm(ev);
        const hit = world.getCreatureAt(p.x, p.y, HIT_PAD_PX);
        if (hit) {
          render?.triggerCreatureTouchAction(hit.record.id);
          ui.selectCreature(hit.record.id);
          propsRef.current.onSelectCreature(hit);
        } else {
          ui.selectCreature(null);
          propsRef.current.onSelectCreature(null);
          propsRef.current.onBubblePosition(null);
          const rockTap = render?.tapRockAt(p.x, p.y);
          if (rockTap?.hit) {
            if (rockTap.spawn) {
              const sp = world.speciesMap[rockTap.spawn.speciesId];
              if (sp) {
                world.enqueue({
                  type: 'SPAWN_CREATURES',
                  records: [
                    {
                      id: `rock-${sp.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      schemaVersion: 1,
                      speciesId: sp.id,
                      biomeId: biome.id,
                      nickname: sp.nameKo,
                      source: 'preset',
                      visibility: 'active',
                      textureRef: { kind: 'builtin' },
                      scale: 1,
                      createdAt: Date.now(),
                    },
                  ],
                  at: {
                    normX: rockTap.spawn.x / biome.worldWidth,
                    normY: rockTap.spawn.y / biome.worldHeight,
                  },
                  entry: 'bubble-pop',
                });
              }
            }
          } else {
            world.enqueue({ type: 'TRIGGER_RIPPLE', normX: p.normX, normY: p.normY });
          }
        }
      };

      a.canvas.addEventListener('pointerdown', onDown);
      const ro = new ResizeObserver(() => render?.resize(host.clientWidth, host.clientHeight));
      ro.observe(host);

      cleanupListeners = () => {
        a.canvas.removeEventListener('pointerdown', onDown);
        ro.disconnect();
        unsubSel();
        stopFeed();
      };
    };

    void init();

    return () => {
      cancelled = true;
      cleanupListeners?.();
      render?.destroy();
      render = null;
      if (app) {
        app.destroy(true, { children: true });
        app = null;
      }
    };
  }, [world, biome]);

  return <div ref={hostRef} style={{ position: 'absolute', inset: 0, overflow: 'hidden' }} />;
}
