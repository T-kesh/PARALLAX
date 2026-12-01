# CharterBattle rules version 1

This standalone project implements the one-exchange M7 battle in Solidity. `src/world/Battle.ts` in the parent project is the reference. The Hardhat suite generates its expected outcomes directly from that resolver, decodes each contract result into both casualty lists, and compares them. The game does not load this project.

## Battle rules

| Code | Stance | Specialty | Counters |
| --- | --- | --- | --- |
| `0` | Assault | +1 strength per archer | Maneuver |
| `1` | Guard | +1 strength per spear | Assault |
| `2` | Maneuver | +2 strength per cavalry | Guard |

Base strength is `3 × spears + 2 × archers + 4 × cavalry`. A counter adds four strength. The greater score wins and the defender wins ties. The losing army is eliminated. A winner with at least two units loses one unit when the absolute score difference is at most three. Remove the first nonempty type in the frozen order `[spear, archer, cavalry]`.

- Each roster contains three `uint64` counts. Its total must be between `1` and `9,007,199,254,740,991` inclusive, matching the usable range of the TypeScript composition. A zero count for an individual type is valid. Solidity sums the counts in `uint256` before checking the bound. Every score is at most `6 × MAX_UNITS + 4`, and adding three to compare the margin still fits in `euint64`. The circuit compares each score to the other plus three to avoid unsigned subtraction.
- Stance submission takes a Zama `externalEuint8` and nonempty input proof. Bytes `3` through `255` have the tactical effect of Guard. The same encrypted comparisons handle every byte, including malformed values. Proof, sender, and phase failures concern public transaction facts.
- The result is one `euint8`. Bit 0 means the player won. Bit 1 means the winning army loses one unit. Bits 2–7 are zero. The decoder eliminates the frozen losing roster and uses the canonical order above when bit 1 is set. A finalized outcome of zero means a rival win without a winner casualty. Check the phase before interpreting it.
- Settlement control is a separate campaign action. This contract does not claim territory, modify a live roster, or certify an M8 chapter victory.

## Registration, resolution, and access

The immutable registrar is the only caller that can register an encounter. `encounterId(runId, nonce)` binds the ID to chain, registry, rules version, run ID, and nonce. Each tuple maps to one canonical child address. Creating another battle with the same run ID requires a different nonce. An integration that wants one battle per entire run must enforce that when assigning nonces. A fresh encounter address scopes the Zama proof to a single battle. The encryption destination must be the child address from the canonical registry. A look-alike child deployed independently has no entry in that registry.

The registrar registers two distinct, nonzero participants, a future deadline in Unix seconds, the roster counts, the attacker, and a salted snapshot commitment. Use a random run ID and at least 32 random bytes for the private salt. The registration caller computes the commitment off-chain. A canonical input for a future integration is an ABI-encoded tuple of a versioned domain tag, chain ID, registry, rules version, run ID, nonce, participants, deadline, attacker, both fixed-order rosters, a private campaign checkpoint digest, and the salt. Hash the encoded tuple with Keccak-256. The commitment is an opaque value on-chain. The campaign integration is responsible for verifying its opening and validating that the registered rosters and attacker came from a legal playthrough. Once registered, there is no mutation method for those facts.

| Phase | Valid transition |
| --- | --- |
| `WaitingForOrders` (`0`) | Before `block.timestamp` reaches the deadline, either registered sender may fill its slot once. A nonempty proof must verify with `FHE.fromExternal`. A consumed handle cannot fill another slot. The second accepted order moves the contract to `Ready`. |
| `Ready` (`1`) | Anyone can call `compute`, even after the submission deadline. One fixed FHE calculation derives the packed result. It publishes only its result handle and enters `AwaitingProof`. |
| `AwaitingProof` (`2`) | Anyone can bring the Zama public decryption bytes and proof to `finalize`. The contract checks the signature against its own stored handle with `FHE.checkSignatures`. Invalid transactions roll back and callers can retry. |
| `Finalized` (`3`) | `finalizedOutcome()` returns the verified outcome. The registrar and participants share the same read access as any observer. |
| `Expired` (`4`) | Anyone can call `expire` at or after the deadline while fewer than two orders have been accepted. This terminal state has no result handle or casualty outcome. |

`FHE.allowThis` retains access to the two input handles across transactions. Intermediate handles are used in the computation transaction and receive no persistent or public grants from the application. `FHE.makePubliclyDecryptable` permanently opens the final result only. The caller cannot nominate a different handle for `finalize`. The registrar has no ACL, stance replacement, manual outcome, or finalization override. Reentrancy guards cover transitions that call the Zama host contracts. The factory constructor path only initializes the child's local Zama configuration.

Chain observers can see registry and participant addresses, registered roster counts and attacker, timing, fees, which slot filled first, abandonment, and the final outcome. This version freezes the rosters and role in cleartext for on-chain validation. Coordinates, routes, settlement IDs, and private campaign records stay off-chain. The next integration phase should judge whether disclosing battle context at registration fits campaign fog and the intended demo. The small outcome can reveal a stance by deduction. With the two starting rosters and the player attacking in Maneuver, the three rival stances yield three distinguishable outcomes. The input and intermediate ACL cannot erase inference from the required game result. Distinct wallets do not establish independent control, and a registrar can still misrepresent the initial battle context. Zama protocol availability and threshold security are external dependencies.

## Build and test

From `contracts/`, run `npm ci`, `npm run compile`, `npm test`, and `npm run test:smoke` using Node 24. The compiler is pinned to `solc@0.8.27`, Cancun, with optimization enabled and 200 runs. Hardhat uses the lockfile-pinned `solc-js` build without downloading a native compiler.

The official Zama Hardhat workflow uses `@fhevm/solidity@0.11.1`, `@fhevm/hardhat-plugin@0.4.2`, `@fhevm/mock-utils@0.4.2`, `@fhevm/host-contracts@0.10.0` via the plugin, and `encrypted-types@0.0.4`. Hardhat is `2.28.6`, ethers is `6.16.0`, the ethers and verify plugins are `3.1.3` and `2.1.3` respectively, and the plugin's exact `@zama-fhe/relayer-sdk@0.4.1` peer is test tooling. Zama supports Foundry through `forge-fhevm` as well. This project uses Zama's Hardhat stack to run the official mock on the existing Windows/Node setup.

The test network is Hardhat `31337`. The official mock executes FHEVM calls through local host contracts and checks proof, state, and ACL behavior with mock keys and plaintext-backed computation. The smoke workflow tests use local stubs and temporary run records. The live CLI pins `@zama-fhe/sdk@3.9.0` (with `@fhevm/sdk@0.13.9` beneath it) and `viem@2.58.8` through the same `npm ci`. Genuine coprocessor and KMS execution require the Sepolia run below.

## Sepolia deployment and independent verification

Deployment and the four write commands below spend Sepolia ETH. Run them only once the live test is authorized. The read-only `inspect` command needs no signer.

| Process | Environment variables |
| --- | --- |
| Deploy | `SEPOLIA_RPC_URL`, `SEPOLIA_DEPLOYER_KEY`, `CHARTER_REGISTRAR` (the registrar's public address), and `ETHERSCAN_API_KEY` for explorer verification |
| Register | `SEPOLIA_RPC_URL`, `CHARTER_REGISTRAR_KEY`, `CHARTER_PLAYER_ADDRESS`, `CHARTER_WARD_ADDRESS` |
| Player | `SEPOLIA_RPC_URL`, `CHARTER_PLAYER_KEY`, `CHARTER_STANCE=2` for the controlled vector |
| High Ward | `SEPOLIA_RPC_URL`, `CHARTER_WARD_KEY`, `CHARTER_STANCE=1` for the controlled vector |
| Finalize | `SEPOLIA_RPC_URL`, `SEPOLIA_VERIFY_RPC_URL` from a different provider, `CHARTER_FINALIZER_KEY`, `CHARTER_FINALIZER_ADDRESS` |
| Inspect | `SEPOLIA_VERIFY_RPC_URL` |

For browser campaign encounters, use the exported campaign run as the registration input with `--resume`. The registrar reviews and approves both participants and the public snapshot first. The browser supplies the Marshal order. Ward and finalizer commands are unchanged and accept all four valid campaign outcomes. The original smoke workflow continues to assert outcome 3. See the [campaign playtest instructions](../README.md#live-confidential-campaign).

Fund the registrar, player, Ward and finalizer separately with Sepolia ETH. The CLI requires distinct addresses for those four roles. Set only the current role's key in its own process environment. Keep keys and authenticated RPC URLs in local secret storage. The CLI takes no private key, RPC URL or stance as a command-line argument. High Ward prepares its order in its own process and shares no key or plaintext with the player. The two choices below form a published test vector. [Zama SDK Node setup](https://github.com/zama-ai/sdk/blob/62722240e80cb22af80e88894b8da4eba0616ed0/docs/gitbook/src/tutorials/quick-start.md)

Run `npm ci` and `npm run compile` from `contracts/` in each operator's checkout. The deploy command `npm run deploy:sepolia` deploys `CharterBattle(address registrar_)` on chain `11155111` and writes `deployments/sepolia-<address>.json` with the runtime hash, receipt reference, and both ABIs. With the explorer key configured, run `npx hardhat verify --network sepolia --contract src/CharterBattle.sol:CharterBattle <registry> <registrar>`. Share the manifest through a trusted channel and confirm the expected deployment address and hash. The CLI checks the chain ID, manifest runtime hash, registrar, and rules version, and uses the locally compiled ABI. [Zama Sepolia registry](https://github.com/zama-ai/protocol-registry/blob/main/testnet.md)

In each operator's PowerShell process, set `$manifest` to the deployment JSON path and `$run` to a shared run filename such as `./smoke-runs/run-001.json`. Create the ignored `smoke-runs` directory first. Execute each line in the designated process after its prerequisites are complete.

```powershell
# Registrar, with a new run filename
npm.cmd run smoke:sepolia -- register $manifest $run --send
# Player, after receiving the public registration records
npm.cmd run smoke:sepolia -- player $manifest $run --send
# High Ward, in its own process. Orders may arrive in either order.
npm.cmd run smoke:sepolia -- ward $manifest $run --send
# Finalizer, after both orders are confirmed
npm.cmd run smoke:sepolia -- finalize $manifest $run --send
# Independent observer, before or after finalization
npm.cmd run smoke:sepolia -- inspect $manifest $run
```

Registration uses a fresh random run ID, nonce `0`, both starting rosters `[2,1,0]`, the Marshal as attacker, and a deadline one hour after the latest Sepolia block used to create the run. The registrar shares `$run` and `$run.child.json` after registration. These two public files identify the same canonical encounter to all operators. Each command checks the registry mapping, child bytecode presence, match identity, participants, deadline, snapshot commitment, and starting rosters against the chain. `inspect` reads that child with two confirmations on the independent RPC and shows its address, phase, accepted slots, and public result when finalized.

Each participant uses `sdk.encrypt` from the verified Node SDK with the exact child address, its own signer address, and one `euint8` value. The CLI submits `encryptedValues[0]` and `inputProof` using the same signer. The finalizer confirms both orders, calls `compute()`, reads `resultHandle()`, and calls `sdk.decryption.decryptPublicValues([handle])`. It forwards `abiEncodedClearValues` and `decryptionProof` unchanged. The expected sequence is registry deployment, child registration, two stance submissions, compute, then finalize. The finalizer compares the finalized outcome across both RPCs. **Expected outcome `3` is a Marshal victory with one Spear Infantry casualty and elimination of the Ward army.** [Versioned SDK encryption API](https://github.com/zama-ai/sdk/blob/62722240e80cb22af80e88894b8da4eba0616ed0/packages/sdk/src/zama-sdk.ts) · [Versioned SDK decryption API](https://github.com/zama-ai/sdk/blob/62722240e80cb22af80e88894b8da4eba0616ed0/packages/sdk/src/namespaces/decryption.ts)

### Recovery

- Keep the original run files and each operator's local transaction journals together. The runner saves only public transaction identity and nonce before sending. It keeps raw signed data, proofs, and stances out of the journals and logs. Reuse the same paths and operator for recovery.
- To recover registration, repeat the register command with `--resume`. If the child already exists, the command verifies and records it. For the other roles, rerun the same command. An accepted stance is never resubmitted. Finalization resumes from the on-chain phase. A temporary decryption or independent RPC failure can be retried without redeploying or recomputing a published result.
- For an uncertain transaction, inspect the saved hash. The runner refuses to send a replacement while that nonce could still be mined. If needed, the operator must resolve the nonce separately using their wallet and wait for finality. After reviewing a confirmed revert or a finalized consumed nonce, add `--retry` to the same command, with `--resume` for registration. The CLI leaves every attempt journal in place.
- If the order deadline passed with fewer than two accepted orders, start with a new run filename. Collect the public transaction hashes from each operator and use `inspect` on the shared files to reproduce the final read. If deployment itself was interrupted after sending, check the deployment hash before starting another deployment.
