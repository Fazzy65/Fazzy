import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from './config.js';

const require = createRequire(import.meta.url);

export type SqlValue = string | number | bigint | null | Uint8Array;
export type Row = Record<string, unknown>;

interface SqliteStatement {
  run(...params: SqlValue[]): { changes: number; lastInsertRowid: number | bigint };
  get(...params: SqlValue[]): Row | undefined;
  all(...params: SqlValue[]): Row[];
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

export interface Database {
  readonly driver: string;
  all<T = Row>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  get<T = Row>(sql: string, params?: readonly SqlValue[]): Promise<T | null>;
  run(sql: string, params?: readonly SqlValue[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

function normalise(params: readonly SqlValue[] = []): SqlValue[] {
  return params.map((value) => (typeof value === 'boolean' ? (value ? 1 : 0) : value));
}

class SqliteAdapter implements Database {
  readonly driver = 'node:sqlite';
  constructor(private readonly db: SqliteDatabase) {}

  async all<T = Row>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    return this.db.prepare(sql).all(...normalise(params)) as T[];
  }

  async get<T = Row>(sql: string, params: readonly SqlValue[] = []): Promise<T | null> {
    return (this.db.prepare(sql).get(...normalise(params)) as T | undefined) ?? null;
  }

  async run(sql: string, params: readonly SqlValue[] = []): Promise<{ changes: number }> {
    const result = this.db.prepare(sql).run(...normalise(params));
    return { changes: Number(result.changes ?? 0) };
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

/* Portable fallback: sql.js (WASM) when node:sqlite is unavailable (Node < 22.5). */

interface SqlJsStatement {
  bind(params: SqlValue[]): boolean;
  step(): boolean;
  getAsObject(): Row;
  free(): void;
}

interface SqlJsDatabase {
  run(sql: string, params?: SqlValue[]): void;
  exec(sql: string): unknown;
  prepare(sql: string): SqlJsStatement;
  export(): Uint8Array;
  close(): void;
  getRowsModified(): number;
}

interface SqlJsStatic {
  Database: new (data?: Uint8Array | null) => SqlJsDatabase;
}

type SqlJsInit = (cfg: { locateFile: (file: string) => string }) => Promise<SqlJsStatic>;

class SqlJsAdapter implements Database {
  readonly driver = 'sql.js';
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: SqlJsDatabase,
    private readonly file: string,
  ) {}

  private persist(): void {
    if (this.file === ':memory:') return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      try {
        mkdirSync(dirname(this.file), { recursive: true });
        writeFileSync(this.file, Buffer.from(this.db.export()));
      } catch {
        /* best-effort snapshot; the next write retries */
      }
    }, 25);
  }

  async all<T = Row>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(normalise(params));
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      return rows;
    } finally {
      stmt.free();
    }
  }

  async get<T = Row>(sql: string, params: readonly SqlValue[] = []): Promise<T | null> {
    const rows = await this.all<T>(sql, params);
    return rows[0] ?? null;
  }

  async run(sql: string, params: readonly SqlValue[] = []): Promise<{ changes: number }> {
    this.db.run(sql, normalise(params));
    const changes = Number(this.db.getRowsModified() ?? 0);
    this.persist();
    return { changes };
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
    this.persist();
  }

  async close(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.file !== ':memory:') {
      try {
        writeFileSync(this.file, Buffer.from(this.db.export()));
      } catch {
        /* ignore */
      }
    }
    this.db.close();
  }
}

export async function openDatabase(file: string = config.dbFile): Promise<Database> {
  const isMemory = file === ':memory:';
  if (!isMemory) mkdirSync(dirname(file), { recursive: true });

  let DatabaseSync: (new (path: string) => SqliteDatabase) | null = null;
  try {
    ({ DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (path: string) => SqliteDatabase });
  } catch {
    DatabaseSync = null;
  }

  let db: Database;
  if (DatabaseSync) {
    const raw = new DatabaseSync(file);
    try {
      raw.exec('PRAGMA foreign_keys = ON;');
      if (!isMemory) {
        raw.exec('PRAGMA journal_mode = WAL;');
        raw.exec('PRAGMA busy_timeout = 5000;');
      }
    } catch {
      /* pragmas are advisory */
    }
    db = new SqliteAdapter(raw);
  } else {
    const initSqlJs = require('sql.js') as SqlJsInit;
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
    const SQL = await initSqlJs({ locateFile: () => wasmPath });
    const existing = !isMemory && existsSync(file) ? new Uint8Array(readFileSync(file)) : null;
    const raw = new SQL.Database(existing);
    try {
      raw.exec('PRAGMA foreign_keys = ON;');
    } catch {
      /* ignore */
    }
    db = new SqlJsAdapter(raw, file);
  }

  await migrate(db);
  return db;
}

const MIGRATIONS: Array<{ id: string; sql: string }> = [
  {
    id: '001_initial',
    sql: `
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        source_type TEXT NOT NULL,
        source_url TEXT,
        original_name TEXT NOT NULL DEFAULT '',
        mime TEXT NOT NULL DEFAULT '',
        size_bytes INTEGER NOT NULL DEFAULT 0,
        duration_sec REAL,
        width INTEGER,
        height INTEGER,
        has_audio INTEGER NOT NULL DEFAULT 1,
        file_path TEXT,
        status TEXT NOT NULL DEFAULT 'queued',
        stage TEXT NOT NULL DEFAULT 'Queued',
        progress INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        generator TEXT,
        transcript_source TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT
      );
      CREATE TABLE IF NOT EXISTS clips (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        idx INTEGER NOT NULL,
        title TEXT NOT NULL,
        caption TEXT NOT NULL DEFAULT '',
        hashtags TEXT NOT NULL DEFAULT '[]',
        platform TEXT NOT NULL DEFAULT 'tiktok',
        description TEXT NOT NULL DEFAULT '',
        start_sec REAL NOT NULL,
        end_sec REAL NOT NULL,
        duration_sec REAL NOT NULL,
        score REAL NOT NULL DEFAULT 0,
        reason TEXT NOT NULL DEFAULT '',
        quote TEXT NOT NULL DEFAULT '',
        file_path TEXT,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        width INTEGER,
        height INTEGER,
        status TEXT NOT NULL DEFAULT 'pending',
        error TEXT,
        warnings TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS project_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        at TEXT NOT NULL,
        stage TEXT NOT NULL DEFAULT '',
        message TEXT NOT NULL DEFAULT '',
        progress INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_clips_project ON clips(project_id);
      CREATE INDEX IF NOT EXISTS idx_events_project ON project_events(project_id);
    `,
  },
];

export async function migrate(db: Database): Promise<void> {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL);');
  const applied = new Set(
    (await db.all<{ id: string }>('SELECT id FROM schema_migrations')).map((row) => row.id),
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    await db.exec(migration.sql);
    await db.run('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)', [
      migration.id,
      new Date().toISOString(),
    ]);
  }
}
