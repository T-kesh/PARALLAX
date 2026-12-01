const assert = require('node:assert/strict');
const { ethers, fhevm, network } = require('hardhat');
const { FhevmType } = require('@fhevm/hardhat-plugin');

const MAX = Number.MAX_SAFE_INTEGER;
const UNIT_TYPES = ['spear-infantry', 'archer', 'cavalry'];
const INITIAL = [2, 1, 0];
const RUN = ethers.id('test campaign run');
const PHASE = { waiting: 0n, ready: 1n, awaitingProof: 2n, finalized: 3n, expired: 4n };

function units(counts) {
    return counts.flatMap((quantity, index) => quantity ? [{ unitType: UNIT_TYPES[index], quantity }] : []);
}

function decodeOutcome(outcome, playerRoster, rivalRoster) {
    const playerWon = Boolean(outcome & 1n);
    const winnerUnits = units(playerWon ? playerRoster : rivalRoster);
    const winnerLosses = outcome & 2n ? [{ ...winnerUnits[0], quantity: 1 }] : [];
    return {
        winner: playerWon ? 'player' : 'rival',
        playerLosses: playerWon ? winnerLosses : units(playerRoster),
        rivalLosses: playerWon ? units(rivalRoster) : winnerLosses
    };
}

describe('CharterBattle on Zama’s Hardhat mock', function () {
    let registrar, player, rival, observer, registry, battleFactory;
    let resolveBattle, stances;
    let nonce = 0;

    before(async function () {
        assert.equal(fhevm.isMock, true);
        ({ resolveBattle, BATTLE_STANCES: stances } = await import('../../src/world/Battle.ts'));
        [registrar, player, rival, observer] = await ethers.getSigners();
        battleFactory = await ethers.getContractFactory('CharterBattleEncounter');
        registry = await ethers.deployContract('CharterBattle', [registrar.address]);
        await registry.waitForDeployment();
    });

    async function setup(overrides = {}) {
        const { timestamp } = await ethers.provider.getBlock('latest');
        return {
            player: player.address, rival: rival.address,
            snapshotCommitment: ethers.hexlify(ethers.randomBytes(32)),
            deadline: timestamp + 600, playerAttacks: true,
            playerRoster: INITIAL, rivalRoster: INITIAL, ...overrides
        };
    }

    async function open(encounterSetup, run = RUN, sequence = ++nonce) {
        await (await registry.openEncounter(run, sequence, encounterSetup)).wait();
        const id = await registry.encounterId(run, sequence);
        return battleFactory.attach(await registry.encounters(id));
    }

    async function rejectsCustom(action, contract, errorName) {
        const selector = contract.interface.getError(errorName).selector;
        await assert.rejects(action, error => error.data === selector);
    }

    async function encrypt(battle, signer, code, width = 8) {
        const input = fhevm.createEncryptedInput(await battle.getAddress(), signer.address);
        if (width === 8) input.add8(code);
        else input.add16(code);
        const { handles, inputProof } = await input.encrypt();
        return [ethers.hexlify(handles[0]), ethers.hexlify(inputProof)];
    }

    async function submit(battle, signer, code) {
        const payload = await encrypt(battle, signer, code);
        await (await battle.connect(signer).submitStance(...payload)).wait();
        return payload[0];
    }

    async function compute(battle) {
        const receipt = await (await battle.connect(observer).compute()).wait();
        const proof = await fhevm.publicDecrypt([await battle.resultHandle()]);
        return { proof, receipt };
    }

    function finalize(battle, proof) {
        return battle.connect(observer).finalize(proof.abiEncodedClearValues, proof.decryptionProof);
    }

    async function verifyVector(playerCode, rivalCode, overrides = {}) {
        const frozen = await setup(overrides);
        const battle = await open(frozen);
        const playerStance = stances[playerCode] ?? 'guard';
        const rivalStance = stances[rivalCode] ?? 'guard';
        const expected = resolveBattle({
            encounterId: 1, contestedHex: { col: 16, row: 8 },
            attacker: frozen.playerAttacks ? 'player' : 'rival',
            player: { stance: playerStance, units: units(frozen.playerRoster) },
            rival: { stance: rivalStance, units: units(frozen.rivalRoster) }
        });

        await submit(battle, rival, rivalCode);
        await submit(battle, player, playerCode);
        const { proof } = await compute(battle);
        await (await finalize(battle, proof)).wait();
        const outcome = await battle.finalizedOutcome();
        const { encounterId: _localId, ...expectedResult } = expected;
        assert.deepEqual(decodeOutcome(outcome, frozen.playerRoster, frozen.rivalRoster), expectedResult);
    }

    for (const playerAttacks of [true, false]) {
        for (const p of [0, 1, 2]) {
            for (const r of [0, 1, 2]) {
                it(`matches M7 for ${p} vs ${r} with ${playerAttacks ? 'player' : 'rival'} attacking`, async function () {
                    await verifyVector(p, r, { playerAttacks });
                });
            }
        }
    }

    for (const [name, p, r, playerRoster, rivalRoster] of [
        ['a tie at margin 0 with no spears', 0, 0, [0, 2, 0], [2, 0, 0]],
        ['a winner casualty at margin 3', 0, 0, [2, 0, 0], [1, 0, 0]],
        ['no winner casualty at margin 4', 0, 0, [2, 0, 1], [2, 0, 0]],
        ['a single-unit winner at margin 1', 0, 0, [0, 0, 1], [0, 1, 0]],
        ['two cavalry and their Maneuver bonus', 2, 2, [0, 0, 2], [3, 0, 0]],
        ['Maneuver against Guard with cavalry', 2, 1, [0, 0, 2], [3, 1, 0]],
        ['the Charter recruit and a close battle', 1, 1, [3, 1, 0], INITIAL],
        ['a cavalry-first winner casualty', 0, 0, [0, 0, 2], [0, 2, 0]],
        ['the maximum base score, stance bonus and counter', 2, 1, [0, 0, MAX], [MAX, 0, 0]],
        ['a tie at the maximum roster size', 2, 2, [0, 0, MAX], [0, 0, MAX]],
        ['a malformed player byte of 3', 3, 0, INITIAL, INITIAL],
        ['a malformed rival byte of 255', 2, 255, INITIAL, INITIAL]
    ]) {
        it(`matches M7 for ${name}`, async function () {
            await verifyVector(p, r, { playerRoster, rivalRoster });
        });
    }

    it('has one registrar and one canonical encounter for each run and nonce', async function () {
        const frozen = await setup();
        const sequence = ++nonce;
        await rejectsCustom(registry.connect(observer).openEncounter(RUN, sequence, frozen), registry, 'Unauthorized');
        await rejectsCustom(registry.openEncounter(ethers.ZeroHash, sequence, frozen), registry, 'InvalidRegistration');
        const battle = await open(frozen, RUN, sequence);
        assert.equal(await battle.id(), await registry.encounterId(RUN, sequence));
        assert.equal(await battle.runId(), RUN);
        assert.equal(await battle.rulesVersion(), 1n);
        assert.equal(await battle.snapshotCommitment(), frozen.snapshotCommitment);
        assert.equal(await battle.playerRoster(1), 1n);
        assert.equal(await battle.rivalRoster(0), 2n);
        await rejectsCustom(registry.openEncounter(RUN, sequence, { ...frozen, playerAttacks: false }), registry, 'EncounterExists');

        const separate = await open(frozen, ethers.id('second run'), sequence);
        assert.notEqual(await separate.getAddress(), await battle.getAddress());
        assert.notEqual(await separate.id(), await battle.id());
    });

    it('rejects invalid participant addresses, commitments, deadlines and rosters', async function () {
        await assert.rejects(ethers.deployContract('CharterBattle', [ethers.ZeroAddress]));
        for (const invalid of [
            { player: ethers.ZeroAddress }, { rival: ethers.ZeroAddress }, { rival: player.address },
            { deadline: 1 }, { snapshotCommitment: ethers.ZeroHash }
        ]) {
            await rejectsCustom(registry.openEncounter(RUN, ++nonce, await setup(invalid)), battleFactory, 'InvalidSetup');
        }
        for (const invalid of [
            { playerRoster: [0, 0, 0] }, { rivalRoster: [MAX, 1, 0] },
            { playerRoster: [1n << 63n, 1n << 63n, 0] }
        ]) {
            await rejectsCustom(registry.openEncounter(RUN, ++nonce, await setup(invalid)), battleFactory, 'InvalidRoster');
        }
    });

    it('checks sender, destination, encrypted type and proof before locking a slot', async function () {
        const battle = await open(await setup());
        const other = await open(await setup());
        const input = await encrypt(battle, player, 0);
        const foreign = await encrypt(other, player, 1);
        const wrongType = await encrypt(battle, player, 2, 16);
        const independentInput = await encrypt(battle, player, 2);

        await rejectsCustom(battle.connect(observer).submitStance(...input), battle, 'UnauthorizedParticipant');
        await rejectsCustom(battle.connect(player).submitStance(input[0], '0x'), battle, 'EmptyInputProof');
        await assert.rejects(battle.connect(rival).submitStance(...input));
        await assert.rejects(battle.connect(player).submitStance(...wrongType));
        await assert.rejects(battle.connect(player).submitStance(...foreign));
        await assert.rejects(battle.connect(player).submitStance(input[0], '0x1234'));
        await assert.rejects(battle.connect(player).submitStance(input[0], independentInput[1]));
        assert.equal(await battle.playerSubmitted(), false);
        assert.equal(await battle.rivalSubmitted(), false);

        await (await battle.connect(player).submitStance(...input)).wait();
        assert.equal(await battle.playerSubmitted(), true);
        await rejectsCustom(battle.connect(player).submitStance(...independentInput), battle, 'OrderLocked');
        await rejectsCustom(battle.connect(rival).submitStance(...input), battle, 'InputAlreadyUsed');
        await assert.rejects(other.connect(player).submitStance(...input));
        assert.equal(await other.playerSubmitted(), false);
    });

    it('allows expiry at the deadline after one order and records no result', async function () {
        const frozen = await setup();
        const battle = await open(frozen);
        const rivalInput = await encrypt(battle, rival, 2);
        await rejectsCustom(battle.compute(), battle, 'WrongPhase');
        await rejectsCustom(battle.expire(), battle, 'DeadlinePending');
        await network.provider.send('evm_setNextBlockTimestamp', [frozen.deadline - 1]);
        await submit(battle, player, 0);
        await network.provider.send('evm_setNextBlockTimestamp', [frozen.deadline]);
        await rejectsCustom(battle.connect(rival).submitStance(...rivalInput), battle, 'DeadlinePassed');
        await (await battle.connect(observer).expire()).wait();
        assert.equal(await battle.phase(), PHASE.expired);
        await rejectsCustom(battle.resultHandle(), battle, 'WrongPhase');
        await rejectsCustom(battle.finalizedOutcome(), battle, 'WrongPhase');
        await rejectsCustom(battle.compute(), battle, 'WrongPhase');
        await rejectsCustom(battle.expire(), battle, 'WrongPhase');
    });

    it('locks the first of two same-block submissions by the same participant', async function () {
        const battle = await open(await setup());
        const first = await encrypt(battle, player, 2);
        const second = await encrypt(battle, player, 0);
        const playerNonce = await player.getNonce();
        const options = { gasLimit: 1_000_000, nonce: playerNonce };

        await network.provider.send('evm_setAutomine', [false]);
        try {
            const accepted = await battle.connect(player).submitStance(...first, options);
            const rejected = await battle.connect(player).submitStance(...second, { ...options, nonce: playerNonce + 1 });
            await network.provider.send('evm_mine');
            const acceptedReceipt = await ethers.provider.getTransactionReceipt(accepted.hash);
            const rejectedReceipt = await ethers.provider.getTransactionReceipt(rejected.hash);
            assert.equal(acceptedReceipt.blockNumber, rejectedReceipt.blockNumber);
            assert.equal(acceptedReceipt.status, 1);
            assert.equal(rejectedReceipt.status, 0);
        } finally {
            await network.provider.send('evm_setAutomine', [true]);
        }

        await submit(battle, rival, 1);
        const { proof } = await compute(battle);
        await (await finalize(battle, proof)).wait();
        assert.equal(await battle.finalizedOutcome(), 3n);
    });

    it('keeps two accepted orders resolvable after the deadline, with single-use proof finalization', async function () {
        const frozen = await setup();
        const battle = await open(frozen);
        const other = await open(frozen);
        for (const encounter of [battle, other]) {
            await submit(encounter, player, 2);
            await submit(encounter, rival, 1);
        }
        assert.equal(await battle.phase(), PHASE.ready);
        await network.provider.send('evm_setNextBlockTimestamp', [frozen.deadline]);
        await rejectsCustom(battle.connect(observer).expire(), battle, 'WrongPhase');
        const { proof } = await compute(battle);
        const { proof: foreign } = await compute(other);
        assert.notEqual(await battle.resultHandle(), await other.resultHandle());
        assert.equal(await battle.phase(), PHASE.awaitingProof);
        await rejectsCustom(battle.compute(), battle, 'WrongPhase');
        await rejectsCustom(battle.finalizedOutcome(), battle, 'WrongPhase');
        await rejectsCustom(battle.finalize('0x', proof.decryptionProof), battle, 'InvalidOutcome');
        await assert.rejects(finalize(battle, foreign));
        await assert.rejects(battle.finalize(proof.abiEncodedClearValues, '0x1234'));
        const altered = ethers.AbiCoder.defaultAbiCoder().encode(['uint8'], [2]);
        await assert.rejects(battle.connect(registrar).finalize(altered, proof.decryptionProof));
        assert.equal(await battle.phase(), PHASE.awaitingProof);
        await (await finalize(battle, proof)).wait();
        assert.equal(await battle.phase(), PHASE.finalized);
        assert.equal(await battle.finalizedOutcome(), 3n);
        await rejectsCustom(finalize(battle, proof), battle, 'WrongPhase');
    });

    it('grants the encounter access to stored stances and publicly decrypts only its final handle', async function () {
        const battle = await open(await setup());
        await fhevm.assertCoprocessorInitialized(battle);
        const playerHandle = await submit(battle, player, 2);
        const rivalHandle = await submit(battle, rival, 1);
        await assert.rejects(fhevm.publicDecrypt([playerHandle]));
        await assert.rejects(fhevm.userDecryptEuint(FhevmType.euint8, playerHandle, battle, rival));
        await assert.rejects(fhevm.userDecryptEuint(FhevmType.euint8, rivalHandle, battle, player));
        await assert.rejects(fhevm.userDecryptEuint(FhevmType.euint8, playerHandle, battle, registrar));

        const { proof, receipt } = await compute(battle);
        const { ACLAddress } = await fhevm.getCoprocessorConfig(await battle.getAddress());
        const acl = new ethers.Contract(ACLAddress, [
            'function persistAllowed(bytes32 handle, address account) view returns (bool)',
            'function isAllowedForDecryption(bytes32 handle) view returns (bool)'
        ], ethers.provider);
        assert.equal(await acl.persistAllowed(playerHandle, await battle.getAddress()), true);
        assert.equal(await acl.persistAllowed(rivalHandle, await battle.getAddress()), true);
        assert.equal(await acl.isAllowedForDecryption(playerHandle), false);
        assert.equal(await acl.isAllowedForDecryption(rivalHandle), false);
        const finalHandle = await battle.resultHandle();
        const { globalHCU, maxHCUDepth, HCUDepthByHandle } = fhevm.computeTransactionHCU(receipt);
        const intermediateHandles = Object.keys(HCUDepthByHandle).filter(handle => handle !== finalHandle);
        assert.ok(intermediateHandles.length > 0);
        for (const handle of intermediateHandles) {
            assert.equal(await acl.isAllowedForDecryption(handle), false);
            assert.equal(await acl.persistAllowed(handle, player.address), false);
            assert.equal(await acl.persistAllowed(handle, rival.address), false);
            assert.equal(await acl.persistAllowed(handle, registrar.address), false);
        }
        assert.equal(await acl.isAllowedForDecryption(finalHandle), true);
        assert.ok(globalHCU > 0 && globalHCU < 20_000_000);
        assert.ok(maxHCUDepth > 0 && maxHCUDepth < 5_000_000);
        console.log(`    Mock compute: ${receipt.gasUsed} gas, ${globalHCU} HCU, ${maxHCUDepth} depth`);
        await (await finalize(battle, proof)).wait();
    });
});
