import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    DEFAULT_VISIBILITY_RADII,
    PlayerVisibility,
    createVisibilityRadius,
    enumerateTilesInRadius,
    getVisibilityRadius,
    hexKey,
    hexScoutDistance,
    isHexCoordinate,
    isWithinBounds
} from '../src/world/Visibility.ts';

const BOUNDS = { width: 8, height: 6 };

function visibility(playerId = 'player', bounds = BOUNDS) {
    return new PlayerVisibility(playerId, bounds);
}

function keys(coordinates) {
    return coordinates.map(({ col, row }) => `${col},${row}`);
}

function tile(col, row) {
    return { col, row };
}

describe('Tile visibility states', () => {
    it('starts with no discovered or visible tiles', () => {
        const state = visibility();

        assert.equal(state.getVisibleTileCount(), 0);
        assert.equal(state.getDiscoveredTileCount(), 0);
        assert.equal(state.getKnownTileCount(), 0);
        assert.deepEqual(state.getVisibleTiles(), []);
        assert.deepEqual(state.getDiscoveredTiles(), []);
        assert.equal(state.getState(tile(0, 0)), 'unknown');
    });

    it('marks newly observed tiles as discovered and visible', () => {
        const state = visibility();
        const update = state.applyObservation([tile(2, 1)]);

        assert.equal(state.getState(tile(2, 1)), 'visible');
        assert.equal(state.isVisible(tile(2, 1)), true);
        assert.equal(state.isDiscovered(tile(2, 1)), true);
        assert.deepEqual(keys(update.newlyDiscovered), ['2,1']);
        assert.deepEqual(keys(update.lostSight), []);
        assert.deepEqual(update.ignored, []);
        assert.equal(state.getDiscoveredTileCount(), 1);
    });

    it('keeps a tile discovered after it stops being visible', () => {
        const state = visibility();

        state.applyObservation([tile(1, 1), tile(2, 1)]);
        const update = state.applyObservation([tile(2, 1)]);

        assert.equal(state.getState(tile(1, 1)), 'discovered');
        assert.equal(state.isVisible(tile(1, 1)), false);
        assert.equal(state.isDiscovered(tile(1, 1)), true);
        assert.deepEqual(keys(update.lostSight), ['1,1']);
        assert.deepEqual(keys(update.newlyDiscovered), []);
        assert.equal(state.getState(tile(2, 1)), 'visible');
    });

    it('preserves earlier discovery across later observations', () => {
        const state = visibility();

        state.applyObservation([tile(0, 0)]);
        state.applyObservation([tile(5, 5)]);
        state.applyObservation([tile(0, 0)]);

        assert.deepEqual(keys(state.getDiscoveredTiles()), ['0,0', '5,5']);
        assert.deepEqual(keys(state.getVisibleTiles()), ['0,0']);
        assert.equal(state.getState(tile(5, 5)), 'discovered');
    });

    it('leaves never-observed tiles unknown and does not invent knowledge', () => {
        const state = visibility();

        state.applyObservation([tile(3, 3)]);

        assert.equal(state.getState(tile(3, 4)), 'unknown');
        assert.equal(state.getState(tile(7, 5)), 'unknown');
        assert.equal(state.isDiscovered(tile(6, 0)), false);
    });

    it('keeps independent players isolated from each other', () => {
        const player = visibility('player');
        const eastern = visibility('eastern');

        player.applyObservation([tile(1, 1)]);
        eastern.applyObservation([tile(2, 2)]);
        player.recordSettlementIds(['settlement-1-1']);

        assert.equal(player.getState(tile(1, 1)), 'visible');
        assert.equal(eastern.getState(tile(1, 1)), 'unknown');
        assert.equal(eastern.getState(tile(2, 2)), 'visible');
        assert.equal(player.hasSettlementKnowledge('settlement-1-1'), true);
        assert.equal(eastern.hasSettlementKnowledge('settlement-1-1'), false);
    });

    it('deduplicates repeated observation coordinates', () => {
        const state = visibility();

        state.applyObservation([tile(2, 2), tile(2, 2), tile(2, 2)]);
        assert.equal(state.getVisibleTileCount(), 1);
        assert.equal(state.getState(tile(2, 2)), 'visible');

        const update = state.applyObservation([tile(2, 2), tile(2, 2)]);
        assert.deepEqual(keys(update.newlyDiscovered), []);
        assert.deepEqual(keys(update.lostSight), []);
        assert.equal(state.getDiscoveredTileCount(), 1);
    });

    it('ignores out-of-bounds observations without storing them', () => {
        const state = visibility();
        const update = state.applyObservation([
            tile(0, 0),
            tile(-1, 0),
            tile(0, -1),
            tile(8, 0),
            tile(0, 6)
        ]);

        assert.deepEqual(keys(update.visible), ['0,0']);
        assert.deepEqual(keys(update.ignored), ['-1,0', '0,-1', '0,6', '8,0']);
        assert.equal(state.getDiscoveredTileCount(), 1);
    });

    it('clears current visibility while retaining discovery', () => {
        const state = visibility();

        state.applyObservation([tile(1, 2), tile(1, 3)]);
        state.clearVisibility();

        assert.equal(state.getVisibleTileCount(), 0);
        assert.equal(state.getDiscoveredTileCount(), 2);
        assert.equal(state.getState(tile(1, 2)), 'discovered');
    });

    it('rejects malformed coordinates and identifiers', () => {
        const state = visibility();

        assert.throws(() => state.applyObservation([{ col: 1.5, row: 0 }]), /Invalid hex/);
        assert.throws(() => state.applyObservation([{ col: 0 }]), /Invalid hex/);
        assert.throws(() => state.getState({ col: '1', row: 0 }), /Invalid hex/);
        assert.throws(() => new PlayerVisibility('', BOUNDS), /Player id/);
        assert.throws(() => new PlayerVisibility('player', { width: 0, height: 4 }), /bounds/);
        assert.throws(() => state.recordSettlementIds(['']), /Settlement id/);
    });
});

describe('Settlement intelligence memory', () => {
    it('remembers settlement ids independently of tile visibility', () => {
        const state = visibility();

        state.applyObservation([tile(4, 4)]);
        assert.deepEqual(state.recordSettlementIds(['settlement-4-4']), ['settlement-4-4']);
        state.clearVisibility();

        assert.equal(state.getState(tile(4, 4)), 'discovered');
        assert.equal(state.hasSettlementKnowledge('settlement-4-4'), true);
        assert.deepEqual(state.getKnownSettlementIds(), ['settlement-4-4']);
    });

    it('reports only newly learned settlement ids and deduplicates them', () => {
        const state = visibility();

        assert.deepEqual(
            state.recordSettlementIds(['settlement-1-1', 'settlement-2-2']),
            ['settlement-1-1', 'settlement-2-2']
        );
        assert.deepEqual(
            state.recordSettlementIds(['settlement-2-2', 'settlement-3-3']),
            ['settlement-3-3']
        );
        assert.deepEqual(state.getKnownSettlementIds(), [
            'settlement-1-1',
            'settlement-2-2',
            'settlement-3-3'
        ]);
    });

    it('keeps unknown settlement ids unknown and never mutates world data', () => {
        const world = {
            width: 8,
            height: 6,
            tiles: [tile(1, 1)],
            locations: [{ id: 'settlement-1-1', kind: 'settlement', settlementType: 'Hamlet', col: 1, row: 1 }]
        };
        const before = JSON.stringify(world);
        const state = visibility();

        state.applyObservation(world.tiles);

        assert.equal(state.hasSettlementKnowledge('settlement-1-1'), false);
        assert.equal(JSON.stringify(world), before);
    });
});

describe('Hex scouting estimator', () => {
    it('matches the repository odd-column hex distance convention', () => {
        assert.equal(hexScoutDistance(tile(2, 2), tile(2, 2)), 0);
        assert.equal(hexScoutDistance(tile(2, 2), tile(3, 1)), 1);
        assert.equal(hexScoutDistance(tile(2, 2), tile(3, 2)), 1);
        assert.equal(hexScoutDistance(tile(2, 2), tile(4, 2)), 2);
        assert.equal(hexScoutDistance(tile(0, 0), tile(3, 0)), 3);
        assert.equal(hexScoutDistance(tile(3, 0), tile(0, 0)), 3);
        assert.equal(hexScoutDistance(tile(1, 0), tile(2, 0)), 1);
    });

    it('is symmetric and consistent across odd and even columns', () => {
        const samples = [tile(0, 0), tile(1, 2), tile(4, 5), tile(7, 3)];

        for (const first of samples) {
            for (const second of samples) {
                assert.equal(
                    hexScoutDistance(first, second),
                    hexScoutDistance(second, first)
                );
            }
        }

        assert.equal(hexScoutDistance(tile(3, 2), tile(4, 3)), 1);
        assert.equal(hexScoutDistance(tile(2, 2), tile(1, 1)), 1);
    });

    it('enumerates radius zero as the origin tile only', () => {
        const result = enumerateTilesInRadius(tile(3, 2), 0, BOUNDS);

        assert.deepEqual(keys(result), ['3,2']);
    });

    it('enumerates a complete, duplicate-free hex disk', () => {
        const result = enumerateTilesInRadius(tile(4, 3), 2, BOUNDS);
        const resultKeys = keys(result);

        assert.equal(resultKeys.length, 19);
        assert.equal(new Set(resultKeys).size, resultKeys.length);
        assert.equal(resultKeys[0], '2,2');
        assert.equal(resultKeys[resultKeys.length - 1], '6,4');

        for (const coordinate of result) {
            assert.ok(
                hexScoutDistance(tile(4, 3), coordinate) <= 2,
                `${coordinate.col},${coordinate.row} is outside radius 2`
            );
        }
    });

    it('clips enumeration at map edges and corners', () => {
        const corner = enumerateTilesInRadius(tile(0, 0), 2, BOUNDS);
        const edge = enumerateTilesInRadius(tile(7, 5), 2, BOUNDS);

        assert.deepEqual(keys(corner), [
            '0,0', '0,1', '0,2', '1,0', '1,1', '2,0', '2,1'
        ]);
        assert.equal(corner.length, 7);
        assert.equal(new Set(keys(edge)).size, keys(edge).length);

        for (const coordinate of [...corner, ...edge]) {
            assert.equal(isWithinBounds(coordinate, BOUNDS), true);
        }
    });

    it('is deterministic regardless of call order', () => {
        const first = enumerateTilesInRadius(tile(4, 2), 3, BOUNDS);
        const second = enumerateTilesInRadius(tile(4, 2), 3, BOUNDS);

        assert.deepEqual(first, second);
        assert.deepEqual(keys(first), [...keys(first)].sort(compareKeys));
    });

    it('rejects invalid coordinates, radii and bounds safely', () => {
        assert.throws(() => enumerateTilesInRadius(tile(1.5, 1), 1, BOUNDS), /Invalid hex/);
        assert.throws(() => enumerateTilesInRadius(tile(1, 1), -1, BOUNDS), /radius/);
        assert.throws(() => enumerateTilesInRadius(tile(1, 1), 1.5, BOUNDS), /radius/);
        assert.throws(
            () => enumerateTilesInRadius(tile(1, 1), 1, { width: 0, height: 6 }),
            /bounds/
        );
        assert.throws(() => hexScoutDistance(tile(NaN, 0), tile(1, 1)), /Invalid hex/);
        assert.equal(isHexCoordinate({ col: 1, row: 2 }), true);
        assert.equal(isHexCoordinate({ col: 1, row: 2.5 }), false);
        assert.equal(isHexCoordinate(null), false);
        assert.equal(hexKey(tile(2, 3)), '2,3');
    });
});

describe('Visibility radius configuration', () => {
    it('returns the configured radius for each tier', () => {
        const config = createVisibilityRadius();

        assert.equal(getVisibilityRadius(config, 'close'), DEFAULT_VISIBILITY_RADII.close);
        assert.equal(getVisibilityRadius(config, 'standard'), 2);
        assert.equal(getVisibilityRadius(config, 'extended'), 3);
    });

    it('accepts partial overrides and keeps other defaults', () => {
        const config = createVisibilityRadius({ extended: 5 });

        assert.equal(getVisibilityRadius(config, 'extended'), 5);
        assert.equal(getVisibilityRadius(config, 'close'), 1);
        assert.equal(getVisibilityRadius(config, 'standard'), 2);
    });

    it('rejects invalid tiers and invalid radius values', () => {
        assert.throws(() => createVisibilityRadius({ huge: 4 }), /Unknown visibility tier/);
        assert.throws(() => createVisibilityRadius({ close: -1 }), /non-negative integer/);
        assert.throws(() => createVisibilityRadius({ close: 1.5 }), /non-negative integer/);
        assert.throws(
            () => getVisibilityRadius(createVisibilityRadius(), 'huge'),
            /Unknown visibility tier/
        );
        assert.throws(
            () => getVisibilityRadius({ radii: { close: -2 } }, 'close'),
            /Invalid radius/
        );
    });

    it('freezes returned configuration so callers cannot mutate it', () => {
        const config = createVisibilityRadius();

        assert.equal(Object.isFrozen(config), true);
        assert.equal(Object.isFrozen(config.radii), true);
        assert.throws(() => {
            config.radii.close = 9;
        }, TypeError);
    });
});

function compareKeys(first, second) {
    return first.localeCompare(second);
}
