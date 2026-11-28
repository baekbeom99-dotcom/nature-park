import { useState } from 'react';
import type { CreatureRecord, PaletteCategory, SpeciesDefinition } from '../types/world';
import { makeId, type WorldPort } from './worldPort';
import { useUiStore } from '../state/uiStore';
import './hud.css';

export const PALETTE_TABS: { id: PaletteCategory; label: string }[] = [
  { id: 'fish', label: '물고기' },
  { id: 'school', label: '무리' },
  { id: 'bottom', label: '바닥' },
  { id: 'large', label: '대형' },
  { id: 'my-drawings', label: '내 그림' },
];

export const SCHOOL_MIN = 5;
export const SCHOOL_MAX = 25;

export interface CreaturePaletteProps {
  world: WorldPort;
  species: SpeciesDefinition[];
  /** 학생이 그린 활성 작품 레코드 (Repository에서 전달) */
  myDrawings?: CreatureRecord[];
  onClose?: () => void;
}

export function makePresetRecord(sp: SpeciesDefinition): CreatureRecord {
  return {
    id: makeId(sp.id),
    schemaVersion: 1,
    speciesId: sp.id,
    biomeId: sp.biomeId,
    nickname: sp.nameKo,
    source: 'preset',
    visibility: 'active',
    textureRef: { kind: 'builtin' },
    scale: 1,
    createdAt: Date.now(),
  };
}

const SPECIES_EMOJI: Record<string, string> = {
  'blue-tang': '🐟',
  'butterfly-fish': '🐠',
  'school-fish': '🐟',
  clownfish: '🐠',
  crab: '🦀',
  'sea-turtle': '🐢',
  jellyfish: '🪼',
  pufferfish: '🐡',
  'baby-whale': '🐋',
  octopus: '🐙',
  seahorse: '🐴',
  'clover-bush': '🍀',
  rabbit: '🐰',
  deer: '🦌',
  butterfly: '🦋',
  fox: '🦊',
  bluebird: '🐦',
  'cactus-fruit': '🌵',
  'fennec-fox': '🦊',
  camel: '🐫',
  'desert-lizard': '🦎',
  'desert-hawk': '🦅',
};

const emojiOf = (sp: SpeciesDefinition) =>
  SPECIES_EMOJI[sp.id] ??
  (sp.paletteCategory === 'bottom' ? '🦀' : sp.paletteCategory === 'large' ? '🐢' : '🐠');

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function CreaturePalette({ world, species, myDrawings = [], onClose }: CreaturePaletteProps) {
  const [tab, setTab] = useState<PaletteCategory>('fish');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [bursts, setBursts] = useState<Record<string, { seq: number; added: number }>>({});
  const setPaletteOpen = useUiStore((s) => s.setPaletteOpen);

  const countOf = (sp: SpeciesDefinition) =>
    counts[sp.id] ?? clamp(sp.defaultSpawnCount, SCHOOL_MIN, SCHOOL_MAX);

  const triggerBurst = (key: string, added: number) => {
    const seq = Date.now() + Math.random();
    setBursts((prev) => ({ ...prev, [key]: { seq, added } }));
    window.setTimeout(() => {
      setBursts((prev) => {
        if (prev[key]?.seq !== seq) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, 650);
  };

  const spawn = (sp: SpeciesDefinition) => {
    const n = sp.paletteCategory === 'school' ? countOf(sp) : 1;
    const records = Array.from({ length: n }, () => makePresetRecord(sp));
    world.enqueue({ type: 'SPAWN_CREATURES', records, entry: 'bubble-pop' });
    triggerBurst(sp.id, n);
  };

  const spawnDrawing = (r: CreatureRecord) => {
    const copy: CreatureRecord = { ...r, id: makeId(r.id), createdAt: Date.now() };
    world.enqueue({ type: 'SPAWN_CREATURES', records: [copy], entry: 'bubble-pop' });
    triggerBurst(r.id, 1);
  };

  const close = () => {
    setPaletteOpen(false);
    onClose?.();
  };

  const list = species.filter((s) => s.paletteCategory === tab);

  return (
    <section className="np-palette" aria-label="생물 팔레트">
      <div className="np-palette-tabs" role="tablist">
        {PALETTE_TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'active' : ''}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <button aria-label="팔레트 닫기" onClick={close}>✕</button>
      </div>
      <div className="np-palette-grid">
        {tab !== 'my-drawings' &&
          list.map((sp) => {
            const burst = bursts[sp.id];
            return (
              <div
                className={`np-card${burst ? ' just-spawned' : ''}`}
                key={sp.id}
                data-testid={`card-${sp.id}`}
              >
                {burst && (
                  <span key={burst.seq} className="np-float-pop" aria-hidden="true">
                    +{burst.added} 🫧
                  </span>
                )}
                <div className="np-card-swatch" style={{ background: sp.accentColor }} aria-hidden>
                  {emojiOf(sp)}
                </div>
                <div className="np-card-name">{sp.nameKo}</div>
                {sp.paletteCategory === 'school' && (
                  <div className="np-stepper">
                    <button
                      aria-label={`${sp.nameKo} 줄이기`}
                      onClick={() => setCounts((c) => ({ ...c, [sp.id]: clamp(countOf(sp) - 1, SCHOOL_MIN, SCHOOL_MAX) }))}
                    >
                      −
                    </button>
                    <span aria-label={`${sp.nameKo} 마리 수`}>{countOf(sp)}</span>
                    <button
                      aria-label={`${sp.nameKo} 늘리기`}
                      onClick={() => setCounts((c) => ({ ...c, [sp.id]: clamp(countOf(sp) + 1, SCHOOL_MIN, SCHOOL_MAX) }))}
                    >
                      +
                    </button>
                  </div>
                )}
                <button
                  className={`np-spawn-btn${burst ? ' popped' : ''}`}
                  aria-label={`${sp.nameKo} 넣기`}
                  onClick={() => spawn(sp)}
                >
                  {burst ? '✓ 추가됨!' : '넣기'}
                </button>
              </div>
            );
          })}
        {tab === 'my-drawings' && myDrawings.length === 0 && (
          <p>아직 내 그림이 없어요. 갤러리에서 색칠해 보세요!</p>
        )}
        {tab === 'my-drawings' &&
          myDrawings.map((r) => {
            const burst = bursts[r.id];
            return (
              <div className={`np-card${burst ? ' just-spawned' : ''}`} key={r.id}>
                {burst && (
                  <span key={burst.seq} className="np-float-pop" aria-hidden="true">
                    +1 🫧
                  </span>
                )}
                <div className="np-card-swatch" aria-hidden>🎨</div>
                <div className="np-card-name">{r.nickname}</div>
                {r.studentName && <small>{r.studentName}</small>}
                <button
                  className={`np-spawn-btn${burst ? ' popped' : ''}`}
                  aria-label={`${r.nickname} 넣기`}
                  onClick={() => spawnDrawing(r)}
                >
                  {burst ? '✓ 추가됨!' : '넣기'}
                </button>
              </div>
            );
          })}
      </div>
    </section>
  );
}
