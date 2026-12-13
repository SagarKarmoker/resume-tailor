#!/bin/sh
# Runtime entrypoint. Kept boring on purpose: the deploy pipeline runs schema and index
# steps explicitly (docs/05-delivery/release-and-ops-runbook.md), so the container only
# validates that it has what it needs to boot.
set -eu

if [ -z "${AUTH_SECRET:-}" ]; then
  echo "AUTH_SECRET is required" >&2
  exit 1
fi

if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL is required" >&2
  exit 1
fi

mkdir -p "${ARTIFACT_DIR:-/data/artifacts}"

exec "$@"
