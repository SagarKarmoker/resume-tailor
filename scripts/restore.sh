#!/usr/bin/env bash
# Restore a `scripts/backup.sh` snapshot into the running Compose stack.
#
# Usage:
#   CONFIRM_RESTORE=yes scripts/restore.sh <stamp-or-prefix-or-dir> [prefix]
#   CONFIRM_RESTORE=yes scripts/restore.sh /var/backups/job-hunter/20261213T020000Z
#   CONFIRM_RESTORE=yes scripts/restore.sh /var/backups/job-hunter
#   CONFIRM_RESTORE=yes BACKUP_DIR=/var/backups/job-hunter scripts/restore.sh 20261213T020000Z
#
# The argument may be a backup timestamp, a full `job-hunter-backup-<stamp>` prefix, a
# path to a `<prefix>-mongo.gz` file, or a directory holding the backup files (with a
# second argument / RESTORE_PREFIX naming the prefix, or the newest dump in the
# directory is used). Files restored:
#   <prefix>-mongo.gz       mongorestore --gzip --drop into the mongo container
#   <prefix>-artifacts.tgz  untarred into /data/artifacts in the web container
#
# This is destructive: --drop replaces the restored database's collections, and
# artifacts are untarred over whatever is in /data/artifacts (files not present in
# the tarball are left in place — clear the volume yourself first for a pristine
# restore). Nothing is stopped or started. CONFIRM_RESTORE=yes is required; without
# it the script refuses and changes nothing.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-${REPO_ROOT}/docker/compose.yml}"
BACKUP_DIR="${BACKUP_DIR:-${REPO_ROOT}/backups}"

if [[ "${CONFIRM_RESTORE:-}" != "yes" ]]; then
  echo "restore: refusing to run without CONFIRM_RESTORE=yes (this overwrites the database)" >&2
  exit 2
fi

compose() {
  docker compose -f "${COMPOSE_FILE}" --project-directory "${REPO_ROOT}/docker" "$@"
}

ARG1="${1:-}"
ARG2="${2:-}"
PREFIX="${RESTORE_PREFIX:-}"

if [[ -z "${ARG1}" && -z "${PREFIX}" ]]; then
  echo "usage: CONFIRM_RESTORE=yes scripts/restore.sh <stamp|prefix|mongo.gz path|backup dir> [prefix]" >&2
  exit 2
fi

# Resolve ARG1 (stamp / prefix / file / directory) to BACKUP_DIR + PREFIX.
if [[ -n "${ARG1}" && -d "${ARG1}" ]]; then
  BACKUP_DIR="${ARG1}"
  if [[ -z "${PREFIX}" && -n "${ARG2}" ]]; then
    PREFIX="${ARG2}"
  fi
  if [[ -z "${PREFIX}" ]]; then
    NEWEST="$(ls -t "${BACKUP_DIR}"/job-hunter-backup-*-mongo.gz 2>/dev/null | head -n 1 || true)"
    if [[ -z "${NEWEST}" ]]; then
      echo "restore: no job-hunter-backup-*-mongo.gz found in ${BACKUP_DIR}" >&2
      exit 2
    fi
    PREFIX="$(basename "${NEWEST}" -mongo.gz)"
  fi
elif [[ -n "${ARG1}" && -f "${ARG1}" ]]; then
  BACKUP_DIR="$(dirname "${ARG1}")"
  if [[ -z "${PREFIX}" ]]; then
    PREFIX="$(basename "${ARG1}" -mongo.gz)"
  fi
elif [[ -n "${ARG1}" ]]; then
  if [[ -z "${PREFIX}" ]]; then
    PREFIX="${ARG1}"
  fi
fi

# Accept a bare stamp or a full prefix.
case "${PREFIX}" in
  job-hunter-backup-*) ;;
  *) PREFIX="job-hunter-backup-${PREFIX}" ;;
esac
PREFIX="${PREFIX%-mongo.gz}"
PREFIX="${PREFIX%-artifacts.tgz}"

MONGO_DUMP="${BACKUP_DIR}/${PREFIX}-mongo.gz"
ARTIFACTS_TARBALL="${BACKUP_DIR}/${PREFIX}-artifacts.tgz"
CHECKSUMS="${BACKUP_DIR}/${PREFIX}.sha256"

for file in "${MONGO_DUMP}" "${ARTIFACTS_TARBALL}"; do
  if [[ ! -f "${file}" ]]; then
    echo "restore: missing backup file: ${file}" >&2
    exit 2
  fi
done

if [[ -f "${CHECKSUMS}" ]]; then
  if ! command -v sha256sum >/dev/null 2>&1; then
    echo "restore: ${CHECKSUMS} exists but sha256sum is unavailable; refusing to proceed" >&2
    exit 2
  fi
  echo "restore: verifying checksums in ${CHECKSUMS}"
  (cd "${BACKUP_DIR}" && sha256sum -c "$(basename "${CHECKSUMS}")")
else
  echo "restore: WARNING no checksum sidecar at ${CHECKSUMS}; continuing unverified" >&2
fi

echo "restore: restoring database from ${MONGO_DUMP} (mongorestore --gzip --drop)"
compose exec -T mongo mongorestore --gzip --drop --archive < "${MONGO_DUMP}"

echo "restore: untarring artifacts from ${ARTIFACTS_TARBALL} into web:/data/artifacts"
compose exec -T web tar -xzf - -C /data/artifacts < "${ARTIFACTS_TARBALL}"

echo "restore: done (${PREFIX}). Next: hit /api/health, download one resume and one"
echo "restore: version, and compare artifact checksums against the database records."
