#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SESSION="antigravity"

# ── Preflight: tmux ───────────────────────────────────────────────────────────
if ! command -v tmux &>/dev/null; then
  echo "Error: tmux is not installed."
  echo "  macOS:  brew install tmux"
  echo "  Ubuntu: sudo apt-get install tmux"
  exit 1
fi

# ── Preflight: Ollama reachable ───────────────────────────────────────────────
if ! curl -sf http://localhost:11434/api/tags >/dev/null 2>&1; then
  echo "Error: Ollama is not running."
  echo "  Start it in a separate terminal with: ollama serve"
  exit 1
fi

# ── Preflight: gemma4:e4b model present ──────────────────────────────────────
if ! curl -sf http://localhost:11434/api/tags | grep -q "gemma4:e4b"; then
  echo "Error: model gemma4:e4b is not pulled."
  echo "  Run: ollama pull gemma4:e4b"
  exit 1
fi

# ── Preflight: .demo-state.json exists ───────────────────────────────────────
if [[ ! -f "$REPO_ROOT/.demo-state.json" ]]; then
  echo "Error: .demo-state.json not found. Run 'pnpm seed' first."
  exit 1
fi

# ── Kill any existing session ─────────────────────────────────────────────────
tmux kill-session -t "$SESSION" 2>/dev/null || true

# ── Clean up on exit / interrupt ─────────────────────────────────────────────
cleanup() {
  tmux kill-session -t "$SESSION" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# ── Create session with 4 panes ──────────────────────────────────────────────
# Layout: two rows, two columns
#   [sellerA] | [sellerB]
#   [buyer  ] | [dashboard]

tmux new-session -d -s "$SESSION" -x 220 -y 50

# Pane 0 (top-left): sellerA
tmux send-keys -t "$SESSION:0.0" \
  "cd '$REPO_ROOT' && AGENT_ROLE=sellerA PORT=4001 pnpm --filter seller-agent start" Enter

# Pane 1 (top-right): sellerB
tmux split-window -h -t "$SESSION:0.0"
tmux send-keys -t "$SESSION:0.1" \
  "cd '$REPO_ROOT' && AGENT_ROLE=sellerB PORT=4002 pnpm --filter seller-agent start" Enter

# Pane 2 (bottom-left): buyer — delayed 5s so sellers are up
tmux split-window -v -t "$SESSION:0.0"
tmux send-keys -t "$SESSION:0.2" \
  "cd '$REPO_ROOT' && sleep 5 && pnpm --filter buyer-agent start" Enter

# Pane 3 (bottom-right): dashboard
tmux split-window -v -t "$SESSION:0.1"
tmux send-keys -t "$SESSION:0.3" \
  "cd '$REPO_ROOT' && pnpm --filter dashboard dev" Enter

# Even out the layout
tmux select-layout -t "$SESSION" tiled

echo ""
echo "Demo running in tmux session '${SESSION}'."
echo "  Dashboard:    http://localhost:3000"
echo "  Flow viz:     http://localhost:3000/flow"
echo ""
echo "Press Ctrl-C to tear everything down."
echo ""

tmux attach-session -t "$SESSION"
