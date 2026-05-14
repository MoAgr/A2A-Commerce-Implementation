import { NextResponse } from "next/server";
import { getSafeDemoState } from "@/lib/demoState";
import { publicClient } from "@/lib/publicClient";
import { parseAbi } from "viem";
import { USDC } from "@repo/shared";

const balanceOfAbi = parseAbi(["function balanceOf(address owner) view returns (uint256)"]);

export const dynamic = "force-dynamic";

export async function GET() {
  const state = getSafeDemoState();

  const addrs = {
    buyer:   state.agents.buyer.wallet   as `0x${string}`,
    sellerA: state.agents.sellerA.wallet as `0x${string}`,
    sellerB: state.agents.sellerB.wallet as `0x${string}`,
  };

  async function bal(addr: `0x${string}`): Promise<string> {
    return publicClient
      .readContract({ address: USDC, abi: balanceOfAbi, functionName: "balanceOf", args: [addr] })
      .then((r) => (r as bigint).toString())
      .catch(() => "0");
  }

  const [buyerBal, sellerABal, sellerBBal] = await Promise.all([
    bal(addrs.buyer),
    bal(addrs.sellerA),
    bal(addrs.sellerB),
  ]);

  return NextResponse.json({
    buyer:   buyerBal,
    sellerA: sellerABal,
    sellerB: sellerBBal,
  });
}
