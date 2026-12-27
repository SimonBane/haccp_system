#!/usr/bin/env bash
# Starts docker-compose.yml services while a CI job installs, then waits for them.
# Usage: ci-databases.sh start [service...] | ci-databases.sh wait
set -euo pipefail

state="${RUNNER_TEMP:?}/databases"

case "${1:-}" in
  start)
    shift
    mkdir -p "$state"
    (
      code=0
      docker compose up -d --wait "$@" || code=$?
      echo "$code" > "$state/exit"
    ) > "$state/log" 2>&1 &
    ;;
  wait)
    for _ in $(seq 120); do
      [ -f "$state/exit" ] && break
      sleep 0.5
    done
    if [ "$(cat "$state/exit" 2>/dev/null)" != "0" ]; then
      cat "$state/log"
      docker compose logs
      exit 1
    fi
    ;;
  *)
    echo "usage: $0 start [service...] | wait" >&2
    exit 2
    ;;
esac
