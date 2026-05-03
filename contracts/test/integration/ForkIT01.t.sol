// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { ForkBase } from "./ForkBase.sol";
import { TradeState, Trade } from "../../src/ReputationGatedEscrow.sol";

/// @dev IT-01: Register a seller via real IdentityRegistry, set agentWallet via EIP-712,
///             then run a full create → fund → acknowledge → deliver → confirm cycle.
///
/// Run with: forge test --match-path "test/integration/ForkIT01.t.sol" \
///             --fork-url $BASE_SEPOLIA_RPC_URL --fork-block-number 24000000 -vvv
contract ForkIT01 is ForkBase {
    uint256 internal sellerAgentId;
    uint256 internal buyerAgentId;
    uint256 internal constant TRADE_AMOUNT = 10e6; // 10 USDC

    function setUp() public override {
        super.setUp();
    }

    function test_IT01_endToEndHappyPath() public {
        if (!forkActive) return;

        // ── 1. Register seller and buyer ─────────────────────────────────────

        vm.prank(sellerEOA);
        sellerAgentId = identityRegistry.register("https://seller.test/agent.json");

        vm.prank(buyerEOA);
        buyerAgentId = identityRegistry.register("https://buyer.test/agent.json");

        // ── 2. Set sellerWallet via EIP-712 ──────────────────────────────────

        // The sellerEOA is the NFT owner; we use a separate smart-wallet address.
        address sellerWallet = makeAddr("sellerWallet");
        uint256 deadline = block.timestamp + 1 hours;
        uint256 nonce = _getNonce(sellerAgentId, sellerEOA);
        bytes memory sig =
            _signSetAgentWallet(SELLER_PRIV_KEY, sellerAgentId, sellerWallet, nonce, deadline);

        vm.prank(sellerEOA);
        identityRegistry.setAgentWallet(sellerAgentId, sellerWallet, deadline, sig);

        assertEq(
            identityRegistry.getAgentWallet(sellerAgentId),
            sellerWallet,
            "seller wallet not registered"
        );

        // ── 3. Create the trade ───────────────────────────────────────────────

        deal(USDC, buyerEOA, TRADE_AMOUNT);
        vm.prank(buyerEOA);
        usdc.approve(address(escrow), TRADE_AMOUNT);

        bytes32 taskHash = keccak256("it01-task");

        vm.prank(buyerEOA);
        uint256 tradeId = escrow.createTrade(
            ReputationGatedEscrow.CreateTradeParams({
                sellerAgentId: sellerAgentId,
                buyerAgentId: buyerAgentId,
                amount: TRADE_AMOUNT,
                taskURI: "https://buyer.test/tasks/it01.json",
                taskHash: taskHash,
                gatingObservedRate: 0,
                gatingObservedCount: 0,
                gatingThresholdRate: 0,
                noFeedbackOptIn: true
            })
        );

        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Created));

        // ── 4. Fund ───────────────────────────────────────────────────────────

        vm.prank(buyerEOA);
        escrow.fund(tradeId);

        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Funded));
        assertEq(usdc.balanceOf(address(escrow)), TRADE_AMOUNT);

        // ── 5. Acknowledge ────────────────────────────────────────────────────

        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.TaskOngoing));

        // ── 6. Deliver ────────────────────────────────────────────────────────

        bytes32 delivHash = keccak256("it01-deliverable");
        vm.prank(sellerWallet);
        escrow.deliverTask(tradeId, "https://seller.test/deliverables/it01.json", delivHash);

        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Delivered));

        // ── 7. Confirm and release ────────────────────────────────────────────

        vm.prank(buyerEOA);
        escrow.confirmAndRelease(tradeId, 85);

        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Settled));

        Trade memory t = escrow.getTrade(tradeId);
        assertEq(t.finalScore, 85);
        assertEq(usdc.balanceOf(sellerWallet), TRADE_AMOUNT, "seller did not receive USDC");
        assertEq(usdc.balanceOf(address(escrow)), 0, "escrow should be empty after settle");
    }
}

// Import struct so it can be referenced above without full qualification.
import { ReputationGatedEscrow } from "../../src/ReputationGatedEscrow.sol";
