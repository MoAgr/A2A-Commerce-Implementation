export { escrowAbi, reputationRegistryAbi } from "@repo/shared";

// NewFeedback event — not in the shared reputationRegistryAbi (function-only ABI).
// Signature confirmed from on-chain logs:
// NewFeedback(uint256 indexed agentId, address indexed clientAddress, uint64 feedbackIndex,
//   int128 value, uint8 valueDecimals, string indexed indexedTag1,
//   string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash)
export const newFeedbackEventAbi = [
  {
    type: "event",
    name: "NewFeedback",
    inputs: [
      { name: "agentId",       type: "uint256", indexed: true,  internalType: "uint256"  },
      { name: "clientAddress", type: "address", indexed: true,  internalType: "address"  },
      { name: "feedbackIndex", type: "uint64",  indexed: false, internalType: "uint64"   },
      { name: "value",         type: "int128",  indexed: false, internalType: "int128"   },
      { name: "valueDecimals", type: "uint8",   indexed: false, internalType: "uint8"    },
      { name: "indexedTag1",   type: "string",  indexed: true,  internalType: "string"   },
      { name: "tag1",          type: "string",  indexed: false, internalType: "string"   },
      { name: "tag2",          type: "string",  indexed: false, internalType: "string"   },
      { name: "endpoint",      type: "string",  indexed: false, internalType: "string"   },
      { name: "feedbackURI",   type: "string",  indexed: false, internalType: "string"   },
      { name: "feedbackHash",  type: "bytes32", indexed: false, internalType: "bytes32"  },
    ],
  },
] as const;
