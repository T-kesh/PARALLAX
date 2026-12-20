import type { Army } from '../../world/ArmyMovement.ts';
import type { RoundPhase } from '../../world/RoundLifecycle.ts';
import type { RecruitmentUnavailableReason } from '../../world/Recruitment.ts';
import type { UnitTypeId } from '../../world/UnitArchetypes.ts';
import type {
    SettlementType,
    StrategicLocation
} from '../../world/StrategicLocations.ts';
import type {
    FactionId,
    SettlementClaimRejection
} from '../../world/SettlementControl.ts';
import type {
    CampaignZone,
    WorldTile
} from '../../world/WorldGenerator.ts';
import type { RegionalKnowledge } from '../../world/RegionalKnowledge.ts';
import type { CharterSession, CharterSiteKnowledge } from '../../world/CharterSession.ts';
import type { BattleStance } from '../../world/Battle.ts';

export type BattleHudState =
    | { phase: 'march' | 'secure-objective'; message: string }
    | { phase: 'encounter'; message: string; encounterId: number }
    | { phase: 'blocked'; message: string }
    | { phase: 'victory' | 'defeat'; message: string };

export interface ChapterHudState {
    briefing: ReturnType<CharterSession['briefing']>;
    reports: ReturnType<CharterSession['reports']>;
}

export type NoticeTone = 'info' | 'success' | 'warning';

export interface HudWorldSummary {
    round: number;
    roundPhase: RoundPhase;
    supplies: number;
    lastSuppliesEarned: number | null;
    settlementCount: number;
    armyCount: number;
    visibleTileCount: number;
    knownTileCount: number;
    settlementsByRegion: Record<CampaignZone, number>;
    settlementsByType: Record<SettlementType, number>;
}

export interface HudSettlementControl {
    controller: FactionId | null;
    armyPresent: boolean;
    claimable: boolean;
    rejection: SettlementClaimRejection | null;
}

export interface HudSettlementEconomy {
    developmentLevel: number;
    baseYield: number;
    developmentBonus: number;
    potentialYield: number;
    currentOutput: number;
}

export interface HudSettlementContext {
    coastalAccess?: boolean;
    political: CharterSiteKnowledge;
    riverAccess: boolean;
    passAccess: boolean;
    approaches: number;
    control: HudSettlementControl;
    economy: HudSettlementEconomy;
}

export interface HudCompositionUnit {
    unitType: UnitTypeId;
    name: string;
    role: string;
    quantity: number;
}

export interface HudArmyComposition {
    armyId: string;
    totalUnits: number;
    units: readonly HudCompositionUnit[];
}

export interface HudRecruitmentOption {
    unitType: UnitTypeId;
    name: string;
    role: string;
    cost: number;
    affordable: boolean;
    selected: boolean;
}

export interface HudRecruitmentState {
    status: 'available' | 'unavailable';
    reason: RecruitmentUnavailableReason | null;
    controller: FactionId | null;
    supplies: number;
    options: readonly HudRecruitmentOption[];
    selectedUnitType: UnitTypeId | null;
    canConfirm: boolean;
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
    battle: BattleHudState;
    chapter: ChapterHudState;
    world: HudWorldSummary;
    tile: WorldTile | null;
    settlement: StrategicLocation | null;
    settlementContext: HudSettlementContext | null;
    regionalContext: RegionalKnowledge | null;
    army: Army;
    armyTile: WorldTile | null;
    armySelected: boolean;
    armyAnimating: boolean;
    armyNextStepCost: number | null;
    armyRemainingRouteCost: number | null;
    routeStatus: string;
    composition: HudArmyComposition;
    recruitment: HudRecruitmentState;
}

export interface HudCallbacks {
    onBattleStance: (encounterId: number, stance: BattleStance) => void;
    onRematch: () => void;
    onEndTurn: () => void;
    onCancelOrder: () => void;
    onCenterArmy: () => void;
    onZoomIn: () => void;
    onZoomOut: () => void;
    onResetView: () => void;
    onClaimSettlement: () => void;
    onSelectRecruitmentUnit: (unitType: UnitTypeId) => void;
    onConfirmRecruitment: () => void;
    onReturnToSettlement?: () => void;
    onReturnToRegion?: () => void;
}
