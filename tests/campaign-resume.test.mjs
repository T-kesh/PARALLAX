import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CampaignSave } from '../src/game/replay/CampaignSave.ts';
import { makeCampaignRun } from '../src/game/replay/CampaignRun.ts';
import historical from '../src/game/replay/charter-battle.json' with { type: 'json' };
import { WorldGenerator } from '../src/world/WorldGenerator.ts';
import { HexGrid } from '../src/world/HexGrid.ts';
import { CharterSession } from '../src/world/CharterSession.ts';
import { bindCharterChapter, BROKEN_ROAD_CHARTER } from '../src/world/CharterChapter.ts';
import { ArmyMovementController, createArmy } from '../src/world/ArmyMovement.ts';
import { createInitialArmyComposition } from '../src/world/ArmyComposition.ts';
import { RivalScenario } from '../src/world/RivalScenario.ts';
import { createLocalRoundLifecycle } from '../src/world/RoundLifecycle.ts';
import { SettlementControlRegistry } from '../src/world/SettlementControl.ts';
import { SuppliesEconomy } from '../src/world/SuppliesEconomy.ts';

const hook=registerHooks({resolve(s,c,next){
    if((s.includes('/presentation/') && !s.endsWith('/VisibilityPresentation.ts')) || s.endsWith('/ui/Hud.ts')) {
        const name=s.split('/').pop().replace('.ts','');
        return {shortCircuit:true,url:'data:text/javascript,export class '+name+' {}'};
    }
    if(s==='phaser')return {shortCircuit:true,url:'data:text/javascript,export class Scene {}'};
    if(s.endsWith('/SepoliaReplay.ts') && c.parentURL?.endsWith('/scenes/Game.ts'))
        return {shortCircuit:true,url:'data:text/javascript,export const readHistoricalBattle=()=>globalThis.pendingReplay()'};
    return next(s,c);
}});
const {Game}=await import('../src/game/scenes/Game.ts');
const chapter=BROKEN_ROAD_CHARTER;
const world=new WorldGenerator(chapter.world.seed).generate(chapter.world.width,chapter.world.height);
const bound=bindCharterChapter(world);
const grid=new HexGrid(chapter.world.width,chapter.world.height,world.tiles);
function storage(){
    let text=null;
    return {getItem:()=>text,setItem:(_,value)=>{text=value;}};
}
function scene(store){
    const g=new Game();
    g.hexGrid=grid;
    g.chapter=new CharterSession(bound);
    g.army=createArmy('player-army-1',chapter.playerStart,chapter.playerMovement,grid);
    g.armyComposition=createInitialArmyComposition(g.army.id);
    g.movementController=new ArmyMovementController(g.army,grid);
    g.scenario=new RivalScenario(grid,world.locations,g.movementController,g.armyComposition,chapter.scenario);
    g.suppliesEconomy=new SuppliesEconomy(world.locations);
    g.settlementControl=new SettlementControlRegistry(world.locations);
    g.roundLifecycle=createLocalRoundLifecycle(g.movementController,g.settlementControl,g.suppliesEconomy,
        {runOpponentTurn:()=>g.scenario.takeOpponentTurn()});
    for(const site of world.locations)g.locationsByCoordinate.set(g.tileKey(site.col,site.row),site);
    g.save=new CampaignSave(store);
    for(const method of ['syncRestoredView','refreshVisibility','refreshPoliticalObservations','updateArmyMarkers','drawArmyOrder','refreshHud'])
        g[method]=()=>{};
    return g;
}
function march(g){
    g.movementController.requestOrder(g.scenario.objective);
    for(let i=0;i<20;i++){
        const step=g.scenario.preparePlayerStep();
        if(step.status==='encounter'){
            g.save.append({kind:'contact',...g.scenario.encounter.contestedHex});return;
        }
        if(step.status==='ready'){
            g.movementController.completeStep(step.step.id);
            g.save.append({kind:'step',...g.army.position});
        }else{
            assert.equal(step.status,'insufficient-movement');
            g.roundLifecycle.requestEndTurn();g.save.append({kind:'round'});
        }
    }
    assert.fail('Expected encounter');
}
describe('Phaser campaign reconciliation using real world systems',()=>{
    it('restores settlement ownership, earned Supplies and purchased recruits from committed actions',()=>{
        const store=storage(),g=scene(store);
        globalThis.window={localStorage:store,removeEventListener(){}};
        g.movementController.requestOrder(bound.preparation);
        for(let i=0;g.army.movementOrder && i<50;i++){
            const p=g.scenario.preparePlayerStep();
            if(p.status==='ready'){
                g.movementController.completeStep(p.step.id);
                g.save.append({kind:'step',...g.army.position});
            }else{
                assert.equal(p.status,'insufficient-movement');
                g.roundLifecycle.requestEndTurn();g.save.append({kind:'round'});
            }
        }
        assert.deepEqual(g.army.position,{col:bound.preparation.col,row:bound.preparation.row});
        g.save.append({kind:'claim'},{kind:'round'},{kind:'round'},{kind:'round'});
        const before=scene(store);before.restoreCampaign();assert.equal(before.saveError,'');
        const supplies=before.suppliesEconomy.getSupplies();
        before.save.append({kind:'recruit',unit:'spear-infantry'});
        const after=scene(store);after.restoreCampaign();assert.equal(after.saveError,'');
        assert.deepEqual(after.army.position,g.army.position);assert.equal(after.armyComposition.totalUnits,4);
        assert.equal(after.suppliesEconomy.getSupplies(),supplies-2);
        assert.equal(after.settlementControl.get(bound.preparation.id).controller,'player');
        assert.equal(after.chapter.outcome().preparationRecruits,1);
    });
    it('retains both armies if offline resolution cannot be saved',()=>{
        const store=storage(),g=scene(store);march(g);
        store.setItem=()=>{throw Error('quota');};
        g.resolveEncounter(g.scenario.encounter.id,'maneuver');
        assert.match(g.saveError,/saved/);assert.equal(g.armyComposition.totalUnits,3);
        assert.equal(g.scenario.phase,'encounter');assert.equal(g.scenario.rivalAlive,true);
    });
    for(const outcome of [0,3]){
        it('re-verifies live outcome '+outcome+' before restoring casualties and subsequent campaign actions',()=>{
            const store=storage(),g=scene(store);globalThis.window={localStorage:store,removeEventListener(){}};
            march(g);
            const snap=g.frozenCampaign();
            const run=makeCampaignRun('0x'+'a'.repeat(64),historical.run.player,historical.run.rival,2000000000,snap);
            const child=historical.run.child,transactionHash=historical.run.finalizationHash;
            g.save.update({run,child,finalizationHash:transactionHash});
            const verified={status:'verified',outcome,finalizationBlock:'45',finalizationBlockHash:'0x'+'b'.repeat(64),
                binding:{chainId:run.chainId,registry:run.registry,rulesVersion:1,runId:run.runId,encounterId:run.encounterId,
                    child,transactionHash,commitment:run.snapshotCommitment}};
            g.applyLive(verified);
            if(outcome===3){
                assert.equal(g.scenario.phase,'secure-objective');
                assert.equal(g.settlementControl.get(g.scenario.objective.id).controller,null);
                g.save.append({kind:'step',col:16,row:8},{kind:'claim'},{kind:'round'});
                // A claimed Charter Post ends this campaign. An extra round is invalid and must be rejected.
                const bad=scene(store);bad.restoreCampaign();bad.applyLive(verified);assert.match(bad.saveError,/continuation/);
                g.save.write({...g.save.data,actions:g.save.data.actions.slice(0,-1)});
            }
            const raw=store.getItem(),restored=scene(store);
            restored.restoreCampaign();assert.equal(restored.saveError,'');
            assert.equal(restored.scenario.phase,'encounter');assert.equal(restored.armyComposition.totalUnits,3);
            restored.applyLive(verified);
            assert.equal(restored.scenario.phase,outcome===3?'victory':'defeat');
            assert.equal(restored.armyComposition.totalUnits,outcome===3?2:0);
            assert.equal(restored.chapter.outcome().objectiveClaimed,outcome===3);
            assert.equal(store.getItem(),raw);
        });
    }
    it('discards an in-flight historical result after the scene is destroyed',async()=>{
        const store=storage(),g=scene(store);march(g);
        globalThis.window={localStorage:store,removeEventListener(){}};
        g.historicalReplay=true;g.replayReady=true;
        let started,release;
        const waiting=new Promise(r=>{started=r;});
        globalThis.pendingReplay=()=>{started();return new Promise(r=>{release=r;});};
        let draws=0;g.refreshHud=()=>draws++;
        const task=g.verifyHistoricalEncounter();await waiting;
        g.invalidateScene();const before=store.getItem();
        release({status:'verified',outcome:3});await task;
        assert.equal(draws,1);assert.equal(g.armyComposition.totalUnits,3);
        assert.equal(store.getItem(),before);
    });
});
process.once('exit',()=>hook.deregister());
