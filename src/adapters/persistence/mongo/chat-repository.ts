import type {
  ChatMessageRecord,
  ChatRepository,
  ChatThreadRecord,
  NewChatMessage,
  NewChatThread,
} from "@/ports/chat-repository";

import { getOrm } from "@/adapters/persistence/mongo/db";

/**
 * Mongo implementation of the chat repository (R-70, R-73), following the Prisma 8 ORM
 * patterns of the run/resume repositories: user-scoped finders, rows mapped to plain records
 * with hex-string ids so driver types never leave this file.
 */
type ThreadRow = {
  id: unknown;
  resumeId: unknown;
  userId: unknown;
  title: string;
  createdAt: Date;
  updatedAt: Date;
};

function toThread(row: ThreadRow): ChatThreadRecord {
  return {
    id: String(row.id),
    resumeId: String(row.resumeId),
    userId: String(row.userId),
    title: row.title,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}

type MessageRow = {
  id: unknown;
  threadId: unknown;
  userId: unknown;
  role: string;
  content: string;
  runId: unknown;
  createdAt: Date;
};

function toMessage(row: MessageRow): ChatMessageRecord {
  return {
    id: String(row.id),
    threadId: String(row.threadId),
    userId: String(row.userId),
    role: row.role as ChatMessageRecord["role"],
    content: row.content,
    ...(row.runId !== null && row.runId !== undefined ? { runId: String(row.runId) } : {}),
    createdAt: new Date(row.createdAt),
  };
}

export class MongoChatRepository implements ChatRepository {
  async createThread(input: NewChatThread): Promise<ChatThreadRecord> {
    const row = (await getOrm().orm.threads.create({
      id: input.id,
      resumeId: input.resumeId,
      userId: input.userId,
      title: input.title,
      createdAt: input.createdAt,
      updatedAt: input.updatedAt,
    })) as unknown as ThreadRow;

    return toThread(row);
  }

  async findThreadForUser(userId: string, threadId: string): Promise<ChatThreadRecord | undefined> {
    const row = (await getOrm()
      .orm.threads.where({ id: threadId, userId })
      .first()) as unknown as ThreadRow | null;
    return row === null ? undefined : toThread(row);
  }

  async findLatestThreadForUser(
    userId: string,
    resumeId: string,
  ): Promise<ChatThreadRecord | undefined> {
    const row = (await getOrm()
      .orm.threads.where({ userId, resumeId })
      .orderBy({ updatedAt: -1 })
      .first()) as unknown as ThreadRow | null;
    return row === null ? undefined : toThread(row);
  }

  async appendMessage(input: NewChatMessage): Promise<ChatMessageRecord> {
    const row = (await getOrm().orm.chat_messages.create({
      id: input.id,
      threadId: input.threadId,
      userId: input.userId,
      role: input.role,
      content: input.content,
      runId: input.runId ?? null,
      createdAt: input.createdAt,
    })) as unknown as MessageRow;

    return toMessage(row);
  }

  async listMessages(threadId: string): Promise<ChatMessageRecord[]> {
    const rows = (await getOrm()
      .orm.chat_messages.where({ threadId })
      .orderBy({ createdAt: 1 })
      .limit(200)
      .all()) as unknown as MessageRow[];

    return rows.map(toMessage);
  }

  async touchThread(threadId: string, updatedAt: Date): Promise<void> {
    await getOrm().orm.threads.where({ id: threadId }).update({ updatedAt });
  }

  async deleteForUser(
    userId: string,
  ): Promise<{ threads: ChatThreadRecord[]; messages: ChatMessageRecord[] }> {
    const threadRows = (await getOrm()
      .orm.threads.where({ userId })
      .orderBy({ createdAt: 1 })
      .all()) as unknown as ThreadRow[];
    const messageRows = (await getOrm()
      .orm.chat_messages.where({ userId })
      .orderBy({ createdAt: 1 })
      .all()) as unknown as MessageRow[];
    if (threadRows.length === 0 && messageRows.length === 0) {
      return { threads: [], messages: [] };
    }
    if (messageRows.length > 0) {
      await getOrm().orm.chat_messages.where({ userId }).delete();
    }
    if (threadRows.length > 0) {
      await getOrm().orm.threads.where({ userId }).delete();
    }
    return { threads: threadRows.map(toThread), messages: messageRows.map(toMessage) };
  }
}
