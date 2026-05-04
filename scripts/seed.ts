// TODO: seed script -- creates agent identities and demo state
import { createPublicClient, http } from "viem";
import { baseSepolia } from "viem/chains";

const client = createPublicClient({ chain: baseSepolia, transport: http() });
// TODO: mint agents, set wallets, write demo-state.json


// register() -- mint buyer and seller NFTs via IdentityRegistry
async function registerAgents() {
  // buyer
  const buyerTx = await identityRegistry.write.register([buyerAgentURI]);
  const buyerReceipt = await client.waitForTransactionReceipt({ hash: buyerTx });
  // sellerA
  const sellerATx = await identityRegistry.write.register([sellerAAgentURI]);
  const sellerAReceipt = await client.waitForTransactionReceipt({ hash: sellerATx });
  // sellerB
  const sellerBTx = await identityRegistry.write.register([sellerBAgentURI]);
}


// fix: use returned tokenId from register() event -- agentIds are global on shared registry
// previously assumed agentId == sequential 0/1/2, which is wrong for shared contract
