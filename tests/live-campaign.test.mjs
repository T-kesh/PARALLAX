import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decodeFunctionData, TransactionReceiptNotFoundError } from 'viem';
import { makeCampaignRun, validateCampaignRun, validateRoster } from '../src/game/replay/CampaignRun.ts';
import { CampaignSave } from '../src/game/replay/CampaignSave.ts';
import { reconcileSubmission, submitOrder, walletAccount, switchSepolia, injectedWallet } from '../src/game/replay/LiveWallet.ts';
import { LiveBattle } from '../src/game/replay/LiveBattle.ts';
import historical from '../src/game/replay/charter-battle.json' with {type: 'json'};
import abi from '../src/game/replay/submit-stance.json' with {type: 'json'};

const hash = b => '0x' + b.repeat(64);
const snapshot = {
    chapter: 'broken-road-charter', version: 1, seed: 'parallax-alpha-002', round: 7, contested: [16, 8], attacker: 'rival',
    playerRoster: [1, 2, 1], rivalRoster: [2, 1, 0], objectiveClaimed: false, historyHash: hash('1')
};
const run = makeCampaignRun(hash('a'), historical.run.player, historical.run.rival, Math.floor(Date.now() / 1000) + 86400, snapshot);
const child = historical.run.child;
function book() {
    let value = null;
    const storage = { getItem: () => value, setItem: (_, v) => { value = v; } };
    const save = new CampaignSave(storage);
    save.update({ run, child });
    return { save, storage };
}
function wallet(overrides = {}) {
    const calls = [];
    const provider = {
        calls, on() { }, removeListener() { }, request: async ({ method, params }) => {
            calls.push({ method, params });
            if (overrides[method]) return overrides[method]();
            return {
                eth_accounts: [run.player], eth_requestAccounts: [run.player], eth_chainId: '0xaa36a7',
                eth_getTransactionCount: '0x5', eth_sendTransaction: hash('b')
            }[method];
        }
    };
    return provider;
}
const inspect = async () => ({ status: 'state', state: { phase: 0, playerOrder: false, child }, timestamp: 1n });
const encrypt = async (_provider, player, address, stance) => {
    assert.equal(player, run.player); assert.equal(address, child); assert.equal(stance, 'guard');
    return [hash('f'), '0x0102'];
};
const result = {
    status: 'verified', outcome: 3, finalizationBlock: '100', finalizationBlockHash: hash('c'),
    binding: {
        chainId: run.chainId, registry: run.registry, runId: run.runId, encounterId: run.encounterId,
        rulesVersion: 1, commitment: run.snapshotCommitment, child, transactionHash: hash('d')
    }
};

describe('Campaign binding and durable results', () => {
    it('binds variable armies, attacker and campaign history in the public run', () => {
        assert.deepEqual(validateCampaignRun(JSON.parse(JSON.stringify(run))), run);
        for (const change of [{ attacker: 'player' }, { round: 8 }, { contested: [15, 7] }, { historyHash: hash('b') }, { playerRoster: [0, 3, 2] }]) {
            const other = makeCampaignRun(run.runId, run.player, run.rival, run.deadline, { ...snapshot, ...change });
            assert.notEqual(other.snapshotCommitment, run.snapshotCommitment);
            assert.throws(() => validateCampaignRun({ ...run, snapshot: other.snapshot }));
        }
        for (const invalid of [[0, 0, 0], [1, 1], [1.1, 2, 0], [-1, 2, 0], [Number.MAX_SAFE_INTEGER, 1, 0]])
            assert.throws(() => validateRoster(invalid));
    });
    it('stores all four outcomes with their exact live binding in one write', () => {
        for (const outcome of [0, 1, 2, 3]) {
            const { save, storage } = book(); save.update({ ...save.data.live, finalizationHash: hash('d') });
            const verified = { ...result, outcome };
            assert.throws(() => save.recordResult({ ...verified, binding: { ...result.binding, encounterId: hash('e') } }));
            save.recordResult(verified);
            const restored = new CampaignSave(storage);
            restored.recordResult(verified);
            assert.deepEqual(restored.data.actions, [{ kind: 'battle', outcome, encounterId: run.encounterId }]);
            assert.throws(() => restored.recordResult({ ...verified, outcome: (outcome + 1) % 4 }));
        }
    });
    it('preserves incompatible and externally changed saves', () => {
        assert.throws(() => new CampaignSave({ getItem: () => '{"version":2}', setItem: assert.fail }), /Incompatible/);
        const { save, storage } = book(); storage.setItem('', 'another value');
        assert.throws(() => save.append({ kind: 'round' }), /Another tab/);
        assert.equal(storage.getItem(''), 'another value');
    });
});

describe('Live encounter lifecycle', () => {
    it('recovers registration, accepted slots, computation and finalization, and applies the bound result once', async () => {
        const { save, storage } = book();
        save.update({ run });
        let state = null, phase = 0, manualEnd = false;
        const messages = [];
        const network = {
            readState: async () => ({ status: 'state', timestamp: 1n, height: 42n, blockHash: hash('3'), state }),
            verifyFinal: async (_a, _b, deployment) => { assert.equal(deployment.run.child, child); return result; }
        };
        const make = book => new LiveBattle(book, () => run.snapshot, () => { }, v => book.recordResult(v), () => { manualEnd = true; }, network);
        let controller = make(save);
        await controller.action('refresh'); assert.ok(controller.view.actions.includes('export'));
        for (phase of [0, 0, 1, 2, 3]) {
            state = { child, phase, playerOrder: phase > 0 || messages.length > 0, wardOrder: phase > 0 };
            await controller.action('refresh'); messages.push(controller.view.message);
            if (phase === 2) {
                controller.destroy();
                const recovered = new CampaignSave(storage);
                assert.equal(recovered.data.live.observed.phase, 2);
                recovered.update({ ...recovered.data.live, finalizationHash: result.binding.transactionHash });
                controller = make(recovered);
            }
        }
        const restored = new CampaignSave(storage);
        assert.equal(restored.data.live.applied.outcome, 3);
        await make(restored).action('refresh');
        assert.equal(new CampaignSave(storage).data.actions.length, 1);
        assert.match(messages[0], /stance/); assert.match(messages[1], /Waiting for High Ward/);
        assert.match(messages[2], /Both orders/); assert.match(messages[3], /Computation complete/);
        assert.equal(manualEnd, false);
    });
    it('archives an expired encounter only after an explicit return to local play', async () => {
        const { save, storage } = book();
        let closed = false;
        const controller = new LiveBattle(save, () => run.snapshot, () => { }, assert.fail, () => { closed = true; }, {
            readState: async () => ({
                status: 'state', timestamp: 2n, height: 10n, blockHash: hash('3'),
                state: { child, phase: 4, playerOrder: true, wardOrder: false }
            }), verifyFinal: assert.fail
        });
        await controller.action('refresh');
        assert.equal(closed, false); assert.equal(save.data.actions.length, 0);
        await controller.action('offline');
        assert.equal(closed, true); assert.equal(new CampaignSave(storage).data.live, undefined);
        assert.ok(JSON.parse(storage.getItem('')).encounters[run.encounterId]);
    });
});

describe('Finalized wallet reconciliation', () => {
    const transactionHash=hash('e'), blockHash=hash('f');
    const live={run,child,submission:{hash:transactionHash,nonce:5}};
    const receipt={transactionHash,blockHash,blockNumber:10n,from:run.player,to:child,transactionIndex:0,status:'reverted'};
    function rpc(count,r) {
        return {getTransactionCount:async p=>{assert.equal(p.blockHash,blockHash);assert.equal(p.requireCanonical,true);return count;},
            getTransactionReceipt:async()=>{if(!r)throw new TransactionReceiptNotFoundError({hash:transactionHash});return r;},
            getBlock:async()=>({number:10n,hash:blockHash,transactions:[transactionHash]})};
    }
    it('never replaces an unresolved order and distinguishes a final revert or consumed nonce',async()=>{
        for(const [count,r,expected] of [[5,null,'pending'],[6,null,'consumed'],[6,receipt,'consumed'],
            [6,{...receipt,status:'success'},'conflict'],[6,{...receipt,blockNumber:11n},'pending']]){
            assert.equal(await reconcileSubmission(live,blockHash,10n,[rpc(count,r),rpc(count,r)]),expected);
        }
        assert.equal(await reconcileSubmission(live,blockHash,10n,[rpc(6,receipt),rpc(5,receipt)]),'conflict');
    });
});

describe('Injected wallet order', () => {
    it('requires a wallet, Sepolia and the registered account', async () => {
        const previous = globalThis.window; globalThis.window = {};
        try { assert.throws(injectedWallet, /wallet/); } finally { globalThis.window = previous; }
        await assert.rejects(walletAccount(wallet({ eth_chainId: () => 1 })), /Sepolia/);
        const wrong = wallet({ eth_accounts: () => [run.rival] });
        await assert.rejects(submitOrder(book().save, wrong, 'guard', () => true, inspect, encrypt), /account/);
        const p = wallet(); await switchSepolia(p);
        assert.equal(p.calls[0].method, 'wallet_switchEthereumChain');
    });
    it('journals before one encrypted wallet request and resumes without submitting twice', async () => {
        const { save, storage } = book();
        const p = wallet({ eth_sendTransaction: () => { assert.equal(new CampaignSave(storage).data.live.submission.nonce, 5); return hash('b'); } });
        const responses = await Promise.allSettled([1, 2].map(() => submitOrder(save, p, 'guard', () => true, inspect, encrypt)));
        assert.equal(responses.filter(r => r.status === 'fulfilled').length, 1);
        const requests = p.calls.filter(c => c.method === 'eth_sendTransaction');
        assert.equal(requests.length, 1); assert.equal(requests[0].params[0].to, child);
        assert.deepEqual(decodeFunctionData({ abi, data: requests[0].params[0].data }).args, [hash('f'), '0x0102']);
        const restored = new CampaignSave(storage);
        assert.deepEqual(restored.data.live.submission, { nonce: 5, hash: hash('b') });
        assert.doesNotMatch(storage.getItem(''), /guard|0x0102|stance/i);
        await assert.rejects(submitOrder(restored, p, 'guard', () => true, inspect, encrypt), /unresolved/);
    });
    it('distinguishes explicit rejection from an uncertain send', async () => {
        for (const code of [4001, -32000]) {
            const { save, storage } = book();
            const p = wallet({ eth_sendTransaction: () => { throw Object.assign(Error(), { code }); } });
            await assert.rejects(submitOrder(save, p, 'guard', () => true, inspect, encrypt));
            assert.equal(!!new CampaignSave(storage).data.live.submission, code !== 4001);
        }
    });
    it('cancels an order if context changes during encryption, or a slot is already occupied', async () => {
        let current = true;
        const { save } = book(), p = wallet();
        await assert.rejects(submitOrder(save, p, 'guard', () => current, inspect, async () => { current = false; return [hash('f'), '0x12']; }), /changed/);
        await assert.rejects(submitOrder(save, p, 'guard', () => true, async () => ({ status: 'state', state: { phase: 0, playerOrder: true }, timestamp: 1n }), encrypt), /accepting/);
        assert.equal(p.calls.some(c => c.method === 'eth_sendTransaction'), false);
    });
    it('discards a pending connect callback after scene destruction', async () => {
        let answer; const pending = new Promise(resolve => { answer = resolve; });
        const { storage } = book(); storage.setItem('', null);
        const save = new CampaignSave(storage);
        const provider = wallet({ eth_requestAccounts: () => pending });
        let draws = 0; globalThis.window = { ethereum: provider };
        try {
            const live = new LiveBattle(save, () => snapshot, () => draws++, assert.fail, assert.fail);
            const action = live.action('connect'); live.destroy(); answer([run.player]); await action;
            assert.equal(draws, 0); assert.equal(save.data.live, undefined);
        } finally { delete globalThis.window; }
    });
});
