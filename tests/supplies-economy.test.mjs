import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SettlementControlRegistry } from '../src/world/SettlementControl.ts';
import {
    BASE_SUPPLIES_YIELD,
    SuppliesEconomy,
    calculateSettlementYield
} from '../src/world/SuppliesEconomy.ts';

function site(id, settlementType, col = 0, row = 0) {
    return { id, kind: 'settlement', settlementType, col, row };
}

function snapshot(entries = []) {
    return new Map(entries);
}

function controlled(siteId, controller = 'player') {
    return [siteId, controller];
}

function claimant(settlement) {
    return {
        position: { col: settlement.col, row: settlement.row },
        animating: false,
        hasPendingStep: false,
        hasMovementOrder: false
    };
}

function produce(economy, ownership, round = 1) {
    return economy.resolveRound(round, ownership);
}

describe('Supplies production model', () => {
    it('uses the generated tier base yields and a flat development bonus', () => {
        assert.deepEqual(BASE_SUPPLIES_YIELD, {
            Hamlet: 1,
            Village: 2,
            Town: 3
        });

        assert.deepEqual(calculateSettlementYield('Hamlet'), {
            baseYield: 1,
            developmentBonus: 0,
            totalYield: 1
        });
        assert.deepEqual(calculateSettlementYield('Village', 2), {
            baseYield: 2,
            developmentBonus: 2,
            totalYield: 4
        });
        assert.deepEqual(calculateSettlementYield('Town', 1), {
            baseYield: 3,
            developmentBonus: 1,
            totalYield: 4
        });
    });

    it('normalizes development levels and safely handles invalid types', () => {
        assert.deepEqual(calculateSettlementYield('Hamlet', -4), {
            baseYield: 1,
            developmentBonus: 0,
            totalYield: 1
        });
        assert.deepEqual(calculateSettlementYield('Hamlet', 2.9), {
            baseYield: 1,
            developmentBonus: 2,
            totalYield: 3
        });
        assert.deepEqual(calculateSettlementYield('Hamlet', Number.NaN), {
            baseYield: 1,
            developmentBonus: 0,
            totalYield: 1
        });
        assert.deepEqual(calculateSettlementYield('Fortress'), {
            baseYield: 0,
            developmentBonus: 0,
            totalYield: 0
        });
        assert.deepEqual(calculateSettlementYield(null, 3), {
            baseYield: 0,
            developmentBonus: 0,
            totalYield: 0
        });
    });
});

describe('Supplies economy resolution', () => {
    it('produces nothing from neutral settlements', () => {
        const economy = new SuppliesEconomy([
            site('n1', 'Hamlet'),
            site('n2', 'Village'),
            site('n3', 'Town')
        ]);
        const result = produce(economy, snapshot());

        assert.equal(result.totalProduced, 0);
        assert.equal(result.newBalance, 0);
        assert.equal(result.producingSettlementCount, 0);
        assert.equal(economy.getSupplies('player'), 0);
        assert.ok(result.contributions.every(entry => entry.produced === 0));
    });

    it('pays correct base yields for player-controlled Hamlets, Villages and Towns', () => {
        const sites = [
            site('hamlet', 'Hamlet'),
            site('village', 'Village'),
            site('town', 'Town')
        ];
        const economy = new SuppliesEconomy(sites);
        const result = produce(economy, snapshot([
            controlled('hamlet'),
            controlled('village'),
            controlled('town')
        ]), 4);

        const byId = new Map(result.contributions.map(entry => [
            entry.siteId,
            entry
        ]));

        assert.equal(byId.get('hamlet').baseYield, 1);
        assert.equal(byId.get('hamlet').produced, 1);
        assert.equal(byId.get('village').baseYield, 2);
        assert.equal(byId.get('village').produced, 2);
        assert.equal(byId.get('town').baseYield, 3);
        assert.equal(byId.get('town').produced, 3);
        assert.equal(result.totalProduced, 6);
        assert.equal(result.newBalance, 6);
        assert.equal(result.producingSettlementCount, 3);
        assert.equal(result.round, 4);
    });

    it('adds one Supplies per development level and keeps generated sites untouched', () => {
        const hamlet = site('hamlet', 'Hamlet');
        const village = site('village', 'Village');
        Object.freeze(hamlet);
        Object.freeze(village);

        const economy = new SuppliesEconomy([hamlet, village]);
        assert.equal(economy.setDevelopmentLevel('hamlet', 2), true);
        assert.equal(economy.setDevelopmentLevel('village', 1), true);
        assert.equal(economy.setDevelopmentLevel('missing', 2), false);
        assert.equal(economy.setDevelopmentLevel('hamlet', -1), false);

        const result = produce(economy, snapshot([
            controlled('hamlet'),
            controlled('village')
        ]));

        const byId = new Map(result.contributions.map(entry => [
            entry.siteId,
            entry
        ]));

        assert.equal(byId.get('hamlet').developmentLevel, 2);
        assert.equal(byId.get('hamlet').developmentBonus, 2);
        assert.equal(byId.get('hamlet').produced, 3);
        assert.equal(byId.get('village').developmentLevel, 1);
        assert.equal(byId.get('village').developmentBonus, 1);
        assert.equal(byId.get('village').produced, 3);
        assert.equal(result.totalProduced, 6);
        assert.deepEqual(hamlet, site('hamlet', 'Hamlet'));
        assert.deepEqual(village, site('village', 'Village'));
    });

    it('aggregates multiple settlements and is independent of input ordering', () => {
        const sites = [
            site('b-village', 'Village'),
            site('c-town', 'Town'),
            site('a-hamlet', 'Hamlet'),
            site('d-neutral', 'Hamlet')
        ];
        const ownership = snapshot([
            controlled('a-hamlet'),
            controlled('b-village'),
            controlled('c-town')
        ]);
        const first = new SuppliesEconomy(sites);
        const second = new SuppliesEconomy([...sites].reverse());

        first.setDevelopmentLevel('a-hamlet', 1);
        second.setDevelopmentLevel('a-hamlet', 1);

        const firstResult = produce(first, ownership);
        const secondResult = produce(second, ownership);

        assert.equal(firstResult.totalProduced, 1 + 2 + 3 + 1);
        assert.equal(firstResult.totalProduced, 7);
        assert.deepEqual(firstResult, secondResult);
        assert.deepEqual(
            firstResult.contributions.map(entry => entry.siteId),
            ['a-hamlet', 'b-village', 'c-town', 'd-neutral']
        );
        assert.equal(first.getSupplies('player'), 7);
        assert.equal(second.getSupplies('player'), 7);
    });

    it('handles unknown, missing and invalid ownership references safely', () => {
        const economy = new SuppliesEconomy([
            site('known', 'Village')
        ]);
        const ownership = snapshot([
            ['known', 'player'],
            ['unknown', 'player'],
            ['also-unknown', 'eastern']
        ]);

        const result = produce(economy, ownership);

        assert.equal(result.totalProduced, 2);
        assert.equal(result.producingSettlementCount, 1);
        assert.equal(result.contributions.length, 1);
        assert.equal(result.contributions[0].siteId, 'known');

        const missingSnapshot = produce(new SuppliesEconomy([
            site('known', 'Village')
        ]), snapshot());
        assert.equal(missingSnapshot.totalProduced, 0);

        const invalidEntries = new SuppliesEconomy([
            site('valid', 'Hamlet')
        ]);
        const invalidSnapshot = snapshot([
            ['valid', 'not-a-faction'],
            [null, 'player'],
            ['', 'player']
        ]);
        const invalidResult = produce(invalidEntries, invalidSnapshot);
        assert.equal(invalidResult.totalProduced, 0);

        assert.deepEqual(
            economy.getSettlementInfo(undefined, 'player'),
            {
                siteId: '',
                settlementType: null,
                controller: null,
                developmentLevel: 0,
                baseYield: 0,
                developmentBonus: 0,
                potentialYield: 0,
                currentOutput: 0
            }
        );
        assert.equal(
            economy.getSettlementInfo(site('ghost', 'Town'), 'player')
                .potentialYield,
            0
        );
    });

    it('only credits player production and never invents Eastern income', () => {
        const economy = new SuppliesEconomy([
            site('player-town', 'Town'),
            site('eastern-town', 'Town')
        ]);
        const result = produce(economy, snapshot([
            controlled('player-town', 'player'),
            controlled('eastern-town', 'eastern')
        ]));
        const eastern = result.contributions.find(
            entry => entry.siteId === 'eastern-town'
        );

        assert.equal(result.totalProduced, 3);
        assert.equal(result.newBalance, 3);
        assert.equal(economy.getSupplies('player'), 3);
        assert.equal(economy.getSupplies('eastern'), 0);
        assert.equal(eastern.produced, 0);
    });

    it('reports each contribution and the aggregate total accurately', () => {
        const economy = new SuppliesEconomy([
            site('hamlet', 'Hamlet'),
            site('village', 'Village'),
            site('town', 'Town')
        ]);
        economy.setDevelopmentLevel('village', 3);

        const result = produce(economy, snapshot([
            controlled('hamlet'),
            controlled('village'),
            controlled('town')
        ]), 7);

        assert.equal(result.round, 7);
        assert.equal(result.faction, 'player');
        assert.equal(result.previousBalance, 0);
        assert.equal(result.totalProduced, 1 + 5 + 3);
        assert.equal(result.newBalance, 9);
        assert.equal(result.producingSettlementCount, 3);
        assert.equal(
            result.contributions.reduce(
                (total, entry) => total + entry.produced,
                0
            ),
            result.totalProduced
        );
        assert.ok(Object.isFrozen(result));
        assert.ok(Object.isFrozen(result.contributions));
        assert.ok(result.contributions.every(Object.isFrozen));
    });

    it('accumulates balance across rounds while reporting each round separately', () => {
        const economy = new SuppliesEconomy([
            site('hamlet', 'Hamlet')
        ]);
        const ownership = snapshot([controlled('hamlet')]);

        const first = produce(economy, ownership, 1);
        const second = produce(economy, ownership, 2);

        assert.equal(first.previousBalance, 0);
        assert.equal(first.newBalance, 1);
        assert.equal(second.previousBalance, 1);
        assert.equal(second.totalProduced, 1);
        assert.equal(second.newBalance, 2);
        assert.equal(economy.getSupplies('player'), 2);
        assert.equal(economy.lastResolution, second);
    });

    it('rejects invalid round numbers', () => {
        const economy = new SuppliesEconomy([site('hamlet', 'Hamlet')]);

        assert.throws(() => produce(economy, snapshot(), 0), /Invalid round/);
        assert.throws(() => produce(economy, snapshot(), 1.5), /Invalid round/);
        assert.throws(
            () => produce(economy, snapshot(), Number.NaN),
            /Invalid round/
        );
    });

    it('supports initial supplies/development and restores them on reset', () => {
        const economy = new SuppliesEconomy([
            site('hamlet', 'Hamlet')
        ], {
            initialPlayerSupplies: 4,
            initialDevelopmentLevels: { hamlet: 2 }
        });

        assert.equal(economy.getSupplies('player'), 4);
        assert.equal(economy.getDevelopmentLevel('hamlet'), 2);

        const result = produce(economy, snapshot([controlled('hamlet')]));
        assert.equal(result.totalProduced, 3);
        assert.equal(result.newBalance, 7);

        economy.setDevelopmentLevel('hamlet', 5);
        produce(economy, snapshot([controlled('hamlet')]));
        assert.equal(economy.getSupplies('player'), 13);

        economy.reset();

        assert.equal(economy.getSupplies('player'), 4);
        assert.equal(economy.getDevelopmentLevel('hamlet'), 2);
        assert.equal(economy.lastResolution, null);
    });
});

describe('Supplies numeric boundaries', () => {
    it('refuses credits and resolutions that would create an unsafe balance', () => {
        const economy = new SuppliesEconomy([
            site('hamlet', 'Hamlet')
        ], {
            initialPlayerSupplies: Number.MAX_SAFE_INTEGER
        });

        assert.equal(economy.creditSupplies(1), false);
        assert.equal(economy.getSupplies('player'), Number.MAX_SAFE_INTEGER);
        assert.equal(economy.creditSupplies(0), true);
        assert.equal(economy.getSupplies('player'), Number.MAX_SAFE_INTEGER);

        assert.throws(
            () => produce(economy, snapshot([controlled('hamlet')])),
            /safe integer range/
        );
        assert.equal(economy.getSupplies('player'), Number.MAX_SAFE_INTEGER);
        assert.equal(economy.lastResolution, null);
    });

    it('rejects unsafe development levels while preserving whole-level normalization', () => {
        const economy = new SuppliesEconomy([site('hamlet', 'Hamlet')]);

        assert.equal(economy.setDevelopmentLevel('hamlet', 2.9), true);
        assert.equal(economy.getDevelopmentLevel('hamlet'), 2);
        assert.equal(
            economy.setDevelopmentLevel(
                'hamlet',
                Number.MAX_SAFE_INTEGER + 2
            ),
            false
        );
        assert.equal(
            economy.setDevelopmentLevel('hamlet', Number.MAX_SAFE_INTEGER),
            false
        );
        assert.equal(economy.setDevelopmentLevel('hamlet', Infinity), false);
        assert.equal(economy.setDevelopmentLevel('hamlet', Number.NaN), false);
        assert.equal(economy.getDevelopmentLevel('hamlet'), 2);
    });
});

describe('Ownership at the resolution boundary', () => {
    it('counts settlements claimed before the boundary', () => {
        const target = site('settlement-2-2', 'Village', 2, 2);
        const registry = new SettlementControlRegistry([target]);
        const economy = new SuppliesEconomy([target]);

        const claim = registry.claim(target, claimant(target));
        assert.equal(claim.status, 'claimed');

        const result = produce(
            economy,
            registry.getOwnershipSnapshot()
        );

        assert.equal(result.totalProduced, 2);
        assert.equal(result.contributions[0].controller, 'player');
    });

    it('does not count a claim made after resolution retroactively', () => {
        const target = site('settlement-2-2', 'Village', 2, 2);
        const registry = new SettlementControlRegistry([target]);
        const economy = new SuppliesEconomy([target]);

        const result = produce(
            economy,
            registry.getOwnershipSnapshot()
        );
        const beforeClaim = structuredClone(result);

        registry.claim(target, claimant(target));

        assert.equal(result.totalProduced, 0);
        assert.deepEqual(result, beforeClaim);
        assert.equal(economy.getSupplies('player'), 0);
        assert.equal(economy.lastResolution, result);

        const next = produce(
            economy,
            registry.getOwnershipSnapshot()
        );
        assert.equal(next.totalProduced, 2);
        assert.equal(next.newBalance, 2);
    });

    it('uses a snapshot, so later ownership changes cannot alter it', () => {
        const first = site('first', 'Hamlet', 0, 0);
        const second = site('second', 'Town', 4, 4);
        const registry = new SettlementControlRegistry([first, second]);
        const snapshotAtBoundary = registry.getOwnershipSnapshot();
        const snapshotMap = snapshotAtBoundary;

        registry.claim(first, claimant(first));
        registry.claim(second, claimant(second));

        assert.equal(snapshotMap.get(first.id), null);
        assert.equal(snapshotMap.get(second.id), null);
        assert.equal(registry.get(first.id).controller, 'player');
        assert.equal(registry.get(second.id).controller, 'player');
    });

    it('snapshots are defensive copies and cannot mutate the registry', () => {
        const target = site('target', 'Hamlet', 1, 1);
        const registry = new SettlementControlRegistry([target]);
        const snapshot = registry.getOwnershipSnapshot();

        assert.notEqual(snapshot, registry.getOwnershipSnapshot());
        const mutable = snapshot;
        mutable.set(target.id, 'eastern');
        mutable.set('injected', 'player');

        assert.equal(registry.get(target.id).controller, null);
        assert.equal(registry.get('injected'), undefined);
        assert.equal(registry.size, 1);

        const nextSnapshot = registry.getOwnershipSnapshot();
        assert.equal(nextSnapshot.get(target.id), null);
        assert.equal(nextSnapshot.has('injected'), false);
    });

    it('keeps completed economic results stable across later ownership changes', () => {
        const target = site('target', 'Town', 3, 3);
        const registry = new SettlementControlRegistry([target]);
        const economy = new SuppliesEconomy([target]);

        registry.claim(target, claimant(target));
        const completed = produce(economy, registry.getOwnershipSnapshot());
        const frozenCopy = structuredClone(completed);

        registry.get(target.id);
        registry.getOwnershipSnapshot().set('target', null);

        assert.deepEqual(completed, frozenCopy);
        assert.equal(completed.totalProduced, 3);
        assert.equal(completed.newBalance, 3);
    });
});
