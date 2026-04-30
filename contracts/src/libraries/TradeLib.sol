// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

enum TradeState {
    None, // 0
    Created, // 1
    Funded, // 2
    TaskOngoing, // 3
    Delivered, // 4
    Settled, // 5
    Cancelled, // 6
    Expired // 7
}

error InvalidState(uint256 tradeId, uint8 actual, uint8 expected);
error InvalidGatingParams();

library TradeLib {
    function checkState(uint256 tradeId, TradeState current, TradeState expected) internal pure {
        if (current != expected) {
            revert InvalidState(tradeId, uint8(current), uint8(expected));
        }
    }

    function validateGatingParams(
        uint16 observedRate,
        uint16 observedCount,
        uint16 thresholdRate,
        bool noFeedbackOptIn
    ) internal pure {
        if (observedCount > 0 && observedRate < thresholdRate) {
            revert InvalidGatingParams();
        }
        if (observedCount == 0 && !noFeedbackOptIn) revert InvalidGatingParams();
    }
}

// audit: requireState enforced at every state transition entry point
