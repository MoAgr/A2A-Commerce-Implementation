// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { ForkBase } from "./ForkBase.sol";
import { TradeState, ReputationGatedEscrow, Trade } from "../../src/ReputationGatedEscrow.sol";

/// @dev IT-03: After Settled, post all 3 feedback entries via real ReputationRegistry
///             and verify getSummary reflects them.
///
/// This test builds on IT-01's happy path and then exercises the feedback posting
/// per SPEC §5.5.
///
/// Run with: forge test --match-path "test/integration/ForkIT03.t.sol" \
///             --fork-url $BASE_SEPOLIA_RPC_URL --fork-block-number 24000000 -vvv
contract ForkIT03 is ForkBase {
    uint256 internal sellerAgentId;
    uint256 internal buyerAgentId;
    address internal sellerWallet;
    uint256 internal tradeId;
    uint256 internal constant TRADE_AMOUNT = 10e6;
    uint8 internal constant FINAL_SCORE = 85;

    function setUp() public override {
        super.setUp();
        if (!forkActive) return;

        sellerWallet = makeAddr("sellerWallet-it03");

        // ── Mirror IT-01 setup to reach Settled state ─────────────────────────

        vm.prank(sellerEOA);
        sellerAgentId = identityRegistry.register("https://seller-it03.test/agent.json");

        vm.prank(buyerEOA);
        buyerAgentId = identityRegistry.register("https://buyer-it03.test/agent.json");

        uint256 deadline = block.timestamp + 1 hours;
        uint256 nonce = _getNonce(sellerAgentId, sellerEOA);
        bytes memory sig =
            _signSetAgentWallet(SELLER_PRIV_KEY, sellerAgentId, sellerWallet, nonce, deadline);

        vm.prank(sellerEOA);
        identityRegistry.setAgentWallet(sellerAgentId, sellerWallet, deadline, sig);

        deal(USDC, buyerEOA, TRADE_AMOUNT);
        vm.prank(buyerEOA);
        usdc.approve(address(escrow), TRADE_AMOUNT);

        vm.prank(buyerEOA);
        tradeId = escrow.createTrade(
            ReputationGatedEscrow.CreateTradeParams({
                sellerAgentId: sellerAgentId,
                buyerAgentId: buyerAgentId,
                amount: TRADE_AMOUNT,
                taskURI: "https://buyer-it03.test/tasks/it03.json",
                taskHash: keccak256("it03-task"),
                gatingObservedRate: 0,
                gatingObservedCount: 0,
                gatingThresholdRate: 0,
                noFeedbackOptIn: true
            })
        );

        vm.prank(buyerEOA);
        escrow.fund(tradeId);

        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        vm.prank(sellerWallet);
        escrow.deliverTask(
            tradeId, "https://seller-it03.test/deliverables/it03.json", keccak256("it03-deliv")
        );

        vm.prank(buyerEOA);
        escrow.confirmAndRelease(tradeId, FINAL_SCORE);
    }

    function test_IT03_feedbackPostSettlement() public {
        if (!forkActive) return;

        // Verify settlement happened.
        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Settled));

        Trade memory t = escrow.getTrade(tradeId);
        assertEq(t.finalScore, FINAL_SCORE);

        // ── Feedback entry 1: "starred" with finalScore ───────────────────────

        vm.prank(buyerEOA);
        reputationRegistry.giveFeedback(
            sellerAgentId,
            int128(int256(uint256(FINAL_SCORE))),
            0,
            "starred",
            "",
            "",
            "",
            bytes32(0)
        );

        // ── Feedback entry 2: "successRate" = 100 ────────────────────────────

        vm.prank(buyerEOA);
        reputationRegistry.giveFeedback(
            sellerAgentId, 100, 0, "successRate", "", "", "", bytes32(0)
        );

        // ── Feedback entry 3: "responseTime" ─────────────────────────────────

        vm.prank(buyerEOA);
        reputationRegistry.giveFeedback(
            sellerAgentId,
            int128(int256(uint256(t.responseTimeMs))),
            0,
            "responseTime",
            "",
            "",
            "",
            bytes32(0)
        );

        // ── Verify getSummary reflects the feedback ───────────────────────────

        address[] memory reviewers = new address[](1);
        reviewers[0] = buyerEOA;

        // successRate
        {
            (uint64 count, int128 summaryValue,) =
                reputationRegistry.getSummary(sellerAgentId, reviewers, "successRate", "");
            assertEq(count, 1, "successRate: expected count=1");
            assertEq(summaryValue, 100, "successRate: expected summaryValue=100");
        }

        // starred
        {
            (uint64 count, int128 summaryValue,) =
                reputationRegistry.getSummary(sellerAgentId, reviewers, "starred", "");
            assertEq(count, 1, "starred: expected count=1");
            assertEq(
                summaryValue, int128(int256(uint256(FINAL_SCORE))), "starred: unexpected value"
            );
        }
    }
}
