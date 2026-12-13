import type { HexCoordinate, HexGrid } from './HexGrid';
import type { WorldTile } from './WorldGenerator';

interface QueueEntry {
    index: number;
    cost: number;
    tile: WorldTile;
}

interface PassPath {
    startApproach: WorldTile;
    mountainTiles: WorldTile[];
    endApproach: WorldTile;
    movementCost: number;
}

const MIN_SADDLE_RELIEF = 0.015;
const MAX_PASS_ELEVATION_STEP = 0.16;
const MIN_PASS_MOVEMENT_SAVING = 1;
const MIN_PASS_MOVEMENT_SAVING_RATIO = 0.1;

export function assignStrategicGeography(
    tiles: WorldTile[],
    grid: HexGrid<WorldTile>,
    openLocalPasses = true
): void {
    for (const tile of tiles) {
        tile.mountainRangeId = null;
        tile.mountainPassId = null;
        tile.isMountainPass = false;
    }

    for (const component of findMountainComponents(tiles, grid)) {
        if (component.length < 3) {
            for (const tile of component) {
                tile.terrain = tile.moisture > 0.56 && tile.temperature > 0.18
                    ? 'Forest'
                    : 'Grassland';
            }
        }
    }

    for (const tile of tiles) {
        tile.traversable = tile.terrain !== 'Water' &&
            tile.terrain !== 'Mountain';
        tile.movementCost = tile.traversable
            ? tile.terrain === 'Forest' ? 1.35 : 1
            : null;
        tile.defenceModifier = tile.terrain === 'Mountain'
            ? 0.7
            : tile.terrain === 'Forest' ? 0.25 : 0;
    }

    let nextRangeId = 0;
    let nextPassId = 0;

    for (const component of findMountainComponents(tiles, grid)) {
        const rangeId = nextRangeId++;

        for (const tile of component) {
            tile.mountainRangeId = rangeId;
        }

        if (!openLocalPasses || component.length < 6) {
            continue;
        }

        const excludedMountainTiles = new Set<number>();

        while (excludedMountainTiles.size < component.length) {
            const passPath = findPassPath(
                component,
                rangeId,
                grid,
                excludedMountainTiles
            );

            if (!passPath) {
                break;
            }

            const alternativeCost = findLandRouteCost(
                passPath.startApproach,
                passPath.endApproach,
                grid
            );

            if (!hasMeaningfulMovementAdvantage(
                passPath.movementCost,
                alternativeCost
            )) {
                for (const tile of passPath.mountainTiles) {
                    excludedMountainTiles.add(
                        coordinateIndex(tile, grid.height)
                    );
                }

                continue;
            }

            const passId = nextPassId++;

            for (const tile of [
                passPath.startApproach,
                ...passPath.mountainTiles,
                passPath.endApproach
            ]) {
                tile.mountainPassId = passId;

                if (tile.terrain === 'Mountain') {
                    tile.isMountainPass = true;
                    tile.traversable = true;
                    tile.movementCost = passMovementCost(tile);
                    tile.defenceModifier = 0.55;
                    excludedMountainTiles.add(
                        coordinateIndex(tile, grid.height)
                    );
                }
            }
        }
    }
}

function findMountainComponents(
    tiles: readonly WorldTile[],
    grid: HexGrid<WorldTile>
): WorldTile[][] {
    const visited = new Uint8Array(grid.width * grid.height);
    const components: WorldTile[][] = [];

    for (const tile of tiles) {
        const index = coordinateIndex(tile, grid.height);

        if (tile.terrain !== 'Mountain' || visited[index]) {
            continue;
        }

        const component: WorldTile[] = [];
        const stack = [tile];
        visited[index] = 1;

        while (stack.length > 0) {
            const current = stack.pop()!;
            component.push(current);

            for (const neighbor of grid.getNeighbors(current)) {
                const neighborIndex = coordinateIndex(neighbor, grid.height);

                if (
                    neighbor.terrain === 'Mountain' &&
                    !visited[neighborIndex]
                ) {
                    visited[neighborIndex] = 1;
                    stack.push(neighbor);
                }
            }
        }

        components.push(component);
    }

    return components;
}

function findPassPath(
    component: readonly WorldTile[],
    rangeId: number,
    grid: HexGrid<WorldTile>,
    excludedMountainTiles: ReadonlySet<number>
): PassPath | undefined {
    const minCol = Math.min(...component.map(tile => tile.col));
    const maxCol = Math.max(...component.map(tile => tile.col));
    const minRow = Math.min(...component.map(tile => tile.row));
    const maxRow = Math.max(...component.map(tile => tile.row));
    const crossesColumns = maxCol - minCol <= maxRow - minRow;
    const startBoundary = crossesColumns ? minCol : minRow;
    const endBoundary = crossesColumns ? maxCol : maxRow;

    const starts = new Map<number, WorldTile>();
    const startsApproaches = new Map<number, WorldTile>();
    const ends = new Map<number, WorldTile>();
    const endsApproaches = new Map<number, WorldTile>();
    const saddleTiles = findSaddleTiles(component, crossesColumns, grid);

    for (const tile of component) {
        const coordinate = crossesColumns ? tile.col : tile.row;
        const index = coordinateIndex(tile, grid.height);

        if (excludedMountainTiles.has(index)) {
            continue;
        }

        if (coordinate === startBoundary) {
            const approach = findLandApproach(tile, -1, crossesColumns, grid);

            if (
                approach &&
                hasAcceptableElevationStep(approach, tile)
            ) {
                starts.set(index, tile);
                startsApproaches.set(index, approach);
            }
        }

        if (coordinate === endBoundary) {
            const approach = findLandApproach(tile, 1, crossesColumns, grid);

            if (
                approach &&
                hasAcceptableElevationStep(tile, approach)
            ) {
                ends.set(index, tile);
                endsApproaches.set(index, approach);
            }
        }
    }

    if (starts.size === 0 || ends.size === 0) {
        return undefined;
    }

    const stateCount = grid.width * grid.height * 2;
    const distances = new Float64Array(stateCount);
    distances.fill(Number.POSITIVE_INFINITY);
    const previous = new Int32Array(stateCount);
    previous.fill(-1);
    const queue: QueueEntry[] = [];

    for (const [index, tile] of starts) {
        const hasSaddle = saddleTiles.has(index);
        const state = index * 2 + Number(hasSaddle);
        const approach = startsApproaches.get(index)!;
        const cost = landMovementCost(approach) + passMovementCost(tile);

        distances[state] = cost;
        push(queue, { index: state, cost, tile });
    }

    let endState = -1;
    let endApproach: WorldTile | undefined;
    let bestCost = Number.POSITIVE_INFINITY;

    while (queue.length > 0) {
        const current = pop(queue);

        if (current.cost !== distances[current.index]) {
            continue;
        }

        if (current.cost >= bestCost) {
            break;
        }

        const mountainIndex = Math.floor(current.index / 2);
        const hasSaddle = current.index % 2 === 1;
        const approach = endsApproaches.get(mountainIndex);

        if (hasSaddle && ends.has(mountainIndex) && approach) {
            const candidateCost = current.cost + landMovementCost(approach);

            if (candidateCost < bestCost) {
                endState = current.index;
                endApproach = approach;
                bestCost = candidateCost;
            }
        }

        for (const neighbor of grid.getNeighbors(current.tile)) {
            const neighborIndex = coordinateIndex(neighbor, grid.height);

            if (
                neighbor.terrain !== 'Mountain' ||
                neighbor.mountainRangeId !== rangeId ||
                excludedMountainTiles.has(neighborIndex) ||
                !hasAcceptableElevationStep(current.tile, neighbor)
            ) {
                continue;
            }

            const nextHasSaddle = hasSaddle ||
                saddleTiles.has(neighborIndex);
            const nextState = neighborIndex * 2 + Number(nextHasSaddle);
            const candidateCost = current.cost + passMovementCost(neighbor);

            if (candidateCost >= distances[nextState]) {
                continue;
            }

            distances[nextState] = candidateCost;
            previous[nextState] = current.index;
            push(queue, {
                index: nextState,
                cost: candidateCost,
                tile: neighbor
            });
        }
    }

    if (endState < 0 || !endApproach) {
        return undefined;
    }

    const mountainTiles: WorldTile[] = [];
    let currentState = endState;

    while (currentState >= 0) {
        const tileIndex = Math.floor(currentState / 2);
        const col = Math.floor(tileIndex / grid.height);
        const row = tileIndex % grid.height;
        const tile = grid.get(col, row);

        if (!tile) {
            return undefined;
        }

        mountainTiles.push(tile);
        currentState = previous[currentState];
    }

    mountainTiles.reverse();

    const startIndex = mountainTiles[0]
        ? coordinateIndex(mountainTiles[0], grid.height)
        : -1;
    const startApproach = startsApproaches.get(startIndex);

    if (!startApproach || !endApproach) {
        return undefined;
    }

    return {
        startApproach,
        mountainTiles,
        endApproach,
        movementCost: bestCost
    };
}

function findSaddleTiles(
    component: readonly WorldTile[],
    crossesColumns: boolean,
    grid: HexGrid<WorldTile>
): Set<number> {
    const saddles = new Set<number>();

    for (const tile of component) {
        let lowerSideHighest = Number.NEGATIVE_INFINITY;
        let upperSideHighest = Number.NEGATIVE_INFINITY;

        for (const neighbor of grid.getNeighbors(tile)) {
            if (
                neighbor.terrain !== 'Mountain' ||
                neighbor.mountainRangeId !== tile.mountainRangeId
            ) {
                continue;
            }

            const lateralOffset = crossesColumns
                ? neighbor.row - tile.row
                : neighbor.col - tile.col;

            if (lateralOffset < 0) {
                lowerSideHighest = Math.max(
                    lowerSideHighest,
                    neighbor.elevation
                );
            } else if (lateralOffset > 0) {
                upperSideHighest = Math.max(
                    upperSideHighest,
                    neighbor.elevation
                );
            }
        }

        const flankingRidgeElevation = Math.min(
            lowerSideHighest,
            upperSideHighest
        );

        if (
            Number.isFinite(flankingRidgeElevation) &&
            flankingRidgeElevation - tile.elevation >= MIN_SADDLE_RELIEF
        ) {
            saddles.add(coordinateIndex(tile, grid.height));
        }
    }

    return saddles;
}

function findLandApproach(
    tile: WorldTile,
    side: -1 | 1,
    crossesColumns: boolean,
    grid: HexGrid<WorldTile>
): WorldTile | undefined {
    return grid.getNeighbors(tile)
        .filter(neighbor =>
            neighbor.terrain !== 'Water' &&
            neighbor.terrain !== 'Mountain' &&
            neighbor.mountainPassId === null &&
            (crossesColumns
                ? side < 0
                    ? neighbor.col < tile.col
                    : neighbor.col > tile.col
                : side < 0
                    ? neighbor.row < tile.row
                    : neighbor.row > tile.row)
        )
        .sort((a, b) =>
            landMovementCost(a) - landMovementCost(b) ||
            a.col - b.col ||
            a.row - b.row
        )[0];
}

function hasAcceptableElevationStep(
    first: WorldTile,
    second: WorldTile
): boolean {
    return Math.abs(first.elevation - second.elevation) <=
        MAX_PASS_ELEVATION_STEP;
}

function landMovementCost(tile: WorldTile): number {
    return tile.traversable && tile.movementCost !== null
        ? tile.movementCost
        : Number.POSITIVE_INFINITY;
}

export function passMovementCost(tile: WorldTile): number {
    return 1.25 + tile.elevation * 0.7 + tile.slope * 0.9;
}

function hasMeaningfulMovementAdvantage(
    passCost: number,
    alternativeCost: number
): boolean {
    if (!Number.isFinite(alternativeCost)) {
        return Number.isFinite(passCost);
    }

    const requiredSaving = Math.max(
        MIN_PASS_MOVEMENT_SAVING,
        alternativeCost * MIN_PASS_MOVEMENT_SAVING_RATIO
    );

    return alternativeCost - passCost >= requiredSaving;
}

function findLandRouteCost(
    start: WorldTile,
    end: WorldTile,
    grid: HexGrid<WorldTile>
): number {
    const count = grid.width * grid.height;
    const distances = new Float64Array(count);
    distances.fill(Number.POSITIVE_INFINITY);
    const queue: QueueEntry[] = [];
    const startIndex = coordinateIndex(start, grid.height);
    const endIndex = coordinateIndex(end, grid.height);

    distances[startIndex] = landMovementCost(start);
    push(queue, { index: startIndex, cost: distances[startIndex], tile: start });

    while (queue.length > 0) {
        const current = pop(queue);

        if (current.cost !== distances[current.index]) {
            continue;
        }

        if (current.index === endIndex) {
            return current.cost;
        }

        for (const neighbor of grid.getNeighbors(current.tile)) {
            if (
                neighbor.terrain === 'Water' ||
                neighbor.terrain === 'Mountain' ||
                !neighbor.traversable ||
                neighbor.movementCost === null
            ) {
                continue;
            }

            const neighborIndex = coordinateIndex(neighbor, grid.height);
            const candidateCost = current.cost + landMovementCost(neighbor);

            if (candidateCost >= distances[neighborIndex]) {
                continue;
            }

            distances[neighborIndex] = candidateCost;
            push(queue, {
                index: neighborIndex,
                cost: candidateCost,
                tile: neighbor
            });
        }
    }

    return Number.POSITIVE_INFINITY;
}

function coordinateIndex(tile: HexCoordinate, height: number): number {
    return tile.col * height + tile.row;
}

function push(queue: QueueEntry[], entry: QueueEntry): void {
    queue.push(entry);
    let index = queue.length - 1;

    while (index > 0) {
        const parent = Math.floor((index - 1) / 2);

        if (queue[parent].cost <= entry.cost) {
            break;
        }

        queue[index] = queue[parent];
        index = parent;
    }

    queue[index] = entry;
}

function pop(queue: QueueEntry[]): QueueEntry {
    const minimum = queue[0];
    const last = queue.pop()!;

    if (queue.length > 0) {
        let index = 0;

        while (true) {
            const left = index * 2 + 1;
            const right = left + 1;

            if (left >= queue.length) {
                break;
            }

            const child = right < queue.length &&
                queue[right].cost < queue[left].cost
                ? right
                : left;

            if (queue[child].cost >= last.cost) {
                break;
            }

            queue[index] = queue[child];
            index = child;
        }

        queue[index] = last;
    }

    return minimum;
}
