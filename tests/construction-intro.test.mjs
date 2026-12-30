import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CampaignRuntime } from '../src/campaign/CampaignRuntime.ts';
import {
    CAMPAIGN_STORAGE_KEY,
    CampaignStore,
    LEGACY_FOUNDING_KEY
} from '../src/campaign/CampaignStore.ts';
import { createInitialWorldState, validateWorldState } from '../src/campaign/WorldState.ts';
import {
    canPlayerBuild,
    COMMUNITY_SHELTER_SITE,
    CONSTRUCTION_JUDGEMENT_OPTIONS,
    isConstructionIntroActive,
    isValidConstructionIntroState
} from '../src/founding/ConstructionIntro.ts';
import { busy, SettlementSession } from '../src/founding/SettlementSession.ts';

function memoryStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value)
    };
}

describe('Construction Introduction — Earning the Ability to Build', () => {
    it('keeps building access locked after Act I goodwill contribution until the construction event is completed', () => {
        const storage = memoryStorage();
        const session = new SettlementSession(storage);

        assert.equal(session.state.construction.stage, 'locked');
        assert.equal(canPlayerBuild(session.state.construction), false);

        // Complete Act I opening (goodwill at the fire does NOT automatically unlock building!)
        session.finishAwakening();
        session.meetResident('oren');
        session.completeOpeningContribution('oren-timber');

        assert.equal(session.state.opening.stage, 'settled');
        assert.equal(session.state.construction.stage, 'locked');
        assert.equal(canPlayerBuild(session.state.construction), false);
        assert.equal(isConstructionIntroActive(session.state.opening, session.state.construction), true);

        // Enforced player placement cannot bypass the earned gate
        assert.throws(
            () => session.place('garden', { x: 14, y: 6 }, false, [], { requireUnlocked: true }),
            /shelter frame/i
        );
        // Out-of-order stage calls are strictly rejected
        assert.throws(() => session.acceptConstructionInvitation());
        assert.throws(() => session.gatherConstructionTimber());
        assert.throws(() => session.completeConstructionTask('stone-footing'));
        assert.throws(() => session.completeConstructionIntro());
    });

    it('plays the complete physical construction sequence, advances the real worksite, and persists earned Build access across reloads', () => {
        const storage = memoryStorage();
        const session = new SettlementSession(storage);

        session.finishAwakening();
        session.meetResident('mara');
        session.completeOpeningContribution('mara-stores'); // timber = 9, meals = 16
        const timberAfterAct1 = session.state.timber;

        // 1. Oren's invitation becomes active after Act I settles
        session.unlockConstructionInvitation();
        assert.equal(session.state.construction.stage, 'invited');
        assert.equal(canPlayerBuild(session.state.construction), false);

        // Reloading at 'invited' preserves stage and keeps Build locked
        const r1 = new SettlementSession(storage);
        assert.equal(r1.state.construction.stage, 'invited');
        assert.equal(canPlayerBuild(r1.state.construction), false);

        // 2. Accepting Oren's invite stakes a real community Timber Dwelling on dry meadow ground and assigns Oren
        const siteId = r1.acceptConstructionInvitation();
        assert.equal(siteId, 'b1');
        assert.equal(r1.state.construction.stage, 'gather-timber');
        assert.equal(r1.state.construction.siteId, siteId);
        assert.equal(r1.state.timber, timberAfterAct1 - 4);
        const site = r1.state.buildings.find(b => b.id === siteId);
        assert.ok(site);
        assert.equal(site.kind, 'dwelling');
        assert.equal(site.x, COMMUNITY_SHELTER_SITE.x);
        assert.equal(site.y, COMMUNITY_SHELTER_SITE.y);
        assert.equal(busy(site), true);
        assert.equal(r1.state.residents.find(r => r.id === 'oren')?.job, 'build/' + siteId);

        // Player cannot tear down Oren's community shelter frame while still helping set it
        assert.throws(() => r1.cancel(siteId), /community shelter/i);

        // Reloading at 'gather-timber' preserves the staked worksite without duplicating it
        const r2 = new SettlementSession(storage);
        assert.equal(r2.state.construction.stage, 'gather-timber');
        assert.equal(r2.state.buildings.length, 3);
        assert.throws(() => r2.acceptConstructionInvitation());

        // 3. Fetching seasoned ash braces at the supply wagon moves to 'inspect-site'
        r2.gatherConstructionTimber();
        assert.equal(r2.state.construction.stage, 'inspect-site');
        assert.equal(canPlayerBuild(r2.state.construction), false);

        // Reloading at 'inspect-site' preserves exact stage
        const r3 = new SettlementSession(storage);
        assert.equal(r3.state.construction.stage, 'inspect-site');

        // 4. Demonstrating practical building judgement at Oren's worksite advances the real scaffold
        r3.completeConstructionTask('stone-footing');
        assert.equal(r3.state.construction.stage, 'recognition');
        assert.equal(r3.state.construction.judgement, 'stone-footing');
        const progressedSite = r3.state.buildings.find(b => b.id === siteId);
        assert.equal(progressedSite.work, 1, 'Worksite visibly advances on sill setting');
        assert.equal(progressedSite.helped, true, 'Protagonist daily help counts on the active scaffold');
        assert.equal(canPlayerBuild(r3.state.construction), false, 'Mara sign-off is still required before Build unlocks');

        // Reloading at 'recognition' preserves worksite progress and judgement
        const r4 = new SettlementSession(storage);
        assert.equal(r4.state.construction.stage, 'recognition');
        assert.equal(r4.state.construction.judgement, 'stone-footing');
        assert.equal(r4.state.buildings.find(b => b.id === siteId)?.work, 1);

        // 5. Mara recognises demonstrated competence and unlocks Alder Clearing building participation
        r4.completeConstructionIntro();
        assert.equal(r4.state.construction.stage, 'unlocked');
        assert.equal(r4.state.construction.buildingUnlocked, true);
        assert.equal(canPlayerBuild(r4.state.construction), true);
        assert.equal(isConstructionIntroActive(r4.state.opening, r4.state.construction), false);
        assert.equal(r4.runtime.state.campaign.milestones['construction-earned'], 1);

        // Event cannot replay or be re-invoked after completion
        r4.unlockConstructionInvitation();
        assert.equal(r4.state.construction.stage, 'unlocked');
        assert.throws(() => r4.completeConstructionIntro());

        // Reloading preserves unlocked building access permanently and allows placing inside Alder Clearing meadow
        const r5 = new SettlementSession(storage);
        assert.equal(canPlayerBuild(r5.state.construction), true);
        r5.place('garden', { x: 17, y: 14 }, false, [], { requireUnlocked: true });
        assert.equal(r5.state.buildings.length, 4);
        // Regional/woodland boundaries remain strictly enforced even after Build unlocks
        assert.throws(() => r5.place('yard', { x: 14, y: 24 }, false, [], { requireUnlocked: true }));
    });

    it('never deadlocks if autonomous WorldSimulation finishes Oren’s shelter while the player is delayed', () => {
        const storage = memoryStorage();
        const runtime = CampaignRuntime.fromStorage(storage, undefined, {
            cycleMs: 2_000,
            maxStepDeltaMs: 1_000
        });
        const session = new SettlementSession(runtime);

        session.finishAwakening();
        session.meetResident('oren');
        session.completeOpeningContribution('oren-timber');
        session.unlockConstructionInvitation();
        const siteId = session.acceptConstructionInvitation();
        session.gatherConstructionTimber();

        // Advance 3 full autonomous days while the player is away: Oren finishes the dwelling on his own!
        for (let i = 0; i < 6; i++) {
            runtime.simulation.step(1_000);
        }
        assert.equal(session.state.buildings.find(b => b.id === siteId)?.level, 1);

        // Player can still complete the practical judgement & Mara recognition without deadlocking
        session.completeConstructionTask('runoff-brace');
        assert.equal(session.state.construction.stage, 'recognition');
        assert.equal(session.state.buildings.find(b => b.id === siteId)?.level, 1);
        session.completeConstructionIntro();
        assert.equal(canPlayerBuild(session.state.construction), true);
    });

    it('hydrates legacy v1 saves, pre-Act-I v2 saves, and already-built v2 saves safely without regressing Build access', () => {
        // 1. Pre-Act-I v2 save (lacking both opening and construction) -> unlocked immediately
        const preAct1 = structuredClone(createInitialWorldState());
        delete preAct1.homeSettlement.opening;
        delete preAct1.homeSettlement.construction;
        const preStore = new CampaignStore(memoryStorage({ [CAMPAIGN_STORAGE_KEY]: JSON.stringify(preAct1) }));
        assert.equal(canPlayerBuild(preStore.state.homeSettlement.construction), true);

        // 2. Act I v2 save that ALREADY placed a building (buildings.length > 2) -> unlocked immediately
        const alreadyBuilt = structuredClone(createInitialWorldState());
        alreadyBuilt.homeSettlement.opening.stage = 'settled';
        alreadyBuilt.homeSettlement.buildings.push({
            id: 'b1', kind: 'garden', x: 15, y: 8, turned: false, level: 1, work: 0, reserved: 0, helped: false
        });
        delete alreadyBuilt.homeSettlement.construction;
        const builtStore = new CampaignStore(memoryStorage({ [CAMPAIGN_STORAGE_KEY]: JSON.stringify(alreadyBuilt) }));
        assert.equal(canPlayerBuild(builtStore.state.homeSettlement.construction), true);

        // 3. Freshly settled Act I v2 save with only Wagon + Cookfire (no buildings yet) -> starts construction intro cleanly
        const freshSettled = structuredClone(createInitialWorldState());
        freshSettled.homeSettlement.opening.stage = 'settled';
        delete freshSettled.homeSettlement.construction;
        const freshStore = new CampaignStore(memoryStorage({ [CAMPAIGN_STORAGE_KEY]: JSON.stringify(freshSettled) }));
        assert.equal(freshStore.state.homeSettlement.construction.stage, 'locked');
        assert.equal(canPlayerBuild(freshStore.state.homeSettlement.construction), false);

        // 4. Legacy v1 save -> migrated with Build unlocked
        const legacyV1 = JSON.stringify({
            version: 1, layout: 1, site: 'charter-v2:13,14', shift: 3, timber: 8, meals: 14, nextId: 1,
            buildings: [
                { id: 'wagon', kind: 'wagon', x: 9, y: 8, turned: false, level: 1, work: 0, reserved: 0, helped: false },
                { id: 'fire', kind: 'fire', x: 14, y: 10, turned: false, level: 1, work: 0, reserved: 0, helped: false }
            ],
            residents: [
                { id: 'mara', job: 'stores' }, { id: 'oren', job: 'deadwood' },
                { id: 'nell', job: 'forage' }, { id: 'ives', job: 'forage' }
            ],
            leader: { x: 11.5, y: 11.5 }, known: ['13,14'], welcomed: false, invite: false,
            agreement: false, delivered: 0, perspective: 'settlement', completedShift: null
        });
        const v1Store = new CampaignStore(memoryStorage({ [LEGACY_FOUNDING_KEY]: legacyV1 }));
        assert.equal(canPlayerBuild(v1Store.state.homeSettlement.construction), true);

        // 5. Validation rejects inconsistent construction state (buildingUnlocked=true while stage !== 'unlocked')
        const invalid = createInitialWorldState();
        invalid.homeSettlement.construction.buildingUnlocked = true;
        assert.equal(isValidConstructionIntroState(invalid.homeSettlement.construction), false);
        assert.throws(() => validateWorldState(invalid), /construction intro/);

        // All 3 practical judgement choices have complete grounded copy
        assert.equal(CONSTRUCTION_JUDGEMENT_OPTIONS.length, 3);
        for (const opt of CONSTRUCTION_JUDGEMENT_OPTIONS) {
            assert.ok(opt.choiceLabel.length > 10);
            assert.ok(opt.protagonistLine.length > 20);
            assert.ok(opt.orenReply.length > 20);
            assert.ok(opt.maraReference.length > 10);
        }
    });
});
