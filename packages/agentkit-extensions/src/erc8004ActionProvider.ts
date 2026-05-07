import "reflect-metadata";
import { z } from "zod";
import { ActionProvider, CreateAction, EvmWalletProvider, type Network } from "@coinbase/agentkit";
import { encodeFunctionData, type Address, type Hex } from "viem";
import {
  IDENTITY_REGISTRY,
  REPUTATION_REGISTRY,
  identityRegistryAbi,
  reputationRegistryAbi,
  agentWalletSetTypedData,
} from "@repo/shared";

const RegisterAgentSchema = z.object({
  agentURI: z.string().url({ message: "agentURI must be a valid URL" }),
});

const SetAgentWalletSchema = z.object({
  agentId: z.string().regex(/^\d+$/, "agentId must be a decimal integer string"),
  newWallet: z.string().regex(/^0x[0-9a-fA-F]{40}$/, "newWallet must be an EVM address"),
  deadline: z.number().int().positive(),
});

const GetAgentWalletSchema = z.object({
  agentId: z.string().regex(/^\d+$/, "agentId must be a decimal integer string"),
});

const GetReputationSummarySchema = z.object({
  agentId: z.string().regex(/^\d+$/, "agentId must be a decimal integer string"),
  clientAddresses: z
    .array(z.string().regex(/^0x[0-9a-fA-F]{40}$/, "must be a valid EVM address"))
    .min(1, "clientAddresses must contain at least one address"),
  tag1: z.string(),
  tag2: z.string().optional().default(""),
});

const GiveFeedbackSchema = z.object({
  agentId: z.string().regex(/^\d+$/, "agentId must be a decimal integer string"),
  value: z.number().int(),
  valueDecimals: z.number().int().min(0).max(255),
  tag1: z.string().min(1, "tag1 is required"),
  tag2: z.string().optional().default(""),
  endpoint: z.string().optional().default(""),
  feedbackURI: z.string().optional().default(""),
  feedbackHash: z
    .string()
    .regex(/^0x[0-9a-fA-F]{64}$/, "feedbackHash must be a 32-byte hex string")
    .optional()
    .default(`0x${"00".repeat(32)}`),
});

export class Erc8004ActionProvider extends ActionProvider<EvmWalletProvider> {
  constructor() {
    super("erc8004", []);
  }

  @CreateAction({
    name: "register_agent",
    description:
      "Register a new agent in the ERC-8004 IdentityRegistry. Returns the newly minted agentId. " +
      "NOTE: in the demo flow the seed script handles registration — this action is provided for " +
      "spec parity and testing, not the hot path.",
    schema: RegisterAgentSchema,
  })
  async registerAgent(
    walletProvider: EvmWalletProvider,
    args: z.infer<typeof RegisterAgentSchema>
  ): Promise<string> {
    const hash = await walletProvider.sendTransaction({
      to: IDENTITY_REGISTRY,
      data: encodeFunctionData({
        abi: identityRegistryAbi,
        functionName: "register",
        args: [args.agentURI],
      }),
    });
    const receipt = await walletProvider.waitForTransactionReceipt(hash as Hex);
    const transferTopic =
      "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
    const log = (receipt as { logs?: Array<{ topics?: string[] }> }).logs?.find(
      (l) => l.topics?.[0] === transferTopic
    );
    const agentId = log?.topics?.[3] ? BigInt(log.topics[3]).toString() : "unknown";
    return JSON.stringify({ agentId });
  }

  @CreateAction({
    name: "set_agent_wallet",
    description:
      "Bind a CDP smart wallet address to an ERC-8004 agent via EIP-712 signed message. " +
      "NOTE: in the demo flow the seed script handles wallet binding — this action is provided for " +
      "spec parity and testing, not the hot path.",
    schema: SetAgentWalletSchema,
  })
  async setAgentWallet(
    walletProvider: EvmWalletProvider,
    args: z.infer<typeof SetAgentWalletSchema>
  ): Promise<string> {
    const agentId = BigInt(args.agentId);
    const newWallet = args.newWallet as Address;
    const owner = walletProvider.getAddress() as Address;
    const deadline = BigInt(args.deadline);

    const typedData = agentWalletSetTypedData(agentId, newWallet, owner, deadline);
    const signature = await walletProvider.signTypedData(typedData);

    const hash = await walletProvider.sendTransaction({
      to: IDENTITY_REGISTRY,
      data: encodeFunctionData({
        abi: identityRegistryAbi,
        functionName: "setAgentWallet",
        args: [agentId, newWallet, deadline, signature as Hex],
      }),
    });
    await walletProvider.waitForTransactionReceipt(hash as Hex);
    return JSON.stringify({ txHash: hash });
  }

  @CreateAction({
    name: "get_agent_wallet",
    description: "Look up the CDP smart wallet address bound to an ERC-8004 agent.",
    schema: GetAgentWalletSchema,
  })
  async getAgentWallet(
    walletProvider: EvmWalletProvider,
    args: z.infer<typeof GetAgentWalletSchema>
  ): Promise<string> {
    const result = await walletProvider.readContract({
      address: IDENTITY_REGISTRY,
      abi: identityRegistryAbi,
      functionName: "getAgentWallet",
      args: [BigInt(args.agentId)],
    });
    return result as string;
  }

  @CreateAction({
    name: "get_reputation_summary",
    description:
      "Fetch the aggregated reputation summary for an agent from the ERC-8004 ReputationRegistry. " +
      "clientAddresses must be non-empty — pass the trusted reviewer addresses from .demo-state.json.",
    schema: GetReputationSummarySchema,
  })
  async getReputationSummary(
    walletProvider: EvmWalletProvider,
    args: z.infer<typeof GetReputationSummarySchema>
  ): Promise<string> {
    const result = (await walletProvider.readContract({
      address: REPUTATION_REGISTRY,
      abi: reputationRegistryAbi,
      functionName: "getSummary",
      args: [
        BigInt(args.agentId),
        args.clientAddresses as Address[],
        args.tag1,
        args.tag2,
      ],
    })) as [bigint, bigint, number];
    const [count, summaryValue, summaryValueDecimals] = result;
    return JSON.stringify({
      count: count.toString(),
      summaryValue: summaryValue.toString(),
      summaryValueDecimals,
    });
  }

  @CreateAction({
    name: "give_feedback",
    description:
      "Post a feedback entry for an agent to the ERC-8004 ReputationRegistry. " +
      "The caller's address becomes the clientAddress for this feedback. " +
      "Returns txHash. feedbackIndex is always null — the on-chain ABI emits no index event.",
    schema: GiveFeedbackSchema,
  })
  async giveFeedback(
    walletProvider: EvmWalletProvider,
    args: z.infer<typeof GiveFeedbackSchema>
  ): Promise<string> {
    const hash = await walletProvider.sendTransaction({
      to: REPUTATION_REGISTRY,
      data: encodeFunctionData({
        abi: reputationRegistryAbi,
        functionName: "giveFeedback",
        args: [
          BigInt(args.agentId),
          BigInt(args.value),
          args.valueDecimals,
          args.tag1,
          args.tag2,
          args.endpoint,
          args.feedbackURI,
          args.feedbackHash as Hex,
        ],
      }),
    });
    await walletProvider.waitForTransactionReceipt(hash as Hex);
    return JSON.stringify({
      txHash: hash,
      // ReputationRegistry.giveFeedback returns void; no index event is emitted.
      feedbackIndex: null,
    });
  }

  supportsNetwork = (network: Network): boolean => network.chainId === "84532";
}

export const erc8004ActionProvider = (): Erc8004ActionProvider =>
  new Erc8004ActionProvider();
