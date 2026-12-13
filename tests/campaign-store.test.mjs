import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    CAMPAIGN_STORAGE_KEY,
    CampaignStorageConflict,
    CampaignStore,
    LEGACY_CHARTER_KEY,
    LEGACY_FOUNDING_KEY
} from '../src/campaign/CampaignStore.ts';
import { TALLYWOOD_SITE_ID } from '../src/campaign/WorldState.ts';

function makeStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        map,
        storage: {
            getItem: key => map.get(key) ?? null,
            setItem: (key, value) => map.set(key, value)
        }
    };
}

describe('CampaignStore atomic persistence and v1 migration', () => {
    it('commits atomically and rolls back in-memory state if storage quota fails', () => {
        const { storage } = makeStorage();
        const store = new CampaignStore(storage);
        store.commit(s => { s.homeSettlement.meals = 20; });
        assert.equal(store.state.homeSettlement.meals, 20);

        storage.setItem = () => { throw new Error('QuotaExceededError'); };
        assert.throws(() => store.commit(s => { s.homeSettlement.meals = 99; }), /Quota/);
        assert.equal(store.state.homeSettlement.meals, 20);
    });

    it('rejects stale writers when another tab modifies storage', () => {
        const { storage } = makeStorage();
        const first = new CampaignStore(storage);
        const second = new CampaignStore(storage);
        first.commit(s => { s.clock.settlementShift = 2; });
        assert.throws(
            () => second.commit(s => { s.clock.settlementShift = 3; }),
            CampaignStorageConflict
        );
    });

    it('migrates legacy founding v1 saves into v2 without modifying or deleting the v1 key', () => {
        const legacyFounding = JSON.stringify({
            version: 1,
            layout: 1,
            site: 'charter-v2:13,14',
            shift: 5,
            timber: 7,
            meals: 18,
            nextId: 2,
            buildings: [
                { id: 'wagon', kind: 'wagon', x: 9, y: 8, turned: false, level: 1, work: 0, reserved: 0, helped: false },
                { id: 'fire', kind: 'fire', x: 14, y: 10, turned: false, level: 1, work: 0, reserved: 0, helped: false },
                { id: 'b1', kind: 'garden', x: 14, y: 6, turned: false, level: 1, work: 0, reserved: 0, helped: false }
            ],
            residents: [
                { id: 'mara', job: 'stores' },
                { id: 'oren', job: 'deadwood' },
                { id: 'nell', job: 'staff/b1' },
                { id: 'ives', job: 'forage' }
            ],
            leader: { x: 11.5, y: 11.5 },
            known: ['13,14', '13,13', '12,13', '12,14', '12,15', '13,15', '14,14'],
            welcomed: false,
            invite: false,
            agreement: true,
            delivered: 4,
            perspective: 'region',
            completedShift: null
        });
        const { storage, map } = makeStorage({ [LEGACY_FOUNDING_KEY]: legacyFounding });
        const store = new CampaignStore(storage);

        assert.deepEqual(store.migratedFrom, ['founding-v1']);
        assert.equal(store.state.clock.settlementShift, 5);
        assert.equal(store.state.homeSettlement.meals, 18);
        assert.equal(store.state.homeSettlement.agreement, true);
        assert.equal(store.state.campaign.activePerspective, 'region');
        assert.equal(store.state.settlements[TALLYWOOD_SITE_ID].relation, 'agreement');
        assert.equal(store.state.routes.length, 1);
        assert.equal(store.state.routes[0].status, 'active');
        // Legacy v1 key is preserved intact
        assert.equal(map.get(LEGACY_FOUNDING_KEY), legacyFounding);
        assert.ok(map.has(CAMPAIGN_STORAGE_KEY));
    });

    it('migrates legacy charter v1 saves while preserving geographyVersion 1 fallback and original key', () => {
        const legacyCharter = JSON.stringify({
            version: 1,
            actions: [{ kind: 'round' }],
            previousExpeditions: []
        });
        const { storage, map } = makeStorage({ [LEGACY_CHARTER_KEY]: legacyCharter });
        const store = new CampaignStore(storage);

        assert.deepEqual(store.migratedFrom, ['charter-v1']);
        assert.equal(store.state.warfare.geographyVersion, 1);
        assert.deepEqual(store.state.warfare.actions, [{ kind: 'round' }]);
        assert.equal(store.state.campaign.activePerspective, 'warfare');
        assert.equal(map.get(LEGACY_CHARTER_KEY), legacyCharter);
    });

    it('preserves corrupt v2 saves without overwriting them', () => {
        const { storage, map } = makeStorage({ [CAMPAIGN_STORAGE_KEY]: '{"schemaVersion":2,"corrupt":true}' });
        assert.throws(() => new CampaignStore(storage), CampaignStorageConflict);
        assert.equal(map.get(CAMPAIGN_STORAGE_KEY), '{"schemaVersion":2,"corrupt":true}');
    });
});
