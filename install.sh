#!/usr/bin/env bash
# Install the agent pipeline: the agentctl wrapper, state dirs, and the pump timer.
# Safe to re-run. Does not touch T3 Code, Tailscale or any other service.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"

missing=0
for bin in bun gh git claude codex flock timeout systemctl; do
  command -v "$bin" >/dev/null || { echo "missing: $bin" >&2; missing=1; }
done
[ "$missing" = 0 ] || { echo "install the missing tools above, then re-run" >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "gh is not logged in: run 'gh auth login' (scopes: repo, workflow)" >&2; exit 1; }

# The pump runs under systemd, which doesn't see your shell's PATH: bake in where the tools live now.
PUMP_PATH="$HOME/.local/bin"
for bin in bun gh git claude codex flock timeout; do
  d="$(dirname "$(command -v "$bin")")"
  case ":$PUMP_PATH:" in *":$d:"*) ;; *) PUMP_PATH="$PUMP_PATH:$d" ;; esac
done
PUMP_PATH="$PUMP_PATH:/usr/local/bin:/usr/bin:/bin"

mkdir -p "$HOME/.local/bin" "$HOME/.config/systemd/user"
cat > "$HOME/.local/bin/agentctl" <<WRAP
#!/usr/bin/env bash
exec "$(command -v bun)" "$ROOT/agentctl.ts" "\$@"
WRAP
chmod +x "$HOME/.local/bin/agentctl"
install -d -m 700 "$HOME/.agent-workflow" "$HOME/.agent-workflow/secrets"

sed "s#@PATH@#$PUMP_PATH#" "$ROOT/systemd/agent-pump.service" > "$HOME/.config/systemd/user/agent-pump.service"
cp "$ROOT/systemd/agent-pump.timer" "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable --now agent-pump.timer

case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "note: add ~/.local/bin to your PATH so agents can run 'agentctl'" ;; esac
if [ "$(loginctl show-user "$USER" -p Linger --value 2>/dev/null)" != "yes" ]; then
  echo "note: enable lingering so the timer runs while you're logged out: sudo loginctl enable-linger $USER"
fi
echo "installed. Next: create the T3 control thread (README → Set up from scratch), then run: agentctl doctor"
