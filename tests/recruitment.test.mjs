import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    ArmyComposition,
    createInitialArmyComposition
} from '../src/world/ArmyComposition.ts';
import {
    ArmyMovementController,
    createArmy
} from '../src/world/ArmyMovement.ts';
import { HexGrid } from '../src/world/HexGrid.ts';
import {
    evaluateRecruitment,
    evaluateRecruitmentAvailability,
    recruitUnits
} from '../src/world/Recruitment.ts';
import { createLocalRoundLifecycle } from '../src/world/RoundLifecycle.ts';
import { SettlementControlRegistry } from '../src/world/SettlementControl.ts';
import { SuppliesEconomy } from '../src/world/SuppliesEconomy.ts';

function site(col = 3, row = 3, settlementType = 'Village') {
    return {
        id: `settlement-${col}-${row}`,
        kind: 'settlement',
        settlementType,
        col,
        row
    };
}

function armyAt(target, overrides = {}) {
    return {
        armyId: 'player-army-1',
        position: { col: target.col, row: target.row },
        animating: false,
        hasPendingStep: false,
        hasMovementOrder: false,
        ...overrides
    };
}

function setup(options = {}) {
    const target = options.target ?? site();
    const economy = options.economy ?? new SuppliesEconomy(
        [target],
        { initialPlayerSupplies: options.supplies ?? 10 }
    );
    const composition = options.composition ??
        createInitialArmyComposition('player-army-1');
    const baseArmy = options.army ?? armyAt(target);
    const request = {
        site: target,
        controller: options.controller === undefined
            ? 'player'
            : options.controller,
        army: {
            ...baseArmy,
            armyId: Object.prototype.hasOwnProperty.call(options, 'armyId')
                ? options.armyId
                : composition.armyId
        },
        composition,
        economy,
        unitType: Object.prototype.hasOwnProperty.call(options, 'unitType')
            ? options.unitType
            : 'spear-infantry',
        quantity: Object.prototype.hasOwnProperty.call(options, 'quantity')
            ? options.quantity
            : 1
    };

    return { target, economy, composition, request };
}

function stateOf(economy, composition) {
    return {
        supplies: economy.getSupplies('player'),
        composition: composition.snapshot()
    };
}

describe('Recruitment availability', () => {
    it('requires a player-controlled settlement with the army stationed there', () => {
        const target = site();

        assert.deepEqual(
            evaluateRecruitmentAvailability(target, 'player', armyAt(target)),
            { status: 'available' }
        );
        assert.deepEqual(
            evaluateRecruitmentAvailability(undefined, 'player', armyAt(target)),
            {
                status: 'unavailable',
                reason: 'settlement-not-found'
            }
        );
        assert.deepEqual(
            evaluateRecruitmentAvailability(target, null, armyAt(target)),
            {
                status: 'unavailable',
                reason: 'settlement-not-player-controlled'
            }
        );
        assert.deepEqual(
            evaluateRecruitmentAvailability(target, 'eastern', armyAt(target)),
            {
                status: 'unavailable',
                reason: 'settlement-not-player-controlled'
            }
        );
        assert.deepEqual(
            evaluateRecruitmentAvailability(
                target,
                'player',
                armyAt(target, { position: { col: 4, row: 3 } })
            ),
            {
                status: 'unavailable',
                reason: 'army-not-present'
            }
        );
    });

    it('rejects moving armies and outstanding movement orders', () => {
        const target = site();

        assert.deepEqual(
            evaluateRecruitmentAvailability(
                target,
                'player',
                armyAt(target, { animating: true })
            ),
            { status: 'unavailable', reason: 'army-animating' }
        );
        assert.deepEqual(
            evaluateRecruitmentAvailability(
                target,
                'player',
                armyAt(target, { hasPendingStep: true })
            ),
            { status: 'unavailable', reason: 'pending-movement' }
        );
        assert.deepEqual(
            evaluateRecruitmentAvailability(
                target,
                'player',
                armyAt(target, { hasMovementOrder: true })
            ),
            { status: 'unavailable', reason: 'pending-movement' }
        );
    });

    it('is a pure check that leaves economy, composition and ownership untouched', () => {
        const target = site();
        const registry = new SettlementControlRegistry([target]);
        const economy = new SuppliesEconomy([target], {
            initialPlayerSupplies: 4
        });
        const composition = createInitialArmyComposition('army-a');

        evaluateRecruitmentAvailability(target, 'player', armyAt(target));

        assert.equal(registry.get(target.id).controller, null);
        assert.equal(economy.getSupplies('player'), 4);
        assert.equal(composition.totalUnits, 3);
    });
});

describe('Recruitment validation', () => {
    it('calculates exact costs for valid unit types and quantities', () => {
        const spear = setup({ supplies: 10 });
        const cavalry = setup({
            supplies: 10,
            unitType: 'cavalry',
            quantity: 2
        });

        assert.deepEqual(evaluateRecruitment(spear.request), {
            status: 'eligible',
            unitType: 'spear-infantry',
            archetype: {
                id: 'spear-infantry',
                name: 'Spear Infantry',
                cost: 2,
                role: 'Line infantry that holds ground and anchors a formation.'
            },
            quantity: 1,
            totalCost: 2,
            supplies: 10
        });
        assert.equal(
            evaluateRecruitment(cavalry.request).totalCost,
            10
        );
    });

    it('rejects unknown unit types and invalid quantities', () => {
        for (const unitType of ['unknown', '', null, 4]) {
            assert.deepEqual(
                evaluateRecruitment(setup({ unitType }).request),
                { status: 'rejected', reason: 'unknown-unit-type' }
            );
        }

        for (const quantity of [0, -1, 1.5, Number.NaN, Infinity, '1', null]) {
            assert.deepEqual(
                evaluateRecruitment(setup({ quantity }).request),
                { status: 'rejected', reason: 'invalid-quantity' }
            );
        }
    });

    it('rejects unaffordable requests without touching state', () => {
        const { request, economy, composition } = setup({
            supplies: 1,
            unitType: 'spear-infantry'
        });
        const before = stateOf(economy, composition);

        assert.deepEqual(
            evaluateRecruitment(request),
            { status: 'rejected', reason: 'insufficient-supplies' }
        );
        assert.deepEqual(stateOf(economy, composition), before);
    });

    it('allows a purchase that exactly matches the balance', () => {
        const { request } = setup({ supplies: 2 });

        assert.equal(evaluateRecruitment(request).status, 'eligible');
    });

    it('requires the army context to match the composition identity', () => {
        const matching = setup({ supplies: 10 });
        const mismatched = setup({
            supplies: 10,
            armyId: 'another-army'
        });
        const missing = setup({ supplies: 10, armyId: '' });

        assert.equal(evaluateRecruitment(matching.request).status, 'eligible');
        assert.deepEqual(
            evaluateRecruitment(mismatched.request),
            { status: 'rejected', reason: 'army-identity-mismatch' }
        );
        assert.deepEqual(
            evaluateRecruitment(missing.request),
            { status: 'rejected', reason: 'army-identity-mismatch' }
        );
    });
});

describe('Recruitment transaction', () => {
    it('recruits one unit, deducts the exact cost and updates composition', () => {
        const { request, economy, composition } = setup({
            supplies: 7,
            unitType: 'archer'
        });
        const result = recruitUnits(request);

        assert.deepEqual(result, {
            status: 'recruited',
            armyId: 'player-army-1',
            unitType: 'archer',
            unitName: 'Archer',
            quantity: 1,
            totalCost: 3,
            previousSupplies: 7,
            remainingSupplies: 4,
            unitCount: 2,
            totalUnits: 4
        });
        assert.equal(economy.getSupplies('player'), 4);
        assert.equal(composition.getUnitCount('archer'), 2);
        assert.equal(composition.getUnitCount('spear-infantry'), 2);
        assert.equal(composition.getUnitCount('cavalry'), 0);
        assert.equal(composition.totalUnits, 4);
        assert.ok(Object.isFrozen(result));
    });

    it('supports batched quantities and leaves the other army untouched', () => {
        const first = createInitialArmyComposition('army-first');
        const second = createInitialArmyComposition('army-second');
        const secondBefore = second.snapshot();
        const { request, economy } = setup({
            supplies: 12,
            unitType: 'cavalry',
            quantity: 2,
            composition: first
        });
        const result = recruitUnits(request);

        assert.equal(result.status, 'recruited');
        assert.equal(result.totalCost, 10);
        assert.equal(result.remainingSupplies, 2);
        assert.equal(first.getUnitCount('cavalry'), 2);
        assert.equal(first.totalUnits, 5);
        assert.deepEqual(second.snapshot(), secondBefore);
        assert.equal(second.getUnitCount('cavalry'), 0);
        assert.equal(economy.getSupplies('player'), 2);
    });

    it('rejects every failed condition without deducting or adding units', () => {
        const cases = [
            { controller: null },
            { controller: 'eastern' },
            {
                army: (target) => armyAt(target, {
                    position: { col: target.col + 1, row: target.row }
                })
            },
            { army: (target) => armyAt(target, { animating: true }) },
            { army: (target) => armyAt(target, { hasPendingStep: true }) },
            { army: (target) => armyAt(target, { hasMovementOrder: true }) },
            { unitType: 'unknown-unit' },
            { quantity: 0 },
            { quantity: 1.5 },
            { supplies: 1 }
        ];

        for (const options of cases) {
            const target = site();
            const { request, economy, composition } = setup({
                ...options,
                target,
                army: options.army
                    ? options.army(target)
                    : armyAt(target)
            });
            const before = stateOf(economy, composition);
            const result = recruitUnits(request);

            assert.equal(result.status, 'rejected');
            assert.deepEqual(stateOf(economy, composition), before);
            assert.equal(composition.totalUnits, 3);
        }
    });

    it('does not change settlement ownership or auto-recruit a neutral site', () => {
        const target = site();
        const registry = new SettlementControlRegistry([target]);
        const { request, economy, composition } = setup({
            target,
            controller: null,
            supplies: 10
        });
        const result = recruitUnits(request);

        assert.deepEqual(result, {
            status: 'rejected',
            reason: 'settlement-not-player-controlled'
        });
        assert.equal(registry.get(target.id).controller, null);
        assert.equal(economy.getSupplies('player'), 10);
        assert.equal(composition.totalUnits, 3);
    });

    it('debits only through the validated transaction', () => {
        const economy = new SuppliesEconomy([site()], {
            initialPlayerSupplies: 5
        });

        assert.equal(economy.spendSupplies(2), true);
        assert.equal(economy.getSupplies('player'), 3);
        assert.equal(economy.spendSupplies(4), false);
        assert.equal(economy.getSupplies('player'), 3);
        assert.equal(economy.spendSupplies(-1), false);
        assert.equal(economy.spendSupplies(1.5), false);
        assert.equal(economy.getSupplies('player'), 3);
    });

    it('does not mutate either side when army identities differ', () => {
        const { request, economy, composition } = setup({
            supplies: 10,
            armyId: 'another-army'
        });
        const before = stateOf(economy, composition);

        assert.deepEqual(
            recruitUnits(request),
            { status: 'rejected', reason: 'army-identity-mismatch' }
        );
        assert.deepEqual(stateOf(economy, composition), before);
    });
});

describe('Recruitment compensation', () => {
    it('refunds exactly when composition rejects after the debit', () => {
        const composition = new ArmyComposition('player-army-1', [
            {
                unitType: 'spear-infantry',
                quantity: Number.MAX_SAFE_INTEGER
            }
        ]);
        const { request, economy } = setup({
            supplies: 7,
            composition,
            unitType: 'spear-infantry',
            quantity: 1
        });
        const suppliesBefore = economy.getSupplies('player');
        const compositionBefore = composition.snapshot();

        assert.deepEqual(
            recruitUnits(request),
            { status: 'rejected', reason: 'invalid-quantity' }
        );
        assert.equal(economy.getSupplies('player'), suppliesBefore);
        assert.deepEqual(composition.snapshot(), compositionBefore);
    });

    it('surfaces a failed refund instead of reporting a normal rejection', () => {
        const composition = new ArmyComposition('player-army-1', [
            {
                unitType: 'spear-infantry',
                quantity: Number.MAX_SAFE_INTEGER
            }
        ]);
        const economy = {
            supplies: 7,
            getSupplies() {
                return this.supplies;
            },
            spendSupplies(amount) {
                this.supplies -= amount;
                return true;
            },
            creditSupplies() {
                return false;
            }
        };
        const result = recruitUnits({
            site: site(),
            controller: 'player',
            army: armyAt(site(), { armyId: 'player-army-1' }),
            composition,
            economy,
            unitType: 'spear-infantry',
            quantity: 1
        });

        assert.deepEqual(result, {
            status: 'rejected',
            reason: 'compensation-failed'
        });
        assert.equal(economy.supplies, 5);
    });
});

describe('Recruitment integration', () => {
    function makeMovementWorld() {
        const tiles = Array.from({ length: 6 }, (_, col) =>
            Array.from({ length: 4 }, (_, row) => ({
                col,
                row,
                traversable: true,
                movementCost: 1
            }))
        ).flat();
        const grid = new HexGrid(6, 4, tiles);
        const army = createArmy('player-army-1', { col: 1, row: 1 }, 4, grid);
        const controller = new ArmyMovementController(army, grid);

        return { grid, army, controller };
    }

    it('leaves position, movement points and orders untouched', () => {
        const { grid, army, controller } = makeMovementWorld();
        const target = site(1, 1, 'Hamlet');
        const composition = createInitialArmyComposition(army.id);
        const economy = new SuppliesEconomy([target], {
            initialPlayerSupplies: 6
        });
        const before = structuredClone(army);
        const result = recruitUnits({
            site: target,
            controller: 'player',
            army: armyAt(target, {
                position: { ...army.position }
            }),
            composition,
            economy,
            unitType: 'cavalry',
            quantity: 1
        });

        assert.equal(result.status, 'recruited');
        assert.deepEqual(army, before);
        assert.equal(army.remainingMovement, 4);
        assert.equal(army.movementOrder, null);

        assert.equal(
            controller.requestOrder({ col: 5, row: 1 }).status,
            'found'
        );
        const preparation = controller.prepareNextStep();
        assert.equal(preparation.status, 'ready');
        controller.completeStep(preparation.step.id);

        assert.deepEqual(army.position, { col: 2, row: 1 });
        assert.equal(army.remainingMovement, 3);
        assert.ok(army.movementOrder);
        assert.ok(grid.get(2, 1));
    });

    it('does not disturb round resolution or continued Supplies production', () => {
        const { army, controller } = makeMovementWorld();
        const target = site(1, 1, 'Village');
        const registry = new SettlementControlRegistry([target]);
        const economy = new SuppliesEconomy([target], {
            initialPlayerSupplies: 5
        });
        const composition = createInitialArmyComposition(army.id);

        assert.equal(
            registry.claim(target, {
                position: { ...army.position },
                animating: false,
                hasPendingStep: false,
                hasMovementOrder: false
            }).status,
            'claimed'
        );

        const recruitment = recruitUnits({
            site: target,
            controller: registry.get(target.id).controller,
            army: armyAt(target, {
                position: { ...army.position }
            }),
            composition,
            economy,
            unitType: 'spear-infantry',
            quantity: 1
        });

        assert.equal(recruitment.status, 'recruited');
        assert.equal(economy.getSupplies('player'), 3);

        const lifecycle = createLocalRoundLifecycle(
            controller,
            registry,
            economy
        );
        const first = lifecycle.requestEndTurn();

        assert.equal(first.status, 'resolved');
        assert.equal(first.resolution.resolvedRound, 1);
        assert.equal(first.resolution.nextRound, 2);
        assert.equal(first.resolution.suppliesEarned, 2);
        assert.equal(first.resolution.suppliesBalance, 5);
        assert.equal(lifecycle.round, 2);
        assert.equal(army.remainingMovement, 4);
        assert.equal(registry.get(target.id).controller, 'player');
        assert.equal(composition.getUnitCount('spear-infantry'), 3);

        const second = lifecycle.requestEndTurn();

        assert.equal(second.status, 'resolved');
        assert.equal(second.resolution.suppliesEarned, 2);
        assert.equal(second.resolution.suppliesBalance, 7);
        assert.equal(lifecycle.round, 3);
        assert.equal(registry.get(target.id).controller, 'player');
        assert.equal(composition.getUnitCount('spear-infantry'), 3);
    });
});
