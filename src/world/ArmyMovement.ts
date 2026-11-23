import type { HexCoordinate, HexGrid } from './HexGrid.ts';
import {
    findHexPath,
    type HexPathResult,
    type PathfindingTile
} from './HexPathfinding.ts';

export interface ArmyMovementOrder {
    destination: HexCoordinate;
    remainingRoute: HexCoordinate[];
}

export interface Army {
    readonly id: string;
    position: HexCoordinate;
    readonly movementAllowance: number;
    remainingMovement: number;
    movementOrder: ArmyMovementOrder | null;
}

export type ArmyStepResult<T extends PathfindingTile> =
    | {
        status: 'moved';
        tile: T;
        movementCost: number;
        orderComplete: boolean;
    }
    | {
        status: 'insufficient-movement';
        requiredMovement: number;
        remainingMovement: number;
    }
    | {
        status: 'no-order' | 'blocked';
    };

export interface PreparedArmyStep<T extends PathfindingTile> {
    readonly id: number;
    readonly from: HexCoordinate;
    readonly destination: HexCoordinate;
    readonly tile: T;
    readonly movementCost: number;
}

export type ArmyStepPreparation<T extends PathfindingTile> =
    | { status: 'ready'; step: PreparedArmyStep<T> }
    | Exclude<ArmyStepResult<T>, { status: 'moved' }>;

export type ArmyOrderRequest<T extends PathfindingTile> =
    | { status: 'queued' }
    | HexPathResult<T>;

export type ArmyTurnRequest = 'queued' | 'already-queued' | 'replenished';

export interface ArmyStepCompletion<T extends PathfindingTile> {
    status: 'completed' | 'stale';
    stepResult?: ArmyStepResult<T>;
    replacementResult?: HexPathResult<T>;
    turnReplenished: boolean;
}

export function createArmy<T extends PathfindingTile>(
    id: string,
    start: HexCoordinate,
    movementAllowance: number,
    grid: HexGrid<T>
): Army {
    if (!id.trim()) {
        throw new Error('Army identifier must not be empty.');
    }

    if (!Number.isFinite(movementAllowance) || movementAllowance <= 0) {
        throw new Error('Army movement allowance must be a positive number.');
    }

    const startTile = grid.get(start.col, start.row);

    if (!startTile) {
        throw new Error(
            `Army start coordinate is outside the grid: ${start.col}, ${start.row}.`
        );
    }

    const startCheck = findHexPath(grid, start, start);

    if (startCheck.status !== 'found') {
        throw new Error('Army start tile must be traversable.');
    }

    return {
        id,
        position: { col: startTile.col, row: startTile.row },
        movementAllowance,
        remainingMovement: movementAllowance,
        movementOrder: null
    };
}

export function issueArmyMovementOrder<T extends PathfindingTile>(
    army: Army,
    destination: HexCoordinate,
    grid: HexGrid<T>
): HexPathResult<T> {
    const path = findHexPath(grid, army.position, destination);

    if (path.status !== 'found') {
        return path;
    }

    const remainingRoute = path.route.slice(1).map(tile => ({
        col: tile.col,
        row: tile.row
    }));

    army.movementOrder = remainingRoute.length === 0
        ? null
        : {
            destination: {
                col: path.route[path.route.length - 1].col,
                row: path.route[path.route.length - 1].row
            },
            remainingRoute
        };

    return path;
}

export function advanceArmyOneStep<T extends PathfindingTile>(
    army: Army,
    grid: HexGrid<T>
): ArmyStepResult<T> {
    const preparation = prepareArmyStep(army, grid, 0);

    return preparation.status === 'ready'
        ? commitArmyStep(army, preparation.step, grid)
        : preparation;
}

export function prepareArmyStep<T extends PathfindingTile>(
    army: Army,
    grid: HexGrid<T>,
    stepId: number
): ArmyStepPreparation<T> {
    const order = army.movementOrder;

    if (!order || order.remainingRoute.length === 0) {
        army.movementOrder = null;
        return { status: 'no-order' };
    }

    const currentTile = grid.get(army.position.col, army.position.row);
    const nextCoordinate = order.remainingRoute[0];
    const nextTile = grid.get(nextCoordinate.col, nextCoordinate.row);

    if (
        !currentTile ||
        !isTraversable(currentTile) ||
        !nextTile ||
        !isTraversable(nextTile) ||
        !grid.getNeighbors(currentTile).includes(nextTile)
    ) {
        army.movementOrder = null;
        return { status: 'blocked' };
    }

    if (!canAfford(army.remainingMovement, nextTile.movementCost)) {
        return {
            status: 'insufficient-movement',
            requiredMovement: nextTile.movementCost,
            remainingMovement: army.remainingMovement
        };
    }

    return {
        status: 'ready',
        step: {
            id: stepId,
            from: { ...army.position },
            destination: { col: nextTile.col, row: nextTile.row },
            tile: nextTile,
            movementCost: nextTile.movementCost
        }
    };
}

export function commitArmyStep<T extends PathfindingTile>(
    army: Army,
    step: PreparedArmyStep<T>,
    grid: HexGrid<T>
): ArmyStepResult<T> {
    const currentTile = grid.get(army.position.col, army.position.row);
    const nextTile = grid.get(step.destination.col, step.destination.row);

    if (
        army.position.col !== step.from.col ||
        army.position.row !== step.from.row ||
        !currentTile ||
        !isTraversable(currentTile) ||
        !nextTile ||
        !isTraversable(nextTile) ||
        !grid.getNeighbors(currentTile).includes(nextTile)
    ) {
        army.movementOrder = null;
        return { status: 'blocked' };
    }

    const movementCost = nextTile.movementCost;

    if (!canAfford(army.remainingMovement, movementCost)) {
        return {
            status: 'insufficient-movement',
            requiredMovement: movementCost,
            remainingMovement: army.remainingMovement
        };
    }

    const remainingMovement = army.remainingMovement - movementCost;
    const tolerance = movementTolerance(
        army.remainingMovement,
        movementCost
    );
    army.remainingMovement = remainingMovement < 0 &&
        Math.abs(remainingMovement) <= tolerance
        ? 0
        : Math.max(0, remainingMovement);
    army.position = { col: nextTile.col, row: nextTile.row };

    const order = army.movementOrder;
    if (
        order &&
        order.remainingRoute[0]?.col === step.destination.col &&
        order.remainingRoute[0]?.row === step.destination.row
    ) {
        order.remainingRoute.shift();
    }

    const orderComplete = !army.movementOrder ||
        army.movementOrder.remainingRoute.length === 0;

    if (orderComplete) {
        army.movementOrder = null;
    }

    return {
        status: 'moved',
        tile: nextTile,
        movementCost,
        orderComplete
    };
}

export class ArmyMovementController<T extends PathfindingTile> {
    readonly army: Army;
    private readonly grid: HexGrid<T>;
    private nextStepId = 1;
    private preparedStep: PreparedArmyStep<T> | null = null;
    private replacementDestination: HexCoordinate | null = null;
    private endTurnQueued = false;

    constructor(
        army: Army,
        grid: HexGrid<T>
    ) {
        this.army = army;
        this.grid = grid;
    }

    get pendingStep(): PreparedArmyStep<T> | null {
        return this.preparedStep;
    }

    requestOrder(destination: HexCoordinate): ArmyOrderRequest<T> {
        if (this.preparedStep) {
            cancelArmyMovementOrder(this.army);
            this.replacementDestination = { ...destination };
            return { status: 'queued' };
        }

        return issueArmyMovementOrder(this.army, destination, this.grid);
    }

    cancelOrder(): void {
        cancelArmyMovementOrder(this.army);
        this.replacementDestination = null;
    }

    endTurn(): ArmyTurnRequest {
        if (this.preparedStep) {
            if (this.endTurnQueued) {
                return 'already-queued';
            }

            this.endTurnQueued = true;
            return 'queued';
        }

        replenishArmyMovement(this.army);
        return 'replenished';
    }

    prepareNextStep(): ArmyStepPreparation<T> | { status: 'busy' } {
        if (this.preparedStep) {
            return { status: 'busy' };
        }

        const preparation = prepareArmyStep(
            this.army,
            this.grid,
            this.nextStepId
        );

        if (preparation.status === 'ready') {
            this.nextStepId++;
            this.preparedStep = preparation.step;
        }

        return preparation;
    }

    completeStep(stepId: number): ArmyStepCompletion<T> {
        const step = this.preparedStep;

        if (!step || step.id !== stepId) {
            return {
                status: 'stale',
                turnReplenished: false
            };
        }

        this.preparedStep = null;
        const stepResult = commitArmyStep(this.army, step, this.grid);
        let replacementResult: HexPathResult<T> | undefined;

        if (this.replacementDestination) {
            const destination = this.replacementDestination;
            this.replacementDestination = null;
            replacementResult = issueArmyMovementOrder(
                this.army,
                destination,
                this.grid
            );
        }

        const turnReplenished = this.endTurnQueued;

        if (turnReplenished) {
            replenishArmyMovement(this.army);
            this.endTurnQueued = false;
        }

        return {
            status: 'completed',
            stepResult,
            replacementResult,
            turnReplenished
        };
    }

    reset(): void {
        this.preparedStep = null;
        this.replacementDestination = null;
        this.endTurnQueued = false;
        cancelArmyMovementOrder(this.army);
        this.nextStepId++;
    }
}

export function cancelArmyMovementOrder(army: Army): void {
    army.movementOrder = null;
}

export function replenishArmyMovement(army: Army): void {
    army.remainingMovement = army.movementAllowance;
}

function isTraversable<T extends PathfindingTile>(
    tile: T
): tile is T & { movementCost: number } {
    return tile.traversable &&
        tile.movementCost !== null &&
        Number.isFinite(tile.movementCost) &&
        tile.movementCost >= 0;
}

function canAfford(remainingMovement: number, movementCost: number): boolean {
    return movementCost <= remainingMovement +
        movementTolerance(remainingMovement, movementCost);
}

function movementTolerance(
    remainingMovement: number,
    movementCost: number
): number {
    return Number.EPSILON *
        Math.max(Math.abs(remainingMovement), Math.abs(movementCost)) * 8;
}
