import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HexGrid } from '../src/world/HexGrid.ts';
import { findHexPath } from '../src/world/HexPathfinding.ts';

function makeTiles(width, height, configure = () => ({})) {
    return Array.from({ length: width }, (_, col) =>
        Array.from({ length: height }, (_, row) => ({
            col,
            row,
            terrain: 'Grassland',
            traversable: true,
            movementCost: 1,
            ...configure(col, row)
        }))
    ).flat();
}

function coords(route) {
    return route.map(tile => `${tile.col},${tile.row}`);
}

function shortestHopDistance(grid, start, destination) {
    const key = tile => tile.col * grid.height + tile.row;
    const distances = new Map([[key(start), 0]]);
    const queue = [start];

    for (let index = 0; index < queue.length; index++) {
        const current = queue[index];

        if (current === destination) {
            return distances.get(key(current));
        }

        for (const neighbor of grid.getNeighbors(current)) {
            if (distances.has(key(neighbor))) {
                continue;
            }

            distances.set(key(neighbor), distances.get(key(current)) + 1);
            queue.push(neighbor);
        }
    }

    return Number.POSITIVE_INFINITY;
}

describe('Hex pathfinding', () => {
    it('finds a direct route through open terrain and reports entered-tile cost', () => {
        const tiles = makeTiles(5, 5);
        const grid = new HexGrid(5, 5, tiles);
        const start = grid.get(2, 2);
        const destination = grid.get(3, 2);
        destination.movementCost = 2.5;

        const result = findHexPath(grid, start, destination);

        assert.equal(result.status, 'found');
        assert.deepEqual(coords(result.route), ['2,2', '3,2']);
        assert.equal(result.totalMovementCost, 2.5);
        assert.equal(result.stepCount, 1);
    });

    it('prefers a longer cheap route over the shorter expensive corridors', () => {
        const width = 8;
        const height = 8;
        const tiles = makeTiles(width, height);
        const grid = new HexGrid(width, height, tiles);
        const start = grid.get(1, 3);
        const destination = grid.get(6, 3);
        const minimumHops = shortestHopDistance(grid, start, destination);

        for (const tile of tiles) {
            const fromStart = shortestHopDistance(grid, start, tile);
            const toDestination = shortestHopDistance(grid, tile, destination);

            if (
                tile !== start &&
                tile !== destination &&
                fromStart + toDestination === minimumHops
            ) {
                tile.movementCost = 100;
            }
        }

        const result = findHexPath(grid, start, destination);

        assert.equal(result.status, 'found');
        assert.ok(result.stepCount > minimumHops);
        assert.ok(result.totalMovementCost < 100);
        assert.equal(
            result.totalMovementCost,
            result.route.slice(1).reduce(
                (cost, tile) => cost + tile.movementCost,
                0
            )
        );
    });

    it('routes through an explicitly traversable mountain pass only', () => {
        const width = 7;
        const height = 7;
        const tiles = makeTiles(width, height, (col, row) => {
            if (col !== 3) {
                return {};
            }

            return row === 3
                ? {
                    terrain: 'Mountain',
                    traversable: true,
                    movementCost: 2.75,
                    isMountainPass: true
                }
                : {
                    terrain: 'Mountain',
                    traversable: false,
                    movementCost: null
                };
        });
        const grid = new HexGrid(width, height, tiles);
        const result = findHexPath(
            grid,
            grid.get(1, 3),
            grid.get(5, 3)
        );

        assert.equal(result.status, 'found');
        assert.ok(result.route.includes(grid.get(3, 3)));
        assert.ok(result.route.every(tile =>
            tile.terrain !== 'Mountain' || tile.isMountainPass
        ));
        assert.equal(result.totalMovementCost, 5.75);
    });

    it('respects water and other non-traversable tiles', () => {
        const tiles = makeTiles(6, 6, (col, row) =>
            col === 3 && row !== 2
                ? {
                    terrain: 'Water',
                    traversable: false,
                    movementCost: null
                }
                : {}
        );
        const grid = new HexGrid(6, 6, tiles);
        const result = findHexPath(grid, grid.get(1, 2), grid.get(4, 2));

        assert.equal(result.status, 'found');
        assert.ok(result.route.every(tile => tile.terrain !== 'Water'));

        grid.get(3, 2).traversable = false;

        const blockedResult = findHexPath(
            grid,
            grid.get(1, 2),
            grid.get(4, 2)
        );
        assert.equal(blockedResult.status, 'unreachable');
        assert.ok(blockedResult.route.length === 0);
    });

    it('reports unreachable destinations without crossing impassable terrain', () => {
        const tiles = makeTiles(5, 5, col =>
            col === 2
                ? {
                    terrain: 'Mountain',
                    traversable: false,
                    movementCost: null
                }
                : {}
        );
        const grid = new HexGrid(5, 5, tiles);

        const result = findHexPath(grid, grid.get(0, 2), grid.get(4, 2));

        assert.equal(result.status, 'unreachable');
        assert.deepEqual(result.route, []);
        assert.equal(result.totalMovementCost, null);
    });

    it('handles identical, invalid, and blocked endpoint coordinates safely', () => {
        const tiles = makeTiles(4, 3, (col, row) =>
            col === 3 && row === 2
                ? { traversable: false, movementCost: null }
                : {}
        );
        const grid = new HexGrid(4, 3, tiles);
        const same = grid.get(2, 1);

        const sameResult = findHexPath(grid, same, same);
        assert.equal(sameResult.status, 'found');
        assert.deepEqual(coords(sameResult.route), ['2,1']);
        assert.equal(sameResult.totalMovementCost, 0);
        assert.equal(sameResult.stepCount, 0);

        assert.equal(
            findHexPath(grid, { col: -1, row: 1 }, same).status,
            'invalid-coordinate'
        );
        assert.equal(
            findHexPath(grid, same, { col: 4, row: 1 }).status,
            'invalid-coordinate'
        );
        assert.equal(
            findHexPath(grid, { col: 3, row: 2 }, same).status,
            'blocked-start'
        );
        assert.equal(
            findHexPath(grid, same, { col: 3, row: 2 }).status,
            'blocked-destination'
        );
    });

    it('returns the same route when equal-cost alternatives exist', () => {
        const tiles = makeTiles(7, 7);
        const grid = new HexGrid(7, 7, tiles);
        const start = { col: 1, row: 3 };
        const destination = { col: 5, row: 3 };
        const first = findHexPath(grid, start, destination);
        const second = findHexPath(grid, start, destination);

        assert.equal(first.status, 'found');
        assert.deepEqual(coords(first.route), coords(second.route));
    });

    it('works on different dimensions and along map edges', () => {
        const narrowGrid = new HexGrid(3, 2, makeTiles(3, 2));
        const wideGrid = new HexGrid(9, 4, makeTiles(9, 4));
        const narrowResult = findHexPath(
            narrowGrid,
            { col: 0, row: 0 },
            { col: 2, row: 1 }
        );
        const wideResult = findHexPath(
            wideGrid,
            { col: 0, row: 3 },
            { col: 8, row: 0 }
        );

        assert.equal(narrowResult.status, 'found');
        assert.equal(wideResult.status, 'found');
        assert.deepEqual(coords(narrowResult.route)[0], '0,0');
        assert.deepEqual(coords(narrowResult.route).at(-1), '2,1');
        assert.deepEqual(coords(wideResult.route)[0], '0,3');
        assert.deepEqual(coords(wideResult.route).at(-1), '8,0');
    });
});
