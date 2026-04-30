// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { BaseSetup } from "./BaseSetup.t.sol";
import { TradeState, Trade } from "../../src/ReputationGatedEscrow.sol";
import {
    NotSellerWallet,
    TradeNotFound,
    DeliverableHashZero
} from "../../src/ReputationGatedEscrow.sol";
import { InvalidState } from "../../src/libraries/TradeLib.sol";

contract DeliverTaskTest is BaseSetup {
    event TaskDelivered(
        uint256 indexed tradeId, string deliverableURI, bytes32 deliverableHash, uint64 deliveredAt
    );

    function test_DeliverTask_HappyPath() public {
        uint256 tradeId = createStandardTrade();

        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        vm.prank(sellerWallet);
        vm.expectEmit(true, true, true, true);
        emit TaskDelivered(tradeId, DELIV_URI, DELIV_HASH, uint64(block.timestamp));
        escrow.deliverTask(tradeId, DELIV_URI, DELIV_HASH);

        assertEq(uint8(escrow.getState(tradeId)), uint8(TradeState.Delivered));

        Trade memory t = escrow.getTrade(tradeId);
        assertEq(t.deliverableHash, DELIV_HASH);
        assertEq(t.deliveredAt, block.timestamp);
    }

    function test_RevertIf_NotSellerWallet() public {
        uint256 tradeId = createStandardTrade();

        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        vm.prank(address(0x999));
        vm.expectRevert(abi.encodeWithSelector(NotSellerWallet.selector, address(0x999)));
        escrow.deliverTask(tradeId, DELIV_URI, DELIV_HASH);
    }

    function test_RevertIf_InvalidState() public {
        uint256 tradeId = createStandardTrade();

        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        // Currently in Funded
        vm.prank(sellerWallet);
        vm.expectRevert(
            abi.encodeWithSelector(
                InvalidState.selector,
                tradeId,
                uint8(TradeState.Funded),
                uint8(TradeState.TaskOngoing)
            )
        );
        escrow.deliverTask(tradeId, DELIV_URI, DELIV_HASH);
    }

    function test_RevertIf_DeliverableHashZero() public {
        uint256 tradeId = createStandardTrade();

        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        vm.prank(sellerWallet);
        vm.expectRevert(DeliverableHashZero.selector);
        escrow.deliverTask(tradeId, DELIV_URI, bytes32(0));
    }

    function test_RevertIf_TradeNotFound() public {
        vm.prank(sellerWallet);
        vm.expectRevert(abi.encodeWithSelector(TradeNotFound.selector, 999));
        escrow.deliverTask(999, DELIV_URI, DELIV_HASH);
    }
}
