# PARALLAX — Milestone 1 Implementation Plan

**Goal:** Unify Alder Clearing (Settlement), the Generated Frontier (Region), and the Existing Military Layer (Warfare) onto **one persistent `WorldState`** with **one save format** and **reload-free scene switching**, while preserving 100% of existing gameplay and tests.

**Reference documents:**
- `docs/design-foundation-01.md`
- `docs/architecture-01.md`

---

## 1. Milestone 1 Scope

### In Scope
1. **One persistent campaign identity & `WorldState`** (`src/campaign/WorldState.ts`).
2. **One authoritative `CampaignStore`** (`src/campaign/CampaignStore.ts`) with atomic writes, optimistic locking, Web Lock protection, and non-destructive migration from `parallax.founding.clearing.v1` and `parallax.charter.campaign.v1`.
3. **One shared `CampaignRuntime`** (`src/campaign/CampaignRuntime.ts`) holding `WorldState`, derived `GeneratedWorld` (`FrontierGeography` v2), `PlayerVisibility`, `SettlementControlRegistry`, and `SuppliesEconomy`.
4. **Settlement (`SettlementScene.ts`)** reading and mutating `WorldState` with all existing Alder Clearing mechanics intact (walking, building placement/rotation/help/cancel/upgrade, worker assignments, shift economy, Fen household arrival, Tallywood survey & meal delivery).
5. **Real Region perspective (`RegionScene.ts` + `RegionHud.ts`)** replacing the 7-hex SVG with the live generated hex frontier map (`TerrainScenery`, `FogOfWarRenderer`, `SettlementRenderer`, `WorldRoutes`), driven by the exact same `WorldState.knowledge` and `WorldState.settlements`.
6. **Reload-free scene switching** (`SettlementScene` ↔ `RegionScene` ↔ preserved `Game` warfare scene) inside one `Phaser.Game` instance without `location.assign` or state loss.
7. **Existing Warfare functionality preserved**: `Game.ts` reads/writes through `CampaignRuntime` (sharing world identity, discoveries, settlement control, and Supplies) while keeping its existing battle, movement, recruitment, and round lifecycle working.

### Explicitly Out of Scope
- Dynasty, succession, or character private-life simulation.
- Multiplayer, networking, or any Web3 / FHE / wallet features.
- Full AI diplomacy simulation or Chapter III–V content.
- Full decomposition of `Game.ts` (1,914 lines) or rewriting `src/game/ui/*` Phaser Canvas panels into DOM (deferred to Milestone 2).
- New building types, new unit archetypes, or open-world seed picker UI.

---

## 2. Phased Implementation Sequence

### Phase 0 — Git Baseline Checkpoints (Before Any Code Changes)
- Create a clean checkpoint of the current verified offline codebase (Web3 removed + Frontier Geography v2 + Founding Alder Clearing) and `docs/` plans without discarding or resetting any work.
- Branch `milestone-1` off the checkpoint.

### Phase 1 — Unified `WorldState`, `CampaignStore`, and `CampaignRuntime`
**Files to create:**
- `src/campaign/WorldState.ts` — Authoritative state types (`WorldIdentity`, `CampaignMeta`, `CampaignClock`, `HomeSettlementState`, `RegionalSettlementState`, `EconomyState`, `KnowledgeState`, `RouteRecord`, `MilitaryState`), `createInitialWorldState()`, and structural validator `validateWorldState()`.
- `src/campaign/CampaignStore.ts` — Storage key `parallax.campaign.v2`, atomic `commit(mutator)` (clone → mutate → validate → compare-and-swap → write), and non-destructive read-only migration helpers for `parallax.founding.clearing.v1` and `parallax.charter.campaign.v1`.
- `src/campaign/CampaignRuntime.ts` — Instantiates derived `GeneratedWorld` once from `WorldState.world`, synchronizes `PlayerVisibility`, `SettlementControlRegistry`, `SuppliesEconomy`, and exposes clean domain actions for Settlement, Region, and Warfare perspectives.

**Verification gate:** Pure Node unit tests for state creation, structural validation, atomic rollback on quota error, stale-writer rejection, and v1→v2 save migration.

### Phase 2 — Connect Settlement Domain & `SettlementScene` to `CampaignRuntime`
**Files to modify:**
- `src/founding/SettlementSession.ts` — Refactor into a service operating on `CampaignStore` / `WorldState.homeSettlement` (plus shared `knowledge.discoveredHexes`, `settlements['settlement-12-14']`, and `routes`). Keep existing exported pure helpers (`forecast`, `beds`, `population`, `welcomeProblem`, `deliveryProblem`, `jobs`, `routine`, `complete`) so `ClearingView.ts` and tests remain clean.
- `src/game/scenes/SettlementScene.ts` — Accept `CampaignRuntime` instead of standalone `SettlementSession`; remove `RegionalSurvey` lazy import; wire `switchRegion(true)` to sleep `SettlementScene` and launch/wake `RegionScene`.
- `src/game/founding/SettlementHud.ts` — Remove inline 7-hex SVG (`drawChart`, `regionMap`) and `location.assign('?mode=charter')`; expose `hide()` / `show()` lifecycle hooks for scene sleep/wake.

**Verification gate:** All existing Alder Clearing tests in `tests/founding.test.mjs` pass against the unified `WorldState` (including placement, timber reservation/refund, Fen arrival, survey, and Tallywood delivery).

### Phase 3 — Build Live `RegionScene` & `RegionHud`
**Files to create:**
- `src/game/scenes/RegionScene.ts` — Phaser scene rendering the shared `GeneratedWorld` using existing `TerrainScenery.ts` (baked terrain texture), `FogOfWarRenderer.ts` (driven by `CampaignRuntime.visibility`), `SettlementRenderer.ts` (Alder Clearing + discovered settlements), and `WorldRoutes.ts` (surveyed escort road). Supports smooth drag-pan, mouse-wheel zoom, and hex click/hover inspection.
- `src/game/ui/RegionHud.ts` — Lightweight HTML/CSS overlay (reusing `founding.css` tokens) showing:
  - Campaign header (Chapter, Shift / Round, Meals, Timber, Supplies).
  - Selected hex / settlement inspector (terrain, `RegionalKnowledge` character/traits, settlement relationship, Tallywood survey & 4-meal delivery actions).
  - Perspective navigation buttons: **Return to Alder Clearing** (`SettlementScene`) and **Road Charter / Military Operations** (`Game`, unlocked once the Tallywood council agreement is sealed).
- **Retire:** `src/founding/RegionalSurvey.ts` (superseded by `CampaignRuntime` + `RegionScene`).

**Verification gate:** Surveying the escort road in `RegionScene` updates `WorldState.knowledge.discoveredHexes`, immediately reveals the road & Tallywood on the real hex map, and persists across reload and back in `SettlementScene`.

### Phase 4 — Unified Boot & Reload-Free Scene Switching (Including Warfare)
**Files to modify:**
- `src/main.ts` — Acquire single Web Lock (`parallax.campaign.active`), construct `CampaignStore` + `CampaignRuntime`, and boot a single `Phaser.Game` into `state.campaign.activePerspective` (with optional `?mode=` override for direct testing).
- `src/game/main.ts` — Register `[SettlementScene, RegionScene, Game]` in one `Phaser.Scale.RESIZE` `Phaser.Game` instance sharing `CampaignRuntime`.
- `src/game/scenes/Game.ts` — Accept `CampaignRuntime` so Warfare uses the same `GeneratedWorld`, `PlayerVisibility`, `SettlementControlRegistry`, and `SuppliesEconomy` instead of creating its own `CampaignSave` + isolated world. Add a clean **Return to Region** exit and keep its `1024×768` UI camera centered/fitted inside the `RESIZE` canvas.

**Verification gate:** Full round-trip `SettlementScene` → `RegionScene` → `Game` → `RegionScene` → `SettlementScene` with zero browser reloads, zero console errors, no duplicate input handlers, and exact state persistence across page refresh at every step.

### Phase 5 — Comprehensive Tests & Browser Journey Verification
- Update and expand test suites (see Section 4).
- Update `scripts/check-founding-journey.mjs` to exercise real `RegionScene` switching instead of the old SVG panel and `?mode=charter` page navigation.
- Run `npm test`, `npx tsc --noEmit`, `npm run build`, and live browser verification.

---

## 3. Acceptance Criteria

Milestone 1 is complete when **all** of the following hold:

1. **Single Campaign Identity**: A fresh campaign creates one `parallax.campaign.v2` record containing world identity, Alder Clearing state, regional discoveries, settlement relationships, and military state.
2. **Zero Duplicate World Truth**: `SettlementScene`, `RegionScene`, and `Game` read from the same `CampaignRuntime` instance; no scene generates its own separate `GeneratedWorld` or `PlayerVisibility`.
3. **Alder Clearing Intact**: Walking (`WASD`/click), placing/rotating/helping/cancelling/upgrading buildings, assigning workers, forecasting & finishing shifts, welcoming Eda & Kit, and delivering 4 meals to Tallywood all work identically to before.
4. **Live Regional Map**: Opening **Region** from Alder Clearing displays the real generated `FrontierGeography` v2 hex map with fog of war, Alder Clearing at `(13, 14)`, and Tallywood revealed at `(12, 14)` upon surveying the escort road.
5. **Reload-Free Transitions**: Switching `Settlement ↔ Region ↔ Warfare` happens instantaneously in-memory via Phaser scene lifecycle (`sleep`/`wake`) without `location.assign` or `location.reload`, and leaves no ghost DOM overlays or leaked keyboard shortcuts.
6. **Reload Continuity**: Refreshing the browser from Settlement, Region, or Warfare restores the exact perspective, resources, buildings, discoveries, agreements, and army positions.
7. **Legacy Save Safety**: Existing `parallax.founding.clearing.v1` saves migrate cleanly into `parallax.campaign.v2` without modifying or deleting the original v1 key.
8. **Warfare Preserved**: Existing army movement, fog of war, claiming, recruitment, stance combat, and chapter victory/defeat remain functional.
9. **Quality Gates**: `npx tsc --noEmit` exits 0, `npm test` passes 100%, `npm run build` succeeds, and browser verification shows 0 console/page errors and stable heap across repeated scene switches.

---

## 4. Test Plan

| Test Suite | Coverage |
|---|---|
| `tests/world-state.test.mjs` *(new)* | Initial `WorldState` invariants, structural validation (accepting valid future expansions, rejecting malformed data), clock separation, and single-truth projection helpers. |
| `tests/campaign-store.test.mjs` *(new)* | Atomic commit & rollback on storage quota error, optimistic concurrency conflict detection, non-destructive migration from `parallax.founding.clearing.v1` and `parallax.charter.campaign.v1`, corrupt save preservation. |
| `tests/founding.test.mjs` *(updated)* | All existing Alder Clearing rules verified through `CampaignRuntime` + `WorldState`; verifying that `survey()` and `deliver()` update `WorldState.knowledge` and `WorldState.settlements['settlement-12-14']`. |
| `tests/campaign-resume.test.mjs` *(updated)* | Verifies `Game` warfare operations persist into and restore from `CampaignRuntime` / `WorldState` without losing Alder Clearing progress. |
| `tests/scene-transitions.test.mjs` *(new)* | Verifies `activePerspective` persistence, `CampaignRuntime` state consistency across Settlement → Region → Warfare → Settlement transitions, and clean sleep/wake state. |
| All 21 existing `src/world/` suites | Regression guard ensuring geography, pathfinding, visibility, economy, movement, recruitment, and battle remain 100% green. |
| `scripts/check-founding-journey.mjs` *(updated)* | Real browser E2E check: build dwelling & garden → welcome Fens → switch to live `RegionScene` → survey & deliver to Tallywood → switch to `Game` → switch back to `SettlementScene` → reload → assert 0 console errors & stable memory. |
