import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HexGrid } from '../src/world/HexGrid.ts';
import { assignStrategicGeography } from '../src/world/StrategicGeography.ts';
import { WorldGenerator } from '../src/world/WorldGenerator.ts';

function makeTiles(width, height) {
    return Array.from({ length: width }, (_, col) =>
        Array.from({ length: height }, (_, row) => ({ col, row }))
    ).flat();
}

function coordinates(tiles) {
    return tiles.map(({ col, row }) => `${col},${row}`);
}

describe('HexGrid odd-column adjacency', () => {
    it('returns the six ordered neighbors for even and odd columns', () => {
        const grid = new HexGrid(5, 5, makeTiles(5, 5));

        assert.deepEqual(coordinates(grid.getNeighbors({ col: 2, row: 2 })), [
            '2,1', '3,1', '3,2', '2,3', '1,2', '1,1'
        ]);
        assert.deepEqual(coordinates(grid.getNeighbors({ col: 3, row: 2 })), [
            '3,1', '4,2', '4,3', '3,3', '2,3', '2,2'
        ]);
        assert.deepEqual(
            grid.getNeighborEntries({ col: 3, row: 2 }).map(entry => entry.direction),
            [0, 1, 2, 3, 4, 5]
        );
    });

    it('clips neighbors at edges and corners without duplicates', () => {
        const grid = new HexGrid(5, 5, makeTiles(5, 5));
        const northWest = grid.getNeighbors({ col: 0, row: 0 });
        const southEast = grid.getNeighbors({ col: 4, row: 4 });

        assert.deepEqual(coordinates(northWest), ['1,0', '0,1']);
        assert.equal(southEast.length, 3);
        assert.equal(new Set(coordinates(southEast)).size, southEast.length);
    });

    it('supports sparse lookups and rejects invalid duplicate coordinates', () => {
        const tiles = [{ col: 1, row: 1 }, { col: 2, row: 1 }];
        const grid = new HexGrid(4, 4, tiles);

        assert.equal(grid.get(1, 1), tiles[0]);
        assert.equal(grid.get(0, 0), undefined);
        assert.equal(grid.get(-1, 1), undefined);
        assert.equal(grid.getNeighbors({ col: 1, row: 1 }).length, 1);
        assert.throws(
            () => new HexGrid(2, 2, [{ col: 0, row: 0 }, { col: 0, row: 0 }]),
            /Duplicate hex coordinate/
        );
        assert.throws(
            () => new HexGrid(2, 2, [{ col: 2, row: 0 }]),
            /out of bounds/
        );
    });
});

describe('Strategic mountain geography', () => {
    it('creates a pass that crosses a mountain wall with land approaches', () => {
        const width = 7;
        const height = 7;
        const tiles = makeSyntheticTiles(width, height, (col, row) =>
            col === 3
        );
        for (const tile of tiles) {
            if (tile.terrain === 'Mountain') {
                tile.elevation = tile.row === 3 ? 0.7 : 0.8;
                tile.slope = 0.1;
            } else if (tile.col === 2 || tile.col === 4) {
                tile.elevation = 0.75;
            }
        }
        const grid = new HexGrid(width, height, tiles);

        assignStrategicGeography(tiles, grid);

        const passes = tiles.filter(tile => tile.isMountainPass);
        assert.ok(passes.length >= 1);

        const passId = passes[0].mountainPassId;
        assert.ok(passId !== null);
        assert.ok(passes.every(tile => tile.mountainPassId === passId));

        const passApproaches = tiles.filter(
            tile => tile.mountainPassId === passId &&
                tile.terrain !== 'Mountain'
        );
        assert.ok(passApproaches.length >= 2);
    });

    it('prunes isolated mountain components and reproduces seed geography', () => {
        const isolated = makeSyntheticTiles(7, 7, (col, row) =>
            (col === 3 && row === 3) ||
            (col === 5 && row === 5)
        );
        const isolatedGrid = new HexGrid(7, 7, isolated);

        assignStrategicGeography(isolated, isolatedGrid);

        assert.equal(
            isolated.filter(tile => tile.terrain === 'Mountain').length,
            0
        );

        const first = new WorldGenerator('pass-determinism-test')
            .generate(30, 24);
        const second = new WorldGenerator('pass-determinism-test')
            .generate(30, 24);
        const signature = world =>
            world.tiles.map(tile =>
                `${tile.terrain}:${tile.mountainRangeId}:${tile.mountainPassId}`
            ).join('|');

        assert.equal(signature(first), signature(second));
    });
});

function makeSyntheticTiles(width, height, mountainPredicate) {
    return Array.from({ length: width }, (_, col) =>
        Array.from({ length: height }, (_, row) => ({
            col,
            row,
            terrain: mountainPredicate(col, row) ? 'Mountain' : 'Grassland',
            region: 'Neutral frontier',
            continentalness: 0.7,
            elevation: mountainPredicate(col, row) ? 0.8 : 0.6,
            moisture: 0.5,
            temperature: 0.5,
            mountainFactor: 0.8,
            mountainRangeId: null,
            mountainPassId: null,
            isMountainPass: false,
            traversable: !mountainPredicate(col, row),
            movementCost: mountainPredicate(col, row) ? null : 1,
            defenceModifier: 0,
            waterDepth: 0,
            slope: mountainPredicate(col, row) ? 0.5 : 0.1,
            riverFlow: 0,
            riverTo: null
        }))
    ).flat();
}
