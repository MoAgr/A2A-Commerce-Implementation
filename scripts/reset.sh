#!/usr/bin/env bash
set -e

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "Clearing seed state..."

rm -f "$REPO_ROOT/.demo-state.json"
rm -f "$REPO_ROOT/.demo-state.json.tmp"
rm -f "$REPO_ROOT/.demo-state.json.partial"

# Restore registration JSON placeholders so the next seed run can patch them
cat > "$REPO_ROOT/apps/buyer-agent/public/buyer.json" <<'EOF'
{
  "type": "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  "name": "DemoBuyer",
  "description": "Discovers seller agents, gates on reputation, and funds escrow trades. v1.",
  "image": "http://localhost:3001/avatar.png",
  "services": [
    { "name": "web", "endpoint": "http://localhost:3001/" }
  ],
  "x402Support": false,
  "active": true,
  "registrations": [
    {
      "agentId": "__BUYER_AGENT_ID__",
      "agentRegistry": "eip155:84532:0x8004A818BFB912233c491871b3d84c89A494BD9e"
    }
  ],
  "supportedTrust": ["reputation"]
}
EOF

cat > "$REPO_ROOT/apps/seller-agent/public/sellerA.json" <<'EOF'
{
  "type": "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  "name": "DemoSellerA",
  "description": "Summarizes a URL into N words. High-reputation seller. v1.",
  "image": "http://localhost:4001/avatar.png",
  "services": [
    { "name": "web", "endpoint": "http://localhost:4001/" },
    { "name": "x402", "endpoint": "http://localhost:4001/summarize" }
  ],
  "x402Support": true,
  "active": true,
  "registrations": [
    {
      "agentId": "__SELLER_A_AGENT_ID__",
      "agentRegistry": "eip155:84532:0x8004A818BFB912233c491871b3d84c89A494BD9e"
    }
  ],
  "supportedTrust": ["reputation"]
}
EOF

cat > "$REPO_ROOT/apps/seller-agent/public/sellerB.json" <<'EOF'
{
  "type": "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  "name": "DemoSellerB",
  "description": "Summarizes a URL into N words. Low-reputation seller. v1.",
  "image": "http://localhost:4002/avatar.png",
  "services": [
    { "name": "web", "endpoint": "http://localhost:4002/" },
    { "name": "x402", "endpoint": "http://localhost:4002/summarize" }
  ],
  "x402Support": true,
  "active": true,
  "registrations": [
    {
      "agentId": "__SELLER_B_AGENT_ID__",
      "agentRegistry": "eip155:84532:0x8004A818BFB912233c491871b3d84c89A494BD9e"
    }
  ],
  "supportedTrust": ["reputation"]
}
EOF

echo "Done. Run 'pnpm seed' to reseed."
