import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  IsrInvalidationMode,
  ServerInvalidateOptions,
  ServerInvalidateTarget,
} from '@sea/server/kit';
import {
  createMemoryIsrStore,
  extractTagIndexKeys,
  matchesInvalidateFilter,
  normalizeDependsTag,
} from './isr';
import type { IsrCacheEntry, IsrLookupResult, IsrStore, IsrStoreStats } from './types';

export interface NodeIsrStoreOptions {
  /** Maximum number of entries cached in fast L1 memory LRU. Defaults to `500`. */
  readonly maxEntries?: number;
  /** Optional directory path on disk to persist ISR entries & tag versions across Node restarts. */
  readonly cacheDir?: string;
  /** Default invalidation mode (`'purge'` clears immediately; `'swr'` serves stale once while regenerating). Defaults to `'purge'`. */
  readonly defaultInvalidationMode?: IsrInvalidationMode;
  /** Optional clock override for testing. */
  readonly now?: () => number;
}

function hashCacheKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

/**
 * Node.js Production ISR Store combining fast in-memory LRU caching with optional
 * persistent atomic filesystem storage (`cacheDir`) hashed via SHA-256.
 */
export function createNodeIsrStore(options: NodeIsrStoreOptions = {}): IsrStore {
  const defaultMode = options.defaultInvalidationMode ?? 'purge';
  const now = options.now ?? (() => Date.now());
  const cacheDir = options.cacheDir ? path.resolve(options.cacheDir) : null;

  const mem = createMemoryIsrStore({
    maxEntries: options.maxEntries,
    defaultInvalidationMode: defaultMode,
    now,
    name: cacheDir ? 'node-fs' : 'node-memory',
  });

  const tagsFile = cacheDir ? path.join(cacheDir, '_tags.json') : null;
  const entriesDir = cacheDir ? path.join(cacheDir, 'entries') : null;

  interface DiskTagsState {
    versions: Record<string, number>;
    index: Record<string, string[]>;
  }

  const readDiskTags = (): DiskTagsState => {
    if (!tagsFile || !fs.existsSync(tagsFile)) {
      return { versions: {}, index: {} };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(tagsFile, 'utf8')) as Partial<DiskTagsState>;
      return {
        versions: parsed.versions && typeof parsed.versions === 'object' ? parsed.versions : {},
        index: parsed.index && typeof parsed.index === 'object' ? parsed.index : {},
      };
    } catch {
      return { versions: {}, index: {} };
    }
  };

  const writeDiskTags = (state: DiskTagsState): void => {
    if (!tagsFile || !cacheDir) return;
    fs.mkdirSync(cacheDir, { recursive: true });
    const tmp = `${tagsFile}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state), 'utf8');
    fs.renameSync(tmp, tagsFile);
  };

  const safeEntryFile = (key: string): string | null => {
    if (!entriesDir) return null;
    const digest = hashCacheKey(key);
    return path.join(entriesDir, `${digest}.json`);
  };

  const evaluateDiskEntry = (
    entry: IsrCacheEntry,
    diskTags: DiskTagsState
  ): IsrLookupResult | null => {
    const nowMs = now();
    if (entry.expireAt !== null && nowMs >= entry.expireAt) {
      return null;
    }

    for (const tag of entry.tags) {
      const currentVer = diskTags.versions[tag] ?? 0;
      const entryVer = entry.tagVersions[tag] ?? 0;
      if (currentVer > entryVer) {
        if (entry.invalidatedMode === 'swr') {
          return { state: 'stale', entry };
        }
        return null;
      }
    }

    if (entry.invalidatedMode === 'swr') {
      return { state: 'stale', entry };
    }
    if (entry.staleAt !== null && nowMs >= entry.staleAt) {
      return { state: 'stale', entry };
    }
    return { state: 'fresh', entry };
  };

  return {
    name: cacheDir ? 'node-fs' : 'node-memory',

    async get(key: string): Promise<IsrLookupResult | null> {
      const memRes = await mem.get(key);
      if (memRes) {
        // Also ensure disk tag version hasn't advanced independently
        if (cacheDir) {
          const diskTags = readDiskTags();
          for (const tag of memRes.entry.tags) {
            const diskVer = diskTags.versions[tag] ?? 0;
            const entryVer = memRes.entry.tagVersions[tag] ?? 0;
            if (diskVer > entryVer) {
              if (memRes.entry.invalidatedMode === 'swr') {
                return { state: 'stale', entry: memRes.entry };
              }
              await mem.delete(key);
              return null;
            }
          }
        }
        return memRes;
      }

      const filePath = safeEntryFile(key);
      if (!filePath || !fs.existsSync(filePath)) return null;

      try {
        const entry = JSON.parse(fs.readFileSync(filePath, 'utf8')) as IsrCacheEntry;
        const diskTags = readDiskTags();
        const evaluated = evaluateDiskEntry(entry, diskTags);
        if (!evaluated) {
          fs.rmSync(filePath, { force: true });
          return null;
        }
        await mem.set(evaluated.entry);
        return evaluated;
      } catch {
        return null;
      }
    },

    async set(entry: IsrCacheEntry): Promise<void> {
      if (cacheDir) {
        const diskTags = readDiskTags();
        for (const tag of entry.tags) {
          if ((diskTags.versions[tag] ?? 0) > (entry.tagVersions[tag] ?? 0)) {
            return;
          }
        }
        await mem.set(entry);
        const filePath = safeEntryFile(entry.key);
        if (filePath && entriesDir) {
          fs.mkdirSync(entriesDir, { recursive: true });
          const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
          fs.writeFileSync(tmp, JSON.stringify(entry), 'utf8');
          fs.renameSync(tmp, filePath);

          const matchers = new Set<string>([
            ...entry.tags,
            ...extractTagIndexKeys(entry.key),
          ]);
          for (const tag of matchers) {
            const list = diskTags.index[tag] ?? [];
            if (!list.includes(entry.key)) {
              list.push(entry.key);
              diskTags.index[tag] = list;
            }
          }
          writeDiskTags(diskTags);
        }
        return;
      }

      await mem.set(entry);
    },

    async delete(key: string): Promise<boolean> {
      const memDeleted = await mem.delete(key);
      const filePath = safeEntryFile(key);
      let diskDeleted = false;
      if (filePath && fs.existsSync(filePath)) {
        fs.rmSync(filePath, { force: true });
        diskDeleted = true;
      }
      return memDeleted || diskDeleted;
    },

    async getTagVersion(tag: string): Promise<number> {
      const memVer = await mem.getTagVersion(tag);
      if (!cacheDir) return memVer;
      const diskTags = readDiskTags();
      return Math.max(memVer, diskTags.versions[tag] ?? 0);
    },

    async getTagVersions(tags: readonly string[]): Promise<Record<string, number>> {
      const memVers = await mem.getTagVersions(tags);
      if (!cacheDir) return memVers;
      const diskTags = readDiskTags();
      const out: Record<string, number> = {};
      for (const t of tags) {
        out[t] = Math.max(memVers[t] ?? 0, diskTags.versions[t] ?? 0);
      }
      return out;
    },

    async invalidate(
      filter?: ServerInvalidateTarget,
      invOptions?: ServerInvalidateOptions
    ): Promise<number> {
      const mode = invOptions?.mode ?? defaultMode;
      const memCount = await mem.invalidate(filter, { mode });

      if (!cacheDir) return memCount;
      if (filter === undefined) return this.invalidateAll({ mode });

      const diskTags = readDiskTags();
      const affectedKeys = new Set<string>();
      const matchedTags = new Set<string>();

      const bump = (t: string): void => {
        if (!t) return;
        matchedTags.add(t);
        diskTags.versions[t] = (diskTags.versions[t] ?? 0) + 1;
      };

      if (typeof filter === 'string') {
        bump(filter.trim());
      } else if (filter instanceof URL) {
        for (const t of normalizeDependsTag(filter)) bump(t);
      } else if (Array.isArray(filter)) {
        for (const item of filter) {
          for (const t of normalizeDependsTag(item)) bump(t);
        }
      }

      for (const [tag, keys] of Object.entries(diskTags.index)) {
        if (matchesInvalidateFilter(tag, filter)) {
          if (!matchedTags.has(tag)) bump(tag);
          for (const k of keys) affectedKeys.add(k);
        }
      }

      let diskAffectedCount = 0;
      for (const key of affectedKeys) {
        const filePath = safeEntryFile(key);
        if (!filePath || !fs.existsSync(filePath)) continue;
        diskAffectedCount++;
        if (mode === 'purge') {
          fs.rmSync(filePath, { force: true });
        } else {
          try {
            const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as IsrCacheEntry;
            const updated: IsrCacheEntry = {
              ...parsed,
              staleAt: 0,
              invalidatedMode: 'swr',
            };
            fs.writeFileSync(filePath, JSON.stringify(updated), 'utf8');
          } catch {
            // Ignore malformed entry file
          }
        }
      }

      if (mode === 'purge') {
        for (const tag of matchedTags) {
          delete diskTags.index[tag];
        }
      }
      writeDiskTags(diskTags);

      return Math.max(memCount, diskAffectedCount);
    },

    async invalidateAll(invOptions?: ServerInvalidateOptions): Promise<number> {
      const mode = invOptions?.mode ?? defaultMode;
      const memCount = await mem.invalidateAll({ mode });

      if (!cacheDir) return memCount;

      const diskTags = readDiskTags();
      for (const tag of Object.keys(diskTags.versions)) {
        diskTags.versions[tag] = (diskTags.versions[tag] ?? 0) + 1;
      }

      let diskCount = 0;
      if (entriesDir && fs.existsSync(entriesDir)) {
        const files = fs.readdirSync(entriesDir);
        for (const f of files) {
          const filePath = path.join(entriesDir, f);
          diskCount++;
          if (mode === 'purge') {
            fs.rmSync(filePath, { force: true });
          } else {
            try {
              const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as IsrCacheEntry;
              fs.writeFileSync(
                filePath,
                JSON.stringify({ ...parsed, staleAt: 0, invalidatedMode: 'swr' }),
                'utf8'
              );
            } catch {
              // ignore
            }
          }
        }
      }

      if (mode === 'purge') {
        diskTags.index = {};
      }
      writeDiskTags(diskTags);

      return Math.max(memCount, diskCount);
    },

    async clear(): Promise<void> {
      await mem.clear?.();
      if (cacheDir && fs.existsSync(cacheDir)) {
        fs.rmSync(cacheDir, { recursive: true, force: true });
      }
    },

    getStats(): IsrStoreStats {
      const stats = mem.getStats?.();
      if (stats && !(stats instanceof Promise)) {
        return stats;
      }
      return {
        entries: 0,
        tags: 0,
        backend: cacheDir ? 'node-fs' : 'node-memory',
      };
    },
  };
}
