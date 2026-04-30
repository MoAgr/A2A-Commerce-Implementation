// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { BaseSetup } from "./BaseSetup.t.sol";
import { TradeState, Trade } from "../../src/ReputationGatedEscrow.sol";
import { NotSellerWallet, TradeNotFound } from "../../src/ReputationGatedEscrow.sol";
import { InvalidState } from "../../src/libraries/TradeLib.sol";

contract AcknowledgeTaskTest is BaseSetup {
    event TaskAcknowledged(uint256 indexed tradeId, uint64 acknowledgedAt);

    function test_AcknowledgeTask_HappyPath() public {
        uint256 tradeId = createStandardTrade();

        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        vm.prank(sellerWallet);
        vm.expectEmit(true, true, true, true);
        emit TaskAcknowledged(tradeId, uint64(block.timestamp));
        escrow.acknowledgeTask(tradeId);

        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.TaskOngoing));

        Trade memory t = escrow.getTrade(tradeId);
        assertEq(t.acknowledgedAt, block.timestamp);
    }

    function test_RevertIf_NotSellerWallet() public {
        uint256 tradeId = createStandardTrade();

        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        vm.prank(address(0x999));
        vm.expectRevert(abi.encodeWithSelector(NotSellerWallet.selector, address(0x999)));
        escrow.acknowledgeTask(tradeId);
    }

    function test_RevertIf_InvalidState() public {
        uint256 tradeId = createStandardTrade();

        // Currently in Created
        vm.prank(sellerWallet);
        vm.expectRevert(
            abi.encodeWithSelector(
                InvalidState.selector, tradeId, uint8(TradeState.Created), uint8(TradeState.Funded)
            )
        );
        escrow.acknowledgeTask(tradeId);
    }

    function test_RevertIf_TradeNotFound() public {
        vm.prank(sellerWallet);
        vm.expectRevert(abi.encodeWithSelector(TradeNotFound.selector, 999));
        escrow.acknowledgeTask(999);
    }
}
