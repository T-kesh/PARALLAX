import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CampaignSave } from '../src/game/CampaignSave.ts';
import { WorldGenerator } from '../src/world/WorldGenerator.ts';
import { HexGrid } from '../src/world/HexGrid.ts';
import { CharterSession } from '../src/world/CharterSession.ts';
import { bindCharterChapter, BROKEN_ROAD_CHARTER, generateCharterWorld } from '../src/world/CharterChapter.ts';
import { ArmyMovementController, createArmy } from '../src/world/ArmyMovement.ts';
import { createInitialArmyComposition } from '../src/world/ArmyComposition.ts';
import { RivalScenario } from '../src/world/RivalScenario.ts';
import { createLocalRoundLifecycle } from '../src/world/RoundLifecycle.ts';
import { SettlementControlRegistry } from '../src/world/SettlementControl.ts';
import { SuppliesEconomy } from '../src/world/SuppliesEconomy.ts';

const hook = registerHooks({
    resolve(s, c, next) {
        if ((s.includes('/presentation/') && !s.endsWith('/VisibilityPresentation.ts') && !s.endsWith('/TerrainScenery.ts')) || s.endsWith('/ui/WarfareHud.ts')) {
            const name = s.split('/').pop().replace('.ts', '');
            return { shortCircuit: true, url: 'data:text/javascript,export class ' + name + ' {}' };
        }
        if (s === 'phaser') return { shortCircuit: true, url: 'data:text/javascript,export class Scene {}' };
        return next(s, c);
    }
});
const { Game } = await import('../src/game/scenes/Game.ts');
const chapter = BROKEN_ROAD_CHARTER;
const legacyWorld = new WorldGenerator(chapter.world.seed).generate(chapter.world.width, chapter.world.height);
const bound = bindCharterChapter(legacyWorld);

function storage() {
    const entries = new Map();
    return {
        getItem: (key = 'parallax.charter.campaign.v1') => entries.get(key) ?? null,
        setItem: (key, value) => entries.set(key, value),
        removeItem: key => entries.delete(key)
    };
}

const frontier = generateCharterWorld(2);

function scene(store, newGeographyVersion = 2) {
    const g = new Game();
    g.save = new CampaignSave(store, undefined, newGeographyVersion);
    const world = g.save.data.geographyVersion === 2 ? frontier : legacyWorld;
    const grid = new HexGrid(world.width, world.height, world.tiles);
    const boundWorld = bindCharterChapter(world);
    g.hexGrid = grid;
    g.chapter = new CharterSession(boundWorld);
    g.army = createArmy('player-army-1', chapter.playerStart, chapter.playerMovement, grid);
    g.armyComposition = createInitialArmyComposition(g.army.id);
    g.movementController = new ArmyMovementController(g.army, grid);
    g.scenario = new RivalScenario(grid, world.locations, g.movementController, g.armyComposition, chapter.scenario, g.save.expedition);
    g.suppliesEconomy = new SuppliesEconomy(world.locations);
    g.settlementControl = new SettlementControlRegistry(world.locations);
    g.roundLifecycle = createLocalRoundLifecycle(g.movementController, g.settlementControl, g.suppliesEconomy,
        { runOpponentTurn: () => g.scenario.takeOpponentTurn() });
    for (const site of world.locations) g.locationsByCoordinate.set(g.tileKey(site.col, site.row), site);
    for (const method of ['syncRestoredView', 'refreshVisibility', 'refreshPoliticalObservations', 'updateArmyMarkers', 'drawArmyOrder', 'refreshHud'])
        g[method] = () => { };
    return g;
}

function claimPost(g) {
    const site = g.scenario.objective;
    assert.equal(g.scenario.phase, 'secure-objective');
    assert.equal(g.scenario.rivalOccupies(site), false);
    assert.equal(g.settlementControl.get(site.id).controller, null);
    g.scenario.takeOpponentTurn();
    assert.equal(g.scenario.encounter, null);
    assert.equal(g.movementController.requestOrder(site).status, 'found');
    const step = g.scenario.preparePlayerStep();
    assert.equal(step.status, 'ready');
    assert.equal(g.movementController.completeStep(step.step.id).stepResult.status, 'moved');
    g.persist({ kind: 'step', ...g.army.position });
    g.selectedSettlement = site;
    g.hud = { showNotice() { } };
    g.settlementRenderer = { setControl() { } };
    g.refreshHoverFeedback = () => { };
    g.claimSelectedSettlement();
    assert.equal(g.chapter.outcome().objectiveClaimed, true);
    assert.equal(g.scenario.phase, 'victory');
}

function march(g) {
    g.movementController.requestOrder(g.scenario.objective);
    for (let i = 0; i < 20; i++) {
        const step = g.scenario.preparePlayerStep();
        if (step.status === 'encounter') {
            g.save.append({ kind: 'contact', ...g.scenario.encounter.contestedHex });
            return;
        }
        if (step.status === 'ready') {
            g.movementController.completeStep(step.step.id);
            g.save.append({ kind: 'step', ...g.army.position });
        } else {
            assert.equal(step.status, 'insufficient-movement');
            g.roundLifecycle.requestEndTurn();
            g.save.append({ kind: 'round' });
        }
    }
    assert.fail('Expected encounter');
}

describe('Phaser campaign reconciliation using real world systems', () => {
    it('persists frontier geography for new saves and retains legacy geography for existing saves', () => {
        const store = storage();
        const fresh = scene(store, 2);
        march(fresh);
        const restored = scene(store);
        restored.restoreCampaign();
        assert.equal(restored.saveError, '');
        assert.equal(restored.save.data.geographyVersion, 2);
        assert.equal(restored.scenario.phase, 'encounter');
        assert.deepEqual(restored.army.position, fresh.army.position);
        assert.equal(frontier.locations.find(site => site.id === restored.scenario.objective.id).settlementType, 'Hamlet');

        const old = storage();
        old.setItem('parallax.charter.campaign.v1', JSON.stringify({ version: 1, actions: [{ kind: 'round' }] }));
        const legacy = scene(old, 2);
        legacy.restoreCampaign();
        assert.equal(legacy.saveError, '');
        assert.equal(legacy.save.data.geographyVersion, 1);
        assert.equal(legacy.roundLifecycle.round, 2);
    });

    it('archives a completed Charter and plays a new battle after rematch and reload', () => {
        const store = storage();
        const first = scene(store, 1);
        let reloads = 0;
        globalThis.window = { localStorage: store, location: { reload() { reloads++; } } };
        march(first);
        const firstId = first.scenario.encounter.id;
        first.resolveEncounter(firstId, 'maneuver');
        first.resolveEncounter(firstId, 'maneuver');
        assert.equal(first.armyComposition.totalUnits, 2);
        first.continueAfterChapter();
        assert.equal(reloads, 0);

        const aftermath = scene(store);
        aftermath.restoreCampaign();
        claimPost(aftermath);

        const completed = scene(store);
        completed.restoreCampaign();
        assert.equal(completed.scenario.phase, 'victory');
        const actions = completed.save.data.actions;
        completed.continueAfterChapter();
        completed.continueAfterChapter();
        assert.equal(reloads, 1);

        const next = scene(store);
        next.restoreCampaign();
        assert.deepEqual(next.save.data.previousExpeditions, [actions]);
        assert.equal(next.roundLifecycle.round, 1);
        assert.equal(next.scenario.phase, 'march');
        assert.equal(next.save.data.geographyVersion, 2);
        assert.equal(next.scenario.rivalAlive, true);
        assert.notEqual(next.scenario.rival.id, first.scenario.rival.id);
        assert.equal(next.armyComposition.totalUnits, 3);

        march(next);
        const resumed = scene(store);
        resumed.restoreCampaign();
        assert.notEqual(resumed.scenario.encounter.id, firstId);
        assert.equal(resumed.scenario.encounter.id, next.scenario.encounter.id);
        resumed.resolveEncounter(firstId, 'guard');
        assert.equal(resumed.scenario.phase, 'encounter');
        resumed.resolveEncounter(next.scenario.encounter.id, 'guard');
        assert.equal(resumed.scenario.phase, 'defeat');
    });

    it('restores settlement ownership, earned Supplies and purchased recruits from committed actions', () => {
        const store = storage();
        const g = scene(store, 1);
        globalThis.window = { localStorage: store, removeEventListener() { } };
        g.movementController.requestOrder(bound.preparation);
        for (let i = 0; g.army.movementOrder && i < 50; i++) {
            const p = g.scenario.preparePlayerStep();
            if (p.status === 'ready') {
                g.movementController.completeStep(p.step.id);
                g.save.append({ kind: 'step', ...g.army.position });
            } else {
                assert.equal(p.status, 'insufficient-movement');
                g.roundLifecycle.requestEndTurn();
                g.save.append({ kind: 'round' });
            }
        }
        assert.deepEqual(g.army.position, { col: bound.preparation.col, row: bound.preparation.row });
        g.save.append({ kind: 'claim' }, { kind: 'round' }, { kind: 'round' }, { kind: 'round' });
        const before = scene(store);
        before.restoreCampaign();
        assert.equal(before.saveError, '');
        const supplies = before.suppliesEconomy.getSupplies();
        before.save.append({ kind: 'recruit', unit: 'spear-infantry' });
        const after = scene(store);
        after.restoreCampaign();
        assert.equal(after.saveError, '');
        assert.deepEqual(after.army.position, g.army.position);
        assert.equal(after.armyComposition.totalUnits, 4);
        assert.equal(after.suppliesEconomy.getSupplies(), supplies - 2);
        assert.equal(after.settlementControl.get(bound.preparation.id).controller, 'player');
        assert.equal(after.chapter.outcome().preparationRecruits, 1);
    });

    it('retains both armies if battle resolution cannot be saved', () => {
        const store = storage();
        const g = scene(store, 1);
        march(g);
        store.setItem = () => { throw Error('quota'); };
        g.resolveEncounter(g.scenario.encounter.id, 'maneuver');
        assert.match(g.saveError, /saved/);
        assert.equal(g.armyComposition.totalUnits, 3);
        assert.equal(g.scenario.phase, 'encounter');
        assert.equal(g.scenario.rivalAlive, true);
    });
});

process.once('exit', () => hook.deregister());
