// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { BaseSetup } from "./BaseSetup.t.sol";
import { TradeState } from "../../src/ReputationGatedEscrow.sol";
import {
    NotBuyerWallet,
    DeadlineNotReached,
    TradeNotFound
} from "../../src/ReputationGatedEscrow.sol";
import { InvalidState } from "../../src/libraries/TradeLib.sol";

contract ReclaimTest is BaseSetup {
    event TradeReclaimed(uint256 indexed tradeId);

    function test_Reclaim_HappyPath_FromFunded() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        vm.warp(block.timestamp + escrow.DELIVERY_DEADLINE() + 1);

        uint256 preBuyerBal = usdc.balanceOf(buyerWallet);
        uint256 preEscrowBal = usdc.balanceOf(address(escrow));

        vm.prank(buyerWallet);
        vm.expectEmit(true, true, true, true);
        emit TradeReclaimed(tradeId);
        escrow.reclaim(tradeId);

        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Expired));
        assertEq(usdc.balanceOf(buyerWallet), preBuyerBal + AMOUNT);
        assertEq(usdc.balanceOf(address(escrow)), preEscrowBal - AMOUNT);
    }

    function test_Reclaim_HappyPath_FromTaskOngoing() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);
        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        vm.warp(block.timestamp + escrow.DELIVERY_DEADLINE() + 1);

        uint256 preBuyerBal = usdc.balanceOf(buyerWallet);
        uint256 preEscrowBal = usdc.balanceOf(address(escrow));

        vm.prank(buyerWallet);
        vm.expectEmit(true, true, true, true);
        emit TradeReclaimed(tradeId);
        escrow.reclaim(tradeId);

        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Expired));
        assertEq(usdc.balanceOf(buyerWallet), preBuyerBal + AMOUNT);
        assertEq(usdc.balanceOf(address(escrow)), preEscrowBal - AMOUNT);
    }

    function test_RevertIf_CannotReclaimFromDelivered() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);
        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);
        vm.prank(sellerWallet);
        escrow.deliverTask(tradeId, DELIV_URI, DELIV_HASH);

        vm.warp(block.timestamp + escrow.DELIVERY_DEADLINE() + 1);

        vm.prank(buyerWallet);
        vm.expectRevert(
            abi.encodeWithSelector(
                InvalidState.selector,
                tradeId,
                uint8(TradeState.Delivered),
                uint8(TradeState.Funded)
            )
        );
        escrow.reclaim(tradeId);
    }

    function test_RevertIf_NotBuyerWallet() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        vm.warp(block.timestamp + escrow.DELIVERY_DEADLINE() + 1);

        vm.prank(address(0x999));
        vm.expectRevert(abi.encodeWithSelector(NotBuyerWallet.selector, address(0x999)));
        escrow.reclaim(tradeId);
    }

    function test_RevertIf_DeadlineNotReached() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        vm.warp(block.timestamp + escrow.DELIVERY_DEADLINE());

        vm.prank(buyerWallet);
        vm.expectRevert(DeadlineNotReached.selector);
        escrow.reclaim(tradeId);
    }

    function test_RevertIf_TradeNotFound() public {
        vm.prank(buyerWallet);
        vm.expectRevert(abi.encodeWithSelector(TradeNotFound.selector, 999));
        escrow.reclaim(999);
    }
}
