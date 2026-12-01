import type { ArmyMovementController } from '../../world/ArmyMovement.ts';
import { decodeBattleOutcome, sameUnitCounts } from '../../world/Battle.ts';
import { BROKEN_ROAD_CHARTER } from '../../world/CharterChapter.ts';
import type { PathfindingTile } from '../../world/HexPathfinding.ts';
import type { RivalScenario } from '../../world/RivalScenario.ts';
import type { RoundLifecycle } from '../../world/RoundLifecycle.ts';
import type { VerifiedReplay } from './SepoliaReplay.ts';
import historical from './charter-battle.json' with { type: 'json' };

export const REPLAY_QUERY = 'sepolia';
export const REPLAY_SAVE_KEY = 'parallax.broken-road-charter.sepolia-replay.v1';

/** Rebuild the isolated replay's encounter using the same movement and round rules as the campaign. */
export function prepareCharterReplay<T extends PathfindingTile>(
    scenario: RivalScenario<T>, movement: ArmyMovementController<T>, rounds: RoundLifecycle,
    onProgress: () => void
) {
    const target = scenario.objective;
    if (movement.requestOrder(target).status !== 'found') throw new Error('Historical route is unavailable.');
    // This fixture starts a few steps from Charter Post. Bound recovery if the world changes.
    for (let i = 0; i < BROKEN_ROAD_CHARTER.world.width * BROKEN_ROAD_CHARTER.world.height; i++) {
        const preparation = scenario.preparePlayerStep();
        if (preparation.status === 'encounter') return;
        if (preparation.status === 'ready') {
            if (movement.completeStep(preparation.step.id).stepResult?.status !== 'moved') break;
        } else if (preparation.status === 'insufficient-movement') {
            if (rounds.requestEndTurn().status !== 'resolved' || !movement.army.movementOrder) break;
        } else {
            break;
        }
        onProgress();
    }
    throw new Error('Historical encounter could not be reconstructed.');
}

const startingRoster = [{ unitType: 'spear-infantry', quantity: 2 }, { unitType: 'archer', quantity: 1 }] as const;

export function applyCharterReplay<T extends PathfindingTile>(
    scenario: RivalScenario<T>, movement: ArmyMovementController<T>, rounds: RoundLifecycle,
    verification: VerifiedReplay, storage: Pick<Storage, 'getItem' | 'setItem'>
) {
    const encounter = scenario.encounter;
    if (!encounter) return null;
    if (encounter.attacker !== 'player' || rounds.round !== 2 ||
        encounter.contestedHex.col !== scenario.objective.col || encounter.contestedHex.row !== scenario.objective.row ||
        !sameUnitCounts(startingRoster, encounter.playerUnits) || !sameUnitCounts(startingRoster, encounter.rivalUnits)) {
        throw new Error('The campaign checkpoint differs from the historical encounter.');
    }
    if (verification.status !== 'verified' || verification.outcome !== 3 ||
        !/^[1-9]\d*$/.test(verification.finalizationBlock) ||
        !/^0x[0-9a-f]{64}$/i.test(verification.finalizationBlockHash)) {
        throw new Error('Invalid historical result.');
    }
    const result = decodeBattleOutcome(encounter.id, verification.outcome, encounter.playerUnits, encounter.rivalUnits);
    const saved = JSON.stringify({
        checkpoint: {
            chapter: BROKEN_ROAD_CHARTER.id, chapterVersion: BROKEN_ROAD_CHARTER.version,
            seed: BROKEN_ROAD_CHARTER.world.seed, round: rounds.round, encounter,
            playerPosition: movement.army.position, playerMovement: movement.army.remainingMovement,
            rivalPosition: scenario.rival.position, rivalMovement: scenario.rival.remainingMovement
        },
        applied: {
            chainId: historical.chainId, registry: historical.registry, rulesVersion: historical.rulesVersion,
            runId: historical.run.runId, encounterId: historical.run.encounterId, child: historical.run.child,
            transactionHash: historical.run.finalizationHash, outcome: verification.outcome,
            block: verification.finalizationBlock, blockHash: verification.finalizationBlockHash.toLowerCase()
        }
    });
    return scenario.applyEncounterResult(result, undefined, () => {
        const previous = storage.getItem(REPLAY_SAVE_KEY);
        if (previous !== null && previous !== saved) throw new Error('The saved replay checkpoint differs from the verified result.');
        if (previous === null) storage.setItem(REPLAY_SAVE_KEY, saved);
    });
}
