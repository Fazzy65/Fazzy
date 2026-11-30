import type { AssistantAction, AssistantIntent, AssistantMessage, AssistantSection, AssistantThread } from '@moneva/shared';
import type { Database } from '../db.js';
import { newId } from '../lib/security.js';

type ThreadRow = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

type MessageRow = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  intent: string | null;
  payload_json: string | null;
  provider: string | null;
  created_at: string;
};

type MessagePayload = {
  sections?: AssistantSection[];
  actions?: AssistantAction[];
};

export function mapThread(row: ThreadRow): AssistantThread {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapMessage(row: MessageRow): AssistantMessage {
  let payload: MessagePayload = {};
  if (row.payload_json) {
    try {
      payload = JSON.parse(row.payload_json) as MessagePayload;
    } catch {
      payload = {};
    }
  }
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    intent: (row.intent as AssistantIntent | null) ?? null,
    sections: Array.isArray(payload.sections) ? payload.sections : [],
    actions: Array.isArray(payload.actions) ? payload.actions : [],
    provider: row.provider ?? 'local-engine',
    createdAt: row.created_at,
  };
}

export async function latestThread(db: Database, orgId: string, userId: string): Promise<ThreadRow | null> {
  return db.get<ThreadRow>(
    `SELECT id, title, created_at, updated_at FROM assistant_threads
      WHERE org_id = ? AND user_id = ?
      ORDER BY updated_at DESC LIMIT 1`,
    [orgId, userId],
  );
}

export async function createThread(db: Database, orgId: string, userId: string, title = 'New conversation'): Promise<ThreadRow> {
  const now = new Date().toISOString();
  const id = newId();
  await db.run(
    `INSERT INTO assistant_threads (id, org_id, user_id, title, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, orgId, userId, title, now, now],
  );
  return { id, title, created_at: now, updated_at: now };
}

export async function getOrCreateThread(db: Database, orgId: string, userId: string): Promise<ThreadRow> {
  return (await latestThread(db, orgId, userId)) ?? (await createThread(db, orgId, userId));
}

export async function listMessages(db: Database, threadId: string): Promise<AssistantMessage[]> {
  const rows = await db.all<MessageRow>(
    `SELECT id, role, content, intent, payload_json, provider, created_at
       FROM assistant_messages WHERE thread_id = ?
      ORDER BY created_at ASC LIMIT 200`,
    [threadId],
  );
  return rows.map(mapMessage);
}

export async function appendMessage(
  db: Database,
  input: {
    threadId: string;
    orgId: string;
    userId: string;
    role: 'user' | 'assistant';
    content: string;
    intent?: AssistantIntent | null;
    sections?: AssistantSection[];
    actions?: AssistantAction[];
    provider?: string;
  },
): Promise<AssistantMessage> {
  const id = newId();
  const now = new Date().toISOString();
  const payload =
    input.role === 'assistant'
      ? JSON.stringify({ sections: input.sections ?? [], actions: input.actions ?? [] })
      : null;

  await db.run(
    `INSERT INTO assistant_messages (id, thread_id, org_id, user_id, role, content, intent, payload_json, provider, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.threadId,
      input.orgId,
      input.userId,
      input.role,
      input.content,
      input.intent ?? null,
      payload,
      input.provider ?? null,
      now,
    ],
  );

  return {
    id,
    role: input.role,
    content: input.content,
    intent: input.intent ?? null,
    sections: input.sections ?? [],
    actions: input.actions ?? [],
    provider: input.provider ?? 'local-engine',
    createdAt: now,
  };
}

export async function touchThread(db: Database, threadId: string, title?: string): Promise<void> {
  const now = new Date().toISOString();
  if (title) {
    await db.run('UPDATE assistant_threads SET title = ?, updated_at = ? WHERE id = ?', [title, now, threadId]);
    return;
  }
  await db.run('UPDATE assistant_threads SET updated_at = ? WHERE id = ?', [now, threadId]);
}

export async function countMessages(db: Database, threadId: string): Promise<number> {
  const row = await db.get<{ total: number }>('SELECT COUNT(*) AS total FROM assistant_messages WHERE thread_id = ?', [threadId]);
  return row?.total ?? 0;
}
