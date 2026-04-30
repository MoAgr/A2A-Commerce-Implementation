// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { IIdentityRegistry } from "../../src/interfaces/IIdentityRegistry.sol";
import { IReputationRegistry } from "../../src/interfaces/IReputationRegistry.sol";
import { IERC20 } from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";

contract MockIdentityRegistry is IIdentityRegistry {
    mapping(uint256 => address) public wallets;
    mapping(uint256 => address) public owners;
    mapping(address => mapping(address => bool)) public operatorApprovals;

    function register(string memory) external pure returns (uint256) {
        return 0;
    }

    function setAgentWallet(uint256 agentId, address newWallet, uint256, bytes memory) external {
        wallets[agentId] = newWallet;
    }

    function getAgentWallet(uint256 agentId) external view returns (address) {
        return wallets[agentId];
    }

    function ownerOf(uint256 agentId) external view returns (address) {
        return owners[agentId];
    }

    function isApprovedForAll(address owner, address operator) external view returns (bool) {
        return operatorApprovals[owner][operator];
    }

    // test helpers
    function setOwner(uint256 agentId, address owner) external {
        owners[agentId] = owner;
    }

    function setWallet(uint256 agentId, address wallet) external {
        wallets[agentId] = wallet;
    }

    function setOperator(address owner, address operator, bool approved) external {
        operatorApprovals[owner][operator] = approved;
    }
}

contract MockReputationRegistry is IReputationRegistry {
    function giveFeedback(
        uint256,
        int128,
        uint8,
        string memory,
        string memory,
        string memory,
        string memory,
        bytes32
    ) external { }

    function getSummary(uint256, address[] memory, string memory, string memory)
        external
        pure
        returns (uint64, int128, uint8)
    {
        return (0, 0, 0);
    }
}

contract MockERC20 is IERC20 {
    mapping(address => uint256) public balances;
    mapping(address => mapping(address => uint256)) public allowances;

    bool public failTransfer;
    bool public failTransferFrom;

    function setFailTransfer(bool _fail) external {
        failTransfer = _fail;
    }

    function setFailTransferFrom(bool _fail) external {
        failTransferFrom = _fail;
    }

    function mint(address to, uint256 amount) external {
        balances[to] += amount;
    }

    function totalSupply() external pure returns (uint256) {
        return 0;
    }

    function balanceOf(address account) external view returns (uint256) {
        return balances[account];
    }

    function transfer(address recipient, uint256 amount) external returns (bool) {
        if (failTransfer) return false;
        require(balances[msg.sender] >= amount, "ERC20: transfer amount exceeds balance");
        balances[msg.sender] -= amount;
        balances[recipient] += amount;
        return true;
    }

    function allowance(address owner, address spender) external view returns (uint256) {
        return allowances[owner][spender];
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowances[msg.sender][spender] = amount;
        return true;
    }

    function transferFrom(address sender, address recipient, uint256 amount)
        external
        returns (bool)
    {
        if (failTransferFrom) return false;
        require(balances[sender] >= amount, "ERC20: transfer amount exceeds balance");
        require(
            allowances[sender][msg.sender] >= amount, "ERC20: transfer amount exceeds allowance"
        );
        allowances[sender][msg.sender] -= amount;
        balances[sender] -= amount;
        balances[recipient] += amount;
        return true;
    }
}
