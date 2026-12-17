import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type {
  BuilderLogger,
  PrerenderedPage,
  ResolvedSeaConfig,
  SeaBuilder,
  ServerManifest,
} from './types';

const DEFAULT_COMPRESSIBLE_EXTS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.svg',
  '.json',
  '.md',
  '.xml',
  '.txt',
  '.wasm',
]);

function copyRecursive(
  src: string,
  dest: string,
  filter?: (basename: string) => boolean
): string[] {
  const copied: string[] = [];
  if (!fs.existsSync(src)) return copied;

  const stat = fs.statSync(src);
  if (stat.isFile()) {
    const base = path.basename(src);
    if (filter && !filter(base)) return copied;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    copied.push(dest);
    return copied;
  }

  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (filter && !filter(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copied.push(...copyRecursive(srcPath, destPath, filter));
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      copied.push(destPath);
    }
  }
  return copied;
}

export interface CreateSeaBuilderOptions {
  readonly config: ResolvedSeaConfig;
  readonly manifest: ServerManifest;
  readonly prerendered: readonly PrerenderedPage[];
  readonly clientDir: string;
  readonly serverDir: string;
  readonly prerenderedDir: string;
  readonly log?: BuilderLogger;
}

export function createSeaBuilder(options: CreateSeaBuilderOptions): SeaBuilder {
  const defaultLog: BuilderLogger = {
    info: (msg) => console.log(msg),
    warn: (msg) => console.warn(msg),
    error: (msg) => console.error(msg),
  };

  return {
    config: options.config,
    manifest: options.manifest,
    prerendered: options.prerendered,
    clientDir: options.clientDir,
    serverDir: options.serverDir,
    prerenderedDir: options.prerenderedDir,
    log: options.log ?? defaultLog,

    mkdirp(dir: string): void {
      fs.mkdirSync(dir, { recursive: true });
    },

    rimraf(dir: string): void {
      fs.rmSync(dir, { recursive: true, force: true });
    },

    copy(
      from: string,
      to: string,
      opts?: { filter?: (basename: string) => boolean }
    ): string[] {
      return copyRecursive(from, to, opts?.filter);
    },

    writeClient(destDir: string): string[] {
      return copyRecursive(options.clientDir, destDir);
    },

    writeServer(destDir: string): string[] {
      return copyRecursive(options.serverDir, destDir);
    },

    writePrerendered(destDir: string): string[] {
      return copyRecursive(options.prerenderedDir, destDir);
    },

    writeFile(destFile: string, content: string): string {
      fs.mkdirSync(path.dirname(destFile), { recursive: true });
      fs.writeFileSync(destFile, content, 'utf8');
      return destFile;
    },

    getBuildDirectory(name: string): string {
      const dir = path.join(options.config.root, '.sea', 'output', name);
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    },

    async compress(
      dir: string,
      opts?: {
        readonly gzip?: boolean;
        readonly brotli?: boolean;
        readonly minBytes?: number;
        readonly extensions?: readonly string[];
      }
    ): Promise<void> {
      const resolvedDir = path.resolve(dir);
      if (!fs.existsSync(resolvedDir)) return;

      const useGzip = opts?.gzip !== false;
      const useBrotli = opts?.brotli !== false;
      if (!useGzip && !useBrotli) return;

      const minBytes = Math.max(0, opts?.minBytes ?? 1024);
      const allowedExts =
        opts?.extensions && opts.extensions.length > 0
          ? new Set(
              opts.extensions.map((e) =>
                e.startsWith('.') ? e.toLowerCase() : `.${e.toLowerCase()}`
              )
            )
          : DEFAULT_COMPRESSIBLE_EXTS;

      const visit = (currentDir: string): void => {
        for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
          const full = path.join(currentDir, entry.name);
          if (entry.isDirectory()) {
            visit(full);
            continue;
          }
          if (!entry.isFile()) continue;
          const ext = path.extname(entry.name).toLowerCase();
          if (ext === '.gz' || ext === '.br' || !allowedExts.has(ext)) continue;

          const raw = fs.readFileSync(full);
          if (raw.byteLength < minBytes) continue;

          if (useGzip) {
            const gzOut = zlib.gzipSync(raw, { level: 9 });
            fs.writeFileSync(`${full}.gz`, gzOut);
          }
          if (useBrotli) {
            const brOut = zlib.brotliCompressSync(raw, {
              params: {
                [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
              },
            });
            fs.writeFileSync(`${full}.br`, brOut);
          }
        }
      };

      visit(resolvedDir);
    },
  };
}
