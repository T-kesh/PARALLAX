import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    ArmyComposition,
    INITIAL_ARMY_COMPOSITION,
    createInitialArmyComposition
} from '../src/world/ArmyComposition.ts';
import {
    UNIT_ARCHETYPES,
    UNIT_ARCHETYPE_ORDER,
    UNIT_TYPE_IDS,
    getUnitArchetype,
    isUnitTypeId
} from '../src/world/UnitArchetypes.ts';

describe('Unit archetypes', () => {
    it('centralizes three distinct, frozen, setting-neutral roles', () => {
        assert.deepEqual([...UNIT_TYPE_IDS], [
            'spear-infantry',
            'archer',
            'cavalry'
        ]);
        assert.equal(UNIT_ARCHETYPE_ORDER.length, 3);

        for (const archetype of UNIT_ARCHETYPE_ORDER) {
            assert.ok(Object.isFrozen(archetype));
            assert.equal(typeof archetype.name, 'string');
            assert.ok(archetype.name.length > 0);
            assert.ok(Number.isSafeInteger(archetype.cost));
            assert.ok(archetype.cost > 0);
            assert.equal(typeof archetype.role, 'string');
            assert.ok(archetype.role.length > 0);
            assert.equal(getUnitArchetype(archetype.id), archetype);
            assert.equal(isUnitTypeId(archetype.id), true);
        }

        assert.ok(Object.isFrozen(UNIT_ARCHETYPES));
        assert.ok(Object.isFrozen(UNIT_ARCHETYPE_ORDER));
        assert.equal(getUnitArchetype('unknown-unit'), null);
        assert.equal(getUnitArchetype(''), null);
        assert.equal(getUnitArchetype(null), null);
        assert.equal(isUnitTypeId('spear-infantry'), true);
    });

    it('keeps provisional recruitment costs easy to rebalance in one place', () => {
        assert.deepEqual(
            UNIT_ARCHETYPE_ORDER.map(archetype => [
                archetype.id,
                archetype.cost
            ]),
            [
                ['spear-infantry', 2],
                ['archer', 3],
                ['cavalry', 5]
            ]
        );
    });
});

describe('Army composition model', () => {
    it('creates the same explicit starting force every time', () => {
        const first = createInitialArmyComposition('player-army-1');
        const second = createInitialArmyComposition('player-army-1');

        assert.deepEqual(first.snapshot(), second.snapshot());
        assert.deepEqual(first.getUnits(), [
            { unitType: 'spear-infantry', quantity: 2 },
            { unitType: 'archer', quantity: 1 }
        ]);
        assert.equal(first.getUnitCount('spear-infantry'), 2);
        assert.equal(first.getUnitCount('archer'), 1);
        assert.equal(first.getUnitCount('cavalry'), 0);
        assert.equal(first.totalUnits, 3);
        assert.deepEqual(
            INITIAL_ARMY_COMPOSITION.map(entry => [
                entry.unitType,
                entry.quantity
            ]),
            [
                ['spear-infantry', 2],
                ['archer', 1]
            ]
        );
    });

    it('supports multiple unit types and correct quantity updates', () => {
        const composition = new ArmyComposition('army-a', [
            { unitType: 'spear-infantry', quantity: 2 }
        ]);

        assert.deepEqual(
            composition.addUnits('archer', 3),
            {
                status: 'added',
                unitType: 'archer',
                quantity: 3,
                unitCount: 3,
                totalUnits: 5
            }
        );
        assert.deepEqual(
            composition.addUnits('cavalry', 2),
            {
                status: 'added',
                unitType: 'cavalry',
                quantity: 2,
                unitCount: 2,
                totalUnits: 7
            }
        );
        assert.deepEqual(
            composition.addUnits('spear-infantry', 1),
            {
                status: 'added',
                unitType: 'spear-infantry',
                quantity: 1,
                unitCount: 3,
                totalUnits: 8
            }
        );

        assert.deepEqual(composition.getUnits(), [
            { unitType: 'spear-infantry', quantity: 3 },
            { unitType: 'archer', quantity: 3 },
            { unitType: 'cavalry', quantity: 2 }
        ]);
        assert.equal(composition.getUnitCount('spear-infantry'), 3);
        assert.equal(composition.getUnitCount('archer'), 3);
        assert.equal(composition.getUnitCount('cavalry'), 2);
        assert.equal(composition.totalUnits, 8);
        assert.equal(composition.getUnitCount('unknown-unit'), 0);
        assert.equal(composition.getUnitCount(null), 0);
    });

    it('combines duplicate initial entries deterministically', () => {
        const composition = new ArmyComposition('army-a', [
            { unitType: 'archer', quantity: 1 },
            { unitType: 'archer', quantity: 2 }
        ]);

        assert.equal(composition.getUnitCount('archer'), 3);
        assert.deepEqual(composition.getUnits(), [
            { unitType: 'archer', quantity: 3 }
        ]);
    });

    it('rejects invalid quantities without mutating composition', () => {
        const composition = createInitialArmyComposition('army-a');
        const before = composition.snapshot();

        for (const quantity of [0, -1, -2, 1.5, Number.NaN, Infinity, '2', null, undefined]) {
            assert.deepEqual(
                composition.addUnits('spear-infantry', quantity),
                { status: 'rejected', reason: 'invalid-quantity' }
            );
            assert.deepEqual(composition.snapshot(), before);
        }
    });

    it('rejects unknown and malformed unit types without mutating composition', () => {
        const composition = createInitialArmyComposition('army-a');
        const before = composition.snapshot();

        for (const unitType of ['unknown', '', null, undefined, 3, 'toString']) {
            assert.deepEqual(
                composition.addUnits(unitType, 1),
                { status: 'rejected', reason: 'unknown-unit-type' }
            );
            assert.deepEqual(composition.snapshot(), before);
        }
    });

    it('rejects aggregate totals beyond the safe integer range', () => {
        const composition = new ArmyComposition('army-a', [
            {
                unitType: 'spear-infantry',
                quantity: Number.MAX_SAFE_INTEGER
            }
        ]);
        const before = composition.snapshot();

        assert.deepEqual(
            composition.addUnits('archer', 1),
            { status: 'rejected', reason: 'invalid-quantity' }
        );
        assert.deepEqual(composition.snapshot(), before);
        assert.equal(composition.totalUnits, Number.MAX_SAFE_INTEGER);

        assert.throws(
            () => new ArmyComposition('army-b', [
                {
                    unitType: 'spear-infantry',
                    quantity: Number.MAX_SAFE_INTEGER
                },
                { unitType: 'archer', quantity: 1 }
            ]),
            /safe integer range/
        );
    });

    it('validates army ids and initial setup', () => {
        assert.throws(
            () => new ArmyComposition('  '),
            /identifier/
        );
        assert.throws(
            () => new ArmyComposition('army-a', [
                { unitType: 'unknown', quantity: 1 }
            ]),
            /Unknown initial unit type/
        );
        assert.throws(
            () => new ArmyComposition('army-a', [
                { unitType: 'archer', quantity: 0 }
            ]),
            /Invalid initial quantity/
        );
    });

    it('exposes frozen copies that cannot rewrite shared definitions', () => {
        const composition = createInitialArmyComposition('army-a');
        const units = composition.getUnits();
        const snapshot = composition.snapshot();
        const before = structuredClone(UNIT_ARCHETYPES);

        assert.ok(Object.isFrozen(units));
        assert.ok(units.every(Object.isFrozen));
        assert.ok(Object.isFrozen(snapshot));
        assert.ok(Object.isFrozen(snapshot.units));

        assert.throws(() => {
            units[0].quantity = 99;
        }, TypeError);
        assert.throws(() => {
            snapshot.units.push({ unitType: 'cavalry', quantity: 1 });
        }, TypeError);
        assert.throws(() => {
            UNIT_ARCHETYPES.archer.cost = 0;
        }, TypeError);

        assert.deepEqual(UNIT_ARCHETYPES, before);
        assert.equal(composition.getUnitCount('spear-infantry'), 2);
        assert.equal(UNIT_ARCHETYPES.archer.cost, 3);

        composition.addUnits('cavalry', 1);
        assert.deepEqual(UNIT_ARCHETYPES, before);
        assert.deepEqual(composition.snapshot(), {
            armyId: 'army-a',
            totalUnits: 4,
            units: [
                { unitType: 'spear-infantry', quantity: 2 },
                { unitType: 'archer', quantity: 1 },
                { unitType: 'cavalry', quantity: 1 }
            ]
        });
    });
});
