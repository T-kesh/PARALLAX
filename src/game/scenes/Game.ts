import * as Phaser from 'phaser';
import { Scene } from 'phaser';
import {
    type WorldTile
} from '../../world/WorldGenerator.ts';
import type { StrategicLocation } from '../../world/StrategicLocations.ts';
import {
    ArmyComposition,
    createInitialArmyComposition
} from '../../world/ArmyComposition.ts';
import {
    evaluateRecruitmentAvailability,
    recruitUnits,
    type RecruitmentArmyContext
} from '../../world/Recruitment.ts';
import {
    UNIT_ARCHETYPES,
    UNIT_ARCHETYPE_ORDER,
    getUnitArchetype,
    type UnitTypeId
} from '../../world/UnitArchetypes.ts';
import {
    SettlementControlRegistry,
    type SettlementClaimArmyContext
} from '../../world/SettlementControl.ts';
import { SuppliesEconomy } from '../../world/SuppliesEconomy.ts';
import { RivalScenario, type EncounterResolution } from '../../world/RivalScenario.ts';
import {
    BROKEN_ROAD_CHARTER, CAMPAIGN_FACTIONS, bindCharterChapter, charterFactionName, generateCharterWorld
} from '../../world/CharterChapter.ts';
import { CharterSession } from '../../world/CharterSession.ts';
import type { CampaignRuntime } from '../../campaign/CampaignRuntime.ts';
import { CampaignSave, SaveConflict, type CampaignAction } from '../CampaignSave.ts';
import { decodeBattleOutcome, type BattleStance } from '../../world/Battle.ts';
import type { BattleHudState } from '../ui/BattlePanel.ts';
import {
    RoundLifecycle,
    createLocalRoundLifecycle,
    type RoundResolutionResult
} from '../../world/RoundLifecycle.ts';
import { HexGrid } from '../../world/HexGrid.ts';
import { findHexPath } from '../../world/HexPathfinding.ts';
import {
    ArmyMovementController,
    createArmy,
    type Army
} from '../../world/ArmyMovement.ts';
import { ArmyVisibility } from '../../world/ArmyVisibility.ts';
import type { TileVisibilityState } from '../../world/Visibility.ts';
import { summarizeKnownSettlements } from '../../world/SettlementKnowledge.ts';
import { projectRegionalKnowledge } from
    '../../world/RegionalKnowledge.ts';
import type { RegionalIdentity } from '../../world/RegionalIdentity.ts';
import { SettlementRenderer } from '../presentation/SettlementRenderer.ts';
import { ArmyMarkerView } from '../presentation/ArmyMarkerView.ts';
import { MapOverlays } from '../presentation/MapOverlays.ts';
import { FogOfWarRenderer } from '../presentation/FogOfWarRenderer.ts';
import { paintTerrain } from '../presentation/TerrainScenery.ts';
import { WorldRoutes } from '../presentation/WorldRoutes.ts';
import { RegionDebugRenderer } from
    '../presentation/RegionDebugRenderer.ts';
import { visibilityPresentation } from '../presentation/VisibilityPresentation.ts';
import { describeArmyStatus } from '../ui/ArmyStatus.ts';
import {
    Hud,
    type HudRecruitmentState,
    type HudRoutePreview,
    type HudSettlementContext,
    type HudState,
    type HudWorldSummary,
    type TooltipRoutePreview
} from '../ui/Hud.ts';
import {
    MAP_VIEWPORT,
    SETTLEMENT_META,
    UI_LAYOUT,
    formatCoordinates,
    formatDefence,
    formatMovement
} from '../ui/Theme.ts';

interface MapTile extends WorldTile {
    x: number;
    y: number;
}

export class Game extends Scene {
    private readonly columns = BROKEN_ROAD_CHARTER.world.width;
    private readonly rows = BROKEN_ROAD_CHARTER.world.height;
    private readonly hexSize = 30;
    private readonly originX = 80;
    private readonly originY = 80;
    private readonly worldSeed = BROKEN_ROAD_CHARTER.world.seed;
    private get terrainTextureKey() { return `parallax-relief-${this.worldSeed}-geo${this.save?.data.geographyVersion ?? 1}`; }
    private readonly minZoom = 0.36;
    private readonly maxZoom = 2.2;

    private readonly tiles: MapTile[] = [];
    private readonly locationsByCoordinate = new Map<number, StrategicLocation>();
    private readonly regionalIdentitiesById = new Map<string, RegionalIdentity>();
    private settlementControl!: SettlementControlRegistry;
    private suppliesEconomy!: SuppliesEconomy;
    private armyComposition!: ArmyComposition;
    private recruitmentSelection: UnitTypeId | null = null;
    private selectedArmyId: string | null = null;
    private recruitmentConfirmLocked = false;
    private roundLifecycle!: RoundLifecycle;
    private hexGrid!: HexGrid<MapTile>;
    private overlays!: MapOverlays;
    private settlementRenderer!: SettlementRenderer;
    private fogOfWar!: FogOfWarRenderer;
    private worldRoutes!: WorldRoutes;
    private regionDebug!: RegionDebugRenderer;
    private armyView!: ArmyMarkerView;
    private rivalView!: ArmyMarkerView;
    private scenario!: RivalScenario<MapTile>;
    private chapter!: CharterSession;
    private hud!: Hud;
    private uiCamera!: Phaser.Cameras.Scene2D.Camera;
    private mapRenderables: Phaser.GameObjects.GameObject[] = [];
    private army!: Army;
    private movementController!: ArmyMovementController<MapTile>;
    private armyVisibility!: ArmyVisibility;
    private selectedTile: MapTile | null = null;
    private selectedSettlement: StrategicLocation | null = null;
    private hoveredTile: MapTile | null = null;
    private hoveredSettlement: StrategicLocation | null = null;
    private routeStatus = 'Select a tile, settlement or army banner.';
    private armySelected = false;
    private armyAnimating = false;
    private animationEpoch = 0;
    private readonly runtime?: CampaignRuntime;
    private save?: CampaignSave;
    private saveError = '';
    private regionReturnButton?: HTMLElement;
    private uiScale = 1;
    private uiOffsetX = 0;
    private uiOffsetY = 0;
    private worldBounds = { width: 0, height: 0 };
    private invalidateScene = () => {
        this.animationEpoch++;
        window.removeEventListener('pagehide', this.invalidateScene);
    };
    private endTurnKeyHeld = false;
    private lastEndTurnInputAt = Number.NEGATIVE_INFINITY;
    private hoverRoutePreview: HudRoutePreview | null = null;
    private homeView: { zoom: number; scrollX: number; scrollY: number } | null =
        null;

    private dragging = false;
    private dragMoved = false;
    private dragX = 0;
    private dragY = 0;

    constructor(runtime?: CampaignRuntime) {
        super('Game');
        this.runtime = runtime;
    }

    create() {
        this.animationEpoch++;
        this.save = undefined;
        this.saveError = '';
        if (this.movementController) {
            this.movementController.reset();
        }
        this.roundLifecycle?.reset();
        this.armyAnimating = false;
        this.armySelected = false;
        this.selectedTile = null;
        this.selectedSettlement = null;
        this.hoveredTile = null;
        this.hoveredSettlement = null;
        this.hoverRoutePreview = null;
        this.homeView = null;
        this.routeStatus = 'Select a tile, settlement or army banner.';
        this.dragging = false;
        this.dragMoved = false;
        this.endTurnKeyHeld = false;
        this.lastEndTurnInputAt = Number.NEGATIVE_INFINITY;
        this.recruitmentSelection = null;
        this.selectedArmyId = null;
        this.recruitmentConfirmLocked = false;
        this.cameras.main.setBackgroundColor('#0b1719');
        try {
            this.save = this.runtime
                ? new CampaignSave(this.runtime)
                : new CampaignSave(window.localStorage, undefined, 2);
        } catch {
            this.saveError = 'Incompatible campaign checkpoint or unavailable browser storage. Original save preserved.';
        }
        const worldBounds = this.generateWorld();
        this.worldBounds = worldBounds;
        if (this.save) this.restoreCampaign();
        this.createHud();
        this.createUiCamera();
        this.configureCamera(worldBounds.width, worldBounds.height);
        this.mountRegionReturnButton();

        this.scale.on('resize', this.handleResize, this);
        this.events.on('sleep', this.handleSleep, this);
        this.events.on('wake', this.handleWake, this);
        this.input.on('pointerdown', this.handlePointerDown, this);
        this.input.on('pointerup', this.handlePointerUp, this);
        this.input.on('pointerupoutside', this.handlePointerUpOutside, this);
        this.input.on('pointermove', this.handlePointerMove, this);
        this.input.on('wheel', this.handleWheel, this);
        this.input.keyboard?.on('keydown-ESC', this.handleEscape, this);
        this.input.keyboard?.on('keydown-T', this.handleEndTurnKeyDown, this);
        this.input.keyboard?.on('keyup-T', this.handleEndTurnKeyUp, this);
        this.input.keyboard?.on('keydown-R', this.handleRegionDebug, this);
        window.addEventListener('pagehide', this.invalidateScene, { once: true });
        this.events.once('destroy', this.invalidateScene, this);
        this.events.once('shutdown', this.handleShutdown, this);
    }

    private generateWorld(): { width: number; height: number } {
        const targetGeo = this.save?.data.geographyVersion ?? 2;
        const world = this.runtime && this.runtime.world.geographyVersion === targetGeo
            ? this.runtime.world
            : generateCharterWorld(targetGeo);
        const boundChapter = this.runtime && world === this.runtime.world
            ? this.runtime.boundChapter
            : bindCharterChapter(world);
        this.chapter = new CharterSession(boundChapter);
        const horizontalSpacing = this.hexSize * 1.5;
        const verticalSpacing = Math.sqrt(3) * this.hexSize;

        this.tiles.length = 0;

        for (const worldTile of world.tiles) {
            const x = this.originX + worldTile.col * horizontalSpacing;
            const y = this.originY +
                worldTile.row * verticalSpacing +
                (worldTile.col % 2) * verticalSpacing / 2;
            const tile: MapTile = { ...worldTile, x, y };

            this.tiles.push(tile);
        }

        this.hexGrid = new HexGrid(this.columns, this.rows, this.tiles);
        this.locationsByCoordinate.clear();
        for (const location of world.locations) {
            this.locationsByCoordinate.set(
                this.tileKey(location.col, location.row),
                location
            );
        }
        this.regionalIdentitiesById.clear();
        for (const identity of world.regionalIdentities) {
            this.regionalIdentitiesById.set(identity.regionId, identity);
        }

        const worldWidth = Math.ceil(
            this.originX * 2 +
            (this.columns - 1) * horizontalSpacing +
            this.hexSize
        );
        const worldHeight = Math.ceil(
            this.originY * 2 +
            (this.rows - 1) * verticalSpacing +
            verticalSpacing / 2 +
            this.hexSize
        );

        if (!this.textures.exists(this.terrainTextureKey)) {
            this.bakeTerrainTexture(worldWidth, worldHeight);
        }

        const terrainImage = this.add.image(
            worldWidth / 2,
            worldHeight / 2,
            this.terrainTextureKey
        ).setDepth(0);
        this.worldRoutes = new WorldRoutes(this, this.tiles, this.hexGrid, world.locations, worldWidth, worldHeight);

        this.overlays = new MapOverlays(this);
        this.regionDebug = new RegionDebugRenderer(this, this.hexSize);
        this.settlementControl = new SettlementControlRegistry(world.locations);
        this.suppliesEconomy = new SuppliesEconomy(world.locations);
        this.settlementRenderer = new SettlementRenderer(
            this,
            this.hexSize,
            (col, row) => this.hexGrid.get(col, row),
            siteId => this.suppliesEconomy.getDevelopmentLevel(siteId),
            boundChapter.objective.id
        );
        this.settlementRenderer.render(world.locations);
        this.settlementRenderer.setControl(
            this.settlementControl.getControllers()
        );
        this.createArmyMarker(boundChapter.chapter.playerStart, boundChapter.chapter.playerMovement);
        this.armyComposition = createInitialArmyComposition(this.army.id);
        this.drawArmyMarker();
        this.scenario = new RivalScenario(
            this.hexGrid, world.locations, this.movementController, this.armyComposition,
            boundChapter.chapter.scenario, this.save?.expedition ?? 1
        );
        const rival = this.scenario.rival;
        const rivalStart = this.hexGrid.get(rival.position.col, rival.position.row)!;
        this.rivalView = new ArmyMarkerView(this, rival, rivalStart.x, rivalStart.y, true);
        this.armyVisibility = new ArmyVisibility('player', {
            width: world.width,
            height: world.height
        });
        this.fogOfWar = new FogOfWarRenderer(this, this.tiles, this.hexSize, worldWidth, worldHeight);
        this.roundLifecycle = createLocalRoundLifecycle(
            this.movementController,
            this.settlementControl,
            this.suppliesEconomy,
            {
                runOpponentTurn: () => {
                    this.scenario.takeOpponentTurn();
                    this.updateArmyMarkers();
                }
            }
        );
        this.refreshVisibility();
        this.mapRenderables = [
            terrainImage,
            ...this.worldRoutes.getRenderables(),
            ...this.regionDebug.getRenderables(),
            ...this.overlays.getRenderables(),
            ...this.settlementRenderer.getRenderables(),
            this.armyView.container,
            this.rivalView.container,
            ...this.fogOfWar.getRenderables()
        ];

        const terrainCounts: Record<string, number> = {};

        for (const tile of this.tiles) {
            terrainCounts[tile.terrain] =
                (terrainCounts[tile.terrain] ?? 0) + 1;
        }

        console.info('PARALLAX WORLD GENERATED', {
            seed: world.seed,
            dimensions: `${world.width} x ${world.height}`,
            tiles: world.tiles.length,
            terrain: terrainCounts,
            riverTiles: this.tiles.filter(tile => tile.riverFlow > 0).length
        });

        return { width: worldWidth, height: worldHeight };
    }

    private bakeTerrainTexture(width: number, height: number) {
        const texture = this.textures.createCanvas(this.terrainTextureKey, width, height);
        if (!texture) throw new Error('Unable to allocate terrain texture.');
        const settlements = new Set(this.tiles.filter(tile => this.getSettlementAt(tile)));
        paintTerrain(texture.getContext(), width, height, this.tiles, this.hexSize, this.worldSeed, settlements);
        texture.refresh();
    }

    private tileKey(col: number, row: number): number {
        return col * this.rows + row;
    }

    private findTileAt(x: number, y: number): MapTile | undefined {
        const horizontalSpacing = this.hexSize * 1.5;
        const verticalSpacing = Math.sqrt(3) * this.hexSize;
        const estimatedCol = Math.round((x - this.originX) / horizontalSpacing);

        for (let col = estimatedCol - 1; col <= estimatedCol + 1; col++) {
            if (col < 0 || col >= this.columns) {
                continue;
            }

            const columnOriginY = this.originY +
                (col % 2) * verticalSpacing / 2;
            const estimatedRow = Math.round(
                (y - columnOriginY) / verticalSpacing
            );

            for (let row = estimatedRow - 1; row <= estimatedRow + 1; row++) {
                const tile = this.hexGrid.get(col, row);

                if (
                    tile &&
                    this.containsHex(x - tile.x, y - tile.y, this.hexSize)
                ) {
                    return tile;
                }
            }
        }

        return undefined;
    }

    private containsHex(x: number, y: number, radius: number): boolean {
        const absoluteX = Math.abs(x);
        const absoluteY = Math.abs(y);

        return absoluteX <= radius &&
            absoluteY <= Math.sqrt(3) * radius / 2 &&
            Math.sqrt(3) * absoluteX + absoluteY <= Math.sqrt(3) * radius;
    }

    private selectTile(tile: MapTile) {
        if (!this.isCurrentlyVisible(tile)) {
            this.selectedTile = null;
            this.selectedSettlement = null;
            this.clearRecruitmentSelection();
            this.overlays.clearSelection();
            this.settlementRenderer.setSelection(null);
            this.refreshHud();
            return;
        }

        const previousSettlementId = this.selectedSettlement?.id ?? null;

        this.selectedTile = tile;
        this.selectedSettlement = this.getSettlementAt(tile);

        if ((this.selectedSettlement?.id ?? null) !== previousSettlementId) {
            this.clearRecruitmentSelection();
        }

        this.overlays.drawSelection(
            tile,
            this.hexSize,
            this.selectedSettlement !== null
        );
        this.settlementRenderer.setSelection(this.selectedSettlement);
        this.refreshHud();
    }

    private getSettlementAt(tile: Pick<MapTile,'col' | 'row'>): StrategicLocation | null {
        return this.locationsByCoordinate.get(
            this.tileKey(tile.col, tile.row)
        ) ?? null;
    }

    private handleTileClick(tile: MapTile) {
        if (this.campaignInputLocked()) return;
        if (
            tile.col === this.army.position.col &&
            tile.row === this.army.position.row
        ) {
            this.selectArmy();
            return;
        }

        if (this.armySelected) {
            const destinationVisible = this.isCurrentlyVisible(tile);
            const result = this.movementController.requestOrder(tile);

            if (result.status === 'queued') {
                this.clearRecruitmentSelection();
                this.routeStatus = destinationVisible
                    ? `Replacement order queued for ${tile.col}, ${tile.row}.`
                    : 'Replacement order queued beyond current observation.';
                this.drawArmyOrder();
                this.selectTile(tile);
                return;
            }

            if (result.status !== 'found') {
                this.routeStatus = destinationVisible
                    ? `Army order rejected: ${result.status}. ` +
                        (this.army.movementOrder
                            ? 'The previous order remains active.'
                            : 'The army holds its current position.')
                    : 'Movement order could not be issued beyond current observation.';
                this.selectTile(tile);
                return;
            }

            this.clearRecruitmentSelection();
            this.drawArmyOrder();
            this.routeStatus = this.army.movementOrder
                ? destinationVisible
                    ? `Army ordered to ${tile.col}, ${tile.row}.`
                    : 'Army ordered into territory beyond current observation.'
                : 'Army is already at that destination.';
            this.selectTile(tile);
            this.advanceArmyOrder();
            return;
        }

        this.selectTile(tile);
    }

    private selectArmy() {
        if (this.selectedArmyId !== this.army.id) {
            this.clearRecruitmentSelection();
        }

        this.selectedArmyId = this.army.id;
        this.armySelected = true;
        this.clearHoverRoute();
        this.routeStatus = 'Army selected.';
        this.drawArmyMarker();
        this.drawArmyOrder();
        const tile = this.hexGrid.get(
            this.army.position.col,
            this.army.position.row
        );

        if (tile) {
            this.selectTile(tile);
        } else {
            this.refreshHud();
        }
    }

    private clearHoverRoute() {
        this.hoverRoutePreview = null;
        this.overlays.clearHoverPath();
    }

    private clearRecruitmentSelection() {
        this.recruitmentSelection = null;
    }

    private cancelArmyCommand() {
        if (this.campaignInputLocked()) return;
        this.movementController.cancelOrder();
        this.armyAnimating = false;
        this.drawArmyOrder();
        this.drawArmyMarker();
        this.routeStatus = 'Movement order cancelled.';
        this.refreshHud();
    }

    private handleEscape() {
        if (this.campaignInputLocked()) return;
        if (this.army.movementOrder !== null || this.armyAnimating) {
            this.cancelArmyCommand();
            return;
        }

        if (this.selectedTile || this.armySelected) {
            this.armySelected = false;
            this.selectedArmyId = null;
            this.selectedTile = null;
            this.selectedSettlement = null;
            this.clearRecruitmentSelection();
            this.clearHover();
            this.overlays.clearSelection();
            this.settlementRenderer.setSelection(null);
            this.drawArmyMarker();
            this.routeStatus = 'Selection cleared.';
            this.refreshHud();
        }
    }

    private createArmyMarker(position: { col: number; row: number }, movement: number) {
        const start = this.hexGrid.get(position.col, position.row);
        if (!start) {
            throw new Error('The chapter army starting tile is missing.');
        }

        this.army = createArmy('player-army-1', start, movement, this.hexGrid);
        this.movementController = new ArmyMovementController(
            this.army,
            this.hexGrid
        );
        this.armyView = new ArmyMarkerView(
            this,
            this.army,
            start.x,
            start.y
        );
    }

    private drawArmyMarker() {
        if (!this.armyView) {
            return;
        }

        this.armyView.update(
            this.army,
            this.armySelected,
            this.armyAnimating,
            this.armyComposition.getUnits()
        );
    }

    private drawArmyOrder() {
        const pendingStep = this.movementController.pendingStep;
        const order = this.army.movementOrder;
        const coordinates = pendingStep
            ? [
                pendingStep.from,
                pendingStep.destination,
                ...(order?.remainingRoute[0]?.col ===
                    pendingStep.destination.col &&
                    order.remainingRoute[0]?.row ===
                    pendingStep.destination.row
                    ? order.remainingRoute.slice(1)
                    : order?.remainingRoute ?? [])
            ]
            : order
                ? [
                    this.army.position,
                    ...order.remainingRoute
                ]
                : [];
        const route = this.visibleRoutePrefix(coordinates
            .map(coordinate =>
                this.hexGrid.get(coordinate.col, coordinate.row)
            )
            .filter((tile): tile is MapTile => tile !== undefined));

        this.overlays.drawOrder(route, this.hexSize, pendingStep !== null);
    }

    private advanceArmyOrder() {
        if (this.saveError || this.armyAnimating || !this.army.movementOrder) {
            return;
        }

        const preparation = this.scenario.preparePlayerStep();

        if (preparation.status === 'encounter') {
            const hex = this.scenario.encounter!.contestedHex;
            this.persist({kind:'contact',col:hex.col,row:hex.row});
            this.clearRecruitmentSelection();
            this.clearHover();
            this.drawArmyOrder();
            this.refreshHud();
            return;
        }

        if (preparation.status === 'ready') {
            const step = preparation.step;
            const animationEpoch = this.animationEpoch;
            this.clearRecruitmentSelection();
            this.armyAnimating = true;
            this.drawArmyMarker();
            this.drawArmyOrder();
            this.refreshHud();
            this.refreshHoverFeedback();
            this.tweens.add({
                targets: this.armyView.container,
                x: step.tile.x,
                y: step.tile.y,
                duration: 260,
                onComplete: () => {
                    if (animationEpoch !== this.animationEpoch) {
                        return;
                    }

                    const completion =
                        this.movementController.completeStep(step.id);
                    if (completion.status === 'stale') {
                        return;
                    }

                    this.armyAnimating = false;
                    // The logical step has committed; reveal the new position.
                    this.refreshVisibility();
                    const stepResult = completion.stepResult;
                    const positionTile = this.hexGrid.get(
                        this.army.position.col,
                        this.army.position.row
                    );
                    if (positionTile) {
                        this.armyView.setPosition(
                            positionTile.x,
                            positionTile.y
                        );
                    }

                    if (stepResult?.status === 'moved') this.persist({kind:'step',col:this.army.position.col,row:this.army.position.row},
                        ...(completion.turnReplenished ? [{kind:'round'} as const] : []));
                    if (completion.turnReplenished) {
                        const resolution =
                            this.roundLifecycle.completeQueuedMovementStep(
                                completion.turnReplenished
                            );
                        if (resolution) {
                            this.applyRoundResolutionFeedback(resolution);
                        }
                    }

                    if (
                        completion.replacementResult &&
                        completion.replacementResult.status !== 'found'
                    ) {
                        this.routeStatus =
                            `Replacement order rejected: ` +
                            `${completion.replacementResult.status}.`;
                    } else if (stepResult?.status === 'blocked') {
                        this.routeStatus =
                            'Movement stopped because the next tile is blocked.';
                    }

                    this.drawArmyMarker();
                    this.drawArmyOrder();
                    if (
                        stepResult?.status === 'moved' && stepResult.orderComplete &&
                        this.army.movementOrder === null && positionTile &&
                        this.scenario.phase !== 'encounter' && this.getSettlementAt(positionTile)
                    ) {
                        // A march ordered into fog had no dossier to keep selected.
                        this.selectTile(positionTile);
                    } else if (this.selectedTile) {
                        this.selectTile(this.selectedTile);
                    } else {
                        this.refreshHud();
                    }
                    this.advanceArmyOrder();
                    if (!this.armyAnimating) {
                        this.refreshHoverFeedback();
                    }
                },
                onStop: () => {
                    if (animationEpoch !== this.animationEpoch) {
                        return;
                    }

                    this.animationEpoch++;
                    this.armyAnimating = false;
                    this.movementController.reset();
                    this.roundLifecycle?.cancelPendingEndTurn();
                    const currentTile = this.hexGrid.get(
                        this.army.position.col,
                        this.army.position.row
                    );
                    if (currentTile) {
                        this.armyView.setPosition(
                            currentTile.x,
                            currentTile.y
                        );
                    }
                    this.routeStatus =
                        'Movement animation interrupted; order cancelled.';
                    this.drawArmyMarker();
                    this.drawArmyOrder();
                    if (this.selectedTile) {
                        this.selectTile(this.selectedTile);
                    } else {
                        this.refreshHud();
                    }
                }
            });
        } else if (preparation.status === 'insufficient-movement') {
            this.routeStatus = 'Army has used its movement. End turn to replenish.';
            this.drawArmyOrder();
            if (this.selectedTile) {
                this.selectTile(this.selectedTile);
            } else {
                this.refreshHud();
            }
        } else if (preparation.status === 'blocked') {
            this.routeStatus = 'Movement stopped because the next tile is blocked.';
            this.drawArmyOrder();
            if (this.selectedTile) {
                this.selectTile(this.selectedTile);
            } else {
                this.refreshHud();
            }
        } else {
            this.drawArmyOrder();
            this.refreshHud();
        }
    }

    private handleEndTurn() {
        if (this.campaignInputLocked()) return;
        // The HUD button, T shortcut and a queued completion can otherwise
        // chain a second resolution from one rapid input burst.
        const now = this.time.now;

        if (now - this.lastEndTurnInputAt < 500) {
            return;
        }

        this.lastEndTurnInputAt = now;
        const result = this.roundLifecycle.requestEndTurn();
        if (result.status === 'ignored') {
            return;
        }

        if (result.status === 'resolved') {
            this.persist({kind:'round'});
            this.applyRoundResolutionFeedback(result.resolution);
        } else {
            this.routeStatus =
                'Round transition queued until this hex movement completes.';
            this.hud.showNotice(
                'Round transition queued until the current march completes.',
                'info'
            );
        }

        if (this.selectedTile) {
            this.selectTile(this.selectedTile);
        } else {
            this.refreshHud();
        }
        this.advanceArmyOrder();
        if (!this.armyAnimating) {
            this.refreshHoverFeedback();
        }
    }

    private applyRoundResolutionFeedback(resolution: RoundResolutionResult) {
        this.refreshPoliticalObservations();
        if (this.scenario.phase === 'encounter') {
            this.clearRecruitmentSelection();
            this.clearHover();
        }
        this.routeStatus =
            `Round ${resolution.resolvedRound} resolved ` +
            `(+${resolution.suppliesEarned} Supplies, ` +
            `balance ${resolution.suppliesBalance}). Movement replenished.`;
        this.hud.showNotice(
            `Round ${resolution.resolvedRound} resolved: ` +
            `+${resolution.suppliesEarned} Supplies ` +
            `(Balance: ${resolution.suppliesBalance}).`,
            'success'
        );
        this.runtime?.syncWarfareEconomyAndRound(
            this.roundLifecycle.round,
            resolution.suppliesBalance,
            resolution.suppliesEarned
        );
    }

    private handleEndTurnKeyDown() {
        if (this.endTurnKeyHeld) {
            return;
        }

        this.endTurnKeyHeld = true;
        this.handleEndTurn();
    }

    private handleEndTurnKeyUp() {
        this.endTurnKeyHeld = false;
    }

    private handleRegionDebug() {
        if (this.campaignInputLocked()) return;
        const visible = this.regionDebug.toggle();
        this.routeStatus = visible
            ? 'Geographical region boundaries shown. Press R to hide.'
            : 'Geographical region boundaries hidden. Press R to show.';
        this.refreshHud();
    }

    private createHud() {
        this.hud = new Hud(this, {
            onBattleStance: (id, stance) => this.resolveEncounter(id, stance),
            onRematch: () => this.continueAfterChapter(),
            onEndTurn: () => this.handleEndTurn(),
            onCancelOrder: () => this.cancelArmyCommand(),
            onCenterArmy: () => this.centerOnArmy(),
            onZoomIn: () => this.zoomBy(1.25),
            onZoomOut: () => this.zoomBy(0.8),
            onResetView: () => this.resetView(),
            onClaimSettlement: () => this.claimSelectedSettlement(),
            onSelectRecruitmentUnit: unitType =>
                this.selectRecruitmentUnit(unitType),
            onConfirmRecruitment: () => this.confirmRecruitment()
        });
        this.refreshHud();
    }

    private createUiCamera() {
        this.uiCamera = this.cameras.add(
            0,
            0,
            UI_LAYOUT.width,
            UI_LAYOUT.height
        );
        this.uiCamera.setName('ui');
        this.uiCamera.setScroll(0, 0);
        this.uiCamera.setZoom(1);
        this.uiCamera.ignore(this.mapRenderables);
        this.cameras.main.ignore(this.hud.getRenderables());
        this.applyResponsiveViewport();
    }

    private applyResponsiveViewport() {
        const width = this.scale?.width || UI_LAYOUT.width;
        const height = this.scale?.height || UI_LAYOUT.height;
        const scale = Math.min(width / UI_LAYOUT.width, height / UI_LAYOUT.height);
        const scaledW = Math.round(UI_LAYOUT.width * scale);
        const scaledH = Math.round(UI_LAYOUT.height * scale);
        const offsetX = Math.floor((width - scaledW) / 2);
        const offsetY = Math.floor((height - scaledH) / 2);

        this.uiScale = scale;
        this.uiOffsetX = offsetX;
        this.uiOffsetY = offsetY;

        if (this.uiCamera) {
            this.uiCamera.setViewport(offsetX, offsetY, scaledW, scaledH);
            this.uiCamera.setZoom(scale);
            this.uiCamera.centerOn(UI_LAYOUT.width / 2, UI_LAYOUT.height / 2);
        }

        if (this.cameras?.main) {
            this.cameras.main.setViewport(
                offsetX + Math.round(MAP_VIEWPORT.x * scale),
                offsetY + Math.round(MAP_VIEWPORT.y * scale),
                Math.round(MAP_VIEWPORT.width * scale),
                Math.round(MAP_VIEWPORT.height * scale)
            );
        }
    }

    private toUiPoint(x: number, y: number): { x: number; y: number } {
        return {
            x: (x - this.uiOffsetX) / this.uiScale,
            y: (y - this.uiOffsetY) / this.uiScale
        };
    }

    private handleResize() {
        if (!this.sys?.isActive()) return;
        this.applyResponsiveViewport();
        if (this.worldBounds.width > 0) {
            this.updateArmyMarkerScale();
        }
    }

    private mountRegionReturnButton() {
        if (!this.runtime) return;
        const nav = document.createElement('nav');
        nav.className = 'fd-warfare-nav';
        nav.setAttribute('aria-label', 'Campaign perspective');
        const label = document.createElement('span');
        label.textContent = 'Warfare · Road Charter';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = '← Region';
        btn.onclick = () => this.returnToRegion();
        nav.append(label, btn);
        (document.getElementById('app') ?? document.body).append(nav);
        this.regionReturnButton = nav;
    }

    private returnToRegion() {
        if (!this.runtime || !this.sys.isActive()) return;
        this.runtime.setPerspective('region');
        this.scene.sleep('Game');
        if (this.scene.isSleeping('Region')) {
            this.scene.wake('Region');
        } else {
            this.scene.launch('Region');
        }
    }

    private handleSleep() {
        this.dragging = false;
        this.dragMoved = false;
        this.clearHover();
        if (this.regionReturnButton) this.regionReturnButton.hidden = true;
    }

    private handleWake() {
        if (this.regionReturnButton) this.regionReturnButton.hidden = false;
        this.applyResponsiveViewport();
        this.refreshVisibility();
        this.refreshHud();
    }

    private centerOnArmy() {
        const tile = this.hexGrid.get(
            this.army.position.col,
            this.army.position.row
        );

        if (!tile) {
            return;
        }

        this.cameras.main.pan(
            tile.x,
            tile.y,
            320,
            'Sine.easeInOut'
        );
    }

    private zoomBy(factor: number) {
        this.setCameraZoom(this.cameras.main.zoom * factor);
    }

    private setCameraZoom(zoom: number) {
        const camera = this.cameras.main;
        const centerX = camera.midPoint.x;
        const centerY = camera.midPoint.y;

        camera.panEffect.reset();
        camera.zoomEffect.reset();
        camera.setZoom(
            Phaser.Math.Clamp(zoom, this.minZoom, this.maxZoom)
        );
        camera.centerOn(centerX, centerY);
        this.updateArmyMarkerScale();
        this.clearHover();
    }

    private resetView() {
        if (!this.homeView) {
            return;
        }

        const camera = this.cameras.main;

        camera.panEffect.reset();
        camera.zoomEffect.reset();
        camera.setZoom(this.homeView.zoom);
        camera.setScroll(this.homeView.scrollX, this.homeView.scrollY);
        this.updateArmyMarkerScale();
        this.clearHover();
    }

    private refreshHud() {
        if (!this.hud || !this.army) {
            return;
        }

        this.hud.update(this.buildHudState());
    }

    /**
     * Observation is driven only by the army's authoritative position and is
     * separate from HUD refreshes, selection changes and round transitions.
     */
    private refreshVisibility() {
        if (!this.armyVisibility || !this.army) {
            return;
        }

        const update = this.armyVisibility.observe(
            this.army.position,
            [...this.locationsByCoordinate.values()]
        );
        if (this.runtime && update.newlyDiscovered.length > 0) {
            this.runtime.recordDiscoveredHexes(update.newlyDiscovered);
        }
        this.refreshPoliticalObservations();
        this.settlementRenderer?.setVisibility((col, row) =>
            this.armyVisibility.visibility.getState({ col, row })
        );
        this.fogOfWar?.render(this.tiles, tile =>
            this.armyVisibility.visibility.getState(tile)
        );
        this.worldRoutes?.render(this.tiles, tile => this.armyVisibility.visibility.getState(tile));
        this.regionDebug?.render(
            this.tiles,
            this.hexGrid,
            tile => this.armyVisibility.visibility.getState(tile)
        );
        this.updateArmyMarkers();
    }

    private refreshPoliticalObservations(): void {
        this.settlementRenderer?.refreshDevelopment();
        this.chapter.observe(
            this.roundLifecycle.round, this.armyVisibility.visibility,
            this.locationsByCoordinate.values(), this.hexGrid,
            id => this.settlementControl.get(id)?.controller ?? null,
            site => {
                if (this.scenario.rivalOccupies(site)) return [CAMPAIGN_FACTIONS.eastern];
                return this.armyComposition.totalUnits > 0 &&
                    site.col === this.army.position.col && site.row === this.army.position.row
                    ? [CAMPAIGN_FACTIONS.player] : [];
            }
        );
    }

    private updateArmyMarkers(): void {
        const rival = this.scenario.rival;
        const tile = this.hexGrid.get(rival.position.col, rival.position.row);
        const visible = this.scenario.rivalAlive && !!tile && this.isCurrentlyVisible(tile);
        this.rivalView.container.setVisible(visible);
        if (visible && tile) {
            this.rivalView.setPosition(tile.x, tile.y);
            this.rivalView.update(rival, false, false, this.scenario.rivalUnits);
        }
        this.armyView.container.setVisible(this.armyComposition.totalUnits > 0);
    }

    private campaignInputLocked(): boolean {
        const phase = this.scenario.phase;
        return phase === 'encounter' || phase === 'victory' || phase === 'defeat' ||
            this.hud?.blocksCampaign === true;
    }

    private resolveEncounter(id: number, stance: BattleStance): void {
        if (this.saveError || this.scenario.encounter?.id !== id) return;
        let resolution: EncounterResolution | null;
        try {
            resolution = this.scenario.resolveEncounter(id, stance, result => {
                const playerWon = result.winner === 'player';
                const losses = playerWon ? result.playerLosses : result.rivalLosses;
                this.save!.append({ kind: 'battle', outcome: Number(playerWon) + 2 * losses.length });
            });
        } catch {
            this.saveError = 'Battle result could not be saved. Both armies are preserved. Check browser storage and reload.';
            this.refreshHud();
            return;
        }
        if (resolution) this.finishBattle(resolution);
    }

    private persist(...actions: CampaignAction[]) {
        if (!this.save || this.saveError) return;
        try { this.save.append(...actions); }
        catch { this.saveError = 'Campaign save failed. Play is paused. Free storage or reload the last saved checkpoint.'; }
    }

    private continueAfterChapter() {
        if (this.saveError || (this.scenario.phase !== 'victory' && this.scenario.phase !== 'defeat')) return;
        if (!this.save || this.save.expedition !== this.scenario.expedition) return;
        try { this.save.startNextExpedition(); }
        catch {
            this.saveError = 'Could not start a new expedition. The previous campaign is preserved. Reload to resume.';
            this.refreshHud();
            return;
        }
        window.location.reload();
    }

    private restoreCampaign() {
        if (!this.save) return;
        try {
            this.restoreActions(0);
            this.syncRestoredView();
        } catch { this.saveError = 'Incompatible campaign checkpoint or unavailable browser storage. Original save preserved.'; }
    }
    private syncRestoredView() {
        const tile = this.hexGrid.get(this.army.position.col, this.army.position.row)!;
        this.armyView.setPosition(tile.x, tile.y);
        this.settlementRenderer.setControl(this.settlementControl.getControllers());
        this.refreshVisibility(); this.drawArmyMarker();
    }
    private restoreActions(start: number) {
        const data = this.save!.data;
        const fail = () => { throw new SaveConflict('Incompatible campaign history.'); };
        for (let i = start; i < data.actions.length; i++) {
            const a = data.actions[i], phase = this.scenario.phase;
            if (phase === 'victory' || phase === 'defeat' || (phase === 'encounter' && a.kind !== 'battle')) fail();
            if (a.kind === 'battle') {
                const e = this.scenario.encounter;
                if (!e) throw new SaveConflict('Missing saved encounter.');
                const r = decodeBattleOutcome(e.id, a.outcome, e.playerUnits, e.rivalUnits);
                this.scenario.applyEncounterResult(r); this.chapter.recordBattle(r, this.roundLifecycle.round);
            } else if (a.kind === 'step' || a.kind === 'contact') {
                const target = this.hexGrid.getNeighbors(this.army.position).find(t => t.col === a.col && t.row === a.row);
                if (!target || this.movementController.requestOrder(target).status !== 'found') fail();
                const p = this.scenario.preparePlayerStep();
                if (a.kind === 'contact') { if (p.status !== 'encounter') fail(); }
                else if (p.status !== 'ready' || this.movementController.completeStep(p.step.id).stepResult?.status !== 'moved' ||
                    this.army.position.col !== a.col || this.army.position.row !== a.row) fail();
                this.refreshVisibility();
            } else if (a.kind === 'round') {
                if (this.roundLifecycle.requestEndTurn().status !== 'resolved') fail();
            } else {
                const site = this.getSettlementAt(this.army.position);
                if (a.kind === 'claim' && site && !this.isContestedClaimBlocked(site)) {
                    const claim = this.settlementControl.claim(site, this.claimArmyContext());
                    if (claim.status !== 'claimed') fail();
                    this.scenario.recordClaim(site.id); this.chapter.recordClaim(claim, this.roundLifecycle.round);
                } else if (a.kind === 'recruit' && site) {
                    const r = recruitUnits({
                        site, army: this.recruitmentArmyContext(), unitType: a.unit, quantity: 1,
                        controller: this.settlementControl.get(site.id)?.controller ?? null, composition: this.armyComposition, economy: this.suppliesEconomy
                    });
                    if (r.status !== 'recruited') fail();
                    this.chapter.recordRecruitment(site.id, a.unit, this.roundLifecycle.round);
                } else fail();
            }
            this.refreshPoliticalObservations();
        }
    }

    private finishBattle(resolution: EncounterResolution): void {
        this.chapter.recordBattle(resolution.result, this.roundLifecycle.round);
        this.refreshPoliticalObservations();
        this.updateArmyMarkers();
        this.drawArmyMarker();
        this.drawArmyOrder();
        this.routeStatus = this.battleSummary();
        this.refreshHud();
    }

    private battleSummary(): string {
        const battle = this.scenario.lastBattle;
        if (!battle) return '';
        const losses = battle.result.playerLosses.reduce((n, entry) => n + entry.quantity, 0);
        const rivalLosses = battle.result.rivalLosses.reduce((n, entry) => n + entry.quantity, 0);
        const summary = battle.playerStance
            ? `You chose ${battle.playerStance}. Rival chose ${battle.rivalStance}. `
            : 'Battle resolved. ';
        return summary +
            `Units lost — Army I: ${losses}, High Ward: ${rivalLosses}.`;
    }

    private buildBattleState(): BattleHudState {
        const phase = this.scenario.phase;
        if (this.saveError) return { phase: 'blocked', message: this.saveError };
        const objective = this.scenario.objective;
        const objectiveKnowledge = this.chapter.siteKnowledge(objective.id, this.visibilityState(objective));
        const location = objectiveKnowledge
            ? ` at ${formatCoordinates(objective.col, objective.row)}` : '';
        const encounter = this.scenario.encounter;
        if (phase === 'encounter' && encounter) {
            return {
                phase, encounterId: encounter.id,
                message: encounter.attacker === 'player'
                    ? 'The High Ward bars the road. Choose your tactical stance for the engagement.'
                    : 'The High Ward intercepted your army. Choose your tactical stance for the engagement.'
            };
        }
        if (phase === 'victory' || phase === 'defeat') {
            const outcome = this.chapter.outcome();
            const preparation = outcome.preparationClaimed
                ? `Tallywood claimed. Recruits raised there: ${outcome.preparationRecruits}.`
                : 'Tallywood was not claimed.';
            const consequence = outcome.state === 'completed'
                ? 'Chapter complete. The Compact can escort convoys through Charter Post.'
                : 'Expedition defeated. The High Ward still bars the route.';
            return {
                phase,
                message: `${consequence}\n` +
                    `Ward detachment ${outcome.rivalDefeated ? 'defeated' : 'survived'}. ` +
                    `Charter Post ${outcome.objectiveClaimed ? 'claimed' : 'unclaimed'}.\n` +
                    `${preparation}\n\n${this.battleSummary()}`
            };
        }
        if (phase === 'secure-objective') {
            return {
                phase,
                message: `High Ward defeated. March to Charter Post${location} and select Claim Settlement.`
            };
        }
        return {
            phase: 'march',
            message: objectiveKnowledge
                ? `Defeat the High Ward and claim Charter Post${location}. Gold banners mark the Ward.`
                : 'Scout north for Charter Post, or prepare at Tallywood.'
        };
    }

    private visibilityState(tile: Pick<MapTile, 'col' | 'row'>): TileVisibilityState {
        return this.armyVisibility?.visibility.getState(tile) ?? 'unknown';
    }

    private isCurrentlyVisible(tile: Pick<MapTile, 'col' | 'row'>): boolean {
        return visibilityPresentation(this.visibilityState(tile))
            .showLiveInformation;
    }

    private visibleRoutePrefix(route: readonly MapTile[]): MapTile[] {
        const visible: MapTile[] = [];

        for (const tile of route) {
            if (!visibilityPresentation(this.visibilityState(tile))
                .showRouteInformation) {
                break;
            }
            visible.push(tile);
            if (this.scenario.rivalOccupies(tile)) break;
        }

        return visible;
    }

    /** Cost of the hex the army will enter next, pending or ordered. */
    private nextStepCost(): number | null {
        const pendingStep = this.movementController.pendingStep;
        const coordinate = pendingStep?.destination ??
            this.army.movementOrder?.remainingRoute[0] ??
            null;

        if (!coordinate) {
            return null;
        }

        return this.hexGrid.get(coordinate.col, coordinate.row)
            ?.movementCost ?? null;
    }

    private buildHudState(): HudState {
        const armyTile = this.hexGrid.get(
            this.army.position.col,
            this.army.position.row
        ) ?? null;
        const settlementTile = this.selectedSettlement
            ? this.hexGrid.get(
                this.selectedSettlement.col,
                this.selectedSettlement.row
            ) ?? null
            : null;
        const order = this.army.movementOrder;
        const remainingRouteCost = order
            ? order.remainingRoute.reduce((total, coordinate) => {
                const tile = this.hexGrid.get(coordinate.col, coordinate.row);

                return total + (tile?.movementCost ?? 0);
            }, 0)
            : null;

        return {
            world: this.buildWorldSummary(),
            battle: this.buildBattleState(),
            chapter: { briefing: this.chapter.briefing(), reports: this.chapter.reports() },
            tile: this.selectedTile,
            settlement: this.selectedSettlement,
            settlementContext: settlementTile && this.selectedSettlement
                ? this.getSettlementContext(
                    settlementTile,
                    this.selectedSettlement
                )
                : null,
            regionalContext: this.buildRegionalContext(this.selectedTile),
            army: this.army,
            armyTile,
            armySelected: this.armySelected,
            armyAnimating: this.armyAnimating,
            armyNextStepCost: this.nextStepCost(),
            armyRemainingRouteCost: remainingRouteCost,
            routeStatus: this.routeStatus,
            composition: this.buildCompositionState(),
            recruitment: this.buildRecruitmentState(armyTile)
        };
    }

    private buildCompositionState() {
        return {
            armyId: this.armyComposition.armyId,
            totalUnits: this.armyComposition.totalUnits,
            units: this.armyComposition.getUnits().map(unit => ({
                ...unit,
                name: UNIT_ARCHETYPES[unit.unitType].name,
                role: UNIT_ARCHETYPES[unit.unitType].role
            }))
        };
    }

    private buildRegionalContext(tile: MapTile | null) {
        if (!tile?.geographicRegionId) {
            return null;
        }

        const identity = this.regionalIdentitiesById.get(
            tile.geographicRegionId
        );

        if (!identity) {
            return null;
        }

        return projectRegionalKnowledge({
            regionId: tile.geographicRegionId,
            regionTiles: this.tiles,
            allTiles: this.tiles,
            visibility: this.armyVisibility.visibility,
            completeIdentity: identity
        });
    }

    private buildRecruitmentState(armyTile: MapTile | null): HudRecruitmentState {
        const site = armyTile ? this.getSettlementAt(armyTile) : null;
        const controller = site
            ? this.settlementControl.get(site.id)?.controller ?? null
            : null;
        const availability = evaluateRecruitmentAvailability(
            site,
            controller,
            this.recruitmentArmyContext()
        );
        const supplies = this.suppliesEconomy.getSupplies('player');
        const options = UNIT_ARCHETYPE_ORDER.map(archetype => ({
            unitType: archetype.id,
            name: archetype.name,
            role: archetype.role,
            cost: archetype.cost,
            affordable: supplies >= archetype.cost,
            selected: this.recruitmentSelection === archetype.id
        }));
        const selected = options.find(option => option.selected);

        return {
            status: availability.status,
            reason: availability.status === 'unavailable'
                ? availability.reason
                : null,
            controller,
            supplies,
            options,
            selectedUnitType: selected?.unitType ?? null,
            canConfirm: availability.status === 'available' &&
                selected?.affordable === true
        };
    }

    private buildWorldSummary(): HudWorldSummary {
        const settlementSummary = summarizeKnownSettlements(
            [...this.locationsByCoordinate.values()],
            this.armyVisibility.visibility,
            location => this.hexGrid.get(location.col, location.row)
                ?.campaignZone ?? null
        );

        return {
            round: this.roundLifecycle.round,
            roundPhase: this.roundLifecycle.phase,
            supplies: this.suppliesEconomy.getSupplies('player'),
            lastSuppliesEarned:
                this.roundLifecycle.lastResolution?.suppliesEarned ?? null,
            settlementCount: settlementSummary.count,
            armyCount: Number(this.armyComposition.totalUnits > 0),
            visibleTileCount:
                this.armyVisibility?.visibility.getVisibleTileCount() ?? 0,
            knownTileCount:
                this.armyVisibility?.visibility.getKnownTileCount() ?? 0,
            settlementsByRegion: { ...settlementSummary.byRegion },
            settlementsByType: { ...settlementSummary.byType }
        };
    }

    private getSettlementContext(
        tile: MapTile,
        settlement: StrategicLocation
    ): HudSettlementContext | null {
        const political = this.chapter.siteKnowledge(settlement.id, this.visibilityState(tile));
        if (!political?.current) return null;
        const control = this.settlementControl.get(settlement.id);
        const claim = this.settlementControl.evaluateClaim(
            settlement,
            this.claimArmyContext()
        );
        const economy = this.suppliesEconomy.getSettlementInfo(
            settlement,
            control?.controller ?? null
        );

        return {
            political,
            riverAccess: political.observation.riverAccess,
            coastalAccess: political.observation.coastalAccess,
            passAccess: political.observation.passAccess,
            approaches: political.observation.approaches,
            control: {
                controller: control?.controller ?? null,
                armyPresent:
                    this.army.position.col === settlement.col &&
                    this.army.position.row === settlement.row,
                claimable: claim.status === 'eligible' &&
                    !this.isContestedClaimBlocked(settlement),
                rejection: claim.status === 'rejected' ? claim.reason : null
            },
            economy: {
                developmentLevel: economy.developmentLevel,
                baseYield: economy.baseYield,
                developmentBonus: economy.developmentBonus,
                potentialYield: economy.potentialYield,
                currentOutput: economy.currentOutput
            }
        };
    }

    private claimArmyContext(): SettlementClaimArmyContext {
        return {
            position: { ...this.army.position },
            animating: this.armyAnimating,
            hasPendingStep: this.movementController.pendingStep !== null,
            hasMovementOrder: this.army.movementOrder !== null
        };
    }

    private recruitmentArmyContext(): RecruitmentArmyContext {
        return {
            armyId: this.army.id,
            ...this.claimArmyContext()
        };
    }

    private selectRecruitmentUnit(unitType: UnitTypeId) {
        if (this.campaignInputLocked()) return;
        if (!getUnitArchetype(unitType)) {
            return;
        }

        this.recruitmentSelection = unitType;
        this.refreshHud();
    }

    private confirmRecruitment() {
        if (this.campaignInputLocked()) return;
        if (this.recruitmentConfirmLocked) {
            return;
        }

        const unitType = this.recruitmentSelection;

        if (!unitType) {
            this.routeStatus = 'Select a unit type to recruit.';
            this.refreshHud();
            return;
        }

        const armyTile = this.hexGrid.get(
            this.army.position.col,
            this.army.position.row
        );
        const site = armyTile ? this.getSettlementAt(armyTile) : null;
        const controller = site
            ? this.settlementControl.get(site.id)?.controller ?? null
            : null;
        let result: ReturnType<typeof recruitUnits>;

        this.recruitmentConfirmLocked = true;

        try {
            result = recruitUnits({
                site,
                controller,
                army: this.recruitmentArmyContext(),
                composition: this.armyComposition,
                economy: this.suppliesEconomy,
                unitType,
                quantity: 1
            });
        } finally {
            this.recruitmentConfirmLocked = false;
        }

        if (result.status === 'rejected') {
            const reason = result.reason.replace(/-/g, ' ');

            this.routeStatus = `Recruitment rejected: ${reason}.`;
            this.hud.showNotice(this.routeStatus, 'warning');
            this.refreshHud();
            return;
        }

        this.persist({kind:'recruit',unit:result.unitType});
        if (site) this.chapter.recordRecruitment(site.id, result.unitType, this.roundLifecycle.round);
        // A successful confirmation consumes the choice. Any further
        // recruitment needs a fresh unit selection, which prevents a
        // double-click from starting a second transaction.
        this.clearRecruitmentSelection();
        this.drawArmyMarker();
        this.routeStatus =
            `${result.unitName} recruited for ${result.totalCost} Supplies. ` +
            `Balance ${result.remainingSupplies}.`;
        this.hud.showNotice(
            `${result.unitName} recruited · -${result.totalCost} Supplies ` +
            `(Balance: ${result.remainingSupplies}).`,
            'success'
        );
        this.refreshHud();
    }

    private claimSelectedSettlement() {
        const settlement = this.selectedSettlement;
        if (this.campaignInputLocked() || (settlement && this.isContestedClaimBlocked(settlement))) {
            return;
        }
        const result = this.settlementControl.claim(
            settlement,
            this.claimArmyContext()
        );

        if (result.status !== 'claimed') {
            this.routeStatus =
                `Claim rejected: ${result.reason.replace(/-/g, ' ')}.`;
            this.hud.showNotice(this.routeStatus, 'warning');
            this.refreshHud();
            return;
        }

        this.settlementRenderer.setControl(
            this.settlementControl.getControllers()
        );
        this.routeStatus =
            `${settlement?.settlementType ?? 'Settlement'} claimed for the player.`;
        this.scenario.recordClaim(result.siteId);
        this.chapter.recordClaim(result, this.roundLifecycle.round);
        this.runtime?.recordSettlementControl(result.siteId, result.controller);
        this.persist({kind:'claim'});
        this.refreshPoliticalObservations();
        this.hud.showNotice(
            `${settlement?.settlementType ?? 'Settlement'} claimed for the player.`,
            'success'
        );
        if (this.selectedTile) {
            this.selectTile(this.selectedTile);
        } else {
            this.refreshHud();
        }
        this.refreshHoverFeedback();
    }

    private isContestedClaimBlocked(site: StrategicLocation): boolean {
        return site.id === this.scenario.objective.id && this.scenario.rivalAlive;
    }

    private configureCamera(worldWidth: number, worldHeight: number) {
        this.applyResponsiveViewport();
        const camera = this.cameras.main;
        const fitZoom = Math.min(
            camera.width / worldWidth,
            camera.height / worldHeight
        ) * 0.94;
        const boundsWidth = Math.max(
            worldWidth,
            Math.ceil(camera.width / this.minZoom)
        );
        const boundsHeight = Math.max(
            worldHeight,
            Math.ceil(camera.height / this.minZoom)
        );

        camera.setZoom(Phaser.Math.Clamp(fitZoom, this.minZoom, this.maxZoom));
        camera.setBounds(
            (worldWidth - boundsWidth) / 2,
            (worldHeight - boundsHeight) / 2,
            boundsWidth,
            boundsHeight
        );
        camera.centerOn(worldWidth / 2, worldHeight / 2);
        this.homeView = {
            zoom: camera.zoom,
            scrollX: camera.scrollX,
            scrollY: camera.scrollY
        };
        this.updateArmyMarkerScale();
    }

    private updateArmyMarkerScale() {
        if (!this.armyView) {
            return;
        }

        const scale = Phaser.Math.Clamp(
            1 / this.cameras.main.zoom,
            0.85,
            2.2
        );
        this.armyView.container.setScale(scale);
        this.rivalView.container.setScale(scale);
    }

    private handlePointerDown(pointer: Phaser.Input.Pointer) {
        if (!this.sys.isActive()) return;
        const ui = this.toUiPoint(pointer.x, pointer.y);
        if (
            pointer.button !== 0 ||
            this.hud.isPointerOverUi(ui.x, ui.y)
        ) {
            this.dragging = false;
            return;
        }

        this.dragging = true;
        this.dragMoved = false;
        this.dragX = pointer.x;
        this.dragY = pointer.y;
    }

    private handlePointerMove(pointer: Phaser.Input.Pointer) {
        if (this.dragging && pointer.isDown) {
            const deltaX = pointer.x - this.dragX;
            const deltaY = pointer.y - this.dragY;

            if (Math.abs(deltaX) > 2 || Math.abs(deltaY) > 2) {
                this.dragMoved = true;
            }

            const camera = this.cameras.main;

            camera.scrollX -= deltaX / camera.zoom;
            camera.scrollY -= deltaY / camera.zoom;

            this.dragX = pointer.x;
            this.dragY = pointer.y;
            this.clearHover();
            return;
        }

        if (pointer.isDown) {
            return;
        }

        this.updateHover(pointer);
    }

    private refreshHoverFeedback() {
        const pointer = this.input.activePointer;
        if (!pointer) return;
        const ui = this.toUiPoint(pointer.x, pointer.y);

        if (this.hud.isPointerOverUi(ui.x, ui.y)) {
            return;
        }

        this.hoveredTile = null;
        this.hoveredSettlement = null;
        this.updateHover(pointer);
    }

    private updateHover(pointer: Phaser.Input.Pointer) {
        if (!this.sys.isActive()) return;
        const ui = this.toUiPoint(pointer.x, pointer.y);
        if (this.hud.isPointerOverUi(ui.x, ui.y)) {
            this.clearHover();
            return;
        }

        const worldPoint = this.cameras.main.getWorldPoint(
            pointer.x,
            pointer.y
        );

        if (this.isPointOnArmyMarker(worldPoint.x, worldPoint.y)) {
            this.clearHover();
            const armyTile = this.hexGrid.get(
                this.army.position.col,
                this.army.position.row
            );

            if (armyTile) {
                this.overlays.drawHoverTile(armyTile, this.hexSize);
            }

            const status = describeArmyStatus(
                this.army,
                this.armyAnimating,
                this.nextStepCost()
            );
            this.hud.showTooltip(
                'Army I',
                `${this.army.remainingMovement.toFixed(1)} / ` +
                `${this.army.movementAllowance.toFixed(1)} MP · ${status.label}`,
                pointer.x,
                pointer.y
            );
            return;
        }

        const tile = this.findTileAt(worldPoint.x, worldPoint.y);

        if (!tile) {
            this.clearHover();
            return;
        }

        const visibility = this.visibilityState(tile);
        if (!visibilityPresentation(visibility).showLiveInformation) {
            this.hoveredTile = tile;
            this.hoveredSettlement = null;
            this.hoverRoutePreview = null;
            this.settlementRenderer.setHovered(null);
            this.overlays.clearHoverTile();
            this.overlays.clearHoverPath();
            const remembered = visibility === 'discovered' ? this.getSettlementAt(tile) : null;
            const knowledge = remembered ? this.chapter.siteKnowledge(remembered.id, visibility) : null;
            if (knowledge) {
                const { observation } = knowledge;
                this.hud.showTooltip(
                    knowledge.identity.name,
                    `Last seen in round ${observation.round} · ${observation.source}\n` +
                        `Controller then: ${charterFactionName(observation.controller)}`,
                    pointer.x, pointer.y
                );
                return;
            }
            this.hud.showTooltip(
                visibility === 'unknown'
                    ? 'Unexplored Territory'
                    : 'Charted Territory',
                `${formatCoordinates(tile.col, tile.row)}\n` +
                    (visibility === 'unknown'
                        ? 'No survey information is available.'
                        : 'Previously surveyed; no current intelligence.'),
                pointer.x,
                pointer.y
            );
            return;
        }

        if (this.scenario.rivalOccupies(tile)) {
            this.clearHover();
            const site = this.getSettlementAt(tile);
            const knowledge = site ? this.chapter.siteKnowledge(site.id, visibility) : null;
            this.hud.showTooltip(
                knowledge ? `High Ward · ${knowledge.identity.name}` : 'High Ward detachment',
                this.armySelected
                    ? 'Order Army I here to engage the rival.'
                    : 'Select Army I to engage the rival.',
                pointer.x, pointer.y
            );
            return;
        }

        const tileChanged = !this.hoveredTile ||
            this.hoveredTile.col !== tile.col ||
            this.hoveredTile.row !== tile.row;

        if (tileChanged) {
            this.hoveredTile = tile;
            this.hoveredSettlement = this.getSettlementAt(tile);
            this.settlementRenderer.setHovered(this.hoveredSettlement);
            this.overlays.drawHoverTile(tile, this.hexSize);
            this.updateHoverPath(tile);
        }

        const settlement = this.hoveredSettlement;
        const political = settlement ? this.chapter.siteKnowledge(settlement.id, visibility) : null;
        const title = political?.identity.name ?? tile.terrain;
        const detailParts = [
            `${tile.campaignZone} · ${formatCoordinates(tile.col, tile.row)}`,
            `Movement ${formatMovement(tile.movementCost)} · ` +
            `Defence ${formatDefence(tile.defenceModifier)}`
        ];

        if (settlement && political?.current) {
            detailParts.push(
                `${SETTLEMENT_META[settlement.settlementType].description}.`
            );
            detailParts.push(`Controller: ${charterFactionName(political.observation.controller)}`);
        } else if (!tile.traversable) {
            detailParts.push('Impassable to armies.');
        }

        this.hud.showTooltip(
            title,
            detailParts.join('\n'),
            pointer.x,
            pointer.y,
            this.tooltipRoute(this.hoverRoutePreview)
        );
    }

    private updateHoverPath(tile: MapTile) {
        if (
            !this.armySelected ||
            this.armyAnimating ||
            !visibilityPresentation(this.visibilityState(tile))
                .showRouteInformation ||
            (tile.col === this.army.position.col &&
                tile.row === this.army.position.row)
        ) {
            this.hoverRoutePreview = null;
            this.overlays.clearHoverPath();
            return;
        }

        const result = findHexPath(this.hexGrid, this.army.position, tile);

        if (result.status !== 'found') {
            this.hoverRoutePreview = { status: 'unreachable' };
            this.overlays.clearHoverPath();
            return;
        }

        if (result.route.some(routeTile =>
            !visibilityPresentation(this.visibilityState(routeTile))
                .showRouteInformation || this.scenario.rivalOccupies(routeTile)
        )) {
            this.hoverRoutePreview = null;
            this.overlays.clearHoverPath();
            return;
        }

        const tolerance = Number.EPSILON * 8;
        let affordableSteps = 0;
        let spent = 0;

        for (let index = 1; index < result.route.length; index++) {
            const cost = result.route[index].movementCost;

            if (
                cost === null ||
                spent + cost > this.army.remainingMovement + tolerance
            ) {
                break;
            }

            spent += cost;
            affordableSteps++;
        }

        this.hoverRoutePreview = {
            status: 'available',
            steps: result.stepCount,
            totalCost: result.totalMovementCost,
            affordableSteps,
            complete: affordableSteps === result.stepCount
        };
        this.overlays.drawHoverPath(
            result.route,
            this.hexSize,
            affordableSteps
        );
    }

    private tooltipRoute(
        preview: HudRoutePreview | null
    ): TooltipRoutePreview | undefined {
        if (!preview) {
            return undefined;
        }

        if (preview.status === 'unreachable') {
            return {
                headline: 'No path from Army I',
                status: 'UNREACHABLE',
                tone: 'unreachable'
            };
        }

        const stepLabel = preview.steps === 1 ? 'STEP' : 'STEPS';
        const headline = `${preview.steps} ${stepLabel} · ` +
            `${preview.totalCost.toFixed(2)} MP`;

        if (preview.complete) {
            return {
                headline,
                status: 'COMPLETES THIS TURN',
                tone: 'complete'
            };
        }

        if (preview.affordableSteps > 0) {
            return {
                headline,
                status: 'PARTIALLY AFFORDABLE · ' +
                    `${preview.affordableSteps} OF ${preview.steps} STEPS`,
                tone: 'partial'
            };
        }

        return {
            headline,
            status: 'NO STEP AFFORDABLE THIS TURN',
            tone: 'blocked'
        };
    }

    private clearHover() {
        this.hoveredTile = null;
        this.hoveredSettlement = null;
        this.hoverRoutePreview = null;
        this.overlays.clearHoverTile();
        this.overlays.clearHoverPath();
        this.settlementRenderer.setHovered(null);
        this.hud.hideTooltip();
    }

    private handlePointerUp(pointer: Phaser.Input.Pointer) {
        if (!this.sys.isActive() || !this.dragging) {
            return;
        }

        this.dragging = false;
        const ui = this.toUiPoint(pointer.x, pointer.y);

        if (
            this.dragMoved ||
            this.hud.isPointerOverUi(ui.x, ui.y)
        ) {
            return;
        }

        const worldPoint = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        if (this.isPointOnArmyMarker(worldPoint.x, worldPoint.y)) {
            this.selectArmy();
            return;
        }

        const tile = this.findTileAt(worldPoint.x, worldPoint.y);

        if (tile) {
            this.handleTileClick(tile);
        }
    }

    private handlePointerUpOutside() {
        this.dragging = false;
    }

    private isPointOnArmyMarker(x: number, y: number): boolean {
        if (!this.armyView) {
            return false;
        }

        const dx = x - this.armyView.container.x;
        const dy = y - this.armyView.container.y;
        const radius = 21 * this.armyView.container.scaleX;

        return dx * dx + dy * dy <= radius * radius;
    }

    private handleWheel(
        pointer: Phaser.Input.Pointer,
        _objects: Phaser.GameObjects.GameObject[],
        _deltaX: number,
        deltaY: number
    ) {
        if (!this.sys.isActive()) return;
        const ui = this.toUiPoint(pointer.x, pointer.y);
        if (this.hud.isPointerOverUi(ui.x, ui.y)) {
            return;
        }

        const camera = this.cameras.main;
        const localX = pointer.x - camera.x;
        const localY = pointer.y - camera.y;
        const halfWidth = camera.width / 2;
        const halfHeight = camera.height / 2;
        const worldX = camera.scrollX + halfWidth +
            (localX - halfWidth) / camera.zoom;
        const worldY = camera.scrollY + halfHeight +
            (localY - halfHeight) / camera.zoom;
        const zoom = Phaser.Math.Clamp(
            camera.zoom - deltaY * 0.001,
            this.minZoom,
            this.maxZoom
        );

        camera.panEffect.reset();
        camera.setZoom(zoom);
        camera.scrollX = worldX - halfWidth - (localX - halfWidth) / zoom;
        camera.scrollY = worldY - halfHeight - (localY - halfHeight) / zoom;
        this.updateArmyMarkerScale();
        this.clearHover();
    }

    private handleShutdown() {
        this.events.off('sleep', this.handleSleep, this);
        this.events.off('wake', this.handleWake, this);
        this.events.off('destroy', this.invalidateScene, this);
        this.scale.off('resize', this.handleResize, this);
        this.regionReturnButton?.remove();
        this.regionReturnButton = undefined;
        this.invalidateScene();
        this.armyAnimating = false;
        this.armySelected = false;
        this.selectedTile = null;
        this.selectedSettlement = null;
        this.hoveredTile = null;
        this.hoveredSettlement = null;
        this.hoverRoutePreview = null;
        this.homeView = null;
        this.dragging = false;
        this.dragMoved = false;
        this.endTurnKeyHeld = false;
        if (this.movementController) {
            this.movementController.reset();
        }
        this.roundLifecycle?.reset();

        this.hud?.destroy();
        this.overlays?.destroy();
        this.settlementRenderer?.destroy();
        this.regionDebug?.destroy();
        this.fogOfWar?.destroy();
        this.worldRoutes?.destroy();
        this.armyView?.destroy();
        this.rivalView?.destroy();
        if (this.uiCamera) {
            this.cameras.remove(this.uiCamera);
        }

        this.input.off('pointerdown', this.handlePointerDown, this);
        this.input.off('pointerup', this.handlePointerUp, this);
        this.input.off('pointerupoutside', this.handlePointerUpOutside, this);
        this.input.off('pointermove', this.handlePointerMove, this);
        this.input.off('wheel', this.handleWheel, this);
        this.input.keyboard?.off('keydown-ESC', this.handleEscape, this);
        this.input.keyboard?.off('keydown-T', this.handleEndTurnKeyDown, this);
        this.input.keyboard?.off('keyup-T', this.handleEndTurnKeyUp, this);
        this.input.keyboard?.off('keydown-R', this.handleRegionDebug, this);
    }

}
