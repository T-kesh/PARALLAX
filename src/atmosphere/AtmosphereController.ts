import {
    blendAtmosphereStates,
    evaluateLocalAtmosphere,
    LOCAL_ATMOSPHERE_CONFIG,
    type AtmosphereState,
    type LocalAtmosphereConfig
} from './LocalAtmosphere.ts';

export interface AtmosphereControllerOptions {
    readonly config?: LocalAtmosphereConfig;
    readonly now?: () => Date;
    readonly sampleIntervalMs?: number;
    readonly catchUpDurationMs?: number;
}

function statesDifferSignificantly(a: AtmosphereState, b: AtmosphereState): boolean {
    return (
        a.period !== b.period ||
        a.groundTint !== b.groundTint ||
        a.foliageTint !== b.foliageTint ||
        a.structureTint !== b.structureTint ||
        a.actorTint !== b.actorTint ||
        a.backgroundColor !== b.backgroundColor ||
        Math.abs(a.shadowAlpha - b.shadowAlpha) > 0.005 ||
        Math.abs(a.shadowOffsetX - b.shadowOffsetX) > 0.05 ||
        Math.abs(a.moonlightAlpha - b.moonlightAlpha) > 0.005 ||
        Math.abs(a.hearthGlow - b.hearthGlow) > 0.005 ||
        Math.abs(a.windowGlow - b.windowGlow) > 0.005 ||
        Math.abs(a.bioluminescence - b.bioluminescence) > 0.005
    );
}

/**
 * Lightweight, timer-free runtime controller for the local-time atmosphere.
 *
 * Driven by the active scene's update loop (`tick(deltaMs)`), it samples the
 * player's local system clock only at `sampleIntervalMs` (default 15s) or on
 * explicit `refreshNow()` events (boot, scene wake, tab visibility return).
 *
 * Completely independent of `WorldClock` and `WorldSimulation`.
 */
export class AtmosphereController {
    private readonly config: LocalAtmosphereConfig;
    private readonly now: () => Date;
    private readonly sampleIntervalMs: number;
    private readonly catchUpDurationMs: number;

    private currentState: AtmosphereState;
    private transitionFrom: AtmosphereState;
    private targetState: AtmosphereState;
    private transitionElapsedMs = 0;
    private transitioning = false;
    private sinceLastSampleMs = 0;

    constructor(options: AtmosphereControllerOptions = {}) {
        this.config = options.config ?? LOCAL_ATMOSPHERE_CONFIG;
        this.now = options.now ?? (() => new Date());
        this.sampleIntervalMs = Math.max(
            250,
            options.sampleIntervalMs ?? this.config.sampleIntervalMs
        );
        this.catchUpDurationMs = Math.max(
            0,
            options.catchUpDurationMs ?? this.config.catchUpDurationMs
        );

        const initial = evaluateLocalAtmosphere(this.now(), this.config);
        this.currentState = initial;
        this.transitionFrom = initial;
        this.targetState = initial;
    }

    get state(): AtmosphereState {
        return this.currentState;
    }

    get isTransitioning(): boolean {
        return this.transitioning;
    }

    /**
     * Immediately re-samples the player's local device clock.
     * - When `immediate` is true (e.g., initial boot), snaps with no transition.
     * - Otherwise smoothly glides to the new target if visual values changed.
     */
    refreshNow(immediate = false): boolean {
        this.sinceLastSampleMs = 0;
        const sampled = evaluateLocalAtmosphere(this.now(), this.config);

        if (immediate || this.catchUpDurationMs === 0) {
            const changed = statesDifferSignificantly(this.currentState, sampled);
            this.currentState = sampled;
            this.transitionFrom = sampled;
            this.targetState = sampled;
            this.transitioning = false;
            this.transitionElapsedMs = 0;
            return changed;
        }

        if (!statesDifferSignificantly(this.targetState, sampled)) {
            return false;
        }

        this.transitionFrom = this.currentState;
        this.targetState = sampled;
        this.transitionElapsedMs = 0;
        this.transitioning = true;
        return true;
    }

    /**
     * Advances internal sample throttling and any active visual catch-up blend.
     * Returns `true` when `state` changed visually and should be re-applied.
     */
    tick(deltaMs: number): boolean {
        if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
            return false;
        }

        // Clamp huge deltas (e.g. tab wake frame) so catch-up transitions remain smooth.
        const safeDelta = Math.min(deltaMs, 250);
        let dirty = false;

        this.sinceLastSampleMs += deltaMs;
        if (this.sinceLastSampleMs >= this.sampleIntervalMs) {
            if (this.refreshNow(false)) {
                dirty = true;
            }
        }

        if (this.transitioning) {
            this.transitionElapsedMs += safeDelta;
            const t = this.catchUpDurationMs > 0
                ? Math.min(1, this.transitionElapsedMs / this.catchUpDurationMs)
                : 1;
            this.currentState = blendAtmosphereStates(this.transitionFrom, this.targetState, t);
            dirty = true;
            if (t >= 1) {
                this.currentState = this.targetState;
                this.transitionFrom = this.targetState;
                this.transitioning = false;
                this.transitionElapsedMs = 0;
            }
        }

        return dirty;
    }
}
