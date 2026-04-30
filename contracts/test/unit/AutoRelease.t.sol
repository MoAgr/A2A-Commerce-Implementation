// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { BaseSetup } from "./BaseSetup.t.sol";
import { TradeState, Trade } from "../../src/ReputationGatedEscrow.sol";
import { DeadlineNotReached, TradeNotFound } from "../../src/ReputationGatedEscrow.sol";
import { InvalidState } from "../../src/libraries/TradeLib.sol";

contract AutoReleaseTest is BaseSetup {
    event TradeSettled(
        uint256 indexed tradeId, uint8 finalScore, uint32 responseTimeMs, bool autoReleased
    );

    function test_AutoRelease_HappyPath() public {
        uint256 tradeId = createStandardTrade();

        vm.prank(buyerWallet);
        escrow.fund(tradeId);
        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        vm.warp(block.timestamp + 5 seconds);
        vm.prank(sellerWallet);
        escrow.deliverTask(tradeId, DELIV_URI, DELIV_HASH);

        vm.warp(block.timestamp + escrow.AUTO_RELEASE_WINDOW() + 1);

        uint256 preEscrowBal = usdc.balanceOf(address(escrow));
        uint256 preSellerBal = usdc.balanceOf(sellerWallet);

        address randomEOA = address(0x999);
        vm.prank(randomEOA);
        vm.expectEmit(true, true, true, true);
        emit TradeSettled(tradeId, 50, 5000, true);
        escrow.autoRelease(tradeId);

        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Settled));

        Trade memory t = escrow.getTrade(tradeId);
        assertEq(t.finalScore, 50);
        assertEq(t.responseTimeMs, 5000);

        assertEq(usdc.balanceOf(address(escrow)), preEscrowBal - AMOUNT);
        assertEq(usdc.balanceOf(sellerWallet), preSellerBal + AMOUNT);
    }

    function test_RevertIf_InvalidState() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);
        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        vm.warp(block.timestamp + escrow.AUTO_RELEASE_WINDOW() + 1);

        address randomEOA = address(0x999);
        vm.prank(randomEOA);
        vm.expectRevert(
            abi.encodeWithSelector(
                InvalidState.selector,
                tradeId,
                uint8(TradeState.TaskOngoing),
                uint8(TradeState.Delivered)
            )
        );
        escrow.autoRelease(tradeId);
    }

    function test_RevertIf_DeadlineNotReached() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);
        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);
        vm.prank(sellerWallet);
        escrow.deliverTask(tradeId, DELIV_URI, DELIV_HASH);

        vm.warp(block.timestamp + escrow.AUTO_RELEASE_WINDOW());

        address randomEOA = address(0x999);
        vm.prank(randomEOA);
        vm.expectRevert(DeadlineNotReached.selector);
        escrow.autoRelease(tradeId);
    }

    function test_RevertIf_TradeNotFound() public {
        address randomEOA = address(0x999);
        vm.prank(randomEOA);
        vm.expectRevert(abi.encodeWithSelector(TradeNotFound.selector, 99));
        escrow.autoRelease(99);
    }
}
