import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ArmyComposition, createInitialArmyComposition } from '../src/world/ArmyComposition.ts';
import { ArmyMovementController, createArmy } from '../src/world/ArmyMovement.ts';
import { resolveBattle } from '../src/world/Battle.ts';
import { HexGrid } from '../src/world/HexGrid.ts';
import { RivalScenario, RIVAL_OBJECTIVE } from '../src/world/RivalScenario.ts';
import { createLocalRoundLifecycle } from '../src/world/RoundLifecycle.ts';
import { SettlementControlRegistry } from '../src/world/SettlementControl.ts';
import { SuppliesEconomy } from '../src/world/SuppliesEconomy.ts';
import { WorldGenerator } from '../src/world/WorldGenerator.ts';

const START = { col: 15, row: 11 };
const world = new WorldGenerator('parallax-alpha-002').generate();
const grid = new HexGrid(world.width, world.height, world.tiles);

function setup(start = START) {
    const army = createArmy('player-army-1', start, 4, grid);
    const movement = new ArmyMovementController(army, grid);
    const composition = createInitialArmyComposition(army.id);
    const scenario = new RivalScenario(grid, world.locations, movement, composition);
    const control = new SettlementControlRegistry(world.locations);
    const economy = new SuppliesEconomy(world.locations);
    const phases = [];
    const rounds = createLocalRoundLifecycle(movement, control, economy, {
        onPhaseChange: phase => phases.push(phase),
        runOpponentTurn: () => scenario.takeOpponentTurn()
    });
    return { army, movement, composition, scenario, control, economy, rounds, phases };
}

function marchUntilStopped({ movement, scenario }) {
    let next = scenario.preparePlayerStep();
    while (next.status === 'ready') {
        assert.equal(movement.completeStep(next.step.id).stepResult.status, 'moved');
        next = scenario.preparePlayerStep();
    }
    return next.status;
}

function reachBattle() {
    const match = setup();
    assert.equal(match.movement.requestOrder(RIVAL_OBJECTIVE).status, 'found');
    assert.equal(marchUntilStopped(match), 'insufficient-movement');
    assert.equal(match.rounds.requestEndTurn().status, 'resolved');
    assert.equal(marchUntilStopped(match), 'encounter');
    return match;
}

describe('First battle scenario', () => {
    it('spawns a distinct rival and deterministically moves it one legal step to defend', () => {
        const first = setup();
        const second = setup();
        for (const { scenario, rounds, phases } of [first, second]) {
            const start = { col: 16, row: 7 };
            assert.deepEqual(scenario.rival.position, start);
            assert.equal(scenario.rivalAlive, true);
            assert.equal(scenario.objective.settlementType, 'Hamlet');
            assert.ok(grid.getNeighbors(start).some(tile => tile.col === 16 && tile.row === 8));
            assert.equal(rounds.requestEndTurn().status, 'resolved');
            assert.deepEqual(scenario.rival.position, RIVAL_OBJECTIVE);
            assert.equal(scenario.rival.remainingMovement, 2);
            assert.equal(rounds.round, 2);
            assert.deepEqual(phases, [
                'end-turn-requested', 'resolving', 'opponent', 'beginning-next-round', 'planning'
            ]);
            rounds.requestEndTurn();
            assert.deepEqual(scenario.rival.position, RIVAL_OBJECTIVE);
        }
        assert.deepEqual(first.scenario.rival, second.scenario.rival);
    });

    it('opens an encounter before spending MP or entering a hostile hex', () => {
        const { army, movement, scenario } = reachBattle();
        assert.equal(scenario.phase, 'encounter');
        assert.equal(scenario.encounter.attacker, 'player');
        assert.deepEqual(scenario.encounter.contestedHex, RIVAL_OBJECTIVE);
        assert.equal(scenario.rivalOccupies(RIVAL_OBJECTIVE), true);
        assert.notDeepEqual(army.position, scenario.rival.position);
        assert.equal(army.remainingMovement, 4);
        assert.equal(army.movementOrder, null);
        assert.equal(movement.pendingStep, null);
        assert.equal(scenario.preparePlayerStep().status, 'scenario-paused');
    });

    it('runs the opponent phase once after a queued player step settles', () => {
        const match = setup();
        match.movement.requestOrder(RIVAL_OBJECTIVE);
        const { step } = match.scenario.preparePlayerStep();
        assert.equal(match.rounds.requestEndTurn().status, 'waiting-for-step');
        assert.equal(match.scenario.rivalOccupies(RIVAL_OBJECTIVE), false);
        const completion = match.movement.completeStep(step.id);
        assert.ok(match.rounds.completeQueuedMovementStep(completion.turnReplenished));
        assert.equal(match.rounds.completeQueuedMovementStep(true), null);
        assert.equal(match.scenario.rivalOccupies(RIVAL_OBJECTIVE), true);
        assert.equal(match.phases.filter(phase => phase === 'opponent').length, 1);
        assert.equal(match.rounds.round, 2);
    });

    it('stops the rival before it can enter a player-occupied objective', () => {
        const { army, scenario, rounds } = setup(RIVAL_OBJECTIVE);
        rounds.requestEndTurn();
        assert.equal(scenario.encounter.attacker, 'rival');
        assert.deepEqual(scenario.encounter.contestedHex, army.position);
        assert.deepEqual(scenario.rival.position, { col: 16, row: 7 });
        assert.equal(scenario.rival.remainingMovement, 3);
        assert.equal(scenario.rival.movementOrder, null);
        const battle = scenario.resolveEncounter(scenario.encounter.id, 'guard');
        assert.equal(battle.rivalStance, 'assault');
        assert.equal(battle.result.winner, 'player');
    });

    it('applies casualties once and requires a successful objective claim for victory', () => {
        const match = reachBattle();
        const { scenario, composition, army, movement, control } = match;
        const { id } = scenario.encounter;
        assert.equal(scenario.resolveEncounter(id + 1, 'assault'), null);
        const battle = scenario.resolveEncounter(id, 'maneuver');
        assert.equal(battle.rivalStance, 'guard');
        assert.equal(battle.result.winner, 'player');
        assert.equal(composition.getUnitCount('spear-infantry'), 1);
        assert.equal(scenario.rivalAlive, false);
        assert.equal(scenario.resolveEncounter(id, 'maneuver'), null);
        assert.equal(composition.totalUnits, 2);
        assert.equal(scenario.phase, 'secure-objective');
        assert.equal(scenario.recordClaim(scenario.objective.id), false);
        movement.requestOrder(RIVAL_OBJECTIVE);
        marchUntilStopped(match);
        assert.equal(scenario.recordClaim('wrong-location'), false);
        const claim = control.claim(scenario.objective, {
            position: army.position, animating: false,
            hasPendingStep: false, hasMovementOrder: false
        });
        assert.equal(claim.status, 'claimed');
        assert.equal(scenario.recordClaim(claim.siteId), true);
        assert.equal(scenario.phase, 'victory');
    });

    it('eliminates the losing player and starts a clean same-seed rematch', () => {
        const match = reachBattle();
        const { scenario, composition } = match;
        const result = scenario.resolveEncounter(scenario.encounter.id, 'assault');
        assert.equal(result.result.winner, 'rival');
        assert.equal(composition.totalUnits, 0);
        assert.equal(scenario.phase, 'defeat');
        assert.equal(scenario.preparePlayerStep().status, 'scenario-paused');
        const replay = setup();
        assert.equal(replay.rounds.round, 1);
        assert.equal(replay.scenario.phase, 'march');
        assert.equal(replay.scenario.encounter, null);
        assert.equal(replay.scenario.lastBattle, null);
        assert.deepEqual(replay.army.position, START);
        assert.deepEqual(replay.scenario.rival.position, { col: 16, row: 7 });
        assert.equal(replay.composition.totalUnits, 3);
        assert.equal(replay.economy.getSupplies('player'), 0);
        assert.equal(replay.control.get(replay.scenario.objective.id).controller, null);
    });
});

describe('Local tactical resolver', () => {
    const force = (stance, unitType = 'spear-infantry', quantity = 1) =>
        ({ stance, units: [{ unitType, quantity }] });
    const fight = (player, rival) => resolveBattle({
        encounterId: 1, contestedHex: RIVAL_OBJECTIVE, attacker: 'player', player, rival
    });

    it('uses all three counters and breaks equal strength in favor of the defender', () => {
        for (const [strong, weak] of [
            ['assault', 'maneuver'], ['guard', 'assault'], ['maneuver', 'guard']
        ]) {
            assert.equal(fight(force(strong), force(weak)).winner, 'player');
            assert.equal(fight(force(weak), force(strong)).winner, 'rival');
        }
        assert.equal(fight(force('guard'), force('guard')).winner, 'rival');
    });

    it('changes the result with composition, even with identical stances', () => {
        const defenders = force('maneuver', 'spear-infantry', 2);
        assert.equal(fight(force('maneuver', 'spear-infantry', 2), defenders).winner, 'rival');
        assert.equal(fight(force('maneuver', 'cavalry', 2), defenders).winner, 'player');
        assert.equal(fight(force('assault', 'archer', 2), force('assault')).winner, 'player');
    });

    it('rejects an invalid casualty list atomically', () => {
        const army = new ArmyComposition('test', [{ unitType: 'archer', quantity: 2 }]);
        const before = army.snapshot();
        assert.throws(() => army.applyCasualties([
            { unitType: 'archer', quantity: 1 }, { unitType: 'archer', quantity: 2 }
        ]));
        assert.deepEqual(army.snapshot(), before);
    });
});
