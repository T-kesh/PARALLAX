import { isAddress, isHash, type Address, type Hash } from 'viem';
import { validateCampaignRun, type CampaignRun } from './CampaignRun.ts';
import type { UnitTypeId } from '../../world/UnitArchetypes.ts';
import type { VerifiedReplay } from './SepoliaReplay.ts';

export type CampaignAction = { kind: 'step' | 'contact'; col: number; row: number } |
{ kind: 'round' | 'claim' } | { kind: 'recruit'; unit: UnitTypeId } |
{ kind: 'battle'; outcome: number; encounterId?: Hash };
export interface LiveRecord {
    run: CampaignRun; child?: Address; registeredHeight?: string; finalizationHash?: Hash;
    submission?: { nonce: number; hash?: Hash }; applied?: VerifiedReplay;
    observed?: { phase: number; marshal: boolean; ward: boolean; height: string; blockHash: Hash };
}
export interface CampaignData { version: 1; actions: CampaignAction[]; live?: LiveRecord }
const KEY = 'parallax.charter.campaign.v1';
export class SaveConflict extends Error { }
export class CampaignSave {
    private raw: string | null;
    private encounters: Record<string, LiveRecord> = {};
    data: CampaignData;
    private storage: Pick<Storage, 'getItem' | 'setItem'>;
    constructor(storage: Pick<Storage, 'getItem' | 'setItem'>) {
        this.storage = storage;
        this.raw = storage.getItem(KEY);
        try {
            const data = this.raw === null ? { version: 1, actions: [] } : JSON.parse(this.raw);
            if (data?.version !== 1 || !Array.isArray(data.actions) || data.actions.some((a: CampaignAction) => {
                if (!a || typeof a !== 'object') return true;
                switch (a.kind) {
                    case 'round': case 'claim': return false;
                    case 'step': case 'contact': return !Number.isInteger(a.col) || a.col < 0 || a.col >= 30 ||
                        !Number.isInteger(a.row) || a.row < 0 || a.row >= 24;
                    case 'recruit': return !['spear-infantry', 'archer', 'cavalry'].includes(a.unit);
                    case 'battle': return !Number.isInteger(a.outcome) || a.outcome < 0 || a.outcome > 3 ||
                        (a.encounterId !== undefined && !isHash(a.encounterId));
                    default: return true;
                }
            })) throw Error();
            if (data.actions.filter((a: CampaignAction) => a.kind === 'battle').length > 1) throw Error();
            if (data.activeEncounter !== undefined && !data.encounters) throw Error();
            if (data.encounters !== undefined) {
                if (data.encounters === null || typeof data.encounters !== 'object' || Array.isArray(data.encounters) ||
                    (data.activeEncounter !== undefined && (!isHash(data.activeEncounter) || !Object.prototype.hasOwnProperty.call(data.encounters, data.activeEncounter)))) throw Error();
                for (const [id, record] of Object.entries(data.encounters) as [string, LiveRecord][]) {
                    if (!isHash(id) || validateCampaignRun(record.run).encounterId !== id) throw Error();
                }
                this.encounters = data.encounters;
                data.live = data.activeEncounter ? this.encounters[data.activeEncounter] : undefined;
            }
            const live = data.live as LiveRecord | undefined;
            if (live !== undefined) {
                validateCampaignRun(live.run);
                if ((live.child !== undefined && !isAddress(live.child)) ||
                    (live.registeredHeight !== undefined && !/^[0-9]+$/.test(live.registeredHeight)) ||
                    (live.finalizationHash !== undefined && !isHash(live.finalizationHash)) ||
                    (live.submission && (!Number.isSafeInteger(live.submission.nonce) || live.submission.nonce < 0 ||
                        (live.submission.hash !== undefined && !isHash(live.submission.hash)))) ||
                    (live.observed && (!Number.isInteger(live.observed.phase) || live.observed.phase < 0 || live.observed.phase > 4 ||
                        typeof live.observed.marshal !== 'boolean' || typeof live.observed.ward !== 'boolean' ||
                        !/^[0-9]+$/.test(live.observed.height) || !isHash(live.observed.blockHash))) ||
                    (live.applied && !matchesLive(live, live.applied))) throw Error();
            }
            this.data = { version: 1, actions: data.actions, live };
        } catch { throw new SaveConflict('Incompatible campaign save. The original data has been preserved.'); }
    }
    write(next: CampaignData) {
        if (this.storage.getItem(KEY) !== this.raw) throw new SaveConflict('Another tab changed the campaign. Reload to resume.');
        const encounters = next.live ? { ...this.encounters, [next.live.run.encounterId]: next.live } : this.encounters;
        const raw = JSON.stringify({ version: next.version, actions: next.actions, activeEncounter: next.live?.run.encounterId, encounters });
        this.storage.setItem(KEY, raw);
        this.raw = raw; this.encounters = encounters; this.data = next;
    }
    append(...actions: CampaignAction[]) {
        this.write({ ...this.data, actions: [...this.data.actions, ...actions] });
    }
    update(live: LiveRecord) {
        if (this.data.live && this.data.live.run.encounterId !== live.run.encounterId) throw new SaveConflict('Encounter binding changed.');
        this.write({ ...this.data, live });
    }
    recordResult(result: VerifiedReplay) {
        const live = this.data.live;
        const tx = result?.binding?.transactionHash;
        if (!live || !isHash(tx) || !matchesLive({ ...live, finalizationHash: live.finalizationHash ?? tx }, result)) throw new SaveConflict('Verified result belongs to a different encounter.');
        if (live.applied) {
            if (JSON.stringify(result) !== JSON.stringify(live.applied)) throw new SaveConflict('Conflicting finalized result.');
            return;
        }
        this.write({
            ...this.data, live: { ...live, finalizationHash: tx, applied: result }, actions: [...this.data.actions,
            { kind: 'battle', outcome: result.outcome, encounterId: live.run.encounterId }]
        });
    }
}
function matchesLive(live: LiveRecord, result: VerifiedReplay) {
    const b = result?.binding, r = live.run;
    return result?.status === 'verified' && b && Number.isInteger(result.outcome) && result.outcome >= 0 && result.outcome <= 3 &&
        b.chainId === r.chainId && b.rulesVersion === 1 && b.registry === r.registry && b.runId === r.runId &&
        b.encounterId === r.encounterId && b.child === live.child && b.commitment === r.snapshotCommitment &&
        b.transactionHash === live.finalizationHash && isHash(result.finalizationBlockHash) && /^[1-9]\d*$/.test(result.finalizationBlock);
}
