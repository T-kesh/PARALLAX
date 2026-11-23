import type { Army } from '../../world/ArmyMovement.ts';
import { TEXT } from './Theme.ts';

export type ArmyStatusKey =
    | 'moving'
    | 'ordered'
    | 'halted'
    | 'exhausted'
    | 'holding';

/**
 * One canonical army status derived from the movement model. Every surface
 * reads from here so the command bar, dossier and overview cannot drift apart.
 */
export interface ArmyStatus {
    key: ArmyStatusKey;
    /** Short status label used in tables and the command bar. */
    label: string;
    /** Sentence for the army dossier's command guidance. */
    guidance: string;
}

export function describeArmyStatus(
    army: Army,
    animating: boolean,
    nextStepCost: number | null
): ArmyStatus {
    if (animating) {
        return {
            key: 'moving',
            label: 'Moving',
            guidance: 'Movement is in progress. The next hex commits when ' +
                'the animation completes.'
        };
    }

    if (army.movementOrder) {
        const nextStepUnaffordable = nextStepCost !== null &&
            !canAfford(army.remainingMovement, nextStepCost);

        if (army.remainingMovement <= 0 || nextStepUnaffordable) {
            return {
                key: 'halted',
                label: 'Halted',
                guidance: 'The current order is halted until the next turn ' +
                    'replenishes movement. Esc or Cancel Order stops the march.'
            };
        }

        return {
            key: 'ordered',
            label: 'Ordered',
            guidance: 'An order is active. Click a traversable tile to replace ' +
                'it. Esc or Cancel Order stops the march.'
        };
    }

    if (army.remainingMovement <= 0) {
        return {
            key: 'exhausted',
            label: 'Exhausted',
            guidance: 'Movement is exhausted. End turn to replenish the army.'
        };
    }

    return {
        key: 'holding',
        label: 'Holding',
        guidance: 'No active order. Click a traversable tile to issue a ' +
            'movement order. Hover the map for a route and cost preview.'
    };
}

export function armyStatusColor(status: ArmyStatus): string {
    switch (status.key) {
        case 'moving':
        case 'ordered':
            return TEXT.verdigris;
        case 'halted':
            return TEXT.accent;
        case 'exhausted':
            return TEXT.danger;
        default:
            return TEXT.muted;
    }
}

/** Mirrors the movement model's affordability tolerance for display only. */
function canAfford(remaining: number, cost: number): boolean {
    const tolerance = Number.EPSILON *
        Math.max(Math.abs(remaining), Math.abs(cost)) * 8;

    return cost <= remaining + tolerance;
}
