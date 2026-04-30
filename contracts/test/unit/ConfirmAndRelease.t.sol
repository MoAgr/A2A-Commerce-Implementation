// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { BaseSetup } from "./BaseSetup.t.sol";
import { TradeState, Trade } from "../../src/ReputationGatedEscrow.sol";
import { NotBuyerWallet, InvalidScore, TradeNotFound } from "../../src/ReputationGatedEscrow.sol";
import { InvalidState } from "../../src/libraries/TradeLib.sol";

contract ConfirmAndReleaseTest is BaseSetup {
    event TradeSettled(
        uint256 indexed tradeId, uint8 finalScore, uint32 responseTimeMs, bool autoReleased
    );

    function test_ConfirmAndRelease_HappyPath() public {
        uint256 tradeId = createStandardTrade();

        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        vm.warp(block.timestamp + 5 seconds);

        vm.prank(sellerWallet);
        escrow.deliverTask(tradeId, DELIV_URI, DELIV_HASH);

        uint256 preEscrowBal = usdc.balanceOf(address(escrow));
        uint256 preSellerBal = usdc.balanceOf(sellerWallet);

        vm.prank(buyerWallet);
        vm.expectEmit(true, true, true, true);
        emit TradeSettled(tradeId, 95, 5000, false);
        escrow.confirmAndRelease(tradeId, 95);

        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Settled));

        Trade memory t = escrow.getTrade(tradeId);
        assertEq(t.finalScore, 95);
        assertEq(t.responseTimeMs, 5000);

        // Balance assertions
        assertEq(usdc.balanceOf(address(escrow)), preEscrowBal - AMOUNT);
        assertEq(usdc.balanceOf(sellerWallet), preSellerBal + AMOUNT);
    }

    function test_RevertIf_NotBuyerWallet() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);
        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);
        vm.prank(sellerWallet);
        escrow.deliverTask(tradeId, DELIV_URI, DELIV_HASH);

        vm.prank(address(0x999));
        vm.expectRevert(abi.encodeWithSelector(NotBuyerWallet.selector, address(0x999)));
        escrow.confirmAndRelease(tradeId, 95);
    }

    function test_RevertIf_InvalidState() public {
        uint256 tradeId = createStandardTrade();

        vm.prank(buyerWallet);
        vm.expectRevert(
            abi.encodeWithSelector(
                InvalidState.selector,
                tradeId,
                uint8(TradeState.Created),
                uint8(TradeState.Delivered)
            )
        );
        escrow.confirmAndRelease(tradeId, 95);
    }

    function test_RevertIf_InvalidScore() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);
        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);
        vm.prank(sellerWallet);
        escrow.deliverTask(tradeId, DELIV_URI, DELIV_HASH);

        vm.prank(buyerWallet);
        vm.expectRevert(abi.encodeWithSelector(InvalidScore.selector, 101));
        escrow.confirmAndRelease(tradeId, 101);
    }

    function test_RevertIf_TradeNotFound() public {
        vm.prank(buyerWallet);
        vm.expectRevert(abi.encodeWithSelector(TradeNotFound.selector, 999));
        escrow.confirmAndRelease(999, 95);
    }
}
