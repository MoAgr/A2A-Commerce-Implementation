// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { BaseSetup } from "./BaseSetup.t.sol";
import { TradeState } from "../../src/ReputationGatedEscrow.sol";

contract ViewsTest is BaseSetup {
    function test_isAutoReleasable() public {
        uint256 tradeId = createStandardTrade();

        // State: Created
        assertFalse(escrow.isAutoReleasable(tradeId));

        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        vm.prank(sellerWallet);
        escrow.deliverTask(tradeId, DELIV_URI, DELIV_HASH);

        // State: Delivered, before window
        assertFalse(escrow.isAutoReleasable(tradeId));

        vm.warp(block.timestamp + escrow.AUTO_RELEASE_WINDOW() + 1);

        // State: Delivered, after window
        assertTrue(escrow.isAutoReleasable(tradeId));

        vm.prank(buyerWallet);
        escrow.confirmAndRelease(tradeId, 95);

        // State: Settled
        assertFalse(escrow.isAutoReleasable(tradeId));
    }

    function test_isReclaimable() public {
        uint256 tradeId = createStandardTrade();

        // State: Created
        assertFalse(escrow.isReclaimable(tradeId));

        vm.prank(buyerWallet);
        escrow.fund(tradeId);

        // State: Funded, before deadline
        assertFalse(escrow.isReclaimable(tradeId));

        vm.warp(block.timestamp + escrow.DELIVERY_DEADLINE() + 1);

        // State: Funded, after deadline
        assertTrue(escrow.isReclaimable(tradeId));

        vm.prank(sellerWallet);
        escrow.acknowledgeTask(tradeId);

        // State: TaskOngoing, after deadline
        assertTrue(escrow.isReclaimable(tradeId));

        vm.prank(sellerWallet);
        escrow.deliverTask(tradeId, DELIV_URI, DELIV_HASH);

        // State: Delivered (not in Funded/TaskOngoing)
        assertFalse(escrow.isReclaimable(tradeId));
    }
}
