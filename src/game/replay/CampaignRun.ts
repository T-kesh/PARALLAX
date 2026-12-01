import { encodeAbiParameters, getAddress, isHash, keccak256, stringToHex, zeroAddress, type Address, type Hash } from 'viem';
import deployment from './charter-battle.json' with { type: 'json' };

export interface FrozenCampaign {
    chapter: string; version: number; seed: string; round: number; contested: number[]; attacker: 'player' | 'rival';
    playerRoster: number[]; rivalRoster: number[]; historyHash: Hash; objectiveClaimed: boolean;
}
export interface CampaignRun {
    format: 'parallax-campaign-v1'; chainId: number; registry: Address; runId: Hash; nonce: number;
    encounterId: Hash; snapshotCommitment: Hash; deadline: number; player: Address; rival: Address;
    playerAttacks: boolean; playerRoster: number[]; rivalRoster: number[]; snapshot: FrozenCampaign;
}
function demand(ok: unknown): asserts ok { if (!ok) throw Error('Invalid campaign encounter snapshot.'); }
export function validateRoster(counts: number[]) {
    demand(Array.isArray(counts) && counts.length === 3 && counts.every(n => Number.isSafeInteger(n) && n >= 0));
    const total = counts.reduce((a, b) => a + BigInt(b), 0n);
    demand(total > 0n && total <= BigInt(Number.MAX_SAFE_INTEGER));
}
export function makeCampaignRun(runId: Hash, playerAddress: string, wardAddress: string, deadline: number, input: FrozenCampaign): CampaignRun {
    const player = getAddress(playerAddress), rival = getAddress(wardAddress);
    demand(isHash(runId) && !/^0x0+$/.test(runId) && new Set([player, rival, deployment.registrar, zeroAddress]).size === 4);
    demand(Number.isSafeInteger(deadline) && deadline > 0 && input.chapter === 'broken-road-charter' &&
        input.version === 1 && input.seed === 'parallax-alpha-002' && Number.isSafeInteger(input.round) && input.round > 0 &&
        Array.isArray(input.contested) && input.contested.length === 2 && input.contested.every((n, i) =>
            Number.isInteger(n) && n >= 0 && n < [30, 24][i]) && ['player', 'rival'].includes(input.attacker) &&
        isHash(input.historyHash) && input.objectiveClaimed === false);
    validateRoster(input.playerRoster); validateRoster(input.rivalRoster);
    // Rebuild in canonical field order, independent of how an operator serializes JSON.
    const snapshot: FrozenCampaign = {
        chapter: input.chapter, version: input.version, seed: input.seed,
        round: input.round, contested: [...input.contested], attacker: input.attacker, playerRoster: [...input.playerRoster],
        rivalRoster: [...input.rivalRoster], historyHash: input.historyHash, objectiveClaimed: false
    };
    const { chainId } = deployment, registry = getAddress(deployment.registry);
    const encounterId = keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'address' }, { type: 'uint32' }, { type: 'bytes32' }, { type: 'uint64' }],
        [BigInt(chainId), registry, deployment.rulesVersion, runId, 0n]));
    const snapshotCommitment = keccak256(stringToHex(JSON.stringify(['parallax-campaign-v1', encounterId, player, rival, deadline, snapshot])));
    return {
        format: 'parallax-campaign-v1', chainId, registry, runId, nonce: 0, encounterId, snapshotCommitment, deadline,
        player, rival, playerAttacks: snapshot.attacker === 'player', playerRoster: snapshot.playerRoster, rivalRoster: snapshot.rivalRoster, snapshot
    };
}
export function validateCampaignRun(run: CampaignRun) {
    const clean = makeCampaignRun(run.runId, run.player, run.rival, run.deadline, run.snapshot);
    for (const key of Object.keys(clean) as (keyof CampaignRun)[]) {
        if (key !== 'snapshot') demand(JSON.stringify(clean[key]) === JSON.stringify(run[key]));
    }
    return clean;
}
