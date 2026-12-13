import assert from 'node:assert/strict';
import test from 'node:test';
import { beds, complete, deliveryProblem, forecast, PEOPLE, PROFILE, SettlementSession } from '../src/founding/SettlementSession.ts';
import { centre, door, EXIT, occupancy, project, route, unproject } from '../src/founding/Clearing.ts';
import { RegionalSurvey } from '../src/founding/RegionalSurvey.ts';
function fixture() {
    const data = new Map();
    const storage = { getItem: key => data.get(key) ?? null, setItem: (k,v) => data.set(k,v) };
    return { s: new SettlementSession(storage), storage, data };
}
test('the clearing projection round-trips and a protected road and doors stay accessible', () => {
    const {s} = fixture(), p = {x:5.25,y:4.5};
    assert.deepEqual(unproject(project(p)),p);
    for (const blocked of [EXIT, {x:8,y:10}, {x:9,y:8}, {x:0,y:2}, s.state.leader]) {
        assert.throws(()=>s.place('garden',blocked,false));
    }
    s.place('garden',{x:14,y:6},true);
    const grid = occupancy(s.state.buildings);
    for (const b of s.state.buildings) assert.ok(route(grid,centre(EXIT),door(b)));
    assert.throws(()=>s.place('yard',{x:13,y:8},false));
});
test('construction reserves stock, refunds only unused timber, and help counts once at a boundary', () => {
    const {s} = fixture(); s.place('dwelling',{x:14,y:6},false);
    assert.equal(s.state.timber,5); assert.equal(s.state.buildings.at(-1).reserved,4);
    s.help('b1'); assert.throws(()=>s.help('b1')); s.finishShift();
    assert.equal(s.state.buildings.at(-1).work,2);
    s.cancel('b1'); assert.equal(s.state.timber,7); assert.equal(s.state.buildings.length,2);
});
for (const first of ['dwelling','garden']) test(first+' first supports a complete restored chapter',()=>{
    const {s,storage,data}=fixture(); data.set('parallax.charter.campaign.v1','untouched');
    const order = first === 'dwelling' ? ['dwelling','garden'] : ['garden','dwelling'];
    assert.throws(()=>s.welcome()); assert.ok(deliveryProblem(s.state));
    for (const [i,kind] of order.entries()) {
        s.place(kind, i ? {x:17,y:14} : {x:14,y:6},false);
        const b=s.state.buildings.at(-1);
        s.help(b.id);
        while (!s.state.buildings.at(-1).level) {
            const f=forecast(s.state); s.finishShift(); assert.equal(s.state.meals,f.nextMeals);
        }
        if (kind==='garden') s.assign('nell','staff/'+b.id);
    }
    assert.equal(beds(s.state),7);
    while(s.state.meals<20) s.finishShift();
    s.welcome(); assert.equal(s.state.residents.length,4); s.finishShift();
    assert.equal(s.state.residents.length,6); assert.deepEqual(s.state.known,['13,14']);
    s.survey(); const meals=s.state.meals; s.deliver(); assert.equal(s.state.meals,meals-4);
    assert.throws(()=>s.deliver()); assert.ok(complete(s.state));
    s.view('region'); assert.deepEqual(new SettlementSession(storage).state,s.state);
    for (const r of s.state.residents) s.assign(r.id,'deadwood');
    s.finishShift(); assert.ok(complete(s.state),'the earned council chapter remains complete');
    assert.equal(data.get('parallax.charter.campaign.v1'),'untouched');
});
test('regional projection exposes only founder observations and the council hamlet after surveying',()=>{
    const {s}=fixture(), atlas=new RegionalSurvey();
    const opening=atlas.read(s.state);
    assert.equal(opening.neighbour,null); assert.equal(opening.knowledge.observedTileCount,1);
    assert.deepEqual(opening.tiles,[{col:13,row:14,terrain:'Grassland'}]);
    s.survey(); const surveyed=atlas.read(s.state);
    assert.equal(surveyed.neighbour.name,'Tallywood'); assert.equal(surveyed.tiles.length,s.state.known.length);
    assert.equal(s.state.shift,1); assert.equal(s.state.meals,15);
});
test('yard, loft, capacity, shortfall recovery and persistence failures',()=>{
    const {s,storage}=fixture();
    s.place('yard',{x:14,y:6},false); s.help('b1'); const before=forecast(s.state); s.finishShift();
    assert.equal(s.state.timber,before.nextTimber); assert.ok(forecast(s.state).timber>=3);
    s.assign('nell','staff/b1'); assert.throws(()=>s.assign('ives','staff/b1'));
    s.place('dwelling',{x:17,y:14},false); s.help('b2'); s.finishShift(); s.finishShift();
    s.upgrade('b2'); s.help('b2'); s.finishShift(); assert.equal(beds(s.state),9);
    for(const r of s.state.residents) s.assign(r.id,'deadwood');
    for(let i=0;i<8;i++) s.finishShift();
    assert.equal(s.state.meals,0); assert.equal(s.state.residents.length,4);
    for(const r of PEOPLE.slice(0,4)) s.assign(r.id,'forage');
    s.finishShift(); assert.equal(s.state.meals,3);
    const previous=structuredClone(s.state); storage.setItem=()=>{throw Error('Quota');};
    assert.throws(()=>s.finishShift()); assert.deepEqual(s.state,previous);
});
test('rejects malformed layouts and stale writers without replacing either journal',()=>{
    const {s,storage,data}=fixture(), other=new SettlementSession(storage);
    s.survey(); assert.throws(()=>other.finishShift()); const raw=data.get(PROFILE);
    data.set(PROFILE,raw.replace('"layout":1','"layout":9'));
    assert.throws(()=>new SettlementSession(storage));
    assert.match(data.get(PROFILE),/"layout":9/);
});
