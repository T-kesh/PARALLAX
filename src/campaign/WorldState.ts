import {
    AWAKENING_START,
    DEFINITIONS,
    occupancy,
    placementProblem,
    walkable,
    type Building,
    type Point
} from '../founding/Clearing.ts';
import {
    createInitialConstructionIntroState,
    isValidConstructionIntroState,
    type ConstructionIntroState
} from '../founding/ConstructionIntro.ts';
import {
    createInitialOpeningState,
    isValidOpeningState,
    type OpeningState
} from '../founding/Opening.ts';
import type { HexCoordinate } from '../world/HexGrid.ts';
import type { FactionId } from '../world/SettlementControl.ts';
import type { UnitTypeId } from '../world/UnitArchetypes.ts';
import type { GeographyVersion } from '../world/WorldGenerator.ts';

export const CAMPAIGN_SCHEMA_VERSION = 2;
export const HOME_SITE_ID = 'settlement-13-14';
export const HOME_COORDINATE: Readonly<HexCoordinate> = Object.freeze({ col: 13, row: 14 });
export const HOME_SITE_KEY = 'charter-v2:13,14';
export const TALLYWOOD_SITE_ID = 'settlement-12-14';
export const ESCORT_SURVEY_HEXES: readonly string[] = Object.freeze([
    '13,14', '13,13', '12,13', '12,14', '12,15', '13,15', '14,14'
]);

export type Perspective = 'settlement' | 'region' | 'warfare';
export type SettlementRelation = 'unknown' | 'neutral' | 'agreement' | 'allied' | 'hostile';

export type CampaignAction =
    | { kind: 'step' | 'contact'; col: number; row: number }
    | { kind: 'round' | 'claim' }
    | { kind: 'recruit'; unit: UnitTypeId }
    | { kind: 'battle'; outcome: number };

export interface ResidentRecord {
    id: string;
    job: string;
}

export interface WorldIdentity {
    seed: string;
    width: number;
    height: number;
    geographyVersion: GeographyVersion;
    homeSiteId: string;
    homeCoordinate: HexCoordinate;
}

export interface CampaignMeta {
    id: string;
    chapter: 1 | 2 | 3 | 4 | 5;
    activePerspective: Perspective;
    milestones: Record<string, number>;
}

export interface CampaignClock {
    settlementShift: number;
    regionalRound: number;
    dayElapsedMs: number;
}

export interface HomeSettlementState {
    site: string;
    layout: number;
    timber: number;
    meals: number;
    nextId: number;
    buildings: Building[];
    residents: ResidentRecord[];
    leader: Point;
    welcomed: boolean;
    invite: boolean;
    agreement: boolean;
    delivered: number;
    completedShift: number | null;
    opening: OpeningState;
    construction: ConstructionIntroState;
}

export interface RegionalSettlementState {
    siteId: string;
    controller: FactionId | null;
    developmentLevel: number;
    relation: SettlementRelation;
    agreements: string[];
    deliveredMeals: number;
}

export interface ProvisioningTransaction {
    readonly id: string;
    readonly shift: number;
    readonly round: number;
    readonly mealsSpent: number;
    readonly timberSpent: number;
    readonly suppliesGained: number;
    readonly source: 'wagon' | 'region';
}

export interface EconomyState {
    supplies: number;
    lastSuppliesEarned: number | null;
    ledger: ProvisioningTransaction[];
}

export interface KnowledgeState {
    discoveredHexes: string[];
    discoveredSites: string[];
}

export interface RouteRecord {
    id: string;
    fromSiteId: string;
    toSiteId: string;
    kind: 'escort' | 'trade' | 'supply';
    status: 'surveyed' | 'active' | 'blocked';
    path: HexCoordinate[];
}

export interface WarfareState {
    geographyVersion: GeographyVersion;
    actions: CampaignAction[];
    previousExpeditions: CampaignAction[][];
}

export interface WorldState {
    schemaVersion: 2;
    world: WorldIdentity;
    campaign: CampaignMeta;
    clock: CampaignClock;
    homeSettlement: HomeSettlementState;
    settlements: Record<string, RegionalSettlementState>;
    economy: EconomyState;
    knowledge: KnowledgeState;
    routes: RouteRecord[];
    warfare: WarfareState;
}

function initialBuilding(id: string, kind: Building['kind'], p: Point): Building {
    return {
        id,
        kind,
        x: p.x,
        y: p.y,
        turned: false,
        level: kind === 'fire' || kind === 'wagon' ? 1 : 0,
        work: 0,
        reserved: DEFINITIONS[kind].cost,
        helped: false
    };
}

export function createInitialWorldState(): WorldState {
    return {
        schemaVersion: CAMPAIGN_SCHEMA_VERSION,
        world: {
            seed: 'parallax-alpha-002',
            width: 30,
            height: 24,
            geographyVersion: 2,
            homeSiteId: HOME_SITE_ID,
            homeCoordinate: { ...HOME_COORDINATE }
        },
        campaign: {
            id: 'living-frontier',
            chapter: 1,
            activePerspective: 'settlement',
            milestones: {}
        },
        clock: {
            settlementShift: 1,
            regionalRound: 1,
            dayElapsedMs: 0
        },
        homeSettlement: {
            site: HOME_SITE_KEY,
            layout: 1,
            timber: 9,
            meals: 15,
            nextId: 1,
            buildings: [
                initialBuilding('wagon', 'wagon', { x: 9, y: 8 }),
                initialBuilding('fire', 'fire', { x: 14, y: 10 })
            ],
            residents: [
                { id: 'mara', job: 'stores' },
                { id: 'oren', job: 'deadwood' },
                { id: 'nell', job: 'forage' },
                { id: 'ives', job: 'forage' }
            ],
            leader: { ...AWAKENING_START },
            welcomed: false,
            invite: false,
            agreement: false,
            delivered: 0,
            completedShift: null,
            opening: createInitialOpeningState(),
            construction: createInitialConstructionIntroState()
        },
        settlements: {
            [HOME_SITE_ID]: {
                siteId: HOME_SITE_ID,
                controller: 'player',
                developmentLevel: 0,
                relation: 'allied',
                agreements: [],
                deliveredMeals: 0
            },
            [TALLYWOOD_SITE_ID]: {
                siteId: TALLYWOOD_SITE_ID,
                controller: null,
                developmentLevel: 0,
                relation: 'unknown',
                agreements: [],
                deliveredMeals: 0
            }
        },
        economy: {
            supplies: 0,
            lastSuppliesEarned: null,
            ledger: []
        },
        knowledge: {
            discoveredHexes: [ESCORT_SURVEY_HEXES[0]],
            discoveredSites: [HOME_SITE_ID]
        },
        routes: [],
        warfare: {
            geographyVersion: 2,
            actions: [],
            previousExpeditions: []
        }
    };
}

function isNonNegativeInt(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isHexKeyString(value: unknown, width: number, height: number): value is string {
    if (typeof value !== 'string') return false;
    const match = /^(\d+),(\d+)$/.exec(value);
    if (!match) return false;
    const col = Number(match[1]);
    const row = Number(match[2]);
    return col >= 0 && col < width && row >= 0 && row < height;
}

export function isValidCampaignAction(
    action: unknown,
    width = 30,
    height = 24
): action is CampaignAction {
    if (!action || typeof action !== 'object') return false;
    const a = action as Record<string, unknown>;
    switch (a.kind) {
        case 'round':
        case 'claim':
            return true;
        case 'step':
        case 'contact':
            return Number.isInteger(a.col) && (a.col as number) >= 0 && (a.col as number) < width &&
                Number.isInteger(a.row) && (a.row as number) >= 0 && (a.row as number) < height;
        case 'recruit':
            return a.unit === 'spear-infantry' || a.unit === 'archer' || a.unit === 'cavalry';
        case 'battle':
            return Number.isInteger(a.outcome) && (a.outcome as number) >= 0 && (a.outcome as number) <= 3;
        default:
            return false;
    }
}

export function isValidActionJournal(
    actions: unknown,
    width = 30,
    height = 24
): actions is CampaignAction[] {
    if (!Array.isArray(actions)) return false;
    let battles = 0;
    for (const action of actions) {
        if (!isValidCampaignAction(action, width, height)) return false;
        if (action.kind === 'battle') battles++;
    }
    return battles <= 1;
}

/**
 * Structural invariant validation for WorldState. Unlike rigid v1 checks,
 * this validates types, bounds, building footprints, and referential integrity
 * without hardcoding fixed resident counts or fixed survey lengths.
 */
export function validateWorldState(state: unknown): asserts state is WorldState {
    const fail = (reason: string): never => {
        throw new Error(`Invalid campaign state: ${reason}`);
    };

    if (!state || typeof state !== 'object') fail('root must be an object.');
    const s = state as WorldState;

    if (s.schemaVersion !== CAMPAIGN_SCHEMA_VERSION) fail('unsupported schemaVersion.');

    if (!s.world || typeof s.world !== 'object') fail('missing world identity.');
    if (typeof s.world.seed !== 'string' || !s.world.seed.trim()) fail('invalid world seed.');
    if (!Number.isInteger(s.world.width) || s.world.width < 10) fail('invalid world width.');
    if (!Number.isInteger(s.world.height) || s.world.height < 10) fail('invalid world height.');
    if (s.world.geographyVersion !== 1 && s.world.geographyVersion !== 2) {
        fail('invalid geographyVersion.');
    }
    if (typeof s.world.homeSiteId !== 'string' || !s.world.homeSiteId.trim()) {
        fail('invalid homeSiteId.');
    }
    if (
        !s.world.homeCoordinate ||
        !Number.isInteger(s.world.homeCoordinate.col) ||
        !Number.isInteger(s.world.homeCoordinate.row)
    ) {
        fail('invalid homeCoordinate.');
    }

    if (!s.campaign || typeof s.campaign !== 'object') fail('missing campaign metadata.');
    if (typeof s.campaign.id !== 'string' || !s.campaign.id.trim()) fail('invalid campaign id.');
    if (![1, 2, 3, 4, 5].includes(s.campaign.chapter)) fail('invalid chapter.');
    if (!['settlement', 'region', 'warfare'].includes(s.campaign.activePerspective)) {
        fail('invalid activePerspective.');
    }
    if (!s.campaign.milestones || typeof s.campaign.milestones !== 'object' || Array.isArray(s.campaign.milestones)) {
        fail('invalid milestones.');
    }

    if (!s.clock || !isNonNegativeInt(s.clock.settlementShift) || s.clock.settlementShift < 1) {
        fail('invalid settlementShift.');
    }
    if (!isNonNegativeInt(s.clock.regionalRound) || s.clock.regionalRound < 1) {
        fail('invalid regionalRound.');
    }
    if (!isNonNegativeInt(s.clock.dayElapsedMs)) {
        fail('invalid dayElapsedMs.');
    }

    const h = s.homeSettlement;
    if (!h || typeof h !== 'object') fail('missing homeSettlement.');
    if (h.layout !== 1) fail('unsupported homeSettlement layout.');
    if (!isNonNegativeInt(h.timber) || !isNonNegativeInt(h.meals) || !isNonNegativeInt(h.nextId) || h.nextId < 1) {
        fail('invalid homeSettlement counts.');
    }
    if (!isNonNegativeInt(h.delivered)) fail('invalid delivered count.');
    if (
        typeof h.welcomed !== 'boolean' ||
        typeof h.invite !== 'boolean' ||
        typeof h.agreement !== 'boolean'
    ) {
        fail('invalid homeSettlement flags.');
    }
    if (h.completedShift !== null && (!isNonNegativeInt(h.completedShift) || h.completedShift < 1)) {
        fail('invalid completedShift.');
    }
    if (!isValidOpeningState(h.opening)) {
        fail('invalid opening state.');
    }
    if (!isValidConstructionIntroState(h.construction)) {
        fail('invalid construction intro state.');
    }
    if (!Array.isArray(h.buildings) || h.buildings.length < 2) fail('missing core settlement buildings.');

    const seenBuildings = new Set<string>();
    for (let i = 0; i < h.buildings.length; i++) {
        const b = h.buildings[i];
        if (
            !b ||
            typeof b.id !== 'string' ||
            !b.id ||
            seenBuildings.has(b.id) ||
            !Object.prototype.hasOwnProperty.call(DEFINITIONS, b.kind) ||
            !isNonNegativeInt(b.x) ||
            !isNonNegativeInt(b.y) ||
            !isNonNegativeInt(b.level) ||
            !isNonNegativeInt(b.work) ||
            !isNonNegativeInt(b.reserved) ||
            typeof b.turned !== 'boolean' ||
            typeof b.helped !== 'boolean'
        ) {
            fail(`invalid building at index ${i}.`);
        }
        if (i >= 2) {
            const problem = placementProblem(h.buildings.slice(0, i), b, []);
            if (problem) fail(`invalid building placement (${b.id}): ${problem}`);
        }
        seenBuildings.add(b.id);
    }

    if (!Array.isArray(h.residents) || h.residents.length < 1) fail('invalid residents list.');
    const seenResidents = new Set<string>();
    for (const r of h.residents) {
        if (!r || typeof r.id !== 'string' || !r.id || seenResidents.has(r.id) || typeof r.job !== 'string' || !r.job) {
            fail('invalid resident record.');
        }
        seenResidents.add(r.id);
    }

    const grid = occupancy(h.buildings);
    if (
        !h.leader ||
        !Number.isFinite(h.leader.x) ||
        !Number.isFinite(h.leader.y) ||
        !walkable(grid, h.leader.x, h.leader.y)
    ) {
        fail('invalid leader position.');
    }

    if (!s.settlements || typeof s.settlements !== 'object' || Array.isArray(s.settlements)) {
        fail('invalid settlements map.');
    }
    for (const [key, entry] of Object.entries(s.settlements)) {
        if (
            !entry ||
            entry.siteId !== key ||
            (entry.controller !== null && entry.controller !== 'player' && entry.controller !== 'eastern') ||
            !isNonNegativeInt(entry.developmentLevel) ||
            !['unknown', 'neutral', 'agreement', 'allied', 'hostile'].includes(entry.relation) ||
            !Array.isArray(entry.agreements) ||
            !isNonNegativeInt(entry.deliveredMeals)
        ) {
            fail(`invalid regional settlement record: ${key}.`);
        }
    }

    if (
        !s.economy ||
        !isNonNegativeInt(s.economy.supplies) ||
        (s.economy.lastSuppliesEarned !== null && !isNonNegativeInt(s.economy.lastSuppliesEarned)) ||
        !Array.isArray(s.economy.ledger)
    ) {
        fail('invalid economy state.');
    }
    const seenTransactions = new Set<string>();
    for (const tx of s.economy.ledger) {
        if (
            !tx ||
            typeof tx.id !== 'string' ||
            !tx.id.trim() ||
            seenTransactions.has(tx.id) ||
            !isNonNegativeInt(tx.shift) ||
            tx.shift < 1 ||
            !isNonNegativeInt(tx.round) ||
            tx.round < 1 ||
            !isNonNegativeInt(tx.mealsSpent) ||
            !isNonNegativeInt(tx.timberSpent) ||
            !isNonNegativeInt(tx.suppliesGained) ||
            (tx.source !== 'wagon' && tx.source !== 'region')
        ) {
            fail('invalid economy ledger transaction.');
        }
        seenTransactions.add(tx.id);
    }

    if (
        !s.knowledge ||
        !Array.isArray(s.knowledge.discoveredHexes) ||
        !Array.isArray(s.knowledge.discoveredSites)
    ) {
        fail('invalid knowledge state.');
    }
    for (const hex of s.knowledge.discoveredHexes) {
        if (!isHexKeyString(hex, s.world.width, s.world.height)) {
            fail(`invalid discovered hex: ${String(hex)}.`);
        }
    }

    if (!Array.isArray(s.routes)) fail('invalid routes list.');
    for (const route of s.routes) {
        if (
            !route ||
            typeof route.id !== 'string' ||
            typeof route.fromSiteId !== 'string' ||
            typeof route.toSiteId !== 'string' ||
            !['escort', 'trade', 'supply'].includes(route.kind) ||
            !['surveyed', 'active', 'blocked'].includes(route.status) ||
            !Array.isArray(route.path)
        ) {
            fail('invalid route record.');
        }
    }

    if (
        !s.warfare ||
        (s.warfare.geographyVersion !== 1 && s.warfare.geographyVersion !== 2) ||
        !isValidActionJournal(s.warfare.actions, s.world.width, s.world.height) ||
        !Array.isArray(s.warfare.previousExpeditions) ||
        s.warfare.previousExpeditions.some(j => !isValidActionJournal(j, s.world.width, s.world.height))
    ) {
        fail('invalid warfare state.');
    }
}
