import * as Phaser from 'phaser';
import { Scene } from 'phaser';
import type { CampaignRuntime } from '../../campaign/CampaignRuntime.ts';
import { HOME_COORDINATE } from '../../campaign/WorldState.ts';
import { SettlementSession } from '../../founding/SettlementSession.ts';
import { HexGrid } from '../../world/HexGrid.ts';
import type { StrategicLocation } from '../../world/StrategicLocations.ts';
import type { WorldTile } from '../../world/WorldGenerator.ts';
import { FogOfWarRenderer } from '../presentation/FogOfWarRenderer.ts';
import { MapOverlays } from '../presentation/MapOverlays.ts';
import { SettlementRenderer } from '../presentation/SettlementRenderer.ts';
import { paintTerrain } from '../presentation/TerrainScenery.ts';
import { WorldRoutes } from '../presentation/WorldRoutes.ts';
import { RegionHud } from '../ui/RegionHud.ts';

interface RegionTile extends WorldTile {
    x: number;
    y: number;
}

/**
 * Live regional perspective over the shared GeneratedWorld and WorldState.
 * Replaces the 7-hex SVG with the real Frontier Geography v2 hex map, fog of
 * war, discovered settlements, and routes.
 */
export class RegionScene extends Scene {
    private readonly runtime: CampaignRuntime;
    private readonly session: SettlementSession;
    private readonly hexSize = 30;
    private readonly originX = 80;
    private readonly originY = 80;
    private readonly minZoom = 0.45;
    private readonly maxZoom = 2.2;

    private readonly tiles: RegionTile[] = [];
    private readonly locationsByCoordinate = new Map<number, StrategicLocation>();
    private hexGrid!: HexGrid<RegionTile>;
    private fogOfWar!: FogOfWarRenderer;
    private worldRoutes!: WorldRoutes;
    private settlementRenderer!: SettlementRenderer;
    private overlays!: MapOverlays;
    private homeMarker!: Phaser.GameObjects.Graphics;
    private routeOverlay!: Phaser.GameObjects.Graphics;
    private mapLabels!: Phaser.GameObjects.Container;
    private hud!: RegionHud;
    private unsubscribeSimulation?: () => void;

    private dragging = false;
    private dragMoved = false;
    private dragX = 0;
    private dragY = 0;

    constructor(runtime: CampaignRuntime) {
        super('Region');
        this.runtime = runtime;
        this.session = new SettlementSession(runtime);
    }

    private get terrainTextureKey(): string {
        return `parallax-relief-${this.runtime.world.seed}-geo${this.runtime.world.geographyVersion}`;
    }

    create() {
        const world = this.runtime.world;
        const horizontalSpacing = this.hexSize * 1.5;
        const verticalSpacing = Math.sqrt(3) * this.hexSize;

        this.tiles.length = 0;
        for (const worldTile of world.tiles) {
            const x = this.originX + worldTile.col * horizontalSpacing;
            const y = this.originY +
                worldTile.row * verticalSpacing +
                (worldTile.col % 2) * verticalSpacing / 2;
            this.tiles.push({ ...worldTile, x, y });
        }

        this.hexGrid = new HexGrid(world.width, world.height, this.tiles);
        this.locationsByCoordinate.clear();
        for (const location of world.locations) {
            this.locationsByCoordinate.set(this.tileKey(location.col, location.row), location);
        }

        const worldWidth = Math.ceil(this.originX * 2 + (world.width - 1) * horizontalSpacing + this.hexSize);
        const worldHeight = Math.ceil(this.originY * 2 + (world.height - 1) * verticalSpacing + verticalSpacing / 2 + this.hexSize);

        if (!this.textures.exists(this.terrainTextureKey)) {
            const texture = this.textures.createCanvas(this.terrainTextureKey, worldWidth, worldHeight);
            if (!texture) throw new Error(`Unable to allocate region terrain texture "${this.terrainTextureKey}".`);
            const settlementTileSet = new Set(
                world.locations
                    .map(loc => this.hexGrid.get(loc.col, loc.row))
                    .filter((t): t is RegionTile => t !== undefined)
            );
            paintTerrain(
                texture.getContext(),
                worldWidth,
                worldHeight,
                this.tiles,
                this.hexSize,
                String(world.seed),
                settlementTileSet
            );
            texture.refresh();
        }

        this.cameras.main.setBackgroundColor('#0b1719');
        this.add.image(worldWidth / 2, worldHeight / 2, this.terrainTextureKey).setDepth(0);

        this.overlays = new MapOverlays(this);
        this.worldRoutes = new WorldRoutes(
            this,
            this.tiles,
            this.hexGrid,
            world.locations,
            worldWidth,
            worldHeight,
            'parallax-region-routes'
        );
        this.settlementRenderer = new SettlementRenderer(
            this,
            this.hexSize,
            (col, row) => this.hexGrid.get(col, row),
            id => this.runtime.state.settlements[id]?.developmentLevel ?? 0,
            ''
        );
        this.settlementRenderer.render(world.locations);
        this.fogOfWar = new FogOfWarRenderer(
            this,
            this.tiles,
            this.hexSize,
            worldWidth,
            worldHeight,
            'parallax-region-fog'
        );
        this.homeMarker = this.add.graphics().setDepth(24);
        this.routeOverlay = this.add.graphics().setDepth(23);
        this.mapLabels = this.add.container(0, 0).setDepth(25);
        this.drawHomeMarker();

        this.hud = new RegionHud(this.runtime, this.session, {
            onReturnToSettlement: () => this.returnToSettlement(),
            onCenterHome: () => this.centerOnHome(true),
            onChanged: () => this.syncFromRuntime()
        });

        this.configureCamera(worldWidth, worldHeight);
        this.syncFromRuntime();
        const sim = this.runtime.simulation;
        this.hud.setTimeOfDay(sim.clock.phase, sim.clock.progress);
        this.unsubscribeSimulation?.();
        this.unsubscribeSimulation = sim.subscribe(event => {
            if (!this.sys?.isActive()) return;
            if (event.kind === 'time-changed') {
                this.hud.setTimeOfDay(event.phase, event.progress);
                return;
            }
            if (event.kind === 'day-settled') {
                this.syncFromRuntime();
                this.hud.setTimeOfDay(sim.clock.phase, sim.clock.progress);
                this.hud.toast(event.summary);
            }
        });

        this.scale.on('resize', this.handleResize, this);
        this.input.on('pointerdown', this.handlePointerDown, this);
        this.input.on('pointermove', this.handlePointerMove, this);
        this.input.on('pointerup', this.handlePointerUp, this);
        this.input.on('pointerupoutside', this.handlePointerUpOutside, this);
        this.input.on('wheel', this.handleWheel, this);
        this.input.keyboard?.on('keydown-ESC', this.returnToSettlement, this);
        this.input.keyboard?.on('keydown-R', this.returnToSettlement, this);
        this.events.on('sleep', this.handleSleep, this);
        this.events.on('wake', this.handleWake, this);
        this.events.once('shutdown', this.handleShutdown, this);
        this.events.once('destroy', this.handleShutdown, this);
    }

    private handleSleep() {
        this.dragging = false;
        this.dragMoved = false;
        this.hud?.hide();
    }

    private handleWake() {
        this.handleResize();
        this.syncFromRuntime();
        const sim = this.runtime.simulation;
        this.hud?.show();
        this.hud?.setTimeOfDay(sim.clock.phase, sim.clock.progress);
    }

    private syncFromRuntime() {
        this.runtime.syncDerivedFromState();
        const getState = (coord: { col: number; row: number }) =>
            this.runtime.visibility.getState(coord);

        this.fogOfWar.render(this.tiles, getState);
        this.worldRoutes.render(this.tiles, getState);

        const discoveredLocations = this.runtime.world.locations.filter(loc =>
            this.runtime.visibility.isDiscovered(loc)
        );
        this.settlementRenderer.render(discoveredLocations);
        this.settlementRenderer.setControl(this.buildControllerMap());
        this.drawHomeMarker();
        this.drawSurveyedRoutes();
        this.drawMapLabels(discoveredLocations);
        this.hud?.refresh();
    }

    private drawSurveyedRoutes() {
        this.routeOverlay.clear();
        for (const route of this.runtime.state.routes) {
            if (route.path.length < 2) continue;
            const color = route.status === 'active' ? 0x78b7a4 : 0xd0b479;
            this.routeOverlay.lineStyle(3.2, 0x0b1719, 0.65);
            for (let i = 1; i < route.path.length; i++) {
                const a = this.hexGrid.get(route.path[i - 1].col, route.path[i - 1].row);
                const b = this.hexGrid.get(route.path[i].col, route.path[i].row);
                if (a && b) this.routeOverlay.lineBetween(a.x, a.y, b.x, b.y);
            }
            this.routeOverlay.lineStyle(1.8, color, 0.92);
            for (let i = 1; i < route.path.length; i++) {
                const a = this.hexGrid.get(route.path[i - 1].col, route.path[i - 1].row);
                const b = this.hexGrid.get(route.path[i].col, route.path[i].row);
                if (a && b) this.routeOverlay.lineBetween(a.x, a.y, b.x, b.y);
            }
        }
    }

    private drawMapLabels(discoveredLocations: readonly StrategicLocation[]) {
        this.mapLabels.removeAll(true);
        const addLabel = (x: number, y: number, text: string, accent = false) => {
            const label = this.add.text(x, y, text, {
                fontFamily: 'Georgia, serif',
                fontSize: accent ? '12px' : '11px',
                color: accent ? '#f3ead2' : '#d8d4ba',
                backgroundColor: '#122528e6',
                padding: { x: 6, y: 2 }
            }).setOrigin(0.5, 1);
            this.mapLabels.add(label);
        };
        const homeTile = this.hexGrid.get(HOME_COORDINATE.col, HOME_COORDINATE.row);
        if (homeTile) {
            addLabel(homeTile.x, homeTile.y - 18, 'Alder Clearing', true);
        }
        for (const loc of discoveredLocations) {
            const tile = this.hexGrid.get(loc.col, loc.row);
            if (!tile) continue;
            const identity = this.runtime.boundChapter.identities.get(loc.id);
            const name = identity?.name ?? loc.settlementType;
            addLabel(tile.x, tile.y - 26, name, false);
        }
    }

    private buildControllerMap(): ReadonlyMap<string, 'player' | 'eastern' | null> {
        const map = new Map<string, 'player' | 'eastern' | null>();
        for (const [siteId, record] of Object.entries(this.runtime.state.settlements)) {
            map.set(siteId, record.controller);
        }
        return map;
    }

    private drawHomeMarker() {
        this.homeMarker.clear();
        const homeTile = this.hexGrid.get(HOME_COORDINATE.col, HOME_COORDINATE.row);
        if (!homeTile) return;
        this.homeMarker.lineStyle(2.2, 0xd0b479, 0.95);
        this.homeMarker.strokeCircle(homeTile.x, homeTile.y, 13);
        this.homeMarker.fillStyle(0x78b7a4, 0.92);
        this.homeMarker.fillCircle(homeTile.x, homeTile.y, 5);
    }

    private returnToSettlement() {
        if (!this.sys.isActive()) return;
        this.runtime.setPerspective('settlement');
        this.scene.sleep('Region');
        if (this.scene.isSleeping('Settlement')) {
            this.scene.wake('Settlement');
        } else {
            this.scene.launch('Settlement');
        }
    }

    private configureCamera(worldWidth: number, worldHeight: number) {
        const camera = this.cameras.main;
        camera.setViewport(0, 0, this.scale.width, this.scale.height);
        camera.setBounds(-200, -200, worldWidth + 400, worldHeight + 400);
        camera.setZoom(1.15);
        this.centerOnHome(false);
    }

    private handleResize() {
        if (!this.cameras?.main) return;
        this.cameras.main.setViewport(0, 0, this.scale.width, this.scale.height);
    }

    private centerOnHome(animate: boolean) {
        const tile = this.hexGrid.get(HOME_COORDINATE.col, HOME_COORDINATE.row);
        if (!tile) return;
        if (animate) {
            this.cameras.main.pan(tile.x, tile.y, 280, 'Sine.easeInOut');
        } else {
            this.cameras.main.centerOn(tile.x, tile.y);
        }
    }

    private handlePointerDown(pointer: Phaser.Input.Pointer) {
        if (!this.sys.isActive() || pointer.button !== 0) return;
        if (pointer.event.target !== this.game.canvas) return;
        this.dragging = true;
        this.dragMoved = false;
        this.dragX = pointer.x;
        this.dragY = pointer.y;
    }

    private handlePointerMove(pointer: Phaser.Input.Pointer) {
        if (!this.sys.isActive() || !this.dragging || !pointer.isDown) return;
        const dx = pointer.x - this.dragX;
        const dy = pointer.y - this.dragY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) this.dragMoved = true;
        const camera = this.cameras.main;
        camera.scrollX -= dx / camera.zoom;
        camera.scrollY -= dy / camera.zoom;
        this.dragX = pointer.x;
        this.dragY = pointer.y;
    }

    private handlePointerUp(pointer: Phaser.Input.Pointer) {
        if (!this.sys.isActive() || !this.dragging) return;
        this.dragging = false;
        if (this.dragMoved) return;

        const worldPoint = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const tile = this.findTileAt(worldPoint.x, worldPoint.y);
        if (!tile || !this.runtime.visibility.isDiscovered(tile)) {
            this.overlays.clearSelection();
            this.hud.setSelection(null);
            return;
        }

        const settlement = this.locationsByCoordinate.get(this.tileKey(tile.col, tile.row)) ?? null;
        this.overlays.drawSelection(tile, this.hexSize, settlement !== null);
        this.settlementRenderer.setSelection(settlement);
        this.hud.setSelection({
            tile,
            settlement,
            regionalKnowledge: this.runtime.getRegionalKnowledgeForHex(tile)
        });
    }

    private handlePointerUpOutside() {
        this.dragging = false;
    }

    private handleWheel(
        pointer: Phaser.Input.Pointer,
        _objects: Phaser.GameObjects.GameObject[],
        _deltaX: number,
        deltaY: number
    ) {
        if (!this.sys.isActive()) return;
        if (pointer.event.target !== this.game.canvas) return;
        const camera = this.cameras.main;
        const halfWidth = camera.width / 2;
        const halfHeight = camera.height / 2;
        const worldX = camera.scrollX + halfWidth + (pointer.x - halfWidth) / camera.zoom;
        const worldY = camera.scrollY + halfHeight + (pointer.y - halfHeight) / camera.zoom;
        const zoom = Phaser.Math.Clamp(camera.zoom - deltaY * 0.001, this.minZoom, this.maxZoom);
        camera.setZoom(zoom);
        camera.scrollX = worldX - halfWidth - (pointer.x - halfWidth) / zoom;
        camera.scrollY = worldY - halfHeight - (pointer.y - halfHeight) / zoom;
    }

    private tileKey(col: number, row: number): number {
        return col * this.runtime.world.height + row;
    }

    private findTileAt(x: number, y: number): RegionTile | undefined {
        const horizontalSpacing = this.hexSize * 1.5;
        const verticalSpacing = Math.sqrt(3) * this.hexSize;
        const estimatedCol = Math.round((x - this.originX) / horizontalSpacing);
        for (let col = estimatedCol - 1; col <= estimatedCol + 1; col++) {
            if (col < 0 || col >= this.runtime.world.width) continue;
            const columnOriginY = this.originY + (col % 2) * verticalSpacing / 2;
            const estimatedRow = Math.round((y - columnOriginY) / verticalSpacing);
            for (let row = estimatedRow - 1; row <= estimatedRow + 1; row++) {
                const tile = this.hexGrid.get(col, row);
                if (tile && this.containsHex(x - tile.x, y - tile.y, this.hexSize)) {
                    return tile;
                }
            }
        }
        return undefined;
    }

    private containsHex(x: number, y: number, radius: number): boolean {
        const ax = Math.abs(x);
        const ay = Math.abs(y);
        return ax <= radius && ay <= Math.sqrt(3) * radius / 2 && Math.sqrt(3) * ax + ay <= Math.sqrt(3) * radius;
    }

    private handleShutdown() {
        this.unsubscribeSimulation?.();
        this.unsubscribeSimulation = undefined;
        this.events.off('sleep', this.handleSleep, this);
        this.events.off('wake', this.handleWake, this);
        this.events.off('destroy', this.handleShutdown, this);
        this.scale.off('resize', this.handleResize, this);
        this.input.off('pointerdown', this.handlePointerDown, this);
        this.input.off('pointermove', this.handlePointerMove, this);
        this.input.off('pointerup', this.handlePointerUp, this);
        this.input.off('pointerupoutside', this.handlePointerUpOutside, this);
        this.input.off('wheel', this.handleWheel, this);
        this.input.keyboard?.off('keydown-ESC', this.returnToSettlement, this);
        this.input.keyboard?.off('keydown-R', this.returnToSettlement, this);
        this.hud?.destroy();
        this.overlays?.destroy();
        this.worldRoutes?.destroy();
        this.settlementRenderer?.destroy();
        this.fogOfWar?.destroy();
        this.homeMarker?.destroy();
        this.routeOverlay?.destroy();
        this.mapLabels?.destroy();
    }
}
