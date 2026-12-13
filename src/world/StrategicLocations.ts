import type { HexCoordinate, HexGrid } from './HexGrid.ts';
import type { CampaignZone, WorldTile } from './WorldGenerator.ts';
import { SeededRandom } from './SeededRandom.ts';
import type { FrontierPass } from './FrontierGeography.ts';

export type SettlementType = 'Hamlet' | 'Village' | 'Town';

export interface StrategicLocation {
    id: string;
    kind: 'settlement';
    settlementType: SettlementType;
    col: number;
    row: number;
    readonly geography?: SettlementGeography;
}

export interface SettlementGeography {
    readonly resources: readonly ('farmland' | 'timber' | 'freshwater' | 'fisheries')[];
    readonly passIds: readonly number[];
    readonly approaches: number;
    readonly coastal: boolean;
    readonly riverAccess: boolean;
    readonly defensible: boolean;
}

interface FrontierPlacement {
    basinMembership: ReadonlyMap<WorldTile, number>;
    passes: readonly FrontierPass[];
    reserved: readonly HexCoordinate[];
}

interface SettlementCandidate {
    tile: WorldTile;
    score: number;
    accessibleNeighbors: number;
    riverAccess: boolean;
    routeAccess: boolean;
    geography?: SettlementGeography;
}

const SETTLEMENT_SPACING: Record<SettlementType, number> = {
    Hamlet: 3,
    Village: 4,
    Town: 5
};

const SETTLEMENT_FALLBACKS: Record<
    SettlementType,
    readonly SettlementType[]
> = {
    Town: ['Town', 'Village', 'Hamlet'],
    Village: ['Village', 'Hamlet'],
    Hamlet: ['Hamlet']
};

export function generateStrategicLocations(
    seed: string | number,
    tiles: readonly WorldTile[],
    grid: HexGrid<WorldTile>,
    frontier?: FrontierPlacement
): StrategicLocation[] {
    const random = new SeededRandom(`${seed}-strategic-locations`);
    const candidates = tiles
        .filter(isSettlementTerrain)
        .sort(compareCoordinates)
        .map(tile => createCandidate(tile, grid, frontier))
        .filter((candidate): candidate is SettlementCandidate =>
            candidate !== undefined
        );

    const area = grid.width * grid.height;
    const targetCount = Math.max(
        1,
        Math.round(area / 65) + random.int(-1, 1)
    );
    const townSlots = Math.floor(targetCount / 8);
    const villageSlots = Math.round(targetCount * 0.35);
    const hamletSlots = targetCount - townSlots - villageSlots;
    const desiredTypes: SettlementType[] = [
        ...Array<SettlementType>(townSlots).fill('Town'),
        ...Array<SettlementType>(villageSlots).fill('Village'),
        ...Array<SettlementType>(hamletSlots).fill('Hamlet')
    ];
    const locations: StrategicLocation[] = [];
    const regionalCounts = new Map<string, number>();
    const addLocation = (candidate: SettlementCandidate, type: SettlementType) => {
        const { col, row, geographicRegionId } = candidate.tile;
        locations.push({ id: `settlement-${col}-${row}`, kind: 'settlement', settlementType: type, col, row,
            ...(candidate.geography && { geography: candidate.geography }) });
        if (geographicRegionId !== null) {
            regionalCounts.set(geographicRegionId, (regionalCounts.get(geographicRegionId) ?? 0) + 1);
        }
    };
    for (const site of frontier?.reserved ?? []) {
        const candidate = candidates.find(entry => entry.tile.col === site.col && entry.tile.row === site.row);
        if (!candidate) throw new Error(`Unsuitable authored settlement at ${site.col},${site.row}.`);
        addLocation(candidate, 'Hamlet');
    }

    for (const desiredType of desiredTypes.slice(0, targetCount - locations.length)) {
        let selected: SettlementCandidate | undefined;
        let selectedType: SettlementType | undefined;

        for (const type of SETTLEMENT_FALLBACKS[desiredType]) {
            selected = selectCandidate(
                candidates,
                locations,
                type,
                random,
                frontier ? regionalCounts : undefined
            );

            if (selected) {
                selectedType = type;
                break;
            }
        }

        if (!selected || !selectedType) {
            continue;
        }

        addLocation(selected, selectedType);
    }

    return locations.sort(compareCoordinates);
}

export function hexDistance(
    first: HexCoordinate,
    second: HexCoordinate
): number {
    const firstAxialRow = first.row - Math.floor(first.col / 2);
    const secondAxialRow = second.row - Math.floor(second.col / 2);
    const deltaCol = first.col - second.col;
    const deltaRow = firstAxialRow - secondAxialRow;

    return Math.max(
        Math.abs(deltaCol),
        Math.abs(deltaRow),
        Math.abs(deltaCol + deltaRow)
    );
}

function isSettlementTerrain(tile: WorldTile): boolean {
    return tile.terrain === 'Grassland' || tile.terrain === 'Forest';
}

function createCandidate(
    tile: WorldTile,
    grid: HexGrid<WorldTile>,
    frontier?: FrontierPlacement
): SettlementCandidate | undefined {
    if (
        !tile.traversable ||
        tile.movementCost === null ||
        !Number.isFinite(tile.movementCost) ||
        tile.movementCost < 0 ||
        tile.slope > 0.85 ||
        tile.elevation < 0.4 ||
        tile.elevation > 0.9
    ) {
        return undefined;
    }

    const neighbors = grid.getNeighbors(tile);
    const accessibleNeighbors = neighbors.filter(isAccessibleLand);
    const accessibleCount = accessibleNeighbors.length;

    if (accessibleCount < 2) {
        return undefined;
    }

    const meanNeighborCost = accessibleNeighbors.reduce(
        (sum, neighbor) => sum + (neighbor.movementCost ?? 0),
        0
    ) / accessibleCount;
    const riverAccess = hasRiverAccess(tile, neighbors);
    const routeAccess = tile.mountainPassId !== null ||
        neighbors.some(neighbor => neighbor.mountainPassId !== null);
    const coastal = neighbors.some(neighbor => neighbor.terrain === 'Water');
    const defensible = accessibleCount <= 4 && neighbors.some(neighbor => neighbor.terrain === 'Mountain');
    const passIds = frontier?.passes.filter(pass => pass.approaches.some(approach =>
        hexDistance(approach, tile) <= 1 && frontier.basinMembership.get(grid.get(approach.col, approach.row)!) === frontier.basinMembership.get(tile)
    )).map(pass => pass.id);
    const geography: SettlementGeography | undefined = passIds && {
        resources: [
            tile.terrain === 'Forest' ? 'timber' : 'farmland',
            ...(riverAccess ? ['freshwater' as const] : []),
            ...(coastal ? ['fisheries' as const] : [])
        ],
        passIds, approaches: accessibleCount, coastal, riverAccess, defensible
    };
    const terrainScore = tile.terrain === 'Grassland' ? 1.2 : 1;
    const elevationScore = 1 -
        Math.min(1, Math.abs(tile.elevation - 0.58) / 0.42) * 0.45;
    const slopeScore = 1 - tile.slope * 0.55;
    const accessibilityScore = 0.55 + accessibleCount * 0.12;
    const movementScore = Math.max(0.75, 1.35 - meanNeighborCost * 0.25);
    const geographicBonus = (riverAccess ? 0.22 : 0) + (routeAccess ? 0.14 : 0) +
        (geography ? Number(coastal) * 0.12 + Number(defensible) * 0.12 + Number(passIds!.length > 0) * 0.38 : 0);

    return {
        tile,
        score: terrainScore *
            elevationScore *
            slopeScore *
            accessibilityScore *
            movementScore +
            geographicBonus,
        accessibleNeighbors: accessibleCount,
        riverAccess,
        routeAccess,
        geography
    };
}

function isAccessibleLand(tile: WorldTile): boolean {
    return tile.traversable &&
        tile.terrain !== 'Water' &&
        tile.movementCost !== null &&
        Number.isFinite(tile.movementCost) &&
        tile.movementCost >= 0;
}

function hasRiverAccess(
    tile: WorldTile,
    neighbors: readonly WorldTile[]
): boolean {
    if (tile.riverFlow > 0 || tile.riverTo !== null) {
        return true;
    }

    return neighbors.some(neighbor =>
        neighbor.riverFlow > 0 ||
        neighbor.riverTo?.col === tile.col &&
            neighbor.riverTo.row === tile.row
    );
}

function selectCandidate(
    candidates: readonly SettlementCandidate[],
    locations: readonly StrategicLocation[],
    type: SettlementType,
    random: SeededRandom,
    regionalCounts?: ReadonlyMap<string, number>
): SettlementCandidate | undefined {
    const minAccessibleNeighbors = type === 'Town'
        ? 4
        : type === 'Village' ? 3 : 2;
    let totalWeight = 0;
    const eligible: { candidate: SettlementCandidate; weight: number }[] = [];

    for (const candidate of candidates) {
        if (
            candidate.accessibleNeighbors < minAccessibleNeighbors ||
            (type === 'Town' &&
                (!candidate.riverAccess && !candidate.routeAccess))
        ) {
            continue;
        }

        const spacing = SETTLEMENT_SPACING[type];
        const tooClose = locations.some(location =>
            hexDistance(candidate.tile, location) <
                Math.max(spacing, SETTLEMENT_SPACING[location.settlementType])
        );

        if (tooClose) {
            continue;
        }

        const regionWeight = settlementRegionWeight(
            type,
            candidate.tile.campaignZone
        );
        const count = regionalCounts?.get(candidate.tile.geographicRegionId ?? '') ?? 0;
        const weight = regionalCounts ? candidate.score ** 3 / (1 + count) ** 2 : candidate.score * regionWeight;

        if (weight <= 0) {
            continue;
        }

        totalWeight += weight;
        eligible.push({ candidate, weight });
    }

    if (eligible.length === 0) {
        return undefined;
    }

    let selection = random.next() * totalWeight;

    for (const entry of eligible) {
        selection -= entry.weight;

        if (selection < 0) {
            return entry.candidate;
        }
    }

    return eligible[eligible.length - 1].candidate;
}

function settlementRegionWeight(
    type: SettlementType,
    region: CampaignZone
): number {
    if (type === 'Town') {
        return region === 'Neutral frontier' ? 0.78 : 1.12;
    }

    if (type === 'Village') {
        return region === 'Neutral frontier' ? 0.94 : 1.04;
    }

    return region === 'Neutral frontier' ? 1.04 : 1;
}

function compareCoordinates(
    first: HexCoordinate,
    second: HexCoordinate
): number {
    return first.col - second.col || first.row - second.row;
}
