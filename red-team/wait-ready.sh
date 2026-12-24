#!/usr/bin/env bash
# Waits until the Red Team stack is really ready: the TLS front answers /healthz with {"ok":true} AND the staff sign-in page is served with its form.
# (A bare "got any answer" check is not enough: while the application is still starting, the TLS front answers 502 Bad Gateway, and the first browser
# sign-in then fails. This was the cause of the intermittent Phase 1 cold-start failures; retrying business assertions hid it.)
# Usage: red-team/wait-ready.sh [seconds, default 240]
limit=${1:-240}; end=$((SECONDS + limit))
while [ $SECONDS -lt $end ]; do
  if curl -sk -m 3 https://localhost:8232/healthz 2>/dev/null | grep -q '"ok":true' && curl -sk -m 5 https://localhost:8232/staff/sign-in 2>/dev/null | grep -q 'id="password-form"'; then echo ready; exit 0; fi
  sleep 1
done
echo "not ready after ${limit}s" >&2; exit 1
