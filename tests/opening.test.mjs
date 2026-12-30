import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CampaignRuntime } from '../src/campaign/CampaignRuntime.ts';
import {
    CAMPAIGN_STORAGE_KEY,
    CampaignStore,
    inspectStoredWorld,
    LEGACY_CHARTER_KEY,
    LEGACY_FOUNDING_KEY
} from '../src/campaign/CampaignStore.ts';
import { createInitialWorldState, validateWorldState } from '../src/campaign/WorldState.ts';
import {
    approachTrail,
    AWAKENING_START,
    BEDS,
    canStand,
    CLEARING_ARRIVAL_Y,
    occupancy,
    project,
    route,
    TRAIL_CAIRN,
    TRAIL_DISCOVERY_Y,
    WOODLAND_PROPS
} from '../src/founding/Clearing.ts';
import {
    ACT_ONE_TITLE,
    clearingDisplayName,
    hasMetResident,
    isOpeningActive,
    PROTAGONIST_WAKING_SPEC,
    RESIDENT_OPENING_VOICE,
    residentDisplayName,
    resolveStartupPerspective
} from '../src/founding/Opening.ts';
import { SettlementSession } from '../src/founding/SettlementSession.ts';

function memoryStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value)
    };
}

describe('Act I — A New Beginning (Protagonist arrival and opening flow)', () => {
    it('starts a new game in awakening at the woodland clearing edge as an unknown outsider', () => {
        const storage = memoryStorage();
        const session = new SettlementSession(storage);
        const s = session.state;

        assert.deepEqual(s.leader, AWAKENING_START);
        assert.equal(s.opening.stage, 'awakening');
        assert.equal(s.opening.arrivedAtClearing, false);
        assert.equal(s.opening.chapterTitleShown, false);
        assert.equal(isOpeningActive(s.opening), true);
        assert.equal(clearingDisplayName(s.opening), 'Unfamiliar Woodland');
        assert.equal(hasMetResident(s.opening, 'mara'), false);
        assert.equal(residentDisplayName(s.opening, 'mara', 'Mara Vale'), 'Woman by the wagon');
        assert.equal(residentDisplayName(s.opening, 'oren', 'Oren Ash'), 'Bearded woodworker');
        assert.equal(residentDisplayName(s.opening, 'nell', 'Nell Reed'), 'Woman in sun hat');
        assert.equal(residentDisplayName(s.opening, 'ives', 'Ives Moss'), 'Cloaked woodlander');
    });

    it('persists awakening completion, wagon inspection, and first encounters across reload without replaying', () => {
        const storage = memoryStorage();
        const session = new SettlementSession(storage);

        session.finishAwakening();
        assert.equal(session.state.opening.stage, 'exploring');

        // Reloading mid-exploration resumes directly in exploring, never replaying awakening.
        const reloaded1 = new SettlementSession(storage);
        assert.equal(reloaded1.state.opening.stage, 'exploring');
        assert.equal(clearingDisplayName(reloaded1.state.opening), 'Unfamiliar Woodland');

        reloaded1.inspectWagon();
        assert.equal(reloaded1.state.opening.inspectedWagon, true);

        // Meeting Nell reveals her name without immediately naming Alder Clearing.
        reloaded1.meetResident('nell');
        assert.equal(reloaded1.state.opening.stage, 'met-settler');
        assert.equal(residentDisplayName(reloaded1.state.opening, 'nell', 'Nell Reed'), 'Nell Reed');
        assert.equal(residentDisplayName(reloaded1.state.opening, 'mara', 'Mara Vale'), 'Woman by the wagon');
        assert.equal(clearingDisplayName(reloaded1.state.opening), 'Unfamiliar Woodland');

        // Meeting Mara reveals her name and teaches that this is Alder Clearing.
        reloaded1.meetResident('mara');
        assert.equal(residentDisplayName(reloaded1.state.opening, 'mara', 'Mara Vale'), 'Mara Vale');
        assert.equal(clearingDisplayName(reloaded1.state.opening), 'Alder Clearing');

        // Reloading after meeting Mara preserves exact progress.
        const reloaded2 = new SettlementSession(storage);
        assert.equal(reloaded2.state.opening.stage, 'met-settler');
        assert.deepEqual(reloaded2.state.opening.metResidents, ['nell', 'mara']);
        assert.equal(reloaded2.state.opening.inspectedWagon, true);
        assert.equal(reloaded2.state.opening.learnedClearingName, true);
    });

    it('supports helping Oren haul timber as a first meaningful contribution and transitions seamlessly into camp life', () => {
        const storage = memoryStorage();
        const session = new SettlementSession(storage);
        const timberBefore = session.state.timber;

        session.finishAwakening();
        session.meetResident('oren');
        const shouldShowTitle = session.completeOpeningContribution('oren-timber');

        assert.equal(shouldShowTitle, true);
        assert.equal(session.state.opening.stage, 'settled');
        assert.equal(session.state.opening.chapterTitleShown, true);
        assert.equal(isOpeningActive(session.state.opening), false);
        assert.equal(session.state.opening.helpedTask, 'oren-timber');
        assert.equal(session.state.timber, timberBefore + 1);
        assert.equal(session.runtime.state.campaign.milestones['opening-complete'], 1);

        // Cannot claim the opening contribution twice.
        assert.throws(() => session.completeOpeningContribution('mara-stores'));

        // Reloading stays settled and retains existing Alder Clearing systems.
        const reloaded = new SettlementSession(storage);
        assert.equal(reloaded.state.opening.stage, 'settled');
        assert.equal(reloaded.state.timber, timberBefore + 1);
    });

    it('supports helping Mara sort wagon crates as an alternate first meaningful contribution', () => {
        const storage = memoryStorage();
        const session = new SettlementSession(storage);
        const mealsBefore = session.state.meals;

        session.finishAwakening();
        session.meetResident('mara');
        session.completeOpeningContribution('mara-stores');

        assert.equal(session.state.opening.stage, 'settled');
        assert.equal(session.state.opening.helpedTask, 'mara-stores');
        assert.equal(session.state.meals, mealsBefore + 1);
        assert.equal(clearingDisplayName(session.state.opening), 'Alder Clearing');
    });

    it('hydrates pre-Act-I v2 saves and migrated v1 saves as settled so existing games never replay the opening', () => {
        // 1. Pre-Act-I v2 save without homeSettlement.opening
        const preAct1 = createInitialWorldState();
        const rawV2 = structuredClone(preAct1);
        delete rawV2.homeSettlement.opening;
        rawV2.clock.settlementShift = 4;
        rawV2.homeSettlement.timber = 12;

        const v2Storage = memoryStorage({
            [CAMPAIGN_STORAGE_KEY]: JSON.stringify(rawV2)
        });
        const v2Store = new CampaignStore(v2Storage);
        assert.equal(v2Store.state.homeSettlement.opening.stage, 'settled');
        assert.equal(v2Store.state.homeSettlement.opening.helpedTask, 'restored');
        assert.equal(v2Store.state.clock.settlementShift, 4);
        assert.equal(v2Store.state.homeSettlement.timber, 12);

        // 2. Legacy v1 founding save
        const legacyV1 = JSON.stringify({
            version: 1,
            layout: 1,
            site: 'charter-v2:13,14',
            shift: 3,
            timber: 8,
            meals: 14,
            nextId: 1,
            buildings: [
                { id: 'wagon', kind: 'wagon', x: 9, y: 8, turned: false, level: 1, work: 0, reserved: 0, helped: false },
                { id: 'fire', kind: 'fire', x: 14, y: 10, turned: false, level: 1, work: 0, reserved: 0, helped: false }
            ],
            residents: [
                { id: 'mara', job: 'stores' },
                { id: 'oren', job: 'deadwood' },
                { id: 'nell', job: 'forage' },
                { id: 'ives', job: 'forage' }
            ],
            leader: { x: 11.5, y: 11.5 },
            known: ['13,14'],
            welcomed: false,
            invite: false,
            agreement: false,
            delivered: 0,
            perspective: 'settlement',
            completedShift: null
        });
        const v1Store = new CampaignStore(memoryStorage({ [LEGACY_FOUNDING_KEY]: legacyV1 }));
        assert.equal(v1Store.state.homeSettlement.opening.stage, 'settled');

        // 3. Rejects invalid opening states cleanly
        const malformed = createInitialWorldState();
        malformed.homeSettlement.opening.stage = 'invalid-stage';
        assert.throws(() => validateWorldState(malformed), /opening/);
    });

    it('keeps autonomous WorldSimulation advancing continuously while the outsider is still exploring', () => {
        const storage = memoryStorage();
        const runtime = CampaignRuntime.fromStorage(storage, undefined, {
            cycleMs: 4_000,
            maxStepDeltaMs: 1_000
        });
        assert.equal(runtime.state.homeSettlement.opening.stage, 'awakening');

        for (let i = 0; i < 4; i++) {
            runtime.simulation.step(1_000);
        }
        assert.equal(runtime.state.clock.settlementShift, 2);
        // Opening stage is not skipped by time passing; the player still experiences their arrival naturally.
        assert.equal(runtime.state.homeSettlement.opening.stage, 'awakening');
    });

    it('matches the dedicated protagonist-waking.png 4-frame spritesheet dimensions', () => {
        const png = readFileSync(new URL('../public/founding/protagonist-waking.png', import.meta.url));
        assert.equal(png.toString('ascii', 1, 4), 'PNG');
        assert.equal(png.readUInt32BE(16), PROTAGONIST_WAKING_SPEC.frameWidth * PROTAGONIST_WAKING_SPEC.frames);
        assert.equal(png.readUInt32BE(20), PROTAGONIST_WAKING_SPEC.frameHeight);
    });

    it('detects empty storage vs existing saves and lets Begin New World bypass legacy v1 keys permanently', () => {
        const emptyStorage = memoryStorage();
        const emptyInfo = inspectStoredWorld(emptyStorage);
        assert.equal(emptyInfo.exists, false);
        assert.equal(emptyInfo.source, 'none');

        // Legacy v1 keys present without v2
        const legacyStorage = memoryStorage({
            [LEGACY_FOUNDING_KEY]: JSON.stringify({
                version: 1, layout: 1, site: 'charter-v2:13,14', shift: 6, timber: 11, meals: 19, nextId: 1,
                buildings: [
                    { id: 'wagon', kind: 'wagon', x: 9, y: 8, turned: false, level: 1, work: 0, reserved: 0, helped: false },
                    { id: 'fire', kind: 'fire', x: 14, y: 10, turned: false, level: 1, work: 0, reserved: 0, helped: false }
                ],
                residents: [
                    { id: 'mara', job: 'stores' }, { id: 'oren', job: 'deadwood' },
                    { id: 'nell', job: 'forage' }, { id: 'ives', job: 'forage' }
                ],
                leader: { x: 11.5, y: 11.5 }, known: ['13,14'], welcomed: false, invite: false,
                agreement: false, delivered: 0, perspective: 'region', completedShift: null
            }),
            [LEGACY_CHARTER_KEY]: JSON.stringify({
                version: 1, geographyVersion: 2, actions: [{ kind: 'round' }], previousExpeditions: []
            })
        });
        const legacyInfo = inspectStoredWorld(legacyStorage);
        assert.equal(legacyInfo.exists, true);
        assert.equal(legacyInfo.source, 'legacy-v1');

        // Choosing Begin New World writes a fresh awakening v2 world and bypasses legacy v1 resurrection.
        const fresh = CampaignRuntime.startFreshWorld(legacyStorage);
        assert.equal(fresh.state.homeSettlement.opening.stage, 'awakening');
        assert.equal(fresh.state.campaign.activePerspective, 'settlement');
        assert.deepEqual(fresh.state.homeSettlement.leader, AWAKENING_START);
        assert.equal(fresh.state.clock.settlementShift, 1);

        // Reloading while still resting stays in awakening and NEVER resurrects legacy v1 shift 6 / region.
        const afterReload = CampaignRuntime.fromStorage(legacyStorage);
        assert.equal(afterReload.state.homeSettlement.opening.stage, 'awakening');
        assert.equal(afterReload.state.campaign.activePerspective, 'settlement');
        assert.equal(afterReload.state.clock.settlementShift, 1);
        assert.equal(inspectStoredWorld(legacyStorage).openingStage, 'awakening');

        // Startup perspective guard: unfinished opening always boots into Settlement,
        // while settled saves restore Region / Settlement (and redirect dormant Warfare to Region).
        assert.equal(resolveStartupPerspective(fresh.state.homeSettlement.opening, 'region'), 'settlement');
        assert.equal(resolveStartupPerspective(fresh.state.homeSettlement.opening, 'warfare'), 'settlement');
        const settled = createInitialWorldState().homeSettlement.opening;
        settled.stage = 'settled';
        assert.equal(resolveStartupPerspective(settled, 'region'), 'region');
        assert.equal(resolveStartupPerspective(settled, 'warfare'), 'region');
        assert.equal(resolveStartupPerspective(settled, 'settlement'), 'settlement');
    });

    it('connects the southern woodland awakening trail to Alder Clearing and keeps building footprints inside the meadow', () => {
        const storage = memoryStorage();
        const session = new SettlementSession(storage);
        const grid = occupancy(session.state.buildings);

        assert.ok(AWAKENING_START.y > TRAIL_DISCOVERY_Y);
        assert.ok(TRAIL_DISCOVERY_Y > CLEARING_ARRIVAL_Y);
        // Awakening hollow is genuinely secluded (~1,100+ px south of camp tents, well outside camp view).
        assert.ok(project(AWAKENING_START).y - project(BEDS).y >= 1_000);
        assert.equal(canStand(grid, AWAKENING_START.x, AWAKENING_START.y), true);
        assert.equal(approachTrail(Math.floor(AWAKENING_START.x), Math.floor(AWAKENING_START.y)), true);

        // Blocking environmental woodland props (boulders, fallen oak logs, fern thickets, trail cairn) enforce boundaries.
        for (const prop of WOODLAND_PROPS.filter(p => p.blocks)) {
            assert.equal(canStand(grid, prop.x + 0.5, prop.y + 0.5), false);
        }
        assert.equal(canStand(grid, AWAKENING_START.x, 51.5), false, 'Southern woodland rim blocks walking off-world');

        // Natural S-curve woodland trail connects awakening hollow all the way north into Alder Clearing.
        const path = route(grid, AWAKENING_START, { x: 13.5, y: 12.5 });
        assert.ok(path && path.length >= 25, 'Introductory woodland route should provide a genuine journey into Alder Clearing');

        // Buildings cannot be placed in the southern woodland hollow or approach trail.
        assert.throws(() => session.place('garden', { x: 10, y: 21 }, false));
        assert.throws(() => session.place('dwelling', { x: 18, y: 46 }, false));
        assert.ok(TRAIL_CAIRN.y < AWAKENING_START.y && TRAIL_CAIRN.y > CLEARING_ARRIVAL_Y);

        // Arriving at clearing persists cleanly without triggering chapter title prematurely.
        session.markClearingArrived();
        assert.equal(session.state.opening.arrivedAtClearing, true);
        assert.equal(session.state.opening.chapterTitleShown, false);

        // Every resident has distinct protagonist/NPC opening dialogue beats.
        for (const id of ['mara', 'oren', 'nell', 'ives']) {
            assert.ok(RESIDENT_OPENING_VOICE[id].greeting.length > 0);
            assert.ok(RESIDENT_OPENING_VOICE[id].protagonistLine?.length > 0);
            assert.ok(RESIDENT_OPENING_VOICE[id].explainReply?.length > 0);
        }

        // Act I chapter announcement configuration maintains staggered reveal & unhurried hold timing.
        assert.equal(ACT_ONE_TITLE.eyebrow, 'ACT I');
        assert.equal(ACT_ONE_TITLE.title, 'A New Beginning');
        assert.equal(ACT_ONE_TITLE.subcaption, 'PARALLAX');
        assert.ok(ACT_ONE_TITLE.titleDelayMs > 0 && ACT_ONE_TITLE.titleDelayMs < ACT_ONE_TITLE.blurInMs);
        assert.ok(ACT_ONE_TITLE.holdMs >= 4_000 && ACT_ONE_TITLE.fadeOutMs >= 1_000);
    });
});
