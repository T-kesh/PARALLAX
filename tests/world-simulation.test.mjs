import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CampaignRuntime } from '../src/campaign/CampaignRuntime.ts';
import { CAMPAIGN_STORAGE_KEY, CampaignStore } from '../src/campaign/CampaignStore.ts';
import { createInitialWorldState } from '../src/campaign/WorldState.ts';
import { SettlementSession } from '../src/founding/SettlementSession.ts';
import { scheduledStageForResident } from '../src/founding/NpcSchedule.ts';
import { WORLD_TIME_CONFIG, WorldClock } from '../src/founding/WorldClock.ts';

function memoryStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value)
    };
}

describe('Scene-independent WorldSimulation & NPC schedule autonomy', () => {
    it('continues construction and resource progression in the background while viewing Region', () => {
        const storage = memoryStorage();
        const runtime = CampaignRuntime.fromStorage(storage, undefined, {
            cycleMs: 6_000,
            maxStepDeltaMs: 1_000
        });
        const session = new SettlementSession(runtime);

        // Place a dwelling (effort = 3 days, Oren auto-assigned to build it).
        session.place('dwelling', { x: 15, y: 8 }, false);

        // Player leaves Settlement and stays on the Frontier Region map.
        runtime.setPerspective('region');

        const events = [];
        const unsub = runtime.simulation.subscribe(ev => {
            if (ev.kind === 'day-settled') events.push(ev);
        });

        // Advance 3 full days (18 seconds in 1s steps) while on Region.
        for (let i = 0; i < 18; i++) {
            runtime.simulation.step(1_000);
        }
        unsub();

        assert.equal(events.length, 3);
        assert.equal(runtime.state.clock.settlementShift, 4);
        assert.equal(runtime.state.homeSettlement.buildings.find(b => b.kind === 'dwelling')?.level, 1);
        assert.equal(events[2].diff.completedBuildings.length, 1);
        assert.equal(events[2].diff.completedBuildings[0].kind, 'dwelling');
    });

    it('clamps abnormally large browser-tab deltas so suspension cannot corrupt the simulation', () => {
        const storage = memoryStorage();
        const runtime = CampaignRuntime.fromStorage(storage, undefined, {
            cycleMs: 10_000,
            maxStepDeltaMs: WORLD_TIME_CONFIG.maxStepDeltaMs
        });

        // Simulate a 30-minute suspended tab resume in a single frame delta.
        const result = runtime.simulation.step(30 * 60 * 1_000);
        assert.equal(result.advancedMs, WORLD_TIME_CONFIG.maxStepDeltaMs);
        assert.equal(result.settledDays.length, 0);
        assert.equal(runtime.simulation.clock.elapsedMs, WORLD_TIME_CONFIG.maxStepDeltaMs);
        assert.equal(runtime.state.clock.settlementShift, 1);
    });

    it('handles multi-day boundary crossings deterministically when cycleMs < maxStepDeltaMs', () => {
        const storage = memoryStorage();
        const runtime = CampaignRuntime.fromStorage(storage, undefined, {
            cycleMs: 500,
            maxStepDeltaMs: 2_000
        });
        const session = new SettlementSession(runtime);
        session.place('garden', { x: 15, y: 8 }, false); // effort = 2

        const result = runtime.simulation.step(1_150);
        assert.equal(result.settledDays.length, 2);
        assert.equal(runtime.state.clock.settlementShift, 3);
        assert.equal(runtime.simulation.clock.elapsedMs, 150);
        assert.equal(runtime.state.clock.dayElapsedMs, 150);
        assert.equal(runtime.state.homeSettlement.buildings.find(b => b.kind === 'garden')?.level, 1);
    });

    it('tracks individual NPC conversation pause without stopping world time or settlement progression', () => {
        const storage = memoryStorage();
        const runtime = CampaignRuntime.fromStorage(storage, undefined, {
            cycleMs: 4_000,
            maxStepDeltaMs: 1_000
        });

        runtime.simulation.beginConversation('mara');
        assert.equal(runtime.simulation.engagedNpc, 'mara');

        // World time and day settlement continue while speaking with Mara.
        for (let i = 0; i < 4; i++) {
            runtime.simulation.step(1_000);
        }
        assert.equal(runtime.state.clock.settlementShift, 2);
        assert.equal(runtime.simulation.engagedNpc, 'mara');

        // Ending a different NPC's id does not accidentally release Mara.
        runtime.simulation.endConversation('oren');
        assert.equal(runtime.simulation.engagedNpc, 'mara');

        // Ending Mara's conversation releases her.
        runtime.simulation.endConversation('mara');
        assert.equal(runtime.simulation.engagedNpc, null);
    });

    it('synchronizes NPC schedule stages to WorldClock progress across any configured day length', () => {
        // Test with a slow 5-minute gameplay day (300_000 ms).
        const slowClock = new WorldClock({ cycleMs: 300_000 });

        // Early morning (0%) -> waking (stage 0).
        assert.equal(scheduledStageForResident(slowClock.progress, 0), 0);

        // 15% of 5-minute day (45s) -> preparing / heading out (stage 1).
        slowClock.advance(45_000);
        assert.equal(scheduledStageForResident(slowClock.progress, 0), 1);

        // 50% of 5-minute day (150s total) -> active work (stage 2).
        slowClock.advance(105_000);
        assert.equal(scheduledStageForResident(slowClock.progress, 0), 2);
        assert.equal(scheduledStageForResident(slowClock.progress, 1), 2);
        assert.equal(scheduledStageForResident(slowClock.progress, 2), 2);

        // 90% of 5-minute day (270s total) -> Hearth / cookfire (stage 3).
        slowClock.advance(120_000);
        assert.equal(scheduledStageForResident(slowClock.progress, 0), 3);
        assert.equal(scheduledStageForResident(slowClock.progress, 3), 3);
    });

    it('persists sub-day elapsed time across reload and hydrates older v2 saves without dayElapsedMs', () => {
        const storage = memoryStorage();
        const runtime = CampaignRuntime.fromStorage(storage, undefined, {
            cycleMs: 24_000,
            checkpointIntervalMs: 5_000
        });

        // Advance 7.5 seconds (crosses 5s checkpoint) and explicitly checkpoint.
        for (let i = 0; i < 7; i++) runtime.simulation.step(1_000);
        runtime.simulation.step(500);
        runtime.simulation.checkpointClock();

        assert.equal(runtime.state.clock.settlementShift, 1);
        assert.equal(runtime.state.clock.dayElapsedMs, 7_500);

        // Reload into a brand-new runtime: exact sub-day progress is restored.
        const reloaded = CampaignRuntime.fromStorage(storage, undefined, {
            cycleMs: 24_000
        });
        assert.equal(reloaded.state.clock.settlementShift, 1);
        assert.equal(reloaded.simulation.clock.elapsedMs, 7_500);
        assert.equal(reloaded.simulation.clock.phase, 'Midday');

        // Older M1/M2/M3A v2 save lacking clock.dayElapsedMs hydrates safely to 0.
        const legacyV2 = createInitialWorldState();
        const raw = structuredClone(legacyV2);
        delete raw.clock.dayElapsedMs;
        raw.clock.settlementShift = 5;
        const legacyStorage = memoryStorage({
            [CAMPAIGN_STORAGE_KEY]: JSON.stringify(raw)
        });
        const legacyStore = new CampaignStore(legacyStorage);
        assert.equal(legacyStore.state.clock.settlementShift, 5);
        assert.equal(legacyStore.state.clock.dayElapsedMs, 0);
    });
});
