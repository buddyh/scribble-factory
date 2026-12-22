#!/usr/bin/env bash
#
# Publishes Scribble Factory on the tailnet over HTTPS via `tailscale serve`.
#
# HTTPS is not decoration here. Browsers only expose getUserMedia in a secure
# context, so the microphone simply does not exist on a plain-http origin — the
# voice feature would be dead on a phone. tailscale serve terminates TLS with a
# real cert for the ts.net name, which iOS and Android already trust, so no CA
# has to be installed on any device.
#
# Usage: deploy/publish-tailnet.sh [--port 4321] [--https-port 8444] [--off]

set -euo pipefail

PORT=4321
HTTPS_PORT=8444

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    --https-port) HTTPS_PORT="$2"; shift 2 ;;
    --off)
      tailscale serve --https="$HTTPS_PORT" off
      echo "Stopped serving on :$HTTPS_PORT."
      exit 0
      ;;
    *) echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

if ! command -v tailscale >/dev/null 2>&1; then
  echo "tailscale is not installed." >&2
  exit 1
fi

if ! tailscale status >/dev/null 2>&1; then
  echo "tailscale is not connected. Run 'tailscale up' first." >&2
  exit 1
fi

DNS_NAME="$(tailscale status --json | python3 -c 'import sys,json; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"

# A non-default https port is used because :443 and :8443 are often taken by
# other services. Override with --https-port.
tailscale serve --bg --https="$HTTPS_PORT" "http://127.0.0.1:${PORT}"

echo
echo "Scribble Factory is live on the tailnet:"
echo "  https://${DNS_NAME}:${HTTPS_PORT}"
echo
echo "Open that on a phone that is on the tailnet. The certificate is real, so"
echo "the microphone button will work."
echo
echo "Stop with: deploy/publish-tailnet.sh --https-port ${HTTPS_PORT} --off"
