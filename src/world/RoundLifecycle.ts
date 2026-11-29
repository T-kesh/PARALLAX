import type {
    ArmyMovementController,
    ArmyTurnRequest
} from './ArmyMovement.ts';
import type { PathfindingTile } from './HexPathfinding.ts';
import type { SettlementControlRegistry } from './SettlementControl.ts';
import type {
    SuppliesEconomy,
    SuppliesResolutionResult
} from './SuppliesEconomy.ts';

export type RoundPhase =
    | 'planning'
    | 'end-turn-requested'
    | 'waiting-for-movement-step'
    | 'resolving'
    | 'opponent'
    | 'beginning-next-round';

export interface RoundResolutionResult {
    readonly resolvedRound: number;
    readonly nextRound: number;
    readonly suppliesEarned: number;
    readonly suppliesBalance: number;
    readonly producingSettlements: number;
    readonly economy: SuppliesResolutionResult;
}

export type EndTurnOutcome =
    | {
        readonly status: 'resolved';
        readonly resolution: RoundResolutionResult;
    }
    | {
        readonly status: 'waiting-for-step';
        readonly round: number;
    }
    | {
        readonly status: 'ignored';
        readonly reason: 'waiting-for-step' | 'resolving';
        readonly round: number;
    };

export interface RoundLifecycleDelegate {
    hasInFlightMovementStep(): boolean;
    requestMovementEndTurn(): ArmyTurnRequest;
    resolveRoundEconomy(round: number): SuppliesResolutionResult;
}

export interface RoundLifecycleOptions {
    initialRound?: number;
    onPhaseChange?: (phase: RoundPhase, round: number) => void;
    runOpponentTurn?: () => void;
}

/**
 * Explicit local round-resolution state machine. Coordinates movement-step
 * waiting, single round resolution, economy settlement, and round advancement
 * without Phaser dependencies.
 */
export class RoundLifecycle {
    private readonly initialRound: number;
    private readonly delegate: RoundLifecycleDelegate;
    private readonly onPhaseChange?: (phase: RoundPhase, round: number) => void;
    private readonly runOpponentTurn?: () => void;
    private _round: number;
    private _phase: RoundPhase = 'planning';
    private _lastResolution: RoundResolutionResult | null = null;

    constructor(
        delegate: RoundLifecycleDelegate,
        options: RoundLifecycleOptions = {}
    ) {
        const initialRound = options.initialRound ?? 1;

        if (!Number.isInteger(initialRound) || initialRound < 1) {
            throw new Error(`Invalid initial round: ${initialRound}`);
        }

        this.delegate = delegate;
        this.initialRound = initialRound;
        this._round = initialRound;
        this.onPhaseChange = options.onPhaseChange;
        this.runOpponentTurn = options.runOpponentTurn;
    }

    get round(): number {
        return this._round;
    }

    get phase(): RoundPhase {
        return this._phase;
    }

    get lastResolution(): RoundResolutionResult | null {
        return this._lastResolution;
    }

    requestEndTurn(): EndTurnOutcome {
        if (this._phase !== 'planning') {
            return {
                status: 'ignored',
                reason: this._phase === 'waiting-for-movement-step'
                    ? 'waiting-for-step'
                    : 'resolving',
                round: this._round
            };
        }

        this.setPhase('end-turn-requested');

        if (this.delegate.hasInFlightMovementStep()) {
            this.delegate.requestMovementEndTurn();
            this.setPhase('waiting-for-movement-step');

            return {
                status: 'waiting-for-step',
                round: this._round
            };
        }

        const resolution = this.executeResolution(true);

        return {
            status: 'resolved',
            resolution
        };
    }

    /**
     * Completes a queued round resolution after an in-flight movement step has
     * committed and replenished movement.
     */
    completeQueuedMovementStep(
        turnReplenished: boolean
    ): RoundResolutionResult | null {
        if (this._phase !== 'waiting-for-movement-step' || !turnReplenished) {
            return null;
        }

        return this.executeResolution(false);
    }

    /**
     * Aborts a queued wait if the in-flight movement animation was interrupted
     * before the step committed.
     */
    cancelPendingEndTurn(): boolean {
        if (this._phase !== 'waiting-for-movement-step') {
            return false;
        }

        this.setPhase('planning');
        return true;
    }

    reset(): void {
        this._round = this.initialRound;
        this._lastResolution = null;
        this.setPhase('planning');
    }

    private executeResolution(
        replenishMovement: boolean
    ): RoundResolutionResult {
        this.setPhase('resolving');

        const resolvedRound = this._round;
        const economy = this.delegate.resolveRoundEconomy(resolvedRound);

        if (replenishMovement) {
            this.delegate.requestMovementEndTurn();
        }

        if (this.runOpponentTurn) {
            this.setPhase('opponent');
            this.runOpponentTurn();
        }

        const nextRound = resolvedRound + 1;
        const resolution: RoundResolutionResult = Object.freeze({
            resolvedRound,
            nextRound,
            suppliesEarned: economy.totalProduced,
            suppliesBalance: economy.newBalance,
            producingSettlements: economy.producingSettlementCount,
            economy
        });

        this._round = nextRound;
        this._lastResolution = resolution;
        this.setPhase('beginning-next-round');
        this.setPhase('planning');

        return resolution;
    }

    private setPhase(phase: RoundPhase): void {
        this._phase = phase;
        this.onPhaseChange?.(phase, this._round);
    }
}

export function createLocalRoundLifecycle<T extends PathfindingTile>(
    movementController: ArmyMovementController<T>,
    settlementControl: SettlementControlRegistry,
    economy: SuppliesEconomy,
    options: RoundLifecycleOptions = {}
): RoundLifecycle {
    return new RoundLifecycle(
        {
            hasInFlightMovementStep: () =>
                movementController.pendingStep !== null,
            requestMovementEndTurn: () => movementController.endTurn(),
            resolveRoundEconomy: (round: number) =>
                economy.resolveRound(
                    round,
                    settlementControl.getOwnershipSnapshot()
                )
        },
        options
    );
}
