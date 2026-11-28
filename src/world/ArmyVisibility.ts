import type { HexCoordinate } from './HexGrid.ts';
import type { StrategicLocation } from './StrategicLocations.ts';
import {
    PlayerVisibility,
    createVisibilityRadius,
    enumerateTilesInRadius,
    getVisibilityRadius,
    type VisibilityBounds,
    type VisibilityRadiusConfig,
    type VisibilityTier,
    type VisibilityUpdate
} from './Visibility.ts';

export interface ArmyVisibilityOptions {
    readonly radiusConfig?: VisibilityRadiusConfig;
    readonly tier?: VisibilityTier;
}

export interface ArmyObservationResult extends VisibilityUpdate {
    /** Settlement ids learned by this observation, in first-seen order. */
    readonly learnedSettlementIds: readonly string[];
}

/** Coordinates and stable id of a settlement; no mutable site state. */
export type VisibilitySettlement = Pick<StrategicLocation, 'id' | 'col' | 'row'>;

/**
 * Binds the player's army position to the player's visibility store. The
 * caller supplies the army's authoritative logical position after a movement
 * step commits; animation and UI coordinates never reach this layer.
 */
export class ArmyVisibility {
    readonly playerId: string;
    readonly bounds: VisibilityBounds;
    readonly tier: VisibilityTier;
    readonly radius: number;
    readonly visibility: PlayerVisibility;
    private readonly radiusConfig: VisibilityRadiusConfig;

    constructor(
        playerId: string,
        bounds: VisibilityBounds,
        options: ArmyVisibilityOptions = {}
    ) {
        this.playerId = playerId;
        this.bounds = { width: bounds.width, height: bounds.height };
        this.tier = options.tier ?? 'standard';
        this.radiusConfig = options.radiusConfig ??
            createVisibilityRadius();
        this.visibility = new PlayerVisibility(playerId, this.bounds);
        this.radius = getVisibilityRadius(this.radiusConfig, this.tier);
    }

    /**
     * Replaces current visibility with the hex disk around `position` and
     * remembers every observed settlement. Discovery and settlement memory
     * survive later observations.
     */
    observe(
        position: HexCoordinate,
        settlements: readonly VisibilitySettlement[] = []
    ): ArmyObservationResult {
        const observation = enumerateTilesInRadius(
            position,
            this.radius,
            this.bounds
        );
        const update = this.visibility.applyObservation(observation);
        const observedSettlements = settlements.filter(settlement =>
            this.visibility.isVisible({
                col: settlement.col,
                row: settlement.row
            })
        );
        const learnedSettlementIds = this.visibility.recordSettlementIds(
            observedSettlements.map(settlement => settlement.id)
        );

        return Object.freeze({
            ...update,
            learnedSettlementIds
        });
    }
}
