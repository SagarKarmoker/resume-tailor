import type {
  JobDescriptionRecord,
  JobDescriptionRepository,
  NewJobDescription,
} from "@/ports/job-description-repository";

import { getOrm } from "@/adapters/persistence/mongo/db";

/**
 * Mongo implementation of the job-description repository, following the Prisma 8 ORM patterns
 * of the chat/run repositories: user-scoped finders, rows mapped to plain records with
 * hex-string ids so driver types never leave this file.
 */
type JobDescriptionRow = {
  id: unknown;
  userId: unknown;
  title: string | null;
  company: string | null;
  text: string;
  source: string;
  createdAt: Date;
  updatedAt: Date;
};

function toJobDescription(row: JobDescriptionRow): JobDescriptionRecord {
  return {
    id: String(row.id),
    userId: String(row.userId),
    ...(row.title !== null ? { title: row.title } : {}),
    ...(row.company !== null ? { company: row.company } : {}),
    text: row.text,
    source: row.source,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}

export class MongoJobDescriptionRepository implements JobDescriptionRepository {
  async create(rec: NewJobDescription): Promise<JobDescriptionRecord> {
    const row = (await getOrm().orm.job_descriptions.create({
      id: rec.id,
      userId: rec.userId,
      title: rec.title ?? null,
      company: rec.company ?? null,
      text: rec.text,
      source: rec.source,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
    })) as unknown as JobDescriptionRow;

    return toJobDescription(row);
  }

  async listForUser(userId: string, limit = 50): Promise<JobDescriptionRecord[]> {
    const rows = (await getOrm()
      .orm.job_descriptions.where({ userId })
      .orderBy({ updatedAt: -1 })
      .limit(Math.min(Math.max(limit, 1), 50))
      .all()) as unknown as JobDescriptionRow[];

    return rows.map(toJobDescription);
  }

  async findForUser(userId: string, id: string): Promise<JobDescriptionRecord | undefined> {
    const row = (await getOrm()
      .orm.job_descriptions.where({ id, userId })
      .first()) as unknown as JobDescriptionRow | null;
    return row === null ? undefined : toJobDescription(row);
  }

  async deleteForUser(userId: string): Promise<JobDescriptionRecord[]> {
    const rows = (await getOrm()
      .orm.job_descriptions.where({ userId })
      .orderBy({ createdAt: 1 })
      .all()) as unknown as JobDescriptionRow[];
    if (rows.length === 0) return [];
    await getOrm().orm.job_descriptions.where({ userId }).delete();
    return rows.map(toJobDescription);
  }
}
