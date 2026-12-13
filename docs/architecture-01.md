# PARALLAX — Architecture Specification 01

**Status:** Proposed architecture for Design Foundation 01  
**Baseline:** Branch `main` at commit `0729635` (plus uncommitted Frontier Geography v2, Founding Alder Clearing, and Web3-removal changes)  
**Constraint:** Zero Web3, Zama, FHEVM, Sepolia, wallet, or smart-contract dependencies.

---

## 1. Current Repository State & Git Checkpoint Strategy

### 1.1 Working Tree Classification

The repository currently sits on `main` (`0729635`: *M10: Integrate confidential battles and campaign recovery*) with **44 modified/deleted tracked files** and **13 untracked paths**. These uncommitted changes belong to three distinct workstreams that are currently mixed in the working tree:

| Workstream | Files Affected | Notes |
|---|---|---|
| **A. Web3 / Zama / Sepolia Removal** | Deleted: `contracts/**`, `src/game/replay/**` (except `CampaignSave`), `tests/live-campaign.test.mjs`, `tests/sepolia-replay.test.mjs`. Modified: `package.json`, `package-lock.json`, `src/main.ts`, `src/game/scenes/Game.ts`, `src/game/ui/BattlePanel.ts`, `src/game/ui/Hud.ts`, `src/game/ui/HudTypes.ts`, `tests/campaign-resume.test.mjs`, `README.md`. Added: `src/game/CampaignSave.ts`. | Cleanly removes `@zama-fhe/sdk`, `viem`, contracts, live wallet, and historical Sepolia replay. |
| **B. Frontier Geography v2 & Visual Relief** | Added: `src/world/FrontierGeography.ts`, `src/game/presentation/TerrainScenery.ts`, `src/game/presentation/WorldRoutes.ts`, `tests/frontier-geography.test.mjs`. Modified: `src/world/WorldGenerator.ts`, `src/world/StrategicGeography.ts`, `src/world/StrategicLocations.ts`, `src/world/GeographicalRegions.ts`, `src/world/RegionalIdentity.ts`, `src/world/CharterChapter.ts`, `src/world/CharterSession.ts`, `src/world/RivalScenario.ts`, `src/game/presentation/ArmyMarkerView.ts`, `src/game/presentation/FogOfWarRenderer.ts`, `src/game/presentation/SettlementRenderer.ts`, `src/game/ui/Inspector.ts`, `tests/geography-validation.test.mjs`. | Introduces lowland basins, frontier passes, relief-shaded terrain, and road overlays (`geographyVersion: 2`). |
| **C. Founding Alder Clearing & Design Foundation** | Added: `src/founding/**`, `src/game/founding/**`, `src/game/scenes/SettlementScene.ts`, `art/founding/**`, `public/founding/**`, `docs/**`, `scripts/check-founding-journey.mjs`, `tests/founding.test.mjs`. Modified: `src/game/main.ts`, `src/main.ts`, `README.md`. | Playable walkable settlement clearing (`WASD`/click), shift economy, DOM HUD, and 7-hex SVG regional survey. |

### 1.2 Recommended Non-Destructive Commit Strategy

Do **not** reset, stash, or discard any working-tree files. Before starting Milestone 1 code changes, checkpoint the current verified state cleanly (note: `src/main.ts`, `src/game/scenes/Game.ts`, and `README.md` contain overlapping edits from A + B/C, so separating purely by file works cleanly if committed in this order):

1. **Commit 1 — `chore: remove Web3, Zama FHE, and Sepolia contract infrastructure`**
   - Stage deleted `contracts/`, deleted `src/game/replay/`, deleted `tests/live-campaign.test.mjs` & `tests/sepolia-replay.test.mjs`, `package.json`, `package-lock.json`, `src/game/CampaignSave.ts`, `src/game/ui/BattlePanel.ts`, `src/game/ui/Hud.ts`, `src/game/ui/HudTypes.ts`, and `tests/campaign-resume.test.mjs`.
   - *(Note: `src/game/scenes/Game.ts`, `src/main.ts`, and `README.md` also contain Frontier/Founding edits; if committing atomically without `git add -p`, include `Game.ts` in Commit 2 or create a single verified baseline commit `chore: checkpoint offline Frontier + Founding baseline after Web3 removal`.)*
2. **Commit 2 — `feat: add Frontier Geography v2 and Alder Clearing founding chapter`**
   - Stage `src/world/**`, `src/game/presentation/**`, `src/game/scenes/Game.ts`, `src/game/ui/Inspector.ts`, `src/founding/**`, `src/game/founding/**`, `src/game/scenes/SettlementScene.ts`, `src/game/main.ts`, `src/main.ts`, `art/`, `public/founding/`, `scripts/`, `tests/founding.test.mjs`, `tests/frontier-geography.test.mjs`, `tests/geography-validation.test.mjs`, `README.md`.
3. **Commit 3 — `docs: establish Design Foundation 01, Architecture 01, and Milestone 1 plan`**
   - Stage `docs/design-foundation-01.md`, `docs/architecture-01.md`, `docs/milestone-01-plan.md`, `docs/founding-worksite.jpg`.

If you prefer zero risk of partially-staged hunks breaking intermediate commits, **two commits** (1: all verified code + assets as a clean offline baseline; 2: `docs/` design & architecture plans) is the safest path.

---

## 2. Dependency Map — Current vs. Proposed

### 2.1 Current Architecture (Two Disconnected Modes)

```mermaid
flowchart TD
    Main["src/main.ts (URL ?mode=founding | ?mode=charter)"]
    Main -->|mode=founding| GMainF["src/game/main.ts (RESIZE Phaser.Game)"]
    Main -->|mode=charter| GMainC["src/game/main.ts (1024x768 FIT Phaser.Game)"]

    GMainF --> SScene["SettlementScene.ts"]
    SScene --> SSession["src/founding/SettlementSession.ts"]
    SScene --> CView["ClearingView.ts"]
    SScene --> SHud["SettlementHud.ts (DOM/CSS + 7-hex SVG)"]
    SScene --> RSurvey["RegionalSurvey.ts (read-only Charter world copy)"]
    SSession --> LS1["localStorage: parallax.founding.clearing.v1"]

    GMainC --> GameScene["Game.ts (1,914-line monolith)"]
    GameScene --> CSave["src/game/CampaignSave.ts"]
    GameScene --> WorldMods["src/world/* (WorldGen, Visibility, Economy, Movement, Battle)"]
    GameScene --> CanvasHud["src/game/ui/* (Phaser Canvas HUD)"]
    CSave --> LS2["localStorage: parallax.charter.campaign.v1"]

    SHud -. "location.assign('?mode=charter') — hard page reload, no shared state" .-> Main
```

### 2.2 Proposed Architecture (One WorldState, Three Perspectives)

```mermaid
flowchart TD
    Boot["src/main.ts + src/game/main.ts (Single Phaser.Game, RESIZE)"]
    Boot --> Runtime["src/campaign/CampaignRuntime.ts (holds WorldState + Derived World + Store)"]

    Runtime --> Store["src/campaign/CampaignStore.ts (Atomic localStorage + Web Lock + Migration)"]
    Runtime --> State["src/campaign/WorldState.ts (Single Authoritative State)"]

    subgraph Domain["Pure TypeScript Domain (Zero Phaser)"]
        State --> SettlementSvc["src/founding/SettlementService.ts (Clearing rules, shifts, jobs)"]
        State --> WorldDomain["src/world/* (WorldGen v2, HexGrid, Pathfinding, Visibility, Economy, Control)"]
        State --> WarfareDomain["src/world/* (ArmyMovement, ArmyComposition, Recruitment, Battle, RivalScenario)"]
    end

    subgraph Views["Phaser Scenes & UI (Read/Dispatch Only — No Private State Copies)"]
        Runtime --> SceneS["SettlementScene.ts + ClearingView + SettlementHud (DOM)"]
        Runtime --> SceneR["RegionScene.ts + Map Presentation + RegionHud (DOM)"]
        Runtime --> SceneW["Game.ts (Preserved Warfare/Charter Scene — refactored incrementally)"]
    end

    SceneS <-->|"scene.sleep / scene.wake (in-memory, no reload)"| SceneR
    SceneR <-->|"enters military operation / returns to region"| SceneW
```

---

## 3. Unified `WorldState` Design & Field Ownership

`WorldState` lives in a new Phaser-independent module (`src/campaign/WorldState.ts`). **No Phaser scene may own authoritative campaign state**; scenes hold only transient presentation state (camera scroll/zoom, hover tile, animation tween handles, open modal panel) and dispatch domain commands through `CampaignRuntime`.

### 3.1 Derived vs. Persisted Data

- **Derived (never serialized)**: `GeneratedWorld` (`tiles`, `HexGrid`, `geographicRegions`, `regionalIdentities`, `passes`, base `StrategicLocation[]`). Rebuilt deterministically from `world.seed`, `world.width`, `world.height`, and `world.geographyVersion` on load.
- **Persisted (authoritative `WorldState`)**: Every player decision, settlement layout, resource store, discovery set, relationship, route, army state, and chapter milestone.

### 3.2 Authoritative Schema & Ownership Table

| Domain Slice | Key Fields in `WorldState` | Authoritative Owner (Service) | Consumers (Read-Only) |
|---|---|---|---|
| **World Identity** | `world: { seed, width, height, geographyVersion: 2, homeSiteId }` | `CampaignRuntime` (immutable after creation) | All scenes, `WorldGenerator` |
| **Campaign Progression** | `campaign: { id, schemaVersion: 2, chapter: 1\|2\|3\|4\|5, activePerspective: 'settlement'\|'region'\|'warfare', milestones: Record<string, number> }` | `CampaignService` | `SettlementHud`, `RegionHud`, `Game` |
| **Clocks** | `clock: { settlementShift: number, regionalRound: number, shiftsSinceLastRound: number }` | `ClockService` (coordinated by `CampaignRuntime`) | Settlement shift panel, Region bar, Warfare round lifecycle |
| **Home Settlement (Human Scale)** | `homeSettlement: { siteId, layoutVersion, leader: Point, buildings: Building[], residents: Resident[], nextBuildingId, welcomed, invite, localResources: { meals, timber } }` | `SettlementService` (refactored from `SettlementSession.ts`) | `SettlementScene`, `ClearingView`, `SettlementHud`, `RegionScene` (shows home tier/status) |
| **Regional Settlements & Politics** | `settlements: Record<SiteId, { siteId, name, controller: FactionId\|null, developmentLevel, relation: 'unknown'\|'neutral'\|'agreement'\|'allied'\|'hostile', agreements: string[], deliveredMeals: number }>` | `RegionalService` + `SettlementControlRegistry` | `RegionScene`, `SettlementHud` (council status), `Game` (claim/economy) |
| **Resources & Economy** | `economy: { supplies: number, lastSuppliesEarned: number\|null, transfers: ResourceTransfer[] }` | `SuppliesEconomy` + `RegionalService` | `RegionHud`, `SettlementHud` (deliveries/levies), `Game` |
| **Discovery & Knowledge** | `knowledge: { discoveredHexes: string[], discoveredSites: string[], siteObservations: Record<SiteId, SiteObservation>, unlockedReports: string[] }` | `PlayerVisibility` + `CharterSession` / `KnowledgeService` | `RegionScene` (fog of war), `SettlementHud` (survey), `Game` |
| **Routes & Trade** | `routes: Array<{ id, fromSiteId, toSiteId, kind: 'escort'\|'trade'\|'supply', status: 'surveyed'\|'active'\|'blocked', path: HexCoordinate[] }>` | `RegionalService` | `RegionScene` (`WorldRoutes.ts`), `SettlementHud` |
| **Military & Warfare** | `military: { armies: ArmyRecord[], rivalArmies: ArmyRecord[], activeEncounter: EncounterRecord\|null, battles: BattleRecord[], expedition: number }` | `WarfareService` (`ArmyMovement`, `ArmyComposition`, `RivalScenario`, `Battle`) | `Game` / Warfare view, `RegionScene` (army banners) |

### 3.3 Single-Truth Rules (Eliminating Current Duplication)

1. **Alder Clearing's regional tile (`13,14`)** is `world.homeSiteId` and lives in `settlements` with `controller: 'player'`. `RegionalSurvey.ts` no longer instantiates its own throwaway `WorldGenerator` + `PlayerVisibility`.
2. **Discovered hexes** live once in `knowledge.discoveredHexes`. Surveying the escort road in Alder Clearing adds those hexes to the same `PlayerVisibility` backing `RegionScene` and `Game.ts`.
3. **Tallywood's council agreement & meal delivery** live in `settlements['settlement-12-14']` and `routes`, visible from both Alder Clearing's cookfire/ledger and the Regional map.

---

## 4. Simulation Clocks & Resource Architecture

### 4.1 Keeping Clocks Distinct Without Exploits or Deadlocks

Collapsing **Settlement Shifts** and **Regional Rounds** into a single 1:1 clock would break pacing in opposite ways:
- If every local work shift advanced rival armies and regional politics, a player spending 6 shifts building a dwelling and garden in Chapter I would get overrun before establishing shelter.
- Conversely, if local shifts were completely disconnected from regional time forever, a player in Chapter II+ could farm infinite meals/timber locally while freezing enemy armies in place.

**Recommended Clock Architecture — Phased Coupling:**

1. **Two Explicit Clocks** stored in `WorldState.clock`:
   - `settlementShift` (human scale): advances construction, meal consumption, spoilage, gathering, resident arrivals.
   - `regionalRound` (strategic scale): advances army movement replenishment, regional Supplies collection, trade deliveries, and rival activity.
2. **Chapter I (Founding) — Safe Local Rhythm**:
   - While no hostile regional operation is active (Chapter I), `finishShift()` advances `settlementShift` only. Surveying or delivering to Tallywood never unexpectedly triggers military movement.
3. **Chapter II+ (Active Frontier / Warfare) — Explicit Gameplay-Driven Coupling**:
   - Do **not** hardcode a universal `N shifts = 1 regional round` conversion ratio.
   - In later chapters, introduce explicit, understandable regional advancement triggers driven by actual gameplay needs (e.g., ending a regional round, dispatching an escort/caravan, or committing a multi-shift expedition), with clear player-facing warnings if a local shortage exists.
   - **No exploit / no deadlock**: regional military and political actors advance on explicit regional boundaries rather than silently behind local building shifts, and Milestone 1 does not implement a premature time simulation.

*(Milestone 1 stores both `settlementShift` and `regionalRound` in `WorldState.clock` and keeps Chapter I locally paced.)*

### 4.2 Resources: Local Goods vs. Regional `Supplies`

We evaluated four options for `meals`, `timber`, and `Supplies`:

| Option | Assessment |
|---|---|
| Replace `Supplies` with `meals`/`timber` everywhere | Premature; forces immediate rewrite of `SuppliesEconomy.ts`, `Recruitment.ts`, and `tests/supplies-economy.test.mjs` before Chapter II logistics exist. |
| Keep `Supplies` completely separate from local goods | Breaks Design Foundation 01 ("one persistent world"); Alder Clearing's food surplus would never matter to armies. |
| Derive `Supplies` 100% from Alder Clearing's wagon | Breaks multi-settlement regional scaling (Hamlets/Villages/Towns you control should still generate regional logistics). |
| **Recommended: Coexist with Explicit Provisioning Bridge** | **Keep local physical stores (`meals`, `timber`) at the Settlement scale and `Supplies` as regional logistical capacity at the Region/Warfare scale, connected by explicit transfers.** |

**Concrete Rules:**
- **Local Settlement Economy (`meals`, `timber`)**: Governs Alder Clearing's survival, housing, construction, and direct council deliveries (e.g., delivering 4 meals to Tallywood).
- **Regional Economy (`Supplies`)**: Produced during `regionalRound` resolution by controlled regional settlements via existing `SuppliesEconomy.ts` (`Hamlet: 1`, `Village: 2`, `Town: 3`, `+1/developmentLevel`).
- **Explicit Bridge**: Surplus local goods can be committed to regional actions (such as provisioning an escort road or converting surplus meals into regional `Supplies` via a council/quartermaster action in Chapter II). This preserves all 32+ existing `SuppliesEconomy` and `Recruitment` tests while giving local production direct strategic weight.

---

## 5. Persistence Architecture

### 5.1 One Authoritative Campaign Save (`CampaignStore`)

Replace the dual-key storage split (`parallax.founding.clearing.v1` + `parallax.charter.campaign.v1`) with a single `CampaignStore` (`src/campaign/CampaignStore.ts`):

- **Storage Key**: `parallax.campaign.v2`
- **Concurrency Protection**: Keep `navigator.locks.request('parallax.campaign.active', { ifAvailable: true })` in `src/main.ts` **plus** optimistic compare-and-swap (`storage.getItem(key) === this.lastRaw`) inside `CampaignStore.commit()`.
- **Atomic Persistence**: Every mutation runs through `store.commit(draft => { ... })`:
  1. `structuredClone(state)`
  2. Apply domain mutation
  3. Run structural validation
  4. Serialize JSON and verify optimistic lock
  5. Write to `localStorage`; update in-memory state only after write succeeds (quota failure leaves in-memory state untouched).
- **Autosave Boundaries**: Commit immediately on discrete player actions (building placed/cancelled/upgraded, worker assigned, shift finished, survey/delivery, leader movement stopped / `pagehide`, perspective switch, army step committed, settlement claimed, recruitment, battle resolved). Never commit per-frame during walking or animation tweens.
- **Interrupted Operations**: An in-flight hex march or walk path is transient; on reload, the leader/army resumes at the last committed tile/position (preserving existing transactional movement guarantees).

### 5.2 Refactoring `SettlementSession` and `CampaignSave`

- **`SettlementSession` → refactored into `SettlementService` (or thin adapter over `CampaignStore`)**:
  - Keep all pure clearing logic (`Clearing.ts`, `forecast`, `welcomeProblem`, `deliveryProblem`, `jobs`, `routine`, `place`, `help`, `upgrade`, `cancel`, `assign`, `finishShift`, `survey`, `deliver`).
  - **Relax brittle validation**: Replace `SettlementSession.ts`'s hardcoded content assertions (`SURVEY.slice(0,1)` / exact 4-or-6 resident count / exact 2 initial building indices) with **structural invariant validation** (valid types, finite coordinates, unique IDs, non-negative counts, valid building footprints, valid job references). This lets Chapters II–V add new buildings, residents, and discovered hexes without breaking saves.
- **`CampaignSave` → retired as primary storage; retained as legacy migration reader**:
  - Action-journal replay (`step`, `contact`, `round`, `claim`, `recruit`, `battle`) was designed for Sepolia snapshot hashing. Now that Web3 is gone, persisting **direct normalized `WorldState` snapshots** is simpler, faster, and immune to replay drift when game rules evolve.
  - **Backward Compatibility (Non-Destructive Migration)**: On first load when `parallax.campaign.v2` is absent:
    - If `parallax.founding.clearing.v1` exists, import its clearing state, shift, meals, timber, residents, buildings, and Tallywood agreement into a fresh `WorldState` (`v2`) without deleting the v1 key.
    - If `parallax.charter.campaign.v1` exists (and no founding save), offer to import/open the Charter expedition or start fresh at Alder Clearing. Legacy keys are never destroyed.

---

## 6. Three-Perspective & UI Architecture

### 6.1 Evaluating the Two Existing UI Stacks

| Aspect | Settlement UI (`SettlementHud.ts` + `founding.css`) | Legacy Strategy UI (`src/game/ui/*` Phaser Canvas) |
|---|---|---|
| **Scaling** | `Phaser.Scale.RESIZE` (fills any viewport cleanly) | Fixed `1024×768` `Phaser.Scale.FIT` (letterboxed) |
| **Authoring & Maintenance** | Fast HTML/CSS, native `<select>`/`<button>`, accessible ARIA, crisp text at all DPIs | Manual pixel coordinates (`x: 628, y: 35`), manual `Graphics` boxes, hard to reflow |
| **Visual Language** | Warm parchment/slate frontier cards | Deep teal/brass military dossier |

**Recommendation — Pragmatic Convergence (No Big-Bang Rewrite):**
1. **Standardize the host `Phaser.Game` on `Phaser.Scale.RESIZE`** so Settlement and Region fill the browser window seamlessly.
2. **All new and unified UI (Settlement HUD + Region HUD + top-level Perspective Switcher) uses HTML/CSS DOM overlays** sharing one unified frontier stylesheet (blending the warm parchment/brass/slate tokens from both existing palettes).
3. **Preserve `Game.ts`'s existing Phaser Canvas UI for Warfare in Milestone 1** rather than rewriting 7,300 lines of working UI upfront. When entering the Warfare/Charter scene during Milestone 1, `Game.ts` can either render its `uiCamera` cleanly inside the resized canvas (centered/scaled to `1024×768` or responsive viewport) until Milestone 2/3 incrementally extracts Warfare panels to DOM.

### 6.2 Three Connected Perspectives

1. **Settlement (`SettlementScene.ts`)**:
   - Retains walkable leader, `ClearingView.ts`, painted sprite sheets, building placement/rotation, resident routines, and `SettlementHud.ts`.
   - Reads/writes `WorldState.homeSettlement`, `WorldState.knowledge`, and `WorldState.settlements`.
   - Clicking **Region** (or pressing `R`) switches cleanly to `RegionScene` without reloading the page.
2. **Region (`RegionScene.ts` — New in Milestone 1)**:
   - Replaces the 7-hex SVG inside `SettlementHud.ts`.
   - Renders the **actual `FrontierGeography` v2 world** using existing presentation modules: `TerrainScenery.ts` (baked terrain texture), `FogOfWarRenderer.ts` (driven by `WorldState.knowledge.discoveredHexes`), `SettlementRenderer.ts` (Alder Clearing + discovered neighbours like Tallywood), and `WorldRoutes.ts` (escort/trade routes).
   - Provides a clean DOM `RegionHud`: inspect discovered hexes/settlements, see regional character from `RegionalKnowledge.ts`, execute regional actions (e.g., survey escort road, deliver 4 meals to Tallywood), return to **Settlement**, or enter **Warfare / Expedition** once unlocked.
3. **Warfare (`Game.ts` — Preserved & Connected)**:
   - Keeps `ArmyMovementController`, `ArmyComposition`, `Recruitment`, `Battle`, `RivalScenario`, and `SuppliesEconomy`.
   - In Milestone 1, binds to the same `CampaignRuntime` / `WorldState` (same generated world, same discovery set, same settlement control & Supplies) so military actions mutate persistent world state rather than a siloed save.
   - Full decomposition of the 1,914-line `Game.ts` monolith is deferred to Milestone 2 so Milestone 1 stays focused and low-risk.

### 6.3 Reload-Free Scene Switching

- A single `Phaser.Game` instance boots with all three scenes registered (`SettlementScene`, `RegionScene`, `Game`) plus a shared `CampaignRuntime` passed via scene constructor or `game.registry.set('runtime', runtime)`.
- Switching `Settlement ↔ Region`:
  1. Active scene checkpoints transient state (e.g. leader foot position) into `CampaignRuntime` and persists `campaign.activePerspective`.
  2. Active scene hides/unmounts its DOM HUD root and calls `scene.sleep()` (preserving baked terrain / clearing textures in GPU memory for instant switching—no reload, no flicker).
  3. Target scene wakes (`scene.wake()`) or starts (`scene.start()` if first visit), mounts its DOM HUD, and re-syncs visuals from `WorldState`.
- On browser refresh, `main.ts` reads `WorldState.campaign.activePerspective` and boots directly into the perspective the player was viewing (with `?mode=` still working as an optional override).

---

## 7. Files Affected — Essential vs. Optional Refactoring

### Essential for Milestone 1

| File | Action | Why Necessary |
|---|---|---|
| `src/campaign/WorldState.ts` | **Create** | Defines single authoritative campaign schema, defaults, and structural validator. |
| `src/campaign/CampaignStore.ts` | **Create** | Atomic `localStorage` persistence, optimistic locking, and non-destructive v1 save migration. |
| `src/campaign/CampaignRuntime.ts` | **Create** | Owns `WorldState`, derived `GeneratedWorld`, `PlayerVisibility`, `SettlementControlRegistry`, and `SuppliesEconomy` shared across all scenes. |
| `src/founding/SettlementSession.ts` | **Refactor** | Operate on `CampaignRuntime` / `WorldState` slice (keep backward-compatible wrapper or migrate callers cleanly); relax rigid content validation into structural validation. |
| `src/founding/RegionalSurvey.ts` | **Retire / Replace** | Currently generates a duplicate world copy; replaced by `CampaignRuntime` reading shared `GeneratedWorld` and `PlayerVisibility`. |
| `src/game/scenes/RegionScene.ts` | **Create** | Real Phaser hex-map regional perspective using `TerrainScenery`, `FogOfWarRenderer`, `SettlementRenderer`, `WorldRoutes`. |
| `src/game/ui/RegionHud.ts` | **Create** | Lightweight DOM/CSS overlay for regional inspection, Tallywood council actions, and perspective switching. |
| `src/game/scenes/SettlementScene.ts` | **Modify** | Use `CampaignRuntime`; switch to `RegionScene` via Phaser scene manager instead of hiding camera for SVG; remove `location.assign('?mode=charter')`. |
| `src/game/founding/SettlementHud.ts` | **Modify** | Remove inline 7-hex SVG (`drawChart`); delegate Region button to scene transition; mount/unmount cleanly on sleep/wake. |
| `src/game/main.ts` & `src/main.ts` | **Modify** | Boot one unified `Phaser.Game` (`RESIZE`) with `CampaignRuntime` instead of branching into two separate games/modes. |
| `src/game/scenes/Game.ts` | **Modify (Targeted)** | Accept `CampaignRuntime` to share world, visibility, settlement control, and Supplies; add "Return to Region" transition without full monolith rewrite. |

### Optional / Deferred to Milestone 2+

- **Decomposing `Game.ts` (1,914 lines)** into smaller controllers (camera, input, army orchestration, warfare HUD).
- **Migrating `src/game/ui/` (Phaser Canvas HUD)** to HTML/CSS DOM panels.
- **Removing `geographyVersion: 1`** legacy generator path (only needed if supporting pre-v2 Charter saves).
- **Chapter II systems**: active rival AI movement across the frontier, settlement development UI actions, trade route caravans, and local-to-Supplies provisioning conversion.

---

## 8. Risk Register

| Risk | Severity | Impact | Mitigation |
|---|---|---|---|
| **R1. Save Migration / Data Loss** | High | Existing offline `parallax.founding.clearing.v1` or `parallax.charter.campaign.v1` saves fail to load or get overwritten. | Never delete or overwrite v1 keys. Write migrated state only to `parallax.campaign.v2`. Add dedicated migration unit tests for both v1 formats + corrupt JSON. |
| **R2. Phaser Scene Lifecycle & Input Leaks** | High | Switching between `SettlementScene`, `RegionScene`, and `Game` leaks keyboard listeners, DOM overlays, or duplicate Phaser tweens/cameras. | Enforce explicit `onSleep` / `onWake` / `onShutdown` hooks per scene: disable scene input & detach/hide DOM root on sleep; re-sync from `WorldState` on wake; add automated scene-switch test. |
| **R3. `RESIZE` vs. `Game.ts` Fixed `1024×768` Layout** | Medium | Running `Game.ts` inside a `Phaser.Scale.RESIZE` canvas causes its `1024×768` UI camera coordinates (`UI_LAYOUT`) to misalign on wider/narrower windows. | In Milestone 1, center/scale `Game.ts`'s `uiCamera` viewport to fit `1024×768` within the resized canvas (or compute centered letterbox transform for `uiCamera` + pointer projection), avoiding a full HUD rewrite. |
| **R4. GPU Texture Memory on Repeated Switching** | Medium | Baking `TerrainScenery` canvas textures or reloading `founding` spritesheets on every switch leaks WebGL textures. | Cache baked terrain texture by key (`this.textures.exists(...)`, already done in `Game.ts`); use `sleep`/`wake` rather than `stop`/`start` for Settlement ↔ Region; verify heap stability in `check-founding-journey.mjs`. |
| **R5. Clock Desync Between Shifts and Rounds** | Medium | Player confused about whether local shift advances armies, or exploits local shifts to stall enemies. | Make clock separation explicit in UI (`Shift 03` in Settlement, `Round 01` in Region/Warfare) and keep Chapter I local shifts safe; document Chapter II coupling rule before implementing rival AI. |
| **R6. Alder Clearing Gameplay Regression** | High | Refactoring `SettlementSession` onto `WorldState` breaks placement rules, timber refunds, Fen arrival, or council delivery. | Keep all existing `tests/founding.test.mjs` assertions green (adapted only where storage key changes) and re-run `scripts/check-founding-journey.mjs` end-to-end. |

---

## 9. Approved Decisions

1. **Geography compatibility:** Keep geography v1 strictly as a read-only legacy migration/fallback path for existing offline saves where needed. All new campaigns use geography v2; v1 is not an active world-generation option.
2. **Fresh-player entry:** All normal fresh campaigns begin in **Alder Clearing (Chapter I)**. Warfare is not presented as a separate normal campaign entry. A developer-only query shortcut such as `?mode=warfare` is acceptable for testing, provided it cannot corrupt or replace the active campaign.
3. **Simulation clocks:** Keep settlement shifts and regional rounds distinct without hardcoding a universal `N shifts = 1 regional round` ratio. Chapter I remains locally paced; later chapters will introduce explicit, understandable regional advancement rules based on gameplay needs.
4. **Git checkpoints:** Use two baseline commits (1: verified offline code baseline with Web3 removal, Frontier Geography v2, and Founding Alder Clearing; 2: Design Foundation 01, Architecture 01, and Milestone 1 plan) before starting Milestone 1 implementation.
