/** Run against a dedicated local origin and a disposable Chrome DevTools profile. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const origin = process.env.FOUNDING_TEST_ORIGIN || 'http://127.0.0.1:8081';
assert.equal(new URL(origin).hostname, '127.0.0.1');
const cdp = 'http://127.0.0.1:' + (process.env.FOUNDING_CDP_PORT || '9343');
const tab = await (await fetch(cdp + '/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
const pending = new Map(), errors = [];
let sequence = 0;
ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? 'Runtime exception');
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.reject(Error(m.error.message));
    else p.resolve(m.result);
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
});
const js = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description);
    return r.result.value;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const wait = async expression => {
    for (let i = 0; i < 160; i++) {
        if (await js(expression)) return;
        await sleep(100);
    }
    throw Error('Timeout ' + expression + ' ' + JSON.stringify(errors));
};
const mouse = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await sleep(140);
};
const button = async label => {
    const p = await js(`(()=>{const b=[...document.querySelectorAll('button,a')].find(b=>b.getClientRects().length&&b.textContent.startsWith(${JSON.stringify(label)}));if(!b)return null;b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2,b.disabled]})()`);
    assert.ok(p, 'Missing ' + label + ' ' + await js('document.body.innerText'));
    assert.ok(!p[2], 'Disabled ' + label);
    await mouse(p[0], p[1]);
};
const key = async (code, ms = 90) => {
    const k = code === 'Tab' ? 'Tab' : code.replace('Key', '').toLowerCase();
    const value = code === 'Tab' ? 9 : k.toUpperCase().charCodeAt(0);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: k, windowsVirtualKeyCode: value });
    await sleep(ms);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, windowsVirtualKeyCode: value });
    await sleep(150);
};
const saved = "JSON.parse(localStorage.getItem('parallax.campaign.v2'))";
const capture = async name => {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile('.screenshots/' + name + '.png', Buffer.from(shot.data, 'base64'));
};
const shift = async () => { await button('Review shift'); await button('Finish shift'); };
const build = async label => { await button('Build'); await button(label); await button('Place'); };
const attach = async () => {
    const p = await send('Runtime.evaluate', {
        expression: 'import(performance.getEntriesByType("resource").find(e=>new URL(e.name).pathname==="/src/game/scenes/SettlementScene.ts").name).then(m=>m.SettlementScene.prototype)',
        awaitPromise: true
    });
    const objects = await send('Runtime.queryObjects', { prototypeObjectId: p.result.objectId });
    await send('Runtime.callFunctionOn', {
        objectId: objects.objects.objectId,
        functionDeclaration: 'function(){window.f=this.find(s=>s.sys?.isActive() && s.art);}'
    });
    await wait('!!window.f');
};
const sample = () => js(`new Promise(resolve=>{const samples=[];let last;function frame(t){if(last!==undefined)samples.push(t-last);last=t;if(samples.length<120)requestAnimationFrame(frame);else{samples.sort((a,b)=>a-b);resolve({medianMs:samples[60],p95Ms:samples[114],meanFps:120000/samples.reduce((a,b)=>a+b,0)});}}requestAnimationFrame(frame)})`);

async function run() {
    await mkdir('.screenshots', { recursive: true });
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Network.enable');
    await send('Network.setBlockedURLs', { urls: ['https://*'] });
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
    await send('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage' });
    await send('Page.navigate', { url: origin + '/' });
    await wait("performance.getEntriesByName('founding-controllable').length>0");
    const firstFrameMs = await js("performance.getEntriesByName('founding-controllable')[0].startTime");
    const initialOrigin = await js('performance.timeOrigin');

    await attach();
    await capture('founding-arrival');

    const original = await js('({...f.art.player.foot})');
    await key('KeyD', 220);
    assert.notDeepEqual(await js('({...f.art.player.foot})'), original);

    const approach = async point => {
        const pos = await js(`(()=>{const q=${point},c=f.cameras.main,r=document.querySelector('canvas').getBoundingClientRect();const x=66+q.x*49+(21-q.y)*12,y=90+q.y*34;return [r.x+(x-c.midPoint.x)*c.zoom+c.width/2,r.y+(y-c.midPoint.y)*c.zoom+c.height/2]})()`);
        await mouse(...pos);
    };
    await approach('({x:10.5,y:10.5})');
    await sleep(1100);
    await wait("f.step>=f.path.length && f.nearby.some(t=>t.id==='mara') && f.nearby.some(t=>t.panel==='wagon')");
    for (let i = 0; i < 6 && await js("f.target?.id!=='mara'"); i++) await key('Tab');
    await key('KeyE');
    await wait("document.querySelector('.fd-sheet h2')?.textContent==='Mara Vale'");
    await button('×');
    for (let i = 0; i < 6 && await js("f.target?.panel!=='wagon'"); i++) await key('Tab');
    await key('KeyE');
    await wait("document.querySelector('.fd-sheet h2')?.textContent==='The supply wagon'");
    await button('×');

    // Verify entering and cancelling building placement restores immediate WASD movement
    await button('Build');
    await button('Timber dwelling');
    await button('Cancel');
    const afterCancelPos = await js('({...f.art.player.foot})');
    await key('KeyD', 200);
    assert.notDeepEqual(await js('({...f.art.player.foot})'), afterCancelPos, 'Player must move freely after cancelling build placement');

    await build('Timber dwelling');
    await wait(saved + '.homeSettlement.buildings.length===3');
    // Verify player can immediately move with WASD right after placing a building
    const afterPlacePos = await js('({...f.art.player.foot})');
    await key('KeyA', 200);
    assert.notDeepEqual(await js('({...f.art.player.foot})'), afterPlacePos, 'Player must move freely after placing a building');
    await approach('(()=>{const b=f.session.state.buildings.find(b=>b.kind==="dwelling");return {x:b.x+2.5,y:b.y+3.5}})()');
    await wait('f.step>=f.path.length');
    await shift();
    await wait('(()=>{const a=f.art.workers[1],b=f.session.state.buildings.find(b=>b.kind==="dwelling");return a.stage===2 && Math.hypot(a.foot.x-b.x-1.5,a.foot.y-b.y-2.5)<0.85 && a.sprite.frame.name>=12})()');
    await capture('founding-carpenter');

    const homeDoor = '(()=>{const b=f.session.state.buildings.find(b=>b.kind==="dwelling");return {x:b.x+1.5,y:b.y+2.5}})()';
    await approach(homeDoor);
    await wait('f.step>=f.path.length && f.nearby.some(t=>t.panel==="building")');
    for (let i = 0; i < 6 && await js('f.target?.panel!=="building"'); i++) await key('Tab');
    await key('KeyE');
    await button('Help build this shift');
    await button('×');
    await shift();
    assert.equal(await js(saved + ".homeSettlement.buildings.find(b=>b.kind==='dwelling').level"), 1);

    await build('Kitchen garden');
    await shift();
    await shift();
    const garden = await js(saved + ".homeSettlement.buildings.find(b=>b.kind==='garden').id");
    await button('People');
    await button('Nell Reed');
    await js("document.querySelector('select').value=" + JSON.stringify('staff/' + garden));
    await button('Assign work');
    await button('×');
    while (await js(saved + '.homeSettlement.meals<20')) await shift();

    await approach('({x:14.5,y:11.5})');
    await wait('f.target?.panel==="fire"');
    await key('KeyE');
    await button('Welcome Eda');
    await button('×');
    await shift();
    await wait(saved + '.homeSettlement.welcomed');
    const timing = await sample();

    // Reload-free transition to live RegionScene
    await button('Region');
    await wait("!!document.querySelector('.region-view') && !document.querySelector('.region-view').hidden");
    assert.equal(await js('performance.timeOrigin'), initialOrigin, 'Region switch must not reload page');
    assert.equal(await js(saved + '.campaign.activePerspective'), 'region');

    await button('Survey the Tallywood');
    await wait(saved + '.knowledge.discoveredHexes.length===7');
    await button('Deliver 4 meals');
    await wait(saved + '.homeSettlement.agreement');
    await capture('founding-agreement');

    // Reload directly into Region and verify exact WorldState persistence
    const before = await js(saved);
    const navigation = await js('performance.timeOrigin');
    await send('Page.reload');
    await wait('performance.timeOrigin!==' + navigation + ' && !!document.querySelector(".region-view") && !document.querySelector(".region-view").hidden');
    assert.deepEqual(await js(saved), before);

    // Reload-free switch back to Alder Clearing
    const afterReloadOrigin = await js('performance.timeOrigin');
    await button('Return to clearing');
    await wait("!!document.querySelector('.settlement-view') && !document.querySelector('.settlement-view').hidden && document.querySelector('.settlement-view .fd-goal')?.textContent.includes('Chapter complete')");
    assert.equal(await js('performance.timeOrigin'), afterReloadOrigin, 'Settlement return must not reload page');

    await send('HeapProfiler.collectGarbage');
    const memoryBefore = await send('Runtime.getHeapUsage');
    for (let i = 0; i < 6; i++) {
        await button('Region');
        await button('Return to clearing');
    }
    await send('HeapProfiler.collectGarbage');
    const memoryAfter = await send('Runtime.getHeapUsage');
    assert.equal(await js("localStorage.getItem('parallax.charter.campaign.v1')"), null);
    await capture('founding-household');

    // Reload-free transition into Warfare (Game) and back to Region
    await button('Region');
    await button('Open Broken Road Charter');
    await wait("!![...document.querySelectorAll('button')].find(b=>b.textContent.includes('Region') && b.getClientRects().length)");
    assert.equal(await js('performance.timeOrigin'), afterReloadOrigin, 'Warfare transition must not reload page');
    assert.equal(await js(saved + '.campaign.activePerspective'), 'warfare');
    await capture('founding-warfare');

    await button('← Region');
    await wait("!!document.querySelector('.region-view') && !document.querySelector('.region-view').hidden");
    assert.equal(await js('performance.timeOrigin'), afterReloadOrigin, 'Return from Warfare must not reload page');
    assert.equal(await js(saved + '.homeSettlement.agreement'), true);
    assert.deepEqual(errors, []);

    console.log(JSON.stringify({
        firstFrameMs,
        timing,
        memoryBefore,
        memoryAfter,
        shift: before.clock.settlementShift,
        meals: before.homeSettlement.meals,
        people: before.homeSettlement.residents.length + 1,
        discoveredHexes: before.knowledge.discoveredHexes.length,
        errors: errors.length
    }, null, 2));
}

try {
    await run();
} finally {
    ws.close();
    await fetch(cdp + '/json/close/' + tab.id);
}
