import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    BROKEN_ROAD_CHARTER, CAMPAIGN_FACTIONS, bindCharterChapter, nameSettlements
} from '../src/world/CharterChapter.ts';
import { CharterSession } from '../src/world/CharterSession.ts';
import { createInitialArmyComposition } from '../src/world/ArmyComposition.ts';
import { ArmyMovementController, createArmy } from '../src/world/ArmyMovement.ts';
import { HexGrid } from '../src/world/HexGrid.ts';
import { recruitUnits } from '../src/world/Recruitment.ts';
import { RivalScenario } from '../src/world/RivalScenario.ts';
import { createLocalRoundLifecycle } from '../src/world/RoundLifecycle.ts';
import { SettlementControlRegistry } from '../src/world/SettlementControl.ts';
import { SuppliesEconomy } from '../src/world/SuppliesEconomy.ts';
import { PlayerVisibility } from '../src/world/Visibility.ts';
import { WorldGenerator } from '../src/world/WorldGenerator.ts';

const { world: spec } = BROKEN_ROAD_CHARTER;
const world = new WorldGenerator(spec.seed).generate(spec.width, spec.height);
const bound = bindCharterChapter(world);
const grid = new HexGrid(world.width, world.height, world.tiles);

function setup() {
    const session = new CharterSession(bound);
    const control = new SettlementControlRegistry(world.locations);
    const economy = new SuppliesEconomy(world.locations);
    const army = createArmy('player-army-1', bound.chapter.playerStart, bound.chapter.playerMovement, grid);
    const composition = createInitialArmyComposition(army.id);
    const movement = new ArmyMovementController(army, grid);
    const scenario = new RivalScenario(grid, world.locations, movement, composition, bound.chapter.scenario);
    const rounds = createLocalRoundLifecycle(movement, control, economy, {
        runOpponentTurn: () => scenario.takeOpponentTurn()
    });
    const visibility = new PlayerVisibility('player', { width: world.width, height: world.height });
    return { session, control, economy, army, composition, movement, scenario, rounds, visibility };
}

function march(match, target) {
    assert.equal(match.movement.requestOrder(target).status, 'found');
    for (let i = 0; i < world.tiles.length; i++) {
        const next = match.scenario.preparePlayerStep();
        if (next.status === 'encounter' || next.status === 'no-order') return next.status;
        if (next.status === 'insufficient-movement') {
            assert.equal(match.rounds.requestEndTurn().status, 'resolved');
        } else {
            assert.equal(next.status, 'ready');
            assert.equal(match.movement.completeStep(next.step.id).stepResult.status, 'moved');
        }
    }
    assert.fail('March did not finish.');
}

function claim(match, site) {
    const result = match.control.claim(site, {
        position: match.army.position, animating: false,
        hasPendingStep: false, hasMovementOrder: false
    });
    assert.equal(result.status, 'claimed');
    match.session.recordClaim(result, match.rounds.round);
    return match.scenario.recordClaim(result.siteId);
}

function fight(match, stance) {
    const result = match.scenario.resolveEncounter(match.scenario.encounter.id, stance).result;
    match.session.recordBattle(result, match.rounds.round);
    return result;
}

describe('The Broken Road Charter definition', () => {
    it('binds authored references, stable IDs, and legacy faction roles', () => {
        assert.equal(bound.chapter.id, 'broken-road-charter');
        assert.equal(bound.chapter.version, 1);
        assert.equal(bound.objective.id, 'settlement-16-8');
        assert.equal(bound.preparation.id, 'settlement-12-14');
        assert.equal(bound.identities.get(bound.objective.id).name, 'Charter Post');
        assert.equal(bound.identities.get(bound.preparation.id).name, 'Tallywood');
        assert.deepEqual(CAMPAIGN_FACTIONS, { player: 'vale-compact', eastern: 'high-ward' });
    });

    it('rejects missing references, other worlds, invalid starts and broken routes', () => {
        const chapter = BROKEN_ROAD_CHARTER;
        assert.throws(() => bindCharterChapter({ ...world, seed: 'other-seed' }), /authored world/);
        assert.throws(() => bindCharterChapter({
            ...world, locations: world.locations.filter(site => site.id !== bound.preparation.id)
        }), /Missing chapter settlement/);
        assert.throws(() => bindCharterChapter(world, {
            ...chapter, reports: [{ ...chapter.reports[0], siteId: 'missing' }]
        }), /Missing chapter settlement/);
        assert.throws(() => bindCharterChapter(world, {
            ...chapter, scenario: { ...chapter.scenario, rivalStart: chapter.playerStart }
        }), /Conflicting/);
        assert.throws(() => bindCharterChapter(world, {
            ...chapter, scenario: { ...chapter.scenario, rivalStart: { col: -1, row: 0 } }
        }), /Invalid chapter route/);
        assert.throws(() => bindCharterChapter(world, { ...chapter, playerMovement: 0.5 }), /Invalid chapter route/);
        assert.throws(() => bindCharterChapter({
            ...world, locations: world.locations.map(site => site.id === bound.preparation.id
                ? { ...site, settlementType: 'Town' } : site)
        }), /Invalid objective or preparation/);
    });

    it('generates the same unique names regardless of input order and reserves authored names', () => {
        const first = nameSettlements(world.locations);
        const second = nameSettlements([...world.locations].reverse());
        const names = [...first.values()].map(identity => identity.name);
        assert.deepEqual(first, second);
        assert.equal(new Set(names).size, world.locations.length);
        assert.ok(names.some(name => / 2$/.test(name)));
        assert.equal(first.get(bound.preparation.id).name, 'Tallywood');
    });
});

describe('Charter political knowledge', () => {
    it('keeps public orders separate from sight, reports, control and coordinates', () => {
        const { session } = setup();
        const briefing = session.briefing();
        assert.match(briefing.orders, /Charter Post/);
        assert.equal(briefing.sponsor.name, 'Vale Compact');
        assert.equal(briefing.rival.name, 'High Ward');
        assert.doesNotMatch(JSON.stringify(briefing), /settlement-16-8|"col"|"row"|"controller"/);
        assert.equal(session.siteKnowledge(bound.objective.id, 'unknown'), null);
        assert.deepEqual(session.reports(), []);
    });

    it('separates affiliations, multiple claims, occupants, and actual control', () => {
        const { session, control, economy, visibility } = setup();
        visibility.applyObservation([bound.objective]);
        session.observe(1, visibility, world.locations, grid,
            id => control.get(id).controller, () => ['high-ward']);
        const intel = session.siteKnowledge(bound.objective.id, 'visible');
        assert.deepEqual(intel.observation.position, { col: 16, row: 8 });
        assert.equal(intel.identity.affiliation, 'charter-council');
        assert.deepEqual(intel.identity.claims, ['vale-compact', 'high-ward']);
        assert.equal(intel.observation.controller, null);
        assert.deepEqual(intel.observation.occupants, ['high-ward']);
        assert.equal(economy.resolveRound(1, control.getOwnershipSnapshot()).totalProduced, 0);
        assert.equal(intel.observation.approaches, 0);
        assert.equal(intel.observation.riverAccess, false);
        assert.equal(intel.observation.passAccess, false);

        const neighbor = grid.getNeighbors(bound.objective).find(tile => tile.traversable);
        visibility.applyObservation([bound.objective, neighbor]);
        session.observe(1, visibility, world.locations, grid, () => null, () => []);
        assert.equal(session.siteKnowledge(bound.objective.id, 'visible').observation.approaches, 1);
    });

    it('remembers only observations and ignores unseen controller and garrison changes', () => {
        const { session, visibility } = setup();
        visibility.applyObservation([bound.objective]);
        session.observe(2, visibility, world.locations, grid, () => 'eastern', () => ['high-ward']);
        visibility.applyObservation([]);
        const before = session.siteKnowledge(bound.objective.id, 'discovered');
        session.observe(3, visibility, world.locations, grid,
            () => assert.fail('Hidden controller was queried'),
            () => assert.fail('Hidden occupants were queried'));
        assert.deepEqual(session.siteKnowledge(bound.objective.id, 'discovered'), before);
        assert.equal(before.current, false);
        assert.equal(before.observation.controller, 'high-ward');
        assert.equal(before.observation.round, 2);
        assert.equal(before.observation.source, 'Army I observation');

        visibility.applyObservation([bound.objective]);
        session.observe(4, visibility, world.locations, grid, () => 'player', () => []);
        assert.equal(session.siteKnowledge(bound.objective.id, 'visible').observation.controller, 'vale-compact');
        assert.equal(session.siteKnowledge(bound.objective.id, 'visible').observation.round, 4);
    });

    it('unlocks attributed reports through site observation without applying their claims', () => {
        const { session, visibility } = setup();
        visibility.applyObservation([bound.preparation]);
        session.observe(2, visibility, world.locations, grid, () => null, () => []);
        assert.deepEqual(session.reports().map(report => report.source), ['vale-compact']);
        visibility.applyObservation([bound.objective]);
        session.observe(3, visibility, world.locations, grid, () => null, () => ['high-ward']);
        assert.deepEqual(session.reports().map(report => report.source), ['vale-compact', 'high-ward']);
        assert.ok(session.reports().every(report => !('siteId' in report)));
        assert.equal(session.siteKnowledge(bound.objective.id, 'visible').observation.controller, null);
    });
});

describe('Charter campaign routes and outcomes', () => {
    it('reaches the direct encounter in round two and records victory only after the claim', () => {
        const match = setup();
        assert.equal(march(match, bound.objective), 'encounter');
        assert.equal(match.rounds.round, 2);
        assert.equal(fight(match, 'maneuver').winner, 'player');
        assert.equal(match.control.get(bound.objective.id).controller, null);
        assert.equal(match.session.outcome().state, 'secure-objective');
        assert.deepEqual(match.session.history().map(event => event.kind), ['battle']);
        assert.equal(march(match, bound.objective), 'no-order');
        assert.equal(claim(match, bound.objective), true);
        assert.equal(match.scenario.phase, 'victory');
        assert.equal(match.session.outcome().state, 'completed');
        assert.deepEqual(match.session.history().map(event => event.kind), ['battle', 'objective-claimed']);
    });

    it('supports a recruitment detour that can turn Guard into a winning tactic', () => {
        const match = setup();
        assert.equal(march(match, bound.preparation), 'no-order');
        assert.equal(claim(match, bound.preparation), false);
        match.rounds.requestEndTurn();
        match.rounds.requestEndTurn();
        const result = recruitUnits({
            site: bound.preparation, controller: match.control.get(bound.preparation.id).controller,
            army: {
                armyId: match.army.id, position: match.army.position, animating: false,
                hasPendingStep: false, hasMovementOrder: false
            },
            composition: match.composition, economy: match.economy,
            unitType: 'spear-infantry', quantity: 1
        });
        assert.equal(result.status, 'recruited');
        match.session.recordRecruitment(bound.preparation.id, result.unitType, match.rounds.round);
        assert.equal(march(match, bound.objective), 'encounter');
        assert.equal(fight(match, 'guard').winner, 'player');
        assert.equal(march(match, bound.objective), 'no-order');
        assert.equal(claim(match, bound.objective), true);
        assert.equal(match.session.outcome().preparationRecruits, 1);
        assert.equal(match.session.outcome().state, 'completed');
    });

    it('records defeat and starts rematch with fresh control, observations and events', () => {
        const match = setup();
        match.visibility.applyObservation([bound.objective]);
        match.session.observe(1, match.visibility, world.locations, grid, () => null, () => []);
        march(match, bound.objective);
        const loss = fight(match, 'assault');
        match.session.recordBattle(loss, match.rounds.round);
        assert.equal(match.session.history().length, 1);
        assert.equal(match.session.outcome().state, 'defeated');
        assert.equal(match.scenario.phase, 'defeat');
        const replay = setup();
        assert.deepEqual(replay.session.briefing(), match.session.briefing());
        assert.deepEqual(replay.session.history(), []);
        assert.deepEqual(replay.session.reports(), []);
        assert.equal(replay.session.siteKnowledge(bound.objective.id, 'visible'), null);
        assert.equal(replay.rounds.round, 1);
        assert.equal(replay.control.get(bound.objective.id).controller, null);
        assert.equal(replay.scenario.lastBattle, null);
        assert.equal(replay.session.outcome().state, 'in-progress');
    });
});
