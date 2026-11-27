import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    SettlementControlRegistry,
    evaluateSettlementClaim,
    factionLabel
} from '../src/world/SettlementControl.ts';
import { WorldGenerator } from '../src/world/WorldGenerator.ts';

const SEED = 'settlement-control-validation';

function site(id, col, row, settlementType = 'Hamlet') {
    return {
        id,
        kind: 'settlement',
        settlementType,
        col,
        row
    };
}

function armyAt(settlement, overrides = {}) {
    return {
        position: {
            col: settlement.col,
            row: settlement.row
        },
        animating: false,
        hasPendingStep: false,
        hasMovementOrder: false,
        ...overrides
    };
}

function makeRegistry(...sites) {
    return new SettlementControlRegistry(sites);
}

function locationSignature(world) {
    return world.locations
        .map(location =>
            `${location.id}:${location.kind}:${location.settlementType}:` +
            `${location.col},${location.row}`
        )
        .join('|');
}

describe('Settlement control registry', () => {
    it('creates exactly one neutral state for every site, keyed by id', () => {
        const sites = [
            site('settlement-2-4', 2, 4, 'Village'),
            site('settlement-7-1', 7, 1, 'Hamlet'),
            site('settlement-9-8', 9, 8, 'Town')
        ];
        const registry = makeRegistry(...sites);

        assert.equal(registry.size, sites.length);

        for (const entry of sites) {
            const state = registry.get(entry.id);

            assert.ok(state);
            assert.equal(state.siteId, entry.id);
            assert.equal(state.controller, null);
        }

        const controllers = registry.getControllers();

        assert.equal(controllers.size, sites.length);
        for (const entry of sites) {
            assert.equal(controllers.get(entry.id), null);
        }
    });

    it('does not rely on array position and rejects duplicate ids', () => {
        const registry = makeRegistry(
            site('settlement-4-4', 4, 4),
            site('settlement-1-1', 1, 1)
        );

        assert.equal(registry.get('settlement-1-1')?.siteId, 'settlement-1-1');
        assert.equal(registry.get('settlement-4-4')?.siteId, 'settlement-4-4');

        assert.throws(
            () => makeRegistry(
                site('settlement-4-4', 4, 4),
                site('settlement-4-4', 9, 9)
            ),
            /Duplicate settlement site id/
        );
    });

    it('creates one state per generated settlement', () => {
        const world = new WorldGenerator(SEED).generate(30, 24);
        const registry = new SettlementControlRegistry(world.locations);
        const generatedIds = new Set(world.locations.map(location => location.id));

        assert.equal(registry.size, world.locations.length);
        assert.equal(registry.getControllers().size, generatedIds.size);

        for (const id of generatedIds) {
            assert.equal(registry.get(id)?.controller, null);
        }

        for (const location of world.locations) {
            assert.equal(registry.get(location.id)?.siteId, location.id);
        }
    });

    it('labels uncontrolled and controlled factions consistently', () => {
        assert.equal(factionLabel(null), 'Neutral');
        assert.equal(factionLabel('player'), 'Player');
        assert.equal(factionLabel('eastern'), 'Eastern');
    });
});

describe('Settlement claim eligibility', () => {
    it('is a pure check that leaves state untouched', () => {
        const target = site('settlement-3-3', 3, 3);
        const registry = makeRegistry(target);
        const check = registry.evaluateClaim(target, armyAt(target));

        assert.deepEqual(check, { status: 'eligible' });
        assert.equal(registry.get(target.id)?.controller, null);
    });

    it('requires the army on the exact settlement hex', () => {
        const target = site('settlement-3-3', 3, 3);
        const registry = makeRegistry(target);
        const adjacent = armyAt(target, {
            position: { col: 4, row: 3 }
        });
        const sameColumn = armyAt(target, {
            position: { col: 3, row: 4 }
        });

        assert.deepEqual(
            registry.evaluateClaim(target, adjacent),
            { status: 'rejected', reason: 'army-not-present' }
        );
        assert.deepEqual(
            registry.evaluateClaim(target, sameColumn),
            { status: 'rejected', reason: 'army-not-present' }
        );
        assert.equal(registry.get(target.id)?.controller, null);
    });

    it('rejects while the army is animating', () => {
        const target = site('settlement-3-3', 3, 3);
        const registry = makeRegistry(target);

        assert.deepEqual(
            registry.evaluateClaim(
                target,
                armyAt(target, { animating: true })
            ),
            { status: 'rejected', reason: 'army-animating' }
        );
        assert.equal(registry.get(target.id)?.controller, null);
    });

    it('rejects a pending step or an outstanding movement order', () => {
        const target = site('settlement-3-3', 3, 3);
        const registry = makeRegistry(target);

        assert.deepEqual(
            registry.evaluateClaim(
                target,
                armyAt(target, { hasPendingStep: true })
            ),
            { status: 'rejected', reason: 'pending-movement' }
        );
        assert.deepEqual(
            registry.evaluateClaim(
                target,
                armyAt(target, { hasMovementOrder: true })
            ),
            { status: 'rejected', reason: 'pending-movement' }
        );
        assert.equal(registry.get(target.id)?.controller, null);
    });

    it('rejects an unknown site object or id', () => {
        const known = site('settlement-3-3', 3, 3);
        const unknown = site('settlement-5-5', 5, 5);
        const registry = makeRegistry(known);

        assert.deepEqual(
            registry.evaluateClaim(undefined, armyAt(known)),
            { status: 'rejected', reason: 'settlement-not-found' }
        );
        assert.deepEqual(
            registry.evaluateClaim(unknown, armyAt(unknown)),
            { status: 'rejected', reason: 'settlement-not-found' }
        );
    });
});

describe('Settlement claim transaction', () => {
    it('claims a valid neutral settlement for the player', () => {
        const target = site('settlement-3-3', 3, 3, 'Village');
        const registry = makeRegistry(target);
        const result = registry.claim(target, armyAt(target));

        assert.deepEqual(result, {
            status: 'claimed',
            siteId: target.id,
            controller: 'player'
        });
        assert.equal(registry.get(target.id)?.controller, 'player');
    });

    it('rejects claiming the same settlement twice without changing it', () => {
        const target = site('settlement-3-3', 3, 3);
        const registry = makeRegistry(target);

        registry.claim(target, armyAt(target));
        const second = registry.claim(target, armyAt(target));

        assert.deepEqual(second, {
            status: 'rejected',
            reason: 'not-neutral'
        });
        assert.equal(registry.get(target.id)?.controller, 'player');
    });

    it('rejects a claim while the army is away from the hex', () => {
        const target = site('settlement-3-3', 3, 3);
        const registry = makeRegistry(target);
        const result = registry.claim(
            target,
            armyAt(target, { position: { col: 4, row: 4 } })
        );

        assert.deepEqual(result, {
            status: 'rejected',
            reason: 'army-not-present'
        });
        assert.equal(registry.get(target.id)?.controller, null);
    });

    it('rejects a claim while animating or with outstanding movement', () => {
        const target = site('settlement-3-3', 3, 3);
        const registry = makeRegistry(target);

        assert.deepEqual(
            registry.claim(target, armyAt(target, { animating: true })),
            { status: 'rejected', reason: 'army-animating' }
        );
        assert.deepEqual(
            registry.claim(target, armyAt(target, { hasPendingStep: true })),
            { status: 'rejected', reason: 'pending-movement' }
        );
        assert.deepEqual(
            registry.claim(target, armyAt(target, { hasMovementOrder: true })),
            { status: 'rejected', reason: 'pending-movement' }
        );
        assert.equal(registry.get(target.id)?.controller, null);
    });

    it('rejects a claim for a settlement that does not exist', () => {
        const target = site('settlement-3-3', 3, 3);
        const missing = site('settlement-9-9', 9, 9);
        const registry = makeRegistry(target);

        assert.deepEqual(
            registry.claim(undefined, armyAt(target)),
            { status: 'rejected', reason: 'settlement-not-found' }
        );
        assert.deepEqual(
            registry.claim(missing, armyAt(missing)),
            { status: 'rejected', reason: 'settlement-not-found' }
        );
        assert.equal(registry.size, 1);
        assert.equal(registry.get(target.id)?.controller, null);
    });

    it('changes only the target settlement', () => {
        const first = site('settlement-2-2', 2, 2);
        const second = site('settlement-6-6', 6, 6);
        const registry = makeRegistry(first, second);

        registry.claim(first, armyAt(first));

        assert.equal(registry.get(first.id)?.controller, 'player');
        assert.equal(registry.get(second.id)?.controller, null);
        assert.equal(registry.claim(second, armyAt(second)).status, 'claimed');
        assert.equal(registry.get(second.id)?.controller, 'player');
    });

    it('leaves generated site objects frozen and unchanged', () => {
        const world = new WorldGenerator(SEED).generate(24, 18);
        const before = structuredClone(world.locations);

        for (const location of world.locations) {
            Object.freeze(location);
        }
        Object.freeze(world.locations);

        const registry = new SettlementControlRegistry(world.locations);
        const target = world.locations[0];
        const result = registry.claim(target, armyAt(target));

        assert.equal(result.status, 'claimed');
        assert.deepEqual(world.locations, before);
        assert.ok(world.locations.every(location =>
            !Object.hasOwn(location, 'controller')
        ));
    });

    it('keeps settlement ids and world generation deterministic', () => {
        const first = new WorldGenerator(SEED).generate(30, 24);
        const second = new WorldGenerator(SEED).generate(30, 24);

        assert.deepEqual(first.locations, second.locations);
        assert.deepEqual(first.tiles, second.tiles);
        assert.equal(locationSignature(first), locationSignature(second));

        const registry = new SettlementControlRegistry(first.locations);
        const target = first.locations[0];
        registry.claim(target, armyAt(target));

        assert.equal(locationSignature(first), locationSignature(second));
        assert.equal(target.id, `settlement-${target.col}-${target.row}`);
    });
});
