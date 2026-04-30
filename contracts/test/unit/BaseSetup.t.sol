// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { ReputationGatedEscrow, TradeState } from "../../src/ReputationGatedEscrow.sol";
import { MockIdentityRegistry, MockReputationRegistry, MockERC20 } from "./Mocks.sol";

contract BaseSetup is Test {
    ReputationGatedEscrow public escrow;
    MockIdentityRegistry public identityRegistry;
    MockReputationRegistry public reputationRegistry;
    MockERC20 public usdc;

    uint256 public constant SELLER_AGENT_ID = 1;
    uint256 public constant BUYER_AGENT_ID = 2;
    uint256 public constant AMOUNT = 100 * 10 ** 6; // 100 USDC

    address public sellerWallet = address(0x111);
    address public buyerWallet = address(0x222);

    string public constant TASK_URI = "https://task.com";
    bytes32 public constant TASK_HASH = keccak256("task");

    string public constant DELIV_URI = "https://deliv.com";
    bytes32 public constant DELIV_HASH = keccak256("deliv");

    function setUp() public virtual {
        identityRegistry = new MockIdentityRegistry();
        reputationRegistry = new MockReputationRegistry();
        usdc = new MockERC20();

        escrow = new ReputationGatedEscrow(
            address(identityRegistry), address(reputationRegistry), address(usdc)
        );

        // Setup buyer
        identityRegistry.setOwner(BUYER_AGENT_ID, buyerWallet);
        identityRegistry.setWallet(BUYER_AGENT_ID, buyerWallet);

        // Setup seller
        identityRegistry.setOwner(SELLER_AGENT_ID, sellerWallet);
        identityRegistry.setWallet(SELLER_AGENT_ID, sellerWallet);

        // Mint USDC to buyer
        usdc.mint(buyerWallet, AMOUNT * 10);

        vm.prank(buyerWallet);
        usdc.approve(address(escrow), type(uint256).max);
    }

    function standardParams() public view returns (ReputationGatedEscrow.CreateTradeParams memory) {
        return ReputationGatedEscrow.CreateTradeParams({
            sellerAgentId: SELLER_AGENT_ID,
            buyerAgentId: BUYER_AGENT_ID,
            amount: AMOUNT,
            taskURI: TASK_URI,
            taskHash: TASK_HASH,
            gatingObservedRate: 8000,
            gatingObservedCount: 10,
            gatingThresholdRate: 7500,
            noFeedbackOptIn: false
        });
    }

    function createStandardTrade() public returns (uint256) {
        vm.prank(buyerWallet);
        return escrow.createTrade(standardParams());
    }
}
