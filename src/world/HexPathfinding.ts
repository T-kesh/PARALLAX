import type { HexCoordinate, HexGrid } from './HexGrid';

export interface PathfindingTile extends HexCoordinate {
    traversable: boolean;
    movementCost: number | null;
}

export interface HexPathSuccess<T extends PathfindingTile> {
    status: 'found';
    route: readonly T[];
    totalMovementCost: number;
    stepCount: number;
}

export interface HexPathFailure {
    status:
        | 'invalid-coordinate'
        | 'blocked-start'
        | 'blocked-destination'
        | 'unreachable';
    route: readonly [];
    totalMovementCost: null;
    stepCount: 0;
}

export type HexPathResult<T extends PathfindingTile> =
    | HexPathSuccess<T>
    | HexPathFailure;

interface QueueEntry<T extends PathfindingTile> {
    index: number;
    cost: number;
    tile: T;
}

/**
 * Finds a minimum-cost route. Each entered tile charges its movementCost;
 * the starting tile is not charged.
 */
export function findHexPath<T extends PathfindingTile>(
    grid: HexGrid<T>,
    start: HexCoordinate,
    destination: HexCoordinate
): HexPathResult<T> {
    const startTile = grid.get(start.col, start.row);
    const destinationTile = grid.get(destination.col, destination.row);

    if (!startTile || !destinationTile) {
        return failure('invalid-coordinate');
    }

    if (!isTraversable(startTile)) {
        return failure('blocked-start');
    }

    if (!isTraversable(destinationTile)) {
        return failure('blocked-destination');
    }

    const startIndex = coordinateIndex(startTile, grid.height);
    const destinationIndex = coordinateIndex(destinationTile, grid.height);

    if (startIndex === destinationIndex) {
        return {
            status: 'found',
            route: [startTile],
            totalMovementCost: 0,
            stepCount: 0
        };
    }

    const distances = new Float64Array(grid.width * grid.height);
    distances.fill(Number.POSITIVE_INFINITY);
    const previous = new Int32Array(grid.width * grid.height);
    previous.fill(-1);
    const queue: QueueEntry<T>[] = [];

    distances[startIndex] = 0;
    push(queue, { index: startIndex, cost: 0, tile: startTile });

    while (queue.length > 0) {
        const current = pop(queue);

        if (current.cost !== distances[current.index]) {
            continue;
        }

        if (current.index === destinationIndex) {
            break;
        }

        for (const neighbor of grid.getNeighbors(current.tile)) {
            if (!isTraversable(neighbor)) {
                continue;
            }

            const neighborIndex = coordinateIndex(neighbor, grid.height);
            const candidateCost = current.cost + neighbor.movementCost;

            if (candidateCost >= distances[neighborIndex]) {
                continue;
            }

            distances[neighborIndex] = candidateCost;
            previous[neighborIndex] = current.index;
            push(queue, {
                index: neighborIndex,
                cost: candidateCost,
                tile: neighbor
            });
        }
    }

    if (!Number.isFinite(distances[destinationIndex])) {
        return failure('unreachable');
    }

    const route: T[] = [];
    let currentIndex = destinationIndex;

    while (currentIndex >= 0) {
        const col = Math.floor(currentIndex / grid.height);
        const row = currentIndex % grid.height;
        const tile = grid.get(col, row);

        if (!tile) {
            return failure('unreachable');
        }

        route.push(tile);

        if (currentIndex === startIndex) {
            break;
        }

        currentIndex = previous[currentIndex];
    }

    if (coordinateIndex(route[route.length - 1], grid.height) !== startIndex) {
        return failure('unreachable');
    }

    route.reverse();

    return {
        status: 'found',
        route,
        totalMovementCost: distances[destinationIndex],
        stepCount: route.length - 1
    };
}

function isTraversable<T extends PathfindingTile>(
    tile: T
): tile is T & { movementCost: number } {
    return tile.traversable &&
        tile.movementCost !== null &&
        Number.isFinite(tile.movementCost) &&
        tile.movementCost >= 0;
}

function coordinateIndex(tile: HexCoordinate, height: number): number {
    return tile.col * height + tile.row;
}

function comesBefore<T extends PathfindingTile>(
    first: QueueEntry<T>,
    second: QueueEntry<T>
): boolean {
    return first.cost < second.cost ||
        (first.cost === second.cost && first.index < second.index);
}

function push<T extends PathfindingTile>(
    queue: QueueEntry<T>[],
    entry: QueueEntry<T>
): void {
    queue.push(entry);
    let index = queue.length - 1;

    while (index > 0) {
        const parent = Math.floor((index - 1) / 2);

        if (comesBefore(queue[parent], entry)) {
            break;
        }

        queue[index] = queue[parent];
        index = parent;
    }

    queue[index] = entry;
}

function pop<T extends PathfindingTile>(
    queue: QueueEntry<T>[]
): QueueEntry<T> {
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
                comesBefore(queue[right], queue[left])
                ? right
                : left;

            if (comesBefore(last, queue[child])) {
                break;
            }

            queue[index] = queue[child];
            index = child;
        }

        queue[index] = last;
    }

    return minimum;
}

function failure(status: HexPathFailure['status']): HexPathFailure {
    return {
        status,
        route: [],
        totalMovementCost: null,
        stepCount: 0
    };
}
