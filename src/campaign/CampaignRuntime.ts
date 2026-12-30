import {
    bindCharterChapter,
    generateCharterWorld,
    type BoundCharter
} from '../world/CharterChapter.ts';
import { HexGrid, type HexCoordinate } from '../world/HexGrid.ts';
import { projectRegionalKnowledge, type RegionalKnowledge } from '../world/RegionalKnowledge.ts';
import { SettlementControlRegistry, type FactionId } from '../world/SettlementControl.ts';
import { SuppliesEconomy } from '../world/SuppliesEconomy.ts';
import { PlayerVisibility } from '../world/Visibility.ts';
import type { GeneratedWorld, GeographyVersion } from '../world/WorldGenerator.ts';
import { CampaignStore, type StorageLike } from './CampaignStore.ts';
import {
    executeProvisioning,
    type ProvisioningResult,
    type ProvisioningSource
} from './Provisioning.ts';
import { WorldSimulation, type WorldSimulationOptions } from './WorldSimulation.ts';
import {
    HOME_COORDINATE,
    HOME_SITE_ID,
    TALLYWOOD_SITE_ID,
    type CampaignAction,
    type Perspective,
    type RegionalSettlementState,
    type WorldState
} from './WorldState.ts';

function parseHexKey(key: string): HexCoordinate {
    const [col, row] = key.split(',').map(Number);
    return { col, row };
}

/**
 * Shared in-memory runtime bridging authoritative WorldState with derived
 * procedural geography, visibility, settlement control, and economy services.
 * All three scenes (Settlement, Region, Warfare) read and mutate through this
 * single runtime instance.
 */
export class CampaignRuntime {
    readonly store: CampaignStore;
    readonly world: GeneratedWorld;
    readonly grid: HexGrid<GeneratedWorld['tiles'][number]>;
    readonly boundChapter: BoundCharter;
    readonly visibility: PlayerVisibility;
    readonly settlementControl: SettlementControlRegistry;
    readonly economy: SuppliesEconomy;
    readonly simulation: WorldSimulation;

    constructor(store: CampaignStore, simulationOptions?: Omit<WorldSimulationOptions, 'onSettled'>) {
        this.store = store;
        this.world = generateCharterWorld(this.state.world.geographyVersion);
        this.grid = new HexGrid(this.world.width, this.world.height, this.world.tiles);
        this.boundChapter = bindCharterChapter(this.world);
        this.visibility = new PlayerVisibility('player', this.world);
        this.settlementControl = new SettlementControlRegistry(this.world.locations);
        this.economy = new SuppliesEconomy(this.world.locations, {
            initialPlayerSupplies: this.state.economy.supplies
        });
        this.simulation = new WorldSimulation(this.store, {
            ...simulationOptions,
            onSettled: () => this.syncDerivedFromState()
        });
        this.syncDerivedFromState();
    }

    static fromStorage(
        storage: StorageLike,
        key?: string,
        simulationOptions?: Omit<WorldSimulationOptions, 'onSettled'>
    ): CampaignRuntime {
        return new CampaignRuntime(new CampaignStore(storage, key), simulationOptions);
    }

    static startFreshWorld(
        storage: StorageLike,
        key?: string,
        simulationOptions?: Omit<WorldSimulationOptions, 'onSettled'>
    ): CampaignRuntime {
        return new CampaignRuntime(CampaignStore.createFreshWorld(storage, key), simulationOptions);
    }

    get state(): WorldState {
        return this.store.state;
    }

    /**
     * Rebuilds transient derived visibility, settlement control, and economy
     * balances from authoritative persisted WorldState.
     */
    syncDerivedFromState(): void {
        const coords = this.state.knowledge.discoveredHexes.map(parseHexKey);
        if (coords.length > 0) {
            this.visibility.applyObservation(coords);
        }
        const siteIds = this.world.locations
            .filter(loc => this.visibility.isDiscovered(loc))
            .map(loc => loc.id);
        if (siteIds.length > 0) {
            this.visibility.recordSettlementIds(siteIds);
        }
        for (const loc of this.world.locations) {
            const record = this.state.settlements[loc.id];
            this.settlementControl.restoreController(loc.id, record?.controller ?? null);
        }
        this.economy.setSupplies(this.state.economy.supplies, 'player');
    }

    setPerspective(perspective: Perspective): void {
        if (this.state.campaign.activePerspective === perspective) return;
        this.store.commit(s => {
            s.campaign.activePerspective = perspective;
        });
    }

    recordDiscoveredHexes(coordinates: readonly HexCoordinate[]): void {
        if (coordinates.length === 0) return;
        const existing = new Set(this.state.knowledge.discoveredHexes);
        const addedHexes: string[] = [];
        for (const coord of coordinates) {
            if (coord.col < 0 || coord.col >= this.world.width || coord.row < 0 || coord.row >= this.world.height) {
                continue;
            }
            const key = `${coord.col},${coord.row}`;
            if (!existing.has(key)) {
                existing.add(key);
                addedHexes.push(key);
            }
        }
        if (addedHexes.length === 0) return;

        this.store.commit(s => {
            for (const key of addedHexes) {
                s.knowledge.discoveredHexes.push(key);
            }
            for (const loc of this.world.locations) {
                const key = `${loc.col},${loc.row}`;
                if (existing.has(key) && !s.knowledge.discoveredSites.includes(loc.id)) {
                    s.knowledge.discoveredSites.push(loc.id);
                    if (!s.settlements[loc.id]) {
                        s.settlements[loc.id] = {
                            siteId: loc.id,
                            controller: null,
                            developmentLevel: 0,
                            relation: 'neutral',
                            agreements: [],
                            deliveredMeals: 0
                        };
                    } else if (s.settlements[loc.id].relation === 'unknown') {
                        s.settlements[loc.id].relation = 'neutral';
                    }
                }
            }
        });
        this.syncDerivedFromState();
    }

    /** Records a settlement controller change from regional/warfare actions. */
    recordSettlementControl(siteId: string, controller: FactionId | null): void {
        this.store.commit(s => {
            const current: RegionalSettlementState = s.settlements[siteId] ?? {
                siteId,
                controller: null,
                developmentLevel: 0,
                relation: 'neutral',
                agreements: [],
                deliveredMeals: 0
            };
            current.controller = controller;
            if (controller === 'player' && current.relation === 'unknown') {
                current.relation = 'allied';
            }
            s.settlements[siteId] = current;
        });
        this.settlementControl.restoreController(siteId, controller);
    }

    /** Packs Alder Clearing surplus into regional Supplies atomically. */
    packRegionalSupplies(
        source: ProvisioningSource,
        transactionId?: string
    ): ProvisioningResult {
        const result = executeProvisioning(this.store, { source, transactionId });
        if (result.status === 'provisioned') {
            this.syncDerivedFromState();
        }
        return result;
    }

    /** Records warfare campaign actions atomically into WorldState.warfare. */
    appendWarfareActions(...actions: CampaignAction[]): void {
        if (actions.length === 0) return;
        this.store.commit(s => {
            s.warfare.actions.push(...actions);
        });
    }

    syncWarfareEconomyAndRound(regionalRound: number, supplies: number, lastSuppliesEarned: number | null): void {
        this.store.commit(s => {
            s.clock.regionalRound = Math.max(1, regionalRound);
            s.economy.supplies = Math.max(0, supplies);
            s.economy.lastSuppliesEarned = lastSuppliesEarned;
        });
        this.economy.setSupplies(this.state.economy.supplies, 'player');
    }

    startNextWarfareExpedition(): void {
        this.store.commit(s => {
            const battle = s.warfare.actions.find(a => a.kind === 'battle');
            if (!battle) {
                throw new Error('The current encounter is unresolved.');
            }
            s.warfare.previousExpeditions.push([...s.warfare.actions]);
            s.warfare.actions = [];
            s.warfare.geographyVersion = 2;
        });
    }

    get warfareGeographyVersion(): GeographyVersion {
        return this.state.warfare.geographyVersion;
    }

    get warfareExpedition(): number {
        return this.state.warfare.previousExpeditions.length + 1;
    }

    getRegionalKnowledgeForHex(coord: HexCoordinate): RegionalKnowledge | null {
        const tile = this.grid.get(coord.col, coord.row);
        if (!tile || !tile.geographicRegionId) return null;
        const identity = this.world.regionalIdentities.find(r => r.regionId === tile.geographicRegionId);
        if (!identity) return null;
        return projectRegionalKnowledge({
            regionId: identity.regionId,
            regionTiles: this.world.tiles,
            allTiles: this.world.tiles,
            visibility: this.visibility,
            completeIdentity: identity
        });
    }

    getHomeRegionalSummary() {
        const knowledge = this.getRegionalKnowledgeForHex(HOME_COORDINATE);
        const tallywood = this.boundChapter.preparation;
        const tallywoodKnown = this.visibility.isDiscovered(tallywood);
        return {
            homeSiteId: HOME_SITE_ID,
            homeCoordinate: HOME_COORDINATE,
            knowledge,
            neighbour: tallywoodKnown ? this.boundChapter.identities.get(tallywood.id) ?? null : null,
            neighbourSite: tallywoodKnown ? tallywood : null,
            neighbourState: this.state.settlements[TALLYWOOD_SITE_ID] ?? null
        };
    }
}
