// TODO: seed script -- creates agent identities and demo state
import { createPublicClient, http } from "viem";
import { baseSepolia } from "viem/chains";

const client = createPublicClient({ chain: baseSepolia, transport: http() });
// TODO: mint agents, set wallets, write demo-state.json
