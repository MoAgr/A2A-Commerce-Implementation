// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { ReputationGatedEscrow, TradeState } from "../../src/ReputationGatedEscrow.sol";
import { MockIdentityRegistry, MockReputationRegistry, MockERC20 } from "../unit/Mocks.sol";

/// @dev Fuzz tests for fund — arbitrary amounts and allowance shortfalls.
contract FuzzFund is Test {
    ReputationGatedEscrow internal escrow;
    MockIdentityRegistry internal identityRegistry;
    MockERC20 internal usdc;

    uint256 internal constant SELLER_AGENT_ID = 1;
    uint256 internal constant BUYER_AGENT_ID = 2;

    address internal sellerWallet = address(0x111);
    address internal buyerWallet = address(0x222);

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
    }

    function _createTrade(uint256 amount) internal returns (uint256 tradeId) {
        vm.prank(buyerWallet);
        tradeId = escrow.createTrade(
            ReputationGatedEscrow.CreateTradeParams({
                sellerAgentId: SELLER_AGENT_ID,
                buyerAgentId: BUYER_AGENT_ID,
                amount: amount,
                taskURI: "https://task.test",
                taskHash: keccak256("task"),
                gatingObservedRate: 8000,
                gatingObservedCount: 5,
                gatingThresholdRate: 7500,
                noFeedbackOptIn: false
            })
        );
    }

    /// @dev Exact balance + full approval: fund succeeds; escrow holds the amount.
    function testFuzz_fund_arbitraryAmount(uint256 amount) public {
        amount = bound(amount, 1, 10_000 * 10 ** 6);

        usdc.mint(buyerWallet, amount);
        vm.prank(buyerWallet);
        usdc.approve(address(escrow), amount);

        uint256 tradeId = _createTrade(amount);

        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        assertEq(usdc.balanceOf(address(escrow)), amount);
        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Funded));
    }

    /// @dev Allowance < amount: fund must revert (SafeERC20 enforces the check).
    function testFuzz_fund_insufficientAllowance_reverts(uint256 amount, uint256 allowance) public {
        amount = bound(amount, 1, 10_000 * 10 ** 6);
        allowance = bound(allowance, 0, amount - 1);

        usdc.mint(buyerWallet, amount);
        vm.prank(buyerWallet);
        usdc.approve(address(escrow), allowance);

        uint256 tradeId = _createTrade(amount);

        vm.prank(buyerWallet);
        vm.expectRevert();
        escrow.fund(tradeId);
    }
}
