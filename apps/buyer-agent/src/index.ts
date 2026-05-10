// TODO: buyer agent -- full flow
import { AgentKit } from "@coinbase/agentkit";

async function main() {
  // TODO: init AgentKit, discover sellers, run flow
  const agentKit = await AgentKit.from({ /* config */ });
}

main().catch(console.error);


// flow: discover -> quote -> gate -> fund -> deliver -> evaluate -> settle
async function runBuyerFlow() {
  // TODO: ReAct loop wiring -- using LangChain for orchestration
  const sellers = await discoverSellers();
  for (const seller of sellers) {
    const gated = await checkGating(seller.agentId);
    if (!gated) continue;
    // TODO: createTrade, fund, waitForDelivery, evaluate, confirm
  }
}

// wip: flow wiring broken -- discoverSellers not returning results, investigate tomorrow
