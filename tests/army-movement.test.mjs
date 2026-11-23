import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HexGrid } from '../src/world/HexGrid.ts';
import {
    ArmyMovementController,
    advanceArmyOneStep,
    cancelArmyMovementOrder,
    createArmy,
    issueArmyMovementOrder,
    replenishArmyMovement
} from '../src/world/ArmyMovement.ts';
import { findHexPath } from '../src/world/HexPathfinding.ts';

function makeTiles(width, height, configure = () => ({})) {
    return Array.from({ length: width }, (_, col) =>
        Array.from({ length: height }, (_, row) => ({
            col,
            row,
            traversable: true,
            movementCost: 1,
            ...configure(col, row)
        }))
    ).flat();
}

function makeArmyWorld(width = 7, height = 7, configure = () => ({})) {
    const tiles = makeTiles(width, height, configure);
    const grid = new HexGrid(width, height, tiles);

    return { tiles, grid };
}

describe('Army movement model', () => {
    it('initializes a stable army at a valid traversable position', () => {
        const { grid } = makeArmyWorld();
        const army = createArmy('player-army-1', { col: 2, row: 3 }, 4, grid);

        assert.deepEqual(army, {
            id: 'player-army-1',
            position: { col: 2, row: 3 },
            movementAllowance: 4,
            remainingMovement: 4,
            movementOrder: null
        });
    });

    it('rejects invalid starts, blocked starts, and invalid allowances', () => {
        const { grid } = makeArmyWorld(5, 5, (col, row) =>
            col === 2 && row === 2
                ? { traversable: false, movementCost: null }
                : {}
        );

        assert.throws(
            () => createArmy('army', { col: -1, row: 0 }, 3, grid),
            /outside the grid/
        );
        assert.throws(
            () => createArmy('army', { col: 2, row: 2 }, 3, grid),
            /must be traversable/
        );
        assert.throws(
            () => createArmy('army', { col: 1, row: 1 }, 0, grid),
            /positive number/
        );
        assert.throws(
            () => createArmy('  ', { col: 1, row: 1 }, 3, grid),
            /identifier/
        );
    });

    it('charges actual entered-tile movement costs one hex at a time', () => {
        const { grid } = makeArmyWorld(6, 6, (col, row) =>
            col === 3 && row === 2 ? { movementCost: 1.75 } : {}
        );
        const army = createArmy('army', { col: 2, row: 2 }, 4, grid);
        const order = issueArmyMovementOrder(
            army,
            { col: 3, row: 2 },
            grid
        );

        assert.equal(order.status, 'found');
        const step = advanceArmyOneStep(army, grid);

        assert.equal(step.status, 'moved');
        assert.equal(step.movementCost, 1.75);
        assert.deepEqual(army.position, { col: 3, row: 2 });
        assert.equal(army.remainingMovement, 2.25);
        assert.equal(army.movementOrder, null);
    });

    it('stops at the furthest affordable tile and preserves the remaining route', () => {
        const { grid } = makeArmyWorld(7, 7, (col, row) =>
            col >= 1 && col <= 5 && row === 3
                ? { movementCost: col === 1 ? 1 : 1.5 }
                : { traversable: false, movementCost: null }
        );
        const army = createArmy('army', { col: 1, row: 3 }, 3, grid);
        const order = issueArmyMovementOrder(
            army,
            { col: 5, row: 3 },
            grid
        );

        assert.equal(order.status, 'found');
        const firstStep = advanceArmyOneStep(army, grid);
        const secondStep = advanceArmyOneStep(army, grid);

        assert.equal(firstStep.status, 'moved');
        assert.equal(secondStep.status, 'moved');
        assert.equal(army.remainingMovement, 0);
        assert.deepEqual(army.position, { col: 3, row: 3 });
        assert.ok(army.movementOrder);
        assert.deepEqual(
            army.movementOrder.remainingRoute[0],
            { col: 4, row: 3 }
        );
        assert.equal(
            advanceArmyOneStep(army, grid).status,
            'insufficient-movement'
        );
        assert.deepEqual(army.position, { col: 3, row: 3 });
        assert.deepEqual(
            army.movementOrder.remainingRoute[0],
            { col: 4, row: 3 }
        );
    });

    it('replenishes movement points and continues an outstanding order', () => {
        const { grid } = makeArmyWorld(7, 7);
        const army = createArmy('army', { col: 1, row: 3 }, 2, grid);

        assert.equal(
            issueArmyMovementOrder(army, { col: 5, row: 3 }, grid).status,
            'found'
        );

        while (advanceArmyOneStep(army, grid).status === 'moved') {
            // Advance until the army cannot afford its next tile.
        }

        const positionBeforeTurn = { ...army.position };
        assert.ok(army.movementOrder);
        assert.equal(army.remainingMovement, 0);

        replenishArmyMovement(army);
        assert.equal(army.remainingMovement, army.movementAllowance);
        assert.notDeepEqual(army.position, { col: 5, row: 3 });

        let result;
        do {
            result = advanceArmyOneStep(army, grid);
        } while (result.status === 'moved');

        assert.deepEqual(army.position, { col: 5, row: 3 });
        assert.equal(army.movementOrder, null);
        assert.notDeepEqual(army.position, positionBeforeTurn);
    });

    it('cancels and replaces orders from the army’s current position', () => {
        const { grid } = makeArmyWorld();
        const army = createArmy('army', { col: 2, row: 3 }, 6, grid);

        issueArmyMovementOrder(army, { col: 5, row: 3 }, grid);
        advanceArmyOneStep(army, grid);
        const replacedFrom = { ...army.position };
        const replacement = issueArmyMovementOrder(
            army,
            { col: 0, row: 0 },
            grid
        );

        assert.equal(replacement.status, 'found');
        assert.deepEqual(army.movementOrder.destination, { col: 0, row: 0 });
        assert.deepEqual(
            army.movementOrder.remainingRoute[0],
            replacement.route[1]
                ? {
                    col: replacement.route[1].col,
                    row: replacement.route[1].row
                }
                : null
        );
        assert.deepEqual(army.position, replacedFrom);

        cancelArmyMovementOrder(army);
        assert.equal(army.movementOrder, null);
        assert.equal(advanceArmyOneStep(army, grid).status, 'no-order');
    });

    it('never advances into an impassable tile, including if an order becomes blocked', () => {
        const { grid } = makeArmyWorld(5, 5, col =>
            col === 2 ? { traversable: false, movementCost: null } : {}
        );
        const army = createArmy('army', { col: 0, row: 2 }, 5, grid);

        assert.equal(
            issueArmyMovementOrder(army, { col: 4, row: 2 }, grid).status,
            'unreachable'
        );
        assert.equal(army.movementOrder, null);

        const orderedArmy = createArmy('army-ordered', { col: 3, row: 2 }, 5, grid);
        issueArmyMovementOrder(orderedArmy, { col: 4, row: 2 }, grid);
        const existingOrder = structuredClone(orderedArmy.movementOrder);
        assert.equal(
            issueArmyMovementOrder(orderedArmy, { col: 0, row: 2 }, grid)
                .status,
            'unreachable'
        );
        assert.deepEqual(orderedArmy.movementOrder, existingOrder);

        const openWorld = makeArmyWorld();
        const movableArmy = createArmy(
            'army-2',
            { col: 1, row: 2 },
            5,
            openWorld.grid
        );
        issueArmyMovementOrder(
            movableArmy,
            { col: 4, row: 2 },
            openWorld.grid
        );
        const next = movableArmy.movementOrder.remainingRoute[0];
        openWorld.grid.get(next.col, next.row).traversable = false;
        openWorld.grid.get(next.col, next.row).movementCost = null;

        assert.equal(
            advanceArmyOneStep(movableArmy, openWorld.grid).status,
            'blocked'
        );
        assert.deepEqual(movableArmy.position, { col: 1, row: 2 });
        assert.equal(movableArmy.movementOrder, null);
    });

    it('makes identical movement decisions for identical worlds and orders', () => {
        const firstWorld = makeArmyWorld(8, 8);
        const secondWorld = makeArmyWorld(8, 8);
        const first = createArmy(
            'army-a',
            { col: 1, row: 3 },
            3,
            firstWorld.grid
        );
        const second = createArmy(
            'army-b',
            { col: 1, row: 3 },
            3,
            secondWorld.grid
        );

        issueArmyMovementOrder(first, { col: 6, row: 3 }, firstWorld.grid);
        issueArmyMovementOrder(second, { col: 6, row: 3 }, secondWorld.grid);

        const firstSteps = [];
        const secondSteps = [];

        for (let index = 0; index < 3; index++) {
            firstSteps.push(advanceArmyOneStep(first, firstWorld.grid));
            secondSteps.push(advanceArmyOneStep(second, secondWorld.grid));
        }

        assert.deepEqual(
            firstSteps.map(step => step.status === 'moved'
                ? [step.tile.col, step.tile.row, step.movementCost]
                : step.status),
            secondSteps.map(step => step.status === 'moved'
                ? [step.tile.col, step.tile.row, step.movementCost]
                : step.status)
        );
        assert.deepEqual(first.position, second.position);
        assert.deepEqual(first.movementOrder, second.movementOrder);
    });

    it('matches every committed coordinate to the pathfinder route', () => {
        const { grid } = makeArmyWorld(8, 8, (col, row) =>
            col === 3 && row === 3 ? { movementCost: 1.35 } : {}
        );
        const army = createArmy('route-army', { col: 1, row: 3 }, 20, grid);
        const path = findHexPath(grid, army.position, { col: 6, row: 3 });
        const controller = new ArmyMovementController(army, grid);
        const executed = [army.position];

        assert.equal(path.status, 'found');
        controller.requestOrder({ col: 6, row: 3 });

        while (army.movementOrder) {
            const preparation = controller.prepareNextStep();
            assert.equal(preparation.status, 'ready');
            assert.deepEqual(army.position, preparation.step.from);
            assert.equal(
                controller.prepareNextStep().status,
                'busy'
            );
            const completion = controller.completeStep(preparation.step.id);

            assert.equal(completion.status, 'completed');
            assert.equal(completion.stepResult.status, 'moved');
            assert.equal(
                controller.completeStep(preparation.step.id).status,
                'stale'
            );
            executed.push(army.position);
        }

        assert.deepEqual(
            executed.map(tile => [tile.col, tile.row]),
            path.route.map(tile => [tile.col, tile.row])
        );
        assert.equal(
            army.movementAllowance - army.remainingMovement,
            path.totalMovementCost
        );
    });

    it('accepts 0.1 plus 0.2 within a 0.3 allowance without a negative remainder', () => {
        const { grid } = makeArmyWorld(3, 1, col =>
            col === 1 ? { movementCost: 0.1 } :
                col === 2 ? { movementCost: 0.2 } : {}
        );
        const army = createArmy('fractional-army', { col: 0, row: 0 }, 0.3, grid);
        const controller = new ArmyMovementController(army, grid);

        controller.requestOrder({ col: 2, row: 0 });
        for (let index = 0; index < 2; index++) {
            const preparation = controller.prepareNextStep();
            assert.equal(preparation.status, 'ready');
            assert.equal(
                controller.completeStep(preparation.step.id).stepResult.status,
                'moved'
            );
        }

        assert.deepEqual(army.position, { col: 2, row: 0 });
        assert.equal(army.remainingMovement, 0);
    });

    it('handles several fractional costs and rejects a genuinely unaffordable step', () => {
        const { grid } = makeArmyWorld(4, 1, col =>
            col === 1 ? { movementCost: 0.1 } :
                col === 2 ? { movementCost: 0.2 } :
                    col === 3 ? { movementCost: 0.3 } : {}
        );
        const army = createArmy('fractional-route', { col: 0, row: 0 }, 0.6, grid);
        const controller = new ArmyMovementController(army, grid);

        controller.requestOrder({ col: 3, row: 0 });
        for (let index = 0; index < 3; index++) {
            const preparation = controller.prepareNextStep();
            assert.equal(preparation.status, 'ready');
            controller.completeStep(preparation.step.id);
        }
        assert.deepEqual(army.position, { col: 3, row: 0 });
        assert.equal(army.remainingMovement, 0);

        const blockedWorld = makeArmyWorld(3, 1, col =>
            col === 1 ? { movementCost: 0.1 } :
                col === 2 ? { movementCost: 0.2001 } : {}
        );
        const blockedArmy = createArmy(
            'unaffordable-army',
            { col: 0, row: 0 },
            0.3,
            blockedWorld.grid
        );
        const blockedController = new ArmyMovementController(
            blockedArmy,
            blockedWorld.grid
        );
        blockedController.requestOrder({ col: 2, row: 0 });

        let preparation = blockedController.prepareNextStep();
        assert.equal(preparation.status, 'ready');
        blockedController.completeStep(preparation.step.id);
        preparation = blockedController.prepareNextStep();
        assert.equal(preparation.status, 'insufficient-movement');
        assert.equal(blockedArmy.remainingMovement, 0.19999999999999998);
        assert.deepEqual(blockedArmy.position, { col: 1, row: 0 });

        const tinyWorld = makeArmyWorld(2, 1, () => ({
            movementCost: 1e-16
        }));
        const tinyArmy = createArmy(
            'tiny-cost-army',
            { col: 0, row: 0 },
            1e-16,
            tinyWorld.grid
        );
        const tinyController = new ArmyMovementController(
            tinyArmy,
            tinyWorld.grid
        );
        tinyController.requestOrder({ col: 1, row: 0 });
        preparation = tinyController.prepareNextStep();
        assert.equal(preparation.status, 'ready');
        tinyController.completeStep(preparation.step.id);
        tinyController.requestOrder({ col: 0, row: 0 });
        assert.equal(
            tinyController.prepareNextStep().status,
            'insufficient-movement'
        );
    });

    it('replaces an order during a step only after reaching that step destination', () => {
        const { grid } = makeArmyWorld(6, 1);
        const army = createArmy('replace-in-flight', { col: 0, row: 0 }, 5, grid);
        const controller = new ArmyMovementController(army, grid);

        controller.requestOrder({ col: 5, row: 0 });
        const preparation = controller.prepareNextStep();
        assert.equal(preparation.status, 'ready');
        assert.deepEqual(army.position, { col: 0, row: 0 });
        assert.equal(army.remainingMovement, 5);

        assert.deepEqual(
            controller.requestOrder({ col: 0, row: 0 }),
            { status: 'queued' }
        );
        assert.equal(army.movementOrder, null);
        const completion = controller.completeStep(preparation.step.id);

        assert.deepEqual(army.position, { col: 1, row: 0 });
        assert.equal(completion.replacementResult.status, 'found');
        assert.deepEqual(army.movementOrder.destination, { col: 0, row: 0 });
        assert.deepEqual(army.movementOrder.remainingRoute[0], {
            col: 0,
            row: 0
        });
    });

    it('finishes the active step but cancels all remaining movement', () => {
        const { grid } = makeArmyWorld(6, 1);
        const army = createArmy('cancel-in-flight', { col: 0, row: 0 }, 5, grid);
        const controller = new ArmyMovementController(army, grid);

        controller.requestOrder({ col: 5, row: 0 });
        const preparation = controller.prepareNextStep();
        assert.equal(preparation.status, 'ready');
        controller.cancelOrder();
        assert.equal(controller.completeStep(preparation.step.id)
            .stepResult.status, 'moved');

        assert.deepEqual(army.position, { col: 1, row: 0 });
        assert.equal(army.remainingMovement, 4);
        assert.equal(army.movementOrder, null);
    });

    it('queues one turn transition during a step and resumes the remaining order', () => {
        const { grid } = makeArmyWorld(6, 1);
        const army = createArmy('turn-in-flight', { col: 0, row: 0 }, 2, grid);
        const controller = new ArmyMovementController(army, grid);

        controller.requestOrder({ col: 5, row: 0 });
        const preparation = controller.prepareNextStep();
        assert.equal(preparation.status, 'ready');
        assert.equal(controller.endTurn(), 'queued');
        assert.equal(controller.endTurn(), 'already-queued');
        assert.equal(army.remainingMovement, 2);

        const completion = controller.completeStep(preparation.step.id);
        assert.equal(completion.turnReplenished, true);
        assert.deepEqual(army.position, { col: 1, row: 0 });
        assert.equal(army.remainingMovement, 2);
        assert.deepEqual(army.movementOrder.remainingRoute[0], {
            col: 2,
            row: 0
        });

        let next = controller.prepareNextStep();
        assert.equal(next.status, 'ready');
        controller.completeStep(next.step.id);
        next = controller.prepareNextStep();
        assert.equal(next.status, 'ready');
        controller.completeStep(next.step.id);
        assert.deepEqual(army.position, { col: 3, row: 0 });
        assert.equal(
            controller.prepareNextStep().status,
            'insufficient-movement'
        );
        assert.ok(army.movementOrder);

        assert.equal(controller.endTurn(), 'replenished');
        next = controller.prepareNextStep();
        assert.equal(next.status, 'ready');
        controller.completeStep(next.step.id);
        assert.deepEqual(army.position, { col: 4, row: 0 });
    });

    it('discards an invalid replacement after completing the active step', () => {
        const { grid } = makeArmyWorld(5, 1);
        const army = createArmy('invalid-replacement', { col: 0, row: 0 }, 4, grid);
        const controller = new ArmyMovementController(army, grid);

        controller.requestOrder({ col: 4, row: 0 });
        const preparation = controller.prepareNextStep();
        assert.equal(preparation.status, 'ready');
        controller.requestOrder({ col: 99, row: 0 });
        const completion = controller.completeStep(preparation.step.id);

        assert.deepEqual(army.position, { col: 1, row: 0 });
        assert.equal(completion.replacementResult.status, 'invalid-coordinate');
        assert.equal(army.movementOrder, null);
    });

    it('ignores stale completion callbacks after reset', () => {
        const { grid } = makeArmyWorld(5, 1);
        const army = createArmy('stale-callback', { col: 0, row: 0 }, 4, grid);
        const controller = new ArmyMovementController(army, grid);

        controller.requestOrder({ col: 4, row: 0 });
        const preparation = controller.prepareNextStep();
        assert.equal(preparation.status, 'ready');
        controller.reset();
        const completion = controller.completeStep(preparation.step.id);

        assert.equal(completion.status, 'stale');
        assert.deepEqual(army.position, { col: 0, row: 0 });
        assert.equal(army.remainingMovement, 4);
        assert.equal(army.movementOrder, null);
    });
});
