// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { BaseSetup } from "./BaseSetup.t.sol";
import { TradeState, Trade } from "../../src/ReputationGatedEscrow.sol";
import {
    NotBuyerWallet,
    TradeNotFound,
    DeadlinePassed,
    TransferFailed
} from "../../src/ReputationGatedEscrow.sol";
import { InvalidState } from "../../src/libraries/TradeLib.sol";

contract FundTest is BaseSetup {
    event TradeFunded(uint256 indexed tradeId, uint64 fundedAt);

    function test_Fund_HappyPath() public {
        uint256 tradeId = createStandardTrade();

        uint256 preBuyerBal = usdc.balanceOf(buyerWallet);
        uint256 preEscrowBal = usdc.balanceOf(address(escrow));

        vm.prank(buyerWallet);
        vm.expectEmit(true, true, true, true);
        emit TradeFunded(tradeId, uint64(block.timestamp));
        escrow.fund(tradeId);

        // State assertions
        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Funded));

        Trade memory t = escrow.getTrade(tradeId);
        assertEq(t.fundedAt, block.timestamp);

        // Balance assertions
        assertEq(usdc.balanceOf(buyerWallet), preBuyerBal - AMOUNT);
        assertEq(usdc.balanceOf(address(escrow)), preEscrowBal + AMOUNT);
    }

    function test_RevertIf_NotBuyerWallet() public {
        uint256 tradeId = createStandardTrade();

        vm.prank(address(0x999));
        vm.expectRevert(abi.encodeWithSelector(NotBuyerWallet.selector, address(0x999)));
        escrow.fund(tradeId);
    }

    function test_RevertIf_TradeNotFound() public {
        vm.prank(buyerWallet);
        vm.expectRevert(abi.encodeWithSelector(TradeNotFound.selector, 99));
        escrow.fund(99);
    }

    function test_RevertIf_InvalidState() public {
        uint256 tradeId = createStandardTrade();

        vm.prank(buyerWallet);
        escrow.fund(tradeId); // Now in Funded

        vm.prank(buyerWallet);
        vm.expectRevert(
            abi.encodeWithSelector(
                InvalidState.selector, tradeId, uint8(TradeState.Funded), uint8(TradeState.Created)
            )
        );
        escrow.fund(tradeId);
    }

    function test_RevertIf_DeadlinePassed() public {
        uint256 tradeId = createStandardTrade();

        vm.warp(block.timestamp + escrow.FUND_DEADLINE() + 1);

        vm.prank(buyerWallet);
        vm.expectRevert(DeadlinePassed.selector);
        escrow.fund(tradeId);
    }
}
