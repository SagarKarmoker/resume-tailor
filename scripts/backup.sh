#!/usr/bin/env bash
# Backup the MongoDB database and the artifact volume from the running Compose stack.
#
# Usage:
#   scripts/backup.sh
#   RETENTION_DAYS=14 MONGO_DB=job-hunter BACKUP_DIR=/var/backups/job-hunter scripts/backup.sh
#
# Output (timestamped, UTC) under BACKUP_DIR (default: <repo>/backups/):
#   job-hunter-backup-<stamp>-mongo.gz       mongodump --archive --gzip
#   job-hunter-backup-<stamp>-artifacts.tgz  tarball of /data/artifacts
#   ... .sha256 sidecars for both files
#
# Retention is an open decision (O-9): this script only deletes dumps older than
# RETENTION_DAYS (default 7) and makes no policy claim. Copy the output off-box —
# a backup on the same host/volume is not a backup.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-${REPO_ROOT}/docker/compose.yml}"
BACKUP_DIR="${BACKUP_DIR:-${REPO_ROOT}/backups}"
MONGO_DB="${MONGO_DB:-job-hunter}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"

case "${RETENTION_DAYS}" in
  ''|*[!0-9]*)
    echo "backup: RETENTION_DAYS must be a non-negative integer, got '${RETENTION_DAYS}'" >&2
    exit 2
    ;;
esac

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
PREFIX="job-hunter-backup-${STAMP}"
MONGO_DUMP="${BACKUP_DIR}/${PREFIX}-mongo.gz"
ARTIFACTS_TARBALL="${BACKUP_DIR}/${PREFIX}-artifacts.tgz"

compose() {
  docker compose -f "${COMPOSE_FILE}" --project-directory "${REPO_ROOT}/docker" "$@"
}

mkdir -p "${BACKUP_DIR}"

echo "backup: dumping database '${MONGO_DB}' -> ${MONGO_DUMP}"
compose exec -T mongo mongodump --archive --gzip --db "${MONGO_DB}" > "${MONGO_DUMP}.tmp"
mv "${MONGO_DUMP}.tmp" "${MONGO_DUMP}"

echo "backup: archiving artifacts -> ${ARTIFACTS_TARBALL}"
compose exec -T web tar -czf - -C /data/artifacts . > "${ARTIFACTS_TARBALL}.tmp"
mv "${ARTIFACTS_TARBALL}.tmp" "${ARTIFACTS_TARBALL}"

if command -v sha256sum >/dev/null 2>&1; then
  (cd "${BACKUP_DIR}" && sha256sum "$(basename "${MONGO_DUMP}")" "$(basename "${ARTIFACTS_TARBALL}")" \
    > "${PREFIX}.sha256")
fi

echo "backup: pruning dumps older than ${RETENTION_DAYS} day(s) in ${BACKUP_DIR}"
find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'job-hunter-backup-*' \
  -mtime "+${RETENTION_DAYS}" -delete

echo "backup: done (${PREFIX})"
