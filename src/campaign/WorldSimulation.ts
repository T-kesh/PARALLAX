import { DEFINITIONS } from '../founding/Clearing.ts';
import {
    applyDaySettlement,
    type DaySettlementDiff
} from '../founding/SettlementSession.ts';
import {
    WORLD_TIME_CONFIG,
    WorldClock,
    type DayPhase
} from '../founding/WorldClock.ts';
import type { CampaignStore } from './CampaignStore.ts';

export interface DaySettledEvent {
    readonly kind: 'day-settled';
    readonly diff: DaySettlementDiff;
    readonly summary: string;
}

export interface TimeChangedEvent {
    readonly kind: 'time-changed';
    readonly day: number;
    readonly phase: DayPhase;
    readonly progress: number;
    readonly elapsedMs: number;
}

export type WorldSimulationEvent = DaySettledEvent | TimeChangedEvent;

export interface WorldStepResult {
    readonly advancedMs: number;
    readonly settledDays: readonly DaySettledEvent[];
}

export interface WorldSimulationOptions {
    readonly cycleMs?: number;
    readonly maxStepDeltaMs?: number;
    readonly checkpointIntervalMs?: number;
    readonly onSettled?: () => void;
}

const DEFAULT_CHECKPOINT_INTERVAL_MS = 5_000;

function describeDaySettlement(diff: DaySettlementDiff): string {
    const notes: string[] = [];
    for (const b of diff.completedBuildings) {
        notes.push(
            b.level === 2
                ? `${DEFINITIONS[b.kind].name} loft completed.`
                : `${DEFINITIONS[b.kind].name} completed.`
        );
    }
    if (diff.fenArrived) {
        notes.push('Eda and Kit Fen arrived at Alder Clearing.');
    }
    return notes.length > 0
        ? `Day ${diff.day} · ${notes.join(' ')}`
        : `Day ${diff.day} begins — stores and worksites updated.`;
}

/**
 * Scene-independent authoritative world simulation.
 *
 * Owns the single WorldClock, drives settlement day-boundary progression
 * regardless of which Phaser scene or HUD panel is currently visible, tracks
 * individual NPC conversation engagement, and persists sub-day elapsed time
 * safely without per-frame storage writes.
 */
export class WorldSimulation {
    private readonly store: CampaignStore;
    readonly clock: WorldClock;
    private readonly maxStepDeltaMs: number;
    private readonly checkpointIntervalMs: number;
    private readonly onSettled?: () => void;
    private readonly listeners = new Set<(event: WorldSimulationEvent) => void>();

    private _engagedNpcId: string | null = null;
    private sinceLastCheckpointMs = 0;
    private lastPersistedElapsedMs: number;
    private lastNotifiedPhase: DayPhase;
    private lastNotifiedPct: number;

    constructor(store: CampaignStore, options: WorldSimulationOptions = {}) {
        this.store = store;
        this.maxStepDeltaMs = options.maxStepDeltaMs ?? WORLD_TIME_CONFIG.maxStepDeltaMs;
        this.checkpointIntervalMs = options.checkpointIntervalMs ?? DEFAULT_CHECKPOINT_INTERVAL_MS;
        this.onSettled = options.onSettled;
        this.clock = new WorldClock({
            cycleMs: options.cycleMs ?? WORLD_TIME_CONFIG.temporaryDevDayCycleMs,
            initialElapsedMs: store.state.clock.dayElapsedMs
        });
        this.lastPersistedElapsedMs = Math.floor(this.clock.elapsedMs);
        this.lastNotifiedPhase = this.clock.phase;
        this.lastNotifiedPct = Math.round(this.clock.progress * 100);
    }

    get engagedNpc(): string | null {
        return this._engagedNpcId;
    }

    beginConversation(npcId: string): void {
        const trimmed = npcId.trim();
        this._engagedNpcId = trimmed ? trimmed : null;
    }

    endConversation(npcId?: string): void {
        if (!npcId || this._engagedNpcId === npcId) {
            this._engagedNpcId = null;
        }
    }

    setEngagedNpc(npcId: string | null): void {
        if (npcId === null) {
            this._engagedNpcId = null;
            return;
        }
        this.beginConversation(npcId);
    }

    subscribe(listener: (event: WorldSimulationEvent) => void): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    /**
     * Advances authoritative world time by `deltaMs` (clamped to `maxStepDeltaMs`
     * so browser tab suspension cannot inject a runaway frame delta).
     * Never pauses for Region view, HUD panels, or NPC conversations.
     */
    step(deltaMs: number): WorldStepResult {
        if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
            return { advancedMs: 0, settledDays: [] };
        }

        const clampedMs = Math.min(deltaMs, this.maxStepDeltaMs);
        const completedCycles = this.clock.advance(clampedMs);
        const settledDays: DaySettledEvent[] = [];

        if (completedCycles > 0) {
            for (let i = 0; i < completedCycles; i++) {
                const isLast = i === completedCycles - 1;
                const persistedElapsed = isLast ? Math.floor(this.clock.elapsedMs) : 0;
                let diff!: DaySettlementDiff;
                this.store.commit(draft => {
                    diff = applyDaySettlement(draft, persistedElapsed);
                });
                this.lastPersistedElapsedMs = persistedElapsed;
                this.sinceLastCheckpointMs = 0;
                this.onSettled?.();

                const event: DaySettledEvent = {
                    kind: 'day-settled',
                    diff,
                    summary: describeDaySettlement(diff)
                };
                settledDays.push(event);
                this.emit(event);
            }
        } else {
            this.sinceLastCheckpointMs += clampedMs;
            if (this.sinceLastCheckpointMs >= this.checkpointIntervalMs) {
                this.checkpointClock();
            }
        }

        const phase = this.clock.phase;
        const pct = Math.round(this.clock.progress * 100);
        if (phase !== this.lastNotifiedPhase || pct !== this.lastNotifiedPct || settledDays.length > 0) {
            this.lastNotifiedPhase = phase;
            this.lastNotifiedPct = pct;
            this.emit({
                kind: 'time-changed',
                day: this.store.state.clock.settlementShift,
                phase,
                progress: this.clock.progress,
                elapsedMs: this.clock.elapsedMs
            });
        }

        return { advancedMs: clampedMs, settledDays };
    }

    /**
     * Persists current sub-day elapsed time if it has changed since the last
     * save boundary (e.g. on pagehide, tab hide, or perspective switch).
     */
    checkpointClock(): void {
        const current = Math.floor(this.clock.elapsedMs);
        this.sinceLastCheckpointMs = 0;
        if (current === this.lastPersistedElapsedMs && this.store.state.clock.dayElapsedMs === current) {
            return;
        }
        try {
            this.store.commit(draft => {
                draft.clock.dayElapsedMs = current;
            });
            this.lastPersistedElapsedMs = current;
        } catch {
            // Never crash the animation loop if browser storage is temporarily busy.
        }
    }

    private emit(event: WorldSimulationEvent): void {
        for (const listener of this.listeners) {
            listener(event);
        }
    }
}
