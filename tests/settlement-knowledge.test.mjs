import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { summarizeKnownSettlements } from
    '../src/world/SettlementKnowledge.ts';
import { PlayerVisibility } from '../src/world/Visibility.ts';

const locations = Object.freeze([
    Object.freeze({
        id: 'west-hamlet', kind: 'settlement', settlementType: 'Hamlet',
        col: 1, row: 1
    }),
    Object.freeze({
        id: 'frontier-village', kind: 'settlement', settlementType: 'Village',
        col: 4, row: 2
    }),
    Object.freeze({
        id: 'east-town', kind: 'settlement', settlementType: 'Town',
        col: 8, row: 3
    })
]);

function regionFor(location) {
    if (location.col < 3) return 'Western homeland';
    if (location.col < 7) return 'Neutral frontier';
    return 'Eastern homeland';
}

describe('Known settlement campaign summary', () => {
    it('does not leak unknown settlements into any aggregate', () => {
        const visibility = new PlayerVisibility('player', {
            width: 10,
            height: 6
        });

        const summary = summarizeKnownSettlements(
            locations,
            visibility,
            regionFor
        );

        assert.equal(summary.count, 0);
        assert.deepEqual(Object.values(summary.byRegion), [0, 0, 0]);
        assert.deepEqual(Object.values(summary.byType), [0, 0, 0]);
    });

    it('counts only remembered ids by region and type', () => {
        const visibility = new PlayerVisibility('player', {
            width: 10,
            height: 6
        });
        visibility.recordSettlementIds(['west-hamlet', 'east-town']);

        const summary = summarizeKnownSettlements(
            locations,
            visibility,
            regionFor
        );

        assert.equal(summary.count, 2);
        assert.deepEqual(summary.byRegion, {
            'Western homeland': 1,
            'Neutral frontier': 0,
            'Eastern homeland': 1
        });
        assert.deepEqual(summary.byType, {
            Hamlet: 1,
            Village: 0,
            Town: 1
        });
    });

    it('returns frozen aggregate records', () => {
        const visibility = new PlayerVisibility('player', {
            width: 10,
            height: 6
        });
        const summary = summarizeKnownSettlements(
            locations,
            visibility,
            regionFor
        );

        assert.equal(Object.isFrozen(summary), true);
        assert.equal(Object.isFrozen(summary.byRegion), true);
        assert.equal(Object.isFrozen(summary.byType), true);
    });
});
