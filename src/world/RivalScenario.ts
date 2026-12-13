import {
    ArmyMovementController, createArmy
} from './ArmyMovement.ts';
import { ArmyComposition, type ArmyUnitCount } from './ArmyComposition.ts';
import { decodeBattleOutcome, resolveBattle, sameUnitCounts, type BattleResult, type BattleStance } from './Battle.ts';
import type { HexCoordinate, HexGrid } from './HexGrid.ts';
import type { PathfindingTile } from './HexPathfinding.ts';
import type { StrategicLocation } from './StrategicLocations.ts';

export const RIVAL_OBJECTIVE = Object.freeze({ col: 16, row: 8 });
export interface RivalScenarioConfig {
    readonly objectiveId: string;
    readonly rivalStart: Readonly<HexCoordinate>;
    readonly rivalMovement: number;
    readonly rivalUnits: readonly ArmyUnitCount[];
}

export const M7_SCENARIO: RivalScenarioConfig = Object.freeze({
    objectiveId: 'settlement-16-8',
    rivalStart: Object.freeze({ col: 16, row: 7 }),
    rivalMovement: 3,
    rivalUnits: Object.freeze([
        { unitType: 'spear-infantry', quantity: 2 } as const,
        { unitType: 'archer', quantity: 1 } as const
    ])
});

export interface Encounter {
    readonly id: number;
    readonly contestedHex: Readonly<HexCoordinate>;
    readonly attacker: 'player' | 'rival';
    readonly playerUnits: readonly ArmyUnitCount[];
    readonly rivalUnits: readonly ArmyUnitCount[];
}

type ScenarioPhase = 'march' | 'encounter' | 'secure-objective' | 'victory' | 'defeat';

export interface EncounterResolution {
    readonly result: BattleResult;
    readonly playerStance?: BattleStance;
    readonly rivalStance?: BattleStance;
}

/** One fixed scenario on the existing campaign seed. */
export class RivalScenario<T extends PathfindingTile> {
    readonly objective: StrategicLocation;
    readonly rival;
    private readonly rivalMovement: ArmyMovementController<T>;
    private readonly rivalComposition: ArmyComposition;
    private readonly playerMovement: ArmyMovementController<T>;
    private readonly playerComposition: ArmyComposition;
    private encounterState: Encounter | null = null;
    private resolution: EncounterResolution | null = null;
    private objectiveSecured = false;
    readonly expedition: number;

    constructor(
        grid: HexGrid<T>,
        locations: readonly StrategicLocation[],
        playerMovement: ArmyMovementController<T>,
        playerComposition: ArmyComposition,
        config: RivalScenarioConfig = M7_SCENARIO,
        expedition = 1
    ) {
        const objective = locations.find(site => site.id === config.objectiveId);
        if (!objective || !grid.get(objective.col, objective.row)?.traversable) {
            throw new Error('The first battle scenario requires its contested settlement.');
        }
        this.expedition = expedition;
        this.objective = objective;
        this.playerMovement = playerMovement;
        this.playerComposition = playerComposition;
        this.rival = createArmy(`rival-army-${expedition}`, config.rivalStart, config.rivalMovement, grid);
        if (sameHex(this.rival.position, playerMovement.army.position)) {
            throw new Error('The rival and player must have distinct starting hexes.');
        }
        this.rivalMovement = new ArmyMovementController(this.rival, grid);
        this.rivalComposition = new ArmyComposition(this.rival.id, config.rivalUnits);
    }

    get phase(): ScenarioPhase {
        if (this.objectiveSecured) return 'victory';
        if (this.resolution) {
            return this.resolution.result.winner === 'player'
                ? 'secure-objective' : 'defeat';
        }
        return this.encounterState ? 'encounter' : 'march';
    }

    get encounter(): Encounter | null { return this.encounterState; }
    get lastBattle(): EncounterResolution | null { return this.resolution; }
    get rivalAlive(): boolean { return this.rivalComposition.totalUnits > 0; }
    get rivalUnits(): readonly ArmyUnitCount[] { return this.rivalComposition.getUnits(); }

    rivalOccupies(hex: HexCoordinate): boolean {
        return this.rivalAlive && sameHex(hex, this.rival.position);
    }

    preparePlayerStep() {
        const phase = this.phase;
        if (phase !== 'march' && phase !== 'secure-objective') {
            return { status: 'scenario-paused' } as const;
        }
        const preparation = this.playerMovement.prepareNextStep();
        if (preparation.status === 'ready' && this.rivalOccupies(preparation.step.destination)) {
            this.openEncounter('player', preparation.step.destination);
            return { status: 'encounter' } as const;
        }
        return preparation;
    }

    takeOpponentTurn(): void {
        if (this.phase !== 'march' || sameHex(this.rival.position, this.objective)) {
            return;
        }
        this.rivalMovement.endTurn();
        if (this.rivalMovement.requestOrder(this.objective).status !== 'found') {
            return;
        }

        while (this.rival.movementOrder) {
            const preparation = this.rivalMovement.prepareNextStep();
            if (preparation.status !== 'ready') {
                return;
            }
            const { step } = preparation;
            if (sameHex(step.destination, this.playerMovement.army.position)) {
                this.openEncounter('rival', step.destination);
                return;
            }
            if (this.rivalMovement.completeStep(step.id).stepResult?.status !== 'moved') {
                return;
            }
        }
    }

    resolveEncounter(id: number, playerStance: BattleStance, beforeApply?: (result: BattleResult) => void): EncounterResolution | null {
        const encounter = this.encounterState;
        if (this.phase !== 'encounter' || encounter?.id !== id) {
            return null;
        }
        const rivalStance = encounter.attacker === 'rival' ? 'assault' : 'guard';
        const result = resolveBattle({
            encounterId: id,
            contestedHex: encounter.contestedHex,
            attacker: encounter.attacker,
            player: { stance: playerStance, units: encounter.playerUnits },
            rival: { stance: rivalStance, units: encounter.rivalUnits }
        });
        return this.applyEncounterResult(result, { playerStance, rivalStance }, () => beforeApply?.(result));
    }

    applyEncounterResult(
        result: BattleResult,
        stances?: { playerStance: BattleStance; rivalStance: BattleStance },
        beforeApply?: () => void
    ): EncounterResolution | null {
        const encounter = this.encounterState;
        if (!encounter || result?.encounterId !== encounter.id) return null;
        if ((result.winner !== 'player' && result.winner !== 'rival') ||
            !sameUnitCounts(encounter.playerUnits, this.playerComposition.getUnits()) ||
            !sameUnitCounts(encounter.rivalUnits, this.rivalComposition.getUnits())) {
            throw new Error('Battle does not match the frozen encounter.');
        }
        const playerWon = result.winner === 'player';
        const winnerLosses = playerWon ? result.playerLosses : result.rivalLosses;
        if (!Array.isArray(winnerLosses) || winnerLosses.length > 1) throw new Error('Invalid winner casualties.');
        const canonical = decodeBattleOutcome(encounter.id, Number(playerWon) + 2 * winnerLosses.length,
            encounter.playerUnits, encounter.rivalUnits);
        if (!sameUnitCounts(canonical.playerLosses, result.playerLosses) ||
            !sameUnitCounts(canonical.rivalLosses, result.rivalLosses)) throw new Error('Invalid battle casualties.');

        // Both casualty lists have been validated before either army or the save changes.
        beforeApply?.();
        this.playerComposition.applyCasualties(canonical.playerLosses);
        this.rivalComposition.applyCasualties(canonical.rivalLosses);
        this.resolution = { result: canonical, ...stances };
        this.encounterState = null;
        return this.resolution;
    }

    recordClaim(siteId: string): boolean {
        if (this.phase !== 'secure-objective' || this.objective.id !== siteId ||
            !sameHex(this.playerMovement.army.position, this.objective)) {
            return false;
        }
        this.objectiveSecured = true;
        return true;
    }

    private openEncounter(attacker: Encounter['attacker'], hex: HexCoordinate): void {
        this.playerMovement.reset();
        this.rivalMovement.reset();
        this.encounterState = Object.freeze({
            id: this.expedition, // One decisive battle per expedition.
            contestedHex: Object.freeze({ ...hex }),
            attacker,
            playerUnits: this.playerComposition.getUnits(),
            rivalUnits: this.rivalComposition.getUnits()
        });
    }
}

function sameHex(first: HexCoordinate, second: HexCoordinate): boolean {
    return first.col === second.col && first.row === second.row;
}
