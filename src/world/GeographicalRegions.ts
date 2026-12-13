import type { HexCoordinate, HexGrid } from './HexGrid.ts';
import { SeededRandom } from './SeededRandom.ts';
import type { Terrain, WorldTile } from './WorldGenerator.ts';

export interface GeographicRegion {
    readonly id: string;
    readonly anchor: Readonly<HexCoordinate>;
    readonly landmassId: number;
    readonly tileCount: number;
    readonly terrainComposition: Readonly<Record<Terrain, number>>;
    readonly averageElevation: number;
    readonly averageMoisture: number;
    readonly mountainTileCount: number;
    readonly riverTileCount: number;
    readonly coastalTileCount: number;
}

interface RegionSeed {
    readonly id: string;
    readonly anchor: WorldTile;
    readonly landmassId: number;
}

interface FrontierEntry {
    readonly tile: WorldTile;
    readonly regionIndex: number;
    readonly cost: number;
}

const TARGET_REGION_SIZE = 150;
const COST_EPSILON = 0.0000001;

/**
 * Partitions connected land into deterministic, contiguous geographical
 * regions. Water deliberately has no land-region membership.
 *
 * Anchors are spread across each landmass with farthest-point sampling. A
 * multi-source least-cost growth then assigns the land, with mountain, river,
 * terrain and elevation transitions discouraging boundaries from cutting
 * indiscriminately across physical features.
 */
export function generateGeographicRegions(
    seed: string | number,
    tiles: readonly WorldTile[],
    grid: HexGrid<WorldTile>,
    basins?: readonly WorldTile[][]
): GeographicRegion[] {
    for (const tile of tiles) {
        tile.geographicRegionId = null;
    }

    const landmasses = connectedLandmasses(tiles, grid);
    const regionSeeds: RegionSeed[] = [];

    if (basins) {
        const landmassByTile = new Map(landmasses.flatMap((landmass, id) => landmass.map(tile => [tile, id] as const)));
        for (const basin of basins) {
            const landmassId = landmassByTile.get(basin[0])!;
            // A large basin can support several coherent regions. Its lowlands grow together
            // before any region is allowed to claim the dividing slopes.
            for (const anchor of selectAnchors(seed, basin, Math.max(1, Math.round(basin.length / TARGET_REGION_SIZE)), landmassId, grid)) {
                regionSeeds.push({ id: `geographic-region-${anchor.col}-${anchor.row}`, anchor, landmassId });
            }
        }
        const seededLandmasses = new Set(regionSeeds.map(region => region.landmassId));
        landmasses.forEach((landmass, landmassId) => {
            if (seededLandmasses.has(landmassId)) return;
            const anchor = landmass[0];
            regionSeeds.push({ id: `geographic-region-${anchor.col}-${anchor.row}`, anchor, landmassId });
        });
    } else {
        for (let landmassId = 0; landmassId < landmasses.length; landmassId++) {
            const landmass = landmasses[landmassId];
            const desiredCount = Math.max(
                1,
                Math.round(landmass.length / TARGET_REGION_SIZE)
            );
            const anchors = selectAnchors(
                seed,
                landmass,
                desiredCount,
                landmassId,
                grid
            );

            for (const anchor of anchors) {
                regionSeeds.push({
                    id: `geographic-region-${anchor.col}-${anchor.row}`,
                    anchor,
                    landmassId
                });
            }
        }
    }

    assignByGeographicCost(regionSeeds, grid, Boolean(basins));

    return buildDefinitions(regionSeeds, tiles, grid);
}

function connectedLandmasses(
    tiles: readonly WorldTile[],
    grid: HexGrid<WorldTile>
): WorldTile[][] {
    const visited = new Set<number>();
    const components: WorldTile[][] = [];

    for (const tile of tiles) {
        const index = coordinateIndex(tile, grid.height);

        if (tile.terrain === 'Water' || visited.has(index)) {
            continue;
        }

        const component: WorldTile[] = [];
        const queue = [tile];
        visited.add(index);

        for (let cursor = 0; cursor < queue.length; cursor++) {
            const current = queue[cursor];
            component.push(current);

            for (const neighbor of grid.getNeighbors(current)) {
                const neighborIndex = coordinateIndex(neighbor, grid.height);

                if (
                    neighbor.terrain !== 'Water' &&
                    !visited.has(neighborIndex)
                ) {
                    visited.add(neighborIndex);
                    queue.push(neighbor);
                }
            }
        }

        component.sort(compareCoordinates);
        components.push(component);
    }

    return components.sort((first, second) =>
        compareCoordinates(first[0], second[0])
    );
}

function selectAnchors(
    seed: string | number,
    landmass: readonly WorldTile[],
    count: number,
    landmassId: number,
    grid: HexGrid<WorldTile>
): WorldTile[] {
    const random = new SeededRandom(
        `${seed}-geographic-regions-${landmassId}`
    );
    const tieBreakers = new Map<number, number>();

    for (const tile of landmass) {
        tieBreakers.set(coordinateIndex(tile, grid.height), random.next());
    }

    const coastDistances = distancesFrom(
        landmass.filter(tile => isCoastal(tile, grid)),
        new Set(landmass.map(tile => coordinateIndex(tile, grid.height))),
        grid
    );
    const first = chooseFarthest(
        landmass,
        coastDistances,
        tieBreakers,
        grid.height
    );
    const anchors = [first];

    while (anchors.length < Math.min(count, landmass.length)) {
        const distances = distancesFrom(
            anchors,
            new Set(landmass.map(tile => coordinateIndex(tile, grid.height))),
            grid
        );
        const next = chooseFarthest(
            landmass.filter(tile => !anchors.includes(tile)),
            distances,
            tieBreakers,
            grid.height
        );
        anchors.push(next);
    }

    return anchors.sort(compareCoordinates);
}

function distancesFrom(
    sources: readonly WorldTile[],
    allowed: ReadonlySet<number>,
    grid: HexGrid<WorldTile>
): Map<number, number> {
    const distances = new Map<number, number>();
    const queue: WorldTile[] = [];

    for (const source of sources) {
        const index = coordinateIndex(source, grid.height);
        distances.set(index, 0);
        queue.push(source);
    }

    for (let cursor = 0; cursor < queue.length; cursor++) {
        const current = queue[cursor];
        const currentDistance = distances.get(
            coordinateIndex(current, grid.height)
        )!;

        for (const neighbor of grid.getNeighbors(current)) {
            const index = coordinateIndex(neighbor, grid.height);

            if (allowed.has(index) && !distances.has(index)) {
                distances.set(index, currentDistance + 1);
                queue.push(neighbor);
            }
        }
    }

    return distances;
}

function chooseFarthest(
    candidates: readonly WorldTile[],
    distances: ReadonlyMap<number, number>,
    tieBreakers: ReadonlyMap<number, number>,
    height: number
): WorldTile {
    return [...candidates].sort((first, second) => {
        const firstIndex = coordinateIndex(first, height);
        const secondIndex = coordinateIndex(second, height);
        const firstDistance = distances.get(firstIndex) ?? 0;
        const secondDistance = distances.get(secondIndex) ?? 0;

        return secondDistance - firstDistance ||
            (tieBreakers.get(secondIndex) ?? 0) -
                (tieBreakers.get(firstIndex) ?? 0) ||
            compareCoordinates(first, second);
    })[0];
}

function assignByGeographicCost(
    seeds: readonly RegionSeed[],
    grid: HexGrid<WorldTile>,
    growLowlandsFirst: boolean
): void {
    const count = grid.width * grid.height;
    const distances = new Float64Array(count);
    distances.fill(Number.POSITIVE_INFINITY);
    const owners = new Int32Array(count);
    owners.fill(-1);
    const frontier: FrontierEntry[] = [];

    for (let regionIndex = 0; regionIndex < seeds.length; regionIndex++) {
        const seed = seeds[regionIndex];
        const index = coordinateIndex(seed.anchor, grid.height);
        distances[index] = 0;
        owners[index] = regionIndex;
        push(frontier, { tile: seed.anchor, regionIndex, cost: 0 });
    }

    const grow = (lowlandsOnly: boolean) => {
        while (frontier.length > 0) {
            const current = pop(frontier);
            const currentIndex = coordinateIndex(current.tile, grid.height);

            if (
                Math.abs(current.cost - distances[currentIndex]) > COST_EPSILON ||
                current.regionIndex !== owners[currentIndex]
            ) {
                continue;
            }

            for (const neighbor of grid.getNeighbors(current.tile)) {
                if (neighbor.terrain === 'Water' || (lowlandsOnly && neighbor.terrain === 'Mountain')) {
                    continue;
                }

                const neighborIndex = coordinateIndex(neighbor, grid.height);
                // Lowland ownership is fixed before spreading over the ridge.
                if (!lowlandsOnly && growLowlandsFirst && neighbor.terrain !== 'Mountain') continue;
                const candidate = current.cost + crossingCost(
                    current.tile,
                    neighbor
                );
                const existing = distances[neighborIndex];
                const improves = candidate < existing - COST_EPSILON;
                const winsTie = Math.abs(candidate - existing) <= COST_EPSILON &&
                    (owners[neighborIndex] < 0 ||
                        current.regionIndex < owners[neighborIndex]);

                if (!improves && !winsTie) {
                    continue;
                }

                distances[neighborIndex] = candidate;
                owners[neighborIndex] = current.regionIndex;
                push(frontier, {
                    tile: neighbor,
                    regionIndex: current.regionIndex,
                    cost: candidate
                });
            }
        }
    };
    if (growLowlandsFirst) {
        grow(true);
        for (let col = 0; col < grid.width; col++) {
            for (let row = 0; row < grid.height; row++) {
                const tile = grid.get(col, row)!;
                const owner = owners[coordinateIndex(tile, grid.height)];
                if (owner >= 0) push(frontier, { tile, regionIndex: owner, cost: 0 });
            }
        }
        // The second growth measures distance from the owned lowland boundaries.
        for (let i = 0; i < count; i++) if (owners[i] >= 0) distances[i] = 0;
    }
    grow(false);

    for (let col = 0; col < grid.width; col++) {
        for (let row = 0; row < grid.height; row++) {
            const tile = grid.get(col, row);

            if (!tile || tile.terrain === 'Water') {
                continue;
            }

            const owner = owners[coordinateIndex(tile, grid.height)];

            if (owner < 0) {
                throw new Error(`Land tile ${col}, ${row} has no region.`);
            }

            tile.geographicRegionId = seeds[owner].id;
        }
    }
}

function crossingCost(first: WorldTile, second: WorldTile): number {
    const terrainTransition = first.terrain === second.terrain ? 0 : 0.35;
    const elevationTransition = Math.abs(
        first.elevation - second.elevation
    ) * 7;
    const mountainBarrier = first.isMountainPass || second.isMountainPass
        ? 0.4
        : first.terrain === 'Mountain' || second.terrain === 'Mountain'
            ? 1.8
            : 0;
    const riverBarrier = crossesRiver(first, second)
        ? 1.5
        : first.riverFlow > 0 || second.riverFlow > 0 ? 0.45 : 0;

    return 1 + terrainTransition + elevationTransition +
        mountainBarrier + riverBarrier;
}

function crossesRiver(first: WorldTile, second: WorldTile): boolean {
    return first.riverTo?.col === second.col &&
            first.riverTo.row === second.row ||
        second.riverTo?.col === first.col && second.riverTo.row === first.row;
}

function buildDefinitions(
    seeds: readonly RegionSeed[],
    tiles: readonly WorldTile[],
    grid: HexGrid<WorldTile>
): GeographicRegion[] {
    return seeds.map(seed => {
        const members = tiles.filter(tile =>
            tile.geographicRegionId === seed.id
        );
        const terrainComposition: Record<Terrain, number> = {
            Grassland: 0,
            Forest: 0,
            Mountain: 0,
            Water: 0
        };
        let elevation = 0;
        let moisture = 0;
        let riverTileCount = 0;
        let coastalTileCount = 0;

        for (const tile of members) {
            terrainComposition[tile.terrain]++;
            elevation += tile.elevation;
            moisture += tile.moisture;
            riverTileCount += Number(
                tile.riverFlow > 0 || tile.riverTo !== null
            );
            coastalTileCount += Number(isCoastal(tile, grid));
        }

        return Object.freeze({
            id: seed.id,
            anchor: Object.freeze({
                col: seed.anchor.col,
                row: seed.anchor.row
            }),
            landmassId: seed.landmassId,
            tileCount: members.length,
            terrainComposition: Object.freeze(terrainComposition),
            averageElevation: elevation / members.length,
            averageMoisture: moisture / members.length,
            mountainTileCount: terrainComposition.Mountain,
            riverTileCount,
            coastalTileCount
        });
    });
}

function isCoastal(
    tile: WorldTile,
    grid: HexGrid<WorldTile>
): boolean {
    return tile.terrain !== 'Water' &&
        grid.getNeighbors(tile).some(neighbor => neighbor.terrain === 'Water');
}

function coordinateIndex(tile: HexCoordinate, height: number): number {
    return tile.col * height + tile.row;
}

function compareCoordinates(first: HexCoordinate, second: HexCoordinate): number {
    return first.col - second.col || first.row - second.row;
}

function compareFrontier(first: FrontierEntry, second: FrontierEntry): number {
    return first.cost - second.cost ||
        first.regionIndex - second.regionIndex ||
        compareCoordinates(first.tile, second.tile);
}

function push(heap: FrontierEntry[], value: FrontierEntry): void {
    heap.push(value);
    let index = heap.length - 1;

    while (index > 0) {
        const parent = Math.floor((index - 1) / 2);

        if (compareFrontier(heap[parent], value) <= 0) {
            break;
        }

        heap[index] = heap[parent];
        index = parent;
    }

    heap[index] = value;
}

function pop(heap: FrontierEntry[]): FrontierEntry {
    const minimum = heap[0];
    const last = heap.pop()!;

    if (heap.length > 0) {
        let index = 0;

        while (true) {
            const left = index * 2 + 1;
            const right = left + 1;

            if (left >= heap.length) {
                break;
            }

            const child = right < heap.length &&
                compareFrontier(heap[right], heap[left]) < 0
                ? right
                : left;

            if (compareFrontier(heap[child], last) >= 0) {
                break;
            }

            heap[index] = heap[child];
            index = child;
        }

        heap[index] = last;
    }

    return minimum;
}
