import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { MIGRATIONS } from './schema.js';
import { PLANS } from '@moneva/shared';
import { config } from './config.js';

const require = createRequire(import.meta.url);

type SqlValue = string | number | bigint | null | Uint8Array;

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

/**
 * Storage contract used by every service. SQLite is the zero-cost runtime today;
 * a Postgres implementation of this same async interface can be swapped in for
 * Supabase without touching call sites (schema: supabase/migrations).
 */
export interface Database {
  readonly kind: 'sqlite' | 'postgres';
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
  readonly kind = 'sqlite' as const;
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

/* ───────────── Portable fallback: sql.js (WASM) for Node < 22.5 ─────────────
 * `node:sqlite` only exists from Node 22.5 onwards. Development sandboxes and CI
 * images can lag behind, so the same SQL runs through sql.js when the builtin is
 * unavailable. Production always uses node:sqlite; no call site changes.
 */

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
  readonly kind = 'sqlite' as const;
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
        writeFileSync(this.file, Buffer.from(this.db.export()));
      } catch {
        /* best-effort snapshot; the next write retries */
      }
    }, 20);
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

async function openSqlJs(file: string): Promise<Database> {
  const initSqlJs = require('sql.js') as SqlJsInit;
  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
  const SQL = await initSqlJs({ locateFile: () => wasmPath });
  const existing = file !== ':memory:' && existsSync(file) ? new Uint8Array(readFileSync(file)) : null;
  const raw = new SQL.Database(existing);
  try {
    raw.exec('PRAGMA foreign_keys = ON;');
  } catch {
    /* older builds may not expose pragmas through exec */
  }
  const db = new SqlJsAdapter(raw, file);
  await migrate(db);
  return db;
}

export async function openDatabase(file: string = config.databaseFile): Promise<Database> {
  const isMemory = file === ':memory:';
  if (!isMemory) {
    mkdirSync(dirname(file), { recursive: true });
  }

  let DatabaseSync: (new (path: string) => SqliteDatabase) | null = null;
  try {
    ({ DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (path: string) => SqliteDatabase });
  } catch {
    DatabaseSync = null;
  }

  if (!DatabaseSync) {
    return openSqlJs(file);
  }

  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA foreign_keys = ON;');
  if (!isMemory) {
    try {
      raw.exec('PRAGMA journal_mode = WAL;');
      raw.exec('PRAGMA busy_timeout = 5000;');
    } catch {
      /* pragmas are advisory */
    }
  }

  const db = new SqliteAdapter(raw);
  await migrate(db);
  return db;
}

export async function migrate(db: Database): Promise<void> {
  await db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL);',
  );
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

  await seedPlans(db);
}

/**
 * The plan catalogue lives in @moneva/shared. Persisting it keeps foreign keys
 * (subscriptions.plan_code, orgs.plan_code) valid and lets SQL read plans.
 */
async function seedPlans(db: Database): Promise<void> {
  for (const [index, plan] of PLANS.entries()) {
    await db.run(
      `INSERT INTO plans (code, name, price_month_minor, price_year_minor, currency, tagline, features_json, quotas_json, is_public, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT (code) DO UPDATE SET
         name = excluded.name,
         price_month_minor = excluded.price_month_minor,
         price_year_minor = excluded.price_year_minor,
         currency = excluded.currency,
         tagline = excluded.tagline,
         features_json = excluded.features_json,
         quotas_json = excluded.quotas_json,
         is_public = excluded.is_public,
         sort_order = excluded.sort_order`,
      [
        plan.code,
        plan.name,
        plan.priceMonthMinor,
        plan.priceYearMinor,
        plan.currency,
        plan.tagline,
        JSON.stringify(plan.features),
        JSON.stringify(plan.quotas),
        index,
      ],
    );
  }
}

/** Current entitlement period: a UTC calendar month. */
export function currentPeriod(now = new Date()): { start: string; end: string } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0));
  return { start: start.toISOString(), end: end.toISOString() };
}
