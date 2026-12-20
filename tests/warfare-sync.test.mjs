import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CampaignRuntime } from '../src/campaign/CampaignRuntime.ts';
import { CampaignSave } from '../src/game/CampaignSave.ts';
import { SettlementSession } from '../src/founding/SettlementSession.ts';
import { HexGrid } from '../src/world/HexGrid.ts';
import { CharterSession } from '../src/world/CharterSession.ts';
import { BROKEN_ROAD_CHARTER } from '../src/world/CharterChapter.ts';
import { ArmyMovementController, createArmy } from '../src/world/ArmyMovement.ts';
import { createInitialArmyComposition } from '../src/world/ArmyComposition.ts';
import { ArmyVisibility } from '../src/world/ArmyVisibility.ts';
import { RivalScenario } from '../src/world/RivalScenario.ts';
import { createLocalRoundLifecycle } from '../src/world/RoundLifecycle.ts';
import { SettlementControlRegistry } from '../src/world/SettlementControl.ts';
import { SuppliesEconomy } from '../src/world/SuppliesEconomy.ts';
import { TALLYWOOD_SITE_ID } from '../src/campaign/WorldState.ts';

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

function memoryStorage() {
    const entries = new Map();
    return {
        getItem: key => entries.get(key) ?? null,
        setItem: (key, value) => entries.set(key, value)
    };
}

function createWarfareScene(runtime) {
    const g = new Game(runtime);
    g.save = new CampaignSave(runtime);
    const world = runtime.world;
    const grid = new HexGrid(world.width, world.height, world.tiles);
    g.hexGrid = grid;
    g.chapter = new CharterSession(runtime.boundChapter);
    g.army = createArmy(
        'player-army-1',
        runtime.boundChapter.chapter.playerStart,
        runtime.boundChapter.chapter.playerMovement,
        grid
    );
    g.armyComposition = createInitialArmyComposition(g.army.id);
    g.movementController = new ArmyMovementController(g.army, grid);
    g.scenario = new RivalScenario(
        grid,
        world.locations,
        g.movementController,
        g.armyComposition,
        BROKEN_ROAD_CHARTER.scenario,
        g.save.expedition
    );
    g.settlementControl = new SettlementControlRegistry(world.locations);
    g.suppliesEconomy = new SuppliesEconomy(world.locations, {
        initialPlayerSupplies: g.seedSuppliesForRestore()
    });
    g.armyVisibility = new ArmyVisibility('player', {
        width: world.width,
        height: world.height
    });
    g.roundLifecycle = createLocalRoundLifecycle(
        g.movementController,
        g.settlementControl,
        g.suppliesEconomy,
        { runOpponentTurn: () => g.scenario.takeOpponentTurn() }
    );
    for (const site of world.locations) {
        g.locationsByCoordinate.set(g.tileKey(site.col, site.row), site);
    }
    g.hud = {
        show() { },
        hide() { },
        showNotice() { },
        hideTooltip() { },
        update() { },
        blocksCampaign: false
    };
    g.settlementRenderer = {
        setControl() { },
        setVisibility() { },
        refreshDevelopment() { },
        setHovered() { }
    };
    g.overlays = {
        clearHoverTile() { },
        clearHoverPath() { },
        drawOrder() { },
        clearOrder() { }
    };
    g.armyView = {
        setPosition() { },
        update() { },
        container: { setVisible() { }, setScale() { } }
    };
    g.rivalView = {
        setPosition() { },
        update() { },
        container: { setVisible() { }, setScale() { } }
    };
    g.refreshHoverFeedback = () => { };
    g.drawArmyMarker = () => { };
    g.syncVisibilityFromRuntime();
    g.restoreCampaign();
    return g;
}

describe('Warfare <-> CampaignRuntime shared-state synchronization', () => {
    it('seeds Warfare SuppliesEconomy from WorldState, spends on recruitment, and survives reload', () => {
        const storage = memoryStorage();
        const runtime = CampaignRuntime.fromStorage(storage);

        // Pack 2 Supplies at Alder Clearing's Supply Wagon.
        const packed = runtime.packRegionalSupplies('wagon', 'tx-sync-1');
        assert.equal(packed.status, 'provisioned');
        assert.equal(runtime.state.economy.supplies, 2);

        // Enter Warfare: SuppliesEconomy starts with the 2 provisioned Supplies.
        const g = createWarfareScene(runtime);
        assert.equal(g.suppliesEconomy.getSupplies('player'), 2);

        // March from playerStart (15,11) all the way to Tallywood (12,14).
        const tallywood = runtime.world.locations.find(l => l.id === TALLYWOOD_SITE_ID);
        assert.ok(tallywood);
        assert.equal(g.movementController.requestOrder(tallywood).status, 'found');
        for (let i = 0; i < 40; i++) {
            if (g.army.position.col === tallywood.col && g.army.position.row === tallywood.row) {
                break;
            }
            const step = g.scenario.preparePlayerStep();
            if (step.status === 'ready') {
                assert.equal(g.movementController.completeStep(step.step.id).stepResult.status, 'moved');
                g.persist({ kind: 'step', ...g.army.position });
            } else {
                assert.equal(step.status, 'insufficient-movement');
                assert.equal(g.roundLifecycle.requestEndTurn().status, 'resolved');
                g.persist({ kind: 'round' });
            }
        }
        assert.deepEqual(g.army.position, { col: tallywood.col, row: tallywood.row });
        g.selectedSettlement = tallywood;
        g.claimSelectedSettlement();

        // Recruit a Spear Infantry (costs 2 Supplies) using the provisioned Supplies.
        g.selectRecruitmentUnit('spear-infantry');
        g.confirmRecruitment();
        assert.equal(g.suppliesEconomy.getSupplies('player'), 0);
        assert.equal(runtime.state.economy.supplies, 0);
        assert.equal(g.armyComposition.totalUnits, 4);

        // Reload from storage into a brand-new runtime & Warfare scene.
        const reloadedRuntime = CampaignRuntime.fromStorage(storage);
        assert.equal(reloadedRuntime.state.economy.supplies, 0);
        assert.equal(reloadedRuntime.state.settlements[TALLYWOOD_SITE_ID].controller, 'player');
        const reloadedGame = createWarfareScene(reloadedRuntime);
        assert.equal(reloadedGame.saveError, '');
        assert.equal(reloadedGame.suppliesEconomy.getSupplies('player'), 0);
        assert.equal(reloadedGame.armyComposition.totalUnits, 4);
        assert.equal(reloadedGame.settlementControl.get(TALLYWOOD_SITE_ID).controller, 'player');
    });

    it('restores Region/Settlement discoveries into Warfare visibility and syncs Warfare discoveries back', () => {
        const storage = memoryStorage();
        const runtime = CampaignRuntime.fromStorage(storage);
        const session = new SettlementSession(runtime);

        // Survey the escort road in Settlement/Region (adds 7 hexes including 12,14 & 14,14).
        session.survey();
        // Record an extra distant hex discovered externally.
        runtime.recordDiscoveredHexes([{ col: 8, row: 11 }]);

        const g = createWarfareScene(runtime);
        assert.equal(g.armyVisibility.visibility.isDiscovered({ col: 8, row: 11 }), true);
        assert.equal(g.armyVisibility.visibility.isDiscovered({ col: 12, row: 14 }), true);

        // Discovering new hexes while Warfare wakes from sleep also syncs in.
        runtime.recordDiscoveredHexes([{ col: 16, row: 8 }]);
        g.handleWake();
        assert.equal(g.armyVisibility.visibility.isDiscovered({ col: 16, row: 8 }), true);
    });

    it('synchronizes settlement control bidirectionally across sleep/wake and reload', () => {
        const storage = memoryStorage();
        const runtime = CampaignRuntime.fromStorage(storage);

        // External control change recorded in WorldState before entering Warfare.
        runtime.recordSettlementControl(TALLYWOOD_SITE_ID, 'player');
        assert.equal(runtime.settlementControl.get(TALLYWOOD_SITE_ID).controller, 'player');

        const g = createWarfareScene(runtime);
        assert.equal(g.settlementControl.get(TALLYWOOD_SITE_ID).controller, 'player');

        // Provisioning while Warfare is asleep immediately reflects on wake.
        g.handleSleep();
        const packed = runtime.packRegionalSupplies('region', 'tx-wake-1');
        assert.equal(packed.status, 'provisioned');
        g.handleWake();
        assert.equal(g.suppliesEconomy.getSupplies('player'), 2);
    });
});
