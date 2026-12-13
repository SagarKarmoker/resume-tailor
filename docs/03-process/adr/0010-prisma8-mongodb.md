# ADR-0010 — MongoDB persistence on Prisma 8 (release candidate)

**Status:** Accepted (decision O-12, option A) · **Date:** 2026-12-13 · **Deciders:** Architect, Backend, DevOps, QA

---

## 🎯 Context

The approved stack fixes two constraints: MongoDB as the database and Prisma as the data layer.
Both were verified against the published packages on 2026-12-13 and do not meet in Prisma 7:

- Prisma 7.10.1 rejects `datasource.url` in the schema (P1012) and refuses to build a client
  without a driver adapter.
- No MongoDB driver adapter is published for Prisma 7 (`@prisma/adapter-mongodb` does not exist).
- MongoDB support appears only in the Prisma 8 line, as a separate package family
  (`@prisma/orm-mongo`, `@prisma/orm-family-mongo`, `@prisma/orm-target-mongo`,
  `@prisma/orm-toolchain`, `@prisma/orm-framework`) at `8.0.0-rc.28`, with the `prisma` CLI at
  `8.0.0-rc.43`.
- Prisma 8 removes `prisma generate` and `@prisma/client`; the data model is a **contract**
  compiled to `schema.json` + `schema.d.ts`, and migrations for MongoDB are applied with
  `prisma db update`.

Option B (native driver behind repository ports) and option C (PostgreSQL) were rejected by the
human owner: the stack keeps Prisma and MongoDB, and accepts a release candidate in exchange for
staying on the approved database.

## ✅ Decision

Adopt **Prisma 8 RC** with MongoDB, with boundaries that contain the risk.

| Concern | Decision |
| --- | --- |
| Versions | Exact pins, no `^`: `prisma@8.0.0-rc.43`, `@prisma/orm-*@8.0.0-rc.28`, `@prisma/cli-engine@0.10.4`, `mongodb@7.10.0` |
| Contract | `prisma/schema.prisma` is the source of truth; `schema.json` and `schema.d.ts` are committed |
| Artifacts | `prisma contract emit` runs in `predev` and `prebuild`, so committed artifacts cannot drift silently |
| Client | One process-wide `MongoClient` in `src/adapters/persistence/mongo/db.ts`, bound into `mongo({ contract, mongoClient, dbName })` |
| Transactions | Not exposed by the Mongo facade; multi-document work uses the driver's `withTransaction` through the same client |
| Schema application | `prisma db update` (contract diff → collections, indexes, validators) as an explicit deploy step, never at boot |
| isolation | `ObjectId` never leaves the adapter: repository methods take and return hex strings |
| Run exclusivity | A `run_locks` document keyed `${resumeId}:active` replaces a partial unique index, which the contract cannot express |
| Isolation (auth) | better-auth collections (`user`, `session`, `account`, `verification`) stay **out of the contract**, because Prisma 8 puts a strict `additionalProperties: false` validator on every modelled collection and would reject the library's writes |

## ⚠️ Consequences

- **Positive:** the approved database and ORM are both kept; queries are fully typed from the
  contract; the contract diff creates indexes and validators, which removes a class of drift; no
  query engine binary is shipped, so the container stays small.
- **Negative — release candidate:** minor versions may change CLI commands, config shape or the
  client API. Upgrades are a deliberate, tested task (see follow-ups), not a routine bump.
- **Negative — smaller surface:** no `db.transaction`, no `db.sql`, no ORM aggregates. Aggregations
  go through `db.query` pipelines; transactions go through the driver.
- **Negative — validators:** a contract change that adds a required field makes existing documents
  invalid until backfilled. Backfills are planned explicitly, and `db update` refuses destructive
  changes without consent flags.
- **Negative — no Next.js plugin:** contract emission is wired into `predev`/`prebuild` scripts
  instead of a dev-server plugin.
- **Migration story:** `prisma db update` is imperative and state-based; there is no versioned
  migration history like Prisma 7's SQL migrations. The runbook records the applied contract hash,
  and the database is signed by the CLI, which gives drift detection without a migration folder.

## 🧭 Follow-ups

| Item | Owner | When |
| --- | --- | --- |
| Re-verify the RC at each release; upgrade in a branch with the full integration suite | Backend | Every sprint review |
| Add a contract-hash assertion to `/api/health` (read the signed ref) | DevOps | Sprint 2 |
| Backfill procedure for required-field additions | Backend | Before the first post-MVP contract change |
| Revisit option B if the RC blocks a release or the stable line still lacks MongoDB at that point | Architect | MVP exit review |
| Track the RC's transaction support; drop the driver escape hatch when it lands | Backend | When available |
