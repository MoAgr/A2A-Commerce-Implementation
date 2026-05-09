// TODO: buyer agent -- full flow
import { AgentKit } from "@coinbase/agentkit";

async function main() {
  // TODO: init AgentKit, discover sellers, run flow
  const agentKit = await AgentKit.from({ /* config */ });
}

main().catch(console.error);
