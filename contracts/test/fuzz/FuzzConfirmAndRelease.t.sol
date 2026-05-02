// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { ReputationGatedEscrow, TradeState, Trade } from "../../src/ReputationGatedEscrow.sol";
import { InvalidScore } from "../../src/ReputationGatedEscrow.sol";
import { MockIdentityRegistry, MockReputationRegistry, MockERC20 } from "../unit/Mocks.sol";

/// @dev Fuzz tests for confirmAndRelease — score boundary enforcement.
contract FuzzConfirmAndRelease is Test {
    ReputationGatedEscrow internal escrow;
    MockIdentityRegistry internal identityRegistry;
    MockERC20 internal usdc;

    uint256 internal constant SELLER_AGENT_ID = 1;
    uint256 internal constant BUYER_AGENT_ID = 2;
    uint256 internal constant AMOUNT = 100e6;

    address internal sellerWallet = address(0x111);
    address internal buyerWallet = address(0x222);

    uint256 internal tradeId;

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

        usdc.mint(buyerWallet, AMOUNT * 10);
        vm.prank(buyerWallet);
        usdc.approve(address(escrow), type(uint256).max);

        // Advance trade to Delivered state.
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

        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        vm.prank(sellerWallet);
        escrow.deliverTask(tradeId, "https://deliv.test", keccak256("deliv"));
    }

    /// @dev Any score 0–100 must succeed and be stored exactly.
    function testFuzz_confirmAndRelease_validScore(uint8 score) public {
        vm.assume(score <= 100);

        vm.prank(buyerWallet);
        escrow.confirmAndRelease(tradeId, score);

        Trade memory t = escrow.getTrade(tradeId);
        assertEq(t.finalScore, score);
        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Settled));
        // Seller received the funds.
        assertEq(usdc.balanceOf(sellerWallet), AMOUNT);
    }

    /// @dev Any score > 100 must revert InvalidScore.
    function testFuzz_confirmAndRelease_invalidScore_reverts(uint8 score) public {
        vm.assume(score > 100);

        vm.prank(buyerWallet);
        vm.expectRevert(abi.encodeWithSelector(InvalidScore.selector, score));
        escrow.confirmAndRelease(tradeId, score);

        // State must not have changed.
        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Delivered));
    }
}
