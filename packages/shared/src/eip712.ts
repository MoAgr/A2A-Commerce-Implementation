// EIP-712 helpers for the AgentWalletSet typed-data structure used by
// IIdentityRegistry.setAgentWallet(). Extracted from the seed script so both
// the seed and the set_agent_wallet action provider share the same logic.
//
// The Coinbase Smart Wallet wraps the identity digest in a second EIP-712
// envelope (CoinbaseSmartWalletMessage) before ECDSA recovery. That outer
// wrapping is handled by the CDP Smart Wallet provider at runtime when
// walletProvider.signTypedData() is called; callers of these helpers only
// need to supply the inner (identity-level) typed data.
import { keccak256, encodeAbiParameters, concat, toHex, type Address, type Hex } from "viem";
import { IDENTITY_REGISTRY, CHAIN_ID } from "./addresses.js";

const strHash = (s: string): Hex => keccak256(toHex(s));

const EIP712_DOMAIN_TYPEHASH = strHash(
  "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
);

export const IDENTITY_DOMAIN_SEPARATOR: Hex = keccak256(
  encodeAbiParameters(
    [
      { type: "bytes32" },
      { type: "bytes32" },
      { type: "bytes32" },
      { type: "uint256" },
      { type: "address" },
    ],
    [
      EIP712_DOMAIN_TYPEHASH,
      strHash("ERC8004IdentityRegistry"),
      strHash("1"),
      BigInt(CHAIN_ID),
      IDENTITY_REGISTRY,
    ]
  )
);

const AGENT_WALLET_SET_TYPEHASH = strHash(
  "AgentWalletSet(uint256 agentId,address newWallet,address owner,uint256 deadline)"
);

export function buildAgentWalletSetDigest(
  agentId: bigint,
  newWallet: Address,
  owner: Address,
  deadline: bigint
): Hex {
  const structHash = keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" },
        { type: "uint256" },
        { type: "address" },
        { type: "address" },
        { type: "uint256" },
      ],
      [AGENT_WALLET_SET_TYPEHASH, agentId, newWallet, owner, deadline]
    )
  );
  return keccak256(
    concat(["0x1901", IDENTITY_DOMAIN_SEPARATOR, structHash])
  );
}

// Typed-data object suitable for walletProvider.signTypedData() for the
// identity-registry level of the AgentWalletSet flow.
export function agentWalletSetTypedData(
  agentId: bigint,
  newWallet: Address,
  owner: Address,
  deadline: bigint
) {
  return {
    domain: {
      name: "ERC8004IdentityRegistry",
      version: "1",
      chainId: CHAIN_ID,
      verifyingContract: IDENTITY_REGISTRY,
    },
    types: {
      AgentWalletSet: [
        { name: "agentId", type: "uint256" },
        { name: "newWallet", type: "address" },
        { name: "owner", type: "address" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "AgentWalletSet" as const,
    message: {
      agentId,
      newWallet,
      owner,
      deadline,
    },
  };
}
