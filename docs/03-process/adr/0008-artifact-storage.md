# ADR-0008 — Artifacts behind a `BlobStore` port on a local volume

**Status:** Proposed (needs sign-off — open decision O-6) · **Date:** 2026-12-13 · **Deciders:** Architect, DevOps, Security

---

## 🎯 Context

Resume uploads and generated versions are files of up to 10 MB. They need durable storage,
checksummed retrieval, authorised downloads only, and a backup story on a single VPS. The
delivery model must not force a cloud dependency (NFR-12), and a later move to object storage
should not rewrite services.

## 🔍 Options

| Option | Durability | Portability | Ops burden |
| --- | --- | --- | --- |
| **A. Local volume behind a port** | Host disk + off-box backup | Move to S3 by swapping the adapter | Backup and restore discipline |
| **B. MinIO in Compose** | S3 semantics, survives app volume issues | S3-compatible | Extra service, credentials, disk |
| **C. External S3/R2** | Highest durability | Direct | Cost, egress, credentials |
| **D. MongoDB GridFS** | Same DB as metadata | Tied to Mongo | Larger backup/restore blast radius, streaming complexity |

## ✅ Decision

**Proposed:** Option **A** for MVP.

- All access goes through `BlobStore` (`put`, `get`, `delete`, optional `signedUrl`).
- Keys are opaque: `u/<userId>/r/<resumeId>/source.<ext>` and
  `u/<userId>/v/<versionId>/output.<ext>`; no user input in paths.
- SHA-256 stored on the record; verified on read. A mismatch raises `ARTIFACT_CORRUPT`.
- Writes are `open` → write → `fsync` → `rename`, so no half-file is ever addressed.
- Downloads stream through an authorised route handler; the volume is never served by Caddy.
- Volume is encrypted at the host level (LUKS or provider volume encryption) per NFR-05.
- Nightly `restic`/`rsync` backup to off-box storage, 14-day rotation (NFR-08); restore drill at
  each release per the runbook.

## ⚠️ Consequences

- No new runtime service; artifacts are as fast as the disk.
- The app is not horizontally safe until the volume is shared; this is acceptable on one VPS and
  documented as the first blocker for scaling.
- Backups become a first-class operational duty, not an afterthought.
- Switching to S3 later is an adapter plus configuration; `signedUrl` already exists in the port
  so the download route can redirect instead of proxying.

## 📍 Follow-ups

- Implement the adapter with an in-memory variant for tests.
- Add an integrity job that samples 1% of artifacts nightly and reports checksum failures.
- Revisit at 10× storage or when a second app host is added.
