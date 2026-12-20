import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    evaluateAtmosphereAtMinutes,
    evaluateLocalAtmosphere,
    getAtmospherePeriod,
    getLocalMinutesOfDay,
    LOCAL_ATMOSPHERE_CONFIG
} from '../src/atmosphere/LocalAtmosphere.ts';
import { AtmosphereController } from '../src/atmosphere/AtmosphereController.ts';
import { CampaignRuntime } from '../src/campaign/CampaignRuntime.ts';
import { WORLD_TIME_CONFIG } from '../src/founding/WorldClock.ts';

function memoryStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value)
    };
}

function localDateAt(hours, minutes = 0, seconds = 0) {
    return new Date(2026, 5, 15, hours, minutes, seconds, 0);
}

function rgbChannels(color) {
    return [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
}

describe('Local-time atmosphere system', () => {
    it('classifies the initial configurable local-time windows accurately', () => {
        assert.equal(getAtmospherePeriod(4 * 60 + 59), 'night');
        assert.equal(getAtmospherePeriod(5 * 60), 'morning');
        assert.equal(getAtmospherePeriod(10 * 60 + 59), 'morning');
        assert.equal(getAtmospherePeriod(11 * 60), 'afternoon');
        assert.equal(getAtmospherePeriod(16 * 60 + 59), 'afternoon');
        assert.equal(getAtmospherePeriod(17 * 60), 'evening');
        assert.equal(getAtmospherePeriod(19 * 60 + 59), 'evening');
        assert.equal(getAtmospherePeriod(20 * 60), 'night');
        assert.equal(getAtmospherePeriod(0), 'night');
        assert.equal(getAtmospherePeriod(23 * 60 + 59), 'night');

        // Supports custom window overrides without hardcoding rules.
        const custom = {
            ...LOCAL_ATMOSPHERE_CONFIG,
            windows: {
                morning: { startHour: 6, endHour: 12 },
                afternoon: { startHour: 12, endHour: 18 },
                evening: { startHour: 18, endHour: 21 },
                night: { startHour: 21, endHour: 6 }
            }
        };
        assert.equal(getAtmospherePeriod(5 * 60 + 30, custom), 'night');
        assert.equal(getAtmospherePeriod(6 * 60, custom), 'morning');
        assert.equal(getAtmospherePeriod(17 * 60 + 30, custom), 'afternoon');
        assert.equal(getAtmospherePeriod(20 * 60 + 30, custom), 'evening');
    });

    it('reads local wall-clock time without hardcoding any timezone', () => {
        const morning = localDateAt(7, 30, 30);
        assert.equal(getLocalMinutesOfDay(morning), 7 * 60 + 30.5);
        assert.equal(evaluateLocalAtmosphere(morning).period, 'morning');

        const night = localDateAt(22, 15, 0);
        assert.equal(getLocalMinutesOfDay(night), 22 * 60 + 15);
        assert.equal(evaluateLocalAtmosphere(night).period, 'night');
    });

    it('transitions smoothly across every minute of the 24-hour cycle including midnight', () => {
        for (let m = 0; m < 24 * 60; m++) {
            const current = evaluateAtmosphereAtMinutes(m);
            const next = evaluateAtmosphereAtMinutes((m + 1) % (24 * 60));

            const [r1, g1, b1] = rgbChannels(current.groundTint);
            const [r2, g2, b2] = rgbChannels(next.groundTint);
            assert.ok(Math.abs(r2 - r1) <= 4, `Red channel jumped at minute ${m}: ${r1} -> ${r2}`);
            assert.ok(Math.abs(g2 - g1) <= 4, `Green channel jumped at minute ${m}: ${g1} -> ${g2}`);
            assert.ok(Math.abs(b2 - b1) <= 4, `Blue channel jumped at minute ${m}: ${b1} -> ${b2}`);
            assert.ok(Math.abs(next.shadowAlpha - current.shadowAlpha) <= 0.02);
            assert.ok(Math.abs(next.bioluminescence - current.bioluminescence) <= 0.03);
        }
    });

    it('matches the intended visual character of Morning, Afternoon, Evening, and Night', () => {
        const morning = evaluateAtmosphereAtMinutes(7 * 60);
        const afternoon = evaluateAtmosphereAtMinutes(13 * 60 + 30);
        const evening = evaluateAtmosphereAtMinutes(18 * 60 + 15);
        const night = evaluateAtmosphereAtMinutes(22 * 60);

        // Afternoon has peak daylight contrast and no nocturnal illumination.
        assert.ok(afternoon.shadowAlpha > morning.shadowAlpha);
        assert.ok(afternoon.shadowAlpha > night.shadowAlpha);
        assert.equal(afternoon.moonlightAlpha, 0);
        assert.equal(afternoon.bioluminescence, 0);
        assert.equal(afternoon.windowGlow, 0);

        // Evening warms into amber/dusk and begins illuminating hearth, dwellings, and nature.
        const [er, , eb] = rgbChannels(evening.groundTint);
        assert.ok(er > eb, 'Evening light should be warmer (red > blue)');
        assert.ok(evening.hearthGlow > afternoon.hearthGlow);
        assert.ok(evening.windowGlow > 0.3);
        assert.ok(evening.bioluminescence > 0.2);

        // Night is cooler and darker with moonlight and full natural illumination.
        const [nr, ng, nb] = rgbChannels(night.groundTint);
        const [ar, ag, ab] = rgbChannels(afternoon.groundTint);
        assert.ok(nr + ng + nb < ar + ag + ab, 'Night should be darker than afternoon');
        assert.ok(nb > nr, 'Night tint should be cool (blue > red)');
        assert.ok(night.moonlightAlpha > 0.15);
        assert.ok(night.bioluminescence >= 0.95);
        assert.ok(night.hearthGlow >= 0.95);
        assert.ok(night.windowGlow >= 0.9);
    });

    it('throttles system-clock sampling and smoothly catches up after tab inactivity', () => {
        let currentDate = localDateAt(13, 0, 0);
        let clockReads = 0;
        const controller = new AtmosphereController({
            now: () => {
                clockReads++;
                return currentDate;
            },
            sampleIntervalMs: 15_000,
            catchUpDurationMs: 1_000
        });

        // Boot evaluates immediately on construction.
        assert.equal(clockReads, 1);
        assert.equal(controller.state.period, 'afternoon');
        assert.equal(controller.isTransitioning, false);

        // Frame ticks below sampleIntervalMs do NOT re-read the system clock.
        for (let i = 0; i < 60; i++) {
            assert.equal(controller.tick(16), false);
        }
        assert.equal(clockReads, 1);

        // Simulate returning to the tab 9 hours later (22:00 Night).
        currentDate = localDateAt(22, 0, 0);
        assert.equal(controller.refreshNow(false), true);
        assert.equal(clockReads, 2);
        assert.equal(controller.isTransitioning, true);

        // Mid-transition smoothly blends without snapping on a single huge delta.
        controller.tick(5_000); // clamped to 250ms (25% of 1000ms)
        assert.equal(controller.isTransitioning, true);
        assert.ok(controller.state.bioluminescence > 0.1 && controller.state.bioluminescence < 0.9);

        // Completing the catch-up settles cleanly on Night with no further restarts.
        for (let i = 0; i < 4; i++) {
            controller.tick(250);
        }
        assert.equal(controller.isTransitioning, false);
        assert.equal(controller.state.period, 'night');
        assert.equal(controller.refreshNow(false), false);
    });

    it('never advances WorldClock or grants gameplay progress when the device clock jumps', () => {
        const storage = memoryStorage();
        const runtime = CampaignRuntime.fromStorage(storage);

        let deviceDate = localDateAt(8, 0, 0);
        const controller = new AtmosphereController({
            now: () => deviceDate,
            sampleIntervalMs: 15_000
        });

        const dayBefore = runtime.state.clock.settlementShift;
        const elapsedBefore = runtime.state.clock.dayElapsedMs;
        const mealsBefore = runtime.state.homeSettlement.meals;
        const timberBefore = runtime.state.homeSettlement.timber;

        // Jump the computer clock forward by 14 hours.
        deviceDate = localDateAt(22, 0, 0);
        controller.refreshNow(true);

        assert.equal(controller.state.period, 'night');
        assert.equal(WORLD_TIME_CONFIG.temporaryDevDayCycleMs, 300_000);
        assert.equal(runtime.state.clock.settlementShift, dayBefore);
        assert.equal(runtime.state.clock.dayElapsedMs, elapsedBefore);
        assert.equal(runtime.state.homeSettlement.meals, mealsBefore);
        assert.equal(runtime.state.homeSettlement.timber, timberBefore);
    });
});
