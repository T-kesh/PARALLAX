import type { ArmyComposition } from './ArmyComposition.ts';
import type { HexCoordinate } from './HexGrid.ts';
import type { FactionId } from './SettlementControl.ts';
import type { StrategicLocation } from './StrategicLocations.ts';
import type { SuppliesEconomy } from './SuppliesEconomy.ts';
import {
    getUnitArchetype,
    type UnitArchetype,
    type UnitTypeId
} from './UnitArchetypes.ts';

export interface RecruitmentArmyContext {
    /** Must match the recruited composition's army id. */
    armyId: string;
    position: HexCoordinate;
    animating: boolean;
    hasPendingStep: boolean;
    hasMovementOrder: boolean;
}

export type RecruitmentUnavailableReason =
    | 'settlement-not-found'
    | 'settlement-not-player-controlled'
    | 'army-not-present'
    | 'army-animating'
    | 'pending-movement';

export type RecruitmentRejectionReason =
    | RecruitmentUnavailableReason
    | 'army-identity-mismatch'
    | 'unknown-unit-type'
    | 'invalid-quantity'
    | 'insufficient-supplies'
    | 'compensation-failed';

export type RecruitmentAvailability =
    | { status: 'available' }
    | { status: 'unavailable'; reason: RecruitmentUnavailableReason };

export interface RecruitmentRequest {
    site: StrategicLocation | null | undefined;
    controller: FactionId | null | undefined;
    army: RecruitmentArmyContext;
    composition: ArmyComposition;
    economy: SuppliesEconomy;
    unitType: unknown;
    quantity: unknown;
}

export type RecruitmentCheck =
    | {
        status: 'eligible';
        unitType: UnitTypeId;
        archetype: UnitArchetype;
        quantity: number;
        totalCost: number;
        supplies: number;
    }
    | {
        status: 'rejected';
        reason: RecruitmentRejectionReason;
    };

export type RecruitmentResult =
    | {
        status: 'recruited';
        armyId: string;
        unitType: UnitTypeId;
        unitName: string;
        quantity: number;
        totalCost: number;
        previousSupplies: number;
        remainingSupplies: number;
        unitCount: number;
        totalUnits: number;
    }
    | {
        status: 'rejected';
        reason: RecruitmentRejectionReason;
    };

function isValidSite(
    site: StrategicLocation | null | undefined
): site is StrategicLocation {
    return !!site &&
        site.kind === 'settlement' &&
        typeof site.id === 'string' &&
        site.id.trim().length > 0 &&
        Number.isInteger(site.col) &&
        Number.isInteger(site.row);
}

function isPositiveWholeNumber(value: unknown): value is number {
    return typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        value > 0;
}

function isValidArmyId(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Pure location/army eligibility shared by HUD affordances and the recruitment
 * transaction. Unit choice and Supplies affordability are checked separately.
 */
export function evaluateRecruitmentAvailability(
    site: StrategicLocation | null | undefined,
    controller: FactionId | null | undefined,
    army: RecruitmentArmyContext
): RecruitmentAvailability {
    if (!isValidSite(site)) {
        return {
            status: 'unavailable',
            reason: 'settlement-not-found'
        };
    }

    if (controller !== 'player') {
        return {
            status: 'unavailable',
            reason: 'settlement-not-player-controlled'
        };
    }

    if (
        army.position.col !== site.col ||
        army.position.row !== site.row
    ) {
        return {
            status: 'unavailable',
            reason: 'army-not-present'
        };
    }

    if (army.animating) {
        return {
            status: 'unavailable',
            reason: 'army-animating'
        };
    }

    if (army.hasPendingStep || army.hasMovementOrder) {
        return {
            status: 'unavailable',
            reason: 'pending-movement'
        };
    }

    return { status: 'available' };
}

/** Pure validation pass for a proposed recruitment, including exact cost. */
export function evaluateRecruitment(
    request: RecruitmentRequest
): RecruitmentCheck {
    const availability = evaluateRecruitmentAvailability(
        request.site,
        request.controller,
        request.army
    );

    if (availability.status === 'unavailable') {
        return {
            status: 'rejected',
            reason: availability.reason
        };
    }

    // Local consistency check: the caller and composition must describe the
    // same army. This is not an authentication or multiplayer trust boundary.
    if (
        !isValidArmyId(request.army.armyId) ||
        request.army.armyId !== request.composition.armyId
    ) {
        return {
            status: 'rejected',
            reason: 'army-identity-mismatch'
        };
    }

    const archetype = getUnitArchetype(request.unitType);

    if (!archetype) {
        return {
            status: 'rejected',
            reason: 'unknown-unit-type'
        };
    }

    if (!isPositiveWholeNumber(request.quantity)) {
        return {
            status: 'rejected',
            reason: 'invalid-quantity'
        };
    }

    const totalCost = archetype.cost * request.quantity;

    if (!Number.isSafeInteger(totalCost)) {
        return {
            status: 'rejected',
            reason: 'invalid-quantity'
        };
    }

    const supplies = request.economy.getSupplies('player');

    if (totalCost > supplies) {
        return {
            status: 'rejected',
            reason: 'insufficient-supplies'
        };
    }

    return Object.freeze({
        status: 'eligible',
        unitType: archetype.id,
        archetype,
        quantity: request.quantity,
        totalCost,
        supplies
    });
}

/**
 * Atomic recruitment transaction and the supported gameplay entry point for
 * adding units. Lower-level composition/economy mutators are internal
 * primitives and must not be used directly by gameplay or UI code.
 */
export function recruitUnits(request: RecruitmentRequest): RecruitmentResult {
    const check = evaluateRecruitment(request);

    if (check.status === 'rejected') {
        return check;
    }

    if (!request.economy.spendSupplies(check.totalCost)) {
        return {
            status: 'rejected',
            reason: 'insufficient-supplies'
        };
    }

    const addition = request.composition.addUnits(
        check.unitType,
        check.quantity
    );

    if (addition.status === 'rejected') {
        // Defensive compensation for a state change between validation and
        // commit. A failed refund must be reported rather than disguised as a
        // normal rejection with silently lost Supplies.
        if (!request.economy.creditSupplies(check.totalCost)) {
            return {
                status: 'rejected',
                reason: 'compensation-failed'
            };
        }

        return addition;
    }

    return Object.freeze({
        status: 'recruited',
        armyId: request.composition.armyId,
        unitType: check.unitType,
        unitName: check.archetype.name,
        quantity: check.quantity,
        totalCost: check.totalCost,
        previousSupplies: check.supplies,
        remainingSupplies: check.supplies - check.totalCost,
        unitCount: addition.unitCount,
        totalUnits: addition.totalUnits
    });
}
