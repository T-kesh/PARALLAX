import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
    createPublicClient, createWalletClient, encodeFunctionData, http, isHex, keccak256,
    TransactionReceiptNotFoundError
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { ZamaSDK, memoryStorage } from '@zama-fhe/sdk';
import { node } from '@zama-fhe/sdk/node';
import { sepolia as zamaSepolia } from '@zama-fhe/sdk/chains';
import { createConfig } from '@zama-fhe/sdk/viem';
import {
    PHASE, ROLES, SmokeError, address, battleState, check, createRun, finalize, findBattle,
    hex, register, submit, validateRun, validateSigner, verifyDeployment
} from './sepolia-battle.mjs';

const CONFIRMATIONS = 2;
const WAIT_MS = 120_000;
const ARTIFACTS = new URL('../artifacts/src/CharterBattle.sol/', import.meta.url);
const USAGE = 'Usage: npm run smoke:sepolia -- <register|player|ward|finalize|inspect> <deployment.json> <run.json> [--send] [--resume] [--retry]';

export function parseArgs([command, manifest, runFile, ...flags]) {
    if (command === '--help' && manifest === undefined) return null;
    const writes = Object.hasOwn(ROLES, command);
    check((writes || command === 'inspect') && manifest && runFile && !manifest.startsWith('-') &&
        !runFile.startsWith('-') && resolve(manifest) !== resolve(runFile), USAGE);
    const options = new Set(flags);
    check(options.size === flags.length && flags.every(flag =>
        writes && (flag === '--send' || flag === '--retry' || (command === 'register' && flag === '--resume'))), USAGE);
    check(!writes || options.has('--send'), 'This operation requires --send to authorize a Sepolia transaction.');
    check(command !== 'register' || !options.has('--retry') || options.has('--resume'), 'Use --resume with --retry for registration.');
    return { command, manifest, runFile, resume: options.has('--resume'), retry: options.has('--retry') };
}

function rpcUrl(value, label) {
    try {
        const url = new URL(value);
        if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
    } catch { /* The error should identify only the variable. */ }
    throw new SmokeError(`Set ${label} to a valid Sepolia HTTP RPC URL.`);
}

export function readEnv(command, env) {
    const independent = command === 'inspect' || command === 'finalize'
        ? rpcUrl(env.SEPOLIA_VERIFY_RPC_URL, 'SEPOLIA_VERIFY_RPC_URL') : undefined;
    if (command === 'inspect') return { rpc: independent };
    const rpc = rpcUrl(env.SEPOLIA_RPC_URL, 'SEPOLIA_RPC_URL');
    check(rpc !== independent, 'Use a different, independent RPC endpoint for verification.');
    const keyName = ROLES[command];
    const key = env[keyName];
    check(hex(key, 32), `Set ${keyName} to this operator's signer key.`);
    let account;
    try {
        account = privateKeyToAccount(key);
    } catch {
        throw new SmokeError(`Invalid ${keyName}.`);
    }
    const config = { rpc, independent, account };
    if (command === 'register') {
        config.player = address(env.CHARTER_PLAYER_ADDRESS, 'CHARTER_PLAYER_ADDRESS');
        config.rival = address(env.CHARTER_WARD_ADDRESS, 'CHARTER_WARD_ADDRESS');
    }
    if (command === 'finalize') config.finalizer = address(env.CHARTER_FINALIZER_ADDRESS, 'CHARTER_FINALIZER_ADDRESS');
    return config;
}

async function json(path, optional = false) {
    try {
        return JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
        if (optional && error.code === 'ENOENT') return undefined;
        throw new SmokeError('Could not read a required JSON record. Check the paths and preserve existing run records.');
    }
}

async function writeNew(path, data) {
    try {
        await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx', flush: true });
    } catch {
        throw new SmokeError('Could not exclusively save the run or transaction record. Check the directory and existing files.');
    }
}

async function confirmedReceipt(client, hash) {
    try {
        return await client.waitForTransactionReceipt({
            hash, confirmations: CONFIRMATIONS, checkReplacement: false, timeout: WAIT_MS
        });
    } catch {
        throw new SmokeError(`Transaction ${hash} is unresolved. Keep the run files and check its receipt before retrying.`);
    }
}

export function transactionRunner({ client, wallet, account, runFile, runId, retry, log = console.log }) {
    return async (action, to, abi, functionName, args) => {
        let attempt = 1;
        let record;
        let path;
        do {
            path = `${runFile}.${action}.${attempt++}.json`;
            record = await json(path, true);
            if (!record) break;
            check(record.runId === runId && record.to === to && record.sender === account.address &&
                record.chainId === sepolia.id && hex(record.hash, 32) && Number.isSafeInteger(record.nonce) &&
                record.nonce >= 0, 'Transaction journal does not match this run or signer.');
            let seen;
            try {
                seen = await client.getTransactionReceipt({ hash: record.hash });
            } catch (error) {
                if (!(error instanceof TransactionReceiptNotFoundError)) {
                    throw new SmokeError('Could not reconcile the saved transaction. Retry the RPC read first.');
                }
            }
            if (seen) {
                const receipt = await confirmedReceipt(client, record.hash);
                if (receipt.status === 'success') {
                    log(`${action} confirmed ${record.hash}`);
                    return receipt;
                }
                check(retry, `Transaction ${record.hash} reverted. Review the cause before using --retry.`);
            } else {
                const finalizedNonce = await client.getTransactionCount({ address: account.address, blockTag: 'finalized' });
                check(finalizedNonce > record.nonce,
                    `Transaction ${record.hash} is unresolved. The saved nonce is still usable, so no replacement was sent.`);
                check(retry, `Nonce for transaction ${record.hash} was consumed. Review the replacement before using --retry.`);
            }
        } while (record);

        const data = encodeFunctionData({ abi, functionName, args: await args() });
        let request;
        try {
            request = await wallet.prepareTransactionRequest({ account, chain: sepolia, to, data });
        } catch {
            throw new SmokeError(`${action} could not be estimated. Check account funds and on-chain phase.`);
        }
        check(request.chainId === sepolia.id && Number.isSafeInteger(request.nonce) && request.nonce >= 0,
            'Prepared transaction has the wrong chain or nonce.');
        const serializedTransaction = await wallet.signTransaction(request);
        const hash = keccak256(serializedTransaction);
        await writeNew(path, { chainId: sepolia.id, runId, to, sender: account.address, nonce: request.nonce, hash });
        log(`${action} signed ${hash}`);
        try {
            check(await client.sendRawTransaction({ serializedTransaction }) === hash, 'RPC returned a different transaction hash.');
        } catch {
            throw new SmokeError(`Broadcast of ${hash} is uncertain. Keep the journal and reconcile before retrying.`);
        }
        const receipt = await confirmedReceipt(client, hash);
        check(receipt.status === 'success', `Transaction ${hash} reverted. Inspect its receipt before retrying.`);
        log(`${action} confirmed ${hash}`);
        return receipt;
    };
}

function transport(url) {
    return http(url, { retryCount: 0, timeout: 15_000 });
}

const readClient = url => createPublicClient({ chain: sepolia, transport: transport(url) });

async function useZama(client, wallet, url, operation, failure) {
    let sdk;
    try {
        const chain = { ...zamaSepolia, network: url };
        sdk = new ZamaSDK(createConfig({
            chains: [chain], publicClient: client, walletClient: wallet,
            storage: memoryStorage, relayers: { [chain.id]: node() }
        }));
        return await operation(sdk);
    } catch {
        throw new SmokeError(failure);
    } finally {
        sdk?.terminate();
    }
}

function printPhase(battle, state) {
    const phase = Object.keys(PHASE).find(name => PHASE[name] === state.phase);
    console.log(`Child ${battle.address} phase=${phase} playerAccepted=${state.player} wardAccepted=${state.ward}`);
}

function isProof(value) {
    return typeof value === 'string' && isHex(value) && value.length > 2 && value.length % 2 === 0;
}

export async function main(args, env) {
    const commandLine = parseArgs(args);
    if (!commandLine) return console.log(USAGE);
    const { command, manifest: manifestPath, runFile, resume, retry } = commandLine;
    const settings = readEnv(command, env);
    const client = readClient(settings.rpc);
    const manifest = await json(manifestPath);
    const abis = {
        registry: (await json(new URL('CharterBattle.json', ARTIFACTS))).abi,
        encounter: (await json(new URL('CharterBattleEncounter.json', ARTIFACTS))).abi
    };
    const deployment = await verifyDeployment(client, manifest, abis);
    const wallet = settings.account && createWalletClient({
        account: settings.account, chain: sepolia, transport: transport(settings.rpc)
    });
    const childPath = `${runFile}.child.json`;
    let run;
    if (command === 'register' && !resume) {
        validateSigner(command, settings.account.address, deployment, {});
        run = await createRun(deployment, settings.player, settings.rival);
        await writeNew(runFile, run);
    } else {
        run = await validateRun(deployment, await json(runFile));
    }
    console.log(`Registry ${deployment.registry} encounter ${run.encounterId}`);
    if (settings.account) validateSigner(command, settings.account.address, deployment, run, settings.finalizer);
    const transact = transactionRunner({ client, wallet, account: settings.account, runFile, runId: run.runId, retry });
    const childRecord = await json(childPath, command === 'register');
    if (childRecord) check(childRecord.encounterId === run.encounterId, 'Child record belongs to a different encounter.');

    if (command === 'register') {
        check(run.player === settings.player && run.rival === settings.rival, 'Participant configuration differs from the saved run.');
        const battle = childRecord
            ? await findBattle(deployment, run, address(childRecord.address, 'recorded child address'))
            : await register(deployment, run, transact);
        const state = await battleState(battle, true);
        if (!childRecord) await writeNew(childPath, { encounterId: run.encounterId, address: battle.address });
        printPhase(battle, state);
        return;
    }
    const childAddress = address(childRecord.address, 'recorded child address');
    const battle = await findBattle(deployment, run, childAddress);
    if (command === 'inspect') {
        const state = await battleState(battle, true);
        printPhase(battle, state);
        if (state.phase === PHASE.finalized) {
            const result = await battle.read('finalizedOutcome', [], state.block);
            console.log(`Public finalized outcome ${result}`);
            check(run.format ? Number.isInteger(result) && result >= 0 && result <= 3 : result === 3, 'Finalized outcome differs from the controlled vector (3).');
        }
        return;
    }

    const zama = (operation, failure) => useZama(client, wallet, settings.rpc, operation, failure);
    if (command === 'player' || command === 'ward') {
        const state = await submit({ command, battle, deadline: run.deadline, transact, encrypt: async () => {
            check(/^[012]$/.test(env.CHARTER_STANCE ?? ''), 'Set CHARTER_STANCE to an integer from 0 through 2 in this process.');
            const payload = await zama(sdk => sdk.encrypt({
                contractAddress: battle.address, userAddress: settings.account.address,
                values: [{ type: 'euint8', value: BigInt(env.CHARTER_STANCE) }]
            }), 'Zama input encryption failed. Check the Sepolia relayer and retry the same command.');
            check(payload.encryptedValues?.length === 1 && hex(payload.encryptedValues[0], 32) && isProof(payload.inputProof),
                'Zama returned an unexpected encrypted input payload. No submission was made.');
            return [payload.encryptedValues[0], payload.inputProof];
        } });
        printPhase(battle, state);
        return;
    }

    const independent = await verifyDeployment(readClient(settings.independent), manifest, abis);
    const independentBattle = await findBattle(independent, run, childAddress);
    const result = await finalize({ battle, independentBattle, transact, campaign: Boolean(run.format), decrypt: async handle => {
        const proof = await zama(sdk => sdk.decryption.decryptPublicValues([handle]),
            'Zama public decryption is unavailable. Allow the result handle to propagate and rerun finalization.');
        check(hex(proof.abiEncodedClearValues, 32) && isProof(proof.decryptionProof),
            'Zama returned an unexpected public proof payload. No finalization was submitted.');
        return [proof.abiEncodedClearValues, proof.decryptionProof];
    } });
    console.log(`Child ${battle.address} phase=finalized independently verified outcome=${result}`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    main(process.argv.slice(2), process.env).catch(error => {
        // Library errors can embed calldata, proofs, RPC URLs or other credentials.
        console.error(error instanceof SmokeError ? error.message :
            'Sepolia operation failed. Check RPC connectivity, deployment and run records, and any saved transaction hash.');
        process.exitCode = 1;
    });
}
