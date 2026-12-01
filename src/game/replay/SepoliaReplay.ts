import { createPublicClient, http, isAddress, zeroAddress, isHash, keccak256, parseEventLogs, type Abi, type Address, type Hash, type PublicClient } from 'viem';
import { sepolia } from 'viem/chains';
import historical from './charter-battle.json' with { type: 'json' };

export type BattleRun = Omit<typeof historical.run, 'child' | 'finalizationHash'> & {
    child?: string; finalizationHash?: string; playerAttacks?: boolean; playerRoster?: number[]; rivalRoster?: number[]
};
type HistoricalBattle = Omit<typeof historical, 'run'> & { run: BattleRun };
type ReplayClient = Pick<PublicClient, 'getBlock' | 'getChainId' | 'getCode' | 'getTransactionReceipt' | 'readContract'>;

export interface VerifiedReplay {
    readonly status: 'verified';
    readonly outcome: number;
    readonly binding: { chainId: number; registry: string; rulesVersion: number; runId: string; encounterId: string; child: string; transactionHash: string; commitment: string };
    readonly finalizationBlock: string;
    readonly finalizationBlockHash: Hash;
}

type ReplayVerification = VerifiedReplay | { status: 'pending' | 'invalid'; message: string };

const sameHex = (actual: unknown, expected: string) =>
    typeof actual === 'string' && actual.toLowerCase() === expected.toLowerCase();

function requireMatch(condition: unknown, label: string): asserts condition {
    if (!condition) throw new ReplayMismatch(`Sepolia replay verification failed (${label}).`);
}

class ReplayMismatch extends Error { }
function verificationFailure(error: unknown): { status: 'invalid' | 'pending'; message: string } {
    if (error instanceof ReplayMismatch) return { status: 'invalid', message: error.message };
    for (let cause = error; cause instanceof Error; cause = (cause as Error & { cause?: unknown }).cause) {
        if (/^(AbiDecoding|DecodeLog|InvalidAddress|InvalidBytes)/.test(cause.name)) {
            return { status: 'invalid', message: 'The contract response contains invalid ABI data.' };
        }
    }
    return { status: 'pending', message: 'RPC verification unavailable. Both Sepolia services must support canonical block-hash reads.' };
}

async function verifyChild(client: ReplayClient, blockHash: Hash, historical: HistoricalBattle) {
    const pin = { blockHash, requireCanonical: true } as const;
    const registryRead = (functionName: string, args: readonly unknown[] = []) =>
        client.readContract({
            address: historical.registry as Address, abi: historical.abi.registry as Abi,
            functionName, args, ...pin
        });
    const [code, version, registrar, id, canonicalChild] = await Promise.all([
        client.getCode({ address: historical.registry as Address, ...pin }),
        registryRead('RULES_VERSION'), registryRead('registrar'),
        registryRead('encounterId', [historical.run.runId, BigInt(historical.run.nonce)]),
        registryRead('encounters', [historical.run.encounterId])
    ]);
    requireMatch(code && /^0x(?:[0-9a-f]{2})+$/i.test(code) &&
        sameHex(keccak256(code), historical.runtimeCodeHash), 'registry bytecode');
    requireMatch(version === historical.rulesVersion && sameHex(registrar, historical.registrar), 'registry identity');
    requireMatch(sameHex(id, historical.run.encounterId), 'registry encounter ID');
    if (canonicalChild === zeroAddress && !historical.run.child) return null;
    requireMatch(typeof canonicalChild === 'string' && isAddress(canonicalChild) && canonicalChild !== zeroAddress &&
        (!historical.run.child || sameHex(canonicalChild, historical.run.child)), 'canonical child');

    const read = (functionName: string, args: readonly unknown[] = []) =>
        client.readContract({
            address: canonicalChild as Address, abi: historical.abi.encounter as Abi,
            functionName, args, ...pin
        });
    const [idOnChild, runId, rulesVersion, player, rival, deadline, commitment, attacker, phase, playerOrder, wardOrder] =
        await Promise.all(['id', 'runId', 'rulesVersion', 'player', 'rival', 'deadline', 'snapshotCommitment',
            'playerAttacks', 'phase', 'playerSubmitted', 'rivalSubmitted'].map(name => read(name)));
    requireMatch(sameHex(idOnChild, historical.run.encounterId) && sameHex(runId, historical.run.runId) &&
        rulesVersion === historical.rulesVersion, 'child identity');
    requireMatch(sameHex(player, historical.run.player) && sameHex(rival, historical.run.rival), 'participants');
    requireMatch(deadline === BigInt(historical.run.deadline) && sameHex(commitment, historical.run.snapshotCommitment),
        'encounter commitment');
    requireMatch(attacker === (historical.run.playerAttacks ?? true), 'attacker');
    const counts = await Promise.all(['playerRoster', 'rivalRoster'].flatMap(name =>
        [0n, 1n, 2n].map(index => read(name, [index]))));
    const expected = [...(historical.run.playerRoster ?? [2, 1, 0]), ...(historical.run.rivalRoster ?? [2, 1, 0])];
    requireMatch(counts.every((count, index) => count === BigInt(expected[index])), 'frozen rosters');
    requireMatch(typeof phase === 'number' && Number.isInteger(phase) && phase >= 0 && phase <= 4, 'encounter phase');
    requireMatch(typeof playerOrder === 'boolean' && typeof wardOrder === 'boolean' &&
        ((phase >= 1 && phase <= 3) === (playerOrder && wardOrder)), 'accepted orders');
    const outcome = phase === 3 ? await read('finalizedOutcome') : null;
    requireMatch(outcome === null || typeof outcome === 'number' && Number.isInteger(outcome) && outcome >= 0 && outcome <= 3, 'unexpected outcome');
    return {
        child: canonicalChild, phase, playerOrder, wardOrder, outcome, runId: runId as string,
        encounterId: idOnChild as string, commitment: commitment as string
    };
}

function receiptOutcome(receipt: Awaited<ReturnType<ReplayClient['getTransactionReceipt']>>, historical: HistoricalBattle): unknown {
    const child = historical.run.child!;
    requireMatch(receipt.status === 'success' && sameHex(receipt.transactionHash, historical.run.finalizationHash!) &&
        sameHex(receipt.to, child) && typeof receipt.blockNumber === 'bigint' && isHash(receipt.blockHash) && Number.isSafeInteger(receipt.transactionIndex) && receipt.transactionIndex >= 0,
        'finalization receipt');
    const events = parseEventLogs({
        abi: historical.abi.encounter as Abi, eventName: 'BattleFinalized',
        logs: receipt.logs.filter(log => sameHex(log.address, child))
    });
    const log = events[0];
    requireMatch(events.length === 1 && log.removed === false && sameHex(log.transactionHash, receipt.transactionHash) &&
        log.transactionIndex === receipt.transactionIndex && log.blockNumber === receipt.blockNumber &&
        sameHex(log.blockHash, receipt.blockHash), 'finalization event metadata');
    return (events[0]?.args as { outcome?: unknown } | undefined)?.outcome;
}

export async function verifyFinalBattle(
    first: ReplayClient, second: ReplayClient, historical: HistoricalBattle, expectedOutcome?: number
): Promise<ReplayVerification> {
    try {
        const clients = [first, second];
        const chains = await Promise.all(clients.map(client => client.getChainId()));
        requireMatch(chains.every(chain => chain === historical.chainId), 'wrong chain');
        const [primary, independent] = await Promise.all(clients.map(async client => ({
            head: await client.getBlock({ blockTag: 'finalized' }),
            receipt: await client.getTransactionReceipt({ hash: historical.run.finalizationHash as Hash })
        })));
        if (typeof primary.head.number !== 'bigint' || typeof independent.head.number !== 'bigint' ||
            !isHash(primary.head.hash ?? '') || !isHash(independent.head.hash ?? '')) {
            return { status: 'pending', message: 'Waiting for both Sepolia RPCs to report a finalized block.' };
        }
        const blockNumber = primary.head.number < independent.head.number ? primary.head.number : independent.head.number;
        const receipt = primary.receipt;
        const results = [receiptOutcome(receipt, historical), receiptOutcome(independent.receipt, historical)];
        requireMatch(receipt.blockNumber === independent.receipt.blockNumber &&
            independent.receipt.transactionIndex === receipt.transactionIndex && sameHex(independent.receipt.blockHash, receipt.blockHash), 'RPC receipt disagreement');
        if (blockNumber < receipt.blockNumber) {
            return { status: 'pending', message: 'Waiting for the battle transaction to reach Sepolia finality.' };
        }
        const blocks = await Promise.all(clients.map(async client => ({
            finalization: await client.getBlock({ blockNumber: receipt.blockNumber }),
            shared: await client.getBlock({ blockNumber })
        })));
        const [primaryBlocks, independentBlocks] = blocks;
        const sharedHash = primaryBlocks.shared.hash;
        requireMatch(sharedHash && isHash(sharedHash) && sameHex(independentBlocks.shared.hash, sharedHash) &&
            [primary, independent].every(({ head }) => head.number !== blockNumber || sameHex(head.hash, sharedHash)) &&
            blocks.every(block => block.shared.number === blockNumber && block.finalization.number === receipt.blockNumber &&
                sameHex(block.finalization.transactions[receipt.transactionIndex], receipt.transactionHash) && sameHex(block.finalization.hash, receipt.blockHash)), 'canonical finalized blocks');
        const states = await Promise.all(clients.map(client => verifyChild(client, sharedHash, historical)));
        requireMatch(states.every(s => s && s.phase !== 4), 'expired encounter');
        requireMatch(states.every(s => s?.phase === 3), 'finalized receipt contradicts child phase');
        const state = states[0]!;
        const outcome = state.outcome;
        requireMatch(typeof outcome === 'number' && states.every(s => s?.outcome === outcome) &&
            results.every(r => r === outcome) && (expectedOutcome === undefined || outcome === expectedOutcome), 'unexpected outcome');
        return {
            status: 'verified', outcome, binding: {
                chainId: chains[0], registry: historical.registry,
                rulesVersion: historical.rulesVersion, encounterId: state.encounterId, runId: state.runId, child: state.child,
                commitment: state.commitment, transactionHash: receipt.transactionHash
            }, finalizationBlock: receipt.blockNumber.toString(),
            finalizationBlockHash: receipt.blockHash
        };
    } catch (error) {
        return verificationFailure(error);
    }
}

export function verifyHistoricalBattle(a: ReplayClient, b: ReplayClient, deployment: HistoricalBattle) {
    return verifyFinalBattle(a, b, deployment, 3);
}
export function sepoliaClients() {
    const makeClient = (url: string) => createPublicClient({
        chain: sepolia, ccipRead: false,
        transport: http(url, { batch: { batchSize: 8, wait: 10 }, retryCount: 1, retryDelay: 1000, timeout: 12_000 })
    });
    return [makeClient('https://ethereum-sepolia-rpc.publicnode.com'), makeClient('https://rpc.sepolia.ethpandaops.io')] as const;
}
export function readHistoricalBattle() {
    return verifyHistoricalBattle(...sepoliaClients(), historical);
}
export async function readLiveState(run: BattleRun, clients: readonly ReplayClient[] = sepoliaClients(), deployment: HistoricalBattle = historical) {
    try {
        const heads = await Promise.all(clients.map(async client => {
            requireMatch(await client.getChainId() === historical.chainId, 'wrong chain');
            return client.getBlock({ blockTag: 'finalized' });
        }));
        if (heads.some(h => typeof h.number !== 'bigint' || !isHash(h.hash ?? ''))) throw Error('No finality');
        const height = heads[0].number < heads[1].number ? heads[0].number : heads[1].number;
        const blocks = await Promise.all(clients.map(c => c.getBlock({ blockNumber: height })));
        const hash = blocks[0].hash;
        requireMatch(typeof blocks[0].timestamp === 'bigint' && blocks.every(b => b.timestamp === blocks[0].timestamp), 'finalized block timestamp disagreement');
        requireMatch(hash && isHash(hash) && blocks.every(b => b.number === height && sameHex(b.hash, hash)) &&
            heads.every(h => h.number !== height || sameHex(h.hash, hash)), 'finalized block disagreement');
        const states = await Promise.all(clients.map(c => verifyChild(c, hash, { ...deployment, run })));
        requireMatch(JSON.stringify(states[0]) === JSON.stringify(states[1]), 'conflicting encounter evidence');
        return { status: 'state' as const, state: states[0], height, blockHash: hash, timestamp: blocks[0].timestamp };
    } catch (error) {
        return verificationFailure(error);
    }
}
