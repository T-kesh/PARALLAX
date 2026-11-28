import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { visibilityPresentation } from
    '../src/game/presentation/VisibilityPresentation.ts';

describe('Visibility presentation policy', () => {
    it('obscures every information channel for unknown tiles', () => {
        assert.deepEqual(visibilityPresentation('unknown'), {
            showTerrain: false,
            showRememberedSettlement: false,
            showLiveInformation: false,
            showRouteInformation: false
        });
    });

    it('shows remembered static art without live or route information', () => {
        assert.deepEqual(visibilityPresentation('discovered'), {
            showTerrain: true,
            showRememberedSettlement: true,
            showLiveInformation: false,
            showRouteInformation: false
        });
    });

    it('allows all presentation channels for visible tiles', () => {
        assert.deepEqual(visibilityPresentation('visible'), {
            showTerrain: true,
            showRememberedSettlement: true,
            showLiveInformation: true,
            showRouteInformation: true
        });
    });

    it('returns frozen shared policies', () => {
        const policy = visibilityPresentation('unknown');

        assert.equal(Object.isFrozen(policy), true);
        assert.throws(() => {
            policy.showLiveInformation = true;
        }, TypeError);
        assert.equal(
            visibilityPresentation('unknown').showLiveInformation,
            false
        );
    });
});
