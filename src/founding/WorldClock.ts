/**
 * Authoritative world-simulation time configuration.
 *
 * NOTE: `temporaryDevDayCycleMs` (5 minutes / 300,000 ms) is a temporary
 * development pace for in-game simulation days, NPC schedules, and settlement
 * progression. It is independent of player local time (visual day/night
 * atmosphere) and is NOT the final gameplay day length. All simulation day
 * phases and NPC schedules derive from normalized progress (`elapsedMs / cycleMs`)
 * so tuning this single value scales the simulation cleanly.
 */
export const WORLD_TIME_CONFIG = Object.freeze({
    temporaryDevDayCycleMs: 300_000,
    /** Caps a single frame/resume delta so browser tab suspension cannot corrupt simulation. */
    maxStepDeltaMs: 1_000
});

export const DEFAULT_DAY_CYCLE_MS = WORLD_TIME_CONFIG.temporaryDevDayCycleMs;

export type DayPhase = 'Morning' | 'Midday' | 'Evening' | 'Hearth';

export interface WorldClockOptions {
    readonly cycleMs?: number;
    readonly initialElapsedMs?: number;
}

/**
 * Continuous real-time settlement day/work-cycle clock.
 * Owned by WorldSimulation (independent of any Phaser scene).
 */
export class WorldClock {
    readonly cycleMs: number;
    private _elapsedMs = 0;

    constructor(options: number | WorldClockOptions = DEFAULT_DAY_CYCLE_MS) {
        const cycleMs = typeof options === 'number'
            ? options
            : options.cycleMs ?? DEFAULT_DAY_CYCLE_MS;
        if (!Number.isFinite(cycleMs) || cycleMs <= 0) {
            throw new Error('WorldClock cycleMs must be a positive finite number.');
        }
        this.cycleMs = cycleMs;

        const initial = typeof options === 'number' ? 0 : options.initialElapsedMs ?? 0;
        this.setElapsedMs(initial);
    }

    get elapsedMs(): number {
        return this._elapsedMs;
    }

    get progress(): number {
        return Math.max(0, Math.min(0.9999, this._elapsedMs / this.cycleMs));
    }

    get phase(): DayPhase {
        const p = this.progress;
        if (p < 0.25) return 'Morning';
        if (p < 0.55) return 'Midday';
        if (p < 0.85) return 'Evening';
        return 'Hearth';
    }

    /** Restores sub-day elapsed time safely within [0, cycleMs). */
    setElapsedMs(ms: number): void {
        if (!Number.isFinite(ms) || ms <= 0) {
            this._elapsedMs = 0;
            return;
        }
        this._elapsedMs = Math.min(this.cycleMs - 1, Math.floor(ms));
    }

    /**
     * Advances elapsed time by `deltaMs` and returns the number of full day
     * cycles completed (0 in most frames, 1+ when crossing a boundary).
     */
    advance(deltaMs: number): number {
        if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
            return 0;
        }
        this._elapsedMs += deltaMs;
        if (this._elapsedMs < this.cycleMs) {
            return 0;
        }
        const completed = Math.floor(this._elapsedMs / this.cycleMs);
        this._elapsedMs -= completed * this.cycleMs;
        return completed;
    }

    reset(): void {
        this._elapsedMs = 0;
    }
}
