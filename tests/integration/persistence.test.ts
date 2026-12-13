import { ObjectId } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as dbModule from "@/adapters/persistence/mongo/db";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { MongoRunLockRepository } from "@/adapters/persistence/mongo/run-lock-repository";
import type { ResumeRepository } from "@/ports/resume-repository";
import type { RunLockRepository } from "@/ports/run-lock-repository";
import { resetEnvCache } from "@/lib/env";

/**
 * Integration test for the Prisma 8 persistence adapter (R-15, R-17, R-46).
 *
 * Needs a MongoDB 8 replica set with the contract applied:
 *
 *   docker run -d --name jh-mongo -p 27017:27017 mongo:8 --replSet rs0 --bind_ip_all
 *   docker exec jh-mongo mongosh --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})'
 *   TEST_DATABASE_URL='mongodb://127.0.0.1:27017/jobhunter_test?replicaSet=rs0&directConnection=true' \
 *     pnpm db:update
 *   TEST_DATABASE_URL=... pnpm test:integration
 *
 * Without TEST_DATABASE_URL the suite is skipped, which keeps `pnpm verify` hermetic.
 */
const TEST_URL = process.env["TEST_DATABASE_URL"];

describe.skipIf(!TEST_URL)("Mongo persistence", () => {
  let repo: ResumeRepository;
  let locks: RunLockRepository;
  const userId = "64b7f9f0c2a4e1a0f0a1b2c3";

  beforeAll(async () => {
    process.env["DATABASE_URL"] = TEST_URL;
    process.env["AUTH_SECRET"] = "integration-test-secret-value-32-chars";
    process.env["REDIS_URL"] = "redis://127.0.0.1:6379";
    process.env["RATE_LIMIT_DRIVER"] = "memory";
    process.env["ARTIFACT_DIR"] = "./data/integration-artifacts";

    resetEnvCache();

    repo = new MongoResumeRepository();
    locks = new MongoRunLockRepository();
  });

  afterAll(async () => {
    await dbModule.closeMongo();
  });

  it("round-trips a resume with checksum, counts and timestamps", async () => {
    const created = await repo.create({
      userId,
      label: "Backend profile",
      format: "docx",
      fidelity: "high",
      status: "parsed",
      source: {
        key: `u/${userId}/r/test/source.docx`,
        sha256: "a".repeat(64),
        bytes: 20_480,
        filename: "resume.docx",
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      },
      sectionCount: 4,
      blockCount: 18,
    });

    expect(created.id).toMatch(/^[0-9a-f]{24}$/);
    expect(created.userId).toBe(userId);

    const found = await repo.findByUserAndId(userId, created.id);
    expect(found).toMatchObject({ label: "Backend profile", sectionCount: 4, blockCount: 18 });
    expect(found?.source.sha256).toBe("a".repeat(64));
    expect(found?.createdAt).toBeInstanceOf(Date);

    await repo.softDelete(userId, created.id, new Date());
    expect(await repo.findByUserAndId(userId, created.id)).toMatchObject({ status: "archived" });
  });

  it("never returns another user's resume", async () => {
    const created = await repo.create({
      userId,
      label: "Private",
      format: "latex",
      fidelity: "high",
      status: "parsed",
      source: {
        key: "k",
        sha256: "b".repeat(64),
        bytes: 12,
        filename: "resume.tex",
        mimeType: "text/x-tex",
      },
      sectionCount: 2,
      blockCount: 6,
    });

    expect(await repo.findByUserAndId("64b7f9f0c2a4e1a0f0a1b2c4", created.id)).toBeUndefined();
    expect(await repo.listForUser("64b7f9f0c2a4e1a0f0a1b2c4")).toHaveLength(0);
  });

  it("updates status and lists newest first, excluding deleted", async () => {
    const older = await repo.create({
      userId,
      label: "Older",
      format: "pdf",
      fidelity: "low",
      status: "uploaded",
      source: {
        key: "k1",
        sha256: "c".repeat(64),
        bytes: 10,
        filename: "a.pdf",
        mimeType: "application/pdf",
      },
      sectionCount: 1,
      blockCount: 2,
    });
    const newer = await repo.create({
      userId,
      label: "Newer",
      format: "docx",
      fidelity: "high",
      status: "uploaded",
      source: {
        key: "k2",
        sha256: "d".repeat(64),
        bytes: 10,
        filename: "b.docx",
        mimeType: "application/octet-stream",
      },
      sectionCount: 1,
      blockCount: 2,
    });

    await repo.updateStatus(userId, newer.id, "ready", { blockCount: 9 });
    const listed = await repo.listForUser(userId, { limit: 10 });

    expect(listed[0]?.id).toBe(newer.id);
    expect(listed[0]?.status).toBe("ready");
    expect(listed[0]?.blockCount).toBe(9);

    await repo.softDelete(userId, older.id, new Date());
    const afterDelete = await repo.listForUser(userId, { limit: 10 });
    expect(afterDelete.map((resume) => resume.id)).not.toContain(older.id);
  });

  it("allows exactly one active run per resume", async () => {
    const runId = "64b7f9f0c2a4e1a0f0a1b2c5";
    const resumeId = "64b7f9f0c2a4e1a0f0a1b2c6";

    expect(await locks.acquire({ resumeId, runId, ttlSeconds: 60 })).toBe(true);
    expect(
      await locks.acquire({ resumeId, runId: "64b7f9f0c2a4e1a0f0a1b2c7", ttlSeconds: 60 }),
    ).toBe(false);

    await locks.release(resumeId);
    expect(await locks.acquire({ resumeId, runId, ttlSeconds: 60 })).toBe(true);
    await locks.release(resumeId);
  });

  it("purges expired locks", async () => {
    const resumeId = "64b7f9f0c2a4e1a0f0a1b2c8";
    await dbModule
      .getMongoClient()
      .db(dbModule.mongoBundle().dbName)
      .collection<{
        _id: string;
        resumeId: ObjectId;
        runId: ObjectId;
        createdAt: Date;
        expiresAt: Date;
      }>("run_locks")
      .insertOne({
        _id: `${resumeId}:active`,
        resumeId: new ObjectId(resumeId),
        runId: new ObjectId("64b7f9f0c2a4e1a0f0a1b2c9"),
        createdAt: new Date(Date.now() - 120_000),
        expiresAt: new Date(Date.now() - 60_000),
      });

    expect(await locks.purgeExpired(new Date())).toBeGreaterThanOrEqual(1);
  });
});
