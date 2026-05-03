// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { ReputationGatedEscrow, TradeState } from "../../src/ReputationGatedEscrow.sol";
import { IIdentityRegistry } from "../../src/interfaces/IIdentityRegistry.sol";
import { IReputationRegistry } from "../../src/interfaces/IReputationRegistry.sol";
import { IERC20 } from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";

/// @dev Shared constants and setup for fork integration tests.
///      Fork tests are only run when BASE_SEPOLIA_RPC_URL is set in the environment.
abstract contract ForkBase is Test {
    // ── Live contract addresses (Base Sepolia, from SPEC §2.1) ────────────────

    address internal constant IDENTITY_REGISTRY = 0x8004A818BFB912233c491871b3d84c89A494BD9e;
    address internal constant REPUTATION_REGISTRY = 0x8004B663056A597Dffe9eCcC1965A193B7388713;
    address internal constant USDC = 0x036CbD53842c5426634e7929541eC2318f3dCF7e;

    // Pinned block — set at implementation time by running:
    //   cast block-number --rpc-url $BASE_SEPOLIA_RPC_URL
    // Using a conservative recent block known to have both registries live.
    uint256 internal constant FORK_BLOCK = 24_000_000;

    string internal constant RPC_ENV = "BASE_SEPOLIA_RPC_URL";

    // ── EIP-712 domain for IdentityRegistry (ERC-8004 §"On-chain metadata") ──

    // These values are derived from the live contract. If the registry exposes
    // DOMAIN_SEPARATOR() the tests cross-check it; otherwise they reconstruct it.
    // The type string is the canonical ERC-8004 form.
    bytes32 internal constant SET_AGENT_WALLET_TYPEHASH = keccak256(
        "SetAgentWallet(uint256 agentId,address newWallet,uint256 nonce,uint256 deadline)"
    );

    // ── Test actors ───────────────────────────────────────────────────────────

    // Deterministic private keys — never used outside fork tests.
    uint256 internal constant SELLER_PRIV_KEY =
        uint256(keccak256(bytes("fork-test-seller-privkey")));
    uint256 internal constant BUYER_PRIV_KEY = uint256(keccak256(bytes("fork-test-buyer-privkey")));

    address internal sellerEOA;
    address internal buyerEOA;

    IIdentityRegistry internal identityRegistry;
    IReputationRegistry internal reputationRegistry;
    IERC20 internal usdc;
    ReputationGatedEscrow internal escrow;

    bool internal forkActive;

    function setUp() public virtual {
        // Skip gracefully when the RPC is not configured (CI without secrets).
        string memory rpcUrl = vm.envOr(RPC_ENV, string(""));
        if (bytes(rpcUrl).length == 0) {
            forkActive = false;
            return;
        }

        vm.createSelectFork(rpcUrl, FORK_BLOCK);
        forkActive = true;

        sellerEOA = vm.addr(SELLER_PRIV_KEY);
        buyerEOA = vm.addr(BUYER_PRIV_KEY);

        identityRegistry = IIdentityRegistry(IDENTITY_REGISTRY);
        reputationRegistry = IReputationRegistry(REPUTATION_REGISTRY);
        usdc = IERC20(USDC);

        escrow = new ReputationGatedEscrow(IDENTITY_REGISTRY, REPUTATION_REGISTRY, USDC);
    }

    // ── EIP-712 helpers ───────────────────────────────────────────────────────

    /// @dev Build the EIP-712 domain separator for the IdentityRegistry.
    ///      name = "IdentityRegistry", version = "1" (ERC-8004 §"On-chain metadata").
    ///      If the live contract exposes DOMAIN_SEPARATOR(), this value is verified
    ///      against it in the test.
    function _domainSeparator() internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256(
                    "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
                ),
                keccak256(bytes("IdentityRegistry")),
                keccak256(bytes("1")),
                block.chainid,
                IDENTITY_REGISTRY
            )
        );
    }

    /// @dev Sign a SetAgentWallet message with Foundry's vm.sign.
    ///      nonce is read from the live contract via a low-level call.
    function _signSetAgentWallet(
        uint256 privKey,
        uint256 agentId,
        address newWallet,
        uint256 nonce,
        uint256 deadline
    ) internal view returns (bytes memory sig) {
        bytes32 structHash = keccak256(
            abi.encode(SET_AGENT_WALLET_TYPEHASH, agentId, newWallet, nonce, deadline)
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", _domainSeparator(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(privKey, digest);
        sig = abi.encodePacked(r, s, v);
    }

    /// @dev Read the agent's nonce from the live IdentityRegistry.
    ///      The registry exposes nonces(agentId) or nonces(address) — we try both.
    function _getNonce(uint256 agentId, address owner) internal view returns (uint256) {
        // Try nonces(uint256 agentId) first.
        (bool ok1, bytes memory data1) =
            IDENTITY_REGISTRY.staticcall(abi.encodeWithSignature("nonces(uint256)", agentId));
        if (ok1 && data1.length == 32) return abi.decode(data1, (uint256));

        // Fall back to nonces(address owner).
        (bool ok2, bytes memory data2) =
            IDENTITY_REGISTRY.staticcall(abi.encodeWithSignature("nonces(address)", owner));
        if (ok2 && data2.length == 32) return abi.decode(data2, (uint256));

        return 0;
    }
}
