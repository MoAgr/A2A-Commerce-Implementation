// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { ReputationGatedEscrow, TradeState, Trade } from "../../src/ReputationGatedEscrow.sol";
import { MockIdentityRegistry, MockReputationRegistry, MockERC20 } from "../unit/Mocks.sol";
import { EscrowHandler } from "./EscrowHandler.sol";

/// @dev Invariant test suite for ReputationGatedEscrow.
///
/// EscrowHandler is the sole fuzzer target (registered via targetContract).
/// The invariant functions read ghost state from the handler after each call sequence.
///
/// INV-01  Sum of locked amounts == USDC balance of escrow.
/// INV-02  Trade state never moves backward in the state graph.
/// INV-03  Total USDC paid out == sum of amounts for Settled trades.
/// INV-04  Total USDC refunded == sum of amounts for Expired trades.
/// INV-05  Every Settled trade has finalScore in [0, 100].
/// INV-06  trades[0].state == None (sentinel tradeId is always empty).
/// INV-07  For every trade, sellerWallet matches the snapshotted wallet at creation.
/// INV-08  Cancelled trades never contribute to paid-out or refunded totals.
contract Invariants is Test {
    ReputationGatedEscrow internal escrow;
    MockIdentityRegistry internal identityRegistry;
    MockERC20 internal usdc;
    EscrowHandler internal handler;

    function setUp() public {
        identityRegistry = new MockIdentityRegistry();
        MockReputationRegistry reputationRegistry = new MockReputationRegistry();
        usdc = new MockERC20();

        escrow = new ReputationGatedEscrow(
            address(identityRegistry), address(reputationRegistry), address(usdc)
        );

        handler = new EscrowHandler(escrow, identityRegistry, usdc);

        // Restrict the fuzzer to call only handler functions.
        targetContract(address(handler));
    }

    // ── Internal helpers ──────────────────────────────────────────────────────

    function _sumAmountsByState(TradeState state) internal view returns (uint256 total) {
        uint256 count = handler.activeTradeCount();
        for (uint256 i = 0; i < count; i++) {
            uint256 id = handler.activeTradeIds(i);
            if (escrow.getState(id) == state) {
                total += escrow.getTrade(id).amount;
            }
        }
    }

    function _totalCreatedAmounts() internal view returns (uint256 total) {
        uint256 count = handler.activeTradeCount();
        for (uint256 i = 0; i < count; i++) {
            total += escrow.getTrade(handler.activeTradeIds(i)).amount;
        }
    }

    // ── INV-01 ────────────────────────────────────────────────────────────────

    function invariant_INV01_lockedEqualsBalance() public view {
        assertEq(
            handler.ghostTotalLocked(),
            usdc.balanceOf(address(escrow)),
            "INV-01: locked ghost != escrow USDC balance"
        );
    }

    // ── INV-02 ────────────────────────────────────────────────────────────────

    function invariant_INV02_noBackwardTransition() public view {
        uint256 count = handler.activeTradeCount();
        for (uint256 i = 0; i < count; i++) {
            uint256 id = handler.activeTradeIds(i);
            uint8 current = uint8(escrow.getState(id));
            uint8 last = handler.lastKnownState(id);
            assertGe(current, last, "INV-02: trade state moved backward");
        }
    }

    // ── INV-03 ────────────────────────────────────────────────────────────────

    function invariant_INV03_paidOutMatchesSettled() public view {
        assertEq(
            handler.ghostTotalPaidOut(),
            _sumAmountsByState(TradeState.Settled),
            "INV-03: ghostTotalPaidOut != sum of Settled amounts"
        );
    }

    // ── INV-04 ────────────────────────────────────────────────────────────────

    function invariant_INV04_refundedMatchesExpired() public view {
        assertEq(
            handler.ghostTotalRefunded(),
            _sumAmountsByState(TradeState.Expired),
            "INV-04: ghostTotalRefunded != sum of Expired amounts"
        );
    }

    // ── INV-05 ────────────────────────────────────────────────────────────────

    function invariant_INV05_settledScoreInRange() public view {
        uint256 count = handler.activeTradeCount();
        for (uint256 i = 0; i < count; i++) {
            uint256 id = handler.activeTradeIds(i);
            if (escrow.getState(id) == TradeState.Settled) {
                Trade memory t = escrow.getTrade(id);
                assertLe(t.finalScore, 100, "INV-05: finalScore > 100 on Settled trade");
            }
        }
    }

    // ── INV-06 ────────────────────────────────────────────────────────────────

    function invariant_INV06_tradeZeroSentinel() public view {
        assertEq(uint8(escrow.getState(0)), uint8(TradeState.None), "INV-06: trades[0] is not None");
    }

    // ── INV-07 ────────────────────────────────────────────────────────────────

    function invariant_INV07_sellerWalletSnapshot() public view {
        uint256 count = handler.activeTradeCount();
        for (uint256 i = 0; i < count; i++) {
            uint256 id = handler.activeTradeIds(i);
            Trade memory t = escrow.getTrade(id);
            assertEq(
                t.sellerWallet,
                handler.snapshotSellerWallet(id),
                "INV-07: sellerWallet differs from creation snapshot"
            );
        }
    }

    // ── INV-08 ────────────────────────────────────────────────────────────────

    // Cancelled trades must never contribute to paid-out or refunded totals.
    // INV-03 and INV-04 already tie the ghosts to on-chain state, so this
    // adds an explicit balance conservation check as belt-and-suspenders.
    function invariant_INV08_cancelledNoTransfer() public view {
        uint256 cancelled = _sumAmountsByState(TradeState.Cancelled);
        if (cancelled == 0) return;

        uint256 totalMinted = _totalCreatedAmounts();
        uint256 tracked = handler.ghostTotalLocked() + handler.ghostTotalPaidOut()
            + handler.ghostTotalRefunded() + _sumAmountsByState(TradeState.Created) + cancelled;
        assertEq(tracked, totalMinted, "INV-08: accounting leak - cancelled amounts not balanced");
    }
}

// fix: ghost variable tracking corrected -- use pre-call snapshots not post
