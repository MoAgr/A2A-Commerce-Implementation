// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { BaseSetup } from "./BaseSetup.t.sol";
import { ReputationGatedEscrow, TradeState, Trade } from "../../src/ReputationGatedEscrow.sol";
import {
    InvalidAmount,
    TaskHashZero,
    BuyerIsSeller,
    NotAgentOwnerOrOperator,
    SellerHasNoAgentWallet
} from "../../src/ReputationGatedEscrow.sol";
import { InvalidGatingParams } from "../../src/libraries/TradeLib.sol";

contract CreateTradeTest is BaseSetup {
    event TradeCreated(
        uint256 indexed tradeId,
        uint256 indexed sellerAgentId,
        uint256 indexed buyerAgentId,
        address sellerWallet,
        address buyerWallet,
        uint256 amount,
        string taskURI,
        bytes32 taskHash,
        uint16 gatingObservedRate,
        uint16 gatingObservedCount,
        uint16 gatingThresholdRate,
        bool noFeedbackOptIn
    );

    function test_CreateTrade_HappyPath() public {
        vm.prank(buyerWallet);
        vm.expectEmit(true, true, true, true);
        emit TradeCreated(
            1, // tradeId
            SELLER_AGENT_ID,
            BUYER_AGENT_ID,
            sellerWallet,
            buyerWallet,
            AMOUNT,
            TASK_URI,
            TASK_HASH,
            8000,
            10,
            7500,
            false
        );

        uint256 tradeId = escrow.createTrade(standardParams());

        assertEq(tradeId, 1);

        Trade memory t = escrow.getTrade(tradeId);

        assertEq(t.buyerAgentId, BUYER_AGENT_ID);
        assertEq(t.sellerAgentId, SELLER_AGENT_ID);
        assertEq(t.buyerWallet, buyerWallet);
        assertEq(t.createdAt, block.timestamp);
        assertEq(t.gatingObservedRate, 8000);
        assertEq(t.sellerWallet, sellerWallet);
        assertEq(t.fundedAt, 0);
        assertEq(t.state, uint8(TradeState.Created));
        assertEq(t.noFeedbackOptIn, false);
        assertEq(t.amount, AMOUNT);
        assertEq(t.taskHash, TASK_HASH);
        assertEq(t.deliverableHash, bytes32(0));
        assertEq(t.acknowledgedAt, 0);
        assertEq(t.deliveredAt, 0);
        assertEq(t.gatingObservedCount, 10);
        assertEq(t.gatingThresholdRate, 7500);
        assertEq(t.finalScore, 0);
        assertEq(t.responseTimeMs, 0);
    }

    function test_RevertIf_SellerHasNoAgentWallet() public {
        identityRegistry.setWallet(SELLER_AGENT_ID, address(0));

        vm.prank(buyerWallet);
        vm.expectRevert(abi.encodeWithSelector(SellerHasNoAgentWallet.selector, SELLER_AGENT_ID));
        escrow.createTrade(standardParams());
    }

    function test_RevertIf_NotAgentOwnerOrOperator() public {
        address randomCaller = address(0x999);
        vm.prank(randomCaller);
        vm.expectRevert(
            abi.encodeWithSelector(NotAgentOwnerOrOperator.selector, BUYER_AGENT_ID, randomCaller)
        );
        escrow.createTrade(standardParams());
    }

    function test_RevertIf_BuyerIsSeller() public {
        ReputationGatedEscrow.CreateTradeParams memory p = standardParams();
        p.sellerAgentId = BUYER_AGENT_ID;

        vm.prank(buyerWallet);
        vm.expectRevert(BuyerIsSeller.selector);
        escrow.createTrade(p);
    }

    function test_RevertIf_InvalidGatingParams_RateTooLow() public {
        ReputationGatedEscrow.CreateTradeParams memory p = standardParams();
        p.gatingObservedRate = 7000;
        p.gatingThresholdRate = 7500;

        vm.prank(buyerWallet);
        vm.expectRevert(InvalidGatingParams.selector);
        escrow.createTrade(p);
    }

    function test_RevertIf_InvalidGatingParams_ZeroCountWithoutOptIn() public {
        ReputationGatedEscrow.CreateTradeParams memory p = standardParams();
        p.gatingObservedRate = 0;
        p.gatingObservedCount = 0;
        p.noFeedbackOptIn = false;

        vm.prank(buyerWallet);
        vm.expectRevert(InvalidGatingParams.selector);
        escrow.createTrade(p);
    }

    function test_RevertIf_TaskHashZero() public {
        ReputationGatedEscrow.CreateTradeParams memory p = standardParams();
        p.taskHash = bytes32(0);

        vm.prank(buyerWallet);
        vm.expectRevert(TaskHashZero.selector);
        escrow.createTrade(p);
    }

    function test_RevertIf_InvalidAmount() public {
        ReputationGatedEscrow.CreateTradeParams memory p = standardParams();
        p.amount = 0;

        vm.prank(buyerWallet);
        vm.expectRevert(InvalidAmount.selector);
        escrow.createTrade(p);
    }

    function test_CreateTrade_WithOperator() public {
        address operator = address(0x333);
        identityRegistry.setOperator(buyerWallet, operator, true);

        vm.prank(operator);
        uint256 tradeId = escrow.createTrade(standardParams());
        assertEq(tradeId, 1);

        Trade memory t = escrow.getTrade(tradeId);
        assertEq(t.buyerWallet, operator);
    }
}
