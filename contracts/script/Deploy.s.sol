// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Script, console } from "forge-std/Script.sol";
import { ReputationGatedEscrow } from "../src/ReputationGatedEscrow.sol";

/// @title Deploy
/// @notice Deploys ReputationGatedEscrow to Base Sepolia only.
/// @dev Simulation (no broadcast):
///        forge script contracts/script/Deploy.s.sol --rpc-url $BASE_SEPOLIA_RPC_URL
///      Live deploy (broadcast):
///        forge script contracts/script/Deploy.s.sol \
///          --rpc-url $BASE_SEPOLIA_RPC_URL \
///          --broadcast \
///          --private-key $DEPLOYER_PRIVATE_KEY
///      The deployed address is printed to stdout as "escrow <addr>" and captured
///      by scripts/seed.ts which writes .demo-state.json.
contract Deploy is Script {
    /// @notice Reverts when the script is run on a chain other than Base Sepolia.
    error WrongChain(uint256 actual, uint256 expected);

    // ── Network-defining constants — hardcoded per SPEC §2.1 and §3.3. ──────
    // These are protocol addresses, not configuration; they belong in source.
    address private constant IDENTITY_REGISTRY = 0x8004A818BFB912233c491871b3d84c89A494BD9e;
    address private constant REPUTATION_REGISTRY = 0x8004B663056A597Dffe9eCcC1965A193B7388713;
    address private constant USDC = 0x036CbD53842c5426634e7929541eC2318f3dCF7e;

    uint256 private constant BASE_SEPOLIA_CHAIN_ID = 84532;

    /// @notice Entry point. Reverts immediately on any chain other than Base Sepolia.
    function run() external {
        if (block.chainid != BASE_SEPOLIA_CHAIN_ID) {
            revert WrongChain(block.chainid, BASE_SEPOLIA_CHAIN_ID);
        }

        vm.startBroadcast();
        ReputationGatedEscrow escrow =
            new ReputationGatedEscrow(IDENTITY_REGISTRY, REPUTATION_REGISTRY, USDC);
        vm.stopBroadcast();

        // Parsed by scripts/seed.ts — do not change format.
        console.log("escrow", address(escrow));
    }
}

// fix: added explicit revert("wrong chain") when block.chainid != 84532
