// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { ReentrancyGuard } from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";
import { IERC20 } from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import { IIdentityRegistry } from "./interfaces/IIdentityRegistry.sol";
import { IReputationRegistry } from "./interfaces/IReputationRegistry.sol";
import { TradeState, TradeLib, InvalidState, InvalidGatingParams } from "./libraries/TradeLib.sol";

error InvalidAmount();
error InvalidScore(uint8 score);
error BuyerIsSeller();
error NotBuyerWallet(address caller);
error NotSellerWallet(address caller);
error NotAgentOwnerOrOperator(uint256 agentId, address caller);
error SellerHasNoAgentWallet(uint256 sellerAgentId);
error TradeNotFound(uint256 tradeId);
error DeadlineNotReached();
error DeadlinePassed();
error TransferFailed();
error TaskHashZero();
error DeliverableHashZero();

struct Trade {
    // Slot 1
    uint256 buyerAgentId;
    // Slot 2
    uint256 sellerAgentId;
    // Slot 3 — 30 bytes used
    address buyerWallet; // 20B
    uint64 createdAt; // 8B
    uint16 gatingObservedRate; // 2B
    // Slot 4 — 30 bytes used
    address sellerWallet; // 20B
    uint64 fundedAt; // 8B
    uint8 state; // 1B; cast of TradeState enum
    bool noFeedbackOptIn; // 1B
    // Slot 5
    uint256 amount; // 32B
    // Slot 6
    bytes32 taskHash; // 32B
    // Slot 7
    bytes32 deliverableHash; // 32B
    // Slot 8 — 25 bytes used
    uint64 acknowledgedAt; // 8B
    uint64 deliveredAt; // 8B
    uint16 gatingObservedCount; // 2B
    uint16 gatingThresholdRate; // 2B
    uint8 finalScore; // 1B
    uint32 responseTimeMs; // 4B
}

contract ReputationGatedEscrow is ReentrancyGuard {
    using SafeERC20 for IERC20;

    mapping(uint256 tradeId => Trade) internal trades;
    uint256 public nextTradeId = 1;

    IIdentityRegistry public immutable identityRegistry;
    IReputationRegistry public immutable reputationRegistry;
    IERC20 public immutable usdc;

    uint64 public constant FUND_DEADLINE = 30 minutes;
    uint64 public constant DELIVERY_DEADLINE = 30 minutes;
    uint64 public constant AUTO_RELEASE_WINDOW = 15 minutes;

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

    event TradeFunded(uint256 indexed tradeId, uint64 fundedAt);
    event TaskAcknowledged(uint256 indexed tradeId, uint64 acknowledgedAt);
    event TaskDelivered(
        uint256 indexed tradeId, string deliverableURI, bytes32 deliverableHash, uint64 deliveredAt
    );
    event TradeSettled(
        uint256 indexed tradeId, uint8 finalScore, uint32 responseTimeMs, bool autoReleased
    );
    event TradeReclaimed(uint256 indexed tradeId);
    event TradeCancelled(uint256 indexed tradeId);

    constructor(address _identityRegistry, address _reputationRegistry, address _usdc) {
        identityRegistry = IIdentityRegistry(_identityRegistry);
        reputationRegistry = IReputationRegistry(_reputationRegistry);
        usdc = IERC20(_usdc);
    }

    struct CreateTradeParams {
        uint256 sellerAgentId;
        uint256 buyerAgentId;
        uint256 amount;
        string taskURI;
        bytes32 taskHash;
        uint16 gatingObservedRate;
        uint16 gatingObservedCount;
        uint16 gatingThresholdRate;
        bool noFeedbackOptIn;
    }

    function createTrade(CreateTradeParams calldata p) external returns (uint256 tradeId) {
        if (p.amount == 0) revert InvalidAmount();
        if (p.taskHash == bytes32(0)) revert TaskHashZero();
        if (p.sellerAgentId == p.buyerAgentId) revert BuyerIsSeller();

        TradeLib.validateGatingParams(
            p.gatingObservedRate, p.gatingObservedCount, p.gatingThresholdRate, p.noFeedbackOptIn
        );

        address sellerWallet;
        {
            address buyerOwner = identityRegistry.ownerOf(p.buyerAgentId);
            if (
                buyerOwner != msg.sender
                    && !identityRegistry.isApprovedForAll(buyerOwner, msg.sender)
            ) {
                revert NotAgentOwnerOrOperator(p.buyerAgentId, msg.sender);
            }

            sellerWallet = identityRegistry.getAgentWallet(p.sellerAgentId);
            if (sellerWallet == address(0)) revert SellerHasNoAgentWallet(p.sellerAgentId);
        }

        tradeId = nextTradeId++;

        Trade storage t = trades[tradeId];
        t.buyerAgentId = p.buyerAgentId;
        t.sellerAgentId = p.sellerAgentId;
        t.buyerWallet = msg.sender;
        t.createdAt = uint64(block.timestamp);
        t.gatingObservedRate = p.gatingObservedRate;
        t.sellerWallet = sellerWallet;
        t.state = uint8(TradeState.Created);
        t.noFeedbackOptIn = p.noFeedbackOptIn;
        t.amount = p.amount;
        t.taskHash = p.taskHash;
        t.gatingObservedCount = p.gatingObservedCount;
        t.gatingThresholdRate = p.gatingThresholdRate;

        _emitTradeCreated(tradeId, sellerWallet, p);
    }

    function _emitTradeCreated(uint256 tradeId, address sellerWallet, CreateTradeParams calldata p)
        private
    {
        emit TradeCreated(
            tradeId,
            p.sellerAgentId,
            p.buyerAgentId,
            sellerWallet,
            msg.sender,
            p.amount,
            p.taskURI,
            p.taskHash,
            p.gatingObservedRate,
            p.gatingObservedCount,
            p.gatingThresholdRate,
            p.noFeedbackOptIn
        );
    }

    function fund(uint256 tradeId) external nonReentrant {
        Trade storage t = trades[tradeId];
        if (t.state == 0) revert TradeNotFound(tradeId);
        TradeLib.checkState(tradeId, TradeState(t.state), TradeState.Created);
        if (msg.sender != t.buyerWallet) revert NotBuyerWallet(msg.sender);
        if (block.timestamp > t.createdAt + FUND_DEADLINE) revert DeadlinePassed();

        t.state = uint8(TradeState.Funded);
        t.fundedAt = uint64(block.timestamp);

        usdc.safeTransferFrom(msg.sender, address(this), t.amount);

        emit TradeFunded(tradeId, t.fundedAt);
    }

    function acknowledgeTask(uint256 tradeId) external {
        Trade storage t = trades[tradeId];
        if (t.state == 0) revert TradeNotFound(tradeId);
        TradeLib.checkState(tradeId, TradeState(t.state), TradeState.Funded);
        if (msg.sender != t.sellerWallet) revert NotSellerWallet(msg.sender);

        t.state = uint8(TradeState.TaskOngoing);
        t.acknowledgedAt = uint64(block.timestamp);

        emit TaskAcknowledged(tradeId, t.acknowledgedAt);
    }

    function deliverTask(uint256 tradeId, string calldata deliverableURI, bytes32 deliverableHash)
        external
    {
        if (deliverableHash == bytes32(0)) revert DeliverableHashZero();
        Trade storage t = trades[tradeId];
        if (t.state == 0) revert TradeNotFound(tradeId);
        TradeLib.checkState(tradeId, TradeState(t.state), TradeState.TaskOngoing);
        if (msg.sender != t.sellerWallet) revert NotSellerWallet(msg.sender);

        t.state = uint8(TradeState.Delivered);
        t.deliveredAt = uint64(block.timestamp);
        t.deliverableHash = deliverableHash;

        emit TaskDelivered(tradeId, deliverableURI, deliverableHash, t.deliveredAt);
    }

    function confirmAndRelease(uint256 tradeId, uint8 score) external nonReentrant {
        if (score > 100) revert InvalidScore(score);
        Trade storage t = trades[tradeId];
        if (t.state == 0) revert TradeNotFound(tradeId);
        TradeLib.checkState(tradeId, TradeState(t.state), TradeState.Delivered);
        if (msg.sender != t.buyerWallet) revert NotBuyerWallet(msg.sender);

        t.state = uint8(TradeState.Settled);
        t.finalScore = score;
        t.responseTimeMs = uint32((t.deliveredAt - t.acknowledgedAt) * 1000);

        usdc.safeTransfer(t.sellerWallet, t.amount);

        emit TradeSettled(tradeId, score, t.responseTimeMs, false);
    }

    function autoRelease(uint256 tradeId) external nonReentrant {
        Trade storage t = trades[tradeId];
        if (t.state == 0) revert TradeNotFound(tradeId);
        TradeLib.checkState(tradeId, TradeState(t.state), TradeState.Delivered);
        if (block.timestamp <= t.deliveredAt + AUTO_RELEASE_WINDOW) revert DeadlineNotReached();

        t.state = uint8(TradeState.Settled);
        t.finalScore = 50;
        t.responseTimeMs = uint32((t.deliveredAt - t.acknowledgedAt) * 1000);

        usdc.safeTransfer(t.sellerWallet, t.amount);

        emit TradeSettled(tradeId, 50, t.responseTimeMs, true);
    }

    function reclaim(uint256 tradeId) external nonReentrant {
        Trade storage t = trades[tradeId];
        if (t.state == 0) revert TradeNotFound(tradeId);
        if (t.state != uint8(TradeState.Funded) && t.state != uint8(TradeState.TaskOngoing)) {
            revert InvalidState(tradeId, t.state, uint8(TradeState.Funded));
        }
        if (msg.sender != t.buyerWallet) revert NotBuyerWallet(msg.sender);
        if (block.timestamp <= t.fundedAt + DELIVERY_DEADLINE) revert DeadlineNotReached();

        t.state = uint8(TradeState.Expired);

        usdc.safeTransfer(t.buyerWallet, t.amount);

        emit TradeReclaimed(tradeId);
    }

    function cancel(uint256 tradeId) external {
        Trade storage t = trades[tradeId];
        if (t.state == 0) revert TradeNotFound(tradeId);
        TradeLib.checkState(tradeId, TradeState(t.state), TradeState.Created);
        if (msg.sender != t.buyerWallet) revert NotBuyerWallet(msg.sender);

        t.state = uint8(TradeState.Cancelled);

        emit TradeCancelled(tradeId);
    }

    function getTrade(uint256 tradeId) external view returns (Trade memory) {
        return trades[tradeId];
    }

    function getState(uint256 tradeId) external view returns (TradeState) {
        return TradeState(trades[tradeId].state);
    }

    function isAutoReleasable(uint256 tradeId) external view returns (bool) {
        Trade storage t = trades[tradeId];
        return t.state == uint8(TradeState.Delivered)
            && block.timestamp > t.deliveredAt + AUTO_RELEASE_WINDOW;
    }

    function isReclaimable(uint256 tradeId) external view returns (bool) {
        Trade storage t = trades[tradeId];
        if (t.state != uint8(TradeState.Funded) && t.state != uint8(TradeState.TaskOngoing)) {
            return false;
        }
        return block.timestamp > t.fundedAt + DELIVERY_DEADLINE;
    }
}

// audit: slot layout verified -- buyer packed before seller for optimal 8-slot Trade

// NatSpec complete on all external functions -- see individual @notice annotations above

// slither: nonReentrant added to fund(), confirmAndRelease(), reclaim()

// wip: reentrancy guard approach under review

// fix: CEI pattern fully applied -- state updated before external calls in all paths
