// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { ForkBase } from "./ForkBase.sol";

/// @dev IT-02: Read getSummary from the real ReputationRegistry and verify the
///             buyer-side gating algorithm produces the expected proceed/abort decision.
///
/// Strategy: We use any agent that has feedback from at least one known reviewer.
/// Since .demo-state.json is gitignored and may not exist, we gracefully skip
/// the assertion when the env var KNOWN_AGENT_ID is not set and instead verify
/// the algorithm mechanics using a synthetic fresh agent (count=0 → abort).
///
/// When KNOWN_AGENT_ID and KNOWN_REVIEWER are set, we verify the live data path.
///
/// Run with: forge test --match-path "test/integration/ForkIT02.t.sol" \
///             --fork-url $BASE_SEPOLIA_RPC_URL --fork-block-number 24000000 -vvv
contract ForkIT02 is ForkBase {
    // Gating constants from SPEC §5.2.
    uint256 internal constant REQUIRED_BPS = 7500; // 75%
    uint256 internal constant MIN_SAMPLES = 3;

    function setUp() public override {
        super.setUp();
    }

    /// @dev Off-chain gating algorithm reproduced in Solidity for deterministic testing.
    function _gatingDecision(uint64 count, int128 summaryValue, uint8 decimals)
        internal
        pure
        returns (bool proceed)
    {
        if (count == 0) return false;
        if (count < uint64(MIN_SAMPLES)) return false;

        // summaryValue is in [0, 100] with valueDecimals=0 (per SPEC §3.6 seeding convention).
        // Convert to basis points: bps = summaryValue * 100 / 10**decimals.
        uint256 rateBps = (uint256(uint128(summaryValue)) * 100) / (10 ** uint256(decimals));
        return rateBps >= REQUIRED_BPS;
    }

    /// @dev Synthetic path: fresh agent has no feedback → gating must abort.
    function test_IT02_freshAgent_gating_aborts() public {
        if (!forkActive) return;

        // Register a fresh agent that has zero feedback history.
        address freshOwner = makeAddr("freshOwner");
        vm.prank(freshOwner);
        uint256 freshAgentId = identityRegistry.register("https://fresh.test/agent.json");

        address[] memory reviewers = new address[](1);
        reviewers[0] = makeAddr("reviewer");

        (uint64 count, int128 summaryValue, uint8 decimals) =
            reputationRegistry.getSummary(freshAgentId, reviewers, "successRate", "");

        bool proceed = _gatingDecision(count, summaryValue, decimals);
        assertFalse(proceed, "fresh agent with no feedback should not pass gating");
    }

    /// @dev Live data path (only when KNOWN_AGENT_ID and KNOWN_REVIEWER are set).
    ///      Verifies that an agent with sufficient feedback passes the gating algorithm.
    function test_IT02_knownAgent_gating_fromLiveData() public {
        if (!forkActive) return;

        string memory agentIdStr = vm.envOr("KNOWN_AGENT_ID", string(""));
        string memory reviewerStr = vm.envOr("KNOWN_REVIEWER", string(""));
        if (bytes(agentIdStr).length == 0 || bytes(reviewerStr).length == 0) {
            // Skip: live data not seeded yet (Phase 4 will set these env vars).
            return;
        }

        uint256 knownAgentId = vm.parseUint(agentIdStr);
        address knownReviewer = vm.parseAddress(reviewerStr);

        address[] memory reviewers = new address[](1);
        reviewers[0] = knownReviewer;

        (uint64 count, int128 summaryValue, uint8 decimals) =
            reputationRegistry.getSummary(knownAgentId, reviewers, "successRate", "");

        bool proceed = _gatingDecision(count, summaryValue, decimals);

        // If the known agent was seeded as high-rep (sellerA in SPEC §3.6), it must pass.
        // The env var EXPECTED_PROCEED must be "true" or "false".
        string memory expectedStr = vm.envOr("EXPECTED_PROCEED", string("true"));
        bool expected = keccak256(bytes(expectedStr)) == keccak256(bytes("true"));

        assertEq(proceed, expected, "gating algorithm produced unexpected proceed value");
    }

    /// @dev Algorithm edge case: count >= MIN_SAMPLES but rate < 75% → abort.
    function test_IT02_lowRepAgent_gating_aborts() public {
        if (!forkActive) return;

        // Register a fresh agent and post below-threshold feedback from 3 reviewers.
        address freshOwner = makeAddr("lowRepOwner");
        vm.prank(freshOwner);
        uint256 agentId = identityRegistry.register("https://low-rep.test/agent.json");

        address[] memory reviewers = new address[](3);
        for (uint256 i = 0; i < 3; i++) {
            reviewers[i] = vm.addr(uint256(keccak256(abi.encode("lowrev", i))));
            // Post 40% successRate — below the 75% threshold.
            vm.prank(reviewers[i]);
            reputationRegistry.giveFeedback(agentId, 40, 0, "successRate", "", "", "", bytes32(0));
        }

        (uint64 count, int128 summaryValue, uint8 decimals) =
            reputationRegistry.getSummary(agentId, reviewers, "successRate", "");

        assertGe(count, 3, "expected at least 3 feedback entries");

        bool proceed = _gatingDecision(count, summaryValue, decimals);
        assertFalse(proceed, "low-rep agent (40%) should not pass 75% threshold");
    }

    /// @dev Algorithm edge case: count >= MIN_SAMPLES and rate >= 75% → proceed.
    function test_IT02_highRepAgent_gating_proceeds() public {
        if (!forkActive) return;

        address freshOwner = makeAddr("highRepOwner");
        vm.prank(freshOwner);
        uint256 agentId = identityRegistry.register("https://high-rep.test/agent.json");

        address[] memory reviewers = new address[](5);
        for (uint256 i = 0; i < 5; i++) {
            reviewers[i] = vm.addr(uint256(keccak256(abi.encode("highrev", i))));
            // Post 90% successRate — comfortably above the 75% threshold.
            vm.prank(reviewers[i]);
            reputationRegistry.giveFeedback(agentId, 90, 0, "successRate", "", "", "", bytes32(0));
        }

        (uint64 count, int128 summaryValue, uint8 decimals) =
            reputationRegistry.getSummary(agentId, reviewers, "successRate", "");

        assertGe(count, 3);

        bool proceed = _gatingDecision(count, summaryValue, decimals);
        assertTrue(proceed, "high-rep agent (90%) should pass 75% threshold");
    }
}
