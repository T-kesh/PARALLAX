import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    CAMPAIGN_SCHEMA_VERSION,
    createInitialWorldState,
    HOME_SITE_ID,
    TALLYWOOD_SITE_ID,
    validateWorldState
} from '../src/campaign/WorldState.ts';

describe('WorldState schema and structural validation', () => {
    it('creates a valid initial Chapter I campaign in Alder Clearing using geography v2', () => {
        const state = createInitialWorldState();
        assert.doesNotThrow(() => validateWorldState(state));
        assert.equal(state.schemaVersion, CAMPAIGN_SCHEMA_VERSION);
        assert.equal(state.world.geographyVersion, 2);
        assert.equal(state.campaign.chapter, 1);
        assert.equal(state.campaign.activePerspective, 'settlement');
        assert.equal(state.clock.settlementShift, 1);
        assert.equal(state.clock.regionalRound, 1);
        assert.equal(state.settlements[HOME_SITE_ID].controller, 'player');
        assert.equal(state.settlements[TALLYWOOD_SITE_ID].relation, 'unknown');
        assert.deepEqual(state.knowledge.discoveredHexes, ['13,14']);
    });

    it('accepts structurally valid future expansions without hardcoded resident or survey limits', () => {
        const state = createInitialWorldState();
        state.homeSettlement.residents.push({ id: 'settler-7', job: 'forage' });
        state.knowledge.discoveredHexes.push('14,13', '15,12', '16,8');
        state.campaign.chapter = 2;
        state.clock.settlementShift = 12;
        state.clock.regionalRound = 4;
        assert.doesNotThrow(() => validateWorldState(state));
    });

    it('rejects malformed versions, negative counts, out-of-bounds hexes, and invalid footprints', () => {
        const badSchema = createInitialWorldState();
        badSchema.schemaVersion = 99;
        assert.throws(() => validateWorldState(badSchema), /schemaVersion/);

        const badHex = createInitialWorldState();
        badHex.knowledge.discoveredHexes.push('99,99');
        assert.throws(() => validateWorldState(badHex), /discovered hex/);

        const badClock = createInitialWorldState();
        badClock.clock.settlementShift = 0;
        assert.throws(() => validateWorldState(badClock), /settlementShift/);

        const badLayout = createInitialWorldState();
        badLayout.homeSettlement.layout = 9;
        assert.throws(() => validateWorldState(badLayout), /layout/);
    });
});
