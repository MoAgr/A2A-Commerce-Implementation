// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { BaseSetup } from "./BaseSetup.t.sol";
import { TradeState } from "../../src/ReputationGatedEscrow.sol";
import { NotBuyerWallet, TradeNotFound } from "../../src/ReputationGatedEscrow.sol";
import { InvalidState } from "../../src/libraries/TradeLib.sol";

contract CancelTest is BaseSetup {
    event TradeCancelled(uint256 indexed tradeId);

    function test_Cancel_HappyPath() public {
        uint256 tradeId = createStandardTrade();

        uint256 preEscrowBal = usdc.balanceOf(address(escrow));

        vm.prank(buyerWallet);
        vm.expectEmit(true, true, true, true);
        emit TradeCancelled(tradeId);
        escrow.cancel(tradeId);

        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Cancelled));
        assertEq(usdc.balanceOf(address(escrow)), preEscrowBal); // INV-08
    }

    function test_RevertIf_NotBuyerWallet() public {
        uint256 tradeId = createStandardTrade();

        vm.prank(address(0x999));
        vm.expectRevert(abi.encodeWithSelector(NotBuyerWallet.selector, address(0x999)));
        escrow.cancel(tradeId);
    }

    function test_RevertIf_InvalidState_Funded() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        vm.prank(buyerWallet);
        vm.expectRevert(
            abi.encodeWithSelector(
                InvalidState.selector, tradeId, uint8(TradeState.Funded), uint8(TradeState.Created)
            )
        );
        escrow.cancel(tradeId);
    }

    function test_RevertIf_InvalidState_TaskOngoing() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);
        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        vm.prank(buyerWallet);
        vm.expectRevert(
            abi.encodeWithSelector(
                InvalidState.selector,
                tradeId,
                uint8(TradeState.TaskOngoing),
                uint8(TradeState.Created)
            )
        );
        escrow.cancel(tradeId);
    }

    function test_RevertIf_InvalidState_Delivered() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);
        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);
        vm.prank(sellerWallet);
        escrow.deliverTask(tradeId, DELIV_URI, DELIV_HASH);

        vm.prank(buyerWallet);
        vm.expectRevert(
            abi.encodeWithSelector(
                InvalidState.selector,
                tradeId,
                uint8(TradeState.Delivered),
                uint8(TradeState.Created)
            )
        );
        escrow.cancel(tradeId);
    }

    function test_RevertIf_InvalidState_Settled() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);
        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);
        vm.prank(sellerWallet);
        escrow.deliverTask(tradeId, DELIV_URI, DELIV_HASH);
        vm.prank(buyerWallet);
        escrow.confirmAndRelease(tradeId, 95);

        vm.prank(buyerWallet);
        vm.expectRevert(
            abi.encodeWithSelector(
                InvalidState.selector, tradeId, uint8(TradeState.Settled), uint8(TradeState.Created)
            )
        );
        escrow.cancel(tradeId);
    }

    function test_RevertIf_InvalidState_Expired() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.fund(tradeId);
        vm.warp(block.timestamp + escrow.DELIVERY_DEADLINE() + 1);
        vm.prank(buyerWallet);
        escrow.reclaim(tradeId);

        vm.prank(buyerWallet);
        vm.expectRevert(
            abi.encodeWithSelector(
                InvalidState.selector, tradeId, uint8(TradeState.Expired), uint8(TradeState.Created)
            )
        );
        escrow.cancel(tradeId);
    }

    function test_RevertIf_InvalidState_Cancelled() public {
        uint256 tradeId = createStandardTrade();
        vm.prank(buyerWallet);
        escrow.cancel(tradeId);

        vm.prank(buyerWallet);
        vm.expectRevert(
            abi.encodeWithSelector(
                InvalidState.selector,
                tradeId,
                uint8(TradeState.Cancelled),
                uint8(TradeState.Created)
            )
        );
        escrow.cancel(tradeId);
    }

    function test_RevertIf_TradeNotFound() public {
        vm.prank(buyerWallet);
        vm.expectRevert(abi.encodeWithSelector(TradeNotFound.selector, 999));
        escrow.cancel(999);
    }
}
