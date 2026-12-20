# PARALLAX — Warfare Dormancy & Dependency Map

**Status:** Warfare is intentionally dormant in the active frontier campaign.  
**Reason:** The campaign now focuses on a relationship-driven frontier settlement and regional development experience. Organised military conflict is deferred until later campaign chapters naturally create a need for security and warfare.

---

## 1. Dependency Map

| System / Module | Status | Role & Disposition |
|---|---|---|
| `src/game/scenes/SettlementScene.ts`, `src/game/founding/ClearingView.ts`, `src/founding/Clearing.ts`, `src/founding/SettlementSession.ts` | **Preserved & Active** | Physical settlement clearing, character movement, buildings, NPC autonomous routines, local economy, and construction. |
| `src/founding/WorldClock.ts` | **New (Active)** | Continuous real-time day/work-cycle clock replacing the retired manual End Turn / Finish Shift interaction. |
| `src/game/scenes/RegionScene.ts`, `src/game/ui/RegionHud.ts` | **Preserved & Active** | Regional hex map, fog of war, discovery, routes, Tallywood relationship, and regional provisioning. Military entry points removed. |
| `src/campaign/WorldState.ts`, `CampaignStore.ts`, `CampaignRuntime.ts`, `Provisioning.ts` | **Preserved & Active** | Single authoritative campaign state (`parallax.campaign.v2`), atomic persistence, legacy v1 migration, and local-to-regional provisioning. Retains `warfare` sub-object untouched for save compatibility. |
| `src/world/WorldGenerator.ts`, `HexGrid.ts`, `HexPathfinding.ts`, `StrategicLocations.ts`, `Visibility.ts`, `RegionalIdentity.ts`, `RegionalKnowledge.ts` | **Preserved & Active** | Procedural Frontier Geography v2, hex math, settlement sites, fog-of-war memory, and regional identity powering `RegionScene`. |
| `src/game/scenes/Game.ts`, `src/game/ui/WarfareHud.ts`, `src/game/ui/HudTypes.ts`, `src/game/CampaignSave.ts` | **Dormant (Preserved)** | Full Warfare scene, responsive DOM HUD, and action-journal persistence. Not mounted in `src/game/main.ts` and unreachable from normal navigation. |
| `src/world/Battle.ts`, `RivalScenario.ts`, `ArmyMovement.ts`, `ArmyComposition.ts`, `ArmyVisibility.ts`, `Recruitment.ts`, `RoundLifecycle.ts`, `UnitArchetypes.ts` | **Dormant (Preserved)** | Deterministic military domain logic and battle resolution. Remains fully covered by unit/integration tests so it does not rot. |
| `src/game/presentation/ArmyMarkerView.ts` | **Dormant (Preserved)** | Military banner marker rendering for `Game.ts`. |
| Character sprite sheets (`public/founding/people.png`, `neighbours.png`) & `ClearingView.ts` actor system | **Preserved (Future Replacement)** | Existing outsider/settler sprites and movement/interaction remain active until the new character is built. |

---

## 2. Isolation Guarantees

1. **No active entry point:** `src/game/main.ts` registers only `[SettlementScene, RegionScene]` in Phaser's scene graph. `Game.ts` is neither instantiated nor launched during normal play.
2. **No navigation affordances:** `RegionHud.ts` and `RegionScene.ts` expose only `Settlement` and `Frontier Region`. No `Road Charter` tab, button, or military objective marker is rendered.
3. **Safe save-file handling:** Existing `parallax.campaign.v2` saves whose `campaign.activePerspective` was `'warfare'` are redirected cleanly to `'region'` on boot in `src/main.ts` and `src/game/main.ts`. Their `worldState.warfare` journal and `economy` data remain intact in storage.
4. **Tests remain green:** `tests/campaign-resume.test.mjs`, `tests/warfare-sync.test.mjs`, `tests/battle.test.mjs`, `tests/rival-scenario.test.mjs`, `tests/army-movement.test.mjs`, `tests/army-composition.test.mjs`, `tests/recruitment.test.mjs`, and `tests/round-lifecycle.test.mjs` continue running in `npm test` to guarantee the dormant engine never silently breaks.

---

## 3. How to Reactivate Warfare in a Future Campaign Phase

When the campaign reaches a chapter where organised security and military operations are unlocked:

1. **Mount the scene in `src/game/main.ts`:**
   - Import `Game as WarfareScene` from `./scenes/Game.ts`.
   - Instantiate `const warfare = new WarfareScene(runtime)` and include it in the `scenes` array (gated by a campaign milestone or chapter check).
2. **Add an unlocked regional trigger in `RegionScene.ts` & `RegionHud.ts`:**
   - Re-add `openWarfare()` in `RegionScene.ts` (sleeping `'Region'`, waking/launching `'Game'`, calling `runtime.setPerspective('warfare')`).
   - Expose the entry control in `RegionHud.ts` only after the relevant campaign milestone is achieved (never at fresh-campaign start).
3. **Update startup perspective resolution in `src/main.ts`:**
   - Allow `resolveActivePerspective()` to honor `'warfare'` once the campaign has unlocked military operations.
4. **Reconcile world time:**
   - Decide whether active military operations pause the settlement `WorldClock` or advance in sync with regional time when reactivating `RoundLifecycle`.
