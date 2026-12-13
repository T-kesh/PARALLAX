import { ArmyComposition } from './ArmyComposition.ts';
import { HexGrid, type HexCoordinate } from './HexGrid.ts';
import { findHexPath } from './HexPathfinding.ts';
import { M7_SCENARIO, type RivalScenarioConfig } from './RivalScenario.ts';
import { SeededRandom } from './SeededRandom.ts';
import type { FactionId } from './SettlementControl.ts';
import type { StrategicLocation } from './StrategicLocations.ts';
import { BASE_SUPPLIES_YIELD } from './SuppliesEconomy.ts';
import { UNIT_ARCHETYPES } from './UnitArchetypes.ts';
import { WorldGenerator, type GeneratedWorld, type GeographyVersion } from './WorldGenerator.ts';

export const CHARTER_FACTIONS = {
    'vale-compact': {
        name: 'Vale Compact',
        identity: 'A league of market towns.',
        interests: ['Reliable inland trade', 'Independent frontier councils'],
        objective: 'Reopen the contested route under council authority.',
        role: 'Sponsors the Road Marshal’s expedition.'
    },
    'high-ward': {
        name: 'High Ward',
        identity: 'A federation responsible for frontier patrols.',
        interests: ['Convoy protection', 'Frontier security', 'Permanent posts'],
        objective: 'Keep a permanent garrison at Charter Post.',
        role: 'Commands the detachment defending the post.'
    }
} as const;

export type CharterFactionId = keyof typeof CHARTER_FACTIONS;
type CharterFaction = {
    readonly name: string;
    readonly identity: string;
    readonly interests: readonly string[];
    readonly objective: string;
    readonly role: string;
};
export const CAMPAIGN_FACTIONS = {
    player: 'vale-compact',
    eastern: 'high-ward'
} as const satisfies Record<FactionId, CharterFactionId>;

export function charterFactionName(id: CharterFactionId | null): string {
    return id ? CHARTER_FACTIONS[id].name : 'Unclaimed';
}

export interface SettlementIdentity {
    readonly name: string;
    readonly purpose: string;
    readonly affiliation: 'charter-council' | null;
    readonly account: string | null;
    readonly significance: string;
    readonly claims: readonly CharterFactionId[];
}

export interface CharterReport {
    readonly id: string;
    readonly siteId: string;
    readonly source: CharterFactionId;
    readonly title: string;
    readonly account: string;
}

export interface CharterChapter {
    readonly id: string;
    readonly version: number;
    readonly title: string;
    readonly world: Readonly<{ seed: string; width: number; height: number }>;
    readonly playerRole: string;
    readonly factions: Readonly<Record<CharterFactionId, CharterFaction>>;
    readonly sponsor: CharterFactionId;
    readonly rival: CharterFactionId;
    readonly premise: string;
    readonly orders: string;
    readonly playerStart: Readonly<HexCoordinate>;
    readonly playerMovement: number;
    readonly scenario: RivalScenarioConfig;
    readonly preparationSiteId: string;
    readonly sites: Readonly<Record<string, SettlementIdentity>>;
    readonly reports: readonly CharterReport[];
}

const SITES = {
    'settlement-16-8': {
        name: 'Charter Post',
        purpose: 'A staging post for highland convoys.',
        affiliation: 'charter-council',
        account: 'The council once kept a common grain store for both signatories.',
        significance: 'Securing the post reopens the route under the charter.',
        claims: ['vale-compact', 'high-ward']
    },
    'settlement-12-14': {
        name: 'Tallywood',
        purpose: 'A woodland hamlet that stores rations for road escorts.',
        affiliation: 'charter-council',
        account: 'Its tally keepers recorded grain deliveries during the failed harvests.',
        significance: 'Claim it to earn Supplies and recruit before the battle.',
        claims: []
    }
} as const satisfies Record<string, SettlementIdentity>;

export const BROKEN_ROAD_CHARTER = {
    id: 'broken-road-charter',
    version: 1,
    title: 'The Broken Road Charter',
    world: { seed: 'parallax-alpha-002', width: 30, height: 24 },
    playerRole: 'Road Marshal of the Vale Compact',
    factions: CHARTER_FACTIONS,
    sponsor: CAMPAIGN_FACTIONS.player,
    rival: CAMPAIGN_FACTIONS.eastern,
    premise: 'After failed harvests, the Road Charter kept frontier councils independent ' +
        'and let both powers escort trade. A convoy attack broke that agreement in practice.',
    orders: 'Drive off the High Ward and secure Charter Post. March north, or take the ' +
        'southwest detour to Tallywood to claim Supplies and recruit.',
    playerStart: { col: 15, row: 11 },
    playerMovement: 4,
    scenario: { ...M7_SCENARIO, objectiveId: 'settlement-16-8' },
    preparationSiteId: 'settlement-12-14',
    sites: SITES,
    reports: [
        {
            id: 'compact-tallywood-ledger', siteId: 'settlement-12-14',
            source: 'vale-compact', title: 'The tally keepers’ ledger',
            account: 'The Compact says the charter permits armed escorts. It argues that ' +
                'a permanent garrison requires the council’s consent.'
        },
        {
            id: 'ward-convoy-dispatch', siteId: 'settlement-16-8',
            source: 'high-ward', title: 'The convoy captain’s dispatch',
            account: 'The Ward says an escort arrived too late to save the convoy. ' +
                'Its captain argues that only a permanent post can keep the road safe.'
        }
    ]
} as const satisfies CharterChapter;

export function generateCharterWorld(geographyVersion: GeographyVersion) {
    const { world, scenario, preparationSiteId } = BROKEN_ROAD_CHARTER;
    const charterSites = [scenario.objectiveId, preparationSiteId].map(id => {
        const [col, row] = id.split('-').slice(1).map(Number);
        return { col, row };
    });
    return new WorldGenerator(world.seed, {
        geographyVersion,
        charterSites: geographyVersion === 2 ? charterSites : undefined
    }).generate(world.width, world.height);
}

export function bindCharterChapter(world: GeneratedWorld, chapter: CharterChapter = BROKEN_ROAD_CHARTER) {
    if (world.seed !== chapter.world.seed || world.width !== chapter.world.width ||
        world.height !== chapter.world.height) {
        throw new Error('The Broken Road Charter requires its authored world.');
    }
    const locations = new Map(world.locations.map(site => [site.id, site]));
    if (locations.size !== world.locations.length) throw new Error('Duplicate settlement ID.');
    const site = (id: string) => {
        const match = locations.get(id);
        if (!match) throw new Error(`Missing chapter settlement: ${id}.`);
        return match;
    };
    Object.keys(chapter.sites).forEach(site);
    for (const report of chapter.reports) site(report.siteId);
    const objective = site(chapter.scenario.objectiveId);
    const preparation = site(chapter.preparationSiteId);
    const preparationYield = BASE_SUPPLIES_YIELD[preparation.settlementType];
    const roundsToRecruit = Math.ceil(UNIT_ARCHETYPES['spear-infantry'].cost / preparationYield);
    if (objective.id === preparation.id || objective.settlementType !== 'Hamlet' ||
        preparation.settlementType !== 'Hamlet' ||
        !Number.isFinite(roundsToRecruit) || roundsToRecruit < 1 ||
        !chapter.sites[objective.id] || !chapter.sites[preparation.id]) {
        throw new Error('Invalid objective or preparation settlement.');
    }
    const grid = new HexGrid(world.width, world.height, world.tiles);
    const rival = chapter.scenario.rivalStart;
    const same = (a: HexCoordinate, b: HexCoordinate) => a.col === b.col && a.row === b.row;
    if (same(chapter.playerStart, rival) || same(chapter.playerStart, objective) ||
        same(rival, preparation)) {
        throw new Error('Conflicting chapter starting positions.');
    }
    const checkRoute = (from: HexCoordinate, to: HexCoordinate, movement: number) => {
        const result = findHexPath(grid, from, to);
        if (!Number.isFinite(movement) || movement <= 0 ||
            result.status !== 'found' || result.route.slice(1).some(tile =>
            tile.movementCost === null || tile.movementCost > movement)) {
            throw new Error(`Invalid chapter route to ${to.col},${to.row}.`);
        }
        return result;
    };
    checkRoute(chapter.playerStart, objective, chapter.playerMovement);
    const detour = checkRoute(chapter.playerStart, preparation, chapter.playerMovement);
    if (detour.route.some(tile => same(tile, objective) || same(tile, rival))) {
        throw new Error('The preparation route crosses the rival’s position.');
    }
    checkRoute(preparation, objective, chapter.playerMovement);
    checkRoute(rival, objective, chapter.scenario.rivalMovement);
    if (new ArmyComposition('chapter-validation', chapter.scenario.rivalUnits).totalUnits === 0) {
        throw new Error('The chapter rival requires a roster.');
    }
    return { chapter, objective, preparation, identities: nameSettlements(world.locations, chapter) };
}

export type BoundCharter = ReturnType<typeof bindCharterChapter>;

const PLACE_NAMES = ['Ashbank', 'Alder Run', 'Long Lea', 'Grey Ridge', 'Oak Fold', 'Stonefield'];

export function nameSettlements(
    sites: readonly StrategicLocation[],
    chapter: CharterChapter = BROKEN_ROAD_CHARTER
): ReadonlyMap<string, SettlementIdentity> {
    const authored: Readonly<Record<string, SettlementIdentity>> = chapter.sites;
    const used = new Set<string>();
    const identities = new Map<string, SettlementIdentity>();
    for (const [id, identity] of Object.entries(authored)) {
        if (used.has(identity.name)) throw new Error(`Duplicate authored name: ${identity.name}.`);
        identities.set(id, identity);
        used.add(identity.name);
    }
    for (const site of [...sites].sort((a, b) => a.col - b.col || a.row - b.row)) {
        if (identities.has(site.id)) continue;
        const seed = `${chapter.id}:${chapter.version}:${chapter.world.seed}:${site.id}`;
        const stem = new SeededRandom(seed).pick(PLACE_NAMES);
        let name = stem;
        for (let suffix = 2; used.has(name); suffix++) name = `${stem} ${suffix}`;
        used.add(name);
        identities.set(site.id, {
            name, affiliation: null, account: null, claims: [],
            purpose: 'A frontier settlement.',
            significance: 'A potential source of Supplies and recruits if claimed.'
        });
    }
    return identities;
}
