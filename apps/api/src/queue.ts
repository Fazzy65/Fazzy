import type { Database } from './db.js';
import { processProject } from './pipeline.js';

/**
 * Single-worker in-process queue. Jobs are persisted in SQLite first (status
 * queued/processing) so a restart can reconcile interrupted work honestly.
 */
export class ProcessingQueue {
  private readonly pending: string[] = [];
  private running = false;

  constructor(
    private readonly db: Database,
    private readonly log: (message: string, error?: unknown) => void = () => undefined,
  ) {}

  enqueue(projectId: string): void {
    if (this.pending.includes(projectId)) return;
    this.pending.push(projectId);
    if (!this.running) void this.drain();
  }

  private async drain(): Promise<void> {
    this.running = true;
    try {
      while (this.pending.length > 0) {
        const id = this.pending.shift()!;
        try {
          await processProject({ db: this.db, projectId: id, log: this.log });
        } catch (error) {
          this.log(`Processing job ${id} crashed unexpectedly`, error);
        }
      }
    } finally {
      this.running = false;
    }
  }

  isBusy(): boolean {
    return this.running || this.pending.length > 0;
  }

  pendingCount(): number {
    return this.pending.length + (this.running ? 1 : 0);
  }
}

/** Marks jobs that were in-flight when the previous server process stopped. */
export async function recoverInterrupted(db: Database): Promise<void> {
  const now = new Date().toISOString();
  const rows = await db.all<{ id: string }>(
    "SELECT id FROM projects WHERE status IN ('queued', 'processing')",
  );
  for (const row of rows) {
    await db.run(
      "UPDATE projects SET status = 'failed', stage = 'Interrupted', error = ?, updated_at = ? WHERE id = ?",
      ['Processing was interrupted when the server restarted. Press Retry to process the source again.', now, row.id],
    );
    await db.run(
      "UPDATE clips SET status = 'failed', error = COALESCE(error, 'Processing was interrupted'), updated_at = ? WHERE project_id = ? AND status IN ('pending', 'rendering')",
      [now, row.id],
    );
    await db.run(
      'INSERT INTO project_events (project_id, at, stage, message, progress) VALUES (?, ?, ?, ?, ?)',
      [row.id, now, 'Interrupted', 'Processing was interrupted when the server restarted. Press Retry to process the source again.', 0],
    );
  }
}
