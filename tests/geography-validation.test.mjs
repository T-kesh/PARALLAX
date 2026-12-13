import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { describe, it } from 'node:test';
import { HexGrid } from '../src/world/HexGrid.ts';
import { assignStrategicGeography } from '../src/world/StrategicGeography.ts';
import { WorldGenerator } from '../src/world/WorldGenerator.ts';

const SEEDS = [
    ...Array.from({ length: 20 }, (_, index) =>
        `geography-audit-${String(index).padStart(3, '0')}`
    ),
    'geography-audit-041',
    'geography-audit-056',
    'geography-audit-080',
    'geography-audit-083',
    'geography-audit-084',
    'geography-audit-098',
    'geography-audit-minimum-dimension'
];

const DIMENSIONS = [
    [20, 16],
    [30, 24],
    [40, 30]
];

function coordinateKey(tile, height) {
    return tile.col * height + tile.row;
}

function makeTiles(width, height, terrainAt = () => 'Grassland') {
    return Array.from({ length: width }, (_, col) =>
        Array.from({ length: height }, (_, row) => {
            const terrain = terrainAt(col, row);
            const isMountain = terrain === 'Mountain';

            return {
                col,
                row,
                terrain,
                region: 'Neutral frontier',
                continentalness: 0.7,
                elevation: isMountain ? 0.8 : 0.6,
                moisture: 0.5,
                temperature: 0.5,
                mountainFactor: 0.8,
                mountainRangeId: null,
                mountainPassId: null,
                isMountainPass: false,
                traversable: !isMountain && terrain !== 'Water',
                movementCost: isMountain || terrain === 'Water' ? null : 1,
                defenceModifier: 0,
                waterDepth: 0,
                slope: isMountain ? 0.5 : 0.1,
                riverFlow: 0,
                riverTo: null
            };
        })
    ).flat();
}

function connectedComponents(tiles, grid, predicate) {
    const visited = new Set();
    const components = [];

    for (const tile of tiles) {
        const index = coordinateKey(tile, grid.height);

        if (!predicate(tile) || visited.has(index)) {
            continue;
        }

        const component = [];
        const stack = [tile];
        visited.add(index);

        while (stack.length > 0) {
            const current = stack.pop();
            component.push(current);

            for (const neighbor of grid.getNeighbors(current)) {
                const neighborIndex = coordinateKey(neighbor, grid.height);

                if (predicate(neighbor) && !visited.has(neighborIndex)) {
                    visited.add(neighborIndex);
                    stack.push(neighbor);
                }
            }
        }

        components.push(component);
    }

    return components;
}

function shortestHopDistance(start, goal, grid, predicate) {
    const visited = new Set([coordinateKey(start, grid.height)]);
    const queue = [{ tile: start, distance: 0 }];

    for (let index = 0; index < queue.length; index++) {
        const current = queue[index];

        if (current.tile === goal) {
            return current.distance;
        }

        for (const neighbor of grid.getNeighbors(current.tile)) {
            const neighborKey = coordinateKey(neighbor, grid.height);

            if (predicate(neighbor) && !visited.has(neighborKey)) {
                visited.add(neighborKey);
                queue.push({ tile: neighbor, distance: current.distance + 1 });
            }
        }
    }

    return undefined;
}

function weightedRouteCost(start, goal, grid, predicate, tileCost) {
    const distances = new Float64Array(grid.width * grid.height);
    distances.fill(Number.POSITIVE_INFINITY);
    const startIndex = coordinateKey(start, grid.height);
    const goalIndex = coordinateKey(goal, grid.height);
    const queue = [];

    distances[startIndex] = tileCost(start);
    pushCostEntry(queue, {
        index: startIndex,
        cost: distances[startIndex],
        tile: start
    });

    while (queue.length > 0) {
        const current = popCostEntry(queue);

        if (current.cost !== distances[current.index]) {
            continue;
        }

        if (current.index === goalIndex) {
            return current.cost;
        }

        for (const neighbor of grid.getNeighbors(current.tile)) {
            if (!predicate(neighbor)) {
                continue;
            }

            const neighborIndex = coordinateKey(neighbor, grid.height);
            const candidateCost = current.cost + tileCost(neighbor);

            if (candidateCost >= distances[neighborIndex]) {
                continue;
            }

            distances[neighborIndex] = candidateCost;
            pushCostEntry(queue, {
                index: neighborIndex,
                cost: candidateCost,
                tile: neighbor
            });
        }
    }

    return Number.POSITIVE_INFINITY;
}

function pushCostEntry(queue, entry) {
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

function popCostEntry(queue) {
    const minimum = queue[0];
    const last = queue.pop();

    if (queue.length > 0 && last) {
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

function makeMountainWall({
    width = 7,
    height = 7,
    column = 3,
    firstMountainRow = 0,
    lastMountainRow = height - 1,
    saddleRows = [],
    saddleElevation = 0.7,
    ridgeElevation = 0.8,
    approachElevation = 0.75
} = {}) {
    const saddleRowSet = new Set(saddleRows);
    const tiles = makeTiles(width, height, (col, row) =>
        col === column &&
        row >= firstMountainRow &&
        row <= lastMountainRow
            ? 'Mountain'
            : 'Grassland'
    );

    for (const tile of tiles) {
        if (tile.terrain === 'Mountain') {
            tile.elevation = saddleRowSet.has(tile.row)
                ? saddleElevation
                : ridgeElevation;
            tile.slope = 0.1;
        } else if (Math.abs(tile.col - column) === 1) {
            tile.elevation = approachElevation;
            tile.slope = 0.1;
        }
    }

    return tiles;
}

function hasIndependentLocalSaddle(route, rangeId, crossesColumns, grid) {
    return route.some(tile => {
        let lowerSideHighest = Number.NEGATIVE_INFINITY;
        let upperSideHighest = Number.NEGATIVE_INFINITY;

        for (const neighbor of grid.getNeighbors(tile)) {
            if (
                neighbor.terrain !== 'Mountain' ||
                neighbor.mountainRangeId !== rangeId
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

        return Math.min(lowerSideHighest, upperSideHighest) -
            tile.elevation >= 0.015;
    });
}

function validateRanges(tiles, grid) {
    const mountains = tiles.filter(tile => tile.terrain === 'Mountain');
    const ranges = connectedComponents(
        tiles,
        grid,
        tile => tile.terrain === 'Mountain'
    );
    const rangeIds = new Set();

    for (const tile of tiles) {
        assert.equal(
            tile.mountainRangeId === null,
            tile.terrain !== 'Mountain',
            `Range ID/terrain mismatch at ${tile.col},${tile.row}`
        );
    }

    for (const range of ranges) {
        const ids = new Set(range.map(tile => tile.mountainRangeId));

        assert.equal(ids.size, 1, 'A connected range must have one range ID.');
        assert.notEqual(range[0].mountainRangeId, null);
        assert.ok(
            !rangeIds.has(range[0].mountainRangeId),
            'Disconnected components must not share a range ID.'
        );
        rangeIds.add(range[0].mountainRangeId);

        for (const tile of range) {
            assert.equal(
                grid.get(tile.col, tile.row),
                tile,
                'Range membership must refer to an in-bounds grid tile.'
            );
        }
    }

    assert.equal(ranges.flat().length, mountains.length);

    return ranges;
}

function validatePasses(tiles, grid) {
    const passes = new Map();

    for (const tile of tiles) {
        assert.equal(
            tile.isMountainPass,
            tile.terrain === 'Mountain' && tile.mountainPassId !== null,
            `Pass marker/terrain mismatch at ${tile.col},${tile.row}`
        );

        if (tile.mountainPassId === null) {
            continue;
        }

        const members = passes.get(tile.mountainPassId) ?? [];
        members.push(tile);
        passes.set(tile.mountainPassId, members);
    }

    for (const [passId, members] of passes) {
        const mountainTiles = members.filter(tile => tile.isMountainPass);
        const approaches = members.filter(tile => !tile.isMountainPass);

        assert.ok(mountainTiles.length > 0, `Pass ${passId} has no mountain route.`);
        assert.ok(approaches.length >= 2, `Pass ${passId} needs both approaches.`);

        const rangeIds = new Set(
            mountainTiles.map(tile => tile.mountainRangeId)
        );
        assert.equal(rangeIds.size, 1, `Pass ${passId} crosses multiple ranges.`);
        const rangeId = [...rangeIds][0];
        assert.notEqual(rangeId, null);

        const rangeTiles = tiles.filter(tile =>
            tile.terrain === 'Mountain' &&
            tile.mountainRangeId === rangeId
        );
        const colSpan = Math.max(...rangeTiles.map(tile => tile.col)) -
            Math.min(...rangeTiles.map(tile => tile.col));
        const rowSpan = Math.max(...rangeTiles.map(tile => tile.row)) -
            Math.min(...rangeTiles.map(tile => tile.row));
        const crossesColumns = colSpan <= rowSpan;

        assert.ok(
            hasIndependentLocalSaddle(
                mountainTiles,
                rangeId,
                crossesColumns,
                grid
            ),
            `Pass ${passId} must cross a local saddle with higher flanking ridges.`
        );

        for (const tile of members) {
            assert.equal(
                grid.get(tile.col, tile.row),
                tile,
                `Pass ${passId} contains an invalid coordinate.`
            );
            assert.notEqual(tile.terrain, 'Water');
        }

        for (const tile of mountainTiles) {
            assert.equal(tile.terrain, 'Mountain');
            assert.equal(tile.traversable, true);
            assert.ok(Number.isFinite(tile.movementCost));
            assert.ok(tile.movementCost > 0);
        }

        for (const tile of approaches) {
            assert.ok(tile.terrain === 'Grassland' || tile.terrain === 'Forest');
            assert.equal(tile.traversable, true);
            assert.ok(Number.isFinite(tile.movementCost));
            assert.ok(tile.movementCost > 0);
        }

        for (const tile of members) {
            for (const neighbor of grid.getNeighbors(tile)) {
                if (neighbor.mountainPassId === passId) {
                    assert.ok(
                        Math.abs(tile.elevation - neighbor.elevation) <= 0.16,
                        `Pass ${passId} has a steep elevation step.`
                    );
                }
            }
        }

        const passCost = members.reduce(
            (cost, tile) => cost + tile.movementCost,
            0
        );
        const alternativeCost = weightedRouteCost(
            approaches[0],
            approaches[approaches.length - 1],
            grid,
            tile => tile.terrain !== 'Water' &&
                tile.terrain !== 'Mountain' &&
                tile.traversable &&
                tile.movementCost !== null,
            tile => tile.movementCost
        );

        assert.ok(Number.isFinite(passCost));
        if (Number.isFinite(alternativeCost)) {
            assert.ok(
                alternativeCost - passCost >=
                    Math.max(1, alternativeCost * 0.1),
                `Pass ${passId} must beat the weighted land alternative meaningfully.`
            );
        }

        const memberKeys = new Set(
            members.map(tile => coordinateKey(tile, grid.height))
        );
        assert.equal(memberKeys.size, members.length);

        const reached = new Set();
        const stack = [members[0]];

        while (stack.length > 0) {
            const current = stack.pop();
            const currentKey = coordinateKey(current, grid.height);

            if (reached.has(currentKey)) {
                continue;
            }

            reached.add(currentKey);

            for (const neighbor of grid.getNeighbors(current)) {
                if (
                    neighbor.mountainPassId === passId &&
                    !reached.has(coordinateKey(neighbor, grid.height))
                ) {
                    stack.push(neighbor);
                }
            }
        }

        assert.equal(
            reached.size,
            members.length,
            `Pass ${passId} markers must form one continuous hex route.`
        );
    }

    return passes;
}

function analyzeWorld(world) {
    const { tiles, width, height } = world;
    const grid = new HexGrid(width, height, tiles);
    const ranges = validateRanges(tiles, grid);
    const passes = validatePasses(tiles, grid);
    assert.ok(
        ranges.every(range => range.length >= 3),
        'Generated mountain components smaller than three tiles should be pruned.'
    );
    const baselineLandRegions = connectedComponents(
        tiles,
        grid,
        tile => tile.traversable && tile.terrain !== 'Mountain'
    );
    const landRegionByTile = new Map();

    baselineLandRegions.forEach((region, regionId) => {
        for (const tile of region) {
            landRegionByTile.set(coordinateKey(tile, height), regionId);
        }
    });

    let passTiles = 0;
    let passApproaches = 0;
    let regionsConnectedByPasses = 0;
    let passesShorteningLandRoutes = 0;
    let passesWithLandAlternatives = 0;
    let totalMovementSaving = 0;
    let minimumMovementSaving = Number.POSITIVE_INFINITY;
    let maximumMovementSaving = Number.NEGATIVE_INFINITY;
    let lowElevationRoutes = 0;

    for (const [passId, members] of passes) {
        const route = members.filter(tile => tile.isMountainPass);
        const approaches = members.filter(tile => !tile.isMountainPass);
        passTiles += route.length;
        passApproaches += approaches.length;

        const approachRegions = new Set(
            approaches
                .map(tile => landRegionByTile.get(coordinateKey(tile, height)))
                .filter(regionId => regionId !== undefined)
        );
        regionsConnectedByPasses += Math.max(0, approachRegions.size - 1);

        const startApproach = approaches[0];
        const endApproach = approaches[approaches.length - 1];
        const routeHops = shortestHopDistance(
            startApproach,
            endApproach,
            grid,
            tile => tile.mountainPassId === passId
        );
        const landHops = shortestHopDistance(
            startApproach,
            endApproach,
            grid,
            tile => tile.traversable && tile.terrain !== 'Mountain'
        );

        assert.notEqual(routeHops, undefined);

        if (landHops === undefined || routeHops < landHops) {
            passesShorteningLandRoutes++;
        }

        const passMovementCost = members.reduce(
            (cost, tile) => cost + tile.movementCost,
            0
        );
        const landMovementCost = weightedRouteCost(
            startApproach,
            endApproach,
            grid,
            tile => tile.traversable && tile.terrain !== 'Mountain' &&
                tile.terrain !== 'Water' &&
                tile.movementCost !== null,
            tile => tile.movementCost
        );

        if (Number.isFinite(landMovementCost)) {
            const saving = landMovementCost - passMovementCost;
            passesWithLandAlternatives++;
            totalMovementSaving += saving;
            minimumMovementSaving = Math.min(minimumMovementSaving, saving);
            maximumMovementSaving = Math.max(maximumMovementSaving, saving);
        }

        const rangeId = route[0].mountainRangeId;
        const otherRangeTiles = tiles.filter(tile =>
            tile.terrain === 'Mountain' &&
            tile.mountainRangeId === rangeId &&
            !tile.isMountainPass
        );

        if (otherRangeTiles.length > 0) {
            const routeMean = route.reduce(
                (sum, tile) => sum + tile.elevation,
                0
            ) / route.length;
            const otherMean = otherRangeTiles.reduce(
                (sum, tile) => sum + tile.elevation,
                0
            ) / otherRangeTiles.length;

            if (routeMean < otherMean) {
                lowElevationRoutes++;
            }
        }
    }

    return {
        tiles: tiles.length,
        mountainTiles: tiles.filter(tile => tile.terrain === 'Mountain').length,
        ranges: ranges.length,
        passes: passes.size,
        rangesUnderSix: ranges.filter(range => range.length < 6).length,
        largestRangeTiles: ranges.reduce(
            (largest, range) => Math.max(largest, range.length),
            0
        ),
        isolatedMountainTiles: ranges.filter(range => range.length === 1)
            .reduce((sum, range) => sum + range.length, 0),
        passTiles,
        passApproaches,
        regionsConnectedByPasses,
        passesShorteningLandRoutes,
        passesWithLandAlternatives,
        totalMovementSaving,
        minimumMovementSaving: Number.isFinite(minimumMovementSaving)
            ? minimumMovementSaving
            : null,
        maximumMovementSaving: Number.isFinite(maximumMovementSaving)
            ? maximumMovementSaving
            : null,
        traversableRegionsAfterPasses: connectedComponents(
            tiles,
            grid,
            tile => tile.traversable
        ).length,
        lowElevationRoutes
    };
}

describe('Multi-seed geography validation', () => {
    it('preserves connected ranges, valid pass routes, and deterministic world data', t => {
        assert.equal(new Set(SEEDS).size, SEEDS.length);

        const stats = [];
        let totalGenerationMs = 0;

        for (let index = 0; index < SEEDS.length; index++) {
            const seed = SEEDS[index];
            const [width, height] = seed === 'geography-audit-minimum-dimension'
                ? [10, 10]
                : DIMENSIONS[index % DIMENSIONS.length];
            const startedAt = performance.now();
            const first = new WorldGenerator(seed, { geographyVersion: 1 }).generate(width, height);
            const second = new WorldGenerator(seed, { geographyVersion: 1 }).generate(width, height);
            totalGenerationMs += performance.now() - startedAt;

            assert.deepEqual(
                first,
                second,
                `World generation must be deterministic for ${seed}.`
            );

            stats.push({
                seed,
                width,
                height,
                ...analyzeWorld(first)
            });
        }

        const total = field => stats.reduce((sum, item) => sum + item[field], 0);
        const aggregate = {
            seeds: stats.length,
            totalTiles: total('tiles'),
            mountainTiles: total('mountainTiles'),
            ranges: total('ranges'),
            passes: total('passes'),
            isolatedMountainTiles: total('isolatedMountainTiles'),
            passTiles: total('passTiles'),
            passApproaches: total('passApproaches'),
            regionsConnectedByPasses: total('regionsConnectedByPasses'),
            passesShorteningLandRoutes: total('passesShorteningLandRoutes'),
            passesWithLandAlternatives: total('passesWithLandAlternatives'),
            totalMovementSaving: total('totalMovementSaving'),
            passesWithLowerMeanElevation: total('lowElevationRoutes'),
            rangesUnderSix: total('rangesUnderSix'),
            multipleRangeWorlds: stats.filter(item => item.ranges > 1).length,
            mountainTileMinimum: Math.min(...stats.map(item => item.mountainTiles)),
            mountainTileMaximum: Math.max(...stats.map(item => item.mountainTiles)),
            largestRange: Math.max(...stats.map(item => item.largestRangeTiles)),
            minimumPassMovementSaving: Math.min(
                ...stats.flatMap(item =>
                    item.minimumMovementSaving === null
                        ? []
                        : [item.minimumMovementSaving]
                )
            ),
            maximumPassMovementSaving: Math.max(
                ...stats.map(item => item.maximumMovementSaving ?? 0)
            ),
            averageGenerationMs:
                totalGenerationMs / (stats.length * 2)
        };

        t.diagnostic(
            `Aggregate metrics: ${JSON.stringify(aggregate)}`
        );
        t.diagnostic(
            `Per-world metrics: ${JSON.stringify(stats)}`
        );
    });
});

describe('Synthetic geography boundary cases', () => {
    it('leaves a world without mountains without ranges or passes', () => {
        const tiles = makeTiles(8, 8);
        const grid = new HexGrid(8, 8, tiles);

        assignStrategicGeography(tiles, grid);

        assert.ok(tiles.every(tile =>
            tile.terrain !== 'Mountain' &&
            tile.mountainRangeId === null &&
            tile.mountainPassId === null &&
            !tile.isMountainPass
        ));
        assert.equal(validateRanges(tiles, grid).length, 0);
        assert.equal(validatePasses(tiles, grid).size, 0);
    });

    it('separates disconnected edge formations and removes sub-three-tile formations', () => {
        const mountainCoordinates = new Set([
            '0,1', '0,2', '0,3',
            '9,4', '9,5', '9,6',
            '4,1', '4,2',
            '6,1'
        ]);
        const tiles = makeTiles(10, 8, (col, row) =>
            mountainCoordinates.has(`${col},${row}`) ? 'Mountain' : 'Grassland'
        );
        const grid = new HexGrid(10, 8, tiles);

        assignStrategicGeography(tiles, grid);

        const ranges = validateRanges(tiles, grid);
        assert.equal(ranges.length, 2);
        assert.deepEqual(ranges.map(range => range.length).sort(), [3, 3]);
        assert.equal(validatePasses(tiles, grid).size, 0);

        for (const tile of tiles) {
            if (mountainCoordinates.has(`${tile.col},${tile.row}`) &&
                (tile.col === 4 || tile.col === 6)) {
                assert.notEqual(tile.terrain, 'Mountain');
                assert.equal(tile.mountainRangeId, null);
            }
        }
    });

    it('does not wrap mountain connectivity across opposite map boundaries', () => {
        const mountainCoordinates = new Set([
            ...Array.from({ length: 6 }, (_, index) => `0,${index + 1}`),
            ...Array.from({ length: 6 }, (_, index) => `7,${index + 1}`)
        ]);
        const tiles = makeTiles(8, 8, (col, row) =>
            mountainCoordinates.has(`${col},${row}`) ? 'Mountain' : 'Grassland'
        );
        const grid = new HexGrid(8, 8, tiles);

        assignStrategicGeography(tiles, grid);

        const ranges = validateRanges(tiles, grid);
        assert.equal(ranges.length, 2);
        assert.ok(ranges.every(range => range.length === 6));
        assert.notEqual(
            ranges[0][0].mountainRangeId,
            ranges[1][0].mountainRangeId
        );
        assert.equal(validatePasses(tiles, grid).size, 0);
    });

    it('uses a continuous pass to connect land regions on opposite sides of a mountain wall', () => {
        const tiles = makeMountainWall({ saddleRows: [3] });
        const grid = new HexGrid(7, 7, tiles);

        assignStrategicGeography(tiles, grid);

        const passMap = validatePasses(tiles, grid);
        assert.equal(passMap.size, 1);

        const members = [...passMap.values()][0];
        const approaches = members.filter(tile => !tile.isMountainPass);
        const landRegions = connectedComponents(
            tiles,
            grid,
            tile => tile.traversable && tile.terrain !== 'Mountain'
        );
        const regionByTile = new Map();

        landRegions.forEach((region, regionId) => {
            for (const tile of region) {
                regionByTile.set(coordinateKey(tile, grid.height), regionId);
            }
        });

        assert.equal(landRegions.length, 2);
        assert.equal(new Set(approaches.map(tile =>
            regionByTile.get(coordinateKey(tile, grid.height))
        )).size, 2);
        assert.equal(
            connectedComponents(tiles, grid, tile => tile.traversable).length,
            1
        );
    });

    it('does not open a flat mountain barrier without local saddle relief', () => {
        const tiles = makeMountainWall({
            firstMountainRow: 1,
            lastMountainRow: 5,
            saddleRows: [],
            saddleElevation: 0.8,
            ridgeElevation: 0.8,
            approachElevation: 0.8
        });
        const grid = new HexGrid(7, 7, tiles);

        assignStrategicGeography(tiles, grid);

        assert.equal(validatePasses(tiles, grid).size, 0);
        assert.ok(tiles.filter(tile => tile.terrain === 'Mountain')
            .every(tile => !tile.traversable));
    });

    it('rejects a low point whose elevation steps are too steep to traverse', () => {
        const tiles = makeMountainWall({
            saddleRows: [3],
            saddleElevation: 0.3,
            ridgeElevation: 0.8,
            approachElevation: 0.55
        });
        const grid = new HexGrid(7, 7, tiles);

        assignStrategicGeography(tiles, grid);

        assert.equal(validatePasses(tiles, grid).size, 0);
        assert.ok(tiles.filter(tile => tile.terrain === 'Mountain')
            .every(tile => !tile.traversable));
    });

    it('accepts a high-altitude saddle but charges more than for a low pass', () => {
        const lowTiles = makeMountainWall({
            saddleRows: [3],
            saddleElevation: 0.7,
            ridgeElevation: 0.75,
            approachElevation: 0.73
        });
        const highTiles = makeMountainWall({
            saddleRows: [3],
            saddleElevation: 0.94,
            ridgeElevation: 0.99,
            approachElevation: 0.96
        });
        const lowGrid = new HexGrid(7, 7, lowTiles);
        const highGrid = new HexGrid(7, 7, highTiles);

        assignStrategicGeography(lowTiles, lowGrid);
        assignStrategicGeography(highTiles, highGrid);

        const lowPass = lowTiles.filter(tile => tile.isMountainPass);
        const highPass = highTiles.filter(tile => tile.isMountainPass);

        assert.ok(lowPass.length > 0);
        assert.ok(highPass.length > 0);
        assert.ok(
            highPass.reduce((sum, tile) => sum + tile.movementCost, 0) >
                lowPass.reduce((sum, tile) => sum + tile.movementCost, 0)
        );
    });

    it('marks two separate saddles as independent passes when both beat alternatives', () => {
        const tiles = makeMountainWall({
            width: 9,
            height: 9,
            column: 4,
            firstMountainRow: 1,
            lastMountainRow: 7,
            saddleRows: [2, 6],
            saddleElevation: 0.75,
            ridgeElevation: 0.85,
            approachElevation: 0.8
        });
        const grid = new HexGrid(9, 9, tiles);

        assignStrategicGeography(tiles, grid);

        const passes = validatePasses(tiles, grid);
        assert.equal(passes.size, 2);

        const passRows = [...passes.values()].map(members =>
            members.find(tile => tile.isMountainPass).row
        );
        assert.deepEqual(passRows.sort((a, b) => a - b), [2, 6]);
    });

    it('selects the lower-elevation route through a bounded mountain formation', () => {
        const tiles = makeTiles(8, 8, (col, row) =>
            col >= 2 && col <= 4 && row >= 1 && row <= 5
                ? 'Mountain'
                : 'Grassland'
        );

        for (const tile of tiles) {
            if (tile.terrain === 'Mountain') {
                tile.elevation = tile.row === 3 ? 0.7 : 0.95;
                tile.slope = 0.1;
            }
        }

        const grid = new HexGrid(8, 8, tiles);
        assignStrategicGeography(tiles, grid);

        const route = tiles.filter(tile => tile.isMountainPass);
        const otherMountainTiles = tiles.filter(tile =>
            tile.terrain === 'Mountain' && !tile.isMountainPass
        );
        const routeMean = route.reduce(
            (sum, tile) => sum + tile.elevation,
            0
        ) / route.length;
        const otherMean = otherMountainTiles.reduce(
            (sum, tile) => sum + tile.elevation,
            0
        ) / otherMountainTiles.length;

        assert.ok(route.length > 0);
        assert.ok(route.some(tile => tile.elevation === 0.7));
        assert.ok(routeMean < otherMean);
    });
});
