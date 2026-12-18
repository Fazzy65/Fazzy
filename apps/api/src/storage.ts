import { mkdirSync, rmSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { config } from './config.js';

export function ensureStorage(): void {
  for (const dir of [config.dataDir, config.mediaDir, config.workDir]) {
    mkdirSync(dir, { recursive: true });
  }
}

export function projectDir(projectId: string, kind: 'source' | 'clips'): string {
  const base = kind === 'source' ? 'sources' : 'clips';
  const dir = resolve(config.mediaDir, base, projectId);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function projectWorkDir(projectId: string): string {
  const dir = resolve(config.workDir, projectId);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function removeProjectFiles(projectId: string): void {
  for (const dir of [
    resolve(config.mediaDir, 'sources', projectId),
    resolve(config.mediaDir, 'clips', projectId),
    resolve(config.workDir, projectId),
  ]) {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function removeClipFile(filePath: string | null | undefined): void {
  if (!filePath) return;
  try {
    if (existsSync(filePath) && statSync(filePath).isFile()) rmSync(filePath, { force: true });
  } catch {
    /* best effort */
  }
}

function dirSize(dir: string): number {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    try {
      if (entry.isDirectory()) total += dirSize(full);
      else if (entry.isFile()) total += statSync(full).size;
    } catch {
      /* skip unreadable */
    }
  }
  return total;
}

/** Actual bytes currently stored under the media directory. */
export function storageUsageBytes(): number {
  return dirSize(config.mediaDir);
}

export function storageFreeBytes(): number {
  // Node 18.20+/20 exposes statfs; degrade to 0 when unavailable.
  try {
    const weird = statfsSafe(config.mediaDir);
    return weird;
  } catch {
    return 0;
  }
}

function statfsSafe(dir: string): number {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { statfsSync } = require('node:fs') as { statfsSync?: (p: string) => { bavail: number; bsize: number } };
  if (typeof statfsSync !== 'function') return 0;
  const stats = statfsSync(dir);
  return Number(stats.bavail) * Number(stats.bsize);
}
