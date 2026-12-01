import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createPublicClient, createWalletClient, custom, keccak256, parseAbi, TransactionReceiptNotFoundError, zeroAddress } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { sepolia as viemSepolia } from 'viem/chains';
import { Decryption, memoryStorage, ZamaSDK } from '@zama-fhe/sdk';
import { node } from '@zama-fhe/sdk/node';
import { sepolia } from '@zama-fhe/sdk/chains';
import { createConfig } from '@zama-fhe/sdk/viem';
import { parseArgs, readEnv, transactionRunner } from '../scripts/sepolia-smoke.mjs';
import {
    PHASE, createRun, finalize, findBattle, register, submit, validateRun, validateSigner, verifyDeployment
} from '../scripts/sepolia-battle.mjs';

const address = number => `0x${String(number).padStart(40, '0')}`;
const hash = number => `0x${String(number).padStart(64, '0')}`;
const registry = address(1);
const registrar = address(2);
const player = address(3);
const ward = address(4);
const finalizer = address(5);
const child = address(6);
const run = { chainId: 11155111, registry, nonce: 0, runId: hash(1), encounterId: hash(2),
    snapshotCommitment: hash(3), player, rival: ward, deadline: 1000 };
const abis = { registry: [], encounter: [] };
const manifest = { chainId: 11155111, address: registry, rulesVersion: 1, fhevmSolidityVersion: '0.11.1',
    runtimeCodeHash: keccak256('0x6080'), constructorArguments: [registrar] };

function chain(overrides = {}) {
    const state = { child, phase: PHASE.waiting, playerSubmitted: false, rivalSubmitted: false,
        finalizedOutcome: 3, ...overrides };
    const client = {
        getChainId: async () => state.chainId ?? 11155111,
        getBlock: async () => ({ timestamp: 500n }),
        getBlockNumber: async () => 99n,
        getCode: async ({ address }) => address === child ? '0x6081' : '0x6080',
        readContract: async ({ functionName, args }) => ({
            RULES_VERSION: 1, registrar, encounterId: run.encounterId, encounters: state.child,
            id: run.encounterId, runId: run.runId, rulesVersion: 1, player, rival: ward,
            deadline: BigInt(run.deadline), snapshotCommitment: run.snapshotCommitment, playerAttacks: true,
            playerRoster: [2n, 1n, 0n][Number(args?.[0])], rivalRoster: [2n, 1n, 0n][Number(args?.[0])],
            resultHandle: hash(4), ...state
        })[functionName]
    };
    return { state, client, deployment: () => verifyDeployment(client, manifest, abis) };
}

describe('Sepolia smoke inputs', () => {
    it('requires a valid command, two distinct file paths and explicit transaction authorization', () => {
        assert.equal(parseArgs(['--help']), null);
        for (const args of [[], ['delete', 'deploy.json', 'run.json'], ['player', 'deploy.json'],
            ['register', 'same.json', './same.json', '--send'], ['player', 'deploy.json', 'run.json'],
            ['inspect', 'deploy.json', 'run.json', '--send'], ['register', 'deploy.json', 'run.json', '--send', '--retry']]) {
            assert.throws(() => parseArgs(args));
        }
        assert.deepEqual(parseArgs(['register', 'deploy.json', 'run.json', '--send', '--resume', '--retry']),
            { command: 'register', manifest: 'deploy.json', runFile: 'run.json', resume: true, retry: true });
    });

    it('reports missing environment variables and only reads the selected signer key', () => {
        assert.throws(() => readEnv('player', {}), /SEPOLIA_RPC_URL/);
        assert.throws(() => readEnv('player', { SEPOLIA_RPC_URL: 'https://example.test' }), /CHARTER_PLAYER_KEY/);
        assert.throws(() => readEnv('finalize', {}), /SEPOLIA_VERIFY_RPC_URL/);
        assert.throws(() => readEnv('finalize', {
            SEPOLIA_RPC_URL: 'https://example.test', SEPOLIA_VERIFY_RPC_URL: 'https://example.test/'
        }), /independent/);
        const env = new Proxy({ SEPOLIA_RPC_URL: 'https://example.test', CHARTER_WARD_KEY: generatePrivateKey() }, {
            get(target, key) {
                assert.notEqual(key, 'CHARTER_PLAYER_KEY');
                return Reflect.get(target, key);
            }
        });
        assert.match(readEnv('ward', env).account.address, /^0x[0-9A-Fa-f]{40}$/);
        assert.deepEqual(readEnv('inspect', { SEPOLIA_VERIFY_RPC_URL: 'https://other.test' }), { rpc: 'https://other.test/' });
    });

    it('configures the pinned Node SDK and viem signer without issuing RPC requests', () => {
        assert.equal(sepolia.id, 11155111);
        assert.equal(typeof createConfig, 'function');
        assert.equal(typeof node, 'function');
        assert.equal(typeof memoryStorage, 'object');
        assert.equal(typeof ZamaSDK.prototype.encrypt, 'function');
        assert.equal(typeof Decryption.prototype.decryptPublicValues, 'function');
        const transport = custom({ request: assert.fail });
        const walletClient = createWalletClient({ chain: viemSepolia, transport,
            account: privateKeyToAccount(generatePrivateKey()) });
        const publicClient = createPublicClient({ chain: viemSepolia, transport });
        const sdk = new ZamaSDK(createConfig({ chains: [sepolia], publicClient, walletClient,
            storage: memoryStorage, relayers: { [sepolia.id]: node() } }));
        try {
            assert.equal(typeof sdk.encrypt, 'function');
            assert.equal(typeof sdk.decryption.decryptPublicValues, 'function');
        } finally {
            sdk.terminate();
        }
    });

    it('rejects the wrong chain, unexpected deployment bytecode, signer or child', async () => {
        await assert.rejects(chain({ chainId: 1 }).deployment(), /Sepolia/);
        await assert.rejects(verifyDeployment(chain().client, { ...manifest, runtimeCodeHash: hash(0) }, abis), /bytecode/);
        const deployment = await chain().deployment();
        assert.throws(() => validateSigner('player', ward, deployment, run), /Signer address/);
        assert.throws(() => validateSigner('finalize', player, deployment, run, player), /separate finalizer/);
        assert.doesNotThrow(() => validateSigner('finalize', finalizer, deployment, run, finalizer));
        await assert.rejects(findBattle(deployment, run, '0xdead'), /Invalid recorded child address/);
        await assert.rejects(findBattle(deployment, run, address(7)), /does not match the registry/);
        await assert.rejects(validateRun(deployment, { ...run, encounterId: hash(0) }), /encounter ID/);
    });

    it('builds unique runs and registers the intended fixed setup once', async () => {
        const fixture = chain({ child: zeroAddress });
        const deployment = await fixture.deployment();
        const first = await createRun(deployment, player, ward);
        const second = await createRun(deployment, player, ward);
        assert.notEqual(first.runId, second.runId);
        assert.notEqual(first.snapshotCommitment, second.snapshotCommitment);
        assert.equal(first.deadline, 4100);
        const fresh = await register(deployment, run, async (action, to, _abi, method, args) => {
            assert.deepEqual([action, to, method], ['register', registry, 'openEncounter']);
            const [id, nonce, setup] = await args();
            assert.equal(id, run.runId);
            assert.equal(nonce, 0n);
            assert.deepEqual(setup, { player, rival: ward, deadline: 1000n, playerAttacks: true,
                snapshotCommitment: run.snapshotCommitment, playerRoster: [2n, 1n, 0n], rivalRoster: [2n, 1n, 0n] });
            fixture.state.child = child;
        });
        assert.equal(fresh.address, child);
        assert.equal((await register(deployment, run, assert.fail)).address, child);
    });
});

describe('Campaign operator registration',()=>{
    it('reads both roster orientations from the public snapshot and registers only once',async()=>{
        for (const attacker of [true,false]) {
            const variant={...run,playerAttacks:attacker,playerRoster:[0,2,1],rivalRoster:[1,0,2]};
            const f=chain({child:zeroAddress,playerAttacks:attacker});
            const original=f.client.readContract;
            f.client.readContract=async q=>['playerRoster','rivalRoster'].includes(q.functionName)?
                BigInt(variant[q.functionName][Number(q.args[0])]):original(q);
            const deployment=await f.deployment();
            await register(deployment,variant,async (_action,_to,_abi,_method,args)=>{
                const setup=(await args())[2];
                assert.equal(setup.playerAttacks,attacker);
                assert.deepEqual(setup.playerRoster,[0n,2n,1n]);assert.deepEqual(setup.rivalRoster,[1n,0n,2n]);
                f.state.child=child;
            });
            assert.equal((await register(deployment,variant,assert.fail)).address,child);
        }
    });
});
describe('Sepolia smoke state transitions', () => {
    it('will not encrypt or resubmit when a participant is already accepted', async () => {
        const battle = await findBattle(await chain({ playerSubmitted: true }).deployment(), run, child);
        const result = await submit({ command: 'player', battle, deadline: run.deadline, transact: assert.fail, encrypt: assert.fail });
        assert.equal(result.player, true);
    });

    it('rejects a prohibited phase or an elapsed deadline before preparing a submission', async () => {
        const closed = await findBattle(await chain({ phase: PHASE.expired }).deployment(), run, child);
        await assert.rejects(submit({ command: 'ward', battle: closed, deadline: run.deadline,
            transact: assert.fail, encrypt: assert.fail }), /not accepting/);
        const open = await findBattle(await chain().deployment(), run, child);
        await assert.rejects(submit({ command: 'ward', battle: open, deadline: 500,
            transact: assert.fail, encrypt: assert.fail }), /deadline has elapsed/);
    });

    it('rejects finalization when either submission is missing', async () => {
        const battle = await findBattle(await chain({ playerSubmitted: true }).deployment(), run, child);
        await assert.rejects(finalize({ battle, independentBattle: battle, transact: assert.fail, decrypt: assert.fail }),
            /Both participant orders/);
    });

    it('computes once, uses the exact stored handle and resumes an already finalized run read-only', async () => {
        const options = { phase: PHASE.ready, playerSubmitted: true, rivalSubmitted: true };
        const primary = chain(options);
        const verifier = chain(options);
        const battle = await findBattle(await primary.deployment(), run, child);
        const independentBattle = await findBattle(await verifier.deployment(), run, child);
        const actions = [];
        const result = await finalize({ battle, independentBattle,
            decrypt: async handle => { assert.equal(handle, hash(4)); return ['0x03', '0x0123']; },
            transact: async (action, to, _abi, method, args) => {
                assert.equal(to, child);
                actions.push([action, method, await args()]);
                primary.state.phase = action === 'compute' ? PHASE.revealing : PHASE.finalized;
                verifier.state.phase = primary.state.phase;
            }
        });
        assert.deepEqual(actions, [['compute', 'compute', []], ['finalize', 'finalize', ['0x03', '0x0123']]]);
        assert.equal(result, 3);
        assert.equal(await finalize({ battle, independentBattle, transact: assert.fail, decrypt: assert.fail }), 3);
        verifier.state.finalizedOutcome = 1;
        await assert.rejects(finalize({ battle, independentBattle, transact: assert.fail, decrypt: assert.fail }), /RPCs disagree/);
        primary.state.finalizedOutcome = 1;
        await assert.rejects(finalize({ battle, independentBattle, transact: assert.fail, decrypt: assert.fail }), /controlled vector/);
        for (const outcome of [0,1,2,3]) {
            primary.state.finalizedOutcome=outcome;verifier.state.finalizedOutcome=outcome;
            assert.equal(await finalize({battle, independentBattle, campaign:true,transact:assert.fail,decrypt:assert.fail}),outcome);
        }
    });
});

describe('Sepolia smoke transaction recovery', () => {
    const abi = parseAbi(['function submitStance(bytes32 order, bytes proof)']);

    async function journalFixture(t) {
        const dir = await mkdtemp(join(tmpdir(), 'parallax-m92-'));
        t.after(async () => {
            for (const name of await readdir(dir)) await unlink(join(dir, name));
            await rmdir(dir);
        });
        const runFile = join(dir, 'run.json');
        const log = [];
        const fake = { receipt: undefined, sends: 0, finalizedNonce: 7 };
        const client = {
            getTransactionReceipt: async ({ hash }) => {
                if (!fake.receipt) throw new TransactionReceiptNotFoundError({ hash });
                return fake.receipt;
            },
            getTransactionCount: async ({ blockTag }) => { assert.equal(blockTag, 'finalized'); return fake.finalizedNonce; },
            sendRawTransaction: async ({ serializedTransaction }) => {
                fake.sends++;
                assert.ok((await readdir(dir)).includes(`run.json.player.${fake.sends}.json`));
                if (!fake.receipt) throw new Error('RPC rejected or accepted without a response');
                return keccak256(serializedTransaction);
            },
            waitForTransactionReceipt: async ({ confirmations, checkReplacement }) => {
                assert.equal(confirmations, 2);
                assert.equal(checkReplacement, false);
                if (!fake.receipt) throw new Error('timeout');
                return fake.receipt;
            }
        };
        const wallet = {
            prepareTransactionRequest: async () => ({ nonce: 7 + fake.sends, chainId: 11155111 }),
            signTransaction: async () => '0xf86c'
        };
        const runner = retry => transactionRunner({ client, wallet, account: { address: player }, runFile,
            runId: run.runId, retry, log: message => log.push(message) });
        const invoke = (retry, argumentsToEncode = async () => [hash(9), '0xfeed']) =>
            runner(retry)('player', child, abi, 'submitStance', argumentsToEncode);
        return { dir, fake, log, invoke };
    }

    it('journals before broadcast, blocks uncertain retries and recovers a confirmed hash', async t => {
        const { fake, dir, log, invoke } = await journalFixture(t);
        await assert.rejects(invoke(false), /Broadcast/);
        const saved = JSON.parse(await readFile(join(dir, 'run.json.player.1.json'), 'utf8'));
        assert.deepEqual(Object.keys(saved), ['chainId', 'runId', 'to', 'sender', 'nonce', 'hash']);
        assert.equal(saved.hash, keccak256('0xf86c'));
        assert.doesNotMatch(log.join('\n'), /feed|f86c/);
        await assert.rejects(invoke(true, assert.fail), /nonce is still usable/);
        assert.equal(fake.sends, 1);
        fake.receipt = { status: 'success' };
        assert.equal((await invoke(false, assert.fail)).status, 'success');
        assert.equal(fake.sends, 1);
    });

    it('requires an explicit retry after a confirmed revert or a finalized replacement', async t => {
        const reverted = await journalFixture(t);
        reverted.fake.receipt = { status: 'reverted' };
        await assert.rejects(reverted.invoke(false), /reverted/);
        await assert.rejects(reverted.invoke(false, assert.fail), /--retry/);
        assert.equal(reverted.fake.sends, 1);
        await assert.rejects(reverted.invoke(true), /reverted/);
        assert.equal(reverted.fake.sends, 2);

        const replaced = await journalFixture(t);
        await assert.rejects(replaced.invoke(false), /Broadcast/);
        replaced.fake.finalizedNonce = 8;
        await assert.rejects(replaced.invoke(false, assert.fail), /consumed/);
        await assert.rejects(replaced.invoke(true), /Broadcast/);
        assert.equal(replaced.fake.sends, 2);
    });
});
