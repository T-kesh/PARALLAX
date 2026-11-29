import {
    UNIT_ARCHETYPE_ORDER,
    getUnitArchetype,
    type UnitTypeId
} from './UnitArchetypes.ts';

export interface ArmyUnitCount {
    readonly unitType: UnitTypeId;
    readonly quantity: number;
}

export interface ArmyCompositionSnapshot {
    readonly armyId: string;
    readonly totalUnits: number;
    readonly units: readonly ArmyUnitCount[];
}

export type CompositionRejectionReason =
    | 'unknown-unit-type'
    | 'invalid-quantity';

export type ArmyUnitAddResult =
    | {
        readonly status: 'added';
        readonly unitType: UnitTypeId;
        readonly quantity: number;
        readonly unitCount: number;
        readonly totalUnits: number;
    }
    | {
        readonly status: 'rejected';
        readonly reason: CompositionRejectionReason;
    };

/**
 * Explicit, deterministic starting force. This is army composition data, not
 * movement state, and lives outside both the movement controller and Phaser.
 */
export const INITIAL_ARMY_COMPOSITION: readonly ArmyUnitCount[] = Object.freeze([
    Object.freeze({ unitType: 'spear-infantry', quantity: 2 }),
    Object.freeze({ unitType: 'archer', quantity: 1 })
]);

function isValidQuantity(quantity: unknown): quantity is number {
    return typeof quantity === 'number' &&
        Number.isSafeInteger(quantity) &&
        quantity > 0;
}

/**
 * Runtime composition keyed by stable unit-type id. Quantities are the only
 * mutable state; shared archetype definitions are read-only.
 */
export class ArmyComposition {
    readonly armyId: string;
    private readonly quantities = new Map<UnitTypeId, number>();

    constructor(armyId: string, initialUnits: readonly ArmyUnitCount[] = []) {
        if (typeof armyId !== 'string' || !armyId.trim()) {
            throw new Error('Army composition identifier must not be empty.');
        }

        this.armyId = armyId;

        for (const entry of initialUnits) {
            const archetype = getUnitArchetype(entry?.unitType);

            if (!archetype) {
                throw new Error(
                    `Unknown initial unit type: ${String(entry?.unitType)}.`
                );
            }

            if (!isValidQuantity(entry.quantity)) {
                throw new Error(
                    `Invalid initial quantity for ${archetype.id}: ` +
                    `${String(entry.quantity)}.`
                );
            }

            const combined = (this.quantities.get(archetype.id) ?? 0) +
                entry.quantity;

            if (!Number.isSafeInteger(combined)) {
                throw new Error(
                    `Initial quantity overflow for ${archetype.id}.`
                );
            }

            this.quantities.set(archetype.id, combined);
        }

        // Per-type limits are not enough: a composition may hold several
        // independently valid types whose aggregate is unsafe.
        const initialTotal = [...this.quantities.values()].reduce(
            (total, quantity) => total + quantity,
            0
        );

        if (!Number.isSafeInteger(initialTotal)) {
            throw new Error(
                'Initial army composition exceeds the safe integer range.'
            );
        }
    }

    get totalUnits(): number {
        let total = 0;

        for (const quantity of this.quantities.values()) {
            const nextTotal = total + quantity;

            if (!Number.isSafeInteger(nextTotal)) {
                throw new Error(
                    'Army composition total exceeds the safe integer range.'
                );
            }

            total = nextTotal;
        }

        return total;
    }

    /** Unknown or malformed unit references safely report zero. */
    getUnitCount(unitType: unknown): number {
        const archetype = getUnitArchetype(unitType);

        return archetype ? this.quantities.get(archetype.id) ?? 0 : 0;
    }

    /**
     * Current units in canonical roster order. Returns frozen copies so callers
     * cannot mutate composition or the shared definitions through this view.
     */
    getUnits(): readonly ArmyUnitCount[] {
        const units: ArmyUnitCount[] = [];

        for (const archetype of UNIT_ARCHETYPE_ORDER) {
            const quantity = this.quantities.get(archetype.id) ?? 0;

            if (quantity > 0) {
                units.push(Object.freeze({
                    unitType: archetype.id,
                    quantity
                }));
            }
        }

        return Object.freeze(units);
    }

    snapshot(): ArmyCompositionSnapshot {
        return Object.freeze({
            armyId: this.armyId,
            totalUnits: this.totalUnits,
            units: this.getUnits()
        });
    }

    /** Validate the entire casualty list before removing any units. */
    applyCasualties(losses: readonly ArmyUnitCount[]): void {
        const remaining = new Map(this.quantities);
        for (const { unitType, quantity } of losses) {
            const current = remaining.get(unitType) ?? 0;
            if (!isValidQuantity(quantity) || quantity > current) {
                throw new Error(`Invalid casualties for ${unitType}: ${quantity}.`);
            }
            if (quantity === current) {
                remaining.delete(unitType);
            } else {
                remaining.set(unitType, current - quantity);
            }
        }
        this.quantities.clear();
        for (const [unitType, quantity] of remaining) {
            this.quantities.set(unitType, quantity);
        }
    }

    /**
     * Adds units atomically. Every invalid request returns a rejection without
     * touching composition state.
     *
     * Low-level mutation primitive: gameplay code should use `recruitUnits()`
     * so Supplies, identity and movement rules stay in one transaction.
     */
    addUnits(unitType: unknown, quantity: unknown): ArmyUnitAddResult {
        const archetype = getUnitArchetype(unitType);

        if (!archetype) {
            return {
                status: 'rejected',
                reason: 'unknown-unit-type'
            };
        }

        if (!isValidQuantity(quantity)) {
            return {
                status: 'rejected',
                reason: 'invalid-quantity'
            };
        }

        const current = this.quantities.get(archetype.id) ?? 0;
        const next = current + quantity;
        const nextTotal = this.totalUnits + quantity;

        if (
            !Number.isSafeInteger(next) ||
            !Number.isSafeInteger(nextTotal)
        ) {
            return {
                status: 'rejected',
                reason: 'invalid-quantity'
            };
        }

        this.quantities.set(archetype.id, next);

        return Object.freeze({
            status: 'added',
            unitType: archetype.id,
            quantity,
            unitCount: next,
            totalUnits: nextTotal
        });
    }
}

export function createInitialArmyComposition(armyId: string): ArmyComposition {
    return new ArmyComposition(armyId, INITIAL_ARMY_COMPOSITION);
}
