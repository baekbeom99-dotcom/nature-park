# Phase 1: Living Ocean & Observation Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (or the Neon-coordinated multi-model swarm) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Phase 1 of Nature Park — a 60fps cartoon-vector underwater world (matching the reference coral reef scene) with Observation Mode, pre-made swimming/schooling/bottom-walking creatures, interactive feeding, inter-creature behaviors, and `SpineMesh` swimming deformation.

**Architecture:** React + Zustand handle only low-frequency HUD/palette state and communicate with a pure TypeScript fixed-30Hz `SimulationWorld` via a tick-stamped `CommandQueue` and throttled `EventBus`. A decoupled PixiJS v8 `RenderSystem` interpolates `prev/curr` simulation snapshots at 60/120Hz across 13 underwater depth layers, driving `MeshPlane`-based `SpineMesh` animations for fish and `MeshRope` swaying flora. All species, biome physics, and persistence sit behind data-driven interfaces (`SpeciesDefinition`, `BiomePlugin`, `CreatureRepository`) ready for Phase 2–4 expansion.

**Architecture Diagram:**

```mermaid
flowchart TB
    subgraph UI["React + Zustand (Low-Frequency UI)"]
        HUD["ObservationHUD / CreaturePalette / BubbleCard"]
        Stage["PixiStage (Mount + Input)"]
    end

    subgraph Core["Pure TS Simulation Core (Fixed 30Hz)"]
        Sim["SimulationWorld + CommandQueue + EventBus"]
        Beh["Behaviors (Wander / Boids / Walker / Feeding / Priority)"]
        Bio["OceanBiome (Seabed Heightmap + Species Catalog)"]
    end

    subgraph Render["PixiJS v8 Renderer (rAF Interpolated)"]
        RS["RenderSystem"]
        Scene["OceanScene (13 Layers + MeshRope Flora + Bubbles)"]
        View["CreatureView (SpineMesh + Crab Rig)"]
    end

    subgraph Storage["Persistence"]
        Repo["LocalCreatureRepository (IndexedDB)"]
    end

    HUD <--> Sim
    Stage <--> Sim
    Repo <--> Sim
    Bio --> Sim
    Beh --> Sim
    Sim --> RS
    RS --> Scene
    RS --> View
```

**Tech Stack:** Vite, React 19, TypeScript 5, PixiJS v8 (`pixi.js`), Zustand, Vitest, `@testing-library/react`, `fake-indexeddb`.

**Spec:** [2026-11-28-nature-park-design.md](file:///c:/Antigravity/naturePark/docs/superpowers/specs/2026-11-28-nature-park-design.md)

## Global Constraints

- **Windows PowerShell ExecutionPolicy**: Always invoke `npm.cmd` and `npx.cmd` instead of `npm`/`npx`.
- **No `Math.random()` inside `src/engine/sim/`**: Use deterministic `Mulberry32` PRNG (`src/engine/core/rng.ts`).
- **Zero 60fps React state updates**: Never store creature `x/y/vx/vy` in Zustand.
- **Logical world coordinate system**: `1920 × 1080` (background width `2400px` for ultrawide/4:3 cover scaling).
- **Fixed simulation step**: `dt = 1 / 30` seconds, max 5 catch-up steps per frame.
- **Food & population limits**: 5–8 pellets per drop, `0.35s` cooldown, max `45` active pellets (`25` low-spec); default creature cap `60` (`30` low-spec, `120` hard cap); never auto-delete student artwork (`source: 'digital' | 'scan'`).

---

### Task 1: Project Scaffolding, Core Contracts & Math/Spatial Primitives

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `src/main.tsx`, `src/index.css`
- Create: `src/types/world.ts`
- Create: `src/engine/core/rng.ts`
- Create: `src/engine/core/vec2.ts`
- Create: `src/engine/core/spatialHash.ts`
- Test: `tests/engine/core.test.ts`

**Interfaces:**
- Produces:
  - `src/types/world.ts`: `BiomeId`, `LocomotionMode`, `TrophicRole`, `CreatureSource`, `PaletteCategory`, `MeshRigSpec`, `SpeciesDefinition`, `CreatureRecord`, `CreatureInstance`, `FoodPellet`, `WorldCommand`, `WorldEvent`, `BiomePlugin`, `CreatureRepository`
  - `createRng(seed: number): () => number`
  - `SpatialHash<T extends { id: string; x: number; y: number }>` (`clear()`, `insert(item)`, `query(x, y, radius, out?)`)

- [ ] **Step 1: Initialize git repo and project config files**

Run:
```powershell
git init
```
Create `package.json` with dependencies `react`, `react-dom`, `pixi.js` (`^8.6.0`), `zustand` (`^5.0.0`) and devDependencies `vite`, `@vitejs/plugin-react`, `typescript`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `fake-indexeddb`, `@types/react`, `@types/react-dom`.
Run `npm.cmd install` to install packages cleanly.

- [ ] **Step 2: Create `src/types/world.ts` with the 3-tier data contracts**

Define `SpeciesDefinition`, `CreatureRecord`, `CreatureInstance`, `FoodPellet`, `WorldCommand`, `WorldEvent`, `BiomePlugin`, and `CreatureRepository` matching Section 5 of the spec (including `meshRig`, `locomotion`, `ecology`, `visibility: 'active' | 'archived'`).

- [ ] **Step 3: Write failing tests in `tests/engine/core.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { createRng } from '../../src/engine/core/rng';
import { SpatialHash } from '../../src/engine/core/spatialHash';

describe('engine/core', () => {
  it('createRng produces deterministic sequence for same seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('SpatialHash finds all items within radius and excludes distant ones', () => {
    const grid = new SpatialHash<{ id: string; x: number; y: number }>(80);
    grid.insert({ id: 'near', x: 100, y: 100 });
    grid.insert({ id: 'edge', x: 170, y: 100 });
    grid.insert({ id: 'far', x: 400, y: 400 });
    const hits = grid.query(100, 100, 80);
    expect(hits.map((h) => h.id).sort()).toEqual(['edge', 'near']);
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npx.cmd vitest run tests/engine/core.test.ts`
Expected: FAIL (modules not found).

- [ ] **Step 5: Implement `rng.ts`, `vec2.ts`, and `spatialHash.ts`**

Implement `Mulberry32` in `src/engine/core/rng.ts`, scalar/vector helpers (`clamp`, `lerp`, `lerpAngle`, `distSq`) in `src/engine/core/vec2.ts`, and zero-allocation-friendly `SpatialHash` in `src/engine/core/spatialHash.ts`.

- [ ] **Step 6: Run tests and typecheck**

Run: `npx.cmd vitest run tests/engine/core.test.ts` and `npx.cmd tsc --noEmit`
Expected: PASS, 0 TS errors.

- [ ] **Step 7: Commit**

```powershell
git add .
git commit -m "chore: scaffold vite-react-pixi project and core engine types/math"
```

---

### Task 2: Ocean Species Catalog & `OceanBiome` Plugin

**Files:**
- Create: `src/biomes/ocean/species.ts`
- Create: `src/biomes/ocean/oceanBiome.ts`
- Test: `tests/biomes/oceanBiome.test.ts`

**Interfaces:**
- Consumes: `SpeciesDefinition`, `BiomePlugin` from `src/types/world.ts`
- Produces: `OCEAN_SPECIES: SpeciesDefinition[]`, `OCEAN_SPECIES_MAP: Record<string, SpeciesDefinition>`, `createOceanBiome(): BiomePlugin`

- [ ] **Step 1: Write failing test in `tests/biomes/oceanBiome.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { OCEAN_SPECIES, OCEAN_SPECIES_MAP } from '../../src/biomes/ocean/species';
import { createOceanBiome } from '../../src/biomes/ocean/oceanBiome';

describe('OceanBiome & Species Catalog', () => {
  it('defines all initial reference species with valid meshRig and locomotion', () => {
    const ids = OCEAN_SPECIES.map((s) => s.id);
    expect(ids).toEqual(
      expect.arrayContaining(['blue-tang', 'butterfly-fish', 'school-fish', 'crab', 'sea-turtle', 'clownfish'])
    );
    expect(OCEAN_SPECIES_MAP['crab'].locomotion.mode).toBe('bottom-walk');
    expect(OCEAN_SPECIES_MAP['school-fish'].locomotion.mode).toBe('swim-school');
  });

  it('seabed heightmap stays strictly below ceiling across full world width', () => {
    const biome = createOceanBiome();
    for (let nx = 0; nx <= 1; nx += 0.05) {
      const ceiling = biome.terrain.getCeilingY(nx);
      const ground = biome.terrain.getGroundY(nx);
      expect(ground).toBeGreaterThan(ceiling + 400);
      expect(ground).toBeLessThanOrEqual(1080);
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx.cmd vitest run tests/biomes/oceanBiome.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/biomes/ocean/species.ts` and `src/biomes/ocean/oceanBiome.ts`**

Populate the 6 initial ocean species matching the reference image (`blue-tang`, `butterfly-fish`, `school-fish`, `crab`, `sea-turtle`, `clownfish`) with realistic speed ranges, depth bands (`preferredBandY`), Boids parameters, `meshRig` wave settings, and Phase 4 `ecology` metadata. Implement `createOceanBiome()` with smooth cosine/spline seabed heightmap (`y ≈ 905..955`), rock arch & coral shelter zones, surface ceiling (`y ≈ 135`), and gentle global ocean current `sampleFlowField`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx.cmd vitest run tests/biomes/oceanBiome.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/biomes/ocean tests/biomes/oceanBiome.test.ts
git commit -m "feat: add ocean species catalog and OceanBiome plugin"
```

---

### Task 3: Headless Fixed-Timestep Simulation Engine

**Files:**
- Create: `src/engine/sim/behaviors.ts`
- Create: `src/engine/sim/SimulationWorld.ts`
- Test: `tests/engine/simulation.test.ts`

**Interfaces:**
- Consumes: `BiomePlugin`, `SpeciesDefinition`, `CreatureRecord`, `CreatureInstance`, `FoodPellet`, `WorldCommand`, `WorldEvent`, `SpatialHash`, `createRng`
- Produces: `SimulationWorld` (`enqueue(cmd)`, `step(dt)`, `advanceFrame(frameDeltaSec)`, `getSnapshot()`, `onEvent(cb)`, `getCreatureAt(x, y, padPx)`)

- [ ] **Step 1: Write failing tests in `tests/engine/simulation.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../../src/engine/sim/SimulationWorld';
import { createOceanBiome } from '../../src/biomes/ocean/oceanBiome';
import { OCEAN_SPECIES_MAP } from '../../src/biomes/ocean/species';

describe('SimulationWorld', () => {
  it('maintains finite coordinates within biome bounds across 10,000 fixed ticks', () => {
    const world = new SimulationWorld(createOceanBiome(), OCEAN_SPECIES_MAP, 12345);
    world.spawnInitialLineup();
    for (let i = 0; i < 10_000; i++) {
      world.step(1 / 30);
    }
    const { creatures } = world.getSnapshot();
    expect(creatures.length).toBeGreaterThan(10);
    for (const c of creatures) {
      expect(Number.isFinite(c.pos.x)).toBe(true);
      expect(Number.isFinite(c.pos.y)).toBe(true);
      expect(c.pos.x).toBeGreaterThanOrEqual(0);
      expect(c.pos.x).toBeLessThanOrEqual(1920);
      expect(c.pos.y).toBeGreaterThanOrEqual(80);
      expect(c.pos.y).toBeLessThanOrEqual(1080);
    }
  });

  it('drops food with cooldown/cap and creatures eat pellets', () => {
    const world = new SimulationWorld(createOceanBiome(), OCEAN_SPECIES_MAP, 99);
    const events: string[] = [];
    world.onEvent((e) => events.push(e.type));
    world.spawnInitialLineup();
    world.enqueue({ type: 'DROP_FOOD', normX: 0.5, normY: 0.25 });
    world.step(1 / 30);
    expect(world.getSnapshot().pellets.length).toBeGreaterThanOrEqual(5);

    for (let i = 0; i < 600; i++) world.step(1 / 30);
    expect(events).toContain('ECOLOGY_FEEDBACK');
  });

  it('archives student artwork instead of deleting and supports undo restore', () => {
    const world = new SimulationWorld(createOceanBiome(), OCEAN_SPECIES_MAP, 7);
    world.enqueue({
      type: 'SPAWN_CREATURES',
      records: [
        {
          id: 'student-1',
          schemaVersion: 1,
          speciesId: 'blue-tang',
          biomeId: 'ocean',
          nickname: '파랑이',
          studentName: '민수',
          source: 'digital',
          visibility: 'active',
          textureRef: { kind: 'builtin' },
          scale: 1,
          createdAt: Date.now(),
        },
      ],
      entry: 'bubble-pop',
    });
    world.step(1 / 30);
    world.enqueue({ type: 'ARCHIVE_OR_CLEAR', scope: 'all-to-archive' });
    world.step(1 / 30);
    expect(world.getSnapshot().creatures.length).toBe(0);
    world.enqueue({ type: 'RESTORE_LAST_CLEAR' });
    world.step(1 / 30);
    expect(world.getSnapshot().creatures.map((c) => c.record.id)).toContain('student-1');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx.cmd vitest run tests/engine/simulation.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/engine/sim/behaviors.ts` and `src/engine/sim/SimulationWorld.ts`**

Implement:
- `SimulationWorld`: fixed 30Hz accumulator (max 5 steps), `prevPos`/`pos` & `prevHeading`/`heading` interpolation state, `CommandQueue`, throttled `POPULATION_CHANGED` events, `DROP_FOOD` (5–8 pellets, 0.35s cooldown, max 45 active), `TRIGGER_RIPPLE` (touch flee + curiosity), population cap eviction (oldest preset schooler first, never student artwork), and Undo clear snapshot.
- `behaviors.ts`: Reynolds Wander (`Cruise/Idle/Dart`), Boids (SpatialHash 80px, 270° FOV, top-7 neighbors, sep 1.6 / ali 1.0 / coh 0.7 + virtual leader), Crab Walker (`groundY(x)`, ±15° slope, side-scuttle, bottom pellet eating), Food claim (max 2 per pellet, Arrive, 0.3s Eat), and prioritized acceleration (`Flee > Eat > Territory > School > Wander`).

- [ ] **Step 4: Run tests to verify pass**

Run: `npx.cmd vitest run tests/engine/simulation.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/engine/sim tests/engine/simulation.test.ts
git commit -m "feat: implement headless 30Hz ocean simulation with steering, boids, walker, and feeding"
```

---

### Task 4: Procedural Reference-Style Underwater Artwork & 13-Layer `OceanScene`

**Files:**
- Create: `src/biomes/ocean/oceanArtwork.ts`
- Create: `src/engine/render/OceanScene.ts`
- Test: `tests/engine/oceanScene.test.ts`

**Interfaces:**
- Consumes: `OceanBiome`, `pixi.js` v8 (`Container`, `Sprite`, `Texture`, `MeshRope`, `ParticleContainer`, `Particle`)
- Produces: `createOceanTextures()`, `createSpeciesTextures()`, `OceanScene` (`update(dt, time, creatures)`, `spawnSplashBubbles(x, y, count)`, `setQualityLevel(level)`, `destroy()`)

- [ ] **Step 1: Write failing test in `tests/engine/oceanScene.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { computeKelpOffsets } from '../../src/engine/render/OceanScene';

describe('OceanScene flora sway math', () => {
  it('pins kelp base at 0 offset and increases sway monotonically toward tip', () => {
    const offsets = computeKelpOffsets(10, 1.5, 0, 14, 1.1, 2.0, 0);
    expect(offsets[0]).toBeCloseTo(0, 5);
    expect(Math.abs(offsets[9])).toBeGreaterThan(Math.abs(offsets[3]));
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx.cmd vitest run tests/engine/oceanScene.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/biomes/ocean/oceanArtwork.ts` and `src/engine/render/OceanScene.ts`**

Craft high-vibrancy cartoon-vector Canvas/SVG textures faithful to the uploaded reference image:
- Water gradient (`#6FD3F5` → `#1C7FC4`), curved surface ripple rings, 7 diagonal sunbeam light shafts (`blendMode: 'add'`).
- Far silhouette reef + distant silhouette fish, mid-ground rocky arch & purple/pink branching coral, warm lavender-pink sandy seabed with seashells & orange starfish, left/right foreground coral clusters (orange staghorn, blue clams, orange tube corals, pink/purple fan corals, green/orange sea anemones).
- Distinct cartoon textures for all 6 species (`blue-tang`, `butterfly-fish`, `school-fish`, `crab`, `sea-turtle`, `clownfish`), facing right (`+x`) with clean alpha.
- `OceanScene` mounts all layers, updates `MeshRope` swaying kelp (with fish-proximity spring impulses), updates `ParticleContainer` rising bubbles (pool 150), and exposes `farCreatureLayer`, `nearCreatureLayer`, and `foodLayer`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx.cmd vitest run tests/engine/oceanScene.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/biomes/ocean/oceanArtwork.ts src/engine/render/OceanScene.ts tests/engine/oceanScene.test.ts
git commit -m "feat: build reference-style layered underwater scene, swaying kelp, and species artwork"
```

---

### Task 5: 2D `SpineMesh` Animation, `CreatureView` & `RenderSystem`

**Files:**
- Create: `src/engine/anim/spineMath.ts`
- Create: `src/engine/anim/CreatureView.ts`
- Create: `src/engine/render/RenderSystem.ts`
- Test: `tests/engine/spineMath.test.ts`

**Interfaces:**
- Consumes: `SimulationWorld`, `OceanScene`, `CreatureInstance`, `SpeciesDefinition`
- Produces: `computeSpineDeformation(...)`, `CreatureView`, `RenderSystem` (`sync(alpha, dt)`, `resize(w, h)`, `setSelectedId(id)`, `onBubblePosition(cb)`, `destroy()`)

- [ ] **Step 1: Write failing test in `tests/engine/spineMath.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { computeSpinePoints, computeSquashScaleX } from '../../src/engine/anim/spineMath';

describe('SpineMesh math', () => {
  it('preserves segment lengths within 2% during strong swimming wave and turn bend', () => {
    const L = 160;
    const cols = 14;
    const expectedSeg = L / (cols - 1);
    const pts = computeSpinePoints({
      length: L,
      cols,
      phase: 2.4,
      tailAmp: 0.1,
      uHinge: 0.3,
      turnBendRad: 0.45,
    });
    expect(pts.length).toBe(cols);
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x;
      const dy = pts[i].y - pts[i - 1].y;
      const dist = Math.hypot(dx, dy);
      expect(Math.abs(dist - expectedSeg) / expectedSeg).toBeLessThan(0.02);
    }
  });

  it('squash-turn transitions smoothly from +1 to -1 through 0', () => {
    expect(computeSquashScaleX(0, 1, -1)).toBeCloseTo(1, 3);
    expect(computeSquashScaleX(0.5, 1, -1)).toBeCloseTo(0, 3);
    expect(computeSquashScaleX(1, 1, -1)).toBeCloseTo(-1, 3);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx.cmd vitest run tests/engine/spineMath.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `spineMath.ts`, `CreatureView.ts`, and `RenderSystem.ts`**

Implement angle-accumulated carangiform `MeshPlane` vertex deformation (in-place `Float32Array` buffer update, zero per-frame allocations), 0.28s squash-turn with 0.25s hysteresis, ±30° pitch clamp, crab alternating-bob walk animation, z-depth layer switching (`z < 0.5` far vs near) with atmospheric tint, food pellet sprites, selection pulse ring, and adaptive FPS quality monitor.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx.cmd vitest run tests/engine/spineMath.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/engine/anim src/engine/render/RenderSystem.ts tests/engine/spineMath.test.ts
git commit -m "feat: add SpineMesh swimming deformation, CreatureView, and PixiJS RenderSystem"
```

---

### Task 6: Local IndexedDB Repository & Observation Mode React UI / HUD

**Files:**
- Create: `src/storage/localCreatureRepository.ts`
- Create: `src/state/uiStore.ts`
- Create: `src/components/PixiStage.tsx`
- Create: `src/components/ObservationHUD.tsx`
- Create: `src/components/CreaturePalette.tsx`
- Create: `src/components/CreatureBubbleCard.tsx`
- Test: `tests/storage/localCreatureRepository.test.ts`
- Test: `tests/ui/observationHud.test.tsx`

**Interfaces:**
- Consumes: `CreatureRepository`, `SimulationWorld`, `RenderSystem`, `OCEAN_SPECIES`
- Produces: `LocalCreatureRepository`, `useUiStore`, `<PixiStage />`, `<ObservationHUD />`, `<CreaturePalette />`, `<CreatureBubbleCard />`

- [ ] **Step 1: Write failing tests in `tests/storage/localCreatureRepository.test.ts` and `tests/ui/observationHud.test.tsx`**

Test IndexedDB `save`/`list`/`updateVisibility('archived')`/`remove` with `fake-indexeddb`, and test Observation HUD mode toggle, feed mode toggle, palette category tabs, and 5-second Undo clear toast with `@testing-library/react`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx.cmd vitest run tests/storage/localCreatureRepository.test.ts tests/ui/observationHud.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `LocalCreatureRepository`, `uiStore`, `PixiStage`, and HUD components**

- `PixiStage.tsx`: StrictMode-safe PixiJS v8 `Application` lifecycle (`init` abort check), pointer click → feed drop (when `feedMode` on) or creature selection (+12px generous hit radius) or gentle water ripple flee.
- `ObservationHUD.tsx`: Auto-fade after 5s idle (opacity `0.15`), `?kiosk=1` full hide + bottom-right 1s long-press restore, top-left `[관찰 | 갤러리]` toggle (Gallery tab shows Phase 2 preview banner & pauses world via `timeScale=0`), bottom dock (`먹이 주기`, `생물 팔레트`, `화면 정리` with 5s Undo toast), top-right (`스크린샷`, `전체화면`, `생물 수` badge).
- `CreaturePalette.tsx`: Bottom sheet (~30vh) with tabs `[물고기 | 무리 | 바닥 | 대형 | 내 그림]`, tap-to-spawn with bubble animation, school count stepper (`5~30`).
- `CreatureBubbleCard.tsx`: Floating info card positioned via direct DOM `transform: translate3d()` ref (0 React rerenders), showing Korean name, species description, student attribution (`"○○가 그렸어요"`), and quick feed button.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx.cmd vitest run`
Expected: All unit & UI tests PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/storage src/state src/components tests/storage tests/ui
git commit -m "feat: implement LocalCreatureRepository and Observation Mode HUD/Palette UI"
```

---

### Task 7: App Assembly, Debug Hook & Live Browser Visual Verification

**Files:**
- Modify: `src/App.tsx`, `src/main.tsx`, `src/index.css`
- Test: Full Vitest suite + TypeScript build + Live browser inspection

- [ ] **Step 1: Wire full application in `src/App.tsx`**

Connect `SimulationWorld`, `RenderSystem`, `LocalCreatureRepository`, `PixiStage`, `ObservationHUD`, `CreaturePalette`, and `CreatureBubbleCard`. Auto-spawn the initial reference ocean lineup on load. Expose `window.__NATURE_PARK_DEBUG__` (`getStats()`, `dropFood()`, `spawn(speciesId)`) for automated visual verification.

- [ ] **Step 2: Run full test suite & production build**

Run:
```powershell
npx.cmd vitest run
npx.cmd tsc --noEmit
npm.cmd run build
```
Expected: All tests PASS, 0 TS errors, clean `dist/` bundle.

- [ ] **Step 3: Live browser verification**

Start `npm.cmd run dev` in background and inspect `http://localhost:5173` via the `browser` subagent:
- Verify the reference-style underwater scene (turquoise gradient, sunbeams, rock arch, colorful corals, sandy floor, swaying kelp, bubbles).
- Verify swimming blue tangs, butterflyfish, schooling fish, and bottom-walking crab.
- Click feed mode and drop pellets; verify fish swim toward and eat food.
- Open the Creature Palette and spawn a sea turtle; click a creature and verify the info bubble card appears.
- Confirm zero console errors.

- [ ] **Step 4: Commit final Phase 1 MVP**

```powershell
git add src/App.tsx src/main.tsx src/index.css
git commit -m "feat: complete Phase 1 Living Ocean & Observation Mode MVP"
```
