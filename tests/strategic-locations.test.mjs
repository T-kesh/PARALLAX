import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HexGrid } from '../src/world/HexGrid.ts';
import { generateStrategicLocations, hexDistance } from '../src/world/StrategicLocations.ts';
import { WorldGenerator } from '../src/world/WorldGenerator.ts';

const SETTLEMENT_SPACING = {
    Hamlet: 3,
    Village: 4,
    Town: 5
};

const SEEDS = Array.from({ length: 27 }, (_, index) =>
    `settlement-validation-${String(index).padStart(2, '0')}`
);

function makeTiles(width, height, configure = () => ({})) {
    return Array.from({ length: width }, (_, col) =>
        Array.from({ length: height }, (_, row) => ({
            col,
            row,
            terrain: 'Grassland',
            region: col < width / 3
                ? 'Western homeland'
                : col < width * 2 / 3
                    ? 'Neutral frontier'
                    : 'Eastern homeland',
            continentalness: 0.7,
            elevation: 0.58,
            moisture: 0.6,
            temperature: 0.7,
            mountainFactor: 0.5,
            mountainRangeId: null,
            mountainPassId: null,
            isMountainPass: false,
            traversable: true,
            movementCost: 1,
            defenceModifier: 0,
            waterDepth: 0,
            slope: 0.1,
            riverFlow: 0,
            riverTo: null,
            ...configure(col, row)
        }))
    ).flat();
}

function settlementSignature(world) {
    return world.locations.map(location =>
        `${location.id}:${location.kind}:${location.settlementType}:` +
        `${location.col},${location.row}`
    ).join('|');
}

function assertValidLocations(world) {
    const grid = new HexGrid(world.width, world.height, world.tiles);
    const coordinates = new Set();
    const ids = new Set();

    for (const location of world.locations) {
        assert.ok(Number.isInteger(location.col));
        assert.ok(Number.isInteger(location.row));
        assert.ok(location.col >= 0 && location.col < world.width);
        assert.ok(location.row >= 0 && location.row < world.height);
        assert.equal(location.kind, 'settlement');
        assert.ok(['Hamlet', 'Village', 'Town'].includes(location.settlementType));
        assert.equal(
            location.id,
            `settlement-${location.col}-${location.row}`
        );
        assert.ok(!ids.has(location.id), `Duplicate ID ${location.id}`);
        ids.add(location.id);

        const key = `${location.col},${location.row}`;
        assert.ok(!coordinates.has(key), `Duplicate location at ${key}`);
        coordinates.add(key);

        const tile = grid.get(location.col, location.row);
        assert.ok(tile);
        assert.ok(tile.terrain === 'Grassland' || tile.terrain === 'Forest');
        assert.equal(tile.traversable, true);
        assert.ok(Number.isFinite(tile.movementCost));
        assert.ok(tile.movementCost >= 0);
        assert.ok(tile.elevation >= 0.4 && tile.elevation <= 0.9);
        assert.ok(tile.slope <= 0.85);

        const accessibleNeighbors = grid.getNeighbors(tile).filter(neighbor =>
            neighbor.traversable &&
            neighbor.terrain !== 'Water' &&
            neighbor.movementCost !== null
        );

        if (location.settlementType === 'Village') {
            assert.ok(accessibleNeighbors.length >= 3);
        } else if (location.settlementType === 'Town') {
            assert.ok(accessibleNeighbors.length >= 4);
            assert.ok(
                tile.riverFlow > 0 ||
                tile.riverTo !== null ||
                tile.mountainPassId !== null ||
                accessibleNeighbors.some(neighbor =>
                    neighbor.riverFlow > 0 ||
                    neighbor.riverTo?.col === tile.col &&
                        neighbor.riverTo.row === tile.row ||
                    neighbor.mountainPassId !== null
                ),
                `Town ${location.id} should have river or route access`
            );
        }
    }

    for (let first = 0; first < world.locations.length; first++) {
        for (let second = first + 1; second < world.locations.length; second++) {
            const a = world.locations[first];
            const b = world.locations[second];
            const spacing = Math.max(
                SETTLEMENT_SPACING[a.settlementType],
                SETTLEMENT_SPACING[b.settlementType]
            );

            assert.ok(
                hexDistance(a, b) >= spacing,
                `${a.id} and ${b.id} violate ${spacing}-hex spacing`
            );
        }
    }
}

describe('Strategic settlement generation', () => {
    it('places settlements only on valid land and respects map boundaries', () => {
        const width = 12;
        const height = 12;
        const edgeLand = new Set(['0,0', '1,0', '0,1']);
        const tiles = makeTiles(width, height, (col, row) =>
            edgeLand.has(`${col},${row}`)
                ? {}
                : {
                    terrain: col === 2 ? 'Mountain' : 'Water',
                    traversable: false,
                    movementCost: null
                }
        );
        const grid = new HexGrid(width, height, tiles);
        const locations = generateStrategicLocations(
            'edge-settlement-seed',
            tiles,
            grid
        );

        assert.ok(locations.length > 0);
        for (const location of locations) {
            assert.ok(edgeLand.has(`${location.col},${location.row}`));
            assert.ok(location.col >= 0 && location.col < width);
            assert.ok(location.row >= 0 && location.row < height);
        }
    });

    it('prefers accessible sites and requires strategic context for towns', () => {
        const tiles = makeTiles(30, 20, (col, row) => {
            const isRiverbank = row === 8;
            return {
                riverFlow: isRiverbank ? 0.65 : 0,
                riverTo: isRiverbank
                    ? { col, row: Math.min(row + 1, 19) }
                    : null
            };
        });
        const grid = new HexGrid(30, 20, tiles);
        const locations = generateStrategicLocations(
            'river-settlement-seed',
            tiles,
            grid
        );
        const towns = locations.filter(
            location => location.settlementType === 'Town'
        );

        assert.ok(towns.length > 0);
        for (const town of towns) {
            const tile = grid.get(town.col, town.row);
            assert.ok(tile.riverFlow > 0 || tile.riverTo !== null ||
                grid.getNeighbors(tile).some(neighbor =>
                    neighbor.riverFlow > 0 ||
                    neighbor.riverTo?.col === tile.col &&
                        neighbor.riverTo.row === tile.row
                ));
        }
    });

    it('produces valid, spaced, reproducible locations across 27 seeds and dimensions', () => {
        const signatures = new Set();

        for (let index = 0; index < SEEDS.length; index++) {
            const seed = SEEDS[index];
            const dimensions = [
                [20, 16],
                [30, 24],
                [40, 30]
            ][index % 3];
            const first = new WorldGenerator(seed)
                .generate(dimensions[0], dimensions[1]);
            const second = new WorldGenerator(seed)
                .generate(dimensions[0], dimensions[1]);

            assertValidLocations(first);
            assert.equal(settlementSignature(first), settlementSignature(second));
            signatures.add(settlementSignature(first));
        }

        assert.ok(signatures.size > 1, 'Different seeds should vary location layouts.');
    });

    it('scales settlement counts with map area without imposing regional quotas', () => {
        const dimensions = [
            [20, 16],
            [30, 24],
            [40, 30]
        ];
        const averages = dimensions.map(([width, height]) => {
            const counts = SEEDS.slice(0, 12).map(seed =>
                new WorldGenerator(seed).generate(width, height)
                    .locations.length
            );

            return counts.reduce((sum, count) => sum + count, 0) /
                counts.length;
        });

        assert.ok(averages[0] < averages[1]);
        assert.ok(averages[1] < averages[2]);

        const regionalDistributions = SEEDS.slice(0, 12).map(seed => {
            const world = new WorldGenerator(seed).generate(30, 24);
            const counts = new Map();
            const tileByCoordinate = new Map(world.tiles.map(tile =>
                [`${tile.col},${tile.row}`, tile]
            ));

            for (const location of world.locations) {
                const tile = tileByCoordinate.get(
                    `${location.col},${location.row}`
                );
                counts.set(tile.region, (counts.get(tile.region) ?? 0) + 1);
            }

            return [...counts.values()];
        });

        assert.ok(
            regionalDistributions.some(counts =>
                new Set(counts).size > 1
            ),
            'Settlement generation should not force equal regional totals.'
        );
    });

    it('uses hex distance for odd and even column spacing', () => {
        assert.equal(hexDistance({ col: 2, row: 2 }, { col: 3, row: 2 }), 1);
        assert.equal(hexDistance({ col: 2, row: 2 }, { col: 3, row: 3 }), 2);
        assert.equal(hexDistance({ col: 2, row: 2 }, { col: 4, row: 2 }), 2);

        const grid = new HexGrid(8, 8, makeTiles(8, 8));
        for (const tile of grid.getNeighbors({ col: 4, row: 3 })) {
            assert.equal(hexDistance({ col: 4, row: 3 }, tile), 1);
        }
        for (const tile of grid.getNeighbors({ col: 3, row: 3 })) {
            assert.equal(hexDistance({ col: 3, row: 3 }, tile), 1);
        }
    });
});
