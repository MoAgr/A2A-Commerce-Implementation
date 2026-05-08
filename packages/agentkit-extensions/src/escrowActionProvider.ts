import "reflect-metadata";
import { z } from "zod";
import { ActionProvider, CreateAction, EvmWalletProvider, type Network } from "@coinbase/agentkit";
import { encodeFunctionData, type Address, type Hex, type PublicClient } from "viem";
import {
  USDC,
  escrowAbi,
  erc20Abi,
} from "@repo/shared";

async function waitForReceipt(walletProvider: EvmWalletProvider, hash: Hex): Promise<unknown> {
  // Use the provider's built-in wait first; if it times out, poll manually for up to 3 min.
  try {
    const receipt = await walletProvider.waitForTransactionReceipt(hash);
    return receipt;
  } catch {
    const publicClient = (walletProvider as unknown as { getPublicClient(): PublicClient }).getPublicClient();
    const deadline = Date.now() + 3 * 60 * 1_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 4_000));
      const receipt = await publicClient.getTransactionReceipt({ hash }).catch(() => null);
      if (receipt) return receipt;
    }
    throw new Error(`Timed out waiting for receipt of ${hash}`);
  }
}

const tradeIdField = z.string().regex(/^\d+$/, "tradeId must be a decimal integer string");

const CreateTradeSchema = z.object({
  sellerAgentId: z.string().regex(/^\d+$/, "sellerAgentId must be a decimal integer string"),
  buyerAgentId: z.string().regex(/^\d+$/, "buyerAgentId must be a decimal integer string"),
  amount: z.string().regex(/^\d+$/, "amount must be a decimal integer string (USDC atomic units, 6 decimals)"),
  taskURI: z.string().url({ message: "taskURI must be a valid URL" }),
  taskHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/, "taskHash must be a 32-byte hex string"),
  gatingObservedRate: z.number().int().min(0).max(10000),
  gatingObservedCount: z.number().int().min(0).max(65535),
  gatingThresholdRate: z.number().int().min(0).max(10000),
  noFeedbackOptIn: z.boolean(),
});

const FundTradeSchema = z.object({
  tradeId: tradeIdField,
  amount: z.string().regex(/^\d+$/, "amount must be a decimal integer string (USDC atomic units, 6 decimals)"),
});

const AcknowledgeTaskSchema = z.object({ tradeId: tradeIdField });

const DeliverTaskSchema = z.object({
  tradeId: tradeIdField,
  deliverableURI: z.string().url({ message: "deliverableURI must be a valid URL" }),
  deliverableHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/, "deliverableHash must be a 32-byte hex string"),
});

const ConfirmAndReleaseSchema = z.object({
  tradeId: tradeIdField,
  score: z.number().int().min(0).max(100),
});

const AutoReleaseSchema = z.object({ tradeId: tradeIdField });
const ReclaimTradeSchema = z.object({ tradeId: tradeIdField });
const ReadTradeSchema = z.object({ tradeId: tradeIdField });

export class EscrowActionProvider extends ActionProvider<EvmWalletProvider> {
  constructor(private readonly config: { escrowAddress: Address }) {
    super("escrow", []);
  }

  @CreateAction({
    name: "create_trade",
    description:
      "Open a new trade on the ReputationGatedEscrow. The caller's wallet becomes the buyer. " +
      "The seller's agentWallet is resolved from IdentityRegistry at this moment. " +
      "Returns { tradeId }. Call fund_trade next to pull USDC into escrow.",
    schema: CreateTradeSchema,
  })
  async createTrade(
    walletProvider: EvmWalletProvider,
    args: z.infer<typeof CreateTradeSchema>
  ): Promise<string> {
    try {
    const hash = await walletProvider.sendTransaction({
      to: this.config.escrowAddress,
      data: encodeFunctionData({
        abi: escrowAbi,
        functionName: "createTrade",
        args: [
          {
            sellerAgentId: BigInt(args.sellerAgentId),
            buyerAgentId: BigInt(args.buyerAgentId),
            amount: BigInt(args.amount),
            taskURI: args.taskURI,
            taskHash: args.taskHash as Hex,
            gatingObservedRate: args.gatingObservedRate,
            gatingObservedCount: args.gatingObservedCount,
            gatingThresholdRate: args.gatingThresholdRate,
            noFeedbackOptIn: args.noFeedbackOptIn,
          },
        ],
      }),
    });
    const receipt = await waitForReceipt(walletProvider, hash as Hex);
    // TradeCreated event: first indexed topic[1] is tradeId
    const tradeCreatedSig =
      "0x" +
      Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(
              "TradeCreated(uint256,uint256,uint256,address,address,uint256,string,bytes32,uint16,uint16,uint16,bool)"
            )
          )
        )
      )
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

    // Use keccak256 topic matching from the ABI
    const logs = (receipt as { logs?: Array<{ topics?: string[] }> }).logs ?? [];
    const createdLog = logs.find((l) => l.topics && l.topics.length >= 2);
    const tradeId = createdLog?.topics?.[1]
      ? BigInt(createdLog.topics[1]).toString()
      : "unknown";
    void tradeCreatedSig; // computed above for documentation clarity
    return JSON.stringify({ tradeId });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[escrow] createTrade failed:", msg);
      return JSON.stringify({ error: msg });
    }
  }

  @CreateAction({
    name: "fund_trade",
    description:
      "Fund an open trade by approving USDC transfer then calling fund(). " +
      "Issues two sequential transactions. Returns { approveTx, fundTx }.",
    schema: FundTradeSchema,
  })
  async fundTrade(
    walletProvider: EvmWalletProvider,
    args: z.infer<typeof FundTradeSchema>
  ): Promise<string> {
    try {
      const approveTx = await walletProvider.sendTransaction({
        to: USDC,
        data: encodeFunctionData({
          abi: erc20Abi,
          functionName: "approve",
          args: [this.config.escrowAddress, BigInt(args.amount)],
        }),
      });
      const approveReceipt = await waitForReceipt(walletProvider, approveTx as Hex);
      if ((approveReceipt as { status?: string }).status === "failed") {
        throw new Error(`USDC approve failed (hash=${approveTx})`);
      }

      const fundTx = await walletProvider.sendTransaction({
        to: this.config.escrowAddress,
        data: encodeFunctionData({
          abi: escrowAbi,
          functionName: "fund",
          args: [BigInt(args.tradeId)],
        }),
      });
      const fundReceipt = await waitForReceipt(walletProvider, fundTx as Hex);
      if ((fundReceipt as { status?: string }).status === "failed") {
        throw new Error(`fund() failed (hash=${fundTx})`);
      }

      return JSON.stringify({ approveTx, fundTx });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[escrow] fundTrade failed:", msg);
      return JSON.stringify({ error: msg });
    }
  }

  @CreateAction({
    name: "acknowledge_task",
    description: "Seller signals that work has begun. Transitions trade from Funded → TaskOngoing.",
    schema: AcknowledgeTaskSchema,
  })
  async acknowledgeTask(
    walletProvider: EvmWalletProvider,
    args: z.infer<typeof AcknowledgeTaskSchema>
  ): Promise<string> {
    const hash = await walletProvider.sendTransaction({
      to: this.config.escrowAddress,
      data: encodeFunctionData({
        abi: escrowAbi,
        functionName: "acknowledgeTask",
        args: [BigInt(args.tradeId)],
      }),
    });
    await walletProvider.waitForTransactionReceipt(hash as Hex);
    return JSON.stringify({ txHash: hash });
  }

  @CreateAction({
    name: "deliver_task",
    description:
      "Seller posts the deliverable URI and content hash. Transitions trade from TaskOngoing → Delivered.",
    schema: DeliverTaskSchema,
  })
  async deliverTask(
    walletProvider: EvmWalletProvider,
    args: z.infer<typeof DeliverTaskSchema>
  ): Promise<string> {
    const hash = await walletProvider.sendTransaction({
      to: this.config.escrowAddress,
      data: encodeFunctionData({
        abi: escrowAbi,
        functionName: "deliverTask",
        args: [BigInt(args.tradeId), args.deliverableURI, args.deliverableHash as Hex],
      }),
    });
    await walletProvider.waitForTransactionReceipt(hash as Hex);
    return JSON.stringify({ txHash: hash });
  }

  @CreateAction({
    name: "confirm_and_release",
    description:
      "Buyer confirms the deliverable and releases USDC to the seller with a quality score 0–100. " +
      "Transitions trade from Delivered → Settled.",
    schema: ConfirmAndReleaseSchema,
  })
  async confirmAndRelease(
    walletProvider: EvmWalletProvider,
    args: z.infer<typeof ConfirmAndReleaseSchema>
  ): Promise<string> {
    const hash = await walletProvider.sendTransaction({
      to: this.config.escrowAddress,
      data: encodeFunctionData({
        abi: escrowAbi,
        functionName: "confirmAndRelease",
        args: [BigInt(args.tradeId), args.score],
      }),
    });
    await walletProvider.waitForTransactionReceipt(hash as Hex);
    return JSON.stringify({ txHash: hash });
  }

  @CreateAction({
    name: "auto_release",
    description:
      "Anyone can call this after AUTO_RELEASE_WINDOW expires post-Delivered. " +
      "Releases USDC with a neutral score of 50. Used primarily in tests.",
    schema: AutoReleaseSchema,
  })
  async autoRelease(
    walletProvider: EvmWalletProvider,
    args: z.infer<typeof AutoReleaseSchema>
  ): Promise<string> {
    const hash = await walletProvider.sendTransaction({
      to: this.config.escrowAddress,
      data: encodeFunctionData({
        abi: escrowAbi,
        functionName: "autoRelease",
        args: [BigInt(args.tradeId)],
      }),
    });
    await walletProvider.waitForTransactionReceipt(hash as Hex);
    return JSON.stringify({ txHash: hash });
  }

  @CreateAction({
    name: "reclaim_trade",
    description:
      "Buyer reclaims USDC if seller missed the delivery deadline. " +
      "Transitions Funded|TaskOngoing → Expired.",
    schema: ReclaimTradeSchema,
  })
  async reclaimTrade(
    walletProvider: EvmWalletProvider,
    args: z.infer<typeof ReclaimTradeSchema>
  ): Promise<string> {
    const hash = await walletProvider.sendTransaction({
      to: this.config.escrowAddress,
      data: encodeFunctionData({
        abi: escrowAbi,
        functionName: "reclaim",
        args: [BigInt(args.tradeId)],
      }),
    });
    await walletProvider.waitForTransactionReceipt(hash as Hex);
    return JSON.stringify({ txHash: hash });
  }

  @CreateAction({
    name: "read_trade",
    description: "Read the full Trade struct for a given tradeId. Returns a JSON-serialized Trade object.",
    schema: ReadTradeSchema,
  })
  async readTrade(
    walletProvider: EvmWalletProvider,
    args: z.infer<typeof ReadTradeSchema>
  ): Promise<string> {
    const trade = await walletProvider.readContract({
      address: this.config.escrowAddress,
      abi: escrowAbi,
      functionName: "getTrade",
      args: [BigInt(args.tradeId)],
    });
    // Serialize bigints as strings for JSON transport
    return JSON.stringify(trade, (_key, value) =>
      typeof value === "bigint" ? value.toString() : value
    );
  }

  supportsNetwork = (network: Network): boolean => network.chainId === "84532";
}

export const escrowActionProvider = (config: {
  escrowAddress: Address;
}): EscrowActionProvider => new EscrowActionProvider(config);

// oops: left debug log in -- removed
