import {
    createWalletClient, custom, encodeFunctionData, getAddress, isHash, isHex, numberToHex,
    TransactionReceiptNotFoundError, type Abi, type Address, type EIP1193Provider, type Hash, type Hex
} from 'viem';
import { sepolia } from 'viem/chains';
import { BATTLE_STANCES, type BattleStance } from '../../world/Battle.ts';
import { readLiveState, sepoliaClients } from './SepoliaReplay.ts';
import { CampaignSave, type LiveRecord } from './CampaignSave.ts';
import abi from './submit-stance.json' with { type: 'json' };

export function injectedWallet(): EIP1193Provider {
    const provider = (window as Window & { ethereum?: EIP1193Provider }).ethereum;
    if (!provider?.request || !provider.on || !provider.removeListener) throw Error('Install or enable an Ethereum browser wallet.');
    return provider;
}
export async function walletAccount(provider: EIP1193Provider, connect = false) {
    const accounts = await provider.request({ method: connect ? 'eth_requestAccounts' : 'eth_accounts' });
    if (!accounts[0]) throw Error('Connect the registered Marshal wallet.');
    if (BigInt(await provider.request({ method: 'eth_chainId' })) !== BigInt(sepolia.id)) throw Error('Switch the wallet to Sepolia.');
    return getAddress(accounts[0]);
}
async function encrypt(provider: EIP1193Provider, player: Address, child: Address, stance: BattleStance) {
    const [{ ZamaSDK, memoryStorage }, { createConfig }, { web }, { sepolia: chain }] = await Promise.all([
        import('@zama-fhe/sdk'), import('@zama-fhe/sdk/viem'), import('@zama-fhe/sdk/web'), import('@zama-fhe/sdk/chains')
    ]);
    const sdk = new ZamaSDK(createConfig({
        chains: [chain], publicClient: sepoliaClients()[0],
        walletClient: createWalletClient({ chain: sepolia, transport: custom(provider, { retryCount: 0 }), account: player }),
        storage: memoryStorage, relayers: { [chain.id]: web() }
    }));
    try {
        const index = BATTLE_STANCES.indexOf(stance);
        if (index < 0) throw Error('Unknown stance.');
        const encrypted = await sdk.encrypt({ contractAddress: child, userAddress: player, values: [{ type: 'euint8', value: BigInt(index) }] });
        const handle = encrypted.encryptedValues[0], proof = encrypted.inputProof;
        if (encrypted.encryptedValues.length !== 1 || !isHash(handle) || !isHex(proof) || proof.length <= 2 ||
            proof.length % 2) throw Error('Zama returned an invalid encrypted order.');
        return [handle, proof] as const;
    } finally { sdk.terminate(); }
}
export async function submitOrder(save: CampaignSave, provider: EIP1193Provider, stance: BattleStance,
    current: () => boolean, inspect = readLiveState, encryptOrder = encrypt) {
    const live = save.data.live;
    if (!live?.child || live.submission || live.applied) throw Error('An order is unresolved or the encounter is unavailable.');
    const { child, run } = live;
    const check = () => { if (!current() || save.data.live !== live) throw Error('The wallet or encounter changed. Refresh battle status.'); };
    const accountCheck = async () => {
        if (await walletAccount(provider) !== run.player) throw Error('Select the registered Marshal account.');
        check();
    };
    const slotCheck = async () => {
        const result = await inspect({ ...run, child });
        check();
        if (result.status !== 'state') throw Error(result.message);
        if (!result.state || result.state.phase !== 0 || result.state.playerOrder || result.timestamp >= BigInt(run.deadline) ||
            Date.now() >= run.deadline * 1000) throw Error('The encounter is no longer accepting this order.');
    };
    await accountCheck(); await slotCheck();
    let args: readonly [Hex, Hex];
    try { args = await encryptOrder(provider, run.player, child, stance); }
    catch { throw Error('Order encryption failed. Check the Sepolia relayer and try again.'); }
    check();
    const data = encodeFunctionData({ abi: abi as Abi, functionName: 'submitStance', args });
    await slotCheck();
    const nonce = Number(BigInt(await provider.request({ method: 'eth_getTransactionCount', params: [run.player, 'pending'] })));
    if (!Number.isSafeInteger(nonce) || nonce < 0) throw Error('Invalid wallet nonce.');
    await accountCheck();
    check();
    // Durable intent precedes the only broadcasting request. Never auto-repeat it.
    const pending = { ...live, submission: { nonce } };
    save.update(pending);
    let hash: Hash;
    try {
        hash = await provider.request({
            method: 'eth_sendTransaction', params: [{
                from: run.player, to: child, data,
                nonce: numberToHex(nonce), chainId: numberToHex(sepolia.id)
            }]
        });
    } catch (error) {
        if (current() && save.data.live === pending && (error as { code?: number })?.code === 4001) {
            save.update({ ...live, submission: undefined });
            throw Error('Wallet confirmation declined. Your order remains open.');
        }
        throw Error('Wallet submission is uncertain. Check status before another order.');
    }
    if (current() && save.data.live === pending && isHash(hash)) save.update({ ...pending, submission: { nonce, hash } });
}
/** Called only after both RPCs report an empty player slot at this finalized block. */
export async function reconcileSubmission(live: LiveRecord, blockHash: Hash, height: bigint, clients = sepoliaClients()) {
    const intent = live.submission;
    if (!intent) throw Error('Missing wallet intent.');
    const counts = await Promise.all(clients.map(c =>
        c.getTransactionCount({ address: live.run.player, blockHash, requireCanonical: true })));
    if (counts[0] !== counts[1]) return 'conflict';
    const consumed = counts[0] > intent.nonce;
    const hash = intent.hash;
    if (!hash) return consumed ? 'consumed' : 'pending';
    const receipts = await Promise.all(clients.map(async c => {
        try { return await c.getTransactionReceipt({ hash }); }
        catch (error) { if (error instanceof TransactionReceiptNotFoundError) return null; throw error; }
    }));
    if (receipts.every(r => !r)) return consumed ? 'consumed' : 'pending';
    if (receipts.some(r => !r || r.blockNumber > height)) return 'pending';
    const receipt = receipts[0]!;
    if (!receipts.every(r => r && r.blockNumber === receipt.blockNumber && r.blockHash === receipt.blockHash &&
        r.transactionIndex === receipt.transactionIndex && r.status === receipt.status && r.transactionHash === hash &&
        r.to?.toLowerCase() === live.child?.toLowerCase() && r.from.toLowerCase() === live.run.player.toLowerCase())) return 'conflict';
    const blocks = await Promise.all(clients.map(c => c.getBlock({ blockNumber: receipt.blockNumber })));
    if (!blocks.every(b => b.number === receipt.blockNumber && b.hash === receipt.blockHash &&
        b.transactions[receipt.transactionIndex] === hash)) return 'conflict';
    return consumed && receipt.status === 'reverted' ? 'consumed' : 'conflict';
}
export async function switchSepolia(provider: EIP1193Provider) {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: numberToHex(sepolia.id) as Hex }] });
}
