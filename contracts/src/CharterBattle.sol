// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {FHE, ebool, euint8, euint64, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @notice Registry for version 1 of the Broken Road Charter battle rules.
contract CharterBattle {
    uint32 public constant RULES_VERSION = 1;
    address public immutable registrar;
    mapping(bytes32 id => address encounter) public encounters;

    error Unauthorized();
    error InvalidRegistration();
    error EncounterExists();

    event EncounterOpened(bytes32 indexed id, bytes32 indexed runId, address indexed encounter, uint64 nonce);

    constructor(address registrar_) {
        if (registrar_ == address(0)) revert InvalidRegistration();
        registrar = registrar_;
    }

    function encounterId(bytes32 runId, uint64 nonce) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), RULES_VERSION, runId, nonce));
    }

    function openEncounter(
        bytes32 runId,
        uint64 nonce,
        CharterBattleEncounter.Setup calldata setup
    ) external returns (address encounter) {
        if (msg.sender != registrar) revert Unauthorized();
        if (runId == bytes32(0)) revert InvalidRegistration();
        bytes32 id = encounterId(runId, nonce);
        if (encounters[id] != address(0)) revert EncounterExists();

        // The child constructor configures the FHE library using local storage only.
        // A distinct destination scopes each Zama input proof to one encounter.
        encounter = address(new CharterBattleEncounter(id, runId, RULES_VERSION, setup));
        encounters[id] = encounter;
        emit EncounterOpened(id, runId, encounter, nonce);
    }
}

contract CharterBattleEncounter is ZamaEthereumConfig {
    uint64 public constant MAX_UNITS = 9_007_199_254_740_991;

    enum Phase { WaitingForOrders, Ready, AwaitingProof, Finalized, Expired }

    struct Setup {
        address player;
        address rival;
        bytes32 snapshotCommitment;
        uint64 deadline;
        bool playerAttacks;
        uint64[3] playerRoster;
        uint64[3] rivalRoster;
    }

    struct StanceFlags {
        ebool assault;
        ebool guard;
        ebool maneuver;
    }

    bytes32 public immutable id;
    bytes32 public immutable runId;
    uint32 public immutable rulesVersion;
    address public immutable player;
    address public immutable rival;
    bytes32 public immutable snapshotCommitment;
    uint64 public immutable deadline;
    bool public immutable playerAttacks;

    uint64[3] public playerRoster;
    uint64[3] public rivalRoster;
    bool private immutable playerCanLoseOne;
    bool private immutable rivalCanLoseOne;

    Phase public phase;
    bool public playerSubmitted;
    bool public rivalSubmitted;
    mapping(bytes32 handle => bool used) private consumedInputs;
    euint8 private playerOrder;
    euint8 private rivalOrder;
    euint8 private outcomeHandle;
    uint8 private outcome;
    bool private entered;

    error InvalidSetup();
    error InvalidRoster();
    error UnauthorizedParticipant();
    error WrongPhase();
    error DeadlinePassed();
    error DeadlinePending();
    error OrderLocked();
    error EmptyInputProof();
    error InputAlreadyUsed();
    error InvalidOutcome();
    error ReentrantCall();

    event OrderAccepted(bool indexed playerSide);
    event OutcomeAvailable(bytes32 handle);
    event BattleFinalized(uint8 outcome);
    event EncounterExpired();

    modifier nonReentrant() {
        if (entered) revert ReentrantCall();
        entered = true;
        _;
        entered = false;
    }

    constructor(bytes32 id_, bytes32 runId_, uint32 version_, Setup memory setup) {
        if (setup.player == address(0) || setup.rival == address(0) || setup.player == setup.rival ||
            setup.snapshotCommitment == bytes32(0) || setup.deadline <= block.timestamp) revert InvalidSetup();
        playerCanLoseOne = _validateRoster(setup.playerRoster) >= 2;
        rivalCanLoseOne = _validateRoster(setup.rivalRoster) >= 2;

        id = id_;
        runId = runId_;
        rulesVersion = version_;
        player = setup.player;
        rival = setup.rival;
        snapshotCommitment = setup.snapshotCommitment;
        deadline = setup.deadline;
        playerAttacks = setup.playerAttacks;
        playerRoster = setup.playerRoster;
        rivalRoster = setup.rivalRoster;
    }

    function submitStance(externalEuint8 encryptedOrder, bytes calldata inputProof) external nonReentrant {
        bool playerSide = msg.sender == player;
        if (!playerSide && msg.sender != rival) revert UnauthorizedParticipant();
        if (playerSide ? playerSubmitted : rivalSubmitted) revert OrderLocked();
        if (phase != Phase.WaitingForOrders) revert WrongPhase();
        if (block.timestamp >= deadline) revert DeadlinePassed();
        if (inputProof.length == 0) revert EmptyInputProof();
        bytes32 externalHandle = externalEuint8.unwrap(encryptedOrder);
        if (consumedInputs[externalHandle]) revert InputAlreadyUsed();

        consumedInputs[externalHandle] = true;
        if (playerSide) playerSubmitted = true;
        else rivalSubmitted = true;
        if (playerSubmitted && rivalSubmitted) phase = Phase.Ready;

        euint8 order = FHE.fromExternal(encryptedOrder, inputProof);
        FHE.allowThis(order);
        if (playerSide) playerOrder = order;
        else rivalOrder = order;
        emit OrderAccepted(playerSide);
    }

    function compute() external nonReentrant {
        if (phase != Phase.Ready) revert WrongPhase();
        phase = Phase.AwaitingProof;

        StanceFlags memory p = _stances(playerOrder);
        StanceFlags memory r = _stances(rivalOrder);
        euint64 playerScore = _score(playerRoster, p, r);
        euint64 rivalScore = _score(rivalRoster, r, p);
        ebool playerWon = playerAttacks ? FHE.gt(playerScore, rivalScore) : FHE.ge(playerScore, rivalScore);

        // |p - r| <= 3 iff each score is at most the other plus three.
        ebool closeBattle = FHE.and(
            FHE.le(playerScore, FHE.add(rivalScore, uint64(3))),
            FHE.le(rivalScore, FHE.add(playerScore, uint64(3)))
        );
        ebool winnerCanLoseOne = FHE.select(
            playerWon, FHE.asEbool(playerCanLoseOne), FHE.asEbool(rivalCanLoseOne)
        );
        euint8 winnerBit = FHE.asEuint8(playerWon);
        euint8 casualtyBit = FHE.asEuint8(FHE.and(closeBattle, winnerCanLoseOne));
        outcomeHandle = FHE.or(winnerBit, FHE.shl(casualtyBit, uint8(1)));
        FHE.makePubliclyDecryptable(outcomeHandle);
        emit OutcomeAvailable(euint8.unwrap(outcomeHandle));
    }

    function resultHandle() external view returns (bytes32) {
        if (phase != Phase.AwaitingProof && phase != Phase.Finalized) revert WrongPhase();
        return euint8.unwrap(outcomeHandle);
    }

    function finalize(bytes calldata cleartext, bytes calldata decryptionProof) external nonReentrant {
        if (phase != Phase.AwaitingProof) revert WrongPhase();
        if (cleartext.length != 32) revert InvalidOutcome();
        uint8 decoded = abi.decode(cleartext, (uint8));
        if (decoded > 3) revert InvalidOutcome();
        phase = Phase.Finalized;
        outcome = decoded;

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = euint8.unwrap(outcomeHandle);
        FHE.checkSignatures(handles, cleartext, decryptionProof);
        emit BattleFinalized(decoded);
    }

    function finalizedOutcome() external view returns (uint8) {
        if (phase != Phase.Finalized) revert WrongPhase();
        return outcome;
    }

    function expire() external nonReentrant {
        if (phase != Phase.WaitingForOrders) revert WrongPhase();
        if (block.timestamp < deadline) revert DeadlinePending();
        phase = Phase.Expired;
        emit EncounterExpired();
    }

    function _validateRoster(uint64[3] memory roster) private pure returns (uint256 total) {
        total = uint256(roster[0]) + roster[1] + roster[2];
        if (total == 0 || total > MAX_UNITS) revert InvalidRoster();
    }

    function _stances(euint8 order) private returns (StanceFlags memory flags) {
        flags.assault = FHE.eq(order, uint8(0));
        flags.maneuver = FHE.eq(order, uint8(2));
        flags.guard = FHE.not(FHE.or(flags.assault, flags.maneuver));
    }

    function _score(uint64[3] storage roster, StanceFlags memory own, StanceFlags memory other)
        private returns (euint64)
    {
        uint64 spears = roster[0];
        uint64 archers = roster[1];
        uint64 cavalry = roster[2];
        uint64 base = 3 * spears + 2 * archers + 4 * cavalry;
        euint64 score = FHE.select(own.assault, FHE.asEuint64(base + archers), FHE.asEuint64(base + spears));
        score = FHE.select(own.maneuver, FHE.asEuint64(base + 2 * cavalry), score);
        ebool counters = FHE.or(
            FHE.and(own.assault, other.maneuver),
            FHE.or(FHE.and(own.guard, other.assault), FHE.and(own.maneuver, other.guard))
        );
        return FHE.add(score, FHE.asEuint64(FHE.shl(FHE.asEuint8(counters), uint8(2))));
    }
}
