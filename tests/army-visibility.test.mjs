import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HexGrid } from '../src/world/HexGrid.ts';
import {
    ArmyMovementController,
    createArmy
} from '../src/world/ArmyMovement.ts';
import { ArmyVisibility } from '../src/world/ArmyVisibility.ts';
import { createVisibilityRadius } from '../src/world/Visibility.ts';

const BOUNDS = { width: 12, height: 8 };
const SETTLEMENTS = [
    { id: 'settlement-3-3', col: 3, row: 3 },
    { id: 'settlement-10-2', col: 10, row: 2 }
];

function observer(options) {
    return new ArmyVisibility('player', BOUNDS, options);
}

function keys(coordinates) {
    return coordinates.map(({ col, row }) => `${col},${row}`);
}

function parse(key) {
    const [col, row] = key.split(',').map(Number);

    return { col, row };
}

function makeGrid(width = 12, height = 8) {
    const tiles = Array.from({ length: width }, (_, col) =>
        Array.from({ length: height }, (_, row) => ({
            col,
            row,
            traversable: true,
            movementCost: 1
        }))
    ).flat();

    return new HexGrid(width, height, tiles);
}

describe('Army observation source', () => {
    it('reveals the standard radius around the initial position', () => {
        const source = observer();
        const result = source.observe({ col: 5, row: 4 }, SETTLEMENTS);

        assert.equal(source.tier, 'standard');
        assert.equal(source.radius, 2);
        assert.equal(result.visible.length, 19);
        assert.equal(source.visibility.getVisibleTileCount(), 19);
        assert.equal(source.visibility.getKnownTileCount(), 19);
        assert.equal(source.visibility.getState({ col: 5, row: 4 }), 'visible');
        assert.equal(source.visibility.isVisible({ col: 3, row: 4 }), true);
        assert.equal(source.visibility.isVisible({ col: 8, row: 4 }), false);
    });

    it('clips the observed radius at world edges', () => {
        const source = new ArmyVisibility('player', {
            width: 6,
            height: 5
        });
        const result = source.observe({ col: 0, row: 0 });

        assert.equal(result.visible.length, 7);
        assert.deepEqual(keys(result.visible), [
            '0,0',
            '0,1',
            '0,2',
            '1,0',
            '1,1',
            '2,0',
            '2,1'
        ]);
    });

    it('keeps earlier discovery while tracking current visibility', () => {
        const source = observer();
        const first = source.observe({ col: 3, row: 4 });
        const firstVisible = new Set(keys(first.visible));
        const second = source.observe({ col: 7, row: 4 });
        const secondVisible = new Set(keys(second.visible));
        const lost = [...firstVisible].filter(key => !secondVisible.has(key));

        assert.ok(second.newlyDiscovered.length > 0);
        assert.ok(lost.length > 0);
        assert.equal(
            source.visibility.getVisibleTileCount(),
            secondVisible.size
        );
        assert.equal(
            source.visibility.getKnownTileCount(),
            new Set([...firstVisible, ...secondVisible]).size
        );

        for (const key of lost) {
            assert.equal(source.visibility.isVisible(parse(key)), false);
            assert.equal(source.visibility.isDiscovered(parse(key)), true);
            assert.equal(
                source.visibility.getState(parse(key)),
                'discovered'
            );
        }
    });

    it('does not change counts when the same position is observed again', () => {
        const source = observer();
        const first = source.observe({ col: 5, row: 4 }, SETTLEMENTS);
        const known = source.visibility.getKnownTileCount();
        const second = source.observe({ col: 5, row: 4 }, SETTLEMENTS);

        assert.equal(second.newlyDiscovered.length, 0);
        assert.equal(second.lostSight.length, 0);
        assert.deepEqual(keys(second.visible), keys(first.visible));
        assert.equal(source.visibility.getKnownTileCount(), known);
    });

    it('uses the configured observation radius for other tiers', () => {
        const close = observer({ tier: 'close' });
        const configured = observer({
            radiusConfig: createVisibilityRadius({ standard: 1 })
        });

        close.observe({ col: 5, row: 4 });
        configured.observe({ col: 5, row: 4 });

        assert.equal(close.radius, 1);
        assert.equal(configured.radius, 1);
        assert.equal(close.visibility.getVisibleTileCount(), 7);
        assert.equal(configured.visibility.getVisibleTileCount(), 7);
    });
});

describe('Settlement memory from observation', () => {
    it('remembers observed settlements by stable id only', () => {
        const source = observer();
        const result = source.observe({ col: 3, row: 4 }, SETTLEMENTS);

        assert.deepEqual(result.learnedSettlementIds, ['settlement-3-3']);
        assert.equal(
            source.visibility.hasSettlementKnowledge('settlement-3-3'),
            true
        );
        assert.equal(
            source.visibility.hasSettlementKnowledge('settlement-10-2'),
            false
        );
    });

    it('keeps settlement knowledge after the army moves away', () => {
        const source = observer();
        source.observe({ col: 3, row: 4 }, SETTLEMENTS);
        source.observe({ col: 10, row: 3 }, SETTLEMENTS);

        assert.equal(
            source.visibility.isVisible({ col: 3, row: 3 }),
            false
        );
        assert.equal(
            source.visibility.hasSettlementKnowledge('settlement-3-3'),
            true
        );
        assert.equal(
            source.visibility.hasSettlementKnowledge('settlement-10-2'),
            true
        );
        assert.deepEqual(
            source.visibility.getKnownSettlementIds(),
            ['settlement-10-2', 'settlement-3-3']
        );
    });
});

describe('Movement and observation timing', () => {
    it('does not reveal the destination before observation', () => {
        const grid = makeGrid();
        const army = createArmy(
            'player-army-1',
            { col: 2, row: 4 },
            4,
            grid
        );
        const controller = new ArmyMovementController(army, grid);
        const source = observer();

        source.observe(army.position);

        const visibleBefore = keys(source.visibility.getVisibleTiles());
        const destination = { col: 8, row: 4 };

        assert.equal(
            controller.requestOrder(destination).status,
            'found'
        );
        assert.equal(source.visibility.isVisible(destination), false);

        const preparation = controller.prepareNextStep();

        assert.equal(preparation.status, 'ready');
        assert.equal(source.visibility.isVisible(destination), false);
        assert.deepEqual(
            keys(source.visibility.getVisibleTiles()),
            visibleBefore
        );

        const nextPosition = preparation.step.destination;
        const completion = controller.completeStep(preparation.step.id);

        assert.equal(completion.status, 'completed');
        assert.deepEqual(army.position, nextPosition);
        assert.equal(source.visibility.isVisible(destination), false);

        source.observe(army.position);

        assert.equal(source.visibility.isVisible(nextPosition), true);
        assert.equal(source.visibility.isVisible(destination), false);
        assert.ok(
            source.visibility.getKnownTileCount() > visibleBefore.length
        );
    });
});
