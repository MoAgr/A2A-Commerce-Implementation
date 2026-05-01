// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { ReputationGatedEscrow, TradeState, Trade } from "../../src/ReputationGatedEscrow.sol";
import { InvalidGatingParams } from "../../src/libraries/TradeLib.sol";
import { InvalidAmount, TaskHashZero } from "../../src/ReputationGatedEscrow.sol";
import { MockIdentityRegistry, MockReputationRegistry, MockERC20 } from "../unit/Mocks.sol";

/// @dev Fuzz tests for createTrade — gating logic and basic validation.
contract FuzzCreateTrade is Test {
    ReputationGatedEscrow internal escrow;
    MockIdentityRegistry internal identityRegistry;
    MockReputationRegistry internal reputationRegistry;
    MockERC20 internal usdc;

    uint256 internal constant SELLER_AGENT_ID = 1;
    uint256 internal constant BUYER_AGENT_ID = 2;

    address internal sellerWallet = address(0x111);
    address internal buyerWallet = address(0x222);

    function setUp() public {
        identityRegistry = new MockIdentityRegistry();
        reputationRegistry = new MockReputationRegistry();
        usdc = new MockERC20();
        escrow = new ReputationGatedEscrow(
            address(identityRegistry), address(reputationRegistry), address(usdc)
        );

        identityRegistry.setOwner(BUYER_AGENT_ID, buyerWallet);
        identityRegistry.setWallet(BUYER_AGENT_ID, buyerWallet);
        identityRegistry.setOwner(SELLER_AGENT_ID, sellerWallet);
        identityRegistry.setWallet(SELLER_AGENT_ID, sellerWallet);

        usdc.mint(buyerWallet, type(uint256).max / 2);
        vm.prank(buyerWallet);
        usdc.approve(address(escrow), type(uint256).max);
    }

    function _params(
        uint256 amount,
        bytes32 taskHash,
        uint16 obsRate,
        uint16 obsCount,
        uint16 thresholdRate,
        bool noFeedbackOptIn
    ) internal view returns (ReputationGatedEscrow.CreateTradeParams memory) {
        return ReputationGatedEscrow.CreateTradeParams({
            sellerAgentId: SELLER_AGENT_ID,
            buyerAgentId: BUYER_AGENT_ID,
            amount: amount,
            taskURI: "https://task.test",
            taskHash: taskHash,
            gatingObservedRate: obsRate,
            gatingObservedCount: obsCount,
            gatingThresholdRate: thresholdRate,
            noFeedbackOptIn: noFeedbackOptIn
        });
    }

    /// @dev Valid gating: count > 0 and observedRate >= thresholdRate.
    function testFuzz_createTrade_validGatingHigh(
        uint256 amount,
        bytes32 taskHash,
        uint16 obsCount,
        uint16 obsRate,
        uint16 thresholdRate
    ) public {
        vm.assume(amount > 0 && amount <= type(uint128).max);
        vm.assume(taskHash != bytes32(0));
        vm.assume(obsCount > 0);
        vm.assume(obsRate >= thresholdRate);

        vm.prank(buyerWallet);
        uint256 tradeId =
            escrow.createTrade(_params(amount, taskHash, obsRate, obsCount, thresholdRate, false));

        assertGt(tradeId, 0);
        Trade memory t = escrow.getTrade(tradeId);
        assertEq(t.amount, amount);
        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Created));
    }

    /// @dev No-feedback opt-in: count == 0 and noFeedbackOptIn == true.
    function testFuzz_createTrade_noFeedbackOptIn(uint256 amount, bytes32 taskHash) public {
        vm.assume(amount > 0 && amount <= type(uint128).max);
        vm.assume(taskHash != bytes32(0));

        vm.prank(buyerWallet);
        uint256 tradeId = escrow.createTrade(_params(amount, taskHash, 0, 0, 7500, true));

        assertGt(tradeId, 0);
        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Created));
        Trade memory t = escrow.getTrade(tradeId);
        assertTrue(t.noFeedbackOptIn);
    }

    /// @dev Invalid gating: count > 0 but observedRate < thresholdRate — must always revert.
    function testFuzz_createTrade_invalidGating_reverts(
        uint256 amount,
        bytes32 taskHash,
        uint16 obsCount,
        uint16 obsRate,
        uint16 thresholdRate
    ) public {
        vm.assume(amount > 0);
        vm.assume(taskHash != bytes32(0));
        vm.assume(obsCount > 0);
        vm.assume(thresholdRate > 0);
        // obsRate strictly less than thresholdRate
        vm.assume(obsRate < thresholdRate);

        vm.prank(buyerWallet);
        vm.expectRevert(InvalidGatingParams.selector);
        escrow.createTrade(_params(amount, taskHash, obsRate, obsCount, thresholdRate, false));
    }

    /// @dev count == 0 without opt-in must always revert InvalidGatingParams.
    function testFuzz_createTrade_zeroCountNoOptIn_reverts(
        uint256 amount,
        bytes32 taskHash,
        uint16 thresholdRate
    ) public {
        vm.assume(amount > 0);
        vm.assume(taskHash != bytes32(0));

        vm.prank(buyerWallet);
        vm.expectRevert(InvalidGatingParams.selector);
        escrow.createTrade(_params(amount, taskHash, 0, 0, thresholdRate, false));
    }

    /// @dev amount == 0 must always revert InvalidAmount.
    function testFuzz_createTrade_zeroAmount_reverts(bytes32 taskHash, uint16 obsCount) public {
        vm.assume(taskHash != bytes32(0));
        vm.assume(obsCount > 0);

        vm.prank(buyerWallet);
        vm.expectRevert(InvalidAmount.selector);
        escrow.createTrade(_params(0, taskHash, 8000, obsCount, 7500, false));
    }

    /// @dev taskHash == 0 must always revert TaskHashZero.
    function testFuzz_createTrade_zeroTaskHash_reverts(uint256 amount, uint16 obsCount) public {
        vm.assume(amount > 0);
        vm.assume(obsCount > 0);

        vm.prank(buyerWallet);
        vm.expectRevert(TaskHashZero.selector);
        escrow.createTrade(_params(amount, bytes32(0), 8000, obsCount, 7500, false));
    }
}
