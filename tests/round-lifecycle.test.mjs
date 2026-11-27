import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HexGrid } from '../src/world/HexGrid.ts';
import {
    ArmyMovementController,
    createArmy
} from '../src/world/ArmyMovement.ts';
import {
    RoundLifecycle,
    createLocalRoundLifecycle
} from '../src/world/RoundLifecycle.ts';
import { SettlementControlRegistry } from '../src/world/SettlementControl.ts';
import { SuppliesEconomy } from '../src/world/SuppliesEconomy.ts';

function makeTiles(width = 6, height = 1) {
    return Array.from({ length: width }, (_, col) =>
        Array.from({ length: height }, (_, row) => ({
            col,
            row,
            traversable: true,
            movementCost: 1
        }))
    ).flat();
}

function makeWorld(width = 6, height = 1) {
    const tiles = makeTiles(width, height);

    return { tiles, grid: new HexGrid(width, height, tiles) };
}

function site(id, col, row, settlementType = 'Hamlet') {
    return { id, kind: 'settlement', settlementType, col, row };
}

function economyResult(round, totalProduced = 0, previousBalance = 0) {
    return {
        round,
        faction: 'player',
        previousBalance,
        totalProduced,
        newBalance: previousBalance + totalProduced,
        producingSettlementCount: totalProduced > 0 ? 1 : 0,
        contributions: []
    };
}

function fakeDelegate(options = {}) {
    const log = [];
    let inFlight = options.inFlight ?? false;
    let replenishments = 0;
    const resolutions = [];

    return {
        log,
        get inFlight() {
            return inFlight;
        },
        set inFlight(value) {
            inFlight = value;
        },
        get replenishments() {
            return replenishments;
        },
        get resolutions() {
            return resolutions;
        },
        delegate: {
            hasInFlightMovementStep() {
                log.push('check-in-flight');
                return inFlight;
            },
            requestMovementEndTurn() {
                log.push('replenish');
                replenishments++;
                return inFlight ? 'queued' : 'replenished';
            },
            resolveRoundEconomy(round) {
                log.push(`economy-${round}`);
                const result = economyResult(round, 0);
                resolutions.push(result);
                return result;
            }
        }
    };
}

describe('Round lifecycle', () => {
    it('resolves a normal End Turn exactly once and advances one round', () => {
        const harness = fakeDelegate();
        const lifecycle = new RoundLifecycle(harness.delegate);

        const outcome = lifecycle.requestEndTurn();

        assert.equal(outcome.status, 'resolved');
        assert.equal(outcome.resolution.resolvedRound, 1);
        assert.equal(outcome.resolution.nextRound, 2);
        assert.equal(lifecycle.round, 2);
        assert.equal(lifecycle.phase, 'planning');
        assert.equal(harness.resolutions.length, 1);
        assert.equal(harness.replenishments, 1);
        assert.deepEqual(harness.log, [
            'check-in-flight',
            'economy-1',
            'replenish'
        ]);
    });

    it('resolves immediately when no movement step is in flight', () => {
        const harness = fakeDelegate({ inFlight: false });
        const lifecycle = new RoundLifecycle(harness.delegate);

        const outcome = lifecycle.requestEndTurn();

        assert.equal(outcome.status, 'resolved');
        assert.equal(harness.replenishments, 1);
        assert.equal(lifecycle.round, 2);
    });

    it('waits for an in-flight step and ignores duplicate requests', () => {
        const harness = fakeDelegate({ inFlight: true });
        const lifecycle = new RoundLifecycle(harness.delegate);

        const first = lifecycle.requestEndTurn();
        const duplicate = lifecycle.requestEndTurn();
        const duplicateAgain = lifecycle.requestEndTurn();

        assert.deepEqual(first, { status: 'waiting-for-step', round: 1 });
        assert.deepEqual(duplicate, {
            status: 'ignored',
            reason: 'waiting-for-step',
            round: 1
        });
        assert.deepEqual(duplicateAgain, duplicate);
        assert.equal(lifecycle.phase, 'waiting-for-movement-step');
        assert.equal(harness.resolutions.length, 0);
        assert.equal(harness.replenishments, 1);
        assert.equal(lifecycle.round, 1);
    });

    it('resolves after the queued step commits and only once', () => {
        const harness = fakeDelegate({ inFlight: true });
        const lifecycle = new RoundLifecycle(harness.delegate);

        lifecycle.requestEndTurn();
        harness.inFlight = false;
        harness.log.length = 0;

        const resolution = lifecycle.completeQueuedMovementStep(true);
        const staleCompletion = lifecycle.completeQueuedMovementStep(true);
        const staleCompletionWithoutReplenishment =
            lifecycle.completeQueuedMovementStep(false);

        assert.ok(resolution);
        assert.equal(staleCompletion, null);
        assert.equal(staleCompletionWithoutReplenishment, null);
        assert.equal(harness.resolutions.length, 1);
        assert.equal(harness.replenishments, 1);
        assert.deepEqual(harness.log, ['economy-1']);
        assert.equal(lifecycle.round, 2);
        assert.equal(lifecycle.phase, 'planning');
    });

    it('cancels a queued resolution when the step is interrupted', () => {
        const harness = fakeDelegate({ inFlight: true });
        const lifecycle = new RoundLifecycle(harness.delegate);

        lifecycle.requestEndTurn();
        assert.equal(lifecycle.cancelPendingEndTurn(), true);
        assert.equal(lifecycle.cancelPendingEndTurn(), false);
        assert.equal(lifecycle.phase, 'planning');
        assert.equal(lifecycle.round, 1);
        assert.equal(harness.resolutions.length, 0);
        assert.equal(
            lifecycle.completeQueuedMovementStep(true),
            null
        );

        harness.inFlight = false;
        const outcome = lifecycle.requestEndTurn();

        assert.equal(outcome.status, 'resolved');
        assert.equal(lifecycle.round, 2);
        assert.equal(harness.resolutions.length, 1);
    });

    it('resets to the initial round and clears the last resolution', () => {
        const harness = fakeDelegate();
        const lifecycle = new RoundLifecycle(harness.delegate, {
            initialRound: 3
        });

        lifecycle.requestEndTurn();
        assert.equal(lifecycle.round, 4);
        assert.ok(lifecycle.lastResolution);

        lifecycle.reset();

        assert.equal(lifecycle.round, 3);
        assert.equal(lifecycle.phase, 'planning');
        assert.equal(lifecycle.lastResolution, null);
    });

    it('rejects invalid initial rounds', () => {
        const harness = fakeDelegate();

        assert.throws(
            () => new RoundLifecycle(harness.delegate, { initialRound: 0 }),
            /Invalid initial round/
        );
        assert.throws(
            () => new RoundLifecycle(harness.delegate, { initialRound: 1.5 }),
            /Invalid initial round/
        );
    });
});

describe('Round lifecycle with real movement', () => {
    function makeController(allowance = 2) {
        const { grid } = makeWorld(6, 1);
        const army = createArmy('army', { col: 0, row: 0 }, allowance, grid);
        const controller = new ArmyMovementController(army, grid);
        const sites = [site('settlement-0-0', 0, 0)];
        const registry = new SettlementControlRegistry(sites);
        const economy = new SuppliesEconomy(sites);
        const lifecycle = createLocalRoundLifecycle(
            controller,
            registry,
            economy
        );

        return { army, controller, economy, lifecycle };
    }

    it('finishes and commits a queued step before resolving, replenishing once', () => {
        const { army, controller, lifecycle } = makeController(2);

        assert.equal(
            controller.requestOrder({ col: 5, row: 0 }).status,
            'found'
        );
        const preparation = controller.prepareNextStep();
        assert.equal(preparation.status, 'ready');
        assert.deepEqual(army.position, { col: 0, row: 0 });

        const endTurn = lifecycle.requestEndTurn();
        assert.equal(endTurn.status, 'waiting-for-step');
        assert.equal(lifecycle.phase, 'waiting-for-movement-step');
        assert.equal(lifecycle.round, 1);
        assert.equal(army.remainingMovement, 2);

        const completion = controller.completeStep(preparation.step.id);
        assert.equal(completion.turnReplenished, true);
        assert.deepEqual(army.position, { col: 1, row: 0 });
        assert.equal(army.remainingMovement, 2);

        const resolution = lifecycle.completeQueuedMovementStep(
            completion.turnReplenished
        );
        assert.ok(resolution);
        assert.equal(resolution.resolvedRound, 1);
        assert.equal(lifecycle.round, 2);
        assert.equal(army.remainingMovement, army.movementAllowance);
        assert.equal(lifecycle.completeQueuedMovementStep(true), null);
        assert.equal(lifecycle.round, 2);

        assert.ok(army.movementOrder);
        assert.deepEqual(army.movementOrder.destination, { col: 5, row: 0 });
        assert.deepEqual(army.movementOrder.remainingRoute[0], {
            col: 2,
            row: 0
        });

        const next = controller.prepareNextStep();
        assert.equal(next.status, 'ready');
        controller.completeStep(next.step.id);
        assert.deepEqual(army.position, { col: 2, row: 0 });
    });

    it('keeps an outstanding order and continues it after an immediate resolution', () => {
        const { army, controller, lifecycle } = makeController(1);

        assertEquals(
            controller.requestOrder({ col: 5, row: 0 }).status,
            'found'
        );
        const first = controller.prepareNextStep();
        assertEquals(first.status, 'ready');
        controller.completeStep(first.step.id);

        assert.deepEqual(army.position, { col: 1, row: 0 });
        assert.equal(army.remainingMovement, 0);
        assert.ok(army.movementOrder);
        assert.deepEqual(
            controller.prepareNextStep().status,
            'insufficient-movement'
        );

        const outcome = lifecycle.requestEndTurn();

        assert.equal(outcome.status, 'resolved');
        assert.equal(lifecycle.round, 2);
        assert.equal(army.remainingMovement, army.movementAllowance);
        assert.ok(army.movementOrder);
        assert.deepEqual(army.movementOrder.destination, { col: 5, row: 0 });

        const next = controller.prepareNextStep();
        assert.equal(next.status, 'ready');
        controller.completeStep(next.step.id);
        assert.deepEqual(army.position, { col: 2, row: 0 });

        assertEquals(lifecycle.lastResolution?.resolvedRound, 1);
    });

    it('does not resolve a second time when the queued completion is replayed', () => {
        const { army, controller, lifecycle } = makeController(2);

        controller.requestOrder({ col: 5, row: 0 });
        const preparation = controller.prepareNextStep();
        lifecycle.requestEndTurn();
        const completion = controller.completeStep(preparation.step.id);
        const first = lifecycle.completeQueuedMovementStep(
            completion.turnReplenished
        );
        const second = lifecycle.completeQueuedMovementStep(
            completion.turnReplenished
        );

        assert.ok(first);
        assert.equal(second, null);
        assert.equal(lifecycle.round, 2);
        assert.equal(army.remainingMovement, army.movementAllowance);
    });
});

function assertEquals(actual, expected) {
    assert.deepEqual(actual, expected);
}
