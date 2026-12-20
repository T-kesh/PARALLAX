import type { CampaignStore } from './CampaignStore.ts';
import type { ProvisioningTransaction, WorldState } from './WorldState.ts';

export const PROVISIONING_PACK = Object.freeze({
    meals: 4,
    timber: 2,
    supplies: 2
});

export type ProvisioningSource = 'wagon' | 'region';

export type ProvisioningRejectionReason =
    | 'meal-floor'
    | 'insufficient-timber'
    | 'supply-overflow'
    | 'duplicate-transaction'
    | 'storage-error';

export type ProvisioningEvaluation =
    | {
        readonly eligible: true;
        readonly cost: typeof PROVISIONING_PACK;
        readonly mealFloor: number;
        readonly mealsAfter: number;
        readonly timberAfter: number;
        readonly suppliesAfter: number;
    }
    | {
        readonly eligible: false;
        readonly reason: Exclude<ProvisioningRejectionReason, 'duplicate-transaction' | 'storage-error'>;
        readonly message: string;
        readonly cost: typeof PROVISIONING_PACK;
        readonly mealFloor: number;
    };

export type ProvisioningResult =
    | {
        readonly status: 'provisioned';
        readonly transaction: ProvisioningTransaction;
        readonly mealsRemaining: number;
        readonly timberRemaining: number;
        readonly suppliesBalance: number;
        readonly message: string;
    }
    | {
        readonly status: 'rejected';
        readonly reason: ProvisioningRejectionReason;
        readonly message: string;
    };

/**
 * Pure eligibility rule for packing Alder Clearing surplus into regional
 * Supplies. Enforces the household meal floor (at least 1 meal per resident
 * including the leader must remain in the wagon after packing).
 */
export function evaluateProvisioning(state: WorldState): ProvisioningEvaluation {
    const h = state.homeSettlement;
    const mealFloor = h.residents.length + 1;
    const requiredMeals = mealFloor + PROVISIONING_PACK.meals;

    if (h.meals < requiredMeals) {
        return {
            eligible: false,
            reason: 'meal-floor',
            message:
                `Keep at least ${mealFloor} meals for the household after packing ` +
                `${PROVISIONING_PACK.meals} (need ${requiredMeals}, have ${h.meals}).`,
            cost: PROVISIONING_PACK,
            mealFloor
        };
    }

    if (h.timber < PROVISIONING_PACK.timber) {
        return {
            eligible: false,
            reason: 'insufficient-timber',
            message:
                `Need ${PROVISIONING_PACK.timber} timber to crate regional supplies ` +
                `(have ${h.timber}).`,
            cost: PROVISIONING_PACK,
            mealFloor
        };
    }

    const suppliesAfter = state.economy.supplies + PROVISIONING_PACK.supplies;
    if (!Number.isSafeInteger(suppliesAfter)) {
        return {
            eligible: false,
            reason: 'supply-overflow',
            message: 'Regional Supplies balance has reached its safe limit.',
            cost: PROVISIONING_PACK,
            mealFloor
        };
    }

    return {
        eligible: true,
        cost: PROVISIONING_PACK,
        mealFloor,
        mealsAfter: h.meals - PROVISIONING_PACK.meals,
        timberAfter: h.timber - PROVISIONING_PACK.timber,
        suppliesAfter
    };
}

/**
 * Atomic local-to-regional provisioning transaction backed by CampaignStore.
 * Deducts real meals and timber from Alder Clearing, credits regional Supplies,
 * and records the transaction in WorldState.economy.ledger.
 *
 * If validation or storage fails, CampaignStore leaves both in-memory and
 * persisted state unchanged. Duplicate transactionIds are rejected idempotently.
 */
export function executeProvisioning(
    store: CampaignStore,
    options: {
        readonly source: ProvisioningSource;
        readonly transactionId?: string;
    }
): ProvisioningResult {
    const requestedId = options.transactionId?.trim();
    if (
        requestedId &&
        store.state.economy.ledger.some(entry => entry.id === requestedId)
    ) {
        return {
            status: 'rejected',
            reason: 'duplicate-transaction',
            message: 'This provisioning order was already recorded.'
        };
    }

    const check = evaluateProvisioning(store.state);
    if (!check.eligible) {
        return {
            status: 'rejected',
            reason: check.reason,
            message: check.message
        };
    }

    let recorded: ProvisioningTransaction | null = null;
    try {
        store.commit(draft => {
            const txId = requestedId ||
                `prov-${draft.clock.settlementShift}-${draft.clock.regionalRound}-${draft.economy.ledger.length + 1}`;
            if (draft.economy.ledger.some(entry => entry.id === txId)) {
                throw new Error('DUPLICATE_TX');
            }
            const innerCheck = evaluateProvisioning(draft);
            if (!innerCheck.eligible) {
                throw new Error(`INELIGIBLE:${innerCheck.reason}:${innerCheck.message}`);
            }

            draft.homeSettlement.meals -= PROVISIONING_PACK.meals;
            draft.homeSettlement.timber -= PROVISIONING_PACK.timber;
            draft.economy.supplies += PROVISIONING_PACK.supplies;
            recorded = {
                id: txId,
                shift: draft.clock.settlementShift,
                round: draft.clock.regionalRound,
                mealsSpent: PROVISIONING_PACK.meals,
                timberSpent: PROVISIONING_PACK.timber,
                suppliesGained: PROVISIONING_PACK.supplies,
                source: options.source
            };
            draft.economy.ledger.push(recorded);
        });
    } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unable to save provisioning order.';
        if (msg === 'DUPLICATE_TX') {
            return {
                status: 'rejected',
                reason: 'duplicate-transaction',
                message: 'This provisioning order was already recorded.'
            };
        }
        return {
            status: 'rejected',
            reason: 'storage-error',
            message: msg
        };
    }

    const after = store.state;
    return {
        status: 'provisioned',
        transaction: recorded!,
        mealsRemaining: after.homeSettlement.meals,
        timberRemaining: after.homeSettlement.timber,
        suppliesBalance: after.economy.supplies,
        message:
            `Packed ${PROVISIONING_PACK.meals} meals and ${PROVISIONING_PACK.timber} timber ` +
            `into +${PROVISIONING_PACK.supplies} regional Supplies (Balance: ${after.economy.supplies}).`
    };
}
