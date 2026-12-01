import { randomBytes } from 'node:crypto';
import { encodeAbiParameters, getAddress, isHex, keccak256, parseAbiParameters, size, zeroAddress, toHex } from 'viem';
import { sepolia } from 'viem/chains';

export const PHASE = { waiting: 0, ready: 1, revealing: 2, finalized: 3, expired: 4 };
const ROSTER = [2n, 1n, 0n];
export const ROLES = {
    register: 'CHARTER_REGISTRAR_KEY', player: 'CHARTER_PLAYER_KEY',
    ward: 'CHARTER_WARD_KEY', finalize: 'CHARTER_FINALIZER_KEY'
};

export class SmokeError extends Error {}

export function check(condition, message) {
    if (!condition) throw new SmokeError(message);
}

export function address(value, label) {
    try {
        const normalized = getAddress(value);
        if (normalized !== zeroAddress) return normalized;
    } catch { /* Report the field name without its contents. */ }
    throw new SmokeError(`Invalid ${label}.`);
}

export function hex(value, bytes) {
    return typeof value === 'string' && isHex(value) && size(value) === bytes && value.length === 2 + 2 * bytes;
}

export async function verifyDeployment(client, manifest, abis) {
    check(await client.getChainId() === sepolia.id, 'RPC must report Sepolia (11155111).');
    check(manifest?.chainId === sepolia.id && manifest.rulesVersion === 1 &&
        manifest.fhevmSolidityVersion === '0.11.1' && hex(manifest.runtimeCodeHash, 32), 'Invalid deployment manifest.');
    const registry = address(manifest.address, 'registry address');
    const registrar = address(manifest.constructorArguments?.[0], 'registrar address');
    const code = await client.getCode({ address: registry });
    check(code && code !== '0x' && keccak256(code) === manifest.runtimeCodeHash, 'Registry bytecode does not match the manifest.');
    const read = (functionName, args = []) => client.readContract({
        address: registry, abi: abis.registry, functionName, args
    });
    check(await read('RULES_VERSION') === 1 && await read('registrar') === registrar,
        'Registry rules or registrar do not match the manifest.');
    return { client, registry, registrar, abi: abis.registry, encounterAbi: abis.encounter, read };
}

export async function createRun(deployment, player, rival) {
    check(new Set([deployment.registrar, player, rival]).size === 3,
        'The registrar and both participants must use distinct addresses.');
    const runId = toHex(randomBytes(32));
    const nonce = 0;
    const deadline = Number((await deployment.client.getBlock()).timestamp) + 3600;
    const snapshotCommitment = keccak256(encodeAbiParameters(
        parseAbiParameters('bytes32, uint256, address, uint32, bytes32, uint64, address, address, uint64, bool, uint64[3], uint64[3], bytes32, bytes32'),
        [keccak256(toHex('parallax-charter-smoke-v1')), BigInt(sepolia.id), deployment.registry, 1, runId,
            BigInt(nonce), player, rival, BigInt(deadline), true, ROSTER, ROSTER,
            keccak256(toHex('starting-roster smoke fixture')), toHex(randomBytes(32))]
    ));
    const encounterId = await deployment.read('encounterId', [runId, BigInt(nonce)]);
    return { chainId: sepolia.id, registry: deployment.registry, runId, nonce, encounterId, deadline,
        snapshotCommitment, player, rival };
}

export async function validateRun(deployment, run) {
    if (run?.format !== undefined) {
        check(run.format === 'parallax-campaign-v1', 'Unknown campaign run format.');
        const { validateCampaignRun } = await import('../../src/game/replay/CampaignRun.ts');
        run = validateCampaignRun(run);
    } else {
        check(run && !['playerRoster','rivalRoster','playerAttacks','snapshot'].some(key => key in run), 'Invalid legacy smoke record.');
    }
    check(run?.chainId === sepolia.id && run.registry === deployment.registry && run.nonce === 0 &&
        hex(run.runId, 32) && hex(run.encounterId, 32) && hex(run.snapshotCommitment, 32) &&
        Number.isSafeInteger(run.deadline) && run.deadline > 0, 'Run record does not match this Sepolia deployment.');
    const player = address(run.player, 'recorded player address');
    const rival = address(run.rival, 'recorded High Ward address');
    check(new Set([deployment.registrar, player, rival]).size === 3, 'Run record has conflicting signer addresses.');
    check(await deployment.read('encounterId', [run.runId, BigInt(run.nonce)]) === run.encounterId,
        'Recorded encounter ID does not match the registry.');
    return { ...run, player, rival };
}

export function validateSigner(command, signer, deployment, run, finalizer) {
    const expected = { register: deployment.registrar, player: run.player, ward: run.rival, finalize: finalizer }[command];
    check(signer === expected, 'Signer address does not match this operation.');
    if (command === 'finalize') {
        check(![deployment.registrar, run.player, run.rival].includes(signer), 'Use a separate finalizer signer.');
    }
}

export async function findBattle(deployment, run, recordedChild) {
    const child = await deployment.read('encounters', [run.encounterId]);
    if (!recordedChild && child === zeroAddress) return null;
    const battleAddress = address(child, 'canonical encounter address');
    if (recordedChild) {
        check(battleAddress === address(recordedChild, 'recorded child address'), 'Child address does not match the registry.');
    }
    const code = await deployment.client.getCode({ address: battleAddress });
    check(code && code !== '0x', 'Canonical encounter has no contract code.');
    const read = (functionName, args = [], blockNumber) => deployment.client.readContract({
        address: battleAddress, abi: deployment.encounterAbi, functionName, args, blockNumber
    });
    const fields = ['id', 'runId', 'rulesVersion', 'player', 'rival', 'deadline', 'snapshotCommitment', 'playerAttacks'];
    const expected = [run.encounterId, run.runId, 1, run.player, run.rival, BigInt(run.deadline), run.snapshotCommitment, run.playerAttacks ?? true];
    const values = await Promise.all(fields.map(field => read(field)));
    check(expected.every((value, index) => value === values[index]), 'Child contract configuration differs from the run record.');
    const counts = await Promise.all(['playerRoster', 'rivalRoster'].flatMap(field =>
        ROSTER.map((_, index) => read(field, [BigInt(index)]))));
    check(counts.every((count, index) => count === BigInt((index < 3 ? run.playerRoster : run.rivalRoster)?.[index % 3] ?? ROSTER[index % 3])), 'Child contract has unexpected rosters.');
    return { address: battleAddress, abi: deployment.encounterAbi, read, client: deployment.client };
}

export async function battleState(battle, confirmed = false) {
    const head = await battle.client.getBlockNumber({ cacheTime: 0 });
    const block = confirmed ? head - 1n : head;
    const [phase, player, ward] = await Promise.all(['phase', 'playerSubmitted', 'rivalSubmitted'].map(
        field => battle.read(field, [], block)
    ));
    check(Object.values(PHASE).includes(phase), 'Unknown contract phase.');
    return { phase, player, ward, block };
}

export async function register(deployment, run, transact) {
    const existing = await findBattle(deployment, run);
    if (existing) return existing;
    check((await deployment.client.getBlock()).timestamp < BigInt(run.deadline), 'Run deadline has elapsed. Use a new run file.');
    await transact('register', deployment.registry, deployment.abi, 'openEncounter', async () => [
        run.runId, BigInt(run.nonce), {
            player: run.player, rival: run.rival, snapshotCommitment: run.snapshotCommitment,
            deadline: BigInt(run.deadline), playerAttacks: run.playerAttacks ?? true, playerRoster: run.playerRoster?.map(BigInt) ?? ROSTER, rivalRoster: run.rivalRoster?.map(BigInt) ?? ROSTER
        }
    ]);
    const battle = await findBattle(deployment, run);
    check(battle, 'No child was registered for this run.');
    return battle;
}

export async function submit({ command, battle, deadline, encrypt, transact }) {
    const initial = await battleState(battle);
    if (!initial[command]) {
        check(initial.phase === PHASE.waiting, 'Encounter is not accepting orders.');
        check((await battle.client.getBlock()).timestamp < BigInt(deadline), 'Order deadline has elapsed.');
        await transact(command, battle.address, battle.abi, 'submitStance', encrypt);
    }
    const confirmed = await battleState(battle, true);
    check(confirmed[command], 'Order acceptance is not yet confirmed. Rerun with the same run file.');
    return confirmed;
}

export async function finalize({ battle, independentBattle, decrypt, transact, campaign = false }) {
    let state = await battleState(battle);
    check(state.player && state.ward, 'Both participant orders must be accepted before finalization.');
    if (state.phase === PHASE.ready) {
        const confirmed = await battleState(battle, true);
        check(confirmed.player && confirmed.ward, 'Wait for both orders to receive two confirmations.');
        await transact('compute', battle.address, battle.abi, 'compute', async () => []);
        state = await battleState(battle);
    }
    if (state.phase === PHASE.revealing) {
        const confirmed = await battleState(battle, true);
        check(confirmed.phase >= PHASE.revealing && confirmed.phase <= PHASE.finalized,
            'Wait for the result handle to receive two confirmations.');
        await transact('finalize', battle.address, battle.abi, 'finalize', async () => {
            const handle = await battle.read('resultHandle', [], confirmed.block);
            return decrypt(handle);
        });
    } else {
        check(state.phase === PHASE.finalized, 'Encounter phase cannot be finalized.');
    }
    const verified = await battleState(independentBattle, true);
    check(verified.phase === PHASE.finalized && verified.player && verified.ward,
        'Independent RPC has not confirmed finalization. Rerun with the same run file.');
    const result = await independentBattle.read('finalizedOutcome', [], verified.block);
    const primary = await battle.read('finalizedOutcome');
    check(primary === result, 'RPCs disagree on the finalized outcome.');
    check(campaign ? Number.isInteger(result) && result >= 0 && result <= 3 : result === 3, `Finalized outcome ${result} differs from the controlled vector (3).`);
    return result;
}
