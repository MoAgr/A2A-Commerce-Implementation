// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { CommonBase } from "forge-std/Base.sol";
import { StdCheats } from "forge-std/StdCheats.sol";
import { StdUtils } from "forge-std/StdUtils.sol";
import { ReputationGatedEscrow, TradeState, Trade } from "../../src/ReputationGatedEscrow.sol";
import { MockIdentityRegistry, MockERC20 } from "../unit/Mocks.sol";

/// @dev Stateful handler for the invariant fuzzer.
///
/// Design intent: handler functions pass inputs through to the escrow with minimal
/// pre-filtering so that the Foundry runner sees real reverts (InvalidState, etc.)
/// and counts them in the reverts/calls ratio. Ghost state is updated only when the
/// escrow call actually succeeds — Solidity revert semantics unwind ghost writes
/// automatically when the escrow reverts inside the same call frame.
///
/// The only pre-filtering still present:
///   - amount / taskHash / gating params in createTrade are clamped/sanitised so
///     that createTrade succeeds often enough to build up trade state for other
///     handlers to exercise.
///   - sellerAgentId == buyerAgentId is skipped (would revert BuyerIsSeller, not
///     interesting to exercise repeatedly at the expense of state-building).
contract EscrowHandler is CommonBase, StdCheats, StdUtils {
    ReputationGatedEscrow internal immutable escrow;
    MockIdentityRegistry internal immutable identityRegistry;
    MockERC20 internal immutable usdc;

    // ── Ghost state ───────────────────────────────────────────────────────────

    /// @dev Sum of amounts for trades currently in Funded | TaskOngoing | Delivered.
    uint256 public ghostTotalLocked;

    /// @dev Sum of amounts for trades that reached Settled.
    uint256 public ghostTotalPaidOut;

    /// @dev Sum of amounts for trades that reached Expired.
    uint256 public ghostTotalRefunded;

    /// @dev Every tradeId ever returned by createTrade, in order.
    uint256[] public activeTradeIds;

    /// @dev Last state observed for each tradeId — used to verify monotonicity (INV-02).
    mapping(uint256 => uint8) public lastKnownState;

    /// @dev Wallet snapshotted for each tradeId at creation — used for INV-07.
    mapping(uint256 => address) public snapshotSellerWallet;

    // ── Agent identity pool ───────────────────────────────────────────────────

    uint256 internal constant AGENT_POOL = 10;

    mapping(uint256 => address) internal agentWallet;

    constructor(
        ReputationGatedEscrow _escrow,
        MockIdentityRegistry _identityRegistry,
        MockERC20 _usdc
    ) {
        escrow = _escrow;
        identityRegistry = _identityRegistry;
        usdc = _usdc;

        for (uint256 i = 1; i <= AGENT_POOL; i++) {
            address wallet = address(uint160(0xBEEF0000 + i));
            identityRegistry.setOwner(i, wallet);
            identityRegistry.setWallet(i, wallet);
            agentWallet[i] = wallet;
        }
    }

    // ── Internal helpers ──────────────────────────────────────────────────────

    function _agentId(uint256 seed) internal pure returns (uint256) {
        return (seed % AGENT_POOL) + 1;
    }

    /// @dev Map a seed to a valid existing trade id (1..nextTradeId-1), or 0/next when
    ///      no trades exist yet. Used by state-building handlers so they succeed often
    ///      enough to populate state for later handlers to exercise.
    function _tradeId(uint256 seed) internal view returns (uint256) {
        uint256 next = escrow.nextTradeId();
        if (next <= 1) return 0;
        return bound(seed, 1, next - 1);
    }

    /// @dev Map a seed to any id including out-of-range values. Used by settlement
    ///      handlers where state-mismatch reverts are the interesting signal.
    ///      50% valid existing id, 50% out-of-range (0 or next).
    function _tradeIdWide(uint256 seed) internal view returns (uint256) {
        uint256 next = escrow.nextTradeId();
        if (next <= 1) return seed % 2 == 0 ? 0 : 1;
        if (seed % 2 == 0) return bound(seed, 1, next - 1); // valid ~50%
        return next; // out-of-range ~50%
    }

    // ── Entry points ──────────────────────────────────────────────────────────

    function handler_createTrade(
        uint256 sellerSeed,
        uint256 buyerSeed,
        uint256 amount,
        bytes32 taskHash,
        uint16 obsRate,
        uint16 obsCount,
        uint16 thresholdRate,
        bool noFeedbackOptIn
    ) external {
        uint256 sellerAgentId = _agentId(sellerSeed);
        uint256 buyerAgentId = _agentId(buyerSeed);

        // Skip same-agent: revert BuyerIsSeller is valid but burns call budget
        // without building the state needed to exercise other handlers.
        if (sellerAgentId == buyerAgentId) return;

        amount = bound(amount, 1, 1_000_000e6);
        if (taskHash == bytes32(0)) taskHash = keccak256(abi.encode(amount, sellerSeed));

        if (noFeedbackOptIn) {
            obsCount = 0;
            obsRate = 0;
        } else {
            if (obsCount == 0) obsCount = 1;
            if (obsRate < thresholdRate) obsRate = thresholdRate;
        }

        address buyer = agentWallet[buyerAgentId];
        usdc.mint(buyer, amount);
        vm.prank(buyer);
        usdc.approve(address(escrow), type(uint256).max);

        vm.prank(buyer);
        uint256 tradeId = escrow.createTrade(
            ReputationGatedEscrow.CreateTradeParams({
                sellerAgentId: sellerAgentId,
                buyerAgentId: buyerAgentId,
                amount: amount,
                taskURI: "https://task.test",
                taskHash: taskHash,
                gatingObservedRate: obsRate,
                gatingObservedCount: obsCount,
                gatingThresholdRate: thresholdRate,
                noFeedbackOptIn: noFeedbackOptIn
            })
        );

        activeTradeIds.push(tradeId);
        lastKnownState[tradeId] = uint8(TradeState.Created);
        snapshotSellerWallet[tradeId] = identityRegistry.getAgentWallet(sellerAgentId);
    }

    function handler_fund(uint256 tradeIdSeed) external {
        uint256 id = _tradeId(tradeIdSeed);
        Trade memory t = escrow.getTrade(id);

        usdc.mint(t.buyerWallet, t.amount);
        vm.prank(t.buyerWallet);
        usdc.approve(address(escrow), type(uint256).max);

        vm.prank(t.buyerWallet);
        escrow.fund(id);

        // Reached only if fund() succeeded (revert would have unwound this frame).
        ghostTotalLocked += t.amount;
        lastKnownState[id] = uint8(TradeState.Funded);
    }

    function handler_acknowledgeTask(uint256 tradeIdSeed) external {
        uint256 id = _tradeId(tradeIdSeed);
        Trade memory t = escrow.getTrade(id);

        vm.prank(t.sellerWallet);
        escrow.acknowledgeTask(id);

        lastKnownState[id] = uint8(TradeState.TaskOngoing);
    }

    function handler_deliverTask(uint256 tradeIdSeed, bytes32 delivHash) external {
        uint256 id = _tradeId(tradeIdSeed);
        if (delivHash == bytes32(0)) delivHash = keccak256(abi.encode(id, block.timestamp));

        Trade memory t = escrow.getTrade(id);

        vm.prank(t.sellerWallet);
        escrow.deliverTask(id, "https://deliv.test", delivHash);

        lastKnownState[id] = uint8(TradeState.Delivered);
    }

    function handler_confirmAndRelease(uint256 tradeIdSeed, uint8 score) external {
        uint256 id = _tradeIdWide(tradeIdSeed);
        score = uint8(bound(uint256(score), 0, 100));
        Trade memory t = escrow.getTrade(id);

        vm.prank(t.buyerWallet);
        escrow.confirmAndRelease(id, score);

        ghostTotalLocked -= t.amount;
        ghostTotalPaidOut += t.amount;
        lastKnownState[id] = uint8(TradeState.Settled);
    }

    function handler_autoRelease(uint256 tradeIdSeed) external {
        uint256 id = _tradeIdWide(tradeIdSeed);
        Trade memory t = escrow.getTrade(id);

        vm.warp(t.deliveredAt + escrow.AUTO_RELEASE_WINDOW() + 1);
        escrow.autoRelease(id);

        ghostTotalLocked -= t.amount;
        ghostTotalPaidOut += t.amount;
        lastKnownState[id] = uint8(TradeState.Settled);
    }

    function handler_reclaim(uint256 tradeIdSeed) external {
        uint256 id = _tradeIdWide(tradeIdSeed);
        Trade memory t = escrow.getTrade(id);

        vm.warp(t.fundedAt + escrow.DELIVERY_DEADLINE() + 1);

        vm.prank(t.buyerWallet);
        escrow.reclaim(id);

        ghostTotalLocked -= t.amount;
        ghostTotalRefunded += t.amount;
        lastKnownState[id] = uint8(TradeState.Expired);
    }

    function handler_cancel(uint256 tradeIdSeed) external {
        uint256 id = _tradeIdWide(tradeIdSeed);
        Trade memory t = escrow.getTrade(id);

        vm.prank(t.buyerWallet);
        escrow.cancel(id);

        lastKnownState[id] = uint8(TradeState.Cancelled);
    }

    // ── Accessors for invariant checks ────────────────────────────────────────

    function activeTradeCount() external view returns (uint256) {
        return activeTradeIds.length;
    }
}
