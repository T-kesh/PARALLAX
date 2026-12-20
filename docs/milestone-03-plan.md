# PARALLAX — Milestone 3 Plan: Unified Presentation & Chapter II (The Living Frontier)

**Status:** Planning specification (no source code modified)  
**Baseline Commit:** `85a26e4` on `main` (ahead of `origin/main` by 3 commits; working tree clean)  
**Web3 Policy:** Permanently excluded (zero Web3, Zama, FHE, wallets, or contracts).

---

## 1. Repository & Architecture Audit Summary

### 1.1 Git History & Working Tree State

- **Branch:** `main` at `85a26e4` (`working tree clean`, no staged or unstaged changes).
- **Recent Commit Progression:**
  - `0729635` (`origin/main`) — Legacy M10 confidential battles (last Web3 commit).
  - `b6189e1` — **Phase 0 Baseline**: Removed all Web3/Zama/Sepolia contracts & dependencies; established offline Frontier Geography v2 + Founding Alder Clearing.
  - `e02b57e` — **Design & Architecture Docs**: Added `docs/design-foundation-01.md`, `docs/architecture-01.md`, and `docs/milestone-01-plan.md`.
  - `85a26e4` (`HEAD`) — **Milestone 1 + Milestone 2**: Unified `WorldState`, `CampaignStore` (`parallax.campaign.v2`), `CampaignRuntime`, live `RegionScene` + `RegionHud`, reload-free scene switching, settlement character immobilisation fix (`canStand`/`ensureClearPosition`), in-world scaffold progress bars, and perspective switchers.

### 1.2 What Is Shared vs. Still Disconnected

| Area | Genuinely Shared Today | Still Disconnected / Duplicated |
|---|---|---|
| **World & Discovery** | `CampaignRuntime` owns one `GeneratedWorld` (v2), `HexGrid`, `BoundCharter`, and `PlayerVisibility` synced to `WorldState.knowledge.discoveredHexes`. | `Game.ts` still constructs its own `ArmyVisibility` instance and only pushes *newly* discovered hexes back to `CampaignRuntime` (it does not seed `ArmyVisibility` from `WorldState.knowledge.discoveredHexes` discovered in Region/Settlement!). |
| **Economy & Resources** | `WorldState` stores both `homeSettlement.{meals,timber}` and `economy.supplies`. | **No gameplay link** exists between Alder Clearing's `meals`/`timber` and regional `Supplies`. `Game.ts` creates a fresh `SuppliesEconomy(world.locations)` with `initialPlayerSupplies: 0` instead of reading `WorldState.economy.supplies`! |
| **Settlements & Ownership** | `WorldState.settlements` records Tallywood's `relation`, `agreements`, `deliveredMeals`, and `controller`. | `Game.ts` creates a fresh `SettlementControlRegistry` and only replays `WorldState.warfare.actions`; claims made outside Warfare aren't mirrored in, and Tallywood has no post-agreement needs or ongoing gameplay. |
| **Regional Map** | `RegionScene` renders the real Frontier Geography v2 map with fog of war, labels, and escort route. | Region is currently **inspection + one-time scripted progression** (survey 7 hexes → deliver 4 meals → unlock Warfare). No recurring regional actions, convoys, or second community interactions exist yet. |
| **Presentation & UI** | `SettlementHud` and `RegionHud` share responsive HTML/CSS (`founding.css`) over `Phaser.Scale.RESIZE`. | `Game.ts` still uses a fixed `1024×768` Phaser-canvas HUD (`Hud.ts`, `TopBar`, `Inspector`, `CommandBar`, `BattlePanel`, `MapControls`, `Tooltip`, `Notice`) via `uiCamera`, causing left-edge clipping and modal button offset on wide viewports. |

---

## 2. Proposed Architecture

### 2.1 Warfare Responsive DOM HUD Migration (Part 3)

**Key Finding:** `Game.ts` already isolates its UI behind a clean single contract in `src/game/ui/HudTypes.ts`:
- **Data In:** `hud.update(state: HudState)`, `hud.showTooltip(...)`, `hud.hideTooltip()`, `hud.showNotice(...)`
- **Actions Out:** `callbacks: HudCallbacks` (11 explicit callbacks: stance, rematch, end turn, cancel order, center army, zoom in/out, reset view, claim settlement, select/confirm recruitment)
- **Queries:** `hud.isPointerOverUi(x, y)` and `hud.blocksCampaign`

**Component Boundary Table:**

| Component | Stays in Phaser (Canvas) | Moves to HTML/CSS DOM (`WarfareHud`) | Communication |
|---|---|---|---|
| Terrain, fog of war, roads, rivers, settlements, army banners, hover/order hex paths, animations | **Yes** (unchanged) | — | Full-window `cameras.main` under `Phaser.Scale.RESIZE` |
| `TopBar` + `.fd-warfare-nav` | Remove | **Yes** — unified `.fd-head` with `Settlement \| Frontier Region \| Road Charter` switcher + Round, Supplies, Known/Visible stats | Driven by `HudState.world` |
| `Inspector` (Overview, Tile, Settlement, Army, Recruitment) | Remove | **Yes** — responsive `.fd-sheet` dossier panel with Claim Settlement & Recruitment controls | Reads `HudState`, fires `HudCallbacks` |
| `CommandBar` (Army readiness, Center, Cancel, End Turn) | Remove | **Yes** — unified `.fd-dock` bottom bar | Reads `HudState.army`, fires `HudCallbacks` |
| `BattlePanel` (Briefing, Dispatches, Stance Modal, Victory/Defeat) | Remove | **Yes** — crisp centered `.fd-modal` overlay + top briefing strip | Reads `HudState.battle` & `chapter`, fires `onBattleStance` / `onRematch` |
| `MapControls` (+, −, Reset) | Remove | **Yes** — compact `.fd-map-rail` DOM buttons | Fires `onZoomIn`, `onZoomOut`, `onResetView` |
| `Tooltip` & `Notice` | Remove | **Yes** — lightweight `.fd-tooltip` (positioned from pointer clientX/Y) & `.fd-notice` | Driven by `showTooltip` / `hideTooltip` / `showNotice` |
| `uiCamera`, `applyResponsiveViewport()`, `toUiPoint()` | **Remove completely** | Not needed | Pointer isolation becomes `pointer.event.target !== this.game.canvas` |

**Why this is low-risk:**
- **Zero warfare engine rewrite:** `ArmyMovementController`, `ArmyComposition`, `Recruitment`, `Battle`, `RivalScenario`, `RoundLifecycle`, and `CampaignSave` remain untouched.
- **Zero duplicated game logic in DOM:** `WarfareHud` is a pure renderer of `HudState` that invokes `HudCallbacks`, identical to `SettlementHud` and `RegionHud`.
- **Legacy Phaser UI files** (`TopBar.ts`, `Inspector.ts`, `CommandBar.ts`, `BattlePanel.ts`, `MapControls.ts`, `Tooltip.ts`, `Notice.ts`, `PanelKit.ts`, `UiButton.ts`, `UiIcons.ts`, `UiText.ts`) can be retired cleanly once `WarfareHud` passes all tests and browser checks.

---

### 2.2 Chapter II — The Living Frontier (Part 4)

#### A. Explicit Local-to-Regional Provisioning Bridge

Local physical goods (`meals`, `timber`) in Alder Clearing and regional logistical capacity (`Supplies`) coexist with a **transparent, atomic provisioning action** (`src/campaign/Provisioning.ts`):

- **Provisioning Rule (Single Source of Truth):**
  - **Pack Regional Supplies** (available at Alder Clearing's Supply Wagon or from the Region view once Chapter I's Tallywood agreement is active):
    - **Cost:** `4 meals + 2 timber` deducted atomically from `WorldState.homeSettlement` (enforcing safety floor: Alder Clearing must retain at least `population` meals so the player cannot accidentally starve the household in one click).
    - **Gain:** `+2 regional Supplies` credited directly to `WorldState.economy.supplies` and recorded in `WorldState.economy.ledger` (recent transfer log showing source, goods deducted, and Supplies packed).
  - **Bidirectional Sync with Warfare:** `Game.ts` initializes its `SuppliesEconomy` from `WorldState.economy.supplies` and syncs recruitment spending and round income back to `WorldState.economy.supplies`—making Alder Clearing's surplus directly fund frontier recruitment and operations!
  - **No duplication:** Every transfer runs inside one atomic `CampaignStore.commit()`.

#### B. Tallywood as a Living Community

Extend `RegionalSettlementState` in `WorldState.ts` with a lightweight, transparent community model (`src/campaign/FrontierCommunities.ts`):

- **Trust Tiers:** `'unknown'` → `'surveyed'` → `'agreement'` → `'trusted'` (and `'strained'` if an active commitment is missed).
- **Tallywood's Role (Woodland Escort Hamlet, `settlement-12-14`):**
  - Needs periodic **Escort Provisions** (`4 meals` or `3 timber` depending on current community request, displayed clearly in Region inspection).
  - **Fulfilling a request** (via a Regional Convoy): raises trust (`agreement → trusted`), yields immediate regional benefits:
    1. **Escort dividend:** `+1 regional Supplies` per fulfilled shipment (on top of base settlement yield once controlled).
    2. **Frontier Intelligence:** Reaching `'trusted'` unlocks scouting reports revealing the highland road northwest to **Grey Ridge** (`settlement-8-11`).
  - **Neglecting a commitment** (e.g., failing to answer a request within its regional-round window after accepting it): shifts relation to `'strained'`, temporarily pausing escort dividends until a recovery delivery is sent—creating real, non-arbitrary consequences without punishing idle Chapter I building shifts.

#### C. Regional Convoys & Escort Journeys

Add `convoys: ConvoyRecord[]` to `WorldState` (`src/campaign/RegionalConvoys.ts`):

- **Structure:** `{ id, routeId, fromSiteId, toSiteId, cargo: { meals, timber }, progressSteps, totalSteps, escorted: boolean, status: 'en-route' | 'arrived' | 'halted' }`.
- **Advancement Rule (Respects Clock Separation):**
  - Dispatching a convoy deducts cargo **immediately** from Alder Clearing's wagon so resources can never be double-spent.
  - Convoys advance **1 step per `regionalRound`** (triggered either when the player explicitly chooses **Advance Regional Round** in `RegionHud` or when a round resolves in Warfare).
  - **Settlement shifts do NOT arbitrarily advance convoys or rival armies**, preserving the approved clock-separation decision.
  - **Route Security & Interruption:** If a route's status becomes `'blocked'` (e.g., rival presence on a route hex), an unescorted convoy halts (`status: 'halted'`) until the route is cleared or recalled (returning cargo minus 1 lost unit), connecting Regional trade directly to Warfare security.

#### D. Deliberate Second Community: Grey Ridge

Based on actual `generateCharterWorld(2)` geography (`parallax-alpha-002`, 12 generated settlements):

| Community | Site ID | Tier / Terrain / Region | Distance from Home | Distinct Identity & Gameplay Role |
|---|---|---|---:|---|
| **Alder Clearing** | `settlement-13-14` | Home Clearing · Grassland · Wooded Mixed Lands | 0 | Physical home; produces `meals` & `timber`, houses settlers, packs regional `Supplies`. |
| **Tallywood** | `settlement-12-14` | Hamlet · Forest · Wooded Mixed Lands | 1 | Council escort hub; trades meals/timber for escort security, Supplies dividends, and northern scouting intel. |
| **Grey Ridge** *(new in M3)* | `settlement-8-11` | Village · Forest · Highland Woodlands | 6 | Highland timber & stone village; unlocked via Tallywood's `'trusted'` intelligence. Offers a **longer 2-round convoy route**, higher **Timber-for-Supplies** trade value (`+3 Supplies` or timber exchange), and a northern staging foothold toward Charter Post (`settlement-16-8`). |

*(Ashbank `settlement-6-20`, Grassland Village at distance 9, is documented as the natural Milestone 4 agricultural partner once the 3-community loop is proven.)*

---

## 3. Critical Scope Division (Milestone 3A vs. Milestone 3B)

Combining the entire Warfare DOM migration AND all Chapter II regional systems into one unsplit coding pass creates unnecessary regression risk. **Recommended two-stage execution within Milestone 3:**

### Milestone 3A — Responsive Warfare HUD & Economy Unification
1. **Phase 1 — `WarfareHud` (DOM/CSS):** Implement `src/game/ui/WarfareHud.ts` against existing `HudState` + `HudCallbacks`, reusing `founding.css` tokens + a dedicated `warfare.css` (or unified `frontier.css`).
2. **Phase 2 — Wire `Game.ts` to Full-Viewport `RESIZE` + Sync Runtime:** Remove `uiCamera`, `applyResponsiveViewport()`, `toUiPoint()`, and the old Phaser-canvas HUD classes; initialize `Game.ts`'s `ArmyVisibility`, `SettlementControlRegistry`, and `SuppliesEconomy` from `CampaignRuntime` / `WorldState` (fixing the two-way state gaps found in the audit).
3. **Phase 3 — Local-to-Regional Provisioning Bridge:** Add `src/campaign/Provisioning.ts` (`4 meals + 2 timber → +2 Supplies` with household meal-floor guard and ledger history) accessible in both Settlement (Supply Wagon) and Region.

### Milestone 3B — Living Tallywood, Regional Convoys & Grey Ridge
4. **Phase 4 — Living Tallywood & Community Requests:** Add `src/campaign/FrontierCommunities.ts` (trust tiers, Tallywood requests, fulfillment rewards, neglect/strained consequences) + extend `WorldState` (`schemaVersion: 2` backward-compatible optional defaults with migration safety).
5. **Phase 5 — Regional Convoys & Explicit Regional Round:** Add `src/campaign/RegionalConvoys.ts` (`dispatch`, `advanceRegionalRound`, `recall`, route-block handling) + convoy markers & progress in `RegionScene` and `RegionHud`.
6. **Phase 6 — Unlock Grey Ridge (`settlement-8-11`):** Reaching `'trusted'` with Tallywood reveals the highland road to Grey Ridge, opening a distinct second community with its own needs, longer convoy journey, and strategic link toward Charter Post.

---

## 4. Exact Systems & Files Likely to Change

| File | Action | Purpose |
|---|---|---|
| `src/game/ui/WarfareHud.ts` | **Create** | Responsive DOM/CSS replacement for Phaser-canvas Warfare HUD (`HudState` / `HudCallbacks`). |
| `src/game/scenes/Game.ts` | **Modify** | Swap `Hud` → `WarfareHud`, remove `uiCamera` & viewport hacks, seed visibility/economy/control from `CampaignRuntime`. |
| `src/game/ui/{TopBar,Inspector,CommandBar,BattlePanel,MapControls,Tooltip,Notice,PanelKit,UiButton,UiIcons,UiText}.ts` | **Retire** | Replaced by `WarfareHud.ts` (keep `HudTypes.ts`, `ArmyStatus.ts`, `Theme.ts` formatting/color helpers). |
| `src/game/founding/founding.css` | **Modify** | Extend shared frontier stylesheet with Warfare dossier, command dock, modal, map rail, tooltip, and convoy styles. |
| `src/campaign/WorldState.ts` & `CampaignStore.ts` | **Modify** | Add `economy.ledger`, `communities` (requests/trust), `convoys`, and backward-compatible v2 save hydration. |
| `src/campaign/Provisioning.ts` | **Create** | Pure domain module for packing local `meals` + `timber` into regional `Supplies`. |
| `src/campaign/FrontierCommunities.ts` | **Create** | Pure domain module for Tallywood & Grey Ridge requests, trust tiers, rewards, and neglect consequences. |
| `src/campaign/RegionalConvoys.ts` | **Create** | Pure domain module for convoy dispatch, regional-round advancement, arrival settlement, and route interruption. |
| `src/campaign/CampaignRuntime.ts` | **Modify** | Expose provisioning, community, convoy, and explicit `advanceRegionalRound()` operations. |
| `src/game/scenes/RegionScene.ts` & `RegionHud.ts` | **Modify** | Render active convoy markers, Grey Ridge discovery, community requests, provisioning UI, and **Advance Regional Round** control. |
| `src/game/founding/SettlementHud.ts` | **Modify** | Add **Pack Supplies** option at the Supply Wagon once Tallywood agreement is active, plus visible regional convoy/request status. |

---

## 5. Testing Strategy

| Suite | Coverage |
|---|---|
| `tests/provisioning.test.mjs` *(new)* | Atomic deduction of `meals` + `timber` → `+2 Supplies`, household meal-floor protection, zero duplication on storage error, persistence across reload, and Warfare recruitment spending synced `Supplies`. |
| `tests/frontier-communities.test.mjs` *(new)* | Tallywood trust progression (`surveyed → agreement → trusted`), request fulfillment rewards, neglect → `'strained'` recovery, and Grey Ridge unlock via Tallywood intel. |
| `tests/regional-convoys.test.mjs` *(new)* | Convoy cargo deduction on dispatch, progression on explicit `regionalRound` (and invariance under `settlementShift`), arrival settlement, and halted/recalled behavior when a route is blocked. |
| `tests/campaign-store.test.mjs` *(updated)* | Verify existing `parallax.campaign.v2` saves (from M1/M2) and legacy `v1` saves hydrate cleanly with default `ledger`, `communities`, and `convoys` without data loss. |
| `tests/campaign-resume.test.mjs` *(updated)* | Verify Warfare scene boots cleanly with `WarfareHud` mock, syncs shared `Supplies` & discoveries with `CampaignRuntime`, and preserves battle/rematch/claim flows. |
| `scripts/check-founding-journey.mjs` *(updated)* | Live Chrome E2E across `1280×860` and `1024×768`: Chapter I → pack Supplies → dispatch Tallywood convoy → advance regional round → unlock Grey Ridge → enter Warfare (verify zero HUD clipping!) → play & return → `0` console errors. |

---

## 6. Acceptance Criteria

Milestone 3 is complete when **all** of the following are verified in tests and a live browser:

1. **Responsive Warfare HUD**: Warfare fills the entire viewport under `Phaser.Scale.RESIZE` with zero clipping or misaligned buttons at both `1024×768` and `1280×860+`; briefing, dispatches, hex inspection, recruitment, settlement claiming, stance combat, and rematch all function identically to before.
2. **Unified Visual Language**: All three perspectives (`Settlement`, `Frontier Region`, `Road Charter`) share one top-bar perspective switcher, one palette/typography system, and reload-free transitions.
3. **True Shared State**: Discoveries, settlement control, and `Supplies` synchronize bidirectionally between Settlement, Region, and Warfare with zero duplicate state copies.
4. **Transparent Provisioning**: Packing `4 meals + 2 timber` deducts real stock from Alder Clearing (respecting the household meal floor), adds `+2 Supplies` to `WorldState.economy.supplies`, and is immediately spendable on recruitment in Warfare.
5. **Living Tallywood & Convoys**: Tallywood issues understandable requests; dispatching a convoy deducts cargo immediately, advances on explicit `regionalRound` progression (never secretly on local shifts), updates trust & rewards on arrival, and reflects neglect if missed.
6. **Grey Ridge Unlocked**: Reaching `'trusted'` with Tallywood reveals the road to **Grey Ridge (`settlement-8-11`)**, giving the player a second, geographically and economically distinct frontier community.
7. **Save Compatibility & Technical Gates**: Existing M1/M2 `parallax.campaign.v2` saves and legacy `v1` saves load without data loss; `npx tsc --noEmit`, `npm test`, `npm run build`, and live Chrome E2E pass with `0` console/runtime errors and zero Web3 dependencies.

---

## 7. Risks & Migration Considerations

| Risk | Mitigation |
|---|---|
| **R1. Breaking M1/M2 `parallax.campaign.v2` saves** | Keep `schemaVersion: 2` and normalize missing new fields (`economy.ledger`, `communities`, `convoys`) in `CampaignStore` on load before validation; test against real M2 save snapshots. |
| **R2. Warfare DOM HUD regressions (tooltip jitter, input bleed, recruitment double-click)** | Keep `WarfareHud` stateless (pure projection of `HudState`), enforce `pointer.event.target === this.game.canvas` for map input, and preserve `recruitmentConfirmLocked` in `Game.ts`. |
| **R3. Confusing `Shift` vs. `Regional Round` in Region view** | Label the regional button clearly as **Advance Regional Round** with a 1-line preview of what will settle (e.g., *"Tallywood convoy arrives (+1 Supplies, Trust +1)"*) so the player always knows why they are advancing regional time. |
| **R4. `tests/campaign-resume.test.mjs` module-hook breakage when `Hud.ts` is replaced** | Update the test's `registerHooks` stub to match `WarfareHud.ts` and keep `Game.ts`'s `buildHudState()` / `buildBattleState()` public test seams intact. |
| **R5. Scope creep into full diplomacy/AI** | Strictly cap Milestone 3 at **2 regional partners (Tallywood + Grey Ridge)**, **1 convoy mechanic**, and **no rival AI expansion** (existing Charter rival remains intact for Warfare). |
