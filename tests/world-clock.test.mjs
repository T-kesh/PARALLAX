import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DAY_CYCLE_MS, WORLD_TIME_CONFIG, WorldClock } from '../src/founding/WorldClock.ts';
import { SettlementSession } from '../src/founding/SettlementSession.ts';
import { CampaignRuntime } from '../src/campaign/CampaignRuntime.ts';
import { CAMPAIGN_STORAGE_KEY } from '../src/campaign/CampaignStore.ts';
import { createInitialWorldState } from '../src/campaign/WorldState.ts';

function memoryStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value)
    };
}

describe('Continuous settlement WorldClock (replaces End Turn)', () => {
    it('progresses smoothly through Morning, Midday, Evening, and Hearth and carries remainder', () => {
        const clock = new WorldClock(10_000);
        assert.equal(clock.phase, 'Morning');
        assert.equal(clock.progress, 0);

        assert.equal(clock.advance(2_600), 0);
        assert.equal(clock.phase, 'Midday');

        assert.equal(clock.advance(3_000), 0);
        assert.equal(clock.phase, 'Evening');

        assert.equal(clock.advance(3_000), 0);
        assert.equal(clock.phase, 'Hearth');

        // Crossing the boundary completes 1 cycle and preserves 600ms remainder.
        assert.equal(clock.advance(2_000), 1);
        assert.equal(clock.elapsedMs, 600);
        assert.equal(clock.phase, 'Morning');

        // Ignores non-positive or non-finite deltas safely.
        assert.equal(clock.advance(0), 0);
        assert.equal(clock.advance(-500), 0);
        assert.equal(clock.advance(Number.NaN), 0);
        assert.equal(clock.elapsedMs, 600);

        clock.reset();
        assert.equal(clock.elapsedMs, 0);
    });

    it('drives construction and resource progression automatically without End Turn', () => {
        const storage = memoryStorage();
        const session = new SettlementSession(storage);
        const clock = new WorldClock(DEFAULT_DAY_CYCLE_MS);

        session.place('dwelling', { x: 15, y: 8 }, false);
        const mealsBefore = session.state.meals;
        const timberBefore = session.state.timber;

        assert.equal(WORLD_TIME_CONFIG.temporaryDevDayCycleMs, 300_000);
        assert.equal(DEFAULT_DAY_CYCLE_MS, 300_000);

        // Simulate 3 continuous day cycles passing while the player explores.
        const stepsPerDay = DEFAULT_DAY_CYCLE_MS / 1_000;
        for (let day = 0; day < 3; day++) {
            let completed = 0;
            for (let step = 0; step < stepsPerDay; step++) {
                completed += clock.advance(1_000);
            }
            assert.equal(completed, 1);
            session.finishShift();
        }

        const after = session.state;
        assert.equal(after.shift, 4);
        assert.equal(after.buildings.find(b => b.kind === 'dwelling')?.level, 1);
        assert.notEqual(after.meals, mealsBefore);
        assert.equal(after.timber, timberBefore); // Oren was building, not gathering deadwood
    });

    it('preserves saved warfare data in WorldState when Warfare is dormant', () => {
        const state = createInitialWorldState();
        state.campaign.activePerspective = 'warfare';
        state.warfare.actions.push({ kind: 'round' });
        state.economy.supplies = 4;

        const storage = memoryStorage({
            [CAMPAIGN_STORAGE_KEY]: JSON.stringify(state)
        });
        const runtime = CampaignRuntime.fromStorage(storage);
        assert.equal(runtime.state.warfare.actions.length, 1);
        assert.equal(runtime.state.economy.supplies, 4);

        // Switching activePerspective back to region preserves warfare actions untouched.
        runtime.setPerspective('region');
        const reloaded = CampaignRuntime.fromStorage(storage);
        assert.equal(reloaded.state.campaign.activePerspective, 'region');
        assert.equal(reloaded.state.warfare.actions.length, 1);
        assert.equal(reloaded.state.economy.supplies, 4);
    });
});
