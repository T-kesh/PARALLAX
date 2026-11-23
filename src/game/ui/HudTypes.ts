import type { Army } from '../../world/ArmyMovement.ts';
import type {
    SettlementType,
    StrategicLocation
} from '../../world/StrategicLocations.ts';
import type { Region, WorldTile } from '../../world/WorldGenerator.ts';

export interface HudWorldSummary {
    turn: number;
    settlementCount: number;
    armyCount: number;
    settlementsByRegion: Record<Region, number>;
    settlementsByType: Record<SettlementType, number>;
}

export interface HudSettlementContext {
    riverAccess: boolean;
    passAccess: boolean;
    approaches: number;
}

export type TooltipRouteTone =
    | 'complete'
    | 'partial'
    | 'blocked'
    | 'unreachable';

/** Compact hover-route summary rendered by the map tooltip. */
export interface TooltipRoutePreview {
    headline: string;
    status: string;
    tone: TooltipRouteTone;
}

export type HudRoutePreview =
    | {
        status: 'available';
        steps: number;
        totalCost: number;
        affordableSteps: number;
        complete: boolean;
    }
    | {
        status: 'unreachable';
    };

export interface HudState {
    world: HudWorldSummary;
    tile: WorldTile | null;
    settlement: StrategicLocation | null;
    settlementContext: HudSettlementContext | null;
    army: Army;
    armyTile: WorldTile | null;
    armySelected: boolean;
    armyAnimating: boolean;
    armyNextStepCost: number | null;
    armyRemainingRouteCost: number | null;
    routeStatus: string;
}

export interface HudCallbacks {
    onEndTurn: () => void;
    onCancelOrder: () => void;
    onCenterArmy: () => void;
    onZoomIn: () => void;
    onZoomOut: () => void;
    onResetView: () => void;
}
