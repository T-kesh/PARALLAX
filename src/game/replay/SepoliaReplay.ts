import { createPublicClient, http, isHash, keccak256, parseEventLogs, type Abi, type Address, type Hash, type PublicClient } from 'viem';
import { sepolia } from 'viem/chains';
import historical from './charter-battle.json' with { type: 'json' };

type HistoricalBattle = typeof historical;
type ReplayClient = Pick<PublicClient, 'getBlock' | 'getChainId' | 'getCode' | 'getTransactionReceipt' | 'readContract'>;

export interface VerifiedReplay {
    readonly status: 'verified';
    readonly outcome: 3;
    readonly finalizationBlock: string;
    readonly finalizationBlockHash: Hash;
}

type ReplayVerification = VerifiedReplay | { status: 'pending' | 'invalid'; message: string };

const sameHex = (actual: unknown, expected: string) =>
    typeof actual === 'string' && actual.toLowerCase() === expected.toLowerCase();

function requireMatch(condition: unknown, label: string): asserts condition {
    if (!condition) throw new ReplayMismatch(`Sepolia replay verification failed (${label}).`);
}

class ReplayMismatch extends Error {}

async function verifyChild(client: ReplayClient, blockNumber: bigint, historical: HistoricalBattle): Promise<unknown> {
    const registryRead = (functionName: string, args: readonly unknown[] = []) =>
        client.readContract({ address: historical.registry as Address, abi: historical.abi.registry as Abi,
            functionName, args, blockNumber });
    const [code, version, registrar, id, canonicalChild] = await Promise.all([
        client.getCode({ address: historical.registry as Address, blockNumber }),
        registryRead('RULES_VERSION'), registryRead('registrar'),
        registryRead('encounterId', [historical.run.runId, BigInt(historical.run.nonce)]),
        registryRead('encounters', [historical.run.encounterId])
    ]);
    requireMatch(code && /^0x(?:[0-9a-f]{2})+$/i.test(code) &&
        sameHex(keccak256(code), historical.runtimeCodeHash), 'registry bytecode');
    requireMatch(version === historical.rulesVersion && sameHex(registrar, historical.registrar), 'registry identity');
    requireMatch(sameHex(id, historical.run.encounterId), 'registry encounter ID');
    requireMatch(sameHex(canonicalChild, historical.run.child), 'canonical child');

    const read = (functionName: string, args: readonly unknown[] = []) =>
        client.readContract({ address: canonicalChild as Address, abi: historical.abi.encounter as Abi,
            functionName, args, blockNumber });
    const [idOnChild, runId, rulesVersion, player, rival, deadline, commitment, attacker, phase, playerOrder, wardOrder] =
        await Promise.all(['id', 'runId', 'rulesVersion', 'player', 'rival', 'deadline', 'snapshotCommitment',
            'playerAttacks', 'phase', 'playerSubmitted', 'rivalSubmitted'].map(name => read(name)));
    requireMatch(sameHex(idOnChild, historical.run.encounterId) && sameHex(runId, historical.run.runId) &&
        rulesVersion === historical.rulesVersion, 'child identity');
    requireMatch(sameHex(player, historical.run.player) && sameHex(rival, historical.run.rival), 'participants');
    requireMatch(deadline === BigInt(historical.run.deadline) && sameHex(commitment, historical.run.snapshotCommitment),
        'encounter commitment');
    requireMatch(attacker === true, 'attacker');
    const counts = await Promise.all(['playerRoster', 'rivalRoster'].flatMap(name =>
        [0n, 1n, 2n].map(index => read(name, [index]))));
    requireMatch(counts.every((count, index) => count === [2n, 1n, 0n][index % 3]), 'frozen rosters');
    requireMatch(typeof phase === 'number' && Number.isInteger(phase) && phase >= 0 && phase <= 4, 'encounter phase');
    if (phase !== 3) return null;
    requireMatch(playerOrder === true && wardOrder === true, 'accepted orders');
    return read('finalizedOutcome');
}

function receiptOutcome(receipt: Awaited<ReturnType<ReplayClient['getTransactionReceipt']>>, historical: HistoricalBattle): unknown {
    const child = historical.run.child;
    requireMatch(receipt.status === 'success' && sameHex(receipt.transactionHash, historical.run.finalizationHash) &&
        sameHex(receipt.to, child) && typeof receipt.blockNumber === 'bigint' && isHash(receipt.blockHash),
        'finalization receipt');
    const events = parseEventLogs({ abi: historical.abi.encounter as Abi, eventName: 'BattleFinalized',
        logs: receipt.logs.filter(log => sameHex(log.address, child)) });
    requireMatch(events.length === 1, 'finalization event');
    return (events[0]?.args as { outcome?: unknown } | undefined)?.outcome;
}

export async function verifyHistoricalBattle(
    first: ReplayClient, second: ReplayClient, historical: HistoricalBattle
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
            sameHex(independent.receipt.blockHash, receipt.blockHash), 'RPC receipt disagreement');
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
                sameHex(block.finalization.hash, receipt.blockHash)), 'canonical finalized blocks');
        const outcomes = await Promise.all(clients.map(client => verifyChild(client, blockNumber, historical)));
        if (outcomes.includes(null)) {
            return { status: 'pending', message: 'The canonical encounter has not reported a finalized result on both RPCs.' };
        }
        requireMatch([...outcomes, ...results].every(outcome => outcome === 3), 'unexpected outcome');
        return { status: 'verified', outcome: 3, finalizationBlock: receipt.blockNumber.toString(),
            finalizationBlockHash: receipt.blockHash };
    } catch (error) {
        return error instanceof ReplayMismatch ? { status: 'invalid', message: error.message } :
            { status: 'pending', message: 'Sepolia verification is unavailable. Retry when both RPCs respond.' };
    }
}

export function readHistoricalBattle(): Promise<ReplayVerification> {
    const makeClient = (url: string) => createPublicClient({ chain: sepolia,
        transport: http(url, { batch: { batchSize: 8, wait: 10 }, retryCount: 1, retryDelay: 1000, timeout: 12_000 }) });
    return verifyHistoricalBattle(makeClient('https://ethereum-sepolia-rpc.publicnode.com'),
        makeClient('https://rpc.sepolia.ethpandaops.io'), historical);
}
