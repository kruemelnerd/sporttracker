#!/usr/bin/env bash
set -Eeuo pipefail

volume=sporttracker-prod-pdf-cache
if docker volume inspect "$volume" >/dev/null 2>&1; then
  exit 0
fi

# Creating an existing named volume reuses it; never remove or replace it.
docker volume create "$volume" >/dev/null || {
  echo "volume: could not create required volume: $volume" >&2
  exit 1
}
docker volume inspect "$volume" >/dev/null 2>&1 || {
  echo "volume: required volume is unavailable after creation: $volume" >&2
  exit 1
}
