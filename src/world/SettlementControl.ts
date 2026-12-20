import type { HexCoordinate } from './HexGrid.ts';
import type { StrategicLocation } from './StrategicLocations.ts';

export type FactionId = 'player' | 'eastern';

/**
 * Runtime political state for a generated settlement site. Generated
 * `StrategicLocation` objects stay untouched; this record is keyed by their
 * stable id and is the only thing claiming mutates.
 */
export interface SettlementState {
    readonly siteId: string;
    readonly controller: FactionId | null;
}

interface MutableSettlementState {
    readonly siteId: string;
    controller: FactionId | null;
}

export interface SettlementClaimArmyContext {
    position: HexCoordinate;
    animating: boolean;
    hasPendingStep: boolean;
    hasMovementOrder: boolean;
}

export type SettlementClaimRejection =
    | 'settlement-not-found'
    | 'not-neutral'
    | 'army-not-present'
    | 'army-animating'
    | 'pending-movement';

export type SettlementClaimCheck =
    | { status: 'eligible' }
    | { status: 'rejected'; reason: SettlementClaimRejection };

export type SettlementClaimResult =
    | { status: 'claimed'; siteId: string; controller: FactionId }
    | { status: 'rejected'; reason: SettlementClaimRejection };

/** Pure eligibility rule shared by the HUD and the claim transaction. */
export function evaluateSettlementClaim(
    site: StrategicLocation | null | undefined,
    state: SettlementState | undefined,
    army: SettlementClaimArmyContext
): SettlementClaimCheck {
    if (!site || !state || state.siteId !== site.id) {
        return { status: 'rejected', reason: 'settlement-not-found' };
    }

    if (state.controller !== null) {
        return { status: 'rejected', reason: 'not-neutral' };
    }

    if (
        army.position.col !== site.col ||
        army.position.row !== site.row
    ) {
        return { status: 'rejected', reason: 'army-not-present' };
    }

    if (army.animating) {
        return { status: 'rejected', reason: 'army-animating' };
    }

    if (army.hasPendingStep || army.hasMovementOrder) {
        return { status: 'rejected', reason: 'pending-movement' };
    }

    return { status: 'eligible' };
}

export function factionLabel(faction: FactionId | null): string {
    if (faction === null) {
        return 'Neutral';
    }

    return faction === 'player' ? 'Player' : 'Eastern';
}

/**
 * One neutral state record per generated settlement, keyed by the site's
 * stable id. Array order is deliberately irrelevant here.
 */
export class SettlementControlRegistry {
    private readonly states = new Map<string, MutableSettlementState>();

    constructor(sites: readonly StrategicLocation[]) {
        for (const site of sites) {
            if (!site.id.trim()) {
                throw new Error('Settlement site id must not be empty.');
            }

            if (this.states.has(site.id)) {
                throw new Error(`Duplicate settlement site id: ${site.id}`);
            }

            this.states.set(site.id, {
                siteId: site.id,
                controller: null
            });
        }
    }

    get size(): number {
        return this.states.size;
    }

    /** Returns a frozen defensive copy so callers cannot mutate registry state. */
    get(siteId: string): SettlementState | undefined {
        const state = this.states.get(siteId);

        return state
            ? Object.freeze({
                siteId: state.siteId,
                controller: state.controller
            })
            : undefined;
    }

    evaluateClaim(
        site: StrategicLocation | null | undefined,
        army: SettlementClaimArmyContext
    ): SettlementClaimCheck {
        return evaluateSettlementClaim(
            site,
            site ? this.states.get(site.id) : undefined,
            army
        );
    }

    claim(
        site: StrategicLocation | null | undefined,
        army: SettlementClaimArmyContext
    ): SettlementClaimResult {
        const state = site ? this.states.get(site.id) : undefined;
        const check = evaluateSettlementClaim(site, state, army);

        if (check.status === 'rejected') {
            return check;
        }

        if (!state) {
            return { status: 'rejected', reason: 'settlement-not-found' };
        }

        state.controller = 'player';

        return {
            status: 'claimed',
            siteId: state.siteId,
            controller: state.controller
        };
    }

    /**
     * Synchronizes a known site's controller from authoritative campaign state.
     * Unknown site ids are ignored safely.
     */
    restoreController(siteId: string, controller: FactionId | null): boolean {
        const state = this.states.get(siteId);
        if (!state) {
            return false;
        }
        state.controller = controller;
        return true;
    }

    /** Stable ownership snapshot for resolution boundaries and rendering. */
    getOwnershipSnapshot(): ReadonlyMap<string, FactionId | null> {
        const controllers = new Map<string, FactionId | null>();

        for (const [siteId, state] of this.states) {
            controllers.set(siteId, state.controller);
        }

        return controllers;
    }

    /** Snapshot for the renderer; later callers cannot mutate registry state. */
    getControllers(): ReadonlyMap<string, FactionId | null> {
        return this.getOwnershipSnapshot();
    }
}
