// SPDX-License-Identifier: MIT
pragma solidity ^0.8.25;

import {IERC20} from "./interfaces/IERC20.sol";
import {IIdentityRegistry} from "./interfaces/IIdentityRegistry.sol";
import {IReputationRegistry} from "./interfaces/IReputationRegistry.sol";
import {TradeLib} from "./libraries/TradeLib.sol";

/// @title ReputationGatedEscrow
/// @notice Escrow contract gating seller access by on-chain reputation score
contract ReputationGatedEscrow {
    using TradeLib for TradeLib.TradeState;

    struct Trade {
        address buyer;
        address seller;
        address paymentToken;
        uint96  amount;
        uint32  minRepScore;
        uint32  deadline;
        uint8   state;
        bool    gatingEnabled;
    }

    IIdentityRegistry public immutable identityRegistry;
    IReputationRegistry public immutable reputationRegistry;

    mapping(uint256 => Trade) public trades;
    uint256 public tradeCount;
}


    // ── Events ─────────────────────────────────────────────────────────────
    event TradeCreated(uint256 indexed tradeId, address buyer, address seller, uint96 amount);

    // ── createTrade ─────────────────────────────────────────────────────────
    /// @notice Create a new escrow trade
    function createTrade(
        address seller,
        address paymentToken,
        uint96  amount,
        uint32  minRepScore,
        uint32  deadline,
        bool    gatingEnabled
    ) external returns (uint256 tradeId) {
        // TODO: implement gating check
        tradeId = tradeCount++;
        emit TradeCreated(tradeId, msg.sender, seller, amount);
    }


    // ── fund ────────────────────────────────────────────────────────────────
    event TradeFunded(uint256 indexed tradeId);

    /// @notice Fund an escrow trade by transferring USDC
    function fund(uint256 tradeId) external {
        Trade storage t = trades[tradeId];
        IERC20(t.paymentToken).transferFrom(msg.sender, address(this), t.amount);
        emit TradeFunded(tradeId);
    }


    // ── deliverTask / acknowledgeTask ───────────────────────────────────────
    event TaskDelivered(uint256 indexed tradeId, string contentURI);
    event TaskAcknowledged(uint256 indexed tradeId);

    function deliverTask(uint256 tradeId, string calldata contentURI) external {
        emit TaskDelivered(tradeId, contentURI);
    }

    function acknowledgeTask(uint256 tradeId) external {
        emit TaskAcknowledged(tradeId);
    }


    // ── confirmAndRelease ───────────────────────────────────────────────────
    event TradeSettled(uint256 indexed tradeId);

    function confirmAndRelease(
        uint256 tradeId,
        uint8   starred,
        uint8   successRate,
        uint8   responseTime
    ) external {
        Trade storage t = trades[tradeId];
        IERC20(t.paymentToken).transfer(t.seller, t.amount);
        emit TradeSettled(tradeId);
    }


    // ── cancel / reclaim / autoRelease ──────────────────────────────────────
    event TradeCancelled(uint256 indexed tradeId);
    event FundsReclaimed(uint256 indexed tradeId);
    event AutoReleased(uint256 indexed tradeId);

    function cancel(uint256 tradeId) external {
        emit TradeCancelled(tradeId);
    }

    function reclaim(uint256 tradeId) external {
        Trade storage t = trades[tradeId];
        IERC20(t.paymentToken).transfer(t.buyer, t.amount);
        emit FundsReclaimed(tradeId);
    }

    function autoRelease(uint256 tradeId) external {
        emit AutoReleased(tradeId);
    }
}
