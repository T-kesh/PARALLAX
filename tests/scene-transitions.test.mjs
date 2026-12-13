import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CampaignRuntime } from '../src/campaign/CampaignRuntime.ts';
import { TALLYWOOD_SITE_ID } from '../src/campaign/WorldState.ts';
import { SettlementSession } from '../src/founding/SettlementSession.ts';
import { CampaignSave } from '../src/game/CampaignSave.ts';

function makeStorage() {
    const map = new Map();
    return {
        map,
        storage: {
            getItem: key => map.get(key) ?? null,
            setItem: (key, value) => map.set(key, value)
        }
    };
}

describe('Unified CampaignRuntime across Settlement, Region, and Warfare perspectives', () => {
    it('shares one authoritative WorldState across Settlement, Region, and Warfare without reload', () => {
        const { storage } = makeStorage();
        const runtime = CampaignRuntime.fromStorage(storage);
        const settlement = new SettlementSession(runtime);
        const warfareSave = new CampaignSave(runtime);

        // Start in Settlement (Chapter I)
        assert.equal(runtime.state.campaign.activePerspective, 'settlement');
        assert.equal(runtime.getHomeRegionalSummary().neighbour, null);

        // Switch to Region, survey escort road, and deliver 4 meals to Tallywood
        runtime.setPerspective('region');
        settlement.survey();
        const afterSurvey = runtime.getHomeRegionalSummary();
        assert.equal(afterSurvey.neighbour?.name, 'Tallywood');
        assert.equal(runtime.state.settlements[TALLYWOOD_SITE_ID].relation, 'neutral');
        assert.equal(runtime.visibility.isDiscovered({ col: 12, row: 14 }), true);

        const mealsBefore = settlement.state.meals;
        settlement.deliver();
        assert.equal(settlement.state.meals, mealsBefore - 4);
        assert.equal(runtime.state.settlements[TALLYWOOD_SITE_ID].relation, 'agreement');
        assert.equal(runtime.state.routes[0].status, 'active');

        // Enter Warfare and record a round + discovery + claim on the same runtime
        runtime.setPerspective('warfare');
        warfareSave.append({ kind: 'round' });
        runtime.syncWarfareEconomyAndRound(2, 3, 3);
        runtime.recordDiscoveredHexes([{ col: 16, row: 8 }]);
        runtime.recordSettlementControl(TALLYWOOD_SITE_ID, 'player');

        // Return to Settlement — shifts remain distinct from regional rounds
        runtime.setPerspective('settlement');
        assert.equal(runtime.state.clock.settlementShift, 1);
        assert.equal(runtime.state.clock.regionalRound, 2);
        assert.equal(runtime.state.economy.supplies, 3);
        assert.equal(runtime.state.settlements[TALLYWOOD_SITE_ID].controller, 'player');

        // Simulate browser refresh — all three perspectives restore from the single save
        const reloaded = CampaignRuntime.fromStorage(storage);
        assert.equal(reloaded.state.campaign.activePerspective, 'settlement');
        assert.equal(reloaded.state.homeSettlement.agreement, true);
        assert.equal(reloaded.state.homeSettlement.meals, mealsBefore - 4);
        assert.equal(reloaded.state.clock.regionalRound, 2);
        assert.equal(reloaded.state.economy.supplies, 3);
        assert.equal(reloaded.state.warfare.actions.length, 1);
        assert.equal(reloaded.visibility.isDiscovered({ col: 16, row: 8 }), true);
    });
});
