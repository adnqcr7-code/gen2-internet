#!/bin/sh
# GEN2 Internet — one-command join.
#   curl -fsSL https://raw.githubusercontent.com/adnqcr7-code/gen2-internet/main/install.sh | sh
# Installs to ~/.gen2, adds a `gen2` command, starts your node and
# opens GEN2 in your browser. No account. No tracking. Free forever.
set -eu

GEN2_HOME="${GEN2_HOME:-$HOME/.gen2}"
GEN2_REPO="${GEN2_REPO:-https://github.com/adnqcr7-code/gen2-internet.git}"
# Public seed doorway (empty world, owns nothing). Set when the seed
# launches; override with GEN2_SEED=https://your-seed.example
GEN2_SEED="${GEN2_SEED:-}"

say() { printf '%s\n' "$*"; }

command -v git >/dev/null 2>&1 || { say "GEN2 needs git. Install git, then run this again."; exit 1; }
command -v node >/dev/null 2>&1 || { say "GEN2 needs Node.js 22+. Get it at https://nodejs.org then run this again."; exit 1; }
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 22 ] || { say "GEN2 needs Node.js 22+ (you have $(node -v))."; exit 1; }

if [ -d "$GEN2_HOME/.git" ]; then
  say "Updating GEN2 in $GEN2_HOME ..."
  git -C "$GEN2_HOME" pull --ff-only --quiet || say "Update skipped (local changes?). Continuing with what you have."
else
  say "Downloading GEN2 to $GEN2_HOME ..."
  git clone --quiet "$GEN2_REPO" "$GEN2_HOME"
fi

cd "$GEN2_HOME"
say "Building (first time takes a minute) ..."
npm install --silent --no-audit --no-fund >/dev/null
npm run build --silent

mkdir -p "$HOME/.local/bin"
cat > "$HOME/.local/bin/gen2" << WRAP
#!/bin/sh
# Start your GEN2 node and open it in the browser.
cd "$GEN2_HOME"
GEN2_STORE_DIR="\${GEN2_STORE_DIR:-$GEN2_HOME/.gen2-store}" \\
GEN2_PEERS="\${GEN2_PEERS:-$GEN2_SEED}" \
GEN2_RELAY="\${GEN2_RELAY:-$GEN2_SEED}" \\
exec node apps/node/src/start.ts
WRAP
chmod +x "$HOME/.local/bin/gen2"

say ""
say "GEN2 is installed. Starting your node ..."
say "Open http://localhost:4545 in your browser."
say "Next time, just run:  gen2"
say "(If 'gen2' is not found, add ~/.local/bin to your PATH.)"
say "Ctrl+C stops your node. Your data stays in $GEN2_HOME/.gen2-store"
say ""

if [ "${GEN2_NO_START:-0}" = "1" ]; then
  say "GEN2_NO_START=1 — not starting. Run: gen2"
  exit 0
fi

# Open the browser once the node answers.
( for _ in 1 2 3 4 5 6 7 8 9 10; do
    if curl -fsS http://localhost:4545/health >/dev/null 2>&1; then
      (command -v xdg-open >/dev/null && xdg-open http://localhost:4545) \
        || (command -v open >/dev/null && open http://localhost:4545) \
        || true
      break
    fi
    sleep 1
  done ) >/dev/null 2>&1 &

exec "$HOME/.local/bin/gen2"
