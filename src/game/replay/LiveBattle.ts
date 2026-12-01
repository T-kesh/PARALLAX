import { isHash, toHex, type AbiEvent, type EIP1193Provider, type Hash } from 'viem';
import { makeCampaignRun, type FrozenCampaign } from './CampaignRun.ts';
import { CampaignSave, SaveConflict, type LiveRecord } from './CampaignSave.ts';
import { readLiveState, sepoliaClients, verifyFinalBattle, type VerifiedReplay } from './SepoliaReplay.ts';
import { reconcileSubmission, injectedWallet, submitOrder, switchSepolia, walletAccount } from './LiveWallet.ts';
import historical from './charter-battle.json' with {type: 'json'};
import type { BattleStance } from '../../world/Battle.ts';

export type LiveAction = 'connect' | 'switch' | 'refresh' | 'export' | 'receipt' | 'offline';
export interface LiveView { message: string; actions: LiveAction[]; choose: boolean }
export class LiveBattle {
    view: LiveView = {
        message: 'Connect the Marshal wallet on Sepolia. Orders are encrypted. Addresses, rosters, attacker, timing and outcome are public. Results can suggest a stance.',
        actions: ['connect', 'switch', 'offline'], choose: false
    };
    private epoch = 0;
    private busy = false;
    private expired = false;
    private provider?: EIP1193Provider;
    private save: CampaignSave;
    private snapshot: () => FrozenCampaign;
    private draw: () => void;
    private apply: (verified: VerifiedReplay) => void;
    private exit: () => void;
    private network: { readState: typeof readLiveState; verifyFinal: typeof verifyFinalBattle };
    constructor(save: CampaignSave, snapshot: () => FrozenCampaign, draw: () => void,
        apply: (verified: VerifiedReplay) => void, exit: () => void,
        network = { readState: readLiveState, verifyFinal: verifyFinalBattle }) {
        this.network = network;
        this.save = save; this.snapshot = snapshot; this.draw = draw; this.apply = apply; this.exit = exit;
        if (save.data.live) this.view = { message: 'Restoring the registered encounter.', actions: ['refresh'], choose: false };
    }
    private changed = () => {
        this.epoch++; this.busy = false;
        this.set('Wallet context changed. Check the registered Marshal account and Sepolia.', ['connect', 'switch', 'refresh']);
    };
    destroy() {
        this.epoch++;
        this.provider?.removeListener('accountsChanged', this.changed);
        this.provider?.removeListener('chainChanged', this.changed);
        this.provider = undefined;
    }
    private wallet() {
        if (!this.provider) {
            this.provider = injectedWallet();
            this.provider.on('accountsChanged', this.changed);
            this.provider.on('chainChanged', this.changed);
        }
        return this.provider;
    }
    private set(message: string, actions: LiveAction[], choose = false) {
        this.view = { message, actions, choose }; this.draw();
    }
    async action(action: LiveAction | BattleStance) {
        if (this.busy) return;
        const token = ++this.epoch, current = () => this.epoch === token;
        this.busy = true;
        try {
            let live = this.save.data.live;
            let candidate: Hash | undefined;
            if (action === 'offline' && (!live || this.expired)) {
                if (live) this.save.write({ ...this.save.data, live: undefined });
                this.exit(); return;
            }
            if (action === 'switch') { await switchSepolia(this.wallet()); if (!current()) return; }
            if (action === 'connect') {
                const player = await walletAccount(this.wallet(), true);
                if (!current()) return;
                if (live && player !== live.run.player) throw Error('Choose the account named in the registration.');
                if (!live) {
                    const run = makeCampaignRun(toHex(crypto.getRandomValues(new Uint8Array(32))), player,
                        historical.run.rival, Math.floor(Date.now() / 1000) + 86400, this.snapshot());
                    this.save.update({ run }); live = this.save.data.live;
                }
            }
            if (!live) {
                this.set('Connect the Marshal wallet to prepare the public registration file.', ['connect', 'switch', 'offline']); return;
            }
            if (JSON.stringify(live.run.snapshot) !== JSON.stringify(this.snapshot())) throw new SaveConflict('Campaign checkpoint differs from the registered encounter.');
            if (action === 'export') {
                const url = URL.createObjectURL(new Blob([JSON.stringify(live.run, null, 2)], { type: 'application/json' }));
                const a = document.createElement('a'); a.href = url; a.download = 'charter-' + live.run.runId.slice(2, 14) + '.json'; a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
            if (action === 'receipt') {
                const file = await chooseJournal();
                if (!current() || !file) return;
                if (file.size > 16384) throw Error('Choose the small public finalizer transaction journal.');
                const j = JSON.parse(await file.text());
                if (!current()) return;
                if (j.chainId !== live.run.chainId || j.runId !== live.run.runId || j.to !== live.child || !isHash(j.hash))
                    throw Error('The finalizer journal does not match this encounter.');
                candidate = j.hash;
            }
            if (action === 'assault' || action === 'maneuver' || action === 'guard') {
                this.set('Encrypting the order. Review the Sepolia transaction in your wallet.', []);
                await submitOrder(this.save, this.wallet(), action, current);
                if (!current()) return;
                live = this.save.data.live!;
            }
            await this.reconcile(live, current, candidate);
        } catch (error) {
            if (current()) {
                const msg = error instanceof Error && !('details' in error) ? error.message : 'Wallet or network request failed. Check account, network and battle status.';
                this.set(msg, error instanceof SaveConflict ? [] : this.save.data.live ? ['refresh', 'connect', 'switch'] : ['connect', 'switch', 'offline']);
            }
        } finally { if (current()) this.busy = false; }
    }
    private async reconcile(live: LiveRecord, current: () => boolean, candidate?: Hash) {
        this.set('Checking the finalized Sepolia encounter.', []);
        const evidence = await this.network.readState({ ...live.run, child: live.child });
        if (!current()) return;
        if (evidence.status !== 'state') {
            this.set(evidence.message, evidence.status === 'pending' ? ['refresh'] : []); return;
        }
        const { state, height, timestamp } = evidence;
        if (!state) {
            if (timestamp >= BigInt(live.run.deadline)) { this.expired = true; this.set('Registration expired. Return to local battle to continue. The public run is archived.', ['offline']); return; }
            this.set('Give the public run file to the registrar. After registration reaches finality, check status.', ['export', 'refresh']); return;
        }
        if (!live.child) { live = { ...live, child: state.child, registeredHeight: height.toString() }; this.save.update(live); }
        const prior = live.observed;
        if (prior && (height < BigInt(prior.height) || (height === BigInt(prior.height) && evidence.blockHash !== prior.blockHash))) {
            this.set('Waiting for both services to corroborate the saved checkpoint.', ['refresh']); return;
        }
        if (prior && (prior.phase > state.phase || (prior.marshal && !state.playerOrder) || (prior.ward && !state.wardOrder))) {
            this.set('Conflicting finalized order history. Campaign paused.', []); return;
        }
        if (!prior || prior.phase !== state.phase || prior.marshal !== state.playerOrder || prior.ward !== state.wardOrder) {
            live = { ...live, observed: { phase: state.phase, marshal: state.playerOrder, ward: state.wardOrder, height: height.toString(), blockHash: evidence.blockHash } };
            this.save.update(live);
        }
        if (state.phase === 4 || (state.phase === 0 && timestamp >= BigInt(live.run.deadline))) {
            this.expired = true; this.set('The order deadline expired. Return to local battle to continue. Both armies and the public record are preserved.', ['offline']); return;
        }
        if (state.phase === 0 && !state.playerOrder) {
            if (live.submission) {
                const recovery = await reconcileSubmission(live, evidence.blockHash, height);
                if (!current()) return;
                if (recovery === 'conflict') { this.set('Wallet receipt and finalized order slot disagree. Campaign paused.', []); return; }
                if (recovery === 'pending') { this.set('Wallet order unresolved. Its nonce is reserved. Check status for acceptance.', ['refresh']); return; }
                live = { ...live, submission: undefined }; this.save.update(live);
            }
            this.set(state.wardOrder ? 'High Ward has committed. Select your encrypted stance.' : 'Select your encrypted stance. High Ward submits independently.',
                ['connect', 'switch', 'refresh'], true); return;
        }
        if (state.phase !== 3) {
            const message = state.phase === 0 ? 'Marshal order accepted. Waiting for High Ward.' :
                state.phase === 1 ? 'Both orders accepted. The operator can compute the battle.' : 'Computation complete. Waiting for the public finalization proof.';
            this.set(message, ['refresh', 'export']); return;
        }
        let finalizationHash = live.finalizationHash ?? candidate;
        if (!finalizationHash && live.child) {
            // Discovery is a hint only. Both RPCs must subsequently verify the exact receipt against finalized state.
            const event = historical.abi.encounter.find(e => e.name === 'BattleFinalized') as AbiEvent;
            const from = height > 999n ? height - 999n : 0n;
            try {
                const logs = await sepoliaClients()[0].getLogs({ address: live.child, event, fromBlock: from, toBlock: height });
                if (!current()) return;
                if (logs.length === 1 && isHash(logs[0].transactionHash)) {
                    finalizationHash = logs[0].transactionHash;
                }
            } catch { if (!current()) return; }
        }
        if (!finalizationHash) {
            this.set('Battle finalized. Load the public finalize transaction journal from the operator to verify the result.', ['receipt', 'refresh']); return;
        }
        const verified = await this.network.verifyFinal(...sepoliaClients(), { ...historical, run: { ...live.run, child: live.child, finalizationHash } });
        if (!current()) return;
        if (verified.status !== 'verified') {
            this.set(verified.message, live.applied ? (verified.status === 'pending' ? ['refresh'] : []) : ['refresh','receipt']); return;
        }
        this.apply(verified);
    }
}
async function chooseJournal(): Promise<File | undefined> {
    const input = document.createElement('input'); input.type = 'file'; input.accept = '.json';
    return new Promise(resolve => { input.onchange = () => resolve(input.files?.[0]); input.oncancel = () => resolve(undefined); input.click(); });
}
