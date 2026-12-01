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

From `contracts/`, run `npm ci`, `npm run compile`, and `npm test` using Node 24. The compiler is pinned to `solc@0.8.27`, Cancun, with optimization enabled and 200 runs. Hardhat uses the lockfile-pinned `solc-js` build without downloading a native compiler.

The official Zama Hardhat workflow uses `@fhevm/solidity@0.11.1`, `@fhevm/hardhat-plugin@0.4.2`, `@fhevm/mock-utils@0.4.2`, `@fhevm/host-contracts@0.10.0` via the plugin, and `encrypted-types@0.0.4`. Hardhat is `2.28.6`, ethers is `6.16.0`, the ethers and verify plugins are `3.1.3` and `2.1.3` respectively, and the plugin's exact `@zama-fhe/relayer-sdk@0.4.1` peer is test tooling. Zama supports Foundry through `forge-fhevm` as well. This project uses Zama's Hardhat stack to run the official mock on the existing Windows/Node setup.

The test network is Hardhat `31337`. The official mock executes FHEVM calls through local host contracts and checks proof, state, and ACL behavior with mock keys and plaintext-backed computation. Mock gas and HCU figures describe that local stack. Real coprocessor and KMS execution require the Sepolia run below.

## Sepolia deployment and independent verification

These steps are for the next phase and include transactions that spend testnet ETH.

1. Configure `SEPOLIA_RPC_URL`, `SEPOLIA_DEPLOYER_KEY`, and `CHARTER_REGISTRAR` in the process environment. Use a funded deployer and an independently controlled funded registrar. Optionally configure `ETHERSCAN_API_KEY` for source verification. `CHARTER_REGISTRAR` is a public address. Keep the credentials in local secret storage.
2. From `contracts/`, run `npm ci`, `npm run compile`, then `npm run deploy:sepolia`. The script checks chain `11155111`, deploys `CharterBattle(address registrar_)`, verifies that code exists and the registrar matches, and writes a `deployments/sepolia-<address>.json` manifest with a receipt reference, runtime hash, compiler settings, rules version, and both ABIs. Compile also produces the contract artifacts under `artifacts/src/CharterBattle.sol/`.
3. Verify the registry source with `npx hardhat verify --network sepolia --contract src/CharterBattle.sol:CharterBattle <registry> <registrar>`. Check the deployed bytecode hash and registrar against the manifest. Check the SDK Sepolia preset and live Zama host configuration against the versioned `ZamaEthereumConfig` before processing encrypted inputs. [Zama contract configuration](https://docs.zama.org/protocol/solidity-guides/smart-contract) · [Solidity 0.11.1 configuration](https://unpkg.com/@fhevm/solidity@0.11.1/config/ZamaConfig.sol)
4. With the registrar, open a fresh run and nonce with starting rosters `[2, 1, 0]`, `playerAttacks = true`, a salted commitment, two distinct funded signers, and enough time for both contributions. Read the child address from `encounters(id)` and confirm its run ID, version, and registered state.
5. In two separately controlled environments, configure the maintained `@zama-fhe/sdk@3.9.0` with its `node()` transport and Sepolia preset. For the first controlled vector use player Maneuver (`2n`) and rival Guard (`1n`). Each caller uses `sdk.encrypt({ contractAddress: child, userAddress: signer, values: [{ type: 'euint8', value: code }] })`, then sends `submitStance(encryptedValues[0], inputProof)` from that same signer. Inspect accepted slots and confirm the raw input handles are denied public and opposing-user decryption. [Zama SDK setup](https://github.com/zama-ai/sdk/blob/main/docs/gitbook/src/tutorials/quick-start.md) · [Versioned encryption API](https://github.com/zama-ai/sdk/blob/62722240e80cb22af80e88894b8da4eba0616ed0/packages/sdk/src/zama-sdk.ts)
6. From a funded third-party address call `compute()` and wait for the confirmed result handle. Call `sdk.decryption.decryptPublicValues([handle])` and submit `finalize(abiEncodedClearValues, decryptionProof)`. Confirm `finalizedOutcome() == 3`: the Marshal wins, loses one spear, and the rival's roster is eliminated. Record the network, registry and child addresses, both submission hashes, compute and finalization hashes, gas, and elapsed time, and reproduce the result by reading the finalized contract independently. [Zama public decryption](https://docs.zama.org/protocol/solidity-guides/smart-contract/oracle) · [Versioned SDK decryption API](https://github.com/zama-ai/sdk/blob/62722240e80cb22af80e88894b8da4eba0616ed0/packages/sdk/src/namespaces/decryption.ts)
