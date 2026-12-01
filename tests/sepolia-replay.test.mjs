import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { encodeAbiParameters, encodeEventTopics, keccak256 } from 'viem';
import historical from '../src/game/replay/charter-battle.json' with { type: 'json' };
import { verifyHistoricalBattle, readLiveState, verifyFinalBattle } from '../src/game/replay/SepoliaReplay.ts';
import { applyCharterReplay, prepareCharterReplay, REPLAY_SAVE_KEY } from '../src/game/replay/CharterReplay.ts';
import { createInitialArmyComposition } from '../src/world/ArmyComposition.ts';
import { createArmy, ArmyMovementController } from '../src/world/ArmyMovement.ts';
import { decodeBattleOutcome } from '../src/world/Battle.ts';
import { bindCharterChapter, BROKEN_ROAD_CHARTER } from '../src/world/CharterChapter.ts';
import { CharterSession } from '../src/world/CharterSession.ts';
import { HexGrid } from '../src/world/HexGrid.ts';
import { RivalScenario } from '../src/world/RivalScenario.ts';
import { createLocalRoundLifecycle } from '../src/world/RoundLifecycle.ts';
import { SettlementControlRegistry } from '../src/world/SettlementControl.ts';
import { SuppliesEconomy } from '../src/world/SuppliesEconomy.ts';
import { WorldGenerator } from '../src/world/WorldGenerator.ts';

const hash = byte => `0x${byte.repeat(64)}`;
const finalizationBlock = 50n;
const finalizationBlockHash = hash('1');
const binding = { chainId: historical.chainId, registry: historical.registry, rulesVersion: historical.rulesVersion,
    runId: historical.run.runId, encounterId: historical.run.encounterId, child: historical.run.child,
    transactionHash: historical.run.finalizationHash, commitment: historical.run.snapshotCommitment };
const verified = { binding, status: 'verified', outcome: 3, finalizationBlock: '50', finalizationBlockHash };
const fixture = { ...historical, runtimeCodeHash: keccak256('0x01') };
const { seed, width, height } = BROKEN_ROAD_CHARTER.world;
const world = new WorldGenerator(seed).generate(width, height);
const grid = new HexGrid(width, height, world.tiles);
const bound = bindCharterChapter(world);

function createCampaign() {
    const chapter = new CharterSession(bound);
    const army = createArmy('player-army-1', bound.chapter.playerStart, bound.chapter.playerMovement, grid);
    const composition = createInitialArmyComposition(army.id);
    const movement = new ArmyMovementController(army, grid);
    const scenario = new RivalScenario(grid, world.locations, movement, composition, bound.chapter.scenario);
    const ownership = new SettlementControlRegistry(world.locations);
    const rounds = createLocalRoundLifecycle(movement, ownership, new SuppliesEconomy(world.locations), {
        runOpponentTurn: () => scenario.takeOpponentTurn()
    });
    prepareCharterReplay(scenario, movement, rounds, () => {});
    return {
        chapter, army, composition, scenario, movement, rounds, ownership,
        apply(result, storage) {
            const resolution = applyCharterReplay(scenario, movement, rounds, result, storage);
            if (resolution) chapter.recordBattle(resolution.result, rounds.round);
            return resolution;
        }
    };
}

function replayStorage() {
    let saved = null;
    let writes = 0;
    return {
        get writes() { return writes; },
        get saved() { return saved; },
        getItem(key) { assert.equal(key, REPLAY_SAVE_KEY); return saved; },
        setItem(key, value) { assert.equal(key, REPLAY_SAVE_KEY); saved = value; writes++; }
    };
}

// The verified library receives the exact ABI projection used in the game. This fixture supplies
// only chain data and never starts a network connection.
function mockRpc(overrides = {}) {
    const run = historical.run;
    return {
        getChainId: async () => overrides.chain ?? historical.chainId,
        getCode: async ({blockHash,requireCanonical}) => { assert.equal(blockHash, hash('2')); assert.equal(requireCanonical,true); if (overrides.unsupported) throw Error('unsupported'); return overrides.code ?? '0x01'; },
        getBlock: async ({ blockTag, blockNumber }) => blockTag === 'finalized'
            ? { number: overrides.finalized ?? 100n, hash: hash('2') }
            : { number: blockNumber, timestamp: 1n, transactions: [overrides.txAtIndex ?? run.finalizationHash], hash: blockNumber === finalizationBlock ?
                (overrides.canonicalHash ?? finalizationBlockHash) : hash('2') },
        getTransactionReceipt: async ({ hash: tx }) => {
            assert.equal(tx, run.finalizationHash);
            if (overrides.fail) throw new Error('RPC is unavailable');
            return {
                status: 'success', transactionIndex: 0, transactionHash: tx, blockNumber: finalizationBlock,
                blockHash: finalizationBlockHash, to: run.child,
                logs: [{ removed: overrides.removed ?? false, transactionIndex: 0, transactionHash: tx, blockNumber: finalizationBlock, blockHash: overrides.logHash ?? finalizationBlockHash, address: run.child, topics: encodeEventTopics({ abi: historical.abi.encounter, eventName: 'BattleFinalized' }),
                    data: encodeAbiParameters([{ type: 'uint8' }], [overrides.event ?? 3]) }]
            };
        },
        readContract: async ({ address, functionName, args, blockHash, requireCanonical }) => {
            assert.equal(requireCanonical, true);
            assert.equal(blockHash, hash('2'));
            if (['RULES_VERSION', 'registrar', 'encounterId', 'encounters'].includes(functionName)) {
                assert.equal(address, historical.registry);
                if (functionName === 'encounters') assert.equal(args[0], run.encounterId);
            } else {
                assert.equal(address, run.child);
            }
            return {
                RULES_VERSION: historical.rulesVersion, registrar: historical.registrar,
                encounterId: run.encounterId, encounters: run.child, id: run.encounterId, runId: run.runId,
                rulesVersion: historical.rulesVersion, player: run.player, rival: run.rival,
                deadline: BigInt(run.deadline), snapshotCommitment: run.snapshotCommitment,
                playerAttacks: true, phase: 3, playerSubmitted: true, rivalSubmitted: true,
                playerRoster: [2n, 1n, 0n][Number(args[0])], rivalRoster: [2n, 1n, 0n][Number(args[0])],
                finalizedOutcome: 3, ...overrides.read
            }[functionName];
        }
    };
}

describe('Historical Charter campaign application', () => {
    it('applies outcome 3 once, then reconstructs the same result on refresh', () => {
        const campaign = createCampaign();
        assert.equal(campaign.rounds.round, 2);
        const storage = replayStorage();
        const resolution = campaign.apply(verified, storage);
        assert.deepEqual(resolution.result.playerLosses, [{ unitType: 'spear-infantry', quantity: 1 }]);
        assert.equal(resolution.playerStance, undefined);
        assert.equal(campaign.composition.totalUnits, 2);
        assert.equal(campaign.scenario.rivalAlive, false);
        assert.equal(campaign.scenario.phase, 'secure-objective');
        assert.equal(campaign.ownership.get(bound.objective.id).controller, null);
        assert.equal(campaign.chapter.outcome().objectiveClaimed, false);
        assert.equal(campaign.apply(verified, storage), null);
        const refreshed = createCampaign();
        assert.deepEqual(refreshed.apply(verified, storage), resolution);
        assert.equal(refreshed.composition.totalUnits, 2);
        assert.equal(refreshed.ownership.get(bound.objective.id).controller, null);
        assert.equal(storage.writes, 1);
        const checkpoint = JSON.parse(storage.saved);
        assert.equal(checkpoint.applied.encounterId, historical.run.encounterId);
        assert.equal(checkpoint.checkpoint.round, 2);
        assert.doesNotMatch(storage.saved, /stance|proof|privateKey/i);
    });

    it('rejects invalid outcomes, casualties, mismatched saves and unavailable storage before changing either army', () => {
        const campaign = createCampaign();
        const encounter = campaign.scenario.encounter;
        const before = campaign.composition.snapshot();
        const result = decodeBattleOutcome(encounter.id, 3, encounter.playerUnits, encounter.rivalUnits);
        assert.throws(() => campaign.apply({ ...verified, binding: {...binding, child: historical.registry} }, replayStorage()), /binding/);
        assert.throws(() => campaign.apply({ ...verified, outcome: 4 }, replayStorage()), /Invalid historical result/);
        assert.throws(() => campaign.scenario.applyEncounterResult({ ...result, rivalLosses: [{ unitType: 'cavalry', quantity: 1 }] }),
            /Invalid battle casualties/);
        assert.throws(() => campaign.apply(verified, { getItem: () => '{}', setItem: assert.fail }), /saved replay checkpoint/);
        assert.throws(() => campaign.apply(verified, { getItem: () => null, setItem: () => { throw new Error('storage unavailable'); } }),
            /storage unavailable/);
        assert.deepEqual(campaign.composition.snapshot(), before);
        assert.equal(campaign.scenario.rivalAlive, true);
        assert.equal(campaign.scenario.phase, 'encounter');
        assert.deepEqual(campaign.chapter.history(), []);
    });

    it('preserves evidence after an interruption between storage and applying armies, and refuses a drifted checkpoint',()=>{
        const campaign=createCampaign(),storage=replayStorage();
        const interrupted={getItem:k=>storage.getItem(k),setItem:(k,v)=>{storage.setItem(k,v);throw Error('interrupted');}};
        assert.throws(()=>campaign.apply(verified,interrupted),/interrupted/);
        assert.equal(campaign.composition.totalUnits,3);
        const fresh=createCampaign();fresh.apply(verified,storage);
        assert.equal(fresh.composition.totalUnits,2);assert.equal(storage.writes,1);
        const drift=createCampaign();drift.army.remainingMovement--;
        assert.throws(()=>drift.apply(verified,replayStorage()),/checkpoint/);
    });

    it('keeps the offline resolver and its stance details available', () => {
        const campaign = createCampaign();
        const battle = campaign.scenario.resolveEncounter(campaign.scenario.encounter.id, 'maneuver');
        assert.equal(battle.playerStance, 'maneuver');
        assert.equal(battle.rivalStance, 'guard');
        assert.equal(battle.result.winner, 'player');
        assert.equal(campaign.composition.totalUnits, 2);
        assert.equal(campaign.scenario.rivalAlive, false);
    });
});

describe('Historical Sepolia verification', () => {
    it('classifies the full live lifecycle at canonical hashes and accepts every deployed outcome',async()=>{
        for (const [phase,playerSubmitted,rivalSubmitted] of [[0,false,false],[0,true,false],[0,false,true],[1,true,true],[2,true,true],[3,true,true],[4,false,true]]) {
            const clients=[mockRpc({read:{phase,playerSubmitted,rivalSubmitted}}),mockRpc({read:{phase,playerSubmitted,rivalSubmitted}})];
            const status=await readLiveState(historical.run,clients,fixture);
            assert.equal(status.status,'state',status.message);
            assert.deepEqual([status.state.phase,status.state.playerOrder,status.state.wardOrder],[phase,playerSubmitted,rivalSubmitted]);
        }
        for(const outcome of [0,1,2,3]){
            const rpc=()=>mockRpc({event:outcome,read:{finalizedOutcome:outcome,playerAttacks:false}});
            assert.equal((await verifyFinalBattle(rpc(),rpc(),{...fixture,run:{...fixture.run,playerAttacks:false}})).outcome,outcome);
        }
    });
    it('verifies the receipt and agreement on the canonical child at the same finalized height', async () => {
        assert.deepEqual(await verifyHistoricalBattle(mockRpc(), mockRpc({ finalized: 90n }), fixture), verified);
    });

    for (const [name, overrides, reason] of [
        ['removed log', {removed:true}, 'event metadata'],
        ['transaction index', {txAtIndex:hash('3')}, 'canonical finalized blocks'],
        ['expired encounter', {read:{phase:4,playerSubmitted:false}}, 'expired encounter'],
        ['log metadata', { logHash: hash('3') }, 'event metadata'],
        ['chain', { chain: 1 }, 'wrong chain'],
        ['registry bytecode', { code: '0x02' }, 'registry bytecode'],
        ['registry registrar', { read: { registrar: historical.run.rival } }, 'registry identity'],
        ['rules version', { read: { RULES_VERSION: 2 } }, 'registry identity'],
        ['child', { read: { encounters: historical.run.rival } }, 'canonical child'],
        ['registry encounter ID', { read: { encounterId: hash('3') } }, 'registry encounter ID'],
        ['child encounter ID', { read: { id: hash('3') } }, 'child identity'],
        ['participant', { read: { player: historical.run.rival } }, 'participants'],
        ['attacker', { read: { playerAttacks: false } }, 'attacker'],
        ['roster', { read: { playerRoster: 0n } }, 'frozen rosters'],
        ['invalid outcome', { read: { finalizedOutcome: 4 } }, 'unexpected outcome'],
        ['receipt event mismatch', { event: 1 }, 'unexpected outcome'],
        ['noncanonical finalization block', { canonicalHash: hash('3') }, 'canonical finalized blocks']
    ]) {
        it(`rejects the wrong ${name} on either RPC`, async () => {
            const result = await verifyHistoricalBattle(mockRpc(), mockRpc(overrides), fixture);
            assert.equal(result.status, 'invalid');
            assert.ok(result.message.includes(reason), result.message);
        });
    }

    it('waits for both finality and the finalized child phase before returning an outcome', async () => {
        const tooEarly = await verifyHistoricalBattle(mockRpc(), mockRpc({ finalized: 49n }), fixture);
        assert.equal(tooEarly.status, 'pending');
        assert.match(tooEarly.message, /finality/);
        const unfinalized = await verifyHistoricalBattle(mockRpc(), mockRpc({ read: { phase: 2 } }), fixture);
        assert.equal(unfinalized.status, 'invalid');
        assert.match(unfinalized.message, /contradicts/);
        assert.equal((await verifyHistoricalBattle(mockRpc(),mockRpc({unsupported:true}),fixture)).status,'pending');
    });

    it('recovers after an RPC outage without applying a pending result', async () => {
        const campaign = createCampaign();
        const storage = replayStorage();
        const pending = await verifyHistoricalBattle(mockRpc({ fail: true }), mockRpc(), fixture);
        assert.equal(pending.status, 'pending');
        assert.equal(campaign.composition.totalUnits, 3);
        assert.equal(storage.writes, 0);
        const recovery = await verifyHistoricalBattle(mockRpc(), mockRpc(), fixture);
        assert.equal(campaign.apply(recovery, storage).result.winner, 'player');
    });
});
