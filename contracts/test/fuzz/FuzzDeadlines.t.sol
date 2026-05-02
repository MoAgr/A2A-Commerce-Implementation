// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { ReputationGatedEscrow, TradeState, Trade } from "../../src/ReputationGatedEscrow.sol";
import { DeadlineNotReached, DeadlinePassed } from "../../src/ReputationGatedEscrow.sol";
import { MockIdentityRegistry, MockReputationRegistry, MockERC20 } from "../unit/Mocks.sol";

/// @dev Fuzz tests for time-based deadline enforcement on fund, reclaim, and autoRelease.
contract FuzzDeadlines is Test {
    ReputationGatedEscrow internal escrow;
    MockIdentityRegistry internal identityRegistry;
    MockERC20 internal usdc;

    uint256 internal constant SELLER_AGENT_ID = 1;
    uint256 internal constant BUYER_AGENT_ID = 2;
    uint256 internal constant AMOUNT = 100e6;

    address internal sellerWallet = address(0x111);
    address internal buyerWallet = address(0x222);

    uint64 internal constant FUND_DEADLINE = 30 minutes;
    uint64 internal constant DELIVERY_DEADLINE = 30 minutes;
    uint64 internal constant AUTO_RELEASE_WINDOW = 15 minutes;

    function setUp() public {
        identityRegistry = new MockIdentityRegistry();
        MockReputationRegistry reputationRegistry = new MockReputationRegistry();
        usdc = new MockERC20();
        escrow = new ReputationGatedEscrow(
            address(identityRegistry), address(reputationRegistry), address(usdc)
        );

        identityRegistry.setOwner(BUYER_AGENT_ID, buyerWallet);
        identityRegistry.setWallet(BUYER_AGENT_ID, buyerWallet);
        identityRegistry.setOwner(SELLER_AGENT_ID, sellerWallet);
        identityRegistry.setWallet(SELLER_AGENT_ID, sellerWallet);

        usdc.mint(buyerWallet, AMOUNT * 100);
        vm.prank(buyerWallet);
        usdc.approve(address(escrow), type(uint256).max);
    }

    function _createAndFundTrade() internal returns (uint256 tradeId, uint64 fundedAt) {
        vm.prank(buyerWallet);
        tradeId = escrow.createTrade(
            ReputationGatedEscrow.CreateTradeParams({
                sellerAgentId: SELLER_AGENT_ID,
                buyerAgentId: BUYER_AGENT_ID,
                amount: AMOUNT,
                taskURI: "https://task.test",
                taskHash: keccak256("task"),
                gatingObservedRate: 8000,
                gatingObservedCount: 5,
                gatingThresholdRate: 7500,
                noFeedbackOptIn: false
            })
        );
        vm.prank(buyerWallet);
        escrow.fund(tradeId);
        fundedAt = uint64(block.timestamp);
    }

    function _advanceToDelivered() internal returns (uint256 tradeId, uint64 deliveredAt) {
        uint64 fundedAt;
        (tradeId, fundedAt) = _createAndFundTrade();

        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        vm.prank(sellerWallet);
        escrow.deliverTask(tradeId, "https://deliv.test", keccak256("deliv"));
        deliveredAt = uint64(block.timestamp);
    }

    /// @dev Reclaiming at or before fundedAt + DELIVERY_DEADLINE must revert DeadlineNotReached.
    function testFuzz_reclaim_beforeDeadline_reverts(uint64 warpOffset) public {
        // warpOffset in [0, DELIVERY_DEADLINE] — inclusive on both ends.
        warpOffset = uint64(bound(uint256(warpOffset), 0, DELIVERY_DEADLINE));

        (, uint64 fundedAt) = _createAndFundTrade();
        vm.warp(fundedAt + warpOffset);

        vm.prank(buyerWallet);
        vm.expectRevert(DeadlineNotReached.selector);
        escrow.reclaim(1);
    }

    /// @dev Reclaiming strictly after fundedAt + DELIVERY_DEADLINE must succeed.
    function testFuzz_reclaim_afterDeadline_succeeds(uint64 warpOffset) public {
        // warpOffset in [1, 7 days] so we are past the deadline.
        warpOffset = uint64(bound(uint256(warpOffset), 1, 7 days));

        uint256 buyerBefore = usdc.balanceOf(buyerWallet);
        (, uint64 fundedAt) = _createAndFundTrade();
        vm.warp(fundedAt + DELIVERY_DEADLINE + warpOffset);

        vm.prank(buyerWallet);
        escrow.reclaim(1);

        assertEq(uint8(escrow.getState(1)), uint8(TradeState.Expired));
        // Buyer's USDC restored in full.
        assertEq(usdc.balanceOf(buyerWallet), buyerBefore);
    }

    /// @dev autoRelease at or before deliveredAt + AUTO_RELEASE_WINDOW must revert.
    function testFuzz_autoRelease_beforeWindow_reverts(uint64 warpOffset) public {
        warpOffset = uint64(bound(uint256(warpOffset), 0, AUTO_RELEASE_WINDOW));

        (, uint64 deliveredAt) = _advanceToDelivered();
        vm.warp(deliveredAt + warpOffset);

        vm.expectRevert(DeadlineNotReached.selector);
        escrow.autoRelease(1);
    }

    /// @dev autoRelease strictly after deliveredAt + AUTO_RELEASE_WINDOW must succeed.
    function testFuzz_autoRelease_afterWindow_succeeds(uint64 warpOffset) public {
        warpOffset = uint64(bound(uint256(warpOffset), 1, 7 days));

        (, uint64 deliveredAt) = _advanceToDelivered();
        vm.warp(deliveredAt + AUTO_RELEASE_WINDOW + warpOffset);

        escrow.autoRelease(1);

        assertEq(uint8(escrow.getState(1)), uint8(TradeState.Settled));
        Trade memory t = escrow.getTrade(1);
        assertEq(t.finalScore, 50);
        assertEq(usdc.balanceOf(sellerWallet), AMOUNT);
    }

    /// @dev Funding after FUND_DEADLINE must revert DeadlinePassed.
    function testFuzz_fund_afterFundDeadline_reverts(uint64 warpOffset) public {
        warpOffset = uint64(bound(uint256(warpOffset), 1, 7 days));

        vm.prank(buyerWallet);
        uint256 tradeId = escrow.createTrade(
            ReputationGatedEscrow.CreateTradeParams({
                sellerAgentId: SELLER_AGENT_ID,
                buyerAgentId: BUYER_AGENT_ID,
                amount: AMOUNT,
                taskURI: "https://task.test",
                taskHash: keccak256("task"),
                gatingObservedRate: 8000,
                gatingObservedCount: 5,
                gatingThresholdRate: 7500,
                noFeedbackOptIn: false
            })
        );
        uint64 createdAt = uint64(block.timestamp);

        vm.warp(createdAt + FUND_DEADLINE + warpOffset);

        vm.prank(buyerWallet);
        vm.expectRevert(DeadlinePassed.selector);
        escrow.fund(tradeId);
    }
}
