import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CampaignRuntime } from '../src/campaign/CampaignRuntime.ts';
import { CAMPAIGN_STORAGE_KEY, CampaignStore } from '../src/campaign/CampaignStore.ts';
import {
    evaluateProvisioning,
    PROVISIONING_PACK
} from '../src/campaign/Provisioning.ts';
import { createInitialWorldState } from '../src/campaign/WorldState.ts';

function memoryStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value),
        raw: () => map
    };
}

describe('Local-to-regional provisioning bridge', () => {
    it('evaluates affordability and enforces the household meal floor', () => {
        const state = createInitialWorldState();
        // Initial: 4 residents + leader = population 5, meals = 15, timber = 9.
        const initial = evaluateProvisioning(state);
        assert.equal(initial.eligible, true);
        if (initial.eligible) {
            assert.equal(initial.mealFloor, 5);
            assert.equal(initial.mealsAfter, 15 - PROVISIONING_PACK.meals);
            assert.equal(initial.timberAfter, 9 - PROVISIONING_PACK.timber);
            assert.equal(initial.suppliesAfter, PROVISIONING_PACK.supplies);
        }

        // Exact meal-floor boundary: meals = population (5) + 4 = 9 -> allowed.
        state.homeSettlement.meals = 9;
        assert.equal(evaluateProvisioning(state).eligible, true);

        // One meal below floor: meals = 8 -> rejected with meal-floor.
        state.homeSettlement.meals = 8;
        const floorReject = evaluateProvisioning(state);
        assert.equal(floorReject.eligible, false);
        if (!floorReject.eligible) {
            assert.equal(floorReject.reason, 'meal-floor');
            assert.equal(floorReject.mealFloor, 5);
        }

        // Sufficient meals, insufficient timber -> rejected with insufficient-timber.
        state.homeSettlement.meals = 15;
        state.homeSettlement.timber = PROVISIONING_PACK.timber - 1;
        const timberReject = evaluateProvisioning(state);
        assert.equal(timberReject.eligible, false);
        if (!timberReject.eligible) {
            assert.equal(timberReject.reason, 'insufficient-timber');
        }
    });

    it('atomically deducts local resources, credits regional Supplies, and records ledger', () => {
        const storage = memoryStorage();
        const runtime = CampaignRuntime.fromStorage(storage);

        const result = runtime.packRegionalSupplies('wagon', 'tx-wagon-1');
        assert.equal(result.status, 'provisioned');
        if (result.status === 'provisioned') {
            assert.equal(result.mealsRemaining, 15 - PROVISIONING_PACK.meals);
            assert.equal(result.timberRemaining, 9 - PROVISIONING_PACK.timber);
            assert.equal(result.suppliesBalance, PROVISIONING_PACK.supplies);
            assert.equal(result.transaction.id, 'tx-wagon-1');
            assert.equal(result.transaction.source, 'wagon');
        }

        assert.equal(runtime.state.homeSettlement.meals, 15 - PROVISIONING_PACK.meals);
        assert.equal(runtime.state.homeSettlement.timber, 9 - PROVISIONING_PACK.timber);
        assert.equal(runtime.state.economy.supplies, PROVISIONING_PACK.supplies);
        assert.equal(runtime.economy.getSupplies('player'), PROVISIONING_PACK.supplies);
        assert.equal(runtime.state.economy.ledger.length, 1);

        // Persists across reload into a fresh CampaignRuntime.
        const reloaded = CampaignRuntime.fromStorage(storage);
        assert.equal(reloaded.state.economy.supplies, PROVISIONING_PACK.supplies);
        assert.equal(reloaded.economy.getSupplies('player'), PROVISIONING_PACK.supplies);
        assert.equal(reloaded.state.economy.ledger.length, 1);
        assert.equal(reloaded.state.economy.ledger[0].id, 'tx-wagon-1');
    });

    it('rejects duplicate transactionIds idempotently without double-charging or double-crediting', () => {
        const storage = memoryStorage();
        const runtime = CampaignRuntime.fromStorage(storage);

        const first = runtime.packRegionalSupplies('region', 'tx-unique-1');
        assert.equal(first.status, 'provisioned');

        const duplicate = runtime.packRegionalSupplies('region', 'tx-unique-1');
        assert.equal(duplicate.status, 'rejected');
        if (duplicate.status === 'rejected') {
            assert.equal(duplicate.reason, 'duplicate-transaction');
        }

        assert.equal(runtime.state.homeSettlement.meals, 15 - PROVISIONING_PACK.meals);
        assert.equal(runtime.state.homeSettlement.timber, 9 - PROVISIONING_PACK.timber);
        assert.equal(runtime.state.economy.supplies, PROVISIONING_PACK.supplies);
        assert.equal(runtime.state.economy.ledger.length, 1);
    });

    it('rolls back cleanly if storage persistence fails mid-transaction', () => {
        const backing = new Map();
        let failWrites = false;
        const flakyStorage = {
            getItem: key => backing.get(key) ?? null,
            setItem: (key, value) => {
                if (failWrites) {
                    throw new Error('QuotaExceededError');
                }
                backing.set(key, value);
            }
        };

        const runtime = CampaignRuntime.fromStorage(flakyStorage);
        const beforeMeals = runtime.state.homeSettlement.meals;
        const beforeTimber = runtime.state.homeSettlement.timber;
        const beforeSupplies = runtime.state.economy.supplies;

        failWrites = true;
        const result = runtime.packRegionalSupplies('wagon', 'tx-fail-1');
        assert.equal(result.status, 'rejected');
        if (result.status === 'rejected') {
            assert.equal(result.reason, 'storage-error');
        }

        // Zero partial mutation in memory or storage.
        assert.equal(runtime.state.homeSettlement.meals, beforeMeals);
        assert.equal(runtime.state.homeSettlement.timber, beforeTimber);
        assert.equal(runtime.state.economy.supplies, beforeSupplies);
        assert.equal(runtime.state.economy.ledger.length, 0);
        assert.equal(backing.get(CAMPAIGN_STORAGE_KEY), undefined);
    });

    it('hydrates existing M1/M2 parallax.campaign.v2 saves that lack economy.ledger', () => {
        const legacyV2 = createInitialWorldState();
        const rawObj = structuredClone(legacyV2);
        delete rawObj.economy.ledger;
        rawObj.economy.supplies = 3;

        const storage = memoryStorage({
            [CAMPAIGN_STORAGE_KEY]: JSON.stringify(rawObj)
        });
        const store = new CampaignStore(storage);
        assert.equal(store.state.economy.supplies, 3);
        assert.deepEqual(store.state.economy.ledger, []);

        const runtime = new CampaignRuntime(store);
        const packed = runtime.packRegionalSupplies('wagon', 'tx-after-upgrade');
        assert.equal(packed.status, 'provisioned');
        assert.equal(runtime.state.economy.supplies, 3 + PROVISIONING_PACK.supplies);
    });
});
