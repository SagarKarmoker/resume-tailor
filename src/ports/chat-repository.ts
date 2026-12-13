/**
 * Chat persistence port (R-70, R-73).
 *
 * A thread is scoped to one resume and one user; every finder takes `userId` so isolation
 * cannot be forgotten at a call site. Records use hex-string ids and `Date`s exactly like the
 * run/resume repositories, so ObjectId never leaks into application code.
 */
export type ChatRole = "user" | "assistant" | "system";

export interface ChatThreadRecord {
  id: string;
  resumeId: string;
  userId: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChatMessageRecord {
  id: string;
  threadId: string;
  userId: string;
  role: ChatRole;
  content: string;
  runId?: string;
  createdAt: Date;
}

export interface NewChatThread {
  id: string;
  resumeId: string;
  userId: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewChatMessage {
  id: string;
  threadId: string;
  userId: string;
  role: ChatRole;
  content: string;
  runId?: string;
  createdAt: Date;
}

export interface ChatRepository {
  createThread(input: NewChatThread): Promise<ChatThreadRecord>;
  findThreadForUser(userId: string, threadId: string): Promise<ChatThreadRecord | undefined>;
  findLatestThreadForUser(userId: string, resumeId: string): Promise<ChatThreadRecord | undefined>;
  appendMessage(input: NewChatMessage): Promise<ChatMessageRecord>;
  listMessages(threadId: string): Promise<ChatMessageRecord[]>;
  touchThread(threadId: string, updatedAt: Date): Promise<void>;
  /**
   * Hard-deletes every thread and message for the user, returning the rows as they were
   * before deletion (US-05).
   */
  deleteForUser(userId: string): Promise<{
    threads: ChatThreadRecord[];
    messages: ChatMessageRecord[];
  }>;
}
