import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateGeographicRegions } from
    '../src/world/GeographicalRegions.ts';
import { HexGrid } from '../src/world/HexGrid.ts';
import { SettlementControlRegistry } from
    '../src/world/SettlementControl.ts';
import { WorldGenerator } from '../src/world/WorldGenerator.ts';

const STANDARD_SEEDS = Array.from(
    { length: 12 },
    (_, index) => `m61-region-${String(index + 1).padStart(2, '0')}`
);

const PHYSICAL_FIELDS = [
    'terrain',
    'continentalness',
    'elevation',
    'moisture',
    'temperature',
    'mountainFactor',
    'mountainRangeId',
    'mountainPassId',
    'isMountainPass',
    'traversable',
    'movementCost',
    'defenceModifier',
    'waterDepth',
    'slope',
    'riverFlow',
    'riverTo'
];

describe('Geographical region generation', () => {
    it('reproduces definitions, assignments, and settlements exactly', () => {
        const first = new WorldGenerator('region-repeatability')
            .generate(30, 24);
        const second = new WorldGenerator('region-repeatability')
            .generate(30, 24);

        assert.deepEqual(first.geographicRegions, second.geographicRegions);
        assert.deepEqual(
            first.tiles.map(tile => tile.geographicRegionId),
            second.tiles.map(tile => tile.geographicRegionId)
        );
        assert.deepEqual(first.locations, second.locations);
    });

    it('assigns every land tile once, leaves water unassigned, and is contiguous', () => {
        for (const seed of STANDARD_SEEDS) {
            const world = new WorldGenerator(seed).generate(30, 24);
            const grid = new HexGrid(world.width, world.height, world.tiles);
            const ids = new Set(world.geographicRegions.map(region => region.id));

            assert.equal(ids.size, world.geographicRegions.length);

            for (const tile of world.tiles) {
                if (tile.terrain === 'Water') {
                    assert.equal(tile.geographicRegionId, null);
                } else {
                    assert.ok(ids.has(tile.geographicRegionId));
                }
            }

            for (const region of world.geographicRegions) {
                const members = world.tiles.filter(tile =>
                    tile.geographicRegionId === region.id
                );
                const memberKeys = new Set(members.map(coordinateKey));
                const reached = flood(members[0], grid, tile =>
                    tile.geographicRegionId === region.id
                );

                assert.equal(memberKeys.size, members.length);
                assert.equal(region.tileCount, members.length);
                assert.equal(reached.size, members.length);
            }
        }
    });

    it('derives exact aggregate characteristics from member tiles', () => {
        const world = new WorldGenerator('region-aggregates').generate(30, 24);
        const grid = new HexGrid(world.width, world.height, world.tiles);

        for (const region of world.geographicRegions) {
            const members = world.tiles.filter(tile =>
                tile.geographicRegionId === region.id
            );
            const terrain = {
                Grassland: 0,
                Forest: 0,
                Mountain: 0,
                Water: 0
            };

            for (const tile of members) {
                terrain[tile.terrain]++;
            }

            assert.deepEqual(region.terrainComposition, terrain);
            assert.equal(
                region.averageElevation,
                average(members.map(tile => tile.elevation))
            );
            assert.equal(
                region.averageMoisture,
                average(members.map(tile => tile.moisture))
            );
            assert.equal(region.mountainTileCount, terrain.Mountain);
            assert.equal(
                region.riverTileCount,
                members.filter(tile =>
                    tile.riverFlow > 0 || tile.riverTo !== null
                ).length
            );
            assert.equal(
                region.coastalTileCount,
                members.filter(tile => grid.getNeighbors(tile)
                    .some(neighbor => neighbor.terrain === 'Water'))
                    .length
            );
        }
    });

    it('does not mutate physical geography or campaign zones when rerun', () => {
        const world = new WorldGenerator('region-non-mutation')
            .generate(30, 24);
        const grid = new HexGrid(world.width, world.height, world.tiles);
        const before = world.tiles.map(tile => ({
            campaignZone: tile.campaignZone,
            region: tile.region,
            physical: Object.fromEntries(PHYSICAL_FIELDS.map(field =>
                [field, structuredClone(tile[field])]
            ))
        }));

        generateGeographicRegions(world.seed, world.tiles, grid);

        assert.deepEqual(
            world.tiles.map(tile => ({
                campaignZone: tile.campaignZone,
                region: tile.region,
                physical: Object.fromEntries(PHYSICAL_FIELDS.map(field =>
                    [field, structuredClone(tile[field])]
                ))
            })),
            before
        );
    });

    it('keeps campaign zones and political ownership independent', () => {
        const world = new WorldGenerator('region-control-independence')
            .generate(30, 24);
        const registry = new SettlementControlRegistry(world.locations);
        const location = world.locations[0];
        const tile = world.tiles.find(candidate =>
            candidate.col === location.col && candidate.row === location.row
        );

        assert.ok(tile?.geographicRegionId);
        assert.equal(tile.region, tile.campaignZone);
        assert.equal(registry.get(location.id)?.controller, null);

        registry.claim(location, {
            position: { col: location.col, row: location.row },
            moving: false,
            hasPendingStep: false,
            hasMovementOrder: false
        });

        assert.equal(registry.get(location.id)?.controller, 'player');
        assert.equal(
            world.tiles.find(candidate => candidate === tile)
                ?.geographicRegionId,
            tile.geographicRegionId
        );
        assert.equal(tile.region, tile.campaignZone);
    });

    it('gives disconnected land and tiny islands deliberate separate regions', () => {
        const tiles = makeIslandWorld(10, 10);
        const grid = new HexGrid(10, 10, tiles);
        const regions = generateGeographicRegions('island-policy', tiles, grid);
        const island = grid.get(8, 8);
        const mainland = grid.get(2, 2);

        assert.equal(regions.length, 2);
        assert.ok(island.geographicRegionId);
        assert.ok(mainland.geographicRegionId);
        assert.notEqual(island.geographicRegionId, mainland.geographicRegionId);
        assert.equal(
            regions.find(region => region.id === island.geographicRegionId)
                ?.tileCount,
            1
        );
        assert.ok(tiles.filter(tile => tile.terrain === 'Water')
            .every(tile => tile.geographicRegionId === null));
    });

    it('scales across supported dimensions and differs from campaign bands', () => {
        const dimensions = [[10, 10], [20, 16], [30, 24], [40, 30]];

        for (const [width, height] of dimensions) {
            const world = new WorldGenerator(`region-scale-${width}`)
                .generate(width, height);

            assert.ok(world.geographicRegions.length >= 1);
            assert.ok(world.geographicRegions.every(region =>
                region.tileCount > 0
            ));
        }

        const worlds = STANDARD_SEEDS.map(seed =>
            new WorldGenerator(seed).generate(30, 24)
        );
        const crossesCampaignBoundary = worlds.some(world =>
            world.geographicRegions.some(region => {
                const zones = new Set(world.tiles
                    .filter(tile => tile.geographicRegionId === region.id)
                    .map(tile => tile.campaignZone));
                return zones.size > 1;
            })
        );

        assert.equal(crossesCampaignBoundary, true);
    });
});

function coordinateKey(tile) {
    return `${tile.col},${tile.row}`;
}

function flood(start, grid, predicate) {
    const reached = new Set([coordinateKey(start)]);
    const queue = [start];

    for (let cursor = 0; cursor < queue.length; cursor++) {
        for (const neighbor of grid.getNeighbors(queue[cursor])) {
            const key = coordinateKey(neighbor);
            if (predicate(neighbor) && !reached.has(key)) {
                reached.add(key);
                queue.push(neighbor);
            }
        }
    }

    return reached;
}

function average(values) {
    return values.reduce((total, value) => total + value, 0) / values.length;
}

function makeIslandWorld(width, height) {
    return Array.from({ length: width }, (_, col) =>
        Array.from({ length: height }, (_, row) => {
            const land = col >= 1 && col <= 4 && row >= 1 && row <= 4 ||
                col === 8 && row === 8;
            return {
                col,
                row,
                terrain: land ? 'Grassland' : 'Water',
                campaignZone: 'Neutral frontier',
                region: 'Neutral frontier',
                geographicRegionId: null,
                continentalness: land ? 0.7 : 0.2,
                elevation: land ? 0.55 : 0.2,
                moisture: 0.5,
                temperature: 0.5,
                mountainFactor: 0,
                mountainRangeId: null,
                mountainPassId: null,
                isMountainPass: false,
                traversable: land,
                movementCost: land ? 1 : null,
                defenceModifier: 0,
                waterDepth: land ? 0 : 0.6,
                slope: 0.1,
                riverFlow: 0,
                riverTo: null
            };
        })
    ).flat();
}
