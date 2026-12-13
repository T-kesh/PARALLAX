import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';
import { bindCharterChapter, generateCharterWorld } from '../src/world/CharterChapter.ts';
import { findLowlandBasins } from '../src/world/FrontierGeography.ts';
import { HexGrid } from '../src/world/HexGrid.ts';
import { findHexPath } from '../src/world/HexPathfinding.ts';
import { hexDistance } from '../src/world/StrategicLocations.ts';
import { WorldGenerator } from '../src/world/WorldGenerator.ts';

function connected(grid, tiles) {
    const pending = new Set(tiles);
    const queue = [tiles[0]];
    pending.delete(queue[0]);
    for (let i = 0; i < queue.length; i++) {
        for (const neighbor of grid.getNeighbors(queue[i])) {
            if (pending.delete(neighbor)) queue.push(neighbor);
        }
    }
    return pending.size === 0;
}

test('frontier routes, regions and resources across the 27 geography audit seeds', t => {
    const seeds = [...Array.from({ length: 20 }, (_, i) => String(i).padStart(3, '0')),
        '041', '056', '080', '083', '084', '098', 'minimum-dimension'];
    const dimensions = [[20, 16], [30, 24], [40, 30]];
    const metrics = { tiles: 0, ranges: 0, regions: 0, passes: 0, essential: 0, alternatives: 0,
        worldsWithPasses: 0, worldsWithAlternatives: 0, settlements: 0, passSites: 0,
        maximumStep: 0, generationMs: 0, maximumGenerationMs: 0 };
    const characters = new Set();
    const resources = new Set();
    const spacing = { Hamlet: 3, Village: 4, Town: 5 };
    for (const [i, seed] of seeds.entries()) {
        const [width, height] = i === seeds.length - 1 ? [10, 10] : dimensions[i % 3];
        const generator = new WorldGenerator('geography-audit-' + seed, { geographyVersion: 2 });
        const start = performance.now();
        const world = generator.generate(width, height);
        const elapsed = performance.now() - start;
        metrics.generationMs += elapsed;
        metrics.maximumGenerationMs = Math.max(metrics.maximumGenerationMs, elapsed);
        assert.deepEqual(generator.generate(width, height), world);
        const grid = new HexGrid(width, height, world.tiles);
        const at = ({col, row}) => grid.get(col, row);
        const ranges = new Map();
        for (const tile of world.tiles) {
            if (tile.terrain === 'Water') assert.equal(tile.geographicRegionId, null);
            else assert.ok(tile.geographicRegionId);
            if (tile.terrain === 'Forest') assert.ok(tile.woodland);
            if (tile.terrain === 'Mountain') {
                assert.notEqual(tile.mountainRangeId, null);
                if (!ranges.has(tile.mountainRangeId)) ranges.set(tile.mountainRangeId, []);
                ranges.get(tile.mountainRangeId).push(tile);
            }
            if (tile.riverTo) assert.ok(grid.getNeighbors(tile).includes(at(tile.riverTo)));
        }
        for (const range of ranges.values()) assert.ok(range.length >= 3 && connected(grid, range));
        const landmasses = new Map();
        for (const region of world.geographicRegions) {
            const members = world.tiles.filter(tile => tile.geographicRegionId === region.id);
            assert.equal(members.length, region.tileCount);
            assert.ok(connected(grid, members));
            const identity = world.regionalIdentities.find(entry => entry.regionId === region.id);
            characters.add(identity.primaryCharacter);
            assert.equal(identity.geography.traversableShare, members.filter(tile => tile.traversable).length / members.length);
            assert.deepEqual(identity.geography.crossingIds, world.passes.filter(pass => pass.regionIds.includes(region.id)).map(pass => pass.id));
            if (!landmasses.has(region.landmassId)) landmasses.set(region.landmassId, []);
            landmasses.get(region.landmassId).push(...members.filter(tile => tile.traversable));
        }
        for (const landmass of landmasses.values()) if (landmass.length) assert.ok(connected(grid, landmass), seed);

        const closedTiles = world.tiles.map(tile =>
            tile.isMountainPass ? { ...tile, traversable: false, movementCost: null } : tile);
        const closedGrid = new HexGrid(width, height, closedTiles);
        const closedBasins = findLowlandBasins(closedTiles, closedGrid);
        for (const pass of world.passes) {
            const [from, to] = pass.approaches;
            assert.notEqual(...pass.regionIds);
            assert.notEqual(...pass.basinIds);
            assert.deepEqual(pass.regionIds, [at(from).geographicRegionId, at(to).geographicRegionId]);
            assert.deepEqual(pass.basinIds, [from, to].map(({col,row}) => closedBasins.membership.get(closedGrid.get(col,row))));
            assert.equal(findHexPath(closedGrid, from, to).status, 'unreachable');
            const route = pass.route.map(at);
            assert.equal(route[0], at(from));
            assert.equal(route.at(-1), at(to));
            for (const [j, tile] of route.entries()) {
                assert.equal(tile.mountainPassId, pass.id);
                assert.ok(tile.traversable && tile.movementCost > 0 && tile.movementCost <= 3);
                if (j === 0) continue;
                assert.ok(grid.getNeighbors(route[j - 1]).includes(tile));
                const step = Math.abs(tile.elevation - route[j - 1].elevation);
                assert.ok(step <= 0.16, `${seed}: pass ${pass.id} has elevation step ${step}`);
                metrics.maximumStep = Math.max(metrics.maximumStep, step);
            }
            assert.ok(route.slice(1, -1).every(tile => tile.isMountainPass && tile.mountainRangeId === pass.rangeId));
            assert.equal(pass.crossingCost, route.slice(1).reduce((sum, tile) => sum + tile.movementCost, 0));
            assert.ok(findHexPath(grid, from, to).totalMovementCost <= pass.crossingCost);
            const isolatedClosure = new HexGrid(width, height, world.tiles.map(tile =>
                tile.isMountainPass && tile.mountainPassId === pass.id ? closedGrid.get(tile.col, tile.row) : tile));
            assert.equal(pass.alternativeCost, findHexPath(isolatedClosure, from, to).totalMovementCost);
            if (pass.alternativeCost === null) metrics.essential++;
            else {
                assert.ok(pass.alternativeCost > pass.crossingCost, seed);
                metrics.alternatives++;
            }
        }

        for (const [j, site] of world.locations.entries()) {
            const tile = at(site);
            assert.ok(tile.traversable && ['Forest', 'Grassland'].includes(tile.terrain));
            assert.ok(tile.elevation >= 0.4 && tile.elevation <= 0.9 && tile.slope <= 0.85);
            const local = site.geography;
            local.resources.forEach(resource => resources.add(resource));
            assert.equal(local.resources.includes('timber'), tile.terrain === 'Forest');
            assert.equal(local.resources.includes('freshwater'), local.riverAccess);
            assert.equal(local.resources.includes('fisheries'), local.coastal);
            assert.equal(local.approaches, grid.getNeighbors(tile).filter(neighbor => neighbor.traversable).length);
            assert.ok(local.approaches >= 2);
            for (const other of world.locations.slice(j + 1)) {
                assert.ok(hexDistance(site, other) >= Math.max(spacing[site.settlementType], spacing[other.settlementType]));
            }
            if (local.passIds.length) metrics.passSites++;
        }
        metrics.tiles += world.tiles.length;
        metrics.ranges += ranges.size;
        metrics.regions += world.geographicRegions.length;
        metrics.passes += world.passes.length;
        metrics.settlements += world.locations.length;
        metrics.worldsWithPasses += Number(world.passes.length > 0);
        metrics.worldsWithAlternatives += Number(world.passes.some(pass => pass.alternativeCost !== null));
    }
    assert.ok(metrics.worldsWithPasses >= 24 && metrics.worldsWithAlternatives >= 15);
    assert.ok(metrics.essential > 0 && metrics.passSites >= 20);
    assert.ok(characters.size >= 4);
    assert.deepEqual([...resources].sort(), ['farmland', 'fisheries', 'freshwater', 'timber']);
    assert.ok(metrics.maximumGenerationMs < 2000, 'A frontier world should generate at campaign startup speed.');
    t.diagnostic(JSON.stringify({ ...metrics, averageGenerationMs: metrics.generationMs / seeds.length,
        characters: [...characters].sort(), resources: [...resources].sort() }));
});

test('both charter geography versions bind the authored routes and settlements', () => {
    const legacy = generateCharterWorld(1);
    const frontier = generateCharterWorld(2);
    assert.equal(bindCharterChapter(legacy).objective.id, bindCharterChapter(frontier).objective.id);
    assert.equal(bindCharterChapter(legacy).preparation.id, bindCharterChapter(frontier).preparation.id);
    assert.equal(legacy.passes.length, 0); // Legacy crossing flags live on the tiles.
    assert.ok(frontier.passes.length > 0);
});

test('isolated high ground does not strand lowland routes on the same landmass', () => {
    for (const [seed, width, height] of [[53, 50, 18], [126, 30, 24], [172, 40, 30]]) {
        const world = new WorldGenerator('frontier-check-' + seed).generate(width, height);
        const grid = new HexGrid(width, height, world.tiles);
        const landmassByRegion = new Map(world.geographicRegions.map(region => [region.id, region.landmassId]));
        const ids = findLowlandBasins(world.tiles, grid).basins.map(tiles => landmassByRegion.get(tiles[0].geographicRegionId));
        assert.equal(new Set(ids).size, ids.length, String(seed));
    }
});
