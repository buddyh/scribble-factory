#!/usr/bin/env bash
#
# Makes Scribble Factory reachable from other devices on the home Wi-Fi — no
# tailnet membership required.
#
# Set HOST=0.0.0.0 in .env first so the server listens beyond localhost. After
# that, the only thing usually in the way is the macOS application firewall, which blocks incoming connections to `node` by
# default. That single change needs root; everything else here is a check.
#
# Usage:
#   deploy/serve-lan.sh            # check what works, print the address to share
#   sudo deploy/serve-lan.sh --fix # also allow node through the firewall

set -uo pipefail

PORT="${PORT:-4321}"
FIX=0
[[ "${1:-}" == "--fix" ]] && FIX=1

NODE_BIN="$(command -v node || true)"
HOSTNAME_LOCAL="$(scutil --get LocalHostName 2>/dev/null || hostname -s)"
FW=/usr/libexec/ApplicationFirewall/socketfilterfw

lan_ips() {
  local iface ip
  for iface in $(ifconfig -l | tr ' ' '\n' | grep -E '^en'); do
    ip="$(ipconfig getifaddr "$iface" 2>/dev/null || true)"
    # Skip tailscale/CGNAT space — this is about the home LAN.
    [[ -n "$ip" && "$ip" != 100.* ]] && echo "$ip"
  done
}

if [[ "$FIX" -eq 1 ]]; then
  if [[ "$EUID" -ne 0 ]]; then
    echo "--fix changes the firewall and must be run with sudo." >&2
    exit 1
  fi
  if [[ -z "$NODE_BIN" ]]; then
    echo "node is not on PATH." >&2
    exit 1
  fi
  echo "Allowing incoming connections to $NODE_BIN"
  "$FW" --add "$NODE_BIN" >/dev/null
  "$FW" --unblockapp "$NODE_BIN" >/dev/null
  echo
fi

echo "Firewall:"
"$FW" --getglobalstate | sed 's/^/  /'
if [[ -n "$NODE_BIN" ]]; then
  state="$("$FW" --listapps 2>/dev/null | grep -A1 -F "$NODE_BIN" | tail -1 | xargs || true)"
  echo "  node: ${state:-not listed (will be prompted for on first connection)}"
fi

echo
echo "Reachability:"
ok=0
first_ok=""
last_code=""
refused=()
check() {
  # curl already prints 000 on a failed connection, so no `|| echo` fallback —
  # that would concatenate two codes.
  local name="$1" code
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://${name}:${PORT}/api/health" || true)"
  code="${code:-000}"
  printf '  http://%s:%s -> %s\n' "$name" "$PORT" "$code"
  last_code="$code"
  if [[ "$code" == "200" ]]; then
    ok=1
    [[ -z "$first_ok" ]] && first_ok="$name"
  fi
  # 403 means the server answered but ALLOWED_HOSTS does not list this name.
  [[ "$code" == "403" ]] && refused+=("$name")
  return 0
}
for ip in $(lan_ips); do
  check "$ip"
done
check "${HOSTNAME_LOCAL}.local"
local_code_ok=0
[[ "$last_code" == "200" ]] && local_code_ok=1

if [[ "${#refused[@]}" -gt 0 ]]; then
  echo
  echo "Refused by ALLOWED_HOSTS: ${refused[*]}"
  echo "  Add the names devices should use to ALLOWED_HOSTS in .env, then restart."
fi

echo
if [[ "$ok" -eq 1 ]]; then
  share="$first_ok"
  [[ "$local_code_ok" -eq 1 ]] && share="${HOSTNAME_LOCAL}.local"
  echo "Reachable from the home network. Share this address:"
  echo
  echo "    http://${share}:${PORT}"
  echo
  if [[ "$share" == *.local ]]; then
    echo "  (.local works on iPhones, Macs, and most Android and Windows devices"
    echo "   without any router or DNS setup, and survives the Mac's IP changing.)"
    echo
  fi
  echo "  Note: over plain http the browser will not allow the microphone, so"
  echo "  voice input is hidden and typing is used instead. The app says so in"
  echo "  Settings. For voice on another device, use the https tailnet address."
elif [[ "${#refused[@]}" -gt 0 ]]; then
  exit 1
else
  echo "Not reachable yet. Run:"
  echo
  echo "    sudo deploy/serve-lan.sh --fix"
  echo
  echo "  then re-run this script. If it still fails, check that the Mac and the"
  echo "  other device are on the same Wi-Fi and that the router does not have"
  echo "  client isolation / AP isolation enabled."
  exit 1
fi
